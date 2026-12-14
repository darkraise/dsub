import { useState } from 'react'
import { StatementDialog } from './StatementDialog'
import {
  Alert,
  Button,
  Checkbox,
  FileUpload,
  FileUploadDropzone,
  FileUploadTrigger,
  FileUploadHiddenInput,
  Label,
} from 'darkraise-ui'
import { Action, Choice, Form } from '../ui'
import { Download, FileDown, FileJson, FileSpreadsheet, Upload } from 'lucide-react'
import { useApp } from '../app'
import { FormActions, Panel, useLabels, useSave } from './shared'
import { nextDate, generatedPayments } from './dates'
import { download, exportRows, preview, mapOptions, missingOptions } from './transfer'
import { upload, UploadStatus, type UploadProgress } from '../upload'

function ImportDialog({ close }: { close: () => void }) {
  const { t, categories, methods, subscriptions, money, settings } = useApp()
  const { save, busy, error, resetError } = useSave()
  const [choices, setChoices] = useState<Record<string, string>>({})
  const { today } = useLabels()
  const [statement, setStatement] = useState(false)
  const [fileName, setFileName] = useState('')
  const [{ items, errors }, setPreview] = useState<ReturnType<typeof preview>>({ items: [], errors: [] })
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState<UploadProgress>()
  const [skip, setSkip] = useState(true)
  const existing = new Set(
    subscriptions.map((s) => s.name.trim().toLowerCase() + '\n' + s.plan.trim().toLowerCase()),
  )
  const selected = items.filter((s) => {
    const key = s.name.toLowerCase() + '\n' + s.plan.toLowerCase()
    if (existing.has(key)) return false
    existing.add(key)
    return true
  })
  const importing = skip ? selected : items
  const duplicates = items.length - selected.length
  const missing = missingOptions(importing)
  const pending = missing.filter((m) => !choices[m.key])
  const generated = importing.reduce((sum, s) => sum + generatedPayments(s, today), 0)
  const blocked = errors.length
    ? t(
        'The entire batch is paused. Fix each listed row and choose the file again.',
        '整批导入已暂停。请修复列出的每一行，然后重新选择文件。',
      )
    : pending.length
      ? t(
          'Choose a match or create each missing option before importing.',
          '请为每个缺失的选项选择匹配项或新建，然后再导入。',
        )
      : generated > 50000
        ? t(
            'Split this file into batches of up to 50,000 generated payments.',
            '请分批导入，每批最多生成 50,000 条付款记录。',
          )
        : ''

  async function read(file?: File) {
    if (!file) return
    setFileName(file.name)
    resetError()
    setChoices({})
    setReading(true)
    try {
      setPreview(preview(await file.text(), /\.csv$/i.test(file.name), categories, methods, t, today))
      setSkip(true)
    } catch (e) {
      setPreview({ items: [], errors: [e instanceof Error ? e.message : String(e)] })
    } finally {
      setReading(false)
    }
  }

  function template() {
    download(
      exportRows(
        [
          {
            name: 'Example',
            plan: 'Basic',
            amount: 12.99,
            currency: settings.currency,
            categoryId: categories[0]?.id,
            paymentMethodId: methods[0]?.id,
            billingCycle: 'monthly',
            startDate: today,
            nextBillingDate: nextDate(today, 'monthly', today),
            status: 'active',
            renewalType: 'manual',
            website: '',
            notes: '',
          },
        ],
        categories,
        methods,
      ),
      'dsub-template',
      'csv',
    )
  }

  if (statement)
    return (
      <StatementDialog
        back={() => setStatement(false)}
        review={(items) => {
          setPreview({ items, errors: [] })
          setFileName(t('Recurring charges', '周期性扣款'))
          setChoices({})
          resetError()
          setSkip(true)
          setStatement(false)
        }}
      />
    )
  return (
    <Panel title={t('Import subscriptions', '导入订阅')} busy={busy} close={close}>
      <Form
        className="sub-editor"
        onSubmit={(e) => {
          e.preventDefault()
          if (!importing.length || blocked || reading) return
          const body = JSON.stringify({ subscriptions: mapOptions(importing, choices) })
          void save(
            '/import',
            'POST',
            // Sent as a chunked upload so a large batch fits the proxy's body limit.
            () =>
              upload(new Blob([body], { type: 'application/json' }), 'import', setProgress)
                .then((id) => ({ upload: id }))
                .finally(() => setProgress(undefined)),
            t(
              importing.length === 1
                ? 'Imported 1 subscription'
                : `Imported ${importing.length} subscriptions`,
              `已导入 ${importing.length} 个订阅`,
            ),
            close,
          )
        }}
      >
        <div className="sub-scroll sub-flow">
          <Action type="button" className="sub-link" disabled={reading} onClick={() => setStatement(true)}>
            <FileSpreadsheet size={16} />
            {t('Find recurring charges in a bank CSV', '从银行 CSV 中查找周期性扣款')}
          </Action>
          <FileUpload
            accept={['.csv', '.json']}
            multiple={false}
            disabled={busy || reading}
            maxFileSize={5 * 1024 * 1024}
            onFileAccept={({ files }) => void read(files[0])}
            onFileReject={({ files }) => {
              setFileName(files[0].file.name)
              resetError()
              setChoices({})
              setPreview({
                items: [],
                errors: [
                  files[0].reason === 'TOO_LARGE'
                    ? t('File exceeds 5 MB', '文件超过 5 MB')
                    : t('Choose a CSV or JSON file', '请选择 CSV 或 JSON 文件'),
                ],
              })
            }}
          >
            <FileUploadHiddenInput aria-label={t('Subscriptions file', '订阅文件')} />
            <FileUploadDropzone className="sub-upload">
              <Upload size={23} />
              <FileUploadTrigger>{fileName || t('Choose a file', '选择文件')}</FileUploadTrigger>
              <span className="muted">
                CSV / JSON · 5 MB · {t('Up to 1,000 subscriptions', '最多 1,000 个订阅')}
              </span>
            </FileUploadDropzone>
          </FileUpload>
          <Action type="button" className="sub-link" onClick={template}>
            <FileDown size={16} />
            {t('Download CSV template', '下载 CSV 模板')}
          </Action>

          {errors.length > 0 && (
            <Alert variant="destructive" className="sub-error">
              {errors.map((msg) => (
                <div key={msg}>{msg}</div>
              ))}
            </Alert>
          )}

          {items.length > 0 && (
            <>
              {duplicates > 0 && (
                <Label className="row">
                  <Checkbox checked={skip} onCheckedChange={(value) => setSkip(value === true)} />
                  {t(
                    `Skip duplicates by service and plan (${duplicates})`,
                    `跳过 ${duplicates} 个相同服务和方案的订阅`,
                  )}
                </Label>
              )}
              {missing.length > 0 && (
                <section className="sub-mapping">
                  <div className="sub-inline-head sub-wrap">
                    <h3>
                      {t('Missing options', '缺失的选项')} ({missing.length})
                    </h3>
                    <Action
                      type="button"
                      className="sub-link"
                      disabled={!pending.some((m) => m.label.length <= 80)}
                      onClick={() =>
                        setChoices({
                          ...choices,
                          ...Object.fromEntries(
                            pending.filter((m) => m.label.length <= 80).map((m) => [m.key, 'create']),
                          ),
                        })
                      }
                    >
                      {t('Create all unmatched options', '创建所有未匹配的选项')}
                    </Action>
                  </div>
                  {missing.map(({ key, kind, label }) => (
                    <div className="sub-match" key={key}>
                      <span>
                        <small className="muted">
                          {kind === 'category' ? t('Category', '类别') : t('Payment method', '付款方式')}
                        </small>
                        <br />
                        {label}
                      </span>
                      <Choice
                        label={
                          (kind === 'category' ? t('Category', '类别') : t('Payment method', '付款方式')) +
                          ' · ' +
                          label
                        }
                        value={choices[key] || ''}
                        onChange={(value) => {
                          resetError()
                          setChoices({ ...choices, [key]: value })
                        }}
                        options={[
                          { value: '', label: t('Choose a match', '选择匹配项') },
                          ...(label.length <= 80
                            ? [{ value: 'create', label: t('Create on import', '导入时创建') }]
                            : []),
                          ...(kind === 'category' ? categories : methods).map((o) => ({
                            value: o.id,
                            label: o.label,
                          })),
                        ]}
                      />
                    </div>
                  ))}
                </section>
              )}
              <div className="sub-preview">
                {importing.map((s, i) => (
                  <div key={i}>
                    <span>
                      {s.name} {s.plan}
                    </span>
                    <span>{s.nextBillingDate}</span>
                    <strong>{money(s.amount, s.currency)}</strong>
                  </div>
                ))}
              </div>
              <p className="muted">
                {t(
                  'Generated payments are assumed until you confirm them.',
                  '自动生成的付款记录需要您确认。',
                )}
              </p>
            </>
          )}
        </div>
        <UploadStatus progress={progress} t={t} />
        <FormActions
          disabled={!!blocked || !importing.length || reading}
          close={close}
          busy={busy}
          error={blocked || error}
          title={t('Import', '导入') + (importing.length && !blocked ? ' (' + importing.length + ')' : '')}
        />
      </Form>
    </Panel>
  )
}

