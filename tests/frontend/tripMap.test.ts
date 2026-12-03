import { describe, expect, it } from 'vitest';
import type { ItineraryItem } from '../../frontend/src/api/types';
import { groupByDay } from '../../frontend/src/lib/itineraryMap';
import { fitPlan } from '../../frontend/src/lib/map';
import {
  DAY_COLORS,
  routeDays,
  routePoints,
} from '../../frontend/src/lib/tripMap';

const item = (
  id: number,
  startsAt: string,
  coords: [number, number] | null,
): ItineraryItem => ({
  item_id: id,
  trip_id: 1,
  proposal_id: id,
  title: `Item ${id}`,
  description: '',
  estimated_cost: '0',
  location: 'Somewhere',
  latitude: coords ? coords[0] : null,
  longitude: coords ? coords[1] : null,
  attraction_id: null,
  starts_at: startsAt,
  ends_at: startsAt,
  status: 'ACTIVE',
});

const WASHINGTON: [number, number] = [38.8977, -77.0365];
const NYC: [number, number] = [40.7115, -74.0134];

describe('trip map routes', () => {
  const items = [
    item(1, '2030-12-14T15:00:00Z', NYC),
    item(2, '2030-12-12T16:00:00Z', WASHINGTON),
    item(3, '2030-12-12T14:00:00Z', null),
    item(4, '2030-12-12T18:00:00Z', [38.8893, -77.0502]),
  ];
  const days = routeDays(
    groupByDay(items, [], '2030-12-12', '2030-12-16', 'UTC'),
    '2030-12-12',
    '2030-12-16',
  );

  it('keeps only days with activities, numbered within each day', () => {
    expect(days.map((d) => [d.key, d.dayNumber])).toEqual([
      ['2030-12-12', 1],
      ['2030-12-14', 3],
    ]);
    expect(days[0].stops.map((s) => [s.item.item_id, s.number])).toEqual([
      [3, 1],
      [2, 2],
      [4, 3],
    ]);
  });

  it('colors a day by its place in the trip, whatever is shown', () => {
    expect(days[0].color).toBe(DAY_COLORS[0]);
    expect(days[1].color).toBe(DAY_COLORS[2]);
  });

  it('draws each route through mapped stops only, in time order', () => {
    expect(days[0].path).toEqual([
      { lat: WASHINGTON[0], lng: WASHINGTON[1] },
      { lat: 38.8893, lng: -77.0502 },
    ]);
  });

  it('frames every stop across cities, not just the destination', () => {
    const plan = fitPlan(routePoints(days));
    expect(plan).toEqual({
      kind: 'bounds',
      south: 38.8893,
      west: -77.0502,
      north: NYC[0],
      east: NYC[1],
    });
  });

  it('gives activities outside the trip dates their own color', () => {
    const [late] = routeDays(
      groupByDay(
        [item(9, '2030-12-20T10:00:00Z', NYC)],
        [],
        '2030-12-12',
        '2030-12-13',
        'UTC',
      ),
      '2030-12-12',
      '2030-12-13',
    ).filter((d) => d.key === '2030-12-20');
    expect(late.dayNumber).toBeNull();
    expect(late.color).toBe(DAY_COLORS[2]);
  });
});
