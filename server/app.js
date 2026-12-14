import express from 'express'
import compression from 'compression'
import { overview, paymentPage } from './workspace.js'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { authentication } from './auth.js'
import { visibleSettings } from './sharing.js'
import { openDatabase, read, state, write } from './database.js'
import { ledgerRoutes } from './ledger.js'
import { calendarRoutes, calendarFeed } from './calendar.js'
import { backupRoutes } from './backup.js'
import { integrations } from './integrations.js'
import { uploads } from './uploads.js'
import { configured, scheduler } from './notifications.js'
import { sample } from './sample.js'
import { settings } from './settings.js'
import { telegramRoutes } from './telegram.js'
import { check, ClientError, clock } from './util.js'

export function createApp(env = process.env, services) {
  const db = openDatabase(env.DATABASE_PATH || 'data/dsub.sqlite')
  let demo
  const sampleDb = () => (demo ??= openDatabase(':memory:', sample(clock().today)))
  const app = express()
  app.disable('x-powered-by')
  // Behind a reverse proxy, client addresses (used by the login limit) come from X-Forwarded-For.
  const trust = env.TRUST_PROXY?.trim()
  if (trust && trust !== 'false') app.set('trust proxy', /^\d+$/.test(trust) ? Number(trust) : trust)
  app.use(compression())
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('X-Frame-Options', 'DENY')
    next()
  })
  app.get('/health', (req, res) => res.json({ ok: !!db.prepare('SELECT 1').get() }))
  app.use('/api', express.json({ limit: '5mb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const origin = req.get('Origin')
    if (origin) {
      check(URL.canParse(origin) && new URL(origin).host === req.get('Host'), 'Invalid request origin.', 403)
    }
    req.body ??= {}
    check(typeof req.body === 'object' && !Array.isArray(req.body), 'Expected a JSON object.')
    next()
  })
  calendarFeed(app, db)
  const owner = authentication(app, db, sampleDb, env)
  // Delivery and rate settings saved under Settings. Only infrastructure stays in the environment.
  const config = integrations(app, db, env)
  const files = uploads(app, db)
  telegramRoutes(app, config)
  const jobs = scheduler(db, config, services)
  calendarRoutes(app)
  backupRoutes(app, db, files)
  app.get('/api/state', (req, res) => {
    const ready = configured(req.db === db ? config : {})
    const result = req.query.view === 'overview' ? overview(req.db, ready, req.query) : state(req.db, ready)
    if (req.session.member && !result.unchanged) {
      result.notifications = []
      result.settings = visibleSettings(req.session, result.settings)
    }
    res.json(result)
  })
  app.get('/api/ledger', (req, res) => res.json(paymentPage(req.db, req.query)))
  app.put('/api/settings', ({ db, body, session }, res) => {
    const updated = settings(read(db, 'settings'), body)
    write(db, 'settings', updated)
    res.json(visibleSettings(session, updated))
  })
  ledgerRoutes(
    app,
    (workspace, type, sub) => {
      jobs.onEvent(workspace, type, sub).catch(() => console.error('Could not record notification.'))
    },
    files,
  )
  jobs.routes(app)
  app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }))

  const dist = resolve(import.meta.dirname, '../dist')
  app.use('/assets', express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(dist))
  app.get('/{*path}', (req, res, next) => {
    const index = resolve(dist, 'index.html')
    if (req.accepts('html') && existsSync(index)) return res.sendFile(index)
    next()
  })

  app.use((err, req, res, next) => {
    if (err instanceof ClientError) return res.status(err.status).json({ error: err.message, code: err.code })
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' })
    if (err.type === 'entity.too.large')
      return res
        .status(413)
        .json(
          req.path.startsWith('/api/uploads/')
            ? { error: 'The chunk exceeds the upload chunk size.', code: 'CHUNK_TOO_LARGE' }
            : { error: 'Maximum upload size is 5 MB.' },
        )
    if (err.errcode === 787) {
      return res.status(409).json({
        error:
          req.method === 'DELETE'
            ? 'This option is in use. Reassign its subscriptions first.'
            : 'The referenced record could not be found.',
      })
    }
    if (err.errcode === 2067) return res.status(409).json({ error: 'That label is already in use.' })
    console.error(err)
    res.status(500).json({ error: 'Could not complete the request.' })
  })

  return {
    app,
    tick: (now) => (owner() ? jobs.tick(now) : Promise.resolve()),
    async close() {
      await jobs.drain()
      db.close()
      demo?.close()
    },
  }
}
