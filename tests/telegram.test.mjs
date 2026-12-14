import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { telegramRoutes } from '../server/telegram.js'

async function fixture(t, upstream, { signedIn = true, configured = true } = {}) {
  const app = express()
  app.use(express.json(), (req, _res, next) => {
    req.session = { username: signedIn ? 'owner' : null }
    next()
  })
  telegramRoutes(app, { TELEGRAM_BOT_TOKEN: configured ? 'mock-token' : '' }, upstream)
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }))
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return (path, chatId) =>
    fetch(origin + '/api/telegram/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId }),
    })
}

test('Telegram lookups need an owner, a configured bot and a valid chat ID', async (t) => {
  let requests = 0
  const provider = () => requests++
  const demo = await fixture(t, provider, { signedIn: false })
  assert.equal((await demo('bot')).status, 403)
  assert.equal((await demo('validate', '-123')).status, 403)
  const unconfigured = await fixture(t, provider, { configured: false })
  assert.equal((await unconfigured('bot')).status, 409)
  const owner = await fixture(t, provider)
  assert.equal((await owner('validate', 'abc/123')).status, 400)
  assert.equal(requests, 0)
})

test('Telegram lookups use only getMe and getChat and return display fields', async (t) => {
  const requests = []
  const post = await fixture(t, async (url, options) => {
    const method = url.split('/').at(-1)
    requests.push([method, JSON.parse(options.body)])
    const result =
      method === 'getMe'
        ? { id: 1, first_name: 'Assistant', username: 'sample_bot', is_bot: true }
        : { id: -123, title: 'My team', description: 'internal' }
    return Response.json({ ok: true, result })
  })
  assert.deepEqual(await (await post('bot')).json(), { name: 'Assistant', username: 'sample_bot' })
  assert.deepEqual(await (await post('validate', ' -123 ')).json(), { name: 'My team' })
  assert.deepEqual(await (await post('validate', '@team')).json(), { name: 'My team' })
  assert.deepEqual(requests, [
    ['getMe', {}],
    ['getChat', { chat_id: '-123' }],
    ['getChat', { chat_id: '@team' }],
  ])
})

test('Invalid chats and provider failures return actionable, sanitized errors', async (t) => {
  const post = await fixture(t, async (url) => {
    if (url.endsWith('/getMe')) throw new Error(url)
    return Response.json({ ok: false, description: url }, { status: 400 })
  })
  const invalid = await post('validate', '@team')
  assert.equal(invalid.status, 422)
  assert.doesNotMatch(await invalid.text(), /mock-token/)
  const offline = await post('bot')
  assert.equal(offline.status, 502)
  assert.doesNotMatch(await offline.text(), /mock-token/)
})
