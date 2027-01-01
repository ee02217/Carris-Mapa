// What differs between the cities: where the data comes from. All the rest is shared.
import { readFileSync } from 'node:fs';
import { decodeEntities } from '../core/fiware.js';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { readableName } from '../core/names.js';
import { atMost } from './protect.js';
import { lineOf, stationName } from './trains.js';

const CARRIS = 'https://gateway.carris.pt/gateway/gtfs/api/v2.11/GTFS';
const PORTO_DATA = 'https://dadosabertos.cm-porto.pt/api/3/action/package_show?id=horarios-paragens-e-rotas-stcp';
const PORTO_LIVE = 'https://broker.fiware.urbanplatform.portodigital.pt/v2/entities?q=vehicleType==bus&limit=1000';

// The buses of the municipalities around Lisbon. See docs/metropolitana-findings.md.
const METROPOLITANA = 'https://api.carrismetropolitana.pt';
export const METROPOLITANA_LIVE = `${METROPOLITANA}/v2/vehicles.pb`;
const METROPOLITANA_COPY = 'https://files.mobilitydatabase.org/mdb-2027/latest.zip'; // the same timetable, up to a day older

// The two metros publish a timetable, but no positions of trains. See docs/metro-findings.md.
const METRO_LISBOA = 'https://www.metrolisboa.pt/google_transit/googleTransit.zip';
const METRO_LISBOA_COPY = 'https://files.mobilitydatabase.org/tld-716/latest.zip'; // the same file, kept by the Mobility Database
const METRO_PORTO = 'https://www.metrodoporto.pt/metrodoporto/uploads/document/file/794/google_transit.zip';
// The ferries of Transtejo Soflusa are the same case: a timetable, no positions. See docs/ferry-findings.md.
const FERRY = 'https://api.ttsl.pt/files/GTFS.zip'; // api.transtejo.pt, still listed elsewhere, has no valid certificate any more
const FERRY_COPY = 'https://files.mobilitydatabase.org/mdb-2921/latest.zip'; // of August 2026: older, but better than no boats
// The timetable ends each crossing at the terminal building. These are places on the water in front
// of it, measured on the water and piers of the base map, so boats do not lie on the roof.
const BERTHS = {
  2: [38.6998, -9.0067], 3: [38.64801, -9.09604], 5: [38.70429, -9.14501], 6: [38.68839, -9.14787], 8: [38.69423, -9.19862],
  9: [38.67476, -9.23063], 10: [38.67814, -9.20757], 11: [38.694, -9.2264], 15: [38.7061, -9.13322], 16: [38.65143, -9.07945],
};
// CP's trains: one file for the whole country, a timetable without positions. See docs/cp-findings.md.
const CP = 'https://publico.cp.pt/gtfs/gtfs.zip';
const CP_COPY = 'https://files.mobilitydatabase.org/mdb-2057/latest.zip'; // the same timetable, up to a day older
// Fertagus's trains over the bridge: a timetable with good paths of its own, so no tracks. See docs/fertagus-findings.md.
const FERTAGUS = 'https://www.fertagus.pt/GTFSTMLzip/Fertagus_GTFS.zip';
const FERTAGUS_COPY = 'https://files.mobilitydatabase.org/tld-715/latest.zip'; // the same timetable, up to a day older
// The weather, from the Portuguese weather institute. Its hourly forecast is the one its own website uses. See docs/weather.md.
const IPMA = 'https://api.ipma.pt';
const weather = (place, stations, area) => ({
  place: { stations, area },
  measured: async () => (await get(`${IPMA}/open-data/observation/meteorology/stations/observations.json`, 20_000, 10e6)).json(), // 1 MB: every station, 24 hours
  forecast: async () => (await get(`${IPMA}/public-data/forecast/aggregate/${place}.json`, 20_000, 2e6)).json(),
  warnings: async () => (await get(`${IPMA}/open-data/forecast/warnings/warnings_www.json`, 20_000, 5e6)).json(),
});
const kept = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const tracks = (city) => kept(`./tracks/${city}.json`);

const trains = (city) => ({
  tracks: tracks(`cp-${city}`), lineOf: (...route) => lineOf(city, ...route), name: stationName,
  timetable: (timeout) => get(CP, 20_000).catch(() => get(CP_COPY, timeout)),
});

