// A saved space battle keeps every ship's abilities: what is on, how long it has left, what it is aimed at and what is
// recharging. The ships a map places are written apart from the rest (battle.map, not battle.entities) and must keep
// the same. Runs on made-up types, with no game files.
import assert from 'node:assert/strict';

const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
globalThis.fetch = async () => new Response(null, { status: 404 });

const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, ObjType } = await import('../public/js/gamedata.js');
const { parseXML } = await import('../public/js/xml.js');
const { World, Team, Player } = await import('../public/js/game/sim.js');
const { useAbility } = await import('../public/js/game/abilities.js');
const { snapshot, restore } = await import('../public/js/game/savegame.js');

function define(xml) {
  const node = parseXML(xml).children[0],
    type = new ObjType(node.tag, node.attrs.Name);
  for (const child of node.children) {
    const key = child.tag.toLowerCase(),
      into = child.children.length ? type.subs : type.props;
    if (!into.has(key)) into.set(key, []);
    into.get(key).push(child.children.length ? child : child.text.trim());
  }
  return type;
}
const add = xml => {
  const type = define(xml);
  db.types.set(type.name.toUpperCase(), type);
  return type;
};

db.constants = define('<GameConstants Name="Constants"></GameConstants>');
for (const name of ['Neutral', 'Empire', 'Rebel']) db.factions.set(name.toUpperCase(), define(`<Faction Name="${name}"></Faction>`));

const ability = (type, rest = '') => `<Unit_Ability><Type>${type}</Type>${rest}</Unit_Ability>`,
  body = `<Space_Model_Name></Space_Model_Name><Tactical_Health>1000</Tactical_Health><Shield_Points>500</Shield_Points>
    <Max_Speed>2</Max_Speed><SpaceBehavior>SIMPLE_SPACE_LOCOMOTOR, SELECTABLE</SpaceBehavior>`,
  mod = (name, value) => `<Mod_Multiplier>${name}, ${value}</Mod_Multiplier>`;
add('<Particle Name="Jammer_Field"><Space_Model_Name>P_JAMMER.ALO</Space_Model_Name></Particle>');
const abilities = `<Unit_Abilities_Data SubObjectList="Yes">
  ${ability('INTERDICT', '<Recharge_Seconds>10</Recharge_Seconds>')}
  ${ability('MISSILE_SHIELD', '<Recharge_Seconds>5</Recharge_Seconds><Particle_Effect>Jammer_Field</Particle_Effect>')}
  ${ability('DEFEND', `<Expiration_Seconds>20</Expiration_Seconds><Recharge_Seconds>60</Recharge_Seconds>${mod('TAKE_DAMAGE_MULTIPLIER', 0.5)}`)}
  ${ability('TURBO', `<Expiration_Seconds>15</Expiration_Seconds><Recharge_Seconds>40</Recharge_Seconds>${mod('SPEED_MULTIPLIER', 2)}`)}
  ${ability('LEECH_SHIELDS', '<GUI_Activated_Ability_Name>Leech</GUI_Activated_Ability_Name><Recharge_Seconds>30</Recharge_Seconds>')}
  ${ability('BARRAGE', '<Expiration_Seconds>12</Expiration_Seconds><Recharge_Seconds>30</Recharge_Seconds>')}
  ${ability('SENSOR_JAMMING', '<Expiration_Seconds>30</Expiration_Seconds><Supports_Autofire>Yes</Supports_Autofire>')}
  ${ability('SPREAD_OUT', `<Active_By_Default>Yes</Active_By_Default>${mod('WEAPON_DELAY_MULTIPLIER', 0.5)}`)}
</Unit_Abilities_Data>
<Abilities SubObjectList="Yes"><Leech_Shields_Attack_Ability Name="Leech">
  <Activation_Max_Range>2000</Activation_Max_Range><Duration_In_Secs>25</Duration_In_Secs>
</Leech_Shields_Attack_Ability></Abilities>`;
const cruiser = add(`<SpaceUnit Name="Test_Cruiser">${body}${abilities}</SpaceUnit>`),
  target = add(`<SpaceUnit Name="Test_Target">${body}</SpaceUnit>`);

