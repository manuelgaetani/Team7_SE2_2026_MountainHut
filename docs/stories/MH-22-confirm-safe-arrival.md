# MH-22 — Confirm safe arrival

|                |                                                                         |
| -------------- | ----------------------------------------------------------------------- |
| **Status**     | API complete; unit, integration and E2E tests done; web app doc pending |
| **Depends on** | MH-20 (registered hikes, `GET /api/hikes/mine`, `GET /api/staff/hikes`) |

## User story

As a hiker,  
I want to mark my hike as safely completed,  
so that the hut knows no follow-up action is required.

### Clarifications

From the story in the course repository:

- It is also possible to declare completed a hike before it started, meaning that it has been cancelled.

From the course issues:

- [#53](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/53) (closed, filed under MH-21): a hike is considered started at its planned departure time; a hiker who does not leave declares the hike finished with MH-22.

Team assumptions:

- _Own hikes only._ The story is the hiker's: only the hiker who registered a hike closes it. The staff do not (yet) close hikes for a hiker.
- _Any time._ A hike can be completed while it is under way and also after its expected return: a late hiker who confirms the safe arrival is exactly the case the hut cares about.
- _Once._ A completed or cancelled hike is closed; a second request is refused, and the first time is kept.
- _A closed hike is over._ It no longer blocks the registration of another hike in its period (the open point of MH-20).

## Requirements

| #   | Requirement                                                                                         | Status | Implemented in                                                       |
| --- | --------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------- |
| R1  | Only a logged-in `HIKER` with a hiker profile completes a hike (`401` / `403` otherwise)            | Done   | `HikesController.complete` (`@Roles('HIKER')`), `CompleteHike`       |
| R2  | A hiker completes only their own hikes: an unknown hike or another hiker's hike is `404`            | Done   | `CompleteHike.execute`, `PrismaHikesRepository.lockHike`             |
| R3  | From the planned departure on (also after the expected return) the hike is marked completed         | Done   | `decideHikeCompletion`, `HikesRepository.complete`                   |
| R4  | Before the planned departure (hut local time) completing the hike cancels it                        | Done   | `decideHikeCompletion`, `hikes.cancelled`                            |
| R5  | A hike is completed or cancelled once (`409` afterwards; the first time is kept)                    | Done   | `decideHikeCompletion`, `CompleteHike.execute`                       |
| R6  | A completed or cancelled hike no longer blocks registering another hike in its period               | Done   | `PrismaHikesRepository.findOverlapping` (`completedAt: null`)        |
| R7  | My hikes and the staff list show when a hike was completed and whether it was cancelled             | Done   | `RegisteredHike.completedAt` / `cancelled`, `toRegisteredHike`       |
| R8  | Two completions of the same hike sent together: one succeeds, the other conflicts                   | Done   | `HikesRepository.lockHike` (`SELECT ... FOR UPDATE`), `CompleteHike` |
| R9  | Web app: the hiker marks a hike as completed (or cancels it) from My hikes; the staff see the state | To do  | —                                                                    |

### Decisions

- **Endpoint.** `POST /api/hikes/:id/complete`, hikers only, no body. It answers `200` with the hike in the shape of `GET /api/hikes/mine`. One endpoint for both cases: the server decides whether the hike is completed or cancelled from the hut-local time, as the clarification says.
- **When a hike has started.** At its planned departure (issue #53). The current minute counts as started, as in MH-20 (a departure in the current minute "has already come"): completing at 07:59 cancels a hike leaving at 08:00, completing at 08:00 does not. "Now" is converted to the hut's time zone (`BOOKING_TIMEZONE`).
- **Stored state.** Two columns on `hikes`: `completed_at` (`TIMESTAMPTZ`, the real instant of the request, like MH-21's `checked_in_at`) and `cancelled` (`BOOLEAN`, decided when the hike is closed). Storing `cancelled` keeps the answer stable even if the time zone setting changes, and lets later stories (MH-24 overdue hikes) filter with a plain `completed_at IS NULL`. A CHECK allows `cancelled` only on a completed hike.
- **Another hiker's hike.** `404`, not `403`: its id must not be revealed, as for the bookings (MH-08).
- **Status codes.** `400` for an id that is not an integer; `403` for a staff account or a user without a hiker profile; `404` for an unknown or foreign hike; `409` for a hike already completed or cancelled.
- **Concurrency.** The completion runs in one transaction and locks the hike row (`SELECT ... FOR UPDATE`) before reading its state, so of two requests sent together one gets `200` and the other `409`.
- **Overlaps.** `findOverlapping` ignores closed hikes. A new hike must depart in the future, so it cannot overlap the time actually spent on a hike closed before now.
- **Language.** All API messages are in English.
- **A hike closed meanwhile.** If the hike was closed in the meantime (e.g. from another tab, `409`) or is gone (`404`), the list loaded again no longer shows its card on that tab: the API message goes in an error toast, which stays. Any other error stays in the card, next to its button.
- **Clock on an open page.** My hikes works out the state of a hike (Planned, Under way, Past) with `useNow` (MH-21), which refreshes the current time every 30 seconds. A page left open turns a planned hike into a hike under way after its departure, so the hiker is offered **Confirm safe arrival** instead of **Cancel hike**: the button and the dialog say what the server will do.

## How it works

1. `POST /api/hikes/:id/complete` arrives with the session cookie. `AuthGuard` checks the session, `RolesGuard` the `HIKER` role, `ParseIntPipe` the id (`400` otherwise).
2. In one transaction `CompleteHike.execute`:
   1. finds the hiker profile of the user (`403` if none);
   2. locks and reads the hike (`404` if it does not exist or belongs to another hiker; ids outside the `INTEGER` range are not queried);
   3. asks `decideHikeCompletion` with the hut-local time now: already closed → `409`; departure still ahead → cancelled; otherwise → completed;
   4. stores `completed_at` (now) and `cancelled`.
3. The answer is `200` with the closed hike.

| Hut-local time of the request                 | Result                                      |
| --------------------------------------------- | ------------------------------------------- |
| Before the planned departure                  | `cancelled: true`                           |
| From the departure minute to the return       | `cancelled: false` (safely completed)       |
| After the expected return                     | `cancelled: false` (late, safely completed) |
| Any time, hike already completed or cancelled | `409`                                       |

## API

### `POST /api/hikes/:id/complete`

Hikers only. No body: the hiker comes from the session.

```bash
curl -b cookies.txt -X POST http://localhost:3000/api/hikes/1/complete
```

Response `200 OK`:

```json
{
  "id": 1,
  "destination": "Monte Vettore",
  "route": "From Forca di Presta",
  "passagePoints": ["Forca di Presta", "Rifugio Tito Zilioli"],
  "departureDate": "2035-06-01",
  "departureTime": "08:00",
  "returnDate": "2035-06-01",
  "returnTime": "17:00",
  "predefinedHikeId": 2,
  "completedAt": "2035-06-01T14:20:00.000Z",
  "cancelled": false
}
```

Before the departure the same call answers with `"cancelled": true`.

### Changes to MH-20 endpoints

`POST /api/hikes`, `GET /api/hikes/mine` and `GET /api/staff/hikes` add to every hike:

| Field         | Type           | Meaning                                                                |
| ------------- | -------------- | ---------------------------------------------------------------------- |
| `completedAt` | string \| null | When the hiker closed the hike (ISO timestamp, UTC); `null` while open |
| `cancelled`   | boolean        | `true` if it was closed before its departure; `false` otherwise        |

`POST /api/hikes` no longer refuses a period that overlaps a completed or cancelled hike.

### Errors

| Status | When                                          | `message`                                        |
| ------ | --------------------------------------------- | ------------------------------------------------ |
| `400`  | The id is not an integer                      | `Validation failed (numeric string is expected)` |
| `401`  | No active session cookie                      | `Not authenticated`                              |
| `403`  | Role is not `HIKER`                           | `Operation not allowed for your role`            |
| `403`  | The user has no hiker profile                 | `A hiker profile is required to complete a hike` |
| `404`  | The hike does not exist or is another hiker's | `Hike not found`                                 |
| `409`  | The hike is already completed                 | `This hike is already marked as completed`       |
| `409`  | The hike is already cancelled                 | `This hike is already cancelled`                 |

## Web app

Not implemented yet (R9). The contract is ready: `completedAt` and `cancelled` are in `RegisteredHike` and `StaffHike` of the shared package, so `hikeState` can add the _Completed_ and _Cancelled_ states and My hikes can call `POST /api/hikes/:id/complete` (confirm first: the action cannot be undone).

## Data model

| Table   | Change / Role                                               |
| ------- | ----------------------------------------------------------- |
| `hikes` | New columns `completed_at`, `cancelled` and a CHECK on them |

| Column         | Type           | Notes                                                                        |
| -------------- | -------------- | ---------------------------------------------------------------------------- |
| `completed_at` | TIMESTAMPTZ(3) | Nullable: when the hiker closed the hike                                     |
| `cancelled`    | BOOLEAN        | Not null, default `false`; CHECK `NOT cancelled OR completed_at IS NOT NULL` |

Migrations:

- `20261129170000_complete_a_hike`

## Configuration

No new variables. The hut's time zone is `BOOKING_TIMEZONE` (default `Europe/Rome`).

## Code map

| Path                                                           | Content                                                               |
| -------------------------------------------------------------- | --------------------------------------------------------------------- |
| `docs/stories/MH-22-confirm-safe-arrival.md`                   | This document                                                         |
| `packages/shared/src/hikes.ts`                                 | `RegisteredHike.completedAt`, `RegisteredHike.cancelled`              |
| `apps/api/prisma/schema.prisma`                                | `Hike.completedAt`, `Hike.cancelled`                                  |
| `apps/api/prisma/migrations/20261129170000_complete_a_hike/`   | The two columns and the CHECK                                         |
| `apps/api/src/hikes/domain/hike.ts`                            | `Hike.completedAt`, `Hike.cancelled`                                  |
| `apps/api/src/hikes/domain/hike-completion-policy.ts`          | `decideHikeCompletion`: completed, cancelled or already closed        |
| `apps/api/src/hikes/application/hikes.repository.port.ts`      | `lockHike`, `complete`; `findOverlapping` ignores closed hikes        |
| `apps/api/src/hikes/application/complete-hike.ts`              | `CompleteHike`: profile, lock, decision and update in one transaction |
| `apps/api/src/hikes/application/to-registered-hike.ts`         | `completedAt` and `cancelled` in the API shape                        |
| `apps/api/src/hikes/infrastructure/prisma-hikes.repository.ts` | Hike row lock, update, `completedAt: null` in the overlap query       |
| `apps/api/src/hikes/presentation/hikes.controller.ts`          | `POST /api/hikes/:id/complete`                                        |
| `apps/api/src/hikes/hikes.module.ts`                           | `CompleteHike` provider                                               |

## Testing

| Spec                                                                | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api/src/hikes/domain/hike-completion-policy.spec.ts`          | R3, R4, R5: one minute before the departure (cancelled), the departure minute and later (completed), after the return, a departure at midnight, across a change of year, already completed, already cancelled (also before the departure)                                                                                                                                                                                                                                                  |
| `apps/api/src/hikes/application/complete-hike.spec.ts`              | Black box R1–R5 (profile, unknown and foreign hike as `404`, a foreign closed hike as `404` not `409`, completed, cancelled, late, `409` twice); white box R8 (everything in one unit of work, profile before lock, lock before update, no update when the lock fails), hut time zone vs UTC, summer time, return minute, configured zone                                                                                                                                                  |
| `apps/api/src/hikes/presentation/hikes.controller.spec.ts`          | `POST /hikes/:id/complete`: `200` completed and cancelled, current time passed, body ignored, `403` for employee and warden, `400` for a non-integer id, integer ids out of range passed to the use case, `403`/`404`/`409` (completed and cancelled) mapped                                                                                                                                                                                                                               |
| `apps/api/src/hikes/infrastructure/prisma-hikes.repository.spec.ts` | `lockHike` (bound `FOR UPDATE`, lock before read, invalid ids not queried, largest id), `complete` (completed and cancelled, database error), overlap query with `completedAt: null`                                                                                                                                                                                                                                                                                                       |
| `apps/api/src/hikes/application/list-predefined-hikes.spec.ts`      | `toRegisteredHike` passes `completedAt` and `cancelled` through                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/api/test/hike-complete.int-spec.ts`                           | PostgreSQL: R1–R8, departure minute boundary in Rome, foreign and out-of-range ids, first time kept, re-registering after a cancel and after an early completion, CHECK, two concurrent completions, row lock                                                                                                                                                                                                                                                                              |
| `apps/web/src/pages/MyHikesPage.test.tsx`                           | A page left open: a planned hike becomes under way after its departure (Cancel hike → Confirm safe arrival), a hike under way moves to Past after its expected return                                                                                                                                                                                                                                                                                                                      |
| `apps/web/src/pages/MyHikesPage.test.tsx` (errors)                  | A hike closed meanwhile: the `409` message in a toast after the card has left Upcoming; `404` in a toast; `403` and an unexpected error (safe arrival and cancellation) kept in the card, with the button still there                                                                                                                                                                                                                                                                      |
| `apps/web/src/pages/MyHikesPage.test.tsx` (closing)                 | R9: safe arrival of a hike under way and cancellation of a planned one (dialog, toast, card moved to Past with its state and time), Keep hike, the toast follows the answer of the server, a late hiker confirms a past hike, no button on a closed hike, the list read again                                                                                                                                                                                                              |
| `apps/web/src/pages/StaffHikesPage.test.tsx`                        | R7: completed and cancelled hikes counted and listed in Past with their state and time; no button for the staff                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/web/src/lib/useNow.test.ts`                                   | The current time at start, refreshed every 30 seconds or at the given interval, timer restarted on a new interval and stopped on unmount                                                                                                                                                                                                                                                                                                                                                   |
| `e2e/tests/api/hike-complete.spec.ts`                               | R1–R6, R8 over HTTP: `401`; `403` for employee and warden and without a hiker profile; another hiker's hike `404` (left open); unknown hike `404`, id not a number `400`; a hike under way completed, a hike past its return completed (late), a future hike cancelled; the staff list with `completedAt` and `cancelled`; `409` already completed / already cancelled with the first time kept; two completions together (`200` + `409`); the period of a cancelled hike registered again |
| `e2e/tests/web/complete-hike.spec.ts`                               | R9 in the browser (time zone of the hut): **Confirm safe arrival** with **Keep hike open** first, toast, the hike in **Past** as **Completed** with its time; **Cancel hike** with **Keep hike** first, **Cancelled**; a late hiker from **Past**; a hike closed meanwhile completed once (first time kept, the `409` message in a toast); the staff see the closed hikes in **Past** with their state and cannot close them                                                               |

The MH-20 specs were updated to the two new fields (`hikes.int-spec.ts`, `e2e/tests/api/hikes.spec.ts`, the unit fixtures and the web test fixtures).

### Try it manually

1. Start the stack and seed it: `docker compose up --build -d`, then `npm run prisma:seed -w @mountain-hut/api`.
2. Sign in as the demo hiker: `curl -c cookies.txt -H 'Content-Type: application/json' http://localhost:3000/api/auth/login -d '{"email":"hiker@mountainhut.com","password":"Password123!"}'`.
3. Register a hike in the future (the `POST /api/hikes` example of MH-20) and note its `id`.
4. `curl -b cookies.txt -X POST http://localhost:3000/api/hikes/<id>/complete`: `200` with `"cancelled": true`. Again: `409` `This hike is already cancelled`.
5. Register the same period again: `201` (the cancelled hike no longer overlaps).
6. For a hike under way, write one in the database (`departure_at` yesterday, `return_at` tomorrow) and complete it: `200` with `"cancelled": false`.
7. Sign in as an employee and `GET /api/staff/hikes`: the two hikes carry `completedAt` and `cancelled`.

## Open points

- **Web app (R9).** Button on My hikes, _Completed_ / _Cancelled_ states in `hikeState`, staff tabs.
- **MH-21.** The check-in (`POST /api/hikes/:id/check-in`, still to implement) should refuse a closed hike (`409`), and the _Active_ tab should leave closed hikes out. MH-21's draft contract uses `403` for another hiker's hike; MH-22 uses `404` like the bookings: to align.
- **Staff closing a hike.** The story is the hiker's. If the hut needs to close a hike for a hiker who phoned in, add the staff roles to the endpoint.
- **E2E tests.** Done: `e2e/tests/api/hike-complete.spec.ts` and `e2e/tests/web/complete-hike.spec.ts`. They write the hikes under way or past straight in the database (`insertHike`, moments of `e2e/fixtures/hikes.ts`): `docker compose up --build -d --wait && npm run test:e2e -- tests/api/hike-complete.spec.ts tests/web/complete-hike.spec.ts`.
- **Report to the staff:** the decision of issue #53 (a hike starts at its departure) is not in the Clarifications of MH-22.
