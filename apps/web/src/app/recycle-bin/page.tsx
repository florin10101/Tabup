import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { format, parseISO } from 'date-fns'
import { RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { User } from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { loginPathFor } from '@/lib/safe-return-path'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  RECEIPT_CARD_CLASSES,
  ReceiptCardContent,
  receiptThumbnailKind,
} from '@/components/receipt-card-content'
import { revalidateMonitors } from '@/lib/monitors/use-monitors'
import { SettingsHeader } from '@/components/settings/settings-header'
import { useScrollEdges } from '@/hooks/use-scroll-edges'
import { cn } from '@/lib/utils'

interface TrashReceipt {
  id: string
  vendor_name: string | null
  total_amount: number | null
  tags: string[]
  image_pathname: string | null
  thumbnail_url?: string | null
  receipt_date: string | null
  created_at: string
  deleted_at: string | null
  days_until_permanent_delete?: number
  source?: string | null
  has_email_html?: boolean
}

const getImageUrl = (pathname: string) =>
  `/api/receipts/file?pathname=${encodeURIComponent(pathname)}`

async function authHeaders() {
  const user = auth.currentUser
  if (!user) throw new Error('Not signed in')
  const token = await user.getIdToken()
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

export default function RecycleBinPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [user, setUser] = useState<User | null>(null)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true)
  const [purgeTarget, setPurgeTarget] = useState<TrashReceipt | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const scrollEdges = useScrollEdges()

  const returnTo = `${location.pathname}${location.search}${location.hash}`

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((firebaseUser) => {
      setUser(firebaseUser)
      setIsCheckingAuth(false)
      if (!firebaseUser) navigate(loginPathFor(returnTo), { replace: true })
    })
    return unsubscribe
  }, [navigate, returnTo])

  const fetcher = useCallback(async (url: string) => {
    const headers = await authHeaders()
    const response = await fetch(url, { headers })
    if (!response.ok) throw new Error('Failed to load recently deleted expenses')
    const data = await response.json()
    return {
      receipts: (data.receipts || []) as TrashReceipt[],
      retentionDays: (data.retention_days as number | undefined) ?? 15,
    }
  }, [])

  const { data, mutate, isLoading } = useSWR(
    !isCheckingAuth && user ? '/api/receipts?trash=1&sortBy=deleted_at&sortOrder=desc' : null,
    fetcher,
    { revalidateOnFocus: true }
  )

  const receipts = data?.receipts || []
  const retentionDays = data?.retentionDays ?? 15

  const formatCurrency = (amount: number | null) => {
    if (amount == null) return '—'
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
  }

  const formatDeletedLabel = (receipt: TrashReceipt) => {
    if (!receipt.deleted_at) return 'Deleted'
    try {
      const deleted = format(parseISO(receipt.deleted_at), 'MMM d, yyyy')
      const daysLeft = receipt.days_until_permanent_delete
      if (typeof daysLeft === 'number') {
        if (daysLeft <= 0) return `Deleted ${deleted} · removing soon`
        return `Deleted ${deleted} · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left`
      }
      return `Deleted ${deleted}`
    } catch {
      return 'Deleted'
    }
  }

  const handleRestore = async (receipt: TrashReceipt) => {
    setBusyId(receipt.id)
    try {
      const headers = await authHeaders()
      const response = await fetch('/api/receipts/restore', {
        method: 'POST',
        headers,
        body: JSON.stringify({ id: receipt.id }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error || 'Failed to restore')
      }
      await mutate(
        (current) =>
          current
            ? { ...current, receipts: current.receipts.filter((r) => r.id !== receipt.id) }
            : current,
        { revalidate: false }
      )
      revalidateMonitors()
      toast.success('Expense restored')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to restore')
    } finally {
      setBusyId(null)
    }
  }

  const handlePurge = async () => {
    if (!purgeTarget) return
    setBusyId(purgeTarget.id)
    try {
      const headers = await authHeaders()
      const response = await fetch('/api/receipts/purge', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ id: purgeTarget.id }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error || 'Failed to delete permanently')
      }
      const id = purgeTarget.id
      setPurgeTarget(null)
      await mutate(
        (current) =>
          current
            ? { ...current, receipts: current.receipts.filter((r) => r.id !== id) }
            : current,
        { revalidate: false }
      )
      toast.success('Expense permanently deleted')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete permanently')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-background">
      <SettingsHeader
        title="Recently Deleted"
        backHref="/settings"
        backLabel="Back to settings"
        scrolled={scrollEdges.top}
      />
      <div ref={scrollEdges.ref} onScroll={scrollEdges.onScroll} className="flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-3xl px-4 pb-6 pt-4 md:pb-4">
          <p className="mb-6 text-sm text-muted-foreground">
            Deleted expenses stay here for {retentionDays} days, then are removed permanently.
          </p>

          {isCheckingAuth || isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner className="size-6" />
            </div>
          ) : receipts.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-muted">
                <Trash2 className="size-5 text-muted-foreground" />
              </div>
              <p className="text-sm font-medium text-foreground">Nothing recently deleted</p>
              <p className="text-sm text-muted-foreground">Deleted expenses will appear here.</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {receipts.map((receipt) => {
                const busy = busyId === receipt.id
                const kind = receiptThumbnailKind(receipt.image_pathname, receipt.tags)
                const imageUrl =
                  kind === 'image' && receipt.image_pathname
                    ? getImageUrl(receipt.image_pathname)
                    : null
                return (
                  <li key={receipt.id} className={cn(RECEIPT_CARD_CLASSES, 'relative')}>
                    <ReceiptCardContent
                      thumbnailKind={kind}
                      previewUrl={receipt.thumbnail_url}
                      imageUrl={imageUrl}
                      title={receipt.vendor_name || 'Unknown'}
                      dateLabel={formatDeletedLabel(receipt)}
                      amountLabel={formatCurrency(receipt.total_amount)}
                      trailing={
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            disabled={busy}
                            onClick={() => handleRestore(receipt)}
                            title="Restore"
                            aria-label="Restore expense"
                          >
                            {busy && !purgeTarget ? (
                              <Spinner className="size-3.5" />
                            ) : (
                              <RotateCcw className="size-3.5" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            disabled={busy}
                            onClick={() => setPurgeTarget(receipt)}
                            title="Delete permanently"
                            aria-label="Delete permanently"
                          >
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        </div>
                      }
                    />
                    {/* Always-visible actions on mobile (trailing is desktop hover-only). */}
                    <div className="flex items-center gap-1 md:hidden">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        disabled={busy}
                        onClick={() => handleRestore(receipt)}
                        aria-label="Restore expense"
                      >
                        {busy && !purgeTarget ? (
                          <Spinner className="size-3.5" />
                        ) : (
                          <RotateCcw className="size-3.5" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        disabled={busy}
                        onClick={() => setPurgeTarget(receipt)}
                        aria-label="Delete permanently"
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <AlertDialog open={!!purgeTarget} onOpenChange={() => setPurgeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the expense from{' '}
              {purgeTarget?.vendor_name || 'Unknown'}. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!busyId}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handlePurge}
              disabled={!!busyId}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busyId ? <Spinner className="mr-2 size-4" /> : null}
              Delete permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}
