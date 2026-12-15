import test from 'node:test'
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import { serviceTemplates, discoverIcon } from '../src/subscriptions/catalog.ts'
import { nextDate, paymentCount, periodEnd, shiftDate } from '../src/subscriptions/dates.ts'
import { exportRows, preview } from '../src/subscriptions/transfer.ts'

test('Offline service templates resolve by service or site without remote requests', () => {
  assert.ok(serviceTemplates.length >= 50)
  for (const service of serviceTemplates) {
    assert.equal(discoverIcon(service.name), service.icon, service.name)
    assert.equal(
      discoverIcon('Team plan', 'https://' + service.domain + '/account'),
      service.icon,
      service.domain,
    )
  }
  assert.equal(discoverIcon('Music', 'https://accounts.spotify.com/plans').title, 'Spotify')
  assert.equal(discoverIcon('Unknown', 'https://spotify.com.example.com'), undefined)
  assert.equal(discoverIcon('Unknown', 'https://invalid url'), undefined)
})

test('Service templates use default categories, unique names and drawable icons', () => {
  const categories = ['Entertainment', 'Music', 'Software', 'Cloud storage', 'News', 'Games']
  categories.push('Productivity', 'Education', 'Finance', 'Other')
  assert.ok(serviceTemplates.length >= 300)
  const names = new Set()
  const domains = new Set()
  for (const service of serviceTemplates) {
    assert.ok(categories.includes(service.category), service.name + ': ' + service.category)
    assert.ok(!names.has(service.name.toLowerCase()), 'duplicate name ' + service.name)
    assert.ok(!domains.has(service.domain), 'duplicate domain ' + service.domain)
    names.add(service.name.toLowerCase())
    domains.add(service.domain)
    assert.match(service.icon.hex, /^[0-9A-F]{6}$/i, service.name)
    assert.match(service.icon.path, /^[Mm][\d.\s,-]/, service.name)
    assert.ok([undefined, 'evenodd'].includes(service.icon.fillRule), service.name)
  }
})

test('Short service names do not claim unrelated subscriptions', () => {
  for (const name of ['Xero', 'Maxon', 'Heyday', 'Makeup kit', 'Fallout 76', 'RingCentral', 'Boxing club'])
    assert.equal(discoverIcon(name), undefined, name)
  assert.equal(discoverIcon('YouTube TV').title, 'YouTube TV')
  assert.equal(discoverIcon('Meshy Pro').title, 'Meshy')
  assert.equal(discoverIcon('Plan', 'https://www.tripo3d.ai/pricing').title, 'Tripo')
  assert.equal(discoverIcon('Plan', 'https://platform.openai.com/settings').title, 'OpenAI')
  assert.equal(discoverIcon('Plan', 'https://chatgpt.com').title, 'ChatGPT')
})

test('Custom schedules preserve anniversary anchors and inclusive period ends', () => {
  const fortnight = { intervalUnit: 'day', intervalCount: 14, billingCycle: 'monthly' }
  const months = { intervalUnit: 'month', intervalCount: 2, billingCycle: 'monthly' }
  assert.equal(nextDate('2028-02-15', 'monthly', '2028-02-29', fortnight), '2028-03-14')
  assert.equal(periodEnd('2028-02-15', fortnight), '2028-02-28')
  assert.equal(nextDate('2027-12-31', 'monthly', '2028-02-29', months), '2028-04-30')
  assert.equal(nextDate('2028-01-31', 'monthly', '2028-02-10', months), '2028-03-31')
  assert.equal(paymentCount('2028-02-15', 'monthly', '2028-03-14', '2028-03-28', fortnight), 2)
  assert.equal(paymentCount('2027-12-31', 'monthly', '2028-08-31', '2028-02-29', months), 2)
  assert.equal(shiftDate('2028-03-03', -3), '2028-02-29')
})

test('Manual coverage recovers the original anniversary after a short month', () => {
  const monthly = { startDate: '2026-01-31', billingCycle: 'monthly' }
  assert.equal(periodEnd('2026-02-28', monthly), '2026-03-30')
  assert.equal(periodEnd('2026-02-16', monthly), '2026-03-15')
  assert.equal(periodEnd('2028-02-29', { ...monthly, intervalUnit: 'month', intervalCount: 2 }), '2028-04-29')
  assert.equal(periodEnd('2027-02-28', { startDate: '2024-02-29', billingCycle: 'yearly' }), '2028-02-28')
})

test('Transfers preserve custom intervals, pause, splits, and same-day reminders', () => {
  const service = {
    name: 'Teams',
    plan: 'Group',
    amount: 4,
    currency: 'USD',
    billingCycle: 'monthly',
    intervalUnit: 'day',
    intervalCount: 10,
    paused: 1,
    splitCount: 3,
    cancelNoticeDays: 3,
    reminderDays: 0,
    categoryId: 1,
    paymentMethodId: 1,
    startDate: '1950-02-15',
    nextBillingDate: '2029-02-10',
    status: 'active',
    renewalType: 'manual',
    notes: '',
    website: '',
  }
  const options = [{ id: 1, label: 'Other' }]
  const exported = exportRows([service], options, options)
  const parse = (data, csv = false) => preview(data, csv, options, options, (en) => en, '2028-02-01')
  for (const result of [parse(JSON.stringify(exported)), parse(Papa.unparse(exported), true)]) {
    assert.deepEqual(result.errors, [])
    assert.deepEqual(result.items, [service])
  }
  for (const change of [
    { intervalCount: 0 },
    { reminderDays: 366 },
    { splitCount: 101 },
    { paused: 0 },
    { intervalUnit: 'week' },
  ]) {
    assert.equal(parse(JSON.stringify([{ ...exported[0], ...change }])).errors.length, 1)
  }
})
