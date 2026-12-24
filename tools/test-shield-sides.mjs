// Shields with four sides, which a mod asks for with <Shield_Sides> in <Battle_Rules>: which ships get them, what a hit
// drains, how they fill again, their way to another page, and that a battle without the rules keeps one shield.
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
const { db, loadGameData, ObjType } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { readModScripts } = await import('../public/js/game/gamemodes.js');
const { combinedRules } = await import('../public/js/game/battlerules.js');
const { sideAngles } = await import('../public/js/game/shieldsideview.js');
const { AFT, FORE, PORT, STARBOARD, applySideRows, follow, sharesOf, showsOutline, sideFacing, sideRows, sidesOf } = await import('../public/js/game/shieldsides.js');

const near = (value, wanted, what) => assert.ok(Math.abs(value - wanted) <= 1e-3 * Math.max(1, Math.abs(wanted)), `${what}: ${value}, not ${wanted}`);
const total = values => values.reduce((sum, value) => sum + value, 0);

// ---- the XML ----
const [script] = readModScripts(`<Mod_Scripts><Mod_Script Name="Sides"><Battle_Rules><Shield_Sides Setting="Sides">
  <Class Name="Capital" Fore="1" Aft="0.5" Port="0.75" Starboard="0.75" />
  <Class Name="Frigate" Aft="0.6" />
  <Class Name="Corvette" Fore="nonsense" />
</Shield_Sides></Battle_Rules></Mod_Script></Mod_Scripts>`);
const rules = combinedRules([{ rules: script.rules, settings: { Sides: true } }]);
assert.deepEqual(rules, { shieldSides: { CAPITAL: [1, 0.5, 0.75, 0.75], FRIGATE: [1, 0.6, 1, 1] } }, 'a class that makes no sense is left out');
assert.equal(combinedRules([{ rules: script.rules, settings: { Sides: false } }]), null, 'the setting switches it off');
assert.equal(combinedRules([{ rules: readModScripts('<Mod_Scripts><Mod_Script Name="A" /></Mod_Scripts>')[0].rules, settings: {} }]), null, 'a mod without rules changes nothing');

// ---- a battle ----
const destroyer = db.type('Star_Destroyer'),
  fighters = db.type('TIE_Fighter_Squadron'),
  corvette = db.type('Corellian_Corvette'),
  station = db.type('Empire_Star_Base_3');
const names = new Set();
for (const type of [destroyer, fighters, corvette, station]) S.modelsForType(type, null, names, new Set());
await preloadModels([...names].filter(Boolean));
const map = await loadMap('_MP_SPACE_ALDERAAN.TED');
const nothing = new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
function battle(battleRules) {
  S.resetEntityIds();
  seedSim(7);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map, battleRules });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  const player = world.addPlayer(new S.Player(0, world.addTeam(new S.Team(0, 'Empire')), { credits: 0, human: false }));
  return { world, player };
}
const hullOf = ship => ship.health + total(ship.hardpoints.map(hardpoint => hardpoint.health));
const hit = (world, ship, strength, dx, dy) => world.damage(ship, strength, { x: ship.x + dx, y: ship.y + dy, damageType: 'Damage_Default' });

const points = destroyer.num('Shield_Points');
{
  const { world, player } = battle(undefined),
    ship = world.spawn(destroyer, player, 0, 0, 0);
  assert.equal(ship.shieldSides, null, 'without the rules a ship has one shield');
  assert.equal(ship.maxShield, points);
  assert.equal(sidesOf(ship), null);
}

const { world, player } = battle(rules);
const ship = world.spawn(destroyer, player, 0, 0, 0);
ship.heading = 0;
[points, points * 0.5, points * 0.75, points * 0.75].forEach((most, side) => near(ship.shieldSides.most[side], most, 'side ' + side));
near(ship.maxShield, points * 3, 'the whole shield is the sum');
near(ship.shield, ship.maxShield, 'and starts full');
assert.equal(world.spawn(corvette, player, 3000, 0, 0).shieldSides, null, 'a class the rules leave out has one shield');
assert.equal(world.spawn(station, player, -6000, 0, 0).shieldSides, null, 'and so has a station');
assert.ok(world.spawn(fighters, player, 0, 4000, 0).fighters.every(fighter => !fighter.shieldSides), 'and a fighter');

