import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { check, text, transaction } from './util.js'
import { sharing } from './sharing.js'

const lifetime = 7 * 24 * 3600 * 1000
const digest = (value) => createHash('sha256').update(value).digest('hex')

function password(value) {
  check(
    typeof value === 'string' && value.length >= 8 && Buffer.byteLength(value) <= 72,
    'Use at least 8 characters and at most 72 bytes for the password.',
  )
  return value
}

export function authentication(app, db, sampleDb, env) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS owner (
      id INTEGER PRIMARY KEY CHECK(id = 1), username TEXT NOT NULL, hash TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,username TEXT NOT NULL COLLATE NOCASE UNIQUE, hash TEXT NOT NULL
    ) STRICT;
  `)
  if (
    !db
      .prepare('PRAGMA table_info(sessions)')
      .all()
      .some((c) => c.name === 'memberId')
  )
    db.exec('ALTER TABLE sessions ADD COLUMN memberId INTEGER REFERENCES members(id) ON DELETE CASCADE')
  const owner = () => db.prepare('SELECT username, hash FROM owner').get()
  const memberById = (id) => db.prepare('SELECT * FROM members WHERE id=?').get(id)
  const register = (name, hash) => {
    check(!owner(), 'The owner account already exists.', 409)
    db.prepare('INSERT INTO owner VALUES (1, ?, ?)').run(text(name, 64), hash)
  }
  if (!owner() && (env.ADMIN_PASSWORD || env.ADMIN_PASSWORD_HASH)) {
    const hash = env.ADMIN_PASSWORD_HASH || bcrypt.hashSync(password(env.ADMIN_PASSWORD), 12)
    check(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash), 'Invalid bcrypt hash.')
    register(env.ADMIN_USERNAME || 'admin', hash)
  }

  // Secure follows the request: HTTPS directly, or X-Forwarded-Proto from a trusted proxy.
  const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', path: '/', secure: req.secure })
  function issueSession(req, res, memberId = null) {
    const token = randomBytes(32).toString('hex')
    db.prepare('DELETE FROM sessions WHERE id = ? OR expires <= ?').run(req.sessionId, Date.now())
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), Date.now() + lifetime, memberId)
    res.cookie('dsub', token, { ...cookieOptions(req), maxAge: lifetime })
    res.json({
      setup: false,
      ...(memberId
        ? { username: memberById(memberId).username, member: true }
        : { username: owner().username }),
    })
  }

  app.use('/api', (req, res, next) => {
    const token = /(?:^|;\s*)dsub=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1]
    req.sessionId = digest(token || '')
    const account = owner()
    const loggedIn =
      token &&
      db.prepare('SELECT memberId FROM sessions WHERE id = ? AND expires > ?').get(req.sessionId, Date.now())
    req.memberId = loggedIn?.memberId
    req.session = req.memberId
      ? { setup: false, username: memberById(req.memberId).username, member: true }
      : { setup: !account, username: loggedIn ? account?.username : null }
    next()
  })

  // Put an upper bound on the number of expensive bcrypt operations for a single IP.
  const attempts = new Map()
  function limit(req, res, next) {
    const now = Date.now()
    for (const [ip, slot] of attempts) if (slot.expires <= now) attempts.delete(ip)
    const slot = attempts.get(req.ip) || { count: 0, expires: now + 60_000 }
    check(++slot.count <= 10, 'Too many attempts. Try again in one minute.', 429)
    attempts.set(req.ip, slot)
    next()
  }

  app.get('/api/session', (req, res) => res.json(req.session))
  app.post('/api/setup', limit, async (req, res) => {
    check(req.session.setup, 'The owner account already exists.', 409)
    const { username, password: input } = req.body
    const hash = await bcrypt.hash(password(input), 12)
    register(username, hash)
    issueSession(req, res)
  })
  app.post('/api/login', limit, async (req, res) => {
    const { username, password: input } = req.body
    const primary = owner()
    const name = text(username, 64)
    const account =
      primary &&
      (primary.username === name ? primary : db.prepare('SELECT * FROM members WHERE username=?').get(name))
    const valid =
      account &&
      typeof input === 'string' &&
      Buffer.byteLength(input) <= 72 &&
      (await bcrypt.compare(input, account.hash))
    check(
      valid && account.hash === (account.id ? memberById(account.id) : owner())?.hash,
      'Incorrect username or password.',
      401,
    )
    attempts.delete(req.ip)
    issueSession(req, res, account.id)
  })
  app.post('/api/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId)
    res.clearCookie('dsub', cookieOptions(req))
    res.json({ setup: req.session.setup, username: null })
  })

  sharing(app, db, { password, limit, digest })
  app.use('/api', (req, res, next) => {
    check(req.session.setup || req.session.username, 'Please sign in.', 401)
    req.db = req.session.setup ? sampleDb() : db
    next()
  })
  app.post('/api/password', limit, async (req, res) => {
    check(req.session.username, 'Set up your account first.', 403)
    const { currentPassword, newPassword } = req.body
    const account = req.memberId ? memberById(req.memberId) : owner()
    check(
      typeof currentPassword === 'string' &&
        Buffer.byteLength(currentPassword) <= 72 &&
        (await bcrypt.compare(currentPassword, account.hash)),
      'Current password is incorrect.',
    )
    const hash = await bcrypt.hash(password(newPassword), 12)
    transaction(db, () => {
      check(
        db
          .prepare(
            req.memberId
              ? 'UPDATE members SET hash=? WHERE hash=? AND id=?'
              : 'UPDATE owner SET hash=? WHERE hash=? AND id=?',
          )
          .run(hash, account.hash, req.memberId || 1).changes,
        'Password has already changed.',
        409,
      )
      db.prepare('DELETE FROM sessions WHERE memberId IS ?').run(req.memberId ?? null)
    })
    issueSession(req, res, req.memberId)
  })
  return owner
}
