import type { RegisteredHike, StaffHike } from '@mountain-hut/shared';
import { dateFull, fromIsoDate } from './dates.ts';

// MH-24 / MH-25: a hike becomes overdue 2 hours after its expected return when still open.
export const HIKE_OVERDUE_FIRST_HOUR = 2;

const MAX_DB_ID = 2_147_483_647;

export interface HikePartyMemberInfo {
  firstName?: string;
  lastName?: string;
  name?: string | null;
  phone?: string | null;
}

export interface StaffHikeWithParty extends StaffHike {
  partySize?: number | null;
  partyMembers?: HikePartyMemberInfo[];
}

// A hike id from the URL: a positive integer the database can hold, otherwise null.
export function parseHikeId(raw: string | undefined): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return id <= MAX_DB_ID ? id : null;
}

const localDate = (date: string, time: string): Date => {
  const d = fromIsoDate(date);
  const [hours, minutes] = time.split(':').map(Number);
  d.setHours(hours, minutes, 0, 0);
  return d;
};

const compactDuration = (minutes: number): string => {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) return restMinutes === 0 ? `${hours}h` : `${hours}h ${restMinutes}m`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0 ? `${days}d` : `${days}d ${restHours}h`;
};

// Whole minutes elapsed since the expected return (negative before it).
export function minutesOverdue(hike: RegisteredHike, now: Date): number {
  return Math.floor(
    (now.getTime() - localDate(hike.returnDate, hike.returnTime).getTime()) / 60_000,
  );
}

// An open hike is overdue once 2 hours have passed since its expected return.
export function isHikeOverdue(hike: RegisteredHike, now: Date): boolean {
  return hike.completedAt === null && minutesOverdue(hike, now) >= HIKE_OVERDUE_FIRST_HOUR * 60;
}

export function overdueDuration(hike: RegisteredHike, now: Date): string {
  const minutes = Math.max(0, minutesOverdue(hike, now));
  return `${compactDuration(minutes)} overdue`;
}

export function memberDisplayName(member: HikePartyMemberInfo): string {
  const full = [member.firstName, member.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  if (full) return full;
  const legacy = member.name?.trim();
  return legacy || 'Name not given';
}

const formatLocalMoment = (date: string, time: string): string =>
  `${dateFull(fromIsoDate(date))}, ${time}`;

const formatCheckIn = (iso: string | null | undefined): string => {
  if (!iso) return 'No departure check-in recorded';
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${dateFull(d)}, ${hh}:${mm}`;
};

// Plain-text rescue briefing for the warden to copy or pass to rescue services.
export function formatRescueSummary(hike: StaffHikeWithParty, now: Date): string {
  const members = hike.partyMembers ?? [];
  const lines = [
    `RESCUE BRIEFING — OVERDUE HIKE (#${hike.id})`,
    `Destination: ${hike.destination}`,
    `Status: ${overdueDuration(hike, now)}`,
    `Planned route: ${hike.route}`,
    `Passage points: ${hike.passagePoints.length > 0 ? hike.passagePoints.join(' -> ') : 'None specified'}`,
    `Departure: ${formatLocalMoment(hike.departureDate, hike.departureTime)}`,
    `Expected return: ${formatLocalMoment(hike.returnDate, hike.returnTime)}`,
    `Departure check-in: ${formatCheckIn(hike.checkedInAt)}`,
    '',
    'REGISTERING HIKER & EMERGENCY CONTACT',
    `Emergency contact: ${hike.hiker.emergencyContact ?? 'Not provided'}`,
    `Hiker: ${hike.hiker.fullName}`,
    `Phone: ${hike.hiker.phone ?? 'Not provided'}`,
    `Email: ${hike.hiker.email ?? 'Not provided'}`,
    '',
    'PARTY DETAILS',
  ];

  if (hike.partySize !== undefined && hike.partySize !== null) {
    lines.push(
      `Declared party size: ${hike.partySize === 1 ? '1 person' : `${hike.partySize} people`}`,
    );
  } else {
    lines.push('Declared party size: Not specified');
  }

  lines.push(
    `1. ${hike.hiker.fullName} (Registered hike) — Phone: ${hike.hiker.phone ?? 'Not provided'}`,
  );

  members.forEach((member, index) => {
    const phone = member.phone ? member.phone : 'Phone not provided';
    lines.push(`${index + 2}. ${memberDisplayName(member)} — Phone: ${phone}`);
  });

  if (hike.partySize !== undefined && hike.partySize !== null) {
    const unnamedCount = hike.partySize - 1 - members.length;
    if (unnamedCount > 0) {
      lines.push(
        `+ ${unnamedCount} additional unnamed ${unnamedCount === 1 ? 'member' : 'members'} in party`,
      );
    }
  }

  return lines.join('\n');
}
