// Makes a small zip file, for tests that read a timetable.
import { deflateRawSync, crc32 } from 'node:zlib';

/** @param files name -> text */
export function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content);
    const body = deflateRawSync(raw);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(8, 4);
    h.writeUInt32LE(crc32(raw), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(raw.length, 18);
    h.writeUInt16LE(name.length, 22);
    const c = Buffer.alloc(16);
    c.writeUInt32LE(offset, 12);
    const l = Buffer.concat([Buffer.from('PK\x03\x04'), h, Buffer.from(name), body]);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), h, c.subarray(2), Buffer.from(name)]));
    local.push(l);
    offset += l.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(central.length, 4); end.writeUInt16LE(central.length, 6);
  end.writeUInt32LE(dir.length, 8); end.writeUInt32LE(offset, 12);
  return Buffer.concat([...local, dir, Buffer.from('PK\x05\x06'), end]);
}
