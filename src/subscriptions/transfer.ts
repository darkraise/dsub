import Papa from 'papaparse'
import { currencies, type Option, type Subscription } from '../types.ts'
import { validDate, intervalMonths, generatedPayments } from './dates.ts'

type Draft = Omit<Subscription, 'id' | 'revision' | 'cancelledAt'> & { cancelledAt?: string | null }
type ImportItem = Omit<Draft, 'categoryId' | 'paymentMethodId'> & {
  categoryId?: number
  paymentMethodId?: number
  categoryLabel?: string
  paymentMethodLabel?: string
}
type Kind = 'category' | 'paymentMethod'
type Mapping = { kind: Kind; label: string; key: string }
function keyFor(kind: Kind, label: string) {
  return kind + ':' + label.toLowerCase()
}
export function missingOptions(items: ImportItem[]) {
  const mappings = new Map<string, Mapping>()
  for (const item of items)
    for (const kind of ['category', 'paymentMethod'] as const) {
      const label = item[`${kind}Label`]
      if (label) {
        const key = keyFor(kind, label)
        if (!mappings.has(key)) mappings.set(key, { kind, label, key })
      }
    }
  return [...mappings.values()]
}
export function mapOptions(items: ImportItem[], choices: Record<string, string>) {
  return items.map((item) => {
    const result = { ...item }
    for (const kind of ['category', 'paymentMethod'] as const) {
      const label = item[`${kind}Label`]
      if (!label) continue
      const selected = choices[keyFor(kind, label)]
      if (!selected) throw new Error('Unresolved option')
      if (selected !== 'create') {
        result[`${kind}Id`] = Number(selected)
        delete result[`${kind}Label`]
      }
    }
    return result
  })
}
type Translate = (en: string, zh: string) => string

export function download(rows: object[], filename: string, format: 'json' | 'csv') {
  const csv = format === 'csv'
  const content = csv
    ? '\uFEFF' + Papa.unparse(rows, { escapeFormulae: true })
    : JSON.stringify(rows, null, 2)
  const link = document.createElement('a')
  link.download = filename + '.' + format
  link.href = URL.createObjectURL(
    new Blob([content], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' }),
  )
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function exportRows(rows: Draft[], categories: Option[], methods: Option[]) {
  return rows.map((s) => ({
    name: s.name,
    plan: s.plan,
    amount: s.amount,
    currency: s.currency,
    category: categories.find((c) => c.id === s.categoryId)?.label,
    paymentMethod: methods.find((m) => m.id === s.paymentMethodId)?.label,
    billingCycle: s.billingCycle,
    intervalUnit: s.intervalUnit ?? '',
    intervalCount: s.intervalUnit ? (s.intervalCount ?? 1) : '',
    cancelNoticeDays: s.cancelNoticeDays ?? '',
    reminderDays: s.reminderDays ?? '',
    splitCount: s.splitCount ?? '',
    paused: s.paused ?? '',
    startDate: s.startDate,
    nextBillingDate: s.nextBillingDate,
    status: s.status,
    cancelledAt: s.cancelledAt ?? '',
    renewalType: s.renewalType,
    website: s.website,
    notes: s.notes,
  }))
}

function readRows(text: string, csv: boolean, t: Translate): unknown[] {
  if (csv) {
    const parsed = Papa.parse(text, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (key) => key.trim(),
    })
    if (parsed.errors.length) {
      throw new Error(t('Check your CSV file', '请检查 CSV 文件') + ' · ' + parsed.errors[0].message)
    }
    return parsed.data
  }

  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(t('Invalid JSON file', 'JSON 文件格式无效'))
  }
  const rows = Array.isArray(data) ? data : (data?.state?.subscriptions ?? data?.subscriptions)
  if (!Array.isArray(rows)) throw new Error(t('Expected an array of subscriptions', '需要订阅数组'))
  return rows
}

const aliases = new Map(
  Object.entries({
    'video streaming': 'entertainment',
    video: 'entertainment',
    'music streaming': 'music',
    'news & magazines': 'news',
    cloud: 'cloud storage',
    game: 'games',
    crypto: 'cryptocurrency',
  }),
)

function resolveOption(options: Option[], value: unknown, id: unknown, field: string): number | string {
  // Prefer portable labels over database IDs from a different installation.
  const raw = value && typeof value === 'object' && 'label' in value ? value.label : value
  if (raw != null && typeof raw !== 'string' && typeof raw !== 'number') throw new Error(field)
  const label = String(raw || '')
    .trim()
    .toLowerCase()
  const selected = label
    ? (options.find((o) => o.label.toLowerCase() === label) ??
      options.find((o) => o.label.toLowerCase() === aliases.get(label)) ??
      options.find((o) => o.label.toLowerCase().replaceAll(' ', '') === label))
    : id
      ? options.find((o) => o.id === Number(id))
      : (options.find((o) => o.label.toLowerCase() === 'other') ?? options[0])
  if (!selected && label) return String(raw).trim()
  if (!selected) throw new Error(field + ' (' + (raw || id || '—') + ')')
  return selected.id
}

