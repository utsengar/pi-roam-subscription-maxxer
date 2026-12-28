// The request code against two local stand-in services: it goes to the first entry, moves on within the same
// request when that one refuses for a limit or its headers say it is full, and comes back after the reset.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { type Api, type Model, openAICompletionsApi, type Provider } from "@earendil-works/pi-roam/v1/worker";
import { DEEP_MODEL, EVERYDAY_MODEL } from "../contract.ts";
import type { Limit } from "../ladder.ts";
import { type Routing, router } from "../router.ts";
import type { Usage } from "../usage.ts";

let refusing: "" | "limit" | "broken" = "";
let used = "0.10";
/** Above this many output tokens the stand-ins refuse for the request's cost alone, as OpenRouter does. */
let tooBigOver = 0;
const asked: string[] = [];
/** What each stand-in was asked for, per request, in output tokens. */
const sizes: Record<string, number[]> = {};
const servers: Server[] = [];
const urls: Record<string, string> = {};

function standIn(name: string): Promise<void> {
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", () => {
			asked.push(name);
			const sent = JSON.parse(body || "{}") as { max_tokens?: number; max_completion_tokens?: number };
			const askedFor = Number(sent.max_tokens ?? sent.max_completion_tokens ?? 0);
			sizes[name] = [...(sizes[name] ?? []), askedFor];
			if (tooBigOver > 0 && askedFor > tooBigOver) {
				response.writeHead(402, { "content-type": "application/json", "x-should-retry": "false" });
				response.end(
					JSON.stringify({
						error: {
							message: `This request requires more credits, or fewer max_tokens. You requested up to ${askedFor} tokens, but can only afford ${tooBigOver}.`,
						},
					}),
				);
				return;
			}
			if (name === "plan" && refusing !== "") {
				response.writeHead(refusing === "limit" ? 429 : 500, {
					"content-type": "application/json",
					"x-should-retry": "false",
				});
				const message = refusing === "limit" ? "You have hit your usage limit. Try again in ~1 sec." : "Boom.";
				response.end(JSON.stringify({ error: { message } }));
				return;
			}
			response.writeHead(200, {
				"content-type": "text/event-stream",
				...(name === "plan"
					? {
							"anthropic-ratelimit-unified-5h-utilization": used,
							"anthropic-ratelimit-unified-5h-reset": String(Math.ceil(Date.now() / 1000) + 1),
						}
					: {}),
			});
			const chunk = (delta: object, finish: string | null) =>
				`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: name, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
			response.end(
				`${chunk({ role: "assistant", content: `from ${name}` }, null)}${chunk({}, "stop")}data: [DONE]\n\n`,
			);
		});
	});
	servers.push(server);
	return new Promise((done) =>
		server.listen(0, "127.0.0.1", () => {
			urls[name] = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
			done();
		}),
	);
}

before(async () => {
	await standIn("plan");
	await standIn("cheap");
});
after(() => {
	for (const server of servers) server.close();
});

/** Sub Maxxer over the two stand-ins, its limits and usage kept in memory. */
function maxxer(
	ladder = [
		{ provider: "plan", model: "plan" },
		{ provider: "cheap", model: "cheap" },
	],
) {
	const limits = new Map<string, Limit & { pool: string }>();
	const usage = new Map<string, Usage>();
	const went: { model: string; skipped: readonly { model: string }[] }[] = [];
	const routing: Routing = {
		read: async () => ({
			ladder,
			deep: [...ladder].reverse(),
			limits: [...limits.values()],
			usage: [...usage.values()],
		}),
		setLimit: async (limit) => limits.set(limit.pool, limit),
		setUsage: async (each) => usage.set(each.pool, each),
		went: (_answer, model, skipped) => {
			went.push({ model, skipped });
		},
		connect: async (rung) => {
			if (rung.model === "gone") throw new Error("signed out");
			return {
				model: {
					...EVERYDAY_MODEL,
					id: rung.model,
					api: "openai-completions",
					provider: rung.provider,
					baseUrl: urls[rung.model]!,
					reasoning: false,
				} as unknown as Model<Api>,
				stream: openAICompletionsApi().streamSimple,
				auth: { apiKey: "x" },
			};
		},
	};
	const provider = router(() => routing);
	const ask = async (signal?: AbortSignal, model = EVERYDAY_MODEL) => {
		asked.length = 0;
		const context = { messages: [{ role: "user", content: "Go.", timestamp: 0 }] } as unknown as Parameters<
			Provider["streamSimple"]
		>[1];
		const answer = await provider
			.streamSimple(model as unknown as Model<Api>, context, signal ? { signal } : {})
			.result();
		const text = answer.content.map((part) => (part.type === "text" ? part.text : "")).join("");
		return { text, error: answer.errorMessage, asked: [...asked] };
	};
	return { ask, went, limits };
}

it("sends to the first entry", async () => {
	refusing = "";
	used = "0.10";
	assert.deepEqual((await maxxer().ask()).asked, ["plan"]);
});

it("follows Deep's own order when Deep is the model chosen", async () => {
	refusing = "";
	used = "0.10";
	assert.deepEqual((await maxxer().ask(undefined, DEEP_MODEL)).asked, ["cheap"]);
});

it("asks for less output rather than calling a pool used up, when the request is too big to pay for", async () => {
	const a = maxxer();
	refusing = "";
	// The first entry says it is full, so the next request goes to the paid one, which refuses any request above 4096.
	used = "1";
	await a.ask();
	sizes.cheap = [];
	tooBigOver = 4_096;
	const answer = await a.ask();
	assert.equal(answer.text, "from cheap");
	assert.equal(answer.error, undefined);
	// Asking for less each time: the model's most, then halves of it, down to the one it can afford.
	assert.deepEqual(sizes.cheap, [32_000, 16_000, 8_000, 4_096]);
	// Not a used-up pool: the next request may use it at once.
	assert.deepEqual([...a.limits.keys()], []);
	tooBigOver = 0;
	used = "0.10";
	// The window it said was full resets a second later: the first entry takes the next request again.
	await delay(2200);
	assert.deepEqual((await a.ask()).asked, ["plan"]);
});

it("says why when the request is too big even at the smallest size", async () => {
	const a = maxxer();
	refusing = "";
	used = "1";
	await a.ask();
	tooBigOver = 1_000;
	const answer = await a.ask();
	assert.match(answer.error ?? "", /fewer max_tokens/);
	// Still not a used-up pool: only this request was too big.
	assert.deepEqual([...a.limits.keys()], []);
	tooBigOver = 0;
	used = "0.10";
});

it("moves on inside the same request when refused for a limit, stays away, and comes back", async () => {
	const a = maxxer();
	refusing = "limit";
	used = "0.10";
	const first = await a.ask();
	assert.deepEqual(first.asked, ["plan", "cheap"]);
	assert.equal(first.text, "from cheap");
	assert.equal(first.error, undefined);
	assert.deepEqual(
		a.went.at(-1)!.skipped.map((each) => each.model),
		[EVERYDAY_MODEL.name],
	);
	assert.deepEqual((await a.ask()).asked, ["cheap"]);
	refusing = "";
	await delay(1100);
	assert.deepEqual((await a.ask()).asked, ["plan"]);
});

it("passes over an entry its headers say is full, until the reset", async () => {
	const a = maxxer();
	refusing = "";
	used = "1.00";
	assert.deepEqual((await a.ask()).asked, ["plan"]);
	assert.deepEqual((await a.ask()).asked, ["cheap"]);
	await delay(2100);
	used = "0.10";
	assert.deepEqual((await a.ask()).asked, ["plan"]);
});

it("does not move on for an error that is not a limit", async () => {
	refusing = "broken";
	const answer = await maxxer().ask();
	assert.deepEqual(answer.asked, ["plan"]);
	assert.match(answer.error ?? "", /Boom|500/);
});

it("says so when every entry is used up", async () => {
	refusing = "limit";
	const answer = await maxxer([{ provider: "plan", model: "plan" }]).ask();
	assert.match(answer.error ?? "", /nothing to send to.*used up until/);
});

it("passes over an entry that can't be used, and says so", async () => {
	refusing = "";
	used = "0.10";
	const a = maxxer([
		{ provider: "gone", model: "gone" },
		{ provider: "cheap", model: "cheap" },
	]);
	const answer = await a.ask();
	assert.deepEqual(answer.asked, ["cheap"]);
	assert.deepEqual(a.went.at(-1)!.skipped, [{ model: "gone", until: 0 }]);
});

it("does not try another model once you stop the answer", async () => {
	refusing = "";
	const stopped = new AbortController();
	stopped.abort();
	const answer = await maxxer().ask(stopped.signal);
	assert.deepEqual(answer.asked, []);
	assert.ok(answer.error !== undefined);
});

it("says what to do when there are no models", async () => {
	const answer = await maxxer([]).ask();
	assert.match(answer.error ?? "", /no models yet/);
});
