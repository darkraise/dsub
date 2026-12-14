import { test } from 'node:test'
import { once } from 'node:events'
import { mkdtempSync, unlinkSync, rmdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { advance, processDue } from './ledger.js'
import { defaults } from './settings.js'
import { insert, openDatabase, read, state, write } from './database.js'
import { scheduler } from './notifications.js'
import { clock } from './util.js'

const credentials = { username: 'test', password: 'example-password' }
const subscription = {
  name: 'Example',
  plan: 'Monthly',
  amount: 12.99,
  currency: 'EUR',
  categoryId: 1,
  paymentMethodId: 1,
  status: 'active',
  billingCycle: 'monthly',
  renewalType: 'auto',
  startDate: '2024-01-31',
  nextBillingDate: '2024-04-30',
  website: '',
  notes: '',
}

async function serve(t, env = {}, services = {}) {
  const workspace = createApp(
    { DATABASE_PATH: ':memory:', ...env },
    {
      send: async () => {
        throw new Error('Delivery disabled in tests')
      },
      rates: async () => defaults({}).rates,
      ...services,
    },
  )
  const server = workspace.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let closing
  const close = () => (closing ??= new Promise((resolve) => server.close(resolve)).then(workspace.close))
  t.after(close)
  let cookie = ''
  const request = async (path, method = 'GET', payload, status = 200) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method,
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
    const result = await response.json()
    assert.equal(response.status, status, `${method} ${path} ${JSON.stringify(result).slice(0, 300)}`)
    if (status >= 400) assert.ok(result.error)
    return result
  }
  return { request, tick: workspace.tick, close }
}

test('shutdown waits for both scheduled and edit notifications to finish logging', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsub-shutdown-'))
  const path = join(dir, 'ledger.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  let calls = 0
  const { request, tick, close } = await serve(
    t,
    {
      DATABASE_PATH: path,
      WEBHOOK_URL: 'https://example.invalid',
    },
    {
      send: async () => {
        if (++calls === 2) started.resolve()
        await gate.promise
      },
    },
  )
  await request('setup', 'POST', credentials)
  await request('settings', 'PUT', {
    timezone: 'UTC',
    autoRates: false,
    webhookEnabled: true,
    subscriptionChanges: true,
    renewalReminders: false,
  })
  const sub = await request('subscriptions', 'POST', subscription, 201)
  await request('subscriptions/' + sub.id, 'PUT', { revision: sub.revision, name: 'Updated' })
  const running = tick(new Date('2024-04-30T12:00:00Z'))
  await started.promise
  const closing = close()
  await new Promise((resolve) => setImmediate(resolve))
  gate.resolve()
  await Promise.all([running, closing])
  const db = openDatabase(path)
  try {
    assert.deepEqual(
      state(db)
        .notifications.map((row) => row.type)
        .sort(),
      ['change', 'renewal'],
    )
  } finally {
    db.close()
  }
})

test('generated charges require confirmation, and edits record price changes without rewriting the past', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const s = await request(
    'subscriptions',
    'POST',
    {
      ...subscription,
      intervalUnit: 'day',
      intervalCount: 14,
      splitCount: 3,
      reminderDays: 0,
      cancelNoticeDays: 2,
    },
    201,
  )
  const { payments, priceHistory } = await request('state')
  assert.equal(payments.length, 7)
  assert.equal(priceHistory[0].amount, s.amount)
  assert(payments.every((p) => p.verification === 'assumed'))
  const p = payments[0]
  const confirmed = await request('payments/' + p.id, 'PUT', {
    revision: p.revision,
    verification: 'confirmed',
  })
  assert.equal(confirmed.verification, 'confirmed')
  await request('subscriptions/' + s.id, 'PUT', { revision: s.revision, amount: 23 })
  const updated = await request('state')
  assert.deepEqual(
    updated.priceHistory.map((p) => p.amount),
    [23, s.amount],
  )
  assert.equal(updated.payments[0].amount, p.amount)
  for (const patch of [
    { intervalCount: 0 },
    { reminderDays: -1 },
    { cancelNoticeDays: 366 },
    { splitCount: 101 },
    { intervalUnit: 'week' },
  ])
    await request('subscriptions', 'POST', { ...subscription, ...patch }, 400)
})

