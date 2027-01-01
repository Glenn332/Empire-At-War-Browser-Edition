// Slips in the rows of <Battle_Effects>, and battles with none or very many craft (battleeffects.js and what draws it): a tag
// alone has values of its own, a wrong value counts as left out, one that is far too large is cut to what can be drawn, and
// no number that is not one reaches a shader. A battle left and begun again leaves nothing in the scene.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CraftBlasts } from '../public/js/game/craftblasts.js';
import { EffectCards } from '../public/js/game/effectcards.js';
import { EngineFlames } from '../public/js/game/engineflames.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { HullMarks } from '../public/js/game/hullmarks.js';
import { hangOn, nozzlesNow } from '../public/js/game/movingnozzles.js';
import { addPortals, portalOf, portalRowOf } from '../public/js/game/portalrules.js';
import { PortalView } from '../public/js/game/portalview.js';
import { EngineWake, washBy } from '../public/js/game/enginewake.js';
import { WaterWake } from '../public/js/game/waterwake.js';
import { WingVapor } from '../public/js/game/wingvapor.js';

const effectsOf = rows =>
  readGameModes(
    `<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Battle_Effects>${rows}</Battle_Effects></Game_Mode></Game_Modes>`
  )[0].battleEffects;

// ---- the rows ----
// each tag with its attributes, and a row in it with its own
const TAGS = {
  Broken_Craft: ['Pieces Seconds Fire Wings'],
  Craft_Blasts: ['Color Cool_Color Smoke_Color Sparks Arc_Color Seconds Blasts', 'Craft', 'Types'],
  Engine_Flames: ['Color Length Boost_Length Glow Boost_Glow Idle Fire', 'Craft', 'Types'],
  Hull_Marks: ['', 'Hull_Mark', 'Shots', 'Size Color Seconds'],
  Portals: ['', 'Portal', 'Factions', 'Color Rim Deep_Color'],
  Wing_Vapor: ['Seconds Color']
};
const FILES = ['fire']; // what is read as the name of a file, where any word may stand
const SLIPS = ['', 'word', '-5', '-1 -2 -3', '1e999', '1000000000', '1e9 1e9 1e9', '0 0', 'NaN', '&lt;b&gt;'];
const MOST = 1000;

// every number in what was read, however deep
function numbersIn(value, found = []) {
  if (typeof value === 'number') found.push(value);
  else if (value && typeof value === 'object') Object.values(value).forEach(part => numbersIn(part, found));
  return found;
}
const withoutFiles = read => JSON.parse(JSON.stringify(read, (name, value) => (FILES.includes(name) ? undefined : value)));
const written = (names, value) =>
  names
    .split(' ')
    .filter(Boolean)
    .map(name => `${name}="${value}"`)
    .join(' ');
function rowsOf(tag, value) {
  const [own, row, scope, more = own] = TAGS[tag];
  return `<${tag} ${written(own, value)}>${row ? `<${row} ${scope}="*" ${written(more, value)} />` : ''}</${tag}>`;
}
for (const tag of Object.keys(TAGS)) {
  const alone = effectsOf(`<${tag} />`)[tag];
  assert(alone && numbersIn(alone).every(Number.isFinite), `<${tag} /> alone`);
  assert.deepEqual(effectsOf(`<${tag} /><${tag} />`)[tag], alone, `<${tag}> twice`);
  const [, row] = TAGS[tag];
  if (row) assert(effectsOf(`<${tag}><${row} /></${tag}>`)[tag], `<${row} /> alone`);
  for (const slip of SLIPS) {
    const read = effectsOf(rowsOf(tag, slip))[tag];
    for (const value of numbersIn(read)) assert(value >= 0 && value <= MOST, `<${tag}> with "${slip}": ${value}`);
  }
  // (a value that is no number, and one left out, are the same)
  const [plain, wrong] = [effectsOf(rowsOf(tag, '')), effectsOf(rowsOf(tag, 'word'))].map(effects => effects[tag]);
  assert.deepEqual(withoutFiles(wrong), withoutFiles(plain), `<${tag}> with words for numbers`);
}

