import { useState, type ComponentProps, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { translateVi } from './vi'
import {
  Button,
  Combobox,
  ComboboxContent,
  ComboboxControl,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemText,
  ComboboxList,
  ComboboxTrigger,
  FieldError,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  DatePicker,
  DatePickerControl,
  DatePickerInput,
  DatePickerTrigger,
  DatePickerContent,
  DatePickerCalendar,
} from 'darkraise-ui'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { format, parseISO, isValid } from 'date-fns'
import { useApp } from './app'

// A ghost button whose dimensions come from its row, tile or toolbar.
export function Action({ className = '', title, ...props }: ComponentProps<typeof Button>) {
  const button = (
    <Button variant="ghost" aria-label={title} className={'dsub-action ' + className} {...props} />
  )
  return title ? <Hint text={title}>{button}</Hint> : button
}

export function Hint({ text, children }: { text?: string; children: ReactElement }) {
  if (!text) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="dsub-hint" collisionPadding={10}>
        {text}
      </TooltipContent>
    </Tooltip>
  )
}

// Keep constraint validation and show the first error alongside its control,
// including inside the scrollable body of an editor.
export function Form({ children, ...props }: ComponentProps<'form'>) {
  const [issue, setIssue] = useState<{ message: string; container: Element }>()
  return (
    <form
      {...props}
      onInputCapture={() => setIssue(undefined)}
      onInvalid={(event) => {
        event.preventDefault()
        const field = event.target as HTMLInputElement
        if (field !== event.currentTarget.querySelector('input:invalid,textarea:invalid,select:invalid'))
          return
        field.focus()
        const zh = document.documentElement.lang.startsWith('zh')
        const message = field.validity.valueMissing
          ? zh
            ? '请填写此字段。'
            : 'This field is required.'
          : field.validity.tooShort
            ? zh
              ? '请至少输入 ' + field.minLength + ' 个字符。'
              : 'Enter at least ' + field.minLength + ' characters.'
            : field.type === 'email'
              ? zh
                ? '请输入有效的电子邮件地址。'
                : 'Enter a valid email address.'
              : field.type === 'url'
                ? zh
                  ? '请输入有效的网址。'
                  : 'Enter a valid HTTP or HTTPS address.'
                : field.validationMessage
        if (!field.closest('.dsub-date')) {
          const container =
            field.closest('.sub-field, .pref-field, .dr-password-input, label, .pref-item') ??
            event.currentTarget
          setIssue({
            container,
            message: document.documentElement.lang === 'vi' ? translateVi(message) : message,
          })
        }
      }}
    >
      {children}
      {issue &&
        createPortal(
          <FieldError role="alert" className="dsub-validation">
            {issue.message}
          </FieldError>,
          issue.container,
        )}
    </form>
  )
}

type FieldProps = {
  label: string
  name?: string
  required?: boolean
  disabled?: boolean
  className?: string
}

