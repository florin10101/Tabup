import { useEffect, useId, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { LogIn, Menu, Moon, Rocket, Sun, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useWelcomeTheme } from "@/components/marketing/welcome-theme"
import { cn } from "@/lib/utils"

/**
 * Landing-page mobile nav. Implemented without Radix DropdownMenu/Floating UI:
 * AssistantShell nests overflow-hidden ancestors around the welcome page, which
 * leaves Popper stuck at translate(0,-200%) so the menu never appears.
 */
export function MobileMenu() {
  const { theme, toggleTheme } = useWelcomeTheme()
  const isDark = theme === "dark"
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }

    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-9.5 min-h-0 min-w-0 rounded-full"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </Button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Menu"
          // Match the header pill: page padding is 0.75rem, then 0.75rem below the 3.5rem bar.
          className={cn(
            "fixed inset-x-3 z-50 rounded-4xl border bg-popover p-2 text-popover-foreground shadow-md",
            "top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem+0.75rem)]",
            isDark && "dark [color-scheme:dark]",
          )}
        >
          <Link
            role="menuitem"
            to="/auth/sign-up"
            className="flex min-h-12 items-center gap-2 rounded-full px-4 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpen(false)}
          >
            <Rocket aria-hidden="true" className="size-4 shrink-0" />
            Get started
          </Link>
          <Link
            role="menuitem"
            to="/auth/login"
            className="flex min-h-12 items-center gap-2 rounded-full px-4 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpen(false)}
          >
            <LogIn aria-hidden="true" className="size-4 shrink-0" />
            Log in
          </Link>
          <div className="mx-4 my-1 h-px bg-border" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="flex min-h-12 w-full items-center gap-2 rounded-full px-4 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              toggleTheme()
              setOpen(false)
            }}
          >
            {isDark ? <Sun aria-hidden="true" className="size-4 shrink-0" /> : <Moon aria-hidden="true" className="size-4 shrink-0" />}
            {isDark ? "Light mode" : "Dark mode"}
          </button>
        </div>
      ) : null}
    </div>
  )
}
