// How good are the arrival estimates? For every real position in a recording it
// makes the estimate the app would have shown, then compares it with when the
// vehicle really passed the stop.
// Usage: node scripts/check-estimates.js data/gtfs.zip data/inspect/live-... [more recordings]
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { LiveState, runSeconds } from '../server/live.js';
import { readTimetable } from '../server/timetable.js';

const [zip, ...dirs] = process.argv.slice(2);
const timetable = await readTimetable(zip);
const legs = new Map();
for (const dir of dirs) {
  const state = new LiveState();
  for (const file of (await readdir(dir)).filter((f) => /^\d+\.pb$/.test(f)).sort()) {
    const now = parseInt(file, 10) / 1000;
    state.ingest(decodeVehiclePositions(new Uint8Array(await readFile(join(dir, file)))), timetable, now);
    for (const v of state.vehicles.values()) {
      for (const leg of v.legs) {
        const key = `${dir}|${v.id}|${leg.trip}`;
        if (!legs.has(key)) legs.set(key, { leg, fixes: new Map() });
        const { fixes } = legs.get(key);
        for (const f of leg.fixes) if (f.s != null && !fixes.has(f.t)) fixes.set(f.t, { ...f, seenAt: now, pace: state.pace.of(leg.line) });
      }
    }
  }
}

const BANDS = [[120, 'under 2 min'], [300, '2 to 5 min'], [600, '5 to 10 min'], [1200, '10 to 20 min'], [Infinity, 'over 20 min']];
const errors = new Map(BANDS.map(([, name]) => [name, []]));
for (const { leg, fixes } of legs.values()) {
  const at = leg.pattern?.at;
  if (!at) continue;
  const list = [...fixes.values()].sort((a, b) => a.t - b.t);
  for (let i = 1; i < at.length; i++) {
    const k = list.findIndex((f) => f.s >= at[i]);
    if (k < 1 || list[k].t - list[k - 1].t > 120) continue; // passing time not known well enough
    const [a, b] = [list[k - 1], list[k]];
    const real = a.t + ((b.t - a.t) * (at[i] - a.s)) / (b.s - a.s);
    for (const f of list.slice(0, k)) {
      if (f.s >= at[i] - 15 || f.seenAt >= real) continue;
      const run = runSeconds(timetable, leg, f, i, f.t);
      if (run != null) errors.get(BANDS.find(([limit]) => real - f.seenAt < limit)[1]).push(f.t + run * f.pace - real);
    }
  }
}
const q = (list, p) => Math.round(list[Math.min(list.length - 1, Math.floor(list.length * p))]);
console.table(Object.fromEntries([...errors].filter(([, e]) => e.length).map(([name, e]) => {
  const signed = [...e].sort((a, b) => a - b);
  const size = e.map(Math.abs).sort((a, b) => a - b);
  return [name, { estimates: e.length, 'usual error s': q(size, 0.5), '9 in 10 within s': q(size, 0.9), 'middle early(-) or late(+) s': q(signed, 0.5) }];
})));
