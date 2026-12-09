import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  getIdTokenResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  Activity, AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Bell, Bot, Car,
  ChevronRight, Coins, DollarSign, Eye, FolderOpen, Mail, Moon, ReceiptText, RefreshCw,
  Settings2, Sparkles, Sun, UserRoundCheck, UserRoundX, Users,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AnalyticsTrendChart } from '@/components/admin/analytics-trend-chart'
import { PackagesManager } from '@/components/admin/packages-panel'
import { CouponsManager } from '@/components/admin/coupons-panel'
import { UserSubscriptionPanel } from '@/components/admin/user-subscription-panel'
import { TicketDetailView, TicketsManager } from '@/components/admin/tickets-panel'
import { UsageMeters } from '@/components/billing/usage-meters'
import { useAdminPreferences } from '@/hooks/use-admin-preferences'
import { auth } from '@/lib/firebase'
import {
  ADMIN_CHART_TYPE_OPTIONS,
  ADMIN_THEME_OPTIONS,
  type AdminThemeMode,
  type AdminTrendChartType,
} from '@/lib/admin-preferences'
import { PlanCouponDetails } from '@/components/billing/plan-coupon-details'
import { PlanPrice } from '@/components/billing/plan-price'
import { type BillingSummary } from '@/lib/billing/plans'
import { getFirebaseAuthErrorMessage } from '@/lib/firebase-auth-errors'
import { logSuccessfulLogin } from '@/lib/login-activity'
import type { ChartConfig } from '@/components/ui/chart'
import { cn } from '@/lib/utils'

type AdminState = 'checking' | 'signed-out' | 'denied' | 'authorized'

interface AdminIdentity {
  uid: string
  email: string | null
  role: 'ADMIN'
}

interface AdminUser {
  uid: string
  email: string | null
  emailVerified: boolean
  displayName: string | null
  phoneNumber: string | null
  disabled: boolean
  role: 'ADMIN' | 'USER'
  providers: string[]
  createdAt: string | null
  lastSignInAt: string | null
  lastRefreshAt: string | null
  profile: {
    firstName: string | null
    lastName: string | null
    onboardingCompleted: boolean
    smsOptIn: boolean
  }
}

interface AdminUserDetails {
  user: AdminUser
  phoneNumbers?: { primary: string | null; aliases: string[] }
  counts: {
    receipts: number
    groups: number
    signals: number
  }
  receiptSources?: Record<ReceiptSourceKey, number>
  billing?: BillingSummary | null
}

const RECEIPT_SOURCE_DISPLAY = [
  { key: 'manual', label: 'Manual entry', color: 'bg-slate-700' },
  { key: 'mileage', label: 'Mileage entry', color: 'bg-amber-500' },
  { key: 'webUpload', label: 'Web upload', color: 'bg-blue-500' },
  { key: 'emailAttachment', label: 'Email attachment', color: 'bg-violet-500' },
  { key: 'emailText', label: 'Email text', color: 'bg-fuchsia-500' },
  { key: 'smsText', label: 'SMS text', color: 'bg-emerald-500' },
  { key: 'smsAttachment', label: 'SMS attachment', color: 'bg-teal-500' },
  { key: 'other', label: 'Other / legacy', color: 'bg-slate-300' },
] as const

type ReceiptSourceKey = typeof RECEIPT_SOURCE_DISPLAY[number]['key']

interface AiUsageTotals {
  request_count: number
  success_count: number
  failed_count: number
  unreported_count: number
  input_tokens: number
  output_tokens: number
  total_tokens: number
  cached_input_tokens: number
}

interface AiUsageEvent {
  id: string
  feature: string
  model: string
  status: 'succeeded' | 'failed'
  created_at: string
  input_tokens: number | null
  output_tokens: number | null
  total_tokens: number | null
  estimatedCostUsd?: number | null
}

interface AiCostEstimate {
  allTimeUsd: number
  last30DaysUsd: number
  pricedRequests: number
  pricedLast30DaysRequests: number
  unpricedRequests: number
  byFeatureUsd: Record<string, number>
}

interface AdminAiUsage {
  allTime: AiUsageTotals
  last30Days: AiUsageTotals
  byFeature: Record<string, AiUsageTotals>
  costEstimate?: AiCostEstimate
  group?: AiRequestGroup
  events: AiUsageEvent[]
  nextPageToken: string | null
}

interface ActivityEvent {
  id: string
  action: string
  outcome: 'accepted' | 'success' | 'failed' | 'ignored' | 'duplicate'
  source: string
  auth_method: string | null
  occurred_at: string
  resource_id: string | null
  provider_ref: string | null
  error_code: string | null
  http_status: number | null
}

interface AdminActivity {
  actions: string[]
  events: ActivityEvent[]
  nextPageToken: string | null
}

const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Signed in',
  'receipt.create.manual': 'Manual receipt creation',
  'receipt.upload': 'Receipt upload',
  'receipt.process': 'Receipt processing',
  'sms.message': 'SMS message handled',
  'email.text': 'Email text receipt',
  'signal.create': 'Signal created',
  'signal.update': 'Signal updated',
  'signal.pause': 'Signal paused',
  'signal.resume': 'Signal resumed',
  'signal.delete': 'Signal deleted',
  'assistant.chat': 'Used chat assistant',
  'billing.package.subscribe': 'Subscribed to package',
  'billing.admin.update': 'Subscription updated by admin',
}

function adminBillingUpdateLabel(ref: string) {
  switch (ref) {
    case 'stripe':
      return 'Billed plan change'
    case 'manual':
      return 'Assigned without charging'
    case 'cancel_now':
      return 'Canceled immediately'
    case 'cancel_period_end':
      return 'Cancels at period end'
    default:
      return ref
  }
}

function activityActionLabel(action: string) {
  return ACTIVITY_ACTION_LABELS[action] || action.replaceAll(/[._]/g, ' ')
}

type AiRequestGroup = 'all' | 'assistant' | 'receipts' | 'signals' | 'other'

const AI_REQUEST_GROUP_LABELS: Record<AiRequestGroup, string> = {
  all: 'All requests',
  assistant: 'Assistant / questions',
  receipts: 'Receipts / ingestion',
  signals: 'Signals',
  other: 'Other',
}

const AI_FEATURE_LABELS: Record<string, string> = {
  assistant_chat: 'Assistant chat',
  assistant_receipt_read: 'Assistant receipt reading',
  assistant_web_search: 'Assistant web search',
  sms_assistant: 'SMS assistant',
  signal_setup: 'Signal setup',
  signal_search: 'Signal search',
  receipt_search: 'Receipt search',
  receipt_extraction: 'Receipt extraction',
  email_receipt: 'Email receipt',
}

function aiFeatureLabel(feature: string) {
  return AI_FEATURE_LABELS[feature] || feature.replaceAll('_', ' ')
}

function formatCount(value: number) {
  return new Intl.NumberFormat().format(value)
}

function formatEstimatedUsd(value: number | null | undefined) {
  if (value === null || value === undefined) return '-'
  if (value > 0 && value < 0.000001) return '<$0.000001'
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(value)
}

function formatPercent(part: number, total: number) {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : '-'
}

async function verifyAdmin(user: User): Promise<AdminIdentity | null> {
  const tokenResult = await getIdTokenResult(user, true)
  if (tokenResult.claims.role !== 'ADMIN') return null

  const response = await fetch('/api/admin/session', {
    headers: { Authorization: `Bearer ${tokenResult.token}` },
  })

  if (response.status === 401 || response.status === 403) return null
  if (!response.ok) throw new Error('Unable to verify administrator access.')

  const data = await response.json()
  return data.admin as AdminIdentity
}

