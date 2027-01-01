# What the STCP feeds really contain

Measured on Wednesday 30 December 2026, 08:02 to 08:16, about 205 buses in the morning rush.
**This is 14 minutes of one school holiday.** Repeat it on a normal working day: `node scripts/record-porto.js 30`.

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
| Age when we first see it | 38 s in the middle case, from 23 s to 48 s | 46 s |
| Direction and speed | Both sent. The direction agrees with the route within 7 degrees in the middle case while moving | Never sent |
| Last stop | Not sent. We work it out from the place on the route | Sent |
| Vehicle type | Always "bus" | Never sent |
| Trams | **None**, in the timetable or live. They are copied by hand, see `porto-trams.md` | Yes |
| Destination | In the timetable | Blank, so we use the last stop |
| Every trip has a path | Yes | No |

## The published timetable is not the one being run

**None of the 205 live trip IDs were in the newest timetable.** That file, dated 16 December, has plans 349 and 350 for working days, Saturdays and Sundays.
The buses ran plan 355, day type D6, and the file calls today a normal school day. A holiday plan is the likely reason, but STCP does not say so.

So the app does not depend on the trip ID:

- The line and direction are sent separately and always match. The start of the trip ID (such as `205_1_1`) names the variant.
- Where a variant still has several paths, all are followed at once until the positions rule some out. Until then the page shows both destinations, and marks the stops that only some of them reach. In 48 minutes on 30 December 2026 the path taken for likeliest was right in 114 of the 115 cases that were settled.
- Buses were shown at raw GPS positions 1% of the time.
- Arrival estimates use the running times of the nearest timetabled trip on the same path.
- When most live trips are unknown, the timetabled departures carry a warning that they may not be today's.

The file ends on 1 January 2027. After that, live buses, routes and estimates go on as before, because they do not depend on the date.

## When the timetable ends before there is a new one

Sérgio chose on 1 January 2027 to go on with the old one, with a warning (`keepAfterEnd` in `server/cities.js`, for STCP only):

- Each day takes the departures of the last day like it in the file: the same day of the week, and never a public holiday. National holidays count as Sundays. Porto's own holiday, 24 June, is not known to the app.
- The file calls the Christmas school holidays normal school days, so the two cannot be told apart.
- At stops, in saved stops and in "Go here", the page says when the timetable ended and that the times may be out of date.
- Vehicles are not called on time or late, because that would compare them with a timetable that is over.
- The app looks for a new file every 6 hours instead of once a day. When it finds one, the old times and the warning go by themselves. `timetableEnds` in `/api/porto/health` tells which file is in use.

## Accuracy

**Newer figures, and the margins now shown, are in [travel-times.md](travel-times.md).** What follows was measured before the estimates learnt from the last vehicles on each stretch.

| Arrival estimate | Usual error | 9 in 10 within |
|---|---|---|
| Under 2 minutes | 22 s | 1 min 16 s |
| 2 to 5 minutes | 51 s | 2 min 44 s |
| 5 to 10 minutes | 1 min 22 s | 4 min 45 s |
| 10 to 20 minutes (only 782 checks) | 1 min 58 s | 7 min 7 s |

Grouped by the minutes the app shows, for the list of next stops (30 December 2026, 11:56 to 12:45, about 180 buses at a time):

| Minutes shown | Estimates | Usual error | 9 in 10 within | Margin shown |
|---|---|---|---|---|
| Under 2 | 10,841 | 25 s | 1 min 33 s | |
| 2 to 5 | 13,301 | 51 s | 2 min 34 s | |
| 5 to 10 | 17,427 | 1 min 23 s | 3 min 47 s | ± 4 min |
| 10 to 15 | 12,333 | 1 min 56 s | 5 min 1 s | ± 6 min |
| 15 to 20 | 8,214 | 2 min 30 s | 6 min 22 s | ± 7 min |
| 20 to 30 | 7,093 | 3 min 4 s | 7 min 13 s | ± 8 min |
| 30 to 45 | 869 | 3 min | 8 min 31 s | ± 9 min |

Buses tend to arrive later than estimated, by about 2 minutes from 15 minutes ahead on.

"Estimated now" lets a bus go two stops past its last position in Porto, not one as in Lisbon, because positions come only once a minute:

| | Usual error | 9 in 10 within | Standing still | More than 50 m too far ahead |
|---|---|---|---|---|
| One stop | 221 m | 556 m | 54% of the time | 8% |
| **Two stops** | 117 m | 336 m | 25% | 26% |
| The view 2 minutes behind | 602 m | 938 m | | |

The price is that a bus is more often drawn too far ahead, and then waits for the real one. None moved backwards or jumped.
The setting is `ahead` in `server/cities.js`.

In Lisbon the estimates also learn each line's real pace from the last 20 minutes. Trying the same in Porto made them worse
(1 min 48 s instead of 1 min 22 s at 5 to 10 minutes), because the pace is measured against a guessed trip. So it stays off for trips that are not in the timetable.

## Not known

- **Summer time.** Live times are marked UTC, and in winter Lisbon time is the same, so we cannot tell if that is true. If they are really local time, buses will disappear when the clocks change on 28 March 2027. Check that day.
- The unit of speed is not stated. Values up to 16.7 suggest metres per second. The app only uses it to tell moving from standing.
- About 1 in 4 downloads from our test machine were cut off. The app tries again up to three times.
