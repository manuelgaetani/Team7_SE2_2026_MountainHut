import { Injectable } from '@nestjs/common';
import { HIKE_OVERDUE_LAST_HOUR, MAX_DB_INT } from '@mountain-hut/shared';
import type { StaffHikeAlert } from '@mountain-hut/shared';
import { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { HikeAlertsRepository } from '../application/hike-alerts.repository.port.js';
import type { OverdueCandidate } from '../application/hike-alerts.repository.port.js';
import type { LocalMoment } from '../domain/hike.js';

// The hike columns are TIMESTAMP without time zone holding the hut's local time, read as JS Dates
// in UTC with the same wall clock (as in prisma-hikes.repository.ts).
const toDbMoment = (moment: LocalMoment): Date => new Date(`${moment}:00.000Z`);
const fromDbMoment = (date: Date): LocalMoment => date.toISOString().slice(0, 16);

const isDbId = (id: number): boolean => Number.isInteger(id) && id >= 1 && id <= MAX_DB_INT;

// Uses the transaction of the current unit of work, or the plain client outside one.
@Injectable()
export class PrismaHikeAlertsRepository extends HikeAlertsRepository {
  constructor(private readonly context: TransactionContext) {
    super();
  }

  private db() {
    return this.context.client();
  }

  async findOverdueCandidates(from: LocalMoment, to: LocalMoment): Promise<OverdueCandidate[]> {
    const rows = await this.db().hike.findMany({
      where: {
        completedAt: null,
        returnAt: { gte: toDbMoment(from), lte: toDbMoment(to) },
        // A hike that got its last alert has nothing more to raise.
        alerts: { none: { kind: 'OVERDUE', hoursOverdue: HIKE_OVERDUE_LAST_HOUR } },
      },
      select: {
        id: true,
        returnAt: true,
        alerts: {
          where: { kind: 'OVERDUE' },
          select: { hoursOverdue: true },
          orderBy: { hoursOverdue: 'desc' },
          take: 1,
        },
      },
      orderBy: [{ returnAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      hikeId: row.id,
      returnAt: fromDbMoment(row.returnAt),
      lastHours: row.alerts[0]?.hoursOverdue ?? null,
    }));
  }

  async findReturnedCandidates(since: Date): Promise<number[]> {
    const rows = await this.db().hike.findMany({
      where: {
        completedAt: { gte: since },
        cancelled: false,
        AND: [
          { alerts: { some: { kind: 'OVERDUE', skipped: false } } },
          { alerts: { none: { kind: 'RETURNED' } } },
        ],
      },
      select: { id: true },
      orderBy: { completedAt: 'asc' },
    });
    return rows.map((row) => row.id);
  }

  async findLastOverdueHours(hikeId: number): Promise<number | null> {
    const row = await this.db().hikeAlert.findFirst({
      where: { hikeId, kind: 'OVERDUE' },
      select: { hoursOverdue: true },
      orderBy: { hoursOverdue: 'desc' },
    });
    return row?.hoursOverdue ?? null;
  }

  async hasReturnedAlert(hikeId: number): Promise<boolean> {
    return (await this.db().hikeAlert.count({ where: { hikeId, kind: 'RETURNED' } })) > 0;
  }

  async createOverdue(
    hikeId: number,
    hoursOverdue: number,
    skipped: boolean,
    at: Date,
  ): Promise<number> {
    const row = await this.db().hikeAlert.create({
      data: { hikeId, kind: 'OVERDUE', hoursOverdue, skipped, createdAt: at },
      select: { id: true },
    });
    return row.id;
  }

  async createReturned(hikeId: number, at: Date): Promise<number> {
    const row = await this.db().hikeAlert.create({
      data: { hikeId, kind: 'RETURNED', createdAt: at },
      select: { id: true },
    });
    return row.id;
  }

  async findForStaff(userId: number): Promise<StaffHikeAlert[]> {
    const rows = await this.db().hikeAlert.findMany({
      where: {
        skipped: false,
        dismissals: { none: { userId } },
        OR: [{ kind: 'RETURNED' }, { hike: { completedAt: null } }],
      },
      select: {
        id: true,
        kind: true,
        hoursOverdue: true,
        createdAt: true,
        hike: {
          select: {
            id: true,
            destination: true,
            returnAt: true,
            completedAt: true,
            hiker: { select: { fullName: true, phone: true } },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => {
      const returnAt = fromDbMoment(row.hike.returnAt);
      return {
        id: row.id,
        kind: row.kind,
        hoursOverdue: row.hoursOverdue,
        createdAt: row.createdAt.toISOString(),
        hike: {
          id: row.hike.id,
          destination: row.hike.destination,
          returnDate: returnAt.slice(0, 10),
          returnTime: returnAt.slice(11, 16),
          completedAt: row.hike.completedAt?.toISOString() ?? null,
        },
        hiker: { fullName: row.hike.hiker.fullName, phone: row.hike.hiker.phone },
      };
    });
  }

  async dismiss(alertId: number, userId: number, at: Date): Promise<boolean> {
    if (!isDbId(alertId)) return false;
    const alert = await this.db().hikeAlert.findFirst({
      where: { id: alertId, skipped: false },
      select: { id: true },
    });
    if (!alert) return false;
    // Two closes sent together: the second one finds the row and changes nothing.
    await this.db().hikeAlertDismissal.createMany({
      data: [{ alertId, userId, dismissedAt: at }],
      skipDuplicates: true,
    });
    return true;
  }
}