const LARGEST = 250e6; // bytes; the largest today is the Carris Metropolitana timetable, 150 MB
const LARGEST_LIVE = 20e6;
async function get(url, timeout = 10_000, largest = LARGEST) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return atMost(res, largest);
}
/** The Porto servers now and then drop a connection, and answer the next one. */
async function patiently(action, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await action(); } catch (e) {
      if (i === tries) throw e;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
}

/** Porto publishes every timetable at a new address, next to all the old ones. */
export function newestTimetable({ result }) {
  const when = (r) => Date.parse(r.last_modified ?? r.created) || 0;
  const zips = (result?.resources ?? []).filter((r) => /zip|gtfs/i.test(r.format) && /^https:/.test(r.url));
  if (!zips.length) throw new Error('No timetable listed');
  return zips.reduce((a, b) => (when(b) > when(a) ? b : a)).url;
}

/**
 * Carris Metropolitana names the stop a vehicle is going to, not the one it passed, and half the time by a number
 * that its own timetable does not have. So leave it out: the last stop follows from the place on the route.
 */
export function metropolitana(bytes) {
  const feed = decodeVehiclePositions(bytes);
  for (const v of feed.vehicles) delete v.stopId;
  return feed;
}

export const CITIES = {
  lisboa: {
    prefix: '', // of its addresses
    demo: 'demo/timetable.json',
    weather: weather(1110600, ['1210580', '1200535', '7240919', '1210762', '6215302'], 'LSB'), // Relógio, Geofísico, Amoreiras, Ajuda, Carnide
    every: 5000,
    always: 20_000, // to save travel times while nobody watches: every vehicle sends a position about every 40 s
    ahead: 1, // stops a vehicle may be estimated past its last position
    timetable: (timeout) => get(CARRIS, timeout),
    live: async () => decodeVehiclePositions(new Uint8Array(await (await get(`${CARRIS}/realtime/vehiclepositions`, 10_000, LARGEST_LIVE)).arrayBuffer())),
    cm: {
      every: 15_000,
      always: 30_000,
      ahead: 1,
      spacing: 25, // it sends one every 19 seconds or so, about double what the map needs
      tolerance: 3, // metres its paths may differ, so that several hundred of them load quickly
      name: readableName,
      days: 4, // of its timetable, which covers a year: from yesterday to the day after tomorrow
      timetable: (timeout) => get(`${METROPOLITANA}/v2/gtfs`, timeout).catch(() => get(METROPOLITANA_COPY, timeout)),
      live: async () => metropolitana(new Uint8Array(await (await get(METROPOLITANA_LIVE, 10_000, LARGEST_LIVE)).arrayBuffer())),
      alerts: async () => (await get(`${METROPOLITANA}/v2/alerts`, 10_000, 5e6)).json(), // about 75 KB
    },
    metro: { tracks: tracks('lisboa'), timetable: (timeout) => get(METRO_LISBOA, 20_000).catch(() => get(METRO_LISBOA_COPY, timeout)) },
    ferry: { berths: BERTHS, timetable: (timeout) => get(FERRY, 20_000).catch(() => get(FERRY_COPY, timeout)) },
    train: trains('lisboa'),
    fertagus: { tracks: {}, name: (n) => n.replace('Sete-Rios', 'Sete Rios'), timetable: (timeout) => get(FERTAGUS, 20_000).catch(() => get(FERTAGUS_COPY, timeout)) },
  },
  porto: {
    prefix: 'porto/',
    demo: 'demo/porto.json',
    weather: weather(1131200, ['1240903', '1240546', '1210649'], 'PTO'), // Massarelos, Serra do Pilar, S. Gens
    every: 10_000, // new positions come once a minute
    always: 45_000, // any less often would miss some
    ahead: 2, // so one stop is too few: buses would stand still half the time
    name: readableName,
    keepAfterEnd: true, // STCP was late with its timetable for 2027. What is shown of the old one says so
    timetable: async (timeout) => {
      const url = newestTimetable(await patiently(async () => (await get(PORTO_DATA, 20_000)).json()));
      return patiently(() => get(url, timeout));
    },
    raw: () => patiently(async () => (await get(PORTO_LIVE, 10_000, LARGEST_LIVE)).text()),
    live: async () => decodeEntities(JSON.parse(await CITIES.porto.raw())),
    metro: { tracks: tracks('porto'), timetable: (timeout) => patiently(() => get(METRO_PORTO, timeout)) },
    tram: { data: kept('./trams/porto.json'), tracks: tracks('porto-trams') }, // copied by hand, see server/trams.js
    train: trains('porto'),
  },
};
