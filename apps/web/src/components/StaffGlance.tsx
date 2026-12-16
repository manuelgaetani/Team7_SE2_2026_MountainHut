import { Link } from 'react-router';
import type { SlotDetails } from '@mountain-hut/shared';
import { useStaffHikes } from '../api/useHikes.ts';
import { useMeals } from '../api/useMeals.ts';
import { useFloorPlan, useSchedule } from '../api/useSlots.ts';
import { dateFull, toIsoDate } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import { hikeGlance, mealsWithoutMenu, nextSlot } from '../lib/staffGlance.ts';
import { useNow } from '../lib/useNow.ts';
import { ErrorNotice } from './ErrorNotice.tsx';
import './StaffGlance.css';

const HIKES_PATH = '/staff/hikes';
const SLOTS_PATH = '/staff/slots';

interface GlanceCardProps {
  to: string;
  label: string;
  value: number | undefined;
  hint: string;
  alert?: boolean;
}

function GlanceCard({ to, label, value, hint, alert = false }: GlanceCardProps) {
  return (
    <Link to={to} className={alert ? 'glance-card glance-card--alert' : 'glance-card'}>
      <span className="glance-card__label">{label}</span>
      <span className="glance-card__arrow" aria-hidden="true">
        →
      </span>
      <strong className="glance-card__value">{value ?? '–'}</strong>
      <span className="glance-card__hint">{hint}</span>
    </Link>
  );
}

// The seats of the next slot come from its floor plan, asked only once the slot is known.
function NextSlotCard({ slot }: { slot: SlotDetails }) {
  const floor = useFloorPlan(slot.id);
  const booked = floor.data?.totals.occupiedSeats;
  const capacity = slot.totalSeats;
  const percent =
    booked === undefined || capacity === 0 ? 0 : Math.min(100, (booked / capacity) * 100);

  return (
    <Link to={`/staff/slots/${slot.id}/floor`} className="glance-card glance-card--wide">
      <span className="glance-card__label">Next slot</span>
      <span className="glance-card__arrow" aria-hidden="true">
        →
      </span>
      <strong className="glance-card__value">
        {slot.startTime}–{slot.endTime}
      </strong>
      {capacity === 0 ? (
        <span className="glance-card__seats">No tables yet</span>
      ) : (
        <span className="glance-card__seats">
          <strong>
            {booked ?? '–'} / {capacity} booked
          </strong>
          {booked !== undefined && <span>{capacity - booked} seats available</span>}
        </span>
      )}
      {floor.isError && <span className="glance-card__hint">Could not load the booked seats.</span>}
      <span className="glance-card__bar" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </span>
    </Link>
  );
}

// Today's figures for the hut staff, on the home page.
export function StaffGlance() {
  const now = useNow();
  const today = toIsoDate(now);
  const hikes = useStaffHikes();
  const schedule = useSchedule(today);
  const meals = useMeals({ date: today, exclude: [], diet: null });

  const figures = hikes.data ? hikeGlance(hikes.data, now) : undefined;
  const slot = schedule.data ? nextSlot(schedule.data, now) : null;
  const noMenu = meals.data ? mealsWithoutMenu(meals.data, now) : [];
  const pending = hikes.isPending || schedule.isPending;

  return (
    <section className="glance" aria-labelledby="glance-title">
      <div className="glance__head">
        <h2 id="glance-title" className="glance__title">
          Today at a glance
        </h2>
        <p className="glance__date">{dateFull(now)}</p>
      </div>
      {pending && (
        <p role="status" className="glance__status">
          Loading…
        </p>
      )}

      <div className="glance__grid">
        <GlanceCard
          to={HIKES_PATH}
          label="Hikers out today"
          value={figures?.out}
          hint="Currently on the trail"
        />
        <GlanceCard
          to={HIKES_PATH}
          label="Hikes scheduled"
          value={figures?.scheduledToday}
          hint="On today's schedule"
        />
        <GlanceCard
          to={HIKES_PATH}
          label="Overdue hikers today"
          value={figures?.overdue}
          hint={
            figures && figures.overdue === 0
              ? 'Everyone is back.'
              : '2 hours or more past their expected return'
          }
          alert={figures !== undefined && figures.overdue > 0}
        />

        {slot && <NextSlotCard slot={slot} />}
        {schedule.isSuccess && !slot && (
          <p className="glance-card glance-card--wide glance-card--empty">No more slots today.</p>
        )}

        {noMenu.length > 0 && (
          <Link
            to={`${SLOTS_PATH}?date=${today}&slot=${noMenu[0].slotId}`}
            className="glance-reminder"
          >
            <span className="glance-reminder__label">Menu reminder</span>
            <span className="glance-reminder__slots">
              {noMenu.map((meal) => `${meal.startTime}–${meal.endTime}`).join(', ')} · No menu yet
              <span aria-hidden="true"> →</span>
            </span>
          </Link>
        )}
      </div>

      {hikes.isError && (
        <ErrorNotice message={apiErrorMessage(hikes.error, 'Could not load the hikes.')} />
      )}
      {schedule.isError && (
        <ErrorNotice message={apiErrorMessage(schedule.error, 'Could not load the slots.')} />
      )}
    </section>
  );
}
