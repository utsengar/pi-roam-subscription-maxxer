import assert from "node:assert/strict";
import { it } from "node:test";
import { firstFree, isLimit, limitAfter, waitOf } from "../ladder.ts";

const MIN = 60_000;

it("reads what a used-up limit says, and not an overload", () => {
	for (const said of [
		"You have hit your ChatGPT usage limit (plus plan). Try again in ~42 min.",
		'429 {"type":"rate_limit_error"}',
		"Monthly Google AI Ultra allowance reached (resets in 3d 2h).",
		"You're out of extra usage",
		"402 This request requires more credits",
	])
		assert.ok(isLimit(said), said);
	assert.ok(!isLimit("529 overloaded_error"));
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
