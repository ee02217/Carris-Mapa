# Hosting recommendation

**Decision, 29 December 2026: the Node server, run at home for stage 1 and kept easy to move.**

**Recommendation: one small Node server, packaged as a container, on a low-cost EU virtual server.**
Cloudflare can sit in front of it for caching and TLS. Prices and limits checked on 29 December 2026.

| | Node on a small server | Cloudflare Worker + Durable Object |
|---|---|---|
| Moving parts | One process does everything | Worker, Durable Object, storage, and a separate daily job |
| Daily timetable | Processed in the same process | Awkward: the timetable is about 160 MB unzipped and a Worker has 128 MB of memory, so it needs streaming in stages or preparing elsewhere (for example a GitHub Action) |
| One poll for all users | A timer that stops when nobody is watching | Works well: one Durable Object does the polling |
| Cost | From about €5.49 a month before VAT (Hetzner CX23) | Possibly free at low traffic. The free plan allows 10 ms of CPU per request and 100,000 requests a day. The paid plan is the realistic one for the timetable work |
| Traffic spikes | One machine, but live data is identical for everyone, so a cache in front absorbs most of it | Scales by itself |
| Upkeep | You own system updates and restarts | None |
| Running it locally | The same command as production | Needs Cloudflare's local emulator |

## Why Node

The timetable is the deciding factor. It is the largest job, it runs daily, and it does not fit comfortably in a Worker.
A single process is also easier to follow, debug and change.

## How much one server carries

