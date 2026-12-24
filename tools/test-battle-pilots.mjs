// Strategy battles in space whose fighters and bombers fly as the pilots of a mode do (<Computer_Pilots> and <Craft_Hit_Size>
// in <Battle_Rules>): nothing without the rules, levels by difficulty, craft that shake off who is behind them, and a battle that
// goes the same way twice.
//   node tools/test-battle-pilots.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const PILOTS = `<Computer_Pilots>
  <Level Name="Easy"><Reaction>2</Reaction></Level>
  <Level Name="Normal"><Reaction>0.6</Reaction></Level>
  <Level Name="Hard"><Reaction>0.1</Reaction><Judgement>1</Judgement></Level>
</Computer_Pilots>`;
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (/PILOTS/i.test(path)) return new Response(PILOTS);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { parseXML } = await import('../public/js/xml.js');
const S = await import('../public/js/game/sim.js');
const { seedSim, simRandomState } = await import('../public/js/game/simrandom.js');
const { readBattleRules, combinedRules } = await import('../public/js/game/battlerules.js');
const { addBattlePilots } = await import('../public/js/game/battlepilots.js');

const rulesOf = text => combinedRules([{ rules: readBattleRules(parseXML(`<Battle_Rules>${text}</Battle_Rules>`).child('Battle_Rules')), settings: {} }]);
assert.deepEqual(rulesOf('<Computer_Pilots Levels="My_Pilots" /><Craft_Hit_Size Least="16" Share="1.05" />'), { computerPilots: 'My_Pilots', craftHits: { least: 16, share: 1.05 } });
assert.deepEqual(rulesOf('<Craft_Hit_Size />'), { craftHits: { least: 10, share: 0.55 } });

const nothing = new Proxy(function () {}, { get: (target, name) => (name === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined, set: () => true });
const mapName = [...archive.index.keys()].find(name => /\\MAPS\\[^\\]*SPACE[^\\]*\.TED$/.test(name));
const map = await loadMap(mapName.split('\\').pop());
const squadronOf = faction => [...db.types.values()].find(type => S.isSquadronType(type) && type.str('Affiliation').toUpperCase().split(/[,\s]+/).includes(faction) && type.num('Build_Cost_Credits', 0) > 0 && type.list('Squadron_Units').length > 2);
const types = ['EMPIRE', 'REBEL'].map(squadronOf);
const names = new Set(),
  seen = new Set();
for (const type of types) S.modelsForType(type, null, names, seen);
await preloadModels([...names].filter(Boolean));

async function build(battleRules, { difficulties = ['hard', 'easy'], human = false } = {}) {
  S.resetEntityIds();
  seedSim(11);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map, battleRules });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.skirmish = true;
  world.fog = false;
  ['Empire', 'Rebel'].forEach((faction, side) => {
    const player = world.addPlayer(new S.Player(side, world.addTeam(new S.Team(side, faction)), { human: human && !side, credits: 0, color: new THREE.Color(0xffffff) }));
    player.difficulty = difficulties[side];
    for (const place of [-1, 1]) world.spawn(types[side], player, side ? 900 : -900, 1500 + place * 300, side ? Math.PI : 0);
  });
  await addBattlePilots(world);
  const [one, two, three, four] = world.squads;
  for (const [squad, target] of [[one, three], [two, four], [three, one], [four, two]]) squad.setOrder({ kind: 'attack', target, now: true });
  return world;
}
const run = (world, seconds) => {
  for (let i = 0; i < seconds * 30; i++) {
    world.updateBegin(1 / 30);
    world.updateSome(Infinity);
    world.updateEnd();
  }
};
const summary = world => JSON.stringify([world.units.map(({ id, x, y, z, health, shield }) => [id, x, y, z, health, shield]), simRandomState()]);
const reaction = (world, craft) => world.battlePilots.levelOf(craft)?.Reaction;

// ---- off ----
const plain = await build(null);
assert.equal(plain.battlePilots, null);
assert(!plain.evade && !Object.hasOwn(plain, 'launch') && !Object.hasOwn(plain, 'damage'));

// ---- levels ----
const rules = rulesOf('<Computer_Pilots Levels="My_Pilots" />'),
  world = await build(rules);
const [hard, , easy] = world.squads;
assert.equal(reaction(world, hard.fighters[0]), 0.1);
assert.equal(reaction(world, easy.fighters[0]), 2);
hard.noAI = true;
assert.equal(reaction(world, hard.fighters[0]), undefined, 'a script has it');
assert.equal(world.evade(hard.fighters[0], 100), null);
hard.noAI = false;
const people = await build(rules, { difficulties: [undefined, 'medium'], human: true });
assert.equal(reaction(people, people.squads[0].fighters[0]), 0.6, 'as good as the computer player');

// ---- a fight ----
let steered = 0,
  hits = 0;
const { evade, damage } = world;
world.damage = (...hit) => {
  hits++;
  return damage.call(world, ...hit);
};
world.evade = (craft, top) => {
  const order = evade(craft, top);
  if (order) steered++;
  return order;
};
run(world, 60);
const left = world.units.filter(unit => unit.isFighter && !unit.dead);
assert(steered > 100, `steered ${steered} times`);
assert(hits > 50, `${hits} hits`);
assert(left.every(craft => [craft.x, craft.y, craft.z].every(Number.isFinite)));

// ---- the same twice ----
const outcomes = [];
for (let time = 0; time < 2; time++) {
  const battle = await build(rules);
  run(battle, 25);
  outcomes.push(summary(battle));
}
assert.equal(outcomes[0], outcomes[1]);

// ---- how large they are to a shot ----
const usual = plain.units.find(unit => unit.isFighter).hitRadius,
  larger = (await build(rulesOf('<Craft_Hit_Size Least="16" Share="1.05" />'))).units.find(unit => unit.isFighter).hitRadius;
assert(usual >= 10 && larger >= 16 && larger > usual, `${usual} and ${larger}`);
console.log(`battle pilots: ok (${hits} hits in a minute, ${usual.toFixed(1)} and ${larger.toFixed(1)} units)`);
process.exit(0);
