const express = require('express');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();

const GOOGLE_ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';

function calculateHaversineDistance(lat1, lon1, lat2, lon2) {
  const R = 3958.8; // Earth's radius in miles
  const toRad = (deg) => deg * (Math.PI / 180);
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function calculateGoogleRoute(fromLat, fromLon, toLat, toLon) {
  const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_MAPS_SERVER_API_KEY is not configured');

  const response = await fetch(GOOGLE_ROUTES_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: fromLat, longitude: fromLon } } },
      destination: { location: { latLng: { latitude: toLat, longitude: toLon } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE',
      polylineQuality: 'OVERVIEW',
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Google Routes API failed (${response.status}): ${details.slice(0, 200)}`);
  }

  const data = await response.json();
  const route = data.routes?.[0];
  if (!route || !Number.isFinite(route.distanceMeters)) throw new Error('No Google route found');

  return {
    distanceMiles: Math.round((route.distanceMeters / 1609.344) * 10) / 10,
    durationMinutes: Math.round(parseFloat(route.duration || '0') / 60),
    encodedPolyline: route.polyline?.encodedPolyline || null,
    provider: 'google',
  };
}

async function calculateValhallaRoute(fromLat, fromLon, toLat, toLon) {
  const valhallaRequest = {
    locations: [
      { lon: fromLon, lat: fromLat },
      { lon: toLon, lat: toLat },
    ],
    costing: 'auto',
    units: 'miles',
  };

  const response = await fetch('https://valhalla1.openstreetmap.de/route', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'TabUpApp/1.0',
    },
    body: JSON.stringify(valhallaRequest),
  });

  if (!response.ok) throw new Error('Valhalla API failed');
  const data = await response.json();
  if (!data.trip?.summary) throw new Error('No Valhalla route found');

  return {
    distanceMiles: Math.round(data.trip.summary.length * 10) / 10,
    durationMinutes: Math.round(data.trip.summary.time / 60),
    encodedPolyline: null,
    provider: 'openstreetmap',
  };
}

router.get('/', requireAuth, async (req, res) => {
  const { fromLat, fromLon, toLat, toLon } = req.query;

  if (!fromLat || !fromLon || !toLat || !toLon) {
    return res.status(400).json({ error: "Missing coordinates" });
  }

  const coordinates = [fromLat, fromLon, toLat, toLon].map(Number);
  if (coordinates.some((value) => !Number.isFinite(value))) {
    return res.status(400).json({ error: 'Invalid coordinates' });
  }

  const [parsedFromLat, parsedFromLon, parsedToLat, parsedToLon] = coordinates;
  if (Math.abs(parsedFromLat) > 90 || Math.abs(parsedToLat) > 90 ||
      Math.abs(parsedFromLon) > 180 || Math.abs(parsedToLon) > 180) {
    return res.status(400).json({ error: 'Coordinates are outside the valid range' });
  }

  try {
    if ((process.env.MAP_PROVIDER || '').toLowerCase() === 'google' && process.env.GOOGLE_MAPS_SERVER_API_KEY) {
      return res.json(await calculateGoogleRoute(parsedFromLat, parsedFromLon, parsedToLat, parsedToLon));
    }

    return res.json(await calculateValhallaRoute(parsedFromLat, parsedFromLon, parsedToLat, parsedToLon));
  } catch (error) {
    console.error('Primary distance calculation failed, trying fallback:', error.message);

    if ((process.env.MAP_PROVIDER || '').toLowerCase() === 'google') {
      try {
        return res.json(await calculateValhallaRoute(parsedFromLat, parsedFromLon, parsedToLat, parsedToLon));
      } catch (fallbackError) {
        console.error('Valhalla fallback failed:', fallbackError.message);
      }
    }

    const straightLineDistance = calculateHaversineDistance(
      parsedFromLat,
      parsedFromLon,
      parsedToLat,
      parsedToLon
    );
    const estimatedDrivingDistance = straightLineDistance * 1.3;
    const estimatedDuration = (estimatedDrivingDistance / 35) * 60;

    res.json({
      distanceMiles: Math.round(estimatedDrivingDistance * 10) / 10,
      durationMinutes: Math.round(estimatedDuration),
      estimated: true,
      encodedPolyline: null,
      provider: 'estimated',
    });
  }
});

module.exports = router;
