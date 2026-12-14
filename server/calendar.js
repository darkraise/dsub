import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { read, write } from './database.js'
import { advance } from './ledger.js'
import { check, clock } from './util.js'

const dayMs = 86400000
const iso = (date) => date.toISOString().slice(0, 10)
function shift(month, count) {
  const first = new Date(month + '-01')
  first.setUTCMonth(first.getUTCMonth() + count)
  return iso(first).slice(0, 7)
}

function* upcoming(db, today, until, cancelled = false) {
  // Early manual payments cover a future period without creating a second charge.
  const covered = new Set(
    db
      .prepare(
        `SELECT subscriptionId, periodStart FROM payments
    WHERE status = 'succeeded' AND paymentDate <= ? AND periodStart >= ?`,
      )
      .all(today, today)
      .map((p) => p.subscriptionId + '/' + p.periodStart),
  )
  for (const sub of db
    .prepare("SELECT * FROM subscriptions WHERE (status='cancelled')=?")
    .all(Number(cancelled))) {
    if (!cancelled && (sub.paused || (sub.nextBillingDate < today && sub.renewalType === 'manual'))) continue
    let billingDate = sub.nextBillingDate
    const notice = cancelled ? 0 : Number(sub.cancelNoticeDays || 0)
    const cutoff = iso(new Date(Date.parse(until) + notice * dayMs))
    // Jump directly into the projection window for long-overdue daily plans.
    if (billingDate < today && sub.intervalUnit === 'day' && sub.intervalCount > 0) {
      const period = sub.intervalCount * dayMs
      const start = Date.parse(billingDate)
      billingDate = iso(new Date(start + Math.ceil((Date.parse(today) - start) / period) * period))
    }
    while (billingDate < cutoff) {
      if (billingDate >= today && !covered.has(sub.id + '/' + billingDate)) {
        if (billingDate < until) yield { sub, billingDate, day: billingDate, kind: 'renewal' }
        if (notice > 0) {
          const day = iso(new Date(Date.parse(billingDate) - notice * dayMs))
          if (day >= today && day < until) yield { sub, billingDate, day, kind: 'deadline' }
        }
      }
      const next = advance(billingDate, sub.billingCycle, sub.startDate, sub)
      check(next > billingDate, 'Invalid subscription interval.')
      billingDate = next
    }
  }
}

export function deadlinesToday(db, today) {
  const tomorrow = iso(new Date(Date.parse(today) + dayMs))
  const deadlines = []
  for (const { kind, sub, billingDate } of upcoming(db, today, tomorrow)) {
    if (kind === 'deadline') deadlines.push({ ...sub, nextBillingDate: billingDate })
  }
  return deadlines
}

const empty = (month) => ({ month, recorded: 0, projected: 0 })
export function plan(db, selected, now = new Date()) {
  const { currency, rates, timezone } = read(db, 'settings')
  const { today } = clock(timezone, now)
  const first = today.slice(0, 7)
  const month = selected || first
  check(
    typeof month === 'string' &&
      /^\d{4}-(0[1-9]|1[012])$/.test(month) &&
      month >= shift(first, -12) &&
      month < shift(first, 12),
    'Choose a month within the planning window.',
  )
  const convert = (amount, code) => (amount * rates[currency]) / rates[code]
  const year = month.slice(0, 4)
  const sums = new Map()
  const events = []
  function bucket(month) {
    if (!sums.has(month)) sums.set(month, empty(month))
    return sums.get(month)
  }
  const paid = db.prepare(`SELECT subscriptionId,paymentDate,amount,currency FROM payments
    WHERE status='succeeded' AND paymentDate BETWEEN ? AND ? ORDER BY paymentDate`)
  for (const payment of paid.iterate(year > first.slice(0, 4) ? first + '-01' : year + '-01-01', today)) {
    const day = payment.paymentDate
    const amount = convert(payment.amount, payment.currency)
    bucket(day.slice(0, 7)).recorded += amount
    if (day.startsWith(month)) {
      events.push({ kind: 'recorded', day, amount, subscriptionId: payment.subscriptionId })
    }
  }
  const horizon = shift(first, 12) + '-01'
  const afterYear = String(Number(year) + 1) + '-01-01'
  let share = 0
  for (const { sub, kind, billingDate, day } of upcoming(
    db,
    today,
    horizon > afterYear ? horizon : afterYear,
  )) {
    const amount = convert(sub.amount, sub.currency)
    if (kind === 'renewal') bucket(day.slice(0, 7)).projected += amount
    if (kind === 'renewal' && day.startsWith(month)) share += amount / (sub.splitCount || 1)
    if (day.startsWith(month)) events.push({ subscriptionId: sub.id, kind, day, billingDate, amount })
  }
  const annual = empty(year)
  for (const b of sums.values())
    if (b.month.startsWith(year)) {
      annual.recorded += b.recorded
      annual.projected += b.projected
    }
  const saved = read(db, 'plannerBudget')
  // Estimate only the payments no longer expected in the same forecast window.
  // Retaining each due date also handles annual plans, trial periods and custom intervals.
  const potential = new Map()
  for (const { sub } of upcoming(db, today, horizon, true)) {
    const item = potential.get(sub.id) ?? { subscriptionId: sub.id, count: 0, amount: 0 }
    item.count++
    item.amount += convert(sub.amount, sub.currency)
    potential.set(sub.id, item)
  }
  const budget = saved
    ? {
        monthly: convert(saved.monthly, saved.currency),
        annual: convert(saved.annual, saved.currency),
      }
    : { monthly: 0, annual: 0 }
  return {
    today,
    currency,
    share,
    savings: [...potential.values()].sort((a, b) => b.amount - a.amount),
    budget,
    monthly: bucket(month),
    annual,
    feed: Boolean(read(db, 'calendarFeed')),
    events: events.sort((a, b) => a.day.localeCompare(b.day) || a.kind.localeCompare(b.kind)),
    months: Array.from({ length: 12 }, (_, i) => bucket(shift(first, i))),
  }
}

