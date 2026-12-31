// The looks of <Pilot_Abilities> that a mod draws itself (abilityshapes.js): what a row says, the hull of a craft once more with
// a shader of the mod, also when its wings move, and a ribbon that is turned to the eye.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { readPilotAbilities } from '../public/js/game/abilityfile.js';
import { AbilityLooks, LOOKS } from '../public/js/game/abilitylooks.js';
import { AbilityShapes, MOST_POINTS, fillRibbon } from '../public/js/game/abilityshapes.js';
import { refreshModEffects } from '../public/js/d3d9/material.js';

// A shader made for this test: it draws Look_Color * Look_Time + Look_Part[2].
const TINY = Buffer.from(
  'AQn//pgBAAAAAAAAAwAAAAIAAABgAAAAbAAAAAAAAAAEAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAHAAAAdG9DbGlwAAAUAAAAV09STERWSUVXUFJPSkVDVElPTgADAAAAAQAAALAAAAAAAAAAAAAAAAQAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAsAAABMb29rX0Nv' +
    'bG9yAAADAAAAAQAAAOwAAAAAAAAAAAAAAAQAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAoAAABMb29rX1RpbWUAAAADAAAAAQAAAEgBAAAAAAAAAwAAAAQAAAABAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACgAAAExvb2tfUGFydAAAAAEAAAAQAAAABAAAAAAAAAAAAAAAAAAAAAIAAAAPAAAABAAAAAAA' +
    'AAAAAAAAAAAAAAIAAABwAAAAAgAAAHQAAAAEAAAAAQAAAAMAAAADAAAABAAAACAAAAAAAAAAAAAAAIQAAACgAAAAAAAAAAAAAADAAAAA3AAAAAAAAAAAAAAA/AAAABgBAA' +
    'AAAAAAAAAAAJABAAAAAAAAAQAAAIgBAAAAAAAAAgAAAJIAAAAAAAAAXAEAAFgBAACTAAAAAAAAAHQBAABwAQAAAAAAAAIAAAAAAAAAAAAAAP////8BAAAAAAAAAFQBAAAA' +
    'Av///v9EAENUQUIcAAAA4QAAAAAC//8DAAAAHAAAAACBACDaAAAAWAAAAAIAAwABAAAAZAAAAHQAAACEAAAAAgAAAAMAAACQAAAAoAAAANAAAAACAAQAAQAAAGQAAAB0AA' +
    'AATG9va19Db2xvcgCrAQADAAEABAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABMb29rX1BhcnQAq6sBAAMAAQAEAAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAATG9va19UaW1lAHBzXzJfMABNaWNyb3NvZnQgKFIpIEhMU0wgU2hhZGVyIENvbXBpbGVyIDEwLjEAq6urAQAAAgAAD4ADAOSgAQ' +
    'AAAgEAD4AEAOSgBAAABAAAD4AAAOSAAQDkgAIA5KABAAACAAgPgAAA5ID//wAAAAAAAAAAAAD/////AAAAAAAAAAAUAQAAAAL+//7/LwBDVEFCHAAAAI8AAAAAAv7/AQAA' +
    'ABwAAAAAgQAgiAAAADAAAAACAAAABAAAADgAAABIAAAAdG9DbGlwAKsDAAMABAAEAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHZzXzJfMABNaWNyb3NvZnQgKFIpIEhMU0wgU2hhZGVyIENvbXBpbGVyIDEwLjEAqx8AAAIAAACAAAAPkAkAAAMAAAHAAADkkAAA' +
    '5KAJAAADAAACwAAA5JABAOSgCQAAAwAABMAAAOSQAgDkoAkAAAMAAAjAAADkkAMA5KD//wAA',
  'base64'
);
globalThis.location = { href: 'http://localhost/', pathname: '/', search: '', hash: '' };
globalThis.document = { createElement: () => ({ getContext: () => null }), baseURI: 'http://localhost/' };
const file = body => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length)
});
globalThis.fetch = async url =>
  /tiny\.fxo/i.test(String(url)) && !/base/.test(String(url))
    ? file(TINY)
    : {
        ok: false,
        status: 404,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
        json: async () => null,
        text: async () => ''
      };

