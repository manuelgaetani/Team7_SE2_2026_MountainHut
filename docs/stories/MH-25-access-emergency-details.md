# MH-25 — Access emergency details

|                |                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Status**     | API complete; web app on this API; unit, integration and E2E tests done                                                |
| **Depends on** | MH-20 (registered hikes, hiker profile), MH-21 (check-in), MH-22 (`completed_at`), MH-23 (party), MH-24 (overdue rule) |

## User story

**Business value:** 910

As a warden,  
I want to access an overdue party's route, party, and emergency information,  
so that I can provide useful information to rescue services.

### Clarifications

Answers of the PO (issue #74):

- _Who:_ the warden only.
- _Which hikes:_ the overdue ones, as in MH-24.
- _Emergency information:_ everything known about the people of the party, above all the emergency contact of the hiker who registered the hike (issue #73).
- _After the hike is closed:_ once the hiker marks the hike as done it is no longer an emergency.
- _Format:_ no export: the warden copies and pastes what is needed.

## Requirements

| #   | Requirement                                                                                                                | Status | Implemented in                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------- |
| R1  | Only the warden reads the emergency details (`EMPLOYEE` and `HIKER` refused)                                               | Done   | `WardenHikesController` (`@Roles('WARDEN')`)   |
| R2  | Only an overdue hike: still open 2 hours after its expected return (MH-24 rule), with no upper limit                       | Done   | `decideEmergencyAccess`, `GetHikeEmergency`    |
| R3  | A hike the hiker marked as completed, or cancelled, is not an emergency any more                                           | Done   | `decideEmergencyAccess`                        |
| R4  | The route: destination, route, passage points, departure, expected return and check-in                                     | Done   | `GetHikeEmergency` (`toRegisteredHike`)        |
| R5  | The party: declared size and every member given with first name, last name and phone (MH-23)                               | Done   | `findWithEmergencyContact`, `GetHikeEmergency` |
| R6  | The hiker who registered the hike: name, phone, email, emergency contact and the notes of the profile                      | Done   | `findWithEmergencyContact`                     |
| R7  | The expected return also as a real instant, so the time since then is right wherever the warden is and across a DST switch | Done   | `GetHikeEmergency` (`instantOf`, MH-24)        |

### Decisions

- **One endpoint for the warden.** `GET /api/staff/hikes/:id/emergency`, in its own controller (`WardenHikesController`) so the role is checked on the whole class. The staff list of MH-20 (`GET /api/staff/hikes`) does not change: employees and wardens keep seeing it.
- **Overdue as in MH-24.** `now - expectedReturn >= 2 hours`, with the expected return read on the hut's wall clock (`bookingTimeZone`) and turned into a real instant by MH-24's `instantOf`. Unlike the MH-24 alerts there is no 24-hour or 6-hour limit: a hike stays an emergency until the hiker closes it, as the PO said and as the staff list shows it (`2d 5h late`).
- **Order of the checks.** A cancelled hike is refused as cancelled, a completed one as completed, before the time is looked at.
- **Error codes.** `404` for a hike that does not exist; `409` for a hike that is closed (cancelled or completed), as the other "already closed" answers of MH-22 and MH-23; `422` for a hike that is open but not overdue yet: the request cannot be right until 2 hours after the expected return.
- **Notes of the profile.** The hiker's notes (written at registration or by the staff, MH-07) may hold what rescue services need (health, equipment), so they are sent too. They are not added to the staff list.
- **Party always sent.** `partySize` (`null` when not given) and `partyMembers` (empty when none), so the web app needs no fallback.
- **No export** (PO): the web app shows the details, the warden copies them.
- **Data model.** No change.
- **Language.** All API messages are in English.

## How it works

1. `GET /api/staff/hikes/:id/emergency` arrives with the session cookie. `AuthGuard` checks the session, `RolesGuard` the `WARDEN` role, `ParseIntPipe` the id.
2. `GetHikeEmergency` reads the hike with its party and its hiker (`findWithEmergencyContact`): `404 Hike not found` when it does not exist.
3. The expected return is turned into a real instant (`instantOf(returnAt, bookingTimeZone)`), and `decideEmergencyAccess` decides: `409` cancelled or completed, `422` not overdue yet.
4. The hike is returned as for the staff list (`toRegisteredHike`), with the party, the hiker (notes included) and `expectedReturnAt`.

## API

### `GET /api/staff/hikes/:id/emergency`

Session cookie, role `WARDEN`.

```bash
curl -b cookies.txt http://localhost:3000/api/staff/hikes/42/emergency
```

Response `200 OK`:

```json
{
  "id": 42,
  "destination": "Monte Vettore",
  "route": "From Forca di Presta",
  "passagePoints": ["Rifugio Zilioli", "Cima del Redentore"],
  "departureDate": "2026-12-16",
  "departureTime": "08:00",
  "returnDate": "2026-12-16",
  "returnTime": "15:00",
  "predefinedHikeId": null,
  "checkedInAt": "2026-12-16T07:05:12.000Z",
  "completedAt": null,
  "cancelled": false,
  "partySize": 3,
  "partyMembers": [
    { "firstName": "Anna", "lastName": "Rossi", "phone": "+39 333 1112223" },
    { "firstName": "Gina", "lastName": "Russo", "phone": null }
  ],
  "hiker": {
    "id": 15,
    "fullName": "Mario Rossi",
    "email": "mario.rossi@example.com",
    "phone": "+39 333 1234567",
    "emergencyContact": "Lucia Rossi, +39 347 7654321",
    "notes": "Asthma, carries an inhaler"
  },
  "expectedReturnAt": "2026-12-16T14:00:00.000Z"
}
```

Dates and times are the hut's local time; `checkedInAt`, `completedAt` and `expectedReturnAt` are real instants (ISO). `email` is `null` for a temporary hiker (MH-07); `phone`, `emergencyContact` and `notes` may be `null`. A party of one has `partySize` `1` or `null` and no members.

### Errors

| Status | When                                     | `message`                                                                                         |
| ------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `400`  | The id is not a number                   | `Validation failed (numeric string is expected)`                                                  |
| `401`  | No valid session                         | `Not authenticated`                                                                               |
| `403`  | The user is an employee or a hiker       | `Operation not allowed for your role`                                                             |
| `404`  | The hike does not exist                  | `Hike not found`                                                                                  |
| `409`  | The hike was cancelled                   | `This hike was cancelled: it is not an emergency`                                                 |
| `409`  | The hiker marked the hike as completed   | `The hiker has marked this hike as completed: it is not an emergency any more`                    |
| `422`  | Open, but less than 2 hours after return | `This hike is not overdue: its emergency details are available 2 hours after the expected return` |

## Web app

The page is `/staff/hikes/:id/emergency` (`HikeEmergencyPage`), warden only, linked from the overdue hikes of `/staff/hikes` (the `Emergency details` button, shown for a warden when the staff state of the hike is `OVERDUE`, MH-24).

- **One request.** `useHikeEmergency(id)` reads `GET /api/staff/hikes/:id/emergency`; the page no longer reads the staff list. The query is not retried (a refusal is an answer) and is read again every minute, so the page shows a hike the hiker closed in the meantime.
- **The API decides.** The page does not check whether the hike is overdue: `404`, `409` and `422` show the message of the API in an error notice, with a link back to the hikes. Any other failure shows a general message, `401` the session notice.
- **Time overdue** is counted from `expectedReturnAt` (a real instant), not from the local date and time of the hut.
- **Notes of the profile** are shown with the emergency contact and added to the rescue summary that the warden copies.
- **Party** comes as sent (`partySize` and `partyMembers` always present): no fallback in the page.

## Data model

No change. Tables read: `hikes`, `hike_party_members` (MH-23), `hikers` (`full_name`, `phone`, `emergency_contact`, `notes`), `users` (`email`).

## Code map

| Path                                                           | Content                                                                       |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `packages/shared/src/hikes.ts`                                 | `EmergencyHiker`, `HikeEmergency`                                             |
| `apps/api/src/hikes/domain/hike-emergency-policy.ts`           | `decideEmergencyAccess`: cancelled, completed, not overdue yet                |
| `apps/api/src/hikes/domain/hike.ts`                            | `HikeEmergencyContact`, `HikeWithEmergencyContact`                            |
| `apps/api/src/hikes/application/get-hike-emergency.ts`         | `GetHikeEmergency`: read, decide, map; the error messages                     |
| `apps/api/src/hikes/application/hikes.repository.port.ts`      | `findWithEmergencyContact`                                                    |
| `apps/api/src/hikes/infrastructure/prisma-hikes.repository.ts` | `findWithEmergencyContact`; the hiker's fields shared with `findAllWithHiker` |
| `apps/api/src/hikes/presentation/warden-hikes.controller.ts`   | `GET /api/staff/hikes/:id/emergency`, `WARDEN` only                           |
| `apps/api/src/hikes/hikes.module.ts`                           | `GetHikeEmergency` and `WardenHikesController`                                |

## Testing

Run the unit tests:

```bash
npm run test -w @mountain-hut/api
npm run test -w @mountain-hut/web
```

`packages/shared` has only types for this story, so it has no tests of its own.

| Spec                                                                | Covers                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/hikes/domain/hike-emergency-policy.spec.ts`           | `decideEmergencyAccess` (R2, R3): not overdue until 2 h − 1 ms, open from 2 h on with no upper limit (past the 6 and 24 hours of MH-24, weeks later); completed and cancelled before and after the 2 hours, cancelled first                                                                                   |
| `apps/api/src/hikes/application/get-hike-emergency.spec.ts`         | `GetHikeEmergency` (R2–R7): the whole answer; no check-in and no party (`null`, `[]`); a temporary hiker with no contacts; 2 real hours after the return in winter, in summer and across both DST switches, in the configured time zone; each refusal with its code and message; a database error let through |
| `apps/api/src/hikes/presentation/warden-hikes.controller.spec.ts`   | `GET /staff/hikes/:id/emergency` (R1): guards, `200` for the warden with the id and the current time, `403` for an employee and a hiker, `401`, `400` for an id that is not a whole number, the domain errors as `404`, `409` and `422`                                                                       |
| `apps/api/src/hikes/infrastructure/prisma-hikes.repository.spec.ts` | `findWithEmergencyContact` (R5, R6): the query (party by position, hiker with notes and email), the mapping, a hiker without account, a missing hike, ids out of the INTEGER range not queried                                                                                                                |
| `apps/web/src/lib/hikeEmergency.test.ts`                            | The id of the address, the time overdue (whole minutes, never negative), the whole rescue summary, what it says when data is missing, the unnamed members                                                                                                                                                     |
| `apps/web/src/api/useHikes.test.tsx`                                | `useHikeEmergency`: a refusal is not retried even when the client retries, the details are read again every minute, each hike has its own                                                                                                                                                                     |
| `apps/web/src/components/HikeCard.test.tsx`                         | The **Emergency details** link: only on an overdue hike and only when the list allows it; the emergency contact without a number, or with a number only                                                                                                                                                       |
| `apps/web/src/pages/StaffHikesPage.test.tsx`                        | The link for the warden from exactly 2 hours late, not one minute before; none for an employee                                                                                                                                                                                                                |
| `apps/web/src/pages/HikeEmergencyPage.test.tsx`                     | The page: visitor, employee and hiker, invalid ids, loading, the refusals of the API, `401` and other failures; route, schedule, contacts and party with their missing data; copy and print; the time overdue that goes on and the hike closed while the page is open (R3)                                    |

Run the integration tests against PostgreSQL:

```bash
docker compose up -d db
npm run test:int
```

| Spec                                       | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/test/hike-emergency.int-spec.ts` | Real PostgreSQL (R2–R7): route, check-in, party members in the order given, hiker with email, emergency contact and notes; `expectedReturnAt` from the stored hut time (winter offset); hiker without account (no email, phone, contact, notes) and no party (`null`, `[]`); `404` for a missing hike and an id out of the INTEGER range; `422` until 2 hours after the return, then open even days later; `409` after `CompleteHike` (completed, and cancelled before the departure) |

Run the E2E tests on the Docker Compose stack:

```bash
docker compose up --build -d --wait
npm run test:e2e -- tests/api/hike-emergency.spec.ts tests/web/hike-emergency.spec.ts
```

The hikes are registered through the API with their party, by a hiker with an emergency contact and notes, then moved into the past in the database (`setHikeTimes`, `lateBy` in `e2e/fixtures/hike-emergency.ts`): the API registers only hikes that have not departed yet. Deleting the hiker at the end deletes its hikes.

| Spec                                   | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2e/tests/api/hike-emergency.spec.ts` | R1–R7 over HTTP: `401`; `403` for an employee and for the hiker, also on their own hike; `404` (also an id too large for the database) and `400`; the whole answer for a hike 2 h 10 late with a party of 4 (members in order, one without phone), check-in, emergency contact and notes, `expectedReturnAt` as the real instant; a hike with none of them (`null`, `[]`); three days late still `200`; `422` at 1 h 50 and before the departure; `409` once the hiker completes it and for a cancelled hike; the staff list does not send the notes                                                                                   |
| `e2e/tests/web/hike-emergency.spec.ts` | In the browser: the warden opens **Emergency details** from the overdue hike of `/staff/hikes` and reads the time overdue, the emergency contact with notes and `tel:`/`mailto:` links, route and passage points, no check-in, the party (declared size with the unnamed member, phones, "Phone not provided"), back to the hikes; **Copy rescue summary** (toast and the text in the clipboard); a late hike not overdue yet has no button and its address shows the `422` message; reloaded after the hiker completes it, the `409` message; an employee has no button and the page is for the warden; a visitor is asked to sign in |

## Open points

- **Employees and the emergency contact.** The staff list of MH-20 already sends the hiker's emergency contact and the party to employees and wardens. MH-25 does not change that list; if "warden only" should also hide those fields from employees there, it is a change to MH-20 to agree on.
