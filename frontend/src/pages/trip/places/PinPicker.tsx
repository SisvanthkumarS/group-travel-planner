import { useState } from 'react';
import { Modal } from '../../../components/Modal';
import { LazyMap } from '../../../components/LazyMap';
import type { Bounds } from '../../../lib/attractions';
import type { LatLng } from '../../../lib/map';
import { useStartView } from './useStartView';

const centerOf = (b: Bounds): LatLng => ({
  lat: (b.minLat + b.maxLat) / 2,
  lng: (b.minLng + b.maxLng) / 2,
});

/** "Pin on map": click the map or drag the pin; the map center works from the keyboard. */
export function PinPickerModal({
  placeName,
  initial,
  onSave,
  onClose,
}: {
  placeName: string;
  initial: LatLng | null;
  onSave: (pin: LatLng) => void;
  onClose: () => void;
}) {
  const startView = useStartView();
  const [pin, setPin] = useState<LatLng | null>(initial);
  const [view, setView] = useState<Bounds | null>(null);
  // Frame the existing pin once; afterwards the map stays where the traveler put it.
  const [fitTo] = useState<LatLng[] | null>(initial ? [initial] : null);

  return (
    <Modal
      title={placeName ? `Pin “${placeName}”` : 'Pin the place'}
      subtitle="Click the map or drag the pin to where the activity happens."
      size="lg"
      onClose={onClose}
    >
      <div className="stack">
        <LazyMap
          label="Map for placing a pin"
          height={340}
          pin={pin}
          onPinChange={setPin}
          onBoundsChange={setView}
          fitTo={fitTo ?? startView}
        />
        <div className="actions actions--split">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={!view}
            onClick={() => view && setPin(centerOf(view))}
          >
            Pin the center of the map
          </button>
          <span className="map-note" role="status">
            {pin ? 'Pin placed.' : 'No pin yet.'}
          </span>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn--secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!pin}
            onClick={() => pin && onSave(pin)}
          >
            Use this pin
          </button>
        </div>
      </div>
    </Modal>
  );
}
