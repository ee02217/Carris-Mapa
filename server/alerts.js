// The alerts Carris Metropolitana publishes: detours, delays and changes, with the lines and times they are about.
// They are text for people to read. No vehicle or departure is taken away because of them: that is for notices.js.
import { createHash } from 'node:crypto';

const EVERY = 5 * 60_000; // milliseconds between looks, and only while somebody asks
const RETRY = 60_000; // after a failure
const VALID = 3600_000; // how long an answer is believed when no newer one comes
const AHEAD = 7 * 86400; // seconds before it begins that an alert is told
const MOST = 500; // alerts, so that a feed gone wrong stays small

const NUMBER = String.raw`\d{4}`;
/** The line numbers in a title such as "Sintra | 1510 e 1512: Desvio". Only as a part of its own, so not the year in "Natal 2026". */
const LISTED = new RegExp(String.raw`(^|\|)\s*(?:linhas?\s*:?\s*)?(${NUMBER}(?:\s*(?:,|\be\b)\s*${NUMBER})*)\s*(?=[:|-]|$)`, 'i');

const words = (text, most) => (typeof text === 'string' ? text.trim().slice(0, most) : '');
/** In Portuguese, the only language seen so far. */
const said = (field, most) => { const all = Array.isArray(field?.translation) ? field.translation : []; return words((all.find((x) => x?.language === 'pt') ?? all[0])?.text, most); };
const time = (t) => (Number.isFinite(+t) && +t > 0 ? +t : null); // missing or 0: open at that end

/** The title without the line numbers, which the card of a line shows already: "Sintra: Desvio". */
export function shortTitle(title) {
  const found = LISTED.exec(title);
  const tidy = (s) => s.replace(/^[\s:|-]+|[\s:|-]+$/g, '').replace(/\s*\|\s*/g, ': ').replace(/\s+/g, ' ').replace(/ ([:,])/g, '$1');
  if (!found) return tidy(title);
  const [before, after] = [title.slice(0, found.index), title.slice(found.index + found[0].length)].map(tidy);
  return [before, after].filter(Boolean).join(': ') || tidy(title);
}
export const linesInTitle = (title) => LISTED.exec(title)?.[2].match(new RegExp(NUMBER, 'g')) ?? [];

/** Reads the feed. Entries without a title are left out, and unknown fields are ignored. */
export function readAlerts(json) {
  if (!Array.isArray(json)) throw new Error('the alerts are not a list');
  return json.slice(0, MOST).flatMap((a) => {
    const title = said(a?.header_text, 300).replace(/\s+/g, ' ');
    if (!title) return [];
    const text = said(a.description_text, 6000);
    const periods = (Array.isArray(a.active_period) ? a.active_period : []).map((p) => [time(p?.start), time(p?.end)]);
    const about = (Array.isArray(a.informed_entity) ? a.informed_entity : []).filter((e) => e && typeof e === 'object')
      .map((e) => ({ agency: e.agency_id ?? null, route: e.route_id ?? null, stop: e.stop_id ?? null }));
    const id = createHash('sha256').update(JSON.stringify([title, text, periods, about])).digest('hex').slice(0, 10); // the feed gives none
    return [{ id, title, short: shortTitle(title), text, periods: periods.length ? periods : [[null, null]], effect: words(a.effect, 40), about }];
  });
}

/** What the page needs: alerts in force or beginning soon, with the names of lines and stops in our timetable. */
export function alertsFor(alerts, tt, now = Date.now() / 1000) {
  return alerts.flatMap(({ about, periods, ...alert }) => {
    const [from, until] = periods.filter(([a, b]) => (b ?? Infinity) > now && (a ?? 0) < now + AHEAD).sort((a, b) => a[0] - b[0])[0] ?? [];
    if (from === undefined) return [];
    const lines = new Set();
    const stops = new Set();
    let general = false;
    for (const { agency, route, stop } of about) {
      if (route != null) { if (tt.routes.has(route)) lines.add(tt.routes.get(route)); }
      // Only an area of the operator: all its lines, whose ids begin with that area.
      else if (agency != null && stop == null) { general = true; for (const [id, line] of tt.routes) if (id.startsWith(`[${agency}]`)) lines.add(line); }
      if (stop != null && tt.stops.has(stop)) { stops.add(stop); if (route == null) for (const line of tt.stops.get(stop).lines.keys()) lines.add(line); }
    }
    // Some titles name lines that the list of the alert forgot.
    for (const line of linesInTitle(alert.title)) if (tt.lines.has(line)) lines.add(line);
    return lines.size ? [{ ...alert, from, until, general, lines: [...lines].sort(), stops: [...stops] }] : [];
  });
}

export class Alerts {
  /** @param source gets the feed, as JSON */
  constructor(source, { log = console } = {}) { Object.assign(this, { source, log, list: [], next: 0, answered: -Infinity, error: null, busy: null }); }

  known(now = Date.now()) { return now - this.answered < VALID; }

  /** Looks again when it is time. Only who comes while nothing is known waits for the answer. */
  async watch() {
    if (!this.busy && Date.now() >= this.next) this.busy = this.#look().finally(() => { this.busy = null; });
    if (!this.known()) await this.busy;
  }

  async #look() {
    try {
      this.list = readAlerts(await this.source());
      this.answered = Date.now();
      this.next = this.answered + EVERY;
      this.error = null;
    } catch (e) {
      this.next = Date.now() + RETRY;
      const message = e.cause?.message ?? e.message;
      if (message !== this.error) this.log.error(`Alerts: ${message}`);
      this.error = message;
    }
  }

  /** `known` is false when the operator has not answered for long, so the page can say so. */
  of(tt) { return this.known() ? { known: true, alerts: alertsFor(this.list, tt) } : { known: false, alerts: [] }; }
}
