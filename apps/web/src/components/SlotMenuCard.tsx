import { useId } from 'react';
import { useSlotMenu } from '../api/useMenus.ts';
import { ErrorNotice } from './ErrorNotice.tsx';
import { MenuCourses } from './MenuCourses.tsx';
import { MenuText } from './MenuText.tsx';
import './Menu.css';

interface SlotMenuCardProps {
  slotId: number;
  // "12:00–14:00", shown next to the title.
  time: string;
}

// MH-10: the menu of the chosen slot, as the hiker reads it before booking.
export function SlotMenuCard({ slotId, time }: SlotMenuCardProps) {
  const titleId = useId();
  const menu = useSlotMenu(slotId);

  return (
    <section className="menu-card" aria-labelledby={titleId}>
      <header className="menu-card__head">
        <h2 id={titleId} className="menu-card__title">
          Menu
        </h2>
        <span className="menu-card__time">Served {time}</span>
      </header>

      {menu.isPending && (
        <p role="status" className="menu-card__state">
          Loading the menu…
        </p>
      )}
      {menu.isError && (
        <div className="menu-card__state">
          <ErrorNotice message="Could not load the menu. Please try again." />
        </div>
      )}
      {menu.isSuccess && menu.data === null && (
        <p className="notice notice--ok menu-card__state">The menu of this slot is not out yet.</p>
      )}
      {menu.isSuccess && menu.data?.courses === null && (
        // A menu sent straight to the API, not written with the editor: formatted free text.
        <MenuText text={menu.data.text} className="menu-text menu-card__free" />
      )}
      {menu.isSuccess && menu.data?.courses && <MenuCourses courses={menu.data.courses} />}
    </section>
  );
}
