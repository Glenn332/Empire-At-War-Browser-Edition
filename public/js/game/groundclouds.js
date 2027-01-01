// The clouds over a battle on land (ground.clouds, battleclouds.js) as they are drawn, for groundview.js: they stand in the
// air with depth, a craft flies past them and through them, and their shadows lie on the ground. Their picture is worked
// out before the frame, smaller than the screen, and laid over it among all that is seen through (cloudmaterials.js).
import * as THREE from 'three';
import { gfx } from '../gfx.js';
import { lighting } from '../model.js';
import { driftAt, fieldRange, mapOptions } from './battleclouds.js';
import { PLANES, evenMaterial, highMaterial, layMaterial, marchMaterial, cloudEye } from './cloudmaterials.js';
import { BLOCK, CLOUD_PICTURES, MAP_WIDE } from './cloudshapes.js';
import { clamp, eased } from './groundshape.js';

// By the setting for shaders: how many times smaller than the screen their picture is, and how many times longer its steps
// are. None are drawn at the lowest.
const DETAIL = [null, { smaller: 4, longer: 1.5 }, { smaller: 3, longer: 1 }, { smaller: 3, longer: 1 }];
const LAYERS = 4; // the picture comes in, where it is not known how far off things are
const FORMS = { Heaps: 0, Ceiling: 1, Banks: 2 };
const MAP_SIDE = 1024;
const RISING = 4; // units a second that the heaps rise through a cloud, so that its shape changes
const HIGH = { wide: 27000, pace: 0.65, some: [0.12, 0.95] }; // the thin ones: how wide their picture lies, how fast they go beside the others, and in how much of the sky there are any
const BRIGHTEST = 0.94;
const FLASH = { near: 700, far: 2400, strength: 0.65 }; // where lightning is seen in them, from the eye
const DARK_LIGHT = 1.4; // over a dark land the thin ones are faint
const ORDER = { high: -0.5, over: 1.9 }; // over the sky, water and trees, but under dust, smoke and all that glows

const share = value => value - Math.floor(value);
const eye = new THREE.Vector3();

// Makes one of their pictures in a worker of its own, or here where there are none. `stops` holds how to stop each one that
// is still being made: there is no picture then.
export function make(stops, name, options) {
  if (typeof Worker === 'undefined') return Promise.resolve(CLOUD_PICTURES[name](options));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./cloudworker.js', import.meta.url), { type: 'module' }),
      stop = () => {
        stops.delete(stop);
        worker.terminate();
        resolve(null);
      };
    stops.add(stop);
    worker.onmessage = ({ data }) => {
      resolve(data);
      stop();
    };
    worker.onerror = event => {
      reject(new Error(event.message));
      stop();
    };
    worker.postMessage({ name, options });
  });
}

