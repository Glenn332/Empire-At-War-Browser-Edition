import * as THREE from '../../vendor/three/build/three.module.js';
import { families, PARAMS } from './programs.js';
import './programs-galactic.js';
import { env, webkit, dropGPU } from './env.js';
import { dropDisposeHandlers } from '../rendererrelease.js';
import { releaseCanvas } from '../canvasrelease.js';

const SLOT = 256;
const SLOTS = 4096;
// Changed slots this near each other go to the card in one write.
const SLOT_GAP = 8;
const PASS = 1280;
const PASSES = 64;
const BONES = 1536;
const ARENA = 8 << 20;
const STAY = 600; // (frames)
const STAY_GAP = 4096; // (bytes)
// (so many things of a block to a bundle: what is made again when one more of them is seen)
const BLOCK_PART = 256;
// In how many passes at most (the picture, a mirror, ...) what one thing was last drawn with is kept (keep).
const KEPT_PASSES = 4;
const MSAA = 4;
const START_WAIT_MS = 5000;
const RESTORE_WAIT_MS = 15000;
const LOSSES = 3;
const LAZY = [
  'mipPipe',
  'mipSampler',
  'softPipes',
  'softGen',
  'lightsNow',
  'lightsFrame',
  'canvasState',
  'pslots',
  'indirect',
  'passT',
  'passOut',
  'sigOut',
  'viewsOut',
  'recsOut',
  'ctx',
  'ctxUse',
  'ctxFrame',
  'last',
  'pass',
  'curLight',
  'lightAt',
  'softNow',
  'retiredPass',
  'scene',
  'camera'
];
const DEPTH = 'depth24plus-stencil8';

const WRAP = {
  [THREE.RepeatWrapping]: 'repeat',
  [THREE.ClampToEdgeWrapping]: 'clamp-to-edge',
  [THREE.MirroredRepeatWrapping]: 'mirror-repeat'
};
const COMPARE = ['never', 'always', 'less', 'less-equal', 'equal', 'greater-equal', 'greater', 'not-equal'];
const STENCIL_FN = {
  [THREE.NeverStencilFunc]: 'never',
  [THREE.LessStencilFunc]: 'less',
  [THREE.EqualStencilFunc]: 'equal',
  [THREE.LessEqualStencilFunc]: 'less-equal',
  [THREE.GreaterStencilFunc]: 'greater',
  [THREE.NotEqualStencilFunc]: 'not-equal',
  [THREE.GreaterEqualStencilFunc]: 'greater-equal',
  [THREE.AlwaysStencilFunc]: 'always'
};
const STENCIL_OP = {
  [THREE.ZeroStencilOp]: 'zero',
  [THREE.KeepStencilOp]: 'keep',
  [THREE.ReplaceStencilOp]: 'replace',
  [THREE.IncrementStencilOp]: 'increment-clamp',
  [THREE.DecrementStencilOp]: 'decrement-clamp',
  [THREE.IncrementWrapStencilOp]: 'increment-wrap',
  [THREE.DecrementWrapStencilOp]: 'decrement-wrap',
  [THREE.InvertStencilOp]: 'invert'
};
const FACTOR = {
  [THREE.ZeroFactor]: 'zero',
  [THREE.OneFactor]: 'one',
  [THREE.SrcColorFactor]: 'src',
  [THREE.OneMinusSrcColorFactor]: 'one-minus-src',
  [THREE.SrcAlphaFactor]: 'src-alpha',
  [THREE.OneMinusSrcAlphaFactor]: 'one-minus-src-alpha',
  [THREE.DstAlphaFactor]: 'dst-alpha',
  [THREE.OneMinusDstAlphaFactor]: 'one-minus-dst-alpha',
  [THREE.DstColorFactor]: 'dst',
  [THREE.OneMinusDstColorFactor]: 'one-minus-dst',
  [THREE.SrcAlphaSaturateFactor]: 'src-alpha-saturated'
};
const EQUATION = {
  [THREE.AddEquation]: 'add',
  [THREE.SubtractEquation]: 'subtract',
  [THREE.ReverseSubtractEquation]: 'reverse-subtract',
  [THREE.MinEquation]: 'min',
  [THREE.MaxEquation]: 'max'
};
const MIP_FILTERS = new Set([
  THREE.NearestMipmapNearestFilter,
  THREE.NearestMipmapLinearFilter,
  THREE.LinearMipmapNearestFilter,
  THREE.LinearMipmapLinearFilter
]);

// Box-filters one level of raw pixels (rows padded to `align` bytes) down so its larger side
// is `cap`, keeping the aspect ratio. Each output pixel averages the source pixels it covers.
export function shrinkPixels(m, comps, float, align, cap) {
  const sw = m.width,
    sh = m.height,
    k = cap / Math.max(sw, sh),
    dw = Math.max(1, Math.floor(sw * k)),
    dh = Math.max(1, Math.floor(sh * k)),
    bpc = float ? 4 : 1,
    srcRow = (Math.ceil((sw * comps * bpc) / align) / bpc) * align,
    dstRow = (Math.ceil((dw * comps * bpc) / align) / bpc) * align,
    Kind = float ? Float32Array : Uint8Array,
    src = new Kind(m.data.buffer, m.data.byteOffset, Math.floor(m.data.byteLength / bpc)),
    out = new Kind(dstRow * dh),
    sum = new Float64Array(comps),
    x0s = new Int32Array(dw + 1);
  for (let x = 0; x <= dw; x++) x0s[x] = Math.min(sw, Math.round((x * sw) / dw));
  for (let y = 0; y < dh; y++) {
    const y0 = Math.min(sh - 1, Math.round((y * sh) / dh)),
      y1 = Math.max(y0 + 1, Math.min(sh, Math.round(((y + 1) * sh) / dh)));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.min(sw - 1, x0s[x]),
        x1 = Math.max(x0 + 1, x0s[x + 1]);
      sum.fill(0);
      for (let sy = y0; sy < y1; sy++) {
        let i = sy * srcRow + x0 * comps;
        for (let sx = x0; sx < x1; sx++) for (let c = 0; c < comps; c++) sum[c] += src[i++];
      }
      const n = (y1 - y0) * (x1 - x0),
        o = y * dstRow + x * comps;
      for (let c = 0; c < comps; c++) out[o + c] = float ? sum[c] / n : Math.round(sum[c] / n);
    }
  }
  return { data: out, width: dw, height: dh };
}

function blendOf(m) {
  if (m.blending === THREE.NoBlending || (m.blending === THREE.NormalBlending && m.transparent === false)) return undefined;
  const add = (s, d, op = 'add') => ({ srcFactor: s, dstFactor: d, operation: op });
  if (m.blending === THREE.CustomBlending) {
    const op = EQUATION[m.blendEquation],
      opA = EQUATION[m.blendEquationAlpha ?? m.blendEquation];
    return {
      color: add(FACTOR[m.blendSrc], FACTOR[m.blendDst], op),
      alpha: add(FACTOR[m.blendSrcAlpha ?? m.blendSrc], FACTOR[m.blendDstAlpha ?? m.blendDst], opA)
    };
  }
  const pre = m.premultipliedAlpha;
  switch (m.blending) {
    case THREE.NormalBlending:
      return pre
        ? { color: add('one', 'one-minus-src-alpha'), alpha: add('one', 'one-minus-src-alpha') }
        : { color: add('src-alpha', 'one-minus-src-alpha'), alpha: add('one', 'one-minus-src-alpha') };
    case THREE.AdditiveBlending:
      return pre
        ? { color: add('one', 'one'), alpha: add('one', 'one') }
        : { color: add('src-alpha', 'one'), alpha: add('src-alpha', 'one') };
    case THREE.SubtractiveBlending:
      return pre
        ? { color: add('zero', 'one-minus-src'), alpha: add('zero', 'one') }
        : { color: add('zero', 'one-minus-src'), alpha: add('zero', 'one') };
    case THREE.MultiplyBlending:
      return pre
        ? { color: add('zero', 'src'), alpha: add('zero', 'src-alpha') }
        : { color: add('zero', 'src'), alpha: add('zero', 'src') };
  }
  return undefined;
}

let attrIds = new WeakMap(),
  nextAttr = 1;
const attrId = a => {
  let id = attrIds.get(a);
  if (!id) attrIds.set(a, (id = nextAttr++));
  return id;
};

// The vertex rows [lo, hi) a geometry changed since its buffer was last built, read from the update ranges of the
// attributes whose version moved; null when that can't be told (an attribute swapped, or changed without ranges)
// and the whole buffer must be rebuilt.
function changedRows(names, attrs, g, count) {
  let lo = count,
    hi = 0;
  for (let i = 0; i < names.length; i++) {
    const a = attrs[names[i][0]];
    if (a !== g.attrs[i]) return null;
    if (!a || a.version === g.versions[i]) continue;
    if (a.isInterleavedBufferAttribute || !a.updateRanges || !a.updateRanges.length) return null;
    for (const r of a.updateRanges) {
      lo = Math.min(lo, Math.floor(r.start / a.itemSize));
      hi = Math.max(hi, Math.min(count, Math.ceil((r.start + r.count) / a.itemSize)));
    }
  }
  return hi > lo ? [lo, hi] : [0, 0];
}

// Puts `size` numbers a row into rows of `stride` numbers, from `at` on. (The usual sizes are written out: this is most of
// the work of a geometry that changes every frame.)
function copyRows(from, size, to, stride, at, first, end) {
  let o = first * stride + at,
    q = first * size;
  if (size === 2)
    for (let i = first; i < end; i++, o += stride, q += 2) {
      to[o] = from[q];
      to[o + 1] = from[q + 1];
    }
  else if (size === 3)
    for (let i = first; i < end; i++, o += stride, q += 3) {
      to[o] = from[q];
      to[o + 1] = from[q + 1];
      to[o + 2] = from[q + 2];
    }
  else if (size === 4)
    for (let i = first; i < end; i++, o += stride, q += 4) {
      to[o] = from[q];
      to[o + 1] = from[q + 1];
      to[o + 2] = from[q + 2];
      to[o + 3] = from[q + 3];
    }
  else for (let i = first; i < end; i++, o += stride) for (let j = 0; j < size; j++) to[o + j] = from[q++];
}

const NOOP_OBJECT = THREE.Object3D.prototype.onBeforeRender,
  NOOP_OBJECT_AFTER = THREE.Object3D.prototype.onAfterRender,
  NOOP_MATERIAL = THREE.Material.prototype.onBeforeRender;

const _proj = new THREE.Matrix4(),
  _frustum = new THREE.Frustum(),
  _v4 = new THREE.Vector4(),
  _cam = new THREE.Vector3();

// (what a family writes of a material: programs.js params: 28 to 30 are where its places are, prepare)
const _look = new Float32Array(32);
// What a thing of a family with `storage` has of its own for each of its many.
const STORED = ['instanceMatrix', 'instanceTint'];
const keptIn = (o, ctx) => {
  const all = o.gpuKept;
  if (all) for (let i = 0; i < all.length; i++) if (all[i].ctx === ctx) return all[i];
  return null;
};
const addsLight = m =>
  m.depthWrite === false && m.blending === THREE.CustomBlending && m.blendSrc === THREE.OneFactor && m.blendDst === THREE.OneFactor;
// Whether any of `o` is in view. (Thousands of things stand where their own lists say: their ball need not be moved first.)
const inView = o => {
  const ball = o.boundingSphere,
    e = o.matrixWorld.elements;
  return ball && e[0] === 1 && e[5] === 1 && e[10] === 1 && e[12] === 0 && e[13] === 0 && e[14] === 0
    ? _frustum.intersectsSphere(ball)
    : _frustum.intersectsObject(o);
};
let geoIds = 0;

const UPLOAD_WAIT_MS = 10000;

// The solid parts in a batch of ships show their outside only, as in the original: its ship shaders leave culling on.
// Asked at every draw, since a mod's own effect, which may want both sides, can load after the batch is made.
const sideOf = (object, material) =>
  object.outsideOnly && !material.transparent && material.side === THREE.DoubleSide && !material.userData.bothSides
    ? THREE.FrontSide
    : material.side;

