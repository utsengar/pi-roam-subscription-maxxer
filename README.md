# Sub Maxxer

**Use the AI subscriptions you already pay for first. When one hits its limit, keep going on the next model.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Pi Roam plugin](https://img.shields.io/badge/Pi%20Roam-plugin-2a6580.svg)](https://github.com/earendil-works/pi/tree/main/apps/roam)
[![Pi Roam 1.12+](https://img.shields.io/badge/Pi%20Roam-1.12%2B-555555.svg)](#set-it-up)

<img src="docs/screenshots/model-menu.png" alt="Pi Roam's model menu with two Sub Maxxer choices: Deep, on Claude Opus, and Everyday, on Claude Sonnet" width="420">

Sub Maxxer is a [Pi Roam](https://pi.dev) plugin that adds two models to the model menu, **Everyday** and **Deep**.
Choose one and keep working: each request goes to the first model in your order that has quota left, and the
conversation says when that changes and why.

> Early and experimental. See [what has been tested](#what-has-been-tested).

## Two choices

| In the model menu | For | For example |
|---|---|---|
| **Everyday** | Most work | Claude Sonnet → GPT Sol → DeepSeek on OpenRouter |
| **Deep** | Hard problems | Claude Opus → GPT Astra → DeepSeek on OpenRouter |

Each has its own order, which you set. Put a pay-per-use model last: it is only used when the ones before it can't.

## Set it up

You need Pi Roam 1.12 or newer, and to be signed in to the model providers you want to use.

1. **Install.** On your Pi's **Plugins** page choose **Add plugin**, or run:

   ```sh
   pi-roam plugin install git:github.com/utsengar/pi-roam-subscription-maxxer
   ```

2. **Set your orders.** Tell any conversation, best first:

   > Set Sub Maxxer Everyday: Claude Sonnet, then GPT, then DeepSeek on OpenRouter.

   > Set Sub Maxxer Deep: Claude Opus, then GPT Astra, then DeepSeek on OpenRouter.

3. **Choose it.** Pick **Everyday** or **Deep** in the model menu, for one session or as your default for new ones.
   Conversations on a specific model are left alone.

## Change it

**Global Settings → Model provider → Sub Maxxer** shows both orders, where the next request goes, which models are used
up and until when, and what else is connected.

- **Swap a model:** press its name.
- **Reorder:** use **⋯ → Move up** or **Move down**.
- **Add or remove a model:** tell any conversation the new order.

<img src="docs/screenshots/settings.png" alt="The settings page with the Everyday and Deep orders" width="560">

## See what it is doing

![A conversation that moved from Claude to GPT when the Claude limit was reached, and says so](docs/screenshots/desktop.png)

- The model menu names the model a request would go to now: `Everyday · GPT-6.2 Sol (Sub Maxxer)`.
- When the model changes, a line in the conversation says which and why. The model never reads that line.
- Ask "maxxer status" for percent used, reset times and which model answered last.
- To try a switch without reaching a limit, say "pretend the first quota is used up for 3 minutes".

<img src="docs/screenshots/phone.png" alt="The same conversation on a phone" width="320">

*Screenshots are of a throwaway Pi with stand-in model services.*

## How it works

- The real model is picked **at each request**, so new sessions, subagents and agent-started sessions on Sub Maxxer
  need nothing else, and nothing has to switch back.
- A refusal for a usage, rate or credit limit sends the same request on to the next model.
- Models on one subscription share its quota: when Claude's limit is reached, Sonnet and Opus are both passed over.
- A model is used again when its limit resets. Without a reset time it waits 15 minutes, doubling up to 5 hours.
- Claude reports how full its 5-hour and weekly windows are, so a full one is passed over without trying it.
- A request asks for at most 32k output tokens. A service that refuses one as too expensive for your credits is asked
  again for less, on the same model.
- A provider you are signed out of is skipped.

## Read before you use it

- **Your conversation goes to whichever model answers.** After a switch, everything in it, including files and tool
  results, is sent to the next provider in your order. Only list providers you trust with that.
- **Follow your providers' terms.** Some restrict where a subscription sign-in may be used; Anthropic, for one,
  [says](https://code.claude.com/docs/en/legal-and-compliance) plan sign-in is for Claude Code and its own apps.
  Whether your use is allowed is between you and them.
- **It can cost money.** Set a spending cap on any pay-per-use key. The plugin does not track spend.
- **One pair of orders for the whole Pi.** Any session's agent can change them when asked, including one in a shared
  session.

## What has been tested

Claude and ChatGPT subscriptions and OpenRouter, on Pi Roam 1.12.

- **Not seen for real yet:** Claude or ChatGPT refusing at a full limit. The switch is covered by tests and by
  pretending a quota is used up.
- **Not tested:** any other provider or coding agent subscription.
- ChatGPT and OpenRouter report no usage figures, so they are only passed over once they refuse.
- One account per provider. A provider with its own configuration (a custom endpoint, a `models.json` entry, changed
  model settings) is skipped.
- Sub Maxxer assumes a 200k context window.

## Future ideas

Not built yet. Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

- **Add your own policy.** Define your own choices beside Everyday and Deep, each with your own order: best result,
  squeeze the subscriptions, cheapest, OpenRouter only.
- **Pick the models within Everyday and Deep from Settings.** Swapping and reordering work today; adding and removing
  still go through a conversation.
- **More subscriptions and agents** beyond Claude, ChatGPT and OpenRouter, which are all it has been tested with.

## What it stores

On your Pi only: the orders, which quotas are used up, the last usage percentages, and the last model used per
conversation. It stores no sign-ins or message text, and talks to no service of its own.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test
```

`npm run check` warns about a tool name Pi reads as `subscription_maxxer`; it is harmless.

The screenshot test loads the plugin into a real Pi, so `@earendil-works/pi-roam` must resolve from outside the
checkout (a `node_modules` in a parent folder, or a link):

```sh
MAXXER_SHOTS="$PWD/docs/screenshots" CHROMIUM_BIN=<chrome> node --import \
  @earendil-works/pi-roam/v1/testing/register --test --test-force-exit test/screenshots.test.ts
```

Don't run `npm install` in a checkout whose `node_modules` links into your installed Pi: npm follows the link and
writes into the install.

## License

[MIT](LICENSE)
