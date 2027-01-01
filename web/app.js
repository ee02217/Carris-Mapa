import maplibregl from './maplibre.js';
import { headingOf, offsetFrom, pointAt, toLatLon, toMetres } from '../core/shape.js';
import { halted, noticesFor } from '../core/notices.js';
import { EstimatedTrack } from '../core/estimate.js';
import { AGEING, VehicleTrack } from '../core/playback.js';
import { Pace, startDetail } from '../core/pace.js';
import { EXAMPLES } from '../core/weather.js';
import { isDark, isNight, nextTurn } from '../core/sun.js';
import { about } from './about.js';
import { AlertList, BUS, LINE, STOP, alertsOf } from './alerts.js';
import { city, otherCity } from './city.js';
import { duration, htmlLang, language, switchLang, t } from './i18n.js';
import { applyLook } from './look.js';
import { addSigns, signOf, signPicture } from './stop-signs.js';
import { Metro, bare, inkOn, isMetro, stopsLeft, filterOf, timetabled, tintOf } from './metro.js';
import { PARTS, kindOf } from './models.js';
import { Places } from './places.js';
import { Saved } from './saved.js';
import { Api } from './sources.js';
import { RED, Suburb, suburban } from './suburb.js';
import { Trips } from './trip.js';
import { VehicleLayer } from './vehicle-layer.js';
import { countVisits, opened } from './visits.js';
import { Weather, weatherWords } from './weather.js';
import { WeatherLayers } from './weather-layer.js';

// Measured on the real feed: a new position comes about every 40 s, or 60 s on
// many 28E trams, and is about 45 s old on arrival. At 120 s nearly all movement
// lies between two real positions. See docs/feed-findings.md before lowering it.
const DELAY = 120;

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const api = new Api(demo, city.api);
const now = () => Date.now() / 1000 + (skew ?? 0);
const groupOf = (line) => { const k = kindOf(line); return k === 'suburb' ? 'bus' : k === 'fertagus' ? 'train' : ['metro', 'train', 'ferry', 'bus'].includes(k) ? k : 'tram'; };
const isTram = (line) => groupOf(line) === 'tram';
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const vehicles = new Map(); // id -> { track, heading, previous, drawn, line }
let lines = new Map(); // line number -> name
let stops = new Map(); // stop id -> { id, name, lat, lon, lines }
let road = { lines, stops }; // only what is live
const nets = new Map(['metro', 'train', ...(city.fertagus ? ['fertagus'] : []), ...(city.ferries ? ['ferry'] : []), ...(city.tramsByTimetable ? ['tram'] : [])].map((kind) => [kind, new Metro({ kind, base: city.api, now, changed: netChanged })]));
const netOf = (key) => nets.get(timetabled(key)); // undefined for what is live
const suburb = city.suburb && !demo ? new Suburb({ base: city.api, use: useSuburb, changed: suburbChanged }) : null;
const sourceOf = (key) => netOf(key)?.api ?? (suburban(key) && suburb ? suburb.api : api);
const colourOf = (key) => (suburban(key) ? RED : netOf(key)?.colours.get(key) ?? null);
const fitsOf = (key) => (suburban(key) ? suburb.fits : fits);
const announced = (key) => Boolean(netOf(key)?.liveLines.has(key)); // its trains are placed by waiting times
const waitsAge = (net) => duration(Math.max(0, Math.round((now() - net.latest.t) / 5) * 5));
const words = (key, what) => (what === 'Times' && isMetro(key) && metroState ? t().metroTimesKnown : t()[timetabled(key) + what]); // such as metroNote or ferryNote
const rough = (key) => city.rough?.includes(key) && muted(t().tramRough); // a line with some times worked out by us
const label = bare; // what a badge says
const nameOf = (key) => {
  const name = netOf(key)?.lines.get(key) ?? lines.get(key) ?? '';
  return { metro: () => t().metroLine(/\p{L}{2}/u.test(name) ? name : label(key)), train: () => t().trainLine(label(key)) }[timetabled(key)]?.() ?? name;
};
/** Paths and stops of a line whose details were loaded. */
function routeOf(key) {
  const info = sourceOf(key).lines.get(bare(key));
  return { shapes: info?.shapes ?? [], stops: (info?.stops ?? []).map((suburban(key) ? suburb : netOf(key))?.keyOf ?? ((id) => id)) };
}
let skew = null; // server clock minus ours, seconds
let feed = null; // null until the first answer, then 'ok', 'down' or 'frozen'
let lastUpdate = 0;
let group = 'all';
let line = null;
let picked = null; // { type: 'vehicle' | 'stop' | 'line' | 'place' | 'trip' | 'about' | 'weather' | 'saved' | 'top' | 'game', id }
let fits = true; // false: vehicles do not run by the published timetable
let live = true; // true: estimated now. false: only real positions, DELAY seconds behind
let notices = []; // of strikes and disruptions, see core/notices.js
let metroState = false; // true while the metro tells us which of its lines have trouble
let camera = null; // null, 'follow' or 'ride'
let game = null; // the bus being driven, see web/drive.js

const phone = () => innerWidth < 760;
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private browsing */ } };
const forget = (key) => { try { localStorage.removeItem(key); } catch { /* private browsing */ } };
let look = null; // { dark, until }: chosen with the button, up to the next sunrise or sunset
try { look = JSON.parse(stored('look')); } catch { /* damaged: follow the sun */ }
forget('theme'); // the choice of earlier versions, which never ended
let dark = isDark(now() * 1000, city.centre, look);
document.documentElement.dataset.theme = dark ? 'dark' : 'light';
live = stored('view') !== 'gps';
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
if (!document.createElement('canvas').getContext('webgl2')) {
  for (const row of document.querySelectorAll('.row')) row.hidden = true;
  $('status-text').textContent = t().noGraphics;
  throw new Error('No WebGL 2, so no map');
}
const map = new maplibregl.Map({
  container: 'map',
  style: STYLE,
  center: phone() ? city.centrePhone : city.centre,
  zoom: 14.3,
  pitch: 50,
  bearing: city.bearing,
  minZoom: 9, // a trip across the city has to fit above the panel of a phone
  maxPitch: 75,
  maxBounds: city.bounds,
  attributionControl: false, // our own, shorter one is in index.html
  // Three pixels per point costs a phone more than twice the work of two, for little gain.
  pixelRatio: Math.min(devicePixelRatio, 2),
  canvasContextAttributes: { antialias: devicePixelRatio < 2 },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
const locate = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } });
map.addControl(locate, 'bottom-right');
locate.on('geolocate', ({ coords }) => trips.seen(coords));

const EMPTY = { type: 'FeatureCollection', features: [] };
let started = false;
let baseMap = true;
map.on('style.load', () => {
  if (started) return;
  started = true;
  // The style prefers English names ("Lisbon"). Show Portuguese ones.
  const { layers } = map.getStyle();
  for (const l of layers) {
    if (l.type === 'symbol' && JSON.stringify(l.layout?.['text-field'] ?? '').includes('name')) {
      map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:pt'], ['get', 'name']]);
    }
  }
  map.addSource('paths', { type: 'geojson', data: EMPTY });
  map.addSource('stops', { type: 'geojson', data: EMPTY });
  map.addSource('metro', { type: 'geojson', data: EMPTY });
  map.addSource('stations', { type: 'geojson', data: EMPTY });
  const labels = layers.find((l) => l.type === 'symbol')?.id;
  map.addLayer({
    id: 'paths', type: 'line', source: 'paths', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 6], 'line-opacity': 0.75 },
  }, labels);
  if (baseMap) {
    map.addLayer(buildingLayer('openmaptiles'), labels);
  }
  // Above the buildings, because most of it is under the ground.
  map.addLayer({
    id: 'metro', type: 'line', source: 'metro', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['get', 'colour'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 5],
      'line-offset': ['interpolate', ['linear'], ['zoom'], 11, ['*', 2.5, ['get', 'side']], 16, ['*', 5, ['get', 'side']]],
    },
  }, labels);
  map.addLayer({
    id: 'train', type: 'line', source: 'metro', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['get', 'colour'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 11, 2, 16, 4],
      'line-offset': ['interpolate', ['linear'], ['zoom'], 9, ['*', 1.5, ['get', 'side']], 11, ['*', 2, ['get', 'side']], 16, ['*', 4, ['get', 'side']]],
    },
  }, 'metro');
  map.addLayer({
    id: 'ferry', type: 'line', source: 'metro', layout: { 'line-join': 'round' },
    paint: { 'line-color': ['get', 'colour'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 4], 'line-dasharray': [2.5, 1.5] },
  }, 'metro');
  if (nets.has('tram')) {
    map.addLayer({
      id: 'tram', type: 'line', source: 'metro', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'colour'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 16, 3.5] },
    }, 'metro');
  }
  trips.addLayers(labels);
  addSigns(map, city.places);
  map.setGlobalStateProperty('stop', '');
  const chosen = (id, source, radius) => map.addLayer({ id, type: 'circle', source, filter: ['==', ['get', 'id'], ['global-state', 'stop']], paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, radius / 2, 17, radius], 'circle-color': '#1f6fe0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
  } });
  chosen('chosen-stop', 'stops', 10);
  // Signs never hide each other, and a name gives way to another name only.
  const always = { 'icon-allow-overlap': true, 'icon-ignore-placement': true };
  const onPole = { ...always, 'icon-anchor': 'bottom', 'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.28, 14.5, 0.42, 16, 0.72, 18, 1.1] };
  map.addLayer({ id: 'stops', type: 'symbol', source: 'stops', minzoom: 14.5, layout: onPole });
  // Seen from far, the stops of a line are dots: signs would hide its path.
  map.addLayer({ id: 'line-dots', type: 'circle', source: 'stops', minzoom: 11.5, maxzoom: 14, layout: { visibility: 'none' }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.2, 14, 3.4], 'circle-stroke-width': 1.2 } });
  map.addLayer({ id: 'line-stops', type: 'symbol', source: 'stops', minzoom: 14, layout: { ...onPole, visibility: 'none' } });
  const small = ['==', ['get', 'kind'], 'tram']; // tram stops are many, and close together
  chosen('chosen-station', 'stations', 20);
  map.addLayer({ id: 'stations', type: 'symbol', source: 'stations', minzoom: 11, layout: {
    ...always, 'icon-anchor': ['case', small, 'bottom', 'center'],
    'icon-size': ['interpolate', ['linear'], ['zoom'], 11, ['case', small, 0.15, 0.36], 14, ['case', small, 0.38, 0.7], 17, ['case', small, 0.9, 1.1]],
  } });
  const font = layers.find((l) => l.layout?.['text-font'])?.layout['text-font'];
  if (font) {
    map.addLayer({
      id: 'stop-names', type: 'symbol', source: 'stops', minzoom: 16.2, paint: { 'text-halo-width': 1.5 },
      layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 12, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true },
    });
    map.addLayer({
      id: 'station-names', type: 'symbol', source: 'stations', minzoom: 12.8, paint: { 'text-halo-width': 1.8 },
      layout: { 'text-field': ['step', ['zoom'], ['case', small, '', ['get', 'name']], 15.5, ['get', 'name']], 'text-font': font, 'text-size': 13, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-optional': true },
    });
  }
  map.addLayer(vehicleLayer);
  showWeather();
  paintMap();
  let first = true;
  api.run(async (data) => {
    await update(data);
    // What is live comes first. The metro, trains, ferries and trams by timetable follow, also when the live data fails.
    if (first) { first = false; for (const net of nets.values()) net.run(); if (wanted.on && !byHand) { detailed = true; paintMap(); } if (stored('cm') !== 'off' || ['line', 'stop'].some((p) => suburban(params.get(p)))) setSuburb(true, false); }
  });
  requestAnimationFrame(tick);
});
const vehicleLayer = new VehicleLayer(frame, () => dark);

