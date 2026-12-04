import type { FloorTable } from '@mountain-hut/shared';
import type { CSSProperties } from 'react';
import { seatAriaLabel, tableTakenLabel } from '../lib/floorLabels.ts';
import { groupColor } from '../lib/floorPalette.ts';

interface FloorTablesProps {
  tables: FloorTable[];
  // The labels of the selected groups: any number of them, none included.
  selected: string[];
  // When true every group of the slot shows its colour, not only the selected ones.
  showAll: boolean;
  // What each group shows on its seats, by label (see groupMarks). A missing one shows the label.
  marks: Record<string, string>;
  // Called with the label of a group to add it to the selection, or to take it out.
  onToggle: (label: string) => void;
}

// A seat of the table: the group sitting there, or null when it is free.
type Seat = FloorTable['groups'][number] | null;

// Beyond this many seats a side of the table goes on a second row, so a large table still
// fits its card.
const MAX_SEATS_PER_ROW = 4;

// The seats in drawing order: those of the groups first, then the free ones.
function seatsOf(table: FloorTable): Seat[] {
  return [
    ...table.groups.flatMap((group) => Array.from({ length: group.seats }, () => group)),
    ...Array.from({ length: table.freeSeats }, () => null),
  ];
}

// The first half of the seats (rounded up) sits on the top side, the rest on the bottom side.
function splitSides(seats: Seat[]): [Seat[], Seat[]] {
  const half = Math.ceil(seats.length / 2);
  return [seats.slice(0, half), seats.slice(half)];
}

// The tables of the slot, in an automatic grid ordered by number. Each table is drawn with its
// seats on two sides: a taken seat shows the colour and the mark of its group once the group is
// selected, a free seat is empty.
export function FloorTables({ tables, selected, showAll, marks, onToggle }: FloorTablesProps) {
  const ordered = [...tables].sort((a, b) => a.tableNumber - b.tableNumber);

  return (
    <ul className="floor-tables" aria-label="Tables of the slot">
      {ordered.map((table) => {
        const highlighted = table.groups.some((g) => selected.includes(g.label));
        const [top, bottom] = splitSides(seatsOf(table));
        const width = { '--side': Math.max(1, Math.min(top.length, MAX_SEATS_PER_ROW)) };

        const renderSeat = (seat: Seat, index: number) => {
          if (seat === null) {
            return <span key={index} className="floor-seat floor-seat--free" aria-hidden="true" />;
          }
          const isSelected = selected.includes(seat.label);
          const coloured = showAll || isSelected;
          const mark = marks[seat.label] ?? seat.label;
          const { background, color } = groupColor(seat.label);
          return (
            <button
              key={index}
              type="button"
              className={`floor-seat ${coloured ? 'floor-seat--taken' : 'floor-seat--booked'}${
                isSelected ? ' floor-seat--selected' : ''
              }`}
              style={coloured ? { backgroundColor: background, color } : undefined}
              aria-label={seatAriaLabel(mark, table.tableNumber, seat.seats)}
              aria-pressed={isSelected}
              onClick={() => onToggle(seat.label)}
            >
              {coloured ? mark : ''}
            </button>
          );
        };

        return (
          <li
            key={table.tableNumber}
            className={`floor-table${highlighted ? ' floor-table--selected' : ''}`}
          >
            <div className="floor-table__head">
              <h3 className="floor-table__name">Table {table.tableNumber}</h3>
              <span className="floor-table__taken">{tableTakenLabel(table)}</span>
            </div>
            <div className="floor-table__drawing" style={width as CSSProperties}>
              <div className="floor-table__side floor-table__side--top">
                {top.map((seat, i) => renderSeat(seat, i))}
              </div>
              <div className="floor-table__top" aria-hidden="true">
                T{table.tableNumber}
              </div>
              <div className="floor-table__side floor-table__side--bottom">
                {bottom.map((seat, i) => renderSeat(seat, top.length + i))}
              </div>
            </div>
            <p className="floor-table__capacity">
              {table.capacity} seats in total
              {table.freeSeats > 0 && `, ${table.freeSeats} free`}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
