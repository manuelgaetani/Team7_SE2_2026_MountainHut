import { beforeEach, describe, expect, it, vi } from 'vitest';
import { menuToText, type MenuCourse } from '@mountain-hut/shared';
import type { AppConfig } from '../../config/app-config.js';
import { ListMeals } from './list-meals.js';
import type { MealsRepository, StoredMeal } from './meals.repository.port.js';

// MH-11 (R2-R9): the meal times and their menus. The text of a menu is always whole; its courses
// are read from the text and keep only the dishes that suit the filter. A free text has no
// courses. The repository is a mock: which slots are read (end in the hut zone, after now, one
// day) is its job, tested in prisma-meals.repository.spec.ts and meals.int-spec.ts.
// Black box: meals with no menu, an editor menu, a free text; each filter and none. White box:
// the zone from the configuration or the default, the clock, the filter applied only when active.

const now = new Date('2035-06-15T08:00:00.000Z');
const updatedAt = new Date('2035-06-10T09:30:00.000Z');

const PASTA = { name: 'Pasta', translation: 'Pasta', price: 12, description: '', marks: [] };
const COURSES: MenuCourse[] = [
  {
    name: 'Primi',
    dishes: [
      { ...PASTA, marks: ['GLUTEN'] },
      {
        name: 'Zuppa',
        translation: 'Soup',
        price: 9.5,
        description: '**Hot**',
        marks: ['VEGAN'],
      },
      {
        name: 'Risotto',
        translation: 'Risotto',
        price: 14,
        description: '',
        marks: ['DAIRY', 'VEGETARIAN'],
      },
    ],
  },
  {
    name: 'Dolci',
    dishes: [
      { name: 'Torta', translation: 'Cake', price: 6, description: '', marks: ['GLUTEN', 'EGG'] },
    ],
  },
];
const [ZUPPA, RISOTTO] = [COURSES[0]?.dishes[1], COURSES[0]?.dishes[2]];
const EDITOR_TEXT = menuToText(COURSES);
const FREE_TEXT = '**Dinner**\n- Polenta\n  - gluten free on request';

const meal = (slotId: number, menu: StoredMeal['menu']): StoredMeal => ({
  slotId,
  date: '2035-06-15',
  startTime: '12:00',
  endTime: '14:00',
  menu,
});

