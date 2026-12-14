import { useState, type FormEvent } from 'react'
import { ArrowLeftRight, Coins, Pencil, RefreshCw } from 'lucide-react'
import { Button, Input, Label } from 'darkraise-ui'
import { Choice, Form } from '../ui'
import { useApp } from '../app'
import { currencies } from '../types'
import { Fault, Section, timestamp, Toggle } from './ui'
import { useTask } from './useTask'
import { RateProvider } from './Connections'

export function Currency() {
  const { t, settings, demo, member } = useApp()
  const { language, currency, rates, ratesUpdatedAt } = settings
  const [editing, setEditing] = useState(false)
  const { busy, error, run, setError } = useTask()
  const names = new Intl.DisplayNames([language], { type: 'currency' })
  const number = new Intl.NumberFormat(language, { maximumSignificantDigits: 6 })
  const editable = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 17 })

  function update(patch: object) {
    return run('/settings', 'PUT', patch, t('Currency settings updated', '货币设置已更新'))
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const next: Record<string, number> = { USD: 1 }
    for (const code of currencies) {
      if (code === 'USD') continue
      const raw = String(fields.get(code)).trim().replace(',', '.')
      const value = Number(raw)
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || value < 1e-9 || value > 1e9) {
        setError(
          t(
            `Enter a rate between 0.000000001 and 1,000,000,000 for ${code}.`,
            `请输入 0.000000001 到 1,000,000,000 之间的 ${code} 汇率。`,
          ),
        )
        e.currentTarget.querySelector<HTMLInputElement>(`[name="${code}"]`)?.focus()
        return
      }
      next[code] = value
    }
    if (await update({ rates: next })) setEditing(false)
  }

  return (
    <div className="stack">
      <Section
        icon={Coins}
        title={t('Display currency', '显示货币')}
        description={t('Used to calculate spending across all subscriptions.', '用于计算所有订阅的总支出。')}
        action={
          <Choice
            className="pref-currency"
            label={t('Display currency', '显示货币')}
            disabled={busy}
            value={currency}
            onChange={(currency) => update({ currency })}
            options={currencies.map((value) => ({ value, label: value + ' · ' + names.of(value) }))}
          />
        }
      >
        <Toggle
          label={t('Show original amounts', '显示原始金额')}
          value={settings.showOriginal}
          disabled={busy}
          onChange={(showOriginal) => update({ showOriginal })}
        />
      </Section>
      <Section
        icon={ArrowLeftRight}
        title={t('Exchange rates', '汇率')}
        description={
          ratesUpdatedAt
            ? t('Last updated ', '最后更新于 ') + timestamp(ratesUpdatedAt, language)
            : t('Using estimated rates', '当前使用估算汇率')
        }
        action={
          !editing && (
            <div className="pref-actions">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setError('')
                  setEditing(true)
                }}
              >
                <Pencil size={15} />
                {t('Edit', '编辑')}
              </Button>
              <Button
                variant="outline"
                disabled={demo}
                loading={busy}
                onClick={() => run('/rates', 'POST', {}, t('Exchange rates refreshed', '汇率已刷新'))}
              >
                <RefreshCw size={15} />
                {t('Refresh', '刷新')}
              </Button>
            </div>
          )
        }
      >
        <Toggle
          label={t('Refresh daily', '每日自动刷新')}
          value={settings.autoRates}
          description={
            demo
              ? t('Live rates are available after creating an account.', '创建账户后即可在线更新汇率。')
              : t('Daily updates replace manual rates.', '每日更新将覆盖手动输入的汇率。')
          }
          disabled={busy || demo}
          onChange={(autoRates) => update({ autoRates })}
        />
        <p className="muted">
          {t('Default online rates by ', '默认在线汇率来源 ')}
          <a
            href="https://www.exchangerate-api.com/"
            style={{ color: 'var(--dsub-accent)' }}
            target="_blank"
            rel="noreferrer"
          >
            ExchangeRate-API
          </a>
        </p>
        <Form onSubmit={save}>
          <p className="muted">
            {editing
              ? t('Enter units per 1 USD.', '输入每 1 美元对应的货币单位。')
              : t('Equivalent of 1 ', '等值于 1 ') + currency}
          </p>
          <div className="pref-rates">
            {currencies.map((code) => (
              <Label key={code}>
                <strong>{code}</strong>
                {editing ? (
                  <Input
                    type="text"
                    inputMode="decimal"
                    required
                    defaultValue={editable.format(rates[code])}
                    disabled={busy || code === 'USD'}
                    name={code}
                  />
                ) : (
                  <span>{number.format(rates[code] / rates[currency])}</span>
                )}
              </Label>
            ))}
          </div>
          <Fault error={error} />
          {editing && (
            <div className="pref-actions">
              <Button type="submit" loading={busy}>
                {t('Save rates', '保存汇率')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setEditing(false)
                  setError('')
                }}
              >
                {t('Cancel', '取消')}
              </Button>
            </div>
          )}
        </Form>
      </Section>
      {!demo && !member && <RateProvider />}
    </div>
  )
}
