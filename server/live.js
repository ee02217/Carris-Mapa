// Polls the live feed once for everybody, and only while somebody is watching.
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { Matcher } from '../core/matcher.js';
import { AGEING } from '../core/playback.js';
import { pathFor } from './timetable.js';

const URL_ = 'https://gateway.carris.pt/gateway/gtfs/api/v2.11/GTFS/realtime/vehiclepositions';
export const NOT_IN_V1 = new Set(['51E', '52E', '53E', '54E', '55E']); // funiculars and the lift
const HISTORY = 360; // seconds of fixes kept, so a new visitor sees movement at once
const MAX_AHEAD = 30; // seconds a vehicle clock may run ahead of ours

export class LiveState {
  constructor({ only = null } = {}) {
    this.only = only;
    this.vehicles = new Map();
    this.version = null;
  }

  ingest(feed, timetable, now) {
    if (timetable.version !== this.version) {
      this.vehicles.clear();
      this.version = timetable.version;
    }
    for (const v of feed.vehicles) {
      const line = timetable.lines.get(v.trip?.routeId);
      if (!line || NOT_IN_V1.has(line) || (this.only && !this.only.has(line))) continue;
      const { latitude: lat, longitude: lon } = v.position ?? {};
      const t = v.timestamp;
      if (lat == null || lon == null || !t) continue;
      if (now - t > AGEING.removeAt || t - now > MAX_AHEAD) continue; // some entries are years old
      const id = v.vehicle?.id ?? v.entityId;
      let state = this.vehicles.get(id);
      if (!state) this.vehicles.set(id, (state = { id, legs: [], t: 0 }));
      if (t <= state.t) continue;

      let leg = state.legs[state.legs.length - 1];
      if (!leg || leg.trip !== v.trip.tripId) {
        const path = pathFor(timetable, v.trip);
        const shape = timetable.shapes.get(path.shape);
        leg = {
          trip: v.trip.tripId, line, headsign: path.headsign, exact: path.exact,
          shape: shape ? path.shape : null,
          matcher: shape ? new Matcher(shape.geometry) : null,
          fixes: [],
        };
        state.legs.push(leg);
      }
      const m = leg.matcher?.push({ lat, lon, t });
      leg.fixes.push([t, m?.mode === 'shape' ? +m.s.toFixed(1) : null, +lat.toFixed(6), +lon.toFixed(6)]);
      state.t = t;
    }
    for (const [id, state] of this.vehicles) {
      if (now - state.t > AGEING.removeAt) { this.vehicles.delete(id); continue; }
      for (const leg of state.legs) leg.fixes = leg.fixes.filter((f) => now - f[0] < HISTORY);
      state.legs = state.legs.filter((l) => l.fixes.length);
    }
  }

  snapshot() {
    return [...this.vehicles.values()].map(({ id, legs }) => ({
      id, legs: legs.map(({ trip, line, headsign, exact, shape, fixes }) => ({ trip, line, headsign, exact, shape, fixes })),
    }));
  }
}

export class LivePoller {
  constructor({ store, state, every = 5000, idleAfter = 30_000, log = console }) {
    Object.assign(this, { store, state, every, idleAfter, log });
    this.lastWatched = 0;
    this.running = false;
    this.lastOk = null;
    this.error = null;
    this.ready = null;
  }

  /** Call on every request for live data. Resolves once there is a first answer. */
  watch() {
    this.lastWatched = Date.now();
    if (!this.running) {
      this.running = true;
      this.ready = this.poll();
      this.loop();
    }
    return this.ready;
  }

  async loop() {
    await this.ready;
    while (Date.now() - this.lastWatched < this.idleAfter) {
      await new Promise((r) => setTimeout(r, this.every));
      await this.poll();
    }
    this.running = false;
  }

  async poll() {
    try {
      if (!this.store.current) throw new Error(this.store.error ?? 'Timetable is still loading');
      const res = await fetch(URL_, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const feed = decodeVehiclePositions(new Uint8Array(await res.arrayBuffer()));
      this.state.ingest(feed, this.store.current, Date.now() / 1000);
      this.lastOk = Date.now();
      this.error = null;
    } catch (e) {
      this.error = e.cause?.message ?? e.message;
      this.log.error(`Live feed: ${this.error}`);
    }
  }
}