const map = { playMin: [-5000, -5000], playMax: [5000, 5000], objects: [], planet: 'Test', environments: [], fields: [] };
const setup = {
  mapFile: 'TEST.TED',
  credits: 0,
  popCap: 0,
  fog: false,
  teamFactions: ['Empire', 'Rebel'],
  players: [
    { human: true, team: 0 },
    { human: false, team: 1 }
  ]
};
const MAP_SHIP = 7;

// A battle as it stands before the save is put back: its sides and the ships the map places.
function battle() {
  const shown = [],
    world = new World({
      scene: new THREE.Scene(),
      fx: new Proxy({}, { get: (t, k) => (k === 'abilityFx' ? (u, i, file) => shown.push([u, file]) : nothing) }),
      audio: nothing,
      map
    });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.fog = false;
  const [empire, rebel] = setup.teamFactions.map((faction, i) =>
    world.addPlayer(new Player(i, world.addTeam(new Team(i, faction)), { human: i === 0, color: new THREE.Color(1, 1, 1) }))
  );
  world.viewer = empire;
  const placed = world.spawn(cruiser, empire, 0, 0, 0);
  placed.mapIndex = MAP_SHIP;
  const rig = { x: 0, y: 0, dist: 1000, yaw: 0, pitch: 0 },
    game = { world, map, setup, speed: 1, human: empire, renderer: { rig }, ui: { groups: new Map(), selection: [] } };
  return { world, game, empire, rebel, placed, shown };
}
const step = (world, seconds) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) world.update(1 / 30);
};
const of = (ship, kind) => ship.abilities.find(a => a.def.kind === kind);
const near = (a, b, what) => assert(Math.abs(a - b) < 0.002, `${what}: ${a} is not ${b}`);
const json = value => JSON.parse(JSON.stringify(value));

const before = battle(),
  fleet = before.world.spawn(cruiser, before.empire, 0, 900, 0),
  enemy = before.world.spawn(target, before.rebel, 200, 400, 0);
const ships = { 'map ship': before.placed, 'fleet ship': fleet };
step(before.world, 0.1);
for (const [name, ship] of Object.entries(ships)) {
  const use = (kind, on = true, at = null) => assert.equal(useAbility(before.world, ship, kind, on, at), null, `${name} ${kind}`);
  assert(of(ship, 'SPREAD_OUT').active, 'an ability active by default starts by itself');
  use('SPREAD_OUT', false);
  use('INTERDICT');
  use('MISSILE_SHIELD');
  use('DEFEND');
  use('TURBO');
  use('LEECH_SHIELDS', true, enemy);
  use('BARRAGE', true, { x: ship.x + 100, y: ship.y + 50 });
  of(ship, 'SENSOR_JAMMING').auto = false;
}
step(before.world, 3);
for (const ship of Object.values(ships)) useAbility(before.world, ship, 'TURBO', false);
step(before.world, 2);
assert.equal(before.world.interdictors.length, 2, 'both gravity wells hold before the save');
for (const ship of Object.values(ships))
  assert.deepEqual(
    ship.abilities.filter(a => a.active).map(a => a.def.kind),
    ['INTERDICT', 'MISSILE_SHIELD', 'DEFEND', 'LEECH_SHIELDS', 'BARRAGE']
  );

const save = json(snapshot(before.game, 'test'));
assert.equal(save.battle.entities.length, 2, 'the fleet ship and the enemy are listed');
assert(save.battle.map[MAP_SHIP].ab, 'the map ship carries its abilities');

// the ships of a loaded battle, in the order of `ships`
const loadedShips = world => [
  world.units.find(u => u.mapIndex === MAP_SHIP),
  world.units.find(u => u.type === cruiser && u.mapIndex === undefined)
];

