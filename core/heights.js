// Gives the buildings of a map tile their real heights. They were measured beforehand, see docs/heights.md,
// and come as one point inside each building with its height. So they still fit when the map is updated.
import { LAMP_ZOOM, unpackLamps } from './lamps.js';
import { area, buildingsIn } from './walls.js';

export const STEP = 0.5; // metres
export const LITTLE = 3.5; // metres: the most for a kiosk or a shed
const CELL = 4; // parts of a tile of LAMP_ZOOM, along each side

export class Heights {
  constructor(bytes) {
    const { first, at, values } = unpackLamps(bytes, 3);
    this.cells = new Map();
    for (let i = 0; i < values.length; i++) {
      const [x, y] = [first[0] + at[i * 2], first[1] + at[i * 2 + 1]];
      const key = this.#key(Math.floor(x * CELL), Math.floor(y * CELL));
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push([x, y, values[i] * STEP]);
    }
  }
  #key(x, y) { return x * 2 ** 21 + y; }

  /** The height of the building with these rings, in tiles of LAMP_ZOOM, or null. */
  of(rings) {
    const range = (k) => [Math.min(...rings[0].map((p) => p[k])), Math.max(...rings[0].map((p) => p[k]))].map((v) => Math.floor(v * CELL));
    const [[w, e], [n, s]] = [range(0), range(1)];
    for (let x = w; x <= e; x++) for (let y = n; y <= s; y++) for (const [px, py, height] of this.cells.get(this.#key(x, y)) ?? []) if (inside(rings, px, py)) return height;
    return null;
  }
}

function inside(rings, x, y) {
  let odd = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[j]; const [x1, y1] = ring[i];
    if ((y0 > y) !== (y1 > y) && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
  }
  return odd;
}

/** Whether a building is a kiosk or a bandstand, by its outline: small, and about as round as a hexagon. `metre`: how long one is in its units. */
export function isKiosk(rings, metre) {
  const [ring] = rings;
  if (rings.length > 1 || ring.length < 6) return false;
  const size = Math.abs(area(ring)) / 2;
  const around = ring.reduce((sum, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]; return sum + Math.hypot(a - x, b - y); }, 0);
  return size < 80 * metre ** 2 && (4 * Math.PI * size) / around ** 2 > 0.84;
}

/** A tile with only the buildings, as tall as they really are. Where that is not known, the map's own height stays. */
export function withHeights(tile, heights, { z, x, y }) {
  const { extent, buildings } = buildingsIn(tile);
  const size = 2 ** (LAMP_ZOOM - z);
  const n = Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z);
  const metre = (extent * 2 ** z) / (40_075_017 / Math.cosh(n));
  const groups = new Map(); // buildings of the same height make one feature, as in the map's own tiles
  for (const { rings, bottom, top } of buildings) {
    // What starts above the ground is a part of a building, drawn by hand: leave it.
    const real = bottom > 0 ? null : heights.of(rings.map((ring) => ring.map(([px, py]) => [(x + px / extent) * size, (y + py / extent) * size])));
    const add = (from, to, shape) => {
      const key = `${to}/${from}`;
      if (!groups.has(key)) groups.set(key, { top: to, bottom: from, rings: [] });
      groups.get(key).rings.push(...shape);
    };
    if (real && real <= LITTLE && isKiosk(rings, metre)) { // with a roof that sticks out, and a smaller one on top
      const [ring] = rings;
      const middle = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length);
      const wide = (by) => [ring.map((p) => p.map((v, k) => Math.round(middle[k] + (v - middle[k]) * by)))];
      add(0, real - 0.5, rings); add(real - 0.5, real, wide(1.25)); add(real, real + 0.6, wide(0.6));
    } else add(bottom, real ?? top, rings);
  }
  return encode(extent, [...groups.values()]);
}

// Writes https://github.com/mapbox/vector-tile-spec/tree/master/2.1
function encode(extent, features) {
  const varint = (out, n) => { while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } out.push(n); };
  const bytes = (out, field, data) => { varint(out, field * 8 + 2); varint(out, data.length); for (const b of data) out.push(b); };
  const number = (out, field, n) => { varint(out, field * 8); varint(out, n); };
  const layer = [];
  number(layer, 15, 2);
  bytes(layer, 1, new TextEncoder().encode('building'));
  const values = []; // in tenths of a metre
  const value = (v) => { const n = Math.round(v * 10); if (!values.includes(n)) values.push(n); return values.indexOf(n); };
  for (const { top, bottom, rings } of features) {
    const shape = []; let x = 0; let y = 0;
    const go = ([px, py]) => { for (const d of [px - x, py - y]) varint(shape, ((d << 1) ^ (d >> 31)) >>> 0); [x, y] = [px, py]; };
    for (const ring of rings) {
      varint(shape, 9); go(ring[0]);
      varint(shape, (ring.length - 1) * 8 + 2); for (const p of ring.slice(1)) go(p);
      varint(shape, 15);
    }
    const feature = []; const tags = [];
    for (const n of [0, value(top), 1, value(bottom)]) varint(tags, n);
    bytes(feature, 2, tags); number(feature, 3, 3); bytes(feature, 4, shape);
    bytes(layer, 2, feature);
  }
  for (const key of ['render_height', 'render_min_height']) bytes(layer, 3, new TextEncoder().encode(key));
  for (const n of values) bytes(layer, 4, [25, ...new Uint8Array(new Float64Array([n / 10]).buffer)]);
  number(layer, 5, extent);
  const tile = [];
  bytes(tile, 3, layer);
  return Uint8Array.from(tile);
}
