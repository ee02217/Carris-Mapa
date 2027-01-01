// Our own colours over the OpenFreeMap "positron" style, for day and for night.
const DAY = {
  background: '#f4f1ea', park: '#d6e6c6', landcover_wood: '#c9dfb9', landuse_residential: '#efebe3',
  water: '#9cc7dd', waterway: '#9cc7dd', building: '#e6dccb',
  casing: '#d8d0c2', road: '#ffffff', minor: '#ffffff', path: '#e9e2d6', rail: '#d3ccc0', dash: '#f7f4ee', pier: '#f4f1ea', runway: '#ffffff', border: '#b5ada0',
  text: '#4c4a45', halo: '#fffdf8', waterText: '#3f7996',
  low: '#efe6d8', mid: '#e5dccd', high: '#d3d2cf', light: '#fff6e6', strength: 0.32, opacity: 0.88,
  path15: ['#c98a00', '#2f6f95'], stop: ['#fff', '#1d2329'], label: ['#1d2329', '#fff'],
  sky: { 'sky-color': '#8fc3e6', 'horizon-color': '#e9f1f3', 'fog-color': '#efece5' },
};
const NIGHT = {
  background: '#121a24', park: '#15291f', landcover_wood: '#17301f', landuse_residential: '#141d28',
  water: '#0a2a42', waterway: '#0a2a42', building: '#1b2634',
  casing: '#1a2431', road: '#3a4a5e', minor: '#2a3747', path: '#212c3a', rail: '#2e3b4b', dash: '#17202b', pier: '#121a24', runway: '#2a3747', border: '#3a4655',
  text: '#a9b6c4', halo: '#0f1720', waterText: '#6fa9cc',
  low: '#26364a', mid: '#2f425a', high: '#40566f', light: '#dbe6ff', strength: 0.4, opacity: 0.88,
  path15: ['#f5b800', '#6fb1d6'], stop: ['#dfe8f0', '#0f1720'], label: ['#eef1f3', '#0f1720'],
  sky: { 'sky-color': '#0b1626', 'horizon-color': '#24384f', 'fog-color': '#16212e' },
};

// For the night with city lights: darker walls, so that the windows stand out, and streets lit by lamps.
const LIT = {
  ...NIGHT, background: '#2a2540', landuse_residential: '#2c2742', park: '#1f3038', landcover_wood: '#20333a', building: '#3a3450',
  water: '#1b1f66', waterway: '#1b1f66', pier: '#3a3450', waterText: '#9fa8ee',
  casing: '#3a3040', road: '#8a6236', minor: '#5a4640', path: '#3a3450',
  low: '#50495f', mid: '#4e4964', high: '#4b486b', halo: '#17142a', text: '#dcd6e8', light: '#fff0e4', strength: 0.62, sun: [1.4, 215, 12],
  sky: { 'sky-color': '#37338f', 'horizon-color': '#7c66b4', 'fog-color': '#3b3566' },
};

