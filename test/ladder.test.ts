import assert from "node:assert/strict";
import { it } from "node:test";
import { autoName, firstFree, isLimit, isTooBig, limitAfter, refusalOf, waitOf } from "../ladder.ts";

const MIN = 60_000;

it("reads what a used-up limit says, and not an overload", () => {
	for (const said of [
		"You have hit your ChatGPT usage limit (plus plan). Try again in ~42 min.",
		'429 {"type":"rate_limit_error"}',
		"Monthly Google AI Ultra allowance reached (resets in 3d 2h).",
		"You're out of extra usage",
		"402 Payment Required",
	])
		assert.ok(isLimit(said), said);
	assert.ok(!isLimit("529 overloaded_error"));
});

it("reads a request too big to pay for as about the request, not the pool", () => {
	// OpenRouter's own words when the requested max_tokens is more than the credits can cover.
	const said =
		'402: {"message":"This request requires more credits, or fewer max_tokens. You requested up to 943606 tokens, but can only afford 751546."}';
	assert.ok(isTooBig(said), said);
	assert.equal(refusalOf(said), "big");
	assert.ok(!isLimit(said));
	assert.equal(refusalOf("You have hit your usage limit. Try again in ~3h."), "limit");
	assert.equal(refusalOf("429 rate_limit_error"), "limit");
	assert.equal(refusalOf("529 overloaded_error"), undefined);
});

it("reads the reset it names", () => {
	assert.equal(waitOf("Try again in ~42 min."), 42 * MIN);
	assert.equal(waitOf("limit reached, resets in 3h 20m"), 200 * MIN);
	assert.equal(waitOf("retry after 30 seconds"), 30_000);
	assert.equal(waitOf("usage limit reached"), undefined);
});

it("waits longer each time without a reset, up to five hours", () => {
	let limit = limitAfter(undefined, "usage limit", 0);
	assert.equal(limit.until, 15 * MIN);
	limit = limitAfter(limit, "usage limit", 0);
	assert.equal(limit.until, 30 * MIN);
	for (let i = 0; i < 9; i++) limit = limitAfter(limit, "usage limit", 0);
	assert.equal(limit.until, 300 * MIN);
});

it("takes the first entry whose quota is free", () => {
	const ladder = [
		{ provider: "codex", model: "a" },
		{ provider: "codex", model: "b" },
		{ provider: "router", model: "c" },
	];
	const limits = { codex: { until: 10, misses: 1 } };
	assert.equal(firstFree(ladder, limits, 5, () => true)?.model, "c");
	assert.equal(firstFree(ladder, limits, 11, () => true)?.model, "a");
});

it("names Sub Maxxer in the model menu after the model it would use now", () => {
	const ladder = [
		{ provider: "plan", model: "claude", name: "Claude Sonnet", pool: "plan" },
		{ provider: "paid", model: "deepseek", name: "DeepSeek Flash", pool: "paid" },
	];
	const full = [
		{
			pool: "plan",
			windows: [{ window: "5h", used: 100, resetsAt: 10 * MIN, sinceUsed: 0, sinceTokens: 0, rise: 0 }],
			blockedUntil: 0,
			readAt: 0,
		},
	];
	assert.equal(autoName([], [], [], 0, "Not set up"), "Not set up");
	assert.equal(autoName(ladder, [], [], 0, "Not set up"), "Claude Sonnet");
	// Used up past the switch point: the next entry.
	assert.equal(autoName(ladder, [], full, 0, "Not set up"), "DeepSeek Flash");
	// After the reset, back to the first; a refusal's limit works the same.
	assert.equal(autoName(ladder, [], full, 11 * MIN, "Not set up"), "Claude Sonnet");
	assert.equal(
		autoName(ladder, [{ pool: "plan", until: 10 * MIN, misses: 0 }], [], 0, "Not set up"),
		"DeepSeek Flash",
	);
	// Nothing left anywhere.
	assert.equal(
		autoName(
			[{ provider: "plan", model: "claude", pool: "plan" }],
			[{ pool: "plan", until: 10 * MIN, misses: 0 }],
			[],
			0,
			"Not set up",
		),
		"All used up",
	);
});
