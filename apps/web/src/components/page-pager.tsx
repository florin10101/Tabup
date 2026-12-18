import { ChevronLeft, ChevronRight } from 'lucide-react'
import { NativeSlot } from '@/components/native/native-slot'
import { Button } from '@/components/ui/button'

interface PagePagerProps {
  page: number
  count: number
  onChange: (page: number) => void
  /** When set, the previous/next buttons are published as native slots. */
  slotGroup?: string
}

/** "‹ 1 / 3 ›" control for expenses made of several photos. Renders nothing for a single page. */
export function PagePager({ page, count, onChange, slotGroup }: PagePagerProps) {
  if (count < 2) return null

  const previous = (
    <Button
      variant="ghost"
      size="icon"
      className="size-7 text-white hover:bg-white/20 hover:text-white"
      onClick={() => onChange(page - 1)}
      disabled={page <= 0}
      aria-label="Previous page"
    >
      <ChevronLeft className="size-3.5" />
    </Button>
  )
  const next = (
    <Button
      variant="ghost"
      size="icon"
      className="size-7 text-white hover:bg-white/20 hover:text-white"
      onClick={() => onChange(page + 1)}
      disabled={page >= count - 1}
      aria-label="Next page"
    >
      <ChevronRight className="size-3.5" />
    </Button>
  )

  return (
    <div className="flex items-center gap-0.5 border-r border-white/25 pr-1.5 mr-0.5">
      {slotGroup ? (
        <NativeSlot
          id={`${slotGroup}.previous`}
          group={slotGroup}
          order={0}
          label="Previous page"
          symbol="chevron.left"
          disabled={page <= 0}
          outline={false}
          onPress={() => onChange(page - 1)}
        >
          {previous}
        </NativeSlot>
      ) : (
        previous
      )}
      <span
        className="min-w-[2.5rem] text-center text-xs font-medium tabular-nums text-white"
        aria-live="polite"
      >
        {page + 1} / {count}
      </span>
      {slotGroup ? (
        <NativeSlot
          id={`${slotGroup}.next`}
          group={slotGroup}
          order={1}
          label="Next page"
          symbol="chevron.right"
          disabled={page >= count - 1}
          outline={false}
          onPress={() => onChange(page + 1)}
        >
          {next}
        </NativeSlot>
      ) : (
        next
      )}
    </div>
  )
}
