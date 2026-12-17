import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChangeBookingInput } from '@mountain-hut/shared';
import {
  cancelBooking,
  changeBooking,
  createBooking,
  fetchMyBookings,
  fetchSlots,
} from './bookings.ts';
import { BOOKING_UPDATES_KEY } from './useBookingUpdates.ts';

export const MY_BOOKINGS_KEY = ['bookings', 'me'] as const;
// The booking page and the change dialog read the same list of slots.
export const SLOTS_KEY = ['slots'] as const;

// The slots a hiker can book or move a booking to.
export function useBookableSlots() {
  return useQuery({ queryKey: SLOTS_KEY, queryFn: fetchSlots });
}

export function useCreateBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createBooking,
    onSettled: () => queryClient.invalidateQueries({ queryKey: SLOTS_KEY }),
  });
}

export function useMyBookings() {
  return useQuery({ queryKey: MY_BOOKINGS_KEY, queryFn: fetchMyBookings });
}

export function useChangeBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: ChangeBookingInput }) =>
      changeBooking(id, input),
    // The booking and the free seats of the slots have changed, and the bell lists the change at
    // once (MH-14), without waiting for its next read.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_KEY }),
        queryClient.invalidateQueries({ queryKey: SLOTS_KEY }),
        queryClient.invalidateQueries({ queryKey: BOOKING_UPDATES_KEY }),
      ]),
  });
}

// Sends a change outside of a mounted form, e.g. from the Undo of a toast after the dialog closed.
export function useSendBookingChange() {
  const queryClient = useQueryClient();
  return useCallback(
    async (id: number, input: ChangeBookingInput) => {
      try {
        return await changeBooking(id, input);
      } finally {
        // MH-14: the bell too, at once: a change is listed, a cancelled booking leaves it.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_KEY }),
          queryClient.invalidateQueries({ queryKey: SLOTS_KEY }),
          queryClient.invalidateQueries({ queryKey: BOOKING_UPDATES_KEY }),
        ]);
      }
    },
    [queryClient],
  );
}

// Cancels outside of a mounted dialog: the cancellation is sent when its Undo toast goes away.
export function useSendCancellation() {
  const queryClient = useQueryClient();
  return useCallback(
    async (id: number) => {
      try {
        return await cancelBooking(id);
      } finally {
        // MH-14: the bell too, at once: a change is listed, a cancelled booking leaves it.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_KEY }),
          queryClient.invalidateQueries({ queryKey: SLOTS_KEY }),
          queryClient.invalidateQueries({ queryKey: BOOKING_UPDATES_KEY }),
        ]);
      }
    },
    [queryClient],
  );
}
