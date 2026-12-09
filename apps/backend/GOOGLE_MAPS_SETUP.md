# Google Maps mileage provider

Tab Up can run with the existing OpenStreetMap/Valhalla provider until the
client's Google Cloud credentials are ready. Google Maps is enabled only when
both the web and backend provider settings are changed to `google`.

## Required Google APIs

- Maps JavaScript API
- Places API (New)
- Routes API
- Geocoding API

The Google Cloud project must have billing enabled.

## Web configuration

Add these build-time variables to `apps/web/.env` and to the web deployment:

```text
VITE_MAP_PROVIDER=google
VITE_GOOGLE_MAPS_API_KEY=<browser key>
```

Restrict the browser key to the production and development HTTP referrers and
to the Maps JavaScript API. Places requests are proxied through the authenticated
Tab Up backend and do not expose the server key.

## Backend configuration

Add these variables to `apps/backend/.env` and the deployed backend environment:

```text
MAP_PROVIDER=google
GOOGLE_MAPS_SERVER_API_KEY=<server key>
GOOGLE_MAPS_REGION=us
GOOGLE_MAPS_LANGUAGE=en
```

Restrict the server key to Places API (New), Routes API, and Geocoding API.
Store it as a backend secret and never use a `VITE_` prefix for it.

## Fallback behavior

With `MAP_PROVIDER=openstreetmap` and `VITE_MAP_PROVIDER=openstreetmap`, the
existing provider remains active and no Google key is required. If a Google
route request fails after Google is enabled, the backend attempts Valhalla and
finally returns a clearly marked estimated distance.

## Smoke test

1. Sign in and open Mileage Entry.
2. Select both addresses from the Google suggestions.
3. Confirm the route line, distance, and duration appear.
4. Toggle round trip and confirm only the reimbursable mileage doubles.
5. Save the entry and reopen it.
6. Confirm the saved addresses are geocoded and the route is displayed again.
7. Review Google Cloud API metrics and verify only the intended APIs were used.
