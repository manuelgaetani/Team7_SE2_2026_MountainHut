import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';
import {
  bookingStatus,
  createSlot,
  deleteSlot,
  setBookingStatus,
  slotStart,
} from '../../fixtures/db.js';

// MH-12 — Monitor occupancy, in the browser: on Time slots each slot shows its seats taken out of
// all its seats and the colour of each table; its floor plan shows the tables and the groups.

// Every slot of createSlot is 19:00-21:00, on a far day of its own.
const TIME = '19:00–21:00';

let slotIds: number[] = [];
let clients: APIRequestContext[] = [];

test.afterEach(async () => {
  slotIds.forEach(deleteSlot);
  slotIds = [];
  await Promise.all(clients.map((c) => c.dispose()));
  clients = [];
});

function slot(seats: number[]): number {
  const id = createSlot(seats);
  slotIds.push(id);
  return id;
}

async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

// A hiker of its own books the slot for a party.
async function bookAs(
  playwright: PlaywrightWorkerArgs['playwright'],
  baseURL: string | undefined,
  fullName: string,
  slotId: number,
  partySize: number,
): Promise<number> {
  const user = {
    email: `e2e-${randomUUID()}@example.test`,
    password: randomUUID(),
    fullName,
    phone: '+39 333 1234567',
  };
  const client = await playwright.request.newContext({ baseURL });
  clients.push(client);
  expect((await client.post('/api/auth/register', { data: user })).status()).toBe(201);
  expect(
    (
      await client.post('/api/auth/login', { data: { email: user.email, password: user.password } })
    ).status(),
  ).toBe(200);
  const res = await client.post('/api/bookings', { data: { slotId, partySize } });
  expect(res.status()).toBe(201);
  const id = ((await res.json()) as { id: number }).id;
  // Confirmed automatically once its e-mail is sent: wait, so the statuses are always the same.
  await expect.poll(() => bookingStatus(id)).toBe('CONFIRMED');
  return id;
}

async function slotCard(page: Page, slotId: number): Promise<Locator> {
  await page.goto(`/staff/slots?date=${slotStart(slotId).date}`);
  const card = page.locator('.schedule__slot', { hasText: TIME });
  await expect(card).toBeVisible();
  return card;
}

test.describe('MH-12 UI: Booked and remaining seats on Time slots', () => {
  test('each slot shows its seats taken and the fill of each table', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const id = slot([2, 4, 6]);
    await bookAs(playwright, baseURL, 'Mario Rossi', id, 4);
    await bookAs(playwright, baseURL, 'Anna Bianchi', id, 3);

    await signIn(page, employeeUser);
    const card = await slotCard(page, id);

    await expect(card).toContainText('3 tables · 7/12 seats taken');
    const tables = card.locator('.schedule__table');
    await expect(tables).toHaveText([
      'Table 1 · 2 seats, free',
      'Table 2 · 4 seats, full',
      'Table 3 · 6 seats, partly taken',
    ]);
    await expect(tables.nth(0)).toHaveClass(/schedule__table--free/);
    await expect(tables.nth(1)).toHaveClass(/schedule__table--full/);
    await expect(tables.nth(2)).toHaveClass(/schedule__table--partial/);

    // The legend says what each colour means.
    const legend = page.getByRole('list', { name: 'Table colours' });
    await expect(legend.getByRole('listitem')).toHaveText(['Free', 'Partly taken', 'Full']);
  });

  test('one seat taken reads in the singular', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const id = slot([4]);
    await bookAs(playwright, baseURL, 'Mario Rossi', id, 1);

    await signIn(page, employeeUser);
    await expect(await slotCard(page, id)).toContainText('1 table · 1/4 seat taken');
  });
});

