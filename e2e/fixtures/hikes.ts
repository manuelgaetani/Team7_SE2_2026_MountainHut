// Hut-local moments for the hikes the tests write in the database (MH-20, MH-21).

const HUT_ZONE = 'Europe/Rome';

/** The hut-local moment `minutes` from now, as the database stores it: "YYYY-MM-DD HH:MM". */
export function hutMoment(minutes: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HUT_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(Date.now() + minutes * 60_000));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`;
}

// The times are read when a test asks for them, so a long run never drifts out of the window.
export const started = (returnInMinutes = 180) => ({
  departureAt: hutMoment(-60),
  returnAt: hutMoment(returnInMinutes),
});
export const planned = () => ({
  departureAt: hutMoment(24 * 60),
  returnAt: hutMoment(24 * 60 + 240),
});
export const over = () => ({ departureAt: hutMoment(-26 * 60), returnAt: hutMoment(-22 * 60) });
