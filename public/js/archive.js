// Read only the index. File contents stay in the archive and are opened by offset.
const decoder = new TextDecoder();
const blockSize = 512;

function checkedSize(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid archive size or offset.');
  return value;
}

function readNumber(field) {
  // GNU tar uses base 256 when the size will not fit the octal field.
  if (field[0] === 128) {
    let value = 0;
    for (const byte of field.subarray(1)) value = value * 256 + byte;
    return checkedSize(value);
  }
  const digits = decoder
    .decode(field)
    .replace(/[\0 ]+$/, '')
    .trimStart();
  if (!/^[0-7]+$/.test(digits)) throw new Error('Invalid tar number.');
  return checkedSize(parseInt(digits, 8));
}

function readString(field) {
  const end = field.indexOf(0);
  return decoder.decode(end < 0 ? field : field.subarray(0, end));
}

function checkHeader(header) {
  let unsigned = 0,
    signed = 0;
  for (let i = 0; i < header.length; i++) {
    const byte = i >= 148 && i < 156 ? 32 : header[i];
    unsigned += byte;
    signed += byte > 127 ? byte - 256 : byte;
  }
  const sum = readNumber(header.subarray(148, 156));
  if (sum !== unsigned && sum !== signed) throw new Error('The tar header checksum is incorrect.');
}

export function archivePath(name) {
  const path = name.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  const parts = path.split('/');
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path) || path.includes('\0') || parts.includes('..'))
    throw new Error('The archive contains an invalid file path.');
  const result = parts.filter(part => part && part !== '.').join('/');
  if (!result) throw new Error('Missing archive file name.');
  return result;
}

function readPax(bytes, attributes) {
  for (let offset = 0; offset < bytes.length; ) {
    const space = bytes.indexOf(32, offset);
    if (space < 0) throw new Error('Invalid tar metadata.');
    const length = Number(decoder.decode(bytes.subarray(offset, space)));
    const end = offset + checkedSize(length);
    if (end <= space + 1 || end > bytes.length || bytes[end - 1] !== 10) throw new Error('Incomplete tar metadata.');
    const record = decoder.decode(bytes.subarray(space + 1, end - 1));
    if (record.startsWith('path=')) attributes.path = record.slice(5);
    if (record.startsWith('size=')) {
      if (!/^\d+$/.test(record.slice(5))) throw new Error('Invalid tar file size.');
      attributes.size = checkedSize(Number(record.slice(5)));
    }
    offset = end;
  }
}

export class TarIndex {
  paths = new Map();
  position = 0;
  last = '';
  header = new Uint8Array(blockSize);
  filled = 0;
  skip = 0;
  attributes = {};
  metadata = null;

  readHeader() {
    const header = this.header;
    if (header.every(byte => !byte)) return;
    checkHeader(header);
    const type = header[156];
    const extended = type === 120 || type === 76;
    const size = extended || this.attributes.size === undefined ? readNumber(header.subarray(124, 136)) : this.attributes.size;
    this.skip = checkedSize(Math.ceil(size / blockSize) * blockSize);
    checkedSize(this.position + this.skip);
    if (extended) {
      if (!size) throw new Error('Empty tar metadata.');
      // Do not allocate a buffer based on an unverified length in a header.
      this.metadata = { type, size, remaining: size, chunks: [] };
      return;
    }
    if (type === 103 || type === 75) return;
    if (type === 0 || type === 48 || type === 55) {
      const prefix = readString(header.subarray(257, 263)) === 'ustar' ? readString(header.subarray(345, 500)) : '';
      const name = readString(header.subarray(0, 100));
      const path = archivePath(this.attributes.path ?? (prefix ? prefix + '/' : '') + name);
      this.paths.set(path.toLowerCase(), [this.position, size, path]);
      this.last = path;
    }
    // Links and device records are never followed or materialised.
    this.attributes = {};
  }

