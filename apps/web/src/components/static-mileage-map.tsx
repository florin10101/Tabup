
import { GoogleMileageMap } from '@/components/google-mileage-map'
import { isGoogleMapsConfigured } from '@/lib/maps-config'

/**
 * StaticMileageMap - renders an OSM embed iframe showing the route.
 * Uses the OpenStreetMap.org embed endpoint (always available, no API key).
 */

interface StaticMileageMapProps {
  fromAddress: string
  toAddress: string
  fromCoords?: { lat: number; lon: number } | null
  toCoords?: { lat: number; lon: number } | null
  encodedPolyline?: string | null
}

/** Build OSM embed URL for a single or dual-marker view */
function buildOsmEmbedUrl(
  fromCoords: { lat: number; lon: number } | null | undefined,
  toCoords: { lat: number; lon: number } | null | undefined,
): string {
  if (fromCoords && toCoords) {
    const minLon = Math.min(fromCoords.lon, toCoords.lon)
    const maxLon = Math.max(fromCoords.lon, toCoords.lon)
    const minLat = Math.min(fromCoords.lat, toCoords.lat)
    const maxLat = Math.max(fromCoords.lat, toCoords.lat)
    const padLon = Math.max((maxLon - minLon) * 0.4, 0.01)
    const padLat = Math.max((maxLat - minLat) * 0.4, 0.01)
    const bbox = `${minLon - padLon},${minLat - padLat},${maxLon + padLon},${maxLat + padLat}`
    // OSM embed shows single marker - show the From marker
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${fromCoords.lat},${fromCoords.lon}`
  }
  if (fromCoords) {
    return `https://www.openstreetmap.org/export/embed.html?bbox=${fromCoords.lon - 0.02},${fromCoords.lat - 0.01},${fromCoords.lon + 0.02},${fromCoords.lat + 0.01}&layer=mapnik&marker=${fromCoords.lat},${fromCoords.lon}`
  }
  if (toCoords) {
    return `https://www.openstreetmap.org/export/embed.html?bbox=${toCoords.lon - 0.02},${toCoords.lat - 0.01},${toCoords.lon + 0.02},${toCoords.lat + 0.01}&layer=mapnik&marker=${toCoords.lat},${toCoords.lon}`
  }
  return ''
}

export function StaticMileageMap({
  fromAddress,
  toAddress,
  fromCoords,
  toCoords,
  encodedPolyline,
}: StaticMileageMapProps) {
  if (!fromCoords && !toCoords) return null

  if (isGoogleMapsConfigured()) {
    return (
      <div className="h-48 overflow-hidden rounded-lg border bg-muted/20">
        <GoogleMileageMap
          fromAddress={fromAddress}
          toAddress={toAddress}
          fromCoords={fromCoords}
          toCoords={toCoords}
          encodedPolyline={encodedPolyline}
        />
      </div>
    )
  }

  const embedUrl = buildOsmEmbedUrl(fromCoords, toCoords)

  return (
    <div className="overflow-hidden rounded-lg border bg-muted/20">
      {/* OSM iframe embed */}
      <div className="relative h-48 w-full">
        <iframe
          src={embedUrl}
          title="Route map"
          className="h-full w-full border-0"
          loading="lazy"
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="no-referrer"
        />
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 border-t px-3 py-2 text-xs text-muted-foreground">
        {fromCoords && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full bg-green-500" />
            <span className="truncate max-w-[160px]">From: {fromAddress || 'Start'}</span>
          </span>
        )}
        {toCoords && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full bg-blue-500" />
            <span className="truncate max-w-[160px]">To: {toAddress || 'Destination'}</span>
          </span>
        )}
      </div>
    </div>
  )
}
