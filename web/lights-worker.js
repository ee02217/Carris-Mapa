// Reads map tiles for the lit windows, away from the page so that the map keeps moving.
import { wallsOf } from '../core/walls.js';

self.onmessage = async ({ data: { key, url } }) => {
  try {
    const res = await fetch(url); // the map has just asked for it too, so it comes from the browser's own store
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { walls, ...rest } = wallsOf(new Uint8Array(await res.arrayBuffer()));
    self.postMessage({ key, walls, ...rest }, [walls.buffer]);
  } catch (e) { self.postMessage({ key, error: e.message }); }
};
