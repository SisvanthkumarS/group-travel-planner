import { useState } from 'react';
import {
  useAttractionsByIds,
  useFetchAttraction,
  useItinerary,
} from '../../api/hooks';
import type { Attraction, ItineraryItem } from '../../api/types';
import { QueryError } from '../../components/bits';
import type { MapLine, MapMarker } from '../../components/MapView';
import {
  clock,
  money,
  parseDateOnly,
  shortDate,
  weekday,
} from '../../lib/format';
import { groupByDay } from '../../lib/itineraryMap';
import { hasCoords, type LatLng } from '../../lib/map';
import { routeDays, routePoints, type RouteDay } from '../../lib/tripMap';
import { useTripContext } from './context';
import { NewProposalModal } from './NewProposalModal';
import { visitLength } from './places/AttractionDetails';
import { AttractionExplorer } from './places/AttractionExplorer';

const dayTitle = (day: RouteDay) =>
  day.dayNumber ? `Day ${day.dayNumber}` : 'Outside trip dates';

const dayDate = (key: string) => {
  const d = parseDateOnly(key);
  return `${weekday(d)} ${shortDate(d)}`;
};

const stopKey = (item: ItineraryItem) => `s-${item.item_id}`;

/** The introduction shown on a stop's pop-up and in the route list. */
function StopCard({
  day,
  number,
  item,
  attraction,
  timeZone,
}: {
  day: RouteDay;
  number: number;
  item: ItineraryItem;
  attraction?: Attraction;
  timeZone: string;
}) {
  const summary = item.place_summary ?? attraction?.summary ?? null;
  const about =
    summary && summary.trim() !== item.description.trim() ? summary : null;
  const facts = [
    Number(item.estimated_cost) > 0
      ? `Est. ${money(item.estimated_cost)} per traveler`
      : 'Free',
    attraction?.suggested_duration_minutes
      ? `Usual visit ${visitLength(attraction.suggested_duration_minutes)}`
      : null,
    attraction?.opening_hours ?? null,
  ].filter(Boolean);
  return (
    <div className="stop-card">
      {attraction?.image_url && (
        <img
          className="stop-card__image"
          src={attraction.image_url}
          alt=""
          loading="lazy"
        />
      )}
      <span className="stop-card__day mono" style={{ color: day.color }}>
        {dayTitle(day).toUpperCase()} · {dayDate(day.key)} ·{' '}
        {clock(item.starts_at, timeZone)}–{clock(item.ends_at, timeZone)}
      </span>
      <h3 className="stop-card__title">
        <span className="stop-card__num" style={{ background: day.color }}>
          {number}
        </span>
        {item.title}
      </h3>
      <span className="stop-card__where">
        {item.location}
        {attraction?.category && ` · ${attraction.category}`}
      </span>
      {item.description.trim() && (
        <p className="stop-card__text">{item.description}</p>
      )}
      {about && (
        <p className="stop-card__about">
          <strong>About the place.</strong> {about}
        </p>
      )}
      <span className="stop-card__facts">{facts.join(' · ')}</span>
    </div>
  );
}

/**
 * The trip on a map: every approved activity as a numbered stop, one colored
 * route per day, and a side list with each activity's introduction. The map
 * frames all stops, so a trip across several cities shows all of them.
 */
