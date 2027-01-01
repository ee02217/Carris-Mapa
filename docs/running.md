# Running Olá Bus

The quick start is in the [README](../README.md#run-your-own). This page has the settings, running it all the time, and the checks.

## Settings

Set these as environment variables, such as `PORT=3000 npm start`.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Web port |
| `CITIES` | `lisboa,porto` | Cities to serve. Lisbon alone needs less memory |
| `METROPOLITANA` | on | `off` leaves out Carris Metropolitana, its switch and its 150 MB daily download |
| `COLLECT` | off | `on` saves how long vehicles really take between stops, all day, also when nobody has the map open. See [below](#saving-real-travel-times) |
| `LINES_SHOWN` | `all` | Lines to follow, such as `28E,15E` |
| `DEMO_VEHICLES` | `400` | Vehicles in demo mode |
| `DATA_DIR` | `./data` | Where the timetables, the totals of visits and opened lines, and the notices are kept |
| `METRO_LISBOA_KEY`, `METRO_LISBOA_SECRET` | none | The key of the Lisbon metro's own service: its waiting times place the trains, and its messages show. Without it the metro goes by timetable. See [notices.md](notices.md#the-lisbon-metros-own-service) |

## Run it all the time at home

With Docker, which restarts it after a crash or reboot:

```sh
docker build -t ola-bus .
docker run -d --name ola-bus --restart unless-stopped -p 8080:8080 -v ola-bus-data:/app/data ola-bus
```

If it already runs under its earlier name, first remove that with `docker rm -f carris-mapa`. The timetables then download again by themselves.

The volume `ola-bus-data` also holds the totals of visits and opened lines and the saved travel times, so keep it when you update.

Open to the internet? Use the stricter command and the checklist in [security.md](security.md).

The same two commands work on a paid server later. See [hosting.md](hosting.md), which also covers how many people one server takes and the Cloudflare cache.

## Saving real travel times

With `-e COLLECT=on` in the `docker run` command, the server saves how long every bus and tram takes from stop to stop, to improve the arrival estimates and to show later where buses are slowed down.
It works for Carris, Carris Metropolitana and STCP's buses, the ones that send positions. The estimates use only what was driven in about the last hour or two, see [travel-times.md](travel-times.md). Usual times by hour and kind of day come later, once the saved times prove better.

| | Carris | Carris Metropolitana | STCP |
|---|---|---|---|
| Asks for positions, with nobody watching | every 20 s | every 30 s | every 45 s |
| Requests a day | 3,700 | 2,500 | 1,600 |
| Download a day | 150 MB | 360 MB | 300 MB |

It rests from 01:30 to 05:00, unless somebody has the map open. These are the least frequent requests that still catch nearly every position.
On the disk it is about 50 MB for the current day and 15 MB for each day before, so just under 1 GB for the 60 days it keeps. These are estimates, from five minutes on the morning of 31 December 2026.

To see that it works, open `/api/health`, `/api/cm/health` and `/api/porto/health`: `travel` gives the days and megabytes saved, the stretches written since the last start, and `error`, which should be `null`.
The files are in the data folder, under `travel`, `cm/travel` and `porto/travel`, one a day. What is in them: [how-it-works.md](how-it-works.md#real-travel-times).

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

`/?line=28E` opens a line and `/?stop=2110` opens a stop. For Carris Metropolitana put `cm:` before the number, such as `/?line=cm:4600`, and for CP `train:` before the line, such as `/?line=train:Sintra`. Fertagus is `/?line=fertagus:Fertagus`. `/porto` takes the same. Add `lang=en` or `lang=pt` to choose the language.
