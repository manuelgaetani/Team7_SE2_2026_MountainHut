# MH-23 — Register party members

|                |                                                          |
| -------------- | -------------------------------------------------------- |
| **Status**     | Web app complete; API, data model and tests to do        |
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
| R3  | Hiker and staff see the party on the hike                    | Done   | `HikeCard` (needs R4 to receive the data)  |
| R4  | The API stores and returns the party size and the members    | To do  | —                                          |

### Decisions

- **Member details.** Name and mobile phone, each optional; at least one of the two per member. Same rules as the account registration.
- **Party size.** 1 to 20, the registering hiker included. It is never required.
- **Members and size.** Members can be given without the size. With a size, there are at most `partySize - 1` members.
- **Nothing given.** Neither field is sent, so the request is the same as before this story.

## API

Not implemented. The shared contract the web app uses with `POST /api/hikes`:

| Field          | Type                            | Rules                                                      |
| -------------- | ------------------------------- | ---------------------------------------------------------- |
| `partySize`    | integer, optional               | 1 to 20                                                    |
| `partyMembers` | `{ name?, phone? }[]`, optional | At most 19, and less than `partySize`; one detail at least |

Hikes returned by the API are expected to carry `partySize` (`number | null`) and `partyMembers` (`{ name: string | null, phone: string | null }[]`).

## Web app

- **Register a hike** (`/hikes/new`): section "Who is coming". "Add the party size" shows a stepper, "Clear" removes the size. `PartyMembersEditor` adds and removes members (confirmation, then Undo). Errors are shown under the fields; the summary has a "Party" line and the confirmation names the party size.
- **Hike cards** (hiker and staff lists): a "Party" block with the size and the members, phones as `tel:` links. Hidden when the hike has neither.

## Data model

To do with R4.

## Code map

| Path                                               | Content                                      |
| -------------------------------------------------- | -------------------------------------------- |
| `packages/shared/src/hikes.ts`                     | Party fields, limits and `HikePartyMember`   |
| `apps/web/src/components/PartyMembersEditor.tsx`   | Rows of the party members                    |
| `apps/web/src/components/GuestStepper.tsx`         | Optional `min`                               |
| `apps/web/src/pages/RegisterHikePage.tsx` / `.css` | "Who is coming" section, summary, validation |
| `apps/web/src/components/HikeCard.tsx` / `.css`    | "Party" block                                |

## Testing

No automated tests yet for this story.

### Try it manually

1. Start the stack with `docker compose up --build -d` and sign in as a hiker.
2. Open `/hikes/new`, fill the hike, add the party size and some members, and register.

## Open points

- **Backend (R4).** Until it is done, the API ignores the party fields: the registration succeeds but the party is not saved and the cards show nothing. Not to be released before R4.
