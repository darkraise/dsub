// Run after npm run build. Optional PLANNER_SNAPSHOT prefix writes local screenshots.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createApp } from '../server/app.js'
const { app, close } = createApp({ DATABASE_PATH: ':memory:' })
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  const page = await browser.newPage({ viewport: { width: 1420, height: 960 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(5000)
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const inspect = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    if (process.env.PLANNER_SNAPSHOT)
      await page.screenshot({
        path: process.env.PLANNER_SNAPSHOT + name + '.png',
        fullPage: true,
        animations: 'disabled',
      })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Viewport overflow in ' + name,
    )
  }
  await page.goto(url + '/#planner')
  await page.locator('.plan-grid').waitFor()
  await inspect('desktop')
  await click('Edit budget')
  const dialog = page.getByRole('dialog')
  await dialog.locator('[name=monthly]').fill('122.5')
  await dialog.locator('[name=annual]').fill('1200')
  await click('Save budget')
  await page.getByRole('progressbar').first().waitFor()
  assert.equal(await page.getByRole('progressbar').count(), 2)
  await click('Next month')
  await page.locator('.plan-column').nth(1).locator('i').waitFor()
  await page.waitForFunction(
    () => document.querySelectorAll('.plan-column')[1]?.getAttribute('aria-pressed') === 'true',
  )
  await page.locator('.plan-day:has(.plan-amount)').first().click()
  await click('All days')
  await click('Calendar sync')
  const file = page.waitForEvent('download')
  await dialog.getByRole('link').click()
  assert.equal((await file).suggestedFilename(), 'dsub.ics')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 375, height: 667 })
  await inspect('phone')
  await page.setViewportSize({ width: 320, height: 680 })
  await inspect('small')
  await page.locator('.plan-expand').focus()
  await page.keyboard.press('Enter')
  await page.locator('.plan-stats').waitFor()
  assert.equal(await page.locator('.plan-expand').getAttribute('aria-expanded'), 'true')
  await inspect('savings')
  await page.reload()
  await page.getByRole('progressbar').first().waitFor()
  const post = async (path, data) => {
    const response = await page.request.post(url + '/api/' + path, { data })
    assert.ok(response.ok(), path)
    return response.json()
  }
  const demo = await (await page.request.get(url + '/api/state')).json()
  const today = (await (await page.request.get(url + '/api/planner')).json()).today
  const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)
  await post('setup', { username: 'owner', password: 'owner-example' })
  const member = { username: 'member', password: 'member-example' }
  await post('sharing/members', member)
  await post('subscriptions', {
    ...demo.subscriptions[0],
    startDate: today,
    nextBillingDate: tomorrow,
    cancelNoticeDays: 1,
  })
  await page.reload()
  await page.locator('.plan-filter').click()
  assert.equal(await page.locator('.plan-entry').count(), 1)
  await click('Calendar sync')
  await click('Create private link')
  await dialog.locator('#feed-link').waitFor()
  await click('Revoke link')
  await click('Confirm revocation')
  await dialog.getByRole('button', { name: 'Create private link' }).waitFor()
  await post('logout', {})
  await post('login', member)
  await page.reload()
  await click('Calendar sync')
  await dialog.getByRole('link').waitFor()
  assert.equal(await dialog.locator('.plan-private').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Planner calendar, budgets, iCal download and responsive layout passed')
} finally {
  await browser?.close()
  server.close(close)
}