test('pausing skips missed cycles on resume and disallows renewal while paused', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const s = await request('subscriptions', 'POST', { ...subscription, paused: 1 }, 201)
  const path = 'subscriptions/' + s.id
  await request(path + '/renew', 'POST', { expectedNextBillingDate: s.nextBillingDate }, 409)
  const resumed = await request(path, 'PUT', { paused: 0, revision: s.revision })
  assert(resumed.nextBillingDate > s.nextBillingDate)
  assert.deepEqual((await request('state')).payments, [])
  await request(path + '/renew', 'POST', { expectedNextBillingDate: resumed.nextBillingDate })
  assert.equal((await request('state')).payments[0].verification, 'confirmed')
})

test('household logins can edit the shared ledger and cannot perform owner operations', async (t) => {
  const { request } = await serve(t)
  await request('setup', 'POST', credentials)
  await request('settings', 'PUT', {
    email: 'owner@example.invalid',
    language: 'vi',
    notificationLanguage: 'vi',
  })
  const member = { username: 'Alex', password: 'initial-password' }
  await request('sharing/members', 'POST', member, 201)
  const { members } = await request('sharing')
  assert.deepEqual(members, [{ id: 1, username: member.username }])
  await request('logout', 'POST')
  const session = await request('login', 'POST', member)
  assert(session.member)
  assert.equal((await request('state')).settings.email, '')
  await request('sharing', 'GET', undefined, 403)
  await request('reset', 'POST', {}, 403)
  await request('backup', 'GET', undefined, 403)
  await request('calendar/feed', 'POST', {}, 403)
  await request('settings', 'PUT', { email: 'changed@example.invalid' }, 403)
  const sub = await request('subscriptions', 'POST', subscription, 201)
  await request('password', 'POST', { currentPassword: member.password, newPassword: 'another-password' })
  assert((await request('session')).member)
  await request('logout', 'POST')
  await request('login', 'POST', credentials)
  const state = await request('state')
  assert.equal(state.subscriptions[0].id, sub.id)
  assert.equal(state.settings.email, 'owner@example.invalid')
  await request('sharing/members/1', 'DELETE')
  await request('logout', 'POST')
  await request('login', 'POST', { username: member.username, password: 'another-password' }, 401)
})

test('the sample ledger is isolated, setup creates an empty owner workspace and sign-in persists', async (t) => {
  const { request } = await serve(t)
  assert.deepEqual(await request('session'), { setup: true, username: null })
  assert.ok((await request('state')).subscriptions.length)
  await request('test', 'POST', { channel: 'telegram' }, 403)
  await request('rates', 'POST', {}, 403)
  await request('setup', 'POST', { ...credentials, password: 'short' }, 400)
  await request('setup', 'POST', credentials)
  assert.deepEqual((await request('state')).subscriptions, [])
  assert.deepEqual(await request('session'), { setup: false, username: 'test' })
  await request('setup', 'POST', credentials, 409)
  await request('password', 'POST', {
    currentPassword: credentials.password,
    newPassword: 'updated-password',
  })
  await request('logout', 'POST', {})
  await request('state', 'GET', undefined, 401)
  await request('login', 'POST', { ...credentials, password: 'updated-password' })
  await request('state')
})

