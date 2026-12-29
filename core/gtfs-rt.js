// Minimal GTFS-Realtime decoder for VehiclePosition feeds.
//
// Why not a generated library: this runs unchanged in Node, Workers and
// browsers, and it reports every field it did not recognise, so we can see
// exactly what Carris sends instead of assuming. A field that is absent from
// the wire is absent from the result. Nothing is defaulted.
//
// Field numbers: https://gtfs.org/documentation/realtime/proto/

const text = new TextDecoder();

class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.p = 0;
  }
  varint() {
    let result = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (this.p >= this.b.length) throw new Error('Truncated protobuf: varint');
      const byte = this.b[this.p++];
      result |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return BigInt.asUintN(64, result);
    }
    throw new Error('Malformed protobuf: varint too long');
  }
  take(n) {
    if (this.p + n > this.b.length) throw new Error('Truncated protobuf: field');
    const start = this.p;
    this.p += n;
    return start;
  }
  value(wire) {
    switch (wire) {
      case 0: return this.varint();
      case 1: return this.v.getFloat64(this.take(8), true);
      case 2: {
        const n = Number(this.varint());
        const start = this.take(n);
        return this.b.subarray(start, start + n);
      }
      case 5: return this.v.getFloat32(this.take(4), true);
      default: throw new Error(`Malformed protobuf: wire type ${wire}`);
    }
  }
}

const WIRE = { string: 2, message: 2, float: 5, double: 1, uint: 0, enum: 0 };

const TRIP = {
  1: ['tripId', 'string'], 2: ['startTime', 'string'], 3: ['startDate', 'string'],
  4: ['scheduleRelationship', 'enum'], 5: ['routeId', 'string'], 6: ['directionId', 'uint'],
};
const DESCRIPTOR = {
  1: ['id', 'string'], 2: ['label', 'string'], 3: ['licensePlate', 'string'],
  4: ['wheelchairAccessible', 'enum'],
};
const POSITION = {
  1: ['latitude', 'float'], 2: ['longitude', 'float'], 3: ['bearing', 'float'],
  4: ['odometer', 'double'], 5: ['speed', 'float'],
};
const VEHICLE = {
  1: ['trip', 'message', TRIP], 2: ['position', 'message', POSITION],
  3: ['currentStopSequence', 'uint'], 4: ['currentStatus', 'enum'],
  5: ['timestamp', 'uint'], 6: ['congestionLevel', 'enum'], 7: ['stopId', 'string'],
  8: ['vehicle', 'message', DESCRIPTOR], 9: ['occupancyStatus', 'enum'],
  10: ['occupancyPercentage', 'uint'],
};
const HEADER = {
  1: ['version', 'string'], 2: ['incrementality', 'enum'], 3: ['timestamp', 'uint'],
  4: ['feedVersion', 'string'],
};
const ENTITY = {
  1: ['id', 'string'], 2: ['isDeleted', 'uint'], 4: ['vehicle', 'message', VEHICLE],
};

function message(bytes, schema, path, unknown) {
  const r = new Reader(bytes);
  const out = {};
  while (r.p < bytes.length) {
    const tag = Number(r.varint());
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    const raw = r.value(wire);
    const spec = schema[field];
    if (!spec || WIRE[spec[1]] !== wire) {
      const key = `${path}.${field}:wire${wire}`;
      unknown[key] = (unknown[key] || 0) + 1;
      continue;
    }
    const [name, type, child] = spec;
    if (type === 'string') out[name] = text.decode(raw);
    else if (type === 'message') out[name] = message(raw, child, `${path}.${name}`, unknown);
    else out[name] = Number(raw);
  }
  return out;
}

/**
 * @param {Uint8Array} bytes
 * @returns {{header: object, vehicles: object[], unknownFields: Record<string, number>}}
 */
export function decodeVehiclePositions(bytes) {
  const r = new Reader(bytes);
  const unknownFields = {};
  const vehicles = [];
  let header = null;
  while (r.p < bytes.length) {
    const tag = Number(r.varint());
    const raw = r.value(tag % 8);
    if (tag === 0x0a) header = message(raw, HEADER, 'header', unknownFields);
    else if (tag === 0x12) {
      const e = message(raw, ENTITY, 'entity', unknownFields);
      if (e.vehicle && !e.isDeleted) vehicles.push({ entityId: e.id, ...e.vehicle });
    } else {
      const key = `feed.${Math.floor(tag / 8)}:wire${tag % 8}`;
      unknownFields[key] = (unknownFields[key] || 0) + 1;
    }
  }
  // An HTML error page or an empty body must not look like "no vehicles".
  if (!header) throw new Error('Not a GTFS-Realtime feed: no header');
  return { header, vehicles, unknownFields };
}
