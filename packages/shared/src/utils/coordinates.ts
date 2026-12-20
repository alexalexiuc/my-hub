/**
 * Geographic coordinate utilities
 * - validateCoords(obj) — validates lat/lng ranges via Zod; requires both-or-neither; throws ZodError on invalid input
 * - isFiniteCoordinate(value) — type guard: true if value is a finite number
 * - hasValidLatLng(lat, lng) — true if both lat ([-90,90]) and lng ([-180,180]) are finite numbers
 * - parseCoordinatePair(value) — parses "lat, lng" string → { lat, lng } or null
 * - parseGeoUri(value) — parses "geo:lat,lng" URI → { lat, lng } or null
 * - containsPlusCode(value) — true if the string contains an Open Location Code / Plus Code
 * - isDirectMapUrl(value) — true for a link to a map app (Google Maps incl. short links, Apple Maps, Waze, OSM)
 * - mapsUrlFor(location) — a link that opens any location string (coords, geo URI, Plus Code, map link, address)
 */

import { z } from 'zod';

const CoordsSchema = z
  .object({
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
  })
  .refine(data => (data.lat == null) === (data.lng == null), {
    message: 'lat and lng must both be provided or both be absent',
  });

type Coords = z.infer<typeof CoordsSchema>;

/**
 * Validates that the input is an object with optional lat/lng properties in valid ranges.
 * If both lat and lng are null/undefined, the coordinates are considered absent (valid).
 * If both are provided, they must be within valid ranges (lat: [-90, 90], lng: [-180, 180]).
 * Throws a ZodError if only one coordinate is provided, or if values are out of range.
 */
export function validateCoords(obj: unknown): Coords {
  return CoordsSchema.parse(obj);
}

/** Type guard: returns true if value is a finite number (excludes NaN, Infinity, non-numbers). */
export function isFiniteCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Returns true if both lat and lng are finite numbers within valid geographic ranges.
 * lat must be in [-90, 90] and lng must be in [-180, 180].
 */
export function hasValidLatLng(lat: unknown, lng: unknown): lat is number {
  return isFiniteCoordinate(lat) && isFiniteCoordinate(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Parses a "lat, lng" string (e.g. "47.0105, 28.8638") into a coordinate object.
 * Returns null if the string does not match the expected format or coordinates are out of range.
 */
export function parseCoordinatePair(value: string): { lat: number; lng: number } | null {
  const match = value.match(/^\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!hasValidLatLng(lat, lng)) return null;
  return { lat, lng };
}

/**
 * Parses a geo URI (e.g. "geo:47.0105,28.8638" or "geo:47.0105,28.8638?q=...") into a coordinate object.
 * Returns null if the string is not a valid geo URI or coordinates are out of range.
 */
export function parseGeoUri(value: string): { lat: number; lng: number } | null {
  const match = value.match(/^geo:([-+]?\d+(?:\.\d+)?),([-+]?\d+(?:\.\d+)?)(?:[;?].*)?$/i);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!hasValidLatLng(lat, lng)) return null;
  return { lat, lng };
}

/**
 * Returns true if the string contains an Open Location Code (Plus Code), e.g. "8FVC9G8F+5W" or "2RFP+WM Chisinau".
 * Uses the standard Plus Code alphabet and format pattern.
 */
export function containsPlusCode(value: string): boolean {
  return /\b[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/i.test(value);
}

/** Google Maps search link for a free-text query (coordinates, Plus Code, address, place name). */
function googleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** True when `value` is a link to a map app: Google Maps (incl. maps.app.goo.gl), Apple Maps, Waze, OpenStreetMap. */
export function isDirectMapUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return (
      host === 'maps.app.goo.gl' ||
      host === 'maps.google.com' ||
      host === 'google.com' ||
      host.endsWith('.google.com') ||
      host === 'goo.gl' ||
      host === 'maps.apple.com' ||
      host.endsWith('.waze.com') ||
      host === 'waze.com' ||
      host.endsWith('.openstreetmap.org') ||
      host === 'openstreetmap.org'
    );
  } catch {
    return false;
  }
}

/**
 * A link that opens `location` on a map. Map links pass through as they are; "lat, lng" pairs and "geo:" URIs become a
 * Google Maps pin; anything else (Plus Code, address, place name) a Google Maps search. Null for a blank string.
 */
export function mapsUrlFor(location: string | null | undefined): string | null {
  const query = location?.trim();
  if (!query) return null;
  if (isDirectMapUrl(query)) return query;
  const coords = parseGeoUri(query) ?? parseCoordinatePair(query);
  return googleMapsSearchUrl(coords ? `${coords.lat},${coords.lng}` : query);
}
