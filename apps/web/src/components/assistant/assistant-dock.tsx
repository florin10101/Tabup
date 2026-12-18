import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUp, BookOpen, FileText, Paperclip, Plus, Square, X } from 'lucide-react'
import { AssistantTranscript } from './assistant-chat'
import { collapseAssistantOnMobileNav } from './collapse-on-mobile-nav'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { PdfThumbnail } from '@/components/pdf-thumbnail'
import { ACCEPTED_FILE_TYPES } from '@/lib/receipt-schema'
import { useContextualSuggestions } from '@/lib/assistant/use-contextual-suggestions'
import type { AssistantController } from '@/lib/assistant/use-assistant'
import type { AssistantPageContext } from '@/lib/assistant/types'

const MAX_SUGGESTIONS = 3

/** The empty-state suggestion chips and composer placeholder change with where
 * the assistant was opened from, so it reads as guidance for that screen
 * rather than a generic search box. The placeholder carries the guidance, so
 * keep it under 80 characters so it fits the two-line composer. Examples are
 * capped at three and kept broad enough to apply to any user. */
function getAssistantCopy(pageContext: AssistantPageContext): {
  suggestions: string[]
  placeholder: string
} {
  const copy = buildAssistantCopy(pageContext)
  return { ...copy, suggestions: copy.suggestions.slice(0, MAX_SUGGESTIONS) }
}

function buildAssistantCopy(pageContext: AssistantPageContext): {
  suggestions: string[]
  placeholder: string
} {
  switch (pageContext.type) {
    case 'signals':
      return {
        suggestions: [
          'Alert me when I overspend in a category',
          'Let me know when a subscription renews',
          'Remind me before a return window closes',
        ],
        placeholder: 'Describe what you want to organize, track, or get alerts for…',
      }
    case 'signal':
      return {
        suggestions: [
          'How close am I to triggering this?',
          'Change the threshold on this signal',
          'Delete this signal',
        ],
        placeholder: 'Ask a question or request changes to this signal…',
      }
    case 'receipt':
      return {
        suggestions: [
          'What did I buy here?',
          'Is this a duplicate of another receipt?',
          'Change the category for this receipt',
        ],
        placeholder: 'Ask a question about this expense…',
      }
    case 'settings':
      return {
        suggestions: [
          'How do I forward receipts by email?',
          'How do I text in a receipt?',
          'How do I export my data?',
        ],
        placeholder: 'Ask anything…',
      }
    case 'help':
      return pageContext.slug
        ? {
            suggestions: [
              'Walk me through this step by step',
              'What does this mean?',
              "Something isn't working. What should I check?",
            ],
            placeholder: 'Ask anything…',
          }
        : {
            suggestions: [
              'How do I forward receipts by email?',
              'How do I set a budget alert?',
              'How do I export my receipts?',
            ],
            placeholder: 'Describe what you need help with…',
          }
    case 'ticket':
      return {
        suggestions: [
          'What happens next with this ticket?',
          'Can you check if this is still happening?',
          'I want to add more details',
        ],
        placeholder: 'Ask anything…',
      }
    case 'support':
      return {
        suggestions: [
          "A receipt didn't import",
          "Forwarding by email or text isn't working",
          "My signal didn't trigger",
        ],
        placeholder: 'Describe the problem…',
      }
    case 'home':
    default:
      return {
        suggestions: [
          'How much did I spend last month?',
          'What was my biggest expense this quarter?',
          'Show me my receipts from last week',
        ],
        placeholder: 'Ask about your spending, add expenses, or anything else…',
      }
  }
}

