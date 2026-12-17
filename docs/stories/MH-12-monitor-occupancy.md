# MH-12 — Monitor occupancy

|                |                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| **Status**     | Done: API and web app complete and tested (built with the floor plan in release 1, E2E in release 2) |
| **Depends on** | MH-02 (slots and tables), MH-01 (bookings and their seats on the tables), MH-58 (auth, `RolesGuard`) |

## User story

**Business value:** 930

As an employee,  
I want to see the booked and remaining capacity of every time slot,  
so that I can monitor demand and prepare accordingly.

### Clarifications

No approved clarifications yet.

Team assumptions:

- _Warden:_ the warden can do everything an employee can, so both `EMPLOYEE` and `WARDEN` see the occupancy.
- _Booked and remaining capacity:_ the booked capacity is the seats assigned to bookings on the tables of the slot; the remaining capacity is the seats still free. Both are given for the whole slot and for each table, because the seats of a booking are assigned table by table (MH-01).
- _Which bookings hold seats:_ the same rule as the free seats the hikers see (MH-04): `CONFIRMED` and `PENDING` bookings hold their seats; `REJECTED` and `CANCELLED` (MH-08) bookings hold none.
- _Shared tables:_ slots of the same day that overlap in time share their tables, so a booking of an overlapping slot also takes seats in the slot shown.
- _Every time slot:_ the staff see the occupancy of each slot in the schedule of a day (`/staff/slots`), and the details of one slot in its floor plan.

## Requirements

| #   | Requirement                                                                                                     | Status | Implemented in                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------- |
| R1  | Only the staff (`EMPLOYEE`, `WARDEN`) see the occupancy of a slot (`401` without a session, `403` for a hiker)  | Done   | `SlotsController.floor` (class `@Roles('EMPLOYEE', 'WARDEN')`)                     |
| R2  | The booked and remaining seats of the whole slot, out of its capacity                                           | Done   | `GET /api/slots/:id/floor`, `buildFloorPlan` (`totals`)                            |
| R3  | The booked and remaining seats of each table of the slot                                                        | Done   | `buildFloorPlan` (`tables[].occupiedSeats`, `freeSeats`)                           |
| R4  | The groups that hold the seats: who booked, party size, status and tables; a party on two tables is one group   | Done   | `buildFloorPlan` (`groups`, `groupLabel`), `totals.confirmedGroups`, `splitGroups` |
| R5  | Confirmed and pending bookings hold seats; rejected and cancelled ones do not                                   | Done   | `PrismaSlotsRepository.findFloorAllocations`                                       |
| R6  | The bookings of the slots that overlap in time count on the shared tables                                       | Done   | `PrismaSlotsRepository.findFloorAllocations`                                       |
| R7  | An unknown slot is `404`; an id that is not a number is `400`                                                   | Done   | `SlotsService.floorPlan`, `ParseIntPipe`                                           |
| R8  | Web app: every slot of the day shows its seats taken out of all its seats, and the fill of each table by colour | Done   | `SlotSchedule` (`SlotSeats`, `ScheduleTables`), `tableFill`, `SlotsPage`           |
| R9  | Web app: the floor plan of a slot shows its tables, seats taken and free, and the groups seated there           | Done   | `FloorPlanPage` (`/staff/slots/:id/floor`), `FloorTables`, `FloorGroups`           |
| R10 | Web app: the staff home page shows the seats booked and available of the next slot of today (team addition)     | Done   | `StaffGlance` (`NextSlotCard`)                                                     |

### Decisions

- **One endpoint, the floor plan.** `GET /api/slots/:id/floor` answers both what the story asks (booked and remaining seats) and where each group sits. The schedule of `/staff/slots` reads it for each slot instead of a second endpoint with the totals only, so the numbers of the card and of the floor plan always agree.
- **Remaining seats never negative.** `freeSeats` is `max(capacity - occupied, 0)` for each table; the totals are the sums of the tables.
- **Groups labelled by booking id.** The groups are `A`, `B`, … `Z`, `AA`, … in the order of their booking ids, so a group keeps its label while the bookings do not change. The web app shows the initial of who booked on the seats, numbered when two groups share it.
- **Pending bookings.** A `PENDING` booking holds its seats (its confirmation email is on its way, MH-03), so it is counted in the occupancy and shown with a `pending` tag, but it is not a confirmed group.
- **Read only.** The story only monitors the occupancy: nothing is locked and nothing is written. Changing a reservation from the floor plan is MH-13.
- **Error handling.** `400` for an id that is not a number (`ParseIntPipe`), `401` without a session, `403` for a hiker, `404` for an unknown slot. An id out of the database range (`<= 0` or `> 2_147_483_647`) finds no slot and is `404`, without querying the bookings.
- **Colour is not the only signal.** Each table of the schedule also says `free`, `partly taken` or `full` in its text, and a legend above the schedule explains the colours.
- **Language.** All API messages and UI labels are in English.

