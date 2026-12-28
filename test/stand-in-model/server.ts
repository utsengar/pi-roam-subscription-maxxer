// The stand-in providers on the server.
import { constant, defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelId,
	type ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { standInPlugin, VENDORS } from "./contract.ts";

export default defineFacet((host, self) => {
	self.contribute(
		ModelDefinitions,
		VENDORS.map(({ kind, models }) => ({
			kind: kind.name,
			definition: async (_thing: unknown, model: ModelId) => models.find(({ id }) => id === model),
		})),
	);
	for (const { short, name, kind, models } of VENDORS) {
		const promptCacheValue = standInPlugin.thingValue(kind, `${short}-prompt-cache`, {
			version: 1,
			schema: PromptCache,
			empty: DEFAULT_PROMPT_CACHE,
		});
		const rows = standInPlugin.local(`${short}-rows`, { version: 1, params: {}, members: { rows: ModelRows } });
		const infos = models.map(({ id, name, reasoning, contextWindow, cost }) => ({
			thinkingLevels: ["off" as const],
			model: id,
			name,
			reasoning,
			contextWindow,
			cost,
		}));
		host.serve(rows, (_params, object) => ({ rows: modelRows(object, constant(infos)) }));
		thingServer(host, kind, {
			values: [promptCacheValue],
			implement: ({ thing, self: object }) => {
				const promptCache = promptCacheValue.at(object, thing);
				return {
					info: constant({
						providerType: models[0]!.provider,
						providerName: name,
						method: "api_key" as const,
						status: "signedIn" as const,
						catalog: { kind: "listed" as const },
					}),
					models: object.list("models", object.get(rows, {}).rows).value,
					authorize: async () => ({ auth: { apiKey: "x" } }),
					signInAgain: async () => {
						throw invalid("args", "demo.model: nothing to sign in to");
					},
					modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
					refreshModels: async () => {
						throw invalid("args", "demo.model: nothing to refresh");
					},
					promptCache: promptCache.value,
					setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
				};
			},
		});
	}
});
