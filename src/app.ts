import { createContext, useContext } from 'react'
import type { Page, State, Subscription } from './types'

export type StatusFilter = Subscription['status'] | 'scheduled' | 'paused' | ''
export interface AppData extends State {
  request: <T>(path: string, method?: string, body?: unknown) => Promise<T>
  statusFilter: StatusFilter
  setStatusFilter: (value: StatusFilter) => void
  reportRange: '12' | 'year'
  setReportRange: (value: '12' | 'year') => void
  totals: { month: string; currency: string; amount: number; unconfirmed: number }[]
  recent: State['payments']
  refresh: () => Promise<void>
  username: string
  demo: boolean
  member: boolean
  t: (en: string, zh: string) => string
  money: (amount: number, currency?: string) => string
  convert: (amount: number, currency: string) => number
  mutate: (path: string, method?: string, body?: unknown) => Promise<void>
  toast: (message: string) => void
  go: (page: Page) => void
  setup: () => void
  logout: () => void
  openSubscription: (id?: number) => void
  selected: number | 'new' | null
  closeSubscription: () => void
  month: string
  setMonth: (value: string) => void
}
export const AppContext = createContext<AppData | null>(null)
export function useApp() {
  const context = useContext(AppContext)
  if (!context) throw new Error('Missing dsub context')
  return context
}
