import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  differenceInCalendarMonths,
  format,
  isLastDayOfMonth,
  getDaysInMonth,
  isValid,
  parseISO,
} from 'date-fns'
import { intervals as intervalMonths } from '../analysis.ts'
import type { Subscription } from '../types.ts'
export { intervalMonths }

export function validDate(date: string) {
  return /^\d{4}-\d\d-\d\d$/.test(date) && isValid(parseISO(date))
}

type Custom = Pick<Subscription, 'intervalUnit' | 'intervalCount'>
type Cycle = Subscription['billingCycle']

// Compute each date from the original anchor to recover the 29th–31st after short months.
export function schedule(start: string, cycle: Cycle, custom: Custom) {
  const first = parseISO(start)
  const days = custom.intervalUnit === 'day'
  const step = custom.intervalUnit ? (custom.intervalCount ?? 1) : intervalMonths[cycle]
  const add = days ? addDays : addMonths
  const difference = days ? differenceInCalendarDays : differenceInCalendarMonths
  return {
    at: (index: number) => format(add(first, index * step), 'yyyy-MM-dd'),
    index: (date: string) => Math.max(0, Math.floor(difference(parseISO(date), first) / step)),
  }
}

type Billing = Custom & Pick<Subscription, 'billingCycle' | 'startDate'>

// Match server/ledger.advance: an off-cycle date keeps its own day unless
// the previous month clipped the original anniversary.
function advancePeriod(start: Date, sub: Billing) {
  if (sub.intervalUnit === 'day') return addDays(start, sub.intervalCount ?? 1)
  const months = sub.intervalUnit === 'month' ? (sub.intervalCount ?? 1) : intervalMonths[sub.billingCycle]
  const next = addMonths(start, months)
  if (isLastDayOfMonth(start) && sub.startDate) {
    const day = Math.max(start.getDate(), parseISO(sub.startDate).getDate())
    next.setDate(Math.min(day, getDaysInMonth(next)))
  }
  return next
}

export function periodEnd(start: string, subscription: Billing) {
  if (!validDate(start)) return ''
  const next = format(advancePeriod(parseISO(start), subscription), 'yyyy-MM-dd')
  return validDate(next) ? shiftDate(next, -1) : ''
}

export function shiftDate(date: string, offset: number) {
  return validDate(date) ? format(addDays(parseISO(date), offset), 'yyyy-MM-dd') : ''
}

// Count starts through today, excluding the next billing date, as in the server backfill.
export function paymentCount(start: string, cycle: Cycle, next: string, today: string, custom: Custom = {}) {
  if (!validDate(start) || !validDate(next) || start > today || start >= next) return 0
  const plan = schedule(start, cycle, custom)
  const i = plan.index(next < today ? next : today)
  const candidate = plan.at(i)
  return i + Number(candidate <= today && candidate < next)
}

type NewPlan = Billing & Pick<Subscription, 'status' | 'paused' | 'renewalType' | 'nextBillingDate'>

export function generatedPayments(sub: NewPlan, today: string) {
  const { startDate, billingCycle, nextBillingDate } = sub
  if (sub.paused || sub.status === 'cancelled' || !validDate(startDate) || !validDate(nextBillingDate))
    return 0
  let count = sub.status === 'active' ? paymentCount(startDate, billingCycle, nextBillingDate, today, sub) : 0
  if (sub.renewalType !== 'auto' || nextBillingDate > today) return count
  const end = parseISO(today)
  let due = parseISO(nextBillingDate)
  if (sub.intervalUnit === 'day') {
    return count + 1 + Math.floor(differenceInCalendarDays(end, due) / (sub.intervalCount ?? 1))
  }
  while (due <= end && count <= 1200) {
    count++
    due = advancePeriod(due, sub)
  }
  return count
}

export function nextDate(start: string, cycle: Cycle, today: string, custom: Custom = {}) {
  if (!validDate(start)) return ''
  const plan = schedule(start, cycle, custom)
  const i = plan.index(today)
  const candidate = plan.at(i)
  return candidate > today ? candidate : plan.at(i + 1)
}
