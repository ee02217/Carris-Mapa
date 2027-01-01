// Going somewhere: where from, the ways to get there, and the steps of one of them.
// The ways are worked out here in the page. The start and the destination are not sent
// anywhere. To show the coming bus, the page asks about the stop where one gets on.
import maplibregl from './maplibre.js';
import { noticesFor, withoutHalted } from '../core/notices.js';
import { network, plan } from '../core/planner.js';
import { pointAt, stopPositions, toLatLon, toMetres } from '../core/shape.js';
import { t } from './i18n.js';
import { bare, filterOf, timetabled } from './metro.js';
import { suburban } from './suburb.js';

const FRESH = 120_000; // milliseconds a known position of the person is good for
const SOON = 3 * 3600; // seconds ahead: notices that begin by then are shown with the ways
const REDO = 60; // seconds after which the list of ways is worked out again
const hhmm = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' });
const clock = (unix) => hhmm.format(unix * 1000);
const minutes = (seconds) => Math.max(1, Math.round(seconds / 60));
const empty = { type: 'FeatureCollection', features: [] };

export class Trips {
  constructor(app) {
    this.app = app;
    this.trip = null; // { to, from, ask, ways, state, chosen, at, live }
    this.me = null; // { lat, lon, t }, kept in this page only
    this.net = null; // { hour, version, net, notes }
    this.marks = [];
    setInterval(() => this.#refresh(), 7000);
  }

  get active() { return Boolean(this.trip); }
  /** True while the next tap on the map, or the next search, chooses where to start. */
  get choosing() { return this.app.picked()?.type === 'trip' && Boolean(this.trip?.ask) && this.trip.ask !== 'locating'; }
  get way() { return this.trip?.chosen == null ? null : this.trip.ways[this.trip.chosen]; }
  /** The lines of the way on the map, so that all others can be left out, or null. */
  get lines() { const legs = (this.way ?? this.trip?.ways?.[0])?.legs; return legs?.length ? new Set(legs.map((l) => l.line)) : null; }
  get vehicle() { return this.trip?.live?.id ?? null; }

  end() { if (this.trip) { this.trip = null; this.draw(); } }
  seen({ latitude: lat, longitude: lon }) { this.me = { lat, lon, t: Date.now() }; }

  goTo(place) {
    this.app.clearLine();
    this.trip = { to: place, from: null, ask: 'locating', ways: null, state: null, chosen: null, live: null };
    this.app.open({ type: 'trip' });
    if (this.me && Date.now() - this.me.t < FRESH) this.#fromMe(); else this.locate();
  }
  locate() {
    const { trip } = this;
    trip.ask = 'locating';
    this.app.changed();
    const failed = () => { if (this.trip === trip && trip.ask === 'locating') { trip.ask = 'unknown'; this.app.changed(); } };
    if (!navigator.geolocation) { failed(); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      this.seen(coords);
      if (this.trip === trip && trip.ask === 'locating') this.#fromMe();
    }, failed, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
  }
  #fromMe() {
    const [x, y] = toMetres(this.me.lat, this.me.lon);
    const near = !this.app.api.version || [...this.app.stops().values()].some((s) => { const [a, b] = toMetres(s.lat, s.lon); return Math.hypot(a - x, b - y) < 2500; });
    if (!near) { this.trip.ask = 'far'; this.app.changed(); return; }
    this.startFrom({ ...this.me, me: true });
  }
  startFrom(place) {
    Object.assign(this.trip, { from: place, ask: null, ways: null, chosen: null, live: null });
    this.#search();
  }

  // --- Working out the ways ---

