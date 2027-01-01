// Reads the streets, walls and water of a map tile away from the page, so that the driven bus keeps moving.
import { streetsOf } from '../core/streets.js';

self.onmessage = async ({ data: { id, url, x, y } }) => {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const found = streetsOf(new Uint8Array(await res.arrayBuffer()), { x, y });
    self.postMessage({ id, found }, [found.streets.buffer, found.walls.buffer, ...found.water.map((ring) => ring.buffer)]);
  } catch (e) { self.postMessage({ id, error: e.message }); }
};
