import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RegisteredHike } from '@mountain-hut/shared';
import { ChangePartyDialog } from './ChangePartyDialog.tsx';
import { ToastProvider } from './Toast.tsx';

// MH-23 R5: the hiker changes the party of a hike until its planned departure.

const TEXT = {
  title: 'Modify party',
  subtitle: 'Who is coming with you on this hike.',
  warning:
    'The party can be changed until the planned departure, Saturday 28 November 2026 at 08:00.',
  size: 'People in your party',
  addSize: 'Add the party size',
  clearSize: 'Clear the party size',
  more: 'More guests',
  addMember: /^Add (a|another) member$/,
  confirm: 'Confirm changes',
  saving: 'Saving changes…',
  close: 'Close',
  discardTitle: 'Discard your changes?',
  keepEditing: 'Keep editing',
  discard: 'Discard',
  nothingChanged: 'Nothing has changed: the party is the same as before.',
  updated: 'Party updated: Monte Vettore.',
  undo: 'Undo',
  undone: 'Change undone: the party is as before.',
  undoFailed: 'The change could not be undone. Please modify the party again.',
  lastNameEmpty: 'Enter the last name, or remove this member.',
  failed: 'The party could not be changed. Please try again.',
  started: 'The party can be changed only before the planned departure',
  sessionExpired: 'The session has expired. Please sign in again.',
} as const;

const PARTY_URL = '/api/hikes/7/party';

