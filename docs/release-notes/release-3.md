# Release 3

**Date:** 2026-12-18
**Tag:** `release-3`
**Commit:** the merge of `chore/release-3` on `master`
**Docker image:** `ghcr.io/manuelgaetani/team7_se2_2026_mountainhut:release-3`, for `linux/amd64` and `linux/arm64`

## Summary

Third release of Mountain Hut, at the end of Sprint 4. It completes the safety of the hikers and lets the hut change the reservations.

- **Hikers** can:
  - list the members of their party when they register a hike, and change the party until the departure;
  - see in a bell what changed in their bookings, with a toast when the hut changed one.
- **The hut staff** can:
  - change the number of people and the dietary needs of a reservation from the floor plan; the party is seated again automatically;
  - receive an alert, as a pop-up and an email, for every hiker still out 2 hours after the expected return, then every hour up to 6 hours, and another one when the hiker is back;
  - see the late and missing hikes flagged in the list of hikes;
  - see the day at a glance on their home page: hikers out, hikes leaving today, missing hikers, the next slot and the menus still to write.
- **The warden** can open the emergency details of an overdue hike: route, party, and the contacts of the hiker who registered it.

The demo data is now built around the day of the first start, so the demo never runs out of slots and always shows late and overdue hikes.

## User stories

| Story | Title                    | Status                                                                                                                                                  |
| ----- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MH-13 | Change a reservation     | Done: party size and dietary needs, until the slot starts; tables chosen again by the seating algorithm; email to the hiker                             |
| MH-14 | Receive updates          | Done: bell and toasts with what changed, before and after. The change email does not list what changed (team decision)                                  |
| MH-23 | Register party members   | Done: party size and members (first name, last name, optional phone), changeable until the departure                                                    |
| MH-24 | Identify overdue hikers  | Done: check every minute, alerts at 2 to 6 hours as pop-ups and emails to every employee and warden, "Hiker back" alert, **Late** and **Missing** flags |
| MH-25 | Access emergency details | Done: warden only, while the hike is overdue                                                                                                            |

Details are in [docs/stories](../stories/), and the full list of changes is in the [CHANGELOG](../../CHANGELOG.md).

## How to run it

### Without the repository (recommended)

You need only Docker with Docker Compose. Put these two files in one empty folder:

- `docker-compose.release.yml`, attached to the GitHub Release `release-3` (it is also in the repository);
- `.env`, from the team's secrets file (`Team7-secrets.zip`). The minimum is `JWT_SECRET=<a long random string>`.

Then run:

```bash
docker compose -f docker-compose.release.yml up -d --wait
```

- Web app and API: <http://localhost:3000>
- API documentation: <http://localhost:3000/api/docs>
- Emails caught by Mailpit, when no SMTP server is configured: <http://localhost:8025>

Docker pulls the image of the computer: `linux/amd64` or `linux/arm64` (Apple Silicon).

The first start applies the database migrations and creates the demo data described below. Later starts keep the data. To delete all data and start again:

```bash
docker compose -f docker-compose.release.yml down -v
```

### From the repository

```bash
git checkout release-3
cp .env.example .env
docker compose up --build -d --wait
npm ci
npm run prisma:generate -w @mountain-hut/api
npm run prisma:seed -w @mountain-hut/api
```

This stack starts with an empty database, so it needs the seed. The seed deletes the slots and bookings already in the database.

### Demo data

The demo data is built around the **day of the first start** (or the day in `DEMO_ANCHOR_DATE`): slots from the day before to 13 days ahead, with menus, bookings, and hikes in every state (planned, under way, without a check-in, late, overdue, back, past).

The late and overdue hikes are placed relative to the **moment of the first start**, so start the system shortly before a demo. Within a minute of the start the staff receive the alerts of the overdue hikes:

| Hiker                              | Hike at the first start                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| Marco Rossi (`marco.rossi@`)       | About 1 hour late: **Late** flag, no alert yet                                          |
| Sara Conti (`sara.conti@`)         | 2 hours late: "2 hours late" alert. Confirm the safe arrival as her to see "Hiker back" |
| Elena Bianchi (`elena.bianchi@`)   | Almost 3 hours late: "2 hours late", then "3 hours late" about 2 minutes later          |
| Luca Ferrari (`luca.ferrari@`)     | 7 hours late: "6 hours late", the last alert                                            |
| Chiara Moretti (`chiara.moretti@`) | Back 5 minutes ago after an alert: "Hiker back"                                         |

All the accounts use the password `Password123!` and end with `@mountainhut.com`. They are for demos only.

| Role     | Email                                                   | What to try                                                                                                           |
| -------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| WARDEN   | `warden@mountainhut.com`                                | Alert bell, **Late** and **Missing** hikes, emergency details of an overdue hike (MH-24, MH-25)                       |
| EMPLOYEE | `employee@mountainhut.com`, `employee2@mountainhut.com` | Alert bell, change a reservation from the floor plan of a slot (MH-13), home page of the day                          |
| HIKER    | `hiker@mountainhut.com` (Giulia Verdi)                  | Register a hike with its party and change it (MH-23), bell of the booking updates after a change by the staff (MH-14) |
| HIKER    | the five hikers of the table above                      | Their hikes and bookings; `sara.conti@` confirms the safe arrival                                                     |

