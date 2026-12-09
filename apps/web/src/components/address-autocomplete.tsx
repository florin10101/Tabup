
import { useState, useRef, useEffect, useCallback } from "react"
import { Input } from "@/components/ui/input"
import { MapPin, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { auth } from "@/lib/firebase"
import { isGoogleMapsConfigured } from "@/lib/maps-config"

interface AddressSuggestion {
  displayName: string
  placeId: string
  coordinates?: { lat: number; lon: number }
}

interface NominatimSuggestion {
  display_name: string
  lat: string
  lon: string
  place_id: number
  address?: {
    house_number?: string
    road?: string
    city?: string
    town?: string
    state?: string
    postcode?: string
  }
}

function formatNominatimAddress(suggestion: NominatimSuggestion) {
  const address = suggestion.address
  if (!address) return suggestion.display_name
  const street = [address.house_number, address.road].filter(Boolean).join(' ')
  const city = address.city || address.town || ''
  const stateAndZip = [address.state, address.postcode].filter(Boolean).join(' ')
  return [street, city, stateAndZip].filter(Boolean).join(', ') || suggestion.display_name
}

function createSessionToken() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function getAuthHeaders(includeJson = false): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('You must be signed in to use map services')
  return {
    Authorization: `Bearer ${token}`,
    ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
  }
}

interface AddressAutocompleteProps {
  value: string
  onChange: (value: string) => void
  onCoordinatesChange?: (coords: { lat: number; lon: number } | null) => void
  onSelect?: (value: string) => void
  placeholder?: string
  className?: string
  iconClassName?: string
  hideIcon?: boolean
  dropdownPosition?: "above" | "below"
  autoFocus?: boolean
}

