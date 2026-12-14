import { useMemo, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  Button,
  Input,
  Card,
  Label,
  ToggleGroup,
  ToggleGroupItem,
  Alert,
  Pagination,
} from 'darkraise-ui'
import { Action, Choice, DateField, Hint } from './ui'
import { ChevronRight, Download, ChartSpline, ChartColumnStacked } from 'lucide-react'
import {
  addDays,
  format,
  parseISO,
  endOfMonth,
  endOfYear,
  endOfQuarter,
  differenceInCalendarDays,
  differenceInMonths,
} from 'date-fns'
import { useApp } from './app'
import {
  breakdown,
  currentDate,
  reportLedger,
  historicalConverter,
  sum,
  within,
  previous,
  bucketEntries,
  type Entry,
} from './analysis'
import { Ring, Trend } from './Charts'
import { ServiceIcon } from './ServiceIcon'
import { download } from './subscriptions/transfer'
import './reports.css'

type Group = 'monthly' | 'quarterly' | 'yearly'
const end = { monthly: endOfMonth, quarterly: endOfQuarter, yearly: endOfYear }
const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const days = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a)) + 1
interface Summary {
  key: string
  label: string
  detail: string
  value: number
  entries: Entry[]
  daily: number
}

export default function Reports() {
  const {
    payments,
    subscriptions,
    settings,
    convert,
    t,
    money,
    categories: currentCategories,
    methods: currentMethods,
    reportRange,
    rateHistory,
  } = useApp()
  const today = currentDate(settings.timezone),
    year = Number(today.slice(0, 4))
  const [group, setGroup] = useState<Group>('monthly')
  const [range, setRange] = useState<string>(reportRange)
  const [customFrom, fromDate] = useState(previous(today.slice(0, 7), 11) + '-01')
  const [customTo, toDate] = useState(today)
  const [byMethod, setMethod] = useState(false)
  const [stacked, setStacked] = useState(false)
  const [accrual, setAccrual] = useState(false)
  const [detail, setDetail] = useState<string>()
  const [filter, setFilter] = useState(0)
  const [verification, setVerification] = useState('all')
  const [historical, setHistorical] = useState(false)
  const converter = useMemo(
    () => (historical ? historicalConverter(rateHistory, settings.currency, convert) : convert),
    [historical, rateHistory, settings.currency, convert],
  )
  const to = range === 'custom' ? customTo : range === 'last' ? year - 1 + '-12-31' : today
  const from =
    range === 'custom'
      ? customFrom
      : range === 'last'
        ? year - 1 + '-01-01'
        : range === 'year'
          ? year + '-01-01'
          : previous(today.slice(0, 7), Number(range) - 1) + '-01'
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(from) &&
    /^\d{4}-\d{2}-\d{2}$/.test(to) &&
    from <= to &&
    differenceInMonths(parseISO(to), parseISO(from)) < 120
  const { entries, categories, methods } = useMemo(
    () => reportLedger(subscriptions, payments, converter, currentCategories, currentMethods),
    [subscriptions, payments, converter, currentCategories, currentMethods],
  )
  const all = useMemo(
    () =>
      entries.filter(
        (e) =>
          (!filter || e.categoryId === filter) &&
          (verification === 'all' || (verification === 'confirmed') === (e.verification === 'confirmed')),
      ),
    [entries, filter, verification],
  )
  const rows = useMemo(() => (valid ? within(all, from, to, accrual) : []), [valid, all, from, to, accrual])
  const points = useMemo(() => {
    const label = (d: Date) =>
      group === 'monthly'
        ? d.toLocaleDateString(settings.language, { month: 'short', year: 'numeric' })
        : group === 'yearly'
          ? format(d, 'yyyy')
          : 'Q' + format(d, 'Q yyyy')
    const windows: { first: string; last: string; cursor: Date }[] = []
    if (valid) {
      for (let cursor = parseISO(from); cursor <= parseISO(to);) {
        const finish = end[group](cursor)
        const first = iso(cursor),
          last = iso(finish) < to ? iso(finish) : to
        windows.push({ first, last, cursor })
        cursor = addDays(finish, 1)
      }
    }
    const buckets = bucketEntries(all, windows, accrual)
    const short = group === 'monthly' && valid && differenceInMonths(parseISO(to), parseISO(from)) < 12
    return windows.map(({ first, last, cursor }, index): Summary => {
      const entries = buckets[index]
      const value = sum(entries)
      return {
        key: first,
        detail: label(cursor),
        label: short ? cursor.toLocaleDateString(settings.language, { month: 'short' }) : label(cursor),
        value,
        entries,
        daily: value / days(first, last),
      }
    })
  }, [all, from, to, group, settings.language, valid, accrual])
  const total = useMemo(() => sum(rows), [rows])
  const confirmed = useMemo(() => sum(rows.filter((r) => r.verification === 'confirmed')), [rows])
  const serviceCount = useMemo(() => new Set(rows.map((r) => r.subscriptionId)).size, [rows])
  const groupKey = byMethod ? 'paymentMethodId' : 'categoryId'
  const totals = useMemo(
    () => breakdown(rows, byMethod ? methods : categories, groupKey),
    [rows, byMethod, methods, categories, groupKey],
  )
  const segments =
    totals.length > 6 ? [...totals.slice(0, 5), { label: t('Remaining', '其余'), id: -1 }] : totals
  const trendData = stacked
    ? points.map((p) => {
        const amounts = new Map<number, number>()
        for (const entry of p.entries) {
          const id = entry[groupKey]
          amounts.set(id, (amounts.get(id) || 0) + entry.value)
        }
        const values = segments.map((s) => amounts.get(s.id) ?? 0)
        if (totals.length > 6) values[5] = Math.max(0, p.value - values.reduce((a, b) => a + b, 0))
        return { ...p, segments: values }
      })
    : points
  const selected = points.find((p) => p.key === detail)
  const groups = {
    monthly: t('Monthly', '按月'),
    quarterly: t('Quarterly', '按季'),
    yearly: t('Yearly', '按年'),
  }
  const columns = [t('Period', '期间'), t('Payments', '付款'), t('Daily average', '日均'), t('Total', '总额')]
  function save() {
    download(
      points.map((p) => ({
        period: p.detail,
        start: p.key,
        payments: p.entries.length,
        daily: p.daily.toFixed(2),
        total: p.value.toFixed(2),
        confirmed: sum(p.entries.filter((r) => r.verification === 'confirmed')).toFixed(2),
        unconfirmed: sum(p.entries.filter((r) => r.verification !== 'confirmed')).toFixed(2),
        rates: historical ? 'historical' : 'current',
        currency: settings.currency,
      })),
      'dsub-' + from + '-' + to,
      'csv',
    )
  }
  return (
    <div className="report-page">
      <div className="page-head">
        <h1>{t('Expense reports', '支出报告')}</h1>
        <Button variant="outline" onClick={save} disabled={!valid}>
          <Download size={16} />
          {t('Export CSV', '导出 CSV')}
        </Button>
      </div>
      <div className="stack">
        <div className="report-controls">
          <ToggleGroup
            type="single"
            className="report-group"
            aria-label={t('Group periods', '期间分组')}
            value={group}
            onValueChange={(value) => value && setGroup(value as Group)}
          >
            {(Object.keys(groups) as Group[]).map((g) => (
              <ToggleGroupItem key={g} value={g}>
                {groups[g]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Choice
            className="field"
            value={range}
            label={t('Date range', '日期范围')}
            onChange={setRange}
            options={[
              ...[3, 6, 12, 36].map((n) => ({
                value: n,
                label: t('Last ' + n + ' months', '最近' + n + '个月'),
              })),
              { value: 'year', label: t('This year', '今年') },
              { value: 'last', label: t('Last year', '去年') },
              { value: 'custom', label: t('Custom range', '自定义') },
            ]}
          />
          <Choice
            className="field"
            label={t('Category', '分类')}
            value={filter}
            onChange={(value) => setFilter(+value)}
            options={[
              { value: 0, label: t('All categories', '所有分类') },
              ...categories.map((c) => ({ value: c.id, label: c.label })),
            ]}
          />
          <Choice
            className="field"
            label={t('Accounting basis', '计算方式')}
            value={accrual ? 'allocated' : 'paid'}
            onChange={(value) => setAccrual(value === 'allocated')}
            options={[
              { value: 'paid', label: t('Payment date', '按付款日期') },
              { value: 'allocated', label: t('Spread over billing period', '按计费期间分摊') },
            ]}
          />
        </div>
        <div className="report-controls">
          <Choice
            className="field"
            label={t('Verification', '验证状态')}
            value={verification}
            onChange={setVerification}
            options={[
              { value: 'all', label: t('All payments', '全部付款') },
              { value: 'confirmed', label: t('Confirmed', '已确认') },
              { value: 'unconfirmed', label: t('Unconfirmed', '未确认') },
            ]}
          />
          <Choice
            className="field"
            label={t('Exchange rates', '汇率')}
            value={historical ? 'historical' : 'current'}
            onChange={(v) => setHistorical(v === 'historical')}
            options={[
              { value: 'current', label: t('Current rates', '当前汇率') },
              { value: 'historical', label: t('Historical rates', '历史汇率') },
            ]}
          />
          {valid && (
            <small className="muted">
              {money(confirmed)} {t('confirmed', '已确认')} · {money(Math.max(0, total - confirmed))}{' '}
              {t('unconfirmed', '未确认')}
            </small>
          )}
        </div>
        {historical && (
          <small className="muted">
            {t(
              'Uses the last rate saved on or before each payment date. Earlier payments use current rates.',
              '使用付款日当天或之前最后保存的汇率。更早的付款使用当前汇率。',
            )}
          </small>
        )}
        {range === 'custom' && (
          <div className="report-controls">
            <Label>
              {t('From', '从')}
              <DateField label={t('From', '从')} value={customFrom} onChange={fromDate} />
            </Label>
            <Label>
              {t('To', '至')}
              <DateField label={t('To', '至')} value={customTo} onChange={toDate} />
            </Label>
          </div>
        )}
        {!valid ? (
          <Alert variant="destructive">
            {t('Choose a valid date range of up to 10 years.', '请选择不超过10年的有效日期范围。')}
          </Alert>
        ) : (
          <>
            <Card className="card report-totals">
              <div>
                {t('Total spending', '总支出')}
                <b style={{ fontSize: `min(26px,${155 / money(total).length}cqw)` }}>{money(total)}</b>
              </div>
              <div>
                {t('Daily average', '日均')}
                <b style={{ fontSize: `min(26px,${155 / money(total / days(from, to)).length}cqw)` }}>
                  {money(total / days(from, to))}
                </b>
              </div>
              <div>
                {t('Payments', '付款次数')}
                <b>{rows.length}</b>
              </div>
              <div>
                {t('Subscriptions', '订阅数')}
                <b>{serviceCount}</b>
              </div>
            </Card>
            <div className="charts-grid">
              <Card className="card chart-panel">
                <header>
                  <h2>{t('Spending trend', '支出趋势')}</h2>
                  <ToggleGroup
                    type="single"
                    className="chart-mode"
                    aria-label={t('Chart type', '图表类型')}
                    value={stacked ? 'stacked' : 'total'}
                    onValueChange={(v) => v && setStacked(v === 'stacked')}
                  >
                    <Hint text={t('Total spending', '总支出')}>
                      <ToggleGroupItem value="total" aria-label={t('Total spending', '总支出')}>
                        <ChartSpline size={17} />
                      </ToggleGroupItem>
                    </Hint>
                    <Hint text={t('Stacked breakdown', '堆叠明细')}>
                      <ToggleGroupItem value="stacked" aria-label={t('Stacked breakdown', '堆叠明细')}>
                        <ChartColumnStacked size={17} />
                      </ToggleGroupItem>
                    </Hint>
                  </ToggleGroup>
                </header>
                <Trend
                  data={trendData}
                  segments={stacked ? segments.map((s) => s.label) : undefined}
                  select={(p) => setDetail(p.key)}
                />
              </Card>
              <Card className="card chart-panel">
                <header>
                  <h2>{t('Breakdown', '支出明细')}</h2>
                  <Choice
                    className="field"
                    value={byMethod ? 'method' : 'category'}
                    label={t('Group by', '分组')}
                    onChange={(value) => setMethod(value === 'method')}
                    options={[
                      { value: 'category', label: t('Category', '分类') },
                      { value: 'method', label: t('Payment method', '付款方式') },
                    ]}
                  />
                </header>
                <Ring label={t('Total', '合计')} data={totals} />
              </Card>
            </div>
            <Card className="card report-table">
              <h2>{t('Period details', '期间明细')}</h2>
              <div>
                {columns.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
              {points
                .slice()
                .reverse()
                .map((p) => (
                  <Action key={p.key} onClick={() => setDetail(p.key)}>
                    <b>{p.detail}</b>
                    <span>{p.entries.length}</span>
                    <span>{money(p.daily)}</span>
                    <b>{money(p.value)}</b>
                    <ChevronRight size={16} />
                  </Action>
                ))}
            </Card>
          </>
        )}
      </div>
      <Dialog open={!!selected} onOpenChange={(v) => !v && setDetail(undefined)}>
        <DialogContent>
          <DialogTitle>
            {selected?.detail} · {money(selected?.value || 0)}
          </DialogTitle>
          {selected && <Details key={selected.key} entries={selected.entries} allocated={accrual} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}
function Details({ entries, allocated }: { entries: Entry[]; allocated: boolean }) {
  const { t, money, settings } = useApp()
  const [q, search] = useState('')
  const [page, setPage] = useState(0)
  const query = q.trim().toLowerCase()
  const rows = useMemo(
    () => (query ? entries.filter((r) => r.subscription.name.toLowerCase().includes(query)) : entries),
    [entries, query],
  )
  const limit = 30
  const lastPage = Math.max(0, Math.ceil(rows.length / limit) - 1)
  const active = Math.min(page, lastPage)
  const offset = active * limit
  return (
    <>
      <Input
        aria-label={t('Search', '搜索')}
        value={q}
        onChange={(e) => {
          search(e.target.value)
          setPage(0)
        }}
        placeholder={t('Search subscriptions', '搜索订阅')}
      />
      {lastPage > 0 && (
        <Pagination className="period-pages" aria-label={t('Payment pages', '付款分页')}>
          <Button size="sm" variant="outline" disabled={!active} onClick={() => setPage(active - 1)}>
            {t('Previous', '上一页')}
          </Button>
          <span aria-live="polite">
            {offset + 1}–{Math.min(rows.length, offset + limit)} / {rows.length}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={active === lastPage}
            onClick={() => setPage(active + 1)}
          >
            {t('Next', '下一页')}
          </Button>
        </Pagination>
      )}
      <div key={offset + query} className="period-details">
        {!rows.length && <p className="muted">{t('No matching payments', '暂无匹配付款')}</p>}
        {rows.slice(offset, offset + limit).map((r) => (
          <div className="row" key={r.id}>
            <ServiceIcon name={r.subscription.name} website={r.subscription.website} size={32} />
            <span>
              <b>{r.subscription.name}</b>
              <small>
                {r.paymentDate} · {money(r.amount, r.currency)} ·{' '}
                {r.verification === 'confirmed'
                  ? t('Confirmed', '已确认')
                  : r.verification === 'assumed'
                    ? t('Assumed', '推定')
                    : t('Unverified', '未验证')}
              </small>
            </span>
            <span>
              <b>{money(r.value)}</b>
              <small>{allocated ? t('Allocated', '分摊') : settings.currency}</small>
            </span>
          </div>
        ))}
      </div>
    </>
  )
}
