import { check, choice, ClientError, text } from './util.js'

// Offline estimates in units per USD. ratesUpdatedAt stays null until a successful refresh or edit.
const estimates = {
  USD: 1,
  EUR: 0.9,
  GBP: 0.77,
  CAD: 1.38,
  AUD: 1.53,
  JPY: 150,
  CNY: 7.1,
  TRY: 42,
  HKD: 7.8,
  VND: 26000,
}
export const currencies = Object.keys(estimates)
export const serverChannels = { webhook: 'Webhook', discord: 'Discord', ntfy: 'ntfy', gotify: 'Gotify' }
export const channels = ['email', 'telegram', ...Object.keys(serverChannels)]

export function defaults() {
  return {
    currency: 'USD',
    theme: 'light',
    language: 'en',
    showOriginal: true,
    rates: estimates,
    ratesUpdatedAt: null,
    autoRates: true,
    schedulerEnabled: true,
    expirationWarnings: true,
    renewalReminders: true,
    renewalConfirmations: true,
    renewalFailures: false,
    subscriptionChanges: false,
    emailEnabled: false,
    telegramEnabled: false,
    webhookEnabled: false,
    discordEnabled: false,
    ntfyEnabled: false,
    gotifyEnabled: false,
    email: '',
    chatId: '',
    daysBefore: 7,
    repeat: false,
    checkTime: '09:00',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    notificationLanguage: 'en',
    uploadChunkMiB: 8,
  }
}

function validateRates(rates) {
  check(
    rates &&
      rates.USD === 1 &&
      currencies.every((code) => Number.isFinite(rates[code]) && rates[code] > 0 && rates[code] <= 1e9),
    'Provide a positive conversion rate for each supported currency and use 1 for USD.',
  )
  return Object.fromEntries(currencies.map((code) => [code, rates[code]]))
}

export function settings(previous, patch) {
  const updated = { ...previous }
  for (const key of Object.keys(previous)) {
    if (!Object.hasOwn(patch, key) || key === 'ratesUpdatedAt') continue
    check(typeof patch[key] === typeof previous[key], `Invalid setting: ${key}.`)
    updated[key] = patch[key]
  }
  choice(updated.currency, currencies)
  choice(updated.theme, ['light', 'dark', 'system'])
  choice(updated.language, ['en', 'zh-CN', 'vi'])
  choice(updated.notificationLanguage, ['en', 'zh-CN', 'vi'])
  check(
    Number.isInteger(updated.daysBefore) && updated.daysBefore >= 0 && updated.daysBefore <= 365,
    'Choose between 0 and 365 days.',
  )
  check(/^([01]\d|2[0-3]):[0-5]\d$/.test(updated.checkTime), 'Invalid check time.')
  check(
    Number.isInteger(updated.uploadChunkMiB) && updated.uploadChunkMiB >= 1 && updated.uploadChunkMiB <= 95,
    'Choose an upload chunk size between 1 and 95 MiB.',
  )
  try {
    new Intl.DateTimeFormat('en', { timeZone: updated.timezone })
  } catch {
    throw new ClientError('Invalid time zone.')
  }
  updated.email = text(updated.email, 254, false)
  updated.chatId = text(updated.chatId, 64, false)
  check(
    (!updated.emailEnabled && !updated.email) || /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(updated.email),
    'Enter a valid recipient email address.',
  )
  check(
    (!updated.telegramEnabled && !updated.chatId) || /^(-?\d+|@[A-Za-z0-9_]+)$/.test(updated.chatId),
    'Enter a Telegram chat ID.',
  )
  updated.rates = validateRates(updated.rates)
  if (currencies.some((code) => previous.rates[code] !== updated.rates[code])) {
    updated.ratesUpdatedAt = new Date().toISOString()
  }
  return updated
}

async function requestJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' })
  if (!response.ok) throw new Error('Rate provider unavailable')
  return response.json()
}

export async function fetchRates(env) {
  try {
    if (env.TIANAPI_KEY) {
      const rates = { USD: 1 }
      for (const code of currencies.slice(1)) {
        const params = new URLSearchParams({
          key: env.TIANAPI_KEY,
          fromcoin: 'USD',
          tocoin: code,
          money: '100',
        })
        const data = await requestJson('https://apis.tianapi.com/fxrate/index?' + params)
        rates[code] = Number(data.result?.money) / 100
      }
      return validateRates(rates)
    }
    const data = await requestJson('https://open.er-api.com/v6/latest/USD')
    return validateRates(data.rates)
  } catch {
    throw new ClientError('Could not refresh rates. Your saved rates have been kept.', 502)
  }
}
