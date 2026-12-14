import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from './app.js'
import { configured, deliver } from './notifications.js'

const env = {
  DATABASE_PATH: ':memory:',
  WEBHOOK_URL: 'https://example.invalid/webhook',
  DISCORD_WEBHOOK_URL: 'https://example.invalid/discord',
  NTFY_URL: 'https://example.invalid/private-topic',
  NTFY_TOKEN: 'test-ntfy',
  GOTIFY_URL: 'https://example.invalid/gotify/',
  GOTIFY_TOKEN: 'test-gotify',
}
const serverChannels = ['webhook', 'discord', 'ntfy', 'gotify']

test('server channel adapters encode localized notifications without contacting services', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url: String(url), ...options })
    return new Response(null, { status: 204 })
  })
  const message = 'Thông báo thử · @everyone'
  for (const channel of serverChannels) await deliver(env, channel, '', message)
  for (const request of calls) {
    assert.equal(request.method, 'POST')
    assert.equal(request.redirect, 'error')
    assert.ok(request.signal)
  }
  const [webhook, discord, ntfy, gotify] = calls
  assert.deepEqual(JSON.parse(webhook.body), { message })
  assert.equal(webhook.url, env.WEBHOOK_URL)
  assert.equal(discord.url, env.DISCORD_WEBHOOK_URL + '?wait=true')
  assert.deepEqual(JSON.parse(discord.body), { content: message, allowed_mentions: { parse: [] } })
  assert.equal(ntfy.body, message)
  assert.equal(ntfy.url, env.NTFY_URL)
  assert.equal(ntfy.headers.Authorization, 'Bearer ' + env.NTFY_TOKEN)
  assert.equal(gotify.url, env.GOTIFY_URL + 'message')
  assert.equal(gotify.headers['X-Gotify-Key'], env.GOTIFY_TOKEN)
  assert.deepEqual(JSON.parse(gotify.body), { title: 'dsub', message })
  assert.equal(configured({ ...env, GOTIFY_TOKEN: '' }).gotify, false)
  assert.equal(configured({ ...env, NTFY_URL: 'https://example.invalid' }).ntfy, false)
  assert.equal(configured({ ...env, WEBHOOK_URL: 'invalid' }).webhook, false)
})

test('server channels are opt-in, retry failed sends, and keep provider credentials out of state', async (t) => {
  const calls = []
  const instance = createApp(env, {
    async send(_env, channel, recipient, message) {
      calls.push({ channel, recipient, message })
      if (calls.length === 1) throw new Error(env.WEBHOOK_URL)
    },
  })
  const server = instance.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((done) => server.close(done))
    instance.close()
  })
  let cookie = ''
  async function api(path, body, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: body === undefined ? 'GET' : path === 'settings' ? 'PUT' : 'POST',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
    const data = await response.json()
    assert.equal(response.status, expected, JSON.stringify(data).slice(0, 130))
    return data
  }
  await api('test', { channel: 'webhook' }, 403)
  await api('setup', { username: 'channels', password: 'local-test' })
  const initial = await api('state')
  for (const channel of serverChannels) {
    assert.equal(initial.configured[channel], true)
    assert.equal(initial.settings[channel + 'Enabled'], false)
  }
  await api('test', { channel: 'webhook' }, 502)
  const first = (await api('state')).notifications[0]
  await api('notifications/' + first.id + '/retry', {})
  await api('settings', {
    ...Object.fromEntries(serverChannels.map((key) => [key + 'Enabled', true])),
    notificationLanguage: 'vi',
    timezone: 'UTC',
  })
  const due = new Date().toISOString().slice(0, 10)
  await api(
    'subscriptions',
    {
      name: 'Reminder',
      amount: 2,
      currency: 'USD',
      categoryId: 1,
      paymentMethodId: 1,
      status: 'active',
      billingCycle: 'monthly',
      renewalType: 'manual',
      startDate: due,
      nextBillingDate: due,
    },
    201,
  )
  assert.equal((await api('notifications/check', {})).sent, 4)
  assert.equal((await api('notifications/check', {})).skipped, 4)
  assert.deepEqual(
    calls.slice(2).map((c) => c.channel),
    serverChannels,
  )
  assert.ok(calls[2].message.includes('Hôm nay'))
  const history = await api('state')
  assert.equal(history.notifications.length, 6)
  assert.doesNotMatch(JSON.stringify(history), /example\.invalid|test-gotify|test-ntfy/)
})