export class GPURenderer {
  static async open(wait = START_WAIT_MS, acceptAdapter = null) {
    let late = false;
    const within = p =>
      Promise.race([
        p,
        new Promise(r =>
          setTimeout(() => {
            late = true;
            r(null);
          }, wait)
        )
      ]);
    const adapter = navigator.gpu && (await within(navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })));
    if (!adapter || !adapter.features.has('texture-compression-bc')) {
      if (late) console.warn('webgpu: no adapter in ' + wait + ' ms');
      return null;
    }
    if (acceptAdapter && !acceptAdapter(adapter.info)) return null;
    const requiredFeatures = ['texture-compression-bc', 'float32-filterable'].filter(f => adapter.features.has(f));
    // The default device limit is 8192, but mods ship bigger textures (12800x12800 galaxy maps,
    // 16384x8192 planets): ask for whatever the adapter supports. Textures still over it are
    // scaled down at upload.
    const requiredLimits = {};
    const maxDim = adapter.limits?.maxTextureDimension2D;
    if (maxDim > 8192) requiredLimits.maxTextureDimension2D = maxDim;
    // (what all instances of one frame take in one buffer: a very large map's go over the ordinary 128 MB)
    const most = Math.min(adapter.limits?.maxStorageBufferBindingSize || 0, adapter.limits?.maxBufferSize || 0, 1 << 30);
    if (most > 134217728) requiredLimits.maxStorageBufferBindingSize = most;
    if (most > 268435456) requiredLimits.maxBufferSize = most;
    const asked = adapter.requestDevice({ requiredFeatures, requiredLimits });
    const device = await within(asked);
    if (!device) {
      console.warn('webgpu: no device in ' + wait + ' ms');
      asked.then(
        d => d && d.destroy(),
        () => {}
      );
      return null;
    }
    return device;
  }

  static async create(canvas = null, acceptAdapter = null) {
    const device = await GPURenderer.open(START_WAIT_MS, acceptAdapter);
    return device ? new GPURenderer(device, canvas) : null;
  }

  constructor(device, canvas = null) {
    this.depthFormat = DEPTH;
    this.domElement = canvas || document.createElement('canvas');
    this.context = this.domElement.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    if (this.domElement.style) this.domElement.style.transform = 'scaleY(-1)';
    this.autoClear = true;
    // a pass drawn under a later one on the same canvas: keep it in the MSAA target and let the last pass resolve it all once
    this.holdResolve = false;
    // direct canvas uses MSAA unless disabled; PostFX fullscreen quads set canvasFlat to draw 1x directly to the swapchain with no depth
    this.antialias = true;
    this.canvasFlat = false;
    // caller guarantees nothing reads or loads depth/stencil after the pass (never discards depth on depthTexture/depthOnly
    // targets or softSplit pass 1)
    this.discardDepth = false;
    this.sortObjects = true;
    this.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.debug = { checkShaderErrors: false };
    this.info = {
      autoReset: true,
      render: { frame: 0, calls: 0, triangles: 0, points: 0, lines: 0 },
      memory: { geometries: 0, textures: 0 },
      programs: null,
      reset() {
        this.render.calls = 0;
        this.render.triangles = 0;
      }
    };
    this.state = { buffers: { depth: { setMask() {} }, color: { setMask() {} } } };
    this.ratio = 1;
    this.width = 1;
    this.height = 1;
    this.cssViewport = [0, 0, 1, 1];
    this.curViewport = null;
    this.target = null;
    this.losses = 0;
    this.disposed = false;
    this.lost = false;
    this.init(device);
  }

  init(device) {
    this.device = device;
    this.geoId = ++geoIds;
    this.textureBatch = null;
    this.compileBatch = null;
    this.context.configure({
      device,
      format: this.format,
      alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
    });
    this.capabilities = { isWebGL2: true, maxTextureSize: device.limits.maxTextureDimension2D, getMaxAnisotropy: () => 16 };
    this.clears = new Map();
    this.unsupported = new Map();
    this.lists = { opaque: [], transparent: [], items: [], n: 0 };
    this.frameNo = 0;
    this.encoder = null;
    this.canvasTex = null;
    this.capture = null;
    this.textures = new WeakMap();
    this.targets = new WeakMap();
    this.depthViews = new WeakMap();
    this.geos = new WeakMap();
    this.instBufs = new WeakMap();
    this.framedAt = new WeakMap();
    this.geoSeen = new WeakMap();
    this.keyOwners = new WeakMap();
    this.idxOwners = new WeakMap();
    this.geoKeys = new WeakMap();
    this.matState = new WeakMap();
    this.modules = new Map();
    this.pipelines = new Map();
    this.layouts = new Map();
    this.samplers = new Map();
    this.chunks = [];
    this.chunkAt = 0;
    this.arenaObj = null;
    this.retired = [];
    this.retiredSlots = [];
    this.trash = [];
    this.ctxs = new WeakMap();
    this.rec = { vb: [], vo: [] };
    const q = typeof location !== 'undefined' ? location.search : '';
    this.bundles = /[?&]bundle(&|$)/.test(q) || (!webkit && !/[?&]nobundle/.test(q));
    this.bundlesMade = 0;
    this.softOn = !/[?&]nosoft(&|$)/.test(q);
    this.pending = new Set();
    this.passChunk = null;
    this.passAt = 0;
    this.lighting = env.lighting;
    this.setup();
    // An uncaught validation error drops whole frames: log each kind once.
    const seen = new Set();
    device.addEventListener('uncapturederror', e => {
      const text = String(e.error?.message || e.error);
      if (seen.size >= 16 || seen.has(text)) return;
      seen.add(text);
      console.warn('webgpu error:', text);
    });
    device.lost.then(info => {
      if (this.disposed || this.device !== device || info.reason === 'destroyed') return;
      console.warn('webgpu: the graphics device was lost, starting it again', info.message);
      this.lost = true;
      const adapter = device.adapterInfo;
      const chip = [adapter?.vendor, adapter?.architecture, adapter?.description].filter(Boolean).join(' ') || 'unknown';
      const scene = this.sceneName || (typeof window === 'undefined' ? 'render worker' : 'game');
      const detail = `${scene}, frame ${this.frameNo}, ${chip}, ${this.pending.size} pending pipelines, ${this.pslots.used} draw slots`;
      const batch = this.textureBatch;
      const progress = batch ? `, texture uploads ${batch.completed}/${batch.total} complete` : '';
      this.restore(`${detail}${progress}: ${info.message || info.reason}`);
    });
  }

  async restore(reason) {
    if (++this.losses > LOSSES) return dropGPU(`Repeated device loss: ${reason}`);
    // A graphics reset can leave both APIs temporarily unavailable. Allow one more
    // request after a quick failure, without doubling the wait for a hung adapter.
    const started = performance.now();
    const reopen = () => GPURenderer.open(RESTORE_WAIT_MS).catch(() => null);
    let device = await reopen();
    if (!device && !this.disposed && performance.now() - started < 1000) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (!this.disposed) device = await reopen();
    }
    if (this.disposed) {
      device?.destroy();
      return;
    }
    if (!device) return dropGPU(`Could not reopen device: ${reason}`);
    for (const property of LAZY) delete this[property];
    try {
      this.init(device);
    } catch (error) {
      device.destroy();
      return dropGPU(`Could not restore graphics: ${error.message}`);
    }
    this.lost = false;
    console.warn('webgpu: graphics device started again');
  }

  setup() {
    const d = this.device,
      V = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    this.g0 = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: V, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: PASS } },
        { binding: 1, visibility: V, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: V, sampler: { type: 'comparison' } },
        { binding: 3, visibility: V, texture: { sampleType: 'float' } },
        { binding: 4, visibility: V, sampler: { type: 'filtering' } }
      ]
    });
    this.g2 = d.createBindGroupLayout({
      entries: [{ binding: 0, visibility: V, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: SLOT } }]
    });
    this.g3 = d.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }]
    });
    this.arenaObj = this.makeArena(ARENA);
    // what stays in it from frame to frame, at its start (stayed)
    this.stays = true; // (false: all is sent anew every frame, to compare. Turned on again, stay.gen has to go up)
    this.stay = { at: new Map(), used: 0, coming: new Map(), dirty: [], gen: 0 };
    this.blocks = new WeakMap();
    this.recPool = [];
    this.makeSlots(1024);
    this.passChunk = this.makePassChunk(PASSES);
    this.retiredPass = [];
    const tex = (format, dim = '2d', data) => {
      const t = d.createTexture({
        size: [1, 1, 1],
        format,
        dimension: dim === '3d' ? '3d' : '2d',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      if (data) d.queue.writeTexture({ texture: t }, data, { bytesPerRow: data.byteLength }, [1, 1, 1]);
      return t.createView({ dimension: dim });
    };
    this.empty = {
      '2d': tex('rgba8unorm', '2d', new Uint8Array([0, 0, 0, 255])),
      '2d-array': tex('rgba8unorm', '2d-array', new Uint8Array([0, 0, 0, 255])),
      '3d': tex('rgba8unorm', '3d', new Uint8Array([0, 0, 0, 255])),
      'unfilterable-float': tex('rgba32float', '2d', new Float32Array(4))
    };
    this.noDepth = d
      .createTexture({ size: [1, 1], format: DEPTH, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT })
      .createView({ aspect: 'depth-only' });
    this.compareSampler = d.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });
    const n = 1 << 16,
      def = new Float32Array(n * 4);
    for (let i = 3; i < def.length; i += 4) def[i] = 1;
    this.defaults = d.createBuffer({ size: def.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(this.defaults, 0, def);
  }

  setPixelRatio(r) {
    this.ratio = r;
    this.setSize(this.width, this.height, false);
  }
  getPixelRatio() {
    return this.ratio;
  }
  setSize(w, h, style = true) {
    this.width = w;
    this.height = h;
    const c = this.domElement;
    c.width = Math.floor(w * this.ratio);
    c.height = Math.floor(h * this.ratio);
    if (style && c.style) {
      c.style.width = w + 'px';
      c.style.height = h + 'px';
    }
    this.setViewport(0, 0, w, h);
  }
  getDrawingBufferSize(v) {
    return v.set(this.domElement.width, this.domElement.height);
  }
  getRenderTarget() {
    return this.target;
  }
  setRenderTarget(t) {
    this.target = t || null;
    const v = t ? t.viewport : null;
    this.curViewport = t ? [v.x, v.y, v.z, v.w] : this.cssViewport.map(x => x * this.ratio);
  }
  setViewport(x, y, w, h) {
    if (x && x.isVector4) ({ x, y, z: w, w: h } = x);
    this.cssViewport = [x, y, w, h];
    this.curViewport = this.cssViewport.map(k => k * this.ratio);
  }
  getViewport(v) {
    return v.set(...this.cssViewport);
  }
  setClearColor(c, a = 1) {
    const k = (this.clearColorV ||= [0, 0, 0, 1]);
    const col =
      c && c.isColor
        ? c
        : {
            r: 0,
            g: 0,
            b: 0,
            ...(typeof c === 'number' ? { r: ((c >> 16) & 255) / 255, g: ((c >> 8) & 255) / 255, b: (c & 255) / 255 } : {})
          };
    k[0] = col.r;
    k[1] = col.g;
    k[2] = col.b;
    k[3] = a;
  }
  getClearColor(t) {
    const k = this.clearColorV || [0, 0, 0, 1];
    return t.setRGB(k[0], k[1], k[2]);
  }
  getClearAlpha() {
    return (this.clearColorV || [0, 0, 0, 1])[3];
  }
  clear(color = true, depth = true) {
    const c = this.clears.get(this.target) || {};
    c.color ||= color;
    c.depth ||= depth;
    if (color) c.value = (this.clearColorV || [0, 0, 0, 1]).slice();
    this.clears.set(this.target, c);
  }
  clearDepth() {
    this.clear(false, true);
  }
  getContext() {
    return null;
  }
  // Bound the staging memory used by a whole map of textures. Keep each texture
  // together and wait for its batch to finish before sending the next one.
  async uploadTextureBatches(textures) {
    const device = this.device;
    const batch = (this.textureBatch = { completed: 0, total: textures.length });
    const byteLimit = 16 * 1024 * 1024;
    let bytes = 0;
    for (let i = 0; i < textures.length; i++) {
      const texture = textures[i];
      // Uploading can release the pictures immediately.
      const size = texture.mipmaps?.length
        ? texture.mipmaps.reduce((sum, level) => sum + (level.data?.byteLength || 0), 0)
        : texture.image?.data?.byteLength || 0;
      if (bytes && (bytes + size > byteLimit || i - batch.completed >= 64)) {
        await this.uploadsDone(device);
        batch.completed = i;
        bytes = 0;
      }
      if (this.lost || this.disposed || device !== this.device) return;
      if (this.sent(texture)) bytes += size;
    }
    if (bytes) await this.uploadsDone(device);
    batch.completed = textures.length;
  }

  // The graphics card's word that it has the textures sent so far. It only paces the uploads, so a card (or browser)
  // that never gives it does not hold them up for good; after one such wait the rest go without waiting.
  async uploadsDone(device) {
    if (this.uploadsUnpaced) return;
    let timer = 0;
    const late = new Promise(resolve => {
      timer = setTimeout(() => resolve('late'), UPLOAD_WAIT_MS);
    });
    const result = await Promise.race([device.queue.onSubmittedWorkDone().catch(() => {}), device.lost, late]);
    clearTimeout(timer);
    if (result !== 'late') return;
    this.uploadsUnpaced = true;
    console.warn(`webgpu: no answer about sent textures in ${UPLOAD_WAIT_MS} ms, sending the rest without waiting`);
  }

  initTexture(t) {
    this.sent(t);
  }
  // (for the target set now, as a program is made for one kind of picture)
  compile(scene, camera, opts) {
    const upload = !opts || opts.upload !== false;
    const T =
      !this.target && this.canvasFlat
        ? {
            key: 'canvas|' + this.format + '|' + this.depthFormat + (this.antialias ? '|ms' + MSAA : ''),
            format: this.format,
            depthFormat: this.depthFormat,
            hasStencil: true,
            depthOnly: false,
            samples: this.antialias ? MSAA : 1
          }
        : this.targetOf(this.target);
    scene.traverseVisible(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const S = this.stateOf(m);
        if (!S.fam) continue;
        const sides =
          m.transparent === true && m.side === THREE.DoubleSide && m.forceSinglePass === false
            ? [THREE.BackSide, THREE.FrontSide]
            : [sideOf(o, m)];
        const cw = o.matrixWorld.determinant() < 0;
        for (const side of sides) {
          const pipe = this.pipeline(S, m, !!o.isInstancedMesh, side, cw, T);
          // Also warm the fade-enabled variant so fog-of-war reveals and move ghosts never pop solid or invisible.
          if (S.fam.fades && !(m.defines && m.defines.UNLIT)) this.pipeline(S, m, !!o.isInstancedMesh, side, cw, T, true);
          if (upload) for (const t of S.fam.textures(m)) if (t) this.sent(t);
          if (upload && pipe.ready) this.materialGroup(S, m, pipe);
        }
      }
    });
  }
  compileAsync(scene, camera, _shaderScene, opts) {
    this.compile(scene, camera, opts);
    // A camera cut can request many fading materials in the same frame. Compile
    // while each mesh is visible, then wait once for all work in this batch.
    if (!this.compileBatch) {
      const device = this.device;
      this.compileBatch = Promise.resolve().then(() => {
        if (this.disposed || device !== this.device) return;
        this.compileBatch = null;
        return this.settle();
      });
    }
    return this.compileBatch;
  }
  dispose() {
    this.disposed = true;
    try {
      this.context?.unconfigure?.();
    } catch {}
    releaseCanvas(this.domElement);
    this.context = null;
    try {
      this.device?.destroy?.();
    } catch {}
    this.device = null;
    // a render target that outlives the battle (the sky atlas) would keep this renderer, and its last frame's lists
    // the battle's meshes, in memory
    const handlers = new Set([this.onTargetDispose, this.onTextureDispose, this.onGeometryDispose].filter(Boolean));
    if (handlers.size) dropDisposeHandlers(handlers);
    this.lists = { opaque: [], transparent: [], items: [], n: 0 };
    this.clears?.clear?.();
    this.unsupported?.clear?.();
    this.modules?.clear?.();
    this.pipelines?.clear?.();
    this.layouts?.clear?.();
    this.samplers?.clear?.();
    this.pending?.clear?.();
    this.chunks = [];
    this.chunkAt = 0;
    this.retired = [];
    this.retiredSlots = [];
    this.retiredPass = [];
    this.trash = [];
    this.passChunk = null;
    this.arenaObj = null;
    this.stay?.at?.clear?.();
    this.stay?.coming?.clear?.();
    this.stay = null;
    this.blocks = null;
    this.recPool = [];
    this.empty = null;
    this.noDepth = null;
    this.compareSampler = null;
    this.defaults = null;
    this.compileBatch = null;
    this.encoder = null;
    this.canvasTex = null;
    this.capture = null;
    this.target = null;
  }

  // Drops what a finished battle kept on the card, so the next battle on this renderer starts fresh.
  forget() {
    this.lists = { opaque: [], transparent: [], items: [], n: 0 };
    this.framedAt = new WeakMap();
    // (nor has the next one any use for the numbers that were kept, and their places are not in its arena)
    this.stay = { at: new Map(), used: 0, coming: new Map(), dirty: [], gen: (this.stay?.gen || 0) + 1 };
    this.blocks = new WeakMap();
    this.recPool = [];
    if (this.lost || !this.arenaObj || this.arenaObj.cap <= ARENA) return;
    this.later(this.arenaObj.buffer);
    this.arenaObj = this.makeArena(ARENA);
  }
  later(...xs) {
    for (const x of xs) if (x) this.trash.push(x);
  }
  destroyNowOrLater(...xs) {
    if (this.encoder) this.later(...xs);
    else for (const x of xs) x?.destroy();
  }

  // A render target's dispose() lets its GPU textures go now, as WebGL does: shadow maps, the full-screen bloom and
  // scene targets a window resize replaces, portrait targets. Without it they stayed on the card until garbage
  // collection came round to them. A target used again after dispose() is simply made anew.
  dropTarget(t) {
    const s = this.targets.get(t);
    if (!s) return;
    this.targets.delete(t);
    this.clears.delete(t);
    if (this.textures.get(t.texture)?.rt) this.textures.delete(t.texture);
    if (t.depthTexture) this.depthViews.delete(t.depthTexture);
    t.removeEventListener?.('dispose', this.onTargetDispose);
    // a frame being recorded may still use them: they go after it is submitted
    this.destroyNowOrLater(s.color, s.depth, s.multisampled, s.solid?.tex);
  }

  // A texture's dispose() frees its GPU copy now, matching WebGL and dropTarget().
  // A texture used again after dispose() uploads anew (or restores its file pixels).
  dropTexture(t) {
    const e = this.textures.get(t);
    if (!e || e.rt) return;
    this.textures.delete(t);
    t.removeEventListener?.('dispose', this.onTextureDispose);
    if (e.tex) this.destroyNowOrLater(e.tex);
  }

  trackGeoOwner(mapName, key, geo, recordField) {
    if (!key || !geo) return;
    const gk = (this.geoKeys ||= new WeakMap());
    let rec = gk.get(geo);
    // (asked for every draw: a shape that is on record already needs no look through the others that share its key)
    if (rec?.[recordField].has(key)) return;
    const owners = (this[mapName] ||= new WeakMap());
    let set = owners.get(key);
    if (!set) owners.set(key, (set = new Set()));
    let found = false;
    for (const ref of set) {
      const o = ref.deref();
      if (!o) set.delete(ref);
      else if (o === geo) found = true;
    }
    if (!found) set.add(new WeakRef(geo));
    if (!rec) gk.set(geo, (rec = { keys: new Set(), indices: new Set() }));
    rec[recordField].add(key);
  }

  releaseGeoOwner(mapName, key, geo) {
    const owners = this[mapName];
    const set = owners?.get(key);
    if (!set) return false;
    let alive = false;
    for (const ref of set) {
      const o = ref.deref();
      if (!o || o === geo) set.delete(ref);
      else alive = true;
    }
    if (!set.size) owners.delete(key);
    return alive;
  }

  // A geometry's dispose() frees its vertex and index GPU buffers only once no other live geometry shares them.
  dropGeometry(geometry) {
    const rec = this.geoKeys?.get(geometry);
    const keys = rec ? [...rec.keys] : [];
    const fallbackKey = geometry.attributes?.position || geometry;
    if (!keys.includes(fallbackKey)) keys.push(fallbackKey);
    const indices = rec ? [...rec.indices] : [];
    if (geometry.index && !indices.includes(geometry.index)) indices.push(geometry.index);
    const hasSeen = this.geoSeen.delete(geometry);
    this.geoKeys?.delete(geometry);
    geometry.gpuLast = null; // (geometryOf keeps what it was last drawn with there: its buffer goes now)
    geometry.removeEventListener?.('dispose', this.onGeometryDispose);
    const toFree = new Set();
    let touched = hasSeen;
    for (const keyAttr of keys) {
      const byKey = this.geos.get(keyAttr);
      const stillOwned = this.releaseGeoOwner('keyOwners', keyAttr, geometry);
      if (byKey && !stillOwned) {
        touched = true;
        this.geos.delete(keyAttr);
        for (const g of byKey.values()) if (g.buffer) toFree.add(g.buffer);
      }
    }
    for (const idx of indices) {
      const idxBuf = this.instBufs.get(idx);
      const stillOwned = this.releaseGeoOwner('idxOwners', idx, geometry);
      if (idxBuf && !stillOwned) {
        touched = true;
        this.instBufs.delete(idx);
        if (idxBuf.buffer) toFree.add(idxBuf.buffer);
      }
    }
    if (touched && toFree.size) this.destroyNowOrLater(...toFree);
  }

  begin() {
    if (this.encoder) return;
    this.encoder = this.device.createCommandEncoder();
    this.frameNo++;
    this.chunkAt = 0;
    this.passAt = 0;
    this.canvasTex = null;
    for (const c of this.chunks) c.used = 0;
    this.retired.length = 0;
    this.beginStay();
  }

  endFrame() {
    if (!this.encoder) return;
    if (this.lost) {
      this.encoder = null;
      return;
    }
    const q = this.device.queue,
      enc = this.encoder;
    let shot = null;
    if (this.capture && this.canvasTex) {
      const t = this.canvasTex,
        w = t.width,
        h = t.height,
        row = Math.ceil((w * 4) / 256) * 256;
      const buf = this.device.createBuffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      enc.copyTextureToBuffer({ texture: t }, { buffer: buf, bytesPerRow: row }, [w, h]);
      shot = { buf, w, h, row, done: this.capture, bgra: this.format === 'bgra8unorm' };
      this.capture = null;
    }
    for (const c of this.chunks) if (c.used) q.writeBuffer(c.buffer, 0, c.f32, 0, (c.used * SLOT) / 4);
    for (const a of this.retired) {
      if (a.used) q.writeBuffer(a.buffer, 0, a.f32, 0, a.used / 4);
    }
    for (const [P, I, n] of this.retiredSlots) {
      q.writeBuffer(P.buffer, 0, P.f32, 0, (n * SLOT) / 4);
      q.writeBuffer(I.buffer, 0, I.u32, 0, n * 5);
    }
    // (those near each other in one: a write has a cost of its own)
    const parts = [];
    for (const p of this.stay.dirty.sort((x, y) => x[0] - y[0])) {
      const last = parts.at(-1);
      if (last && p[0] - last[1] < STAY_GAP) last[1] = Math.max(last[1], p[1]);
      else parts.push(p);
    }
    for (const [from, to] of [...parts, [this.stay.used, this.arenaObj.used]])
      if (to > from) q.writeBuffer(this.arenaObj.buffer, from, this.arenaObj.f32, from / 4, (to - from) / 4);
    this.stay.dirty.length = 0;
    if (this.pslots.used) this.sendSlots(q);
    for (const [C, n] of this.retiredPass) q.writeBuffer(C.buffer, 0, C.f32, 0, (n * PASS) / 4);
    if (this.passAt) q.writeBuffer(this.passChunk.buffer, 0, this.passChunk.f32, 0, (this.passAt * PASS) / 4);
    q.submit([enc.finish()]);
    this.encoder = null;
    for (const [C] of this.retiredPass) C.buffer.destroy();
    this.retiredPass.length = 0;
    for (const a of this.retired) this.later(a.buffer);
    this.retired.length = 0;
    for (const [P, I] of this.retiredSlots) this.later(P.buffer, I.buffer);
    this.retiredSlots.length = 0;
    for (const x of this.trash) x.destroy();
    this.trash.length = 0;
    if (shot)
      shot.buf.mapAsync(GPUMapMode.READ).then(() => {
        const src = new Uint8Array(shot.buf.getMappedRange()),
          out = new Uint8Array(shot.w * shot.h * 4);
        for (let y = 0; y < shot.h; y++)
          for (let x = 0; x < shot.w; x++) {
            const s = (shot.h - 1 - y) * shot.row + x * 4,
              o = (y * shot.w + x) * 4;
            out[o] = src[s + (shot.bgra ? 2 : 0)];
            out[o + 1] = src[s + 1];
            out[o + 2] = src[s + (shot.bgra ? 0 : 2)];
            out[o + 3] = src[s + 3];
          }
        shot.buf.destroy();
        shot.done({ width: shot.w, height: shot.h, data: out });
      });
  }

  pendingPipelines() {
    return [...this.pending].map(job => job.label || '?');
  }

  async settle() {
    while (this.pending.size) await Promise.all([...this.pending]);
    const d = this.device;
    await Promise.race([d.queue.onSubmittedWorkDone().catch(() => {}), d.lost]);
  }

  readNext() {
    return new Promise(done => {
      this.capture = done;
    });
  }

  async readRenderTargetPixelsAsync(t, x, y, w, h, buffer) {
    const s = this.targets.get(t);
    if (!s || !s.color) return buffer;
    this.begin();
    const row = Math.ceil((w * 4) / 256) * 256,
      buf = this.device.createBuffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this.encoder.copyTextureToBuffer({ texture: s.color, origin: [x, y] }, { buffer: buf, bytesPerRow: row }, [w, h]);
    this.endFrame();
    await buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buf.getMappedRange());
    for (let j = 0; j < h; j++) buffer.set(src.subarray(j * row, j * row + w * 4), j * w * 4);
    buf.destroy();
    return buffer;
  }

  targetOf(t) {
    if (!t) {
      const c = this.domElement,
        w = c.width,
        h = c.height;
      const samples = this.antialias && !this.canvasFlat ? MSAA : 1;
      const hasDepth = !this.canvasFlat;
      let s = this.canvasState;
      if (!s || s.w !== w || s.h !== h || s.samples !== samples || !!s.depth !== hasDepth) {
        if (s) this.later(s.color, s.depth, s.solid?.tex);
        const usage = GPUTextureUsage.RENDER_ATTACHMENT;
        const depthFormat = hasDepth ? this.depthFormat : undefined;
        const color = samples > 1 ? this.device.createTexture({ size: [w, h], format: this.format, sampleCount: samples, usage }) : null;
        const depth = hasDepth
          ? this.device.createTexture({
              size: [w, h],
              format: this.depthFormat,
              sampleCount: samples,
              usage: usage | GPUTextureUsage.TEXTURE_BINDING
            })
          : null;
        s = this.canvasState = {
          depthRead: null,
          w,
          h,
          samples,
          format: this.format,
          color,
          depth,
          depthFormat,
          hasStencil: hasDepth,
          depthOnly: false,
          colorView: color ? color.createView() : null,
          depthView: depth ? depth.createView() : undefined,
          key: 'canvas|' + this.format + '|' + (depthFormat || '') + (samples > 1 ? '|ms' + samples : '')
        };
      }
      return s;
    }
    let s = this.targets.get(t);
    const depthOnly = !!(t.depthOnly && t.depthBuffer);
    const samples = depthOnly || t.depthTexture || !(t.samples > 1) ? 1 : MSAA;
    if (!s || s.w !== t.width || s.h !== t.height || s.samples !== samples || s.depthOnly !== depthOnly) {
      if (s) this.later(s.color, s.depth, s.multisampled, s.solid?.tex);
      else if (typeof t.addEventListener === 'function')
        t.addEventListener('dispose', (this.onTargetDispose ||= ev => this.dropTarget(ev.target)));
      const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC;
      const tx = t.texture,
        format = tx.type === THREE.HalfFloatType ? 'rgba16float' : 'rgba8unorm',
        levels =
          !depthOnly && tx.generateMipmaps && MIP_FILTERS.has(tx.minFilter) ? Math.floor(Math.log2(Math.max(t.width, t.height))) + 1 : 1;
      // gen is unique over every target, so a bind group cached under it (pass groups key on the shadow map's gen)
      // never outlives the textures it was made with
      s = {
        w: t.width,
        h: t.height,
        samples,
        depthOnly,
        format: depthOnly ? undefined : format,
        color: null,
        colorView: null,
        resolve: null,
        multisampled: null,
        gen: (this.targetGen = (this.targetGen || 0) + 1),
        levels
      };
      if (!depthOnly) {
        s.color = this.device.createTexture({ size: [t.width, t.height], format, mipLevelCount: levels, usage });
        if (samples > 1) {
          s.multisampled = this.device.createTexture({
            size: [t.width, t.height],
            format,
            sampleCount: samples,
            usage: GPUTextureUsage.RENDER_ATTACHMENT
          });
          s.colorView = s.multisampled.createView();
          s.resolve = s.color.createView({ baseMipLevel: 0, mipLevelCount: 1 });
        } else s.colorView = s.color.createView({ baseMipLevel: 0, mipLevelCount: 1 });
      }
      s.depthFormat = depthOnly ? 'depth24plus' : t.depthBuffer ? DEPTH : undefined;
      s.hasStencil = s.depthFormat === DEPTH;
      if (t.depthBuffer) {
        s.depth = this.device.createTexture({
          size: [t.width, t.height],
          format: s.depthFormat,
          sampleCount: samples,
          usage: samples > 1 ? GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING : usage
        });
        s.depthView = s.depth.createView();
      }
      s.key = depthOnly ? 'rt|z|' + s.depthFormat : `rt|${format}|` + (t.depthBuffer ? 'd' : '') + (samples > 1 ? '|ms' + samples : '');
      this.targets.set(t, s);
      if (t.depthTexture && s.depth)
        this.depthViews.set(t.depthTexture, { view: s.depth.createView({ aspect: 'depth-only' }), gen: s.gen });
      if (!depthOnly)
        this.textures.set(t.texture, {
          view: levels > 1 ? s.color.createView() : s.resolve || s.colorView,
          gen: s.gen,
          version: t.texture.version,
          rt: true,
          dim: '2d',
          levels
        });
    }
    return s;
  }

  render(scene, camera) {
    if (this.lost) return;
    this.begin();
    if (scene.matrixWorldAutoUpdate === true) scene.updateMatrixWorld();
    if (camera.parent === null && camera.matrixWorldAutoUpdate === true) camera.updateMatrixWorld();
    if (scene.isScene === true && scene.onBeforeRender) scene.onBeforeRender(this, scene, camera, this.target);
    if (this.autoClear) this.clear();
    if (this.info.autoReset) this.info.reset();
    _proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_proj);
    const L = this.lists;
    L.opaque.length = 0;
    L.transparent.length = 0;
    L.n = 0;
    this.project(scene, camera, 0);
    if (this.sortObjects) {
      L.opaque.sort(painterSortStable);
      L.transparent.sort(reversePainterSortStable);
    }
    this.info.render.frame++;
    const T = this.targetOf(this.target),
      owed = this.clears.get(this.target);
    this.clears.delete(this.target);
    if (!this.target) {
      if (!this.canvasTex) this.canvasTex = this.context.getCurrentTexture();
      T.resolve = this.canvasTex.createView();
      if (T.samples === 1) T.colorView = T.resolve;
    }
    const soft = this.softWanted(L.transparent, T);
    this.softNow = soft;
    // (a picture taken in the middle of the pass ends it and begins another, which needs the depth so far)
    const dropDepth =
      this.discardDepth &&
      !T.depthOnly &&
      !(this.target && this.target.depthTexture) &&
      !L.transparent.some(it => this.stateOf(it.material).fam?.copiesScene);
    const depthStore = !soft && dropDepth ? 'discard' : 'store';
    const color = T.depthOnly
      ? null
      : {
          view: T.colorView,
          resolveTarget: T.samples > 1 && !soft && !this.holdResolve ? T.resolve : undefined,
          loadOp: owed && owed.color ? 'clear' : 'load',
          storeOp: 'store',
          clearValue: (owed && owed.value) || [0, 0, 0, 1]
        };
    const pass = this.encoder.beginRenderPass({
      colorAttachments: T.depthOnly ? [] : [color],
      depthStencilAttachment: T.depthView
        ? {
            view: T.depthView,
            depthLoadOp: owed && owed.depth ? 'clear' : 'load',
            depthStoreOp: depthStore,
            depthClearValue: 1,
            ...(T.hasStencil
              ? {
                  stencilLoadOp: owed && owed.depth ? 'clear' : 'load',
                  stencilStoreOp: depthStore,
                  stencilClearValue: 0
                }
              : {})
          }
        : undefined
    });
    this.pass = pass;
    this.passT = T;
    this.last = { pipeline: null, g1: null, g3: null, vb: [], vo: [], ib: null, ref: 0 };
    const vp = this.curViewport;
    if (vp && (vp[0] !== 0 || vp[1] !== 0 || vp[2] !== T.w || vp[3] !== T.h))
      pass.setViewport(vp[0], vp[1], Math.max(1, Math.min(vp[2], T.w - vp[0])), Math.max(1, Math.min(vp[3], T.h - vp[1])), 0, 1);
    this.scene = scene;
    this.camera = camera;
    const ctx = (this.ctx = this.contextOf(camera, T));
    this.ctxGroup(ctx, camera, T);
    pass.setBindGroup(0, ctx.group, [0]);
    this.curLight = this.lighting;
    const O = L.opaque;
    for (let i = 0; i < O.length; ) {
      if (O[i].block !== null) {
        // (one after the other in one go: each time has a cost of its own)
        const all = [];
        while (i < O.length && O[i].block !== null) all.push(...this.blockRun(O[i++].block, ctx).bundles);
        if (all.length) this.playRun({ bundles: all });
        continue;
      }
      if (this.bundles && this.bundleable(O[i])) {
        let j = i + 1;
        while (j < O.length && this.bundleable(O[j])) j++;
        if (j - i >= 2) {
          this.drawRun(O, i, j, ctx);
          i = j;
          continue;
        }
      }
      this.renderObject(O[i++]);
    }
    if (soft) this.softSplit(T, ctx, dropDepth);
    const G = L.transparent,
      steady = it => it.object.instanceMatrix?.gpuStays === true && this.bundleable(it);
    for (let i = 0; i < G.length; ) {
      if (G[i].block !== null) {
        const all = [];
        while (i < G.length && G[i].block !== null) all.push(...this.blockRun(G[i++].block, ctx).bundles);
        if (all.length) this.playRun({ bundles: all });
        continue;
      }
      let j = i;
      if (this.bundles && this.stays) while (j < G.length && steady(G[j])) j++;
      if (j - i >= 2) {
        this.drawRun(G, i, j, ctx);
        i = j;
      } else this.renderObject(G[i++]);
    }
    this.pass.end();
    this.pass = null;
    this.softNow = false;
    if (T.levels > 1) this.mipmaps(T.color, T.levels, this.encoder);
  }

  // A group with `gpuBlock` ({ version, layout, ball }) holds instanced things only, very many of them, whose places have
  // `gpuStays`: a tile's static props or shadow casters. It is not looked through every frame: all of it is drawn as one, material
  // after material, from bundles made once, and only when the version changes is each asked how many of it there are now.
  // (`ball`: the sphere round all of it, if none of it is to be drawn where that is out of view.)
  // This gives them by their order, or null while not all their places are on the card (or if one of them cannot be drawn so):
  // until then it is a group as any. (Of what is see-through only what adds its light: in which order that is done is all one.)
  blockReady(group) {
    const S = this.stay,
      kids = group.children,
      layout = group.gpuBlock.layout || 0;
    const B = this.blocks.get(group);
    if (B && B.gen === S.gen && B.n === kids.length && B.layout === layout) return B.looks;
    let ok = true;
    const looks = new Map();
    for (const o of kids) {
      const tint = o.geometry?.attributes.instanceTint,
        { material } = o;
      if (
        !o.isInstancedMesh ||
        o.outsideOnly ||
        !o.instanceMatrix.gpuStays ||
        !tint?.gpuStays ||
        (material.transparent && !addsLight(material)) ||
        this.stateOf(material).fam?.storage !== true ||
        // (bones have another place on the card in every frame: what is kept would point at whatever lies there next)
        this.stateOf(material).fam.bones?.(material) ||
        !this.bundleable({ object: o, geometry: o.geometry, material, group: null, block: null })
      ) {
        this.blocks.set(group, { gen: S.gen, n: kids.length, layout, looks: null });
        return null;
      }
      for (const a of [o.instanceMatrix, tint])
        if (S.at.get(a)?.src !== a.array) {
          S.coming.set(a, 1);
          ok = false;
        }
      const key = o.renderOrder + (material.transparent ? '+' : ''),
        b = looks.get(key);
      if (b) b.kids.push(o);
      else looks.set(key, { group, material: null, first: null, kids: [o], runs: [] });
    }
    if (!ok) return null;
    const orderOf = ({ material }) => material.userData.sid ?? material.id;
    for (const b of looks.values()) {
      b.kids.sort((x, y) => orderOf(x) - orderOf(y) || x.material.id - y.material.id);
      b.first = b.kids[0];
      b.material = b.first.material;
      b.kids.forEach(({ material }, i) => {
        if (b.runs.at(-1)?.material !== material) b.runs.push({ material, from: i, to: i });
        b.runs.at(-1).to = i + 1;
      });
    }
    this.blocks.set(group, { gen: S.gen, n: kids.length, layout, looks: [...looks.values()] });
    return this.blocks.get(group).looks;
  }

  // What a material of a block has in this pass, asked once a frame. `gen` goes up when any of it changes.
  markOf(material, ctx) {
    ctx.marks ||= new WeakMap();
    let mark = ctx.marks.get(material);
    if (!mark) ctx.marks.set(material, (mark = { material, frame: -1, gen: 0, state: null, g1: null, turn: 0 }));
    return mark;
  }

  freshen(mark, ctx) {
    mark.frame = this.frameNo;
    const state = this.stateOf(mark.material),
      L = this.lookOf(mark.material, ctx);
    if (state === mark.state && (!L || (L.g1 === mark.g1 && L.turn === mark.turn))) return;
    mark.gen++;
    mark.state = state;
    if (L) (mark.g1 = L.g1), (mark.turn = L.turn);
  }

  // The bundles of a block for this pass, in `bundles`.
  blockRun(block, ctx) {
    const S = this.stay,
      P = this.pslots,
      I = this.indirect,
      W = SLOT / 4,
      { kids } = block,
      { version } = block.group.gpuBlock,
      on = [ctx.group, this.arenaObj.group, P.group, I.buffer, this.passT];
    ctx.blocks ||= new WeakMap();
    let st = ctx.blocks.get(block);
    if (!st) {
      st = { version: NaN, done: false, on, runs: [], parts: [], touched: 0, calls: 0, triangles: 0, bundles: [] };
      for (const { material, from, to } of block.runs)
        st.runs.push({ mark: this.markOf(material, ctx), gen: -1, state: null, g1: null, turn: 0, from, to });
      for (let i = 0; i < kids.length; i += BLOCK_PART) st.parts.push({ recs: [], stale: true, bundle: null });
      ctx.blocks.set(block, st);
    }
    if (st.on.some((x, i) => x !== on[i])) for (const p of st.parts) p.stale = true;
    st.on = on;
    // what a material may change from frame to frame
    for (const run of st.runs) {
      const { mark } = run;
      if (mark.frame !== this.frameNo) this.freshen(mark, ctx);
      if (run.gen === mark.gen) continue;
      run.gen = mark.gen;
      const isOther = run.state !== mark.state,
        isSwapped = run.g1 !== mark.g1,
        isTurned = run.turn !== mark.turn;
      run.state = mark.state;
      run.g1 = mark.g1;
      run.turn = mark.turn;
      if (isOther) st.done = false;
      for (let i = run.from; i < run.to; i++) {
        const p = st.parts[Math.floor(i / BLOCK_PART)],
          k = i % BLOCK_PART,
          r = p.recs[k];
        if (!r) continue;
        if (isOther) {
          p.recs[k] = null;
          p.stale = true;
          continue;
        }
        if (isSwapped) (r.g1 = mark.g1), (p.stale = true);
        if (isTurned) {
          run.state.fam.params(mark.material, P.f32, r.slot * W + PARAMS);
          P.written.push(r.slot);
        }
      }
    }
    if (st.version !== version || !st.done) {
      st.version = version;
      st.done = true;
      st.calls = st.triangles = 0;
      for (let i = 0; i < kids.length; i++) {
        const p = st.parts[Math.floor(i / BLOCK_PART)],
          k = i % BLOCK_PART,
          o = kids[i],
          { geometry, material } = o,
          n = o.visible && material.visible ? o.count : 0;
        let r = p.recs[k];
        if (!r) {
          if (!n) continue;
          const q = this.prepare(o, geometry, material, null, material.side, ctx);
          if (!q) {
            st.done = false;
            continue;
          }
          r = p.recs[k] = { ...q, vb: q.vb.slice(), vo: q.vo.slice(), stays: true };
          p.stale = true;
        } else if (n) {
          this.stayed(o.instanceMatrix, n * 16);
          this.stayed(geometry.attributes.instanceTint, n * 4);
        }
        if (r.instances !== n) {
          r.instances = n;
          p.stale = true;
        }
        if (n) {
          st.calls++;
          st.triangles += n * (r.count / 3);
        }
      }
    }
    // (room for more slots was made: all of them are elsewhere now)
    if (this.pslots !== P) return this.blockRun(block, ctx);
    if (this.frameNo - st.touched > STAY / 4) {
      st.touched = this.frameNo;
      for (const o of kids) for (const a of [o.instanceMatrix, o.geometry.attributes.instanceTint]) S.at.get(a).frame = this.frameNo;
    }
    let changed = false;
    for (const p of st.parts) {
      if (!p.stale) continue;
      p.stale = false;
      changed = true;
      for (const r of p.recs) if (r) r.slotGroup = P.group;
      const list = p.recs.filter(r => r && r.instances > 0);
      p.bundle = list.length ? this.bundleOf(list, ctx) : null;
    }
    if (changed) st.bundles = st.parts.map(p => p.bundle).filter(Boolean);
    this.info.render.calls += st.calls;
    this.info.render.triangles += st.triangles;
    return st;
  }

  bundleOf(list, ctx) {
    const T = this.passT,
      enc = this.device.createRenderBundleEncoder({
        colorFormats: T.depthOnly ? [] : [T.format],
        depthStencilFormat: T.depthFormat,
        sampleCount: T.samples
      }),
      last = { pipeline: null, g1: null, g3: null, vb: [], vo: [], ib: null },
      calls = this.info.render.calls,
      tris = this.info.render.triangles;
    enc.setBindGroup(0, ctx.group, [0]);
    for (const r of list) this.encode(enc, r, last, true);
    this.info.render.calls = calls;
    this.info.render.triangles = tris;
    this.bundlesMade++;
    return enc.finish();
  }

  softWanted(list, T) {
    if (!this.softOn || env.soft === false || !T.depth || !list.length || (this.target && this.target.depthTexture)) return false;
    for (const it of list) {
      const S = this.stateOf(it.material);
      if (!S.fam || !S.fam.soft || !S.fam.soft(it.material)) continue;
      const g = it.geometry,
        o = it.object;
      if (o.isInstancedMesh) {
        if (!(o.count > 0)) continue;
      } else if (g.isInstancedBufferGeometry && !(g.instanceCount > 0)) continue;
      const index = g.index,
        pos = g.attributes && g.attributes.position,
        dr = g.drawRange;
      let start = dr.start,
        end = dr.start + dr.count;
      if (it.group !== null) {
        start = Math.max(start, it.group.start);
        end = Math.min(end, it.group.start + it.group.count);
      }
      if (index !== null) {
        start = Math.max(start, 0);
        end = Math.min(end, index.count);
      } else if (pos) {
        start = Math.max(start, 0);
        end = Math.min(end, pos.count);
      }
      if (!(end - start > 0)) continue;
      return true;
    }
    return false;
  }

  softSplit(T, ctx, dropDepth = false) {
    const d = this.device;
    this.pass.end();
    // the depth of what is solid, at half the size, one for each target: a frame can draw soft particles into more than one
    // (the picture a lake mirrors, then the screen)
    if (!T.solid) {
      const sw = Math.max(1, T.w >> 1),
        sh = Math.max(1, T.h >> 1);
      const tex = d.createTexture({
        size: [sw, sh],
        format: 'r32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
      });
      T.solid = { tex, view: tex.createView(), gen: (this.targetGen = (this.targetGen || 0) + 1), id: 0, levels: 1 };
    }
    this.depthViews.set(env.softDepth, T.solid);
    this.softGen = T.solid.gen;
    const ms = T.samples > 1;
    let R = (this.softPipes ||= {})[ms ? 'ms' : 'ss'];
    if (!R) {
      const layout = d.createBindGroupLayout({
        entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', multisampled: ms } }]
      });
      const module = d.createShaderModule({
        code: `@group(0) @binding(0) var dT: ${ms ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'};
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let lim = vec2i(textureDimensions(dT)) - 1;
  let c = vec2i(p.xy) * 2;
  let d00 = textureLoad(dT, min(c, lim), 0);
  let d10 = textureLoad(dT, min(c + vec2i(1, 0), lim), 0);
  let d01 = textureLoad(dT, min(c + vec2i(0, 1), lim), 0);
  let d11 = textureLoad(dT, min(c + vec2i(1, 1), lim), 0);
  return vec4f(min(min(d00, d10), min(d01, d11)), 0.0, 0.0, 1.0);
}`
      });
      R = this.softPipes[ms ? 'ms' : 'ss'] = {
        layout,
        pipe: d.createRenderPipeline({
          layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
          vertex: { module, entryPoint: 'vs' },
          fragment: { module, entryPoint: 'fs', targets: [{ format: 'r32float' }] },
          primitive: { topology: 'triangle-list' }
        })
      };
    }
    if (!T.depthRead || T.depthReadOf !== T.depth) {
      T.depthReadOf = T.depth;
      T.depthRead = T.depth.createView({ aspect: 'depth-only' });
      T.softGroup = d.createBindGroup({ layout: R.layout, entries: [{ binding: 0, resource: T.depthRead }] });
    }
    const rp = this.encoder.beginRenderPass({
      colorAttachments: [{ view: T.solid.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }]
    });
    rp.setPipeline(R.pipe);
    rp.setBindGroup(0, T.softGroup);
    rp.draw(3);
    rp.end();
    this.resumePass(T, ctx, dropDepth);
  }

  // Copies what is drawn so far into the texture (see scenepicture.js), and goes on drawing.
  copyScene(texture) {
    const T = this.passT;
    if (!this.pass) return;
    this.pass.end();
    let copy = this.textures.get(texture);
    if (!copy || copy.w !== T.w || copy.h !== T.h || copy.format !== T.format) {
      if (copy) this.later(copy.tex);
      const tex = this.device.createTexture({
        size: [T.w, T.h],
        format: T.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      copy = { tex, view: tex.createView(), w: T.w, h: T.h, format: T.format, gen: (this.targetGen = (this.targetGen || 0) + 1), version: texture.version, rt: true, dim: '2d', levels: 1 };
      this.textures.set(texture, copy);
    }
    if (T.samples > 1)
      this.encoder.beginRenderPass({ colorAttachments: [{ view: T.colorView, resolveTarget: copy.view, loadOp: 'load', storeOp: 'store' }] }).end();
    else this.encoder.copyTextureToTexture({ texture: T.color || this.canvasTex }, { texture: copy.tex }, [T.w, T.h]);
    this.resumePass(T, this.ctx);
  }

  resumePass(T, ctx, dropDepth = false) {
    const depthStore = dropDepth ? 'discard' : 'store';
    const pass = this.encoder.beginRenderPass({
      colorAttachments: [
        { view: T.colorView, resolveTarget: T.samples > 1 && !this.holdResolve ? T.resolve : undefined, loadOp: 'load', storeOp: 'store' }
      ],
      depthStencilAttachment: T.depthView
        ? {
            view: T.depthView,
            depthLoadOp: 'load',
            depthStoreOp: depthStore,
            ...(T.hasStencil ? { stencilLoadOp: 'load', stencilStoreOp: depthStore } : {})
          }
        : undefined
    });
    this.pass = pass;
    this.last = { pipeline: null, g1: null, g3: null, vb: [], vo: [], ib: null, ref: 0 };
    const vp = this.curViewport;
    if (vp && (vp[0] !== 0 || vp[1] !== 0 || vp[2] !== T.w || vp[3] !== T.h))
      pass.setViewport(vp[0], vp[1], Math.max(1, Math.min(vp[2], T.w - vp[0])), Math.max(1, Math.min(vp[3], T.h - vp[1])), 0, 1);
    pass.setBindGroup(0, ctx.group, [0]);
    this.curLight = this.lighting;
  }

  contextOf(camera, T) {
    let byT = this.ctxs.get(camera);
    if (!byT) this.ctxs.set(camera, (byT = new Map()));
    let list = byT.get(T);
    if (!list) byT.set(T, (list = []));
    if (this.ctxFrame !== this.frameNo) {
      this.ctxFrame = this.frameNo;
      this.ctxUse = new Map();
    }
    const k = this.ctxUse.get(list) || 0;
    this.ctxUse.set(list, k + 1);
    let ctx = list[k];
    if (!ctx) {
      ctx = {
        buffer: this.device.createBuffer({ size: PASS, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        f32: new Float32Array(PASS / 4),
        group: null,
        key: '',
        slots: new WeakMap(),
        runs: new WeakMap()
      };
      list[k] = ctx;
    }
    return ctx;
  }

  ctxGroup(ctx, camera, T) {
    const s = this.fillPass(ctx.f32, 0, camera, T, this.lighting);
    this.device.queue.writeBuffer(ctx.buffer, 0, ctx.f32);
    if (!ctx.group || ctx.key !== s.key) {
      ctx.group = this.passBindGroup(ctx.buffer, s);
      ctx.key = s.key;
    }
  }

  fillPass(f, o, camera, T, L) {
    camera.matrixWorldInverse.toArray(f, o);
    camera.projectionMatrix.toArray(f, o + 16);
    L.shadowMatrix.value.toArray(f, o + 32);
    _cam.setFromMatrixPosition(camera.matrixWorld);
    const v3 = (at, c) => {
      f[o + at] = c.x ?? c.r;
      f[o + at + 1] = c.y ?? c.g;
      f[o + at + 2] = c.z ?? c.b;
    };
    v3(48, _cam);
    f[o + 51] = L.shadowOn.value;
    v3(52, L.sunDir.value);
    f[o + 55] = L.shadowTexel.value;
    v3(56, L.sunColor.value);
    f[o + 59] = L.fowSide.value;
    v3(60, L.fillDir.value);
    f[o + 63] = T.h;
    v3(64, L.fillColor.value);
    f[o + 67] = this.softNow ? 1 : 0;
    v3(68, L.ambient.value);
    v3(72, L.fogTint.value);
    f[o + 76] = L.fogRange.value.x;
    f[o + 77] = L.fogRange.value.y;
    f[o + 78] = L.cloudRange?.value.x || 0;
    f[o + 79] = L.cloudRange?.value.y || 0;
    v3(80, L.fillDir2.value);
    f[o + 83] = L.fillWrap.value;
    v3(84, L.fillColor2.value);
    v3(88, L.sunSpecular.value);
    if (L.shadowTint) v3(220, L.shadowTint.value);
    else f[o + 220] = f[o + 221] = f[o + 222] = -1;
    f.fill(0, o + 224, o + 240);
    if (L.depths) {
      L.depths.value.toArray(f, o + 224);
      L.deepHaze.value.toArray(f, o + 228);
      L.deepShade.value.toArray(f, o + 232);
    }
    if (L.hazeLayers?.value[2]) f.set(L.hazeLayers.value, o + 236);
    const B = env.bolts,
      bn = B && L === this.lighting ? B.boltN.value : 0;
    f[o + 91] = bn;
    for (let i = 0; i < bn; i++) {
      const a = B.boltAt.value[i],
        t = B.boltTint.value[i],
        k = o + 92 + i * 4,
        q = o + 156 + i * 4;
      f[k] = a.x;
      f[k + 1] = a.y;
      f[k + 2] = a.z;
      f[k + 3] = a.w;
      f[q] = t.x;
      f[q + 1] = t.y;
      f[q + 2] = t.z;
      f[q + 3] = t.w;
    }
    const drawingIt = !!this.target && this.target.depthTexture === L.shadowMap.value;
    const sh = drawingIt ? undefined : this.depthViews.get(L.shadowMap.value),
      fow = this.texture(L.fowMap.value, '2d');
    const shadow = sh || { view: this.noDepth, gen: 0 };
    const out = this.passOut || (this.passOut = {});
    out.shadow = shadow;
    out.fow = fow;
    out.fowTex = L.fowMap.value;
    out.key = (sh ? 1 : 0) + '|' + shadow.gen + '|' + fow.gen + '|' + fow.id;
    return out;
  }

  passBindGroup(buffer, s) {
    return this.device.createBindGroup({
      layout: this.g0,
      entries: [
        { binding: 0, resource: { buffer, size: PASS } },
        { binding: 1, resource: s.shadow.view },
        { binding: 2, resource: this.compareSampler },
        { binding: 3, resource: s.fow.view },
        { binding: 4, resource: this.sampler(s.fowTex, s.fow.levels) }
      ]
    });
  }

  lightGroup(camera, T, L) {
    const F = (this.lightsNow ||= new Map());
    if (this.lightsFrame !== this.frameNo) {
      this.lightsFrame = this.frameNo;
      F.clear();
    }
    const seen = F.get(L);
    if (seen && seen.camera === camera && seen.T === T && seen.chunk === this.passChunk) {
      this.lightAt = seen.at;
      return seen.g;
    }
    if (this.passAt === this.passChunk.cap) {
      this.retiredPass.push([this.passChunk, this.passAt]);
      this.passChunk = this.makePassChunk(this.passChunk.cap * 2);
      this.passAt = 0;
    }
    const C = this.passChunk,
      s = this.fillPass(C.f32, (this.passAt * PASS) / 4, camera, T, L),
      G = C.groups;
    let g = G.get(s.key);
    if (!g) G.set(s.key, (g = this.passBindGroup(C.buffer, s)));
    this.lightAt = this.passAt++ * PASS;
    F.set(L, { camera, T, chunk: C, at: this.lightAt, g });
    return g;
  }

  makePassChunk(cap) {
    return {
      cap,
      buffer: this.device.createBuffer({ size: PASS * cap, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      f32: new Float32Array((PASS * cap) / 4),
      groups: new Map()
    };
  }

  project(object, camera, groupOrder) {
    if (object.visible === false) return;
    if (object.gpuBlock !== undefined && this.bundles && this.stays) {
      const { ball } = object.gpuBlock;
      if (ball && object.children[0]?.frustumCulled && !_frustum.intersectsSphere(ball)) return;
      const looks = this.blockReady(object);
      if (looks) {
        // (as far off as the middle of all of it)
        if (ball) _v4.set(ball.center.x, ball.center.y, ball.center.z, 1).applyMatrix4(_proj);
        for (const b of looks)
          this.push(b.first, b.first.geometry, b.material, object.renderOrder, b.material.transparent && ball ? _v4.z : 0, null, b);
        return;
      }
    }
    if (object.layers.test(camera.layers)) {
      if (object.isGroup) groupOrder = object.renderOrder;
      else if (object.isMesh || object.isLine || object.isPoints || object.isSprite) {
        if (object.isMesh && (!object.frustumCulled || inView(object))) {
          const geometry = object.geometry,
            material = object.material;
          if (this.sortObjects) {
            if (object.boundingSphere !== undefined) {
              if (object.boundingSphere === null) object.computeBoundingSphere();
              _v4.copy(object.boundingSphere.center);
            } else {
              if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
              _v4.copy(geometry.boundingSphere.center);
            }
            _v4.w = 1;
            _v4.applyMatrix4(object.matrixWorld).applyMatrix4(_proj);
          }
          if (Array.isArray(material)) {
            for (const group of geometry.groups) {
              const gm = material[group.materialIndex];
              if (gm && gm.visible) this.push(object, geometry, gm, groupOrder, _v4.z, group);
            }
          } else if (material.visible) this.push(object, geometry, material, groupOrder, _v4.z, null);
        } else if (!object.isMesh) this.skip('not a mesh: ' + object.type);
      }
    }
    // (a group of very many may say which of them are shown, and what ball is round all of those)
    if (object.gpuBall !== undefined && !_frustum.intersectsSphere(object.gpuBall)) return;
    const ch = object.gpuShown || object.children;
    for (let i = 0, l = ch.length; i < l; i++) if (ch[i].visible !== false) this.project(ch[i], camera, groupOrder);
  }

  push(object, geometry, material, groupOrder, z, group, block = null) {
    if (
      this.target?.depthOnly &&
      this.target.depthBuffer &&
      (material.depthWrite === false || material.depthTest === false) &&
      !material.stencilWrite
    )
      return;
    const L = this.lists;
    let it = L.items[L.n];
    if (!it)
      L.items[L.n] = it = {
        id: 0,
        object: null,
        geometry: null,
        material: null,
        groupOrder: 0,
        renderOrder: 0,
        z: 0,
        group: null,
        block: null
      };
    L.n++;
    it.id = object.id;
    it.object = object;
    it.geometry = geometry;
    it.material = material;
    it.groupOrder = groupOrder;
    it.renderOrder = object.renderOrder;
    it.z = z;
    it.group = group;
    it.block = block;
    const U = object.userData;
    if (U.sid !== undefined) {
      it.id = U.sid;
      it.groupOrder = U.go;
      it.z = U.z;
    }
    it.mid = material.userData.sid ?? material.id;
    (material.transparent === true ? L.transparent : L.opaque).push(it);
  }

  skip(kind) {
    this.unsupported.set(kind, (this.unsupported.get(kind) || 0) + 1);
  }

  renderObject(it) {
    const { object, geometry, material, group } = it,
      scene = this.scene,
      camera = this.camera;
    if (!object.layers.test(camera.layers)) return;
    object.onBeforeRender(this, scene, camera, geometry, material, group);
    object.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
    material.onBeforeRender(this, scene, camera, geometry, object, group);
    if (material.transparent === true && material.side === THREE.DoubleSide && material.forceSinglePass === false) {
      this.draw(object, geometry, material, group, THREE.BackSide);
      this.draw(object, geometry, material, group, THREE.FrontSide);
    } else this.draw(object, geometry, material, group, sideOf(object, material));
    object.onAfterRender(this, scene, camera, geometry, material, group);
  }

  stateOf(m) {
    let s = this.matState.get(m);
    if (!s || s.version !== m.version) {
      const fam = families.find(f => f.match(m)) || null;
      s = {
        version: m.version,
        fam,
        light: fam && fam.light ? fam.light(m) : null,
        variants: new Map(),
        group: null,
        gens: null,
        block: null
      };
      this.matState.set(m, s);
    }
    return s;
  }

  draw(object, geometry, material, group, side) {
    const r = this.prepare(object, geometry, material, group, side, null);
    if (!r) return;
    const pass = this.pass;
    const light = r.light || this.lighting;
    if (light !== this.curLight) {
      if (light === this.lighting) pass.setBindGroup(0, this.ctx.group, [0]);
      else pass.setBindGroup(0, this.lightGroup(this.camera, this.passT, light), [this.lightAt]);
      this.curLight = light;
    }
    this.encode(pass, r, this.last, false);
  }

  prepare(object, geometry, material, group, side, ctx) {
    const S = this.stateOf(material),
      fam = S.fam;
    if (!fam) {
      this.skip(material.type + (material.isShaderMaterial ? ':' + material.vertexShader.trim().slice(0, 40) : ''));
      return null;
    }
    const index = geometry.index,
      position = geometry.attributes.position,
      dr = geometry.drawRange;
    let start = dr.start,
      end = dr.start + dr.count;
    if (group !== null) {
      start = Math.max(start, group.start);
      end = Math.min(end, group.start + group.count);
    }
    if (index !== null) {
      start = Math.max(start, 0);
      end = Math.min(end, index.count);
    } else if (position) {
      start = Math.max(start, 0);
      end = Math.min(end, position.count);
    }
    const count = end - start;
    if (count < 0 || count === Infinity) return null;
    const instanced = !!object.isInstancedMesh;
    let instances = 1;
    if (instanced) instances = object.count;
    else if (geometry.isInstancedBufferGeometry) {
      let max = Infinity;
      for (const k in geometry.attributes) {
        const a = geometry.attributes[k];
        if (a.isInstancedBufferAttribute) max = Math.min(max, a.meshPerAttribute * a.count);
      }
      instances = Math.min(geometry.instanceCount, max);
    }
    if (!(instances > 0) || count === 0) return null;
    const cw = object.matrixWorld.determinant() < 0;
    const T = this.passT;
    const pipe = this.pipeline(S, material, instanced, side, cw, T);
    if (!pipe || !pipe.ready) return null;
    const r = this.rec;
    r.pipe = pipe;
    r.light = S.light;
    r.g1 = this.materialGroup(S, material, pipe);
    r.stencilRef = material.stencilRef;
    r.indexed = index !== null;
    r.start = start;
    r.count = count;
    r.instances = instances;
    r.vb.length = 0;
    r.vo.length = 0;
    this.vertexBuffers(r, pipe, geometry, object, instances);
    if (r.indexed) {
      const ib = this.indexBuffer(index, geometry);
      r.ib = ib.buffer;
      r.ibFormat = ib.format;
    }
    let f, u, o;
    if (ctx) {
      let k = ctx.slots.get(object);
      if (k === undefined) ctx.slots.set(object, (k = this.slotAlloc()));
      const P = this.pslots;
      f = P.f32;
      u = P.u32;
      o = (k * SLOT) / 4;
      r.slotGroup = P.group;
      r.slotOffset = k * SLOT;
      r.slot = k;
      P.written.push(k);
      const a = this.indirect.u32,
        q = k * 5;
      a[q] = count;
      a[q + 1] = instances;
      a[q + 2] = start;
      a[q + 3] = 0;
      a[q + 4] = 0;
    } else {
      let c = this.chunks[this.chunkAt];
      if (c && c.used === SLOTS) c = this.chunks[++this.chunkAt];
      if (!c) {
        const buffer = this.device.createBuffer({ size: SLOT * SLOTS, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const f32 = new Float32Array((SLOT * SLOTS) / 4);
        c = {
          buffer,
          f32,
          u32: new Uint32Array(f32.buffer),
          used: 0,
          group: this.device.createBindGroup({ layout: this.g2, entries: [{ binding: 0, resource: { buffer, size: SLOT } }] })
        };
        this.chunks[this.chunkAt] = c;
      }
      f = c.f32;
      u = c.u32;
      o = (c.used * SLOT) / 4;
      r.slotGroup = c.group;
      r.slotOffset = c.used++ * SLOT;
      r.slot = -1;
    }
    object.matrixWorld.toArray(f, o);
    if (fam.modelView !== false) object.modelViewMatrix.toArray(f, o + 16);
    fam.params(material, f, o + PARAMS);
    if (pipe.storage) {
      let ib = 0,
        tb = 0,
        bb = 0;
      if (instanced) {
        const m = object.instanceMatrix,
          t = geometry.attributes.instanceTint;
        ib = this.framed(m, m.array, Math.min(m.array.length, instances * 16)).at / 16;
        tb = t ? this.framed(t, t.array, Math.min(t.array.length, instances * 4)).at / 16 : this.tintDefaults(instances);
      }
      if (pipe.bones) {
        const src = fam.boneSource(material);
        if (!src) return null;
        const rows = material.defines.INSTSKIN && material.uniforms.boneTex.value.userData.rows;
        if (rows) bb = this.framedRows(material.uniforms.boneTex.value, rows, instanced ? instances : 1).at / 16;
        else if (material.defines.INSTSKIN)
          bb = this.framed(src, src, Math.min(src.length, ((instanced ? instances : 1) * BONES) / 4)).at / 16;
        else {
          const at = this.arena(BONES / 4);
          this.arenaObj.f32.set(src.length > BONES / 4 ? src.subarray(0, BONES / 4) : src, at / 4);
          bb = at / 16;
        }
      }
      u[o + 60] = ib;
      u[o + 61] = tb;
      u[o + 62] = bb;
    }
    return r;
  }

  encode(enc, r, last, indirect) {
    if (r.pipe.pipeline !== last.pipeline) {
      enc.setPipeline(r.pipe.pipeline);
      last.pipeline = r.pipe.pipeline;
    }
    if (r.pipe.stencil && !indirect && last.ref !== r.stencilRef) {
      enc.setStencilReference(r.stencilRef);
      last.ref = r.stencilRef;
    }
    if (r.g1 !== last.g1) {
      enc.setBindGroup(1, r.g1);
      last.g1 = r.g1;
    }
    enc.setBindGroup(2, r.slotGroup, [r.slotOffset]);
    if (r.pipe.storage && last.g3 !== this.arenaObj.group) {
      enc.setBindGroup(3, this.arenaObj.group);
      last.g3 = this.arenaObj.group;
    }
    for (let i = 0; i < r.vb.length; i++)
      if (last.vb[i] !== r.vb[i] || last.vo[i] !== r.vo[i]) {
        enc.setVertexBuffer(i, r.vb[i], r.vo[i]);
        last.vb[i] = r.vb[i];
        last.vo[i] = r.vo[i];
      }
    if (r.indexed) {
      if (last.ib !== r.ib) {
        enc.setIndexBuffer(r.ib, r.ibFormat);
        last.ib = r.ib;
      }
      // (from a bundle a draw whose number the card reads for itself lets it change without a new bundle, but costs the card
      // many times as much: only for those that do change)
      if (indirect && !r.stays) enc.drawIndexedIndirect(this.indirect.buffer, r.slot * 20);
      else enc.drawIndexed(r.count, r.instances, r.start, 0, 0);
    } else enc.draw(r.count, r.instances, r.start, 0);
    this.info.render.calls++;
    this.info.render.triangles += r.instances * (r.count / 3);
  }

  bundleable(it) {
    const o = it.object,
      m = it.material;
    if (!o.isInstancedMesh || it.group !== null || it.block || it.geometry.index === null) return false;
    if (o.onBeforeRender !== NOOP_OBJECT || o.onAfterRender !== NOOP_OBJECT_AFTER || m.onBeforeRender !== NOOP_MATERIAL) return false;
    const S = this.stateOf(m);
    if (S.fam === null || S.light !== null || (m.transparent === true && m.side === THREE.DoubleSide)) return false;
    // (a family that has its places as vertex buffers: only where they stay, or each frame would have others)
    return S.fam.storage === true || (this.stays && S.fam.modelView === false && o.instanceMatrix.gpuStays === true);
  }

  drawRun(O, i, j, ctx) {
    const camera = this.camera,
      key = O[i].object;
    let run = ctx.runs.get(key);
    const sig = this.sigOut || (this.sigOut = []),
      recs = this.recsOut || (this.recsOut = []);
    sig.length = 0;
    let n = 0;
    for (let k = i; k < j; k++) {
      const { object, geometry, material } = O[k];
      if (!object.layers.test(camera.layers)) continue;
      const kept = this.stays && object.instanceMatrix.gpuStays ? this.keptOf(object, geometry, material, ctx) : null;
      if (kept) {
        recs[n++] = kept;
        sig.push(kept.pipe.pipeline, kept.g1, kept.slot, kept.ib, kept.vb[0], kept.slotGroup, kept.instances, kept.start, kept.count);
        for (let v = 1; v < kept.vb.length; v++) sig.push(kept.vb[v], kept.vo[v]);
        continue;
      }
      const r = this.prepare(object, geometry, material, null, sideOf(object, material), ctx);
      if (!r) continue;
      if (this.stays && object.instanceMatrix.gpuStays) this.keep(object, geometry, material, ctx, r);
      const c = (recs[n] = this.recPool[n] ||= { vb: [], vo: [] });
      c.stays = this.stays && object.instanceMatrix.gpuStays === true;
      c.pipe = r.pipe;
      c.g1 = r.g1;
      c.slotGroup = r.slotGroup;
      c.slotOffset = r.slotOffset;
      c.slot = r.slot;
      c.indexed = true;
      c.stencilRef = r.stencilRef;
      c.ib = r.ib;
      c.ibFormat = r.ibFormat;
      c.count = r.count;
      c.instances = r.instances;
      c.start = r.start;
      c.vb.length = r.vb.length;
      c.vo.length = r.vo.length;
      for (let v = 0; v < r.vb.length; v++) {
        c.vb[v] = r.vb[v];
        c.vo[v] = r.vo[v];
      }
      sig.push(c.pipe.pipeline, c.g1, c.slot, c.ib, c.vb[0], c.slotGroup);
      // (of others the card reads how many there are)
      if (c.stays) sig.push(c.instances, c.start, c.count);
      for (let v = 1; v < c.vb.length; v++) sig.push(c.vb[v], c.vo[v]);
      n++;
    }
    const gens = this.arenaObj.group,
      pg = this.pslots.group,
      ig = this.indirect.buffer;
    let same =
      !!run &&
      run.n === n &&
      run.sig.length === sig.length &&
      run.ctxGroup === ctx.group &&
      run.arena === gens &&
      run.pslots === pg &&
      run.indirect === ig &&
      run.T === this.passT;
    if (same)
      for (let k = 0; k < sig.length; k++)
        if (sig[k] !== run.sig[k]) {
          same = false;
          break;
        }
    // (a bundle costs more to make than its things cost to draw: only once they are as they were in the last frame)
    if (!same) {
      run = { bundle: null, n, sig: sig.slice(), ctxGroup: ctx.group, arena: gens, pslots: pg, indirect: ig, T: this.passT };
      ctx.runs.set(key, run);
      if (this.stays) {
        if (this.curLight !== this.lighting) this.pass.setBindGroup(0, ctx.group, [0]);
        this.curLight = this.lighting;
        for (let k = 0; k < n; k++) this.encode(this.pass, recs[k], this.last, false);
        return;
      }
    }
    if (run.bundle === null) {
      run.bundle = this.bundleOf(recs.slice(0, n), ctx);
    }
    for (let k = 0; k < n; k++) {
      this.info.render.calls++;
      this.info.render.triangles += recs[k].instances * (recs[k].count / 3);
    }
    this.playRun(run);
  }

  // What a thing whose places stay (stayed) was last drawn with in this pass, if all of it is still so: then nothing of it is
  // worked out again, nor sent. Null if it has to be prepared.
  keptOf(object, geometry, material, ctx) {
    const k = keptIn(object, ctx),
      S = this.stay;
    if (!k || k.gen !== S.gen || k.slotGroup !== this.pslots.group || k.material !== material || k.geometry !== geometry) return null;
    const { index, drawRange } = geometry;
    if (k.arena !== null && k.arena !== this.arenaObj) return null;
    for (let i = 0; i < k.own.length; i++) {
      const w = k.own[i],
        a = w.name === 'instanceMatrix' ? object.instanceMatrix : geometry.attributes[w.name];
      if (a !== w.a || a.version !== w.version) return null;
    }
    if (
      k.instances !== object.count ||
      k.index !== index ||
      k.iv !== index.version ||
      k.from !== drawRange.start ||
      k.many !== drawRange.count ||
      k.pv !== geometry.attributes.position.version ||
      (geometry.gpuLast !== k.seen && this.geoSeen.get(geometry)?.get(k.pipe.vertex) !== k.seen)
    )
      return null;
    const L = this.lookOf(material, ctx);
    if (L === null || L.pipe !== k.pipe) return null;
    k.g1 = L.g1;
    if (k.turn !== L.turn) {
      k.turn = L.turn;
      this.stateOf(material).fam.params(material, this.pslots.f32, k.slot * (SLOT / 4) + PARAMS);
      this.pslots.written.push(k.slot);
    }
    for (let i = 0; i < k.own.length; i++) k.own[i].e.frame = this.frameNo;
    return k;
  }

  // Keeps what `object` has just been prepared to, if its places are on the card and nothing else of it changes from frame to frame.
  keep(object, geometry, material, ctx, r) {
    const S = this.stay,
      { fam } = this.stateOf(material);
    if (object.matrixAutoUpdate !== false || fam.modelView !== false || r.pipe.bones) return;
    const own = [];
    for (const name of r.pipe.storage ? STORED : r.pipe.instance.map(i => i[0])) {
      const a = name === 'instanceMatrix' ? object.instanceMatrix : geometry.attributes[name],
        e = a?.gpuStays ? S.at.get(a) : null;
      if (!e || e.src !== a.array || e.version !== a.version) return;
      own.push({ name, a, version: a.version, e });
    }
    const L = this.lookOf(material, ctx);
    if (L === null || L.pipe !== r.pipe) return;
    const { index, drawRange } = geometry;
    // (kept with the thing itself: a look into a list of many thousands took longer than all the rest)
    const all = (object.gpuKept ||= []),
      was = all.findIndex(x => x.ctx === ctx);
    if (was >= 0) all.splice(was, 1);
    else if (all.length >= KEPT_PASSES) all.shift();
    all.push({
      ctx,
      ...r,
      stays: true,
      vb: r.vb.slice(),
      vo: r.vo.slice(),
      material,
      geometry,
      gen: S.gen,
      own,
      // (where its places are vertex buffers they are those of this arena)
      arena: r.pipe.storage ? null : this.arenaObj,
      index,
      iv: index.version,
      pv: geometry.attributes.position.version,
      from: drawRange.start,
      many: drawRange.count,
      seen: geometry.gpuLast,
      turn: L.turn
    });
  }

  // A material's pipeline, pictures and numbers in this pass, worked out once a frame. `turn` goes up when the numbers change.
  lookOf(material, ctx) {
    // (most often it is that of the thing before)
    if (ctx.lookFor === material && ctx.look.frame === this.frameNo) return ctx.look.pipe ? ctx.look : null;
    ctx.looks ||= new WeakMap();
    let L = ctx.looks.get(material);
    ctx.lookFor = material;
    if (L && L.frame === this.frameNo) return (ctx.look = L).pipe ? L : null;
    if (!L) ctx.looks.set(material, (L = { frame: 0, pipe: null, g1: null, params: new Float32Array(_look.length), turn: 0 }));
    ctx.look = L;
    L.frame = this.frameNo;
    const S = this.stateOf(material),
      pipe = this.pipeline(S, material, true, material.side, false, this.passT);
    L.pipe = pipe?.ready ? pipe : null;
    if (!L.pipe) return null;
    L.g1 = this.materialGroup(S, material, pipe);
    _look.set(L.params);
    S.fam.params(material, _look, 0);
    if (_look.some((v, i) => v !== L.params[i])) {
      L.params.set(_look);
      L.turn++;
    }
    return L;
  }

  playRun(run) {
    const pass = this.pass;
    pass.executeBundles(run.bundles || [run.bundle]);
    const L = this.last;
    L.pipeline = null;
    L.g1 = null;
    L.g3 = null;
    L.vb.length = 0;
    L.vo.length = 0;
    L.ib = null;
    L.ref = -1;
    pass.setBindGroup(0, this.ctx.group, [0]);
    this.curLight = this.lighting;
  }

  slotAlloc() {
    const P = this.pslots;
    if (P.used === P.cap) {
      const cap = P.cap * 2,
        f32 = new Float32Array((cap * SLOT) / 4),
        ind = new Uint32Array(cap * 5);
      f32.set(P.f32);
      ind.set(this.indirect.u32);
      this.retiredSlots.push([P, this.indirect, P.used]);
      this.makeSlots(cap, f32, ind, P.used);
    }
    return this.pslots.used++;
  }

  // Most things on the screen are drawn as they were a frame before. Of the slots written this frame only those that
  // differ from what the card holds go to it, neighbours in one write. (A slot not written this frame is not drawn.)
  sendSlots(queue) {
    const { buffer, f32, u32, written, used, cap } = this.pslots,
      { buffer: drawBuffer, u32: draws } = this.indirect,
      words = SLOT / 4,
      sent = this.pslots.sent;
    if (!sent) {
      queue.writeBuffer(buffer, 0, f32, 0, used * words);
      queue.writeBuffer(drawBuffer, 0, draws, 0, used * 5);
      this.pslots.sent = { slots: new Uint32Array(cap * words), draws: new Uint32Array(cap * 5) };
      this.pslots.sent.slots.set(u32.subarray(0, used * words));
      this.pslots.sent.draws.set(draws.subarray(0, used * 5));
      written.length = 0;
      return;
    }
    let changed = 0;
    for (const slot of written)
      if (differs(u32, sent.slots, slot * words, words) || differs(draws, sent.draws, slot * 5, 5)) written[changed++] = slot;
    written.length = changed;
    written.sort((a, b) => a - b);
    for (let i = 0; i < changed; ) {
      const from = written[i];
      let to = from;
      while (++i < changed && written[i] - to <= SLOT_GAP) to = written[i];
      const count = to - from + 1;
      queue.writeBuffer(buffer, from * SLOT, f32, from * words, count * words);
      queue.writeBuffer(drawBuffer, from * 20, draws, from * 5, count * 5);
      sent.slots.set(u32.subarray(from * words, (to + 1) * words), from * words);
      sent.draws.set(draws.subarray(from * 5, (to + 1) * 5), from * 5);
    }
    written.length = 0;
  }

  makeSlots(cap, f32 = new Float32Array((cap * SLOT) / 4), ind = new Uint32Array(cap * 5), used = 0) {
    const d = this.device,
      buffer = d.createBuffer({ size: cap * SLOT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.pslots = {
      buffer,
      f32,
      u32: new Uint32Array(f32.buffer),
      cap,
      used,
      group: d.createBindGroup({ layout: this.g2, entries: [{ binding: 0, resource: { buffer, size: SLOT } }] }),
      written: [], // the slots written this frame
      sent: null // what the card holds of the slots and of their indirect draws, null while it holds nothing
    };
    this.indirect = { buffer: d.createBuffer({ size: cap * 20, usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST }), u32: ind };
  }

  pipeline(S, m, instanced, side, cw, T, forceFades = null) {
    const fam = S.fam,
      flip = (side === THREE.BackSide) !== cw,
      fades = forceFades !== null ? !!forceFades : !!(fam.fades && fam.fades(m)),
      vkey = (instanced ? 1 : 0) | (flip ? 2 : 0) | (side === THREE.DoubleSide ? 4 : 0) | (fades ? 8 : 0);
    let byT = S.variants.get(T.key);
    if (!byT) S.variants.set(T.key, (byT = []));
    let p = byT[vkey];
    if (p !== undefined) {
      if (p && !p.ready && !p.bad && this.syncPipelines) {
        p.pipeline = this.device.createRenderPipeline(p.desc);
        p.ready = true;
      }
      if (p && !p.ready && !p.bad && fam.fades && forceFades === null) {
        const alt = byT[vkey ^ 8];
        if (alt && alt.ready) return alt;
      }
      return p;
    }
    const d = this.device,
      depthOnly = !!T.depthOnly,
      hasFrag = depthOnly ? !!(fam.depthFragment && fam.depthFragment(m, instanced)) : true,
      opts = { fades, depthOnly },
      code = fam.code(m, instanced, opts),
      skey = fam.key(m, instanced, opts);
    let mod = this.modules.get(skey);
    if (!mod) {
      mod = d.createShaderModule({ code, label: skey });
      mod.getCompilationInfo().then(info => {
        for (const e of info.messages) if (e.type === 'error') console.error('webgpu', skey, e.lineNum + ':' + e.linePos, e.message);
      });
      this.modules.set(skey, mod);
    }
    const { vertex, instance } = fam.attributes(m, instanced);
    let stride = 0;
    const attrs = vertex.map(([name, n, loc]) => {
      const a = { shaderLocation: loc, offset: stride, format: n === 1 ? 'float32' : 'float32x' + n };
      stride += n * 4;
      return a;
    });
    const buffers = [{ arrayStride: stride, stepMode: 'vertex', attributes: attrs }];
    for (const [name, n, loc] of instance) {
      if (n === 16)
        buffers.push({
          arrayStride: 64,
          stepMode: 'instance',
          attributes: [0, 1, 2, 3].map(k => ({ shaderLocation: loc + k, offset: k * 16, format: 'float32x4' }))
        });
      else
        buffers.push({
          arrayStride: n * 4,
          stepMode: 'instance',
          attributes: [{ shaderLocation: loc, offset: 0, format: n === 1 ? 'float32' : 'float32x' + n }]
        });
    }
    const storage = !!fam.storage,
      bones = !!(fam.bones && fam.bones(m));
    let layout = this.layouts.get(fam.name);
    if (!layout) {
      const g1 = d.createBindGroupLayout({ entries: fam.layout });
      layout = { g1, pl: d.createPipelineLayout({ bindGroupLayouts: storage ? [this.g0, g1, this.g2, this.g3] : [this.g0, g1, this.g2] }) };
      this.layouts.set(fam.name, layout);
    }
    const depthOn = m.depthTest !== false;
    const desc = {
      layout: layout.pl,
      label: skey,
      vertex: { module: mod, entryPoint: 'vs', buffers },
      primitive: { topology: 'triangle-list', cullMode: side === THREE.DoubleSide ? 'none' : 'back', frontFace: flip ? 'ccw' : 'cw' },
      depthStencil: T.depthFormat
        ? {
            format: T.depthFormat,
            depthWriteEnabled: depthOn && m.depthWrite !== false,
            depthCompare: depthOn ? COMPARE[m.depthFunc] : 'always',
            depthBias: m.polygonOffset ? m.polygonOffsetUnits : 0,
            depthBiasSlopeScale: m.polygonOffset ? m.polygonOffsetFactor : 0
          }
        : undefined,
      multisample: { count: T.samples }
    };
    if (hasFrag)
      desc.fragment = {
        module: mod,
        entryPoint: 'fs',
        targets: depthOnly ? [] : [{ format: T.format, blend: blendOf(m), writeMask: m.colorWrite === false ? 0 : GPUColorWrite.ALL }]
      };
    if (m.stencilWrite && desc.depthStencil && T.hasStencil) {
      const face = {
        compare: STENCIL_FN[m.stencilFunc],
        failOp: STENCIL_OP[m.stencilFail],
        depthFailOp: STENCIL_OP[m.stencilZFail],
        passOp: STENCIL_OP[m.stencilZPass]
      };
      Object.assign(desc.depthStencil, {
        stencilFront: face,
        stencilBack: face,
        stencilReadMask: m.stencilFuncMask,
        stencilWriteMask: m.stencilWriteMask
      });
    }
    const pkey =
      skey +
      '|' +
      JSON.stringify([
        desc.fragment ? desc.fragment.targets : null,
        desc.primitive,
        desc.depthStencil,
        T.samples,
        buffers.map(b => b.arrayStride)
      ]);
    p = this.pipelines.get(pkey);
    if (p && !p.ready && !p.bad && this.syncPipelines) {
      p.pipeline = d.createRenderPipeline(desc);
      p.ready = true;
    }
    if (!p && this.syncPipelines) {
      p = {
        pipeline: d.createRenderPipeline(desc),
        ready: true,
        layout,
        storage,
        bones,
        stride,
        instance,
        vertex,
        stencil: !!(m.stencilWrite && desc.depthStencil && T.hasStencil)
      };
      this.pipelines.set(pkey, p);
    }
    if (!p) {
      p = {
        pipeline: null,
        ready: false,
        layout,
        storage,
        bones,
        stride,
        instance,
        vertex,
        desc,
        stencil: !!(m.stencilWrite && desc.depthStencil && T.hasStencil)
      };
      const job = d.createRenderPipelineAsync(desc).then(
        q => {
          p.pipeline = q;
          p.ready = true;
        },
        e => {
          console.error('webgpu pipeline', skey, e.message);
          p.bad = true;
        }
      );
      job.label = skey;
      this.pending.add(job);
      job.then(() => this.pending.delete(job));
      this.pipelines.set(pkey, p);
    }
    byT[vkey] = p;
    if (p && !p.ready && !p.bad && fam.fades && forceFades === null) {
      const alt = byT[vkey ^ 8];
      if (alt && alt.ready) return alt;
    }
    return p;
  }

  materialGroup(S, m, pipe) {
    const fam = S.fam,
      list = fam.textures(m),
      dims = fam.dims || (fam.dims = fam.layout.filter(e => e.texture));
    if (S.groupFrame === this.frameNo && S.layout === pipe.layout.g1 && (!fam.soft || S.softGen === this.softGen) && sameList(S.texRefs, list)) return S.group;
    S.groupFrame = this.frameNo;
    S.softGen = this.softGen;
    S.texRefs = list;
    const views = this.viewsOut || (this.viewsOut = []);
    let same = !!S.group && S.layout === pipe.layout.g1 && S.gens.length === list.length * 2;
    for (let i = 0; i < list.length; i++) {
      const e = (views[i] = this.texture(list[i], dims[i].texture.viewDimension || '2d', dims[i].texture.sampleType));
      if (same && (S.gens[i * 2] !== e.view || S.gens[i * 2 + 1] !== e.gen)) same = false;
    }
    if (same) {
      if (fam.block) this.fillBlock(S, m);
      return S.group;
    }
    const gens = [];
    for (let i = 0; i < list.length; i++) gens.push(views[i].view, views[i].gen);
    const entries = [];
    dims.forEach((e, i) => {
      entries.push({ binding: e.binding, resource: views[i].view });
      if (fam.layout.find(x => x.binding === e.binding + 1 && x.sampler))
        entries.push({ binding: e.binding + 1, resource: this.sampler(list[i], views[i].levels) });
    });
    if (fam.block) {
      if (!S.block) {
        const size = typeof fam.block.size === 'function' ? fam.block.size(m) : fam.block.size,
          f32 = new Float32Array(size / 4);
        S.block = {
          buffer: this.device.createBuffer({ size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
          f32,
          bits: new Uint32Array(f32.buffer),
          sent: null,
          frame: -1
        };
      }
      entries.push({ binding: fam.layout.find(e => e.buffer).binding, resource: { buffer: S.block.buffer } });
      this.fillBlock(S, m);
    }
    S.group = this.device.createBindGroup({ layout: pipe.layout.g1, entries });
    S.gens = gens;
    S.layout = pipe.layout.g1;
    return S.group;
  }

  // The values of most materials stay the same from frame to frame: only changed ones are sent.
  fillBlock(S, m) {
    const { block } = S;
    if (block.frame === this.frameNo) return;
    block.frame = this.frameNo;
    S.fam.block.fill(m, block.f32);
    if (block.sent && sameBits(block.bits, block.sent)) return;
    if (block.sent) block.sent.set(block.bits);
    else block.sent = block.bits.slice();
    this.device.queue.writeBuffer(block.buffer, 0, block.f32);
  }

  geometryOf(pipe, geometry) {
    const names = pipe.vertex,
      attrs = geometry.attributes;
    // (what it was last drawn with is kept on it: nearly always the same again)
    const last = geometry.gpuLast;
    let byGeo = null,
      seen = last && last.by === this.geoId && last.names === names ? last : null;
    if (!seen) {
      byGeo = this.geoSeen.get(geometry);
      if (!byGeo) {
        this.geoSeen.set(geometry, (byGeo = new Map()));
        if (typeof geometry.addEventListener === 'function')
          geometry.addEventListener('dispose', (this.onGeometryDispose ||= ev => this.dropGeometry(ev.target)));
      }
      seen = byGeo.get(names);
    }
    if (seen) {
      let same = true;
      for (let i = 0; i < names.length; i++) {
        const x = attrs[names[i][0]];
        if (x !== seen.attrs[i] || (x && x.version !== seen.versions[i])) {
          same = false;
          break;
        }
      }
      if (same) {
        geometry.gpuLast = seen;
        return seen.buffer;
      }
    }
    let sig = '';
    for (const [n] of names) {
      const a = attrs[n];
      sig += (a ? attrId(a) + '.' + a.version : '-') + ',';
    }
    const keyAttr = attrs.position || geometry;
    this.trackGeoOwner('keyOwners', keyAttr, geometry, 'keys');
    let byKey = this.geos.get(keyAttr);
    if (!byKey) this.geos.set(keyAttr, (byKey = new Map()));
    const lay = names.map(n => n[0]).join(',');
    let g = byKey.get(lay);
    if (!g || g.sig !== sig) {
      const count = attrs.position ? attrs.position.count : 0,
        stride = pipe.stride / 4,
        rows = Math.max(1, count);
      // A geometry rewritten every frame (the draped selection rings and highlight marks) marks the vertices it
      // changed with update ranges: only those rows are interleaved and sent again, not the whole buffer.
      const span = g && g.data && g.data.length === rows * stride ? changedRows(names, attrs, g, count) : null,
        lo = span ? span[0] : 0,
        hi = span ? span[1] : count,
        data = span ? g.data : new Float32Array(rows * stride);
      let at = 0;
      for (let i = 0; i < names.length; i++) {
        const [n, k] = names[i],
          a = attrs[n];
        // (of rows that are written again, what did not change is in them already)
        if (span && a && a === g.attrs[i] && a.version === g.versions[i]) {
          at += k;
          continue;
        }
        if (a && !a.isInterleavedBufferAttribute && !a.normalized && a.itemSize === k) {
          copyRows(a.array, k, data, stride, at, lo, hi);
        } else if (a)
          for (let i = lo; i < hi; i++)
            for (let j = 0; j < k; j++)
              data[i * stride + at + j] =
                j < a.itemSize ? (j === 0 ? a.getX(i) : j === 1 ? a.getY(i) : j === 2 ? a.getZ(i) : a.getW(i)) : j === 3 ? 1 : 0;
        else if (k === 4) for (let i = lo; i < hi; i++) data[i * stride + at + 3] = 1;
        at += k;
      }
      if (span) {
        if (hi > lo) this.device.queue.writeBuffer(g.buffer, lo * stride * 4, data, lo * stride, (hi - lo) * stride);
      } else if (g && g.buffer.size >= data.byteLength) this.device.queue.writeBuffer(g.buffer, 0, data);
      else {
        if (g) this.later(g.buffer);
        g = { buffer: this.device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }) };
        this.device.queue.writeBuffer(g.buffer, 0, data);
        byKey.set(lay, g);
      }
      g.sig = sig;
      // the interleaved copy is kept only for geometry that is rewritten, so static models hold no second copy
      g.data = names.some(([n]) => attrs[n] && attrs[n].usage === THREE.DynamicDrawUsage) ? data : null;
      g.attrs = names.map(([n]) => attrs[n]);
      g.versions = names.map(([n]) => attrs[n] && attrs[n].version);
    }
    const now = {
      by: this.geoId,
      names,
      attrs: names.map(n => attrs[n[0]]),
      versions: names.map(n => attrs[n[0]] && attrs[n[0]].version),
      buffer: g.buffer
    };
    (byGeo || this.geoSeen.get(geometry)).set(names, now);
    geometry.gpuLast = now;
    return g.buffer;
  }

  arena(floats) {
    const need = Math.ceil((floats * 4) / 256) * 256;
    let a = this.arenaObj;
    if (a.used + need > a.cap) {
      // One draw can span a resize between its transforms, tints and bones.
      // Bundles also bind the newest storage buffer for the entire run. Keep
      // every offset valid there while earlier draws still use the old buffer.
      // (never over what one binding may hold, while what is needed still fits)
      const most = this.device.limits?.maxStorageBufferBindingSize || Infinity,
        replacement = this.makeArena(Math.max(Math.min(Math.max(a.cap * 2, need * 2), most), a.used + need));
      replacement.f32.set(a.f32.subarray(0, a.used / 4));
      replacement.used = a.used;
      this.retired.push(a);
      a = this.arenaObj = replacement;
      if (this.stay.used) this.stay.dirty = [[0, this.stay.used]];
    }
    const at = a.used;
    a.used += need;
    return at;
  }

  makeArena(cap) {
    const buffer = this.device.createBuffer({ size: cap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    return {
      buffer,
      cap,
      used: 0,
      f32: new Float32Array(cap / 4),
      group: this.device.createBindGroup({ layout: this.g3, entries: [{ binding: 0, resource: { buffer } }] })
    };
  }

  // Numbers that seldom change (an attribute with `gpuStays`: whoever writes to it says so by needsUpdate, as for WebGL) are not
  // copied and sent again every frame: from the frame after they are first asked for they have a place of their own at the
  // arena's start, and are sent only when their version changes. Null while they have none.
  stayed(key, n) {
    if (!this.stays) return null;
    const S = this.stay,
      e = S.at.get(key);
    if (!e || e.src !== key.array) {
      S.coming.set(key, 1);
      return null;
    }
    if (e.version !== key.version || e.n < n) {
      this.arenaObj.f32.set(n < e.src.length ? e.src.subarray(0, n) : e.src, e.at / 4);
      S.dirty.push([e.at, e.at + n * 4]);
      e.version = key.version;
      e.n = n;
    }
    e.a = this.arenaObj;
    e.frame = this.frameNo;
    return e;
  }

  // Gives those asked for in the last frame their places, before anything of this one is in the arena.
  beginStay() {
    const S = this.stay;
    let a = this.arenaObj;
    if (S.coming.size || this.frameNo % 256 === 0) {
      // (those nobody has drawn for a while make room, once they are half of it)
      let old = 0;
      for (const e of S.at.values()) if (e.frame < this.frameNo - STAY) old += e.size;
      if (old > S.used / 2) {
        S.at.clear();
        S.used = 0;
        S.gen++;
      }
      const was = S.used,
        drawn = Math.max(0, a.used - S.used);
      for (const key of S.coming.keys()) {
        if (S.at.has(key)) S.gen++;
        const size = Math.ceil(key.array.byteLength / 256) * 256;
        S.at.set(key, { src: key.array, at: S.used, size, version: -1, n: 0, a: null, frame: this.frameNo });
        S.used += size;
      }
      S.coming.clear();
      if (S.used + drawn > a.cap) {
        const need = S.used + drawn,
          most = this.device.limits?.maxStorageBufferBindingSize || Infinity,
          more = this.makeArena(Math.max(need, Math.min(Math.ceil((need * 1.25) / 256) * 256, most)));
        // (with all that has a place already: whoever is drawn from what was kept does not ask for it again)
        more.f32.set(a.f32.subarray(0, was / 4));
        S.dirty = [[0, was]];
        this.later(a.buffer);
        a = this.arenaObj = more;
      }
    }
    a.used = S.used;
  }

  framed(key, src, n) {
    if (key.gpuStays) {
      const e = this.stayed(key, n);
      if (e) return e;
    }
    let e = this.framedAt.get(key);
    if (e && e.frame === this.frameNo && e.a === this.arenaObj && e.n >= n) return e;
    if (!e) this.framedAt.set(key, (e = { frame: 0, n: 0, a: null, at: 0 }));
    e.at = this.arena(n);
    e.a = this.arenaObj;
    e.frame = this.frameNo;
    e.n = n;
    e.a.f32.set(n < src.length ? src.subarray(0, n) : src, e.at / 4);
    return e;
  }

  framedRows(key, rows, n) {
    let e = this.framedAt.get(key);
    if (e && e.frame === this.frameNo && e.a === this.arenaObj && e.n >= (n * BONES) / 4) return e;
    if (!e) this.framedAt.set(key, (e = { frame: 0, n: 0, a: null, at: 0 }));
    const per = BONES / 4;
    e.at = this.arena(n * per);
    e.a = this.arenaObj;
    e.frame = this.frameNo;
    e.n = n * per;
    const f = e.a.f32,
      at = e.at / 4;
    for (let i = 0; i < n; i++) {
      const m = rows[i];
      f.set(m.length > per ? m.subarray(0, per) : m, at + i * per);
    }
    return e;
  }

  tintDefaults(n) {
    const at = this.arena(n * 4),
      f = this.arenaObj.f32;
    for (let i = 0; i < n; i++) {
      f[at / 4 + i * 4] = f[at / 4 + i * 4 + 1] = f[at / 4 + i * 4 + 2] = 0;
      f[at / 4 + i * 4 + 3] = 1;
    }
    return at / 16;
  }

  vertexBuffers(r, pipe, geometry, object, instances) {
    r.vb.push(this.geometryOf(pipe, geometry));
    r.vo.push(0);
    for (const [name] of pipe.instance) {
      const a = name === 'instanceMatrix' ? object.instanceMatrix : geometry.attributes[name];
      if (!a) {
        r.vb.push(this.defaults);
        r.vo.push(0);
        continue;
      }
      const e = this.framed(a, a.array, Math.min(a.array.length, instances * a.itemSize));
      r.vb.push(e.a.buffer);
      r.vo.push(e.at);
    }
  }

  indexBuffer(index, owner = null) {
    if (owner) this.trackGeoOwner('idxOwners', index, owner, 'indices');
    let b = this.instBufs.get(index);
    if (!b || b.version !== index.version) {
      const arr = index.array,
        u32 = arr instanceof Uint32Array,
        bytes = Math.ceil(arr.byteLength / 4) * 4;
      if (!b || b.size < bytes) {
        if (b) this.later(b.buffer);
        b = {
          buffer: this.device.createBuffer({ size: Math.max(4, bytes), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST }),
          size: bytes,
          format: u32 ? 'uint32' : 'uint16'
        };
        this.instBufs.set(index, b);
      }
      const src = u32 || arr instanceof Uint16Array ? arr : Uint32Array.from(arr);
      if (!(u32 || arr instanceof Uint16Array)) b.format = 'uint32';
      const data =
        src.byteLength % 4
          ? (() => {
              const c = new Uint16Array(src.length + 1);
              c.set(src);
              return c;
            })()
          : src;
      this.device.queue.writeBuffer(b.buffer, 0, data.buffer, data.byteOffset, data.byteLength);
      b.version = index.version;
    }
    return b;
  }

  sent(t) {
    const e = this.textures.get(t);
    if (e && (e.rt || e.version === t.version)) return false;
    this.texture(t, t.isCompressedArrayTexture || t.isDataArrayTexture ? '2d-array' : '2d');
    return true;
  }

  texture(t, dim = '2d', kind = 'float') {
    if (!t) return { view: kind === 'unfilterable-float' ? this.empty['unfilterable-float'] : this.empty[dim], gen: 0, id: 0, levels: 1 };
    const dv = this.depthViews.get(t);
    if (dv) return dv;
    if (t.isDepthTexture)
      return {
        view: kind === 'depth' ? this.noDepth : kind === 'unfilterable-float' ? this.empty['unfilterable-float'] : this.empty[dim],
        gen: 0,
        id: 0,
        levels: 1
      };
    let e = this.textures.get(t);
    if (e && e.rt) return e;
    if (t.isRenderTargetTexture)
      return { view: kind === 'unfilterable-float' ? this.empty['unfilterable-float'] : this.empty[dim], gen: 0, id: 0, levels: 1 };
    if (!e) {
      e = { id: attrId(t), gen: 0, version: 0, view: null, tex: null, levels: 1, w: 0, h: 0, fmt: '' };
      this.textures.set(t, e);
      if (typeof t.addEventListener === 'function')
        t.addEventListener('dispose', (this.onTextureDispose ||= ev => this.dropTexture(ev.target)));
    }
    if (t.version > 0 && e.version !== t.version) {
      try {
        this.upload(t, e, dim);
      } catch (err) {
        console.warn('webgpu texture', t.name || t.uuid, err.message);
      }
      e.version = t.version;
    }
    if (!e.view)
      return { view: kind === 'unfilterable-float' ? this.empty['unfilterable-float'] : this.empty[dim], gen: 0, id: e.id, levels: 1 };
    return e;
  }

  upload(t, e, dim) {
    const d = this.device,
      q = d.queue;
    const FMT = {
      [THREE.RGBA_S3TC_DXT1_Format]: ['bc1-rgba-unorm', 8],
      [THREE.RGBA_S3TC_DXT3_Format]: ['bc2-rgba-unorm', 16],
      [THREE.RGBA_S3TC_DXT5_Format]: ['bc3-rgba-unorm', 16],
      [THREE.RGB_S3TC_DXT1_Format]: ['bc1-rgba-unorm', 8],
      [THREE.RGBA_BPTC_Format]: ['bc7-rgba-unorm', 16]
    };
    let fmt,
      w,
      h,
      layers = 1,
      levels,
      writes = [],
      external = null,
      genMips = false;
    if ((t.isCompressedTexture || t.isDataTexture) && !(t.mipmaps?.[0]?.data || t.image?.data)) {
      if (!e.tex) {
        void t.image?.complete;
        // Warm-up asks for textures a battle may never draw: upload them as they arrive, or their pictures stay here.
        const send = () => !this.disposed && d === this.device && this.sent(t);
        Promise.resolve(t.userData?.pictures).then(send, () => {});
      }
      return;
    }
    if (t.isCompressedTexture || t.isCompressedArrayTexture) {
      const f = FMT[t.format];
      if (!f) throw new Error('compressed format ' + t.format);
      fmt = f[0];
      w = t.image.width;
      h = t.image.height;
      layers = t.isCompressedArrayTexture ? t.image.depth : 1;
      const cap = d.limits.maxTextureDimension2D;
      let skip = 0;
      while (skip < t.mipmaps.length - 1 && Math.max(w >> skip, h >> skip) > cap) skip++;
      w = Math.max(1, w >> skip);
      h = Math.max(1, h >> skip);
      // A partial-block texture would invalidate every frame that draws it: skip it instead.
      if (w % 4 || h % 4) throw new Error(`${w}x${h} is not whole 4x4 blocks`);
      const mips = t.mipmaps.slice(skip);
      levels = mips.length;
      mips.forEach((m, k) => {
        const mw = Math.max(1, w >> k),
          mh = Math.max(1, h >> k),
          bw = Math.ceil(mw / 4),
          bh = Math.ceil(mh / 4);
        writes.push({ level: k, data: m.data, bytesPerRow: bw * f[1], rows: bh, size: [bw * 4, bh * 4, layers] });
      });
    } else if (t.isDataTexture || t.isData3DTexture) {
      const img = t.image;
      w = img.width;
      h = img.height;
      if (t.isData3DTexture) layers = img.depth;
      const float = t.type === THREE.FloatType,
        comps = t.format === THREE.RedFormat ? 1 : t.format === THREE.RGFormat ? 2 : 4;
      fmt = (comps === 1 ? 'r' : comps === 2 ? 'rg' : 'rgba') + (float ? '32float' : '8unorm');
      const bpp = comps * (float ? 4 : 1),
        align = t.unpackAlignment || 4;
      let mips = t.mipmaps && t.mipmaps.length ? t.mipmaps : [{ data: img.data, width: w, height: h }];
      // Larger than the device allows: start at the first mip level that fits, or scale the
      // top level down when there is none (uncompressed mod textures such as a 12800x12800
      // galaxy map usually have a single level).
      const cap = d.limits.maxTextureDimension2D;
      if (Math.max(w, h) > cap && !t.isData3DTexture) {
        let skip = 0;
        while (skip < mips.length - 1 && Math.max(mips[skip].width, mips[skip].height) > cap) skip++;
        mips = mips.slice(skip);
        const top = mips[0];
        if (Math.max(top.width, top.height) > cap) mips = [shrinkPixels(top, comps, float, align, cap)];
        w = mips[0].width;
        h = mips[0].height;
      }
      levels = mips.length;
      mips.forEach((m, k) => {
        const tight = m.width * bpp,
          row = Math.ceil(tight / align) * align;
        if (m.data.byteLength < row * (m.height - 1) + tight) throw new Error('data shorter than GL would read');
        let data = m.data;
        if (t.flipY) {
          const src = new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
            o = new Uint8Array(row * m.height);
          for (let y = 0; y < m.height; y++) o.set(src.subarray(y * row, y * row + tight), (m.height - 1 - y) * row);
          data = o;
        }
        writes.push({ level: k, data, bytesPerRow: row, rows: m.height, size: [m.width, m.height, layers] });
      });
      if (levels === 1 && t.generateMipmaps && MIP_FILTERS.has(t.minFilter) && !float) {
        genMips = true;
        levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
      }
    } else if (t.image && (t.image.width || t.image.videoWidth)) {
      const img = t.image;
      if (img.complete === false) return;
      external = img;
      w = img.width || img.videoWidth;
      h = img.height || img.videoHeight;
      const cap = d.limits.maxTextureDimension2D;
      if (Math.max(w, h) > cap && typeof OffscreenCanvas !== 'undefined') {
        const k = cap / Math.max(w, h);
        w = Math.max(1, Math.floor(w * k));
        h = Math.max(1, Math.floor(h * k));
        external = new OffscreenCanvas(w, h);
        external.getContext('2d').drawImage(img, 0, 0, w, h);
      }
      fmt = 'rgba8unorm';
      levels = 1;
      if (t.generateMipmaps && MIP_FILTERS.has(t.minFilter)) {
        genMips = true;
        levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
      }
    } else return;
    if (!e.tex || e.w !== w || e.h !== h || e.fmt !== fmt || e.levels !== levels || e.layers !== layers) {
      if (e.tex) this.later(e.tex);
      e.tex = d.createTexture({
        label: t.name,
        size: [w, h, layers],
        format: fmt,
        mipLevelCount: levels,
        dimension: t.isData3DTexture ? '3d' : '2d',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | (genMips || external ? GPUTextureUsage.RENDER_ATTACHMENT : 0)
      });
      e.view = e.tex.createView({
        dimension: t.isData3DTexture ? '3d' : t.isCompressedArrayTexture ? '2d-array' : dim === '2d-array' ? '2d-array' : '2d'
      });
      e.w = w;
      e.h = h;
      e.fmt = fmt;
      e.levels = levels;
      e.layers = layers;
      // gen is unique over every texture allocation so cached pass bind groups never alias a destroyed view
      e.gen = this.texGen = (this.texGen || 0) + 1;
    }
    for (const x of writes)
      q.writeTexture({ texture: e.tex, mipLevel: x.level }, x.data, { bytesPerRow: x.bytesPerRow, rowsPerImage: x.rows }, x.size);
    if (external)
      q.copyExternalImageToTexture({ source: external, flipY: t.flipY }, { texture: e.tex, premultipliedAlpha: t.premultiplyAlpha }, [
        w,
        h
      ]);
    if (genMips) this.mipmaps(e.tex, levels);
    if (t.onUpdate) t.onUpdate(t);
  }

  mipmaps(tex, levels, into = null) {
    const d = this.device;
    if (!this.mipPipe) {
      const mod = d.createShaderModule({
        code: `
        @group(0) @binding(0) var src: texture_2d<f32>; @group(0) @binding(1) var s: sampler;
        struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
        @vertex fn vs(@builtin(vertex_index) i: u32) -> V { let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var v: V; v.p = vec4f(xy * 2.0 - 1.0, 0.0, 1.0); v.uv = vec2f(xy.x, 1.0 - xy.y); return v; }
        @fragment fn fs(v: V) -> @location(0) vec4f { return textureSampleLevel(src, s, v.uv, 0.0); }`
      });
      this.mipPipe = d.createRenderPipeline({
        layout: 'auto',
        vertex: { module: mod, entryPoint: 'vs' },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
        primitive: { topology: 'triangle-list' }
      });
      this.mipSampler = d.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    }
    const enc = into || d.createCommandEncoder();
    for (let k = 1; k < levels; k++) {
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: tex.createView({ baseMipLevel: k, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }]
      });
      pass.setPipeline(this.mipPipe);
      pass.setBindGroup(
        0,
        d.createBindGroup({
          layout: this.mipPipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: tex.createView({ baseMipLevel: k - 1, mipLevelCount: 1 }) },
            { binding: 1, resource: this.mipSampler }
          ]
        })
      );
      pass.draw(3);
      pass.end();
    }
    if (!into) d.queue.submit([enc.finish()]);
  }

  sampler(t, levels) {
    t = t || {};
    const mip = MIP_FILTERS.has(t.minFilter);
    const minLinear =
      t.minFilter === undefined ||
      t.minFilter === THREE.LinearFilter ||
      t.minFilter === THREE.LinearMipmapNearestFilter ||
      t.minFilter === THREE.LinearMipmapLinearFilter;
    const mipLinear = t.minFilter === THREE.LinearMipmapLinearFilter || t.minFilter === THREE.NearestMipmapLinearFilter;
    const aniso = t.magFilter !== THREE.NearestFilter && mipLinear && t.anisotropy > 1 && minLinear ? Math.min(16, t.anisotropy) : 1;
    const desc = {
      addressModeU: WRAP[t.wrapS] || 'clamp-to-edge',
      addressModeV: WRAP[t.wrapT] || 'clamp-to-edge',
      addressModeW: WRAP[t.wrapR] || 'clamp-to-edge',
      magFilter: t.magFilter === THREE.NearestFilter ? 'nearest' : 'linear',
      minFilter: minLinear ? 'linear' : 'nearest',
      mipmapFilter: mipLinear ? 'linear' : 'nearest',
      lodMaxClamp: mip ? 32 : 0,
      maxAnisotropy: aniso
    };
    if (aniso > 1) desc.mipmapFilter = desc.minFilter = desc.magFilter = 'linear';
    const key = JSON.stringify(desc);
    let s = this.samplers.get(key);
    if (!s) this.samplers.set(key, (s = this.device.createSampler(desc)));
    return s;
  }
}

function differs(now, before, at, count) {
  for (let i = at; i < at + count; i++) if (now[i] !== before[i]) return true;
  return false;
}

// Compared as bits, so that -0 and values that are no numbers count as what they are.
const sameBits = (now, before) => {
  for (let i = 0; i < now.length; i++) if (now[i] !== before[i]) return false;
  return true;
};

const sameList = (a, b) => {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

function painterSortStable(a, b) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (a.mid !== b.mid) return a.mid - b.mid;
  if (a.z !== b.z) return a.z - b.z;
  return a.id - b.id;
}
function reversePainterSortStable(a, b) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (a.z !== b.z) return b.z - a.z;
  return a.id - b.id;
}
