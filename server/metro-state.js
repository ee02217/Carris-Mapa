// The state of each line of the Lisbon metro, from its official service (EstadoServicoML).
// It needs a free account: the key and secret are settings of the server, and are never sent
// to a page or written to the log. Without them, or when the service fails, the metro is
// shown by its timetable alone. Where the trains are is worked out in metro-live.js.
import { trainsBetween } from './schedule.js';
import { atMost } from './protect.js';

const BASE = 'https://api.metrolisboa.pt:8243';
const EVERY = 60_000; // milliseconds between looks, and only while somebody has the map open
const VALID = 5 * 60_000; // milliseconds an answer is believed when no newer one comes
const REST = 3600; // seconds that planned trains are left out ahead while a line stands still: nobody says until when
const LINES = { Az: 'azul', Am: 'amarela', Vd: 'verde', Vm: 'vermelha' }; // our line -> its name in the answers

/** The beginning of an answer we cannot use, for the log: what the service sends when it has trouble is not documented. */
export const excerpt = (answer) => (JSON.stringify(answer) ?? '').slice(0, 200);

/** What the metro says about each line that is not normal: line -> text. Normal, as measured, is "Ok" and "normal". */
export function troubled(answer) {
  const { resposta } = answer;
  const out = new Map();
  if (!resposta || typeof resposta !== 'object') throw new Error(`no state of the lines in the answer ${excerpt(answer)}`);
  for (const [line, name] of Object.entries(LINES)) {
    const [text, short] = [resposta[name], resposta[`${name}_curta`]].map((x) => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : ''));
    if (!text && !short) throw new Error(`no state of line ${line} in the answer ${excerpt(answer)}`);
    if (text && text.toLowerCase() !== 'ok') out.set(line, text.slice(0, 300));
    else if (short && short.toLowerCase() !== 'normal') out.set(line, short.slice(0, 300));
  }
  return out;
}

/**
 * True when no platform of the line expects a train. A platform without trains says "--" for all three.
 * Only stations of this line alone count, because the answer does not name the line. Anything unclear is false.
 */
export function noArrivals({ resposta }, line, stops) {
  if (!Array.isArray(resposta)) return false;
  const own = resposta.filter(({ stop_id: id }) => { const s = stops.get(id); return s?.lines.size === 1 && s.lines.has(line); });
  return own.length > 0 && own.every((r) => [r.tempoChegada1, r.tempoChegada2, r.tempoChegada3].every((x) => x === '--'));
}

export class MetroState {
  constructor({ key = process.env.METRO_LISBOA_KEY, secret = process.env.METRO_LISBOA_SECRET, base = BASE, log = console } = {}) {
    Object.assign(this, { key: key?.trim(), secret: secret?.trim(), base, log });
    this.token = null; // { value, until }
    this.asked = -Infinity;
    this.answered = -Infinity;
    this.lines = new Map(); // line -> { text, from, quiet: looks in a row without any arrival }
    this.error = null;
    this.failing = null; // when it began to fail, in milliseconds
  }

  get ready() { return Boolean(this.key && this.secret); }
  /** False when nothing recent is known, so the page has to say that it only has the timetable. */
  known(now = Date.now()) { return now - this.answered < VALID; }

  /** True when it has failed for a while, although somebody was looking. Then a strike cannot be told from a normal day. */
  silent(now = Date.now()) { return this.failing != null && now - this.failing >= VALID && !this.known(now); }

  async #call(path, options) {
    const res = await fetch(this.base + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      const { fault } = await atMost(res, 1e5).json().catch(() => ({}));
      const why = fault?.code ? ` (${fault.code} ${String(fault.message ?? '').slice(0, 100)})` : '';
      throw Object.assign(new Error(`${path.split('?')[0]}: HTTP ${res.status}${why}`), { status: res.status });
    }
    return atMost(res, 2e6).json();
  }
  async #login() {
    const got = await this.#call('/token', {
      method: 'POST', body: 'grant_type=client_credentials',
      headers: { authorization: `Basic ${Buffer.from(`${this.key}:${this.secret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
    });
    if (typeof got.access_token !== 'string') throw new Error('/token: no token in the answer');
    this.token = { value: got.access_token, until: Date.now() + ((Number(got.expires_in) || 300) - 30) * 1000 };
  }
  async ask(what) {
    if (!this.token || this.token.until < Date.now()) await this.#login();
    const get = () => this.#call(`/estadoServicoML/1.0.1/${what}`, { headers: { authorization: `Bearer ${this.token.value}`, accept: 'application/json' } });
    try { return await get(); } catch (e) {
      if (e.status !== 401) throw e;
      await this.#login(); // the token ended early
      return get();
    }
  }

  /** Looks again when it is time. Nobody waits for it. */
  watch(timetable) {
    if (!this.ready || !timetable || Date.now() - this.asked < EVERY) return;
    this.asked = Date.now();
    this.look(timetable).catch((e) => {
      const message = e.cause?.message ?? e.message;
      this.failing ??= Date.now();
      if (message !== this.error) this.log.error(`Lisbon metro service: ${message}`);
      this.error = message;
    });
  }

  async look(timetable) {
    const trouble = troubled(await this.ask('estadoLinha/todos'));
    // The waiting times are asked for only when a line is not normal.
    const waits = trouble.size ? await this.ask('tempoEspera/Estacao/todos').catch(() => null) : null;
    const now = Date.now();
    const earlier = this.known(now) ? this.lines : new Map();
    this.lines = new Map([...trouble].map(([line, text]) => {
      const { from = Math.floor(now / 1000), quiet = 0 } = earlier.get(line) ?? {};
      return [line, { text, from, quiet: waits && noArrivals(waits, line, timetable.stops) ? quiet + 1 : 0 }];
    }));
    this.answered = now;
    if (this.error) this.log.info('Lisbon metro service: answers again');
    this.error = null;
    this.failing = null;
  }

  /** Notices as in core/notices.js, with the words of the metro. Lines that say the same share one. */
  notices(timetable, now = Date.now() / 1000) {
    const silent = this.silent(now * 1000);
    if (!timetable || (!silent && (!this.lines.size || !this.known(now * 1000)))) return [];
    // At night, when no train is planned anyway, there is nothing to tell.
    const planned = new Set(trainsBetween(timetable, now, now + 1800).patterns.map((p) => p.line));
    const until = Math.ceil((now + REST) / 900) * 900; // in quarters of an hour, so that it does not change at each look
    if (silent) return planned.size ? [{ kind: 'metro', lines: null, from: Math.floor(this.failing / 1000), until, reason: 'silent', warn: true }] : [];
    const out = new Map();
    for (const [line, { text, from, quiet }] of this.lines) {
      if (!planned.has(line)) continue;
      const warn = quiet < 2; // stopped only when two looks in a row found no arrival
      const same = `${warn} ${text}`;
      if (out.has(same)) { const n = out.get(same); n.lines.push(line); n.from = Math.min(n.from, from); } else out.set(same, { kind: 'metro', lines: [line], from, until, reason: 'operator', warn, text });
    }
    return [...out.values()];
  }
}
