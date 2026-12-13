import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Meal } from '../lib/meals.ts';
import { authPath, bookingPath } from '../lib/bookingRedirect.ts';
import { json, renderAt, user } from '../test/app.tsx';
import { chooseDate, shownDate } from '../test/dates.ts';

const TEXT = {
  title: 'Good food. Great company.',
  date: 'Date of your visit',
  loading: 'Loading the meal times…',
  loadFailed: 'Could not load the meal times. Please try again.',
  noMeals: 'No meals on this day. Choose another date.',
  noMenu: 'The menu of this meal is not out yet.',
  noDish: 'No dish on this menu suits these choices. Ask the team: the kitchen may adapt a dish.',
  notFiltered: 'This menu cannot be filtered: ask the team about the ingredients.',
  sessionExpired: 'The session has expired',
  lunchMenu: 'On the lunch menu',
  dinnerMenu: 'On the dinner menu',
  menuReady: 'Menu ready',
  noMenuYet: 'No menu yet',
  selected: 'Selected · menu below',
  allDishes: '3 dishes · Choose a dietary preference to narrow your options.',
  bookTable: 'Book a table',
} as const;

const TODAY = '2026-11-28';

const lunchText = '## Primi\n\n### Polenta · € 18\n*Polenta*\nMarks: Dairy, Vegetarian';

const lunch: Meal = {
  slotId: 2,
  date: TODAY,
  startTime: '12:00',
  endTime: '14:30',
  menu: {
    text: lunchText,
    updatedAt: '2026-11-20T09:00:00.000Z',
    courses: [
      {
        name: 'Antipasti',
        dishes: [
          {
            name: 'Zuppa di verdure',
            translation: 'Seasonal vegetable soup',
            price: 9,
            description: 'Root vegetables and **fresh herbs**.',
            marks: ['VEGAN'],
          },
        ],
      },
      {
        name: 'Secondi',
        dishes: [
          {
            name: 'Polenta ai funghi',
            translation: 'Mushroom polenta',
            price: 18,
            description: '',
            marks: ['DAIRY', 'VEGETARIAN'],
          },
          {
            name: 'Spezzatino',
            translation: 'Beef stew',
            price: 22.5,
            description: '',
            marks: ['GLUTEN'],
          },
        ],
      },
    ],
  },
};

const breakfast: Meal = {
  slotId: 1,
  date: TODAY,
  startTime: '07:30',
  endTime: '09:30',
  menu: null,
};
const dinner: Meal = { slotId: 3, date: TODAY, startTime: '18:00', endTime: '20:30', menu: null };

type Handler = (url: string) => Response | Promise<Response>;

