// How long vehicles really take from one stop to the next, measured from their positions and
// kept on the disk, to learn from. A line per stretch driven, in one file a day:
//   time,journey,line,from,to,metres,plan,seconds,stood
// `time` is when it passed the first stop (Unix), `plan` what the timetable allows, `seconds` what
// it took, and `stood` how much of that it was seen standing at a stop. A journey is a number made
// up for one trip of one vehicle, so that its stretches can be put together again. Which vehicle
// it was, or which driver, is never written down.
import { createReadStream, createWriteStream, mkdirSync, readdirSync, statSync } from 'node:fs';
import { appendFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { lisbonSeconds } from './schedule.js';

export const COLUMNS = 'time,journey,line,from,to,metres,plan,seconds,stood';
const GAP = 120; // seconds between two positions, at most, or we do not know when it passed the stops in between
const FASTEST = 25; // m/s; faster is a corrected position, not driving
const STILL = 10; // metres moved, or less, is standing
const NEAR = 40; // metres from a stop that count as standing at it
const ARRIVED = 15; // metres before the last stop where a trip counts as over

/** The trip of this pattern that is nearest to a time of day, for a vehicle whose own trip is not known. */
export function nearestRun({ times }, { runs }, t) {
  const clock = lisbonSeconds(t);
  const away = (r) => { const d = Math.abs((times[r.first] % 86400) - clock); return Math.min(d, 86400 - d); };
  return runs.length ? runs.reduce((a, b) => (away(b) < away(a) ? b : a)).first : null;
}

/**
 * The stretches between stops a vehicle finished between two positions. Remembers on the leg which
 * stop it passed last. The stretch from the first stop is left out: waiting to leave is not driving.
 */
export function driven(timetable, leg, a, b) {
  const at = leg.pattern?.at;
  const time = a && b.t - a.t;
  const metres = a && b.s - a.s;
  if (!at || a?.s == null || b.s == null || time > GAP || metres < 0 || metres > FASTEST * time + 50) {
    leg.passed = null;
    return [];
  }
  if (metres < STILL && at.some((s) => Math.abs(s - b.s) < NEAR)) leg.stood = (leg.stood ?? 0) + time;
  const out = [];
  const last = at.length - 1;
  for (let i = 1; i <= last; i++) {
    const s = i === last ? at[i] - ARRIVED : at[i];
    if (s <= a.s) continue;
    if (s > b.s) break;
    const t = a.t + (time * (s - a.s)) / metres;
    if (leg.passed?.i === i - 1) {
      const { stops } = leg.pattern;
      const first = leg.first ?? (leg.nearest ??= nearestRun(timetable, leg.pattern, a.t));
      out.push({
        t: leg.passed.t, line: leg.line, from: stops[i - 1], to: stops[i], metres: at[i] - at[i - 1],
        plan: first == null ? null : timetable.times[first + i] - timetable.times[first + i - 1],
        seconds: t - leg.passed.t, stood: Math.min(leg.stood ?? 0, t - leg.passed.t),
      });
    }
    leg.passed = { i, t };
    leg.stood = 0;
  }
  return out;
}

const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon' });

/** Writes the stretches of one operator to its folder. */
export class Collector {
  /** @param keep days to keep */
  constructor(dir, { keep = 60, log = console } = {}) {
    Object.assign(this, { dir, keep, log, waiting: new Map(), written: 0, error: null, busy: null });
    this.journeys = Math.floor(Date.now() / 100) % 1e7; // from the clock, so that a restart the same day does not use a number again
  }

  add(leg, rows) {
    if (!rows.length) return;
    leg.journey ??= ++this.journeys;
    for (const r of rows) {
      const date = day.format(r.t * 1000);
      if (!this.waiting.has(date)) this.waiting.set(date, []);
      this.waiting.get(date).push([Math.round(r.t), leg.journey, r.line, r.from, r.to, Math.round(r.metres), r.plan ?? '', Math.round(r.seconds), Math.round(r.stood)].join());
    }
  }

  /** Writes what came in since the last time, packs days that are over, and deletes the oldest. */
  save(now = Date.now()) {
    this.busy ??= this.#save(now).finally(() => { this.busy = null; });
    return this.busy;
  }

  async #save(now) {
    try {
      mkdirSync(this.dir, { recursive: true });
      for (const [date, rows] of this.waiting) {
        this.waiting.delete(date);
        // Each piece starts on a new line, so one cut short by a power cut spoils only itself.
        try { await appendFile(join(this.dir, `${date}.csv`), `\n${rows.join('\n')}`); } catch (e) {
          if (rows.length < 200_000) this.waiting.set(date, [...rows, ...(this.waiting.get(date) ?? [])]); // try again, but do not fill the memory
          throw e;
        }
        this.written += rows.length;
      }
      const over = day.format(now - 6 * 3600_000); // a stretch begun before midnight may still come in
      const oldest = day.format(now - this.keep * 86400_000);
      for (const name of readdirSync(this.dir)) {
        const [, date, ending] = /^(\d{4}-\d\d-\d\d)\.(csv|csv\.gz)$/.exec(name) ?? [];
        if (!date) continue;
        const file = join(this.dir, name);
        if (date < oldest) await rm(file);
        else if (ending === 'csv' && date < over) {
          await pipeline(createReadStream(file), createGzip(), createWriteStream(`${file}.part`));
          await rename(`${file}.part`, `${file}.gz`);
          await rm(file);
        }
      }
      this.error = null;
    } catch (e) {
      this.error = e.code ?? 'failed'; // everybody may read this one, so no names of folders
      this.log.error(`Travel times: not saved, trying again later. ${e.message}`);
    }
  }

  /** What there is so far, to see from outside that it works. */
  known() {
    let days = 0;
    let bytes = 0;
    try {
      for (const name of readdirSync(this.dir)) {
        if (!/\.csv(\.gz)?$/.test(name)) continue;
        days++;
        bytes += statSync(join(this.dir, name)).size;
      }
    } catch { /* nothing yet */ }
    return { days, megabytes: +(bytes / 1e6).toFixed(1), stretches: this.written, error: this.error };
  }
}
