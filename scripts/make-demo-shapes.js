// Rebuilds demo/shapes.json (the paths used by demo mode) from a Carris timetable.
// Usage: node scripts/make-demo-shapes.js data/gtfs.zip
import { writeFile } from 'node:fs/promises';
import { readTimetable } from '../server/timetable.js';

const tt = await readTimetable(process.argv[2] ?? 'data/gtfs.zip');
const shapes = [];
for (const line of ['28E', '15E', '736']) {
  const route = [...tt.lines].filter(([, n]) => n === line).map(([id]) => id).sort()[0];
  for (const dir of ['0', '1']) {
    const { shape, headsign } = tt.byDirection.get(`${route}|${dir}`);
    shapes.push({ id: shape, line, headsign, points: tt.shapes.get(shape).points });
  }
}
await writeFile('demo/shapes.json', JSON.stringify({ source: `Carris GTFS, version ${tt.version}`, shapes }));
console.log(shapes.map((s) => `${s.line} ${s.id} to ${s.headsign}: ${s.points.length} points`).join('\n'));