async function adminRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const user = auth.currentUser
  if (!user) throw new Error('Your administrator session has ended. Please sign in again.')
  const token = await user.getIdToken()
  const response = await fetch(path, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${token}` },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Unable to load administrator data.')
  return body as T
}

function fullName(user: AdminUser) {
  return [user.profile.firstName, user.profile.lastName].filter(Boolean).join(' ')
    || user.displayName
    || 'No name'
}

function formatAdminDate(value: string | null) {
  if (!value) return 'Never'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function formatBillingDate(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

function billingStatusLabel(status: string) {
  switch (status) {
    case 'active':
      return 'Active'
    case 'trialing':
      return 'Trialing'
    case 'past_due':
      return 'Past due'
    case 'canceled':
    case 'cancelled':
      return 'Canceled'
    case 'incomplete':
      return 'Incomplete'
    case 'unpaid':
      return 'Unpaid'
    default:
      return status.replaceAll('_', ' ')
  }
}

type AdminNavSection = 'analytics' | 'users' | 'tickets' | 'packages' | 'coupons' | 'settings'

function AdminHeader({
  identity,
  onSignOut,
  active,
}: {
  identity: AdminIdentity
  onSignOut: () => void
  active: AdminNavSection
}) {
  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <Link to="/admin" className="text-lg font-semibold">Tab Up Admin</Link>
          <p className="text-xs text-muted-foreground">{identity.email || identity.uid}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex gap-1 rounded-lg border bg-muted/40 p-1" aria-label="Admin sections">
            <Button asChild variant={active === 'analytics' ? 'secondary' : 'ghost'} size="sm" className="h-8">
              <Link to="/admin">Analytics</Link>
            </Button>
            <Button asChild variant={active === 'users' ? 'secondary' : 'ghost'} size="sm" className="h-8">
              <Link to="/admin/users">Users</Link>
            </Button>
            <Button asChild variant={active === 'tickets' ? 'secondary' : 'ghost'} size="sm" className="h-8">
              <Link to="/admin/tickets">Tickets</Link>
            </Button>
            <Button asChild variant={active === 'packages' ? 'secondary' : 'ghost'} size="sm" className="h-8">
              <Link to="/admin/packages">Packages</Link>
            </Button>
            <Button asChild variant={active === 'coupons' ? 'secondary' : 'ghost'} size="sm" className="h-8">
              <Link to="/admin/coupons">Coupons</Link>
            </Button>
            <Button asChild variant={active === 'settings' ? 'secondary' : 'ghost'} size="sm" className="h-8">
              <Link to="/admin/settings">Settings</Link>
            </Button>
          </nav>
          <Button variant="outline" size="sm" onClick={onSignOut}>Sign out</Button>
        </div>
      </div>
    </header>
  )
}

interface AppAnalytics {
  users: {
    total: number
    active: number
    disabled: number
    onboarded: number
    smsOptIn: number
  }
  receipts: { total: number; byChannel: { manual: number; email: number; sms: number } }
  mileage: { total: number; byChannel: { manual: number; email: number; sms: number } }
  receiptHealth: {
    completed: number
    pending: number
    processing: number
    failed: number
    duplicate: number
    other: number
  }
  signals: {
    total: number
    byStatus: { active: number; paused: number; completed: number; other: number }
  }
  assistantQueries: number
  assistantByFeature: { assistant_chat: number; sms_assistant: number }
  tokens: { input: number; output: number; total: number }
  tokensByFeature: Record<string, { input: number; output: number; total: number; request_count: number }>
  cost: {
    estimatedUsd: number
    pricedRequests: number
    unpricedRequests: number
    byFeatureUsd: Record<string, number>
  }
  topAiUsers: Array<{
    uid: string
    email: string | null
    displayName: string | null
    estimatedCostUsd: number
    inputTokens: number
    outputTokens: number
    totalTokens: number
    requestCount: number
  }>
  trends: {
    days: number
    receiptsByChannel: Array<{
      day: string
      label: string
      manual: number
      email: number
      sms: number
      total: number
    }>
    receiptHealth: Array<{
      day: string
      label: string
      total: number
      failed: number
      duplicate: number
      failedRate: number
      duplicateRate: number
    }>
    users: Array<{
      day: string
      label: string
      newUsers: number
      active7d: number
    }>
  }
}

const receiptChannelTrendConfig = {
  manual: { label: 'Manual / app', color: 'var(--chart-1)' },
  email: { label: 'Email', color: 'var(--chart-2)' },
  sms: { label: 'SMS', color: 'var(--chart-3)' },
} satisfies ChartConfig

const receiptHealthTrendConfig = {
  failedRate: { label: 'Failed %', color: 'var(--chart-5)' },
  duplicateRate: { label: 'Duplicate %', color: 'var(--chart-4)' },
} satisfies ChartConfig

const usersTrendConfig = {
  newUsers: { label: 'New users', color: 'var(--chart-1)' },
  active7d: { label: 'Active (7-day)', color: 'var(--chart-2)' },
} satisfies ChartConfig

const CHANNEL_DISPLAY = [
  { key: 'manual' as const, label: 'Manual / app' },
  { key: 'email' as const, label: 'Email' },
  { key: 'sms' as const, label: 'SMS' },
]

function ChannelBreakdown({
  total,
  byChannel,
}: {
  total: number
  byChannel: { manual: number; email: number; sms: number }
}) {
  if (total === 0) {
    return <p className="mt-3 text-sm text-muted-foreground">None yet.</p>
  }
  return (
    <ul className="mt-3 space-y-1.5 text-sm">
      {CHANNEL_DISPLAY.map((item) => (
        <li key={item.key} className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">{item.label}</span>
          <span className="tabular-nums font-medium">
            {formatCount(byChannel[item.key])}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {formatPercent(byChannel[item.key], total)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function MetricRows({
  rows,
}: {
  rows: Array<{ label: string; value: string; muted?: boolean }>
}) {
  return (
    <ul className="mt-3 space-y-1.5 text-sm">
      {rows.map((row) => (
        <li key={row.label} className="flex justify-between gap-3">
          <span className="text-muted-foreground">{row.label}</span>
          <span className={`tabular-nums font-medium ${row.muted ? 'text-muted-foreground' : ''}`}>
            {row.value}
          </span>
        </li>
      ))}
    </ul>
  )
}

type AnalyticsSection = 'trends' | 'totals' | 'features' | 'top-users'

function AdminAnalytics({ identity, onSignOut }: { identity: AdminIdentity; onSignOut: () => void }) {
  const { preferences } = useAdminPreferences()
  const [data, setData] = useState<AppAnalytics | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [section, setSection] = useState<AnalyticsSection>('trends')

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setIsLoading(true)
      setError(null)
      try {
        const analytics = await adminRequest<AppAnalytics>('/api/admin/analytics')
        if (!cancelled) setData(analytics)
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Failed to load analytics.')
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [reloadKey])

  const featureRows = data
    ? Object.entries(data.tokensByFeature)
      .sort((a, b) => (b[1].total - a[1].total) || (b[1].request_count - a[1].request_count))
      .slice(0, 8)
    : []
  const healthTotal = data
    ? Object.values(data.receiptHealth).reduce((sum, value) => sum + value, 0)
    : 0

  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="analytics" />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">App analytics</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              All-time totals plus last-{data?.trends.days || 30}-day trends. Per-user detail remains under Users.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((value) => value + 1)} disabled={isLoading}>
            <RefreshCw className={isLoading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>

        {error && <Alert variant="destructive" className="mb-4"><AlertDescription>{error}</AlertDescription></Alert>}

        {isLoading && !data ? (
          <div className="flex min-h-64 items-center justify-center"><Spinner className="size-7" /></div>
        ) : data ? (
          <Tabs
            value={section}
            onValueChange={(value) => setSection(value as AnalyticsSection)}
            className={`gap-6 ${isLoading ? 'opacity-60' : ''}`}
          >
            <TabsList aria-label="Analytics sections" className="h-auto w-full flex-wrap justify-start gap-1 p-1 sm:w-fit">
              <TabsTrigger value="trends" className="flex-none px-3">Trends</TabsTrigger>
              <TabsTrigger value="totals" className="flex-none px-3">All-time totals</TabsTrigger>
              <TabsTrigger value="features" className="flex-none px-3">Tokens & cost by feature</TabsTrigger>
              <TabsTrigger value="top-users" className="flex-none px-3">Top AI-cost users</TabsTrigger>
            </TabsList>

            <TabsContent value="trends" className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Last {data.trends.days} days. Chart type is controlled in Settings; use fullscreen on any chart.
              </p>
              <div className="grid gap-4 xl:grid-cols-2">
                <AnalyticsTrendChart
                  title="Receipts by channel"
                  description="Daily intake by how receipts were added."
                  helpText="Shows non-mileage receipts created each day, split by Manual/app, Email, and SMS. Important because channel mix reveals which capture paths users actually use-growth in email/SMS means hands-free ingestion is working; app-only volume can signal friction elsewhere. Sudden drops in one channel often point to upload, webhook, or SMS issues."
                  chartType={preferences.chartType}
                  data={data.trends.receiptsByChannel}
                  config={receiptChannelTrendConfig}
                  series={[
                    { key: 'manual', label: 'Manual / app', stackId: 'channel' },
                    { key: 'email', label: 'Email', stackId: 'channel' },
                    { key: 'sms', label: 'SMS', stackId: 'channel' },
                  ]}
                />
                <AnalyticsTrendChart
                  title="Receipt fail & duplicate rate"
                  description="Daily processing quality."
                  helpText="Failed % and duplicate % of receipts created that day. Important for ops reliability: rising failures after a deploy or provider change usually means extraction/webhook problems; rising duplicates can mean retries, double submits, or matching that is too aggressive. Watch rates, not only raw counts, so busy days don’t hide quality regressions."
                  chartType={preferences.chartType}
                  data={data.trends.receiptHealth}
                  config={receiptHealthTrendConfig}
                  series={[
                    { key: 'failedRate', label: 'Failed %' },
                    { key: 'duplicateRate', label: 'Duplicate %' },
                  ]}
                  yTickFormatter={(value) => `${value}%`}
                  valueFormatter={(value) => `${value}%`}
                />
                <AnalyticsTrendChart
                  title="New vs active users"
                  description="Acquisition vs weekly engagement."
                  helpText="New users = accounts created that day. Active (7-day) = accounts whose last Firebase sign-in fell in the week ending that day. Important for separating growth from stickiness: rising new with flat active often means signups aren’t sticking; steady active with quiet new usually means retention is holding."
                  chartType={preferences.chartType}
                  data={data.trends.users}
                  config={usersTrendConfig}
                  series={[
                    { key: 'newUsers', label: 'New users' },
                    { key: 'active7d', label: 'Active (7-day)' },
                  ]}
                />
              </div>
            </TabsContent>

            <TabsContent value="totals" className="space-y-4">
              <p className="text-sm text-muted-foreground">Snapshot metrics across every account.</p>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>Users</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><Users className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">{formatCount(data.users.total)}</p>
                <MetricRows rows={[
                  { label: 'Active', value: formatCount(data.users.active) },
                  { label: 'Inactive / disabled', value: formatCount(data.users.disabled) },
                  { label: 'Onboarded', value: formatCount(data.users.onboarded) },
                  { label: 'SMS opt-in', value: formatCount(data.users.smsOptIn) },
                ]} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>Receipts</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><ReceiptText className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">{formatCount(data.receipts.total)}</p>
                <ChannelBreakdown total={data.receipts.total} byChannel={data.receipts.byChannel} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>Mileage entries</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><Car className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">{formatCount(data.mileage.total)}</p>
                <ChannelBreakdown total={data.mileage.total} byChannel={data.mileage.byChannel} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>Receipt health</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><AlertTriangle className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">{formatCount(healthTotal)}</p>
                <MetricRows rows={[
                  { label: 'Completed', value: formatCount(data.receiptHealth.completed) },
                  { label: 'Pending / processing', value: formatCount(data.receiptHealth.pending + data.receiptHealth.processing) },
                  { label: 'Failed', value: formatCount(data.receiptHealth.failed) },
                  { label: 'Marked duplicate', value: formatCount(data.receiptHealth.duplicate) },
                  { label: 'Other', value: formatCount(data.receiptHealth.other) },
                ]} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>Signals</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><Bell className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">{formatCount(data.signals.total)}</p>
                <MetricRows rows={[
                  { label: 'Active', value: formatCount(data.signals.byStatus.active) },
                  { label: 'Paused', value: formatCount(data.signals.byStatus.paused) },
                  { label: 'Completed', value: formatCount(data.signals.byStatus.completed) },
                ]} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>AI assistant queries</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><Bot className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">
                  {formatCount(data.assistantQueries)}
                </p>
                <MetricRows rows={[
                  { label: 'Chat assistant', value: formatCount(data.assistantByFeature.assistant_chat) },
                  { label: 'SMS assistant', value: formatCount(data.assistantByFeature.sms_assistant) },
                ]} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>Estimated LLM cost</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><DollarSign className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">
                  {formatEstimatedUsd(data.cost.estimatedUsd)}
                </p>
                <MetricRows rows={[
                  { label: 'Priced requests', value: formatCount(data.cost.pricedRequests) },
                  { label: 'Unpriced requests', value: formatCount(data.cost.unpricedRequests) },
                ]} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-4 shadow-none">
              <CardContent>
                <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>LLM tokens</span>
                  <span className="rounded-lg bg-muted p-2 text-foreground"><Coins className="size-4" /></span>
                </div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">
                  {formatCount(data.tokens.total)}
                </p>
                <MetricRows rows={[
                  { label: 'Input', value: formatCount(data.tokens.input) },
                  { label: 'Output', value: formatCount(data.tokens.output) },
                ]} />
              </CardContent>
            </Card>
              </div>
            </TabsContent>

            <TabsContent value="features">
            <Card className="gap-0 py-4 shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Tokens & cost by feature</CardTitle>
                <CardDescription>All-time AI usage by feature.</CardDescription>
              </CardHeader>
              <CardContent>
                {featureRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No AI usage recorded yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Feature</TableHead>
                        <TableHead className="text-right">Requests</TableHead>
                        <TableHead className="text-right">Input</TableHead>
                        <TableHead className="text-right">Output</TableHead>
                        <TableHead className="text-right">Est. cost</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {featureRows.map(([feature, totals]) => (
                        <TableRow key={feature}>
                          <TableCell className="font-medium">{aiFeatureLabel(feature)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(totals.request_count)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(totals.input)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(totals.output)}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatEstimatedUsd(data.cost.byFeatureUsd[feature] || 0)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            </TabsContent>

            <TabsContent value="top-users">
            <Card className="gap-0 py-4 shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Activity className="size-4" /> Top AI-cost users
                </CardTitle>
                <CardDescription>
                  Highest estimated OpenAI spend. Open a user for full detail.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.topAiUsers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No AI usage recorded yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>User</TableHead>
                        <TableHead className="text-right">Requests</TableHead>
                        <TableHead className="text-right">Tokens</TableHead>
                        <TableHead className="text-right">Est. cost</TableHead>
                        <TableHead className="text-right">Open</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.topAiUsers.map((user) => (
                        <TableRow key={user.uid}>
                          <TableCell>
                            <p className="font-medium">{user.displayName || user.email || user.uid}</p>
                            {user.email && user.displayName && (
                              <p className="text-xs text-muted-foreground">{user.email}</p>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(user.requestCount)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(user.totalTokens)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatEstimatedUsd(user.estimatedCostUsd)}</TableCell>
                          <TableCell className="text-right">
                            <Button asChild variant="ghost" size="icon" title="View user analytics">
                              <Link to={`/admin/users/${encodeURIComponent(user.uid)}`}>
                                <Eye className="size-4" />
                              </Link>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            </TabsContent>
          </Tabs>
        ) : null}
      </div>
    </main>
  )
}

function AdminTickets({ identity, onSignOut }: { identity: AdminIdentity; onSignOut: () => void }) {
  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="tickets" />
      <TicketsManager />
    </main>
  )
}

function AdminTicketDetail({
  ticketId,
  identity,
  onSignOut,
}: {
  ticketId: string
  identity: AdminIdentity
  onSignOut: () => void
}) {
  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="tickets" />
      <TicketDetailView ticketId={ticketId} />
    </main>
  )
}

function AdminPackages({ identity, onSignOut }: { identity: AdminIdentity; onSignOut: () => void }) {
  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="packages" />
      <PackagesManager />
    </main>
  )
}

function AdminCoupons({ identity, onSignOut }: { identity: AdminIdentity; onSignOut: () => void }) {
  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="coupons" />
      <CouponsManager />
    </main>
  )
}

function AdminSettings({ identity, onSignOut }: { identity: AdminIdentity; onSignOut: () => void }) {
  const { preferences, updatePreferences } = useAdminPreferences()

  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="settings" />
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <div className="mb-8">
          <h1 className="text-2xl font-semibold">Admin settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Preferences for the administrator console on this device.
          </p>
        </div>

        <div className="space-y-6">
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Settings2 className="size-4" /> Appearance
              </CardTitle>
              <CardDescription>Light or dark mode for the admin console and app shell.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {ADMIN_THEME_OPTIONS.map((option) => {
                const selected = preferences.theme === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => updatePreferences({ theme: option.value as AdminThemeMode })}
                    className={cn(
                      'flex items-start gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected && 'border-primary bg-primary/5',
                    )}
                    aria-pressed={selected}
                  >
                    <span className="mt-0.5 rounded-lg bg-muted p-2 text-foreground">
                      {option.value === 'dark' ? <Moon className="size-4" /> : <Sun className="size-4" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium">{option.label}</span>
                      <span className="mt-1 block text-sm text-muted-foreground">{option.description}</span>
                    </span>
                  </button>
                )
              })}
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base">Trend chart type</CardTitle>
              <CardDescription>
                Applies to every analytics trend chart. Individual charts can still open fullscreen.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {ADMIN_CHART_TYPE_OPTIONS.map((option) => {
                const selected = preferences.chartType === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => updatePreferences({ chartType: option.value as AdminTrendChartType })}
                    className={cn(
                      'flex w-full items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected && 'border-primary bg-primary/5',
                    )}
                    aria-pressed={selected}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{option.label}</span>
                      <span className="mt-1 block text-sm text-muted-foreground">{option.description}</span>
                    </span>
                    <span className={cn(
                      'mt-1 size-2.5 shrink-0 rounded-full border',
                      selected ? 'border-primary bg-primary' : 'border-muted-foreground/40',
                    )}
                    aria-hidden="true"
                    />
                  </button>
                )
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  )
}

type AdminUserSortField = 'name' | 'createdAt' | 'lastSignInAt' | 'email'

function AdminUsers({ identity, onSignOut }: { identity: AdminIdentity; onSignOut: () => void }) {
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [status, setStatus] = useState<'all' | 'active' | 'disabled'>('all')
  const [role, setRole] = useState<'all' | 'ADMIN' | 'USER'>('all')
  const [createdFrom, setCreatedFrom] = useState('')
  const [createdTo, setCreatedTo] = useState('')
  const [sortBy, setSortBy] = useState<AdminUserSortField>('createdAt')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [action, setAction] = useState<{ user: AdminUser; type: 'status' | 'reset' | null } | null>(null)
  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const hasFilters = Boolean(
    debouncedSearch || status !== 'all' || role !== 'all' || createdFrom || createdTo
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim()
      if (next === debouncedSearch) return
      setDebouncedSearch(next)
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [search, debouncedSearch])

  const queryString = useMemo(() => {
    const query = new URLSearchParams({
      limit: '25',
      page: String(page),
      sortBy,
      sortOrder,
    })
    if (debouncedSearch) query.set('q', debouncedSearch)
    if (status !== 'all') query.set('status', status)
    if (role !== 'all') query.set('role', role)
    if (createdFrom) query.set('createdFrom', createdFrom)
    if (createdTo) query.set('createdTo', createdTo)
    return query.toString()
  }, [page, sortBy, sortOrder, debouncedSearch, status, role, createdFrom, createdTo])

  const handleSort = (column: AdminUserSortField) => {
    if (sortBy === column) {
      setSortOrder((current) => (current === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(column)
      setSortOrder(column === 'name' || column === 'email' ? 'asc' : 'desc')
    }
    setPage(1)
  }

  const clearFilters = () => {
    setSearch('')
    setDebouncedSearch('')
    setStatus('all')
    setRole('all')
    setCreatedFrom('')
    setCreatedTo('')
    setPage(1)
  }

  const confirmAction = async () => {
    if (!action || !action.type || actionPending) return
    setActionPending(true)
    setActionError(null)
    setNotice(null)
    try {
      if (action.type === 'status') {
        const disabled = !action.user.disabled
        const result = await adminRequest<{ user: AdminUser }>(
          `/api/admin/users/${encodeURIComponent(action.user.uid)}/status`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ disabled }),
          }
        )
        setUsers((current) => current.map((user) => user.uid === action.user.uid
          ? { ...user, disabled: result.user.disabled }
          : user))
        setNotice(`${action.user.email || fullName(action.user)} is now ${disabled ? 'inactive' : 'active'}.`)
      } else {
        if (!action.user.email) throw new Error('This user does not have an email address.')
        await sendPasswordResetEmail(auth, action.user.email)
        setNotice(`Password reset email requested for ${action.user.email}.`)
      }
      setAction(null)
    } catch (error) {
      setActionError(action.type === 'reset'
        ? getFirebaseAuthErrorMessage(error, 'reset')
        : error instanceof Error ? error.message : 'This action could not be completed.')
    } finally {
      setActionPending(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    const loadUsers = async () => {
      setIsLoading(true)
      setError(null)
      try {
        const data = await adminRequest<{
          users: AdminUser[]
          page: number
          total: number
          totalPages: number
        }>(`/api/admin/users?${queryString}`)
        if (cancelled) return
        setUsers(data.users)
        setTotal(data.total)
        setTotalPages(data.totalPages)
        if (data.page !== page) setPage(data.page)
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Failed to load users.')
          setUsers([])
          setTotal(0)
          setTotalPages(1)
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    void loadUsers()
    return () => { cancelled = true }
  }, [queryString, reloadKey, page])

  const SortIcon = ({ column }: { column: AdminUserSortField }) => {
    if (sortBy !== column) return <ArrowUpDown className="size-3.5 opacity-40" />
    return sortOrder === 'asc'
      ? <ArrowUp className="size-3.5" />
      : <ArrowDown className="size-3.5" />
  }

  const SortableHead = ({
    column,
    children,
    className,
  }: {
    column: AdminUserSortField
    children: ReactNode
    className?: string
  }) => (
    <TableHead className={className}>
      <button
        type="button"
        className="inline-flex items-center gap-1.5 font-medium hover:text-foreground"
        onClick={() => handleSort(column)}
      >
        {children}
        <SortIcon column={column} />
      </button>
    </TableHead>
  )

  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="users" />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Users</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              View Firebase accounts and their Tab Up profile status.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((value) => value + 1)} disabled={isLoading}>
            <RefreshCw className={isLoading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>

        <Card className="mb-4 shadow-none">
          <CardContent className="flex flex-wrap items-end gap-3 p-4">
            <div className="flex min-w-48 flex-1 flex-col gap-1.5">
              <label htmlFor="user-search" className="text-xs font-medium text-muted-foreground">
                Search
              </label>
              <Input
                id="user-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name, email, phone, or UID"
              />
            </div>

            <div className="flex min-w-36 flex-col gap-1.5">
              <label htmlFor="user-status" className="text-xs font-medium text-muted-foreground">
                Status
              </label>
              <Select
                value={status}
                onValueChange={(value) => {
                  setPage(1)
                  setStatus(value as 'all' | 'active' | 'disabled')
                }}
              >
                <SelectTrigger id="user-status" className="w-full min-w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="disabled">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex min-w-36 flex-col gap-1.5">
              <label htmlFor="user-role" className="text-xs font-medium text-muted-foreground">
                Role
              </label>
              <Select
                value={role}
                onValueChange={(value) => {
                  setRole(value as 'all' | 'ADMIN' | 'USER')
                  setPage(1)
                }}
              >
                <SelectTrigger id="user-role" className="w-full min-w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All roles</SelectItem>
                  <SelectItem value="USER">User</SelectItem>
                  <SelectItem value="ADMIN">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex min-w-40 flex-col gap-1.5">
              <label htmlFor="user-created-from" className="text-xs font-medium text-muted-foreground">
                Created from
              </label>
              <Input
                id="user-created-from"
                type="date"
                value={createdFrom}
                onChange={(event) => {
                  setCreatedFrom(event.target.value)
                  setPage(1)
                }}
                className="min-w-40"
              />
            </div>

            <div className="flex min-w-40 flex-col gap-1.5">
              <label htmlFor="user-created-to" className="text-xs font-medium text-muted-foreground">
                Created to
              </label>
              <Input
                id="user-created-to"
                type="date"
                value={createdTo}
                onChange={(event) => {
                  setCreatedTo(event.target.value)
                  setPage(1)
                }}
                className="min-w-40"
              />
            </div>

            {hasFilters && (
              <Button variant="ghost" size="sm" className="h-9" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </CardContent>
        </Card>

        {error && <Alert variant="destructive" className="mb-4"><AlertDescription>{error}</AlertDescription></Alert>}
        {notice && <Alert className="mb-4" role="status"><AlertDescription>{notice}</AlertDescription></Alert>}

        <Card>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="flex min-h-64 items-center justify-center"><Spinner className="size-7" /></div>
            ) : users.length === 0 ? (
              <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
                <Users className="size-8" />
                <p>{hasFilters ? 'No users match these filters.' : 'No users found.'}</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHead column="name" className="pl-5">User</SortableHead>
                    <TableHead>Status</TableHead>
                    <SortableHead column="createdAt">Created</SortableHead>
                    <SortableHead column="lastSignInAt">Last sign-in</SortableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.uid} className="cursor-pointer">
                      <TableCell className="pl-5">
                        <Link to={`/admin/users/${encodeURIComponent(user.uid)}`} className="block">
                          <p className="font-medium">{fullName(user)}</p>
                          <p className="text-xs text-muted-foreground">{user.email || user.uid}</p>
                        </Link>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1.5">
                          <Badge variant={user.disabled ? 'destructive' : 'secondary'}>
                            {user.disabled ? 'Disabled' : 'Active'}
                          </Badge>
                          {user.role === 'ADMIN' && <Badge>Admin</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>{formatAdminDate(user.createdAt)}</TableCell>
                      <TableCell>{formatAdminDate(user.lastSignInAt)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button asChild variant="ghost" size="icon" title="View user details">
                            <Link to={`/admin/users/${encodeURIComponent(user.uid)}`}
                              aria-label={`View details for ${user.email || user.uid}`}>
                              <Eye className="size-4" />
                            </Link>
                          </Button>
                          <Button type="button" variant="outline" size="sm"
                            onClick={() => { setAction({ user, type: null }); setActionError(null) }}>
                            Manage
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {total === 0
              ? 'No results'
              : `Page ${page} of ${totalPages} · ${total} user${total === 1 ? '' : 's'}`}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={page >= totalPages || isLoading}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </div>
      <Dialog open={action !== null} onOpenChange={(open) => { if (!open && !actionPending) setAction(null) }}>
        <DialogContent showCloseButton={!actionPending}>
          <DialogHeader>
            <DialogTitle>
              {action?.type === 'reset' ? 'Send password reset link?'
                : action?.type === 'status'
                  ? action.user.disabled ? 'Activate this account?' : 'Deactivate this account?'
                  : 'Manage user'}
            </DialogTitle>
            <DialogDescription>
              {action?.type === 'reset'
                ? `Firebase will email a password reset link to ${action.user.email}. No password will be shown to the administrator.`
                : action?.type === 'status'
                  ? action.user.disabled
                    ? `${action.user.email || fullName(action.user)} will be able to sign in again.`
                    : `${action.user.email || fullName(action.user)} will be blocked from signing in and using the backend until reactivated.`
                  : `Choose an action for ${action?.user.email || (action ? fullName(action.user) : 'this user')}.`}
            </DialogDescription>
          </DialogHeader>
          {action?.type === null && (
            <div className="grid gap-2">
              <button type="button"
                className="flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                disabled={action.user.uid === identity.uid && !action.user.disabled}
                onClick={() => setAction({ user: action.user, type: 'status' })}>
                {action.user.disabled ? <UserRoundCheck className="size-5 shrink-0" /> : <UserRoundX className="size-5 shrink-0" />}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{action.user.disabled ? 'Activate account' : 'Deactivate account'}</span>
                  <span className="block text-sm text-muted-foreground">
                    {action.user.uid === identity.uid && !action.user.disabled
                      ? 'You cannot deactivate your own account.'
                      : action.user.disabled ? 'Restore access to Receiptly.' : 'Block sign-in and backend access.'}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
              <button type="button"
                className="flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!action.user.email}
                onClick={() => setAction({ user: action.user, type: 'reset' })}>
                <Mail className="size-5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Send password reset link</span>
                  <span className="block text-sm text-muted-foreground">
                    {action.user.email ? `Email a reset link to ${action.user.email}.` : 'No email address is available.'}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </div>
          )}
          {actionError && <Alert variant="destructive" role="alert"><AlertDescription>{actionError}</AlertDescription></Alert>}
          {action?.type && (
            <DialogFooter>
              <Button type="button" variant="outline" disabled={actionPending}
                onClick={() => { setAction({ user: action.user, type: null }); setActionError(null) }}>
                Back
              </Button>
              <Button type="button"
                variant={action.type === 'status' && !action.user.disabled ? 'destructive' : 'default'}
                disabled={actionPending}
                onClick={confirmAction}>
                {actionPending ? 'Working…' : action.type === 'reset'
                  ? 'Send reset link' : action.user.disabled ? 'Activate' : 'Deactivate'}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </main>
  )
}

type UserDetailSection = 'overview' | 'subscription' | 'activity' | 'ai' | 'account'

function AdminUserDetail({ uid, identity, onSignOut }: {
  uid: string
  identity: AdminIdentity
  onSignOut: () => void
}) {
  const navigate = useNavigate()
  const [details, setDetails] = useState<AdminUserDetails | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [section, setSection] = useState<UserDetailSection>('overview')
  const [usage, setUsage] = useState<AdminAiUsage | null>(null)
  const [usageError, setUsageError] = useState<string | null>(null)
  const [usageLoading, setUsageLoading] = useState(true)
  const [usagePageTokens, setUsagePageTokens] = useState<(string | null)[]>([null])
  const [usageGroup, setUsageGroup] = useState<AiRequestGroup>('all')
  const usagePageToken = usagePageTokens[usagePageTokens.length - 1]
  const [activity, setActivity] = useState<AdminActivity | null>(null)
  const [activityError, setActivityError] = useState<string | null>(null)
  const [activityLoading, setActivityLoading] = useState(true)
  const [activityAction, setActivityAction] = useState('all')
  const [activityOutcome, setActivityOutcome] = useState('all')
  const [activityPageTokens, setActivityPageTokens] = useState<(string | null)[]>([null])
  const activityPageToken = activityPageTokens[activityPageTokens.length - 1]
  const reportedRequests = usage
    ? Math.max(0, usage.allTime.request_count - usage.allTime.unreported_count)
    : 0
  const receiptSourceItems = details
    ? RECEIPT_SOURCE_DISPLAY.map((item) => ({
      ...item,
      count: details.receiptSources?.[item.key] || 0,
    })).filter((item) => item.count > 0)
    : []
  const receiptSourceTotal = receiptSourceItems.reduce((sum, item) => sum + item.count, 0)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    setDetails(null)
    setError(null)
    adminRequest<AdminUserDetails>(`/api/admin/users/${encodeURIComponent(uid)}`)
      .then((data) => { if (!cancelled) setDetails(data) })
      .catch((loadError) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Failed to load user.')
      })
      .finally(() => { if (!cancelled) setIsLoading(false) })
    return () => { cancelled = true }
  }, [uid])

  useEffect(() => {
    setSection('overview')
    setUsagePageTokens([null])
    setUsageGroup('all')
    setUsage(null)
    setActivityPageTokens([null])
    setActivityAction('all')
    setActivityOutcome('all')
    setActivity(null)
  }, [uid])

  useEffect(() => {
    let cancelled = false
    setActivityLoading(true)
    setActivityError(null)
    const query = new URLSearchParams({ action: activityAction, outcome: activityOutcome })
    if (activityPageToken) query.set('pageToken', activityPageToken)
    adminRequest<AdminActivity>(`/api/admin/users/${encodeURIComponent(uid)}/activity?${query}`)
      .then((data) => { if (!cancelled) setActivity(data) })
      .catch((loadError) => {
        if (!cancelled) setActivityError(loadError instanceof Error ? loadError.message : 'Failed to load activity.')
      })
      .finally(() => { if (!cancelled) setActivityLoading(false) })
    return () => { cancelled = true }
  }, [uid, activityAction, activityOutcome, activityPageToken])

  useEffect(() => {
    let cancelled = false
    setUsageLoading(true)
    setUsage(null)
    setUsageError(null)
    const query = new URLSearchParams()
    query.set('group', usageGroup)
    if (usagePageToken) query.set('pageToken', usagePageToken)
    adminRequest<AdminAiUsage>(`/api/admin/users/${encodeURIComponent(uid)}/ai-usage?${query}`)
      .then((data) => { if (!cancelled) setUsage(data) })
      .catch((loadError) => {
        if (!cancelled) setUsageError(loadError instanceof Error ? loadError.message : 'Failed to load AI usage.')
      })
      .finally(() => { if (!cancelled) setUsageLoading(false) })
    return () => { cancelled = true }
  }, [uid, usagePageToken, usageGroup])

  return (
    <main className="h-dvh overflow-y-auto bg-muted/30">
      <AdminHeader identity={identity} onSignOut={onSignOut} active="users" />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <Button variant="ghost" className="mb-5" onClick={() => navigate('/admin/users')}>
          <ArrowLeft className="size-4" /> Back to users
        </Button>
        {isLoading && <div className="flex min-h-64 items-center justify-center"><Spinner className="size-7" /></div>}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {details && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight">{fullName(details.user)}</h1>
                  <Badge variant={details.user.disabled ? 'destructive' : 'secondary'}>
                    {details.user.disabled ? 'Disabled' : 'Active'}
                  </Badge>
                  {details.user.role === 'ADMIN' && <Badge>Admin</Badge>}
                </div>
                <p className="mt-1 break-all text-sm text-muted-foreground">{details.user.email || details.user.uid}</p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <span className="rounded-full border bg-background px-3 py-1.5">
                  Joined {formatAdminDate(details.user.createdAt)}
                </span>
                <span className="rounded-full border bg-background px-3 py-1.5">
                  Last sign-in {formatAdminDate(details.user.lastSignInAt)}
                </span>
              </div>
            </div>

            <Tabs
              value={section}
              onValueChange={(value) => setSection(value as UserDetailSection)}
              className="gap-6"
            >
              <TabsList aria-label="User detail sections" className="h-auto w-full flex-wrap justify-start gap-1 p-1 sm:w-fit">
                <TabsTrigger value="overview" className="flex-none px-3">Overview</TabsTrigger>
                <TabsTrigger value="subscription" className="flex-none px-3">Subscription</TabsTrigger>
                <TabsTrigger value="activity" className="flex-none px-3">Activity</TabsTrigger>
                <TabsTrigger value="ai" className="flex-none px-3">AI activity</TabsTrigger>
                <TabsTrigger value="account" className="flex-none px-3">Account</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-4">
                <section aria-label="Account overview">
                  <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Account overview</h2>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <StatCard label="Receipts" value={formatCount(details.counts.receipts)} icon={<ReceiptText className="size-4" />} />
                    <StatCard label="Groups" value={formatCount(details.counts.groups)} icon={<FolderOpen className="size-4" />} />
                    <StatCard label="Signals" value={formatCount(details.counts.signals)} icon={<Sparkles className="size-4" />} />
                  </div>
                </section>

                <Card>
                  <CardHeader>
                    <CardTitle>How receipts were added</CardTitle>
                    <CardDescription>Breakdown of this user&apos;s {formatCount(details.counts.receipts)} receipt records by saved source.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {details.counts.receipts === 0 ? (
                      <p className="text-sm text-muted-foreground">No receipts have been added yet.</p>
                    ) : receiptSourceTotal === 0 ? (
                      <Alert>
                        <AlertDescription>
                          Receipt-source data is unavailable. The API returned a receipt count but no source breakdown.
                          Restart or update the backend, then refresh this page.
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <div className="space-y-5">
                        {receiptSourceTotal !== details.counts.receipts && (
                          <p className="text-sm text-muted-foreground">
                            Source data covers {formatCount(receiptSourceTotal)} of {formatCount(details.counts.receipts)} receipts.
                          </p>
                        )}
                        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img"
                          aria-label={receiptSourceItems.map((item) => `${item.label}: ${item.count}`).join(', ')}>
                          {receiptSourceItems.map((item) => (
                            <div key={item.key} className={item.color}
                              style={{ width: `${(item.count / details.counts.receipts) * 100}%` }} />
                          ))}
                        </div>
                        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                          {receiptSourceItems.map((item) => (
                            <div key={item.key} className="flex items-center gap-2.5 text-sm">
                              <span className={`size-2.5 shrink-0 rounded-full ${item.color}`} aria-hidden="true" />
                              <span className="min-w-0 flex-1">{item.label}</span>
                              <span className="font-semibold tabular-nums">{formatCount(item.count)}</span>
                              <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
                                {formatPercent(item.count, details.counts.receipts)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="subscription">
                <Card>
                  <CardHeader>
                    <CardTitle>Subscription &amp; usage</CardTitle>
                    <CardDescription>
                      Current package entitlements and plan-meter usage for this billing period.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {!details.billing ? (
                      <Alert>
                        <AlertDescription>
                          Billing data is unavailable. Restart or update the backend, then refresh this page.
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <AdminUserBilling
                        uid={uid}
                        summary={details.billing}
                        onUpdated={(billing) => setDetails((current) => current ? { ...current, billing } : current)}
                      />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="activity">
                <Card>
                  <CardHeader>
                    <CardTitle>Activity log</CardTitle>
                    <CardDescription>User actions recorded since activity tracking was enabled. Earlier activity is not backfilled.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <Select value={activityAction} onValueChange={(value) => {
                        setActivityAction(value)
                        setActivityPageTokens([null])
                      }}>
                        <SelectTrigger aria-label="Filter activity by action" className="w-full sm:w-56">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All actions</SelectItem>
                          {(activity?.actions || Object.keys(ACTIVITY_ACTION_LABELS)).map((action) => (
                            <SelectItem key={action} value={action}>{activityActionLabel(action)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select value={activityOutcome} onValueChange={(value) => {
                        setActivityOutcome(value)
                        setActivityPageTokens([null])
                      }}>
                        <SelectTrigger aria-label="Filter activity by outcome" className="w-full sm:w-40">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All outcomes</SelectItem>
                          <SelectItem value="accepted">Accepted</SelectItem>
                          <SelectItem value="success">Success</SelectItem>
                          <SelectItem value="failed">Failed</SelectItem>
                          <SelectItem value="ignored">Ignored</SelectItem>
                          <SelectItem value="duplicate">Duplicate</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {activityLoading && <div className="flex min-h-24 items-center justify-center"><Spinner className="size-6" /></div>}
                    {activityError && <Alert variant="destructive"><AlertDescription>{activityError}</AlertDescription></Alert>}
                    {!activityLoading && !activityError && activity && (
                      <>
                        {activity.events.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No activity matches these filters yet.</p>
                        ) : (
                          <Table>
                            <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Action</TableHead><TableHead>Source</TableHead><TableHead>Outcome</TableHead><TableHead>Details</TableHead></TableRow></TableHeader>
                            <TableBody>
                              {activity.events.map((event) => (
                                <TableRow key={event.id}>
                                  <TableCell className="whitespace-nowrap">{formatAdminDate(event.occurred_at)}</TableCell>
                                  <TableCell className="font-medium">{activityActionLabel(event.action)}</TableCell>
                                  <TableCell className="capitalize">{event.source === 'app' ? 'Unspecified' : event.source}</TableCell>
                                  <TableCell><Badge variant={event.outcome === 'failed' ? 'destructive' : 'secondary'}>
                                    {event.outcome === 'failed' ? 'Failed' : event.outcome === 'accepted' ? 'Accepted' : event.outcome === 'ignored' ? 'Ignored' : event.outcome === 'duplicate' ? 'Duplicate' : 'Success'}
                                  </Badge></TableCell>
                                  <TableCell className="text-xs text-muted-foreground">
                                    {event.action === 'billing.admin.update' ? (
                                      <>
                                        {event.resource_id && <div className="break-all">Package: {event.resource_id}</div>}
                                        {event.provider_ref && <div>{adminBillingUpdateLabel(event.provider_ref)}</div>}
                                      </>
                                    ) : (
                                      <>
                                        {event.resource_id && <div className="break-all">{event.action === 'billing.package.subscribe' ? 'Package' : event.action.startsWith('signal.') ? 'Signal ID' : 'Receipt ID'}: {event.resource_id}</div>}
                                        {event.provider_ref && <div className="break-all">Provider ID: {event.provider_ref}</div>}
                                      </>
                                    )}
                                    {event.error_code && <div className="break-words">{event.error_code.replaceAll('_', ' ')}
                                      {event.http_status ? ` (${event.http_status})` : ''}</div>}
                                    {event.auth_method && <div className="capitalize">{event.auth_method} sign-in</div>}
                                    {!event.resource_id && !event.provider_ref && !event.error_code && !event.auth_method && '-'}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm text-muted-foreground">Page {activityPageTokens.length}</p>
                          <div className="flex gap-2">
                            <Button variant="outline" size="sm" disabled={activityPageTokens.length === 1 || activityLoading}
                              onClick={() => setActivityPageTokens((tokens) => tokens.slice(0, -1))}>Previous</Button>
                            <Button variant="outline" size="sm" disabled={!activity.nextPageToken || activityLoading}
                              onClick={() => activity.nextPageToken && setActivityPageTokens((tokens) => [...tokens, activity.nextPageToken])}>Next</Button>
                          </div>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="ai">
                <Card>
                  <CardHeader>
                    <CardTitle>AI activity</CardTitle>
                    <CardDescription>OpenAI requests recorded since usage tracking was enabled. Token totals come from provider usage metadata.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    {usageLoading && <div className="flex min-h-24 items-center justify-center"><Spinner className="size-6" /></div>}
                    {usageError && <Alert variant="destructive"><AlertDescription>{usageError}</AlertDescription></Alert>}
                    {usage && (
                      <>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <StatCard label="All-time requests" value={formatCount(usage.allTime.request_count)} />
                          <StatCard label="All-time tokens" value={formatCount(usage.allTime.total_tokens)} />
                          <StatCard label="Requests · last 30 days" value={formatCount(usage.last30Days.request_count)} />
                          <StatCard label="Tokens · last 30 days" value={formatCount(usage.last30Days.total_tokens)} />
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <StatCard label="Estimated all-time cost (USD)"
                            value={usage.costEstimate?.pricedRequests
                              ? formatEstimatedUsd(usage.costEstimate.allTimeUsd)
                              : usage.allTime.request_count === 0 ? '$0.00' : '-'} />
                          <StatCard label="Estimated cost · last 30 days (USD)"
                            value={usage.costEstimate?.pricedLast30DaysRequests
                              ? formatEstimatedUsd(usage.costEstimate.last30DaysUsd)
                              : usage.last30Days.request_count === 0 ? '$0.00' : '-'} />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Token-only estimate using current <a className="underline underline-offset-2" href="https://developers.openai.com/api/docs/pricing"
                            target="_blank" rel="noopener noreferrer">OpenAI Standard rates</a>, not historical pricing or the billed amount.
                          Processing tiers, cache-retention differences, web-search tool fees, and requests without usable pricing or token data are excluded.
                          {usage.costEstimate && ` ${formatCount(usage.costEstimate.pricedRequests)} of ${formatCount(usage.allTime.request_count)} requests priced.`}
                        </p>
                        <div className="grid gap-x-6 gap-y-4 rounded-xl border bg-muted/30 p-4 sm:grid-cols-2 lg:grid-cols-4">
                          <Detail label="Success rate" value={formatPercent(usage.allTime.success_count, usage.allTime.request_count)} />
                          <Detail label="Avg. tokens / reported request" value={reportedRequests
                            ? formatCount(Math.round(usage.allTime.total_tokens / reportedRequests)) : '-'} />
                          <Detail label="Failed requests" value={formatCount(usage.allTime.failed_count)} />
                          <Detail label="Cached input tokens" value={formatCount(usage.allTime.cached_input_tokens)} />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Reported tokens: {formatCount(usage.allTime.input_tokens)} input · {formatCount(usage.allTime.output_tokens)} output.
                        </p>
                        {usage.allTime.unreported_count > 0 && (
                          <p className="text-sm text-muted-foreground">
                            {formatCount(usage.allTime.unreported_count)} request(s) did not report token usage; token totals may be incomplete.
                          </p>
                        )}
                        {Object.keys(usage.byFeature).length > 0 && (
                          <div>
                            <h3 className="mb-2 text-sm font-semibold">By feature</h3>
                            <Table>
                              <TableHeader><TableRow><TableHead>Feature</TableHead><TableHead className="text-right">Requests</TableHead><TableHead className="text-right">Tokens</TableHead><TableHead className="text-right">Est. cost</TableHead></TableRow></TableHeader>
                              <TableBody>
                                {Object.entries(usage.byFeature)
                                  .sort((a, b) => b[1].request_count - a[1].request_count)
                                  .map(([feature, totals]) => (
                                    <TableRow key={feature}>
                                      <TableCell className="min-w-40">
                                        <div className="space-y-1.5">
                                          <span className="font-medium">{aiFeatureLabel(feature)}</span>
                                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                                            <div className="h-full rounded-full bg-primary/70"
                                              style={{ width: `${usage.allTime.request_count > 0
                                                ? (totals.request_count / usage.allTime.request_count) * 100 : 0}%` }} />
                                          </div>
                                        </div>
                                      </TableCell>
                                      <TableCell className="text-right">{formatCount(totals.request_count)}</TableCell>
                                      <TableCell className="text-right">{formatCount(totals.total_tokens)}</TableCell>
                                      <TableCell className="text-right">{formatEstimatedUsd(usage.costEstimate?.byFeatureUsd[feature])}</TableCell>
                                    </TableRow>
                                  ))}
                              </TableBody>
                            </Table>
                          </div>
                        )}
                        <div>
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold">Recent requests</h3>
                            <Select value={usageGroup} onValueChange={(value) => {
                              setUsageGroup(value as AiRequestGroup)
                              setUsagePageTokens([null])
                            }}>
                              <SelectTrigger aria-label="Filter recent requests" className="w-full sm:w-52">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {Object.entries(AI_REQUEST_GROUP_LABELS).map(([value, label]) => (
                                  <SelectItem key={value} value={value}>{label}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          {usage.events.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                              {usageGroup === 'all' ? 'No OpenAI requests recorded for this user yet.'
                                : `No ${AI_REQUEST_GROUP_LABELS[usageGroup].toLowerCase()} requests recorded for this user.`}
                            </p>
                          ) : (
                            <Table>
                              <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Feature</TableHead><TableHead>Model</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Input</TableHead><TableHead className="text-right">Output</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Est. cost</TableHead></TableRow></TableHeader>
                              <TableBody>
                                {usage.events.map((event) => (
                                  <TableRow key={event.id}>
                                    <TableCell>{formatAdminDate(event.created_at)}</TableCell>
                                    <TableCell>{aiFeatureLabel(event.feature)}</TableCell>
                                    <TableCell>{event.model}</TableCell>
                                    <TableCell><Badge variant={event.status === 'succeeded' ? 'secondary' : 'destructive'}>
                                      {event.status === 'succeeded' ? 'Completed' : 'Failed'}
                                    </Badge></TableCell>
                                    <TableCell className="text-right">{event.input_tokens === null ? '-' : formatCount(event.input_tokens)}</TableCell>
                                    <TableCell className="text-right">{event.output_tokens === null ? '-' : formatCount(event.output_tokens)}</TableCell>
                                    <TableCell className="text-right">{event.total_tokens === null ? '-' : formatCount(event.total_tokens)}</TableCell>
                                    <TableCell className="text-right">{formatEstimatedUsd(event.estimatedCostUsd)}</TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          )}
                          <div className="mt-3 flex items-center justify-between">
                            <p className="text-sm text-muted-foreground">Page {usagePageTokens.length}</p>
                            <div className="flex gap-2">
                              <Button variant="outline" size="sm" disabled={usagePageTokens.length === 1 || usageLoading}
                                onClick={() => setUsagePageTokens((tokens) => tokens.slice(0, -1))}>Previous</Button>
                              <Button variant="outline" size="sm" disabled={!usage.nextPageToken || usageLoading}
                                onClick={() => usage.nextPageToken && setUsagePageTokens((tokens) => [...tokens, usage.nextPageToken])}>Next</Button>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="account">
                <Card>
                  <CardHeader><CardTitle>Account details</CardTitle></CardHeader>
                  <CardContent className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                    <Detail label="Full name" value={fullName(details.user)} />
                    <Detail label="Email" value={details.user.email || 'Not set'} />
                    <Detail label="User ID" value={details.user.uid} mono />
                    <Detail label="Primary phone" value={details.phoneNumbers?.primary || details.user.phoneNumber || 'Not set'} />
                    <Detail label="Additional phone numbers" value={details.phoneNumbers?.aliases?.join(', ') || 'None'} />
                    <Detail label="Email verified" value={details.user.emailVerified ? 'Yes' : 'No'} />
                    <Detail label="Onboarding completed" value={details.user.profile.onboardingCompleted ? 'Yes' : 'No'} />
                    <Detail label="SMS opt-in" value={details.user.profile.smsOptIn ? 'Yes' : 'No'} />
                    <Detail label="Sign-in providers" value={details.user.providers.join(', ') || 'None'} />
                    <Detail label="Created" value={formatAdminDate(details.user.createdAt)} />
                    <Detail label="Last sign-in" value={formatAdminDate(details.user.lastSignInAt)} />
                    <Detail label="Last token refresh" value={formatAdminDate(details.user.lastRefreshAt)} />
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>
        )}
      </div>
    </main>
  )
}

function AdminUserBilling({ uid, summary, onUpdated }: {
  uid: string
  summary: BillingSummary
  onUpdated: (summary: BillingSummary) => void
}) {
  const isFree = summary.planId === 'free'
  const renewal = formatBillingDate(summary.renewsAt)
  const pendingDate = summary.pending ? formatBillingDate(summary.pending.effectiveAt) : null
  const statusVariant = summary.status === 'past_due' || summary.status === 'unpaid'
    ? 'destructive'
    : summary.status === 'active' || summary.status === 'trialing'
      ? 'secondary'
      : 'outline'

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-lg font-semibold text-foreground">{summary.plan.name}</p>
            <Badge variant={statusVariant}>{billingStatusLabel(summary.status)}</Badge>
            {summary.cancelAtPeriodEnd && <Badge variant="outline">Cancels at period end</Badge>}
            {summary.managedBy === 'admin' && <Badge variant="outline">Assigned by admin</Badge>}
            {summary.plan.hidden && <Badge variant="outline">Hidden package</Badge>}
          </div>
          <p className="flex flex-wrap items-baseline gap-x-1 text-sm text-muted-foreground">
            <PlanPrice plan={summary.plan} amountClassName="text-sm font-medium" />
            {!isFree && renewal ? <span>· {summary.cancelAtPeriodEnd ? 'Access until' : 'Renews'} {renewal}</span> : null}
          </p>
          {summary.plan.coupon ? <PlanCouponDetails coupon={summary.plan.coupon} /> : null}
        </div>
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span className="rounded-full border bg-background px-3 py-1.5">
            Plan ID {summary.planId}
          </span>
          <span className="rounded-full border bg-background px-3 py-1.5">
            Stripe customer {summary.hasStripeCustomer ? 'linked' : 'none'}
          </span>
        </div>
      </div>

      {summary.pending && pendingDate && (
        <p className="rounded-md bg-muted p-3 text-sm text-foreground">
          {summary.pending.planId === 'free'
            ? `Pending change to Free on ${pendingDate}.`
            : `Pending change to ${summary.pending.planId} on ${pendingDate}.`}
        </p>
      )}

      {summary.status === 'past_due' && (
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>Last payment failed. Plan access may be limited until billing is updated.</p>
        </div>
      )}

      {summary.overLimitKinds.length > 0 && (
        <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
          Over limit on {summary.overLimitKinds.length === 1 ? 'one meter' : `${summary.overLimitKinds.length} meters`} this period.
          Existing data is kept; new usage of those kinds is blocked until they are under the limit again.
        </p>
      )}

      <UserSubscriptionPanel uid={uid} summary={summary} onUpdated={onUpdated} />

      <div className="grid gap-3">
        <h3 className="text-sm font-medium text-foreground">Usage this period</h3>
        <UsageMeters usage={summary.usage} planId={summary.planId} />
      </div>
    </div>
  )
}

function StatCard({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <Card className="gap-0 py-4 shadow-none">
      <CardContent>
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>{label}</span>
          {icon && <span className="rounded-lg bg-muted p-2 text-foreground">{icon}</span>}
        </div>
        <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      </CardContent>
    </Card>
  )
}

function Detail({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 break-words text-sm ${mono ? 'font-mono' : ''}`}>{value}</p>
    </div>
  )
}

