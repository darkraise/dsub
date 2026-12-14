import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from './app.js'

const owner = { username: 'owner', password: 'owner-password' }

async function start(t, env = {}, services = {}) {
  const instance = createApp(
    { DATABASE_PATH: ':memory:', ...env },
    { send: async () => {}, rates: async () => ({}), ...services },
  )
  const server = instance.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let closed
  const stop = () =>
    (closed ??= new Promise((done) => {
      server.close(done)
      server.closeAllConnections()
    }).then(instance.close))
  t.after(stop)
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  const client = () => {
    let cookie = ''
    return async function api(path, method = 'GET', body, expected = 200, headers = {}) {
      const response = await fetch(base + path, {
        method,
        headers: { cookie, 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const setCookie = response.headers.get('set-cookie')
      if (setCookie) cookie = setCookie.split(';')[0]
      const result = await response.json()
      assert.equal(response.status, expected, `${method} ${path} ${result.error || ''}`)
      return Object.assign(result, { setCookie })
    }
  }
  return { client, stop }
}

test('saved connection secrets are write-only, encrypted at rest and used for delivery', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsub-integrations-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'dsub.sqlite')
  const sent = []
  const { client, stop } = await start(
    t,
    { DATABASE_PATH: path },
    { send: async (config, channel) => sent.push([channel, config.WEBHOOK_URL]) },
  )
  const api = client()
  await api('integrations', 'GET', undefined, 403)
  await api('setup', 'POST', owner)
  const hook = 'https://hooks.example.invalid/private-token-123'
  const view = await api('integrations', 'PUT', {
    WEBHOOK_URL: hook,
    GOTIFY_URL: 'https://gotify.example.invalid/',
  })
  assert.deepEqual(view.fields.WEBHOOK_URL, { saved: true, unreadable: false })
  assert.equal(view.fields.GOTIFY_URL.value, 'https://gotify.example.invalid/')
  assert.equal(JSON.stringify(await api('integrations')).includes('private-token-123'), false)
  assert.equal(JSON.stringify(await api('state')).includes('private-token-123'), false)
  assert.equal((await api('state')).configured.webhook, true)

  await api('settings', 'PUT', { webhookEnabled: true })
  await api('test', 'POST', { channel: 'webhook' })
  assert.deepEqual(sent, [['webhook', hook]])

  await api('integrations', 'PUT', { WEBHOOK_URL: 'ftp://example.invalid' }, 400)
  await api('integrations', 'PUT', { UNKNOWN_SETTING: 'x' }, 400)
  await api('integrations', 'PUT', { WEBHOOK_URL: null })
  assert.equal((await api('state')).configured.webhook, false)
  await api('integrations', 'PUT', { WEBHOOK_URL: hook })
  await stop()

  // Only ciphertext reaches the database file; the generated key lives beside it.
  const db = new DatabaseSync(path, { readOnly: true })
  const rows = db.prepare('SELECT value FROM credentials').all()
  db.close()
  assert.equal(rows.length, 2)
  assert.ok(rows.every(({ value }) => value.startsWith('v1:') && !value.includes('example.invalid')))
  assert.ok(existsSync(join(dir, 'secret.key')))
  assert.equal(readFileSync(path).includes('private-token-123'), false)
})

test('environment values are imported once, and a changed key leaves saved values unreadable', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsub-integrations-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = { DATABASE_PATH: join(dir, 'dsub.sqlite'), DSUB_SECRET_KEY: 'first-key-for-tests' }
  let server = await start(t, { ...env, TELEGRAM_BOT_TOKEN: '123:imported-token-value-aaaaaaaa' })
  let api = server.client()
  await api('setup', 'POST', owner)
  assert.equal((await api('integrations')).fields.TELEGRAM_BOT_TOKEN.saved, true)
  await api('integrations', 'PUT', { TELEGRAM_BOT_TOKEN: '' })
  await server.stop()

  // Cleared in Settings, so the variable that is still set is not imported again.
  server = await start(t, { ...env, TELEGRAM_BOT_TOKEN: '123:imported-token-value-aaaaaaaa' })
  api = server.client()
  await api('login', 'POST', owner)
  assert.equal((await api('integrations')).fields.TELEGRAM_BOT_TOKEN.saved, false)
  await api('integrations', 'PUT', { TIANAPI_KEY: 'tian-key' })
  await server.stop()

  server = await start(t, { ...env, DSUB_SECRET_KEY: 'another-key-for-tests' })
  api = server.client()
  await api('login', 'POST', owner)
  assert.deepEqual((await api('integrations')).fields.TIANAPI_KEY, { saved: false, unreadable: true })
  await server.stop()
})

test('members and the demo cannot read or change connections', async (t) => {
  const { client } = await start(t)
  const demo = client()
  await demo('integrations', 'GET', undefined, 403)
  const api = client()
  await api('setup', 'POST', owner)
  await api('sharing/members', 'POST', { username: 'member', password: 'member-password' }, 201)
  const member = client()
  await member('login', 'POST', { username: 'member', password: 'member-password' })
  await member('integrations', 'GET', undefined, 403)
  await member('integrations', 'PUT', { WEBHOOK_URL: 'https://example.invalid/x' }, 403)
  await member('settings', 'PUT', { uploadChunkMiB: 2 }, 403)
})

test('session cookies are Secure when the request arrived over HTTPS', async (t) => {
  const plain = await start(t)
  const local = plain.client()
  assert.doesNotMatch((await local('setup', 'POST', owner)).setCookie, /Secure/)
  const proxied = await start(t, { TRUST_PROXY: 'loopback' })
  const remote = proxied.client()
  const https = { 'X-Forwarded-Proto': 'https' }
  assert.match((await remote('setup', 'POST', owner, 200, https)).setCookie, /; Secure/)
})
