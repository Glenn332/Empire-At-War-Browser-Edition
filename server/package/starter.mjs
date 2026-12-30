// Finds the build to run and runs it. start.mjs asks the newest build there is for this, so it changes with the builds:
// run({ home, args }) has to stay, and what it answers, the code to end with or 'again'.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { SITES, feedOf, programFor } from './channel.mjs';
import { isNodeEnough, nodeAdvice } from '../nodeversion.mjs';

const AGAIN = 'again',
  // (what the server ends with: it could not be kept running, or its channel has a newer build)
  FAILED = 1,
  UPDATE = 5,
  RETRY_SECONDS = 10 * 60;
const readJson = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

// Where the builds of the server's channel are. Settings that name a version keep the build of the zip, and what is
// wrong with settings is for the server to say.
function siteOfChannel(settings) {
  try {
    const { channel = 'stable', version } = readJson(settings);
    return version ? null : process.env.DEDICATED_SITE || SITES[channel];
  } catch {
    return null;
  }
}

function serve(program, settings, site, args) {
  const server = spawn(process.execPath, [path.join(program, 'server', 'dedicated.mjs'), '--config', settings, ...args], {
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
      env: { ...process.env, DEDICATED_FEED: site ? feedOf(site) : '' }
    }),
    stop = signal => server.kill(signal),
    signals = ['SIGINT', 'SIGTERM'];
  for (const signal of signals) process.on(signal, stop);
  return new Promise(resolve =>
    server.on('exit', code => {
      for (const signal of signals) process.off(signal, stop);
      resolve(code ?? FAILED);
    })
  );
}

export async function run({ home, args }) {
  const settings = path.join(home, 'server.json');
  if (!existsSync(settings)) {
    copyFileSync(path.join(home, 'server.example.json'), settings);
    console.log(`Your settings are in ${settings}`);
    console.log('Set gameFolder in it to the folder the game is installed in, and start the server again.');
    return 0;
  }
  const site = siteOfChannel(settings),
    { BUILD: own } = await import(pathToFileURL(path.join(home, 'public', 'js', 'build.js')).href),
    program = site ? await programFor({ home, site, own, log: console.log }) : home,
    { node } = readJson(path.join(program, 'package.json')).engines;
  if (!isNodeEnough(node)) {
    console.error(nodeAdvice('The server', node));
    return FAILED;
  }
  const code = await serve(program, settings, site, args);
  if (code === UPDATE) return AGAIN;
  if (code !== FAILED) return code;
  // The build may be a bad one, or the internet away: both can be over later, with nobody there to start it again.
  const wait = Number(process.env.DEDICATED_LOOK_SECONDS) || RETRY_SECONDS;
  console.log(`The server could not be kept running. The next try is in ${Math.ceil(wait / 60)} min, with a newer build if there is one`);
  await new Promise(resolve => setTimeout(resolve, wait * 1000));
  return AGAIN;
}
