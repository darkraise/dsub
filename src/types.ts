export const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CNY', 'TRY', 'HKD', 'VND'] as const
export interface Option {
  id: number
  label: string
}
export interface Subscription {
  id: number
  revision: number
  cancelledAt?: string | null
  name: string
  plan: string
  amount: number
  currency: string
  billingCycle: 'monthly' | 'quarterly' | 'semiannual' | 'yearly'
  cancelNoticeDays?: number
  reminderDays?: number | null
  intervalUnit?: 'day' | 'month' | null
  intervalCount?: number
  paused?: number
  splitCount?: number
  startDate: string
  nextBillingDate: string
  status: 'active' | 'trial' | 'cancelled'
  categoryId: number
  paymentMethodId: number
  renewalType: 'auto' | 'manual'
  website: string
  notes: string
}
export interface Payment {
  verification?: 'assumed' | 'confirmed' | 'unknown'
  id: number
  revision: number
  categoryId: number
  paymentMethodId: number
  categoryLabel: string
  paymentMethodLabel: string
  subscriptionId: number
  amount: number
  currency: string
  paymentDate: string
  periodStart: string
  periodEnd: string
  status: 'succeeded' | 'failed' | 'refunded'
  notes: string
}
export interface Settings {
  subscriptionChanges: boolean
  renewalFailures: boolean
  schedulerEnabled: boolean
  expirationWarnings: boolean
  renewalReminders: boolean
  renewalConfirmations: boolean
  currency: string
  theme: 'light' | 'dark' | 'system'
  language: 'en' | 'zh-CN' | 'vi'
  showOriginal: boolean
  rates: Record<string, number>
  ratesUpdatedAt: string | null // units per USD
  autoRates: boolean
  emailEnabled: boolean
  telegramEnabled: boolean
  webhookEnabled: boolean
  discordEnabled: boolean
  ntfyEnabled: boolean
  gotifyEnabled: boolean
  email: string
  chatId: string
  daysBefore: number
  repeat: boolean
  checkTime: string
  timezone: string
  notificationLanguage: 'en' | 'zh-CN' | 'vi'
  uploadChunkMiB: number
}
export interface Notice {
  id: number
  retryOf?: number | null
  retriedBy?: number | null
  createdAt: string
  channel: 'email' | 'telegram' | 'webhook' | 'discord' | 'ntfy' | 'gotify'
  message: string
  status: 'sent' | 'failed'
  error?: string
  type: 'test' | 'reminder' | 'expiration' | 'renewal' | 'change' | 'failure' | 'deadline'
  recipient: string
}
export interface State {
  priceHistory: {
    id: number
    subscriptionId: number
    amount: number
    currency: string
    effectiveDate: string
  }[]
  rateHistory: Record<string, Record<string, number>>
  subscriptions: Subscription[]
  payments: Payment[]
  categories: Option[]
  methods: Option[]
  settings: Settings
  notifications: Notice[]
  configured: Record<Notice['channel'], boolean>
}
export interface Session {
  member?: boolean
  setup: boolean
  username: string | null
}
export type Page =
  'dashboard' | 'subscriptions' | 'payments' | 'reports' | 'settings' | 'notifications' | 'planner'
