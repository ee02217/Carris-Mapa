# Olá Bus

Live buses in Lisbon and Porto, and Lisbon's trams, on a 3D map. Both metros, the Tagus ferries and Porto's historic trams are there too, by timetable.
In Lisbon, all Carris city lines move live, except the funiculars and the Santa Justa lift.

In Porto, `/porto` shows every STCP bus the same way. What its feeds contain is in `docs/porto-findings.md`.

- Search for a place, street, stop or line. Press **Go here** (**Ir para aqui**) on any of them, or on any point of the map, for up to three ways to get there from where you are or from a point you choose.
- On a phone, press **See on map**, or swipe any panel down, to fold it and see the map.
- Each way shows when to leave, its steps, its route on the map and the next vehicle coming to your stop, live. Metro and ferries included, by timetable.
- Both metros, with their lines, stations and trains. **Trains are shown where the timetable puts them, not live**, because neither metro publishes train positions. The page says so. See `docs/metro-findings.md`.
- The Transtejo Soflusa ferries in Lisbon, in the same way: **by timetable, not live**. See `docs/ferry-findings.md`.
- Porto's historic trams 1, 18 and 22: **by timetable, not live**. STCP leaves them out of its data, so their times are copied by hand from its website into `server/trams/porto.json`. **Check them when STCP changes its times**, first in late March 2027. See `docs/porto-trams.md`.
- Filter by trams, buses, metro or ferries, or search for a line or stop. A line shows its route and stops.
- Tap a stop for its lines, the vehicles heading there with estimated arrival, and the next timetabled departures.
- Lisbon's buses and trams say whether they are on time, late or early, on their card, beside arrivals and in a line's list. On the map, a red `+8` above the line number means 8 minutes late.
- Vehicles are shown at an estimate of where they are now. A switch shows real GPS positions instead, 2 minutes behind.
- Tap a vehicle for its planned route, destination, last stop, last GPS position and data age. Follow it, or ride along.
- Find the stops nearest to you, and save stops with the star. Your location never leaves the browser, and neither do your searches.
- A line lists its vehicles by direction, and says when several are off the planned route.
- The information button in the search bar says why the project exists, what it uses and what inspired it.
- Day and night maps that change at the real sunrise and sunset of the city, also while the page is open. The ☾ or ☀ button overrides that until the next sunrise or sunset.
- Portuguese and English.
- `/?line=28E` and `/?stop=2110` open a line or a stop directly.

| Phone | Desktop |
|---|---|
| ![Live map at 375 px](docs/images/live375.jpg) | ![Live map at 1280 px](docs/images/live1280.jpg) |

## Run

Needs Node 22 or later.

```sh
git clone https://github.com/ee02217/ola-bus.git
cd ola-bus
npm install
npm start
```

- Live map: http://localhost:8080
- Porto: http://localhost:8080/porto
- Demo with simulated vehicles, clearly labelled: http://localhost:8080/?demo=1 and http://localhost:8080/porto?demo=1

The first start downloads the timetables (about 50 MB for Lisbon and 6 MB for Porto), so give it a minute. After that it refreshes daily.
On a new visit, vehicles stand still for up to a minute or so until each has sent a second position.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Web port |
| `CITIES` | `lisboa,porto` | Cities to serve. Lisbon alone needs less memory |
| `LINES_SHOWN` | `all` | Lines to follow, such as `28E,15E` |
| `DEMO_VEHICLES` | `400` | Vehicles in demo mode |
| `DATA_DIR` | `./data` | Where the timetable is kept |

## Run it all the time at home

With Docker, which restarts it after a crash or reboot:

```sh
docker build -t ola-bus .
docker run -d --name ola-bus --restart unless-stopped -p 8080:8080 -v ola-bus-data:/app/data ola-bus
```

If it already runs under its earlier name, first remove that with `docker rm -f carris-mapa`. The timetables then download again by themselves.

The same two commands work on a paid server later. See `docs/hosting.md`.

## Check

```sh
npm test                                    # decoding, snapping, loops, playback, server
npm run inspect -- --minutes 10 --every 3   # measures the real feeds
node scripts/load.js 300                  # simulates 300 open pages against your own running server
node scripts/replay.js data/gtfs.zip data/inspect/live-<number>            # measures movement on that recording
node scripts/check-now.js data/gtfs.zip data/inspect/live-<number>         # measures "estimated now" against the real positions
node scripts/check-estimates.js data/gtfs.zip data/inspect/live-<number>   # measures the arrival estimates
node scripts/check-delays.js data/gtfs.zip data/inspect/live-<number>      # how many vehicles are late, and how many we can tell
```

For Porto, `node scripts/record-porto.js 10` makes the recording, `AHEAD=2` goes before the `check-now.js` command, and the timetable is `data/porto/gtfs.zip`.

## How movement works

