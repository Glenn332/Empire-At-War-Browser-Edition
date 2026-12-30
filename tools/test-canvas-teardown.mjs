// Synthetic teardown regression test (no game install required): verifies canvas backing stores,
// GPU/WebGL contexts, internal renderer caches, rAF handles, and MutationObservers are released.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const cancelled = [];
let nextRaf = 1;
const observers = [];
globalThis.requestAnimationFrame = () => nextRaf++;
globalThis.cancelAnimationFrame = id => cancelled.push(id);
globalThis.MutationObserver = class {
  constructor(cb) {
    this.cb = cb;
    this.disconnected = false;
    observers.push(this);
  }
  observe() {}
  disconnect() {
    this.disconnected = true;
  }
};
globalThis.ImageData ||= class ImageData {
  constructor(dataOrWidth, widthOrHeight, height) {
    if (typeof dataOrWidth === 'number') {
      this.width = dataOrWidth;
      this.height = widthOrHeight;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
    } else {
      this.data = dataOrWidth;
      this.width = widthOrHeight;
      this.height = height ?? dataOrWidth.length / (widthOrHeight * 4);
    }
  }
};
globalThis.getComputedStyle ||= () => ({
  transform: 'none',
  translate: 'none',
  scale: 'none',
  display: 'block',
  backgroundImage: 'none',
  backgroundSize: '100% 100%',
  backgroundRepeat: 'no-repeat',
  backgroundPositionX: '0px'
});
globalThis.removeEventListener = () => {};
globalThis.addEventListener = () => {};
let createdCanvases = 0;
globalThis.document = {
  documentElement: {},
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: tag => {
    const tagName = String(tag).toUpperCase();
    if (tagName === 'CANVAS') createdCanvases++;
    return {
      tagName,
      width: 0,
      height: 0,
      style: {
        getPropertyValue: () => '',
        setProperty() {}
      },
      dataset: {},
      classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
      appendChild() {},
      remove() {},
      querySelectorAll: () => [],
      toDataURL: () => 'data:image/png;base64,TEST',
      getContext: () => ({
        clearRect() {},
        drawImage() {},
        putImageData() {},
        getImageData: (_, __, w, h) => new ImageData(w, h)
      })
    };
  }
};

function makeCanvas(w = 1920, h = 1080) {
  return {
    width: w,
    height: h,
    removed: false,
    dataset: {},
    style: {},
    remove() {
      this.removed = true;
    },
    getContext: () => ({ clearRect() {} })
  };
}

function assertReleased(cv, name) {
  assert.equal(cv.width, 0, `${name}.width should be 0`);
  assert.equal(cv.height, 0, `${name}.height should be 0`);
  assert.equal(cv.removed, true, `${name}.remove() should be called`);
}

// 1. releaseCanvas helper
const { releaseCanvas } = await import('../public/js/canvasrelease.js');
{
  const cv = makeCanvas(3420, 2148);
  releaseCanvas(cv);
  assertReleased(cv, 'releaseCanvas');
  releaseCanvas(null);
  releaseCanvas({ width: 10, height: 10 });
}

