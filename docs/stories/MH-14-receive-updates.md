# MH-14 — Receive updates

|                |                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------- |
| **Status**     | API and web app complete; unit, integration and E2E tests done                                      |
| **Depends on** | MH-03 (emails), MH-06 (changes by the hiker), MH-13 (changes by the staff), MH-24 (bell and toasts) |

## User story

**Business value:** 915

As a hiker,
I want to receive information if my reservation is modified,
so that I can re-plan my trip.

### Clarifications

The story has no approved clarifications yet. In the course repository:

- [Issue #60](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/60) (about MH-13, open): any modification made by the staff is notified by email to a registered hiker. The staff can also change the time slot of a reservation.

Team decisions:

- _In the web app too:_ besides the email, the hiker sees what changed in the bell beside the account menu.
- _Which changes:_ all the changes of a booking, by the staff and by the hiker. Only those of the staff are announced.
- _Cancellations:_ left out, the story is about modified reservations.
- _Email:_ the change email stays the one of MH-06 and MH-13, with the new details of the booking. What changed, before and after, is shown in the bell.

## Requirements

| #   | Requirement                                                                      | Status   | Implemented in                                                                               |
| --- | -------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------- |
| R1  | The hiker sees what changed in their bookings, before and after                  | Done     | `GET /api/bookings/updates` (`ListBookingUpdates`); `BookingUpdatesBell`, `changedDetails`   |
| R2  | A change made by the staff is announced, with a toast and a dot on the bell      | Done     | `changedBy: 'STAFF'` (`ChangeStaffBooking`); `BookingUpdatesBell` (`useUpdateToast`)         |
| R3  | A change made by the hiker is listed, and not announced                          | Done     | `changedBy: 'HIKER'` (`BookingsService.change`); `BookingUpdatesBell` (`isFromHut`)          |
| R4  | The hiker closes an update, which does not come back                             | Done     | `POST /api/bookings/updates/:id/dismiss` (`DismissBookingUpdate`); `useDismissBookingUpdate` |
| R5  | Only the hiker of the booking reads and closes its updates                       | Done     | `PrismaBookingUpdatesRepository` (`findOpenOfHiker`, `dismiss` filtered by the hiker)        |
| R6  | Every change is stored with who made it, what it was before and what it is after | Done     | `BookingUpdatesRecorder`, `bookingChanges`, table `booking_updates`                          |
| R7  | The change email says what changed                                               | Left out | Team decision: the email stays the one of MH-06 and MH-13; what changed is shown in the bell |

### Decisions

- **One card per change.** Two changes of the same booking are two cards, the latest first: the hiker can follow what happened.
- **Own changes are quiet.** The hiker has just seen the outcome of their change, so it raises no toast and no dot.
- **Details that read the same are left out.** With more people at the same table the API sends the table as changed, because its seats did; the card shows only the people.
- **One panel for both bells.** The panel of the staff alerts (MH-24) is now `AlertsMenu`, shared with the hikers. Nothing changes for the staff.
- **Stored with the change.** The update is written in the same unit of work as the change: a refused or failed change stores nothing. A change that leaves the booking as it was stores nothing either.
- **What changed, as it was then.** `changes` holds the parts that changed, before and after, as JSON: a later change does not rewrite an older update. `booking` is read when the hiker asks, so it shows the booking as it is now.
- **Only what can still be re-planned.** Updates of cancelled or rejected bookings, and of slots that have started, are not listed. They stay in the database.
- **Not found for the others.** Closing an update that does not exist, is already closed or belongs to another hiker answers 404: a hiker cannot tell which updates of others exist.
- **Read every 10 seconds.** A change made by the staff reaches the hiker within 10 seconds, without a push from the server: the staff alerts (MH-24) keep 30 seconds.
- **The changes of the hiker at once.** Changing or cancelling a booking in this web app reads the bell again (`useBookings.ts`), so the hiker does not wait for the next read.
- **Requirements as they are now.** Comparing two lists of chips is hard, so the card lists the requirements as they are after the change, under the other changes.
- **Language.** All texts are in English.

## How it works

1. A change of a booking, by the hiker (`BookingsService.change`, MH-06) or by the staff (`ChangeStaffBooking`, MH-13), reads the booking before writing it (`BookingUpdatesRecorder.snapshot`): slot, people, tables and requirements.
2. After writing, in the same unit of work, `BookingUpdatesRecorder.record` reads it again, compares the two with `bookingChanges` and, when something changed, stores a row in `booking_updates` with `changedBy` `HIKER` or `STAFF`.
3. `NavBar` shows `BookingUpdatesBell` to a signed-in hiker, unless they must first replace a temporary password (MH-07).
4. The bell reads the updates at once and then every 10 seconds, on every page (`GET /api/bookings/updates`). A hidden tab does not ask; it reads them as soon as it is shown again.
5. New changes made by the staff raise one green toast for 30 seconds, once per browser tab (`sessionStorage`). **Show** opens the bell. My bookings is read again, so its cards show the new details.
6. **Close** takes the update off the screen at once (`POST /api/bookings/updates/:id/dismiss`, which sets `dismissed_at`); if the API refuses, it comes back with an error toast.

## API

The types are in `packages/shared/src/booking-updates.ts`.

### `GET /api/bookings/updates`

Session cookie, role `HIKER`. The changes the hiker has not closed, the latest first, of their active bookings (`CONFIRMED` or `PENDING`) whose slot has not started. `[]` when there are none.

```bash
curl -b cookies.txt http://localhost:3000/api/bookings/updates
```

Response `200 OK`:

```json
[
  {
    "id": 12,
    "changedBy": "STAFF",
    "createdAt": "2026-12-17T09:42:00.000Z",
    "booking": { "id": 7, "date": "2026-12-19", "startTime": "12:00", "endTime": "13:30" },
    "changes": {
      "partySize": { "before": 4, "after": 6 },
      "tables": {
        "before": [{ "tableNumber": 2, "assignedSeats": 4 }],
        "after": [{ "tableNumber": 5, "assignedSeats": 6 }]
      }
    }
  }
]
```

- `changedBy`: `STAFF` (employee or warden) or `HIKER`.
- `booking`: the booking as it is now, in the hut's local time.
- `changes`: only the parts that changed, each with `before` and `after`: `slot` (`date`, `startTime`, `endTime`), `partySize`, `tables`, `requirements` (the whole list). The staff cannot change the slot (MH-13), so `slot` comes only from the hiker.

### `POST /api/bookings/updates/:id/dismiss`

Session cookie, role `HIKER`. Closes an update. Response `204 No Content`.

```bash
curl -b cookies.txt -X POST http://localhost:3000/api/bookings/updates/12/dismiss
```

### Errors

| Status | When                                                                     |
| ------ | ------------------------------------------------------------------------ |
| `400`  | The id is not a valid number                                             |
| `401`  | No session                                                               |
| `403`  | The user is not a hiker                                                  |
| `404`  | The update does not exist, is already closed or belongs to another hiker |

## Web app

- **Bell** (`BookingUpdatesBell`): "Booking updates" beside the account menu, on every page. A red dot and "1 new" count the open changes made by the staff.
- **Card**: "Changed by the hut" or "Changed by you", when, the day and time of the booking, then the changed details as before → after (date, time, people, tables: "Table 3 → Table 1 (1 person), Table 5 (6 people)"). Under them, when the dietary requirements changed, "Dietary requirements now" lists them as they are now, as the booking shows them elsewhere, or "None". **See booking** opens `/bookings?booking=<id>`, also from that page: the tab of the booking opens, the card is scrolled into view, takes the focus and is ringed in green for a moment. **Close** removes the card.
- **Toast**: "Your booking of Saturday 19 December has been changed.", or "2 of your bookings have been changed.", with **Show**.
- **States**: "Loading your booking updates…", "No updates about your bookings.", and an error in the panel when the list cannot be read.
- **Closing the panel**: `Escape`, a click outside or any navigation, also a link to the page already open.
- **Navigation bar**: with the bell the links no longer fit beside the account menu on a tablet, so the compact menu (☰) now shows up to 960px (it was 600px), for every user.

## Data model

New table `booking_updates` and enum `booking_changed_by` (`STAFF`, `HIKER`), migration `20261217104526_booking_updates`:

| Column         | Type                 | Notes                                                                  |
| -------------- | -------------------- | ---------------------------------------------------------------------- |
| `id`           | `SERIAL`             | Primary key                                                            |
| `booking_id`   | `INTEGER`            | `bookings.id`, `ON DELETE CASCADE`; indexed                            |
| `changed_by`   | `booking_changed_by` | Who made the change                                                    |
| `changes`      | `JSONB`              | Only the parts that changed, before and after (`BookingUpdateChanges`) |
| `created_at`   | `TIMESTAMPTZ(3)`     | When the booking was changed                                           |
| `dismissed_at` | `TIMESTAMPTZ(3)`     | When the hiker closed it; `NULL` while it is shown                     |

Tables read: `bookings`, `slots`, `booking_tables`, `party_requirements`.

## Code map

| File                                                                         | Content                                                                      |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `packages/shared/src/booking-updates.ts`                                     | `BookingUpdate` and the types of its changes                                 |
| `apps/api/prisma/schema.prisma`, `migrations/20261217104526_booking_updates` | Model `BookingUpdate`, enum `BookingChangedBy`                               |
| `apps/api/src/bookings/domain/booking-changes.ts`                            | `bookingChanges`: slot, people, tables and requirements before and after     |
| `apps/api/src/bookings/application/booking-updates-recorder.ts`              | `BookingUpdatesRecorder`: reads before and after a change, stores the update |
| `apps/api/src/bookings/application/booking-updates.repository.port.ts`       | `BookingUpdatesRepository`                                                   |
| `apps/api/src/bookings/application/list-booking-updates.ts`                  | `ListBookingUpdates`: the open updates of the hiker                          |
| `apps/api/src/bookings/application/dismiss-booking-update.ts`                | `DismissBookingUpdate`: closes an update of the hiker                        |
| `apps/api/src/bookings/application/bookings.service.ts`                      | `change` stores the changes of the hiker (MH-06)                             |
| `apps/api/src/bookings/application/change-staff-booking.ts`                  | Stores the changes of the staff (MH-13)                                      |
| `apps/api/src/bookings/infrastructure/prisma-booking-updates.repository.ts`  | Prisma queries of the updates                                                |
| `apps/api/src/bookings/presentation/booking-updates.controller.ts`           | `GET /api/bookings/updates`, `POST /api/bookings/updates/:id/dismiss`        |
| `apps/api/src/bookings/application/confirmation-sender.ts`                   | `sendChange` can take the changes for the email (not used, see R7)           |
| `apps/web/src/api/bookingUpdates.ts`, `useBookingUpdates.ts`                 | Requests and hooks, read every 10 seconds                                    |
| `apps/web/src/components/BookingUpdatesBell.tsx`                             | The bell of the hiker: cards and toast                                       |
| `apps/web/src/components/AlertsMenu.tsx`                                     | Bell button and panel, shared with `HikeAlertsBell` (MH-24)                  |
| `apps/web/src/lib/bookingUpdates.ts`                                         | The changed details and the toast as text                                    |
| `apps/web/src/lib/dates.ts`                                                  | `momentLabel`: "Today, 10:42"                                                |

## Testing

| Spec                                                                             | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/bookings/domain/booking-changes.spec.ts`                           | What changed in slot, people, tables and requirements; the order of the lists is not a change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `apps/api/src/bookings/application/booking-updates-recorder.spec.ts`             | Stores what changed with who changed it; nothing when nothing changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/api/src/bookings/application/list-booking-updates.spec.ts`                 | The open updates of the hiker of the user; forbidden without a hiker profile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `apps/api/src/bookings/application/dismiss-booking-update.spec.ts`               | Closes the update of the hiker; 404 for any other                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/api/src/bookings/application/bookings.service.spec.ts`                     | The change of the hiker is stored inside the unit of work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/api/src/bookings/application/change-staff-booking.spec.ts`                 | The change of the staff is stored inside the unit of work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/api/src/bookings/application/confirmation-sender.spec.ts`                  | The changes are passed to the notifier                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/api/src/bookings/infrastructure/prisma-booking-updates.repository.spec.ts` | The Prisma queries and the mapping to the API format                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `apps/api/src/bookings/presentation/booking-updates.controller.spec.ts`          | 200, 204, 400, 403, 404 and the guards                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/api/test/booking-updates.int-spec.ts`                                      | With PostgreSQL: changes of the staff and of the hiker stored and listed, nothing stored without changes, closing, cancelled bookings and started slots left out                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/web/src/lib/bookingUpdates.test.ts`                                        | The changed details and the toast as text; a detail that reads the same is left out; "Table" before every table number, the people only for a split party                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/web/src/lib/dates.test.ts`                                                 | `momentLabel`: today, yesterday or the day, with the time                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/web/src/components/BookingUpdatesBell.test.tsx`                            | Who gets the bell, the cards (with "Dietary requirements now" and "None"), See booking to `?booking=<id>` also on My bookings, the toast, closing an update and its errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `apps/web/src/pages/MyBookingsPage.test.tsx` (See booking)                       | `?booking=<id>`: the tab of the booking, highlight, focus and scroll, again for the same link, nothing for an unknown booking                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `apps/web/src/api/bookings.test.tsx`                                             | A change or a cancellation by the hiker reads the bell again at once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `e2e/tests/api/booking-updates.spec.ts`                                          | R1–R6 over HTTP: `401`; `403` for an employee and the warden; `[]` without changes; another hiker neither sees nor closes them (`404`); `404` and `400`; a change of the staff stored with who, when, the booking and before/after (people and tables); by the warden only the requirements; two changes two updates, the latest first; a change that leaves the booking as it was, or is refused, stores nothing; a move of the hiker to another slot and a change of people stored as made by the hiker; closing (`204`, not listed, `404` the second time); a cancelled booking and a started slot not listed                            |
| `e2e/tests/web/booking-updates.spec.ts`                                          | In the browser: a change of the hut while the hiker is on My bookings comes within a read of the bell: toast, "1 new", **Show** opens the card (changed by the hut, people and table before → after, **See booking** to `?booking=<id>` also on My bookings); a change made before signing in is announced at once, **See booking** opens the booking in My bookings, **Close** leaves "No updates about your bookings." also after a reload; the hiker's own change is listed as "Changed by you" without toast or dot; "Dietary requirements now" with the list or "None", two cards the latest first; no bell for the staff and visitors |

Run the E2E tests on the Docker Compose stack:

```bash
docker compose up --build -d --wait
npm run test:e2e -- tests/api/booking-updates.spec.ts tests/web/booking-updates.spec.ts
```

### Try it manually

1. Sign in as a hiker and book a table.
2. In another browser, sign in as an employee, open the floor plan of the slot and change the people of that reservation (MH-13).
3. Within 10 seconds the hiker sees the toast (at once if they switch to that window); **Show** opens the bell with the change.
4. **Close** removes it, also after a reload.
5. As the hiker, change the booking in My bookings (MH-06): the bell lists "Changed by you" at once, without a toast. Cancel a booking with open updates (MH-08): they leave the bell at once.

## Open points

- **Slot changed by the staff.** Issue #60 says the staff can change the time slot; MH-13 does not allow it yet. The API and the web app already show a `slot` change when there is one.
