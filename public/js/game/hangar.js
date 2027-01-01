import { ownText } from '../ownlabels.js';
import * as THREE from '../../vendor/three/build/three.module.js';
import { db } from '../gamedata.js';
import { loadModel } from '../model.js';
import { scaleIn } from './sim.js';
import { chosenFigure, figureOfUnit } from './battlefrontpilots.js';
import { loadALA, animName, AnimState } from '../ala.js';
import { bayMaterial, gameTexture, fitUV, lookFor, lookOf, shadedTube } from './baylook.js';

const SIZE = { depth: 7, width: 10, height: 2.6, wall: 0.25, gap: 0.6, min: 18, max: 60, skin: 0.03 };
const PADS = { rows: [-0.24, 0.1], cols: [-0.36, -0.12, 0.12, 0.36] };
const HAND = { show: 0.25, overlap: 0.2 };
const KEEP = { pad: 4, ahead: 1.5, clear: 12, over: 30 };
const FIELD = { color: 0x5fb8ff, opacity: 0.08 };

const quad = (w, h, tex, tint, tile) => {
  const geo = new THREE.PlaneGeometry(w, h),
    uv = geo.attributes.uv,
    map = gameTexture(tex);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * h) / tile);
  uv.needsUpdate = true;
  if (map) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return { geo, mat: bayMaterial(map, tint) };
};

const shell = (w, d, h, tex, tint, tile) => {
  const geo = fitUV(new THREE.BoxGeometry(w, d, h), tile),
    map = gameTexture(tex);
  if (map) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const face = k => bayMaterial(map, k * tint);
  return new THREE.Mesh(geo, [face(0.62), face(0.55), face(0.7), face(0.66), face(0.92), face(0.3)]);
};

// How a person walks and fights in a hangar, in shares of its craft (F).
export const FOOT = {
  tall: 0.15,
  walk: 1.5,
  run: 3.4,
  reach: 0.8,
  back: 2.2,
  lift: 0.75,
  side: 0.3,
  pad: 0.3,
  aim: 0.55,
  every: 0.22,
  bolt: 70,
  far: 600
};

export class Hangar {
  constructor(world, station, crafts, unit = 30) {
    this.world = world;
    this.station = station;
    this.player = station.player;
    this.team = station.player.team;
    this.F = Math.max(SIZE.min, Math.min(SIZE.max, unit));
    const F = this.F;
    this.D = F * SIZE.depth;
    this.W = F * SIZE.width;
    this.H = F * SIZE.height;
    this.t = F * SIZE.wall;
    this.look = lookOf(lookFor(station.player.factionName));
    this.crafts = crafts.filter(Boolean);
    this.group = new THREE.Group();
    this.group.userData.casts = true;
    this.slots = [];
    this.handing = [];
    this.gone = false;
    this.place();
    this.build();
    world.scene.add(this.group);
  }

