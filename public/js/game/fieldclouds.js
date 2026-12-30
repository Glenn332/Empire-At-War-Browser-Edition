// Nebulae and ion storms as solid clouds that craft fly through, for modes with <Solid_Cloud> (spacefields.js). The game
// draws them as flat skins or puffs, made for a camera far above them. main.js hands each field over as it places the map,
// and render.js calls `frame` before each picture. Only the look changes: what a field does is in sim.js updateFields.
//
// A cloud is worked out once in slices, and each line of sight then goes through them (fieldcloudmaterials.js). Clouds with
// the same colours and shape share their slices.
import * as THREE from 'three';
import { texturesReady } from '../dds.js';
import { gfx } from '../gfx.js';
import { lighting } from '../model.js';
import { loadParticles } from '../particles.js';
import { CloudDepth, depthShare } from './fieldclouddepth.js';
import { cloudMaterial, fillMaterial } from './fieldcloudmaterials.js';
import { measureField } from './spacefields.js';

// By the texture setting: steps along a line of sight, and dots across a slice.
const DETAIL = [
  { steps: 36, side: 192 },
  { steps: 30, side: 160 },
  { steps: 24, side: 128 }
];
const LARGEST_SHAPE = 420; // units
const LEAST_STEPS = 8;
const MANY = 3; // with more clouds than this in the battle each takes fewer steps
const BRIGHTNESS = 1.2;
const HAZE = 0.2; // how far off the eye a cloud begins for one inside it, as a share of the cloud
const COLORS_SIDE = 32;
const GRAY = 0.18;
const DARKEST = 0.14;

const REACH = 1.45; // how far the ball it is made in reaches past the field, for its bulges and wisps, in times the field

const { smoothstep } = THREE.MathUtils;

const repeating = (data, side) => {
  const texture = new THREE.DataTexture(data, side, side);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
};

// Numbers in a square, each beside the one a layer above it, so that one look gives noise in three directions.
function grainMap() {
  const side = 256,
    numbers = new Uint8Array(side * side),
    data = new Uint8Array(side * side * 4);
  for (let i = 0, last = 77231; i < numbers.length; i++) numbers[i] = (last = (last * 48271) % 2147483647) >>> 22;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++)
      data.set([numbers[y * side + x], numbers[((y + 239) % side) * side + ((x + 37) % side)], 0, 255], (y * side + x) * 4);
  return repeating(data, side);
}

// A picture with patches of each of these colours (0 to 255), for a cloud without a picture of its own.
export function patches(colors) {
  const data = new Uint8Array(COLORS_SIDE * COLORS_SIDE * 4);
  for (let y = 0; y < COLORS_SIDE; y++)
    for (let x = 0; x < COLORS_SIDE; x++) {
      const a = (x / COLORS_SIDE) * Math.PI * 2,
        b = (y / COLORS_SIDE) * Math.PI * 2,
        sum = [0, 0, 0];
      let all = 0;
      colors.forEach((color, i) => {
        // (wide patches that run into one another: a narrow one would show as a line)
        const share = Math.exp(1.6 * (Math.sin(a + i * 2.4 + 1.3 * Math.sin(b + i)) + Math.cos(b - a + i * 1.7)));
        all += share;
        for (let k = 0; k < 3; k++) sum[k] += share * color[k];
      });
      // (with dark places, as the pictures of the game have, or the cloud would be one bright ball)
      const wave = 0.5 + 0.5 * Math.sin(2 * a + 1.7 * Math.sin(3 * b)) * Math.cos(3 * b - a + Math.sin(2 * a)),
        dim = DARKEST + (1 - DARKEST) * wave * wave * (3 - 2 * wave);
      data.set([...sum.map(value => Math.min(255, (value / all) * dim)), 255], (y * COLORS_SIDE + x) * 4);
    }
  return repeating(data, COLORS_SIDE);
}

// A colour of the row, and two near it, or the cloud would look like one flat paint.
const shadesOf = ([r, g, b]) =>
  [
    [r, g, b],
    [r * 0.55, g * 0.7, b],
    [r, g * 0.8, b * 0.6]
  ].map(color => color.map(value => value * 255));

