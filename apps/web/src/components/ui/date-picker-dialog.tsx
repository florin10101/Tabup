'use client'

import * as React from 'react'
import { format } from 'date-fns'
import type { DateRange, Matcher } from 'react-day-picker'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogConfirm,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog'

/*
 * Every date picker in the app opens in the common modal through these two
 * components, so a calendar never floats in a popover. Selections are held as
 * a draft and only reach the caller when the confirm button is pressed.
 *
 *   <DatePickerDialog open onOpenChange value onApply onClear />
 *   <DateRangePickerDialog open onOpenChange value onApply onClear />
 */

interface PickerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  /** Days that cannot be picked, e.g. `{ after: new Date() }`. */
  disabled?: Matcher | Matcher[]
  /** Shows a Clear button that resets the value. */
  onClear?: () => void
}

/** Resets the draft to the committed value each time the dialog opens. */
function useDraft<T>(open: boolean, value: T) {
  const [draft, setDraft] = React.useState<T>(value)
  const [wasOpen, setWasOpen] = React.useState(open)

  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setDraft(value)
  }

  return [draft, setDraft] as const
}

interface PickerShellProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  summary: string
  canApply: boolean
  onApply: () => void
  onClear?: () => void
  children: React.ReactNode
}

function PickerShell({ open, onOpenChange, title, summary, canApply, onApply, onClear, children }: PickerShellProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent height="tall">
        <ResponsiveDialogHeader divided>
          <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            <span aria-live="polite">{summary}</span>
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>{children}</ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          {onClear && (
            <Button type="button" variant="ghost" onClick={onClear}>
              Clear
            </Button>
          )}
          <ResponsiveDialogConfirm label="Apply" onClick={onApply} disabled={!canApply} />
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

const CALENDAR_CLASS = 'mt-3 w-full bg-transparent p-0 [--cell-size:--spacing(10)]'
const CALENDAR_CLASSNAMES = { root: 'rdp-root w-full' }

interface DatePickerDialogProps extends PickerDialogProps {
  value: Date | undefined
  onApply: (date: Date) => void
}

function DatePickerDialog({
  open,
  onOpenChange,
  title = 'Select Date',
  value,
  onApply,
  onClear,
  disabled,
}: DatePickerDialogProps) {
  const [draft, setDraft] = useDraft(open, value)

  return (
    <PickerShell
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      summary={draft ? format(draft, 'PPP') : 'Select a date'}
      canApply={Boolean(draft)}
      onApply={() => {
        if (!draft) return
        onApply(draft)
        onOpenChange(false)
      }}
      onClear={
        onClear && value
          ? () => {
              onClear()
              onOpenChange(false)
            }
          : undefined
      }
    >
      <Calendar
        mode="single"
        selected={draft}
        onSelect={setDraft}
        defaultMonth={draft ?? new Date()}
        disabled={disabled}
        className={CALENDAR_CLASS}
        classNames={CALENDAR_CLASSNAMES}
      />
    </PickerShell>
  )
}

interface DateRangePickerDialogProps extends PickerDialogProps {
  value: DateRange | undefined
  onApply: (range: DateRange) => void
}

function formatRange(range: DateRange | undefined) {
  if (!range?.from) return 'Select a start and end date'
  if (!range.to || range.to.getTime() === range.from.getTime()) return format(range.from, 'MMM d, yyyy')
  return `${format(range.from, 'MMM d, yyyy')} – ${format(range.to, 'MMM d, yyyy')}`
}

function DateRangePickerDialog({
  open,
  onOpenChange,
  title = 'Select Date Range',
  value,
  onApply,
  onClear,
  disabled,
}: DateRangePickerDialogProps) {
  const [draft, setDraft] = useDraft(open, value)

  return (
    <PickerShell
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      summary={formatRange(draft)}
      canApply={Boolean(draft?.from)}
      onApply={() => {
        if (!draft?.from) return
        onApply(draft)
        onOpenChange(false)
      }}
      onClear={
        onClear
          ? () => {
              onClear()
              onOpenChange(false)
            }
          : undefined
      }
    >
      <Calendar
        mode="range"
        selected={draft}
        onSelect={setDraft}
        defaultMonth={draft?.from ?? new Date()}
        numberOfMonths={1}
        disabled={disabled}
        className={CALENDAR_CLASS}
        classNames={CALENDAR_CLASSNAMES}
      />
    </PickerShell>
  )
}

export { DatePickerDialog, DateRangePickerDialog }
