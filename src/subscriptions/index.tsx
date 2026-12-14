import { useState, type ComponentProps } from 'react'
import { Alert, Button, Card, EmptyState, ToggleGroup, ToggleGroupItem } from 'darkraise-ui'
import { Action, Choice, Form } from '../ui'
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  CreditCard,
  ListFilter,
  Pencil,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  WalletCards,
} from 'lucide-react'
import { useApp } from '../app'
import { ServiceIcon } from '../ServiceIcon'
import type { Subscription } from '../types'
import { shiftDate } from './dates'
import { DataActions } from './DataActions'
import { Ledger, PaymentForm } from './Payments'
import { SubscriptionForm } from './SubscriptionForm'
import {
  cycles,
  FormActions,
  Panel,
  Price,
  SearchBox,
  Status,
  subStatuses,
  useLabels,
  useSave,
} from './shared'
import './subscriptions.css'

export { DataActions }
export { Payments } from './Payments'

function cycleLabel(s: Subscription, labels: ReturnType<typeof useLabels>) {
  if (!s.intervalUnit) return labels[s.billingCycle]
  return (s.intervalCount ?? 1) + ' ' + (s.intervalUnit === 'day' ? labels.days : labels.months)
}

function Detail({ subscription: s }: { subscription: Subscription }) {
  const {
    t,
    categories,
    methods,
    payments,
    priceHistory,
    settings,
    closeSubscription: close,
    money,
  } = useApp()
  const labels = useLabels()
  const [mode, setMode] = useState<'details' | 'edit' | 'delete' | 'renew'>('details')
  const [pending, setPending] = useState(s)
  const [payment, setPayment] = useState<ComponentProps<typeof PaymentForm>['edit']>()
  const { busy, save, error, resetError } = useSave()
  const path = '/subscriptions/' + s.id
  const back = () => {
    setMode('details')
    resetError()
  }
  if (mode === 'edit') return <SubscriptionForm subscription={s} close={back} />
  if (mode === 'delete' || mode === 'renew') {
    const remove = mode === 'delete'
    const title = remove ? t('Delete subscription', '删除订阅') : t('Renew now', '立即续订')
    return (
      <Panel title={title} close={back} busy={busy} confirm>
        <Form
          className="sub-flow"
          onSubmit={(e) => {
            e.preventDefault()
            if (remove)
              void save(
                path,
                'DELETE',
                { revision: pending.revision },
                t('Subscription deleted', '已删除订阅'),
                close,
              )
            else
              void save(
                path + '/renew',
                'POST',
                { revision: pending.revision, expectedNextBillingDate: pending.nextBillingDate },
                t('Subscription renewed', '已续订'),
                back,
              )
          }}
        >
          <div className="row">
            <ServiceIcon name={pending.name} website={pending.website} size={34} />
            <strong>{pending.name}</strong>
            {pending.plan}
          </div>
          {remove ? (
            <p>
              {t(
                'This permanently deletes the subscription and all of its payment records.',
                '此操作会永久删除该订阅及其所有付款记录。',
              )}
            </p>
          ) : (
            <p>
              {t(
                `Record a ${money(pending.amount, pending.currency)} payment and advance the billing date by one cycle. This won’t charge your payment method.`,
                `记录一笔 ${money(pending.amount, pending.currency)} 的付款并将账单日期延后一个周期。不会实际扣款。`,
              )}
            </p>
          )}
          <FormActions title={title} close={back} danger={remove} busy={busy} error={error} />
        </Form>
      </Panel>
    )
  }
  if (payment) return <PaymentForm edit={payment} close={() => setPayment(undefined)} fixed />
  const successful = payments.filter(
    (p) =>
      p.subscriptionId === s.id &&
      p.status === 'succeeded' &&
      p.verification === 'confirmed' &&
      p.paymentDate <= labels.today,
  )
  const prices = priceHistory.filter((p) => p.subscriptionId === s.id).sort((a, b) => b.id - a.id)
  const last = successful[0]
  const paidThrough = successful.reduce((date, p) => (date > p.periodEnd ? date : p.periodEnd), '')
  const scheduled = !s.paused && s.status === 'active' && s.startDate > labels.today
  return (
    <Panel title={t('Subscription details', '订阅详情')} close={close}>
      <div className="sub-flow">
        <div className="sub-summary">
          <div className="sub-service">
            <ServiceIcon name={s.name} website={s.website} size={44} />
            <span>
              <h2>{s.name}</h2>
              <small>{s.plan}</small>
            </span>
          </div>
          <Status value={s.paused ? 'paused' : scheduled ? 'scheduled' : s.status} />
          <Price item={s} />
        </div>
        <dl className="sub-properties">
          <div>
            <dt>{t('Billing cycle', '账单周期')}</dt>
            <dd>{cycleLabel(s, labels)}</dd>
          </div>
          <div>
            <dt>{t('Renewal', '续订方式')}</dt>
            <dd>{labels[s.renewalType]}</dd>
          </div>
          <div>
            <dt>{t('Category', '类别')}</dt>
            <dd>{categories.find((o) => o.id === s.categoryId)?.label}</dd>
          </div>
          <div>
            <dt>{t('Payment method', '付款方式')}</dt>
            <dd>{methods.find((o) => o.id === s.paymentMethodId)?.label}</dd>
          </div>
          <div>
            <dt>{t('Start date', '开始日期')}</dt>
            <dd>{labels.date(s.startDate)}</dd>
          </div>
          <div>
            <dt>{t('Last payment', '上次付款')}</dt>
            <dd>{last ? labels.date(last.paymentDate) : '—'}</dd>
          </div>
          {s.status === 'cancelled' ? (
            <>
              <div>
                <dt>{t('Cancelled on', '取消日期')}</dt>
                <dd>{s.cancelledAt ? labels.date(s.cancelledAt) : '—'}</dd>
              </div>
              <div>
                <dt>{t('Paid through', '已付至')}</dt>
                <dd>{paidThrough ? labels.date(paidThrough) : '—'}</dd>
              </div>
            </>
          ) : (
            <div>
              <dt>{t('Next billing date', '下次账单日')}</dt>
              <dd>{labels.date(s.nextBillingDate)}</dd>
            </div>
          )}
          {!s.paused && s.status !== 'cancelled' && (
            <>
              <div>
                <dt>{t('Reminder', '提醒')}</dt>
                <dd>{labels.date(shiftDate(s.nextBillingDate, -(s.reminderDays ?? settings.daysBefore)))}</dd>
              </div>
              {!!s.cancelNoticeDays && (
                <div>
                  <dt>{t('Cancel by', '最迟取消日期')}</dt>
                  <dd>{labels.date(shiftDate(s.nextBillingDate, -s.cancelNoticeDays))}</dd>
                </div>
              )}
            </>
          )}
          {s.splitCount && s.splitCount > 1 ? (
            <div>
              <dt>
                {t('Per person', '每人')} × {s.splitCount}
              </dt>
              <dd>{money(s.amount / s.splitCount, s.currency)}</dd>
            </div>
          ) : null}
          {s.website && (
            <div>
              <dt>{t('Website', '网站')}</dt>
              <dd>
                <Action asChild className="sub-link">
                  <a href={s.website} rel="noreferrer" target="_blank">
                    {t('Visit website', '访问网站')}
                    <ArrowUpRight size={14} />
                  </a>
                </Action>
              </dd>
            </div>
          )}
          {s.notes && (
            <div className="sub-wide">
              <dt>{t('Notes', '备注')}</dt>
              <dd>{s.notes}</dd>
            </div>
          )}
        </dl>
        {error && (
          <Alert variant="destructive" className="sub-error">
            {error}
          </Alert>
        )}
        <div className="sub-actions">
          {s.status !== 'cancelled' && (
            <Button
              variant="outline"
              className="btn"
              disabled={busy}
              onClick={() =>
                void save(
                  path,
                  'PUT',
                  { revision: s.revision, paused: s.paused ? 0 : 1 },
                  t('Status updated', '状态已更新'),
                  back,
                )
              }
            >
              {s.paused ? <Play size={15} /> : <Pause size={15} />}
              {s.paused ? t('Resume', '恢复') : t('Pause', '暂停')}
            </Button>
          )}
          <Button variant="outline" className="btn" onClick={() => setMode('edit')}>
            <Pencil size={15} />
            {t('Edit', '编辑')}
          </Button>
          <Button
            disabled={!!s.paused || busy}
            className="btn primary"
            onClick={() => {
              setPending(s)
              setMode('renew')
            }}
          >
            <RefreshCw size={15} />
            {t('Renew now', '立即续订')}
          </Button>
          <Action
            className="sub-delete"
            style={{ order: -1 }}
            onClick={() => {
              setPending(s)
              setMode('delete')
            }}
          >
            <Trash2 size={15} />
            {t('Delete', '删除')}
          </Action>
        </div>
        {prices.length > 0 && (
          <div className="sub-prices">
            <h3>{t('Price history', '价格历史')}</h3>
            <dl>
              {prices.map((price) => (
                <div className="sub-inline-head" key={price.id}>
                  <dt>{labels.date(price.effectiveDate)}</dt>
                  <dd>
                    {money(price.amount, price.currency)} {price.currency}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <Ledger service={s} edit={setPayment} />
      </div>
    </Panel>
  )
}

export function SubscriptionDialogs() {
  const { selected, subscriptions, closeSubscription } = useApp()
  if (selected === 'new') return <SubscriptionForm close={closeSubscription} />
  const s = subscriptions.find((s) => s.id === selected)
  return s ? <Detail key={s.id} subscription={s} /> : null
}

function ServiceCard({ s }: { s: Subscription }) {
  const { t, categories, methods, openSubscription } = useApp()
  const { save, busy, error } = useSave()
  const labels = useLabels()
  const cancelled = s.status === 'cancelled'
  const scheduled = !s.paused && s.status === 'active' && s.startDate > labels.today
  const due = s.nextBillingDate === labels.today
  return (
    <Card className="card sub-item">
      <div className="sub-inline-head">
        <Action className="sub-service" onClick={() => openSubscription(s.id)}>
          <ServiceIcon name={s.name} website={s.website} size={42} />
          <span>
            <strong>{s.name}</strong>
            <small>{s.plan || categories.find((c) => c.id === s.categoryId)?.label}</small>
          </span>
        </Action>
        <Choice
          className={'sub-status sub-change ' + (s.paused ? 'paused' : scheduled ? 'scheduled' : s.status)}
          label={t('Status', '状态') + ' · ' + s.name}
          value={s.paused ? 'paused' : s.status}
          disabled={busy}
          options={subStatuses.map((value) => ({
            value,
            label: scheduled && value === 'active' ? labels.scheduled : labels[value],
          }))}
          onChange={(status) => {
            void save(
              '/subscriptions/' + s.id,
              'PUT',
              {
                status: status === 'paused' ? (s.status === 'trial' ? 'trial' : 'active') : status,
                paused: Number(status === 'paused'),
                revision: s.revision,
              },
              t('Status updated', '状态已更新'),
              () => {},
            )
          }}
        />
      </div>
      {error && (
        <Alert variant="destructive" className="sub-error">
          {error}
        </Alert>
      )}
      <div className="sub-charge">
        <Price item={s} />
        <small> / {cycleLabel(s, labels)}</small>
      </div>
      <div className="sub-inline-head sub-info">
        <span>
          <CreditCard size={15} />
          {methods.find((m) => m.id === s.paymentMethodId)?.label}
        </span>
        <span>{labels[s.renewalType]}</span>
      </div>
      <div className="sub-inline-head sub-info sub-due">
        <span>
          <CalendarDays size={15} />
          {s.paused
            ? labels.paused
            : cancelled
              ? t('Cancelled on', '取消日期')
              : scheduled
                ? t('Starts', '开始日期')
                : t('Next bill', '下次账单')}
        </span>
        <strong>
          {s.paused
            ? '—'
            : cancelled
              ? s.cancelledAt
                ? labels.date(s.cancelledAt)
                : '—'
              : scheduled
                ? labels.date(s.startDate)
                : due
                  ? t('Today', '今天')
                  : labels.date(s.nextBillingDate)}
        </strong>
      </div>
    </Card>
  )
}

export function Subscriptions() {
  const { t, subscriptions, categories, openSubscription, convert } = useApp()
  const labels = useLabels()
  const [query, setQuery] = useState('')
  const { statusFilter: status, setStatusFilter: setStatus } = useApp()
  const [sort, setSort] = useState('next')
  const [filters, setFilters] = useState(false)
  const [cats, setCats] = useState<number[]>([])
  const [periods, setPeriods] = useState<(typeof cycles)[number][]>([])
  const [limit, setLimit] = useState(36)
  const filterCount = cats.length + periods.length
  const effectiveStatus = (sub: Subscription) =>
    sub.paused ? 'paused' : sub.status === 'active' && sub.startDate > labels.today ? 'scheduled' : sub.status
  const hasScheduled = status === 'scheduled' || subscriptions.some((s) => effectiveStatus(s) === 'scheduled')
  const tabs = hasScheduled
    ? (['', 'active', 'scheduled', 'trial', 'paused', 'cancelled'] as const)
    : (['', ...subStatuses] as const)
  const rows = subscriptions.filter(
    (s) =>
      (!cats.length || cats.includes(s.categoryId)) &&
      (!periods.length || periods.includes(s.intervalUnit ? 'custom' : s.billingCycle)) &&
      [s.name, s.plan, s.notes, categories.find((o) => o.id === s.categoryId)?.label]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const visible = rows
    .filter((s) => !status || effectiveStatus(s) === status)
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'price') return convert(b.amount, b.currency) - convert(a.amount, a.currency)
      return a.nextBillingDate.localeCompare(b.nextBillingDate) * (sort === 'next' ? 1 : -1)
    })
  function clear() {
    setCats([])
    setPeriods([])
    setStatus('')
    setQuery('')
  }
  return (
    <>
      <div className="page-head">
        <h1>{t('Subscriptions', '订阅')}</h1>
        <div className="row sub-wrap">
          <DataActions />
          <Button className="btn primary" onClick={() => openSubscription()}>
            <Plus size={17} />
            {t('Add subscription', '添加订阅')}
          </Button>
        </div>
      </div>
      <div className="sub-controls">
        <ToggleGroup
          type="single"
          className="sub-tabs"
          aria-label={t('Filter by status', '按状态筛选')}
          value={status || 'all'}
          onValueChange={(value) => {
            if (value) setStatus(value === 'all' ? '' : (value as typeof status))
          }}
        >
          {tabs.map((v) => (
            <ToggleGroupItem key={v} value={v || 'all'}>
              {v ? labels[v] : t('All', '全部')}
              <span>{v ? rows.filter((s) => effectiveStatus(s) === v).length : rows.length}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="sub-bar">
          <SearchBox label={t('Search subscriptions', '搜索订阅')} value={query} onChange={setQuery} />
          <Button
            className="btn"
            variant="outline"
            aria-expanded={filters}
            onClick={() => setFilters(!filters)}
          >
            <ListFilter size={16} />
            {t('Filters', '筛选')}
            {filterCount ? ' (' + filterCount + ')' : ''}
          </Button>
          <Choice
            label={t('Sort by', '排序')}
            value={sort}
            onChange={setSort}
            className="sub-filter-choice"
            options={[
              { value: 'next', label: t('Next billing date', '下次账单日') },
              { value: 'last', label: t('Latest billing date', '最晚账单日') },
              { value: 'name', label: t('Name A–Z', '按名称排序') },
              { value: 'price', label: t('Highest price', '价格从高到低') },
            ]}
          />
        </div>
      </div>
      {filters && (
        <Card className="card sub-filters">
          <strong>{t('Category', '类别')}</strong>
          <ToggleGroup
            type="multiple"
            aria-label={t('Category', '类别')}
            value={cats.map(String)}
            onValueChange={(values) => setCats(values.map(Number))}
          >
            {categories.map((c) => (
              <ToggleGroupItem value={String(c.id)} key={c.id}>
                {cats.includes(c.id) && <Check size={14} />}
                {c.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <strong>{t('Billing cycle', '账单周期')}</strong>
          <ToggleGroup
            type="multiple"
            aria-label={t('Billing cycle', '账单周期')}
            value={periods}
            onValueChange={(values) => setPeriods(values as typeof periods)}
          >
            {cycles.map((c) => (
              <ToggleGroupItem key={c} value={c}>
                {periods.includes(c) && <Check size={14} />}
                {labels[c]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Action className="sub-link" onClick={clear}>
            {t('Clear filters', '清除筛选')}
          </Action>
        </Card>
      )}
      <div className="sub-cards">
        {visible.slice(0, limit).map((s) => (
          <ServiceCard key={s.id} s={s} />
        ))}
      </div>
      {visible.length > limit && (
        <Action className="sub-link sub-more" onClick={() => setLimit(limit + 36)}>
          {t('Show more', '显示更多')}
        </Action>
      )}
      {!visible.length && (
        <Card className="card">
          <EmptyState
            className="sub-empty"
            icon={<WalletCards size={32} />}
            title={t('No subscriptions found', '未找到订阅')}
            action={
              subscriptions.length ? (
                <Action className="sub-link" onClick={clear}>
                  {t('Clear filters', '清除筛选')}
                </Action>
              ) : (
                <Action className="sub-link" onClick={() => openSubscription()}>
                  {t('Add your first subscription', '添加第一个订阅')}
                </Action>
              )
            }
          />
        </Card>
      )}
    </>
  )
}