  place() {
    const u = this.station,
      bay = u.hardpoints.find(h => h.kind === 'HARD_POINT_FIGHTER_BAY'),
      box = u.model && u.model.box,
      s = u.scale || 1,
      l = bay ? bay.local : { x: 0, y: 0, z: 0 };
    const W = this.world,
      mx = (W.min.x + W.max.x) / 2,
      my = (W.min.y + W.max.y) / 2,
      face = Math.hypot(mx - u.x, my - u.y) > 1 ? Math.atan2(my - u.y, mx - u.x) - u.heading : bay ? bay.facing || 0 : 0;
    const dx = Math.cos(face),
      dy = Math.sin(face);
    let R = u.radius || 200;
    if (box) {
      const hx = Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) * s,
        hy = Math.max(Math.abs(box.min.y), Math.abs(box.max.y)) * s;
      R = Math.hypot(hx, hy);
    }
    const back = R + this.F * SIZE.gap,
      cx = dx * (back + this.D / 2),
      cy = dy * (back + this.D / 2),
      c = Math.cos(u.heading),
      sn = Math.sin(u.heading);
    this.bayLocal = { x: l.x, y: l.y, z: l.z || 0 };
    this.yaw = u.heading + face;
    this.cos = Math.cos(this.yaw);
    this.sin = Math.sin(this.yaw);
    this.x = u.x + c * cx - sn * cy;
    this.y = u.y + sn * cx + c * cy;
    this.z = (u.z || 0) + (l.z || 0) - this.H * 0.35;
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.z = this.yaw;
    this.group.updateMatrix();
    this.group.updateMatrixWorld(true);
    this.backReach = back;
  }

  toWorld(lx, ly, lz, out = {}) {
    out.x = this.x + this.cos * lx - this.sin * ly;
    out.y = this.y + this.sin * lx + this.cos * ly;
    out.z = this.z + lz;
    return out;
  }

  toLocal(x, y, z, out = {}) {
    const dx = x - this.x,
      dy = y - this.y;
    out.x = this.cos * dx + this.sin * dy;
    out.y = this.cos * dy - this.sin * dx;
    out.z = z - this.z;
    return out;
  }

  add(mesh, x, y, z) {
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    return mesh;
  }

  build() {
    const { D, W, F } = this;
    this.door = { x: -D / 2 + F * 0.3, y: 0 };
    for (const x of PADS.rows)
      for (const y of PADS.cols)
        this.slots.push({ x: x * D, y: y * W, type: null, holder: null, inst: null, rest: 0, busy: null, loading: false });
    // the battle thread draws nothing
    if (!this.world.modelOpts?.headless) this.buildWalls();
  }

  buildWalls() {
    const { D, W, H, t, F, look } = this,
      L = look,
      wallTile = F * 2.2,
      fq = quad(D, W, L.floor.tex, 0.95, F * 1.6),
      cq = quad(D, W, L.ceil.tex, 0.55, F * 2),
      floor = new THREE.Mesh(fq.geo, fq.mat),
      ceil = new THREE.Mesh(cq.geo, cq.mat);
    this.add(floor, 0, 0, 0);
    ceil.rotation.x = Math.PI;
    this.add(ceil, 0, 0, H);
    for (const side of [-1, 1]) {
      const wq = quad(D, H, L.wall.tex, 0.78, wallTile),
        wall = new THREE.Mesh(wq.geo.rotateX(Math.PI / 2), wq.mat);
      this.add(wall, 0, side * W / 2, H / 2);
    }
    const bq = quad(W, H, L.back.tex, 0.72, wallTile),
      back = new THREE.Mesh(bq.geo.rotateX(Math.PI / 2).rotateZ(Math.PI / 2), bq.mat);
    this.add(back, -D / 2, 0, H / 2);
    const outer = L.trim || L.wall.tex,
      e = F * SIZE.skin,
      st = t - e;
    this.add(shell(D + t * 2, W + t * 2, st, outer, 0.6, F * 3), 0, 0, -e - st / 2);
    this.add(shell(D + t * 2, W + t * 2, st, outer, 0.6, F * 3), 0, 0, H + e + st / 2);
    this.add(shell(D + t * 1.9, st, H, outer, 0.6, F * 3), -t * 0.05, -W / 2 - e - st / 2, H / 2);
    this.add(shell(D + t * 1.9, st, H, outer, 0.6, F * 3), -t * 0.05, W / 2 + e + st / 2, H / 2);
    this.add(shell(st, W + t * 1.9, H + t * 1.9, outer, 0.6, F * 3), -D / 2 - e - st / 2, 0, H / 2);
    const lip = t * 1.6;
    this.add(shell(lip, W + t * 4, lip, outer, 0.7, F * 2), D / 2 + lip / 2 - t, 0, H + lip / 2 - t / 2);
    this.add(shell(lip, W + t * 4, lip, outer, 0.7, F * 2), D / 2 + lip / 2 - t, 0, -lip / 2 + t / 2);
    for (const side of [-1, 1]) this.add(shell(lip, lip * 0.98, H + lip * 0.97, outer, 0.7, F * 2), D / 2 + lip / 2 - t * 1.01, side * (W / 2 + t * 1.03), H / 2);
    const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...(L.lamp || [1, 0.95, 0.85])), fog: false });
    for (const ly of [-W * 0.28, 0, W * 0.28]) this.add(new THREE.Mesh(new THREE.BoxGeometry(D * 0.86, F * 0.12, F * 0.05), lampMat), 0, ly, H - F * 0.06);
    const edge = new THREE.MeshBasicMaterial({ color: 0xffc23c, fog: false });
    for (const side of [-1, 1]) this.add(new THREE.Mesh(new THREE.BoxGeometry(F * 0.06, W * 0.98, F * 0.04), edge), D / 2 - F * 0.1, 0, side > 0 ? H - F * 0.08 : F * 0.045);
    const field = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H).rotateX(Math.PI / 2).rotateZ(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: FIELD.color, transparent: true, opacity: FIELD.opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false })
    );
    this.add(field, D / 2 - F * 0.05, 0, H / 2);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(F * 0.08, F * 0.55, F * 0.36), new THREE.MeshBasicMaterial({ color: 0x0a1220, fog: false }));
    this.add(doorFrame, -D / 2 + F * 0.03, 0, F * 0.205);
    const doorLight = new THREE.Mesh(new THREE.BoxGeometry(F * 0.03, F * 0.5, F * 0.02), new THREE.MeshBasicMaterial({ color: 0x7dffb0, fog: false }));
    this.add(doorLight, -D / 2 + F * 0.08, 0, F * 0.38);
    const ring = new THREE.MeshBasicMaterial({ color: 0xffc23c, transparent: true, opacity: 0.55, depthWrite: false, fog: false });
    for (const { x, y } of this.slots) this.add(new THREE.Mesh(new THREE.RingGeometry(F * 0.62, F * 0.68, 40), ring), x, y, F * 0.03);
    const S = this.station,
      a = this.toLocal(S.x, S.y, this.z + this.H * 0.35),
      from = { x: -D / 2 - t, y: 0 },
      full = Math.hypot(a.x - from.x, a.y - from.y),
      len = Math.min(full, this.backReach - (S.radius || 0) * 0.5 + F);
    if (len > F * 0.5) {
      const tube = shadedTube(len, F * 0.55, outer, 0.7, 14);
      const ang = Math.atan2(a.y - from.y, a.x - from.x);
      tube.rotation.z = ang - Math.PI / 2;
      this.add(tube, from.x + (Math.cos(ang) * len) / 2, from.y + (Math.sin(ang) * len) / 2, this.H * 0.35);
    }
  }

  stock(i, type) {
    const s = this.slots[i];
    if (!s || this.gone) return;
    this.clear(i);
    s.type = type;
    const file = type && type.str('Space_Model_Name');
    if (!file) return;
    s.loading = true;
    const color = this.player && this.player.id >= 0 ? this.player.color : null;
    loadModel(file, { teamColor: color, ...this.world.modelOpts }).then(inst => {
      s.loading = false;
      if (!inst || this.gone || s.type !== type || s.holder) return;
      const holder = new THREE.Group(),
        sc = scaleIn(this.world, type);
      holder.scale.setScalar(sc);
      holder.add(inst.root);
      const box = inst.box;
      s.rest = box && isFinite(box.min.z) ? -box.min.z * sc + this.F * 0.04 : this.F * 0.2;
      holder.position.set(s.x, s.y, s.rest);
      holder.rotation.z = Math.PI / 2;
      this.group.add(holder);
      holder.updateMatrixWorld(true);
      s.holder = holder;
      s.inst = inst;
    });
  }

  clear(i) {
    const s = this.slots[i];
    if (!s) return;
    if (s.holder) this.group.remove(s.holder);
    s.holder = null;
    s.inst = null;
    s.type = null;
    s.busy = null;
  }

  handoff(i, units) {
    const s = this.slots[i];
    if (!s) return;
    if (s.holder && units.length) {
      for (const f of units) if (f.obj) f.obj.scale.setScalar(1e-4);
      this.handing.push({ holder: s.holder, units, t: 0, shown: false });
      s.holder = null;
    }
    this.clear(i);
  }

  tick(dt) {
    for (let k = this.handing.length - 1; k >= 0; k--) {
      const h = this.handing[k],
        u = h.units[0];
      h.t += dt;
      const ok = h.units.every(f => f.dead || f.model);
      if (!h.shown && (this.gone || h.t > 4 || (ok && h.t >= HAND.show))) {
        h.shown = h.t;
        for (const f of h.units) if (f.obj && !f.hyper) f.obj.scale.setScalar(f.scale || 1);
      }
      if (this.gone || (h.shown && h.t - h.shown >= HAND.overlap)) {
        this.group.remove(h.holder);
        this.handing.splice(k, 1);
        continue;
      }
      if (u && !u.dead) {
        const p = this.toLocal(u.x, u.y, u.z, _p);
        h.holder.position.set(p.x, p.y, p.z);
        h.holder.rotation.set(0, 0, 0);
        h.holder.rotation.z = Math.PI / 2 + (u.heading - this.yaw);
      }
    }
  }

  bounds() {
    if (this.box) return this.box;
    const { D, W, H, t } = this,
      lip = t * 1.6,
      x0 = -D / 2 - t,
      x1 = D / 2 + lip - t,
      z0 = -t,
      z1 = H + t;
    this.box = { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: W / 2 + t, hz: (z1 - z0) / 2 };
    this.box.reach = Math.hypot(this.box.hx + Math.abs(this.box.cx), this.box.hy, this.box.hz + Math.abs(this.box.cz));
    return this.box;
  }

  keepOut(u, dt) {
    const B = this.bounds(),
      long = u.halfLen || u.radius || 10,
      wide = u.halfWid || u.radius || 10,
      tall = Math.max(wide * 0.5, (u.height || wide) * 0.5),
      dx0 = u.x - this.x,
      dy0 = u.y - this.y;
    if (dx0 * dx0 + dy0 * dy0 > (B.reach + long + KEEP.pad) ** 2) return false;
    const rel = (u.heading || 0) - this.yaw,
      c = Math.abs(Math.cos(rel)),
      s = Math.abs(Math.sin(rel)),
      ex = c * long + s * wide + KEEP.pad,
      ey = s * long + c * wide + KEEP.pad,
      ez = tall + KEEP.pad,
      p = this.toLocal(u.x, u.y, u.z || 0, _k);
    const dx = p.x - B.cx,
      dy = p.y,
      dz = p.z - B.cz,
      ox = B.hx + ex - Math.abs(dx),
      oy = B.hy + ey - Math.abs(dy),
      oz = B.hz + ez - Math.abs(dz);
    if (ox <= 0 || oy <= 0 || oz <= 0) return false;
    if (ox <= oy && ox <= oz) p.x += dx >= 0 ? ox : -ox;
    else if (oy <= oz) p.y += dy >= 0 ? oy : -oy;
    else p.z += dz >= 0 ? oz : -oz;
    const w = this.toWorld(p.x, p.y, p.z, _k);
    u.x = w.x;
    u.y = w.y;
    u.z = w.z;
    u.syncObj();
    return true;
  }

  detour(u, gx, gy, gz) {
    const B = this.bounds(),
      r = (u.radius || 10) + KEEP.clear,
      look = (u.speed || 0) * KEEP.ahead,
      dx0 = u.x - this.x,
      dy0 = u.y - this.y;
    if (dx0 * dx0 + dy0 * dy0 > (B.reach + r + look) ** 2) return null;
    const p = this.toLocal(u.x, u.y, u.z || 0, _k),
      px = p.x,
      py = p.y,
      pz = p.z,
      tz = gz === gz ? gz : u.z || 0,
      g = this.toLocal(gx, gy, tz, _g),
      hx = Math.cos((u.heading || 0) - this.yaw),
      hy = Math.sin((u.heading || 0) - this.yaw),
      gd = Math.hypot(g.x - px, g.y - py, g.z - pz) || 1,
      reach = Math.min(gd, look + r),
      hit = (x, y, z) => Math.abs(x - B.cx) < B.hx + r && Math.abs(y) < B.hy + r && Math.abs(z - B.cz) < B.hz + r;
    let blocked = hit(px, py, pz) || hit(g.x, g.y, g.z);
    for (let k = 1; k <= 4 && !blocked; k++) {
      const f = k / 4;
      blocked = hit(px + ((g.x - px) / gd) * reach * f, py + ((g.y - py) / gd) * reach * f, pz + ((g.z - pz) / gd) * reach * f) || hit(px + hx * look * f, py + hy * look * f, pz);
    }
    if (!blocked) return null;
    const over = pz >= B.cz,
      z = over ? B.cz + B.hz + r + KEEP.over : B.cz - B.hz - r - KEEP.over,
      gzW = this.z + z,
      w = this.toWorld(g.x, g.y, z, _g);
    return { x: w.x, y: w.y, z: gzW, hit: false };
  }

  ready(i) {
    const s = this.slots[i];
    return !!(s && s.type && s.holder && !s.busy);
  }

  padWorld(i, out = {}) {
    const s = this.slots[i];
    return this.toWorld(s.x, s.y, s.rest || this.F * 0.2, out);
  }

  inside(x, y, z, pad = 0) {
    const p = this.toLocal(x, y, z, _p);
    return Math.abs(p.x) < this.D / 2 + pad && Math.abs(p.y) < this.W / 2 - pad && p.z > -pad && p.z < this.H + pad;
  }

  solid(x, y, z, r = 0) {
    const p = this.toLocal(x, y, z, _p),
      { D, W, H, t } = this,
      ox = D / 2 + t + r,
      oy = W / 2 + t + r;
    if (p.x < -ox || p.x > D / 2 + r || Math.abs(p.y) > oy || p.z < -t - r || p.z > H + t + r) return false;
    const inX = p.x > -D / 2 + r,
      inY = Math.abs(p.y) < W / 2 - r,
      inZ = p.z > r && p.z < H - r;
    return !(inX && inY && inZ);
  }

  hitFrom(x, y, z) {
    const p = this.toLocal(x, y, z, _p),
      { D, W, H } = this,
      inside = p.x > -D / 2 && Math.abs(p.y) < W / 2 && p.z > 0 && p.z < H;
    let nx = 0,
      ny = 0,
      nz = 0;
    if (inside) {
      const d = [p.z, H - p.z, W / 2 - p.y, W / 2 + p.y, p.x + D / 2],
        i = d.indexOf(Math.min(...d));
      nz = i === 0 ? 1 : i === 1 ? -1 : 0;
      ny = i === 2 ? -1 : i === 3 ? 1 : 0;
      nx = i === 4 ? 1 : 0;
    } else {
      const d = [-p.z, p.z - H, p.y - W / 2, -W / 2 - p.y, -D / 2 - p.x].map(v => -Math.abs(v)),
        i = d.indexOf(Math.max(...d));
      nz = i === 0 ? -1 : i === 1 ? 1 : 0;
      ny = i === 2 ? 1 : i === 3 ? -1 : 0;
      nx = i === 4 ? -1 : 0;
    }
    const wx = this.cos * nx - this.sin * ny,
      wy = this.sin * nx + this.cos * ny;
    return { name: ownText('the hangar'), dead: false, x: x - wx * 10, y: y - wy * 10, z: z - nz * 10 };
  }

  mouthWorld(out = {}) {
    return this.toWorld(this.D / 2 + this.F * 2, 0, this.H * 0.5, out);
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    this.world.scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}

