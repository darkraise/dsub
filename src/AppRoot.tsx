import { Form } from './ui'
import { translateVi, viLabels } from './vi'
import { Eye, EyeOff } from 'lucide-react'
import { useState, useCallback, useEffect, useRef, useLayoutEffect, useMemo, lazy, Suspense } from 'react'
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Input,
  Label,
  Alert,
  Spinner,
  Card,
  PasswordInput,
  PasswordInputControl,
  PasswordInputLabel,
  PasswordInputField,
  PasswordInputVisibilityTrigger,
  PasswordInputIndicator,
  UiI18nProvider,
} from 'darkraise-ui'
import { AppContext, type StatusFilter } from './app'
import type { Session, Settings, Page, Option } from './types'
import { request, ApiError, loadWorkspace, ready, type Workspace, type Scope } from './workspace'
import { Shell, Brand } from './Shell'
import { Dashboard } from './Dashboard'
import { SubscriptionDialogs, Subscriptions, Payments } from './subscriptions'
const SettingsPage = lazy(() => import('./settings').then((m) => ({ default: m.SettingsPage })))
const Notifications = lazy(() => import('./settings').then((m) => ({ default: m.Notifications })))
const Reports = lazy(() => import('./Reports'))
const Planner = lazy(() => import('./Planner'))

