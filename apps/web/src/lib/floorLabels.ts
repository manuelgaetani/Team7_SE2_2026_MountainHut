import type { FloorGroup, FloorTable } from '@mountain-hut/shared';
import { ApiError } from '../api/client.ts';
import { apiErrorMessage } from './errors.ts';
import { seatsLabel } from './slotTables.ts';

export const peopleLabel = (n: number): string => (n === 1 ? '1 person' : `${n} people`);

// "4 / 6 taken", or "full" when no seat is left.
export function tableTakenLabel(table: FloorTable): string {
  return table.freeSeats === 0 ? 'full' : `${table.occupiedSeats} / ${table.capacity} taken`;
}

// "5 / 8 seats taken"
export const seatsTakenLabel = (taken: number, total: number): string =>
  `${taken} / ${total} seats taken`;

// "T4 · 6 + T5 · 2"
export const groupTablesLabel = (group: FloorGroup): string =>
  group.tables.map((t) => `T${t.tableNumber} · ${t.seats}`).join(' + ');

export const onTablesLabel = (n: number): string => (n === 1 ? 'on 1 table' : `on ${n} tables`);

// aria-label of a taken seat button, e.g. "Group A, table 4, 6 seats".
export const seatAriaLabel = (label: string, tableNumber: number, seats: number): string =>
  `Group ${label}, table ${tableNumber}, ${seatsLabel(seats)}`;

// What the staff read when the plan cannot be loaded.
export function floorErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 404) return 'Slot not found';
  return apiErrorMessage(e, 'The floor plan could not be loaded. Please try again.', [403]);
}

// What a group shows on its seats and badge, by label: the initial of the name of who booked
// ("R" for Rossi). Groups that share an initial get a number too ("R1", "R2"), so the mark
// still tells them apart without the colour.
export function groupMarks(groups: FloorGroup[]): Record<string, string> {
  const initial = (g: FloorGroup) => g.fullName.trim().charAt(0).toUpperCase() || g.label;
  const total = new Map<string, number>();
  for (const g of groups) total.set(initial(g), (total.get(initial(g)) ?? 0) + 1);

  const seen = new Map<string, number>();
  const marks: Record<string, string> = {};
  for (const g of groups) {
    const i = initial(g);
    if (total.get(i) === 1) {
      marks[g.label] = i;
    } else {
      const n = (seen.get(i) ?? 0) + 1;
      seen.set(i, n);
      marks[g.label] = `${i}${n}`;
    }
  }
  return marks;
}
