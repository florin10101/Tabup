import { Link } from 'react-router-dom'
import { useGuide } from '@/components/help/guide-context'
import { setGuideReturn } from '@/lib/help/guide-return'

export function GuideLink({
  href,
  className,
  children,
}: {
  href: string
  className?: string
  children: React.ReactNode
}) {
  const guide = useGuide()

  function handleClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!guide) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    setGuideReturn(guide)
  }

  return (
    <Link to={href} className={className} onClick={handleClick}>
      {children}
    </Link>
  )
}
