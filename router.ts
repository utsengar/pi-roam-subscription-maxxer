// Sub Maxxer's request: go down the order to the first entry with quota left, send there, and on a refusal for a limit
// go to the next, all inside the one request. The caller sees one answer.
import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	createAssistantMessageEventStream,
	type Model,
	type Provider,
	type SimpleStreamOptions,
} from "@earendil-works/pi-roam/v1/worker";
import { DEEP_MODEL, MAXXER_PROVIDER } from "./contract.ts";
import {
	busyLimits,
	firstFree,
	isTooBig,
	type Limit,
	type Limits,
	limitAfter,
	poolOf,
	type Rung,
	refusalOf,
} from "./ladder.ts";
import { fullUntil, type Reading, readUsage, SWITCH_AT, track, type Usage } from "./usage.ts";

/** What a request needs of the model it goes to. */
export type Target = {
	readonly model: Model<Api>;
	/** The request code of the model's own provider, as Pi would call it. */
	readonly stream: Provider["streamSimple"];
	readonly auth: { readonly apiKey?: string; readonly headers?: Record<string, string | null>; baseUrl?: string };
	readonly env?: Record<string, string> | undefined;
};

/** What the router reads and writes of the session. */
export type Routing = {
	read(): Promise<{
		ladder: readonly Rung[];
		deep?: readonly Rung[];
		limits: readonly (Limit & { pool: string })[];
		usage: readonly Usage[];
	}>;
	setLimit(limit: Limit & { pool: string }): Promise<unknown>;
	setUsage(usage: Usage): Promise<unknown>;
	/** Told before the answer is handed on: which model gave it, and which entries were passed over. */
	went(answer: AssistantMessage, model: string, skipped: readonly Skipped[]): void;
	connect(rung: Rung): Promise<Target>;
};

/** An entry passed over: used up until `until`, or (`0`) not usable in this session. */
export type Skipped = { readonly model: string; readonly until: number };

const failed = (model: Model<Api>, text: string): AssistantMessage => ({
	role: "assistant",
	content: [],
	api: model.api,
	provider: model.provider,
	model: model.id,
	usage: {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	},
	stopReason: "error",
	errorMessage: text,
	timestamp: Date.now(),
});

/** Until when each pool is passed over: a refusal's limit, or a window as full as its entry allows. */
const taken = busyLimits;

/** The most output tokens a request asks for, and how far a request too big to pay for is cut down. */
const OUTPUT_CAP = 32_000;
const SMALLEST_OUTPUT = 4_096;
const SMALLER_TRIES = 3;

