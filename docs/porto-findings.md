# What the STCP feeds really contain

Measured on Wednesday 30 December 2026, 08:02 to 08:09, about 205 buses in the morning rush.
**This is seven minutes of one school holiday.** Repeat it on a normal working day: `node scripts/record-porto.js 30`.

## Sources

| What | Where | Licence |
|---|---|---|
| Timetable (GTFS) | [Porto open data](https://dadosabertos.cm-porto.pt/dataset/horarios-paragens-e-rotas-stcp), a new address for every version | CC0 |
| Live positions (FIWARE, JSON) | [Porto open data](https://dadosabertos.cm-porto.pt/dataset/urban-platform-bus-location), served by `broker.fiware.urbanplatform.portodigital.pt` | CC0 |

Neither needs a key. CC0 is what the portal states for both datasets. The [STCP website terms](https://www.stcp.pt/pt/termos-e-condicoes/)
forbid copying the website's own content and say nothing about these feeds, so we take nothing from the website.

## Compared with Carris

| Question | STCP | Carris |
|---|---|---|
| New position per vehicle | Every 60 s in the middle case, all at about the same time | Every 38 s |
| Age when we first see it | 37 s in the middle case, from 25 s to 48 s | 46 s |
| Direction and speed | Both sent. The direction agrees with the route within 7 degrees in the middle case while moving | Never sent |
| Last stop | Not sent. We work it out from the place on the route | Sent |
| Vehicle type | Always "bus" | Never sent |
| Trams | **None**, in the timetable or live | Yes |
| Destination | In the timetable | Blank, so we use the last stop |
| Every trip has a path | Yes | No |

## The published timetable is not the one being run

**None of the 205 live trip IDs were in the newest timetable.** That file, dated 16 December, has plans 349 and 350 for working days, Saturdays and Sundays.
The buses ran plan 355, day type D6, and the file calls today a normal school day. A holiday plan is the likely reason, but STCP does not say so.

So the app does not depend on the trip ID:

- The line and direction are sent separately and always match. The start of the trip ID (such as `205_1_1`) names the variant.
- Where a variant still has several paths, all are followed at once until the positions rule some out. Until then the page shows both destinations.
- Buses were shown at raw GPS positions 0.8% of the time.
- Arrival estimates use the running times of the nearest timetabled trip on the same path.
- When most live trips are unknown, the timetabled departures carry a warning that they may not be today's.

The file ends on 1 January 2027. After that, live buses, routes and estimates go on, but no departures are listed until STCP publishes a new one. The app looks once a day.

## Accuracy

| Arrival estimate | Usual error | 9 in 10 within |
|---|---|---|
| Under 2 minutes | 24 s | 1 min 21 s |
| 2 to 5 minutes | 52 s | 3 min 5 s |
| 5 to 10 minutes (only 296 checks) | 1 min 10 s | 4 min 29 s |

"Estimated now" was usually 192 m from the real place, and within 486 m 9 times in 10, against 558 m for the view 2 minutes behind.
Buses stand still 52% of the time in it: with one position a minute, they often reach the next stop and wait there. No bus moved backwards or jumped.

## Not known

- **Summer time.** Live times are marked UTC, and in winter Lisbon time is the same, so we cannot tell if that is true. If they are really local time, buses will disappear when the clocks change on 28 March 2027. Check that day.
- The unit of speed is not stated. Values up to 16.7 suggest metres per second. The app only uses it to tell moving from standing.
- About 1 in 4 downloads from our test machine were cut off. The app tries again up to three times.
