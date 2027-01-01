// Takes the buildings out of a vector tile, and their walls for the lit windows at night.
//
// Only what is needed is read: the layer "building", its outlines and two heights. Format:
// https://github.com/mapbox/vector-tile-spec/tree/master/2.1

/** Numbers for each wall: x0, y0, x1, y1 in tile units, bottom and top in decimetres, and a seed for its building. */
export const PER_WALL = 7;
const BLOCKS = 8; // along each side of a tile
const text = new TextDecoder();

/** Calls each(field, value) for the fields of a message: bytes for those with a length, else a number. */
function read(bytes, each) {
  let p = 0;
  const varint = () => {
    let value = 0; let factor = 1;
    for (;;) {
      if (p >= bytes.length || factor > 2 ** 63) throw new Error('Damaged tile');
      const b = bytes[p++];
      value += (b & 127) * factor;
      if (b < 128) return value;
      factor *= 128;
    }
  };
  while (p < bytes.length) {
    const key = varint();
    const wire = key & 7;
    if (wire === 0) each(key >>> 3, varint());
    else {
      const size = wire === 2 ? varint() : wire === 5 ? 4 : wire === 1 ? 8 : NaN;
      if (!(p + size <= bytes.length)) throw new Error('Damaged tile');
      each(key >>> 3, bytes.subarray(p, p + size), wire);
      p += size;
    }
  }
}
const numbers = (bytes) => {
  const out = [];
  for (let p = 0; p < bytes.length;) {
    let value = 0; let shift = 0; let b;
    do { b = bytes[p++]; value |= (b & 127) << shift; shift += 7; } while (b > 127);
    out.push(value >>> 0);
  }
  return out;
};
const signed = (n) => (n >>> 1) ^ -(n & 1);

function valueOf(bytes) {
  let out = null;
  read(bytes, (field, v, wire) => {
    const view = typeof v === 'number' ? null : new DataView(v.buffer, v.byteOffset, v.byteLength);
    out = field === 1 ? text.decode(v) : field === 6 ? (v % 2 ? -(v + 1) / 2 : v / 2) : field === 7 ? v === 1 : view == null ? v : wire === 5 ? view.getFloat32(0, true) : wire === 1 ? view.getFloat64(0, true) : null;
  });
  return out;
}

/**
 * Calls each(feature) for what a tile has in the layer with this name: { type, shape, value(key) }, and
 * returns the size of the tile in its own units. Type 2 is a line and 3 an area.
 */
export function featuresIn(tile, wanted, each) {
  let extent = 4096;
  read(tile, (field, layer) => {
    if (field !== 3) return;
    let name = ''; const features = []; const keys = []; const values = []; let size = 4096;
    read(layer, (f, v) => {
      if (f === 1) name = text.decode(v);
      else if (f === 2) features.push(v);
      else if (f === 3) keys.push(text.decode(v));
      else if (f === 4) values.push(v);
      else if (f === 5) size = v;
    });
    if (name !== wanted) return;
    extent = size;
    for (const feature of features) {
      let tags = []; let shape = []; let type = 0;
      read(feature, (f, v) => { if (f === 2) tags = numbers(v); else if (f === 3) type = v; else if (f === 4) shape = numbers(v); });
      const own = new Map(); // not an object, as the names come from outside
      for (let i = 0; i + 1 < tags.length; i += 2) own.set(keys[tags[i]], values[tags[i + 1]]);
      each({ type, shape, value: (key) => (own.has(key) ? valueOf(own.get(key)) : undefined) });
    }
  });
  return extent;
}

/**
 * The buildings of a tile: { extent, buildings: [{ rings, bottom, top }] }, heights in metres, as the map has them.
 * Each ring is a list of x, y in tile units, without the first point again at the end.
 */
export function buildingsIn(tile) {
  const buildings = [];
  const extent = featuresIn(tile, 'building', ({ type, shape, value }) => {
    if (type !== 3 || value('hide_3d') === true) return;
    const number = (key, otherwise) => { const v = value(key); return typeof v === 'number' ? v : otherwise; };
    const top = number('render_height', 6);
    const bottom = number('render_min_height', 0);
    let building = null;
    for (const ring of partsOf(shape)) {
      if (ring.length < 3) continue;
      if (area(ring) > 0 || !building) buildings.push((building = { rings: [], bottom, top })); // those the other way round are courtyards
      building.rings.push(ring);
    }
  });
  return { extent, buildings };
}

