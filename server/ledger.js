import { check, choice, ClientError, clock, date, identifier, text, transaction } from './util.js'
import { currencies } from './settings.js'
import { insert, paymentSnapshot, read, write } from './database.js'

const months = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 }

// Always use the original day when recovering from a short month (e.g. Jan 31 to Feb 28 to Mar 31).
export function advance(from, cycle, anchor = from, sub = {}) {
  const next = new Date(from)
  if (sub.intervalUnit === 'day') {
    next.setUTCDate(next.getUTCDate() + sub.intervalCount)
    check(next.getUTCFullYear() <= 9999, 'Date exceeds the supported range.')
    return next.toISOString().slice(0, 10)
  }
  const day = next.getUTCDate()
  const lastDay = new Date(next)
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0)
  const target = day === lastDay.getUTCDate() ? Math.max(day, new Date(anchor).getUTCDate()) : day
  const count = sub.intervalUnit === 'month' ? sub.intervalCount : months[cycle]
  next.setUTCMonth(next.getUTCMonth() + count + 1, 0)
  next.setUTCDate(Math.min(target, next.getUTCDate()))
  check(next.getUTCFullYear() <= 9999, 'Date exceeds the supported range.')
  return next.toISOString().slice(0, 10)
}

function amount(value) {
  check(Number.isFinite(value) && value >= 0 && value <= 1e12, 'Invalid billing amount.')
  return value
}

function option(data) {
  return { label: text(data.label, 80) }
}

function integer(value, min, max) {
  check(
    Number.isInteger(value) && value >= min && value <= max,
    `Enter a whole number from ${min} to ${max}.`,
  )
  return value
}

