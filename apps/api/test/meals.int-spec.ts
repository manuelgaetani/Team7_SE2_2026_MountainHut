import { menuToText, type MenuCourse } from '@mountain-hut/shared';
import { loadAppConfig } from '../src/config/app-config.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { ListMeals } from '../src/meals/application/list-meals.js';
import { PrismaMealsRepository } from '../src/meals/infrastructure/prisma-meals.repository.js';
import { createSlot, resetDatabase } from './integration/database.js';

// MH-11 with PostgreSQL: the meal times not over yet, read in the time zone of the hut, with the
// menu of each slot joined, and the dishes filtered from the stored text.
// 12:00-14:00 at the hut is 10:00-12:00 UTC in summer and 11:00-13:00 UTC in winter.
const SUMMER_END = new Date('2031-07-01T12:00:00.000Z');
const WINTER_END = new Date('2031-12-01T13:00:00.000Z');
const before = (instant: Date) => new Date(instant.getTime() - 1);

const COURSES: MenuCourse[] = [
  {
    name: 'Primi',
    dishes: [
      {
        name: 'Pizzoccheri',
        translation: 'Buckwheat pasta',
        price: 14,
        description: '',
        marks: ['GLUTEN', 'DAIRY'],
      },
      {
        name: 'Zuppa di legumi',
        translation: 'Bean soup',
        price: 10,
        description: '- *hot*',
        marks: ['VEGAN'],
      },
    ],
  },
  {
    name: 'Dolci',
    dishes: [
      {
        name: 'Torta di noci',
        translation: 'Walnut cake with crème fraîche',
        price: 6,
        description: '',
        marks: ['EGG', 'NUTS', 'VEGETARIAN'],
      },
    ],
  },
];

describe('Meals with PostgreSQL (integration) - MH-11', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const useCase = new ListMeals(new PrismaMealsRepository(new TransactionContext(prisma)), config);

  const writeMenu = (slotId: number, text: string) =>
    prisma.menu.create({ data: { slotId, text } });
  const ids = (meals: { slotId: number }[]) => meals.map((m) => m.slotId);

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('which meals', () => {
    it('lists a slot until its end in the time zone of the hut, in summer', async () => {
      const id = await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      expect(ids(await useCase.execute({}, before(SUMMER_END)))).toEqual([id]);
      expect(await useCase.execute({}, SUMMER_END)).toEqual([]);
    });

    it('lists a slot until its end in the time zone of the hut, in winter', async () => {
      const id = await createSlot(prisma, '2031-12-01', '12:00', '14:00', [4]);
      expect(ids(await useCase.execute({}, before(WINTER_END)))).toEqual([id]);
      expect(await useCase.execute({}, WINTER_END)).toEqual([]);
    });

    it('still lists a slot that has started and is not over', async () => {
      const id = await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      expect(ids(await useCase.execute({}, new Date('2031-07-01T11:00:00.000Z')))).toEqual([id]);
    });

    it('lists the slots earliest first, over several days, with their local times', async () => {
      const dinner = await createSlot(prisma, '2031-07-02', '19:00', '21:00', [4]);
      const lunch2 = await createSlot(prisma, '2031-07-02', '12:00', '14:00', [4]);
      const lunch1 = await createSlot(prisma, '2031-07-01', '12:30', '14:00', []);
      const meals = await useCase.execute({}, new Date('2031-06-30T00:00:00.000Z'));
      expect(meals.map((m) => [m.slotId, m.date, m.startTime, m.endTime])).toEqual([
        [lunch1, '2031-07-01', '12:30', '14:00'],
        [lunch2, '2031-07-02', '12:00', '14:00'],
        [dinner, '2031-07-02', '19:00', '21:00'],
      ]);
    });

    it('lists only the slots of the day asked', async () => {
      await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      const asked = await createSlot(prisma, '2031-07-02', '12:00', '14:00', [4]);
      await createSlot(prisma, '2031-07-03', '12:00', '14:00', [4]);
      const meals = await useCase.execute(
        { date: '2031-07-02' },
        new Date('2031-06-30T00:00:00.000Z'),
      );
      expect(ids(meals)).toEqual([asked]);
    });

    it('leaves out the meals of the day asked that are already over', async () => {
      await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      const dinner = await createSlot(prisma, '2031-07-01', '19:00', '21:00', [4]);
      expect(ids(await useCase.execute({ date: '2031-07-01' }, SUMMER_END))).toEqual([dinner]);
    });

    it('gives nothing for a day in the past', async () => {
      await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      expect(
        await useCase.execute({ date: '2031-07-01' }, new Date('2031-07-05T00:00:00.000Z')),
      ).toEqual([]);
    });
  });

  describe('menus', () => {
    it('gives a slot without a menu with menu null, and a menu with its text and time', async () => {
      const without = await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      const withMenu = await createSlot(prisma, '2031-07-01', '19:00', '21:00', [4]);
      const row = await writeMenu(withMenu, '**Polenta**\n- with cheese');

      const meals = await useCase.execute({}, new Date('2031-06-30T00:00:00.000Z'));

      expect(meals).toEqual([
        { slotId: without, date: '2031-07-01', startTime: '12:00', endTime: '14:00', menu: null },
        {
          slotId: withMenu,
          date: '2031-07-01',
          startTime: '19:00',
          endTime: '21:00',
          menu: {
            text: '**Polenta**\n- with cheese',
            updatedAt: row.updatedAt.toISOString(),
            courses: null,
          },
        },
      ]);
    });

    it('reads the courses of a menu written by the editor', async () => {
      const id = await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      await writeMenu(id, menuToText(COURSES));
      const [meal] = await useCase.execute({}, new Date('2031-06-30T00:00:00.000Z'));
      expect(meal?.menu?.courses).toEqual(COURSES);
    });

    it('filters the stored dishes and keeps the whole text', async () => {
      const id = await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      const text = menuToText(COURSES);
      await writeMenu(id, text);

      const [meal] = await useCase.execute(
        { exclude: ['GLUTEN', 'NUTS'], diet: 'VEGETARIAN' },
        new Date('2031-06-30T00:00:00.000Z'),
      );

      expect(meal?.menu?.text).toBe(text);
      expect(meal?.menu?.courses).toEqual([{ name: 'Primi', dishes: [COURSES[0]?.dishes[1]] }]);
    });

    it('shows each slot with its own menu when the same text is used on two slots', async () => {
      const a = await createSlot(prisma, '2031-07-01', '12:00', '14:00', [4]);
      const b = await createSlot(prisma, '2031-07-02', '12:00', '14:00', [4]);
      await writeMenu(a, 'Same menu');
      await writeMenu(b, 'Same menu');
      const meals = await useCase.execute({}, new Date('2031-06-30T00:00:00.000Z'));
      expect(meals.map((m) => [m.slotId, m.menu?.text])).toEqual([
        [a, 'Same menu'],
        [b, 'Same menu'],
      ]);
    });
  });
});
