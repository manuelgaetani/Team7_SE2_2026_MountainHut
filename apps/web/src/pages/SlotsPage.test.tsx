import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FloorPlan, SlotDetails } from '@mountain-hut/shared';
import { chooseDate, shownDate } from '../test/dates.ts';
import { routes } from '../router.tsx';

const employeeUser = { id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' };
const wardenUser = { id: 3, email: 'warden@hut.test', role: 'WARDEN' };
const hikerUser = { id: 1, email: 'hiker@example.test', role: 'HIKER' };

const slotWithTables: SlotDetails = {
  id: 1,
  date: '2026-11-04',
  startTime: '12:00',
  endTime: '13:00',
  tables: [
    { tableNumber: 1, seats: 4 },
    { tableNumber: 2, seats: 2 },
  ],
  totalSeats: 6,
};

const emptySlot: SlotDetails = {
  id: 2,
  date: '2026-11-04',
  startTime: '19:30',
  endTime: '21:00',
  tables: [],
  totalSeats: 0,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

interface MockApiOptions {
  user?: unknown;
  schedule?: Record<string, SlotDetails[]>;
  postSlotHandler?: (body: unknown) => Response;
  putTablesHandler?: (id: string, body: unknown) => Response;
  floorHandler?: (id: string) => Response;
  // The floor plan never answers.
  floorPending?: boolean;
  // The read of the day fails with a 500.
  scheduleFails?: boolean;
}

function stubSlotsApi({
  user = employeeUser,
  schedule = { '2026-11-04': [slotWithTables, emptySlot] },
  postSlotHandler = (body) => json({ id: 99, ...(body as object), totalSeats: 6 }, 201),
  putTablesHandler = (id, body) =>
    json({ ...emptySlot, id: Number(id), ...(body as object), totalSeats: 4 }, 200),
  floorHandler = () => json({}, 500),
  floorPending = false,
  scheduleFails = false,
}: MockApiOptions = {}) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/auth/me') {
      return Promise.resolve(user ? json(user) : json({}, 401));
    }
    if (url === '/api/auth/refresh') {
      return Promise.resolve(json({}, 401));
    }
    if (url.startsWith('/api/slots/schedule')) {
      if (scheduleFails) return Promise.resolve(json({ message: 'Boom' }, 500));
      const parsedUrl = new URL(url, 'http://localhost');
      const date = parsedUrl.searchParams.get('date') ?? '2026-11-04';
      const daySlots = schedule[date] ?? [];
      return Promise.resolve(json(daySlots));
    }
    if (url === '/api/slots' && init?.method === 'POST') {
      const parsed = init.body ? JSON.parse(init.body as string) : {};
      return Promise.resolve(postSlotHandler(parsed));
    }
    const putMatch = url.match(/^\/api\/slots\/(\d+)\/tables$/);
    if (putMatch && init?.method === 'PUT') {
      const parsed = init.body ? JSON.parse(init.body as string) : {};
      return Promise.resolve(putTablesHandler(putMatch[1], parsed));
    }
    const floorMatch = url.match(/^\/api\/slots\/(\d+)\/floor$/);
    if (floorMatch && floorPending) return new Promise<Response>(() => {});
    if (floorMatch) return Promise.resolve(floorHandler(floorMatch[1]!));
    return Promise.reject(new Error(`Unexpected request: ${url}`));
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderSlotsPage(path = '/staff/slots') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('SlotsPage', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 10, 4, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('prompts unauthenticated visitors to log in', async () => {
    stubSlotsApi({ user: null });
    renderSlotsPage();

    const notice = await screen.findByText(
      /with a staff account to manage the time slots/,
      undefined,
      {
        timeout: 4000,
      },
    );
    expect(within(notice).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(screen.queryByLabelText('Day')).not.toBeInTheDocument();
  });

  it('forbids standard hikers without staff privileges', async () => {
    stubSlotsApi({ user: hikerUser });
    renderSlotsPage();

    expect(await screen.findByText('This page is for the hut staff.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Day')).not.toBeInTheDocument();
  });

  it('allows warden staff to view and manage slots', async () => {
    stubSlotsApi({ user: wardenUser });
    renderSlotsPage();

    expect(await screen.findByLabelText('Day')).toBeInTheDocument();
    expect(screen.getByText('Time slots and tables')).toBeInTheDocument();
  });

  it('says that the slots of the day could not be loaded', async () => {
    stubSlotsApi({ scheduleFails: true });
    renderSlotsPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The slots of this day could not be loaded. Please try again.',
    );
    expect(screen.queryByText(/Saving failed/)).not.toBeInTheDocument();
  });

  it('shows an empty schedule notice when no slots exist for the date', async () => {
    stubSlotsApi({ schedule: { '2026-11-04': [] } });
    renderSlotsPage();

    expect(await screen.findByText('No time slots on this day yet.')).toBeInTheDocument();
  });

  it('displays the slots of the day with tables, seat counts, and define tables action', async () => {
    stubSlotsApi();
    renderSlotsPage();

    expect(await screen.findByText('12:00–13:00')).toBeInTheDocument();
    expect(await screen.findByText('2 tables · 6 seats')).toBeInTheDocument();
    expect(screen.getByText('Table 1 · 4 seats')).toBeInTheDocument();
    expect(screen.getByText('Table 2 · 2 seats')).toBeInTheDocument();

    expect(screen.getByText('19:30–21:00')).toBeInTheDocument();
    expect(screen.getByText('0 tables · 0 seats')).toBeInTheDocument();
    expect(screen.getByText('No tables yet: hikers cannot book this slot.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Define the tables of 19:30–21:00' }),
    ).toBeInTheDocument();
  });

  it('shows the day in the date field, which opens the calendar of the site', async () => {
    stubSlotsApi();
    renderSlotsPage();

    const day = await screen.findByLabelText('Day');
    expect(day).toHaveTextContent(shownDate('2026-11-04'));
    fireEvent.click(day);
    expect(screen.getByRole('group', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Wed 4 Nov' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('allows changing the day to view another date schedule', async () => {
    const tomorrowSlot: SlotDetails = {
      id: 3,
      date: '2026-11-05',
      startTime: '11:00',
      endTime: '12:00',
      tables: [{ tableNumber: 1, seats: 2 }],
      totalSeats: 2,
    };
    const fetchMock = stubSlotsApi({
      schedule: {
        '2026-11-04': [slotWithTables],
        '2026-11-05': [tomorrowSlot],
      },
    });

    renderSlotsPage();

    expect(await screen.findByText('12:00–13:00')).toBeInTheDocument();

    chooseDate('Day', '2026-11-05');

    expect(await screen.findByText('11:00–12:00')).toBeInTheDocument();
    expect(screen.queryByText('12:00–13:00')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/slots/schedule?date=2026-11-05',
      expect.anything(),
    );
  });

  it('validates required fields and time order in NewSlotForm', async () => {
    stubSlotsApi();
    renderSlotsPage();

    await screen.findByText('12:00–13:00');

    const submitBtn = screen.getByRole('button', { name: /Create the slot/ });

    // Missing times
    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the start and the end time.');

    // End time <= start time
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '14:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '13:00' } });
    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The end time must be after the start time.',
    );

    // Invalid table seats (empty)
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '15:00' } });
    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Every table needs a number and its seats, both above zero.',
    );
  });

  it('validates duplicate table numbers in NewSlotForm', async () => {
    stubSlotsApi();
    renderSlotsPage();

    await screen.findByText('12:00–13:00');

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '14:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '15:00' } });

    // Row 1: table 1, 4 seats
    fireEvent.change(screen.getByLabelText('Seats, row 1'), { target: { value: '4' } });

    // Add row 2: change tableNumber to 1 as well
    fireEvent.click(screen.getByRole('button', { name: 'Add a table' }));
    fireEvent.change(screen.getByLabelText('Table number, row 2'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Seats, row 2'), { target: { value: '2' } });

    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Two tables have the same number.');
  });

  it('creates a new slot with table rows and resets the form', async () => {
    const fetchMock = stubSlotsApi({
      postSlotHandler: () =>
        json(
          {
            id: 10,
            date: '2026-11-04',
            startTime: '14:00',
            endTime: '15:00',
            tables: [
              { tableNumber: 1, seats: 4 },
              { tableNumber: 2, seats: 6 },
            ],
            totalSeats: 10,
          },
          201,
        ),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '14:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '15:00' } });
    fireEvent.change(screen.getByLabelText('Seats, row 1'), { target: { value: '4' } });

    // Add table 2
    fireEvent.click(screen.getByRole('button', { name: 'Add a table' }));
    fireEvent.change(screen.getByLabelText('Seats, row 2'), { target: { value: '6' } });

    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Slot created: 14:00–15:00, 10 seats.',
    );

    const postCall = fetchMock.mock.calls.find(([u]) => u === '/api/slots');
    expect(postCall).toBeDefined();
    expect(JSON.parse((postCall?.[1] as RequestInit).body as string)).toEqual({
      date: '2026-11-04',
      startTime: '14:00',
      endTime: '15:00',
      tables: [
        { tableNumber: 1, seats: 4 },
        { tableNumber: 2, seats: 6 },
      ],
    });
  });

  it('allows removing table rows in the table editor', async () => {
    stubSlotsApi();
    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    // Add row 2
    fireEvent.click(screen.getByRole('button', { name: 'Add a table' }));
    expect(screen.getByLabelText('Table number, row 2')).toBeInTheDocument();

    // Remove row 2
    fireEvent.click(screen.getByRole('button', { name: 'Remove row 2' }));
    expect(screen.queryByLabelText('Table number, row 2')).not.toBeInTheDocument();
  });

  it('creates a slot with tables to add later (0 seats)', async () => {
    const fetchMock = stubSlotsApi({
      postSlotHandler: () =>
        json(
          {
            id: 11,
            date: '2026-11-04',
            startTime: '15:00',
            endTime: '16:00',
            tables: [],
            totalSeats: 0,
          },
          201,
        ),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '15:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '16:00' } });

    // Switch mode to "Add them later"
    fireEvent.click(screen.getByRole('radio', { name: 'Add them later' }));
    expect(
      screen.getByText(
        'The slot has 0 seats, and hikers cannot book it, until its tables are defined.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Slot created: 15:00–16:00, 0 seats.',
    );

    const postCall = fetchMock.mock.calls.find(([u]) => u === '/api/slots');
    expect(JSON.parse((postCall?.[1] as RequestInit).body as string)).toEqual({
      date: '2026-11-04',
      startTime: '15:00',
      endTime: '16:00',
    });
  });

  it('creates a slot copying tables from an existing slot', async () => {
    const fetchMock = stubSlotsApi({
      postSlotHandler: () =>
        json(
          {
            id: 12,
            date: '2026-11-04',
            startTime: '13:00',
            endTime: '14:00',
            tables: slotWithTables.tables,
            totalSeats: 6,
          },
          201,
        ),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '13:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '14:00' } });

    fireEvent.click(screen.getByRole('radio', { name: 'Copy tables from another slot' }));

    // If submitted without selecting a slot
    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose the slot to copy the tables from.',
    );

    // Select slot 1 in the dropdown
    const select = await screen.findByLabelText('Copy the tables of');
    fireEvent.change(select, { target: { value: '1' } });

    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Slot created: 13:00–14:00, 6 seats.',
    );

    const postCall = fetchMock.mock.calls.find(([u]) => u === '/api/slots');
    expect(JSON.parse((postCall?.[1] as RequestInit).body as string)).toEqual({
      date: '2026-11-04',
      startTime: '13:00',
      endTime: '14:00',
      copyTablesFromSlotId: 1,
    });
  });

  it('opens DefineTablesForm, defines tables, and saves successfully', async () => {
    const fetchMock = stubSlotsApi({
      putTablesHandler: () =>
        json(
          {
            ...emptySlot,
            tables: [{ tableNumber: 1, seats: 1 }],
            totalSeats: 1,
          },
          200,
        ),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    // Click "Define tables" for empty slot (19:30-21:00)
    fireEvent.click(screen.getByRole('button', { name: 'Define the tables of 19:30–21:00' }));

    expect(await screen.findByText(/Tables for 19:30–21:00/)).toBeInTheDocument();

    // Validation: submitting with empty seats shows error
    fireEvent.click(screen.getByRole('button', { name: /Save the tables/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Every table needs a number and its seats, both above zero.',
    );

    // Fill seats (1 seat tests singular label)
    fireEvent.change(screen.getByLabelText('Seats, row 1'), { target: { value: '1' } });

    fireEvent.click(screen.getByRole('button', { name: /Save the tables/ }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Tables saved for 19:30–21:00, 1 seat.',
    );

    // After done, DefineTablesForm closes and NewSlotForm returns
    expect(screen.getByText(/New slot on/)).toBeInTheDocument();

    const putCall = fetchMock.mock.calls.find(([u]) => u === '/api/slots/2/tables');
    expect(putCall).toBeDefined();
    expect(JSON.parse((putCall?.[1] as RequestInit).body as string)).toEqual({
      tables: [{ tableNumber: 1, seats: 1 }],
    });
  });

  it('allows cancelling DefineTablesForm', async () => {
    stubSlotsApi();
    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.click(screen.getByRole('button', { name: 'Define the tables of 19:30–21:00' }));
    expect(await screen.findByText(/Tables for 19:30–21:00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText(/New slot on/)).toBeInTheDocument();
  });

  it('defines tables by copying from another slot in DefineTablesForm', async () => {
    const fetchMock = stubSlotsApi({
      putTablesHandler: () =>
        json(
          {
            ...emptySlot,
            tables: slotWithTables.tables,
            totalSeats: 6,
          },
          200,
        ),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.click(screen.getByRole('button', { name: 'Define the tables of 19:30–21:00' }));
    expect(await screen.findByText(/Tables for 19:30–21:00/)).toBeInTheDocument();

    // Select copy mode in DefineTablesForm
    const copyRadio = screen.getByRole('radio', { name: 'Copy tables from another slot' });
    fireEvent.click(copyRadio);

    // Change copy date
    chooseDate('Day of the slot to copy', '2026-11-04');

    // Select slot 1
    const select = await screen.findByLabelText('Copy the tables of');
    fireEvent.change(select, { target: { value: '1' } });

    fireEvent.click(screen.getByRole('button', { name: /Save the tables/ }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Tables saved for 19:30–21:00, 6 seats.',
    );

    const putCall = fetchMock.mock.calls.find(([u]) => u === '/api/slots/2/tables');
    expect(JSON.parse((putCall?.[1] as RequestInit).body as string)).toEqual({
      copyTablesFromSlotId: 1,
    });
  });

  it('displays API error notice when creating a duplicate slot (409 conflict)', async () => {
    stubSlotsApi({
      postSlotHandler: () =>
        json({ message: 'A slot with the same date, start and end already exists' }, 409),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '12:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '13:00' } });
    fireEvent.change(screen.getByLabelText('Seats, row 1'), { target: { value: '4' } });

    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A slot with the same date, start and end already exists',
    );
  });

  it('displays session expired message when receiving 401 on slot mutation', async () => {
    stubSlotsApi({
      postSlotHandler: () => json({ message: 'Unauthorized' }, 401),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '14:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '15:00' } });
    fireEvent.change(screen.getByLabelText('Seats, row 1'), { target: { value: '4' } });

    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The session has expired. Please sign in again.',
    );
  });

  it('displays conflict message when attempting to modify already defined tables (409)', async () => {
    stubSlotsApi({
      putTablesHandler: () =>
        json({ message: 'This slot already has tables: changing them is MH-19' }, 409),
    });

    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.click(screen.getByRole('button', { name: 'Define the tables of 19:30–21:00' }));
    fireEvent.change(screen.getByLabelText('Seats, row 1'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: /Save the tables/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This slot already has tables: changing them is MH-19',
    );
  });
  it('shows a "Floor plan" link for every slot, with or without tables', async () => {
    stubSlotsApi();
    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    expect(screen.getByRole('link', { name: 'Floor plan of 12:00–13:00' })).toHaveAttribute(
      'href',
      '/staff/slots/1/floor',
    );
    expect(screen.getByRole('link', { name: 'Floor plan of 19:30–21:00' })).toHaveAttribute(
      'href',
      '/staff/slots/2/floor',
    );
    // The slot without tables keeps its "Define tables" button.
    expect(
      screen.getByRole('button', { name: 'Define the tables of 19:30–21:00' }),
    ).toBeInTheDocument();
  });

  it('colours each table by how full it is: free, partly taken or full', async () => {
    const slot: SlotDetails = {
      ...slotWithTables,
      tables: [
        { tableNumber: 1, seats: 4 },
        { tableNumber: 2, seats: 4 },
        { tableNumber: 3, seats: 2 },
      ],
      totalSeats: 10,
    };
    const table = (tableNumber: number, capacity: number, occupiedSeats: number) => ({
      tableNumber,
      capacity,
      occupiedSeats,
      freeSeats: capacity - occupiedSeats,
      groups: [],
    });
    const floor: FloorPlan = {
      slot: { id: 1, date: '2026-11-04', startTime: '12:00', endTime: '13:00' },
      tables: [table(1, 4, 0), table(2, 4, 3), table(3, 2, 2)],
      groups: [],
      totals: { capacity: 10, occupiedSeats: 5, freeSeats: 5, confirmedGroups: 0, splitGroups: 0 },
    };
    stubSlotsApi({ schedule: { '2026-11-04': [slot] }, floorHandler: () => json(floor) });
    renderSlotsPage();

    const tableItem = async (text: string) => (await screen.findByText(text)).closest('li');
    expect(await tableItem(', free')).toHaveClass('schedule__table--free');
    expect(await tableItem(', partly taken')).toHaveClass('schedule__table--partial');
    expect(await tableItem(', full')).toHaveClass('schedule__table--full');
    expect(await tableItem(', free')).toHaveTextContent('Table 1 · 4 seats, free');
    expect(await tableItem(', full')).toHaveTextContent('Table 3 · 2 seats, full');
    expect(await tableItem(', partly taken')).toHaveTextContent('Table 2 · 4 seats, partly taken');
    expect(screen.getByText('3 tables · 5/10 seats taken')).toBeInTheDocument();
  });

  it('says the seats are loading while the floor plan is pending', async () => {
    stubSlotsApi({ floorPending: true });
    renderSlotsPage();

    expect(await screen.findByText('Loading seats…')).toBeInTheDocument();
    expect(screen.queryByText(/6 seats/)).not.toBeInTheDocument();
  });

  it('explains the colours of the tables in a legend above the slots', async () => {
    stubSlotsApi();
    renderSlotsPage();

    const legend = await screen.findByRole('list', { name: 'Table colours' });
    const items = within(legend).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['Free', 'Partly taken', 'Full']);
    expect(items[0]).toHaveClass('schedule__table--free');
    expect(items[1]).toHaveClass('schedule__table--partial');
    expect(items[2]).toHaveClass('schedule__table--full');
  });

  it('shows no legend when no slot of the day has tables', async () => {
    stubSlotsApi({ schedule: { '2026-11-04': [emptySlot] } });
    renderSlotsPage();

    await screen.findByText('19:30–21:00');
    expect(screen.queryByRole('list', { name: 'Table colours' })).not.toBeInTheDocument();
  });

  it('keeps the tables neutral when the floor plan cannot be read', async () => {
    stubSlotsApi();
    renderSlotsPage();

    const item = await screen.findByText('Table 1 · 4 seats');
    expect(item).toHaveClass('schedule__table');
    expect(item.className).not.toMatch(/schedule__table--/);
  });

  it('opens the floor plan of a slot and comes back to the same day', async () => {
    const tomorrowSlot: SlotDetails = {
      id: 3,
      date: '2026-11-05',
      startTime: '11:00',
      endTime: '12:00',
      tables: [{ tableNumber: 1, seats: 2 }],
      totalSeats: 2,
    };
    const floor: FloorPlan = {
      slot: { id: 3, date: '2026-11-05', startTime: '11:00', endTime: '12:00' },
      tables: [{ tableNumber: 1, capacity: 2, occupiedSeats: 0, freeSeats: 2, groups: [] }],
      groups: [],
      totals: { capacity: 2, occupiedSeats: 0, freeSeats: 2, confirmedGroups: 0, splitGroups: 0 },
    };
    const fetchMock = stubSlotsApi({
      schedule: { '2026-11-04': [slotWithTables], '2026-11-05': [tomorrowSlot] },
      floorHandler: () => json(floor),
    });
    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    chooseDate('Day', '2026-11-05');
    fireEvent.click(await screen.findByRole('link', { name: 'Floor plan of 11:00–12:00' }));

    expect(await screen.findByLabelText('Tables of the slot')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/slots/3/floor', expect.anything());

    fireEvent.click(screen.getByRole('link', { name: 'Back to the time slots' }));

    expect(await screen.findByLabelText('Day')).toHaveTextContent(shownDate('2026-11-05'));
    expect(await screen.findByText('11:00–12:00')).toBeInTheDocument();
  });

  it('starts from the day in the URL', async () => {
    const fetchMock = stubSlotsApi({ schedule: { '2026-11-05': [] } });
    renderSlotsPage('/staff/slots?date=2026-11-05');

    expect(await screen.findByLabelText('Day')).toHaveTextContent(shownDate('2026-11-05'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/slots/schedule?date=2026-11-05',
      expect.anything(),
    );
  });

  it('brings the slot in the URL into view once the slots are loaded', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      stubSlotsApi();
      renderSlotsPage('/staff/slots?date=2026-11-04&slot=2');

      await screen.findByText('19:30–21:00');
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toHaveTextContent('19:30–21:00');
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('scrolls nowhere without a slot in the URL', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      stubSlotsApi();
      renderSlotsPage('/staff/slots?date=2026-11-04');

      await screen.findByText('19:30–21:00');
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it.each(['2026-02-31', 'tomorrow', ''])(
    'starts from today when the day in the URL is "%s"',
    async (date) => {
      stubSlotsApi();
      renderSlotsPage(`/staff/slots?date=${date}`);

      expect(await screen.findByLabelText('Day')).toHaveTextContent(shownDate('2026-11-04'));
    },
  );

  it('loads the slots of another day to copy from and resets the chosen slot', async () => {
    stubSlotsApi({
      schedule: { '2026-11-04': [slotWithTables, emptySlot], '2026-11-05': [emptySlot] },
    });
    renderSlotsPage();
    await screen.findByText('12:00–13:00');

    fireEvent.click(screen.getByRole('radio', { name: 'Copy tables from another slot' }));
    const select = await screen.findByLabelText('Copy the tables of');
    fireEvent.change(select, { target: { value: '1' } });
    expect(select).toHaveValue('1');

    // A day with only slots without tables: nothing to copy, and the choice is cleared.
    chooseDate('Day of the slot to copy', '2026-11-05');
    expect(screen.getByText('Loading the slots of the day…')).toBeInTheDocument();
    expect(await screen.findByText('No slot with tables on this day.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Copy the tables of')).not.toBeInTheDocument();

    // Back to the first day: the previous choice is gone.
    chooseDate('Day of the slot to copy', '2026-11-04');
    expect(await screen.findByLabelText('Copy the tables of')).toHaveValue('');
  });

  it('clears the slot to copy when "Choose a slot" is picked again', async () => {
    const fetchMock = stubSlotsApi();
    renderSlotsPage();
    await screen.findByText('12:00–13:00');
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '13:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '14:00' } });

    fireEvent.click(screen.getByRole('radio', { name: 'Copy tables from another slot' }));
    const select = await screen.findByLabelText('Copy the tables of');
    fireEvent.change(select, { target: { value: '1' } });
    fireEvent.change(select, { target: { value: '' } });
    expect(select).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: /Create the slot/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose the slot to copy the tables from.',
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/slots',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

describe('SlotsPage on a narrow screen', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 10, 4, 12, 0, 0));
    // Below 820px the side panel becomes a dialog opened from a bar.
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens the new slot form from the bar and closes it with Escape', async () => {
    stubSlotsApi();
    renderSlotsPage();

    await screen.findByText('12:00–13:00');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create slots' }));

    expect(screen.getByRole('dialog', { name: 'New slot on Wed 4 Nov' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the tables of a slot in the dialog, and shows the new slot form once closed', async () => {
    stubSlotsApi();
    renderSlotsPage();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Define the tables of 19:30–21:00' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Tables for 19:30–21:00, Wed 4 Nov' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create slots' }));
    expect(screen.getByRole('dialog', { name: 'New slot on Wed 4 Nov' })).toBeInTheDocument();
  });
});