test('options, subscription CRUD, historical payments, edits, cancellation and reactivation', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const { id } = await request('categories', 'POST', { label: 'Extra' }, 201)
  await request('categories', 'POST', { label: 'extra' }, 409)
  await request('categories/' + id, 'PUT', { label: 'Custom' })
  const row = await request('subscriptions', 'POST', { ...subscription, categoryId: id }, 201)
  await request('categories/' + id, 'DELETE', undefined, 409)
  const path = 'subscriptions/' + row.id
  let history = (await request('state')).payments
  assert.deepEqual(
    history.map((p) => p.paymentDate),
    ['2024-03-31', '2024-02-29', '2024-01-31'],
  )
  assert.equal(history[0].periodEnd, '2024-04-29')
  const cancelled = await request(path, 'PUT', { revision: row.revision, amount: 19.99, status: 'cancelled' })
  assert.match(cancelled.cancelledAt, /^\d{4}-\d{2}-\d{2}$/)
  assert.notEqual(cancelled.cancelledAt, cancelled.nextBillingDate)
  assert.deepEqual((await request('state')).payments, history)
  await request('payments/' + history[0].id, 'PUT', { revision: history[0].revision, status: 'refunded' })
  await request('payments/' + history[1].id, 'DELETE')
  const newPayment = await request('payments', 'POST', { ...history[1], status: 'failed' }, 201)
  assert.equal(newPayment.status, 'failed')
  const reactivated = await request(path + '/renew', 'POST', {
    expectedNextBillingDate: cancelled.nextBillingDate,
    revision: cancelled.revision,
  })
  assert.equal(reactivated.status, 'active')
  assert.equal(reactivated.cancelledAt, null)
  history = (await request('state')).payments
  assert.equal(history.length, 4)
  assert.equal(history[0].amount, 19.99)
  assert.equal(history[1].status, 'refunded')
  await request(path, 'DELETE')
  assert.deepEqual((await request('state')).payments, [])
  await request('categories/' + id, 'DELETE')
})

test('batch import is atomic, rejects invalid references and excludes trials from payment backfill', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  await request(
    'import',
    'POST',
    { subscriptions: [subscription, { ...subscription, categoryId: 999 }] },
    409,
  )
  assert.deepEqual((await request('state')).subscriptions, [])
  await request('subscriptions', 'POST', { ...subscription, startDate: '2024-02-31' }, 400)
  await request('subscriptions', 'POST', { ...subscription, amount: -1 }, 400)
  await request('import', 'POST', { subscriptions: [subscription, { ...subscription, status: 'trial' }] })
  const data = await request('state')
  assert.equal(data.subscriptions.length, 2)
  assert.equal(data.payments.length, 3)
})

test('renewal and concurrent edits stay consistent when a response is lost', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const row = await request('subscriptions', 'POST', subscription, 201)
  const path = 'subscriptions/' + row.id
  const payload = { expectedNextBillingDate: row.nextBillingDate, revision: row.revision }
  await request(path + '/renew', 'POST', {}, 428)
  const renew = () => request(path + '/renew', 'POST', payload)
  const [updated, retry] = await Promise.all([renew(), renew()])
  assert.deepEqual(updated, retry)
  assert.equal(updated.revision, row.revision + 1)
  const conflict = await request(path, 'PUT', { ...row, notes: 'Old form' }, 409)
  assert.equal(conflict.code, 'STALE_REVISION')
  await request(path, 'PUT', { notes: 'No revision' }, 428)
  await request(path, 'DELETE', { revision: row.revision }, 409)
  const edited = await request(path, 'PUT', { revision: updated.revision, notes: 'Current form' })
  assert.equal(edited.nextBillingDate, updated.nextBillingDate)
  await request(path + '/renew', 'POST', payload, 409)
  assert.equal((await request('state')).payments.length, 4)
})

test('automatic renewal invalidates a previously opened subscription edit', async (t) => {
  const { request, tick } = await serve(t)
  await request('setup', 'POST', credentials)
  const row = await request('subscriptions', 'POST', subscription, 201)
  await tick(new Date('2024-05-01T12:00:00Z'))
  const path = 'subscriptions/' + row.id
  await request(path, 'PUT', { ...row, notes: 'Older draft' }, 409)
  await request(path + '/renew', 'POST', { expectedNextBillingDate: row.nextBillingDate }, 409)
  assert.equal((await request('state')).subscriptions[0].nextBillingDate, '2024-05-31')
})