Without logging in, try **Meal times & menu** (`/meals`) and the availability check (`/availability`).

The demo accounts have made-up addresses, so they do not receive email: the alert emails to the staff can be seen only in Mailpit, when no SMTP server is configured. To try the emails of a hiker, register one with a real mailbox.

## Configuration

Two new optional environment variables:

| Variable            | Default | Meaning                                                                                         |
| ------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| `OVERDUE_HIKES_JOB` | `on`    | `off` turns off the check of overdue hikes (MH-24), e.g. in tests that do not cover it          |
| `DEMO_ANCHOR_DATE`  | today   | `YYYY-MM-DD`: the day the demo data is built around, on the first start or when seeding by hand |

`docker-compose.release.yml` passes `DEMO_ANCHOR_DATE` from the `.env` to the container. The other settings are the ones of [release 1](release-1.md#configuration).

## Upgrade notes

From release 2, the container applies four new migrations at its first start:

- `identify_overdue_hikers`: tables `hike_alerts` and `hike_alert_dismissals`, enum `hike_alert_kind` and column `notifications.hike_alert_id`.
- `hike_party_members`: column `hikes.party_size` and table `hike_party_members`.
- `party_member_names`: first name and last name of the party members become required. **Members stored before with one name only, or only a phone, are deleted.**
- `booking_updates`: table `booking_updates`.

The data of release 2 is kept. A database that already has users does not get the new demo data: start again with `docker compose -f docker-compose.release.yml down -v` to see it, which deletes all data.

With an existing database, the first check after the upgrade raises the alerts of the hikes already overdue, within 24 hours of their expected return.

To run release 3, pull the new image: with the default `RELEASE_TAG`, `docker-compose.release.yml` of release 3 points to `release-3`.

## Known issues

- **Only the hiker stops the alerts (MH-24).** The staff cannot close a hike for a hiker (MH-30) and the expected return cannot be changed (MH-27): the alerts stop when the hiker confirms the safe arrival, or after the 6-hour alert.
- **Alerts after a stop of the server (MH-24).** When the server was down, the next check sends only the alert of the current hour (course issue #52); the hours missed are not sent. Hikes expected back 24 hours ago or more get no alert.
- **Assumptions on MH-24.** Some details (recipients, number of alerts, what stops them) follow the team's interpretation, pending the answers of the product owner.
- **Time slot of a reservation (MH-13).** The staff cannot move a reservation to another slot yet (course issue #60). The bell of MH-14 already shows a slot change when there is one.
- **Change email (MH-14).** The email sent after a change shows the new details of the booking, not what changed: what changed is shown in the bell.
- **Emergency contact visible to employees.** MH-25 is warden only, but the list of hikes of MH-20 already shows the emergency contact and the party to employees and wardens.
- **Failed emails (MH-03).** After 1 send and 3 retries (1, 5 and 25 seconds) a booking stays `PENDING`. Retries that are waiting are lost if the API restarts.
- **Demo accounts and email.** The demo accounts cannot receive emails, as explained above.
- **Release 1 image.** `release-1` exists only for `linux/amd64`; on an Apple Silicon Mac it runs only with `DOCKER_DEFAULT_PLATFORM=linux/amd64`, under emulation.
- **Flaky end-to-end test.** The web test of MH-06 "R3 & R8: Hiker changes date and time slot to another day" can time out when the whole suite runs in parallel; alone it passes (5 runs out of 5). It does not affect the application.

## Tests

Run on 2026-12-18 on `chore/release-3`, on top of `master` `62a35df`.

- Format, lint, typecheck, hygiene, dead code check (knip) and build: pass. Dependency rules (dependency-cruiser) are checked by the CI.
- Unit tests: 4,228 pass (shared 734, API 1,916 plus 6 API end-to-end with Vitest, web 1,572).
- Integration tests with PostgreSQL: 411 pass in 21 files.
- Playwright against the Docker stack, emails to Mailpit: 569 pass, 11 skipped (planned scenarios of MH-05 and MH-06), 1 flaky (see Known issues).
- `docker-compose.release.yml` from an empty folder, without the repository: pass on `linux/arm64` with an image built from this branch and the emails to Mailpit. First start with 23 migrations, demo data around today (90 slots, from the day before to 13 days ahead), every demo account signs in; within a minute the MH-24 alerts and their emails, "3 hours late" for Elena Bianchi 2 minutes later, "Hiker back" after the safe arrival of Sara Conti; emergency details for the warden and `403` for an employee; a hike registered with its party and the party changed; a booking with its confirmation email, changed by an employee, seen in the hiker's bell and emailed; `DEMO_ANCHOR_DATE` moves the demo data; restart with the data kept.
