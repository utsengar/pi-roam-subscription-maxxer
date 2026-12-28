// The plugin's texts people read: its Settings part.
import { maxxerPlugin } from "./plugin.ts";

export const messages = maxxerPlugin.messages({
	en: {
		title: "Sub Maxxer",
		tickRule: "See the order",
		tickEdit: "Change the models",
		everyday: "Everyday",
		deep: "Deep",
		actions: (model: string) => `Move ${model}`,
		up: "Move up",
		down: "Move down",
		orderHelp:
			"Pick Everyday or Deep in a conversation's model menu. Each request goes to the first model with quota left.",
		empty: "No models yet.",
		next: "Next request",
		usedUp: (until: string) => `Used up until ${until}`,
		percent: (window: string, used: number) => `${window} ${used}% used`,
		fiveHour: "5-hour",
		week: "weekly",
		quotaHeading: "OpenAI quota (from Codex)",
		quotaCheck: "Check quota",
		quotaButton: "Check",
		quotaManual: "Check your subscription usage",
		quotaHelp: "From the host’s Codex sign-in. Use the same ChatGPT account as Pi. Does not affect fallback.",
		quotaWindow: (used: number, reset: string) => `${used}% used · resets ${reset}`,
		quotaMinutes: (minutes: number) => `${minutes}-minute window`,
		quotaChecked: (time: string) => `Last checked ${time}`,
		noUsage: "usage not reported",
		others: "Connected, not in the order",
		models: (count: number) => (count === 1 ? "1 model" : `${count} models`),
		change: "Press a model to swap it, or ⋯ to move it. To add or remove one, tell any conversation, for example:",
		example: (order: string) => `“Set Sub Maxxer Everyday: ${order}.”`,
		joiner: ", then ",
	},
});
