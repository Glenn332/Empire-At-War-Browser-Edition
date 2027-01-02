// What the fog of war hides on land: only types whose data says so. Shield generators and the people a corruption
// mission is about are in view from the start, and capturable bunkers stand in the fog before anyone has been there.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes || null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandWorld } = await import('../public/js/game/land.js');

const size = 65,
  world = Object.assign(Object.create(LandWorld.prototype), {
    team: [0, 1],
    time: 1,
    units: [],
    points: [],
    shots: [],
    pings: [],
    reveals: [],
    revealUntil: [0, 0],
    fowOn: true,
    terrain: { size, heights: new Float32Array(size * size) },
    map: { playMin: [0, 0], playMax: [5000, 5000] },
    sightMod: () => 1,
    markViewCells() {}
  });
function place(side, name, x, extra = {}) {
  const type = db.type(name);
  assert(type, name);
  const unit = { side, type, x, y: 500, z: 0, aimZ: 8, ...extra };
  world.units.push(unit);
  return unit;
}
const scout = place(0, 'Underworld_Merc', 500, { sight: 200 });
const farAway = 4000;
const shieldGenerator = place(1, 'R_Ground_Base_Shield_Small', farAway, { structure: true }),
  missionTarget = place(1, 'Commander_Ral_Falan_Rebel', farAway),
  cloakedTarget = place(1, 'Garnak_Fey_Rebel', farAway, { cloaked: true }),
  bunker = place(1, 'Garrison_Bunker_Capturable', farAway, { structure: true }),
  powerGenerator = place(1, 'Power_Generator_R', farAway, { structure: true }),
  trooper = place(1, 'Stormtrooper', farAway);

world.updateSight(0);
assert.equal(shieldGenerator.seen, true, 'a shield generator is in view from the start');
assert.equal(missionTarget.seen, true, 'so is the person the mission is about');
assert.equal(cloakedTarget.seen, false, 'a cloaked one is not');
assert.equal(bunker.seen, true, 'a capturable bunker is known before it was seen');
assert.equal(powerGenerator.seen, false, 'other buildings stay hidden until they are seen');
assert.equal(trooper.seen, false, 'and so do soldiers');

scout.x = farAway - 50;
world.updateSight(0);
assert.equal(powerGenerator.seen, true);
assert.equal(trooper.seen, true);
scout.x = 500;
world.time += 60;
world.updateSight(0);
assert.equal(powerGenerator.seen, true, 'a building stays in view once it was seen');
assert.equal(trooper.seen, false, 'a soldier does not');
console.log('land fog hides OK');
process.exit(0);
