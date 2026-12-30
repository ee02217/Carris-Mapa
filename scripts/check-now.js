// How far is "estimated now" from where the vehicle really was? Plays recordings
// through the code the app uses, ten frames a second, and compares each vehicle
// drawn with its real position at that moment, known from the positions around it.
// Usage: node scripts/check-now.js data/gtfs.zip data/inspect/live-... [more recordings]
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { EstimatedTrack } from '../core/estimate.js';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { VehicleTrack } from '../core/playback.js';
import { LiveState } from '../server/live.js';
import { readTimetable } from '../server/timetable.js';

const DELAY = 120;
const [zip, ...dirs] = process.argv.slice(2);
const timetable = await readTimetable(zip);
const out = {};
const row = (name) => (out[name] ??= { errors: [], frames: 0, waiting: 0, back: 0, jumps: 0, fastest: 0 });

for (const dir of dirs) {
  const snaps = [];
  for (const f of (await readdir(dir)).filter((n) => /^\d+\.pb$/.test(n)).sort()) {
    snaps.push({ at: parseInt(f, 10) / 1000, feed: decodeVehiclePositions(new Uint8Array(await readFile(join(dir, f)))) });
  }
  const state = new LiveState();
  const vehicles = new Map();
  let cursor = 0;
  let i = 0;
  for (let now = snaps[0].at, step = 0; now <= snaps[snaps.length - 1].at; now += 0.1, step++) {
    for (; i < snaps.length && snaps[i].at <= now; i++) {
      state.ingest(snaps[i].feed, timetable, snaps[i].at);
      for (const { id, legs } of state.snapshot(cursor)) {
        const known = vehicles.has(id);
        if (!known) vehicles.set(id, { guess: new EstimatedTrack(), track: new VehicleTrack({ delay: DELAY }), real: [], drawn: [] });
        const v = vehicles.get(id);
        for (const leg of legs) for (const [t, s, , , , nextS, seconds, wait] of leg.fixes) {
          if (s == null) continue; // only vehicles on their route can be measured
          const shape = timetable.shapes.get(leg.shape).geometry;
          const fix = { mode: 'shape', t, s };
          v.track.push(leg, shape, fix, known ? now : undefined);
          v.guess.push(leg, shape, { ...fix, next: nextS == null ? null : { s: nextS, seconds, wait } });
          v.real.push({ t, s, trip: leg.trip });
        }
      }
      cursor = state.seq;
    }
    for (const v of vehicles.values()) {
      const g = v.guess.at(now);
      if (!g || g.opacity === 0) { v.last = null; continue; }
      const kind = /E$/.test(g.info.line) ? g.info.line : 'buses';
      const o = row(`${kind}, estimated now`);
      o.frames++;
      if (g.waiting) o.waiting++;
      if (v.last && g.mode === 'shape' && v.last.mode === 'shape' && v.last.info.trip === g.info.trip) {
        const d = g.s - v.last.s;
        if (d < -0.01) o.back++;
        if (d > 5) o.jumps++; else o.fastest = Math.max(o.fastest, d * 10);
      }
      v.last = g;
      if (step % 50 === 0) {
        const p = v.track.at(now);
        v.drawn.push({ now, kind, s: g.mode === 'shape' ? g.s : null, trip: g.info.trip, old: p?.mode === 'shape' && p.info.trip === g.info.trip ? p.s : null });
      }
    }
  }
  for (const { real, drawn } of vehicles.values()) {
    let k = 0;
    for (const d of drawn) {
      while (k + 1 < real.length && real[k + 1].t <= d.now) k++;
      const [a, b] = [real[k], real[k + 1]];
      if (!b || a.t > d.now || b.t - a.t > 65 || a.trip !== b.trip || a.trip !== d.trip || b.s < a.s - 30) continue;
      const s = a.s + ((b.s - a.s) * (d.now - a.t)) / (b.t - a.t);
      if (d.s != null) row(`${d.kind}, estimated now`).errors.push(d.s - s);
      if (d.old != null) row(`${d.kind}, ${DELAY} s behind`).errors.push(d.old - s);
    }
  }
}
const q = (list, p) => Math.round(list[Math.min(list.length - 1, Math.floor(list.length * p))]);
console.table(Object.fromEntries(Object.entries(out).filter(([, o]) => o.errors.length).sort().map(([name, o]) => {
  const size = o.errors.map(Math.abs).sort((a, b) => a - b);
  const part = (n) => +((100 * n) / o.frames).toFixed(1);
  return [name, {
    checks: size.length, 'usual error m': q(size, 0.5), '9 in 10 within m': q(size, 0.9),
    'over 50 m ahead %': +((100 * o.errors.filter((e) => e > 50).length) / size.length).toFixed(1),
    ...(o.frames && { 'waiting %': part(o.waiting), 'steps back': o.back, jumps: o.jumps, 'fastest km/h': Math.round(o.fastest * 3.6) }),
  }];
})));
