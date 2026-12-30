// Proof of movement: plays recorded live snapshots through the same server and
// playback code the app uses, ten frames a second, and measures what is drawn.
// Usage: node scripts/replay.js data/inspect/gtfs.zip data/inspect/live-... [delay ...]
// Trams are listed by line and buses together.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { VehicleTrack } from '../core/playback.js';
import { toMetres } from '../core/shape.js';
import { LiveState } from '../server/live.js';
import { readTimetable } from '../server/timetable.js';

const [zip, dir, ...delays] = process.argv.slice(2);
const timetable = await readTimetable(zip);
const files = (await readdir(dir)).filter((f) => /^\d+\.pb$/.test(f)).sort();
const snaps = await Promise.all(files.map(async (f) => ({ at: parseInt(f, 10) / 1000, feed: decodeVehiclePositions(new Uint8Array(await readFile(join(dir, f)))) })));

for (const delay of (delays.length ? delays : ['120']).map(Number)) {
  const state = new LiveState();
  const tracks = new Map();
  const out = {};
  let i = 0;
  const end = snaps[snaps.length - 1].at;
  for (let now = snaps[0].at; now <= end; now += 0.1) {
    while (i < snaps.length && snaps[i].at <= now) {
      state.ingest(snaps[i].feed, timetable, snaps[i].at);
      for (const v of state.snapshot()) {
        const fresh = !tracks.has(v.id);
        if (fresh) tracks.set(v.id, { track: new VehicleTrack({ delay }), previous: null });
        for (const leg of v.legs) for (const [t, s, lat, lon] of leg.fixes) {
          const [x, y] = toMetres(lat, lon);
          tracks.get(v.id).track.push(leg, timetable.shapes.get(leg.shape)?.geometry ?? null, { mode: s == null ? 'raw' : 'shape', t, s, x, y }, fresh ? undefined : now);
        }
      }
      i++;
    }
    for (const [id, v] of tracks) {
      const p = v.track.at(now);
      const o = (out[/E$/.test(p.info.line) ? p.info.line : 'buses'] ??= { vehicles: new Set(), frames: 0, fixes: 0, waiting: 0, heldBack: 0, raw: 0, jumps: 0, biggestStep: 0, reversed: 0, metres: 0 });
      if (p.opacity === 0) { tracks.delete(id); continue; } // the app removes it too, and starts afresh
      // Count only once playback has two real fixes to move between.
      if (now - delay < v.track.legs[0].track.fixes[0].p) { v.previous = null; continue; }
      o.vehicles.add(id);
      o.frames++;
      if (p.waiting) { o.waiting++; v.waited = (v.waited ?? 0) + 1; }
      else if (v.waited) {
        // Was it parked, or did we hold back a vehicle that was really moving?
        const [a, b] = v.track.legs.at(-1).track.fixes.slice(-2);
        if (b && Math.hypot(b.x - a.x, b.y - a.y) > 30) o.heldBack += v.waited;
        v.waited = 0;
      }
      if (p.mode === 'raw') o.raw++;
      const q = v.previous;
      if (q) {
        const step = Math.hypot(p.x - q.x, p.y - q.y);
        o.metres += step;
        o.biggestStep = Math.max(o.biggestStep, step);
        if (step > 4) o.jumps++; // 40 m/s: nothing real moves like that
        if (p.mode === 'shape' && q.mode === 'shape' && p.info === q.info && p.s < q.s - 0.01) o.reversed++;
      }
      v.previous = p;
    }
  }
  console.log(`\nDelay ${delay} s, ${((end - snaps[0].at) / 60).toFixed(1)} min recorded`);
  console.table(Object.fromEntries(Object.entries(out).map(([line, o]) => [line, {
    vehicles: o.vehicles.size, frames: o.frames, 'km driven': +(o.metres / 1000).toFixed(1),
    'waiting %': +((100 * o.waiting) / o.frames).toFixed(1), 'waiting while moving %': +((100 * o.heldBack) / o.frames).toFixed(1), 'raw GPS %': +((100 * o.raw) / o.frames).toFixed(1),
    jumps: o.jumps, 'biggest step m': +o.biggestStep.toFixed(2), 'reversing %': +((100 * o.reversed) / o.frames).toFixed(2),
  }])));
}
