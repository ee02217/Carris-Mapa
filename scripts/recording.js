// Reads a folder of recorded live answers: .pb files from Carris, .json from STCP.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeEntities } from '../core/fiware.js';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';

/** @returns {Promise<{at: number, feed: object}[]>} in order, with the time each was received */
export async function readRecording(dir) {
  const out = [];
  for (const f of (await readdir(dir)).filter((n) => /^\d+\.(pb|json)$/.test(n)).sort()) {
    const body = await readFile(join(dir, f));
    out.push({ at: parseInt(f, 10) / 1000, feed: f.endsWith('.json') ? decodeEntities(JSON.parse(body)) : decodeVehiclePositions(new Uint8Array(body)) });
  }
  return out;
}
