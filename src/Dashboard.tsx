import { useState } from 'react'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import {
  ArrowRight,
  CalendarDays,
  CalendarClock,
  ChevronRight,
  CreditCard,
  Plus,
  Wallet,
  TrendingUp,
  ReceiptText,
} from 'lucide-react'
import { Button, Card, EmptyState, ToggleGroup, ToggleGroupItem } from 'darkraise-ui'
import { Action, Choice } from './ui'
import { useApp } from './app'
import { ServiceIcon } from './ServiceIcon'
import { breakdown, currentDate, ledger, monthlyCosts, previous } from './analysis'
import { Ring, Trend } from './Charts'
import './dashboard.css'

export function Dashboard() {
  const {
    t,
    settings,
    subscriptions,
    openSubscription,
    recent: payments,
    totals,
    categories,
    go,
    money,
    convert,
    setMonth,
    setStatusFilter,
    setReportRange,
  } = useApp()
  const [count, setCount] = useState(12)
  const [recent, setRecent] = useState(false)
  const today = currentDate(settings.timezone)
  const month = today.slice(0, 7)
  const rows = ledger(subscriptions, payments, convert).filter((r) => r.paymentDate <= today)
  const costs = monthlyCosts(subscriptions, convert, today)
  const scheduled = subscriptions.filter(
    (s) => !s.paused && s.status === 'active' && s.startDate > today,
  ).length
  const due = subscriptions
    .filter((s) => !s.paused && s.status !== 'cancelled')
    .sort((a, b) => a.nextBillingDate.localeCompare(b.nextBillingDate))
  const days = (date: string) => differenceInCalendarDays(parseISO(date), parseISO(today))
  const soon = due.filter((s) => s.nextBillingDate >= today && days(s.nextBillingDate) <= 7)
  const spent = (key: string) =>
    totals.reduce((value, p) => (p.month.startsWith(key) ? value + convert(p.amount, p.currency) : value), 0)
  const paid = spent(month),
    last = spent(previous(month, 1))
  const date = (s: string, options: Intl.DateTimeFormatOptions) =>
    parseISO(s).toLocaleDateString(settings.language, options)
  const points = Array.from({ length: count }, (_, i) => {
    const key = previous(month, count - i - 1)
    return {
      key,
      label: date(key + '-01', { month: 'short' }),
      detail: date(key + '-01', { month: 'long', year: 'numeric' }),
      value: spent(key),
    }
  })
  const viewMonth = (key: string) => {
    setMonth(key)
    go('payments')
  }
  const annual = spent(today.slice(0, 4))
  const delta = last ? ((paid - last) * 100) / last : 0
  const trial = subscriptions.filter((s) => !s.paused && s.status === 'trial').length
  const unconfirmed = (key: string) =>
    totals.reduce((sum, p) => (p.month.startsWith(key) ? sum + convert(p.unconfirmed, p.currency) : sum), 0)
  const pendingMonth = unconfirmed(month),
    pendingYear = unconfirmed(today.slice(0, 4))
  const cycle = {
    monthly: t('Monthly', '每月'),
    yearly: t('Yearly', '每年'),
    quarterly: t('Quarterly', '每季度'),
    semiannual: t('Semiannual', '每半年'),
  }
  const list = recent
    ? rows
        .filter((r) => days(r.paymentDate) >= -7)
        .slice(0, 5)
        .map((r) => ({
          sub: r.subscription,
          category: r.categoryLabel,
          unverified: r.verification !== 'confirmed',
          when: r.paymentDate,
          amount: r.amount,
          currency: r.currency,
        }))
    : soon.slice(0, 5).map((s) => ({
        sub: s,
        unverified: false,
        category: categories.find((c) => c.id === s.categoryId)?.label,
        when: s.nextBillingDate,
        amount: s.amount,
        currency: s.currency,
      }))
  return (
    <div className="dashboard">
      <div className="page-head">
        <h1>{t('Dashboard', '仪表盘')}</h1>
        <div className="row dash-actions">
          <span className="dash-date">
            <CalendarDays size={16} />
            {date(today, { month: 'long', day: 'numeric', year: 'numeric' })}
          </span>
          <Button onClick={() => openSubscription()}>
            <Plus size={18} />
            {t('Add subscription', '添加订阅')}
          </Button>
        </div>
      </div>
      <div className="dash-grid">
        <div className="metrics">
          <Action className="card metric primary-stat" onClick={() => viewMonth(month)}>
            <svg viewBox="0 0 200 150" preserveAspectRatio="none" aria-hidden>
              {Array.from({ length: 24 }, (_, i) => (
                <path
                  key={i}
                  d={
                    'M' +
                    (12 + i * 5) +
                    ' 166 Q 130 ' +
                    (108 - i * 4) +
                    ' 156 ' +
                    (129 - i * 4) +
                    ' T 237 ' +
                    (5 - i * 6)
                  }
                  fill="none"
                  stroke="currentColor"
                  strokeWidth=".85"
                />
              ))}
            </svg>
            <div>
              <span>
                <Wallet />
              </span>
              {t('Monthly spend', '本月支出')}
            </div>
            <strong data-long={money(paid).length > 10 || undefined}>{money(paid)}</strong>
            <small>
              {pendingMonth > 0 ? (
                money(pendingMonth) + ' ' + t('unconfirmed', '未确认')
              ) : last > 0 ? (
                <>
                  <b>
                    {delta > 0 ? '↑ ' : delta < 0 ? '↓ ' : ''}
                    {Math.abs(delta).toFixed(1)}%
                  </b>{' '}
                  {t('vs last month', '较上月')}
                </>
              ) : (
                t('Paid this month', '本月已付')
              )}
            </small>
          </Action>
          <Action
            className="card metric"
            onClick={() => {
              setReportRange('year')
              go('reports')
            }}
          >
            <div>
              <span className="tint-green">
                <TrendingUp />
              </span>
              {t('Yearly spend', '全年支出')}
            </div>
            <strong data-long={money(annual).length > 10 || undefined}>{money(annual)}</strong>
            <small>
              {pendingYear > 0
                ? money(pendingYear) + ' ' + t('unconfirmed', '未确认')
                : t('Year to date', '年初至今') + ' · ' + today.slice(0, 4)}
            </small>
          </Action>
          <Action
            className="card metric"
            onClick={() => {
              setStatusFilter('active')
              go('subscriptions')
            }}
          >
            <div>
              <span className="tint-blue">
                <CreditCard />
              </span>
              {t('Active subscriptions', '有效订阅')}
            </div>
            <strong>{costs.length}</strong>
            <small>
              {scheduled
                ? t(
                    `${scheduled} scheduled · ${subscriptions.length} total`,
                    `计划中 ${scheduled} · ${subscriptions.length} 项订阅`,
                  )
                : t(
                    `${trial} free trial${trial === 1 ? '' : 's'} · ${subscriptions.length} total`,
                    `${trial} 个试用 · ${subscriptions.length} 项订阅`,
                  )}
            </small>
          </Action>
          <Action
            className="card metric"
            onClick={() => {
              setRecent(false)
              document.getElementById('upcoming')?.scrollIntoView({ behavior: 'smooth' })
            }}
          >
            <div>
              <span className="tint-orange">
                <CalendarClock />
              </span>
              {t('Renewals due', '即将续费')}
            </div>
            <strong>{soon.length}</strong>
            <small>
              {t('Next 7 days', '未来7天')} ·{' '}
              {money(soon.reduce((a, s) => a + convert(s.amount, s.currency), 0))}
            </small>
          </Action>
        </div>
        <div className="charts-grid">
          <Card className="card chart-panel">
            <header>
              <h2>{t('Spending overview', '支出概览')}</h2>
              <Choice
                className="range-select"
                value={count}
                onChange={(value) => setCount(+value)}
                label={t('Spending range', '支出时间范围')}
                options={[3, 6, 12].map((n) => ({
                  value: n,
                  label: t('Last ' + n + ' months', '最近' + n + '个月'),
                }))}
              />
            </header>
            <Trend data={points} select={(p) => viewMonth(p.key)} />
          </Card>
          <Card className="card chart-panel category-chart">
            <header>
              <h2>{t('Projected monthly costs', '预计每月支出')}</h2>
              <Action
                className="icon-btn"
                onClick={() => go('reports')}
                aria-label={t('View reports', '查看报告')}
              >
                <ArrowRight size={18} />
              </Action>
            </header>
            <Ring data={breakdown(costs, categories, 'categoryId')} label={t('Per month', '每月')} />
          </Card>
        </div>
        <Card className="card dash-table" id="upcoming">
          <header>
            <ToggleGroup
              type="single"
              className="table-tabs"
              aria-label={t('Activity', '近期动态')}
              value={recent ? 'paid' : 'due'}
              onValueChange={(key) => key && setRecent(key === 'paid')}
            >
              <ToggleGroupItem value="due">{t('Upcoming renewals', '即将续费')}</ToggleGroupItem>
              <ToggleGroupItem value="paid">{t('Recently paid', '最近付款')}</ToggleGroupItem>
            </ToggleGroup>
            <Action className="view-all" onClick={() => (recent ? viewMonth('') : go('subscriptions'))}>
              {t('View all', '查看全部')}
              <ArrowRight size={15} />
            </Action>
          </header>
          {list.length > 0 ? (
            <>
              <div className="dash-line column-titles">
                <span>{t('Subscription', '订阅')}</span>
                <span>{t('Category', '分类')}</span>
                <span>{t('Billing cycle', '周期')}</span>
                <span>{recent ? t('Payment date', '付款日期') : t('Renewal date', '续费日期')}</span>
                <span>{t('Amount', '金额')}</span>
                <span />
              </div>
              {list.map(({ sub: s, category, when, amount, currency, unverified }, index) => {
                const left = days(when)
                return (
                  <Action className="dash-line" key={index} onClick={() => openSubscription(s.id)}>
                    <div className="dash-service">
                      <ServiceIcon name={s.name} website={s.website} size={36} />
                      <span>
                        <b>{s.name}</b>
                        <small>{s.plan}</small>
                      </span>
                    </div>
                    <span>{category}</span>
                    <span>
                      {s.intervalUnit
                        ? s.intervalCount +
                          ' ' +
                          (s.intervalUnit === 'day' ? t('days', '天') : t('months', '个月'))
                        : cycle[s.billingCycle]}
                    </span>
                    <div className="date-cell">
                      {date(when, { month: 'short', day: 'numeric', year: 'numeric' })}
                      {unverified && <small>{t('Unverified', '未验证')}</small>}
                      {!recent && (
                        <small className={left < 2 ? 'urgent' : ''}>
                          {left < 0
                            ? t('Overdue', '逾期')
                            : left === 0
                              ? t('Today', '今天')
                              : left === 1
                                ? t('Tomorrow', '明天')
                                : t('In ' + left + ' days', left + '天后')}
                        </small>
                      )}
                    </div>
                    <b>
                      {settings.showOriginal ? money(amount, currency) : money(convert(amount, currency))}
                    </b>
                    <ChevronRight size={16} />
                  </Action>
                )
              })}
            </>
          ) : (
            <EmptyState
              className="empty-list"
              icon={<ReceiptText />}
              title={
                recent
                  ? t('No payments in the last 7 days', '过去7天内没有付款')
                  : t('No renewals in the next 7 days', '未来7天内没有续费')
              }
            />
          )}
        </Card>
      </div>
    </div>
  )
}