// --- A more realistic map: real building heights, and city lights when it is dark ---

// On for everybody, except where it would be slow or cost data. Who uses the switch decides, and the page no longer does.
const wanted = ['on', 'off'].includes(params.get('lights')) ? { on: params.get('lights') === 'on', byHand: true }
  : startDetail(stored('detail'), { saveData: navigator.connection?.saveData, memory: navigator.deviceMemory });
let byHand = wanted.byHand;
let detailed = wanted.on && byHand; // else once the live data is there, which comes first
const pace = new Pace();
/** Watches how fast the map is drawn, and switches back to the simple one where that is too slow. */
function watchPace() {
  if (byHand || !detailed || !extras || document.hidden || !map.areTilesLoaded()) return;
  const start = document.timeline.currentTime;
  requestAnimationFrame((next) => {
    if (byHand || !detailed || document.hidden || !pace.add(next - start)) return;
    detailed = false;
    if (game) plainer = true; // the game asks more of a device, so this says nothing about the map without it
    else store('detail', `slow:${Date.now()}`);
    paintMap();
  });
}
map.on('render', watchPace);
document.addEventListener('visibilitychange', () => pace.reset());
let extras = null; // what it takes: { buildings, lights, lamps, signals, trees }. Code and data are fetched only when they are wanted
const buildingLayer = (source) => ({
  id: 'buildings-3d', type: 'fill-extrusion', source, 'source-layer': 'building', minzoom: 14,
  filter: ['!=', ['get', 'hide_3d'], true],
  paint: {
    'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['coalesce', ['get', 'render_height'], 6]],
    'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
  },
});
async function loadExtras() {
  const strength = () => (camera === 'ride' ? 0.5 : line || trips.active || picked?.type === 'vehicle' ? 0.6 : 1); // dimmer while a route is looked at, so that it stands out
  const [{ Buildings }, { LightsLayer }, lamps, signals, trees] = await Promise.all([
    import('./buildings.js'), import('./lights-layer.js'),
    city.lamps && import('./lamps-layer.js').then(async ({ LampsLayer }) => { const l = new LampsLayer(city.lamps, strength); await l.load(); return l; }).catch((e) => { console.warn(`Street lamps: ${e.message}`); return null; }),
    city.signals && import('./signals.js').then(async ({ Signals }) => { const s = new Signals(city.signals); await s.load(); return s; }).catch((e) => { console.warn(`Traffic lights: ${e.message}`); return null; }),
    city.trees && import('./trees-layer.js').then(async ({ TreesLayer }) => { const l = new TreesLayer(city.trees, () => dark, () => (line || trips.active ? 0.35 : 1)); await l.load(); return l; }).catch((e) => { console.warn(`Trees: ${e.message}`); return null; }),
  ]);
  const buildings = new Buildings(city.heights ?? null);
  buildings.from(await tileAddress());
  return { buildings, lights: new LightsLayer(strength, buildings), lamps, signals, trees };
}
/** The address of the map's own tiles. The map may still be asking for it. */
async function tileAddress() {
  for (;;) {
    const address = map.getSource('openmaptiles').tiles?.[0];
    if (address) return address;
    await new Promise((resolve) => { map.once('sourcedata', resolve); });
  }
}
let loading = null;
async function paintMap() {
  $('detail').setAttribute('aria-pressed', String(detailed));
  if (!started) return;
  if (detailed && baseMap && !extras) {
    applyLook(map, dark);
    try { extras = await (loading ??= loadExtras()); } catch (e) { loading = null; console.warn(`Detailed map: ${e.message}`); return; }
  }
  // Something may have changed while it was on its way, so look again at what is wanted.
  const on = detailed && baseMap && Boolean(extras);
  for (const id of ['lamps-ground', 'lights', 'lamps', 'trees']) if (map.getLayer(id)) map.removeLayer(id);
  const order = map.getLayersOrder();
  const above = order[order.indexOf('buildings-3d') + 1]; // the lines of the metro, or the clouds
  const layers = !on ? [] : [dark && [extras.lamps?.ground, 'paths'], dark && [extras.lights, above], dark && [extras.lamps?.heads, above], [extras.trees, above]].filter(Boolean);
  if (baseMap) {
    const source = on && extras.buildings.real ? 'real-buildings' : 'openmaptiles';
    if (source === 'real-buildings' && !map.getSource(source)) {
      map.addSource(source, { type: 'vector', tiles: ['buildings://{z}/{x}/{y}'], minzoom: 14, maxzoom: 14 });
    }
    if (map.getLayer('buildings-3d').source !== source) {
      map.removeLayer('buildings-3d');
      map.addLayer(buildingLayer(source), above);
    }
  }
  for (const [layer, before] of layers) if (layer) map.addLayer(layer, before);
  extras?.signals?.show(map, on, dark, 'stops');
  applyLook(map, dark, on, Boolean(extras?.lamps));
  if (camera === 'ride' && baseMap) map.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', 0.5);
  game?.widen();
}
// --- The game: driving a bus ---

const DRIVEN = ['bus', 'suburb']; // trams and trains are on rails
let plainer = false; // whether the map became the simple one only for the game
let starting = false;
async function startGame(id) {
  const v = vehicles.get(id);
  if (game || starting || !baseMap || !v?.drawn) return;
  starting = true;
  const key = v.line;
  const bus = { id, line: key, label: label(key), shape: v.drawn.info.shape, x: v.drawn.x, y: v.drawn.y, heading: v.heading ?? 0, model: kindOf(key) === 'suburb' ? 'busSuburb' : city.bus, colour: colourOf(key) ?? '#1d2329', ink: inkOn(colourOf(key) ?? '#1d2329') };
  try {
    const { trip } = v.drawn.info;
    const [{ Game }, address, ahead] = await Promise.all([import('./drive.js'), tileAddress(), sourceOf(key).vehicle(bare(id)).catch((e) => { console.warn(`Stops ahead: ${e.message}`); return null; })]);
    if (v.drawn?.shape && v.drawn.mode === 'shape' && ahead?.trip === trip && !ahead.against) { // else it is driven without a shift
      const of = suburban(key) ? suburb.keyOf : (stop) => stop;
      bus.route = { shape: v.drawn.shape, s: v.drawn.s, stops: ahead.stops.map(([stop, eta]) => ({ stop: stops.get(of(stop)), eta })).filter((a) => a.stop)
        .map(({ stop, eta }) => { const [x, y] = toMetres(stop.lat, stop.lon); return { id: stop.id, name: stop.name, x, y, eta }; }) };
    }
    if (trips.active) trips.end();
    if (line) await openLine(null);
    open(null);
    game = new Game({ map, el, lang: language, address, best: (points) => { const was = Number(stored('drive-best')) || 0; if (points > was) store('drive-best', String(points)); return was; }, dark: () => dark, still: () => skyLayers.still.matches, ended: endGame }, bus);
    pace.reset();
    drawPaths();
    await game.start();
  } catch (e) { console.warn(`Game: ${e.message}`); game?.end(); } finally { starting = false; }
}
function endGame() {
  game = null;
  pace.reset();
  drawPaths();
  if (plainer) { plainer = false; detailed = true; }
  paintMap(); // gives the streets their own colours back
}
/** The buses nearest to the middle of the map, chosen once, so that the list does not change under a finger. */
function openGame() {
  const middle = map.getCenter();
  const [x, y] = toMetres(middle.lat, middle.lng);
  const ids = [...vehicles].filter(([, v]) => v.drawn && v.heading != null && DRIVEN.includes(kindOf(v.line)))
    .map(([id, v]) => [id, Math.hypot(v.drawn.x - x, v.drawn.y - y)]).sort((a, b) => a[1] - b[1]).slice(0, 5).map(([id]) => id);
  open({ type: 'game', ids });
  $('panel').scrollTop = 0;
}
function gamePanel() {
  const s = t();
  const buses = picked.ids.map((id) => [id, vehicles.get(id)]).filter(([, v]) => v?.drawn);
  return [
    heading(el('h1', { textContent: s.driveTitle })),
    el('p', { textContent: buses.length ? s.driveHow : s.driveNone }),
    el('ul', {}, ...buses.map(([id, v]) => el('li', {}, el('button', { type: 'button', class: 'item', value: id, onclick: () => startGame(id) },
      badge(v.line), el('span', { class: 'text', textContent: v.drawn.info.dest ? s.towards(v.drawn.info.dest) : nameOf(v.line) }))))),
    muted(s.driveNote),
  ];
}

function setDetail(on) {
  if (!on) count('plain');
  detailed = on;
  byHand = true;
  store('detail', on ? 'on' : 'off');
  paintMap();
}

// --- Weather ---

