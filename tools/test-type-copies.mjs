// What a mode of a mod can change about its battles before they start: their skies (mapskies.js), which objects of the map are there and how low its
// planets are (mapobjects.js), and types it copies (typecopies.js) with abilities of its own.
import assert from 'node:assert/strict';
import { parseXML } from '../public/js/xml.js';
import { db, ObjType } from '../public/js/gamedata.js';
import { MapObjects, readMapObjects } from '../public/js/game/mapobjects.js';
import { changeSkies, dimSky, readSkies } from '../public/js/game/mapskies.js';
import { readTypeCopies } from '../public/js/game/typecopies.js';
import { isMade, useMadeTypes } from '../public/js/game/madetypes.js';
import { parseAbilities, useAbility } from '../public/js/game/abilities.js';
import { pilotName } from '../public/js/game/abilitytext.js';
import { ModeHost } from '../public/js/game/modehost.js';

// ---- the skies ----
{
  assert.equal(readSkies(undefined), null);
  assert.equal(readSkies(parseXML('<Skies />').child('Skies')), null);
  const rows = readSkies(parseXML('<Skies><Sky Type="Red_Sky" Brightness="0.5" /><Sky Type="Not_Here" /><Sky Type="Blue_Sky" /></Skies>').child('Skies')),
    skies = new Map(['Red_Sky', 'Blue_Sky', 'Old_Sky', 'Stars'].map(name => [name, { name, has: () => true }])),
    { type } = db;
  db.type = name => skies.get(name);
  const mapNamed = (file, first = 'Old_Sky') => {
    const environment = { name: 'Day', skydomes: [skies.get(first), skies.get('Stars')] };
    return { file, environment, environments: [{ name: 'Night', skydomes: [] }, environment] };
  };
  const seen = new Set();
  for (const file of ['A.TED', 'B.TED', 'C.TED', 'D.TED']) {
    const [map, same] = [mapNamed(file), mapNamed(file)];
    changeSkies(map, rows);
    changeSkies(same, rows);
    const [sky, stars] = map.environment.skydomes;
    assert(['Red_Sky', 'Blue_Sky'].includes(sky.name) && stars.name === 'Stars');
    assert.equal(same.environment.skydomes[0], sky, 'every player sees the same one');
    assert.equal(map.environments[1], map.environment);
    assert.deepEqual(map.environment.skyBrightness, { sky, brightness: sky.name === 'Red_Sky' ? 0.5 : 1 });
    seen.add(sky.name);
  }
  assert.equal(seen.size, 2, 'and not every map has the same');
  const own = mapNamed('A.TED', 'Blue_Sky'),
    { environment } = own;
  changeSkies(own, rows);
  assert.equal(own.environment, environment, 'a map that has one of them keeps it');
  const land = { ...mapNamed('A.TED'), ground: {} },
    before = land.environment;
  changeSkies(land, rows);
  assert.equal(land.environment, before);
  const shade = () => ({
      value: {
        by: 1,
        multiplyScalar(by) {
          this.by *= by;
        }
      }
    }),
    cloud = { userData: {}, uniforms: { diffuse: shade() } },
    sun = { userData: { additive: true }, uniforms: { diffuse: shade() } };
  for (const material of [cloud, sun]) dimSky(material, 0.5);
  assert.deepEqual([cloud.uniforms.diffuse.value.by, sun.uniforms.diffuse.value.by], [0.5, 1]);
  db.type = type;
}