## How it works

1. `GET /api/slots/:id/floor` arrives with the session cookie. `AuthGuard` checks the session, `RolesGuard` the `EMPLOYEE` or `WARDEN` role, `ParseIntPipe` the id.
2. `SlotsService.floorPlan` reads the slot with its tables (`404` if it does not exist).
3. `PrismaSlotsRepository.findFloorAllocations` reads, with one parameterized query, the seats assigned on the tables of the slot (`booking_tables`) by the `CONFIRMED` and `PENDING` bookings of every slot of the same day that overlaps it in time, with who booked and the time of the slot they booked.
4. `buildFloorPlan` (domain, pure) groups the rows by booking, labels the groups, sums the seats taken at each table and computes the free seats and the totals.
5. The web app reads the plan with `useFloorPlan` (`['slots', 'floor', id]`): the schedule card shows `3 tables · 7/12 seats taken` and colours each table, the floor plan page draws the tables and lists the groups.

A slot with tables of 2, 4 and 6 seats, booked by Mario Rossi (4 people) and Anna Bianchi (3 people):

| Table | Capacity | Taken | Free | Fill         | Groups |
| ----- | -------- | ----- | ---- | ------------ | ------ |
| 1     | 2        | 0     | 2    | free         | —      |
| 2     | 4        | 4     | 0    | full         | A (4)  |
| 3     | 6        | 3     | 3    | partly taken | B (3)  |
| Total | 12       | 7     | 5    |              |        |

## API

### `GET /api/slots/:id/floor`

The floor plan of a slot: its tables with the seats taken and free, the groups seated there, and the totals. Session cookie required, `EMPLOYEE` or `WARDEN`.

| Parameter | Type    | Rules                    |
| --------- | ------- | ------------------------ |
| `id`      | integer | The slot id, in the path |

```bash
curl -b cookies.txt http://localhost:3000/api/slots/12/floor
```

Response `200 OK`:

```json
{
  "slot": { "id": 12, "date": "2026-12-07", "startTime": "19:00", "endTime": "21:00" },
  "tables": [
    { "tableNumber": 1, "capacity": 2, "occupiedSeats": 0, "freeSeats": 2, "groups": [] },
    {
      "tableNumber": 2,
      "capacity": 4,
      "occupiedSeats": 4,
      "freeSeats": 0,
      "groups": [{ "label": "A", "seats": 4 }]
    },
    {
      "tableNumber": 3,
      "capacity": 6,
      "occupiedSeats": 3,
      "freeSeats": 3,
      "groups": [{ "label": "B", "seats": 3 }]
    }
  ],
  "groups": [
    {
      "label": "A",
      "bookingId": 31,
      "fullName": "Mario Rossi",
      "partySize": 4,
      "status": "CONFIRMED",
      "startTime": "19:00",
      "endTime": "21:00",
      "tables": [{ "tableNumber": 2, "seats": 4 }]
    },
    {
      "label": "B",
      "bookingId": 32,
      "fullName": "Anna Bianchi",
      "partySize": 3,
      "status": "PENDING",
      "startTime": "19:00",
      "endTime": "21:00",
      "tables": [{ "tableNumber": 3, "seats": 3 }]
    }
  ],
  "totals": {
    "capacity": 12,
    "occupiedSeats": 7,
    "freeSeats": 5,
    "confirmedGroups": 1,
    "splitGroups": 0
  }
}
```

`startTime` and `endTime` of a group are those of the slot it booked, which can be an overlapping slot.

### Errors

| Status | When                     | `message`                                        |
| ------ | ------------------------ | ------------------------------------------------ |
| `400`  | The id is not a number   | `Validation failed (numeric string is expected)` |
| `401`  | No active session cookie | `Not authenticated`                              |
| `403`  | The user is a hiker      | `Operation not allowed for your role`            |
| `404`  | The slot does not exist  | `Slot not found`                                 |

## Web app

