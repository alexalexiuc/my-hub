# Travel

| Status | in-progress                                                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/travel`, `packages/hub/src/app/travel`, `packages/mcp-server/src/travel`, `travel-domain` skill |

## Why

A trip's details arrive scattered: flight and hotel confirmations in email, a car rental in another app,
places to see in a chat, documents as PDFs. On the road the question is always "what's next, when, and how do
I get there?", and answering it means digging through all of that. Google Trips used to gather reservations
into one itinerary; this is its replacement, with Claude doing the gathering: paste or forward a confirmation
and it becomes a booking. (why: partly inferred from "Google Trips-inspired" — confirm)

## What it is

Trips with bookings (flights, stays, transport, …), places, day notes, a checklist, companions and documents.
The Hub shows an itinerary centred on **Coming Next** (what happens now and next, with navigate and open-link
actions), a calendar, a map and day-by-day notes. Claude plans trips, turns confirmation text into bookings,
prepares checklists and gives a trip brief. Flights get live status, gate and terminal.

## Goals and non-goals

- **Goal:** on the day, the next step and how to reach it is one glance or one tap away.
- **Goal:** adding a booking takes a pasted confirmation, not a form.
- **Goal:** companions see the trip.
- **Non-goal:** booking or price search. Booking.com and similar connectors do that; this holds what is
  already booked.
- **Non-goal:** detailed editing through Claude. Claude's tools are task-shaped (plan, import, brief); fine
  edits happen in the Hub.

## Decisions

- **One bookings table with a type and a typed `details` object,** not a table per booking type. Types differ
  in a few fields, and the itinerary treats all of them as timed segments with a start and end.
- **Trip dates are inherited from bookings when not set,** so a trip made by importing a flight is dated
  without extra input, and "next trip" works on it.
- **Sharing is view-only,** suggested from companion emails that match Hub users. Companions need to see the
  plan, not change it.
- **Live flight data from AeroDataBox,** polled by the worker more often as departure nears (15 min within
  3 h, up to weekly beyond 30 days) and never after landing. The plan has 600 requests a month, so every
  fetch goes through the scheduler. Each flight can be paused. Bookings on the same physical flight share one
  record.
- **User and Claude values stay as fallbacks** next to fetched flight data (seat, gate, terminal), so a manual
  value survives when the API has none.
- **Documents live on server storage** with metadata in the database, and can be attached to a booking.
- **Navigate prefers exact coordinates,** then map links, plus codes and `geo:` URIs, then the address
  text. Each end of a segment navigates to its own place (departure airport vs arrival airport).
- **Times show their own timezone,** because a trip crosses zones and "08:30" must mean local time there.

## Rules

| ID   | Rule                                                              | Why                                                                        |
| ---- | ----------------------------------------------------------------- | -------------------------------------------------------------------------- |
| R-01 | Only the owner changes a trip; shared users read it.              | Sharing is for seeing the plan, not co-editing it.                         |
| R-02 | Flight data is fetched only through the poll scheduler.           | The API quota is small; an unscheduled caller can exhaust it for everyone. |
| R-03 | Saving a day from the Hub without places keeps its linked places. | The Hub form doesn't edit places; it must not erase what Claude linked.    |
| R-04 | Coordinates are both-or-neither and in range.                     | A half or swapped coordinate sends navigation to the wrong place.          |

## Open questions

- [ ] Should the user be able to override fetched flight details (TODO.md)?
- [ ] Bookings have no check-in/check-out time yet, so a morning flight can appear before the hotel
      check-out (TODO.md).
