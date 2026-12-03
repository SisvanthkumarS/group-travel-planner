import { apiDownload, apiRequest } from './client';
import type { ItineraryItem } from './types';

/** Active approved activities, in chronological order. */
export const getItinerary = (tripId: number) =>
  apiRequest<ItineraryItem[]>(`/trips/${tripId}/itinerary`);

/** Organizer only. Marks the activity CANCELLED; poll history is kept. */
export const cancelItineraryItem = (tripId: number, itemId: number) =>
  apiRequest<void>(`/trips/${tripId}/itinerary/${itemId}`, {
    method: 'DELETE',
  });

/** The active itinerary as an iCalendar (.ics) file for phone and computer calendars. */
export const downloadItineraryCalendar = (tripId: number) =>
  apiDownload(`/trips/${tripId}/itinerary.ics`);