test('payment revisions, historical labels, explicit duplicates and future paid dates', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const row = await request('subscriptions', 'POST', subscription, 201)
  const data = await request('state')
  const [original] = data.payments
  assert.equal(original.categoryLabel, data.categories[0].label)
  assert.equal(original.paymentMethodLabel, data.methods[0].label)
  await request('subscriptions/' + row.id, 'PUT', {
    revision: row.revision,
    paymentMethodId: 2,
    categoryId: 2,
  })
  await request('methods/1', 'DELETE')
  await request('categories/1', 'PUT', { label: 'New label' })
  const path = 'payments/' + original.id
  const patch = { revision: original.revision, notes: 'Edited' }
  const edited = await request(path, 'PUT', patch)
  assert.equal(edited.paymentMethodLabel, original.paymentMethodLabel)
  assert.equal(edited.categoryLabel, original.categoryLabel)
  await request(path, 'PUT', patch, 409)
  assert.equal((await request('payments', 'POST', original, 409)).code, 'DUPLICATE_PAYMENT')
  const duplicate = await request('payments', 'POST', { ...original, allowDuplicate: true }, 201)
  assert.equal(duplicate.paymentMethodLabel, data.methods[1].label)
  assert.equal(duplicate.categoryLabel, data.categories[1].label)
  const future = { ...original, paymentDate: '9999-12-31' }
  assert.equal((await request('payments', 'POST', future, 400)).code, 'FUTURE_PAYMENT')
  const failed = await request('payments', 'POST', { ...future, status: 'failed' }, 201)
  await request('payments/' + failed.id, 'PUT', { revision: failed.revision, status: 'succeeded' }, 400)
  await request(
    'payments/' + failed.id,
    'PUT',
    { revision: failed.revision, status: 'succeeded', paymentDate: original.paymentDate },
    409,
  )
})

test('import creates missing options once and rolls them back with a failed batch', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const incoming = {
    ...subscription,
    categoryId: undefined,
    paymentMethodId: undefined,
    categoryLabel: 'Custom category',
    paymentMethodLabel: 'Custom method',
  }
  await request('import', 'POST', { subscriptions: [incoming, { ...incoming, amount: -5 }] }, 400)
  assert.ok(!(await request('state')).categories.some((c) => c.label === incoming.categoryLabel))
  await request('import', 'POST', { subscriptions: [incoming, { ...incoming, name: 'Second service' }] })
  const data = await request('state')
  assert.equal(data.methods.filter((m) => m.label === incoming.paymentMethodLabel).length, 1)
  assert.equal(data.categories.filter((c) => c.label === incoming.categoryLabel).length, 1)
  assert.ok(data.payments.every((p) => p.paymentMethodLabel === incoming.paymentMethodLabel))
})

test('import preserves known cancellation dates and does not invent missing ones', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const cancelled = { ...subscription, status: 'cancelled' }
  await request('import', 'POST', { subscriptions: [cancelled, { ...cancelled, cancelledAt: '2024-03-04' }] })
  assert.deepEqual(
    (await request('state')).subscriptions.map((row) => row.cancelledAt),
    [null, '2024-03-04'],
  )
})

test('cycle and batch limits return stable codes and leave no partial history', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const invalid = await request('subscriptions', 'POST', { ...subscription, startDate: '1900-01-01' }, 400)
  assert.equal(invalid.code, 'CYCLE_LIMIT')
  const batch = await request('import', 'POST', { subscriptions: Array(1001).fill(subscription) }, 400)
  assert.equal(batch.code, 'IMPORT_LIMIT')
  const data = await request('state')
  assert.equal(data.subscriptions.length, 0)
  assert.equal(data.payments.length, 0)
})

test('import limits include automatic catch-up, including trials and the due date', async (t) => {
  const { request } = await serve(t)
  await request('reset', 'POST')
  const today = clock((await request('state')).settings.timezone).today
  const ago = (days) => new Date(Date.parse(today) - days * 86400000).toISOString().slice(0, 10)
  const daily = {
    ...subscription,
    intervalUnit: 'day',
    intervalCount: 1,
    startDate: ago(999),
    nextBillingDate: ago(999),
  }
  const trial = { ...daily, status: 'trial', startDate: today, nextBillingDate: today }
  const batch = await request('import', 'POST', { subscriptions: [...Array(50).fill(daily), trial] }, 400)
  assert.equal(batch.code, 'IMPORT_LIMIT')
  const tooOld = { ...daily, startDate: ago(1200) }
  const single = await request('import', 'POST', { subscriptions: [tooOld] }, 400)
  assert.equal(single.code, 'CYCLE_LIMIT')
  assert.deepEqual((await request('state')).subscriptions, [])
  await request('import', 'POST', { subscriptions: Array(50).fill(daily) })
  assert.equal((await request('state')).subscriptions.length, 50)
})

