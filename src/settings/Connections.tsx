import { useEffect, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  Input,
  Label,
  PasswordInput,
  PasswordInputControl,
  PasswordInputField,
  PasswordInputIndicator,
  PasswordInputLabel,
  PasswordInputVisibilityTrigger,
  Spinner,
} from 'darkraise-ui'
import { Bell, Eye, EyeOff, KeyRound, Mail, Send, ShieldCheck, Webhook, type LucideIcon } from 'lucide-react'
import { useApp } from '../app'
import { Form } from '../ui'
import { request } from '../workspace'
import { Fault, Section, Toggle } from './ui'

type FieldState = { saved: boolean; unreadable: boolean; value?: string }
export type ConnectionView = { fields: Record<string, FieldState>; keySource: 'env' | 'file' | 'memory' }
type Spec = {
  name: string
  label: string
  secret?: boolean
  toggle?: boolean
  placeholder?: string
  inputMode?: 'numeric'
}

// Loads the owner's saved connection settings. Secret values never reach the browser.
export function useConnections() {
  const { t } = useApp()
  const [view, setView] = useState<ConnectionView>()
  const [error, setError] = useState('')
  async function load() {
    setError('')
    try {
      setView(await request<ConnectionView>('/integrations'))
    } catch {
      setError(t('Could not load connection settings.', '无法加载连接设置。'))
    }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { view, setView, error, load }
}

export function ConnectionForm({
  icon,
  title,
  description,
  fields,
  view,
  onSaved,
}: {
  icon: LucideIcon
  title: string
  description?: string
  fields: Spec[]
  view: ConnectionView
  onSaved: (view: ConnectionView) => void
}) {
  const { t, refresh, toast } = useApp()
  const initial = () =>
    Object.fromEntries(fields.map((f) => [f.name, f.secret ? '' : (view.fields[f.name]?.value ?? '')]))
  const [draft, setDraft] = useState<Record<string, string>>(initial)
  const [replacing, setReplacing] = useState<Set<string>>(new Set())
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const state = (name: string) => view.fields[name] ?? { saved: false, unreadable: false }
  const anySaved = fields.some((f) => state(f.name).saved || state(f.name).unreadable)
  const patch = Object.fromEntries(
    fields
      .filter((f) =>
        f.secret ? draft[f.name].trim() !== '' : draft[f.name].trim() !== (state(f.name).value ?? ''),
      )
      .map((f) => [f.name, draft[f.name].trim()]),
  )
  const dirty = Object.keys(patch).length > 0

  async function send(body: Record<string, string | null>, message: string) {
    setBusy(true)
    setError('')
    try {
      const next = await request<ConnectionView>('/integrations', 'PUT', body)
      onSaved(next)
      setDraft(
        Object.fromEntries(fields.map((f) => [f.name, f.secret ? '' : (next.fields[f.name]?.value ?? '')])),
      )
      setReplacing(new Set())
      setConfirmRemove(false)
      toast(message)
      await refresh().catch(() => {})
    } catch (e) {
      setError(
        t(
          e instanceof Error ? e.message : 'Something went wrong. Try again.',
          '无法保存连接设置，请检查输入。',
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  function save(event: FormEvent) {
    event.preventDefault()
    if (dirty) void send(patch, t('Connection saved', '连接已保存'))
  }
  const set = (name: string, value: string) => setDraft((prev) => ({ ...prev, [name]: value }))

  return (
    <Section icon={icon} title={title} description={description}>
      <Form className="pref-form" onSubmit={save}>
        {fields.map((field) => {
          const current = state(field.name)
          if (field.toggle)
            return (
              <Toggle
                key={field.name}
                label={field.label}
                value={draft[field.name] === 'true'}
                disabled={busy}
                onChange={(on) => set(field.name, on ? 'true' : current.saved ? 'false' : '')}
              />
            )
          if (!field.secret)
            return (
              <Label key={field.name} className="pref-field">
                {field.label}
                <Input
                  value={draft[field.name]}
                  placeholder={field.placeholder}
                  inputMode={field.inputMode}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  onChange={(e) => set(field.name, e.target.value)}
                />
              </Label>
            )
          if (current.saved && !replacing.has(field.name))
            return (
              <div key={field.name} className="pref-toggle">
                <div>
                  <strong>{field.label}</strong>
                  <p className="muted">{t('Saved. The value is not shown.', '已保存，不显示内容。')}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  aria-label={t('Replace', '替换') + ' · ' + field.label}
                  onClick={() => setReplacing((prev) => new Set(prev).add(field.name))}
                >
                  {t('Replace', '替换')}
                </Button>
              </div>
            )
          return (
            <PasswordInput key={field.name} className="pref-field">
              <PasswordInputLabel>{field.label}</PasswordInputLabel>
              <PasswordInputControl>
                <PasswordInputField
                  value={draft[field.name]}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  aria-describedby={current.unreadable ? field.name + '-unreadable' : undefined}
                  onChange={(e) => set(field.name, e.target.value)}
                />
                <PasswordInputVisibilityTrigger
                  disabled={busy}
                  aria-label={t('Toggle visibility of ', '切换显示') + field.label}
                >
                  <PasswordInputIndicator hidden={<Eye size={16} />} visible={<EyeOff size={16} />} />
                </PasswordInputVisibilityTrigger>
              </PasswordInputControl>
              {current.unreadable && (
                <Badge id={field.name + '-unreadable'} variant="destructive-subtle">
                  {t('Saved with a different key. Enter it again.', '使用其他密钥保存，请重新输入。')}
                </Badge>
              )}
            </PasswordInput>
          )
        })}
        <Fault error={error} />
        <div className="pref-actions">
          <Button type="submit" loading={busy && !confirmRemove} disabled={busy || !dirty}>
            {t('Save', '保存')}
          </Button>
          {replacing.size > 0 && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setReplacing(new Set())
                setDraft(initial())
              }}
            >
              {t('Cancel', '取消')}
            </Button>
          )}
          {anySaved &&
            (confirmRemove ? (
              <>
                <Button
                  type="button"
                  variant="destructive"
                  loading={busy}
                  disabled={busy}
                  onClick={() =>
                    send(
                      Object.fromEntries(fields.map((f) => [f.name, null])),
                      t('Connection removed', '连接已删除'),
                    )
                  }
                >
                  {t('Confirm removal', '确认删除')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirmRemove(false)}
                >
                  {t('Keep', '保留')}
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmRemove(true)}>
                {t('Remove', '删除')}
              </Button>
            ))}
        </div>
      </Form>
    </Section>
  )
}

export function Connections() {
  const { t } = useApp()
  const { view, setView, error, load } = useConnections()
  if (error)
    return (
      <div className="stack">
        <Fault error={error} />
        <div className="pref-actions">
          <Button type="button" variant="outline" onClick={load}>
            {t('Try again', '重试')}
          </Button>
        </div>
      </div>
    )
  if (!view)
    return (
      <div className="stack">
        <Spinner variant="primary" aria-label={t('Loading', '加载中')} />
      </div>
    )
  const common = { view, onSaved: setView }
  const channels: [LucideIcon, string, string | undefined, Spec[]][] = [
    [
      Mail,
      t('Email server', '邮件服务器'),
      t(
        'Use port 587 with STARTTLS, or 465 with implicit TLS.',
        '使用端口 587 (STARTTLS) 或 465 (隐式 TLS)。',
      ),
      [
        { name: 'EMAIL_HOST', label: t('SMTP host', 'SMTP 主机'), placeholder: 'smtp.example.com' },
        { name: 'EMAIL_PORT', label: t('Port', '端口'), placeholder: '587', inputMode: 'numeric' },
        { name: 'EMAIL_SECURE', label: t('Implicit TLS', '隐式 TLS'), toggle: true },
        { name: 'EMAIL_USER', label: t('Username', '用户名') },
        { name: 'EMAIL_PASSWORD', label: t('Password', '密码'), secret: true },
        { name: 'EMAIL_FROM', label: t('Sender', '发件人'), placeholder: 'dsub <alerts@example.com>' },
      ],
    ],
    [
      Send,
      'Telegram',
      t('Create a bot with @BotFather and paste its token.', '通过 @BotFather 创建机器人并粘贴其令牌。'),
      [{ name: 'TELEGRAM_BOT_TOKEN', label: t('Bot token', '机器人令牌'), secret: true }],
    ],
    [
      Webhook,
      'Webhook',
      t(
        'Receives an HTTP POST with a JSON {"message": "…"} body.',
        '接收带 JSON {"message": "…"} 正文的 HTTP POST。',
      ),
      [{ name: 'WEBHOOK_URL', label: t('Endpoint URL', '端点地址'), secret: true, placeholder: 'https://' }],
    ],
    [
      Webhook,
      'Discord',
      undefined,
      [
        {
          name: 'DISCORD_WEBHOOK_URL',
          label: t('Webhook URL', 'Webhook 地址'),
          secret: true,
          placeholder: 'https://discord.com/api/webhooks/…',
        },
      ],
    ],
    [
      Bell,
      'ntfy',
      t('Use a private topic.', '请使用私密主题。'),
      [
        {
          name: 'NTFY_URL',
          label: t('Topic URL', '主题地址'),
          secret: true,
          placeholder: 'https://ntfy.sh/…',
        },
        { name: 'NTFY_TOKEN', label: t('Access token (optional)', '访问令牌（可选）'), secret: true },
      ],
    ],
    [
      Bell,
      'Gotify',
      undefined,
      [
        {
          name: 'GOTIFY_URL',
          label: t('Server URL', '服务器地址'),
          placeholder: 'https://gotify.example.com/',
        },
        { name: 'GOTIFY_TOKEN', label: t('Application token', '应用令牌'), secret: true },
      ],
    ],
  ]
  return (
    <div className="stack">
      <div className="pref-tip" role="note">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>
          {t(
            'Saved values are encrypted on the server. Passwords, tokens and private addresses can be replaced or removed but are never shown. Each channel receives subscription names, amounts and dates.',
            '保存的值在服务器上加密。密码、令牌和私密地址可以替换或删除，但不会显示。每个渠道都会收到订阅名称、金额和日期。',
          )}
          {view.keySource === 'file' &&
            ' ' +
              t(
                'The encryption key is in secret.key beside the database. Set DSUB_SECRET_KEY to keep it elsewhere.',
                '加密密钥保存在数据库旁的 secret.key 中。设置 DSUB_SECRET_KEY 可将其存放在其他位置。',
              )}
        </span>
      </div>
      <div className="pref-grid">
        {channels.map(([icon, title, description, fields]) => (
          <ConnectionForm
            key={title}
            icon={icon}
            title={title}
            description={description}
            fields={fields}
            {...common}
          />
        ))}
      </div>
    </div>
  )
}

// Settings → Currency: the optional TianAPI key replaces the default rate provider.
export function RateProvider() {
  const { t } = useApp()
  const { view, setView, error } = useConnections()
  if (error) return <Fault error={error} />
  if (!view) return null
  return (
    <ConnectionForm
      icon={KeyRound}
      title={t('Rate provider', '汇率来源')}
      description={t(
        'Without a TianAPI key, automatic updates use ExchangeRate-API. Rate requests contain no subscription records.',
        '未设置 TianAPI 密钥时，自动更新使用 ExchangeRate-API。汇率请求不包含订阅记录。',
      )}
      fields={[{ name: 'TIANAPI_KEY', label: t('TianAPI key', 'TianAPI 密钥'), secret: true }]}
      view={view}
      onSaved={setView}
    />
  )
}
