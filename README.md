# Carris Mapa

A live 3D map of Carris city buses and trams in Lisbon.
**Stage 1:** lines 28E, 15E and 736, to prove that movement is smooth and honest.

| Phone | Desktop |
|---|---|
| ![Live map at 375 px](docs/images/live375.jpg) | ![Live map at 1280 px](docs/images/live1280.jpg) |

## Run

Needs Node 22 or later.

```sh
git clone https://github.com/ee02217/Carris-Mapa.git
cd Carris-Mapa
npm install
npm start
```

- Live map: http://localhost:8080
- Demo with simulated vehicles, clearly labelled: http://localhost:8080/?demo=1

The first start downloads the timetable (about 50 MB), so give it a minute. After that it refreshes daily.
On a new visit, vehicles stand still for up to a minute or so until each has sent a second position.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Web port |
| `LINES_SHOWN` | `28E,15E,736` | Lines the server follows. `all` works in the server, but the page is only tested with these three |
| `DATA_DIR` | `./data` | Where the timetable is kept |

## Run it all the time at home

With Docker, which restarts it after a crash or reboot:

```sh
docker build -t carris-mapa .
docker run -d --name carris-mapa --restart unless-stopped -p 8080:8080 -v carris-data:/app/data carris-mapa
```

The same two commands work on a paid server later. See `docs/hosting.md`.

## Check

```sh
npm test                                    # decoding, snapping, loops, playback, server
npm run inspect -- --minutes 10 --every 3   # measures the real feeds
node scripts/replay.js data/inspect/gtfs.zip data/inspect/live-<number>   # measures movement on that recording
```

## How movement works

1. The server polls Carris every 5 seconds for everybody, and only while someone has the page open.
2. Each GPS position is snapped to the trip's path. Where a path doubles back, several answers are kept until movement settles it.
3. The page plays movement 120 seconds behind real time, between two positions that were both really received. It never guesses ahead: with no newer position, the vehicle waits.
4. More than 75 m from its path, a vehicle is shown at its raw GPS position.
5. Data older than 2 minutes fades. After 5 minutes the vehicle is removed.

Measurements behind these numbers are in `docs/feed-findings.md`.

## Layout

| Path | Purpose |
|---|---|
| `core/` | Feed decoding, timetable reading, snapping and playback. Shared by server and page |
| `server/` | Daily timetable, shared live poll, web server |
| `web/` | The page: MapLibre map and one instanced WebGL2 layer for all vehicles |
| `demo/shapes.json` | Real paths of the three lines, used by demo mode |
| `scripts/` | Feed measurement, movement replay, demo path extraction |

## Credits

The idea comes from [metropolitano.pt](https://metropolitano.pt), a live 3D map of the Lisbon metro by Jose Maria Martins
([source](https://github.com/Jose-Maria-Martins/metrolisboa)). This project is a separate implementation and uses none of its code.

Transit data: Carris. Map data: OpenStreetMap contributors. Tiles: OpenFreeMap, using the OpenMapTiles schema.
Vehicle models are original. This is not an official Carris product.
