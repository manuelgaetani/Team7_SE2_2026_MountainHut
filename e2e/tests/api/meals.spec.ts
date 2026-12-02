import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import {
  createPastSlot,
  createSlotOn,
  createStartedSlot,
  deleteSlot,
  setMenu,
  slotStart,
} from '../../fixtures/db.js';

// MH-11 — View meal details. Anyone sees the meal times of the hut and their menus, and keeps
// only the dishes that suit their party: GET /api/meals?date=&exclude=&diet=, no login.

interface Dish {
  name: string;
  translation: string;
  price: number;
  description: string;
  marks: string[];
}
interface Course {
  name: string;
  dishes: Dish[];
}
interface Meal {
  slotId: number;
  date: string;
  startTime: string;
  endTime: string;
  menu: { text: string; updatedAt: string; courses: Course[] | null } | null;
}

const EXCLUDE_ERROR = 'Expected allergens separated by commas: GLUTEN, DAIRY, EGG, NUTS, SOY';

// A menu in the layout of the menu editor (MH-10): two courses, four dishes with marks.
const EDITOR_MENU = [
  '## Primi',
  '',
  '### Pizzoccheri · € 14',
  '*Buckwheat pasta*',
  'Marks: Gluten, Dairy',
  'With **butter** and *sage*.',
  '',
  '### Zuppa di legumi · € 10',
  '*Bean soup*',
  'Marks: Vegan',
  '',
  '## Dolci',
  '',
  '### Torta di noci · € 6.50',
  '*Walnut cake*',
  'Marks: Egg, Nuts, Vegetarian',
  '',
  '### Frutta · € 4',
  '*Fruit*',
].join('\n');

const dishNames = (meal: Meal | undefined) =>
  meal?.menu?.courses?.flatMap((c) => c.dishes.map((d) => d.name));

let slotIds: number[] = [];
test.afterEach(() => {
  slotIds.forEach(deleteSlot);
  slotIds = [];
});
const track = (id: number): number => {
  slotIds.push(id);
  return id;
};

// MH-11 uses its own years (9000-9998), later than every other suite, so a day asked here has
// only the slots of the test.
function uniqueDate(): string {
  const day = new Date(Date.UTC(9000, 0, 1) + randomInt(0, 364_000) * 86_400_000);
  return day.toISOString().slice(0, 10);
}

async function getMeals(
  request: APIRequestContext,
  query: Record<string, string> = {},
): Promise<APIResponse> {
  return request.get('/api/meals', { params: query });
}

async function mealsOf(request: APIRequestContext, query: Record<string, string>) {
  const response = await getMeals(request, query);
  expect(response.status()).toBe(200);
  return (await response.json()) as Meal[];
}

test.describe('MH-11 Meal times and menus - public', () => {
  test('answers without a session, with the times and the menu of each slot', async ({
    request,
  }) => {
    const date = uniqueDate();
    const lunch = track(createSlotOn(date, '12:00', '14:00'));
    const dinner = track(createSlotOn(date, '19:00', '21:30'));
    setMenu(dinner, '**Polenta** with cheese');

    const meals = await mealsOf(request, { date });

    expect(meals).toEqual([
      { slotId: lunch, date, startTime: '12:00', endTime: '14:00', menu: null },
      {
        slotId: dinner,
        date,
        startTime: '19:00',
        endTime: '21:30',
        menu: { text: '**Polenta** with cheese', updatedAt: expect.any(String), courses: null },
      },
    ]);
  });

  test('gives the same answer to a hiker and to the staff', async ({
    request,
    loggedInRequest,
    employeeRequest,
  }) => {
    const date = uniqueDate();
    track(createSlotOn(date, '12:00', '14:00'));
    const anyone = await mealsOf(request, { date });
    expect(await mealsOf(loggedInRequest, { date })).toEqual(anyone);
    expect(await mealsOf(employeeRequest, { date })).toEqual(anyone);
  });

  test('shows the menu the staff write, as soon as it is written', async ({
    request,
    employeeRequest,
  }) => {
    const date = uniqueDate();
    const slotId = track(createSlotOn(date, '12:00', '14:00'));
    expect((await mealsOf(request, { date }))[0]?.menu).toBeNull();

    const text = `Menu ${randomUUID()}`;
    const put = await employeeRequest.put(`/api/slots/${slotId}/menu`, { data: { text } });
    expect(put.status()).toBe(200);
    expect((await mealsOf(request, { date }))[0]?.menu?.text).toBe(text);

    expect((await employeeRequest.delete(`/api/slots/${slotId}/menu`)).status()).toBe(204);
    expect((await mealsOf(request, { date }))[0]?.menu).toBeNull();
  });

  test('reads the courses and dishes of a menu written by the editor', async ({ request }) => {
    const date = uniqueDate();
    setMenu(track(createSlotOn(date, '12:00', '14:00')), EDITOR_MENU);

    const [meal] = await mealsOf(request, { date });

    expect(meal?.menu?.text).toBe(EDITOR_MENU);
    expect(meal?.menu?.courses).toEqual([
      {
        name: 'Primi',
        dishes: [
          {
            name: 'Pizzoccheri',
            translation: 'Buckwheat pasta',
            price: 14,
            description: 'With **butter** and *sage*.',
            marks: ['GLUTEN', 'DAIRY'],
          },
          {
            name: 'Zuppa di legumi',
            translation: 'Bean soup',
            price: 10,
            description: '',
            marks: ['VEGAN'],
          },
        ],
      },
      {
        name: 'Dolci',
        dishes: [
          {
            name: 'Torta di noci',
            translation: 'Walnut cake',
            price: 6.5,
            description: '',
            marks: ['EGG', 'NUTS', 'VEGETARIAN'],
          },
          { name: 'Frutta', translation: 'Fruit', price: 4, description: '', marks: [] },
        ],
      },
    ]);
  });
});