const skyLayers = new WeatherLayers(() => dark);
const exampleSky = Object.hasOwn(EXAMPLES, params.get('weather') ?? '') ? EXAMPLES[params.get('weather')] : null;
let sky = stored('weather') === 'on' || Boolean(exampleSky); // whether clouds and rain are drawn: only for who asks for them
const weather = new Weather(city.api, {
  el, muted: (words) => muted(words), heading: (...title) => heading(...title), lang: language, night: () => dark, now, on: () => sky, set: setWeather, still: () => skyLayers.still.matches,
  clock: (time) => `${hhmm.format(time * 1000)}${Math.abs(time - now()) > 20 * 3600 || dayOf(time) !== dayOf(now()) ? ` (${dayOf(time)})` : ''}`,
}, () => { showWeather(); if (picked?.type === 'weather') showPanel(); });
const dayOf = (time) => new Date(time * 1000).toLocaleDateString(htmlLang(), { timeZone: 'Europe/Lisbon', day: 'numeric', month: 'short' });
weather.example = exampleSky;
/** Shows the weather as it is known now, or takes it off the map. */
function showWeather() {
  weather.button($('weather'));
  $('clouds').setAttribute('aria-pressed', String(sky));
  if (!started) return;
  skyLayers.show(sky ? weather.scene : null);
  if (skyLayers.active) skyLayers.addTo(map, 'train'); else skyLayers.removeFrom(map); // nothing to draw costs nothing
}
function setWeather(on) {
  if (on) count('weather');
  sky = on;
  store('weather', on ? 'on' : 'off');
  showWeather();
  showPanel();
}

// Without the base map, vehicles, routes and stops still work on a plain background.
const plainMap = () => {
  if (started) return;
  baseMap = false;
  $('drive').hidden = true; // there are no streets
  map.setStyle({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] });
  showStatus();
};
map.once('error', (e) => { console.warn(`Base map: ${e.error?.message}`); plainMap(); });
setTimeout(plainMap, 15_000);

// --- Data ---

async function update(data) {
  if (!data) {
    // One lost request is no outage: there are still two minutes of movement to show.
    if (Date.now() - lastUpdate > 25_000) feed = 'down';
    showStatus();
    return;
  }
  feed = data.feed;
  fits = data.fits !== false;
  metroState = data.metroState === true;
  if (JSON.stringify(data.notices ?? []) !== JSON.stringify(notices)) { notices = data.notices ?? []; addTrains(); showPanel(); }
  // Network delay can only make the server clock look slow, so keep the highest reading.
  const reading = data.now - Date.now() / 1000;
  if (skew == null || reading > skew || skew - reading > 10) skew = reading;
  if (data.version && data.version !== api.version) {
    const net = await api.loadNetwork(data.version);
    for (const [id, v] of vehicles) if (!v.train && !suburban(id)) vehicles.delete(id);
    road = { lines: new Map(net.lines), stops: new Map(net.stops.map(([id, name, lat, lon, at]) => [id, { id, name, lat, lon, lines: at.map((i) => net.lines[i][0]) }])) };
    joinNetworks();
    drawStops();
    if (line && !timetabled(line) && !suburban(line)) openLine(lines.has(line) ? line : null, false); // a new timetable while the page was open
    openFromAddress();
    showSaved();
  }
  // If this fails the whole update is asked for again, so no vehicle is left without its path.
  await api.needShapes(data.vehicles.flatMap((v) => v.legs.map((l) => l.shape)));

  // Positions missed while the page was hidden are history, not late arrivals.
  const resumed = Date.now() - lastUpdate > 25_000;
  lastUpdate = Date.now();
  take(data, api, resumed);
  loadNext();
  showStatus();
}

const signAt = (stop) => signPicture(city.places, signOf(stop, isTram));
function drawStops() {
  map.getSource('stops')?.setData({
    type: 'FeatureCollection',
    features: [road.stops, suburb?.stops ?? []].flatMap((all) => [...all.values()]).map((s) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: { id: s.id, name: s.name, tram: s.lines.some(isTram), bus: !s.lines.every(isTram), sign: signOf(s, isTram) },
    })),
  });
}

/** Moves the vehicles to the positions in an answer. `keyOf` gives the names used in this page. */
function take(data, source, resumed, keyOf = (id) => id) {
  for (const { id, legs } of data.vehicles) {
    const v = { id: keyOf(id), legs };
    let entry = vehicles.get(v.id);
    const arrival = entry && !resumed ? now() : undefined;
    if (!entry) vehicles.set(v.id, (entry = { track: new VehicleTrack({ delay: DELAY }), guess: new EstimatedTrack(), heading: null, previous: null, drawn: null }));
    for (const sent of v.legs) {
      const leg = { ...sent, line: keyOf(sent.line) };
      entry.line = leg.line;
      entry.late = { trip: leg.trip, seconds: leg.late ?? null };
      const shape = source.shapes.get(leg.shape) ?? null;
      for (const [time, s, lat, lon, at, nextS, seconds, wait] of leg.fixes) {
        const stop = at && keyOf(at);
        const [x, y] = toMetres(lat, lon);
        const fix = { mode: s != null && shape ? 'shape' : 'raw', t: time, s, x, y, stop };
        entry.track.push(leg, shape, fix, arrival);
        entry.guess.push(leg, shape, { ...fix, next: nextS == null ? null : { s: nextS, seconds, wait } });
      }
    }
  }
}

function joinNetworks() {
  const all = [...nets.values(), ...(suburb ? [suburb] : [])];
  lines = new Map([...all.flatMap((n) => [...n.lines]), ...road.lines]);
  stops = new Map([...all.flatMap((n) => [...n.stops]), ...road.stops]);
}

/** New positions of Carris Metropolitana, or null when they did not come. */
function useSuburb(data, resumed) {
  if (data) take(data, suburb.api, resumed, suburb.keyOf);
  loadNext();
  showStatus();
}
/** Its lines and stops were loaded, or it was switched off. */
function suburbChanged() {
  if (suburb.absent) showGroups();
  for (const id of vehicles.keys()) if (suburban(id)) vehicles.delete(id);
  joinNetworks();
  drawStops();
  if (suburban(line)) openLine(lines.has(line) ? line : null, false);
  else if (suburban(picked?.id) && !stops.has(picked.id)) open(null);
  openFromAddress();
  showSaved();
  showStatus();
}
function setSuburb(on, remember = true) {
  if (!suburb || !started) return;
  if (remember) store('cm', on ? 'on' : 'off');
  suburb.set(on);
  showGroups();
  showStatus();
}

/** The metro, the trains or the ferries have loaded more trips or, when `fresh`, a new timetable. */
function netChanged(net, fresh) {
  if (fresh) {
    for (const [id, v] of vehicles) if (v.metro === net) vehicles.delete(id);
    joinNetworks();
    map.getSource('metro').setData({
      type: 'FeatureCollection',
      features: [...nets.values()].flatMap((n) => n.paths).map(({ line: key, type, coordinates }) => ({
        type: 'Feature', geometry: { type, coordinates }, properties: { kind: filterOf(key), line: key, colour: netOf(key).colours.get(key), side: city.side[bare(key)] ?? 0 },
      })),
    });
    map.getSource('stations').setData({
      type: 'FeatureCollection',
      features: [...nets.values()].flatMap((n) => [...n.stops.values()]).map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { kind: filterOf(s.id), id: s.id, name: s.name, sign: signOf(s, isTram) } })),
    });
    if (netOf(line) === net) openLine(lines.has(line) ? line : null, false);
    filterStops();
    openFromAddress();
    showSaved();
  }
  addTrains();
  showStatus();
}
function addTrains() {
  for (const [id, v] of vehicles) {
    if (!v.train || !v.metro.outdated(id, v)) continue;
    vehicles.delete(id);
    if (picked?.id === id) open(null);
  }
  for (const net of nets.values()) for (const [id, train] of net.trains()) if (!vehicles.has(id) && (train.live || !haltedNow(train.line))) vehicles.set(id, train);
  for (const [id, v] of vehicles) {
    if (!v.train || v.live || !haltedNow(v.line)) continue; // what sends GPS, or is announced, is really there
    vehicles.delete(id);
    if (picked?.id === id) open(null);
  }
}

// --- Strikes and disruptions ---

const kindFor = (key) => timetabled(key) ?? (suburban(key) ? 'cm' : 'live');
const haltedNow = (key) => halted(notices, kindFor(key), bare(key), now());
/** The lines of a notice, or only "Metro" when it is all of them. */
const lineNames = ({ kind, lines: own }) => (own.length === nets.get(kind)?.lines.size ? t().noticeWho[kind] : own.map((l) => nameOf(`${kind}:${l}`)).join(', '));
/** What a notice says: why, until when, and about whom. */
function noticeWords(n) {
  const s = t();
  const day = (time) => new Date(time * 1000).toLocaleDateString(htmlLang(), { timeZone: 'Europe/Lisbon', day: 'numeric', month: 'long' });
  const at = (time) => (day(time) === day(now()) ? hhmm.format(time * 1000) : s.dayAt(day(time), hhmm.format(time * 1000)));
  if (n.reason === 'silent') return n.state ? s.metroUntimed[n.state] : s.metroSilent;
  if (n.reason === 'quiet') return `${lineNames(n)}: ${s.metroQuiet}`;
  if (n.reason === 'operator') return `${lineNames(n)}: “${n.text}” (${s.saysMetro}).${n.warn ? '' : ` ${s.noTrains}`}`;
  const names = n.lines?.map((l) => (n.kind === 'live' || n.kind === 'cm' ? l : nameOf(`${n.kind}:${l}`) || l)).join(', ');
  const who = names ? s.noticeLines[n.kind](names) : s.noticeWho[n.kind];
  return `${s.reasons[n.reason]} ${n.from > now() ? s.fromUntil(at(n.from), at(n.until)) : s.until(at(n.until))}. ${who}: ${n.warn ? s.mayDelay : s.notSure}.`;
}
const noticeBox = (n, more = '') => el('p', { class: 'notice', textContent: noticeWords(n) + (more && !n.warn ? ` ${more}` : '') });
/** The notices about a line, now or within the hour that the times at a stop cover. */
const noticesOf = (key, within = 0) => noticesFor(notices, kindFor(key), bare(key), now(), now() + within);
const noticesAt = (stop) => [...new Set(stop.lines.flatMap((key) => noticesOf(key, 3600)))];
function showNotices() {
  const active = notices.filter((n) => n.from <= now() && now() < n.until && (n.kind !== 'cm' || suburb?.on));
  const words = active.map(noticeWords);
  $('notices').hidden = !active.length || trips.active || Boolean(phone() && picked && !folded); // an open panel says what concerns it, and the map needs the room
  if ($('notices').textContent !== words.join('')) $('notices').replaceChildren(...words.map((textContent) => el('p', { textContent })));
}

