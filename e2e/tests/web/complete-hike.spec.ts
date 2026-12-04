import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';
import { insertHike } from '../../fixtures/db.js';
import { over, started } from '../../fixtures/hikes.js';

// MH-22 — Confirm safe arrival, in the browser: on My hikes the hiker confirms the safe arrival of
// a hike (or cancels one not started yet) after a confirmation; the hike moves to Past with its
// state, and the staff see it there too.

// The page reads "now" in the time of the browser: the hut's.
test.use({ timezoneId: 'Europe/Rome' });

async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

const destination = (name: string): string => `${name} ${randomUUID().slice(0, 8)}`;

const hikeOf = (
  email: string,
  name: string,
  times: { departureAt: string; returnAt: string },
): number => insertHike(email, { destination: name, route: 'From Forca di Presta', ...times });

// The hut-local date (YYYY-MM-DD) `days` days from now.
const hutDate = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(
    new Date(Date.now() + days * 86_400_000),
  );

// A future hike registered through the API, a few days ahead.
async function registerFuture(client: APIRequestContext, name: string): Promise<number> {
  const day = hutDate(5 + randomInt(20));
  const res = await client.post('/api/hikes', {
    data: {
      destination: name,
      route: 'From Montemonaco',
      departureDate: day,
      departureTime: '08:00',
      returnDate: day,
      returnTime: '17:00',
    },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

const card = (page: Page, name: string): Locator => page.getByRole('article', { name });
const tab = (page: Page, name: string): Locator =>
  page.getByRole('tab', { name: new RegExp(`^${name}`) });

async function myHike(
  client: APIRequestContext,
  id: number,
): Promise<{ completedAt: string | null; cancelled: boolean } | undefined> {
  const res = await client.get('/api/hikes/mine');
  return (
    (await res.json()) as { id: number; completedAt: string | null; cancelled: boolean }[]
  ).find((h) => h.id === id);
}

test.describe('MH-22 UI: Confirm safe arrival on My hikes', () => {
  test('the hiker confirms the safe arrival of a hike under way, after a confirmation', async ({
    page,
    registeredUser,
    loggedInRequest,
  }) => {
    const name = destination('Monte Vettore');
    const id = hikeOf(registeredUser.email, name, started());

    await signIn(page, registeredUser);
    await page.goto('/hikes');
    const hike = card(page, name);
    const question = page.getByRole('alertdialog', { name: 'Confirm your safe arrival?' });

    // The safe answer keeps the hike open.
    await hike.getByRole('button', { name: 'Confirm safe arrival' }).click();
    await expect(question).toContainText(`Your hike to ${name} will be marked as completed`);
    await expect(question.getByRole('button', { name: 'Keep hike open' })).toBeFocused();
    await question.getByRole('button', { name: 'Keep hike open' }).click();
    await expect(question).toHaveCount(0);
    expect((await myHike(loggedInRequest, id))?.completedAt).toBeNull();

    await hike.getByRole('button', { name: 'Confirm safe arrival' }).click();
    await question.getByRole('button', { name: 'Confirm safe arrival' }).click();

    await expect(page.getByText(`Safe arrival confirmed: ${name}.`)).toBeVisible();
    // The hike is closed: no longer upcoming, in Past as Completed with the time.
    await expect(card(page, name)).toHaveCount(0);
    await tab(page, 'Past').click();
    await expect(card(page, name)).toContainText('Completed');
    await expect(card(page, name)).toContainText(/Completed\s*\S+ \d+ \S+ \d{4}, \d{2}:\d{2}/);
    await expect(
      card(page, name).getByRole('button', { name: 'Confirm safe arrival' }),
    ).toHaveCount(0);
    expect(await myHike(loggedInRequest, id)).toMatchObject({
      completedAt: expect.any(String),
      cancelled: false,
    });
  });

  test('a hike not started yet is cancelled, after a confirmation', async ({
    page,
    registeredUser,
    loggedInRequest,
  }) => {
    const name = destination('Monte Sibilla');
    const id = await registerFuture(loggedInRequest, name);

    await signIn(page, registeredUser);
    await page.goto('/hikes');
    const hike = card(page, name);
    await expect(hike).toContainText('Planned');
    const question = page.getByRole('alertdialog', { name: 'Cancel this hike?' });

    await hike.getByRole('button', { name: 'Cancel hike' }).click();
    await expect(question).toContainText(`Your hike to ${name}, leaving`);
    await expect(question).toContainText('This cannot be undone.');
    await question.getByRole('button', { name: 'Keep hike' }).click();
    await expect(question).toHaveCount(0);
    await expect(hike).toContainText('Planned');

    await hike.getByRole('button', { name: 'Cancel hike' }).click();
    await question.getByRole('button', { name: 'Cancel hike' }).click();

    await expect(page.getByText(`Hike cancelled: ${name}.`)).toBeVisible();
    await tab(page, 'Past').click();
    await expect(card(page, name)).toContainText('Cancelled');
    expect(await myHike(loggedInRequest, id)).toMatchObject({ cancelled: true });
  });

  test('a late hiker confirms the safe arrival of a hike past its return', async ({
    page,
    registeredUser,
  }) => {
    const name = destination('Lago di Pilato');
    hikeOf(registeredUser.email, name, over());

    await signIn(page, registeredUser);
    await page.goto('/hikes');
    await tab(page, 'Past').click();
    const hike = card(page, name);
    await expect(hike).toContainText('Past');

    await hike.getByRole('button', { name: 'Confirm safe arrival' }).click();
    await page
      .getByRole('alertdialog', { name: 'Confirm your safe arrival?' })
      .getByRole('button', { name: 'Confirm safe arrival' })
      .click();

    await expect(page.getByText(`Safe arrival confirmed: ${name}.`)).toBeVisible();
    await expect(hike).toContainText('Completed');
  });

  test('a hike closed meanwhile ends up completed once, with its first time', async ({
    page,
    registeredUser,
    loggedInRequest,
  }) => {
    const name = destination('Cima del Redentore');
    const id = hikeOf(registeredUser.email, name, started());

    await signIn(page, registeredUser);
    await page.goto('/hikes');
    await expect(
      card(page, name).getByRole('button', { name: 'Confirm safe arrival' }),
    ).toBeVisible();

    // Closed from another device while the page is open.
    const first = await loggedInRequest.post(`/api/hikes/${id}/complete`);
    expect(first.status()).toBe(200);
    const { completedAt } = (await first.json()) as { completedAt: string };

    await card(page, name).getByRole('button', { name: 'Confirm safe arrival' }).click();
    await page
      .getByRole('alertdialog', { name: 'Confirm your safe arrival?' })
      .getByRole('button', { name: 'Confirm safe arrival' })
      .click();

    // The card leaves the list: the reason is in a toast, which stays.
    await expect(page.getByText('This hike is already marked as completed')).toBeVisible();
    await expect(page.getByText(`Safe arrival confirmed: ${name}.`)).toHaveCount(0);
    await tab(page, 'Past').click();
    await expect(card(page, name)).toContainText('Completed');
    expect((await myHike(loggedInRequest, id))?.completedAt).toBe(completedAt);
  });
});

test.describe('MH-22 UI: The staff see the closed hikes', () => {
  test('closed hikes are in Past with their state, and the staff cannot close them', async ({
    page,
    registeredUser,
    loggedInRequest,
    employeeUser,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const done = `Monte Vettoretto ${tag}`;
    const cancelled = `Monte Bove ${tag}`;
    const open = `Pizzo del Diavolo ${tag}`;
    const doneId = hikeOf(registeredUser.email, done, started());
    const cancelledId = await registerFuture(loggedInRequest, cancelled);
    hikeOf(registeredUser.email, open, started());
    for (const id of [doneId, cancelledId]) {
      expect((await loggedInRequest.post(`/api/hikes/${id}/complete`)).status()).toBe(200);
    }

    await signIn(page, employeeUser);
    await page.goto('/staff/hikes');
    await page.getByLabel('Search').fill(tag);

    // Still out: the open hike only.
    await expect(card(page, open)).toBeVisible();
    await expect(card(page, done)).toHaveCount(0);
    await tab(page, 'Past').click();
    await expect(card(page, done)).toContainText('Completed');
    await expect(card(page, cancelled)).toContainText('Cancelled');
    await expect(
      page.getByRole('button', { name: /Confirm safe arrival|Cancel hike/ }),
    ).toHaveCount(0);
  });
});
