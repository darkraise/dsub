import { useMemo, useState } from 'react'
import {
  Alert,
  Checkbox,
  FileUpload,
  FileUploadDropzone,
  FileUploadHiddenInput,
  FileUploadTrigger,
  Input,
  Label,
} from 'darkraise-ui'
import { Choice, Form } from '../ui'
import { useApp } from '../app'
import { currencies } from '../types'
import { FormActions, Panel, useLabels } from './shared'
import { detectCharges, parseStatement, serviceKey } from './statement'
import type { preview } from './transfer'

export function StatementDialog({
  back,
  review,
}: {
  back: () => void
  review: (items: ReturnType<typeof preview>['items']) => void
}) {
  const { t, settings, categories, methods, money, subscriptions } = useApp()
  const labels = useLabels()
  const [data, setData] = useState<ReturnType<typeof parseStatement>>(null)
  const [columns, setColumns] = useState({ date: 0, description: 1, amount: 2 })
  const [sign, setSign] = useState('both')
  const [dayFirst, setDayFirst] = useState(false)
  const [currency, setCurrency] = useState(settings.currency)
  const [method, setMethod] = useState(methods[0]?.id)
  const [category, setCategory] = useState(
    categories.find((c) => c.label === 'Other')?.id ?? categories[0]?.id,
  )
  const [error, setError] = useState(false)
  const [reading, setReading] = useState(false)
  const [chosen, setChosen] = useState<Record<number, string>>({})
  const [fileName, setFileName] = useState('')
  const invalidColumns = new Set(Object.values(columns)).size !== 3
  const { skipped, candidates } = useMemo(
    () => detectCharges(data && !invalidColumns ? data.rows : [], columns, labels.today, dayFirst, sign),
    [data, columns, labels.today, dayFirst, sign, invalidColumns],
  )
  const existing = new Set(subscriptions.map((s) => serviceKey(s.name)))
  const blocked = new Set<number>()
  const items: ReturnType<typeof preview>['items'] = []
  for (const index of Object.keys(chosen).map(Number)) {
    const name = chosen[index].trim()
    const key = serviceKey(name)
    if (!key || existing.has(key) || !candidates[index]) {
      blocked.add(index)
      continue
    }
    existing.add(key)
    items.push({
      ...candidates[index].plan,
      name,
      plan: '',
      categoryId: category,
      paymentMethodId: method,
      currency,
      status: 'active',
      renewalType: 'manual',
      website: '',
      notes: '',
    })
  }
  const message = t(
    'Choose a CSV with a header and up to 50,000 rows.',
    '请选择包含标题行且不超过 50,000 行的 CSV 文件。',
  )
  const headings = {
    date: t('Date', '日期'),
    description: t('Description', '描述'),
    amount: t('Amount', '金额'),
  }
  return (
    <Panel title={t('Bank statement', '银行对账单')} close={back} busy={reading}>
      <Form
        className="sub-editor"
        onSubmit={(e) => {
          e.preventDefault()
          if (items.length && !blocked.size && !reading) review(items)
        }}
      >
        <div className="sub-scroll sub-flow">
          <p className="muted">
            {t(
              'The CSV stays in your browser. Only selected plans will be saved after review.',
              'CSV 文件仅在浏览器内处理。核对后只保存所选方案。',
            )}
          </p>
          <FileUpload
            accept={['.csv']}
            multiple={false}
            maxFileSize={5 * 1024 * 1024}
            disabled={reading}
            onFileReject={() => {
              setError(true)
              setData(null)
              setFileName('')
              setChosen({})
            }}
            onFileAccept={async ({ files }) => {
              const file = files[0]
              setFileName(file.name)
              setChosen({})
              setData(null)
              setReading(true)
              setError(false)
              try {
                const parsed = parseStatement(await file.text())
                setData(parsed)
                if (parsed) setColumns(parsed.columns)
                else setError(true)
              } catch {
                setError(true)
              } finally {
                setReading(false)
              }
            }}
          >
            <FileUploadHiddenInput aria-label={t('Statement CSV', '对账单 CSV')} />
            <FileUploadDropzone className="sub-upload">
              <FileUploadTrigger>{fileName || t('Choose a file', '选择文件')}</FileUploadTrigger>CSV · 5 MB
            </FileUploadDropzone>
          </FileUpload>
          {error && (
            <Alert variant="destructive" className="sub-error">
              {message}
            </Alert>
          )}
          {data && (
            <>
              <div className="sub-grid">
                {(['date', 'description', 'amount'] as const).map((key) => (
                  <div key={key} className="sub-field">
                    {headings[key]}
                    <Choice
                      label={headings[key]}
                      value={columns[key]}
                      options={data.headers.map((h, i) => ({ value: i, label: h || String(i + 1) }))}
                      onChange={(v) => {
                        setColumns({ ...columns, [key]: Number(v) })
                        setChosen({})
                      }}
                    />
                  </div>
                ))}
                <div className="sub-field">
                  {t('Date format', '日期格式')}
                  <Choice
                    label={t('Date format', '日期格式')}
                    value={dayFirst ? 'd' : 'm'}
                    options={[
                      { label: 'YYYY-MM-DD / MM-DD-YYYY', value: 'm' },
                      { label: 'YYYY-MM-DD / DD-MM-YYYY', value: 'd' },
                    ]}
                    onChange={(v) => {
                      setDayFirst(v === 'd')
                      setChosen({})
                    }}
                  />
                </div>
                <div className="sub-field">
                  {t('Charges', '扣款')}
                  <Choice
                    label={t('Charges', '扣款')}
                    value={sign}
                    options={[
                      { label: '±', value: 'both' },
                      { label: '−', value: 'neg' },
                      { label: '+', value: 'pos' },
                    ]}
                    onChange={(v) => {
                      setSign(v)
                      setChosen({})
                    }}
                  />
                </div>
                <div className="sub-field">
                  {t('Currency', '货币')}
                  <Choice
                    label={t('Currency', '货币')}
                    value={currency}
                    options={currencies.map((v) => ({ label: v, value: v }))}
                    onChange={setCurrency}
                  />
                </div>
                <div className="sub-field">
                  {t('Category', '类别')}
                  <Choice
                    label={t('Category', '类别')}
                    value={category}
                    options={categories.map((c) => ({ label: c.label, value: c.id }))}
                    onChange={(v) => setCategory(Number(v))}
                  />
                </div>
                <div className="sub-field">
                  {t('Payment method', '付款方式')}
                  <Choice
                    label={t('Payment method', '付款方式')}
                    value={method}
                    options={methods.map((c) => ({ label: c.label, value: c.id }))}
                    onChange={(v) => setMethod(Number(v))}
                  />
                </div>
              </div>
              {invalidColumns ? (
                <Alert variant="destructive" className="sub-error">
                  {t('Choose three different columns.', '请选择三个不同的列。')}
                </Alert>
              ) : (
                <>
                  <h3>
                    {t('Recurring charges', '周期性扣款')} ({candidates.length})
                  </h3>
                  <p className="muted">
                    {t(
                      'Look for repeated amounts at regular intervals. Check each service name before saving.',
                      '查找定期重复的相同扣款金额。请在保存前检查每个服务名称。',
                    )}{' '}
                    {t('Skipped rows', '已跳过的行')} · {skipped}
                  </p>
                  {candidates.length > 1000 && (
                    <Alert className="sub-error">
                      {t('Import up to 1,000 subscriptions at once', '一次最多导入 1,000 个订阅')}
                    </Alert>
                  )}
                  {candidates.slice(0, 1000).map(({ plan: p, count, last }, i) => (
                    <div className="sub-flow" key={i}>
                      <Label className="row">
                        <Checkbox
                          checked={i in chosen}
                          aria-label={p.name}
                          onCheckedChange={(on) => {
                            const next = { ...chosen }
                            if (on) next[i] = p.name
                            else delete next[i]
                            setChosen(next)
                          }}
                        />
                        <span style={{ overflowWrap: 'anywhere' }}>
                          {p.name}
                          <br />
                          <small className="muted">
                            {money(p.amount, currency)} ·{' '}
                            {p.intervalUnit
                              ? p.intervalCount +
                                ' ' +
                                (p.intervalUnit === 'month' ? labels.months : labels.days)
                              : labels[p.billingCycle]}{' '}
                            · ×{count} · {p.startDate} – {last}
                          </small>
                        </span>
                      </Label>
                      {i in chosen && (
                        <Input
                          className="field"
                          aria-label={t('Service name', '服务名称')}
                          value={chosen[i]}
                          required
                          maxLength={120}
                          onChange={(e) => setChosen({ ...chosen, [i]: e.target.value })}
                        />
                      )}
                      {blocked.has(i) && (
                        <small className="sub-error">
                          {t('Enter a unique service name.', '请输入不重复的服务名称。')}
                        </small>
                      )}
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
        <FormActions
          disabled={!items.length || !!blocked.size || reading}
          busy={reading}
          error=""
          close={back}
          title={t('Review', '核对') + ' (' + items.length + ')'}
        />
      </Form>
    </Panel>
  )
}
