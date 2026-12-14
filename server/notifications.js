import nodemailer from 'nodemailer'
import { setImmediate } from 'node:timers/promises'
import { deadlinesToday } from './calendar.js'
import { visibleSettings } from './sharing.js'
import { insert, read, write } from './database.js'
import { processDue } from './ledger.js'
import { channels, serverChannels, fetchRates } from './settings.js'
import { check, choice, clock, identifier, transaction } from './util.js'

export function configured(env) {
  const endpoint = (value) => {
    if (!value || !URL.canParse(value)) return false
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.hash
  }
  return {
    email: Boolean(env.EMAIL_HOST && (env.EMAIL_FROM || env.EMAIL_USER)),
    telegram: Boolean(env.TELEGRAM_BOT_TOKEN),
    webhook: endpoint(env.WEBHOOK_URL),
    discord: endpoint(env.DISCORD_WEBHOOK_URL),
    ntfy: endpoint(env.NTFY_URL) && new URL(env.NTFY_URL).pathname !== '/',
    gotify: endpoint(env.GOTIFY_URL) && Boolean(env.GOTIFY_TOKEN),
  }
}

// Endpoints and credentials come only from the owner's saved connections (integrations.js).
// A stored receipt contains the channel label so URLs and tokens stay out of backups and history.
async function postNotification(env, channel, message) {
  const headers = { 'Content-Type': 'application/json' }
  let url, body
  switch (channel) {
    case 'webhook':
      url = env.WEBHOOK_URL
      body = JSON.stringify({ message })
      break
    case 'discord':
      url = new URL(env.DISCORD_WEBHOOK_URL)
      url.searchParams.set('wait', 'true')
      body = JSON.stringify({ content: message, allowed_mentions: { parse: [] } })
      break
    case 'ntfy':
      url = env.NTFY_URL
      if (env.NTFY_TOKEN) headers.Authorization = 'Bearer ' + env.NTFY_TOKEN
      headers['Content-Type'] = 'text/plain; charset=utf-8'
      headers.Title = 'dsub'
      body = message
      break
    case 'gotify':
      url = new URL(env.GOTIFY_URL)
      url.pathname = url.pathname.replace(/\/$/, '') + '/message'
      headers['X-Gotify-Key'] = env.GOTIFY_TOKEN
      body = JSON.stringify({ title: 'dsub', message })
      break
  }
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error('Notification delivery failed.')
}

export async function deliver(env, channel, recipient, message) {
  if (Object.hasOwn(serverChannels, channel)) return postNotification(env, channel, message)
  if (channel === 'telegram') {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: recipient, text: message }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
    if (!response.ok || !(await response.json()).ok) throw new Error('Telegram delivery failed')
  } else {
    const secure = env.EMAIL_SECURE === 'true'
    const mailer = nodemailer.createTransport({
      host: env.EMAIL_HOST,
      secure,
      port: Number(env.EMAIL_PORT || (secure ? 465 : 587)),
      auth: env.EMAIL_USER ? { user: env.EMAIL_USER, pass: env.EMAIL_PASSWORD } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    })
    await mailer.sendMail({
      from: env.EMAIL_FROM || env.EMAIL_USER,
      to: { address: recipient, name: '' },
      subject: 'dsub · ' + message.split('\n')[0],
      text: message,
    })
  }
}

function messageFor(type, sub, language) {
  const zh = language === 'zh-CN'
  const vi = language === 'vi'
  const title = vi
    ? {
        test: 'Thông báo thử',
        renewal: 'Đã ghi nhận gia hạn',
        failure: 'Không thể ghi nhận gia hạn. Vui lòng kiểm tra gói.',
        change: 'Đã cập nhật gói',
        expiration: 'Gói đã hết hạn',
        deadline: 'Hôm nay là hạn cuối để huỷ',
        reminder: sub?.dueToday ? 'Hôm nay là ngày gia hạn' : 'Sắp đến ngày gia hạn',
      }[type]
    : {
        deadline: zh ? '今天是取消订阅的最后期限' : 'Cancellation deadline today',
        test: zh ? '通知测试成功' : 'Test notification',
        renewal: zh ? '续订成功' : 'Renewal recorded',
        failure: zh ? '未能记录续订，请检查订阅' : 'Renewal could not be recorded. Check your subscription.',
        change: zh ? '订阅已更新' : 'Subscription updated',
        expiration: zh ? '订阅已到期' : 'Subscription expired',
        reminder: sub?.dueToday
          ? zh
            ? '今天是续订日'
            : 'Renewal date today'
          : zh
            ? '订阅即将到期'
            : 'Upcoming renewal',
      }[type]
  if (!sub) return title
  return [
    title,
    sub.name + (sub.plan ? ' · ' + sub.plan : ''),
    sub.currency + ' ' + sub.amount,
    (vi ? 'Ngày thanh toán ' : zh ? '账单日期 ' : 'Billing date ') + sub.nextBillingDate,
  ].join('\n')
}

