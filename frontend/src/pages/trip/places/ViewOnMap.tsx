import { ApiError } from '../../../api/client';
import { useAttraction } from '../../../api/hooks';
import type { Proposal } from '../../../api/types';
import { Modal } from '../../../components/Modal';
import { LazyMap } from '../../../components/LazyMap';
import { AttractionFacts } from './AttractionDetails';

/**
 * F6: where a proposal takes place, before voting. With an attraction, its
 * details show too; if it was hidden since (404), only the proposal's own
 * saved name is shown.
 */
export function ViewOnMapModal({
  proposal,
  onClose,
}: {
  proposal: Proposal & { latitude: number; longitude: number };
  onClose: () => void;
}) {
  const attractionId = proposal.attraction_id ?? null;
  const details = useAttraction(attractionId);
  const gone =
    details.error instanceof ApiError && details.error.status === 404;
  const point = { lat: proposal.latitude, lng: proposal.longitude };

  return (
    <Modal
      title={proposal.location}
      subtitle={proposal.title}
      size="lg"
      onClose={onClose}
    >
      <div className="stack">
        <LazyMap
          label={`Map showing ${proposal.location}`}
          height={320}
          fitTo={[point]}
          markers={[
            {
              key: 'here',
              ...point,
              label: proposal.location,
              variant: 'spot',
            },
          ]}
        />
        {attractionId !== null && details.data && !gone && (
          <AttractionFacts attraction={details.data} />
        )}
        {(attractionId === null || gone) && proposal.place_summary && (
          <p className="place-summary">{proposal.place_summary}</p>
        )}
        {attractionId !== null && !details.data && !details.error && (
          <p className="muted small" role="status">
            Loading place details…
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            className="btn btn--secondary"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
