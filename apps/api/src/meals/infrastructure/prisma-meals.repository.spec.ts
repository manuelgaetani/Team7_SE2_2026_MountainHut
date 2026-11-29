import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { PrismaMealsRepository } from './prisma-meals.repository.js';

// MH-11 white box: the meals are one raw query with bound values. The slots that are not over
// (date and end time in the hut's zone, after now), with their menu if any, earliest first; only
// one day when it is given. The client is a mock.

const now = new Date('2035-06-15T08:00:00.000Z');
const updatedAt = new Date('2035-06-10T09:30:00.000Z');

describe('PrismaMealsRepository', () => {
  const client = { $queryRaw: vi.fn() };
  const repository = new PrismaMealsRepository(
    new TransactionContext(client as unknown as PrismaService),
  );

  // $queryRaw is a tagged template: the SQL text comes first, then the bound values. A nested
  // Prisma.sql fragment is a value too, with its own text and values.
  const call = () => client.$queryRaw.mock.calls[0] as [string[], ...unknown[]];
  const queryText = () => call()[0].join('?');
  const fragment = () => call()[3] as { sql: string; values: unknown[] };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('maps the rows: a slot with its menu, and a slot without a menu', async () => {
    client.$queryRaw.mockResolvedValue([
      {
        id: 7,
        date: '2035-06-15',
        start_time: '12:00',
        end_time: '14:00',
        text: 'Soup',
        updated_at: updatedAt,
      },
      {
        id: 9,
        date: '2035-06-15',
        start_time: '19:00',
        end_time: '21:00',
        text: null,
        updated_at: null,
      },
    ]);
    await expect(repository.findMeals('Europe/Rome', now)).resolves.toEqual([
      {
        slotId: 7,
        date: '2035-06-15',
        startTime: '12:00',
        endTime: '14:00',
        menu: { text: 'Soup', updatedAt },
      },
      { slotId: 9, date: '2035-06-15', startTime: '19:00', endTime: '21:00', menu: null },
    ]);
  });

  it('keeps the slots whose end, read in the time zone, is after now, earliest first', async () => {
    client.$queryRaw.mockResolvedValue([]);
    await repository.findMeals('Europe/Rome', now);
    const text = queryText();
    expect(text).toContain('LEFT JOIN menus m ON m.slot_id = s.id');
    expect(text).toContain('((s.date + s.end_time) AT TIME ZONE ?::text) > ?');
    expect(text).toContain('ORDER BY s.date, s.start_time, s.end_time, s.id');
    expect(call().slice(1, 3)).toEqual(['Europe/Rome', now]);
  });

  it('reads every day when no date is given', async () => {
    client.$queryRaw.mockResolvedValue([]);
    await repository.findMeals('Europe/Rome', now);
    expect(fragment().sql).toBe('');
  });

  it('reads one day, bound as a value, when a date is given', async () => {
    client.$queryRaw.mockResolvedValue([]);
    await repository.findMeals('Europe/Rome', now, "2035-06-15'; DROP TABLE slots; --");
    expect(fragment().sql).toBe('AND s.date = ?::date');
    expect(fragment().values).toEqual(["2035-06-15'; DROP TABLE slots; --"]);
  });
});
