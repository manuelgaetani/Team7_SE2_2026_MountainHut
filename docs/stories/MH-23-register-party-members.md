# MH-23 — Register party members

|                |                                                                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**     | API and data model updated to the new clarifications (two names, party changed until the departure); web app and tests to update by the team |
| **Depends on** | MH-20 (register a hike), MH-21 (staff list of the hikes)                                                                                     |

## User story

**Business value:** 925

As a hiker,
I want to provide the number and details of the people in my party,
so that the hut knows who is taking part in the hike.

### Clarifications

From the story in the course repository:

- As per MH-20 it is possible to provide no info about the party size.
- Since it is possible that the registering hiker does not know all information about all of the party members, it should be possible to provide partial details, i.e. not all members.
- The information for the known party members includes name, surname and an optional phone number.
- The information can be provided and possibly updated until the time of hike start.

Course issues behind them: [#58](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/58) (partial details), [#70](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/70) (first name and last name required, phone optional), [#71](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/71) (the party changes until the hike starts; MH-27 changes only the route and the times). [#73](https://github.com/SE2-Polito/AY26-27-Mountain-Hut/issues/73), closed on 2026-12-11: the emergency information of MH-25 is everything known about the members plus the emergency contact of the registering hiker, so no new member field. That answer is not yet in the Clarifications of MH-25 in the course repository.

### Open points

- **Web app.** It still uses one `name` per member: `HikeCard.tsx` does not compile (`npm run typecheck` and the `tsc -b` of `npm run build` fail, so the Docker image does not build), and there is no page to change the party. The E2E web tests already expect two fields per member row, **Member _n_ first name** and **Member _n_ last name** (plus **Member _n_ phone**), and the card shows "First Last". Changing the party from the browser is not covered by E2E tests yet.

## Requirements

| #   | Requirement                                                                          | Status | Implemented in                                                          |
| --- | ------------------------------------------------------------------------------------ | ------ | ----------------------------------------------------------------------- |
| R1  | The hiker may give the party size, or leave it out                                   | Done   | `RegisterHikePage` ("Who is coming")                                    |
| R2  | The hiker may give some of the members: first name and last name, and phone if known | API    | `registerHikeSchema`; web app (`PartyMembersEditor`) to update          |
| R3  | Hiker and staff see the party on the hike                                            | API    | `toRegisteredHike`; web app (`HikeCard`) to update                      |
| R4  | The API stores and returns the party size and the members                            | Done   | `RegisterHike`, `PrismaHikesRepository`                                 |
| R5  | The hiker gives or changes the party until the planned departure, not after          | API    | `PUT /api/hikes/:id/party`, `UpdateHikeParty`; web app (My hikes) to do |

### Decisions

- **Member details.** First name and last name, required, each with a letter at least and at most 100 characters; mobile phone optional, with the same rules as the account registration.
- **Party size.** 1 to 20, the registering hiker included. It is never required.
- **Members and size.** Members can be given without the size. With a size, there are at most `partySize - 1` members.
- **Nothing given.** Neither field is sent, so the request is the same as before this story.
- **Until the hike starts.** A hike starts at its planned departure (course issue #53): from that minute the party can no longer change. A completed or cancelled hike (MH-22) cannot change either.
- **Changing the party.** The hiker sends the whole party again: it replaces the stored one, so a field left out is no longer given. Only the hiker who registered the hike can change it.

## How it works

1. The web app validates the form with `registerHikeSchema`; only the party details typed by the hiker are sent.
2. The API validates the body with the same schema, then registers the hike as in MH-20.
3. The party members are stored with the hike, in the order given.
4. Every read of a hike returns the party, shown on the hike cards.
5. Until the departure, the hiker can send the party again (`PUT /api/hikes/:id/party`): the hike is locked, checked (owner, not started, not closed) and its party replaced in one statement.

## API

`POST /api/hikes` and `PUT /api/hikes/:id/party` take the two fields of the shared contract (`registerHikeSchema`, `updateHikePartySchema`):

| Field          | Type                                          | Rules                                                                                       |
| -------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `partySize`    | integer, optional                             | 1 to 20                                                                                     |
| `partyMembers` | `{ firstName, lastName, phone? }[]`, optional | At most 19, and less than `partySize`; both names required (a letter at least, at most 100) |

Every hike returned by the hike endpoints carries `partySize` (`number | null`) and `partyMembers` (`{ firstName: string, lastName: string, phone: string | null }[]`): `null` and empty when nothing was given, the members in the order given.

```bash
curl -b cookies.txt -H 'Content-Type: application/json' \
  http://localhost:3000/api/hikes \
  -d '{"destination":"Monte Vettore","route":"From Forca di Presta",
       "passagePoints":[],"departureDate":"2035-06-01","departureTime":"08:00",
       "returnDate":"2035-06-01","returnTime":"17:00",
       "partySize":3,"partyMembers":[{"firstName":"Marco","lastName":"Bianchi"},
       {"firstName":"Luca","lastName":"Verdi","phone":"+39 333 999 8888"}]}'
```

### `PUT /api/hikes/:id/party`

Hikers only. The body replaces the whole party of the hike: `{}` removes the size and the members. Returns the hike (`200`).

```bash
curl -b cookies.txt -X PUT -H 'Content-Type: application/json' \
  http://localhost:3000/api/hikes/42/party \
  -d '{"partySize":2,"partyMembers":[{"firstName":"Marco","lastName":"Bianchi"}]}'
```

### Errors

The other errors of `POST /api/hikes` are those of MH-20.

| Status | When                                                                  | `message`                                                     |
| ------ | --------------------------------------------------------------------- | ------------------------------------------------------------- |
| `400`  | Size or member invalid, or as many members as the party size, or more | `Invalid data` (with `issues`)                                |
| `400`  | `PUT`: the id is not a number                                         | Nest's message                                                |
| `401`  | `PUT`: not signed in                                                  | `Unauthorized`                                                |
| `403`  | `PUT`: not a hiker, or a hiker account without a hiker profile        | `Forbidden` / `A hiker profile is required to change a party` |
| `404`  | `PUT`: the hike does not exist or belongs to another hiker            | `Hike not found`                                              |
| `409`  | `PUT`: the hike is completed or cancelled (MH-22)                     | `This hike is already marked as completed` / `… cancelled`    |
| `422`  | `PUT`: the planned departure has come                                 | `The party can be changed only before the planned departure`  |

## Web app

- **Register a hike** (`/hikes/new`): section "Who is coming". "Add the party size" shows a stepper, "Clear" removes the size. `PartyMembersEditor` adds and removes members (confirmation, then Undo). Errors are shown under the fields; the summary has a "Party" line and the confirmation names the party size.
- **Hike cards** (hiker and staff lists): a "Party" block with the size and the members, phones as `tel:` links. Hidden when the hike has neither.
- **To update for the new clarifications:** two required fields (first name, last name) per member instead of one optional name; the cards show both names; an action on My hikes to change the party until the departure (`PUT /api/hikes/:id/party`).

## Data model

Migration `20261209100000_hike_party_members`:

- `hikes.party_size`: nullable integer, CHECK from 1 to 20.
- `hike_party_members`: `hike_id` (deleted with the hike), `position` (unique per hike), `name` and `phone`, nullable with a CHECK that at least one is given.

Migration `20261212100000_party_member_names` (new clarifications):

- `hike_party_members`: `first_name` and `last_name`, `NOT NULL`, CHECK not empty; `phone` stays nullable. `name` and its CHECK are dropped.
- The members stored before keep their name split at the last space; a member with no name, or a name of one word, is deleted (only test data had them).

## Code map

| Path                                                  | Content                                        |
| ----------------------------------------------------- | ---------------------------------------------- |
| `packages/shared/src/hikes.ts`                        | Party fields, limits and `HikePartyMember`     |
| `apps/web/src/components/PartyMembersEditor.tsx`      | Rows of the party members                      |
| `apps/web/src/components/GuestStepper.tsx`            | Optional `min`                                 |
| `apps/web/src/pages/RegisterHikePage.tsx` / `.css`    | "Who is coming" section, summary, validation   |
| `apps/web/src/components/HikeCard.tsx` / `.css`       | "Party" block                                  |
| `apps/api/src/hikes/`                                 | Registration, mapping and storage of party     |
| `apps/api/src/hikes/application/update-hike-party.ts` | `UpdateHikeParty` (`PUT /api/hikes/:id/party`) |
| `apps/api/src/hikes/domain/hike-party-policy.ts`      | `decideHikePartyChange`: until the departure   |
| `apps/api/src/hikes/application/to-hike-party.ts`     | The party sent, as stored                      |
| `apps/api/prisma/schema.prisma`                       | `Hike.partySize`, `HikePartyMember`            |

## Testing

| Spec                                                                | Level            | Covers                                                                               |
| ------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------ |
| `packages/shared/src/hikes.spec.ts`                                 | Unit (black box) | Size 1-20, at most 19 members, name or phone per member, fewer members than the size |
| `apps/api/src/hikes/application/register-hike.spec.ts`              | Unit             | Size and members passed to the repository, missing details as `null` (R4)            |
| `apps/api/src/hikes/application/list-predefined-hikes.spec.ts`      | Unit             | `toRegisteredHike` always sends both fields, members with name and phone only (R4)   |
| `apps/api/src/hikes/application/*.spec.ts`                          | Unit             | `null` and empty party in the returned hikes                                         |
| `apps/api/src/hikes/infrastructure/prisma-hikes.repository.spec.ts` | Unit (white box) | Members created in order with their position, read back on every read of a hike      |
| `apps/api/src/hikes/presentation/hikes.controller.spec.ts`          | Unit (black box) | `POST /hikes` with the party (201), invalid party (400) without calling the use case |
| `apps/web/src/components/PartyMembersEditor.test.tsx`               | Unit (web)       | Add, edit, limit, remove with confirmation and Undo, errors per row (R2)             |
| `apps/web/src/components/GuestStepper.test.tsx`                     | Unit (web)       | Optional `min`                                                                       |
| `apps/web/src/components/HikeCard.test.tsx`                         | Unit (web)       | "Party" block: size, members, `tel:` links, hidden without a party (R3)              |
| `apps/web/src/pages/RegisterHikePage.test.tsx`                      | Unit (web)       | "Who is coming": size, members, recap, question, payload, client validation (R1, R2) |
| `apps/api/test/hike-party-members.int-spec.ts`                      | Integration      | CHECK constraints, order of the members, cascade on delete                           |
| `apps/api/test/hikes.int-spec.ts`                                   | Integration      | Party fields of a hike registered without a party                                    |

| `e2e/tests/api/hike-party-members.spec.ts` | E2E (API) | R1, R2, R4 over HTTP: no party, size alone, size 1, members in order with the phone only when given, some members only, members without size, trimmed names, 20 people with 19 members; 15 invalid bodies (`400` with `issues`, nothing stored), among them a missing first or last name and a phone only. R3: `401` for a visitor, `403` for employee and warden, the party in `GET /api/staff/hikes` for both, not in another hiker's list. R5 (`PUT /api/hikes/:id/party`): party replaced (hiker and staff lists), party given later, a field left out cleared and `{}` clearing all, 4 invalid bodies (`400`, party kept), departed hike `422`, cancelled and completed hikes `409`, unknown hike `404`, id not a number `400`, `401`, `403` for employee, warden and without a hiker profile, another hiker's hike `404` (party kept) |
| `e2e/tests/web/hike-party-members.spec.ts` | E2E (web) | R1–R3 in the browser (time zone of the hut): size with the stepper (from 1, not below the members), two members, **Add another member** disabled with its hint, recap, "party of 3" in the question, stored party, the **Party** block on **My hikes** with the `tel:` link; size cleared, nothing sent and no **Party** block; missing names flagged on the rows with the focus on the first, nothing stored; **Remove member** with the popup and **Undo**; the warden sees the party on `/staff/hikes`; a staff account gets no party form |

The MH-20 test `e2e/tests/api/hikes.spec.ts` expects the two party fields in the registered hike.

The specs above were written for one optional `name` per member: they are to be updated by their authors for the two names, and new tests are needed for `PUT /api/hikes/:id/party` (`UpdateHikeParty`, `decideHikePartyChange`, `replaceParty`, the controller route, and the new migration).

### Try it manually

1. Start the stack with `docker compose up --build -d` and sign in as a hiker.
2. Open `/hikes/new`, fill the hike, add the party size and some members, and register.

The E2E suites were run on 2026-12-13 against an isolated Docker stack (emails to Mailpit) built from `7e6a7ef`. The web app was built with `vite build` alone, because its type check fails (see Open points). `e2e/tests/api/hike-party-members.spec.ts` passes (42 tests). In `e2e/tests/web/hike-party-members.spec.ts` 2 tests pass and 4 fail: the three that fill **Member _n_ first name**, and the staff card that shows "Name not given" instead of the names. The hike suites of MH-20, MH-21 and MH-22 pass.