- **Time slots** (`/staff/slots`). Each slot card of the day says how many tables it has and how many seats are taken: `3 tables · 7/12 seats taken` (`1/4 seat taken` in the singular, `Loading seats…` while the plan is on its way, the seats only if it fails). Each table is coloured green when free, yellow when partly taken and red when full, and its text says so (`Table 3 · 6 seats, partly taken`); a legend `Table colours` (Free, Partly taken, Full) explains the colours. Until the plan arrives, or if it fails, the tables stay neutral. A **Floor plan** button (`Floor plan of 19:00–21:00`) opens the plan of the slot.
- **Floor plan** (`/staff/slots/:id/floor`, `FloorPlanPage`). Two sections:
  - **Tables**: `3 tables · 7 / 12 seats taken`, then each table with its seats drawn on two sides, `3 / 6 taken` or `full`, and the capacity and free seats. The seats of a group take its colour and initial when the group is selected, or when **Show all groups** is on.
  - **Groups**: `2 groups · 7 guests`, then one row per group with its mark, name, people and tables (`T2 · 4`, `on 2 tables` for a split party) and a `pending` tag for a booking not confirmed yet. Selecting a row (or a seat) highlights the tables of the group and shows its assignment; several groups can be selected. From a selected group the staff can change the reservation (MH-13).
  - A slot with no bookings shows every seat free and says nobody has booked it; a slot without tables says `No tables yet: hikers cannot book this slot.`.
- **Home page** (`/`, staff). The **Next slot** card shows the time of the next slot of today, `5 / 12 booked`, `7 seats available` and a bar of the occupancy, and links to its floor plan.
- **Feedback & accessibility.** `Loading the floor plan…` with `role="status"`; errors with `role="alert"`: `Slot not found`, the session expired message (`401`), the API message for a `403`, a generic message otherwise. The seats have an accessible name (`Group M, table 2, 4 seats`), the group rows are toggle buttons (`aria-pressed`), and the colour of a table is always also written.
- **Role restrictions.** A visitor is asked to sign in with a staff account; a hiker reads `This page is for the hut staff.`. In both cases the plan is not requested.

## Data model

No change. The occupancy is read from the tables of MH-01 and MH-02:

| Table            | Role                                                             |
| ---------------- | ---------------------------------------------------------------- |
| `slots`          | Date and times of the slot, and of the slots that overlap it     |
| `slot_tables`    | The tables of the slot and their seats (the capacity)            |
| `booking_tables` | The seats assigned to each booking on each table (the occupancy) |
| `bookings`       | Party size and status (`CONFIRMED`, `PENDING` hold seats)        |
| `hikers`         | The name of who booked, shown on the group                       |

## Code map

| Path                                                                           | Content                                                                                      |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `packages/shared/src/floor.ts`                                                 | `FloorPlan`, `FloorTable`, `FloorGroup`, `FloorTotals`, `FloorBookingStatus`                 |
| `apps/api/src/slots/domain/floor-plan.ts`                                      | `buildFloorPlan`, `groupLabel`, `FloorAllocation`: seats taken and free, groups, totals      |
| `apps/api/src/slots/application/slots.service.ts`                              | `SlotsService.floorPlan`: `404` for an unknown slot, then the plan                           |
| `apps/api/src/slots/application/slots.repository.port.ts`                      | `SlotsRepository.findFloorAllocations` port                                                  |
| `apps/api/src/slots/infrastructure/prisma-slots.repository.ts`                 | `findFloorAllocations`: the seats of the confirmed and pending bookings of overlapping slots |
| `apps/api/src/slots/presentation/slots.controller.ts`                          | `GET /api/slots/:id/floor`, staff only                                                       |
| `apps/web/src/api/slots.ts`, `apps/web/src/api/useSlots.ts`                    | `fetchFloorPlan`, `useFloorPlan`                                                             |
| `apps/web/src/components/SlotSchedule.tsx`                                     | `SlotSeats` (seats taken of a slot), `ScheduleTables` (fill of each table), legend, link     |
| `apps/web/src/lib/tableFill.ts`                                                | `tableFill`, `takenLabel`, `FILL_LABELS`, `LEGEND_LABELS`                                    |
| `apps/web/src/pages/FloorPlanPage.tsx`, `FloorPlanPage.css`                    | The floor plan page, its states and access messages                                          |
| `apps/web/src/components/FloorTables.tsx`, `FloorGroups.tsx`, `GroupBadge.tsx` | The tables with their seats, the list of groups, the coloured mark of a group                |
| `apps/web/src/lib/floorLabels.ts`, `apps/web/src/lib/floorPalette.ts`          | Texts of the plan, error messages, group marks; colours of the groups and their contrast     |
| `apps/web/src/components/StaffGlance.tsx`                                      | `NextSlotCard`: seats booked and available of the next slot on the staff home page           |