// --- The operator's own alerts, of Carris Metropolitana only ---

const alertList = new AlertList({ el, t, now, lang: htmlLang, changed: () => showPanel() });
/** Those about these lines, as a part of a card, or null. */
function alertsBox(keys, within, { stop = null, ...how } = {}) {
  const lines = keys.filter(suburban).map(bare);
  if (!lines.length || !suburb?.on) return null;
  return alertList.section(alertsOf(suburb.alerts, lines, now(), within, stop && bare(stop)), { lines, known: suburb.alertsKnown, ...how });
}
/** Those about the rides of a trip, each at the time it is planned. */
function alertsOnWay(way) {
  const legs = way.legs.filter((l) => suburban(l.line));
  if (!legs.length || !suburb?.on) return null;
  const found = legs.flatMap((l) => alertsOf(suburb.alerts, [bare(l.line)], now(), l.alight - l.board, null, l.board));
  return alertList.section([...new Set(found)], { lines: legs.map((l) => bare(l.line)), name: true, known: suburb.alertsKnown });
}

// --- On time or late ---

// The usual transport standard: on time is from 1 minute early to 5 minutes late.
const punctuality = (seconds, known = fits) => {
  if (seconds == null || !known) return null; // unknown, or the timetable is not the one being run
  const minutes = Math.round(seconds / 60);
  return { minutes, kind: minutes > 5 ? 'late' : minutes < -1 ? 'early' : 'ok' };
};
/** Of the trip on screen: with positions two minutes behind, a vehicle may have begun another since. */
const punctualityOf = (v) => (v.late && v.late.trip === v.drawn?.info.trip ? punctuality(v.late.seconds, fitsOf(v.line)) : null);
const lateWords = ({ kind, minutes }) => (kind === 'ok' ? t().onTime : t()[kind](Math.abs(minutes)));
const latePill = (p) => p && el('span', { class: `pill ${p.kind}`, textContent: lateWords(p) });

// --- Drawing ---

const place = (v, time) => (v.train ? v : live ? v.guess : v.track).at(time);

const visible = (name) => (trips.lines ? trips.lines.has(name) : line ? name === line : group === 'all' || group === groupOf(name));
const detailFrom = () => (line || trips.lines ? 12.8 : 14); // dots below this zoom, models and badges above

let lastPaint = 0;
function tick(time) {
  requestAnimationFrame(tick);
  // Vehicles cross few pixels a second. Redrawing the map 60 times a second for
  // that would only drain the battery. Touching the map still runs at full speed.
  const every = game ? 0 : camera ? 30 : skyLayers.raining ? 40 : map.getZoom() < detailFrom() ? 250 : 45;
  if (time - lastPaint < every) return;
  lastPaint = time;
  // Phones may take the graphics away from a page in the background. The map
  // restores its own layers afterwards, but not ours.
  if (!map.getLayer('vehicles')) {
    if (map.isStyleLoaded()) { map.addLayer(vehicleLayer); showWeather(); }
    return;
  }
  if (game) game.tick(time); else if (camera) moveCamera(); else map.triggerRepaint();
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
    const p = place(v, time);
    if (!p || p.opacity === 0) {
      vehicles.delete(id);
      if (picked?.id === id) open(null);
      continue;
    }
    const chosen = picked?.type === 'vehicle' ? picked.id === id : trips.vehicle === id;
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
    if (game && (game.covers(id, p.x, p.y) || (kindOf(p.info.line) === 'metro' && city.key === 'lisboa'))) continue; // from the street nobody sees Lisbon's metro
    const kind = kindOf(p.info.line);
    const colour = colourOf(p.info.line);
    const under = kind === 'metro'; // the ground
    const rail = groupOf(p.info.line) === 'train';
    const { length, height, parts } = PARTS[under || kind === 'train' ? city[kind] : kind];
    // Never smaller than about 26 px long, so vehicles stay visible on a phone. Trains are long and thin, boats are large.
    const scale = Math.max(1, (({ metro: 64, train: 80, fertagus: 80, ferry: 44 }[kind] ?? 26) * metresPerPixel) / length);
    const { opacity } = p;
    // A train stops with its front at the end of the line, not with its middle.
    const s = rail ? Math.max(Math.min(p.s, p.shape.length - (length * scale) / 2), Math.min((length * scale) / 2, p.shape.length / 2)) : p.s;
    const { x, y } = rail ? pointAt(p.shape, s) : p;
    if (x < west - margin || x > east + margin || y < south - margin || y > north + margin) continue;

    const style = (kind === 'suburb' && chosen ? null : colour) ?? (chosen ? 'picked' : kind !== 'bus' ? 'tram' : dark ? 'busNight' : 'bus');
    if (!detail || v.heading == null) signs.push({ x, y, z: 0, text: '', style: !chosen && kind === 'bus' ? city.dot ?? style : style, width: chosen ? 34 : 22, lift: 0, opacity });
    if (!detail && !chosen) continue;
    if (detail && v.heading != null) {
      for (const part of parts) {
        const pose = p.mode === 'shape'
          ? along(p.shape, s + part.at * scale, (part.base * scale) / 2)
          : straight(p, v.heading, part.at * scale);
        if (ASIDE[kind]) aside(pose, ASIDE[kind] * scale);
        models.push({ model: part.model === 'bus' ? city.bus : part.model, ...pose, heading: pose.heading + (part.reversed ? 180 : 0), scale, opacity, front: chosen || under, tint: colour && tintOf(colour) }); // trains under the ground show through buildings
      }
    }
    if (chosen && p.gps && live && Math.hypot(p.gps.x - x, p.gps.y - y) > 15) signs.push({ ...p.gps, z: 0, text: '', style, width: 26, lift: 0, opacity: 0.75 });
    if (camera === 'ride' && chosen) continue; // the badge would sit in front of the view
    const late = punctualityOf(v);
    signs[chosen ? 'unshift' : 'push']({
      x, y, z: detail ? height * scale : 0, text: label(p.info.line), style, width: label(p.info.line).length > 5 ? 76 : 50, lift: 17, opacity, mark: late?.kind === 'late' ? `+${late.minutes}` : null,
    });
  }
  if (game) { const own = game.drawn(); models.push(...own.models); signs.unshift(...own.signs); }
  return { models, signs };
}

const ASIDE = { metro: 1.9, train: -1.9, fertagus: -1.9, ferry: 8, tram: 0 }; // metres to the right of the line, so two can pass. Trains keep left in Portugal
function aside(pose, d) {
  const h = (pose.heading * Math.PI) / 180;
  pose.x += Math.cos(h) * d;
  pose.y -= Math.sin(h) * d;
}
/** A place on the path or, for a long train at a terminus, straight on beyond its end. */
function beyond(shape, s) {
  const p = pointAt(shape, s);
  const over = s < 0 ? s : Math.max(0, s - shape.length);
  return over ? straight(p, p.heading, over) : p;
}
/** A rigid part resting on the path at two points, so it turns the way wheels do. */
function along(shape, s, half) {
  const a = beyond(shape, s - half);
  const b = beyond(shape, s + half);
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
  trips.draw();
  const ids = new Set();
  if (line && !trips.active) for (const id of routeOf(line).shapes) ids.add(id);
  const v = picked?.type === 'vehicle' && vehicles.get(picked.id);
  const own = game ? game.bus.shape : v?.drawn?.info.shape;
  if (own) ids.add(own);
  const of = line ?? (game ? game.bus.line : v?.drawn?.info.line) ?? '';
  const { shapes } = sourceOf(of);
  if (timetabled(of)) ids.clear(); // its lines have a layer of their own
  map.getSource('paths')?.setData({
    type: 'FeatureCollection',
    features: [...ids].map((id) => shapes.get(id)).filter(Boolean).map((s) => ({
      type: 'Feature', properties: { tram: isTram(of), ...(suburban(of) && { colour: colourOf(of) }) }, geometry: { type: 'LineString', coordinates: s.points.map(([lat, lon]) => [lon, lat]) },
    })),
  });
}

function filterStops() {
  if (!map.getLayer('stops')) return;
  const own = line && routeOf(line).stops;
  const shows = (kind) => (line ? filterOf(line) === kind : group === 'all' || group === kind);
  const onlyNet = nets.has(group);
  for (const id of ['stations', 'station-names']) {
    if (!map.getLayer(id)) continue;
    map.setLayoutProperty(id, 'visibility', [...nets.keys()].some(shows) ? 'visible' : 'none');
    map.setFilter(id, own ? ['in', ['get', 'id'], ['literal', own]] : onlyNet ? ['==', ['get', 'kind'], group] : null);
  }
  for (const kind of ['metro', 'train', 'ferry', 'tram']) {
    if (!map.getLayer(kind)) continue;
    map.setLayoutProperty(kind, 'visibility', shows(kind) ? 'visible' : 'none');
    map.setFilter(kind, line ? ['==', ['get', 'line'], line] : ['==', ['get', 'kind'], kind]);
    map.setPaintProperty(kind, 'line-opacity', line || group === kind ? 0.9 : 0.55);
  }
  const filter = own ? ['in', ['get', 'id'], ['literal', own]] : group === 'all' ? null : ['==', ['get', group], true];
  map.setLayoutProperty('stops', 'visibility', own || onlyNet ? 'none' : 'visible');
  if (map.getLayer('stop-names')) map.setLayoutProperty('stop-names', 'visibility', !own && onlyNet ? 'none' : 'visible');
  for (const id of ['line-stops', 'line-dots']) map.setLayoutProperty(id, 'visibility', own ? 'visible' : 'none');
  for (const id of ['stops', 'line-stops', 'line-dots', 'stop-names']) if (map.getLayer(id)) map.setFilter(id, filter);
}

