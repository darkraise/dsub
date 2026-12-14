<div align="center">

<img src="public/dsub.svg" alt="" width="72" height="72">

# dsub

**A self-hosted subscription tracker for individuals and households.**

Know what renews next, what you actually paid, and what you could save. Get reminders by email, Telegram, ntfy, Gotify, Discord or webhook. One small server, one SQLite file, your data.

[![CI](https://github.com/darkraise/dsub/actions/workflows/ci.yml/badge.svg)](https://github.com/darkraise/dsub/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/darkraise/dsub?sort=semver)](https://github.com/darkraise/dsub/releases/latest)
[![Docker pulls](https://img.shields.io/docker/pulls/darkraise/dsub?logo=docker&logoColor=white)](https://hub.docker.com/r/darkraise/dsub)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Quick start](#quick-start) · [Features](#features) · [Deploy](deploy/README.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

![dsub dashboard with sample records](docs/dashboard.png)

</div>

## Highlights

- **Renewals and spending at a glance.** Monthly and yearly totals, upcoming renewals, a 12-month forecast, budgets and a renewal calendar.
- **A real payment ledger.** Automatic renewals, manual payments, refunds and failures, with each entry marked as assumed or confirmed so it can be checked against a statement.
- **Reminders where you read them.** Email, Telegram, ntfy, Gotify, Discord and webhooks, with per-service lead times, cancellation-deadline alerts, retries and delivery history.
- **Reports that answer questions.** Spending by month, quarter or year, by category or payment method, over any date range, with drilldown and CSV export.
- **Built for households.** Member logins on a shared workspace, equal-share estimates, read-only API keys and a private iCal feed.
- **Easy to move in and out.** CSV and JSON import with preview, recurring-charge detection from a bank CSV (processed in your browser), exports and full snapshots.
- **Small and private.** One Node.js process and one SQLite file. No telemetry, no third-party accounts. Installable as an app, in English, Simplified Chinese and Vietnamese, with light and dark themes and 10 currencies.

## Quick start

### Docker

```sh
docker run -d --name dsub -p 127.0.0.1:3001:3001 -v dsub-data:/app/data ghcr.io/darkraise/dsub:latest
```

Open [127.0.0.1:3001](http://127.0.0.1:3001). The first visit shows an interactive demo. **Choose Create account before entering real data.** Demo changes live in a separate, temporary in-memory database.

Images are published for `linux/amd64` and `linux/arm64` to [GHCR](https://github.com/darkraise/dsub/pkgs/container/dsub) and [Docker Hub](https://hub.docker.com/r/darkraise/dsub) (`darkraise/dsub`). Pin a version such as `1.1.0` in production. `edge` follows `master`.

**Putting dsub on the internet?** Follow the [deployment guide](deploy/README.md). It sets the owner account before anyone can reach the site, and covers the reverse proxy, container hardening, backups and upgrades.

### From source

Use Node.js 24 or newer and npm.

```sh
git clone https://github.com/darkraise/dsub.git
cd dsub
npm ci
npm run build
npm start
```

dsub listens on [127.0.0.1:3001](http://127.0.0.1:3001) and stores data in `data/dsub.sqlite`. On a phone, tap **Demo** in the header to try the demo. Creating the owner starts a clean workspace, and later visits require sign-in.

To build and run a local image instead, run `docker compose up -d --build`. The container checks `/health` and stores SQLite in the `dsub-data` named volume. An optional `.env` supplies credentials and the published port.

## Features

### Track subscriptions

- **Dashboard** shows successful payments this month and year, active subscriptions, the next seven days of renewals, and recent payments. Select a spending point to view payments for that month. Press **Ctrl+K** or **⌘K** to find a service.
- **Subscriptions** offers local templates and logo matching by service or website. Pick a standard cycle or repeat every 1–365 days or months. Editing the cycle preserves a manually chosen date. Use the suggested date action to resume automatic calculation. Pausing stops renewals and reminders. Resuming with an unchanged overdue date skips paused cycles. Cancelling keeps history. Deleting a service also deletes its payments and price history.
- **Payments** supports manual entries, edits, refunds, failed payments, monthly filters, search and CSV export. Backfilled cycles and automatic renewals are **assumed**. Manual entries and renewals are confirmed by the person recording them. Older records with no source information appear as unverified. Confirm or correct entries after checking your statement.
- **Planner** shows a monthly calendar, cancellation deadlines, editable monthly and annual budgets, a 12-month forecast, and potential savings on cancelled plans. Enter the number of participants to estimate your equal share. Budget totals use the full charge. Estimates assume trials and manual plans renew and use current saved rates.
- **Reports** groups spending by month, quarter, or year. Select a preset or custom range, then compare categories or payment methods in a line or stacked bar chart. Open a period to see the underlying payments. CSV export respects the selected time range and category.
- **Settings** manages currency, rates, categories, payment methods, appearance, passwords, sharing and data transfer. The interface supports English, Simplified Chinese and Vietnamese. Install dsub from a supported browser over HTTPS or localhost. The installed app needs a server connection. The service worker keeps private data out of its cache.

The dashboard estimates monthly cost for active, unpaused subscriptions that have started. Future starts appear under Scheduled. Reports group successful payments by payment date or spread them across inclusive service days. Failed and refunded entries are excluded. Select **Confirmed** to exclude assumed and unverified payments. Historical rates use the last quote saved on or before each payment date. If there is no earlier quote, the report uses current rates. Rate history begins with saved updates. Price history begins with each new subscription or the price observed on upgrade.

Payments retain the category and method recorded at the time of entry. On first upgrade, older payments inherit the labels currently attached to their subscription. An unknown cancellation date is shown as a dash. Adding a duplicate paid entry requires explicit confirmation, and new paid entries cannot be dated in the future.

### Renewals and reminders

dsub records renewals locally. It never charges a payment method or contacts the service to change your plan. While running, the server checks for due dates every minute. Automatic plans catch up any missed cycles. An unpaid manual plan is marked cancelled after its due date. **Renew now** logs a payment and advances the billing cycle.

Set up each delivery channel under **Notifications → Connections**. Use **Notifications** to choose channels, recipients, language, time zone, check time, advance notice, and daily repetition. Reminders, expirations, renewal confirmations, failures and edits have individual switches. **Check now** sends due reminders and shows sent, failed and skipped counts. History links each retry to its original attempt. Clearing visible history preserves the record of delivered reminders so the next check skips repeats. Demo mode disables external delivery. Keeping the server running is necessary for scheduled work.

Choose a reminder lead time per service to override the shared default. A positive cancellation notice adds a separate deadline alert that many days before billing. Enable renewal reminders to send these alerts. History includes the delivery success percentage and retry links.

Use **Planner → Calendar sync** to download an iCal file or create a private feed as the owner. Anyone with the link can read the service names, amounts and dates. Copy it when created, and revoke it to stop future updates. The calendar client must be able to reach the dsub server.

### Household and API access

The owner can create and revoke member logins under **Settings → Sharing**. Members share one workspace. They can edit and delete records, manage the budget, change shared display preferences and rates, and update their own password. The owner manages delivery, calendar links, access, backups and reset. Removing a member ends their sessions.

Read-only API keys expire after 90 days and are displayed once. Send the key as an `Authorization: Bearer <key>` header to `GET /api/v1/{resource}`. Supported resources are `subscriptions`, `payments`, `priceHistory`, `categories` and `methods`. Responses include `items` and `next`. When `next` is non-null, request the next page using `?after=<next>`. Each page contains up to 500 rows. Subscription and payment records include private notes.

### Data transfer and backups

Use **Import** on Subscriptions for a CSV template, validation, preview, and duplicate handling. CSV and JSON files support up to 1,000 subscriptions, 50,000 generated payments and 5 MB per batch. Imports and restores are uploaded in chunks, so each request stays under the configured chunk size. Map missing categories and methods to existing choices or create them during import. Both a JSON array and the reference application's `subscriptions` and `state.subscriptions` wrappers are accepted.

**Import → Find recurring charges in a bank CSV** processes the CSV in your browser. Choose the date, description and amount columns, then review suggested plans. Only selected plans are sent to dsub after approval. Matching depends on a repeated merchant and amount at regular intervals, so variable or irregular charges may be missed. Check the suggested next date, especially with old statements. Imported plans use manual renewal.

Subscription exports contain the service definitions. Payment CSV export is separate. For a workspace backup, the owner can download an unencrypted SQLite snapshot in **Settings → Data**. Protect this file. Restore accepts dsub snapshots from the same format up to 128 MiB. The file is uploaded once. Preview the counts and type `RESTORE` to replace workspace records and notification recipients. Existing logins, members and API keys stay in place. The calendar feed is revoked. Review existing access before restoring private records. To preserve the entire installation including accounts, stop the server and back up the complete data directory including any SQLite sidecar files.

**Reset data** clears subscriptions, price history, payments, notification history and the calendar link. Preferences, accounts, API keys, categories, payment methods, budgets and exchange rates are retained.

## Configuration

The environment holds only infrastructure and the optional owner bootstrap. All environment variables are optional for local use. Copy `.env.example` to `.env` to customize them, then restart the server.

| Setting | Purpose |
| --- | --- |
| `HOST`, `PORT`, `DATABASE_PATH` | Default to `127.0.0.1`, `3001`, and `data/dsub.sqlite`. |
| `TRUST_PROXY` | Behind a reverse proxy, the number of proxy hops, or trusted addresses such as `loopback`. The login rate limit then applies to each client address from `X-Forwarded-For`, and session cookies are marked `Secure` when the proxy reports HTTPS. Unset, all proxied clients share one limit. |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` or `ADMIN_PASSWORD_HASH` | Provision an initial owner on an empty installation. A bcrypt hash takes precedence. With Docker Compose, wrap the hash in single quotes, because Compose expands `$` in `.env`. Setting these later does not reset the password. |
| `DSUB_SECRET_KEY` | At least 16 characters. Encrypts the connection settings saved in the database. Without it, dsub generates `secret.key` beside the database. Changing the key makes saved passwords and tokens unreadable until they are entered again. |

Everything else is set by the owner in the app:

- **Notifications → Connections**: the SMTP server, Telegram bot token, webhook and Discord URLs, ntfy topic and token, and Gotify server and token. Passwords, tokens and private URLs are write-only. They are encrypted at rest, never sent back to the browser, and excluded from the in-app snapshot.
- **Settings → Currency**: the display currency and an optional TianAPI key, which replaces the default [ExchangeRate-API](https://www.exchangerate-api.com/) provider.
- **Settings → Data**: the upload chunk size (default 8 MiB). Backups and imports are sent in chunks of this size. Keep it below the request body limit of your reverse proxy.

When you upgrade from a version configured through the environment, dsub copies `EMAIL_*`, `TELEGRAM_BOT_TOKEN`, `WEBHOOK_URL`, `DISCORD_WEBHOOK_URL`, `NTFY_*`, `GOTIFY_*` and `TIANAPI_KEY` into the connection settings on its first start, then logs that they can be removed. Later starts ignore them. `BASE_CURRENCY` and `SESSION_COOKIE_SECURE` are no longer read.

### Security and privacy

Set the initial owner before allowing other people to access the server. Anyone who can reach an unconfigured installation can create the owner. The default binding is local. The app stores one owner and uses HTTP-only session cookies. Keep the database and environment file private.

Rates start with offline estimates. Daily refresh is enabled by default in the owner workspace. Disable it under **Settings → Currency** to keep manual rates. A failed refresh leaves saved rates intact. The public rate request contains no subscription records. Enabled delivery channels receive the configured notification content.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Deployment

For production, run the published image with [deploy/compose.yaml](deploy/compose.yaml) behind your own HTTPS reverse proxy. The [deployment guide](deploy/README.md) covers reverse proxy requirements, hardening, backups and upgrades.

Every push to `master` that passes CI publishes the `edge` image. When `package.json` carries a new version, CI also creates the GitHub release and publishes `X.Y.Z`, `X.Y`, `X` and, for stable releases, `latest` to GHCR and Docker Hub. See [Releases](CONTRIBUTING.md#releases).

## Development

`npm run dev` starts both the API and the Vite server. Open the Vite address, normally [127.0.0.1:5173](http://127.0.0.1:5173). Stop the production instance before starting development on the same port.

The interface is built with React 19, Vite and the [darkraise-ui](https://www.npmjs.com/package/darkraise-ui) components. Express and Node's built-in SQLite module store the shared ledger and accounts on the server. Shared controls in `src/ui.tsx` bind the kit's selects and date pickers to app data and present constraint errors with FieldError.

- `npm test` runs server, SQLite, calendar, report, import and mocked notification tests.
- `npm run build` checks TypeScript and produces the production frontend.
- `npm run test:browser` exercises the built app using isolated databases. Install Chromium with `npx playwright install chromium` or set `PLAYWRIGHT_CHANNEL=msedge` for installed Microsoft Edge.
- `npm run verify` runs all three in order. In PowerShell with Edge installed, run `$env:PLAYWRIGHT_CHANNEL='msedge'` first.

## Contributing

Bug reports, translations and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, checks and pull request guidelines, and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Questions and ideas go to [Discussions](https://github.com/darkraise/dsub/discussions).

If dsub is useful to you, a ⭐ on GitHub helps other people find it.

## License

dsub is released under the [MIT License](LICENSE).

## Acknowledgments

Feature and import compatibility reference huhusmang/Subscription-Management at 227c0c5, with its MIT notice in [LICENSE.reference](LICENSE.reference). The UI package is installed from npm and published from [darkraise-web-template](https://github.com/darkraise/darkraise-web-template). Service marks come from [Simple Icons](https://simpleicons.org/) and belong to their respective owners.