// ---- the objects of the map ----
assert.equal(readMapObjects(undefined), null);
const rulesOf = text => readMapObjects(parseXML(text).child('Map_Objects'));
const placed = (tags, { z = 0, scale = 1, name = 'Thing', layer = 0, behaviors = [] } = {}) => ({
  type: { name, bool: tag => tags.includes(tag), str: () => '', num: (tag, usual) => (tag === 'Layer_Z_Adjust' ? layer : usual), behaviors: () => new Set(behaviors) },
  pos: [0, 0, z],
  scale
});
const sizes = objects => {
  objects.sizeOf = type => (type.name === 'Planet' ? 60000 : type.name === 'Moon' ? 900 : 0);
  return objects;
};
const chosen = sizes(new MapObjects(rulesOf('<Map_Objects Scenery="Show_Scenery" Asteroids="Show_Rocks" Nebulae="No" Background_Drop="6000" />'), { Show_Scenery: false, Show_Rocks: true }));
const moon = placed(['In_Background'], { name: 'Moon', z: -500 }),
  planet = placed(['In_Background'], { name: 'Planet', z: 200, layer: -4000 });
assert.equal(chosen.hides(moon), true);
assert.equal(chosen.hides(planet), false, 'the planet stays');
assert.equal(chosen.hides(placed(['In_Background'], { name: 'Moon', scale: 30 })), false, 'and so does what is as large as one');
assert.equal(chosen.hides(placed(['Is_Asteroid_Field'])), false);
assert.equal(chosen.hides(placed(['Is_Ion_Storm'])), true);
assert.equal(chosen.hides(placed([])), false, 'a kind nobody named is there');
assert.equal(sizes(new MapObjects(rulesOf('<Map_Objects Structures="No" />'))).hides(placed(['Is_Marker'])), false);
assert.equal(chosen.kindOf(placed([], { behaviors: ['DUMMY_TACTICAL_SUPER_WEAPON_TARGET'] })), null);
assert.deepEqual([chosen.dropOf(planet), chosen.dropOf(placed(['In_Background'], { z: 10 })), chosen.dropOf(placed([], { z: -500 }))], [6000, 0, 0]);
assert.equal(new MapObjects(rulesOf('<Map_Objects />')).hides(moon), false);

// ---- copies of types ----
const squadron = new ObjType('Squadron', 'Dart_Squadron');
squadron.props.set('squadron_units', ['Dart, Dart, Sting']);
squadron.props.set('text_id', ['TEXT_DART']);
db.addType(squadron);
const text = `<Type_Copies>
  <Type_Copy Name="Dart_Aces" Of="Dart_Squadron" Text="Six's darts" Lead="Sting" Craft="5">
    <Icon_Name>DART.TGA</Icon_Name>
    <Unit_Abilities_Data SubObjectList="Yes">
      <Unit_Ability Own_Name="Overshield" Own_Text="Shields at once"><Type>DEFEND</Type><Expiration_Seconds>6</Expiration_Seconds><Recharge_Seconds>75</Recharge_Seconds><Shield_Fill>0.5</Shield_Fill><Shield_Refill_Per_Second>0.1</Shield_Refill_Per_Second></Unit_Ability>
      <Unit_Ability Own_Name="Medusa Missiles"><Type>MISSILE_CLUSTER</Type><Recharge_Seconds>60</Recharge_Seconds><Projectile>Dart_Missile</Projectile><Missiles>8</Missiles><Most_Targets>2</Most_Targets><Missiles_Each>2</Missiles_Each><Effective_Radius>1000</Effective_Radius><Cone>40</Cone><Seconds_Between>0.1</Seconds_Between><Damage_To_Craft>14</Damage_To_Craft></Unit_Ability>
    </Unit_Abilities_Data>
  </Type_Copy>
  <Type_Copy Name="Nobody" Of="Unknown_Squadron" />
  <Type_Copy Name="Dart_Squadron" Of="Dart_Squadron" />
</Type_Copies>`;
const copies = readTypeCopies(text);
assert.deepEqual(copies.map(copy => copy.name), ['Dart_Aces'], 'no copy of an unknown type, and none in place of a type');
useMadeTypes(JSON.parse(JSON.stringify(copies)));
const aces = db.type('Dart_Aces');
assert(isMade(aces));
assert.deepEqual(aces.list('Squadron_Units'), ['Sting', 'Dart', 'Dart', 'Dart', 'Dart']);
assert.equal(aces.str('Icon_Name'), 'DART.TGA');
assert.equal(db.t(aces.str('Text_ID')), "Six's darts");
assert.deepEqual(squadron.list('Squadron_Units'), ['Dart', 'Dart', 'Sting'], 'the type itself stays as it is');
useMadeTypes(readTypeCopies(text));
assert.equal(db.type('Dart_Aces'), aces, 'the next battle of the mode has the same ones');

