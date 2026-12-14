import test from 'node:test'
import assert from 'node:assert/strict'
import { parseStatement, detectCharges } from '../src/subscriptions/statement.ts'
test('Statement suggestions deduplicate dates, skip invalid rows, parse signs and recognize intervals', () => {
  const { rows, columns } = parseStatement(
    'Debit,Description,Date\n-10,My Music 123456,2025-01-31\n-10,My Music 993342,2025-02-28\n-10,My Music,2025-02-28\n-10,My Music,2025-03-31\n-10,One-off,2025-03-01\n-12,Another,invalid\n10,Refund,2025-02-01',
  )
  const { candidates, skipped } = detectCharges(rows, columns, '2026-12-01', false, 'neg')
  assert.equal(skipped, 2)
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].plan.name, 'My Music')
  assert.equal(candidates[0].plan.amount, 10)
  assert.equal(candidates[0].plan.billingCycle, 'monthly')
  assert.equal(candidates[0].count, 3)
  assert.equal(candidates[0].plan.nextBillingDate, '2025-04-30')
})
test('Statement detection supports day-first, decimal comma, weekly charges, and invalid files', () => {
  assert.equal(parseStatement('bad file'), null)
  const { rows, columns } = parseStatement(
    'Date;Description;Amount\n12/02/2026;Club;(8,50)\n19/02/2026;Club;(8,50)',
  )
  const { candidates } = detectCharges(rows, columns, '2026-02-20', true, 'neg')
  assert.equal(candidates[0].plan.intervalUnit, 'day')
  assert.equal(candidates[0].plan.intervalCount, 7)
  assert.equal(candidates[0].plan.amount, 8.5)
})
