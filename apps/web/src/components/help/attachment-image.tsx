'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { createPortal } from 'react-dom'
import { ImageOff, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchAttachmentBlob } from '@/lib/support/attachments-client'
import type { TicketAttachment } from '@/lib/support/schema'

export function useAttachmentUrl(pathname: string) {
  const { data: blob, error } = useSWR(
    ['support-attachment', pathname],
    ([, path]) => fetchAttachmentBlob(path),
    {
      revalidateOnFocus: false,
      revalidateIfStale: false,
    },
  )
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!blob) {
      setUrl(null)
      return
    }
    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [blob])

  return { url, failed: Boolean(error) }
}

function SimpleViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <NativeSlot id="viewer.close" group="viewer.header.trailing" label="Close" symbol="xmark" onPress={onClose}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-3 top-3 text-white hover:bg-white/10 hover:text-white"
          onClick={onClose}
          aria-label="Close"
        >
          <X className="size-5" />
        </Button>
      </NativeSlot>
      <img
        src={src}
        alt={alt}
        className="max-h-[90dvh] max-w-full object-contain"
        onClick={(event) => event.stopPropagation()}
      />
    </div>,
    document.body,
  )
}

export function AttachmentThumb({ attachment }: { attachment: TicketAttachment }) {
  const { url, failed } = useAttachmentUrl(attachment.pathname)
  const [open, setOpen] = useState(false)

  if (failed) {
    return (
      <div className="flex size-24 flex-col items-center justify-center gap-1 rounded-lg border bg-muted text-muted-foreground">
        <ImageOff className="size-4" aria-hidden="true" />
        <span className="text-xs">Unavailable</span>
      </div>
    )
  }

  if (!url) return <Skeleton className="size-24 rounded-lg" />

  return (
    <>
      <button
        type="button"
        aria-label={`View ${attachment.filename}`}
        onClick={() => setOpen(true)}
        className="size-24 overflow-hidden rounded-lg border bg-muted outline-none transition-opacity hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <img src={url} alt={attachment.filename} className="size-full object-cover" />
      </button>
      {open && <SimpleViewer src={url} alt={attachment.filename} onClose={() => setOpen(false)} />}
    </>
  )
}
