// TanStack Query hooks: one place for cache keys and invalidation rules.
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ATTRACTION_STALE_MS,
  boundsKey,
  type AttractionFilters,
  type Bounds,
} from '../lib/attractions';
import { getAttraction, listAttractions } from './attractions';
import { suggestDestinations } from './destinations';
import { LIVE_REFRESH_MS, tripIsGone } from '../lib/live';
import { NOTIFICATIONS_POLL_MS } from '../lib/notifications';
import { proposalsRefetchInterval } from '../lib/proposals';
import {
  listInvitations,
  inviteToTrip,
  respondToInvitation,
} from './invitations';
import { cancelItineraryItem, getItinerary } from './itinerary';
import {
  getNotificationPreferences,
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveNotificationPreferences,
} from './notifications';
import {
  createProposal,
  listProposals,
  openPoll,
  resolvePoll,
  updateProposal,
  vote,
  withdrawProposal,
} from './proposals';
import { CHAT_POLL_MS } from '../lib/chat';
import {
  askAi,
  decideDraft,
  getChatContext,
  listChatMessages,
  sendChatMessage,
} from './chat';
import { queryKeys } from './queryClient';
import {
  createTrip,
  deleteTrip,
  getTrip,
  listTrips,
  removeMember,
  updateTrip,
} from './trips';
import type {
  CreateInvitationRequest,
  CreateProposalRequest,
  CreateTripRequest,
  NotificationPreferences,
  RespondInvitationRequest,
  Trip,
  UpdateProposalRequest,
  UpdateTripRequest,
} from './types';

// Reads

export const useTrips = () =>
  useQuery({
    queryKey: queryKeys.trips,
    queryFn: listTrips,
    refetchInterval: LIVE_REFRESH_MS,
  });

export const useTrip = (tripId: number) =>
  useQuery({
    queryKey: queryKeys.trip(tripId),
    queryFn: () => getTrip(tripId),
    // Stop checking once the trip is deleted or the viewer was removed.
    refetchInterval: (query) =>
      tripIsGone(query.state.error) ? false : LIVE_REFRESH_MS,
  });

export const useProposals = (tripId: number) =>
  useQuery({
    queryKey: queryKeys.proposals(tripId),
    queryFn: () => listProposals(tripId),
    refetchInterval: (query) => proposalsRefetchInterval(query.state.data),
  });

export const useItinerary = (tripId: number) =>
  useQuery({
    queryKey: queryKeys.itinerary(tripId),
    queryFn: () => getItinerary(tripId),
    refetchInterval: LIVE_REFRESH_MS,
  });

export const useInvitations = () =>
  useQuery({
    queryKey: queryKeys.invitations,
    queryFn: listInvitations,
    refetchInterval: LIVE_REFRESH_MS,
  });

// Shared trip chat. Polls while the chat tab is mounted (and the browser tab
// is visible), so other members' messages and AI progress show up on their own.

export const useChatMessages = (tripId: number) =>
  useInfiniteQuery({
    queryKey: queryKeys.chat(tripId),
    queryFn: ({ pageParam }) => listChatMessages(tripId, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.next_before_id ?? undefined,
    refetchInterval: CHAT_POLL_MS,
  });

export const useChatContext = (tripId: number) =>
  useQuery({
    queryKey: queryKeys.chatContext(tripId),
    queryFn: () => getChatContext(tripId),
    refetchInterval: LIVE_REFRESH_MS,
  });

export function useSendChatMessage(tripId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => sendChatMessage(tripId, content),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.chat(tripId) }),
  });
}

/** Refreshes on failure too: a failed answer still leaves the question and a FAILED reply. */
export function useAskAi(tripId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => askAi(tripId, content),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.chat(tripId) }),
  });
}

/** Accepting adds proposals, so the whole trip (chat, proposals) refreshes. */
export function useDecideDraft(tripId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { draftId: number; decision: 'ACCEPT' | 'REJECT' }) =>
      decideDraft(tripId, vars.draftId, vars.decision),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.trip(tripId) }),
  });
}

