// Starts the server. This file and the two scripts beside it are all that a new build does not bring along, so they stay
// as small as they are: how a build is found and started is in server/package/starter.mjs, and the newest build here has the say.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const HOME = path.dirname(fileURLToPath(import.meta.url)),
  BUILDS = path.join(HOME, 'builds'),
  STARTER = path.join('server', 'package', 'starter.mjs'),
  AGAIN = 'again';
const starterOf = folder => import(pathToFileURL(path.join(folder, STARTER)).href);

function newestFirst() {
  const age = folder => statSync(folder).mtimeMs,
    builds = existsSync(BUILDS) ? readdirSync(BUILDS).filter(name => name !== 'unfinished') : [];
  return builds.map(name => path.join(BUILDS, name)).sort((a, b) => age(b) - age(a));
}

async function start() {
  for (const folder of newestFirst())
    try {
      const { run } = await starterOf(folder);
      return await run({ home: HOME, args: process.argv.slice(2) });
    } catch (error) {
      console.error(`${path.basename(folder)} cannot start the server:`, error);
    }
  const { run } = await starterOf(HOME);
  return run({ home: HOME, args: process.argv.slice(2) });
}

let result;
do result = await start();
while (result === AGAIN);
process.exitCode = result;
