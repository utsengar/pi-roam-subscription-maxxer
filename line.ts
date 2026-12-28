// The words of the line a conversation shows when Sub Maxxer changes the model.
import type { Said } from "./contract.ts";

const when = (at: number, now: number): string => {
	const time = new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
	const day = new Date(at).toLocaleDateString([], { weekday: "short" });
	return new Date(at).toDateString() === new Date(now).toDateString() ? time : `${day} ${time}`;
};

export function lineOf({ model, from, skipped }: Said, now: number): string {
	const why = skipped
		.map(({ model, until }) =>
			until > 0 ? `${model} is used up until ${when(until, now)}.` : `${model} can't be used here.`,
		)
		.join(" ");
	if (why !== "") return `Sub Maxxer ${from === "" ? "is using" : "switched to"} ${model}. ${why}`;
	return from === ""
		? `Sub Maxxer is using ${model}.`
		: `Sub Maxxer switched from ${from} to ${model}, first in your order.`;
}
