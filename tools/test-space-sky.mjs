// The sky of space battles in a mode with <Space_Sky>, and the planet of <Map_Objects Planet="Low">: what the rows say, which
// planet of a map is meant, what of the map's own sky is replaced, and that both renderers have the same materials.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { MapObjects, readMapObjects } from '../public/js/game/mapobjects.js';
import { readSpaceSky, skyNumber } from '../public/js/game/mapskies.js';
import { isSuperweaponTarget, isTacticalSuperweapon } from '../public/js/game/tacticalsuperweapon.js';
import { parseXML } from '../public/js/xml.js';

const source = file => readFileSync(new URL(`../public/js/${file}`, import.meta.url), 'utf8');

// ---- the rows ----
const skyOf = text => readSpaceSky(parseXML(text).child('Space_Sky'));
assert.equal(readSpaceSky(undefined), null, 'no rules without the row');
assert.deepEqual(skyOf('<Space_Sky />'), { stars: 1, depth: 1, keep: [] }, 'the row alone is enough');
assert.deepEqual(skyOf('<Space_Sky Stars="0" Depth="99" Keep="Bespin, My_Sky" />'), { stars: 0, depth: 3, keep: ['BESPIN', 'MY_SKY'] });
assert.deepEqual(skyOf('<Space_Sky Stars="many" Depth="-1" />'), { stars: 1, depth: 0, keep: [] }, 'a word falls back, a number is held');
assert.equal(skyNumber({ file: 'a_map' }), skyNumber({ file: 'a_map', planet: 'x' }), 'every player gets the same number');
assert.notEqual(skyNumber({ file: 'a_map' }), skyNumber({ file: 'b_map' }));

// ---- the planet of a map ----
const typeOf = (name, ...behaviors) => ({
  name,
  bool: flag => flag === 'In_Background',
  num: (flag, fallback) => fallback,
  str: () => '',
  behaviors: () => new Set(behaviors)
});
// (the planets of the game's own maps are targets of superweapons)
const world = typeOf('World', 'DUMMY_TACTICAL_SUPER_WEAPON_TARGET'),
  twin = typeOf('Twin'),
  moon = typeOf('Moon'),
  station = typeOf('Station'),
  sizes = new Map([
    [world, 4900],
    [twin, 4900],
    [moon, 2900],
    [station, 9000]
  ]);
const place = (type, z, scale = 1) => ({ type, pos: [0, 0, z], scale });
const rulesOf = text => {
  const objects = new MapObjects(readMapObjects(parseXML(text).child('Map_Objects')));
  objects.sizes = sizes;
  objects.planets = new Map([
    [world, true],
    [twin, true],
    [moon, true],
    [station, false]
  ]);
  return objects;
};
const planetOf = (rules, ...objects) => rules.planetOf({ objects })?.name;
let low = rulesOf('<Map_Objects Planet="Low" />');
assert.equal(planetOf(low, place(moon, -900), place(station, -900)), undefined, 'a moon and a station are no planet');
assert.equal(low.hides(place(moon, -900)), false, 'a map without a planet keeps what it has');
assert.equal(planetOf(low, place(world, -9000), place(twin, -5000), place(moon, -10)), 'Twin', 'of two the higher one');
assert.equal(planetOf(low, place(world, -9000, 2), place(twin, -5000)), 'World', 'the larger one first');
assert.equal(planetOf(low, place(world, -5000), place(twin, -5000)), 'Twin', 'then the later one');
assert.equal(planetOf(low, place(world, 5000)), undefined, 'only what is below the battle');
planetOf(low, place(world, -9000));
assert.deepEqual(
  [world, twin, moon, station].map(type => low.hides(place(type, -9000))),
  [true, true, false, false],
  'all large planets go'
);
low.keepPlanets();
assert.equal(low.hides(place(world, -9000)), false, 'under a sky that is kept the planets stay');
assert.equal(
  planetOf(rulesOf('<Map_Objects Planet="Low" Planet_Size="2000" />'), place(moon, -900)),
  'Moon',
  'the mode can count smaller ones'
);
low = rulesOf('<Map_Objects Background_Drop="6000" />');
assert.equal(planetOf(low, place(world, -9000)), undefined, 'off unless it is asked for');
assert.equal(low.hides(place(world, -9000)), false);