const turned = { x: 0, y: 0, heading: Math.PI / 2 };
assert.deepEqual([[0, 9], [0, -9], [-9, 0], [9, 0]].map(([x, y]) => sideFacing(turned, x, y)), [FORE, AFT, PORT, STARBOARD]);

// a hit from behind drains the stern; when that is gone the hull takes it, with the bow still full
const whole = hullOf(ship),
  aft = ship.shieldSides.most[AFT];
hit(world, ship, aft / 2, -500, 0);
near(ship.shieldSides.left[AFT], aft / 2, 'half the stern');
near(ship.shield, total(ship.shieldSides.left), 'the sum follows');
assert.equal(hullOf(ship), whole);
hit(world, ship, aft, -500, 0);
assert.equal(ship.shieldSides.left[AFT], 0);
const holed = hullOf(ship);
assert.ok(holed < whole, 'what the stern could not hold reached the hull');
hit(world, ship, 200, -500, 0);
assert.ok(hullOf(ship) < holed, 'and so does the next shot from there');
near(ship.shieldSides.left[FORE], points, 'the bow still holds');
assert.equal(ship.shieldDownTimer > 0, false, 'the shield as a whole is not down');

// what a page is told, without rules of its own
const page = { maxShield: points };
applySideRows(sideRows([ship]), id => (id === ship.id ? page : null));
near(page.maxShield, ship.maxShield, 'the page knows the whole shield');
assert.deepEqual(sidesOf(page), [1, 0, 1, 1]);
assert.equal(showsOutline(page), false, 'a ring, unless a mod asks for the outline');
applySideRows(sideRows([ship], true), () => page);
assert.equal(showsOutline(page), true);
assert.deepEqual(sidesOf(page), [1, 0, 1, 1]);
assert.equal(showsOutline({ world: { battleRules: { shieldSideOutline: true } } }), true, 'also without a battle thread');
applySideRows([ship.id, NaN, 1, 1, 1, 1, 0], () => page);
near(page.maxShield, ship.maxShield, 'nonsense is ignored');

for (let time = 0; time < 30; time += 1 / 30) world.update(1 / 30);
assert.ok(ship.shieldSides.left[AFT] > 0, 'the stern fills again');
ship.shieldSides.left.forEach((left, side) => assert.ok(left <= ship.shieldSides.most[side] + 1e-6));

// something else changes the whole shield
ship.shield = 0;
follow(ship);
assert.equal(total(ship.shieldSides.left), 0, 'an ion pulse empties every side');
ship.shield = ship.maxShield / 2;
follow(ship);
near(total(ship.shieldSides.left), ship.maxShield / 2, 'and a script can fill them');

// a ship with shares of its own
const special = new ObjType(destroyer.tag, 'SIDES_TEST');
special.parent = destroyer;
special.props.set('shield_side_shares', ['1.0, 0.25, 0.5, 0.5']);
assert.deepEqual(sharesOf({ type: special, isMobile: true, sizeClass: 'CAPITAL' }, rules.shieldSides), [1, 0.25, 0.5, 0.5]);

// the ring on the screen: seen from above, a ship heading right has its port side at the top
const fromAbove = { project: (x, y, z, out) => Object.assign(out, { x, y: -y, behind: false }) },
  angles = sideAngles(fromAbove, { x: 0, y: 0, heading: 0, visualRadius: 50 });
near(angles[FORE], 0, 'the bow');
near(Math.sin(angles[PORT]), -1, 'port');
near(Math.sin(angles[STARBOARD]), 1, 'starboard');
console.log('shield sides: ok');
