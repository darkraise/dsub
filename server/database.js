import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { transaction, clock } from './util.js'
import { defaults } from './settings.js'

const schema = `
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL COLLATE NOCASE UNIQUE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS methods (
    id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL COLLATE NOCASE UNIQUE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, plan TEXT NOT NULL,
    amount REAL NOT NULL CHECK(amount >= 0), currency TEXT NOT NULL,
    billingCycle TEXT NOT NULL CHECK(billingCycle IN ('monthly','quarterly','semiannual','yearly')),
    startDate TEXT NOT NULL, nextBillingDate TEXT NOT NULL CHECK(nextBillingDate >= startDate),
    status TEXT NOT NULL CHECK(status IN ('active','trial','cancelled')),
    categoryId INTEGER NOT NULL REFERENCES categories(id),
    paymentMethodId INTEGER NOT NULL REFERENCES methods(id),
    renewalType TEXT NOT NULL CHECK(renewalType IN ('auto','manual')),
    revision INTEGER NOT NULL DEFAULT 1, cancelledAt TEXT,
    website TEXT NOT NULL, notes TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS due ON subscriptions(status,nextBillingDate);
  CREATE TABLE IF NOT EXISTS priceHistory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscriptionId INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    effectiveDate TEXT NOT NULL, amount REAL NOT NULL CHECK(amount>=0), currency TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS planPrices ON priceHistory(subscriptionId, id);
  CREATE TABLE IF NOT EXISTS renewalReceipts (
    subscriptionId INTEGER PRIMARY KEY REFERENCES subscriptions(id) ON DELETE CASCADE,
    expectedNextBillingDate TEXT NOT NULL,
    revision INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscriptionId INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    amount REAL NOT NULL CHECK(amount >= 0), currency TEXT NOT NULL,
    paymentDate TEXT NOT NULL,
    periodStart TEXT NOT NULL, periodEnd TEXT NOT NULL CHECK(periodEnd >= periodStart),
    status TEXT NOT NULL CHECK(status IN ('succeeded','failed','refunded')),
    revision INTEGER NOT NULL DEFAULT 1, categoryId INTEGER NOT NULL, paymentMethodId INTEGER NOT NULL,
    categoryLabel TEXT NOT NULL, paymentMethodLabel TEXT NOT NULL,
    notes TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS paid ON payments(subscriptionId,periodStart);
  CREATE INDEX IF NOT EXISTS byPaymentDate ON payments(paymentDate DESC,id DESC);
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    createdAt TEXT NOT NULL, channel TEXT NOT NULL, message TEXT NOT NULL,
    status TEXT NOT NULL, error TEXT, type TEXT NOT NULL, recipient TEXT NOT NULL,
    dedupKey TEXT, retryOf INTEGER, retriedBy INTEGER
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS delivered ON notifications(dedupKey) WHERE status = 'sent';
`

// Snapshot labels stay readable even after an unused category or method is renamed or deleted.
const snapshotQuery = `SELECT s.categoryId, s.paymentMethodId, c.label AS categoryLabel, m.label AS paymentMethodLabel
  FROM subscriptions s JOIN categories c ON c.id=s.categoryId JOIN methods m ON m.id=s.paymentMethodId`

export function paymentSnapshot(db, subscriptionId) {
  return db.prepare(snapshotQuery + ' WHERE s.id=?').get(subscriptionId)
}

function upgradeLedger(db) {
  const additions = {
    subscriptions: {
      revision: 'INTEGER NOT NULL DEFAULT 1',
      cancelledAt: 'TEXT',
      reminderDays: 'INTEGER',
      cancelNoticeDays: 'INTEGER NOT NULL DEFAULT 0',
      intervalUnit: 'TEXT',
      intervalCount: 'INTEGER NOT NULL DEFAULT 1',
      paused: 'INTEGER NOT NULL DEFAULT 0',
      splitCount: 'INTEGER NOT NULL DEFAULT 1',
    },
    payments: {
      verification: "TEXT NOT NULL DEFAULT 'unknown'",
      revision: 'INTEGER NOT NULL DEFAULT 1',
      categoryId: 'INTEGER',
      paymentMethodId: 'INTEGER',
      categoryLabel: 'TEXT',
      paymentMethodLabel: 'TEXT',
    },
    notifications: { retryOf: 'INTEGER', retriedBy: 'INTEGER' },
  }
  transaction(db, () => {
    let needsSnapshots = false
    for (const [table, columns] of Object.entries(additions)) {
      const existing = new Set(
        db
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .map((row) => row.name),
      )
      for (const [column, type] of Object.entries(columns)) {
        if (existing.has(column)) continue
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
        if (table === 'payments') needsSnapshots = true
      }
    }
    // Prior versions had no price timeline. Record the first observed price on upgrade.
    db.exec(`INSERT INTO priceHistory(subscriptionId,effectiveDate,amount,currency)
       SELECT id,date('now'),amount,currency FROM subscriptions s
       WHERE NOT EXISTS (SELECT 1 FROM priceHistory WHERE subscriptionId=s.id)`)
    // Existing ledgers did not store past method changes. Freeze the best information available once.
    if (needsSnapshots)
      db.exec(`UPDATE payments
      SET (categoryId, paymentMethodId, categoryLabel, paymentMethodLabel) =
        (${snapshotQuery} WHERE s.id=payments.subscriptionId)
      WHERE categoryId IS NULL OR paymentMethodId IS NULL OR categoryLabel IS NULL OR paymentMethodLabel IS NULL`)
  })
}

