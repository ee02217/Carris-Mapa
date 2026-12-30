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

/** Today and yesterday as service days: when each started, and its date. */
export function serviceDays(now) {
  // GTFS counts from twelve hours before noon, which differs from midnight on the
  // two days a year when the clocks change. Yesterday's service day still runs
  // after midnight, written as 24:xx and later.
  return [0, 86400].map((back) => {
    const about = Math.round(now) - lisbonSeconds(now) - back + 43200;
    const noon = about + 43200 - lisbonSeconds(about);
    return { start: noon - 43200, date: day.format(noon * 1000).replaceAll('-', '') };
  });
}

/** Timetabled departures from a stop within the next `within` seconds, soonest first. */
export function departures(timetable, stopId, now, within = 3600) {
  const stop = timetable.stops.get(stopId);
  if (!stop) return [];
  const days = serviceDays(now);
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
            out.push({ trip: run.id, line, dest: pattern.dest, next: pattern.stops[i + 1], t });
          }
        }
      }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Timetabled departures that live data does not already cover: for each line and
 * destination, or next stop where the vehicles say it, only those after the last vehicle we can see coming. `halted` says for a
 * line and a time that a notice covers it.
 */
export function upcoming(timetable, stopId, coming, now, { limit = 8, halted = () => false } = {}) {
  const covered = new Map();
  const way = (c) => `${c.line}|${c.then ? `to ${c.then[0]}` : c.dest}`;
  for (const c of coming) covered.set(way(c), Math.max(covered.get(way(c)) ?? 0, c.eta ?? 0));
  const live = new Set(coming.map((c) => c.trip));
  return departures(timetable, stopId, now)
    .filter((d) => !live.has(d.trip) && d.t > Math.max(covered.get(`${d.line}|${d.dest}`) ?? 0, covered.get(`${d.line}|to ${d.next}`) ?? 0) + 60 && !halted(d.line, d.t))
    .slice(0, limit)
    .map(({ line, dest, t }) => ({ line, dest, t }));
}

/**
 * Every trip on the way at some moment between two times, for the metros, which send no
 * positions. Each train is [id, number of its pattern, start, arrival, departure, ...],
 * the start in Unix time and the rest in seconds after it, for each stop.
 */
export function trainsBetween(timetable, from, to) {
  const { times, leaves } = timetable;
  const numbers = new Map();
  const patterns = [];
  const trains = [];
  for (const { start, date } of serviceDays(from)) {
    for (const { id, pattern, first, service } of timetable.trips.values()) {
      const n = pattern.stops.length;
      const begin = start + times[first];
      if (!pattern.at || n < 2 || begin > to || start + leaves[first + n - 1] < from) continue;
      if (times[first] < 0 || !runsOn(timetable.services.get(service), date)) continue;
      if (!numbers.has(pattern)) {
        numbers.set(pattern, patterns.length);
        const { line, dest, shape, stops, at } = pattern;
        patterns.push({ line, dest, shape, stops, at: at.map(Math.round) });
      }
      const row = [`${id}@${date}`, numbers.get(pattern), begin];
      for (let i = first; i < first + n; i++) row.push(times[i] - times[first], leaves[i] - times[first]);
      trains.push(row);
    }
  }
  return { patterns, trains };
}

/** False once no service in the timetable runs any more: the operator has not published the next one. */
export function inForce(timetable, now) {
  const [{ date }] = serviceDays(now);
  for (const s of timetable.services.values()) if (s.to >= date || [...s.exceptions].some(([d, runs]) => runs && d >= date)) return true;
  return false;
}
