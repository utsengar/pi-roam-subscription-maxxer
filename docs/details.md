# Details

## How it picks a model

- The model is picked at each request, so new sessions and subagents need nothing extra.
- A usage, rate or credit limit sends the same request to the next model.
- Models on one subscription share its quota: at Claude's limit, Sonnet and Opus are both passed over.
- A model comes back when its limit resets. Without a reset time it waits 15 minutes, doubling up to 5 hours.
- A request asks for at most 32k output tokens, and for less if your credits don't cover that.
- A provider you are signed out of is skipped.

## Limits

- One account per provider.
- A provider with its own configuration (custom endpoint, `models.json` entry, changed model settings) is skipped.
- A 200k context window is assumed.
- ChatGPT and OpenRouter are passed over on refusal. The optional OpenAI quota check in Settings does not change routing.
- There is one pair of orders per Pi, and any session's agent can change them when asked.

## Check OpenAI quota

Under Global Settings → Model provider → Sub Maxxer, choose Check under OpenAI quota (from Codex). This requires the Codex CLI on the Pi host,
signed in via `codex login` with the same ChatGPT account as Pi. It only runs when you press the button and reads the
Codex usage windows and reset times. On eligible plans, [ChatGPT and Codex share an allowance](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits). It does not send a model request, store the reading or affect routing.

## What it stores

On your Pi only: the orders, which quotas are used up, usage percentages, and the last model used per conversation.
No sign-ins or message text, and no service of its own.
