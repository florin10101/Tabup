import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'

export function AskAssistantButton({
  variant,
  label = 'Ask the assistant',
  prompt,
}: {
  variant: 'icon' | 'primary' | 'outline'
  label?: string
  prompt?: string
}) {
  const { assistant, isAuthed } = useAssistantContext()

  function open() {
    if (prompt) {
      assistant.submit(prompt)
      return
    }
    assistant.changeOpen(true)
    window.setTimeout(() => assistant.textareaRef.current?.focus(), 350)
  }

  if (!isAuthed) {
    if (variant === 'icon') return null
    return (
      <Button variant="outline" asChild>
        <Link to="/auth/login">Sign in to ask the assistant</Link>
      </Button>
    )
  }

  if (variant === 'icon') {
    return (
      <Button variant="ghost" size="icon" onClick={open} aria-label={label} title={label}>
        <Sparkles className="size-4" />
      </Button>
    )
  }

  return (
    <Button variant={variant === 'primary' ? 'default' : 'outline'} onClick={open}>
      <Sparkles className="size-4" />
      {label}
    </Button>
  )
}
