# Changelog

## [0.7.0]

- Check Codex-reported OpenAI usage and reset times from Settings. This is manual and does not affect model routing.

## [0.6.1]

- README leads with the model menu. Contributing and security notes.

## [0.6.0]

- Ready for others to use: new README and screenshots, and Pi Roam 1.12 or newer is needed.
- The tool that sets an order is `maxxer__set_order` (was `maxxer__set_auto`).

## [0.5.0]

- Two choices in the model menu, Everyday and Deep, each with its own order. Conversations already on Sub Maxxer are
  on Everyday.
- The Settings page swaps a model (press its name) and moves it up or down (its ⋯ menu).

## [0.4.0]

- Sub Maxxer has a Settings page (Global Settings, Model provider, Sub Maxxer): the order of use, which entry the next
  request goes to, how full each quota is, and the connected providers that are not in the order.

## [0.3.3]

- A `usage` row written before 0.3.2 is read as it is, instead of failing the check that reads them.

## [0.3.2]

- A window the service refuses for is full until *its own* reset, so a reading whose reset has since passed stops
  blocking anything: Claude's 5-hour window resetting hours ago no longer keeps requests away until the weekly reset.

## [0.3.1]

- A request asks for at most 32k output tokens, and a service that refuses it for its cost ("requires more credits, or
  fewer max_tokens") is asked again for half as much, on the same model, instead of being treated as a used-up pool:
  the pool keeps its credits for the next request.

## [0.3.0]

- The model and its provider are called **Sub Maxxer** instead of Auto (which is also an OpenRouter model). The
  menu entry now reads `Claude Sonnet 5.6 (Sub Maxxer)`: the model a request would go to, with its provider.
  Installed before 0.3.0? Rename the Auto provider in Things to Sub Maxxer, or install fresh.
- Conversation lines say `Sub Maxxer switched to ...` / `Sub Maxxer is using ...`.

## [0.2.0]

- The Auto entry in the model menu names the model a request would go to now ("Auto · Claude Sonnet"), and
  follows limits and resets.
- An entry can set how full of a limit to leave it (`switchAt`) when a refusal arrives with usage headers.

## [0.1.0]

- An Auto model that uses your subscription first, moves on at a limit, and says which model answered and why.