function escape(value) {
  return value
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&')
}

// RFC 5545 folds at 75 octets, counting the continuation space and preserving UTF-8 characters.
function fold(line) {
  if (Buffer.byteLength(line) <= 75) return line
  let size = 0,
    output = ''
  for (const char of line) {
    const width = Buffer.byteLength(char)
    if (size + width > 75) {
      output += '\r\n '
      size = 1
    }
    output += char
    size += width
  }
  return output
}

export function calendar(db, now = new Date()) {
  const settings = read(db, 'settings')
  const t = (en, zh, vi) => (settings.language === 'zh-CN' ? zh : settings.language === 'vi' ? vi : en)
  const { today } = clock(settings.timezone, now)
  const until = shift(today.slice(0, 7), 12) + '-01'
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//dsub//Planner//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:dsub',
  ]
  for (const { sub, kind, billingDate, day } of upcoming(db, today, until)) {
    const deadline = kind === 'deadline'
    const title = deadline ? t('Cancel by', '取消截止日', 'Hạn hủy') : t('Renewal', '续订', 'Gia hạn')
    const description =
      t('Renewal date ', '续订日期 ', 'Ngày gia hạn ') + billingDate + ' · ' + sub.currency + ' ' + sub.amount
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + kind + '-' + sub.id + '-' + billingDate + '@dsub.local',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + day.replaceAll('-', ''),
      'SUMMARY:' + escape(title + ' · ' + sub.name),
      'DESCRIPTION:' + escape(description),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    )
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

const digest = (token) => createHash('sha256').update(token).digest()
function sendCalendar(res, db) {
  res.set({
    'Content-Type': 'text/calendar; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Disposition': 'attachment; filename="dsub.ics"',
  })
  res.send(calendar(db))
}

// Only the read-only capability URL is available without an owner session.
export function calendarFeed(app, db) {
  app.get('/api/calendar/feed/:token.ics', (req, res) => {
    const stored = read(db, 'calendarFeed')
    if (!stored || !timingSafeEqual(digest(req.params.token), Buffer.from(stored, 'hex'))) {
      return res.status(404).end()
    }
    sendCalendar(res, db)
  })
}

export function calendarRoutes(app) {
  app.get('/api/calendar.ics', (req, res) => sendCalendar(res, req.db))
  app.get('/api/planner', (req, res) => res.json(plan(req.db, req.query.month)))
  app.put('/api/planner', (req, res) => {
    const { monthly, annual, currency } = req.body
    check(currency === read(req.db, 'settings').currency, 'Refresh your display currency before saving.', 409)
    check(
      [monthly, annual].every((n) => Number.isFinite(n) && n >= 0 && n <= 1e12),
      'Invalid budget.',
    )
    write(req.db, 'plannerBudget', { monthly, annual, currency })
    res.json({ monthly, annual })
  })
  app.post('/api/calendar/feed', (req, res) => {
    check(
      req.session.username && !req.session.member,
      'Create an owner account to share a private calendar.',
      403,
    )
    const token = randomBytes(32).toString('base64url')
    write(req.db, 'calendarFeed', digest(token).toString('hex'))
    res.json({ path: '/api/calendar/feed/' + token + '.ics' })
  })
  app.delete('/api/calendar/feed', (req, res) => {
    check(req.session.username && !req.session.member, 'Owner access required.', 403)
    req.db.prepare("DELETE FROM metadata WHERE key='calendarFeed'").run()
    res.json({ ok: true })
  })
}
