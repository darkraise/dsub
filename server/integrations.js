import { check, transaction } from './util.js'
import { keyring } from './secrets.js'

const endpoint = (value) => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.hash
}
const address = 'Enter a valid HTTP or HTTPS address.'
const token = (max) => (value) => value.length <= max && !/\s/.test(value)

// Connection settings for delivery channels and the rate provider. Names match the former
// environment variables. Secret values are write-only: the API reports only that they are saved.
export const fields = {
  EMAIL_HOST: { check: (v) => /^[A-Za-z0-9.-]{1,253}$/.test(v), error: 'Enter the SMTP server host name.' },
  EMAIL_PORT: {
    check: (v) => /^\d{1,5}$/.test(v) && +v >= 1 && +v <= 65535,
    error: 'Enter a port between 1 and 65535.',
  },
  EMAIL_SECURE: { check: (v) => v === 'true' || v === 'false', error: 'Invalid TLS setting.' },
  EMAIL_USER: { check: (v) => v.length <= 254, error: 'Use at most 254 characters for the username.' },
  EMAIL_PASSWORD: { secret: true, check: (v) => v.length <= 1024, error: 'The password is too long.' },
  EMAIL_FROM: { check: (v) => v.length <= 254, error: 'Use at most 254 characters for the sender.' },
  TELEGRAM_BOT_TOKEN: {
    secret: true,
    check: (v) => /^\d{1,20}:[A-Za-z0-9_-]{20,100}$/.test(v),
    error: 'Enter the bot token from BotFather.',
  },
  WEBHOOK_URL: { secret: true, check: (v) => v.length <= 2048 && endpoint(v), error: address },
  DISCORD_WEBHOOK_URL: { secret: true, check: (v) => v.length <= 2048 && endpoint(v), error: address },
  NTFY_URL: {
    secret: true,
    check: (v) => v.length <= 2048 && endpoint(v) && new URL(v).pathname !== '/',
    error: 'Enter the full ntfy topic address.',
  },
  NTFY_TOKEN: { secret: true, check: token(512), error: 'Enter the access token without spaces.' },
  GOTIFY_URL: { check: (v) => v.length <= 2048 && endpoint(v), error: address },
  GOTIFY_TOKEN: { secret: true, check: token(512), error: 'Enter the application token without spaces.' },
  TIANAPI_KEY: { secret: true, check: token(512), error: 'Enter the API key without spaces.' },
}
const names = Object.keys(fields)

export function integrations(app, db, env) {
  db.exec('CREATE TABLE IF NOT EXISTS credentials (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
  const keys = keyring(env)
  // Read by delivery and rate refresh at call time, so saved changes apply without a restart.
  const config = {}
  const unreadable = new Set()

  function load() {
    for (const name of names) delete config[name]
    unreadable.clear()
    for (const { name, value } of db.prepare('SELECT name, value FROM credentials').all()) {
      if (!Object.hasOwn(fields, name)) continue
      const plain = keys.decrypt(name, value)
      if (plain === null) unreadable.add(name)
      else config[name] = plain
    }
  }

  function store(patch) {
    const save = db.prepare('INSERT OR REPLACE INTO credentials VALUES (?, ?)')
    const remove = db.prepare('DELETE FROM credentials WHERE name = ?')
    for (const [name, value] of Object.entries(patch)) {
      if (value) save.run(name, keys.encrypt(name, value))
      else remove.run(name)
    }
    load()
  }

  // One-time move from the environment: later starts ignore these variables.
  const imported = db.prepare("SELECT 1 FROM metadata WHERE key = 'credentialsImported'").get()
  if (!imported) {
    const found = Object.fromEntries(names.filter((name) => env[name]?.trim()).map((n) => [n, env[n].trim()]))
    transaction(db, () => {
      store(found)
      db.prepare("INSERT INTO metadata VALUES ('credentialsImported', 'true')").run()
    })
    if (Object.keys(found).length) {
      console.log(
        `Saved ${Object.keys(found).join(', ')} from the environment to Settings. ` +
          'Later starts ignore these environment variables, so you can remove them.',
      )
    }
  } else load()

  function view() {
    return {
      fields: Object.fromEntries(
        names.map((name) => {
          const saved = Object.hasOwn(config, name)
          const state = { saved, unreadable: unreadable.has(name) }
          if (!fields[name].secret && saved) state.value = config[name]
          return [name, state]
        }),
      ),
      keySource: keys.source,
    }
  }

  function owner(req, _res, next) {
    check(
      req.session?.username && !req.session.member && req.db === db,
      'Create an owner account to manage connections.',
      403,
    )
    next()
  }
  app.get('/api/integrations', owner, (req, res) => res.json(view()))
  app.put('/api/integrations', owner, (req, res) => {
    const patch = {}
    for (const [name, value] of Object.entries(req.body)) {
      check(Object.hasOwn(fields, name), `Unknown connection setting: ${name}.`)
      check(value === null || typeof value === 'string', `Invalid connection setting: ${name}.`)
      const trimmed = (value ?? '').trim()
      check(!trimmed || fields[name].check(trimmed), fields[name].error, 400, 'INVALID_' + name)
      patch[name] = trimmed
    }
    transaction(db, () => store(patch))
    res.json(view())
  })

  return config
}
