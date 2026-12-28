// In a session's worker: Sub Maxxer's request code, and the tools that set its orders and say what it did.
import {
	arr,
	type Context,
	contribute,
	defineFacet,
	int,
	lit,
	nul,
	obj,
	opt,
	reportError,
	str,
	union,
	until,
} from "@earendil-works/pi-roam/v1";
import { type ModelId, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	type Api,
	anthropicMessagesApi,
	type ConversationId,
	chord,
	defineExtension,
	GenerationTask,
	googleGenerativeAIApi,
	hook,
	type Model,
	mistralConversationsApi,
	openAICompletionsApi,
	openAIResponsesApi,
	type ProviderStreams,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	HarnessPlugins,
	HeldThings,
	SessionHarness,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { DEEP_MODEL, EVERYDAY_MODEL, MaxxerKind, ModelEntry, RungSchema, StateSchema, Switching } from "./contract.ts";
import { poolOf, type Rung } from "./ladder.ts";
import { maxxerPlugin } from "./plugin.ts";
import { type Routing, router, type Skipped, type Target } from "./router.ts";
import { tokensLeft } from "./usage.ts";

const LeftSchema = obj({
	pool: str(),
	window: str(),
	percentUsed: int(),
	resets: str(),
	tokensLeft: union([int(), nul()]),
	readAt: str(),
});

const APIS: Readonly<Record<string, () => ProviderStreams>> = {
	"anthropic-messages": anthropicMessagesApi,
	"openai-completions": openAICompletionsApi,
	"openai-responses": openAIResponsesApi,
	"google-generative-ai": googleGenerativeAIApi,
	"mistral-conversations": mistralConversationsApi,
};

const connectServer = (ctx: Parameters<Parameters<typeof chord>[0]>[0]) => ctx.get(Switching, {});
type Server = Awaited<ReturnType<typeof connectServer>>;

/** For a tool: the server, through its harness context. */
const server = <T>(context: Context, call: (switching: Server, ctx: Context) => Promise<T>): Promise<T> =>
	chord(async (ctx) => call(await connectServer(ctx), ctx), context);

const status = defineTool({
	name: "maxxer__status",
	description:
		"Reads Sub Maxxer: the order of Everyday (`ladder`) and of Deep (`deep`), best first, which model the last request went to and why, which quotas are used up and until when, and `left`: per quota and window the percent used, when it resets, and roughly the tokens left (only once it can be told; it is an estimate, say so).",
	parameters: obj({}),
	structuredOutputSchema: obj({ state: StateSchema, left: arr(LeftSchema) }),
	replay: "safe",
	execute: async (_args, _api, context) => {
		const state = await server(context, (s, ctx) => s.read({}, ctx));
		const left = state.usage.flatMap((usage) =>
			usage.windows.map((window) => ({
				pool: usage.pool,
				window: window.window,
				percentUsed: window.used,
				resets: new Date(window.resetsAt).toISOString(),
				tokensLeft: tokensLeft(window) ?? null,
				readAt: new Date(usage.readAt).toISOString(),
			})),
		);
		return answered({ state, left });
	},
});

const clear = defineTool({
	name: "maxxer__forget_limits",
	description: "Treats every quota as available again. Only when the person says a limit has reset.",
	parameters: obj({ reason: str({ max: 200 }) }),
	structuredOutputSchema: obj({}),
	execute: async (_args, _api, context) => {
		await server(context, (s, ctx) => s.clearLimits({}, ctx));
		return answered({});
	},
});

const drill = defineTool({
	name: "maxxer__pretend_used_up",
	description:
		"A practice run: Sub Maxxer treats the quota of Everyday's first entry as used up for `minutes`, so the next requests go to the next one. Only when the person asks to try the switching.",
	parameters: obj({ minutes: int({ min: 1, max: 60 }) }),
	structuredOutputSchema: obj({}),
	execute: async ({ minutes }, _api, context) => {
		await server(context, async (s, ctx) => {
			const [first] = (await s.read({}, ctx)).ladder;
			if (first !== undefined)
				await s.setLimit({ pool: poolOf(first), until: Date.now() + minutes * 60_000, misses: 0 }, ctx);
		});
		return answered({});
	},
});

export default defineFacet((host) => {
	contribute(host, maxxerPlugin.id("switcher"), (self) => {
		const harness = self.registry(SessionHarness);
		const runtime = self.registry(WorkerRuntime);
		const held = self.registry(HeldThings);
		const requests = self.registry(ModelProviderCode);
		let live: Context | undefined;
		let switching: Server | undefined;

		// What each answer under way went to, by the answer's time, until the generation says whose it was.
		const notes = new Map<number, { model: string; skipped: readonly Skipped[] }>();

		const workspace = () => {
			const id = harness.value?.objects?.here.info.value.workspace;
			if (id === undefined) throw new Error("subscription-maxxer: the session is not ready");
			return id;
		};

		/** An entry's model, with the sign-in Pi holds for this session. */
		const connect = async (rung: Rung): Promise<Target> => {
			const ctx = live!;
			const models = runtime.value.host.hold(SessionModels, { workspace: workspace(), agents: "own" }, ctx);
			try {
				await until(models.complete, (complete) => complete === true, ctx);
				const provider = rung.provider as ProviderId;
				const found = await models.definition?.({ provider, model: rung.model as ModelId }, ctx);
				const entry = [...(held.value?.things.values() ?? [])].flat().find((each) => each.thing === rung.provider);
				const ref = entry?.ref as
					| { authorize?: (args: object, ctx: Context) => Promise<{ auth: Target["auth"]; env?: Target["env"] }> }
					| undefined;
				const kind = entry === undefined ? undefined : requests.value.get(entry.kind)?.value;
				if (found === undefined || ref?.authorize === undefined || kind === undefined)
					throw new Error(`Sub Maxxer: this session can't use ${rung.model}`);
				const { auth, env } = await ref.authorize({}, ctx);
				const model = found as Model<Api>;
				// The provider's own request code, as Pi calls it (Codex's too); a model on another API than its
				// provider streams goes through that API's.
				const own = await kind.load();
				if (own.getModels().some((each) => each.api === model.api))
					return { model: { ...model, provider: own.id }, stream: own.streamSimple.bind(own), auth, env };
				const api = APIS[model.api];
				if (api === undefined) throw new Error(`Sub Maxxer can't send to a ${model.api} model: ${rung.model}`);
				return { model: { ...model, provider: own.id }, stream: api().streamSimple, auth, env };
			} finally {
				models.release();
			}
		};

		const routing = (): Routing => ({
			read: () => switching!.read({}, live!),
			setLimit: (limit) => switching!.setLimit(limit, live!),
			setUsage: (usage) => switching!.setUsage({ ...usage, windows: [...usage.windows] }, live!),
			went: (answer, model, skipped) => {
				notes.set(answer.timestamp, { model, skipped });
			},
			connect,
		});

		thingHarness(self, MaxxerKind);
		self.contribute(ModelProviderCode, [{ kind: MaxxerKind.name, load: async () => router(routing) }]);

		const setOrder = defineTool({
			name: "maxxer__set_order",
			description:
				"Sets the order of one of Sub Maxxer's two models, Everyday (the default) or Deep, for every session of this Pi: the models to use, best first (subscriptions, then paid ones). Only when the person asks. `provider` is a provider's id or name and `model` a model id, as pi__providers__model_provider__models answers them. Answers `chosen`, the model of that choice to set for a conversation or session. `switchAt`: percent of a limit at which to leave an entry (default 100).",
			parameters: obj({ models: arr(RungSchema), choice: opt(union([lit("everyday"), lit("deep")])) }),
			structuredOutputSchema: obj({ chosen: union([obj({ provider: str(), model: str() }), nul()]) }),
			execute: async ({ models: list, choice = "everyday" }, _api, context) => {
				const offered =
					(await chord(async (ctx) => {
						const models = await ctx.get(SessionModels, { workspace: workspace(), agents: "own" });
						await until(models.complete, (complete) => complete === true, ctx);
						return models.list?.({ query: "" }, ctx);
					}, context)) ?? [];
				const found = list.map((rung) => {
					const row = offered.find(
						(row) =>
							(row.provider === rung.provider || row.name === rung.provider) &&
							!row.models.some((each) => each.model === EVERYDAY_MODEL.id) &&
							row.models.some((each) => each.model === rung.model),
					);
					const info = row?.models.find((each) => each.model === rung.model);
					if (row === undefined || info === undefined)
						throw new Error(
							`subscription-maxxer: not a model Sub Maxxer can use: ${rung.provider}/${rung.model}`,
						);
					return { ...rung, provider: row.provider, name: info.name };
				});
				await server(context, (s, ctx) => s.setLadder({ choice, ladder: found }, ctx));
				const own = offered.find((row) => row.models.some((each) => each.model === EVERYDAY_MODEL.id));
				const model = (choice === "deep" ? DEEP_MODEL : EVERYDAY_MODEL).id;
				return answered({ chosen: own ? { provider: own.provider, model } : null });
			},
		});

		/** Writes the model into the conversation when it is not the one that answered it before. */
		const say = async (id: ConversationId, at: number, context: Context) => {
			const note = notes.get(at);
			if (note === undefined) return;
			notes.delete(at);
			const conversation = await harness.value?.durable.conversation(id, context);
			if (conversation === undefined) return;
			const pool = `${workspace()}/${id}`;
			const before = (await switching!.read({}, live!)).last.find((each) => each.pool === pool)?.model ?? "";
			if (before === note.model) return;
			const why = note.skipped
				.map((each) => `${each.model} ${each.until > 0 ? "used up" : "not usable"}`)
				.join("; ");
			await switching!.setLast({ pool, model: note.model, why, at: Date.now() }, live!);
			await conversation.commit(async (tx) => {
				await conversation.admit(tx, {
					type: "write",
					requestId: `maxxer-${at}`,
					entry: { kind: ModelEntry.kind, data: { model: note.model, from: before, skipped: [...note.skipped] } },
				});
			}, context);
		};

		self.contribute(HarnessPlugins, [
			defineExtension({
				name: maxxerPlugin.id("switch"),
				tools: [status, setOrder, drill, clear],
				hooks: [
					hook(GenerationTask, {
						afterResponse: async (message, api, context) => {
							// The line is a courtesy: it never fails the answer.
							await say(api.conversationId, message.timestamp, context).catch((error: unknown) =>
								reportError("subscription-maxxer: the model was not written", error, context),
							);
						},
					}),
				],
			}),
		]);
		self.onLive(async (ctx) => {
			live = ctx;
			switching = runtime.value.host.hold(Switching, {}, ctx);
		});
	});
});
