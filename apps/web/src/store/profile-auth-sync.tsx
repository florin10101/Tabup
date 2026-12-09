import { useEffect } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { useStoreActions } from '@/store'

/** Keeps the easy-peasy profile slice in sync with Firebase auth. */
export function ProfileAuthSync() {
  const setFromAuth = useStoreActions((actions) => actions.profile.setFromAuth)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFromAuth(user ? { uid: user.uid, email: user.email } : null)
    })
    return unsubscribe
  }, [setFromAuth])

  return null
}