// 2. GPURenderer.dispose()
const { GPURenderer } = await import('../public/js/gpu/renderer.js');
{
  let unconfigured = false;
  let destroyed = false;
  const cv = makeCanvas(3420, 2148);
  const fake = Object.create(GPURenderer.prototype);
  Object.assign(fake, {
    disposed: false,
    domElement: cv,
    context: {
      unconfigure() {
        unconfigured = true;
      }
    },
    device: {
      destroy() {
        destroyed = true;
      }
    },
    lists: { opaque: [1], transparent: [2], items: [3], n: 3 },
    clears: new Map([['a', 1]]),
    unsupported: new Map([['a', 1]]),
    modules: new Map([['a', 1]]),
    pipelines: new Map([['a', 1]]),
    layouts: new Map([['a', 1]]),
    samplers: new Map([['a', 1]]),
    pending: new Set([1]),
    chunks: [1],
    chunkAt: 5,
    retired: [1],
    retiredSlots: [1],
    retiredPass: [1],
    trash: [1],
    passChunk: {},
    arenaObj: {},
    empty: {},
    noDepth: {},
    compareSampler: {},
    defaults: {},
    compileBatch: Promise.resolve(),
    encoder: {},
    canvasTex: {},
    capture: {},
    target: {}
  });
  fake.dispose();
  assert.equal(fake.disposed, true);
  assert.equal(unconfigured, true, 'GPURenderer.dispose must unconfigure context');
  assert.equal(destroyed, true, 'GPURenderer.dispose must destroy device');
  assertReleased(cv, 'GPURenderer.domElement');
  assert.equal(fake.modules.size, 0);
  assert.equal(fake.pipelines.size, 0);
  assert.equal(fake.layouts.size, 0);
  assert.equal(fake.samplers.size, 0);
  assert.equal(fake.clears.size, 0);
  assert.equal(fake.unsupported.size, 0);
  assert.equal(fake.pending.size, 0);
  assert.equal(fake.chunks.length, 0);
  assert.equal(fake.retired.length, 0);
  assert.equal(fake.retiredSlots.length, 0);
  assert.equal(fake.retiredPass.length, 0);
  assert.equal(fake.trash.length, 0);
  assert.equal(fake.passChunk, null);
  assert.equal(fake.arenaObj, null);
  assert.equal(fake.empty, null);
  assert.equal(fake.encoder, null);
  assert.equal(fake.canvasTex, null);
  assert.equal(fake.capture, null);
  assert.equal(fake.target, null);
  assert.equal(fake.context, null);
  assert.equal(fake.device, null);
  // Double-dispose idempotence
  fake.dispose();
  assert.equal(fake.disposed, true);
}

// 3. BinkPlayer.stop() and .dispose()
const { BinkPlayer } = await import('../public/js/bink.js');
{
  const cv = makeCanvas(640, 480);
  let terminated = false;
  const p = new BinkPlayer(cv);
  p.worker = {
    terminate() {
      terminated = true;
    }
  };
  p.image = { width: 640, height: 480 };
  p.stop();
  assert.equal(cv.width, 0, 'BinkPlayer.stop must zero width');
  assert.equal(cv.height, 0, 'BinkPlayer.stop must zero height');
  assert.equal(p.image, null, 'BinkPlayer.stop must drop cached ImageData');
  cv.width = 640;
  cv.height = 480;
  p.dispose();
  assert.equal(terminated, true);
  assertReleased(cv, 'BinkPlayer.canvas');
  assert.equal(p.canvas, null);
  // Double-dispose idempotence
  p.dispose();
  assert.equal(p.canvas, null);
}

// 4. StoryCinematic.dispose()
const { StoryCinematic } = await import('../public/js/game/storycinematic.js');
{
  cancelled.length = 0;
  const cv = makeCanvas(1280, 720);
  let disposed = false,
    lost = false;
  const sc = new StoryCinematic({}, () => 0);
  sc.raf = 42;
  sc.canvas = cv;
  sc.renderer = {
    dispose() {
      disposed = true;
    },
    forceContextLoss() {
      lost = true;
    }
  };
  sc.dispose();
  assert.ok(cancelled.includes(42), 'StoryCinematic.dispose must cancel rAF');
  assert.equal(disposed, true);
  assert.equal(lost, true, 'StoryCinematic.dispose must call forceContextLoss');
  assertReleased(cv, 'StoryCinematic.canvas');
  assert.equal(sc.canvas, null);
  assert.equal(sc.renderer, null);
}

