import type { FloorGroup } from '@mountain-hut/shared';
import { groupTablesLabel, onTablesLabel, peopleLabel } from '../lib/floorLabels.ts';
import { GroupBadge } from './GroupBadge.tsx';

interface FloorGroupsProps {
  // Only the groups that booked the slot shown.
  groups: FloorGroup[];
  // The labels of the selected groups: any number of them, none included.
  selected: string[];
  // What each group shows on its badge, by label (see groupMarks). A missing one shows the label.
  marks: Record<string, string>;
  // Called with the label of a group to add it to the selection, or to take it out.
  onToggle: (label: string) => void;
  // MH-13: called with the booking of a group to change its reservation.
  onChange?: (bookingId: number) => void;
  // Why the reservations of this slot cannot be changed; null when they can.
  changeBlocked?: string | null;
}

// The side list of the groups that booked the slot. Rows can be selected, more than one at a
// time: each selected row shows where its people sit.
export function FloorGroups({
  groups,
  selected,
  marks,
  onToggle,
  onChange,
  changeBlocked = null,
}: FloorGroupsProps) {
  if (groups.length === 0) {
    return <p className="field__hint">Nobody has booked this slot yet.</p>;
  }

  return (
    <ul className="floor-groups" aria-label="Groups of the slot">
      {groups.map((group) => {
        const isSelected = selected.includes(group.label);
        const mark = marks[group.label] ?? group.label;
        return (
          <li
            key={group.bookingId}
            className={`floor-group${isSelected ? ' floor-group--selected' : ''}`}
          >
            <button
              type="button"
              className="floor-group__row"
              aria-pressed={isSelected}
              aria-label={`Group ${mark}, ${group.fullName}`}
              onClick={() => onToggle(group.label)}
            >
              <GroupBadge label={group.label} mark={mark} />
              <span className="floor-group__info">
                <span className="floor-group__name">
                  {group.fullName} · {peopleLabel(group.partySize)}
                </span>
                <span className="floor-group__tables">{groupTablesLabel(group)}</span>
              </span>
              <span className="floor-group__tags">
                {group.status === 'PENDING' && (
                  <span className="floor-group__tag floor-group__tag--pending">pending</span>
                )}
                {group.tables.length > 1 && (
                  <span className="floor-group__tag">{onTablesLabel(group.tables.length)}</span>
                )}
              </span>
            </button>
            {isSelected && (
              <div className="floor-group__detail">
                <h3 className="floor-group__detail-title">Group assignment</h3>
                <dl className="floor-group__assignment">
                  {group.tables.map((t) => (
                    <div key={t.tableNumber} className="floor-group__assigned">
                      <dt>Table {t.tableNumber}</dt>
                      <dd>{peopleLabel(t.seats)}</dd>
                    </div>
                  ))}
                </dl>
                {onChange && (
                  <>
                    <button
                      type="button"
                      className="pill pill--outline"
                      disabled={changeBlocked !== null}
                      onClick={() => onChange(group.bookingId)}
                    >
                      Change reservation
                    </button>
                    {changeBlocked && <p className="field__hint">{changeBlocked}</p>}
                  </>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
