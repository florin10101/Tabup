import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { formatAmount, formatCardDay, receiptFileUrl, type AssistantReceipt } from './receipt-utils'
import {
  ReceiptCardContent,
  ReceiptGroupChip,
  receiptThumbnailKind,
  RECEIPT_CARD_CLASSES,
} from '@/components/receipt-card-content'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'

function ReceiptResultCard({ receipt }: { receipt: AssistantReceipt }) {
  const { assistant } = useAssistantContext()
  const path = receipt.filePath
  const imageUrl = path ? receiptFileUrl(path) : null
  const kind = receiptThumbnailKind(path, receipt.tags)

  return (
    <Link
      to={`/receipt/${receipt.id}`}
      onClick={() => assistant.changeOpen(false)}
      className={`${RECEIPT_CARD_CLASSES} cursor-pointer transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <ReceiptCardContent
        thumbnailKind={kind}
        imageUrl={imageUrl}
        previewUrl={receipt.thumbnailUrl}
        title={receipt.vendor}
        dateLabel={formatCardDay(receipt.date)}
        detailLabel={
          receipt.sampleItems.length > 0
            ? `${receipt.sampleItems.slice(0, 3).join(', ')}${
                receipt.itemCount > 3 ? ` +${receipt.itemCount - 3}` : ''
              }`
            : null
        }
        amountLabel={formatAmount(receipt.total)}
        actions={
          receipt.group ? (
            <ReceiptGroupChip name={receipt.group} color={receipt.groupColor} className="hidden sm:inline-flex" />
          ) : null
        }
      />
    </Link>
  )
}

export function ReceiptResultCards({
  receipts,
  title,
}: {
  receipts: AssistantReceipt[]
  title?: string | null
}) {
  if (receipts.length === 0) return null

  return (
    <div className="flex flex-col gap-2">
      {title && (
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <FileText className="size-3.5" />
          <span>{title}</span>
        </div>
      )}
      {receipts.map((receipt) => (
        <ReceiptResultCard key={receipt.id} receipt={receipt} />
      ))}
    </div>
  )
}
