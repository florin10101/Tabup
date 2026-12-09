
import { useEffect, useRef, useCallback } from "react"
import { auth } from "@/lib/firebase"
import { useNavigate } from "react-router-dom";

const INACTIVITY_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000 // 7 days
const STORAGE_KEY = "sb-last-activity"
const CHECK_INTERVAL_MS = 60 * 1000 // check every minute
const INITIAL_CHECK_DELAY_MS = 2000 // delay first check to let auth initialize

/**
 * Tracks user activity and signs them out after INACTIVITY_TIMEOUT_MS of
 * inactivity. The last-activity timestamp is written to localStorage so the
 * check works correctly across tabs and page reloads.
 */
export function useInactivityLogout() {
  const navigate = useNavigate()
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const initialCheckRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const recordActivity = useCallback(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, Date.now().toString())
    }
  }, [])

  const checkInactivity = useCallback(async () => {
    if (typeof window === "undefined") return
    
    // Don't check if user isn't logged in
    const user = auth.currentUser
    if (!user) return
    
    const storedValue = localStorage.getItem(STORAGE_KEY)
    // If no activity recorded yet, initialize it now and skip this check
    if (!storedValue) {
      localStorage.setItem(STORAGE_KEY, Date.now().toString())
      return
    }
    
    const lastActivity = parseInt(storedValue, 10)
    // Guard against NaN or invalid values
    if (isNaN(lastActivity) || lastActivity <= 0) {
      localStorage.setItem(STORAGE_KEY, Date.now().toString())
      return
    }
    
    const elapsed = Date.now() - lastActivity
    if (elapsed >= INACTIVITY_TIMEOUT_MS) {
      await auth.signOut()
      navigate("/auth/login")
    }
  }, [navigate])

  useEffect(() => {
    // Always stamp activity on mount. A stale value left from a previous visit
    // (or from before a fresh login) would otherwise sign the user out within
    // INITIAL_CHECK_DELAY_MS even though they just authenticated.
    recordActivity()

    const events = ["mousemove", "keydown", "click", "touchstart", "scroll"] as const
    events.forEach((e) => window.addEventListener(e, recordActivity, { passive: true }))

    // Delay the first inactivity check to allow auth to initialize
    // This prevents race conditions where the check runs before the user is verified
    initialCheckRef.current = setTimeout(() => {
      checkInactivity()
      intervalRef.current = setInterval(checkInactivity, CHECK_INTERVAL_MS)
    }, INITIAL_CHECK_DELAY_MS)

    return () => {
      events.forEach((e) => window.removeEventListener(e, recordActivity))
      if (initialCheckRef.current) clearTimeout(initialCheckRef.current)
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [recordActivity, checkInactivity])
}
