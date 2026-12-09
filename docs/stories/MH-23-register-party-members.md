# MH-23 — Register party members

|                |                                                          |
| -------------- | -------------------------------------------------------- |
| **Status**     | Web app, API and data model complete; tests to do        |
| **Depends on** | MH-20 (register a hike), MH-21 (staff list of the hikes) |

## User story

**Business value:** 925

As a hiker,
I want to provide the number and details of the people in my party,
so that the hut knows who is taking part in the hike.

### Clarifications

- As per MH-20 it is possible to provide no info about the party size.
- The registering hiker may not know everything about the party members: partial details, i.e. not all members, are possible.

## Requirements

| #   | Requirement                                                  | Status | Implemented in                             |
| --- | ------------------------------------------------------------ | ------ | ------------------------------------------ |
| R1  | The hiker may give the party size, or leave it out           | Done   | `RegisterHikePage` ("Who is coming")       |
| R2  | The hiker may give name and phone of members, also only some | Done   | `PartyMembersEditor`, `registerHikeSchema` |
| R3  | Hiker and staff see the party on the hike                    | Done   | `HikeCard`                                 |
| R4  | The API stores and returns the party size and the members    | Done   | `RegisterHike`, `PrismaHikesRepository`    |

### Decisions

- **Member details.** Name and mobile phone, each optional; at least one of the two per member. Same rules as the account registration.
- **Party size.** 1 to 20, the registering hiker included. It is never required.
- **Members and size.** Members can be given without the size. With a size, there are at most `partySize - 1` members.
- **Nothing given.** Neither field is sent, so the request is the same as before this story.

## How it works

1. The web app validates the form with `registerHikeSchema`; only the party details typed by the hiker are sent.
2. The API validates the body with the same schema, then registers the hike as in MH-20.
3. The party members are stored with the hike, in the order given.
4. Every read of a hike returns the party, shown on the hike cards.

## API

`POST /api/hikes` takes the two fields of the shared contract:

| Field          | Type                            | Rules                                                      |
| -------------- | ------------------------------- | ---------------------------------------------------------- |
| `partySize`    | integer, optional               | 1 to 20                                                    |
| `partyMembers` | `{ name?, phone? }[]`, optional | At most 19, and less than `partySize`; one detail at least |

Every hike returned by the hike endpoints carries `partySize` (`number | null`) and `partyMembers` (`{ name: string | null, phone: string | null }[]`): `null` and empty when nothing was given, the members in the order given.

```bash
curl -b cookies.txt -H 'Content-Type: application/json' \
  http://localhost:3000/api/hikes \
  -d '{"destination":"Monte Vettore","route":"From Forca di Presta",
       "passagePoints":[],"departureDate":"2035-06-01","departureTime":"08:00",
       "returnDate":"2035-06-01","returnTime":"17:00",
       "partySize":3,"partyMembers":[{"name":"Marco Bianchi"},{"phone":"+39 333 999 8888"}]}'
```

### Errors

The other errors of `POST /api/hikes` are those of MH-20.

| Status | When                                                                  | `message`                      |
| ------ | --------------------------------------------------------------------- | ------------------------------ |
| `400`  | Size or member invalid, or as many members as the party size, or more | `Invalid data` (with `issues`) |

## Web app

- **Register a hike** (`/hikes/new`): section "Who is coming". "Add the party size" shows a stepper, "Clear" removes the size. `PartyMembersEditor` adds and removes members (confirmation, then Undo). Errors are shown under the fields; the summary has a "Party" line and the confirmation names the party size.
- **Hike cards** (hiker and staff lists): a "Party" block with the size and the members, phones as `tel:` links. Hidden when the hike has neither.

## Data model

Migration `20261209100000_hike_party_members`:

- `hikes.party_size`: nullable integer, CHECK from 1 to 20.
- `hike_party_members`: `hike_id` (deleted with the hike), `position` (unique per hike), `name` and `phone`, nullable with a CHECK that at least one is given.

## Code map

| Path                                               | Content                                      |
| -------------------------------------------------- | -------------------------------------------- |
| `packages/shared/src/hikes.ts`                     | Party fields, limits and `HikePartyMember`   |
| `apps/web/src/components/PartyMembersEditor.tsx`   | Rows of the party members                    |
| `apps/web/src/components/GuestStepper.tsx`         | Optional `min`                               |
| `apps/web/src/pages/RegisterHikePage.tsx` / `.css` | "Who is coming" section, summary, validation |
| `apps/web/src/components/HikeCard.tsx` / `.css`    | "Party" block                                |
| `apps/api/src/hikes/`                              | Registration, mapping and storage of party   |
| `apps/api/prisma/schema.prisma`                    | `Hike.partySize`, `HikePartyMember`          |

## Testing

No specs dedicated to this story yet. The hike specs of MH-20, MH-21 and MH-22 expect the party fields:

| Spec                                                                | Covers                                            |
| ------------------------------------------------------------------- | ------------------------------------------------- |
| `apps/api/src/hikes/application/*.spec.ts`                          | `null` and empty party in the returned hikes      |
| `apps/api/src/hikes/infrastructure/prisma-hikes.repository.spec.ts` | Members written and read with the hike            |
| `apps/api/test/hikes.int-spec.ts`                                   | Party fields of a hike registered without a party |

### Try it manually

1. Start the stack with `docker compose up --build -d` and sign in as a hiker.
2. Open `/hikes/new`, fill the hike, add the party size and some members, and register.
