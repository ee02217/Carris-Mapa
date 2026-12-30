// Simulates many open pages against a running server and reports what it costs.
//   node scripts/load.js [pages=300] [seconds=40] [address=http://localhost:8080] [api=/api]
// Each page asks for live data exactly as web/sources.js does, and for the metro, ferries and
// trams as web/metro.js does, and says once a minute that it is open, as web/visits.js does. One in ten has a stop open, and one in ten plans a trip.
// Run it only against your own server, on the same computer, never against Carris or STCP.
import { Agent, request } from 'node:http';
import { gunzipSync } from 'node:zlib';

const [pages = 300, seconds = 40, base = 'http://localhost:8080', api = '/api'] = process.argv.slice(2);
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw new Error('Only a server on this computer');
const agent = new Agent({ keepAlive: true, maxSockets: 256 }); // about what a tunnel keeps open
const took = { first: [], live: [], stop: [], trains: [], plan: [], here: [] }; // first: all vehicles, when a page opens
const sent = { first: 0, live: 0, stop: 0, trains: 0, plan: 0, here: 0 };
let errors = 0;

// Most answers are the same for many pages. Unpacking each only once keeps this script from
// being the slow part, which would make the server look slow. A gzip answer ends in its checksum.
const seen = new Map();
function read(body, zipped) {
  if (!zipped) return JSON.parse(body);
  const key = body.subarray(-8).toString('hex');
  if (!seen.has(key)) {
    if (seen.size >= 200) seen.clear();
    seen.set(key, JSON.parse(gunzipSync(body)));
  }
  return seen.get(key);
}

function get(path, kind) {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    request(base + path, { agent, headers: { 'accept-encoding': 'gzip' } }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d)).on('error', reject).on('end', () => {
        const body = Buffer.concat(parts);
        if (kind) { took[kind].push(performance.now() - start); sent[kind] += body.length; }
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        resolve(read(body, res.headers['content-encoding'] === 'gzip'));
      });
    }).on('error', reject).end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const first = await get(`${api}/live?after=`);
if (!first.version) throw new Error('The server has no timetable yet: try again in a minute');
const { stops } = await get(`${api}/network/${encodeURIComponent(first.version)}`);
const busy = stops.sort((a, b) => b[4].length - a[4].length).slice(0, 50).map((s) => s[0]);
const hour = Math.floor(Date.now() / 3.6e6);
const slot = () => Math.floor(Date.now() / 900_000);
const extra = []; // what this city and this version of the server have
for (const kind of ['metro', 'ferry', 'tram']) await get(`${api}/${kind}/trains/${slot()}`).then(() => extra.push(kind), () => {});
const plans = await get(`${api}/plan/${hour}`).then(() => true, () => false);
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
  const work = [repeat(first.every ?? 5000, async () => { ({ cursor } = await get(`${api}/live?after=${cursor}`, cursor ? 'live' : 'first')); })];
  work.push(repeat(60_000, () => get(`/api/here?page=loadtest${i}`, 'here'))); // without first=1, so the total stays true
  const stop = `${api}/stop/${encodeURIComponent(first.version)}/${encodeURIComponent(busy[i % busy.length])}`;
  if (i % 10 === 0) work.push(repeat(7000, () => get(stop, 'stop')));
  let known;
  if (extra.length) {
    work.push(repeat(15_000, async () => {
      if (known === slot()) return;
      known = slot();
      await Promise.all(extra.map((kind) => get(`${api}/${kind}/trains/${known}`, 'trains')));
    }));
  }
  if (plans && i % 10 === 5) {
    work.push(sleep(Math.random() * seconds * 1000)
      .then(() => Promise.all(['', ...extra.map((kind) => `/${kind}`)].map((kind) => get(`${api}${kind}/plan/${hour}`, 'plan'))))
      .catch(() => { errors++; }));
  }
  return Promise.all(work);
}));
const wall = (performance.now() - started) / 1000;
const after = await health();

console.info(`${pages} pages, ${wall.toFixed(0)} s, ${first.vehicles.length} vehicles, ${errors} errors`);
for (const [kind, list] of Object.entries(took)) {
  if (!list.length) continue;
  list.sort((a, b) => a - b);
  const at = (q) => list[Math.floor((list.length - 1) * q)].toFixed(1);
  console.info(`${kind}: ${(list.length / wall).toFixed(0)} a second, middle ${at(0.5)} ms, 99% ${at(0.99)} ms, slowest ${at(1)} ms, ${(sent[kind] / list.length / 1024).toFixed(1)} KB each`);
}
const all = Object.values(sent).reduce((a, b) => a + b);
console.info(`sent: ${((all * 8) / wall / 1e6).toFixed(2)} Mbit/s, ${((all / wall / pages) * 60 / 1024).toFixed(0)} KB a minute per page, opening included`);
// A page that stays open asks for live data only, and for the other vehicles every quarter of an hour.
const perAnswer = (kind) => (took[kind].length ? sent[kind] / took[kind].length / 1024 : 0);
console.info(`a page left open: ${(perAnswer('live') * 60_000 / Math.max(5000, first.every ?? 5000) + perAnswer('trains') * extra.length / 15).toFixed(1)} KB a minute`);
if (before && after) console.info(`server: ${(((after.cpu - before.cpu) / wall) * 100).toFixed(1)}% of one core, ${after.memory} MB`);