/** Twice the area of a ring, in the units of its points. Negative the other way round. */
export const area = (ring) => { let sum = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return sum; };

/** The rings of an area, or the pieces of a line, as lists of points. */
export function partsOf(shape) {
  const parts = []; let part = []; let x = 0; let y = 0;
  const end = () => { if (part.length) parts.push(part); part = []; };
  for (let i = 0; i < shape.length;) {
    const command = shape[i] & 7;
    const count = shape[i++] >>> 3;
    if (command === 7) { end(); continue; }
    if (command !== 1 && command !== 2) break; // not in the format
    if (command === 1) end();
    for (let k = 0; k < count && i + 1 < shape.length; k++) { x += signed(shape[i++]); y += signed(shape[i++]); part.push([x, y]); }
  }
  end();
  return parts;
}

/**
 * The walls in blocks of an eighth of a tile (about 240 m in Portugal), so that blocks off the screen can be skipped.
 * In a block the longest walls come first, so that from far away the short ones, too small to see, can be left out:
 * `atLeast[n]` is how many are n * 4 tile units long or more (about 2 m each).
 * @returns {{ walls: Int16Array, extent: number, blocks: { from: number, atLeast: number[], box: number[] }[] }}
 *   box: west, north, east, south in tile units, and the top in decimetres
 */
export function wallsOf(tile) {
  const walls = [];
  const { extent, buildings } = buildingsIn(tile);
  for (const { rings, bottom, top } of buildings) {
    if (top <= bottom) continue;
    for (const ring of rings) {
      const seed = Math.abs((ring[0][0] * 7919 + ring[0][1] * 104729) % 32749);
      for (let i = 0; i < ring.length; i++) {
        const wall = cut(ring[i], ring[(i + 1) % ring.length], extent);
        if (wall) walls.push([...wall, Math.round(bottom * 10), Math.round(top * 10), seed]);
      }
    }
  }
  const length = ([x0, y0, x1, y1]) => Math.hypot(x1 - x0, y1 - y0);
  const part = (a, b) => Math.min(BLOCKS - 1, Math.floor((((a + b) / 2) * BLOCKS) / extent));
  const groups = new Map();
  for (const w of walls) {
    const key = part(w[1], w[3]) * BLOCKS + part(w[0], w[2]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(w);
  }
  let from = 0;
  const blocks = [...groups.values()].map((group) => {
    group.sort((a, b) => length(b) - length(a));
    const atLeast = Array.from({ length: 9 }, (_, n) => { const i = group.findIndex((w) => length(w) < n * 4); return i < 0 ? group.length : i; });
    const box = [Infinity, Infinity, -Infinity, -Infinity, 0];
    for (const [x0, y0, x1, y1, , top] of group) {
      box[0] = Math.min(box[0], x0, x1); box[1] = Math.min(box[1], y0, y1);
      box[2] = Math.max(box[2], x0, x1); box[3] = Math.max(box[3], y0, y1); box[4] = Math.max(box[4], top);
    }
    from += group.length;
    return { from: from - group.length, atLeast, box };
  });
  return { walls: Int16Array.from([...groups.values()].flat(2)), extent, blocks };
}

/** A side of a building, cut at the edge of the tile, as the neighbour has the rest. Null if nothing is left. */
function cut([x0, y0], [x1, y1], extent) {
  let from = 0; let to = 1;
  for (const [a, d] of [[x0, x1 - x0], [y0, y1 - y0]]) {
    if (d === 0) { if (a < 0 || a >= extent) return null; continue; }
    const [near, far] = d > 0 ? [-a / d, (extent - a) / d] : [(extent - a) / d, -a / d];
    from = Math.max(from, near); to = Math.min(to, far);
  }
  if (from >= to) return null;
  const wall = [from, to].flatMap((t) => [Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t)]);
  return wall[0] !== wall[2] || wall[1] !== wall[3] ? wall : null;
}
