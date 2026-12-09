import { Bell, FolderOpen, LifeBuoy, ReceiptText, Rocket, Search, Sparkles, User, type LucideIcon } from 'lucide-react'
import type { HelpCategoryId } from '@/lib/help/articles'

const ICONS: Record<HelpCategoryId, LucideIcon> = {
  'getting-started': Rocket,
  'adding-expenses': ReceiptText,
  'find-and-understand': Search,
  organize: FolderOpen,
  signals: Bell,
  assistant: Sparkles,
  account: User,
  troubleshooting: LifeBuoy,
}

export function CategoryIcon({ category, className }: { category: HelpCategoryId; className?: string }) {
  const Icon = ICONS[category]
  return <Icon className={className} aria-hidden="true" />
}
