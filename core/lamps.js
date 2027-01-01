// Many places packed small, such as street lamps: two bytes each, or three with a value. They are kept by map tile of zoom 18
// (about 120 m here), as steps of 1/256 of it, about half a metre.
// Format: first tile x and y (two 32-bit numbers), then for each tile its x and y from there and how many lamps
// it has (three 16-bit numbers), then x and y of each lamp (two bytes), and the value (a third) where there is one.
export const LAMP_ZOOM = 18;
const PART = 256;

/**
 * @param places [x, y, value] in tiles of LAMP_ZOOM, with decimals
 * @param size 2, or 3 to keep the value, from 0 to 255
 * @param apart places nearer to each other than this many steps become one
 */
export function packLamps(places, { size = 2, apart = 4 } = {}) {
  const tiles = new Map();
  for (const [x, y, value] of places) {
    const key = `${Math.floor(x)}/${Math.floor(y)}`;
    if (!tiles.has(key)) tiles.set(key, []);
    const at = [x, y].map((v) => Math.floor((v - Math.floor(v)) * PART));
    const own = tiles.get(key);
    if (!own.some(([a, b]) => Math.hypot(a - at[0], b - at[1]) < apart)) own.push(size === 3 ? [...at, value] : at);
  }
  const all = [...tiles].map(([key, lamps]) => ({ at: key.split('/').map(Number), lamps }));
  const first = [0, 1].map((k) => all.reduce((m, t) => Math.min(m, t.at[k]), Infinity));
  // Neighbours follow each other, in squares of four by four.
  const rank = ({ at: [x, y] }) => [Math.floor((y - first[1]) / 4), Math.floor((x - first[0]) / 4), y, x];
  all.sort((a, b) => { const [p, q] = [rank(a), rank(b)]; const i = p.findIndex((v, k) => v !== q[k]); return i < 0 ? 0 : p[i] - q[i]; });
  const out = new Uint8Array(8 + all.reduce((n, t) => n + 6 + t.lamps.length * size, 0));
  const view = new DataView(out.buffer);
  view.setUint32(0, first[0], true); view.setUint32(4, first[1], true);
  let p = 8;
  for (const { at, lamps } of all) {
    view.setUint16(p, at[0] - first[0], true); view.setUint16(p + 2, at[1] - first[1], true); view.setUint16(p + 4, lamps.length, true);
    p += 6;
    for (const lamp of lamps) { out.set(lamp, p); p += size; }
  }
  return out;
}

/** @returns {{ first: number[], at: Float32Array, blocks: { from: number, count: number, box: number[] }[], values: number[] }} x and y of each lamp in tiles from `first` */
export function unpackLamps(bytes, size = 2) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const first = [view.getUint32(0, true), view.getUint32(4, true)];
  const at = []; const values = []; const blocks = []; let last = '';
  for (let p = 8; p < bytes.length;) {
    const [x, y, count] = [0, 2, 4].map((k) => view.getUint16(p + k, true));
    p += 6;
    if (p + count * size > bytes.length) throw new Error('Damaged lamps');
    const key = `${x >> 2}/${y >> 2}`;
    if (key !== last) { blocks.push({ from: at.length / 2, count: 0, box: [(x >> 2) * 4, (y >> 2) * 4, (x >> 2) * 4 + 4, (y >> 2) * 4 + 4] }); last = key; }
    blocks.at(-1).count += count;
    for (let i = 0; i < count; i++, p += size) { at.push(x + (bytes[p] + 0.5) / PART, y + (bytes[p + 1] + 0.5) / PART); if (size === 3) values.push(bytes[p + 2]); }
  }
  return { first, at: Float32Array.from(at), blocks, values };
}
