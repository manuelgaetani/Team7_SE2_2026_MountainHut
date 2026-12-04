import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';
import { createSlotOn, deleteSlot, setMenu } from '../../fixtures/db.js';
import { SLOT } from '../../fixtures/slots.js';

// MH-11 — View meal details, in the browser: anyone opens "Meal times & menu", sees the meals of a
// day and their menus, keeps only the dishes that suit the party, and goes on to book a table.

// The page reads "today" in the time of the browser: the hut's.
test.use({ timezoneId: 'Europe/Rome' });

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

// A menu where every dish has gluten.
const PASTA_MENU = [
  '## Primi',
  '',
  '### Pizzoccheri · € 14',
  '*Buckwheat pasta*',
  'Marks: Gluten, Dairy',
].join('\n');

const FREE_TEXT = '**Polenta** with *cheese*\n- Spezzatino';

let slotIds: number[] = [];
test.afterEach(() => {
  slotIds.forEach(deleteSlot);
  slotIds = [];
});
const track = (id: number): number => {
  slotIds.push(id);
  return id;
};

// A day of its own in the years of MH-11 (9000-9998, as the API tests), reached through the address.
function farDay(): string {
  const day = new Date(Date.UTC(9000, 0, 1) + randomInt(0, 364_000) * 86_400_000);
  return day.toISOString().slice(0, 10);
}

// The hut-local date (YYYY-MM-DD) `days` days from now.
const hutDate = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(
    new Date(Date.now() + days * 86_400_000),
  );

const pad = (n: number): string => String(n).padStart(2, '0');

