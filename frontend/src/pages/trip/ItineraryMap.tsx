import { useState } from 'react';
import { useFetchAttraction } from '../../api/hooks';
import type { Attraction, ItineraryItem } from '../../api/types';
import type { MapMarker } from '../../components/MapView';
import { clock, parseDateOnly, shortDate, weekday } from '../../lib/format';
import { itemsForDay, numberStops } from '../../lib/itineraryMap';
import { useTripContext } from './context';
import { NewProposalModal } from './NewProposalModal';
import { AttractionExplorer } from './places/AttractionExplorer';

const dayName = (key: string) => {
  const d = parseDateOnly(key);
  return `${weekday(d)} ${shortDate(d)}`;
};

/**
 * The itinerary on a map (F5): approved activities numbered in time order for
 * the chosen day, the same numbered list underneath, and an optional layer of
 * places to visit that can start a proposal (F4).
 */
export function ItineraryMap({
  days,
}: {
  days: { key: string; items: ItineraryItem[] }[];
}) {
  const { trip } = useTripContext();
  const fetchAttraction = useFetchAttraction();
  const daysWithItems = days.filter((d) => d.items.length > 0);
  const [day, setDay] = useState('all');
  const [showPlaces, setShowPlaces] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [proposing, setProposing] = useState<Attraction | null>(null);

  const stops = numberStops(itemsForDay(days, day));
  const mapped = stops.filter((s) => s.mapped);
  const tz = trip.timezone;

  const markers: MapMarker[] = mapped.map(({ item, number }) => ({
    key: `s-${item.item_id}`,
    lat: item.latitude!,
    lng: item.longitude!,
    number,
    label: `${number}. ${item.title}`,
    variant: 'stop',
    popup: (
      <div className="map-popup">
        <h3 className="map-popup__title">
          {number}. {item.title}
        </h3>
        <span className="map-popup__meta mono">
          {weekday(new Date(item.starts_at), tz)} {clock(item.starts_at, tz)}–
          {clock(item.ends_at, tz)}
        </span>
        <span>{item.location}</span>
      </div>
    ),
  }));

  async function startProposal(id: number) {
    setBusyId(id);
    setStartError(null);
    try {
      setProposing(await fetchAttraction(id));
    } catch {
      setStartError('That place is no longer available.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="itinerary-map stack">
      <div className="itinerary-map__controls">
        <div className="segmented" role="group" aria-label="Day">
          {[{ key: 'all' }, ...daysWithItems].map((d) => (
            <button
              key={d.key}
              type="button"
              className="segmented__btn"
              aria-pressed={day === d.key}
              onClick={() => setDay(d.key)}
            >
              {d.key === 'all' ? 'All days' : dayName(d.key)}
            </button>
          ))}
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={showPlaces}
            onChange={(e) => setShowPlaces(e.target.checked)}
          />
          Show places to visit
        </label>
      </div>

      {startError && (
        <div className="form-error" role="alert">
          {startError}
        </div>
      )}

      <AttractionExplorer
        label="Itinerary map"
        actionLabel="Start a proposal"
        onAction={startProposal}
        busyId={busyId}
        baseMarkers={markers}
        showAttractions={showPlaces}
        fitTo={
          mapped.length
            ? mapped.map((s) => ({
                lat: s.item.latitude!,
                lng: s.item.longitude!,
              }))
            : undefined
        }
        height={420}
      >
        {(show) =>
          stops.length === 0 ? (
            <p className="map-note">
              Nothing on the itinerary
              {day === 'all' ? ' yet' : ' this day'}.
              {!showPlaces && ' Turn on “Show places to visit” to find ideas.'}
            </p>
          ) : (
            <ol className="stop-list" aria-label="Activities in order">
              {stops.map(({ item, number, mapped: onMap }) => (
                <li key={item.item_id} className="stop-list__item">
                  <span
                    className={`stop-list__num mono${onMap ? '' : ' stop-list__num--off'}`}
                    aria-hidden="true"
                  >
                    {number}
                  </span>
                  <div className="stop-list__text">
                    <strong>{item.title}</strong>
                    <span className="map-popup__meta mono">
                      {weekday(new Date(item.starts_at), tz)}{' '}
                      {clock(item.starts_at, tz)}–{clock(item.ends_at, tz)}
                    </span>
                    <span className="small">
                      {item.location}
                      {!onMap && (
                        <span className="muted"> · No map location</span>
                      )}
                    </span>
                  </div>
                  {onMap && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      aria-label={`Show ${item.title} on the map`}
                      onClick={() =>
                        show(`s-${item.item_id}`, {
                          lat: item.latitude!,
                          lng: item.longitude!,
                        })
                      }
                    >
                      Show
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )
        }
      </AttractionExplorer>

      {proposing && (
        <NewProposalModal
          initialAttraction={proposing}
          onClose={() => setProposing(null)}
        />
      )}
    </div>
  );
}
