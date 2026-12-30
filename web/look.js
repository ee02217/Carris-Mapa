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

/** Recolours the map. Layers a future version of the style no longer has are skipped. */
export function applyLook(map, dark) {
  const c = dark ? NIGHT : DAY;
  const paint = (id, name, value) => { if (map.getLayer(id)) map.setPaintProperty(id, name, value); };
  for (const l of map.getStyle().layers) {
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
  const chosen = ['==', ['get', 'id'], ['global-state', 'stop']];
  for (const id of ['stops', 'line-stops', 'stations']) {
    paint(id, 'circle-color', ['case', chosen, '#1f6fe0', c.stop[0]]);
    paint(id, 'circle-stroke-color', ['case', chosen, '#fff', ['==', ['get', 'of'], 'cm'], dark ? '#ff7a7e' : '#c61d23', c.stop[1]]);
  }
  for (const id of ['stop-names', 'station-names']) {
    paint(id, 'text-color', c.label[0]);
    paint(id, 'text-halo-color', c.label[1]);
  }
  map.setLight({ anchor: 'map', position: [1.4, 215, 38], color: c.light, intensity: c.strength });
  map.setSky({ ...c.sky, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.55, 'atmosphere-blend': 0 });
}