function subscription(data, db, existing) {
  const website = text(data.website, 2048, false)
  check(
    !website || (URL.canParse(website) && /^https?:\/\//i.test(website)),
    'Enter an HTTP or HTTPS website address.',
  )
  check(date(data.nextBillingDate) >= date(data.startDate), 'Billing date must be on or after start date.')
  const row = {
    name: text(data.name, 120),
    reminderDays: data.reminderDays == null ? null : integer(data.reminderDays, 0, 365),
    cancelNoticeDays: integer(data.cancelNoticeDays ?? 0, 0, 365),
    intervalUnit: data.intervalUnit == null ? null : choice(data.intervalUnit, ['day', 'month']),
    intervalCount: integer(data.intervalCount ?? 1, 1, 365),
    splitCount: integer(data.splitCount ?? 1, 1, 100),
    paused: data.status === 'cancelled' ? 0 : integer(data.paused ?? 0, 0, 1),
    plan: text(data.plan, 120, false),
    amount: amount(data.amount),
    currency: choice(data.currency, currencies),
    billingCycle: choice(data.billingCycle, Object.keys(months)),
    startDate: data.startDate,
    nextBillingDate: data.nextBillingDate,
    status: choice(data.status, ['active', 'trial', 'cancelled']),
    cancelledAt:
      data.status !== 'cancelled'
        ? null
        : existing?.status === 'cancelled'
          ? existing.cancelledAt
          : localToday(db),
    categoryId: identifier(data.categoryId),
    paymentMethodId: identifier(data.paymentMethodId),
    renewalType: choice(data.renewalType, ['auto', 'manual']),
    website,
    notes: text(data.notes, 4000, false),
  }
  if (
    existing?.paused &&
    !row.paused &&
    row.status !== 'cancelled' &&
    row.nextBillingDate === existing.nextBillingDate
  ) {
    const today = localToday(db)
    if (row.nextBillingDate < today && row.intervalUnit === 'day') {
      const days = (Date.parse(today) - Date.parse(row.nextBillingDate)) / 86400000
      row.nextBillingDate = new Date(
        Date.parse(row.nextBillingDate) + Math.ceil(days / row.intervalCount) * row.intervalCount * 86400000,
      )
        .toISOString()
        .slice(0, 10)
    }
    while (row.nextBillingDate < today)
      row.nextBillingDate = advance(row.nextBillingDate, row.billingCycle, row.startDate, row)
  }
  return row
}

function payment(data, db, existing) {
  check(date(data.periodEnd) >= date(data.periodStart), 'Billing end must be on or after billing start.')
  const row = {
    subscriptionId: identifier(data.subscriptionId),
    amount: amount(data.amount),
    currency: choice(data.currency, currencies),
    paymentDate: date(data.paymentDate),
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
    status: choice(data.status, ['succeeded', 'failed', 'refunded']),
    verification:
      !existing || data.status !== 'succeeded' || existing.status !== 'succeeded'
        ? 'confirmed'
        : choice(data.verification, [existing.verification, 'confirmed']),
    notes: text(data.notes, 4000, false),
  }
  if (row.subscriptionId !== existing?.subscriptionId) {
    const snapshot = paymentSnapshot(db, row.subscriptionId)
    check(snapshot, 'Subscription not found.', 404)
    Object.assign(row, snapshot)
  }
  if (row.status === 'succeeded') {
    check(
      row.paymentDate <= localToday(db),
      'Paid entries cannot have a future payment date.',
      400,
      'FUTURE_PAYMENT',
    )
    const identity = ['subscriptionId', 'paymentDate', 'periodStart', 'periodEnd']
    if (
      data.allowDuplicate !== true &&
      (existing?.status !== 'succeeded' || identity.some((key) => existing[key] !== row[key]))
    ) {
      const duplicate = db
        .prepare(
          `SELECT 1 FROM payments
        WHERE subscriptionId=? AND paymentDate=? AND periodStart=? AND periodEnd=? AND status='succeeded' AND id<>?`,
        )
        .get(row.subscriptionId, row.paymentDate, row.periodStart, row.periodEnd, existing?.id || 0)
      check(
        !duplicate,
        'A paid entry already covers this date and period. Review payment history or confirm a duplicate.',
        409,
        'DUPLICATE_PAYMENT',
      )
    }
  }
  return row
}

function record(db, sub, paymentDate, periodStart, nextDate, snapshot, manual = false) {
  const periodEnd = new Date(Date.parse(nextDate) - 86400000).toISOString().slice(0, 10)
  insert(db, 'payments', {
    subscriptionId: sub.id,
    ...snapshot,
    amount: sub.amount,
    currency: sub.currency,
    paymentDate,
    periodStart,
    periodEnd,
    status: 'succeeded',
    verification: manual ? 'confirmed' : 'assumed',
    notes: '',
  })
}

function* historyPeriods(sub, today) {
  if (sub.status !== 'active' || sub.paused) return
  let start = sub.startDate
  while (start <= today && start < sub.nextBillingDate) {
    const next = advance(start, sub.billingCycle, sub.startDate, sub)
    const end = next > sub.nextBillingDate ? sub.nextBillingDate : next
    yield { start, end }
    start = end
  }
}

// Backfill stops before the next bill. The scheduler starts there, including
// automatic trials and bills due today. Budget both before inserting payments.
function generatedPayments(sub, today) {
  let count = 0
  for (const _ of historyPeriods(sub, today)) {
    if (++count > 1200) break
  }
  if (!sub.paused && sub.status !== 'cancelled' && sub.renewalType === 'auto') {
    let due = sub.nextBillingDate
    while (due <= today && count <= 1200) {
      count++
      due = advance(due, sub.billingCycle, sub.startDate, sub)
    }
  }
  check(count <= 1200, 'Choose a start date within 1,200 billing cycles.', 400, 'CYCLE_LIMIT')
  return count
}

function createSubscription(db, row, today) {
  const sub = insert(db, 'subscriptions', row)
  const snapshot = paymentSnapshot(db, sub.id)
  for (const { start, end } of historyPeriods(sub, today)) {
    record(db, sub, start, start, end, snapshot)
  }
  return sub
}

function renew(db, sub, today, manual) {
  const restart = manual && (sub.status === 'cancelled' || sub.nextBillingDate < today)
  const start = restart ? today : sub.nextBillingDate
  const anchor = restart ? start : sub.startDate
  const next = advance(start, sub.billingCycle, anchor, sub)
  const alreadyRecorded = db
    .prepare(
      `SELECT 1 FROM payments
    WHERE subscriptionId=? AND periodStart=? AND status='succeeded'`,
    )
    .get(sub.id, start)
  if (!alreadyRecorded) record(db, sub, manual ? today : start, start, next, undefined, manual)
  const startDate = sub.startDate > start ? start : sub.startDate
  db.prepare(
    `UPDATE subscriptions SET status='active',nextBillingDate=?,startDate=?,cancelledAt=NULL,
    revision=revision+1 WHERE id=?`,
  ).run(next, startDate, sub.id)
  return {
    ...sub,
    nextBillingDate: next,
    startDate,
    status: 'active',
    revision: sub.revision + 1,
    cancelledAt: null,
  }
}

// Commit small batches so long outages do not monopolize the event loop.
// The persisted next billing date is also the recovery point after a restart.
export function processDue(db, today, fromId = 1) {
  return transaction(db, () => {
    let remaining = 250
    let resumeAt
    const due = db
      .prepare(
        `SELECT * FROM subscriptions
      WHERE paused=0 AND status != 'cancelled' AND nextBillingDate <= ? AND id >= ?
        AND (renewalType='auto' OR nextBillingDate < ?) ORDER BY id LIMIT ?`,
      )
      .all(today, fromId, today, remaining + 1)
    const renewed = [],
      expired = [],
      failed = []
    const savedDue = read(db, 'dueToday')
    const dueIds = new Set(savedDue?.day === today ? savedDue.ids : [])
    for (const sub of due) {
      if (!remaining) {
        resumeAt = sub.id
        break
      }
      if (sub.renewalType === 'auto') {
        // A bad subscription should roll back its own catch-up payments only.
        db.exec('SAVEPOINT renewal')
        try {
          let current = sub
          let dueToday = false
          do {
            remaining--
            if (current.nextBillingDate === today) dueToday = true
            current = renew(db, current, today, false)
          } while (current.nextBillingDate <= today && remaining)
          if (current.nextBillingDate <= today) {
            resumeAt = sub.id
            break
          }
          if (dueToday) dueIds.add(sub.id)
          renewed.push(current)
        } catch {
          db.exec('ROLLBACK TO renewal')
          failed.push(sub)
        } finally {
          db.exec('RELEASE renewal')
        }
      } else if (sub.nextBillingDate < today) {
        remaining--
        db.prepare(
          "UPDATE subscriptions SET status='cancelled',cancelledAt=?,revision=revision+1 WHERE id=?",
        ).run(sub.nextBillingDate, sub.id)
        expired.push(sub)
      }
    }
    if (savedDue?.day !== today || dueIds.size !== savedDue.ids.length) {
      write(db, 'dueToday', { day: today, ids: [...dueIds] })
    }
    const previous = read(db, 'expirations') || []
    if (expired.length || previous.some((entry) => entry.day !== today)) {
      write(db, 'expirations', [
        ...previous.filter((entry) => entry.day === today),
        ...expired.map((sub) => ({ id: sub.id, day: today })),
      ])
    }
    const result = { renewed, expired, failed }
    if (resumeAt) result.resumeAt = resumeAt
    return result
  })
}

function localToday(db) {
  return clock(read(db, 'settings').timezone).today
}

function verifyRevision(existing, expected) {
  check(expected != null, 'Reload the latest record before making changes.', 428, 'STALE_REVISION')
  check(
    existing.revision === expected,
    'This record has changed. Reload it and review your changes.',
    409,
    'STALE_REVISION',
  )
}

function importOption(db, table, id, label) {
  if (id != null) return id
  const name = text(label, 80)
  return (
    db.prepare(`SELECT id FROM ${table} WHERE label=?`).get(name)?.id ?? insert(db, table, { label: name }).id
  )
}

// The browser sends larger imports as a chunked upload holding the same JSON body.
function uploadedImport(req, files) {
  const bytes = files.take(req, req.body.upload, 'import')
  let body
  try {
    body = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new ClientError('Invalid JSON body.')
  }
  check(body && typeof body === 'object' && !Array.isArray(body), 'Expected a JSON object.')
  return body
}

export function ledgerRoutes(app, onEvent, files) {
  for (const [table, validate] of Object.entries({
    categories: option,
    methods: option,
    subscriptions: subscription,
    payments: payment,
  })) {
    const path = '/api/' + table
    app.post(path, ({ db, body }, res) => {
      const row = transaction(db, () => {
        const row = validate(body, db)
        if (table !== 'subscriptions') return insert(db, table, row)
        const today = localToday(db)
        generatedPayments(row, today)
        return createSubscription(db, row, today)
      })
      res.status(201).json(row)
    })
    app.put(path + '/:id', ({ db, body, params }, res) => {
      const id = identifier(Number(params.id))
      const { record, changed } = transaction(db, () => {
        const existing = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id)
        check(existing, 'Record not found.', 404)
        if (existing.revision != null) verifyRevision(existing, body.revision)
        const row = validate({ ...existing, ...body }, db, existing)
        const fields = Object.keys(row).filter((key) => row[key] !== existing[key])
        if (!fields.length) return { record: existing, changed: false }
        const assignments = fields.map((key) => key + '=?')
        if (existing.revision != null) assignments.push('revision=revision+1')
        const record = db
          .prepare(`UPDATE ${table} SET ${assignments.join(',')} WHERE id=? RETURNING *`)
          .get(...fields.map((key) => row[key]), id)
        if (table === 'subscriptions' && (fields.includes('amount') || fields.includes('currency'))) {
          const today = localToday(db)
          insert(db, 'priceHistory', {
            subscriptionId: id,
            effectiveDate: record.startDate > today ? record.startDate : today,
            amount: record.amount,
            currency: record.currency,
          })
        }
        return { record, changed: true }
      })
      if (changed && table === 'subscriptions') onEvent(db, 'change', record)
      res.json(record)
    })
    app.delete(path + '/:id', ({ db, params, body }, res) => {
      const id = identifier(Number(params.id))
      transaction(db, () => {
        const existing = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id)
        check(existing, 'Record not found.', 404)
        if (existing.revision != null && body.revision != null) verifyRevision(existing, body.revision)
        db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id)
      })
      res.json({ ok: true })
    })
  }

  app.post('/api/subscriptions/:id/renew', ({ db, params, body }, res) => {
    const id = identifier(Number(params.id))
    const { expectedNextBillingDate, revision } = body
    check(expectedNextBillingDate != null, 'Refresh the subscription before renewing.', 428, 'STALE_REVISION')
    let result, attempt
    try {
      result = transaction(db, () => {
        const sub = db.prepare('SELECT * FROM subscriptions WHERE id=?').get(id)
        check(sub, 'Subscription not found.', 404)
        check(!sub.paused, 'Resume this subscription before renewing.', 409)
        // Return the original successful result after a dropped response. The billing date alone
        // may be unchanged after reactivating a plan, so retain the source revision too.
        const receipt = db.prepare('SELECT * FROM renewalReceipts WHERE subscriptionId=?').get(id)
        if (
          receipt?.expectedNextBillingDate === expectedNextBillingDate &&
          receipt.revision + 1 === sub.revision &&
          (revision == null || revision === receipt.revision)
        ) {
          return sub
        }
        if (revision != null) verifyRevision(sub, revision)
        check(
          sub.nextBillingDate === expectedNextBillingDate,
          'The billing date has changed. Refresh before renewing.',
          409,
          'STALE_REVISION',
        )
        attempt = sub
        const updated = renew(db, sub, localToday(db), true)
        db.prepare('INSERT OR REPLACE INTO renewalReceipts VALUES (?,?,?)').run(
          id,
          sub.nextBillingDate,
          sub.revision,
        )
        return updated
      })
    } catch (error) {
      if (attempt) onEvent(db, 'failure', attempt)
      throw error
    }
    if (attempt) onEvent(db, 'renewal', result)
    res.json(result)
  })
  app.post('/api/import', (req, res) => {
    const { db } = req
    const { subscriptions } = req.body.upload ? uploadedImport(req, files) : req.body
    check(
      Array.isArray(subscriptions) && subscriptions.length && subscriptions.length <= 1000,
      'Import between 1 and 1,000 subscriptions at a time.',
      400,
      'IMPORT_LIMIT',
    )
    const today = localToday(db)
    transaction(db, () => {
      let count = 0
      const rows = subscriptions.map((data) => {
        check(data && typeof data === 'object', 'Invalid subscription.')
        const row = subscription(
          {
            ...data,
            categoryId: importOption(db, 'categories', data.categoryId, data.categoryLabel),
            paymentMethodId: importOption(db, 'methods', data.paymentMethodId, data.paymentMethodLabel),
          },
          db,
        )
        // A historical cancellation with an unknown date did not necessarily happen on import day.
        if (row.status === 'cancelled') row.cancelledAt = data.cancelledAt ? date(data.cancelledAt) : null
        count += generatedPayments(row, today)
        check(
          count <= 50000,
          'Split imports into batches of up to 50,000 generated payments.',
          400,
          'IMPORT_LIMIT',
        )
        return row
      })
      for (const row of rows) createSubscription(db, row, today)
    })
    res.json({ count: subscriptions.length })
  })
  app.post('/api/reset', ({ db }, res) => {
    transaction(db, () => {
      db.exec('DELETE FROM subscriptions; DELETE FROM notifications;')
      db.exec(
        "DELETE FROM metadata WHERE key IN ('expirations','dueToday','remindersChecked','calendarFeed')",
      )
      if (
        db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notificationDeliveries'").get()
      ) {
        db.exec('DELETE FROM notificationDeliveries')
      }
    })
    res.json({ ok: true })
  })
}
