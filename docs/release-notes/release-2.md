# Release 2

**Date:** 2026-12-07
**Tag:** `release-2`
**Commit:** the merge of `chore/release-2` on `master`
**Docker image:** `ghcr.io/manuelgaetani/team7_se2_2026_mountainhut:release-2`, for `linux/amd64` and `linux/arm64`

## Summary

Second release of Mountain Hut, at the end of Sprint 3. It adds the meals of the hut and the safety of the hikers.

- **Anyone** can see the meal times and their menus, and keep only the dishes that suit the party (diet and allergens).
- **Hikers** can:
  - pick the dietary needs of their party from the hut's list when they book;
  - register a planned hike, also starting from one of the hut's hikes;
  - check in when the hike starts, and confirm the safe arrival or cancel it.
- **The hut staff** can:
  - write the menu of each slot, reuse the menus already written, and change or delete them until the slot starts;
  - see the active hikes with the time left until the expected return, the hikes started without a check-in first, and check them in.

The image now runs on Apple Silicon Macs too, and the demo data shows every story of the release.

## User stories

| Story | Title                | Status                                                                                                       |
| ----- | -------------------- | ------------------------------------------------------------------------------------------------------------ |
| MH-10 | Define menus         | Done: menus with basic formatting, reuse, changes and deletion only before the slot                          |
| MH-11 | View meal details    | Done: public API and `/meals` page, with diet and allergen filters                                           |
| MH-12 | Monitor occupancy    | Done: seats taken and floor plan of a slot (from release 1), with new end-to-end tests                       |
| MH-20 | Register a hike      | Done: hikes with route and passage points, predefined hikes, no overlaps, departure in the future            |
| MH-21 | View active hikes    | Done: active, planned and past hikes for the staff, check-in by the hiker or the staff, **No check-in** flag |
| MH-22 | Confirm safe arrival | Done: confirm the safe arrival of a started hike, or cancel it before the departure                          |

Release 2 also contains the predefined dietary needs of the bookings, the profile page, toast notifications and the renewal of an expired session. Details are in [docs/stories](../stories/), and the full list of changes is in the [CHANGELOG](../../CHANGELOG.md).

## How to run it

### Without the repository (recommended)

You need only Docker with Docker Compose. Put these two files in one empty folder:

- `docker-compose.release.yml`, attached to the GitHub Release `release-2` (it is also in the repository);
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
git checkout release-2
cp .env.example .env
docker compose up --build -d --wait
npm ci
npm run prisma:generate -w @mountain-hut/api
npm run prisma:seed -w @mountain-hut/api
```

This stack starts with an empty database, so it needs the seed. The seed deletes the slots and bookings already in the database.

### Demo data

The demo data is set around **Monday 7 December 2026**: slots from 6 to 20 December 2026, with menus, bookings, and hikes in every state (planned, under way, without a check-in, past). The active hikes are active on the day of the demo only if it is 7 December 2026.

All the accounts use the password `Password123!`. They are for demos only.

| Role     | Email                                                                                                        | What to try                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| EMPLOYEE | `employee@mountainhut.com`                                                                                   | Menus of the slots, active hikes and check-in, floor plan, reservation for a hiker |
| EMPLOYEE | `employee2@mountainhut.com`                                                                                  | As above                                                                           |
| WARDEN   | `warden@mountainhut.com`                                                                                     | As an employee                                                                     |
| HIKER    | `hiker@mountainhut.com` (Giulia Verdi)                                                                       | Book with dietary needs, change a booking, register and close a hike               |
| HIKER    | `marco.rossi@`, `elena.bianchi@`, `luca.ferrari@`, `sara.conti@`, `chiara.moretti@` (all `@mountainhut.com`) | Other hikers, with bookings and hikes                                              |

Without logging in, try **Meal times & menu** (`/meals`) and the availability check (`/availability`).

The demo accounts have made-up addresses, so they do not receive email. To try the emails, register a hiker with a real mailbox.

## Configuration

No new environment variables. The settings are the ones of [release 1](release-1.md#configuration).

## Upgrade notes

From release 1, the container applies five new migrations at its first start:

- `party_requirement_restrictions`: the dietary needs picked from the hut's list (`party_requirements.restrictions`). The existing requirements keep their description, with an empty list.
- `register_a_hike`: tables `hikes` and `predefined_hikes`.
- `slot_menus`: table `menus`, one menu per slot.
- `hike_check_in`: column `hikes.checked_in_at`.
- `complete_a_hike`: columns `hikes.completed_at` and `hikes.cancelled`.

The data of release 1 is kept. A database that already has users does not get the new demo data: start again with `docker compose -f docker-compose.release.yml down -v` to see it, which deletes all data.

To run release 2, pull the new image: with the default `RELEASE_TAG`, `docker-compose.release.yml` of release 2 already points to `release-2`.

## Known issues

- **Demo data fixed in time.** The demo slots end on 20 December 2026, and the hikes are active only on 7 December 2026. After that day the active hikes are past, and after 20 December the demo has no future slots: the staff can create them, or repeat a week (MH-09).
- **Failed emails (MH-03).** After 1 send and 3 retries (1, 5 and 25 seconds) a booking stays `PENDING`. Retries that are waiting are lost if the API restarts.
- **Demo accounts and email.** The demo accounts cannot receive emails, as explained above.
- **Flaky end-to-end test.** The web test of MH-06 "R3 & R8: Hiker changes date and time slot to another day" fails about 3 runs in 5, also alone. It does not affect the application.
- **Release 1 image.** `release-1` exists only for `linux/amd64`; on an Apple Silicon Mac it runs only with `DOCKER_DEFAULT_PLATFORM=linux/amd64`, under emulation.

## Tests

<!-- Fill in with the results of the release checks before merging. -->

- `npm ci`, format, lint, typecheck, hygiene, dead code check (knip), dependency rules (dependency-cruiser) and build:
- Unit tests:
- Integration tests with PostgreSQL:
- Playwright against the Docker stack:
- `docker-compose.release.yml` from an empty folder, without the repository, on `linux/amd64` and on `linux/arm64`: first start with demo data, login with every demo account, a booking with its email, a hike registered and closed, restart with the data kept:
