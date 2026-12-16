# MH-13 — Change a reservation

|                |                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**     | API, web app and E2E tests updated to the clarification (no tables by hand)                                                              |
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

- The system does not allow to rearrange individual people or directly move them to other tables.
- When people are added/removed to a party the usual algorithm should be used to possibly re-arrange them.

Team assumptions:

- _Warden:_ the warden can do everything an employee can, so both `EMPLOYEE` and `WARDEN` change reservations.
- _Which reservations:_ any active reservation (`CONFIRMED` or `PENDING`), made online by a hiker or entered by the staff (MH-07). Cancelled and rejected bookings cannot be changed.
- _Time limit:_ as for the staff reservations of MH-07, the only limit is the start of the slot. The 48 hours of the hikers' changes (MH-06) do not apply: the story is about last minute issues.
- _Party size:_ people can be added or removed.
- _Slot:_ the slot of a reservation does not change here; a hiker can still move a booking with MH-06.
- _Email:_ every change is notified to the hiker with the MH-06 change email, as for a change made by the hiker. A temporary hiker (MH-07) has no email and gets nothing.

## Requirements

| #   | Requirement                                                                                    | Status | Implemented in                                                           |
| --- | ---------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------ |
| R1  | Only the staff (`EMPLOYEE`, `WARDEN`) read and change reservations of any hiker                | Done   | `StaffBookingsController` (`@Roles('EMPLOYEE', 'WARDEN')`)               |
| R2  | No tables chosen by hand: the staff cannot move people to other tables (clarification)         | Done   | `changeStaffBookingSchema` (no `tables` field)                           |
| R3  | Add or remove people; the party is seated again with the usual MH-01 algorithm (clarification) | Done   | `decideStaffChange` (`canAccommodatePartyChange`), `ChangeStaffBooking`  |
| R4  | Change, add or remove the dietary restrictions and allergies (the MH-05 list)                  | Done   | `ChangeStaffBooking`, `BookingsRepository.replaceRequirements`           |
| R5  | Cancelled and rejected reservations cannot be changed                                          | Done   | `ChangeStaffBooking`                                                     |
| R6  | No change after the beginning of the slot                                                      | Done   | `decideStaffChange`                                                      |
| R7  | A refused change changes nothing; two changes on the same tables cannot overbook them          | Done   | `ChangeStaffBooking` (one unit of work, booking and slot locks)          |
| R8  | The hiker receives the change by email, with the new tables, when they have an email           | Done   | `ChangeStaffBooking`, `ConfirmationSender.sendChange` (MH-06)            |
| R9  | The staff read a reservation (slot, party, requirements, tables, hiker) before changing it     | Done   | `GET /api/staff/bookings/:id`, `GetStaffBooking`, `findStaffReservation` |
| R10 | Web app: change a reservation from the staff pages                                             | Done   | `FloorPlanPage`, `ChangeReservationDialog`                               |

### Decisions

- **Endpoints.** `GET /api/staff/bookings/:id` reads a reservation and `PATCH /api/staff/bookings/:id` changes it, next to `POST /api/staff/bookings` of MH-07. The hiker's change (`PATCH /api/bookings/:id`, MH-06) stays separate: it has other rules (48 hours, own bookings only, new slot).
- **Body.** `partySize`, `requirements` or both. `requirements` is the whole new list, as in MH-05: `[]` removes them all, a missing field keeps them. Other fields sent by the client, such as a `slotId` or `tables`, are dropped: a body with only those answers `400`.
- **Tables.** The staff never choose them (clarification). When people are added or removed, the party is seated again over the whole slot with the usual MH-01 algorithm, the seats of the reservation itself counted as free: the same `canAccommodatePartyChange(free, partySize)` as the hikers' changes (MH-06), so a party can move to a smaller table, be brought together or be split. When nobody is added or removed (only the requirements change, or the same `partySize` is sent), the party stays where it is.
- **Making room.** "Rearrange people across tables (e.g. to make room after a cancelation)" happens through the algorithm: the seats of a cancelled booking (MH-08) are free, so the next change of party size can use them.
- **Status.** A change keeps the status: a `PENDING` reservation stays pending until its confirmation email is sent (MH-03).
- **Time limit.** Only the start of the slot (`startsAt <= now` answers `422`), as in MH-07.
- **Error codes.** `422` when the slot has started; `409` when the free seats of the slot are not enough for the new party or the reservation is cancelled or rejected.
- **Concurrency.** One transaction: the booking row is locked first, then its slot (the MH-01 lock, which also locks the overlapping slots sharing its tables), the same order as the hikers' changes (MH-06). Two parties growing into the last free seats run one after the other, and the second is refused.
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
   4. asks `decideStaffChange` for the new tables: `422` if the slot has started; the same tables if nobody is added or removed; otherwise the MH-01 algorithm over the free seats of the slot, `409` if they are not enough;
   5. replaces the table assignments, stores the party size and, when sent, replaces the requirements.