describe('ListMeals', () => {
  const repo = { findMeals: vi.fn<MealsRepository['findMeals']>() };
  const useCase = new ListMeals(
    repo as unknown as MealsRepository,
    {
      bookingTimeZone: 'Europe/Zurich',
    } as AppConfig,
  );

  const coursesOf = async (query: Parameters<ListMeals['execute']>[0], text = EDITOR_TEXT) => {
    repo.findMeals.mockResolvedValue([meal(4, { text, updatedAt })]);
    const [result] = await useCase.execute(query, now);
    return result?.menu?.courses;
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('which meals are read (R3, R4)', () => {
    it('reads the meals not over yet in the time zone of the hut, for every day', async () => {
      repo.findMeals.mockResolvedValue([]);
      await expect(useCase.execute({}, now)).resolves.toEqual([]);
      expect(repo.findMeals).toHaveBeenCalledTimes(1);
      expect(repo.findMeals).toHaveBeenCalledWith('Europe/Zurich', now, undefined);
    });

    it('reads only the meals of the day asked', async () => {
      repo.findMeals.mockResolvedValue([]);
      await useCase.execute({ date: '2035-06-15' }, now);
      expect(repo.findMeals).toHaveBeenCalledWith('Europe/Zurich', now, '2035-06-15');
    });

    it('does not give the filter to the repository: the filter only changes the dishes', async () => {
      repo.findMeals.mockResolvedValue([]);
      await useCase.execute({ date: '2035-06-15', exclude: ['GLUTEN'], diet: 'VEGAN' }, now);
      expect(repo.findMeals).toHaveBeenCalledWith('Europe/Zurich', now, '2035-06-15');
    });

    it('uses the default zone of the hut when built without the configuration', async () => {
      const bare = new ListMeals(repo as unknown as MealsRepository);
      repo.findMeals.mockResolvedValue([]);
      await bare.execute({}, now);
      expect(repo.findMeals).toHaveBeenCalledWith('Europe/Rome', now, undefined);
    });

    it('uses the current time when none is given', async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(now);
        repo.findMeals.mockResolvedValue([]);
        await useCase.execute({});
        expect(repo.findMeals.mock.calls[0]?.[1]).toEqual(now);
      } finally {
        vi.useRealTimers();
      }
    });

    it('fails as the repository fails', async () => {
      repo.findMeals.mockRejectedValue(new Error('database down'));
      await expect(useCase.execute({}, now)).rejects.toThrow('database down');
    });
  });

  describe('each meal (R2, R5, R9)', () => {
    it('gives a meal without a menu with menu null', async () => {
      repo.findMeals.mockResolvedValue([meal(3, null)]);
      await expect(useCase.execute({}, now)).resolves.toEqual([
        { slotId: 3, date: '2035-06-15', startTime: '12:00', endTime: '14:00', menu: null },
      ]);
    });

    it('gives the text, the time it was written and the courses read from the text', async () => {
      repo.findMeals.mockResolvedValue([meal(4, { text: EDITOR_TEXT, updatedAt })]);
      const [result] = await useCase.execute({}, now);
      expect(result?.menu).toEqual({
        text: EDITOR_TEXT,
        updatedAt: '2035-06-10T09:30:00.000Z',
        courses: COURSES,
      });
    });

    it('gives the time the menu was written as an ISO 8601 string in UTC', async () => {
      const written = new Date('2035-12-31T23:59:59.123+01:00');
      repo.findMeals.mockResolvedValue([meal(4, { text: FREE_TEXT, updatedAt: written })]);
      const [result] = await useCase.execute({}, now);
      expect(result?.menu?.updatedAt).toBe('2035-12-31T22:59:59.123Z');
    });

    it('gives a free text with courses null', async () => {
      repo.findMeals.mockResolvedValue([meal(5, { text: FREE_TEXT, updatedAt })]);
      const [result] = await useCase.execute({}, now);
      expect(result?.menu).toEqual({
        text: FREE_TEXT,
        updatedAt: updatedAt.toISOString(),
        courses: null,
      });
    });

    it('reads an editor menu stored with Windows line endings', async () => {
      expect(await coursesOf({}, EDITOR_TEXT.replace(/\n/g, '\r\n'))).toEqual(COURSES);
    });

    it('gives only date, times and menu: nothing about seats', async () => {
      repo.findMeals.mockResolvedValue([meal(3, null)]);
      const [result] = await useCase.execute({}, now);
      expect(Object.keys(result ?? {}).sort()).toEqual([
        'date',
        'endTime',
        'menu',
        'slotId',
        'startTime',
      ]);
    });
  });

  describe('the filter (R6-R9)', () => {
    it('gives every dish when the filter leaves nothing out', async () => {
      expect(await coursesOf({ exclude: [] })).toEqual(COURSES);
    });

    it('keeps only the dishes without the excluded allergen, and the whole text', async () => {
      repo.findMeals.mockResolvedValue([meal(4, { text: EDITOR_TEXT, updatedAt })]);
      const [result] = await useCase.execute({ exclude: ['GLUTEN'] }, now);
      expect(result?.menu?.text).toBe(EDITOR_TEXT);
      expect(result?.menu?.courses).toEqual([{ name: 'Primi', dishes: [ZUPPA, RISOTTO] }]);
    });

    it('keeps only the dishes without any of the excluded allergens', async () => {
      expect(await coursesOf({ exclude: ['GLUTEN', 'DAIRY'] })).toEqual([
        { name: 'Primi', dishes: [ZUPPA] },
      ]);
    });

    it('keeps the vegetarian and vegan dishes for a vegetarian party', async () => {
      expect(await coursesOf({ diet: 'VEGETARIAN' })).toEqual([
        { name: 'Primi', dishes: [ZUPPA, RISOTTO] },
      ]);
    });

    it('keeps only the vegan dishes for a vegan party', async () => {
      expect(await coursesOf({ diet: 'VEGAN' })).toEqual([{ name: 'Primi', dishes: [ZUPPA] }]);
    });

    it('combines the excluded allergens and the diet', async () => {
      expect(await coursesOf({ exclude: ['DAIRY'], diet: 'VEGETARIAN' })).toEqual([
        { name: 'Primi', dishes: [ZUPPA] },
      ]);
    });

    it('keeps a meal where no dish suits, with an empty list of courses', async () => {
      const cakeOnly = menuToText([COURSES[1] as MenuCourse]);
      repo.findMeals.mockResolvedValue([meal(6, { text: cakeOnly, updatedAt })]);
      const result = await useCase.execute({ exclude: ['EGG'] }, now);
      expect(result).toEqual([
        {
          slotId: 6,
          date: '2035-06-15',
          startTime: '12:00',
          endTime: '14:00',
          menu: { text: cakeOnly, updatedAt: updatedAt.toISOString(), courses: [] },
        },
      ]);
    });

    it('gives a free text whole and unfiltered when a filter is asked', async () => {
      repo.findMeals.mockResolvedValue([meal(5, { text: FREE_TEXT, updatedAt })]);
      const [result] = await useCase.execute({ exclude: ['GLUTEN'], diet: 'VEGAN' }, now);
      expect(result?.menu).toEqual({
        text: FREE_TEXT,
        updatedAt: updatedAt.toISOString(),
        courses: null,
      });
    });

    it('keeps every meal with a filter: no menu, free text, editor menu', async () => {
      repo.findMeals.mockResolvedValue([
        meal(1, null),
        meal(2, { text: FREE_TEXT, updatedAt }),
        meal(3, { text: EDITOR_TEXT, updatedAt }),
      ]);
      const result = await useCase.execute({ diet: 'VEGAN' }, now);
      expect(result.map((m) => [m.slotId, m.menu?.courses])).toEqual([
        [1, undefined],
        [2, null],
        [3, [{ name: 'Primi', dishes: [ZUPPA] }]],
      ]);
    });
  });

  it('keeps the order, the days and the times of the slots as the repository gives them', async () => {
    repo.findMeals.mockResolvedValue([
      { ...meal(8, null), date: '2035-06-15', startTime: '12:00', endTime: '14:00' },
      { ...meal(2, null), date: '2035-06-15', startTime: '19:00', endTime: '21:30' },
      { ...meal(5, null), date: '2035-06-16', startTime: '07:00', endTime: '09:00' },
    ]);
    const result = await useCase.execute({}, now);
    expect(result.map((m) => [m.slotId, m.date, m.startTime, m.endTime])).toEqual([
      [8, '2035-06-15', '12:00', '14:00'],
      [2, '2035-06-15', '19:00', '21:30'],
      [5, '2035-06-16', '07:00', '09:00'],
    ]);
  });
});
