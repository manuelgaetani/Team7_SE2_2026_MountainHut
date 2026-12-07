import { useId, useState, type ComponentType } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { DietaryCode } from '@mountain-hut/shared';
import { isStaff } from '../api/roles.ts';
import { useCurrentUser } from '../api/useAuth.ts';
import { useMeals } from '../api/useMeals.ts';
import { DateField } from '../components/DateField.tsx';
import { DietaryIcon, SaladIcon, VeganIcon } from '../components/DietaryIcons.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { MenuCourses } from '../components/MenuCourses.tsx';
import { MenuText } from '../components/MenuText.tsx';
import { bookingPath } from '../lib/bookingRedirect.ts';
import { toIsoDate } from '../lib/dates.ts';
import type { IconProps } from '../lib/iconBase.ts';
import {
  courseLabel,
  defaultMeal,
  dishCount,
  dishCountLine,
  MENU_ALLERGENS,
  mealName,
  mealsPageChoice,
  type Meal,
  type MenuAllergen,
  type MenuDiet,
} from '../lib/meals.ts';
import { markLabel } from '../lib/menu.ts';
import { isBookableOnline } from '../lib/slotStart.ts';
import '../components/Menu.css';
import './BookingPage.css';
import './MealsPage.css';

// The party size the booking page starts from; the guest can change it there.
const DEFAULT_PARTY = 2;

const DIETS: { value: MenuDiet | null; label: string; Icon?: ComponentType<IconProps> }[] = [
  { value: null, label: 'Any' },
  { value: 'VEGETARIAN', label: 'Vegetarian', Icon: SaladIcon },
  { value: 'VEGAN', label: 'Vegan', Icon: VeganIcon },
];

const ALLERGEN_CODE: Record<MenuAllergen, DietaryCode> = {
  GLUTEN: 'GLUTEN_FREE',
  DAIRY: 'LACTOSE_FREE',
  EGG: 'EGG_FREE',
  NUTS: 'NUT_FREE',
  SOY: 'SOY_FREE',
};

interface FilterProps {
  diet: MenuDiet | null;
  exclude: MenuAllergen[];
  onDiet: (diet: MenuDiet | null) => void;
  onToggle: (allergen: MenuAllergen) => void;
  count: string | null;
}