export function MapTab() {
  const { trip } = useTripContext();
  const itinerary = useItinerary(trip.trip_id);
  const fetchAttraction = useFetchAttraction();
  const [day, setDay] = useState('all');
  const [showPlaces, setShowPlaces] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [proposing, setProposing] = useState<Attraction | null>(null);

  const items = itinerary.data ?? [];
  const attractionIds = [
    ...new Set(
      items
        .map((i) => i.attraction_id)
        .filter((id): id is number => id != null),
    ),
  ];
  const attractionQueries = useAttractionsByIds(attractionIds);
  const attractions = new Map<number, Attraction>();
  attractionQueries.forEach((q) => {
    if (q.data) attractions.set(q.data.attraction_id, q.data);
  });

  if (itinerary.data === undefined)
    return itinerary.error ? (
      <QueryError error={itinerary.error} onRetry={() => itinerary.refetch()} />
    ) : (
      <p className="muted" role="status">
        Loading map…
      </p>
    );

  const tz = trip.timezone;
  const all = routeDays(
    groupByDay(items, [], trip.start_date, trip.end_date, tz),
    trip.start_date,
    trip.end_date,
  );
  const shown = day === 'all' ? all : all.filter((d) => d.key === day);
  const points = routePoints(shown);
  const stopCount = shown.reduce((n, d) => n + d.stops.length, 0);
  const unmapped = shown.reduce(
    (n, d) => n + d.stops.filter((s) => !s.mapped).length,
    0,
  );
  const attractionOf = (item: ItineraryItem) =>
    item.attraction_id != null
      ? attractions.get(item.attraction_id)
      : undefined;

  const markers: MapMarker[] = shown.flatMap((d) =>
    d.stops
      .filter((s) => s.mapped && hasCoords(s.item))
      .map(({ item, number }) => ({
        key: stopKey(item),
        lat: item.latitude!,
        lng: item.longitude!,
        number,
        color: d.color,
        label: `${dayTitle(d)}, stop ${number}: ${item.title}`,
        variant: 'stop' as const,
        wide: true,
        popup: (
          <StopCard
            day={d}
            number={number}
            item={item}
            attraction={attractionOf(item)}
            timeZone={tz}
          />
        ),
      })),
  );
  const lines: MapLine[] = shown
    .filter((d) => d.path.length > 1)
    .map((d) => ({ key: d.key, points: d.path, color: d.color }));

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

  const routeList = (
    show: (key: string, at: LatLng) => void,
    selectedKey: string | null,
  ) => (
    <section className="route-panel" aria-label="Itinerary route">
      <header className="route-panel__head">
        <h2 className="route-panel__title">Route</h2>
        <span className="mono small muted">
          {stopCount} {stopCount === 1 ? 'STOP' : 'STOPS'} · {shown.length}{' '}
          {shown.length === 1 ? 'DAY' : 'DAYS'}
        </span>
      </header>
      {shown.length === 0 ? (
        <div className="route-panel__empty">
          <p>Nothing on the itinerary yet.</p>
          <p className="small muted">
            Approved activities show up here as a route for each day. Turn on
            “Show places to visit” to find ideas and start a proposal.
          </p>
        </div>
      ) : (
        <div className="route-panel__days">
          {shown.map((d) => (
            <section key={d.key} className="route-day">
              <h3 className="route-day__title">
                <span
                  className="route-day__dot"
                  style={{ background: d.color }}
                  aria-hidden="true"
                />
                {dayTitle(d)}
                <span className="route-day__date mono">{dayDate(d.key)}</span>
              </h3>
              <ol className="route-day__stops">
                {d.stops.map(({ item, number, mapped }) => {
                  const selected = selectedKey === stopKey(item);
                  const body = (
                    <>
                      <span
                        className="route-stop__num mono"
                        style={{ background: mapped ? d.color : undefined }}
                        aria-hidden="true"
                      >
                        {number}
                      </span>
                      <span className="route-stop__text">
                        <span className="route-stop__time mono">
                          {clock(item.starts_at, tz)}–{clock(item.ends_at, tz)}
                        </span>
                        <strong className="route-stop__title">
                          {item.title}
                        </strong>
                        <span className="route-stop__where">
                          {item.location}
                          {!mapped && ' · No map location'}
                        </span>
                        {item.description.trim() && (
                          <span className="route-stop__desc">
                            {item.description}
                          </span>
                        )}
                      </span>
                    </>
                  );
                  return (
                    <li
                      key={item.item_id}
                      className={`route-stop${selected ? ' route-stop--selected' : ''}${mapped ? '' : ' route-stop--off'}`}
                      style={selected ? { borderColor: d.color } : undefined}
                    >
                      {mapped ? (
                        <button
                          type="button"
                          className="route-stop__btn"
                          aria-label={`Show ${item.title} on the map`}
                          aria-pressed={selected}
                          onClick={() =>
                            show(stopKey(item), {
                              lat: item.latitude!,
                              lng: item.longitude!,
                            })
                          }
                        >
                          {body}
                        </button>
                      ) : (
                        <div className="route-stop__btn">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
      {unmapped > 0 && (
        <p className="small muted route-panel__note">
          {unmapped} {unmapped === 1 ? 'activity has' : 'activities have'} no
          map location, so {unmapped === 1 ? 'it is' : 'they are'} only listed.
        </p>
      )}
    </section>
  );

  return (
    <div className="trip-map stack">
      <div className="itinerary-map__controls">
        <div className="segmented" role="group" aria-label="Day">
          <button
            type="button"
            className="segmented__btn"
            aria-pressed={day === 'all'}
            onClick={() => setDay('all')}
          >
            All days
          </button>
          {all.map((d) => (
            <button
              key={d.key}
              type="button"
              className="segmented__btn"
              aria-pressed={day === d.key}
              onClick={() => setDay(d.key)}
            >
              <span
                className="route-day__dot"
                style={{ background: d.color }}
                aria-hidden="true"
              />
              {d.dayNumber ? `Day ${d.dayNumber}` : dayDate(d.key)}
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
        label="Trip map"
        actionLabel="Start a proposal"
        onAction={startProposal}
        busyId={busyId}
        baseMarkers={markers}
        lines={lines}
        showAttractions={showPlaces}
        fitTo={points.length ? points : undefined}
        height={560}
        aside={routeList}
      />

      {proposing && (
        <NewProposalModal
          initialAttraction={proposing}
          onClose={() => setProposing(null)}
        />
      )}
    </div>
  );
}
