import { useRef, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  Field,
  FieldTitle,
  Input,
  Label,
  NumberInput,
  NumberInputControl,
  NumberInputField,
  NumberInputLabel,
  NumberInputIncrementTrigger,
  NumberInputDecrementTrigger,
  NumberInputTriggerGroup,
  TimePicker,
} from 'darkraise-ui'
import { Choice, Form } from '../ui'
import { BellRing, Clock3, Mail, Send, Webhook } from 'lucide-react'
import { useApp } from '../app'
import type { Settings } from '../types'
import { DemoPrompt, Fault, LanguageSelect, Section, Toggle, serverChannels, serverChannelIds } from './ui'
import { useTask } from './useTask'

function Channel({
  channel,
  openConnections,
}: {
  channel: 'email' | 'telegram'
  openConnections?: () => void
}) {
  const { settings, configured, demo, t } = useApp()
  const { busy: saving, error, run, setError } = useTask()
  const [checking, setChecking] = useState<'bot' | 'validate' | null>(null)
  const [bot, setBot] = useState('')
  const [chat, setChat] = useState('')
  const busy = saving || checking !== null
  const email = channel === 'email'
  const field = email ? 'email' : 'chatId'
  const flag = email ? 'emailEnabled' : 'telegramEnabled'
  const ready = !demo && configured[channel]
  const [recipient, setRecipient] = useState(settings[field])
  const [enabled, setEnabled] = useState(settings[flag])
  const dirty = recipient.trim() !== settings[field] || enabled !== settings[flag]
  const label = email ? t('Email', '电子邮件') : 'Telegram'

  async function telegramInfo(action: 'bot' | 'validate') {
    setChecking(action)
    setError('')
    if (action === 'bot') setBot('')
    else setChat('')
    try {
      const response = await fetch('/api/telegram/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'bot' ? {} : { chatId: recipient.trim() }),
      })
      const result = await response.json()
      if (!response.ok) {
        if (response.status === 400 || response.status === 422) {
          setError(
            t(
              'Check the chat ID and make sure the bot can access this chat.',
              '请检查聊天 ID，并确保机器人可访问该聊天。',
            ),
          )
        } else setError(t(result.error, '无法查询 Telegram，请检查机器人配置后重试。'))
        return
      }
      if (action === 'bot') setBot(result.name + ' · @' + result.username)
      else setChat(result.name)
    } catch {
      setError(t('Could not reach Telegram. Try again.', '无法连接 Telegram，请重试。'))
    } finally {
      setChecking(null)
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (
      await run(
        '/settings',
        'PUT',
        { [flag]: enabled, [field]: recipient.trim() },
        t('Channel saved', '通知渠道已保存'),
      )
    ) {
      setRecipient(recipient.trim())
    }
  }

  const guidance = email
    ? t('Set up the email server under Connections.', '请在“连接”中设置邮件服务器。')
    : t('Add the bot token under Connections.', '请在“连接”中添加机器人令牌。')

  return (
    <Section
      icon={email ? Mail : Send}
      title={label}
      description={
        demo ? t('Unavailable in demo', '演示模式下不可用') : ready ? t('Configured', '已配置') : guidance
      }
      action={!demo && !ready && openConnections ? <SetUp label={label} open={openConnections} /> : undefined}
    >
      <Form className="pref-form" onSubmit={save}>
        <Toggle
          label={email ? t('Email alerts', '邮件提醒') : t('Telegram alerts', 'Telegram 提醒')}
          value={enabled}
          onChange={setEnabled}
          disabled={busy || demo || (!ready && !enabled)}
        />
        <Label className="pref-field">
          {email ? t('Recipient email', '收件人邮箱') : t('Chat ID or @channel', '聊天 ID 或 @频道')}
          <Input
            type={email ? 'email' : 'text'}
            autoComplete="off"
            placeholder={email ? 'name@example.com' : '-100123456789'}
            maxLength={email ? 254 : 64}
            value={recipient}
            disabled={busy || demo}
            required={enabled}
            onChange={(e) => {
              setRecipient(e.target.value)
              setChat('')
              setError('')
            }}
          />
        </Label>
        {!email && (
          <>
            <div className="pref-actions">
              <Button
                type="button"
                variant="outline"
                disabled={busy || !ready}
                loading={checking === 'bot'}
                onClick={() => telegramInfo('bot')}
              >
                {t('Bot info', '机器人信息')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !ready || !recipient.trim()}
                loading={checking === 'validate'}
                onClick={() => telegramInfo('validate')}
              >
                {t('Validate chat ID', '验证聊天 ID')}
              </Button>
            </div>
            {bot && (
              <p role="status" className="muted">
                {bot}
              </p>
            )}
            {chat && (
              <Badge role="status" variant="success-subtle">
                {t('Chat verified', '聊天已验证')} · {chat}
              </Badge>
            )}
          </>
        )}
        <Fault error={error} />
        <div className="pref-actions">
          <Button type="submit" disabled={busy || !dirty || demo}>
            {t('Save', '保存')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || dirty || !ready || !settings[field]}
            onClick={() => run('/test', 'POST', { channel }, t('Test sent', '已发送测试消息'))}
          >
            {t('Send test', '发送测试消息')}
          </Button>
        </div>
      </Form>
    </Section>
  )
}

