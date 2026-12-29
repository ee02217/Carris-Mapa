import maplibregl from './maplibre.js';
import { headingOf, offsetFrom, pointAt, toLatLon, toMetres } from '../core/shape.js';
import { VehicleTrack } from '../core/playback.js';
import { duration, htmlLang, switchLang, t } from './i18n.js';
import { PARTS, kindOf } from './models.js';
import { DemoSource, LiveSource } from './sources.js';
import { VehicleLayer } from './vehicle-layer.js';

// Measured on the real feed: a new position comes about every 40 s, or 60 s on
// many 28E trams, and is about 45 s old on arrival. At 120 s nearly all movement
// lies between two real positions. See docs/feed-findings.md before lowering it.
const DELAY = 120;
const DOTS_BELOW = 13;
const LINES = ['28E', '15E', '736'];

const $ = (id) => document.getElementById(id);
const demo = new URLSearchParams(location.search).has('demo');
const vehicles = new Map(); // id -> {track, heading, drawn}
let skew = null; // server clock minus ours, seconds
let last = null;
let lastUpdate = 0;
let version = null;
let line = null; // selected line, or null for all
let picked = null;
const now = () => Date.now() / 1000 + (skew ?? 0);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  center: innerWidth < 700 ? [-9.1375, 38.7185] : [-9.1385, 38.714],
  zoom: innerWidth < 700 ? 13.4 : 14.4,
  pitch: 50,
  bearing: -15,
  minZoom: 10,
  maxPitch: 70,
  maxBounds: [[-9.42, 38.6], [-8.95, 38.88]],
  attributionControl: false,
  canvasContextAttributes: { antialias: true },
});
map.addControl(new maplibregl.AttributionControl({
  customAttribution: '<a href="https://www.carris.pt">Carris GTFS</a>',
}), 'bottom-right');
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

const source = new (demo ? DemoSource : LiveSource)(update);
map.on('load', () => {
  // The style prefers English names ("Lisbon"). Show Portuguese ones.
  for (const l of map.getStyle().layers) {
    if (l.type === 'symbol' && JSON.stringify(l.layout?.['text-field'] ?? '').includes('name')) {
      map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:pt'], ['get', 'name']]);
    }
  }
  const labels = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  map.addLayer({
    id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
    filter: ['!=', ['get', 'hide_3d'], true],
    paint: {
      'fill-extrusion-color': '#dfe0dc',
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['coalesce', ['get', 'render_height'], 6]],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': 0.75,
    },
  }, labels);
  map.addSource('paths', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'paths', type: 'line', source: 'paths', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['match', ['get', 'line'], '28E', '#c98a00', '15E', '#b5472f', '#3b6f8f'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 5], 'line-opacity': 0.55,
    },
  }, 'buildings-3d');
  map.addLayer(new VehicleLayer(frame));
  source.start();
});

const paths = new Map();
function drawPaths() {
  map.getSource('paths').setData({
    type: 'FeatureCollection',
    features: [...paths.values()].filter((p) => !line || p.line === line).map((p) => ({
      type: 'Feature', properties: { line: p.line },
      geometry: { type: 'LineString', coordinates: p.points.map(([lat, lon]) => [lon, lat]) },
    })),
  });
}

async function update(data) {
  last = { ...data, vehicles: data.vehicles ?? last?.vehicles ?? [] };
  if (!data.vehicles) return showStatus();
  // Network delay can only make the server clock look slow, so keep the highest reading.
  const reading = data.now - Date.now() / 1000;
  if (skew == null || reading > skew || skew - reading > 10) skew = reading;
  // After a long pause, or a new timetable, start again from the history we were sent.
  if (Date.now() - lastUpdate > 25_000 || data.version !== version) { vehicles.clear(); paths.clear(); }
  lastUpdate = Date.now();
  version = data.version;

  const wanted = new Set(data.vehicles.flatMap((v) => v.legs.map((l) => l.shape)).filter(Boolean));
  const shapes = new Map();
  await Promise.all([...wanted].map(async (id) => {
    try { shapes.set(id, await source.shape(version, id)); } catch (e) { console.warn(e.message); }
  }));

  for (const v of data.vehicles) {
    let entry = vehicles.get(v.id);
    const fresh = !entry;
    if (fresh) vehicles.set(v.id, (entry = { track: new VehicleTrack({ delay: DELAY }), heading: null, drawn: null }));
    for (const leg of v.legs) {
      const shape = shapes.get(leg.shape) ?? null;
      if (shape && !paths.has(leg.shape)) { paths.set(leg.shape, { line: leg.line, points: shape.points }); drawPaths(); }
      for (const [time, s, lat, lon] of leg.fixes) {
        const [x, y] = toMetres(lat, lon);
        const onShape = s != null && shape;
        entry.track.push(leg, shape?.geometry ?? null, { mode: onShape ? 'shape' : 'raw', t: time, s, x, y }, fresh ? undefined : now());
      }
    }
  }
  showStatus();
}

