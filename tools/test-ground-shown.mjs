// Of a map with very many props only the tiles in which something changes are gone through as the eye moves, and what is shown,
// and what throws a shadow, is the same as if all of them were asked every frame.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { GroundShadows } from '../public/js/game/groundshadows.js';
import { GroundProps, awayFrom, kindKey } from '../public/js/game/groundprops.js';

const file = readGroundFile(`
  <Grounds>
    <Ground Map="MY_MAP">
      <Prop_Far Type="My_Tower" Model="My_Tower_Mid" From="1600" />
      <Prop_Far Type="My_Tower" Model="My_Tower_Far" From="4000" Seen="9000" />
    </Ground>
  </Grounds>
`);
const makeKind = (label, isTree = false) => {
  // (the nearest ones have so many corners that a tile changes a quarter at a time)
  const fine = label === 'near' ? 32 : 1,
    geometry = new THREE.BoxGeometry(10, 10, 80, fine, fine, fine),
    material = new THREE.MeshBasicMaterial();
  geometry.computeBoundingBox();
  material.name = label;
  material.transparent = label === 'mid'; // (one of them is not in the block of its tile)
  return {
    parts: [
      {
        base: geometry,
        geometry,
        material,
        matrix: new THREE.Matrix4(),
        tall: 80,
        isGrass: false,
        isPlant: false,
        far: null,
        simple: undefined,
        tint: [0, 0, 0, 0]
      }
    ],
    leaves: [],
    isTree,
    isFlower: false
  };
};
const things = [];
for (let x = -12000; x < 12000; x += 500)
  for (let y = -12000; y < 12000; y += 500)
    things.push({
      type: { name: (x + y) % 3 ? 'My_Tower' : 'Plain_Rock' },
      model: (x + y) % 3 ? 'My_Tower.ALO' : 'Plain_Rock.ALO',
      state: 0,
      look: null,
      x,
      y,
      z: 0,
      scale: 1,
      matrix: new THREE.Matrix4().makeTranslation(x, y, 0).toArray()
    });
const colors = { isInSnow: () => false, lookAt: () => [1, 1, 1, 1] },
  propsOf = (ground, inBlocks) => new GroundProps(ground, colors, undefined, null, false, inBlocks);
const ground = { version: 1, city: null, numbers: file.grounds[0].numbers, things },
  props = propsOf(ground, true);
for (const [model, label] of [
  ['My_Tower.ALO', 'near'],
  ['My_Tower_Mid.ALO', 'mid'],
  ['My_Tower_Far.ALO', 'far'],
  ['Plain_Rock.ALO', 'plain']
])
  props.kinds.set(kindKey(model), makeKind(label, label === 'plain'));
props.follow();
const shadows = new GroundShadows(
    { heightAt: () => 0, halfX: 12000, halfY: 12000, pastBattle: () => 0, isMade: true },
    { pieces: [] },
    props
  ),
  map = { camera: new THREE.OrthographicCamera(), size: 2048, scene: new THREE.Scene() },
  view = new THREE.PerspectiveCamera();

let gone = 0;
for (const one of [props, shadows]) {
  const { showCell } = one;
  one.showCell = function (...given) {
    gone++;
    return showCell.apply(this, given);
  };
}
const isDrawn = (mesh, block, list) => mesh.visible && (mesh.parent === block ? block.visible && list.has(block) : list.has(mesh));
let farthest = 0,
  nearest = Infinity;
