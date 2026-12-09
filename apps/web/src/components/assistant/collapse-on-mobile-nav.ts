import type { AssistantController } from "@/lib/assistant/use-assistant"

/**
 * On mobile, the assistant chat is a fullscreen overlay (see AssistantShell),
 * so tapping a receipt/signal card inside it navigates "behind" the chat
 * where the user can't see the page they just opened. Collapsing the chat
 * on tap fixes that; on desktop the chat is a side rail next to the page
 * content, so it's left open there.
 *
 * Call from a card's `onClick` alongside its `<Link>` navigation.
 */
export function collapseAssistantOnMobileNav(assistant: AssistantController): void {
  if (typeof window === "undefined") return
  const isMobile = !window.matchMedia("(min-width: 768px)").matches
  if (isMobile && assistant.open) assistant.changeOpen(false)
}
