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

const COLOR = {
  outerBg: '#f3efe5',
  cardBg: '#ffffff',
  ink: '#173d33',
  muted: '#55675f',
  line: '#e0dccf',
  emergency: '#b3261e',
  emergencyDark: '#8c1d18',
  emergencyTint: '#fff5f3',
  emergencyBorder: '#e9b8ad',
  safe: '#173d33',
  safePill: '#235245',
  safeTint: '#eff5f2',
};

const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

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

// MH-24: the email sent to the hut staff when a hiker is missing past the expected return, and when
// a hiker already reported as missing is back. Only what is needed to act: who, where, when, and
// how to call them; the rest is in the web app (MH-25 for the emergency details).
export function hikeAlertEmail(data: HikeAlertData): EmailContent {
  const missing = data.kind === 'OVERDUE';
  const delayText = hours(data.hoursOverdue ?? 0);
  const expectedReturnText = formatReturn(data.returnAt);

  const subject = missing
    ? `[EMERGENCY] Missing hiker: ${data.hikerName} is ${delayText} late`
    : `Hiker back: ${data.hikerName} has completed the hike`;

  const headline = missing
    ? `${data.hikerName} is ${delayText} late`
    : `${data.hikerName} has completed the hike`;

  const intro = missing
    ? `${data.hikerName} has not marked the hike as completed ${delayText} after the expected return. Assess the situation and, if needed, start the safety procedure.`
    : `${data.hikerName}, reported as missing, has marked the hike as completed${
        data.completedAt ? ` on ${formatInstant(data.completedAt, data.timeZone)}` : ''
      }. No further alerts will be sent for this hike.`;

  const rows: { label: string; value: string; phoneHref?: string; highlight?: boolean }[] = [
    { label: 'Hiker', value: data.hikerName },
    {
      label: 'Mobile',
      value: data.hikerPhone ?? 'Not provided',
      ...(data.hikerPhone ? { phoneHref: `tel:${data.hikerPhone.replace(/[^\d+]/g, '')}` } : {}),
    },
    { label: 'Destination', value: data.destination },
    { label: 'Expected return', value: expectedReturnText, highlight: missing },
  ];

  const text = [
    missing ? 'EMERGENCY ALERT — MISSING HIKER' : 'SAFE ARRIVAL — ALERT RESOLVED',
    intro,
    '',
    ...rows.map((r) => `${r.label}: ${r.value}`),
    '',
    `Open the registered hikes: ${data.link}`,
  ].join('\n');

  const accent = missing ? COLOR.emergency : COLOR.safe;
  const pillBg = missing ? COLOR.emergencyDark : COLOR.safePill;
  const noticeBg = missing ? COLOR.emergencyTint : COLOR.safeTint;
  const noticeBorder = missing ? COLOR.emergencyBorder : COLOR.line;
  const cardBorder = missing ? COLOR.emergency : COLOR.line;
  const badgeLabel = missing
    ? '&#9888; EMERGENCY ALERT &middot; MISSING HIKER'
    : '&#10003; SAFE ARRIVAL &middot; ALERT RESOLVED';
  const subLine = missing
    ? `Expected return: ${escapeHtml(expectedReturnText)} &middot; Immediate assessment required`
    : `Expected return: ${escapeHtml(expectedReturnText)}`;

  const htmlRows = rows
    .map((row) => {
      const valueColor = row.highlight ? COLOR.emergency : COLOR.ink;
      const valueWeight = row.highlight ? '700' : '500';
      const formattedValue = row.phoneHref
        ? `<a href="${escapeHtml(row.phoneHref)}" style="color:${COLOR.ink};font-weight:700;text-decoration:underline;">${escapeHtml(row.value)}</a>`
        : escapeHtml(row.value);
      return `<tr><th align="left" valign="top" width="145" style="padding:11px 14px 11px 0;border-top:1px solid ${COLOR.line};font-family:${SANS};font-size:13px;line-height:20px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:${COLOR.muted};">${escapeHtml(row.label)}</th><td style="padding:11px 0;border-top:1px solid ${COLOR.line};font-family:${SANS};font-size:15px;line-height:22px;font-weight:${valueWeight};color:${valueColor};word-break:break-word;">${formattedValue}</td></tr>`;
    })
    .join('\n');

  const safeLink = escapeHtml(data.link);
  const callButton =
    missing && data.hikerPhone
      ? `<td style="padding:0 0 0 10px;"><a href="${escapeHtml(`tel:${data.hikerPhone.replace(/[^\d+]/g, '')}`)}" style="display:inline-block;padding:11px 18px;border:2px solid ${COLOR.emergency};border-radius:999px;background-color:${COLOR.cardBg};color:${COLOR.emergency};font-family:${SANS};font-size:14px;font-weight:700;text-decoration:none;">Call ${escapeHtml(data.hikerPhone)}</a></td>`
      : '';

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${COLOR.outerBg};">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${COLOR.outerBg};">${escapeHtml(intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.outerBg}">
<tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="580" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.cardBg}" style="max-width:580px;border:2px solid ${cardBorder};">
<tr><td bgcolor="${accent}" style="padding:22px 28px;background-color:${accent};color:#ffffff;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
<tr><td bgcolor="${pillBg}" style="padding:5px 11px;border-radius:999px;background-color:${pillBg};font-family:${SANS};font-size:11px;line-height:14px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#ffffff;">${badgeLabel}</td></tr>
</table>
<div style="margin:12px 0 0;font-family:${SERIF};font-size:26px;line-height:32px;font-weight:700;color:#ffffff;">${escapeHtml(headline)}</div>
<div style="margin:6px 0 0;font-family:${SANS};font-size:13px;line-height:19px;color:#ffffff;opacity:0.95;">${subLine}</div>
</td></tr>
<tr><td bgcolor="${noticeBg}" style="padding:16px 28px;background-color:${noticeBg};border-left:4px solid ${accent};border-bottom:1px solid ${noticeBorder};font-family:${SANS};font-size:15px;line-height:22px;color:${COLOR.ink};">
${escapeHtml(intro)}
</td></tr>
<tr><td style="padding:20px 28px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${htmlRows}
</table>
</td></tr>
<tr><td style="padding:16px 28px 8px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
<tr>
<td><a href="${safeLink}" style="display:inline-block;padding:12px 22px;border:2px solid ${accent};border-radius:999px;background-color:${accent};color:#ffffff;font-family:${SANS};font-size:14px;font-weight:700;text-decoration:none;">Open registered hikes</a></td>
${callButton}
</tr>
</table>
</td></tr>
<tr><td style="padding:14px 28px 24px;font-family:${SANS};font-size:12px;line-height:18px;color:${COLOR.muted};">
Mountain Hut &middot; Automated safety alert<br>
If the button does not work, copy this address into your browser:<br>
<span style="color:${COLOR.ink};word-break:break-all;">${safeLink}</span>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html, attachments: [] };
}
