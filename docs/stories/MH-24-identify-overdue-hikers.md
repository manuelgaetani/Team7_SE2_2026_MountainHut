# MH-24 — Identify overdue hikers

|                |                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| **Status**     | API (checked by hand) and web app complete; unit, integration, web app and E2E tests done             |
| **Depends on** | MH-20 (registered hikes, expected return), MH-22 (`completed_at`), MH-03 (emails and `notifications`) |

## User story

As an employee,  
I want to be alerted when a hiker has not checked in by the expected time,  
so that I can assess the situation and initiate the appropriate safety procedure.

Notes of the story: if a hiker does not record the end of the hike, 2 hours after the expected return time they are considered missing and the system sends a notification; a new notification is sent after each following hour until 6 hours are reached. The notification is a pop-up on the app web page and an email to the warden.

### Clarifications

From the story in the course repository: if, after the 2-hour deadline has passed and the warden was notified, the hiker marks a safe arrival, the notifications stop, the hike disappears from the list of active hikes, the system sends a "hiker returned" email to the warden and shows a pop-up to the staff to let them know the emergency is solved (R3, R8, R9). The web app follows it: a hike still open after its expected return stays among the active hikes until the hiker closes it, and the "Hiker back" pop-up tells the staff.

From the course issues:

- [#52](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/52) (closed, filed under MH-24): if the server is down or not reachable, it is fine to send a single notification when it is available again. **Not yet copied into the story's Clarifications**: flagged to the staff.
- [#51](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/51) (closed, MH-20): planned departure and expected return date and time are mandatory.
- [#53](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/53) (closed, MH-21): a hike starts at its planned departure; a hiker who does not leave closes it with MH-22.

Team assumptions (open questions sent to the PO, see [Open points](#open-points)):

- _Hours._ Alerts at 2, 3, 4, 5 and 6 hours after the expected return (5 alerts), counted in real hours. Then no more alerts, but the hike stays late (open) for the staff until it is closed.
- _What stops the alerts._ Only the hiker completing the hike (MH-22). The check-in of the departure (MH-21) plays no role: a hike starts on its own (#53). A cancelled hike (closed before its departure) is never late.
- _Recipients._ Both the pop-up and the email go to every staff member: employees and wardens.
- _Pop-ups._ Kept until each staff member closes them, so who signs in later sees the alerts raised meanwhile; a delay of about one minute is accepted. Closing a pop-up does not stop the following alerts.
- _Hiker back._ When a hiker already alerted as late completes the hike, the staff get a "hiker back" pop-up and email, and the late pop-ups of that hike disappear.
- _Content._ Name and mobile of the hiker, destination, expected return, hours late and a link to the staff hikes page. Route, party and emergency contact are left to MH-25.
- _After a stop (#52)._ Only the current hour is sent; the hours missed are recorded as skipped. Hikes expected back 24 hours ago or more get no alert any more (an old hike never closed does not alert when the check first runs).

## Requirements

| #   | Requirement                                                                                                       | Status | Implemented in                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------- |
| R1  | A check runs every minute (can be turned off with `OVERDUE_HIKES_JOB=off`)                                        | Done   | `OverdueHikesJob`, `ScheduleModule.forRoot()`, `AppConfig.overdueHikesJob`                    |
| R2  | An open hike gets an OVERDUE alert at 2, 3, 4, 5 and 6 real hours after its expected return (hut local time)      | Done   | `planOverdueAlert`, `instantOf`, `CheckOverdueHikes`                                          |
| R3  | A completed or cancelled hike gets no OVERDUE alert                                                               | Done   | `findOverdueCandidates` (`completedAt: null`), check under the hike lock                      |
| R4  | After a stop only the current hour is raised; the missed hours are stored as skipped and never sent (#52)         | Done   | `planOverdueAlert.skippedHours`, `hike_alerts.skipped`                                        |
| R5  | No alert for a hike expected back 24 hours ago or more                                                            | Done   | `planOverdueAlert`, `HIKE_OVERDUE_CATCH_UP_HOURS`                                             |
| R6  | Each alert is emailed to every employee and warden, each attempt recorded in `notifications`                      | Done   | `HikeAlertAdapter`, `NotificationService.sendHikeAlert`, `hikeAlertEmail`                     |
| R7  | A failed email is recorded as `FAILED` and not retried; the alert and its pop-up stay                             | Done   | `NotificationService.deliver`                                                                 |
| R8  | A hike completed after an alert gets one RETURNED alert (pop-up and email)                                        | Done   | `CheckOverdueHikes.raiseReturnedAlerts`, `findReturnedCandidates`                             |
| R9  | Staff list their pop-ups: sent alerts not closed by them; the OVERDUE ones of a completed hike are hidden         | Done   | `GET /api/staff/hike-alerts`, `ListHikeAlerts`, `findForStaff`                                |
| R10 | A staff member closes a pop-up for themselves only (`204`, again `204`); unknown or skipped alert `404`           | Done   | `POST /api/staff/hike-alerts/:id/dismiss`, `DismissHikeAlert`                                 |
| R11 | Only `EMPLOYEE` and `WARDEN` use the alert endpoints (`401` / `403` otherwise)                                    | Done   | `StaffHikeAlertsController` (`@Roles('EMPLOYEE', 'WARDEN')`)                                  |
| R12 | Two checks running together (two instances) raise each alert once                                                 | Done   | `HikesRepository.lockHike` (`SELECT ... FOR UPDATE`), `UNIQUE(hike_id, kind, hours_overdue)`  |
| R13 | Web app: pop-up for the staff on every page, polling the list; close button; late hikes flagged in the staff list | Done   | `HikeAlertsBell`, `useHikeAlerts`, `useDismissHikeAlerts`, `staffHikeState`, `StaffHikesPage` |

### Decisions

- **Scheduler.** `@nestjs/schedule`, a cron every minute in the API process (`OverdueHikesJob`). A run still going when the next minute starts is skipped. The job can be turned off with `OVERDUE_HIKES_JOB=off`, so tests that do not cover MH-24 get no alert emails.
- **Real hours.** The expected return is the hut's wall clock (`TIMESTAMP` without time zone, as in MH-20). `instantOf` turns it into a real instant with `BOOKING_TIMEZONE`, then the hours are real hours: across a daylight saving switch an alert still comes 2 real hours after the return. A return that does not exist on the clock (spring forward) counts from one hour later on the wall clock; one that happens twice (fall back) from its second occurrence.
- **One row per hour.** `hike_alerts` stores one OVERDUE row per hike and hour (`UNIQUE(hike_id, kind, hours_overdue)`), sent or `skipped`, and one RETURNED row per hike. The pop-ups are the rows themselves; who closed them is in `hike_alert_dismissals`. The emails stay in `notifications`, linked to the alert.
- **Concurrency.** Each alert is raised in its own transaction that locks the hike row (the same lock as the MH-22 completion), then decides again on what is stored. A completion and a check at the same moment cannot produce a late alert for a completed hike; two checks cannot raise the same hour twice (and the unique key is a second guard).
- **Emails after the commit.** The emails are sent after the transaction, one per staff member, with a single attempt (as MH-06 changes). An SMTP failure never undoes an alert.
- **RETURNED at once, and by the check.** `CompleteHike` (MH-22) calls `CheckOverdueHikes.executeReturned` right after the completion commits, not awaited: the "hiker back" alert and its email come at once, and a failure never changes the answer to the hiker. The minute check still raises the RETURNED alerts it finds (an API stop between the completion and the alert, an error), so none is lost; the unique RETURNED row per hike and the hike lock keep it to one. A cancelled hike raises nothing. With the 10-second polling of the web app the pop-up reaches the staff in about 10 seconds. The late pop-ups of the hike disappear at once, because the list hides OVERDUE alerts of completed hikes.
- **Catch-up window.** Only hikes expected back in the last 24 hours are checked. Without it, the first run on a database with old hikes never closed (the demo data, a hut that never used MH-22) would send a "6 hours late" email for each.
- **Late hikes in the staff list.** No new field in `GET /api/staff/hikes`: the web app already has `returnDate`, `returnTime` and `completedAt` to flag a hike late from 2 hours after the return (as it flags "No check-in" for MH-21).
- **Language.** API messages and emails are in English.

## How it works

Every minute `OverdueHikesJob.run` calls `CheckOverdueHikes.execute(now)`:

1. **OVERDUE.** `findOverdueCandidates` reads the open hikes expected back between 26 hours ago and 2 hours from now (hut wall clock, with a margin for the time zone) that have no 6-hour alert yet, with their latest recorded hour. For each one `planOverdueAlert(instantOf(returnAt), now, lastHours)`:
   - less than 2 hours or 24 hours or more after the return → nothing;
   - otherwise the current hour (at most 6), if it is after the latest recorded one, plus the hours in between as skipped.
     When there is something to raise, a transaction locks the hike, checks it is still open, plans again with the stored hours, then inserts the skipped rows and the new alert.
2. **RETURNED.** `findReturnedCandidates` reads the hikes completed in the last 24 hours (not cancelled) that have a sent OVERDUE alert and no RETURNED alert. For each one a transaction locks the hike, checks again and inserts the RETURNED alert.
3. **Emails.** For each new alert `HikeAlertNotifier.notify` loads the alert, the hike and its hiker, then emails every `EMPLOYEE` and `WARDEN` account (`HIKE_OVERDUE` or `HIKE_RETURNED` in `notifications`, with `hike_alert_id`).

A hike expected back at 18:00 and never closed (hut local time, `now` when the check runs):

| Check at                                | Recorded                                         | Emails and pop-ups                |
| --------------------------------------- | ------------------------------------------------ | --------------------------------- |
| 19:59                                   | —                                                | —                                 |
| 20:00                                   | OVERDUE 2                                        | "2 hours late"                    |
| 21:00 … 24:00                           | OVERDUE 3 … 6                                    | one each hour                     |
| Server down 20:30–23:10, check at 23:10 | OVERDUE 3, 4 skipped, OVERDUE 5                  | only "5 hours late"               |
| After 24:00                             | nothing more                                     | the hike stays open               |
| Hiker completes, 22:15                  | RETURNED (at once; the next check at the latest) | "hiker back"; late pop-ups hidden |

## API

### `GET /api/staff/hike-alerts`

Employees and wardens. The pop-ups the logged-in staff member has not closed: sent alerts (not skipped), the OVERDUE ones only while the hike is open, the latest first.

```bash
curl -b cookies.txt http://localhost:3000/api/staff/hike-alerts
```

Response `200 OK`:

```json
[
  {
    "id": 30,
    "kind": "OVERDUE",
    "hoursOverdue": 2,
    "createdAt": "2026-12-08T03:03:00.012Z",
    "hike": {
      "id": 11,
      "destination": "Monte Vettoretto",
      "returnDate": "2026-12-08",
      "returnTime": "01:57",
      "completedAt": null
    },
    "hiker": { "fullName": "Marco Rossi", "phone": "+39 347 2109845" }
  }
]
```

| Field          | Type                        | Meaning                                                                 |
| -------------- | --------------------------- | ----------------------------------------------------------------------- |
| `kind`         | `"OVERDUE"` \| `"RETURNED"` | Late hiker, or a late hiker back                                        |
| `hoursOverdue` | number \| null              | OVERDUE: whole hours after the expected return (2–6); RETURNED: `null`  |
| `createdAt`    | string                      | When the alert was raised (ISO timestamp, UTC)                          |
| `hike`         | object                      | Expected return in the hut's local time; `completedAt` set for RETURNED |
| `hiker`        | object                      | Name and mobile, to call them                                           |

### `POST /api/staff/hike-alerts/:id/dismiss`

Employees and wardens. Closes the pop-up for the logged-in member only; the others still see it, and the following alerts of the hike still come. No body. `204 No Content`, also when it was already closed.

```bash
curl -b cookies.txt -X POST http://localhost:3000/api/staff/hike-alerts/30/dismiss
```

### Errors

| Status | When                                             | `message`                                        |
| ------ | ------------------------------------------------ | ------------------------------------------------ |
| `400`  | The id is not an integer                         | `Validation failed (numeric string is expected)` |
| `401`  | No active session cookie                         | `Not authenticated`                              |
| `403`  | Role is not `EMPLOYEE` or `WARDEN`               | `Operation not allowed for your role`            |
| `404`  | Dismiss: the alert does not exist or was skipped | `Alert not found`                                |

### Emails

Sent to every employee and warden, from `MAIL_FROM`:

- `[EMERGENCY] Missing hiker: <name> is <n> hours late` — hiker, mobile, destination, expected return, link to `<WEB_URL>/staff/hikes`.
- `Hiker back: <name> has completed the hike` — the same details and when the hike was completed.

## Web app

### The alert bell and its toasts

`HikeAlertsBell`, in the navigation bar beside the account menu, is the pop-up of the story for the signed-in employee or warden, on every page. Visitors, hikers and a staff member who must first change the generated password (MH-07) have no bell and never ask for the alerts.

- **Polling.** `useHikeAlerts` reads `GET /api/staff/hike-alerts` every 10 seconds (`HIKE_ALERTS_POLL_MS`); the API raises the missing-hiker alerts once a minute.
- **Toasts of the alerts.** Toasts announce the alerts, with the same words as the emails. Each has a `Show` button that opens the bell and takes away the other toasts of the alerts, except the summary. Dismissing a toast (×) does not close the alert: it stays in the bell. They all go when the staff member signs out.
  - **Summary:** one red toast, at the bottom, while hikers are overdue: `4 hiker alerts need attention.` (one hike per hiker; with one, `Missing hiker: <name> is <n> hours late.`). It is updated with each change and stays, `Show` included, until the alerts are gone: closed in the bell by this staff member, or the hikers are back. Its × hides it until the next new overdue alert or the next load of the app (sign in, reload), which shows it again.
  - **Latest:** a new overdue alert, while the summary also counts other hikers, gets a red toast above the summary (`Missing hiker: <name> is <n> hours late.`), until dismissed; the next new one replaces it. On a load of the app the summary alone tells the open alerts.
  - **Hiker back:** the green toast `Hiker back: <name> has completed the hike.` (several: `2 hikers are back.`) stays 30 seconds (`HIKE_ALERT_TOAST_MS`), and is announced once per browser tab (`sessionStorage`).
  - The bell panel ends above the toasts on screen and scrolls (`--toasts-height`, set by `Toast.tsx`).
- **Red dot.** The bell has a red dot while the staff member has alerts they have not closed (pulsing while a hiker is overdue); its accessible name counts them (`Hiker alerts, 2 open`). Closing is per person, as in the API: the dot of the other staff stays until they close the alert too.
- **Panel.** The bell opens the list of the open alerts, the most urgent first (the most hours late, then the hikers back), scrolling inside the panel; `Escape`, a click outside or a new page close it. Empty: `No alerts. Every hiker is accounted for.`
- **One card per hike.** The API keeps one alert per hour; the card shows the latest one and closing it closes all the alerts of that hike.
- **Overdue card:** a ring that fills from 2 to 6 hours with the hours late, `Missing hiker`, `<name> is <n> hours late`, destination and expected return, a `Call <phone>` button (`tel:` link) or `No phone number`.
- **Hiker back card:** a green ring with a check, `Hiker back`, `<name> has completed the hike`, destination and completion time. It is the pop-up the clarification asks for when the emergency is solved.
- **Actions.** `See hike` opens `/staff/hikes?hike=<id>`, also from that page: the tab of the hike opens, the search is cleared, the card is scrolled into view, takes the focus and is ringed in green for a moment; `Close` closes the alert for this staff member only (`POST .../:id/dismiss`). The card leaves at once; if the request fails it comes back with the toast `The alert could not be closed. Please try again.`; a `404` (already gone) says nothing.

The toasts got an optional `durationMs` (`useToast().show`): a time in ms, or `null` to stay until dismissed; and an action can `keep` its toast after the press (the summary). Only these alerts use them; the other toasts keep their behaviour.

### Late hikes in the staff list

`/staff/hikes` (MH-20, MH-21) uses `staffHikeState`, which adds two states for an open hike after its expected return:

| State     | When (open hike)                                     | Badge                                 | Beside the badge |
| --------- | ---------------------------------------------------- | ------------------------------------- | ---------------- |
| `LATE`    | From the expected return to 2 hours after it         | `Late` (orange)                       | `45m late`       |
| `OVERDUE` | From 2 hours after the expected return (first alert) | `Overdue` (red, red edge on the card) | `2h 30m late`    |

- Both stay in the **Active** tab, the overdue ones first, then the late ones, then the hikes without a check-in, each group by the soonest expected return.
- A hike leaves Active as soon as the hiker closes it (`Completed` in Past), as the clarification says.
- An open hike stays overdue in Active however old it is (`2d 5h late`): the emergency is over only when the hiker marks the hike done (MH-24 clarification, PO's answer on MH-25). Unlike the alerts, which stop after 6 hours and skip hikes back more than 24 hours ago, the list has no time limit. Until MH-30 lets the staff close a hike, an old hike nobody closed (demo or test data) stays there.
- The page refreshes the time every 30 seconds (`useNow`), so a late hike turns overdue on its own. The hiker's own list (MH-20, MH-22) is unchanged.

## Data model

| Table                   | Change / Role                                                             |
| ----------------------- | ------------------------------------------------------------------------- |
| `hike_alerts`           | New: one row per alert (OVERDUE per hour, sent or skipped; RETURNED once) |
| `hike_alert_dismissals` | New: the pop-ups closed by each staff member                              |
| `notifications`         | New column `hike_alert_id`; new types `HIKE_OVERDUE`, `HIKE_RETURNED`     |

`hike_alerts`:

| Column          | Type              | Notes                                                               |
| --------------- | ----------------- | ------------------------------------------------------------------- |
| `id`            | SERIAL            | Primary key                                                         |
| `hike_id`       | INTEGER           | FK `hikes`, cascade on delete                                       |
| `kind`          | `hike_alert_kind` | `OVERDUE` or `RETURNED`                                             |
| `hours_overdue` | INTEGER           | 2–6 for OVERDUE, null for RETURNED (CHECK `hike_alerts_kind_check`) |
| `skipped`       | BOOLEAN           | Default `false`; an hour missed during a stop, never sent or shown  |
| `created_at`    | TIMESTAMPTZ(3)    | When the check raised it                                            |

Unique key `(hike_id, kind, hours_overdue)`.

`hike_alert_dismissals`: `alert_id` (FK, cascade), `user_id` (FK `users`, cascade), `dismissed_at`; primary key `(alert_id, user_id)`.

Migrations:

- `20261208120000_identify_overdue_hikers`

## Configuration

| Variable            | Default | Meaning                                                                                      |
| ------------------- | ------- | -------------------------------------------------------------------------------------------- |
| `OVERDUE_HIKES_JOB` | `on`    | `on` or `off`: whether the check runs every minute. Any other value stops the API at startup |

Added to `.env.example` and `docker-compose.yml`. The hut's time zone is `BOOKING_TIMEZONE` (default `Europe/Rome`); the link in the emails uses `WEB_URL`.

New dependency: `@nestjs/schedule` in `apps/api`.

## Code map

| Path                                                                 | Content                                                                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `docs/stories/MH-24-identify-overdue-hikers.md`                      | This document                                                                                                      |
| `packages/shared/src/hike-alerts.ts`                                 | `StaffHikeAlert`, `HikeAlertKind`, hour constants                                                                  |
| `apps/api/prisma/schema.prisma`                                      | `HikeAlert`, `HikeAlertDismissal`, `HikeAlertKind`, `Notification.hikeAlertId`                                     |
| `apps/api/prisma/migrations/20261208120000_identify_overdue_hikers`  | Tables, enum values, CHECK                                                                                         |
| `apps/api/src/hikes/domain/hut-instant.ts`                           | `instantOf`: hut wall clock to real instant                                                                        |
| `apps/api/src/hikes/domain/hike-overdue-policy.ts`                   | `planOverdueAlert`: which hour to raise, which to skip                                                             |
| `apps/api/src/hikes/application/check-overdue-hikes.ts`              | `CheckOverdueHikes`: raises OVERDUE and RETURNED alerts, then emails them                                          |
| `apps/api/src/hikes/application/list-hike-alerts.ts`                 | `ListHikeAlerts`                                                                                                   |
| `apps/api/src/hikes/application/dismiss-hike-alert.ts`               | `DismissHikeAlert`                                                                                                 |
| `apps/api/src/hikes/application/hike-alerts.repository.port.ts`      | `HikeAlertsRepository` port                                                                                        |
| `apps/api/src/hikes/application/hike-alert-notifier.port.ts`         | `HikeAlertNotifier` port                                                                                           |
| `apps/api/src/hikes/infrastructure/prisma-hike-alerts.repository.ts` | Prisma implementation                                                                                              |
| `apps/api/src/hikes/infrastructure/overdue-hikes.job.ts`             | `OverdueHikesJob`: the cron every minute                                                                           |
| `apps/api/src/hikes/presentation/staff-hike-alerts.controller.ts`    | `GET /api/staff/hike-alerts`, `POST /api/staff/hike-alerts/:id/dismiss`                                            |
| `apps/api/src/hikes/hikes.module.ts`                                 | Wiring; imports `NotificationsModule`                                                                              |
| `apps/api/src/notifications/infrastructure/hike-alert.adapter.ts`    | `HikeAlertAdapter`: loads the alert and emails the staff                                                           |
| `apps/api/src/notifications/templates/hike-alert.ts`                 | `hikeAlertEmail`                                                                                                   |
| `apps/api/src/notifications/notification.service.ts`                 | `sendHikeAlert`                                                                                                    |
| `apps/api/src/config/app-config.ts`                                  | `overdueHikesJob` (`OVERDUE_HIKES_JOB`)                                                                            |
| `apps/api/src/app.module.ts`                                         | `ScheduleModule.forRoot()`                                                                                         |
| `apps/api/src/seed.ts`                                               | Demo hike of Sara Conti back at 07:00 on the demo day, never completed                                             |
| `apps/web/src/api/hikeAlerts.ts`                                     | `fetchHikeAlerts`, `dismissHikeAlert`                                                                              |
| `apps/web/src/api/useHikeAlerts.ts`                                  | `useHikeAlerts` (polling), `useDismissHikeAlerts` (closes a hike's alerts)                                         |
| `apps/web/src/components/HikeAlertsBell.tsx` (`.css`)                | The bell, its red dot, its panel of alerts and the toasts of new alerts                                            |
| `apps/web/src/components/AlertsMenu.tsx` (`.css`)                    | The bell button and its panel, shared with the booking updates of the hikers (MH-14)                               |
| `apps/web/src/components/NavBar.tsx`                                 | Shows the bell to the staff beside the account menu                                                                |
| `apps/web/src/components/Toast.tsx`, `useToast.ts`                   | Optional `durationMs` of a toast, an action that keeps its toast, `--toasts-height`                                |
| `apps/web/src/lib/hikeState.ts`                                      | `LATE`, `OVERDUE`, `staffHikeState`, `lateBy`, `isLate`                                                            |
| `apps/web/src/components/HikeCard.tsx` (`.css`)                      | Late and overdue badges, how late, red edge of an overdue hike                                                     |
| `apps/web/src/pages/StaffHikesPage.tsx`                              | Late and overdue hikes in Active, the most urgent first; `?hike=<id>` opens the tab of that hike and scrolls to it |

## Testing

Unit tests (Vitest, every MH-24 file at 100% statements and branches) next to the code in `apps/api/src`; integration tests against PostgreSQL in `apps/api/test/hike-alerts.int-spec.ts`; web app tests (Vitest + RTL) next to the components; E2E tests (Playwright) in `e2e/tests`.

| Spec                                                                      | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/hikes/domain/hike-overdue-policy.spec.ts`                   | Black box `planOverdueAlert` (R2, R4, R5): partitions on elapsed time and latest hour; boundaries 2 h − 1 ms / 2 h, 3 h − 1 min, 24 h − 1 ms / 24 h; one alert per hour 3–6; nothing again in an hour already alerted; cap at 6; skipped hours after a stop                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `apps/api/src/hikes/domain/hut-instant.spec.ts`                           | `instantOf` (R2): winter and summer offset, midnight, UTC, a half-hour zone, inverse of `localMoment`, spring-forward gap (one hour later), fall-back overlap (second occurrence)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `apps/api/src/hikes/application/check-overdue-hikes.spec.ts`              | White box `CheckOverdueHikes`: candidate window on the hut clock; no transaction when nothing is due; lock → stored hours → insert inside the unit of work (R2, R12); skipped rows then the sent one (R4); nothing for a completed, cancelled or missing hike (R3); re-plan with what is stored; real hours across DST; RETURNED once, not for open, cancelled or already alerted hikes (R8); one failing hike does not stop the others; emails only after every commit, OVERDUE first (R6, R7)                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `apps/api/src/hikes/application/list-hike-alerts.spec.ts`                 | `ListHikeAlerts` reads the pop-ups of the logged-in member (R9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `apps/api/src/hikes/application/dismiss-hike-alert.spec.ts`               | `DismissHikeAlert` (R10): close, close twice, `NOT_FOUND` for an unknown or skipped alert                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `apps/api/src/hikes/infrastructure/overdue-hikes.job.spec.ts`             | `OverdueHikesJob` (R1): cron every minute, off with `OVERDUE_HIKES_JOB=off`, no second run while one is going, a failed run is logged and the next one runs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `apps/api/src/hikes/infrastructure/prisma-hike-alerts.repository.spec.ts` | Prisma queries: candidates (open, window, no 6-hour alert, latest hour), RETURNED candidates (sent alert, not cancelled, no RETURNED), latest hour, create OVERDUE/RETURNED, pop-ups per member (R9), dismiss with invalid ids not queried, skipped or unknown → false, `skipDuplicates` (R10)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/api/src/hikes/presentation/staff-hike-alerts.controller.spec.ts`    | Supertest: guards; `200` list for `EMPLOYEE`/`WARDEN`; `204` dismiss, again `204`; `404`; `400` for a bad id; `403` hiker and `401` visitor without calling the use case (R9, R10, R11)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `apps/api/src/notifications/infrastructure/hike-alert.adapter.spec.ts`    | `HikeAlertAdapter` (R6, R8): one email to every employee and warden, OVERDUE and RETURNED data, nothing for a skipped or unknown alert or without staff, never rejects                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/api/src/notifications/templates/hike-alert.spec.ts`                 | `hikeAlertEmail`: subjects, safety procedure text, hiker, mobile (or "Not provided"), destination, expected return on the hut clock, link, RETURNED completion time in the hut zone, HTML escaping                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/api/src/notifications/notification.service.spec.ts`                 | `sendHikeAlert`: `HIKE_OVERDUE`/`HIKE_RETURNED` recorded with `hikeAlertId`, `FAILED` recorded and not retried (R7), no email → `SKIPPED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `apps/api/src/notifications/notifications.module.spec.ts`                 | `HikeAlertNotifier` provided by `HikeAlertAdapter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/api/src/config/app-config.spec.ts`                                  | `OVERDUE_HIKES_JOB`: on by default and when empty, `on`/`off`, any other value rejected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `apps/api/test/hike-alerts.int-spec.ts`                                   | Real PostgreSQL: first alert 2 hours after the return in hut time, emailed to every employee and warden and recorded with the alert; one alert per hour; nothing for a completed or cancelled hike or after 24 hours; skipped hours after a stop, not shown as pop-ups; one RETURNED alert, late pop-ups hidden; two checks together raise each alert once; pop-ups closed per user, `404` for a skipped or unknown alert; unique hour and hours 2–6 in the database                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `apps/web/src/components/HikeAlertsBell.test.tsx`                         | Web app (R13): no bell nor request for visitors, hikers and a staff member who must change the password; bell for employee and warden; red dot and count while alerts are open, none without; overdue card (texts, `tel:` link, no phone, See hike to `?hike=<id>`, Close); Hiker back card; most urgent first, one card per hike; See hike on the hikes page too, closing the panel; Escape closes the panel; Close closes all the alerts of the hike and the dot goes; failure brings it back with a toast; `404` says nothing; toasts: the summary of the overdue hikers (with one, the hiker), kept until the alerts are gone, again on the next load and after its × with the next new alert; the latest new overdue hiker above it, replaced by the next; the next hour of a hiker; Show opens the bell and leaves only the summary; hiker back for 30 seconds, once per tab; all taken away on sign out; polling every 30 seconds |
| `apps/web/src/lib/hikeState.test.ts` (MH-24 part)                         | `staffHikeState`: Late from the return, Overdue at 2 hours and for days after, never Past while open, across midnight, closed hikes; `lateBy`; `isLate`; the two new labels                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `apps/web/src/pages/StaffHikesPage.test.tsx` (MH-24 part)                 | Late and overdue hikes counted in Active, order overdue → late → no check-in, badges and how late, a closed hike in Past, an old open hike still overdue in Active, Late turning Overdue as time passes; `?hike=<id>` (See hike): the tab of the hike (Active, Planned, Past), highlight, focus and scroll, search cleared, again for the same link, nothing for an unknown hike                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `e2e/tests/api/hike-alerts.spec.ts`                                       | E2E through the API, with the real check of every minute and Mailpit: `401` visitor, `403` hiker, `200` employee and warden, `404` unknown alert, `400` bad id (R11); 2 hours late → one alert with the hike and the hiker, the same pop-up for the warden, one row in the database, the email to an employee and a warden with mobile, destination and link (R2, R6, R9); close twice `204`, gone for the employee only (R10); 4.5 hours late found now → the 4-hour alert sent, 2 and 3 stored as skipped, no email nor pop-up for them, `404` to close a skipped one (R4); nothing for a completed hike, one 1h40 late, one back 25 hours ago (R3, R5); the hiker completes → `200`, the late pop-up gone at once, then RETURNED with its email (R8, R9)                                                                                                                                                                              |
| `e2e/tests/web/hike-alerts.spec.ts`                                       | E2E in the browser (R13): the red toast and the bell with the red dot after sign in; the card with the `tel:` link and See hike (`/staff/hikes?hike=<id>`); Close removes it for the employee only; `/staff/hikes` puts the overdue hike (Overdue, `2h …m late`) before the late one (Late, `…m late`); the hiker completes → the green `Hiker back: …` toast and card; no bell for a visitor or a hiker                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `e2e/tests/web/active-hikes.spec.ts` (MH-21, changed)                     | A hike past its return stays in Active as Overdue until the hiker closes it; a closed hike is in Past; none can be checked in                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

The E2E tests write hikes already late in the database (each with a hiker of its own, deleted after the test) and wait for the check of the next minute, so they need the API with `OVERDUE_HIKES_JOB=on` (the default) and take up to about two minutes each. The alert emails go to every staff account one at a time, so on a database with many accounts left by earlier runs they take longer; the tests wait up to 90 seconds for them.

```
cd e2e
npx playwright test tests/api/hike-alerts.spec.ts tests/web/hike-alerts.spec.ts
```

### Try it manually

Checked by hand on 2026-12-08 against a throwaway database and Mailpit, with hikes expected back 1 hour, 2h05, 4h30 and 30 hours ago and one completed after an alert. Results: one 2-hour alert, one 4-hour alert with 2 and 3 skipped, nothing for the others, a RETURNED alert, 3 emails per alert (2 employees, 1 warden); pop-ups dismissed per user; a hike completed through `POST /api/hikes/:id/complete` lost its late pop-up at once and got its "hiker back" alert at the next minute; no duplicates across runs.

1. Start the stack with the demo data: `docker compose up --build -d`, then `npm run prisma:seed -w @mountain-hut/api`.
2. Make Marco Rossi's hike late: `docker compose exec db psql -U mountainhut -c "UPDATE hikes SET departure_at = date_trunc('minute', now() AT TIME ZONE 'Europe/Rome') - interval '8 hours', return_at = date_trunc('minute', now() AT TIME ZONE 'Europe/Rome') - interval '2 hours 1 minute' WHERE destination = 'Lago di Pilato' AND completed_at IS NULL AND hiker_id = (SELECT h.id FROM hikers h JOIN users u ON u.id = h.user_id WHERE u.email = 'marco.rossi@mountainhut.com')"`.
3. Within a minute the 3 staff accounts get `[EMERGENCY] Missing hiker: … is 2 hours late` in Mailpit (http://localhost:8025).
4. Sign in to the web app as `employee@mountainhut.com` (`Password123!`): within 30 seconds the red toast `Overdue hiker: Marco Rossi is 2 hours late.` appears and stays, and the bell beside the account menu gets a red dot, on every page. The bell lists the alert. On `/staff/hikes` the hike is first in Active with the `Overdue` badge and how late the hiker is (`2h 1m late`, then more). Press `Close` in the bell: the alert and the dot go for the employee only (the warden still has them).
5. In another browser, sign in as `marco.rossi@mountainhut.com` (`Password123!`) and confirm the safe arrival from My hikes: the hike leaves Active for the staff, and within a minute (plus up to 30 seconds) the green toast `Hiker back: Marco Rossi has completed the hike.` appears and the bell lists it, with the `Hiker back: …` email.

## Open points

- Clarification issues to the PO (drafts in `MH-24-clarification-issues.md`, outside the repo): number of alerts and what happens after 6 hours, what stops the alerts, recipients, pop-ups for staff not signed in, acknowledging an alert, hiker back, content. The assumptions above follow the proposed interpretations and the team's choices; they change if the PO answers differently.
- #52 is closed but not yet in the story's Clarifications: comment drafted for the staff.
- MH-27 (update the expected return) is not done: the check reads `return_at` as it is now, so a later return will simply move the next alerts.
- MH-30 (staff close a hike for a hiker) is not done: only the hiker stops the alerts.
