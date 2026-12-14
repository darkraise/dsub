# Contributing to dsub

Thanks for your interest in dsub. Bug reports, translations, documentation fixes and code are all welcome.

By taking part, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Before you start

- **Questions and ideas** go to [Discussions](https://github.com/darkraise/dsub/discussions).
- **Bugs** go to [Issues](https://github.com/darkraise/dsub/issues/new/choose). Search first, and include steps that reproduce the problem from the demo or an empty workspace.
- **Larger changes**, such as a new screen, a new delivery channel or a schema change, should start as an issue or discussion so the approach can be agreed before you write the code.

## Development setup

You need Node.js 24 or newer and npm.

```sh
git clone https://github.com/darkraise/dsub.git
cd dsub
npm ci
npm run dev
```

`npm run dev` starts the API on port 3001 with `node --watch` and the Vite dev server, normally on [127.0.0.1:5173](http://127.0.0.1:5173). Data goes to `data/dsub.sqlite`, which is ignored by git. Delete that file to start over.

### Project layout

| Path | Contents |
| --- | --- |
| `server/` | Express app, SQLite schema and migrations (`database.js`), billing ledger, scheduler, notification channels, backups and uploads. Tests sit beside the code as `*.test.js`. |
| `src/` | React 19 interface. Screens are `Dashboard.tsx`, `subscriptions/`, `Planner.tsx`, `Reports.tsx` and `settings/`. `analysis.ts` holds report calculations. |
| `tests/` | Unit tests (`*.test.mjs`) and Playwright browser checks (`*.mjs`) that drive the built app against in-memory databases. |
| `public/` | Icons, web app manifest and service worker. |
| `deploy/` | Production Docker Compose stack, backup script and deployment guide. |

### Translations

The interface supports English, Simplified Chinese and Vietnamese. Interface text is written as `t('English', '简体中文')`, and Vietnamese strings live in `src/vi.ts`, keyed by the English text. When you add or change text, update all three. If you cannot translate a language, say so in the pull request and someone else can fill it in.

## Checks

Run these before opening a pull request. CI runs the same checks on every pull request.

```sh
npm test               # server, SQLite, calendar, report, import and notification tests
npm run build          # TypeScript check and production build
npm run test:browser   # Playwright checks against the built app
```

`npm run verify` runs all three in order. The browser checks need Chromium from `npx playwright install chromium`, or an installed Microsoft Edge with `PLAYWRIGHT_CHANNEL=msedge`.

Format code with Prettier (`npx prettier --write <files>`). The project uses single quotes, no semicolons and a 110-character line width.

## Pull requests

- Keep each pull request to one change, and explain what it changes and why.
- Add or update tests for behaviour you change. Bug fixes should come with a test that fails without the fix.
- Database changes must migrate existing installations forward when the server starts. Never edit a migration that has shipped in a release.
- Update `README.md` or `deploy/README.md` when behaviour or configuration changes, and add a line under **Unreleased** in `CHANGELOG.md`.
- Never commit real subscription data, tokens or passwords, including in screenshots and test fixtures.

## Releases

Releases are automated from `master`. A maintainer releases a version this way:

1. Move the **Unreleased** entries in `CHANGELOG.md` to a new `## [X.Y.Z] - YYYY-MM-DD` section and update the links at the bottom.
2. Set the same version with `npm version X.Y.Z --no-git-tag-version`.
3. Merge or push the change to `master`.

When CI passes, the workflow creates the `vX.Y.Z` tag and GitHub release with the changelog section as its notes. It then publishes `X.Y.Z`, `X.Y`, `X` and `latest` images to GHCR and Docker Hub. A version with a suffix, such as `1.2.0-rc.1`, becomes a prerelease and receives only its full version tag. Every other push to `master` publishes the `edge` image.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
