// How many people have the map open now, and how many visits there were. Nobody is recognised:
// a page makes up a random number each time it loads and says it once a minute while it is on
// screen. The numbers, and the address each came from, stay in memory for about two minutes.
// Only the total and the day it began go to the disk.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const KEEP = 130; // seconds: two calls of a page, and a little for a slow one
const WARM_UP = 65; // seconds after a start until every open page has called again

/** Writes a file beside the old one and then swaps them, so a power cut leaves one of the two. */
export function replaceFile(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, text, { flush: true });
  renameSync(`${file}.new`, file);
}

export class Visits {
  /**
   * @param file where the total is kept
   * @param perAddress most pages counted for one address at a time, so nobody can run the numbers up.
   *   It is wide, because many phones of one operator share an address
   */
  constructor(file, { now = Date.now() / 1000, most = 20_000, perAddress = 100 } = {}) {
    Object.assign(this, { file, most, perAddress, started: now });
    this.pages = new Map(); // random number of a page -> { who, t }, the longest silent first
    this.total = null; // null: not known, so not shown
    this.since = null;
    this.unsaved = false;
    try {
      const { total, since } = JSON.parse(readFileSync(file, 'utf8'));
      if (!Number.isSafeInteger(total) || total < 0 || !/^\d{4}-\d\d-\d\d$/.test(since)) throw new Error('not a count');
      Object.assign(this, { total, since });
    } catch (e) {
      if (e.code === 'ENOENT') {
        Object.assign(this, { total: 0, since: new Date(now * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' }), unsaved: true });
        this.save();
      } else console.error(`Visits: ${file} cannot be read, so visits are not counted. Repair or delete it, then restart. ${e.message}`); // never write over it
    }
  }

  /** A page says it is open. `first` is true when its tab has not been counted as a visit yet. */
  seen(page, who, first, now = Date.now() / 1000) {
    this.#forget(now);
    if (this.pages.has(page)) this.pages.delete(page); // to go to the end
    else {
      if (this.pages.size >= this.most) return;
      if (who) {
        let same = 0;
        for (const p of this.pages.values()) if (p.who === who) same++;
        if (same >= this.perAddress) return;
      }
      if (first && this.total != null) { this.total++; this.unsaved = true; }
    }
    this.pages.set(page, { who, t: now });
  }

  /** A page was closed, reloaded or put in the background. If this never arrives, silence does the same. */
  gone(page) { this.pages.delete(page); }

  /** What everybody may know. `here` is null just after a start, when it would be too low. */
  counts(now = Date.now() / 1000) {
    this.#forget(now);
    return { here: now - this.started < WARM_UP ? null : this.pages.size, total: this.total, since: this.since };
  }

  save() {
    if (!this.unsaved) return;
    try {
      replaceFile(this.file, JSON.stringify({ total: this.total, since: this.since }));
      this.unsaved = false;
    } catch (e) { console.error(`Visits: not saved, trying again later. ${e.message}`); }
  }

  #forget(now) {
    for (const [page, { t }] of this.pages) {
      if (now - t <= KEEP) break;
      this.pages.delete(page);
    }
  }
}