const _p = { x: 0, y: 0, z: 0 };
const _k = { x: 0, y: 0, z: 0 };
const _g = { x: 0, y: 0, z: 0 };

const crews = new Map();
export const forgetCrews = () => crews.clear();

const isInfantry = type => String(type.str('CategoryMask')).split('|').some(c => c.trim().toUpperCase() === 'INFANTRY');
const affiliationOf = type => String(type.str('Affiliation')).split(',')[0].trim().toUpperCase();
const nameStem = name => String(name).toUpperCase().replace(/_[^_]*$/, '');

// Scripted stand-ins (a company spawner drawn as a flag marker) are not soldiers. Their soldiers are in the
// company that shares their name up to the last word (X_Spawner spawns X_Dummy) and often carry no affiliation.
let companiesByStem = null,
  companiesIndexed = null;
const companiesWithStem = stem => {
  if (companiesIndexed !== db.types) {
    companiesIndexed = db.types;
    companiesByStem = new Map();
    for (const type of db.types.values()) {
      if (!type.list('Company_Units').length) continue;
      const key = nameStem(type.name);
      if (!companiesByStem.has(key)) companiesByStem.set(key, []);
      companiesByStem.get(key).push(type);
    }
  }
  return companiesByStem.get(stem) || [];
};
const soldiersOfStandIn = standIn => {
  const soldiers = [];
  for (const company of companiesWithStem(nameStem(standIn.name))) {
    if (company === standIn) continue;
    for (const member of company.list('Company_Units')) {
      const soldier = db.type(member);
      if (soldier && !soldier.str('Lua_Script')) soldiers.push(soldier);
    }
  }
  return soldiers;
};