// Writes

export function useCreateTrip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTripRequest) => createTrip(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.trips }),
  });
}

/** Refreshes the trip list and this trip (its header, proposals and itinerary). */
export function useUpdateTrip(tripId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateTripRequest) => updateTrip(tripId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.trips }),
  });
}

export function useDeleteTrip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tripId: number) => deleteTrip(tripId),
    // Drop the trip from the list right away. Its own cached detail is left to
    // expire: removing it while the trip page is still mounted would make that
    // page refetch a trip that no longer exists.
    onSuccess: (_data, tripId) => {
      qc.setQueryData<Trip[]>(queryKeys.trips, (trips) =>
        trips?.filter((t) => t.trip_id !== tripId),
      );
      return qc.invalidateQueries({ queryKey: queryKeys.trips, exact: true });
    },
  });
}

/**
 * Remove a member (organizer) or leave (your own id). Removing refreshes the
 * trip; leaving drops it from the list, as the trip is no longer readable.
 */
export function useRemoveMember(tripId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { userId: number; leaving: boolean }) =>
      removeMember(tripId, vars.userId),
    onSuccess: (_data, vars) => {
      if (!vars.leaving)
        return qc.invalidateQueries({ queryKey: queryKeys.trip(tripId) });
      qc.setQueryData<Trip[]>(queryKeys.trips, (trips) =>
        trips?.filter((t) => t.trip_id !== tripId),
      );
      return qc.invalidateQueries({ queryKey: queryKeys.trips, exact: true });
    },
  });
}

export function useRespondToInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RespondInvitationRequest) => respondToInvitation(body),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.invitations }),
        qc.invalidateQueries({ queryKey: queryKeys.trips }),
      ]),
  });
}

export function useInvite(tripId: number) {
  return useMutation({
    mutationFn: (body: CreateInvitationRequest) => inviteToTrip(tripId, body),
  });
}

/** Anything that changes a proposal refreshes the whole trip (list, itinerary). */
function useTripMutation<TVars>(
  tripId: number,
  fn: (vars: TVars) => Promise<unknown>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.trip(tripId) }),
  });
}

export const useCreateProposal = (tripId: number) =>
  useTripMutation(tripId, (body: CreateProposalRequest) =>
    createProposal(tripId, body),
  );

export const useUpdateProposal = (tripId: number) =>
  useTripMutation(
    tripId,
    (vars: { proposalId: number; body: UpdateProposalRequest }) =>
      updateProposal(vars.proposalId, vars.body),
  );

export const useWithdrawProposal = (tripId: number) =>
  useTripMutation(tripId, (proposalId: number) => withdrawProposal(proposalId));

export const useOpenPoll = (tripId: number) =>
  useTripMutation(tripId, (vars: { proposalId: number; deadline: string }) =>
    openPoll(vars.proposalId, { deadline: vars.deadline }),
  );

export const useVote = (tripId: number) =>
  useTripMutation(tripId, (vars: { pollId: number; choice: 'YES' | 'NO' }) =>
    vote(vars.pollId, { choice: vars.choice }),
  );

export const useResolveTie = (tripId: number) =>
  useTripMutation(
    tripId,
    (vars: { pollId: number; decision: 'APPROVE' | 'REJECT' }) =>
      resolvePoll(vars.pollId, { decision: vars.decision }),
  );

export const useCancelActivity = (tripId: number) =>
  useTripMutation(tripId, (itemId: number) =>
    cancelItineraryItem(tripId, itemId),
  );

// Notifications. Polling pauses while the tab is hidden (TanStack's default)
// and refetches when the tab regains focus.

export const useUnreadCount = () =>
  useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: getUnreadCount,
    refetchInterval: NOTIFICATIONS_POLL_MS,
  });

