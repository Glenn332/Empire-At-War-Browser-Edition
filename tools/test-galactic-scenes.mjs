import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  GLOW_LAYER_SCALE,
  layerable,
  ModelProxyEffect,
  placeGalacticEmitter,
  placeGalacticModel,
  renderGalacticScenes
} from '../public/js/game/galacticscenes.js';
const root = new THREE.Group();
placeGalacticModel(root, {
  pos: [20, -180, -10],
  type: {
    num(k, d) {
      assert.equal(k, 'Scale_Factor');
      assert.equal(d, 1);
      return 4.6;
    }
  }
});
root.updateMatrixWorld(true);
const forward = new THREE.Vector3(1, 0, 0).applyMatrix4(root.matrixWorld);
assert.ok(forward.distanceTo(new THREE.Vector3(20, -175.4, -10)) < 1e-10);
const emitter = {};
placeGalacticEmitter(emitter, root, forward);
assert.deepEqual([emitter.x, emitter.y, emitter.z], forward.toArray());
assert.ok(Math.abs(emitter.rot - Math.PI / 2) < 1e-10);
assert.equal(emitter.scale, 1, 'The scaled attachment keeps the star field at its authored size');
const laserBone = new THREE.Bone(),
  laserStarts = [],
  particles = {
    spawn(file, place) {
      const system = { file, place, released: false, release: () => (system.released = true) };
      laserStarts.push(system);
      return system;
    }
  };
root.add(laserBone);
laserBone.visible = false;
const laser = new ModelProxyEffect(particles, 'laser', { root }, { bone: laserBone });
laser.update();
assert.equal(laserStarts.length, 0, 'An effect on a hidden bone does not start (the Death Star planets superlaser)');
laserBone.visible = true;
laser.update();
laser.update();
assert.equal(laserStarts.length, 1, 'It starts once when a clip shows the bone');
const laserFrame = {};
laserStarts[0].place(laserFrame);
assert.deepEqual([laserFrame.x, laserFrame.y, laserFrame.z], laserBone.getWorldPosition(new THREE.Vector3()).toArray());
laserBone.visible = false;
laser.update();
assert.equal(laserStarts[0].released, true, 'It stops when the bone is hidden');
laserBone.visible = true;
laser.update();
assert.equal(laserStarts.length, 2, 'It starts afresh when the bone is shown again');
root.remove(laserBone);
assert.equal(root.rotation.x, 0);
assert.equal(root.rotation.y, 0);
const main = { name: 'main', children: [{}] },
  back = { name: 'background', children: [{}] },
  mid = { name: 'midground', children: [{}] },
  front = { name: 'midforeground', children: [{}] };
for (const saved of [true, false]) {
  const calls = [],
    camera = { near: 1, far: 20000, updateProjectionMatrix() {} };
  const renderer = {
    autoClear: saved,
    clear() {
      calls.push('clear');
    },
    clearDepth() {
      calls.push('depth');
    },
    render(scene, cam) {
      assert.equal(this.autoClear, false);
      calls.push([scene.name, cam.near, cam.far]);
    }
  };
  renderGalacticScenes(renderer, camera, main, back, mid, front);
  assert.deepEqual(calls, [
    'clear',
    ['background', 10, 100000],
    'depth',
    ['midground', 10, 100000],
    ['midforeground', 10, 100000],
    ['main', 1, 20000]
  ]);
  assert.equal(renderer.autoClear, saved);
  assert.equal(camera.near, 1);
  assert.equal(camera.far, 20000);
  renderer.render = () => {
    throw Error('draw failure');
  };
  assert.throws(() => renderGalacticScenes(renderer, camera, main, back), /draw failure/);
  assert.equal(renderer.autoClear, saved);
  assert.equal(camera.near, 1);
  assert.equal(camera.far, 20000);
}
// Soft glows in the midground draw into a half-size layer that one premultiplied draw lays over the backdrop.
const sprite = (o = {}) =>
  new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o }));