const marco = { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' };
const luca = { firstName: 'Luca', lastName: 'Verdi', phone: null };

const hike = (patch: Partial<RegisteredHike> = {}): RegisteredHike => ({
  id: 7,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: [],
  departureDate: '2026-11-28',
  departureTime: '08:00',
  returnDate: '2026-11-28',
  returnTime: '17:00',
  predefinedHikeId: null,
  checkedInAt: null,
  completedAt: null,
  cancelled: false,
  partySize: 3,
  partyMembers: [marco, luca],
  ...patch,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// The PUT answers with the hike as the server keeps it: the body sent becomes its party.
function stubPut(answer?: () => Response | Promise<Response>) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url, init) => {
      if (url !== PARTY_URL) throw new Error(`Unexpected request ${url}`);
      if (answer) return answer();
      const body = JSON.parse(init?.body as string) as Partial<RegisteredHike>;
      return json(
        hike({
          partySize: body.partySize ?? null,
          partyMembers: (body.partyMembers ?? []).map((m) => ({ ...m, phone: m.phone ?? null })),
        }),
      );
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderDialog(h: RegisteredHike = hike()) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <ChangePartyDialog hike={h} onClose={onClose} />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return onClose;
}

// As renderDialog, for a test that takes the dialog away.
function renderDialogWithUnmount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <ChangePartyDialog hike={hike()} onClose={vi.fn()} />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const dialog = () => within(screen.getByRole('dialog', { name: TEXT.title }));
const field = (n: number, part: 'first name' | 'last name' | 'phone') =>
  screen.getByLabelText(`Member ${n} ${part}`);
// The × and the footer button are both named "Close" (guides/08-ui-conventions.md, section 10).
const footer = () =>
  within(screen.getByRole('dialog').querySelector<HTMLElement>('.modify-dialog__actions')!);
const closeX = () => screen.getByRole('dialog').querySelector<HTMLButtonElement>('.dialog__close')!;
const confirm = () => fireEvent.click(dialog().getByRole('button', { name: TEXT.confirm }));
const sent = (fetchMock: ReturnType<typeof stubPut>) =>
  fetchMock.mock.calls.filter(([url]) => url === PARTY_URL);

describe('ChangePartyDialog (MH-23 R5)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('opening', () => {
    it('shows the party of the hike, ready to change, and the rule of the departure', () => {
      stubPut();
      renderDialog();

      expect(dialog().getByText('Monte Vettore')).toBeVisible();
      expect(dialog().getByText(TEXT.subtitle)).toBeVisible();
      expect(screen.getByLabelText(TEXT.size)).toHaveValue('3');
      expect(field(1, 'first name')).toHaveValue('Marco');
      expect(field(1, 'last name')).toHaveValue('Bianchi');
      expect(field(1, 'phone')).toHaveValue('+39 333 999 8888');
      expect(field(2, 'first name')).toHaveValue('Luca');
      expect(field(2, 'phone')).toHaveValue('');
      expect(dialog().getByText(TEXT.warning)).toBeVisible();
    });

    it('starts empty for a hike registered without a party', () => {
      stubPut();
      renderDialog(hike({ partySize: null, partyMembers: [] }));

      expect(screen.queryByLabelText(TEXT.size)).not.toBeInTheDocument();
      expect(dialog().getByRole('button', { name: TEXT.addSize })).toBeVisible();
      expect(screen.queryByLabelText('Member 1 first name')).not.toBeInTheDocument();
    });

    it('reads a hike without the party fields as a hike without a party', () => {
      stubPut();
      const h = hike();
      delete h.partySize;
      delete h.partyMembers;
      renderDialog(h);
      expect(dialog().getByRole('button', { name: TEXT.addSize })).toBeVisible();
    });

    it('takes the focus', () => {
      stubPut();
      renderDialog();
      expect(screen.getByRole('dialog')).toHaveFocus();
    });
  });

  describe('saving', () => {
    it('sends the whole party with PUT, then closes with a toast', async () => {
      const fetchMock = stubPut();
      const onClose = renderDialog();

      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));
      fireEvent.click(dialog().getByRole('button', { name: TEXT.addMember }));
      fireEvent.change(field(3, 'first name'), { target: { value: ' Giulia ' } });
      fireEvent.change(field(3, 'last name'), { target: { value: 'Neri' } });
      confirm();

      // The toast (the counter of the stepper is a status too).
      expect(await screen.findByText(TEXT.updated)).toBeInTheDocument();
      expect(onClose).toHaveBeenCalledOnce();
      const [[, init]] = sent(fetchMock);
      expect(init).toMatchObject({ method: 'PUT' });
      expect(JSON.parse(init?.body as string)).toEqual({
        partySize: 4,
        partyMembers: [
          { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
          { firstName: 'Luca', lastName: 'Verdi' },
          { firstName: 'Giulia', lastName: 'Neri' },
        ],
      });
    });

    it('puts the party back as it was with the Undo of the toast', async () => {
      const fetchMock = stubPut();
      renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: 'Remove member 1' }));
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }),
      );
      confirm();
      // The Undo of "Party updated", not the one of "Member removed".
      const toast = (await screen.findByText(TEXT.updated)).parentElement!;
      fireEvent.click(within(toast).getByRole('button', { name: TEXT.undo }));

      expect(await screen.findByText(TEXT.undone)).toBeInTheDocument();
      const bodies = sent(fetchMock).map(([, init]) => JSON.parse(init?.body as string));
      expect(bodies).toEqual([
        { partySize: 3, partyMembers: [{ firstName: 'Luca', lastName: 'Verdi' }] },
        {
          partySize: 3,
          partyMembers: [
            { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
            { firstName: 'Luca', lastName: 'Verdi' },
          ],
        },
      ]);
    });

    it('undoes a party given for the first time by sending no party', async () => {
      const fetchMock = stubPut();
      renderDialog(hike({ partySize: null, partyMembers: [] }));
      fireEvent.click(dialog().getByRole('button', { name: TEXT.addSize }));
      confirm();
      await screen.findByText(TEXT.updated);

      fireEvent.click(screen.getByRole('button', { name: TEXT.undo }));

      await screen.findByText(TEXT.undone);
      expect(JSON.parse(sent(fetchMock)[1][1]?.body as string)).toEqual({});
    });

    it('says when the change cannot be undone, with the reason of the API', async () => {
      let calls = 0;
      stubPut(() => {
        calls += 1;
        return calls === 1 ? json(hike({ partySize: 4 })) : json({ message: TEXT.started }, 422);
      });
      renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));
      confirm();
      await screen.findByText(TEXT.updated);

      fireEvent.click(screen.getByRole('button', { name: TEXT.undo }));

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.started);
    });

    it('says the change could not be undone after an unexpected error', async () => {
      let calls = 0;
      stubPut(() => {
        calls += 1;
        return calls === 1 ? json(hike({ partySize: 4 })) : json({}, 500);
      });
      renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));
      confirm();
      await screen.findByText(TEXT.updated);

      fireEvent.click(screen.getByRole('button', { name: TEXT.undo }));

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.undoFailed);
    });

    it('sends an empty body when the whole party is taken away', async () => {
      const fetchMock = stubPut();
      renderDialog(hike({ partyMembers: [] }));

      fireEvent.click(dialog().getByRole('button', { name: TEXT.clearSize }));
      confirm();

      await screen.findByText(TEXT.updated);
      expect(JSON.parse(sent(fetchMock)[0][1]?.body as string)).toEqual({});
    });

    it('shows the button busy while the request is on its way', async () => {
      let release: (r: Response) => void = () => undefined;
      stubPut(() => new Promise<Response>((resolve) => (release = resolve)));
      renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));
      confirm();

      expect(await dialog().findByRole('button', { name: TEXT.saving })).toBeDisabled();
      release(json(hike({ partySize: 4 })));
      expect(await screen.findByText(TEXT.updated)).toBeInTheDocument();
    });

    it('sends nothing and says so when nothing has changed', () => {
      const fetchMock = stubPut();
      renderDialog();
      confirm();

      expect(dialog().getByRole('alert')).toHaveTextContent(TEXT.nothingChanged);
      expect(sent(fetchMock)).toHaveLength(0);
    });

    it('counts a change undone by hand as no change', () => {
      const fetchMock = stubPut();
      renderDialog();
      fireEvent.change(field(2, 'last name'), { target: { value: 'Rossi' } });
      fireEvent.change(field(2, 'last name'), { target: { value: 'Verdi ' } });
      confirm();

      expect(dialog().getByRole('alert')).toHaveTextContent(TEXT.nothingChanged);
      expect(sent(fetchMock)).toHaveLength(0);
    });
  });

  describe('client validation', () => {
    it('marks a member without the last name, focuses it and sends nothing', async () => {
      const fetchMock = stubPut();
      renderDialog();
      fireEvent.change(field(2, 'last name'), { target: { value: ' ' } });
      confirm();

      expect(dialog().getByText(TEXT.lastNameEmpty)).toBeVisible();
      expect(field(2, 'last name')).toHaveAttribute('aria-invalid', 'true');
      await waitFor(() => expect(field(2, 'last name')).toHaveFocus());
      expect(sent(fetchMock)).toHaveLength(0);
    });
    it('raises a stored size that is too small for its members when they are edited', async () => {
      // A party stored before the rule, or changed elsewhere.
      const fetchMock = stubPut();
      renderDialog(hike({ partySize: 2 }));
      fireEvent.change(field(2, 'phone'), { target: { value: '3470001111' } });

      expect(screen.getByLabelText(TEXT.size)).toHaveValue('3');
      confirm();
      await waitFor(() => expect(sent(fetchMock)).toHaveLength(1));
    });
  });

  describe('size follows the members', () => {
    it('raises the size when a member is added beyond it', () => {
      stubPut();
      renderDialog(hike({ partySize: 3 }));
      fireEvent.click(dialog().getByRole('button', { name: TEXT.addMember }));

      expect(screen.getByLabelText(TEXT.size)).toHaveValue('4');
    });
  });

  describe('errors of the API', () => {
    it.each([
      ['the hike has started (422)', 422, TEXT.started],
      ['an unexpected error', 500, TEXT.failed],
      ['an expired session (401)', 401, TEXT.sessionExpired],
    ])('keeps the dialog open with the message for %s', async (_c, status, message) => {
      stubPut(() => json({ message: TEXT.started }, status));
      const onClose = renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));
      confirm();

      expect(await dialog().findByRole('alert')).toHaveTextContent(message);
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByLabelText(TEXT.size)).toHaveValue('4');
    });
  });

  describe('closing', () => {
    it.each([
      ['Close', () => fireEvent.click(footer().getByRole('button', { name: TEXT.close }))],
      ['the ×', () => fireEvent.click(closeX())],
      ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
      ['the backdrop', () => fireEvent.click(screen.getByRole('presentation'))],
    ])('closes at once with %s when nothing has changed', (_c, leave) => {
      stubPut();
      const onClose = renderDialog();
      leave();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('asks before discarding the changes, with the focus on Keep editing', async () => {
      stubPut();
      const onClose = renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(dialog().getByText(TEXT.discardTitle)).toBeVisible();
      await waitFor(() =>
        expect(dialog().getByRole('button', { name: TEXT.keepEditing })).toHaveFocus(),
      );
      expect(onClose).not.toHaveBeenCalled();
    });

    it('keeps editing with Keep editing or a second Escape', () => {
      stubPut();
      const onClose = renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));

      fireEvent.click(screen.getByRole('presentation'));
      fireEvent.click(dialog().getByRole('button', { name: TEXT.keepEditing }));
      expect(dialog().queryByText(TEXT.discardTitle)).not.toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(dialog().queryByText(TEXT.discardTitle)).not.toBeInTheDocument();
      expect(screen.getByLabelText(TEXT.size)).toHaveValue('4');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('closes without sending once the changes are discarded', () => {
      const fetchMock = stubPut();
      const onClose = renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));
      fireEvent.click(footer().getByRole('button', { name: TEXT.close }));

      fireEvent.click(dialog().getByRole('button', { name: TEXT.discard }));

      expect(onClose).toHaveBeenCalledOnce();
      expect(sent(fetchMock)).toHaveLength(0);
    });

    it('cannot be closed while the change is on its way', async () => {
      stubPut(() => new Promise<Response>(() => undefined));
      const onClose = renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: TEXT.more }));
      confirm();
      await dialog().findByRole('button', { name: TEXT.saving });

      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(screen.getByRole('presentation'));

      expect(onClose).not.toHaveBeenCalled();
      expect(dialog().queryByText(TEXT.discardTitle)).not.toBeInTheDocument();
    });

    it('lets the question about a member answer its own Escape', () => {
      stubPut();
      const onClose = renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: 'Remove member 1' }));
      const question = screen.getByRole('alertdialog', { name: 'Remove this member?' });
      expect(question).toBeVisible();

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(dialog().queryByText(TEXT.discardTitle)).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });
  });
  // guides/08-ui-conventions.md, section 8: the keyboard and screen readers stay in the dialog.
  describe('modal', () => {
    it('makes the rest of the page inert while open, but not the toasts', async () => {
      stubPut();
      const page = document.createElement('main');
      document.body.append(page);
      renderDialog();
      fireEvent.click(dialog().getByRole('button', { name: 'Remove member 1' }));
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }),
      );

      expect(page.inert).toBe(true);
      // The Undo of "Member removed." can be pressed while the dialog is open.
      const undo = await screen.findByRole('button', { name: TEXT.undo });
      expect(undo.closest('.toasts')).not.toHaveProperty('inert', true);
      expect(screen.getByRole('dialog').closest<HTMLElement>('.dialog-backdrop')!.inert).toBe(
        false,
      );
      page.remove();
    });

    it('keeps the page inert under the question about a member, then gives it back', () => {
      stubPut();
      const page = document.createElement('main');
      document.body.append(page);
      const { unmount } = renderDialogWithUnmount();
      fireEvent.click(dialog().getByRole('button', { name: 'Remove member 1' }));
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep member' }),
      );

      // The question gave back only what it had made inert: the page stays inert.
      expect(page.inert).toBe(true);
      unmount();
      expect(page.inert).toBe(false);
      page.remove();
    });
  });
});
