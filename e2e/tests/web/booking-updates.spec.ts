import type { Locator, Page } from '@playwright/test';
import type { TestUser } from '../../fixtures/auth.js';
import {
  VEGAN,
  book,
  dateLong,
  expect,
  hikerChange,
  staffChange,
  test,
} from '../../fixtures/booking-updates.js';
import { slotStart } from '../../fixtures/db.js';

// MH-14 — Receive updates, in the browser: the hiker sees what changed in their bookings in the
// "Booking updates" bell beside the account menu. A change made by the hut is announced by a toast
// and a dot; the hiker's own changes are only listed. Close takes an update away for good.

// The page reads "now" in the time of the browser: the hut's.
test.use({ timezoneId: 'Europe/Rome' });

// The bell reads the updates every 10 seconds.
const POLL_TIMEOUT = 20_000;

async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

const bell = (page: Page): Locator => page.getByRole('button', { name: /^Booking updates/ });
const panel = (page: Page): Locator => page.getByRole('region', { name: 'Booking updates' });
// The card of a change: its title is the day and the time of the booking.
const card = (page: Page, date: string): Locator =>
  panel(page).getByRole('article', { name: `${dateLong(date)}, 19:00` });
const detail = (cardOf: Locator, label: string): Locator =>
  cardOf
    .locator('.booking-update__detail')
    .filter({ has: cardOf.page().getByText(label, { exact: true }) });
// Before and after, as the detail reads: the arrow is drawn, "from" and "to" are read out.
const change = (before: string | number, after: string | number): RegExp =>
  new RegExp(`from ${before}\\s*→\\s*to ${after}`);
// The dietary requirements of the booking after the change, below the changed details.
const needsNow = (cardOf: Locator): Locator =>
  cardOf.getByRole('region', { name: 'Dietary requirements now' });

test.describe('MH-14 UI: Receive updates', () => {
  test('a change made by the hut while the hiker is on the site is announced', async ({
    page,
    hiker,
    employeeRequest,
    slot,
  }) => {
    // Up to one read of the bell (10 s) after the change.
    test.setTimeout(60_000);
    const slotId = slot([4, 6]);
    const id = await book(hiker, slotId, 3);
    const { date } = slotStart(slotId);

    await signIn(page, hiker.user);
    await page.goto('/bookings');
    await expect(bell(page)).toHaveAccessibleName('Booking updates');

    await staffChange(employeeRequest, id, { partySize: 6 });

    const toast = page.getByText(`Your booking of ${dateLong(date)} has been changed.`);
    await expect(toast).toBeVisible({ timeout: POLL_TIMEOUT });
    await expect(bell(page)).toHaveAccessibleName('Booking updates, 1 new');

    await page.getByRole('button', { name: 'Show' }).click();
    const update = card(page, date);
    await expect(update).toContainText('Changed by the hut');
    await expect(detail(update, 'People')).toContainText(change(3, 6));
    await expect(detail(update, 'Table')).toContainText(change('Table 1', 'Table 2'));
    // Also on My bookings: the link leads to the card of this booking.
    await expect(update.getByRole('link', { name: 'See booking' })).toHaveAttribute(
      'href',
      `/bookings?booking=${id}`,
    );
  });

  test('the hiker opens the booking from the bell, then closes the update for good', async ({
    page,
    hiker,
    employeeRequest,
    slot,
  }) => {
    const slotId = slot([6]);
    const id = await book(hiker, slotId, 2);
    const { date } = slotStart(slotId);
    await staffChange(employeeRequest, id, { partySize: 3 });

    // Changed before the hiker signs in: announced at once.
    await signIn(page, hiker.user);
    await expect(
      page.getByText(`Your booking of ${dateLong(date)} has been changed.`),
    ).toBeVisible();

    await bell(page).click();
    await card(page, date).getByRole('link', { name: 'See booking' }).click();
    await expect(page).toHaveURL(new RegExp(`/bookings\\?booking=${id}$`));

    await bell(page).click();
    await card(page, date).getByRole('button', { name: 'Close' }).click();
    await expect(panel(page)).toContainText('No updates about your bookings.');
    await expect(bell(page)).toHaveAccessibleName('Booking updates');

    await page.reload();
    await bell(page).click();
    await expect(panel(page)).toContainText('No updates about your bookings.');
  });

  test("the hiker's own change is listed, without a toast or a dot", async ({
    page,
    hiker,
    slot,
  }) => {
    const slotId = slot([6]);
    const id = await book(hiker, slotId, 2);
    const { date } = slotStart(slotId);
    await hikerChange(hiker, id, { partySize: 4 });

    await signIn(page, hiker.user);
    await bell(page).click();

    const update = card(page, date);
    await expect(update).toContainText('Changed by you');
    await expect(detail(update, 'People')).toContainText(change(2, 4));
    await expect(bell(page)).toHaveAccessibleName('Booking updates');
    await expect(page.getByText('has been changed.')).toHaveCount(0);
  });

  test('the dietary requirements show the list as it is now, or none', async ({
    page,
    hiker,
    employeeRequest,
    slot,
  }) => {
    const slotId = slot([4]);
    const id = await book(hiker, slotId, 2);
    const { date } = slotStart(slotId);
    await staffChange(employeeRequest, id, { requirements: [VEGAN] });
    await staffChange(employeeRequest, id, { requirements: [] });

    await signIn(page, hiker.user);
    await bell(page).click();

    // Two changes of the same booking: two cards, the latest first.
    const cards = card(page, date);
    await expect(cards).toHaveCount(2);
    await expect(needsNow(cards.nth(0))).toContainText('None');
    await expect(needsNow(cards.nth(1))).toContainText(/vegan/i);
    await expect(bell(page)).toHaveAccessibleName('Booking updates, 2 new');
  });

  test('the staff and visitors have no booking updates', async ({ page, employeeUser }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: /sign in/i }).first()).toBeVisible();
    await expect(bell(page)).toHaveCount(0);

    await signIn(page, employeeUser);
    await expect(page.getByRole('button', { name: /^Hiker alerts/ })).toBeVisible();
    await expect(bell(page)).toHaveCount(0);
  });
});
