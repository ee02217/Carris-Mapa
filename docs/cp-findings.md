# What CP publishes about its urban trains

Checked on 30 December 2026, on CP's own timetable.

| Question | CP - Comboios de Portugal |
|---|---|
| Timetable (GTFS) | `https://publico.cp.pt/gtfs/gtfs.zip`, 350 KB for the whole country. Services run to 11 December 2027 |
| Licence | None stated in the file or on its [Mobility Database page](https://mobilitydatabase.org/feeds/gtfs/mdb-2057). CP's permission is being asked |
| Train positions and delays | Not in the file, and we found no public source. CP's website has them, but its [terms](https://cp.pt/info/en/legal) forbid reuse without written permission, so the app does not use them |
| Lines | Not given. Every urban train is just "U", with a route for each pair of first and last stations |
| Path between stations | None. The file does give the distance to each station |
| Names | Without accents, such as "Porto Sao Bento" |
| Times | To the half minute, with arrival and departure |
| Which train, and how long | Not given |

## Consequences

- **Trains are drawn by timetable and always labelled so.** A delay or a cancellation does not show. On a strike day, switch on a notice for `trains-lisboa` and `trains-porto`, see [notices.md](notices.md).
- **Only urban trains are shown:** the lines of Sintra, Azambuja, Cascais and Sado, and those of Aveiro, Braga, Guimarães, Marco and Leixões. Regional and long-distance trains, and Coimbra's urban ones, are left out, also of "Go here".
- **The line follows from where a train begins or ends** (`LINES` in `server/trains.js`). An urban train between two stations that are not in that list is not shown, so check it when CP opens a new service.
- **After midnight** CP writes a train under the day on the calendar, not under the evening before as Carris does. The train at 00:26 runs from Tuesday to Saturday.
- Both cities read the same file, each keeping its own part. If CP does not answer, the server takes the copy at the Mobility Database, up to a day older.

## Tracks

`scripts/make-tracks.js` finds them in the OpenStreetMap data of the base map. A train that skips stations follows the tracks past them.
Between every two stops of all 1,307 urban trains of both cities, the length is within 250 m or 5% of CP's own distance, except between Pinhal Novo and Penteado: 3,966 m against CP's 3,700 m. The straight line alone is 3,930 m.

```sh
node scripts/make-tracks.js cp-lisboa data/train/gtfs.zip
node scripts/make-tracks.js cp-porto data/porto/train/gtfs.zip
```

## What is assumed

- Between stations a train sets off and brakes gently. The real speed is not known.
- It appears a minute before leaving and stays a minute after arriving.
- Trains have four cars: 92 m around Lisbon, 66 m around Porto. These lengths are ours, and some real trains are two coupled together.
- They keep to the left, as trains do in Portugal. Which of the parallel tracks they really use is not known.
- The models are our own, after photos: steel with a red front around Lisbon, light grey and yellow around Porto, without the operator's logo. In reality not all lines have the same trains.
- The colours of the lines are ours. The stripe on the roof shows them.
- Accents in station names were put back by hand and checked against OpenStreetMap.
