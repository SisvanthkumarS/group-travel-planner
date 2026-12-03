import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './client';

/** Retrying a 4xx never helps: the request itself is wrong or forbidden. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < 2;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        staleTime: 10_000,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });
}

// Keys are nested under the trip so invalidating ['trips', id] refreshes
// that trip's details, proposals and itinerary together.
export const queryKeys = {
  trips: ['trips'] as const,
  trip: (tripId: number) => ['trips', tripId] as const,
  proposals: (tripId: number) => ['trips', tripId, 'proposals'] as const,
  itinerary: (tripId: number) => ['trips', tripId, 'itinerary'] as const,
  chat: (tripId: number) => ['trips', tripId, 'chat'] as const,
  chatContext: (tripId: number) => ['trips', tripId, 'chat-context'] as const,
  invitations: ['invitations'] as const,
  // Attractions are global, not per trip, so they live outside the trip tree.
  attractions: ['attractions'] as const,
  attractionMarkers: (boundsKey: string, filters: object) =>
    ['attractions', 'map', boundsKey, filters] as const,
  attraction: (attractionId: number) => ['attractions', attractionId] as const,
  destinationSuggestions: (q: string) =>
    ['destinations', 'suggestions', q] as const,
  // Cleared with everything else on sign-out (queryClient.clear()).
  notifications: ['notifications'] as const,
  notificationList: (unreadOnly: boolean) =>
    ['notifications', 'list', unreadOnly ? 'unread' : 'all'] as const,
  notificationLists: ['notifications', 'list'] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
  notificationPreferences: ['notifications', 'preferences'] as const,
};
