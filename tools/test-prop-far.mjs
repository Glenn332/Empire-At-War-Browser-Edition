// <Prop_Far> lets a mod give lighter models and draw distances for props of a type, and the shadow is that of the model that is seen.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { parseXML } from '../public/js/xml.js';
import { FAR_LIMITS, farStepsFor, readPropFar } from '../public/js/game/groundfar.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { GroundShadows } from '../public/js/game/groundshadows.js';
import { GroundProps, cutOut, kindKey } from '../public/js/game/groundprops.js';
import { depthMaterial, programSources } from '../public/js/model.js';

const read = xml => {
  const warnings = [],
    root = parseXML(xml).child('Grounds'),
    ground = root.child('Ground');
  return { rules: readPropFar([ground, root], text => warnings.push(text)), warnings };
};

// ---- off without the tag ----
{
  const file = readGroundFile('<Grounds><Ground Map="MY_MAP" /></Grounds>');
  assert.equal(file.grounds[0].numbers.far, undefined, 'no far rules without <Prop_Far>');
  assert.deepEqual(farStepsFor(null, 5200), { reach: 5200, nearTo: 5200, steps: [] });
}

// ---- single row and defaults ----
{
  const { rules, warnings } = read(`
    <Grounds>
      <Ground Map="MY_MAP">
        <Prop_Far Type="My_Tower" Model="My_Tower_Far" From="1600" Seen="9000" />
        <Prop_Far Type="My_House" Model="My_House_Far.alo" />
        <Prop_Far Type="My_Bush" Seen="1500" />
      </Ground>
    </Grounds>
  `);
  assert.equal(warnings.length, 0);
  const byType = new Map(rules.map(rule => [rule.type, rule]));
  assert.deepEqual(byType.get('MY_TOWER'), {
    type: 'MY_TOWER',
    seen: 9000,
    steps: [{ model: 'My_Tower_Far.ALO', from: 1600 }]
  });
  assert.deepEqual(byType.get('MY_HOUSE'), {
    type: 'MY_HOUSE',
    seen: null,
    steps: [{ model: 'My_House_Far.ALO', from: FAR_LIMITS.defaultFrom }]
  });
  assert.deepEqual(byType.get('MY_BUSH'), { type: 'MY_BUSH', seen: 1500, steps: [] });
  assert.deepEqual(farStepsFor(byType.get('MY_HOUSE'), 12000), {
    reach: 12000,
    nearTo: 3400,
    steps: [{ model: 'My_House_Far.ALO', near: 3400, reach: 12000 }]
  });
  assert.deepEqual(farStepsFor(byType.get('MY_BUSH'), 5200), { reach: 1500, nearTo: 1500, steps: [] });
}

// ---- multi-step rows, sorting, deduplication and override ----
{
  const { rules, warnings } = read(`
    <Grounds>
      <Prop_Far Type="My_Tree" Model="Shared_Tree_Far" From="1000" Seen="6000" />
      <Prop_Far Type="My_Rock" Model="Shared_Rock_Far" From="2000" />
      <Ground Map="MY_MAP">
        <Prop_Far Type="My_Tree" Model="My_Tree_Far" From="3200" Seen="8000" />
        <Prop_Far Type="My_Tree" Model="My_Tree_Mid" From="1400" />
        <Prop_Far Type="My_Tree" Model="My_Tree_Mid_B" From="1400" />
        <Prop_Far Type="My_Tree" Model="My_Tree_Too_Far" From="9000" />
      </Ground>
    </Grounds>
  `);
  assert.match(warnings.join(), /^[^,]*My_Tree_Too_Far.ALO of MY_TREE is never drawn[^,]*, as [^,]*$/);
  const byType = new Map(rules.map(rule => [rule.type, rule]));
  assert.deepEqual(byType.get('MY_TREE'), {
    type: 'MY_TREE',
    seen: 8000,
    steps: [
      { model: 'My_Tree_Mid_B.ALO', from: 1400 },
      { model: 'My_Tree_Far.ALO', from: 3200 }
    ]
  });
  assert.deepEqual(farStepsFor(byType.get('MY_TREE'), 12000), {
    reach: 8000,
    nearTo: 1400,
    steps: [
      { model: 'My_Tree_Mid_B.ALO', near: 1400, reach: 3200 },
      { model: 'My_Tree_Far.ALO', near: 3200, reach: 8000 }
    ]
  });
  assert.deepEqual(byType.get('MY_ROCK'), {
    type: 'MY_ROCK',
    seen: null,
    steps: [{ model: 'Shared_Rock_Far.ALO', from: 2000 }]
  });
}