export function AddressAutocomplete({
  value,
  onChange,
  onCoordinatesChange,
  onSelect,
  placeholder = "Enter address",
  className,
  iconClassName,
  hideIcon = false,
  dropdownPosition = "below",
  autoFocus = false,
}: AddressAutocompleteProps) {
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [showDropdown, setShowDropdown] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<NodeJS.Timeout | null>(null)
  const sessionTokenRef = useRef(createSessionToken())

  const searchAddresses = useCallback(async (query: string) => {
    if (query.length < 3) {
      setSuggestions([])
      return
    }

    setIsLoading(true)
    try {
      let normalizedSuggestions: AddressSuggestion[] = []
      if (isGoogleMapsConfigured()) {
        const response = await fetch('/api/maps/autocomplete', {
          method: 'POST',
          headers: await getAuthHeaders(true),
          body: JSON.stringify({ input: query, sessionToken: sessionTokenRef.current }),
        })
        if (!response.ok) throw new Error('Google address search failed')
        const data = await response.json()
        normalizedSuggestions = data.suggestions || []
      } else {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?` +
            new URLSearchParams({
              q: query,
              format: "json",
              addressdetails: "1",
              limit: "5",
              countrycodes: "us",
            }),
          { headers: { "Accept-Language": "en-US" } }
        )
        if (!response.ok) throw new Error('OpenStreetMap address search failed')
        const data: NominatimSuggestion[] = await response.json()
        normalizedSuggestions = data.map((item) => ({
          displayName: formatNominatimAddress(item),
          placeId: String(item.place_id),
          coordinates: { lat: Number(item.lat), lon: Number(item.lon) },
        }))
      }

      setSuggestions(normalizedSuggestions)
      setShowDropdown(normalizedSuggestions.length > 0)
      setHighlightedIndex(-1)
    } catch (error) {
      console.error("Address search failed:", error)
      setSuggestions([])
    } finally {
      setIsLoading(false)
    }
  }, [])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value
    onChange(newValue)
    onCoordinatesChange?.(null) // Clear coordinates when typing

    // Debounce the search
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
    }
    debounceRef.current = setTimeout(() => {
      searchAddresses(newValue)
    }, 300)
  }

  const handleSelectSuggestion = async (suggestion: AddressSuggestion) => {
    setIsLoading(true)
    try {
      let selected = suggestion
      if (isGoogleMapsConfigured()) {
        const response = await fetch('/api/maps/place-details', {
          method: 'POST',
          headers: await getAuthHeaders(true),
          body: JSON.stringify({ placeId: suggestion.placeId, sessionToken: sessionTokenRef.current }),
        })
        if (!response.ok) throw new Error('Unable to load the selected address')
        const data = await response.json()
        selected = {
          displayName: data.displayName,
          placeId: data.placeId,
          coordinates: data.coordinates,
        }
      }

      onChange(selected.displayName)
      onCoordinatesChange?.(selected.coordinates || null)
      onSelect?.(selected.displayName)
      sessionTokenRef.current = createSessionToken()
    } catch (error) {
      console.error('Address selection failed:', error)
      onChange(suggestion.displayName)
      onCoordinatesChange?.(suggestion.coordinates || null)
      onSelect?.(suggestion.displayName)
    } finally {
      setSuggestions([])
      setShowDropdown(false)
      setIsLoading(false)
      inputRef.current?.blur()
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showDropdown || suggestions.length === 0) return

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault()
        setHighlightedIndex((prev) =>
          prev < suggestions.length - 1 ? prev + 1 : 0
        )
        break
      case "ArrowUp":
        e.preventDefault()
        setHighlightedIndex((prev) =>
          prev > 0 ? prev - 1 : suggestions.length - 1
        )
        break
      case "Enter":
        e.preventDefault()
        if (highlightedIndex >= 0 && suggestions[highlightedIndex]) {
          handleSelectSuggestion(suggestions[highlightedIndex])
        }
        break
      case "Escape":
        setShowDropdown(false)
        setHighlightedIndex(-1)
        break
    }
  }

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(event.target as Node)
      ) {
        setShowDropdown(false)
      }
    }

    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current)
      }
    }
  }, [])

  // Auto-focus the input when requested (delayed to wait for dialog/drawer focus management)
  useEffect(() => {
    if (!autoFocus) return
    const timer = setTimeout(() => {
      inputRef.current?.focus()
    }, 100)
    return () => clearTimeout(timer)
  }, [autoFocus])

  return (
    <div className="relative">
      <div className="relative">
        {!hideIcon && (
          <MapPin className={cn("absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground", iconClassName)} />
        )}
        <Input
          ref={inputRef}
          type="text"
          value={value}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (suggestions.length > 0) setShowDropdown(true)
          }}
          placeholder={placeholder}
          className={cn(hideIcon ? "" : "pl-9 pr-8", className)}
          // Safari ignores autoComplete="off" on address-like fields and injects
          // only address-line1. A non-standard token disables its address heuristics.
          autoComplete="off"
          name="address-search"
          data-1p-ignore
          data-lpignore="true"
          aria-autocomplete="none"
        />
        {isLoading && (
          <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>

      {showDropdown && suggestions.length > 0 && (
        <div
          ref={dropdownRef}
          className={cn(
            "absolute z-50 max-h-60 w-full overflow-auto rounded-md border bg-popover p-1 shadow-lg",
            dropdownPosition === "above" ? "bottom-full mb-1" : "top-full mt-1"
          )}
        >
          {suggestions.map((suggestion, index) => (
            <button
              key={suggestion.placeId}
              type="button"
              onClick={() => handleSelectSuggestion(suggestion)}
              className={cn(
                "flex w-full items-start gap-2 rounded-sm px-2 py-2 text-left text-sm transition-colors",
                index === highlightedIndex
                  ? "bg-accent text-accent-foreground"
                  : "hover:bg-accent hover:text-accent-foreground"
              )}
            >
              <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="line-clamp-2">{suggestion.displayName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Function to calculate driving distance using server-side API route
export async function calculateDrivingDistance(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number }
): Promise<{ distanceMiles: number; durationMinutes: number; encodedPolyline?: string | null } | null> {
  try {
    const params = new URLSearchParams({
      fromLat: from.lat.toString(),
      fromLon: from.lon.toString(),
      toLat: to.lat.toString(),
      toLon: to.lon.toString(),
    })

    const response = await fetch(`/api/distance?${params}`, { headers: await getAuthHeaders() })

    if (!response.ok) {
      throw new Error("Route calculation failed")
    }

    const data = await response.json()

    if (data.error) {
      return null
    }

    return {
      distanceMiles: data.distanceMiles,
      durationMinutes: data.durationMinutes,
      encodedPolyline: data.encodedPolyline || null,
    }
  } catch (error) {
    console.error("Distance calculation failed:", error)
    return null
  }
}

export async function geocodeAddress(address: string): Promise<{ lat: number; lon: number } | null> {
  const query = address.trim()
  if (!query) return null

  try {
    if (isGoogleMapsConfigured()) {
      const params = new URLSearchParams({ address: query })
      const response = await fetch(`/api/maps/geocode?${params}`, { headers: await getAuthHeaders() })
      if (!response.ok) return null
      const data = await response.json()
      return data.coordinates || null
    }

    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?${new URLSearchParams({
        q: query,
        format: 'json',
        limit: '1',
        countrycodes: 'us',
      })}`,
      { headers: { 'Accept-Language': 'en-US' } }
    )
    if (!response.ok) return null
    const data: Array<{ lat: string; lon: string }> = await response.json()
    if (!data[0]) return null
    return { lat: Number(data[0].lat), lon: Number(data[0].lon) }
  } catch (error) {
    console.error('Address geocoding failed:', error)
    return null
  }
}
