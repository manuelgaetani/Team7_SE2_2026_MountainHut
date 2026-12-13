import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';

// MH-23 in the browser: in "Who is coming" of /hikes/new the hiker gives the party size and the
// details of some or all of the other members (first name and last name, phone optional, issue
// #70); the party is shown on the hike card of My hikes and of the staff page.

interface RegisteredHike {
  id: number;
  destination: string;
  partySize: number | null;
  partyMembers: { firstName: string; lastName: string; phone: string | null }[];
}

// The page reads the dates and "now" in the time of the browser: the hut's.
test.use({ timezoneId: 'Europe/Rome' });

// The hut-local date (YYYY-MM-DD) `days` days from now.
const hutDate = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(
    new Date(Date.now() + days * 86_400_000),
  );

// A day soon, so the calendar is only a few clicks away; each test has its own hiker.
const soonDay = (): string => hutDate(2 + randomInt(20));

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
  await expect(calendar.getByText(title)).toBeVisible();
  await calendar.getByRole('button', { name: new RegExp(`^\\S+ ${day} `) }).click();
  await expect(calendar).toHaveCount(0);
}

// Fills the required fields of the hike: one day out, from 08:00 to 17:00.
async function fillHike(page: Page, destination: string): Promise<void> {
  await page.getByLabel('Destination *').fill(destination);
  await page.getByLabel('Route *').fill('From Forca di Presta via Rifugio Zilioli');
  await pickDate(page, 'Departure date *', soonDay());
  await page.getByLabel('Departure time *').fill('08:00');
  await page.getByLabel('Expected return time *').fill('17:00');
}

// The details of the member in row `n` (1-based).
async function fillMember(
  page: Page,
  n: number,
  member: { firstName?: string; lastName?: string; phone?: string },
): Promise<void> {
  if (member.firstName !== undefined) {
    await page.getByLabel(`Member ${n} first name`).fill(member.firstName);
  }
  if (member.lastName !== undefined) {
    await page.getByLabel(`Member ${n} last name`).fill(member.lastName);
  }
  if (member.phone !== undefined) await page.getByLabel(`Member ${n} phone`).fill(member.phone);
}

async function myHikes(client: APIRequestContext): Promise<RegisteredHike[]> {
  const res = await client.get('/api/hikes/mine');
  expect(res.status()).toBe(200);
  return (await res.json()) as RegisteredHike[];
}

const sizeStepper = (page: Page) => page.locator('#hike-party-size');

