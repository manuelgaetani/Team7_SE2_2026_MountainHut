# MH-23 — Register party members

|                |                                                                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**     | API, data model and web app updated to the new clarifications (two names, party changed until the departure); API tests to update by the team |
| **Depends on** | MH-20 (register a hike), MH-21 (staff list of the hikes)                                                                                      |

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

## Requirements

| #   | Requirement                                                                          | Status | Implemented in                                                     |
| --- | ------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------------ |
| R1  | The hiker may give the party size, or leave it out                                   | Done   | `RegisterHikePage` ("Who is coming")                               |
| R2  | The hiker may give some of the members: first name and last name, and phone if known | Done   | `registerHikeSchema`, `PartyMembersEditor`, `RegisterHikePage`     |
| R3  | Hiker and staff see the party on the hike                                            | Done   | `toRegisteredHike`, `HikeCard`                                     |
| R4  | The API stores and returns the party size and the members                            | Done   | `RegisterHike`, `PrismaHikesRepository`                            |
| R5  | The hiker gives or changes the party until the planned departure, not after          | Done   | `PUT /api/hikes/:id/party`, `UpdateHikeParty`, `ChangePartyDialog` |

### Decisions

- **Member details.** First name and last name, required, each with a letter at least and at most 100 characters; mobile phone optional, with the same rules as the account registration.
- **Party size.** 1 to 20, the registering hiker included. It is never required.
- **Members and size.** Members can be given without the size. With a size, there are at most `partySize - 1` members: in the web app a member added beyond it raises the size by one, so the form never stops the hiker.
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

- **Register a hike** (`/hikes/new`): section "Who is coming". "Add the party size" shows a stepper whose number can also be typed (kept between the members plus the hiker and 20), "Clear" (red, next to the stepper) takes the size back to not specified. `PartyMembersEditor` adds and removes members (confirmation, then Undo); each row has a first name and a last name (required) and a phone (optional). Both names are always sent, so a missing one is reported under its own field ("Enter the first name, or remove this member."); a name without letters or too long gets "Use letters, at most 100 characters.". The summary has a "Party size" line and a "Party members" list, one member per line with the phone next to the name (a row with no name yet is left out) and the confirmation names the party size.
- **Hike cards** (hiker and staff lists): "Party size" with the departure and return times, and a "Party members" block with the members by full name (`firstName lastName`), phones as `tel:` links. Each is hidden when not given.
- **Change the party** (My hikes, R5): a planned hike (not started, not closed) has "Modify party" next to "Cancel hike". It opens `ChangePartyDialog`, with the same fields as the registration (`PartyFields`) filled with the stored party. "Confirm changes" sends the whole party with `PUT /api/hikes/:id/party` (`{}` when everything was removed), then closes with the toast "Party updated: <destination>." with an Undo that sends the previous party again (as after Modify booking), and the card shows the new party. Nothing changed gives "Nothing has changed: the party is the same as before." without a request. Close, Escape and the backdrop ask "Discard your changes?" when something was changed. An error of the API (e.g. 422 once the hike has started) stays in the dialog. While it is open the rest of the page is inert (the toasts excepted), and on closing the focus goes back to "Modify party". The staff list shows the party but offers no change.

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
| `apps/web/src/lib/partyMembers.ts`                    | Rows to and from the API, errors per row       |
| `apps/web/src/components/PartyFields.tsx` / `.css`    | Party size and members, for both forms         |
| `apps/web/src/components/ChangePartyDialog.tsx`       | Dialog that changes the party (R5)             |
| `apps/web/src/components/ChangePartyAction.tsx`       | "Modify party" button on a planned hike        |
| `apps/web/src/api/hikes.ts`, `useHikes.ts`            | `updateHikeParty`, `useUpdateHikeParty`, Undo  |
| `apps/web/src/lib/useInertOutside.ts`                 | The page inert under an open dialog            |
| `apps/web/src/lib/useFocusOnClose.ts`                 | Focus back to the opener of a dialog           |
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
| `apps/web/src/components/PartyMembersEditor.test.tsx`               | Unit (web)       | Add, edit both names and phone, limit, remove with Undo, errors per field (R2)       |
| `apps/web/src/lib/partyMembers.test.ts`                             | Unit (web)       | Full name, rows from the API, payload, sameness, errors per row and their order      |
| `apps/web/src/components/ChangePartyDialog.test.tsx`                | Unit (web)       | Prefilled party, PUT, Undo, no change, validation, 422/401/500, closing, inert page  |
| `apps/web/src/api/useHikes.test.tsx`                                | Unit (web)       | `useUpdateHikeParty`: cached list updated, no list created, both lists read again    |
| `apps/web/src/pages/MyHikesPage.test.tsx`                           | Unit (web)       | "Modify party" on planned hikes only, the card updated after the change, 422 (R5)    |
| `apps/web/src/components/GuestStepper.test.tsx`                     | Unit (web)       | Optional `min`                                                                       |
| `apps/web/src/components/HikeCard.test.tsx`                         | Unit (web)       | Party size and members, `tel:` links (R3); "Modify party" on planned hikes (R5)      |
| `apps/web/src/pages/RegisterHikePage.test.tsx`                      | Unit (web)       | "Who is coming": size, members, recap, question, payload, client validation (R1, R2) |
| `apps/api/test/hike-party-members.int-spec.ts`                      | Integration      | CHECK constraints, order of the members, cascade on delete                           |
| `apps/api/test/hikes.int-spec.ts`                                   | Integration      | Party fields of a hike registered without a party                                    |

The web specs above are updated for the two names. The other specs were written for one optional `name` per member: they are to be updated by their authors for the two names, and new tests are needed for `PUT /api/hikes/:id/party` (`UpdateHikeParty`, `decideHikePartyChange`, `replaceParty`, the controller route, and the new migration).

### Try it manually

1. Start the stack with `docker compose up --build -d` and sign in as a hiker.
2. Open `/hikes/new`, fill the hike, add the party size and some members, and register.
3. Open `/hikes` (My hikes): the card shows "Party size" and "Party members". Sign in as staff and open the hikes list: the same party is there, without "Modify party".
4. Back as the hiker, press "Modify party" on the planned hike, add a member and remove another, then "Confirm changes": the toast says "Party updated: …" and the card shows the new party.
5. A hike whose departure has come has no "Modify party"; the API refuses a change with `422` (see the curl above).
