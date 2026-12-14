import { randomUUID } from 'node:crypto'
import { read, histories } from './database.js'
import { clock, check, date, identifier } from './util.js'

// Each workspace has one SQLite connection. Track ledger changes separately so
// editing preferences or a reminder never invalidates a loaded payment history.
const connections = new WeakMap()
function revisions(db) {
  if (!connections.has(db)) {
    db.exec('CREATE TEMP TABLE ledgerVersion (v INTEGER); INSERT INTO ledgerVersion VALUES (0)')
    for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
      db.exec(`CREATE TEMP TRIGGER payment_${event} AFTER ${event} ON main.payments
        BEGIN UPDATE ledgerVersion SET v=v+1; END`)
    }
    connections.set(db, randomUUID())
  }
  const { v, changes, external } = db
    .prepare(
      'SELECT v, total_changes() AS changes, data_version AS external FROM ledgerVersion, pragma_data_version',
    )
    .get()
  const prefix = connections.get(db) + '-' + external + '-'
  return { ledgerVersion: prefix + v, version: prefix + changes }
}

export function overview(db, configured, query) {
  const settings = read(db, 'settings')
  const { today } = clock(settings.timezone)
  const { version, ledgerVersion } = revisions(db)
  const history = query.history === '1'
  const token = version + '-' + today + '-' + Number(history)
  if (token === query.token) return { unchanged: true }
  return {
    token,
    ledgerVersion,
    ...histories(db),
    history,
    configured,
    settings,
    categories: db.prepare('SELECT * FROM categories ORDER BY id').all(),
    methods: db.prepare('SELECT * FROM methods ORDER BY id').all(),
    subscriptions: db.prepare('SELECT * FROM subscriptions ORDER BY id').all(),
    notifications: db
      .prepare(
        `SELECT id,createdAt,channel,message,status,error,type,recipient,retryOf,retriedBy
      FROM notifications ORDER BY id DESC LIMIT ?`,
      )
      .all(history ? -1 : 1),
    recent: db
      .prepare(
        `SELECT * FROM payments WHERE status='succeeded' AND paymentDate<=?
      ORDER BY paymentDate DESC,id DESC LIMIT 5`,
      )
      .all(today),
    totals: db
      .prepare(
        `SELECT substr(paymentDate,1,7) AS month,currency,sum(amount) AS amount,
      sum(CASE WHEN verification='confirmed' THEN 0 ELSE amount END) AS unconfirmed FROM payments
      WHERE status='succeeded' AND paymentDate BETWEEN date(?, 'start of month', '-11 months') AND ?
      GROUP BY month, currency`,
      )
      .all(today, today),
  }
}

export function paymentPage(db, query) {
  const { ledgerVersion } = revisions(db)
  check(ledgerVersion === query.version, 'Payments changed. Refresh to continue.', 409, 'LEDGER_CHANGED')
  const args = []
  const conditions = []
  if (query.subscriptionId) {
    conditions.push('subscriptionId=?')
    args.push(identifier(Number(query.subscriptionId)))
  }
  if (query.before) {
    conditions.push('(paymentDate,id) < (?,?)')
    args.push(date(query.before), identifier(Number(query.id)))
  }
  const limit = 2000
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
  const payments = db
    .prepare(`SELECT * FROM payments ${where} ORDER BY paymentDate DESC,id DESC LIMIT ?`)
    .all(...args, limit + 1)
  const more = payments.length > limit
  if (more) payments.pop()
  return { payments, more }
}
