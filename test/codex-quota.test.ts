import assert from "node:assert/strict";
import { it } from "node:test";
import { codexWindows } from "../codex-quota.ts";

const window = { usedPercent: 74, windowDurationMins: 300, resetsAt: 1798488421 };

it("reads only the Codex bucket and preserves percentages, durations and resets", () => {
	assert.deepEqual(
		codexWindows({
			rateLimitsByLimitId: {
				codex: { primary: window, secondary: { ...window, usedPercent: 12, windowDurationMins: 10080 } },
				other: { primary: window },
			},
		}),
		[
			{ used: 74, minutes: 300, reset: 1798488421000 },
			{ used: 12, minutes: 10080, reset: 1798488421000 },
		],
	);
	assert.equal(codexWindows({ rateLimits: { limitId: "codex", primary: window } }).length, 1);
	assert.deepEqual(codexWindows({ rateLimitsByLimitId: { other: { primary: window } } }), []);
});

it("drops malformed windows without inventing numbers", () => {
	assert.deepEqual(
		codexWindows({
			rateLimits: {
				limitId: "codex",
				primary: { ...window, usedPercent: "100" },
				secondary: { ...window, resetsAt: 0 },
			},
		}),
		[],
	);
	assert.deepEqual(codexWindows(null), []);
});
