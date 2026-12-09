import { Toaster } from "@/components/ui/sonner"

// In Vite React (no SSR), we can import Toaster directly - no dynamic import needed
export function ToasterProvider() {
  return <Toaster position="bottom-right" />
}
