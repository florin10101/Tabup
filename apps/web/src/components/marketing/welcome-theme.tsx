import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { WELCOME_THEME_COOKIE, type WelcomeTheme } from "@/lib/welcome-theme"

interface WelcomeThemeContextValue {
  theme: WelcomeTheme
  toggleTheme: () => void
}

const WelcomeThemeContext = createContext<WelcomeThemeContextValue | null>(null)

export function useWelcomeTheme() {
  const context = useContext(WelcomeThemeContext)
  if (!context) throw new Error("useWelcomeTheme must be used within WelcomeThemeShell")
  return context
}

/**
 * Scopes dark/light mode to the welcome page only. The `dark` class sits on the
 * page wrapper instead of <html>, so the signed-in app keeps its own theme. The
 * initial theme comes from the welcome-theme cookie when available.
 */
export function WelcomeThemeShell({ initialTheme, children }: { initialTheme: WelcomeTheme; children: ReactNode }) {
  const [theme, setTheme] = useState<WelcomeTheme>(initialTheme)

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next: WelcomeTheme = current === "dark" ? "light" : "dark"
      document.cookie = `${WELCOME_THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
      return next
    })
  }, [])

  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme])

  return (
    <WelcomeThemeContext.Provider value={value}>
      <main
        className={cn(
          "welcome-theme fixed inset-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-background text-foreground motion-safe:scroll-smooth",
          theme === "dark" ? "dark [color-scheme:dark]" : "[color-scheme:light]",
        )}
      >
        {children}
      </main>
    </WelcomeThemeContext.Provider>
  )
}