3. After the commit, the change email is sent to the hiker, not awaited.

### Making room after a cancellation

Tables of 2, 4 and 6 seats. Anna's party of 2 sits at table 3, Bruno's party of 4 at table 2. Bruno's party becomes 6: no table has 6 free seats, so the algorithm would split it.

1. Anna cancels (MH-08): table 3 is free again.
2. `PATCH /api/staff/bookings/<Bruno>` with `{ "partySize": 6 }`: the algorithm seats Bruno's 6 at table 3, and table 2 is free.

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

| Field          | Type    | Rules                                                                         |
| -------------- | ------- | ----------------------------------------------------------------------------- |
| `partySize`    | integer | Optional. Positive, at most the max DB integer                                |
| `requirements` | array   | Optional. The whole new MH-05 list, at most 20 entries; `[]` removes them all |

The tables cannot be sent: they are chosen by the MH-01 algorithm when `partySize` changes, and stay as they are otherwise.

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

| Endpoint | Status | When                                                                      | `message`                                                                        |
| -------- | ------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| both     | `400`  | The id is not a number                                                    | `Validation failed (numeric string is expected)`                                 |
| `PATCH`  | `400`  | The body breaks the schema, or has neither `partySize` nor `requirements` | `Invalid data`                                                                   |
| both     | `401`  | No valid session                                                          | `Not authenticated`                                                              |
| both     | `403`  | The user is a hiker                                                       | `Operation not allowed for your role`                                            |
| both     | `404`  | The booking does not exist                                                | `Booking not found`                                                              |
| `PATCH`  | `409`  | The booking is cancelled / rejected                                       | `A cancelled booking cannot be changed` / `A rejected booking cannot be changed` |
| `PATCH`  | `409`  | The slot has not enough free seats for the new party size                 | `Insufficient seats available for the updated booking`                           |
| `PATCH`  | `422`  | The slot has already started                                              | `The slot has already started`                                                   |

## Web app

- **Route**: `/staff/slots/:id/floor`. Open a group in the side list, then "Change reservation". Once the slot has started the button is disabled and says why.
- **Dialog** (`ChangeReservationDialog`): hiker, phone and slot; "Number of people" up to the free seats of the slot plus the party's own, which can also be typed; the dietary requirements (`RequirementsEditor`). The dialog has no choice of tables: the tables are always left to the seat assignment of the system (when people are added or removed, the party is seated again with MH-01), and the dialog never sends `tables`.
- **Saving**: only what changed is sent. A seating that does not add up to the party is reported inline. On success a toast says "Reservation updated." and the floor plan reloads. A refusal of the API is shown in the dialog, with the edits kept and the plan reloaded.
- **Leaving**: "Close", `Escape` and the backdrop ask "Discard your changes?" when something changed, in a popup above the dialog (`ConfirmDialog`, as in MH-10): the page gets darker and the reservation cannot be edited until the question is answered. "Keep editing", `Escape`, its × and a click outside it go back to the changes; "Discard" closes the dialog.

## Data model

No change. Tables used: `bookings` (`party_size`), `booking_tables` (replaced on every change), `party_requirements` (replaced when sent), `notifications` (`BOOKING_CHANGE`).

## Code map