// ---- bad values warn and fall back cleanly ----
{
  const { rules, warnings } = read(`
    <Grounds>
      <Ground Map="MY_MAP">
        <Prop_Far Model="No_Type" />
        <Prop_Far Type="Empty_Row" />
        <Prop_Far Type="Bad_Nums" Model="M" From="-50" Seen="abc" />
        <Prop_Far Type="Clamped" Model="M" From="5" Seen="999999" />
      </Ground>
    </Grounds>
  `);
  assert.equal(warnings.length, 4, 'each bad row or attribute warns');
  const byType = new Map(rules.map(rule => [rule.type, rule]));
  assert.equal(byType.has('EMPTY_ROW'), false);
  assert.deepEqual(byType.get('BAD_NUMS'), {
    type: 'BAD_NUMS',
    seen: null,
    steps: [{ model: 'M.ALO', from: FAR_LIMITS.defaultFrom }]
  });
  assert.deepEqual(byType.get('CLAMPED'), {
    type: 'CLAMPED',
    seen: FAR_LIMITS.seen[1],
    steps: [{ model: 'M.ALO', from: FAR_LIMITS.from[0] }]
  });
}

// ---- a lighter model that throws the shadow near by too ----
{
  const { rules } = read(
    '<Grounds><Ground Map="MY_MAP"><Prop_Far Type="My_Tree" Model="My_Tree_Far" From="700" Shadow="Yes" /><Prop_Far Type="My_Tree" Model="My_Tree_Card" /></Ground></Grounds>'
  );
  assert.deepEqual(rules[0].steps, [
    { model: 'My_Tree_Far.ALO', shadow: true, from: 700 },
    { model: 'My_Tree_Card.ALO', from: 3400 }
  ]);
  assert.deepEqual(farStepsFor(rules[0], 8000).steps, [
    { model: 'My_Tree_Far.ALO', shadow: true, near: 700, reach: 3400 },
    { model: 'My_Tree_Card.ALO', near: 3400, reach: 8000 }
  ]);
}

// ---- GroundProps switches models by distance and shadows go with them ----
{
  const file = readGroundFile(`
    <Grounds>
      <Ground Map="MY_MAP">
        <Prop_Far Type="My_Tower" Model="My_Tower_Mid" From="1600" />
        <Prop_Far Type="My_Tower" Model="My_Tower_Far" From="4000" Seen="9000" />
      </Ground>
    </Grounds>
  `);
  const makeKind = label => {
    const geometry = new THREE.BoxGeometry(10, 10, 80);
    geometry.computeBoundingBox();
    const material = new THREE.MeshBasicMaterial();
    material.name = label;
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
      isTree: false,
      isFlower: false
    };
  };
  const standing = new THREE.Matrix4().makeTranslation(800, 800, 0).toArray(),
    ground = {
      version: 1,
      city: null,
      numbers: file.grounds[0].numbers,
      things: [
        { type: { name: 'My_Tower' }, model: 'My_Tower.ALO', state: 0, look: null, x: 800, y: 800, z: 0, scale: 1, matrix: standing },
        { type: { name: 'Plain_Rock' }, model: 'Plain_Rock.ALO', state: 0, look: null, x: 800, y: 800, z: 0, scale: 1, matrix: standing }
      ]
    },
    colors = { isInSnow: () => false, lookAt: () => [1, 1, 1, 1] },
    props = new GroundProps(ground, colors);
  props.kinds.set(kindKey('My_Tower.ALO'), makeKind('near'));
  props.kinds.set(kindKey('My_Tower_Mid.ALO'), makeKind('mid'));
  props.kinds.set(kindKey('My_Tower_Far.ALO'), makeKind('far'));
  props.kinds.set(kindKey('Plain_Rock.ALO'), makeKind('plain'));
  props.follow();

  const shownLabels = x => {
    props.show({ x, y: 800 });
    return [...props.tiles.values()]
      .flatMap(tile => tile.drawn)
      .filter(({ mesh }) => mesh.visible)
      .map(({ mesh }) => mesh.material.name);
  };
  // tile center is (800, 800), away = |x - 800| - 1600 * 0.7 = |x - 800| - 1120
  assert.deepEqual(shownLabels(800).sort(), ['near', 'plain'], 'near the tower: near model');
  assert.deepEqual(shownLabels(800 + 1120 + 2000).sort(), ['mid', 'plain'], 'past 1600: mid model');
  assert.deepEqual(shownLabels(800 + 1120 + 5000).sort(), ['far', 'plain'], 'past 4000: far model');
  assert.deepEqual(shownLabels(800 + 1120 + 9500).sort(), ['plain'], 'past Seen (9000): tower gone, plain stays');
  // (the shadow map reaches 2200 to each side of a middle ahead of the eye)
  const shadows = new GroundShadows(
      { heightAt: () => 0, halfX: 9000, halfY: 9000, pastBattle: () => 0, isMade: true },
      { pieces: [] },
      props
    ),
    map = { camera: new THREE.OrthographicCamera(), size: 4096, scene: new THREE.Scene() },
    view = new THREE.PerspectiveCamera(),
    throwing = x => {
      view.position.set(x, 800, 50);
      view.up.set(0, 0, 1);
      view.lookAt(800, 800, 0);
      shadows.aim(map, view);
      return [...shadows.casters].filter(([, twin]) => twin.visible).map(([mesh]) => mesh.material.name);
    };
  assert.deepEqual(throwing(900).sort(), ['near', 'plain'], 'near the tower its shadow is that of the near model');
  assert.deepEqual(throwing(800 + 1120 + 1700).sort(), ['mid', 'plain'], 'further off that of the model that is seen');
  shadows.dispose();

  // a wreck never turns into the whole building far away
  const [tower] = ground.things;
  tower.state = 1;
  ground.version++;
  props.kinds.set(kindKey('My_Tower.ALO', 1), makeKind('wreck'));
  props.follow();
  assert.deepEqual(shownLabels(800 + 1120 + 5000).sort(), ['plain', 'wreck'], 'a wreck keeps its own shape');
  assert.deepEqual(shownLabels(800 + 1120 + 9500).sort(), ['plain'], 'and is seen as far as the building was');
  props.dispose();
}

