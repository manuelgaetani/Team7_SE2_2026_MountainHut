import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StaffHikeAlert } from '@mountain-hut/shared';
import { dismissHikeAlert, fetchHikeAlerts } from './hikeAlerts.ts';

const HIKE_ALERTS_KEY = ['hikes', 'alerts'] as const;

// How often the open pages ask for new alerts: the API raises them once a minute.
export const HIKE_ALERTS_POLL_MS = 30 * 1000;

// MH-24: the alerts of the logged-in staff member, read again every 30 seconds on every page.
// Off for visitors and hikers, who have no alerts.
export function useHikeAlerts(enabled: boolean) {
  return useQuery({
    queryKey: HIKE_ALERTS_KEY,
    queryFn: fetchHikeAlerts,
    enabled,
    refetchInterval: HIKE_ALERTS_POLL_MS,
  });
}

// MH-24: closes the alerts of one hike at once (one card can stand for several hours of the same
// hike). They leave the screen before the API answers; after a failure they come back, and the
// list is read again either way, so it shows what the API has.
export function useDismissHikeAlerts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => Promise.all(ids.map(dismissHikeAlert)),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: HIKE_ALERTS_KEY });
      const previous = queryClient.getQueryData<StaffHikeAlert[]>(HIKE_ALERTS_KEY);
      queryClient.setQueryData<StaffHikeAlert[]>(HIKE_ALERTS_KEY, (alerts) =>
        alerts?.filter((alert) => !ids.includes(alert.id)),
      );
      return { previous };
    },
    onError: (_error, _ids, context) => {
      queryClient.setQueryData(HIKE_ALERTS_KEY, context?.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: HIKE_ALERTS_KEY });
    },
  });
}
