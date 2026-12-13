import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';
import { deleteHike, insertHike } from '../../fixtures/db.js';
import { over, planned, started } from '../../fixtures/hikes.js';

// MH-21 — View active hikes, in the browser: the staff see who is out on /staff/hikes (Active),
// with the time left until the expected return, and check in a hike started without a check-in;
// the hiker can check in their own hike on My hikes.

// The page reads "now" in the time of the browser: the hut's.
test.use({ timezoneId: 'Europe/Rome' });

async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

// A destination of its own, so the search shows only the hikes of the test.
const destination = (name: string): string => `${name} ${randomUUID().slice(0, 8)}`;

const hikeOf = (
  email: string,
  name: string,
  times: { departureAt: string; returnAt: string },
): number => insertHike(email, { destination: name, route: 'From Forca di Presta', ...times });

// The staff page with the search set to the tag shared by the hikes of the test.
async function openStaffHikes(page: Page, search: string): Promise<void> {
  await page.goto('/staff/hikes');
  await page.getByLabel('Search').fill(search);
}

const card = (page: Page, name: string): Locator => page.getByRole('article', { name });
const tab = (page: Page, name: 'Active' | 'Planned' | 'Past'): Locator =>
  page.getByRole('tab', { name: new RegExp(`^${name}`) });

async function checkedInAt(client: APIRequestContext, id: number): Promise<string | null> {
  const res = await client.get('/api/staff/hikes');
  const hike = ((await res.json()) as { id: number; checkedInAt?: string | null }[]).find(
    (h) => h.id === id,
  );
  return hike?.checkedInAt ?? null;
}

test.describe('MH-21 UI: Active hikes for the staff', () => {
  test('the staff see a started hike without check-in and check it in', async ({
    page,
    employeeUser,
    registeredUser,
    employeeRequest,
  }) => {
    const name = destination('Monte Vettore');
    const id = hikeOf(registeredUser.email, name, started(180));

    await signIn(page, employeeUser);
    await openStaffHikes(page, name);

    // Active is the tab the page opens on.
    await expect(tab(page, 'Active')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Active')).toContainText('1');
    const hike = card(page, name);
    await expect(hike).toContainText('No check-in');
    await expect(hike).toContainText(/Due back in (2h( \d+m)?|3h)/);
    await expect(hike.getByRole('group', { name: 'Hiker' })).toContainText(registeredUser.fullName);

    await hike.getByRole('button', { name: 'Check in' }).click();

    await expect(page.getByText(`Check-in recorded: ${name}.`)).toBeVisible();
    await expect(hike).toContainText('Under way');
    await expect(hike).toContainText(/Checked in\s*\d{2}:\d{2}/);
    await expect(hike.getByRole('button', { name: 'Check in' })).toHaveCount(0);
    expect(await checkedInAt(employeeRequest, id)).toEqual(expect.any(String));
  });

  test('lists first the hikes without check-in, then the soonest return', async ({
    page,
    employeeUser,
    registeredUser,
    employeeRequest,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const soon = `Monte Sibilla ${tag}`;
    const late = `Pizzo del Diavolo ${tag}`;
    const missing = `Lago di Pilato ${tag}`;
    // Written in the database, so they may overlap in time (the API would refuse it).
    const soonId = hikeOf(registeredUser.email, soon, started(60));
    const lateId = hikeOf(registeredUser.email, late, started(300));
    hikeOf(registeredUser.email, missing, started(600));
    for (const id of [soonId, lateId]) {
      expect((await employeeRequest.post(`/api/hikes/${id}/check-in`)).status()).toBe(200);
    }

    await signIn(page, employeeUser);
    await openStaffHikes(page, tag);

    const titles = page.getByRole('tabpanel').getByRole('heading', { level: 3 });
    await expect(titles).toHaveText([missing, soon, late]);
  });

  // MH-24: a hike past its expected return stays active, as overdue, until the hiker closes it;
  // only a closed hike is past. Neither can be checked in any more.
  test('a planned hike, a hike past its return and a closed one cannot be checked in', async ({
    page,
    employeeUser,
    registeredUser,
    loggedInRequest,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const tomorrow = `Monte Bove ${tag}`;
    const yesterday = `Monte Priora ${tag}`;
    const closed = `Monte Sibilla ${tag}`;
    hikeOf(registeredUser.email, tomorrow, planned());
    hikeOf(registeredUser.email, yesterday, over());
    const closedId = hikeOf(registeredUser.email, closed, over());
    expect((await loggedInRequest.post(`/api/hikes/${closedId}/complete`)).status()).toBe(200);

    await signIn(page, employeeUser);
    await openStaffHikes(page, tag);

    await expect(tab(page, 'Active')).toContainText('1');
    await expect(card(page, yesterday)).toContainText('Overdue');
    await expect(page.getByRole('button', { name: 'Check in' })).toHaveCount(0);
    await tab(page, 'Planned').click();
    await expect(card(page, tomorrow)).toContainText('Planned');
    await expect(card(page, tomorrow)).not.toContainText('Due back');
    await expect(page.getByRole('button', { name: 'Check in' })).toHaveCount(0);
    await tab(page, 'Past').click();
    await expect(card(page, closed)).toContainText('Completed');
    await expect(page.getByRole('button', { name: 'Check in' })).toHaveCount(0);
  });

  test('a hike that is gone gives an error toast, and the page stays', async ({
    page,
    employeeUser,
    registeredUser,
  }) => {
    const name = destination('Cima del Redentore');
    const id = hikeOf(registeredUser.email, name, started());

    await signIn(page, employeeUser);
    await openStaffHikes(page, name);
    await expect(card(page, name)).toContainText('No check-in');

    deleteHike(id);
    await card(page, name).getByRole('button', { name: 'Check in' }).click();

    await expect(page.getByRole('alert').filter({ hasText: 'Hike not found' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Hikes', level: 1 })).toBeVisible();
  });
});

test.describe('MH-21 UI: The hiker checks in', () => {
  test('the hiker checks in their own hike on My hikes', async ({
    page,
    registeredUser,
    loggedInRequest,
  }) => {
    const name = destination('Monte Vettoretto');
    const id = hikeOf(registeredUser.email, name, started());

    await signIn(page, registeredUser);
    await page.goto('/hikes');
    const hike = card(page, name);
    await expect(hike).toContainText('No check-in');
    await expect(hike).toContainText('Due back in');

    await hike.getByRole('button', { name: 'Check in' }).click();

    await expect(page.getByText(`Check-in recorded: ${name}.`)).toBeVisible();
    await expect(hike).toContainText('Under way');
    await expect(hike).toContainText('Checked in');
    const mine = (await (await loggedInRequest.get('/api/hikes/mine')).json()) as {
      id: number;
      checkedInAt?: string | null;
    }[];
    expect(mine.find((h) => h.id === id)?.checkedInAt).toEqual(expect.any(String));
  });
});