function stubMeals({
  session = null as unknown,
  meals = (() => json([breakfast, lunch, dinner])) as Handler,
} = {}) {
  const fetchMock = vi.fn((url: string) => {
    if (url === '/api/auth/me') return Promise.resolve(session ? json(session) : json({}, 401));
    if (url === '/api/auth/refresh') return Promise.resolve(json({}, 401));
    if (url.startsWith('/api/meals?')) return Promise.resolve(meals(url));
    return Promise.reject(new Error(`Unexpected request ${url}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const mealCalls = (fetchMock: ReturnType<typeof stubMeals>) =>
  fetchMock.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/meals?'));

const aside = () => within(screen.getByRole('complementary', { name: 'Suit your party' }));

// The names of the mark icons of a dish, as screen readers read them.
const marksOf = (dish: HTMLElement) =>
  [...dish.querySelectorAll('.menu-mark')].map((mark) => mark.getAttribute('title'));

const mealButton = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('MealsPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 28, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the meals of today to an anonymous visitor, the first menu out chosen', async () => {
    const fetchMock = stubMeals();
    renderAt('/meals');

    const title = screen.getByRole('heading', { level: 1, name: TEXT.title });
    expect(title).toBeVisible();
    // The same photo header as Book a table and Register a hike.
    expect(title.closest('.hero')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(TEXT.loading);
    expect(screen.getByLabelText(TEXT.date)).toHaveTextContent(shownDate(TODAY));

    expect(await screen.findByRole('heading', { name: TEXT.lunchMenu })).toBeVisible();
    // The title of the menu card names the meal and when it is served.
    const menuTitle = screen.getByRole('heading', { level: 2, name: TEXT.lunchMenu });
    expect(menuTitle.closest('.menu-card')).toHaveTextContent('Served 12:00–14:30');
    expect(mealCalls(fetchMock)).toEqual([`/api/meals?date=${TODAY}`]);

    const times = within(screen.getByRole('list', { name: 'Meals of the day' }));
    expect(times.getAllByRole('button')).toHaveLength(3);
    expect(mealButton('Breakfast')).toHaveTextContent('07:30–09:30');
    expect(mealButton('Breakfast')).toHaveTextContent(TEXT.noMenuYet);
    expect(mealButton('Breakfast')).toHaveAttribute('aria-pressed', 'false');
    expect(mealButton('Lunch')).toHaveAttribute('aria-pressed', 'true');
    expect(mealButton('Lunch')).toHaveTextContent(TEXT.selected);
    expect(mealButton('Lunch')).toHaveTextContent(TEXT.menuReady);
    expect(mealButton('Dinner')).toHaveTextContent('18:00–20:30');
  });

  it('shows the menu as the menu card of Book a table, with marks and legend', async () => {
    stubMeals();
    renderAt('/meals');

    // The Italian course names of the menu editor are shown in English.
    expect(await screen.findByRole('heading', { level: 3, name: 'Starters' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 3, name: 'Main courses' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Antipasti' })).not.toBeInTheDocument();
    const soup = screen.getByText('Zuppa di verdure').closest('li')!;
    expect(soup).toHaveTextContent('€ 9');
    expect(soup).toHaveTextContent('Seasonal vegetable soup');
    expect(within(soup).getByText('fresh herbs').tagName).toBe('STRONG');
    expect(marksOf(soup)).toEqual(['Vegan']);
    const polenta = screen.getByText('Polenta ai funghi').closest('li')!;
    // Diet and allergens are icons in the order of the legend, named on hover.
    expect(marksOf(polenta)).toEqual(['Dairy', 'Vegetarian']);
    expect(within(polenta).getByTitle('Dairy')).toBeVisible();
    const stew = screen.getByText('Spezzatino').closest('li')!;
    expect(stew).toHaveTextContent('€ 22.50');
    expect(marksOf(stew)).toEqual(['Gluten']);
    // The legend under the menu names every icon, also on a phone.
    const legend = screen.getByRole('list', { name: 'Legend' });
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Gluten', 'Dairy', 'Egg', 'Nuts', 'Soy', 'Vegetarian', 'Vegan']);
    expect(screen.getByText(TEXT.allDishes)).toBeVisible();
  });

  it('switches to another meal of the day', async () => {
    stubMeals();
    renderAt('/meals');

    fireEvent.click(await screen.findByRole('button', { name: /^Dinner/ }));
    expect(screen.getByRole('heading', { name: TEXT.dinnerMenu })).toBeVisible();
    expect(mealButton('Dinner')).toHaveAttribute('aria-pressed', 'true');
    expect(mealButton('Lunch')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(TEXT.noMenu)).toBeVisible();
  });

  it('asks the API for the dishes that suit the diet and the allergens chosen', async () => {
    const fetchMock = stubMeals();
    renderAt('/meals');
    await screen.findByRole('heading', { name: TEXT.lunchMenu });

    const filter = aside();
    expect(filter.getByRole('radio', { name: 'Any' })).toBeChecked();
    fireEvent.click(filter.getByRole('radio', { name: 'Vegetarian' }));
    await waitFor(() =>
      expect(mealCalls(fetchMock)).toContain(`/api/meals?date=${TODAY}&diet=VEGETARIAN`),
    );
    // Clicked out of legend order, sent in legend order.
    fireEvent.click(filter.getByRole('checkbox', { name: 'Nuts' }));
    fireEvent.click(filter.getByRole('checkbox', { name: 'Gluten' }));
    await waitFor(() =>
      expect(mealCalls(fetchMock)).toContain(
        `/api/meals?date=${TODAY}&exclude=GLUTEN%2CNUTS&diet=VEGETARIAN`,
      ),
    );
    expect(filter.getByRole('checkbox', { name: 'Gluten' })).toBeChecked();
    fireEvent.click(filter.getByRole('checkbox', { name: 'Gluten' }));
    expect(filter.getByRole('checkbox', { name: 'Gluten' })).not.toBeChecked();
    fireEvent.click(filter.getByRole('radio', { name: 'Any' }));
    await waitFor(() =>
      expect(mealCalls(fetchMock)).toContain(`/api/meals?date=${TODAY}&exclude=NUTS`),
    );
    expect(await screen.findByText(/suit your choices\.$/)).toHaveTextContent(
      '3 dishes suit your choices.',
    );
  });

  it('uses strikethrough exclusion icons and allergy styling on Leave out chips', async () => {
    stubMeals();
    renderAt('/meals');
    await screen.findByRole('heading', { name: TEXT.lunchMenu });

    const leaveOut = aside().getByRole('group', { name: 'Leave out' });
    const chips = [...leaveOut.querySelectorAll('label.meals-chip')];
    expect(chips).toHaveLength(5);
    chips.forEach((chip) => {
      expect(chip).toHaveClass('meals-chip--without');
      // Strikethrough dietary icons all include the diagonal slash path "M2 2l20 20" or "m2 2l20 20".
      expect(chip.querySelector('svg path[d*="20 20"]')).not.toBeNull();
    });
  });

  it('keeps the meal listed when no dish suits the filter', async () => {
    stubMeals({
      meals: (url) =>
        url.includes('diet=VEGAN')
          ? json([{ ...lunch, menu: { ...lunch.menu!, courses: [] } }])
          : json([lunch]),
    });
    renderAt('/meals');
    await screen.findByRole('heading', { name: TEXT.lunchMenu });

    fireEvent.click(screen.getByRole('radio', { name: 'Vegan' }));
    expect(await screen.findByText(TEXT.noDish)).toBeVisible();
    expect(mealButton('Lunch')).toBeVisible();
    expect(screen.getByText('No dish suits your choices.')).toBeVisible();
  });

  it('shows a free-text menu whole and says it cannot be filtered', async () => {
    const free: Meal = {
      ...lunch,
      menu: {
        text: 'Soup of the day\n\n- **Bread**',
        updatedAt: lunch.menu!.updatedAt,
        courses: null,
      },
    };
    stubMeals({ meals: () => json([free]) });
    renderAt('/meals');

    expect(await screen.findByText('Soup of the day')).toBeVisible();
    expect(screen.getByText('Bread').tagName).toBe('STRONG');
    expect(screen.queryByText(TEXT.notFiltered)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Egg' }));
    expect(await screen.findByText(TEXT.notFiltered)).toBeVisible();
  });

  it('loads the meals of another day, from today onwards', async () => {
    const fetchMock = stubMeals({
      meals: (url) => (url.includes('2026-11-30') ? json([]) : json([breakfast, lunch, dinner])),
    });
    renderAt('/meals');
    await screen.findByRole('heading', { name: TEXT.lunchMenu });
    fireEvent.click(mealButton('Dinner'));

    fireEvent.click(screen.getByLabelText(TEXT.date));
    expect(screen.getByRole('button', { name: 'Fri 27 Nov' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Sat 28 Nov' }), { key: 'Escape' });

    chooseDate(TEXT.date, '2026-11-30');
    expect(await screen.findByText(TEXT.noMeals)).toBeVisible();
    expect(mealCalls(fetchMock)).toContain('/api/meals?date=2026-11-30');
    expect(screen.queryByRole('heading', { name: TEXT.dinnerMenu })).not.toBeInTheDocument();

    // Back to a day with meals: the choice was reset to the first menu out.
    chooseDate(TEXT.date, TODAY);
    expect(await screen.findByRole('heading', { name: TEXT.lunchMenu })).toBeVisible();
  });

  it('opens on the day and the meal of its address', async () => {
    const fetchMock = stubMeals();
    renderAt('/meals?date=2026-11-30&time=18:00');

    // Dinner has no menu, so without the address the lunch would be chosen.
    expect(await screen.findByRole('heading', { name: TEXT.dinnerMenu })).toBeVisible();
    expect(mealButton('Dinner')).toHaveAttribute('aria-pressed', 'true');
    expect(mealCalls(fetchMock)).toEqual(['/api/meals?date=2026-11-30']);
    expect(screen.getByLabelText(TEXT.date)).toHaveTextContent(shownDate('2026-11-30'));

    // Another day forgets the meal of the address.
    chooseDate(TEXT.date, '2026-12-01');
    expect(await screen.findByRole('heading', { name: TEXT.lunchMenu })).toBeVisible();
  });

  it.each([
    ['a past day', '/meals?date=2026-11-27&time=18:00'],
    ['an impossible day', '/meals?date=2026-02-30&time=18:00'],
    ['no day', '/meals?time=18:00'],
  ])('opens on today with the first menu out for %s', async (_case, path) => {
    const fetchMock = stubMeals();
    renderAt(path);

    expect(await screen.findByRole('heading', { name: TEXT.lunchMenu })).toBeVisible();
    expect(mealCalls(fetchMock)).toEqual([`/api/meals?date=${TODAY}`]);
  });

  it('chooses the first menu out when the time of the address matches no meal', async () => {
    stubMeals();
    renderAt(`/meals?date=${TODAY}&time=16:00`);

    expect(await screen.findByRole('heading', { name: TEXT.lunchMenu })).toBeVisible();
  });

  it('shows an error when the meals cannot be loaded', async () => {
    stubMeals({ meals: () => json({ message: 'Internal server error' }, 500) });
    renderAt('/meals');

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    expect(screen.queryByRole('list', { name: 'Meals of the day' })).not.toBeInTheDocument();
  });

  it.each([
    ['an anonymous visitor', null],
    ['a hiker', user],
  ])('links %s to the booking page', async (_who, session) => {
    stubMeals({ session });
    renderAt('/meals');

    await screen.findByRole('heading', { name: TEXT.lunchMenu });
    // The booking page opens on the day and the time of the meal shown, for a party of 2.
    expect(aside().getByRole('link', { name: TEXT.bookTable })).toHaveAttribute(
      'href',
      bookingPath({ date: TODAY, time: '12:00', partySize: 2 }),
    );
    fireEvent.click(mealButton('Dinner'));
    expect(aside().getByRole('link', { name: TEXT.bookTable })).toHaveAttribute(
      'href',
      bookingPath({ date: TODAY, time: '18:00', partySize: 2 }),
    );
  });

  it('brings an anonymous visitor back to the chosen meal on the booking page after sign in', async () => {
    stubMeals();
    const router = renderAt('/meals');
    await screen.findByRole('heading', { name: TEXT.lunchMenu });

    fireEvent.click(aside().getByRole('link', { name: TEXT.bookTable }));
    const booking = bookingPath({ date: TODAY, time: '12:00', partySize: 2 });
    await waitFor(() =>
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(booking),
    );
    const guest = await screen.findByRole('region', { name: 'Sign in to reserve your table' });
    const signIn = within(guest).getByRole('link', {
      name: /Sign in/,
    });
    expect(signIn).toHaveAttribute('href', authPath('/login', booking));
  });

  it.each(['EMPLOYEE', 'WARDEN'])('gives a %s the menu without the booking link', async (role) => {
    stubMeals({ session: { ...user, role } });
    renderAt('/meals');

    await screen.findByRole('heading', { name: TEXT.lunchMenu });
    await waitFor(() =>
      expect(
        within(screen.getByRole('navigation')).getByRole('link', { name: 'Time slots' }),
      ).toBeVisible(),
    );
    expect(aside().queryByRole('link', { name: TEXT.bookTable })).not.toBeInTheDocument();
  });
});