/** Recolours the map. Layers a future version of the style no longer has are skipped. */
export function applyLook(map, dark, lights = false, lamps = false) {
  const c = !dark ? DAY : lights ? LIT : NIGHT;
  const paint = (id, name, value) => { if (map.getLayer(id)) map.setPaintProperty(id, name, value); };
  for (const l of map.getStyle().layers) {
    if (/^street-/.test(l.id)) continue;
    if (l.source !== 'openmaptiles' && l.type !== 'background') continue;
    const { id, type } = l;
    if (type === 'background') paint(id, 'background-color', c.background);
    else if (type === 'symbol') {
      paint(id, 'text-color', /water/.test(id) ? c.waterText : c.text);
      paint(id, 'text-halo-color', c.halo);
      if (/shield/.test(id)) { // white road signs: dark figures, and dimmed at night
        paint(id, 'text-color', DAY.text);
        paint(id, 'icon-opacity', dark ? 0.55 : 1);
      }
    } else if (type === 'fill') {
      paint(id, 'fill-color', c[id] ?? (/pier/.test(id) ? c.pier : /aeroway/.test(id) ? c.runway : c.background));
      if (id === 'building') paint(id, 'fill-outline-color', c.casing);
    } else if (type === 'line') {
      const colour = id === 'waterway' ? c.water : /dashline/.test(id) ? c.dash : /railway/.test(id) ? c.rail
        : /casing/.test(id) ? c.casing : /path/.test(id) ? c.path : /pier/.test(id) ? c.pier
          : /boundary/.test(id) ? c.border : /minor|subtle|taxiway/.test(id) ? c.minor : /aeroway/.test(id) ? c.runway : c.road;
      paint(id, 'line-color', colour);
    }
  }
  paint('buildings-3d', 'fill-extrusion-color', [
    'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 4, c.low, 18, c.mid, 60, c.high,
  ]);
  paint('buildings-3d', 'fill-extrusion-opacity', c.opacity);
  paint('paths', 'line-color', ['case', ['has', 'colour'], ['to-color', ['get', 'colour']], ['get', 'tram'], c.path15[0], c.path15[1]]);
  glow(map, dark && lights, lamps);
  const chosen = ['==', ['get', 'id'], ['global-state', 'stop']];
  for (const id of ['stops', 'line-stops', 'stations']) {
    paint(id, 'circle-color', ['case', chosen, '#1f6fe0', c.stop[0]]);
    paint(id, 'circle-stroke-color', ['case', chosen, '#fff', ['==', ['get', 'of'], 'cm'], dark ? '#ff7a7e' : '#c61d23', c.stop[1]]);
  }
  for (const id of ['stop-names', 'station-names']) {
    paint(id, 'text-color', c.label[0]);
    paint(id, 'text-halo-color', c.label[1]);
  }
  map.setLight({ anchor: 'map', position: c.sun ?? [1.4, 215, 38], color: c.light, intensity: c.strength });
  map.setSky({ ...c.sky, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.55, 'atmosphere-blend': 0 });
}

/** The light of the streets: a wide glow under the roads, and a brighter one on them. Both under the routes, names and stops.
 * `lamps`: whether the real street lamps are drawn too. Then no lamps are made up, and the light on the roads is dimmer. */
function glow(map, on, lamps) {
  const ids = ['street-glow', 'street-light', 'street-lamps'];
  if (!on) { for (const id of ids) if (map.getLayer(id)) map.removeLayer(id); return; }
  const first = map.getStyle().layers.find((l) => l['source-layer'] === 'transportation' && l.type === 'line')?.id;
  if (!first || map.getLayer('street-glow')) return;
  const big = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], true, false];
  const bridge = ['all', big, ['==', ['get', 'brunnel'], 'bridge']];
  const layer = (id, before, minzoom, paint, layout) => map.addLayer({
    id, type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom, paint, layout: { 'line-cap': 'round', 'line-join': 'round', ...layout },
    filter: ['all', ['step', ['zoom'], big, 13, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'], true, false]], ['!=', ['get', 'brunnel'], 'tunnel']],
  }, before);
  const zoomed = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
  layer('street-glow', first, 10, {
    'line-color': '#ffa53a',
    'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, ['case', big, 0.2, 0], 13, ['case', big, 0.4, 0.16]],
    'line-width': zoomed(10, 4, 14, ['case', big, 18, 10], 18, ['case', big, 80, 56]),
    'line-blur': zoomed(10, 4, 14, ['case', big, 16, 9], 18, ['case', big, 70, 50]),
  });
  layer('street-light', 'paths', 11, {
    'line-color': ['case', bridge, '#d5dcff', big, '#ffcf6b', '#e9a552'],
    'line-opacity': ['interpolate', ['linear'], ['zoom'], 11, ['case', big, 0.5, 0.1], 14, lamps ? ['case', big, 0.5, 0.2] : ['case', big, 0.95, 0.4]],
    'line-width': zoomed(11, 1.5, 14, ['case', big, 4.5, 2.2], 18, ['case', big, 30, 18]),
    'line-blur': zoomed(11, 1, 14, ['case', big, 3.5, 1.8], 18, ['case', big, 28, 17]),
  });
  if (lamps) return;
  layer('street-lamps', 'paths', 14.5, {
    'line-color': ['case', bridge, '#ffffff', '#fff0c4'], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.2, 0.85],
    'line-width': zoomed(14.5, 1.4, 18, 4), 'line-blur': 0.6, 'line-dasharray': [0, 12],
  });
}
