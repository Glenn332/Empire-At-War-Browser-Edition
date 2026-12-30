// The server from the zip (server/package/) gets the build its channel has, changes to a newer one, and keeps the one it
// has when that fails. The site and the servers in its zips are stand-ins.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
  read = file => readFileSync(path.join(root, file), 'utf8'),
  zipOf = async (build, code, starter) =>
    Buffer.from(
      await (
        await makeZip([
          { name: 'Server/server/dedicated.mjs', data: server(build, code) },
          { name: 'Server/package.json', data: read('server/package/package.json') },
          ...['nodeversion.mjs', 'package/channel.mjs', 'package/unpack.mjs'].map(name => ({
            name: `Server/server/${name}`,
            data: read(`server/${name}`)
          })),
          { name: 'Server/server/package/starter.mjs', data: starter ?? read('server/package/starter.mjs') }
        ])
      ).arrayBuffer()
    ),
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

for (const name of ['start.mjs', 'server.example.json', 'package.json'])
  cpSync(path.join(root, 'server', 'package', name), path.join(home, name));
cpSync(path.join(root, 'server', 'package'), path.join(home, 'server', 'package'), { recursive: true });
cpSync(path.join(root, 'server', 'nodeversion.mjs'), path.join(home, 'server', 'nodeversion.mjs'));
mkdirSync(path.join(home, 'public', 'js'), { recursive: true });
writeFileSync(path.join(home, 'server', 'dedicated.mjs'), server('zip'));
writeFileSync(path.join(home, 'public', 'js', 'build.js'), "export const BUILD = 'zip';\n");

function start() {
  const child = spawn(process.execPath, [path.join(home, 'start.mjs')], {
    env: { ...process.env, DEDICATED_SITE: address, DEDICATED_LOOK_SECONDS: '0.2' }
  });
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

// a build for a newer Node stays away, and the owner is told
site = offer('future', await zipOf('future'));
site.latest.node = '>=99';
run = await start();
assert.deepEqual(run.runs, ['three']);
assert.match(run.said, /build future needs Node 99 or newer/);

// a build that cannot be kept running is tried again until there is one that can
site = offer('broken', await zipOf('broken', 1));
site.next = () => setTimeout(async () => (site = offer('mended', await zipOf('mended'))), 1000);
run = await start();
assert.equal(run.runs[0], 'broken');
assert.equal(run.runs.at(-1), 'mended');
assert.match(run.said, /next try is in 1 min/);
assert.equal(run.code, 0);

// the newest build starts the server its own way, and one that cannot leaves it to the zip
const changed = read('server/package/starter.mjs').replace(
  'export async function run({ home, args }) {',
  "$&\n  console.log('A NEW START');"
);
site = offer('newer', await zipOf('newer', 0, changed));
assert.doesNotMatch((await start()).said, /A NEW START/);
assert.match((await start()).said, /A NEW START/);
site = offer('spoilt', await zipOf('spoilt', 0, 'this is no code'));
await start();
site = offer('good', await zipOf('good'));
run = await start();
assert.match(run.said, /spoilt cannot start the server/);
assert.deepEqual(run.runs, ['good']);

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
updated = null;
said.length = 0;
site.latest.node = '>=99';
const stopOld = watchForUpdates({
  feed: `${address}/server/latest.json`,
  build: 'five',
  isFree: () => true,
  update: build => (updated = build),
  log: line => said.push(line),
  every: 30
});
await new Promise(resolve => setTimeout(resolve, 300));
stopOld();
assert.equal(updated, null, 'it cannot run that build');
assert.equal(said.length, 1);
assert.match(said[0], /Build six is out. It needs Node 99/);
stop();
web.close();
console.log('server channel: ok');
