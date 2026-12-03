import type { ItineraryItem } from '../api/types';
import { eachDay } from './format';
import { numberStops, type Stop } from './itineraryMap';
import { hasCoords, toLatLng, type LatLng } from './map';

/** One color per trip day, repeating after eight; dark enough for white numbers. */
export const DAY_COLORS = [
  '#1f4fd1',
  '#c2410c',
  '#0b6146',
  '#7c3aed',
  '#b4235a',
  '#0e7490',
  '#a16207',
  '#44546a',
];

export type RouteDay = {
  key: string;
  /** 1-based day of the trip, or null for activities outside the trip dates. */
  dayNumber: number | null;
  color: string;
  /** Numbered 1..n in time order within the day. */
  stops: Stop[];
  /** Mapped stops in order, for the route line. */
  path: LatLng[];
};

/**
 * The itinerary as routes, one per day that has activities. Colors follow the
 * day of the trip, so a day keeps its color whichever day filter is chosen.
 */
export function routeDays(
  days: { key: string; items: ItineraryItem[] }[],
  start: string,
  end: string,
): RouteDay[] {
  const tripDays = eachDay(start, end);
  return days
    .filter((d) => d.items.length > 0)
    .map((d) => {
      const index = tripDays.indexOf(d.key);
      const stops = numberStops(d.items);
      return {
        key: d.key,
        dayNumber: index >= 0 ? index + 1 : null,
        color:
          DAY_COLORS[
            (index >= 0 ? index : tripDays.length) % DAY_COLORS.length
          ],
        stops,
        path: stops
          .map((s) => s.item)
          .filter(hasCoords)
          .map(toLatLng),
      };
    });
}

/** Every mapped point of the chosen days, so the map frames all of them. */
export const routePoints = (days: RouteDay[]): LatLng[] =>
  days.flatMap((d) => d.path);