export function scheduler(db, env, { send = deliver, rates = fetchRates } = {}) {
  // Retain just the delivery keys after a user clears history. Backfill existing
  // sends so an upgrade cannot reissue reminders for the current billing period.
  db.exec(`
    CREATE TABLE IF NOT EXISTS notificationDeliveries (
      dedupKey TEXT PRIMARY KEY, sent INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS deliveryAttempts ON notifications(dedupKey, id);
  `)
  if (!read(db, 'notificationLinks')) {
    transaction(db, () => {
      db.exec(`
        INSERT OR IGNORE INTO notificationDeliveries (dedupKey, sent)
        SELECT dedupKey, MAX(status = 'sent') FROM notifications
        WHERE dedupKey IS NOT NULL GROUP BY dedupKey;
        WITH links AS MATERIALIZED (
          SELECT id, LAG(id) OVER w AS previous, LEAD(id) OVER w AS following
          FROM notifications WHERE dedupKey IS NOT NULL
          WINDOW w AS (PARTITION BY dedupKey ORDER BY id)
        )
        UPDATE notifications SET retryOf=links.previous, retriedBy=links.following
        FROM links WHERE notifications.id=links.id AND (links.previous IS NOT NULL OR links.following IS NOT NULL)
      `)
      write(db, 'notificationLinks', true)
    })
  }
  const sending = new Set()
  async function notify(settings, type, channel, sub, key, retry) {
    const recipient =
      channel === 'email'
        ? settings.email
        : channel === 'telegram'
          ? settings.chatId
          : serverChannels[channel]
    check(
      configured(env)[channel],
      'Set up this channel under Connections first.',
      409,
      'CHANNEL_UNCONFIGURED',
    )
    check(recipient, 'Save a recipient before sending a notification.', 400, 'RECIPIENT_REQUIRED')
    const dedupKey = retry?.dedupKey || (key && key + ':' + channel)
    const lock = dedupKey || (retry && 'retry:' + retry.id)
    if (lock && sending.has(lock)) return
    if (dedupKey) {
      // A failing renewal can recur every minute. Retry its delivery only on explicit request.
      const previous = db.prepare('SELECT sent FROM notificationDeliveries WHERE dedupKey=?').get(dedupKey)
      if (previous && (previous.sent || (type === 'failure' && !retry))) return
    }
    if (lock) sending.add(lock)
    const message = retry?.message || messageFor(type, sub, settings.notificationLanguage)
    let error = null
    try {
      await send(env, channel, recipient, message)
    } catch {
      // Provider errors may include credentials in their details.
      error = 'Delivery failed. Check the recipient and the connection settings.'
    } finally {
      sending.delete(lock)
    }
    return transaction(db, () => {
      // A later manual or scheduled check can also retry a failed delivery.
      const previous =
        retry ||
        (dedupKey &&
          db
            .prepare(
              "SELECT id FROM notifications WHERE dedupKey=? AND status='failed' ORDER BY id DESC LIMIT 1",
            )
            .get(dedupKey))
      const result = insert(db, 'notifications', {
        createdAt: new Date().toISOString(),
        channel,
        recipient,
        type,
        message,
        status: error ? 'failed' : 'sent',
        error,
        dedupKey,
        retryOf: previous?.id ?? null,
      })
      if (previous) db.prepare('UPDATE notifications SET retriedBy=? WHERE id=?').run(result.id, previous.id)
      if (dedupKey)
        db.prepare('INSERT OR REPLACE INTO notificationDeliveries (dedupKey, sent) VALUES (?,?)').run(
          dedupKey,
          Number(!error),
        )
      return result
    })
  }

  async function broadcast(settings, type, sub, day = '') {
    const key = type === 'change' ? null : [type, sub.id, sub.nextBillingDate, day].join(':')
    const results = []
    for (const channel of channels) {
      if (!settings[channel + 'Enabled']) continue
      results.push(configured(env)[channel] ? await notify(settings, type, channel, sub, key) : null)
    }
    return results
  }

  async function reminders(settings, today) {
    const end = new Date(Date.parse(today) + 365 * 86400000).toISOString().slice(0, 10)
    const results = []
    if (settings.renewalReminders) {
      // processDue writes the due ids in its renewal transaction. Even after a
      // restart before checkTime, use today's date for these automatic renewals.
      const saved = read(db, 'dueToday')
      const due = new Set(saved?.day === today ? saved.ids : [])
      const rows = db
        .prepare(
          `SELECT * FROM subscriptions WHERE status!='cancelled' AND paused=0
        AND (nextBillingDate BETWEEN ? AND ? OR id IN (SELECT value FROM json_each(?)))`,
        )
        .all(today, end, JSON.stringify([...due]))
      for (const sub of deadlinesToday(db, today)) {
        results.push(...(await broadcast(settings, 'deadline', sub)))
      }
      for (const row of rows) {
        const days = (Date.parse(row.nextBillingDate) - Date.parse(today)) / 86400000
        if (!due.has(row.id) && days > (row.reminderDays ?? settings.daysBefore)) continue
        const sub =
          due.has(row.id) || row.nextBillingDate === today
            ? { ...row, nextBillingDate: today, dueToday: true }
            : row
        results.push(...(await broadcast(settings, 'reminder', sub, settings.repeat ? today : '')))
      }
    }
    if (settings.expirationWarnings) {
      for (const entry of read(db, 'expirations') || []) {
        if (entry.day !== today) continue
        const sub = db.prepare("SELECT * FROM subscriptions WHERE id=? AND status='cancelled'").get(entry.id)
        if (sub) results.push(...(await broadcast(settings, 'expiration', sub)))
      }
    }
    const attempts = results.filter(Boolean)
    return {
      sent: attempts.filter((row) => !row.error).length,
      failed: attempts.filter((row) => row.error).length,
      skipped: results.length - attempts.length,
      ids: attempts.map((row) => row.id),
    }
  }

  let refreshing
  function refresh() {
    if (refreshing) return refreshing
    const started = read(db, 'settings')
    refreshing = rates(env)
      .then((updated) => {
        const current = read(db, 'settings')
        check(
          current.ratesUpdatedAt === started.ratesUpdatedAt,
          'Rates changed while refreshing. Your changes were kept.',
          409,
        )
        const next = { ...current, rates: updated, ratesUpdatedAt: new Date().toISOString() }
        write(db, 'settings', next)
        return next
      })
      .finally(() => {
        refreshing = null
      })
    return refreshing
  }

  let busy = false
  async function tick(now = new Date()) {
    if (busy) return
    busy = true
    try {
      const settings = read(db, 'settings')
      const { today, time } = clock(settings.timezone, now)
      const renewed = [],
        failed = []
      let resumeAt
      do {
        if (resumeAt) await setImmediate()
        const batch = processDue(db, today, resumeAt)
        renewed.push(...batch.renewed)
        failed.push(...batch.failed)
        resumeAt = batch.resumeAt
      } while (resumeAt)
      if (settings.schedulerEnabled) {
        if (settings.renewalConfirmations) {
          for (const sub of renewed) await broadcast(settings, 'renewal', sub)
        }
        if (settings.renewalFailures) {
          for (const sub of failed) await broadcast(settings, 'failure', sub)
        }
        if (time >= settings.checkTime && read(db, 'remindersChecked') !== today) {
          await reminders(settings, today)
          write(db, 'remindersChecked', today)
        }
      }
      if (settings.autoRates && read(db, 'settings').autoRates && read(db, 'ratesChecked') !== today) {
        write(db, 'ratesChecked', today)
        await refresh()
      }
    } finally {
      busy = false
    }
  }

  async function onEvent(workspace, type, sub) {
    if (workspace !== db) return
    const settings = read(db, 'settings')
    const rule = {
      change: 'subscriptionChanges',
      failure: 'renewalFailures',
      renewal: 'renewalConfirmations',
    }[type]
    if (settings.schedulerEnabled && settings[rule]) await broadcast(settings, type, sub)
  }

  // A response can finish (or disconnect) while the provider is still sending.
  // Track the whole task, including the final SQLite writes and follow-up sends.
  const pending = new Set()
  function track(task) {
    return (...args) => {
      const promise = task(...args).finally(() => pending.delete(promise))
      pending.add(promise)
      return promise
    }
  }

  function routes(app) {
    app.delete('/api/notifications', (req, res) => {
      check(
        !sending.size,
        'Please wait for pending deliveries before clearing history.',
        409,
        'DELIVERY_PENDING',
      )
      req.db.exec('DELETE FROM notifications')
      res.json({ ok: true })
    })
    app.use(['/api/rates', '/api/notifications', '/api/test'], (req, res, next) => {
      check(req.db === db, 'Create an owner account to use online services.', 403)
      next()
    })
    app.post(
      '/api/rates',
      track(async (req, res) => res.json(visibleSettings(req.session, await refresh()))),
    )
    app.post(
      '/api/notifications/check',
      track(async (req, res) => {
        const settings = read(db, 'settings')
        res.json(await reminders(settings, clock(settings.timezone).today))
      }),
    )
    app.post(
      '/api/test',
      track(async (req, res) => {
        const channel = choice(req.body.channel, channels)
        const result = await notify(read(db, 'settings'), 'test', channel, null, null)
        check(!result.error, result.error, 502, 'DELIVERY_FAILED')
        res.json(result)
      }),
    )
    app.post(
      '/api/notifications/:id/retry',
      track(async (req, res) => {
        const id = identifier(Number(req.params.id))
        const row = db.prepare('SELECT * FROM notifications WHERE id=?').get(id)
        check(row, 'Notification not found.', 404, 'DELIVERY_NOT_FOUND')
        check(row.status === 'failed', 'Only failed deliveries can be retried.', 400, 'DELIVERY_SENT')
        check(!row.retriedBy, 'This notification was already retried.', 409, 'DELIVERY_RETRIED')
        const result = await notify(read(db, 'settings'), row.type, row.channel, null, null, row)
        check(result, 'This notification was already sent or is being delivered.', 409, 'DELIVERY_SENT')
        check(!result.error, result.error, 502, 'DELIVERY_FAILED')
        res.json(result)
      }),
    )
  }
  return { routes, onEvent: track(onEvent), tick: track(tick), drain: () => Promise.allSettled(pending) }
}
