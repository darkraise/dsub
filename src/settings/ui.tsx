import type { ReactNode } from 'react'
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  Field,
  FieldTitle,
  Switch,
} from 'darkraise-ui'
import { Choice } from '../ui'
import type { LucideIcon } from 'lucide-react'
import { CircleAlert } from 'lucide-react'
import { useApp } from '../app'

export const serverChannels = { webhook: 'Webhook', discord: 'Discord', ntfy: 'ntfy', gotify: 'Gotify' }
export const serverChannelIds = Object.keys(serverChannels) as (keyof typeof serverChannels)[]

export function Section({
  icon: Icon,
  title,
  description,
  action,
  children,
}: {
  icon: LucideIcon
  title: string
  description?: string
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <Card className="pref-section">
      <CardHeader className="pref-header">
        <span className="pref-icon">
          <Icon size={18} />
        </span>
        <div>
          <CardTitle role="heading" aria-level={2}>
            {title}
          </CardTitle>
          {description && <CardDescription className="muted">{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      {children}
    </Card>
  )
}

export function Toggle({
  label,
  description,
  value,
  onChange,
  disabled,
}: {
  label: string
  description?: string
  value: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="pref-toggle">
      <div>
        <strong>{label}</strong>
        {description && <p className="muted">{description}</p>}
      </div>
      <Switch checked={value} aria-label={label} onCheckedChange={onChange} disabled={disabled} />
    </div>
  )
}

export function LanguageSelect({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  return (
    <Field className="pref-field">
      <FieldTitle>{label}</FieldTitle>
      <Choice
        label={label}
        value={value}
        disabled={disabled}
        onChange={onChange}
        options={[
          { value: 'en', label: 'English' },
          { value: 'vi', label: 'Tiếng Việt' },
          { value: 'zh-CN', label: '简体中文' },
        ]}
      />
    </Field>
  )
}

export function Fault({ error }: { error: string }) {
  return error ? (
    <Alert className="pref-error" role="alert" variant="destructive">
      <CircleAlert size={16} />
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  ) : null
}

export function timestamp(value: string, locale: string) {
  return new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}

export function DemoPrompt() {
  const { setup, t } = useApp()
  return (
    <Button type="button" onClick={setup}>
      {t('Create account', '创建账户')}
    </Button>
  )
}
