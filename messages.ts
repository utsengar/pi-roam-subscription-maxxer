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
		noUsage: "usage not reported",
		others: "Connected, not in the order",
		models: (count: number) => (count === 1 ? "1 model" : `${count} models`),
		change: "Press a model to swap it, or ⋯ to move it. To add or remove one, tell any conversation, for example:",
		example: (order: string) => `“Set Sub Maxxer Everyday: ${order}.”`,
		joiner: ", then ",
	},
});
