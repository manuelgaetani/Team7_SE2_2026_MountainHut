import { Injectable } from '@nestjs/common';
import { MAX_DB_INT } from '@mountain-hut/shared';
import type { PredefinedHike } from '@mountain-hut/shared';
import { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { HikesRepository } from '../application/hikes.repository.port.js';
import type {
  Hike,
  HikeHikerContact,
  HikeParty,
  HikeWithEmergencyContact,
  HikeWithHiker,
  LocalMoment,
  NewHike,
  PartyMember,
} from '../domain/hike.js';

interface HikeRow {
  id: number;
  hikerId: number;
  predefinedHikeId: number | null;
  destination: string;
  route: string;
  passagePoints: string[];
  departureAt: Date;
  returnAt: Date;
  checkedInAt: Date | null;
  completedAt: Date | null;
  cancelled: boolean;
  partySize: number | null;
  // Read only where the hike is returned (see WITH_PARTY): the overlap check needs none.
  partyMembers?: PartyMember[];
}

// MH-23: the members of the party, in the order the hiker gave them.
const WITH_PARTY = {
  partyMembers: {
    select: { firstName: true, lastName: true, phone: true },
    orderBy: { position: 'asc' as const },
  },
};

// MH-23: the rows of the members, numbered in the order given.
const memberRows = (members: PartyMember[]) =>
  members.map((m, position) => ({
    position,
    firstName: m.firstName,
    lastName: m.lastName,
    phone: m.phone,
  }));

// The columns are TIMESTAMP without time zone holding the hut's local time: Prisma maps them to
// JS Dates in UTC with the same wall clock (as db-time.ts does for the slots).
const toDbMoment = (moment: LocalMoment): Date => new Date(`${moment}:00.000Z`);
const fromDbMoment = (date: Date): LocalMoment => date.toISOString().slice(0, 16);

const toHike = (row: HikeRow): Hike => ({
  id: row.id,
  hikerId: row.hikerId,
  predefinedHikeId: row.predefinedHikeId,
  destination: row.destination,
  route: row.route,
  passagePoints: row.passagePoints,
  departureAt: fromDbMoment(row.departureAt),
  returnAt: fromDbMoment(row.returnAt),
  checkedInAt: row.checkedInAt,
  // TIMESTAMPTZ: a real instant, sent as an ISO timestamp.
  completedAt: row.completedAt?.toISOString() ?? null,
  cancelled: row.cancelled,
  partySize: row.partySize,
  partyMembers: row.partyMembers ?? [],
});

// The hiker of a hike as the staff see it: the email comes from the account (none for a
// temporary hiker).
const HIKER_CONTACT = {
  id: true,
  fullName: true,
  phone: true,
  emergencyContact: true,
  user: { select: { email: true } },
};

interface HikerContactRow {
  id: number;
  fullName: string;
  phone: string | null;
  emergencyContact: string | null;
  user: { email: string } | null;
}

const toHikerContact = (hiker: HikerContactRow): HikeHikerContact => ({
  id: hiker.id,
  fullName: hiker.fullName,
  email: hiker.user?.email ?? null,
  phone: hiker.phone,
  emergencyContact: hiker.emergencyContact,
});

// Range of a Postgres INTEGER key: an id outside it cannot exist, and Prisma would fail on it.
const isDbId = (id: number): boolean => Number.isInteger(id) && id >= 1 && id <= MAX_DB_INT;

// Uses the transaction of the current unit of work, or the plain client outside one.
@Injectable()
export class PrismaHikesRepository extends HikesRepository {
  constructor(private readonly context: TransactionContext) {
    super();
  }

  private db() {
    return this.context.client();
  }

  async findHikerIdByUserId(userId: number): Promise<number | null> {
    if (!isDbId(userId)) return null;
    const hiker = await this.db().hiker.findUnique({ where: { userId }, select: { id: true } });
    return hiker?.id ?? null;
  }

  async lockHiker(hikerId: number): Promise<void> {
    await this.db().$queryRaw`SELECT id FROM hikers WHERE id = ${hikerId} FOR UPDATE`;
  }

  async findOverlapping(
    hikerId: number,
    departureAt: LocalMoment,
    returnAt: LocalMoment,
  ): Promise<Hike | null> {
    const row = await this.db().hike.findFirst({
      where: {
        hikerId,
        completedAt: null,
        departureAt: { lt: toDbMoment(returnAt) },
        returnAt: { gt: toDbMoment(departureAt) },
      },
      orderBy: { departureAt: 'asc' },
    });
    return row ? toHike(row) : null;
  }

  async predefinedHikeExists(id: number): Promise<boolean> {
    if (!isDbId(id)) return false;
    return (await this.db().predefinedHike.count({ where: { id } })) > 0;
  }

  async create(hike: NewHike): Promise<Hike> {
    const row = await this.db().hike.create({
      data: {
        hikerId: hike.hikerId,
        predefinedHikeId: hike.predefinedHikeId,
        destination: hike.destination,
        route: hike.route,
        passagePoints: hike.passagePoints,
        departureAt: toDbMoment(hike.departureAt),
        returnAt: toDbMoment(hike.returnAt),
        partySize: hike.partySize ?? null,
        // MH-23: stored with the hike in the same statement, in the order given.
        partyMembers: { create: memberRows(hike.partyMembers ?? []) },
      },
      include: WITH_PARTY,
    });
    return toHike(row);
  }

  async lockHike(id: number): Promise<Hike | null> {
    if (!isDbId(id)) return null;
    await this.db().$queryRaw`SELECT id FROM hikes WHERE id = ${id} FOR UPDATE`;
    const row = await this.db().hike.findUnique({ where: { id }, include: WITH_PARTY });
    return row ? toHike(row) : null;
  }

  async complete(id: number, completedAt: Date, cancelled: boolean): Promise<Hike> {
    const row = await this.db().hike.update({
      where: { id },
      data: { completedAt, cancelled },
      include: WITH_PARTY,
    });
    return toHike(row);
  }

  async replaceParty(id: number, party: HikeParty): Promise<Hike> {
    const row = await this.db().hike.update({
      where: { id },
      data: {
        partySize: party.partySize,
        // The old members go and the new ones come, in the same statement.
        partyMembers: { deleteMany: {}, create: memberRows(party.partyMembers) },
      },
      include: WITH_PARTY,
    });
    return toHike(row);
  }

  async findByHiker(hikerId: number): Promise<Hike[]> {
    if (!isDbId(hikerId)) return [];
    const rows = await this.db().hike.findMany({
      where: { hikerId },
      include: WITH_PARTY,
      orderBy: [{ departureAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toHike);
  }

  async findAllWithHiker(): Promise<HikeWithHiker[]> {
    const rows = await this.db().hike.findMany({
      include: { ...WITH_PARTY, hiker: { select: HIKER_CONTACT } },
      orderBy: [{ departureAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({ ...toHike(row), hiker: toHikerContact(row.hiker) }));
  }

  async findById(id: number): Promise<Hike | null> {
    if (!isDbId(id)) return null;
    const row = await this.db().hike.findUnique({ where: { id }, include: WITH_PARTY });
    return row ? toHike(row) : null;
  }

  async findWithEmergencyContact(id: number): Promise<HikeWithEmergencyContact | null> {
    if (!isDbId(id)) return null;
    const row = await this.db().hike.findUnique({
      where: { id },
      include: { ...WITH_PARTY, hiker: { select: { ...HIKER_CONTACT, notes: true } } },
    });
    if (!row) return null;
    return {
      ...toHike(row),
      hiker: { ...toHikerContact(row.hiker), notes: row.hiker.notes },
    };
  }

  async markCheckedIn(id: number, at: Date): Promise<void> {
    // One conditional UPDATE is atomic: of two concurrent check-ins only the first sets the time.
    await this.db().hike.updateMany({
      where: { id, checkedInAt: null },
      data: { checkedInAt: at },
    });
  }

  async findPredefined(): Promise<PredefinedHike[]> {
    return this.db().predefinedHike.findMany({
      select: { id: true, destination: true, route: true, passagePoints: true },
      orderBy: [{ destination: 'asc' }, { route: 'asc' }],
    });
  }
}
