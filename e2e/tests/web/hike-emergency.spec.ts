import type { Locator, Page } from '@playwright/test';
import type { TestUser } from '../../fixtures/auth.js';
import {
  COMPLETED,
  EMERGENCY_CONTACT,
  NOT_OVERDUE,
  NOTES,
  ROUTE,
  complete,
  expect,
  lateBy,
  registerHike,
  test,
} from '../../fixtures/hike-emergency.js';

// MH-25 — Access emergency details, in the browser: the warden opens an overdue hike from the
// staff list of hikes and reads its route, its party and every way to reach them, to organise a
// rescue; the summary can be copied for the rescue services.

// The page reads "now" in the time of the browser: the hut's.
test.use({ timezoneId: 'Europe/Rome' });

async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

// The staff list of hikes, searched for one destination.
async function openStaffHikes(page: Page, destination: string): Promise<Locator> {
  await page.goto('/staff/hikes');
  await page.getByLabel('Search').fill(destination);
  return page.getByRole('article', { name: destination });
}

const section = (page: Page, name: string): Locator => page.getByRole('region', { name });

const PARTY = {
  partySize: 4,
  partyMembers: [
    { firstName: 'Anna', lastName: 'Rossi', phone: '+39 347 1112233' },
    { firstName: 'Gina', lastName: 'Russo' },
  ],
};

test.describe('MH-25 UI: Access emergency details', () => {
  test('the warden opens an overdue hike from the list and reads everything for a rescue', async ({
    page,
    hiker,
    wardenUser,
  }) => {
    const { id, destination } = await registerHike(hiker.client, PARTY);
    lateBy(id, 130);

    await signIn(page, wardenUser);
    const card = await openStaffHikes(page, destination);
    await card.getByRole('link', { name: 'Emergency details' }).click();

    await expect(page).toHaveURL(new RegExp(`/staff/hikes/${id}/emergency$`));
    await expect(page.getByRole('heading', { name: 'Emergency details', level: 1 })).toBeVisible();

    const status = section(page, 'Overdue status');
    await expect(status).toContainText(destination);
    await expect(status).toContainText(/2h 1[0-4]m overdue/);

    const contact = section(page, 'Emergency contact');
    await expect(contact).toContainText(EMERGENCY_CONTACT);
    await expect(contact).toContainText(hiker.user.fullName);
    await expect(contact).toContainText(NOTES);
    await expect(contact.getByRole('link', { name: hiker.user.phone })).toHaveAttribute(
      'href',
      `tel:${hiker.user.phone}`,
    );
    await expect(contact.getByRole('link', { name: hiker.user.email })).toHaveAttribute(
      'href',
      `mailto:${hiker.user.email}`,
    );

    const route = section(page, 'Route and schedule');
    await expect(route).toContainText(ROUTE);
    await expect(route.getByRole('listitem')).toHaveText(['Rifugio Zilioli', 'Cima del Redentore']);
    await expect(route).toContainText('No departure check-in recorded');

    const party = section(page, 'Party members');
    await expect(party).toContainText(
      'Declared party size: 4 people (1 additional unnamed member)',
    );
    const members = party.getByRole('listitem');
    await expect(members).toHaveCount(3);
    await expect(members.nth(0)).toContainText(hiker.user.fullName);
    await expect(members.nth(1)).toContainText('Anna Rossi');
    await expect(members.nth(1).getByRole('link', { name: '+39 347 1112233' })).toHaveAttribute(
      'href',
      'tel:+39 347 1112233',
    );
    await expect(members.nth(2)).toContainText('Gina Russo');
    await expect(members.nth(2)).toContainText('Phone not provided');

    await page.getByRole('link', { name: 'Back to hikes' }).first().click();
    await expect(page).toHaveURL(/\/staff\/hikes$/);
  });

  test('the warden copies the rescue summary', async ({ page, context, hiker, wardenUser }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { id, destination } = await registerHike(hiker.client, PARTY);
    lateBy(id, 130);

    await signIn(page, wardenUser);
    await page.goto(`/staff/hikes/${id}/emergency`);
    await page.getByRole('button', { name: 'Copy rescue summary' }).click();

    await expect(page.getByText('Rescue summary copied to clipboard.')).toBeVisible();
    const summary = await page.evaluate(() => navigator.clipboard.readText());
    expect(summary).toContain(`RESCUE BRIEFING — OVERDUE HIKE (#${id})`);
    expect(summary).toContain(`Destination: ${destination}`);
    expect(summary).toContain(`Emergency contact: ${EMERGENCY_CONTACT}`);
    expect(summary).toContain(`Notes: ${NOTES}`);
    expect(summary).toContain('2. Anna Rossi — Phone: +39 347 1112233');
    expect(summary).toContain('3. Gina Russo — Phone: Phone not provided');
  });

  test('a hike that is late but not overdue yet has no emergency details', async ({
    page,
    hiker,
    wardenUser,
  }) => {
    const { id, destination } = await registerHike(hiker.client);
    lateBy(id, 110);

    await signIn(page, wardenUser);
    const card = await openStaffHikes(page, destination);
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: 'Emergency details' })).toHaveCount(0);

    // Opened by its address, the API refuses it.
    await page.goto(`/staff/hikes/${id}/emergency`);
    await expect(page.getByText(NOT_OVERDUE)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to hikes' })).toBeVisible();
  });

  test('once the hiker marks the hike as completed, it is not an emergency any more', async ({
    page,
    hiker,
    wardenUser,
  }) => {
    const { id, destination } = await registerHike(hiker.client);
    lateBy(id, 130);

    await signIn(page, wardenUser);
    await page.goto(`/staff/hikes/${id}/emergency`);
    await expect(section(page, 'Overdue status')).toContainText(destination);

    expect((await complete(hiker.client, id)).status()).toBe(200);
    await page.reload();

    await expect(page.getByText(COMPLETED)).toBeVisible();
    await expect(section(page, 'Emergency contact')).toHaveCount(0);
  });

  test('an employee has no emergency details', async ({ page, hiker, employeeUser }) => {
    const { id, destination } = await registerHike(hiker.client);
    lateBy(id, 130);

    await signIn(page, employeeUser);
    const card = await openStaffHikes(page, destination);
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: 'Emergency details' })).toHaveCount(0);

    await page.goto(`/staff/hikes/${id}/emergency`);
    await expect(page.getByText('This page is for the hut warden.')).toBeVisible();
    await expect(page.getByText(EMERGENCY_CONTACT)).toHaveCount(0);
  });

  test('a visitor is asked to sign in as the warden', async ({ page, hiker }) => {
    const { id } = await registerHike(hiker.client);
    lateBy(id, 130);

    await page.goto(`/staff/hikes/${id}/emergency`);
    const notice = page.getByText('with a warden account to access emergency details');
    await expect(notice).toBeVisible();
    await expect(notice.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      `/login?next=${encodeURIComponent(`/staff/hikes/${id}/emergency`)}`,
    );
  });
});
