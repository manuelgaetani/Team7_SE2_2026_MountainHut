# MH-11 — View meal details

|                |                                                                                       |
| -------------- | ------------------------------------------------------------------------------------- |
| **Status**     | API complete with unit, integration and E2E tests; web page done with unit tests      |
| **Depends on** | MH-02 (slots), MH-10 (menus and their text layout), MH-04 (public endpoint, same way) |

## User story

**Business value:** 935

As a user,  
I want to see meal times and menu,  
so that I find options that suit my party.

### Clarifications

No approved clarifications yet in the course repository, and no issue mentions MH-11. The menu
decisions of MH-10 apply: a menu is free text that can be reused (issue
[#39](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/39)), and it can be changed or
deleted only before its slot starts (issue
[#59](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/59)).

Team assumptions:

- _Who:_ a user is any person on the public pages (`context.md`), so the meal times and menus are
  public, with no login, like the availability check of MH-04.
- _Meal times:_ the slots of the hut. A meal is listed until its end, so a meal under way is still
  shown; meals already over are not.
- _Which days:_ one day when the user picks it, otherwise every meal not over yet.
- _Options that suit the party:_ the user can leave out the dishes that contain some allergens
  and keep only vegetarian or vegan dishes, with the marks the staff give each dish (MH-10).
  A vegan dish counts as vegetarian. A dish without marks contains none of the five allergens
  and is neither vegetarian nor vegan.
- _Free text:_ a menu not written by the menu editor has no marks to read: it is always given
  whole, never filtered.
- _Times and menus only:_ seats and availability stay in MH-01 and MH-04.

## Requirements

| #   | Requirement                                                                                                   | Status | Implemented in                                 |
| --- | ------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------- |
| R1  | Anyone, without a session, can read the meal times and their menus                                            | Done   | `MealsController` (no guard)                   |
| R2  | Each meal gives its date, start and end in hut local time, and its menu, or `null` while the menu is not out  | Done   | `ListMeals`, `PrismaMealsRepository.findMeals` |
| R3  | Only the meals not over yet are listed (end in the hut time zone after now), earliest first                   | Done   | `PrismaMealsRepository.findMeals`              |
| R4  | With `date`, only the meals of that day are listed                                                            | Done   | `listMealsQuerySchema`, `findMeals`            |
| R5  | A menu written by the editor gives its courses and dishes: names, price, marks, description                   | Done   | `textToCourses` (shared), `ListMeals`          |
| R6  | `exclude` leaves out the dishes that contain any of the allergens given                                       | Done   | `suitsFilter`, `filterCourses`                 |
| R7  | `diet=VEGETARIAN` keeps the dishes marked Vegetarian or Vegan; `diet=VEGAN` only those marked Vegan           | Done   | `suitsFilter`                                  |
| R8  | With a filter, the text of the menu stays whole, courses left without dishes are not listed, every meal stays | Done   | `ListMeals`, `filterCourses`                   |
| R9  | A free-text menu is given whole, with `courses: null`, also when a filter is asked                            | Done   | `ListMeals`                                    |
| R10 | Invalid queries answer 400: malformed or impossible date, unknown or repeated allergen list, unknown diet     | Done   | `listMealsQuerySchema`, `ZodValidationPipe`    |
| R11 | The web app shows the meal times and menus, with the filter                                                   | Done   | `MealsPage`, `useMeals`, `lib/meals.ts`        |

### Decisions

- **Own endpoint.** `GET /api/meals` is a new public endpoint. `GET /api/slots` stays for logged-in
  users planning a booking (it gives seats and availability), and `GET /api/slots/:id/menu` stays
  as MH-10 wrote it.
- **Filtered in the API.** The marks live inside the menu text, so the layout of MH-10 (the marks,
  courses, `menuToText`, `textToCourses`, `cleanCourses`, `formatPrice`, `sortMarks`) moved from
  the web app to `@mountain-hut/shared`: the API and the web app read the same text the same way.
  `apps/web/src/lib/menu.ts` and `lib/menuFormat.ts` re-export it, so the web app and its tests
  did not change.
- **Marks as filter values.** `exclude` takes the allergen marks of the menu (`GLUTEN`, `DAIRY`,
  `EGG`, `NUTS`, `SOY`) and `diet` the diet marks (`VEGETARIAN`, `VEGAN`), not the codes of the
  party requirements of MH-05.
- **One list in the query.** `exclude` is one comma-separated list, in upper case, without spaces.
  An allergen written twice counts once; the parameter written twice (an array) is refused.
- **Every meal stays.** A filter changes the dishes, never the list of meals: a meal whose menu
  has no dish that suits is listed with `courses: []`, so the user still sees its time.
- **The whole text.** `text` is always the menu as the staff wrote it; only `courses` is filtered.
- **One query.** The slots and their menus are read with one SQL query (`LEFT JOIN menus`); the
  end of a slot is compared to now in the hut time zone (`BOOKING_TIMEZONE`), as the start is in
  MH-01 and MH-10.

## How it works

1. The client sends `GET /api/meals` with `date`, `exclude` and `diet`, all optional, without
   credentials.
2. `ZodValidationPipe` checks the query with `listMealsQuerySchema`: the date as `YYYY-MM-DD`
   (a real calendar day), `exclude` split into allergens in legend order, `diet` one of the two
   diets. Unknown parameters are dropped. An invalid value answers 400.
3. `ListMeals` asks `MealsRepository.findMeals` for the slots that end after now in the hut time
   zone, of that day if one is given, with their menu, ordered by date, start, end and id.
4. For each slot with a menu, `textToCourses` reads the courses from the text; a free text gives
   `null`.
5. With a filter, `filterCourses` keeps the dishes that pass `suitsFilter` and drops the courses
   left empty. The text is not changed.
6. The endpoint answers `200 OK` with the list, empty if there is no meal.

## API

### `GET /api/meals`

Public endpoint, no authentication cookies required.

| Query     | Required | Description                                                                      |
| --------- | -------- | -------------------------------------------------------------------------------- |
| `date`    | No       | Day in hut local time, `YYYY-MM-DD`. Without it, every meal not over yet         |
| `exclude` | No       | Allergens to leave out, comma-separated: `GLUTEN`, `DAIRY`, `EGG`, `NUTS`, `SOY` |
| `diet`    | No       | `VEGETARIAN` (Vegetarian or Vegan dishes) or `VEGAN`                             |

```bash
curl "http://localhost:3000/api/meals?date=2035-06-15&exclude=GLUTEN&diet=VEGETARIAN"
```

Response `200 OK`:

```json
[
  {
    "slotId": 12,
    "date": "2035-06-15",
    "startTime": "12:00",
    "endTime": "14:00",
    "menu": {
      "text": "## Primi\n\n### Pizzoccheri · € 14\n*Buckwheat pasta*\nMarks: Gluten, Dairy\n\n### Zuppa di legumi · € 10\n*Bean soup*\nMarks: Vegan",
      "updatedAt": "2035-06-10T09:30:00.000Z",
      "courses": [
        {
          "name": "Primi",
          "dishes": [
            {
              "name": "Zuppa di legumi",
              "translation": "Bean soup",
              "price": 10,
              "description": "",
              "marks": ["VEGAN"]
            }
          ]
        }
      ]
    }
  },
  {
    "slotId": 13,
    "date": "2035-06-15",
    "startTime": "19:00",
    "endTime": "21:00",
    "menu": null
  }
]
```

A free-text menu has `"courses": null`.

### Errors

| Status | When                                                                                                                                                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `date` malformed or not a calendar day; `diet` unknown; `exclude` empty, unknown, lower case, with spaces or written twice. For `exclude` the message is `Expected allergens separated by commas: GLUTEN, DAIRY, EGG, NUTS, SOY` |

## Web app

`/meals` (**Meal times & menu** in the bar, for visitors and hikers), public like `/availability`.

- **Date.** `DateField` with `min` today, today by default, on the right of the title; its label
  is for screen readers only, since the sentence under the title says what it is for. A new day resets the chosen meal.
- **Meal times.** One card per meal of the day (`GET /api/meals?date=…`), with its hours and
  `Menu ready` or `No menu yet`. A slot has no name, so the meal is named from its start
  (`mealName`): before 11:00 Breakfast, before 17:00 Lunch, then Dinner. The first meal with a menu
  out is chosen; the cards are buttons with `aria-pressed`.
- **Menu.** The courses of the chosen meal, drawn as the menu card of Book a table (MH-10)
  through the shared `MenuCourses`, titled with the meal and when it is served (`On the lunch menu`,
  `Served 12:00–14:30`), in one column (the card of Book a table keeps two), each dish with its name, the
  icons of its marks (diet and allergens, named on hover and for screen readers), the price, the
  English name and the description, and the legend of the icons at the bottom. The four courses
  the menu editor proposes, named in Italian (Antipasti, Primi, Secondi, Dolci), get their English
  name (`courseLabel`); any other name is shown as written. A menu not out yet, a free-text menu
  (shown whole) and a filter that leaves no dish each have their notice inside the card.
- **Filter.** Diet (`Any`, `Vegetarian`, `Vegan`, radio buttons) and the allergens to leave out
  (checkboxes), drawn as chips. Each change asks the API again (`diet`, `exclude` in legend order,
  never empty); while the same day reloads the previous menu stays on screen, dimmed
  (`aria-busy`). A count says how many dishes suit, with the verb agreeing with the number
  (`No dish suits`, `1 dish suits`, `3 dishes suit`).
- **Side panel.** The filter and the "A table for everyone" card (allergy note, `Book a table`, hidden for the staff). On screens at least 900 px wide it is `position: sticky` under
  the header, so it stays in view while the dishes scroll; taller than the window, it scrolls on
  its own. On narrow screens it comes before the menu.
- **Book a table.** Opens the booking page on the date and start of the meal shown, for a party
  of 2 (`bookingPath`, the same link as the availability check of MH-04), so the slot is already
  chosen. A visitor without a session gets the "Sign in to book a table" notice there: its link
  now carries `next` with the whole address (`authPath`), so after signing in, or registering and
  then signing in, the visitor is back on the booking page with that date and slot. Before, it was
  a plain `/login` and sign in led to the home page.
- **Day and meal in the address.** `/meals?date=YYYY-MM-DD&time=HH:MM` opens on that day with the
  meal that starts at that time chosen (`mealsPageChoice`). A past, impossible or missing day opens
  on today; a missing time, or one that matches no meal, chooses the first meal with a menu out.
- **From the availability check (MH-04).** When a slot is available, the result shows
  `See the menu` on the row of the slot (light green with a green border and a fork and knife,
  seen at once but quieter than the booking action). It is a link to the meals page on the day
  checked with the meal of that slot chosen (`mealsPagePath`), also for a visitor without a
  session.
- States: `Loading the meal times…` (`role="status"`), an `ErrorNotice` when the request fails,
  `No meals on this day. Choose another date.`

## Data model

No change: the endpoint reads `slots` and `menus` (MH-02, MH-10).

## Configuration

`BOOKING_TIMEZONE` (default `Europe/Rome`): the time zone in which the date and end of a slot are
read to decide whether the meal is over.

## Code map

| File                                                                               | Purpose                                                                                   |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `packages/shared/src/menu-format.ts`                                               | Marks, courses and the menu text layout, moved here from the web app                      |
| `packages/shared/src/meals.ts`                                                     | `listMealsQuerySchema`, `MEALS_ERRORS`, `Meal`, `MealMenu`, `MealFilter`                  |
| `apps/api/src/meals/meals.module.ts`                                               | Nest module, registered in `AppModule`                                                    |
| `apps/api/src/meals/presentation/meals.controller.ts`                              | Public `GET /api/meals`                                                                   |
| `apps/api/src/meals/application/list-meals.ts`                                     | Use case: reads the meals, the courses of each menu, applies the filter                   |
| `apps/api/src/meals/application/meals.repository.port.ts`                          | `MealsRepository.findMeals` port                                                          |
| `apps/api/src/meals/infrastructure/prisma-meals.repository.ts`                     | The SQL query of the meals and their menus                                                |
| `apps/api/src/meals/domain/meal-filter.ts`                                         | `suitsFilter`, `filterCourses`, `isFilterActive`                                          |
| `apps/web/src/lib/menu.ts`, `apps/web/src/lib/menuFormat.ts`                       | Re-export the shared menu model and layout for the web app                                |
| `apps/web/src/api/meals.ts`, `apps/web/src/api/useMeals.ts`                        | `mealsPath`, `fetchMeals` and the TanStack Query hook                                     |
| `apps/web/src/lib/meals.ts`                                                        | `mealName`, `defaultMeal`, dish counts, `courseLabel`, `mealsPagePath`, `mealsPageChoice` |
| `apps/web/src/pages/MealsPage.tsx`, `MealsPage.css`                                | The `/meals` page, with the sticky side panel                                             |
| `apps/web/src/router.tsx`, `apps/web/src/components/NavBar.tsx`                    | The route and the link in the bar                                                         |
| `apps/web/src/pages/BookingPage.tsx`                                               | The sign-in link of the booking page keeps its address as `next`                          |
| `apps/web/src/components/MenuCourses.tsx`, `SlotMenuCard.tsx`                      | The courses and legend of a menu, shared by Book a table and the meals page               |
| `apps/web/src/pages/AvailabilityPage.tsx`, `apps/web/src/components/MenuIcons.tsx` | The `See the menu` link of an available slot, with its fork and knife icon                |
| `e2e/fixtures/db.ts`                                                               | `createSlotOn`: a slot on a day and at times chosen by the test                           |

## Testing

```bash
# Unit tests
npm test -w @mountain-hut/shared
npm test -w @mountain-hut/api
npm test -w @mountain-hut/web -- meals NavBar
# Integration tests (PostgreSQL, uses the "<db>_test" database)
npm run test:int -w @mountain-hut/api -- meals
# E2E tests on the Docker Compose stack
docker compose up --build -d --wait
npx -w @mountain-hut/e2e playwright test --project=api tests/api/meals.spec.ts
```

| Spec                                                | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/meals.spec.ts`                 | R4, R6, R7, R10 (black box): no parameter; dates at the month, year and leap-year bounds, impossible days and malformed forms with their messages, the date written twice; each allergen alone, all five, legend order, duplicates; every invalid `exclude` (unknown, diet, case, empty items, spaces, separators, labels, array, not text) with one issue on `exclude`; each diet and the invalid ones, two diets; one issue per invalid parameter; unknown parameters stripped                                                                                           |
| `packages/shared/src/menu-format.spec.ts`           | R5, R9: the legend and its labels; `formatPrice` (0, whole euros, cents, 999); `sortMarks` (none, all seven, duplicates); `cleanCourses` (trim, cents, empty courses dropped, input not changed); `menuToText` (layout, marks, description, line endings, every escaped line); `textToCourses` (round trip, every mark, prices, Windows and old Mac line endings, blank lines, escapes) and every text that gives `null` (free text, text before a course, dish before a course, empty course, missing or empty English name, price forms, unknown or badly written marks) |
| `apps/api/src/meals/domain/meal-filter.spec.ts`     | R6-R8: no filter; each allergen excluded and every other allergen kept; one, several, none of the excluded allergens; no marks; vegan and vegetarian parties against every kind of dish; allergens and diet together (each condition failing alone and both). White box: both conditions of `isFilterActive`; `filterCourses` with nothing left out, empty courses dropped at start, middle and end, no course, input not changed, new objects                                                                                                                             |
| `apps/api/src/meals/application/list-meals.spec.ts` | R2-R9: zone from the configuration or the default, the clock (fake timers), one day, the filter never given to the repository, failure propagated; menu `null`, editor menu, `updatedAt` in UTC, free text, Windows line endings, no seat fields; filter that leaves nothing out, one or several allergens, each diet, both, no dish that suits, free text unfiltered, every meal kept with a filter; order, days and times kept                                                                                                                                           |
| `apps/api/src/meals/infrastructure/prisma-meals.rep |
