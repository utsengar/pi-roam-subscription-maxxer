// Auto's request: go down the rule to the first entry with quota left, send there, and on a refusal for a limit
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
import { AUTO_PROVIDER } from "./contract.ts";
import { firstFree, isLimit, type Limit, type Limits, limitAfter, poolOf, type Rung } from "./ladder.ts";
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
	read(): Promise<{ ladder: readonly Rung[]; limits: readonly (Limit & { pool: string })[]; usage: readonly Usage[] }>;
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
function taken(ladder: readonly Rung[], limits: Limits, usage: readonly Usage[], now: number): Limits {
	const all: Record<string, Limit> = { ...limits };
	for (const rung of ladder) {
		const pool = poolOf(rung);
		const known = usage.find((each) => each.pool === pool);
		const until = known && fullUntil(known, rung.switchAt ?? SWITCH_AT, now);
		if (until !== undefined && until > (all[pool]?.until ?? 0)) all[pool] = { until, misses: 0 };
	}
	return all;
}

async function route(
	routing: Routing,
	context: Parameters<Provider["streamSimple"]>[1],
	options: SimpleStreamOptions | undefined,
	out: AssistantMessageEventStream,
): Promise<void> {
	const state = await routing.read();
	if (state.ladder.length === 0)
		throw new Error('Auto has no rule yet. Tell any conversation: "Set Auto: Claude first, then a cheap model."');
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
			throw new Error(`Auto has nothing to send to. ${[...why, ...errors].join(". ")}`);
		}
		tried.add(rung);
		const pool = poolOf(rung);
		let target: Target;
		try {
			target = await routing.connect(rung);
		} catch (error) {
			// Signed out, taken away, or set up in a way Auto can't use: the next entry may still answer.
			if (options?.signal?.aborted === true) throw error;
			unusable.set(rung, error instanceof Error ? error.message : String(error));
			continue;
		}
		names.set(rung, target.model.name);
		let reading: Reading | undefined;
		const model = { ...target.model, baseUrl: target.auth.baseUrl ?? target.model.baseUrl };
		const inner = target.stream(model, context, {
			...options,
			...(options?.maxTokens === undefined ? {} : { maxTokens: Math.min(options.maxTokens, model.maxTokens) }),
			...(target.auth.apiKey === undefined ? {} : { apiKey: target.auth.apiKey }),
			headers: { ...options?.headers, ...target.auth.headers } as Record<string, string>,
			...(target.env === undefined ? {} : { env: target.env }),
			onResponse: async (response, of) => {
				reading = readUsage(new Headers(response.headers), Date.now()) ?? reading;
				await options?.onResponse?.(response, of);
			},
		});
		// Held back until something real arrives, so a refusal can still go elsewhere unseen.
		let begun = false;
		let start: Parameters<typeof out.push>[0] | undefined;
		let refused: string | undefined;
		// The end is handed on last, after what it tells of the limits is kept: the next request must see it.
		let end: Parameters<typeof out.push>[0] | undefined;
		for await (const event of inner) {
			if (!begun && event.type === "start") {
				start = event;
				continue;
			}
			if (!begun && event.type === "error" && isLimit(event.error.errorMessage ?? "")) {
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
		const before = state.usage.find((each) => each.pool === pool);
		if (reading !== undefined) {
			const message = refused === undefined ? await inner.result() : undefined;
			const tokens = message ? message.usage.input + message.usage.output + message.usage.cacheWrite : 0;
			await routing.setUsage(track(pool, before, reading, tokens));
		}
		if (refused === undefined) {
			if (end?.type === "done") routing.went(end.message, target.model.name, [...passed]);
			if (end !== undefined) out.push(end);
			out.end();
			return;
		}
		// The service's own reset when its refusal gave one; else what the error says.
		const until = reading && fullUntil(track(pool, before, reading, 0), 100, Date.now());
		const limit = until ? { until, misses: 0 } : limitAfter(limits[pool], refused, Date.now());
		limits = { ...limits, [pool]: limit };
		await routing.setLimit({ pool, ...limit });
	}
}

/** Auto as pi-ai's provider: what Pi calls for each request of the Auto model. */
export function router(routing: () => Routing): Provider {
	const stream: Provider["streamSimple"] = (model, context, options) => {
		const out = createAssistantMessageEventStream();
		route(routing(), context, options, out).catch((error: unknown) => {
			const message = failed(model, error instanceof Error ? error.message : String(error));
			out.push({ type: "error", reason: "error", error: message });
			out.end(message);
		});
		return out;
	};
	return {
		id: AUTO_PROVIDER,
		name: "Auto",
		auth: { apiKey: { name: "none", resolve: async () => ({ auth: {} }) } },
		getModels: () => [],
		stream: stream as Provider["stream"],
		streamSimple: stream,
	};
}