// ---- the leaves of a lighter model are cut out hard, so that they can be drawn with all else that is solid ----
{
  const leaves = Object.assign(
      new THREE.ShaderMaterial({ transparent: true, depthWrite: true, uniforms: { alphaRef: { value: 0.1 }, map: { value: 1 } } }),
      {
        userData: { alpha: true, depthOk: false, additive: false }
      }
    ),
    hard = cutOut(leaves);
  assert.equal(hard.transparent, false);
  assert.equal(hard.blending, THREE.NoBlending);
  assert.ok(hard.uniforms.alphaRef.value > 0.1 && leaves.uniforms.alphaRef.value === 0.1, 'the leaves of the near model stay as they are');
  assert.equal(hard.uniforms.map, leaves.uniforms.map, 'with the same pictures and light');
  assert.ok(hard.userData.depthOk && !leaves.userData.depthOk, 'and can throw a shadow');
  // (in both renderers that shadow has the holes of the picture)
  const own = new THREE.ShaderMaterial({ vertexShader: programSources.VERT, defines: { ALPHA: 1 }, uniforms: hard.uniforms }),
    twin = (Object.assign(own.userData, { depthOk: true }), depthMaterial(own));
  assert.deepEqual(
    [twin.defines.ALPHA, twin.uniforms.alphaRef.value, twin.uniforms.map],
    [1, hard.uniforms.alphaRef.value, hard.uniforms.map]
  );
  assert.match(twin.fragmentShader, /#ifdef ALPHA\s+if \(texture2D\(map, vUv\)\.a \* opacity <= alphaRef\) discard;/);
  leaves.defines = { ALPHA: 1, WIND_TREE: 1 };
  Object.assign(leaves.uniforms, { time: { value: 0 }, bendScale: { value: 1 } });
  const still = cutOut(leaves);
  assert.deepEqual(
    [still.defines, still.uniforms.time, leaves.defines.WIND_TREE, !!leaves.uniforms.time],
    [{ ALPHA: 1 }, undefined, 1, true],
    'they stand still, those near by sway on'
  );
  leaves.uniforms.alphaRef.value = -1;
  assert.equal(cutOut(leaves), null, 'not what has no holes');
  leaves.uniforms.alphaRef.value = 0.1;
  leaves.userData.additive = true;
  assert.equal(cutOut(leaves), null, 'nor what glows');
}

// ---- a tree of one large piece has no simpler shape: it keeps its own far off, and the battle can be left ----
{
  const ball = new THREE.SphereGeometry(20, 40, 40);
  ball.computeBoundingBox();
  const material = new THREE.MeshBasicMaterial(),
    far = ball.clone(),
    own = {
      base: ball.clone(),
      geometry: ball.clone(),
      material,
      matrix: new THREE.Matrix4(),
      tall: 400,
      isGrass: false,
      isPlant: false,
      far: null
    },
    gone = [],
    ground = {
      version: 1,
      city: null,
      numbers: {},
      things: [
        {
          type: { name: 'Big_Tree' },
          model: 'Big_Tree.ALO',
          state: 0,
          look: null,
          x: 800,
          y: 800,
          z: 0,
          scale: 1,
          matrix: new THREE.Matrix4().toArray()
        }
      ]
    },
    props = new GroundProps(ground, { isInSnow: () => false, lookAt: () => [1, 1, 1, 1], lampsAt: () => [1, 1, 1] });
  far.computeBoundingBox();
  assert.ok(far.index.count / 3 > 2400, 'more triangles than a tree far off may have');
  far.addEventListener('dispose', () => gone.push('far'));
  material.addEventListener('dispose', () => gone.push('material'));
  props.kinds.set(kindKey('Big_Tree.ALO'), {
    parts: [own],
    leaves: [{ geometry: ball, far, material, color: null, isTree: true }],
    isTree: true,
    isFlower: false
  });
  props.follow();
  const drawn = [...props.tiles.values()].flatMap(tile => tile.drawn).filter(({ near, reach }) => reach > near);
  assert.deepEqual(
    drawn.map(({ near, reach }) => [near === -Infinity, Number.isFinite(reach)]),
    [
      [true, true],
      [false, true]
    ],
    'near by with all its leaves, from there on with its own'
  );
  assert.equal(drawn[0].reach, drawn[1].near);
  assert.ok(drawn[1].reach > 3400, 'seen past where others have their simpler shape');
  props.dispose();
  assert.deepEqual(gone, ['far', 'material'], 'and all of it is freed');
}

console.log('prop far ok');
