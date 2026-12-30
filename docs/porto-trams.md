# Porto's historic trams

Checked on 30 December 2026. Lines 1 (Infante to Passeio Alegre), 18 (Carmo to Passeio Alegre) and 22 (Carmo and Batalha, a loop).

STCP leaves them out of its open timetable and its live data. Its website lists the three lines, their stops and,
on the page of each stop, the times. The website shows no tram positions: its list of vehicles was empty for all three
lines at 09:48, when trams should have been running.

So the stops and times are copied by hand into `server/trams/porto.json`, and the app never asks the STCP website for anything.
Its `robots.txt` asks programs to stay out of the address its pages get their data from (`/api`).

## What was published, and what was not

| Line | Times shown by STCP | Worked out by us |
|---|---|---|
| 1 | Nearly every stop, both ways. Every 20 minutes, first from Infante 09:00, last from Passeio Alegre 19:10 | Alfândega and Fluvial towards Passeio Alegre, and the arrival at each end |
| 18 | Carmo (every 30 minutes, 09:15 to 20:15, and 20:43) and Viriato towards Carmo (09:06 to 20:36) | **All the others**, from the pace of line 1 on the shared track. Also which of the last trams from Carmo end at Massarelos |
| 22 | Carmo, Clérigos, Batalha, Guindais and Santa Catarina. Every 30 minutes, 09:15 to 19:15 | Praça da Liberdade, D. João I, Filipa de Lencastre and Guilherme Gomes Fernandes |

The website shows no times for the others, because it looks them up under the calendar of the buses that share the stop.
The page says that times of line 18 are approximate.

Line 18 differs from what STCP [announced in July](https://stcp.pt/en/historic-line-18-electric-tram-returns-to-carmo.-)
(09:45 to 18:45). We follow the stop pages, which are those of the day.

## Dates

- Line 1 has a winter timetable (`TD_INV_26`) and a summer one. STCP gives no date for the change. In 2026 it was 29 March,
  so our copy **stops on 27 March 2027**, and line 1 then shows no trams until someone copies the new times.
- Lines 18 and 22 have one timetable for all year (`TODOANO`). Our copy stops at the end of 2027.
- On 31 December 2026 line 22 [stops at 18:00](https://stcp.pt/en/travel/service-changes/route-change-new-years-eve-show-and-concert-2026/2027-porto).
  We found nothing about the trams on 1 January, so they are shown as on any other day.

## To update the times

1. Open a stop on stcp.pt, such as `https://stcp.pt/pt/paragem?stop=INF1`, and press **Horário**.
2. Edit `server/trams/porto.json`. `starts` are the times at the first stop: `"09:00-18:40/20"` means every 20 minutes. The number
   beside each stop is the minutes after that. `from` and `to` are the days the times are good for, and `not` ends a day early.
3. Change `checked` there, and the date in `web/i18n.js` and `web/about.js`.
4. If stops changed, run `node scripts/make-tracks.js porto-trams server/trams/porto.json`.
5. Run `npm test`, then rebuild the app.

## What is assumed

- Tracks come from OpenStreetMap. A tram drives evenly between two stops, waits a few seconds at each, and turns back at Guindais.
- The model is our own, in the cream, yellow and wood of the real trams, without adverts or logos. Its size is a guess.
