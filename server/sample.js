import { addDays, addMonths, formatISO, parseISO } from 'date-fns'

// Generate a rolling example ledger. No sample records enter the owner's file.
export function sample(today) {
  const labels = (names) => names.map((label, i) => ({ id: i + 1, label }))
  const categories = labels(['Entertainment', 'Productivity', 'Design', 'Cloud storage', 'Other'])
  const methods = labels(['Visa •• 4242', 'Apple Pay', 'PayPal', 'Mastercard •• 8096'])
  const date = (d) => formatISO(d, { representation: 'date' })
  const subscriptions = [],
    payments = []
  const rows = [
    // name, plan, cost, category, method, days until renewal, months between payments, history
    ['Netflix', 'Premium', 22.99, 1, 1, 1, 1, 16],
    ['Spotify', 'Individual', 11.99, 1, 3, 2, 1, 16],
    ['Figma', 'Professional', 16, 3, 1, 3, 1, 13],
    ['Dropbox', 'Plus', 11.99, 4, 4, 5, 1, 10],
    ['Notion', 'Plus', 12, 2, 2, 7, 1, 15],
    ['YouTube', 'Premium', 13.99, 1, 3, 9, 1, 9],
    ['GitHub', 'Pro', 4, 2, 1, 12, 1, 20],
    ['Linear', 'Business', 16, 2, 4, 15, 1, 8],
    ['iCloud', '2 TB', 9.99, 4, 2, 19, 1, 20],
    ['Discord', 'Nitro', 9.99, 5, 3, 23, 1, 6],
    ['NordVPN', 'Basic', 59.88, 5, 1, 154, 12, 2],
    ['Todoist', 'Pro', 48, 2, 3, 245, 12, 2],
    ['Framer', 'Basic', 30, 3, 4, 46, 3, 4],
    ['Duolingo', 'Super', 83.99, 5, 2, 360, 12, 2],
    ['Apple Music', 'Individual', 10.99, 1, 2, 10, 1, 0],
  ]
  for (const [name, plan, amount, categoryId, paymentMethodId, days, months, count] of rows) {
    const next = addDays(parseISO(today), days)
    const id = subscriptions.length + 1
    const billingCycle = { 1: 'monthly', 3: 'quarterly', 12: 'yearly' }[months]
    subscriptions.push({
      id,
      name,
      plan,
      amount,
      categoryId,
      paymentMethodId,
      billingCycle,
      startDate: count ? date(addMonths(next, -months * count)) : today,
      nextBillingDate: date(next),
      currency: 'USD',
      status: count ? 'active' : 'trial',
      renewalType: id % 4 ? 'auto' : 'manual',
      notes: '',
      website: '',
    })
    for (let k = count; k > 0; k--) {
      const periodStart = date(addMonths(next, -months * k))
      payments.push({
        id: payments.length + 1,
        subscriptionId: id,
        amount,
        currency: 'USD',
        paymentDate: periodStart,
        periodStart,
        periodEnd: date(addDays(addMonths(next, -months * (k - 1)), -1)),
        status: 'succeeded',
        notes: '',
      })
    }
  }
  return { categories, methods, subscriptions, payments }
}
