/** A visible map area. minLng > maxLng means the area crosses the 180° meridian. */
export type Bounds = {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
};

export type AttractionFilters = {
  category?: string;
  city?: string;
  q?: string;
  limit?: number;
};

/** The most markers one request can return; a full page means "zoom in". */
export const MAX_MARKERS = 200;

/** Attractions rarely change, so they are not polled. */
export const ATTRACTION_STALE_MS = 5 * 60_000;

const round3 = (n: number, dir: 'down' | 'up') =>
  (dir === 'down' ? Math.floor(n * 1000) : Math.ceil(n * 1000)) / 1000;

/** Wrap a longitude into [-180, 180]; maps report values past 180 after panning. */
export function wrapLng(lng: number): number {
  if (lng >= -180 && lng <= 180) return lng;
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

/**
 * The area to ask the API for: rounded outward to 3 decimals (about 100 m) so
 * tiny map movements reuse the cache, latitudes clamped, longitudes wrapped.
 * A view wider than the whole world asks for every longitude.
 */
export function normalizeBounds(b: Bounds): Bounds {
  const minLat = Math.max(-90, round3(b.minLat, 'down'));
  const maxLat = Math.min(90, round3(b.maxLat, 'up'));
  if (b.maxLng - b.minLng >= 360) {
    return { minLat, maxLat, minLng: -180, maxLng: 180 };
  }
  return {
    minLat,
    maxLat,
    minLng: round3(wrapLng(b.minLng), 'down'),
    maxLng: round3(wrapLng(b.maxLng), 'up'),
  };
}

/** Cache key for a map area; null means "no area" (search or default view). */
export function boundsKey(bounds: Bounds | null): string {
  if (!bounds) return 'all';
  const b = normalizeBounds(bounds);
  return [b.minLat, b.maxLat, b.minLng, b.maxLng]
    .map((n) => n.toFixed(3))
    .join(',');
}

/** Query string for GET /attractions: all four bounds or none, empty filters left out. */
export function attractionQuery(
  bounds: Bounds | null,
  filters: AttractionFilters = {},
): string {
  const params = new URLSearchParams();
  if (bounds) {
    const b = normalizeBounds(bounds);
    params.set('min_lat', String(b.minLat));
    params.set('max_lat', String(b.maxLat));
    params.set('min_lng', String(b.minLng));
    params.set('max_lng', String(b.maxLng));
  }
  for (const key of ['category', 'city', 'q'] as const) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  if (filters.limit !== undefined) params.set('limit', String(filters.limit));
  return params.toString();
}

/** Exactly a full page came back, so there may be more places than shown. */
export const mayHaveMore = (count: number, limit: number = MAX_MARKERS) =>
  count >= limit;

/** Common abbreviations travelers type as a destination. */
const DESTINATION_ALIASES: Record<string, string> = {
  nyc: 'New York',
  la: 'Los Angeles',
  sf: 'San Francisco',
  dc: 'Washington',
};

/** Generic words that place names in the attraction list usually leave out. */
const GENERIC_SUFFIX = /\s+(city|town|downtown|area|metro|metropolitan area)$/i;

/**
 * Searches to try, in order, when centring a map on a trip destination. The
 * attraction list stores short city names ("New York"), while travelers type
 * "New York City", "NYC" or "New York, USA", which would match nothing.
 */
export function destinationSearchTerms(destination: string): string[] {
  const terms: string[] = [];
  const add = (term: string | undefined) => {
    const clean = term?.replace(/\s+/g, ' ').trim();
    if (clean && !terms.some((t) => t.toLowerCase() === clean.toLowerCase()))
      terms.push(clean);
  };
  const variants = (part: string) => {
    add(part);
    add(part.replace(GENERIC_SUFFIX, ''));
    add(DESTINATION_ALIASES[part.trim().toLowerCase()]);
  };
  variants(destination);
  for (const part of destination.split(/[,/(|)]/)) variants(part);
  return terms;
}
