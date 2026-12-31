// Everything the page asks of our server. Each city has its own addresses, and the
// demo is the same set under /demo, so both go through identical code.
import { buildShape, unpackPoints } from '../core/shape.js';

export class Api {
  /** @param {boolean} whole ask for all paths at once, which pays off when most are needed anyway */
  constructor(demo, base = '/api', whole = false) {
    this.whole = whole;
    this.packed = {}; // shape id -> points as sent, or a promise of all of them
    this.base = demo ? `${base}/demo` : base;
    this.version = null;
    this.cursor = '';
    this.shapes = new Map(); // shape id -> geometry, or null when the server has none
    this.lines = new Map();
  }

  /** `live` answers may be shared on the way here, but never come from this browser's own store. */
  async get(path, live = false) {
    const res = await fetch(this.base + path, { signal: AbortSignal.timeout(20_000), cache: live ? 'no-store' : 'default' });
    if (!res.ok) throw Object.assign(new Error(`${path}: HTTP ${res.status}`), { status: res.status });
    return res.json();
  }

  /** Calls back while it is wanted: with an update, or with null and the error when the server cannot be reached. */
  async run(onUpdate, wanted = () => true) {
    let every = 5000;
    let failures = 0;
    while (wanted()) {
      try {
        const data = await this.get(`/live?after=${this.cursor}`, true);
        await onUpdate(data);
        if (!wanted()) return;
        this.cursor = data.cursor; // only once it has been used, so a failure repeats it
        every = data.every ?? every; // no point in asking more often than the server looks
        failures = 0;
      } catch (e) {
        console.warn(`Live data: ${e.message}`);
        await onUpdate(null, e);
        if (!wanted()) return;
        failures++;
      }
      // Ask less often while the server is in trouble, up to every 30 s or so, and not all pages together.
      const wait = failures ? Math.min(30_000, 5000 * 2 ** (failures - 1)) * (0.8 + Math.random() * 0.4) : every;
      await new Promise((r) => setTimeout(r, wait));
      // A hidden page stops asking, so the server can stop polling Carris.
      if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
    }
  }

  async loadNetwork(version) {
    // The paths come at the same time. If they fail, needShapes asks for those it needs.
    const packed = this.whole ? this.get(`/shapes/${encodeURIComponent(version)}`).catch(() => ({})) : {};
    const net = await this.get(`/network/${encodeURIComponent(version)}`);
    this.packed = packed;
    this.version = version;
    this.shapes.clear();
    this.lines.clear();
    return net;
  }

  /** Fetches the paths we do not have yet, all groups at the same time. */
  async needShapes(ids) {
    const packed = await this.packed;
    const add = (id, points) => this.shapes.set(id, points ? Object.assign(buildShape(points), { points }) : null);
    const missing = [...new Set(ids)].filter((id) => id && !this.shapes.has(id)).sort();
    for (const id of missing) if (packed[id]) add(id, unpackPoints(packed[id]));
    const rest = missing.filter((id) => !packed[id]);
    await Promise.all(Array.from({ length: Math.ceil(rest.length / 60) }, async (_, i) => {
      const part = rest.slice(i * 60, (i + 1) * 60);
      const got = await this.get(`/shapes/${encodeURIComponent(this.version)}?ids=${part.map(encodeURIComponent).join()}`);
      for (const id of part) add(id, got[id] && unpackPoints(got[id]));
    }));
  }

  async line(name) {
    if (!this.lines.has(name)) {
      const info = await this.get(`/line/${encodeURIComponent(this.version)}/${encodeURIComponent(name)}`);
      await this.needShapes(info.shapes);
      this.lines.set(name, info);
    }
    return this.lines.get(name);
  }

  /** The timetable of the next few hours, by the number of the hour since 1970. */
  plan(hour) { return this.get(`/plan/${hour}`); }

  /** The stops a vehicle still has to reach, with estimates. */
  vehicle(id) { return this.get(`/vehicle/${encodeURIComponent(this.version)}/${encodeURIComponent(id)}`, true); }

  stop(id) { return this.get(`/stop/${encodeURIComponent(this.version)}/${encodeURIComponent(id)}`, true); }
}
