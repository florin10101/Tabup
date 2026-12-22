'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { ImageOff } from 'lucide-react'
import { ScreenshotViewer } from '@/components/help/screenshot-viewer'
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
      {open && <ScreenshotViewer src={url} alt={attachment.filename} onClose={() => setOpen(false)} />}
    </>
  )
}
