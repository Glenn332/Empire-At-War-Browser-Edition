// A company with <Squad_Sizes>: a ground battle cuts it into squads of those sizes, in the order of its members. Without
// the tag, or with sizes that do not add up, it is cut by Max_Squad_Size.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { useMadeTypes } = await import('../public/js/game/madetypes.js');
const { LandWorld, squadSizes } = await import('../public/js/game/land.js');
const { loadMap } = await import('../public/js/ted.js');

const base = db.type('Imperial_Stormtrooper_Squad'),
  members = base.list('Company_Units').slice(0, 9);
const company = (name, sizes) => ({ name, base: base.name, tags: { Company_Units: members, Max_Squad_Size: 5, ...(sizes ? { Squad_Sizes: sizes } : {}) } });
useMadeTypes([company('USUAL'), company('SPLIT', '2 4 3'), company('LISTED', ['2, 4', '3']), company('SHORT', '2 4'), company('ZERO', '0 9'), company('PART', '4.5 4.5')]);

assert.equal(squadSizes(base, 18), null);
assert.deepEqual(squadSizes(db.type('SPLIT'), 9), [2, 4, 3]);
assert.equal(squadSizes(db.type('SPLIT'), 8), null, 'they have to add up');

const world = new LandWorld(await loadMap('_Land_Planet_Bestine_02.ted'), new THREE.Scene());
world.fixed = true;
world.time = 1;
async function cut(name, solo) {
  const before = world.squads.length;
  await world.spawn(name, 700, 700, 0, 0, solo);
  return world.squads.slice(before).map(squad => squad.members.length);
}
assert.deepEqual(await cut('USUAL'), [5, 4]);
assert.deepEqual(await cut('SPLIT'), [2, 4, 3]);
assert.deepEqual(await cut('LISTED'), [2, 4, 3]);
for (const name of ['SHORT', 'ZERO', 'PART']) assert.deepEqual(await cut(name), [5, 4], name + ' is no list of sizes');
// what is left of a squad after a battle comes as it was
assert.deepEqual(await cut('SPLIT', members.slice(0, 3).map(type => ({ type }))), [3]);

console.log('squad sizes: ok');
