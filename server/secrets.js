import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Saved credentials are encrypted with AES-256-GCM. The key comes from DSUB_SECRET_KEY or,
// when it is unset, from a generated secret.key next to the database. A copy of the database
// alone (backup.sh, a leaked file) then does not reveal tokens or passwords.
export function keyring(env) {
  let secret = env.DSUB_SECRET_KEY?.trim()
  let source = 'env'
  if (secret) {
    if (secret.length < 16) throw new Error('DSUB_SECRET_KEY must contain at least 16 characters.')
  } else if (!env.DATABASE_PATH || env.DATABASE_PATH === ':memory:') {
    secret = randomBytes(32).toString('base64url')
    source = 'memory'
  } else {
    const path = join(dirname(env.DATABASE_PATH), 'secret.key')
    source = 'file'
    try {
      secret = readFileSync(path, 'utf8').trim()
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      secret = randomBytes(32).toString('base64url')
      writeFileSync(path, secret + '\n', { mode: 0o600, flag: 'wx' })
      console.log(`Generated ${path} to encrypt saved credentials. Keep it with the data directory.`)
    }
  }
  const key = Buffer.from(hkdfSync('sha256', secret, 'dsub', 'credentials v1', 32))
  return {
    source,
    encrypt(name, value) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(name))
      const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return 'v1:' + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
    },
    // Returns null when the value was written with another key or is damaged.
    decrypt(name, stored) {
      try {
        const bytes = Buffer.from(stored.slice(3), 'base64')
        const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)).setAAD(Buffer.from(name))
        decipher.setAuthTag(bytes.subarray(12, 28))
        return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
      } catch {
        return null
      }
    },
  }
}
