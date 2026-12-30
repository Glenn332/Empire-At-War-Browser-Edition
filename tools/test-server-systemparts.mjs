// A server unpacks the part of its direct links that is made for its own system, once, and no other.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { unpackSystemPart } from '../server/systemparts.mjs';

const folder = mkdtempSync(path.join(tmpdir(), 'system-parts-'));
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
for (const name of ['darwin-arm64', 'linux-arm64-gnu', 'linux-x64-gnu']) {
  mkdirSync(path.join(folder, name));
  writeFileSync(path.join(folder, name, 'part.node.br'), brotliCompressSync(Buffer.from(`made for ${name}`)));
}
const files = name => readdirSync(path.join(folder, name)).sort();
unpackSystemPart(folder, 'linux-arm64');
assert.deepEqual(files('linux-arm64-gnu'), ['part.node', 'part.node.br']);
assert.equal(readFileSync(path.join(folder, 'linux-arm64-gnu', 'part.node'), 'utf8'), 'made for linux-arm64-gnu');
assert.deepEqual(files('linux-x64-gnu'), ['part.node.br']);
writeFileSync(path.join(folder, 'linux-arm64-gnu', 'part.node'), 'there already');
unpackSystemPart(folder, 'linux-arm64');
assert.equal(readFileSync(path.join(folder, 'linux-arm64-gnu', 'part.node'), 'utf8'), 'there already');
unpackSystemPart(folder, 'darwin-arm64');
assert.deepEqual(files('darwin-arm64'), ['part.node', 'part.node.br']);
unpackSystemPart(folder, 'freebsd-x64');
unpackSystemPart(path.join(folder, 'nowhere'));
console.log('server system parts: ok');