| Path                                                                        | Content                                                                                           |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `apps/web/src/components/ChangeReservationDialog.tsx` / `.css`              | The dialog                                                                                        |
| `apps/web/src/pages/FloorPlanPage.tsx`, `components/FloorGroups.tsx`        | Entry from the floor plan                                                                         |
| `apps/web/src/api/staffBookings.ts`, `useStaffBookings.ts`                  | Read and change of a reservation                                                                  |
| `apps/web/src/components/GuestStepper.tsx`                                  | Optional `min`, button names and typing                                                           |
| `apps/web/src/lib/slotStart.ts`                                             | `hasSlotStarted`                                                                                  |
| `packages/shared/src/staff-bookings.ts`                                     | `changeStaffBookingSchema`, `ChangeStaffBookingInput`, `StaffReservation`                         |
| `apps/api/src/bookings/domain/staff-change-policy.ts`                       | `decideStaffChange`: time limit, same tables or the MH-01 algorithm                               |
| `apps/api/src/bookings/application/change-staff-booking.ts`                 | `ChangeStaffBooking`: locks, decision, storage, change email after the commit                     |
| `apps/api/src/bookings/application/get-staff-booking.ts`                    | `GetStaffBooking`: the reservation for the staff, `404` when missing                              |
| `apps/api/src/bookings/application/bookings.repository.port.ts`             | `findBookingTables`, `findStaffReservation`                                                       |
| `apps/api/src/bookings/infrastructure/prisma-bookings.repository.ts`        | Prisma implementation of the two new queries                                                      |
| `apps/api/src/bookings/presentation/staff-bookings.controller.ts`           | `GET` and `PATCH /api/staff/bookings/:id`                                                         |
| `apps/api/src/notifications/templates/booking-confirmation.ts`              | `tables` in `BookingConfirmationData`, `Table`/`Tables` row of the confirmation and change emails |
| `apps/api/src/notifications/infrastructure/booking-confirmation.adapter.ts` | Reads the tables of the booking for the emails, by table number                                   |
| `apps/api/src/bookings/bookings.module.ts`                                  | `GetStaffBooking` and `ChangeStaffBooking` providers                                              |

## Testing

Run unit tests:

```bash
npm run test -w @mountain-hut/shared
npm run test -w @mountain-hut/api
npm run test -w @mountain-hut/web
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

| Spec                                                                             | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/staff-bookings.spec.ts`                                     | Black box. Each field alone and together, `[]` requirements, `slotId` and `tables` dropped; empty body or only `tables` (`400`), zero, negative, decimal and text party sizes; MAX_DB_INT and 20/21 requirements                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `apps/api/src/bookings/domain/staff-change-policy.spec.ts`                       | Black box of `decideStaffChange`: start of the slot (1 ms before, at, after) checked first; nobody added or removed (table kept even when a smaller one fits, split party kept, no tables yet); people added or removed with MH-01 (smaller table, larger party moved even when it fits, split party brought together, split when needed, every free seat, one seat too many)                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `apps/api/src/bookings/application/change-staff-booking.spec.ts`                 | Black box (R2–R8): party grown and shrunk with MH-01, same size kept, requirements replaced, `404`/`409`/`422` cases, pending and other hikers' bookings, email sent and not awaited, none on refusal. White box: everything in one unit of work, booking locked before the slot, own seats free, nothing written on refusal, email after the commit                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/api/src/bookings/application/get-staff-booking.spec.ts`                    | Black box (R9): reservation returned, `404`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `apps/api/src/bookings/presentation/staff-bookings.controller.spec.ts`           | Black box of `GET`/`PATCH /staff/bookings/:id`: `EMPLOYEE`/`WARDEN` `200`, hiker `403`, `tables` dropped from the body, `400` for the id and the body (also only `tables`) without calling the use case, every error of the Errors table                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/api/src/bookings/infrastructure/prisma-bookings.repository.spec.ts`        | White box of `findBookingTables` and `findStaffReservation`: order of tables and requirements, hut-local date and times, temporary hiker without email, invalid ids without a query                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/api/src/notifications/templates/booking-confirmation.spec.ts`              | Black box: `Table` row in the confirmation and change emails, split party with the people per table (text and HTML), after the people, omitted without tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `apps/api/src/notifications/infrastructure/booking-confirmation.adapter.spec.ts` | White box: the tables read by table number and passed to the change email                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/api/test/staff-booking-change.int-spec.ts`                                 | Real PostgreSQL: a grown party reseated with MH-01 even when it fits at its table, the room left by a cancellation used, a split party brought together, not enough seats with nothing changed, freed seats, requirements replaced with tables kept, cancelled booking, started slot, two growing parties for the last seats at the same time, rollback, change email with the new tables only to a hiker with an email, reading a reservation                                                                                                                                                                                                                                                                                                                                                                 |
| `e2e/tests/api/staff-booking-change.spec.ts`                                     | R1–R9 over HTTP: `401`; `403` for a hiker, also on their own booking; the reservation read by employee and warden; `404` and `400`; people added or removed with MH-01: a grown party moved to a larger table, a smaller party moved to the smallest table that holds it, a party moved even when it still fits at its table, the room left by a cancellation used (as in the story), a split party brought together, not enough seats (`409`, nothing changed), two parties growing into the last seats at once (`200` + `409`); requirements replaced with the tables kept, `[]`; empty body and only `tables` (`400`, nothing changed), the slot and the tables sent ignored, cancelled and rejected (`409`), started slot (`422`), a pending reservation kept pending; the change email with the new table |
| `apps/web/src/components/ChangeReservationDialog.test.tsx`                       | Web app (R3–R10). Reading: loading, hiker, slot, stored requirements, errors, focus taken and given back. No choice of tables. Sent: only what changed (people, requirements, both, `[]`), nothing when the changes were reverted or a requirement is incomplete. Outcome: the toast with or without the email, every refusal shown with the changes kept, dialog locked while saving. Leaving: the "Discard your changes?" popup, Keep editing, `Escape`, clicks outside and Discard                                                                                                                                                                                                                                                                                                                          |
| `apps/web/src/components/FloorGroups.test.tsx`                                   | **Change reservation** on the selected groups only, for the right booking, pending ones included; disabled with its reason when blocked; absent in a read-only list                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/web/src/pages/FloorPlanPage.test.tsx`                                      | From the floor plan to the dialog: people up to the free seats plus the party's own, plan reloaded after a change and not after a plain close, change blocked exactly from the start of the slot (R6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `apps/web/src/components/GuestStepper.test.tsx`                                  | Typed number of people: kept between the minimum and the maximum, texts without digits ignored, empty while it is retyped                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/web/src/lib/slotStart.test.ts`                                             | `hasSlotStarted`: 1 ms before, at and after the start, other days                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `apps/web/src/api/staffBookings.test.tsx`                                        | `GET` and `PATCH` requests and their errors; the reservation read again each time the dialog opens; slots reloaded after a change and after a refusal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `e2e/tests/web/change-reservation.spec.ts`                                       | R10 in the browser: from the floor plan, open a group and **Change reservation**; no choice of tables; a party grown so that it moves to another table (toast, the floor plan updated); add a person; "Nothing has changed" inline; the discard popup (the dialog unusable under it, Escape and Keep editing go back, Discard closes); a refusal of the API shown in the dialog (the hiker cancelled meanwhile); the button disabled with its reason once the slot has started                                                                                                                                                                                                                                                                                                                                 |

### Try it manually

1. Start the stack with `docker compose up --build -d`.
2. Log in as an employee and keep the cookies: `curl -c cookies.txt -H 'Content-Type: application/json' http://localhost:3000/api/auth/login -d '{"email":"<employee email>","password":"<password>"}'`.
3. Pick a slot that has not started with `curl -b cookies.txt http://localhost:3000/api/slots`, then open its floor plan with `curl -b cookies.txt http://localhost:3000/api/slots/<id>/floor` and note a `bookingId`.
4. Read it with `curl -b cookies.txt http://localhost:3000/api/staff/bookings/<bookingId>`.
5. Add a person with `PATCH /api/staff/bookings/<bookingId>` and `{"partySize": <n + 1>}`, then read the floor plan again: the group is seated with the MH-01 algorithm. The change email, with the tables, is in Mailpit at http://localhost:8025.
6. Change only the requirements: the group stays at its tables.
7. Try more people than the free seats (`409`) and a body with only `tables` (`400`).

## Open points

- **Started slots in the E2E tests.** The E2E tests write a started slot with `startSlot` (`e2e/fixtures/db.ts`): nobody can book a slot that has started.
