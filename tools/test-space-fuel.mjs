import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { db, loadGameData } from '../public/js/gamedata.js';
import { loadMap } from '../public/js/ted.js';
import { preloadModels } from '../public/js/model.js';
import { World, Team, Player, placeMapShip, modelsForType } from '../public/js/game/sim.js';
import { seedSim } from '../public/js/game/simrandom.js';
import { UI } from '../public/js/game/ui.js';
import { execute } from '../public/js/game/commands.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), [], { expansion: false });
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0]));
  const bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
await loadGameData();
const map = await loadMap('RM01_Space_Planet_Kuat.TED');
const container = db.type('Orbital_Resource_Container');
const corvette = db.type('Corellian_Corvette');
const placements = map.objects.filter(object => object.pos[1] < -2500 &&
  (object.type === container || object.hint.startsWith('shipyard-01') || object.hint.startsWith('shipyard01-')));
const models = new Set(), seen = new Set();
for (const type of [corvette, ...placements.map(object => object.type)]) modelsForType(type, null, models, seen);
await preloadModels([...models].filter(Boolean));

seedSim(50);
const silent = new Proxy({}, { get: () => () => {} });
const world = new World({ scene: new THREE.Scene(), fx: silent, audio: silent, map });
world.modelOpts = { headless: true };
world.artReady = () => true;
world.onEvent = () => {};
world.fog = false;
const [empire, rebel] = ['Empire', 'Rebel'].map((name, index) => world.addPlayer(new Player(index, world.addTeam(new Team(index, name)), {})));
const objects = placements.map(placement => {
  const [x, y] = placement.pos;
  const unit = world.spawn(placement.type, empire, x, y, placement.rot[2] * Math.PI / 180);
  placeMapShip(unit, placement);
  unit.noOpportunity = true;
  return unit;
});
const dock = objects.find(unit => unit.type.name === 'Empire_Dock_Destroyable');
const target = objects.find(unit => unit.type === container && Math.abs(unit.x - 443) < 1);
const ship = world.spawn(corvette, rebel, 1100, -3200);
const controls = Object.assign(Object.create(UI.prototype), {
  world, player: rebel, selection: [ship], overlayFrame: 1,
  game: { command: command => execute(world, rebel, command) },
  r: {
    camera: { position: { x: 516, y: -3567, z: 1800 }, fov: 50 }, height: 1080,
    project: (x, y, z, point) => Object.assign(point, { x: x / 2, y: y / 2 })
  },
  voiceOf() {}, pingTarget() {}, sayAttack() {}
});
controls.commandAt(target.x / 2, target.y / 2, false);
assert.equal(ship.order.target?.id, target.id, 'a direct order can target the fuel beside the dock');
for (let i = 0; i < 300 && !target.dead; i++) world.update(1 / 30);
assert.ok(target.dead, 'corvette fire hits the raised containers');
assert.ok(world.timers.length && world.timers.every(timer => timer.at - world.time >= 0.125 && timer.at - world.time <= 0.5));
assert.ok(!dock.dead);
const nearby = world.spawn(corvette, rebel, dock.x, dock.y);
nearby.holdFire = true;
for (let i = 0; i < 150; i++) world.update(1 / 30);
assert.ok(dock.dead, 'the chain reaction destroys the first shipyard');
assert.equal(objects.filter(unit => unit.type.name === 'Drydock_Star_Destroyer_Construction' && unit.dead).length, 2);
assert.ok(objects.some(unit => unit.type === container && !unit.dead), 'distant fuel survives');
assert.equal(nearby.health, nearby.maxHealth, 'Rebels inside the blast are immune');