However many people watch, the server asks Carris once every 5 seconds and STCP once every 10, and nobody when nobody is watching, unless it [saves travel times](running.md#saving-real-travel-times).

Measured again on 30 December 2026, from about 10:15, with about 420 Lisbon and 200 Porto vehicles running. The version before the metros, ferries, trip planning,
on-time marks and historic trams ran beside the version with them, in one cloud container that also ran the simulated pages.
Repeat it with `node scripts/load.js 2000`, and add `45 http://localhost:8080 /api/porto` for Porto. These are averages, with the lowest and highest run in brackets:

| 2,000 open pages | Lisbon, before | Lisbon, now | Porto, before | Porto, now |
|---|---|---|---|---|
| Processor, of one core | 11% (8 to 15) | 12% (11 to 13) | 7% (7 to 7) | 8% (8 to 9) |
| Slowest 1% of live answers | 2.3 ms (1.9 to 2.6) | 2.2 ms (1.7 to 2.7) | 1.9 ms (1.5 to 2.3) | 2.8 ms (1.7 to 3.5) |
| Data for a page left open, a minute | 38 KB (33 to 42) | 41 KB (33 to 49) | 8 KB (5 to 11) | 9 KB (7 to 11) |

There were four runs for Lisbon and three for Porto. The answer times for Lisbon come from the last two: in the first two the test script itself was too slow, which is now repaired.
Differences this small are within what changes from run to run, because Carris sends its positions in bursts.

Memory is about 270 MB with both cities, metros, trains, ferries and trams, and 400 to 550 MB with Carris Metropolitana, most of it while the timetables are read. The daily timetable takes about 10 seconds to read, and holds up other answers for at most about 0.1 s.
The timetable for planning trips holds them up for just under 0.1 s, once every ten minutes and only when somebody plans a trip.

**Carris Metropolitana is on unless a visitor switches it off.** Measured on 31 December 2026, from about 09:10, with 845 of its buses running, in a cloud browser at phone size:

| | Switched off | On |
|---|---|---|
| First visit, our part only | 0.6 MB | 1.7 MB |
| Data for a page left open, a minute | 53 KB | 130 KB |
| Open pages for each 10 Mbit/s of upload, without Cloudflare's cache | about 1,400 | about 560 |
| First live buses, with the phone conditions below, three visits | 2.2 to 3.3 s | 2.1 to 2.4 s |
| First buses of Carris Metropolitana | | 4.7 to 5.3 s |

It loads after Carris, so it does not hold up the first buses. A later visit the same day loads about 1 MB less, as the browser keeps its routes and stops.
The server downloads 150 MB for it once a day, and reads it in about 18 seconds without holding up answers for more than about 0.05 s.
With 1,000 simulated pages, all with these buses on, it used 4% of one core and 412 MB.
The server asks for their positions every 15 seconds while anybody has Lisbon open, about 160 KB each before any compression, so up to roughly 0.9 GB of download on a day when somebody always has.

**Your upload speed is the limit, not the computer.** Without Cloudflare's cache, and measured before Carris Metropolitana was added:

- Each 10 Mbit/s of upload carries roughly 1,500 open Lisbon pages, with nothing to spare, counting on the busiest run.
- A first visit to Lisbon needs about 730 KB, of which about 490 KB is the program. It was 680 KB before the new features. Each 10 Mbit/s carries roughly 100 first visits a minute. Porto needs about 660 KB.
- The more realistic map adds about 460 KB to a first visit to Lisbon and 250 KB to Porto, after the first live vehicles. Who has it switched off, or a slow device, downloads none of it. So each 10 Mbit/s carries roughly 60 first visits a minute instead of 100, without Cloudflare's cache.
- Counting who is here takes one tiny answer a minute from each open page, which Cloudflare cannot give for us. With 2,000 open pages that is about 33 a second, or roughly 0.1 Mbit/s.
- The first search for a place adds up to 350 KB, and planning a trip up to 60 KB.

## On a phone

Measured the same day in a cloud browser at 375 px. **It has no real graphics chip, so it is not an iPhone.** It can compare two versions, but not say how smooth a phone is.

Time until the first live vehicles are on the map, on a first visit, with the processor slowed four times and a 10 Mbit/s connection with 80 ms of delay. Four visits each:

| | Before the new features | With them | Now |
|---|---|---|---|
| Lisbon | 3.3 s | 4.4 s | 3.5 s |
| Porto | 3.0 s | 4.1 s | 3.4 s |

The new features had made it about a second slower. Now the page names all its code at the start, so the browser need not find it file by file, and live vehicles load before the metros, ferries and trams.

With the browser protections and visitor limit of PR 18, merged in the meantime, it was 3.8 s in Lisbon and 3.7 s in Porto (two visits each). The server test for Lisbon stayed at 13% of one core, with 2.1 ms for the slowest 1% of live answers.

Smoothness is about the same. While the map moves, both versions managed 4 to 8 frames a second here, because the processor has to do the work of the graphics chip.
Working out where to draw everything takes up to 0.8 ms per picture, against 0.3 ms before, of the 45 ms there is for each.

## Letting Cloudflare answer for us

Live answers are the same for everybody, so Cloudflare can hold each for 2 seconds. In a simulation of such a cache,
2,000 open pages caused 42 requests to our server in half a minute instead of over 10,000, and 0.3 MB of upload in all.
This is a simulation, not yet a test with Cloudflare itself.

It needs one Cache Rule, because Cloudflare does not keep JSON or `.mjs` files by default. In the Cloudflare dashboard, open the domain, then Caching, Cache Rules, Create rule:

| Setting | Value |
|---|---|
| When | Hostname equals your address |
| Cache eligibility | Eligible for cache |
| Edge TTL | Use cache-control header if present, bypass cache if not |
| Browser TTL | Respect origin |

The server says in each answer how long it may be kept: code for good (its address changes with every update), timetable data a day, a stop 5 seconds, live data 2 seconds, and the page itself and the visitor count not at all.

Then check that live data is not held for too long. Cloudflare does not document whether its free plan honours times this short:

```sh
curl -sD - "https://YOUR-ADDRESS/api/live?after=" | head -c 700; sleep 10; curl -sD - "https://YOUR-ADDRESS/api/live?after=" | head -c 700
```

`cf-cache-status` should say something other than `DYNAMIC`, and the number after `"now":` must be about 10 higher the second time.
If it is not, add `and not URI Path contains "/live" and not URI Path contains "/stop/"` to the rule. The rest is still kept, and only live answers come from home.

## When to choose Cloudflare instead

If you do not want to look after a server at all, or expect sudden large audiences.

## Cost of changing our minds

Low. Decoding, shape snapping and playback in `core/` use no Node-only features, except the zip reader in
`core/gtfs-static.js`. A later move would replace the server file and the daily job, not the movement code.

## Assumptions

- One region is enough, because the audience is in or near Lisbon.
- The timetable size comes from the Mobility Database listing for the Carris v2.11 feed, not from our own download.

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/index.md),
[Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing),
[Hetzner prices](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/),
[Cloudflare default caching](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/),
[Cache Rules settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/),
[Mobility Database, Carris](https://mobilitydatabase.org/feeds/mdb-2929).
