const express = require('express');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
const PLACES_BASE_URL = 'https://places.googleapis.com/v1';

function requireGoogleMapsKey() {
  const key = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  if (!key) {
    const error = new Error('Google Maps is not configured');
    error.statusCode = 503;
    throw error;
  }
  return key;
}

function mapsError(res, error) {
  console.error('[maps]', error.message);
  return res.status(error.statusCode || 502).json({ error: 'Map service is temporarily unavailable' });
}

router.post('/autocomplete', requireAuth, async (req, res) => {
  const input = String(req.body?.input || '').trim();
  const sessionToken = String(req.body?.sessionToken || '').trim();
  if (input.length < 3 || input.length > 200) {
    return res.status(400).json({ error: 'Enter at least three address characters' });
  }

  try {
    const response = await fetch(`${PLACES_BASE_URL}/places:autocomplete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': requireGoogleMapsKey(),
        'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text',
      },
      body: JSON.stringify({
        input,
        sessionToken: sessionToken || undefined,
        includedRegionCodes: [(process.env.GOOGLE_MAPS_REGION || 'us').toLowerCase()],
        languageCode: process.env.GOOGLE_MAPS_LANGUAGE || 'en',
      }),
    });

    if (!response.ok) throw new Error(`Places autocomplete failed (${response.status})`);
    const data = await response.json();
    const suggestions = (data.suggestions || []).flatMap((item) => {
      const prediction = item.placePrediction;
      if (!prediction?.placeId || !prediction.text?.text) return [];
      return [{ placeId: prediction.placeId, displayName: prediction.text.text }];
    });
    return res.json({ suggestions });
  } catch (error) {
    return mapsError(res, error);
  }
});

router.post('/place-details', requireAuth, async (req, res) => {
  const placeId = String(req.body?.placeId || '').trim();
  const sessionToken = String(req.body?.sessionToken || '').trim();
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) {
    return res.status(400).json({ error: 'Invalid place identifier' });
  }

  try {
    const params = new URLSearchParams({ languageCode: process.env.GOOGLE_MAPS_LANGUAGE || 'en' });
    if (sessionToken) params.set('sessionToken', sessionToken);
    const response = await fetch(`${PLACES_BASE_URL}/places/${encodeURIComponent(placeId)}?${params}`, {
      headers: {
        'X-Goog-Api-Key': requireGoogleMapsKey(),
        'X-Goog-FieldMask': 'id,formattedAddress,location',
      },
    });

    if (!response.ok) throw new Error(`Place details failed (${response.status})`);
    const place = await response.json();
    if (!place.formattedAddress || !place.location) throw new Error('Place has no coordinates');
    return res.json({
      placeId: place.id || placeId,
      displayName: place.formattedAddress,
      coordinates: { lat: place.location.latitude, lon: place.location.longitude },
    });
  } catch (error) {
    return mapsError(res, error);
  }
});

router.get('/geocode', requireAuth, async (req, res) => {
  const address = String(req.query.address || '').trim();
  if (address.length < 3 || address.length > 300) {
    return res.status(400).json({ error: 'Invalid address' });
  }

  try {
    const params = new URLSearchParams({
      address,
      key: requireGoogleMapsKey(),
      region: (process.env.GOOGLE_MAPS_REGION || 'us').toLowerCase(),
      language: process.env.GOOGLE_MAPS_LANGUAGE || 'en',
    });
    const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${params}`);
    if (!response.ok) throw new Error(`Geocoding failed (${response.status})`);
    const data = await response.json();
    const result = data.results?.[0];
    if (!result?.geometry?.location) return res.status(404).json({ error: 'Address not found' });
    return res.json({
      displayName: result.formatted_address,
      coordinates: {
        lat: result.geometry.location.lat,
        lon: result.geometry.location.lng,
      },
    });
  } catch (error) {
    return mapsError(res, error);
  }
});

module.exports = router;
