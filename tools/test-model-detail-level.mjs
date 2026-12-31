// A model is drawn at one _LOD level as a whole: all meshes of its finest level, the meshes without a level, no others.
import assert from 'node:assert/strict';
import { buildModel, detailLevelOf, highestDetailLevel } from '../public/js/model.js';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const drawnMeshes = meshNames => {
  const meshes = meshNames.map(name => ({ name, bone: 0, hidden: false, subs: [] }));
  const bones = [{ name: 'Root', parent: -1, visible: true, matrix: identity }];
  return buildModel({ bones, meshes, proxies: [] }, { headless: true }).meshByName;
};

assert.equal(detailLevelOf('hull'), null);
assert.equal(detailLevelOf('hull_LOD2'), 2);
assert.equal(detailLevelOf('hull_LOD1_ALT2'), 1, 'The level need not end the name');
assert.equal(highestDetailLevel([{ name: 'hull' }, { name: 'glow' }]), null);

const differentlyNamedLevels = drawnMeshes(['engines_LOD2', 'hull_LOD2', 'exported_hull_LOD1', 'exported_hull_LOD0', 'pilot']);
assert.ok(differentlyNamedLevels.has('ENGINES_LOD2') && differentlyNamedLevels.has('HULL_LOD2'));
assert.ok(differentlyNamedLevels.has('PILOT'), 'A mesh without a level is always drawn');
assert.ok(!differentlyNamedLevels.has('EXPORTED_HULL_LOD1'), 'A coarser hull under another name is not drawn over the fine one');
assert.ok(!differentlyNamedLevels.has('EXPORTED_HULL_LOD0'));

const sameNameTwice = drawnMeshes(['hull_LOD0', 'hull_LOD0']);
assert.ok(sameNameTwice.has('HULL_LOD0') && sameNameTwice.has('HULL_LOD0#2'), 'Two meshes sharing name and level are both drawn');
assert.equal(sameNameTwice.get('HULL'), sameNameTwice.get('HULL_LOD0'), 'A mesh is also found by its name without the level');

console.log('model detail level: ok');