const crewScore = type => {
  const model = type.str('Land_Model_Name');
  return (
    (/pilot/i.test(type.name) ? 4 : 0) +
    (/crew|navy|tech/i.test(type.name + model) ? 2 : 0) +
    (/trooper|soldier|warrior|infantry/i.test(type.name) ? 1 : 0) +
    (/infantry/i.test(type.tag) ? 1 : 0) -
    (/scout|bike|guard|civ/i.test(type.name + model) ? 1 : 0)
  );
};

// The faction's soldiers, each with how many of its squads field it.
const crewCandidates = key => {
  const candidates = new Map();
  const add = type => candidates.set(type, (candidates.get(type) || 0) + 1);
  for (const type of db.types.values()) {
    if (!type.str('Land_Model_Name') || !isInfantry(type) || affiliationOf(type) !== key) continue;
    const soldiers = type.str('Lua_Script') ? soldiersOfStandIn(type) : [];
    if (soldiers.length) for (const soldier of new Set(soldiers)) add(soldier);
    else add(type);
  }
  return candidates;
};

// The soldier that looks most like a pilot by its name, and among equals the one in the most squads.
const likeliestPilot = key => {
  let best = null,
    score = -1,
    fielded = 0;
  for (const [type, squads] of crewCandidates(key)) {
    if (!type.str('Land_Model_Name') || !isInfantry(type)) continue;
    if (/structure|vehicle|turret/i.test(type.tag) || /death_clone|converted|dialogue/i.test(type.name)) continue;
    if (type.bool('Is_Named_Hero')) continue;
    const value = crewScore(type);
    if (value > score || (value === score && squads > fielded)) {
      score = value;
      fielded = squads;
      best = type;
    }
  }
  return best;
};