test('legacy overdue plans make bounded progress and send one confirmation after catch-up', async (t) => {
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  write(db, 'settings', {
    ...defaults({}),
    autoRates: false,
    timezone: 'UTC',
    renewalReminders: false,
    webhookEnabled: true,
  })
  const startDate = '2020-01-01'
  insert(db, 'subscriptions', {
    ...subscription,
    startDate,
    nextBillingDate: startDate,
    intervalUnit: 'day',
    intervalCount: 1,
  })
  const today = '2024-01-01'
  const first = processDue(db, today)
  assert.equal(first.failed.length, 0)
  assert.equal(first.renewed.length, 0)
  const count = () => db.prepare('SELECT count(*) AS n FROM payments').get().n
  assert.ok(count() > 0 && count() < 1200)
  const messages = []
  const jobs = scheduler(
    db,
    { WEBHOOK_URL: 'https://example.invalid' },
    {
      send: async (...args) => messages.push(args[3]),
    },
  )
  await jobs.tick(new Date(today))
  await jobs.tick(new Date(today))
  assert.equal(count(), 1462)
  assert.equal(messages.length, 1)
  assert.match(messages[0], /2024-01-02/)
  assert.deepEqual(read(db, 'dueToday'), { day: today, ids: [1] })
})

test('scheduler advances every missed cycle exactly once and expires unpaid manual subscriptions', () => {
  assert.equal(advance('2024-02-29', 'yearly'), '2025-02-28')
  assert.equal(advance('2025-11-30', 'quarterly'), '2026-02-28')
  assert.equal(advance('2025-08-31', 'semiannual'), '2026-02-28')
  const db = openDatabase(':memory:')
  try {
    insert(db, 'subscriptions', subscription)
    insert(db, 'subscriptions', { ...subscription, renewalType: 'manual' })
    assert.equal(processDue(db, '2024-04-30').expired.length, 0)
    assert.equal(processDue(db, '2024-07-01').expired.length, 1)
    assert.deepEqual(processDue(db, '2024-07-01'), { renewed: [], expired: [], failed: [] })
    const data = state(db)
    assert.equal(data.payments.length, 3)
    assert.equal(data.subscriptions[0].nextBillingDate, '2024-07-31')
    assert.equal(data.subscriptions[0].revision, 4)
    assert.equal(data.subscriptions[1].status, 'cancelled')
    assert.equal(data.subscriptions[1].cancelledAt, '2024-04-30')
    assert.equal(data.subscriptions[1].revision, 2)
    processDue(db, '2024-09-30')
    processDue(db, '2024-09-30')
    assert.deepEqual(read(db, 'dueToday'), { day: '2024-09-30', ids: [1] })
  } finally {
    db.close()
  }
})

test('settings, scheduled reminder deduplication, failed delivery, retry and rate refresh using local stubs', async (t) => {
  let sent = 0,
    updates = 0
  const { request, tick } = await serve(
    t,
    { TELEGRAM_BOT_TOKEN: 'disabled-in-test' },
    {
      send: async () => {
        if (++sent === 1) throw new Error('Offline')
      },
      rates: async () => {
        ++updates
        return { ...defaults({}).rates, GBP: 0.8 }
      },
    },
  )
  await request('setup', 'POST', credentials)
  await request('settings', 'PUT', { timezone: 'unknown' }, 400)
  await request('settings', 'PUT', { rates: { USD: 0 } }, 400)
  await request('settings', 'PUT', {
    telegramEnabled: true,
    chatId: '123',
    checkTime: '08:00',
    timezone: 'UTC',
  })
  await request('test', 'POST', { channel: 'telegram' }, 502)
  const [entry] = (await request('state')).notifications
  assert.equal(entry.status, 'failed')
  await request('notifications/' + entry.id + '/retry', 'POST')
  await request('subscriptions', 'POST', subscription, 201)
  await tick(new Date('2024-04-29T07:59:00Z'))
  assert.equal(sent, 2)
  await tick(new Date('2024-04-29T08:00:00Z'))
  await tick(new Date('2024-04-29T08:01:00Z'))
  assert.equal(sent, 3)
  assert.equal(updates, 1)
  const data = await request('state')
  assert.equal(data.settings.rates.GBP, 0.8)
  assert.equal(data.notifications[0].type, 'reminder')
  await tick(new Date('2024-04-30T08:00:00Z'))
  assert.equal((await request('state')).notifications[0].type, 'renewal')
  await request('rates', 'POST')
  assert.equal(updates, 3)
  await request('notifications', 'DELETE')
  assert.deepEqual((await request('state')).notifications, [])
})