// ---- the file ----
const { abilities } = readPilotAbilities(`<Pilot_Abilities><Ability Name="A" Act="Boost">
  <Look Kind="Glow" Size="2" />
  <Look Kind="Model" Model="Shield.alo" Facing="Hull" Size="1" Size_To="3" />
  <Look Kind="Hull" Shader="Tiny.FX" Texture="Noise.dds" Values="1 0.5 no 4 5" />
</Ability></Pilot_Abilities>`);
const [glow, model, hull] = abilities.get('A').looks;
assert.deepEqual([glow.model, glow.shader, glow.grows, glow.facing], ['', '', null, 'Craft'], 'as before without the attributes');
assert.deepEqual([model.model, model.facing, model.Size, model.grows], ['Shield.alo', 'Hull', 1, 3]);
assert.deepEqual([hull.shader, hull.texture, hull.values], ['tiny.fx', 'Noise.dds', [1, 0.5, 0, 4]]);
for (const odd of ['abc', 'Infinity', '1e999', ' ']) {
  const read = readPilotAbilities(
    `<Pilot_Abilities><Ability Name="A" Act="Boost"><Look Kind="Model" Model="S.alo" Size_To="${odd}" /></Ability></Pilot_Abilities>`
  );
  assert.equal(read.abilities.get('A').looks[0].grows, null, `a Size_To of "${odd}" is as none`);
}

// ---- the hull ----
const scene = new THREE.Scene(),
  shapes = new AbilityShapes({ scene }),
  look = { Look_Color: [1, 0.5, 0.25, 2], Look_Time: [3, 0.5, 0, 0] },
  row = { shader: 'tiny.fx', texture: '' };
const box = new THREE.BoxGeometry(2, 2, 2),
  wing = new THREE.BoxGeometry(1, 1, 1),
  corners = wing.attributes.position.count;
wing.setAttribute('skinIndex', new THREE.BufferAttribute(new Float32Array(corners * 4), 4));
wing.setAttribute(
  'skinWeight',
  new THREE.BufferAttribute(
    Float32Array.from({ length: corners * 4 }, (_, index) => (index % 4 ? 0 : 1)),
    4
  )
);
const obj = new THREE.Group(),
  still = new THREE.Mesh(box, new THREE.MeshBasicMaterial()),
  bends = new THREE.Mesh(wing, new THREE.MeshBasicMaterial()),
  mats = new THREE.Matrix4().makeTranslation(0, 5, 0).toArray();
obj.position.set(100, 0, 40);
obj.add(still, bends, new THREE.Mesh(box, new THREE.MeshBasicMaterial({ transparent: true })));
scene.add(obj);
const unit = { obj, model: { skins: [{ mesh: bends, mats }] } },
  body = { x: 100, y: 0, z: 40, size: 10, at: (x, y, z) => ({ x: 100 + x, y, z: 40 + z }) };
async function drawn(draw) {
  for (let tries = 0; tries < 50; tries++) {
    shapes.begin();
    draw();
    shapes.end();
    if (shapes.shapes.size) return [...shapes.shapes.values()][0];
    await new Promise(done => setTimeout(done, 10));
  }
  return null;
}
const skin = await drawn(() => shapes.hull('a', unit, body, row, look));
assert.equal(skin.surfaces.length, 2, 'every part of the hull but what light shines through');
refreshModEffects();
const table = skin.surfaces[0].material.uniforms.sw_pc.value;
for (const value of [1, 0.5, 0.25, 2, 3]) assert.ok(table.includes(value), `the shader reads ${value}`);
assert.deepEqual(
  skin.surfaces[0].values.Look_Part.map(value => +value.toFixed(3)),
  [0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0],
  'a point as the craft sees it, 1 for its size'
);
const bent = skin.surfaces[1].mesh.geometry.attributes.position;
assert.equal(bent.getY(0), wing.attributes.position.getY(0) + 5, 'a wing is where its bone holds it');
mats[13] = 7;
await drawn(() => shapes.hull('a', unit, body, row, look));
assert.equal(bent.getY(0), wing.attributes.position.getY(0) + 7, 'and goes with it');
assert.equal(wing.attributes.position.getY(0), 0.5, 'the hull itself is not touched');
assert.equal(skin.surfaces[1].mesh.matrix.elements[12], 100);