// ---- no craft, one, and more than can be drawn ----
const finite = (fields, count, what) => {
  for (const field of fields)
    for (let i = 0; i < count * field.itemSize; i++) assert(Number.isFinite(field.array[i]), `${what}: a number that is not one`);
};
const craftAt = (id, more) => ({
  id,
  type: { name: 'CRAFT', str: () => '' },
  isFighter: true,
  heading: id,
  pitch: 0,
  roll: 0,
  speed: 100,
  maxSpeed: 100,
  turnRate: 1,
  visualRadius: 8,
  health: 1,
  maxHealth: 1,
  x: (id % 40) * 10,
  y: Math.floor(id / 40) * 10,
  z: 0,
  obj: { visible: true, position: new THREE.Vector3() },
  ...more
});
// a craft whose data says nothing of its size and pace
const bare = craftAt(3, { speed: undefined, maxSpeed: 0, turnRate: 0, visualRadius: 0, health: 0, maxHealth: 0, heading: 0 });
const crowd = [bare, ...Array.from({ length: 400 }, (_, i) => craftAt(i + 10))];
const at = unit => (x, y, z) => ({ x: unit.x + x, y: unit.y + y, z: unit.z + z });
const camera = new THREE.PerspectiveCamera();
const battle = () => {
  const scene = new THREE.Scene(),
    renderer = { scene, camera, height: 1080 },
    effects = effectsOf('<Engine_Flames /><Wing_Vapor /><Craft_Blasts /><Hull_Marks /><Portals><Portal Factions="*" /></Portals>');
  return {
    scene,
    effects,
    flames: new EngineFlames(renderer),
    vapor: new WingVapor(renderer, effects.Wing_Vapor, () => [
      { x: 0, y: 6, z: 0 },
      { x: 0, y: -6, z: 0 }
    ]),
    wakes: [new WaterWake(scene), new EngineWake(scene)],
    cards: new EffectCards(scene),
    portals: new PortalView(scene),
    blasts: new CraftBlasts(() => effects.Craft_Blasts.usual),
    marks: new HullMarks(effects.Hull_Marks.rows, () => null)
  };
};
function play({ flames, vapor, wakes, cards, blasts, marks, effects }, units, frames = 30) {
  const nozzles = Array.from({ length: 12 }, (_, i) => ({ x: -5, y: i - 6, z: 0 }));
  for (let frame = 0; frame < frames; frame++) {
    const seconds = frame % 7 ? 1 / 30 : 0; // (a battle at a stop as well)
    flames.begin(seconds);
    for (const unit of units) {
      unit.heading += seconds;
      flames.draw(unit, nozzles, effects.Engine_Flames.usual, at(unit), null, false);
      for (const wake of wakes)
        wake.follow(
          unit,
          { x: unit.x + frame * 3, y: unit.y, z: 0 },
          {
            heading: unit.heading,
            speed: unit.speed || 0,
            high: 10,
            lean: 0,
            share: 1,
            size: unit.visualRadius,
            wash: { half: 3, mid: 0, back: 0, ...washBy(1) },
            isOwn: false
          }
        );
      if (frame === 3) blasts.begin(unit, { x: 1, y: 0, z: 0 }, unit);
      if (frame === 4) marks.struck(units, unit.x, unit.y, 0, 'PROTON_TORPEDO');
    }
    flames.end();
    vapor.step(units, seconds, at);
    for (const wake of wakes) wake.step(seconds);
    blasts.step(seconds, { eye: camera.position, cards });
    marks.step(seconds, camera.position, cards);
    cards.end();
    finite(flames.fields, flames.count, 'flames');
    finite(vapor.fields, vapor.count, 'vapor');
    for (const wake of wakes) finite(wake.fields, wake.count, 'wake');
    for (const { fields, geometry } of [cards.smoke, cards.fire]) finite(fields, geometry.instanceCount, 'cards');
  }
}
for (const units of [[], [bare], crowd]) {
  const all = battle();
  play(all, units);
  const counts = [all.flames, all.vapor, ...all.wakes].map(({ count }) => count);
  if (!units.length) assert.deepEqual(counts, [0, 0, 0, 0], 'nothing is drawn without craft');
  if (units === crowd) assert(counts.every(count => count > 100) && all.blasts.blasts.length <= 40, 'most craft: ' + counts);
}

// ---- left in the middle and begun again ----
{
  const scenes = Array.from({ length: 5 }, () => {
    const all = battle();
    play(all, crowd.slice(0, 20), 10);
    for (const part of [all.flames, all.vapor, ...all.wakes, all.cards, all.portals]) part.dispose();
    return all.scene;
  });
  assert(
    scenes.every(scene => !scene.children.length),
    'nothing stays in the scene'
  );
}

// ---- what a battle or a model lacks ----
{
  // a joined page has the unit before its model
  const world = { portals: effectsOf('<Portals><Portal Factions="REBEL" /></Portals>').Portals },
    ship = {
      world,
      player: { factionName: 'Rebel' },
      type: {},
      hyper: { f: 10, tx: 100, ty: 0, h: 0 },
      visualRadius: 200
    },
    early = portalOf(ship);
  assert(numbersIn({ ...early, model: null }).every(Number.isFinite), 'a portal for a ship without its model');
  ship.model = { box: new THREE.Box3(new THREE.Vector3(-50, -300, -20), new THREE.Vector3(50, 300, 20)) };
  assert(portalOf(ship).through > early.through, 'and the right one once it has it');
  assert.equal(portalRowOf({ ...ship, player: null }) || null, null);
  assert.equal(portalOf({ ...ship, world: { ...world, ground: {} } }), null, 'none over land');
  assert.equal(portalOf({ ...ship, world: {}, hyper: { ...ship.hyper, portal: undefined } }), null, 'none without the tag');
  const plain = {};
  await addPortals(plain, { modes: [] });
  assert.equal(plain.portals, undefined);

  const flat = new THREE.Group();
  flat.scale.setScalar(0);
  flat.updateMatrix();
  const place = { x: 1, y: 2, z: 3 },
    unit = { modelMatrix: (bone, out) => out.copy(bone.matrix) };
  assert.equal(hangOn(flat, place, unit), place, 'an engine on a part without a size stays where it is');
  assert.deepEqual(nozzlesNow([place], unit), [place], 'and without a model');
}
console.log('effect edges ok');
