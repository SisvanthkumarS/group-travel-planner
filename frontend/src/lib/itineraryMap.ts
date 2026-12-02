import type { ItineraryItem, Proposal } from '../api/types';
import { eachDay, localDateKey } from './format';
import { hasCoords } from './map';

export type Stop = { item: ItineraryItem; number: number; mapped: boolean };

/**
 * Itinerary items for the map (F5), numbered 1..n in start-time order. The
 * same numbers label the markers and the list, and items without a location
 * keep their number in the list so the two always match.
 */
export function numberStops(items: ItineraryItem[]): Stop[] {
  return [...items]
    .sort(
      (a, b) =>
        Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
        a.item_id - b.item_id,
    )
    .map((item, i) => ({ item, number: i + 1, mapped: hasCoords(item) }));
}

/** Items on one trip day ('all' for every day), using the trip-local day groups. */
export function itemsForDay(
  days: { key: string; items: ItineraryItem[] }[],
  day: string,
): ItineraryItem[] {
  if (day === 'all') return days.flatMap((d) => d.items);
  return days.find((d) => d.key === day)?.items ?? [];
}

export type Day = { key: string; items: ItineraryItem[]; voting: Proposal[] };

/** Group items by the trip's calendar day across the whole trip, plus any stragglers. */
export function groupByDay(
  items: ItineraryItem[],
  voting: Proposal[],
  start: string,
  end: string,
  timeZone?: string,
): Day[] {
  const days = new Map<string, Day>();
  for (const key of eachDay(start, end))
    days.set(key, { key, items: [], voting: [] });
  const dayFor = (iso: string) => {
    const key = localDateKey(iso, timeZone);
    if (!days.has(key)) days.set(key, { key, items: [], voting: [] });
    return days.get(key)!;
  };
  for (const item of items) dayFor(item.starts_at).items.push(item);
  for (const p of voting) dayFor(p.starts_at).voting.push(p);
  return [...days.values()].sort((a, b) => a.key.localeCompare(b.key));
}
