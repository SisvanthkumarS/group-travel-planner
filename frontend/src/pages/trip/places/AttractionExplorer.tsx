import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useAttractionsInBounds } from '../../../api/hooks';
import type { AttractionSummary } from '../../../api/types';
import { QueryError } from '../../../components/bits';
import { Combobox, useDebounced } from '../../../components/Combobox';
import { LazyMap } from '../../../components/LazyMap';
import type { MapLine, MapMarker } from '../../../components/MapView';
import {
  MAX_MARKERS,
  mayHaveMore,
  type Bounds,
} from '../../../lib/attractions';
import { toLatLng, type LatLng } from '../../../lib/map';
import { AttractionDetailsModal } from './AttractionDetails';
import { useStartView } from './useStartView';

const kindLine = (a: AttractionSummary) =>
  [a.category, a.city].filter(Boolean).join(' · ');

type ExplorerProps = {
  /** Main action on each place, e.g. "Choose this place" or "Start a proposal". */
  actionLabel: string;
  onAction: (attractionId: number) => void;
  /** The place whose action is running, so its buttons can show progress. */
  busyId?: number | null;
  /** Other markers drawn under the attractions, e.g. itinerary stops. */
  baseMarkers?: MapMarker[];
  /** Routes drawn on the map, e.g. the itinerary's days. */
  lines?: MapLine[];
  /** Attraction layer on or off; the map and base markers stay either way. */
  showAttractions?: boolean;
  fitTo?: LatLng[];
  height?: number;
  label: string;
  /**
   * Shown between the map and the place list, e.g. the itinerary stop list.
   * A function gets `show`, which selects a marker and moves the map to it.
   */
  children?:
    ReactNode | ((show: (key: string, at: LatLng) => void) => ReactNode);
  /** Shown beside the map on wide screens (below it on narrow ones); gets `show` and the selected marker. */
  aside?: (
    show: (key: string, at: LatLng) => void,
    selectedKey: string | null,
  ) => ReactNode;
};

const SUGGESTIONS = 8;

/**
 * Attractions on a map with a search box and the same places as a list (F4).
 * Markers follow the visible area; every action is also in the list.
 */
