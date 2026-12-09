import { Store, DollarSign, AlertCircle, CheckCircle2, Info } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Spinner } from "@/components/ui/spinner"
import type { ReceiptData } from "@/lib/receipt-schema"

interface ReceiptResultsProps {
  data: ReceiptData
  onReset: () => void
  isSaving?: boolean
  isSaved?: boolean
}

function ConfidenceBadge({ confidence }: { confidence: ReceiptData["confidence"] }) {
  if (!confidence) return null

  const config = {
    high: {
      icon: CheckCircle2,
      label: "High Confidence",
      className: "bg-success/15 text-success",
    },
    medium: {
      icon: Info,
      label: "Medium Confidence",
      className: "bg-warning/15 text-warning",
    },
    low: {
      icon: AlertCircle,
      label: "Low Confidence",
      className: "bg-destructive/10 text-destructive",
    },
  }[confidence]

  const Icon = config.icon

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${config.className}`}
    >
      <Icon className="size-3.5" />
      {config.label}
    </span>
  )
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount)
}

export function ReceiptResults({ data, onReset, isSaving, isSaved }: ReceiptResultsProps) {
  const tags = data.tags || []
  const hasVendor = data.vendorName !== null
  const hasTotal = data.totalAmount !== null
  const hasAnyData = hasVendor || hasTotal

  return (
    <div className="flex flex-col gap-4">
      {data.confidence && (
        <div className="flex justify-center">
          <ConfidenceBadge confidence={data.confidence} />
        </div>
      )}

      {!hasAnyData ? (
        <Alert>
          <AlertCircle className="size-4" />
          <AlertDescription>
            Could not extract information from this expense. The image may be unclear or
            not contain recognizable expense data. Please try with a clearer image.
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card className={!hasVendor ? "opacity-60" : ""}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Store className="size-4" />
                Vendor
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-semibold">
                {hasVendor ? data.vendorName : "Not detected"}
              </p>
            </CardContent>
          </Card>

          <Card className={!hasTotal ? "opacity-60" : ""}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <DollarSign className="size-4" />
                Total Amount
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-semibold">
                {hasTotal ? formatCurrency(data.totalAmount!) : "Not detected"}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tags section */}
      {tags.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Categories (AI-Generated)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => (
                <div
                  key={tag}
                  className="inline-flex items-center rounded-full bg-blue-100 px-3 py-1 text-sm font-medium text-blue-800 dark:bg-blue-900/30 dark:text-blue-400"
                >
                  {tag}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Alert: low confidence */}
      {data.confidence === "low" && hasAnyData && (
        <Alert>
          <Info className="size-4" />
          <AlertDescription>
            The extracted values may be inaccurate. Consider uploading a clearer image
            for better results.
          </AlertDescription>
        </Alert>
      )}

      {/* Auto-save status */}
      {isSaving && (
        <Alert className="border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-400">
          <Spinner className="size-4" />
          <AlertDescription>
            Saving expense to history...
          </AlertDescription>
        </Alert>
      )}

      {isSaved && (
        <Alert className="border-success/30 bg-success/10 text-success">
          <CheckCircle2 className="size-4" />
          <AlertDescription>
            Expense saved successfully! View it in your history.
          </AlertDescription>
        </Alert>
      )}

      <Button onClick={onReset} variant="outline" className="w-full">
        Parse Another Expense
      </Button>
    </div>
  )
}
