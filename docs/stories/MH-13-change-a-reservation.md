# MH-13 — Change a reservation

|                |                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**     | API and web app complete; integration and E2E tests done; web unit tests pending                                                         |
| **Depends on** | MH-01 (seat allocation), MH-02 (staff roles, tables of a slot), MH-03 (change email), MH-05 (party requirements), MH-07 (staff bookings) |

## User story

**Business value:** 920

As an employee,  
I want to modify the details of a reservation,  
so that I can manage last minute issues.

### Notes

It should be possible to:

- rearrange people across tables (e.g. to make room after a cancelation);
- add new people to a party;
- change / add dietary restrictions or allergies.

### Clarifications

No approved clarifications yet.

Team assumptions:

- _Warden:_ the warden can do everything an employee can, so both `EMPLOYEE` and `WARDEN` change reservations.
- _Which reservations:_ any active reservation (`CONFIRMED` or `PENDING`), made online by a hiker or entered by the staff (MH-07). Cancelled and rejected bookings cannot be changed.
- _Time limit:_ as for the staff reservations of MH-07, the only limit is the start of the slot. The 48 hours of the hikers' changes (MH-06) do not apply: the story is about last minute issues.
- _Tables:_ the employee places one reservation at a time, choosing its tables and the seats at each table. To make room, the employee first moves the other party, then the one that needs the room.
- _Party size:_ people can be added or removed.
- _Slot:_ the slot of a reservation does not change here; a hiker can still move a booking with MH-06.
- _Email:_ every change is notified to the hiker with the MH-06 change email, as for a change made by the hiker. A temporary hiker (MH-07) has no email and gets nothing.

## Requirements

| #   | Requirement                                                                                                | Status | Implemented in                                                           |
| --- | ---------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------ |
| R1  | Only the staff (`EMPLOYEE`, `WARDEN`) read and change reservations of any hiker                            | Done   | `StaffBookingsController` (`@Roles('EMPLOYEE', 'WARDEN')`)               |
| R2  | Rearrange the party across the tables of its slot, with the seats at each table; the seats must be free    | Done   | `changeStaffBookingSchema`, `decideStaffChange`, `ChangeStaffBooking`    |
| R3  | Add or remove people; the party stays at its tables while it fits there, otherwise it is seated with MH-01 | Done   | `decideStaffChange` (`canAccommodatePartyChange`), `ChangeStaffBooking`  |
| R4  | Change, add or remove the dietary restrictions and allergies (the MH-05 list)                              | Done   | `ChangeStaffBooking`, `BookingsRepository.replaceRequirements`           |
| R5  | Cancelled and rejected reservations cannot be changed                                                      | Done   | `ChangeStaffBooking`                                                     |
| R6  | No change after the beginning of the slot                                                                  | Done   | `decideStaffChange`                                                      |
| R7  | A refused change changes nothing; two changes on the same tables cannot overbook them                      | Done   | `ChangeStaffBooking` (one unit of work, booking and slot locks)          |
| R8  | The hiker receives the change by email, with the new tables, when they have an email                       | Done   | `ChangeStaffBooking`, `ConfirmationSender.sendChange` (MH-06)            |
| R9  | The staff read a reservation (slot, party, requirements, tables, hiker) before changing it                 | Done   | `GET /api/staff/bookings/:id`, `GetStaffBooking`, `findStaffReservation` |
| R10 | Web app: change a reservation from the staff pages                                                         | Done   | `FloorPlanPage`, `ChangeReservationDialog`                               |

### Decisions

