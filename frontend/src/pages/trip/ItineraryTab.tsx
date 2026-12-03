import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCancelActivity, useItinerary, useProposals } from '../../api/hooks';
import { downloadItineraryCalendar } from '../../api/itinerary';
import type { ItineraryItem, Proposal } from '../../api/types';
import { QueryError } from '../../components/bits';
import { ConfirmDialog } from '../../components/Modal';
import {
  clock,
  countdown,
  money,
  parseDateOnly,
  shortDate,
  weekday,
} from '../../lib/format';
import { groupByDay } from '../../lib/itineraryMap';
import { calendarFilename } from '../../lib/trips';
import { useNow, useTripContext } from './context';

function provenance(proposal: Proposal | undefined): string | null {
  const poll = proposal?.poll;
  if (!poll) return null;
  if (poll.outcome === 'TIED')
    return `APPROVED BY ORGANIZER · TIE ${poll.yes_count}–${poll.no_count}`;
  return `APPROVED ${poll.yes_count}–${poll.no_count}`;
}

/** US-15 and US-16: approved activities in time order; organizer can cancel one. */
export function ItineraryTab() {
  const { trip, viewer } = useTripContext();
  const itinerary = useItinerary(trip.trip_id);
  const proposals = useProposals(trip.trip_id);
  const cancel = useCancelActivity(trip.trip_id);
  const now = useNow();
  const [cancelling, setCancelling] = useState<ItineraryItem | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // A failed background refresh keeps the last itinerary on screen.
  if (itinerary.data === undefined)
    return itinerary.error ? (
      <QueryError error={itinerary.error} onRetry={() => itinerary.refetch()} />
    ) : (
      <p className="muted" role="status">
        Loading itinerary…
      </p>
    );

  const byId = new Map((proposals.data ?? []).map((p) => [p.proposal_id, p]));
  const voting = (proposals.data ?? []).filter((p) => p.status === 'OPEN');
  const days = groupByDay(
    itinerary.data,
    voting,
    trip.start_date,
    trip.end_date,
    trip.timezone,
  );
  const total = itinerary.data.reduce(
    (sum, i) => sum + Number(i.estimated_cost || 0),
    0,
  );

  /** Save the itinerary as an .ics file; calendars open or import it from there. */
  async function exportCalendar() {
    setExporting(true);
    setExportError(null);
    try {
      const file = await downloadItineraryCalendar(trip.trip_id);
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = calendarFilename(trip.name);
      document.body.append(link);
      link.click();
      link.remove();
      // Give the browser a moment to start the download before freeing it.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setExportError(
        e instanceof Error ? e.message : 'Could not export the itinerary.',
      );
    } finally {
      setExporting(false);
    }
  }

  async function confirmCancel() {
    if (!cancelling) return;
    setCancelError(null);
    try {
      await cancel.mutateAsync(cancelling.item_id);
      setCancelling(null);
    } catch (e) {
      setCancelError(
        e instanceof Error ? e.message : 'Could not cancel the activity.',
      );
    }
  }

  return (
    <div className="itinerary">
      <div className="itinerary__summary">
        <p className="muted">
          Activities appear here once their poll is approved, in time order.
        </p>
        <div className="itinerary__links">
          <Link to={`/trips/${trip.trip_id}/map`} className="small">
            See the route on the map
          </Link>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={exportCalendar}
            disabled={exporting || itinerary.data.length === 0}
            title={
              itinerary.data.length === 0
                ? 'Nothing on the itinerary to export yet.'
                : 'Download an .ics file for Apple, Google or Outlook Calendar.'
            }
          >
            <CalendarIcon />
            {exporting ? 'Preparing…' : 'Add to calendar (.ics)'}
          </button>
        </div>
        <span className="itinerary__total">
          Est. <strong className="mono">{money(total)}</strong> per traveler ·{' '}
          {itinerary.data.length}{' '}
          {itinerary.data.length === 1 ? 'activity' : 'activities'}
        </span>
      </div>

      {exportError && (
        <div className="form-error" role="alert">
          {exportError}
        </div>
      )}
      {itinerary.data.length > 0 && (
        <p className="small muted itinerary__export-note">
          The calendar file holds every activity on the itinerary. Exporting
          again later updates the same events; activities canceled since then
          must be removed from your calendar by hand.
        </p>
      )}

      <ol className="days">
        {days.map((day) => {
          const date = parseDateOnly(day.key);
          return (
            <li key={day.key} className="day">
              <div className="day__label">
                <span className="mono eyebrow">{weekday(date)}</span>
                <span className="day__date">{shortDate(date)}</span>
              </div>
              <div className="day__items">
                {day.items.length === 0 && day.voting.length === 0 && (
                  <span className="muted">Nothing scheduled yet.</span>
                )}
                {day.items.map((item) => (
                  <article
                    key={item.item_id}
                    className="activity"
                    aria-labelledby={`item-${item.item_id}`}
                  >
                    <div className="activity__time">
                      <span className="mono activity__start">
                        {clock(item.starts_at, trip.timezone)}
                      </span>
                      <span className="mono small muted">
                        to {clock(item.ends_at, trip.timezone)}
                      </span>
                    </div>
                    <div className="activity__info">
                      <h3
                        id={`item-${item.item_id}`}
                        className="activity__title"
                      >
                        {item.title}
                      </h3>
                      <div className="activity__meta">
                        <span>{item.location}</span>
                        <span>Est. {money(item.estimated_cost)}</span>
                        {provenance(byId.get(item.proposal_id)) && (
                          <span className="mono ok">
                            {provenance(byId.get(item.proposal_id))}
                          </span>
                        )}
                      </div>
                    </div>
                    {viewer.isOrganizer && (
                      <div className="activity__actions">
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => {
                            setCancelError(null);
                            setCancelling(item);
                          }}
                        >
                          Cancel activity
                        </button>
                      </div>
                    )}
                  </article>
                ))}
                {day.voting.map((p) => (
                  <Link
                    key={p.proposal_id}
                    to={`/trips/${trip.trip_id}#proposal-${p.proposal_id}`}
                    className="activity-pending"
                  >
                    <span>
                      <strong>{p.title}</strong> is still being voted on
                    </span>
                    {p.poll && (
                      <span className="mono">
                        CLOSES IN{' '}
                        {countdown(p.poll.deadline, now).toUpperCase()}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            </li>
          );
        })}
      </ol>

      {cancelling && (
        <ConfirmDialog
          title="Cancel this activity?"
          confirmLabel="Cancel activity"
          danger
          busy={cancel.isPending}
          error={cancelError}
          onConfirm={confirmCancel}
          onCancel={() => setCancelling(null)}
        >
          <p>
            <strong>{cancelling.title}</strong> will come off the itinerary for
            everyone. Its poll result stays in the proposal history.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18M12 14v4M10 16h4" />
    </svg>
  );
}
