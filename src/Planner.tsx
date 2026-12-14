import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { addDays, addMonths, format, getDaysInMonth, parseISO, startOfWeek } from 'date-fns'
import {
  Alert,
  Button,
  Card,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogContent,
  DialogTitle,
  Input,
  Label,
  Progress,
  Spinner,
} from 'darkraise-ui'
import {
  CalendarDays,
  CalendarSync,
  Check,
  ChevronDown,
  PiggyBank,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Link2,
  Link2Off,
  Pencil,
  Target,
  Wallet,
} from 'lucide-react'
import { useApp } from './app'
import { Action, Form } from './ui'
import { ServiceIcon } from './ServiceIcon'
import './planner.css'

type Totals = { month: string; recorded: number; projected: number }
type Budget = { monthly: number; annual: number }
type Entry = {
  subscriptionId: number
  kind: 'renewal' | 'deadline' | 'recorded'
  day: string
  amount: number
  billingDate?: string
}
type Plan = {
  currency: string
  today: string
  monthly: Totals
  annual: Totals
  events: Entry[]
  months: Totals[]
  budget: Budget
  share: number
  savings: { subscriptionId: number; amount: number; count: number }[]
  feed: boolean
}
type View = { month: string; day: string }
const total = (b: Totals) => b.recorded + b.projected
const dayKey = (d: Date) => format(d, 'yyyy-MM-dd')
const asDate = (month: string) => parseISO(month + '-01')

function BudgetMeter({
  label,
  amount,
  limit,
  edit,
}: {
  label: string
  amount: number
  limit: number
  edit: () => void
}) {
  const { money, t } = useApp()
  const ratio = limit ? Math.round((amount * 100) / limit) : 0
  const over = amount > limit && limit > 0
  return (
    <section className="plan-meter" data-over={over}>
      <h3>{label}</h3>
      <div className="plan-values">
        <strong>{money(amount)}</strong>
        {limit > 0 && <span className="muted">/ {money(limit)}</span>}
      </div>
      {limit > 0 ? (
        <>
          <Progress aria-label={label} value={Math.min(100, ratio)} getValueLabel={() => ratio + '%'} />
          <small>
            {over
              ? t('Over by ', '超出 ') + money(amount - limit)
              : money(limit - amount) + t(' left', ' 剩余')}{' '}
            · {ratio}%
          </small>
        </>
      ) : (
        <Action className="plan-link" onClick={edit}>
          <Target size={15} />
          {t('Set a limit', '设置限额')}
        </Action>
      )}
    </section>
  )
}

