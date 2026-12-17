import type { Locator, Page } from '@playwright/test';
import type { TestUser } from '../../fixtures/auth.js';
import {
  alertsOfHike,
  CHECK_TIMEOUT,
  expect,
  lateHike,
  test,
  waitForAlert,
} from '../../fixtures/hike-alerts.js';

// MH-24 — Identify overdue hikers, in the browser: the staff get a toast and a bell with the
// alerts, close them, and see the late and overdue hikes flagged on /staff/hikes. The alerts come
// from the check of every minute, and the page asks for them every 30 seconds.

// The page reads "now" in the time of the browser: the hut's.
test.use({ timezoneId: 'Europe/Rome' });

// Each test waits for the check of the next minute, then for the page to ask again.
test.describe.configure({ timeout: 240_000 });

// The check, then the 30 seconds of the page.
const PAGE_TIMEOUT = CHECK_TIMEOUT + 30_000;

async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

const bell = (page: Page): Locator => page.getByRole('button', { name: /^Hiker alerts/ });
const panel = (page: Page): Locator => page.getByRole('region', { name: 'Hiker alerts' });
const alertCard = (page: Page, title: string): Locator =>
  panel(page).getByRole('article', { name: title });

test.describe('MH-24 UI: Overdue hikers for the staff', () => {
  test('an overdue hiker: a toast, the bell with a red dot, the card to call them, and Close', async ({
    page,
    hiker,
    employeeUser,
    employeeRequest,
    wardenRequest,
  }) => {
    const name = hiker.user.fullName;
    const id = lateHike(hiker, 125);
    const alert = await waitForAlert(employeeRequest, id, 'OVERDUE');

    await signIn(page, employeeUser);

    // Other hikes of the database may be overdue too: the toast names the hiker or counts them.
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: new RegExp(`hiker alerts need attention\\.|^Missing hiker: `) })
        .first(),
    ).toBeVisible();
    await expect(bell(page)).toHaveAccessibleName(/^Hiker alerts, \d+ open$/);
    await expect(bell(page).locator('.alerts-menu__dot--urgent')).toBeVisible();

    await bell(page).click();
    const card = alertCard(page, `${name} is 2 hours late`);
    await expect(card).toContainText('Missing hiker');
    await expect(card).toContainText(`${alert.hike.destination} · expected back`);
    await expect(card.getByRole('link', { name: `Call ${hiker.user.phone}` })).toHaveAttribute(
      'href',
      `tel:${hiker.user.phone}`,
    );
    await expect(card.getByRole('link', { name: 'See hike' })).toHaveAttribute(
      'href',
      `/staff/hikes?hike=${id}`,
    );

    await card.getByRole('button', { name: 'Close' }).click();

    await expect(card).toHaveCount(0);
    await expect.poll(async () => alertsOfHike(employeeRequest, id)).toEqual([]);
    // Closed for this employee only.
    expect((await alertsOfHike(wardenRequest, id)).map((a) => a.id)).toEqual([alert.id]);
  });

  test('the hikes page flags the overdue and the late hikes, the overdue first', async ({
    page,
    hiker,
    employeeUser,
  }) => {
    // The search on the name of the hiker shows only the hikes of the test.
    lateHike(hiker, 30, 'Monte Sibilla');
    lateHike(hiker, 150, 'Monte Priora');

    await signIn(page, employeeUser);
    await page.goto('/staff/hikes');
    await page.getByLabel('Search').fill(hiker.user.fullName);

    const cards = page.getByRole('tabpanel').getByRole('article');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText('Monte Priora');
    await expect(cards.nth(0)).toContainText('Missing');
    await expect(cards.nth(0)).toContainText(/2h \d+m late/);
    await expect(cards.nth(1)).toContainText('Monte Sibilla');
    await expect(cards.nth(1)).toContainText('Late');
    await expect(cards.nth(1)).toContainText(/\d+m late/);
    await expect(cards.nth(1)).not.toContainText('Missing');
  });

  test('the overdue hiker completes the hike: the staff get a "hiker back" toast', async ({
    page,
    hiker,
    employeeUser,
    employeeRequest,
  }) => {
    const name = hiker.user.fullName;
    const id = lateHike(hiker, 125);
    await waitForAlert(employeeRequest, id, 'OVERDUE');

    await signIn(page, employeeUser);
    await bell(page).click();
    await expect(alertCard(page, `${name} is 2 hours late`)).toBeVisible();
    await page.keyboard.press('Escape');

    expect((await hiker.client.post(`/api/hikes/${id}/complete`)).status()).toBe(200);

    await expect(
      page.getByRole('status').filter({ hasText: `Hiker back: ${name} has completed the hike.` }),
    ).toBeVisible({ timeout: PAGE_TIMEOUT });
    await bell(page).click();
    await expect(alertCard(page, `${name} has completed the hike`)).toContainText(
      /completed at \d{2}:\d{2}/,
    );
    await expect(alertCard(page, `${name} is 2 hours late`)).toHaveCount(0);
  });

  test('hikers and visitors have no bell', async ({ page, hiker }) => {
    await page.goto('/staff/hikes');
    await expect(page.getByRole('main').getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(bell(page)).toHaveCount(0);

    await signIn(page, hiker.user);
    await expect(bell(page)).toHaveCount(0);
  });
});
