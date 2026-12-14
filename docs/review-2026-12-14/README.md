# dsub exploratory review · 14 December 2026

**Follow-up** · See [fixes and verification](verification.md) for the results after addressing these findings. The observations below describe the original build.

**Release recommendation** — Resolve findings 01–04 before relying on dsub for a live ledger and automatic reminders. Recheck the affected flows using two tabs, interrupted refreshes and a controlled billing date.

I reviewed the local production build in headless Microsoft Edge using Playwright to operate the interface and inspect screenshots. I used temporary SQLite workspaces, including a new owner and the default demo. I did not run the existing regression suites or modify the product. All payment and contact data in the evidence is synthetic. Renewal actions only recorded entries in dsub.

I checked desktop, tablet and phone layouts from 320 to 1280 CSS pixels, keyboard navigation, English and Simplified Chinese, both themes, USD and VND, setup, subscriptions, payments, reports, settings, import/export and notifications. Examples include the [dashboard](first.png), [Chinese dark reports](reports-zh.png) and [mobile notification settings](noti-phone.png). Phone widths were emulated in Edge. Physical touch devices, other browser engines, live SMTP, live Telegram and deployment performance remain unverified.

The [subscription detail view](details-zh.png) also shows the Chinese interface in dark mode with a long payment history.

## High priority

### 01 · A failed refresh can cause a second renewal

Open Netflix, choose **Renew now**, and interrupt only the next GET of `/api/state` after the renewal POST succeeds. The dialog says [Failed to fetch](false-error.png) and invites another submission. The saved date had already advanced from December 15 to January 15. Retrying produced [18 records and a February 15 renewal](doubled.png), up from 16 records. The two new records total $45.98 for an intended $22.99 renewal.

Separate a committed write from a failed refresh. Offer a read-only refresh and make retries of one renewal request safe to repeat. Check other mutations that share this code. See `src/AppRoot.tsx:75–83`, `src/subscriptions/shared.tsx:160–176` and `server/ledger.js:95–113`.

### 02 · A stale form silently reverses another tab’s renewal

Open Edit in tab A, type a note, renew the same $20 plan in tab B, then save A. The next bill moved from February 14 back to January 14. [The ledger still shows coverage through February 13](stale-saved.png). The stored date and payment history now disagree.

Submit only changed fields and check a record revision when saving. A concurrent edit to the same field should prompt reconciliation. See `src/subscriptions/SubscriptionForm.tsx:129–171` and `server/ledger.js:179–189`.

### 03 · Editing a plan reassigns historical spending

Create a plan on a credit card, then change the plan’s payment method to PayPal. [Both card payments](dupe-payment.png) changed to [PayPal](changed-method.png), and the [report attributed the full $100 to PayPal](method-report.png). Payments use the subscription’s current method. The category breakdown uses the same current-record lookup.

Capture the method at payment time. Define whether category changes should reclassify past entries and make any retroactive operation explicit. See `src/subscriptions/Payments.tsx:378`, `src/analysis.ts` and `server/database.js`.

### 04 · Same-day reminders can disappear for automatic plans

With simulated email, enable upcoming reminders, set [zero days in advance and a 09:00 check](zero-day.png), and disable renewal confirmations to isolate reminders. Create an automatic plan due December 15. Run the server’s scheduler for December 15 at 09:05 Asia/Saigon. It advanced the bill to January 15 before selecting reminders. There were zero send attempts and [no delivery history](zero-history.png).

Preserve the due event before rolling the date forward, or disallow the unsupported setting and explain the alternative. Check due-day behavior across restarts. See `server/notifications.js:115–135,166–184`.

## Medium priority

| ID | Reproduction and impact | Recommended correction |
| --- | --- | --- |
| 05 | After adding an active $50 monthly plan, choose **Add payment** and submit the prefilled form. The [initial $50](original.png) becomes [two identical payments totaling $100](dupe-payment.png) without warning. | Detect an identical successful payment for that service, date and period. Allow an intentional duplicate only after confirmation. |
| 06 | Enter a $240 future payment as Paid alongside $120 already paid this month. [Monthly spend shows $120](future1.png). Clicking it opens the [same month with $360 marked paid](future2.png). | Use the same cutoff on both screens. Distinguish scheduled payments or prevent a future successful date. |
| 07 | Choose **Last 3 months** in Reports, then select **Quarterly**. The range silently resets to 12 months. The total jumps from [$391.85](range-before.png) to [$1,602.28](range-after.png). | Keep the selected range when changing grouping. See `src/Reports.tsx:149`. |
| 08 | Send a reminder using a simulated recipient with daily repeats disabled. A second check correctly skips it. Clear History, then check again. The identical reminder is emitted again for the same due date. | Keep delivery deduplication independent of the visible log. See `server/notifications.js:69–81,204–209`. |
| 09 | Simulate a delivery failure and select **Check now**. The toast says [Notification check complete](alertcheck.png). Only the small red dot and [History](alertfail.png) reveal that the sole send failed. | Display sent, failed and skipped counts with a link to affected records. The API already returns sent and failed counts. |
| 10 | At 375 × 667, open the mobile menu. Press Tab twice and Enter. Keyboard focus reaches the obscured Demo button, opening [account setup over the drawer](drawer-keyboard.png). | Focus the drawer on open, make the page behind it inert, contain Tab navigation, and restore focus on close. See `src/Shell.tsx:94–117`. |
| 11 | Select VND and view Reports at 1024 × 768. The last zero in [₫41,659,280 wraps onto its own line](vnd-tablet.png). At 320 px a [₫9,999,999 renewal is truncated](longhome.png) to an ambiguous prefix. | Give amounts priority over secondary labels. Adapt the grid and number sizing before truncation, keeping full amounts accessible. See `src/reports.css:56–62` and `src/dashboard.css:328–334`. |
| 12 | Fill in a new subscription, including [notes](phone-bottom.png), press Escape and reopen it. All input is gone without a prompt. Escape during editing also drops unsaved notes. | Confirm dismissal of changed forms or retain a temporary draft. See `src/subscriptions/shared.tsx:146–154`. |
| 13 | Export demo subscriptions to JSON, create an owner, then import that file. Seven of 15 rows have missing methods or categories, [only five errors are listed and Import (8) is disabled](demo-transfer.png). Custom options are an expected prerequisite, but the current screen cannot resolve all mismatches. | Show every unknown option once, allow mapping or creation before commit, and explain why the entire batch is blocked. |

