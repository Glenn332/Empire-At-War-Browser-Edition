// Photo mode: the free camera takes over the battle's view exactly and flies from it, and the panel's settings keep
// their limits, go round their lists and come back the next time.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const THREE_URL = new URL('../public/vendor/three/build/three.module.js', import.meta.url).href;
registerHooks({ resolve: (name, context, next) => (name === 'three' ? { url: THREE_URL, shortCircuit: true } : next(name, context)) });

const stored = new Map();
globalThis.localStorage = { getItem: name => stored.get(name) ?? null, setItem: (name, value) => void stored.set(name, String(value)), removeItem: name => void stored.delete(name) };

const THREE = await import('three');
const { PhotoCamera, LENS } = await import('../public/js/game/photocamera.js');
const { GROUPS, PhotoSettings } = await import('../public/js/game/photosettings.js');

const rows = Object.fromEntries(GROUPS.flatMap(group => group.rows).map(row => [row.id, row]));
const AT_REST = { ahead: 0, side: 0, rise: 0, yaw: 0, pitch: 0, roll: 0 };

// the view of the battle is taken over as it is, a tilted one too
{
  const battle = new THREE.PerspectiveCamera(50, 1.5, 1, 1000);
  battle.up.set(0, 0, 1);
  battle.position.set(100, -40, 60);
  battle.lookAt(0, 0, 0);
  battle.rotateZ(0.4);
  battle.updateMatrixWorld();
  const camera = new PhotoCamera(),
    drawn = new THREE.PerspectiveCamera(50, 1.5, 1, 1000);
  camera.start(battle);
  camera.putOn(drawn);
  assert(drawn.position.distanceTo(battle.position) < 1e-6);
  assert(drawn.quaternion.angleTo(battle.quaternion) < 1e-4);
}

// it flies the way it looks, and comes to a halt
{
  const battle = new THREE.PerspectiveCamera(300, 1, 1, 1000);
  battle.up.set(0, 0, 1);
  battle.lookAt(1, 0, 0);
  battle.updateMatrixWorld();
  const camera = new PhotoCamera();
  camera.start(battle);
  assert.equal(camera.fov, LENS.widest);
  for (let frame = 0; frame < 60; frame++) camera.fly({ ...AT_REST, ahead: 1 }, 1 / 60, 100, 0.25);
  assert(camera.position.x > 50 && Math.abs(camera.position.y) < 1e-3, 'flies ahead');
  for (let frame = 0; frame < 600; frame++) camera.fly(AT_REST, 1 / 60, 100, 0.25);
  const { x } = camera.position;
  camera.fly(AT_REST, 1 / 60, 100, 0.25);
  assert.equal(camera.position.x, x, 'stands still');
}

// limits, lists and what is kept
{
  const settings = new PhotoSettings();
  settings.set(rows.exposure, 900);
  assert.equal(settings.values.exposure, 100);
  assert.equal(settings.step(rows.filter, -1), rows.filter.list.at(-1).id);
  settings.set(rows.filter, 'mono');
  settings.set(rows.blur, 40);
  const next = new PhotoSettings();
  assert.equal(next.values.filter, 'mono');
  assert.equal(next.values.blur, 0, 'the blur belongs to one picture');
  assert.equal(next.look.saturation, 0);
  next.reset();
  assert.equal(new PhotoSettings().values.filter, 'none');
  stored.set([...stored.keys()][0], '{"filter":"gone","contrast":"x"}');
  assert.equal(new PhotoSettings().values.filter, 'none');
  assert.equal(new PhotoSettings().values.contrast, 0);
}
console.log('photo mode: ok');
