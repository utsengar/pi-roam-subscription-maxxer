// The plugin's texts people read: its Settings part.
import { maxxerPlugin } from "./plugin.ts";

export const messages = maxxerPlugin.messages({
	en: {
		title: "Sub Maxxer",
		tickRule: "See the order",
		order: "Order of use",
		orderHelp: "Each request goes to the first one with quota left.",
		empty: "No order yet.",
		next: "Next request",
		usedUp: (until: string) => `Used up until ${until}`,
		percent: (window: string, used: number) => `${window} ${used}% used`,
		fiveHour: "5-hour",
		week: "weekly",
		noUsage: "usage not reported",
		others: "Connected, not in the order",
		models: (count: number) => (count === 1 ? "1 model" : `${count} models`),
		change: "To change the order, tell any conversation, for example:",
		example: (order: string) => `“Set Sub Maxxer: ${order}.”`,
		joiner: ", then ",
	},
});
