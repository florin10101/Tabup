import type { ReactNode } from "react"
import { Camera, Check, FileText, ImageIcon, Mail, MessageSquareText, Upload } from "lucide-react"
import { StepHeading } from "@/components/onboarding/step-heading"

interface MethodCardProps {
  icon: typeof Camera
  label: string
  delay: number
  children: ReactNode
}

function MethodCard({ icon: Icon, label, delay, children }: MethodCardProps) {
  return (
    <li
      style={{ animationDelay: `${delay}ms`, animationFillMode: "backwards" }}
      className="flex flex-col gap-3 rounded-2xl border p-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0 text-sm font-medium">{label}</span>
      </div>
      <div aria-hidden="true">{children}</div>
    </li>
  )
}

function ReceiptSketch() {
  return (
    <div className="flex w-14 flex-col gap-1.5 rounded-md border bg-background p-2">
      <span className="h-1 w-8 rounded-full bg-foreground/40" />
      <span className="h-1 w-full rounded-full bg-muted-foreground/25" />
      <span className="h-1 w-full rounded-full bg-muted-foreground/25" />
      <span className="h-1 w-6 rounded-full bg-muted-foreground/25" />
      <span className="mt-1 h-1.5 w-7 self-end rounded-full bg-primary" />
    </div>
  )
}

function ViewfinderCorner({ position }: { position: string }) {
  return <span className={`absolute size-4 border-primary ${position}`} />
}

export function PhotoPreview({ heightClassName = "h-28" }: { heightClassName?: string }) {
  return (
    <div className={`relative flex ${heightClassName} items-center justify-center rounded-xl bg-muted/60`}>
      <ViewfinderCorner position="left-4 top-4 rounded-tl-md border-l-2 border-t-2" />
      <ViewfinderCorner position="right-4 top-4 rounded-tr-md border-r-2 border-t-2" />
      <ViewfinderCorner position="bottom-4 left-4 rounded-bl-md border-b-2 border-l-2" />
      <ViewfinderCorner position="bottom-4 right-4 rounded-br-md border-b-2 border-r-2" />
      <ReceiptSketch />
    </div>
  )
}

const UPLOAD_FILES = [
  { icon: ImageIcon, name: "grocery-receipt.jpg" },
  { icon: FileText, name: "hotel-invoice.pdf" },
]

export function UploadPreview() {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-dashed p-2.5">
      {UPLOAD_FILES.map(({ icon: Icon, name }) => (
        <div key={name} className="flex items-center gap-2.5 rounded-lg bg-muted/60 px-2.5 py-2">
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-xs">{name}</span>
          <Check className="size-3.5 shrink-0 text-primary" />
        </div>
      ))}
    </div>
  )
}

export function EmailPreview() {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs">
        <span className="text-muted-foreground">To</span>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">Tab Up</span>
      </div>
      <div className="flex flex-col gap-1.5 px-3 py-2.5">
        <span className="text-xs font-medium">Fwd: Your order is confirmed</span>
        <span className="h-1 w-full rounded-full bg-muted-foreground/20" />
        <span className="h-1 w-2/3 rounded-full bg-muted-foreground/20" />
      </div>
    </div>
  )
}

export function SmsPreview() {
  return (
    <div className="flex flex-col gap-2">
      <div className="max-w-[80%] self-end rounded-2xl bg-primary px-3 py-1.5 text-xs text-primary-foreground">
        Lunch $14.20 at Sweetgreen
      </div>
      <div className="flex max-w-[80%] items-center gap-1.5 self-start rounded-2xl bg-muted px-3 py-1.5 text-xs">
        <Check className="size-3 text-primary" />
        Saved to your receipts
      </div>
    </div>
  )
}

export function CaptureStep() {
  return (
    <div className="flex w-full flex-col gap-6">
      <StepHeading title="Capture any expense" description="Four easy ways to add a receipt." />
      <ul className="flex flex-col gap-4">
        <MethodCard icon={Camera} label="Snap a photo" delay={0}>
          <PhotoPreview />
        </MethodCard>
        <MethodCard icon={Upload} label="Upload photos or PDFs from your device" delay={80}>
          <UploadPreview />
        </MethodCard>
        <MethodCard icon={Mail} label="Forward expenses by email" delay={160}>
          <EmailPreview />
        </MethodCard>
        <MethodCard icon={MessageSquareText} label="Text expenses via SMS" delay={240}>
          <SmsPreview />
        </MethodCard>
      </ul>
    </div>
  )
}
