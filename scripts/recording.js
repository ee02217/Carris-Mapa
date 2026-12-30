// Reads a folder of recorded live answers: .pb files from Carris, .json from STCP. With SOURCE=cm
// before the command, the .pb files and the timetable are those of Carris Metropolitana.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeEntities } from '../core/fiware.js';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { CITIES, metropolitana } from '../server/cities.js';

const cm = process.env.SOURCE === 'cm' && CITIES.lisboa.cm;
const decode = cm ? metropolitana : decodeVehiclePositions;
/** For readTimetable and LiveState, the same as in the app. */
export const READING = cm ? { name: cm.name, days: cm.days, tolerance: cm.tolerance } : {};
export const SPACING = cm ? cm.spacing : 0;

/** @returns {Promise<{at: number, feed: object}[]>} in order, with the time each was received */
export async function readRecording(dir) {
  const out = [];
  for (const f of (await readdir(dir)).filter((n) => /^\d+\.(pb|json)$/.test(n)).sort()) {
    const body = await readFile(join(dir, f));
    out.push({ at: parseInt(f, 10) / 1000, feed: f.endsWith('.json') ? decodeEntities(JSON.parse(body)) : decode(new Uint8Array(body)) });
  }
  return out;
}
