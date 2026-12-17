const LOCALE = 'en-GB';

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Slot dates are already local to the hut (YYYY-MM-DD): build a local Date without timezone shifts. */
export function fromIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** The local calendar date of a Date as YYYY-MM-DD, the format of slot dates. */
export function toIsoDate(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A YYYY-MM-DD date moved by a number of days, in local time like the slot dates. */
export function addDays(iso: string, days: number): string {
  const d = fromIsoDate(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

export const weekdayShort = (d: Date): string =>
  capitalize(new Intl.DateTimeFormat(LOCALE, { weekday: 'short' }).format(d).replace('.', ''));

export const monthYear = (d: Date): string =>
  capitalize(new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' }).format(d));

/** "Wed 4 Nov" */
export const dateShort = (d: Date): string =>
  `${weekdayShort(d)} ${d.getDate()} ${new Intl.DateTimeFormat(LOCALE, { month: 'short' })
    .format(d)
    .replace('.', '')}`;

/** "Sunday 15 November" */
export const dateLong = (d: Date): string =>
  `${new Intl.DateTimeFormat(LOCALE, { weekday: 'long' }).format(d)} ${d.getDate()} ${new Intl.DateTimeFormat(
    LOCALE,
    { month: 'long' },
  ).format(d)}`;

/** True for a real calendar date written as YYYY-MM-DD (so not "2026-02-31"). */
export function isIsoDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    toIsoDate(fromIsoDate(value)) === value
  );
}

/** "Saturday 21 November 2026": dateLong with the year. */
export const dateFull = (d: Date): string => `${dateLong(d)} ${d.getFullYear()}`;

/** The first day of the month of a YYYY-MM-DD date, as YYYY-MM-01. */
export const monthOf = (iso: string): string => `${iso.slice(0, 7)}-01`;

/** "Nov" */
export const monthShort = (d: Date): string =>
  new Intl.DateTimeFormat(LOCALE, { month: 'short' }).format(d).replace('.', '');

/** When something happened, from its ISO timestamp: "Today, 10:42", "Yesterday, 18:05", "Wed 4 Nov, 09:30". */
export function momentLabel(timestamp: string, now: Date = new Date()): string {
  const at = new Date(timestamp);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const day = toIsoDate(at);
  const today = toIsoDate(now);
  let label = dateShort(at);
  if (day === today) label = 'Today';
  else if (day === addDays(today, -1)) label = 'Yesterday';
  return `${label}, ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}