1. The server polls Carris every 5 seconds and STCP every 10, for everybody, and only while someone has the page open.
2. Each GPS position is snapped to the trip's path. Where a path doubles back, several answers are kept until movement settles it.
3. **Estimated now**, the usual view: from its last GPS position, a vehicle drives on at the pace of its timetable, but only to the next stop. There it waits until GPS confirms it has moved on. In Porto it may go two stops, because positions come only once a minute. Corrections make it wait or catch up, never drive backwards.
4. **GPS, 2 min behind**, the other view: movement is played 120 seconds late, between two positions that were both really received. Nothing is guessed.
5. More than 75 m from its path, a vehicle is shown at its raw GPS position.
6. Data older than 2 minutes fades. After 5 minutes the vehicle is removed.

## How arrival estimates work

From the last GPS position, the vehicle is assumed to need the time its own timetable allows up to the stop,
corrected by how fast vehicles have really been going on that line in about the last 20 minutes.
This correction needs trips that are in the published timetable, so for now it does nothing in Porto.
The page marks them as estimates, gives the age of the GPS position, and keeps them apart from timetabled departures.

Measurements behind these numbers are in `docs/feed-findings.md`.

## On time, late or early

The server compares the time of the last GPS position with when that trip's timetable puts the vehicle at the same place, interpolating between stops.
On time is from 1 minute early to 5 minutes late, rounded to whole minutes. Nothing is shown, rather than a guess, when:

- the trip is not in the published timetable, or does not run today
- the vehicle is off its route, or waiting to leave
- it would be more than an hour off, which means it is really running another trip
- most vehicles do not follow the published timetable, as in Porto for now. It appears there by itself once they do

The metros and ferries are drawn from the timetable, so they carry no such mark. In the demo it is made up, and says so.

## How trips are planned

The page does it, not the server, so neither the start nor the destination is sent anywhere. The server only sends the timetable
of the next five hours, about 60 KB, the same for everybody and cached for ten minutes. After you choose a way, the page asks for the vehicles coming to the stop
where you get on, as when you tap a stop.

- `core/planner.js` finds the earliest arrival with one, two, three and four vehicles, and a second time with little walking. It shows the most sensible of these, with a penalty of six minutes for each change.
- Times are from the published timetable. In Porto the page warns when the buses on the road do not follow it. Without a timetable for today, it says so and suggests nothing.
- Walking is a straight line plus 30%, at 1.2 m/s. The page has no street map to walk by, so hills and detours are not known. It never walks across the Tagus.
- Places and streets come from OpenStreetMap, in `web/places-<city>.json`, downloaded at the first search (about 350 KB for Lisbon). House numbers are not included. Refresh them with `node scripts/make-places.js`.

## When something fails

- **Carris is down, or keeps sending old positions:** the page says so, and vehicles fade as their data ages. Stops, routes and timetabled departures keep working. One failed download changes nothing, because two minutes of movement are still to be shown. The server asks less and less often until Carris answers.
- **A new timetable is broken:** the last good one stays in use, and the download is tried again every hour.
- **The browser has no WebGL 2:** the page says what to turn on.
- **The base map is down:** vehicles, routes and stops are shown on a plain background.

## Layout

| Path | Purpose |
|---|---|
| `server/tracks/` | The metro and Porto tram tracks between stations, from OpenStreetMap, made by `scripts/make-tracks.js` |
| `server/trams/` | Stops and times of the Porto trams, copied by hand |
| `core/` | Feed decoding, timetable reading, snapping and playback. Shared by server and page where needed |
| `server/` | Daily timetable, shared live poll, web server |
| `web/` | The page: MapLibre map and one instanced WebGL2 layer for all vehicles |
| `demo/` | Three real lines per city, so the demo works even when the feeds cannot be reached |
| `scripts/` | Feed measurement, movement replay, estimate check, demo data |

To change the words of the information panel, edit `web/about.js`.

## Credits

The idea comes from [metropolitano.pt](https://metropolitano.pt), a live 3D map of the Lisbon metro by Jose Maria Martins
([source](https://github.com/Jose-Maria-Martins/metrolisboa)). This project is a separate implementation and uses none of its code.

Transit data:

- Lisbon: [Carris](https://www.carris.pt), and [Metropolitano de Lisboa](https://www.metrolisboa.pt/dados-abertos/) (timetable, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). If the metro's site does not answer, the server takes the copy kept by the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/tld-716).
- Tagus ferries: [Transtejo Soflusa](https://ttsl.pt) (timetable, no licence stated in the file). If its server does not answer, the server takes the copy kept by the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-2921).
- Porto: [STCP](https://dadosabertos.cm-porto.pt/dataset/horarios-paragens-e-rotas-stcp) through Porto Digital (CC0), and [Metro do Porto](https://www.metrodoporto.pt/pages/337) (timetable, no licence stated on its page). The trams: times and stops from the [STCP website](https://stcp.pt/pt/linhas), copied by hand.

Metro and tram tracks, in `server/tracks/`: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).

Map data: OpenStreetMap contributors. Tiles: OpenFreeMap, using the OpenMapTiles schema.
Vehicle models are original. This is not an official product of Carris, STCP, Transtejo Soflusa or either metro.

## Licence

The code is under the [MIT licence](LICENSE): use it freely, and keep the copyright notice in copies.
It does not cover the transit data, including the copies in `demo/`, the metro tracks in `server/tracks/`, the places in `web/places-*.json` (OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/)), or the map data and style, which have their own terms.
