import assert from "node:assert/strict";
import { it } from "node:test";
import { lineOf } from "../line.ts";
import { fullUntil, readUsage, tokensLeft, track } from "../usage.ts";

// The headers of a real Claude reply.
const claude = (five: string, seven: string, status = "allowed", refused = "") =>
	new Headers({
		"anthropic-ratelimit-unified-status": status,
		...(refused === "" ? {} : { [`anthropic-ratelimit-unified-${refused}-status`]: "rejected" }),
		"anthropic-ratelimit-unified-5h-utilization": five,
		"anthropic-ratelimit-unified-5h-reset": "1000",
		"anthropic-ratelimit-unified-7d-utilization": seven,
		"anthropic-ratelimit-unified-7d-reset": "9000",
	});

it("reads Claude's two windows", () => {
	assert.deepEqual(readUsage(claude("0.27", "0.69"), 0)?.windows, [
		{ window: "5h", used: 27, resetsAt: 1_000_000 },
		{ window: "7d", used: 69, resetsAt: 9_000_000 },
	]);
	assert.equal(readUsage(new Headers(), 0), undefined);
});

it("leaves before a window fills, until it resets", () => {
	const at = (five: string) => track("p", undefined, readUsage(claude(five, "0.10"), 0)!, 0);
	assert.equal(fullUntil(at("0.94"), 95, 0), undefined);
	assert.equal(fullUntil(at("0.95"), 95, 0), 1_000_000);
	assert.equal(fullUntil(at("0.95"), 95, 2_000_000), undefined);
});

it("refuses until the refused window resets, and no longer", () => {
	// A 5h window the service refused for: full whatever its percentage, blocked until its own reset.
	const at = track("p", undefined, readUsage(claude("0.60", "0.10", "rejected", "5h"), 0)!, 0);
	assert.equal(fullUntil(at, 100, 500_000), 1_000_000);
	assert.equal(at.blockedUntil, 1_000_000);
	// Its reset passed: a reading that old refuses nothing, though the account's status said rejected.
	assert.equal(fullUntil(at, 100, 1_500_000), undefined);
	// Refused for the account alone: back at the soonest reset it names.
	const all = track("p", undefined, readUsage(claude("0.60", "0.10", "rejected"), 0)!, 0);
	assert.equal(fullUntil(all, 100, 0), 1_000_000);
});

it("estimates the tokens left once the window has moved", () => {
	const first = track("p", undefined, readUsage(claude("0.20", "0.10"), 0)!, 5000);
	assert.equal(tokensLeft(first.windows[0]!), undefined);
	const next = track("p", first, readUsage(claude("0.30", "0.10"), 0)!, 100_000);
	assert.equal(tokensLeft(next.windows[0]!), 700_000);
});

it("says which model and why", () => {
	const now = new Date(2026, 11, 27, 18).getTime();
	const until = new Date(2026, 11, 27, 21, 40).getTime();
	assert.match(
		lineOf({ model: "DeepSeek", from: "Claude", skipped: [{ model: "Claude", until }] }, now),
		/^Sub Maxxer switched to DeepSeek\. Claude is used up until 9:40/,
	);
	assert.equal(lineOf({ model: "Claude", from: "", skipped: [] }, now), "Sub Maxxer is using Claude.");
});
