import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FloorPlan, StaffReservation } from '@mountain-hut/shared';
import { routes } from '../router.tsx';

const TEXT = {
  backLink: 'Back to the time slots',
  loading: 'Loading the floor plan…',
  notFound: 'Slot not found',
  loadFailed: 'The floor plan could not be loaded. Please try again.',
  sessionExpired: 'The session has expired. Please sign in again.',
  staffOnly: 'This page is for the hut staff.',
  logInHint: /with a staff account to see the floor plan/,
  noTables: 'No tables yet: hikers cannot book this slot.',
  noBookings: 'Nobody has booked this slot yet.',
  assignment: 'Group assignment',
  showAll: 'Show all groups',
  hideAll: 'Hide all groups',
  change: 'Change reservation',
  started: 'The slot has already started.',
  people: 'Number of people',
  save: 'Save changes',
  updated: 'Reservation updated. The hiker will get an email.',
} as const;

const employeeUser = { id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' };
const wardenUser = { id: 3, email: 'warden@hut.test', role: 'WARDEN' };
const hikerUser = { id: 1, email: 'hiker@example.test', role: 'HIKER' };

const slot = { id: 5, date: '2026-11-14', startTime: '12:30', endTime: '13:30' };

// Three groups of the slot: Ferrari is split over two tables, Bianchi is pending.
const fullPlan: FloorPlan = {
  slot,
  tables: [
    {
      tableNumber: 1,
      capacity: 4,
      occupiedSeats: 4,
      freeSeats: 0,
      groups: [{ label: 'A', seats: 4 }],
    },
    {
      tableNumber: 2,
      capacity: 4,
      occupiedSeats: 2,
      freeSeats: 2,
      groups: [{ label: 'C', seats: 2 }],
    },
    {
      tableNumber: 4,
      capacity: 6,
      occupiedSeats: 6,
      freeSeats: 0,
      groups: [{ label: 'B', seats: 6 }],
    },
    {
      tableNumber: 5,
      capacity: 6,
      occupiedSeats: 2,
      freeSeats: 4,
      groups: [{ label: 'B', seats: 2 }],
    },
  ],
  groups: [
    {
      label: 'A',
      bookingId: 1,
      fullName: 'Rossi',
      partySize: 4,
      status: 'CONFIRMED',
      startTime: '12:30',
      endTime: '13:30',
      tables: [{ tableNumber: 1, seats: 4 }],
    },
    {
      label: 'B',
      bookingId: 2,
      fullName: 'Ferrari',
      partySize: 8,
      status: 'CONFIRMED',
      startTime: '12:30',
      endTime: '13:30',
      tables: [
        { tableNumber: 4, seats: 6 },
        { tableNumber: 5, seats: 2 },
      ],
    },
    {
      label: 'C',
      bookingId: 3,
      fullName: 'Bianchi',
      partySize: 2,
      status: 'PENDING',
      startTime: '12:30',
      endTime: '13:30',
      tables: [{ tableNumber: 2, seats: 2 }],
    },
  ],
  totals: { capacity: 20, occupiedSeats: 14, freeSeats: 6, confirmedGroups: 2, splitGroups: 1 },
};

const emptyPlan: FloorPlan = {
  slot,
  tables: [
    { tableNumber: 1, capacity: 4, occupiedSeats: 0, freeSeats: 4, groups: [] },
    { tableNumber: 2, capacity: 4, occupiedSeats: 0, freeSeats: 4, groups: [] },
  ],
  groups: [],
  totals: { capacity: 8, occupiedSeats: 0, freeSeats: 8, confirmedGroups: 0, splitGroups: 0 },
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

interface MockApiOptions {
  user?: unknown;
  floor?: (id: string) => Response | Promise<Response>;
  // MH-13: the answer of GET and PATCH /api/staff/bookings/:id.
  booking?: () => Response;
}

function stubApi({
  user = employeeUser,
  floor = () => json(fullPlan),
  booking,
}: MockApiOptions = {}) {
  const fetchMock = vi.fn((url: string) => {
    if (url === '/api/auth/me') return Promise.resolve(user ? json(user) : json({}, 401));
    if (url === '/api/auth/refresh') return Promise.resolve(json({}, 401));
    const match = url.match(/^\/api\/slots\/(\d+)\/floor$/);
    if (match) return Promise.resolve(floor(match[1]!));
    if (booking && url.startsWith('/api/staff/bookings/')) return Promise.resolve(booking());
    return Promise.reject(new Error(`Unexpected request: ${url}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderFloorPage(
  entry: string | { pathname: string; state?: unknown } = '/staff/slots/5/floor',
) {
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const floorRequests = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes('/floor'));

const tableCard = (n: number) =>
  screen.getByRole('heading', { level: 3, name: `Table ${n}` }).closest('li') as HTMLElement;

describe('FloorPlanPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('who can see it', () => {
    it('prompts unauthenticated visitors to log in, without asking for the plan', async () => {
      const fetchMock = stubApi({ user: null });
      renderFloorPage();

      const hint = await screen.findByText(TEXT.logInHint, undefined, { timeout: 4000 });
      expect(within(hint).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
      expect(floorRequests(fetchMock)).toHaveLength(0);
    });

    it('forbids hikers, without asking for the plan', async () => {
      const fetchMock = stubApi({ user: hikerUser });
      renderFloorPage();

      expect(await screen.findByText(TEXT.staffOnly)).toBeInTheDocument();
      expect(screen.queryByLabelText('Tables of the slot')).not.toBeInTheDocument();
      expect(floorRequests(fetchMock)).toHaveLength(0);
    });

    it.each([
      ['an employee', employeeUser],
      ['a warden', wardenUser],
    ])('shows the plan to %s', async (_name, user) => {
      const fetchMock = stubApi({ user });
      renderFloorPage();

      expect(await screen.findByLabelText('Tables of the slot')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Floor plan' })).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith('/api/slots/5/floor', expect.anything());
    });
  });

  describe('states of the request', () => {
    it('shows a status while the plan is loading', async () => {
      stubApi({ floor: () => new Promise<Response>(() => {}) });
      renderFloorPage();

      expect(await screen.findByRole('status')).toHaveTextContent(TEXT.loading);
    });

    it('says the slot is not found on a 404', async () => {
      stubApi({ floor: () => json({ message: 'Slot not found' }, 404) });
      renderFloorPage('/staff/slots/99/floor');

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.notFound);
    });

    it('asks to sign in again when the session has expired', async () => {
      stubApi({ floor: () => json({ message: 'Unauthorized' }, 401) });
      renderFloorPage();

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
    });

    it('shows a generic error on a 500', async () => {
      stubApi({ floor: () => json({ message: 'boom' }, 500) });
      renderFloorPage();

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    });

    it.each(['abc', '0', '-3', '1.5', '2147483648'])(
      'says the slot is not found for the id "%s" in the URL, without asking the API',
      async (id) => {
        const fetchMock = stubApi();
        renderFloorPage(`/staff/slots/${id}/floor`);

        expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.notFound);
        expect(floorRequests(fetchMock)).toHaveLength(0);
      },
    );
  });

  describe('slots without tables or bookings', () => {
    it('says that a slot without tables cannot be booked', async () => {
      stubApi({
        floor: () =>
          json({
            ...emptyPlan,
            tables: [],
            totals: { ...emptyPlan.totals, capacity: 0, freeSeats: 0 },
          }),
      });
      renderFloorPage();

      expect(await screen.findByText(TEXT.noTables)).toBeInTheDocument();
      expect(screen.queryByLabelText('Tables of the slot')).not.toBeInTheDocument();
    });

    it('shows every seat free when nobody has booked', async () => {
      stubApi({ floor: () => json(emptyPlan) });
      renderFloorPage();

      expect(await screen.findByText(TEXT.noBookings)).toBeInTheDocument();
      expect(screen.getByText('2 tables · 0 / 8 seats taken')).toBeInTheDocument();
      expect(screen.queryAllByRole('button', { name: /^Group / })).toHaveLength(0);
      expect(screen.queryByRole('button', { name: TEXT.showAll })).not.toBeInTheDocument();
    });
  });

  describe('the plan', () => {
    it('shows the day and the time of the slot', async () => {
      stubApi();
      renderFloorPage();

      expect(await screen.findByText('Saturday 14 November')).toBeInTheDocument();
      expect(screen.getByText('12:30–13:30')).toBeInTheDocument();
    });

    it('shows no summary cards, only the plan', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Tables of the slot');

      expect(screen.queryByLabelText('Summary of the slot')).not.toBeInTheDocument();
      expect(screen.queryByText('confirmed groups')).not.toBeInTheDocument();
    });

    it('lists the tables by number with their seats', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Tables of the slot');

      const tables = screen.getAllByRole('heading', { level: 3, name: /^Table / });
      expect(tables.map((t) => t.textContent)).toEqual([
        'Table 1',
        'Table 2',
        'Table 4',
        'Table 5',
      ]);
      expect(within(tableCard(1)).getByText('full')).toBeInTheDocument();
      expect(within(tableCard(2)).getByText('2 / 4 taken')).toBeInTheDocument();
      expect(within(tableCard(5)).getByText('2 / 6 taken')).toBeInTheDocument();
    });

    it('says how many tables the slot has and how many seats are taken', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Tables of the slot');

      expect(screen.getByText('4 tables · 14 / 20 seats taken')).toBeInTheDocument();
    });

    it('shows a group on two tables with the same letter on both', async () => {
      stubApi();
      renderFloorPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Group F, Ferrari' }));

      const atTable4 = within(tableCard(4)).getAllByRole('button', {
        name: 'Group F, table 4, 6 seats',
      });
      const atTable5 = within(tableCard(5)).getAllByRole('button', {
        name: 'Group F, table 5, 2 seats',
      });
      expect(atTable4).toHaveLength(6);
      expect(atTable5).toHaveLength(2);
      for (const seat of [...atTable4, ...atTable5]) expect(seat).toHaveTextContent('F');
      expect(within(tableCard(5)).getByText('6 seats in total, 4 free')).toBeInTheDocument();
    });

    it('lists the groups of the slot, with their people and tables', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Groups of the slot');

      const ferrari = screen.getByRole('button', { name: 'Group F, Ferrari' });
      expect(ferrari).toHaveTextContent('Ferrari · 8 people');
      expect(ferrari).toHaveTextContent('T4 · 6 + T5 · 2');
      expect(ferrari).toHaveTextContent('on 2 tables');
      expect(screen.getByRole('button', { name: 'Group R, Rossi' })).toHaveTextContent(
        'Rossi · 4 people',
      );
      expect(screen.getByText('3 groups · 14 guests')).toBeInTheDocument();
    });

    it('marks a pending group, which holds seats but is not a confirmed group', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Groups of the slot');

      expect(screen.getByRole('button', { name: 'Group B, Bianchi' })).toHaveTextContent('pending');
      expect(screen.getByRole('button', { name: 'Group R, Rossi' })).not.toHaveTextContent(
        'pending',
      );
      expect(within(tableCard(2)).getAllByRole('button', { name: /^Group B/ })).toHaveLength(2);
    });
  });

  describe('showing all the groups', () => {
    it('colours every group of the slot, and hides them again', async () => {
      stubApi();
      renderFloorPage();
      const toggle = await screen.findByRole('button', { name: TEXT.showAll });
      expect(toggle).toHaveAttribute('aria-pressed', 'false');
      expect(document.querySelectorAll('.floor-seat--taken')).toHaveLength(0);

      fireEvent.click(toggle);

      expect(screen.getByRole('button', { name: TEXT.hideAll })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(document.querySelectorAll('.floor-seat--taken')).toHaveLength(14);

      fireEvent.click(screen.getByRole('button', { name: TEXT.hideAll }));
      expect(document.querySelectorAll('.floor-seat--taken')).toHaveLength(0);
    });

    it('stops showing all the groups when one is selected', async () => {
      stubApi();
      renderFloorPage();
      fireEvent.click(await screen.findByRole('button', { name: TEXT.showAll }));
      fireEvent.click(screen.getByRole('button', { name: 'Group R, Rossi' }));

      expect(screen.getByRole('button', { name: TEXT.showAll })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      expect(document.querySelectorAll('.floor-seat--taken')).toHaveLength(4);
    });
  });

  describe('selecting a group', () => {
    it('highlights all its tables when its row is selected', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Groups of the slot');

      const row = screen.getByRole('button', { name: 'Group F, Ferrari' });
      expect(row).toHaveAttribute('aria-pressed', 'false');
      expect(screen.queryByText(TEXT.assignment)).not.toBeInTheDocument();

      fireEvent.click(row);

      expect(row).toHaveAttribute('aria-pressed', 'true');
      expect(tableCard(4)).toHaveClass('floor-table--selected');
      expect(tableCard(5)).toHaveClass('floor-table--selected');
      expect(tableCard(1)).not.toHaveClass('floor-table--selected');
      expect(tableCard(2)).not.toHaveClass('floor-table--selected');
      for (const seat of screen.getAllByRole('button', { name: /^Group F, table/ })) {
        expect(seat).toHaveAttribute('aria-pressed', 'true');
      }
      expect(screen.getByText(TEXT.assignment)).toBeInTheDocument();
      expect(screen.getByText('6 people')).toBeInTheDocument();
      expect(screen.getByText('2 people')).toBeInTheDocument();
    });

    it('selects the group of a seat that is clicked', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Tables of the slot');

      fireEvent.click(screen.getAllByRole('button', { name: 'Group R, table 1, 4 seats' })[0]!);

      expect(screen.getByRole('button', { name: 'Group R, Rossi' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(tableCard(1)).toHaveClass('floor-table--selected');
      expect(tableCard(4)).not.toHaveClass('floor-table--selected');
    });

    it('clears the selection when the same group is selected again', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Groups of the slot');

      const row = screen.getByRole('button', { name: 'Group F, Ferrari' });
      fireEvent.click(row);
      fireEvent.click(row);

      expect(row).toHaveAttribute('aria-pressed', 'false');
      expect(tableCard(4)).not.toHaveClass('floor-table--selected');
    });

    it('keeps the groups already selected when another one is selected', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Groups of the slot');

      fireEvent.click(screen.getByRole('button', { name: 'Group F, Ferrari' }));
      fireEvent.click(screen.getByRole('button', { name: 'Group R, Rossi' }));

      for (const name of ['Group F, Ferrari', 'Group R, Rossi']) {
        expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
      }
      expect(screen.getByRole('button', { name: 'Group B, Bianchi' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      for (const n of [1, 4, 5]) expect(tableCard(n)).toHaveClass('floor-table--selected');
      expect(tableCard(2)).not.toHaveClass('floor-table--selected');
      expect(document.querySelectorAll('.floor-seat--taken')).toHaveLength(12);
    });

    it('takes one group out of the selection and keeps the others', async () => {
      stubApi();
      renderFloorPage();
      await screen.findByLabelText('Groups of the slot');

      fireEvent.click(screen.getByRole('button', { name: 'Group F, Ferrari' }));
      fireEvent.click(screen.getByRole('button', { name: 'Group R, Rossi' }));
      fireEvent.click(screen.getByRole('button', { name: 'Group F, Ferrari' }));

      expect(screen.getByRole('button', { name: 'Group R, Rossi' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(tableCard(1)).toHaveClass('floor-table--selected');
      expect(tableCard(4)).not.toHaveClass('floor-table--selected');
    });
  });

  describe('changing a reservation (MH-13)', () => {
    // The slot is on 14 November 2026, 12:30.
    const setNow = (hours: number, minutes: number) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 10, 14, hours, minutes));
    };

    const ferrari: StaffReservation = {
      id: 2,
      slotId: 5,
      date: '2026-11-14',
      startTime: '12:30',
      endTime: '13:30',
      partySize: 8,
      status: 'CONFIRMED',
      requirements: [],
      tables: [
        { tableNumber: 4, assignedSeats: 6 },
        { tableNumber: 5, assignedSeats: 2 },
      ],
      hiker: { id: 9, fullName: 'Ferrari', email: 'ferrari@example.test', phone: null },
    };

    async function openFerrari() {
      fireEvent.click(await screen.findByRole('button', { name: 'Group F, Ferrari' }));
      return screen.getByRole('button', { name: TEXT.change });
    }

    it('opens the reservation of the group, up to the free seats plus its own', async () => {
      setNow(12, 29);
      const fetchMock = stubApi({ booking: () => json(ferrari) });
      renderFloorPage();
      fireEvent.click(await openFerrari());

      const dialog = await screen.findByRole('dialog', { name: TEXT.change });
      expect(await within(dialog).findByText('Up to 14 in this slot')).toBeInTheDocument();
      expect(within(dialog).getByRole('textbox', { name: TEXT.people })).toHaveValue('8');
      expect(fetchMock).toHaveBeenCalledWith('/api/staff/bookings/2', expect.anything());
    });

    it('closes the dialog and reloads the plan after the change', async () => {
      setNow(12, 0);
      const fetchMock = stubApi({ booking: () => json(ferrari) });
      renderFloorPage();
      fireEvent.click(await openFerrari());
      fireEvent.change(await screen.findByRole('textbox', { name: TEXT.people }), {
        target: { value: '9' },
      });
      fireEvent.click(screen.getByRole('button', { name: TEXT.save }));

      expect(await screen.findByText(TEXT.updated)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(floorRequests(fetchMock)).toHaveLength(2));
    });

    it('closes the dialog without reloading when nothing is changed', async () => {
      setNow(12, 0);
      const fetchMock = stubApi({ booking: () => json(ferrari) });
      renderFloorPage();
      fireEvent.click(await openFerrari());
      await screen.findByRole('textbox', { name: TEXT.people });
      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(floorRequests(fetchMock)).toHaveLength(1);
    });

    it('cannot change a reservation from the start of the slot on, and says why', async () => {
      setNow(12, 30);
      stubApi();
      renderFloorPage();

      expect(await openFerrari()).toBeDisabled();
      expect(screen.getByText(TEXT.started)).toBeInTheDocument();
    });
  });

  describe('going back', () => {
    it('goes back to the time slots', async () => {
      stubApi();
      renderFloorPage();

      expect(await screen.findByRole('link', { name: TEXT.backLink })).toHaveAttribute(
        'href',
        '/staff/slots',
      );
    });

    it('goes back to the day the staff came from', async () => {
      stubApi();
      renderFloorPage({ pathname: '/staff/slots/5/floor', state: { date: '2026-11-14' } });

      expect(await screen.findByRole('link', { name: TEXT.backLink })).toHaveAttribute(
        'href',
        '/staff/slots?date=2026-11-14',
      );
    });

    it.each(['2026-02-31', 'tomorrow', 20261114])(
      'ignores the day %s, which is not a date',
      async (date) => {
        stubApi();
        renderFloorPage({ pathname: '/staff/slots/5/floor', state: { date } });

        expect(await screen.findByRole('link', { name: TEXT.backLink })).toHaveAttribute(
          'href',
          '/staff/slots',
        );
      },
    );
  });

  it('uses singular labels when a slot has one group with one guest', async () => {
    const singleGroupPlan: FloorPlan = {
      slot,
      tables: [
        {
          tableNumber: 1,
          capacity: 4,
          occupiedSeats: 1,
          freeSeats: 3,
          groups: [{ label: 'A', seats: 1 }],
        },
      ],
      groups: [
        {
          label: 'A',
          bookingId: 1,
          fullName: 'Rossi',
          partySize: 1,
          status: 'CONFIRMED',
          startTime: '12:30',
          endTime: '13:30',
          tables: [{ tableNumber: 1, seats: 1 }],
        },
      ],
      totals: { capacity: 4, occupiedSeats: 1, freeSeats: 3, confirmedGroups: 1, splitGroups: 0 },
    };
    stubApi({ floor: () => json(singleGroupPlan) });
    renderFloorPage();

    expect(await screen.findByText('1 group · 1 guest')).toBeVisible();
  });
});