// ─── Shared pill / composer ───────────────────────────────────────────────────
export function AssistantPill({
  assistant,
  className,
  nativeSlots = false,
}: {
  assistant: AssistantController
  className?: string
  /** Publish the composer controls to the native iOS shell. Only the mobile dock sets this. */
  nativeSlots?: boolean
}) {
  const {
    input,
    setInput,
    textareaRef,
    busy,
    stop,
    submit,
    pageContext,
    attachments,
    attachmentError,
    addAttachments,
    removeAttachment,
  } = assistant
  const { placeholder } = getAssistantCopy(pageContext)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isDraggingOver, setIsDraggingOver] = useState(false)
  const dragCounterRef = useRef(0)

  useEffect(() => {
    textareaRef.current?.focus({ preventScroll: true })
  }, [textareaRef])

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    function onTouchStart(event: TouchEvent) {
      if (!textarea || document.activeElement === textarea) return
      event.preventDefault()
      textarea.focus({ preventScroll: true })
    }
    textarea.addEventListener('touchstart', onTouchStart, { passive: false })
    return () => textarea.removeEventListener('touchstart', onTouchStart)
  }, [textareaRef])

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    if (!e.dataTransfer.types.includes('Files')) return
    dragCounterRef.current += 1
    setIsDraggingOver(true)
  }, [])
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
  }, [])
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
    if (dragCounterRef.current === 0) setIsDraggingOver(false)
  }, [])
  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      dragCounterRef.current = 0
      setIsDraggingOver(false)
      if (e.dataTransfer.files.length > 0) addAttachments(e.dataTransfer.files)
    },
    [addAttachments],
  )

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit(input)
      }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative flex flex-1 flex-col gap-2 ${className ?? ''}`}
    >
      {isDraggingOver && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[18px] border-2 border-dashed border-primary bg-background">
          <p className="text-sm font-medium text-primary">Drop to attach photo or PDF</p>
        </div>
      )}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {attachments.map((attachment) => (
            <div
              key={attachment.id}
              className="relative flex h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-border"
            >
              {attachment.mediaType.startsWith('image/') ? (
                <img
                  src={attachment.url}
                  alt={attachment.name}
                  className="h-full w-full object-cover"
                />
              ) : attachment.mediaType === 'application/pdf' ? (
                <PdfThumbnail url={attachment.url} className="h-full w-full" iconClassName="size-4" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-muted">
                  <FileText className="size-4 text-muted-foreground" />
                </div>
              )}
              <button
                type="button"
                onClick={() => removeAttachment(attachment.id)}
                aria-label={`Remove ${attachment.name}`}
                className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm"
              >
                <X className="size-2.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {attachmentError && <p className="text-xs text-destructive">{attachmentError}</p>}
      <label htmlFor="assistant-input" className="sr-only">
        {placeholder}
      </label>
      <NativeSlot
        enabled={nativeSlots}
        id="assistant.input"
        group="assistant.composer"
        order={0}
        kind="input"
        label={placeholder}
        placeholder={placeholder}
        value={input}
        onInput={setInput}
        onPress={() => submit(input)}
      >
        <textarea
          id="assistant-input"
          ref={textareaRef}
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            submit(input)
          }}
          placeholder={placeholder}
          className={`w-full resize-none overflow-y-auto whitespace-pre-wrap break-words bg-transparent px-3 text-sm leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none ${
            attachments.length === 0 && !attachmentError ? '-mt-1.5 h-[3.875rem] pt-3.5' : 'h-14 pt-2'
          }`}
        />
      </NativeSlot>
      <div className="flex items-center justify-between">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_FILE_TYPES.join(',')}
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addAttachments(e.target.files)
            e.target.value = ''
          }}
        />
        <NativeSlot
          enabled={nativeSlots}
          id="assistant.attach"
          group="assistant.composer"
          order={1}
          label="Attach a photo or PDF"
          symbol="paperclip"
          onPress={() => fileInputRef.current?.click()}
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach a photo or PDF"
            title="Attach a photo or PDF"
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-95 md:size-9"
          >
            <Paperclip className="size-4" />
          </button>
        </NativeSlot>
        <NativeSlot
          enabled={nativeSlots}
          id="assistant.send"
          group="assistant.composer"
          order={2}
          label={busy ? 'Stop generating' : 'Send message'}
          symbol={busy ? 'stop.fill' : 'arrow.up'}
          prominent
          disabled={!busy && !input.trim() && attachments.length === 0}
          onPress={() => (busy ? stop() : submit(input))}
        >
          {busy ? (
            <button
              type="button"
              onClick={() => stop()}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-foreground transition-colors hover:bg-muted/70 active:scale-95 md:size-9"
              aria-label="Stop generating"
            >
              <Square className="size-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() && attachments.length === 0}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-all hover:brightness-95 active:scale-95 disabled:opacity-40 md:size-9"
              aria-label="Send message"
            >
              <ArrowUp className="size-4" />
            </button>
          )}
        </NativeSlot>
      </div>
    </form>
  )
}

// ─── Rail panel content (transcript only - composer sits below) ───────────────
export function AssistantPanel({
  assistant,
  onBack,
  composer,
  nativeSlots = false,
}: {
  assistant: AssistantController
  /** Returns to the chats panel this conversation was opened from. */
  onBack?: () => void
  /** Rendered as a floating card over the bottom of the transcript. */
  composer?: React.ReactNode
  /** Publish header buttons to the native iOS shell. Only the mobile dock sets this. */
  nativeSlots?: boolean
}) {
  const {
    messages,
    status,
    error,
    chatScrolled,
    setChatScrolled,
    hasConversation,
    startNewChat,
    changeOpen,
    regenerate,
    submit,
    pageContext,
    openedFromChats,
    input,
  } = assistant
  const { suggestions: defaultSuggestions } = getAssistantCopy(pageContext)
  const contextualSuggestions = useContextualSuggestions(pageContext)
  const suggestions =
    contextualSuggestions === undefined
      ? []
      : (contextualSuggestions ?? defaultSuggestions).slice(0, MAX_SUGGESTIONS)
  const isTyping = input.length > 0
  const showBackButton = openedFromChats && !!onBack
  const hasComposer = Boolean(composer)
  const composerRef = useRef<HTMLDivElement>(null)
  const [composerHeight, setComposerHeight] = useState(0)

  useEffect(() => {
    const element = composerRef.current
    if (!hasComposer || !element) {
      setComposerHeight(0)
      return
    }
    setComposerHeight(element.offsetHeight)
    const observer = new ResizeObserver(() => setComposerHeight(element.offsetHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [hasComposer])

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      <div
        className={`shrink-0 bg-background pt-[env(safe-area-inset-top)] transition-all duration-200 ${
          chatScrolled ? 'border-b border-border' : ''
        }`}
      >
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex min-w-0 items-center gap-1">
            {showBackButton && (
              <NativeSlot
                enabled={nativeSlots}
                id="assistant.back"
                group="assistant.header.leading"
                order={0}
                label="Back to chats"
                symbol="chevron.left"
                hidden={!hasComposer}
                onPress={() => onBack?.()}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onBack}
                  aria-label="Back to chats"
                  title="Back to chats"
                  className="-ml-1 text-muted-foreground"
                >
                  <ArrowLeft className="size-4" />
                </Button>
              </NativeSlot>
            )}
            <h2 className="text-lg font-semibold">
              {pageContext.type === 'support' ? 'Support' : 'Assistant'}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <NativeSlot
              enabled={nativeSlots}
              id="assistant.new"
              group="assistant.header.trailing"
              order={0}
              label="New chat"
              symbol="plus"
              hidden={!hasComposer}
              disabled={!hasConversation}
              onPress={startNewChat}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={startNewChat}
                disabled={!hasConversation}
                aria-label="New chat"
                title="New chat"
                className="text-muted-foreground"
              >
                <Plus className="size-4" />
              </Button>
            </NativeSlot>
            <NativeSlot
              enabled={nativeSlots}
              id="assistant.close"
              group="assistant.header.trailing"
              order={1}
              label={pageContext.type === 'support' ? 'Close support' : 'Close assistant'}
              symbol="xmark"
              hidden={!hasComposer}
              onPress={() => changeOpen(false)}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={() => changeOpen(false)}
                aria-label="Close assistant"
                className="text-muted-foreground"
              >
                <X className="size-4" />
              </Button>
            </NativeSlot>
          </div>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
      <div
        className="h-full overflow-y-auto overscroll-contain"
        style={{ paddingBottom: composerHeight }}
        onScroll={(e) => setChatScrolled((e.currentTarget as HTMLDivElement).scrollTop > 0)}
      >
        {hasConversation ? (
          <AssistantTranscript
            messages={messages}
            status={status}
            error={error}
            onRetry={() => regenerate()}
          />
        ) : (
          <div className="flex flex-col gap-3 px-4 pb-4 pt-0">
            <div
              aria-hidden={isTyping}
              className={`flex flex-col gap-2 transition-opacity duration-200 ${
                isTyping ? 'pointer-events-none opacity-0' : 'opacity-100'
              }`}
            >
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  tabIndex={isTyping ? -1 : 0}
                  className="w-full rounded-xl border border-border bg-muted/40 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted"
                >
                  {suggestion}
                </button>
              ))}
            </div>
            {pageContext.type !== 'help' && (
              <Link
                to="/help"
                aria-hidden={isTyping}
                tabIndex={isTyping ? -1 : 0}
                onClick={() => collapseAssistantOnMobileNav(assistant)}
                className={`inline-flex items-center gap-1.5 self-start text-sm text-muted-foreground transition-[opacity,color] duration-200 hover:text-foreground ${
                  isTyping ? 'pointer-events-none opacity-0' : 'opacity-100'
                }`}
              >
                <BookOpen className="size-3.5" aria-hidden="true" />
                Browse the help center
              </Link>
            )}
          </div>
        )}
      </div>
      {hasComposer && (
        <div
          ref={composerRef}
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-background via-background/90 to-transparent px-3 pt-6"
          style={{ paddingBottom: 'var(--composer-pb, max(0.75rem, env(safe-area-inset-bottom)))' }}
        >
          <div className="pointer-events-auto overflow-hidden rounded-[24px] border border-border bg-background p-1.5 transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 md:rounded-[22px]">
            {composer}
          </div>
        </div>
      )}
      </div>
    </div>
  )
}

// ─── Mobile overlay wrapper ───────────────────────────────────────────────────
export function AssistantDock({
  assistant,
  onBack,
}: {
  assistant: AssistantController
  onBack?: () => void
}) {
  const { open, textareaRef, changeOpen } = assistant

  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const viewport = window.visualViewport
    if (!open || !viewport) {
      panel.style.top = ''
      panel.style.bottom = ''
      panel.style.height = ''
      panel.style.transform = ''
      panel.style.removeProperty('--composer-pb')
      return
    }

    let frame = 0
    let trackingUntil = 0
    function sync() {
      if (!viewport || !panel) return
      panel.style.top = '0px'
      panel.style.bottom = 'auto'
      panel.style.height = `${viewport.height}px`
      panel.style.transform = `translate3d(0, ${viewport.offsetTop}px, 0)`
      const keyboardOpen = window.innerHeight - viewport.height > 120
      if (keyboardOpen) panel.style.setProperty('--composer-pb', '0.25rem')
      else panel.style.removeProperty('--composer-pb')
      if (window.scrollY !== 0) window.scrollTo(0, 0)
    }
    function tick() {
      sync()
      frame = performance.now() < trackingUntil ? requestAnimationFrame(tick) : 0
    }
    function trackFor(ms: number) {
      trackingUntil = performance.now() + ms
      if (!frame) frame = requestAnimationFrame(tick)
    }

    sync()
    const onFocusChange = () => trackFor(900)
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    document.addEventListener('focusin', onFocusChange)
    document.addEventListener('focusout', onFocusChange)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', sync)
      viewport.removeEventListener('scroll', sync)
      document.removeEventListener('focusin', onFocusChange)
      document.removeEventListener('focusout', onFocusChange)
    }
  }, [open])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && open) {
        changeOpen(false)
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        textareaRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, changeOpen, textareaRef])

  return (
    <>
      <div
        aria-hidden={!open}
        className="fixed inset-0 z-40 overflow-hidden bg-background md:hidden"
        style={{
          transform: open ? 'translateY(0)' : 'translateY(100vh)',
          transition: 'transform 0.3s ease-in-out',
          pointerEvents: open ? 'auto' : 'none',
        }}
      >
        <div ref={panelRef} className="absolute inset-x-0 bottom-0 top-0 flex flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-hidden">
            <AssistantPanel
              assistant={assistant}
              onBack={onBack}
              nativeSlots
              composer={open ? <AssistantPill assistant={assistant} nativeSlots /> : undefined}
            />
          </div>
        </div>
      </div>
    </>
  )
}
