// A battle over land that is left while its ground loads: what was made is let go, and nothing more is made or shown.
import assert from 'node:assert/strict';
import { GroundMesh } from '../public/js/game/groundmesh.js';
import { GroundView } from '../public/js/game/groundview.js';

const live = new Set(),
  shown = new Set(),
  part = name => {
    live.add(name);
    return { root: {}, load: async () => {}, dispose: () => live.delete(name) };
  };

function viewOf({ mesh, props }) {
  GroundMesh.load = () => mesh.then(() => part('mesh'));
  const view = Object.create(GroundView.prototype);
  return Object.assign(view, {
    renderer: { gpu: null, scene: { add: thing => shown.add(thing) } },
    ground: { map: { environment: null }, traffic: null, clouds: null, numbers: {} },
    world: {},
    look: { haze: [1000, 9000] },
    root: { removeFromParent() {} },
    colors: { load: async () => {} },
    life: part('life'),
    water: part('water'),
    sky: part('sky'),
    props: { ...part('props'), load: () => props },
    isGone: false
  });
}

for (const during of ['mesh', 'props']) {
  const ready = {},
    waits = Object.fromEntries(['mesh', 'props'].map(name => [name, new Promise(resolve => (ready[name] = resolve))])),
    view = viewOf(waits),
    loading = view.load();
  if (during === 'props') {
    ready.mesh();
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  view.dispose();
  ready.mesh();
  ready.props();
  assert.equal(await loading, view);
  assert.equal(live.size, 0, `left while its ${during} loads: ${[...live]} stayed`);
  assert.equal(shown.size, 0, 'nothing of it is shown in the next battle');
  assert.equal(view.dust ?? null, null, 'and nothing is made for it any more');
}
console.log('ground left ok');
