import { randomBytes } from 'node:crypto'
import express from 'express'
import { read } from './database.js'
import { check } from './util.js'

const MiB = 1024 * 1024
// Largest file each consumer accepts.
export const uploadLimits = { restore: 128 * MiB, import: 5 * MiB }
const idle = 30 * 60 * 1000
const pendingLimit = 512 * MiB

// Files are sent in chunks no larger than the owner's upload chunk size, so each request stays
// under the reverse proxy's body limit. Chunks are held in memory until the consumer takes them.
export function uploads(app, db) {
  const active = new Map()

  function sweep(now = Date.now()) {
    for (const [id, upload] of active) if (upload.touched + idle <= now) active.delete(id)
  }
  function find(req, id, kind) {
    sweep()
    const upload = typeof id === 'string' ? active.get(id) : undefined
    check(
      upload && upload.session === req.sessionId && upload.db === req.db && (!kind || upload.kind === kind),
      'The upload expired. Choose the file again.',
      410,
      'UPLOAD_EXPIRED',
    )
    upload.touched = Date.now()
    return upload
  }

  app.post('/api/uploads', (req, res) => {
    sweep()
    const { kind, size } = req.body
    check(Object.hasOwn(uploadLimits, kind), 'Unknown upload type.')
    if (kind === 'restore') {
      check(
        req.session?.username && !req.session.member && req.db === db,
        'Create an owner account to manage backups.',
        403,
      )
    }
    check(
      Number.isSafeInteger(size) && size > 0 && size <= uploadLimits[kind],
      `The file exceeds ${uploadLimits[kind] / MiB} MiB.`,
      413,
      'UPLOAD_TOO_LARGE',
    )
    // A new upload replaces this session's earlier one of the same kind.
    for (const [id, upload] of active) {
      if (upload.session === req.sessionId && upload.kind === kind) active.delete(id)
    }
    const pending = [...active.values()].reduce((sum, upload) => sum + upload.size, 0)
    check(pending + size <= pendingLimit, 'The server is busy with other uploads. Try again shortly.', 503)
    const chunkSize = read(db, 'settings').uploadChunkMiB * MiB
    const id = randomBytes(18).toString('base64url')
    active.set(id, {
      kind,
      size,
      chunkSize,
      session: req.sessionId,
      db: req.db,
      chunks: [],
      received: 0,
      touched: Date.now(),
    })
    res.status(201).json({ id, chunkSize })
  })

  app.put('/api/uploads/:id', (req, res, next) => {
    const upload = find(req, req.params.id)
    express.raw({ type: 'application/octet-stream', limit: upload.chunkSize, inflate: false })(
      req,
      res,
      (err) => {
        try {
          if (err) throw err
          const offset = Number(req.query.offset)
          check(Buffer.isBuffer(req.body) && req.body.length > 0, 'Send the chunk as binary data.')
          // A retried or out-of-order chunk reports where to continue.
          if (offset !== upload.received) {
            return res
              .status(409)
              .json({
                error: 'Resume from the received size.',
                code: 'UPLOAD_OFFSET',
                received: upload.received,
              })
          }
          check(upload.received + req.body.length <= upload.size, 'The file is larger than announced.')
          upload.chunks.push(req.body)
          upload.received += req.body.length
          res.json({ received: upload.received })
        } catch (error) {
          next(error)
        }
      },
    )
  })

  app.delete('/api/uploads/:id', (req, res) => {
    const upload = active.get(req.params.id)
    if (upload && upload.session === req.sessionId) active.delete(req.params.id)
    res.json({ ok: true })
  })

  return {
    // The complete file of a finished upload. Keep it for another step, or discard it.
    take(req, id, kind, keep = false) {
      const upload = find(req, id, kind)
      check(
        upload.received === upload.size,
        'The upload is incomplete. Choose the file again.',
        409,
        'UPLOAD_INCOMPLETE',
      )
      if (!keep) active.delete(id)
      return Buffer.concat(upload.chunks, upload.size)
    },
    discard(id) {
      active.delete(id)
    },
  }
}
