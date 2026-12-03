/** A point on the map. Coordinates are for drawing only; never show them to travelers. */
export type LatLng = { lat: number; lng: number };

/**
 * Tile source (team decision D1). OpenStreetMap's public tiles are fine for
 * development; set VITE_MAP_TILE_URL and VITE_MAP_ATTRIBUTION to switch to a
 * production provider without a code change.
 */
export const TILE_URL: string =
  import.meta.env.VITE_MAP_TILE_URL ||
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION: string =
  import.meta.env.VITE_MAP_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** Wide view used when nothing on the trip has a location yet. */
export const WORLD_VIEW = { center: { lat: 25, lng: 0 }, zoom: 2 };

/** Zoom for a single place: close enough to see the street around it. */
export const PLACE_ZOOM = 15;

/** Map moves settle for this long before markers are reloaded. */
export const BOUNDS_DEBOUNCE_MS = 300;

/**
 * Both coordinates present. 0 is a real latitude and longitude, so compare
 * with null, never with truthiness.
 */
export function hasCoords<
  T extends { latitude?: number | null; longitude?: number | null },
>(x: T): x is T & { latitude: number; longitude: number } {
  return x.latitude != null && x.longitude != null;
}

export const toLatLng = (x: {
  latitude: number;
  longitude: number;
}): LatLng => ({
  lat: x.latitude,
  lng: x.longitude,
});

/** How to frame a set of points: nothing, one place, or a box around all of them. */
export type FitPlan =
  | { kind: 'none' }
  | { kind: 'point'; center: LatLng }
  | {
      kind: 'bounds';
      south: number;
      west: number;
      north: number;
      east: number;
    };

export function fitPlan(points: LatLng[]): FitPlan {
  if (points.length === 0) return { kind: 'none' };
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const west = Math.min(...lngs);
  const east = Math.max(...lngs);
  if (south === north && west === east)
    return { kind: 'point', center: points[0] };
  return { kind: 'bounds', south, west, north, east };
}

/** Stable key for a set of points, so the map refits only when they change. */
export const pointsKey = (points: LatLng[]) =>
  points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');

/** A destination's stored map area, as returned with every trip. */
export type DestinationArea = {
  south: number;
  west: number;
  north: number;
  east: number;
};

/**
 * Two corners that frame a destination's area. An area crossing the 180°
 * meridian has east < west; shifting east by 360 keeps the box on one side.
 */
export function areaCorners(
  area: DestinationArea | null | undefined,
): LatLng[] {
  if (!area) return [];
  const east = area.east < area.west ? area.east + 360 : area.east;
  return [
    { lat: area.south, lng: area.west },
    { lat: area.north, lng: east },
  ];
}
