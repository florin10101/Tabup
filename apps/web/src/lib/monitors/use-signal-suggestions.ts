"use client"

import useSWR from "swr"
import { useCallback } from "react"
import { auth } from "@/lib/firebase"

interface SignalSuggestionsResponse {
  vendors: string[]
  categories: string[]
  groups: string[]
}

/**
 * Vendor names and category tags from the user's receipt history for chip autocomplete.
 */
export function useSignalSuggestions() {
  const fetcher = useCallback(async (url: string) => {
    const token = await auth.currentUser?.getIdToken()
    if (!token) throw new Error("Not authenticated")
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) throw new Error("Failed to load suggestions")
    return response.json() as Promise<SignalSuggestionsResponse>
  }, [])

  const { data } = useSWR<SignalSuggestionsResponse>("/api/receipts/suggestions", fetcher, {
    dedupingInterval: 60000,
    revalidateOnFocus: false,
  })

  return { vendors: data?.vendors ?? [], categories: data?.categories ?? [], groups: data?.groups ?? [] }
}
