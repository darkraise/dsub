# dsub feature comparison

> This is the pre-implementation comparison. The subsequent planner, verification, household and integration changes are documented in the [current user guide](../README.md#track-subscriptions). The gaps and recommendations below describe the earlier build.

Reviewed 14 December 2026. The [reference revision](https://github.com/huhusmang/Subscription-Management/tree/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8) in dsub’s README [matched upstream main](https://github.com/huhusmang/Subscription-Management/compare/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8...main) at review time. This comparison uses both codebases and public product documentation. Competitors were not run side by side. It covers features, with no speed, usability or market share ranking.

**Verdict** — dsub covers the main workflows for a single owner moving from the reference. The strongest additions are a cross-service payment history, quarterly reporting, custom ranges and VND. The main risk is treating an automatically generated payment as evidence that money changed hands.

## Reference comparison

| Workflow | Reference | dsub | Assessment |
| --- | --- | --- | --- |
| Dashboard | [Upcoming renewals, recent payments, category breakdown and spending totals](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/pages/HomePage.tsx) | [Seven-day renewal view, recent payments, spending drilldown](../src/Dashboard.tsx) and keyboard search | Core coverage |
| Subscription management | [Search, status, categories, billing cycle filters and renewal-date sorting](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/pages/SubscriptionsPage.tsx) | [Same main controls plus price and name sorting](../src/subscriptions/index.tsx) | Broader sorting |
| Renewal schedules | [Monthly, quarterly, semiannual and annual cycles](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/server/db/schema.sql#L53-L73) with manual and automatic renewal | [Same four cycles](../server/ledger.js), with catch-up for missed automatic renewals | Core coverage |
| Editing a due date | [Preserves a manually entered next date when the cycle or start changes](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/components/subscription/SubscriptionForm.tsx#L258-L284) | [Recomputes the date on both changes](../src/subscriptions/SubscriptionForm.tsx#L234-L293) | User input can be lost |
| Payment history | [Per-service history](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/components/subscription/PaymentHistorySheet.tsx) with [successful, failed and refunded states](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/server/db/schema.sql#L76-L89) | [Per-service and all-service views with search, month filtering and CSV](../src/subscriptions/Payments.tsx). [Entries retain category and method details](../server/database.js) | Easier cross-service review |
| Reports | [Monthly and yearly views, trends and category charts](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/pages/ExpenseReportsPage.tsx#L438-L526) | [Monthly, quarterly and yearly views, custom dates, category or payment method, drilldown and CSV](../src/Reports.tsx). [Group by payment date or allocate across service days](../src/analysis.ts) | More ways to investigate spending |
| Currency | [Detailed feature list names nine currencies and TianAPI](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/README.md#L51-L60) | [Ten currencies including VND](../src/types.ts), manual rates and [two provider options](../README.md#configuration) | VND and a provider choice. Historical totals use the current saved rates |
| Notifications | [Email and Telegram, rules and scheduling](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/components/notification/NotificationSettings.tsx) and [history with success rate](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/components/notification/NotificationHistory.tsx#L262-L310) | [Shared reminder schedule](../src/settings/Delivery.tsx) and [sent, failed and retried counts with linked attempts](../src/settings/History.tsx) | No success percentage in dsub |
| Import and export | [CSV and JSON subscription input](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/components/imports/fileParser.ts) and [subscription JSON export](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/lib/subscription-utils.ts#L228-L230) | [CSV and JSON with mapping and preview](../src/subscriptions/DataActions.tsx), [including reference JSON wrappers](../src/subscriptions/transfer.ts) | Subscription migration. Payment CSV is separate |
| Reset | [Resets subscriptions and settings](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/src/pages/SettingsPage.tsx#L175-L187) | [Clears tracked records and notification history, retaining settings](../server/ledger.js#L360-L373) | Different scope. Keep a separate preferences reset if needed |
| Appearance and language | [English, Chinese, system, light and dark themes](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/README.md#L55-L60) | [English and Simplified Chinese, same theme choices, darkraise-ui](../README.md) | Core coverage. VND support does not include Vietnamese translation |
| Deployment | [SQLite, Node 20+, published Docker image](https://github.com/huhusmang/Subscription-Management/blob/227c0c5a22b76065f7a9ea1c1d66639cbceb69c8/README.md#L89-L145) | [SQLite, Node 24+](../README.md#start), [Compose builds from source](../compose.yaml) | More setup for users who want a prebuilt image |

### What to verify when migrating

- Compare services and next dates after import. Review category and payment method matches, especially when a file supplies only numeric IDs from another installation. The [importer](../src/subscriptions/transfer.ts#L116-L136) prefers labels when available.
- Compare past charges with actual statements. The [ledger](../server/ledger.js#L103-L157) can create successful payments from the start date and renewal schedule. A skipped charge, refund or historical price difference may need a manual correction.
- Keep a [full database backup](../README.md#data-transfer-and-backups) to preserve payment edits, preferences and delivery history. A subscription export cannot restore the entire workspace.
- Changing a service to cancelled in dsub updates local tracking only. The owner must still cancel with the supplier.

## Alternatives by use case

| Product | Documented capabilities | Implication for dsub |
| --- | --- | --- |
| [SubTrackr](https://github.com/bscott/subtrackr#features) · self-hosted | Renewal calendar, downloadable iCal and live calendar feed, cancellation deadlines, 37 currencies and push channels | Closest benchmark for planning ahead. dsub shows seven days on the dashboard and lacks separate cancellation deadlines |
| [Wallos](https://github.com/ellite/Wallos#features) · self-hosted | Web logo lookup, multiple notification services including webhooks, and OIDC login | Stronger integration options. dsub uses local owner login, [built-in icons](../src/ServiceIcon.tsx), email and Telegram |
| [Bobby](https://apps.apple.com/us/app/bobby-track-subscriptions/id1059152023) · iPhone | Hundreds of service presets, custom entries and due reminders | A preset picker could shorten dsub’s manual setup |
| [TrackMySubs](https://www.trackmysubs.com/) · hosted tracker | Custom alerts, multiple recipients, folders, tags, calendar and Zapier | Useful benchmark for users tracking several clients or different notice periods. dsub uses a shared schedule |
| [Rocket Money](https://help.rocketmoney.com/en/articles/2185531-managing-your-bills-and-subscriptions) · connected accounts | Detects recurring charges from linked transactions. Eligible paid users can [request cancellation help](https://help.rocketmoney.com/en/articles/934402-how-do-i-cancel-a-subscription-on-rocket-money) | Better fit when discovery and assisted cancellation matter. dsub works without a bank connection |
| [Monarch Money](https://help.monarch.com/hc/en-us/articles/4890751141908-Tracking-Recurring-Expenses-and-Bills) · household finance | Detects recurring items, shows a calendar and offers [household logins with a shared budget](https://help.monarch.com/hc/en-us/articles/20926382202004-Monarch-for-Couples-and-Households) | Better fit for shared finances. dsub has one owner and focuses on subscriptions |

## Recommended order

| Priority | Change | Reason | Relative effort |
| --- | --- | --- | --- |
| 1 | Preserve an explicitly chosen next date and warn if a new start date makes it invalid. Show delivery success alongside counts and spell out which preferences survive reset | Closes specific gaps with upstream and avoids moving a renewal silently | Small |
| 2 | Label generated charges as assumed, add a confirmation action, and show confirmed and assumed totals separately | Makes it possible to reconcile a report with a statement without connecting a bank | Medium |
| 3 | Add a monthly renewal calendar, projected totals, per-service cancellation deadlines and iCal export | Answers what will be charged next month and when the owner needs to act | Medium |

For a single-owner, self-hosted product, I would prioritize these changes before bank connections, vendor cancellation services or shared household accounts. That ordering assumes the goal remains a private tracker that works with manual entries and imports.
