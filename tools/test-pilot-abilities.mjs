// The abilities a mode gives craft flown by pilots (<Pilot_Abilities>) in real battles: who has which, what each act does,
// what is in the way of one, what the pilot who is hit is told, how computer pilots use them, and what the other pages of a
// multiplayer battle get. Also the sounds a mode makes from tones (<Made_Sounds>).
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const wanted = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => wanted.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { useAbility } = await import('../public/js/game/abilities.js');
const { readPilotAbilities } = await import('../public/js/game/abilityfile.js');
const { PilotAbilities } = await import('../public/js/game/pilotabilities.js');
const { AbilityPilot } = await import('../public/js/game/abilitypilot.js');
const { PilotSkills } = await import('../public/js/game/pilotskills.js');
const { MadeSounds, readMadeSounds, soundMaker } = await import('../public/js/game/madesounds.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');

const HERO = 'Red_Squadron',
  PREY = 'Tie_Fighter_Squadron';
const file = readPilotAbilities(`<Pilot_Abilities Spare="Quick_Guns" Off="LUCKY_SHOT">
  <Ability Name="Quick_Guns" Type="POWER_TO_WEAPONS" Act="Boost" Seconds="8" Recharge="60" Gun_Rate="2" />
  <Ability Name="Safe" Act="Boost" Seconds="4" No_Damage="Yes" Text="Safe" />
  <Ability Name="Agile" Act="Boost" Seconds="6" Turn="1.6" Speed="1.5"><Use Is_Followed="Yes" /></Ability>
  <Ability Name="Agiler" Like="Agile" Turn="99" />
  <Ability Name="Hidden" Act="Boost" Seconds="20" Hides="Yes" Seen_Within="100" />
  <Ability Name="Static" Type="SENSOR_JAMMING" Act="Boost" Seconds="5" Jam_Radius="300" />
  <Ability Name="Lures" Like="Static" Named="FLARE" />
  <Ability Name="Fill" Act="Boost" Seconds="6" Shield_Fill="1" Shield_Refill="0.1" />
  <Ability Name="Grip" Act="Hold" Seconds="3" Range="900" Cone="35" Craft_Only="Yes" Target_Speed="0.5" Target_Turn="0.6" Shield_Drain="5" Target_Damage="0.5">
    <Warning Text="HELD" Way_Out="GET BEHIND IT" Color="0 0.5 1" Screen="Edges" />
  </Ability>
  <Ability Name="Heavy" Act="Shot" Range="1500" Aim_Seconds="0.5" Projectile="Proj_Ship_Proton_Torpedo" Damage="144" Damage_To_Craft="90" />
  <Ability Name="Together" Act="Volley" Range="1500" Aim_Seconds="0.3" Helpers="2" Damage_To_Craft="10" />
  <Ability Name="Swarm" Act="Missiles" Range="1100" Cone="40" Projectile="Proj_Ship_Concussion_Missile" Missiles="8" Most_Targets="2" Missiles_Each="3" Damage_To_Craft="14" />
  <Ability Name="Droids" Act="Droids" Range="1100" Craft_Only="Yes" Projectile="Proj_Ship_Concussion_Missile" Damage_To_Craft="1" Hull_Per_Second="4" Seconds="8" Throw_Off_Seconds="1" />
  <Ability Name="Smoke" Act="Cloud" Seconds="2" Every="0.5" Hang_Seconds="4" Size="60" Damage_Per_Second="10" Most_Damage="12" />
  <Ability Name="Charge" Act="Blast" Fuse="1" Damage="50" Edge_Damage="10" Radius="400" Wave_Speed="400"><Warning Text="CHARGE" Way_Out="TURN AWAY" /></Ability>
  <Ability Act="Boost" />
  <Ability Name="Nothing" Act="Dance" />
  <Heroes Game="No_Such_Type"><Hero Types="${HERO}" Abilities="Charge" /></Heroes>
  <Heroes Game="No_Such_Type ${PREY}"><Hero Types="${HERO}" Abilities="Safe Agile Hidden Fill Grip Heavy Together Swarm Droids Smoke Charge" /></Heroes>
  <Heroes><Hero Types="${HERO}" /><Hero Types="Rebel_X-Wing_Squadron" /></Heroes>
</Pilot_Abilities>`);

