import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_HIKE_DESTINATION_LENGTH,
  MAX_HIKE_MEMBER_NAME_LENGTH,
  MAX_HIKE_PARTY_SIZE,
  MAX_HIKE_PASSAGE_POINT_LENGTH,
  MAX_HIKE_ROUTE_LENGTH,
  type PredefinedHike,
  type RegisteredHike,
} from '@mountain-hut/shared';
import { json, renderAt, sentBody, stubApi, user } from '../test/app.tsx';

const TEXT = {
  title: "Tell us where you're heading.",
  signIn: 'Sign in',
  staffOnly: 'Staff accounts cannot register a hike.',
  presets: 'Start from a popular hike',
  scratch: 'Start from scratch',
  destination: 'Destination *',
  route: 'Route *',
  departureDate: 'Departure date *',
  departureTime: 'Departure time *',
  returnDate: 'Expected return date *',
  returnTime: 'Expected return time *',
  addPoint: 'Add a passage point',
  addAnotherPoint: 'Add another passage point',
  submit: 'Register the hike',
  destinationRequired: 'Enter the destination of the hike.',
  routeRequired: 'Describe the route you will take.',
  departureDateRequired: 'Choose the departure date.',
  departureTimeRequired: 'Enter the departure time as hh:mm.',
  returnDateRequired: 'Choose the expected return date.',
  returnTimeRequired: 'Enter the expected return time as hh:mm.',
  returnBeforeDeparture: 'The expected return must be after the planned departure.',
  departurePast: 'The planned departure must be in the future.',
  pointEmpty: 'Enter the name of the place, or remove this passage point.',
  pointRemoved: 'Passage point removed.',
  destinationTooLong: `Use at most ${MAX_HIKE_DESTINATION_LENGTH} characters.`,
  routeTooLong: `Use at most ${MAX_HIKE_ROUTE_LENGTH} characters.`,
  pointTooLong: `Use at most ${MAX_HIKE_PASSAGE_POINT_LENGTH} characters.`,
  awayFor: 'Away for',
  undo: 'Undo',
  registered: 'Hike registered: Monte Vettore, Friday 27 November 2026 at 08:00.',
  viewMine: 'View my hikes',
  sessionExpired: /The session has expired/,
  overlap: 'This hike overlaps your hike to Monte Vettore (2026-11-27 08:00 – 2026-11-27 17:00)',
  predefinedGone: 'Predefined hike not found',
  failed: 'The hike could not be registered. Please try again.',
  removeTitle: 'Remove this passage point?',
  keepPoint: 'Keep passage point',
  remove: 'Remove',
  fixFields: 'Some fields need a fix: see the messages in the form.',
  confirmTitle: 'Register this hike?',
  confirmText: 'Monte Vettore, departure Friday 27 November 2026 at 08:00.',
  keepEditing: 'Keep editing',
  confirm: 'Register the hike',
  registering: 'Registering…',
  // MH-23: the party.
  party: 'Who is coming',
  sizeNotGiven: 'Optional. Party size: not specified.',
  addSize: 'Add the party size',
  clearSize: 'Clear the party size',
  size: 'People in your party',
  sizeHint: 'You included',
  more: 'More guests',
  fewer: 'Fewer guests',
  addMember: 'Add a member',
  addAnotherMember: 'Add another member',
  increaseSize: 'Increase the party size to add more.',
  memberFirstNameEmpty: 'Enter the first name, or remove this member.',
  memberLastNameEmpty: 'Enter the last name, or remove this member.',
  memberName: `Use letters, at most ${MAX_HIKE_MEMBER_NAME_LENGTH} characters.`,
  memberPhone: 'Enter a phone number with 7-15 digits (digits, spaces, dashes).',
  removeMemberTitle: 'Remove this member?',
  memberRemoved: 'Member removed.',
  sizeRecap: 'Party size',
  membersRecap: 'Party members',
  confirmParty: 'Monte Vettore, departure Friday 27 November 2026 at 08:00, party of 3.',
} as const;

const HIKES_URL = '/api/hikes';
const PREDEFINED_URL = '/api/hikes/predefined';

const vettore: PredefinedHike = {
  id: 2,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta via Rifugio Zilioli',
  passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
};
const pilato: PredefinedHike = {
  id: 3,
  destination: 'Lago di Pilato',
  route: 'From Foce via the Valle del Lago',
  passagePoints: [],
};

const registered = (patch: Partial<RegisteredHike> = {}): RegisteredHike => ({
  id: 1,
  destination: vettore.destination,
  route: vettore.route,
  passagePoints: vettore.passagePoints,
  departureDate: '2026-11-27',
  departureTime: '08:00',
  returnDate: '2026-11-27',
  returnTime: '17:00',
  predefinedHikeId: vettore.id,
  completedAt: null,
  cancelled: false,
  ...patch,
});