test.describe('MH-11 Which meal times', () => {
  test('lists the slots of a day earliest first', async ({ request }) => {
    const date = uniqueDate();
    const dinner = track(createSlotOn(date, '19:00', '21:00'));
    const lunch = track(createSlotOn(date, '12:00', '14:00'));
    const late = track(createSlotOn(date, '12:00', '15:00'));
    expect((await mealsOf(request, { date })).map((m) => m.slotId)).toEqual([lunch, late, dinner]);
  });

  test('lists only the day asked', async ({ request }) => {
    const date = uniqueDate();
    const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const asked = track(createSlotOn(date, '12:00', '14:00'));
    track(createSlotOn(next, '12:00', '14:00'));
    expect((await mealsOf(request, { date })).map((m) => m.slotId)).toEqual([asked]);
  });

  test('gives an empty list for a day without slots', async ({ request }) => {
    expect(await mealsOf(request, { date: uniqueDate() })).toEqual([]);
  });

  test('without a day, lists every meal not over yet, earliest first', async ({ request }) => {
    const future = track(createSlotOn(uniqueDate(), '12:00', '14:00'));
    const started = track(createStartedSlot([4]));
    const past = track(createPastSlot([4]));

    const meals = await mealsOf(request, {});
    const ids = meals.map((m) => m.slotId);

    expect(ids).toContain(future);
    expect(ids).toContain(started);
    expect(ids).not.toContain(past);
    const moments = meals.map((m) => `${m.date}T${m.startTime}`);
    expect(moments).toEqual([...moments].sort());
  });

  test('still lists a meal that has started and is not over', async ({ request }) => {
    const started = track(createStartedSlot([4]));
    const { date } = slotStart(started);
    expect((await mealsOf(request, { date })).map((m) => m.slotId)).toContain(started);
  });

  test('does not list a meal that is over, even on the day asked', async ({ request }) => {
    const past = track(createPastSlot([4]));
    setMenu(past, 'Old menu');
    const { date } = slotStart(past);
    expect((await mealsOf(request, { date })).map((m) => m.slotId)).not.toContain(past);
  });
});

