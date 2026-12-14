import { useEffect, useLayoutEffect, useState, useRef, type ReactNode } from 'react'
import {
  Bell,
  LayoutDashboard,
  CalendarDays,
  CreditCard,
  Settings,
  ChartNoAxesCombined,
  Search,
  Sun,
  Moon,
  Monitor,
  ReceiptText,
  LogOut,
  Menu,
  ChevronRight,
  Plus,
  ArrowUpRight,
} from 'lucide-react'
import {
  Avatar,
  AvatarFallback,
  Button,
  ButtonGroup,
  Card,
  Dialog,
  DialogContent,
  DialogTitle,
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
  Input,
  Kbd,
  NavigationMenu,
  NavigationMenuLink,
  Toggle,
} from 'darkraise-ui'
import { useApp } from './app'
import { Action, Hint } from './ui'
import { ServiceIcon } from './ServiceIcon'
import type { Page } from './types'
import './shell.css'

export function Brand() {
  return (
    <a className="brand" href="#dashboard">
      <img width="34" height="34" alt="" src="/dsub.svg" />
      dsub
    </a>
  )
}
export function Shell({ page, children }: { page: Page; children: ReactNode }) {
  const {
    t,
    settings,
    mutate,
    toast,
    username,
    demo,
    member,
    setup,
    logout,
    go,
    notifications,
    setMonth: appMonth,
    setStatusFilter,
    setReportRange,
  } = useApp()
  const [mobile, show] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!mobile) return
    const opener = trigger.current
    const wide = matchMedia('(min-width: 901px)')
    const dismiss = () => show(false)
    wide.addEventListener('change', dismiss)
    return () => {
      wide.removeEventListener('change', dismiss)
      // The mobile bar may have become inert before Drawer captured the opener.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) opener?.focus()
      })
    }
  }, [mobile])
  const [search, setSearch] = useState(false)
  const open = () => {
    show(false)
    setSearch(true)
  }
  const nav = [
    ['dashboard', LayoutDashboard, t('Dashboard', '仪表盘')],
    ['subscriptions', CreditCard, t('Subscriptions', '订阅')],
    ['planner', CalendarDays, t('Planner', '规划')],
    ['payments', ReceiptText, t('Payments', '付款记录')],
    ['reports', ChartNoAxesCombined, t('Reports', '支出报告')],
    ['notifications', Bell, t('Notifications', '通知')],
    ['settings', Settings, t('Settings', '设置')],
  ] as const
  const title = nav.find(([key]) => key === page)?.[2]
  useEffect(() => {
    document.title = title + ' · dsub'
    show(false)
  }, [page, title])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('[role=dialog]')) open()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const links = nav
    .filter(([id]) => !member || id !== 'notifications')
    .map(([id, Icon, label]) => (
      <NavigationMenuLink
        key={id}
        active={page === id}
        href={'#' + id}
        onClick={() => {
          show(false)
          if (id === 'payments') appMonth('')
          if (id === 'subscriptions') setStatusFilter('')
          if (id === 'reports') setReportRange('12')
        }}
        aria-current={page === id ? 'page' : undefined}
      >
        <Icon size={19} />
        {label}
        {id === 'notifications' && notifications[0]?.status === 'failed' && !notifications[0].retriedBy && (
          <span className="failure-dot" />
        )}
      </NavigationMenuLink>
    ))
  const navigation = (
    <>
      <div className="side-brand" onClick={() => show(false)}>
        <Brand />
      </div>
      <Action className="search-launch" onClick={open}>
        <Search size={17} />
        {t('Search', '搜索')}
        <Kbd>{navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'}</Kbd>
      </Action>
      <NavigationMenu data-orientation="vertical" aria-label={t('Navigation', '导航')}>
        <small>{t('Workspace', '工作区')}</small>
        {links.slice(0, 5)}
        <small>{t('Manage', '管理')}</small>
        {links.slice(5)}
      </NavigationMenu>
      <div className="sidebar-bottom">
        {demo && (
          <Card className="demo-card" border="none">
            <b>{t('Demo workspace', '演示工作区')}</b>
            <p>
              {t(
                'Changes are temporary. Create an account to save your own subscriptions.',
                '更改是临时的，创建账户后即可保存自己的订阅。',
              )}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                show(false)
                setup()
              }}
            >
              {t('Create account', '创建账户')}
              <ArrowUpRight size={15} />
            </Button>
          </Card>
        )}
        <ButtonGroup className="theme-picker" aria-label={t('Theme', '主题')}>
          {(
            [
              [Sun, 'light', t('Light', '浅色')],
              [Moon, 'dark', t('Dark', '深色')],
              [Monitor, 'system', t('System', '系统')],
            ] as const
          ).map(([Icon, mode, label]) => (
            <Hint key={mode} text={label}>
              <Toggle
                aria-label={label}
                pressed={settings.theme === mode}
                onPressedChange={(pressed) => {
                  if (pressed) void mutate('/settings', 'PUT', { theme: mode }).catch((e) => toast(e.message))
                }}
              >
                <Icon size={16} />
              </Toggle>
            </Hint>
          ))}
        </ButtonGroup>
        <div className="side-profile">
          <Action
            onClick={() => {
              show(false)
              go('settings')
            }}
          >
            <Avatar className="avatar" aria-hidden="true">
              <AvatarFallback>{Array.from(username)[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <span>
              <b>{demo ? t('Demo user', '演示用户') : username}</b>
              <small>
                {member ? t('Household member', '家庭成员') : t('Personal workspace', '个人工作区')}
              </small>
            </span>
            {demo && <ChevronRight size={16} />}
          </Action>
          {!demo && (
            <Hint text={t('Sign out', '退出')}>
              <Button
                variant="ghost"
                size="icon"
                className="icon-btn"
                onClick={logout}
                aria-label={t('Sign out', '退出')}
              >
                <LogOut size={17} />
              </Button>
            </Hint>
          )}
        </div>
      </div>
    </>
  )
  return (
    <>
      <Drawer direction="left" open={mobile} onOpenChange={show}>
        <div className="mobile-bar" inert={mobile}>
          <DrawerTrigger ref={trigger} asChild>
            <Button
              variant="ghost"
              size="icon"
              className="icon-btn"
              aria-label={t('Open navigation', '打开导航')}
            >
              <Menu />
            </Button>
          </DrawerTrigger>
          <div className="row">
            <Brand />
            {demo && (
              <Action className="demo-pill" onClick={setup}>
                {t('Demo', '演示')}
              </Action>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="icon-btn"
            aria-label={t('Search', '搜索')}
            onClick={open}
          >
            <Search />
          </Button>
        </div>
        <DrawerContent
          className="sidebar expanded"
          aria-describedby={undefined}
          aria-hidden={!mobile}
          inert={!mobile}
        >
          <DrawerTitle className="sr-only">{t('Navigation', '导航')}</DrawerTitle>
          {navigation}
        </DrawerContent>
      </Drawer>
      {!mobile && (
        <aside className="sidebar" aria-label={t('Navigation', '导航')}>
          {navigation}
        </aside>
      )}
      <main className="content" inert={mobile}>
        <div className="page">{children}</div>
      </main>
      <Dialog open={search} onOpenChange={setSearch}>
        <DialogContent>
          <DialogTitle>{t('Search subscriptions', '搜索订阅')}</DialogTitle>
          {search && <Finder close={() => setSearch(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
function Finder({ close }: { close: () => void }) {
  const { t, subscriptions, openSubscription, money } = useApp()
  const [query, setQuery] = useState('')
  const result = subscriptions.filter((s) =>
    (s.name + ' ' + s.plan + ' ' + s.notes).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const choose = (id?: number) => {
    close()
    openSubscription(id)
  }
  return (
    <>
      <Input
        placeholder={t('Service, plan or notes', '服务、方案或备注')}
        aria-label={t('Search', '搜索')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          // Do not let the same Enter activate a focused action in the new dialog.
          e.preventDefault()
          if (result.length) choose(result[0].id)
        }}
      />
      <div className="results">
        {result.map((s) => (
          <Action key={s.id} onClick={() => choose(s.id)}>
            <ServiceIcon name={s.name} website={s.website} size={30} />
            <b>{s.name}</b>
            <span className="muted">{s.plan}</span>
            <span>{money(s.amount, s.currency)}</span>
          </Action>
        ))}
        {!result.length && <p className="muted">{t('No subscriptions found', '未找到订阅')}</p>}
      </div>
      <Button variant="outline" onClick={() => choose()}>
        <Plus size={16} />
        {t('Add subscription', '添加订阅')}
      </Button>
    </>
  )
}
