import type { FloorPlan } from '@mountain-hut/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCurrentUser } from '../api/useAuth.ts';
import { useFloorPlan } from '../api/useSlots.ts';
import { ChangeReservationDialog } from '../components/ChangeReservationDialog.tsx';
import { FloorGroups } from '../components/FloorGroups.tsx';
import { FloorHeader } from '../components/FloorHeader.tsx';
import { FloorTables } from '../components/FloorTables.tsx';
import { floorErrorMessage, groupMarks, seatsTakenLabel } from '../lib/floorLabels.ts';
import { parseSlotId } from '../lib/slotId.ts';
import { hasSlotStarted } from '../lib/slotStart.ts';
import { tablesLabel } from '../lib/slotTables.ts';
import './BookingPage.css';
import './SlotsPage.css';
import './FloorPlanPage.css';
import { ErrorNotice } from '../components/ErrorNotice.tsx';

function FloorPlanView({ id }: { id: number }) {
  const plan = useFloorPlan(id);

  let body;
  if (plan.isPending) body = <p role="status">Loading the floor plan…</p>;
  else if (plan.isError) {
    body = <ErrorNotice message={floorErrorMessage(plan.error)} />;
  } else body = <FloorPlanContent plan={plan.data} />;

  return (
    <>
      <FloorHeader slot={plan.data?.slot} />
      {body}
    </>
  );
}

function FloorPlanContent({ plan }: { plan: FloorPlan }) {
  // Any number of groups can be selected, to see where some of them sit together.
  const [selected, setSelected] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  // MH-13: the booking whose reservation is being changed.
  const [changing, setChanging] = useState<number | null>(null);

  const { slot, tables, groups, totals } = plan;
  if (tables.length === 0) {
    return <p className="notice notice--ok">No tables yet: hikers cannot book this slot.</p>;
  }

  const guests = groups.reduce((sum, g) => sum + g.partySize, 0);
  const marks = groupMarks(groups);

  // Adds the group to the selection, or takes it out when it is already there.
  function toggle(label: string) {
    setSelected((current) =>
      current.includes(label) ? current.filter((l) => l !== label) : [...current, label],
    );
    setShowAll(false);
  }

  return (
    <div className="layout layout--staff">
      <section className="summary layout__form" aria-label="Tables">
        <h2 className="summary__title floor-page__title">Tables</h2>
        <p className="field__hint floor-page__meta">
          {tablesLabel(tables.length)} · {seatsTakenLabel(totals.occupiedSeats, totals.capacity)}
        </p>
        <FloorTables
          tables={tables}
          selected={selected}
          showAll={showAll}
          marks={marks}
          onToggle={toggle}
        />
        <ul className="floor-legend" aria-label="Legend">
          <li>
            <span className="floor-seat floor-seat--free" aria-hidden="true" />
            Free
          </li>
          {groups.length > 0 && (
            <li>
              <span className="floor-seat floor-seat--booked" aria-hidden="true" />
              Booked in this slot
            </li>
          )}
        </ul>
      </section>
      <section className="summary layout__side" aria-label="Groups">
        <h2 className="summary__title floor-page__title">Groups</h2>
        {groups.length > 0 && (
          <p className="field__hint floor-page__meta">
            {groups.length === 1 ? '1 group' : `${groups.length} groups`} ·{' '}
            {guests === 1 ? '1 guest' : `${guests} guests`}
          </p>
        )}
        <FloorGroups
          groups={groups}
          selected={selected}
          marks={marks}
          onToggle={toggle}
          onChange={setChanging}
          changeBlocked={
            hasSlotStarted(slot.date, slot.startTime) ? 'The slot has already started.' : null
          }
        />
        {groups.length > 0 && (
          <button
            type="button"
            className="pill pill--outline floor-page__all"
            aria-pressed={showAll}
            onClick={() => {
              setShowAll(!showAll);
              setSelected([]);
            }}
          >
            {showAll ? 'Hide all groups' : 'Show all groups'}
          </button>
        )}
      </section>
      {changing !== null && (
        <ChangeReservationDialog
          bookingId={changing}
          tables={tables}
          onClose={() => setChanging(null)}
        />
      )}
    </div>
  );
}

// The staff see where the groups of a slot are seated.
export function FloorPlanPage() {
  const { id: rawId } = useParams();
  const id = parseSlotId(rawId);
  const { data: user, isPending } = useCurrentUser();
  const isStaff = user?.role === 'EMPLOYEE' || user?.role === 'WARDEN';

  let content = null;
  let showsPlan = false;
  if (!isPending) {
    if (!user) {
      content = (
        <p className="notice notice--ok">
          <Link to="/login">Sign in</Link> with a staff account to see the floor plan.
        </p>
      );
    } else if (!isStaff) {
      content = <p className="notice notice--ok">This page is for the hut staff.</p>;
    } else if (id === null) {
      content = (
        <p role="alert" className="notice notice--error">
          Slot not found
        </p>
      );
    } else {
      content = <FloorPlanView id={id} />;
      showsPlan = true;
    }
  }

  return (
    <div className="page">
      <div className="page__body">
        {!showsPlan && <FloorHeader />}
        {content}
      </div>
    </div>
  );
}