## Additional UX observations

| ID | Evidence | Recommended correction |
| --- | --- | --- |
| 14 | Cancelling a yearly plan in December 2026 displayed [Ended Dec 14, 2027](ended.png), its former next billing date. | Distinguish cancellation date from paid-through date. |
| 15 | At 360 px, a long service name is abbreviated [even in its details dialog](longdetail.png). | Let the full title wrap in details. |
| 16 | Clicking **Active subscriptions** on the [dashboard](first.png) opens [All 15, including a trial](activefilter.png), instead of the 14 active records. | Carry the status filter into the destination. Similarly, pass the year-to-date range from Yearly spend. |
| 17 | In Chinese, setting a monthly start date in 1900 produces an [English validation message](long-error.png) for the 1,200-cycle limit. | Localize server errors by stable error code and validate limits before submitting. |
| 18 | The Save and Cancel actions are below the visible portion of Add subscription on both [1280 × 760](adding.png) and [375 × 667](phone-add.png). Scrolling reaches them but also hides the heading and close action. | Keep the heading and action row fixed within a scrollable dialog body. |
| 19 | Success notices persist through navigation. At 320 px one [obscured the Create account button](tinyset.png). At 360 px another [covered a chart and legend](vnd-phone.png). | Clear obsolete notices on navigation and reserve space for narrow layouts. |
| 20 | After a successful retry, the [original failed message still offers Retry](alertretry.png). The sent and failed rows look like two outstanding events. | Link attempts and mark an already resolved failure as retried. Keep the audit trail. |
| 21 | A future $70 plan starting February 1 already contributes to [Active subscriptions and Spending by category in December](future-add.png). The card title gives no indication that this is projected cost. | Label the projection, separate scheduled plans from current ones, and show the effective date. |

## Performance observations

These measurements describe local Edge runs with no network or CPU throttling. They are diagnostic observations, not production percentiles. I added 500 synthetic monthly plans covering January 2024 through December 2026 to the demo, yielding 18,143 payments. The stress data came through the app’s import endpoint. Interactive measurements used the visible report controls.

| ID | Observation | Cause and proposed change |
| --- | --- | --- |
| 22 | Opening [2026 payment details](big-detail.png) rendered **6,107 rows** and about **49,460 page elements**. A run recorded a 1,136 ms main-thread task. Two isolated repetitions took 761 and 831 ms from click to the next two animation frames, with 620 and 693 ms blocking tasks. | The dialog maps every matching payment at once in `src/Reports.tsx:320–331`. Paginate or virtualize the list and reuse currency formatters. |
| 23 | With 36 months and allocation by billing period, changing the grouping took 242, 257 and 398 ms, with 231–379 ms main-thread tasks. The demo took about 30 ms. | `src/Reports.tsx` rebuilds the ledger and scans it for each period. Cache parsed dates, split entries into period buckets once, and reuse those buckets for grouping. |
| 24 | Initial state transferred **3,311,533 bytes**. A theme switch fetched **3,311,532 bytes** again. The demo state was about 29 KB. A cold load also transferred roughly 1.48 MB of JS and CSS, including 630 KB of CSS. | `server/database.js:121–124` returns the entire history. `src/AppRoot.tsx:75–79,100–119` refreshes after writes, while visible every minute, and on return to a tab. Fetch summaries and paginated history separately, update settings locally, skip unchanged data and enable asset compression. |

## Risks to investigate separately

- A missed refresh after other successful writes may also invite duplicate additions or imports. I reproduced this failure path for renewals only.
- The dashboard includes overdue items in the next seven days because its condition only checks the upper bound. Verify the interval immediately after importing an overdue plan, before the scheduler runs.
- The Yearly spend tile opens the default rolling 12-month report. The discrepancy is hidden in December. Verify the same navigation in January.
- Switching the display rate recalculates historical values. This is documented behavior. Decide whether accounting exports also need a rate snapshot for reproducibility.

## Retest order

1. Interrupt refresh after a successful write, retry, and confirm the ledger and renewal date change exactly once.
2. Repeat concurrent edits around a manual and a scheduled renewal. Confirm that an older form cannot move a newer billing date backwards.
3. Reconcile past payment methods, date boundaries and report totals with the same filtered ledger.
4. Run due-day reminder, retry and history-clearing scenarios with a simulated recipient.
5. Revisit mobile keyboard behavior, narrow VND layouts and large reports using the same fixtures.
