import { describe, expect, it } from 'vitest';
import {
  attractionQuery,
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
