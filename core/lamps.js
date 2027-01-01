// The places of street lamps, packed small: two bytes each. They are kept by map tile of zoom 18
// (about 120 m here), as steps of 1/256 of it, about half a metre.
// Format: first tile x and y (two 32-bit numbers), then for each tile its x and y from there and how many lamps
// it has (three 16-bit numbers), then x and y of each lamp (two bytes).
export const LAMP_ZOOM = 18;
const PART = 256;

/** @param places [x, y] in tiles of LAMP_ZOOM, with decimals. Lamps in the same spot, or next to it, become one. */
export function packLamps(places) {
  const tiles = new Map();
  for (const [x, y] of places) {
    const key = `${Math.floor(x)}/${Math.floor(y)}`;
    if (!tiles.has(key)) tiles.set(key, []);
    const at = [x, y].map((v) => Math.floor((v - Math.floor(v)) * PART));
    const own = tiles.get(key);
    if (!own.some(([a, b]) => Math.hypot(a - at[0], b - at[1]) < 4)) own.push(at);
  }
  const all = [...tiles].map(([key, lamps]) => ({ at: key.split('/').map(Number), lamps }));
  const first = [0, 1].map((k) => all.reduce((m, t) => Math.min(m, t.at[k]), Infinity));
  // Neighbours follow each other, in squares of four by four.
  const rank = ({ at: [x, y] }) => [Math.floor((y - first[1]) / 4), Math.floor((x - first[0]) / 4), y, x];
  all.sort((a, b) => { const [p, q] = [rank(a), rank(b)]; const i = p.findIndex((v, k) => v !== q[k]); return i < 0 ? 0 : p[i] - q[i]; });
  const out = new Uint8Array(8 + all.reduce((n, t) => n + 6 + t.lamps.length * 2, 0));
  const view = new DataView(out.buffer);
  view.setUint32(0, first[0], true); view.setUint32(4, first[1], true);
  let p = 8;
  for (const { at, lamps } of all) {
    view.setUint16(p, at[0] - first[0], true); view.setUint16(p + 2, at[1] - first[1], true); view.setUint16(p + 4, lamps.length, true);
    p += 6;
    for (const lamp of lamps) { out.set(lamp, p); p += 2; }
  }
  return out;
}

/** @returns {{ first: number[], at: Float32Array, blocks: { from: number, count: number, box: number[] }[] }} x and y of each lamp in tiles from `first` */
export function unpackLamps(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const first = [view.getUint32(0, true), view.getUint32(4, true)];
  const at = []; const blocks = []; let last = '';
  for (let p = 8; p < bytes.length;) {
    const [x, y, count] = [0, 2, 4].map((k) => view.getUint16(p + k, true));
    p += 6;
    if (p + count * 2 > bytes.length) throw new Error('Damaged lamps');
    const key = `${x >> 2}/${y >> 2}`;
    if (key !== last) { blocks.push({ from: at.length / 2, count: 0, box: [(x >> 2) * 4, (y >> 2) * 4, (x >> 2) * 4 + 4, (y >> 2) * 4 + 4] }); last = key; }
    blocks.at(-1).count += count;
    for (let i = 0; i < count; i++, p += 2) at.push(x + (bytes[p] + 0.5) / PART, y + (bytes[p + 1] + 0.5) / PART);
  }
  return { first, at: Float32Array.from(at), blocks };
}
