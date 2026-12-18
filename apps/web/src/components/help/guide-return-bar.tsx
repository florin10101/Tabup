import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { NativeSlot, NativeSlotGroup } from '@/components/native/native-slot'
import { Button } from '@/components/ui/button'
import { clearGuideReturn, useGuideReturn } from '@/lib/help/guide-return'

export function GuideReturnBar() {
  const guide = useGuideReturn()
  const location = useLocation()
  const navigate = useNavigate()
  const pathname = location.pathname
  const inHelp = pathname.startsWith('/help')
  const guideRef = useRef(guide)
  const previousPathRef = useRef<string | null>(null)

  useEffect(() => {
    guideRef.current = guide
  }, [guide])

  useEffect(() => {
    const previousPath = previousPathRef.current
    previousPathRef.current = pathname
    const arrivedInHelp = inHelp && (previousPath === null || !previousPath.startsWith('/help'))
    if (arrivedInHelp && guideRef.current) clearGuideReturn()
  }, [pathname, inHelp])

  if (!guide || inHelp) return null

  return (
    <div
      role="region"
      aria-label="Guide in progress"
      className="pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-[60] flex justify-center px-4 md:bottom-6"
    >
      <NativeSlotGroup id="guide.bar" group="guide.bar" className="pointer-events-auto flex w-full max-w-xs items-center justify-between gap-2 rounded-full border bg-background/95 p-1.5 shadow-lg backdrop-blur">
        <NativeSlot id="guide.back" group="guide.bar" order={0} label="Back to guide" symbol="chevron.left" onPress={() => navigate(guide.href)}>
          <Button variant="ghost" size="sm" className="rounded-full" onClick={() => navigate(guide.href)}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to guide
          </Button>
        </NativeSlot>
        <NativeSlot id="guide.dismiss" group="guide.bar" order={1} label="Dismiss guide" symbol="xmark" onPress={clearGuideReturn}>
          <Button variant="ghost" size="icon" className="size-8 rounded-full" onClick={clearGuideReturn} aria-label="Dismiss guide">
            <X className="size-4" />
          </Button>
        </NativeSlot>
      </NativeSlotGroup>
    </div>
  )
}
