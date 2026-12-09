import { useEffect, useRef } from 'react'
import { AlertCircle, Loader2, RotateCw, Sparkles } from 'lucide-react'
import { emitLimitReached, isLimitReachedPayload } from '@/lib/billing/limit-events'
import type { LimitReachedPayload } from '@/lib/billing/plans'
import { AssistantMessage } from './assistant-message'
import type { AssistantChatMessage } from '@/lib/assistant/types'

export function AssistantTranscript({
  messages,
  status,
  error,
  onRetry,
}: {
  messages: AssistantChatMessage[]
  status: 'submitted' | 'ready' | 'error'
  error?: Error
  onRetry: () => void
}) {
  const endRef = useRef<HTMLDivElement>(null)
  const limitPayload: LimitReachedPayload | null =
    error && 'limit' in error && isLimitReachedPayload((error as Error & { limit?: unknown }).limit)
      ? (error as Error & { limit: LimitReachedPayload }).limit
      : null

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messages, status])

  return (
    <div className="flex flex-col gap-5 px-4 py-4">
      {messages.map((message) => (
        <AssistantMessage key={message.id} message={message} />
      ))}

      {status === 'submitted' && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          <span>Thinking</span>
        </div>
      )}

      {error && limitPayload && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/40 p-3">
          <p className="text-pretty text-xs text-foreground">{limitPayload.message}</p>
          <button
            type="button"
            onClick={() => emitLimitReached(limitPayload)}
            className="flex w-fit items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Sparkles className="size-3" />
            {limitPayload.nextPlanId ? 'See upgrade options' : 'View plans'}
          </button>
        </div>
      )}

      {error && !limitPayload && (
        <div className="flex flex-col gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3">
          <div className="flex items-start gap-2 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span className="text-pretty">{error.message || 'Something went wrong.'}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="flex w-fit items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <RotateCw className="size-3" />
            Try again
          </button>
        </div>
      )}

      <div ref={endRef} />
    </div>
  )
}