test('file-backed SQLite preserves edits and respects deletions across restarts', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsub-test-'))
  const path = join(directory, 'ledger.sqlite')
  let db = openDatabase(path)
  try {
    const initial = state(db)
    const oldSettings = { ...initial.settings, language: 'zh-CN' }
    delete oldSettings.subscriptionChanges
    delete oldSettings.renewalFailures
    write(db, 'settings', oldSettings)
    db.prepare('DELETE FROM categories WHERE id=?').run(initial.categories.at(-1).id)
    insert(db, 'subscriptions', subscription)
    // Simulate an earlier ledger with neither snapshots nor revision columns.
    for (const [table, columns] of Object.entries({
      subscriptions: ['revision', 'cancelledAt'],
      payments: ['revision', 'categoryId', 'paymentMethodId', 'categoryLabel', 'paymentMethodLabel'],
      notifications: ['retryOf', 'retriedBy'],
    })) {
      for (const col of columns) db.exec(`ALTER TABLE ${table} DROP COLUMN ${col}`)
    }
    db.exec(`INSERT INTO payments (subscriptionId,amount,currency,paymentDate,periodStart,periodEnd,status,notes)
      VALUES (1, 12.99, 'EUR', '9999-12-31', '2024-01-31','2024-02-28', 'succeeded', '')`)
    db.close()
    db = openDatabase(path)
    const restored = state(db)
    assert.equal(restored.settings.subscriptionChanges, false)
    assert.equal(restored.settings.renewalFailures, false)
    assert.equal(restored.settings.language, 'zh-CN')
    assert.equal(restored.categories.length, initial.categories.length - 1)
    assert.equal(restored.subscriptions[0].name, subscription.name)
    assert.equal(restored.subscriptions[0].revision, 1)
    assert.equal(restored.payments[0].revision, 1)
    assert.equal(restored.payments[0].paymentDate, '9999-12-31')
    assert.equal(restored.payments[0].paymentMethodLabel, initial.methods[0].label)
    db.exec("UPDATE methods SET label='Renamed' WHERE id=1")
    db.close()
    db = openDatabase(path)
    assert.equal(state(db).payments[0].paymentMethodLabel, initial.methods[0].label)
  } finally {
    if (db.isOpen) db.close()
    unlinkSync(path)
    rmdirSync(directory)
  }
})

test('disabled reminders do not prevent renewal tracking, and a daily check can warn about expirations', async (t) => {
  const events = []
  const { request, tick } = await serve(
    t,
    { EMAIL_HOST: 'localhost', EMAIL_FROM: 'dsub@example.org' },
    {
      send: async (_env, channel, recipient, message) => events.push({ channel, recipient, message }),
    },
  )
  await request('setup', 'POST', credentials)
  await request('settings', 'PUT', {
    emailEnabled: true,
    email: 'test@example.org',
    notificationLanguage: 'zh-CN',
    schedulerEnabled: false,
    autoRates: false,
    timezone: 'Asia/Ho_Chi_Minh',
  })
  await request('subscriptions', 'POST', subscription, 201)
  await request('subscriptions', 'POST', { ...subscription, renewalType: 'manual' }, 201)
  await tick(new Date('2024-04-30T18:00:00Z'))
  const { subscriptions } = await request('state')
  assert.equal(subscriptions[0].nextBillingDate, '2024-05-31')
  assert.equal(subscriptions[1].status, 'cancelled')
  assert.equal(events.length, 0)
  await request('settings', 'PUT', { schedulerEnabled: true })
  await tick(new Date('2024-05-01T02:00:00Z'))
  assert.equal(events.length, 1)
  assert.equal(events[0].recipient, 'test@example.org')
  assert.match(events[0].message, /已到期/)
})