// Who flies for a faction, as seen on foot: what a mod chose (battlefrontpilots.js) over the likeliest of its soldiers.
export const crewOf = factionName => {
  const key = String(factionName || '').toUpperCase();
  if (crews.has(key)) return crews.get(key);
  const chosen = chosenFigure(key),
    soldier = chosen?.type ? null : likeliestPilot(key),
    figure = { ...(soldier && figureOfUnit(soldier)), ...chosen },
    crew = figure.model ? figure : null;
  crews.set(key, crew);
  return crew;
};

export class Walker {
  constructor(parent, crew, height, color) {
    this.parent = parent;
    this.holder = new THREE.Group();
    this.holder.visible = false;
    parent.add(this.holder);
    this.height = height;
    this.inst = null;
    this.clips = {};
    this.anim = null;
    this.kind = '';
    this.muzzle = null;
    this.gone = false;
    this.want = true;
    this.waiting = 4;
    if (!crew) return;
    loadModel(crew.model, { teamColor: color }).then(inst => {
      if (!inst || this.gone) return;
      const b = inst.box,
        tall = b && isFinite(b.max.z) ? b.max.z - b.min.z : 1;
      inst.root.scale.setScalar(height / Math.max(0.1, tall));
      inst.root.position.z = b && isFinite(b.min.z) ? (-b.min.z * height) / Math.max(0.1, tall) : 0;
      for (const m of inst.skins || []) m.frustumCulled = false;
      inst.root.traverse(o => {
        if (o.isMesh) o.frustumCulled = false;
      });
      this.holder.add(inst.root);
      this.inst = inst;
      for (const b of inst.bones || [])
        if (/muzzle/i.test(b.name || '')) {
          this.muzzle = b;
          break;
        }
      this.loaded();
    });
    for (const k of ['IDLE', 'MOVE', 'ATTACKIDLE'])
      Promise.resolve(loadALA(animName(crew.anim, k)))
        .catch(() => null)
        .then(a => {
          if (a) this.clips[k] = a;
          this.loaded();
        });
  }

