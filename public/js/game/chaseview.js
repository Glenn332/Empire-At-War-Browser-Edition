import { poleFlipped } from './unitposes.js';
import * as THREE from 'three';
import { keysOf, keyName } from './keybinds.js';
import { sbfLog } from './sflog.js';
import { CockpitView } from './sfcockpitview.js';
import { isFlightView } from './sfcinecams.js';

const BLEND = 0.9;
const LOOK = 0.0025;
const PITCH_LO = -0.6,
  PITCH_HI = 1.2;
const LIFT = 0.2;
// How strongly speed, cruise, boost and acceleration show in flight: the widening view, the camera's pull back, the dust
// and the slipstream streaks.
const FEEL = 1.3;
// The chase view in the Starfighter modes: how fast it comes round after the craft (a second), also on boost, how far
// behind it can be left (radians), and how far it leans into a turn. The lean is on a spring, so it swings a little
// past and settles.
const WEIGHTY = { follow: 8.2, boost: 6, yaw: 0.27, pitch: 0.18, lean: 0.11, stiff: 60, damp: 9.5 };
// In the Starfighter modes the chase view has a harder time keeping up the faster the craft goes: none at SLOW_AT, up to
// `most` more (40%: it takes that much longer to come round, can fall that much further behind, and is pulled that
// much further back as the craft speeds up) at FAST_AT and over. A sharp turn at a crawl is followed closely; one at
// dogfight speed leaves the view fighting to catch up.
const SPEED_LAG = { slowAt: 60, fastAt: 280, most: 0.4 };

const _box = new THREE.Box3(),
  _dir = new THREE.Vector3(),
  _fwd = new THREE.Vector3(),
  _up = new THREE.Vector3(),
  _upTo = new THREE.Vector3(),
  _right = new THREE.Vector3(),
  _back = new THREE.Vector3(),
  _eye = new THREE.Vector3(),
  _cpEye = new THREE.Vector3(),
  _at = new THREE.Vector3(),
  _from = new THREE.Vector3(),
  _mat = new THREE.Matrix4(),
  _drawn = new THREE.Matrix4(),
  _shipQ = new THREE.Quaternion(),
  _cpQ = new THREE.Quaternion(),
  _chaseQ = new THREE.Quaternion(),
  _freeQ = new THREE.Quaternion(),
  _freeEuler = new THREE.Euler(0, 0, 0, 'YXZ'),
  _hullEye = new THREE.Vector3(),
  _hullQ = new THREE.Quaternion(),
  // (the hull camera looks a little down at the craft's back)
  _hullTip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.2);
const ease = t => t * t * (3 - 2 * t);

// The cinematic cameras (sfcinecams.js) are placed in the craft's own size (ChaseView.fit), so each frames every craft
// alike.
// How fast the orbit camera goes round (radians a second), and how far ahead of the craft (seconds of flight) the
// fly-by camera waits, how far to the side and above (craft sizes), and how far past it the craft goes (or how long a
// craft that turned away is waited for, seconds) before the camera moves on ahead again.
const ORBIT_PACE = 0.3;
const FLYBY = { ahead: 1.2, side: 1.2, up: 0.4, past: 7, far: 60, wait: 4 };
const UNDER_HIGH = 0.6;
const _xAxis = new THREE.Vector3(1, 0, 0),
  _cineUp = new THREE.Quaternion(),
  _h1 = new THREE.Vector3(),
  _h2 = new THREE.Vector3(),
  _cEye = new THREE.Vector3(),
  _cUp = new THREE.Vector3(),
  _cQ = new THREE.Quaternion();

// The speed streaks' pictures (ChaseView._makeVfxTexture), by kind.
const vfxCanvases = new Map();

export class ChaseView {
  constructor(dom) {
    this.dom = dom;
    this.on = false;
    this.k = 0;
    this.yaw = 0;
    this.pitch = 0.18;
    this.roll = 0;
    this.mode = 'orbit'; // 'orbit' | 'chase' | 'cockpit' | 'hull'
    this.flightPose = null;
    this.lookBehind = false;
    this.behindBlend = 0;
    this.freeLookActive = false;
    this.freeYaw = 0;
    this.freePitch = 0;
    this.baseFov = 0;
    this.baseNear = 0;
    this.lastEye = new THREE.Vector3();
    this.lastAt = new THREE.Vector3();
    this.lastQuat = new THREE.Quaternion();
    this.hasLastFlight = false;
    this.transferFromPos = new THREE.Vector3();
    this.transferFromQuat = new THREE.Quaternion();
    this.transferT = 1;
    this.speedNorm = 0;
    this.boosting = false;
    this.cockpit = null;
    this.cockpitBlend = 0; // smooth 0 (chase) <-> 1 (cockpit) transition
    this.hullBlend = 0; // smooth 0 <-> 1 (the hull camera, on the craft's back)
    this.prevSpeed = null;
    this.accelNorm = 0; // smoothed -1 (braking) .. +1 (hard accel)
    this.mfdState = null;
    this.speedLines = null;
    this.dustPhase = 0;
    this.speedPhase = 0;
    this.smoothEye = new THREE.Vector3();
    this.hasSmoothEye = false;
    this.dist = 100;
    this.size = 20;
    this.height = 10;
    this.min = 20;
    this.max = 2000;
    this.pivot = { x: 0, y: 0, z: 0 };
    this.locked = false;
    this.last = 0;
    this.onLost = null;
    this.reticle = null;
    this.lockChange = () => {
      const held = document.pointerLockElement === this.dom;
      if (this.locked && !held && this.on && this.onLost) this.onLost();
      this.locked = held;
    };
    document.addEventListener('pointerlockchange', this.lockChange);
  }

  get active() {
    return this.on || this.k > 0;
  }

  get inCockpit() {
    return this.on && this.k > 0.78 && this.cockpitBlend > 0.72;
  }

  prewarmCockpit(shipType = '') {
    (this.cockpit ||= new CockpitView()).prewarm(shipType);
  }

  // Sizes the view to a craft. Its model is measured level and at its full size (`scale`), wherever it is drawn now: a
  // craft in its jump, or just made on a joined page, is drawn tiny and can still be at another height.
  fit(size, obj = null, scale = 0) {
    let baseSize = Math.max(4, size || 20);
    let span = baseSize;
    let boxH = baseSize;
    let maxZOff = baseSize * 0.5;
    let minZOff = -baseSize * 0.5;
    if (obj) {
      const auto = obj.matrixAutoUpdate,
        s = scale || obj.scale.x;
      _drawn.copy(obj.matrix);
      obj.matrixAutoUpdate = false;
      obj.matrix.makeScale(s, s, s);
      _box.setFromObject(obj);
      obj.matrix.copy(_drawn);
      obj.matrixAutoUpdate = auto;
      obj.updateMatrixWorld(true);
      if (!_box.isEmpty()) {
        const bw = _box.max.x - _box.min.x;
        const bl = _box.max.y - _box.min.y;
        boxH = _box.max.z - _box.min.z;
        maxZOff = _box.max.z;
        minZOff = _box.min.z;
        // Scale camera distance to fit tall/wide ships (StarViper, B-Wing, Slave I, Hound's Tooth, IG-2000, Falcon)
        const visualSpan = Math.max(bw, bl, boxH * 1.45);
        span = Math.max(4, visualSpan * 0.52);
        baseSize = Math.max(baseSize, span);
      }
    }
    this.size = baseSize;
    // (the cinematic cameras go by the model alone, so a small craft fills as much of the frame as a large one;
    // the under camera goes by `size`)
    this.cineSize = span;
    this.belly = minZOff;
    // Keep camera eye height modest relative to the ship's center so tall lower wings/hulls never clip off the bottom edge.
    this.height = Math.min(this.size * 0.95, Math.max(this.size * 0.25, maxZOff * 0.65));
    this.centerZOffset = Math.max(-0.4, Math.min(0.4, ((maxZOff + minZOff) * 0.35) / this.size)) * this.size;
  }

