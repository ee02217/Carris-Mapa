# Running Olá Bus

The quick start is in the [README](../README.md#run-your-own). This page has the settings, running it all the time, and the checks.

## Settings

Set these as environment variables, such as `PORT=3000 npm start`.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Web port |
| `CITIES` | `lisboa,porto` | Cities to serve. Lisbon alone needs less memory |
| `METROPOLITANA` | on | `off` leaves out Carris Metropolitana, its button and its 150 MB daily download |
| `LINES_SHOWN` | `all` | Lines to follow, such as `28E,15E` |
| `DEMO_VEHICLES` | `400` | Vehicles in demo mode |
| `DATA_DIR` | `./data` | Where the timetables, the total of visits and the notices are kept |
| `METRO_LISBOA_KEY`, `METRO_LISBOA_SECRET` | none | The key of the Lisbon metro's own service: its waiting times place the trains, and its messages show. Without it the metro goes by timetable. See [notices.md](notices.md#the-lisbon-metros-own-service) |

## Run it all the time at home

With Docker, which restarts it after a crash or reboot:

```sh
docker build -t ola-bus .
docker run -d --name ola-bus --restart unless-stopped -p 8080:8080 -v ola-bus-data:/app/data ola-bus
```

If it already runs under its earlier name, first remove that with `docker rm -f carris-mapa`. The timetables then download again by themselves.

The volume `ola-bus-data` also holds the total of visits, so keep it when you update.

Open to the internet? Use the stricter command and the checklist in [security.md](security.md).

The same two commands work on a paid server later. See [hosting.md](hosting.md), which also covers how many people one server takes and the Cloudflare cache.

## On a strike day

Switch on a notice, such as `docker exec ola-bus node scripts/notice.js on ferries --until 23:59`. See [notices.md](notices.md).

## New stations

The tracks of CP and the metros are kept in the repository. When a stretch opens, make them again: see [cp-findings.md](cp-findings.md#tracks) and [metro-findings.md](metro-findings.md#tracks). Until then it is drawn straight.

## Porto's tram times

STCP leaves its trams out of its data, so their times are copied by hand from its website into `server/trams/porto.json`.
**Check them when STCP changes its times**, first in late March 2027. See [porto-trams.md](porto-trams.md).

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

For Carris Metropolitana, `node scripts/record-cm.js 10` makes the recording, `SOURCE=cm` goes before each command, and the timetable is `data/cm/gtfs.zip`.

## Opening a line or a stop directly

`/?line=28E` opens a line and `/?stop=2110` opens a stop. For Carris Metropolitana put `cm:` before the number, such as `/?line=cm:4600`, and for CP `train:` before the line, such as `/?line=train:Sintra`. `/porto` takes the same. Add `lang=en` or `lang=pt` to choose the language.
