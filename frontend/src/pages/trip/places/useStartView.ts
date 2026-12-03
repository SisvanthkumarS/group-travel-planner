import { useAttractionSearches, useItinerary } from '../../../api/hooks';
import { destinationSearchTerms } from '../../../lib/attractions';
import {
  areaCorners,
  hasCoords,
  toLatLng,
  type LatLng,
} from '../../../lib/map';
import { useTripContext } from '../context';

/**
 * Where a trip's maps open (decision D3), in order of preference:
 *   1. the itinerary's places, if any have a location;
 *   2. the destination's area, looked up by the server when the trip was saved;
 *   3. attractions matching the destination, tried as typed and then simplified
 *      ("New York City" -> "New York", "NYC" -> "New York");
 *   4. nothing, which the map shows as a wide view.
 */
export function useStartView(): LatLng[] {
  const { trip } = useTripContext();
  const itinerary = useItinerary(trip.trip_id);
  const planned = (itinerary.data ?? []).filter(hasCoords).map(toLatLng);
  const destination = areaCorners(trip.destination_location);
  const searches = useAttractionSearches(
    destinationSearchTerms(trip.destination),
    50,
    planned.length === 0 && destination.length === 0,
  );
  if (planned.length) return planned;
  if (destination.length) return destination;
  const match = searches.find((s) => s.data && s.data.length > 0);
  return (match?.data ?? []).map(toLatLng);
}