  loaded() {
    this.waiting--;
    if (this.inst && (this.waiting <= 0 || this.clips[this.kind || 'IDLE'])) this.play(this.kind || 'IDLE', true);
    this.show(this.want);
  }

  show(v) {
    this.want = v;
    this.holder.visible = !!(v && this.inst && (this.anim || this.waiting <= 0));
  }

  play(kind, force = false) {
    if (kind === this.kind && !force && this.anim) return;
    this.kind = kind;
    const a = this.clips[kind] || (kind === 'ATTACKIDLE' ? this.clips.IDLE : null);
    if (!this.inst || !a) return;
    this.anim = new AnimState(this.inst, a, { loop: true, time: Math.random() * a.duration });
    this.anim.step(0);
    if (this.want && !this.holder.visible) this.show(true);
  }

  set(x, y, z, yaw) {
    this.holder.position.set(x, y, z);
    this.holder.rotation.z = yaw + Math.PI / 2;
  }

  step(dt, rate = 1) {
    if (this.anim) {
      this.anim.speed = rate;
      this.anim.step(dt);
    }
  }

  muzzleWorld(out) {
    this.holder.updateMatrixWorld(true);
    if (this.muzzle) return this.muzzle.getWorldPosition(out);
    return out.set(0, -this.height * 0.3, this.height * 0.62).applyMatrix4(this.holder.matrixWorld);
  }

