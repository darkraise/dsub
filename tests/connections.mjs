// Run after npm run build. Set PLAYWRIGHT_CHANNEL=msedge to use an installed Edge browser.
// Set SCREENSHOT_DIR to save a screenshot of each state.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createApp } from '../server/app.js'

assert(existsSync(new URL('../dist/index.html', import.meta.url)), 'Run npm run build first')
const MiB = 1024 * 1024
const sent = []
const workspace = createApp(
  { DATABASE_PATH: ':memory:' },
  {
    async send(config, channel) {
      sent.push([channel, config.WEBHOOK_URL])
    },
    rates: async () => ({}),
  },
)
const server = workspace.app.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  const url = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = async (name) => {
    if (process.env.SCREENSHOT_DIR)
      await page.screenshot({ path: join(process.env.SCREENSHOT_DIR, name + '.png'), fullPage: true })
  }
  const api = (path, method = 'GET', data) => page.request.fetch(url + '/api/' + path, { method, data })
  const role = (role, name) => page.getByRole(role, { name, exact: true }).first()
  const visible = (text) => page.getByText(text, { exact: true }).first().waitFor()
  const card = (title) => page.locator('.pref-section').filter({ has: role('heading', title) })
  const fits = async () =>
    assert(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), 'Horizontal overflow')

  assert.equal((await api('setup', 'POST', { username: 'owner', password: 'owner-password' })).status(), 200)
  await page.goto(url + '/#notifications')

  // Reminders points to Connections; Set up moves focus to the selected tab.
  const email = card('Email')
  await email.getByText('Set up the email server under Connections.').waitFor()
  await shot('01-reminders-unset')
  await email.getByRole('button', { name: 'Set up · Email' }).click()
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('role') === 'tab' && document.activeElement.textContent === 'Connections',
  )
  await visible('Email server')
  await shot('02-connections-empty')

  // Save SMTP settings: the password becomes write-only.
  const smtp = card('Email server')
  await smtp.getByLabel('SMTP host').fill('smtp.example.invalid')
  await smtp.getByLabel('Port').fill('587')
  await smtp.getByLabel('Sender').fill('dsub <alerts@example.invalid>')
  await smtp.getByLabel('Password', { exact: true }).fill('smtp-secret-value')
  await smtp.getByRole('button', { name: 'Save' }).click()
  await visible('Connection saved')
  await smtp.getByText('Saved. The value is not shown.').waitFor()
  assert.equal(await smtp.getByLabel('Password', { exact: true }).count(), 0)
  assert.equal(await smtp.getByLabel('SMTP host').inputValue(), 'smtp.example.invalid')
  const saved = await (await api('integrations')).text()
  assert.doesNotMatch(saved, /smtp-secret-value/)
  assert.match(saved, /smtp\.example\.invalid/)

  // Replace shows an empty field; Cancel returns to the saved state.
  await smtp.getByRole('button', { name: 'Replace · Password' }).click()
  assert.equal(await smtp.getByLabel('Password', { exact: true }).inputValue(), '')
  await shot('03-connections-replacing')
  await smtp.getByRole('button', { name: 'Cancel' }).click()
  await smtp.getByText('Saved. The value is not shown.').waitFor()

  // An invalid address is refused with the server's message.
  const webhook = card('Webhook')
  await webhook.getByLabel('Endpoint URL', { exact: true }).fill('ftp://example.invalid/hook')
  await webhook.getByRole('button', { name: 'Save' }).click()
  await webhook.getByRole('alert').getByText('Enter a valid HTTP or HTTPS address.').waitFor()
  await shot('04-connections-error')
  await webhook.getByLabel('Endpoint URL', { exact: true }).fill('https://example.invalid/private-hook')
  await webhook.getByRole('button', { name: 'Save' }).click()
  await webhook.getByText('Saved. The value is not shown.').waitFor()
  await shot('05-connections-saved')

  // The saved webhook is configured for delivery without a restart.
  await role('tab', 'Reminders').click()
  await email.getByText('Configured', { exact: true }).waitFor()
  const hook = page.locator('.pref-server-channel').filter({ hasText: 'Webhook' })
  await hook.getByText('Configured', { exact: true }).waitFor()
  await hook.getByRole('switch').click()
  await visible('Channel saved')
  await hook.getByRole('button', { name: 'Send test · Webhook' }).click()
  await visible('Test sent')
  assert.deepEqual(sent, [['webhook', 'https://example.invalid/private-hook']])

  // Removing a connection asks once, then the channel needs setting up again.
  await role('tab', 'Connections').click()
  await smtp.getByRole('button', { name: 'Remove' }).click()
  await shot('06-connections-confirm-remove')
  await smtp.getByRole('button', { name: 'Confirm removal' }).click()
  await visible('Connection removed')
  assert.equal(await smtp.getByLabel('SMTP host').inputValue(), '')
  assert.equal((await (await api('state')).json()).configured.email, false)

  // Phone width, dark theme: the tab strip and forms fit.
  await api('settings', 'PUT', { theme: 'dark' })
  await page.setViewportSize({ width: 320, height: 800 })
  await page.reload()
  await role('tab', 'Connections').click()
  await visible('Email server')
  await fits()
  await shot('07-connections-phone-dark')
  await api('settings', 'PUT', { theme: 'light' })
  await page.setViewportSize({ width: 1280, height: 900 })

  // Settings → Currency holds the TianAPI key.
  await page.goto(url + '/#settings')
  await page.reload()
  await role('tab', 'Currency').click()
  const provider = card('Rate provider')
  await provider.getByLabel('TianAPI key', { exact: true }).fill('tian-test-key')
  await provider.getByRole('button', { name: 'Save' }).click()
  await provider.getByText('Saved. The value is not shown.').waitFor()
  await shot('08-currency-rate-provider')

  // Settings → Data: a 1 MiB chunk size splits a larger backup into several requests.
  await role('tab', 'Data').click()
  const uploads = card('Uploads')
  await uploads.getByRole('spinbutton', { name: 'Chunk size (MiB)' }).fill('1')
  await uploads.getByRole('spinbutton', { name: 'Chunk size (MiB)' }).blur()
  await uploads.getByRole('button', { name: 'Save' }).click()
  await visible('Upload settings saved')
  await shot('09-data-uploads')

  const subscriptions = Array.from({ length: 1000 }, (_, i) => ({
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
    notes: 'n'.repeat(1500),
  }))
  assert.equal((await api('import', 'POST', { subscriptions })).status(), 200)
  const backup = await (await api('backup')).body()
  assert.ok(backup.length > 1.5 * MiB, 'backup spans several chunks')
  assert.equal((await api('reset', 'POST', {})).status(), 200)

  const chunks = []
  let release
  const held = new Promise((resolve) => (release = resolve))
  await page.route('**/api/uploads/*', async (route) => {
    const request = route.request()
    if (request.method() === 'PUT') {
      chunks.push(request.postDataBuffer().length)
      if (chunks.length === 2) await held
    }
    await route.continue()
  })
  await page.reload()
  await role('tab', 'Data').click()
  await page.getByLabel('SQLite backup file').setInputFiles({
    name: 'dsub-backup.sqlite',
    mimeType: 'application/vnd.sqlite3',
    buffer: backup,
  })
  await page.getByRole('progressbar', { name: 'Upload progress' }).waitFor()
  await page.getByText(/^Uploading 1\.0 \/ \d\.\d MiB$/).waitFor()
  await shot('10-restore-uploading')
  release()
  await page.getByText('1000 subscriptions', { exact: false }).waitFor()
  await shot('11-restore-preview')
  assert.ok(chunks.length >= 2 && chunks.every((size) => size <= MiB), 'each chunk fits 1 MiB')
  const uploaded = chunks.length
  await page.getByLabel('Type RESTORE to confirm.').fill('RESTORE')
  await Promise.all([page.waitForEvent('load'), role('button', 'Restore backup').click()])
  // The restore reuses the previewed upload instead of sending the file again.
  assert.equal(chunks.length, uploaded)
  assert.equal((await (await api('state')).json()).subscriptions.length, 1000)
  await fits()
  assert.deepEqual(errors, [])
  console.log('Connections, chunked upload and restore checks passed')
} finally {
  await browser?.close()
  server.close()
  workspace.close()
}
