import { useRef, useState } from 'react'
import { useApp } from '../app'
import { ApiError } from '../workspace'

const chineseErrors: Record<string, string> = {
  CHANNEL_UNCONFIGURED: '请先在“连接”中设置此通知渠道。',
  RECIPIENT_REQUIRED: '请先保存收件人信息。',
  DELIVERY_PENDING: '请等待发送完成后再清空历史。',
  DELIVERY_FAILED: '发送失败，请检查收件人和连接设置。',
  DELIVERY_NOT_FOUND: '找不到该通知。',
  DELIVERY_SENT: '该通知已发送或正在发送。',
  DELIVERY_RETRIED: '该通知已重试。',
  'Enter a Telegram chat ID.': '请输入 Telegram 聊天 ID。',
  'Enter a valid recipient email address.': '请输入有效的收件人邮箱。',
  'Current password is incorrect.': '当前密码不正确。',
  'Invalid time zone.': '时区无效。',
  'Could not refresh rates. Your saved rates have been kept.': '无法刷新汇率，已保留原汇率。',
}

export function useTask() {
  const { mutate, refresh, toast, t } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)

  async function run(path: string, method: string, data: unknown, success: string) {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (path === '/state' && method === 'GET') await refresh()
      else await mutate(path, method, data)
      toast(success)
      return true
    } catch (e) {
      const key = e instanceof ApiError ? e.code || e.message : ''
      setError(
        t(
          e instanceof Error ? e.message : 'Something went wrong. Try again.',
          chineseErrors[key] || '操作失败，请重试。',
        ),
      )
      // A failed delivery is recorded in history even when the API returns an error.
      if (path === '/test' || path.endsWith('/retry')) await refresh().catch(() => {})
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return { busy, error, setError, run }
}
