import { addMonths, format, parseISO } from 'date-fns'
import type { Payment, Subscription, Option } from './types.ts'
export function currentDate(timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}
export function previous(key: string, months: number) {
  return format(addMonths(parseISO(key + '-01'), -months), 'yyyy-MM')
}
export const intervals = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 }
export function monthlyCost(s: Subscription) {
  if (s.intervalUnit === 'day') return (s.amount * (365.2425 / 12)) / (s.intervalCount || 1)
  return s.amount / (s.intervalUnit === 'month' ? s.intervalCount || 1 : intervals[s.billingCycle])
}
type Convert = (amount: number, currency: string, date?: string) => number
// Look up the latest saved quote on or before the payment day, never a later one.
export function historicalConverter(
  rates: Record<string, Record<string, number>>,
  currency: string,
  fallback: Convert,
): Convert {
  const days = Object.keys(rates).sort()
  return (amount, code, date) => {
    if (!date) return fallback(amount, code)
    let low = 0,
      high = days.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (days[mid] <= date) low = mid + 1
      else high = mid
    }
    const quote = rates[days[low - 1]]
    return quote?.[currency] && quote[code]
      ? (amount * quote[currency]) / quote[code]
      : fallback(amount, code)
  }
}
export const sum = (values: { value: number }[]) => values.reduce((a, b) => a + b.value, 0)
export function monthlyCosts(subscriptions: Subscription[], convert: Convert, today?: string) {
  return subscriptions
    .filter((s) => !s.paused && s.status === 'active' && (!today || s.startDate <= today))
    .map((s) => ({ subscription: s, value: convert(monthlyCost(s), s.currency) }))
}
export function breakdown(
  rows: ({ subscription: Subscription; value: number } & Partial<Payment>)[],
  options: Option[],
  key: 'categoryId' | 'paymentMethodId',
) {
  const totals = new Map<number, number>()
  const labels = new Map(options.map((o) => [o.id, o.label]))
  for (const row of rows) {
    const id = row[key] ?? row.subscription[key]
    const label = key === 'categoryId' ? row.categoryLabel : row.paymentMethodLabel
    if (label && !totals.has(id)) labels.set(id, label)
    totals.set(id, (totals.get(id) || 0) + row.value)
  }
  return [...totals]
    .map(([id, value]) => ({ id, value, label: labels.get(id) || '' }))
    .filter((o) => o.value > 0)
    .sort((a, b) => b.value - a.value)
}
export function ledger(subscriptions: Subscription[], payments: Payment[], convert: Convert) {
  const services = new Map(subscriptions.map((s) => [s.id, s]))
  return payments
    .filter((p) => p.status === 'succeeded' && services.has(p.subscriptionId))
    .map((p) => ({
      ...p,
      subscription: services.get(p.subscriptionId)!,
      value: convert(p.amount, p.currency, p.paymentDate),
    }))
}
export type Entry = ReturnType<typeof ledger>[number]
// A renamed option can appear under two different labels in the same report.
// Keep both selectable without changing the persistent payment or plan.
export function reportLedger(
  subscriptions: Subscription[],
  payments: Payment[],
  convert: Convert,
  categories: Option[],
  methods: Option[],
) {
  function dimension(options: Option[]) {
    const choices = new Map(options.map((o) => [o.id, o.label]))
    const aliases = new Map<string, number>()
    return {
      resolve(id: number, label: string) {
        if (!label || choices.get(id) === label) return id
        if (!choices.has(id)) {
          choices.set(id, label)
          return id
        }
        const key = id + ':' + label
        if (!aliases.has(key)) {
          const alias = -2 - aliases.size
          aliases.set(key, alias)
          choices.set(alias, label)
        }
        return aliases.get(key)!
      },
      options: () => Array.from(choices, ([id, label]) => ({ id, label })),
    }
  }
  const category = dimension(categories),
    method = dimension(methods)
  const entries = ledger(subscriptions, payments, convert)
  for (const row of entries) {
    row.categoryId = category.resolve(row.categoryId ?? row.subscription.categoryId, row.categoryLabel)
    row.paymentMethodId = method.resolve(
      row.paymentMethodId ?? row.subscription.paymentMethodId,
      row.paymentMethodLabel,
    )
  }
  return { entries, categories: category.options(), methods: method.options() }
}

// Each entry visits only the ordered periods it intersects. Date-only ISO values
// parse at UTC midnight so elapsed days are independent of local DST changes.
export function bucketEntries(rows: Entry[], windows: { first: string; last: string }[], accrual: boolean) {
  const buckets = windows.map(() => [] as Entry[])
  const dates = new Map<string, number>()
  const day = (date: string) => {
    if (!dates.has(date)) dates.set(date, Date.parse(date) / 86400000)
    return dates.get(date)!
  }
  for (const row of rows) {
    const start = accrual ? row.periodStart : row.paymentDate
    const end = accrual ? row.periodEnd : row.paymentDate
    let low = 0,
      high = windows.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (windows[mid].last < start) low = mid + 1
      else high = mid
    }
    for (let i = low; i < windows.length && windows[i].first <= end; i++) {
      const { first, last } = windows[i]
      if (!accrual || (start >= first && end <= last)) buckets[i].push(row)
      else {
        const covered = day(end > last ? last : end) - day(start < first ? first : start) + 1
        buckets[i].push({ ...row, value: (row.value * covered) / (day(end) - day(start) + 1) })
      }
    }
  }
  return buckets
}
// Both stored period boundaries are inclusive. A yearly invoice is apportioned by
// service days, so leap years and partial billing periods conserve the paid amount.
export function within(rows: Entry[], from: string, to: string, accrual = false) {
  return bucketEntries(rows, [{ first: from, last: to }], accrual)[0]
}