const sceneOf = (name, ...meshes) => {
  const s = new THREE.Scene();
  s.name = name;
  for (const m of meshes) s.add(m);
  return s;
};
const layerRenderer = (w, h) => {
  const calls = [],
    targets = [];
  const r = {
    targets,
    quad: null,
    autoClear: true,
    holdResolve: false,
    target: null,
    color: [0.1, 0.2, 0.3, 1],
    size: [w, h],
    getDrawingBufferSize: v => v.set(...r.size),
    getRenderTarget: () => r.target,
    setRenderTarget(t) {
      r.target = t;
      if (t) targets.push(t);
      calls.push(['target', t ? [t.width, t.height] : null]);
    },
    getClearColor: c => c.setRGB(r.color[0], r.color[1], r.color[2]),
    getClearAlpha: () => r.color[3],
    setClearColor(c, a = 1) {
      r.color = typeof c === 'number' ? [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, a] : [c.r, c.g, c.b, a];
    },
    clear() {
      calls.push(['clear', r.color[3]]);
    },
    clearDepth() {
      calls.push('depth');
    },
    render(scene, cam) {
      const quad = scene.children[0]?.material;
      if (quad?.map) r.quad = scene.children[0];
      calls.push(
        quad?.map
          ? [
              'layer',
              quad.premultipliedAlpha,
              [quad.blending, quad.blendSrc, quad.blendDst, quad.blendSrcAlpha, quad.blendDstAlpha],
              r.holdResolve,
              quad.map.image.width,
              quad.map.image.height
            ]
          : [scene.name, cam.near, cam.far, r.holdResolve]
      );
    }
  };
  return { r, calls };
};
{
  const cam = new THREE.PerspectiveCamera(45, 1, 1, 20000),
    glow = sceneOf('midground', sprite()),
    lines = sceneOf('midforeground', sprite()),
    back = sceneOf('background', sprite()),
    front = sceneOf('main', sprite());
  assert.equal(GLOW_LAYER_SCALE, 0.5);
  assert.ok(layerable(glow, lines));
  const { r, calls } = layerRenderer(2400, 1822);
  renderGalacticScenes(r, cam, front, back, glow, lines);
  assert.deepEqual(calls, [
    ['clear', 1],
    ['background', 10, 100000, true],
    'depth',
    ['target', [1200, 911]],
    ['clear', 0],
    ['midground', 10, 100000, true],
    ['midforeground', 10, 100000, true],
    ['target', null],
    [
      'layer',
      false,
      [THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor],
      true,
      1200,
      911
    ],
    ['main', 1, 20000, false]
  ]);
  assert.deepEqual(r.color, [0.1, 0.2, 0.3, 1], 'the screen keeps its clear colour');
  assert.equal(r.autoClear, true);

  // The composite quad and the target hold the invariants the premultiplied blend depends on.
  const quad = r.quad,
    qm = quad.material,
    target = r.targets[0];
  assert.equal(qm.transparent, true);
  assert.equal(qm.depthTest, false);
  assert.equal(qm.depthWrite, false);
  assert.equal(qm.toneMapped, false);
  assert.equal(qm.blendEquation, THREE.AddEquation);
  assert.equal(qm.map, target.texture);
  assert.equal(target.depthBuffer, false);
  assert.equal(target.texture.colorSpace, THREE.NoColorSpace);
  assert.equal(target.texture.minFilter, THREE.LinearFilter);
  assert.equal(target.texture.magFilter, THREE.LinearFilter);
  assert.equal(target.texture.generateMipmaps, false);

  // A resize replaces the target (disposing the old one) and swaps the map without recompiling the quad's shader.
  let disposed = 0;
  target.addEventListener('dispose', () => disposed++);
  const version = qm.version;
  calls.length = 0;
  r.size = [1600, 900];
  renderGalacticScenes(r, cam, front, back, glow, lines);
  assert.deepEqual(calls[3], ['target', [800, 450]], 'the layer follows the screen size');
  assert.equal(disposed, 1, 'the old target is disposed on resize');
  assert.equal(qm.map, r.targets.at(-1).texture);
  assert.notEqual(r.targets.at(-1), target);
  assert.equal(qm.version, version, 'a resize does not bump the quad material version');
  calls.length = 0;
  renderGalacticScenes(r, cam, front, back, glow, lines);
  assert.equal(disposed, 1, 'an unchanged size keeps the target');
  assert.equal(new Set(r.targets).size, 2);

  // Premultiplied colour is only right when the screen takes linear output.
  for (const [space, layered] of [
    [undefined, true],
    [THREE.LinearSRGBColorSpace, true],
    [THREE.SRGBColorSpace, false]
  ]) {
    const { r: rc, calls: cc } = layerRenderer(800, 600);
    if (space) rc.outputColorSpace = space;
    renderGalacticScenes(rc, cam, front, back, glow, lines);
    assert.equal(
      cc.some(c => c[0] === 'target'),
      layered,
      `output colour space ${space}`
    );
  }

  // With an outer target already active the layer is not used and the target is left alone.
  {
    const { r: ro, calls: co } = layerRenderer(800, 600);
    ro.target = { outer: true };
    renderGalacticScenes(ro, cam, front, back, glow, lines);
    assert.ok(!co.some(c => c[0] === 'target'), 'no setRenderTarget calls');
    assert.deepEqual(ro.target, { outer: true });
    assert.deepEqual(
      co.map(c => (typeof c === 'string' ? c : c[0])),
      ['clear', 'background', 'depth', 'midground', 'midforeground', 'main']
    );
  }

  // Content that is not alpha-blended, or writes depth, draws straight onto the screen as before.
  const hooked = sprite();
  hooked.onBeforeRender = () => {};
  const screenSpace = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fragmentShader: 'void main() { gl_FragColor = vec4(gl_FragCoord.xy, 0.0, 1.0); }'
    })
  );
  const afterHooked = sprite();
  afterHooked.onAfterRender = () => {};
  const materialHooked = sprite();
  materialHooked.material.onBeforeRender = () => {};
  const compiled = sprite();
  compiled.material.onBeforeCompile = () => {};
  const pointSized = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'void main() { gl_PointSize = 4.0; }' })
  );
  for (const odd of [
    sprite({ transparent: false }),
    sprite({ blending: THREE.AdditiveBlending }),
    sprite({ depthWrite: true }),
    sprite({ premultipliedAlpha: true }),
    sprite({ stencilWrite: true }),
    sprite({ colorWrite: false }),
    sprite({ depthFunc: THREE.GreaterDepth }),
    hooked,
    screenSpace,
    afterHooked,
    materialHooked,
    compiled,
    pointSized,
    sprite({ alphaHash: true }),
    sprite({ dithering: true }),
    new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })),
    new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false })),
    new THREE.Mesh(new THREE.PlaneGeometry(1, 1), [sprite().material, sprite({ depthWrite: true }).material]),
    new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ transparent: true, depthWrite: false }))
  ]) {
    const mixed = sceneOf('midground', sprite(), odd),
      { r: r2, calls: c2 } = layerRenderer(800, 600);
    assert.equal(layerable(mixed), false);
    renderGalacticScenes(r2, cam, front, back, mixed, lines);
    assert.deepEqual(c2, [
      ['clear', 1],
      ['background', 10, 100000, true],
      'depth',
      ['midground', 10, 100000, true],
      ['midforeground', 10, 100000, true],
      ['main', 1, 20000, false]
    ]);
  }
  const hidden = sprite({ blending: THREE.AdditiveBlending });
  hidden.visible = false;
  assert.ok(layerable(sceneOf('midground', sprite(), hidden)), 'hidden content does not decide');
  const allHidden = sprite();
  allHidden.visible = false;
  assert.equal(layerable(sceneOf('midground', allHidden)), false, 'nothing visible leaves nothing to layer');
  {
    const { r: rh, calls: ch } = layerRenderer(800, 600);
    renderGalacticScenes(rh, cam, front, back, sceneOf('midground', allHidden), sceneOf('midforeground', allHidden));
    assert.ok(!ch.some(c => c[0] === 'target'));
  }

  // One awkward scene in midforeground, or a scene-level setting that changes how its objects draw, rejects the pair.
  const awkward = sceneOf('midforeground', sprite({ transparent: false }));
  assert.equal(layerable(glow, awkward), false);
  const sceneLevel = {
    overrideMaterial: s => (s.overrideMaterial = new THREE.MeshBasicMaterial()),
    background: s => (s.background = new THREE.Color(0x102030)),
    onBeforeRender: s => (s.onBeforeRender = () => {})
  };
  for (const [name, apply] of Object.entries(sceneLevel)) {
    for (const slot of [0, 1]) {
      const pair = [sceneOf('midground', sprite()), sceneOf('midforeground', sprite())];
      assert.ok(layerable(...pair));
      apply(pair[slot]);
      assert.equal(layerable(...pair), false, `${name} on scene ${slot}`);
      const { r: rs, calls: cs } = layerRenderer(800, 600);
      renderGalacticScenes(rs, cam, front, back, ...pair);
      assert.ok(!cs.some(c => c[0] === 'target'), `${name} draws direct`);
    }
  }

  // A draw that fails inside the layer leaves the screen as the target, with its clear colour.
  const { r: r3 } = layerRenderer(800, 600);
  r3.render = scene => {
    if (scene === glow) throw Error('draw failure');
  };
  assert.throws(() => renderGalacticScenes(r3, cam, front, back, glow, lines), /draw failure/);
  assert.equal(r3.target, null);
  assert.deepEqual(r3.color, [0.1, 0.2, 0.3, 1]);
  assert.equal(r3.holdResolve, false);
  assert.equal(cam.near, 1);
  assert.equal(cam.far, 20000);
}

// The picture is the same: alpha blending (src-alpha, one-minus-src-alpha; alpha one, one-minus-src-alpha) into a
// clear layer, then (one, one-minus-src-alpha) over the backdrop, equals blending each sprite onto the backdrop.
{
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let trial = 0; trial < 200; trial++) {
    const back = [rnd(), rnd(), rnd()],
      direct = [...back],
      layer = [0, 0, 0, 0];
    for (let k = 0, n = 1 + Math.floor(rnd() * 30); k < n; k++) {
      const c = [rnd(), rnd(), rnd()],
        a = rnd();
      for (let i = 0; i < 3; i++) {
        direct[i] = c[i] * a + direct[i] * (1 - a);
        layer[i] = c[i] * a + layer[i] * (1 - a);
      }
      layer[3] = a + layer[3] * (1 - a);
    }
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(layer[i] + back[i] * (1 - layer[3]) - direct[i]) < 1e-12);
  }
}
console.log(
  'Galactic model pose and scene passes passed: native forward-axis turn, draw order, depth clear, temporary clips, renderer and camera restoration, half-size glow layer (order, fallback, restore, resize, same picture).'
);
