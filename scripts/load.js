// Simulates many open pages against a running server and reports what it costs.
//   node scripts/load.js [pages=300] [seconds=40] [address=http://localhost:8080] [api=/api]
// Each page asks for live data exactly as web/sources.js does. One in ten has a stop open.
// Run it only against your own server, on the same computer, never against Carris or STCP.
import { Agent, request } from 'node:http';
import { gunzipSync } from 'node:zlib';

const [pages = 300, seconds = 40, base = 'http://localhost:8080', api = '/api'] = process.argv.slice(2);
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw new Error('Only a server on this computer');
const agent = new Agent({ keepAlive: true, maxSockets: 256 }); // about what a tunnel keeps open
const took = { live: [], stop: [] };
let bytes = 0;
let errors = 0;

function get(path, kind) {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    request(base + path, { agent, headers: { 'accept-encoding': 'gzip' } }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d)).on('error', reject).on('end', () => {
        const body = Buffer.concat(parts);
        if (kind) { took[kind].push(performance.now() - start); bytes += body.length; }
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        resolve(JSON.parse(res.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body));
      });
    }).on('error', reject).end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const first = await get(`${api}/live?after=`);
if (!first.version) throw new Error('The server has no timetable yet: try again in a minute');
const { stops } = await get(`${api}/network/${encodeURIComponent(first.version)}`);
const busy = stops.sort((a, b) => b[4].length - a[4].length).slice(0, 50).map((s) => s[0]);
const end = performance.now() + seconds * 1000;

async function repeat(every, action) {
  await sleep(Math.random() * every);
  while (performance.now() < end) {
    await action().catch(() => { errors++; });
    await sleep(every);
  }
}
const health = async () => (await get(`${api}/health`)).process;
const before = await health();
const started = performance.now();
await Promise.all(Array.from({ length: Number(pages) }, (_, i) => {
  let cursor = '';
  const work = [repeat(5000, async () => { ({ cursor } = await get(`${api}/live?after=${cursor}`, 'live')); })];
  const stop = `${api}/stop/${encodeURIComponent(first.version)}/${encodeURIComponent(busy[i % busy.length])}`;
  if (i % 10 === 0) work.push(repeat(7000, () => get(stop, 'stop')));
  return Promise.all(work);
}));
const wall = (performance.now() - started) / 1000;
const after = await health();

console.info(`${pages} pages, ${wall.toFixed(0)} s, ${first.vehicles.length} vehicles, ${errors} errors`);
for (const [kind, list] of Object.entries(took)) {
  if (!list.length) continue;
  list.sort((a, b) => a - b);
  const at = (q) => list[Math.floor((list.length - 1) * q)].toFixed(1);
  console.info(`${kind}: ${(list.length / wall).toFixed(0)} a second, middle ${at(0.5)} ms, 99% ${at(0.99)} ms, slowest ${at(1)} ms`);
}
console.info(`sent: ${((bytes * 8) / wall / 1e6).toFixed(2)} Mbit/s, ${((bytes / wall / pages) * 60 / 1024).toFixed(0)} KB a minute per page`);
if (before && after) console.info(`server: ${(((after.cpu - before.cpu) / wall) * 100).toFixed(1)}% of one core, ${after.memory} MB`);