test.describe('MH-23 UI: Register party members', () => {
  test('a hiker registers a hike with the party size and two members', async ({
    page,
    registeredUser,
    loggedInRequest,
  }) => {
    const destination = `Monte Vettore ${randomUUID().slice(0, 8)}`;
    await signIn(page, registeredUser);
    await page.goto('/hikes/new');
    await fillHike(page, destination);

    // The size starts from the hiker alone, then grows with the stepper.
    await expect(page.getByText('Optional. Party size: not specified.')).toBeVisible();
    await page.getByRole('button', { name: 'Add the party size' }).click();
    await expect(sizeStepper(page).locator('output')).toHaveText('1');
    await expect(page.getByRole('button', { name: 'Fewer guests' })).toBeDisabled();
    await page.getByRole('button', { name: 'More guests' }).click();
    await page.getByRole('button', { name: 'More guests' }).click();
    await expect(sizeStepper(page).locator('output')).toHaveText('3');

    await page.getByRole('button', { name: 'Add a member' }).click();
    await fillMember(page, 1, {
      firstName: 'Marco',
      lastName: 'Bianchi',
      phone: '+39 333 999 8888',
    });
    await page.getByRole('button', { name: 'Add another member' }).click();
    await fillMember(page, 2, { firstName: 'Giulia', lastName: 'Rossi' });

    // Two members fill a party of three: the hiker is the third.
    await expect(page.getByRole('button', { name: 'Add another member' })).toBeDisabled();
    await expect(page.getByText('Increase the party size to add more.')).toBeVisible();
    // The size cannot go below the people already listed.
    await expect(page.getByRole('button', { name: 'Fewer guests' })).toBeDisabled();

    const recap = page.locator('.hike-summary');
    await expect(recap).toContainText('3 people');
    await expect(recap).toContainText('Marco Bianchi');
    await expect(recap).toContainText('Giulia Rossi');

    await page.getByRole('button', { name: 'Register the hike' }).click();
    const question = page.getByRole('alertdialog', { name: 'Register this hike?' });
    await expect(question).toContainText(', party of 3.');
    await question.getByRole('button', { name: 'Register the hike' }).click();
    await expect(page.getByText(`Hike registered: ${destination},`)).toBeVisible();

    const [saved] = await myHikes(loggedInRequest);
    expect(saved).toMatchObject({
      destination,
      partySize: 3,
      partyMembers: [
        { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
        { firstName: 'Giulia', lastName: 'Rossi', phone: null },
      ],
    });

    await page.getByRole('button', { name: 'View my hikes' }).click();
    await expect(page).toHaveURL(/\/hikes$/);
    const party = page.getByRole('article', { name: destination }).getByRole('group', {
      name: 'Party',
    });
    await expect(party).toContainText('Party · 3 people');
    await expect(party).toContainText('Marco Bianchi');
    await expect(party).toContainText('Giulia Rossi');
    await expect(party.getByRole('link', { name: '+39 333 999 8888' })).toHaveAttribute(
      'href',
      'tel:+39 333 999 8888',
    );
  });

  test('the party is optional: a hike without it shows no party', async ({
    page,
    registeredUser,
    loggedInRequest,
  }) => {
    const destination = `Monte Sibilla ${randomUUID().slice(0, 8)}`;
    await signIn(page, registeredUser);
    await page.goto('/hikes/new');
    await fillHike(page, destination);

    // A size given and then cleared is not sent.
    await page.getByRole('button', { name: 'Add the party size' }).click();
    await page.getByRole('button', { name: 'Clear the party size' }).click();
    await expect(page.getByRole('button', { name: 'Add the party size' })).toBeVisible();

    await page.getByRole('button', { name: 'Register the hike' }).click();
    const question = page.getByRole('alertdialog', { name: 'Register this hike?' });
    await expect(question).not.toContainText('party of');
    await question.getByRole('button', { name: 'Register the hike' }).click();
    await expect(page.getByText(`Hike registered: ${destination},`)).toBeVisible();

    const [saved] = await myHikes(loggedInRequest);
    expect(saved).toMatchObject({ destination, partySize: null, partyMembers: [] });

    await page.goto('/hikes');
    const card = page.getByRole('article', { name: destination });
    await expect(card).toBeVisible();
    await expect(card.getByRole('group', { name: 'Party' })).toHaveCount(0);
  });

  test('a member needs a first name and a last name, and nothing is registered', async ({
    page,
    registeredUser,
    loggedInRequest,
  }) => {
    await signIn(page, registeredUser);
    await page.goto('/hikes/new');
    await fillHike(page, `Monte Priora ${randomUUID().slice(0, 8)}`);

    // Only a phone number (issue #70: the names are required, the phone is not).
    await page.getByRole('button', { name: 'Add a member' }).click();
    await fillMember(page, 1, { phone: '+39 333 999 8888' });
    // Only a first name.
    await page.getByRole('button', { name: 'Add another member' }).click();
    await fillMember(page, 2, { firstName: 'Giulia' });

    await page.getByRole('button', { name: 'Register the hike' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Register this hike?' })).toHaveCount(0);
    await expect(
      page.getByText('Some fields need a fix: see the messages in the form.'),
    ).toBeVisible();
    await expect(page.getByLabel('Member 1 first name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Member 1 last name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Member 2 last name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Member 2 first name')).not.toHaveAttribute(
      'aria-invalid',
      'true',
    );
    // The first field to fix takes the focus.
    await expect(page.getByLabel('Member 1 first name')).toBeFocused();
    expect(await myHikes(loggedInRequest)).toEqual([]);
  });

  test('a removed member can be brought back with Undo', async ({ page, registeredUser }) => {
    await signIn(page, registeredUser);
    await page.goto('/hikes/new');

    await page.getByRole('button', { name: 'Add a member' }).click();
    await fillMember(page, 1, { firstName: 'Marco', lastName: 'Bianchi' });
    await page.getByRole('button', { name: 'Remove member 1' }).click();
    const question = page.getByRole('alertdialog', { name: 'Remove this member?' });
    await expect(question).toContainText('Marco Bianchi will be removed from the party.');
    await question.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByLabel('Member 1 first name')).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByLabel('Member 1 first name')).toHaveValue('Marco');
    await expect(page.getByLabel('Member 1 last name')).toHaveValue('Bianchi');
  });

  test('the staff see the party on the hike card', async ({
    page,
    wardenUser,
    loggedInRequest,
  }) => {
    const destination = `Monte Argentella ${randomUUID().slice(0, 8)}`;
    const day = hutDate(5);
    const res = await loggedInRequest.post('/api/hikes', {
      data: {
        destination,
        route: 'From Forca di Presta',
        departureDate: day,
        departureTime: '08:00',
        returnDate: day,
        returnTime: '17:00',
        partySize: 4,
        partyMembers: [
          { firstName: 'Anna', lastName: 'Neri', phone: '+39 333 444 5555' },
          { firstName: 'Luca', lastName: 'Verdi' },
        ],
      },
    });
    expect(res.status()).toBe(201);

    await signIn(page, wardenUser);
    await page.goto('/staff/hikes');
    await page.getByRole('tab', { name: /^Planned/ }).click();
    await page.getByLabel('Search').fill(destination);

    const party = page.getByRole('article', { name: destination }).getByRole('group', {
      name: 'Party',
    });
    await expect(party).toContainText('Party · 4 people');
    await expect(party).toContainText('Anna Neri');
    await expect(party).toContainText('Luca Verdi');
    await expect(party.getByRole('link', { name: '+39 333 444 5555' })).toHaveAttribute(
      'href',
      'tel:+39 333 444 5555',
    );
  });

  test('a staff account cannot fill in a party', async ({ page, employeeUser }) => {
    await signIn(page, employeeUser);
    await page.goto('/hikes/new');
    await expect(page.getByText('Staff accounts cannot register a hike.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add the party size' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add a member' })).toHaveCount(0);
  });
});
