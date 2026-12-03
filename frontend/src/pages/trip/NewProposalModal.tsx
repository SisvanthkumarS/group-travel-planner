import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { useCreateProposal, useUpdateProposal } from '../../api/hooks';
import type { Attraction, Proposal } from '../../api/types';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { toDateTimeLocal, tripDates, zoneLabel } from '../../lib/format';
import {
  validateProposal,
  type ProposalErrors as Errors,
  type ProposalFields,
} from '../../lib/proposalForm';
import {
  buildProposalBody,
  foreignCurrency,
  placeOfProposal,
  pickedFrom,
  placeAfterRename,
  placeError,
  prefillFromAttraction,
  suggestedEnd,
  type Place,
  type Touched,
} from '../../lib/proposalLocation';
import { useTripContext } from './context';
import { AttractionPickerModal } from './places/AttractionPicker';
import { PinPickerModal } from './places/PinPicker';

const EMPTY: ProposalFields = {
  title: '',
  location: '',
  starts_at: '',
  ends_at: '',
  estimated_cost: '0',
  description: '',
};

/**
 * US-07 with a place (F3): pick an attraction on the map, type a name and drop
 * a pin, or just type a name. `initialAttraction` comes from "Start a proposal".
 * With `editing`, the same form changes the author's own pending proposal.
 */
