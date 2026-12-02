import {
  attractionQuery,
  type AttractionFilters,
  type Bounds,
} from '../lib/attractions';
import { apiRequest } from './client';
import type { Attraction, AttractionSummary } from './types';

/** Markers ordered by name. Hidden attractions are never returned. */
export function listAttractions(
  bounds: Bounds | null,
  filters: AttractionFilters = {},
) {
  const query = attractionQuery(bounds, filters);
  return apiRequest<AttractionSummary[]>(
    `/attractions${query ? `?${query}` : ''}`,
  );
}

/** Full details; 404 once an attraction has been hidden. */
export const getAttraction = (attractionId: number) =>
  apiRequest<Attraction>(`/attractions/${attractionId}`);