// A little nearer to grey: the colours of thin puffs are too strong for a body one is inside of.
const softer = color => {
  const middle = (color[0] + color[1] + color[2]) / 3;
  return color.map(value => value + (middle - value) * GRAY);
};

// The parts of an effect a cloud takes the place of: its puffs and its glow. Flashes and what hangs on them stay.
const isPuff = emitter => !emitter.slave && !emitter.trail && emitter.lifetime >= 1;
// What is left of them. A flash that lightning hangs on has to stay for it, but without a size: its card is a ring from near by.
export const lightningOf = emitters =>
  emitters
    .filter(emitter => !isPuff(emitter))
    .map(emitter =>
      emitter.trail ? { ...emitter, tracks: emitter.tracks.map((track, k) => (k === 4 ? new Float32Array(track.length) : track)) } : emitter
    );
const colorsOf = effect =>
  effect.emitters
    .filter(emitter => isPuff(emitter) && emitter.lifetime < 100)
    .map(({ tracks }) => softer([0, 1, 2].map(k => tracks[k].reduce((sum, value) => sum + value, 0) / tracks[k].length)));

const _back = new THREE.Matrix4();

// In WebGL: from where to the very back what is drawn next lies, for the depth test. (WebGPU: gpu/programs-fieldclouds.js)
const BACK = 0.9999999;
const layDepth = (drawer, from) => drawer.isWebGLRenderer && drawer.getContext().depthRange(from, 1);

export class FieldClouds {
  // renderer: of the battle (render.js); rows: by kind, from readSpaceFields
  static async create(renderer, rows) {
    if (renderer.gpu) await import('../gpu/programs-fieldclouds.js');
    return new FieldClouds(renderer, rows);
  }

  constructor(renderer, rows) {
    Object.assign(this, { renderer, rows });
    this.detail = DETAIL[Math.min(gfx.texMip | 0, DETAIL.length - 1)];
    this.grain = grainMap();
    this.fields = []; // those drawn as clouds
    this.clouds = [];
    this.fills = new Map();
    this.pictures = new Map();
    this.depth = new CloudDepth();
    this.share = 0; // how much the depth counts, in WebGL
    this.warm = null;
    this.isReady = this.isGone = false;
    texturesReady().then(() => (this.isReady = true));
  }

  // A field of the battle and the unit that shows it.
  add(field, unit) {
    const row = this.rows[field.ion ? 'Ion_Storm' : 'Nebula'];
    if (!row || !(field.ion || field.nebula)) return;
    this.fields.push(field);
    const skins = [];
    unit.obj.traverse(mesh => mesh.isMesh && mesh.material?.defines?.NEBULA && skins.push(mesh));
    const body = { ...field };
    if (!body.h) {
      Object.assign(body, { z: unit.obj.position.z, h: field.r });
      measureField(body, unit);
    }
    const own = row.color && this.picture(row.color.join(), () => shadesOf(row.color));
    const effects = unit.pendingProxies;
    if (!row.lightning) unit.pendingProxies = [];
    if (skins.length) {
      this.ball(unit, row, body, own || skins[0].material.uniforms.map.value).skins = skins;
      return;
    }
    // one that is only an effect: the cloud takes the place of its puffs
    for (const effect of effects) {
      effect.emitters = lightningOf;
      Promise.resolve(loadParticles(effect.name))
        .then(read => {
          if (!read || unit.dead || this.isGone) return;
          const colors = own || this.picture(effect.name, () => colorsOf(read));
          if (colors) this.ball(unit, row, body, colors);
        })
        .catch(error => console.warn('Solid_Cloud', effect.name, error));
    }
  }

  // Whether a craft is in a field that is drawn as a cloud. The kind without a row keeps the look of the game.
  isOver({ x, y }) {
    return this.fields.some(field => (x - field.x) ** 2 + (y - field.y) ** 2 <= field.r ** 2);
  }

  picture(name, colors) {
    if (!this.pictures.has(name)) {
      const list = colors();
      this.pictures.set(name, list.length ? patches(list) : null);
    }
    return this.pictures.get(name);
  }

