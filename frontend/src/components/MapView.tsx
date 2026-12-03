import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createLeafletContext,
  LeafletContext,
  type LeafletContextInterface,
} from '@react-leaflet/core';
import {
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import type { Bounds } from '../lib/attractions';
import {
  BOUNDS_DEBOUNCE_MS,
  fitPlan,
  PLACE_ZOOM,
  pointsKey,
  TILE_ATTRIBUTION,
  TILE_URL,
  WORLD_VIEW,
  type LatLng,
} from '../lib/map';

export type MapMarker = {
  key: string;
  lat: number;
  lng: number;
  /** Accessible name, announced when the marker is focused. */
  label: string;
  /** place: an attraction; stop: a planned activity (numbered); spot: a single place. */
  variant: 'place' | 'stop' | 'spot';
  number?: number;
  /** Fill color, e.g. the day's color for itinerary stops. */
  color?: string;
  popup?: ReactNode;
  /** Wider pop-up for rich content (itinerary stops). */
  wide?: boolean;
};

/** A route drawn between points in order, e.g. one day's stops. */
export type MapLine = { key: string; points: LatLng[]; color: string };

type MapViewProps = {
  /** Name of the map region for screen readers. */
  label: string;
  markers?: MapMarker[];
  /** Routes drawn under the markers. */
  lines?: MapLine[];
  selectedKey?: string | null;
  onMarkerClick?: (key: string) => void;
  /** Called after the map stops moving (debounced). */
  onBoundsChange?: (bounds: Bounds) => void;
  /** Pin mode: clicking the map or dragging the pin moves it. */
  pin?: LatLng | null;
  onPinChange?: (point: LatLng) => void;
  /** Frames these points when they change; empty shows the wide default view. */
  fitTo?: LatLng[];
  /** Fly here when it changes (search results, list selection). */
  focus?: (LatLng & { zoom?: number }) | null;
  height?: number;
};

const SAFE_COLOR = /^#[0-9a-f]{3,8}$/i;

function markerIcon(
  variant: MapMarker['variant'] | 'pin',
  selected: boolean,
  number?: number,
  color?: string,
) {
  const inner =
    number != null ? `<span class="map-pin__num">${number}</span>` : '';
  const style =
    color && SAFE_COLOR.test(color) ? ` style="background:${color}"` : '';
  return L.divIcon({
    className: '',
    html: `<span class="map-pin map-pin--${variant}${selected ? ' map-pin--selected' : ''}"${style}>${inner}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -28],
  });
}

/** Leaflet measures its box once; re-measure when it opens in a dialog or resizes. */
function KeepSized() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    const fix = () => map.invalidateSize();
    const timers = [window.setTimeout(fix, 0), window.setTimeout(fix, 250)];
    const observer = new ResizeObserver(fix);
    observer.observe(container);
    return () => {
      timers.forEach(window.clearTimeout);
      observer.disconnect();
    };
  }, [map]);
  return null;
}

function toBounds(map: L.Map): Bounds {
  const b = map.getBounds();
  return {
    minLat: b.getSouth(),
    maxLat: b.getNorth(),
    minLng: b.getWest(),
    maxLng: b.getEast(),
  };
}

function MapEvents({
  onBoundsChange,
  onPinChange,
}: Pick<MapViewProps, 'onBoundsChange' | 'onPinChange'>) {
  const timer = useRef<number | undefined>(undefined);
  const report = useRef(onBoundsChange);
  useEffect(() => {
    report.current = onBoundsChange;
  }, [onBoundsChange]);
  const schedule = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => report.current?.(toBounds(map)),
      BOUNDS_DEBOUNCE_MS,
    );
  };
  const map = useMapEvents({
    moveend: schedule,
    click: (e) => onPinChange?.({ lat: e.latlng.lat, lng: e.latlng.lng }),
  });
  // Report the starting view too: the map may have been framed before this
  // listener existed, and then no move event would ever arrive.
  useEffect(() => {
    map.whenReady(schedule);
    return () => window.clearTimeout(timer.current);
    // schedule only reads refs and the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  return null;
}

/** Frames the given points whenever they change. */
function Fit({ points }: { points: LatLng[] }) {
  const map = useMap();
  const key = pointsKey(points);
  useEffect(() => {
    const plan = fitPlan(points);
    // Instant: Leaflet ignores a new zoom while an animated one is running,
    // so quick day switches would leave the map on the previous framing.
    const instant = { animate: false };
    if (plan.kind === 'none')
      map.setView(
        [WORLD_VIEW.center.lat, WORLD_VIEW.center.lng],
        WORLD_VIEW.zoom,
        instant,
      );
    else if (plan.kind === 'point')
      map.setView([plan.center.lat, plan.center.lng], PLACE_ZOOM, instant);
    else
      map.fitBounds(
        [
          [plan.south, plan.west],
          [plan.north, plan.east],
        ],
        { padding: [40, 40], maxZoom: PLACE_ZOOM, ...instant },
      );
    // Points are compared by value through `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

function FlyTo({ focus }: { focus: MapViewProps['focus'] }) {
  const map = useMap();
  const lat = focus?.lat;
  const lng = focus?.lng;
  const zoom = focus?.zoom;
  useEffect(() => {
    if (lat == null || lng == null) return;
    map.setView([lat, lng], zoom ?? Math.max(map.getZoom(), 14));
  }, [map, lat, lng, zoom]);
  return null;
}

function MapMarkerView({
  marker,
  selected,
  onClick,
}: {
  marker: MapMarker;
  selected: boolean;
  onClick?: (key: string) => void;
}) {
  const ref = useRef<L.Marker>(null);
  const icon = useMemo(
    () => markerIcon(marker.variant, selected, marker.number, marker.color),
    [marker.variant, selected, marker.number, marker.color],
  );
  // A marker chosen from the list opens its pop-up, like a click would.
  useEffect(() => {
    if (selected && marker.popup) ref.current?.openPopup();
  }, [selected, marker.popup]);
  return (
    <Marker
      ref={ref}
      position={[marker.lat, marker.lng]}
      icon={icon}
      keyboard
      title={marker.label}
      eventHandlers={{
        add: (e) => {
          const el = (e.target as L.Marker).getElement();
          el?.setAttribute('aria-label', marker.label);
        },
        click: () => onClick?.(marker.key),
      }}
    >
      {marker.popup && (
        <Popup
          maxWidth={marker.wide ? 320 : 260}
          className={marker.wide ? 'map-popup-wide' : undefined}
        >
          {marker.popup}
        </Popup>
      )}
    </Marker>
  );
}

/**
 * Replaces react-leaflet's MapContainer, which removes its map in StrictMode's
 * dev-only unmount/remount and leaves a map that no longer fires events. This
 * one creates the map in an effect and makes a fresh one after a remount.
 */
function MapCanvas({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [context, setContext] = useState<LeafletContextInterface | null>(null);
  useEffect(() => {
    const map = L.map(ref.current!, { worldCopyJump: true }).setView(
      [WORLD_VIEW.center.lat, WORLD_VIEW.center.lng],
      WORLD_VIEW.zoom,
    );
    // Leaflet is an external system; React learns about each new map here.
    setContext(createLeafletContext(map));
    return () => {
      map.remove();
      setContext(null);
    };
  }, []);
  return (
    <div ref={ref} className="map__canvas">
      {context && (
        <LeafletContext value={context}>
          <Fragment key={L.stamp(context.map)}>{children}</Fragment>
        </LeafletContext>
      )}
    </div>
  );
}

/**
 * Shared Leaflet map (F2): markers, a debounced visible area, and an optional
 * draggable pin. Every map has a list or form next to it, so nothing can only
 * be done on the map.
 */
export function MapView({
  label,
  markers = [],
  lines = [],
  selectedKey = null,
  onMarkerClick,
  onBoundsChange,
  pin = null,
  onPinChange,
  fitTo = [],
  focus = null,
  height = 360,
}: MapViewProps) {
  const pinIcon = useMemo(() => markerIcon('pin', false), []);
  return (
    <div className="map" role="region" aria-label={label} style={{ height }}>
      <MapCanvas>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
        <MapEvents onBoundsChange={onBoundsChange} onPinChange={onPinChange} />
        <KeepSized />
        <Fit points={fitTo} />
        <FlyTo focus={focus} />
        {lines.map((line) => (
          <Polyline
            key={line.key}
            positions={line.points.map((p): [number, number] => [p.lat, p.lng])}
            pathOptions={{
              color: line.color,
              weight: 4,
              opacity: 0.75,
              dashArray: '2 8',
              lineCap: 'round',
            }}
            interactive={false}
          />
        ))}
        {markers.map((m) => (
          <MapMarkerView
            key={m.key}
            marker={m}
            selected={m.key === selectedKey}
            onClick={onMarkerClick}
          />
        ))}
        {pin && (
          <Marker
            position={[pin.lat, pin.lng]}
            icon={pinIcon}
            draggable={Boolean(onPinChange)}
            keyboard
            title="Your pin"
            eventHandlers={{
              dragend: (e) => {
                const p = (e.target as L.Marker).getLatLng();
                onPinChange?.({ lat: p.lat, lng: p.lng });
              },
            }}
          />
        )}
      </MapCanvas>
    </div>
  );
}
