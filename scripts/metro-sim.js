// A made-up metro for the tests: trains that run a timetable exactly, and what the platforms would announce about them.
import { serviceDays, runsOn } from '../server/schedule.js';

const CODES = { RB: 33, AS: 34, SS: 38, SP: 42, OD: 43, CG: 45, RA: 48, TE: 50, CS: 54, AP: 60 };
const LETTER = { Az: 'A', Am: 'B', Vd: 'C', Vm: 'D' };

/** Every trip of the day, with a train that goes on with the next trip from where it ended: [{ id, line, stops, arrive, leave }]. */
export function trainsOf(timetable, now, late = () => 0) {
  const [{ start, date }] = serviceDays(now);
  const trips = [];
  for (const { pattern, first, service } of timetable.trips.values()) {
    if (!runsOn(timetable.services.get(service), date)) continue;
    const shift = late(first);
    const at = (list) => pattern.stops.map((_, i) => start + list[first + i] + shift);
    trips.push({ line: pattern.line, pattern, stops: pattern.stops, arrive: at(timetable.times), leave: at(timetable.leaves) });
  }
  trips.sort((a, b) => a.arrive[0] - b.arrive[0]);
  const idle = []; // { id, at, since }
  let made = 0;
  for (const trip of trips) {
    const k = idle.findIndex((x) => x.line === trip.line && x.at === trip.stops[0] && x.since + 40 < trip.arrive[0]);
    const [train] = k < 0 ? [{ id: `${++made}${LETTER[trip.line]}`, line: trip.line }] : idle.splice(k, 1);
    trip.id = train.id;
    idle.push({ ...train, at: trip.stops.at(-1), since: trip.arrive.at(-1) });
  }
  return trips;
}

const written = (t) => new Date(t * 1000).toISOString().replace(/\D/g, '').slice(0, 14);

/** The answer of tempoEspera/Estacao/todos at one moment. Like the real one, it says nothing of arrivals at a last station. */
export function announce(trips, now, { written: when = now } = {}) {
  const platforms = new Map();
  for (const trip of trips) {
    const { stops, line } = trip;
    if (trip.leave.at(-1) < now || trip.leave[0] > now + 7200) continue;
    const whole = trips.whole ??= new Map();
    if (!whole.has(trip.pattern)) {
      // The platform names the last station of the whole line, also for trains that go less far.
      const same = trips.filter((t) => t.line === line && stops.every((s) => t.stops.includes(s)) && t.stops.indexOf(stops[0]) < t.stops.indexOf(stops.at(-1)));
      whole.set(trip.pattern, same.reduce((a, b) => (b.stops.length > a.stops.length ? b : a)).stops.at(-1));
    }
    const dest = whole.get(trip.pattern);
    for (let i = 0; i < stops.length - 1; i++) {
      if (trip.leave[i] <= now) continue;
      const key = `${stops[i]} ${line} ${dest}`;
      if (!platforms.has(key)) platforms.set(key, []);
      platforms.get(key).push([Math.max(0, Math.round((i ? trip.arrive[i] : trip.leave[0]) - now)), trip.id]);
    }
  }
  return { codigo: '200', resposta: [...platforms].map(([key, list]) => {
    const [station, , dest] = key.split(' ');
    const [a, b, c] = list.sort((x, y) => x[0] - y[0]);
    return {
      stop_id: station, cais: key, hora: written(when), comboio: a[1], tempoChegada1: a[0], comboio2: b?.[1] ?? '', tempoChegada2: b?.[0] ?? '--',
      comboio3: c?.[1] ?? '', tempoChegada3: c?.[0] ?? '--', destino: String(CODES[dest]), sairServico: 0, UT: 2,
    };
  }) };
}
