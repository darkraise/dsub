export class ClientError extends Error {
  constructor(message, status = 400, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function check(condition, message, status, code) {
  if (!condition) throw new ClientError(message, status, code)
}

export function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = callback()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function text(value, max, required = true) {
  if (!required && value == null) return ''
  check(
    typeof value === 'string' && (!required || value.trim()) && value.trim().length <= max,
    `Enter ${required ? 'a value of ' : ''}up to ${max} characters.`,
  )
  return value.trim()
}

export function date(value) {
  check(
    typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().startsWith(value),
    'Enter a valid date in YYYY-MM-DD format.',
  )
  return value
}

export function choice(value, values) {
  check(values.includes(value), `Choose one of ${values.join(', ')}.`)
  return value
}

export function identifier(value) {
  check(Number.isSafeInteger(value) && value > 0, 'Invalid record ID.')
  return value
}

export function clock(timeZone, instant = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return { today: `${year}-${month}-${day}`, time: `${hour}:${minute}` }
}
