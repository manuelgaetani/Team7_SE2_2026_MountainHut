import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';
import { bookingStatus, createSlot, deleteSlot, startSlot } from '../../fixtures/db.js';

// MH-13 — Change a reservation, in the browser: from the floor plan of a slot the staff open a
// group, press Change reservation, and change its people, tables and dietary requirements.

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

// A hiker of its own books the slot; returns the booking and the session of the hiker.
async function bookAs(
  playwright: PlaywrightWorkerArgs['playwright'],
  baseURL: string | undefined,
  fullName: string,
  slotId: number,
  partySize: number,
): Promise<{ id: number; client: APIRequestContext }> {
  const email = `e2e-${randomUUID()}@example.test`;
  const password = randomUUID();
  const client = await playwright.request.newContext({ baseURL });
  clients.push(client);
  const user = { email, password, fullName, phone: '+39 333 1234567' };
  expect((await client.post('/api/auth/register', { data: user })).status()).toBe(201);
  expect((await client.post('/api/auth/login', { data: { email, password } })).status()).toBe(200);
  const res = await client.post('/api/bookings', { data: { slotId, partySize } });
  expect(res.status()).toBe(201);
  const id = ((await res.json()) as { id: number }).id;
  // Confirmed automatically once its email is sent.
  await expect.poll(() => bookingStatus(id)).toBe('CONFIRMED');
  return { id, client };
}

// The group of a hiker in the side list of the floor plan, opened: its detail holds the button.
async function openGroup(page: Page, fullName: string): Promise<Locator> {
  const groups = page.getByRole('region', { name: 'Groups' });
  await groups.getByRole('button', { name: new RegExp(`, ${fullName}$`) }).click();
  return groups.getByRole('listitem').filter({ hasText: fullName });
}

// The floor plan of the slot, and the Change reservation dialog of a group opened from it.
async function openChange(page: Page, slotId: number, fullName: string): Promise<Locator> {
  await page.goto(`/staff/slots/${slotId}/floor`);
  const group = await openGroup(page, fullName);
  await group.getByRole('button', { name: 'Change reservation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change reservation' });
  await expect(dialog).toContainText(fullName);
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeVisible();
  return dialog;
}

const tables = (page: Page): Locator => page.getByRole('region', { name: 'Tables' });
const table = (page: Page, n: number): Locator =>
  tables(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: `Table ${n}` }) });

test.describe('MH-13 UI: Change a reservation from the floor plan', () => {
  test('the staff move a party to other tables to make room', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    // Tables of 4 and 6: Bruno (4) at table 1, Anna (2) at table 2.
    const slotId = slot([4, 6]);
    await bookAs(playwright, baseURL, 'Bruno Verdi', slotId, 4);
    await bookAs(playwright, baseURL, 'Anna Bianchi', slotId, 2);

    await signIn(page, employeeUser);
    const dialog = await openChange(page, slotId, 'Bruno Verdi');

    await dialog.getByLabel('Choose the tables').check();
    for (let i = 0; i < 4; i++) {
      await dialog.getByRole('button', { name: 'Fewer seats at table 1' }).click();
    }
    await expect(dialog.getByText('0 of 4 seated')).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await dialog.getByRole('button', { name: 'More seats at table 2' }).click();
    }
    await expect(dialog.getByText('4 of 4 seated')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(page.getByText('Reservation updated. The hiker will get an email.')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(table(page, 1)).toContainText('0 / 4 taken');
    await expect(table(page, 2)).toContainText('full');
  });

  test('the staff add a person to a party', async ({ page, playwright, baseURL, employeeUser }) => {
    const slotId = slot([4, 6]);
    await bookAs(playwright, baseURL, 'Mario Rossi', slotId, 3);

    await signIn(page, employeeUser);
    const dialog = await openChange(page, slotId, 'Mario Rossi');
    await expect(dialog).toContainText('Up to 10 in this slot');
    await dialog.getByRole('button', { name: 'More guests' }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(page.getByText('Reservation updated. The hiker will get an email.')).toBeVisible();
    const groups = page.getByRole('region', { name: 'Groups' });
    await expect(groups).toContainText('Mario Rossi · 4 people');
    await expect(tables(page)).toContainText('2 tables · 4 / 10 seats taken');
  });

  test('says when the seats do not match the party, or nothing has changed', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const slotId = slot([4, 4]);
    await bookAs(playwright, baseURL, 'Mario Rossi', slotId, 4);

    await signIn(page, employeeUser);
    const dialog = await openChange(page, slotId, 'Mario Rossi');

    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      dialog.getByText('Nothing has changed: the reservation is the same as before.'),
    ).toBeVisible();

    await dialog.getByLabel('Choose the tables').check();
    await dialog.getByRole('button', { name: 'Fewer seats at table 1' }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      dialog.getByText('Seat all 4 people: 3 are seated at the tables now.'),
    ).toBeVisible();
    await expect(dialog).toBeVisible();
  });

  test('asks before discarding the changes', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const slotId = slot([4, 6]);
    await bookAs(playwright, baseURL, 'Mario Rossi', slotId, 3);

    await signIn(page, employeeUser);
    const dialog = await openChange(page, slotId, 'Mario Rossi');
    await dialog.getByRole('button', { name: 'More guests' }).click();

    // The question is a popup above the dialog: the reservation cannot be edited until it is
    // answered, and Escape or Keep editing go back to it.
    const discard = page.getByRole('alertdialog', { name: 'Discard your changes?' });
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(discard).toContainText('The changes you made to this reservation will be lost.');
    expect(
      await page.locator('.change-reservation').evaluate((el) => el.closest('[inert]') !== null),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(discard).toHaveCount(0);
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await discard.getByRole('button', { name: 'Keep editing' }).click();
    await expect(discard).toHaveCount(0);
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await discard.getByRole('button', { name: 'Discard' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Groups' })).toContainText(
      'Mario Rossi · 3 people',
    );
  });

  test('shows the refusal of the API in the dialog', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const slotId = slot([4, 6]);
    const booking = await bookAs(playwright, baseURL, 'Mario Rossi', slotId, 3);

    await signIn(page, employeeUser);
    const dialog = await openChange(page, slotId, 'Mario Rossi');
    await dialog.getByRole('button', { name: 'More guests' }).click();

    // The hiker cancels meanwhile.
    expect((await booking.client.post(`/api/bookings/${booking.id}/cancel`)).status()).toBe(200);
    await dialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(dialog.getByText('A cancelled booking cannot be changed')).toBeVisible();
    await expect(dialog).toBeVisible();
  });

  test('a reservation of a slot that has started cannot be changed', async ({
    page,
    playwright,
    baseURL,
    employeeUser,
  }) => {
    const slotId = slot([4]);
    await bookAs(playwright, baseURL, 'Mario Rossi', slotId, 2);
    startSlot(slotId);

    await signIn(page, employeeUser);
    await page.goto(`/staff/slots/${slotId}/floor`);
    const group = await openGroup(page, 'Mario Rossi');
    await expect(group.getByRole('button', { name: 'Change reservation' })).toBeDisabled();
    await expect(group).toContainText('The slot has already started.');
  });
});
