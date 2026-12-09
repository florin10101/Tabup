import { createContext, useContext, useMemo } from 'react'
import type { GuideReturn } from '@/lib/help/guide-return'

const GuideContext = createContext<GuideReturn | null>(null)

export function GuideProvider({ href, title, children }: GuideReturn & { children: React.ReactNode }) {
  const value = useMemo(() => ({ href, title }), [href, title])
  return <GuideContext.Provider value={value}>{children}</GuideContext.Provider>
}

export function useGuide() {
  return useContext(GuideContext)
}
