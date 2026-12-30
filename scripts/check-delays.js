// How late are the vehicles, and how many can we tell? Uses the same code as the app.
// Usage: node scripts/check-delays.js data/gtfs.zip data/inspect/live-... [more recordings]
import { LiveState } from '../server/live.js';
import { runsOn, serviceDays } from '../server/schedule.js';
import { readTimetable } from '../server/timetable.js';
import { READING, SPACING, readRecording } from './recording.js';

const [zip, ...dirs] = process.argv.slice(2);
const timetable = await readTimetable(zip, READING);
for (const dir of dirs) {
  const state = new LiveState({ spacing: SPACING });
  const before = new Map(); // vehicle -> { trip, late, t }
  const steps = []; // change between two positions of one trip
  const snaps = await readRecording(dir);
  for (const { at, feed } of snaps) {
    state.ingest(feed, timetable, at);
    for (const v of state.vehicles.values()) {
      const leg = v.legs.at(-1);
      const last = before.get(v.id);
      if (last?.t === v.t) continue;
      if (last && last.trip === leg.trip && last.late != null && leg.late != null) steps.push(Math.abs(leg.late - last.late));
      before.set(v.id, { trip: leg.trip, late: leg.late, t: v.t });
    }
  }
  const { at: now } = snaps.at(-1);
  const why = {};
  const late = [];
  for (const v of state.vehicles.values()) {
    const leg = v.legs.at(-1);
    const fix = leg.fixes.at(-1);
    const trip = timetable.trips.get(leg.of);
    const reason = leg.late != null ? 'known' : !trip ? 'trip not in timetable' : fix.s == null ? 'off route or no path'
      : !serviceDays(now).some(({ date }) => runsOn(timetable.services.get(trip.service), date)) ? 'trip not of today'
        : !leg.pattern.at ? 'a stop too far from its path' : fix.s < leg.pattern.at[0] + 60 ? 'waiting to leave' : leg.pattern.at.at(-1) - fix.s < 60 ? 'arrived' : 'no times, or over an hour off';
    why[reason] = (why[reason] ?? 0) + 1;
    if (leg.late != null) late.push(leg.late / 60);
  }
  const q = (list, p) => +[...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * p)]?.toFixed(1);
  const minutes = late.map(Math.round);
  const count = (test) => `${minutes.filter(test).length} (${Math.round((100 * minutes.filter(test).length) / minutes.length)}%)`;
  console.log(`\n${dir}, ${new Date(now * 1000).toISOString()}, ${state.vehicles.size} vehicles`);
  console.table(why);
  console.table({
    '2 or more min early': count((m) => m < -1), 'on time': count((m) => m >= -1 && m <= 5), '6 to 9 min late': count((m) => m > 5 && m < 10), '10 or more min late': count((m) => m >= 10),
    'minutes late, lowest / 1 in 10 / middle / 9 in 10 / highest': [0, 0.1, 0.5, 0.9, 1].map((p) => q(late, p)).join(' / '),
    'change between positions, s, middle / 9 in 10 / 99 in 100': [0.5, 0.9, 0.99].map((p) => q(steps, p)).join(' / '),
  });
}
