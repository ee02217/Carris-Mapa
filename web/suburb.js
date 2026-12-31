// The buses of Carris Metropolitana, around Lisbon: a second operator with positions of its own.
// They show unless somebody switches them off, and load after Carris's, because they more than double what the page has to load.
// In the page their lines, stops and vehicles carry the prefix "cm:", so that they never mix with Carris's.
import { Api } from './sources.js';

export const RED = '#c61d23'; // of nearly all its lines, and unlike anything of Carris
export const suburban = (key) => String(key ?? '').startsWith('cm:');
const keyOf = (id) => (id == null ? null : `cm:${id}`);

const ALERTS = 5 * 60_000; // milliseconds between looks at the operator's alerts,
const RETRY = 60_000; // and after a failure

/** The usual questions, with the prefix on everything that comes back. */
class SuburbApi extends Api {
  async stop(id) {
    const data = await super.stop(id);
    const own = (list) => list.map((x) => ({ ...x, line: keyOf(x.line), ...(x.id != null && { id: keyOf(x.id) }) }));
    return { ...data, coming: own(data.coming), scheduled: own(data.scheduled) };
  }
  async vehicle(id) {
    const data = await super.vehicle(id);
    return { ...data, stops: data.stops.map(([stop, ...rest]) => [keyOf(stop), ...rest]) };
  }
}

export class Suburb {
  /** @param use called with each update, or null when the server cannot be reached; changed: called when the network is loaded, or everything is put away */
  constructor({ base, use, changed }) {
    Object.assign(this, { fresh: () => new SuburbApi(false, `${base}/cm`, true), use, changed, keyOf, on: false, absent: false });
    this.api = this.fresh();
    this.#empty();
  }
  #empty() { Object.assign(this, { lines: new Map(), stops: new Map(), feed: null, fits: true, last: 0, alerts: [], alertsKnown: true, alertsNext: 0 }); }

  set(on) {
    if (on === this.on) return;
    this.on = on;
    const api = this.api = this.fresh(); // whatever the earlier one still has on its way counts no more
    if (!on) { this.#empty(); this.changed(); return; }
    const wanted = () => this.api === api;
    api.run(async (data, error) => {
      if (!wanted()) return;
      if (error?.status === 404) { this.absent = true; this.set(false); return; } // this server leaves them out
      await this.#take(data, api, wanted);
    }, wanted);
  }

  async #take(data, api, wanted) {
    if (!data) {
      if (Date.now() - this.last > 25_000) this.feed = 'down';
      this.use(null);
      return;
    }
    if (data.version && data.version !== api.version) {
      const net = await api.loadNetwork(data.version);
      if (!wanted()) return;
      this.lines = new Map(net.lines.map(([id, name]) => [keyOf(id), name]));
      this.stops = new Map(net.stops.map(([id, name, lat, lon, at]) => [keyOf(id), { id: keyOf(id), name, lat, lon, lines: at.map((i) => keyOf(net.lines[i][0])) }]));
      this.changed();
    }
    await api.needShapes(data.vehicles.flatMap((v) => v.legs.map((l) => l.shape)));
    if (!wanted()) return;
    this.feed = data.feed;
    this.fits = data.fits !== false;
    const resumed = Date.now() - this.last > 25_000;
    this.last = Date.now();
    this.use(data, resumed);
    if (Date.now() >= this.alertsNext) this.#look(api, wanted);
  }

  /** The operator's alerts. Vehicles do not wait for them, and an earlier answer stays when one fails. */
  async #look(api, wanted) {
    this.alertsNext = Date.now() + RETRY;
    const got = await api.get('/alerts').catch((e) => { console.warn(`Alerts: ${e.message}`); return null; });
    if (!wanted()) return;
    this.alertsKnown = got?.known === true;
    if (!this.alertsKnown) return;
    this.alerts = got.alerts;
    this.alertsNext = Date.now() + ALERTS;
  }
}
