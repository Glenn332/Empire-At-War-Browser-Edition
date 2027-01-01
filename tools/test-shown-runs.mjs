// A run that is shown can be seen through as far as the script asked: that one only. Models that look the same share their
// materials, so the others of that look must stay as they are, and what a shown run has of its own must go with it.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadALO } from '../public/js/alo.js';
import { loadModEffect } from '../public/js/d3d9/material.js';
import { placeOf, saveRun } from '../public/js/game/keptruns.js';
import { RunView } from '../public/js/game/runview.js';
import { gfx } from '../public/js/gfx.js';
import { loadModel } from '../public/js/model.js';
import { openGame } from './megfs.mjs';

const store = new Map();
globalThis.localStorage = {
  setItem: (name, value) => void store.set(name, String(value)),
  getItem: name => store.get(name) ?? null
};
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, ''))),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const FILE = 'rv_ywing.alo',
  partsOf = root => {
    const found = [];
    root.traverse(({ material }) => material?.uniforms?.dissolve && found.push(material));
    return found;
  },
  thinOf = root => [...new Set(partsOf(root).map(({ uniforms }) => uniforms.dissolve.value))],
  until = async isSo => {
    for (let i = 0; !isSo() && i < 400; i++) await new Promise(after => setTimeout(after, 10));
    assert(isSo());
  },
  { meshes } = await loadALO(FILE);
// (as a page does before it makes the materials)
for (const { subs } of meshes) for (const { material } of subs) await loadModEffect(material.shader, gfx.shader | 0);
const { root: ordinary } = await loadModel(FILE, { fresh: true }),
  shared = partsOf(ordinary),
  made = new Set(),
  gone = new Set(),
  view = new RunView({ game: { world: { time: 0, units: [], squads: [] } }, renderScene: { add() {} } }),
  place = { x: 0, y: 0 },
  kept = { type: 'Y_Wing', scale: 1, seconds: 40, path: [0, 20, 40].map(time => placeOf(place, time)) },
  shown = (id, opacity) => ({ kind: 'run', owner: 'PATROL', id, x: 0, y: 0, at: 0, opacity, file: FILE }),
  show = (time, ...elements) => {
    view.show(elements);
    view.frame(time);
  };
assert(shared.length > 0);
for (const material of shared) material.addEventListener('dispose', () => assert.fail('what others are drawn with is not freed'));
for (const id of ['run 2', 'other']) assert(saveRun('PATROL', id, kept));
for (let lap = 0; lap < 12; lap++) {
  show(1, shown('run 2', 0.25), shown('other', 0.6));
  const crafts = ['run 2', 'other'].map(id => view.runs.get('PATROL:' + id).craft);
  await until(() => crafts.every(({ root }) => root && !thinOf(root).includes(0)));
  assert.deepEqual(
    crafts.map(({ root }) => thinOf(root)),
    [[0.75], [0.4]],
    'each run as it was asked for'
  );
  assert.deepEqual(thinOf(ordinary), [0], 'an ordinary one stays solid');
  for (const { root } of crafts)
    partsOf(root).forEach((material, i) => {
      assert(!shared.includes(material));
      for (const name of Object.keys(shared[i].uniforms))
        if (name !== 'dissolve')
          assert.equal(material.uniforms[name], shared[i].uniforms[name], `${name} is the same one, not a copy that stands still`);
      made.add(material);
      material.addEventListener('dispose', () => gone.add(material));
    });
  if (lap === 11) view.dispose();
  else if (lap % 3 === 0) show(1.2, shown('run 2', 0.9));
  else show(1.2);
}
assert.equal(made.size, 24 * shared.length);
assert.equal(gone.size, made.size, 'hidden, shown anew or at the end of the battle: none is left');
assert.deepEqual(partsOf((await loadModel(FILE, { fresh: true })).root), shared, 'the next ordinary one is drawn with the same as ever');
assert.deepEqual(thinOf(ordinary), [0]);
console.log('ok: shown runs');