function parseRow(input: unknown, categories: Option[], methods: Option[], t: Translate): ImportItem {
  if (!input || typeof input !== 'object') throw new Error(t('Invalid row', '无效行'))
  const row = input as Record<string, unknown>
  function read(key: string, fallback = '') {
    const value = row[key]
    if (value == null) return fallback
    if (typeof value !== 'string' && typeof value !== 'number') throw new Error(key)
    return String(value).trim() || fallback
  }
  function integer(key: string, min: number, max: number) {
    const value = Number(read(key))
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(key)
    return value
  }
  const unit = read('intervalUnit')
  if (unit && unit !== 'day' && unit !== 'month') throw new Error('intervalUnit')
  if (!unit && read('intervalCount')) throw new Error('intervalUnit')
  const name = read('name')
  const amount = Number(read('amount', 'NaN'))
  const currency = read('currency').toUpperCase()
  const billingCycle = read('billingCycle').toLowerCase() as Draft['billingCycle']
  const nextBillingDate = read('nextBillingDate')
  const startDate = read('startDate', nextBillingDate)
  const renewalType = read('renewalType', 'manual').toLowerCase()
  const status = read('status', 'active').toLowerCase()
  const cancelledAt = read('cancelledAt')
  const website = read('website')
  if (!name || name.length > 120) throw new Error('name')
  if (read('plan').length > 120) throw new Error('plan')
  if (read('notes').length > 4000) throw new Error('notes')
  if (website.length > 2048) throw new Error('website')
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e12) throw new Error('amount')
  if (!currencies.some((c) => c === currency)) throw new Error('currency')
  if (!validDate(nextBillingDate)) throw new Error('nextBillingDate')
  if (!validDate(startDate) || startDate > nextBillingDate) throw new Error('startDate')
  if (!Object.hasOwn(intervalMonths, billingCycle)) throw new Error('billingCycle')
  if (renewalType !== 'manual' && renewalType !== 'auto') throw new Error('renewalType')
  if (status !== 'active' && status !== 'trial' && status !== 'cancelled') throw new Error('status')
  if (status === 'cancelled' && cancelledAt && !validDate(cancelledAt)) throw new Error('cancelledAt')
  if (website && (!URL.canParse(website) || !/^https?:\/\//i.test(website))) throw new Error('website')
  const category = resolveOption(categories, row.category, row.categoryId, t('Unknown category', '未知类别'))
  const method = resolveOption(
    methods,
    row.paymentMethod,
    row.paymentMethodId,
    t('Unknown payment method', '未知付款方式'),
  )
  return {
    name,
    amount,
    currency,
    billingCycle,
    ...(unit === 'day' || unit === 'month'
      ? { intervalUnit: unit, intervalCount: integer('intervalCount', 1, 365) }
      : {}),
    ...(read('cancelNoticeDays') ? { cancelNoticeDays: integer('cancelNoticeDays', 0, 365) } : {}),
    ...(read('reminderDays') ? { reminderDays: integer('reminderDays', 0, 365) } : {}),
    ...(read('splitCount') ? { splitCount: integer('splitCount', 1, 100) } : {}),
    ...(read('paused') ? { paused: integer('paused', 0, 1) } : {}),
    nextBillingDate,
    startDate,
    renewalType,
    status,
    ...(status === 'cancelled' && cancelledAt ? { cancelledAt } : {}),
    website,
    plan: read('plan'),
    notes: read('notes'),
    ...(typeof category === 'number' ? { categoryId: category } : { categoryLabel: category }),
    ...(typeof method === 'number' ? { paymentMethodId: method } : { paymentMethodLabel: method }),
  }
}

export function preview(
  text: string,
  csv: boolean,
  categories: Option[],
  methods: Option[],
  t: Translate,
  today?: string,
) {
  const rows = readRows(text.replace(/^\uFEFF/, ''), csv, t)
  if (!rows.length) throw new Error(t('No subscriptions in this file', '文件中没有订阅'))
  if (rows.length > 1000)
    throw new Error(t('Import up to 1,000 subscriptions at once', '一次最多导入 1,000 个订阅'))
  const items: ImportItem[] = []
  const errors: string[] = []
  rows.forEach((row, i) => {
    try {
      const item = parseRow(row, categories, methods, t)
      if (today && generatedPayments(item, today) > 1200) {
        throw new Error(
          t(
            'Choose a start date within 1,200 billing cycles.',
            '请选择最近 1,200 个账单周期以内的开始日期。',
          ),
        )
      }
      items.push(item)
    } catch (err) {
      errors.push(
        t('Check row ', '请检查行 ') +
          (i + (csv ? 2 : 1)) +
          ' · ' +
          (err instanceof Error ? err.message : ''),
      )
    }
  })
  return { items, errors }
}
