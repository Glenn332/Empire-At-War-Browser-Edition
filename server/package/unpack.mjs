// Reads the zip the server comes in (public/js/zipwriter.js makes it): [name, data] of each file.
import { inflateRawSync } from 'node:zlib';

const END = 0x06054b50,
  ENTRY = 0x02014b50,
  END_SIZE = 22,
  DEFLATED = 8;

export function* unpack(zip) {
  const end = zip.length - END_SIZE;
  if (end < 0 || zip.readUInt32LE(end) !== END) throw new Error('this is not a zip of the server');
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left; left--) {
    if (zip.readUInt32LE(at) !== ENTRY) throw new Error('the zip is damaged');
    const size = zip.readUInt32LE(at + 20),
      nameLength = zip.readUInt16LE(at + 28),
      local = zip.readUInt32LE(at + 42),
      name = zip.toString('utf8', at + 46, at + 46 + nameLength),
      start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28),
      body = zip.subarray(start, start + size);
    if (name.split('/').some(part => part === '..' || part === '' || /[\\:]/.test(part))) throw new Error(`the zip has a file at ${name}`);
    yield [name, zip.readUInt16LE(at + 10) === DEFLATED ? inflateRawSync(body) : body];
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
}