export function DataActions() {
  const { t, subscriptions, categories, methods } = useApp()
  const [mode, setMode] = useState<'import' | 'export' | null>(null)
  const { today } = useLabels()
  const close = () => setMode(null)
  function take(format: 'csv' | 'json') {
    download(exportRows(subscriptions, categories, methods), 'dsub-' + today, format)
    close()
  }
  return (
    <>
      <Button className="btn" variant="outline" onClick={() => setMode('import')}>
        <Upload size={16} />
        {t('Import', '导入')}
      </Button>
      <Button
        className="btn"
        variant="outline"
        disabled={!subscriptions.length}
        onClick={() => setMode('export')}
      >
        <Download size={16} />
        {t('Export', '导出')}
      </Button>
      {mode === 'import' && <ImportDialog close={close} />}
      {mode === 'export' && (
        <Panel small title={t('Export subscriptions', '导出订阅')} close={close}>
          <p className="muted">
            {t(
              'Download all subscriptions. Payment records can be exported separately from Payments.',
              '下载全部订阅。可在付款页面单独导出付款记录。',
            )}
          </p>
          <div className="row">
            <Button className="btn" variant="outline" onClick={() => take('csv')}>
              <FileSpreadsheet size={16} />
              CSV
            </Button>
            <Button className="btn" variant="outline" onClick={() => take('json')}>
              <FileJson size={16} />
              JSON
            </Button>
          </div>
        </Panel>
      )}
    </>
  )
}