  async #network() {
    const { api, now, stop, nets, suburb } = this.app;
    const hour = Math.floor(now() / 3600);
    const notices = this.app.notices();
    if (this.net?.hour === hour && this.net.notices === notices && this.net.version === api.version && this.net.suburb === (suburb?.on ? suburb.api.version : false) && !this.net.left.some(([, why]) => why === 'missing')) return this.net;
    const around = suburb?.on ? suburb.api : null;
    const [bus, far, ...others] = await Promise.all([api.plan(hour), around?.plan(hour).catch(() => null), ...[...nets.values()].map((n) => n.api.plan(hour).catch(() => null))]);
    // Right after opening the page its stops may still be on their way.
    for (let i = 0; bus.stops.length && !(api.version === bus.version && stop(bus.stops[0])); i++) {
      if (i === 60) throw new Error('the page has no stops yet');
      await new Promise((r) => setTimeout(r, 250));
    }
    const parts = [{ data: withoutHalted(bus, 'live', notices), stopOf: stop }];
    const left = []; // what cannot be part of the ways, and why
    if (around) {
      if (far?.inForce && far.version === around.version) parts.push({ data: withoutHalted(far, 'cm', notices), stopOf: (id) => suburb.stops.get(id), prefix: 'cm:' });
      else left.push(['cm', far && !far.inForce ? 'expired' : 'missing']);
    }
    for (const [i, net] of [...nets.values()].entries()) {
      const data = others[i];
      if (data?.inForce && net.api.version !== data.version) await net.look().catch(() => {}); // its stations are not loaded yet
      if (data?.inForce && net.api.version === data.version) parts.push({ data: withoutHalted(data, net.kind, notices), stopOf: (id) => net.stops.get(id), prefix: net.keyOf('') });
      else left.push([net.kind, data && !data.inForce ? 'expired' : 'missing']);
    }
    this.net = { hour, notices, version: bus.version, suburb: around ? around.version : false, net: network(parts), expired: !bus.inForce, ended: bus.ended, left };
    return this.net;
  }
  async #search() {
    const { trip } = this;
    trip.state = 'planning';
    this.app.changed();
    try {
      const { net } = await this.#network();
      await new Promise((r) => setTimeout(r, 20)); // let the page show that it is searching
      if (this.trip !== trip || !trip.from) return;
      trip.at = this.app.now();
      trip.ways = plan(net, trip.from, trip.to, trip.at);
      trip.state = 'done';
    } catch (e) {
      console.warn(`Trip: ${e.message}`);
      if (this.trip !== trip) return;
      trip.state = 'failed';
    }
    if (trip.chosen != null) return;
    this.app.changed();
    this.#fit(trip.ways?.[0]);
  }
  async #refresh() {
    const { trip } = this;
    if (!trip || document.hidden) return;
    if (trip.chosen == null) {
      if (trip.state !== 'done' || this.app.now() - trip.at < REDO || this.app.picked()?.type !== 'trip') return;
      try {
        const { net } = await this.#network();
        if (this.trip !== trip || trip.chosen != null || !trip.from) return;
        trip.at = this.app.now();
        trip.ways = plan(net, trip.from, trip.to, trip.at);
        this.app.changed();
      } catch (e) { console.warn(`Trip: ${e.message}`); }
      return;
    }
    const { way } = this;
    // The vehicle to wait for next: of the first ride that has not left yet. Ferries and trains send no positions, and only one metro announces its trains.
    const known = (l) => !timetabled(l.line) || Boolean(this.app.netOf(l.line)?.liveLines.has(l.line));
    const k = way.legs.findIndex((l) => l.board > this.app.now() - (timetabled(l.line) ? 60 : 300) && known(l));
    const leg = way.legs[k];
    if (!leg) { trip.live = null; return; }
    const net = this.app.netOf(leg.line);
    try {
      if (net) {
        const { coming } = await net.api.stop(bare(leg.stops[0].id));
        if (this.trip !== trip || this.way !== way) return;
        // Trains have no timetabled number, so take the first one from about the planned time that goes far enough.
        const from = Math.max(this.app.now(), leg.board - 120, k ? way.legs[k - 1].alight : 0);
        const found = coming.find((c) => net.keyOf(c.line) === leg.line && c.eta >= from && c.then.includes(bare(leg.stops.at(-1).id)));
        trip.live = found ? { ...found, id: found.id && net.keyOf(found.id), leg, metro: true } : null;
        this.app.changed();
        return;
      }
      const { coming } = await this.app.sourceOf(leg.line).stop(bare(leg.stops[0].id));
      if (this.trip !== trip || this.way !== way) return;
      const same = coming.filter((c) => c.line === leg.line && c.eta != null && !c.ends && !c.maybe && (k === 0 || c.eta >= way.legs[k - 1].alight));
      // The very trip, or else the next vehicle going the same way.
      const found = same.find((c) => c.trip === leg.trip) ?? same.find((c) => c.dest === leg.dest);
      trip.live = found ? { ...found, leg } : null;
    } catch (e) { console.warn(e.message); }
    this.app.changed();
  }
  #choose(i) {
    Object.assign(this.trip, { chosen: i, live: null });
    this.app.changed();
    this.app.toTop();
    if (i != null) { this.#fit(this.way); this.#refresh(); }
  }

  // --- On the map ---

  addLayers(before) {
    const { map } = this.app;
    map.addSource('trip', { type: 'geojson', data: empty });
    const layout = { 'line-join': 'round', 'line-cap': 'round' };
    const width = ['interpolate', ['linear'], ['zoom'], 11, 4, 16, 8];
    map.addLayer({ id: 'trip-edge', type: 'line', source: 'trip', filter: ['!', ['get', 'walk']], layout, paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 7, 16, 12] } }, before);
    map.addLayer({ id: 'trip', type: 'line', source: 'trip', filter: ['!', ['get', 'walk']], layout, paint: { 'line-color': ['get', 'colour'], 'line-width': width } }, before);
    map.addLayer({ id: 'trip-walk', type: 'line', source: 'trip', filter: ['get', 'walk'], layout, paint: { 'line-color': ['get', 'colour'], 'line-width': 4, 'line-dasharray': [0.2, 1.8] } }, before);
  }
  #colour(line) { return this.app.colourOf(line) ?? (this.app.badge(line).classList.contains('tram') ? '#c98a00' : '#1558c0'); }

  /** The part of a line's path between two stops, or straight from stop to stop when it has none. */
  #path(leg) {
    const own = this.app.sourceOf(leg.line).shapes.get(bare(leg.shape));
    const at = own && stopPositions(own, leg.all);
    if (!at) return leg.stops.map((s) => [s.lon, s.lat]);
    const [a, b] = [at[leg.i], at[leg.j]];
    const end = (s) => { const p = pointAt(own, s); return toLatLon(p.x, p.y).reverse(); };
    const between = [];
    own.cum.forEach((d, i) => { if (d > a && d < b) between.push(toLatLon(own.xs[i], own.ys[i]).reverse()); });
    return [end(a), ...between, end(b)];
  }
  async #needPaths(way) {
    const { sourceOf } = this.app;
    const legs = way.legs.filter((l) => l.shape);
    await Promise.all([...new Set(legs.map((l) => sourceOf(l.line)))].map((source) => source.needShapes(legs.filter((l) => sourceOf(l.line) === source).map((l) => bare(l.shape)))));
  }
  draw() {
    const { map } = this.app;
    const { trip } = this;
    const way = trip && (this.way ?? trip.ways?.[0]);
    const key = trip ? [trip.to.lat, trip.to.lon, trip.from?.lat, trip.from?.lon, way?.leave, way?.arrive, way?.legs.map((l) => l.trip).join()].join() : '';
    if (key === this.drawn || !map.getSource('trip')) return;
    this.drawn = key;
    for (const m of this.marks) m.remove();
    this.marks = [];
    const mark = (p, kind) => {
      const e = this.app.el('div', { class: `mark ${kind}` });
      this.marks.push(new maplibregl.Marker({ element: e }).setLngLat([p.lon, p.lat]).addTo(map));
    };
    if (trip) { mark(trip.to, 'to'); if (trip.from) mark(trip.from, 'from'); }
    for (const id of ['metro', 'train', 'tram']) if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', way ? 0.25 : 1);
    if (!way) { map.getSource('trip').setData(empty); return; }
    const paint = () => {
      const line = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
      map.getSource('trip').setData({ type: 'FeatureCollection', features: [
        ...way.walks.filter((w) => w.seconds > 20).map((w) => line([[w.from.lon, w.from.lat], [w.to.lon, w.to.lat]], { walk: true, colour: document.documentElement.dataset.theme === 'dark' ? '#dfe8f0' : '#1d2329' })),
        ...way.legs.map((l) => line(this.#path(l), { walk: false, colour: this.#colour(l.line) })),
      ] });
    };
    this.#needPaths(way).then(() => { if (this.drawn === key) paint(); }, (e) => { console.warn(e.message); this.drawn = null; });
  }
  fit() { this.#fit(this.way ?? this.trip?.ways?.[0]); }
  #fit(way) {
    if (!way || this.app.picked()?.type !== 'trip') return;
    const bounds = new maplibregl.LngLatBounds();
    for (const w of way.walks) for (const p of [w.from, w.to]) bounds.extend([p.lon, p.lat]);
    for (const l of way.legs) for (const s of l.stops) bounds.extend([s.lon, s.lat]);
    const { map } = this.app;
    if (!this.app.phone()) { map.fitBounds(bounds, { pitch: 30, maxZoom: 16, padding: { top: 60, bottom: 60, left: 450, right: 60 } }); return; }
    // Between the search box and the panel, seen from straight above so that all of it is really in view.
    const { top, bottom } = this.app.room();
    const height = map.getContainer().clientHeight;
    const padding = { top: top + 20, bottom: bottom + 55 /* the line with the credits */, left: 30, right: 60 };
    const over = padding.top + padding.bottom + 90 - height; // a very low screen: let the search box cover some
    if (over > 0) { padding.top = Math.max(15, padding.top - over); padding.bottom = Math.min(padding.bottom, Math.max(0, height - padding.top - 60)); }
    map.fitBounds(bounds, { pitch: 0, maxZoom: 16, padding });
  }

  // --- In the panel ---

  #badge(line) { return timetabled(line) ? this.app.netBadge(line) : this.app.badge(line); }
  #leave(way) {
    const s = t();
    const left = way.leave - this.app.now();
    if (!way.legs.length || Math.abs(left) < 60) return s.leaveNow;
    if (left < 0) return s.missed;
    return left < 3600 ? s.leaveIn(Math.floor(left / 60)) : s.leaveAt(clock(way.leave));
  }

  panel() {
    const { trip } = this;
    if (!trip) return null;
    const { el, heading, muted } = this.app;
    const s = t();
    const top = heading(el('h1', { textContent: s.goTo(trip.to.name ?? s.pin.toLowerCase()) }));
    if (trip.ask === 'locating') return [top, muted(s.locating), el('div', { class: 'actions' }, el('button', { type: 'button', textContent: s.chooseStart, onclick: () => { trip.ask = 'choose'; this.app.changed(); } }))];
    if (trip.ask) {
      return [
        top, trip.ask !== 'choose' && muted(trip.ask === 'far' ? s.startFar : s.startUnknown),
        el('h2', { textContent: s.chooseStart }), el('p', { textContent: s.chooseHow }),
        el('div', { class: 'actions' }, el('button', { type: 'button', textContent: s.searchStart, onclick: () => this.app.search() }),
          el('button', { type: 'button', textContent: s.useMe, onclick: () => this.locate() })),
      ];
    }
    if (this.way) return this.#steps(top);
    const start = el('button', { type: 'button', class: 'item start', onclick: () => { trip.ask = 'choose'; this.app.changed(); } },
      el('span', { class: 'text' }, el('small', { textContent: s.startAt }), trip.from.me ? s.me : trip.from.name ?? s.pin), el('span', { class: 'when', textContent: s.change }));
    if (trip.state === 'planning') return [top, start, muted(s.planning)];
    if (trip.state === 'failed') return [top, start, muted(s.planFailed), this.#again()];
    return [
      top, start, ...this.#warnings(trip.ways),
      !trip.ways.length && !this.net.expired && muted(s.noWay),
      trip.ways.length > 0 && el('h2', { textContent: s.pick }),
      el('ul', { class: 'ways' }, ...trip.ways.map((w, i) => el('li', {}, this.#option(w, i)))),
    ];
  }
  /** The folded panel of a chosen way: what to do next. */
  bar(unfold) {
    const { way } = this;
    if (!way) return null;
    const { el, now } = this.app;
    const s = t();
    const leg = way.legs.find((l) => l.alight > now());
    const on = leg && leg.board <= now(); // by the timetable
    const last = leg?.stops[leg.stops.length - 1].name;
    return el('button', { type: 'button', class: 'item bar', onclick: unfold },
      leg ? this.#badge(leg.line) : el('span', { class: 'foot' }),
      el('span', { class: 'text' }, leg ? (on ? s.getOff(last) : leg.stops[0].name) : s.walkTo(this.trip.to.name ?? s.pin.toLowerCase()),
        el('small', { textContent: `${on || !leg ? '' : `${this.#leave(way)}, `}${s.arrives(clock(way.arrive))}${this.#ended([way]) ? ` (${s.endedShort})` : ''}` })),
      leg && el('span', { class: 'when', textContent: clock(on ? leg.alight : leg.board) }));
  }
  #again() { return this.app.el('div', { class: 'actions' }, this.app.el('button', { type: 'button', textContent: t().again, onclick: () => { Object.assign(this.trip, { chosen: null, live: null }); this.#search(); } })); }
  /** True when these ways use buses by a timetable that is over. */
  #ended(ways) { return Boolean(this.net.ended) && ways.some((w) => w.legs.some((l) => !timetabled(l.line) && !suburban(l.line))); }
  #warnings(ways) {
    const misfit = ways.some((w) => w.legs.some((l) => !timetabled(l.line) && !this.app.fits(l.line)));
    const s = t();
    const notice = (textContent) => this.app.el('p', { class: 'notice', textContent });
    return [
      this.net.expired ? notice(s.expired) : this.#ended(ways) ? notice(s.timetableEnded(this.app.dayName(this.net.ended))) : misfit && notice(s.misfit),
      ...this.#told(ways).map((n) => this.app.noticeBox(n, this.way ? '' : s.leftOut)),
      this.way && this.app.alertsOnWay(this.way),
      ...this.net.left.map(([kind, why]) => this.app.muted(s[kind + (why === 'expired' ? 'Expired' : 'Missing')])),
    ];
  }
  /** Notices to show: about the chosen way if it uses such a line, and before choosing about all that was left out. */
  #told(ways) {
    const { now } = this.app;
    const all = this.app.notices();
    const used = (n) => ways.some((w) => w.legs.some((l) => noticesFor([n], timetabled(l.line) ?? (suburban(l.line) ? 'cm' : 'live'), bare(l.line), l.board, l.alight).length));
    return all.filter((n) => (n.kind !== 'cm' || this.app.suburb?.on) && (used(n) || (!this.way && !n.warn && n.from < now() + SOON && now() < n.until)));
  }
  #option(way, i) {
    const { el } = this.app;
    const s = t();
    const foot = (seconds) => el('span', { class: 'foot', textContent: `${minutes(seconds)}`, ariaLabel: s.onFoot(minutes(seconds)) });
    const chain = [];
    way.walks.forEach((w, k) => {
      if (w.seconds > 90 || !way.legs.length) chain.push(foot(w.seconds));
      if (way.legs[k]) chain.push(this.#badge(way.legs[k].line));
    });
    return el('button', { type: 'button', class: 'item way', onclick: () => this.#choose(i) },
      el('span', { class: 'text' },
        way.tags.length ? el('span', { class: 'tags' }, ...way.tags.map((x) => el('span', { class: 'tag', textContent: s[x] }))) : null,
        el('span', { class: 'chain' }, ...chain),
        el('small', { textContent: `${this.#leave(way)}, ${s.arrives(clock(way.arrive))}` })),
      el('span', { class: 'when', textContent: s.total(minutes(way.arrive - way.leave)) }), el('span', { class: 'more', textContent: '›', ariaHidden: 'true' }));
  }
  #steps(top) {
    const { el, muted, now, duration } = this.app;
    const { way, trip } = this;
    const s = t();
    const step = (icon, title, detail, when, more = null) => el('li', { class: 'step' }, el('div', { class: 'item' }, icon, el('span', { class: 'text' }, title, detail && el('small', { textContent: detail }), more), when && el('span', { class: 'when', textContent: when })));
    const steps = [];
    const foot = (w, name) => {
      if (w.seconds < 30) return;
      const metres = Math.max(50, Math.round((w.seconds * 1.2) / 50) * 50);
      steps.push(step(el('span', { class: 'foot' }), s.walkTo(name), s.walkHow(minutes(w.seconds), metres < 1000 ? `${metres} m` : `${(metres / 1000).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 })} km`)));
    };
    way.walks.forEach((w, k) => {
      const leg = way.legs[k];
      const ferry = leg && timetabled(leg.line) === 'ferry';
      const nameAt = (stop) => (ferry ? s.terminal(stop.name) : leg && filterOf(leg.line) === 'train' ? s.railway(stop.name) : stop.name); // stations nearby have the same names
      foot(w, leg ? nameAt(leg.stops[0]) : trip.to.name ?? s.pin.toLowerCase());
      if (!leg) return;
      const live = trip.live?.leg === leg ? trip.live : null;
      const wait = live && (live.eta - now()) / 60;
      const tight = live && live.trip === leg.trip && k === 0 && live.eta < now() + w.seconds && now() < leg.board;
      const more = el('span', {},
        leg.later.length ? el('small', { textContent: s.nextOnes(leg.later.map(clock).join(', ')) }) : null,
        live?.metro ? el('button', { type: 'button', class: 'live', disabled: !live.id, onclick: () => this.app.openVehicle(live.id, 'follow') }, s.metroTrain(clock(live.eta), Math.round(wait))) : null,
        live && !live.metro ? el('button', { type: 'button', class: 'live', onclick: () => this.app.openVehicle(live.id, 'follow') },
          s.liveAt(bare(live.line), Math.max(0, Math.round(wait))), el('small', { textContent: `${s.stopsAway(live.stopsAway)}, ${s.ago(duration(Math.round(Math.max(0, now() - live.t) / 5) * 5))}` })) : null,
        tight ? el('small', { textContent: s.tight }) : null,
        live && !live.metro && this.app.fits(leg.line) && live.trip !== leg.trip && live.eta > leg.board + 180 ? el('small', { textContent: s.unseen(clock(leg.board)) }) : null);
      steps.push(step(this.#badge(leg.line), s.towards((ferry ? leg.stops[leg.stops.length - 1].name : leg.dest) ?? ''), s.boardAt(nameAt(leg.stops[0]), leg.j - leg.i), clock(leg.board), more));
      steps.push(step(el('span', { class: 'pin' }), s.getOff(leg.stops[leg.stops.length - 1].name), null, clock(leg.alight)));
    });
    const gone = way.legs.length && way.leave < now() - 60;
    return [
      top,
      el('p', {}, el('strong', { textContent: `${this.#leave(way)}, ${s.arrives(clock(way.arrive))}` }), ` (${s.total(minutes(way.arrive - way.leave))})`),
      this.app.phone() && el('div', { class: 'actions' }, el('button', { type: 'button', class: 'go', textContent: s.seeMap, onclick: () => this.app.fold() })),
      ...this.#warnings([way]),
      el('ul', { class: 'steps' }, ...steps),
      muted(s.planNote),
      el('div', { class: 'actions' }, el('button', { type: 'button', textContent: `‹ ${s.back}`, onclick: () => { this.#choose(null); this.#fit(trip.ways[0]); } }), gone ? this.#again().firstChild : null),
    ];
  }
}
