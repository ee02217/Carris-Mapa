// Reads the live STCP positions that the city of Porto publishes: a JSON list of
// "Vehicle" entities (FIWARE NGSI v2). Gives the same objects as gtfs-rt.js, with
// only what was really sent. There is no stop, no start time and no licence plate.

/** The "stcp:name:value" notes that carry the line, direction and trip. */
function notes(entity) {
  const out = {};
  for (const note of entity.annotations?.value ?? []) {
    const m = /^stcp:([a-z_]+):(.*)$/s.exec(note);
    if (m && m[2] !== 'na') out[m[1]] = m[2];
  }
  return out;
}
const number = (field) => (typeof field?.value === 'number' && Number.isFinite(field.value) ? field.value : undefined);

/** @param {object[]} entities the parsed answer */
export function decodeEntities(entities) {
  // An error arrives as an object. It must not look like "no vehicles".
  if (!Array.isArray(entities)) throw new Error(`Not a list of vehicles: ${entities?.description ?? entities?.error ?? typeof entities}`);
  const vehicles = [];
  for (const e of entities) {
    const { route, sentido, nr_viagem: tripId } = notes(e);
    const [longitude, latitude] = e.location?.value?.coordinates ?? [];
    const time = Date.parse(e.observationDateTime?.value) / 1000;
    vehicles.push({
      entityId: e.id,
      trip: { tripId, routeId: route, directionId: sentido === undefined ? undefined : Number(sentido) },
      position: { latitude, longitude, bearing: number(e.bearing), speed: number(e.speed) },
      timestamp: Number.isFinite(time) ? time : undefined,
      vehicle: { id: e.fleetVehicleId?.value ?? e.id },
    });
  }
  return { vehicles };
}
