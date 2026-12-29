// Two sources with the same output: live data from our server, and the demo.
// Each calls back with {now, feedOk, version, vehicles} and can load a shape.
import { Matcher } from '../core/matcher.js';
import { buildShape, pointAt, toLatLon } from '../core/shape.js';

export class LiveSource {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.shapes = new Map();
  }
  start() { this.poll(); }
  async poll() {
    try {
      const res = await fetch('/api/live', { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await this.onUpdate(await res.json());
    } catch (e) {
      console.warn(`Live data: ${e.message}`);
      this.onUpdate({ feedOk: false });
    }
    // A hidden tab stops asking, so the server can stop polling Carris.
    if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
    setTimeout(() => this.poll(), 5000);
  }
  shape(version, id) {
    const key = `${version}/${id}`;
    if (!this.shapes.has(key)) {
      const loading = fetch(`/api/shapes/${encodeURIComponent(version)}/${encodeURIComponent(id)}`)
        .then((r) => { if (!r.ok) throw new Error(`Shape ${id}: HTTP ${r.status}`); return r.json(); })
        .then((points) => ({ points, geometry: buildShape(points) }));
      loading.catch(() => this.shapes.delete(key)); // ask again next time
      this.shapes.set(key, loading);
    }
    return this.shapes.get(key);
  }
}

// The demo copies the measured habits of the real feed: a fix about every 40 s,
// already about 45 s old, with GPS noise and one detour. It goes through the
// same snapping and playback code as live data.
const EVERY = 40;
const LATE = 45;
export class DemoSource {
  constructor(onUpdate) { this.onUpdate = onUpdate; this.shapes = new Map(); }

  async start() {
    const { shapes } = await (await fetch('/demo/shapes.json')).json();
    for (const s of shapes) this.shapes.set(s.id, { ...s, geometry: buildShape(s.points) });
    const now = Date.now() / 1000;
    this.vehicles = shapes.flatMap((s, k) => [0.12, 0.38, 0.62, 0.86].map((f, i) => ({
      id: `demo-${k}-${i}`, shape: s.id, trip: 0, s: f * this.shapes.get(s.id).geometry.length,
      t: now - 400 - ((k * 7 + i * 13) % EVERY), detour: s.line === '736' && i === 1, legs: [],
    })));
    const tick = () => {
      const time = Date.now() / 1000;
      for (const v of this.vehicles) while (v.t + EVERY + LATE <= time) this.step(v, time);
      this.onUpdate({ now: time, feedOk: true, version: 'demo', vehicles: this.vehicles.map(({ id, legs }) => ({ id, legs })) });
    };
    tick();
    setInterval(tick, 2000);
  }

  step(v, now) {
    v.t += EVERY;
    let shape = this.shapes.get(v.shape);
    if (v.s >= shape.geometry.length) { // turn round: a new trip on the opposite path
      shape = [...this.shapes.values()].find((s) => s.line === shape.line && s.id !== shape.id);
      Object.assign(v, { shape: shape.id, trip: v.trip + 1, s: 0 });
    }
    const trip = `${v.id}-${v.trip}`;
    let leg = v.legs[v.legs.length - 1];
    if (leg?.trip !== trip) {
      leg = { trip, line: shape.line, headsign: shape.headsign, shape: shape.id, fixes: [] };
      Object.defineProperty(leg, 'matcher', { value: new Matcher(shape.geometry) });
      v.legs.push(leg);
    }
    const p = pointAt(shape.geometry, v.s);
    const off = v.detour && Math.floor(v.t / 240) % 2 ? 160 : 0;
    const side = ((p.heading + 90) * Math.PI) / 180;
    const [lat, lon] = toLatLon(
      p.x + Math.sin(side) * off + (Math.random() - 0.5) * 12, p.y + Math.cos(side) * off + (Math.random() - 0.5) * 12,
    );
    const m = leg.matcher.push({ lat, lon, t: v.t });
    leg.fixes.push([v.t, m.mode === 'shape' ? m.s : null, lat, lon]);
    leg.fixes = leg.fixes.filter((f) => now - f[0] < 360);
    v.legs = v.legs.filter((l) => l.fixes.length);
    v.s += EVERY * 4.5 * (0.3 + Math.random() * 1.4); // stops and traffic
  }

  shape(_, id) { return Promise.resolve(this.shapes.get(id)); }
}
