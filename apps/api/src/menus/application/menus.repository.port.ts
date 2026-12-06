// A menu as it is stored.
export interface StoredMenu {
  slotId: number;
  text: string;
  updatedAt: Date;
}

// A menu with the date and times of its slot.
export interface StoredMenuWithSlot extends StoredMenu {
  date: string;
  startTime: string;
  endTime: string;
}

// Cutoff identifying a slot so previous menus exclude it and any later slot.
export interface PreviousMenuCutoff {
  date: string;
  startTime: string;
}

// Storage of the menus, one for each slot at most.
export abstract class MenusRepository {
  // Creates the menu of the slot, or replaces its text. null if the slot does not exist.
  abstract save(slotId: number, text: string): Promise<StoredMenu | null>;

  // null if the slot has no menu, or does not exist.
  abstract findBySlot(slotId: number): Promise<StoredMenu | null>;

  abstract slotExists(slotId: number): Promise<boolean>;

  // The instant the slot starts, its date and start time read in the given time zone (the hut's).
  // null if the slot does not exist.
  abstract findSlotStart(slotId: number, timeZone: string): Promise<Date | null>;

  // Deletes the menu of the slot. False if the slot has no menu.
  abstract delete(slotId: number): Promise<boolean>;

  // The different menu texts written so far, each with the latest slot that uses it (strictly
  // before `before` when given): latest slot first, at most `limit`.
  abstract findPrevious(limit: number, before?: PreviousMenuCutoff): Promise<StoredMenuWithSlot[]>;
}
