# MH-21 — View active hikes

|                |                                                                        |
| -------------- | ---------------------------------------------------------------------- |
| **Status**     | API, data model and web complete; unit, integration and E2E tests done |
| **Depends on** | MH-20 (registered hikes, `GET /api/staff/hikes`, `StaffHikesPage`)     |

## User story

**Business value:** 932

As an employee,  
I want to see all hikers who are currently registered as being on a hike,  
so that I can monitor their expected return times.

### Clarifications

From the story in the course repository:

- Hike information: destination (name), route (a text description, e.g. "via the Chiaretto lake"), intermediate passage points (e.g. "Viso Mozzo").
- No approved clarifications yet.

From the course issues:

- [#53](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/53) (closed): a hike is considered started at its planned departure time; a hiker who does not leave declares the hike finished with MH-22.

Team decisions:

- _Active hike._ A hike is active from its planned departure until its expected return, once a check-in confirmed it has started.
- _Check-in by either side._ The hiker (own hike) or the staff (any hike) can check in; one check-in is enough.
- _Started without check-in._ When the departure has come and nobody checked in, the hike is listed with the active ones and flagged **No check-in**: the staff can call the hiker and check them in.
- _Check-in from the departure on._ The button appears only once the planned departure has come and until the expected return.
- _Past._ From the expected return on, the hike is past, checked in or not.

## Requirements

| #   | Requirement                                                                       | Status     | Implemented in                                                    |
| --- | --------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------- |
| R1  | Employee and warden see the active hikes                                          | Done (web) | `StaffHikesPage` (`/staff/hikes`), tab **Active**                 |
| R2  | Each hike shows destination, route, passage points, departure and expected return | Done       | `HikeCard` (with the time left until the return on active hikes)  |
| R3  | The hiker or the staff check in a started hike                                    | Done       | `POST /api/hikes/:id/check-in`, `CheckInButton`, `useCheckInHike` |
| R4  | A started hike without check-in is flagged, so the staff can call the hiker       | Done (web) | `hikeState` (`NO_CHECK_IN`), `HikeCard` badge **No check-in**     |

## How it works

- **State on the web.** `hikeState` computes, from hut-local moments: _Planned_ before the departure; _No check-in_ from the departure while `checkedInAt` is empty; _Under way_ from the departure once checked in; _Past_ from the expected return.
- **Time left.** `returnCountdown` turns the expected return into "Due back in 7h 20m" ("Due back now" at the return), shown beside the state badge of the active hikes and refreshed with `useNow`, so the staff monitor who is due back without reading the dates.
- **Check-in time.** `RegisteredHike.checkedInAt` comes from the list endpoints (`checked_in_at`): a hike started and checked in reads _Under way_ and shows the time of the check-in.

## API

### `POST /api/hikes/:id/check-in`

- Roles: `HIKER` (own hike only), `EMPLOYEE`, `WARDEN` (`HikesController.checkInHike`, `CheckInHike`, `decideHikeCheckIn`).
- Allowed from the planned departure until the expected return; a second check-in keeps the first time.
- `200` with the `RegisteredHike`, `checkedInAt` set (ISO timestamp).
- Errors: `401`, `403` (another hiker's hike), `404` (unknown hike), `409` (hike not started or already past).
- `GET /api/hikes/mine` and `GET /api/staff/hikes` add `checkedInAt` to each hike.

## Web app

### Hikes for the staff (`/staff/hikes`)

Tabs **Active** (default), **Planned**, **Past**, each with its count. **Active** holds the hikes under way and the ones started without a check-in: those without a check-in first, then the soonest expected return. Each card shows destination, state badge, the time left until the expected return while the hike is active ("Due back in 7h 20m"), route, passage points, departure, expected return, the check-in time when there is one, and the hiker's contacts. A **Check in** button sits on the cards flagged **No check-in** ("Checking in…" while sending). Success: toast "Check-in recorded: <destination>."; failure: error toast with the API message on `403`, `404`, `409`, the session text on `401`, "The check-in could not be recorded. Please try again." otherwise. The list refreshes every minute, and the states are recomputed every 30 seconds (`useNow`), so a hike leaves **Active** at its expected return even without new data. Each card sends its own check-in, so clicks on different cards do not interfere.

### My hikes (`/hikes`)

The hiker's own hike flagged **No check-in** has the same **Check in** button and toasts.

## Code map

| File                                                        | What                                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| `packages/shared/src/hikes.ts`                              | `RegisteredHike.checkedInAt`                                           |
| `apps/api/prisma/migrations/20261129154329_hike_check_in/`  | `checked_in_at` column                                                 |
| `apps/api/src/hikes/domain/hike-check-in-policy.ts`         | `decideHikeCheckIn` (from the departure, until the return)             |
| `apps/api/src/hikes/application/check-in-hike.ts`           | `CheckInHike` (404, 403, 409; first check-in kept)                     |
| `apps/api/src/hikes/presentation/hikes.controller.ts`       | `POST /api/hikes/:id/check-in`                                         |
| `apps/web/src/api/hikes.ts`, `apps/web/src/api/useHikes.ts` | `checkInHike`, `useCheckInHike` (refreshes my and staff hikes)         |
| `apps/web/src/lib/hikeState.ts`                             | `NO_CHECK_IN` state and label, `returnCountdown`                       |
| `apps/web/src/lib/useNow.ts`                                | Current time refreshed every 30 seconds                                |
| `apps/web/src/components/HikeCard.tsx` (+ `.css`)           | `CheckInButton` (own request, toasts), check-in time, badge, time left |
| `apps/web/src/pages/StaffHikesPage.tsx`                     | Tab **Active**, ordering, staff check-in                               |
| `apps/web/src/pages/MyHikesPage.tsx`                        | Hiker check-in                                                         |

## Testing

| Spec                                                                   | Covers                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/hikes/domain/hike-check-in-policy.spec.ts`               | `decideHikeCheckIn`: boundaries of the departure (07:59 refused, 08:00 accepted) and of the return (17:29 accepted, 17:30 refused), hikes over several days and across the new year, a return equal to the departure                                                                                                                                                                                                         |
| `apps/api/src/hikes/application/check-in-hike.spec.ts`                 | `CheckInHike`: hiker on their own hike, `FORBIDDEN` on another hiker's hike or without a profile, employee and warden on any hike, `NOT_FOUND`, `CONFLICT` before the departure and from the return (Europe/Rome, summer time, configured time zone), a second check-in keeps the first time even after the return; white box: one unit of work, order of the checks (403 before 409), read after the update                 |
| `apps/api/src/hikes/infrastructure/prisma-hikes.repository.spec.ts`    | `findById` (invalid ids without a query), `markCheckedIn` (`updateMany` only where `checkedInAt` is null), mapping of `checkedInAt`                                                                                                                                                                                                                                                                                          |
| `apps/api/src/hikes/presentation/hikes.controller.spec.ts`             | `POST /hikes/:id/check-in`: `200` for hiker, employee and warden, current time passed, body ignored, `400` on ids not integers, `DomainError` mapped to `403`, `404`, `409`                                                                                                                                                                                                                                                  |
| `apps/api/src/hikes/application/list-predefined-hikes.spec.ts`         | `toRegisteredHike`: `checkedInAt` as an ISO timestamp or `null`                                                                                                                                                                                                                                                                                                                                                              |
| `apps/web/src/lib/hikeState.test.ts`                                   | `NO_CHECK_IN` from the departure until the return, `null` or missing check-in; `returnCountdown` (minutes, hours, days, "Due back now" from the last minute on, across the new year)                                                                                                                                                                                                                                         |
| `apps/web/src/lib/useNow.test.ts`                                      | Refresh every 30 seconds (or the given interval), timer stopped on unmount                                                                                                                                                                                                                                                                                                                                                   |
| `apps/web/src/api/hikes.test.ts`, `apps/web/src/api/useHikes.test.tsx` | `checkInHike` (`POST` without a body, API errors), `useCheckInHike` (refreshes my and staff hikes, nothing on failure)                                                                                                                                                                                                                                                                                                       |
| `apps/web/src/components/HikeCard.test.tsx`                            | Badges, time left only on active hikes, check-in time, **Check in** only on **No check-in** when allowed; sending ("Checking in…"), success toast, error toasts (`403`, `404`, `409`, `401`, other), each card with its own request                                                                                                                                                                                          |
| `apps/web/src/pages/StaffHikesPage.test.tsx`                           | MH-20 cases; MH-21: **Active** with and without check-in and counts, order (no check-in first, then the soonest return), flag, time left, check-in and list read again, error toasts, a hike entering **Active** at its departure and leaving it at its return without new data                                                                                                                                              |
| `apps/web/src/pages/MyHikesPage.test.tsx`                              | MH-20 cases; MH-21: the hiker's started hike flagged with **Check in**, check-in and list read again, error toast                                                                                                                                                                                                                                                                                                            |
| `apps/api/test/hikes-check-in.int-spec.ts`                             | The check-in against PostgreSQL                                                                                                                                                                                                                                                                                                                                                                                              |
| `e2e/tests/api/hike-check-in.spec.ts`                                  | R3 over HTTP: `401`; the hiker on their own hike (`200`, time in `GET /api/hikes/mine`); `403` on another hiker's hike (the owner still can) and without a hiker profile; employee and warden on any hike (time in `GET /api/staff/hikes`); `409` before the departure and from the expected return; a second check-in keeps the first time; two check-ins together keep one time; `404` unknown hike; `400` id not a number |
| `e2e/tests/web/active-hikes.spec.ts`                                   | R1–R4 in the browser (time zone of the hut): **Active** by default, a started hike flagged **No check-in** with "Due back in …" and the hiker; **Check in** (toast, **Under way**, check-in time, stored); order (no check-in first, then the soonest return); planned and past hikes outside **Active** without **Check in**; a hike gone meanwhile (error toast); the hiker checking in on **My hikes**                    |

The E2E tests write the started, planned and past hikes straight in the database (`insertHike`, with the hut-local moments of `e2e/fixtures/hikes.ts`): the API registers only hikes that have not departed yet.

```bash
docker compose up --build -d --wait && npm run test:e2e -- tests/api/hike-check-in.spec.ts tests/web/active-hikes.spec.ts
```

### Try it manually

1. `docker compose up --build -d`, sign in as an employee, open **Hikes**.
2. A hike whose departure has passed shows in **Active** with **No check-in** and the time left until the expected return.
3. **Check in** records the check-in: the toast reads "Check-in recorded: <destination>.", the badge turns **Under way** and the card shows the check-in time.
4. The same hike on the hiker's **My hikes** reads **Under way** too.

## Open points

- **Report to the staff:** the check-in rule and #53 are not in the story's Clarifications.