export default function AdminPage() {
  useAdminPreferences()
  const { uid, ticketId } = useParams()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [state, setState] = useState<AdminState>('checking')
  const [identity, setIdentity] = useState<AdminIdentity | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (cancelled) return
      if (!user) {
        setIdentity(null)
        setState('signed-out')
        return
      }

      setState('checking')
      try {
        const admin = await verifyAdmin(user)
        if (cancelled) return
        setIdentity(admin)
        setState(admin ? 'authorized' : 'denied')
      } catch (verificationError) {
        if (cancelled) return
        setError(
          verificationError instanceof Error
            ? verificationError.message
            : 'Unable to verify administrator access.'
        )
        setState('denied')
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setIsSubmitting(true)

    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      const admin = await verifyAdmin(credential.user)
      if (!admin) {
        await signOut(auth)
        setError('This account does not have administrator access.')
        setState('signed-out')
        return
      }

      await logSuccessfulLogin(credential.user, 'admin')
      setIdentity(admin)
      setState('authorized')
      setPassword('')
    } catch (loginError) {
      setError(getFirebaseAuthErrorMessage(loginError, 'sign-in'))
      setState(auth.currentUser ? 'denied' : 'signed-out')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleAdminSignOut = async () => {
    setError(null)
    await signOut(auth)
    setIdentity(null)
    setState('signed-out')
  }

  if (state === 'checking') {
    return (
      <main className="flex min-h-svh items-center justify-center bg-muted/30 p-6">
        <Spinner className="size-8" />
      </main>
    )
  }

  if (state === 'authorized' && identity) {
    if (ticketId) {
      return (
        <AdminTicketDetail
          ticketId={ticketId}
          identity={identity}
          onSignOut={handleAdminSignOut}
        />
      )
    }
    if (uid) {
      return <AdminUserDetail uid={uid} identity={identity} onSignOut={handleAdminSignOut} />
    }
    if (location.pathname.startsWith('/admin/users')) {
      return <AdminUsers identity={identity} onSignOut={handleAdminSignOut} />
    }
    if (location.pathname.startsWith('/admin/tickets')) {
      return <AdminTickets identity={identity} onSignOut={handleAdminSignOut} />
    }
    if (location.pathname.startsWith('/admin/packages')) {
      return <AdminPackages identity={identity} onSignOut={handleAdminSignOut} />
    }
    if (
      location.pathname.startsWith('/admin/coupons')
      || location.pathname.startsWith('/admin/promo-codes')
    ) {
      return <AdminCoupons identity={identity} onSignOut={handleAdminSignOut} />
    }
    if (location.pathname.startsWith('/admin/settings')) {
      return <AdminSettings identity={identity} onSignOut={handleAdminSignOut} />
    }
    return <AdminAnalytics identity={identity} onSignOut={handleAdminSignOut} />
  }

  if (state === 'denied' && auth.currentUser) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-muted/30 p-6">
        <Card className="w-full max-w-sm">
          <CardHeader className="text-center">
            <CardTitle>Administrator access required</CardTitle>
            <CardDescription>
              {auth.currentUser.email || 'This signed-in account'} is not an administrator.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <Button onClick={handleAdminSignOut}>Sign in with an admin account</Button>
            <Button asChild variant="ghost"><Link to="/">Return to Receiptly</Link></Button>
          </CardContent>
        </Card>
      </main>
    )
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/30 p-6 md:p-10">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <img src="/tabup-logo.svg" alt="Receiptly" className="mx-auto mb-3 size-12" />
          <CardTitle className="text-2xl">Tab Up Admin</CardTitle>
          <CardDescription>Sign in with an authorized administrator account.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label htmlFor="admin-email" className="text-sm font-medium">Email</label>
              <Input
                id="admin-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={isSubmitting}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="admin-password" className="text-sm font-medium">Password</label>
              <Input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={isSubmitting}
                required
              />
            </div>
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Verifying access…' : 'Sign in'}
            </Button>
          </form>
          <Button asChild variant="link" className="mt-3 w-full">
            <Link to="/auth/forgot-password?redirect=%2Fadmin">Forgot password?</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}
