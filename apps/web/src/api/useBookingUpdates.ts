import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BookingUpdate } from '@mountain-hut/shared';
import { dismissBookingUpdate, fetchBookingUpdates } from './bookingUpdates.ts';

export const BOOKING_UPDATES_KEY = ['bookings', 'updates'] as const;

// How often the open pages ask for new updates: a change made by the staff reaches the hiker within
// 10 seconds. Shorter than the alerts of the staff (MH-24, 30 seconds): the hiker is waiting for
// news about a booking they are planning around. A hidden tab does not ask; it reads them again as
// soon as it is shown.
export const BOOKING_UPDATES_POLL_MS = 10 * 1000;

// MH-14: the updates of the logged-in hiker, read again every 10 seconds on every page. Off for
// visitors and for the staff, who have no bookings.
export function useBookingUpdates(enabled: boolean) {
  return useQuery({
    queryKey: BOOKING_UPDATES_KEY,
    queryFn: fetchBookingUpdates,
    enabled,
    refetchInterval: BOOKING_UPDATES_POLL_MS,
  });
}

// MH-14: closes an update. It leaves the screen before the API answers; after a failure it comes
// back, and the list is read again either way, so it shows what the API has.
export function useDismissBookingUpdate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: dismissBookingUpdate,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: BOOKING_UPDATES_KEY });
      const previous = queryClient.getQueryData<BookingUpdate[]>(BOOKING_UPDATES_KEY);
      queryClient.setQueryData<BookingUpdate[]>(BOOKING_UPDATES_KEY, (updates) =>
        updates?.filter((update) => update.id !== id),
      );
      return { previous };
    },
    onError: (_error, _id, context) => {
      queryClient.setQueryData(BOOKING_UPDATES_KEY, context?.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: BOOKING_UPDATES_KEY });
    },
  });
}
