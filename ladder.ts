// The rules, with nothing of Pi in them: what reads as a used-up limit, when it ends, and which entry to use.

import { fullUntil, SWITCH_AT, type Usage } from "./usage.ts";

/** One entry of the list, best first. Entries with one `pool` share a quota (none given: the provider's id). */
export type Rung = {
	readonly provider: string;
	readonly model: string;
	readonly thinking?: string | undefined;
	/** The model's name as people read it ("Claude Sonnet 5.6"), for the Sub Maxxer entry in the model menu. */
	readonly name?: string | undefined;
	readonly pool?: string | undefined;
	readonly switchAt?: number | undefined;
};

/** A pool that ran out: not used before `until`; `misses` counts the limits in a row that gave no reset time. */
export type Limit = { readonly until: number; readonly misses: number };
export type Limits = Readonly<Record<string, Limit>>;

const LIMIT =
	/usage.?limit|usage_limit|rate.?limit|too many requests|\b429\b|\b402\b|quota|allowance|out of (?:extra usage|budget|credits)|available balance/i;
/**
 * A request too big for what is left to pay for it: the same model answers a smaller one. A service says it as
 * "This request requires more credits, or fewer max_tokens", which is about the request, not about the pool.
 */
const TOO_BIG =
	/fewer max_?tokens|requires more credits|max_?tokens.{0,40}(?:too (?:large|big)|exceed)|context.{0,20}(?:too long|length)/i;
const WAIT =
	/(?:try again|resets?|retry(?:ing)?[ -]?after|retry)\b[^0-9]{0,12}((?:\d+(?:\.\d+)?\s*[a-z]+[\s,]*(?:and\s+)?)+)/i;
const UNITS: Readonly<Record<string, number>> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };
const FIRST_WAIT = 15 * 60_000;
const LONGEST_WAIT = 5 * 3_600_000;

export const poolOf = (rung: Rung): string => rung.pool ?? rung.provider;

export const isLimit = (error: string): boolean => LIMIT.test(error) && !TOO_BIG.test(error);

/** A refusal for the request's size: asking for fewer output tokens, on the same model, may answer it. */
export const isTooBig = (error: string): boolean => TOO_BIG.test(error);

/** Why a refused request is tried again or elsewhere: a limit (`limit`), or a request too big to pay for (`big`). */
export type Refusal = "limit" | "big";

export function refusalOf(error: string): Refusal | undefined {
	if (isTooBig(error)) return "big";
	return isLimit(error) ? "limit" : undefined;
}

/** How long the error says to wait, in milliseconds; `undefined`: it doesn't say. */
export function waitOf(error: string): number | undefined {
	const said = WAIT.exec(error)?.[1];
	if (said === undefined) return undefined;
	let total = 0;
	for (const [, amount, unit] of said.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) {
		const name = (unit ?? "").toLowerCase();
		if (!/^(d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)$/.test(name)) break;
		total += Number(amount) * (UNITS[name.charAt(0)] ?? 0);
	}
	return total > 0 ? total : undefined;
}

/** The pool's limit after `error` at `now`: the reset it names, else a wait that doubles each time. */
export function limitAfter(before: Limit | undefined, error: string, now: number): Limit {
	const said = waitOf(error);
	if (said !== undefined) return { until: now + said, misses: 0 };
	const misses = (before?.misses ?? 0) + 1;
	return { until: now + Math.min(FIRST_WAIT * 2 ** (misses - 1), LONGEST_WAIT), misses };
}

/**
 * Until when each pool is passed over: a refusal's limit, or a window as full as its entry allows (`switchAt`).
 */
export function busyLimits(ladder: readonly Rung[], limits: Limits, usage: readonly Usage[], now: number): Limits {
	const all: Record<string, Limit> = { ...limits };
	for (const rung of ladder) {
		const pool = poolOf(rung);
		const known = usage.find((each) => each.pool === pool);
		const until = known && fullUntil(known, rung.switchAt ?? SWITCH_AT, now);
		if (until !== undefined && until > (all[pool]?.until ?? 0)) all[pool] = { until, misses: 0 };
	}
	return all;
}

/** The entry a request now would go to first: the first one with quota left. */
export function nextUp(
	ladder: readonly Rung[],
	limits: Limits,
	usage: readonly Usage[],
	now: number,
): Rung | undefined {
	return firstFree(ladder, busyLimits(ladder, limits, usage, now), now, () => true);
}

/** What the model menu calls the Sub Maxxer entry: the model a request now would go to, or that none would. */
export function autoName(
	ladder: readonly Rung[],
	limits: readonly (Limit & { readonly pool: string })[],
	usage: readonly Usage[],
	now: number,
	whenEmpty: string,
): string {
	if (ladder.length === 0) return whenEmpty;
	const byPool: Limits = Object.fromEntries(limits.map((limit) => [limit.pool, limit]));
	const rung = nextUp(ladder, byPool, usage, now);
	return rung === undefined ? "All used up" : (rung.name ?? rung.model);
}

/** The first entry that is available and not used up. */
export function firstFree(
	ladder: readonly Rung[],
	limits: Limits,
	now: number,
	offered: (rung: Rung) => boolean,
): Rung | undefined {
	return ladder.find((rung) => (limits[poolOf(rung)]?.until ?? 0) <= now && offered(rung));
}
