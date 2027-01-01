# What the two metros publish

Checked on 30 December 2026.

| Question | Metropolitano de Lisboa | Metro do Porto |
|---|---|---|
| Timetable (GTFS) | [Its own site](https://www.metrolisboa.pt/dados-abertos/), CC BY-SA 4.0, valid to 31 July 2027 | [Its own site](https://www.metrodoporto.pt/pages/337), no licence stated, valid to 31 July 2027 |
| Train positions | None. Estimated from the waiting times, see below | None found |
| Live waiting times | Yes, through an API that needs a free account. Used for the trains and the state of each line, see below | None found |
| Times | To the second, with arrival and departure | To the minute, one time per station |
| Length of the trains | Not given | Not given |
| Path between stations | Straight strokes | Straight strokes |

## Consequences

- **Trains are drawn by timetable and labelled so, except in Lisbon while the metro announces waiting times.** Those are labelled as estimated. Neither counts as a vehicle with GPS, and the switch between estimated and GPS positions does not apply to them.
- **The Porto file on the city's open data portal is older** (it ended on 25 October), so we read the operator's site.
- **The Porto file published for 2027 has 16 stray bytes after the end of the zip.** Seen on 1 January 2027: the reader refused it, and with the old timetable over, no train was shown. Such bytes are ignored now.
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

The app uses the state of the lines for its notices, see [notices.md](notices.md), and the waiting times to place the trains.

## Lisbon's trains

`server/metro-live.js` asks for all waiting times every 10 seconds, once for everybody, and only while somebody has the map open.

- **Where a train is.** It is between the last station that no longer expects it and the first one that does. The seconds left, compared with the timetabled time between the two, say how far along.
- **What cannot be known.** Its real speed, and the arrival at most last stations, which is not announced. There the timetabled time from the station before is used.
- **Where it goes.** The destination in the answer belongs to the platform, not the train: train 9B was announced towards Odivelas, and expected next on its way back from Campo Grande. So a trip ends where the train is first expected on its way back, or before the first station that expects later trains but not this one.
- **On the map** a train waits rather than slide back when an estimate gets later, and catches up gently when it gets earlier.
- **Station cards** show the announced times, then the timetable after the last of them. "Go here" still plans by timetable, and shows the announced train for the next metro ride.
- **When it falls back to the timetable,** line by line: no new reading for 60 seconds, readings from fewer than half of its platforms, no train announced, or times that contradict each other. The page says which of the two it is showing.
- **Contradicting times.** On 30 December at 17:21 one station's forecast for a train moved by minutes, back and forth, and neighbouring stations disagreed as much, so trains raced and jumped. 
  Twelve raw answers from 17:33 to 17:35 show that the metro's service itself sends them. Half of the readings were about 90 seconds old or more, against 3 to 7 seconds at 13:58, and readings came back in the wrong order:
  Bela Vista expected train 2D at once, then in 162 seconds, then in 365. Train numbers stayed in order. The age a reading states does not explain the differences, and neither the earliest nor the middle forecast made stations agree.
  So these answers cannot place trains. Whether this happens at every rush hour, or was a fault that day, is not known.
  At 13:58 neighbouring stations agreed within 47 seconds. So a difference over 75 seconds counts as a contradiction, between stations or between two readings of one station. When more than 1 in 20 comparisons on a line are contradictions, the line goes by timetable until they have stayed below that for a minute. One train with contradicting times on a good line is not moved by them, and leaves the map if they go on.
- `sairServico` and `UT` were always 0 and 2. We do not know what they mean, and do not use them.

**What is tested, and what is not.** The sample has three answers in 24 seconds. In it 26 trains were placed, against 25 in the timetable, and all moved on plausibly from one answer to the next.
Longer runs were tested only on made-up trains that follow the timetable with delays (`scripts/metro-sim.js`). **Not seen yet on real data:** a train going from arriving to leaving to turning round,
the first and last trains of the day, summer time, and what the service sends in a disruption. How far the estimates are from the real trains has not been measured.
