// Auto's provider on the server, and the rule, limits and usage every session shares.
import { allow, constant, defineFacet, deny, invalid, method, obj, str } from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt, PromptCache } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { AUTO_MODEL, AUTO_PROVIDER, AutoKind, type State, StateSchema, Switching } from "./contract.ts";
import { maxxerPlugin } from "./plugin.ts";

/** One row per value (`ladder`, `limits`, `usage`, `last`), each as JSON. */
const Values = maxxerPlugin.table("values", { version: 1, columns: { name: str(), value: str() }, key: ["name"] });

const Store = maxxerPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		read: method(obj({}), StateSchema),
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
	host.serve(Rows, (_params, object) => ({ rows: modelRows(object, constant(INFOS)) }));
	thingServer(host, AutoKind, {
		values: [PromptCacheValue],
		implement: ({ thing, self: object }) => {
			const promptCache = PromptCacheValue.at(object, thing);
			return {
				info: constant({
					providerType: AUTO_PROVIDER,
					providerName: "Auto",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: object.list("models", object.get(Rows, {}).rows).value,
				// It signs in to nothing: each request is authorized by the model it goes to.
				authorize: async () => ({ auth: {} }),
				signInAgain: async () => {
					throw invalid("args", "subscription-maxxer: Auto has nothing to sign in to");
				},
				modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
				refreshModels: async () => {
					throw invalid("args", "subscription-maxxer: Auto has nothing to refresh");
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
		return {
			read: (_args, ctx) =>
				object.tx(async (tx) => {
					const list = async (name: string) => JSON.parse((await tx.get(values, { name }))?.value ?? "[]");
					return {
						ladder: await list("ladder"),
						limits: await list("limits"),
						usage: await list("usage"),
						last: await list("last"),
					} as State;
				}, ctx),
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
