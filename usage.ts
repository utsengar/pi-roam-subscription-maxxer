// What a service says about its own limits, read from the headers of its replies. Percentages are whole numbers.

export type Window = { readonly window: string; readonly used: number; readonly resetsAt: number };
export type Reading = {
	readonly windows: readonly Window[];
	/** Until when the service says it is refusing: the first reset of the windows it refused for (0: not refusing). */
	readonly blockedUntil: number;
	readonly readAt: number;
};

/** One window as kept: also where counting started in it, and what this Pi spent since. */
export type Tracked = Window & { readonly sinceUsed: number; readonly sinceTokens: number; readonly rise: number };
export type Usage = {
	readonly pool: string;
	readonly windows: readonly Tracked[];
	readonly blockedUntil: number;
	readonly readAt: number;
};

/** The share of a window at which an entry is passed over, unless it says its own: use all of a subscription. */
export const SWITCH_AT = 100;

/** The limits a reply's headers give; `undefined`: none. Claude's are seen; Codex's are untried. */
export function readUsage(headers: Headers, now: number): Reading | undefined {
	const windows: Window[] = [];
	// A window the service refused for is full, whatever its percentage says; the block it makes lifts at that
	// window's reset, so a reading whose reset has passed blocks nothing (the twin of a stale reading).
	const refusedAt: number[] = [];
	for (const window of ["5h", "7d"]) {
		const used = headers.get(`anthropic-ratelimit-unified-${window}-utilization`);
		const reset = headers.get(`anthropic-ratelimit-unified-${window}-reset`);
		if (used === null || reset === null) continue;
		const refused = headers.get(`anthropic-ratelimit-unified-${window}-status`) === "rejected";
		windows.push({
			window,
			used: refused ? 100 : Math.round(Number(used) * 100),
			resetsAt: Number(reset) * 1000,
		});
		if (refused) refusedAt.push(Number(reset) * 1000);
	}
	// Said for the whole account, with no window to blame: the soonest reset it names is when to come back.
	if (refusedAt.length === 0 && headers.get("anthropic-ratelimit-unified-status") === "rejected") {
		const coming = windows.map((each) => each.resetsAt).filter((at) => at > now);
		if (coming.length > 0) refusedAt.push(Math.min(...coming));
	}
	for (const [window, name] of [
		["primary", "5h"],
		["secondary", "7d"],
	]) {
		const used = headers.get(`x-codex-${window}-used-percent`);
		const after = headers.get(`x-codex-${window}-reset-after-seconds`);
		if (used === null || after === null) continue;
		const refused = headers.get(`x-codex-${window}-status`) === "rejected";
		windows.push({
			window: String(name),
			used: Math.max(Math.round(Number(used)), refused ? 100 : 0),
			resetsAt: now + Number(after) * 1000,
		});
		if (refused) refusedAt.push(now + Number(after) * 1000);
	}
	return windows.length === 0
		? undefined
		: { windows, blockedUntil: refusedAt.length === 0 ? 0 : Math.min(...refusedAt), readAt: now };
}

/** `reading` added to what was kept of the pool, with the `tokens` this Pi just spent on it. */
export function track(pool: string, before: Usage | undefined, reading: Reading, tokens: number): Usage {
	const windows = reading.windows.map((now): Tracked => {
		const was = before?.windows.find((each) => each.window === now.window);
		// A new window (its reset moved on, or it fell) starts its count again.
		if (was === undefined || now.used < was.used || Math.abs(now.resetsAt - was.resetsAt) > 60_000)
			return { ...now, sinceUsed: now.used, sinceTokens: 0, rise: 0 };
		return {
			...now,
			sinceUsed: was.sinceUsed,
			sinceTokens: was.sinceTokens + tokens,
			rise: now.used - was.used,
		};
	});
	return { pool, windows, blockedUntil: reading.blockedUntil, readAt: reading.readAt };
}

/** Roughly the tokens left in `window`, once it rose enough to tell; `undefined`: not yet. */
export function tokensLeft(window: Tracked): number | undefined {
	const rose = window.used - window.sinceUsed;
	if (rose < 3 || window.sinceTokens <= 0) return undefined;
	return Math.round(((100 - window.used) * window.sinceTokens) / rose / 1000) * 1000;
}

/** When to come back, if a request should not go to this pool now. */
export function fullUntil(usage: Usage, switchAt: number, now: number): number | undefined {
	const full = usage.windows.filter((window) => window.resetsAt > now && window.used >= switchAt);
	const until = full.length > 0 ? Math.max(...full.map((window) => window.resetsAt)) : 0;
	if (usage.blockedUntil > now) return Math.max(until, usage.blockedUntil);
	return until > 0 ? until : undefined;
}
