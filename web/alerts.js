// The operator's own alerts, on the cards of the lines, buses and stops they are about.
// They are words only: vehicles and times stay as they are. One that has not begun looks different and says when it begins.

export const LINE = 7 * 86400; // seconds ahead that an alert is told on the card of a line,
export const STOP = 86400; // of a stop,
export const BUS = 3 * 3600; // and of a bus

const WEIGHT = { NO_SERVICE: 0, REDUCED_SERVICE: 1, DETOUR: 2, STOP_MOVED: 2, SIGNIFICANT_DELAYS: 3 };
const weight = (a) => (a.general ? 9 : WEIGHT[a.effect] ?? 5);
export const begun = (a, now) => (a.from ?? 0) <= now;

/**
 * The alerts about any of these lines, from now up to `within` seconds ahead, or during [from, to]. In force first, and the heaviest of those.
 * @param stop puts the alerts that name this stop first
 */
export function alertsOf(alerts, lines, now, within = 0, stop = null, from = now) {
  const named = (a) => (stop && a.stops.includes(stop) ? 0 : 1);
  return alerts.filter((a) => (a.until ?? Infinity) > from && (a.from ?? 0) <= from + within && a.lines.some((l) => lines.includes(l)))
    .sort((a, b) => begun(b, now) - begun(a, now) || named(a) - named(b) || (begun(a, now) ? weight(a) - weight(b) : a.from - b.from) || (b.from ?? 0) - (a.from ?? 0));
}

const zone = { timeZone: 'Europe/Lisbon' };
const clock = (t) => new Date(t * 1000).toLocaleTimeString('pt-PT', { ...zone, hour: '2-digit', minute: '2-digit' });
/** When it applies: "In force until 3 January", or "Starts today at 14:00, until 00:00 on 1 January". */
export function whenWords(a, now, s, lang) {
  const day = (t) => new Date(t * 1000).toLocaleDateString(lang, { ...zone, day: 'numeric', month: 'long', ...(t - now > 300 * 86400 && { year: 'numeric' }) });
  const start = begun(a, now) ? null : day(a.from) === day(now) ? s.alertToday(clock(a.from)) : s.alertStarts(day(a.from), clock(a.from));
  if (a.until == null) return start ?? s.alertOn;
  // The hour of the end matters when it is near. Further away the day is enough, and an end at midnight is of the day before.
  const near = a.until - Math.max(now, a.from ?? 0) < 2 * 86400;
  const end = near ? (day(a.until) === day(now) ? s.until(clock(a.until)) : s.alertEnd(day(a.until), clock(a.until))) : s.alertUntil(day(a.until - 60));
  return start ? `${start}, ${end}` : `${s.alertOn} ${end}`;
}

/** The text in pieces, with the numbers of these lines marked: some alerts are about thirty lines at once. */
export function marked(text, lines) {
  return text.split(/(\b\d{4}\b)/).filter(Boolean).map((piece) => ({ piece, own: lines.includes(piece) }));
}

export class AlertList {
  /** @param app what the page lends us: el, t, now, lang, changed */
  constructor(app) { this.app = app; this.open = new Set(); this.all = false; }
  /** Another card was opened. */
  reset() { this.open.clear(); this.all = false; }

  /** @param show how many before "show all". @param lines of this card. @param name true to say which of the lines each is about */
  section(alerts, { lines, show = 2, name = false, known = true }) {
    const { el, t, changed } = this.app;
    const s = t();
    if (!alerts.length) return known ? null : el('p', { class: 'muted', textContent: s.alertsDown });
    const shown = this.all ? alerts : alerts.slice(0, show);
    return el('section', { class: 'alerts' },
      el('h2', { textContent: s.alerts(alerts.length) }),
      ...shown.map((a) => this.#alert(a, lines, name)),
      alerts.length > show && el('button', { type: 'button', class: 'show', textContent: this.all ? s.alertsFewer : s.alertsAll(alerts.length), ariaExpanded: String(this.all), onclick: () => { this.all = !this.all; changed(); } }));
  }
  #alert(a, lines, name) {
    const { el, t, now, lang, changed } = this.app;
    const s = t();
    const open = this.open.has(a.id);
    const own = a.lines.filter((l) => lines.includes(l));
    const about = name ? `${own.slice(0, 4).join(', ')}${own.length > 4 ? '…' : ''}: ` : '';
    const kind = s.alertKinds?.[a.effect] ?? s.alertKinds?.other; // the title says it, but only in Portuguese
    return el('div', { class: `alert${begun(a, now()) ? '' : ' later'}` },
      el('button', { type: 'button', ariaExpanded: String(open), onclick: () => { if (open) this.open.delete(a.id); else this.open.add(a.id); changed(); } },
        el('span', { class: 'text' }, el('strong', { textContent: about + (kind ? `${kind}. “${a.short}”` : a.short) }), el('small', { textContent: whenWords(a, now(), s, lang()) })),
        el('span', { class: 'more', textContent: open ? '−' : '+', ariaHidden: 'true' })),
      open && el('p', { class: 'words', lang: 'pt' }, ...marked(a.text || a.title, own).map(({ piece, own: mine }) => (mine ? el('strong', { textContent: piece }) : piece))),
      open && el('p', { class: 'muted', textContent: s.alertSource }));
  }
}
