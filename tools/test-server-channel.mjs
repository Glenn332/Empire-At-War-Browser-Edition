// The server from the zip (server/package/) gets the build its channel has, changes to a newer one, and keeps the one it
// has when that fails. The site and the servers in its zips are stand-ins.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeZip } from '../public/js/zipwriter.js';
import { unpack } from '../server/package/unpack.mjs';
import { SITES } from '../server/package/channel.mjs';
import { watchForUpdates } from '../server/updates.mjs';
import { readConfig } from '../server/config.mjs';

const root = path.join(import.meta.dirname, '..'),
  home = mkdtempSync(path.join(tmpdir(), 'server-channel-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));

assert.deepEqual(Object.keys(SITES), ['stable', 'nightly']);
assert.equal(readConfig(['--gameFolder', root]).channel, 'stable');
assert.throws(() => readConfig(['--gameFolder', root, '--channel', 'beta']), /Use stable or nightly/);

// a server that says which build it is and ends with a code of its own
const server = (build, code = 0) =>
    `console.log('RUNS ${build}', process.argv.includes('--config'), process.env.DEDICATED_FEED); process.exit(${code});`,
  zipOf = async (build, code) =>
    Buffer.from(await (await makeZip([{ name: 'Server/server/dedicated.mjs', data: server(build, code) }])).arrayBuffer()),
  offer = (build, zip) => ({ latest: { build, file: 'server.zip', sha256: createHash('sha256').update(zip).digest('hex') }, zip });
let site = null,
  downloads = 0;
const web = createServer((request, response) => {
  if (!site) return response.writeHead(404).end();
  if (request.url === '/server/latest.json') return response.end(JSON.stringify(site.latest));
  downloads++;
  response.end(site.zip);
  site.next?.();
}).listen(0, '127.0.0.1');
await new Promise(resolve => web.once('listening', resolve));
const address = `http://127.0.0.1:${web.address().port}`;

cpSync(path.join(root, 'server', 'package'), home, { recursive: true });
mkdirSync(path.join(home, 'server'));
mkdirSync(path.join(home, 'public', 'js'), { recursive: true });
writeFileSync(path.join(home, 'server', 'dedicated.mjs'), server('zip'));
writeFileSync(path.join(home, 'public', 'js', 'build.js'), "export const BUILD = 'zip';\n");

function start() {
  const child = spawn(process.execPath, [path.join(home, 'start.mjs')], { env: { ...process.env, DEDICATED_SITE: address } });
  let said = '';
  child.stdout.on('data', data => (said += data));
  child.stderr.on('data', data => (said += data));
  return new Promise(resolve =>
    child.on('exit', code => resolve({ code, said, runs: [...said.matchAll(/RUNS (\S+)/g)].map(found => found[1]) }))
  );
}
const settings = values => writeFileSync(path.join(home, 'server.json'), JSON.stringify(values)),
  builds = () => (existsSync(path.join(home, 'builds')) ? readdirSync(path.join(home, 'builds')) : []);

assert.match((await start()).said, /Set gameFolder in it/, 'the first start makes the settings');
settings({ channel: 'stable' });
let run = await start();
assert.deepEqual(run.runs, ['zip'], 'a site without a server: the one from the zip runs');
assert.match(run.said, /answered 404/);

site = offer('one', await zipOf('one'));
run = await start();
assert.deepEqual(run.runs, ['one']);
assert.match(run.said, /RUNS one true http.*\/server\/latest\.json/);
await start();
assert.equal(downloads, 1, 'a build is fetched once');

// the running server ends for a newer build, and that one starts in its place
site = offer('two', await zipOf('two', 5));
site.next = () => zipOf('three', 4).then(zip => (site = offer('three', zip)));
run = await start();
assert.deepEqual(run.runs, ['two', 'three']);
assert.equal(run.code, 4, 'it ends as its server does');
assert.deepEqual(builds(), ['three'], 'older builds go');

const damaged = offer('four', await zipOf('four'));
damaged.zip = await zipOf('other');
site = damaged;
run = await start();
assert.match(run.said, /is damaged/);
assert.deepEqual(run.runs, ['three'], 'the last build goes on');
site = null;
assert.deepEqual((await start()).runs, ['three']);

site = offer('five', await zipOf('five'));
settings({ version: 'dev' });
assert.deepEqual((await start()).runs, ['zip'], 'settings with a version keep the build of the zip');
settings({});
site = offer('zip', Buffer.alloc(0));
assert.deepEqual((await start()).runs, ['zip'], 'the zip may have the newest build itself');
assert.deepEqual(builds(), []);

const outside = Buffer.from(await (await makeZip([{ name: 'Server/../../outside', data: 'x' }])).arrayBuffer());
assert.throws(() => [...unpack(outside)], /has a file at/);
assert.throws(() => [...unpack(Buffer.from('nothing of the kind, only text'))], /not a zip/);

// a running server waits for its players to leave
site = offer('six', Buffer.alloc(0));
let isFree = false,
  updated = null;
const said = [],
  stop = watchForUpdates({
    feed: `${address}/server/latest.json`,
    build: 'five',
    isFree: () => isFree,
    update: build => (updated = build),
    log: line => said.push(line),
    every: 30
  });
await new Promise(resolve => setTimeout(resolve, 300));
assert.equal(updated, null);
assert.equal(said.length, 1, 'said once');
isFree = true;
await new Promise(resolve => setTimeout(resolve, 300));
assert.equal(updated, 'six');
stop();
web.close();
console.log('server channel: ok');