test('subscription change and manual renewal failure alerts are opt-in and ignore no-op edits', async (t) => {
  const events = []
  const { request } = await serve(
    t,
    { TELEGRAM_BOT_TOKEN: 'test-only' },
    {
      send: async (_env, _channel, _recipient, message) => events.push(message),
    },
  )
  await request('setup', 'POST', credentials)
  await request('settings', 'PUT', { telegramEnabled: true, chatId: '123' })
  const row = await request(
    'subscriptions',
    'POST',
    {
      ...subscription,
      startDate: '9999-12-01',
      nextBillingDate: '9999-12-31',
    },
    201,
  )
  const path = 'subscriptions/' + row.id
  let current = await request(path, 'PUT', { revision: row.revision, name: 'Revised' })
  const renew = { expectedNextBillingDate: row.nextBillingDate }
  await request(path + '/renew', 'POST', renew, 400)
  assert.equal(events.length, 0)
  await request('settings', 'PUT', { subscriptionChanges: true, renewalFailures: true })
  await request(path, 'PUT', { revision: current.revision, name: 'Revised' })
  current = await request(path, 'PUT', { revision: current.revision, amount: 27 })
  await request(path, 'PUT', { revision: current.revision, amount: 28 })
  await request(path + '/renew', 'POST', renew, 400)
  await request(path + '/renew', 'POST', renew, 400)
  const { notifications } = await request('state')
  assert.deepEqual(
    notifications.map((n) => n.type),
    ['failure', 'change', 'change'],
  )
  assert.equal(events.length, 3)
  assert.match(events[1], /EUR 28/)
})

test('failed auto-renewals roll back independently, leave other renewals intact and send one failure alert', async () => {
  const db = openDatabase(':memory:')
  try {
    write(db, 'settings', {
      ...defaults({}),
      autoRates: false,
      timezone: 'UTC',
      renewalFailures: true,
      renewalReminders: false,
      telegramEnabled: true,
      chatId: '123',
    })
    insert(db, 'subscriptions', subscription)
    insert(db, 'subscriptions', { ...subscription, name: 'Unaffected' })
    db.exec(`CREATE TEMP TRIGGER simulated_error BEFORE INSERT ON payments
      WHEN new.subscriptionId = 1 AND new.periodStart = '2024-05-31'
      BEGIN SELECT RAISE(ABORT, 'test-only failure'); END`)
    const events = []
    const { tick } = scheduler(
      db,
      { TELEGRAM_BOT_TOKEN: 'test-only' },
      {
        send: async (_env, _channel, _recipient, message) => {
          events.push(message)
          if (message.includes('Example')) throw new Error('Simulate failed alert delivery')
        },
      },
    )
    await tick(new Date('2024-06-15T12:00:00Z'))
    await tick(new Date('2024-06-15T12:01:00Z'))
    const data = state(db)
    assert.equal(data.subscriptions[0].nextBillingDate, '2024-04-30')
    assert.equal(data.subscriptions[1].nextBillingDate, '2024-06-30')
    assert.deepEqual(
      data.payments.map((p) => p.subscriptionId),
      [2, 2],
    )
    assert.deepEqual(
      data.notifications.map((n) => n.type),
      ['failure', 'renewal'],
    )
    assert.equal(data.notifications[0].status, 'failed')
    assert.equal(events.length, 2)
  } finally {
    db.close()
  }
})

test('login attempts are limited per forwarded client only when the proxy is trusted', async (t) => {
  for (const [env, expected] of [
    [{}, 429],
    [{ TRUST_PROXY: 'false' }, 429],
    [{ TRUST_PROXY: '1' }, 401],
    [{ TRUST_PROXY: 'loopback' }, 401],
  ]) {
    const { port, close } = await (async () => {
      const workspace = createApp({ DATABASE_PATH: ':memory:', ...env })
      const server = workspace.app.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const close = () => new Promise((resolve) => server.close(resolve)).then(workspace.close)
      return { port: server.address().port, close }
    })()
    t.after(close)
    const login = async (client) =>
      (
        await fetch(`http://127.0.0.1:${port}/api/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': client },
          body: JSON.stringify({ username: 'nobody', password: 'wrong-password' }),
        })
      ).status
    for (let i = 0; i < 10; i++) assert.equal(await login('203.0.113.1'), 401)
    assert.equal(await login('203.0.113.1'), 429)
    assert.equal(await login('203.0.113.2'), expected, JSON.stringify(env))
  }
})