// --- Camera ---

const top = () => $('results').hidden ? document.querySelector('header').offsetHeight : 150; // what covers the map from above, on a phone
const room = () => (phone() ? { top: top(), bottom: $('panel').offsetHeight, left: 0, right: 0 } : { top: 0, bottom: 0, left: 400, right: 0 });
let settled = 0; // when the first flight to the vehicle ends
function setCamera(mode) {
  camera = mode;
  if (baseMap) map.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', mode === 'ride' ? 0.5 : 0.88);
  const p = mode && vehicles.get(picked?.id)?.drawn;
  if (p) {
    const [lat, lng] = toLatLon(p.x, p.y);
    const heading = vehicles.get(picked.id).heading ?? map.getBearing();
    settled = performance.now() + 1200;
    map.easeTo({
      center: [lng, lat], duration: 1200, padding: room(),
      ...(mode === 'ride' ? { zoom: phone() ? 18.8 : 19.4, pitch: 70, bearing: heading } : { zoom: Math.max(map.getZoom(), 16.5), pitch: 55 }),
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

/** For the totals of what is opened, see web/visits.js. What is done in the demo does not count. */
function count(thing) { if (!demo) opened(city.key, thing); }

function open(next) {
  if (next?.type !== 'trip' || picked?.type !== 'trip') folded = false;
  if (!next || ['line', 'place'].includes(next.type)) trips.end(); // a vehicle or stop is only looked at on the way
  picked = next;
  if (camera) setCamera(null);
  stopInfo = null;
  if (next?.id !== nextInfo?.id) nextInfo = null;
  allNext = false;
  alertList.reset();
  map.setGlobalStateProperty('stop', next?.type === 'stop' ? next.id : '');
  drawPaths();
  showPanel();
  if (next?.type === 'stop') loadStop();
  loadNext();
  refreshSaved();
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
    count(`line:${name}`);
    try { await sourceOf(name).line(bare(name)); } catch (e) { console.warn(e.message); }
    if (line !== name) return;
  }
  drawPaths();
  filterStops();
  if (!name || !fit) return;
  const bounds = new maplibregl.LngLatBounds();
  for (const id of routeOf(name).shapes) for (const [lat, lon] of sourceOf(name).shapes.get(id)?.points ?? []) bounds.extend([lon, lat]);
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
  count(`stop:${id}`);
  open({ type: 'stop', id });
  if (fly) map.easeTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 16.3), offset: phone() ? [0, -60] : [180, 0] });
}

function openVehicle(id, mode = null) {
  const v = vehicles.get(id);
  if (!v || (!v.train && !v.track.legs.length)) return;
  if (line && v.line !== line) { line = null; showGroups(); filterStops(); }
  v.drawn ??= place(v, now());
  if (v.line) count(`line:${v.line}`);
  open({ type: 'vehicle', id });
  if (mode) setCamera(mode);
}

function openFromAddress() {
  const wantedLine = params.get('line');
  const wantedStop = params.get('stop');
  // Buses, metro, trains and ferries load apart: each opens what is its own.
  const later = (key) => timetabled(key) || (suburb && suburban(key)); // a link to the latter switches them on
  if (!lines.has(wantedLine) && later(wantedLine) || !stops.has(wantedStop) && later(wantedStop)) return;
  params.delete('line');
  params.delete('stop');
  if (lines.has(wantedLine)) openLine(wantedLine, !wantedStop);
  if (stops.has(wantedStop)) openStop(wantedStop);
}

map.on('click', (e) => {
  if (game) return;
  $('results').hidden = true;
  if (trips.choosing) { trips.startFrom({ name: null, lat: e.lngLat.lat, lon: e.lngLat.lng }); return; }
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
  for (const f of map.queryRenderedFeatures(near, { layers: ['stops', 'line-stops', 'line-dots', 'stations'] })) {
    const p = map.project(f.geometry.coordinates);
    const raised = f.layer.id !== 'line-dots' && ['bus', 'tram', 'both', 'suburb'].includes(f.properties.sign) ? 14 : 0; // a sign on a pole is above its place
    const d = Math.hypot(p.x - e.point.x, Math.max(0, Math.abs(p.y - raised / 2 - e.point.y) - raised / 2)) + 6; // on a tie the vehicle wins: it moves away
    if (!best || d < best.d) best = { d, stop: f.properties.id };
  }
  if (best?.stop) openStop(best.stop, false);
  else if (best) openVehicle(best.id);
  else if (trips.active) { if (picked?.type !== 'trip') open({ type: 'trip' }); else if (trips.way && !folded) fold(true); }
  else if (line) openLine(line, false);
  else if (picked) open(null);
  else openPlace({ name: null, lat: e.lngLat.lat, lon: e.lngLat.lng }, false);
});

/** @param place { name, lat, lon, kind?, area? }, the name being null for a point on the map */
function openPlace(place, fly = true) {
  if (line) { line = null; showGroups(); filterStops(); }
  open({ type: 'place', place });
  if (fly) map.easeTo({ center: [place.lon, place.lat], zoom: Math.max(map.getZoom(), 15.5), offset: phone() ? [0, -60] : [180, 0] });
}
const places = new Places(city.places);
const trips = new Trips({
  map, api, city, el, badge: (...a) => badge(...a), muted: (x) => muted(x), heading: (...c) => heading(...c), open, openStop, openVehicle, now, duration, phone,
  fits: (key) => fitsOf(key), dayName: (date) => dayName(date), notices: () => notices, noticeBox, alertsOnWay, picked: () => picked, nets, netOf, netBadge, sourceOf, colourOf, suburb, stop: (id) => stops.get(id), stops: () => stops, room: () => ({ top: top(), bottom: $('panel').offsetHeight }), fold: () => fold(true), toTop: () => { $('panel').scrollTop = 0; },
  changed: () => { drawPaths(); showPanel(); showStart(); }, clearLine: () => { if (line) { line = null; showGroups(); filterStops(); } },
  search: () => { $('search').value = ''; $('search').focus(); search(); },
});
const saved = new Saved({
  text: stored(city.saved), keep: (text) => store(city.saved, text), stops: () => stops, sourceOf, demo, el, t, now, nameOf, dayName: (date) => dayName(date), openStop, noticesAt, noticeBox,
  off: (id) => suburban(id) && !suburb?.on && (() => setSuburb(true)),
  loaded: (id) => Boolean(suburban(id) ? suburb?.api.version && suburb.stops.size : timetabled(id) ? netOf(id)?.api.version : road.stops.size), keyOf: (id, name) => netOf(id)?.keyOf(name) ?? name, clock: (time) => hhmm.format(time * 1000),
  badge: (...a) => badge(...a), muted: (x) => muted(x), heading: (...c) => heading(...c), changed: () => { showSavedButton(); if (picked?.type === 'saved') showPanel(); },
});
let greeted = params.has('stop') || params.has('line'); // a link to something else comes first
/** Once the stops are known: opens the saved ones by itself, but only at the start and over nothing else. */
function showSaved() {
  saved.match();
  showSavedButton();
  if (!greeted && saved.stops.length) {
    greeted = true;
    if (!picked && !line && $('results').hidden) open({ type: 'saved' });
  }
  if (picked?.type === 'saved') { showPanel(); refreshSaved(); }
}
function showSavedButton() {
  $('saved').hidden = !saved.any;
  $('saved').title = t().saved;
  $('saved').setAttribute('aria-label', t().saved);
}
function refreshSaved() { if (picked?.type === 'saved' && !document.hidden && !(folded && phone())) saved.refresh($('panel')); }
$('saved').onclick = () => { $('results').hidden = true; open(picked?.type === 'saved' ? null : { type: 'saved' }); };
$('panel').addEventListener('scroll', refreshSaved, { passive: true });
document.addEventListener('visibilitychange', refreshSaved);
setInterval(refreshSaved, 2000);
function netBadge(key) {
  const colour = netOf(key).colours.get(key) ?? '#777777';
  const e = el('span', { class: 'badge', textContent: { train: t().trainShort, ferry: t().boat, fertagus: label(key), tram: label(key) }[timetabled(key)] ?? nameOf(key) });
  Object.assign(e.style, { background: colour, color: inkOn(colour) });
  return e;
}
/** The search box asks for the start of a trip while one is being chosen. */
function showStart() {
  $('search').placeholder = trips.choosing ? t().chooseStart : t().search;
  $('search').setAttribute('aria-label', $('search').placeholder);
}

// --- Interface ---