export function NewProposalModal({
  onClose,
  initialAttraction,
  editing,
}: {
  onClose: () => void;
  initialAttraction?: Attraction;
  editing?: Proposal;
}) {
  const { trip } = useTripContext();
  const create = useCreateProposal(trip.trip_id);
  const update = useUpdateProposal(trip.trip_id);
  const saving = editing ? update.isPending : create.isPending;
  const [fields, setFields] = useState<ProposalFields>(() =>
    editing
      ? {
          title: editing.title,
          location: editing.location,
          starts_at: toDateTimeLocal(
            new Date(editing.starts_at),
            trip.timezone,
          ),
          ends_at: toDateTimeLocal(new Date(editing.ends_at), trip.timezone),
          estimated_cost: String(Number(editing.estimated_cost)),
          description: editing.description,
        }
      : initialAttraction
        ? prefillFromAttraction(EMPTY, {}, initialAttraction)
        : EMPTY,
  );
  const [place, setPlace] = useState<Place>(() =>
    editing
      ? placeOfProposal(editing)
      : initialAttraction
        ? { mode: 'attraction', attraction: pickedFrom(initialAttraction) }
        : { mode: 'text' },
  );
  // When editing, what the author wrote is kept if they pick another place.
  const [touched, setTouched] = useState<Touched>(() =>
    editing
      ? { title: true, description: true, estimated_cost: true, ends_at: true }
      : {},
  );
  const [picking, setPicking] = useState<'attraction' | 'pin' | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [placeProblem, setPlaceProblem] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const set =
    (key: keyof ProposalFields) => (e: { target: { value: string } }) => {
      const value = e.target.value;
      if (key === 'location') {
        setPlace((p) => placeAfterRename(p, value));
        setPlaceProblem(null);
      }
      if (
        key === 'title' ||
        key === 'description' ||
        key === 'estimated_cost' ||
        key === 'ends_at'
      )
        setTouched((t) => ({ ...t, [key]: true }));
      setFields((f) => {
        const next = { ...f, [key]: value };
        if (key === 'starts_at') {
          const end = suggestedEnd(value, place, touched);
          if (end) next.ends_at = end;
        }
        return next;
      });
      setErrors((errs) => ({ ...errs, [key]: undefined }));
    };

  function pickAttraction(a: Attraction) {
    const nextPlace: Place = { mode: 'attraction', attraction: pickedFrom(a) };
    setPlace(nextPlace);
    setFields((f) => {
      const next = prefillFromAttraction(f, touched, a);
      const end = suggestedEnd(next.starts_at, nextPlace, touched);
      return end ? { ...next, ends_at: end } : next;
    });
    setErrors((errs) => ({ ...errs, location: undefined }));
    setPlaceProblem(null);
    setPicking(null);
  }

  function clearPlace(keepName: boolean) {
    setPlace({ mode: 'text' });
    if (!keepName) setFields((f) => ({ ...f, location: '' }));
    setPlaceProblem(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateProposal(fields, trip);
    setErrors(found);
    setFormError(null);
    setPlaceProblem(null);
    if (Object.keys(found).length) return;
    try {
      const body = buildProposalBody(place, fields, trip.timezone);
      if (editing)
        await update.mutateAsync({ proposalId: editing.proposal_id, body });
      else await create.mutateAsync(body);
      onClose();
    } catch (e) {
      const fieldErrors =
        e instanceof ApiError && e.status === 422 ? e.fieldErrors : {};
      const aboutPlace = placeError(fieldErrors);
      if (aboutPlace) setPlaceProblem(aboutPlace);
      const known = Object.keys(fieldErrors).filter((k) => k in EMPTY);
      if (known.length) setErrors(fieldErrors as Errors);
      if (!aboutPlace && !known.length)
        setFormError(
          e instanceof ApiError && e.status === 409
            ? 'Voting has already been opened for this proposal, or it was withdrawn, so it can no longer be edited.'
            : e instanceof Error
              ? e.message
              : 'Could not submit the proposal.',
        );
    }
  }

  const currency = foreignCurrency(place);

  return (
    <Modal
      title={editing ? 'Edit proposal' : 'New proposal'}
      size="lg"
      subtitle={
        <>
          {trip.name} ·{' '}
          <span className="mono">
            {tripDates(trip.start_date, trip.end_date)}
          </span>
        </>
      }
      onClose={onClose}
    >
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {formError && (
          <div className="form-error" role="alert">
            {formError}
          </div>
        )}
        <Field
          label="Activity"
          value={fields.title}
          onChange={set('title')}
          error={errors.title}
        />
        <div className="field">
          <label htmlFor="proposal-location" className="field__label">
            Location
          </label>
          <input
            id="proposal-location"
            className="field__input"
            value={fields.location}
            onChange={set('location')}
            aria-invalid={errors.location || placeProblem ? true : undefined}
            aria-describedby="proposal-location-message"
          />
          <span
            id="proposal-location-message"
            className={
              errors.location || placeProblem ? 'field__error' : 'field__hint'
            }
          >
            {errors.location ??
              placeProblem ??
              (place.mode === 'attraction'
                ? 'Chosen from the map. Editing the name keeps the spot as a pin.'
                : place.mode === 'pin'
                  ? 'Pinned on the map.'
                  : 'Type a place, or choose one on the map.')}
          </span>
          <div className="place-chooser">
            {place.mode === 'attraction' ? (
              <>
                <span className="place-tag">
                  <MapPinIcon />
                  {place.attraction.name}
                </span>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setPicking('attraction')}
                >
                  Change
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => clearPlace(false)}
                >
                  Remove
                </button>
              </>
            ) : place.mode === 'pin' ? (
              <>
                <span className="place-tag">
                  <MapPinIcon />
                  Pinned
                </span>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setPicking('pin')}
                >
                  Move pin
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => clearPlace(true)}
                >
                  Remove pin
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setPicking('attraction')}
                >
                  Choose on map
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setPicking('pin')}
                >
                  Pin on map
                </button>
              </>
            )}
          </div>
        </div>
        <div className="grid-2">
          <Field
            label="Starts"
            type="datetime-local"
            className="field__input field__input--mono"
            min={`${trip.start_date}T00:00`}
            max={`${trip.end_date}T23:59`}
            value={fields.starts_at}
            onChange={set('starts_at')}
            error={errors.starts_at}
            hint={`In ${zoneLabel(trip.timezone)}.`}
          />
          <Field
            label="Ends"
            type="datetime-local"
            className="field__input field__input--mono"
            min={fields.starts_at || `${trip.start_date}T00:00`}
            max={`${trip.end_date}T23:59`}
            value={fields.ends_at}
            onChange={set('ends_at')}
            error={errors.ends_at}
          />
        </div>
        <div className="field field--narrow">
          <label htmlFor="proposal-cost" className="field__label">
            Estimated cost per person
          </label>
          <div
            className="money-input"
            data-invalid={errors.estimated_cost ? true : undefined}
          >
            <span className="money-input__prefix mono" aria-hidden="true">
              $
            </span>
            <input
              id="proposal-cost"
              type="number"
              min="0"
              step="1"
              inputMode="decimal"
              className="money-input__field mono"
              value={fields.estimated_cost}
              onChange={set('estimated_cost')}
              aria-invalid={errors.estimated_cost ? true : undefined}
              aria-describedby={
                errors.estimated_cost ? 'proposal-cost-error' : undefined
              }
            />
          </div>
          {errors.estimated_cost && (
            <span id="proposal-cost-error" className="field__error">
              {errors.estimated_cost}
            </span>
          )}
          {!errors.estimated_cost && currency && (
            <span className="field__hint">
              This place lists its price in {currency}. Enter the cost in
              dollars.
            </span>
          )}
        </div>
        <div className="field">
          <label htmlFor="proposal-desc" className="field__label">
            Why go?
          </label>
          <textarea
            id="proposal-desc"
            rows={4}
            className="field__input field__textarea"
            value={fields.description}
            onChange={set('description')}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={
              errors.description ? 'proposal-desc-error' : undefined
            }
          />
          {errors.description && (
            <span id="proposal-desc-error" className="field__error">
              {errors.description}
            </span>
          )}
        </div>
        <div className="notice">
          {editing ? (
            <>
              You can edit it until the organizer opens a poll. Everyone sees
              the new details right away.
            </>
          ) : (
            <>
              It starts as <strong>Pending</strong>. The organizer opens a poll,
              and if the group votes yes it goes on the itinerary.
            </>
          )}
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn--secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {editing
              ? saving
                ? 'Saving…'
                : 'Save changes'
              : saving
                ? 'Submitting…'
                : 'Submit proposal'}
          </button>
        </div>
      </form>
      {picking === 'attraction' && (
        <AttractionPickerModal
          onPick={pickAttraction}
          onClose={() => setPicking(null)}
        />
      )}
      {picking === 'pin' && (
        <PinPickerModal
          placeName={fields.location.trim()}
          initial={place.mode === 'pin' ? place.pin : null}
          onSave={(pin) => {
            setPlace({ mode: 'pin', pin });
            setPlaceProblem(null);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </Modal>
  );
}

function MapPinIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}
