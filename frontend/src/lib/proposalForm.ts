import { instantOf, parseDateOnly, shortDate } from './format';

export type ProposalFields = {
  title: string;
  location: string;
  starts_at: string; // datetime-local value
  ends_at: string;
  estimated_cost: string;
  description: string;
};
export type ProposalErrors = Partial<Record<keyof ProposalFields, string>>;

/**
 * Mirrors the backend rules so most mistakes are caught before sending (US-07).
 * Times are entered on the trip's clock, so the date part of the input is
 * already the trip-local day.
 */
export function validateProposal(
  f: ProposalFields,
  trip: { start_date: string; end_date: string; timezone: string },
  now: number = Date.now(),
): ProposalErrors {
  const errors: ProposalErrors = {};
  if (!f.title.trim()) errors.title = 'Give the activity a name.';
  if (!f.location.trim()) errors.location = 'Where is it?';
  if (!f.description.trim())
    errors.description = 'Add a sentence on why the group should go.';

  const cost = Number(f.estimated_cost);
  if (f.estimated_cost.trim() === '' || !Number.isFinite(cost))
    errors.estimated_cost = 'Enter a cost, or 0 if free.';
  else if (cost < 0) errors.estimated_cost = "Cost can't be negative.";

  const range = `Must fall within the trip dates, ${shortDate(parseDateOnly(trip.start_date))} to ${shortDate(parseDateOnly(trip.end_date))}.`;
  const inTrip = (v: string) => {
    const day = v.slice(0, 10);
    return day >= trip.start_date && day <= trip.end_date;
  };
  const at = (v: string) => instantOf(v, trip.timezone);

  if (!f.starts_at) errors.starts_at = 'Pick a start time.';
  else if (at(f.starts_at) <= now) errors.starts_at = 'Must be in the future.';
  else if (!inTrip(f.starts_at)) errors.starts_at = range;

  if (!f.ends_at) errors.ends_at = 'Pick an end time.';
  else if (f.starts_at && at(f.ends_at) <= at(f.starts_at))
    errors.ends_at = 'Must be after the start.';
  else if (!inTrip(f.ends_at)) errors.ends_at = range;

  return errors;
}
