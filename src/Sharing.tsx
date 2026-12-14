import { useState, useEffect, type FormEvent } from 'react'
import {
  Button,
  Input,
  Label,
  Alert,
  PasswordInput,
  PasswordInputControl,
  PasswordInputField,
  PasswordInputLabel,
  PasswordInputVisibilityTrigger,
  PasswordInputIndicator,
  Spinner,
} from 'darkraise-ui'
import { Users, KeyRound, Eye, EyeOff } from 'lucide-react'
import { Section, Fault } from './settings/ui'
import { useApp } from './app'
import { Form } from './ui'

interface Access {
  members: { id: number; username: string }[]
  keys: { id: number; label: string; expires: number }[]
}
export function Sharing() {
  const { demo, t, settings, request, setup, toast } = useApp()
  const [data, setData] = useState<Access>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState('')
  const [token, setToken] = useState('')
  useEffect(() => {
    if (demo) return
    let alive = true
    request<Access>('/sharing')
      .then((r) => {
        if (alive) setData(r)
      })
      .catch((e) => {
        if (alive) setError(e.message)
      })
    return () => {
      alive = false
    }
  }, [demo, request])
  if (demo)
    return (
      <Section
        icon={Users}
        title={t('Sharing', '共享')}
        description={t(
          'Create an account to share your workspace and manage API keys.',
          '创建账户后可共享工作区和管理 API 密钥。',
        )}
      >
        <Button onClick={setup}>{t('Create account', '创建账户')}</Button>
      </Section>
    )
  async function save(path: string, form?: HTMLFormElement) {
    if (busy) return
    setBusy(true)
    setError('')
    setConfirm('')
    setToken('')
    try {
      const result = await request<{ token?: string }>(
        '/sharing/' + path,
        form ? 'POST' : 'DELETE',
        form ? Object.fromEntries(new FormData(form)) : undefined,
      )
      if (result.token) setToken(result.token)
      form?.reset()
      toast(t('Access updated', '权限已更新'))
      setData(await request<Access>('/sharing'))
    } catch (error) {
      setError(t((error as Error).message, '无法更新权限，请检查输入。'))
    } finally {
      setBusy(false)
    }
  }
  function submit(path: string) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      void save(path, event.currentTarget)
    }
  }
  function item(path: string, label: string, expires?: number) {
    return (
      <div key={path} className="pref-actions">
        <strong style={{ flex: '1 1 100px', overflowWrap: 'anywhere' }}>{label}</strong>
        {expires && (
          <small className="muted">
            {expires < Date.now() ? t('Expired', '已过期') : t('Expires', '到期')} ·{' '}
            {new Date(expires).toLocaleDateString(settings.language)}
          </small>
        )}
        {confirm === path ? (
          <>
            <Button size="sm" variant="outline" onClick={() => setConfirm('')}>
              {t('Cancel', '取消')}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => save(path)}>
              {t('Confirm removal', '确认移除')}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(path)}>
            {t('Revoke access', '撤销访问')}
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className="stack">
      <Fault error={error} />
      {!data ? (
        !error && <Spinner variant="primary" />
      ) : (
        <div className="pref-grid">
          <Section
            icon={Users}
            title={t('Household members', '家庭成员')}
            description={t(
              'Members can view, edit and delete shared records and change budgets and preferences. Only you manage access, backups and notifications.',
              '成员可以查看、编辑和删除共享记录，修改预算及偏好。仅所有者可管理权限、备份和通知。',
            )}
          >
            {data.members.map((m) => item('members/' + m.id, m.username))}
            <Form className="stack" onSubmit={submit('members')}>
              <Label className="pref-field">
                {t('Username', '用户名')}
                <Input autoComplete="off" name="username" maxLength={64} required />
              </Label>
              <PasswordInput className="pref-field">
                <PasswordInputLabel>{t('Initial password', '初始密码')}</PasswordInputLabel>
                <PasswordInputControl>
                  <PasswordInputField
                    name="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder={t('At least 8 characters', '至少8个字符')}
                  />
                  <PasswordInputVisibilityTrigger>
                    <PasswordInputIndicator visible={<EyeOff size={16} />} hidden={<Eye size={16} />} />
                  </PasswordInputVisibilityTrigger>
                </PasswordInputControl>
              </PasswordInput>
              <Button type="submit" disabled={busy}>
                {t('Add member', '添加成员')}
              </Button>
            </Form>
          </Section>
          <Section
            icon={KeyRound}
            title={t('Read-only API keys', '只读 API 密钥')}
            description={t(
              'Keys allow reading subscriptions, payments, notes, prices and categories for 90 days. Keep them private.',
              '密钥在90天内可读取订阅、付款、备注、价格及分类。请妥善保管。',
            )}
          >
            {token && (
              <Alert variant="warning">
                <div className="stack">
                  {t('Save your key now. It is shown only once.', '请立即保存密钥，只显示一次。')}
                  <Input
                    aria-label={t('API key', 'API 密钥')}
                    readOnly
                    value={token}
                    onFocus={(e) => e.target.select()}
                  />
                  <Button variant="outline" onClick={() => setToken('')}>
                    {t('Done', '完成')}
                  </Button>
                </div>
              </Alert>
            )}
            {data.keys.map((k) => item('keys/' + k.id, k.label, k.expires))}
            <Form className="stack" onSubmit={submit('keys')}>
              <Label className="pref-field">
                {t('Key name', '密钥名称')}
                <Input name="label" maxLength={64} required />
              </Label>
              <Button type="submit" disabled={busy}>
                {t('Create API key', '创建 API 密钥')}
              </Button>
            </Form>
            <small className="muted" style={{ overflowWrap: 'anywhere' }}>
              GET /api/v1/subscriptions
              <br />
              Authorization: Bearer &lt;key&gt;
            </small>
          </Section>
        </div>
      )}
    </div>
  )
}
