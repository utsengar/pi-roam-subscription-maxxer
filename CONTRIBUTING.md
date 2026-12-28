# Contributing

Issues and pull requests are welcome. For anything larger than a fix, open an issue first so we can agree on the shape.

## Run it

You need Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

To try your checkout in your own Pi: `pi-roam plugin install /path/to/checkout`.

## Before a pull request

- `npm run check` and `npm test` pass.
- Behavior changes have a test, and a line in `CHANGELOG.md`.
- Stored data and contracts are live in people's Pis: add to them or add a version with a migration, never reshape one.
- No accounts, telemetry or services of the plugin's own.
- No sign-ins, keys or personal data in code, tests or screenshots. The screenshot test uses stand-in models; see the
  README.