const nameOf = mesh => mesh.material.name;
const check = at => {
  const eye = view.position,
    shown = new Set(props.root.gpuShown.flatMap(one => (one.gpuBall ? one.gpuShown : [one]))),
    thrown = new Set(shadows.staticRoot.gpuShown),
    standing = new Set();
  for (const tile of props.tiles.values()) {
    const away = awayFrom(tile.cell, eye);
    const hasNear = tile.drawn.some(({ mesh }) => nameOf(mesh) === 'near');
    for (const { mesh, near, reach, material, far, quarter } of tile.drawn) {
      const isHere = isDrawn(mesh, tile.cell.block, shown),
        off = quarter ? awayFrom(quarter, eye) : 0;
      assert.equal(
        isHere,
        away >= near && away < reach && (!quarter || (off >= quarter.near && off < quarter.reach)),
        `${at}: a prop is shown just where it is to be`
      );
      for (let i = 0; isHere && i < mesh.count; i++) {
        const [x, y] = mesh.instanceMatrix.array.slice(i * 16 + 12, i * 16 + 14),
          place = `${x}|${y}`,
          distance = Math.hypot(x - eye.x, y - eye.y);
        assert.ok(!standing.has(place), `${at}: no prop is there twice`);
        standing.add(place);
        if (nameOf(mesh) === 'near') farthest = Math.max(farthest, distance);
        else if (hasNear) nearest = Math.min(nearest, distance);
      }
      if (far) assert.equal(mesh.material, away >= 2500 ? far : material, `${at}: a tree far off is thinner`);
    }
  }
  for (const { x, y } of ground.things)
    if (Math.hypot(x - eye.x, y - eye.y) < 4000) assert.ok(standing.has(`${x}|${y}`), `${at}: and none is missing`);
  for (const one of props.root.gpuShown)
    for (const mesh of one.gpuBall ? one.gpuShown : [])
      assert.ok(
        one.gpuBall.center.distanceTo(mesh.boundingSphere.center) + mesh.boundingSphere.radius <= one.gpuBall.radius + 0.01,
        `${at}: the ball is round all of them`
      );
  for (const cell of shadows.cells.values())
    for (const [mesh, twin] of cell.entries) {
      const { throws } = mesh.userData,
        { center, radius } = mesh.boundingSphere,
        away = throws ? awayFrom(throws, eye) : 0,
        off = throws?.quarter ? awayFrom(throws.quarter, eye) : 0,
        isSeen =
          !throws ||
          (away >= throws.near && away < throws.reach && (!throws.quarter || (off >= throws.quarter.near && off < throws.quarter.reach))),
        on = isDrawn(twin, cell.block, thrown);
      if (isSeen && shadows.reaches(center.x, center.y, center.z, radius)) assert.ok(on, `${at}: what reaches the shadow map is in it`);
      else if (on) {
        assert.ok(isSeen, `${at}: only the model that is seen throws a shadow`);
        assert.ok(shadows.reaches(center.x, center.y, center.z, radius + 330), `${at}: and nothing far outside the map is drawn`);
      }
    }
};
const fly = (x, y, turn) => {
  view.position.set(x, y, 200);
  view.up.set(0, 0, 1);
  view.lookAt(x + Math.cos(turn) * 100, y + Math.sin(turn) * 100, 180);
  props.show(view.position);
  shadows.aim(map, view);
};

// ---- a flight at the speed of a craft, with turns ----
let x = -6000,
  y = -5000,
  turn = 0.4;
fly(x, y, turn);
check('at the start');
assert.ok(
  props.root.gpuShown.some(one => one.gpuBall),
  'those outside the blocks are shown in groups'
);
const cells = props.cells.size + shadows.cells.size;
gone = 0;
const STEPS = 1500;
for (let i = 0; i < STEPS; i++) {
  turn += Math.sin(i / 90) * 0.012;
  x += Math.cos(turn) * 8;
  y += Math.sin(turn) * 8;
  fly(x, y, turn);
  if (i % 7 === 0) check(`step ${i}`);
}
assert.ok(gone < STEPS * cells * 0.12, `few tiles are gone through (${(gone / STEPS).toFixed(1)} of ${cells} a frame)`);

// (From is 1600 from the edge of a quarter: a whole tile would keep the nearest model to about 3850)
assert.ok(farthest < 3000, `the nearest models end not much further off than they have to (${farthest.toFixed(0)})`);
assert.ok(nearest > 1500, `and none has changed nearer than From says (${nearest.toFixed(0)})`);

// ---- standing still nothing is ----
gone = 0;
const before = [props.root.gpuShown, shadows.staticRoot.gpuShown];
for (let i = 0; i < 20; i++) fly(x, y, turn);
assert.equal(gone, 0, 'nothing is gone through while the eye stands still');
assert.equal(props.root.gpuShown, before[0]);
assert.equal(shadows.staticRoot.gpuShown, before[1]);

// ---- a leap, another map size, a change of the props ----
fly(5000, 6000, 2);
check('after a leap');
map.size = 1024;
fly(5000, 6000, 2);
check('with a smaller map');
ground.things = things.filter((_, i) => i % 5);
ground.version++;
props.follow();
fly(5010, 6000, 2);
check('after a change of the props');
assert.ok(
  props.root.gpuShown.every(one => (one.gpuBall ? one.gpuShown.every(mesh => mesh.parent) : one.parent)),
  'nothing that is gone is shown'
);
assert.ok(
  shadows.staticRoot.gpuShown.every(one => one.parent),
  'nor throws a shadow'
);
shadows.dispose();
props.dispose();

