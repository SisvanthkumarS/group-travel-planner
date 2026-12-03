import { ApiError } from '../../../api/client';
import { useAttraction } from '../../../api/hooks';
import type { Attraction } from '../../../api/types';
import { QueryError } from '../../../components/bits';
import { Modal } from '../../../components/Modal';

/** "2 h 30 min" from minutes. */
export function visitLength(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Typical price with its own currency, e.g. "25 EUR"; "Free" for 0. */
export function typicalPrice(a: Pick<Attraction, 'typical_cost' | 'currency'>) {
  if (a.typical_cost == null) return null;
  const value = Number(a.typical_cost);
  if (value === 0) return 'Free';
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${a.currency ?? 'USD'}`;
}

export function AttractionFacts({ attraction: a }: { attraction: Attraction }) {
  const price = typicalPrice(a);
  const facts: [string, string][] = [];
  if (a.opening_hours) facts.push(['Opening hours', a.opening_hours]);
  if (a.suggested_duration_minutes)
    facts.push(['Usual visit', visitLength(a.suggested_duration_minutes)]);
  if (price) facts.push(['Typical cost', price]);
  if (a.address) facts.push(['Address', a.address]);
  return (
    <div className="place">
      {a.image_url && (
        <img className="place__image" src={a.image_url} alt="" loading="lazy" />
      )}
      <p className="place__kind mono">
        {[a.category, a.city].filter(Boolean).join(' · ').toUpperCase()}
      </p>
      <p>{a.description || a.summary}</p>
      {facts.length > 0 && (
        <dl className="place__facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** "More details" for an attraction, with an optional main action. */
export function AttractionDetailsModal({
  attractionId,
  onClose,
  actionLabel,
  onAction,
}: {
  attractionId: number;
  onClose: () => void;
  actionLabel?: string;
  onAction?: (a: Attraction) => void;
}) {
  const details = useAttraction(attractionId);
  const gone =
    details.error instanceof ApiError && details.error.status === 404;
  return (
    <Modal title={details.data?.name ?? 'Place details'} onClose={onClose}>
      <div className="stack">
        {details.data ? (
          <AttractionFacts attraction={details.data} />
        ) : gone ? (
          <p className="muted">This place is no longer available.</p>
        ) : details.error ? (
          <QueryError error={details.error} onRetry={() => details.refetch()} />
        ) : (
          <p className="muted" role="status">
            Loading…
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
          {details.data && actionLabel && onAction && (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => onAction(details.data)}
            >
              {actionLabel}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