const zh = {
  calendar: {
    previousMonth: '上个月',
    nextMonth: '下个月',
    previousYear: '上一年',
    nextYear: '下一年',
    previousDecade: '上十年',
    nextDecade: '下十年',
    chooseMonth: '选择月份',
    chooseYear: '选择年份',
    weekNumber: '周数',
  },
  passwordInput: { show: '显示密码', hide: '隐藏密码', visible: '密码已显示', hidden: '密码已隐藏' },
  controls: {
    Hour: '小时',
    Minute: '分钟',
    Now: '现在',
    OK: '确定',
    Close: '关闭',
    Dismiss: '关闭',
    Clear: '清除',
  },
}
const pages = {
  dashboard: Dashboard,
  subscriptions: Subscriptions,
  payments: Payments,
  reports: Reports,
  planner: Planner,
  settings: SettingsPage,
  notifications: Notifications,
}
function current() {
  const name = location.hash.slice(1)
  return Object.hasOwn(pages, name) ? (name as Page) : 'dashboard'
}
export function App() {
  const [page, setPage] = useState<Page>(current)
  const [session, setSession] = useState<Session>()
  const [state, renderState] = useState<Workspace>()
  const cache = useRef<Workspace>(undefined)
  const [stale, setStale] = useState<'saved' | 'offline'>()
  const setState = useCallback((data: Workspace | undefined) => {
    cache.current = data
    renderState(data)
    setStale(undefined)
  }, [])
  const [problem, setProblem] = useState('')
  const [selected, select] = useState<number | 'new' | null>(null)
  const [creating, setCreating] = useState(false)
  const [month, setMonth] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const [reportRange, setReportRange] = useState<'12' | 'year'>('12')
  const scope: Scope =
    page === 'reports' || page === 'payments' ? 'all' : typeof selected === 'number' ? selected : null
  const history = page === 'notifications'
  const target = useRef({ scope, history })
  useLayoutEffect(() => {
    target.current = { scope, history }
  }, [scope, history])
  const [notice, setNotice] = useState('')
  const timer = useRef<number>(undefined)
  const version = useRef(0)
  const toast = useCallback((text: string) => {
    clearTimeout(timer.current)
    setNotice(text)
    timer.current = window.setTimeout(() => setNotice(''), 3400)
  }, [])
  const refresh = useCallback(async () => {
    const id = ++version.current
    const { scope, history } = target.current
    try {
      const data = await loadWorkspace(cache.current, scope, history, () => id !== version.current)
      if (data && id === version.current) setState(data)
    } catch (error) {
      if (id !== version.current) return
      setStale((previous) => previous || 'offline')
      throw error
    }
  }, [setState])
  const loaded = state && ready(state, scope, history)
  const warning = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (stale !== 'saved') return
    const frame = requestAnimationFrame(() => {
      warning.current?.scrollIntoView({ block: 'start' })
      warning.current?.querySelector('button')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [stale])
  useEffect(() => {
    if (loaded === false) void refresh().catch(() => {})
  }, [loaded, scope, history, refresh])
  const start = useCallback(async () => {
    setProblem('')
    try {
      const session = await request<Session>('/session')
      setSession(session)
      if (session.setup || session.username) await refresh()
      else setState(undefined)
    } catch (error) {
      setProblem((error as Error).message)
    }
  }, [refresh, setState])
  const mutate = useCallback(
    async (path: string, method = 'POST', body?: unknown) => {
      try {
        if (path === '/settings' && method === 'PUT') {
          const result = await request<Settings>(path, method, body)
          if (
            cache.current &&
            result.timezone === cache.current.settings.timezone &&
            result.ratesUpdatedAt === cache.current.settings.ratesUpdatedAt &&
            !stale &&
            ready(cache.current, target.current.scope, target.current.history)
          ) {
            version.current++
            setState({ ...cache.current, settings: result })
            return
          }
        } else if (method === 'POST' && (path === '/methods' || path === '/categories')) {
          // Inline option creation must preserve the surrounding subscription draft.
          const option = await request<Option>(path, method, body)
          const key = path === '/methods' ? 'methods' : 'categories'
          const current = cache.current
          if (current) {
            version.current++
            const items = current[key].filter((o) => o.id !== option.id)
            setState({ ...current, [key]: [...items, option] })
          }
          return
        } else await request(path, method, body)
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) await start()
        if (error instanceof ApiError && error.code === 'STALE_REVISION') await refresh().catch(() => {})
        throw error
      }
      // The server committed the write. Never ask a user to repeat it because a read failed.
      try {
        await refresh()
      } catch {
        select(null)
        setStale('saved')
      }
    },
    [start, refresh, setState, stale],
  )
  useEffect(() => {
    void start()
    const change = () => {
      select(null)
      setNotice('')
      if (current() !== 'subscriptions') setStatusFilter('')
      if (current() !== 'reports') setReportRange('12')
      if (current() !== 'payments') setMonth('')
      setPage(current())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [start])
  useEffect(() => {
    if (!state) return
    const update = async () => {
      if (document.hidden) return
      try {
        const latest = await request<Session>('/session')
        if (
          latest.setup !== session?.setup ||
          latest.username !== session?.username ||
          latest.member !== session?.member
        ) {
          // Keep open tabs in sync when another tab leaves the demo or signs out.
          setCreating(false)
          select(null)
          setState(undefined)
          setMonth('')
          await start()
        } else await refresh()
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) void start()
      }
    }
    const interval = setInterval(update, 60000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', update)
    }
  }, [!!state, session, refresh, start, setState])

  const theme = state?.settings.theme || localStorage.getItem('theme') || 'light'
  const savedLanguage = localStorage.getItem('language')
  const language =
    state?.settings.language || (savedLanguage === 'zh-CN' || savedLanguage === 'vi' ? savedLanguage : 'en')
  const t = (en: string, zh: string) => (language === 'vi' ? translateVi(en) : language === 'en' ? en : zh)
  const labels = language === 'vi' ? viLabels : language === 'zh-CN' ? zh : undefined
  useLayoutEffect(() => {
    document.documentElement.lang = language
    localStorage.setItem('theme', theme)
    localStorage.setItem('language', language)
    const media = matchMedia('(prefers-color-scheme:dark)')
    function apply() {
      const mode = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.mode = mode
      document.documentElement.classList.toggle('dark', mode === 'dark')
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme, language])

  const auth = async (username: string, password: string) => {
    await request(creating ? '/setup' : '/login', 'POST', { username, password })
    setCreating(false)
    select(null)
    setState(undefined)
    setMonth('')
    location.hash = 'dashboard'
    await start()
  }
  const logout = async () => {
    try {
      await request('/logout', 'POST')
      version.current++
      setState(undefined)
      setSession({ setup: false, username: null })
      select(null)
      setMonth('')
      location.hash = 'dashboard'
    } catch (e) {
      toast((e as Error).message)
    }
  }
  const currency = state?.settings.currency || 'USD'
  const rates = state?.settings.rates
  const money = useMemo(() => {
    const formats = new Map<string, Intl.NumberFormat>()
    return (amount: number, code = currency) => {
      let formatter = formats.get(code)
      if (!formatter) {
        formatter = new Intl.NumberFormat(language === 'en' ? 'en-US' : language, {
          style: 'currency',
          currency: code,
        })
        formats.set(code, formatter)
      }
      return formatter.format(amount)
    }
  }, [language, currency])
  const convert = useCallback(
    (amount: number, code: string) => (rates ? (amount * rates[currency]) / rates[code] : amount),
    [currency, rates],
  )
  if (problem)
    return (
      <div className="center-page">
        <Brand />
        <Alert variant="destructive">{problem}</Alert>
        <Button onClick={start}>{t('Try again', '重试')}</Button>
      </div>
    )
  if (session && !session.setup && !session.username)
    return (
      <div className="center-page">
        <UiI18nProvider locale={language} labels={labels}>
          <Card className="card login-box">
            <Brand />
            <h1>{t('Sign in', '登录')}</h1>
            <AuthForm t={t} auth={auth} />
          </Card>
        </UiI18nProvider>
      </div>
    )
  if (!session || !state)
    return (
      <div className="center-page">
        <Brand />
        <Spinner variant="primary" aria-label={t('Loading', '加载中')} />
      </div>
    )
  const currentPage = session.member && page === 'notifications' ? 'settings' : page
  const View = pages[currentPage]
  return (
    <UiI18nProvider locale={language} labels={labels}>
      <AppContext.Provider
        value={{
          ...state,
          request,
          statusFilter,
          setStatusFilter,
          reportRange,
          setReportRange,
          t,
          money,
          convert,
          mutate,
          refresh,
          toast,
          month,
          setMonth,
          username: session.username || 'Demo',
          demo: session.setup,
          member: !!session.member,
          go: (p) => {
            location.hash = p
          },
          setup: () => setCreating(true),
          logout,
          openSubscription: (id) => select(id ?? 'new'),
          selected: loaded ? selected : null,
          closeSubscription: () => select(null),
        }}
      >
        <Shell page={currentPage}>
          {stale && (
            <Alert ref={warning} variant="warning" className="refresh-warning">
              {stale === 'saved'
                ? t('Saved. The displayed data may be out of date.', '已保存。显示的数据可能已过期。')
                : t('Could not refresh your data.', '无法刷新数据。')}
              <Button variant="outline" onClick={() => void refresh().catch(() => {})}>
                {t('Retry refresh', '重新刷新')}
              </Button>
            </Alert>
          )}
          {notice && !stale && (
            <Alert role="status" className="toast-message">
              {notice}
            </Alert>
          )}
          <Suspense fallback={<Spinner variant="primary" aria-label={t('Loading', '加载中')} />}>
            {ready(state, scope === 'all' ? scope : null, history) ? (
              <View />
            ) : (
              !stale && <Spinner variant="primary" aria-label={t('Loading', '加载中')} />
            )}
          </Suspense>
        </Shell>
        <SubscriptionDialogs />
        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent size="sm">
            <DialogTitle>{t('Create your account', '创建账户')}</DialogTitle>
            <p className="muted">
              {t(
                'Start with an empty workspace. Sample records and demo changes will be discarded.',
                '使用空白工作区开始。示例数据和演示中的更改将被清除。',
              )}
            </p>
            {creating && <AuthForm t={t} auth={auth} setup />}
          </DialogContent>
        </Dialog>
      </AppContext.Provider>
    </UiI18nProvider>
  )
}
function AuthForm({
  auth,
  t,
  setup = false,
}: {
  auth: (username: string, password: string) => Promise<void>
  t: (en: string, zh: string) => string
  setup?: boolean
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Form
      className="stack auth-form"
      onSubmit={async (e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        setBusy(true)
        setError('')
        try {
          await auth(String(data.get('username')).trim(), String(data.get('password')))
        } catch (err) {
          setError(t((err as Error).message, '登录或创建账户失败，请检查输入。'))
        } finally {
          setBusy(false)
        }
      }}
    >
      <Label>
        {t('Username', '用户名')}
        <Input autoComplete="username" maxLength={64} required name="username" />
      </Label>
      <PasswordInput>
        <PasswordInputLabel>{t('Password', '密码')}</PasswordInputLabel>
        <PasswordInputControl>
          <PasswordInputField
            minLength={setup ? 8 : undefined}
            placeholder={setup ? t('At least 8 characters', '至少8个字符') : undefined}
            required
            name="password"
            autoComplete={setup ? 'new-password' : 'current-password'}
          />
          <PasswordInputVisibilityTrigger>
            <PasswordInputIndicator visible={<EyeOff size={16} />} hidden={<Eye size={16} />} />
          </PasswordInputVisibilityTrigger>
        </PasswordInputControl>
      </PasswordInput>
      {error && <Alert variant="destructive">{error}</Alert>}
      <Button loading={busy} type="submit">
        {setup ? t('Create account', '创建账户') : t('Sign in', '登录')}
      </Button>
    </Form>
  )
}
