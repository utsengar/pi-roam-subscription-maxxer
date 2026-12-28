// Sub Maxxer's model provider kind, and what a session's worker asks the server: the orders, what ran out, how full each quota is.
import {
	arr,
	int,
	lit,
	method,
	obj,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { type ModelId, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { maxxerPlugin } from "./plugin.ts";

export const MAXXER_PROVIDER = "auto" as ProviderTypeId;

/** Its two models, each with an order of its own. The window and output are the least the entries behind it are expected to have. */
export const EVERYDAY_MODEL = {
	id: "subscriptions-first" as ModelId,
	name: "Sub Maxxer",
	api: "maxxer-auto",
	provider: MAXXER_PROVIDER,
	baseUrl: "http://localhost:0",
	reasoning: true,
	input: ["text", "image"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 200_000,
	maxTokens: 32_000,
};

/** The second choice. The first keeps its id from when it was the only one. */
export const DEEP_MODEL = { ...EVERYDAY_MODEL, id: "deep" as ModelId };

export const CHOICES = { everyday: "Everyday", deep: "Deep" } as const;
export type Choice = keyof typeof CHOICES;
const ChoiceSchema = union([lit("everyday"), lit("deep")]);

export const RungSchema = obj({
	provider: str({ min: 1, max: 200 }),
	model: str({ min: 1, max: 200 }),
	/** Stored by earlier versions and not used: the conversation's own thinking level applies. */
	thinking: opt(str({ max: 20 })),
	/** The model's name as people read it ("Claude Sonnet 5.6"), for the Sub Maxxer entry in the model menu. */
	name: opt(str({ max: 200 })),
	pool: opt(str({ max: 80 })),
	/** Percent of a window at which the entry is passed over (default 100: use it all). */
	switchAt: opt(int({ min: 1, max: 100 })),
});

export const LimitSchema = obj({ pool: str({ max: 200 }), until: int({ min: 0 }), misses: int({ min: 0 }) });

const WindowSchema = obj({
	window: str({ max: 20 }),
	used: int({ min: 0 }),
	resetsAt: int({ min: 0 }),
	sinceUsed: int({ min: 0 }),
	sinceTokens: int({ min: 0 }),
	rise: int(),
});

export const UsageSchema = obj({
	pool: str({ max: 200 }),
	windows: arr(WindowSchema),
	/** Until when the service refuses this pool (`0`: it doesn't). A reading older than its reset refuses nothing. */
	blockedUntil: int({ min: 0 }),
	readAt: int({ min: 0 }),
});

/** What the Settings part shows: the orders, what ran out, how full each quota is. */
export const SetupSchema = obj({
	ladder: arr(RungSchema),
	deep: arr(RungSchema),
	limits: arr(LimitSchema),
	usage: arr(UsageSchema),
});
export type Setup = Static<typeof SetupSchema>;

export const QuotaWindowSchema = obj({
	used: int({ min: 0, max: 100 }),
	minutes: int({ min: 1 }),
	reset: int({ min: 1 }),
});

/**
 * The provider of the two Sub Maxxer models, one per Pi. A request of one goes to a real model chosen at that moment.
 * (`auto` is what the kind was first called; things of it are stored under that name.)
 */
export const MaxxerKind = maxxerPlugin.thing("auto", {
	implements: ModelProvider,
	version: 1,
	seed: { name: "Sub Maxxer", input: {} },
	input: obj({}),
	state: { setup: SetupSchema },
	methods: {
		/** Puts another model in the place `at` of a choice's order (`name`: the model's, as people read it). */
		setSlot: method(obj({ choice: ChoiceSchema, at: int({ min: 0 }), provider: str(), model: str(), name: str() })),
		/** Moves the model in place `from` of a choice's order to place `to`. */
		move: method(obj({ choice: ChoiceSchema, from: int({ min: 0 }), to: int({ min: 0 }) })),
		checkQuota: method(obj({}), arr(QuotaWindowSchema)),
	},
	ticks: {
		rule: { label: messages.message("tickRule"), gives: ["setup"], atLeast: viewer },
		// No rung: Admin's.
		quota: { label: messages.message("quotaCheck"), gives: ["checkQuota"] },
		edit: { label: messages.message("tickEdit"), gives: ["rule", "setSlot", "move"] },
	},
});

/** The model that last answered a conversation (`pool` is its key), and why earlier entries were passed over. */
export const LastSchema = obj({ pool: str({ max: 200 }), model: str(), why: str(), at: int({ min: 0 }) });

export const StateSchema = obj({
	/** Everyday's order. */
	ladder: arr(RungSchema),
	/** Deep's order. */
	deep: arr(RungSchema),
	limits: arr(LimitSchema),
	usage: arr(UsageSchema),
	last: arr(LastSchema),
});
export type State = Static<typeof StateSchema>;

/** One pair of orders and one set of limits for the Pi. Session workers only. */
export const Switching = maxxerPlugin.remote("switching", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		read: method(obj({}), StateSchema),
		setLadder: method(obj({ choice: ChoiceSchema, ladder: arr(RungSchema) })),
		setLimit: method(LimitSchema),
		clearLimits: method(obj({})),
		setUsage: method(UsageSchema),
		setLast: method(LastSchema),
	},
});

/** What a conversation shows when Sub Maxxer changes the model: the new one, the one before, and why earlier ones are out. */
export type Said = {
	model: string;
	from: string;
	skipped: { model: string; until: number }[];
};

/** The line in the conversation. Shown only: the model never reads it. */
export const ModelEntry = maxxerPlugin.entry<Said>("model");