// ---- the file ----
assert.equal(readPilotAbilities('<Something />'), null);
assert.equal(readPilotAbilities('<Pilot_Abilities />'), null);
assert.equal(file.abilities.size, 15, 'one without a name and one that does nothing known are left out');
assert.equal(file.abilities.get('AGILER').values.Turn, 5, 'never past the most');
assert.deepEqual([file.abilities.get('AGILER').values.Speed, file.abilities.get('AGILER').kind], [1.5, 'AGILE']);

// ---- a battle ----
const STEP = 1 / 30;
const LASER = db.type('Proj_Ship_Small_Laser_Cannon_Red');
const maps = [...archive.index.keys()].filter(name => /\\MAPS\\[^\\]*\.TED$/.test(name));
const map = await loadMap(maps.find(name => /_SPACE_PLANET_/.test(name) && /KUAT/.test(name)).split('\\').pop());
{
  const names = new Set(),
    seen = new Set();
  for (const name of [HERO, PREY, 'Star_Destroyer', 'Rebel_X-Wing_Squadron']) S.modelsForType(db.type(name), null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (target, name) => (name === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

function battle({ apart = 500, hero = HERO, foe = PREY } = {}) {
  S.resetEntityIds();
  seedSim(7);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  Object.assign(world, { modelOpts: { headless: true }, artReady: () => true, onEvent() {}, fog: false });
  world.pilotAbilities = new PilotAbilities(world, file);
  const sides = ['Rebel', 'Empire'].map((faction, id) => world.addPlayer(new S.Player(id, world.addTeam(new S.Team(id, faction)), { credits: 1e6 })));
  const squad = world.spawn(db.type(hero), sides[0], 0, 0, 0),
    other = world.spawn(db.type(foe), sides[1], apart, 0, 0),
    [lead] = squad.fighters,
    prey = other.fighters?.[0] || other;
  // everyone but the two flies far away and holds still
  const still = [...squad.fighters, ...(other.fighters || [other])];
  for (const [index, craft] of still.entries()) {
    craft.holdFire = true;
    Object.assign(craft, { x: 30000 + index * 500, y: 30000, z: 0 });
  }
  const place = () => {
    Object.assign(lead, { x: 0, y: 0, z: 0, heading: 0, pitch: 0 });
    Object.assign(prey, { x: apart, y: 0, z: 0 });
  };
  place();
  const run = (seconds, each = place) => {
    for (let count = Math.round(seconds / STEP); count > 0; count--) {
      each?.();
      world.update(STEP);
    }
  };
  const start = (kind, target = null) => {
      const why = useAbility(world, lead, kind, true, target);
      assert.equal(why, null, kind);
    },
    state = kind => lead.abilities.find(({ def }) => def.kind === kind);
  return { world, sides, squad, other, lead, prey, run, start, state, rules: world.pilotAbilities, place };
}
const near = (value, wanted, by, note) => assert(Math.abs(value - wanted) <= by, `${note || ''} ${value} is not near ${wanted}`);

// who has which: only the leader, in the order of the file and in place of the game's own of these kinds
{
  const { squad, rules, other } = battle();
  assert.deepEqual(squad.fighters[0].abilities.filter(({ def }) => def.skill).map(({ def }) => def.kind), ['SAFE', 'AGILE', 'HIDDEN', 'FILL', 'GRIP', 'HEAVY', 'TOGETHER', 'SWARM', 'DROIDS', 'SMOKE', 'CHARGE']);
  assert(squad.fighters.slice(1).every(craft => !craft.abilities.some(({ def }) => def.skill)));
  assert(!other.fighters.some(craft => craft.abilities.some(({ def }) => def.skill)), 'others have none');
  assert(rules.isOff({ kind: 'LUCKY_SHOT' }) && !rules.isOff({ kind: 'LUCKY_SHOT', skill: {} }) && !rules.isOff({ kind: 'TURBO' }));
  const spare = battle({ hero: 'Rebel_X-Wing_Squadron' });
  assert.equal(spare.lead.abilities[0].def.kind, 'POWER_TO_WEAPONS', 'one its game gives nothing listed has the spare one');
  const jam = file.abilities.get('STATIC');
  assert.equal(rules.namedLike(jam, { label: 'Launch Flares' }).name, 'LURES');
  assert.equal(rules.namedLike(jam, { label: 'Jam' }).name, 'STATIC');
}

// Boost: nothing fired hurts it, a crash does; it turns and flies faster; its shields fill; one at a time runs out
{
  const { lead, prey, world, start, run, state } = battle();
  start('SAFE');
  const hull = () => lead.health + lead.shield,
    before = hull();
  world.damage(lead, 10, { from: prey, proj: LASER, attacker: prey.player, x: 0, y: 0, z: 0 });
  assert.equal(hull(), before, 'no shot hurts it');
  world.damage(lead, 5, {});
  assert(hull() < before, 'a crash does');
  run(4.2);
  assert(!state('SAFE').active && state('SAFE').cooldown > 0);
  world.damage(lead, 5, { from: prey, proj: LASER, attacker: prey.player, x: 0, y: 0, z: 0 });
  assert(hull() < before - 5);
  start('AGILE');
  near(lead.mods.turn, 1.6, 0.001);
  near(lead.mods.speed, 1.5, 0.001);
  lead.shield = 0;
  start('FILL');
  run(0.2);
  assert.equal(lead.shield, lead.maxShield);
}

// Hides: out of sight until it fires or someone is near, and no lock while it is
{
  const { lead, prey, start, run, rules, state } = battle();
  start('HIDDEN');
  run(0.3);
  assert(lead.cloaked);
  const seen = battle({ apart: 80 });
  seen.start('HIDDEN');
  seen.run(0.3);
  assert(!seen.lead.cloaked, 'seen from near');
  rules.fired(lead);
  run(0.3);
  assert(!lead.cloaked && !state('HIDDEN').active && prey);
}

// Hold: slower and weaker while it is held; the pilot is told; it lets go when the user no longer faces it
{
  const { lead, prey, start, run, state, rules, place } = battle();
  assert.equal(rules.refusal(lead, state('GRIP'), null), 'Lock a target');
  lead.heading = Math.PI;
  assert.equal(rules.refusal(lead, state('GRIP'), prey), 'Aim at it');
  place();
  assert.equal(rules.refusal(lead, state('GRIP'), prey), null);
  prey.x = 5000;
  assert.equal(rules.refusal(lead, state('GRIP'), prey), 'Out of range');
  place();
  start('GRIP', prey);
  run(0.2);
  near(prey.mods.speed, 0.5, 0.001);
  near(prey.mods.turn, 0.6, 0.001);
  const threat = rules.threatTo(prey);
  assert.deepEqual([threat.warning.text, threat.warning.wayOut, threat.user], ['HELD', 'GET BEHIND IT', lead]);
  assert.equal(rules.threatTo(lead), null);
  // another page, which moves this craft itself
  const page = battle();
  page.rules.take(rules.rows(), id => (id === lead.id ? page.lead : id === prey.id ? page.prey : null), new Set([page.prey]));
  near(page.prey.mods.speed, 0.5, 0.001, 'a joined pilot feels it at home');
  assert.equal(page.rules.threatTo(page.prey).warning.text, 'HELD');
  page.rules.take([], () => null, new Set([page.prey]));
  near(page.prey.mods.speed, 1, 0.001);
  lead.heading = Math.PI;
  run(0.2, null);
  lead.heading = Math.PI;
  run(0.1, () => (lead.heading = Math.PI));
  assert(!state('GRIP').active);
  near(prey.mods.speed, 1, 0.001);
  const ship = battle({ foe: 'Star_Destroyer' });
  assert.equal(ship.rules.refusal(ship.lead, ship.state('GRIP'), ship.prey), 'Wrong target');
}

// Shot: after a moment, as hard as it says whatever the armor
{
  const { lead, prey, start, run, world } = battle();
  Object.assign(prey, { health: 500, maxHealth: 500, shield: 0 });
  start('HEAVY', prey);
  run(0.3);
  assert(!world.projectiles.some(({ from }) => from === lead));
  run(4);
  near(500 - prey.health, 90, 1);
}

// Volley: with those of its squadron who can, one after the other
{
  const { squad, prey, start, run, world, place } = battle();
  const mates = squad.fighters.slice(1);
  const all = () => {
    place();
    mates.forEach((craft, index) => Object.assign(craft, { x: 0, y: 40 + index * 30, z: 0, heading: 0, pitch: 0 }));
  };
  all();
  start('TOGETHER', prey);
  assert.equal(world.pilotAbilities.marks[0].targets.length, 3, 'the target and two helpers');
  const shooters = new Set();
  run(1, () => {
    all();
    for (const { from } of world.projectiles) shooters.add(from);
  });
  assert.equal([...shooters].filter(craft => squad.fighters.includes(craft)).length, 3);
}

// Missiles: at those ahead, so many each
{
  const { lead, prey, start, run, world, state, rules, place } = battle();
  lead.heading = Math.PI;
  assert.equal(rules.refusal(lead, state('SWARM'), null), 'No craft ahead');
  place();
  start('SWARM');
  const flown = new Set();
  run(1.2, () => {
    place();
    for (const missile of world.projectiles) if (missile.from === lead) flown.add(missile.id);
  });
  assert.equal(flown.size, 3, 'no more than three at one craft');
  assert.equal(prey.player.id, 1);
}

// Droids: they come with a missile, cut the hull, and are thrown off by flying faster than usual for a while
{
  const { prey, start, run, rules, place } = battle();
  Object.assign(prey, { health: 500, maxHealth: 500, shield: 0 });
  start('DROIDS', prey);
  assert.equal(rules.marks[0].phase, 'Fly');
  run(4);
  assert.equal(rules.marks[0].phase, 'On');
  const before = prey.health;
  run(1);
  near(before - prey.health, 4, 0.7);
  run(1.3, () => {
    place();
    prey.speed = prey.maxSpeed * 3;
  });
  assert.equal(rules.marks[0].phase, 'Gone');
  const left = prey.health;
  run(2);
  assert.equal(prey.health, left);
  assert.equal(rules.marks.length, 0);
}

// Cloud: it hangs for a while, hurts enemy craft in it, and never more than it says
{
  const { prey, start, run, rules } = battle({ apart: 30 });
  Object.assign(prey, { health: 500, maxHealth: 500, shield: 0 });
  start('SMOKE');
  run(1);
  assert(prey.health < 500);
  run(3);
  near(500 - prey.health, 12, 0.01);
  run(3);
  assert.equal(rules.marks.length, 0);
}

// Blast: after its fuse, the harder the nearer, once; those near it are told how far off it is
{
  const { lead, prey, start, run, rules, place } = battle({ apart: 200 });
  Object.assign(prey, { health: 500, maxHealth: 500, shield: 0 });
  const own = lead.health;
  start('CHARGE');
  run(0.8);
  assert.equal(prey.health, 500);
  near(rules.threatTo(prey).far, 200, 25);
  run(0.5);
  assert.equal(prey.health, 500, 'the ring is not there yet');
  run(1, place);
  near(500 - prey.health, 30, 3);
  assert.equal(lead.health, own);
  assert.equal(rules.marks.length, 0);
}

// the pilot at this page: one key, what each ability says, and a lock that does not hold on what hides
{
  const { lead, prey, world, state } = battle({ apart: 5000 });
  const said = [],
    used = [],
    shooter = { world, me: lead, ent: lead, target: null, say: text => said.push(text), sound() {}, ability: index => used.push(lead.abilities[index].def.kind), setTarget: () => (shooter.target = null) },
    pilot = new AbilityPilot(shooter, world.pilotAbilities);
  assert(pilot.hasOwn);
  pilot.press();
  assert.deepEqual(used, ['SAFE']);
  assert.equal(pilot.statusOf(state('HEAVY')).Block, 'Lock a target');
  state('SAFE').cooldown = 12;
  assert.deepEqual(pilot.statusOf(state('SAFE')), { Status: 'Waiting', Left: 12 });
  for (const each of lead.abilities) if (each.def.kind !== 'GRIP') each.cooldown = 9;
  pilot.press();
  assert.equal(said.pop(), 'Lock a target');
  shooter.target = prey;
  prey.cloaked = true;
  pilot.step();
  assert.equal(shooter.target, null);
  assert.match(said.pop(), /hidden/);
}

// computer pilots use one when a row of it holds, as often as their level says
{
  for (const [chance, uses] of [[1, true], [0, false]]) {
    const { lead, prey, world, state } = battle({ apart: -200 });
    prey.heading = 0;
    const skills = new PilotSkills({ world, choiceFor: () => null, senses: { missilesAt: () => 0, near() {} } });
    skills.consider({ craft: lead, level: { Ability_Chance: chance }, now: 1, target: null, behind: prey, share: 1 });
    assert.equal(state('AGILE').active, uses, `with a chance of ${chance}`);
  }
}

// ---- made sounds ----
const sounds = readMadeSounds(`<Made_Sounds>
  <Made_Sound Name="Test_Whoosh" Seconds="0.5" Volume="70" Distance="250" Most="2"><Tone Shape="Hiss" Pitch="900" Pitch_To="200" Fall="0.1" /><Tone Pitch="200" Pitch_To="50" Falling="3" Level="0.4" Tremble="9" /></Made_Sound>
  <Made_Sound Name="Test_Beeps" Seconds="0.4"><Tone Shape="Square" Pitch="600" Repeat="3" Every="0.1" Fall="0.02" Pitch_Each="100" /></Made_Sound>
  <Made_Sound Name="Empty" />
</Made_Sounds>`);
assert.deepEqual(sounds.map(({ name }) => name), ['TEST_WHOOSH', 'TEST_BEEPS']);
for (const sound of sounds) {
  const maker = soundMaker(sound, 8000),
    again = soundMaker(sound, 8000);
  assert(maker.next());
  while (!again.next(100));
  assert.deepEqual(maker.samples, again.samples, 'a part at a time is the same as at once');
  assert(maker.samples.every(sample => Number.isFinite(sample) && Math.abs(sample) <= 1));
  assert(Math.max(...maker.samples) > 0.05, 'and it is heard');
  assert(Math.abs(maker.samples.at(-1)) < 0.01, 'and ends without a click');
}
{
  const audio = { madeSounds: null, ctx: { createBuffer: (channels, length) => ({ data: new Float32Array(length), getChannelData() { return this.data; } }) } },
    made = new MadeSounds(sounds, audio);
  assert(db.sfx.has('TEST_WHOOSH') && audio.madeSounds === made);
  const [name] = db.sfx.get('TEST_WHOOSH').list('Samples');
  assert.equal(made.buffer(name), made.buffer(name), 'worked out once');
  assert.equal(made.buffer('some.wav'), null);
  made.dispose();
  assert(!db.sfx.has('TEST_WHOOSH') && !audio.madeSounds);
}

// ---- how they look ----
{
  const brush = new Proxy({ createImageData: (wide, high) => ({ data: new Uint8ClampedArray(wide * high * 4) }) }, { get: (own, name) => own[name] || (() => ({ addColorStop() {} })), set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => brush }) };
  const { AbilityLooks, LOOK_KINDS } = await import('../public/js/game/abilitylooks.js');
  const rows = LOOK_KINDS.map(kind => `<Look Kind="${kind}" On="${kind === 'BRACKETS' ? 'Target' : 'User'}" Size="3" Count="4" Seconds="5" Dark="0.4" Second_Color="1 0 0" />`).join('');
  const shown = readPilotAbilities(`<Pilot_Abilities>
    <Ability Name="All" Act="Hold" Seconds="4" Range="1000" Cone="180">${rows}<Look Kind="Glow" Seen_By="Pilot" Size="2" /><Look Kind="Shake" Size="3000" /><Look Kind="Unknown" /></Ability>
    <Ability Name="Quiet" Act="Boost" Hides="Yes" Seen_Within="1"><Look Kind="Ring" /><Look Kind="Glow" Seen_By="Enemy" /></Ability>
    <Heroes><Hero Types="${HERO}" Abilities="All Quiet" /></Heroes></Pilot_Abilities>`);
  const scene = battle(),
    { world, lead, prey, run } = scene;
  world.pilotAbilities = new PilotAbilities(world, shown);
  world.pilotAbilities.equip(scene.squad);
  world.viewer = scene.sides[0];
  const lines = [],
    glows = [],
    check = list => (...numbers) => {
      assert(numbers.every(Number.isFinite), `not a number: ${numbers}`);
      list.push(numbers);
    },
    effects = { eye: { x: 200, y: -400, z: 120 }, flown: lead, shooter: { cam: { shake: 0 }, liking: { flashes: 1 }, game: { audio: { hush() {} } } }, renderer: { scene: new THREE.Scene(), sprites: { add: check(glows) } } },
    looks = new AbilityLooks(effects);
  looks.lines.add = check(lines);
  const frame = () => {
    lines.length = glows.length = 0;
    looks.draw(world, STEP);
  };
  frame();
  assert.equal(lines.length + glows.length, 0, 'nothing while nothing is on');
  assert.equal(useAbility(world, lead, 'ALL', true, prey), null);
  run(1, () => (scene.place(), frame()));
  assert(lines.length > 50 && lines.length < 5000 && glows.length > 5, `${lines.length} lines and ${glows.length} glows`);
  assert(effects.shooter.cam.shake > 0);
  useAbility(world, lead, 'ALL', false);
  run(3, () => (scene.place(), frame()));
  assert.equal(lines.length + glows.length + looks.shows.size, 0, 'and nothing once it is over');
  useAbility(world, lead, 'QUIET', true);
  run(0.5, () => (scene.place(), frame()));
  assert(lead.cloaked && lines.length > 0 && !glows.length);
  world.viewer = scene.sides[1];
  frame();
  assert(!lines.length && glows.length, 'an enemy only sees what gives it away');
  looks.dispose();
  assert.equal(effects.renderer.scene.children.length, 0);
}

// ---- a mode that draws no looks says so ----
{
  const { SpaceShooter } = await import('../public/js/game/spaceshooter.js'),
    { warn } = console,
    told = [];
  console.warn = text => told.push(text);
  const load = text =>
    SpaceShooter.prototype.loadHeroSkills.call({
      world: { pilotAbilities: new PilotAbilities({}, readPilotAbilities(text)) },
      game: { setup: {} }
    });
  await load('<Pilot_Abilities><Ability Name="Plain" Act="Boost" /></Pilot_Abilities>');
  assert.deepEqual(told, []);
  await load('<Pilot_Abilities><Ability Name="Shown" Act="Boost"><Look Kind="Glow" /></Ability></Pilot_Abilities>');
  console.warn = warn;
  assert(/<Battle_Effects>/.test(told.join()), told.join());
}
console.log('ok');
process.exit(0);
