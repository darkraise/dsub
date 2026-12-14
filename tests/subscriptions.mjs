// Run after npm run build. Set PLAYWRIGHT_CHANNEL=msedge to use installed Edge.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { choose, date } from './ui.mjs'
import { createApp } from '../server/app.js'

assert(
  existsSync(new URL('../dist/index.html', import.meta.url)),
  'Build the frontend with npm run build before running browser checks.',
)
const { app, close } = createApp({ DATABASE_PATH: ':memory:' })
const server = app.listen(0, '127.0.0.1')
let browser
try {
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const dialog = page.getByRole('dialog')
  const alert = page.getByRole('alertdialog')
  const confirm = (name) => alert.getByRole('button', { name, exact: true }).click()
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const submit = (name) => dialog.getByRole('button', { name, exact: true }).click()
  const state = async () => (await page.request.get(origin + '/api/state')).json()
  const closed = () => Promise.all([dialog.waitFor({ state: 'hidden' }), alert.waitFor({ state: 'hidden' })])
  async function checkWidth() {
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      'Page must fit viewport',
    )
  }

  await page.goto(origin + '/#subscriptions')
  await page.setViewportSize({ width: 375, height: 667 })
  await click('Add subscription')
  await dialog.getByLabel('Service name').fill('Browser test')
  await dialog.getByLabel('Notes').fill('Unsaved draft')
  await dialog.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)))
  const footer = await dialog.locator('.sub-form-footer').boundingBox()
  const heading = await dialog.getByRole('heading').boundingBox()
  assert(
    heading.y >= 0 && footer.y + footer.height <= 667,
    'Editor heading and actions stay visible at phone size',
  )
  await page.keyboard.press('Escape')
  await alert.getByRole('heading', { name: 'Discard changes?' }).waitFor()
  await confirm('Keep editing')
  assert.equal(await dialog.getByLabel('Notes').inputValue(), 'Unsaved draft')
  await page.setViewportSize({ width: 1280, height: 760 })
  await date(page, 'Start date', '1900-01-01')
  await dialog.getByText(/1,200 billing cycles/).waitFor()
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: (await state()).settings.timezone }).format(
    new Date(),
  )
  await date(page, 'Start date', today)
  await dialog.getByLabel('Amount').fill('-1')
  assert.equal(await dialog.getByLabel('Amount').evaluate((field) => field.validity.valid), false)
  await dialog.getByLabel('Amount').fill('12.5')
  await submit('Add Category')
  await dialog.getByRole('textbox', { name: 'Category', exact: true }).fill('Special category')
  await submit('Save')
  await dialog.getByText('Special category', { exact: true }).waitFor()
  await submit('Add subscription')
  await closed()
  const created = (await state()).subscriptions.find((s) => s.name === 'Browser test')
  assert.equal(created.amount, 12.5)
  await page.getByLabel('Search subscriptions').fill('Browser test')
  await page.getByText('Browser test', { exact: true }).click()
  await dialog.getByText('Special category', { exact: true }).waitFor()
  await submit('Edit')
  await dialog.getByLabel('Plan', { exact: true }).fill('New plan')
  await choose(page, 'Payment method', 'Apple Pay')
  const put = page.waitForRequest(
    (r) => r.method() === 'PUT' && r.url().endsWith('/subscriptions/' + created.id),
  )
  await submit('Save changes')
  await dialog.getByText('New plan', { exact: true }).waitFor()
  assert.deepEqual(Object.keys((await put).postDataJSON()).sort(), ['paymentMethodId', 'plan', 'revision'])
  const before = (await state()).payments.find((p) => p.subscriptionId === created.id)
  assert.equal(before.paymentMethodId, created.paymentMethodId)
  await dialog.getByText(before.paymentMethodLabel + ' · ' + before.categoryLabel).waitFor()
  await submit('Renew now')
  const post = page.waitForRequest((r) => r.url().endsWith('/renew'))
  await confirm('Renew now')
  assert.equal((await post).postDataJSON().expectedNextBillingDate, created.nextBillingDate)
  await dialog.getByText('Payment history').waitFor()
  const renewed = await state()
  assert(renewed.subscriptions.find((s) => s.id === created.id).nextBillingDate > created.nextBillingDate)
  assert.equal(renewed.payments.filter((p) => p.subscriptionId === created.id).length, 2)

  await submit('Add payment')
  await choose(page, 'Status', 'Failed')
  await date(page, 'Payment date', '2099-01-01')
  await choose(page, 'Status', 'Paid')
  await dialog.getByText(/cannot be dated in the future/).waitFor()
  await date(page, 'Payment date', today)
  await dialog.getByLabel('Amount').fill('5')
  await submit('Add payment')
  await dialog.getByText(/already covers/).waitFor()
  assert.equal((await state()).payments.filter((p) => p.subscriptionId === created.id).length, 2)
  await dialog.getByRole('checkbox', { name: 'Record a duplicate payment' }).click()
  await submit('Add payment')
  await dialog.getByText('Payment history').waitFor()
  await dialog
    .locator('.sub-payment')
    .first()
    .getByRole('button', { name: 'Edit payment', exact: true })
    .click()
  await dialog.getByLabel('Amount').fill('3')
  await submit('Save changes')
  await dialog.getByText('Payment history').waitFor()
  assert.equal((await state()).payments.find((p) => p.subscriptionId === created.id).amount, 3)
  await dialog
    .locator('.sub-payment')
    .first()
    .getByRole('button', { name: 'Delete payment', exact: true })
    .click()
  await confirm('Delete payment')
  await dialog.getByText('Payment history').waitFor()
  assert.equal((await state()).payments.filter((p) => p.subscriptionId === created.id).length, 2)

  await submit('Edit')
  await dialog.getByLabel('Notes').fill('Concurrent edit')
  const other = renewed.subscriptions.find((s) => s.id === created.id)
  const renewedElsewhere = await page.request.post(origin + '/api/subscriptions/' + created.id + '/renew', {
    data: { revision: other.revision, expectedNextBillingDate: other.nextBillingDate },
  })
  assert(renewedElsewhere.ok())
  await submit('Save changes')
  await dialog.getByText(/record changed elsewhere/).waitFor()
  await submit('Save changes')
  await confirm('Apply changes')
  await dialog.getByText('Concurrent edit').waitFor()
  const reconciled = (await state()).subscriptions.find((s) => s.id === created.id)
  assert.equal(reconciled.nextBillingDate, (await renewedElsewhere.json()).nextBillingDate)
  assert.equal(reconciled.notes, 'Concurrent edit')

  await page.setViewportSize({ width: 360, height: 667 })
  await submit('Edit')
  const longTitle = 'Long product title '.repeat(6).trim()
  await dialog.getByLabel('Service name').fill(longTitle)
  await choose(page, 'Status', 'Cancelled')
  await submit('Save changes')
  await dialog.getByText('Cancelled on', { exact: true }).waitFor()
  await dialog.getByText('Paid through', { exact: true }).waitFor()
  const title = dialog.getByRole('heading', { name: longTitle })
  assert(await title.evaluate((node) => node.scrollWidth <= node.clientWidth && node.clientHeight > 32))
  const cancelled = (await state()).subscriptions.find((s) => s.id === created.id)
  assert.equal(cancelled.cancelledAt, today)
  await checkWidth()
  await submit('Delete')
  await confirm('Delete subscription')
  await closed()
  assert(!(await state()).payments.some((p) => p.subscriptionId === created.id))
  await page.getByLabel('Search subscriptions').clear()
  await click('Import')
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'test.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'name,amount,currency,billingCycle,nextBillingDate\nImport test,9,USD,monthly,2027-02-01',
    ),
  })
  await submit('Import (1)')
  await closed()
  await page.getByText('Import test', { exact: true }).waitFor()
  await click('Import')
  const names = ['New service one', 'New service two']
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'subscriptions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify(
        names.map((name) => ({
          name,
          amount: 10,
          currency: 'USD',
          category: 'New category',
          paymentMethod: 'New method',
          billingCycle: 'yearly',
          nextBillingDate: '2099-01-01',
        })),
      ),
    ),
  })
  await dialog.getByText(/Choose a match or create/).waitFor()
  assert.equal(await dialog.locator('.sub-match').count(), 2)
  await choose(page, 'Category · New category', 'Entertainment')
  await submit('Create all unmatched options')
  await submit('Import (2)')
  await closed()
  const imported = await state()
  assert(imported.methods.some((m) => m.label === 'New method'))
  assert(!imported.categories.some((c) => c.label === 'New category'))
  assert.equal(imported.subscriptions.filter((s) => names.includes(s.name)).length, 2)
  await checkWidth()
  await click('Export')
  const download = page.waitForEvent('download')
  await submit('JSON')
  assert.match((await download).suggestedFilename(), /\.json$/)

  await page.goto(origin + '/#payments')
  await page.locator('.sub-payment').first().waitFor()
  await choose(
    page,
    'Payment month',
    new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(today),
    ),
  )
  await checkWidth()
  await click('Clear')
  await page.setViewportSize({ width: 1400, height: 920 })
  await click('Add payment')
  await dialog.getByLabel('Notes').fill('Browser test payment')
  await submit('Add payment')
  await closed()
  await page.getByLabel('Search payments').fill('Browser test payment')
  await page.locator('.sub-payment').getByRole('button', { name: 'Delete payment', exact: true }).click()
  await confirm('Delete payment')
  await closed()
  await page.getByText('No payments found').waitFor()
  const chinese = await page.request.put(origin + '/api/settings', { data: { language: 'zh-CN' } })
  assert(chinese.ok())
  await page.goto(origin + '/#subscriptions')
  await page.reload()
  await click('添加订阅')
  await date(page, '开始日期', '1900-01-01')
  await dialog.getByText(/1,200 个账单周期/).waitFor()
  assert.deepEqual(errors, [])
  console.log('Subscriptions, renewals, payments, transfers and responsive layout passed.')
} finally {
  await browser?.close()
  server.close(close)
}