function el(tag, props = {}, ...children) {
  const { class: name, pressed, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  if (name) e.className = name;
  if (pressed !== undefined) e.setAttribute('aria-pressed', String(pressed));
  e.append(...children.filter((c) => c != null && c !== false));
  return e;
}
const badge = (name, tag = 'span', props = {}) => {
  const colour = colourOf(name);
  return el(tag, { class: `badge${isTram(name) ? ' tram' : ''}`, textContent: label(name), ...(colour && { style: `background:${colour};color:${inkOn(colour)}`, title: nameOf(name) }), ...props });
};

function showGroups() {
  $('groups').replaceChildren(...['all', ...(city.trams ? ['tram'] : []), 'bus', ...[...nets.keys()].filter((k) => k !== 'fertagus')].map((g) => el('button', {
    type: 'button', textContent: t()[g], pressed: !line && group === g,
    onclick: () => { group = g; openLine(null); $('search').value = ''; showLang(); },
  })));
  // The suburb may turn out to have no timetable, so its switch is looked at again here.
  $('suburb').hidden = !suburb || suburb.absent;
  if (suburb) $('suburb').setAttribute('aria-pressed', String(suburb.on));
}

const linesAt = (s) => (timetabled(s.id) ? `${t()[filterOf(s.id)]}: ${s.lines.map(['tram', 'fertagus'].includes(timetabled(s.id)) ? label : nameOf).join(', ')}` : s.lines.map(label).join(', '));
function search() {
  const q = plain($('search').value.trim());
  const list = $('results');
  list.hidden = false;
  const compare = new Intl.Collator('pt', { numeric: true }).compare;
  const pick = (action) => () => { list.hidden = true; $('search').value = ''; $('search').blur(); action(); };
  const near = q ? null : trips.choosing ? el('li', {}, el('button', { type: 'button', class: 'item', onclick: pick(() => trips.locate()) }, el('span', { class: 'star', textContent: '◎' }), el('span', { class: 'text', textContent: t().useMe }))) : nearButton();
  const foundLines = !q || trips.choosing ? [] : [...lines].map(([n, name]) => [n, nameOf(n), timetabled(n) ? `${t()[filterOf(n)]} ${name} ${nameOf(n)}` : name]).filter(([n, , words]) => plain(label(n)).startsWith(q) || (q.length > 2 && plain(words).includes(q)))
    .sort((a, b) => (plain(label(b[0])) === q) - (plain(label(a[0])) === q) || Boolean(timetabled(b[0])) - Boolean(timetabled(a[0])) || compare(a[0], b[0])).slice(0, 5);
  places.load().then((fresh) => { if (fresh && !list.hidden && $('search').value) search(); });
  const foundPlaces = q.length < 2 ? [] : places.find(q, 6);
  const foundStops = !q ? saved.stops : q.length < 3 ? [] : [...stops.values()].filter((s) => plain(s.id) === q || plain(s.name).includes(q))
    .sort((a, b) => Boolean(timetabled(b.id)) - Boolean(timetabled(a.id)) || compare(a.name, b.name)).slice(0, 10);
  const title = (textContent) => el('li', { class: 'title', textContent });
  const row = (icon, title, detail, action) => el('li', {}, el('button', { type: 'button', class: 'item', onclick: pick(action) },
    icon, el('span', { class: 'text' }, title, el('small', { textContent: detail }))));
  list.replaceChildren(
    ...(near ? [near] : []),
    ...foundLines.map(([n, name]) => row(badge(n), name, '', () => openLine(n))),
    ...(foundPlaces.length ? [title(t().places)] : []),
    ...foundPlaces.map((p) => row(el('span', { class: 'spot' }), p.name, [t().kinds[p.kind], p.area].filter(Boolean).join(', '), () => (trips.choosing ? trips.startFrom(p) : openPlace(p)))),
    ...(foundPlaces.length && foundStops.length ? [title(t().stopsFound)] : []),
    ...foundStops.map((s) => row(saved.has(s.id) ? el('span', { class: 'star', textContent: '★' }) : signAt(s), s.name, linesAt(s), () => (trips.choosing ? trips.startFrom(s) : openStop(s.id)))),
  );
  if (!list.children.length) list.append(el('li', { class: 'none', textContent: t().noResults }));
}
/** Asks the browser where we are, only when pressed. The position never leaves this page. */
function nearButton() {
  const s = t();
  const text = el('span', { class: 'text', textContent: s.near });
  const button = el('button', { type: 'button', class: 'item', onclick: () => {
    text.textContent = s.locating;
    if (!navigator.geolocation) { text.textContent = s.noLocation; return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const [x, y] = toMetres(coords.latitude, coords.longitude);
      const found = [...stops.values()].map((stop) => {
        const [a, b] = toMetres(stop.lat, stop.lon);
        return { stop, d: Math.hypot(a - x, b - y) };
      }).sort((a, b) => a.d - b.d).slice(0, 10).filter(({ d }) => d < 3000);
      if (!found.length) { text.textContent = s.tooFar; return; }
      $('results').replaceChildren(...found.map(({ stop, d }) => el('li', {}, el('button', { type: 'button', class: 'item', onclick: () => {
        $('results').hidden = true;
        openStop(stop.id);
      } }, signAt(stop), el('span', { class: 'text' }, stop.name, el('small', { textContent: linesAt(stop) })), el('span', { class: 'when', textContent: `${Math.round(d / 10) * 10} m` })))));
    }, () => { text.textContent = s.noLocation; }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
  } }, el('span', { class: 'star', textContent: '◎' }), text);
  return el('li', {}, button);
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
  try { const data = await sourceOf(id).stop(bare(id)); if (picked?.id === id) stopInfo = { id, data }; }
  catch (e) { console.warn(e.message); if (picked?.id === id && !stopInfo?.data) stopInfo = { id, failed: true }; }
  showPanel();
}
setInterval(() => { if (!document.hidden) { loadStop(); loadNext(); } }, 7000);

let nextInfo = null; // stops ahead of the open vehicle: { id, data } or { id, failed }
let allNext = false; // true: all of them are shown, not only the first few. Also for the lines of a stop
let asking = null; // the vehicle being asked about
/** Asks for the stops ahead of the open vehicle, but only when it has sent a position since the last answer. */
async function loadNext() {
  const id = picked?.type === 'vehicle' && picked.id;
  const v = vehicles.get(id);
  if (!v || v.train || asking === id || (nextInfo?.data && nextInfo.data.t >= v.guess.fix.t)) return;
  asking = id;
  const first = !nextInfo;
  try { const data = await sourceOf(id).vehicle(bare(id)); if (picked?.id === id) nextInfo = { id, data }; }
  catch (e) { console.warn(e.message); if (picked?.id === id && !nextInfo?.data) nextInfo = { id, failed: true }; }
  if (asking === id) asking = null;
  if (picked?.id !== id) return;
  showPanel();
  if (first && camera) setCamera(camera); // the panel has grown, so the middle of the free map has moved
}

// On a phone every panel can be folded to a slim bar, to see the map: with its handle, or by swiping it.
let folded = false;
function fold(on) {
  if (!phone() || !picked) return;
  folded = on;
  $('panel').scrollTop = 0;
  showPanel();
  if (camera) setCamera(camera);
  else if (on && picked.type === 'trip') trips.fit();
}
{
  const panel = $('panel');
  let drag = null; // { y, bar: began on the handle or title, moved }
  panel.addEventListener('touchstart', (e) => {
    drag = phone() && e.touches.length === 1 ? { y: e.touches[0].clientY, bar: folded || Boolean(e.target.closest('.handle, .top')), moved: 0 } : null;
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (!drag) return;
    const moved = e.touches[0].clientY - drag.y;
    // Elsewhere in the panel a finger scrolls the text, unless it pulls down from the very top.
    if (!drag.moved && !drag.bar && (panel.scrollTop > 0 || moved < 0)) { drag = null; return; }
    if (!drag.moved && Math.abs(moved) < 8) return;
    e.preventDefault();
    drag.moved = moved;
    panel.style.transform = moved > 0 && !folded ? `translateY(${moved}px)` : '';
  }, { passive: false });
  const drop = (e) => {
    panel.style.transform = '';
    const moved = drag?.moved ?? 0;
    drag = null;
    if (e.type === 'touchend' && Math.abs(moved) > 40 && moved > 0 !== folded) fold(moved > 0);
  };
  panel.addEventListener('touchend', drop);
  panel.addEventListener('touchcancel', drop);
  panel.addEventListener('click', (e) => { if (folded && e.target.closest('.top') && !e.target.closest('button')) fold(false); });
}

let panelKey = '';
function showPanel() {
  const panel = $('panel');
  let body = picked && { vehicle: vehiclePanel, stop: stopPanel, line: linePanel, about: aboutPanel, weather: () => weather.panel(), place: placePanel, trip: () => trips.panel(), saved: () => saved.panel(), top: topPanel, game: gamePanel }[picked.type](picked.id);
  panel.classList.toggle('tall', picked?.type === 'trip');
  panel.hidden = !body;
  if (body && phone()) {
    const handle = el('button', { type: 'button', class: 'handle', ariaLabel: folded ? t().unfold : t().fold, ariaExpanded: String(!folded), onclick: () => fold(!folded) });
    body = [handle, ...(folded ? [picked.type === 'trip' && trips.bar(() => fold(false)) || body[0]] : body)];
  }
  document.body.classList.toggle('on-trip', trips.active);
  if (body) {
    // Rebuild only when something changed, so taps and screen readers are not disturbed.
    const key = body.map((e) => e?.outerHTML ?? '').join('');
    if (key !== panelKey) {
      const focus = panel.contains(document.activeElement) ? [...panel.querySelectorAll('button')].indexOf(document.activeElement) : -1;
      const scroll = panel.scrollTop;
      const next = body.filter(Boolean);
      // The age of the GPS changes every second. On a vehicle, change only the parts that differ, or a tap on a stop gets lost.
      if (picked.type === 'vehicle' && panel.children.length === next.length) next.forEach((e, i) => { const old = panel.children[i]; if (old.outerHTML !== e.outerHTML) old.replaceWith(e); });
      else panel.replaceChildren(...next);
      panel.scrollTop = scroll;
      if (focus >= 0) panel.querySelectorAll('button')[focus]?.focus();
    }
    panelKey = key;
  } else panelKey = '';
  showNotices();
  document.documentElement.style.setProperty('--sheet', `${body && phone() ? panel.offsetHeight : 0}px`);
}
const heading = (...children) => el('div', { class: 'top' }, ...children,
  el('button', { type: 'button', class: 'close', textContent: '×', ariaLabel: t().close, onclick: () => (trips.active && picked?.type !== 'trip' ? open({ type: 'trip' }) : picked?.type === 'line' ? openLine(null) : line ? openLine(line, false) : open(null)) }));
const muted = (textContent) => el('p', { class: 'muted', textContent });

const goHere = (place) => el('button', { type: 'button', class: 'go', textContent: t().goHere, onclick: () => { count('go'); trips.goTo(place); } });
function placePanel() {
  const { place } = picked;
  const about = [t().kinds[place.kind], place.area].filter(Boolean).join(', ');
  return [heading(el('h1', { textContent: place.name ?? t().pin })), about && muted(about), el('div', { class: 'actions' }, goHere(place))];
}

const CHIPS = 11; // lines of a stop shown at first
const FEW = 3; // stops ahead shown at first, so the panel leaves room for the map
/** @param list [stop, what to say about when, its margin, true when it may not come there][] */
function aheadOf(title, list) {
  const row = ([id, when, margin, maybe]) => {
    const text = [el('span', { class: 'text' }, stops.get(id)?.name ?? '', maybe && el('small', { textContent: t().maybe })), when && el('span', { class: 'when' }, when, margin && el('small', { textContent: margin }))];
    return el('li', {}, el('button', { type: 'button', class: 'item', value: id, onclick: () => openStop(id) }, el('span', { class: 'pin' }), ...text));
  };
  return [
    el('h2', { textContent: title }),
    el('ul', { class: 'ahead' }, ...(allNext ? list : list.slice(0, FEW)).map(row)),
    list.length > FEW && el('button', { type: 'button', class: 'show', textContent: allNext ? t().fewStops : t().allStops(list.length), ariaExpanded: String(allNext), onclick: () => {
      allNext = !allNext;
      showPanel();
      if (camera) setCamera(camera);
    } }),
  ];
}
/** The margin that held 9 in 10 of the estimates we measured this far ahead, see docs/travel-times.md. Too small to mention for the nearest. */
const marginOf = (minutes) => { const m = !demo && (suburban(picked?.id) ? city.suburbMargins : city.margins).find(([from]) => minutes >= from)?.[1]; return m ? `± ${m} min` : null; };
function nextStops(p, lost) {
  const s = t();
  if (!nextInfo) return [el('h2', { textContent: s.nextPlain }), muted('…')];
  if (nextInfo.failed) return [el('h2', { textContent: s.nextPlain }), muted(s.failed)];
  const { trip, stops: ahead, against } = nextInfo.data;
  if (trip !== p.info.trip) return []; // two minutes behind, it is still drawn on its earlier trip
  if (against) return [muted(s.against)];
  if (!ahead.length) return p.shape && p.s > p.shape.length - 100 ? [] : [muted(s.noNext)];
  const timed = p.age < AGEING.fadeTo && ahead.some(([, eta]) => eta != null);
  return [
    ...aheadOf(timed ? s.next : s.nextPlain, ahead.map(([id, eta, maybe]) => {
      if (!timed || eta == null) return [id, null, null, maybe];
      const minutes = Math.round((eta - now()) / 60);
      return [id, minutes < 0 ? s.passed : s.minutes(minutes), marginOf(minutes), maybe]; // the next GPS will tell
    })),
    muted(timed ? (demo ? s.demoNote : s.nextNote) : lost ? s.noTimesOff : s.noTimes),
  ];
}

function vehiclePanel(id) {
  const p = vehicles.get(id)?.drawn;
  if (!p) return null;
  const s = t();
  const button = (mode) => el('button', { type: 'button', value: id, textContent: s[mode], pressed: camera === mode, onclick: () => setCamera(camera === mode ? null : mode) });
  if (timetabled(p.info.line)) {
    const name = stops.get(p.stop)?.name ?? '';
    const at = hhmm.format(p.when * 1000);
    const { pattern, row, live: known, metro } = vehicles.get(id);
    const ahead = stopsLeft(pattern, row, p.next);
    return [
      heading(badge(p.info.line, 'button', { type: 'button', onclick: () => openLine(p.info.line) }), el('h1', { textContent: s.towards(p.info.dest) })),
      !p.moving && el('p', { textContent: p.last ? s.lastStation(name) : known ? s.nowAt(name) : s.atStation(name, at) }),
      el('div', { class: 'actions' }, button('follow'), button('ride')),
      ...(ahead.length ? aheadOf(known ? s.metroNextLive : words(p.info.line, 'Next'), ahead.map(([stop, time]) => [metro.keyOf(stop), known ? s.minutes(Math.round((time - now()) / 60)) : hhmm.format(time * 1000)])) : []),
      muted(known && metro.latest ? s.metroNoteLive(waitsAge(metro)) : words(p.info.line, 'Note')),
      rough(p.info.line),
    ];
  }
  const lost = p.mode === 'raw' && p.shape && offsetFrom(p.shape, p.x, p.y) > 50;
  const note = !p.info.shape ? s.noShape : lost ? s.offRoute : p.held ? s.held : p.waiting ? s.waiting : null;
  const stop = stops.get(p.stop);
  const late = punctualityOf(vehicles.get(id));
  return [
    heading(badge(p.info.line, 'button', { type: 'button', onclick: () => openLine(p.info.line) }), el('h1', { textContent: p.info.dest ? s.towards(p.info.dest) : lines.get(p.info.line) ?? '' })),
    late && el('p', {}, latePill(late), el('span', { class: 'muted', textContent: ` ${demo ? s.lateDemo : s.lateNote}` })),
    el('div', { class: 'actions' }, button('follow'), button('ride'), baseMap && DRIVEN.includes(kindOf(p.info.line)) && el('button', { type: 'button', textContent: s.drive, onclick: () => startGame(id) })),
    alertsBox([p.info.line], BUS, { show: 1 }),
    ...nextStops(p, lost),
    stop && el('p', { textContent: s.lastStop(stop.name) }),
    el('p', { textContent: (demo ? s.simAge : s.age)(duration(p.age)) }),
    live && muted(s.guess),
    note && muted(note),
  ];
}

/** Away from the planned path in its last two positions, so not just one bad reading. */
function offRoute(v) {
  if (v.train) return false;
  const leg = v.track.legs[v.track.legs.length - 1];
  const f = leg?.track.fixes ?? [];
  return Boolean(leg?.track.shape) && f.length > 1 && f.slice(-2).every((x) => x.mode === 'raw');
}

function linePanel(name) {
  const s = t();
  const own = [...vehicles].filter(([, v]) => v.line === name && v.drawn);
  const away = own.filter(([, v]) => offRoute(v)).length;
  const ways = new Map();
  for (const [id, v] of own) {
    const { dest } = v.drawn.info;
    if (!ways.has(dest)) ways.set(dest, []);
    ways.get(dest).push([id, v]);
  }
  return [
    heading(badge(name), el('h1', { textContent: nameOf(name) })),
    el('p', { textContent: !timetabled(name) ? s.running(own.length) : own.length ? (announced(name) ? s.metroCountLive : words(name, 'Count'))(own.length) : netWords(netOf(name), name) }),
    ...noticesOf(name).map((n) => noticeBox(n)),
    alertsBox([name], LINE),
    timetabled(name) && own.length > 0 && muted(announced(name) ? s.metroNoteLive(waitsAge(netOf(name))) : words(name, 'Note')),
    rough(name),
    away > 1 && el('p', { class: 'notice', textContent: s.diverted(away, own.length) }),
    ...[...ways].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).flatMap(([dest, list]) => [
      el('h2', { textContent: dest ? s.towards(dest) : s.unknownWay }),
      el('ul', {}, ...list.sort(([, a], [, b]) => (b.drawn.s ?? 0) - (a.drawn.s ?? 0)).map(([id, v]) => el('li', {}, el('button', {
        type: 'button', class: 'item', onclick: () => openVehicle(id, 'follow'),
      }, el('span', { class: 'text' }, stops.get(v.drawn.stop)?.name ?? s.onTheWay, v.train ? null : el('small', { textContent: s.ago(duration(Math.round(v.drawn.age / 5) * 5)) })), latePill(punctualityOf(v)))))),
    ]),
  ];
}

