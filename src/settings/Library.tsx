import { Form, Hint } from '../ui'
import { useState, type FormEvent } from 'react'
import { Button, Input } from 'darkraise-ui'
import { Check, CreditCard, Pencil, Plus, Tags, Trash2, X } from 'lucide-react'
import { useApp } from '../app'
import type { Option } from '../types'
import { Fault, Section } from './ui'
import { useTask } from './useTask'

function OptionList({ kind }: { kind: 'categories' | 'methods' }) {
  const app = useApp()
  const { t, subscriptions } = app
  const { busy, error, setError, run } = useTask()
  const items = app[kind]
  const category = kind === 'categories'
  const title = category ? t('Categories', '分类') : t('Payment methods', '支付方式')
  const fieldName = category ? t('Category name', '分类名称') : t('Payment method name', '支付方式名称')
  const [editing, setEditing] = useState<Option | null>(null)
  const [deleting, setDeleting] = useState<Option | null>(null)
  const [label, setLabel] = useState('')

  function edit(item: Option | null) {
    setEditing(item)
    setDeleting(null)
    setLabel(item?.label ?? '')
    setError('')
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = label.trim()
    if (!name) return
    if (items.some((item) => item.id !== editing?.id && item.label.toLowerCase() === name.toLowerCase())) {
      return setError(t('This name already exists.', '该名称已存在。'))
    }
    const saved = editing
      ? await run('/' + kind + '/' + editing.id, 'PUT', { label: name }, t('Name updated', '名称已更新'))
      : await run('/' + kind, 'POST', { label: name }, t('Added successfully', '已添加'))
    if (saved) edit(null)
  }

  const editor = (
    <Form className="pref-item" onSubmit={save}>
      <Input
        required
        autoFocus={!!editing}
        autoComplete="off"
        placeholder={fieldName}
        aria-label={fieldName}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        disabled={busy}
        maxLength={80}
        onKeyDown={(e) => {
          if (e.key === 'Escape') edit(null)
        }}
      />
      <Button type="submit" disabled={busy || !label.trim()}>
        {editing ? (
          <>
            <Check size={15} />
            {t('Save', '保存')}
          </>
        ) : (
          <>
            <Plus size={15} />
            {t('Add', '添加')}
          </>
        )}
      </Button>
      {editing && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={t('Cancel', '取消')}
          disabled={busy}
          onClick={() => edit(null)}
        >
          <X size={16} />
        </Button>
      )}
    </Form>
  )

  return (
    <Section icon={category ? Tags : CreditCard} title={title}>
      {!editing && !deleting && editor}
      {!editing && !deleting && <Fault error={error} />}
      <div className="pref-list">
        {items.map((item) => {
          const count = subscriptions.filter(
            (sub) => (category ? sub.categoryId : sub.paymentMethodId) === item.id,
          ).length
          const used = t('Reassign subscriptions before deleting.', '删除前请先更新使用此选项的订阅。')
          return (
            <div key={item.id}>
              {editing?.id === item.id ? (
                editor
              ) : deleting?.id === item.id ? (
                <div className="pref-item">
                  <strong>{t('Delete “' + item.label + '”?', '删除“' + item.label + '”？')}</strong>
                  <Button variant="outline" disabled={busy} onClick={() => edit(null)}>
                    {t('Cancel', '取消')}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={busy}
                    onClick={async () => {
                      if (await run('/' + kind + '/' + item.id, 'DELETE', undefined, t('Deleted', '已删除')))
                        edit(null)
                    }}
                  >
                    {t('Delete', '删除')}
                  </Button>
                </div>
              ) : (
                <div className="pref-item">
                  <span>
                    {item.label} <small className="muted">{count}</small>
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('Edit ', '编辑 ') + item.label}
                    disabled={busy}
                    onClick={() => edit(item)}
                  >
                    <Pencil size={15} />
                  </Button>
                  <Hint text={count ? used : undefined}>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t('Delete ', '删除 ') + item.label}
                      disabled={busy || count > 0}
                      onClick={() => {
                        edit(null)
                        setDeleting(item)
                      }}
                    >
                      <Trash2 size={15} />
                    </Button>
                  </Hint>
                </div>
              )}
              {(editing?.id === item.id || deleting?.id === item.id) && <Fault error={error} />}
            </div>
          )
        })}
      </div>
    </Section>
  )
}

export function Library() {
  return (
    <div className="pref-grid">
      <OptionList kind="categories" />
      <OptionList kind="methods" />
    </div>
  )
}