// 5. TutorialFx.dispose()
const { TutorialFx } = await import('../public/js/game/tutorialfx.js');
{
  const cv = makeCanvas(1280, 720);
  let disposed = false,
    lost = false;
  const tfx = new TutorialFx({});
  tfx.overlay = {
    canvas: cv,
    renderer: {
      dispose() {
        disposed = true;
      },
      forceContextLoss() {
        lost = true;
      }
    },
    scene: { remove() {} }
  };
  tfx.dispose();
  assert.equal(disposed, true);
  assert.equal(lost, true, 'TutorialFx.dispose must call forceContextLoss');
  assertReleased(cv, 'TutorialFx.overlay.canvas');
  assert.equal(tfx.overlay, null);
  // Double-dispose idempotence & no post-dispose zombie WebGL canvas
  const before = createdCanvases;
  tfx.dispose();
  assert.equal(tfx.scene(), null, 'TutorialFx.scene() must return null after dispose()');
  assert.equal(createdCanvases, before, 'TutorialFx.scene() must not allocate a canvas after dispose()');
  const tfxSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/tutorialfx.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(
    tfxSrc.includes('if (this.disposed || !this.arrows.includes(entry)) return null;'),
    'TutorialFx.pointAt must bail out if disposed while awaiting loadALA'
  );
  assert.ok(tfxSrc.includes('const scene = this.scene();\n    if (!scene) return null;'), 'TutorialFx.pointAt must guard null scene()');
}

// 6. CommandBar.destroy()
const { CommandBar } = await import('../public/js/game/hud.js');
{
  cancelled.length = 0;
  let disconnected = false;
  const plate = makeCanvas(2948, 2778),
    scrollLayer = makeCanvas(2948, 2778),
    plateTop = makeCanvas(2948, 915),
    frameCv = makeCanvas(400, 200);
  const bar = Object.create(CommandBar.prototype);
  Object.assign(bar, {
    _artObserver: {
      disconnect() {
        disconnected = true;
      }
    },
    _artFrame: 10,
    _pictureFrame: 11,
    scrollFrame: 12,
    _plateSnapFrame: 13,
    _infoSnapFrame: 14,
    _heroSnapFrame: 15,
    _plateVersion: 3,
    plate,
    scrollLayer,
    plateTop,
    frames: new Map([[1, frameCv]]),
    frameArt: Promise.resolve(null),
    onResize() {},
    onPoint() {}
  });
  bar.destroy();
  assert.equal(disconnected, true);
  assert.equal(bar._plateVersion, 4, 'CommandBar.destroy must increment _plateVersion to cancel in-flight drawFaceplate');
  for (const id of [10, 11, 12, 13, 14, 15]) assert.ok(cancelled.includes(id), `CommandBar.destroy must cancel rAF ${id}`);
  assertReleased(plate, 'CommandBar.plate');
  assertReleased(scrollLayer, 'CommandBar.scrollLayer');
  assertReleased(plateTop, 'CommandBar.plateTop');
  assertReleased(frameCv, 'CommandBar.frames[1]');
  assert.equal(bar.frames.size, 0);
}

// 7. NativePanel.dispose()
const { NativePanel } = await import('../public/js/game/nativepanel.js');
{
  cancelled.length = 0;
  let obsDisconnected = false,
    rootRemoved = false;
  const plate = makeCanvas(1024, 768),
    tex = makeCanvas(512, 512),
    img = makeCanvas(512, 512);
  const panel = Object.create(NativePanel.prototype);
  Object.assign(panel, {
    _observer: {
      disconnect() {
        obsDisconnected = true;
      }
    },
    _iconSnapFrame: 77,
    plate,
    textures: new Map([['t', tex]]),
    images: new Map([['i', img]]),
    textLabels: new Map([['a', 1]]),
    buttonLabels: new Map([['b', 2]]),
    root: {
      remove() {
        rootRemoved = true;
      }
    }
  });
  assert.equal(typeof panel.dispose, 'function', 'NativePanel must have dispose()');
  panel.dispose();
  assert.equal(obsDisconnected, true);
  assert.ok(cancelled.includes(77));
  assertReleased(plate, 'NativePanel.plate');
  assertReleased(tex, 'NativePanel.textures[t]');
  assertReleased(img, 'NativePanel.images[i]');
  assert.equal(panel.textures.size, 0);
  assert.equal(panel.images.size, 0);
  assert.equal(rootRemoved, true);
  // Double-dispose idempotence
  panel.dispose();
  assert.equal(panel.plate, null);
}

