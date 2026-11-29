import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { MealsRepository } from '../application/meals.repository.port.js';
import type { StoredMeal } from '../application/meals.repository.port.js';

@Injectable()
export class PrismaMealsRepository extends MealsRepository {
  constructor(private readonly context: TransactionContext) {
    super();
  }

  async findMeals(timeZone: string, now: Date, date?: string): Promise<StoredMeal[]> {
    const onDate = date === undefined ? Prisma.empty : Prisma.sql`AND s.date = ${date}::date`;
    const rows = await this.context.client().$queryRaw<
      {
        id: number;
        date: string;
        start_time: string;
        end_time: string;
        text: string | null;
        updated_at: Date | null;
      }[]
    >`
      SELECT s.id,
             to_char(s.date, 'YYYY-MM-DD') AS date,
             to_char(s.start_time, 'HH24:MI') AS start_time,
             to_char(s.end_time, 'HH24:MI') AS end_time,
             m.text,
             m.updated_at
      FROM slots s
      LEFT JOIN menus m ON m.slot_id = s.id
      WHERE ((s.date + s.end_time) AT TIME ZONE ${timeZone}::text) > ${now}
      ${onDate}
      ORDER BY s.date, s.start_time, s.end_time, s.id`;
    return rows.map((r) => ({
      slotId: r.id,
      date: r.date,
      startTime: r.start_time,
      endTime: r.end_time,
      menu:
        r.text !== null && r.updated_at !== null ? { text: r.text, updatedAt: r.updated_at } : null,
    }));
  }
}
