import assert from "node:assert/strict";
// Screenshots of the line a conversation shows, in a throwaway Pi with a stand-in model service.
// MAXXER_SHOTS=<folder> CHROMIUM_BIN=<chrome> node --import @earendil-works/pi-roam/v1/testing/register \
// --test test/screenshots.test.ts
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, PHONE, person } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT = process.env.MAXXER_SHOTS;

let limited = false;
type Message = { role: string; content: string | { text?: string }[] };
const textOf = (message: Message) =>
	typeof message.content === "string" ? message.content : message.content.map((part) => part.text ?? "").join("");

const SET = `const { auto } = await tools.maxxer__set_auto({ models: [{ provider: "Demo", model: "claude", pool: "claude" }, { provider: "Demo", model: "deepseek", pool: "deepseek" }] });
await tools.maxxer__set_auto({ choice: "deep", models: [{ provider: "Demo", model: "opus", pool: "claude" }, { provider: "Demo", model: "deepseek", pool: "deepseek" }] });
await tools.pi__sessions__session__configure({ model: { ...auto, thinking: "off" } });`;

const service = createServer((request, response) => {
	let body = "";
	request.on("data", (chunk) => {
		body += chunk;
	});
	request.on("end", () => {
		const { model, messages } = JSON.parse(body) as { model: string; messages: Message[] };
		if (model === "claude" && limited) {
			response.writeHead(429, { "content-type": "application/json", "x-should-retry": "false" });
			response.end(JSON.stringify({ error: { message: "You have hit your usage limit. Try again in ~3h." } }));
			return;
		}
		const prompt = textOf(messages.findLast((each) => each.role === "user") as Message);
		let delta: object = { role: "assistant", content: "Got it." };
		let finish = "stop";
		if (/Set Sub Maxxer/.test(prompt)) {
			if (messages.at(-1)?.role === "user") {
				const call = { name: "codemode", arguments: JSON.stringify({ code: SET }) };
				delta = { role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: call }] };
				finish = "tool_calls";
			} else delta = { role: "assistant", content: "Sub Maxxer is set: Claude first, then DeepSeek." };
		} else if (/dinner/.test(prompt)) delta = { role: "assistant", content: "Lemon chickpea pasta, 20 minutes." };
		else if (/shopping/.test(prompt))
			delta = { role: "assistant", content: "Pasta, chickpeas, two lemons, garlic, parsley." };
		response.writeHead(200, { "content-type": "text/event-stream" });
		const chunk = (d: object, f: string | null) =>
			`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
		response.end(`${chunk(delta, null)}${chunk({}, finish)}data: [DONE]\n\n`);
	});
});

it("shows which model answers, and why it changed", { skip: OUT === undefined, timeout: 300_000 }, async (t) => {
	await new Promise<void>((done) => service.listen(0, "127.0.0.1", done));
	process.env.STAND_IN_URL = `http://127.0.0.1:${(service.address() as { port: number }).port}/v1`;
	await mkdir(OUT!, { recursive: true });
	// A plugin can't lie inside another, so the stand-in model is loaded from a throwaway folder.
	const home = await mkdtemp(join(tmpdir(), "maxxer-shots-"));
	const model = join(home, "stand-in-model");
	await cp(join(ROOT, "test/stand-in-model"), model, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(home, "node_modules"));
	const { FauxModelProvider } = await import("./stand-in-model/contract.ts");
	const page = await openPage(
		{
			plugins: [ROOT, model],
			// A made-up person, so no screenshot shows who ran it.
			as: async (server, ctx) => {
				const pi = await server.host.root(async (root) => (await root.get(Things, {})).pi({}, root), ctx);
				return person(server, { name: "Alex", in: [pi], role: "admin" }, ctx);
			},
			viewport: DESKTOP,
			colorScheme: "dark",
			allowWarnings: "a bare test Pi",
		},
		context,
	);
	t.after(async () => {
		await page.close(context);
		service.close();
		await rm(home, { recursive: true, force: true });
	});
	const { browser, server } = page;
	const by = { kind: "person", person: page.as.person } as const;
	const path = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const { thing } = await makeThing(things, FauxModelProvider, { workspace: pi, name: "Demo", input: {}, by }, ctx);
		await makeThing(things, FauxModelProvider, { workspace: pi, name: "Spare", input: {}, by }, ctx);
		const input = { model: { provider: thing, model: "claude", thinking: "off" }, location: null };
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: "Dinner plans", input: input as never, by },
			ctx,
		);
		return `/w/${pi}/${made.workspace}`;
	}, context);
	await page.open(path);
	const waitFor = async (text: string | RegExp) => {
		const shown =
			typeof text === "string"
				? `document.body.innerText.includes(${JSON.stringify(text)})`
				: `new RegExp(${JSON.stringify(text.source)}).test(document.body.innerText.replace(/\\s+/g, " "))`;
		for (const end = Date.now() + 30_000; Date.now() < end; await sleep(200))
			if (await browser.evaluate(shown)) return;
		await browser.screenshot(join(OUT!, "failed.png"));
		throw new Error(`never shown: ${String(text)}\n${await browser.evaluate("document.body.innerText")}`);
	};
	const say = async (text: string, answer: string) => {
		await sleep(1500);
		// The composer's field, by where it is drawn.
		for (const type of ["mousePressed", "mouseReleased"])
			await browser.call("Input.dispatchMouseEvent", { type, x: 700, y: 792, button: "left", clickCount: 1 });
		await browser.call("Input.insertText", { text });
		await sleep(300);
		await browser.enter();
		await waitFor(answer);
	};
	await sleep(3000);
	await say("Set Sub Maxxer: Claude first, then DeepSeek.", "Sub Maxxer is set");
	await say("What can I cook for dinner?", "Lemon chickpea pasta");
	await waitFor("Sub Maxxer is using Claude Sonnet.");
	// The model menu's entry names the model Sub Maxxer would use now.
	await waitFor(/Everyday · Claude Sonnet\s*\(Sub Maxxer\)/);
	limited = true;
	await say("Make me the shopping list.", "two lemons");
	await waitFor("Claude Sonnet is used up until");
	await waitFor(/Everyday · DeepSeek Flash\s*\(Sub Maxxer\)/);
	await sleep(1000);
	await browser.screenshot(join(OUT!, "desktop.png"));
	// The Settings part: the order, the entry the next request goes to, and what is connected beside it.
	const press = async (label: string) => {
		const at = (await browser.evaluate(
			`(()=>{const e=[...document.querySelectorAll("button,a")].filter(e=>e.getClientRects().length&&(e.getAttribute("aria-label")||e.innerText.trim()).startsWith(${JSON.stringify(label)})).pop();if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
		)) as { x: number; y: number } | null;
		assert.ok(
			at,
			`nothing to press: ${label}\n${await browser.evaluate(`location.pathname+" "+document.body.innerText+[...document.querySelectorAll("button,a")].map(e=>e.getAttribute("aria-label")||e.innerText).join("/")`)}`,
		);
		for (const type of ["mousePressed", "mouseReleased"])
			await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
		await sleep(1500);
	};
	await page.open(path.replace(/[^/]+$/, "-/~settings"));
	await waitFor("Public address");
	await press("Model provider");
	await press("Sub Maxxer");
	await waitFor("Pick Everyday or Deep");
	await waitFor("Next request");
	await waitFor("Used up until");
	await waitFor("Spare");
	await waitFor("Connected, not in the order");
	await sleep(1000);
	await browser.screenshot(join(OUT!, "settings.png"));
	await browser.size(PHONE);
	await sleep(1000);
	await browser.screenshot(join(OUT!, "settings-phone.png"));
	// Swap Deep's first model from the page: its row's picker.
	await browser.size(DESKTOP);
	await sleep(1000);
	const click = async (find: string) => {
		const at = (await browser.evaluate(
			`(()=>{const e=${find};if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
		)) as { x: number; y: number } | null;
		assert.ok(at, `nothing to press: ${find}\n${await browser.evaluate("document.body.innerText")}`);
		for (const type of ["mousePressed", "mouseReleased"])
			await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
		await sleep(1500);
	};
	const deep = `document.querySelector("[data-maxxer-choice=deep]")`;
	await click(`${deep}.querySelector("button")`);
	await browser.screenshot(join(OUT!, "settings-pick.png"));
	await click(
		`[...document.querySelectorAll("[role=option],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox]")].find(e=>e.innerText.trim().startsWith("Claude Sonnet"))`,
	);
	const names = `[...${deep}.querySelectorAll("[data-providers-model-trigger], [data-providers-picker] button")].map(e=>e.innerText).join("|")`;
	const order = async (expected: RegExp) => {
		for (const end = Date.now() + 15_000; Date.now() < end; await sleep(200))
			if (expected.test((await browser.evaluate(`${deep}.innerText.replace(/\\s+/g," ")`)) as string)) return;
		assert.fail(`Deep's order: ${await browser.evaluate(names)} ${await browser.evaluate(`${deep}.innerText`)}`);
	};
	await order(/Claude Sonnet.*DeepSeek Flash/);
	await click(`${deep}.querySelector("[data-maxxer-move='0']")`);
	await browser.screenshot(join(OUT!, "settings-move.png"));
	await click(`[...document.querySelectorAll("[role=menuitem]")].find(e=>e.innerText.trim()==="Move down")`);
	await order(/DeepSeek Flash.*Claude Sonnet/);
	await page.open(path);
	await waitFor("two lemons");
	await browser.size(PHONE);
	await sleep(1500);
	await browser.screenshot(join(OUT!, "phone.png"));
});
