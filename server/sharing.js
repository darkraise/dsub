import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { check, identifier, text } from './util.js'

export function visibleSettings(session, settings) {
  return session?.member ? { ...settings, email: '', chatId: '' } : settings
}

export function sharing(app, db, { password, limit, digest }) {
  db.exec(`CREATE TABLE IF NOT EXISTS accessKeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL
  ) STRICT`)

  app.get('/api/v1/:resource', (req, res) => {
    const token = /^Bearer (dsub_[\w-]{43})$/.exec(req.get('Authorization') || '')?.[1]
    check(
      token &&
        db.prepare('SELECT 1 FROM accessKeys WHERE hash=? AND expires>?').get(digest(token), Date.now()),
      'API key required.',
      401,
    )
    const resource = req.params.resource
    check(
      ['categories', 'methods', 'payments', 'subscriptions', 'priceHistory'].includes(resource),
      'Unknown resource.',
      404,
    )
    const cursor = req.query.after === undefined ? 0 : identifier(Number(req.query.after))
    const items = db.prepare(`SELECT * FROM ${resource} WHERE id>? ORDER BY id LIMIT 501`).all(cursor)
    const next = items.length > 500 ? items[499].id : null
    if (next) items.pop()
    res.json({ items, next })
  })
  app.use('/api/sharing', (req, res, next) => {
    check(req.session.username && !req.session.member, 'Owner access required.', 403)
    next()
  })
  app.get('/api/sharing', (req, res) =>
    res.json({
      members: db.prepare('SELECT id,username FROM members ORDER BY username').all(),
      keys: db.prepare('SELECT id,label,expires FROM accessKeys ORDER BY id DESC').all(),
    }),
  )
  app.post('/api/sharing/members', limit, async (req, res) => {
    const name = text(req.body.username, 64)
    check(
      !db
        .prepare(
          'SELECT 1 FROM owner WHERE username=? COLLATE NOCASE UNION ALL SELECT 1 FROM members WHERE username=?',
        )
        .get(name, name),
      'Choose a different username.',
      409,
    )
    const hash = await bcrypt.hash(password(req.body.password), 12)
    db.prepare('INSERT INTO members (username,hash) VALUES (?,?)').run(name, hash)
    res.status(201).json({ ok: true })
  })
  app.post('/api/sharing/keys', (req, res) => {
    const token = 'dsub_' + randomBytes(32).toString('base64url')
    db.prepare('INSERT INTO accessKeys(label,hash,expires) VALUES (?,?,?)').run(
      text(req.body.label, 64),
      digest(token),
      Date.now() + 90 * 86400000,
    )
    res.status(201).json({ token })
  })
  for (const [kind, table] of [
    ['members', 'members'],
    ['keys', 'accessKeys'],
  ]) {
    app.delete('/api/sharing/' + kind + '/:id', (req, res) => {
      db.prepare('DELETE FROM ' + table + ' WHERE id=?').run(identifier(Number(req.params.id)))
      res.json({ ok: true })
    })
  }

  // Household editors share records, currency and budgets. Only the owner manages sharing and deliveries.
  app.use('/api', (req, res, next) => {
    if (req.session.member) {
      const path = req.path
      const allowed = {
        GET: /^\/(state|ledger|planner|calendar\.ics)$/,
        POST: /^\/(password|import|uploads|rates|subscriptions\/\d+\/renew|subscriptions|payments|methods|categories)$/,
        PUT: /^\/(planner|settings|uploads\/[\w-]+|(subscriptions|payments|methods|categories)\/\d+)$/,
        DELETE: /^\/(uploads\/[\w-]+|(subscriptions|payments|methods|categories)\/\d+)$/,
      }
      check(allowed[req.method]?.test(path), 'Owner access required.', 403)
      if (path === '/settings')
        check(
          Object.keys(req.body).every((k) =>
            ['currency', 'theme', 'language', 'rates', 'showOriginal', 'autoRates'].includes(k),
          ),
          'Owner access required.',
          403,
        )
    }
    next()
  })
}
