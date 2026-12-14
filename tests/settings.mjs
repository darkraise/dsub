// Run after npm run build. Set PLAYWRIGHT_CHANNEL=msedge to use an installed Edge browser.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createApp } from '../server/app.js'
import { choose } from './ui.mjs'

assert(existsSync(new URL('../dist/index.html', import.meta.url)), 'Run npm run build first')
const deliveries = []
const workspace = createApp(
  {
    DATABASE_PATH: ':memory:',
    EMAIL_HOST: 'example.invalid',
    EMAIL_FROM: 'dsub@example.invalid',
    WEBHOOK_URL: 'https://example.invalid/hooks',
  },
  {
    async send(_env, channel, recipient) {
      deliveries.push({ channel, recipient })
      if ([1, 3].includes(deliveries.length)) throw Error('Simulated delivery failure')
    },
  },
)
const server = workspace.app.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  const url = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL,
    ignoreDefaultArgs: ['--hide-scrollbars'],
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const role = (role, name) => page.getByRole(role, { name, exact: true }).first()
  const tab = (name) => role('tab', name).click()
  const button = (name) => role('button', name).click()
  const visible = (text) => page.getByText(text, { exact: true }).first().waitFor()
  const state = async () => (await page.request.get(url + '/api/state')).json()
  const fits = async () => {
    assert(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), 'Horizontal overflow')
  }
  const tabsFit = async () => {
    assert(
      await page
        .getByRole('tablist')
        .evaluate((list) =>
          [list.parentElement, list, ...list.querySelectorAll('[role="tab"]')].every(
            (el) =>
              el.scrollWidth <= el.clientWidth &&
              el.scrollHeight <= el.clientHeight &&
              el.getBoundingClientRect().right <= document.documentElement.clientWidth,
          ),
        ),
      'Tab strip and labels must fit without a horizontal or vertical scrollbar',
    )
  }

  await page.goto(url + '/#settings')
  assert.equal(await page.locator('link[rel=manifest]').getAttribute('href'), '/manifest.webmanifest')
  await page.waitForFunction(async () => Boolean(await navigator.serviceWorker.getRegistration('/')))
  await tabsFit()
  await page.locator('.pref-theme').getByText('Dark').click()
  await visible('Theme updated')
  await choose(page, 'Language', '简体中文')
  await visible('外观')
  await choose(page, '语言', 'English')
  await visible('Appearance')
  await tab('Currency')
  await choose(page, 'Display currency', 'VND · Vietnamese Dong')
  await visible('Currency settings updated')
  await button('Edit')
  await role('textbox', 'VND').fill('0')
  await button('Save rates')
  await page.getByRole('alert').filter({ hasText: 'for VND' }).waitFor()
  await role('textbox', 'VND').fill('25000')
  await button('Save rates')
  await role('button', 'Edit').waitFor()
  const { settings } = await state()
  assert.equal(settings.rates.VND, 25000)
  assert.equal(settings.currency, 'VND')
  assert.equal(settings.theme, 'dark')
  await fits()

  await page.setViewportSize({ width: 320, height: 667 })
  await tabsFit()
  await tab('Options')
  await role('textbox', 'Category name').fill('Office')
  await button('Add')
  await button('Edit Office')
  await role('textbox', 'Category name').fill('School')
  await button('Save')
  await button('Delete School')
  await button('Delete')
  await visible('Deleted')
  await fits()
  await tab('Data')
  await button('Reset data')
  assert(await role('button', 'Delete all data').isDisabled())
  await page.getByLabel(/Type RESET/).fill('RESET')
  await button('Delete all data')
  await visible('Data cleared')
  assert.equal((await state()).subscriptions.length, 0)

  const password = 'test-owner-local'
  const account = await page.request.post(url + '/api/setup', { data: { username: 'settings', password } })
  assert(account.ok())
  await page.reload()
  await tab('Security')
  const currentPassword = page.getByLabel('Current password', { exact: true })
  await currentPassword.fill(password)
  await button('Toggle visibility of Current password')
  assert.equal(await currentPassword.getAttribute('type'), 'text')
  await button('Toggle visibility of Current password')
  assert.equal(await currentPassword.getAttribute('type'), 'password')
  await page.getByLabel('New password', { exact: true }).fill(password + '2')
  await page.getByLabel('Confirm new password', { exact: true }).fill(password + '2')
  await button('Update password')
  await visible('Password updated')
  await fits()

  await tab('Data')
  const download = page.waitForEvent('download')
  await button('Download backup')
  const backup = await download
  assert.match(backup.suggestedFilename(), /^dsub-.*\.sqlite$/)
  await page.getByLabel('SQLite backup file').setInputFiles({
    name: 'workspace.sqlite',
    mimeType: 'application/vnd.sqlite3',
    buffer: await readFile(await backup.path()),
  })
  await visible('workspace.sqlite')
  assert(await role('button', 'Restore backup').isDisabled())
  await page.getByLabel(/Type RESTORE/).fill('RESTORE')
  await fits()
  await Promise.all([page.waitForEvent('load'), button('Restore backup')])
  await visible('Appearance')

  await page.goto(url + '/#notifications')
  await tabsFit()
  await role('switch', 'Email alerts').click()
  const recipient = 'test@example.invalid'
  await role('textbox', 'Recipient email').fill(recipient)
  await button('Save')
  await visible('Channel saved')
  await button('Send test')
  await page.locator('[role=alert]').first().waitFor()
  await tab('History')
  await button('Retry')
  await visible('Sent again')
  await visible('50% success · 2 attempts')
  await page.getByRole('article').getByText('Retried', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 0)
  assert.deepEqual(deliveries, Array(2).fill({ channel: 'email', recipient }))
  await choose(page, 'All statuses', 'Sent')
  assert.equal(await page.getByRole('article').count(), 1)
  await fits()
  await button('Clear history')
  await button('Delete all')
  await visible('History cleared')
  await tab('Reminders')
  await role('spinbutton', 'Days in advance').fill('15')
  const time = page.locator('.dr-time-picker-trigger')
  await time.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await time.click()
  await page.getByRole('button', { name: 'Minute 00' }).waitFor()
  await page.waitForTimeout(450)
  assert(
    await time.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight),
    'Opening the time picker should keep the trigger in view',
  )
  await button('Hour 14')
  await button('Minute 23')
  await button('OK')
  await choose(page, 'Time zone', 'UTC')
  await button('Save schedule')
  await visible('Schedule saved')
  const final = await state()
  assert.equal(final.settings.daysBefore, 15)
  assert.equal(final.settings.checkTime, '14:23')
  assert.equal(final.settings.timezone, 'UTC')
  assert.equal(final.notifications.length, 0)
  const due = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  const added = await page.request.post(url + '/api/subscriptions', {
    data: {
      name: 'Local reminder',
      plan: 'Test',
      currency: 'USD',
      billingCycle: 'monthly',
      amount: 10,
      categoryId: 1,
      paymentMethodId: 1,
      status: 'active',
      startDate: due,
      nextBillingDate: due,
      renewalType: 'manual',
    },
  })
  assert.equal(added.status(), 201)
  await button('Check now')
  await visible('1 failed')
  await visible('0 sent')
  await visible('0 skipped')
  await fits()
  await button('View deliveries')
  await visible('Deliveries from this check')
  await button('Retry')
  await page.getByRole('article').getByText('Retried', { exact: true }).waitFor()
  assert.equal(await page.getByRole('article').count(), 2)
  assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 0)
  await button('Show all history')
  await button('Clear history')
  await button('Delete all')
  await visible('History cleared')
  await tab('Reminders')
  await button('Check now')
  await visible('1 skipped')
  assert.equal(deliveries.length, 4)
  await role('switch', 'Webhook').click()
  await visible('Channel saved')
  await button('Send test · Webhook')
  await visible('Test sent')
  assert.deepEqual(deliveries.at(-1), { channel: 'webhook', recipient: 'Webhook' })
  assert.equal((await state()).settings.webhookEnabled, true)
  await fits()
  const member = { username: 'housemate', password: 'member-test-password' }
  assert((await page.request.post(url + '/api/sharing/members', { data: member })).ok())
  assert((await page.request.post(url + '/api/logout')).ok())
  assert((await page.request.post(url + '/api/login', { data: member })).ok())
  await page.goto(url + '/#settings')
  await page.reload()
  await visible('Appearance')
  assert.equal(await role('tab', 'Sharing').count(), 0)
  assert.equal(await role('button', 'Manage').count(), 0)
  await tab('Security')
  await currentPassword.waitFor()
  await tab('Data')
  await visible('Import & export')
  assert.equal(await role('button', 'Download backup').count(), 0)
  assert.equal(await role('button', 'Reset data').count(), 0)
  assert.equal((await page.request.get(url + '/api/backup')).status(), 403)
  await fits()
  assert.deepEqual(errors, [])
  console.log('Settings and notification checks passed')
} finally {
  await browser?.close()
  server.close()
  workspace.close()
}
