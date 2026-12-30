// The pictures of photo mode. Every frame of the battle is drawn into a texture, on a standstill many of them from
// slightly different places are added up (smooth edges, and a real depth of field), and the darkroom pass puts the
// result on the screen or, at any size, into a file.
import * as THREE from 'three';
import { PostFX } from './post.js';
import { DEVELOP_FRAG, DEVELOP_VERT, GATHER_FRAG } from './photolens.js';

const SMOOTH_FRAMES = 32, // added up for smooth edges
  BLUR_FRAMES = 160; // and for a depth of field
const LONGEST_WAIT = 600; // frames a picture waits for the graphics card to have everything ready
const MANY_PIXELS = 12e6; // from here on the added frames alone smooth the edges, which saves a lot of memory
const GOLDEN_ANGLE = 2.399963;

const _clear = new THREE.Color();
const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

function halton(index, base) {
  let share = 1,
    value = 0;
  for (let left = index; left > 0; left = Math.floor(left / base)) {
    share /= base;
    value += share * (left % base);
  }
  return value;
}

const makeTarget = (width, height, options = {}) => {
  const target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, ...options });
  target.texture.colorSpace = THREE.NoColorSpace;
  target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
  target.texture.generateMipmaps = false;
  return target;
};

const passMaterial = (fragmentShader, uniforms, options = {}) =>
  new THREE.ShaderMaterial({ vertexShader: DEVELOP_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...options });

export class PhotoPicture {
  // look: the settings of the darkroom (see photosettings.js), read every frame
  constructor(look) {
    this.look = look;
    this.gather = passMaterial(GATHER_FRAG, { map: { value: null } }, {
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor
    });
    this.develop = passMaterial(DEVELOP_FRAG, {
      map: { value: null },
      frame: { value: new THREE.Vector2(1, 1) },
      scale: { value: 1 },
      exposure: { value: 0 },
      contrast: { value: 1 },
      saturation: { value: 1 },
      warmth: { value: 0 },
      vignette: { value: 0 },
      grain: { value: 0 },
      seed: { value: 0 },
      aspect: { value: 1 },
      toning: { value: 0 },
      shade: { value: new THREE.Color(0.5, 0.5, 0.5) },
      light: { value: new THREE.Color(0.5, 0.5, 0.5) }
    });
    this.count = 0;
    this.stillness = '';
    this.order = null;
    this.isReady = false;
    this.frames = 0;
  }

  // The size the battle is drawn at: that of the picture being taken, or the screen's.
  sizeFor(renderer, width, height) {
    if (this.order) return this.order;
    const ratio = renderer.getPixelRatio();
    return { width: Math.max(2, Math.round(width * ratio)), height: Math.max(2, Math.round(height * ratio)) };
  }

  // Makes the battle's own effects draw into this picture. post: those effects, or null for a battle without any.
  aim(post, renderer, width, height) {
    if (!this.canDraw) return post;
    const effects = post || (this.plain ||= new PostFX(renderer)),
      { width: wide, height: high } = this.sizeFor(renderer, width, height);
    effects.r = renderer;
    if (!post && (effects.w !== width || effects.h !== height)) effects.resize(width, height);
    if (this.effects !== effects) this.letGo();
    this.effects = effects;
    this.renderer = renderer;
    if (this.drawn?.width !== wide || this.drawn.height !== high) {
      this.dropTargets();
      this.drawn = makeTarget(wide, high);
      this.count = 0;
    }
    effects.photograph(this.drawn, this.order && wide * high > MANY_PIXELS && this.order.isStill ? 0 : undefined);
    return effects;
  }

  // Where the eye goes for the frame drawn next: { x, y } on the lens, from -1 to 1, and the part of a pixel to shift.
  get shift() {
    if (!this.count) return null;
    const angle = this.count * GOLDEN_ANGLE,
      reach = Math.sqrt(halton(this.count, 2));
    return { lensX: Math.cos(angle) * reach, lensY: Math.sin(angle) * reach, pixelX: halton(this.count, 3) - 0.5, pixelY: halton(this.count, 5) - 0.5 };
  }

  // stillness: changes with everything that changes the picture, null while the battle or the camera moves.
  // hasBlur: whether the lens has a depth of field.
  settle(stillness, hasBlur) {
    if (stillness === null || stillness !== this.stillness) this.count = 0;
    this.stillness = stillness;
    this.wanted = stillness === null ? 1 : hasBlur ? BLUR_FRAMES : SMOOTH_FRAMES;
  }

  // frame: { width, height } the part of the screen the picture takes, 1 for all of it.
  finish(frame, seed) {
    const { effects, renderer, drawn, order } = this;
    if (!effects?.output || effects.output !== drawn) return;
    this.frames++;
    if (!this.waited()) {
      this.count = 0;
      return;
    }
    let source = drawn,
      count = 1;
    if (this.stillness !== null) {
      if (this.count < this.wanted) this.add(drawn);
      source = this.sum;
      count = this.count;
    }
    if (order) {
      order.progress = count / this.wanted;
      if (count < this.wanted) return;
      this.taken ||= makeTarget(drawn.width, drawn.height);
      this.paint(source, count, { width: 1, height: 1 }, seed, this.taken);
      // (painted once more in the next frame if the program for it is only being made now)
      this.isPainted = !renderer.pending?.size;
      return;
    }
    this.paint(source, count, frame, seed, null);
  }

