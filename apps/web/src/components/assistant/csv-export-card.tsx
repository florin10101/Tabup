import { Download, FileSpreadsheet } from 'lucide-react'
import { formatAmount } from './receipt-utils'

interface CsvExportCardProps {
  filename: string
  rowCount: number
  truncated: boolean
  totalAcrossAllMatches: number
  csv: string
}

export function CsvExportCard({
  filename,
  rowCount,
  truncated,
  totalAcrossAllMatches,
  csv,
}: CsvExportCardProps) {
  function handleDownload() {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <FileSpreadsheet className="size-4" />
        </div>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium text-foreground">{filename}</span>
          <span className="text-xs text-muted-foreground">
            {rowCount} row{rowCount === 1 ? '' : 's'} · {formatAmount(totalAcrossAllMatches)} total
            {truncated ? ' · truncated to fit' : ''}
          </span>
        </div>
      </div>
      <button
        type="button"
        onClick={handleDownload}
        className="flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
      >
        <Download className="size-3.5" />
        Download CSV
      </button>
    </div>
  )
}