// The choices of the party: one diet, and the allergens to leave out.
function MealFilter({ diet, exclude, onDiet, onToggle, count }: FilterProps) {
  const name = useId();
  return (
    <div className="meals-card meals-filter">
      <fieldset className="meals-filter__group">
        <legend>Diet</legend>
        <div className="meals-chips">
          {DIETS.map(({ value, label, Icon }) => (
            <label key={label} className="meals-chip">
              <input
                type="radio"
                name={name}
                className="meals-chip__input"
                checked={diet === value}
                onChange={() => onDiet(value)}
              />
              {Icon && <Icon className="meals-chip__icon" />}
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="meals-filter__group">
        <legend>Leave out</legend>
        <div className="meals-chips">
          {MENU_ALLERGENS.map((allergen) => (
            <label key={allergen} className="meals-chip meals-chip--without">
              <input
                type="checkbox"
                className="meals-chip__input"
                checked={exclude.includes(allergen)}
                onChange={() => onToggle(allergen)}
              />
              <DietaryIcon code={ALLERGEN_CODE[allergen]} className="meals-chip__icon" />
              {markLabel(allergen)}
            </label>
          ))}
        </div>
      </fieldset>
      {count && (
        <p className="meals-filter__count" aria-live="polite">
          {count}
        </p>
      )}
    </div>
  );
}

// The menu of the chosen meal, with only the dishes that suit the filter, drawn as the menu card of
// Book a table. The Italian course names of the editor read in English.
function MealMenuBody({ meal, filtered }: { meal: Meal; filtered: boolean }) {
  if (meal.menu === null) {
    return (
      <p className="notice notice--ok menu-card__state">The menu of this meal is not out yet.</p>
    );
  }
  if (meal.menu.courses === null) {
    // A menu not written with the editor has no marks: it is shown whole, never filtered.
    return (
      <>
        {filtered && (
          <p className="notice notice--ok menu-card__state">
            This menu cannot be filtered: ask the team about the ingredients.
          </p>
        )}
        <MenuText text={meal.menu.text} className="menu-text menu-card__free" />
      </>
    );
  }
  if (meal.menu.courses.length === 0) {
    return (
      <p className="notice notice--ok menu-card__state">
        No dish on this menu suits these choices. Ask the team: the kitchen may adapt a dish.
      </p>
    );
  }
  return (
    <MenuCourses
      courses={meal.menu.courses.map((course) => ({ ...course, name: courseLabel(course.name) }))}
    />
  );
}

// MH-11: anyone sees the meal times of a day and their menus, and keeps only the dishes that suit
// their party.
export function MealsPage() {
  const today = toIsoDate(new Date());
  // A day and a meal can arrive in the address, e.g. from the availability check (MH-04).
  const [searchParams] = useSearchParams();
  const [choice] = useState(() => mealsPageChoice(searchParams, today));
  const [date, setDate] = useState(choice.date);
  const [diet, setDiet] = useState<MenuDiet | null>(null);
  const [exclude, setExclude] = useState<MenuAllergen[]>([]);
  // The start of the meal picked; null: the first meal with a menu out.
  const [pickedStart, setPickedStart] = useState<string | null>(choice.time);
  const meals = useMeals({ date, exclude, diet });
  const { data: user } = useCurrentUser();

  const list = meals.data ?? [];
  const selected = list.find((m) => m.startTime === pickedStart) ?? defaultMeal(list);
  const filtered = diet !== null || exclude.length > 0;

  const courses = selected?.menu?.courses;
  let count: string | null = null;
  if (courses) {
    count = dishCountLine(dishCount(courses), filtered);
  }

  // Kept in legend order, so the same choices are one cached query whatever the click order.
  const toggle = (allergen: MenuAllergen) =>
    setExclude((current) =>
      MENU_ALLERGENS.filter((a) => (a === allergen ? !current.includes(a) : current.includes(a))),
    );

  return (
    <div className="meals-page">
      <section className="meals-hero">
        <div className="meals-page__inner">
          <p className="eyebrow">At the hut · Food &amp; drink</p>
          <h1 className="meals-hero__title">Good food. Great company.</h1>
          <p className="page__subtitle">
            Find your mealtime, explore the menu and make room for everyone at your table.
          </p>
        </div>
      </section>

      <div className="meals-page__inner meals-page__body">
        <section aria-labelledby="meal-times-title">
          {/* The title and the control that drives it on one row, like a toolbar. */}
          <div className="meals-section__head">
            <div>
              <h2 id="meal-times-title" className="meals-section__title">
                Meal times
              </h2>
              <p className="meals-section__intro">
                Choose a date to view meal times and the menu for your visit.
              </p>
            </div>
            <div className="meals-date">
              <DateField
                id="meals-date"
                label="Date of your visit"
                min={today}
                value={date}
                onChange={(iso) => {
                  setDate(iso);
                  setPickedStart(null);
                }}
              />
            </div>
          </div>

          {meals.isPending && <p role="status">Loading the meal times…</p>}
          {meals.isError && (
            <ErrorNotice message="Could not load the meal times. Please try again." />
          )}
          {meals.isSuccess && list.length === 0 && (
            <p className="notice notice--ok">No meals on this day. Choose another date.</p>
          )}
          {list.length > 0 && (
            <ul className="meal-times" aria-label="Meals of the day">
              {list.map((meal) => {
                const isSelected = meal.slotId === selected?.slotId;
                return (
                  <li key={meal.slotId}>
                    <button
                      type="button"
                      className="meal-time"
                      aria-pressed={isSelected}
                      onClick={() => setPickedStart(meal.startTime)}
                    >
                      <span className="meal-time__head">
                        <span className="meal-time__name">{mealName(meal.startTime)}</span>
                        {isSelected && (
                          <span className="meal-time__selected">Selected · menu below</span>
                        )}
                      </span>
                      <span className="meal-time__hours">
                        {meal.startTime}–{meal.endTime}
                      </span>
                      <span className="meal-time__status">
                        {meal.menu ? 'Menu ready' : 'No menu yet'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selected && (
          <section className="meals-menu" aria-labelledby="meals-menu-title">
            <div className="meals-menu__layout">
              {/* Stays in view while the dishes scroll (sticky on wide screens). */}
              <aside className="meals-menu__aside" aria-label="Suit your party">
                <MealFilter
                  diet={diet}
                  exclude={exclude}
                  onDiet={setDiet}
                  onToggle={toggle}
                  count={count}
                />
                <div className="meals-card meals-table">
                  <h3 className="meals-table__title">A table for everyone</h3>
                  <div className="meals-card meals-table__note">
                    <p className="meals-table__note-title">Allergies or special requests?</p>
                    <p>
                      Our kitchen handles shared ingredients. Dietary labels do not guarantee the
                      absence of allergens or cross-contact.
                    </p>
                    <p className="meals-table__note-strong">
                      Tell us about allergies when booking and speak to the team before ordering.
                    </p>
                  </div>
                  <p className="meals-table__small">
                    Menu and availability may change. Confirm ingredients with the hut.
                  </p>
                  {/* No link for a meal under way or starting in less than 2 hours: the booking
                      page would not offer its slot (MH-01). The other meals stay one click away. */}
                  {!(user && isStaff(user)) &&
                    (isBookableOnline(selected.date, selected.startTime) ? (
                      <Link
                        to={bookingPath({
                          date: selected.date,
                          time: selected.startTime,
                          partySize: DEFAULT_PARTY,
                        })}
                        className="cta meals-table__book"
                      >
                        Book a table
                      </Link>
                    ) : (
                      <p className="meals-table__closed" role="note">
                        <strong>Online booking for this meal is closed.</strong> Choose another meal
                        or ask the team at the hut.
                      </p>
                    ))}
                </div>
              </aside>
              <div className="menu-card meals-menu__courses" aria-busy={meals.isFetching}>
                {/* The head of the menu card of Book a table: which meal, and when it is served. */}
                <header className="menu-card__head">
                  <h2 id="meals-menu-title" className="menu-card__title">
                    On the {mealName(selected.startTime).toLowerCase()} menu
                  </h2>
                  <span className="menu-card__time">
                    Served {selected.startTime}–{selected.endTime}
                  </span>
                </header>
                <MealMenuBody meal={selected} filtered={filtered} />
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
