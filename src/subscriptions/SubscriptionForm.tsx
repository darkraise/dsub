import { useState } from 'react'
import { Alert, Input, Textarea, Label } from 'darkraise-ui'
import { Action, Choice, DateField, Form, SearchChoice } from '../ui'
import { Check, Plus, X } from 'lucide-react'
import { useApp } from '../app'
import type { Option, Subscription } from '../types'
import { nextDate, generatedPayments, shiftDate, validDate } from './dates'
import { serviceTemplates } from './catalog'
import { ServiceIcon } from '../ServiceIcon'
import {
  AmountField,
  cycles,
  editPatch,
  FormActions,
  Panel,
  subStatuses,
  useDraft,
  useLabels,
  useSave,
} from './shared'

function OptionField({
  label,
  items,
  value,
  change,
  path,
  busy,
}: {
  label: string
  items: Option[]
  value: number | string
  change: (value: number | string) => void
  path: string
  busy: (value: boolean) => void
}) {
  const { t } = useApp()
  const { save, busy: saving, error } = useSave()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const selected = typeof value === 'string' ? items.find((o) => o.label === value)?.id : value
  async function add() {
    if (!name.trim()) return
    busy(true)
    await save(path, 'POST', { label: name.trim() }, t('Option added', '选项已添加'), () => {
      change(name.trim())
      setName('')
      setAdding(false)
    })
    busy(false)
  }
  return (
    <div className="sub-field">
      {label}
      <div className="row">
        {adding ? (
          <>
            <Input
              className="field"
              autoFocus
              maxLength={80}
              disabled={saving}
              aria-label={label}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void add()
                }
              }}
            />
            <Action
              type="button"
              className="icon-btn"
              disabled={saving || !name.trim()}
              aria-label={t('Save', '保存')}
              onClick={add}
            >
              <Check size={16} />
            </Action>
            <Action
              type="button"
              className="icon-btn"
              disabled={saving}
              aria-label={t('Cancel', '取消')}
              onClick={() => setAdding(false)}
            >
              <X size={16} />
            </Action>
          </>
        ) : (
          <>
            <Choice
              label={label}
              value={selected ?? ''}
              required
              placeholder={t('Select', '请选择')}
              options={items.map((item) => ({ value: item.id, label: item.label }))}
              onChange={(value) => change(Number(value))}
            />
            <Action
              className="icon-btn"
              type="button"
              title={t('Add ', '添加') + label}
              aria-label={t('Add ', '添加') + label}
              onClick={() => setAdding(true)}
            >
              <Plus size={17} />
            </Action>
          </>
        )}
      </div>
      {adding && error && (
        <Alert className="sub-error" variant="destructive">
          {error}
        </Alert>
      )}
    </div>
  )
}

function IntegerField({
  label,
  value,
  set,
  min,
  max,
  placeholder,
}: {
  label: string
  value: string
  set: (v: string) => void
  min: number
  max: number
  placeholder?: string
}) {
  const { t } = useApp()
  const valid =
    (!value && placeholder) || (/^\d+$/.test(value) && Number(value) >= min && Number(value) <= max)
  return (
    <Label className="sub-field">
      {label}
      <Input
        className="field"
        inputMode="numeric"
        required={!placeholder}
        value={value}
        placeholder={placeholder}
        ref={(node) => {
          node?.setCustomValidity(
            valid ? '' : t('Enter a whole number', '请输入整数') + ' (' + min + '–' + max + ')',
          )
        }}
        onChange={(e) => set(e.target.value)}
      />
    </Label>
  )
}