const hikerSession = () => json(user);
const staffSession = () => json({ id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' });

function stub(handlers: Record<string, () => Response> = {}) {
  return stubApi({
    '/api/auth/me': hikerSession,
    [PREDEFINED_URL]: () => json([vettore, pilato]),
    [HIKES_URL]: () => json(registered(), 201),
    ...handlers,
  });
}

async function openPage() {
  renderAt('/hikes/new');
  await screen.findByRole('button', { name: TEXT.submit });
}

function pickDate(label: string, day: string) {
  fireEvent.click(screen.getByLabelText(label));
  const calendar = within(screen.getByRole('group', { name: 'Calendar' }));
  fireEvent.click(calendar.getByRole('button', { name: day }));
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fillWhen({
  departureDay = 'Fri 27 Nov',
  departureTime = '08:00',
  returnDay,
  returnTime = '17:00',
}: {
  departureDay?: string;
  departureTime?: string;
  returnDay?: string;
  returnTime?: string;
} = {}) {
  pickDate(TEXT.departureDate, departureDay);
  type(TEXT.departureTime, departureTime);
  if (returnDay) pickDate(TEXT.returnDate, returnDay);
  type(TEXT.returnTime, returnTime);
}

// The "Away for" row of the recap, or null when the recap leaves it out.
const awayFor = (): HTMLElement | null => screen.queryByText(TEXT.awayFor)?.closest('div') ?? null;

function fillWhere(destination = 'Monte Vettore', route = 'From Forca di Presta') {
  type(TEXT.destination, destination);
  type(TEXT.route, route);
}

// Sending the form asks first (MH-20): the helper answers the question, as a hiker who means it.
const send = () => fireEvent.click(screen.getByRole('button', { name: TEXT.submit }));
const confirmQuestion = () => screen.getByRole('alertdialog', { name: TEXT.confirmTitle });
const submit = () => {
  send();
  const question = screen.queryByRole('alertdialog', { name: TEXT.confirmTitle });
  if (question) fireEvent.click(within(question).getByRole('button', { name: TEXT.confirm }));
};

// Removing a passage point asks first, in a popup above the page.
const removeQuestion = () => screen.getByRole('alertdialog', { name: TEXT.removeTitle });
function removePoint(n: number) {
  fireEvent.click(screen.getByRole('button', { name: `Remove passage point ${n}` }));
  fireEvent.click(within(removeQuestion()).getByRole('button', { name: TEXT.remove }));
}
const posts = (fetchMock: ReturnType<typeof stub>) =>
  fetchMock.mock.calls.filter(([url, init]) => url === HIKES_URL && init?.method === 'POST');

describe('RegisterHikePage (MH-20)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Thursday 26 November 2026, 10:00 local time.
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('registering asks first', () => {
    it('asks before registering and sends nothing until the answer', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      fillWhen();

      send();

      expect(confirmQuestion()).toBeInTheDocument();
      expect(within(confirmQuestion()).getByText(TEXT.confirmText)).toBeInTheDocument();
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('keeps the form as it is when the answer is Keep editing', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      fillWhen();

      send();
      fireEvent.click(within(confirmQuestion()).getByRole('button', { name: TEXT.keepEditing }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByLabelText(TEXT.destination)).toHaveValue('Monte Vettore');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('registers the hike once when the question is confirmed', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      fillWhen();

      send();
      fireEvent.click(within(confirmQuestion()).getByRole('button', { name: TEXT.confirm }));

      expect(await screen.findByText(TEXT.registered)).toBeInTheDocument();
      expect(posts(fetchMock)).toHaveLength(1);
    });

    it('asks once when the form is sent twice with Enter', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      fillWhen();

      const form = screen.getByLabelText(TEXT.destination).closest('form')!;
      fireEvent.submit(form);
      fireEvent.submit(form);

      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('does not ask while a field needs a fix', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere('', 'From Forca di Presta');
      fillWhen();

      send();

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByText(TEXT.destinationRequired)).toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByLabelText(TEXT.destination));
      expect(posts(fetchMock)).toHaveLength(0);
    });
  });

  describe('access', () => {
    it('asks an anonymous visitor to sign in and comes back here after it', async () => {
      stubApi();
      renderAt('/hikes/new');
      const notice = await screen.findByText(/to register a hike\./);
      const link = within(notice).getByRole('link', { name: TEXT.signIn });
      expect(link).toHaveAttribute('href', '/login?next=%2Fhikes%2Fnew');
      expect(screen.getByRole('heading', { name: TEXT.title })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: TEXT.submit })).not.toBeInTheDocument();
    });

    it('tells a staff member the page is for hikers, without loading the hikes', async () => {
      const fetchMock = stubApi({ '/api/auth/me': staffSession });
      renderAt('/hikes/new');
      expect(await screen.findByText(TEXT.staffOnly)).toBeInTheDocument();
      expect(fetchMock.mock.calls.some(([url]) => url === PREDEFINED_URL)).toBe(false);
    });

    it('shows the form to a hiker', async () => {
      stub();
      await openPage();
      expect(screen.getByLabelText(TEXT.destination)).toHaveValue('');
      expect(screen.getByLabelText(TEXT.route)).toHaveValue('');
    });
  });

  describe('predefined hikes', () => {
    it('lists the hut hikes and fills the form with the chosen one', async () => {
      stub();
      await openPage();
      const option = await screen.findByRole('button', { name: /Monte Vettore/ });
      expect(option).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(option);

      expect(option).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByLabelText(TEXT.destination)).toHaveValue(vettore.destination);
      expect(screen.getByLabelText(TEXT.route)).toHaveValue(vettore.route);
      expect(screen.getByLabelText('Passage point 1')).toHaveValue('Forca di Presta');
      expect(screen.getByLabelText('Passage point 2')).toHaveValue('Rifugio Tito Zilioli');
    });

    it('starts from scratch again, emptying what the hike filled', async () => {
      stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fireEvent.click(screen.getByRole('button', { name: TEXT.scratch }));

      expect(screen.getByLabelText(TEXT.destination)).toHaveValue('');
      expect(screen.queryByLabelText('Passage point 1')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Monte Vettore/ })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });

    it('hides the section when the hut has no predefined hikes', async () => {
      stub({ [PREDEFINED_URL]: () => json([]) });
      await openPage();
      await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
      expect(screen.queryByText(TEXT.presets)).not.toBeInTheDocument();
    });

    it('still lets the hiker write a hike when the list cannot be loaded', async () => {
      stub({ [PREDEFINED_URL]: () => json({ message: 'boom' }, 500) });
      await openPage();
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.failed);
      expect(screen.getByLabelText(TEXT.destination)).toBeEnabled();
    });
  });

  describe('client validation', () => {
    it('marks every required field and sends nothing', async () => {
      const fetchMock = stub();
      await openPage();
      submit();

      expect(screen.getByText(TEXT.destinationRequired)).toBeInTheDocument();
      expect(screen.getByText(TEXT.routeRequired)).toBeInTheDocument();
      expect(screen.getByText(TEXT.departureDateRequired)).toBeInTheDocument();
      expect(screen.getByText(TEXT.departureTimeRequired)).toBeInTheDocument();
      expect(screen.getByText(TEXT.returnDateRequired)).toBeInTheDocument();
      expect(screen.getByText(TEXT.returnTimeRequired)).toBeInTheDocument();
      expect(screen.getByLabelText(TEXT.destination)).toHaveAttribute('aria-invalid', 'true');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses only spaces in the destination and the route', async () => {
      stub();
      await openPage();
      type(TEXT.destination, '   ');
      type(TEXT.route, '  ');
      fillWhen();
      submit();
      expect(screen.getByText(TEXT.destinationRequired)).toBeInTheDocument();
      expect(screen.getByText(TEXT.routeRequired)).toBeInTheDocument();
    });

    it('refuses a return that is not after the departure', async () => {
      const fetchMock = stub();
      await openPage();
      type(TEXT.destination, 'Monte Vettore');
      type(TEXT.route, 'From Forca di Presta');
      fillWhen({ departureTime: '08:00', returnTime: '08:00' });
      submit();
      expect(screen.getByText(TEXT.returnBeforeDeparture)).toBeInTheDocument();
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses a departure that has already come today', async () => {
      const fetchMock = stub();
      await openPage();
      type(TEXT.destination, 'Monte Vettore');
      type(TEXT.route, 'From Forca di Presta');
      fillWhen({ departureDay: 'Thu 26 Nov', departureTime: '10:00', returnTime: '17:00' });
      submit();
      expect(screen.getByText(TEXT.departurePast)).toBeInTheDocument();
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('accepts a departure one minute in the future', async () => {
      const fetchMock = stub();
      await openPage();
      type(TEXT.destination, 'Monte Vettore');
      type(TEXT.route, 'From Forca di Presta');
      fillWhen({ departureDay: 'Thu 26 Nov', departureTime: '10:01', returnTime: '17:00' });
      submit();
      await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
    });

    it('asks to fill or remove an empty passage point', async () => {
      const fetchMock = stub();
      await openPage();
      type(TEXT.destination, 'Monte Vettore');
      type(TEXT.route, 'From Forca di Presta');
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      fillWhen();
      submit();
      expect(screen.getByText(TEXT.pointEmpty)).toBeInTheDocument();
      expect(screen.getByLabelText('Passage point 1')).toHaveAttribute('aria-invalid', 'true');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('stops adding passage points at ten', async () => {
      stub();
      await openPage();
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      for (let i = 0; i < 9; i += 1) {
        fireEvent.click(screen.getByRole('button', { name: TEXT.addAnotherPoint }));
      }
      expect(screen.getByLabelText('Passage point 10')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: TEXT.addAnotherPoint })).toBeDisabled();
    });

    it('removes a passage point and renumbers the others', async () => {
      stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      removePoint(1);
      expect(screen.getByLabelText('Passage point 1')).toHaveValue('Rifugio Tito Zilioli');
      expect(screen.queryByLabelText('Passage point 2')).not.toBeInTheDocument();
    });
    it('offers to undo the removal of a passage point, back in its place', async () => {
      stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      removePoint(1);
      expect(screen.getByRole('status')).toHaveTextContent(TEXT.pointRemoved);

      fireEvent.click(screen.getByRole('button', { name: TEXT.undo }));

      expect(screen.getByLabelText('Passage point 1')).toHaveValue('Forca di Presta');
      expect(screen.getByLabelText('Passage point 2')).toHaveValue('Rifugio Tito Zilioli');
      expect(screen.queryByRole('button', { name: TEXT.undo })).not.toBeInTheDocument();
    });

    it('closes the undo toast when the form is emptied after a registration', async () => {
      stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      removePoint(2);
      expect(screen.getByRole('button', { name: TEXT.undo })).toBeInTheDocument();
      fillWhen();
      submit();
      expect(await screen.findByText(TEXT.registered)).toBeVisible();
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: TEXT.undo })).not.toBeInTheDocument(),
      );
    });

    it('refuses a destination one character over the limit and sends nothing', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere('a'.repeat(MAX_HIKE_DESTINATION_LENGTH + 1));
      fillWhen();
      submit();
      expect(screen.getByText(TEXT.destinationTooLong)).toBeInTheDocument();
      expect(screen.getByLabelText(TEXT.destination)).toHaveAttribute('aria-invalid', 'true');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses a route one character over the limit and sends nothing', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere('Monte Vettore', 'r'.repeat(MAX_HIKE_ROUTE_LENGTH + 1));
      fillWhen();
      submit();
      expect(screen.getByText(TEXT.routeTooLong)).toBeInTheDocument();
      expect(screen.getByLabelText(TEXT.route)).toHaveAttribute('aria-invalid', 'true');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses a passage point one character over the limit and sends nothing', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      type('Passage point 1', 'p'.repeat(MAX_HIKE_PASSAGE_POINT_LENGTH + 1));
      fillWhen();
      submit();
      expect(screen.getByText(TEXT.pointTooLong)).toBeInTheDocument();
      expect(screen.getByLabelText('Passage point 1')).toHaveAttribute('aria-invalid', 'true');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('accepts destination, route and passage point exactly at their limits', async () => {
      const fetchMock = stub();
      await openPage();
      const destination = 'a'.repeat(MAX_HIKE_DESTINATION_LENGTH);
      const route = 'r'.repeat(MAX_HIKE_ROUTE_LENGTH);
      const point = 'p'.repeat(MAX_HIKE_PASSAGE_POINT_LENGTH);
      fillWhere(destination, route);
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      type('Passage point 1', point);
      fillWhen();
      submit();
      await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
      expect(sentBody(fetchMock, HIKES_URL)).toMatchObject({
        destination,
        route,
        passagePoints: [point],
      });
    });

    it('moves the return date forward when the departure is moved after it', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      pickDate(TEXT.departureDate, 'Fri 27 Nov');
      pickDate(TEXT.returnDate, 'Sat 28 Nov');
      pickDate(TEXT.departureDate, 'Sun 29 Nov');
      type(TEXT.departureTime, '08:00');
      type(TEXT.returnTime, '17:00');
      submit();
      await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
      expect(sentBody(fetchMock, HIKES_URL)).toMatchObject({
        departureDate: '2026-11-29',
        returnDate: '2026-11-29',
      });
    });

    it('keeps a later return date when the departure is moved before it', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      pickDate(TEXT.departureDate, 'Fri 27 Nov');
      pickDate(TEXT.returnDate, 'Sun 29 Nov');
      pickDate(TEXT.departureDate, 'Sat 28 Nov');
      type(TEXT.departureTime, '08:00');
      type(TEXT.returnTime, '17:00');
      submit();
      await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
      expect(sentBody(fetchMock, HIKES_URL)).toMatchObject({
        departureDate: '2026-11-28',
        returnDate: '2026-11-29',
      });
    });
  });

  describe('passage points', () => {
    it('sends the passage points typed by hand, trimmed, in their order', async () => {
      const fetchMock = stub();
      await openPage();
      fillWhere();
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      type('Passage point 1', ' Viso Mozzo ');
      fireEvent.click(screen.getByRole('button', { name: TEXT.addAnotherPoint }));
      type('Passage point 2', 'Lago Chiaretto');
      fillWhen();
      submit();
      await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
      expect(sentBody(fetchMock, HIKES_URL)).toMatchObject({
        passagePoints: ['Viso Mozzo', 'Lago Chiaretto'],
      });
    });

    it('changes only the edited passage point of a predefined hike', async () => {
      const fetchMock = stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      type('Passage point 2', 'Rifugio Zilioli');
      expect(screen.getByLabelText('Passage point 1')).toHaveValue('Forca di Presta');
      fillWhen();
      submit();
      await waitFor(() => expect(posts(fetchMock)).toHaveLength(1));
      expect(sentBody(fetchMock, HIKES_URL)).toMatchObject({
        passagePoints: ['Forca di Presta', 'Rifugio Zilioli'],
        predefinedHikeId: vettore.id,
      });
    });

    it('puts the focus on the passage point just added', async () => {
      stub();
      await openPage();
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      expect(screen.getByLabelText('Passage point 1')).toHaveFocus();
    });
  });

  describe('recap', () => {
    it('shows how long a day hike keeps the hiker away, in hours and minutes', async () => {
      stub();
      await openPage();
      fillWhen({ departureTime: '08:00', returnTime: '10:30' });
      expect(awayFor()).toHaveTextContent('2 h 30 min');
    });

    it('leaves out the minutes of a hike that lasts whole hours', async () => {
      stub();
      await openPage();
      fillWhen({ departureTime: '08:00', returnTime: '17:00' });
      expect(awayFor()).toHaveTextContent(/^Away for9 h$/);
    });

    it('counts the days of a hike that ends on a later day', async () => {
      stub();
      await openPage();
      fillWhen({ departureTime: '08:00', returnDay: 'Sat 28 Nov', returnTime: '12:00' });
      expect(awayFor()).toHaveTextContent('1 day 4 h');
    });

    it('uses the plural for two days or more', async () => {
      stub();
      await openPage();
      fillWhen({ departureTime: '08:00', returnDay: 'Sun 29 Nov', returnTime: '08:15' });
      expect(awayFor()).toHaveTextContent('2 days 15 min');
    });

    it('leaves out the duration while the return is not after the departure', async () => {
      stub();
      await openPage();
      fillWhen({ departureTime: '08:00', returnTime: '08:00' });
      expect(awayFor()).toBeNull();
    });

    it('leaves out the duration until both times are complete', async () => {
      stub();
      await openPage();
      fillWhen({ departureTime: '08:00', returnTime: '' });
      expect(awayFor()).toBeNull();
    });
  });

  describe('registration', () => {
    it('sends the hike started from a predefined one and confirms it with a toast', async () => {
      const fetchMock = stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      // The return date follows the departure date.
      fillWhen({ departureTime: '800' });
      submit();

      expect(await screen.findByRole('status')).toHaveTextContent(TEXT.registered);
      expect(sentBody(fetchMock, HIKES_URL)).toEqual({
        destination: vettore.destination,
        route: vettore.route,
        passagePoints: vettore.passagePoints,
        departureDate: '2026-11-27',
        departureTime: '08:00',
        returnDate: '2026-11-27',
        returnTime: '17:00',
        predefinedHikeId: vettore.id,
      });
    });

    it('sends a hike written by hand, trimmed, without a predefined hike', async () => {
      const fetchMock = stub({
        [HIKES_URL]: () =>
          json(
            registered({ passagePoints: [], predefinedHikeId: null, returnDate: '2026-11-28' }),
            201,
          ),
      });
      await openPage();
      type(TEXT.destination, '  Monte Sibilla ');
      type(TEXT.route, 'From Montemonaco');
      fillWhen({ returnDay: 'Sat 28 Nov', returnTime: '12:00' });
      submit();

      await screen.findByText(/Hike registered/);
      expect(sentBody(fetchMock, HIKES_URL)).toEqual({
        destination: 'Monte Sibilla',
        route: 'From Montemonaco',
        passagePoints: [],
        departureDate: '2026-11-27',
        departureTime: '08:00',
        returnDate: '2026-11-28',
        returnTime: '12:00',
      });
    });

    it('empties the form after the registration', async () => {
      stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();
      await screen.findByText(TEXT.registered);

      expect(screen.getByLabelText(TEXT.destination)).toHaveValue('');
      expect(screen.getByRole('button', { name: /Monte Vettore/ })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });

    it('leads from the toast to the hikes in the personal area', async () => {
      stub({ '/api/hikes/mine': () => json([registered()]) });
      const router = renderAt('/hikes/new');
      await screen.findByRole('button', { name: TEXT.submit });
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();
      fireEvent.click(await screen.findByRole('button', { name: TEXT.viewMine }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/hikes'));
      expect(await screen.findByRole('heading', { name: 'My hikes' })).toBeVisible();
    });

    it('shows the overlap explained by the API next to the form', async () => {
      stub({ [HIKES_URL]: () => json({ message: TEXT.overlap }, 409) });
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.overlap);
      expect(screen.queryByText(/Hike registered/)).not.toBeInTheDocument();
    });

    it('shows the message of a predefined hike that no longer exists (404)', async () => {
      stub({ [HIKES_URL]: () => json({ message: TEXT.predefinedGone }, 404) });
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.predefinedGone);
      expect(screen.getByLabelText(TEXT.destination)).toHaveValue('Monte Vettore');
    });

    it('passes through a departure refused by the hut clock (422)', async () => {
      stub({ [HIKES_URL]: () => json({ message: TEXT.departurePast }, 422) });
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.departurePast);
    });

    it('offers to sign in again when the session has expired', async () => {
      stub({ [HIKES_URL]: () => json({ message: 'Not authenticated' }, 401) });
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(TEXT.sessionExpired);
      expect(within(alert).getByRole('link', { name: 'sign in' })).toHaveAttribute(
        'href',
        '/login?next=%2Fhikes%2Fnew',
      );
    });

    it('shows a generic message for an unexpected error', async () => {
      stub({ [HIKES_URL]: () => json({ message: 'Internal' }, 500) });
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.failed);
    });
  });

  describe('removing a passage point asks first', () => {
    it('names the place in the question and keeps it with Keep, Escape or the backdrop', async () => {
      stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      const remove = () =>
        fireEvent.click(screen.getByRole('button', { name: 'Remove passage point 1' }));

      remove();
      expect(removeQuestion()).toHaveAccessibleDescription(
        'Forca di Presta will be removed from the hike.',
      );
      expect(within(removeQuestion()).getByRole('button', { name: TEXT.keepPoint })).toHaveFocus();
      fireEvent.click(within(removeQuestion()).getByRole('button', { name: TEXT.keepPoint }));
      remove();
      fireEvent.keyDown(document, { key: 'Escape' });
      remove();
      fireEvent.click(removeQuestion().parentElement!);

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Passage point 1')).toHaveValue('Forca di Presta');
      expect(screen.getByLabelText('Passage point 2')).toHaveValue('Rifugio Tito Zilioli');
      expect(screen.queryByText(TEXT.pointRemoved)).not.toBeInTheDocument();
    });

    it('names an empty row by its number', async () => {
      stub();
      await openPage();
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      fireEvent.click(screen.getByRole('button', { name: 'Remove passage point 1' }));

      expect(removeQuestion()).toHaveAccessibleDescription(
        'Passage point 1 will be removed from the hike.',
      );
      fireEvent.click(within(removeQuestion()).getByRole('button', { name: TEXT.remove }));
      expect(screen.queryByLabelText('Passage point 1')).not.toBeInTheDocument();
    });
  });

  describe('fields to fix, under the button', () => {
    it('says so only after Register the hike, and brings the first field into focus', async () => {
      const fetchMock = stub();
      await openPage();
      expect(screen.queryByText(TEXT.fixFields)).not.toBeInTheDocument();

      submit();

      const line = screen.getByText(TEXT.fixFields);
      expect(line).toHaveAttribute('role', 'alert');
      // Under the button, not above it.
      expect(
        screen.getByRole('button', { name: TEXT.submit }).compareDocumentPosition(line) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      await waitFor(() => expect(screen.getByLabelText(TEXT.destination)).toHaveFocus());
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('does not appear when a popular hike is chosen on a fresh form', async () => {
      stub();
      await openPage();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      expect(screen.queryByText(TEXT.fixFields)).not.toBeInTheDocument();
    });

    it('stays while other fields still need a fix after a popular hike is chosen', async () => {
      stub();
      await openPage();
      submit();
      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));

      expect(screen.queryByText(TEXT.destinationRequired)).not.toBeInTheDocument();
      expect(screen.getByText(TEXT.departureDateRequired)).toBeInTheDocument();
      expect(screen.getByText(TEXT.fixFields)).toBeInTheDocument();
    });

    it('focuses the return time when the return is not after the departure', async () => {
      stub();
      await openPage();
      fillWhere();
      fillWhen({ departureTime: '17:00', returnTime: '08:00' });
      submit();

      expect(screen.getByText(TEXT.returnBeforeDeparture)).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText(TEXT.returnTime)).toHaveFocus());
    });

    it('focuses an empty passage point before the dates', async () => {
      stub();
      await openPage();
      fillWhere();
      fireEvent.click(screen.getByRole('button', { name: TEXT.addPoint }));
      submit();

      await waitFor(() => expect(screen.getByLabelText('Passage point 1')).toHaveFocus());
    });

    it('goes away once the form is right', async () => {
      stub();
      await openPage();
      submit();
      expect(screen.getByText(TEXT.fixFields)).toBeInTheDocument();

      fireEvent.click(await screen.findByRole('button', { name: /Monte Vettore/ }));
      fillWhen();
      submit();

      expect(await screen.findByText(TEXT.registered)).toBeVisible();
      expect(screen.queryByText(TEXT.fixFields)).not.toBeInTheDocument();
    });
  });
});

