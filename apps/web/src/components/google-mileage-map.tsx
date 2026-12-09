/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import { Loader2, MapPinOff } from 'lucide-react'
import { loadGoogleMaps } from '@/lib/google-maps-loader'
import { cn } from '@/lib/utils'

interface Coordinates {
  lat: number
  lon: number
}

interface GoogleMileageMapProps {
  fromAddress: string
  toAddress: string
  fromCoords?: Coordinates | null
  toCoords?: Coordinates | null
  encodedPolyline?: string | null
  className?: string
}

export function GoogleMileageMap({
  fromAddress,
  toAddress,
  fromCoords,
  toCoords,
  encodedPolyline,
  className,
}: GoogleMileageMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<any>(null)
  const overlaysRef = useRef<any[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    loadGoogleMaps()
      .then((google) => {
        if (cancelled || !containerRef.current) return
        mapRef.current = new google.maps.Map(containerRef.current, {
          center: { lat: 39.5, lng: -98.35 },
          zoom: 4,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        })
        setStatus('ready')
      })
      .catch((error) => {
        console.error('Google Maps failed to load:', error)
        if (!cancelled) setStatus('error')
      })

    return () => {
      cancelled = true
      overlaysRef.current.forEach((overlay) => overlay.setMap(null))
      overlaysRef.current = []
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    if (status !== 'ready' || !mapRef.current || !window.google?.maps) return
    const google = window.google
    overlaysRef.current.forEach((overlay) => overlay.setMap(null))
    overlaysRef.current = []

    const bounds = new google.maps.LatLngBounds()
    if (fromCoords) {
      const position = { lat: fromCoords.lat, lng: fromCoords.lon }
      overlaysRef.current.push(new google.maps.Marker({
        map: mapRef.current,
        position,
        title: `From: ${fromAddress || 'Start'}`,
        label: { text: 'A', color: '#ffffff' },
      }))
      bounds.extend(position)
    }
    if (toCoords) {
      const position = { lat: toCoords.lat, lng: toCoords.lon }
      overlaysRef.current.push(new google.maps.Marker({
        map: mapRef.current,
        position,
        title: `To: ${toAddress || 'Destination'}`,
        label: { text: 'B', color: '#ffffff' },
      }))
      bounds.extend(position)
    }

    if (fromCoords && toCoords) {
      const path = encodedPolyline
        ? google.maps.geometry.encoding.decodePath(encodedPolyline)
        : [
            { lat: fromCoords.lat, lng: fromCoords.lon },
            { lat: toCoords.lat, lng: toCoords.lon },
          ]
      const route = new google.maps.Polyline({
        map: mapRef.current,
        path,
        strokeColor: '#2563eb',
        strokeOpacity: 0.85,
        strokeWeight: 5,
      })
      overlaysRef.current.push(route)
      path.forEach((point: any) => bounds.extend(point))
    }

    if (!bounds.isEmpty()) mapRef.current.fitBounds(bounds, 48)
  }, [encodedPolyline, fromAddress, fromCoords, status, toAddress, toCoords])

  return (
    <div className={cn('relative h-full min-h-48 w-full bg-muted/20', className)}>
      <div ref={containerRef} className="h-full w-full" />
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-muted/40 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading Google Maps…
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-muted/40 text-sm text-muted-foreground">
          <MapPinOff className="size-4" /> Map is temporarily unavailable
        </div>
      )}
    </div>
  )
}