function aboutPanel() {
  const { title, sections } = about(language(), city.about, visits);
  return [
    heading(el('h1', { textContent: title })),
    ...sections.flatMap((s) => [
      el('h2', { textContent: s.title }),
      s.text && el('p', { textContent: s.text }),
      s.links && el('ul', { class: 'links' }, ...s.links.map(([name, href, detail]) => el('li', {},
        el('a', { textContent: name, href, target: '_blank', rel: 'noopener' }), detail ? `: ${detail}` : ''))),
    ]),
  ];
}
let topInfo = null; // the most viewed lines: { from, fewest, lines: [line, name, visits][] } or { failed }
async function loadTop() {
  try {
    const res = await fetch(`${city.api}/top`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    topInfo = await res.json();
  } catch (e) { console.warn(`Most viewed lines: ${e.message}`); topInfo = { failed: true }; }
  if (picked?.type === 'top') showPanel();
}
function topPanel() {
  const s = t();
  const title = heading(el('h1', { textContent: s.top }));
  if (!topInfo) return [title, muted('…')];
  if (topInfo.failed || !topInfo.from) return [title, muted(s.topFailed)];
  const { from, fewest, lines: most } = topInfo;
  const show = (key) => {
    if (lines.has(key)) return () => openLine(key);
    // Its operator is switched off: a link to one of its lines switches it on, and so does this.
    if (suburban(key) && suburb && !suburb.on && !suburb.absent) return () => { params.set('line', key); setSuburb(true, false); };
    return null;
  };
  return [
    title,
    most.length ? el('ol', { class: 'top-lines' }, ...most.map(([key, name, n]) => {
      const onclick = show(key);
      return el('li', {}, el(onclick ? 'button' : 'div', { class: 'item', ...(onclick && { type: 'button', onclick }) },
        badge(key), el('span', { class: 'text', textContent: lines.has(key) ? nameOf(key) : name }), el('span', { class: 'when', textContent: s.visits(n.toLocaleString(htmlLang()), n) })));
    })) : el('p', { textContent: s.topNone(fewest) }),
    muted(s.topNote(dayName(from.replaceAll('-', '')), fewest)),
  ];
}
/** What is used less often: the other city, Carris Metropolitana, the dark map, the language and the information. */
function showMenu(shown) {
  $('menu').hidden = !shown;
  $('more').setAttribute('aria-expanded', String(shown));
  if (shown) $('results').hidden = true;
}
$('more').onclick = () => showMenu($('menu').hidden);
document.addEventListener('pointerdown', (e) => { if (!$('menu').contains(e.target) && !$('more').contains(e.target)) showMenu(false); }, true);
document.addEventListener('focusin', (e) => { if (!$('menu').contains(e.target) && !$('more').contains(e.target)) showMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('menu').hidden) { showMenu(false); $('more').focus(); } });
$('suburb').onclick = () => setSuburb(!suburb.on);
$('clouds').onclick = () => setWeather(!sky);
$('detail').onclick = () => setDetail(!detailed);
$('weather').onclick = () => { open(picked?.type === 'weather' ? null : { type: 'weather' }); $('panel').scrollTop = 0; };
$('top').onclick = () => { showMenu(false); open(picked?.type === 'top' ? null : { type: 'top' }); $('panel').scrollTop = 0; if (picked) loadTop(); };
$('drive').onclick = () => { showMenu(false); if (picked?.type === 'game') open(null); else openGame(); };
$('city').addEventListener('click', () => count('city'));
$('about').onclick = () => { showMenu(false); open(picked?.type === 'about' ? null : { type: 'about' }); $('panel').scrollTop = 0; };