  append(bytes) {
    let offset = 0;
    while (offset < bytes.length) {
      if (this.skip) {
        const length = Math.min(this.skip, bytes.length - offset);
        if (this.metadata) {
          const metadata = this.metadata;
          const take = Math.min(length, metadata.remaining);
          metadata.chunks.push(bytes.slice(offset, offset + take));
          metadata.remaining -= take;
          if (!metadata.remaining) {
            const body = new Uint8Array(metadata.size);
            let start = 0;
            for (const chunk of metadata.chunks) {
              body.set(chunk, start);
              start += chunk.length;
            }
            if (metadata.type === 76) this.attributes.path = readString(body);
            else readPax(body, this.attributes);
            this.metadata = null;
          }
        }
        offset += length;
        this.position += length;
        this.skip -= length;
        continue;
      }
      const length = Math.min(blockSize - this.filled, bytes.length - offset);
      this.header.set(bytes.subarray(offset, offset + length), this.filled);
      this.filled += length;
      offset += length;
      this.position += length;
      if (this.filled === blockSize) {
        this.filled = 0;
        this.readHeader();
      }
    }
  }

  finish() {
    if (this.filled || this.skip || Object.keys(this.attributes).length) throw new Error('The tar archive is incomplete.');
    if (!this.paths.size) throw new Error('No files found in the tar archive.');
    return this.paths;
  }
}

// Rebuild an older installation index without reading every file body again.
export async function storedPaths(file) {
  const index = new TarIndex();
  while (index.position < file.size) {
    if (index.skip && !index.metadata) {
      if (index.position + index.skip > file.size) throw new Error('The tar archive is incomplete.');
      index.position += index.skip;
      index.skip = 0;
    } else {
      const length = index.skip ? Math.min(index.skip, 1024 * 1024) : blockSize;
      index.append(new Uint8Array(await file.slice(index.position, index.position + length).arrayBuffer()));
    }
  }
  return index.finish();
}

export function importCheckpoint(signal) {
  let next = performance.now() + 32;
  return () => {
    signal?.throwIfAborted();
    if (performance.now() < next) return;
    next = performance.now() + 32;
    return new Promise(resolve => setTimeout(resolve, 0)).then(() => signal?.throwIfAborted());
  };
}

// Read the variable length name table and the fixed size directory in windows.
// Counts in the header never determine the size of an allocation.
export async function readMeg(file, add, signal) {
  const checkpoint = importCheckpoint(signal);
  const invalid = () => new Error('Invalid MEG directory in ' + (file.name || 'the archive') + '.');
  let position = 0,
    start = 0,
    view;
  async function refill(required) {
    signal?.throwIfAborted();
    if (position + required > file.size) throw invalid();
    start = position;
    view = new DataView(await file.slice(start, start + 1024 * 1024).arrayBuffer());
    if (view.byteLength < required) throw invalid();
  }
  await refill(8);
  const nameCount = view.getUint32(0, true),
    fileCount = view.getUint32(4, true);
  position = 8;
  if (position + nameCount * 2 + fileCount * 20 > file.size) throw invalid();
  const names = [];
  for (let i = 0; i < nameCount; i++) {
    if (position + 2 > start + view.byteLength) await refill(2);
    const length = view.getUint16(position - start, true);
    position += 2;
    if (position + length > start + view.byteLength) await refill(length);
    const bytes = new Uint8Array(view.buffer, position - start, length);
    let name = '';
    for (let offset = 0; offset < length; offset += 4096) name += String.fromCharCode(...bytes.subarray(offset, offset + 4096));
    names.push(archivePath(name).replace(/\//g, '\\').toUpperCase());
    position += length;
    if (i % 256 === 0) {
      const pause = checkpoint();
      if (pause) await pause;
    }
  }
  const end = position + fileCount * 20;
  if (end > file.size) throw invalid();
  for (let i = 0; i < fileCount; i++, position += 20) {
    if (position + 20 > start + view.byteLength) await refill(20);
    const offset = position - start;
    const size = view.getUint32(offset + 8, true);
    const location = view.getUint32(offset + 12, true);
    const name = names[view.getUint32(offset + 16, true)];
    if (!name || location + size > file.size || (size && location < end)) throw invalid();
    add(name, location, size);
    if (i % 256 === 0) {
      const pause = checkpoint();
      if (pause) await pause;
    }
  }
  signal?.throwIfAborted();
}
