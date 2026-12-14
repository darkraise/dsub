import { useState } from 'react'
import { Alert, Button, Checkbox, Textarea, Card, EmptyState, Label } from 'darkraise-ui'
import { Action, Choice, DateField, Form, Hint } from '../ui'
import { ArrowDownUp, Download, Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { useApp } from '../app'
import { ServiceIcon } from '../ServiceIcon'
import type { Payment, Subscription } from '../types'
import {
  AmountField,
  editPatch,
  FormActions,
  Panel,
  paymentStatuses,
  Price,
  SearchBox,
  Status,
  useDraft,
  useLabels,
  useSave,
} from './shared'
import { periodEnd, validDate } from './dates'
import { download } from './transfer'

type Edit = { subscription: Subscription; payment?: Payment; remove?: boolean }

const verifications = ['confirmed', 'assumed', 'unknown'] as const
function Verification({ payment: p }: { payment: Payment }) {
  const { t } = useApp()
  const { busy, save, error } = useSave()
  const value = p.status === 'succeeded' ? (p.verification ?? 'unknown') : p.status
  return (
    <div className="sub-verification">
      <Status value={value} />
      {(value === 'assumed' || value === 'unknown') && (
        <Action
          className="sub-link"
          disabled={busy}
          aria-label={t('Confirm payment', '确认付款')}
          onClick={() =>
            void save(
              '/payments/' + p.id,
              'PUT',
              { revision: p.revision, verification: 'confirmed' },
              t('Payment confirmed', '付款已确认'),
              () => {},
            )
          }
        >
          {t('Confirm', '确认')}
        </Action>
      )}
      {error && (
        <Alert className="sub-error" variant="destructive">
          {error}
        </Alert>
      )}
    </div>
  )
}

export function PaymentForm({
  edit,
  close,
  fixed = false,
}: {
  edit: Edit
  close: () => void
  fixed?: boolean
}) {
  const { t, subscriptions, payments, money } = useApp()
  const labels = useLabels()
  const { save, busy, error, code, resetError } = useSave()
  const draft = useDraft(close)
  const { payment: p } = edit
  const [service, setService] = useState(edit.subscription)
  const [amount, setAmount] = useState(String(p?.amount ?? service.amount))
  const [currency, setCurrency] = useState(p?.currency ?? service.currency)
  const [paid, setPaid] = useState(p?.paymentDate ?? labels.today)
  const [start, setStart] = useState(p?.periodStart ?? paid)
  const [endOverride, setEndOverride] = useState<string | null>(p?.periodEnd ?? null)
  const suggestedEnd = periodEnd(start, service)
  const end = endOverride ?? suggestedEnd
  const [remove, setRemove] = useState(edit.remove)
  const [status, setStatus] = useState<Payment['status']>(p?.status ?? 'succeeded')
  const [notes, setNotes] = useState(p?.notes ?? '')
  const [allowDuplicate, setAllowDuplicate] = useState(false)
  function changed() {
    draft.changed()
    resetError()
    setAllowDuplicate(false)
  }
  const duplicate = code === 'DUPLICATE_PAYMENT'
  const invalid =
    status === 'succeeded' && paid > labels.today
      ? t('A paid entry cannot be dated in the future.', '已付款记录的付款日期不能晚于今天。')
      : end && end < start
        ? t('The end of the billing period must be on or after its start.', '账期结束日期不能早于开始日期。')
        : ''
  const returnFromDelete = edit.remove
    ? close
    : () => {
        setRemove(false)
        resetError()
      }
  const title = p ? t('Edit payment', '编辑付款') : t('Add payment', '添加付款')

  if (p && remove)
    return (
      <Panel confirm title={t('Delete payment?', '删除付款记录？')} busy={busy} close={returnFromDelete}>
        <Form
          className="sub-flow"
          onSubmit={(e) => {
            e.preventDefault()
            void save(
              '/payments/' + p.id,
              'DELETE',
              { revision: p.revision },
              t('Payment deleted', '已删除付款记录'),
              close,
            )
          }}
        >
          <p>
            {service.name} · {money(p.amount, p.currency)} · {labels.date(p.paymentDate)}
          </p>
          <p className="muted">
            {t(
              'This payment will be permanently removed from your history and reports.',
              '该付款记录将从历史和报告中永久删除。',
            )}
          </p>
          <FormActions
            title={t('Delete payment', '删除付款')}
            close={returnFromDelete}
            busy={busy}
            danger
            error={error}
          />
        </Form>
      </Panel>
    )
  return (
    <Panel title={title} close={draft.dismiss} busy={busy}>
      {draft.confirmation}
      <Form
        className="sub-editor"
        onSubmit={async (e) => {
          e.preventDefault()
          if (invalid || (duplicate && !allowDuplicate)) return
          const body = {
            subscriptionId: service.id,
            amount: Number(amount),
            currency,
            paymentDate: paid,
            periodStart: start,
            periodEnd: end,
            status,
            notes,
          }
          const patch = await editPatch(
            p,
            p && payments.find((entry) => entry.id === p.id),
            body,
            t,
            draft.confirm,
          )
          if (!patch) return
          void save(
            p ? '/payments/' + p.id : '/payments',
            p ? 'PUT' : 'POST',
            duplicate && allowDuplicate ? { ...patch, allowDuplicate: true } : patch,
            p ? t('Payment updated', '已更新付款记录') : t('Payment added', '已添加付款记录'),
            close,
          )
        }}
      >
        <div className="sub-scroll sub-grid" onChange={changed}>
          {fixed || p ? (
            <div className="row sub-wide">
              <ServiceIcon name={service.name} website={service.website} size={32} />
              <span>
                <strong>{service.name}</strong> {service.plan}
                {p && (
                  <small className="muted" style={{ display: 'block' }}>
                    {p.paymentMethodLabel} · {p.categoryLabel}
                  </small>
                )}
              </span>
            </div>
          ) : (
            <div className="sub-field sub-wide">
              {t('Subscription', '订阅')}
              <Choice
                label={t('Subscription', '订阅')}
                value={service.id}
                options={subscriptions.map((s) => ({
                  value: s.id,
                  label: [s.name, s.plan].filter(Boolean).join(' '),
                }))}
                onChange={(id) => {
                  changed()
                  const value = subscriptions.find((s) => s.id === Number(id))!
                  setService(value)
                  setAmount(String(value.amount))
                  setCurrency(value.currency)
                }}
              />
            </div>
          )}
          <AmountField
            amount={amount}
            currency={currency}
            change={(a, c) => {
              changed()
              setAmount(a)
              setCurrency(c)
            }}
          />
          <div className="sub-field">
            {t('Payment date', '付款日期')}
            <DateField
              label={t('Payment date', '付款日期')}
              required
              value={paid}
              max={status === 'succeeded' ? labels.today : '9999-12-31'}
              onChange={(value) => {
                changed()
                setPaid(value)
                if (!p && paid === start) {
                  setStart(value)
                }
              }}
            />
          </div>
          <div className="sub-field">
            {t('Period start', '账期开始')}
            <DateField
              label={t('Period start', '账期开始')}
              required
              value={start}
              onChange={(value) => {
                changed()
                setStart(value)
              }}
            />
          </div>
          <div className="sub-field">
            {t('Period end', '账期结束')}
            <DateField
              label={t('Period end', '账期结束')}
              required
              value={end}
              min={start}
              onChange={(value) => {
                changed()
                setEndOverride(value)
              }}
            />
          </div>
          {endOverride !== null && validDate(suggestedEnd) && (
            <Action
              className="sub-link sub-wide sub-reset-date"
              type="button"
              onClick={() => {
                changed()
                setEndOverride(null)
              }}
            >
              {t('Use suggested date', '使用建议日期')} · {labels.date(suggestedEnd)}
            </Action>
          )}
          <div className="sub-field sub-wide">
            {t('Status', '状态')}
            <Choice
              label={t('Status', '状态')}
              value={status}
              options={paymentStatuses.map((value) => ({ value, label: labels[value] }))}
              onChange={(value) => {
                changed()
                setStatus(value as Payment['status'])
              }}
            />
          </div>
          <Label className="sub-field sub-wide">
            {t('Notes', '备注')}
            <Textarea
              className="field"
              name="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={4000}
              rows={2}
            />
          </Label>
        </div>
        <FormActions
          title={p ? t('Save changes', '保存更改') : title}
          close={draft.dismiss}
          busy={busy}
          error={invalid || error}
          disabled={!!invalid || (duplicate && !allowDuplicate)}
        >
          {duplicate && (
            <Label className="row sub-confirm">
              <Checkbox
                checked={allowDuplicate}
                aria-label={t('Record a duplicate payment', '记录重复付款')}
                onCheckedChange={(v) => setAllowDuplicate(v === true)}
              />
              {t('Record a duplicate payment', '记录重复付款')}
            </Label>
          )}
          {p && (
            <Action
              type="button"
              className="sub-delete"
              onClick={() => {
                resetError()
                setRemove(true)
              }}
              disabled={busy}
            >
              <Trash2 size={16} />
              {t('Delete', '删除')}
            </Action>
          )}
        </FormActions>
      </Form>
    </Panel>
  )
}

export function Ledger({ service, edit }: { service?: Subscription; edit: (value: Edit) => void }) {
  const { t, subscriptions, payments, month, setMonth, openSubscription, convert, money, settings } = useApp()
  const labels = useLabels()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [asc, setAsc] = useState(false)
  const [limit, setLimit] = useState(service ? 10 : 25)
  const [localMonth, setLocalMonth] = useState('')
  const activeMonth = service ? localMonth : month
  const needle = query.trim().toLowerCase()
  const changeMonth = service ? setLocalMonth : setMonth
  const byId = new Map(subscriptions.map((s) => [s.id, s]))
  const months = new Set([labels.today.slice(0, 7)])
  for (const p of payments)
    if (!service || p.subscriptionId === service.id) months.add(p.paymentDate.slice(0, 7))
  if (activeMonth) months.add(activeMonth)
  const monthLabel = new Intl.DateTimeFormat(settings.language === 'en' ? 'en-US' : settings.language, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const rows = payments.filter((p) => {
    if (
      (service && p.subscriptionId !== service.id) ||
      !p.paymentDate.startsWith(activeMonth) ||
      (status &&
        p.status !== status &&
        !(p.status === 'succeeded' && (p.verification ?? 'unknown') === status))
    )
      return false
    const s = byId.get(p.subscriptionId)
    if (!needle) return !!s
    return (
      s &&
      [
        s.name,
        s.plan,
        p.notes,
        p.amount,
        p.currency,
        p.paymentDate,
        p.periodStart,
        p.periodEnd,
        p.paymentMethodLabel,
        p.categoryLabel,
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  })
  // The server cursor already orders by paymentDate and id descending.
  if (asc) rows.reverse()
  const totals = { confirmed: 0, assumed: 0, unknown: 0 }
  for (const p of rows)
    if (p.status === 'succeeded' && p.paymentDate <= labels.today)
      totals[p.verification ?? 'unknown'] += convert(p.amount, p.currency)
  const filtered = !!(query || status || activeMonth)
  function clear() {
    setQuery('')
    setStatus('')
    changeMonth('')
  }
  function exportPayments() {
    download(
      rows.map((p) => ({
        name: byId.get(p.subscriptionId)!.name,
        plan: byId.get(p.subscriptionId)!.plan,
        paymentDate: p.paymentDate,
        periodStart: p.periodStart,
        periodEnd: p.periodEnd,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        verification: p.verification ?? 'unknown',
        paymentMethod: p.paymentMethodLabel,
        category: p.categoryLabel,
        notes: p.notes,
      })),
      'dsub-payments-' + (activeMonth || labels.today),
      'csv',
    )
  }
  return (
    <>
      <div className={service ? 'sub-inline-head' : 'page-head'}>
        {service ? <h3>{t('Payment history', '付款记录')}</h3> : <h1>{t('Payments', '付款记录')}</h1>}
        <div className="row sub-wrap">
          {!service && (
            <Button className="btn" variant="outline" disabled={!rows.length} onClick={exportPayments}>
              <Download size={16} />
              {t('Export CSV', '导出 CSV')}
            </Button>
          )}
          <Button
            className={service ? 'btn' : 'btn primary'}
            variant={service ? 'outline' : 'default'}
            size={service ? 'sm' : 'default'}
            disabled={!subscriptions.length}
            onClick={() => edit({ subscription: service ?? subscriptions[0] })}
          >
            <Plus size={16} />
            {t('Add payment', '添加付款')}
          </Button>
        </div>
      </div>
      <Card className={service ? 'sub-mini' : 'card sub-table'} border={service ? 'none' : 'default'}>
        <div className="sub-bar">
          <SearchBox label={t('Search payments', '搜索付款')} value={query} onChange={setQuery} />
          <Choice
            label={t('Status', '状态')}
            value={status}
            onChange={setStatus}
            className="sub-filter-choice"
            options={[
              { value: '', label: t('All statuses', '全部状态') },
              ...[...paymentStatuses, ...verifications].map((value) => ({ value, label: labels[value] })),
            ]}
          />
          <Choice
            label={t('Payment month', '付款月份')}
            value={activeMonth}
            onChange={changeMonth}
            className="sub-filter-choice"
            options={[
              { value: '', label: t('All months', '全部月份') },
              ...Array.from(months)
                .sort()
                .reverse()
                .map((value) => ({ value, label: monthLabel.format(new Date(value + '-01')) })),
            ]}
          />
          {filtered && (
            <Action className="sub-link" onClick={clear}>
              {t('Clear', '清除')}
            </Action>
          )}
        </div>
        <div className="sub-inline-head sub-stats">
          <Action className="row" onClick={() => setAsc(!asc)}>
            <ArrowDownUp size={14} />
            {asc ? t('Oldest first', '最早优先') : t('Newest first', '最新优先')}
          </Action>
          <div>
            {t(rows.length === 1 ? '1 record' : `${rows.length} records`, `${rows.length} 条记录`)} ·{' '}
            {labels.confirmed} <strong>{money(totals.confirmed)}</strong>
            {verifications.slice(1).map((k) =>
              totals[k] !== 0 ? (
                <span key={k}>
                  {' '}
                  · {labels[k]} <strong>{money(totals[k])}</strong>
                </span>
              ) : null,
            )}
          </div>
        </div>
        {!rows.length && (
          <EmptyState
            className="sub-empty"
            icon={<ReceiptText size={25} />}
            title={t('No payments found', '未找到付款记录')}
            action={
              <>
                {!subscriptions.length && (
                  <Action className="sub-link" onClick={() => openSubscription()}>
                    {t('Add a subscription first', '首先添加订阅')}
                  </Action>
                )}
                {filtered && (
                  <Action className="sub-link" onClick={clear}>
                    {t('Clear filters', '清除筛选')}
                  </Action>
                )}
              </>
            }
          />
        )}
        {rows.slice(0, limit).map((p) => {
          const subscription = byId.get(p.subscriptionId)!
          const action = { payment: p, subscription }
          return (
            <div key={p.id} className="sub-payment">
              {!service && (
                <Action className="sub-service" onClick={() => openSubscription(subscription.id)}>
                  <ServiceIcon name={subscription.name} website={subscription.website} size={36} />
                  <span>
                    <strong>{subscription.name}</strong>
                    <Hint text={p.paymentMethodLabel + ' · ' + p.categoryLabel}>
                      <small>
                        {p.paymentMethodLabel} · {p.categoryLabel}
                      </small>
                    </Hint>
                  </span>
                </Action>
              )}
              <Action className="sub-period" onClick={() => edit(action)}>
                <strong>{labels.date(p.paymentDate)}</strong>
                {service && (
                  <Hint text={p.paymentMethodLabel + ' · ' + p.categoryLabel}>
                    <small>
                      {p.paymentMethodLabel} · {p.categoryLabel}
                    </small>
                  </Hint>
                )}
                <small>
                  {labels.date(p.periodStart)} – {labels.date(p.periodEnd)}
                </small>
                {p.notes && (
                  <Hint text={p.notes}>
                    <small>{p.notes}</small>
                  </Hint>
                )}
              </Action>
              <Verification payment={p} />
              <Price item={p} />
              <div className="sub-tools">
                <Action
                  className="icon-btn"
                  title={t('Edit payment', '编辑付款')}
                  onClick={() => edit(action)}
                >
                  <Pencil size={15} />
                </Action>
                <Action
                  className="icon-btn"
                  title={t('Delete payment', '删除付款')}
                  onClick={() => edit({ ...action, remove: true })}
                >
                  <Trash2 size={15} />
                </Action>
              </div>
            </div>
          )
        })}
        {rows.length > limit && (
          <Action className="sub-link sub-more" onClick={() => setLimit(limit + 25)}>
            {t('Show more', '显示更多')}
          </Action>
        )}
      </Card>
    </>
  )
}

export function Payments() {
  const [edit, setEdit] = useState<Edit | null>(null)
  return (
    <>
      <Ledger edit={setEdit} />
      {edit && <PaymentForm edit={edit} close={() => setEdit(null)} />}
    </>
  )
}
