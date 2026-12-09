export const mapProvider = (import.meta.env.VITE_MAP_PROVIDER || 'openstreetmap').toLowerCase()
export const googleMapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''

export function isGoogleMapsConfigured() {
  return mapProvider === 'google' && Boolean(googleMapsApiKey)
}