  add(drawn) {
    const { renderer, effects } = this;
    this.sum ||= makeTarget(drawn.width, drawn.height, { type: THREE.HalfFloatType });
    if (!this.count) {
      renderer.getClearColor(_clear);
      const alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(this.sum);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.setClearColor(_clear, alpha);
    }
    this.gather.uniforms.map.value = drawn.texture;
    effects.pass(this.gather, this.sum);
    this.count++;
  }

  paint(source, count, frame, seed, target) {
    const uniforms = this.develop.uniforms,
      { look } = this;
    uniforms.map.value = source.texture;
    uniforms.scale.value = 1 / count;
    uniforms.frame.value.set(frame.width, frame.height);
    uniforms.aspect.value = source.width / source.height;
    uniforms.seed.value = seed;
    for (const name of ['exposure', 'contrast', 'saturation', 'warmth', 'vignette', 'grain', 'toning']) uniforms[name].value = look[name];
    uniforms.shade.value.setRGB(...look.shade);
    uniforms.light.value.setRGB(...look.light);
    this.effects.pass(this.develop, target);
    this.renderer.setRenderTarget(null);
  }

  // The programs of a new kind of target are made in the background; what is drawn before they are done has holes.
  waited() {
    if (this.isReady && !this.order) return true;
    const { pending, skippedDraws = 0 } = this.renderer,
      isBusy = !!pending?.size || skippedDraws !== this.skippedDraws,
      state = this.order || this;
    this.skippedDraws = skippedDraws;
    state.quiet = isBusy ? 0 : (state.quiet || 0) + 1;
    state.waits = (state.waits || 0) + 1;
    if (state.quiet < 3 && state.waits < LONGEST_WAIT) return false;
    if (!this.order) this.isReady = true;
    return true;
  }

  async load(renderer) {
    if (renderer.device) await Promise.all([import('../gpu/programs-space.js'), import('../gpu/programs-lens.js'), import('../gpu/programs-photo.js')]);
    const geometry = new THREE.PlaneGeometry(2, 2),
      scene = new THREE.Scene();
    for (const material of [this.gather, this.develop]) {
      const quad = new THREE.Mesh(geometry, material);
      quad.frustumCulled = false;
      scene.add(quad);
    }
    await renderer.compileAsync?.(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    geometry.dispose();
    this.canDraw = true;
  }

  // Takes a picture of width x height pixels; resolves to its pixels, top row first.
  // isStill: the battle stands still, so frames can be added up.
  take(width, height, isStill) {
    return new Promise((resolve, reject) => {
      this.count = 0;
      this.order = { width, height, isStill, resolve, reject, progress: 0 };
      const { device } = this.renderer;
      if (device) {
        this.order.scopes = 2;
        device.pushErrorScope('validation');
        device.pushErrorScope('out-of-memory');
      }
    });
  }

  // After the frame went to the graphics card: the finished picture is read back from it.
  read() {
    const { order, taken, renderer } = this;
    if (!order || !this.isPainted) return;
    this.order = this.taken = null;
    this.isPainted = false;
    this.count = 0;
    const { width, height } = taken,
      pixels = new Uint8Array(width * height * 4);
    const problems = order.scopes ? [renderer.device.popErrorScope(), renderer.device.popErrorScope()] : [];
    Promise.all([renderer.readRenderTargetPixelsAsync(taken, 0, 0, width, height, pixels), ...problems])
      .then(([, ...errors]) => {
        const error = errors.find(Boolean);
        if (error) throw new Error(error.message);
        order.resolve({ width, height, pixels: upright(pixels, width, height) });
      })
      .catch(order.reject)
      .finally(() => taken.dispose());
  }

  cancel(error) {
    const { order } = this;
    if (!order) return;
    this.order = null;
    this.taken?.dispose();
    this.taken = null;
    this.isPainted = false;
    this.count = 0;
    if (order.scopes) for (let scope = 0; scope < order.scopes; scope++) this.renderer.device.popErrorScope().catch(() => {});
    order.reject(error);
  }

  dropTargets() {
    this.drawn?.dispose();
    this.sum?.dispose();
    this.drawn = this.sum = null;
  }

  letGo() {
    this.effects?.photograph(null);
    this.effects = null;
    this.dropTargets();
    this.count = 0;
  }

  dispose() {
    this.cancel(new Error('Photo mode was left'));
    this.letGo();
    this.plain?.resize(1, 1);
    this.gather.dispose();
    this.develop.dispose();
  }
}

// The graphics card's rows start at the bottom of the picture.
function upright(pixels, width, height) {
  const out = new Uint8ClampedArray(pixels.length),
    row = width * 4;
  for (let y = 0; y < height; y++) out.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  for (let alpha = 3; alpha < out.length; alpha += 4) out[alpha] = 255;
  return out;
}

export function longestSide(renderer) {
  return clamp(renderer.capabilities?.maxTextureSize || 4096, 2048, 16384);
}

export function pngOf({ width, height, pixels }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The picture could not be packed'))), 'image/png'));
}
