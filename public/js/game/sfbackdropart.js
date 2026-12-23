// The ships of the battle beyond (sfbackdrop.js) as pictures. Each ship is photographed once, as it lies and in the map's own
// light, from the map, and is then one flat picture turned to the viewer (one right over or under the map lies flat). However detailed a mod's models are,
// the whole of it is one draw of a few thousand corners. The pictures are taken a few a frame while the battle opens. Only
// the few that look largest are drawn as models, as many as a set number of triangles allows.
import * as THREE from 'three';
import { buildModel, getModelData, instanceable, lighting, updateBillboards } from '../model.js';
import { db } from '../gamedata.js';
import { sfShipScale } from './sfshipscale.js';
import { unitTeamColor } from './teamcolor.js';
import { ICONIC, KNOWN, shipAt } from './sfbackdrop.js';
import { mergeableGeometry, mergeGeometries, mergeKey } from './landinstances.js';

const SLOTS = ['capital', 'cruiser', 'frigate', 'escortFrigate', 'carrier', 'corvette'];
const SHEET = 2048, // the width of the sheet all the pictures are on,
  BANDS = 8, // taken in this many bands one after the other,
  BAND = 512, // each this high,
  SHEET_HIGH = BANDS * BAND,
  FINE = 2, // each at this many times its size and then scaled down
  SHARPEST = 1400, // pixels to a radian: about what a screen shows
  EDGE = 3, // empty room round each, so that none runs into the next in the smaller copies
  A_FRAME = 10; // pictures taken a frame
const FAR = 30000;
// (with no view given, planes nothing is behind)
const NO_SIDES = [0, 1, 2, 3].map(() => ({ normal: { x: 0, y: 0, z: 0 }, constant: Infinity }));
const NEAR_SIZE = 0.075, // a ship this large in view (its length over its distance) is drawn as a model,
  NEAR_MOST = 12, // at most this many of them
  NEAR_TRIANGLES = 300000, // and this many triangles in all;
  NEAR_LOOK = 0.5, // looked over this often (seconds),
  NEAR_SWAP = 0.6; // and its picture is kept this long under it, while the card makes it ready

// What side `s` (sfmode.js teamState) can send, shortest first: the ships of its faction's table whose models are here.
export function backdropKinds(world, s) {
  const names = new Set(SLOTS.flatMap(slot => (s.fleet?.ships?.[slot] || []).map(e => (Array.isArray(e) ? e[0] : e)))),
    // (a table lists the best-known ship of a class first)
    first = new Set(SLOTS.map(slot => [s.fleet?.ships?.[slot]?.[0]].flat()[0])),
    kinds = [];
  for (const name of names) {
    const type = db.type(name),
      data = type && getModelData(type.str('Space_Model_Name'));
    if (!data) continue;
    const box = buildModel(data, { headless: true }).box,
      scale = sfShipScale(world, type, box) || type.num('Scale_Factor', 1) * 2.5,
      color = s.owner ? unitTeamColor(world.colorize !== false, type, s.owner.factionName, s.owner.color) : null;
    kinds.push({ type, data, box, scale, color, length: (box.max.y - box.min.y) * scale, fame: s.fleet.backdropFame?.[name] ?? (name === s.fleet.iconic ? ICONIC : first.has(name) ? KNOWN : 1), inst: null });
  }
  return kinds.sort((a, b) => a.length - b.length || (a.type.name < b.type.name ? -1 : 1));
}

