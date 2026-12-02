import { formatPrice, type MenuCourse } from '../lib/menu.ts';
import { MenuLegend, MenuMarks } from './MenuIcons.tsx';
import { MenuText } from './MenuText.tsx';
import './Menu.css';

// The courses of a menu as a printed menu, two columns on wide screens, with the legend of the
// marks at the bottom. Shared by the menu card of Book a table (MH-10) and the meals page (MH-11).
export function MenuCourses({ courses }: { courses: MenuCourse[] }) {
  return (
    <>
      <div className="menu-card__courses">
        {courses.map((course, c) => (
          <section key={c} className="menu-card__course">
            <h3 className="menu-card__course-name">{course.name}</h3>
            <ul className="menu-card__dishes">
              {course.dishes.map((dish, d) => (
                <li key={d} className="menu-dish">
                  <div className="menu-dish__head">
                    <span className="menu-dish__name" lang="it">
                      {dish.name} <MenuMarks marks={dish.marks} />
                    </span>
                    <span className="menu-dish__price">{formatPrice(dish.price)}</span>
                  </div>
                  <p className="menu-dish__translation">{dish.translation}</p>
                  <MenuText text={dish.description} className="menu-text" />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <MenuLegend />
    </>
  );
}
