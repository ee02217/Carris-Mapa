// Rebuilds the three-line copies used when a feed is unreachable.
// Usage: node scripts/make-demo-timetable.js [data/gtfs.zip]
//        node scripts/make-demo-timetable.js data/porto/gtfs.zip porto
import { writeFile } from 'node:fs/promises';
import { packTimetable } from '../server/demo.js';
import { CITIES } from '../server/cities.js';
import { readTimetable } from '../server/timetable.js';

const porto = process.argv[3] === 'porto';
const packed = packTimetable(await readTimetable(process.argv[2] ?? 'data/gtfs.zip', { name: CITIES[porto ? 'porto' : 'lisboa'].name }), porto ? ['200', '500', '600'] : ['28E', '15E', '736'], porto ? 'STCP' : 'Carris');
await writeFile(porto ? 'demo/porto.json' : 'demo/timetable.json', JSON.stringify(packed));
console.log(`${packed.patterns.length} patterns, ${Object.keys(packed.stops).length} stops`);
