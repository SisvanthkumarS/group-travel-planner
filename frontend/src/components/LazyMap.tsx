import { lazy, Suspense, type ComponentProps } from 'react';

// Leaflet is big; load it the first time a map is shown, not with the app.
const MapView = lazy(() =>
  import('./MapView').then((m) => ({ default: m.MapView })),
);

type Props = ComponentProps<typeof MapView>;

/** MapView, loaded on demand. Same props. */
export function LazyMap(props: Props) {
  return (
    <Suspense
      fallback={
        <div
          className="map map--loading"
          style={{ height: props.height ?? 360 }}
          role="status"
        >
          Loading map…
        </div>
      }
    >
      <MapView {...props} />
    </Suspense>
  );
}
