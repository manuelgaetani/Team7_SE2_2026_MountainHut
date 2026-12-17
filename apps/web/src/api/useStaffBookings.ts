import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MIN_HIKER_SEARCH_LENGTH, type ChangeStaffBookingInput } from '@mountain-hut/shared';
import {
  changeStaffBooking,
  createStaffBooking,
  fetchStaffReservation,
  searchHikers,
} from './staffBookings.ts';

const HIKERS_KEY = ['hikers'] as const;
const SLOTS_KEY = ['slots'] as const;

// Runs only when the search is long enough: shorter ones would list almost every hiker.
export function useHikerSearch(search: string) {
  const term = search.trim();
  return useQuery({
    queryKey: [...HIKERS_KEY, 'search', term],
    queryFn: () => searchHikers(term),
    enabled: term.length >= MIN_HIKER_SEARCH_LENGTH,
  });
}

export function useCreateStaffBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createStaffBooking,
    onSettled: () => {
      // New hikers can appear in the search, and the slots have fewer free seats.
      void queryClient.invalidateQueries({ queryKey: HIKERS_KEY });
      void queryClient.invalidateQueries({ queryKey: SLOTS_KEY });
    },
  });
}

// MH-13: read once each time the dialog opens, so a refetch never moves the form under the staff.
export function useStaffReservation(id: number) {
  return useQuery({
    queryKey: ['staff-bookings', id] as const,
    queryFn: () => fetchStaffReservation(id),
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useChangeStaffBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: ChangeStaffBookingInput }) =>
      changeStaffBooking(id, input),
    // Also after a refusal: the free seats on the floor plan may be out of date.
    onSettled: () => queryClient.invalidateQueries({ queryKey: SLOTS_KEY }),
  });
}
