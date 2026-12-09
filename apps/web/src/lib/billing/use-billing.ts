import { useCallback } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import { auth } from '@/lib/firebase'
import {
  buildLimitMessage,
  DEFAULT_PLANS,
  nextPlanId,
  PLAN_ORDER,
  type BillingSummary,
  type LimitReachedPayload,
  type Plan,
  type PlanId,
} from './plans'

export type PublicPlan = Plan

const SUMMARY_KEY = '/api/billing/summary'
const PLANS_KEY = '/api/billing/plans'

export class BillingRequestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BillingRequestError'
  }
}

async function authedFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new BillingRequestError('Not authenticated')

  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })

  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new BillingRequestError(body.error || 'Request failed')
  return body as T
}

export function revalidateBilling() {
  return globalMutate(SUMMARY_KEY)
}

export function useBillingSummary(enabled = true) {
  const fetcher = useCallback((url: string) => authedFetch<BillingSummary>(url), [])
  const { data, error, isLoading, mutate } = useSWR<BillingSummary>(enabled ? SUMMARY_KEY : null, fetcher, {
    revalidateOnFocus: true,
    dedupingInterval: 2000,
  })
  return { summary: data ?? null, error, isLoading, mutate }
}

export async function fetchScanLimitPayload(): Promise<LimitReachedPayload | null> {
  try {
    const summary = await authedFetch<BillingSummary>(SUMMARY_KEY)
    const scans = summary.usage.find((meter) => meter.kind === 'ai_scan')
    if (!scans || scans.used < scans.limit) return null
    let order: string[] = PLAN_ORDER
    try {
      const response = await fetch(PLANS_KEY)
      const body = await response.json()
      if (Array.isArray(body.plans) && body.plans.length) {
        order = body.plans.map((plan: Plan) => plan.id)
      }
    } catch {
      order = PLAN_ORDER
    }
    return {
      error: 'limit_reached',
      kind: 'ai_scan',
      used: scans.used,
      limit: scans.limit,
      planId: summary.planId,
      nextPlanId: nextPlanId(summary.planId, order),
      message: buildLimitMessage('ai_scan', scans.limit, summary.plan.name),
    }
  } catch {
    return null
  }
}

export function usePlans() {
  const { data, error, isLoading } = useSWR<{ plans: PublicPlan[] }>(
    PLANS_KEY,
    (url: string) => fetch(url).then((response) => response.json()),
    { revalidateOnFocus: false, dedupingInterval: 60_000 },
  )
  const fallback = PLAN_ORDER.map((id) => DEFAULT_PLANS[id])
  return { plans: data?.plans?.length ? data.plans : isLoading ? [] : fallback, error, isLoading }
}

export async function startCheckoutRequest(planId: PlanId): Promise<string> {
  const { clientSecret } = await authedFetch<{ clientSecret: string }>('/api/billing/checkout', {
    method: 'POST',
    body: JSON.stringify({ planId }),
  })
  return clientSecret
}

export async function finalizeCheckoutRequest() {
  await authedFetch('/api/billing/checkout', { method: 'PUT' })
  await revalidateBilling()
}

export async function previewPlanChangeRequest(planId: PlanId): Promise<number> {
  const { amountDueCents } = await authedFetch<{ amountDueCents: number }>('/api/billing/change-plan', {
    method: 'POST',
    body: JSON.stringify({ planId, action: 'preview' }),
  })
  return amountDueCents
}

export async function changePlanRequest(planId: PlanId) {
  const summary = await authedFetch<BillingSummary>('/api/billing/change-plan', {
    method: 'POST',
    body: JSON.stringify({ planId, action: 'change' }),
  })
  await globalMutate(SUMMARY_KEY, summary, { revalidate: false })
  return summary
}

export async function undoPendingChangeRequest() {
  const summary = await authedFetch<BillingSummary>('/api/billing/change-plan', {
    method: 'POST',
    body: JSON.stringify({ action: 'undo' }),
  })
  await globalMutate(SUMMARY_KEY, summary, { revalidate: false })
  return summary
}

export async function openBillingPortalRequest() {
  const { url } = await authedFetch<{ url: string }>('/api/billing/portal', { method: 'POST' })
  return url
}

export interface SavedCard {
  id: string
  brand: string
  last4: string
  expMonth: number | null
  expYear: number | null
  isDefault: boolean
}

const PAYMENT_METHOD_KEY = '/api/billing/payment-method'

export function usePaymentMethods(enabled = true) {
  const fetcher = useCallback((url: string) => authedFetch<{ methods: SavedCard[] }>(url), [])
  const { data, error, isLoading, mutate } = useSWR(enabled ? PAYMENT_METHOD_KEY : null, fetcher, {
    revalidateOnFocus: false,
  })
  return { methods: data?.methods ?? [], error, isLoading, mutate }
}

export async function startCardSetupRequest() {
  const { clientSecret } = await authedFetch<{ clientSecret: string }>('/api/billing/payment-method/setup', {
    method: 'POST',
  })
  return clientSecret
}

export async function saveCardRequest(paymentMethodId: string) {
  const { methods } = await authedFetch<{ methods: SavedCard[] }>('/api/billing/payment-method', {
    method: 'PUT',
    body: JSON.stringify({ paymentMethodId }),
  })
  await globalMutate(PAYMENT_METHOD_KEY, { methods }, { revalidate: false })
  return methods
}

export async function removeCardRequest(paymentMethodId: string) {
  const { methods } = await authedFetch<{ methods: SavedCard[] }>(
    `/api/billing/payment-method/${encodeURIComponent(paymentMethodId)}`,
    { method: 'DELETE' },
  )
  await globalMutate(PAYMENT_METHOD_KEY, { methods }, { revalidate: false })
  return methods
}
