# What the two metros publish

Checked on 30 December 2026.

| Question | Metropolitano de Lisboa | Metro do Porto |
|---|---|---|
| Timetable (GTFS) | [Its own site](https://www.metrolisboa.pt/dados-abertos/), CC BY-SA 4.0, valid to 31 July 2027 | [Its own site](https://www.metrodoporto.pt/pages/337), no licence stated, **valid to 31 December 2026** |
| Train positions | None | None found |
| Live waiting times | Yes, through an API that needs a free account. Used for the state of each line, see below | None found |
| Times | To the second, with arrival and departure | To the minute, one time per station |
| Length of the trains | Not given | Not given |
| Path between stations | Straight strokes | Straight strokes |

## Consequences

- **Trains are drawn by timetable and always labelled so.** They do not count as vehicles with GPS, and the switch between estimated and GPS positions does not apply to them.
- **The Porto file on the city's open data portal is older** (it ended on 25 October), so we read the operator's site.
- **When a timetable ends, trains disappear and the page says why.** The server looks for a new file every day. Nothing is made up in between.
- `www.metrolisboa.pt` refused connections from the cloud machine where this was built. The server then uses the copy of the same file at the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/tld-716). Whether a home connection in Portugal gets through is not tested.
- Neither file gets a new version number with each edition, so we use a fingerprint of the file.

## What is assumed

- In Porto a train is taken to stand up to 20 seconds at each station, until its published time.
- Between stations a train sets off and brakes gently. The real speed is not known.
- Trains are drawn 49 m long in Lisbon and 34 m in Porto. These lengths are ours.
- Lisbon's trains are drawn in steel with blue doors and a red front, like the real ones. The roof is ours: its stripe shows the line.
- Porto's trains are drawn in the operator's yellow, without its logo. The line shows on the badge, the dot and the track.
- Trains keep to the right of the line on the map, only so that two can pass.

## Tracks

`scripts/make-tracks.js` finds the tracks between stations in the OpenStreetMap data of the base map. The lengths agree with the
distances in the Lisbon timetable within 2% on all four lines. Run it again when a stretch opens, such as Lisbon's
circular line or Porto's pink line. Until then a new stretch is drawn straight.

```sh
node scripts/make-tracks.js lisboa data/metro/gtfs.zip
node scripts/make-tracks.js porto data/porto/metro/gtfs.zip
```

## Lisbon's own service

The [EstadoServicoML API](https://api.metrolisboa.pt/store/apis/info?name=EstadoServicoML&version=1.0.1&provider=admin) gives the state of each line and waiting times per platform.
Its documentation lists the addresses but not the fields. This comes from a sample taken on 30 December 2026, from 13:57 to 13:58, when all was normal:

- `estadoLinha/todos`: for each line a text (`" Ok"`), a short one (`"normal"`) and a number (`"0"`). **What they are for a stopped line has not been seen.**
- `tempoEspera/Estacao/todos`: 111 platforms, each with the next three trains by number, the seconds until they arrive, the destination as a number, and the time of the reading. New readings came about every 10 seconds.
  Three platforms had `"--"` for all trains and a reading from months or years ago, so a platform without trains keeps its last reading.
- `infoEstacao/todos`: stations with the same codes as the timetable. `infoDestinos/todos`: the numbers of the destinations.

The app uses the state of the lines, and the waiting times only to see whether a line with trouble still has trains. See [notices.md](notices.md).
The same train number appears at several stations, so placing trains by the waiting times looks possible. That is not done yet.
