import { describe, expect, it } from 'vitest';
import type { Attraction } from '../../frontend/src/api/types';
import {
  addMinutesLocal,
  buildProposalBody,
  foreignCurrency,
  pickedFrom,
  placeAfterRename,
  placeError,
  prefillFromAttraction,
  suggestedEnd,
  type Place,
  type ProposalFormFields,
} from '../../frontend/src/lib/proposalLocation';
import { fitPlan, hasCoords } from '../../frontend/src/lib/map';

const PARK: Attraction = {
  attraction_id: 3,
  name: 'Central Park',
  latitude: 40.7829,
  longitude: -73.9654,
  category: 'Park',
  city: 'New York',
  summary: 'An 843-acre park in the middle of Manhattan.',
  country: 'USA',
  address: 'New York, NY',
  description: null,
  image_url: null,
  opening_hours: '6 AM to 1 AM',
  suggested_duration_minutes: 120,
  typical_cost: '0.00',
  currency: 'USD',
};

const FIELDS: ProposalFormFields = {
  title: '',
  location: '',
  starts_at: '2030-07-12T10:00',
  ends_at: '2030-07-12T12:00',
  estimated_cost: '0',
  description: '',
};
const TZ = 'America/New_York';
const fromPark: Place = { mode: 'attraction', attraction: pickedFrom(PARK) };

describe('proposal body for each place mode (F3)', () => {
  it('mode A sends attraction_id and never a location or coordinates', () => {
    const body = buildProposalBody(
      fromPark,
      prefillFromAttraction(FIELDS, {}, PARK),
      TZ,
    );
    expect(body).toEqual({
      attraction_id: 3,
      title: 'Central Park',
      description: 'An 843-acre park in the middle of Manhattan.',
      estimated_cost: 0,
      starts_at: '2030-07-12T10:00:00-04:00',
      ends_at: '2030-07-12T12:00:00-04:00',
    });
    expect(body).not.toHaveProperty('location');
    expect(body).not.toHaveProperty('latitude');
  });

  it('mode B sends the typed name with both coordinates', () => {
    const body = buildProposalBody(
      { mode: 'pin', pin: { lat: 40.8008, lng: -73.972 } },
      {
        ...FIELDS,
        title: 'Picnic',
        description: 'Bring snacks',
        estimated_cost: '5',
        location: ' Riverside lawn ',
      },
      TZ,
    );
    expect(body).toMatchObject({
      location: 'Riverside lawn',
      latitude: 40.8008,
      longitude: -73.972,
      estimated_cost: 5,
    });
    expect(body).not.toHaveProperty('attraction_id');
  });

  it('mode B keeps a pin at 0, 0', () => {
    const body = buildProposalBody(
      { mode: 'pin', pin: { lat: 0, lng: 0 } },
      { ...FIELDS, location: 'Null Island' },
      TZ,
    );
    expect(body).toMatchObject({ latitude: 0, longitude: 0 });
  });

  it('mode C sends the typed name only, as before', () => {
    const body = buildProposalBody(
      { mode: 'text' },
      { ...FIELDS, location: 'Hotel lobby' },
      TZ,
    );
    expect(body).toMatchObject({ location: 'Hotel lobby' });
    expect(body).not.toHaveProperty('latitude');
    expect(body).not.toHaveProperty('attraction_id');
  });
});