// MH-23: the hiker may say how many they are and who the others are (R1, R2), both optional.
describe('RegisterHikePage (MH-23)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Thursday 26 November 2026, 10:00 local time.
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const size = () => screen.getByLabelText(TEXT.size);
  const memberFirstName = (n: number) => screen.getByLabelText(`Member ${n} first name`);
  const memberLastName = (n: number) => screen.getByLabelText(`Member ${n} last name`);
  const memberPhone = (n: number) => screen.getByLabelText(`Member ${n} phone`);
  const addSize = () => fireEvent.click(screen.getByRole('button', { name: TEXT.addSize }));
  const more = (times = 1) => {
    for (let i = 0; i < times; i++)
      fireEvent.click(screen.getByRole('button', { name: TEXT.more }));
  };
  // A new row, with the details given typed in: a member is a first name, a last name and an
  // optional phone.
  function addMember(firstName = '', lastName = '', phone = '') {
    fireEvent.click(screen.getByRole('button', { name: /^Add (a|another) member$/ }));
    const n = screen.getAllByLabelText(/^Member \d+ first name$/).length;
    if (firstName) fireEvent.change(memberFirstName(n), { target: { value: firstName } });
    if (lastName) fireEvent.change(memberLastName(n), { target: { value: lastName } });
    if (phone) fireEvent.change(memberPhone(n), { target: { value: phone } });
  }
  // The "Party" row of the recap, or null when the recap leaves it out.
  // A row of the recap ("Party size", "Party members"), or null when the recap leaves it out.
  const recapRow = (label: string): HTMLElement | null =>
    screen.queryByText(label, { selector: 'dt' })?.closest('div') ?? null;
  const sizeRecap = () => recapRow(TEXT.sizeRecap);
  const membersRecap = () => recapRow(TEXT.membersRecap);
  // The members listed in the recap, one line each.
  const recapMembers = () =>
    within(membersRecap()!)
      .getAllByRole('listitem')
      .map((li) => li.textContent);

  async function openFilled() {
    const fetchMock = stub();
    await openPage();
    fillWhere('Monte Vettore', 'From Forca di Presta');
    fillWhen();
    return fetchMock;
  }

  describe('who is coming (R1)', () => {
    it('starts with the party size not specified and no members', async () => {
      stub();
      await openPage();
      const section = within(screen.getByRole('region', { name: TEXT.party }));
      expect(section.getByText(TEXT.sizeNotGiven)).toBeInTheDocument();
      expect(section.getByRole('button', { name: TEXT.addSize })).toBeInTheDocument();
      expect(section.getByRole('button', { name: TEXT.addMember })).toBeEnabled();
      expect(screen.queryByLabelText(TEXT.size)).not.toBeInTheDocument();
      expect(sizeRecap()).toBeNull();
      expect(membersRecap()).toBeNull();
    });

    it('shows the stepper at 1, the hiker, and moves the focus to it', async () => {
      stub();
      await openPage();
      addSize();

      expect(size()).toHaveValue('1');
      expect(screen.getByText(TEXT.sizeHint)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: TEXT.fewer })).toBeDisabled();
      await waitFor(() => expect(screen.getByRole('button', { name: TEXT.more })).toHaveFocus());
      expect(screen.queryByRole('button', { name: TEXT.addSize })).not.toBeInTheDocument();
    });

    it('clears the size back to not specified, with the focus on Add the party size', async () => {
      stub();
      await openPage();
      addSize();
      more(2);

      fireEvent.click(screen.getByRole('button', { name: TEXT.clearSize }));

      expect(screen.queryByLabelText(TEXT.size)).not.toBeInTheDocument();
      expect(screen.getByText(TEXT.sizeNotGiven)).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('button', { name: TEXT.addSize })).toHaveFocus());
    });

    it('offers to clear the size with a red removal button, next to the stepper', async () => {
      stub();
      await openPage();
      addSize();

      const remove = screen.getByRole('button', { name: TEXT.clearSize });
      expect(remove).toHaveClass('pill--remove');
      expect(remove).toHaveAttribute('type', 'button');
      // It comes after the + button, so it is read and reached after the counter.
      const more = screen.getByRole('button', { name: TEXT.more });
      expect(more.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it(`stops the size at ${MAX_HIKE_PARTY_SIZE}`, async () => {
      stub();
      await openPage();
      addSize();
      more(MAX_HIKE_PARTY_SIZE - 1);

      expect(size()).toHaveValue(String(MAX_HIKE_PARTY_SIZE));
      expect(screen.getByRole('button', { name: TEXT.more })).toBeDisabled();
    });

    it('lets the size be typed, kept between the members plus the hiker and the maximum', async () => {
      stub();
      await openPage();
      addMember('Marco', 'Bianchi');
      addMember('Luca', 'Verdi');
      addSize();
      expect(size()).toHaveValue('3');

      fireEvent.change(size(), { target: { value: '12' } });
      expect(size()).toHaveValue('12');
      fireEvent.change(size(), { target: { value: '99' } });
      expect(size()).toHaveValue(String(MAX_HIKE_PARTY_SIZE));
      fireEvent.change(size(), { target: { value: '1' } });
      expect(size()).toHaveValue('3');
    });

    it('starts the size from the members already given, plus the hiker', async () => {
      stub();
      await openPage();
      addMember('Marco', 'Bianchi');
      addMember('Luca', 'Verdi');

      addSize();

      expect(size()).toHaveValue('3');
      // Fewer people than the members given is not possible.
      expect(screen.getByRole('button', { name: TEXT.fewer })).toBeDisabled();
    });
  });

  describe('party members (R2)', () => {
    it('raises the party size with each member added beyond it', async () => {
      stub();
      await openPage();
      addSize();
      expect(size()).toHaveValue('1');

      addMember('Marco', 'Bianchi');
      expect(size()).toHaveValue('2');
      addMember('Luca', 'Verdi');
      expect(size()).toHaveValue('3');
      expect(screen.getByRole('button', { name: TEXT.addAnotherMember })).toBeEnabled();
    });

    it('keeps the size when there is room for the member, and leaves it unspecified when not given', async () => {
      stub();
      await openPage();
      addMember('Marco', 'Bianchi');
      expect(screen.queryByLabelText(TEXT.size)).not.toBeInTheDocument();

      addSize();
      more(3);
      expect(size()).toHaveValue('5');
      addMember('Luca', 'Verdi');
      expect(size()).toHaveValue('5');
    });

    it('lowers the minimum of the size again when a member is removed', async () => {
      stub();
      await openPage();
      addMember('Marco', 'Bianchi');
      addSize();
      expect(screen.getByRole('button', { name: TEXT.fewer })).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: 'Remove member 1' }));
      const question = screen.getByRole('alertdialog', { name: TEXT.removeMemberTitle });
      fireEvent.click(within(question).getByRole('button', { name: TEXT.remove }));

      expect(screen.getByText(TEXT.memberRemoved)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: TEXT.fewer })).toBeEnabled();
    });
  });

  describe('recap and question', () => {
    it('shows the size and the members in the recap, one member per line with the phone', async () => {
      stub();
      await openPage();
      addSize();
      more(3);
      addMember('  Marco ', ' Bianchi ', ' +39 333 999 8888 ');
      addMember('Luca');
      addMember('', '', '3470001111');

      expect(sizeRecap()).toHaveTextContent(/^Party size4 people$/);
      // Trimmed; a member with no name typed yet is left out, even with a phone.
      expect(recapMembers()).toEqual(['Marco Bianchi+39 333 999 8888', 'Luca']);
      expect(within(membersRecap()!).getByText('+39 333 999 8888')).toHaveClass(
        'hike-summary__phone',
      );
    });

    it('uses the singular for a party of one', async () => {
      stub();
      await openPage();
      addSize();
      expect(sizeRecap()).toHaveTextContent(/^Party size1 person$/);
      expect(membersRecap()).toBeNull();
    });

    it('lists the members without a size', async () => {
      stub();
      await openPage();
      addMember('Luca', 'Verdi');
      expect(sizeRecap()).toBeNull();
      expect(recapMembers()).toEqual(['Luca Verdi']);
    });

    it('leaves the members out of the recap while no name is typed', async () => {
      stub();
      await openPage();
      addMember('', '', '3470001111');
      expect(membersRecap()).toBeNull();
    });

    it('names the party size in the question before registering', async () => {
      await openFilled();
      addSize();
      more(2);

      send();

      expect(within(confirmQuestion()).getByText(TEXT.confirmParty)).toBeInTheDocument();
    });

    it('leaves the party out of the question when the size is not given', async () => {
      await openFilled();
      addMember('Luca', 'Verdi');
      send();
      expect(within(confirmQuestion()).getByText(TEXT.confirmText)).toBeInTheDocument();
    });
  });

  describe('registration (R1, R2, R4)', () => {
    it('sends the size and the members, trimmed, with the phone only when typed', async () => {
      const fetchMock = await openFilled();
      addSize();
      more(2);
      addMember('  Marco ', ' Bianchi ');
      addMember('Luca', 'Verdi', ' +39 333 999 8888 ');
      submit();

      await screen.findByText(TEXT.registered);
      const body = sentBody(fetchMock, HIKES_URL) as Record<string, unknown>;
      expect(body.partySize).toBe(3);
      expect(body.partyMembers).toEqual([
        { firstName: 'Marco', lastName: 'Bianchi' },
        { firstName: 'Luca', lastName: 'Verdi', phone: '+39 333 999 8888' },
      ]);
    });

    it('sends the members without a size', async () => {
      const fetchMock = await openFilled();
      addMember('Luca', 'Verdi', '3470001111');
      submit();

      await screen.findByText(TEXT.registered);
      const body = sentBody(fetchMock, HIKES_URL) as Record<string, unknown>;
      expect(body.partyMembers).toEqual([
        { firstName: 'Luca', lastName: 'Verdi', phone: '3470001111' },
      ]);
      expect(body).not.toHaveProperty('partySize');
    });

    it('sends the size without members', async () => {
      const fetchMock = await openFilled();
      addSize();
      more();
      submit();

      await screen.findByText(TEXT.registered);
      const body = sentBody(fetchMock, HIKES_URL) as Record<string, unknown>;
      expect(body.partySize).toBe(2);
      expect(body).not.toHaveProperty('partyMembers');
    });

    it('sends neither field when the party is left out, or cleared', async () => {
      const fetchMock = await openFilled();
      addSize();
      more();
      fireEvent.click(screen.getByRole('button', { name: TEXT.clearSize }));
      submit();

      await screen.findByText(TEXT.registered);
      const body = sentBody(fetchMock, HIKES_URL) as Record<string, unknown>;
      expect(body).not.toHaveProperty('partySize');
      expect(body).not.toHaveProperty('partyMembers');
    });

    it('empties the party after the registration', async () => {
      await openFilled();
      addSize();
      more();
      addMember('Marco', 'Bianchi');
      submit();
      await screen.findByText(TEXT.registered);

      expect(screen.getByText(TEXT.sizeNotGiven)).toBeInTheDocument();
      expect(screen.queryByLabelText('Member 1 first name')).not.toBeInTheDocument();
    });

    it('keeps the party when the API refuses it (400), with a generic message', async () => {
      stub({ [HIKES_URL]: () => json({ message: 'Invalid data' }, 400) });
      await openPage();
      fillWhere();
      fillWhen();
      addMember('Marco', 'Bianchi');
      submit();

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.failed);
      expect(memberFirstName(1)).toHaveValue('Marco');
      expect(memberLastName(1)).toHaveValue('Bianchi');
    });
  });

  describe('client validation of the members', () => {
    it('asks for both names of an empty member, focuses the first name and sends nothing', async () => {
      const fetchMock = await openFilled();
      addMember();
      submit();

      expect(screen.getByText(TEXT.memberFirstNameEmpty)).toBeInTheDocument();
      expect(screen.getByText(TEXT.memberLastNameEmpty)).toBeInTheDocument();
      expect(memberFirstName(1)).toHaveAttribute('aria-invalid', 'true');
      expect(memberLastName(1)).toHaveAttribute('aria-invalid', 'true');
      expect(memberPhone(1)).not.toHaveAttribute('aria-invalid');
      expect(screen.getByText(TEXT.fixFields)).toBeInTheDocument();
      await waitFor(() => expect(memberFirstName(1)).toHaveFocus());
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('treats names with only spaces as missing', async () => {
      const fetchMock = await openFilled();
      addMember('   ', '  ');
      submit();
      expect(screen.getByText(TEXT.memberFirstNameEmpty)).toBeInTheDocument();
      expect(screen.getByText(TEXT.memberLastNameEmpty)).toBeInTheDocument();
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('asks for the last name when only the first name is given, and focuses it', async () => {
      const fetchMock = await openFilled();
      addMember('Marco');
      submit();

      expect(screen.getByText(TEXT.memberLastNameEmpty)).toBeInTheDocument();
      expect(screen.queryByText(TEXT.memberFirstNameEmpty)).not.toBeInTheDocument();
      expect(memberFirstName(1)).not.toHaveAttribute('aria-invalid');
      await waitFor(() => expect(memberLastName(1)).toHaveFocus());
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('asks for both names when only the phone is given', async () => {
      const fetchMock = await openFilled();
      addMember('', '', '3470001111');
      submit();

      expect(screen.getByText(TEXT.memberFirstNameEmpty)).toBeInTheDocument();
      expect(screen.getByText(TEXT.memberLastNameEmpty)).toBeInTheDocument();
      expect(memberPhone(1)).not.toHaveAttribute('aria-invalid');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses a phone that is not a phone number, next to the phone', async () => {
      const fetchMock = await openFilled();
      addMember('Marco', 'Bianchi', '12 34');
      submit();

      expect(screen.getByText(TEXT.memberPhone)).toBeInTheDocument();
      expect(memberPhone(1)).toHaveAttribute('aria-invalid', 'true');
      expect(memberFirstName(1)).not.toHaveAttribute('aria-invalid');
      expect(memberLastName(1)).not.toHaveAttribute('aria-invalid');
      await waitFor(() => expect(memberPhone(1)).toHaveFocus());
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses a first name without letters, next to the first name', async () => {
      const fetchMock = await openFilled();
      addMember('1234', 'Bianchi', '3470001111');
      submit();

      expect(screen.getByText(TEXT.memberName)).toBeInTheDocument();
      expect(memberFirstName(1)).toHaveAttribute('aria-invalid', 'true');
      expect(memberLastName(1)).not.toHaveAttribute('aria-invalid');
      await waitFor(() => expect(memberFirstName(1)).toHaveFocus());
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses a last name without letters, next to the last name', async () => {
      const fetchMock = await openFilled();
      addMember('Marco', '--');
      submit();

      expect(screen.getByText(TEXT.memberName)).toBeInTheDocument();
      expect(memberLastName(1)).toHaveAttribute('aria-invalid', 'true');
      await waitFor(() => expect(memberLastName(1)).toHaveFocus());
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('refuses a name one character over the limit', async () => {
      const fetchMock = await openFilled();
      addMember('Marco', 'a'.repeat(MAX_HIKE_MEMBER_NAME_LENGTH + 1));
      submit();
      expect(screen.getByText(TEXT.memberName)).toBeInTheDocument();
      expect(memberLastName(1)).toHaveAttribute('aria-invalid', 'true');
      expect(posts(fetchMock)).toHaveLength(0);
    });

    it('accepts both names at the limit', async () => {
      const fetchMock = await openFilled();
      const longest = 'a'.repeat(MAX_HIKE_MEMBER_NAME_LENGTH);
      addMember(longest, longest);
      submit();

      await screen.findByText(TEXT.registered);
      expect(posts(fetchMock)).toHaveLength(1);
    });

    it('marks every wrong member and focuses the first one', async () => {
      await openFilled();
      addMember('Marco', 'Bianchi');
      addMember('Luca', 'Verdi', 'abc');
      addMember();
      submit();

      expect(memberFirstName(1)).not.toHaveAttribute('aria-invalid');
      expect(memberPhone(2)).toHaveAttribute('aria-invalid', 'true');
      expect(memberFirstName(3)).toHaveAttribute('aria-invalid', 'true');
      expect(memberLastName(3)).toHaveAttribute('aria-invalid', 'true');
      await waitFor(() => expect(memberPhone(2)).toHaveFocus());
    });

    it('focuses the fields of the hike before the members', async () => {
      stub();
      await openPage();
      fillWhere('', 'From Forca di Presta');
      fillWhen();
      addMember();
      submit();

      expect(screen.getByText(TEXT.memberFirstNameEmpty)).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText(TEXT.destination)).toHaveFocus());
    });

    it('registers once the member is fixed, and the messages go away', async () => {
      const fetchMock = await openFilled();
      addMember();
      submit();
      expect(screen.getByText(TEXT.memberFirstNameEmpty)).toBeInTheDocument();

      fireEvent.change(memberFirstName(1), { target: { value: 'Luca' } });
      fireEvent.change(memberLastName(1), { target: { value: 'Verdi' } });
      submit();

      expect(await screen.findByText(TEXT.registered)).toBeVisible();
      expect(screen.queryByText(TEXT.memberFirstNameEmpty)).not.toBeInTheDocument();
      expect(screen.queryByText(TEXT.memberLastNameEmpty)).not.toBeInTheDocument();
      expect(posts(fetchMock)).toHaveLength(1);
    });

    it('stops asking for a fix once the wrong member is removed', async () => {
      await openFilled();
      addMember();
      submit();
      expect(screen.getByText(TEXT.fixFields)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Remove member 1' }));
      const question = screen.getByRole('alertdialog', { name: TEXT.removeMemberTitle });
      fireEvent.click(within(question).getByRole('button', { name: TEXT.remove }));

      expect(screen.queryByText(TEXT.fixFields)).not.toBeInTheDocument();
    });
  });
});
