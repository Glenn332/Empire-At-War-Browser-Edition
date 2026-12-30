// The library for direct links has a part of its own for each system. The zip of the server has them all, packed tighter
// than a zip can (tools/build-server.mjs), and a server unpacks the one of the system it runs on.
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';

export const PACKED = '.br';
const PARTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '@node-datachannel');

export function unpackSystemPart(folder = PARTS, system = `${process.platform}-${process.arch}`) {
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder)) {
    if (name !== system && !name.startsWith(system + '-')) continue;
    for (const file of readdirSync(path.join(folder, name))) {
      if (!file.endsWith(PACKED)) continue;
      const packed = path.join(folder, name, file),
        whole = packed.slice(0, -PACKED.length);
      if (existsSync(whole)) continue;
      // (never seen half written, also with two servers starting from one folder)
      const unfinished = `${whole}.${process.pid}`;
      writeFileSync(unfinished, brotliDecompressSync(readFileSync(packed)));
      try {
        renameSync(unfinished, whole);
      } catch (error) {
        rmSync(unfinished, { force: true });
        if (!existsSync(whole)) throw error;
      }
    }
  }
}
