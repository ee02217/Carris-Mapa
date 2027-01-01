// Reads the streets, walls and water of a map tile away from the page, so that the driven bus keeps moving.
import { streetsOf } from '../core/streets.js';

self.onmessage = ({ origin, data: { id, bytes, x, y } }) => {
  if (origin && origin !== self.location.origin) return; // only our own page can reach this worker, which then has no origin
  try {
    const found = streetsOf(new Uint8Array(bytes), { x, y });
    self.postMessage({ id, found }, [found.streets.buffer, found.walls.buffer, ...found.water.map((ring) => ring.buffer)]);
  } catch (e) { self.postMessage({ id, error: e.message }); }
};
