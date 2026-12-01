import { useState } from 'react';
import { useFetchAttraction } from '../../../api/hooks';
import type { Attraction } from '../../../api/types';
import { Modal } from '../../../components/Modal';
import { AttractionExplorer } from './AttractionExplorer';

/** "Choose on map" in the proposal form: pick an attraction, get its full details back. */
export function AttractionPickerModal({
  onPick,
  onClose,
}: {
  onPick: (attraction: Attraction) => void;
  onClose: () => void;
}) {
  const fetchAttraction = useFetchAttraction();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(id: number) {
    setBusyId(id);
    setError(null);
    try {
      onPick(await fetchAttraction(id));
    } catch {
      setError('That place is no longer available. Pick another one.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal title="Choose a place" size="lg" onClose={onClose}>
      <div className="stack">
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <AttractionExplorer
          label="Map of places to choose from"
          actionLabel="Choose"
          onAction={choose}
          busyId={busyId}
          height={340}
        />
      </div>
    </Modal>
  );
}
