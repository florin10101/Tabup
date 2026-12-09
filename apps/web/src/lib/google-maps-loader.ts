/* eslint-disable @typescript-eslint/no-explicit-any */
import { googleMapsApiKey } from '@/lib/maps-config'

let googleMapsPromise: Promise<any> | null = null

export function loadGoogleMaps(): Promise<any> {
  if (window.google?.maps) return Promise.resolve(window.google)
  if (googleMapsPromise) return googleMapsPromise
  if (!googleMapsApiKey) return Promise.reject(new Error('Google Maps browser key is not configured'))

  googleMapsPromise = new Promise((resolve, reject) => {
    const existingScript = document.getElementById('tabup-google-maps') as HTMLScriptElement | null
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(window.google), { once: true })
      existingScript.addEventListener('error', () => reject(new Error('Google Maps failed to load')), { once: true })
      return
    }

    const script = document.createElement('script')
    script.id = 'tabup-google-maps'
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleMapsApiKey)}&libraries=geometry&v=weekly`
    script.async = true
    script.defer = true
    script.onload = () => {
      if (window.google?.maps) resolve(window.google)
      else reject(new Error('Google Maps loaded without the Maps API'))
    }
    script.onerror = () => reject(new Error('Google Maps failed to load'))
    document.head.appendChild(script)
  })

  return googleMapsPromise
}

declare global {
  interface Window {
    google?: any
  }
}
