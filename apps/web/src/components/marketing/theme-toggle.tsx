import { Moon, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useWelcomeTheme } from "@/components/marketing/welcome-theme"

export function ThemeToggle() {
  const { theme, toggleTheme } = useWelcomeTheme()
  const isDark = theme === "dark"

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-9.5 min-h-0 min-w-0 rounded-full"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
    >
      {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  )
}
