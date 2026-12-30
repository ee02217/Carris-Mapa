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

However many people watch, the server asks Carris once every 5 seconds and STCP once every 10, and nobody when nobody is watching.

Measured on 30 December 2026, about 08:40, with 430 to 450 Lisbon vehicles running, in a cloud container that also ran the simulated pages.
Repeat it with `node scripts/load.js 2000`. One short run of each, so treat the figures as a guide.

| Open pages | Processor, before | Processor, now | Slowest 1% of live answers, before | Now |
|---|---|---|---|---|
| 300 | 6.4% of one core | 3.3% | 4.4 ms | 2.3 ms |
| 2,000 | 34% of one core | 11% | 3.9 s | 7 ms |

Memory is about 200 MB with both cities. The daily timetable takes about 10 seconds to read, and holds up other answers for at most about 0.1 s.

**Your upload speed is the limit, not the computer.** Without Cloudflare's cache:

- An open Lisbon page needs about 48 KB a minute, and a Porto page about 10 KB. Each 10 Mbit/s of upload carries roughly 1,500 open Lisbon pages, with nothing to spare.
- A first visit to Lisbon needs about 670 KB, of which 460 KB is the program. Each 10 Mbit/s carries roughly 110 first visits a minute.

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

The server says in each answer how long it may be kept: code for good (its address changes with every update), timetable data a day, a stop 5 seconds, live data 2 seconds, and the page itself not at all.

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