async function route(
	routing: Routing,
	choice: string,
	context: Parameters<Provider["streamSimple"]>[1],
	options: SimpleStreamOptions | undefined,
	out: AssistantMessageEventStream,
): Promise<void> {
	const read = await routing.read();
	const state = { ...read, ladder: choice === DEEP_MODEL.id ? (read.deep ?? []) : read.ladder };
	if (state.ladder.length === 0)
		throw new Error(
			`Sub Maxxer has no models yet. Tell any conversation: "Set Sub Maxxer ${choice === DEEP_MODEL.id ? "Deep" : "Everyday"}: Claude first, then a cheap model."`,
		);
	let limits: Limits = Object.fromEntries(state.limits.map((limit) => [limit.pool, limit]));
	// The names people know the entries' models by, as far as this request learned them.
	const names = new Map<Rung, string>();
	const tried = new Set<Rung>();
	const unusable = new Map<Rung, string>();
	const nameOf = async (rung: Rung) => {
		if (!names.has(rung))
			names.set(
				rung,
				await routing.connect(rung).then(
					(target) => target.model.name,
					() => rung.model,
				),
			);
		return names.get(rung)!;
	};
	for (;;) {
		const now = Date.now();
		const busy = taken(state.ladder, limits, state.usage, now);
		const rung = firstFree(state.ladder, busy, now, (each) => !tried.has(each));
		const passed: Skipped[] = [];
		for (const each of state.ladder.slice(0, rung ? state.ladder.indexOf(rung) : undefined)) {
			const until = unusable.has(each) ? 0 : (busy[poolOf(each)]?.until ?? 0);
			if (unusable.has(each) || until > now) passed.push({ model: await nameOf(each), until });
		}
		if (rung === undefined) {
			const why = passed.map((each) => {
				if (each.until > 0) return `${each.model} is used up until ${new Date(each.until).toLocaleString()}`;
				return `${each.model} can't be used here`;
			});
			const errors = [...unusable.values()];
			throw new Error(`Sub Maxxer has nothing to send to. ${[...why, ...errors].join(". ")}`);
		}
		tried.add(rung);
		const pool = poolOf(rung);
		let target: Target;
		try {
			target = await routing.connect(rung);
		} catch (error) {
			// Signed out, taken away, or set up in a way Sub Maxxer can't use: the next entry may still answer.
			if (options?.signal?.aborted === true) throw error;
			unusable.set(rung, error instanceof Error ? error.message : String(error));
			continue;
		}
		names.set(rung, target.model.name);
		const model = { ...target.model, baseUrl: target.auth.baseUrl ?? target.model.baseUrl };
		// What a request may ask for at most: never more than the model's own, and never more than `OUTPUT_CAP`. A
		// service may refuse a request whose worst case its credits can't cover, which says nothing about the pool: the
		// cap is halved and the same model tried again (`isTooBig`).
		let cap = Math.min(options?.maxTokens ?? model.maxTokens, model.maxTokens, OUTPUT_CAP);
		let smaller = 0;
		let reading: Reading | undefined;
		// Held back until something real arrives, so a refusal can still go elsewhere unseen.
		let refused: string | undefined;
		// The end is handed on last, after what it tells of the limits is kept: the next request must see it.
		let end: Parameters<typeof out.push>[0] | undefined;
		for (;;) {
			reading = undefined;
			const inner = target.stream(model, context, {
				...options,
				maxTokens: cap,
				...(target.auth.apiKey === undefined ? {} : { apiKey: target.auth.apiKey }),
				headers: { ...options?.headers, ...target.auth.headers } as Record<string, string>,
				...(target.env === undefined ? {} : { env: target.env }),
				onResponse: async (response, of) => {
					reading = readUsage(new Headers(response.headers), Date.now()) ?? reading;
					await options?.onResponse?.(response, of);
				},
			});
			let begun = false;
			let start: Parameters<typeof out.push>[0] | undefined;
			refused = undefined;
			end = undefined;
			for await (const event of inner) {
				if (!begun && event.type === "start") {
					start = event;
					continue;
				}
				if (!begun && event.type === "error" && refusalOf(event.error.errorMessage ?? "") !== undefined) {
					refused = event.error.errorMessage ?? "";
					break;
				}
				if (!begun) {
					begun = true;
					if (start !== undefined) out.push(start);
				}
				if (event.type === "done" || event.type === "error") end = event;
				else out.push(event);
			}
			if (refused === undefined) break;
			// Too big to pay for: ask for less, on the same model, before giving up on it.
			if (isTooBig(refused) && smaller < SMALLER_TRIES && cap > SMALLEST_OUTPUT) {
				smaller += 1;
				cap = Math.max(SMALLEST_OUTPUT, Math.floor(cap / 2));
				continue;
			}
			break;
		}
		const before = state.usage.find((each) => each.pool === pool);
		if (reading !== undefined) {
			const message = end?.type === "done" ? end.message : undefined;
			const tokens = message ? message.usage.input + message.usage.output + message.usage.cacheWrite : 0;
			await routing.setUsage(track(pool, before, reading, tokens));
		}
		if (refused === undefined) {
			if (end?.type === "done") routing.went(end.message, target.model.name, [...passed]);
			if (end !== undefined) out.push(end);
			out.end();
			return;
		}
		// A request too big even at the smallest size is about the request, not a used-up pool: say why, and let the
		// next entry answer instead.
		if (isTooBig(refused)) {
			unusable.set(rung, `${target.model.name}: ${refused}`);
			continue;
		}
		// The service's own reset when its refusal gave one; else what the error says.
		const until = reading && fullUntil(track(pool, before, reading, 0), rung.switchAt ?? SWITCH_AT, Date.now());
		const limit = until ? { until, misses: 0 } : limitAfter(limits[pool], refused, Date.now());
		limits = { ...limits, [pool]: limit };
		await routing.setLimit({ pool, ...limit });
	}
}

/** Sub Maxxer as pi-ai's provider: what Pi calls for each request of its model. */
export function router(routing: () => Routing): Provider {
	const stream: Provider["streamSimple"] = (model, context, options) => {
		const out = createAssistantMessageEventStream();
		route(routing(), model.id, context, options, out).catch((error: unknown) => {
			const message = failed(model, error instanceof Error ? error.message : String(error));
			out.push({ type: "error", reason: "error", error: message });
			out.end(message);
		});
		return out;
	};
	return {
		id: MAXXER_PROVIDER,
		name: "Sub Maxxer",
		auth: { apiKey: { name: "none", resolve: async () => ({ auth: {} }) } },
		getModels: () => [],
		stream: stream as Provider["stream"],
		streamSimple: stream,
	};
}
