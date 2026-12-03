import { apiRequest } from './client';
import type { DestinationSuggestion } from './types';

/** Places to offer while a destination is typed. Never fails because map search is down. */
export const suggestDestinations = (q: string, limit = 6) =>
  apiRequest<DestinationSuggestion[]>(
    `/destinations/suggestions?${new URLSearchParams({ q, limit: String(limit) })}`,
  );
