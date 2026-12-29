import maplibregl from './maplibre.js';
import { headingOf, offsetFrom, pointAt, toLatLon, toMetres } from '../core/shape.js';
import { VehicleTrack } from '../core/playback.js';
import { duration, htmlLang, switchLang, t } from './i18n.js';
import { PARTS, kindOf } from './models.js';
import { Api } from './sources.js';
import { VehicleLayer } from './vehicle-layer.js';

// Measured on the real feed: a new position comes about every 40 s, or 60 s on
// many 28E trams, and is about 45 s old on arrival. At 120 s nearly all movement
// lies between two real positions. See docs/feed-findings.md before lowering it.
const DELAY = 120;

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const api = new Api(demo);
const now = () => Date.now() / 1000 + (skew ?? 0);
const isTram = (line) => kindOf(line) !== 'bus';
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const vehicles = new Map(); // id -> { track, heading, previous, drawn, line }
let lines = new Map(); // line number -> name
let stops = new Map(); // stop id -> { id, name, lat, lon, lines }
let skew = null; // server clock minus ours, seconds
let feed = null; // null until the first answer, then { ok }
let lastUpdate = 0;
let group = 'all';
let line = null;
let picked = null; // { type: 'vehicle' | 'stop' | 'line', id }
let camera = null; // null, 'follow' or 'ride'