// ---- abilities with a name of their own ----
const [shield, missiles] = parseAbilities(aces);
assert.deepEqual([pilotName(shield), shield.description, pilotName(missiles)], ['Overshield', 'Shields at once', 'Medusa Missiles']);
assert.equal(pilotName({ kind: 'POWER_TO_WEAPONS' }), 'Power to weapons');

const teams = [{}, {}],
  fighterAt = (x, y, team) => ({ x, y, z: 0, heading: 0, pitch: 0, isFighter: true, type: aces, player: { id: team, team: teams[team] }, statuses: [], mods: {}, abilities: [], shield: 10, maxShield: 100, world: null });
const mine = fighterAt(0, 0, 0);
mine.numbers = { Missile_Damage: 100, Missile_Damage_To_Craft: 50 };
mine.abilities = [shield, missiles].map(def => ({ def, active: false, timer: 0, cooldown: 0, data: null }));
const near = fighterAt(500, 0, 1),
  far = fighterAt(900, 100, 1),
  shots = [];
const world = {
  time: 0, audio: { play() {} }, fx: {}, projectiles: [], jammed: () => false, marketOf: () => null, onEvent() {},
  units: [mine, fighterAt(300, 0, 0), far, near, fighterAt(-300, 0, 1), fighterAt(0, 400, 1), fighterAt(5000, 0, 1)],
  delayed: (seconds, x, y, z, run) => run(),
  launch: (shot, from, target, hardpoint, x, y, z, damageType, spread, options) => shots.push({ shot, target, options })
};
db.addType(new ObjType('Projectile', 'Dart_Missile'));
assert.equal(useAbility(world, mine, 'DEFEND', true), null);
assert.equal(mine.shield, 60);
assert.equal(useAbility(world, mine, 'MISSILE_CLUSTER', true), null);
assert.deepEqual(shots.map(({ target }) => target), [near, far, near, far], 'two each at the two nearest ahead');
assert(shots.every(({ shot, options }) => shot.name === 'Dart_Missile' && options.damage === 28 && options.aimed.x > 0.9), 'halved again by the numbers of the craft');

// ---- what a script is told of the craft and hardpoints of a battle ----
const told = [],
  gunner = { id: 7 },
  victim = { isFighter: true, dead: true, squad: { type: db.type('Dart_Aces'), fighters: [{ dead: false }] } },
  teller = Object.assign(Object.create(ModeHost.prototype), {
    scripts: {
      wrap: thing => thing,
      player: player => player,
      game: { spaceShooter: { lastBy: new Map([[victim, gunner]]), personIn: unit => (unit === victim ? 3 : undefined) } },
      world: { controlRules: { craft: { membersOf: () => Array(4).fill('Dart') } } }
    },
    tell: (name, ...args) => told.push([name, ...args])
  });
teller.onEvent('killed', { unit: victim, killer: 'Six' });
teller.onEvent('hardpointLost', { unit: 'Frigate', by: gunner });
assert.deepEqual(
  told,
  [
    ['On_Craft_Killed', victim, 'Six', 4, gunner, 3],
    ['On_Hardpoint_Destroyed', 'Frigate', gunner]
  ],
  'each craft by itself, with the size the mode gave its squadron and the person who flew it'
);

useMadeTypes([]);
assert.equal(db.type('Dart_Aces'), undefined, 'the next battle without the mode has none');
console.log('type copies ok');
