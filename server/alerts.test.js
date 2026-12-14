import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { scheduler } from './notifications.js'
import { insert, openDatabase, read, write } from './database.js'
import { clock } from './util.js'
import { plan } from './calendar.js'

const testEnv = { EMAIL_HOST: 'example.invalid', EMAIL_FROM: 'local@example.invalid' }
function workspace(t, settings = {}) {
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  write(db, 'settings', {
    ...read(db, 'settings'),
    autoRates: false,
    timezone: 'Asia/Ho_Chi_Minh',
    emailEnabled: true,
    email: 'example@example.invalid',
    renewalConfirmations: false,
    daysBefore: 0,
    checkTime: '09:00',
    ...settings,
  })
  const create = (renewalType = 'auto', nextBillingDate = '2026-12-15') =>
    insert(db, 'subscriptions', {
      name: renewalType,
      plan: 'Plan',
      amount: 10,
      currency: 'USD',
      categoryId: 1,
      paymentMethodId: 1,
      status: 'active',
      billingCycle: 'monthly',
      renewalType,
      startDate: nextBillingDate,
      nextBillingDate,
      website: '',
      notes: '',
    })
  const attempts = []
  const start = (stub = () => {}) =>
    scheduler(db, testEnv, {
      async send(_env, channel, recipient, message) {
        attempts.push({ channel, recipient, message })
        await stub()
      },
    })
  const history = () => db.prepare('SELECT * FROM notifications ORDER BY id').all()
  return { db, start, create, attempts, history }
}

test('per-service reminders and cancellation deadlines run independently and skip paused plans', async (t) => {
  const { db, create, start, history } = workspace(t, { daysBefore: 1, notificationLanguage: 'vi' })
  const first = create('manual', '2026-12-20')
  const second = create('manual', '2026-12-16')
  db.prepare('UPDATE subscriptions SET reminderDays=5,cancelNoticeDays=5 WHERE id=?').run(first.id)
  db.prepare('UPDATE subscriptions SET paused=1 WHERE id=?').run(second.id)
  const jobs = start()
  await jobs.tick(new Date('2026-12-15T07:00:00Z'))
  await jobs.tick(new Date('2026-12-15T08:00:00Z'))
  assert.deepEqual(
    history().map((row) => row.type),
    ['deadline', 'reminder'],
  )
  assert.match(history()[0].message, /hạn cuối/)
})

test('deadline alerts match the planner beyond the next bill and exclude prepaid periods', async (t) => {
  const { db, create, start, history } = workspace(t)
  create('auto', '2027-01-01')
  const prepaid = create('manual', '2027-01-01')
  db.exec('UPDATE subscriptions SET cancelNoticeDays=40')
  insert(db, 'payments', {
    subscriptionId: prepaid.id,
    paymentDate: '2026-12-20',
    periodStart: '2027-02-01',
    periodEnd: '2027-02-28',
    status: 'succeeded',
    amount: 10,
    currency: 'USD',
    notes: '',
  })
  const now = new Date('2026-12-23T03:00:00Z')
  const deadlines = plan(db, '2026-12', now).events.filter((e) => e.kind === 'deadline')
  assert.deepEqual(
    deadlines.map((e) => e.billingDate),
    ['2027-02-01'],
  )
  await start().tick(now)
  assert.deepEqual(
    history().map((e) => e.type),
    ['deadline'],
  )
  assert.match(history()[0].message, /2027-02-01/)
  db.exec("DELETE FROM metadata WHERE key='remindersChecked'")
  await start().tick(now)
  assert.equal(history().length, 1)
})

async function api(t, db, jobs) {
  const app = express()
  app.use(express.json(), (req, res, next) => {
    req.db = db
    next()
  })
  jobs.routes(app)
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return async (path = 'notifications/check', method = 'POST', status = 200) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'email' }),
    })
    const body = await response.json()
    assert.equal(response.status, status, JSON.stringify(body))
    return body
  }
}

test('a first tick after check time reminds automatic and manual plans on the local due date', async (t) => {
  const { db, create, start, attempts } = workspace(t)
  create()
  create('manual')
  await start().tick(new Date('2026-12-15T02:05:00Z'))
  assert.equal(attempts.length, 2)
  for (const { message } of attempts) assert.match(message, /Billing date 2026-12-15/)
  assert.deepEqual(
    db
      .prepare('SELECT nextBillingDate FROM subscriptions ORDER BY id')
      .all()
      .map((row) => row.nextBillingDate),
    ['2027-01-15', '2026-12-15'],
  )
})

