// Notices of strikes and disruptions, switched on by hand with scripts/notice.js. They are in a file
// in the data folder, so they need no new version of the app, and no address of the server can
// change them: only somebody who can run a command on the server can.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { lisbonSeconds } from './schedule.js';

/** What a notice can be about. */
export const TARGETS = {
  carris: { city: 'lisboa', kind: 'live' },
  metropolitana: { city: 'lisboa', kind: 'cm' },
  'metro-lisboa': { city: 'lisboa', kind: 'metro' },
  ferries: { city: 'lisboa', kind: 'ferry' },
  'trains-lisboa': { city: 'lisboa', kind: 'train' },
  fertagus: { city: 'lisboa', kind: 'fertagus' },
  stcp: { city: 'porto', kind: 'live' },
  'metro-porto': { city: 'porto', kind: 'metro' },
  'trains-porto': { city: 'porto', kind: 'train' },
  'trams-porto': { city: 'porto', kind: 'tram' },
};
export const REASONS = ['strike', 'disruption'];
export const LONGEST = 31 * 86400; // seconds, so that a forgotten notice does not stay
const AHEAD = 86400; // seconds before it begins that pages hear of it: trips may run into it
const LOOK = 2000; // milliseconds between looks at the file

export function check(n) {
  const wrong = !n || typeof n !== 'object' ? 'not a notice'
    : !Object.hasOwn(TARGETS, n.target) ? `unknown target ${n.target}`
      : !REASONS.includes(n.reason) ? `unknown reason ${n.reason}`
        : !Number.isFinite(n.from) || !Number.isFinite(n.until) || n.until <= n.from ? 'it must end after it begins'
          : n.until - n.from > LONGEST ? 'it may last 31 days at most'
            : n.lines !== null && !(Array.isArray(n.lines) && n.lines.length && n.lines.every((l) => typeof l === 'string' && l)) ? 'lines must be a list, or null for all'
              : typeof n.warn !== 'boolean' ? 'warn must be true or false' : null;
  if (wrong) throw new Error(wrong);
  return n;
}

/** The notices in a file. None when there is no file; an error when it is damaged. */
export function readNotices(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error('not a list');
  return list.map(check);
}

/** Writes beside the old file and then swaps them, so the server never reads half of it. */
export function writeNotices(file, list) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(list.map(check), null, 1), { flush: true });
  renameSync(`${file}.new`, file);
}

export class Notices {
  constructor(file) { Object.assign(this, { file, list: [], looked: 0, changed: null }); }

  /** What the pages of a city need to know now. The demo is not told about what it simulates. */
  of(city, { demo = false, now = Date.now() / 1000 } = {}) {
    this.#look();
    return this.list.filter((n) => TARGETS[n.target].city === city && now < n.until && n.from < now + AHEAD && !(demo && TARGETS[n.target].kind === 'live'))
      .map(({ target, lines, from, until, reason, warn }) => ({ kind: TARGETS[target].kind, lines, from, until, reason, warn }));
  }

  #look() {
    if (Date.now() - this.looked < LOOK) return;
    this.looked = Date.now();
    const { mtimeMs = 0, ino = 0 } = statSync(this.file, { throwIfNoEntry: false }) ?? {};
    const changed = `${ino} ${mtimeMs}`;
    if (changed === this.changed) return;
    this.changed = changed;
    try {
      this.list = readNotices(this.file);
      console.info(`Notices: ${this.list.length}`);
    } catch (e) { console.error(`Notices: ${this.file} cannot be read, so the earlier ones stay. ${e.message}`); }
  }
}

/** "2026-12-31 23:59" or "23:59" (today) on the clocks of Lisbon, as Unix time. */
export function lisbonTime(text, now = Date.now() / 1000) {
  const [, date, hour, minute] = /^(?:(\d{4}-\d\d-\d\d)[ T])?(\d\d):(\d\d)$/.exec(text ?? '') ?? [];
  if (!hour || hour > 23 || minute > 59) throw new Error(`Not a time: ${text}. Write "2026-12-31 23:59", or "23:59" for today`);
  const day = date ?? new Date(now * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
  const asUtc = Date.parse(`${day}T${hour}:${minute}:00Z`) / 1000;
  if (Number.isNaN(asUtc) || new Date(asUtc * 1000).toISOString().slice(0, 10) !== day) throw new Error(`Not a date: ${day}`);
  // Lisbon is at most an hour ahead of UTC.
  return [asUtc - 3600, asUtc].find((t) => lisbonSeconds(t) === asUtc % 86400) ?? asUtc;
}