function BudgetEditor({
  plan,
  saved,
  close,
}: {
  plan: Plan
  saved: (budget: Budget) => void
  close: () => void
}) {
  const { t, request } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const value = (key: keyof Budget) => {
      const raw = String(fields.get(key) ?? '')
        .trim()
        .replace(',', '.')
      return !raw ? 0 : /^\d*(?:\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN
    }
    const monthly = value('monthly'),
      annual = value('annual')
    if (![monthly, annual].every((v) => Number.isFinite(v) && v <= 1e12)) {
      setError(
        t(
          'Use positive amounts up to 1 trillion with at most two decimal places.',
          '请输入不超过一万亿且最多含两位小数的金额。',
        ),
      )
      return
    }
    setBusy(true)
    setError('')
    try {
      const budget = await request<Budget>('/planner', 'PUT', {
        monthly,
        annual,
        currency: plan.currency,
      })
      saved(budget)
    } catch {
      setError(t('Could not save your budget. Refresh and try again.', '无法保存预算，请刷新后重试。'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Form className="plan-fields" onSubmit={submit}>
      <p className="muted">
        {t(
          'Compare recorded and upcoming charges against your limits. Leave a field blank to remove its limit.',
          '将已记录和即将发生的费用与预算进行比较。留空即可取消限额。',
        )}
      </p>
      {(['monthly', 'annual'] as const).map((key) => (
        <div key={key}>
          <Label htmlFor={'budget-' + key}>
            {key === 'monthly' ? t('Monthly budget', '每月预算') : t('Annual budget', '年度预算')} ·{' '}
            {plan.currency}
          </Label>
          <Input
            id={'budget-' + key}
            name={key}
            inputMode="decimal"
            defaultValue={+plan.budget[key].toFixed(2) || ''}
            placeholder={t('No limit', '不限')}
          />
        </div>
      ))}
      {error && <Alert variant="destructive">{error}</Alert>}
      <div className="plan-actions">
        <Button variant="outline" disabled={busy} onClick={close}>
          {t('Cancel', '取消')}
        </Button>
        <Button type="submit" loading={busy}>
          {t('Save budget', '保存预算')}
        </Button>
      </div>
    </Form>
  )
}

function CalendarSyncPanel({
  active,
  update,
  close,
}: {
  active: boolean
  update: (active: boolean) => void
  close: () => void
}) {
  const { t, request, demo, setup, member } = useApp()
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [issue, setIssue] = useState('')
  async function change() {
    if (active && !confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    setIssue('')
    try {
      const resp = await request<{ path?: string }>('/calendar/feed', active ? 'DELETE' : 'POST')
      update(!active)
      setLink(resp.path ? new URL(resp.path, location.origin).href : '')
      setConfirm(false)
      setCopied(false)
    } catch {
      setIssue(t('Could not update the calendar link.', '无法更新日历链接。'))
    } finally {
      setBusy(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setIssue('')
    } catch {
      setIssue(t('Select the link and copy it manually.', '请选择链接并手动复制。'))
    }
  }
  return (
    <div className="plan-fields">
      <p className="muted">
        {t(
          'Includes renewals and cancellation deadlines from today through the next 11 calendar months.',
          '包含从今天到下一个 11 个自然月末的续订日期和取消截止日期。',
        )}
      </p>
      <Button variant="outline" asChild>
        <a href="/api/calendar.ics" download="dsub.ics">
          <Download size={17} />
          {t('Download iCal', '下载 iCal 文件')}
        </a>
      </Button>
      {!member && (
        <div className="plan-private">
          <h3>{t('Private calendar feed', '私人日历订阅')}</h3>
          {demo ? (
            <>
              <p className="muted">
                {t('Create an account to subscribe to a live calendar.', '创建账户后即可订阅实时日历。')}
              </p>
              <Button
                onClick={() => {
                  close()
                  setup()
                }}
              >
                {t('Create account', '创建账户')}
              </Button>
            </>
          ) : (
            <>
              <p className="muted">
                {t(
                  'Anyone with this link can see service names, amounts and dates. Your calendar app must be able to reach this server.',
                  '拥有此链接的任何人都可查看服务名称、金额和日期。日历应用需能访问本服务器。',
                )}
              </p>
              {link && (
                <>
                  <Label htmlFor="feed-link">
                    {t('Copy this link now. It is shown only once.', '请立即复制，此链接仅显示一次。')}
                  </Label>
                  <Input id="feed-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                  <Button variant="outline" onClick={copy}>
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    {copied ? t('Copied', '已复制') : t('Copy link', '复制链接')}
                  </Button>
                </>
              )}
              {active && !link && !confirm && (
                <p>
                  {t(
                    'A feed is active. Revoke it before creating a new link.',
                    '订阅链接已启用。请先撤销旧链接，再生成新链接。',
                  )}
                </p>
              )}
              {confirm && (
                <Alert variant="warning">
                  {t('Calendars using this link will stop updating.', '使用该链接的日历将停止更新。')}
                </Alert>
              )}
              <div className="plan-actions">
                {confirm && (
                  <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy}>
                    {t('Cancel', '取消')}
                  </Button>
                )}
                <Button
                  variant={confirm ? 'destructive' : active ? 'outline' : 'default'}
                  loading={busy}
                  onClick={change}
                >
                  {active ? <Link2Off size={16} /> : <Link2 size={16} />}
                  {confirm
                    ? t('Confirm revocation', '确认撤销')
                    : active
                      ? t('Revoke link', '撤销链接')
                      : t('Create private link', '创建私人链接')}
                </Button>
              </div>
              {issue && <Alert variant="destructive">{issue}</Alert>}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function MonthView({ data, view, navigate }: { data: Plan; view: View; navigate: (view: View) => void }) {
  const { t, settings, subscriptions, openSubscription, money } = useApp()
  const [limit, setLimit] = useState(20)
  const [deadlines, setDeadlines] = useState(false)
  const locale = settings.language
  const month = data.monthly.month
  const start = asDate(month)
  const first = startOfWeek(start, { weekStartsOn: 1 })
  const cells = Math.ceil((((start.getDay() + 6) % 7) + getDaysInMonth(start)) / 7) * 7
  const name = (d: Date, options: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale, options)
  const lookup = useMemo(() => new Map(subscriptions.map((s) => [s.id, s])), [subscriptions])
  const byDay = useMemo(() => {
    const map = new Map<string, Entry[]>()
    for (const e of data.events) {
      const items = map.get(e.day) || []
      items.push(e)
      map.set(e.day, items)
    }
    return map
  }, [data.events])
  const labels = {
    recorded: t('Recorded', '已记录'),
    renewal: t('Renewal', '续订'),
    deadline: t('Cancel by', '取消截止日'),
  }
  const shown = useMemo(() => {
    if (view.day) return byDay.get(view.day) || []
    const upcoming = data.events.findIndex((e) => e.day >= data.today)
    return upcoming > 0 ? [...data.events.slice(upcoming), ...data.events.slice(0, upcoming)] : data.events
  }, [data, view.day, byDay])
  const list = deadlines ? shown.filter((e) => e.kind === 'deadline') : shown
  const switchTo = (month: string, day = '') => {
    setLimit(20)
    setDeadlines(false)
    navigate({ month, day })
  }
  const count = data.events.filter((e) => e.kind === 'deadline').length
  return (
    <div className="plan-layout">
      <Card className="card plan-calendar">
        <header className="plan-between">
          <h2 aria-live="polite">{name(start, { month: 'long', year: 'numeric' })}</h2>
          <div className="plan-actions">
            <Button
              size="icon"
              variant="outline"
              aria-label={t('Previous month', '上个月')}
              disabled={month === format(addMonths(asDate(data.today.slice(0, 7)), -12), 'yyyy-MM')}
              onClick={() => switchTo(format(addMonths(start, -1), 'yyyy-MM'))}
            >
              <ChevronLeft size={17} />
            </Button>
            <Button size="sm" variant="outline" onClick={() => switchTo(data.today.slice(0, 7), data.today)}>
              {t('Today', '今天')}
            </Button>
            <Button
              size="icon"
              variant="outline"
              aria-label={t('Next month', '下个月')}
              disabled={month === data.months[11].month}
              onClick={() => switchTo(format(addMonths(start, 1), 'yyyy-MM'))}
            >
              <ChevronRight size={17} />
            </Button>
          </div>
        </header>
        <div className="plan-week">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{name(addDays(first, i), { weekday: 'short' })}</span>
          ))}
        </div>
        <div className="plan-grid">
          {Array.from({ length: cells }, (_, i) => {
            const day = addDays(first, i),
              key = dayKey(day)
            if (!key.startsWith(month))
              return (
                <span className="plan-outside" key={key}>
                  {day.getDate()}
                </span>
              )
            const events = byDay.get(key) || []
            const billed = events.filter((e) => e.kind !== 'deadline')
            const sum = billed.reduce((s, e) => s + e.amount, 0)
            const due = events.some((e) => e.kind === 'deadline')
            const details = [
              name(day, { dateStyle: 'full' }),
              billed.length ? money(sum) : '',
              due ? labels.deadline : '',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <Action
                key={key}
                className="plan-day"
                aria-label={details}
                aria-current={key === data.today ? 'date' : undefined}
                aria-pressed={view.day === key}
                onClick={() => switchTo(month, key === view.day ? '' : key)}
              >
                <span className="plan-day-index">
                  {day.getDate()}
                  {due && <i className="plan-deadline" />}
                </span>
                {!!events.length && (
                  <span className="plan-logos">
                    {events.slice(0, 2).map((e, j) => (
                      <ServiceIcon
                        key={j}
                        name={lookup.get(e.subscriptionId)?.name || '?'}
                        website={lookup.get(e.subscriptionId)?.website}
                        size={19}
                      />
                    ))}
                    {events.length > 2 && <small>+{events.length - 2}</small>}
                  </span>
                )}
                {!!billed.length && (
                  <small className="plan-amount" data-paid={billed.every((e) => e.kind === 'recorded')}>
                    {money(sum)}
                  </small>
                )}
              </Action>
            )
          })}
        </div>
        <div className="plan-legend">
          <span>
            <i className="plan-paid" />
            {labels.recorded}
          </span>
          <span>
            <i className="plan-due" />
            {labels.renewal}
          </span>
          <span>
            <i className="plan-deadline" />
            {labels.deadline}
          </span>
        </div>
      </Card>
      <Card className="card plan-agenda">
        <header className="plan-between">
          <h2>
            {view.day
              ? name(parseISO(view.day), { month: 'short', day: 'numeric', weekday: 'short' })
              : t('Agenda', '日程')}
          </h2>
          {view.day ? (
            <Action className="plan-link" onClick={() => switchTo(month)}>
              {t('All days', '全部日期')}
            </Action>
          ) : (
            count > 0 && (
              <Action
                className="plan-filter"
                aria-pressed={deadlines}
                onClick={() => setDeadlines(!deadlines)}
              >
                {t('Deadlines', '截止日')} · {count}
              </Action>
            )
          )}
        </header>
        <div className="plan-items">
          {list.slice(0, limit).map((e, i) => {
            const service = lookup.get(e.subscriptionId)
            if (!service) return null
            const deadline = e.kind === 'deadline'
            return (
              <Action key={i} className="plan-entry" onClick={() => openSubscription(e.subscriptionId)}>
                <ServiceIcon name={service.name} website={service.website} size={32} />
                <span>
                  <strong>{service.name}</strong>
                  <small data-kind={e.kind}>
                    {name(parseISO(e.day), { month: 'short', day: 'numeric' })} · {labels[e.kind]}
                  </small>
                </span>
                {deadline ? (
                  <span className="plan-entry-date">
                    {t('Renews', '续订于')}
                    <br />
                    {name(parseISO(e.billingDate!), { month: 'short', day: 'numeric' })}
                  </span>
                ) : (
                  <b>{money(e.amount)}</b>
                )}
              </Action>
            )
          })}
          {!list.length && (
            <div className="plan-empty">
              <CalendarDays size={27} />
              <p>{t('Nothing scheduled', '暂无日程')}</p>
              {view.day ? (
                <Action className="plan-link" onClick={() => switchTo(month)}>
                  {t('Show entire month', '查看整月')}
                </Action>
              ) : (
                <Action className="plan-link" onClick={() => openSubscription()}>
                  {t('Add subscription', '添加订阅')}
                </Action>
              )}
            </div>
          )}
          {limit < list.length && (
            <Button variant="outline" size="sm" onClick={() => setLimit(limit + 20)}>
              {t('Show more', '显示更多')}
            </Button>
          )}
        </div>
      </Card>
    </div>
  )
}

function Forecast({ data, choose }: { data: Plan; choose: (month: string) => void }) {
  const { t, settings, money } = useApp()
  const peak = Math.max(...data.months.map(total), 1)
  return (
    <Card className="card plan-forecast">
      <header className="plan-between">
        <h2>{t('12-month forecast', '未来 12 个月预测')}</h2>
        <strong>{money(data.months.reduce((sum, b) => sum + total(b), 0))}</strong>
      </header>
      <div className="plan-bars">
        {data.months.map((b) => {
          const month = asDate(b.month)
          const label = month.toLocaleDateString(settings.language, { month: 'short' })
          const title =
            month.toLocaleDateString(settings.language, { month: 'long', year: 'numeric' }) +
            ' · ' +
            money(total(b))
          return (
            <Action
              key={b.month}
              title={title}
              className="plan-column"
              aria-pressed={data.monthly.month === b.month}
              onClick={() => choose(b.month)}
            >
              <span>
                <i
                  data-over={data.budget.monthly > 0 && total(b) > data.budget.monthly}
                  style={{ height: Math.max(2, (total(b) * 100) / peak) + '%' }}
                />
              </span>
              {label}
            </Action>
          )
        })}
      </div>
      <p className="muted">
        {t(
          'Recorded amounts include assumed charges. Estimates use the full price and current rates, and assume trials and manual plans renew.',
          '已记录金额包含推算费用。预测按全额和当前汇率计算，并假设试用和手动续订的服务均会续订。',
        )}
      </p>
    </Card>
  )
}

function Savings({ data }: { data: Plan }) {
  const { t, subscriptions, money, openSubscription, settings } = useApp()
  const cancelled = subscriptions.filter((s) => s.status === 'cancelled')
  const lookup = new Map(data.savings.map((s) => [s.subscriptionId, s]))
  const potential = data.savings.reduce((sum, item) => sum + item.amount, 0)
  const [limit, setLimit] = useState(10)
  const month = asDate(data.monthly.month).toLocaleDateString(settings.language, {
    month: 'short',
    year: 'numeric',
  })
  const recent = cancelled.filter((s) => s.cancelledAt?.startsWith(data.monthly.month)).length
  return (
    <Card className="card plan-savings">
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Action className="plan-expand">
            <PiggyBank size={20} />
            <span>{t('Cancellations and potential savings', '取消记录与预计节省')}</span>
            <strong>{money(potential)}</strong>
            <ChevronDown size={17} />
          </Action>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="plan-breakdown">
            <div className="plan-stats">
              <div>
                {t('Currently cancelled', '当前已取消')}
                <b>{cancelled.length}</b>
              </div>
              <div>
                {month} · {t('Cancelled', '已取消')}
                <b>{recent}</b>
              </div>
              <div>
                {month} · {t('Your share of upcoming costs', '您的待续订费用份额')}
                <b>{money(data.share)}</b>
              </div>
            </div>
            <p className="muted">
              {t(
                'Potential savings estimate the full charges that cancelled plans would add to the forecast. Actual savings depend on the provider. Your share divides upcoming costs evenly among participants.',
                '预计节省指已取消服务在预测期内可能产生的全部费用，实际节省取决于服务商。待续订费用由参与者平均分摊。',
              )}
            </p>
            {cancelled.slice(0, limit).map((s) => {
              const item = lookup.get(s.id)
              return (
                <Action key={s.id} className="plan-entry" onClick={() => openSubscription(s.id)}>
                  <ServiceIcon name={s.name} website={s.website} size={32} />
                  <span>
                    <strong>{s.name}</strong>
                    <small>
                      {s.cancelledAt || t('Date unknown', '日期未知')} ·{' '}
                      {t('Renewals avoided', '预计避免续订次数')} {item?.count ?? 0}
                    </small>
                  </span>
                  <b>{money(item?.amount ?? 0)}</b>
                </Action>
              )
            })}
            {cancelled.length > limit && (
              <Button variant="outline" size="sm" onClick={() => setLimit(limit + 10)}>
                {t('Show more', '显示更多')}
              </Button>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  )
}

export default function Planner() {
  const { t, subscriptions, settings, request, toast, money } = useApp()
  const [view, setView] = useState<View>({ month: '', day: '' })
  const [data, setData] = useState<Plan>()
  const [dialog, setDialog] = useState<'budget' | 'sync' | null>(null)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let cancelled = false
    setError(false)
    request<Plan>('/planner?month=' + view.month)
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
    return () => {
      cancelled = true
    }
  }, [view.month, request, subscriptions, settings, retry])
  if (error)
    return (
      <Alert variant="destructive">
        {t('Could not load the planner.', '无法加载计划。')}
        <Button variant="outline" onClick={() => setRetry((i) => i + 1)}>
          {t('Try again', '重试')}
        </Button>
      </Alert>
    )
  if (!data) return <Spinner aria-label={t('Loading planner', '正在加载计划')} />
  const edit = () => setDialog('budget')
  const close = () => setDialog(null)
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{t('Planner', '计划')}</h1>
          <p>{t('Renewals, cancellation deadlines and budgets', '续订、取消截止日期和预算')}</p>
        </div>
        <div className="plan-actions">
          <Button variant="outline" onClick={() => setDialog('sync')}>
            <CalendarSync size={16} />
            {t('Calendar sync', '同步日历')}
          </Button>
          <Button onClick={edit}>
            <Pencil size={16} />
            {t('Edit budget', '编辑预算')}
          </Button>
        </div>
      </header>
      <div className="stack plan-main">
        <Card className="card plan-summary">
          <section className="plan-highlight">
            <h3>
              <Wallet size={17} />
              {asDate(data.monthly.month).toLocaleDateString(settings.language, { month: 'long' })} ·{' '}
              {t('Total', '合计')}
            </h3>
            <strong>{money(total(data.monthly))}</strong>
            <small>
              {money(data.monthly.recorded)} {t('recorded', '已记录')} · {money(data.monthly.projected)}{' '}
              {t('upcoming', '待续订')}
            </small>
          </section>
          <BudgetMeter
            label={t('Monthly budget', '每月预算')}
            amount={total(data.monthly)}
            limit={data.budget.monthly}
            edit={edit}
          />
          <BudgetMeter
            label={data.annual.month + ' · ' + t('Annual budget', '年度预算')}
            amount={total(data.annual)}
            limit={data.budget.annual}
            edit={edit}
          />
        </Card>
        <MonthView key={data.monthly.month} data={data} view={view} navigate={setView} />
        <Forecast data={data} choose={(month) => setView({ month, day: '' })} />
        <Savings data={data} />
      </div>
      <Dialog
        open={!!dialog}
        onOpenChange={(value) => {
          if (!value) close()
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>
            {dialog === 'budget' ? t('Edit budget', '编辑预算') : t('Calendar sync', '同步日历')}
          </DialogTitle>
          {dialog === 'budget' && (
            <BudgetEditor
              plan={data}
              close={close}
              saved={(budget) => {
                setData({ ...data, budget })
                toast(t('Budget saved', '预算已保存'))
                close()
              }}
            />
          )}
          {dialog === 'sync' && (
            <CalendarSyncPanel
              active={data.feed}
              close={close}
              update={(feed) => setData({ ...data, feed })}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
