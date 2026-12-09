import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useStoreActions, useStoreState } from '@/store'

function isExemptPath(path: string) {
  return (
    path.startsWith('/welcome') ||
    path.startsWith('/auth') ||
    path.startsWith('/onboarding') ||
    path.startsWith('/admin')
  )
}

/**
 * Loads Profile-page data once after the user is in the main app
 * (past auth/onboarding). Profile Settings then reuses this snapshot.
 */
export function ProfileDataLoader() {
  const { pathname } = useLocation()
  const uid = useStoreState((state) => state.profile.data?.uid)
  const status = useStoreState((state) => state.profile.status)
  const load = useStoreActions((actions) => actions.profile.load)

  useEffect(() => {
    if (isExemptPath(pathname)) return
    if (!uid) return
    if (status === 'ready' || status === 'loading') return
    void load()
  }, [pathname, uid, status, load])

  return null
}
