"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
  ResponsiveDialogConfirm,
} from "@/components/ui/responsive-dialog"
import { GroupColorPicker } from "@/components/group-color-picker"
import { auth } from "@/lib/firebase"

export interface ExpenseGroup {
  id: string
  name: string
  color: string
}

const DEFAULT_COLOR = "#6b7280"

interface ExpenseGroupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (group: ExpenseGroup) => void
}

export function ExpenseGroupDialog({ open, onOpenChange, onCreated }: ExpenseGroupDialogProps) {
  const [name, setName] = useState("")
  const [color, setColor] = useState(DEFAULT_COLOR)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setName("")
      setColor(DEFAULT_COLOR)
    }
  }, [open])

  const create = async () => {
    const trimmed = name.trim()
    const user = auth.currentUser
    if (!trimmed || !user || isSaving) return

    setIsSaving(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch("/api/groups", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: trimmed, color }),
      })
      const data = await response.json()
      if (response.ok) {
        onCreated(data.group)
        onOpenChange(false)
        toast.success("Group created")
      } else {
        toast.error(data.error || "Failed to create group")
      }
    } catch {
      toast.error("Failed to create group")
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Add Group</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <div>
            <label className="mb-1.5 block text-sm text-muted-foreground">Name</label>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Group name"
              autoFocus
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) void create()
              }}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm text-muted-foreground">Color</label>
            <GroupColorPicker value={color} onChange={setColor} />
          </div>
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          <ResponsiveDialogConfirm
            label="Create group"
            onClick={create}
            loading={isSaving}
            disabled={!name.trim()}
          />
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
