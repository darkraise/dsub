// Exercise the production build in an isolated in-memory instance.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { choose, date } from './ui.mjs'
import { createApp } from '../server/app.js'
import { shiftDate } from '../src/subscriptions/dates.ts'

const { app, close } = createApp({ DATABASE_PATH: ':memory:' })
const server = app.listen(0, '127.0.0.1')
let browser
try {
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const state = async () => (await page.request.get(origin + '/api/state')).json()
  const dialog = page.getByRole('dialog')
  const click = (name) => dialog.getByRole('button', { name, exact: true }).click()
  const fill = (name, value) => dialog.getByLabel(name, { exact: true }).fill(value)
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: (await state()).settings.timezone }).format(
    new Date(),
  )
  await page.goto(origin + '/#subscriptions')
  await page.getByRole('button', { name: 'Add subscription', exact: true }).click()
  await choose(page, 'Service template', 'Spotify')
  assert.equal(await dialog.getByLabel('Website').inputValue(), 'https://spotify.com')
  await fill('Service name', 'Roadmap service')
  await fill('Amount', '60')
  const next = shiftDate(today, 11)
  await date(page, 'Next billing date', next)
  await date(page, 'Start date', shiftDate(today, -1))
  await choose(page, 'Billing cycle', 'Custom')
  await fill('Repeat every', '14')
  await fill('Split between (people)', '3')
  await fill('Cancellation notice (days)', '5')
  await fill('Reminder lead (days)', '0')
  await click('Add subscription')
  await dialog.waitFor({ state: 'hidden' })
  const created = (await state()).subscriptions.find((s) => s.name === 'Roadmap service')
  assert.equal(created.nextBillingDate, next)
  assert.equal(created.intervalUnit, 'day')
  assert.equal(created.intervalCount, 14)
  assert.equal(created.reminderDays, 0)
  assert.equal(created.cancelNoticeDays, 5)
  assert.equal(created.splitCount, 3)
  await page.getByLabel('Search subscriptions').fill(created.name)
  await page.getByText(created.name, { exact: true }).click()
  await dialog.getByText('Cancel by', { exact: true }).waitFor()
  await dialog.locator('.sub-verification').getByText('Assumed').waitFor()
  await click('Confirm payment')
  await dialog.locator('.sub-verification').getByText('Confirmed').waitFor()
  await click('Pause')
  await dialog.getByRole('button', { name: 'Resume' }).waitFor()
  assert.equal((await state()).subscriptions.find((s) => s.id === created.id).paused, 1)
  await click('Resume')
  await dialog.getByRole('button', { name: 'Pause' }).waitFor()
  await click('Edit')
  await fill('Amount', '75')
  await choose(page, 'Billing cycle', 'Monthly')
  await click('Save changes')
  await dialog.locator('.sub-prices dd').nth(1).waitFor()
  assert.equal((await state()).subscriptions.find((s) => s.id === created.id).nextBillingDate, next)
  await page.setViewportSize({ width: 360, height: 740 })
  assert.equal(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await click('Find recurring charges in a bank CSV')
  const requests = []
  page.on('request', (request) => {
    if (request.method() !== 'GET') requests.push(request)
  })
  const csv = [
    'Charge,Book date,Store',
    '-40,' + shiftDate(today, -15) + ',Weekly Club 123456',
    '-40,' + shiftDate(today, -8) + ',Weekly Club 654321',
    '-40,' + shiftDate(today, -1) + ',Weekly Club 451231',
    '-100,' + shiftDate(today, -1) + ',Private Merchant',
  ].join('\n')
  await dialog
    .getByLabel('Statement CSV')
    .setInputFiles({ name: 'private.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await choose(page, 'Description', 'Store')
  await dialog.getByRole('checkbox', { name: 'Weekly Club' }).click()
  await fill('Service name', 'Roadmap service')
  await dialog.getByText('Enter a unique service name.').waitFor()
  await fill('Service name', 'Swimming')
  await click('Review (1)')
  assert.equal(requests.length, 0, 'CSV preview must remain local')
  await click('Import (1)')
  await dialog.waitFor({ state: 'hidden' })
  // The approved plan travels as a chunked upload, then the import refers to it.
  assert.deepEqual(
    requests.map((r) => r.method() + ' ' + new URL(r.url()).pathname.replace(/[\w-]{20,}$/, ':id')),
    ['POST /api/uploads', 'PUT /api/uploads/:id', 'POST /api/import'],
  )
  for (const request of requests)
    assert.doesNotMatch(
      request.postDataBuffer()?.toString() ?? '',
      /Weekly Club|Private Merchant|123456|private.csv/,
    )
  assert.match(requests[1].postDataBuffer().toString(), /Swimming/)
  const imported = (await state()).subscriptions.find((s) => s.name === 'Swimming')
  assert.equal(imported.intervalCount, 7)
  assert.equal(imported.intervalUnit, 'day')
  assert.deepEqual(errors, [])
  console.log('Subscription roadmap checks passed.')
} finally {
  await browser?.close()
  server.close()
  close()
}
