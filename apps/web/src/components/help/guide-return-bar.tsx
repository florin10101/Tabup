import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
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
      <div className="pointer-events-auto flex w-full max-w-xs items-center justify-between gap-2 rounded-full border bg-background/95 p-1.5 shadow-lg backdrop-blur">
        <Button variant="ghost" size="sm" className="rounded-full" onClick={() => navigate(guide.href)}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to guide
        </Button>
        <Button variant="ghost" size="icon" className="size-8 rounded-full" onClick={clearGuideReturn} aria-label="Dismiss guide">
          <X className="size-4" />
        </Button>
      </div>
    </div>
  )
}
