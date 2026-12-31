// A piece of the map's scenery keeps the places of its parts until it is moved, turned or made larger.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { StillPlace } from '../public/js/game/stillplace.js';

const group = new THREE.Group(),
  still = new StillPlace(group);

assert.equal(still.isKept(), false, 'the first picture works the places out');
assert.equal(still.isKept(), true, 'the next one keeps them');

for (const [change, what] of [
  [() => (group.position.z += 1), 'moved'],
  [() => group.rotation.set(0, 0, 0.5), 'turned'],
  [() => group.scale.setScalar(2), 'made larger']
]) {
  change();
  assert.equal(still.isKept(), false, `a piece that was ${what} has its places worked out`);
  assert.equal(still.isKept(), true, 'once');
}
console.log('still place ok');