function modelOf(kind) {
  const inst = buildModel(kind.data, { teamColor: kind.color, fresh: true });
  for (const [name, mesh] of inst.meshByName) {
    if (/BLAST|GIRDER/.test(name) || name === 'SHIELD') mesh.visible = false;
    else if (/^ENGINE/.test(name)) mesh.visible = true;
  }
  for (const n of kind.type.list('HardPoints')) {
    const def = db.hardpoint(n),
      part = def && getModelData(def.str('Model_To_Attach')),
      bone = part && (inst.bone(def.str('Attachment_Bone')) || inst.bone(def.str('Collision_Mesh')));
    if (bone) bone.add(buildModel(part, { teamColor: kind.color, fresh: true }).root);
  }
  return inst;
}
function trianglesOf(root) {
  let n = 0;
  root.traverseVisible(o => {
    if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  });
  return n;
}
function texturesHere(root) {
  let here = true;
  root.traverse(o => {
    for (const u of Object.values(o.material?.uniforms || {})) if (u.value?.userData?.pending) here = false;
  });
  return here;
}

const _m = new THREE.Matrix4(),
  _x = new THREE.Vector3(),
  _y = new THREE.Vector3(),
  _z = new THREE.Vector3(),
  _v = new THREE.Vector3(),
  _at = { x: 0, y: 0, z: 0 };

// The turn of a model (nose along -y) that heads along (dx, dy, dz) with its masts up, but for its roll.
function turnOf(s, out) {
  _y.set(-s.dx, -s.dy, -s.dz);
  _x.crossVectors(_y, _z.set(0, 0, 1)).normalize();
  _z.crossVectors(_x, _y);
  _x.applyAxisAngle(_y, s.roll || 0);
  _z.applyAxisAngle(_y, s.roll || 0);
  return out.makeBasis(_x, _y, _z);
}

// Puts boxes ({ w, h }) in rows in bands of `width` x `band`; false when they do not fit in `bands` of them.
export function packTiles(tiles, width, band, bands) {
  let b = 0,
    x = 0,
    y = 0,
    row = 0;
  for (const t of [...tiles].sort((p, q) => q.h - p.h || q.w - p.w)) {
    if (x + t.w > width) {
      x = 0;
      y += row;
      row = 0;
    }
    if (y + t.h > band) {
      b++;
      x = y = row = 0;
    }
    if (b >= bands || t.w > width || t.h > band) return false;
    t.band = b;
    t.x = x;
    t.y = y;
    x += t.w;
    row = Math.max(row, t.h);
  }
  return true;
}

export class SfBackdropArt {
  // `kinds`: each side's (backdropKinds), which the ships of `laid` name by side and number. `min`, `max`: the map's bounds.
  constructor(laid, kinds, min, max, { nearLeast = 0 } = {}) {
    this.ships = laid.ships;
    // (this many of the largest are models whatever their triangles: a source whose models are heavy, sffactions.js
    // backdropNear)
    this.nearLeast = nearLeast;
    this.grown = laid.scale || 1; // (sfbackdrop.js spreadBackdrop)
    this.kinds = kinds;
    this.min = min;
    this.max = max;
    this.mesh = null;
    this.models = new Set(); // the tiles drawn as models
    this.lookedAt = -Infinity;
    this.tiles = this.ships.map((s, i) => this.frameOf(s, i)).filter(Boolean);
    for (let sharp = SHARPEST; ; sharp *= 0.9) {
      for (const t of this.tiles) {
        const k = Math.min(sharp / t.dist, (BAND - 2 * EDGE - 3) / (2 * Math.max(t.halfW, t.halfH)));
        t.w = Math.ceil(2 * t.halfW * k) + 2 * EDGE + 2;
        t.h = Math.ceil(2 * t.halfH * k) + 2 * EDGE + 2;
      }
      this.sharp = sharp; // (as fine as fits on the sheet)
      if (packTiles(this.tiles, SHEET, BAND, BANDS)) break;
    }
    this.tiles.sort((a, b) => a.band - b.band);
    this.next = 0;
    this.band = 0;
    this.busy = false;
    this.done = !this.tiles.length;
  }

