import { Progress } from 'darkraise-ui'
import { ApiError, request } from './workspace'

export type UploadProgress = { received: number; size: number; chunkSize: number }
type Translate = (en: string, zh: string) => string

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Sends a file in chunks no larger than the owner's upload chunk size, so each request fits
// the reverse proxy's body limit. Failed chunks are retried; the server says where to resume.
export async function upload(
  data: Blob,
  kind: 'restore' | 'import',
  onProgress?: (progress: UploadProgress) => void,
) {
  const { id, chunkSize } = await request<{ id: string; chunkSize: number }>('/uploads', 'POST', {
    kind,
    size: data.size,
  })
  let received = 0
  let failures = 0
  onProgress?.({ received, size: data.size, chunkSize })
  while (received < data.size) {
    let response: Response
    try {
      // One chunk in memory at a time; a buffer body is also visible to request inspection.
      const body = await data.slice(received, received + chunkSize).arrayBuffer()
      response = await fetch(`/api/uploads/${id}?offset=${received}`, {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/octet-stream' },
        body,
      })
    } catch (error) {
      if (++failures > 3) throw error
      await wait(failures * 1000)
      continue
    }
    const json = await response.json().catch(() => null)
    if (response.ok || (response.status === 409 && json?.code === 'UPLOAD_OFFSET')) {
      received = json.received
      failures = 0
      onProgress?.({ received, size: data.size, chunkSize })
    } else if (response.status >= 500 && ++failures <= 3) {
      await wait(failures * 1000)
    } else {
      // A proxy that refuses the chunk answers without dsub's JSON.
      const code = json?.code || (response.status === 413 ? 'CHUNK_TOO_LARGE' : undefined)
      throw new ApiError(json?.error || 'Cannot reach the dsub server.', response.status, code)
    }
  }
  return id
}

export function uploadError(error: unknown, t: Translate) {
  const code = error instanceof ApiError ? error.code : undefined
  if (code === 'CHUNK_TOO_LARGE')
    return t(
      'The server refused part of the file. Lower the upload chunk size under Settings → Data.',
      '服务器拒绝了部分文件。请在“设置 → 数据”中减小上传分块大小。',
    )
  if (code === 'UPLOAD_EXPIRED')
    return t('The upload expired. Choose the file again.', '上传已过期，请重新选择文件。')
  if (code === 'UPLOAD_TOO_LARGE') return t('The file is too large.', '文件过大。')
  return null
}

const mebibytes = (bytes: number) => (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0)

// Shown only when a file needs more than one request.
export function UploadStatus({ progress, t }: { progress?: UploadProgress; t: Translate }) {
  if (!progress || progress.size <= progress.chunkSize) return null
  const label =
    t('Uploading', '正在上传') + ` ${mebibytes(progress.received)} / ${mebibytes(progress.size)} MiB`
  return (
    <div className="upload-status" role="status">
      <Progress value={progress.received} max={progress.size} aria-label={t('Upload progress', '上传进度')} />
      <span className="muted">{label}</span>
    </div>
  )
}
