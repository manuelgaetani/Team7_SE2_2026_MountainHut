import { beforeEach, describe, expect, it, vi } from 'vitest';
import { menuToText, type MenuCourse } from '@mountain-hut/shared';
import type { AppConfig } from '../../config/app-config.js';
import { ListMeals } from './list-meals.js';
import type { MealsRepository, StoredMeal } from './meals.repository.port.js';

// MH-11: the meal times and their menus. The text of a menu is always whole; its courses are read
// from the text and keep only the dishes that suit the filter. A free text has no courses.

const now = new Date('2035-06-15T08:00:00.000Z');
const updatedAt = new Date('2035-06-10T09:30:00.000Z');

const COURSES: MenuCourse[] = [
  {
    name: 'Primi',
    dishes: [
      { name: 'Pasta', translation: 'Pasta', price: 12, description: '', marks: ['GLUTEN'] },
      {
        name: 'Zuppa',
        translation: 'Soup',
        price: 9.5,
        description: '**Hot**',
        marks: ['VEGAN'],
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

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('reads the meals not over yet in the time zone of the hut, for every day', async () => {
    repo.findMeals.mockResolvedValue([]);
    await expect(useCase.execute({}, now)).resolves.toEqual([]);
    expect(repo.findMeals).toHaveBeenCalledWith('Europe/Zurich', now, undefined);
  });

  it('reads only the meals of the day asked', async () => {
    repo.findMeals.mockResolvedValue([]);
    await useCase.execute({ date: '2035-06-15' }, now);
    expect(repo.findMeals).toHaveBeenCalledWith('Europe/Zurich', now, '2035-06-15');
  });

  it('uses the default zone of the hut when built without the configuration', async () => {
    const bare = new ListMeals(repo as unknown as MealsRepository);
    repo.findMeals.mockResolvedValue([]);
    await bare.execute({}, now);
    expect(repo.findMeals).toHaveBeenCalledWith('Europe/Rome', now, undefined);
  });

  it('uses the current time when none is given', async () => {
    repo.findMeals.mockResolvedValue([]);
    const before = Date.now();
    await useCase.execute({});
    const asked = repo.findMeals.mock.calls[0]?.[1];
    expect(asked?.getTime()).toBeGreaterThanOrEqual(before);
  });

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

  it('gives a free text with courses null', async () => {
    repo.findMeals.mockResolvedValue([meal(5, { text: FREE_TEXT, updatedAt })]);
    const [result] = await useCase.execute({}, now);
    expect(result?.menu).toEqual({
      text: FREE_TEXT,
      updatedAt: updatedAt.toISOString(),
      courses: null,
    });
  });

  it('keeps only the dishes without the excluded allergens, and the whole text', async () => {
    repo.findMeals.mockResolvedValue([meal(4, { text: EDITOR_TEXT, updatedAt })]);
    const [result] = await useCase.execute({ exclude: ['GLUTEN'] }, now);
    expect(result?.menu?.text).toBe(EDITOR_TEXT);
    expect(result?.menu?.courses).toEqual([{ name: 'Primi', dishes: [COURSES[0]?.dishes[1]] }]);
  });

  it('keeps only the dishes of the diet asked', async () => {
    repo.findMeals.mockResolvedValue([meal(4, { text: EDITOR_TEXT, updatedAt })]);
    const [result] = await useCase.execute({ diet: 'VEGETARIAN' }, now);
    expect(result?.menu?.courses?.flatMap((c) => c.dishes.map((d) => d.name))).toEqual(['Zuppa']);
  });

  it('combines the excluded allergens and the diet', async () => {
    repo.findMeals.mockResolvedValue([meal(4, { text: EDITOR_TEXT, updatedAt })]);
    const [result] = await useCase.execute({ exclude: ['GLUTEN'], diet: 'VEGETARIAN' }, now);
    expect(result?.menu?.courses).toEqual([{ name: 'Primi', dishes: [COURSES[0]?.dishes[1]] }]);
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

  it('keeps the order and the times of the slots as the repository gives them', async () => {
    repo.findMeals.mockResolvedValue([
      { ...meal(8, null), date: '2035-06-15', startTime: '12:00', endTime: '14:00' },
      { ...meal(2, null), date: '2035-06-15', startTime: '19:00', endTime: '21:30' },
    ]);
    const result = await useCase.execute({}, now);
    expect(result.map((m) => [m.slotId, m.startTime, m.endTime])).toEqual([
      [8, '12:00', '14:00'],
      [2, '19:00', '21:30'],
    ]);
  });
});