function SetUp({ label, open }: { label: string; open: () => void }) {
  const { t } = useApp()
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={t('Set up', '设置') + ' · ' + label}
      onClick={open}
    >
      {t('Set up', '设置')}
    </Button>
  )
}

function ServerChannels({ openConnections }: { openConnections?: () => void }) {
  const { t, configured, settings, demo } = useApp()
  const { busy, error, run } = useTask()
  const unset = serverChannelIds.some((channel) => !configured[channel])
  return (
    <Section
      icon={Webhook}
      title={t('Server channels', '服务器通知渠道')}
      description={
        demo
          ? t('Unavailable in demo', '演示模式下不可用')
          : t(
              'Set the destination under Connections, then enable alerts here. Messages include plan names, amounts and billing dates.',
              '请在“连接”中设置目标，然后在这里启用提醒。消息包含套餐名称、金额和账单日期。',
            )
      }
      action={
        !demo && unset && openConnections ? (
          <SetUp label={t('Server channels', '服务器通知渠道')} open={openConnections} />
        ) : undefined
      }
    >
      <div className="pref-grid">
        {serverChannelIds.map((channel) => {
          const flag = `${channel}Enabled` as const
          const ready = !demo && configured[channel]
          return (
            <div key={channel} className="pref-server-channel">
              <Toggle
                label={serverChannels[channel]}
                value={settings[flag]}
                description={ready ? t('Configured', '已配置') : t('Not set up', '未设置')}
                disabled={busy || demo || (!ready && !settings[flag])}
                onChange={(value) =>
                  run('/settings', 'PUT', { [flag]: value }, t('Channel saved', '通知渠道已保存'))
                }
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy || !ready}
                aria-label={t('Send test', '发送测试消息') + ' · ' + serverChannels[channel]}
                onClick={() => run('/test', 'POST', { channel }, t('Test sent', '已发送测试消息'))}
              >
                {t('Send test', '发送测试消息')}
              </Button>
            </div>
          )
        })}
      </div>
      <Fault error={error} />
    </Section>
  )
}

interface CheckResult {
  sent: number
  failed: number
  skipped: number
  ids: number[]
}
type DeliveryProps = { showHistory: (ids: number[]) => void; openConnections?: () => void }

