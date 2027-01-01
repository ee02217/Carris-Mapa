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

const shifted = (date, days) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6) + days)).toISOString().slice(0, 10).replaceAll('-', '');
const weekdayOf = (date) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6))).getUTCDay();

const SAME_EVERY_YEAR = new Set(['0101', '0425', '0501', '0610', '0815', '1005', '1101', '1201', '1208', '1225']);
/** A national holiday of Portugal. Those of one city only are not known here. */
export function isHoliday(date) {
  if (SAME_EVERY_YEAR.has(date.slice(4))) return true;
  // Easter Sunday in the Gregorian calendar, by the method of Meeus, Jones and Butcher.
  const y = +date.slice(0, 4);
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const easter = `${y}${String(Math.floor(n / 31)).padStart(2, '0')}${String((n % 31) + 1).padStart(2, '0')}`;
  return [-2, 0, 60].some((days) => shifted(easter, days) === date); // Good Friday, Easter and Corpus Christi
}

const lastDays = new WeakMap(); // services -> the last date with any of them
/** The last day a timetable covers, as 20270101, or '' when it has no dates. */
export function lastDay({ services }) {
  if (!lastDays.has(services)) {
    let last = '';
    for (const s of services.values()) {
      if (s.days.some(Boolean) && s.to > last) last = s.to;
      for (const [date, runs] of s.exceptions) if (runs && date > last) last = date;
    }
    lastDays.set(services, last);
  }
  return lastDays.get(services);
}

const LOOK_BACK = 60; // days before the end of a timetable in which to find a day like the one asked for
/**
 * The day whose service counts on `date`: that day itself or, past the end of a timetable with `keepAfterEnd`,
 * the last one like it that the timetable covers: the same day of the week, with holidays as Sundays. Null when it
 * has none. What comes from another day may be out of date, and must never be shown without saying so.
 */
export function dayLike(timetable, date) {
  const last = lastDay(timetable);
  if (!timetable.keepAfterEnd || !last || date <= last) return date;
  const wanted = isHoliday(date) ? 0 : weekdayOf(date);
  const usable = Array.from({ length: LOOK_BACK }, (_, i) => shifted(last, -i))
    .filter((d) => !isHoliday(d) && [...timetable.services.values()].some((s) => runsOn(s, d)));
  const working = (d) => weekdayOf(d) % 6 > 0;
  return usable.find((d) => weekdayOf(d) === wanted) ?? (wanted % 6 > 0 ? usable.find(working) : null) ?? null;
}

/** The services of a day, and `old`: whether they are borrowed from an earlier one because the timetable has ended. */
export function servicesOn(timetable, date) {
  const like = dayLike(timetable, date);
  return { old: like !== date, ids: new Set(like ? [...timetable.services].filter(([, s]) => runsOn(s, like)).map(([id]) => id) : []) };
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

/** Timetabled departures from a stop within the next `within` seconds, soonest first. Those with `old` are from a timetable that has ended. */
export function departures(timetable, stopId, now, within = 3600) {
  const stop = timetable.stops.get(stopId);
  if (!stop) return [];
  const days = serviceDays(now);
  const running = days.map(({ date }) => servicesOn(timetable, date));
  const out = [];
  for (const line of stop.lines.keys()) {
    for (const pattern of timetable.lines.get(line).patterns) {
      const n = pattern.stops.length;
      for (let i = pattern.stops.indexOf(stopId); i >= 0 && i < n - 1; i = pattern.stops.indexOf(stopId, i + 1)) {
        for (const run of pattern.runs) {
          if (timetable.times[run.first + n - 1] - timetable.times[run.first] < 60 && n > 3) continue; // no real times
          for (let d = 0; d < 2; d++) {
            const t = days[d].start + timetable.times[run.first + i];
            if (t < now || t > now + within || !running[d].ids.has(run.service)) continue;
            out.push({ trip: run.id, line, dest: pattern.dest, next: pattern.stops[i + 1], t, ...(running[d].old && { old: true }) });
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
    .map(({ line, dest, t, old }) => ({ line, dest, t, ...(old && { old }) }));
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

/** False once no service in the timetable runs any more, and none stands in: the operator has not published the next one. */
export function inForce(timetable, now) {
  const [{ date }] = serviceDays(now);
  for (const s of timetable.services.values()) if (s.to >= date || [...s.exceptions].some(([d, runs]) => runs && d >= date)) return true;
  return Boolean(timetable.keepAfterEnd && dayLike(timetable, date));
}
