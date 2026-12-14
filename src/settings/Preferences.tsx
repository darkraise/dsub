import { Form } from '../ui'
import { Uploads } from './Uploads'
import { useState, type FormEvent } from 'react'
import {
  Button,
  Input,
  Label,
  PasswordInput,
  PasswordInputControl,
  PasswordInputField,
  PasswordInputIndicator,
  PasswordInputLabel,
  PasswordInputVisibilityTrigger,
  SegmentGroup,
  SegmentGroupIndicator,
  SegmentGroupItem,
} from 'darkraise-ui'
import {
  ArrowRight,
  Bell,
  CircleUserRound,
  Database,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Laptop,
  MonitorCog,
  Moon,
  Sun,
} from 'lucide-react'
import { useApp } from '../app'
import { DataActions } from '../subscriptions/DataActions'
import { DemoPrompt, Fault, LanguageSelect, Section } from './ui'
import { useTask } from './useTask'
import { Backup } from './Backup'
import { Install } from './Install'

export function General() {
  const { settings, t, go, username, demo, logout, member } = useApp()
  const { busy, run, error } = useTask()
  const choices = [
    { value: 'light', label: t('Light', '浅色'), icon: Sun },
    { value: 'dark', label: t('Dark', '深色'), icon: Moon },
    { value: 'system', label: t('System', '跟随系统'), icon: Laptop },
  ]
  return (
    <div className="pref-grid">
      <Section
        icon={MonitorCog}
        title={t('Appearance', '外观')}
        description={t('Choose a theme and display language.', '选择主题和显示语言。')}
      >
        <SegmentGroup
          className="pref-theme"
          aria-label={t('Theme', '主题')}
          value={settings.theme}
          disabled={busy}
          onValueChange={(theme) => run('/settings', 'PUT', { theme }, t('Theme updated', '已更新主题'))}
        >
          <SegmentGroupIndicator />
          {choices.map(({ value, label, icon: Icon }) => (
            <SegmentGroupItem key={value} value={value}>
              <Icon size={19} />
              {label}
            </SegmentGroupItem>
          ))}
        </SegmentGroup>
        <LanguageSelect
          label={t('Language', '语言')}
          value={settings.language}
          disabled={busy}
          onChange={(language) =>
            run(
              '/settings',
              'PUT',
              { language },
              language === 'vi'
                ? 'Đã cập nhật ngôn ngữ'
                : language === 'en'
                  ? 'Language updated'
                  : '已更新语言',
            )
          }
        />
        <Fault error={error} />
      </Section>
      <div className="stack">
        <Install />
        <Section
          icon={CircleUserRound}
          title={t('Account', '账户')}
          description={
            demo
              ? t(
                  'Create an account to start tracking your own subscriptions.',
                  '创建账户，开始管理自己的订阅。',
                )
              : t('Signed in as ', '当前账户 ') + username
          }
          action={
            demo ? (
              <DemoPrompt />
            ) : (
              <Button variant="outline" onClick={logout}>
                {t('Sign out', '退出登录')}
              </Button>
            )
          }
        />
        {!member && (
          <Section
            icon={Bell}
            title={t('Notifications', '通知')}
            description={t(
              'Choose delivery channels and schedule renewal reminders.',
              '选择通知渠道并安排续订提醒。',
            )}
            action={
              <Button variant="outline" onClick={() => go('notifications')}>
                {t('Manage', '管理')}
                <ArrowRight size={15} />
              </Button>
            }
          />
        )}
      </div>
    </div>
  )
}

