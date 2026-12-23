import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { TarIndex, readMeg, storedPaths } from '../public/js/archive.js';
import { importPack, packInfo, removePack, fileStream } from '../public/js/pack.js';
import { addModArchive } from '../public/js/mods.js';

function checksum(header) {
  header.fill(32, 148, 156);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return header;
}
function entry(path, content = '', type = '0') {
  const data = Buffer.from(content);
  const header = Buffer.alloc(512);
  header.write(path);
  header.write(data.length.toString(8).padStart(11, '0'), 124);
  header.write(type, 156);
  header.write('ustar', 257);
  return Buffer.concat([checksum(header), data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}
function parse(bytes) {
  const index = new TarIndex();
  for (let offset = 0; offset < bytes.length; offset += 73) index.append(bytes.subarray(offset, offset + 73));
  return index.finish();
}
const large = entry('Data/Large.meg');
large[124] = 128;
large.fill(0, 125, 136);
large.writeBigUInt64BE(100n * 1024n ** 3n, 128);
const index = new TarIndex();
index.append(checksum(large));
assert.equal(index.paths.get('data/large.meg')[1], 100 * 1024 ** 3);
assert.throws(() => index.finish(), /incomplete/);
const broken = entry('Data/asset', 'content');
broken[0]++;
assert.throws(() => parse(broken), /checksum/);
assert.throws(() => parse(entry('Data/file', 'hello').subarray(0, 515)), /incomplete/);
for (const path of ['../asset', 'Data/../../asset', 'C:\\Data\\asset', '/absolute', './../file'])
  assert.throws(() => parse(entry(path)), /path/);
const longPath = 'Data/' + 'folder/'.repeat(20) + '名字.xml';
const record = ' path=' + longPath + '\n';
const extended = Buffer.concat([
  entry('extended', String(Buffer.byteLength(record) + 3) + record, 'x'),
  entry('short', 'yes'),
  entry('skip', '', '2')
]);
const paths = parse(extended);
assert.equal(paths.size, 1);
assert.equal(paths.get(longPath.toLowerCase())[2], longPath);
assert.deepEqual(await storedPaths(new Blob([extended])), paths);
const hugeMetadata = Buffer.concat([entry('long', 'Data/' + 'a'.repeat(70000) + '\0', 'L'), entry('placeholder', 'ok')]);
assert.equal(parse(hugeMetadata).size, 1);

const directory = Buffer.alloc(32);
directory.writeUInt32LE(1, 0);
directory.writeUInt32LE(1, 4);
directory.writeUInt16LE(2, 8);
directory.write('ab', 10);
directory.writeUInt32LE(1, 20);
directory.writeUInt32LE(32, 24);
const files = [];
await readMeg(new Blob([directory, 'a']), (...values) => files.push(values));
assert.deepEqual(files, [['AB', 32, 1]]);
for (const [offset, value] of [
  [0, 4294967295],
  [4, 4294967295],
  [8, 100],
  [24, 4],
  [24, 33],
  [28, 1]
]) {
  const invalid = Buffer.from(directory);
  invalid.writeUInt32LE(value, offset);
  await assert.rejects(
    readMeg(new Blob([invalid, 'a']), () => {}),
    /Invalid MEG/
  );
}

// A writable only changes the stored file when close succeeds, like the browser storage API.
const disk = new Map();
let failWrite = '';
const root = {
  async getDirectoryHandle() {
    return this;
  },
  async removeEntry(name) {
    disk.delete(name);
  },
  async getFileHandle(name, options) {
    if (!disk.has(name)) {
      if (!options?.create) throw new DOMException('Missing', 'NotFoundError');
      disk.set(name, new Blob());
    }
    return {
      async getFile() {
        return disk.get(name);
      },
      async createWritable() {
        const parts = [];
        return {
          async write(data) {
            if (failWrite && name.endsWith(failWrite)) throw new DOMException('Full', 'QuotaExceededError');
            parts.push(data);
          },
          async close() {
            disk.set(name, new Blob(parts));
          },
          async abort() {}
        };
      }
    };
  }
};
Object.defineProperty(navigator, 'storage', { value: { getDirectory: async () => root, estimate: async () => ({ quota: 1, usage: 1 }) } });
const previous = JSON.stringify({ files: { old: [0, 1] }, tarSize: 1 });
disk.set('game.tar', new Blob(['x']));
disk.set('index.json', new Blob([previous]));
const verifyPrevious = async () => {
  assert.deepEqual([...disk.keys()], ['game.tar', 'index.json']);
  assert.equal(await disk.get('index.json').text(), previous);
  assert.equal((await packInfo()).tarSize, 1);
};
const game = Buffer.concat([
  entry('GameData/Data/megafiles.xml', '<Mega_Files/>'),
  entry('corruption/Data/Test.xml', 'ok'),
  Buffer.alloc(1024)
]);
const compressed = new Blob([gzipSync(game)]);
const load = (stage, signal) => importPack(fileStream(compressed, 1), compressed.size, undefined, stage, signal);
await assert.rejects(importPack(new Blob([entry('other')]).stream(), 512), /game folder/);
await verifyPrevious();
for (const suffix of ['.tar', 'index.json']) {
  failWrite = suffix;
  await assert.rejects(load(), { name: 'QuotaExceededError' });
  await verifyPrevious();
}
failWrite = '';
const task = new AbortController();
await assert.rejects(
  load(() => task.abort(), task.signal),
  { name: 'AbortError' }
);
await verifyPrevious();
const waiting = new AbortController();
let cancelled = false;
const stalled = new ReadableStream({
  pull(controller) {
    controller.enqueue(new Uint8Array([0, 0]));
    return new Promise(() => {});
  },
  cancel() {
    cancelled = true;
  }
});
const loading = importPack(stalled, 1000, undefined, undefined, waiting.signal);
setTimeout(() => waiting.abort(), 10);
await assert.rejects(loading, { name: 'AbortError' });
assert.ok(cancelled);
await verifyPrevious();
const mod = new File([entry('Data/file.xml', 'example')], 'mod.tar');
const modTask = new AbortController();
await assert.rejects(
  addModArchive(mod, () => modTask.abort(), modTask.signal),
  { name: 'AbortError' }
);
await verifyPrevious();
await load();
const saved = JSON.parse(await disk.get('index.json').text());
assert.ok(!disk.has('game.tar'));
assert.equal(disk.get(saved.archive).size, game.length);
assert.equal((await packInfo()).tarSize, game.length);
assert.ok(saved.eaw);
const replacement = await importPack(new Blob([game]).stream(), game.length);
assert.equal(replacement.tarSize, game.length);
assert.ok(!disk.has(saved.archive));
await removePack();
assert.equal(disk.size, 0);
console.log('Archive validation, cancellation and safe replacement passed.');
