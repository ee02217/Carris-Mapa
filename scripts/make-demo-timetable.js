// Rebuilds demo/timetable.json, the three-line copy used when Carris is unreachable.
// Usage: node scripts/make-demo-timetable.js [data/gtfs.zip]
import { writeFile } from 'node:fs/promises';
import { packTimetable } from '../server/demo.js';
import { readTimetable } from '../server/timetable.js';

const packed = packTimetable(await readTimetable(process.argv[2] ?? 'data/gtfs.zip'), ['28E', '15E', '736']);
await writeFile('demo/timetable.json', JSON.stringify(packed));
console.log(`${packed.patterns.length} patterns, ${Object.keys(packed.stops).length} stops`);