type ChoiceProps = FieldProps & {
  options: readonly { value: string | number; label: string; disabled?: boolean }[]
  value?: string | number
  defaultValue?: string | number
  placeholder?: string
  onChange?: (value: string) => void
}
export function Choice({
  label,
  options,
  value,
  defaultValue,
  onChange,
  placeholder,
  className = '',
  ...props
}: ChoiceProps) {
  const [local, setLocal] = useState(String(defaultValue ?? ''))
  const selected = String(value ?? local)
  const current = options.find((o) => String(o.value) === selected)
  return (
    <Select
      {...props}
      value={selected}
      onValueChange={(next) => {
        if (value === undefined) setLocal(next)
        onChange?.(next)
      }}
    >
      <SelectTrigger className={'dsub-choice ' + className} aria-label={label} data-value={selected}>
        <SelectValue placeholder={current?.label ?? placeholder}>{current?.label}</SelectValue>
      </SelectTrigger>
      <SelectContent className="dsub-options" position="popper" sideOffset={5} collisionPadding={10}>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={String(option.value)}
            disabled={option.disabled}
            textValue={option.label}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

type SearchChoiceProps = {
  label: string
  options: readonly { value: string; label: string }[]
  value: string
  placeholder?: string
  empty: string
  onChange: (value: string) => void
  className?: string
}
// A Choice whose list narrows as you type. The text shows the chosen option
// until it is edited, and returns to it when the list closes without a pick.
export function SearchChoice({
  label,
  options,
  value,
  placeholder,
  empty,
  onChange,
  className = '',
}: SearchChoiceProps) {
  const chosen = options.find((o) => o.value === value)?.label ?? ''
  const [query, setQuery] = useState(chosen)
  const [synced, setSynced] = useState(chosen)
  const [open, setOpen] = useState(false)
  if (synced !== chosen) {
    setSynced(chosen)
    setQuery(chosen)
  }
  const needle = query.trim().toLowerCase()
  const items = (
    needle && needle !== chosen.toLowerCase()
      ? options.filter((o) => o.label.toLowerCase().includes(needle))
      : options
  ).map((o) => ({ value: o.value, label: o.label }))
  return (
    <Combobox
      className={'dsub-search-choice ' + className}
      items={items}
      value={value || null}
      inputValue={query}
      open={open}
      onInputValueChange={({ value: next }) => setQuery(next)}
      onValueChange={({ value: [next] }) => next && onChange(next)}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery(chosen)
      }}
    >
      <ComboboxControl>
        <ComboboxInput
          aria-label={label}
          aria-labelledby={undefined}
          placeholder={placeholder}
          onKeyDown={(e) => {
            // A closed list must not let Enter submit the surrounding form.
            if (e.key === 'Enter' && !open) e.preventDefault()
          }}
        />
        <ComboboxTrigger aria-label={label}>
          <ChevronDown size={16} />
        </ComboboxTrigger>
      </ComboboxControl>
      <ComboboxContent className="dsub-options">
        <ComboboxList aria-label={label} aria-labelledby={undefined}>
          {items.map((item) => (
            <ComboboxItem key={item.value} item={item}>
              <ComboboxItemText>{item.label}</ComboboxItemText>
            </ComboboxItem>
          ))}
        </ComboboxList>
        <ComboboxEmpty>{empty}</ComboboxEmpty>
      </ComboboxContent>
    </Combobox>
  )
}

const iso = (day: Date) => format(day, 'yyyy-MM-dd')
function parseDay(value: string) {
  const result = parseISO(value)
  return isValid(result) && iso(result) === value ? result : null
}
type DateFieldProps = FieldProps & {
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
}
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  name,
  className = '',
}: DateFieldProps) {
  const { t, settings } = useApp()
  const [error, setError] = useState('')
  const [revision, reset] = useState(0)
  const selected = parseDay(value)
  const lower = min ? (parseDay(min) ?? undefined) : undefined
  const upper = max ? (parseDay(max) ?? undefined) : undefined
  return (
    <DatePicker
      className={'dsub-date ' + className}
      value={selected}
      format={iso}
      parse={parseDay}
      min={lower}
      max={upper}
      disabled={disabled}
      onValueChange={({ value: next }) => {
        if (error) reset((key) => key + 1)
        setError('')
        const result = next ? iso(next) : ''
        if (value !== result) onChange(result)
      }}
    >
      <DatePickerControl>
        <DatePickerInput
          key={value + ':' + revision}
          aria-label={label}
          name={name}
          required={required}
          placeholder="YYYY-MM-DD"
          autoComplete="off"
          aria-invalid={!!error}
          onInvalid={(e) => {
            e.preventDefault()
            setError(t('Enter a valid date (YYYY-MM-DD).', '请输入有效日期（YYYY-MM-DD）。'))
          }}
          onChange={(e) => {
            const text = e.currentTarget.value
            const invalid = text && (!parseDay(text) || (min && text < min) || (max && text > max))
            e.currentTarget.setCustomValidity(
              invalid ? t('Enter a valid date within the allowed range.', '请输入范围内的有效日期。') : '',
            )
          }}
          onBlur={(e) => {
            if (!e.currentTarget.validity.valid) {
              e.preventDefault()
              setError(t('Enter a valid date (YYYY-MM-DD).', '请输入有效日期（YYYY-MM-DD）。'))
            } else setError('')
          }}
        />
        <DatePickerTrigger aria-label={t('Choose date for ', '选择日期 · ') + label}>
          <CalendarDays size={17} />
        </DatePickerTrigger>
      </DatePickerControl>
      {error && (
        <FieldError role="alert" className="date-error">
          {error}
        </FieldError>
      )}
      <DatePickerContent className="dsub-calendar" collisionPadding={8} aria-label={label}>
        <DatePickerCalendar locale={settings.language} defaultMonth={selected ?? lower} />
      </DatePickerContent>
    </DatePicker>
  )
}