## Testing

Run unit tests:

```bash
npm run test -w @mountain-hut/api
npm run test -w @mountain-hut/web
```

Run end-to-end tests:

```bash
docker compose up --build -d --wait
npm run test:e2e
```

| Spec                                                                                          | Covers                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api/src/slots/domain/floor-plan.spec.ts`                                                | No bookings (every seat free); seats taken and free per table; totals; a group on two tables; groups per table; labels by booking id and after `Z`; pending bookings; overlapping slots; never negative free seats |
| `apps/api/src/slots/application/slots.service.spec.ts`                                        | `floorPlan`: `NOT_FOUND` for an unknown slot; the plan built from the slot and its allocations                                                                                                                     |
| `apps/api/src/slots/infrastructure/prisma-slots.repository.spec.ts`                           | `findFloorAllocations`: maps the rows; empty list; confirmed and pending only; overlapping slots; bound parameter; invalid ids answer `[]` without querying                                                        |
| `apps/api/src/slots/presentation/slots.controller.spec.ts`                                    | `GET /slots/:id/floor`: `200` for the staff, `403` for a hiker, `400` for a non-numeric id, `404` for an unknown slot, without calling the service when refused                                                    |
| `apps/web/src/lib/tableFill.test.ts`                                                          | Free, partly taken and full; `seat`/`seats taken`; spoken and legend labels                                                                                                                                        |
| `apps/web/src/lib/floorLabels.test.ts`, `floorPalette.test.ts`                                | Texts of the plan, error messages, group marks; group colours, cyclic palette, contrast                                                                                                                            |
| `apps/web/src/pages/SlotsPage.test.tsx`                                                       | Seats taken on each slot card, table colours and legend, `Loading seats…`, neutral tables when the plan fails, Floor plan link                                                                                     |
| `apps/web/src/components/FloorTables.test.tsx`, `FloorGroups.test.tsx`, `GroupBadge.test.tsx` | Tables ordered, seats taken and free, seats of the selected groups, toggling; group rows, pending tag, assignment, marks                                                                                           |
| `apps/web/src/pages/FloorPlanPage.test.tsx`                                                   | Visitor and hiker without request; loading, `404`, `401`, `500`; slot without tables or bookings; tables, groups, split party, pending group; Show all groups; selecting groups                                    |
| `apps/web/src/pages/HomePage.test.tsx`                                                        | Next slot card with seats booked and available, link to its floor plan, error when the plan fails                                                                                                                  |
| `e2e/tests/api/floor-plan.spec.ts`                                                            | API: `401`, `403` hiker, `200` employee and warden, `404`, `400`; an empty slot; seats per table and groups; agrees with the free seats the hikers see; split party; full slot; pending, cancelled, rejected       |
| `e2e/tests/web/occupancy.spec.ts`                                                             | Browser: seats taken and fill of each table on Time slots, singular; floor plan with tables, groups, pending tag and selection; split party; empty slot; staff only                                                |

### Try it manually

1. Start the stack with `docker compose up --build` and seed the demo data (`npm run prisma:seed -w @mountain-hut/api`), or run a release (demo data included).
2. Sign in at http://localhost:3000 as `employee@mountainhut.com` (`Password123!`).
3. Open **Time slots** on Monday 7 December 2026 (`/staff/slots?date=2026-12-07`): each slot says `… tables · x/y seats taken` and its tables are green, yellow or red.
4. Press **Floor plan** on a slot with bookings: the tables show the seats taken, the groups list who booked. Select a group, then **Show all groups**.
5. As a hiker, book the slot for a party, then reload the floor plan as the employee: the seats taken grow and the new group appears. Cancel the booking (MH-08): its seats are free again.
6. With curl: sign in as the employee, then `curl -b cookies.txt http://localhost:3000/api/slots/<id>/floor`.

## Open points

- The schedule and the floor plan are read when the page opens (and when the window gets the focus again); they do not refresh on their own while the page stays open.
- No integration test on PostgreSQL for `findFloorAllocations`: the query is covered by the repository unit tests and by the API E2E tests against the Docker stack.
