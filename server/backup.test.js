import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from './app.js'

test('owner snapshots exclude credentials and require a successful, current preview to restore', async (t) => {
  const instance = createApp({ DATABASE_PATH: ':memory:' }, { send: async () => {}, rates: async () => ({}) })
  const server = instance.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((done) => server.close(done))
    instance.close()
  })
  const origin = 'http://127.0.0.1:' + server.address().port + '/api/'
  let cookie = ''
  async function call(path, method, body, headers = {}) {
    const binary = Buffer.isBuffer(body)
    const response = await fetch(origin + path, {
      method,
      headers: {
        cookie,
        'Content-Type': binary ? 'application/octet-stream' : 'application/json',
        ...headers,
      },
      body: binary ? body : JSON.stringify(body),
    })
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
    const result = response.headers.get('content-type').includes('sqlite')
      ? Buffer.from(await response.arrayBuffer())
      : await response.json()
    return { status: response.status, result }
  }
  // A file is sent as a chunked upload, then the restore routes receive its ID.
  async function api(path, body, expected = 200, headers = {}) {
    if (Buffer.isBuffer(body)) {
      const created = await call('uploads', 'POST', { kind: 'restore', size: body.length })
      if (created.status !== 201) {
        assert.equal(created.status, expected, 'uploads ' + (created.result.error || ''))
        return created.result
      }
      const { id, chunkSize } = created.result
      for (let offset = 0; offset < body.length; offset += chunkSize) {
        const sent = await call(
          'uploads/' + id + '?offset=' + offset,
          'PUT',
          body.subarray(offset, offset + chunkSize),
        )
        assert.equal(sent.status, 200, 'chunk ' + (sent.result.error || ''))
      }
      body = { upload: id }
    }
    const { status, result } = await call(path, body === undefined ? 'GET' : 'POST', body, headers)
    assert.equal(status, expected, path + ' ' + (result.error || ''))
    return result
  }
  await api('backup', undefined, 403)
  await api('restore/preview', Buffer.from('sample'), 403)
  const username = 'distinctive-test-owner'
  await api('setup', { username, password: 'local-test' })
  await api('calendar/feed', {})
  await api(
    'subscriptions',
    {
      name: 'Test plan',
      plan: '',
      categoryId: 1,
      paymentMethodId: 1,
      startDate: '2026-01-11',
      nextBillingDate: '2026-02-11',
      renewalType: 'manual',
      billingCycle: 'monthly',
      currency: 'USD',
      amount: 10,
      status: 'active',
      website: '',
      notes: '',
    },
    201,
  )
  const original = await api('state')
  const bytes = await api('backup')
  assert.equal(bytes.subarray(0, 15).toString(), 'SQLite format 3')
  assert.equal(bytes.includes(username), false)
  assert.equal(bytes.includes('CREATE TABLE sessions'), false)
  assert.equal(bytes.includes('calendarFeed'), false)
  await api('reset', {})
  await api('calendar/feed', {})
  const empty = await api('state')
  assert.equal(empty.subscriptions.length, 0)
  await api('restore/preview', Buffer.from('invalid file'), 400)
  await api('restore/preview', bytes.subarray(0, 600), 400)
  const dir = mkdtempSync(join(tmpdir(), 'dsub-backup-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'invalid.sqlite')
  for (const mutation of [
    'UPDATE subscriptions SET intervalCount=0',
    'UPDATE subscriptions SET splitCount=-2',
    'UPDATE subscriptions SET paused=4',
    "UPDATE subscriptions SET intervalUnit='week'",
    "UPDATE payments SET verification='other'",
    "INSERT INTO metadata VALUES ('calendarFeed','true')",
    "INSERT INTO metadata VALUES ('plannerBudget','{}')",
    "INSERT INTO metadata VALUES ('rateHistory','[]')",
    'CREATE TABLE unrelated (id INTEGER)',
  ]) {
    writeFileSync(path, bytes)
    const db = new DatabaseSync(path)
    try {
      db.exec(mutation)
    } finally {
      db.close()
    }
    await api('restore/preview', readFileSync(path), 400)
  }
  await api('restore', bytes, 400)
  const preview = await api('restore/preview', bytes)
  assert.equal(preview.counts.subscriptions, 1)
  assert.deepEqual(await api('state'), empty)
  assert.equal((await api('planner')).feed, true)
  const headers = { 'X-Dsub-Confirm': 'RESTORE', 'X-Dsub-Preview': preview.preview }
  await api('restore', Buffer.from('replacement'), 409, headers)
  await api('categories', { label: 'New category' }, 201)
  await api('restore', bytes, 409, headers)
  assert.equal((await api('state')).categories.at(-1).label, 'New category')
  headers['X-Dsub-Preview'] = (await api('restore/preview', bytes)).preview
  await api('restore', bytes, 200, headers)
  assert.deepEqual(await api('state'), original)
  assert.equal((await api('planner')).feed, false)
  assert.equal((await api('session')).username, username)
  await api('restore', bytes, 409, headers)
  await api('logout', {})
  await api('backup', undefined, 401)
})
