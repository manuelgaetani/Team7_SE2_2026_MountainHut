import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MenuCourse } from '../lib/menu.ts';
import { deleteSlotMenu, fetchPastMenus, fetchSlotMenu, saveSlotMenu } from './menus.ts';

const MENUS_KEY = ['menus'] as const;

// The menu of one slot; nothing is asked while no slot is chosen.
export function useSlotMenu(slotId: number | null) {
  return useQuery({
    queryKey: [...MENUS_KEY, 'slot', slotId] as const,
    queryFn: () => fetchSlotMenu(slotId ?? 0),
    enabled: slotId !== null,
  });
}

// The saved menus the staff can reuse (staff only: hikers get 403).
export function usePastMenus(before?: { date: string; startTime: string }) {
  return useQuery({
    queryKey: [...MENUS_KEY, 'past', before?.date ?? null, before?.startTime ?? null] as const,
    queryFn: () => fetchPastMenus(before),
  });
}

export function useSaveSlotMenu() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ slotId, courses }: { slotId: number; courses: MenuCourse[] }) =>
      saveSlotMenu(slotId, courses),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MENUS_KEY }),
  });
}

// The deleted menu also leaves the list of previous menus, so every menu query is asked again.
export function useDeleteSlotMenu() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (slotId: number) => deleteSlotMenu(slotId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MENUS_KEY }),
  });
}
