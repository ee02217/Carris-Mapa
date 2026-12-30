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

Measured on 29 December 2026 in a cloud container, late in the evening with about 95 vehicles running:
300 simulated open pages plus 5 new visitors a second used about 10% of one processor core and 260 MB of memory.
The slowest answer took 53 ms. In the morning rush, with 400 vehicles, the same test had a slowest answer of 47 ms. At home, your upload speed will be the limit long before the computer is.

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
[Mobility Database, Carris](https://mobilitydatabase.org/feeds/mdb-2929).
