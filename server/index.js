import 'dotenv/config'
import { createApp } from './app.js'

const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3001)
const { app, tick, close } = createApp()
const run = () => tick().catch((err) => console.warn('Scheduled job failed.', err.message))
const server = app.listen(port, host, () => {
  console.log(`dsub listening on http://${host}:${port}`)
  run()
})
const interval = setInterval(run, 60_000)
function shutdown() {
  process.off('SIGINT', shutdown)
  process.off('SIGTERM', shutdown)
  clearInterval(interval)
  server.close(() => {
    close().catch((err) => {
      console.error('Could not close the workspace.', err.message)
      process.exitCode = 1
    })
  })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
