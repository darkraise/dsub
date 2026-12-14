import { useState } from 'react'
import { Button, Input, Label, FileUpload, FileUploadHiddenInput, FileUploadTrigger } from 'darkraise-ui'
import { Archive, Download, Upload } from 'lucide-react'
import { useApp } from '../app'
import { Form } from '../ui'
import { upload, uploadError, UploadStatus, type UploadProgress } from '../upload'
import { ApiError, request } from '../workspace'
import { DemoPrompt, Fault, Section } from './ui'

type Preview = {
  file: File
  upload: string
  preview: string
  counts: { subscriptions: number; payments: number; notifications: number }
}

export function Backup() {
  const { demo, t } = useApp()
  const [pending, setPending] = useState<Preview>()
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<UploadProgress>()

  async function perform(task: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await task()
    } catch (err) {
      setError(
        err instanceof Error && !(err instanceof TypeError)
          ? err.message
          : t('Could not reach the server. Please try again.', '无法连接服务器，请重试。'),
      )
    } finally {
      setBusy(false)
      setProgress(undefined)
    }
  }
  async function download() {
    const response = await fetch('/api/backup')
    if (!response.ok) throw new Error(t('Could not download the backup.', '无法下载备份。'))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(await response.blob())
    link.download = 'dsub-' + new Date().toISOString().slice(0, 10) + '.sqlite'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  }
  function failure(error: unknown) {
    const known = uploadError(error, t)
    if (known) return new Error(known)
    const status = error instanceof ApiError ? error.status : 0
    if (status === 409 || status === 410) {
      cancel()
      return new Error(
        t('Your workspace changed. Choose the backup again.', '工作区已更改，请重新选择备份。'),
      )
    }
    if (status === 400)
      return new Error(
        t(
          'Choose a valid SQLite backup from this version of dsub.',
          '请选择此版本 dsub 生成的有效 SQLite 备份。',
        ),
      )
    return new Error(
      t(
        'Could not restore the backup. Check your connection and sign-in.',
        '无法恢复备份，请检查网络连接和登录状态。',
      ),
    )
  }
  // The file is uploaded once; the preview and the restore refer to the same upload.
  async function previewFile(file: File) {
    if (file.size > 128 * 1024 * 1024)
      throw new Error(t('The backup exceeds 128 MiB.', '备份文件超过 128 MiB。'))
    try {
      const id = await upload(file, 'restore', setProgress)
      const result = await request<Omit<Preview, 'file' | 'upload'>>('/restore/preview', 'POST', {
        upload: id,
      })
      setPending({ ...result, file, upload: id })
    } catch (error) {
      throw failure(error)
    }
  }
  async function restore({ upload: id, preview }: Preview) {
    const response = await fetch('/api/restore', {
      method: 'POST',
      body: JSON.stringify({ upload: id }),
      headers: { 'Content-Type': 'application/json', 'X-Dsub-Confirm': confirm, 'X-Dsub-Preview': preview },
    })
    if (!response.ok) {
      const json = await response.json().catch(() => null)
      throw failure(new ApiError(json?.error || '', response.status, json?.code))
    }
    window.location.reload()
  }
  function cancel() {
    if (pending) void fetch('/api/uploads/' + pending.upload, { method: 'DELETE' }).catch(() => {})
    setConfirm('')
    setError('')
    setPending(undefined)
  }
  return (
    <Section
      icon={Archive}
      title={t('SQLite backup', 'SQLite 备份')}
      description={
        demo
          ? t('Create an account to back up or restore your workspace.', '创建账户后可备份或恢复工作区。')
          : t(
              'Includes subscriptions, payments, history, categories, payment methods, budget and preferences. The file contains private data and is unencrypted. Store it securely.',
              '包含订阅、付款、历史记录、分类、付款方式、预算和偏好设置。文件包含私人数据且未加密，请妥善保管。',
            )
      }
    >
      {demo ? (
        <DemoPrompt />
      ) : pending ? (
        <Form
          className="pref-password"
          onSubmit={(event) => {
            event.preventDefault()
            if (confirm === 'RESTORE') void perform(() => restore(pending))
          }}
        >
          <div className="pref-tip" role="status">
            <strong style={{ overflowWrap: 'anywhere' }}>{pending.file.name}</strong>
            <span>
              {pending.counts.subscriptions} {t('subscriptions', '项订阅')} · {pending.counts.payments}{' '}
              {t('payments', '笔付款')} · {pending.counts.notifications} {t('notifications', '条通知')}
            </span>
          </div>
          <p>
            {t(
              'Restore replaces all workspace data and notification recipients, revokes your calendar link and keeps your current sign-in. Download your current backup first. This cannot be undone.',
              '恢复将替换工作区数据和通知收件人，撤销日历链接，并保留当前登录信息。请先下载当前备份。此操作无法撤销。',
            )}
          </p>
          <Label className="pref-field">
            {t('Type RESTORE to confirm.', '输入 RESTORE 以确认。')}
            <Input
              autoFocus
              autoComplete="off"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              disabled={busy}
            />
          </Label>
          <div className="pref-actions">
            <Button type="button" variant="outline" onClick={cancel} disabled={busy}>
              {t('Cancel', '取消')}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              loading={busy}
              disabled={busy || confirm !== 'RESTORE'}
            >
              {t('Restore backup', '恢复备份')}
            </Button>
          </div>
        </Form>
      ) : (
        <div className="pref-actions pref-backup-actions">
          <Button disabled={busy} onClick={() => perform(download)}>
            <Download size={15} />
            {t('Download backup', '下载备份')}
          </Button>
          <FileUpload
            disabled={busy}
            accept={['.db', '.sqlite', '.sqlite3']}
            multiple={false}
            onFileAccept={({ files }) => void perform(() => previewFile(files[0]))}
            onFileReject={() =>
              setError(
                t(
                  'Choose a valid SQLite backup from this version of dsub.',
                  '请选择此版本 dsub 生成的有效 SQLite 备份。',
                ),
              )
            }
          >
            <FileUploadHiddenInput aria-label={t('SQLite backup file', 'SQLite 备份文件')} />
            <FileUploadTrigger className="pref-actions">
              <Upload size={15} />
              {t('Preview restore', '预览恢复')}
            </FileUploadTrigger>
          </FileUpload>
        </div>
      )}
      <UploadStatus progress={progress} t={t} />
      <Fault error={error} />
    </Section>
  )
}
