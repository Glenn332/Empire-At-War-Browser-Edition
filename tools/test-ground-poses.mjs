// The <Prop_Look> of a land map (groundposes.js): a prop stands as an animation leaves it, in a tint, and is hit as it is
// seen; off without the row.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AnimState } from '../public/js/ala.js';
import { db, ObjType } from '../public/js/gamedata.js';
import { drawnSolidOf } from '../public/js/game/collmesh.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { animationFile, posedModel, tintNumbers } from '../public/js/game/groundposes.js';
import { kindKey } from '../public/js/game/groundprops.js';

const near = (value, wanted, what, off = 0.02) => assert(Math.abs(value - wanted) < off, `${what}: ${value} is about ${wanted}`);

// ---- the rows ----
const looksOf = (inside, shared = '') =>
  readGroundFile(`<Grounds>${shared}<Ground Map="MY_MAP">${inside}</Ground></Grounds>`).grounds[0].numbers.looks;
assert.equal(looksOf(''), undefined, 'nothing without the row');
assert.deepEqual(
  looksOf('<Prop_Look Type="My_Gate" Animation="Deploy" />'),
  [{ type: 'MY_GATE', animation: 'DEPLOY', at: 1, tint: null }],
  'the short row is enough'
);
assert.deepEqual(looksOf('<Prop_Look Type="My_Gate" Animation="Deploy_01.ala" At="9" Tint="0.5, 1, 9" />')[0], {
  type: 'MY_GATE',
  animation: 'DEPLOY_01',
  at: 1,
  tint: [0.5, 1, 4]
});
assert.equal(
  looksOf('<Prop_Look Type="My_Gate" /><Prop_Look Animation="Deploy" /><Prop_Look Type="My_Gate" Tint="blue" />'),
  undefined,
  'a row that says nothing is left out'
);
assert.deepEqual(
  looksOf('<Prop_Look Type="A" Tint="1 0 0" />', '<Prop_Look Type="a" Tint="0 1 0" /><Prop_Look Type="B" Tint="0 0 1" />').map(
    ({ type, tint }) => [type, ...tint]
  ),
  [
    ['A', 1, 0, 0],
    ['B', 0, 0, 1]
  ],
  'the row of the map comes first'
);
assert.deepEqual(
  [animationFile('My_Gate.alo', 'DEPLOY'), animationFile('My_Gate.ALO', 'DEPLOY_01')],
  ['MY_GATE_DEPLOY_00.ALA', 'MY_GATE_DEPLOY_01.ALA']
);
assert.deepEqual(
  [tintNumbers(null), tintNumbers({ tint: null }), tintNumbers({ tint: [0.5, 1, 1] })],
  [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0.5, 1, 1, -1]
  ]
);
assert.equal(kindKey('A.ALO', 0), 'A.ALO|0', 'other things are drawn together as before');

// ---- the pose ----
// a gate: a door that turns by a quarter and rises by 40, on a frame that keeps still, and a lamp that goes out
const half = Math.SQRT1_2,
  rest = [1, 0, 0, 10, 0, 1, 0, 0, 0, 0, 1, 5],
  box = ([left, front, low], [right, back, high]) => {
    const pos = [];
    for (const z of [low, high]) for (const y of [front, back]) for (const x of [left, right]) pos.push(x, y, z);
    return [
      {
        geometry: {
          indices: [0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5],
          vertices: { pos },
          nVerts: 8
        }
      }
    ];
  },
  gate = {
    bones: [
      { name: 'Root', parent: -1 },
      { name: 'Door', parent: 0, matrix: rest },
      { name: 'Lamp', parent: 1 }
    ],
    meshes: [
      { name: 'Frame', bone: 0, subs: box([-5, -5, 0], [5, 5, 10]) },
      { name: 'Leaf', bone: 1, subs: box([0, -1, 0], [50, 1, 30]) },
      { name: 'Bulb', bone: 2, subs: box([0, 0, 90], [2, 2, 92]) }
    ]
  },
  full = 32767,
  clip = {
    name: 'GATE',
    frames: 11,
    fps: 10,
    duration: 1.1,
    tracks: [
      {
        name: 'Door',
        index: 1,
        offset: [10, 0, 5],
        scale: [0, 0, 4],
        trans: Uint16Array.from(Array.from({ length: 11 }, (_, i) => [0, 0, i]).flat()),
        transStride: 3,
        transAt: 0,
        rot: Int16Array.from(
          Array.from({ length: 11 }, (_, i) => [0, 0, Math.sin((i * Math.PI) / 40) * full, Math.cos((i * Math.PI) / 40) * full]).flat()
        ),
        rotStride: 4,
        rotAt: 0,
        defRot: null,
        vis: null
      },
      {
        name: 'Lamp',
        index: 7,
        offset: [0, 0, 0],
        scale: [0, 0, 0],
        trans: null,
        rot: null,
        defRot: [0, 0, 0, full],
        vis: Uint8Array.from([0b11, 0])
      }
    ]
  };