  dispose() {
    this.gone = true;
    this.parent.remove(this.holder);
  }
}

export const LIFT = { lift: 1.6, hover: 0.8, accel: 0.7, clear: 3, top: 0.85 };

export class Launcher {
  constructor(H, slot, q, done) {
    const u = q.fighters[0];
    this.H = H;
    this.q = q;
    this.u = u;
    this.t = 0;
    this.lx = slot.x;
    this.ly = slot.y;
    this.z0 = slot.rest || H.F * 0.2;
    this.lz = this.z0;
    this.v = 0;
    this.done = done;
    q.pilot = this;
    u.pilot = this;
  }

  fighterStep(u, dt) {
    const H = this.H,
      F = H.F,
      top = u.maxSpeed * u.bonus.speed * u.mods.speed,
      hover = this.z0 + F * LIFT.hover;
    this.t += dt;
    let pitch = 0;
    if (this.t < LIFT.lift) {
      const k = this.t / LIFT.lift,
        e = k * k * (3 - 2 * k);
      this.lz = this.z0 + (hover - this.z0) * e;
      pitch = 0.05 * Math.sin(k * Math.PI);
    } else {
      this.v = Math.min(top * LIFT.top, this.v + top * LIFT.accel * dt);
      this.lx += this.v * dt;
      this.lz += (Math.max(hover, H.H * 0.45) - this.lz) * Math.min(1, dt * 1.2);
    }
    if (H.gone) this.lx = H.D / 2 + F * LIFT.clear + 1;
    const p = H.toWorld(this.lx, this.ly, this.lz, _p);
    u.x = p.x;
    u.y = p.y;
    u.z = p.z;
    u.heading = H.yaw;
    u.pitch = pitch;
    u.roll = 0;
    u.speed = this.v;
    u.syncObj();
    if (this.lx > H.D / 2 + F * LIFT.clear) this.free();
  }

  squadStep(s) {
    const L = s.fighters[0];
    if (!L) return;
    s.x = L.x;
    s.y = L.y;
    s.heading = L.heading;
    s.mode = 'move';
    s.target = null;
    s.fireTarget = null;
  }

  free() {
    const q = this.q,
      u = this.u;
    if (q.pilot === this) q.pilot = null;
    if (u.pilot === this) u.pilot = null;
    if (this.done) this.done(q, u);
  }
}

export const unitTypeOf = sq => {
  if (!sq) return null;
  const list = sq.has && sq.has('Squadron_Units') ? sq.list('Squadron_Units') : [];
  return (list[0] && db.type(list[0])) || sq;
};
