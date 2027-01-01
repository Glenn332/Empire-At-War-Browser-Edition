// <Prop_Far> lets a mod give lighter models and draw distances for props of a type, while shadows keep using the near model.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { parseXML } from '../public/js/xml.js';
import { FAR_LIMITS, farStepsFor, readPropFar } from '../public/js/game/groundfar.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { GroundProps, kindKey } from '../public/js/game/groundprops.js';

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
  assert.equal(warnings.length, 0);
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

// ---- GroundProps switches models by distance and keeps shadows on the near model ----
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
  const identity = new THREE.Matrix4().toArray(),
    ground = {
      version: 1,
      city: null,
      numbers: file.grounds[0].numbers,
      things: [
        { type: { name: 'My_Tower' }, model: 'My_Tower.ALO', state: 0, look: null, x: 800, y: 800, z: 0, scale: 1, matrix: identity },
        { type: { name: 'Plain_Rock' }, model: 'Plain_Rock.ALO', state: 0, look: null, x: 800, y: 800, z: 0, scale: 1, matrix: identity }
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
  assert.deepEqual([...props.casters()].map(mesh => mesh.material.name).sort(), ['near', 'plain'], 'shadows always use the near model');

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

console.log('prop far ok');
