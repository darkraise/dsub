import type { Payment, State } from './types'

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message)
  }
}
export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || json === null)
    throw new ApiError(json?.error || 'Cannot reach the dsub server.', res.status, json?.code)
  return json
}

type Overview = Omit<State, 'payments'> & {
  totals: { month: string; currency: string; amount: number; unconfirmed: number }[]
  recent: Payment[]
  token: string
  ledgerVersion: string
  history: boolean
}
export type Scope = 'all' | number | null
export type Workspace = Overview & { payments: Payment[]; scope: Scope }

export function ready(state: Workspace, scope: Scope, history: boolean) {
  return (!history || state.history) && (!scope || state.scope === 'all' || state.scope === scope)
}

export async function loadWorkspace(
  cache: Workspace | undefined,
  scope: Scope,
  history: boolean,
  obsolete: () => boolean,
) {
  const query = new URLSearchParams({
    view: 'overview',
    history: history ? '1' : '0',
    token: cache?.token || '',
  })
  // If a scheduler run changes payments mid-read, restart from a consistent snapshot.
  for (let attempt = 0; ; attempt++) {
    const data = await request<Overview | { unchanged: true }>('/state?' + query)
    if (obsolete()) return
    const overview = 'unchanged' in data ? cache! : data
    const sameLedger = cache && cache.ledgerVersion === overview.ledgerVersion
    if (sameLedger && (!scope || cache.scope === 'all' || cache.scope === scope)) {
      return cache === overview ? cache : { ...overview, payments: cache.payments, scope: cache.scope }
    }
    const payments: Payment[] = []
    if (scope) {
      const params = new URLSearchParams({ version: overview.ledgerVersion })
      if (scope !== 'all') params.set('subscriptionId', String(scope))
      try {
        for (;;) {
          const result = await request<{ payments: Payment[]; more: boolean }>('/ledger?' + params)
          if (obsolete()) return
          payments.push(...result.payments)
          if (!result.more) break
          const last = payments[payments.length - 1]
          params.set('before', last.paymentDate)
          params.set('id', String(last.id))
        }
      } catch (error) {
        if (attempt < 2 && error instanceof ApiError && error.code === 'LEDGER_CHANGED') continue
        throw error
      }
    }
    return { ...overview, payments, scope }
  }
}