assert.equal(posedModel(gate, null), gate, 'the model itself without a pose');
assert.equal(posedModel(gate, { type: 'A', clip: null, at: 1 }), gate, 'and when the animation is not there');

// the bones of a model on the page, as model.js has them
function pageModel() {
  const bones = gate.bones.map(({ name, parent, matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }) => {
    const bone = new THREE.Object3D();
    bone.name = name;
    new THREE.Matrix4().set(...matrix, 0, 0, 0, 1).decompose(bone.position, bone.quaternion, bone.scale);
    return Object.assign(bone, { above: parent });
  });
  for (const bone of bones) if (bone.above >= 0) bones[bone.above].add(bone);
  return { bones, boneByName: new Map(bones.map(bone => [bone.name.toUpperCase(), bone])), syncFromBones() {} };
}
for (const at of [0, 0.13, 0.5, 0.77, 1]) {
  const shown = pageModel(),
    { bones } = posedModel(gate, { type: 'A', clip, at });
  new AnimState(shown, clip).seek(at);
  shown.bones.forEach((bone, i) => {
    bone.updateMatrix();
    const m = bone.matrix.elements,
      wanted = [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14]];
    (bones[i].matrix || wanted).forEach((value, part) =>
      near(value, wanted[part], `what is hit is what is seen, bone ${i} at ${at}`, 1e-3)
    );
  });
}
const open = posedModel(gate, { type: 'A', clip, at: 1 });
assert.equal(posedModel(gate, { type: 'B', clip, at: 1 }), open, 'one copy for one pose');
assert.notEqual(
  posedModel(gate, { type: 'A', clip: { ...clip }, at: 1 }),
  open,
  'another animation of the same name, from another mod, has its own'
);
assert.deepEqual(
  [gate.meshes[2].hidden, open.meshes[2].hidden, open.meshes[1].hidden],
  [undefined, true, undefined],
  'what the animation hides is gone'
);
const [shut, up] = [gate, open].map(model => drawnSolidOf(model).box);
near(shut[5], 97, 'the bulb is the top of the shut gate');
near(up[5], 5 + 36 + 30, 'and the door of the open one');

// ---- on a map ----
const type = new ObjType('Prop', 'My_Gate');
type.props.set('land_model_name', ['GATE.ALO']);
db.addType(type);
const SIZE = 61,
  mapOf = () => ({
    objects: [{ type, pos: [600, 600, 0], rot: [0, 0, 0], scale: 1, hint: '' }],
    playMin: [100, 100],
    playMax: [1100, 1100],
    terrain: {
      size: SIZE,
      heights: new Float32Array(SIZE * SIZE),
      layerIndex: new Uint8Array(SIZE * SIZE),
      shade: new Uint8Array(SIZE * SIZE).fill(200),
      layers: [{ texture: 'a' }]
    }
  }),
  make = numbers => new FlightGround(mapOf(), { isMade: true, spread: 1, height: 1, cell: 20, ...numbers }, () => gate),
  plain = make({}),
  posed = make({ looks: [{ type: 'MY_GATE', at: 1, tint: null, clip }] });
assert.equal(plain.things[0].look, null);
assert.equal(posed.things[0].look.type, 'MY_GATE');
// (a map turns a model by a quarter: the shut door stands along y, the open one along -x and higher)
const overY = (ground, height) => ground.hit(-20, 30, height, 40, 30, height) > 0,
  overX = (ground, height) => ground.hit(-30, -40, height, -30, 40, height) > 0;
assert.deepEqual(
  [overY(plain, 20), overY(posed, 20), overX(plain, 55), overX(posed, 55)],
  [true, false, false, true],
  'the door is met where it has gone, and no more where it was'
);
near(posed.things[0].top - posed.things[0].z, up[5], 'the open one as high as it is seen');

console.log('ground poses ok');
