import { useRef, useState, type ReactNode } from 'react'
import {
  Alert,
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Input,
} from 'darkraise-ui'
import { Choice } from '../ui'
import { Search } from 'lucide-react'
import { useApp } from '../app'
import { currentDate } from '../analysis'
import { uploadError } from '../upload'
import { currencies, type Payment, type Subscription } from '../types'

export const subStatuses = ['active', 'trial', 'paused', 'cancelled'] as const
export const paymentStatuses = ['succeeded', 'failed', 'refunded'] as const
export const cycles = ['monthly', 'quarterly', 'semiannual', 'yearly', 'custom'] as const

function useStatusLabels() {
  const { t } = useApp()
  return {
    paused: t('Paused', '已暂停'),
    active: t('Active', '有效'),
    scheduled: t('Scheduled', '已计划'),
    trial: t('Trial', '试用'),
    cancelled: t('Cancelled', '已取消'),
    confirmed: t('Confirmed', '已确认'),
    assumed: t('Assumed', '推算'),
    unknown: t('Unverified', '未核实'),
    succeeded: t('Paid', '已付款'),
    failed: t('Failed', '失败'),
    refunded: t('Refunded', '已退款'),
  }
}

export function useLabels() {
  const { t, settings } = useApp()
  const formatter = new Intl.DateTimeFormat(settings.language === 'en' ? 'en-US' : settings.language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
  return {
    ...useStatusLabels(),
    date: (date: string) => formatter.format(new Date(date)),
    today: currentDate(settings.timezone),
    monthly: t('Monthly', '每月'),
    quarterly: t('Quarterly', '每季度'),
    semiannual: t('Every 6 months', '每半年'),
    custom: t('Custom', '自定义'),
    days: t('days', '天'),
    months: t('months', '个月'),
    yearly: t('Yearly', '每年'),
    auto: t('Automatic', '自动'),
    manual: t('Manual', '手动'),
  }
}

export function Status({ value }: { value: keyof ReturnType<typeof useStatusLabels> }) {
  const labels = useStatusLabels()
  return (
    <Badge variant="secondary" className={'sub-status ' + value}>
      {labels[value]}
    </Badge>
  )
}

export function Price({ item }: { item: Pick<Payment, 'amount' | 'currency'> }) {
  const { money, convert, settings } = useApp()
  return (
    <div className="sub-price">
      <strong>{money(convert(item.amount, item.currency))}</strong>
      {settings.showOriginal && item.currency !== settings.currency && (
        <small>
          {money(item.amount, item.currency)} {item.currency}
        </small>
      )}
    </div>
  )
}

export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (s: string) => void
}) {
  return (
    <div className="sub-search">
      <Search size={17} />
      <Input
        type="search"
        className="field"
        placeholder={label}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

export function AmountField({
  amount,
  currency,
  change,
}: {
  amount: string
  currency: string
  change: (amount: string, currency: string) => void
}) {
  const { t } = useApp()
  return (
    <div className="sub-field">
      {t('Amount', '金额')}
      <div className="sub-amount">
        <Input
          className="field"
          aria-label={t('Amount', '金额')}
          type="text"
          required
          placeholder="0.00"
          inputMode="decimal"
          value={amount}
          onChange={(e) => change(e.currentTarget.value, currency)}
          ref={(input) => {
            if (!input) return
            const value = input.value
            const valid = /^(?:\d+\.?\d*|\.\d+)$/.test(value) && Number(value) <= 1e12
            input.setCustomValidity(
              !value || valid
                ? ''
                : t(
                    'Enter an amount between 0 and 1,000,000,000,000.',
                    '请输入 0 至 1,000,000,000,000 之间的金额。',
                  ),
            )
          }}
        />
        <Choice
          label={t('Currency', '货币')}
          value={currency}
          options={currencies.map((value) => ({ value, label: value }))}
          onChange={(value) => change(amount, value)}
        />
      </div>
    </div>
  )
}

export function Panel({
  title,
  close,
  children,
  small = false,
  confirm = false,
  busy = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  small?: boolean
  confirm?: boolean
  busy?: boolean
}) {
  if (confirm)
    return (
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open && !busy) close()
        }}
      >
        <AlertDialogContent className="sub-dialog" size="sm">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {children}
        </AlertDialogContent>
      </AlertDialog>
    )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
      closeOnOutsidePointerDown={false}
    >
      <DialogContent className="sub-dialog" size={small ? 'sm' : 'lg'}>
        <DialogTitle>{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function useSave() {
  const { mutate, toast, t } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  function resetError() {
    setError('')
    setCode('')
  }
  // data may be a step that prepares the body first, such as a chunked upload.
  async function save(
    path: string,
    method: string,
    data: unknown | (() => Promise<unknown>),
    message: string,
    done: () => void,
  ) {
    if (busy) return
    setBusy(true)
    resetError()
    try {
      await mutate(path, method, typeof data === 'function' ? await data() : data)
      toast(message)
      done()
    } catch (e) {
      const code = e instanceof Error && 'code' in e ? String(e.code) : ''
      const messages: Record<string, string> = {
        STALE_REVISION: t(
          'This record changed elsewhere. Review the changes before trying again.',
          '此记录已在其他地方更改，请先核对更改再尝试保存。',
        ),
        DUPLICATE_PAYMENT: t(
          'A successful payment already covers this date and period. Record another only if you paid twice.',
          '该付款日期和账期已有成功的付款。仅在确实重复付款时再次记录。',
        ),
        FUTURE_PAYMENT: t(
          'A paid entry cannot be dated in the future.',
          '已付款记录的付款日期不能晚于今天。',
        ),
        CYCLE_LIMIT: t(
          'Choose a start date within 1,200 billing cycles.',
          '请选择最近 1,200 个账单周期以内的开始日期。',
        ),
        IMPORT_LIMIT: t(
          'Split this file into batches of up to 50,000 generated payments.',
          '请分批导入，每批最多生成 50,000 条付款记录。',
        ),
      }
      setCode(code)
      const detail = e instanceof Error ? e.message : String(e)
      const fallback: Record<string, string> = {
        'That label is already in use.': '此名称已被使用。',
        'The referenced record could not be found.': '未找到相关记录。',
        'Subscription not found.': '未找到订阅。',
        'Enter an HTTP or HTTPS website address.': '请输入 HTTP 或 HTTPS 网站地址。',
        'Record not found.': '未找到记录。',
        'Failed to fetch': '无法连接到服务器，请检查网络。',
        'Maximum upload size is 5 MB.': '上传文件不能超过 5 MB。',
        'Date exceeds the supported range.': '日期超出支持范围。',
      }
      setError(
        uploadError(e, t) ??
          messages[code] ??
          t(detail, fallback[detail] ?? '未能保存，请检查输入并刷新以确认最新记录。'),
      )
    } finally {
      setBusy(false)
    }
  }
  return { save, busy, error, code, resetError }
}

export function useDraft(close: () => void) {
  const { t } = useApp()
  const dirty = useRef(false)
  const [prompt, setPrompt] = useState<{
    message: string
    discard: boolean
    resolve: (ok: boolean) => void
  }>()
  function confirm(message: string, discard = false) {
    return new Promise<boolean>((resolve) => setPrompt({ message, discard, resolve }))
  }
  function finish(ok: boolean) {
    setPrompt(undefined)
    prompt?.resolve(ok)
  }
  return {
    changed: () => {
      dirty.current = true
    },
    dismiss: async () => {
      if (
        !dirty.current ||
        (await confirm(t('The changes you’ve made will be lost.', '您所做的更改将会丢失。'), true))
      )
        close()
    },
    confirm,
    confirmation: prompt && (
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open) finish(false)
        }}
      >
        <AlertDialogContent size="sm" className="sub-dialog">
          <AlertDialogTitle>
            {prompt.discard ? t('Discard changes?', '放弃更改吗？') : t('Review changes', '核对更改')}
          </AlertDialogTitle>
          <AlertDialogDescription className="sub-confirm-text">{prompt.message}</AlertDialogDescription>
          <AlertDialogFooter>
            <Button type="button" className="btn" variant="outline" onClick={() => finish(false)}>
              {t('Keep editing', '继续编辑')}
            </Button>
            <Button
              type="button"
              variant={prompt.discard ? 'destructive' : 'default'}
              className={prompt.discard ? 'btn danger' : 'btn primary'}
              onClick={() => finish(true)}
            >
              {prompt.discard ? t('Discard', '放弃更改') : t('Apply changes', '应用更改')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
  }
}