const phone = () => innerWidth < 760;
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private browsing */ } };
const dark = (stored('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
document.documentElement.dataset.theme = dark ? 'dark' : 'light';
let favourites = new Set(JSON.parse(stored('stops') ?? '[]'));
const map = new maplibregl.Map({
  container: 'map',
  style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`,
  center: phone() ? [-9.1375, 38.7165] : [-9.1385, 38.714],
  zoom: 14.3,
  pitch: 50,
  bearing: -15,
  minZoom: 10,
  maxPitch: 75,
  maxBounds: [[-9.42, 38.6], [-8.95, 38.88]],
  attributionControl: false,
  // Three pixels per point costs a phone more than twice the work of two, for little gain.
  pixelRatio: Math.min(devicePixelRatio, 2),
  canvasContextAttributes: { antialias: devicePixelRatio < 2 },
});
map.addControl(new maplibregl.AttributionControl({
  compact: true, customAttribution: '<a href="https://www.carris.pt">Carris GTFS</a>',
}), 'bottom-right');
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), 'bottom-right');

const EMPTY = { type: 'FeatureCollection', features: [] };
map.on('load', () => {
  // The style prefers English names ("Lisbon"). Show Portuguese ones.
  for (const l of map.getStyle().layers) {
    if (l.type === 'symbol' && JSON.stringify(l.layout?.['text-field'] ?? '').includes('name')) {
      map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:pt'], ['get', 'name']]);
    }
  }
  if (dark) map.setPaintProperty('water', 'fill-color', '#16242f'); // the river is lost in the dark style
  const labels = map.getStyle().layers.find((l) => l.type === 'symbol');
  const font = map.getStyle().layers.find((l) => l.layout?.['text-font'])?.layout['text-font'];
  map.addLayer({
    id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
    filter: ['!=', ['get', 'hide_3d'], true],
    paint: {
      'fill-extrusion-color': dark ? '#3b424a' : '#dfe0dc',
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['coalesce', ['get', 'render_height'], 6]],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': 0.75,
    },
  }, labels?.id);
  map.addSource('paths', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'paths', type: 'line', source: 'paths', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['case', ['get', 'tram'], dark ? '#f5b800' : '#c98a00', dark ? '#6fb1d6' : '#3b6f8f'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 6], 'line-opacity': 0.7,
    },
  }, 'buildings-3d');
  map.addSource('stops', { type: 'geojson', data: EMPTY });
  const circle = {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.2, 14.5, 3.5, 17, 7],
    'circle-color': ['case', ['==', ['get', 'id'], ['global-state', 'stop']], '#1558c0', '#fff'],
    'circle-stroke-color': ['case', ['==', ['get', 'id'], ['global-state', 'stop']], '#fff', '#1d2329'],
    'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 17, 2.5],
  };
  map.setGlobalStateProperty('stop', '');
  map.addLayer({ id: 'stops', type: 'circle', source: 'stops', minzoom: 14.5, paint: circle });
  map.addLayer({ id: 'line-stops', type: 'circle', source: 'stops', minzoom: 11.5, paint: circle, layout: { visibility: 'none' } });
  map.addLayer({
    id: 'stop-names', type: 'symbol', source: 'stops', minzoom: 16.2,
    layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 12, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'text-color': dark ? '#eef1f3' : '#1d2329', 'text-halo-color': dark ? '#14171a' : '#fff', 'text-halo-width': 1.5 },
  });
  map.addLayer(new VehicleLayer(frame));
  api.run(update);
  requestAnimationFrame(tick);
});

// --- Data ---

async function update(data) {
  if (!data) { feed = { ok: false }; showStatus(); return; }
  feed = { ok: data.feedOk };
  // Network delay can only make the server clock look slow, so keep the highest reading.
  const reading = data.now - Date.now() / 1000;
  if (skew == null || reading > skew || skew - reading > 10) skew = reading;
  if (data.version && data.version !== api.version) {
    const net = await api.loadNetwork(data.version);
    vehicles.clear();
    lines = new Map(net.lines);
    stops = new Map(net.stops.map(([id, name, lat, lon, at]) => [id, { id, name, lat, lon, lines: at.map((i) => net.lines[i][0]) }]));
    map.getSource('stops').setData({
      type: 'FeatureCollection',
      features: [...stops.values()].map((s) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: { id: s.id, name: s.name, tram: s.lines.some(isTram), bus: !s.lines.every(isTram) },
      })),
    });
    openFromAddress();
  }
  try {
    await api.needShapes(data.vehicles.flatMap((v) => v.legs.map((l) => l.shape)));
  } catch (e) { console.warn(e.message); } // those vehicles are drawn at their GPS positions

  // Positions missed while the page was hidden are history, not late arrivals.
  const resumed = Date.now() - lastUpdate > 25_000;
  lastUpdate = Date.now();
  for (const v of data.vehicles) {
    let entry = vehicles.get(v.id);
    const arrival = entry && !resumed ? now() : undefined;
    if (!entry) vehicles.set(v.id, (entry = { track: new VehicleTrack({ delay: DELAY }), heading: null, previous: null, drawn: null }));
    for (const leg of v.legs) {
      entry.line = leg.line;
      const shape = api.shapes.get(leg.shape) ?? null;
      for (const [time, s, lat, lon, stop] of leg.fixes) {
        const [x, y] = toMetres(lat, lon);
        entry.track.push(leg, shape, { mode: s != null && shape ? 'shape' : 'raw', t: time, s, x, y, stop }, arrival);
      }
    }
  }
  showStatus();
}

// --- Drawing ---

const visible = (name) => (line ? name === line : group === 'all' || (group === 'tram') === isTram(name));
const detailFrom = () => (line ? 12.8 : 14); // dots below this zoom, models and badges above

let lastPaint = 0;
function tick(time) {
  requestAnimationFrame(tick);
  // Vehicles cross few pixels a second. Redrawing the map 60 times a second for
  // that would only drain the battery. Touching the map still runs at full speed.
  const every = camera ? 30 : map.getZoom() < detailFrom() ? 250 : 45;
  if (time - lastPaint < every) return;
  lastPaint = time;
  if (camera) moveCamera(); else map.triggerRepaint();
}

function frame(zoom, metresPerPixel) {
  const models = [];
  const signs = [];
  const time = now();
  const detail = zoom >= detailFrom();
  const view = map.getBounds();
  const margin = 200;
  const [west, south] = toMetres(view.getSouth(), view.getWest());
  const [east, north] = toMetres(view.getNorth(), view.getEast());
  for (const [id, v] of vehicles) {
    const p = v.track.at(time);
    if (!p || p.opacity === 0) {
      vehicles.delete(id);
      if (picked?.id === id) open(null);
      continue;
    }
    const chosen = picked?.type === 'vehicle' && picked.id === id;
    v.drawn = null;
    if (!chosen && !visible(p.info.line)) continue;
    // Raw positions carry no heading, so take it from the movement on screen.
    if (p.mode === 'shape') { v.heading = p.heading; v.previous = p; }
    else if (!v.previous) v.previous = p;
    else if (Math.hypot(p.x - v.previous.x, p.y - v.previous.y) > 3) {
      v.heading = headingOf(p.x - v.previous.x, p.y - v.previous.y);
      v.previous = p;
    }
    v.drawn = p;
    const { x, y, opacity } = p;
    if (x < west - margin || x > east + margin || y < south - margin || y > north + margin) continue;

    const kind = kindOf(p.info.line);
    const style = chosen ? 'picked' : kind === 'bus' ? 'bus' : 'tram';
    const { length, height, parts } = PARTS[kind];
    if (!detail || v.heading == null) signs.push({ x, y, z: 0, text: '', style, width: chosen ? 34 : 22, lift: 0, opacity });
    if (!detail && !chosen) continue;
    // Never smaller than about 26 px long, so vehicles stay visible on a phone.
    const scale = Math.max(1, (26 * metresPerPixel) / length);
    if (detail && v.heading != null) {
      for (const part of parts) {
        const pose = p.mode === 'shape'
          ? along(p.shape, p.s + part.at * scale, (part.base * scale) / 2)
          : straight(p, v.heading, part.at * scale);
        models.push({ model: part.model, ...pose, heading: pose.heading + (part.reversed ? 180 : 0), scale, opacity, front: chosen });
      }
    }
    if (camera === 'ride' && chosen) continue; // the badge would sit in front of the view
    signs[chosen ? 'unshift' : 'push']({ x, y, z: detail ? height * scale : 0, text: p.info.line, style, width: 50, lift: 17, opacity });
  }
  return { models, signs };
}

/** A rigid part resting on the path at two points, so it turns the way wheels do. */
function along(shape, s, half) {
  const a = pointAt(shape, s - half);
  const b = pointAt(shape, s + half);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const heading = Math.hypot(dx, dy) < 0.5 ? pointAt(shape, s).heading : headingOf(dx, dy);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, heading };
}
function straight(p, heading, at) {
  const h = (heading * Math.PI) / 180;
  return { x: p.x + Math.sin(h) * at, y: p.y + Math.cos(h) * at, heading };
}

function drawPaths() {
  const ids = new Set();
  if (line) for (const id of api.lines.get(line)?.shapes ?? []) ids.add(id);
  const v = picked?.type === 'vehicle' && vehicles.get(picked.id);
  const own = v?.drawn?.info.shape;
  if (own) ids.add(own);
  const tram = isTram(line ?? v?.drawn?.info.line ?? '');
  map.getSource('paths')?.setData({
    type: 'FeatureCollection',
    features: [...ids].map((id) => api.shapes.get(id)).filter(Boolean).map((s) => ({
      type: 'Feature', properties: { tram }, geometry: { type: 'LineString', coordinates: s.points.map(([lat, lon]) => [lon, lat]) },
    })),
  });
}

function filterStops() {
  if (!map.getLayer('stops')) return;
  const own = line && (api.lines.get(line)?.stops ?? []);
  const filter = own ? ['in', ['get', 'id'], ['literal', own]] : group === 'all' ? null : ['==', ['get', group], true];
  map.setLayoutProperty('stops', 'visibility', own ? 'none' : 'visible');
  map.setLayoutProperty('line-stops', 'visibility', own ? 'visible' : 'none');
  for (const id of ['stops', 'line-stops', 'stop-names']) map.setFilter(id, filter);
}

// --- Camera ---

const room = () => (phone() ? { top: 150, bottom: $('panel').offsetHeight, left: 0, right: 0 } : { top: 0, bottom: 0, left: 400, right: 0 });
let settled = 0; // when the first flight to the vehicle ends
function setCamera(mode) {
  camera = mode;
  map.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', mode === 'ride' ? 0.45 : 0.75);
  const p = mode && vehicles.get(picked?.id)?.drawn;
  if (p) {
    const [lat, lng] = toLatLon(p.x, p.y);
    const heading = vehicles.get(picked.id).heading ?? map.getBearing();
    settled = performance.now() + 1200;
    map.easeTo({
      center: [lng, lat], duration: 1200, padding: room(),
      ...(mode === 'ride' ? { zoom: 18.6, pitch: 72, bearing: heading } : { zoom: Math.max(map.getZoom(), 16.5), pitch: 55 }),
    });
  } else if (!mode) map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300, ...(map.getPitch() > 65 && { pitch: 55 }) });
  showPanel();
}
function moveCamera() {
  const v = vehicles.get(picked?.id);
  if (!v?.drawn || performance.now() < settled) { map.triggerRepaint(); return; }
  const [lat, lng] = toLatLon(v.drawn.x, v.drawn.y);
  const view = { center: [lng, lat] };
  if (camera === 'ride' && v.heading != null) {
    const turn = ((v.heading - map.getBearing() + 540) % 360) - 180;
    view.bearing = map.getBearing() + turn * 0.06; // ease round corners
  }
  map.jumpTo(view);
}
for (const event of ['dragstart', 'wheel']) map.on(event, (e) => { if (camera && (event === 'dragstart' || camera === 'ride') && e.originalEvent) setCamera(null); });

// --- Choosing things ---

function open(next) {
  picked = next;
  if (camera) setCamera(null);
  stopInfo = null;
  map.setGlobalStateProperty('stop', next?.type === 'stop' ? next.id : '');
  drawPaths();
  showPanel();
  if (next?.type === 'stop') loadStop();
  const url = new URL(location.href);
  url.searchParams.delete('stop');
  url.searchParams.delete('line');
  if (line) url.searchParams.set('line', line);
  if (next?.type === 'stop') url.searchParams.set('stop', next.id);
  history.replaceState(null, '', url);
}

async function openLine(name, fit = true) {
  line = name;
  showGroups();
  open(name ? { type: 'line', id: name } : null);
  if (name) {
    try { await api.line(name); } catch (e) { console.warn(e.message); }
    if (line !== name) return;
  }
  drawPaths();
  filterStops();
  if (!name || !fit) return;
  const bounds = new maplibregl.LngLatBounds();
  for (const id of api.lines.get(name)?.shapes ?? []) for (const [lat, lon] of api.shapes.get(id)?.points ?? []) bounds.extend([lon, lat]);
  if (bounds.isEmpty()) return;
  map.fitBounds(bounds, {
    pitch: 30, maxZoom: 15,
    padding: phone() ? { top: 170, bottom: $('panel').offsetHeight + 20, left: 30, right: 50 } : { top: 60, bottom: 60, left: 440, right: 60 },
  });
}

function openStop(id, fly = true) {
  const s = stops.get(id);
  if (!s) return;
  if (line && !s.lines.includes(line)) { line = null; showGroups(); filterStops(); }
  open({ type: 'stop', id });
  if (fly) map.easeTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 16.3), offset: phone() ? [0, -60] : [180, 0] });
}

function openVehicle(id, mode = null) {
  const v = vehicles.get(id);
  if (!v?.track.legs.length) return;
  if (line && v.line !== line) { line = null; showGroups(); filterStops(); }
  v.drawn ??= v.track.at(now());
  open({ type: 'vehicle', id });
  if (mode) setCamera(mode);
}

function openFromAddress() {
  const wantedLine = params.get('line');
  const wantedStop = params.get('stop');
  params.delete('line');
  params.delete('stop');
  if (lines.has(wantedLine)) openLine(wantedLine, !wantedStop);
  if (stops.has(wantedStop)) openStop(wantedStop);
}

map.on('click', (e) => {
  $('results').hidden = true;
  let best = null;
  const lift = map.getZoom() >= detailFrom() ? 14 : 0; // the badge sits above the vehicle
  for (const [id, v] of vehicles) {
    if (!v.drawn) continue;
    const [lat, lng] = toLatLon(v.drawn.x, v.drawn.y);
    const p = map.project([lng, lat]);
    const d = Math.hypot(p.x - e.point.x, p.y - lift - e.point.y);
    if (d < 30 && (!best || d < best.d)) best = { d, id };
  }
  const near = [[e.point.x - 16, e.point.y - 16], [e.point.x + 16, e.point.y + 16]];
  for (const f of map.queryRenderedFeatures(near, { layers: ['stops', 'line-stops'] })) {
    const p = map.project(f.geometry.coordinates);
    const d = Math.hypot(p.x - e.point.x, p.y - e.point.y) + 6; // on a tie the vehicle wins: it moves away
    if (!best || d < best.d) best = { d, stop: f.properties.id };
  }
  if (best?.stop) openStop(best.stop, false);
  else if (best) openVehicle(best.id);
  else if (line) openLine(line, false);
  else open(null);
});

// --- Interface ---

function el(tag, props = {}, ...children) {
  const { class: name, pressed, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  if (name) e.className = name;
  if (pressed !== undefined) e.setAttribute('aria-pressed', String(pressed));
  e.append(...children.filter((c) => c != null));
  return e;
}
const badge = (name, tag = 'span', props = {}) => el(tag, { class: `badge${isTram(name) ? ' tram' : ''}`, textContent: name, ...props });

function showGroups() {
  $('groups').replaceChildren(...['all', 'tram', 'bus'].map((g) => el('button', {
    type: 'button', textContent: t()[g], pressed: !line && group === g,
    onclick: () => { group = g; openLine(null); $('search').value = ''; },
  })));
}

function search() {
  const q = fold($('search').value.trim());
  const list = $('results');
  list.hidden = !q && !favourites.size;
  if (list.hidden) return;
  const compare = new Intl.Collator('pt', { numeric: true }).compare;
  const pick = (action) => () => { list.hidden = true; $('search').value = ''; $('search').blur(); action(); };
  const foundLines = !q ? [] : [...lines].filter(([n, name]) => fold(n).startsWith(q) || (q.length > 2 && fold(name).includes(q)))
    .sort((a, b) => (fold(b[0]) === q) - (fold(a[0]) === q) || compare(a[0], b[0])).slice(0, 8);
  const foundStops = !q ? [...favourites].map((id) => stops.get(id)).filter(Boolean) : q.length < 3 ? [] : [...stops.values()].filter((s) => s.id === q || fold(s.name).includes(q))
    .sort((a, b) => compare(a.name, b.name)).slice(0, 12);
  const row = (icon, title, detail, action) => el('li', {}, el('button', { type: 'button', class: 'item', onclick: pick(action) },
    icon, el('span', { class: 'text' }, title, el('small', { textContent: detail }))));
  list.replaceChildren(
    ...foundLines.map(([n, name]) => row(badge(n), name, '', () => openLine(n))),
    ...foundStops.map((s) => row(favourites.has(s.id) ? el('span', { class: 'star', textContent: '★' }) : el('span', { class: 'pin' }), s.name, s.lines.join(', '), () => openStop(s.id))),
  );
  if (!list.children.length) list.append(el('li', { class: 'none', textContent: t().noResults }));
}
$('search').oninput = search;
$('search').onfocus = search;
$('search').onkeydown = (e) => {
  if (e.key === 'Enter') $('results').querySelector('button')?.click();
  if (e.key === 'Escape') { $('search').value = ''; $('search').blur(); $('results').hidden = true; }
};

let stopInfo = null; // { id, data } or { id, failed }
async function loadStop() {
  const id = picked?.type === 'stop' && picked.id;
  if (!id) return;
  try { const data = await api.stop(id); if (picked?.id === id) stopInfo = { id, data }; }
  catch (e) { console.warn(e.message); if (picked?.id === id && !stopInfo?.data) stopInfo = { id, failed: true }; }
  showPanel();
}
setInterval(() => { if (!document.hidden) loadStop(); }, 7000);

let panelKey = '';
function showPanel() {
  const panel = $('panel');
  const body = picked && { vehicle: vehiclePanel, stop: stopPanel, line: linePanel }[picked.type](picked.id);
  panel.hidden = !body;
  if (body) {
    // Rebuild only when something changed, so taps and screen readers are not disturbed.
    const key = body.map((e) => e?.outerHTML ?? '').join('');
    if (key !== panelKey) {
      const focus = panel.contains(document.activeElement) ? [...panel.querySelectorAll('button')].indexOf(document.activeElement) : -1;
      const scroll = panel.scrollTop;
      panel.replaceChildren(...body.filter(Boolean));
      panel.scrollTop = scroll;
      if (focus >= 0) panel.querySelectorAll('button')[focus]?.focus();
    }
    panelKey = key;
  } else panelKey = '';
  document.documentElement.style.setProperty('--sheet', `${body && phone() ? panel.offsetHeight : 0}px`);
}
const heading = (...children) => el('div', { class: 'top' }, ...children,
  el('button', { type: 'button', class: 'close', textContent: '×', ariaLabel: t().close, onclick: () => (picked?.type === 'line' ? openLine(null) : line ? openLine(line, false) : open(null)) }));
const muted = (textContent) => el('p', { class: 'muted', textContent });

function vehiclePanel(id) {
  const p = vehicles.get(id)?.drawn;
  if (!p) return null;
  const s = t();
  const lost = p.mode === 'raw' && p.shape && offsetFrom(p.shape, p.x, p.y) > 50;
  const note = !p.info.shape ? s.noShape : lost ? s.offRoute : p.waiting ? s.waiting : null;
  const stop = stops.get(p.stop);
  const button = (mode) => el('button', { type: 'button', textContent: s[mode], pressed: camera === mode, onclick: () => setCamera(camera === mode ? null : mode) });
  return [
    heading(badge(p.info.line, 'button', { type: 'button', onclick: () => openLine(p.info.line) }), el('h1', { textContent: p.info.dest ? s.towards(p.info.dest) : lines.get(p.info.line) ?? '' })),
    stop && el('p', { textContent: s.lastStop(stop.name) }),
    el('p', { textContent: (demo ? s.simAge : s.age)(duration(p.age)) }),
    note && muted(note),
    el('div', { class: 'actions' }, button('follow'), button('ride')),
  ];
}

function linePanel(name) {
  const n = [...vehicles.values()].filter((v) => v.drawn && v.line === name).length;
  return [heading(badge(name), el('h1', { textContent: lines.get(name) ?? '' })), el('p', { textContent: t().running(n) })];
}

const hhmm = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' });
function stopPanel(id) {
  const s = t();
  const stop = stops.get(id);
  const chips = el('div', { class: 'chips' }, ...stop.lines.map((n) => badge(n, 'button', { type: 'button', onclick: () => openLine(n) })));
  const kept = favourites.has(id);
  const star = el('button', { type: 'button', class: 'close star', textContent: kept ? '★' : '☆', ariaLabel: kept ? s.unkeep : s.keep, pressed: kept, onclick: () => {
    if (kept) favourites.delete(id); else favourites.add(id);
    store('stops', JSON.stringify([...favourites]));
    showPanel();
  } });
  const top = [heading(el('h1', { textContent: stop.name }), star), chips];
  if (!stopInfo) return top;
  if (stopInfo.failed) return [...top, muted(s.failed)];
  const { coming, scheduled } = stopInfo.data;
  const row = (props, name, dest, detail, when) => el('li', {}, el(props.onclick ? 'button' : 'div', { class: 'item', ...props },
    badge(name), el('span', { class: 'text' }, dest ?? lines.get(name) ?? '', detail && el('small', { textContent: detail })), el('span', { class: 'when', textContent: when })));
  return [
    ...top,
    el('h2', { textContent: s.coming }),
    coming.length ? el('ul', {}, ...coming.map((c) => row(
      { type: 'button', onclick: () => openVehicle(c.id, 'follow') }, c.line, c.dest,
      `${s.stopsAway(c.stopsAway)}, ${s.ago(duration(Math.round(Math.max(0, now() - c.t) / 5) * 5))}`,
      c.eta == null ? '' : s.minutes(Math.round((c.eta - now()) / 60)),
    ))) : muted(s.nobody),
    coming.length ? muted(demo ? s.demoNote : s.comingNote) : null,
    ...(scheduled.length ? [
      el('h2', { textContent: s.scheduled }),
      el('ul', {}, ...scheduled.map((d) => row({}, d.line, d.dest, null, hhmm.format(d.t * 1000)))),
      muted(s.scheduledNote),
    ] : []),
  ];
}

const link = (textContent, href) => el('a', { textContent, href });
function showStatus() {
  const s = t();
  const out = $('status-text');
  if (!feed) { out.textContent = s.loading; return; }
  $('light').className = demo ? '' : feed.ok ? 'ok' : 'bad';
  let n = 0;
  let newest = 0;
  for (const v of vehicles.values()) if (visible(v.line)) { n++; newest = Math.max(newest, v.track.newest); }
  if (!feed.ok) out.replaceChildren(`${s.down} `, demo ? '' : link(s.tryDemo, '/?demo=1'));
  else if (demo) out.textContent = s.demoStatus(n);
  else out.textContent = n ? s.live(n, DELAY, Math.max(0, Math.round(now() - newest))) : s.none;
}
function showLang() {
  const s = t();
  document.documentElement.lang = htmlLang();
  $('lang').textContent = s.other;
  $('lang').setAttribute('aria-label', s.otherLabel);
  $('theme').textContent = dark ? '☀' : '☾';
  $('theme').setAttribute('aria-label', dark ? s.light : s.dark);
  $('search').placeholder = s.search;
  $('search').setAttribute('aria-label', s.search);
  $('demo-banner').hidden = !demo;
  if (demo) $('demo-banner').replaceChildren(`${s.demo} `, link(s.leaveDemo, '/'));
  showGroups();
  showStatus();
  showPanel();
}
$('theme').onclick = () => { store('theme', dark ? 'light' : 'dark'); location.reload(); };
$('lang').onclick = () => { switchLang(); showLang(); };
showLang();
setInterval(() => { showStatus(); if (picked) showPanel(); }, 1000);
window.carris = { map, vehicles, get stops() { return stops; }, now, frame, openStop, openLine, openVehicle, setCamera }; // for browser checks
