// Stand-ins for three model providers, for the screenshot test: each a provider kind of its own, its models answered
// by the little OpenAI-style service the test runs. No sign-ins, nothing sent anywhere else.
import { editor, obj, plugin } from "@earendil-works/pi-roam/v1";
import { type ModelId, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";

export const standInPlugin = plugin("demo.model");

const vendor = (short: string, name: string, models: readonly (readonly [string, string])[]) => ({
	short,
	name,
	kind: standInPlugin.thing(short, {
		implements: ModelProvider,
		version: 1,
		make: { atLeast: editor, for: "people" },
		ticks: {},
		input: obj({}),
	}),
	models: models.map(([id, label]) => ({
		id: id as ModelId,
		name: label,
		api: "openai-completions",
		provider: short as ProviderTypeId,
		baseUrl: process.env.STAND_IN_URL ?? "http://localhost:0",
		reasoning: false,
		input: ["text", "image"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 200_000,
		maxTokens: 16_384,
	})),
});

export const VENDORS = [
	vendor("anthropic", "Anthropic", [
		["claude-sonnet", "Claude Sonnet 5.6"],
		["claude-opus", "Claude Opus 5.6"],
	]),
	vendor("openai", "OpenAI", [
		["gpt-sol", "GPT-6.2 Sol"],
		["gpt-astra", "GPT-6.3 Astra"],
	]),
	vendor("openrouter", "OpenRouter", [["deepseek", "DeepSeek V4.1 Flash"]]),
] as const;
