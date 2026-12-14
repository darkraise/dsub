import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from './app.js'

const MiB = 1024 * 1024

async function start(t) {
  const instance = createApp({ DATABASE_PATH: ':memory:' }, { send: async () => {}, rates: async () => ({}) })
  const server = instance.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
    await instance.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  return () => {
    let cookie = ''
    return async function api(path, method = 'GET', body, expected = 200) {
      const binary = Buffer.isBuffer(body)
      const response = await fetch(base + path, {
        method,
        headers: { cookie, 'Content-Type': binary ? 'application/octet-stream' : 'application/json' },
        body: binary ? body : body === undefined ? undefined : JSON.stringify(body),
      })
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
      const result = await response.json()
      assert.equal(response.status, expected, `${method} ${path} ${result.error || ''}`)
      return result
    }
  }
}

function importBody(count) {
  const subscriptions = Array.from({ length: count }, (_, i) => ({
    name: 'Service ' + i,
    plan: '',
    amount: 5,
    currency: 'USD',
    categoryId: 1,
    paymentMethodId: 1,
    status: 'active',
    billingCycle: 'monthly',
    renewalType: 'manual',
    startDate: '2026-12-01',
    nextBillingDate: '2027-01-01',
    website: '',
    notes: 'x'.repeat(1500),
  }))
  return Buffer.from(JSON.stringify({ subscriptions }))
}

test('an import larger than one chunk arrives in pieces and is consumed once', async (t) => {
  const api = (await start(t))()
  await api('setup', 'POST', { username: 'owner', password: 'owner-password' })
  await api('settings', 'PUT', { uploadChunkMiB: 0 }, 400)
  await api('settings', 'PUT', { uploadChunkMiB: 96 }, 400)
  await api('settings', 'PUT', { uploadChunkMiB: 1 })
  const body = importBody(1000)
  assert.ok(body.length > 1.2 * MiB)

  const { id, chunkSize } = await api('uploads', 'POST', { kind: 'import', size: body.length }, 201)
  assert.equal(chunkSize, MiB)
  // A chunk over the configured size is refused, as a proxy limit would.
  const tooLarge = await api(`uploads/${id}?offset=0`, 'PUT', body.subarray(0, MiB + 1), 413)
  assert.equal(tooLarge.code, 'CHUNK_TOO_LARGE')
  await api('import', 'POST', { upload: id }, 409)
  assert.deepEqual(await api(`uploads/${id}?offset=0`, 'PUT', body.subarray(0, MiB)), { received: MiB })
  // A retried chunk is told where to resume.
  const retry = await api(`uploads/${id}?offset=0`, 'PUT', body.subarray(0, MiB), 409)
  assert.equal(retry.received, MiB)
  await api(`uploads/${id}?offset=${MiB}`, 'PUT', body.subarray(MiB))
  assert.deepEqual(await api('import', 'POST', { upload: id }), { count: 1000 })
  assert.equal((await api('state')).subscriptions.length, 1000)
  assert.equal((await api('import', 'POST', { upload: id }, 410)).code, 'UPLOAD_EXPIRED')
})

test('uploads are limited by type and size and stay with the session that made them', async (t) => {
  const connect = await start(t)
  const api = connect()
  await api('setup', 'POST', { username: 'owner', password: 'owner-password' })
  await api('uploads', 'POST', { kind: 'other', size: 10 }, 400)
  await api('uploads', 'POST', { kind: 'import', size: 5 * MiB + 1 }, 413)
  await api('uploads', 'POST', { kind: 'restore', size: 128 * MiB + 1 }, 413)
  const { id } = await api('uploads', 'POST', { kind: 'import', size: 2 }, 201)
  await api(`uploads/${id}?offset=0`, 'PUT', Buffer.from('{}'))
  await api(`uploads/${id}?offset=2`, 'PUT', Buffer.from('{}'), 400)

  // Another session of the same owner cannot use or extend it.
  const stranger = connect()
  await stranger('login', 'POST', { username: 'owner', password: 'owner-password' })
  await stranger(`uploads/${id}?offset=0`, 'PUT', Buffer.from('{}'), 410)
  await stranger('import', 'POST', { upload: id }, 410)
  await api('restore/preview', 'POST', { upload: id }, 410)

  await api('sharing/members', 'POST', { username: 'member', password: 'member-password' }, 201)
  const member = connect()
  await member('login', 'POST', { username: 'member', password: 'member-password' })
  await member('uploads', 'POST', { kind: 'restore', size: 10 }, 403)
  const own = await member('uploads', 'POST', { kind: 'import', size: 2 }, 201)
  await member(`uploads/${own.id}?offset=0`, 'PUT', Buffer.from('{}'))
  await member('import', 'POST', { upload: own.id }, 400)
  await member(`uploads/${own.id}`, 'DELETE')
})
