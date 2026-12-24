// Turns a mod's .zip into the .tar stream the mod storage keeps (pack.js), so a downloaded mod can be added as it is.
// Only the list of files is read up front; each file is unpacked as the stream reaches it.
const decoder = new TextDecoder(),
  encoder = new TextEncoder();
const BLOCK = 512,
  END_LENGTH = 22,
  LONGEST_COMMENT = 65535;

export async function isZip(file) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 80 && head[1] === 75;
}

async function directoryOf(file) {
  const from = Math.max(0, file.size - END_LENGTH - LONGEST_COMMENT),
    tail = new DataView(await file.slice(from).arrayBuffer());
  let end = tail.byteLength - END_LENGTH;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This .zip file is damaged or incomplete.');
  const count = tail.getUint16(end + 10, true),
    size = tail.getUint32(end + 12, true),
    offset = tail.getUint32(end + 16, true);
  if (count === 0xffff || offset === 0xffffffff) throw new Error('This .zip file is too large. Make a .tar of the mod folder instead.');
  const view = new DataView(await file.slice(offset, offset + size).arrayBuffer()),
    entries = [];
  for (let at = 0, n = 0; n < count; n++) {
    if (at + 46 > view.byteLength || view.getUint32(at, true) !== 0x02014b50) throw new Error('This .zip file is damaged or incomplete.');
    const nameLength = view.getUint16(at + 28, true);
    const entry = {
      encrypted: !!(view.getUint16(at + 8, true) & 1),
      method: view.getUint16(at + 10, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
      name: decoder.decode(new Uint8Array(view.buffer, at + 46, nameLength)).replace(/\\/g, '/')
    };
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (entry.name.endsWith('/')) continue;
    if (entry.encrypted) throw new Error('This .zip file has a password.');
    if (entry.method !== 0 && entry.method !== 8) throw new Error(`${entry.name} is packed in a way this page cannot read.`);
    entries.push(entry);
  }
  return entries;
}

function tarHeader(name, size, type) {
  const header = new Uint8Array(BLOCK),
    put = (text, at) => header.set(encoder.encode(text), at);
  put(name, 0);
  put('0000644\0', 100);
  put(size.toString(8).padStart(11, '0') + '\0', 124);
  put('00000000000\0', 136);
  put('        ', 148);
  put(type + 'ustar\u000000', 156);
  put(
    header
      .reduce((sum, byte) => sum + byte, 0)
      .toString(8)
      .padStart(6, '0') + '\0 ',
    148
  );
  return header;
}

const padding = size => new Uint8Array((BLOCK - (size % BLOCK)) % BLOCK);

// Every name goes in an extended header, which holds any length and any letters.
function pathRecord(name) {
  const body = ` path=${name}\n`,
    length = encoder.encode(body).length;
  let total = length + 1;
  while (String(total).length + length !== total) total = String(total).length + length;
  return encoder.encode(total + body);
}

async function* contents(file, entry) {
  const local = new DataView(await file.slice(entry.offset, entry.offset + 30).arrayBuffer());
  if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw new Error('This .zip file is damaged or incomplete.');
  const from = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true),
    packed = file.slice(from, from + entry.packed).stream(),
    reader = (entry.method === 8 ? packed.pipeThrough(new DecompressionStream('deflate-raw')) : packed).getReader();
  let read = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.length;
      if (read > entry.size) break;
      yield value;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  if (read !== entry.size) throw new Error(`${entry.name} in this .zip file is damaged.`);
}

async function* tarParts(file, entries) {
  for (const entry of entries) {
    const path = pathRecord(entry.name);
    yield tarHeader('path', path.length, 'x');
    yield path;
    yield padding(path.length);
    yield tarHeader('file', entry.size, '0');
    yield* contents(file, entry);
    yield padding(entry.size);
  }
  yield new Uint8Array(BLOCK * 2);
}

export async function zipAsTar(file) {
  const entries = await directoryOf(file);
  if (!entries.length) throw new Error('This .zip file is empty.');
  const padded = size => size + padding(size).length;
  const total = entries.reduce((sum, entry) => sum + BLOCK * 2 + padded(pathRecord(entry.name).length) + padded(entry.size), BLOCK * 2);
  const parts = tarParts(file, entries);
  const stream = new ReadableStream({
    async pull(controller) {
      for (;;) {
        const { done, value } = await parts.next();
        if (done) return controller.close();
        if (value.length) return controller.enqueue(value);
      }
    },
    cancel: () => parts.return()
  });
  return { stream, total };
}