describe('choosing and renaming an attraction', () => {
  it('prefills title, description, cost and place name', () => {
    const f = prefillFromAttraction(
      FIELDS,
      {},
      { ...PARK, typical_cost: '42.50' },
    );
    expect(f).toMatchObject({
      location: 'Central Park',
      title: 'Central Park',
      estimated_cost: '42.5',
    });
  });

  it('keeps what the traveler already typed', () => {
    const f = prefillFromAttraction(
      { ...FIELDS, title: 'Morning run', estimated_cost: '3' },
      { title: true, estimated_cost: true },
      PARK,
    );
    expect(f.title).toBe('Morning run');
    expect(f.estimated_cost).toBe('3');
    expect(f.description).toBe(PARK.summary);
  });

  it('uses 0 when the attraction has no typical cost', () => {
    expect(
      prefillFromAttraction(FIELDS, {}, { ...PARK, typical_cost: null })
        .estimated_cost,
    ).toBe('0');
  });

  it('renaming switches to a typed place that keeps the spot as a pin', () => {
    expect(placeAfterRename(fromPark, 'Central Park lawn')).toEqual({
      mode: 'pin',
      pin: { lat: 40.7829, lng: -73.9654 },
    });
    expect(placeAfterRename(fromPark, 'Central Park')).toBe(fromPark);
    const typed: Place = { mode: 'text' };
    expect(placeAfterRename(typed, 'anything')).toBe(typed);
  });

  it('flags a non-dollar typical price', () => {
    expect(foreignCurrency(fromPark)).toBeNull();
    const louvre: Place = {
      mode: 'attraction',
      attraction: { ...pickedFrom(PARK), currency: 'eur' },
    };
    expect(foreignCurrency(louvre)).toBe('EUR');
    expect(foreignCurrency({ mode: 'text' })).toBeNull();
  });
});

describe('suggested end time', () => {
  it('is start plus the usual visit length, on the trip clock', () => {
    expect(suggestedEnd('2030-07-12T10:00', fromPark, {})).toBe(
      '2030-07-12T12:00',
    );
    expect(addMinutesLocal('2030-07-12T23:30', 90)).toBe('2030-07-13T01:00');
  });

  it('leaves an end time the traveler set alone', () => {
    expect(
      suggestedEnd('2030-07-12T10:00', fromPark, { ends_at: true }),
    ).toBeNull();
    expect(suggestedEnd('2030-07-12T10:00', { mode: 'text' }, {})).toBeNull();
    expect(suggestedEnd('', fromPark, {})).toBeNull();
  });
});

describe('place errors and coordinates', () => {
  it('explains a hidden attraction and a bad pin', () => {
    expect(placeError({ attraction_id: 'Unknown attraction.' })).toMatch(
      /no longer available/,
    );
    expect(placeError({ latitude: 'x' })).toMatch(/pin/);
    expect(placeError({ title: 'x' })).toBeNull();
  });

  it('treats 0 as a real coordinate', () => {
    expect(hasCoords({ latitude: 0, longitude: 0 })).toBe(true);
    expect(hasCoords({ latitude: 0, longitude: null })).toBe(false);
    expect(hasCoords({})).toBe(false);
  });

  it('frames none, one or many points', () => {
    expect(fitPlan([])).toEqual({ kind: 'none' });
    expect(fitPlan([{ lat: 1, lng: 2 }])).toEqual({
      kind: 'point',
      center: { lat: 1, lng: 2 },
    });
    expect(
      fitPlan([
        { lat: 1, lng: 2 },
        { lat: -1, lng: 5 },
      ]),
    ).toEqual({
      kind: 'bounds',
      south: -1,
      west: 2,
      north: 1,
      east: 5,
    });
  });
});

import { itemsForDay, numberStops } from '../../frontend/src/lib/itineraryMap';
import type { ItineraryItem } from '../../frontend/src/api/types';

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

describe('itinerary map numbering (F5)', () => {
  const items = [
    item(1, '2030-07-12T15:00:00Z', [40.7, -74]),
    item(2, '2030-07-12T09:00:00Z', null),
    item(3, '2030-07-12T12:00:00Z', [0, 0]),
  ];

  it('numbers stops in start-time order, mapped or not', () => {
    expect(
      numberStops(items).map((s) => [s.item.item_id, s.number, s.mapped]),
    ).toEqual([
      [2, 1, false],
      [3, 2, true],
      [1, 3, true],
    ]);
  });

  it('plots an item at latitude 0, longitude 0', () => {
    expect(
      numberStops([item(9, '2030-07-12T12:00:00Z', [0, 0])])[0].mapped,
    ).toBe(true);
  });

  it('filters by trip day or shows every day', () => {
    const days = [
      { key: '2030-07-12', items: [items[0]] },
      { key: '2030-07-13', items: [items[1], items[2]] },
    ];
    expect(itemsForDay(days, '2030-07-13')).toHaveLength(2);
    expect(itemsForDay(days, 'all')).toHaveLength(3);
    expect(itemsForDay(days, '2030-08-01')).toEqual([]);
  });
});
