# dsub verification · 14 December 2026

The changes address the 24 findings from the [exploratory review](README.md). The production build was checked with Edge via Playwright, using isolated SQLite databases. The test suite passed 40 server and data checks, TypeScript compilation, the production build and three browser suites.

## Rechecked workflows

| Findings | Result |
| --- | --- |
| 01–02 | A forced read failure after a successful renewal produced a [read-only retry](after-retry.png). The payment count increased by one. In a separate two-tab walkthrough, a stale save returned a conflict. After confirmation the [new note and the other tab’s January 16 renewal date](after-tabs.png) were both present. The server also rejected an edit made stale by an automatic renewal. |
| 03, 05–06 | Each payment captures category and method IDs and names. Reports preserve earlier labels after renames and deletions. An identical paid entry requires confirmation. New future-dated paid entries are blocked and both spend totals use the same cutoff. |
| 04, 08–09, 20 | Simulated deliveries verified same-day alerts after automatic rollover, restart recovery, daily repeat rules and deduplication after clearing history. The manual check reports sent, failed and skipped counts and links to deliveries. A retry links both attempts and only the latest unresolved failure can be retried. |
| 07, 16, 21 | Quarterly grouping preserved a three-month range and total. The dashboard opened Active and This year correctly. [Scheduled plans](after-scheduled.png) show their start date and are excluded from the active count and projected monthly cost. An overdue plan was absent from the upcoming list. |
| 10–11, 15 | Keyboard focus stayed in the drawer for 15 forward and 15 reverse tabs, then returned to the opener on Escape. The [tablet report](after-tablet.png) and [320 px renewals](after-long.png) show full VND amounts. The [detail view](after-title.png) wraps the service name. |
| 12–14, 17–19 | Dismissing an edited form asks about unsaved changes. Declining retained the notes. The [mobile editor](after-actions.png) keeps its heading and actions visible. Import offers mapping and creation for missing options, with atomic rollback. Cancellation and coverage dates are separate. Chinese cycle-limit validation appears before submission. Narrow notifications occupy their own space and navigation clears them. |

## Repeat measurement

The same local stress fixture added 500 synthetic plans for January 2024 through December 2026, giving 18,143 payments. The 2026 period contained 6,107 payments.

| Measurement | Original | Follow-up |
| --- | ---: | ---: |
| Payment rows rendered on opening the annual detail | 6,107 | 30 |
| Page elements with details open | 49,460 | 557 |
| Click through two animation frames | 761 and 831 ms | 47, 20 and 20 ms |
| Switch breakdown over 36 allocated months | 242–398 ms | 14–16 ms |
| Initial dashboard state, Edge resource timing | 3,311,533 bytes | 151,620 bytes |
| State requests caused by a theme switch | 1 | 0 |

The [annual detail](after-annual.png) and [phone layout](after-annual-mobile.png) expose the count and page controls. Next showed rows 31–60. Searching for “Plan 1” returned 1,332 matches across the full period, and clearing search restored all 6,107. No long task was recorded during these final detail openings or breakdown changes.

Server-side response byte counts with Brotli, including HTTP overhead, were 3,254 bytes for the overview and 346,958 bytes for the initial JavaScript and CSS. The theme change returned 863 bytes. The browser’s local resource timing exposed decoded sizes, so the table uses the same browser metric for both dashboard runs. These local timings reflect a synthetic, highly compressible ledger.

## Scope and limitations

- The first visit to Payments or Reports loads the ledger in cursor pages of up to 2,000 records for full search, export and allocation. The browser caches this history while the ledger version is unchanged. Opening one subscription from the dashboard requests its own history.
- Existing payment records inherit the labels available at upgrade. Earlier changes and missing cancellation dates cannot be reconstructed. Report conversion continues to use current saved rates.
- Tests used simulated SMTP and Telegram delivery. Phone and tablet sizes were emulated in Edge. Physical devices, other browser engines and production network performance remain unverified.
