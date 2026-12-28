// Sub Maxxer's provider on the server, and the rule, limits and usage every session shares.
import {
	allow,
	arr,
	constant,
	defineFacet,
	deny,
	invalid,
	method,
	obj,
	query,
	str,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt, PromptCache } from "@earendil-works/pi-roam/v1/providers";
import { Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import {
	AUTO_MODEL,
	AUTO_PROVIDER,
	AutoKind,
	LimitSchema,
	RungSchema,
	type State,
	StateSchema,
	Switching,
	UsageSchema,
} from "./contract.ts";
import { autoName } from "./ladder.ts";
import { maxxerPlugin } from "./plugin.ts";

/** One row per value (`ladder`, `limits`, `usage`, `last`), each as JSON. */
const Values = maxxerPlugin.table("values", { version: 1, columns: { name: str(), value: str() }, key: ["name"] });

/**
 * What was written of the `usage` rows: a row from before 0.3.2 kept `blocked`, a bool, instead of `blockedUntil`;
 * it blocks nothing now.
 */
const usageRows = (rows: unknown): State["usage"] =>
	(Array.isArray(rows) ? rows : []).map((each) => {
		const { blocked: _blocked, ...rest } = each as Record<string, unknown>;
		return { blockedUntil: 0, ...rest };
	}) as State["usage"];

const HeadSchema = obj({ ladder: arr(RungSchema), limits: arr(LimitSchema), usage: arr(UsageSchema) });
type Head = { ladder: State["ladder"]; limits: State["limits"]; usage: State["usage"] };

const Store = maxxerPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		read: method(obj({}), StateSchema),
		/** Only what the menu's name is worked out from: the rule, what ran out, how full it is. */
		head: HeadSchema,
		change: method(obj({ name: str(), id: str(), item: str() })),
	},
});

const PromptCacheValue = maxxerPlugin.thingValue(AutoKind, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

const Rows = maxxerPlugin.local("model-rows", { version: 1, params: {}, members: { rows: ModelRows } });

const INFOS = [
	{
		model: AUTO_MODEL.id,
		name: AUTO_MODEL.name,
		reasoning: AUTO_MODEL.reasoning,
		// Pi 1.12 lists a model's thinking levels; 1.10 has no such field.
		thinkingLevels: ["off" as const, "minimal" as const, "low" as const, "medium" as const, "high" as const],
		contextWindow: AUTO_MODEL.contextWindow,
		cost: AUTO_MODEL.cost,
	},
];

export default defineFacet((host, self) => {
	// Installs from before 0.3.0 still name the provider thing Auto; its seed is Sub Maxxer now.
	let first: (thing: ThingId) => void = () => {};
	const seen = new Promise<ThingId>((resolve) => {
		first = resolve;
	});
	host.serve(Rows, (_params, object) => {
		const things = object.get(Things, {});
		object.onLive(async (ctx) => {
			const thing = await seen;
			if ((await things.nameOf({ thing }, ctx)) === "Auto") await things.rename({ thing, name: "Sub Maxxer" }, ctx);
		});
		// The menu's name follows the rule and the limits: the model a request now would go to.
		const store = object.get(Store, {});
		const infos = object.derive([store.head], ([head]) => [
			{ ...INFOS[0], name: autoName(head.ladder, head.limits, head.usage, Date.now(), "Not set up") },
		]);
		return { rows: modelRows(object, infos) };
	});
	thingServer(host, AutoKind, {
		values: [PromptCacheValue],
		implement: ({ thing, self: object }) => {
			first(thing);
			const promptCache = PromptCacheValue.at(object, thing);
			return {
				info: constant({
					providerType: AUTO_PROVIDER,
					providerName: "Sub Maxxer",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: object.list("models", object.get(Rows, {}).rows).value,
				// It signs in to nothing: each request is authorized by the model it goes to.
				authorize: async () => ({ auth: {} }),
				signInAgain: async () => {
					throw invalid("args", "subscription-maxxer: Sub Maxxer has nothing to sign in to");
				},
				modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
				refreshModels: async () => {
					throw invalid("args", "subscription-maxxer: Sub Maxxer has nothing to refresh");
				},
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
	});
	self.contribute(ModelDefinitions, [
		{
			kind: AutoKind.name,
			definition: async (_thing, model) => (model === AUTO_MODEL.id ? AUTO_MODEL : undefined),
		},
	]);

	host.serve(Store, (_params, object) => {
		const values = object.table(Values);
		// Live: read once, and again after every commit that writes `Values`.
		const all = object.query(
			values,
			query(Values).orderBy((row) => row.name, "asc"),
			16,
		);
		const list = (tx: Parameters<Parameters<typeof object.tx>[0]>[0], name: string) =>
			tx.get(values, { name }).then((row) => JSON.parse(row?.value ?? "[]"));
		return {
			read: (_args, ctx) =>
				object.tx(
					async (tx) =>
						({
							ladder: await list(tx, "ladder"),
							limits: await list(tx, "limits"),
							usage: usageRows(await list(tx, "usage")),
							last: await list(tx, "last"),
						}) as State,
					ctx,
				),
			head: object.derive([all], ([rows]) => {
				const get = (name: string) => JSON.parse(rows.find((row) => row.name === name)?.value ?? "[]");
				return { ladder: get("ladder"), limits: get("limits"), usage: usageRows(get("usage")) } as Head;
			}),
			// `id` `""`: `item` is the whole value. Else the entry of that pool is replaced by `item`.
			change: ({ name, id, item }, ctx) =>
				object.tx(async (tx) => {
					let value = item;
					if (id !== "") {
						const before: { pool: string }[] = JSON.parse((await tx.get(values, { name }))?.value ?? "[]");
						// The newest 500: `last` gets an entry per conversation.
						value = JSON.stringify([...before.filter((each) => each.pool !== id), JSON.parse(item)].slice(-500));
					}
					if ((await tx.get(values, { name })) === undefined) tx.put(values, { name, value });
					else tx.update(values, { name }, { value });
					return null;
				}, ctx),
		};
	});
	host.serve(
		Switching,
		(_params, _principal, _admitted, object) => {
			const store = object.get(Store, {});
			const change = (name: string, id: string, value: unknown, ctx: Parameters<typeof store.change>[1]) =>
				store.change({ name, id, item: JSON.stringify(value) }, ctx);
			return {
				read: (_args, ctx) => store.read({}, ctx),
				setLadder: ({ ladder }, ctx) => change("ladder", "", ladder, ctx),
				setLimit: (limit, ctx) => change("limits", limit.pool, limit, ctx),
				clearLimits: (_args, ctx) => change("limits", "", [], ctx),
				setUsage: (usage, ctx) => change("usage", usage.pool, usage, ctx),
				setLast: (last, ctx) => change("last", last.pool, last, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("subscription-maxxer: a session's worker only"),
				),
		},
	);
});
