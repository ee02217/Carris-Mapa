# Carris Mapa

A live 3D map of Carris city buses and trams in Lisbon. **Work in progress: stage 1. There is no map to open yet.**

## What is here

| Path | Purpose |
|---|---|
| `core/gtfs-rt.js` | Decodes the live feed and reports any field it does not know |
| `core/gtfs-static.js` | Streams the timetable zip |
| `core/shape.js`, `core/matcher.js` | Snap GPS fixes to the trip's path, including loops and two-way streets |
| `core/playback.js` | Smooth movement between real fixes, never beyond the last one |
| `scripts/inspect-feeds.js` | Measures the real feeds |
| `docs/hosting.md` | Hosting recommendation |

## Run

Needs Node 22 or later.

```sh
npm install
npm test
npm run inspect -- --minutes 10 --every 5
```

`inspect` downloads the timetable, polls the live feed for ten minutes and writes `data/inspect/report.json`.
The raw samples are kept beside it so the measurement can be repeated offline.

Test data is synthetic and labelled as such. It is not Carris data.
