# What the Carris feeds really contain

Measured on 29 December 2026 from 22:43 to 22:52, Lisbon time: 180 live downloads, 3 seconds apart, about 112 vehicles.
**This is one late evening.** A morning rush hour is measured [further down](#morning-rush-hour).

## Claims from the brief

| Claim | Result |
|---|---|
| The live feed works without a key | True |
| About 97% of live trip IDs match the timetable | Lower here: 91.8%. Most of the misses are line 736 |
| Every route is labelled as a bus | True, all 178 routes. The live feed has no vehicle type either |
| Trams 12E, 15E, 18E, 24E, 25E, 28E, and 51E to 55E | All listed except 52E |
| The live stop is the one just passed | Supported: it was never more than 20 m ahead of the vehicle, in 159 readings on two lines |
| Trips after midnight are written 00:xx | Partly. 1,964 trips start before 04:00 and 12,068 stop times are written as 24:00 or later. Both styles exist |
| The timetable covers about two weeks | True: 29 December to 13 January by its own header, though its calendar runs from June 2026 to July 2027 |

## The unknowns

| Question | Answer |
|---|---|
| How often does a vehicle report? | Every 38 s in the middle case. 1 in 10 gaps is 62 s or longer |
| How old is a new position when we first see it? | 46 s in the middle case, from 25 s to 88 s |
| Bearing and speed | Never sent |
| Vehicle type or articulated bus | Never sent. Only a vehicle number and, for buses, a licence plate |
| Stop status | Always the same value, so it tells us nothing |
| Terms of use | Not settled, see below |

## Things nobody warned us about

- **Ghost vehicles.** Some entries are hours, months or even two years old. We drop anything older than 5 minutes.
- **Answers go back in time.** Consecutive downloads sometimes return older data, probably from servers slightly out of step. We ignore any position older than the one we have.
- **Missing trip IDs are recoverable.** Each route and direction in this timetable has exactly one path, so we use that instead.
- **Some lines have no path.** Lines 71B, 746, 783 and 799, and one variant of 758, can only be shown at raw GPS positions.
- **Destinations are blank** in the timetable, so the app uses the last stop of each trip.
- **Timetable rows are in random order**, 2.6 million of them, so they are gathered and sorted after download.
- **Line 770 has no real times.** Every stop of a trip has the same time, so it gets no estimates or departures.
- **No service alerts.** The likely addresses beside the live feed answer 404, and we found none documented.

## Snapping and movement

Positions are close to the paths: 2.7 m away in the middle case, 9.2 m or less for 9 in 10.

`scripts/replay.js` played the recording through the app's own code at 10 frames a second:

| Delay 120 s | 28E | 15E | 736 |
|---|---|---|---|
| Vehicles | 7 | 6 | 6 |
| Sudden jumps | 0 | 0 | 0 |
| Frames moving backwards | 0% | 0% | 0% |
| Waiting while the vehicle had moved on | 8.3% | 0% | 0.2% |

**Why 120 seconds.** With a shorter delay the next position has often not arrived yet, so vehicles stop and start.
On the 28E, waiting of that kind takes 15.6% of the time at 100 s, 11% at 110 s, 8.3% at 120 s and 6.7% at 130 s.

No detour or doubled-back stretch came up on these lines during the recording. Those cases are covered only by synthetic tests.

## All lines

Recordings of 9 and 16 minutes, about 110 vehicles each, played at 120 seconds' delay: no sudden jumps on any line.
Buses were shown at raw GPS positions 8% of the time, on lines without a path or away from their route.

## Arrival estimates

From 25 minutes of recordings, comparing about 21,000 estimates with when the vehicle really passed:

| Time to arrival | Usual error | 9 in 10 within |
|---|---|---|
| Under 2 minutes | 20 s | 58 s |
| 2 to 5 minutes | 39 s | 1 min 42 s |
| 5 to 10 minutes | 58 s | 2 min 34 s |
| 10 to 20 minutes | 1 min 25 s | 4 min 6 s |

These figures use the timetable's pace alone. The app now also learns the real pace, see below.

## Estimated now

`scripts/check-now.js` compares each vehicle on screen with where it really was at that moment, worked out from the real positions before and after.
Late evening of 29 December and just after midnight, vehicles on their route only:

| Recording | Vehicles | Usual error, estimated now | 9 in 10 within | Usual error, 2 min behind |
|---|---|---|---|---|
| 23:06 to 23:38 | Buses | 102 m | 315 m | 580 m |
| | 15E | 66 m | 192 m | 556 m |
| | 28E | 68 m | 189 m | 366 m |
| 22:43 and 00:26, 9 minutes each | Buses | 191 m | 521 m | 642 m |
| | 15E | 94 m | 399 m | 540 m |
| | 28E | 123 m | 319 m | 358 m |

The estimate gets worse when Carris delivers positions later: they were typically 41 s old in the first recording and 67 s in the 22:43 one.
No vehicle ever moved backwards. Vehicles stand still 29 to 63% of the time, partly at stops they have really left already.
Letting them go two stops ahead lowers the error when positions are old (from 144 m to 92 m at 22:43), but more vehicles are then
drawn too far ahead (30% instead of 12% by over 50 m) and have to wait for reality.

## Morning rush hour

Wednesday 30 December 2026, 07:57 to 08:18, about 18 minutes of recordings, 400 to 420 vehicles at a time.
It is a holiday week, so an ordinary school day may be heavier.

- Positions were typically 37 s old, fresher than in the evening.
- Playback 2 minutes behind: 4 jumps in 12 minutes with 490 vehicles, none in the next 6. At least one bus was driving the opposite way to its announced trip.
- Updates for one open page: 44 KB a minute, after 17 KB at the start.

| Estimated now | Usual error | 9 in 10 within | 2 min behind, usual error |
|---|---|---|---|
| Buses | 78 m | 249 m | 504 m |
| 15E | 53 m | 187 m | 427 m |
| 28E | 46 m | 153 m | 276 m |

Going two stops ahead instead of one made almost no difference here (66 m against 68 m), so waiting at the next stop stays.

Vehicles were quicker than their timetable, so arrival estimates came out too late. The server now learns the real pace of each
line over about 20 minutes. Measured on the same 55,000 estimates:

| Time to arrival | Usual error before | Now | 9 in 10 before | Now |
|---|---|---|---|---|
| Under 2 minutes | 26 s | 20 s | 77 s | 59 s |
| 2 to 5 minutes | 54 s | 42 s | 2 min 27 s | 1 min 51 s |
| 5 to 10 minutes | 1 min 33 s | 1 min 9 s | 4 min 2 s | 3 min 3 s |

It also helped or changed nothing in the evening recordings. Buses on circular lines waiting to leave were sometimes placed at the
end of their route, which is the same spot. The timetable now settles which it is.

## Stops further ahead

**Newer figures, and the margins now shown, are in [travel-times.md](travel-times.md).** What follows was measured before the estimates learnt from the last vehicles on each stretch.

Same day, 11:56 to 12:45, about 360 vehicles at a time. Grouped by the minutes the app shows, not by how long it really took, because that is all a passenger has to go by.
Only estimates followed by at least 10 more minutes of recording than they promised count, or late vehicles would be missing.

| Minutes shown | Estimates | Usual error | 9 in 10 within | Margin shown |
|---|---|---|---|---|
| Under 2 | 41,061 | 23 s | 1 min 16 s | |
| 2 to 5 | 52,923 | 44 s | 2 min 11 s | |
| 5 to 10 | 69,015 | 1 min 9 s | 3 min 12 s | ± 4 min |
| 10 to 15 | 47,941 | 1 min 32 s | 4 min 9 s | ± 5 min |
| 15 to 20 | 31,667 | 1 min 52 s | 4 min 57 s | ± 5 min |
| 20 to 30 | 28,986 | 2 min 17 s | 5 min 42 s | ± 6 min |
| 30 to 45 | 5,685 | 2 min 56 s | 6 min 38 s | ± 7 min |

Over 45 minutes is not measured, and shown as ± 7+ min. The estimates of one vehicle resemble each other, so these are far fewer independent cases than the numbers suggest. A school day may be worse.
Vehicles waiting for their departure are counted apart, and are as good (5,394 estimates). Repeat it with `scripts/check-estimates.js`.

In the first few minutes of this recording, 5 of 378 trips were driven the opposite way, by 1 to 1.6 km. At least two of those vehicles were only on their way to the first stop.

## Late and early

Wednesday 30 December 2026, 09:52 to 09:59, holiday week, 439 vehicles. Punctuality could be told for 364 (83%). The rest were on trips
missing from the timetable (28), off their route (23), waiting to leave (16), or without a sensible answer (8).

| 2 or more min early | On time | 6 to 9 min late | 10 or more min late |
|---|---|---|---|
| 48% | 48% | 3% | 1% |

So many early vehicles is real, not a mistake in the sum. They leave on time and gain on the timetable along the way, as in the rush hour above.
The feed's own "last stop" gives the same answer: in 1,828 cases, 9 in 10 were between 94 s below and 18 s above it.
From one position to the next, the figure usually changes by 13 s, and by more than a minute in 1 case in 100.

## Trips after midnight

Trips that start at 00:xx to 03:xx belong to the end of their service day, although Carris writes them as 00:xx, not 24:xx.
On Saturdays, Sundays and working days alike they continue the late evening pattern of the same kind of day: 42 line directions
fit that reading, 8 fit the other, and the rest cannot tell.

Checked live at 00:26 on 30 December: 68 of 71 vehicles had a known trip, typically 1 minute behind schedule.
A 9 minute recording from then gave arrival estimates as good as those above, and no jumps.

## Terms of use

We found no terms written for the Carris feeds. The [website terms](https://www.carris.pt/media/w4ipycyi/terms-of-use.pdf) allow
copying with credit to Carris, but forbid commercial use and do not mention data feeds. The Mobility Database lists the older
v2.8 feed as [CC0](https://mobilitydatabase.org/feeds/gtfs/mdb-1032) and gives no licence for v2.11.
**Ask Carris for written confirmation before a public launch.**
