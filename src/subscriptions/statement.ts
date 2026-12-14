import Papa from 'papaparse'
import { addMonths, differenceInCalendarDays, parseISO } from 'date-fns'
import { validDate, schedule } from './dates.ts'
import type { Subscription } from '../types.ts'

export type StatementColumns = { date: number; description: number; amount: number }
export function parseStatement(text: string) {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), {
    skipEmptyLines: 'greedy',
    preview: 50002,
  })
  const [headers, ...rows] = parsed.data
  if (
    parsed.errors.length ||
    !headers ||
    headers.length < 3 ||
    headers.length > 200 ||
    !rows.length ||
    rows.length > 50000
  )
    return null
  const find = (pattern: RegExp, fallback: number) => {
    const match = headers.findIndex((h) => pattern.test(h))
    return match < 0 ? fallback : match
  }
  return {
    headers,
    rows,
    columns: {
      date: find(/date|日期|ngày/i, 0),
      description: find(/description|merchant|payee|details|memo|描述|摘要|商户|nội dung/i, 1),
      amount: find(/amount|debit|charge|金额|số tiền/i, 2),
    },
  }
}
function iso(raw: string, dayFirst: boolean) {
  const parts = raw.trim().split(/[T ]/)[0].split(/[./-]/)
  if (parts.length !== 3) return ''
  const [a, b, c] = parts
  const [year, month, day] = a.length === 4 ? [a, b, c] : dayFirst ? [c, b, a] : [c, a, b]
  const value = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0')
  return validDate(value) ? value : ''
}
function money(raw: string) {
  let text = raw.replace(/[^\d.,()+-]/g, '')
  if (/^\(.+\)$/.test(text)) text = '-' + text.slice(1, -1)
  if (/,\d{1,2}$/.test(text)) text = text.replaceAll('.', '').replace(',', '.')
  else text = text.replaceAll(',', '')
  const amount = Number(text)
  return Number.isFinite(amount) && Math.abs(amount) <= 1e12 ? amount : 0
}
export function serviceKey(name: string) {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}
type Schedule = Pick<Subscription, 'billingCycle' | 'intervalUnit' | 'intervalCount'>
function cadence(dates: string[]): Schedule | null {
  const timestamps = dates.map((d) => new Date(d))
  const months = timestamps.map((d) => d.getUTCFullYear() * 12 + d.getUTCMonth())
  const n = months[1] - months[0]
  if (
    n > 0 &&
    n <= 12 &&
    months.every((m, i) => m - months[0] === i * n) &&
    dates.every(
      (date, i) =>
        Math.abs(differenceInCalendarDays(parseISO(date), addMonths(parseISO(dates[0]), n * i))) <= 3,
    )
  ) {
    const cycle = ({ 1: 'monthly', 3: 'quarterly', 6: 'semiannual', 12: 'yearly' } as const)[
      n as 1 | 3 | 6 | 12
    ]
    return cycle
      ? { billingCycle: cycle }
      : { billingCycle: 'monthly', intervalUnit: 'month', intervalCount: n }
  }
  const days = (+timestamps[1] - +timestamps[0]) / 86400000
  if (days < 5 || days > 365 || (dates.length < 3 && ![7, 14, 28].includes(days))) return null
  if (timestamps.slice(1).every((d, i) => Math.abs((+d - +timestamps[i]) / 86400000 - days) <= 1))
    return { billingCycle: 'monthly', intervalUnit: 'day', intervalCount: days }
  return null
}

export function detectCharges(
  rows: string[][],
  columns: StatementColumns,
  today: string,
  dayFirst = false,
  sign = 'both',
) {
  const groups = new Map<string, { name: string; amount: number; dates: Set<string> }>()
  let skipped = 0
  for (const row of rows) {
    const date = iso(row[columns.date] ?? '', dayFirst)
    const amount = money(row[columns.amount] ?? '')
    const name = (row[columns.description] ?? '')
      .replace(/\b\d{4,}\b/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120)
    const merchant = serviceKey(name)
    if (
      !merchant ||
      !date ||
      date > today ||
      !amount ||
      (sign === 'neg' && amount > 0) ||
      (sign === 'pos' && amount < 0)
    ) {
      skipped++
      continue
    }
    const key = merchant + '#' + amount
    const group = groups.get(key) ?? { name, amount: Math.abs(amount), dates: new Set<string>() }
    group.dates.add(date)
    groups.set(key, group)
  }
  const candidates = []
  for (const { name, amount, dates: set } of groups.values()) {
    if (set.size < 2) continue
    const dates = [...set].sort()
    const cycle = cadence(dates)
    if (!cycle) continue
    const startDate = dates[0]
    const last = dates[dates.length - 1]
    // Avoid backfilling unobserved months when the statement predates today.
    const nextBillingDate = schedule(startDate, cycle.billingCycle, cycle).at(dates.length)
    if (!validDate(nextBillingDate) || nextBillingDate <= last) continue
    candidates.push({
      count: dates.length,
      last,
      plan: { name, amount, startDate, nextBillingDate, ...cycle },
    })
  }
  return { skipped, candidates: candidates.sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)) }
}
