// The build of the server to run. Players have the build of their channel, stable or nightly, and get in only where the
// server has the same one, so each channel's site offers the server made with it.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { unpack } from './unpack.mjs';
import { isNodeEnough, nodeAdvice } from '../nodeversion.mjs';

export const SITES = { stable: 'https://playeaw.com', nightly: 'https://nightly.playeaw.com' };
const BUILDS = 'builds',
  BUILD_NAME = /^[\w-]{1,64}$/,
  LONGEST_ANSWER = 15000,
  LONGEST_DOWNLOAD = 10 * 60 * 1000;

const ask = async (url, longest) => {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(longest) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
};

export const feedOf = site => `${site}/server/latest.json`;

// What the site offers: { build, file, size, sha256, node }, with the Node the build needs.
export async function newestBuild(feed) {
  const offered = await (await ask(feed, LONGEST_ANSWER)).json();
  if (!BUILD_NAME.test(offered?.build)) throw new Error(`${feed} names no build`);
  return offered;
}

async function download(feed, { build, file, sha256 }, folder) {
  const zip = Buffer.from(await (await ask(new URL(file, feed), LONGEST_DOWNLOAD)).arrayBuffer());
  if (createHash('sha256').update(zip).digest('hex') !== sha256) throw new Error(`the download of build ${build} is damaged`);
  const unfinished = path.join(folder, 'unfinished');
  rmSync(unfinished, { recursive: true, force: true });
  mkdirSync(unfinished, { recursive: true });
  for (const [name, data] of unpack(zip)) {
    // (all of it is in one folder)
    const target = path.join(unfinished, ...name.split('/').slice(1));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
  renameSync(unfinished, path.join(folder, build));
}

function removeOthers(folder, build) {
  for (const name of readdirSync(folder))
    if (name !== build)
      try {
        rmSync(path.join(folder, name), { recursive: true, force: true });
      } catch {} // (still in use: the next start removes it)
}

// The folder of the server to run: the build the channel has now, or the last one there is when that cannot be had.
export async function programFor({ home, site, own, log }) {
  const folder = path.join(home, BUILDS),
    kept = () => (existsSync(folder) ? readdirSync(folder).filter(name => name !== 'unfinished') : []);
  try {
    const newest = await newestBuild(feedOf(site)),
      program = path.join(folder, newest.build);
    if (newest.build === own) {
      if (existsSync(folder)) removeOthers(folder, own);
      return home;
    }
    if (!isNodeEnough(newest.node)) throw new Error(nodeAdvice(`build ${newest.build}`, newest.node));
    if (!existsSync(program)) {
      log(`Getting build ${newest.build} from ${site}`);
      await download(feedOf(site), newest, folder);
    }
    removeOthers(folder, newest.build);
    return program;
  } catch (error) {
    const [last] = kept();
    log(`Going on with build ${last ?? own}, without a newer one from ${site}: ${error.message}`);
    return last ? path.join(folder, last) : home;
  }
}
