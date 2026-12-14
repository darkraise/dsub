import { useState } from 'react'
import { Badge, Button, Card, CardTitle, EmptyState, Input, Label } from 'darkraise-ui'
import { Choice } from '../ui'
import { BellOff, Mail, RefreshCw, RotateCw, Search, Send, Trash2 } from 'lucide-react'
import { useApp } from '../app'
import type { Notice } from '../types'
import { Fault, timestamp, serverChannels } from './ui'
import { useTask } from './useTask'

const pageSize = 20

export function History({ ids, showAll }: { ids: number[] | null; showAll: () => void }) {
  const { notifications, settings, t, demo, configured } = useApp()
  const { busy, error, setError, run } = useTask()
  const [confirm, setConfirm] = useState(false)
  const [limit, setLimit] = useState(pageSize)
  const [search, setSearch] = useState('')
  const [channel, setChannel] = useState('')
  const [status, setStatus] = useState('')
  const [type, setType] = useState('')
  const [failedId, setFailedId] = useState<number>()
  const roles: Record<Notice['type'], string> = {
    test: t('Test message', '测试消息'),
    reminder: t('Renewal reminder', '续订提醒'),
    expiration: t('Expiration warning', '过期提醒'),
    renewal: t('Renewal confirmation', '续订成功通知'),
    change: t('Subscription change', '订阅变更通知'),
    failure: t('Renewal failure', '续订失败通知'),
    deadline: t('Cancellation deadline', '取消截止日期'),
  }
  const channels = { email: t('Email', '电子邮件'), telegram: 'Telegram', ...serverChannels }
  const recipients = { email: settings.email, telegram: settings.chatId, ...serverChannels }
  const statuses = { sent: t('Sent', '已发送'), failed: t('Failed', '失败'), retried: t('Retried', '已重试') }
  const query = search.trim().toLowerCase()
  const selected = new Set(ids)
  if (ids) {
    // Include follow-up attempts when a row in this check is retried.
    for (let i = notifications.length - 1; i >= 0; i--) {
      const row = notifications[i]
      if (row.retryOf && selected.has(row.retryOf)) selected.add(row.id)
    }
  }
  const records = ids ? notifications.filter((item) => selected.has(item.id)) : notifications
  const filtered = records.filter(
    (item) =>
      (!channel || item.channel === channel) &&
      (!status || (item.retriedBy ? 'retried' : item.status) === status) &&
      (!type || item.type === type) &&
      [item.message, item.recipient, item.error, roles[item.type]].some((value) =>
        value?.toLowerCase().includes(query),
      ),
  )
  const sent = records.filter((n) => n.status === 'sent').length
  const retried = records.filter((n) => n.retriedBy).length

  function filter(
    label: string,
    options: Record<string, string>,
    value: string,
    onChange: (value: string) => void,
  ) {
    return (
      <Choice
        className="pref-filter"
        label={label}
        value={value || 'all'}
        onChange={(next) => {
          onChange(next === 'all' ? '' : next)
          setLimit(pageSize)
        }}
        options={[
          { value: 'all', label },
          ...Object.entries(options).map(([value, label]) => ({ value, label })),
        ]}
      />
    )
  }
  function clearFilters() {
    showAll()
    setSearch('')
    setChannel('')
    setStatus('')
    setType('')
    setLimit(pageSize)
  }
  function showConfirm(open: boolean) {
    setConfirm(open)
    setFailedId(undefined)
    setError('')
  }

  return (
    <Card className="pref-section">
      <div className="pref-history-head">
        <CardTitle role="heading" aria-level={2}>
          {t('Delivery history', '发送历史')}
        </CardTitle>
        {records.length > 0 && (
          <>
            <Badge variant="secondary">
              {(sent / records.length).toLocaleString(settings.language, {
                style: 'percent',
                maximumFractionDigits: 1,
              })}{' '}
              {t('success', '成功率')} · {records.length} {t('attempts', '次尝试')}
            </Badge>
            <Badge variant="success-subtle">
              {sent} {statuses.sent}
            </Badge>
            <Badge variant="destructive-subtle">
              {records.length - sent - retried} {statuses.failed}
            </Badge>
            {retried > 0 && (
              <Badge variant="secondary">
                {retried} {statuses.retried}
              </Badge>
            )}
          </>
        )}
        <Button
          variant="outline"
          disabled={busy || confirm}
          onClick={() => {
            setFailedId(undefined)
            void run('/state', 'GET', undefined, t('History refreshed', '历史已刷新'))
          }}
        >
          <RefreshCw size={14} />
          {t('Refresh', '刷新')}
        </Button>
        {!ids && notifications.length > 0 && (
          <Button variant="outline" disabled={busy || confirm} onClick={() => showConfirm(true)}>
            <Trash2 size={14} />
            {t('Clear history', '清空历史')}
          </Button>
        )}
      </div>
      {ids && (
        <div className="pref-tip">
          <strong>{t('Deliveries from this check', '本次检查的发送记录')}</strong>
          <Button variant="outline" onClick={clearFilters}>
            {t('Show all history', '显示全部历史')}
          </Button>
        </div>
      )}
      {confirm && (
        <div className="pref-tip">
          <strong>
            {t(
              'Delete all notification records? This cannot be undone.',
              '删除所有通知记录？此操作无法撤销。',
            )}
          </strong>
          <div className="pref-actions">
            <Button variant="outline" disabled={busy} onClick={() => showConfirm(false)}>
              {t('Cancel', '取消')}
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                if (await run('/notifications', 'DELETE', undefined, t('History cleared', '历史已清空'))) {
                  showConfirm(false)
                  clearFilters()
                }
              }}
            >
              {t('Delete all', '删除全部')}
            </Button>
          </div>
        </div>
      )}
      {!failedId && <Fault error={error} />}
      {notifications.length > 0 && (
        <div className="pref-filters">
          <Label>
            <Search size={16} />
            <Input
              type="search"
              placeholder={t('Search messages or recipients', '搜索消息或收件人')}
              aria-label={t('Search messages or recipients', '搜索消息或收件人')}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setLimit(pageSize)
              }}
            />
          </Label>
          {filter(t('All channels', '所有渠道'), channels, channel, setChannel)}
          {filter(t('All statuses', '所有状态'), statuses, status, setStatus)}
          {filter(t('All types', '所有类型'), roles, type, setType)}
        </div>
      )}
      {!filtered.length ? (
        <EmptyState
          icon={<BellOff size={28} />}
          title={
            notifications.length
              ? t('No matching messages', '没有符合条件的消息')
              : t('No notifications yet', '暂无通知')
          }
          action={
            notifications.length ? (
              <Button variant="outline" onClick={clearFilters}>
                {t('Clear filters', '重置筛选')}
              </Button>
            ) : undefined
          }
          description={
            notifications.length
              ? undefined
              : t(
                  'Sent reminders and test messages will appear here.',
                  '已发送的提醒和测试消息将显示在这里。',
                )
          }
        />
      ) : (
        <div className="pref-list">
          {filtered.slice(0, limit).map((item) => (
            <article key={item.id} className="pref-notice">
              <span className="pref-icon">
                {item.channel === 'email' ? <Mail size={18} /> : <Send size={18} />}
              </span>
              <div>
                <div className="pref-actions">
                  <strong>{roles[item.type]}</strong>
                  <Badge
                    variant={
                      item.retriedBy
                        ? 'secondary'
                        : item.status === 'sent'
                          ? 'success-subtle'
                          : 'destructive-subtle'
                    }
                  >
                    {item.retriedBy ? statuses.retried : statuses[item.status]}
                  </Badge>
                </div>
                <p className="muted">
                  #{item.id} · {channels[item.channel]} ·{' '}
                  {item.recipient !== channels[item.channel] && item.recipient + ' · '}
                  <time dateTime={item.createdAt}>{timestamp(item.createdAt, settings.language)}</time>
                </p>
                {item.retryOf && (
                  <p className="muted">
                    {t('Retry of #', '重试记录 #')}
                    {item.retryOf}
                  </p>
                )}
                {item.retriedBy && (
                  <p className="muted">
                    {t('Follow-up attempt #', '后续尝试 #')}
                    {item.retriedBy}
                  </p>
                )}
                <p className="pref-body">{item.message}</p>
                {item.error && (
                  <p className={item.retriedBy ? 'muted' : 'pref-error'}>
                    {t(item.error, '发送失败，请检查收件人和服务器配置。')}
                  </p>
                )}
                {item.status === 'failed' &&
                  !item.retriedBy &&
                  recipients[item.channel] !== item.recipient && (
                    <p className="muted">
                      {recipients[item.channel]
                        ? t('Retry sends to ', '重试将发送至 ') + recipients[item.channel]
                        : t('Save a recipient before retrying.', '重试前请先保存收件人。')}
                    </p>
                  )}
                {item.id === failedId && <Fault error={error} />}
              </div>
              {item.status === 'failed' && !item.retriedBy && (
                <Button
                  variant="outline"
                  disabled={busy || demo || confirm || !configured[item.channel] || !recipients[item.channel]}
                  onClick={() => {
                    setFailedId(item.id)
                    void run(
                      '/notifications/' + item.id + '/retry',
                      'POST',
                      {},
                      t('Sent again', '已重新发送'),
                    )
                  }}
                >
                  <RotateCw size={15} />
                  {t('Retry', '重试')}
                </Button>
              )}
            </article>
          ))}
        </div>
      )}
      {filtered.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + pageSize)}>
          {t('Show more', '显示更多')} ({filtered.length - limit})
        </Button>
      )}
    </Card>
  )
}