  // Upright, in the place of the field and as large.
  ball(unit, row, body, map) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      cloudMaterial({
        slices: { value: null },
        grain: { value: this.grain },
        eye: { value: new THREE.Vector3() },
        size: { value: new THREE.Vector3(1, 1, 1) },
        look: { value: new THREE.Vector4(this.detail.steps, BRIGHTNESS, 0.5 / this.detail.side, 1e-4) },
        density: { value: row.density },
        depth: { value: null },
        lens: { value: new THREE.Vector2() },
        known: { value: 0 },
        part: { value: 0 }
      })
    );
    mesh.onBeforeRender = (drawer, scene, camera) => this.readDepth(drawer, camera, mesh.material.uniforms);
    mesh.onAfterRender = drawer => layDepth(drawer, 0);
    mesh.frustumCulled = mesh.visible = false;
    mesh.position.set(body.x, body.y, body.z);
    mesh.scale.set(body.r, body.r, body.h).multiplyScalar(REACH * row.size);
    mesh.updateMatrixWorld(true);
    mesh.material.uniforms.size.value.copy(mesh.scale).divideScalar(LARGEST_SHAPE);
    this.renderer.scene.add(mesh);
    const cloud = { unit, row, mesh, map, skins: [], over: 1, hulls: null };
    this.splitUp(cloud);
    this.clouds.push(cloud);
    // (clouds that lie over one another are each less bright)
    for (const one of this.clouds)
      one.over = this.clouds.filter(
        other => one.mesh.position.distanceTo(other.mesh.position) < Math.max(one.mesh.scale.x, other.mesh.scale.x)
      ).length;
    return cloud;
  }

  // The part of a cloud over hulls (gpu/programs-fieldclouds.js).
  splitUp(cloud) {
    const { mesh } = cloud,
      material = cloudMaterial({ ...mesh.material.uniforms, part: { value: 2 } });
    material.side = THREE.BackSide;
    material.depthFunc = THREE.GreaterDepth;
    cloud.hulls = new THREE.Mesh(mesh.geometry, material);
    cloud.hulls.frustumCulled = cloud.hulls.visible = false;
    cloud.hulls.onBeforeRender = drawer => layDepth(drawer, BACK);
    cloud.hulls.onAfterRender = drawer => layDepth(drawer, 0);
    mesh.add(cloud.hulls);
    cloud.hulls.updateMatrixWorld(true);
  }

  // The slices of a cloud, or null until they are there.
  slicesOf(drawer, { map, unit, mesh }) {
    const size = mesh.material.uniforms.size.value,
      key = [map.uuid, ...size.toArray().map(value => Math.round(value * 2))].join();
    let fill = this.fills.get(key);
    if (!fill) {
      const { side } = this.detail,
        target = new THREE.WebGLRenderTarget(side * 8, side * 12, { depthBuffer: false, generateMipmaps: false }),
        uniforms = {
          map: { value: map },
          grain: { value: this.grain },
          size: { value: size.clone() },
          seed: { value: (unit.id % 53) * 3.7 },
          sun: { value: lighting.sunDir.value.clone() },
          edge: { value: 1 / REACH },
          rough: { value: this.clouds.length > MANY * 4 ? 0 : 2 }
        },
        quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fillMaterial(uniforms));
      quad.frustumCulled = false;
      this.fills.set(key, (fill = { target, quad, scene: new THREE.Scene().add(quad), state: 'waits' }));
      this.draw(drawer, fill);
      // (while its program is still being made nothing is drawn, and a picture that was let go is one flat colour until it is
      // read again, which this drawing asked for: so it is drawn again when both are there)
      const read = Promise.resolve(map.userData.pictures).catch(() => {});
      Promise.all([drawer.settle?.(), read]).then(() => (fill.state = 'again'));
    } else if (fill.state === 'again') {
      this.draw(drawer, fill);
      fill.state = 'done';
      this.free(fill.quad);
    }
    return fill.state === 'done' ? fill.target.texture : null;
  }

  draw(drawer, { target, scene }) {
    const kept = drawer.getRenderTarget();
    drawer.setRenderTarget(target);
    drawer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    drawer.setRenderTarget(kept);
  }

  // From inside a cloud is drawn in another way, whose program takes some pictures to be made: the cloud would be gone for
  // that long. One of no size is drawn that way from the start.
  warmUp({ mesh }) {
    const material = cloudMaterial(mesh.material.uniforms);
    material.side = THREE.BackSide;
    this.warm = new THREE.Mesh(mesh.geometry.clone(), material);
    this.warm.scale.setScalar(0);
    this.warm.frustumCulled = false;
    this.renderer.scene.add(this.warm);
  }

  // Before each picture: from where each cloud is looked at. drawer: what draws it, WebGPU or WebGL.
  frame(drawer, camera) {
    if (!this.isReady) return;
    const isGl = !!drawer.isWebGLRenderer,
      isSplit = isGl ? this.share > 0 : drawer.softOn !== false && gfx.soft !== false,
      few = Math.min(1, Math.sqrt(MANY / Math.max(1, this.clouds.length)));
    let nearest = Infinity;
    for (const cloud of this.clouds) {
      const { unit, mesh, row, skins } = cloud,
        { slices, eye, look, known } = mesh.material.uniforms;
      if (!slices.value) {
        slices.value = this.slicesOf(drawer, cloud);
        if (!slices.value) continue;
      }
      for (const skin of skins) skin.visible = false;
      mesh.visible = !unit.dead && unit.obj.visible;
      if (!mesh.visible) continue;
      if (!this.warm && !isSplit) this.warmUp(cloud);
      const at = eye.value.copy(camera.position).applyMatrix4(_back.copy(mesh.matrixWorld).invert()),
        isInside = Math.max(Math.abs(at.x), Math.abs(at.y), Math.abs(at.z)) < 1.02,
        out = smoothstep(at.length(), 0.6, 1.3);
      // (from inside it fills the screen: fewer steps, and it begins a little way off, or it would be a wall of light)
      look.value.x = Math.max(LEAST_STEPS, Math.round(this.detail.steps * (few * out + 0.34 * (1 - out)) * (isGl && few > 0.5 ? 1.5 : 1)));
      look.value.y = BRIGHTNESS * row.brightness * (0.25 + 0.75 * Math.min(1, Math.sqrt(MANY / cloud.over)));
      look.value.w = 1e-4 + HAZE * (1 - out);
      known.value = 0;
      nearest = Math.min(nearest, at.length());
      mesh.material.uniformsNeedUpdate = true;
      const side = isInside || isSplit ? THREE.BackSide : THREE.FrontSide;
      if (mesh.material.side !== side) {
        mesh.material.side = side;
        mesh.material.needsUpdate = true;
      }
      cloud.hulls.visible = isSplit;
      cloud.hulls.material.uniformsNeedUpdate = true;
      mesh.material.uniforms.part.value = isSplit ? 1 : 0;
    }
    if (!isGl) return;
    // (one copy serves all of them; what the nearest asks for holds from the next picture on)
    if (isSplit) for (const { mesh } of this.clouds) mesh.material.uniforms.known.value = this.share;
    this.share = this.depth.isRefused ? 0 : depthShare(nearest);
  }

  // Only WebGL calls this, as it comes to a cloud.
  readDepth(drawer, camera, { known, depth, lens }) {
    if (!known.value) return;
    depth.value = this.depth.read(drawer);
    if (!depth.value) known.value = 0;
    layDepth(drawer, BACK);
    const { elements } = camera.projectionMatrix;
    lens.value.set(elements[10], elements[14]);
  }

  free(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }

  dispose() {
    this.isGone = true;
    this.depth.dispose();
    for (const { mesh, hulls } of this.clouds) {
      hulls?.material.dispose();
      this.free(mesh);
    }
    for (const { target, quad } of this.fills.values()) {
      target.dispose();
      this.free(quad);
    }
    if (this.warm) this.free(this.warm);
    for (const picture of this.pictures.values()) picture?.dispose();
    this.grain.dispose();
    this.clouds = [];
    this.warm = null;
    this.fills.clear();
    this.pictures.clear();
  }
}