// ---- the map as main.js places it ----
const placing = source('main.js')
    .replace(/\r\n/g, '\n')
    .match(/\n {2}(placeMap\(map, .*\{\n[\s\S]*?\n {2}\})\n/)[1],
  used = {
    db: { factions: new Map() },
    DEG: Math.PI / 180,
    startsByOwner: () => false,
    isSuperweaponTarget,
    isTacticalSuperweapon,
    isSquadronType: () => false,
    getModelData: () => true,
    specialWeaponSource: () => null
  },
  { placeMap } = new Function(...Object.keys(used), `return { ${placing} }`)(...Object.values(used));
const weapon = typeOf('Weapon', 'TACTICAL_SUPER_WEAPON');
// What of a map with a planet and a station is drawn in its place, what superweapons can aim at, and what remains.
function placed(row, { campaign, types = [], isDestroyed = false } = {}) {
  const mapObjects = row ? rulesOf(row) : null,
    objects = [place(world, -9000), place(station, -900)].map(object => ({ ...object, rot: [0, 0, 0] })),
    found = { drawn: [], targets: [], remains: [] };
  if (mapObjects) mapObjects.planetOf({ objects }, campaign, types);
  const tacticalSuperweapons = { planet: campaign && { destroyed: isDestroyed }, addTarget: name => found.targets.push(name) },
    game = {
      mapObjects,
      setup: {},
      startAreas: {},
      world: { tacticalSuperweapons, addField() {}, recountPop() {} },
      addRadarField() {},
      placeScenery: ({ type }) => found.drawn.push(type.name) && type.name,
      placeDestroyedPlanetRemains: ({ type }) => found.remains.push(type.name)
    };
  placeMap.call(game, { objects }, [], () => null);
  return found;
}
const PLANET_LOW = '<Map_Objects Planet="Low" />',
  asOnTheMap = { drawn: ['World', 'Station'], targets: ['World'], remains: [] },
  campaign = { planet: 1, galaxy: { planets: [{ destroyed: true }, { destroyed: false }] } };
assert.deepEqual(placed(''), asOnTheMap, 'without the row the map is as it was made');
assert.deepEqual(placed(PLANET_LOW), { drawn: ['Station'], targets: [], remains: [] }, 'the planet is only in the sky');
assert.deepEqual(placed(PLANET_LOW, { types: [weapon] }).drawn, ['Station'], 'no world is destroyed outside a campaign');
assert.deepEqual(placed(PLANET_LOW, { campaign, types: [station] }).drawn, ['Station'], 'nor without a superweapon');
assert.deepEqual(placed(PLANET_LOW, { campaign, types: [weapon] }), asOnTheMap, 'a superweapon has the planet to fire at');
assert.deepEqual(
  placed(PLANET_LOW, { campaign: { ...campaign, planet: 0 }, isDestroyed: true }),
  { drawn: ['Station'], targets: [], remains: ['World'] },
  'a destroyed world shows what is left of it'
);

// ---- what of the sky is replaced ----
globalThis.document ??= { createElement: () => ({ getContext: () => null, style: {} }) };
const { SpaceSky } = await import('../public/js/game/spacesky.js');
const meshOf = (name, isGlow, side) => {
  const material = new THREE.ShaderMaterial({ uniforms: { map: { value: { image: { width: side } } } }, transparent: isGlow }),
    mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 16, 8), material);
  mesh.name = name;
  return mesh;
};
const domeOf = (model, ...meshes) => ({ model, root: new THREE.Group().add(...meshes) });
const sortedBy = (rules, ...domes) => {
  const parts = new SpaceSky(new THREE.Scene(), domes, { seed: 1, planet: null, rules: { stars: 1, depth: 1, keep: [], ...rules } }).sort();
  return Object.fromEntries(
    Object.entries(parts).map(([kind, meshes]) => [kind, Array.isArray(meshes) ? meshes.map(mesh => mesh.name) : meshes])
  );
};
const plain = () =>
  domeOf('W_STARS.ALO', meshOf('Stars', false, 1024), meshOf('Nebula', true, 512), meshOf('Fine', true, 16384), meshOf('Sun', true, 64));
assert.deepEqual(
  sortedBy({}, plain()),
  { nebula: ['Nebula'], stars: ['Stars'], painted: [], suns: ['Sun'], kept: 1 },
  'a fine nebula is kept'
);
assert.deepEqual(sortedBy({ depth: 0 }, plain()).nebula, [], 'with no depth the nebula of the map stays');
assert.deepEqual(sortedBy({ stars: 0 }, plain()).painted, ['Stars'], 'with no stars those of the map stay');
assert.deepEqual(sortedBy({}, domeOf('W_SKYBOX.ALO', meshOf('All', false, 2048))).painted, ['All'], 'a painted sky stays');
const kept = new SpaceSky(new THREE.Scene(), [plain()], { seed: 1, planet: null, rules: { stars: 1, depth: 1, keep: ['STARS'] } });
assert.equal(kept.isKept, true, 'a sky the mode names is left alone');

// ---- both renderers ----
const [gl, gpu] = ['game/spaceskymaterials.js', 'gpu/programs-spacesky.js'].map(source);
const namesIn = text => [...text.matchAll(/name: '(space\w+)'/g)].map(([, name]) => name).sort();
assert.deepEqual(namesIn(gl), ['spaceSky', 'spaceSkyBake', 'spaceStars']);
assert.deepEqual(namesIn(gpu), namesIn(gl), 'each material has its program for WebGPU');
assert.equal(
  new SpaceSky(new THREE.Scene(), [], { seed: 1, planet: null, rules: { stars: 0, depth: 1, keep: [] } }).placePlanet().globe.value.w,
  0,
  'no planet has no width'
);
console.log('space sky ok');
