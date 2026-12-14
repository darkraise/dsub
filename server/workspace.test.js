import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from './app.js'
import { clock } from './util.js'

async function demo(t) {
  const { app, close } = createApp({ DATABASE_PATH: ':memory:' })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    close()
  })
  const origin = 'http://127.0.0.1:' + server.address().port + '/api'
  const api = async (path, method = 'GET', body, expected = 200) => {
    const response = await fetch(origin + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await response.json()
    assert.equal(response.status, expected, data.error)
    return data
  }
  return { api, origin }
}

test('overview returns daily-cutoff totals, only five recent records, and revalidates cheaply', async (t) => {
  const { api, origin } = await demo(t)
  const response = await fetch(origin + '/state?view=overview', { headers: { 'Accept-Encoding': 'gzip' } })
  assert.equal(response.headers.get('content-encoding'), 'gzip')
  const overview = await response.json()
  assert.equal(overview.payments, undefined)
  assert.equal(overview.recent.length, 5)
  const { payments } = await api('/state')
  const today = clock(overview.settings.timezone).today
  const month = today.slice(0, 7)
  const total = overview.totals.filter((x) => x.month === month).reduce((n, x) => n + x.amount, 0)
  const expected = payments
    .filter((p) => p.status === 'succeeded' && p.paymentDate.startsWith(month) && p.paymentDate <= today)
    .reduce((n, p) => n + p.amount, 0)
  assert(Math.abs(total - expected) < 1e-6)
  const poll = '/state?view=overview&token=' + overview.token
  assert.deepEqual(await api(poll), { unchanged: true })
  await api('/settings', 'PUT', { theme: 'dark' })
  const themed = await api(poll)
  assert.equal(themed.settings.theme, 'dark')
  assert.equal(themed.ledgerVersion, overview.ledgerVersion)
  assert.notEqual(themed.token, overview.token)
  const first = payments[0]
  const history = await api(
    '/ledger?version=' + themed.ledgerVersion + '&subscriptionId=' + first.subscriptionId,
  )
  assert.deepEqual(
    history.payments,
    payments.filter((p) => p.subscriptionId === first.subscriptionId),
  )
  await api('/payments/' + first.id, 'PUT', { revision: first.revision, notes: 'Changed' })
  const conflict = await api('/ledger?version=' + themed.ledgerVersion, 'GET', undefined, 409)
  assert.equal(conflict.code, 'LEDGER_CHANGED')
})

test('a date and id cursor preserves every payment even on a shared date boundary', async (t) => {
  const { api } = await demo(t)
  const plan = (await api('/state')).subscriptions[0]
  await api('/import', 'POST', {
    subscriptions: Array.from({ length: 62 }, (_, id) => ({
      ...plan,
      name: 'Import ' + id,
      startDate: '2020-01-01',
      nextBillingDate: '2023-01-01',
    })),
  })
  const { ledgerVersion } = await api('/state?view=overview')
  const path = '/ledger?version=' + ledgerVersion
  const first = await api(path)
  assert(first.more)
  const last = first.payments.at(-1)
  const second = await api(path + '&before=' + last.paymentDate + '&id=' + last.id)
  assert.equal(second.more, false)
  const all = (await api('/state')).payments
  assert.deepEqual(
    first.payments.concat(second.payments).map((p) => p.id),
    all.map((p) => p.id),
  )
})
