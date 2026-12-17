import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RegisteredHike, UpdateHikePartyInput } from '@mountain-hut/shared';
import {
  checkInHike,
  completeHike,
  fetchHikeEmergency,
  fetchMyHikes,
  fetchPredefinedHikes,
  fetchStaffHikes,
  registerHike,
  updateHikeParty,
} from './hikes.ts';

const PREDEFINED_HIKES_KEY = ['hikes', 'predefined'] as const;
const MY_HIKES_KEY = ['hikes', 'mine'] as const;
const STAFF_HIKES_KEY = ['hikes', 'staff'] as const;
const hikeEmergencyKey = (id: number) => ['hikes', 'emergency', id] as const;

// The hut's predefined hikes: reference data, it rarely changes.
export function usePredefinedHikes() {
  return useQuery({
    queryKey: PREDEFINED_HIKES_KEY,
    queryFn: fetchPredefinedHikes,
    staleTime: 5 * 60 * 1000,
  });
}

// The hikes of the logged-in hiker, for the personal area.
export function useMyHikes() {
  return useQuery({ queryKey: MY_HIKES_KEY, queryFn: fetchMyHikes });
}

// How often the staff pages ask for the hikes again: a hike registered, checked in or closed by a
// hiker shows up at the desk within this time.
const STAFF_HIKES_POLL_MS = 15 * 1000;

// Every registered hike, for the staff (hikes page and home page): the pages stay open at the desk.
export function useStaffHikes() {
  return useQuery({
    queryKey: STAFF_HIKES_KEY,
    queryFn: fetchStaffHikes,
    refetchInterval: STAFF_HIKES_POLL_MS,
  });
}

// MH-25: the emergency details of one hike, for the warden. A refusal (404, 409, 422) is an answer,
// not a glitch: it is not retried. Read again every minute, as the hiker may close the hike.
export function useHikeEmergency(id: number) {
  return useQuery({
    queryKey: hikeEmergencyKey(id),
    queryFn: () => fetchHikeEmergency(id),
    retry: false,
    refetchInterval: 60 * 1000,
  });
}

export function useRegisterHike() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: registerHike,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MY_HIKES_KEY }),
  });
}

// MH-21: a check-in changes the state of the hike in both lists.
export function useCheckInHike() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: checkInHike,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: MY_HIKES_KEY }),
        queryClient.invalidateQueries({ queryKey: STAFF_HIKES_KEY }),
      ]);
    },
  });
}

// MH-22: the closed hike replaces the open one in the hiker's list at once; the list is then read
// again, also after a refusal (409, 404), so it shows each hike as it is now.
export function useCompleteHike() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: completeHike,
    onSuccess: (closed) => {
      queryClient.setQueryData<RegisteredHike[]>(MY_HIKES_KEY, (hikes) =>
        hikes?.map((hike) => (hike.id === closed.id ? closed : hike)),
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: MY_HIKES_KEY });
    },
  });
}

// MH-23 R5: the changed hike replaces the old one in the hiker's list at once; both lists are then
// read again, also after a refusal (e.g. 422 once the hike has started), so they show it as it is.
export function useUpdateHikeParty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: UpdateHikePartyInput }) =>
      updateHikeParty(id, input),
    onSuccess: (changed) => {
      queryClient.setQueryData<RegisteredHike[]>(MY_HIKES_KEY, (hikes) =>
        hikes?.map((hike) => (hike.id === changed.id ? changed : hike)),
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: MY_HIKES_KEY });
      void queryClient.invalidateQueries({ queryKey: STAFF_HIKES_KEY });
    },
  });
}

// MH-23 R5: sends a party outside of a mounted dialog, e.g. from the Undo of a toast after the
// dialog closed. Both lists are read again either way.
export function useSendHikeParty() {
  const queryClient = useQueryClient();
  return useCallback(
    async (id: number, input: UpdateHikePartyInput) => {
      try {
        return await updateHikeParty(id, input);
      } finally {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: MY_HIKES_KEY }),
          queryClient.invalidateQueries({ queryKey: STAFF_HIKES_KEY }),
        ]);
      }
    },
    [queryClient],
  );
}
