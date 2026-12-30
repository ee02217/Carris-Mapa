// What the timetable says should happen. Never mixed up with live data.

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
/** Seconds since midnight in Lisbon. */
export function lisbonSeconds(unix) {
  const [h, m, s] = clock.format(unix * 1000).split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' });

export function runsOn(service, date) {
  if (!service) return false;
  const exception = service.exceptions.get(date);
  if (exception !== undefined) return exception;
  if (date < service.from || date > service.to) return false;
  const weekday = new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T12:00:00Z`).getUTCDay();
  return Boolean(service.days[weekday]);
}

/** Timetabled departures from a stop within the next `within` seconds, soonest first. */
export function departures(timetable, stopId, now, within = 3600) {
  const stop = timetable.stops.get(stopId);
  if (!stop) return [];
  // GTFS counts from twelve hours before noon, which differs from midnight on the
  // two days a year when the clocks change. Yesterday's service day still runs
  // after midnight, written as 24:xx and later.
  const days = [0, 86400].map((back) => {
    const about = Math.round(now) - lisbonSeconds(now) - back + 43200;
    const noon = about + 43200 - lisbonSeconds(about);
    return { start: noon - 43200, date: day.format(noon * 1000).replaceAll('-', '') };
  });
  const running = days.map(({ date }) => new Set([...timetable.services].filter(([, s]) => runsOn(s, date)).map(([id]) => id)));
  const out = [];
  for (const line of stop.lines.keys()) {
    for (const pattern of timetable.lines.get(line).patterns) {
      const n = pattern.stops.length;
      for (let i = pattern.stops.indexOf(stopId); i >= 0 && i < n - 1; i = pattern.stops.indexOf(stopId, i + 1)) {
        for (const run of pattern.runs) {
          if (timetable.times[run.first + n - 1] - timetable.times[run.first] < 60 && n > 3) continue; // no real times
          for (let d = 0; d < 2; d++) {
            const t = days[d].start + timetable.times[run.first + i];
            if (t < now || t > now + within || !running[d].has(run.service)) continue;
            out.push({ trip: run.id, line, dest: pattern.dest, t });
          }
        }
      }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Timetabled departures that live data does not already cover: for each line and
 * destination, only those after the last vehicle we can see coming.
 */
export function upcoming(timetable, stopId, coming, now, limit = 8) {
  const covered = new Map();
  for (const c of coming) covered.set(`${c.line}|${c.dest}`, Math.max(covered.get(`${c.line}|${c.dest}`) ?? 0, c.eta ?? 0));
  const live = new Set(coming.map((c) => c.trip));
  return departures(timetable, stopId, now)
    .filter((d) => !live.has(d.trip) && d.t > (covered.get(`${d.line}|${d.dest}`) ?? 0) + 60)
    .slice(0, limit)
    .map(({ line, dest, t }) => ({ line, dest, t }));
}