test.describe('MH-12 UI: The floor plan of a slot', () => {
  test('shows the tables taken and the groups, and selects several groups', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const id = slot([2, 4, 6]);
    const rossiId = await bookAs(playwright, baseURL, 'Mario Rossi', id, 4);
    await bookAs(playwright, baseURL, 'Anna Bianchi', id, 3);
    // A booking still waiting for its confirmation is tagged in the list.
    setBookingStatus(rossiId, 'PENDING');

    await signIn(page, employeeUser);
    const card = await slotCard(page, id);
    await card.getByRole('link', { name: `Floor plan of ${TIME}` }).click();
    await expect(page).toHaveURL(new RegExp(`/staff/slots/${id}/floor$`));

    const tables = page.getByRole('region', { name: 'Tables' });
    await expect(tables).toContainText('3 tables · 7 / 12 seats taken');
    const table = (n: number) =>
      tables
        .getByRole('listitem')
        .filter({ has: page.getByRole('heading', { name: `Table ${n}` }) });
    await expect(table(2)).toContainText('full');
    await expect(table(3)).toContainText('3 / 6 taken');
    await expect(table(1)).toContainText('0 / 2 taken');

    const groups = page.getByRole('region', { name: 'Groups' });
    await expect(groups).toContainText('2 groups · 7 guests');
    const rossi = groups.getByRole('button', { name: 'Group M, Mario Rossi' });
    const bianchi = groups.getByRole('button', { name: 'Group A, Anna Bianchi' });
    await expect(rossi).toContainText('Mario Rossi · 4 people');
    await expect(rossi).toContainText('T2 · 4');
    await expect(rossi).toContainText('pending');
    await expect(bianchi).toContainText('T3 · 3');
    await expect(bianchi).not.toContainText('pending');

    // Any number of groups can be selected, each showing its assignment.
    await rossi.click();
    await bianchi.click();
    await expect(rossi).toHaveAttribute('aria-pressed', 'true');
    await expect(bianchi).toHaveAttribute('aria-pressed', 'true');
    await expect(groups.getByRole('heading', { name: 'Group assignment' })).toHaveCount(2);
    // Each seat of the group is a button; all of them show the selection.
    const rossiSeats = table(2).getByRole('button', { name: 'Group M, table 2, 4 seats' });
    await expect(rossiSeats).toHaveCount(4);
    for (const seat of await rossiSeats.all()) {
      await expect(seat).toHaveAttribute('aria-pressed', 'true');
    }

    // Show all groups replaces the selection.
    const all = groups.getByRole('button', { name: 'Show all groups' });
    await all.click();
    await expect(groups.getByRole('button', { name: 'Hide all groups' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(rossi).toHaveAttribute('aria-pressed', 'false');
    await expect(bianchi).toHaveAttribute('aria-pressed', 'false');
  });

  test('a party on two tables is tagged as such', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const id = slot([4, 4]);
    await bookAs(playwright, baseURL, 'Mario Rossi', id, 6);

    await signIn(page, employeeUser);
    await page.goto(`/staff/slots/${id}/floor`);
    const rossi = page.getByRole('region', { name: 'Groups' }).getByRole('button', {
      name: 'Group M, Mario Rossi',
    });
    await expect(rossi).toContainText('on 2 tables');
    await expect(page.getByRole('region', { name: 'Tables' })).toContainText(
      '2 tables · 6 / 8 seats taken',
    );
  });

  test('a slot nobody booked says so', async ({ page, employeeUser }) => {
    const id = slot([4]);
    await signIn(page, employeeUser);
    await page.goto(`/staff/slots/${id}/floor`);
    await expect(page.getByText('Nobody has booked this slot yet.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Tables' })).toContainText(
      '1 table · 0 / 4 seats taken',
    );
  });

  test('is for the staff only', async ({ page, registeredUser }) => {
    const id = slot([4]);
    await page.goto(`/staff/slots/${id}/floor`);
    await expect(page.getByText('with a staff account to see the floor plan.')).toBeVisible();

    await signIn(page, registeredUser);
    await page.goto(`/staff/slots/${id}/floor`);
    await expect(page.getByText('This page is for the hut staff.')).toBeVisible();
  });
});