/** A date from the timetable, such as 20270101, in words. */
const dayName = (date) => new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T12:00:00Z`).toLocaleDateString(htmlLang(), { timeZone: 'Europe/Lisbon', day: 'numeric', month: 'long' });
const hhmm = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' });
function stopPanel(id) {
  const s = t();
  const stop = stops.get(id);
  // A large terminal has dozens of lines, which would push the departures out of sight.
  const many = stop.lines.length > CHIPS + 3 && !allNext;
  const chips = el('div', { class: 'chips' }, ...(many ? stop.lines.slice(0, CHIPS) : stop.lines).map((n) => badge(n, 'button', { type: 'button', onclick: () => openLine(n) })),
    many && el('button', { type: 'button', class: 'more-lines', textContent: `+${stop.lines.length - CHIPS}`, ariaLabel: s.allLines(stop.lines.length), title: s.allLines(stop.lines.length), onclick: () => { allNext = true; showPanel(); } }));
  const kept = saved.has(id);
  const star = el('button', { type: 'button', class: 'close star', textContent: kept ? '★' : '☆', ariaLabel: kept ? s.unkeep : s.keep, pressed: kept, onclick: () => {
    saved.toggle(stop);
    showPanel();
  } });
  const top = [heading(signAt(stop), el('h1', { textContent: stop.name }), star), chips, el('div', { class: 'actions' }, goHere(stop)), ...noticesAt(stop).map((n) => noticeBox(n, s.noTimesShown)), alertsBox(stop.lines, STOP, { stop: id, show: 1, name: true })];
  if (!stopInfo) return top;
  if (stopInfo.failed) return [...top, muted(s.failed)];
  const { coming, scheduled, timetableFits, ended } = stopInfo.data;
  const row = (props, name, dest, detail, when, late = null) => el('li', {}, el(props.onclick ? 'button' : 'div', { class: 'item', ...props },
    badge(name), el('span', { class: 'text' }, dest ?? nameOf(name), detail && el('small', { textContent: detail })), el('span', { class: 'when' }, when, latePill(late))));
  if (timetabled(id)) {
    const net = netOf(id);
    const board = coming.filter((c) => !c.ends);
    const age = board.length > 0 && now() - Math.max(...board.map((c) => c.t));
    return [
      ...top,
      ...(board.length ? [
        el('h2', { textContent: s.coming }),
        // A train without an id is still on its way to where it turns round.
        el('ul', {}, ...board.map((c) => row(c.id && vehicles.has(net.keyOf(c.id)) ? { type: 'button', onclick: () => openVehicle(net.keyOf(c.id), 'follow') } : {}, net.keyOf(c.line), c.dest, null, s.minutes(Math.round((c.eta - now()) / 60))))),
        muted(s.metroComing(duration(Math.max(0, Math.round(age / 5) * 5)))),
      ] : []),
      el('h2', { textContent: s.scheduled }),
      scheduled.length ? el('ul', {}, ...scheduled.map((d) => row({}, netOf(id).keyOf(d.line), d.dest, null, hhmm.format(d.t * 1000)))) : muted(noticesAt(stop).some((n) => !n.warn) ? s.noneLeft : words(id, netOf(id).state === 'ended' ? 'Ended' : 'None')),
      scheduled.length ? muted(words(id, 'Times')) : null,
      ...stop.lines.map(rough),
    ];
  }
  return [
    ...top,
    el('h2', { textContent: s.coming }),
    coming.length ? el('ul', {}, ...coming.map((c) => row(
      { type: 'button', onclick: () => openVehicle(c.id, 'follow') }, c.line, c.ends ? s.ends : c.dest,
      `${s.stopsAway(c.stopsAway)}, ${s.ago(duration(Math.round(Math.max(0, now() - c.t) / 5) * 5))}${c.maybe ? `, ${s.maybe}` : ''}`,
      c.eta == null ? '' : s.minutes(Math.round((c.eta - now()) / 60)), punctuality(c.late, timetableFits !== false),
    ))) : muted({ down: suburban(id) ? s.cmDown : s.down, frozen: suburban(id) ? s.cmFrozen : s.frozen }[suburban(id) ? suburb.feed : feed] ?? s.nobody),
    coming.length ? muted(demo ? s.demoNote : s.comingNote) : null,
    ...(scheduled.length ? [
      el('h2', { textContent: s.scheduled }),
      ended ? el('p', { class: 'notice', textContent: s.timetableEnded(dayName(ended)) }) : null, // before the times, so that nobody misses it
      el('ul', {}, ...scheduled.map((d) => row({}, d.line, d.dest, null, hhmm.format(d.t * 1000)))),
      ended ? null : timetableFits === false ? el('p', { class: 'notice', textContent: s.wrongTimetable }) : muted(s.scheduledNote),
    ] : []),
  ];
}

/** What there is to say about the metro, the trains, the ferries or the trams as a whole, or about the chosen line. */
function netWords(net, key = line) {
  const say = (what) => t()[net.kind + what];
  if (net.state !== 'ok') return say({ loading: 'Loading', down: 'Down', ended: 'Ended' }[net.state]);
  const own = [...vehicles.values()].filter((v) => v.metro === net && visible(v.line));
  const known = own.filter((v) => v.live).length;
  if (known) return t().metroStatusLive(known, own.length - known);
  if (own.length) return say('Status')(own.length);
  return (key ? [key] : [...net.lines.keys()]).some(haltedNow) ? t().notShown : say('None');
}

/** The same for a filter. That of the trains covers two operators, which are counted together. */
function groupWords(own) {
  const count = [...vehicles.values()].filter((v) => own.includes(v.metro) && visible(v.line)).length;
  if (own.length > 1 && count && own.every((net) => net.state === 'ok')) return t().trainsStatus(count);
  return [...new Set(own.map((net) => netWords(net)))].join(' · ');
}

const link = (textContent, href) => el('a', { textContent, href });
function showStatus() {
  const s = t();
  showNotices();
  const out = $('status-text');
  const only = [...nets.values()].filter((net) => (line ? net === netOf(line) : filterOf(net.keyOf('')) === group));
  $('view').hidden = only.length > 0; // there are no positions to choose between
  if (only.length) { $('light').className = ''; out.textContent = groupWords(only); return; }
  if (!feed || feed === 'starting') { out.textContent = s.loading; return; }
  $('light').className = demo ? '' : feed === 'ok' ? 'ok' : 'bad';
  let n = 0;
  let newest = 0;
  for (const v of vehicles.values()) if (!v.train && (trips.active || visible(v.line))) { n++; newest = Math.max(newest, v.track.newest); }
  if (feed === 'frozen') out.textContent = s.frozen;
  else if (feed === 'down') out.replaceChildren(`${s.down} `, demo ? '' : link(s.tryDemo, `${city.path}?demo=1`));
  else if (!baseMap) out.textContent = s.noMap;
  else if (demo) out.textContent = s.demoStatus(n);
  else {
    // Only vehicles with GPS count here. The rest say on their own card that they go by timetable or are estimated.
    const other = suburb?.on && !line ? { null: s.cmLoading, starting: s.cmLoading, down: s.cmDown, frozen: s.cmFrozen }[suburb.feed] : null;
    out.textContent = [n ? s.live(n, Math.max(0, Math.round(now() - newest))) : s.none, other].filter(Boolean).join(' · ');
  }
}
let visits = null; // { here, total, since }, each null when it is not known
function showVisits() {
  const s = t();
  const number = (n) => n.toLocaleString(htmlLang());
  const parts = visits ? [visits.here && s.here(number(visits.here)), visits.total && s.visits(number(visits.total), visits.total)].filter(Boolean) : [];
  $('visits').hidden = !parts.length;
  $('visits').textContent = parts.join(' · ');
}
countVisits(city.key, (counts) => { visits = counts; showVisits(); });
function showLang() {
  const s = t();
  document.documentElement.lang = htmlLang();
  const say = (id, words) => { $(id).querySelector('span').textContent = words; };
  $('more').setAttribute('aria-label', s.menu);
  $('more').title = s.menu;
  say('city', s.seeCity(otherCity.name));
  $('city').href = otherCity.path + (demo ? '?demo=1' : '');
  say('suburb', 'Carris Metropolitana');
  $('suburb').title = s.cmTitle;
  say('clouds', weatherWords(language()).switch);
  say('detail', s.detail);
  say('theme', s.dark);
  $('theme').setAttribute('aria-pressed', String(dark));
  say('lang', s.otherLabel);
  $('view').textContent = `${live ? s.viewNow : s.viewGps(DELAY / 60)} ⇄`;
  $('view').title = live ? s.toGps : s.toNow;
  $('view').setAttribute('aria-label', `${live ? s.viewNow : s.viewGps(DELAY / 60)}. ${$('view').title}`);
  say('top', s.top);
  say('drive', s.driveTitle);
  game?.say();
  say('about', about(language(), city.about).button);
  showStart();
  $('demo-banner').hidden = !demo;
  if (demo) $('demo-banner').replaceChildren(`${s.demo} `, link(s.leaveDemo, city.path));
  showGroups();
  showStatus();
  showVisits();
  showWeather();
  showSavedButton();
  showPanel();
}
$('theme').onclick = () => {
  const ms = now() * 1000;
  // Back to what the sun has it: nothing to remember.
  look = !dark === isNight(ms, city.centre) ? null : { dark: !dark, until: nextTurn(ms, city.centre) };
  if (look) store('look', JSON.stringify(look)); else forget('look');
  showLook();
};
/** Makes the page light or dark, when that has to change: at sunrise, at sunset or by the button. */
function showLook() {
  const wanted = isDark(now() * 1000, city.centre, look);
  if (wanted === dark) return;
  dark = wanted;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (started) { paintMap(); trips.drawn = null; drawPaths(); }
  showLang();
}
$('view').onclick = () => {
  live = !live;
  store('view', live ? 'now' : 'gps');
  showLang();
};
$('lang').onclick = () => { switchLang(); showLang(); };
showLang();
weather.run();
setInterval(() => { showLook(); showWeather(); addTrains(); showStatus(); if (picked) showPanel(); }, 1000);
window.carris = { map, vehicles, get stops() { return stops; }, now, frame, openStop, openLine, openVehicle, setCamera, trips, places, openPlace, skyLayers, startGame, get game() { return game; } }; // for browser checks
