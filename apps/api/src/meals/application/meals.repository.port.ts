// A slot that is a meal time, with its menu as it is stored.
export interface StoredMeal {
  slotId: number;
  date: string; // YYYY-MM-DD, hut local time
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  // null when the slot has no menu.
  menu: { text: string; updatedAt: Date } | null;
}

// Reading of the meal times (MH-11).
export abstract class MealsRepository {
  // The slots that are not over at `now` (their date and end time read in `timeZone`, the hut's),
  // with their menu: only those of `date` when it is given. Earliest first.
  abstract findMeals(timeZone: string, now: Date, date?: string): Promise<StoredMeal[]>;
}
