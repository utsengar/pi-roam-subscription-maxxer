// Display-only. Reads the local Codex CLI's own ChatGPT sign-in; never reads its credentials or sends a model request.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";

export type QuotaWindow = { used: number; minutes: number; reset: number };
const record = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;

function windowOf(data: unknown): QuotaWindow[] {
	const w = record(data);
	if (!w) return [];
	const { usedPercent: used, windowDurationMins: minutes, resetsAt } = w;
	if (
		typeof used !== "number" ||
		!Number.isInteger(used) ||
		used < 0 ||
		used > 100 ||
		typeof minutes !== "number" ||
		!Number.isSafeInteger(minutes) ||
		minutes <= 0 ||
		typeof resetsAt !== "number" ||
		!Number.isSafeInteger(resetsAt) ||
		resetsAt <= 0 ||
		resetsAt >= 8.64e12
	)
		return [];
	return [{ used, minutes, reset: resetsAt * 1000 }];
}

/** Use the named Codex bucket, not an unrelated or model-specific bucket. */
export function codexWindows(data: unknown): QuotaWindow[] {
	const d = record(data);
	const named = record(d?.rateLimitsByLimitId);
	const fallback = record(d?.rateLimits);
	const bucket = named ? record(named.codex) : fallback?.limitId === "codex" ? fallback : undefined;
	return [...windowOf(bucket?.primary), ...windowOf(bucket?.secondary)];
}

export function readCodexQuota(): Promise<QuotaWindow[]> {
	return new Promise((resolve, reject) => {
		const home = homedir();
		const path = [process.env.PATH, join(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"]
			.filter(Boolean)
			.join(delimiter);
		const child = spawn("codex", ["app-server", "--stdio", "--forced-login-method", "chatgpt"], {
			cwd: home,
			env: { ...process.env, PATH: path },
			stdio: ["pipe", "pipe", "ignore"],
			windowsHide: true,
		});
		const lines = createInterface({ input: child.stdout });
		let settled = false;
		const finish = (error: string | undefined, windows: QuotaWindow[] = []) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			lines.close();
			child.stdin.destroy();
			child.stdout.destroy();
			child.kill("SIGKILL");
			if (error) reject(new Error(error));
			else resolve(windows);
		};
		const unavailable =
			"Codex quota is unavailable. Check that the CLI is up to date and signed in with `codex login` on the Pi host.";
		const timer = setTimeout(() => finish("Codex did not return quota in time."), 10_000);
		child.on("error", (err: NodeJS.ErrnoException) =>
			finish(err.code === "ENOENT" ? "Install the Codex CLI on the Pi host, then run `codex login`." : unavailable),
		);
		child.on("close", () => finish(unavailable));
		child.stdin.on("error", () => finish(unavailable));
		child.stdout.on("error", () => finish(unavailable));
		let bytes = 0;
		child.stdout.on("data", (chunk: Buffer) => {
			bytes += chunk.length;
			if (bytes > 256 * 1024) finish(unavailable);
		});
		const send = (msg: object) => child.stdin.write(`${JSON.stringify(msg)}\n`);
		let initialized = false;
		lines.on("line", (line) => {
			if (settled || line.length > 256 * 1024) return;
			let data: Record<string, unknown> | undefined;
			try {
				data = record(JSON.parse(line));
			} catch {
				return;
			}
			if (data?.id === 0 && !initialized) {
				if (!data.result) return finish(unavailable);
				initialized = true;
				send({ method: "initialized" });
				send({ id: 1, method: "account/rateLimits/read" });
			} else if (data?.id === 1 && initialized) {
				const windows = codexWindows(data.result);
				if (windows.length === 0) finish(unavailable);
				else finish(undefined, windows);
			}
		});
		send({ id: 0, method: "initialize", params: { clientInfo: { name: "sub-maxxer", version: "0.7.0" } } });
	});
}