// 8. watchPictures disconnect handle & ImageData path through pictureLayer, natural, and drawLook
const { watchPictures, snapPictures } = await import('../public/js/game/pixelsnap.js');
const { pictureLayer, registerPicture } = await import('../public/js/icons.js');
{
  observers.length = 0;
  cancelled.length = 0;
  const root = document.createElement('div');
  const watcher = watchPictures(root);
  assert.equal(typeof watcher.disconnect, 'function', 'watchPictures must return disconnect()');
  assert.equal(observers.length, 1);
  watcher.disconnect();
  assert.equal(observers[0].disconnected, true, 'watchPictures.disconnect must disconnect MutationObserver');
  assert.ok(cancelled.length > 0, 'watchPictures.disconnect must cancel pending rAF');

  const imgData = new ImageData(4, 4);
  imgData.data.fill(255);
  const layer = pictureLayer(imgData, 0, 0, 4, 4);
  assert.ok(layer && layer.canvas.width === 4 && layer.canvas.height === 4, 'pictureLayer must accept ImageData directly');

  const url = 'data:image/png;base64,IMAGEDATA_TEST';
  registerPicture(url, { data: imgData });
  const prevGetCS = globalThis.getComputedStyle;
  globalThis.getComputedStyle = el => ({
    transform: 'none',
    translate: 'none',
    scale: 'none',
    display: 'block',
    backgroundImage: el._bg || 'none',
    backgroundSize: el._bgSize || '100% 100%',
    backgroundRepeat: 'no-repeat',
    backgroundPositionX: '0px'
  });
  const el = {
    tagName: 'DIV',
    isConnected: true,
    parentElement: document.documentElement,
    _bg: `url("${url}")`,
    _bgSize: 'contain',
    style: { backgroundImage: '', backgroundSize: '', getPropertyValue: () => '', setProperty() {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 8, height: 4 }),
    querySelectorAll: () => []
  };
  snapPictures(el, 1);
  globalThis.getComputedStyle = prevGetCS;
  assert.equal(el._bgSnapped, 'url("data:image/png;base64,TEST")', 'snapPictures must run natural()+drawLook() on ImageData');
}

// 9. closeLoadScreen export & cancellation safety
const loadscreen = await import('../public/js/game/loadscreen.js');
assert.equal(typeof loadscreen.closeLoadScreen, 'function', 'loadscreen must export closeLoadScreen');
loadscreen.closeLoadScreen();
assert.equal(await loadscreen.endLoadScreen(), true, 'endLoadScreen with no active screen returns true');
const loadscreenSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/loadscreen.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(loadscreenSrc.includes('screen.cancelled = true;'), 'closeLoadScreen must mark screen cancelled');
assert.ok(
  loadscreenSrc.includes('if (screen.cancelled) return false;\n    unlock();\n    hold(false);'),
  'endLoadScreen must return false before unlock/hold(false) when cancelled'
);
const landgameSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/landgame.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(landgameSrc.includes('=== false ||\n      this.ended'), 'landgame.js must stop startup when endLoadScreen returns false');

