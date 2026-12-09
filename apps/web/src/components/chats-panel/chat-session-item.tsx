import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, LifeBuoy, MessageCircle, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ChatSessionRow } from '@/lib/assistant/types'

function timeAgo(dateString: string): string {
  const diffMs = Date.now() - new Date(dateString).getTime()
  const minutes = Math.round(diffMs / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  return `${days}d ago`
}

interface ChatSessionItemProps {
  session: ChatSessionRow
  onClick?: () => void
  /** Called once the user swipes past the delete threshold (mobile) or
   * clicks the trash button (desktop) - the caller owns the confirmation
   * dialog and the actual delete request. */
  onDeleteRequest: () => void
  /** Whether this row is the one currently awaiting delete confirmation -
   * used to hold the swipe position open and block further gestures. */
  pendingDelete: boolean
}

/**
 * A saved chat/alert row. Swipe-to-delete on mobile, hover trash on desktop.
 */
export function ChatSessionItem({ session, onClick, onDeleteRequest, pendingDelete }: ChatSessionItemProps) {
  const isAlert = session.kind === 'alert'

  const [swipeX, setSwipeX] = useState(0)
  const [isAnimating, setIsAnimating] = useState(false)
  const [isPendingDelete, setIsPendingDelete] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const touchStartX = useRef(0)
  const touchStartY = useRef(0)
  // null = undecided, true = horizontal swipe, false = vertical scroll
  const gestureDirection = useRef<boolean | null>(null)
  const didSwipe = useRef(false)
  const currentSwipeX = useRef(0)

  const DIRECTION_LOCK_PX = 6
  const ANGLE_RATIO = 1.5
  const DELETE_RATIO = 0.5
  const MAX_RATIO = 0.6

  // Reset swipe when delete is cancelled elsewhere (dialog dismissed)
  useEffect(() => {
    if (!pendingDelete && isPendingDelete) {
      setIsAnimating(true)
      setSwipeX(0)
      currentSwipeX.current = 0
      setIsPendingDelete(false)
    }
  }, [pendingDelete, isPendingDelete])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const onTouchStart = (e: TouchEvent) => {
      if (isPendingDelete) return
      touchStartX.current = e.touches[0].clientX
      touchStartY.current = e.touches[0].clientY
      gestureDirection.current = null
      didSwipe.current = false
      currentSwipeX.current = 0
      setIsAnimating(false)
    }

    const onTouchMove = (e: TouchEvent) => {
      if (isPendingDelete) return
      const dx = e.touches[0].clientX - touchStartX.current
      const dy = e.touches[0].clientY - touchStartY.current

      if (gestureDirection.current === null) {
        const distance = Math.sqrt(dx * dx + dy * dy)
        if (distance < DIRECTION_LOCK_PX) return
        gestureDirection.current = Math.abs(dx) > Math.abs(dy) * ANGLE_RATIO
      }

      if (!gestureDirection.current) return

      e.preventDefault()

      if (dx < 0) {
        const cardWidth = el.offsetWidth
        const maxSwipe = cardWidth * MAX_RATIO
        const clamped = Math.max(dx, -maxSwipe)
        currentSwipeX.current = clamped
        setSwipeX(clamped)
        didSwipe.current = true
      }
    }

    const onTouchEnd = () => {
      if (isPendingDelete) return
      if (!gestureDirection.current) return

      const cardWidth = containerRef.current?.offsetWidth ?? 300
      const deleteThreshold = cardWidth * DELETE_RATIO
      const finalSwipeX = Math.abs(currentSwipeX.current)

      setIsAnimating(true)

      if (finalSwipeX >= deleteThreshold) {
        const holdPosition = -cardWidth * DELETE_RATIO
        setSwipeX(holdPosition)
        currentSwipeX.current = holdPosition
        setIsPendingDelete(true)
        onDeleteRequest()
        setTimeout(() => {
          didSwipe.current = false
        }, 100)
      } else {
        setSwipeX(0)
        currentSwipeX.current = 0
        setTimeout(() => {
          didSwipe.current = false
        }, 100)
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: true })

    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
  }, [onDeleteRequest, isPendingDelete])

  const handleClick = () => {
    if (!didSwipe.current && !isPendingDelete) onClick?.()
  }

  const absSwipeX = Math.abs(swipeX)
  const cardWidth = containerRef.current?.offsetWidth ?? 300
  const pastThreshold = absSwipeX >= cardWidth * DELETE_RATIO

  return (
    <div className="relative overflow-hidden rounded-lg">
      {absSwipeX > 0 && (
        <div
          className={cn(
            'absolute inset-0 flex items-center justify-end rounded-lg pr-4 transition-colors duration-100 md:hidden',
            pastThreshold ? 'bg-destructive' : 'bg-destructive/70',
          )}
        >
          <Trash2 className={cn('size-4 text-white transition-transform duration-100', pastThreshold && 'scale-110')} />
        </div>
      )}

      <div
        ref={containerRef}
        role="button"
        tabIndex={0}
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') handleClick()
        }}
        className={cn(
          'group flex w-full cursor-pointer items-center gap-3 rounded-lg border bg-card py-2 pl-2 pr-4 text-left transition-colors hover:bg-accent',
          session.unread && 'bg-accent/40',
        )}
        style={{
          transform: absSwipeX > 0 ? `translateX(${swipeX}px)` : 'translateX(0)',
          transition: isAnimating ? 'transform 0.25s cubic-bezier(0.25, 1, 0.5, 1)' : 'none',
          willChange: 'transform',
        }}
      >
        <div
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-full',
            isAlert
              ? 'text-amber-600 bg-amber-500/15 dark:text-warning dark:bg-warning/15'
              : 'bg-muted text-muted-foreground',
          )}
        >
          {isAlert ? (
            <AlertTriangle className="size-4" />
          ) : session.kind === 'support' ? (
            <LifeBuoy className="size-4" />
          ) : (
            <MessageCircle className="size-4" />
          )}
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-foreground">{session.title}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(session.last_message_at)}</span>
        </div>
        {session.unread && <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
        <div
          className="pointer-events-none absolute inset-y-0 right-0 hidden w-16 items-center justify-end rounded-r-lg bg-gradient-to-l from-accent via-accent to-transparent opacity-0 transition-opacity group-hover:opacity-100 md:flex"
          aria-hidden="true"
        >
          <Button
            variant="trash"
            size="icon"
            onClick={(e) => {
              e.stopPropagation()
              onDeleteRequest()
            }}
            className="pointer-events-auto mr-2 size-7 shrink-0"
            aria-label="Delete chat"
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  )
}