  // Turns `cam` to ship s from where its picture is taken: the part of the map's middle nearest to it, or for a ship more
  // over or under the map than beside it, right under or over it. True for such a one.
  aim(cam, s) {
    const { min, max } = this,
      within = (v, a, b, k) => Math.max((a + b) / 2 - ((b - a) / 2) * k, Math.min((a + b) / 2 + ((b - a) / 2) * k, v)),
      steep = Math.hypot(s.x - within(s.x, min.x, max.x, 1), s.y - within(s.y, min.y, max.y, 1)) < Math.abs(s.z) * 0.8;
    if (steep) {
      cam.up.set(0, 1, 0);
      cam.position.set(s.x, s.y, 0);
    } else {
      cam.up.set(0, 0, 1);
      cam.position.set(within(s.x, min.x, max.x, 0.5), within(s.y, min.y, max.y, 0.5), 0);
    }
    cam.lookAt(s.x, s.y, s.z);
    cam.updateMatrixWorld();
    return steep;
  }

  // Where ship i's hull lies in that view: its middle's offset from the ship's place, and half
  // its width and height there.
  frameOf(s, i) {
    const kind = this.kinds[s.side][s.kind];
    if (!kind) return null;
    const cam = (this.sight ||= new THREE.OrthographicCamera()),
      steep = this.aim(cam, s);
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0),
      up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1),
      turn = turnOf(s, _m),
      { min, max } = kind.box;
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y])
        for (const z of [min.z, max.z]) {
          _v.set(x, y, z).multiplyScalar(kind.scale).applyMatrix4(turn);
          x0 = Math.min(x0, _v.dot(right));
          x1 = Math.max(x1, _v.dot(right));
          y0 = Math.min(y0, _v.dot(up));
          y1 = Math.max(y1, _v.dot(up));
        }
    return { ship: i, kind, flat: steep ? Math.sign(s.z) : 0, dist: cam.position.distanceTo(_v.set(s.x, s.y, s.z)), midX: (x0 + x1) / 2, midY: (y0 + y1) / 2, halfW: ((x1 - x0) / 2) * 1.04, halfH: ((y1 - y0) / 2) * 1.04 };
  }

  // Takes the next few pictures with renderer `r`, until all are taken and the mesh is made.
  step(r) {
    if (this.done || this.busy) return;
    const W = SHEET * FINE,
      H = BAND * FINE;
    if (!this.scene) {
      this.scene = new THREE.Scene();
      this.cam = new THREE.OrthographicCamera();
      this.holder = new THREE.Group();
      this.holder.matrixAutoUpdate = false;
      this.scene.add(this.holder);
      this.sheet = new Uint8Array(SHEET * SHEET_HIGH * 4);
      // (the same pictures on black and on white: what differs is how much of the sky shows through)
      this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(W, H));
    }
    const first = this.tiles[this.next];
    for (let k = this.next; k < Math.min(this.tiles.length, this.next + A_FRAME); k++) {
      const kind = this.tiles[k].kind;
      if (!kind.inst) {
        kind.inst = modelOf(kind);
        kind.triangles = trianglesOf(kind.inst.root);
      }
      if (!texturesHere(kind.inst.root)) return;
    }
    const was = {
      target: r.getRenderTarget(),
      clear: r.getClearColor(new THREE.Color()),
      alpha: r.getClearAlpha(),
      auto: r.autoClear,
      shadowOn: lighting.shadowOn.value,
      shadow: lighting.shadowMatrix.value.clone(),
      fog: lighting.fogRange.value.clone(),
      ambient: lighting.ambient.value.clone(),
      bounceDir: lighting.fillDir2.value.clone(),
      bounce: lighting.fillColor2.value.clone()
    };
    try {
      r.autoClear = false;
      r.syncPipelines = true;
      // (no shadows fall on them, but a hull still shades its own far side)
      lighting.shadowOn.value = 1;
      lighting.shadowMatrix.value.set(0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 1);
      lighting.fogRange.value.set(0, 0);
      // (a little more light in their shadowed sides, and some from the planet under them, so one lit from behind still reads
      // as a ship against the planet's glow and not a black cut-out)
      lighting.ambient.value.multiplyScalar(1.3);
      lighting.fillDir2.value.set(0, 0, -1);
      lighting.fillColor2.value.setRGB(0.16, 0.2, 0.27);
      if (first.band !== this.cleared) {
        this.cleared = first.band;
        this.targets.forEach((t, white) => {
          t.viewport.set(0, 0, W, H);
          r.setRenderTarget(t);
          r.setClearColor(new THREE.Color(white, white, white), 1);
          r.clear();
        });
      }
      for (let n = 0; n < A_FRAME && this.tiles[this.next]?.band === first.band; n++) this.take(r, this.tiles[this.next++]);
    } finally {
      lighting.shadowOn.value = was.shadowOn;
      lighting.shadowMatrix.value.copy(was.shadow);
      lighting.fogRange.value.copy(was.fog);
      lighting.ambient.value.copy(was.ambient);
      lighting.fillDir2.value.copy(was.bounceDir);
      lighting.fillColor2.value.copy(was.bounce);
      r.syncPipelines = false;
      r.autoClear = was.auto;
      r.setClearColor(was.clear, was.alpha);
      r.setRenderTarget(was.target);
    }
    if (this.tiles[this.next]?.band !== first.band) this.read(r, first.band);
  }

  take(r, t) {
    const s = this.ships[t.ship],
      { cam, holder } = this,
      root = t.kind.inst.root,
      deep = t.kind.length * 2;
    turnOf(s, holder.matrix).scale(_v.setScalar(t.kind.scale)).setPosition(s.x, s.y, s.z);
    holder.add(root);
    this.aim(cam, s);
    cam.left = t.midX - t.halfW;
    cam.right = t.midX + t.halfW;
    cam.bottom = t.midY - t.halfH;
    cam.top = t.midY + t.halfH;
    cam.near = Math.max(1, t.dist - deep);
    cam.far = t.dist + deep;
    cam.updateProjectionMatrix();
    this.scene.updateMatrixWorld(true);
    updateBillboards(t.kind.inst, cam);
    t.kind.inst.syncFromBones();
    for (const target of this.targets) {
      target.viewport.set((t.x + EDGE) * FINE, (t.y + EDGE) * FINE, (t.w - 2 * EDGE) * FINE, (t.h - 2 * EDGE) * FINE);
      r.setRenderTarget(target);
      r.render(this.scene, cam);
    }
    holder.remove(root);
  }

  async read(r, band) {
    this.busy = true;
    const W = SHEET * FINE,
      H = BAND * FINE,
      on = this.targets.map(() => new Uint8Array(W * H * 4));
    if (r.isWebGLRenderer) this.targets.forEach((t, i) => r.readRenderTargetPixels(t, 0, 0, W, H, on[i]));
    else for (let i = 0; i < 2 && !this.gone; i++) await r.readRenderTargetPixelsAsync(this.targets[i], 0, 0, W, H, on[i]);
    if (this.gone) return;
    const [black, white] = on,
      out = this.sheet,
      part = 1 / (FINE * FINE);
    let o = band * BAND * SHEET * 4;
    for (let y = 0; y < BAND; y++)
      for (let x = 0; x < SHEET; x++, o += 4) {
        let R = 0,
          G = 0,
          B = 0,
          through = 0;
        for (let j = 0; j < FINE; j++)
          for (let i = 0, p = ((y * FINE + j) * W + x * FINE) * 4; i < FINE; i++, p += 4) {
            R += black[p];
            G += black[p + 1];
            B += black[p + 2];
            through += (white[p] - black[p] + white[p + 1] - black[p + 1] + white[p + 2] - black[p + 2]) / 3;
          }
        out[o] = R * part;
        out[o + 1] = G * part;
        out[o + 2] = B * part;
        out[o + 3] = 255 - Math.max(0, through * part);
      }
    this.busy = false;
    if (this.next >= this.tiles.length) this.finish();
  }

  finish() {
    this.done = true;
    this.drop();
    const map = (this.map = new THREE.DataTexture(this.sheet, SHEET, SHEET_HIGH, THREE.RGBAFormat));
    map.magFilter = THREE.LinearFilter;
    // (smaller copies of the sheet, so a picture drawn small does not sparkle as the view turns)
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    // far ones first: they are drawn over each other
    const tiles = this.tiles.sort((a, b) => b.dist - a.dist),
      n = tiles.length,
      uv = new Float32Array(n * 8),
      color = new Float32Array(n * 12),
      index = new Uint32Array(n * 6);
    // (where each picture's corners are, and what else it has: the ones in view are copied from here for drawing)
    this.corners = new Float32Array(n * 12);
    this.looks = { uv, color };
    tiles.forEach((t, i) => {
      const u0 = (t.x + EDGE) / SHEET,
        u1 = (t.x + t.w - EDGE) / SHEET,
        a = (t.band * BAND + t.y + EDGE) / SHEET_HIGH,
        b = (t.band * BAND + t.y + t.h - EDGE) / SHEET_HIGH;
      // (both renderers' rows run from the bottom up)
      uv.set([u0, a, u1, a, u1, b, u0, b], i * 8);
      // (darker the further off)
      color.fill(0.28 + 0.72 * Math.exp(-Math.max(0, t.dist - 10000) / 15000), i * 12, i * 12 + 12);
      index.set([0, 1, 2, 0, 2, 3].map(k => i * 4 + k), i * 6);
    });
    const geo = new THREE.BufferGeometry();
    this.drawn = [
      ['position', 3],
      ['uv', 2],
      ['color', 3]
    ].map(([name, size]) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * 4 * size), size).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    });
    this.shown = new Int32Array(n).fill(-1);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  // Puts the pictures where their ships are at battle time `t`, each turned to a viewer at `eye`: those that can be within the
  // view's side planes `sides`. Only those are drawn. The rest stay as they were, and are put right the moment they can be
  // seen again.
  place(t, eye, sides = null) {
    if (!this.mesh) return;
    const p = this.corners,
      turn = (this.turns = (this.turns ?? -1) + 1),
      tiles = this.tiles,
      n = tiles.length;
    // Each tile's ship's place and how far the tile reaches from it (wherever its drift takes it and whichever way it is
    // turned), and whether it was out of view, in plain number arrays: read from the tiles themselves, a frame's look
    // through them all cost more than placing the ones in view.
    let C = this.cull;
    if (!C) {
      C = this.cull = new Float64Array(n * 4);
      this.outs = new Uint8Array(n);
      this.far = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const tile = tiles[i],
          s = this.ships[tile.ship];
        C[i * 4] = s.x;
        C[i * 4 + 1] = s.y;
        C[i * 4 + 2] = s.z;
        C[i * 4 + 3] = Math.hypot(Math.abs(tile.midX) + tile.halfW, Math.abs(tile.midY) + tile.halfH) + Math.abs(s.far);
        this.far[i] = tile.dist > FAR * this.grown ? 1 : 0;
      }
    }
    const outs = this.outs,
      far = this.far,
      [s0, s1, s2, s3] = sides || NO_SIDES,
      p0x = s0.normal.x, p0y = s0.normal.y, p0z = s0.normal.z, p0c = s0.constant,
      p1x = s1.normal.x, p1y = s1.normal.y, p1z = s1.normal.z, p1c = s1.constant,
      p2x = s2.normal.x, p2y = s2.normal.y, p2z = s2.normal.z, p2c = s2.constant,
      p3x = s3.normal.x, p3y = s3.normal.y, p3z = s3.normal.z, p3c = s3.constant;
    const shown = this.shown,
      [position, uv, color] = this.drawn,
      P = position.array;
    let k = 0,
      firstNew = n;
    const draw = i => {
      // (a picture that takes the place of another in the list brings its own look)
      if (shown[k] !== i) {
        shown[k] = i;
        if (k < firstNew) firstNew = k;
        const { uv: u, color: c } = this.looks;
        for (let j = 0; j < 8; j++) uv.array[k * 8 + j] = u[i * 8 + j];
        for (let j = 0; j < 12; j++) color.array[k * 12 + j] = c[i * 12 + j];
      }
      for (let j = 0; j < 12; j++) P[k * 12 + j] = p[i * 12 + j];
      k++;
    };
    for (let i = 0, o = 0; i < n; i++) {
      const was = outs[i],
        x = C[i * 4],
        y = C[i * 4 + 1],
        z = C[i * 4 + 2],
        r = -C[i * 4 + 3];
      // (as inSides: out when wholly behind any of the four side planes)
      const out =
        turn > 0 &&
        (p0x * x + p0y * y + p0z * z + p0c < r || p1x * x + p1y * y + p1z * z + p1c < r || p2x * x + p2y * y + p2z * z + p2c < r || p3x * x + p3y * y + p3z * z + p3c < r);
      outs[i] = out ? 1 : 0;
      // (the far ones a quarter of them a frame: nothing of it shows)
      if (out || (turn && !was && far[i] && (i + turn) % 4 && !tiles[i].model)) {
        if (!out) draw(i);
        o += 12;
        continue;
      }
      const tile = tiles[i],
        s = this.ships[tile.ship];
      shipAt(s, t, _at);
      if (tile.model && t - tile.since > NEAR_SWAP) {
        o += 12;
        continue;
      }
      const dx = _at.x - eye.x,
        dy = _at.y - eye.y,
        dz = _at.z - eye.z,
        flat = Math.hypot(dx, dy) || 1,
        d = Math.hypot(flat, dz);
      let rx = dy / flat,
        ry = -dx / flat,
        ux = (-dx * dz) / (flat * d),
        uy = (-dy * dz) / (flat * d),
        uz = flat / d;
      if (tile.flat) {
        rx = -tile.flat;
        ry = ux = uz = 0;
        uy = 1;
      }
      for (let k = 0; k < 4; k++) {
        const a = tile.midX + (k === 1 || k === 2 ? tile.halfW : -tile.halfW),
          b = tile.midY + (k > 1 ? tile.halfH : -tile.halfH);
        p[o++] = _at.x + rx * a + ux * b;
        p[o++] = _at.y + ry * a + uy * b;
        p[o++] = _at.z + uz * b;
      }
      draw(i);
    }
    const send = (a, each, from) => {
      if (from >= k) return;
      a.clearUpdateRanges();
      a.addUpdateRange(from * each, (k - from) * each);
      a.needsUpdate = true;
    };
    send(position, 12, 0);
    send(uv, 8, firstNew);
    send(color, 12, firstNew);
    this.mesh.geometry.setDrawRange(0, k * 6);
  }

  // Draws the ships that look largest from `eye` as models in `scene`, on `layer`: those within the view's side planes.
  near(t, eye, scene, layer, sides = NO_SIDES) {
    if (!this.mesh) return;
    if (!(Math.abs(t - this.lookedAt) < NEAR_LOOK)) {
      this.lookedAt = t;
      const large = [];
      for (const tile of this.tiles) {
        const s = this.ships[tile.ship],
          size = (s.length / Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z)) * (tile.model ? 1.25 : 1);
        if (size > NEAR_SIZE) large.push([size, tile]);
      }
      large.sort((a, b) => b[0] - a[0]);
      const want = new Set();
      let triangles = 0;
      for (const [, tile] of large) {
        if (want.size >= NEAR_MOST) break;
        if (triangles + tile.kind.triangles > NEAR_TRIANGLES && want.size >= this.nearLeast) continue;
        triangles += tile.kind.triangles;
        want.add(tile);
      }
      for (const tile of this.models)
        if (!want.has(tile)) {
          scene.remove(tile.model);
          (tile.kind.spare ||= []).push(tile.model);
          tile.model = null;
          this.models.delete(tile);
        }
      // (one a look: a model takes a while to build)
      for (const tile of want)
        if (!tile.model) {
          tile.model = tile.kind.spare?.pop() || this.build(tile.kind, layer);
          tile.since = t;
          this.models.add(tile);
          scene.add(tile.model);
          break;
        }
    }
    for (const tile of this.models) {
      const s = this.ships[tile.ship];
      shipAt(s, t, _at);
      const ship = tile.model,
        at = turnOf(s, ship.matrix).scale(_v.setScalar(tile.kind.scale)).setPosition(_at.x, _at.y, _at.z),
        reach = -ship.userData.reach * tile.kind.scale;
      ship.visible = true;
      for (let i = 0; i < 4; i++) if (sides[i].normal.x * _at.x + sides[i].normal.y * _at.y + sides[i].normal.z * _at.z + sides[i].constant < reach) ship.visible = false;
      if (ship.visible) for (const part of ship.children) part.matrixWorld.multiplyMatrices(at, part.matrix);
    }
  }

  build(kind, layer) {
    const holder = new THREE.Group(),
      inst = modelOf(kind);
    holder.add(inst.root);
    inst.syncFromBones();
    holder.updateMatrixWorld(true);
    // Its parts never move against each other: those that show go right under it, each where it is on the ship, and only
    // near() places them. (A ship's bones and groups were most of what the backdrop pass had to look through.)
    const parts = [],
      ball = new THREE.Sphere();
    let reach = 0;
    holder.traverseVisible(o => {
      if (o.isMesh) parts.push(o);
    });
    holder.clear();
    for (const o of parts) {
      o.clear();
      o.removeFromParent();
      o.matrix.copy(o.matrixWorld);
      o.geometry.boundingSphere || o.geometry.computeBoundingSphere();
      ball.copy(o.geometry.boundingSphere).applyMatrix4(o.matrix);
      reach = Math.max(reach, ball.center.length() + ball.radius);
    }
    // The solid parts that share a look (material and draw order) are one mesh: each part was a draw of its own, and a
    // mod's ship has hundreds. (See-through parts keep their own order among themselves; the kind keeps what it merged.)
    const groups = new Map(),
      shown = [];
    for (const o of parts) {
      const m = o.material;
      // (only the rigid, solid looks the world's own ships are drawn in batches of)
      if (Array.isArray(m) || !instanceable.has(m) || o.isSkinnedMesh || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) {
        shown.push(o);
        continue;
      }
      const key = m.id + ':' + o.renderOrder;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(o);
    }
    const kept = (kind.merged ||= new Map());
    for (const g of groups.values()) {
      const names = Object.keys(g[0].geometry.attributes),
        same = g.length > 1 ? g.filter(o => mergeableGeometry(o.geometry, names)) : [];
      for (const o of g) if (same.length < 2 || !same.includes(o)) shown.push(o);
      if (same.length < 2) continue;
      const mats = same.map(o => o.matrix),
        key = g[0].material.id + '|' + mergeKey(same, mats);
      let geometry = kept.get(key);
      if (!geometry) {
        kept.set(key, (geometry = mergeGeometries(same, mats)));
        geometry.computeBoundingSphere();
      }
      const one = new THREE.Mesh(geometry, g[0].material);
      one.renderOrder = g[0].renderOrder;
      one.frustumCulled = false;
      shown.push(one);
    }
    parts.length = 0;
    parts.push(...shown);
    for (const o of parts) holder.add(o);
    for (const o of [holder, ...parts]) {
      o.layers.set(layer);
      o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false;
    }
    holder.updateMatrixWorld = () => {};
    holder.userData.reach = reach;
    return holder;
  }

  // Lets go of all that only taking the pictures needs.
  drop() {
    for (const t of this.targets || []) t.dispose();
    for (const k of this.kinds.flat()) k.inst = null;
    this.targets = this.scene = this.holder = this.cam = null;
  }

  dispose() {
    this.gone = this.done = true;
    for (const tile of this.models) tile.model.removeFromParent();
    this.models.clear();
    this.drop();
    this.mesh?.geometry.dispose();
    this.mesh?.material.dispose();
    this.map?.dispose();
  }
}
