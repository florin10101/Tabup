
import { useEffect, useRef } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { GoogleMileageMap } from '@/components/google-mileage-map'
import { isGoogleMapsConfigured } from '@/lib/maps-config'

interface MileageMapProps {
  fromAddress: string
  toAddress: string
  fromCoords?: { lat: number; lon: number } | null
  toCoords?: { lat: number; lon: number } | null
  mileage?: number
  encodedPolyline?: string | null
}

function OpenStreetMileageMap({
  fromAddress,
  toAddress,
  fromCoords,
  toCoords,
  mileage,
}: MileageMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const fromMarker = useRef<L.Marker | null>(null)
  const toMarker = useRef<L.Marker | null>(null)
  const polyline = useRef<L.Polyline | null>(null)

  useEffect(() => {
    // Initialize map only once
    if (map.current) return

    if (!mapContainer.current) return

    map.current = L.map(mapContainer.current).setView([40, -95], 3)

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap contributors",
    }).addTo(map.current)
  }, [])

  // Update markers and polyline when coordinates change
  useEffect(() => {
    if (!map.current || (!fromCoords && !toCoords)) return

    // Remove existing markers and polyline
    if (fromMarker.current) map.current.removeLayer(fromMarker.current)
    if (toMarker.current) map.current.removeLayer(toMarker.current)
    if (polyline.current) map.current.removeLayer(polyline.current)

    const bounds = L.latLngBounds([])

    // Add from marker
    if (fromCoords) {
      fromMarker.current = L.marker([fromCoords.lat, fromCoords.lon], {
        icon: L.icon({
          iconUrl:
            "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IiMxMDYxMjMiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48Y2lyY2xlIGN4PSIxMiIgY3k9IjEwIiByPSIzIi8+PHBhdGggZD0iTTEyIDIxLjg5MkM2LjM1IDE5LjI1IDIgMTUuNDY0IDIgMTBjMC00LjQxOCAzLjU4Mi04IDgtOHM4IDMuNTgyIDggOGMwIDUuNDY0LTQuMzUgOS4yNS05LjUwOCAxMS44OTJ6Ii8+PC9zdmc+",
          iconSize: [32, 32],
          iconAnchor: [16, 32],
          popupAnchor: [0, -32],
        }),
      })
        .addTo(map.current)
        .bindPopup(`<strong>From:</strong><br>${fromAddress}`)

      bounds.extend([fromCoords.lat, fromCoords.lon])
    }

    // Add to marker
    if (toCoords) {
      toMarker.current = L.marker([toCoords.lat, toCoords.lon], {
        icon: L.icon({
          iconUrl:
            "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IiMxNDc1NjMiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48Y2lyY2xlIGN4PSIxMiIgY3k9IjEwIiByPSIzIi8+PHBhdGggZD0iTTEyIDIxLjg5MkM2LjM1IDE5LjI1IDIgMTUuNDY0IDIgMTBjMC00LjQxOCAzLjU4Mi04IDgtOHM4IDMuNTgyIDggOGMwIDUuNDY0LTQuMzUgOS4yNS05LjUwOCAxMS44OTJ6Ii8+PC9zdmc+",
          iconSize: [32, 32],
          iconAnchor: [16, 32],
          popupAnchor: [0, -32],
        }),
      })
        .addTo(map.current)
        .bindPopup(`<strong>To:</strong><br>${toAddress}`)

      bounds.extend([toCoords.lat, toCoords.lon])
    }

    // Draw polyline connecting the two points
    if (fromCoords && toCoords) {
      polyline.current = L.polyline(
        [
          [fromCoords.lat, fromCoords.lon],
          [toCoords.lat, toCoords.lon],
        ],
        {
          color: "#2563eb",
          weight: 2,
          opacity: 0.7,
          dashArray: "5, 5",
        }
      ).addTo(map.current)
    }

    // Fit map to bounds
    if (bounds.isValid()) {
      map.current.fitBounds(bounds, { padding: [50, 50] })
    }
  }, [fromCoords, toCoords, fromAddress, toAddress])

  return (
    <div className="h-full w-full">
      <div ref={mapContainer} className="h-full w-full rounded-lg" />
    </div>
  )
}

export function MileageMap(props: MileageMapProps) {
  if (isGoogleMapsConfigured()) {
    return (
      <GoogleMileageMap
        fromAddress={props.fromAddress}
        toAddress={props.toAddress}
        fromCoords={props.fromCoords}
        toCoords={props.toCoords}
        encodedPolyline={props.encodedPolyline}
      />
    )
  }

  return <OpenStreetMileageMap {...props} />
}
