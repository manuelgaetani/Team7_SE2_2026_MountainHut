import type { EmailContent } from './booking-confirmation.js';
import { escapeHtml } from './escape-html.js';

export interface HikeAlertData {
  kind: 'OVERDUE' | 'RETURNED';
  // OVERDUE: whole hours after the expected return; null for RETURNED.
  hoursOverdue: number | null;
  hikerName: string;
  hikerPhone: string | null;
  destination: string;
  // Expected return, the hut's local date and time: 'YYYY-MM-DDTHH:MM'.
  returnAt: string;
  // RETURNED: when the hiker marked the hike as completed.
  completedAt: Date | null;
  // The hut's time zone, to show completedAt.
  timeZone: string;
  // Page of the web app with the registered hikes.
  link: string;
}

// The expected return carries no time zone: formatted in UTC so it is shown unchanged.
const returnFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

const formatReturn = (moment: string): string => returnFormat.format(new Date(`${moment}:00.000Z`));

const formatInstant = (instant: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(instant);

const hours = (count: number): string => (count === 1 ? '1 hour' : `${count} hours`);

// MH-24: the email sent to the hut staff when a hiker is late on the expected return, and when a
// hiker already reported as late is back. Only what is needed to act: who, where, when, and how
// to call them; the rest is in the web app (MH-25 for the emergency details).
export function hikeAlertEmail(data: HikeAlertData): EmailContent {
  const late = data.kind === 'OVERDUE';
  const subject = late
    ? `Overdue hiker: ${data.hikerName} is ${hours(data.hoursOverdue ?? 0)} late`
    : `Hiker back: ${data.hikerName} has completed the hike`;
  const intro = late
    ? `${data.hikerName} has not marked the hike as completed ${hours(data.hoursOverdue ?? 0)} after the expected return. Assess the situation and, if needed, start the safety procedure.`
    : `${data.hikerName}, reported as overdue, has marked the hike as completed${
        data.completedAt ? ` on ${formatInstant(data.completedAt, data.timeZone)}` : ''
      }. No further alerts will be sent for this hike.`;

  const rows: [string, string][] = [
    ['Hiker', data.hikerName],
    ['Mobile', data.hikerPhone ?? 'Not provided'],
    ['Destination', data.destination],
    ['Expected return', formatReturn(data.returnAt)],
  ];

  const text = [
    intro,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    `Open the registered hikes: ${data.link}`,
  ].join('\n');

  const htmlRows = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#55675f">${escapeHtml(label)}</td><td style="padding:4px 0">${escapeHtml(value)}</td></tr>`,
    )
    .join('');
  const link = escapeHtml(data.link);
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#ffffff;color:#173d33;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5">
<p>${escapeHtml(intro)}</p>
<table role="presentation" style="border-collapse:collapse;margin:16px 0">${htmlRows}</table>
<p><a href="${link}" style="color:#173d33;font-weight:bold">Open the registered hikes</a></p>
<p style="color:#55675f;font-size:13px">If the link does not work, copy this address into your browser:<br>${link}</p>
</body></html>`;
  return { subject, text, html, attachments: [] };
}