// Preserve the revision and values the editor started with, even after a background refresh.
export async function editPatch<T extends { revision?: number }>(
  original: T | undefined,
  latest: T | undefined,
  body: object,
  t: (en: string, zh: string) => string,
  confirm: (message: string) => Promise<boolean>,
) {
  if (!original) return body
  const changes = Object.entries(body).filter(([key, value]) => original[key as keyof T] !== value)
  const revision = latest?.revision ?? original.revision
  if (latest && revision !== original.revision) {
    const collisions = changes.filter(([key]) => original[key as keyof T] !== latest[key as keyof T])
    const message = collisions.length
      ? t(
          'Someone else edited these fields. Replace the saved values with yours?',
          '以下字段已被其他人修改。是否用您的更改替换现有值？',
        )
      : t(
          'This record changed elsewhere. Apply just your edits to the latest version?',
          '此记录已在其他地方更改。是否只将您的修改应用到最新版本？',
        )
    const fields = collisions.map(([key, value]) => key + ' · ' + latest[key as keyof T] + ' → ' + value)
    if (!(await confirm([message, ...fields].join('\n')))) return null
  }
  return { ...Object.fromEntries(changes), revision }
}

export function FormActions({
  busy,
  error,
  close,
  title,
  danger = false,
  disabled = false,
  children,
}: {
  busy: boolean
  error: string
  close: () => void
  title: string
  danger?: boolean
  disabled?: boolean
  children?: ReactNode
}) {
  const { t } = useApp()
  return (
    <div className="sub-form-footer">
      {error && (
        <Alert variant="destructive" className="sub-error">
          {error}
        </Alert>
      )}
      <div className="sub-actions">
        {children}
        <Button className="btn" variant="outline" type="button" disabled={busy} onClick={close}>
          {t('Cancel', '取消')}
        </Button>
        <Button
          type="submit"
          className={'btn ' + (danger ? 'danger' : 'primary')}
          variant={danger ? 'destructive' : 'default'}
          disabled={disabled}
          loading={busy}
        >
          {title}
        </Button>
      </div>
    </div>
  )
}