function frame(zoom, metresPerPixel) {
  const models = [];
  const signs = [];
  const time = now();
  for (const [id, v] of vehicles) {
    const p = v.track.at(time);
    if (!p || p.opacity === 0) { vehicles.delete(id); if (picked === id) pick(null); continue; }
    v.drawn = null;
    if (line && p.info.line !== line) continue;
    // Raw positions carry no heading, so take it from the movement on screen.
    if (p.mode === 'shape') v.heading = p.heading;
    else if (v.previous && Math.hypot(p.x - v.previous.x, p.y - v.previous.y) > 3) {
      v.heading = headingOf(p.x - v.previous.x, p.y - v.previous.y);
      v.previous = p;
    }
    if (!v.previous || p.mode === 'shape') v.previous = p;
    v.drawn = p;

    const kind = kindOf(p.info.line);
    const style = id === picked ? 'picked' : kind === 'bus' ? 'bus' : 'tram';
    const { x, y, opacity } = p;
    const { length, height, parts } = PARTS[kind];
    const dots = zoom < DOTS_BELOW;
    if (dots || v.heading == null) signs.push({ x, y, z: 0, text: '', style, width: 28, lift: 0, opacity });
    if (dots) continue;
    // Never smaller than about 26 px long, so vehicles stay visible on a phone.
    const scale = v.heading == null ? 1 : Math.max(1, (26 * metresPerPixel) / length);
    if (v.heading != null) {
      for (const part of parts) {
        const pose = v.heading != null && p.mode === 'shape'
          ? along(p.shape, p.s + part.at * scale, (part.base * scale) / 2)
          : straight(p, v.heading, part.at * scale);
        models.push({ model: part.model, ...pose, heading: pose.heading + (part.reversed ? 180 : 0), scale, opacity });
      }
    }
    signs.push({ x, y, z: height * scale, text: p.info.line, style, width: 52, lift: 17, opacity });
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

// --- Interface ---

for (const name of LINES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name;
  b.setAttribute('aria-pressed', 'false');
  b.onclick = () => {
    line = line === name ? null : name;
    for (const o of $('lines').children) o.setAttribute('aria-pressed', String(o.textContent === line));
    if (map.getSource('paths')) drawPaths();
    if (line) fitLine();
  };
  $('lines').append(b);
}
function fitLine() {
  const bounds = new maplibregl.LngLatBounds();
  for (const p of paths.values()) if (p.line === line) for (const [lat, lon] of p.points) bounds.extend([lon, lat]);
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: { top: 140, bottom: 90, left: 30, right: 50 }, pitch: 40, maxZoom: 15 });
}

function link(text, href) {
  return Object.assign(document.createElement('a'), { textContent: text, href });
}
function showStatus() {
  const s = t();
  const light = $('light');
  const out = $('status-text');
  if (!last) { out.textContent = s.loading; return; }
  const shown = [...vehicles.values()].filter((v) => v.drawn);
  const newest = Math.max(...[...vehicles.values()].map((v) => v.track.newest));
  light.className = demo ? '' : last.feedOk ? 'ok' : 'bad';
  if (demo) out.textContent = s.demoStatus(shown.length);
  else if (!last.feedOk) out.replaceChildren(`${s.down} `, link(s.tryDemo, '/?demo=1'));
  else if (!vehicles.size) out.textContent = s.none;
  else out.textContent = s.live(shown.length, Math.max(0, Math.round(now() - newest)), DELAY);
}
function showCard() {
  const p = picked && vehicles.get(picked)?.drawn;
  $('card').hidden = !p;
  if (!p) return;
  const s = t();
  $('card-line').textContent = p.info.line;
  $('card-dest').textContent = p.info.headsign ? s.towards(p.info.headsign) : '';
  $('card-age').textContent = (demo ? s.simAge : s.age)(duration(p.age));
  const lost = p.mode === 'raw' && p.shape && offsetFrom(p.shape, p.x, p.y) > 50;
  $('card-note').textContent = !p.info.shape ? s.noShape : lost ? s.offRoute : p.waiting ? s.waiting : '';
}
function pick(id) { picked = id; showCard(); }
$('close').onclick = () => pick(null);
$('lang').onclick = () => { switchLang(); showLang(); };
map.on('click', (e) => {
  let best = null;
  for (const [id, v] of vehicles) {
    if (!v.drawn) continue;
    const [lat, lng] = toLatLon(v.drawn.x, v.drawn.y);
    const p = map.project([lng, lat]);
    const d = Math.hypot(p.x - e.point.x, p.y - 14 - e.point.y); // the badge sits above the vehicle
    if (d < 36 && (!best || d < best.d)) best = { id, d };
  }
  pick(best?.id ?? null);
});
function showLang() {
  const s = t();
  document.documentElement.lang = htmlLang();
  $('lang').textContent = s.other;
  $('lang').setAttribute('aria-label', s.otherLabel);
  $('close').setAttribute('aria-label', s.close);
  $('demo-banner').hidden = !demo;
  if (demo) $('demo-banner').replaceChildren(`${s.demo} `, link(s.leaveDemo, '/'));
  showStatus();
  showCard();
}
showLang();
setInterval(() => { showStatus(); showCard(); }, 500);
window.carris = { map, vehicles, now, frame }; // for the browser check