  enter(x, y, z, size, heading, start = 0, obj = null, scale = 0) {
    // (the game's own chase view of a unit under direct control is framed as upstream frames it)
    const orbit = this.mode === 'orbit';
    if (orbit) {
      this.size = Math.max(4, size || 20);
      this.height = this.size * 0.5;
      this.centerZOffset = 0;
      if (obj) {
        _box.setFromObject(obj);
        if (!_box.isEmpty()) this.height = Math.min(this.size * 4, Math.max(this.size * 0.2, _box.max.z - z));
      }
    } else this.fit(size, obj, scale);
    this.min = this.size * (orbit ? 1.6 : 1.8);
    this.max = Math.max(this.size * 40, start * 8);
    if (!this.on && this.k <= 0) {
      this.dist = Math.min(this.max, Math.max(this.min, this.size * (orbit ? 4.5 : 4.4), start));
      this.yaw = heading || 0;
      this.pitch = 0.18;
    }
    this.setPivot(x, y, z);
    this.cockpitBlend = this.mode === 'cockpit' ? 1 : 0;
    this.last = performance.now();
    this.transferT = 1;
    this.on = true;
    sbfLog('ChaseView', 'entered', { mode: this.mode, x: Math.round(x), y: Math.round(y), z: Math.round(z) });
    try {
      const p = this.dom.requestPointerLock?.();
      if (p && p.catch) p.catch(() => {});
    } catch {}
    this.showReticle(true);
  }

  exit() {
    if (!this.on) return;
    this.on = false;
    this.freeLookActive = false;
    this.freeYaw = 0;
    this.freePitch = 0;
    this.lookBehind = false;
    this.behindBlend = 0;
    this.boosting = 0;
    this.prevSpeed = null;
    this.accelNorm = 0;
    this.camClipFrac = 0;
    this.chaseHead = undefined;
    this.chasePitch = undefined;
    if (this.cockpit) this.cockpit.root.visible = false;
    if (this.speedLines) this.speedLines.visible = false;
    sbfLog('ChaseView', 'exited');
    if (document.pointerLockElement === this.dom) {
      this.locked = false;
      document.exitPointerLock?.();
    }
    this.showReticle(false);
  }

  // The view cuts to the camera just chosen (ui.js cinemaShot): no blend from the one before.
  cut() {
    this.cockpitBlend = this.mode === 'cockpit' ? 1 : 0;
    this.hullBlend = this.mode === 'hull' ? 1 : 0;
    this.transferT = 1;
    this.cineT = 0;
    this.flyby = null;
    this.chaseHead = undefined;
    this.chasePitch = undefined;
  }

  beginTransferGlide(cam) {
    if (!cam) return;
    this.transferFromPos.copy(cam.position);
    this.transferFromQuat.copy(cam.quaternion);
    this.transferT = 0;
    this.prevSpeed = null;
    this.chaseHead = undefined;
    this.chasePitch = undefined;
  }

  freeLook(dx, dy) {
    if (!this.on) return;
    this.freeYaw -= dx * LOOK;
    this.freePitch -= dy * LOOK;
    if (this.mode === 'cockpit') {
      this.freeYaw = Math.min(1.75, Math.max(-1.75, this.freeYaw));
      this.freePitch = Math.min(1.15, Math.max(-0.65, this.freePitch));
    } else {
      this.freePitch = Math.min(1.4, Math.max(-1.4, this.freePitch));
    }
  }

  setFlightPose(x, y, z, heading, pitch, roll, mode = 'chase', speedNorm = 0, boostVisual = 0, yawRate = 0, pitchRate = 0, rollRate = 0, shipType = '', speed = 0, mfdState = null) {
    this.setPivot(x, y, z);
    this.mode = mode;
    this.speedNorm = speedNorm;
    this.boosting = +boostVisual || 0;
    this.mfdState = mfdState;
    const fp = (this.flightPose ||= { heading: 0, pitch: 0, roll: 0, yawRate: 0, pitchRate: 0, rollRate: 0, shipType: '', speed: 0 });
    fp.heading = heading || 0;
    fp.pitch = pitch || 0;
    fp.roll = roll || 0;
    fp.yawRate = yawRate || 0;
    fp.pitchRate = pitchRate || 0;
    fp.rollRate = rollRate || 0;
    fp.shipType = shipType || '';
    fp.speed = speed || 0;
  }

  setPivot(x, y, z) {
    const p = this.pivot;
    p.x = x;
    p.y = y;
    p.z = z;
  }

  look(dx, dy) {
    if (!this.on) return;
    this.yaw -= dx * LOOK;
    this.pitch = Math.min(PITCH_HI, Math.max(PITCH_LO, this.pitch + dy * LOOK));
  }

  wheel(notches) {
    this.dist = Math.min(this.max, Math.max(this.min, this.dist * Math.exp(notches * 0.15)));
  }