test.describe('MH-11 Dishes that suit the party', () => {
  let date: string;
  test.beforeEach(() => {
    date = uniqueDate();
    setMenu(track(createSlotOn(date, '12:00', '14:00')), EDITOR_MENU);
  });

  test('leaves out the dishes with an excluded allergen, and keeps the whole text', async ({
    request,
  }) => {
    const [meal] = await mealsOf(request, { date, exclude: 'GLUTEN' });
    expect(dishNames(meal)).toEqual(['Zuppa di legumi', 'Torta di noci', 'Frutta']);
    expect(meal?.menu?.text).toBe(EDITOR_MENU);
  });

  test('leaves out the dishes with any of several allergens', async ({ request }) => {
    const [meal] = await mealsOf(request, { date, exclude: 'DAIRY,NUTS' });
    expect(dishNames(meal)).toEqual(['Zuppa di legumi', 'Frutta']);
  });

  test('keeps the vegan dishes for a vegan party', async ({ request }) => {
    const [meal] = await mealsOf(request, { date, diet: 'VEGAN' });
    expect(meal?.menu?.courses).toEqual([
      { name: 'Primi', dishes: [expect.objectContaining({ name: 'Zuppa di legumi' })] },
    ]);
  });

  test('keeps the vegetarian and the vegan dishes for a vegetarian party', async ({ request }) => {
    const [meal] = await mealsOf(request, { date, diet: 'VEGETARIAN' });
    expect(dishNames(meal)).toEqual(['Zuppa di legumi', 'Torta di noci']);
  });

  test('combines the allergens and the diet', async ({ request }) => {
    const [meal] = await mealsOf(request, { date, exclude: 'EGG', diet: 'VEGETARIAN' });
    expect(dishNames(meal)).toEqual(['Zuppa di legumi']);
  });

  test('keeps the meal, with no courses, when no dish suits', async ({ request }) => {
    const other = uniqueDate();
    const onlyPasta = EDITOR_MENU.split('\n').slice(0, 7).join('\n').trimEnd();
    const slotId = track(createSlotOn(other, '19:00', '21:00'));
    setMenu(slotId, onlyPasta);
    const [meal] = await mealsOf(request, { date: other, diet: 'VEGAN' });
    expect(meal?.slotId).toBe(slotId);
    expect(meal?.menu?.text).toBe(onlyPasta);
    expect(meal?.menu?.courses).toEqual([]);
  });

  test('gives a free text whole, with courses null, when a filter is asked', async ({
    request,
  }) => {
    const other = uniqueDate();
    setMenu(track(createSlotOn(other, '12:00', '14:00')), '- Polenta\n- Spezzatino');
    const [meal] = await mealsOf(request, { date: other, exclude: 'GLUTEN', diet: 'VEGAN' });
    expect(meal?.menu).toEqual({
      text: '- Polenta\n- Spezzatino',
      updatedAt: expect.any(String),
      courses: null,
    });
  });

  test('keeps a meal without a menu when a filter is asked', async ({ request }) => {
    const other = uniqueDate();
    const slotId = track(createSlotOn(other, '12:00', '14:00'));
    expect(await mealsOf(request, { date: other, diet: 'VEGAN' })).toEqual([
      { slotId, date: other, startTime: '12:00', endTime: '14:00', menu: null },
    ]);
  });
});

test.describe('MH-11 Invalid queries', () => {
  test('answers 400 with the list of allergens for an unknown allergen', async ({ request }) => {
    const response = await getMeals(request, { exclude: 'GLUTEN,FISH' });
    expect(response.status()).toBe(400);
    expect(JSON.stringify(await response.json())).toContain(EXCLUDE_ERROR);
  });

  for (const [name, query] of [
    ['a malformed date', { date: '15/06/2035' }],
    ['a date that does not exist', { date: '2035-02-30' }],
    ['an empty list of allergens', { exclude: '' }],
    ['a lower-case allergen', { exclude: 'gluten' }],
    ['an unknown diet', { diet: 'OMNIVORE' }],
    ['a diet in lower case', { diet: 'vegan' }],
  ] as const) {
    test(`answers 400 for ${name}`, async ({ request }) => {
      expect((await getMeals(request, query)).status()).toBe(400);
    });
  }

  test('answers 400 when exclude is written twice', async ({ request }) => {
    const response = await request.get('/api/meals?exclude=GLUTEN&exclude=DAIRY');
    expect(response.status()).toBe(400);
  });

  test('ignores the parameters it does not know', async ({ request }) => {
    const date = uniqueDate();
    const slotId = track(createSlotOn(date, '12:00', '14:00'));
    const meals = await mealsOf(request, { date, partySize: '4' });
    expect(meals.map((m) => m.slotId)).toEqual([slotId]);
  });

  test('answers 400 for allergens separated by a comma and a space', async ({ request }) => {
    const response = await getMeals(request, { exclude: 'GLUTEN, DAIRY' });
    expect(response.status()).toBe(400);
    expect(JSON.stringify(await response.json())).toContain(EXCLUDE_ERROR);
  });
});

test.describe('MH-11 How the allergens are read', () => {
  test('counts an allergen written twice once, in any order', async ({ request }) => {
    const date = uniqueDate();
    setMenu(track(createSlotOn(date, '12:00', '14:00')), EDITOR_MENU);

    const once = await mealsOf(request, { date, exclude: 'DAIRY,NUTS' });
    expect(await mealsOf(request, { date, exclude: 'NUTS,DAIRY' })).toEqual(once);
    expect(await mealsOf(request, { date, exclude: 'NUTS,DAIRY,NUTS' })).toEqual(once);
    expect(dishNames(once[0])).toEqual(['Zuppa di legumi', 'Frutta']);
  });

  test('a dish without marks suits every allergen but no diet', async ({ request }) => {
    const date = uniqueDate();
    setMenu(track(createSlotOn(date, '12:00', '14:00')), EDITOR_MENU);

    const [allAllergens] = await mealsOf(request, { date, exclude: 'GLUTEN,DAIRY,EGG,NUTS,SOY' });
    expect(dishNames(allAllergens)).toEqual(['Zuppa di legumi', 'Frutta']);
    const [vegetarian] = await mealsOf(request, { date, diet: 'VEGETARIAN' });
    expect(dishNames(vegetarian)).not.toContain('Frutta');
  });
});
