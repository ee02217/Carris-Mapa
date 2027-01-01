// Which lines and stops are opened on the map, and a few features used: totals for each day, and
// nothing about who. A page sends what was opened with its call of once a minute (see web/visits.js).
// We add one to each total, and keep neither the page nor its address beside what it opened.
import { readFileSync } from 'node:fs';
import { replaceFile } from './visits.js';

export const DAYS = 30; // the public list covers this many
export const FEWEST = 5; // visits before a line is listed, so that a small number cannot point to somebody's habits
const LISTED = 10;
const KEPT = 400; // days on the disk
export const AT_ONCE = 50; // things one call may bring
/** What can be counted besides lines and stops. */
export const FEATURES = {
  go: '"Go here"', city: 'switch to the other city', weather: 'weather switched on', plain: 'more realistic map switched off',
};
const THING = /^(line|stop):(?:(metro|train|fertagus|ferry|tram|cm):)?(.+)$/;

const dayOf = (now) => new Date(now * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
const before = (day, n) => new Date(Date.parse(day) - n * 86400_000).toISOString().slice(0, 10);

/** The line or stop with this name in the timetables of a city, or undefined. Made-up ones are not counted. */
function known(city, thing) {
  const [, what, kind = 'live', id] = THING.exec(thing) ?? [];
  return what && city[kind]?.store.current?.[`${what}s`].get(id);
}

export class Views {
  constructor(file, { now = Date.now() / 1000 } = {}) {
    Object.assign(this, { file, data: null, unsaved: false }); // data stays null when the file is damaged: nothing is counted or shown
    try {
      this.data = readViews(file);
    } catch (e) {
      if (e.code === 'ENOENT') this.data = { since: dayOf(now), days: {} };
      else console.error(`Views: ${file} cannot be read, so opened lines are not counted. Repair or delete it, then restart. ${e.message}`); // never write over it
    }
  }

  /**
   * @param name of the city, and `city` its sources with their timetables
   * @param things such as 'line:28E', 'line:metro:Azul', 'stop:cm:010101' or 'go'
   * @param allowed asked before each one is counted, so that one address cannot run the numbers up
   */
  add(name, city, things, allowed = () => true, now = Date.now() / 1000) {
    if (!this.data) return;
    for (const thing of new Set(things.slice(0, AT_ONCE))) {
      if (!Object.hasOwn(FEATURES, thing) && !known(city, thing)) continue;
      if (!allowed()) return;
      const day = dayOf(now);
      const { days } = this.data;
      if (!days[day]) for (const old of Object.keys(days)) if (old < before(day, KEPT)) delete days[old];
      const own = (days[day] ??= {})[name] ??= new Map();
      own.set(thing, (own.get(thing) ?? 0) + 1);
      this.unsaved = true;
    }
  }

  /** What everybody may know: the lines opened in most visits. `from` is the first day that counts, null when nothing is known. */
  top(name, city, now = Date.now() / 1000) {
    if (!this.data) return { from: null, fewest: FEWEST, lines: [] };
    const { from, totals } = totalsOf(this.data, name, now);
    const lines = totals.filter(([thing, n]) => n >= FEWEST && thing.startsWith('line:') && known(city, thing));
    return { from, fewest: FEWEST, lines: lines.slice(0, LISTED).map(([thing, n]) => [thing.slice(5), known(city, thing).name, n]) };
  }

  save() {
    if (!this.unsaved) return;
    try {
      replaceFile(this.file, JSON.stringify(this.data, (_, value) => (value instanceof Map ? Object.fromEntries(value) : value)));
      this.unsaved = false;
    } catch (e) { console.error(`Views: not saved, trying again later. ${e.message}`); }
  }
}

/** The counts are kept in Maps, because their names come from visitors. */
export function readViews(file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (!/^\d{4}-\d\d-\d\d$/.test(data?.since) || typeof data.days !== 'object' || !data.days) throw new Error('not a count');
  for (const cities of Object.values(data.days)) for (const name of Object.keys(cities)) cities[name] = new Map(Object.entries(cities[name]));
  return data;
}

/** The totals of a city over the last days, the highest first. */
export function totalsOf({ since, days }, name, now = Date.now() / 1000, last = DAYS) {
  const first = before(dayOf(now), last - 1);
  const from = since > first ? since : first;
  const sum = new Map();
  for (const [day, cities] of Object.entries(days)) {
    if (day >= from) for (const [thing, n] of cities[name] ?? []) sum.set(thing, (sum.get(thing) ?? 0) + n);
  }
  return { from, totals: [...sum].sort(([a, n], [b, m]) => m - n || a.localeCompare(b, 'pt', { numeric: true })) };
}
