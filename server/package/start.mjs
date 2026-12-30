// Starts the server with server.json, which the first start makes. What else is on the command line goes to the server.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HOME = path.dirname(fileURLToPath(import.meta.url)),
  SETTINGS = path.join(HOME, 'server.json'),
  // (what the server ends with when its channel has a newer build)
  UPDATE = 5;
const read = file => JSON.parse(readFileSync(path.join(HOME, file), 'utf8').replace(/^\uFEFF/, ''));

// Where the builds of the server's channel are. Settings that name a version keep the build that is here, and what is
// wrong with settings is for the server to say.
async function siteOfChannel() {
  const { SITES } = await import('./channel.mjs');
  try {
    const { channel = 'stable', version } = read('server.json');
    return version ? null : process.env.DEDICATED_SITE || SITES[channel];
  } catch {
    return null;
  }
}

async function run() {
  const site = await siteOfChannel(),
    { programFor, feedOf } = await import('./channel.mjs'),
    { BUILD } = await import('./public/js/build.js'),
    program = site ? await programFor({ home: HOME, site, own: BUILD, log: console.log }) : HOME,
    server = spawn(process.execPath, [path.join(program, 'server', 'dedicated.mjs'), '--config', SETTINGS, ...process.argv.slice(2)], {
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
      env: { ...process.env, DEDICATED_FEED: site ? feedOf(site) : '' }
    });
  const stop = signal => server.kill(signal);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
  const code = await new Promise(resolve => server.on('exit', resolve));
  for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, stop);
  if (code === UPDATE) return run();
  process.exitCode = code ?? 1;
}

const needed = read('package.json').engines.node.replace(/\D/g, '');
if (parseInt(process.versions.node) < needed)
  console.error(`The server needs Node ${needed} or newer, and this is Node ${process.versions.node}. Get it from https://nodejs.org`);
else if (!existsSync(SETTINGS)) {
  copyFileSync(path.join(HOME, 'server.example.json'), SETTINGS);
  console.log(`Your settings are in ${SETTINGS}`);
  console.log('Set gameFolder in it to the folder the game is installed in, and start the server again.');
} else await run();
