import * as THREE from 'three';

export function placeGalacticModel(root, planet) {
  root.position.set(...planet.pos);
  root.rotation.set(0, 0, Math.PI / 2);
  root.scale.setScalar(planet.type.num('Scale_Factor', 1));
}

// Scale_Factor moves the attachment with its model. The emitter already
// specifies its own spread, speed and particle size in world units.
export function placeGalacticEmitter(frame, root, position) {
  const matrix = root?.matrixWorld.elements;
  frame.x = position.x;
  frame.y = position.y;
  frame.z = position.z;
  frame.rot = matrix ? Math.atan2(matrix[1], matrix[0]) : 0;
  frame.scale = 1;
  frame.vx = frame.vy = 0;
}

// An effect on a model's bone runs only while that bone is shown: it starts when the bone appears and stops giving off
// particles when the bone is hidden. The Death Star planets carry their superlaser on bones that are hidden at rest and
// in the idle clip, and that only the attack clips show.
export class ModelProxyEffect {
  constructor(manager, file, model, proxy) {
    this.manager = manager;
    this.file = file;
    this.model = model;
    this.proxy = proxy;
    this.system = null;
    this.position = new THREE.Vector3();
  }
  update() {
    const shown = this.proxy.bone.visible;
    if (shown && !this.system) this.system = this.manager.spawn(this.file, frame => this.place(frame));
    else if (!shown && this.system) {
      this.system.release();
      this.system = null;
    }
  }
  place(frame) {
    this.proxy.bone.getWorldPosition(this.position);
    placeGalacticEmitter(frame, this.model.root, this.position);
  }
}

// The midground scenes hold soft glows, chiefly the haze around each corrupted planet. Zoomed into a planet its sprites
// cover the screen dozens of times, and drawn on the multisampled screen every layer costs every sample of every pixel.
// They are drawn instead into a layer at half the screen's size without multisampling, cleared to transparent, which is
// then laid over the backdrop in one draw. For alpha-blended sprites that is the same picture: blending them into a clear
// layer leaves their premultiplied colour and coverage, and a premultiplied draw puts that over what is behind them.
export const GLOW_LAYER_SCALE = 0.5;
const glowLayers = new WeakMap();

const plainHook = (o, m) =>
  o.onBeforeRender === THREE.Object3D.prototype.onBeforeRender &&
  o.onAfterRender === THREE.Object3D.prototype.onAfterRender &&
  m.onBeforeRender === THREE.Material.prototype.onBeforeRender &&
  m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile;
const plainScene = scene =>
  !scene.overrideMaterial && !scene.background && scene.onBeforeRender === THREE.Object3D.prototype.onBeforeRender;
const sameAtHalfSize = m =>
  !m.isShaderMaterial || (!/gl_FragCoord/.test(m.fragmentShader || '') && !/gl_PointSize/.test(m.vertexShader || ''));
const passes = m =>
  !m.depthTest || m.depthFunc === THREE.LessEqualDepth || m.depthFunc === THREE.LessDepth || m.depthFunc === THREE.AlwaysDepth;

// Only alpha-blended meshes that write no depth or stencil, keep the default draw hooks and do not read their pixel
// position, in scenes with no override material, background or hook, can be moved to the layer; anything else (an opaque
// model placed in the midground, an additive emitter, a screen-space dither) keeps drawing straight onto the screen.
export function layerable(...scenes) {
  let any = false,
    ok = true;
  for (const scene of scenes) {
    if (scene && !plainScene(scene)) return false;
    scene?.traverseVisible?.(o => {
      if (!ok || !(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
      any = true;
      if (!o.isMesh) return (ok = false);
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        if (
          !m ||
          !m.transparent ||
          m.depthWrite ||
          m.blending !== THREE.NormalBlending ||
          m.premultipliedAlpha ||
          m.stencilWrite ||
          m.alphaHash ||
          m.dithering ||
          m.colorWrite === false ||
          !passes(m) ||
          !plainHook(o, m) ||
          !sameAtHalfSize(m)
        )
          ok = false;
    });
  }
  return any && ok;
}

function glowLayer(renderer) {
  const size = renderer.getDrawingBufferSize((glowLayers.get(renderer)?.size || new THREE.Vector2()).set(0, 0)),
    w = Math.max(1, Math.round(size.x * GLOW_LAYER_SCALE)),
    h = Math.max(1, Math.round(size.y * GLOW_LAYER_SCALE));
  let L = glowLayers.get(renderer);
  if (!L) {
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      // the layer already holds premultiplied colour: blend it (one, one-minus-src-alpha) without the shader multiplying
      // by alpha again, as premultipliedAlpha would in WebGL
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor
      })
    );
    quad.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(quad);
    glowLayers.set(
      renderer,
      (L = { size, target: null, quad, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), color: new THREE.Color() })
    );
  }
  if (!L.target || L.target.width !== w || L.target.height !== h) {
    L.target?.dispose();
    L.target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    L.target.texture.colorSpace = THREE.NoColorSpace;
    L.target.texture.minFilter = L.target.texture.magFilter = THREE.LinearFilter;
    L.target.texture.generateMipmaps = false;
    // the map only changes the shader the first time; a new texture of the same kind needs no recompile
    const first = !L.quad.material.map;
    L.quad.material.map = L.target.texture;
    if (first) L.quad.material.needsUpdate = true;
  }
  return L;
}

export function renderGalacticScenes(renderer, camera, main, background, midground, midforeground) {
  const autoClear = renderer.autoClear,
    near = camera.near,
    far = camera.far;
  const restoreClip = () => {
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  };
  const distant = scene => {
    camera.near = 10;
    camera.far = 100000;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    restoreClip();
  };
  const hold = 'holdResolve' in renderer,
    held = hold && renderer.holdResolve,
    mids = [midground, midforeground].filter(s => s?.children.length),
    // the plain material shader encodes to the output colour space on the screen, which would mangle premultiplied colour
    linearOut = !renderer.outputColorSpace || renderer.outputColorSpace === THREE.LinearSRGBColorSpace,
    layered = mids.length > 0 && linearOut && !!renderer.setRenderTarget && !renderer.getRenderTarget?.() && layerable(...mids);
  const drop = 'discardDepth' in renderer,
    dropped = drop && renderer.discardDepth;
  let clearColor = null;
  try {
    renderer.autoClear = false;
    renderer.clear();
    // the main scene always draws last, so only its pass resolves the multisampled picture to the screen
    if (hold) renderer.holdResolve = true;
    if (background?.children.length) {
      if (drop) renderer.discardDepth = true;
      distant(background);
      if (drop) renderer.discardDepth = dropped;
    }
    renderer.clearDepth();
    if (layered) {
      const L = glowLayer(renderer);
      clearColor = [renderer.getClearColor(L.color), renderer.getClearAlpha()];
      renderer.setRenderTarget(L.target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      for (const scene of mids) distant(scene);
      renderer.setRenderTarget(null);
      renderer.setClearColor(...clearColor);
      clearColor = null;
      renderer.render(L.scene, L.camera);
    } else for (const scene of mids) distant(scene);
    if (hold) renderer.holdResolve = held;
    if (drop) renderer.discardDepth = true;
    renderer.render(main, camera);
  } finally {
    if (clearColor) {
      renderer.setRenderTarget(null);
      renderer.setClearColor(...clearColor);
    }
    if (camera.near !== near || camera.far !== far) restoreClip();
    if (hold) renderer.holdResolve = held;
    if (drop) renderer.discardDepth = dropped;
    renderer.autoClear = autoClear;
  }
}
