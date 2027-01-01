// Asks the worker for map tiles whose buildings have their real heights, and for the walls of those buildings.
import maplibregl from './maplibre.js';

export class Buildings {
  /** @param city the one whose heights to use, or null where there are none */
  constructor(city) {
    this.worker = new Worker(new URL('./lights-worker.js', import.meta.url), { type: 'module' });
    this.waiting = new Map();
    this.last = 0;
    this.worker.onmessage = ({ data: { id, answer, error } }) => {
      const { resolve, reject } = this.waiting.get(id);
      this.waiting.delete(id);
      if (error) reject(new Error(error)); else resolve(answer);
    };
    this.real = Boolean(city);
    if (city) this.worker.postMessage({ want: 'heights', address: new URL(`./heights-${city}.bin`, import.meta.url).href });
    maplibregl.addProtocol('buildings', async ({ url }) => {
      const [z, x, y] = url.split('/').slice(-3).map(Number);
      return { data: await this.ask('tile', { z, x, y }) };
    });
  }

  /** @param address of the map's own tiles, with {z}, {x} and {y} */
  from(address) { this.address = address; }

  ask(want, tile) {
    const [z, x, y] = [tile.z, tile.x, tile.y].map(Number); // as text, x + 0.5 would be another place altogether
    const url = this.address.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    return new Promise((resolve, reject) => {
      const id = ++this.last;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, want, tile: { url, z, x, y } });
    });
  }
}
