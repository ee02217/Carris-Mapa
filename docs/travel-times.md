# Learning from the vehicles before

How much closer the arrival estimates get when they use what the last vehicles, of any line, took from one stop to the next.

**31 December 2026, 09:20 to 10:56**, all three operators at once. The settings were chosen on the first 45 minutes. The tables show the estimates made after 10:05, which had no say in that.
Before means the pace of the timetable, corrected by the last 20 minutes of the line. In Porto that correction does nothing.

## Carris

| Minutes shown | Usual error before | Now | 9 in 10 before | Now |
|---|---|---|---|---|
| Under 2 min | 23 s | 17 s | 1 min 18 s | 54 s |
| 2 to 5 min | 44 s | 32 s | 2 min 12 s | 1 min 31 s |
| 5 to 10 min | 1 min 6 s | 51 s | 3 min 15 s | 2 min 21 s |
| 10 to 15 min | 1 min 31 s | 1 min 12 s | 4 min 14 s | 3 min 13 s |
| 15 to 20 min | 1 min 50 s | 1 min 32 s | 4 min 58 s | 4 min 11 s |
| 20 to 30 min | 2 min 14 s | 2 min | 6 min 22 s | 6 min |
| 30 to 45 min | 2 min 43 s | 2 min 42 s | 7 min 48 s | 8 min 8 s |

## Carris Metropolitana

| Minutes shown | Usual error before | Now | 9 in 10 before | Now |
|---|---|---|---|---|
| Under 2 min | 25 s | 15 s | 1 min 28 s | 52 s |
| 2 to 5 min | 48 s | 31 s | 2 min 31 s | 1 min 33 s |
| 5 to 10 min | 1 min 18 s | 52 s | 3 min 49 s | 2 min 31 s |
| 10 to 15 min | 1 min 51 s | 1 min 17 s | 5 min 14 s | 3 min 40 s |
| 15 to 20 min | 2 min 21 s | 1 min 37 s | 6 min 15 s | 4 min 28 s |
| 20 to 30 min | 2 min 43 s | 1 min 57 s | 7 min 1 s | 5 min 22 s |
| 30 to 45 min | 3 min 3 s | 2 min 14 s | 7 min 38 s | 6 min 15 s |

## STCP

| Minutes shown | Usual error before | Now | 9 in 10 before | Now |
|---|---|---|---|---|
| Under 2 min | 23 s | 17 s | 1 min 18 s | 51 s |
| 2 to 5 min | 47 s | 32 s | 2 min 20 s | 1 min 31 s |
| 5 to 10 min | 1 min 16 s | 53 s | 3 min 33 s | 2 min 23 s |
| 10 to 15 min | 1 min 50 s | 1 min 18 s | 5 min 7 s | 3 min 35 s |
| 15 to 20 min | 2 min 22 s | 1 min 39 s | 6 min 6 s | 4 min 34 s |
| 20 to 30 min | 3 min 20 s | 2 min 9 s | 7 min 55 s | 6 min 15 s |
| 30 to 45 min | 4 min 6 s | 2 min 35 s | 8 min 31 s | 7 min 29 s |

- **"Estimated now" on the map** gains a little too: the usual error went from 75 to 70 m for Carris's buses, from 116 to 110 m for Carris Metropolitana and from 89 to 81 m for STCP, on the first 45 minutes. No new steps back; three more jumps for Carris Metropolitana (141, before 138).
- **After a restart** it learns again from nothing. With `COLLECT=on` the server goes on learning while nobody watches, so a first visitor gets it too. Starting from nothing at 10:05, Carris gained about half as much up to 20 minutes ahead, and nothing beyond that.
- **Vehicles still arrive later than estimated far ahead**, by about 1 minute from 20 minutes on. This is not corrected.

## The rule

For each stretch, the time expected is the average of the last vehicles there. A vehicle counts half after 40 minutes, and the timetable counts as much as half a vehicle. No vehicle counts for more than 10 minutes. Half-lives from 10 minutes to none at all, and more or less weight for the timetable, gave nearly the same result.
See `Stretches` in `server/live.js`.

## Margins shown

The ± on the card of a vehicle held 9 in 10 of the estimates, over the whole recording and after 10:05, rounded up to minutes:

| Minutes ahead | Carris | Carris Metropolitana | STCP |
|---|---|---|---|
| 5 to 10 | ± 3 | ± 3 | ± 3 |
| 10 to 15 | ± 4 | ± 4 | ± 4 |
| 15 to 20 | ± 5 | ± 5 | ± 5 |
| 20 to 30 | ± 6 | ± 7 | ± 7 |
| 30 to 45 | ± 9 | ± 9 | ± 9 |
| Over 45 | ± 11 | ± 10 | ± 12 |

**Not known:** a normal school day, a rush hour and an evening. This was one morning in a holiday week, so the margins may be too small in January. Measure them again then, with `scripts/check-estimates.js`. `STRETCHES=off` before it gives the figures without the last vehicles.
Over 45 minutes only the first part of the recording could be used, so those are the least certain.