  _makeVfxTexture(kind) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    // (each kind's picture is drawn once a page: a chase view is made again for every craft flown)
    const drawn = vfxCanvases.get(kind);
    if (drawn) {
      const tex = new THREE.CanvasTexture(drawn);
      tex.needsUpdate = true;
      return tex;
    }
    const isDust = kind === 'dust';
    const w = isDust ? 64 : 64;
    const h = isDust ? 64 : 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext?.('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      const ny = (y + 0.5) / h; // 0 = top (v=1, leading head), 1 = bottom (v=0, trailing tail)
      for (let x = 0; x < w; x++) {
        const nx = ((x + 0.5) / w) * 2 - 1; // -1..+1 across width
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        if (isDust) {
          const ny2 = ny * 2 - 1;
          const r2 = nx * nx + ny2 * ny2;
          if (r2 < 1) {
            const edge = 1 - r2;
            const core = Math.exp(-r2 * 11.0);
            const halo = edge * edge * edge * 0.42;
            const lum = Math.min(1, core * 0.92 + halo);
            r = 215 + 40 * core;
            g = 236 + 19 * core;
            b = 255;
            a = lum * 255;
          }
        } else {
          // Soft feathered ion-slipstream streak: bright pinpoint stardust head fading smoothly
          // into a translucent cool-cyan wispy tail, strictly zero alpha along all 4 borders.
          const edgeX = Math.max(0, 1 - nx * nx);
          const coreW = Math.exp(-nx * nx * 15.0);
          const haloW = Math.pow(edgeX, 2.4);
          const headT = Math.min(1, ny / 0.12);
          const headIn = headT * headT * (3 - 2 * headT);
          const tailFrac = Math.max(0, (ny - 0.08) / 0.92);
          const tailOut = Math.pow(Math.max(0, 1 - tailFrac), 2.35);
          const longEnv = headIn * tailOut;
          const pin = Math.exp(-Math.pow((ny - 0.095) / 0.055, 2)) * Math.exp(-nx * nx * 8.5);
          const body = (coreW * 0.68 + haloW * 0.36) * longEnv;
          const alpha = Math.min(1, body + pin * 0.72) * Math.min(1, edgeX * 3.5);
          const hot = Math.min(1, pin * 0.9 + coreW * longEnv * 0.45);
          r = 128 + 127 * hot;
          g = 204 + 51 * hot;
          b = 255;
          a = alpha * 255;
        }
        const idx = (y * w + x) * 4;
        d[idx] = Math.min(255, Math.max(0, Math.round(r)));
        d[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
        d[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
        d[idx + 3] = Math.min(255, Math.max(0, Math.round(a)));
      }
    }
    ctx.putImageData(img, 0, 0);
    vfxCanvases.set(kind, c);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  initSpeedStreaks(scene) {
    if (this.speedLines || !scene) return;
    const makeLayer = (count, texKind, renderOrder) => {
      const pos = new Float32Array(count * 6 * 3);
      const uv = new Float32Array(count * 6 * 2);
      const col = new Float32Array(count * 6 * 3);
      for (let i = 0; i < count; i++) {
        const uo = i * 12;
        // Tri 1: headL (0,1), headR (1,1), tailR (1,0)
        uv[uo] = 0;
        uv[uo + 1] = 1;
        uv[uo + 2] = 1;
        uv[uo + 3] = 1;
        uv[uo + 4] = 1;
        uv[uo + 5] = 0;
        // Tri 2: headL (0,1), tailR (1,0), tailL (0,0)
        uv[uo + 6] = 0;
        uv[uo + 7] = 1;
        uv[uo + 8] = 1;
        uv[uo + 9] = 0;
        uv[uo + 10] = 0;
        uv[uo + 11] = 0;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const map = this._makeVfxTexture(texKind);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map,
        vertexColors: true,
        transparent: true,
        opacity: 0.25,
        depthTest: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = renderOrder;
      mesh.visible = false;
      return mesh;
    };

    const group = new THREE.Group();
    group.frustumCulled = false;
    group.visible = false;
    const dustMesh = makeLayer(68, 'dust', 5);
    const slipMesh = makeLayer(52, 'slip', 6);
    group.add(dustMesh, slipMesh);
    group.userData.dustMesh = dustMesh;
    group.userData.slipMesh = slipMesh;
    scene.add(group);
    this.speedLines = group;
  }

  updateSpeedStreaks(cam, scene, dtReal) {
    if (!scene) return;
    if (!this.speedLines) this.initSpeedStreaks(scene);
    const group = this.speedLines;
    if (!group) return;
    const dustMesh = group.userData.dustMesh;
    const slipMesh = group.userData.slipMesh;

    const bv = this.boosting || 0;
    const acc = Math.max(0, this.accelNorm || 0);
    // (skimming a big hull fast streams the dust and streaks harder: sfflightfeel.js)
    const sk = this.skim || 0;
    const spd = (this.speedNorm || 0) + sk * 0.6;
    const entryGate = this.k >= 0.96 ? Math.min(1, (this.k - 0.96) / 0.04) : 0;
    // (no streaks on a cinematic camera: they are drawn round the pilot's own view of the way ahead)
    const inFlight = this.on && isFlightView(this.mode) && !this.mode.startsWith('cine') && entryGate > 0.01;

    if (!inFlight) {
      group.visible = false;
      dustMesh.visible = false;
      slipMesh.visible = false;
      return;
    }

    // Freeze phases cleanly when paused (dtReal === 0) so there is zero jitter.
    if (dtReal > 0) {
      this.dustPhase = (this.dustPhase + dtReal * (0.28 + (spd * 0.85 + bv * 1.45 + acc * 0.45) * FEEL)) % 1000;
      this.speedPhase = (this.speedPhase + dtReal * (1.05 + (spd * 1.65 + bv * 4.4 + acc * 2.1) * FEEL)) % 1000;
    }

    group.visible = true;
    group.position.copy(cam.position);
    group.quaternion.copy(cam.quaternion);

    const cp = this.inCockpit;

    // Layer 1: Subtle Ambient Cosmic Stardust (always gently drifting at cruise, outer periphery)
    const dustActive = spd > 0.04 || bv > 0.02 || acc > 0.05;
    if (!dustActive) {
      dustMesh.visible = false;
    } else {
      dustMesh.visible = true;
      const dustOp = (0.14 + Math.min(1, spd * 0.72 + bv * 0.28) * 0.14 * FEEL) * entryGate;
      dustMesh.material.opacity = dustOp;
      const pos = dustMesh.geometry.attributes.position.array;
      const col = dustMesh.geometry.attributes.color.array;
      const count = pos.length / 18;
      const nearZ = cp ? 3.8 : 14.0;
      const spanZ = cp ? 38.0 : 56.0;
      const minRad = cp ? 2.6 : 8.5;
      const radSpan = cp ? 11.5 : 20.0;
      const baseLen = 0.24 + (spd * 0.95 + bv * 0.75 + acc * 0.35) * FEEL;
      const baseHalfW = cp ? 0.058 : 0.098;
      for (let i = 0; i < count; i++) {
        const o = i * 18;
        const h1 = (i * 0.6180339887) % 1;
        const h2 = (i * 0.7548776662) % 1;
        const ang = (i * 2.3999632 + h1 * 0.45) % (Math.PI * 2);
        const rad = minRad + Math.pow(h2, 0.78) * radSpan;
        const rate = 0.68 + h1 * 0.64;
        const phase = (this.dustPhase * rate + i * 0.193) % 1;
        const zHead = -(nearZ + (1 - phase) * spanZ);
        const moteLen = baseLen * (0.65 + h2 * 0.75);
        const zTail = zHead - moteLen;
        const ca = Math.cos(ang),
          sa = Math.sin(ang);
        const x = ca * rad;
        const y = sa * rad;
        const env = Math.sin(phase * Math.PI);
        const fade = env * Math.sqrt(Math.max(0, env));
        const wNow = baseHalfW * (0.7 + h1 * 0.65);
        const tx = -sa * wNow;
        const ty = ca * wNow;
        // Tri 1: headL, headR, tailR
        pos[o] = x - tx;
        pos[o + 1] = y - ty;
        pos[o + 2] = zHead;
        pos[o + 3] = x + tx;
        pos[o + 4] = y + ty;
        pos[o + 5] = zHead;
        pos[o + 6] = x + tx * 0.85;
        pos[o + 7] = y + ty * 0.85;
        pos[o + 8] = zTail;
        // Tri 2: headL, tailR, tailL
        pos[o + 9] = x - tx;
        pos[o + 10] = y - ty;
        pos[o + 11] = zHead;
        pos[o + 12] = x + tx * 0.85;
        pos[o + 13] = y + ty * 0.85;
        pos[o + 14] = zTail;
        pos[o + 15] = x - tx * 0.85;
        pos[o + 16] = y - ty * 0.85;
        pos[o + 17] = zTail;
        // Subtle organic stardust tint (ice-white / pale cyan / faint warm starlight)
        const tint = (i % 5) * 0.25;
        const r = (0.76 + tint * 0.22) * fade;
        const g = (0.88 + tint * 0.1) * fade;
        const b = (0.98 - (i % 7 === 0 ? 0.08 : 0)) * fade;
        for (let v = 0; v < 6; v++) {
          const co = o + v * 3;
          col[co] = r;
          col[co + 1] = g;
          col[co + 2] = b;
        }
      }
      dustMesh.geometry.attributes.position.needsUpdate = true;
      dustMesh.geometry.attributes.color.needsUpdate = true;
    }

    // Layer 2: Acceleration & Afterburner Ion-Slipstream (smoothly ramps in on accelNorm > 0.1 or boost)
    const accelRaw = Math.max(0, (acc - 0.1) / 0.9);
    const accelSmooth = accelRaw * accelRaw * (3 - 2 * accelRaw);
    const topCruiseWhisper = Math.max(0, (spd - 0.86) / 0.14) * 0.16;
    const slipIntensity = Math.min(FEEL, (accelSmooth * 0.72 + bv * 0.96 + topCruiseWhisper + sk * 0.7) * FEEL) * entryGate;

    if (slipIntensity <= 0.025) {
      slipMesh.visible = false;
    } else {
      slipMesh.visible = true;
      slipMesh.material.opacity = Math.min(0.54 * FEEL, slipIntensity * 0.52);
      const pos = slipMesh.geometry.attributes.position.array;
      const col = slipMesh.geometry.attributes.color.array;
      const count = pos.length / 18;
      const activeCount = Math.max(4, Math.min(count, Math.round(count * Math.min(1, 0.22 + slipIntensity * 0.85))));
      const baseLen = 2.4 + slipIntensity * 7.2 + bv * 5.2 * FEEL;
      const baseHalfW = (cp ? 0.065 : 0.105) + slipIntensity * (cp ? 0.055 : 0.085) + bv * (cp ? 0.03 : 0.045);
      const nearZ = cp ? 4.4 : 15.5;
      const spanZ = cp ? 34.0 : 48.0;
      const minRad = cp ? 3.0 : 9.2;
      const radSpan = cp ? 10.5 : 16.5;
      for (let i = 0; i < count; i++) {
        const o = i * 18;
        if (i >= activeCount) {
          for (let k = 0; k < 18; k++) {
            pos[o + k] = 0;
            col[o + k] = 0;
          }
          continue;
        }
        const h1 = (i * 0.3819660113) % 1;
        const h2 = (i * 0.8392867552) % 1;
        const ang = (i * 2.3999632 + (i % 3) * 0.31 + h1 * 0.22) % (Math.PI * 2);
        const rad = minRad + Math.pow(h2, 0.85) * radSpan;
        const speedMul = 0.78 + h1 * 0.48;
        const phase = (this.speedPhase * speedMul + i * 0.137) % 1;
        const zHead = -(nearZ + (1 - phase) * spanZ);
        const streakLen = baseLen * (0.65 + h2 * 0.85);
        const zTail = zHead - streakLen;
        const ca = Math.cos(ang),
          sa = Math.sin(ang);
        const x = ca * rad;
        const y = sa * rad;
        const env = Math.sin(phase * Math.PI);
        const wNow = baseHalfW * (0.72 + h1 * 0.56) * (0.45 + 0.55 * env);
        const tx = -sa * wNow;
        const ty = ca * wNow;
        // Tri 1: headL, headR, tailR
        pos[o] = x - tx;
        pos[o + 1] = y - ty;
        pos[o + 2] = zHead;
        pos[o + 3] = x + tx;
        pos[o + 4] = y + ty;
        pos[o + 5] = zHead;
        pos[o + 6] = x + tx * 0.72;
        pos[o + 7] = y + ty * 0.72;
        pos[o + 8] = zTail;
        // Tri 2: headL, tailR, tailL
        pos[o + 9] = x - tx;
        pos[o + 10] = y - ty;
        pos[o + 11] = zHead;
        pos[o + 12] = x + tx * 0.72;
        pos[o + 13] = y + ty * 0.72;
        pos[o + 14] = zTail;
        pos[o + 15] = x - tx * 0.72;
        pos[o + 16] = y - ty * 0.72;
        pos[o + 17] = zTail;

        // Smooth fade-in/out at near/far Z ends + cool-cyan / ice-blue / plasma tinting
        const fade = env * env * (0.65 + 0.35 * h1);
        const iceMix = h2;
        const r = (0.58 + iceMix * 0.28 - bv * 0.08) * fade;
        const g = (0.86 + iceMix * 0.11 - bv * 0.02) * fade;
        const b = 1.0 * fade;
        for (let v = 0; v < 6; v++) {
          const co = o + v * 3;
          col[co] = r;
          col[co + 1] = g;
          col[co + 2] = b;
        }
      }
      slipMesh.geometry.attributes.position.needsUpdate = true;
      slipMesh.geometry.attributes.color.needsUpdate = true;
    }

    group.updateMatrixWorld(true);
  }

  frame(cam, lx, ly, lz, floor = null, scene = null, world = null) {
    // The time of the frame being drawn (main.js frameAt, the time the craft's drawn pose is for), else the clock now.
    const now = this.frameAt ?? performance.now();
    this.frameAt = undefined;
    const real = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.k = Math.min(1, Math.max(0, this.k + (this.on ? real : -real) / BLEND));
    if (!this.baseFov && cam.fov) this.baseFov = cam.fov;
    if (!this.baseNear && cam.near) this.baseNear = cam.near;
    (this.rtsPos ||= new THREE.Vector3()).copy(cam.position);
    const dtReal = real || 1 / 60;
    // Smooth 0.28s 1st-person <-> 3rd-person camera blend
    const wantCockpit = this.on && this.mode === 'cockpit' && !this.lookBehind ? 1 : 0;
    const stepCp = dtReal / 0.28;
    if (this.cockpitBlend < wantCockpit) this.cockpitBlend = Math.min(1, this.cockpitBlend + stepCp);
    else if (this.cockpitBlend > wantCockpit) this.cockpitBlend = Math.max(0, this.cockpitBlend - stepCp);
    const wantHull = this.on && this.mode === 'hull' && !this.lookBehind ? 1 : 0;
    if (this.hullBlend < wantHull) this.hullBlend = Math.min(1, this.hullBlend + stepCp);
    else if (this.hullBlend > wantHull) this.hullBlend = Math.max(0, this.hullBlend - stepCp);

    // Track smoothly-sampled longitudinal acceleration (change-gated so 30Hz sim ticks never cause 60/144Hz camera stutter.)
    if (this.flightPose && !this.paused) {
      const spNow = this.flightPose.speed || 0;
      this.accelElapsed = (this.accelElapsed || 0) + dtReal;
      if (this.prevSpeed === null) {
        this.prevSpeed = spNow;
        this.targetAccel = 0;
        this.accelElapsed = 0;
      } else if (Math.abs(spNow - this.prevSpeed) > 0.05) {
        const dtSample = Math.max(1 / 35, this.accelElapsed);
        this.targetAccel = Math.max(-1, Math.min(1, (spNow - this.prevSpeed) / (dtSample * 240)));
        this.prevSpeed = spNow;
        this.accelElapsed = 0;
      } else if (this.accelElapsed > 0.12) {
        this.targetAccel = 0;
      }
      this.accelNorm += ((this.targetAccel || 0) - this.accelNorm) * Math.min(1, 1 - Math.exp(-5.5 * dtReal));
    } else if (!this.flightPose) {
      this.prevSpeed = null;
      this.targetAccel = 0;
      this.accelElapsed = 0;
      this.accelNorm = 0;
    }

    if (this.baseFov && cam.updateProjectionMatrix) {
      const isFlight = this.on && isFlightView(this.mode),
        cine = isFlight && this.mode.startsWith('cine');
      const targetFov = isFlight && !cine
        ? this.baseFov - 4 + (this.speedNorm * 10 + this.boosting * 16 + this.accelNorm * 8 + (this.skim || 0) * 4) * FEEL
        : this.baseFov;
      const targetNear = isFlight ? (this.cockpitBlend > 0.5 ? 0.12 : this.hullBlend > 0.05 ? 0.25 : cine ? 0.5 : 1.5) : this.baseNear;
      const projLerp = this.paused ? 0 : Math.min(1, 1 - Math.exp(-11 * dtReal));
      if (this.curFov === undefined) this.curFov = cam.fov || this.baseFov;
      if (!this.paused && Math.abs(this.curFov - targetFov) > 0.04) {
        this.curFov += (targetFov - this.curFov) * projLerp;
      }
      let projDirty = false;
      if (Math.abs((cam.fov || this.baseFov) - this.curFov) > 0.02) {
        cam.fov = this.curFov;
        projDirty = true;
      }
      if (targetNear && Math.abs((cam.near || this.baseNear) - targetNear) > 0.01) {
        cam.near = targetNear;
        projDirty = true;
      }
      if (projDirty) cam.updateProjectionMatrix();
    }
    if (this.k <= 0 && !this.on) {
      this.mode = 'orbit';
      this.flightPose = null;
      this.hasLastFlight = false;
      this.last = 0;
      return;
    }
    const p = this.pivot,
      fp = this.flightPose;
    if (fp && isFlightView(this.mode)) {
      const ch = Math.cos(fp.heading),
        sh = Math.sin(fp.heading),
        cp = Math.cos(fp.pitch),
        sp = Math.sin(fp.pitch);
      _fwd.set(ch * cp, sh * cp, sp);
      // Local up vector with roll applied around forward axis (A = roll left / CCW, D = roll right / CW).
      const sr = Math.sin(fp.roll),
        cr = Math.cos(fp.roll);
      const ux = -ch * sp * cr - sh * sr;
      const uy = -sh * sp * cr + ch * sr;
      const uz = cp * cr;
      if (!this.freeLookActive && (Math.abs(this.freeYaw) > 1e-4 || Math.abs(this.freePitch) > 1e-4)) {
        const settle = Math.exp(-10 * dtReal);
        this.freeYaw *= settle;
        this.freePitch *= settle;
      }

      // Compute cockpit pose (eye + ship basis quaternion + free-look head quaternion).
      _cpEye.set(p.x, p.y, p.z).addScaledVector(_fwd, this.size * 0.28);
      _cpEye.x += ux * (this.size * 0.12);
      _cpEye.y += uy * (this.size * 0.12);
      _cpEye.z += uz * (this.size * 0.12);
      _up.set(ux, uy, uz).normalize();
      _back.copy(_fwd).negate();
      _right.crossVectors(_fwd, _up).normalize();
      _up.crossVectors(_back, _right).normalize();
      _mat.makeBasis(_right, _up, _back);
      _shipQ.setFromRotationMatrix(_mat);
      // (the hyperspace tunnel runs along the craft, whichever way the camera looks)
      (this.tunnelQ ||= new THREE.Quaternion()).copy(_shipQ);
      this.tunnelQAt = this.last;
      const fy = Math.max(-1.75, Math.min(1.75, this.freeYaw));
      const fpitch = Math.max(-0.65, Math.min(1.15, this.freePitch));
      _freeEuler.set(fpitch, fy, 0, 'YXZ');
      _freeQ.setFromEuler(_freeEuler);
      _cpQ.copy(_shipQ).multiply(_freeQ);
      // The hull camera: fixed low on the craft's back, well behind the cockpit and a little left of its middle (an
      // X-wing's astromech is just ahead and to the right), looking ahead along the hull and tipped down a little, so the
      // hull fills the bottom of the frame. It turns and rolls with the craft, with no lag.
      _hullEye.set(p.x, p.y, p.z).addScaledVector(_fwd, -this.size * 0.7).addScaledVector(_up, this.size * 0.3).addScaledVector(_right, -this.size * 0.12);
      _hullQ.copy(_shipQ).multiply(_hullTip).multiply(_freeQ);

      // Compute 3rd-person chase pose with silky wrap-safe angle spring directly chasing ship heading/pitch
      // (zero 30Hz input step jitter: smooth at 60/120/144Hz.).
      const weighty = !!world?.starfighterMode;
      const targetBehind = this.lookBehind ? 1 : 0;
      this.behindBlend += (targetBehind - this.behindBlend) * Math.min(1, 1 - Math.exp(-14 * dtReal));
      // In the Starfighter modes the view turns over with the craft, a little behind it: up on the screen is the craft's
      // up, so pulling up climbs up the screen however the craft is turned (the cockpit is the same). Elsewhere it keeps
      // the battle's up.
      const cu = (this.chaseUp ||= new THREE.Vector3(0, 0, 1));
      if (!weighty) cu.set(0, 0, 1);
      if (this.chaseHead === undefined || !this.hasLastFlight) {
        this.chaseHead = fp.heading;
        this.chasePitch = fp.pitch;
        if (weighty) cu.set(ux, uy, uz).normalize();
      } else {
        // (over the top of a loop the craft's heading and pitch are written the other way round from one step to the
        // next (unitposes.js poleFlipped): the view's lagging heading and pitch are put the same way round, or it would
        // swing across the loop to catch up)
        if (poleFlipped(this.fpHead ?? fp.heading, this.fpPitch ?? fp.pitch, fp.heading, fp.pitch)) {
          this.chaseHead += Math.PI;
          this.chasePitch = (this.fpPitch >= 0 ? Math.PI : -Math.PI) - this.chasePitch;
        }
        let dH = fp.heading - this.chaseHead;
        while (dH > Math.PI) dH -= Math.PI * 2;
        while (dH < -Math.PI) dH += Math.PI * 2;
        // (how much harder the view finds it to keep up at this speed: 1 at a crawl, 1 + SPEED_LAG.most flat out)
        const lagK = weighty ? 1 + SPEED_LAG.most * Math.min(1, Math.max(0, ((fp.speed || 0) - SPEED_LAG.slowAt) / (SPEED_LAG.fastAt - SPEED_LAG.slowAt))) : 1;
        this.lagK = lagK;
        const maxYaw = weighty ? WEIGHTY.yaw * lagK : 0.21;
        if (dH > maxYaw) {
          this.chaseHead = fp.heading - maxYaw;
          dH = maxYaw;
        } else if (dH < -maxYaw) {
          this.chaseHead = fp.heading + maxYaw;
          dH = -maxYaw;
        }
        let dP = fp.pitch - this.chasePitch;
        const maxPitch = weighty ? WEIGHTY.pitch * lagK : 0.13;
        if (dP > maxPitch) {
          this.chasePitch = fp.pitch - maxPitch;
          dP = maxPitch;
        } else if (dP < -maxPitch) {
          this.chasePitch = fp.pitch + maxPitch;
          dP = -maxPitch;
        }
        const pace = (this.boosting > 0.1 ? (weighty ? WEIGHTY.boost : 8.0) : weighty ? WEIGHTY.follow : 11.5) / lagK;
        const follow = 1 - Math.exp(-pace * dtReal);
        this.chaseHead += dH * follow;
        this.chasePitch += dP * follow;
        if (weighty) cu.lerp(_upTo.set(ux, uy, uz), follow).normalize();
      }
      this.fpHead = fp.heading;
      this.fpPitch = fp.pitch;
      let lagH = this.chaseHead - fp.heading;
      while (lagH > Math.PI) lagH -= Math.PI * 2;
      while (lagH < -Math.PI) lagH += Math.PI * 2;
      const lagP = this.chasePitch - fp.pitch;
      const lagScale = 1 - this.behindBlend;
      const cpSmooth = ease(this.cockpitBlend);
      const yawOff = this.behindBlend * Math.PI + (1 - cpSmooth) * this.freeYaw;
      const eyeYaw = fp.heading + yawOff + lagH * lagScale;
      const orbPitch = fp.pitch + (1 - cpSmooth) * this.freePitch + lagP * lagScale;
      const cy = Math.cos(eyeYaw),
        sy = Math.sin(eyeYaw),
        cop = Math.cos(orbPitch),
        sop = Math.sin(orbPitch);
      const accelPull = (this.accelNorm * 14 * (this.lagK || 1) + this.boosting * 20 + (this.speedNorm - 0.5) * 8) * FEEL;
      const orbDist = Math.max(this.dist * (0.82 + 0.32 * this.behindBlend) + accelPull, this.size * 3.1);
      const isPaused = !!this.paused;
      const shake = isPaused ? 0 : this.boosting > 0.15 ? (this.boosting - 0.15) * 0.14 : 0;
      const shX = shake ? Math.sin(now * 0.045) * shake : 0;
      const shZ = shake ? Math.cos(now * 0.058) * shake : 0;
      const lift = (this.centerZOffset || 0) + this.height * 0.92;
      _eye.set(p.x - cy * cop * orbDist + shX + cu.x * lift, p.y - sy * cop * orbDist + cu.y * lift, p.z - sop * orbDist + shZ + cu.z * lift);
      // The chase camera stays outside capital ships, space stations, turrets and rocks (the map's decorations too): it
      // comes in along its line to the craft at once when something is in the way, and goes back out smoothly.
      if (world && typeof world.meshStepNormal === 'function' && world.units) {
        const dx = _eye.x - p.x,
          dy = _eye.y - p.y,
          dz = _eye.z - p.z;
        const rayLen = Math.hypot(dx, dy, dz);
        let bestFrac = 1.0;
        if (rayLen > 1) {
          const scenery = world.starfighterMode && world.sfScenery;
          for (let i = 0, n = world.units.length + (scenery ? scenery.length : 0); i < n; i++) {
            const obs = i < world.units.length ? world.units[i] : scenery[i - world.units.length];
            if (!obs || obs.dead || obs.isFighter) continue;
            if (obs.type && (obs.type.bool('Is_Nebula') || obs.type.bool('Is_Ion_Storm'))) continue;
            const reach = Math.max(obs.hitRadius || 0, obs.collR || 0, obs.visualRadius || 0, obs.hitA || 0, obs.hitB || 0) + rayLen + 20;
            const odx = p.x - obs.x,
              ody = p.y - obs.y,
              odz = p.z - (obs.z || 0);
            if (odx * odx + ody * ody + odz * odz > reach * reach) continue;
            const t = world.meshStepNormal(obs, p.x, p.y, p.z, _eye.x, _eye.y, _eye.z, null);
            if (t >= 0) {
              const pad = Math.min(0.45, 5.5 / rayLen);
              bestFrac = Math.min(bestFrac, Math.max(Math.min(0.95, (this.size * 1.15) / rayLen), t - pad));
            }
          }
        }
        const curFrac = this.camClipFrac ?? 1.0;
        this.camClipFrac = bestFrac < curFrac ? bestFrac : curFrac + (bestFrac - curFrac) * Math.min(1, 1 - Math.exp(-7 * dtReal));
        if (this.camClipFrac < 0.999) {
          _eye.set(p.x + dx * this.camClipFrac, p.y + dy * this.camClipFrac, p.z + dz * this.camClipFrac);
        }
      }
      if (floor) _eye.z = Math.max(_eye.z, floor(_eye.x, _eye.y));
      _at.set(p.x + cy * cop * orbDist * 2.2, p.y + sy * cop * orbDist * 2.2, p.z + sop * orbDist * 2.2);

      // Exiting Battlefront mode: roll-continuous slerp back to RTS Battle View (zero roll snap.).
      if (!this.on && this.hasLastFlight) {
        if (this.cockpit) this.cockpit.root.visible = false;
        const s = ease(this.k);
        _from.copy(cam.position);
        cam.up.set(0, 0, 1);
        cam.lookAt(lx, ly, lz);
        _chaseQ.copy(cam.quaternion);
        cam.position.lerpVectors(_from, this.lastEye, s);
        cam.quaternion.copy(_chaseQ).slerp(this.lastQuat, s);
        return;
      }

      const cpT = ease(this.cockpitBlend);
      const enterS = ease(this.k);
      // Compute target chase quaternion cleanly
      cam.position.copy(_eye);
      cam.up.copy(cu);
      cam.lookAt(_at);
      if (weighty) cam.rotateZ(this.leanInto(isPaused ? null : fp.yawRate || 0, dtReal) * (1 - 2 * this.behindBlend));
      _chaseQ.copy(cam.quaternion);

      // Desired flight pose (interpolated smoothly between 3rd-person chase and 1st-person cockpit)
      const hT = ease(this.hullBlend);
      const desiredEye = _from.lerpVectors(_eye, _cpEye, cpT).lerp(_hullEye, hT);
      const desiredQ = _chaseQ.clone().slerp(_cpQ, cpT).slerp(_hullQ, hT);
      if (this.mode.startsWith('cine')) {
        this.cineT = (this.cineT || 0) + (isPaused ? 0 : dtReal);
        this.cinePose(cam, +this.mode.slice(4), p, fp, cu);
        desiredEye.copy(_cEye);
        desiredQ.copy(_cQ);
      }

      // Smoothly blend RTS entry swoop AND/or wingman/squadron transfer glide
      if (enterS < 0.999) {
        // Re-read RTS camera pose from before our temp lookAt (cam still holds _eye; use lastEye or rig pose via lx,ly,lz)
        cam.position.copy(this.hasLastFlight ? this.lastEye : _eye);
      }
      if (this.transferT < 1) {
        this.transferT = Math.min(1, this.transferT + dtReal / 0.42);
        const tt = ease(this.transferT);
        cam.position.lerpVectors(this.transferFromPos, desiredEye, tt);
        cam.quaternion.copy(this.transferFromQuat).slerp(desiredQ, tt);
      } else if (enterS < 0.999) {
        // Smooth RTS -> flight swoop using quaternion slerp (no roll snap.)
        const rtsPos = _at.copy(this.rtsPos || desiredEye);
        cam.position.copy(rtsPos);
        cam.up.set(0, 0, 1);
        cam.lookAt(lx, ly, lz);
        const rtsQ = _chaseQ.copy(cam.quaternion);
        cam.position.lerpVectors(rtsPos, desiredEye, enterS);
        cam.quaternion.copy(rtsQ).slerp(desiredQ, enterS);
      } else {
        cam.position.copy(desiredEye);
        cam.quaternion.copy(desiredQ);
      }
      this.lastEye.copy(cam.position);
      this.lastQuat.copy(cam.quaternion);
      this.lastAt.copy(cam.position).addScaledVector(_fwd, 500);
      this.hasLastFlight = true;

      const showCp = this.inCockpit;
      if (showCp) {
        (this.cockpit ||= new CockpitView()).update(
          cam,
          true,
          isPaused ? 0 : fp.yawRate || 0,
          isPaused ? 0 : fp.pitchRate || 0,
          dtReal,
          scene,
          _shipQ,
          isPaused ? 0 : fp.rollRate || 0,
          fp.shipType || '',
          isPaused ? 0 : this.accelNorm,
          isPaused ? 0 : this.boosting,
          this.mfdState
        );
      } else if (this.cockpit) {
        this.cockpit.root.visible = false;
      }
      this.updateSpeedStreaks(cam, scene, isPaused ? 0 : dtReal);
      return;
    }
    const cp = Math.cos(this.pitch);
    _fwd.set(Math.cos(this.yaw) * cp, Math.sin(this.yaw) * cp, -Math.sin(this.pitch));
    _eye.set(p.x, p.y, p.z + this.height).addScaledVector(_fwd, -this.dist);
    _eye.z += this.dist * LIFT;
    if (floor) _eye.z = Math.max(_eye.z, floor(_eye.x, _eye.y));
    _at.copy(_eye).addScaledVector(_fwd, this.dist * 2);
    const s = ease(this.k);
    _from.copy(cam.position);
    cam.position.lerpVectors(_from, _eye, s);
    _at.set(lx + (_at.x - lx) * s, ly + (_at.y - ly) * s, lz + (_at.z - lz) * s);
    cam.up.set(0, 0, 1);
    cam.lookAt(_at);
  }

  // A cinematic camera's place and turn (into _cEye and _cQ) for the craft at `p`, with _fwd, _up and _right its own
  // axes and `cu` the chase view's lagging up. The camera is left where it was.
  cinePose(cam, shot, p, fp, cu) {
    const s = this.cineSize || this.size;
    _cEye.set(p.x, p.y, p.z);
    _cUp.copy(_up);
    let look = true;
    if (shot === 4) {
      // just under and behind the craft, looking ahead along its belly: tipped up so the craft sits in the top part of
      // the frame (above the middle by UNDER_HIGH of the half-height), however wide the screen. It goes by `size`: any
      // nearer, a small craft's nose would cover the reticle
      const z = this.size,
        back = z * 0.9,
        below = Math.max(z * 0.3, z * 0.1 - (this.belly ?? -z * 0.3)),
        half = ((cam.fov || 50) * Math.PI) / 360;
      _cEye.addScaledVector(_fwd, -back).addScaledVector(_up, -below);
      _cQ.copy(_shipQ).multiply(_cineUp.setFromAxisAngle(_xAxis, Math.atan2(below, back) - half * UNDER_HIGH));
      look = false;
    } else if (shot === 5) {
      // straight behind, fixed to the craft
      _cEye.addScaledVector(_fwd, -s * 3.2).addScaledVector(_up, s * 0.1);
      _cQ.copy(_shipQ);
      look = false;
    } else if (shot === 6) {
      // slowly round the craft, level with it
      _h1.copy(_fwd).addScaledVector(cu, -_fwd.dot(cu));
      if (_h1.lengthSq() < 1e-6) _h1.copy(_right);
      _h1.normalize();
      _h2.crossVectors(cu, _h1);
      const a = Math.PI + this.cineT * ORBIT_PACE;
      _cEye.addScaledVector(_h1, Math.cos(a) * s * 4.2).addScaledVector(_h2, Math.sin(a) * s * 4.2).addScaledVector(cu, s * 0.7);
      _cUp.copy(cu);
    } else if (shot === 7 || shot === 8) {
      // high above or far below, the craft's nose to the top of the frame
      _cEye.addScaledVector(_up, (shot === 7 ? 1 : -1) * s * 6.5).addScaledVector(_fwd, -s * 1.0);
      _cUp.copy(_fwd);
    } else if (shot === 9) {
      // out ahead, looking back at the craft coming on
      _cEye.addScaledVector(_fwd, s * 5).addScaledVector(_up, s * 0.7);
    } else {
      // still, ahead of the craft and off to one side: it streaks past, then the camera waits further on
      // (how far ahead it waits and when it moves on go by `size`, so a small, fast craft does not outrun it)
      const f = this.flyby,
        dx = f ? p.x - f.x : 0,
        dy = f ? p.y - f.y : 0,
        dz = f ? p.z - f.z : 0;
      if (!f || dx * _fwd.x + dy * _fwd.y + dz * _fwd.z > this.size * FLYBY.past || dx * dx + dy * dy + dz * dz > (this.size * FLYBY.far) ** 2 || this.cineT - f.at > FLYBY.wait) {
        const side = (this.flybySide = -(this.flybySide || -1)),
          ahead = Math.max(this.size * 8, (fp.speed || 0) * FLYBY.ahead);
        this.flyby = {
          x: p.x + _fwd.x * ahead + _right.x * side * s * FLYBY.side + cu.x * s * FLYBY.up,
          y: p.y + _fwd.y * ahead + _right.y * side * s * FLYBY.side + cu.y * s * FLYBY.up,
          z: p.z + _fwd.z * ahead + _right.z * side * s * FLYBY.side + cu.z * s * FLYBY.up,
          at: this.cineT
        };
      }
      _cEye.set(this.flyby.x, this.flyby.y, this.flyby.z);
      _cUp.copy(cu);
    }
    if (look) {
      const keepPos = _h1.copy(cam.position),
        keepQ = _cQ.copy(cam.quaternion),
        keepUp = _h2.copy(cam.up);
      cam.position.copy(_cEye);
      cam.up.copy(_cUp);
      cam.lookAt(p.x, p.y, p.z);
      const q = cam.quaternion.clone();
      cam.position.copy(keepPos);
      cam.up.copy(keepUp);
      cam.quaternion.copy(keepQ);
      _cQ.copy(q);
    }
  }

  aimPoint(cam, z, far, out) {
    cam.getWorldDirection(_dir);
    const o = cam.position;
    let t = _dir.z < -1e-4 ? (z - o.z) / _dir.z : far;
    if (!(t > 0) || t > far) t = far;
    out.x = o.x + _dir.x * t;
    out.y = o.y + _dir.y * t;
    out.z = o.z + _dir.z * t;
    return out;
  }

  aim(state) {
    if (this.reticle) this.reticle.dataset.state = state || 'out';
  }

  showReticle(on) {
    if (!this.reticle) {
      const st = (this.styleEl = document.createElement('style'));
      st.textContent = `body.chase-view canvas { cursor: none !important; --cursor-hidden: 1; }
.chase-reticle { position: fixed; left: 50%; top: 50%; width: 34px; height: 34px; margin: -17px 0 0 -17px; z-index: 50; pointer-events: none; color: #d8e6f4; }
.chase-reticle[data-state="in"] { color: #ff7a3a; }
.chase-reticle svg { width: 100%; height: 100%; filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 2px #000); }
.chase-note { position: fixed; left: 50%; top: 104px; transform: translateX(-50%); z-index: 50; pointer-events: none; font: 12px "Segoe UI", sans-serif; color: #ffd76a; text-shadow: 0 0 3px #000, 0 0 3px #000; }`;
      document.head.appendChild(st);
      const r = (this.reticle = document.createElement('div'));
      r.className = 'chase-reticle';
      r.innerHTML =
        '<svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="2"><circle cx="17" cy="17" r="9"/><path d="M17 1v9M17 24v9M1 17h9M24 17h9"/><circle cx="17" cy="17" r="1.2" fill="currentColor"/></svg>';
      const n = (this.note = document.createElement('div'));
      n.className = 'chase-note';
      document.body.append(r, n);
    }
    const key = keyName(keysOf('DIRECT_VIEW')[0] || null);
    this.note.textContent = `Mouse to look, wheel to zoom, left button fires at the reticle, ${key} for the battle view`;
    this.note.style.display = on && this.mode === 'orbit' ? 'block' : 'none';
    this.reticle.style.display = on ? 'block' : 'none';
    document.body.classList.toggle('chase-view', on);
  }

  // How far the chase view leans (radians, over to the left when above 0) for a turn of `turn`, -1 (left) to 1 (right).
  // It holds still while `turn` is null.
  leanInto(turn, dt) {
    if (turn !== null) {
      const to = -Math.max(-1, Math.min(1, turn)) * WEIGHTY.lean,
        n = Math.max(1, Math.ceil(dt / 0.02));
      for (let i = 0; i < n; i++) {
        this.leanPace = (this.leanPace || 0) + ((to - (this.lean || 0)) * WEIGHTY.stiff - (this.leanPace || 0) * WEIGHTY.damp) * (dt / n);
        this.lean = (this.lean || 0) + this.leanPace * (dt / n);
      }
    }
    return this.lean || 0;
  }

  // Something has shaken the craft: a hit, a blast nearby. `amount` is 0 to 1; shakes add up and die away.
  addShake(amount) {
    this.shock = Math.min(1, (this.shock || 0) + amount);
  }

  // An explosion of this size in the battle, felt from as far off as it is large.
  blast(x, y, z, size) {
    if (!this.on || !this.hasLastFlight || !(size >= 25) || this.hyperFrac > 0.01) return;
    const d = Math.hypot(x - this.lastEye.x, y - this.lastEye.y, z - this.lastEye.z),
      felt = Math.min(0.6, (size * 0.6) / (d + 60)) - 0.05;
    if (felt > 0) this.addShake(felt);
  }

  // Shakes the view: hits and blasts (shock), the engines of a big ship close by (rumble), and the hyperspace tunnel.
  // It only turns the camera, and by less than a degree, so the aim stays readable. Several slow waves that never line
  // up make a rumble; a single fast one would buzz.
  shakeView(cam, hf, dt) {
    this.shock = Math.max(0, (this.shock || 0) - dt * 1.5);
    const ride = hf >= 0.65 ? 1 : hf / 0.65;
    this.rideShake = (this.rideShake || 0) + (ride - (this.rideShake || 0)) * Math.min(1, dt * 3);
    if (this.paused || (!this.on && hf <= 0.01)) return;
    const t = (this.shakeTime = (this.shakeTime || 0) + dt),
      swell = 0.7 + 0.3 * Math.sin(t * 0.9) * Math.sin(t * 2.3),
      steady = 0.0011 * (this.rumble || 0) + (this.inCockpit ? 0.0026 : 0.0034) * this.rideShake * swell,
      hit = 0.012 * this.shock * this.shock,
      amp = steady + hit;
    if (amp < 1e-5) return;
    cam.rotateX(amp * (Math.sin(t * 31) * 0.5 + Math.sin(t * 19.3 + 1.1) * 0.5));
    cam.rotateY(amp * (Math.sin(t * 27.1 + 2.4) * 0.5 + Math.sin(t * 16.7 + 0.6) * 0.5));
    // The tunnel also sways slowly from side to side.
    cam.rotateZ(amp * Math.sin(t * 23.9 + 4) + 0.012 * this.rideShake * Math.sin(t * 1.3));
  }

  // The hyperspace tunnel around the ship or cockpit, as the films show it (depth-tested so the cockpit's struts and the
  // hull stay in front of it), and the shake as the ship drops out into real space.
  updateHyperspaceTunnel(cam, scene, dt) {
    if (!cam || !scene) return;
    const hf = Math.max(0, Math.min(1, this.hyperFrac || 0));
    const dtR = Math.min(0.05, Math.max(0, dt || 1 / 60));
    this.shakeView(cam, hf, dtR);

    // Crisp damped camera shake as the ship punches out of hyperspace into real space
    if (this.hyperShake > 0) {
      this.hyperShake = Math.max(0, this.hyperShake - dtR);
      if (!this.paused && this.hyperShake > 0) {
        // A soft rumble, not a jolt: it eases in over the first tenth of a second instead of starting at full
        // strength, sways at a few hertz rather than buzzing, and dies away smoothly.
        const left = this.hyperShake / 0.48,
          rise = Math.min(1, (1 - left) / 0.2),
          s = rise * rise * (3 - 2 * rise) * left * left;
        const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.02;
        const amp = (this.inCockpit ? 0.0045 : 0.006) * s;
        cam.rotation.z += Math.sin(t * 2.1) * amp;
        cam.rotation.x += Math.cos(t * 1.7) * amp * 0.6;
        cam.position.x += Math.sin(t * 2.9) * s * 0.12;
        cam.position.y += Math.cos(t * 2.3) * s * 0.12;
      }
    }

    if (hf <= 0.01) {
      if (this.hyperTunnel) this.hyperTunnel.visible = false;
      return;
    }

    if (!this.hyperTunnel) {
      const group = new THREE.Group();
      // Drawn after every glow, bolt and sprite in the battle (those sit at 5-7) so none of them shows through the walls,
      // and before the cockpit (10), whose struts and glass sit inside the tunnel.
      group.renderOrder = 8;
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uHyper: { value: 1 }
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uHyper;
          varying vec2 vUv;
          // The film look: a churning blue cloud tunnel; nearing the end it blooms to white, thin streak lines come out of
          // the white, then (dropping out) they turn crisp on dark blue, shorten to dashes and dots, and space opens.
          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          // (noise that wraps around the tube: per cells around it)
          float noiseP(vec2 p, float per) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            // (quintic: smooth across the cells' edges, so no creases show where they meet)
            f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
            float x0 = mod(i.x, per);
            float x1 = mod(i.x + 1.0, per);
            float a = hash(vec2(x0, i.y));
            float b = hash(vec2(x1, i.y));
            float c = hash(vec2(x0, i.y + 1.0));
            float d = hash(vec2(x1, i.y + 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }
          void main() {
            // vUv.x goes around the tube, vUv.y from the camera end (0) to the far end (1)
            float ride = clamp((1.0 - uHyper) / 0.28, 0.0, 1.0);
            float exitT = clamp((0.64 - uHyper) / 0.64, 0.0, 1.0);
            float dropped = uHyper < 0.68 ? 1.0 : 0.0;
            float x = vUv.x;
            float z = vUv.y;
            float t = uTime;
            // Film hyperspace: the cloud tunnel, churning: its lobes swirl round as they rush past, twisted by a slow warp, in
            // four sizes of cloud, with dark gulfs between them, bright folds on their edges and thin wisps
            float sw = z * 0.45 + t * 0.04;
            float warp = noiseP(vec2((x + sw) * 5.0, z * 2.5 - t * 1.3), 5.0);
            float xs = x + sw + (warp - 0.5) * 0.09;
            float n1 = noiseP(vec2(xs * 6.0, z * 3.0 - t * 1.9), 6.0);
            float n2 = noiseP(vec2(xs * 12.0, z * 6.0 - t * 2.6), 12.0);
            float n3 = noiseP(vec2(xs * 24.0, z * 11.0 - t * 3.4), 24.0);
            float n4 = noiseP(vec2(xs * 48.0, z * 19.0 - t * 4.6), 48.0);
            float wisp = noiseP(vec2(xs * 40.0 + z * 4.0, z * 2.2 - t * 4.2), 40.0);
            // (the finest cloud thins out toward the far end, where the narrowing tube would crowd it into streaks)
            float fine = 1.0 - smoothstep(0.55, 0.95, z);
            float cloud = clamp(n1 * 0.48 + n2 * 0.28 + (n3 * 0.16 + n4 * 0.08) * fine + (0.24 - 0.24 * fine) * 0.5, 0.0, 1.0);
            float fold = smoothstep(0.5, 0.85, n3) * fine;
            vec3 deep = vec3(0.02, 0.09, 0.3);
            vec3 mid = vec3(0.16, 0.42, 0.78);
            vec3 pale = vec3(0.7, 0.86, 0.98);
            vec3 col = mix(deep * 0.75, mid, smoothstep(0.3, 0.7, cloud));
            col = mix(col, deep * 0.4, (1.0 - smoothstep(0.22, 0.42, cloud)) * 0.45);
            col += pale * fold * fold * 0.22 * smoothstep(0.38, 0.72, cloud);
            col += pale * pow(wisp, 3.0) * 0.6 * smoothstep(0.35, 0.8, cloud);
            col += pale * pow(z, 5.0) * 0.9;
            // ...blooming to white near the end of the ride
            float bloom = smoothstep(0.25, 0.75, ride);
            float rays = pow(noiseP(vec2(x * 90.0, z * 1.2 - t * 2.0), 90.0), 2.0);
            col = mix(col, vec3(0.62, 0.84, 0.96) + rays * 0.25, bloom * 0.8);
            float white = smoothstep(0.55, 0.8, ride) * (1.0 - 0.55 * smoothstep(0.85, 1.0, ride));
            col = mix(col, vec3(0.93, 0.97, 1.0), white * 0.85);
            // The streak lines: thin, each around the tube on its own line, rushing past
            float cells = 420.0;
            float cx = x * cells;
            float ci = floor(cx);
            float h = hash(vec2(ci, 7.13));
            float h2 = hash(vec2(ci, 19.7));
            float width = (0.16 + 0.22 * h2) * mix(0.3, 1.0, smoothstep(0.0, 0.6, z));
            float line = 1.0 - smoothstep(width * 0.5, width * 0.5 + 0.18, abs(fract(cx) - 0.5));
            float len = mix(0.88, 0.04, smoothstep(0.05, 0.65, exitT));
            float seg = fract(z * (2.0 + 2.5 * h) + t * (2.6 + 2.2 * h) + h * 17.0);
            float on = (1.0 - smoothstep(len - 0.05, len, seg)) * smoothstep(0.0, 0.04, seg) * step(0.22, h2);
            // (none in the dark middle, which widens as the ship drops out)
            float hole = 1.0 - smoothstep(0.78 - 0.45 * exitT, 0.98 - 0.45 * exitT, z);
            float streak = line * on * mix(1.0, hole, max(dropped, smoothstep(0.85, 1.0, ride)));
            vec3 streakCol = mix(vec3(0.42, 0.62, 0.95), vec3(0.88, 0.95, 1.0), h);
            float edgeFade = smoothstep(0.0, 0.08, z);
            if (dropped < 0.5) {
              float s = smoothstep(0.72, 0.95, ride);
              col = mix(col * (1.0 - 0.3 * s), streakCol + 0.15, streak * s);
              gl_FragColor = vec4(col, edgeFade);
              return;
            }
            // Dropping out: the streaks crisp on a dark blue that clears away, then shorten and go
            vec3 bg = mix(vec3(0.55, 0.78, 0.92), vec3(0.02, 0.05, 0.14), smoothstep(0.0, 0.2, exitT));
            float bgA = (1.0 - smoothstep(0.1, 0.55, exitT)) * (0.35 + 0.65 * hole);
            float sA = streak * (1.0 - smoothstep(0.75, 1.0, exitT));
            float alpha = sA + bgA * (1.0 - sA);
            if (alpha < 0.01) discard;
            vec3 c = (streakCol * sA + bg * bgA * (1.0 - sA)) / alpha;
            gl_FragColor = vec4(c, alpha * edgeFade);
          }
        `,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        depthTest: true
      });
      // Tapered tunnel around ship/cockpit: rotateX(-PI/2) puts top (+Y, r=38, vUv.y=1) at -Z (front vanishing point)
      // and bottom (-Y, r=125, vUv.y=0) at +Z (around camera/ship).
      // (cut finely along and around: a tapered tube in long single faces bends its pattern at each face's diagonal,
      // which showed as saw-tooth creases in the cloud)
      const cylGeo = new THREE.CylinderGeometry(38, 125, 620, 96, 48, true);
      cylGeo.rotateX(-Math.PI / 2);
      cylGeo.translate(0, 0, -285);
      const cylMesh = new THREE.Mesh(cylGeo, mat);
      cylMesh.frustumCulled = false;
      // The same tunnel behind, so looking round or back (free look, the look-behind key, the cinematic cameras) never
      // shows its open end: mirrored, with its pattern turned round and run backward in time, so its cloud swirls the
      // same way and rushes past in the same direction as the front's. The two ends cross-fade where they overlap.
      const rearGeo = cylGeo.clone();
      rearGeo.scale(1, 1, -1);
      const ruv = rearGeo.attributes.uv;
      for (let i = 0; i < ruv.count; i++) ruv.setX(i, 1 - ruv.getX(i));
      const rearMat = mat.clone();
      const rearMesh = new THREE.Mesh(rearGeo, rearMat);
      rearMesh.frustumCulled = false;

      // Bright vanishing-point core cap at the far end of the tunnel (fades away first as realspace opens.)
      const capMat = new THREE.ShaderMaterial({
        uniforms: { uHyper: { value: 1 } },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform float uHyper;
          varying vec2 vUv;
          void main() {
            float d = length(vUv - 0.5) * 2.0;
            float ride = clamp((1.0 - uHyper) / 0.28, 0.0, 1.0);
            float exitT = clamp((0.64 - uHyper) / 0.64, 0.0, 1.0);
            // The bright far end of the tunnel, a little darker than the white once the streaks come, then dark blue and
            // clear as the ship drops out.
            float a = (1.0 - smoothstep(0.92, 1.0, d)) * (1.0 - smoothstep(0.0, 0.3, exitT));
            if (a < 0.01) discard;
            vec3 core = mix(vec3(0.72, 0.9, 1.0), vec3(0.97, 0.99, 1.0), 1.0 - d);
            float s = smoothstep(0.8, 1.0, ride);
            vec3 col = mix(core, mix(vec3(0.3, 0.45, 0.62), vec3(0.62, 0.8, 0.92), d), s);
            col = mix(col, vec3(0.02, 0.05, 0.14), smoothstep(0.0, 0.12, exitT));
            gl_FragColor = vec4(col, a);
          }
        `,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        depthTest: true
      });
      const capGeo = new THREE.CircleGeometry(42, 28);
      capGeo.translate(0, 0, -593);
      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.frustumCulled = false;

      const rearCap = new THREE.Mesh(capGeo.clone().scale(1, 1, -1), capMat);
      rearCap.frustumCulled = false;
      group.add(cylMesh, capMesh, rearMesh, rearCap);
      group.userData = { mat, capMat, rearMat };
      this.hyperTunnel = group;
      scene.add(group);
    }
    if (this.hyperTunnel.parent !== scene) scene.add(this.hyperTunnel);
    this.hyperTunnel.visible = true;
    this.hyperTunnel.position.copy(cam.position);
    // (along the craft while it is flown; the camera's own way otherwise, as on a stale pose)
    this.hyperTunnel.quaternion.copy(this.tunnelQ && this.tunnelQAt === this.last && isFlightView(this.mode) ? this.tunnelQ : cam.quaternion);
    if (!this.paused) this._hyperTime = (this._hyperTime || 0) + dtR;
    this.hyperTunnel.userData.mat.uniforms.uTime.value = this._hyperTime || 0;
    this.hyperTunnel.userData.rearMat.uniforms.uTime.value = -(this._hyperTime || 0);
    this.hyperTunnel.userData.rearMat.uniforms.uHyper.value = hf;
    this.hyperTunnel.userData.mat.uniforms.uHyper.value = hf;
    this.hyperTunnel.userData.capMat.uniforms.uHyper.value = hf;
  }

  destroy() {
    this.exit();
    document.removeEventListener('pointerlockchange', this.lockChange);
    this.cockpit?.destroy?.();
    this.cockpit = null;
    if (this.hyperTunnel) {
      this.hyperTunnel.traverse?.(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this.hyperTunnel.parent?.remove(this.hyperTunnel);
      this.hyperTunnel = null;
    }
    if (this.speedLines) {
      this.speedLines.traverse?.(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          o.material.map?.dispose?.();
          o.material.dispose();
        }
      });
      this.speedLines.parent?.remove(this.speedLines);
      this.speedLines = null;
    }
    this.styleEl?.remove();
    this.styleEl = null;
    this.reticle?.remove();
    this.note?.remove();
  }
}
