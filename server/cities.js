// What differs between the cities: where the data comes from. All the rest is shared.
import { decodeEntities } from '../core/fiware.js';
import { decodeVehiclePositions } from '../core/gtfs-rt.js';
import { readableName } from '../core/names.js';

const CARRIS = 'https://gateway.carris.pt/gateway/gtfs/api/v2.11/GTFS';
const PORTO_DATA = 'https://dadosabertos.cm-porto.pt/api/3/action/package_show?id=horarios-paragens-e-rotas-stcp';
const PORTO_LIVE = 'https://broker.fiware.urbanplatform.portodigital.pt/v2/entities?q=vehicleType==bus&limit=1000';

async function get(url, timeout = 10_000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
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
  const zips = (result?.resources ?? []).filter((r) => /zip|gtfs/i.test(r.format) && r.url);
  if (!zips.length) throw new Error('No timetable listed');
  return zips.reduce((a, b) => (when(b) > when(a) ? b : a)).url;
}

export const CITIES = {
  lisboa: {
    prefix: '', // of its addresses
    demo: 'demo/timetable.json',
    every: 5000,
    ahead: 1, // stops a vehicle may be estimated past its last position
    timetable: (timeout) => get(CARRIS, timeout),
    live: async () => decodeVehiclePositions(new Uint8Array(await (await get(`${CARRIS}/realtime/vehiclepositions`)).arrayBuffer())),
  },
  porto: {
    prefix: 'porto/',
    demo: 'demo/porto.json',
    every: 10_000, // new positions come once a minute
    ahead: 2, // so one stop is too few: buses would stand still half the time
    name: readableName,
    timetable: async (timeout) => {
      const url = newestTimetable(await patiently(async () => (await get(PORTO_DATA, 20_000)).json()));
      return patiently(() => get(url, timeout));
    },
    raw: () => patiently(async () => (await get(PORTO_LIVE)).text()),
    live: async () => decodeEntities(JSON.parse(await CITIES.porto.raw())),
  },
};
