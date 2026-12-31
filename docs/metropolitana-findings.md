# What Carris Metropolitana publishes

Measured on 30 December 2026, from about 16:05 to 16:25, on the operator's own data. It runs the buses of the municipalities around Lisbon, and is not the same company as Carris.

| Question | Carris Metropolitana |
|---|---|
| Timetable (GTFS) | `https://api.carrismetropolitana.pt/v2/gtfs`, 150 MB, valid to 31 December 2027. The [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-2027) keeps a copy |
| Live positions (GTFS-RT) | `https://api.carrismetropolitana.pt/v2/vehicles.pb`, about 160 KB for 830 to 910 buses. No key |
| Licence | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), by the [operator's documentation](https://go.tmlmobilidade.pt/hub/docs/api): any use, with credit, a link to the licence and a note of changes. It gives no right to the names as brands or to the logos |
| Size | 712 lines, 12,156 stops in use, 660,000 trips, 21 million stop times |
| Do trips match the timetable? | Yes, all trip and route IDs |
| Do stops match? | Only about 55%. The others are older numbers, such as `060099` for today's `360099` |
| New position of a bus | Every 19 s as a rule, 30 s for 9 in 10. It is 34 to 52 s old by then |
| Direction and speed | Given |
| Number plate, notes such as "full" | Not given |
| Alerts | `https://api.carrismetropolitana.pt/v2/alerts`, 69 that day, in Portuguese. See [below](#alerts) |

**One thing to know about the licence.** The statement names the "GO Hub API", whose first version is still being finished. The [same documentation](https://go.tmlmobilidade.pt/hub/docs/api/versions) sends people to the v2 address used here for now. We read the licence as covering both.

## Consequences

- **On, with a switch in the ☰ menu to turn it off.** It more than doubles what a page loads, so it was off at first. Since 31 December 2026 it is on unless the visitor switches it off, which the browser remembers.
- **Only four days of the timetable are read**, from yesterday to the day after tomorrow, and again every day. All of it would not fit in the memory of a small server.
- **Paths are simplified to 3 m** instead of 1 m, which makes them a third smaller to load. The same path published under several names is kept once.
- **All paths come in one answer**, 754 KB, though only half of them are needed at a time. It is the same for everybody, so Cloudflare can keep it and the home server sends it seldom.
  Before, each page asked for its own choice of paths, in 11 steps one after another. In a cloud browser at phone size, the time from the button to the first buses fell from about 4.5 to 2 s
  (10 Mbit/s, 80 ms of delay), and from 6.7 to 4 s (3 Mbit/s, 150 ms), three visits each. The price is about 320 KB more on the first visit of a day.
- **Positions less than 25 s after the last one are skipped**, which takes the data for an open page from 129 to 71 KB a minute.
- **The stop named in the live data is ignored.** The place on the route says which stops are ahead.
- **One red for the numbers, stops and routes of all its lines.** The operator's yellow and blue lines looked like Carris's trams and the metro. The buses themselves are drawn yellow, after a photo of a real one, without the logo.

## Estimated positions

A 10 minute recording, about 900 buses, with `check-now.js`:

| | Usual error | 9 in 10 within | More than 50 m ahead |
|---|---|---|---|
| Estimated now, up to one stop ahead | 108 m | 391 m | 20% |
| GPS, 2 minutes behind | 585 m | 1,176 m | 0.5% |

- The error is larger than for Carris because these buses go faster and their stops are further apart.
- In those 10 minutes there were 10 small steps backwards and 23 jumps, among 900 buses. We did not look into each.
- Going up to two stops ahead, in a shorter recording, made the usual error 3% smaller, but put twice as many buses too far ahead. So it stays at one, as for Carris.

## On time

837 of 901 buses could be compared with their timetable: 57% on time (from 1 minute early to 5 late), 16% earlier and 27% later. This is one afternoon between Christmas and New Year.

## Alerts

All 69 of 30 December 2026, 17:54:

| Question | Answer |
|---|---|
| Size | 75 KB of JSON. We send 12 KB, once a page and again every 5 minutes |
| In force then, or later | 45 and 24 |
| Lines and stops | All 480 route IDs and all 190 stop IDs are in the timetable. 276 of the 712 lines have at least one alert |
| Fields | Title, text, one period, cause and effect in all. An image in 14. No ID |
| Language | Portuguese only |
| Length of the text | Half are under 270 characters. The longest, about the São Silvestre race, has 2,218 |

- **The list of lines can be incomplete.** One title names 1513 and 1717, but its list does not. So we take the lines of both.
- **One alert names no line**, only an area of the operator. It is shown on all the lines of that area, after the others.
- **The cause is not shown.** The race is filed under "demonstration", which would mislead.
- **The images are not shown or linked.** They are maps of detours on another server, which we could not reach to check.

## Not checked

- A night, a weekday rush hour, and a day when the operator publishes a new timetable.
- How right the arrival estimates are on a school day. For a holiday morning, see [travel-times.md](travel-times.md).
- How smooth it is on a real phone. In a cloud browser without a graphics chip, preparing a frame took 1.2 to 1.9 ms with these buses, against 0.1 to 0.5 ms without.