// ---- a ribbon, and what is no longer asked for ----
const points = [0, 10, 20].map((x, index) => ({ x, y: 0, z: 0, age: index / 2, wide: 2 })),
  eye = { x: 10, y: 0, z: 50 };
const ribbon = await drawn(() => shapes.ribbon('b', points, row, look, eye));
assert.equal(shapes.shapes.size, 1, 'the hull is gone');
assert.ok(ribbon);
assert.equal(scene.children.length, 2);
const [{ geometry }] = ribbon.own.map(own => ({ geometry: own }));
fillRibbon(geometry, points, eye);
const { position, uv, color } = geometry.attributes;
assert.equal(Math.abs(position.getY(2) - position.getY(3)), 4, 'as wide as asked, across the way to the eye');
assert.deepEqual([uv.getX(2), uv.getX(3), uv.getY(2), color.getX(2), color.getW(2)], [0, 1, 10, 0.5, 1]);
assert.equal(geometry.drawRange.count, 12);
fillRibbon(geometry, points, { x: 500, y: 0, z: 0 });
assert.equal(color.getW(2), 0, 'nothing of it seen from its end');
shapes.dispose();
assert.equal(scene.children.length, 1);

// ---- the next battle ----
const { warn } = console,
  told = [];
console.warn = text => told.push(String(text));
for (let battle = 1; battle <= 2; battle++) {
  const other = new AbilityShapes({ scene });
  for (let frame = 0; frame < 5; frame++) {
    other.model('a', 'Not_There.alo', body, [], look);
    await new Promise(done => setTimeout(done, 10));
  }
  other.dispose();
  assert.equal(told.filter(text => /Not_There/i.test(text)).length, battle, 'each battle asks for its models itself, and once');
}
console.warn = warn;

// ---- a band older than its Seconds ----
for (const Seconds of [1, 4, 60]) {
  let drawnNow = null;
  const looks = Object.create(AbilityLooks.prototype),
    band = {
      row: { shader: 'tiny.fx', color: [1, 1, 1], second: null, values: [], Seconds, Every: 0, Strength: 1, Size: 1, grows: 2 },
      spots: [],
      show: { seed: 1, mark: { id: 1 }, keep: (row, make) => (looks.kept ??= make()) },
      skill: { looks: [] },
      mark: { until: 1e9 },
      isOver: false,
      age: 0
    };
  looks.effects = { eye };
  looks.shapes = { ribbon: (key, all) => (drawnNow = all.map(point => ({ ...point }))) };
  const alongAt = new Map();
  for (let frame = 0; frame < (Seconds + 3) * 60; frame++) {
    looks.now = band.age = 5 + frame / 60;
    band.spots = [{ x: 195 * looks.now, y: 0, z: 0, size: 5 }];
    LOOKS.BAND.call(looks, band);
    for (const { x, along } of drawnNow) {
      const place = x.toFixed(3);
      assert.ok(
        Math.abs((alongAt.get(place) ?? along) - along) < 1e-6,
        'the shader reads the same at one place for as long as the band is there'
      );
      alongAt.set(place, along);
    }
  }
  assert.ok(drawnNow.length <= MOST_POINTS, `${drawnNow.length} points`);
  assert.ok(drawnNow[0].age > 0.95, `drawn to its end: ${drawnNow[0].age}`);
  assert.equal(drawnNow.at(-1).age, 0);
}
{
  const long = new THREE.BufferGeometry().copy(geometry);
  fillRibbon(
    long,
    points.map(point => ({ ...point, along: point.x + 300 })),
    eye
  );
  assert.equal(long.attributes.uv.getY(2), 310);
}
console.log('ability shapes ok');
