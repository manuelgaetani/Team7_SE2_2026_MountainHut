// MH-20: how long the hiker expects to be away, from the two moments of the hut's local clock
// ('YYYY-MM-DDTHH:MM', hikeMoment in @mountain-hut/shared). The moments are read as if they were
// UTC, so a daylight saving switch between them does not add or remove an hour: the hiker leaves
// at 12:00 and comes back at 12:00 the next day, which is one day away whatever the clocks do.

const MOMENT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

const minutesOf = (moment: string): number | null => {
  const parts = MOMENT.exec(moment);
  if (!parts) return null;
  const [, year, month, day, hour, minute] = parts.map(Number);
  const at = Date.UTC(year, month - 1, day, hour, minute);
  return Number.isFinite(at) ? at / 60_000 : null;
};

export function hikeDuration(from: string, to: string): string | null {
  const start = minutesOf(from);
  const end = minutesOf(to);
  if (start === null || end === null) return null;

  const minutes = end - start;
  if (minutes <= 0) return null;

  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  return [
    days > 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : null,
    hours > 0 ? `${hours} h` : null,
    mins > 0 ? `${mins} min` : null,
  ]
    .filter(Boolean)
    .join(' ');
}
