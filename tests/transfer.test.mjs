import test from 'node:test'
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import { preview, exportRows, mapOptions, missingOptions } from '../src/subscriptions/transfer.ts'
import { nextDate, paymentCount } from '../src/subscriptions/dates.ts'

const categories = [{ id: 3, label: 'Entertainment' }]
const methods = [{ id: 6, label: 'Credit card' }]
const subscription = {
  name: 'My "favorite", subscription',
  plan: 'Individual',
  currency: 'VND',
  amount: 50100,
  categoryId: 3,
  paymentMethodId: 6,
  billingCycle: 'semiannual',
  startDate: '2025-08-31',
  nextBillingDate: '2026-02-28',
  renewalType: 'auto',
  status: 'active',
  website: 'https://example.com/',
  notes: 'Line 1, two\n新订阅',
}
function read(text, csv = false) {
  return preview(text, csv, categories, methods, (en) => en)
}

test('CSV and JSON preserve quoted multiline notes, Unicode and option names', () => {
  const rows = exportRows([subscription], categories, methods)
  assert.deepEqual(read('\uFEFF' + Papa.unparse(rows), true), { items: [subscription], errors: [] })
  assert.deepEqual(read(JSON.stringify(rows)), { items: [subscription], errors: [] })
})

test('Reference export formats and legacy categories resolve against current options', () => {
  const item = {
    ...subscription,
    category: { label: 'Video Streaming' },
    paymentMethod: { label: 'Credit Card' },
    categoryId: 1,
    paymentMethodId: 1,
  }
  for (const data of [[item], { subscriptions: [item] }, { state: { subscriptions: [item] } }]) {
    assert.deepEqual(read(JSON.stringify(data)), { items: [subscription], errors: [] })
  }
  const csv = Papa.unparse([{ ...item, category: 'video', paymentMethod: 'creditcard' }])
  assert.deepEqual(read(csv, true), { items: [subscription], errors: [] })
})

test('Import validates row fields before commit and rejects empty or oversized batches', () => {
  const invalidRows = [
    { amount: -1 },
    { currency: 'XYZ' },
    { billingCycle: '__proto__' },
    { nextBillingDate: '2026-02-29' },
    { startDate: '2027-01-01' },
    { renewalType: 'sometimes' },
    { status: 'maybe' },
    { categoryId: 404 },
    { paymentMethodId: 404 },
    { name: ' ' },
    { website: 'file:///unknown' },
    { notes: 'X'.repeat(4001) },
  ]
  const result = read(JSON.stringify(invalidRows.map((row) => ({ ...subscription, ...row }))))
  assert.equal(result.items.length, 0)
  assert.equal(result.errors.length, invalidRows.length)
  assert.throws(() => read('[]'), /No subscriptions/)
  assert.throws(() => read(JSON.stringify(Array(1001).fill(null))), /1,000/)
  assert.throws(() => read('broken'), /Invalid JSON/)
})

test('Missing labels appear once per type and an import can mix mapping with creation', () => {
  const rows = ['New', 'new'].map((label) => ({ ...subscription, category: label, paymentMethod: label }))
  const { items, errors } = read(JSON.stringify(rows))
  assert.equal(errors.length, 0)
  assert.equal(items.length, 2)
  const missing = missingOptions(items)
  assert.equal(missing.length, 2)
  assert.throws(() => mapOptions(items, {}), /Unresolved option/)
  const mapped = mapOptions(items, { [missing[0].key]: '3', [missing[1].key]: 'create' })
  assert.deepEqual(
    mapped.map((s) => s.categoryId),
    [3, 3],
  )
  assert.deepEqual(
    mapped.map((s) => s.paymentMethodLabel),
    ['New', 'new'],
  )
  assert(!('paymentMethodId' in mapped[0]))
  assert(!('categoryLabel' in mapped[0]))
})

test('History validation counts through today, excludes next billing date and explains cycle limits in Chinese', () => {
  assert.equal(paymentCount('2024-01-31', 'monthly', '2024-03-31', '2024-02-29'), 2)
  assert.equal(paymentCount('1926-01-31', 'monthly', '2026-01-31', '2026-01-31'), 1200)
  assert.equal(paymentCount('1926-01-31', 'monthly', '2026-02-28', '2026-01-31'), 1201)
  assert.equal(paymentCount('2026-01-31', 'monthly', '2026-02-28', '2026-01-30'), 0)
  const legacy = { ...subscription, startDate: '1900-01-01', billingCycle: 'monthly' }
  const { errors } = preview(
    JSON.stringify([legacy]),
    false,
    categories,
    methods,
    (_, zh) => zh,
    '2026-01-31',
  )
  assert.match(errors[0], /1,200 个账单周期/)
})

test('Import preview counts overdue automatic cycles and excludes paused and manual catch-up', () => {
  const daily = {
    ...subscription,
    intervalUnit: 'day',
    intervalCount: 1,
    renewalType: 'auto',
    startDate: '2020-01-01',
    nextBillingDate: '2020-01-01',
  }
  const rows = [
    daily,
    { ...daily, status: 'trial' },
    { ...daily, renewalType: 'manual' },
    { ...daily, paused: 1 },
  ]
  const result = preview(JSON.stringify(rows), false, categories, methods, (en) => en, '2026-01-01')
  assert.equal(result.items.length, 2)
  assert.equal(result.errors.length, 2)
  assert.ok(result.errors.every((e) => e.includes('1,200')))
})

test('Suggested billing date preserves the anchor day across short months and leap years', () => {
  assert.equal(nextDate('2026-01-31', 'monthly', '2026-01-31'), '2026-02-28')
  assert.equal(nextDate('2026-01-31', 'monthly', '2026-02-28'), '2026-03-31')
  assert.equal(nextDate('2024-02-29', 'yearly', '2027-03-01'), '2028-02-29')
  assert.equal(nextDate('2027-02-28', 'monthly', '2026-12-13'), '2027-02-28')
})