test('a scheduler restart between midnight rollover and check time retains the due event once', async (t) => {
  const { start, create, attempts, history } = workspace(t)
  create()
  await start().tick(new Date('2026-12-14T17:01:00Z'))
  assert.equal(attempts.length, 0)
  await start().tick(new Date('2026-12-15T02:00:00Z'))
  await start().tick(new Date('2026-12-15T03:00:00Z'))
  assert.equal(attempts.length, 1)
  assert.equal(history()[0].type, 'reminder')
  assert.match(attempts[0].message, /2026-12-15/)
})

test('clearing history cannot reissue a delivered reminder, including after scheduler restart', async (t) => {
  const { db, start, create, attempts, history } = workspace(t)
  create('manual', clock(read(db, 'settings').timezone).today)
  const request = await api(t, db, start())
  assert.deepEqual(await request(), { sent: 1, failed: 0, skipped: 0, ids: [1] })
  await request('notifications', 'DELETE')
  const afterRestart = await api(t, db, start())
  assert.deepEqual(await afterRestart(), { sent: 0, failed: 0, skipped: 1, ids: [] })
  assert.equal(attempts.length, 1)
  assert.equal(history().length, 0)
})

test('daily repeats send once on each eligible local date, even after history is cleared', async (t) => {
  const { db, start, create, attempts } = workspace(t, { daysBefore: 1, repeat: true })
  create()
  await start().tick(new Date('2026-12-14T02:01:00Z'))
  db.exec('DELETE FROM notifications')
  await start().tick(new Date('2026-12-15T02:01:00Z'))
  assert.equal(attempts.length, 2)
})

test('existing delivery keys and linked attempts survive the upgrade', async (t) => {
  const { db, start, create, history, attempts } = workspace(t)
  const today = clock(read(db, 'settings').timezone).today
  const sub = create('manual', today)
  for (const status of ['failed', 'sent']) {
    insert(db, 'notifications', {
      status,
      createdAt: new Date().toISOString(),
      channel: 'email',
      recipient: 'example@example.invalid',
      message: 'Existing reminder',
      type: 'reminder',
      dedupKey: ['reminder', sub.id, today, '', 'email'].join(':'),
    })
  }
  const request = await api(t, db, start())
  assert.equal(history()[0].retriedBy, 2)
  assert.equal(history()[1].retryOf, 1)
  await request('notifications', 'DELETE')
  assert.equal((await request()).skipped, 1)
  assert.equal(attempts.length, 0)
})

test('concurrent checks count a pending delivery as skipped', async (t) => {
  const { db, start, create, attempts } = workspace(t)
  create('manual', clock(read(db, 'settings').timezone).today)
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const request = await api(
    t,
    db,
    start(async () => {
      started.resolve()
      await release.promise
    }),
  )
  const pending = request()
  await started.promise
  try {
    assert.equal((await request()).skipped, 1)
    await request('notifications', 'DELETE', 409)
    assert.equal(attempts.length, 1)
  } finally {
    release.resolve()
  }
  assert.equal((await pending).sent, 1)
})

test('failed requests return counts and link every retry, allowing only the latest failure to be retried', async (t) => {
  const { db, start, create, attempts, history } = workspace(t)
  create('manual', clock(read(db, 'settings').timezone).today)
  const request = await api(
    t,
    db,
    start(() => {
      if (attempts.length <= 2) throw new Error('offline')
    }),
  )
  assert.deepEqual(await request(), { sent: 0, failed: 1, skipped: 0, ids: [1] })
  await request('notifications/1/retry', 'POST', 502)
  await request('notifications/1/retry', 'POST', 409)
  await request('notifications/2/retry')
  await request('notifications/2/retry', 'POST', 409)
  assert.deepEqual(
    history().map((row) => [row.status, row.retryOf, row.retriedBy]),
    [
      ['failed', null, 2],
      ['failed', 1, 3],
      ['sent', 2, null],
    ],
  )
  assert.equal(attempts.length, 3)
  assert.equal((await request()).skipped, 1)
})

test('an independent test delivery also locks retries and keeps its audit history', async (t) => {
  const { db, start, attempts, history } = workspace(t)
  const request = await api(
    t,
    db,
    start(() => {
      if (attempts.length === 1) throw new Error('offline')
    }),
  )
  await request('test', 'POST', 502)
  await request('notifications/1/retry')
  await request('notifications/1/retry', 'POST', 409)
  assert.equal(history()[0].retriedBy, 2)
  assert.equal(history()[1].retryOf, 1)
  assert.equal(attempts.length, 2)
})
