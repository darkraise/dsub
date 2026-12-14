import { check, ClientError, text } from './util.js'

// These calls are read-only. Sending a test message is a separate action.
export function telegramRoutes(app, env, request = fetch) {
  app.use('/api/telegram', (req, _res, next) => {
    check(req.session?.username, 'Sign in to check Telegram.', 403)
    check(env.TELEGRAM_BOT_TOKEN, 'Set up the Telegram bot under Connections first.', 409)
    next()
  })

  async function lookup(method, payload) {
    try {
      const response = await request(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      })
      if (method === 'getChat' && [400, 403].includes(response.status)) {
        throw new ClientError('Check the chat ID and make sure the bot can access this chat.', 422)
      }
      const data = await response.json()
      if (!response.ok || !data?.ok || !Number.isSafeInteger(data.result?.id)) {
        throw new Error()
      }
      return data.result
    } catch (error) {
      // The upstream URL contains the private bot token.
      if (error instanceof ClientError) throw error
      throw new ClientError('Telegram lookup failed. Check the bot configuration and try again.', 502)
    }
  }

  app.post('/api/telegram/bot', async (req, res) => {
    const bot = await lookup('getMe', {})
    check(bot.is_bot && bot.first_name && bot.username, 'Invalid Telegram bot response.', 502)
    res.json({ name: bot.first_name, username: bot.username })
  })

  app.post('/api/telegram/validate', async (req, res) => {
    const chatId = text(req.body.chatId, 64)
    check(/^(-?\d+|@[A-Za-z0-9_]+)$/.test(chatId), 'Enter a Telegram chat ID.')
    const chat = await lookup('getChat', { chat_id: chatId })
    res.json({ name: chat.title || chat.first_name || chatId })
  })
}
