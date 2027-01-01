// The stops somebody has saved, and what leaves from them next. They are kept in this
// browser only. Nobody without a saved stop sees anything of this on the map.
import { bare, filterOf, timetabled } from './metro.js';
import { suburban } from './suburb.js';

const EVERY = 20_000; // milliseconds between looks at one stop
const STALE = 90_000; // an estimate older than this is no longer shown
const ROWS = 3; // departures shown for each stop

/** What was stored: names of stops alone in earlier versions, now with what is needed to find a stop again. */
export function parse(text) {
  let list;
  try { list = JSON.parse(text ?? '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.map((s) => (typeof s === 'string' ? { id: s } : s))
    .filter((s) => typeof s?.id === 'string' && !seen.has(s.id) && seen.add(s.id));
}

const metres = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * 0.77) * 111_200;

/**
 * The stop somebody saved, in the timetable of today, or null. A new timetable may give it
 * another id, or its id to another stop, so its name and place count more than the id.
 */
export function findStop(saved, stops) {
  const same = stops.get(saved.id) ?? null;
  if (!saved.name || (same && (same.name === saved.name || metres(same, saved) < 150))) return same;
  let best = null;
  for (const s of stops.values()) {
    if (s.name !== saved.name || timetabled(s.id) !== timetabled(saved.id) || suburban(s.id) !== suburban(saved.id)) continue;
    const d = metres(s, saved);
    if (d < 150 && (!best || d < best.d)) best = { d, s };
  }
  return best?.s ?? null;
}

/** The next departures from the answer about a stop: estimates and timetable together, soonest first. */
export function nextFrom({ coming, scheduled }, now, limit = ROWS) {
  return [
    ...coming.filter((c) => !c.ends && !c.maybe).map((c) => ({ line: c.line, dest: c.dest, t: c.eta, live: true, stopsAway: c.stopsAway })),
    ...scheduled.filter((d) => d.t > now - 30).map((d) => ({ line: d.line, dest: d.dest, t: d.t, live: false })),
  ].sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity)).slice(0, limit);
}

export class Saved {
  /** @param app { text, keep(text), stops(), loaded(id), sourceOf(id), changed() } and what the panel is drawn with */
  constructor(app) {
    this.app = app;
    this.list = parse(app.text);
    this.answers = new Map(); // stop id -> { data, at, asked }
    this.match();
  }

  /** Finds each saved stop in the timetables loaded so far. */
  match() {
    const { stops, loaded } = this.app;
    this.entries = this.list.map((saved) => ({ saved, stop: findStop(saved, stops()), loaded: loaded(saved.id) }));
    // Stops saved by earlier versions have an id only: note what is needed to find them again.
    let added = false;
    for (const { saved, stop } of this.entries) {
      if (stop && !saved.name) { Object.assign(saved, { name: stop.name, lat: stop.lat, lon: stop.lon }); added = true; }
    }
    if (added && !this.app.demo) this.app.keep(JSON.stringify(this.list));
  }
  has(id) { return this.entries.some((e) => e.stop?.id === id); }
  get stops() { return [...new Set(this.entries.map((e) => e.stop).filter(Boolean))]; }

  /** False when there is nothing to show: no stop was saved, or only ones we know nothing of. */
  get any() { return this.entries.some((e) => e.stop || (e.saved.name && !this.app.demo)); }

  toggle({ id, name, lat, lon }) {
    if (this.has(id)) this.list = this.entries.filter((e) => e.stop?.id !== id).map((e) => e.saved);
    else this.list = [...this.list.filter((s) => s.id !== id), { id, name, lat, lon }];
    this.#store();
  }
  #drop(saved) { this.list = this.list.filter((s) => s !== saved); this.#store(); }
  #store() { this.match(); this.app.keep(JSON.stringify(this.list)); this.app.changed(); }

