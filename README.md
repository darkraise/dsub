<div align="center">

<img src="public/dsub.svg" alt="" width="72" height="72">

# dsub

**A self-hosted subscription tracker for individuals and households.**

Know what renews next, what you paid and what you could save, with reminders where you read them.

[![CI](https://github.com/darkraise/dsub/actions/workflows/ci.yml/badge.svg)](https://github.com/darkraise/dsub/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/darkraise/dsub?sort=semver)](https://github.com/darkraise/dsub/releases/latest)
[![Docker pulls](https://img.shields.io/docker/pulls/darkraise/dsub?logo=docker&logoColor=white)](https://hub.docker.com/r/darkraise/dsub)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Quick start](#quick-start) · [User guide](docs/guide.md) · [Deploy](deploy/README.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

![dsub dashboard with sample records](docs/dashboard.png)

</div>

## Features

- **Renewals at a glance**: monthly and yearly totals, upcoming renewals, a renewal calendar, budgets and a 12-month forecast.
- **Payment ledger**: automatic renewals, manual payments, refunds and failures, each marked assumed or confirmed for checking against statements.
- **Reminders**: email, Telegram, ntfy, Gotify, Discord and webhooks, with per-service lead times, cancellation-deadline alerts and delivery history.
- **Reports**: spending by month, quarter or year, by category or payment method, with drilldown and CSV export.
- **Households**: member logins on a shared workspace, equal-share estimates, read-only API keys and a private iCal feed.
- **Import and export**: CSV and JSON with preview, recurring-charge detection from a bank CSV (in your browser), and full snapshots.
- **Small and private**: one Node.js process and one SQLite file, no telemetry. Installable as an app, in English, Simplified Chinese and Vietnamese, with 10 currencies.

## Quick start

```sh
docker run -d --name dsub -p 127.0.0.1:3001:3001 -v dsub-data:/app/data ghcr.io/darkraise/dsub:latest
```

Open [127.0.0.1:3001](http://127.0.0.1:3001). The first visit shows a demo; choose **Create account** before entering real data.

Images for `linux/amd64` and `linux/arm64` are on [GHCR](https://github.com/darkraise/dsub/pkgs/container/dsub) and [Docker Hub](https://hub.docker.com/r/darkraise/dsub). Pin a version such as `1.1.0` in production; `edge` follows `master`. To expose dsub beyond localhost, follow the [deployment guide](deploy/README.md) for the owner account, reverse proxy, hardening and backups.

**From source**, with Node.js 24 or newer:

```sh
git clone https://github.com/darkraise/dsub.git && cd dsub
npm ci && npm run build && npm start
```

Data is stored in `data/dsub.sqlite`. `docker compose up -d --build` builds and runs a local image instead.

## Configuration

All variables are optional. Copy `.env.example` to `.env` and restart to apply them. Delivery channels, rate providers and upload size are set in the app; see the [user guide](docs/guide.md#in-app-settings).

| Variable | Purpose |
| --- | --- |
| `HOST`, `PORT`, `DATABASE_PATH` | Default to `127.0.0.1`, `3001` and `data/dsub.sqlite`. |
| `TRUST_PROXY` | Proxy hops or trusted addresses (such as `loopback`), for per-client login limits and `Secure` cookies behind HTTPS. |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` or `ADMIN_PASSWORD_HASH` | Create the owner on an empty installation. The bcrypt hash wins; in Compose `.env` files, wrap it in single quotes. |
| `DSUB_SECRET_KEY` | At least 16 characters. Encrypts saved connection settings. Without it, dsub generates `secret.key` beside the database. |

Set the owner before others can reach the server: anyone who reaches an unconfigured installation can create it.

## Development

`npm run dev` starts the API and the Vite dev server ([127.0.0.1:5173](http://127.0.0.1:5173)). `npm run verify` runs the unit tests, the production build and the Playwright browser checks. See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout, translations and the release process.

## Contributing

Bug reports, translations and pull requests are welcome; please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Ask questions in [Discussions](https://github.com/darkraise/dsub/discussions), and report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Service logos come from [Simple Icons](https://simpleicons.org/) (CC0), [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT), [Custom Brand Icons](https://github.com/elax46/custom-brand-icons) (MIT), [SVG Logos](https://github.com/gilbarbara/logos) (CC0), [selfh.st icons](https://github.com/selfhst/icons) (CC BY 4.0), [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0) and the brands' own sites; each source is noted in `src/subscriptions/brands.ts`. All logos are trademarks of their owners and only identify the service. Interface components come from [darkraise-ui](https://www.npmjs.com/package/darkraise-ui).
