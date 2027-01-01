// Lisbon's junctions with traffic lights, as a small sign. Nobody publishes which light is on, so the three are always
// the same pale colour: never a red, an amber or a green.
import { LAMP_ZOOM, unpackLamps } from '../core/lamps.js';

const lngLat = (x, y) => [(x / 2 ** LAMP_ZOOM) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** LAMP_ZOOM))) * 180) / Math.PI];

/** The sign, drawn at three times its size. */
function sign(dark) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [36, 66];
  const c = canvas.getContext('2d');
  c.beginPath(); c.roundRect(7, 4, 22, 58, 9);
  c.fillStyle = dark ? '#15131f' : '#4a4d57'; c.fill();
  c.lineWidth = 2.5; c.strokeStyle = dark ? '#8d86a8' : '#ffffff'; c.stroke();
  c.fillStyle = dark ? '#f4e9d2' : '#e9ebf0';
  for (const y of [16, 33, 50]) { c.beginPath(); c.arc(18, y, 5.6, 0, 7); c.fill(); }
  return c.getImageData(0, 0, 36, 66);
}

export class Signals {
  constructor(name) { this.address = new URL(`./signals-${name}.bin`, import.meta.url); }

  async load() {
    const res = await fetch(this.address);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { first, at } = unpackLamps(new Uint8Array(await res.arrayBuffer()));
    this.data = { type: 'FeatureCollection', features: Array.from({ length: at.length / 2 }, (_, i) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: lngLat(first[0] + at[i * 2], first[1] + at[i * 2 + 1]) } })) };
  }

  /** Puts the signs on the map under the layer `before`, or takes them off. */
  show(map, on, dark, before) {
    if (!on) { if (map.getLayer('signals')) map.removeLayer('signals'); return; }
    for (const d of [false, true]) if (!map.hasImage(`signal-${d}`)) map.addImage(`signal-${d}`, sign(d), { pixelRatio: 3 });
    if (!map.getSource('signals')) map.addSource('signals', { type: 'geojson', data: this.data });
    if (!map.getLayer('signals')) {
      map.addLayer({
        id: 'signals', type: 'symbol', source: 'signals', minzoom: 15.5,
        layout: { 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 15.5, 0.6, 18, 1.15] },
        paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 15.5, 0, 16, 0.9] },
      }, before);
    }
    map.setLayoutProperty('signals', 'icon-image', `signal-${dark}`);
  }
}