/** Each filter has its own cache entry, so switching filters starts from page one. */
export const useNotifications = (unreadOnly: boolean) =>
  useInfiniteQuery({
    queryKey: queryKeys.notificationList(unreadOnly),
    queryFn: ({ pageParam }) =>
      listNotifications({ beforeId: pageParam, unreadOnly }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.next_before_id ?? undefined,
    refetchInterval: NOTIFICATIONS_POLL_MS,
  });

function useRefreshInbox() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.notificationLists }),
      qc.invalidateQueries({ queryKey: queryKeys.unreadCount }),
    ]);
}

export function useMarkNotificationRead() {
  const refresh = useRefreshInbox();
  return useMutation({
    mutationFn: (notificationId: number) =>
      markNotificationRead(notificationId),
    onSuccess: refresh,
  });
}

export function useMarkAllNotificationsRead() {
  const refresh = useRefreshInbox();
  return useMutation({
    mutationFn: (throughId: number | undefined) =>
      markAllNotificationsRead(
        throughId === undefined ? {} : { through_id: throughId },
      ),
    onSuccess: refresh,
  });
}

export const useNotificationPreferences = () =>
  useQuery({
    queryKey: queryKeys.notificationPreferences,
    queryFn: getNotificationPreferences,
  });

/** Shows what the server saved, not what was sent. */
export function useSaveNotificationPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: NotificationPreferences) =>
      saveNotificationPreferences(body),
    onSuccess: (saved) =>
      qc.setQueryData(queryKeys.notificationPreferences, saved),
  });
}

// Attractions: read-only and rarely changed, so a long staleTime and no polling.

/**
 * Markers for a map area (or, with null bounds, for a search). The previous
 * markers stay on screen while the next area loads, so they don't flicker.
 */
export const useAttractionsInBounds = (
  bounds: Bounds | null,
  filters: AttractionFilters = {},
  enabled = true,
) =>
  useQuery({
    queryKey: queryKeys.attractionMarkers(boundsKey(bounds), filters),
    queryFn: () => listAttractions(bounds, filters),
    staleTime: ATTRACTION_STALE_MS,
    placeholderData: keepPreviousData,
    enabled,
  });

/**
 * Several marker searches at once, e.g. the variants of a trip destination.
 * Results come back in the same order as the terms.
 */
export const useAttractionSearches = (
  terms: string[],
  limit: number,
  enabled = true,
) =>
  useQueries({
    queries: terms.map((q) => {
      const filters = { q, limit };
      return {
        queryKey: queryKeys.attractionMarkers(boundsKey(null), filters),
        queryFn: () => listAttractions(null, filters),
        staleTime: ATTRACTION_STALE_MS,
        enabled,
      };
    }),
  });

/** Full details for one attraction; null id waits. 404 means it was hidden. */
export const useAttraction = (attractionId: number | null) =>
  useQuery({
    queryKey: queryKeys.attraction(attractionId ?? -1),
    queryFn: () => getAttraction(attractionId!),
    staleTime: ATTRACTION_STALE_MS,
    enabled: attractionId != null,
  });

/** Load an attraction's details on demand (e.g. when it is chosen), using the cache. */
export function useFetchAttraction() {
  const qc = useQueryClient();
  return (attractionId: number) =>
    qc.fetchQuery({
      queryKey: queryKeys.attraction(attractionId),
      queryFn: () => getAttraction(attractionId),
      staleTime: ATTRACTION_STALE_MS,
    });
}

/** Details for several attractions at once, e.g. every attraction on the itinerary. */
export const useAttractionsByIds = (ids: number[]) =>
  useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.attraction(id),
      queryFn: () => getAttraction(id),
      staleTime: ATTRACTION_STALE_MS,
      retry: false,
    })),
  });

/** Type-ahead suggestions; pass already-debounced text. Under 2 characters waits. */
export const useDestinationSuggestions = (q: string) =>
  useQuery({
    queryKey: queryKeys.destinationSuggestions(q.trim().toLowerCase()),
    queryFn: () => suggestDestinations(q.trim()),
    enabled: q.trim().length >= 2,
    staleTime: 10 * 60_000,
    placeholderData: keepPreviousData,
    retry: false,
  });
