# dsub user guide

How each part of dsub behaves. For installation, see the [README](../README.md). For production, see [Deploying dsub](../deploy/README.md).

- [Screens](#screens)
- [How totals are calculated](#how-totals-are-calculated)
- [Renewals and reminders](#renewals-and-reminders)
- [Household and API access](#household-and-api-access)
- [Import, export and backups](#import-export-and-backups)
- [In-app settings](#in-app-settings)
- [Security and privacy](#security-and-privacy)

## Screens

- **Dashboard** shows successful payments this month and year, active subscriptions, the next seven days of renewals and recent payments. Select a spending point to see that month's payments. Press **Ctrl+K** or **⌘K** to find a service.
- **Subscriptions** offers local templates, searchable by name, and logo matching by service or website. Pick a standard cycle or repeat every 1–365 days or months. Editing the cycle keeps a manually chosen date; use the suggested date action to resume automatic calculation. Pausing stops renewals and reminders, and resuming with an unchanged overdue date skips paused cycles. Cancelling keeps history. Deleting a service also deletes its payments and price history.
- **Payments** supports manual entries, edits, refunds, failed payments, monthly filters, search and CSV export. Backfilled cycles and automatic renewals are **assumed**. Manual entries and renewals are confirmed by the person recording them. Older records with no source appear as unverified. Confirm or correct entries against your statement.
- **Planner** shows a monthly calendar, cancellation deadlines, monthly and annual budgets, a 12-month forecast and potential savings on cancelled plans. Enter the number of participants to estimate your equal share; budget totals use the full charge. Estimates assume trials and manual plans renew, at current saved rates.
- **Reports** groups spending by month, quarter or year over a preset or custom range, by category or payment method, as a line or stacked bar chart. Open a period to see its payments. CSV export follows the selected range and category.
- **Settings** manages currency, rates, categories, payment methods, appearance, passwords, sharing and data transfer. Install dsub as an app from a supported browser over HTTPS or localhost. The installed app needs a server connection, and the service worker keeps private data out of its cache.

## How totals are calculated

- The dashboard's monthly cost covers active, unpaused subscriptions that have started. Future starts appear under Scheduled.
- Reports count successful payments, by payment date or spread across inclusive service days. Failed and refunded entries are excluded. Select **Confirmed** to exclude assumed and unverified payments.
- Historical amounts use the last rate saved on or before each payment date, or the current rate if none is earlier. Rate history begins with saved updates. Price history begins with each new subscription, or with the price at upgrade.
- Payments keep the category and method recorded when they were entered. On first upgrade, older payments take the labels currently on their subscription.
- A duplicate paid entry needs explicit confirmation, and new paid entries cannot be dated in the future. An unknown cancellation date is shown as a dash.

## Renewals and reminders

dsub records renewals locally. It never charges a payment method or contacts a service. While running, the server checks for due dates every minute. Automatic plans catch up missed cycles. An unpaid manual plan is marked cancelled after its due date. **Renew now** logs a payment and advances the cycle.

Set up delivery channels under **Notifications → Connections**: email (SMTP), Telegram, webhook, Discord, ntfy and Gotify. Under **Notifications**, choose channels, recipients, language, time zone, check time, advance notice and daily repetition. Reminders, expirations, renewal confirmations, failures and edits each have a switch.

- Each service can override the default reminder lead time. A cancellation notice adds a separate deadline alert that many days before billing.
- **Check now** sends due reminders and reports sent, failed and skipped counts.
- History shows the delivery success rate and links each retry to its original attempt. Clearing it keeps the record of delivered reminders, so they are not sent again.
- Demo mode disables external delivery. Scheduled work only runs while the server runs.

**Planner → Calendar sync** downloads an iCal file, or lets the owner create a private feed. Anyone with the feed link can read service names, amounts and dates. Copy it when created, and revoke it to stop updates.

## Household and API access

The owner creates and revokes member logins under **Settings → Sharing**. Members share one workspace: they can edit and delete records, manage the budget, change shared display preferences and rates, and change their own password. The owner alone manages delivery, calendar links, access, backups and reset. Removing a member ends their sessions.

Read-only API keys expire after 90 days and are shown once. Call `GET /api/v1/{resource}` with an `Authorization: Bearer <key>` header, where the resource is `subscriptions`, `payments`, `priceHistory`, `categories` or `methods`. Responses contain `items` and `next`; while `next` is non-null, request `?after=<next>`. Pages hold up to 500 rows. Subscription and payment records include private notes.

## Import, export and backups

**Import** on Subscriptions offers a CSV template, validation, preview and duplicate handling. CSV and JSON files hold up to 1,000 subscriptions, 50,000 generated payments and 5 MB per batch. Missing categories and methods can be mapped to existing ones or created. JSON can be an array, or an object with a `subscriptions` or `state.subscriptions` array.

**Import → Find recurring charges in a bank CSV** runs in your browser. Choose the date, description and amount columns, then review the suggested plans. Only the plans you select are sent to dsub. Matching needs a repeated merchant and amount at regular intervals, so irregular charges may be missed. Check the suggested next date. Imported plans use manual renewal.

Subscription exports contain service definitions; payments export separately as CSV. The owner can download an unencrypted SQLite snapshot of the workspace in **Settings → Data**, and restore a dsub snapshot of up to 128 MiB after previewing its counts and typing `RESTORE`. A restore replaces workspace records and notification recipients, keeps logins, members and API keys, and revokes the calendar feed. Imports and restores are uploaded in chunks of the configured size.

To keep the whole installation, including accounts, stop the server and copy the data directory with any SQLite sidecar files. Docker deployments can use [`deploy/backup.sh`](../deploy/README.md#backups) instead.

**Reset data** clears subscriptions, price history, payments, notification history and the calendar link. It keeps preferences, accounts, API keys, categories, payment methods, budgets and rates.

## In-app settings

The owner sets these in the app, not in the environment:

- **Notifications → Connections**: SMTP server, Telegram bot token, webhook and Discord URLs, ntfy topic and token, Gotify server and token. Passwords, tokens and private URLs are write-only, encrypted at rest with `DSUB_SECRET_KEY`, never sent back to the browser, and left out of snapshots.
- **Settings → Currency**: display currency, manual rates, daily refresh, and an optional TianAPI key instead of the default [ExchangeRate-API](https://www.exchangerate-api.com/) provider. A failed refresh keeps saved rates.
- **Settings → Data**: upload chunk size (default 8 MiB). Keep it below your reverse proxy's request body limit.

When upgrading from a version configured through the environment, dsub copies `EMAIL_*`, `TELEGRAM_BOT_TOKEN`, `WEBHOOK_URL`, `DISCORD_WEBHOOK_URL`, `NTFY_*`, `GOTIFY_*` and `TIANAPI_KEY` into Settings on first start. Later starts ignore them. `BASE_CURRENCY` and `SESSION_COOKIE_SECURE` are no longer read.

## Security and privacy

- Set the owner before others can reach the server. Anyone who reaches an unconfigured installation can create the owner.
- Sessions use HTTP-only cookies. Keep the database, backups and `.env` private.
- dsub sends no telemetry. The only outbound requests are rate refreshes, which contain no subscription data, and deliveries to the channels you enable.

Report vulnerabilities as described in [SECURITY.md](../SECURITY.md).
