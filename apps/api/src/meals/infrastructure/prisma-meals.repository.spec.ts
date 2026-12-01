import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { PrismaMealsRepository } from './prisma-meals.repository.js';

// MH-11 (R2-R4) white box: the meals are one raw query with bound values. The slots that are not
// over (date and end time in the hut's zone, after now), with their menu if any, earliest first;
// only one day when it is given. The client is a mock: the SQL itself runs in meals.int-spec.ts.

const now = new Date('2035-06-15T08:00:00.000Z');
const updatedAt = new Date('2035-06-10T09:30:00.000Z');

const row = (patch: Record<string, unknown> = {}) => ({
  id: 7,
  date: '2035-06-15',
  start_time: '12:00',
  end_time: '14:00',
  text: 'Soup',
  updated_at: updatedAt,
  ...patch,
});

describe('PrismaMealsRepository', () => {
  const client = { $queryRaw: vi.fn() };
  const context = new TransactionContext(client as unknown as PrismaService);
  const repository = new PrismaMealsRepository(context);

  // $queryRaw is a tagged template: the SQL text comes first, then the bound values. A nested
  // Prisma.sql fragment is a value too, with its own text and values.
  const call = () => client.$queryRaw.mock.calls[0] as [string[], ...unknown[]];
  const queryText = () => call()[0].join('?');
  const fragment = () => call()[3] as { sql: string; values: unknown[] };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('the rows (R2)', () => {
    it('maps the rows: a slot with its menu, and a slot without a menu', async () => {
      client.$queryRaw.mockResolvedValue([
        row(),
        row({ id: 9, start_time: '19:00', end_time: '21:00', text: null, updated_at: null }),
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

    it('gives no meal when no slot is left', async () => {
      client.$queryRaw.mockResolvedValue([]);
      await expect(repository.findMeals('Europe/Rome', now)).resolves.toEqual([]);
    });

    it('keeps the order of the rows', async () => {
      client.$queryRaw.mockResolvedValue([row({ id: 3 }), row({ id: 1 }), row({ id: 2 })]);
      const meals = await repository.findMeals('Europe/Rome', now);
      expect(meals.map((m) => m.slotId)).toEqual([3, 1, 2]);
    });

    it('keeps an empty menu text as a menu', async () => {
      client.$queryRaw.mockResolvedValue([row({ text: '' })]);
      const [meal] = await repository.findMeals('Europe/Rome', now);
      expect(meal?.menu).toEqual({ text: '', updatedAt });
    });

    it.each([
      ['a text without a time', { updated_at: null }],
      ['a time without a text', { text: null }],
    ])('gives menu null for %s (only a joined menu row is a menu)', async (_name, patch) => {
      client.$queryRaw.mockResolvedValue([row(patch)]);
      const [meal] = await repository.findMeals('Europe/Rome', now);
      expect(meal?.menu).toBeNull();
    });
  });

  describe('the query (R3, R4)', () => {
    it('reads the times in hut local time, as text, and joins the menu if any', async () => {
      client.$queryRaw.mockResolvedValue([]);
      await repository.findMeals('Europe/Rome', now);
      const text = queryText();
      expect(text).toContain("to_char(s.date, 'YYYY-MM-DD') AS date");
      expect(text).toContain("to_char(s.start_time, 'HH24:MI') AS start_time");
      expect(text).toContain("to_char(s.end_time, 'HH24:MI') AS end_time");
      expect(text).toContain('LEFT JOIN menus m ON m.slot_id = s.id');
    });

    it('keeps the slots whose end, read in the time zone, is after now, earliest first', async () => {
      client.$queryRaw.mockResolvedValue([]);
      await repository.findMeals('Europe/Rome', now);
      const text = queryText();
      expect(text).toContain('((s.date + s.end_time) AT TIME ZONE ?::text) > ?');
      expect(text).toContain('ORDER BY s.date, s.start_time, s.end_time, s.id');
      expect(call().slice(1, 3)).toEqual(['Europe/Rome', now]);
    });

    it('compares the end strictly: a meal that ends now is over', async () => {
      client.$queryRaw.mockResolvedValue([]);
      await repository.findMeals('Europe/Rome', now);
      expect(queryText()).not.toContain('>= ?');
    });

    it('binds the zone it is given and the time as values, never in the text', async () => {
      client.$queryRaw.mockResolvedValue([]);
      const zone = "Europe/Zurich'; DROP TABLE slots; --";
      await repository.findMeals(zone, now);
      expect(call().slice(1, 3)).toEqual([zone, now]);
      expect(queryText()).not.toContain('Zurich');
    });

    it('reads every day when no date is given', async () => {
      client.$queryRaw.mockResolvedValue([]);
      await repository.findMeals('Europe/Rome', now);
      expect(fragment().sql).toBe('');
      expect(fragment().values).toEqual([]);
    });

    it('reads one day, bound as a value, when a date is given', async () => {
      client.$queryRaw.mockResolvedValue([]);
      await repository.findMeals('Europe/Rome', now, "2035-06-15'; DROP TABLE slots; --");
      expect(fragment().sql).toBe('AND s.date = ?::date');
      expect(fragment().values).toEqual(["2035-06-15'; DROP TABLE slots; --"]);
    });

    it('runs one query, without locks: reading the meals changes nothing', async () => {
      client.$queryRaw.mockResolvedValue([]);
      await repository.findMeals('Europe/Rome', now, '2035-06-15');
      expect(client.$queryRaw).toHaveBeenCalledTimes(1);
      expect(queryText()).not.toContain('FOR UPDATE');
    });

    it('fails as the query fails', async () => {
      client.$queryRaw.mockRejectedValue(new Error('connection lost'));
      await expect(repository.findMeals('Europe/Rome', now)).rejects.toThrow('connection lost');
    });
  });

  it('uses the open transaction when there is one', async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([row()]) };
    const meals = await context.runIn(tx as unknown as Prisma.TransactionClient, () =>
      repository.findMeals('Europe/Rome', now),
    );
    expect(meals).toHaveLength(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(client.$queryRaw).not.toHaveBeenCalled();
  });
});