// ---- with Shadow="Yes" the lighter model alone throws one, near by as further off, and every prop near by does ----
{
  const { numbers } = readGroundFile(
      '<Grounds><Ground Map="MY_MAP"><Prop_Far Type="My_Tower" Model="My_Tower_Mid" From="1600" Shadow="Yes" /></Ground></Grounds>'
    ).grounds[0],
    again = propsOf({ ...ground, numbers, version: 1 }, true);
  for (const [key, kind] of props.kinds) again.kinds.set(key, kind);
  again.follow();
  const casts = new GroundShadows(
    { heightAt: () => 0, halfX: 12000, halfY: 12000, pastBattle: () => 0, isMade: true },
    { pieces: [] },
    again
  );
  for (const x of [0, 900, 2300, 4100]) {
    view.position.set(x, 0, 200);
    view.lookAt(x + 100, 0, 200);
    again.show(view.position);
    casts.aim(map, view);
    const throwing = [...casts.casters].filter(([, twin]) => twin.visible).map(([mesh]) => mesh);
    assert.deepEqual([...new Set(throwing.map(nameOf))].sort(), ['mid', 'plain'], 'never the nearest model');
    const places = throwing.flatMap(mesh =>
      Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.array.slice(i * 16 + 12, i * 16 + 14).join('|'))
    );
    assert.equal(new Set(places).size, places.length, 'none twice');
    for (const thing of ground.things)
      if (casts.reaches(thing.x, thing.y, 0, 0)) assert.ok(places.includes(`${thing.x}|${thing.y}`), 'and none is left out');
  }
  casts.dispose();
  again.dispose();
}

// ---- without Many_Props nothing is drawn as a block, and everything still stands and throws its shadow ----
{
  const shownWith = inBlocks => {
    const some = propsOf({ ...ground, things, version: 1 }, inBlocks);
    for (const [key, kind] of props.kinds) some.kinds.set(key, kind);
    some.follow();
    const casts = new GroundShadows(
        { heightAt: () => 0, halfX: 12000, halfY: 12000, pastBattle: () => 0, isMade: true },
        { pieces: [] },
        some
      ),
      seen = [];
    let blocks = 0;
    for (const x of [-4000, 0, 2300]) {
      view.position.set(x, 0, 200);
      view.lookAt(x + 100, 0, 200);
      some.show(view.position);
      casts.aim(map, view);
      for (const list of [some.root.gpuShown, casts.staticRoot.gpuShown]) {
        blocks += list.filter(one => one.gpuBlock).length;
        const meshes = list.flatMap(one => (one.gpuBlock ? one.children.filter(mesh => mesh.visible) : one.gpuBall ? one.gpuShown : [one]));
        seen.push(meshes.map(mesh => `${mesh.count} at ${[...mesh.instanceMatrix.array.slice(12, 14)]} ${nameOf(mesh)}`).sort());
      }
    }
    casts.dispose();
    some.dispose();
    return { blocks, seen };
  };
  const inBlocks = shownWith(true),
    plain = shownWith(false);
  assert.ok(inBlocks.blocks > 0, 'a map that asks for it has blocks');
  assert.equal(plain.blocks, 0, 'one that does not has none');
  assert.deepEqual(plain.seen, inBlocks.seen, 'and both show the same');
}

// ---- what goes into the block of a tile: solid things that write and test depth, and nothing else ----
{
  const adds = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor
  };
  for (const [what, look, isIn] of [
    ['a solid one', {}, true],
    ['one that adds its light', adds, false],
    ['one alpha blended', { transparent: true, depthWrite: false }, false],
    ['a see-through one that writes depth', { transparent: true }, false],
    ['a solid one that writes no depth', { depthWrite: false }, false],
    ['a solid one that does not test it', { depthTest: false }, false]
  ]) {
    const [part] = makeKind('one').parts,
      cell = { block: new THREE.Group(), loose: new Set() };
    Object.assign(part.material, look);
    const mesh = props.meshOf(part, part.geometry, things.slice(0, 2), cell);
    assert.equal(mesh.parent === cell.block, isIn, `${what} is ${isIn ? 'in' : 'outside'} the block`);
    assert.equal(cell.loose.has(mesh), !isIn, what);
  }
}

console.log('ground shown ok');
