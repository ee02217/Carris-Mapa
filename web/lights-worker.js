// Prepares map tiles away from the page, so that the map keeps moving: the buildings with their real
// heights, and their walls for the lit windows.
import { Heights, withHeights } from '../core/heights.js';
import { wallsOf } from '../core/walls.js';

let heights = null; // a promise, once the page said where they are
const tiles = new Map(); // url -> promise, so that the buildings and their windows share one download
const get = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};
function buildings({ url, z, x, y }) {
  if (!tiles.has(url)) {
    const made = Promise.all([get(url), heights]).then(([tile, known]) => (known ? withHeights(tile, known, { z, x, y }) : tile));
    tiles.set(url, made);
    made.catch(() => tiles.delete(url)); // so that the next time tries again
    if (tiles.size > 30) tiles.delete(tiles.keys().next().value);
  }
  return tiles.get(url);
}

self.onmessage = async ({ data: { id, want, tile, address } }) => {
  if (want === 'heights') {
    heights = get(address).then((bytes) => new Heights(bytes)).catch((e) => { console.warn(`Heights: ${e.message}`); return null; });
    return;
  }
  try {
    const bytes = await buildings(tile);
    if (want === 'walls') { const answer = wallsOf(bytes); self.postMessage({ id, answer }, [answer.walls.buffer]); } else self.postMessage({ id, answer: bytes.slice().buffer });
  } catch (e) { self.postMessage({ id, error: e.message }); }
};