function Schedule({ showHistory }: DeliveryProps) {
  const { settings, demo, configured, t, request, refresh } = useApp()
  const { busy: saving, error, run, setError } = useTask()
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<CheckResult>()
  const summaryRef = useRef<HTMLDivElement>(null)
  const busy = saving || checking
  const [changes, setChanges] = useState<Partial<Settings>>({})
  const draft = { ...settings, ...changes }
  const dirty = (Object.keys(changes) as (keyof Settings)[]).some((key) => changes[key] !== settings[key])
  const canCheck =
    (configured.email && settings.emailEnabled) ||
    (configured.telegram && settings.telegramEnabled) ||
    serverChannelIds.some((channel) => configured[channel] && settings[`${channel}Enabled`])
  const zones = new Set(['UTC', draft.timezone, ...Intl.supportedValuesOf('timeZone')])
  const patch = (value: Partial<Settings>) => setChanges((prev) => ({ ...prev, ...value }))
  const manual = t('Check now', '立即检查')

  async function checkNow() {
    setChecking(true)
    setResult(undefined)
    setError('')
    try {
      const summary = await request<CheckResult>('/notifications/check', 'POST', {})
      setResult(summary)
      requestAnimationFrame(() => summaryRef.current?.scrollIntoView({ block: 'nearest' }))
      try {
        await refresh()
      } catch {
        setError(
          t('The check finished. Refresh history to load its records.', '检查已完成。请刷新历史记录。'),
        )
      }
    } catch (error) {
      setError(
        t(
          error instanceof Error ? error.message : 'Check failed. Review your delivery settings.',
          '检查失败。请检查通知渠道。',
        ),
      )
    } finally {
      setChecking(false)
    }
  }

  return (
    <Form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (await run('/settings', 'PUT', changes, t('Schedule saved', '提醒计划已保存'))) setChanges({})
      }}
    >
      <div className="pref-grid">
        <Section icon={Clock3} title={t('Schedule', '定时任务')}>
          <Toggle
            label={t('Daily check', '每日检查')}
            value={draft.schedulerEnabled}
            onChange={(schedulerEnabled) => patch({ schedulerEnabled })}
            disabled={busy}
          />
          <Label className="pref-field">
            {t('Check time', '检查时间')}
            <TimePicker
              format="24h"
              minuteStep={1}
              value={draft.checkTime}
              disabled={busy}
              onValueChange={(checkTime) => patch({ checkTime })}
            />
          </Label>
          <Field className="pref-field">
            <FieldTitle>{t('Time zone', '时区')}</FieldTitle>
            <Choice
              label={t('Time zone', '时区')}
              value={draft.timezone}
              disabled={busy}
              onChange={(timezone) => patch({ timezone })}
              options={[...zones].map((value) => ({ value, label: value.replaceAll('_', ' ') }))}
            />
          </Field>
          <LanguageSelect
            label={t('Message language', '通知语言')}
            value={draft.notificationLanguage}
            disabled={busy}
            onChange={(language) =>
              patch({ notificationLanguage: language === 'vi' || language === 'en' ? language : 'zh-CN' })
            }
          />
        </Section>
        <Section icon={BellRing} title={t('Reminders', '提醒规则')}>
          <Toggle
            label={t('Upcoming renewals', '即将续订')}
            value={draft.renewalReminders}
            onChange={(renewalReminders) =>
              patch({
                renewalReminders,
                ...(!renewalReminders && { daysBefore: settings.daysBefore, repeat: settings.repeat }),
              })
            }
            disabled={busy}
          />
          {draft.renewalReminders && (
            <>
              <NumberInput
                className="pref-field"
                min={0}
                max={365}
                step={1}
                precision={0}
                disabled={busy}
                value={draft.daysBefore}
                onValueChange={({ valueAsNumber }) => patch({ daysBefore: valueAsNumber })}
              >
                <NumberInputLabel>{t('Days in advance', '提前天数')}</NumberInputLabel>
                <NumberInputControl>
                  <NumberInputField required aria-describedby="days-description" />
                  <NumberInputTriggerGroup>
                    <NumberInputIncrementTrigger aria-label={t('Increase days', '增加天数')} />
                    <NumberInputDecrementTrigger aria-label={t('Decrease days', '减少天数')} />
                  </NumberInputTriggerGroup>
                </NumberInputControl>
              </NumberInput>
              <p id="days-description" className="muted">
                {t('Use 0 to send on the renewal date.', '输入 0 表示在续订当天发送。')}
              </p>
              <Toggle
                label={t('Repeat daily until renewal', '每天重复，直到续订')}
                value={draft.repeat}
                onChange={(repeat) => patch({ repeat })}
                disabled={busy}
              />
            </>
          )}
          <Toggle
            label={t('Expiration warnings', '过期提醒')}
            value={draft.expirationWarnings}
            onChange={(expirationWarnings) => patch({ expirationWarnings })}
            disabled={busy}
          />
          <Toggle
            label={t('Renewal confirmations', '续订成功通知')}
            value={draft.renewalConfirmations}
            onChange={(renewalConfirmations) => patch({ renewalConfirmations })}
            disabled={busy}
          />
          <Toggle
            label={t('Renewal failures', '续订失败通知')}
            value={draft.renewalFailures}
            onChange={(renewalFailures) => patch({ renewalFailures })}
            disabled={busy}
          />
          <Toggle
            label={t('Subscription changes', '订阅变更通知')}
            value={draft.subscriptionChanges}
            onChange={(subscriptionChanges) => patch({ subscriptionChanges })}
            disabled={busy}
          />
        </Section>
      </div>
      <div className="pref-actions">
        <Button type="submit" loading={saving} disabled={checking || !dirty}>
          {t('Save schedule', '保存提醒计划')}
        </Button>
        <Button
          type="button"
          variant="outline"
          loading={checking}
          disabled={busy || dirty || demo || !canCheck}
          onClick={checkNow}
        >
          {manual}
        </Button>
        {!demo && (
          <span className="muted">
            {canCheck
              ? t('Checking now sends any reminders due.', '立即检查会发送所有到期提醒。')
              : t('Enable a delivery channel to send reminders.', '启用通知渠道即可发送提醒。')}
          </span>
        )}
      </div>
      {result && (
        <div className="pref-tip" role="status" ref={summaryRef}>
          <div className="pref-actions">
            <strong>{t('Last check', '上次检查')}</strong>
            <Badge variant="success-subtle">
              {result.sent} {t('sent', '已发送')}
            </Badge>
            <Badge variant={result.failed ? 'destructive-subtle' : 'secondary'}>
              {result.failed} {t('failed', '失败')}
            </Badge>
            <Badge variant="secondary">
              {result.skipped} {t('skipped', '已跳过')}
            </Badge>
          </div>
          {result.ids.length > 0 && (
            <Button type="button" variant="outline" onClick={() => showHistory(result.ids)}>
              {t('View deliveries', '查看发送记录')}
            </Button>
          )}
        </div>
      )}
      <Fault error={error} />
    </Form>
  )
}

export function Delivery({ showHistory, openConnections }: DeliveryProps) {
  const { demo, t } = useApp()
  return (
    <div className="stack">
      {demo && (
        <div className="pref-tip">
          {t('Create an account to send reminders.', '创建账户后即可发送提醒。')}
          <DemoPrompt />
        </div>
      )}
      <div className="pref-grid">
        <Channel channel="email" openConnections={openConnections} />
        <Channel channel="telegram" openConnections={openConnections} />
      </div>
      <ServerChannels openConnections={openConnections} />
      <Schedule showHistory={showHistory} />
    </div>
  )
}