export function AttractionExplorer({
  actionLabel,
  onAction,
  busyId = null,
  baseMarkers = [],
  lines,
  showAttractions = true,
  fitTo,
  height = 360,
  label,
  children,
  aside,
}: ExplorerProps) {
  const startView = useStartView();
  const searchId = useId();
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<LatLng | null>(null);
  const [detailsId, setDetailsId] = useState<number | null>(null);
  // A place chosen from the suggestions: drawn even when outside the loaded area.
  const [picked, setPicked] = useState<AttractionSummary | null>(null);
  const typed = useDebounced(draft.trim(), 200);

  const inView = useAttractionsInBounds(
    bounds,
    { limit: MAX_MARKERS },
    showAttractions && !query && bounds !== null,
  );
  const found = useAttractionsInBounds(
    null,
    { q: query, limit: 50 },
    showAttractions && Boolean(query),
  );
  const suggested = useAttractionsInBounds(
    null,
    { q: typed, limit: SUGGESTIONS },
    showAttractions && typed.length >= 2,
  );
  const suggestions =
    typed.length >= 2 && typed !== query && typed !== picked?.name
      ? (suggested.data ?? [])
      : [];
  const typing = draft.trim();
  const places = showAttractions ? ((query ? found : inView).data ?? []) : [];
  const listError = showAttractions ? (query ? found : inView).error : null;

  const popup = (a: AttractionSummary) => (
    <div className="map-popup">
      <h3 className="map-popup__title">{a.name}</h3>
      {kindLine(a) && <span className="map-popup__meta">{kindLine(a)}</span>}
      <span>{a.summary}</span>
      <span className="map-popup__actions">
        <button
          type="button"
          className="btn btn--secondary btn--sm"
          onClick={() => setDetailsId(a.attraction_id)}
        >
          More details
        </button>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          disabled={busyId === a.attraction_id}
          onClick={() => onAction(a.attraction_id)}
        >
          {busyId === a.attraction_id ? 'Loading…' : actionLabel}
        </button>
      </span>
    </div>
  );

  const onMap =
    picked &&
    showAttractions &&
    !places.some((a) => a.attraction_id === picked.attraction_id)
      ? [...places, picked]
      : places;
  const markers: MapMarker[] = [
    ...baseMarkers,
    ...onMap.map((a) => ({
      key: `a-${a.attraction_id}`,
      lat: a.latitude,
      lng: a.longitude,
      label: a.name,
      variant: 'place' as const,
      popup: popup(a),
    })),
  ];

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelected(null);
    setPicked(null);
    setQuery(draft.trim());
  }

  function show(a: AttractionSummary) {
    setSelected(`a-${a.attraction_id}`);
    setFocus(toLatLng(a));
  }

  /** A suggestion: mark it on the map and open its introduction there. */
  function pick(a: AttractionSummary) {
    setDraft(a.name);
    setQuery('');
    setPicked(a);
    show(a);
  }

  const showMarker = (key: string, at: LatLng) => {
    setSelected(key);
    setFocus({ ...at });
  };

  const searchPoints = query ? places.map(toLatLng) : null;

  return (
    <div className="explorer">
      {showAttractions && (
        <form className="explorer__search" onSubmit={search} role="search">
          <label htmlFor={searchId} className="visually-hidden">
            Search places
          </label>
          <Combobox
            id={searchId}
            type="search"
            placeholder="Search places, e.g. 911 or Louvre"
            value={draft}
            onChange={(text) => {
              setDraft(text);
              if (picked && text.trim() !== picked.name) setPicked(null);
            }}
            options={suggestions}
            optionKey={(a) => String(a.attraction_id)}
            onSelect={pick}
            loading={
              typing.length >= 2 && (typing !== typed || suggested.isFetching)
            }
            emptyText="No saved places match. Press Search to list partial matches."
            renderOption={(a) => (
              <>
                <span className="combobox__main">{a.name}</span>
                {kindLine(a) && (
                  <span className="combobox__sub">{kindLine(a)}</span>
                )}
              </>
            )}
          />
          <button type="submit" className="btn btn--secondary">
            Search
          </button>
          {(query || picked) && (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setDraft('');
                setQuery('');
                setPicked(null);
              }}
            >
              Clear
            </button>
          )}
        </form>
      )}

      {(() => {
        const map = (
          <LazyMap
            label={label}
            height={height}
            markers={markers}
            lines={lines}
            selectedKey={selected}
            onMarkerClick={setSelected}
            onBoundsChange={setBounds}
            fitTo={searchPoints ?? fitTo ?? startView}
            focus={focus}
          />
        );
        return aside ? (
          <div className="explorer__split">
            <div className="explorer__map">{map}</div>
            <div className="explorer__aside">{aside(showMarker, selected)}</div>
          </div>
        ) : (
          map
        );
      })()}

      {typeof children === 'function' ? children(showMarker) : children}

      {showAttractions && (
        <section className="explorer__list" aria-label="Places on the map">
          <p className="map-note" role="status">
            {query
              ? found.isFetching && !found.data
                ? 'Searching…'
                : `${places.length} ${places.length === 1 ? 'place matches' : 'places match'} “${query}”.`
              : bounds === null || (inView.isPending && inView.isFetching)
                ? 'Loading places…'
                : places.length === 0
                  ? 'No places in this part of the map. Zoom out or search.'
                  : mayHaveMore(places.length)
                    ? 'Zoom in to see more places.'
                    : `${places.length} ${places.length === 1 ? 'place' : 'places'} on the map.`}
          </p>
          {listError && <QueryError error={listError} />}
          {places.length > 0 && (
            <ul className="place-list">
              {places.map((a) => (
                <li
                  key={a.attraction_id}
                  className={`place-list__item${selected === `a-${a.attraction_id}` ? ' place-list__item--selected' : ''}`}
                >
                  <div className="place-list__text">
                    <strong>{a.name}</strong>
                    {kindLine(a) && (
                      <span className="map-popup__meta">{kindLine(a)}</span>
                    )}
                  </div>
                  <div className="place-list__actions">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => show(a)}
                      aria-label={`Show ${a.name} on the map`}
                    >
                      Show
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => setDetailsId(a.attraction_id)}
                      aria-label={`More details about ${a.name}`}
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      disabled={busyId === a.attraction_id}
                      onClick={() => onAction(a.attraction_id)}
                      aria-label={`${actionLabel}: ${a.name}`}
                    >
                      {busyId === a.attraction_id ? 'Loading…' : actionLabel}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {detailsId !== null && (
        <AttractionDetailsModal
          attractionId={detailsId}
          onClose={() => setDetailsId(null)}
          actionLabel={actionLabel}
          onAction={(a) => {
            setDetailsId(null);
            onAction(a.attraction_id);
          }}
        />
      )}
    </div>
  );
}
