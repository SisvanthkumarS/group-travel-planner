import { useAttractionsInBounds, useItinerary } from '../../../api/hooks';
import { hasCoords, toLatLng, type LatLng } from '../../../lib/map';
import { useTripContext } from '../context';

/**
 * Where a trip's maps open (decision D3): the itinerary's places if any have a
 * location, otherwise attractions matching the trip destination, otherwise
 * empty, which the map shows as a wide view.
 */
export function useStartView(): LatLng[] {
  const { trip } = useTripContext();
  const itinerary = useItinerary(trip.trip_id);
  const planned = (itinerary.data ?? []).filter(hasCoords).map(toLatLng);
  const nearDestination = useAttractionsInBounds(
    null,
    { q: trip.destination, limit: 50 },
    planned.length === 0,
  );
  if (planned.length) return planned;
  return (nearDestination.data ?? []).map(toLatLng);
}