{
  const after = battle(),
    { missing } = restore(after.game, json(save));
  assert.deepEqual(missing, []);
  const loaded = loadedShips(after.world);
  Object.entries(ships).forEach(([name, ship], i) => {
    const back = loaded[i];
    for (const st of ship.abilities) {
      const kind = `${name} ${st.def.kind}`,
        now = of(back, st.def.kind);
      assert.equal(now.active, st.active, `${kind} on or off`);
      assert.equal(now.auto, st.auto, `${kind} autofire`);
      near(now.cooldown, Math.max(0, st.cooldown), `${kind} recharge left`);
      if (st.active && st.def.duration > 0) near(now.timer, st.timer, `${kind} time left`);
      if (st.cooldown > 0) near(now.span, st.span, `${kind} recharge length`);
    }
    near(of(back, 'DEFEND').timer, 15, `${name}: the boost goes on, it does not start again`);
    near(of(back, 'TURBO').cooldown, 38, `${name}: recharging`);
    assert.deepEqual(back.mods, ship.mods, `${name}: the same boosts apply`);
    assert.equal(of(back, 'LEECH_SHIELDS').data.target.type, target, `${name}: still aimed at the enemy`);
    near(of(back, 'BARRAGE').data.target.x, ship.x + 100, `${name}: still aimed at the same place`);
  });
  assert.deepEqual(
    after.shown.map(([u, file]) => [loaded.indexOf(u), file]).sort(),
    [
      [0, 'P_JAMMER.ALO'],
      [1, 'P_JAMMER.ALO']
    ],
    'each ship shows the effect of its running ability once'
  );
  // The page and the battle thread both load the save, so writing it again must change nothing.
  const again = json(snapshot(after.game, 'test'));
  assert.deepEqual(again.battle.map[MAP_SHIP].ab, save.battle.map[MAP_SHIP].ab);
  assert.deepEqual(
    again.battle.entities.map(e => e.ab),
    save.battle.entities.map(e => e.ab)
  );
  step(after.world, 1);
  assert.equal(after.world.interdictors.length, 2, 'both gravity wells hold after the load');
  for (const ship of loaded) assert(!of(ship, 'SPREAD_OUT').active, 'an ability switched off stays off');
  step(after.world, 14.5);
  for (const ship of loaded) assert(!of(ship, 'DEFEND').active, 'the boost ends when it would have');
}

// A target that is gone from the save ends the ability aimed at it.
{
  const cut = json(save),
    after = battle();
  for (const o of [cut.battle.map[MAP_SHIP], ...cut.battle.entities]) for (const a of o.ab || []) delete a.target;
  restore(after.game, cut);
  for (const ship of loadedShips(after.world)) {
    assert(!of(ship, 'LEECH_SHIELDS').active);
    assert.equal(of(ship, 'LEECH_SHIELDS').cooldown, 30);
  }
  step(after.world, 0.5);
}

// Saves from before: nothing at all for the map ship, and only kind, on, recharge and autofire for the others.
{
  const old = json(save),
    after = battle();
  delete old.battle.map[MAP_SHIP].ab;
  for (const e of old.battle.entities)
    if (e.ab) e.ab = e.ab.map(({ kind, active, cooldown, auto }) => ({ kind, active, cooldown, ...(auto === undefined ? {} : { auto }) }));
  assert.deepEqual(restore(after.game, old).missing, []);
  const [placed, other] = loadedShips(after.world);
  assert(!of(placed, 'INTERDICT').active);
  assert(of(other, 'INTERDICT').active, 'a switched-on ability still comes back');
  near(of(other, 'TURBO').cooldown, 38, 'so does a recharge');
  assert(!of(other, 'DEFEND').active, 'a timed ability with no time written comes back ready');
  assert.equal(of(other, 'DEFEND').cooldown, 0);
  step(after.world, 0.5);
  assert.equal(after.world.interdictors.length, 1);
}

console.log('PASS: map-placed and fleet ships keep active abilities, time left, targets and recharges across a save');
process.exit(0);