  /** Asks about the stops that can be seen in the panel, and no others. */
  async refresh(panel) {
    const view = panel.getBoundingClientRect();
    const seen = [...panel.querySelectorAll('[data-stop]')].filter((e) => {
      const box = e.getBoundingClientRect();
      return box.bottom > view.top && box.top < Math.min(view.bottom, innerHeight);
    });
    await Promise.all(seen.map(async ({ dataset: { stop: id } }) => {
      const known = this.answers.get(id) ?? {};
      if (Date.now() - (known.asked ?? 0) < EVERY) return;
      this.answers.set(id, { ...known, asked: Date.now() });
      try {
        const data = await this.app.sourceOf(id).stop(bare(id));
        this.answers.set(id, { ...this.answers.get(id), data, at: Date.now(), failed: false });
      } catch (e) {
        console.warn(e.message);
        this.answers.set(id, { ...this.answers.get(id), failed: true });
      }
      this.app.changed();
    }));
  }

  panel() {
    const { el, t, heading, muted, demo } = this.app;
    const s = t();
    const told = new Set(this.stops.flatMap((stop) => this.app.noticesAt(stop)));
    const shown = new Set();
    let misfit = false;
    let ended = null; // the last day of a timetable that is over
    const rows = this.entries.map(({ saved, stop, loaded }) => {
      if (stop) {
        if (shown.has(stop.id)) return null;
        shown.add(stop.id);
        const { data, at } = this.answers.get(stop.id) ?? {};
        if (data?.timetableFits === false && Date.now() - at < STALE && data.scheduled.length) { misfit = true; ended = data.ended ?? ended; }
        return this.#row(stop);
      }
      if (!saved.name || demo) return null; // the demo has only a few stops
      const turnOn = this.app.off(saved.id);
      if (turnOn) return el('li', { class: 'saved' }, el('strong', { textContent: saved.name }), el('small', { textContent: s.cmOff }), el('button', { type: 'button', class: 'drop', textContent: s.cmTurnOn, onclick: turnOn }));
      if (!loaded) return el('li', { class: 'saved' }, el('strong', { textContent: saved.name }), el('small', { textContent: '…' }));
      return el('li', { class: 'saved' }, el('strong', { textContent: saved.name }), el('small', { textContent: s.savedGone }),
        el('button', { type: 'button', class: 'drop', textContent: s.unkeep, onclick: () => this.#drop(saved) }));
    }).filter(Boolean);
    return [
      heading(el('h1', { textContent: `★ ${s.saved}` })),
      ...[...told].map((n) => this.app.noticeBox(n, s.noTimesShown)),
      misfit ? el('p', { class: 'notice', textContent: ended ? s.timetableEnded(this.app.dayName(ended)) : s.savedMisfit }) : null,
      rows.length ? el('ul', {}, ...rows) : muted(s.savedNone),
      muted(`${demo ? `${s.demoNote} ` : ''}${s.savedNote}`),
    ];
  }

  #row(stop) {
    const { el, t, now, badge, nameOf, keyOf, openStop, clock } = this.app;
    const s = t();
    const answer = this.answers.get(stop.id);
    const fresh = answer?.data && Date.now() - answer.at < STALE;
    const next = fresh ? nextFrom(answer.data, now()) : [];
    const words = !fresh ? (answer?.failed ? s.failed : '…') : next.length ? null : this.app.noticesAt(stop).some((n) => !n.warn) ? s.noneLeft : s.savedQuiet;
    const button = el('button', { type: 'button', onclick: () => openStop(stop.id) },
      el('strong', {}, stop.name, timetabled(stop.id) ? el('small', { textContent: ` ${s[filterOf(stop.id)]}` }) : null),
      ...next.map((d) => {
        const line = keyOf(stop.id, d.line);
        const when = !d.live ? clock(d.t) : d.t == null ? s.stopsAway(d.stopsAway) : s.minutes(Math.round((d.t - now()) / 60));
        return el('span', { class: 'next' }, badge(line), el('span', { class: 'dest', textContent: d.dest ?? nameOf(line) }),
          el('span', { class: 'when' }, d.live ? null : el('small', { textContent: `${s.byClock} ` }), when));
      }),
      words == null ? null : el('small', { textContent: words }));
    button.dataset.stop = stop.id;
    return el('li', { class: 'saved' }, button);
  }
}