export function SubscriptionForm({
  subscription,
  close,
}: {
  subscription?: Subscription
  close: () => void
}) {
  const { settings, t, categories, methods, money } = useApp()
  const labels = useLabels()
  const { save, busy, error, resetError } = useSave()
  const [s] = useState(subscription)
  const draft = useDraft(close)
  function changed() {
    draft.changed()
    resetError()
  }
  const [renewalType, setRenewalType] = useState<Subscription['renewalType']>(s?.renewalType ?? 'manual')
  const [addingOption, setAddingOption] = useState(false)
  const [name, setName] = useState(s?.name ?? '')
  const [amount, setAmount] = useState(s?.amount.toString() ?? '')
  const [currency, setCurrency] = useState(s?.currency ?? settings.currency)
  const [category, setCategory] = useState<number | string>(
    s?.categoryId ?? categories.find((c) => c.label === 'Other')?.id ?? categories[0]?.id,
  )
  const [method, setMethod] = useState<number | string>(s?.paymentMethodId ?? methods[0]?.id)
  const [cycle, setCycle] = useState<Subscription['billingCycle']>(s?.billingCycle ?? 'monthly')
  const [start, setStart] = useState(s?.startDate ?? labels.today)
  const [website, setWebsite] = useState(s?.website ?? '')
  const [paused, setPaused] = useState(!!s?.paused)
  const [unit, setUnit] = useState<'day' | 'month' | null>(s?.intervalUnit ?? null)
  const [count, setCount] = useState(String(s?.intervalUnit ? s.intervalCount : 7))
  const [notice, setNotice] = useState(String(s?.cancelNoticeDays ?? 0))
  const [reminder, setReminder] = useState(String(s?.reminderDays ?? ''))
  const [split, setSplit] = useState(String(s?.splitCount ?? 1))
  const custom = {
    intervalUnit: unit,
    intervalCount: unit && Number(count) >= 1 && Number(count) <= 365 ? Number(count) : 1,
  }
  const [override, setOverride] = useState<string | null>(s?.nextBillingDate ?? null)
  const suggestion = nextDate(start, cycle, labels.today, custom)
  const next = override ?? suggestion
  const [status, setStatus] = useState<Subscription['status']>(s?.status ?? 'active')
  const title = s ? t('Edit subscription', '编辑订阅') : t('Add subscription', '添加订阅')
  const invalid =
    !s &&
    generatedPayments(
      {
        ...custom,
        startDate: start,
        billingCycle: cycle,
        nextBillingDate: next,
        status,
        paused: Number(paused),
        renewalType,
      },
      labels.today,
    ) > 1200
      ? t('Choose a start date within 1,200 billing cycles.', '请选择最近 1,200 个账单周期以内的开始日期。')
      : next && !validDate(next)
        ? t('Choose an earlier date.', '请选择更早的日期。')
        : next && next < start
          ? t('The next bill must be on or after the start date.', '下次账单日不能早于开始日期。')
          : ''

  return (
    <Panel title={title} close={draft.dismiss} busy={busy || addingOption}>
      {draft.confirmation}
      <Form
        className="sub-editor"
        onChange={changed}
        onSubmit={async (e) => {
          e.preventDefault()
          if (addingOption || !name.trim() || invalid) return
          const data = new FormData(e.currentTarget)
          const field = (key: string) => String(data.get(key) ?? '').trim()
          const body = {
            name: name.trim(),
            plan: field('plan'),
            amount: Number(amount),
            currency,
            categoryId:
              typeof category === 'number' ? category : categories.find((c) => c.label === category)?.id,
            paymentMethodId:
              typeof method === 'number' ? method : methods.find((m) => m.label === method)?.id,
            billingCycle: cycle,
            startDate: start,
            nextBillingDate: next,
            status,
            renewalType,
            website: website.trim(),
            ...custom,
            paused: Number(paused),
            reminderDays: reminder === '' ? null : Number(reminder),
            cancelNoticeDays: Number(notice),
            splitCount: Number(split),
            notes: field('notes'),
          }
          const patch = await editPatch(s, subscription, body, t, draft.confirm)
          if (!patch) return
          void save(
            s ? '/subscriptions/' + s.id : '/subscriptions',
            s ? 'PUT' : 'POST',
            patch,
            s ? t('Subscription updated', '订阅已更新') : t('Subscription added', '订阅已添加'),
            close,
          )
        }}
      >
        <div className="sub-scroll sub-flow">
          {!s && (
            <div className="row sub-template">
              <ServiceIcon name={name || '?'} website={website} size={34} />
              <SearchChoice
                label={t('Service template', '服务模板')}
                value={serviceTemplates.find((p) => p.name === name)?.name ?? ''}
                placeholder={t('Search templates (optional)', '搜索模板（可选）')}
                empty={t('No matching templates', '没有匹配的模板')}
                options={serviceTemplates.map((p) => ({ label: p.name, value: p.name }))}
                onChange={(choice) => {
                  const preset = serviceTemplates.find((p) => p.name === choice)
                  if (!preset) return
                  changed()
                  setName(preset.name)
                  setWebsite('https://' + preset.domain)
                  const option = categories.find(
                    (c) => c.label.toLowerCase() === preset.category.toLowerCase(),
                  )
                  if (option) setCategory(option.id)
                }}
              />
            </div>
          )}
          <div className="sub-grid">
            <Label className="sub-field">
              {t('Service name', '服务名称')}
              <Input
                className="field"
                required
                autoFocus
                maxLength={120}
                placeholder={t('e.g. Spotify', '如 Spotify')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Label>
            <Label className="sub-field">
              {t('Plan', '方案')}
              <Input
                className="field"
                name="plan"
                defaultValue={s?.plan}
                maxLength={120}
                placeholder={t('e.g. Premium', '如 高级版')}
              />
            </Label>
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
              {t('Billing cycle', '账单周期')}
              <Choice
                label={t('Billing cycle', '账单周期')}
                value={unit ? 'custom' : cycle}
                options={cycles.map((value) => ({ value, label: labels[value] }))}
                onChange={(value) => {
                  changed()
                  setUnit(value === 'custom' ? 'day' : null)
                  setCycle(value === 'custom' ? 'monthly' : (value as Subscription['billingCycle']))
                }}
              />
            </div>
            {unit && (
              <>
                <IntegerField
                  label={t('Repeat every', '重复间隔')}
                  min={1}
                  max={365}
                  value={count}
                  set={setCount}
                />
                <div className="sub-field">
                  {t('Interval unit', '间隔单位')}
                  <Choice
                    label={t('Interval unit', '间隔单位')}
                    value={unit}
                    options={[
                      { label: labels.days, value: 'day' },
                      { label: labels.months, value: 'month' },
                    ]}
                    onChange={(v) => {
                      changed()
                      setUnit(v === 'day' ? 'day' : 'month')
                    }}
                  />
                </div>
              </>
            )}
            <OptionField
              label={t('Category', '类别')}
              path="/categories"
              items={categories}
              value={category}
              change={(value) => {
                changed()
                setCategory(value)
              }}
              busy={setAddingOption}
            />
            <OptionField
              label={t('Payment method', '付款方式')}
              path="/methods"
              items={methods}
              value={method}
              change={(value) => {
                changed()
                setMethod(value)
              }}
              busy={setAddingOption}
            />
            <div className="sub-field">
              {t('Start date', '开始日期')}
              <DateField
                label={t('Start date', '开始日期')}
                required
                value={start}
                max="9999-12-31"
                onChange={(value) => {
                  changed()
                  setStart(value)
                }}
              />
            </div>
            <div className="sub-field">
              {t('Next billing date', '下次账单日')}
              <DateField
                label={t('Next billing date', '下次账单日')}
                required
                value={next}
                min={start}
                max="9999-12-31"
                onChange={(value) => {
                  changed()
                  setOverride(value)
                }}
              />
            </div>
            {override !== null && validDate(suggestion) && (
              <Action
                className="sub-link sub-wide sub-reset-date"
                type="button"
                onClick={() => {
                  changed()
                  setOverride(null)
                }}
              >
                {t('Use suggested date', '使用建议日期')} · {labels.date(suggestion)}
              </Action>
            )}
            <div className="sub-field">
              {t('Status', '状态')}
              <Choice
                label={t('Status', '状态')}
                value={paused ? 'paused' : status}
                options={subStatuses.map((value) => ({ value, label: labels[value] }))}
                onChange={(value) => {
                  changed()
                  setPaused(value === 'paused')
                  setStatus(
                    value === 'paused'
                      ? status === 'trial'
                        ? 'trial'
                        : 'active'
                      : (value as Subscription['status']),
                  )
                }}
              />
            </div>
            <div className="sub-field">
              {t('Renewal', '续订方式')}
              <Choice
                label={t('Renewal', '续订方式')}
                value={renewalType}
                options={[
                  { value: 'manual', label: labels.manual },
                  { value: 'auto', label: labels.auto },
                ]}
                onChange={(value) => {
                  changed()
                  setRenewalType(value as Subscription['renewalType'])
                }}
              />
            </div>
            <IntegerField
              label={t('Reminder lead (days)', '提前提醒（天）')}
              placeholder={t('Use default', '使用默认值')}
              min={0}
              max={365}
              value={reminder}
              set={setReminder}
            />
            <IntegerField
              label={t('Cancellation notice (days)', '提前取消（天）')}
              min={0}
              max={365}
              value={notice}
              set={setNotice}
            />
            {Number(notice) > 0 && Number(notice) <= 365 && validDate(next) && (
              <small className="muted sub-wide">
                {t('Cancel by', '最迟取消日期')} · {labels.date(shiftDate(next, -Number(notice)))}
              </small>
            )}
            <IntegerField
              label={t('Split between (people)', '分摊人数')}
              min={1}
              max={100}
              value={split}
              set={setSplit}
            />
            {Number(split) > 1 && Number(split) <= 100 && Number(amount) >= 0 && (
              <div className="sub-field">
                {t('Per person', '每人')}
                <strong>{money(Number(amount) / Number(split), currency)}</strong>
              </div>
            )}
            <Label className="sub-field sub-wide">
              {t('Website', '网站')}
              <Input
                className="field"
                name="website"
                type="url"
                pattern="https?://.+"
                maxLength={2048}
                placeholder="https://"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </Label>
            <Label className="sub-field sub-wide">
              {t('Notes', '备注')}
              <Textarea className="field" name="notes" defaultValue={s?.notes} maxLength={4000} rows={2} />
            </Label>
          </div>
          {!s && !paused && status === 'active' && (
            <p className="muted">
              {t(
                'Generated payments are assumed until you confirm them.',
                '自动生成的付款在确认前为推算记录。',
              )}
            </p>
          )}
          {s && (s.categoryId !== category || s.paymentMethodId !== method) && (
            <p className="muted">
              {t(
                'Existing payments keep their original category and payment method.',
                '现有付款记录将保留原来的类别和付款方式。',
              )}
            </p>
          )}
        </div>
        <FormActions
          title={s ? t('Save changes', '保存更改') : title}
          close={draft.dismiss}
          busy={busy}
          disabled={addingOption || !name.trim() || !!invalid}
          error={invalid || error}
        />
      </Form>
    </Panel>
  )
}
