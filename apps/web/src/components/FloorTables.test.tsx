import { fireEvent, render, screen, within } from '@testing-library/react';
import type { FloorTable } from '@mountain-hut/shared';
import { describe, expect, it, vi } from 'vitest';
import { FloorTables } from './FloorTables.tsx';

const table = (
  tableNumber: number,
  capacity: number,
  groups: { label: string; seats: number }[] = [],
): FloorTable => {
  const occupiedSeats = groups.reduce((sum, g) => sum + g.seats, 0);
  return { tableNumber, capacity, groups, occupiedSeats, freeSeats: capacity - occupiedSeats };
};

const tables = [
  table(5, 6, [{ label: 'B', seats: 2 }]),
  table(1, 4, [{ label: 'A', seats: 4 }]),
  table(4, 6, [{ label: 'B', seats: 6 }]),
];

const tableCard = (n: number) => screen.getByText(`Table ${n}`).closest('li') as HTMLElement;

interface Props {
  tables?: FloorTable[];
  selected?: string[];
  showAll?: boolean;
  marks?: Record<string, string>;
  onToggle?: (label: string) => void;
}

const renderTables = ({
  tables: list = tables,
  selected = [],
  showAll = false,
  marks = {},
  onToggle = () => {},
}: Props = {}) =>
  render(
    <FloorTables
      tables={list}
      selected={selected}
      showAll={showAll}
      marks={marks}
      onToggle={onToggle}
    />,
  );

describe('FloorTables', () => {
  it('orders the tables by number, whatever the order it receives', () => {
    renderTables();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Table 1',
      'Table 4',
      'Table 5',
    ]);
  });

  it('does not change the tables it receives', () => {
    renderTables();
    expect(tables.map((t) => t.tableNumber)).toEqual([5, 1, 4]);
  });

  it('says how many seats are taken at each table', () => {
    renderTables({ tables: [...tables, table(2, 4), table(3, 4, [{ label: 'C', seats: 3 }])] });
    expect(within(tableCard(1)).getByText('full')).toBeInTheDocument();
    expect(within(tableCard(5)).getByText('2 / 6 taken')).toBeInTheDocument();
    expect(within(tableCard(2)).getByText('0 / 4 taken')).toBeInTheDocument();
    expect(within(tableCard(3)).getByText('3 / 4 taken')).toBeInTheDocument();
  });

  it('draws the seats of a group without its letter while it is not selected', () => {
    const { container } = renderTables({ tables: [table(5, 6, [{ label: 'B', seats: 2 }])] });
    const seats = screen.getAllByRole('button', { name: 'Group B, table 5, 2 seats' });
    expect(seats).toHaveLength(2);
    for (const seat of seats) {
      expect(seat).toHaveClass('floor-seat--booked');
      expect(seat).toHaveTextContent('');
    }
    expect(container.querySelectorAll('.floor-seat--free')).toHaveLength(4);
  });

  it('colours the seats of the selected group only, with its letter', () => {
    renderTables({
      tables: [
        table(5, 6, [
          { label: 'B', seats: 2 },
          { label: 'C', seats: 3 },
        ]),
      ],
      selected: ['B'],
    });
    for (const seat of screen.getAllByRole('button', { name: /^Group B/ })) {
      expect(seat).toHaveClass('floor-seat--taken');
      expect(seat).toHaveTextContent('B');
    }
    for (const seat of screen.getAllByRole('button', { name: /^Group C/ })) {
      expect(seat).toHaveClass('floor-seat--booked');
    }
  });

  it('colours every group when all are shown', () => {
    renderTables({ showAll: true });
    for (const seat of screen.getAllByRole('button', { name: /^Group / })) {
      expect(seat).toHaveClass('floor-seat--taken');
      expect(seat).toHaveAttribute('aria-pressed', 'false');
    }
    expect(screen.getAllByRole('button', { name: /^Group A/ })[0]).toHaveTextContent('A');
  });

  it('writes the capacity of the table and its free seats', () => {
    renderTables();
    expect(within(tableCard(1)).getByText('4 seats in total')).toBeInTheDocument();
    expect(within(tableCard(5)).getByText('6 seats in total, 4 free')).toBeInTheDocument();
  });

  it('highlights the tables of the selected group only', () => {
    renderTables({ selected: ['B'] });
    expect(tableCard(4)).toHaveClass('floor-table--selected');
    expect(tableCard(5)).toHaveClass('floor-table--selected');
    expect(tableCard(1)).not.toHaveClass('floor-table--selected');
    for (const seat of screen.getAllByRole('button', { name: /^Group B/ })) {
      expect(seat).toHaveAttribute('aria-pressed', 'true');
    }
    for (const seat of screen.getAllByRole('button', { name: /^Group A/ })) {
      expect(seat).toHaveAttribute('aria-pressed', 'false');
    }
  });

  it('highlights nothing when no group is selected', () => {
    const { container } = renderTables();
    expect(container.querySelectorAll('.floor-table--selected')).toHaveLength(0);
  });

  it('sits the first half of the seats on the top side and the rest on the bottom side', () => {
    renderTables({ tables: [table(6, 5, [{ label: 'B', seats: 2 }])], selected: ['B'] });
    const top = tableCard(6).querySelector('.floor-table__side--top') as HTMLElement;
    const bottom = tableCard(6).querySelector('.floor-table__side--bottom') as HTMLElement;
    expect(within(top).getAllByRole('button', { name: /^Group B/ })).toHaveLength(2);
    expect(top.querySelectorAll('.floor-seat--free')).toHaveLength(1);
    expect(within(bottom).queryAllByRole('button')).toHaveLength(0);
    expect(bottom.querySelectorAll('.floor-seat--free')).toHaveLength(2);
  });

  it('makes the table as long as the seats of a side, four at most', () => {
    renderTables({ tables: [table(2, 2), table(4, 6), table(7, 12)] });
    const side = (n: number) =>
      (tableCard(n).querySelector('.floor-table__drawing') as HTMLElement).style.getPropertyValue(
        '--side',
      );
    expect(side(2)).toBe('1');
    expect(side(4)).toBe('3');
    expect(side(7)).toBe('4');
  });

  it('highlights the tables of every selected group', () => {
    renderTables({ selected: ['A', 'B'] });
    for (const n of [1, 4, 5]) expect(tableCard(n)).toHaveClass('floor-table--selected');
    for (const seat of screen.getAllByRole('button', { name: /^Group / })) {
      expect(seat).toHaveClass('floor-seat--taken');
    }
  });

  it('shows the mark of the group on its seats, the initial of who booked', () => {
    renderTables({ selected: ['A'], marks: { A: 'R' } });
    const seats = screen.getAllByRole('button', { name: 'Group R, table 1, 4 seats' });
    expect(seats).toHaveLength(4);
    for (const seat of seats) expect(seat).toHaveTextContent('R');
  });

  it('toggles the group of a seat that is clicked', () => {
    const onToggle = vi.fn();
    renderTables({ onToggle });
    fireEvent.click(screen.getAllByRole('button', { name: 'Group A, table 1, 4 seats' })[0]!);
    expect(onToggle).toHaveBeenCalledWith('A');
  });

  it('toggles a selected group too, so it can leave the selection', () => {
    const onToggle = vi.fn();
    renderTables({ selected: ['A'], onToggle });
    fireEvent.click(screen.getAllByRole('button', { name: 'Group A, table 1, 4 seats' })[0]!);
    expect(onToggle).toHaveBeenCalledWith('A');
  });
});
