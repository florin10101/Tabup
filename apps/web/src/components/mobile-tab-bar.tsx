
import { Camera, Clock, Plus } from "lucide-react"

interface MobileTabBarProps {
  activeTab: "camera" | "history"
  onTabChange: (tab: "camera" | "history") => void
  onAddManually: () => void
}

export function MobileTabBar({ activeTab, onTabChange, onAddManually }: MobileTabBarProps) {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 flex justify-center pb-[max(1.5rem,env(safe-area-inset-bottom))] pointer-events-none md:hidden">
      <div className="flex items-center gap-3 rounded-full border border-border bg-background/95 backdrop-blur-sm shadow-lg px-2 py-2 pointer-events-auto">
        <button
          onClick={() => onTabChange("camera")}
          className={`flex items-center justify-center rounded-full min-w-11 min-h-11 p-2.5 transition-all ${
            activeTab === "camera"
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          }`}
          aria-label="Camera"
        >
          <Camera className="size-5" />
        </button>
        <button
          onClick={() => onTabChange("history")}
          className={`flex items-center justify-center rounded-full min-w-11 min-h-11 p-2.5 transition-all ${
            activeTab === "history"
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          }`}
          aria-label="Activity"
        >
          <Clock className="size-5" />
        </button>
        <button
          onClick={onAddManually}
          className="flex items-center justify-center rounded-full min-w-11 min-h-11 p-2.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-all"
          aria-label="Add manually"
        >
          <Plus className="size-5" />
        </button>
      </div>
    </div>
  )
}
