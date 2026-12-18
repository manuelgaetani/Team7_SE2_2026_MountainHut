# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Detailed notes for each release are in [docs/release-notes](docs/release-notes/).

## [Unreleased]

## [release-3] - 2026-12-18

Details in [docs/release-notes/release-3.md](docs/release-notes/release-3.md).

### Added

- Overdue hikers (MH-24): a check runs every minute (`OVERDUE_HIKES_JOB=off` turns it off) and raises an alert for every hike still open 2 hours after its expected return, then one every hour until 6 hours. Each alert is a pop-up and an email to every employee and warden. When a hiker already alerted completes the hike, the staff get a "Hiker back" pop-up and email, and the late pop-ups of that hike disappear. After a stop of the server only the current hour is sent (course issue #52), and hikes expected back 24 hours ago or more get no alert. `GET /api/staff/hike-alerts` lists the pop-ups of the staff member, `POST /api/staff/hike-alerts/:id/dismiss` closes one for that member only. New tables `hike_alerts` and `hike_alert_dismissals`, enum `hike_alert_kind` and column `notifications.hike_alert_id` (migration `identify_overdue_hikers`).
- Web app (MH-24): the staff read the alerts every 10 seconds, in a bell with a toast for each new one. On `/staff/hikes` an open hike past its expected return is flagged **Late**, and **Missing** from 2 hours later, with how long it is late.
- Web app: the home page of the staff shows the day at a glance: hikers out, hikes leaving today, missing hikers, the next slot with its booked seats and a reminder of the menus still to write.
- Booking updates for the hiker (MH-14): a bell beside the account menu lists what changed in the hiker's bookings, with a toast for the changes made by the hut. `GET /api/bookings/updates` and `POST /api/bookings/updates/:id/dismiss`; new table `booking_updates` (migration `booking_updates`).
- Change a reservation (MH-13): `GET /api/staff/bookings/:id` (employees and warden) reads a reservation and `PATCH /api/staff/bookings/:id` changes its party size, its party requirements (the MH-05 list, replaced as a whole) or both, until the slot starts. The staff never choose the tables (clarification): when people are added or removed, the party is seated again with the MH-01 algorithm, its own seats counted as free. `409` for a cancelled or rejected booking or when the seats are not enough (nothing changes), `422` once the slot has started. The hiker receives the change by email, with the new tables.
- Web app (MH-13): from the floor plan of a slot the staff change the number of people and the dietary requirements of a reservation.
- Emergency details of an overdue hike (MH-25): `GET /api/staff/hikes/:id/emergency` (warden only) returns the route (destination, route, passage points, departure, expected return, check-in), the party (`partySize` and every member with first name, last name and phone) and the hiker who registered it with phone, email, emergency contact and the notes of the profile, plus `expectedReturnAt` as a real instant. Only while the hike is overdue (still open 2 hours after its expected return, as in MH-24): `409` once the hiker completed it or for a cancelled hike, `422` before the 2 hours, `404` for an unknown hike, `403` for employees and hikers.
- Party members of a hike (MH-23), in the web app: "Who is coming" section when registering a hike, **Modify party** on a planned hike in My hikes, and the party on the hike cards of the hiker and the staff.
- Party members of a hike (MH-23): `POST /api/hikes` takes an optional `partySize` (1 to 20, the hiker included) and optional `partyMembers` (at most 19, fewer than the party size when it is given), each with first name and last name (required) and phone (optional). `PUT /api/hikes/:id/party` (the hiker who registered it) replaces the party until the planned departure: `422` from the departure, `409` for a completed or cancelled hike, `404` for an unknown or another hiker's hike. Every hike returned by the hike endpoints carries `partySize` (`null` when not given) and `partyMembers` (empty when none), in the order given. New column `hikes.party_size` and table `hike_party_members` (migrations `hike_party_members` and `party_member_names`; members stored before with one name only, or only a phone, are deleted).

### Changed

- The demo data is built around the day of the first start, or the day in `DEMO_ANCHOR_DATE` (`YYYY-MM-DD`), instead of the fixed 7 December 2026: slots from the day before to 13 days ahead, and for MH-24 hikes late, missing and back at the time of the start. The past demo hikes are completed, so they raise no alert.
- `docker-compose.release.yml` runs `release-3` by default and passes `DEMO_ANCHOR_DATE` from the `.env` to the container.
- Party members (MH-23): adding a member beyond the party size raises the party size; the party size and the number of guests can also be typed.
- Web app: the booking, hike and staff pages share the same header (`HutHero`) and layout.

### Fixed

- Web app: the emergency contact of a hiker is split into name and phone also when written in other common forms.

## [release-2] - 2026-12-07

Details in [docs/release-notes/release-2.md](docs/release-notes/release-2.md).

### Added

- Menus of the slots (MH-10): `PUT /api/slots/:id/menu` (staff only) creates or replaces the menu of a slot, a free text of 1 to 5000 characters with basic formatting as a small Markdown subset (`**bold**`, `*italic*`, `- item`, `  - sub item`), stored as written. `GET /api/slots/:id/menu` (any logged-in role) returns it, `404` if the slot has no menu. `GET /api/menus` (staff only) lists the menus already written, each text once with its latest slot, to reuse and change one. New table `menus` (migration `slot_menus`): one menu per slot, deleted with its slot.
- Menu changes only before the slot (MH-10, new clarifications): `PUT /api/slots/:id/menu` answers `422` once the slot has started (its date and start time in the hut time zone), so the menus of past slots stay fixed. New `DELETE /api/slots/:id/menu` (staff only) deletes the menu of a slot that has not started (`204`; `422` once started; `404` if the slot has no menu). Each slot keeps its own copy of a reused menu, so changing or deleting it affects only that slot. The messages are in `MENU_ERRORS` of the shared package.
- Web app (MH-10): the menu editor on Time slots and the menu card on Book a table use the menu endpoints instead of the browser storage. The courses and dishes are written into the menu text in a fixed Markdown layout (`## course`, `### dish · € price`, English name, `Marks:`, description) and read back; any other text is shown as formatted free text. The editor checks the 5000-character limit before saving.
- Confirm safe arrival (MH-22): `POST /api/hikes/:id/complete` (hikers only, own hikes) marks a hike as safely completed, also after its expected return; before the planned departure (hut local time) it cancels the hike. `404` for an unknown or another hiker's hike, `409` for a hike already completed or cancelled. The hikes of `POST /api/hikes`, `GET /api/hikes/mine` and `GET /api/staff/hikes` carry `completedAt` (ISO timestamp or `null`) and `cancelled`. A completed or cancelled hike no longer blocks registering another hike in its period. New columns `hikes.completed_at` and `hikes.cancelled` (migration `complete_a_hike`).
- Web app, menus only before the slot (MH-10): on Time slots a slot that has started shows **See menu** (the preview) instead of **Define menu** or **Edit menu**, or no menu button without a menu. **Delete menu** in the editor deletes the menu of a future slot, after asking. Removing a course or a dish, discarding changes and deleting the menu ask in a popup above the editor (`ConfirmDialog`), which cannot be used until the question is answered. The editor shows the API's `422` message when the slot starts while it is open. The web API client sends `DELETE` requests (`apiDelete`).
- Meal times and menus (MH-11): public endpoint `GET /api/meals?date=&exclude=&diet=`, no login required. It lists the meals of a day (or, without `date`, every meal not over yet) with their menus; `exclude` leaves out the dishes with some allergens (`GLUTEN`, `DAIRY`, `EGG`, `NUTS`, `SOY`, comma-separated) and `diet` keeps only `VEGETARIAN` or `VEGAN` dishes, from the marks the staff give each dish. A free-text menu is always given whole.
- Web app (MH-11): public page `/meals` (**Meal times & menu**) with the meals of a day, the menu of the chosen meal and the diet and allergen filters.
- Register a hike (MH-20): `POST /api/hikes` (hikers only) registers a hike with destination, route, up to 10 passage points, planned departure and expected return (hut local time). The departure must be in the future (`422`) and the hike cannot overlap another hike of the same hiker (`409`). `GET /api/hikes/predefined` lists the hut's predefined hikes to start from, `GET /api/hikes/mine` the hiker's own hikes, `GET /api/staff/hikes` (employees and warden) every hike with the hiker's contacts. New tables `hikes` and `predefined_hikes` (migration `register_a_hike`).
- Web app (MH-20): the hiker registers a hike at `/hikes/new`, optionally starting from a predefined hike, and confirms it from a recap; `/hikes` lists the hiker's hikes.
- Active hikes (MH-21): `POST /api/hikes/:id/check-in` (the hiker for an own hike, employees and warden for any hike) confirms that a hike has started, from its planned departure until its expected return (`409` otherwise, and for a closed hike). The hikes carry `checkedInAt`. New column `hikes.checked_in_at` (migration `hike_check_in`).
- Web app (MH-21): `/staff/hikes` with the tabs **Active**, **Planned** and **Past**. Active hikes show the time left until the expected return; a started hike without a check-in is flagged **No check-in**, listed first, and has a **Check in** button, also on the hiker's `/hikes`.
- Web app (MH-22): on `/hikes` the hiker closes a hike with **Confirm safe arrival** once it has started (also when late) or **Cancel hike** before its departure. Closed hikes move to Past, also on `/staff/hikes`, with no actions.
- Occupancy of a slot (MH-12): end-to-end tests, through the API and the web app, of the seats taken and the floor plan of a slot.
- Predefined dietary needs: a party requirement has a list of `restrictions` picked from the hut's list (`GLUTEN_FREE`, `LACTOSE_FREE`, `EGG_FREE`, `NUT_FREE`, `SOY_FREE`, `VEGAN`, `VEGETARIAN`), and its description keeps only what is not in the list. New column `party_requirements.restrictions` (migration `party_requirement_restrictions`).
- Web app: profile page (`/profile`), role-based navigation links and toast notifications; a change of a booking can be undone from its toast.

### Changed

- The demo data is richer and fixed in time: besides the four accounts of release 1 it has five more hikers, bookings, menus and hikes in every state, around Monday 7 December 2026 (slots from 6 to 20 December 2026). The demo hiker `hiker@mountainhut.com` is now named Giulia Verdi.
- Web app: the booking, staff and authentication pages share pickers, steppers, dialogs and toasts, and ask before leaving unsaved changes.

### Fixed

- Web app: an expired session is renewed once, through one shared request, and the request is sent again, instead of signing the user out.
- Web app: signing out no longer leaves the previous user on screen.
- Docker image for Apple Silicon: the CD publishes the image for `linux/amd64` and `linux/arm64` under the same tag, so `docker compose -f docker-compose.release.yml up` works on arm64 computers too. The images up to `release-1` exist only for `linux/amd64`.

## [release-1] - 2026-11-23

Details in [docs/release-notes/release-1.md](docs/release-notes/release-1.md).

### Added

- Release deployment without the repository: `docker-compose.release.yml` runs the published image `ghcr.io/manuelgaetani/team7_se2_2026_mountainhut:release-1` with PostgreSQL and Mailpit. It needs only this file and a `.env` with `JWT_SECRET` (and the `SMTP_*` settings for real emails).
- Demo data on the first start: the container runs `node dist/seed.js --on-start` after the migrations. With `SEED_DEMO_DATA=true` (set by `docker-compose.release.yml`) and a database without users, it creates the demo accounts and 14 days of slots; a database that already has users is left as it is. The development `docker-compose.yml` does not set it, so the development and CI stacks start empty.
- Demo accounts for every role: `employee@mountainhut.com`, `employee2@mountainhut.com` (employees), `warden@mountainhut.com` (warden) and `hiker@mountainhut.com` (hiker), all with the password `Password123!`.
- Party requirements (MH-05): a booking has a list of requirements, each with an `allergies` flag and a description (e.g. `1 vegan, peanut allergy`), for subsets of the party. `POST /api/bookings` accepts `requirements` (optional, at most 20 entries, each description trimmed, 1 to 500 characters); the answer and `GET /api/bookings/me` return them in the order entered.
- The confirmation email lists the requirements, one line per entry, and marks the ones with allergies with `Allergies (special care needed)` (MH-05).
- Database (MH-05): new table `party_requirements`, deleted with its booking (migration `party_requirements`). Each old free-text requirement becomes one entry flagged as an allergy, and the column `bookings.requirements` is dropped.
- Web app (MH-05): on the booking page the hiker can add, edit and remove requirement rows, each with an "Allergies" checkbox; the confirmation dialog lists them and marks the ones with allergies.
- Documentation of MH-05 in [docs/stories](docs/stories/MH-05-provide-party-requirements.md).
- Availability check (MH-04): public endpoint `GET /api/availability?date=&time=&partySize=`, no login required. `time` can be any time inside a slot: the slot that includes it is checked (start included, end excluded), and the answer gives its start and end in `slot`. The answer tells whether the party fits and, when it does, how it would be seated (e.g. `2 + 2 + 2 seats`), with the same seat allocation as a booking. No alternative slots are suggested.
- When the party does not fit or cannot be booked, the availability check gives a reason: `NO_SLOT` (no slot starts at that time, or it has already started), `INSUFFICIENT_SEATS`, or `TOO_LATE` (less than 2 hours before the start: not bookable online, but the free seats and the seat split are still shown, since the staff can still take the reservation).
- Reservation entered by the staff (MH-07): `POST /api/staff/bookings` (employees and warden) books for a hiker already in the system, for a new temporary hiker (name and optional phone, who cannot log in) or for a new hiker with an account, whose password is generated and returned only once. The reservation is `CONFIRMED` at once and can be entered until the slot starts: the 2 hours of the online bookings do not apply. A hiker with an email receives the confirmation.
- Hiker search for the staff (MH-07): `GET /api/hikers?search=` finds hikers by name, phone or email (at least 2 characters, at most 20 results).
- Change password (MH-07): `POST /api/auth/change-password`. An account created by the staff must change its password at the first login: the session user has the new field `mustChangePassword`.
- Password recovery by email (MH-07): `POST /api/auth/password-reset/request` sends a link valid for 24 hours and only once, `POST /api/auth/password-reset/confirm` sets the new password and closes every session.
- New environment variable: `WEB_URL` (default `http://localhost:3000`), the address of the web app in the links of the emails.
- Database (MH-07): hikers without an account may have no phone, new column `users.must_change_password`, new table `password_reset_tokens` and notification type `PASSWORD_RESET` (migrations `reserve_for_hiker` and `password_reset_notification`).
- Web app (MH-07): the staff page _New booking_ (`/staff/bookings/new`) with hiker search, quick entry and full profile, and the generated password shown once; the forced change of the password after the first login (`/change-password`); the pages to ask for a reset link (`/forgot-password`) and to set a new password (`/reset-password?token=`).
- Documentation of MH-07 in [docs/stories](docs/stories/MH-07-reserve-for-a-hiker.md).
- Change a booking (MH-06): `PATCH /api/bookings/:id` lets a hiker change the slot, the party size or the party requirements (the MH-05 list, replaced as a whole) of their own booking, up to 48 hours before the booked slot. The new slot must also start at least 48 hours later (course issue #43). Every change is treated as a new booking (course issues #38 and #48): the seats of the booking are released and the party is seated again with the MH-01 rules, even when it still fits at its tables or only the requirements change; if the seats are not enough, the change is refused and the booking stays as it was. The hiker receives an email with the new details.
- Database: new notification type `BOOKING_CHANGE` (migration `add_booking_change_notification`).
- Availability page at `/availability` (MH-04), open without an account and linked from the home page: date, time and party size, then "Available" with the slot, the table layout and the tables, or "Not available" with the reason.
- From an available result, "Book a table" opens the booking page with the date, the slot and the party size already chosen; a visitor goes through registration or sign in first (`?next=`, only paths of the app) and then lands on that booking page.
- Repeat a weekly schedule (MH-09): `POST /api/slots/repeat-weekly` (staff only) copies the slots and tables of the 7 days starting at `sourceStartDate` into each of the next `repeatWeeks` weeks (1 to 12). A target week that already has slots is replaced completely, unless one of its slots has pending or confirmed bookings: then the answer is `409` and nothing changes (course issue #45). An empty source week answers `422`.
- Web app (MH-09): a **Repeat weekly schedule** button on `/staff/slots` opens a dialog with the source week of the chosen day, the number of weeks (1 to 12) and the target period. Before confirming, it says how many slots already in the target weeks will be replaced; the page then shows how many slots were created and replaced.
- Documentation of MH-09 in [docs/stories](docs/stories/MH-09-repeat-a-weekly-schedule.md).
- Integration and end-to-end tests for repeating a weekly schedule (MH-09).
- Cancel a booking (MH-08): `POST /api/bookings/:id/cancel` (hiker only, no body) cancels a `PENDING` or `CONFIRMED` booking of the hiker, at any time, and answers the booking with status `CANCELLED`. Its seats are free for other guests at once, and the hiker can book the same slot again. Another hiker's booking answers `404`; a booking already cancelled or rejected answers `409`.
- New booking status `CANCELLED` (MH-08): migrations `booking_cancelled_status` and `one_booking_per_slot_ignores_cancelled`. A cancelled booking keeps its table assignments as history, but no longer holds seats.
- Documentation of MH-08 in [docs/stories](docs/stories/MH-08-cancel-a-booking.md).
- Integration and end-to-end tests for cancelling a booking (MH-08).
- "My bookings" page (MH-08): the Cancel button asks to confirm with a recap of the booking, then says that it has been cancelled; the booking moves to the "Cancelled" tab and its seats are free again.
- Project skeleton: NestJS API, React web app, shared package, Playwright end-to-end tests, Docker setup.
- Database schema for authentication.
- Authentication (MH-58): endpoints `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout` and `GET /api/auth/me`.
- Session based on a JWT access token and a refresh token, both stored in `httpOnly` cookies. The refresh token is rotated on every use, and if an already-used token is presented again, all of the user's sessions are revoked.
- New environment variables: `JWT_SECRET` (required), `JWT_EXPIRES_IN` (default `15m`) and `REFRESH_TOKEN_TTL_DAYS` (default `1`).
- API documentation with Swagger at `/api/docs`.
- Database schema for bookings (MH-01): slots, tables per slot, bookings and table assignments.
- Booking confirmation (MH-03): `POST /api/bookings` accepts optional party `requirements` (up to 500 characters, e.g. allergies) and the hiker receives a confirmation email after the booking is stored.
- Booking confirmed by its email (MH-03): a new booking is `PENDING` and becomes `CONFIRMED` once its confirmation email is sent. A failed email is retried up to 3 times, after 1, 5 and 25 seconds; if all attempts fail, the booking stays `PENDING`.
- Email service (MH-03): booking confirmation email, and a record of every email sent or failed, linked to its booking. By default emails go to Mailpit (http://localhost:8025); a real SMTP server is configured with the new environment variables `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`.
- Table booking (MH-01): endpoint `POST /api/bookings` for logged-in hikers, with a 2-hour booking limit and automatic table assignment, and one booking for each hiker and slot.
- Slot list (MH-01): endpoint `GET /api/slots` with the free seats and the availability of each future slot.
- Booking page at `/book`, sign-in and registration pages in the web app.
- New environment variable: `BOOKING_TIMEZONE` (default `Europe/Rome`).
- Documentation of MH-01 in [docs/stories](docs/stories/MH-01-book-a-table.md).
- Integration tests with PostgreSQL for bookings (`npm run test:int`) and PostgreSQL service container in CI.
- Home page and look of the sign-in and register pages (MH-00): hut presentation with essential information, shared form fields, sign-in/register tabs and a navigation bar that shows the signed-in user with a sign-out button.
- Time slots page for the staff at `/staff/slots` (MH-02), linked in the navigation bar for employees and wardens: the slots of a day with their tables and seats, a form to create a slot with its tables entered or copied from another slot, and the tables of a slot that has none.
- Slot capacity (MH-02): staff create time slots and define their tables and seats, or copy them from another slot (`POST /api/slots`, `PUT /api/slots/:id/tables`, `GET /api/slots/schedule`, `GET /api/slots/:id`).
- Role checks: `@Roles(...)` with `RolesGuard` limits an endpoint to some roles (hikers get 403).
- Documentation of MH-02 in [docs/stories](docs/stories/MH-02-define-slot-capacity.md).
- Documentation of MH-03 in [docs/stories](docs/stories/MH-03-receive-confirmation.md).
- Landing pages for Page Not Found (404, `NotFoundPage`) and Access Restricted (401/403, `UnauthorizedPage`) with custom responsive layouts matching the hut branding.
- Dedicated client routes `/unauthorized` and `/forbidden` in `apps/web/src/router.tsx` providing contextual guidance and actions depending on whether the visitor is unauthenticated, a hiker, or a staff member.
- Catch-all route `*` for missing or invalid URLs with quick return links to home and table booking.
- Unit tests with 100% test coverage for `NotFoundPage` and `UnauthorizedPage`.
- A `release-<n>` tag publishes the Docker image of the release on GitHub Container Registry, with the same tag.

### Changed

- Time slots of the same day can no longer overlap (MH-02, course issue #31): `POST /api/slots` answers `409` to a slot that overlaps another one, while contiguous slots (12:00–13:00 and 13:00–14:00) are accepted. Slots that already overlap in an existing database are kept.
- The seed creates six slots a day that do not overlap, for 14 days from today: 12:00–13:00, 13:00–14:00, 14:00–15:00, 18:00–19:00, 19:00–20:00 and 20:00–21:00, each with 6 tables and 24 seats. It deletes the slots and bookings already in the database, so run it by hand (`npm run prisma:seed -w @mountain-hut/api`) only on a development database.
- The seed moved from `apps/api/prisma/seed.ts` to `apps/api/src/seed.ts`, so that it is built into the Docker image; `npm run prisma:seed -w @mountain-hut/api` still runs it.
- The application no longer starts without `JWT_SECRET`.
- Accounts (`User`) are separated from the hiker profile (`Hiker`): registration now requires a full name and a phone number, with optional notes and emergency contact.
- Bookings (`Booking`) refer to the hiker (`hikerId`) instead of the account.
- All API messages are in English.
- `docker compose` passes `BOOKING_TIMEZONE` to the application.
- The `one_booking_per_slot` migration fails if a local database contains duplicate bookings for a hiker and slot: reset it with `docker compose down -v`.
- The `split_user_hiker` migration drops columns of `users` and `bookings`: with local data, start again with `docker compose down -v`.
- The register form explains the rules of the schema in each error message: a password with a letter and a digit, a phone number with 7 to 15 digits, and a full name with a letter.

### Fixed

- `POST /api/auth/refresh` and `POST /api/auth/logout` no longer answer 500 to a refresh cookie that is not a token.
- Registration answers 400 to text the database cannot store, instead of 500.
- Login rejects passwords over 72 bytes, which bcrypt would otherwise compare only in part.
- The API refuses to start with an invalid `REFRESH_TOKEN_TTL_DAYS`, instead of failing on every login.
- Registration now rejects passwords without a letter and a digit, phone numbers that are not 7-15 digits, and full names without a letter. Existing accounts can still log in.
- Swagger shows the request body of `POST /api/auth/register` and `POST /api/auth/login`, and marks `GET /api/auth/me` as protected by the session cookie.
- The Docker image applies the pending database migrations on startup, so the system also works on a new, empty database.
- Overlapping slots that use the same table number now share its seats, so the same seats cannot be booked twice.

### Removed

- The temporary user concept (`isTemporary`) is removed: a hiker without an account is a `Hiker` without a `User`.
