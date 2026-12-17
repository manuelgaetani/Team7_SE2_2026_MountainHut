import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FloorGroup } from '@mountain-hut/shared';
import { FloorGroups } from './FloorGroups.tsx';

const group = (overrides: Partial<FloorGroup> = {}): FloorGroup => ({
  label: 'A',
  bookingId: 1,
  fullName: 'Rossi',
  partySize: 4,
  status: 'CONFIRMED',
  startTime: '12:30',
  endTime: '13:30',
  tables: [{ tableNumber: 1, seats: 4 }],
  ...overrides,
});

const split = group({
  label: 'B',
  bookingId: 2,
  fullName: 'Ferrari',
  partySize: 8,
  tables: [
    { tableNumber: 4, seats: 6 },
    { tableNumber: 5, seats: 2 },
  ],
});

describe('FloorGroups', () => {
  it('says nobody has booked the slot when there are no groups', () => {
    render(<FloorGroups groups={[]} selected={[]} marks={{}} onToggle={() => {}} />);
    expect(screen.getByText('Nobody has booked this slot yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('lists the letter, the name, the people and the tables of each group', () => {
    render(<FloorGroups groups={[group(), split]} selected={[]} marks={{}} onToggle={() => {}} />);
    const rossi = screen.getByRole('button', { name: 'Group A, Rossi' });
    expect(rossi).toHaveTextContent('Rossi · 4 people');
    expect(rossi).toHaveTextContent('T1 · 4');
    expect(rossi).not.toHaveTextContent('on 1 table');
    const ferrari = screen.getByRole('button', { name: 'Group B, Ferrari' });
    expect(ferrari).toHaveTextContent('Ferrari · 8 people');
    expect(ferrari).toHaveTextContent('T4 · 6 + T5 · 2');
    expect(ferrari).toHaveTextContent('on 2 tables');
  });

  it('uses the singular for a party of one', () => {
    render(
      <FloorGroups
        groups={[group({ partySize: 1 })]}
        selected={[]}
        marks={{}}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Group A, Rossi' })).toHaveTextContent('1 person');
  });

  it('marks a pending group', () => {
    render(
      <FloorGroups
        groups={[
          group(),
          group({ label: 'B', bookingId: 2, fullName: 'Bianchi', status: 'PENDING' }),
        ]}
        selected={[]}
        marks={{}}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Group B, Bianchi' })).toHaveTextContent('pending');
    expect(screen.getByRole('button', { name: 'Group A, Rossi' })).not.toHaveTextContent('pending');
  });

  it('marks the selected row as pressed and shows where its people sit', () => {
    render(
      <FloorGroups groups={[group(), split]} selected={['B']} marks={{}} onToggle={() => {}} />,
    );
    expect(screen.getByRole('button', { name: 'Group B, Ferrari' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Group A, Rossi' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('Group assignment')).toBeInTheDocument();
    expect(screen.getByText('Table 4')).toBeInTheDocument();
    expect(screen.getByText('6 people')).toBeInTheDocument();
    expect(screen.getByText('Table 5')).toBeInTheDocument();
    expect(screen.getByText('2 people')).toBeInTheDocument();
  });

  it('shows the assignment of the selected group only', () => {
    render(<FloorGroups groups={[group(), split]} selected={[]} marks={{}} onToggle={() => {}} />);
    expect(screen.queryByText('Group assignment')).not.toBeInTheDocument();
  });

  it('shows the assignment of every selected group', () => {
    render(
      <FloorGroups
        groups={[group(), split]}
        selected={['A', 'B']}
        marks={{}}
        onToggle={() => {}}
      />,
    );
    expect(screen.getAllByText('Group assignment')).toHaveLength(2);
    for (const name of ['Group A, Rossi', 'Group B, Ferrari']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('shows the mark of each group, the initial of who booked', () => {
    render(
      <FloorGroups
        groups={[group(), split]}
        selected={[]}
        marks={{ A: 'R', B: 'F' }}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Group R, Rossi' })).toHaveTextContent('R');
    expect(screen.getByRole('button', { name: 'Group F, Ferrari' })).toHaveTextContent('F');
  });

  it('toggles a group when its row is clicked', () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <FloorGroups groups={[group()]} selected={[]} marks={{}} onToggle={onToggle} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Group A, Rossi' }));
    expect(onToggle).toHaveBeenLastCalledWith('A');

    rerender(<FloorGroups groups={[group()]} selected={['A']} marks={{}} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Group A, Rossi' }));
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onToggle).toHaveBeenLastCalledWith('A');
  });
});

// MH-13: the staff change the reservation of a selected group.
describe('FloorGroups, changing a reservation', () => {
  const CHANGE = 'Change reservation';
  const STARTED = 'The slot has already started.';

  it('offers the change on the selected groups only', () => {
    render(
      <FloorGroups
        groups={[group(), split]}
        selected={['B']}
        marks={{}}
        onToggle={() => {}}
        onChange={() => {}}
      />,
    );
    expect(screen.getAllByRole('button', { name: CHANGE })).toHaveLength(1);
    const row = screen.getByRole('button', { name: 'Group B, Ferrari' }).closest('li');
    expect(row).toContainElement(screen.getByRole('button', { name: CHANGE }));
  });

  it('asks to change the booking of the group, without changing the selection', () => {
    const onChange = vi.fn();
    const onToggle = vi.fn();
    render(
      <FloorGroups
        groups={[group(), split]}
        selected={['A', 'B']}
        marks={{}}
        onToggle={onToggle}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getAllByRole('button', { name: CHANGE })[1]!);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(split.bookingId);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('can change a pending reservation', () => {
    render(
      <FloorGroups
        groups={[group({ status: 'PENDING' })]}
        selected={['A']}
        marks={{}}
        onToggle={() => {}}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: CHANGE })).toBeEnabled();
  });

  it('disables the change and says why when it is blocked', () => {
    const onChange = vi.fn();
    render(
      <FloorGroups
        groups={[group()]}
        selected={['A']}
        marks={{}}
        onToggle={() => {}}
        onChange={onChange}
        changeBlocked={STARTED}
      />,
    );
    const change = screen.getByRole('button', { name: CHANGE });
    expect(change).toBeDisabled();
    expect(screen.getByText(STARTED)).toBeInTheDocument();
    fireEvent.click(change);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers no change when the list is read only', () => {
    render(<FloorGroups groups={[group()]} selected={['A']} marks={{}} onToggle={() => {}} />);
    expect(screen.getByText('Group assignment')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: CHANGE })).not.toBeInTheDocument();
  });
});