// 10. Static invariants for main.js (spareRenderer, closeLoadScreen, unlockAudioOnce)
const mainSrc = fs.readFileSync(path.join(ROOT, 'public/js/main.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(mainSrc.includes('function dropSpareRenderer()'), 'main.js must define dropSpareRenderer()');
assert.ok(mainSrc.includes('closeLoadScreen()'), 'main.js must call closeLoadScreen() on endGame');
assert.ok(mainSrc.includes('const unlockAudioOnce'), 'main.js must keep unlockAudioOnce out of boot closure over game');
assert.ok(
  mainSrc.includes("if (setup.mode && setup.mode !== 'space') dropSpareRenderer()"),
  'main.js must drop spareRenderer on non-space launch'
);

// 11. Renderer.dispose(true) vs Renderer.dispose(false)
const { Renderer } = await import('../public/js/game/render.js');
{
  const dom = makeCanvas(3420, 2148),
    overlay = makeCanvas(3420, 2148),
    fogGone = [],
    part = name => ({ dispose: () => fogGone.push(name) });
  let gpuDisposed = false;
  const rendererObj = { name: 'spare' };
  const br = Object.create(Renderer.prototype);
  Object.assign(br, {
    menuOnly: false,
    onResize() {},
    fxParticles: { dispose() {} },
    instances: { jobs: { stop() {} } },
    post: { resize() {} },
    shadows: null,
    fog: { texture: part('texture'), material: part('material'), mesh: { geometry: part('geometry') } },
    overlay,
    dom,
    gpu: {
      dispose() {
        gpuDisposed = true;
      }
    },
    renderer: rendererObj
  });
  const kept = br.dispose(true);
  assert.equal(kept, rendererObj, 'Renderer.dispose(true) must return renderer');
  assert.equal(gpuDisposed, false, 'Renderer.dispose(true) must not dispose GPU');
  assert.equal(dom.width, 3420, 'Renderer.dispose(true) must keep spare canvas width');
  assert.equal(dom.height, 2148, 'Renderer.dispose(true) must keep spare canvas height');
  assertReleased(overlay, 'BattleRenderer.overlay');
  assert.deepEqual(fogGone, ['texture', 'material', 'geometry']);
}
{
  const dom = makeCanvas(3420, 2148),
    overlay = makeCanvas(3420, 2148),
    fogGone = [],
    part = name => ({ dispose: () => fogGone.push(name) });
  let gpuDisposed = false;
  const br = Object.create(Renderer.prototype);
  Object.assign(br, {
    menuOnly: false,
    onResize() {},
    fxParticles: { dispose() {} },
    instances: { jobs: { stop() {} } },
    post: { resize() {} },
    shadows: null,
    fog: { texture: part('texture'), material: part('material'), mesh: { geometry: part('geometry') } },
    overlay,
    dom,
    gpu: {
      dispose() {
        gpuDisposed = true;
      }
    },
    renderer: {}
  });
  const kept = br.dispose(false);
  assert.equal(kept, null);
  assert.equal(gpuDisposed, true);
  assertReleased(overlay, 'BattleRenderer.overlay');
  assert.deepEqual(fogGone, ['texture', 'material', 'geometry']);
  assertReleased(dom, 'BattleRenderer.dom');
}

// 12. GalacticRadar.dispose() + double-dispose
const { GalacticRadar } = await import('../public/js/game/galacticradar.js');
{
  const cv = makeCanvas(200, 200),
    outline = makeCanvas(200, 200),
    scanCv = makeCanvas(128, 128),
    imgCv = makeCanvas(64, 64),
    texCv = makeCanvas(64, 64);
  let rootRemoved = false,
    scanRemoved = false;
  const radar = Object.create(GalacticRadar.prototype);
  Object.assign(radar, {
    canvas: cv,
    outline,
    scan: {
      querySelectorAll: () => [scanCv],
      remove() {
        scanRemoved = true;
      }
    },
    indicator: {
      images: new Map([['a', imgCv]]),
      textures: new Map([['b', texCv]])
    },
    root: {
      remove() {
        rootRemoved = true;
      }
    }
  });
  radar.dispose();
  assertReleased(cv, 'GalacticRadar.canvas');
  assertReleased(outline, 'GalacticRadar.outline');
  assertReleased(scanCv, 'GalacticRadar.scan canvas');
  assertReleased(imgCv, 'GalacticRadar.indicator.images[a]');
  assertReleased(texCv, 'GalacticRadar.indicator.textures[b]');
  assert.equal(radar.indicator.images.size, 0);
  assert.equal(radar.indicator.textures.size, 0);
  assert.equal(scanRemoved, true);
  assert.equal(rootRemoved, true);
  radar.dispose();
}

// 13. GalacticGame, LandGame, BaseLayout, dialogs, and shooter invariants
const galacticSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/galactic.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(galacticSrc.includes('releaseCanvas(this.names)'), 'GalacticGame.dispose must release names canvas');
assert.ok(galacticSrc.includes('releaseCanvas(R?.domElement)'), 'GalacticGame.dispose must release renderer canvas');
assert.ok(galacticSrc.includes('this.overview'), 'GalacticGame.dispose must dispose overview panel');
assert.ok(galacticSrc.includes('this.disposed = true;'), 'GalacticGame.dispose must set disposed = true');
assert.ok(
  galacticSrc.includes('if (this.disposed) {\n        panel?.dispose?.();'),
  'GalacticGame async panel loaders must dispose after teardown'
);

const dialogsSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/dialogs.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(dialogsSrc.includes('4_200_000'), 'dialogs.js pixel limit must accommodate 2048x2048 textures');

const shooterSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/shooter.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(shooterSrc.includes('releaseCanvas(this.tagCv);'), 'Shooter.dispose must release tagCv');

const baseLayoutSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/baselayout.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(baseLayoutSrc.includes('releaseCanvas(this.map);'), 'BaseLayout.dispose must release map canvas');
assert.ok(baseLayoutSrc.includes('releaseCanvas(this.overlayCanvas);'), 'BaseLayout.dispose must release overlayCanvas');
assert.ok(baseLayoutSrc.includes('releaseCanvas(this.scanCanvas);'), 'BaseLayout.dispose must release scanCanvas');

const landSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/landgame.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(landSrc.includes('releaseCanvas(this.bars)'), 'LandGame.dispose must release bars canvas');
assert.ok(landSrc.includes('this.extraFx.resize(1, 1)'), 'LandGame.dispose must release extraFx');
assert.ok(landSrc.includes('this.cast.target.depthTexture?.dispose?.()'), 'LandGame.dispose must release cast.target');
assert.ok(landSrc.includes('releaseCanvas(this.gpu.domElement)'), 'LandGame.dispose must release gpu.domElement');
assert.ok(landSrc.includes('this.renderer.setSize(1, 1, false)'), 'LandGame must shrink unused WebGL canvas when WebGPU is active');

// 14. New game modules: ModelView, CockpitScreens, GroundView, GroundHud, DeployScreen, ScoreScreen
const modelViewSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/modelview.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(modelViewSrc.includes('releaseCanvas(this.canvas)'), 'ModelView.dispose must release canvas');

const cockpitScreensSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/cockpitscreens.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(cockpitScreensSrc.includes('releaseCanvas(screen.texture.image)'), 'CockpitScreens.close must release screen canvas');

const groundViewSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/groundview.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(groundViewSrc.includes('releaseCanvas(this.picture)'), 'GroundView must release radar picture canvas');

const groundHudSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/groundhud.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(groundHudSrc.includes('releaseCanvas(this.canvas)'), 'GroundHud.dispose must release canvas');

const deployScreenSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/deployscreen.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(deployScreenSrc.includes('releaseCanvas(this.canvas)'), 'DeployScreen.dispose must release canvas');

const scoreScreenSrc = fs.readFileSync(path.join(ROOT, 'public/js/game/scorescreen.js'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(scoreScreenSrc.includes('releaseCanvas(this.canvas)'), 'ScoreScreen.dispose must release canvas');

console.log('canvas teardown ok');