export function read(db, key) {
  return JSON.parse(db.prepare('SELECT value FROM metadata WHERE key=?').get(key)?.value ?? 'null')
}

export function write(db, key, value) {
  if (key === 'settings' && value.ratesUpdatedAt && value.ratesUpdatedAt !== read(db, key)?.ratesUpdatedAt) {
    const day = clock(value.timezone, new Date(value.ratesUpdatedAt)).today
    write(db, 'rateHistory', { ...read(db, 'rateHistory'), [day]: value.rates })
  }
  db.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)').run(key, JSON.stringify(value))
}

export function openDatabase(path, env = {}, sample = null) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(schema)
  upgradeLedger(db)
  const saved = read(db, 'settings')
  if (saved) {
    const baseline = defaults(env)
    if (Object.keys(baseline).some((key) => !Object.hasOwn(saved, key))) {
      write(db, 'settings', { ...baseline, ...saved })
    }
  } else {
    transaction(db, () => {
      write(db, 'settings', defaults(env))
      if (sample) {
        for (const table of ['categories', 'methods', 'subscriptions', 'payments']) {
          for (const row of sample[table])
            insert(db, table, table === 'payments' ? { ...row, verification: 'confirmed' } : row)
        }
      } else {
        for (const label of [
          'Entertainment',
          'Music',
          'Software',
          'Cloud storage',
          'News',
          'Games',
          'Productivity',
          'Education',
          'Finance',
          'Other',
        ])
          insert(db, 'categories', { label })
        for (const label of [
          'Credit card',
          'Debit card',
          'PayPal',
          'Apple Pay',
          'Google Pay',
          'Bank transfer',
          'Cryptocurrency',
          'Other',
        ])
          insert(db, 'methods', { label })
      }
    })
  }
  return db
}

// Table names and field names come exclusively from server declarations.
export function insert(db, table, record) {
  if (table === 'payments' && record.categoryId == null) {
    record = { ...record, ...paymentSnapshot(db, record.subscriptionId) }
  }
  if (table === 'payments' || table === 'subscriptions') record = { revision: 1, ...record }
  if (table === 'subscriptions') record = { cancelledAt: null, ...record }
  const keys = Object.keys(record)
  const { lastInsertRowid } = db
    .prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...Object.values(record))
  if (table === 'subscriptions')
    insert(db, 'priceHistory', {
      subscriptionId: lastInsertRowid,
      effectiveDate: record.startDate,
      amount: record.amount,
      currency: record.currency,
    })
  return { ...record, id: lastInsertRowid }
}

export function histories(db) {
  return {
    priceHistory: db.prepare('SELECT * FROM priceHistory ORDER BY id DESC').all(),
    rateHistory: read(db, 'rateHistory') || {},
  }
}

export function state(db, configured) {
  return {
    ...histories(db),
    categories: db.prepare('SELECT * FROM categories ORDER BY id').all(),
    methods: db.prepare('SELECT * FROM methods ORDER BY id').all(),
    subscriptions: db.prepare('SELECT * FROM subscriptions ORDER BY id').all(),
    payments: db.prepare('SELECT * FROM payments ORDER BY paymentDate DESC, id DESC').all(),
    notifications: db
      .prepare(
        `SELECT id,createdAt,channel,message,status,error,type,recipient,retryOf,retriedBy
      FROM notifications ORDER BY id DESC`,
      )
      .all(),
    settings: read(db, 'settings'),
    configured,
  }
}
