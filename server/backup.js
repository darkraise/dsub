import { createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { channels, defaults, settings, currencies } from './settings.js'
import { check, choice, ClientError, date, identifier, transaction } from './util.js'

const maxBytes = 128 * 1024 * 1024
const format = 0x44535542 // DSUB
// Never copy owner credentials, active sessions or private calendar-feed tokens.
const keys = [
  'settings',
  'plannerBudget',
  'rateHistory',
  'dueToday',
  'expirations',
  'ratesChecked',
  'remindersChecked',
]
const tables = [
  'metadata',
  'categories',
  'methods',
  'subscriptions',
  'payments',
  'priceHistory',
  'renewalReceipts',
  'notifications',
  'notificationDeliveries',
]
const keyList = keys.map((key) => `'${key}'`).join(',')

function withTempFile(task) {
  const dir = mkdtempSync(join(tmpdir(), 'dsub-snapshot-'))
  try {
    return task(join(dir, 'workspace.sqlite'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function layout(db) {
  return tables
    .map((name) => {
      // Older workspaces may have columns added by migrations in another order.
      const fields = db
        .prepare(`PRAGMA main.table_info("${name}")`)
        .all()
        .sort((a, b) => (a.name < b.name ? -1 : 1))
      const columns = fields.map((f) => `"${f.name}"`).join(',')
      const schema = `"${name}" (${fields.map((f) => `"${f.name}" ${f.type}`).join(',')}) STRICT`
      return { name, columns, schema, fields, where: name === 'metadata' ? ` WHERE key IN (${keyList})` : '' }
    })
    .filter((table) => table.fields.length)
}

function download(db) {
  return withTempFile((path) => {
    const spec = layout(db)
    db.prepare('ATTACH DATABASE ? AS snapshot').run(path)
    try {
      transaction(db, () => {
        db.exec(`PRAGMA snapshot.application_id=${format}; PRAGMA snapshot.user_version=1;`)
        for (const { name, columns, schema, where } of spec) {
          db.exec(`CREATE TABLE snapshot.${schema};
            INSERT INTO snapshot."${name}" SELECT ${columns} FROM main."${name}"${where};`)
        }
      })
    } finally {
      db.exec('DETACH DATABASE snapshot')
    }
    check(
      statSync(path).size <= maxBytes,
      'Snapshot exceeds 128 MiB. Back up the database on the server.',
      413,
    )
    return readFileSync(path)
  })
}

function range(n, min, max) {
  check(Number.isInteger(n) && n >= min && n <= max, 'Invalid number.')
}

function validate(name, row) {
  if ('id' in row) identifier(row.id)
  if ('revision' in row) identifier(row.revision)
  if ('subscriptionId' in row) identifier(row.subscriptionId)
  if (row.currency != null) check(currencies.includes(row.currency), 'Invalid currency.')
  if (row.amount != null)
    check(Number.isFinite(row.amount) && row.amount >= 0 && row.amount <= 1e12, 'Invalid amount.')
  if (name === 'metadata') {
    const parsed = JSON.parse(row.value)
    check(keys.includes(row.key), 'Unknown preference.')
    if (row.key === 'settings') {
      const clean = settings(defaults({}), parsed)
      check(
        parsed.ratesUpdatedAt === null || Number.isFinite(Date.parse(parsed.ratesUpdatedAt)),
        'Invalid rate date.',
      )
      row.value = JSON.stringify({ ...clean, ratesUpdatedAt: parsed.ratesUpdatedAt })
    }
    if (row.key === 'dueToday') {
      date(parsed.day)
      check(Array.isArray(parsed.ids) && parsed.ids.every(identifier), 'Invalid renewal data.')
    }
    if (row.key === 'expirations')
      check(
        Array.isArray(parsed) && parsed.every((item) => identifier(item.id) && date(item.day)),
        'Invalid expirations.',
      )
    if (row.key === 'remindersChecked' || row.key === 'ratesChecked') date(parsed)
    if (row.key === 'plannerBudget') {
      choice(parsed.currency, currencies)
      check(
        [parsed.monthly, parsed.annual].every((n) => Number.isFinite(n) && n >= 0 && n <= 1e12),
        'Invalid budget.',
      )
    }
    if (row.key === 'rateHistory') {
      check(parsed && typeof parsed === 'object' && !Array.isArray(parsed), 'Invalid rate history.')
      for (const [day, rates] of Object.entries(parsed)) {
        date(day)
        check(
          rates.USD === 1 &&
            currencies.every((c) => Number.isFinite(rates[c]) && rates[c] > 0 && rates[c] <= 1e9),
          'Invalid exchange rates.',
        )
      }
    }
  }
  if (name === 'subscriptions') {
    choice(row.intervalUnit, [null, 'day', 'month'])
    range(row.intervalCount, 1, 365)
    range(row.paused, 0, 1)
    range(row.splitCount, 1, 100)
    if (row.reminderDays != null) range(row.reminderDays, 0, 365)
    range(row.cancelNoticeDays, 0, 365)
    check(
      !row.website || (/^https?:\/\//i.test(row.website) && URL.canParse(row.website)),
      'Invalid website.',
    )
    check(date(row.startDate) <= date(row.nextBillingDate), 'Invalid billing period.')
    if (row.cancelledAt) date(row.cancelledAt)
  }
  if (name === 'payments') {
    choice(row.verification, ['confirmed', 'assumed', 'unknown'])
    date(row.paymentDate)
    check(date(row.periodStart) <= date(row.periodEnd), 'Invalid payment period.')
  }
  if (name === 'priceHistory') date(row.effectiveDate)
  if (name === 'renewalReceipts') date(row.expectedNextBillingDate)
  if (name === 'notifications') {
    check(Number.isFinite(Date.parse(row.createdAt)), 'Invalid notification time.')
    choice(row.type, ['test', 'reminder', 'renewal', 'expiration', 'change', 'failure', 'deadline'])
    check(channels.includes(row.channel) && ['sent', 'failed'].includes(row.status), 'Invalid delivery.')
  }
}

function restore(db, bytes, commit) {
  check(
    Buffer.isBuffer(bytes) && bytes.length >= 512 && bytes.subarray(0, 16).toString() === 'SQLite format 3\0',
    'Choose a dsub SQLite backup.',
    400,
    'INVALID_BACKUP',
  )
  return withTempFile((path) => {
    writeFileSync(path, bytes, { mode: 0o600 })
    let source
    try {
      source = new DatabaseSync(path, { readOnly: true, allowExtension: false })
      source.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
      const spec = layout(db)
      const entries = source.prepare('SELECT name,sql FROM sqlite_schema').all()
      // Only accept our inert, strict data tables. Never execute SQL from the upload.
      check(
        source.prepare('PRAGMA application_id').get().application_id === format &&
          source.prepare('PRAGMA user_version').get().user_version === 1 &&
          entries.length === spec.length &&
          spec.every((table) =>
            entries.some(
              (entry) => entry.name === table.name && entry.sql === 'CREATE TABLE ' + table.schema,
            ),
          ),
        'Choose a dsub backup from this version.',
        400,
        'INVALID_BACKUP',
      )
      check(source.prepare('PRAGMA integrity_check(1)').get().integrity_check === 'ok', 'Backup is damaged.')
      const result = {}
      // Run the full import even for previews, rolling back its savepoint to
      // check uniqueness, references and all existing database constraints.
      transaction(db, () => {
        db.exec('SAVEPOINT restore_preview')
        db.exec("DELETE FROM metadata WHERE key='calendarFeed'")
        for (const { name, where } of [...spec].reverse()) db.exec(`DELETE FROM "${name}"${where}`)
        for (const { name, columns, fields } of spec) {
          const insert = db.prepare(
            `INSERT INTO "${name}" (${columns}) VALUES (${fields.map(() => '?').join(',')})`,
          )
          result[name] = 0
          for (const row of source.prepare(`SELECT ${columns} FROM "${name}"`).iterate()) {
            validate(name, row)
            insert.run(...fields.map((f) => row[f.name]))
            result[name]++
          }
        }
        check(db.prepare("SELECT 1 FROM metadata WHERE key='settings'").get(), 'Missing settings.')
        if (!commit) db.exec('ROLLBACK TO restore_preview')
        db.exec('RELEASE restore_preview')
      })
      return result
    } catch {
      throw new ClientError(
        'Invalid or incompatible dsub backup. Data was not replaced.',
        400,
        'INVALID_BACKUP',
      )
    } finally {
      source?.close()
    }
  })
}

export function backupRoutes(app, db, files) {
  const secret = randomBytes(32)
  function previewKey(req, bytes) {
    const revision = db
      .prepare('SELECT total_changes() AS revision, data_version FROM pragma_data_version')
      .get()
    return createHmac('sha256', secret)
      .update(req.sessionId)
      .update(JSON.stringify(revision))
      .update(bytes)
      .digest('hex')
  }
  const owner = (req, res, next) => {
    check(
      req.session?.username && !req.session.member && req.db === db,
      'Create an owner account to manage backups.',
      403,
    )
    next()
  }
  app.get('/api/backup', owner, (req, res) => {
    const bytes = download(db)
    res
      .attachment('dsub-' + new Date().toISOString().slice(0, 10) + '.sqlite')
      .type('application/vnd.sqlite3')
      .send(bytes)
  })
  // The backup arrives as a chunked upload. Preview keeps it so the restore needs no second upload.
  app.post('/api/restore/preview', owner, (req, res) => {
    const bytes = files.take(req, req.body.upload, 'restore', true)
    const counts = restore(db, bytes, false)
    res.json({ counts, preview: previewKey(req, bytes) })
  })
  app.post('/api/restore', owner, (req, res) => {
    check(req.get('X-Dsub-Confirm') === 'RESTORE', 'Confirm the restore first.', 400)
    const bytes = files.take(req, req.body.upload, 'restore', true)
    check(
      req.get('X-Dsub-Preview') === previewKey(req, bytes),
      'Workspace or backup changed. Preview again.',
      409,
      'BACKUP_CHANGED',
    )
    const counts = restore(db, bytes, true)
    files.discard(req.body.upload)
    res.json({ counts })
  })
}
