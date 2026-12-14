import { chromium } from 'playwright'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createApp } from '../server/app.js'

const w = createApp({ DATABASE_PATH: ':memory:' })
const server = w.app.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL,
    ignoreDefaultArgs: ['--hide-scrollbars'],
  })
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const creds = { username: 'Lee', password: 'example-password' }
  assert((await page.request.post(url + '/api/setup', { data: { ...creds, username: 'TestOwner' } })).ok())
  await page.goto(url + '/#settings')
  await page.getByRole('tab', { name: 'Sharing' }).click()
  await page.locator('input[name=username]:visible').fill(creds.username)
  await page.locator('input[name=password]:visible').fill(creds.password)
  await button('Add member').click()
  await page.getByText('Lee', { exact: true }).waitFor()
  const house = await browser.newContext()
  const login = await house.request.post(url + '/api/login', { data: creds })
  assert((await login.json()).member)
  assert.equal((await house.request.get(url + '/api/sharing')).status(), 403)
  assert.equal((await house.request.get(url + '/api/state')).status(), 200)
  await page.locator('input[name=label]:visible').fill('Calendar helper')
  await button('Create API key').click()
  const token = await page.getByLabel('API key', { exact: true }).inputValue()
  const client = await browser.newContext({ extraHTTPHeaders: { Authorization: 'Bearer ' + token } })
  const list = () => client.request.get(url + '/api/v1/subscriptions')
  assert.deepEqual(await (await list()).json(), { items: [], next: null })
  assert.equal((await client.request.get(url + '/api/state')).status(), 401)
  assert.equal((await client.request.get(url + '/api/v1/owner')).status(), 404)
  assert.equal((await client.request.post(url + '/api/subscriptions', { data: {} })).status(), 401)
  await button('Done').click()
  assert(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('[role=tablist]')].every((e) => e.scrollWidth <= e.clientWidth),
    ),
  )
  for (const label of ['Lee', 'Calendar helper']) {
    await button('Revoke access').click()
    await button('Confirm removal').click()
    await page.getByText(label, { exact: true }).waitFor({ state: 'hidden' })
  }
  assert.equal((await house.request.get(url + '/api/state')).status(), 401)
  assert.equal((await list()).status(), 401)
  assert.deepEqual(errors, [])
  console.log('Sharing checks passed')
} finally {
  await browser?.close()
  server.close()
  w.close()
}