- **Endpoints.** `GET /api/staff/bookings/:id` reads a reservation and `PATCH /api/staff/bookings/:id` changes it, next to `POST /api/staff/bookings` of MH-07. The hiker's change (`PATCH /api/bookings/:id`, MH-06) stays separate: it has other rules (48 hours, own bookings only, new slot).
- **Body.** Any combination of `partySize`, `requirements` and `tables`, at least one. `requirements` is the whole new list, as in MH-05: `[]` removes them all, a missing field keeps them. A `slotId` sent by the client is ignored.
- **Tables given by the staff.** Each table at most once, at least one seat each, and the seats must add up to the party (the new `partySize` when it is sent, the current one otherwise). Every table must belong to the slot of the reservation, and the seats asked must be free: the seats of the reservation itself count as free, so a party can also be split or regrouped on its own tables. The tables are stored as given, by table number.
- **Tables left to the system.** When `tables` is missing and the party size does not change, the party stays where it is (e.g. only the requirements change). When people are added or removed, the party keeps its own tables while it fits there; otherwise it is seated again with the MH-01 rules over the whole slot (`canAccommodatePartyChange`, as in MH-06 before issues #38 and #48). Unlike the hikers' changes, the staff's arrangement is not undone by a change of the requirements.
- **Status.** A change keeps the status: a `PENDING` reservation stays pending until its confirmation email is sent (MH-03).
- **Time limit.** Only the start of the slot (`startsAt <= now` answers `422`), as in MH-07.
- **Error codes.** `422` for a request that cannot be right whatever the other bookings (seats not adding up to the party, a table that is not in the slot, a started slot); `409` when the seats are taken by other bookings or the reservation is cancelled or rejected.
- **Concurrency.** One transaction: the booking row is locked first, then its slot (the MH-01 lock, which also locks the overlapping slots sharing its tables), the same order as the hikers' changes (MH-06). Two changes asking for the last seats of a table run one after the other, and the second is refused.
- **Email.** After the commit and not awaited, with the retries of MH-03, the MH-06 change email (`BOOKING_CHANGE`). For a hiker without email the notification is skipped.
- **Tables in the emails.** The booking emails (confirmation and change, one shared template) show where the party sits, after the number of people: `Table: 2` when the whole party sits at one table, `Tables: 1 (3 people), 4 (1 person)` when it is split. The tables are read when the email is sent, so a change email shows the tables after the change. The row is left out when the booking has no table.
- **Data model.** No change: the MH-23 changes to the database (`hikes.party_size`, `hike_party_members`) concern the hikes, not the bookings.
- **Language.** All API messages are in English.

## How it works

### Change of a reservation

1. `PATCH /api/staff/bookings/:id` arrives with the session cookie. `AuthGuard` checks the session, `RolesGuard` the `EMPLOYEE` or `WARDEN` role, `ParseIntPipe` the id and `ZodValidationPipe(changeStaffBookingSchema)` the body (`400`).
2. In one transaction, `ChangeStaffBooking`:
   1. locks the booking (`404 Booking not found`), refuses a cancelled or rejected one (`409`);
   2. locks its slot and computes its start in the hut time zone;
   3. reads where the party sits now and the free seats of each table of the slot, the seats of the booking counted as free;
   4. asks `decideStaffChange` for the new tables: `422` if the slot has started, if the seats do not add up to the party or a table is not in the slot; `409` if a table or the slot has not enough free seats;
   5. replaces the table assignments, stores the party size and, when sent, replaces the requirements.
3. After the commit, the change email is sent to the hiker, not awaited.

### Rearranging to make room

Tables of 4 and 6 seats. Bruno's party of 4 sits at table 1, Anna's party of 2 at table 2. A party of 6 arrives: there is no table with 6 free seats.

1. `PATCH /api/staff/bookings/<Bruno>` with `{ "tables": [{ "tableNumber": 2, "assignedSeats": 4 }] }`: Bruno joins Anna at table 2 (6 seats).
2. Table 1 is now free, but it has only 4 seats: the new party is entered with MH-07 and split, or the employee moves Anna instead, depending on the hall.

## API

### `GET /api/staff/bookings/:id`

The reservation as the staff see it before changing it. Any status. Session cookie, role `EMPLOYEE` or `WARDEN`.

```bash
curl -b cookies.txt http://localhost:3000/api/staff/bookings/42
```

Response `200 OK`:

```json
{
  "id": 42,
  "slotId": 7,
  "date": "2026-12-10",
  "startTime": "19:00",
  "endTime": "21:00",
  "partySize": 4,
  "status": "CONFIRMED",
  "requirements": [{ "restrictions": ["VEGAN"], "allergies": false, "description": "" }],
  "tables": [{ "tableNumber": 2, "assignedSeats": 4 }],
  "hiker": { "id": 15, "fullName": "Mario Rossi", "email": null, "phone": "+39 333 1234567" }
}
```

`email` is `null` for a temporary hiker. Date and times are the hut's local time.

### `PATCH /api/staff/bookings/:id`

Changes a reservation. Session cookie, role `EMPLOYEE` or `WARDEN`. At least one field.

| Field          | Type    | Rules                                                                                               |
| -------------- | ------- | --------------------------------------------------------------------------------------------------- |
| `partySize`    | integer | Optional. Positive, at most the max DB integer                                                      |
| `requirements` | array   | Optional. The whole new MH-05 list, at most 20 entries; `[]` removes them all                       |
| `tables`       | array   | Optional. At least one `{ tableNumber, assignedSeats }`, positive integers, each table at most once |

When both `partySize` and `tables` are sent, the seats must add up to `partySize` (`400`); when only `tables` is sent, they must add up to the current party size (`422`).

Move a party to two tables:

```bash
curl -b cookies.txt -X PATCH -H 'Content-Type: application/json' \
  http://localhost:3000/api/staff/bookings/42 \
  -d '{"tables":[{"tableNumber":1,"assignedSeats":2},{"tableNumber":3,"assignedSeats":2}]}'
```

Add a person with a nut allergy:

```bash
curl -b cookies.txt -X PATCH -H 'Content-Type: application/json' \
  http://localhost:3000/api/staff/bookings/42 \
  -d '{"partySize":5,"requirements":[{"restrictions":["NUT_FREE"],"allergies":false,"description":""}]}'
```

Response `200 OK`, the reservation after the change:

```json
{
  "id": 42,
  "slotId": 7,
  "partySize": 5,
  "status": "CONFIRMED",
  "requirements": [{ "restrictions": ["NUT_FREE"], "allergies": false, "description": "" }],
  "tables": [{ "tableNumber": 3, "assignedSeats": 5 }]
}
```

### Errors

| Endpoint | Status | When                                                      | `message`                                                                        |
| -------- | ------ | --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| both     | `400`  | The id is not a number                                    | `Validation failed (numeric string is expected)`                                 |
| `PATCH`  | `400`  | The body breaks the schema                                | `Invalid data`                                                                   |
| both     | `401`  | No valid session                                          | `Not authenticated`                                                              |
| both     | `403`  | The user is a hiker                                       | `Operation not allowed for your role`                                            |
| both     | `404`  | The booking does not exist                                | `Booking not found`                                                              |
| `PATCH`  | `409`  | The booking is cancelled / rejected                       | `A cancelled booking cannot be changed` / `A rejected booking cannot be changed` |
| `PATCH`  | `409`  | A table asked has not enough free seats                   | `Not enough free seats at table <n>`                                             |
| `PATCH`  | `409`  | The slot has not enough free seats for the new party size | `Insufficient seats available for the updated booking`                           |
| `PATCH`  | `422`  | The slot has already started                              | `The slot has already started`                                                   |
| `PATCH`  | `422`  | The seats of `tables` do not add up to the current party  | `The assigned seats must add up to the party size`                               |
| `PATCH`  | `422`  | A table asked is not in the slot of the reservation       | `Table <n> is not in the slot`                                                   |

## Web app

- **Route**: `/staff/slots/:id/floor`. Open a group in the side list, then "Change reservation". Once the slot has started the button is disabled and says why.
- **Dialog** (`ChangeReservationDialog`): hiker, phone and slot; "Number of people" up to the free seats of the slot plus the party's own, which can also be typed; the dietary requirements (`RequirementsEditor`). The dialog has no choice of tables: the tables are always left to the seat assignment of the system (the party keeps its own tables while it fits there, otherwise it is seated again with MH-01), and the dialog never sends `tables`. The API still accepts `tables` (see above).
- **Saving**: only what changed is sent. A seating that does not add up to the party is reported inline. On success a toast says "Reservation updated." and the floor plan reloads. A refusal of the API is shown in the dialog, with the edits kept and the plan reloaded.
- **Leaving**: "Close", `Escape` and the backdrop ask "Discard your changes?" when something changed, in a popup above the dialog (`ConfirmDialog`, as in MH-10): the page gets darker and the reservation cannot be edited until the question is answered. "Keep editing", `Escape`, its × and a click outside it go back to the changes; "Discard" closes the dialog.

## Data model

No change. Tables used: `bookings` (`party_size`), `booking_tables` (replaced on every change), `party_requirements` (replaced when sent), `notifications` (`BOOKING_CHANGE`).

## Code map

| Path                                                                        | Content                                                                                            |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `apps/web/src/components/ChangeReservationDialog.tsx` / `.css`              | The dialog                                                                                         |
| `apps/web/src/pages/FloorPlanPage.tsx`, `components/FloorGroups.tsx`        | Entry from the floor plan                                                                          |
| `apps/web/src/api/staffBookings.ts`, `useStaffBookings.ts`                  | Read and change of a reservation                                                                   |
| `apps/web/src/components/GuestStepper.tsx`                                  | Optional `min`, button names and typing                                                            |
| `apps/web/src/lib/slotStart.ts`                                             | `hasSlotStarted`                                                                                   |
| `packages/shared/src/staff-bookings.ts`                                     | `tableAssignmentSchema`, `changeStaffBookingSchema`, `ChangeStaffBookingInput`, `StaffReservation` |
| `apps/api/src/bookings/domain/staff-change-policy.ts`                       | `decideStaffChange`: time limit, tables given by hand, tables left to the system                   |
| `apps/api/src/bookings/application/change-staff-booking.ts`                 | `ChangeStaffBooking`: locks, decision, storage, change email after the commit                      |
| `apps/api/src/bookings/application/get-staff-booking.ts`                    | `GetStaffBooking`: the reservation for the staff, `404` when missing                               |
| `apps/api/src/bookings/application/bookings.repository.port.ts`             | `findBookingTables`, `findStaffReservation`                                                        |
| `apps/api/src/bookings/infrastructure/prisma-bookings.repository.ts`        | Prisma implementation of the two new queries                                                       |
| `apps/api/src/bookings/presentation/staff-bookings.controller.ts`           | `GET` and `PATCH /api/staff/bookings/:id`                                                          |
| `apps/api/src/notifications/templates/booking-confirmation.ts`              | `tables` in `BookingConfirmationData`, `Table`/`Tables` row of the confirmation and change emails  |
| `apps/api/src/notifications/infrastructure/booking-confirmation.adapter.ts` | Reads the tables of the booking for the emails, by table number                                    |
| `apps/api/src/bookings/bookings.module.ts`                                  | `GetStaffBooking` and `ChangeStaffBooking` providers                                               |

## Testing

Run unit tests:

```bash
npm run test -w @mountain-hut/shared
npm run test -w @mountain-hut/api
```

Run integration tests against PostgreSQL:

```bash
docker compose up -d db
npm run test:int
```

Run the E2E tests on the Docker Compose stack:

```bash
docker compose up --build -d --wait
npm run test:e2e -- tests/api/staff-booking-change.spec.ts tests/web/change-reservation.spec.ts
```

| Spec                                                                             | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/staff-bookings.spec.ts`                                     | Black box. Each field alone and together, `[]` requirements, unknown `slotId` dropped; empty body, empty or repeated tables, seats not adding up to `partySize`, zero, decimal and text values; MAX_DB_INT and 20/21 requirements                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `apps/api/src/bookings/domain/staff-change-policy.spec.ts`                       | Black box of `decideStaffChange`: start of the slot (1 ms before, at, after) checked first; tables by hand (sorted, split, last free seat, mismatch, unknown table, one seat too many); tables left to the system (kept, shrunk, grown on own tables, reseated, not enough seats)                                                                                                                                                                                                                                                                                                                                                                                         |
| `apps/api/src/bookings/application/change-staff-booking.spec.ts`                 | Black box (R2–R8): each kind of change, `404`/`409`/`422` cases, pending and other hikers' bookings, email sent and not awaited, none on refusal. White box: everything in one unit of work, booking locked before the slot, own seats free, nothing written on refusal, email after the commit                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/api/src/bookings/application/get-staff-booking.spec.ts`                    | Black box (R9): reservation returned, `404`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `apps/api/src/bookings/presentation/staff-bookings.controller.spec.ts`           | Black box of `GET`/`PATCH /staff/bookings/:id`: `EMPLOYEE`/`WARDEN` `200`, hiker `403`, `400` for the id and the body without calling the use case, every error of the Errors table                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/api/src/bookings/infrastructure/prisma-bookings.repository.spec.ts`        | White box of `findBookingTables` and `findStaffReservation`: order of tables and requirements, hut-local date and times, temporary hiker without email, invalid ids without a query                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/api/src/notifications/templates/booking-confirmation.spec.ts`              | Black box: `Table` row in the confirmation and change emails, split party with the people per table (text and HTML), after the people, omitted without tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `apps/api/src/notifications/infrastructure/booking-confirmation.adapter.spec.ts` | White box: the tables read by table number and passed to the change email                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `apps/api/test/staff-booking-change.int-spec.ts`                                 | Real PostgreSQL: making room by moving a party first, split over chosen tables, table of another slot, grown party kept or reseated, not enough seats with nothing changed, freed seats, requirements replaced with tables kept, started slot, cancelled booking, two moves for the last seats of a table at the same time, change email only to a hiker with an email and with the new tables, reading a reservation                                                                                                                                                                                                                                                     |
| `e2e/tests/api/staff-booking-change.spec.ts`                                     | R1–R9 over HTTP: `401`; `403` for a hiker, also on their own booking; the reservation read by employee and warden; `404` and `400`; making room as in the story, split and regrouped, a full table (`409`), seats not adding up and a table of another slot (`422`), two moves for the last seats at once (`200` + `409`); a party grown or shrunk at its table, reseated, people and tables together, not enough seats (`409`); requirements replaced with the tables kept, `[]`; empty body and mismatch (`400`), the slot never changed, cancelled and rejected (`409`), started slot (`422`), a pending reservation kept pending; the change email with the new table |
| `apps/web/src/components/ChangeReservationDialog.test.tsx`                       | Web app (R10): tables chosen by hand (no seat added while the whole party is seated, only for the people without one, typed numbers kept within the free seats); leaving: closes at once without changes; with changes, the "Discard your changes?" popup with the dialog inert under it and Keep editing focused; Keep editing, `Escape` and a click outside go back with the changes kept; `Escape` and the backdrop of the dialog ask too; Discard closes                                                                                                                                                                                                              |
| `e2e/tests/web/change-reservation.spec.ts`                                       | R10 in the browser: from the floor plan, open a group and **Change reservation**; move a party to other tables with the steppers (toast, the floor plan updated); add a person; "Nothing has changed" and "Seat all 4 people" inline; the discard popup (the dialog unusable under it, Escape and Keep editing go back, Discard closes); a refusal of the API shown in the dialog (the hiker cancelled meanwhile); the button disabled with its reason once the slot has started                                                                                                                                                                                          |

### Try it manually

1. Start the stack with `docker compose up --build -d`.
2. Log in as an employee and keep the cookies: `curl -c cookies.txt -H 'Content-Type: application/json' http://localhost:3000/api/auth/login -d '{"email":"<employee email>","password":"<password>"}'`.
3. Pick a slot that has not started with `curl -b cookies.txt http://localhost:3000/api/slots`, then open its floor plan with `curl -b cookies.txt http://localhost:3000/api/slots/<id>/floor` and note a `bookingId`.
4. Read it with `curl -b cookies.txt http://localhost:3000/api/staff/bookings/<bookingId>`.
5. Move it with `PATCH /api/staff/bookings/<bookingId>` and a `tables` list (see API), then read the floor plan again: the group is at the new tables.
6. Add a person with `{"partySize": <n + 1>}` and change the requirements; the change email is in Mailpit at http://localhost:8025.
7. Try a table of another slot (`422`) and a table that is full (`409`).

## Open points

- **Web unit tests.** `ChangeReservationDialog.test.tsx` covers the dialog; the floor plan entry (`FloorGroups`, `FloorPlanPage`) has no MH-13 unit test yet. The E2E tests write a started slot with `startSlot` (`e2e/fixtures/db.ts`): nobody can book a slot that has started.
- **Swaps in one request.** Two parties that swap tables in a full slot need a free table in between, since each request moves one reservation. If the hut asks for swaps, a request that rearranges several reservations of a slot at once would be needed.
