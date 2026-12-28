# Subscription Maxxer

A [Pi Roam](https://pi.dev) plugin that adds the **Sub Maxxer** model. It uses the subscription you already pay for first,
moves to another model when a limit is reached, and says in the conversation which model answered and why.

![A conversation saying Sub Maxxer switched to another model, and why](docs/screenshots/desktop.png)

<img src="docs/screenshots/phone.png" alt="The same conversation on a phone" width="320">

*Screenshots are of a throwaway Pi with a stand-in model service.*

> Early and experimental. It works on Claude subscription and OpenRouter sign-ins in its author's Pi, but a real
> refusal at a full Claude limit has so far only been simulated.

## Install

On your Pi's **Plugins** page choose **Add plugin**, or run:

```sh
pi-roam plugin install git:github.com/utsengar/pi-roam-subscription-maxxer
```

Needs Pi Roam 1.10 or newer. On 1.10 it has been run with real Claude and OpenRouter sign-ins; on 1.12 with a stand-in
model service only.

## Use

1. Sign in to your model providers in Pi (for example Claude and OpenRouter).
2. Tell any conversation the order, best first: "Set Sub Maxxer: Claude Sonnet first, then DeepSeek on OpenRouter."
3. In the model menu choose **Sub Maxxer** (it shows the model it would use now, e.g. `Claude Sonnet 5.6
   (Sub Maxxer)`), for a session or as your default for new ones.

Ask "maxxer status" for the order, percent used, reset times and which model answered last. To try the switch
without reaching a limit, say "pretend the first quota is used up for 3 minutes".

## How it works

- You choose Sub Maxxer once. The real model is picked **at each request**, so new sessions, subagents and
  agent-started sessions on it need nothing else, and nothing has to switch back.
- A refusal for a usage, rate or credit limit sends the same request on to the next entry.
- A request asks for at most 32k output tokens. A service that refuses it for what it would cost ("requires more
  credits, or fewer max_tokens", as OpenRouter does) is asked again for half as much, on the same model; the pool is
  not marked used up.
- The model menu has two choices, **Everyday** and **Deep**, each with its own order. Set Deep's with "Set Sub Maxxer
  Deep: …".
- On its settings page, press a model's name to swap it, or its ⋯ to move it up or down.
- **Global Settings → Model provider → Sub Maxxer** shows the order, which entry the next request goes to, how full
  each quota is and what else is connected.
- Claude's replies say how full its 5-hour and weekly windows are. A full one is passed over until it resets, and a
  window the service refused for until that window's own reset (a reading whose reset has passed blocks nothing). An
  entry can leave earlier with `switchAt` (a percentage).
- Without a reset time it waits 15 minutes, doubling up to 5 hours.
- An entry you are signed out of is skipped.
- When the model changes, one line in the conversation says which and why. The model never reads that line. The
  model menu's Sub Maxxer entry also names the model a request would go to now (`Claude Sonnet 5.6 (Sub Maxxer)`),
  and follows the limits.

## Read before you use it

- **Your conversation goes to whichever model answers.** When the first runs out, everything in the conversation,
  including files and tool results in it, is sent to the next provider in your order. Only list providers you trust
  with that.
- **Follow your providers' terms.** Some restrict where a subscription sign-in may be used; Anthropic, for one,
  [says](https://code.claude.com/docs/en/legal-and-compliance) plan sign-in is for Claude Code and its own apps.
  Whether your use is allowed is between you and them.
- **It can cost money.** Set a spending cap on any pay-per-use key. The plugin does not track spend, and the cost Pi
  shows for a subscription model is its API price, not a bill.
- **One order for the whole Pi.** Any session's agent can change it when asked, including one in a shared session.

## Limits

- Conversations on a specific model are left alone.
- A provider with its own configuration (a custom endpoint, a `models.json` entry, changed model settings) is skipped.
- One account per provider.
- Sub Maxxer assumes a 200k context window.
- Codex and other providers are untried. OpenRouter reports no usage figures.

## What it stores

On your Pi only: the order, which quotas are used up, the last usage percentages, and the last model used per
conversation. It stores no sign-ins or message text, reads no request, and talks to no service of its own.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test
```

The screenshot test loads the plugin into a real Pi, so `@earendil-works/pi-roam` must resolve from outside the
checkout (a `node_modules` in a parent folder, or a link), or the build refuses the provider contracts.

Screenshots: `MAXXER_SHOTS=docs/screenshots CHROMIUM_BIN=<chrome> node --import
@earendil-works/pi-roam/v1/testing/register --test test/screenshots.test.ts`

Don't run `npm install` in a checkout whose `node_modules` links into your installed Pi: npm follows the link and
writes into the install.

## License

[MIT](LICENSE)