// An address that ends with this path and query, whatever the host.
const endsWith = (pathAndQuery: string): RegExp =>
  new RegExp(`${pathAndQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

// A lunch a few days from now, its start random to the minute: the booking and availability pages
// look a slot up by its date and start, and other tests add slots on near days too. Between 15:00
// and 17:00, where the demo slots (12:00-15:00, 18:00-21:00) are not: the availability check
// answers with the slot that covers the time asked.
function soonLunch(): { date: string; start: string; end: string } {
  const minute = pad(1 + randomInt(59));
  return { date: hutDate(3 + randomInt(20)), start: `15:${minute}`, end: `16:${minute}` };
}

async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

// Chooses a day in the calendar of a DateField: month by month, then the day.
async function pickDate(page: Page, label: string, iso: string): Promise<void> {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  const title = new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));

  await page.getByLabel(label, { exact: true }).click();
  const calendar = page.getByRole('group', { name: 'Calendar' });
  for (let i = 0; i < 24 && !(await calendar.getByText(title).isVisible()); i++) {
    await calendar.getByRole('button', { name: 'Next month' }).click();
  }
  await calendar.getByRole('button', { name: new RegExp(`^\\S+ ${day} `) }).click();
  await expect(calendar).toHaveCount(0);
}

const mealCards = (page: Page): Locator => page.getByRole('list', { name: 'Meals of the day' });
const mealCard = (page: Page, hours: string): Locator =>
  mealCards(page).getByRole('button', { name: new RegExp(hours) });
const menuCard = (page: Page): Locator => page.locator('.meals-menu__courses');
const filter = (page: Page): Locator =>
  page.getByRole('complementary', { name: 'Suit your party' });

test.describe('MH-11 UI: Meal times & menu', () => {
  test('a visitor and a hiker find the page in the bar, the staff do not', async ({
    page,
    registeredUser,
    employeeUser,
  }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Meal times & menu' }).click();
    await expect(page).toHaveURL(/\/meals$/);
    await expect(page.getByRole('heading', { name: 'Meal times' })).toBeVisible();

    await signIn(page, registeredUser);
    await expect(page.getByRole('link', { name: 'Meal times & menu' })).toBeVisible();

    // Another account in the same browser: the session cookies go first.
    await page.context().clearCookies();
    await signIn(page, employeeUser);
    await expect(page.getByRole('link', { name: 'Meal times & menu' })).toHaveCount(0);
  });

  test('shows the meals of the day and opens on the first menu out', async ({ page }) => {
    const date = farDay();
    track(createSlotOn(date, '07:30', '09:30'));
    setMenu(track(createSlotOn(date, '12:00', '14:30')), EDITOR_MENU);
    setMenu(track(createSlotOn(date, '19:00', '21:00')), FREE_TEXT);

    await page.goto(`/meals?date=${date}`);

    const cards = mealCards(page).getByRole('button');
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0)).toContainText('Breakfast');
    await expect(cards.nth(0)).toContainText('07:30–09:30');
    await expect(cards.nth(0)).toContainText('No menu yet');
    await expect(cards.nth(1)).toContainText('Lunch');
    await expect(cards.nth(1)).toContainText('Menu ready');
    await expect(cards.nth(2)).toContainText('Dinner');
    await expect(cards.nth(2)).toContainText('Menu ready');

    // The breakfast has no menu: the lunch is shown.
    await expect(mealCard(page, '12:00–14:30')).toHaveAttribute('aria-pressed', 'true');
    const menu = menuCard(page);
    await expect(menu.getByRole('heading', { name: 'On the lunch menu' })).toBeVisible();
    await expect(menu).toContainText('Served 12:00–14:30');
    // The Italian courses of the editor read in English.
    await expect(menu.getByRole('heading', { name: 'First courses' })).toBeVisible();
    await expect(menu.getByRole('heading', { name: 'Desserts' })).toBeVisible();
    await expect(menu).toContainText('Pizzoccheri');
    await expect(menu).toContainText('Buckwheat pasta');
    await expect(menu).toContainText('€ 6.50');
    await expect(menu.locator('strong', { hasText: 'butter' })).toBeVisible();
    await expect(menu.getByRole('list', { name: 'Legend' })).toBeVisible();
    await expect(filter(page)).toContainText('4 dishes');

    // The other meals of the day.
    await mealCard(page, '07:30–09:30').click();
    await expect(menu).toContainText('The menu of this meal is not out yet.');
    await mealCard(page, '19:00–21:00').click();
    await expect(menu.getByRole('heading', { name: 'On the dinner menu' })).toBeVisible();
    await expect(menu.locator('strong', { hasText: 'Polenta' })).toBeVisible();
    await expect(menu.getByRole('listitem').filter({ hasText: 'Spezzatino' })).toBeVisible();
  });

  test('says when a day has no meals', async ({ page }) => {
    await page.goto(`/meals?date=${farDay()}`);
    await expect(page.getByText('No meals on this day. Choose another date.')).toBeVisible();
  });

  test('keeps only the dishes that suit the party', async ({ page }) => {
    const date = farDay();
    setMenu(track(createSlotOn(date, '08:00', '10:00')), PASTA_MENU);
    setMenu(track(createSlotOn(date, '12:00', '14:00')), EDITOR_MENU);
    setMenu(track(createSlotOn(date, '19:00', '21:00')), FREE_TEXT);
    track(createSlotOn(date, '15:00', '16:00'));

    await page.goto(`/meals?date=${date}&time=12:00`);
    const menu = menuCard(page);
    const party = filter(page);
    await expect(menu).toContainText('Pizzoccheri');

    // A vegan party: only the vegan soup.
    await party.getByRole('radio', { name: 'Vegan' }).check();
    await expect(party).toContainText('1 dish suits your choices.');
    await expect(menu).toContainText('Zuppa di legumi');
    await expect(menu).not.toContainText('Pizzoccheri');
    await expect(menu).not.toContainText('Torta di noci');

    // Any diet, without gluten and nuts.
    await party.getByRole('radio', { name: 'Any' }).check();
    await party.getByRole('checkbox', { name: 'Gluten' }).check();
    await party.getByRole('checkbox', { name: 'Nuts' }).check();
    await expect(party).toContainText('2 dishes suit your choices.');
    await expect(menu).toContainText('Zuppa di legumi');
    await expect(menu).toContainText('Frutta');
    await expect(menu).not.toContainText('Torta di noci');

    // The breakfast has only pasta: nothing suits, the meal stays.
    await mealCard(page, '08:00–10:00').click();
    await expect(party).toContainText('No dish suits your choices.');
    await expect(menu).toContainText('No dish on this menu suits these choices.');

    // A free text has no marks: it is shown whole, with a notice.
    await mealCard(page, '19:00–21:00').click();
    await expect(menu).toContainText(
      'This menu cannot be filtered: ask the team about the ingredients.',
    );
    await expect(menu.locator('strong', { hasText: 'Polenta' })).toBeVisible();

    // A meal without a menu is still listed.
    await mealCard(page, '15:00–16:00').click();
    await expect(menu).toContainText('The menu of this meal is not out yet.');

    // Back without filters: every dish again.
    await party.getByRole('checkbox', { name: 'Gluten' }).uncheck();
    await party.getByRole('checkbox', { name: 'Nuts' }).uncheck();
    await mealCard(page, '12:00–14:00').click();
    await expect(party).toContainText('4 dishes');
  });

  test('opens on the day and the meal of the address', async ({ page }) => {
    const date = farDay();
    setMenu(track(createSlotOn(date, '08:00', '10:00')), PASTA_MENU);
    setMenu(track(createSlotOn(date, '19:00', '21:00')), EDITOR_MENU);

    await page.goto(`/meals?date=${date}&time=19:00`);
    await expect(mealCard(page, '19:00–21:00')).toHaveAttribute('aria-pressed', 'true');
    await expect(menuCard(page).getByRole('heading', { name: 'On the dinner menu' })).toBeVisible();

    // A time that matches no meal: the first menu out.
    await page.goto(`/meals?date=${date}&time=13:00`);
    await expect(mealCard(page, '08:00–10:00')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a day in the past opens on today', async ({ page }) => {
    await page.goto('/meals?date=2001-01-01');
    const [y, m, d] = hutDate(0).split('-').map(Number) as [number, number, number];
    const today = new Date(Date.UTC(y, m - 1, d));
    const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(
      today,
    );
    await expect(page.getByLabel('Date of your visit', { exact: true })).toContainText(
      new RegExp(`^${weekday} ${d} \\S+ ${y}`),
    );
  });
});

test.describe('MH-11 UI: From the menu to a table', () => {
  test('a visitor books from the menu and comes back to the slot after signing in', async ({
    page,
    registeredUser,
  }) => {
    const lunch = soonLunch();
    setMenu(track(createSlotOn(lunch.date, lunch.start, lunch.end)), EDITOR_MENU);

    await page.goto(`/meals?date=${lunch.date}&time=${lunch.start}`);
    await filter(page).getByRole('link', { name: 'Book a table' }).click();
    const booking = endsWith(
      `/book?date=${lunch.date}&time=${encodeURIComponent(lunch.start)}&partySize=2`,
    );
    await expect(page).toHaveURL(booking);

    // Not signed in: the link of the notice carries the booking page and its slot.
    await page
      .locator('.notice', { hasText: 'to book a table' })
      .getByRole('link', { name: 'Sign in', exact: true })
      .click();
    await page.getByLabel('Email').fill(registeredUser.email);
    await page.getByLabel('Password', { exact: true }).fill(registeredUser.password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(booking);
    await expect(page.getByRole('radio', { name: SLOT(lunch.start) })).toBeChecked();
  });

  test('the staff have no Book a table on the menu', async ({ page, employeeUser }) => {
    const date = farDay();
    setMenu(track(createSlotOn(date, '12:00', '14:00')), EDITOR_MENU);

    await signIn(page, employeeUser);
    await page.goto(`/meals?date=${date}`);
    await expect(menuCard(page)).toContainText('Pizzoccheri');
    await expect(page.getByRole('link', { name: 'Book a table' })).toHaveCount(0);
  });

  test('the availability check leads to the menu of the slot', async ({ page }) => {
    const lunch = soonLunch();
    setMenu(track(createSlotOn(lunch.date, lunch.start, lunch.end)), EDITOR_MENU);

    await page.goto('/availability');
    await pickDate(page, 'Date', lunch.date);
    await page.getByLabel('Time', { exact: true }).fill(lunch.start);
    await page.getByRole('button', { name: 'Check availability' }).click();
    await expect(page.getByText('Available', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'See the menu' }).click();
    await expect(page).toHaveURL(
      endsWith(`/meals?date=${lunch.date}&time=${encodeURIComponent(lunch.start)}`),
    );
    await expect(mealCard(page, `${lunch.start}–${lunch.end}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(menuCard(page)).toContainText('Pizzoccheri');
  });
});