export function textureOf(data, { isSmall = false, repeats = true } = {}) {
  const side = Math.sqrt(data.length / 4),
    texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = isSmall ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = isSmall;
  if (repeats) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

// The shadow of a map of clouds: torn at the edge by a slice of what they are made of, and a little blue.
function shadowOf(map, block, strength) {
  const side = Math.sqrt(map.length / 4),
    cell = BLOCK.wide / BLOCK.across,
    dark = new Uint8Array(map.length),
    sliceAt = value => 2 * cell + 1 + (Math.floor((value * 23 * BLOCK.side) / side) % BLOCK.side);
  for (let at = 0; at < map.length; at += 4) {
    const dot = at / 4,
      torn = block[(sliceAt(Math.floor(dot / side)) * BLOCK.wide + sliceAt(dot % side)) * 4] / 255 - 0.55,
      taken = map[at] ? strength * eased(clamp((map[at] / 255 - 0.12 + 0.35 * torn) / 0.4, 0, 1)) : 0;
    dark.set([255 * (1 - taken), 255 * (1 - taken * 0.94), 255 * (1 - taken * 0.85), 255], at);
  }
  return dark;
}

// A triangle over the whole screen, once for each layer.
function overScreen(material) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  geometry.instanceCount = 1;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

const alone = mesh => new THREE.Scene().add(mesh);

export class GroundClouds {
  // renderer: of the battle (render.js); clouds: ground.clouds
  constructor(renderer, clouds) {
    Object.assign(this, { renderer, clouds });
    this.view = cloudEye();
    this.march = overScreen(marchMaterial(this.view));
    this.even = overScreen(evenMaterial());
    this.over = overScreen(layMaterial(this.view));
    this.high = clouds.high > 0 ? overScreen(highMaterial(this.view)) : null;
    this.meshes = [this.march, this.even, this.over, this.high].filter(Boolean);
    this.first = alone(this.march);
    this.second = alone(this.even);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.stops = new Set();
    this.textures = [];
    this.targets = [];
    this.shadow = null;
    this.wasFlashing = false;
    this.eyeWas = null;
    this.isGone = false;
    this.over.renderOrder = ORDER.over;
    this.over.visible = false;
    this.shape();
    this.paint();
  }

  // Without their pictures there are none, but the battle goes on.
  async load() {
    try {
      await this.loadPictures();
    } catch (error) {
      console.warn('Clouds: their pictures could not be made, so none are drawn', error);
      this.dispose();
    }
    return this;
  }

  async loadPictures() {
    const { clouds, renderer, march, high } = this,
      [block, map, thin] = await Promise.all([
        make(this.stops, 'block'),
        make(this.stops, 'map', mapOptions(clouds, MAP_SIDE)),
        high ? make(this.stops, 'high') : null,
        renderer.gpu ? import('../gpu/programs-clouds.js') : null
      ]);
    if (this.isGone) return;
    const own = march.material.uniforms;
    if (clouds.kind !== 'Heaps') {
      const { from, over } = fieldRange(map, clouds.cover);
      own.layer.value.z = from;
      own.layer.value.w = over;
    }
    own.block.value = this.keep(textureOf(block, { repeats: false }));
    own.map.value = this.keep(textureOf(map));
    if (clouds.shadow > 0) this.shadow = this.keep(textureOf(shadowOf(map, block, clouds.shadow), { isSmall: true }));
    if (thin) {
      high.material.uniforms.high.value = this.keep(textureOf(thin, { isSmall: true }));
      high.material.uniforms.high.value.anisotropy = 4;
      high.renderOrder = ORDER.high;
      renderer.scene.add(high);
    }
    renderer.scene.add(this.over);
  }

  keep(texture) {
    this.textures.push(texture);
    return texture;
  }

  // What stays the same all battle: their heights, and which kinds of thin ones there are how much of.
  shape() {
    const { clouds, view, high } = this,
      { layer, own, eye: from, drift } = this.march.material.uniforms,
      { kind, seed } = clouds;
    view.right.value.w = FORMS[kind];
    view.ahead.value.w = clouds.thick;
    [from.value.w, view.sun.value.w] = clouds.heaps;
    layer.value.set(clouds.from, clouds.to, 0, 1);
    if (kind === 'Heaps') own.value.set(clouds.from, clouds.feet, clouds.flattest, clouds.tallest);
    else if (kind === 'Ceiling') {
      drift.value.w = clouds.feet;
      own.value.set(clouds.from + 10, clouds.feet * 0.63, 90, 260); // (the scraps below it)
    } else own.value.set(clouds.halfX, clouds.halfY, 0, 0);
    this.over.material.uniforms.mode.value.w = clouds.haze;
    if (!high) return;
    const { kinds, place, deck } = high.material.uniforms,
      chances = [0.7548777, 0.5698403, 0.3819661].map(part => share(seed * part)),
      most = Math.max(...chances, 0.01),
      [least, all] = HIGH.some;
    deck.value = clouds.deck * clouds.high;
    if (!clouds.deck)
      kinds.value.set(
        ...chances.map((chance, i) => (clouds.high * [1, 0.75, 0.6][i] * chance) / most),
        least + (all - least) * share(seed * 0.8191725)
      );
    place.value.set(clouds.floor + clouds.highAt, HIGH.wide, 0, 0);
  }

  // Their light and their dark side: as light as the hour is, in the colours of its sun and its haze.
  paint() {
    const { clouds } = this,
      { bright, dim, glare } = this.over.material.uniforms,
      air = lighting.fogTint.value,
      sun = lighting.sunColor.value,
      strongest = Math.max(sun.r, sun.g, sun.b, 0.05),
      light = Math.max(air.r, air.g, air.b, 0.01),
      own = new THREE.Color(...clouds.color);
    if (clouds.kind === 'Heaps') {
      // (as white as the haze is light and warm by the sun; in a land with a light of its own they have that, in a
      // dark one most of all)
      const white = Math.min(BRIGHTEST, light * 1.12 + 0.03),
        ofLand = Math.min(0.9, 2 * (1 - Math.min(air.r, air.g, air.b) / light)) * (1 - 0.5 * Math.min(1, light));
      bright.value.setRGB(...['r', 'g', 'b'].map(part => white * (0.72 + (0.28 * sun[part]) / strongest)));
      bright.value.multiply(new THREE.Color(1, 1, 1).lerp(air.clone().multiplyScalar(1 / light), ofLand)).multiply(own);
      const spare = Math.max(0.05, 0.99 - Math.max(...bright.value.toArray()));
      glare.value.copy(sun).multiplyScalar(Math.min(spare, 0.35 * Math.min(1, light + 0.1)) / strongest);
    } else {
      bright.value.copy(air).multiply(own);
      glare.value.setRGB(0, 0, 0); // (they hide the sun)
    }
    dim.value.copy(air).multiplyScalar(clouds.dark).multiply(own);
    if (!this.high) return;
    const thin = this.high.material.uniforms;
    thin.bright.value.copy(bright.value);
    if (!clouds.deck)
      thin.bright.value.lerp(new THREE.Color(1, 1, 1), 0.35 * Math.min(1, light)).lerp(air, 0.55 * (1 - Math.min(1, light * DARK_LIGHT)));
    thin.dim.value.copy(thin.bright.value).multiplyScalar(clouds.deck ? Math.min(1, clouds.dark + 0.2) : 0.86);
    thin.glare.value.copy(glare.value);
  }

  // time: of the battle; flash: how strong the lightning is now; mesh: the ground (groundmesh.js) their shadows lie on
  step(time, flash, mesh) {
    const { clouds, renderer, over, high } = this,
      { drift, layer } = this.march.material.uniforms,
      [x, y] = driftAt(clouds, time);
    drift.value.x = x;
    drift.value.y = y;
    drift.value.z = -time * RISING;
    if (high) [high.material.uniforms.place.value.z, high.material.uniforms.place.value.w] = driftAt(clouds, time, HIGH.pace);
    if (this.shadow && this.detail) {
      if (this.groundShadow === undefined) this.groundShadow = mesh.material.uniforms.clouds.value;
      const sun = lighting.sunDir.value,
        // (their middle, seen from the ground along the sun)
        up = (layer.value.x + 0.2 * (layer.value.y - layer.value.x) - clouds.ground) / Math.max(0.25, sun.z);
      mesh.shadeWith(this.shadow, x + sun.x * up, y + sun.y * up, MAP_WIDE);
    } else if (this.groundShadow !== undefined && mesh.material.uniforms.clouds.value === this.shadow) {
      // (the graphics setting was turned down in the battle)
      mesh.shadeWith(this.groundShadow, 0, 0, MAP_WIDE);
    }
    const lit = over.material.uniforms.flash.value,
      isFlashing = flash > 0.02;
    // (each flash somewhere else in the cloud)
    if (isFlashing && !this.wasFlashing) {
      const way = Math.random() * Math.PI * 2,
        away = FLASH.near + Math.random() * (FLASH.far - FLASH.near);
      lit.x = renderer.camera.position.x + Math.cos(way) * away;
      lit.y = renderer.camera.position.y + Math.sin(way) * away;
    }
    this.wasFlashing = isFlashing;
    lit.w = flash * FLASH.strength;
  }

  get detail() {
    return this.isGone ? null : DETAIL[clamp(gfx.shader | 0, 0, DETAIL.length - 1)];
  }

  // Before the frame is drawn: their picture, from where the camera is.
  draw(drawer) {
    const { detail, over, high } = this;
    over.visible = !!detail;
    if (high) high.visible = !!detail;
    if (!detail) return;
    this.sizeTo(drawer, detail.smaller);
    this.look(this.renderer.camera, detail.longer);
    const isKnown = drawer === this.renderer.gpu && drawer.softOn !== false && gfx.soft !== false,
      layers = isKnown ? 2 : LAYERS,
      { mode } = over.material.uniforms,
      before = drawer.getRenderTarget();
    over.geometry.instanceCount = layers;
    mode.value.set(layers, 1 / layers, isKnown ? 1 : 0, mode.value.w);
    drawer.setRenderTarget(this.targets[0]);
    drawer.render(this.first, this.camera);
    drawer.setRenderTarget(this.targets[1]);
    drawer.render(this.second, this.camera);
    drawer.setRenderTarget(before);
  }

  sizeTo(drawer, smaller) {
    const size = drawer.getDrawingBufferSize(new THREE.Vector2()),
      [width, height] = [size.x, size.y].map(side => Math.max(8, Math.round(side / smaller)));
    if (!this.targets.length) {
      this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(width, height, { depthBuffer: false }));
      this.even.material.uniforms.low.value = this.targets[0].texture;
      this.over.material.uniforms.low.value = this.targets[1].texture;
    }
    for (const target of this.targets) if (target.width !== width || target.height !== height) target.setSize(width, height);
  }

  // The way from the eye through the middle of the picture, and how far it goes on to its right and its upper edge.
  look(camera, longer) {
    camera.updateMatrixWorld();
    const { right, up, ahead, sun } = this.view,
      { elements } = camera.matrixWorld,
      [across, along] = [1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]],
      set = (vector, x, y, z) => Object.assign(vector.value, { x, y, z });
    set(right, elements[0] * across, elements[1] * across, elements[2] * across);
    set(up, elements[4] * along, elements[5] * along, elements[6] * along);
    right.value.w = FORMS[this.clouds.kind] + (longer - 1) / 2;
    set(ahead, -elements[8], -elements[9], -elements[10]);
    set(sun, ...lighting.sunDir.value.toArray());
    eye.setFromMatrixPosition(camera.matrixWorld);
    this.pass(eye);
    set(this.march.material.uniforms.eye, eye.x, eye.y, eye.z);
    for (const mesh of [this.over, this.high]) mesh?.material.uniforms.eye.value.copy(eye);
  }

  // How far the eye has come through them, the way it looks. A turn alone does not count: the planes of the steps turn with it.
  pass(eye) {
    const { drift, up } = this.march.material.uniforms,
      ahead = this.view.ahead.value,
      place = [eye.x + drift.value.x, eye.y + drift.value.y, eye.z + drift.value.z],
      [x, y, z] = place.map((value, i) => value - (this.eyeWas || place)[i]),
      gone = up.value.w + x * ahead.x + y * ahead.y + z * ahead.z;
    up.value.w = ((gone % PLANES) + PLANES) % PLANES;
    this.eyeWas = place;
  }

  dispose() {
    this.isGone = true;
    for (const stop of this.stops) stop();
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const texture of [...this.textures, ...this.targets]) texture.dispose();
  }
}
