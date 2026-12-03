// Pure rules for showing proposals. The backend decides outcomes; this only
// sorts, groups and works out what the current user can do.
import { LIVE_REFRESH_MS } from './live';
import type {
  ItineraryItem,
  Poll,
  Proposal,
  ProposalStatus,
} from '../api/types';

export type Viewer = { userId: number; isOrganizer: boolean };

export type Tally = { yes: number; no: number; cast: number; eligible: number };

export function tally(poll: Poll): Tally {
  return {
    yes: poll.yes_count,
    no: poll.no_count,
    cast: poll.total_votes,
    eligible: poll.eligible_voter_ids.length,
  };
}

export function myVote(
  poll: Poll | null | undefined,
  userId: number,
): 'YES' | 'NO' | null {
  return poll?.votes.find((v) => v.user_id === userId)?.choice ?? null;
}

export function canVote(
  proposal: Proposal,
  userId: number,
  now: number = Date.now(),
): boolean {
  const poll = proposal.poll;
  return (
    proposal.status === 'OPEN' &&
    !!poll &&
    poll.status === 'OPEN' &&
    new Date(poll.deadline).getTime() > now &&
    poll.eligible_voter_ids.includes(userId)
  );
}

/** Authors can withdraw only before an outcome (US-14). */
export function canWithdraw(proposal: Proposal, userId: number): boolean {
  return (
    proposal.author_id === userId &&
    (proposal.status === 'PENDING' || proposal.status === 'OPEN')
  );
}

/** The author can edit a proposal until a poll is opened on it (or it is withdrawn). */
export function canEdit(proposal: Proposal, userId: number): boolean {
  return (
    proposal.author_id === userId &&
    proposal.status === 'PENDING' &&
    !proposal.poll
  );
}

/** Another activity whose time overlaps a proposal's. */
export type ScheduleConflict = {
  key: string;
  title: string;
  starts_at: string;
  ends_at: string;
  /** itinerary: already planned; voting: its poll is open; tied: awaiting the organizer. */
  kind: 'itinerary' | 'voting' | 'tied';
};

const overlaps = (
  a: { starts_at: string; ends_at: string },
  b: { starts_at: string; ends_at: string },
) =>
  Date.parse(a.starts_at) < Date.parse(b.ends_at) &&
  Date.parse(b.starts_at) < Date.parse(a.ends_at);

/**
 * What a proposal would clash with if approved: itinerary activities and
 * proposals that may still join the itinerary (open polls and ties). Activities
 * that only touch, one ending as the other starts, do not clash.
 */
export function scheduleConflicts(
  proposal: Proposal,
  itinerary: ItineraryItem[],
  proposals: Proposal[],
): ScheduleConflict[] {
  const planned = itinerary
    .filter(
      (i) => i.proposal_id !== proposal.proposal_id && overlaps(proposal, i),
    )
    .map((i) => ({
      key: `i-${i.item_id}`,
      title: i.title,
      starts_at: i.starts_at,
      ends_at: i.ends_at,
      kind: 'itinerary' as const,
    }));
  const pending = proposals
    .filter(
      (p) =>
        p.proposal_id !== proposal.proposal_id &&
        (p.status === 'OPEN' || p.status === 'TIED') &&
        overlaps(proposal, p),
    )
    .map((p) => ({
      key: `p-${p.proposal_id}`,
      title: p.title,
      starts_at: p.starts_at,
      ends_at: p.ends_at,
      kind: p.status === 'OPEN' ? ('voting' as const) : ('tied' as const),
    }));
  return [...planned, ...pending].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
}

export type NeedsYouItem =
  | { kind: 'tie'; proposal: Proposal }
  | { kind: 'open-poll'; proposal: Proposal }
  | { kind: 'vote'; proposal: Proposal };

/** Things waiting on this user, most urgent first. */
export function needsYou(
  proposals: Proposal[],
  viewer: Viewer,
  now: number = Date.now(),
): NeedsYouItem[] {
  const items: NeedsYouItem[] = [];
  for (const p of proposals) {
    if (viewer.isOrganizer && p.status === 'TIED')
      items.push({ kind: 'tie', proposal: p });
  }
  for (const p of proposals) {
    if (
      canVote(p, viewer.userId, now) &&
      myVote(p.poll, viewer.userId) === null
    ) {
      items.push({ kind: 'vote', proposal: p });
    }
  }
  for (const p of proposals) {
    if (
      viewer.isOrganizer &&
      p.status === 'PENDING' &&
      new Date(p.starts_at).getTime() > now
    ) {
      items.push({ kind: 'open-poll', proposal: p });
    }
  }
  return items;
}

const ACTIVE: ProposalStatus[] = ['OPEN', 'TIED', 'PENDING'];
const ACTIVE_RANK: Record<string, number> = { OPEN: 0, TIED: 1, PENDING: 2 };

const byStart = (a: Proposal, b: Proposal) =>
  new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime();

/** Active: voting first (closing soonest first), then ties, then pending. */
export function activeProposals(proposals: Proposal[]): Proposal[] {
  return proposals
    .filter((p) => ACTIVE.includes(p.status))
    .sort((a, b) => {
      const rank = ACTIVE_RANK[a.status] - ACTIVE_RANK[b.status];
      if (rank !== 0) return rank;
      if (a.status === 'OPEN' && a.poll && b.poll) {
        return (
          new Date(a.poll.deadline).getTime() -
          new Date(b.poll.deadline).getTime()
        );
      }
      return byStart(a, b);
    });
}

/** History: everything decided, in trip order. */
export function historyProposals(proposals: Proposal[]): Proposal[] {
  return proposals.filter((p) => !ACTIVE.includes(p.status)).sort(byStart);
}

export const STATUS_LABEL: Record<ProposalStatus, string> = {
  PENDING: 'Pending',
  OPEN: 'Voting open',
  TIED: 'Tied',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  CANCELLED: 'Cancelled',
};

/** "YES 5 · NO 1", or how a tie was settled. */
export function resultLine(proposal: Proposal): string {
  const poll = proposal.poll;
  if (!poll)
    return proposal.status === 'WITHDRAWN' ? 'Withdrawn before voting' : '';
  if (proposal.status === 'WITHDRAWN') return 'Withdrawn while voting';
  const counts = `YES ${poll.yes_count} · NO ${poll.no_count}`;
  if (poll.outcome === 'TIED' && poll.resolution) {
    return `TIE ${poll.yes_count}–${poll.no_count} · ORGANIZER ${poll.resolution.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED'}`;
  }
  return counts;
}

/**
 * How often to refetch proposals: every LIVE_REFRESH_MS so other members'
 * changes show up, and sooner right after a poll deadline so closed results
 * appear quickly. The backend closes polls on a ~5 s scheduler, so wait a few
 * seconds past it.
 */
export function proposalsRefetchInterval(
  proposals: Proposal[] | undefined,
  now: number = Date.now(),
): number {
  const deadlines = (proposals ?? [])
    .filter((p) => p.status === 'OPEN' && p.poll?.status === 'OPEN')
    .map((p) => new Date(p.poll!.deadline).getTime());
  if (deadlines.length === 0) return LIVE_REFRESH_MS;
  const next = Math.min(...deadlines) - now + 7_000;
  return Math.max(3_000, Math.min(next, LIVE_REFRESH_MS));
}
