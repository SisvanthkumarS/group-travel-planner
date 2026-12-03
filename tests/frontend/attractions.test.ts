import { describe, expect, it } from 'vitest';
import { areaCorners, fitPlan } from '../../frontend/src/lib/map';
import {
  attractionQuery,
  destinationSearchTerms,
  boundsKey,
  mayHaveMore,
  normalizeBounds,
  wrapLng,
} from '../../frontend/src/lib/attractions';

const NYC = {
  minLat: 40.70123,
  maxLat: 40.80987,
  minLng: -74.02031,
  maxLng: -73.93012,
};

describe('map bounds', () => {
  it('rounds outward to 3 decimals so the visible area stays covered', () => {
    expect(normalizeBounds(NYC)).toEqual({
      minLat: 40.701,
      maxLat: 40.81,
      minLng: -74.021,
      maxLng: -73.93,
    });
  });

  it('gives tiny map movements the same cache key', () => {
    const nudged = { ...NYC, minLat: 40.70129, maxLat: 40.80981 };
    expect(boundsKey(nudged)).toBe(boundsKey(NYC));
    expect(boundsKey(NYC)).toBe('40.701,40.810,-74.021,-73.930');
  });

  it('uses one key for "no area"', () => {
    expect(boundsKey(null)).toBe('all');
  });

  it('wraps longitudes past 180 and keeps a view across the meridian as min > max', () => {
    expect(wrapLng(190)).toBe(-170);
    expect(wrapLng(-190)).toBe(170);
    expect(wrapLng(45)).toBe(45);
    const fiji = normalizeBounds({
      minLat: -20,
      maxLat: -15,
      minLng: 175,
      maxLng: 185,
    });
    expect(fiji.minLng).toBe(175);
    expect(fiji.maxLng).toBe(-175);
  });

  it('asks for every longitude when the view is wider than the world', () => {
    expect(
      normalizeBounds({ minLat: -100, maxLat: 100, minLng: -300, maxLng: 300 }),
    ).toEqual({ minLat: -90, maxLat: 90, minLng: -180, maxLng: 180 });
  });

  it('keeps 0 as a real coordinate', () => {
    const gulf = normalizeBounds({
      minLat: -1,
      maxLat: 0,
      minLng: 0,
      maxLng: 1,
    });
    expect(gulf).toEqual({ minLat: -1, maxLat: 0, minLng: 0, maxLng: 1 });
  });
});

describe('GET /attractions query string', () => {
  it('sends all four bounds together, plus the limit', () => {
    const q = new URLSearchParams(attractionQuery(NYC, { limit: 200 }));
    expect(Object.fromEntries(q)).toEqual({
      min_lat: '40.701',
      max_lat: '40.81',
      min_lng: '-74.021',
      max_lng: '-73.93',
      limit: '200',
    });
  });

  it('sends no bounds for a search, and drops blank filters', () => {
    expect(
      attractionQuery(null, { q: ' New York ', city: '  ', category: '' }),
    ).toBe('q=New+York');
    expect(attractionQuery(null)).toBe('');
  });

  it('flags a full page so the map can say "zoom in"', () => {
    expect(mayHaveMore(200)).toBe(true);
    expect(mayHaveMore(199)).toBe(false);
  });
});

describe('destinationSearchTerms', () => {
  it('tries the destination as typed, then simpler names', () => {
    expect(destinationSearchTerms('New York City')).toEqual([
      'New York City',
      'New York',
    ]);
    expect(destinationSearchTerms('New York City, USA')).toEqual([
      'New York City, USA',
      'New York City',
      'New York',
      'USA',
    ]);
  });

  it('expands common abbreviations', () => {
    expect(destinationSearchTerms('NYC')).toEqual(['NYC', 'New York']);
    expect(destinationSearchTerms(' sf ')).toEqual(['sf', 'San Francisco']);
  });

  it('keeps plain names and drops duplicates and blanks', () => {
    expect(destinationSearchTerms('Paris')).toEqual(['Paris']);
    expect(destinationSearchTerms('Tokyo, tokyo,')).toEqual([
      'Tokyo, tokyo,',
      'Tokyo',
    ]);
    expect(destinationSearchTerms('Kansas City')).toEqual([
      'Kansas City',
      'Kansas',
    ]);
  });
});

describe('areaCorners', () => {
  it('frames a stored destination area', () => {
    const corners = areaCorners({
      south: 40.5,
      west: -74.3,
      north: 40.9,
      east: -73.7,
    });
    expect(corners).toEqual([
      { lat: 40.5, lng: -74.3 },
      { lat: 40.9, lng: -73.7 },
    ]);
    expect(fitPlan(corners)).toEqual({
      kind: 'bounds',
      south: 40.5,
      west: -74.3,
      north: 40.9,
      east: -73.7,
    });
  });

  it('keeps an area that crosses 180° on one side and ignores a missing area', () => {
    expect(
      areaCorners({ south: -20, west: 177, north: -12, east: -178 }),
    ).toEqual([
      { lat: -20, lng: 177 },
      { lat: -12, lng: 182 },
    ]);
    expect(areaCorners(null)).toEqual([]);
    expect(areaCorners(undefined)).toEqual([]);
  });
});
