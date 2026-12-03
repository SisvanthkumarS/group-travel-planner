import type { Attraction, CreateProposalRequest, Proposal } from '../api/types';
import { fromDateTimeLocal } from './format';
import type { LatLng } from './map';

/** What the proposal form needs to remember about a chosen attraction. */
export type PickedAttraction = {
  attractionId: number;
  name: string;
  point: LatLng;
  currency: string | null;
  durationMinutes: number | null;
};

/**
 * Where the activity happens (F3). The place name the traveler sees is always
 * the form's `location` field; coordinates are never shown.
 *   attraction: chosen from the map; the server copies name and coordinates.
 *   pin: a typed name plus a pin the traveler dropped.
 *   text: a typed name only.
 */
export type Place =
  | { mode: 'attraction'; attraction: PickedAttraction }
  | { mode: 'pin'; pin: LatLng }
  | { mode: 'text' };

export type ProposalFormFields = {
  title: string;
  location: string;
  starts_at: string; // datetime-local, on the trip's clock
  ends_at: string;
  estimated_cost: string;
  description: string;
};

/** Fields the traveler has typed in, which a later attraction choice must not overwrite. */
export type Touched = Partial<
  Record<'title' | 'description' | 'estimated_cost' | 'ends_at', boolean>
>;

export const pickedFrom = (a: Attraction): PickedAttraction => ({
  attractionId: a.attraction_id,
  name: a.name,
  point: { lat: a.latitude, lng: a.longitude },
  currency: a.currency,
  durationMinutes: a.suggested_duration_minutes,
});

/**
 * The place of a saved proposal, for editing it. Its name is the proposal's
 * location; price and visit length are unknown here, so no hints are shown.
 */
export function placeOfProposal(
  p: Pick<Proposal, 'attraction_id' | 'location' | 'latitude' | 'longitude'>,
): Place {
  const pinned = p.latitude != null && p.longitude != null;
  if (p.attraction_id != null && pinned)
    return {
      mode: 'attraction',
      attraction: {
        attractionId: p.attraction_id,
        name: p.location,
        point: { lat: p.latitude!, lng: p.longitude! },
        currency: null,
        durationMinutes: null,
      },
    };
  if (pinned)
    return { mode: 'pin', pin: { lat: p.latitude!, lng: p.longitude! } };
  return { mode: 'text' };
}

/** Add minutes to a datetime-local value as wall-clock time on the trip's calendar. */
export function addMinutesLocal(local: string, minutes: number): string {
  const [date, time] = local.split('T');
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi + minutes));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

/** Suggested end time: start plus the attraction's usual visit, unless the end was set by hand. */
export function suggestedEnd(
  startsAt: string,
  place: Place,
  touched: Touched,
): string | null {
  if (touched.ends_at || !startsAt) return null;
  if (place.mode !== 'attraction') return null;
  const minutes = place.attraction.durationMinutes;
  return minutes != null && minutes > 0
    ? addMinutesLocal(startsAt, minutes)
    : null;
}

/**
 * Choosing an attraction: the place name becomes its name, and the title,
 * description and cost are filled in unless the traveler already typed them.
 */
export function prefillFromAttraction(
  fields: ProposalFormFields,
  touched: Touched,
  a: Attraction,
): ProposalFormFields {
  const cost = a.typical_cost != null ? String(Number(a.typical_cost)) : '0';
  return {
    ...fields,
    location: a.name,
    title: touched.title ? fields.title : a.name,
    description: touched.description ? fields.description : a.summary,
    estimated_cost: touched.estimated_cost ? fields.estimated_cost : cost,
  };
}

/**
 * Typing over an attraction's name turns it into a typed place that keeps the
 * attraction's spot as a pin, because the API rejects a renamed attraction.
 */
export function placeAfterRename(place: Place, name: string): Place {
  if (place.mode === 'attraction' && name !== place.attraction.name)
    return { mode: 'pin', pin: place.attraction.point };
  return place;
}

/** POST /trips/{id}/proposals body for each mode. */
export function buildProposalBody(
  place: Place,
  fields: ProposalFormFields,
  timeZone: string,
): CreateProposalRequest {
  const common = {
    title: fields.title.trim(),
    description: fields.description.trim(),
    estimated_cost: Number(fields.estimated_cost),
    starts_at: fromDateTimeLocal(fields.starts_at, timeZone),
    ends_at: fromDateTimeLocal(fields.ends_at, timeZone),
  };
  if (place.mode === 'attraction')
    // The server copies the name and coordinates; sending them is a 422.
    return { ...common, attraction_id: place.attraction.attractionId };
  if (place.mode === 'pin')
    return {
      ...common,
      location: fields.location.trim(),
      latitude: place.pin.lat,
      longitude: place.pin.lng,
    };
  return { ...common, location: fields.location.trim() };
}

/** A 422 about the place, in words, or null. attraction_id means it was hidden meanwhile. */
export function placeError(fieldErrors: Record<string, string>): string | null {
  if (fieldErrors.attraction_id)
    return 'That place is no longer available. Pick another place or type one in.';
  if (fieldErrors.latitude || fieldErrors.longitude)
    return 'That pin could not be saved. Move it or remove it.';
  return null;
}

/** The attraction's typical price is in another currency than the $ shown. */
export const foreignCurrency = (place: Place): string | null =>
  place.mode === 'attraction' &&
  place.attraction.currency &&
  place.attraction.currency.toUpperCase() !== 'USD'
    ? place.attraction.currency.toUpperCase()
    : null;
