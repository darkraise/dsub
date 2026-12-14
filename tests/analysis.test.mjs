import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  breakdown,
  ledger,
  monthlyCosts,
  previous,
  sum,
  within,
  reportLedger,
  bucketEntries,
  historicalConverter,
  monthlyCost,
} from '../src/analysis.ts'
const usd = (n, c) => (c === 'EUR' ? n / 0.8 : n)
test('dated reports use the latest available quote at payment time with an explicit fallback', () => {
  const convert = historicalConverter(
    { '2026-02-01': { USD: 1, EUR: 1 }, '2026-01-01': { USD: 1, EUR: 0.5 } },
    'USD',
    usd,
  )
  assert.equal(convert(8, 'EUR', '2025-12-01'), 10)
  assert.equal(convert(8, 'EUR', '2026-01-31'), 16)
  assert.equal(convert(8, 'EUR', '2026-02-01'), 8)
  assert.equal(monthlyCost({ amount: 40, intervalUnit: 'month', intervalCount: 2 }), 20)
  assert.equal(monthlyCosts([{ status: 'active', paused: 1 }], usd).length, 0)
})
const subs = [
  {
    id: 1,
    status: 'active',
    categoryId: 1,
    paymentMethodId: 2,
    currency: 'EUR',
    amount: 96,
    billingCycle: 'yearly',
  },
  {
    id: 2,
    status: 'active',
    categoryId: 1,
    paymentMethodId: 1,
    currency: 'USD',
    amount: 24,
    billingCycle: 'quarterly',
  },
  {
    id: 3,
    status: 'trial',
    categoryId: 2,
    paymentMethodId: 2,
    currency: 'USD',
    amount: 30,
    billingCycle: 'monthly',
  },
  {
    id: 4,
    status: 'cancelled',
    categoryId: 2,
    paymentMethodId: 1,
    currency: 'USD',
    amount: 12,
    billingCycle: 'monthly',
  },
]
const invoice = {
  id: 1,
  subscriptionId: 1,
  amount: 96,
  currency: 'EUR',
  paymentDate: '2023-12-31',
  periodStart: '2024-01-01',
  periodEnd: '2024-12-31',
  status: 'succeeded',
}
test('monthly projections normalize billing cycles and group by category or method', () => {
  const rows = monthlyCosts(subs, usd)
  const options = [
    { id: 1, label: 'A' },
    { id: 2, label: 'B' },
  ]
  assert.equal(sum(rows), 18)
  assert.deepEqual(breakdown(rows, options, 'categoryId'), [{ ...options[0], value: 18 }])
  assert.deepEqual(breakdown(rows, options, 'paymentMethodId'), [
    { ...options[1], value: 10 },
    { ...options[0], value: 8 },
  ])
})
test('cash reports count successful payments, including historical charges for cancelled subscriptions', () => {
  const rows = ledger(
    subs,
    [
      invoice,
      { ...invoice, status: 'failed' },
      { ...invoice, status: 'refunded' },
      { ...invoice, subscriptionId: 4 },
    ],
    usd,
  )
  assert.equal(sum(within(rows, '2023-01-01', '2023-12-31')), 240)
  assert.equal(sum(within(rows, '2024-01-01', '2024-12-31')), 0)
})
test('daily allocations across a leap year conserve the charge and include both endpoints', () => {
  const rows = ledger(subs, [invoice], usd)
  assert.equal(sum(within(rows, '2024-02-01', '2024-02-29', true)), (120 * 29) / 366)
  assert.equal(sum(within(rows, '2024-12-31', '2024-12-31', true)), 120 / 366)
  assert.equal(sum(within(rows, '2024-01-01', '2024-12-31', true)), 120)
  assert.equal(previous('2026-01', 1), '2025-12')
})

test('scheduled plans start contributing to projected costs on their start date', () => {
  const plans = [{ ...subs[0], startDate: '2027-02-01' }]
  assert.equal(sum(monthlyCosts(plans, usd, '2027-01-31')), 0)
  assert.equal(sum(monthlyCosts(plans, usd, '2027-02-01')), 10)
})

test('paid breakdowns retain separate labels after renames and deletions', () => {
  const old = {
    ...invoice,
    categoryId: 1,
    categoryLabel: 'Old category',
    paymentMethodId: 4,
    paymentMethodLabel: 'Visa',
  }
  const recent = {
    ...old,
    id: 2,
    categoryLabel: 'New category',
    paymentMethodId: 2,
    paymentMethodLabel: 'PayPal',
  }
  const { entries, methods, categories } = reportLedger(
    subs,
    [recent, old],
    usd,
    [{ id: 1, label: 'New category' }],
    [{ id: 2, label: 'PayPal' }],
  )
  assert.deepEqual(
    breakdown(entries, methods, 'paymentMethodId').map((x) => x.label),
    ['PayPal', 'Visa'],
  )
  assert.deepEqual(
    breakdown(entries, categories, 'categoryId').map((x) => [x.label, x.value]),
    [
      ['New category', 120],
      ['Old category', 120],
    ],
  )
  assert.notEqual(entries[0].categoryId, entries[1].categoryId)
})

test('allocated period buckets match whole-range totals and respect the selected bounds', () => {
  const entries = ledger(subs, [invoice], usd)
  const windows = [
    { first: '2024-01-12', last: '2024-03-31' },
    { first: '2024-04-01', last: '2024-06-15' },
  ]
  const buckets = bucketEntries(entries, windows, true)
  assert.deepEqual(
    buckets.map((b) => b.length),
    [1, 1],
  )
  assert(Math.abs(sum(buckets.flat()) - sum(within(entries, '2024-01-12', '2024-06-15', true))) < 1e-10)
  assert.deepEqual(bucketEntries(entries, windows, false), [[], []])
})
