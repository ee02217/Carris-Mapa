// The timetable of the next few hours, small enough for the page to work out trips itself.
// So nobody's position has to be sent to the server, and one answer serves everybody.
import { lastDay, serviceDays, servicesOn } from './schedule.js';

export const HOURS = 5; // of departures in one answer
const LONGEST = 3 * 3600; // a trip that started this long ago may still be boarded
const DEMO_EVERY = 900; // seconds between the made-up departures of the bundled demo

/**
 * @param {number} hour hours since 1970
 * @returns {{ start: number, stops: string[], patterns: [line, destination, shape, stops, paces, trips][], ended?: string }}
 *   ended is the last day of the timetable, when it is over and some of the trips are those of an earlier day;
 *   stops of a pattern are places in `stops`; a pace is the seconds from each stop to the next;
 *   a trip is [seconds after `start` at its first stop, pace, trip ID]
 */
export function planData(timetable, hour) {
  const start = hour * 3600;
  const end = start + HOURS * 3600;
  const { times, leaves } = timetable;
  const days = serviceDays(start);
  // The hours may run into tomorrow.
  const tomorrow = serviceDays(end)[0];
  if (tomorrow.date !== days[0].date) days.push(tomorrow);
  const running = days.map(({ date }) => servicesOn(timetable, date));
  let old = false;
  const index = new Map();
  const place = (id) => { if (!index.has(id)) index.set(id, index.size); return index.get(id); };
  const patterns = [];
  for (const { patterns: own } of timetable.lines.values()) {
    for (const pattern of own) {
      const n = pattern.stops.length;
      const paces = new Map();
      const trips = [];
      for (const run of pattern.runs) {
        const first = leaves?.[run.first] ?? times[run.first];
        const last = times[run.first + n - 1];
        if (n < 2 || first < 0 || (last - first < 60 && n > 3)) continue; // no real times
        const starts = [];
        if (run.service === null) for (let t = start - DEMO_EVERY; t < end; t += DEMO_EVERY) starts.push(t);
        else days.forEach((d, i) => { if (running[i].ids.has(run.service)) starts.push(d.start + first); });
        const borrowed = run.service === null ? [] : days.filter((d, i) => running[i].old).map((d) => d.start + first);
        for (const t of starts) {
          if (t >= end || t < start - LONGEST || t + last - first < start) continue;
          const steps = [];
          for (let i = 1; i < n; i++) steps.push(times[run.first + i] - (i === 1 ? first : times[run.first + i - 1]));
          if (steps.some((s) => s < 0)) continue; // a stop without a time
          const key = steps.join();
          if (!paces.has(key)) paces.set(key, { at: paces.size, steps });
          if (borrowed.includes(t)) old = true;
          trips.push([t - start, paces.get(key).at, run.id]);
        }
      }
      if (!trips.length) continue;
      patterns.push([pattern.line, pattern.dest, pattern.shape, pattern.stops.map(place), [...paces.values()].map((p) => p.steps), trips.sort((a, b) => a[0] - b[0])]);
    }
  }
  return { start, stops: [...index.keys()], patterns, ...(old && { ended: lastDay(timetable) }) };
}
