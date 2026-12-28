# Pi Roam Subscription Maxxer

Cycle through your Claude and ChatGPT subscriptions to get the most out of both.

It uses Claude until you hit its limit, switches to ChatGPT, and goes back when Claude resets. Your
conversation carries on.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Pi Roam plugin](https://img.shields.io/badge/Pi%20Roam-plugin-2a6580.svg)](https://github.com/earendil-works/pi/tree/main/apps/roam)
[![Pi Roam 1.12+](https://img.shields.io/badge/Pi%20Roam-1.12%2B-555555.svg)](#get-started)

<img src="docs/screenshots/model-menu.png" alt="Pi Roam's model menu with two Sub Maxxer choices: Deep, on Claude Opus, and Everyday, on Claude Sonnet" width="420">

It's a [Pi Roam](https://pi.dev) plugin that adds two choices to the model menu:

- Everyday, for most work: Claude Sonnet, then GPT, then something cheap on OpenRouter
- Deep, for hard problems: Claude Opus, then GPT, then OpenRouter

The orders are yours. When the model changes, the conversation tells you:

![A conversation that moved from Claude to GPT at the Claude limit, and says so](docs/screenshots/desktop.png)

## Get started

1. Sign in to your model providers in Pi, then install:

   ```sh
   pi-roam plugin install git:github.com/utsengar/pi-roam-subscription-maxxer
   ```

2. Tell any conversation your order:

   > Set Sub Maxxer Everyday: Claude Sonnet, then GPT, then DeepSeek on OpenRouter.

   Do the same for Deep.

3. Pick Everyday or Deep in the model menu.

To swap or reorder models later, go to Global Settings → Model provider → Sub Maxxer.

## Good to know

- After a switch, your whole conversation goes to the next provider. Only list ones you trust.
- Check your providers' terms. Some limit where a subscription sign-in may be used
  ([Anthropic's](https://code.claude.com/docs/en/legal-and-compliance)).
- Set a spending cap on pay-per-use keys.
- It's early: tried with Claude, ChatGPT and OpenRouter only, and a real limit on Claude or ChatGPT hasn't been seen
  yet.

More in [the details](docs/details.md).

## Ideas for later

- Add your own policy beside Everyday and Deep: best result, cheapest, OpenRouter only
- Add and remove models from Settings
- More subscriptions and agents

Ideas and pull requests welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Screenshots use stand-in models.

[MIT](LICENSE)
