import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { calendar, plan } from './calendar.js'
import { createApp } from './app.js'
import { openDatabase, insert, read, write } from './database.js'

const subscription = {
  name: 'Streaming',
  plan: 'Premium',
  amount: 10,
  currency: 'USD',
  categoryId: 1,
  paymentMethodId: 1,
  status: 'active',
  renewalType: 'auto',
  billingCycle: 'monthly',
  startDate: '2027-01-31',
  nextBillingDate: '2027-01-31',
  notes: 'Private note',
  website: '',
}

function fixture(t) {
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  write(db, 'settings', { ...read(db, 'settings'), timezone: 'UTC' })
  return db
}

test('Planner preserves month-end billing and includes deadlines for next month without charging twice', (t) => {
  const db = fixture(t)
  insert(db, 'subscriptions', { ...subscription, cancelNoticeDays: 3 })
  insert(db, 'subscriptions', { ...subscription, nextBillingDate: '2027-02-02', cancelNoticeDays: 4 })
  insert(db, 'subscriptions', { ...subscription, paused: 1 })
  insert(db, 'subscriptions', { ...subscription, status: 'cancelled' })
  const now = new Date('2027-01-14T00:00:00Z')
  const result = plan(db, undefined, now)
  assert.equal(result.monthly.projected, 10)
  assert.equal(result.annual.projected, 230)
  assert.equal(result.months.length, 12)
  assert.deepEqual(
    result.events.map((e) => [e.kind, e.day]),
    [
      ['deadline', '2027-01-28'],
      ['deadline', '2027-01-29'],
      ['renewal', '2027-01-31'],
    ],
  )
  assert.ok(plan(db, '2027-02', now).events.some((e) => e.day === '2027-02-28'))
  assert.ok(plan(db, '2027-03', now).events.some((e) => e.day === '2027-03-31'))
  assert.throws(() => plan(db, '2031-09', now))
})

test('Planner prices custom intervals in the display currency with early payments and budget conversion', (t) => {
  const db = fixture(t)
  const { id } = insert(db, 'subscriptions', {
    ...subscription,
    intervalUnit: 'day',
    intervalCount: 10,
    splitCount: 2,
  })
  insert(db, 'payments', {
    subscriptionId: id,
    paymentDate: '2027-01-25',
    periodStart: '2027-01-31',
    periodEnd: '2027-02-09',
    status: 'succeeded',
    amount: 8,
    currency: 'USD',
    notes: '',
  })
  write(db, 'plannerBudget', { monthly: 30, annual: 300, currency: 'USD' })
  const settings = read(db, 'settings')
  write(db, 'settings', { ...settings, currency: 'EUR', rates: { ...settings.rates, EUR: 0.5 } })
  const now = new Date('2027-01-26T00:00:00Z')
  const result = plan(db, undefined, now)
  assert.equal(result.monthly.recorded, 4)
  assert.equal(result.monthly.projected, 0)
  assert.deepEqual(result.budget, { monthly: 15, annual: 150 })
  assert.equal(result.months[1].projected, 10)
  assert.equal(plan(db, '2027-02', now).share, 5)
  assert.equal(plan(db, '2027-12', now).months[0].recorded, 4)
})

test('potential savings include only uncovered upcoming charges of currently cancelled plans', (t) => {
  const db = fixture(t)
  const { id } = insert(db, 'subscriptions', {
    ...subscription,
    status: 'cancelled',
    cancelledAt: '2026-12-15',
  })
  insert(db, 'subscriptions', {
    ...subscription,
    status: 'cancelled',
    billingCycle: 'yearly',
    nextBillingDate: '2028-02-03',
  })
  insert(db, 'subscriptions', { ...subscription, paused: 1 })
  insert(db, 'payments', {
    subscriptionId: id,
    paymentDate: '2027-01-01',
    periodStart: '2027-01-31',
    periodEnd: '2027-02-27',
    amount: 10,
    currency: 'USD',
    status: 'succeeded',
    notes: '',
  })
  const now = new Date('2027-01-15T06:00:00Z')
  const info = plan(db, undefined, now)
  assert.equal(info.annual.projected, 0)
  assert.deepEqual(info.savings, [{ subscriptionId: id, amount: 110, count: 11 }])
  assert.doesNotMatch(calendar(db, now), /BEGIN:VEVENT/)
  db.prepare("UPDATE subscriptions SET status='active', cancelledAt=NULL WHERE id=?").run(id)
  assert.deepEqual(plan(db, undefined, now).savings, [])
})

test('iCal emits stable all-day UIDs and escaped, folded Unicode without disclosing private notes', (t) => {
  const db = fixture(t)
  insert(db, 'subscriptions', {
    ...subscription,
    name: '想'.repeat(40) + ',;\r\nX-UNSAFE:foo',
    cancelNoticeDays: 1,
  })
  const now = new Date('2027-01-12T00:00:00Z')
  write(db, 'settings', { ...read(db, 'settings'), language: 'vi' })
  const text = calendar(db, now)
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n'))
  assert.ok(text.endsWith('END:VCALENDAR\r\n'))
  assert.match(text, /SUMMARY:Hạn hủy/)
  assert.match(text, /UID:renewal-1-2027-01-31@dsub.local/)
  assert.match(text, /DTSTART;VALUE=DATE:20270130/)
  assert.doesNotMatch(text, /Private note|Premium|\nX-UNSAFE/)
  assert.ok(text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75))
  assert.ok(text.replaceAll('\r\n ', '').includes('想'.repeat(40) + '\\,\\;\\nX-UNSAFE'))
})

test('planner routes isolate demos, persist budgets, rotate and revoke private calendar links', async (t) => {
  const { app, close } = createApp({ DATABASE_PATH: ':memory:' })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    close()
  })
  const root = 'http://127.0.0.1:' + server.address().port
  let cookie = ''
  async function api(path, method = 'GET', data) {
    const res = await fetch(root + '/api/' + path, {
      method,
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie
    return res
  }
  assert.equal((await api('calendar/feed', 'POST')).status, 403)
  assert.match((await api('calendar.ics')).headers.get('content-type'), /text\/calendar/)
  assert.ok((await api('setup', 'POST', { username: 'owner', password: 'example-password' })).ok)
  const limits = { monthly: 100, annual: 1200 }
  assert.equal((await api('planner', 'PUT', { ...limits, monthly: -5, currency: 'USD' })).status, 400)
  assert.ok((await api('planner', 'PUT', { ...limits, currency: 'USD' })).ok)
  assert.deepEqual((await (await api('planner')).json()).budget, limits)
  const first = await (await api('calendar/feed', 'POST')).json()
  assert.ok((await fetch(root + first.path)).ok)
  const next = await (await api('calendar/feed', 'POST')).json()
  assert.equal((await fetch(root + first.path)).status, 404)
  assert.equal((await fetch(root + '/api/calendar.ics')).status, 401)
  assert.ok((await fetch(root + next.path)).ok)
  assert.ok((await api('calendar/feed', 'DELETE')).ok)
  assert.equal((await fetch(root + next.path)).status, 404)
  const member = { username: 'member', password: 'example-password' }
  assert.ok((await api('sharing/members', 'POST', member)).ok)
  await api('logout', 'POST')
  assert.ok((await api('login', 'POST', member)).ok)
  assert.ok((await api('calendar.ics')).ok)
  assert.equal((await api('calendar/feed', 'POST')).status, 403)
  assert.equal((await api('calendar/feed', 'DELETE')).status, 403)
})
