"use client"

import useSWR from "swr"
import { format } from "date-fns"
import { auth } from "@/lib/firebase"
import { Skeleton } from "@/components/ui/skeleton"
import {
  ReceiptCardContent,
  ReceiptGroupChip,
  receiptThumbnailKind,
  RECEIPT_CARD_CLASSES,
} from "@/components/receipt-card-content"
import type { ReturnInfo } from "@/lib/receipt-schema"

const getImageUrl = (pathname: string) => `/api/receipts/file?pathname=${encodeURIComponent(pathname)}`

export interface ExpenseRecord {
  id: string
  return_info?: ReturnInfo | null
  image_pathname?: string | null
  thumbnail_url?: string | null
  vendor_name: string | null
  total_amount: number | null
  receipt_date: string | null
  group_id?: string | null
  created_at: string
  tags: string[] | null
  line_items?: unknown[] | null
}

interface ExpenseGroup {
  id: string
  name: string
  color: string
}

interface ExpenseSummaryProps {
  id: string
  onOpen: () => void
}

async function authedJson(url: string) {
  const token = await auth.currentUser?.getIdToken()
  if (!token) return null
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new Error("Failed to load")
  return response.json()
}

export async function fetchExpense([, id]: [string, string]): Promise<ExpenseRecord | null> {
  const data = await authedJson(`/api/receipts?id=${id}`)
  if (!data) return null
  return data.receipts?.[0] ?? data[0] ?? null
}

async function fetchGroups(): Promise<ExpenseGroup[]> {
  try {
    const data = await authedJson("/api/groups")
    return data?.groups ?? []
  } catch {
    return []
  }
}

function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split("T")[0].split("-").map(Number)
  return new Date(year, month - 1, day)
}

function formatDateLabel(value: string): string {
  const date = parseLocalDate(value)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return format(date, sameYear ? "MMM d" : "MMM d, yyyy")
}

const formatCurrency = (amount: number | null) =>
  amount === null
    ? "-"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount)

export function ExpenseSummary({ id, onOpen }: ExpenseSummaryProps) {
  const { data: expense, isLoading } = useSWR(["expense-summary", id], fetchExpense)
  const { data: groups } = useSWR("expense-groups", fetchGroups)

  if (isLoading) {
    return <Skeleton className="h-[78px] w-full rounded-xl" />
  }

  if (!expense) return null

  const group = groups?.find((g) => g.id === expense.group_id)

  return (
    <button
      type="button"
      aria-label={`Open original receipt from ${expense.vendor_name ?? "unknown vendor"}`}
      onClick={onOpen}
      className={`${RECEIPT_CARD_CLASSES} w-full cursor-pointer text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <ReceiptCardContent
        thumbnailKind={receiptThumbnailKind(expense.image_pathname, expense.tags)}
        previewUrl={expense.thumbnail_url}
        imageUrl={expense.image_pathname ? getImageUrl(expense.image_pathname) : null}
        title={expense.vendor_name || "Unknown"}
        dateLabel={formatDateLabel(expense.receipt_date ?? expense.created_at)}
        amountLabel={formatCurrency(expense.total_amount)}
        actions={
          <ReceiptGroupChip
            name={group?.name ?? null}
            color={group?.color}
            className="hidden sm:inline-flex"
          />
        }
      />
    </button>
  )
}
