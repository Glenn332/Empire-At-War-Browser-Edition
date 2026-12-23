// The chase and cockpit camera's Starfighter methods (ChaseView, chaseview.js): flight pose, shake, speed streaks, cinematic views and the hyperspace tunnel.
import * as THREE from 'three';
import { CockpitView } from './sfcockpitview.js';
import { isFlightView } from './sfcinecams.js';
import { slipTunnel } from './sfslipspace.js';

// The cinematic cameras (sfcinecams.js) are placed in the craft's own size (ChaseView.fit), so each frames every craft
// alike.
// How fast the orbit camera goes round (radians a second), and how far ahead of the craft (seconds of flight) the
// fly-by camera waits, how far to the side and above (craft sizes), and how far past it the craft goes (or how long a
// craft that turned away is waited for, seconds) before the camera moves on ahead again.
const ORBIT_PACE = 0.3;

const FLYBY = { ahead: 1.2, side: 1.2, up: 0.4, past: 7, far: 60, wait: 4 };

const UNDER_HIGH = 0.6;

// How much further than it flies the pilot's craft is drawn banked in a full turn (radians): 20 degrees more, 40 in all.
const MORE_BANK = 0.35,
  _bank = new THREE.Matrix4();

// The speed streaks' pictures (ChaseView._makeVfxTexture), by kind.
const vfxCanvases = new Map();

export const chaseMethods = ({ LOOK, FEEL, WEIGHTY, FRAME, _box, _fwd, _up, _right, _drawn, _shipQ, _xAxis, _cineUp, _h1, _h2, _cEye, _cUp, _cQ }) => ({
  get inCockpit() {
    return this.on && this.k > 0.78 && this.cockpitBlend > 0.72;
  },

  prewarmCockpit(shipType = '') {
    (this.cockpit ||= new CockpitView()).prewarm(shipType);
  },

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
  },

  // The view cuts to the camera just chosen (ui.js cinemaShot): no blend from the one before.
  cut() {
    this.cockpitBlend = this.mode === 'cockpit' ? 1 : 0;
    this.hullBlend = this.mode === 'hull' ? 1 : 0;
    this.transferT = 1;
    this.cineT = 0;
    this.flyby = null;
    this.chaseHead = undefined;
    this.chasePitch = undefined;
  },

  beginTransferGlide(cam) {
    if (!cam) return;
    this.transferFromPos.copy(cam.position);
    this.transferFromQuat.copy(cam.quaternion);
    this.transferT = 0;
    this.prevSpeed = null;
    this.chaseHead = undefined;
    this.chasePitch = undefined;
  },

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
  },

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
  },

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
  },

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
  },

  updateSpeedStreaks(cam, scene, dtReal) {
    // (none in the air of a planet: sflandview.js)
    if (this.overLand) {
      if (this.speedLines) this.speedLines.visible = false;
      return;
    }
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
  },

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
  },

  // Slides the camera `eye` to the inside of a turn, and up or down into a climb or dive (FRAME); `fp` is null while paused.
  slideInto(fp, dt, dist, eye) {
    if (fp) {
      const k = 1 - Math.exp(-FRAME.pace * dt),
        to = v => Math.max(-1, Math.min(1, v || 0));
      this.slideSide = (this.slideSide || 0) + (to(fp.yawRate) - (this.slideSide || 0)) * k;
      this.slideUp = (this.slideUp || 0) + (to(fp.pitchRate) - (this.slideUp || 0)) * k;
    }
    eye.addScaledVector(_right, (this.slideSide || 0) * FRAME.slide * dist).addScaledVector(_up, (this.slideUp || 0) * FRAME.dive * dist);
  },

  // The pilot's own craft is drawn banked further into a turn than it flies (its guns and hull go by the battle's roll,
  // which this leaves alone). A craft shown at the same pose again is not turned twice.
  bankDrawn(world, fp, dt) {
    const u = world.possessedEntityId ? (this.bankUnit?.id === world.possessedEntityId ? this.bankUnit : world.units.find(x => x.id === world.possessedEntityId)) : null;
    if (this.bankUnit && this.bankUnit !== u) this.bankUnit.view = undefined;
    this.bankUnit = u;
    if (fp) {
      const rolling = Math.abs(fp.rollRate) > 0.05,
        to = rolling ? 0 : -Math.max(-1, Math.min(1, fp.yawRate * 1.2)) * MORE_BANK,
        was = this.moreBank || 0;
      this.moreBank = was + (to - was) * (1 - Math.exp(-(Math.abs(to) > Math.abs(was) ? 5 : 3.5) * dt));
    }
    if (!u?.obj || u.hyper) return;
    const more = this.moreBank || 0,
      e = u.obj.matrix.elements,
      did = (this.bankDid ||= [NaN, NaN, NaN]);
    (u.view ||= { heading: 0, pitch: 0, roll: 0 }).heading = u.heading;
    u.view.pitch = u.pitch || 0;
    u.view.roll = (u.roll || 0) + more;
    if (e[0] === did[0] && e[1] === did[1] && e[8] === did[2]) return;
    u.obj.matrix.multiply(_bank.makeRotationY(more));
    did[0] = e[0];
    did[1] = e[1];
    did[2] = e[8];
  },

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
  },

  // Something has shaken the craft: a hit, a blast nearby. `amount` is 0 to 1; shakes add up and die away.
  addShake(amount) {
    this.shock = Math.min(1, (this.shock || 0) + amount);
  },

  // An explosion of this size in the battle, felt from as far off as it is large.
  blast(x, y, z, size) {
    if (!this.on || !this.hasLastFlight || !(size >= 10) || this.hyperFrac > 0.01) return;
    const d = Math.hypot(x - this.lastEye.x, y - this.lastEye.y, z - this.lastEye.z),
      // (a fighter's only close by, and never much)
      felt = size >= 25 ? Math.min(0.6, (size * 0.6) / (d + 60)) - 0.05 : d < 250 ? 0.25 * (1 - d / 250) : 0;
    if (felt > 0) this.addShake(felt);
  },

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
  },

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
      slipTunnel([mat, rearMat], capMat); // (a source whose ships jump another way: sfslipspace.js)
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
});