export function Security() {
  const { t, demo, username } = useApp()
  const { run, busy, error, setError } = useTask()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const currentPassword = String(fields.get('currentPassword'))
    const newPassword = String(fields.get('newPassword'))
    if (newPassword !== fields.get('confirmation'))
      return setError(t('The new passwords must match.', '两次输入的新密码不一致。'))
    if (newPassword === currentPassword)
      return setError(t('Choose a different password.', '新密码不能与当前密码相同。'))
    if (new TextEncoder().encode(newPassword).length > 72)
      return setError(t('The password exceeds 72 bytes.', '密码不能超过 72 字节。'))
    if (await run('/password', 'POST', { currentPassword, newPassword }, t('Password updated', '已更改密码')))
      form.reset()
  }

  return (
    <Section
      icon={KeyRound}
      title={t('Change password', '修改密码')}
      description={
        demo
          ? t('Create an account to set your password.', '创建账户后即可设置密码。')
          : t('Use at least 8 characters.', '至少使用 8 个字符。')
      }
    >
      {demo ? (
        <DemoPrompt />
      ) : (
        <Form className="pref-password" onSubmit={submit}>
          <Input type="hidden" name="username" value={username} autoComplete="username" />
          {[
            ['currentPassword', t('Current password', '当前密码')],
            ['newPassword', t('New password', '新密码')],
            ['confirmation', t('Confirm new password', '确认新密码')],
          ].map(([name, label]) => (
            <PasswordInput key={name} className="pref-field">
              <PasswordInputLabel>{label}</PasswordInputLabel>
              <PasswordInputControl>
                <PasswordInputField
                  name={name}
                  required
                  disabled={busy}
                  minLength={name === 'currentPassword' ? 1 : 8}
                  autoComplete={name === 'currentPassword' ? 'current-password' : 'new-password'}
                />
                <PasswordInputVisibilityTrigger
                  disabled={busy}
                  aria-label={t('Toggle visibility of ', '切换显示') + label}
                >
                  <PasswordInputIndicator hidden={<Eye size={16} />} visible={<EyeOff size={16} />} />
                </PasswordInputVisibilityTrigger>
              </PasswordInputControl>
            </PasswordInput>
          ))}
          <Fault error={error} />
          <Button type="submit" loading={busy}>
            {t('Update password', '更新密码')}
          </Button>
        </Form>
      )}
    </Section>
  )
}

export function Data() {
  const { t, member, demo } = useApp()
  const [confirm, setConfirm] = useState(false)
  const [phrase, setPhrase] = useState('')
  const { run, busy, error, setError } = useTask()
  function cancel() {
    setConfirm(false)
    setPhrase('')
    setError('')
  }
  return (
    <div className="stack">
      <Section
        icon={FileDown}
        title={t('Import & export', '导入和导出')}
        description={t('Transfer subscriptions as CSV or JSON.', '使用 CSV 或 JSON 转移订阅。')}
      >
        <div className="pref-actions">
          <DataActions />
        </div>
      </Section>
      {!member && (
        <>
          <Backup />
          {!demo && <Uploads />}
          <Section
            icon={Database}
            title={t('Reset data', '重置数据')}
            description={t(
              'Permanently delete subscriptions, price history, payments and notification history. This also revokes your private calendar link. Your account, preferences, categories, payment methods, budget and exchange rates stay in place.',
              '永久删除订阅、价格历史、付款和通知记录，并撤销私人日历链接。账户、偏好设置、分类、付款方式、预算和汇率将保留。',
            )}
          >
            {confirm ? (
              <Form
                className="pref-password"
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (
                    phrase === 'RESET' &&
                    (await run('/reset', 'POST', {}, t('Data cleared', '已清空数据')))
                  )
                    cancel()
                }}
              >
                <Label className="pref-field">
                  {t('Type RESET to confirm. You cannot undo this.', '输入 RESET 以确认。此操作无法撤销。')}
                  <Input
                    autoFocus
                    value={phrase}
                    onChange={(e) => setPhrase(e.target.value)}
                    disabled={busy}
                    autoComplete="off"
                  />
                </Label>
                <Fault error={error} />
                <div className="pref-actions">
                  <Button variant="outline" type="button" onClick={cancel} disabled={busy}>
                    {t('Cancel', '取消')}
                  </Button>
                  <Button variant="destructive" type="submit" disabled={busy || phrase !== 'RESET'}>
                    {t('Delete all data', '删除所有数据')}
                  </Button>
                </div>
              </Form>
            ) : (
              <Button variant="destructive" onClick={() => setConfirm(true)}>
                {t('Reset data', '重置数据')}
              </Button>
            )}
          </Section>
        </>
      )}
    </div>
  )
}
