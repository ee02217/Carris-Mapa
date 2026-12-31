// How good are the arrival estimates? For every real position in a recording it
// makes the estimate the app would have shown, then compares it with when the
// vehicle really passed the stop. Grouped by the minutes the app would have shown,
// because that is all a passenger can go by.
// STRETCHES=off before the command leaves out what the last vehicles took from stop to stop.
// Usage: node scripts/check-estimates.js data/gtfs.zip data/inspect/live-... [more recordings]
import { LiveState, arrival, waitAtStart } from '../server/live.js';
import { readTimetable } from '../server/timetable.js';
import { READING, SPACING, readRecording } from './recording.js';

const [zip, ...dirs] = process.argv.slice(2);
const stretches = process.env.STRETCHES !== 'off';
const timetable = await readTimetable(zip, READING);
// An estimate counts only if the recording goes on this long after it. Otherwise the vehicles
// that turned out late would be missing from the long estimates, and those would look too good.
const LATER = 600;
const BANDS = [[120, 'under 2 min'], [300, '2 to 5 min'], [600, '5 to 10 min'], [900, '10 to 15 min'], [1200, '15 to 20 min'], [1800, '20 to 30 min'], [2700, '30 to 45 min'], [Infinity, 'over 45 min']];
const groups = new Map(['on the way', 'waiting to leave', 'at the first stop, trip not in the timetable'].map((g) => [g, new Map(BANDS.map(([, name]) => [name, []]))]));

for (const dir of dirs) {
  const state = new LiveState({ spacing: SPACING });
  const legs = new Map();
  let end = 0;
  for (const { at: now, feed } of await readRecording(dir)) {
    end = now;
    state.ingest(feed, timetable, now);
    for (const v of state.vehicles.values()) {
      for (const leg of v.legs) {
        const key = `${v.id}|${leg.trip}`;
        if (!legs.has(key)) legs.set(key, { leg, fixes: new Map() });
        const { fixes } = legs.get(key);
        for (const f of leg.fixes) {
          if (f.s == null || fixes.has(f.t)) continue;
          // Right away, because what is known of the streets changes with every vehicle.
          const eta = leg.pattern?.at?.map((s, i) => (i && s > f.s ? arrival(timetable, leg, f, i, state.pace.of(leg.line), stretches ? state.stretches : null) : null));
          fixes.set(f.t, { ...f, seenAt: now, eta });
        }
      }
    }
  }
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
        const eta = f.eta?.[i] ?? null;
        if (eta == null || eta + LATER > end) continue;
        const group = f.s >= at[0] + 60 ? 'on the way' : leg.first == null ? 'at the first stop, trip not in the timetable' : waitAtStart(timetable, leg, f) > 0 ? 'waiting to leave' : 'on the way';
        groups.get(group).get(BANDS.find(([limit]) => eta - f.seenAt < limit)[1]).push(eta - real);
      }
    }
  }
}
const q = (list, p) => Math.round(list[Math.min(list.length - 1, Math.floor(list.length * p))]);
for (const [group, errors] of groups) {
  console.log(`\n${group}`);
  console.table(Object.fromEntries([...errors].filter(([, e]) => e.length).map(([name, e]) => {
    const signed = Float64Array.from(e).sort();
    const size = Float64Array.from(e, Math.abs).sort();
    return [name, { estimates: e.length, 'usual error s': q(size, 0.5), '8 in 10 within s': q(size, 0.8), '9 in 10 within s': q(size, 0.9), 'middle early(-) or late(+) s': q(signed, 0.5), '1 in 20 is this much sooner s': q(signed, 0.95), '1 in 20 this much later s': -q(signed, 0.05) }];
  })));
}
