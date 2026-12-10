# MH-24 — Identify overdue hikers

|                |                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Status**     | API complete (checked by hand); integration tests done; unit and E2E tests to be written by the team; web app to do |
| **Depends on** | MH-20 (registered hikes, expected return), MH-22 (`completed_at`), MH-03 (emails and `notifications`)               |

## User story

As an employee,  
I want to be alerted when a hiker has not checked in by the expected time,  
so that I can assess the situation and initiate the appropriate safety procedure.

Notes of the story: if a hiker does not record the end of the hike, 2 hours after the expected return time they are considered missing and the system sends a notification; a new notification is sent after each following hour until 6 hours are reached. The notification is a pop-up on the app web page and an email to the warden.

### Clarifications

From the story in the course repository: none yet ("No approved clarifications yet").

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

| #   | Requirement                                                                                                       | Status | Implemented in                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------- |
| R1  | A check runs every minute (can be turned off with `OVERDUE_HIKES_JOB=off`)                                        | Done   | `OverdueHikesJob`, `ScheduleModule.forRoot()`, `AppConfig.overdueHikesJob`                   |
| R2  | An open hike gets an OVERDUE alert at 2, 3, 4, 5 and 6 real hours after its expected return (hut local time)      | Done   | `planOverdueAlert`, `instantOf`, `CheckOverdueHikes`                                         |
| R3  | A completed or cancelled hike gets no OVERDUE alert                                                               | Done   | `findOverdueCandidates` (`completedAt: null`), check under the hike lock                     |
| R4  | After a stop only the current hour is raised; the missed hours are stored as skipped and never sent (#52)         | Done   | `planOverdueAlert.skippedHours`, `hike_alerts.skipped`                                       |
| R5  | No alert for a hike expected back 24 hours ago or more                                                            | Done   | `planOverdueAlert`, `HIKE_OVERDUE_CATCH_UP_HOURS`                                            |
| R6  | Each alert is emailed to every employee and warden, each attempt recorded in `notifications`                      | Done   | `HikeAlertAdapter`, `NotificationService.sendHikeAlert`, `hikeAlertEmail`                    |
| R7  | A failed email is recorded as `FAILED` and not retried; the alert and its pop-up stay                             | Done   | `NotificationService.deliver`                                                                |
| R8  | A hike completed after an alert gets one RETURNED alert (pop-up and email)                                        | Done   | `CheckOverdueHikes.raiseReturnedAlerts`, `findReturnedCandidates`                            |
| R9  | Staff list their pop-ups: sent alerts not closed by them; the OVERDUE ones of a completed hike are hidden         | Done   | `GET /api/staff/hike-alerts`, `ListHikeAlerts`, `findForStaff`                               |
| R10 | A staff member closes a pop-up for themselves only (`204`, again `204`); unknown or skipped alert `404`           | Done   | `POST /api/staff/hike-alerts/:id/dismiss`, `DismissHikeAlert`                                |
| R11 | Only `EMPLOYEE` and `WARDEN` use the alert endpoints (`401` / `403` otherwise)                                    | Done   | `StaffHikeAlertsController` (`@Roles('EMPLOYEE', 'WARDEN')`)                                 |
| R12 | Two checks running together (two instances) raise each alert once                                                 | Done   | `HikesRepository.lockHike` (`SELECT ... FOR UPDATE`), `UNIQUE(hike_id, kind, hours_overdue)` |
| R13 | Web app: pop-up for the staff on every page, polling the list; close button; late hikes flagged in the staff list | To do  | —                                                                                            |

### Decisions

- **Scheduler.** `@nestjs/schedule`, a cron every minute in the API process (`OverdueHikesJob`). A run still going when the next minute starts is skipped. The job can be turned off with `OVERDUE_HIKES_JOB=off`, so tests that do not cover MH-24 get no alert emails.
- **Real hours.** The expected return is the hut's wall clock (`TIMESTAMP` without time zone, as in MH-20). `instantOf` turns it into a real instant with `BOOKING_TIMEZONE`, then the hours are real hours: across a daylight saving switch an alert still comes 2 real hours after the return. A return that does not exist on the clock (spring forward) counts from one hour later on the wall clock; one that happens twice (fall back) from its second occurrence.
- **One row per hour.** `hike_alerts` stores one OVERDUE row per hike and hour (`UNIQUE(hike_id, kind, hours_overdue)`), sent or `skipped`, and one RETURNED row per hike. The pop-ups are the rows themselves; who closed them is in `hike_alert_dismissals`. The emails stay in `notifications`, linked to the alert.
- **Concurrency.** Each alert is raised in its own transaction that locks the hike row (the same lock as the MH-22 completion), then decides again on what is stored. A completion and a check at the same moment cannot produce a late alert for a completed hike; two checks cannot raise the same hour twice (and the unique key is a second guard).
- **Emails after the commit.** The emails are sent after the transaction, one per staff member, with a single attempt (as MH-06 changes). An SMTP failure never undoes an alert.
- **RETURNED from the check, not from MH-22.** The "hiker back" alert is raised by the minute check, not inside `CompleteHike`: MH-22 stays unchanged, and an alert is not lost if the API stops between the completion and the email. It comes within a minute; the late pop-ups of the hike disappear at once, because the list hides OVERDUE alerts of completed hikes.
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

| Check at                                | Recorded                               | Emails and pop-ups                |
| --------------------------------------- | -------------------------------------- | --------------------------------- |
| 19:59                                   | —                                      | —                                 |
| 20:00                                   | OVERDUE 2                              | "2 hours late"                    |
| 21:00 … 24:00                           | OVERDUE 3 … 6                          | one each hour                     |
| Server down 20:30–23:10, check at 23:10 | OVERDUE 3, 4 skipped, OVERDUE 5        | only "5 hours late"               |
| After 24:00                             | nothing more                           | the hike stays open               |
| Hiker completes, 22:15                  | RETURNED (next check, within a minute) | "hiker back"; late pop-ups hidden |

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

- `Overdue hiker: <name> is <n> hours late` — hiker, mobile, destination, expected return, link to `<WEB_URL>/staff/hikes`.
- `Hiker back: <name> has completed the hike` — the same details and when the hike was completed.

## Web app

Not implemented yet (R13). The contract is ready in the shared package: `StaffHikeAlert`, `HikeAlertKind`, `HIKE_OVERDUE_FIRST_HOUR`, `HIKE_OVERDUE_LAST_HOUR`, `HIKE_OVERDUE_CATCH_UP_HOURS`. The pop-up polls `GET /api/staff/hike-alerts` (every 30–60 seconds) for staff users on every page and closes an alert with `POST .../:id/dismiss`; the staff hikes page can flag a hike late from `returnDate`/`returnTime` + 2 hours while `completedAt` is null.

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

| Path                                                                 | Content                                                                        |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `docs/stories/MH-24-identify-overdue-hikers.md`                      | This document                                                                  |
| `packages/shared/src/hike-alerts.ts`                                 | `StaffHikeAlert`, `HikeAlertKind`, hour constants                              |
| `apps/api/prisma/schema.prisma`                                      | `HikeAlert`, `HikeAlertDismissal`, `HikeAlertKind`, `Notification.hikeAlertId` |
| `apps/api/prisma/migrations/20261208120000_identify_overdue_hikers`  | Tables, enum values, CHECK                                                     |
| `apps/api/src/hikes/domain/hut-instant.ts`                           | `instantOf`: hut wall clock to real instant                                    |
| `apps/api/src/hikes/domain/hike-overdue-policy.ts`                   | `planOverdueAlert`: which hour to raise, which to skip                         |
| `apps/api/src/hikes/application/check-overdue-hikes.ts`              | `CheckOverdueHikes`: raises OVERDUE and RETURNED alerts, then emails them      |
| `apps/api/src/hikes/application/list-hike-alerts.ts`                 | `ListHikeAlerts`                                                               |
| `apps/api/src/hikes/application/dismiss-hike-alert.ts`               | `DismissHikeAlert`                                                             |
| `apps/api/src/hikes/application/hike-alerts.repository.port.ts`      | `HikeAlertsRepository` port                                                    |
| `apps/api/src/hikes/application/hike-alert-notifier.port.ts`         | `HikeAlertNotifier` port                                                       |
| `apps/api/src/hikes/infrastructure/prisma-hike-alerts.repository.ts` | Prisma implementation                                                          |
| `apps/api/src/hikes/infrastructure/overdue-hikes.job.ts`             | `OverdueHikesJob`: the cron every minute                                       |
| `apps/api/src/hikes/presentation/staff-hike-alerts.controller.ts`    | `GET /api/staff/hike-alerts`, `POST /api/staff/hike-alerts/:id/dismiss`        |
| `apps/api/src/hikes/hikes.module.ts`                                 | Wiring; imports `NotificationsModule`                                          |
| `apps/api/src/notifications/infrastructure/hike-alert.adapter.ts`    | `HikeAlertAdapter`: loads the alert and emails the staff                       |
| `apps/api/src/notifications/templates/hike-alert.ts`                 | `hikeAlertEmail`                                                               |
| `apps/api/src/notifications/notification.service.ts`                 | `sendHikeAlert`                                                                |
| `apps/api/src/config/app-config.ts`                                  | `overdueHikesJob` (`OVERDUE_HIKES_JOB`)                                        |
| `apps/api/src/app.module.ts`                                         | `ScheduleModule.forRoot()`                                                     |
| `apps/api/src/seed.ts`                                               | Demo hike of Sara Conti back at 07:00 on the demo day, never completed         |

## Testing

Integration tests against PostgreSQL in `apps/api/test/hike-alerts.int-spec.ts`; unit and E2E tests are written by other team members.

| Spec                                    | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/test/hike-alerts.int-spec.ts` | Real PostgreSQL: first alert 2 hours after the return in hut time, emailed to every employee and warden and recorded with the alert; one alert per hour; nothing for a completed or cancelled hike or after 24 hours; skipped hours after a stop, not shown as pop-ups; one RETURNED alert, late pop-ups hidden; two checks together raise each alert once; pop-ups closed per user, `404` for a skipped or unknown alert; unique hour and hours 2–6 in the database |

Suggested coverage:

| Area                     | What to check                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `planOverdueAlert`       | 1:59 → none, 2:00 → 2, hour boundaries, cap at 6, skipped hours after a stop, 24 h window, nothing after the last hour            |
| `instantOf`              | Winter and summer offset, spring-forward gap, fall-back overlap, another time zone                                                |
| `CheckOverdueHikes`      | Order lock → re-plan → insert; completed meanwhile; RETURNED once; one failing hike does not stop the others; emails after commit |
| `HikeAlertAdapter`       | Every employee and warden, skipped alert sends nothing, never rejects                                                             |
| `hikeAlertEmail`         | Subjects, escaping of user text, no phone                                                                                         |
| Controller               | Roles (`401`, `403`), `204` twice, `404`, `400`                                                                                   |
| Integration (PostgreSQL) | Two concurrent checks → one row per hour; check vs completion; dismissals per user; CHECK constraint                              |
| E2E (API, Mailpit)       | Overdue hike → emails to all staff; pop-up list and dismiss; hiker completes → "hiker back"                                       |

### Try it manually

Checked by hand on 2026-12-08 against a throwaway database and Mailpit, with hikes expected back 1 hour, 2h05, 4h30 and 30 hours ago and one completed after an alert. Results: one 2-hour alert, one 4-hour alert with 2 and 3 skipped, nothing for the others, a RETURNED alert, 3 emails per alert (2 employees, 1 warden); pop-ups dismissed per user; a hike completed through `POST /api/hikes/:id/complete` lost its late pop-up at once and got its "hiker back" alert at the next minute; no duplicates across runs.

1. Start the stack with the demo data: `docker compose up --build -d`, then `npm run prisma:seed -w @mountain-hut/api`.
2. Make Marco Rossi's hike late: `docker compose exec db psql -U mountainhut -c "UPDATE hikes SET departure_at = date_trunc('minute', now() AT TIME ZONE 'Europe/Rome') - interval '8 hours', return_at = date_trunc('minute', now() AT TIME ZONE 'Europe/Rome') - interval '2 hours 1 minute' WHERE destination = 'Lago di Pilato' AND completed_at IS NULL AND hiker_id = (SELECT h.id FROM hikers h JOIN users u ON u.id = h.user_id WHERE u.email = 'marco.rossi@mountainhut.com')"`.
3. Within a minute the 3 staff accounts get `Overdue hiker: … is 2 hours late` in Mailpit (http://localhost:8025).
4. Sign in as `employee@mountainhut.com` (`Password123!`) and call `GET /api/staff/hike-alerts`, then dismiss the alert: it disappears for the employee only.
5. Sign in as `marco.rossi@mountainhut.com` (`Password123!`), find the hike in `GET /api/hikes/mine` and complete it (`POST /api/hikes/:id/complete`): its late pop-up disappears at once, and within a minute the staff get `Hiker back: …`.

## Open points

- Clarification issues to the PO (drafts in `MH-24-clarification-issues.md`, outside the repo): number of alerts and what happens after 6 hours, what stops the alerts, recipients, pop-ups for staff not signed in, acknowledging an alert, hiker back, content. The assumptions above follow the proposed interpretations and the team's choices; they change if the PO answers differently.
- #52 is closed but not yet in the story's Clarifications: comment drafted for the staff.
- MH-27 (update the expected return) is not done: the check reads `return_at` as it is now, so a later return will simply move the next alerts.
- MH-30 (staff close a hike for a hiker) is not done: only the hiker stops the alerts.
- Web app (R13), unit and E2E tests to do.
