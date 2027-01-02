import { landModelName } from './landmodels.js';
import * as THREE from 'three';
import { revealApplies, hidesInFog, knownFromStart } from './fogreveal.js';
import { topUpLandCredits, battlePopulationLifted, UNLIMITED_POPULATION } from './cheats.js';
import { unitTeamColor } from './teamcolor.js';
import { db } from '../gamedata.js';
import { hardpointModes, modeAllows } from './firemodes.js';
import { ProjectileMods, projectileMod } from './projectilemods.js';
import { survivorPicks } from './survivors.js';
import { loadModel, buildModel } from '../model.js';
import { loadALO } from '../alo.js';
import { loadALA, animName, AnimState, knownAnimations } from '../ala.js';
import { findFiles } from '../vfs.js';
import { heightAt, CELL, paveTerrain } from './terrain.js';
import { TERRAIN } from './landtables.js';
import { surfaceAt, surfaceStatus, surfaceLight, surfaceEffect, NO_SURFACE, SURFACE_KEY } from './landsurface.js';
import { CombatMods, MOD, combatBonus, LAND, bonusSourceDefs, bonusTypeFits, bonusOwnerFits } from './combatmods.js';
import { powerOn } from './battlepowers.js';
import { animKinds } from './animkinds.js';
import { tacticalCost, padCost, tacticalRules, runsAutomatically, HEAL_DEFAULT_STYLE } from './tacticalrules.js';
import { LandPaths } from './landpath.js';
import { POSE_MARGIN } from './landinstances.js';
import { cachedPose, settlePose } from './posecache.js';
import { Recoil, recoilMoves } from './recoil.js';

import { equip, tickBase, shieldStops, ungarrison, hostOf, specialAttack, looks, canExit, addCapturable } from './landbase.js';
import { landAbilities, useAbility, abilityBlocked, refreshMods, tickAbilities, blast, blastFactor } from './landabilities.js';
import { tickClashes } from './landclash.js';
import { angleBetween, FEW_STEPS, shortStep, turnedTowards } from './turning.js';
import { BountyBook, bountyValue } from './bounty.js';
import { losingSideBonus } from './losingbonus.js';
import { simRandom } from './simrandom.js';
import { deathBlast } from './deathprojectiles.js';
import { absorbWithShield, rechargeShield } from './landshields.js';
import { diminishedHit, normalDamage } from './diminishing.js';
import { setOf, priorityOf } from './priorities.js';
import { swapMode } from './weaponswap.js';
import { fireNum, startingWeapon, thrownReach, fixedMuzzle } from './weaponswap.js';
import { tickCollisions, resetCollideIds, collisionClass, stepRound, terrainRound } from './landcollide.js';
import { ScriptProjectile } from './landprojectiles.js';
import { isSpawner } from './landgarrison.js';
import { battleEra } from './battleera.js';
import { collisionOf, collisionBoxOf, meshHit } from './collmesh.js';
import { SPACE_LAYER } from './tacticalcinematics.js';
import { unitNameFor } from './unitnames.js';
import {
  CAT,
  categoryOf,
  aimsOff,
  intercept,
  inaccuracy as offAim,
  turnToward,
  rocketPath,
  boomerangPath,
  pathAt as shotPathAt,
  sweep,
  leadTurning
} from './projflight.js';
import { ownText } from '../ownlabels.js';

const LOGIC_FPS = 30,
  DEG = Math.PI / 180;
const ROPE_SLIDE = 3.9 * LOGIC_FPS;
export const landSpeedFactor = () => db.constants.num('Object_Max_Speed_Multiplier_Land', 1);
const SLICE_MS = 1.5;
const LANDING_CLEARANCE = 100,
  TRANSPORT_RADIUS = 30;
const FOE_CELL = 128,
  FOE_PAD = 24,
  CLUTTER_CELL = 128,
  FAR_APART = 1.0001;
const _tilt = new THREE.Quaternion(),
  _turn = new THREE.Quaternion(),
  _up = new THREE.Vector3();
const _paint = new THREE.Color();
const _ms0 = new THREE.Vector3(),
  _ms1 = new THREE.Vector3(),
  _msM = new THREE.Matrix4(),
  _msP = new THREE.Vector3(),
  _msQ = new THREE.Quaternion();
const _ropeAt = new THREE.Vector3();
const _q = new THREE.Quaternion(),
  _X = new THREE.Vector3(1, 0, 0),
  _Y = new THREE.Vector3(0, 1, 0),
  _Z = new THREE.Vector3(0, 0, 1);

export const inCategory = (t, cat) => t.categories().has(cat);
// A flier in the air (one at rest on the ground, `grounded`, is shot at and caught in blasts as a ground vehicle is).
export const airborne = u => !!u.flies && !u.grounded;

// A small walker that paths like infantry but is a crewed vehicle: a GroundVehicle with a vehicle collision class
// and a turret (AotR's AT-PT and AT-MP, LR-57s, TR's AT-RT). Foot droids, droidekas and dark troopers have no turret
// or collide as infantry, so they stay soldiers. Only Battlefront uses this; RTS pathing still follows MovementClass.
export const turretWalker = t =>
  !!t &&
  /^groundvehicle$/i.test(t.tag || '') &&
  !inCategory(t, 'INFANTRY') &&
  !inCategory(t, 'HERO') &&
  !inCategory(t, 'LANDHERO') &&
  !t.bool('Is_Named_Hero') &&
  !!t.str('Turret_Bone_Name').trim() &&
  !/^infantry$/i.test(t.str('UnitCollisionClass').trim());

export const animOverride = type => {
  const v = type.raw('Land_Model_Anim_Override_Name');
  if (v) for (let i = v.length - 1; i >= 0; i--) if (v[i]) return v[i];
  return '';
};

export { landModelName };

export async function animOf(type, kind, index = 0, map) {
  const file = landModelName(type, map),
    over = animOverride(type);
  const base = file.replace(/\.alo$/i, '');
  for (const name of [over, file, 'MOV_' + base, 'MOV_E' + base.slice(1)]) {
    if (!name) continue;
    const a = await Promise.resolve(loadALA(animName(name, kind, index))).catch(() => null);
    if (a) return a;
  }
  return null;
}

// Every animation clip of a type's model, by kind, loaded before a unit of it is made: setAnim draws its random
// variant and start time only when a clip of the kind is there, so in a multiplayer battle the clips must not be
// left to arrive whenever each machine's loads happen to finish.
async function readyClips(type, map) {
  const s = animSet(type, map);
  if (!s.ready && s.listed) await s.listed.catch(() => {});
  await Promise.all(
    [...s.kinds].map(async ([kind, names]) => {
      if (Array.isArray(s.clips.get(kind))) return;
      const list = (await Promise.all(names.map(n => Promise.resolve(loadALA(n)).catch(() => null)))).filter(Boolean);
      if (!Array.isArray(s.clips.get(kind))) s.clips.set(kind, list);
    })
  );
}

// What a company member needs from files before it can be made: its model and its four base animations, and in a
// multiplayer battle (all) also every clip of its model and the models its hardpoints attach, whose bones give
// the hardpoints their muzzles and turrets.
async function memberAssets(t, all, map) {
  const file = landModelName(t, map),
    data = file ? await loadALO(file).catch(() => null) : null;
  if (!data) return { data: null, anims: [] };
  const jobs = [Promise.all(['IDLE', 'MOVE', 'ATTACK', 'DIE'].map(k => animOf(t, k, 0, map)))];
  if (all) {
    jobs.push(readyClips(t, map).catch(() => {}));
    for (const name of t.list('HardPoints')) {
      const h = db.hardpoint(name),
        f = h && h.str('Model_To_Attach');
      if (f) jobs.push(loadALO(f).catch(() => null));
    }
  }
  const [anims] = await Promise.all(jobs);
  return { data, anims };
}

const SETS = new Map();

// Sight eyes are bucketed into every cell their reveal circle overlaps, so a target only tests the eyes of its own cell.
const EYE_CELL = 256;
const eyeKey = (cx, cy) => (cx + 32768) * 65536 + cy + 32768;
function gridEyes(g, eyes) {
  g ||= { cells: new Map(), big: [] };
  for (const l of g.cells.values()) l.length = 0;
  g.big.length = 0;
  for (const e of eyes) {
    const r = Math.sqrt(e[2]) + 1;
    if (!(r <= EYE_CELL * 4)) {
      g.big.push(e);
      continue;
    }
    const x0 = Math.floor((e[0] - r) / EYE_CELL),
      x1 = Math.floor((e[0] + r) / EYE_CELL),
      y0 = Math.floor((e[1] - r) / EYE_CELL),
      y1 = Math.floor((e[1] + r) / EYE_CELL);
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const k = eyeKey(cx, cy);
        let l = g.cells.get(k);
        if (!l) g.cells.set(k, (l = []));
        l.push(e);
      }
  }
  return g;
}
let LISTING = null;
function animSet(type, map) {
  const base = (animOverride(type) || landModelName(type, map)).replace(/\.alo$/i, '').toUpperCase();
  let s = SETS.get(base);
  if (!s && LISTING) {
    s = { kinds: animKinds(base, LISTING), clips: new Map(), ready: true };
    SETS.set(base, s);
  }
  if (!s) {
    s = { kinds: new Map(), clips: new Map(), ready: false };
    SETS.set(base, s);
    s.listed = findFiles('MODELS\\\\' + base + '_[A-Z_]+_\\d\\d\\.ALA$')
      .then(list => {
        if (s.ready) return;
        s.kinds = animKinds(
          base,
          list.map(f => f.split(/[\\/]/).pop().toUpperCase())
        );
        s.ready = true;
        for (const k of s.want || []) variants(type, k, map);
      })
      .catch(() => {});
  }
  return s;
}
function variants(type, kind, map) {
  const s = animSet(type, map);
  if (!s.ready) {
    (s.want ||= new Set()).add(kind);
    return null;
  }
  let c = s.clips.get(kind);
  if (c === undefined) {
    s.clips.set(kind, (c = false));
    const names = s.kinds.get(kind);
    if (names)
      Promise.all(names.map(n => Promise.resolve(loadALA(n)).catch(() => null))).then(list => s.clips.set(kind, list.filter(Boolean)));
  }
  return c && c.length ? c : null;
}
export const animReady = (type, kind, map) => !!variants(type, kind, map);
export const animClip = (type, kind) => {
  const v = variants(type, kind);
  return v ? v[0] : null;
};
const any = list => list[Math.floor(simRandom() * list.length)];
const WALK_ENDS = ['MOVE_ENDONE', 'MOVE_ENDTWO', 'MOVE_ENDTHREE', 'MOVE_ENDFOUR'];
const OPEN_CAP = 24;
const BARREL_KICK = { share: 0.15, snap: 0.05, back: 0.6 };
const REPATH_PER_STEP = 4;
const SPIN_ROLL = ((20 * Math.PI) / 180) * LOGIC_FPS;

function curvePath(P) {
  const pts = [],
    at = (k, t) => {
      const p0 = P[Math.max(0, k - 1)],
        p1 = P[k],
        p2 = P[k + 1],
        p3 = P[Math.min(P.length - 1, k + 2)],
        t2 = t * t,
        t3 = t2 * t;
      return [0, 1, 2].map(
        i =>
          0.5 *
          (2 * p1[i] +
            (p2[i] - p0[i]) * t +
            (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 +
            (3 * p1[i] - p0[i] - 3 * p2[i] + p3[i]) * t3)
      );
    };
  for (let k = 0; k + 1 < P.length; k++) for (let j = 0; j < 20; j++) pts.push(at(k, j / 20));
  pts.push(P[P.length - 1].slice());
  const len = [0];
  for (let i = 1; i < pts.length; i++)
    len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  return { pts, len };
}

function pathAt(path, s) {
  const { pts, len } = path;
  if (s >= len[len.length - 1]) return null;
  let i = 1;
  while (len[i] < s) i++;
  const a = pts[i - 1],
    b = pts[i],
    k = (s - len[i - 1]) / (len[i] - len[i - 1] || 1);
  return {
    x: a[0] + (b[0] - a[0]) * k,
    y: a[1] + (b[1] - a[1]) * k,
    z: a[2] + (b[2] - a[2]) * k,
    dx: b[0] - a[0],
    dy: b[1] - a[1],
    dz: b[2] - a[2]
  };
}

export function battleTypes(roots, factions, mapRoots = []) {
  const types = new Set(),
    withModel = [];
  const sides = new Set(factions.map(f => String(f).toUpperCase()));
  const affOf = t => t.list('Affiliation').map(x => x.toUpperCase());
  const ours = (t, wild) => {
    const a = affOf(t);
    return !a.length || a.some(x => sides.has(x) || (wild && (x === 'NEUTRAL' || x === 'HOSTILE')));
  };
  const looksOnly = t => /^(Particle|Projectile|Props?_|Cin_|Marker|MultiplayerStructureMarker)|Skydome/i.test(t.tag);
  const rootSet = new Set([...roots, ...mapRoots]);
  const visit = (t, wild) => {
    if (!t || types.has(t) || !ours(t, wild) || (looksOnly(t) && !rootSet.has(t))) return;
    types.add(t);
    if (t.str('Land_Model_Name')) withModel.push(t);
    for (const vals of t.props.values())
      for (const v of vals)
        for (const tok of v.split(/[\s,|]+/)) {
          if (!tok || tok.length < 3) continue;
          const o = db.type(tok);
          if (o && o !== t) visit(o, wild);
        }
  };
  for (const t of mapRoots) visit(t, true);
  for (const t of roots) visit(t, false);
  return { types, withModel };
}

export async function preloadLand(roots, factions, onProgress = () => {}, mapRoots = [], map) {
  const { types, withModel } = battleTypes(roots, factions, mapRoots);
  const all = (await findFiles('MODELS\\\\[^\\\\]*\\.ALA$').catch(() => [])).map(f => f.split('\\').pop().toUpperCase());
  if (all.length) {
    knownAnimations(all);
    LISTING = all;
  }
  const bases = new Set(),
    clips = new Set();
  for (const t of withModel) {
    const file = landModelName(t, map),
      over = animOverride(t),
      base = file.replace(/\.alo$/i, '').toUpperCase();
    for (const b of [over && over.replace(/\.alo$/i, '').toUpperCase(), base, 'MOV_' + base, 'MOV_E' + base.slice(1)]) if (b) bases.add(b);
  }
  for (const base of bases) {
    const own = all.filter(n => n.startsWith(base + '_') && /^[A-Z_]+_\d\d\.ALA$/.test(n.slice(base.length + 1)));
    let s = SETS.get(base);
    if (!s) SETS.set(base, (s = { kinds: new Map(), clips: new Map(), ready: false }));
    if (!s.ready) {
      s.kinds = animKinds(base, own);
      s.ready = true;
    }
    for (const n of own) clips.add(n);
  }
  const jobs = [
    ...withModel.map(t => () => loadALO(landModelName(t, map)).catch(() => null)),
    ...[...clips].map(n => () => Promise.resolve(loadALA(n)).catch(() => null))
  ];
  let done = 0;
  const run = async () => {
    for (let j; (j = jobs.pop()); ) {
      await j();
      onProgress(++done, done + jobs.length);
    }
  };
  await Promise.all(Array.from({ length: 16 }, run));
  for (const base of bases) {
    const s = SETS.get(base);
    for (const [kind, names] of s.kinds)
      s.clips.set(kind, (await Promise.all(names.map(n => Promise.resolve(loadALA(n)).catch(() => null)))).filter(Boolean));
  }
  return { types: types.size, models: withModel.length, clips: clips.size };
}

function hardExtent(u, axis) {
  const k = axis === 'X' ? 'hardX' : 'hardY';
  if (u[k] !== undefined) return u[k];
  const t = u.type,
    v = t.num('Custom_Hard_' + axis + 'Extent', 0);
  return (u[k] = v > 0 ? v * (t.num('Scale_Factor', 1) || 1) : u.foot ? soldierExtent(u, axis) : u.body || 10);
}

const PLACE_SIDES = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1]
];

function soldierExtent(u, axis) {
  const t = u.type,
    sc = t.num('Scale_Factor', 1) || 1,
    v = t.num('Custom_Hard_' + axis + 'Extent', 0);
  if (v > 0) return v * sc;
  const b = u.inst && u.inst.box,
    k = axis === 'Y' ? 'x' : 'y';
  if (b && !b.isEmpty()) return Math.max(Math.abs(b.max[k]), Math.abs(b.min[k])) * sc || 2;
  return 2;
}

const _hm = new THREE.Matrix4(),
  _hi = new THREE.Matrix4();
function liftOf(holder, B, M, first) {
  const q0 = B.quaternion.clone(),
    p0 = new THREE.Vector3(),
    p1 = new THREE.Vector3(),
    ax = i => (i === 1 ? _Y : i === 0 ? _X : _Z);
  holder.updateMatrixWorld(true);
  M.getWorldPosition(p0);
  let best = null;
  for (const i of [first, 0, 1, 2]) {
    B.quaternion.copy(q0).multiply(_q.setFromAxisAngle(ax(i), 0.3));
    B.updateMatrixWorld(true);
    M.getWorldPosition(p1);
    const dz = p1.z - p0.z;
    if (!best || Math.abs(dz) > Math.abs(best.dz) * 1.5) best = { i, dz };
  }
  B.quaternion.copy(q0);
  B.updateMatrixWorld(true);
  return best;
}

// A mobile unit's weapon that comes with Model_To_Attach (an infantry rifle on the hand bone) has its fire bone on the
// attached model, and the attachment bone's place beside the body says nothing about where it points: such a weapon
// faces the unit's front, which the unit turns toward what it shoots. Infantry carry the rifle in the hand even when
// their own body has a bone named like the rifle's fire bone (Awakening of the Rebellion's trooper has MuzzleA_00 at the
// hand, pointing sideways), so for them the attached model decides; a vehicle's attached gun keeps its bone's facing.
// The same holds for an infantry weapon without an attached model (a thrown grenade from the hand bone): the hand
// points sideways at rest and the attack animation brings it round to the target, so the weapon faces the front.
function hardpointFacing(inst, h, mobile = false, infantry = false) {
  if (!inst || !inst.bone) return 0;
  inst.root.updateMatrixWorld(true);
  _hi.copy(inst.root.matrixWorld).invert();
  const fire = inst.bone(h.str('Fire_Bone_A')),
    at = inst.bone(h.str('Attachment_Bone')) || fire;
  if (mobile && !h.bool('Is_Turret') && (infantry || (!fire && h.str('Model_To_Attach')))) return 0;
  if (h.bool('Is_Turret') && at) {
    const e = _hm.multiplyMatrices(_hi, at.matrixWorld).elements;
    if (Math.abs(e[4]) + Math.abs(e[5]) > 0.01) return Math.atan2(-e[4], e[5]);
  }
  if (fire) {
    const e = _hm.multiplyMatrices(_hi, fire.matrixWorld).elements;
    if (Math.abs(e[0]) + Math.abs(e[1]) > 0.01) return Math.atan2(e[0], -e[1]);
  }
  if (at) {
    const e = _hm.multiplyMatrices(_hi, at.matrixWorld).elements;
    if (Math.abs(e[12]) + Math.abs(e[13]) > 0.5) return Math.atan2(e[12], -e[13]);
  }
  return 0;
}

// The turning head a type names with Turret_Bone_Name, for vehicles and structures alike.
function typeTurret(type, inst) {
  const bone = inst.bone(type.str('Turret_Bone_Name'));
  if (!bone) return null;
  return {
    bone,
    yaw: 0,
    extent: (type.num('Turret_Rotate_Extent_Degrees', 360) * DEG) / 2,
    speed: type.num('Turret_Rotate_Speed', 3),
    axis: type.num('Apply_Z_Turret_Rotate_To_Axis', 2),
    barrel: inst.bone(type.str('Barrel_Bone_Name')),
    pitch: 0,
    wantPitch: 0,
    lift: type.num('Turret_Elevate_Extent_Degrees', 30) * DEG,
    pitchAxis: type.num('Apply_Y_Turret_Rotate_To_Axis', 1),
    pitchSign: 1,
    selfPitch: false,
    target: null
  };
}

// Hardpoint guns whose muzzles hang under the unit's turret bone ride that turret: their fire cone turns with it,
// so the head swings to the target before they fire.
function seatGunsOnTurret(unit, holder) {
  const turret = unit.turret,
    underTurret = bone => {
      for (let node = bone; node; node = node.parent) if (node === turret.bone) return true;
      return false;
    };
  for (const gun of unit.guns) gun.onHead = !gun.turret && gun.muzzles.some(muzzle => underTurret(muzzle.bone));
  const headGun = unit.guns.find(gun => gun.onHead),
    best = headGun && !turret.barrel && turret.lift > 0 ? liftOf(holder, turret.bone, headGun.muzzles[0].bone, turret.pitchAxis) : null;
  if (best && Math.abs(best.dz) > 0.05) {
    turret.selfPitch = true;
    turret.pitchAxis = best.i;
    turret.pitchSign = Math.sign(best.dz);
  }
}

function lobOf(w) {
  if (w.fall === undefined)
    w.fall = /^GRENADE$/i.test(w.proj.str('Projectile_Category'))
      ? w.proj.num('Projectile_Grenade_Gravity', 0) * w.proj.num('Projectile_Grenade_Gravity_Lob_Mod', 1) * LOGIC_FPS * LOGIC_FPS
      : 0;
  return w.fall;
}
function lob(w, D, dz) {
  const g = lobOf(w),
    x = D || 0.0001;
  if (!(g > 0)) return null;
  let v = w.speed,
    best = null;
  for (let k = 0; k < 64 && v > 0; k++, v *= 0.8) {
    const v2 = v * v,
      disc = v2 * v2 - 2 * g * dz * v2 - g * g * x * x;
    if (disc < 0) break;
    const u2 = (v2 - g * dz - Math.sqrt(disc)) / (((dz * dz) / (x * x) + 1) * 2);
    if (u2 < 0) break;
    best = { v, angle: Math.acos(Math.min(1, Math.sqrt(u2) / v)) };
    if (!w.proj.bool('Projectile_Grenade_Can_Lob_Slower')) break;
  }
  return best;
}

const NEUTRAL = new THREE.Color(0.6, 0.6, 0.6),
  NO_TINT = new THREE.Vector4(1, 1, 1, 0);
const _tb = new THREE.Vector3();
const _lead = { x: 0, y: 0, z: 0 },
  _off = { x: 0, y: 0, z: 0 },
  _at = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 },
  _turn3 = { x: 0, y: 0, z: 0 };
let SQUAD_ID = 0,
  COMPANY_ID = 0;
export function resetLandIds() {
  SQUAD_ID = 0;
  COMPANY_ID = 0;
  resetCollideIds();
}
const NO_HARDPOINTS = [],
  IDLE_ORDER = { kind: 'idle' };
export const FACING = Math.PI / 2;
const _placeQ = new THREE.Quaternion(),
  _placeE = new THREE.Euler(),
  _facingQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), FACING);
export function placeRotation(obj, rot) {
  obj.quaternion.setFromEuler(_placeE.set((rot[0] || 0) * DEG, (rot[1] || 0) * DEG, (rot[2] || 0) * DEG, 'ZYX')).multiply(_facingQ);
  return obj;
}

class LandEnergy {
  constructor(world, unit, base, refill) {
    this.world = world;
    this.unit = unit;
    this.base = base;
    this.refill = refill;
    this.value = base;
    this.tick = 0;
    this.every = world.energyEvery(unit);
  }
  get cap() {
    return this.base * this.world.combatFactor(this.unit, MOD.ENERGY);
  }
}

class LandUnit {
  constructor() {
    this.type = undefined;
    this.unitName = undefined;
    this.squad = undefined;
    this.off = undefined;
    this.holder = undefined;
    this.inst = undefined;
    this.x = undefined;
    this.y = undefined;
    this.z = undefined;
    this.heading = undefined;
    this.speed = undefined;
    this.turn = undefined;
    this.path = undefined;
    this.anims = undefined;
    this.anim = undefined;
    this.animKind = undefined;
    this.side = undefined;
    this.dead = undefined;
    this.gone = undefined;
    this.target = undefined;
    this.structure = undefined;
    this.site = undefined;
    this.maxHealth = undefined;
    this.health = undefined;
    this.maxShield = undefined;
    this.shield = undefined;
    this.shielded = undefined;
    this.shieldRefresh = undefined;
    this.shieldTick = undefined;
    this.shieldDownUntil = undefined;
    this.armor = undefined;
    this.aimZ = undefined;
    this.baseRange = undefined;
    this.weapon = undefined;
    this.turret = undefined;
    this.kind = undefined;
    this.hitRadius = undefined;
    this.captures = undefined;
    this.inaccuracy = undefined;
    this.builds = undefined;
    this.queue = undefined;
    this.income = undefined;
    this.isBase = undefined;
    this.heals = undefined;
    this.dome = undefined;
    this.drain = undefined;
    this.needsPower = undefined;
    this.power = undefined;
    this.energy = undefined;
    this.noReinforce = undefined;
    this.noBomb = undefined;
    this.slots = undefined;
    this.ports = undefined;
    this.holds = undefined;
    this.relevant = undefined;
    this.footprint = undefined;
    this.looksOf = undefined;
    this.aiPower = undefined;
    this.uid = undefined;
    this.gravField = undefined;
    this.cage = undefined;
    this.catList = undefined;
    this.loops = undefined;
    this.fixedHeading = undefined;
    this.scanAt = undefined;
    // It lost its target and has not looked for the next one yet.
    this.awaitsSearch = undefined;
    // until when he stays facing where his last target was
    this.watchesUntil = 0;
    // What it turns to for an ability, and whether an ability or a duel turns it itself for now.
    this.turnsTo = undefined;
    this.steered = undefined;
    this.antiAir = undefined;
    this.cone = undefined;
    this.unpowered = undefined;
    this.repath = undefined;
    this.lift = undefined;
    this.flies = undefined;
    this.crusher = undefined;
    this.supercrusher = undefined;
    this.squashable = undefined;
    this.squashableBig = undefined;
    this.minRange = undefined;
    this.ranks = undefined;
    this.guns = undefined;
    this.deflects = undefined;
    this.deflect = undefined;
    this.blockBoost = undefined;
    this.rapid = undefined;
    this.mod = undefined;
    this.surf = NO_SURFACE;
    this.surface = undefined;
    this.surfX = undefined;
    this.cmods = null;
    this.surfY = undefined;
    this.surfAt = undefined;
    this.burnAt = undefined;
    this.surfSt = null;
    this.surfaceIcon = '';
    this.surfaceLit = null;
    this.surfaceFrom = 0;
    this.ghost = undefined;
    this.foot = undefined;
    this.body = undefined;
    this.need = undefined;
    this.abilityKinds = undefined;
    this.needsDeploy = undefined;
    this.shadow = undefined;
    this.slot = undefined;
    this.jig = undefined;
    this.slotPt = undefined;
    this.wxKeys = undefined;
    this.wx = undefined;
    this.acc = undefined;
    this.back = undefined;
    this.v = undefined;
    this.fidgetAt = undefined;
    this.wallAt = undefined;
    this.detour = undefined;
    this.detourAt = undefined;
    this.prioSet = undefined;
    this.stickiness = undefined;
    this.dmgTrack = undefined;
    this.rethinkAt = undefined;
    this.weapons = undefined;
    this.weaponIndex = undefined;
    this.evAnim = undefined;
    this.tracks = undefined;
    this.markAt = undefined;
    this.gravHit = undefined;
    this.direct = undefined;
    this.pilot = undefined;
    this.mvx = undefined;
    this.mvy = undefined;
    this.mvz = undefined;
    this.lastX = undefined;
    this.lastY = undefined;
    this.lastZ = undefined;
    this.turnW = undefined;
    this.lastH = undefined;
    this.specials = undefined;
    this.shell = undefined;
    this.slow = undefined;
    this.evT = undefined;
    this.ambient = undefined;
    this.fp = undefined;
    this.rag = undefined;
    this.jigMax = undefined;
    this.gait = undefined;
    this.once = undefined;
    this.onceEnd = undefined;
    this.recoil = null;
    this.recoils = 0;
    this.invulnUntil = undefined;
    this.scriptHidden = undefined;
    this.inside = undefined;
    this.gunner = undefined;
    this.garrisonSlot = undefined;
    this.garrisonFrom = undefined;
    this.gravHeld = undefined;
    this.lastDamage = undefined;
    this.lastHit = undefined;
    this.hitBy = undefined;
    this.hurtBy = undefined;
    this.died = undefined;
    this.deathClone = undefined;
    this.wreck = undefined;
    this.endFx = undefined;
    this.endSfx = undefined;
    this.lieFor = undefined;
    this.vanish = undefined;
    this.fadeTime = undefined;
    this.fadeAt = undefined;
    this.skinOf = undefined;
    this.wearAt = undefined;
    this.wearTo = undefined;
    this.wearShown = undefined;
    this.house = undefined;
    this.capturable = undefined;
    this.specialAt = undefined;
    this.special = undefined;
    this.demoBomb = undefined;
    this.cats = undefined;
    this.stunUntil = undefined;
    this.cast = undefined;
    this.sellFor = undefined;
    this.ckinds = undefined;
    this.wear = undefined;
    this.gravity = undefined;
    this.rooted = undefined;
    // Script holds: Suspend_Locomotor keeps the unit where it stands, Prevent_All_Fire keeps its weapons quiet.
    this.suspended = undefined;
    this.holdFire = undefined;
    this.bomber = undefined;
    this.setup = undefined;
    this.askedIdle = undefined;
    this.absorb = undefined;
    this.air = undefined;
    this.untargetable = undefined;
    this.altRange = undefined;
    this.altWeapon = undefined;
    this.anchor = undefined;
    this.cloaked = undefined;
    this.noGarrison = undefined;
    this.mapIndex = undefined;
    this.clash = undefined;
    this.confuseUntil = undefined;
    this.crushR = undefined;
    this.deployed = undefined;
    this.doomAt = undefined;
    this.everSeen = undefined;
    this.fullPower = undefined;
    this.holstered = undefined;
    this.infected = undefined;
    this.inZone = undefined;
    this.mainRange = undefined;
    this.mainWeapon = undefined;
    this.mine = undefined;
    this.noForce = undefined;
    this.noForceFx = undefined;
    this.presenceAnim = undefined;
    this.presenceUntil = undefined;
    this.quake = undefined;
    this.sight = undefined;
    this.seen = undefined;
    this.fogA = undefined;
    this.fogV = 0;
    this.fogFrame = 0;
    this.fogViewer = undefined;
    this.fogFading = false;
    this.vis = undefined;
    this.spin = undefined;
    this.thief = undefined;
    this.usesForce = undefined;
    this.claimed = undefined;
    this.gravFxAt = undefined;
    this.padSite = undefined;
    this.revealsFiring = undefined;
    this.spotted = undefined;
    this.lastSeen = undefined;
    this.scriptZ = undefined;
    this.cinematicTransport = undefined;
    this.rope = undefined;
    this.hoverH = undefined;
    this.hoverZ = undefined;
    this.hoverState = undefined;
    this.fromStart = undefined;
    this.animAt = undefined;
    this.animT0 = undefined;
    this.stopTurn = undefined;
    this.preTurns = undefined;
    this.preTurn = undefined;
    this.stopping = undefined;
    this.walking = undefined;
    this.walkTrans = undefined;
    this.halfW = undefined;
    this.halfD = undefined;
    this.ccls = undefined;
    this.cb = undefined;
    this.ccCap = undefined;
    this.hardX = undefined;
    this.freeLeg = undefined;
    this.exitTo = undefined;
    this.hardY = undefined;
    this.startAt = undefined;
    this.inView = undefined;
    this.inPose = undefined;
    this.ix = undefined;
    this.iy = undefined;
    this.iz = undefined;
    this.ih = undefined;
    this.istep = undefined;
    this.ipos = undefined;
    this.iq = undefined;
    this.ihold = undefined;
    this.lerp = undefined;
  }
  get range() {
    return !this.cmods || this.baseRange === undefined ? this.baseRange : this.baseRange * this.cmods.factor(MOD.RANGE);
  }
  set range(v) {
    this.baseRange = v;
  }
}
export const landUnit = fields => {
  const unit = Object.assign(new LandUnit(), fields);
  if (unit.unitName === undefined) unit.unitName = unitNameFor(unit.type);
  return unit;
};
// the sharing tags of an Income_Stream_Ability; a stream that carries none of them leaves split undefined
export const incomeSplit = inc => {
  const yes = k => /^(yes|true)$/i.test(inc.val(k).trim());
  if (!inc.val('Split_Income_With_Allies').trim()) return {};
  const share = inc.val('Owner_Income_Percentage').trim();
  return {
    split: yes('Split_Income_With_Allies'),
    full: yes('Full_Amount_To_Everyone'),
    favors: yes('Split_Favors_Owner'),
    ownerShare: share ? inc.num('Owner_Income_Percentage', 0) : undefined
  };
};
export const landHealth = (type, none) => type.num('Tactical_Health', none) * db.constants.num('Object_Max_Health_Multiplier_Land', 1);

const unitNames = v =>
  String(v || '')
    .split(/[\s,|]+/)
    .filter(Boolean)
    .map(x => x.toUpperCase());

// Every Force_Healing_Ability of a land object, structure or unit. The engine ticks the ability on whatever object
// carries it: a hero with a small Heal_Range and itself in Applicable_Unit_Types heals itself (Force Restoration).
export const landHeals = type =>
  (type.sub ? type.sub('Abilities').flatMap(a => a.all('Force_Healing_Ability')) : []).map(a => ({
    style: a.val('Activation_Style'),
    range: a.num('Heal_Range', 0),
    amount: a.num('Heal_Amount', 0),
    percent: a.num('Heal_Percent', 0),
    every: Math.max(0.2, a.num('Heal_Interval_In_Secs', 1)),
    single: !/^(no|false)$/i.test(a.val('Single_Target_Heal', 'Yes').trim()),
    timer: 0,
    cats: unitNames(a.val('Applicable_Unit_Categories')),
    types: unitNames(a.val('Applicable_Unit_Types')),
    excluded: unitNames(a.val('Excluded_Unit_Types')),
    sfx: a.val('SFXEvent_Target_Affected'),
    fx: a.val('Target_Particle_Effect')
  }));

export function isLandProjectile(type) {
  return /^Projectile$/i.test(type.tag) || /\bPROJECTILE\b/i.test(type.str('Behavior') + ' ' + type.str('LandBehavior'));
}

const acceptsLandFire = type => type.bool('Collidable_By_Projectile_Living') && type.bool('Is_Valid_Target', true);
const hasSelection = type => /\bSELECTABLE\b/i.test(type.str('LandBehavior') + ' ' + type.str('Behavior'));

function hasCombatBehavior(type) {
  return /\b(TEAM|UNIT_AI|TARGETING|LOBBING_SUPERWEAPON)\b/i.test(type.str('LandBehavior') + ' ' + type.str('Behavior'));
}

function withinProjectileArea(unit, center, radius) {
  const x = center.x - unit.x,
    y = center.y - unit.y;
  if (x * x + y * y <= radius * radius) return true;
  const bounds = unit.inst?.box;
  if (!bounds || bounds.isEmpty()) return false;
  const scale = unit.holder.scale.x;
  if (!(scale > 0)) return false;
  const span = Math.max(-bounds.min.x, bounds.max.x) + Math.max(-bounds.min.y, bounds.max.y);
  if (Math.max(Math.abs(x), Math.abs(y)) > radius + span * scale) return false;
  const angle = unit.heading + FACING,
    cosine = Math.cos(angle),
    sine = Math.sin(angle);
  const local = _ms0.set(x * cosine + y * sine, y * cosine - x * sine, center.z - unit.z);
  return bounds.distanceToPoint(local.divideScalar(scale)) * scale <= radius;
}

export class LandSquad {
  constructor(world, type, side, extra = {}) {
    this.world = world;
    this.type = type;
    this.side = side;
    this.members = [];
    this.selected = false;
    this.id = ++SQUAD_ID;
    this.full = 0;
    this.abilities = [];
    this.fighters = [];
    this.structure = undefined;
    this.scripted = undefined;
    this.ownScript = undefined;
    this.box = undefined;
    this.foe = undefined;
    this.pursuit = null;
    this.company = undefined;
    this.forming = undefined;
    this.expected = undefined;
    this.mates = undefined;
    this.unitEra = null;
    // the members the squad was made with, kept after some of them die
    this.roster = undefined;
    this.fsKind = undefined;
    this.isTypes = undefined;
    this.ckinds = undefined;
    this.post = undefined;
    this.legs = undefined;
    this.march = undefined;
    this.marchStill = undefined;
    // the squad one of its soldiers was firing at when it last let go of its foe
    this.wasFighting = null;
    this.aiPlan = undefined;
    this.formSpeed = undefined;
    this.arriving = undefined;
    this.direct = undefined;
    this.crew = undefined;
    this.craft = undefined;
    this.noAI = undefined;
    this.loose = undefined;
    this.scriptNoAI = undefined;
    this.scriptSelectable = undefined;
    this.selectable = undefined;
    this.advance = undefined;
    this.sentTo = null;
    this.spot = undefined;
    this.aimAt = undefined;
    this.spread = undefined;
    this.native = undefined;
    this.pending = undefined;
    this.ext = undefined;
    this.hunt = undefined;
    this.huntAt = undefined;
    this.busy = undefined;
    this.deployed = undefined;
    this.mine = undefined;
    this.bomber = undefined;
    this.afterPack = undefined;
    this.entering = undefined;
    this.homing = undefined;
    this.mapIndex = undefined;
    this.scriptPosition = undefined;
    this.scriptHidden = undefined;
    this.scriptHeading = undefined;
    this.teamSpeed = undefined;
    this.scriptAnimation = undefined;
    this.scriptDespawned = undefined;
    this.formPending = undefined;
    this.formMove = undefined;
    this.cb = undefined;
    this.ccCap = undefined;
    this._teamType = undefined;
    Object.assign(this, extra);
  }
  get player() {
    const w = this.world,
      sp = w.sidePlayers;
    if (!sp) return null;
    if (this.structure && w.viewer !== undefined && this.side >= 0 && w.ally(this.side, w.viewer)) return sp[w.viewer];
    if (this.side === w.wild && this.native && w.hostilePlayer) return w.hostilePlayer;
    return sp[this.side] || sp[w.wild] || null;
  }
  get dead() {
    return !this.members.length && !this.forming;
  }
  get isStructure() {
    return !!this.structure;
  }
  get health() {
    let h = 0;
    for (const u of this.members) if (u) h += u.health;
    return h;
  }
  get maxHealth() {
    let h = 0;
    for (const u of this.members) if (u) h += u.maxHealth;
    return Math.max(h, this.full || 0);
  }
  get hitRadius() {
    return this.members[0] ? this.members[0].hitRadius || 0 : 0;
  }
  get maxRange() {
    let r = 0;
    for (const u of this.members) r = Math.max(r, u.range || 0);
    return r;
  }
  get hardpoints() {
    return NO_HARDPOINTS;
  }
  get target() {
    for (const u of this.members) if (u.target && !u.target.dead && u.target.squad) return u.target.squad;
    return this.foe && this.foe.members.length ? this.foe : null;
  }
  get order() {
    if (this.foe && this.foe.members.length) return { kind: 'attack', target: this.foe };
    // a squad on guard has its orders even while it stands still: scripts (Has_Active_Orders), the free store and the
    // computer player leave it at its post
    if (this.post && !this.pending && !this.busy)
      return { kind: 'guard', x: this.post.x, y: this.post.y, target: this.post.follow || null };
    // a move whose plan failed keeps its order and plans again every 2 s (moveTry): the squad is still moving, so a
    // computer plan does not take it as arrived and give it its next order
    return this.pending || this.busy || this.moveTry || this.members.some(u => u.path && u.path.length) ? { kind: 'move' } : IDLE_ORDER;
  }
  cats() {
    return this.members[0] && this.members[0].type ? this.members[0].type.categories() : this.type.categories();
  }
  get scriptType() {
    const team = db.type(this.type.str('Create_Team_Type'));
    if (team) return team;
    const t = this.members[0]?.type;
    if (t && t !== this.type && t.str('Lua_Script') && this.members.every(u => u.type === t)) return t;
    return this.type;
  }
  get isSquad() {
    return false;
  }
  get isMobile() {
    return !this.structure;
  }
  overrideTeamSpeed(speed) {
    const formation = this.world.teamOf(this);
    if (!formation) return false;
    this.teamSpeed = speed > 0 ? speed * LOGIC_FPS * landSpeedFactor() : undefined;
    formation.max = this.teamSpeed ?? formation.baseMax;
    return true;
  }
  get isPad() {
    return false;
  }
  get x() {
    return this.members[0] ? this.members[0].x : this.scriptPosition?.x || 0;
  }
  get y() {
    return this.members[0] ? this.members[0].y : this.scriptPosition?.y || 0;
  }
  get z() {
    return this.members[0] ? this.members[0].z : this.scriptPosition?.z || 0;
  }
  get healthFrac() {
    let h = 0,
      m = 0;
    for (const u of this.members) {
      if (!u) continue;
      h += u.health;
      m += u.maxHealth;
    }
    return Math.max(0, Math.min(1, h / (Math.max(this.full, m) || 1)));
  }
  get maxShield() {
    let m = 0;
    for (const u of this.members) if (u) m += u.maxShield;
    return m;
  }
  get shield() {
    let m = 0;
    for (const u of this.members) if (u) m += u.shield;
    return m;
  }
  abilityState(kind) {
    return this.abilities.find(a => a.def.kind === kind) || null;
  }
  get sellable() {
    return !!this.structure && this.abilities.some(a => a.def.kind === 'SELL');
  }
  get heroType() {
    return this.members[0] && this.members[0].type ? this.members[0].type : this.type;
  }
  queuesFor(side) {
    const m = new Map(),
      w = this.world,
      u = this.members[0];
    if (!this.structure || !u || !w.ally(u.side, side)) return m;
    const first = w.units.find(x => x.structure && !x.dead && x.site && w.ally(x.side, side));
    if (first !== u) return m;
    const qs = w.queues[side];
    if (qs && qs.units.length) m.set('units', qs.units);
    if (qs && qs.upgrades.length) m.set('upgrades', qs.upgrades);
    w.sites.forEach((s, i) => {
      if (s.building && s.building.side === side) m.set('site' + i, [s.building]);
    });
    return m;
  }
  get buildQueues() {
    return this.queuesFor(this.world.viewer ?? this.side);
  }
}

export function buildsFor(type, faction, campaign = false) {
  const out = [];
  let on = false;
  for (const k of type
    .list(campaign && !tacticalRules().skirmish ? 'Tactical_Buildable_Objects_Campaign' : 'Tactical_Buildable_Objects_Multiplayer')
    .flatMap(x => x.split(/[\s,]+/))
    .filter(Boolean)) {
    if (db.faction(k)) {
      on = !!faction && k.toUpperCase() === faction.toUpperCase();
      continue;
    }
    if (on && db.type(k)) out.push(db.type(k));
  }
  return out;
}
const PASS_NAMES = {
  CLEAR: TERRAIN.CLEAR,
  STEEP: TERRAIN.STEEP,
  OBSTACLE: TERRAIN.OBSTACLE,
  REBELWALL: TERRAIN.REBELWALL,
  EMPIREWALL: TERRAIN.EMPIREWALL,
  WATER: TERRAIN.WATER,
  SHIELD: TERRAIN.SHIELD,
  INFANTRYONLY: TERRAIN.INFANTRYONLY,
  IMPASSABLE: TERRAIN.IMPASSABLE
};
const passBits = text => {
  let b = 0;
  for (const w of String(text || '').split(/[\s|,]+/)) b |= PASS_NAMES[w.toUpperCase()] || 0;
  return b;
};
const obstacleProxy = t => {
  const name = t.str('Obstacle_Proxy_Type').trim();
  return (name && db.type(name)) || null;
};
const hasObstacleSize = t => t.num('Obstacle_Width', 0) > 0 && t.num('Obstacle_Height', 0) > 0;
const revealTypes = new WeakMap();
const landReveals = t => {
  let v = revealTypes.get(t);
  if (v === undefined) revealTypes.set(t, (v = [...t.list('Behavior'), ...t.list('LandBehavior')].some(b => b.toUpperCase() === 'REVEAL')));
  return v;
};

const landingModel = (craft, variant) =>
  craft.str('Land_Model_Name') || (variant && variant !== craft ? variant.str('Land_Model_Name') : '');

export function companyMembers(type) {
  return type.has('Company_Units')
    ? type
        .list('Company_Units')
        .map(name => db.type(name))
        .filter(Boolean)
    : [type];
}

// How many members each squad of a company gets, from its <Squad_Sizes>, or null: then each squad gets Max_Squad_Size.
export function squadSizes(type, members) {
  if (!type.has('Squad_Sizes')) return null;
  const sizes = type.list('Squad_Sizes').map(Number),
    total = sizes.reduce((sum, size) => sum + size, 0);
  return total === members && sizes.every(size => Number.isInteger(size) && size > 0) ? sizes : null;
}
const seatsOf = sizes => sizes.flatMap((size, gi) => Array.from({ length: size }, (none, i) => ({ gi, i, inGroup: size })));

export const isHeroCompany = t =>
  /hero/i.test(t.tag) ||
  t.list('Company_Units').some(n => {
    const u = db.type(n);
    return !!u && (/hero/i.test(u.tag) || inCategory(u, 'LANDHERO'));
  });
export const isUpgrade = t => /upgrade/i.test(t.tag);
export const missingFor = (world, side, t) =>
  t
    .list('Tactical_Build_Prerequisites')
    .map(n => db.type(n))
    .filter(p => p && !world.owned[side].has(p.name));
export const costOf = (t, faction = null) => (faction ? padCost(t, faction) : tacticalCost(t));
const reversedTypes = new WeakMap();
const reversedModifiers = t => {
  let v = reversedTypes.get(t);
  if (v === undefined) {
    v =
      !!t.sub &&
      t
        .sub('Abilities')
        .some(a => a.all('Battlefield_Modifier_Ability').some(n => /^(yes|true)$/i.test(n.val('Reverse_Application_Logic').trim())));
    reversedTypes.set(t, v);
  }
  return v;
};
export const landPop = t =>
  t.has('Land_Override_Population_Value') ? t.num('Land_Override_Population_Value', 0) : t.num('Population_Value', 0);
const companySizes = new Map();
// Each member of a company carries an equal share of the company's population; a member of the company's own type
// carries all of it. A company whose type has population 0 (a script's dummy company) adds nothing.
export const memberPopShare = (companyType, memberType) => {
  const pop = landPop(companyType);
  if (!pop || memberType === companyType) return pop;
  let size = companySizes.get(companyType);
  if (size === undefined) companySizes.set(companyType, (size = companyType.list('Company_Units').length));
  return size ? pop / size : pop;
};
export const timeOf = t => t.num('Tactical_Build_Time_Seconds', 10);

export class LandWorld {
  constructor(map, scene, { factions = ['Empire', 'Rebel'], teams = null, credits = 6000, popCap = 0 } = {}) {
    this.map = map;
    this.shooter = null;
    // a mod's battle rule: a vehicle turns until its longest-ranged gun reaches (battlerules.js)
    this.hullFollowsMainGun = false;
    // every soldier of a player takes orders alone (singleunits.js)
    this.singleUnits = false;
    this.terrain = map.terrain;
    this.scene = scene;
    this.n = this.terrain.size;
    this.units = [];
    this.squads = [];
    this.shots = [];
    // console cheats: whether this battle takes them, and who has which one on
    this.cheats = false;
    this.cheatFlags = null;
    this.toPose = [];
    this.mapObjects = new Map();
    this.groups = [];
    this.factions = factions;
    this.team = teams || factions.map((_, i) => i);
    {
      const sets = new Map();
      this.owned = this.team.map(t => sets.get(t) || sets.set(t, new Set()).get(t));
    }
    this.queues = factions.map(() => ({ units: [], upgrades: [] }));
    this.colors = factions.map(() => null);
    this.colorize = true;
    this.beaten = new Set();
    this.mods = factions.map(() => ({ build: 1, credit: 1, damage: 1, health: 1, shield: 1 }));
    this.credits = factions.map(() => credits);
    this.earned = factions.map(() => 0);
    this.bounty = new BountyBook();
    this.sideMods = factions.map(() => new CombatMods());
    this.projectileMods = new ProjectileMods();
    this.bonusHolders = [];
    this.bonusSeen = 0;
    this.collected = factions.map(() => 0);
    this.ready = factions.map(() => []);
    this.sites = [];
    this.loser = -1;
    this.popOverride = popCap;
    this.shields = [];
    this.bombing = [];
    this.wild = factions.length;
    this.effects = [];
    this.beams = [];
    this.bolts = [];
    this.glows = [];
    this.pings = [];
    this.revealUntil = factions.map(() => 0);
    this.reveals = [];
    this.sightDirty = false;
    this.onShot = null;
    this.onAttachFx = null;
    this.time = 0;
    this.points = [];
    // The unit cap comes from each side's own faction, looked up by the number of players (human and AI) as the
    // engine does: pairs sorted by count, linear between them, 0 past either end, truncated. A faction without the
    // table keeps the old default of 10.
    this.popLimits = this.factions.map(f => {
      const caps = (db.faction(f)?.str('Land_Skirmish_Unit_Cap_By_Player_Count') || '').split(/[s,]+/).filter(Boolean).map(Number),
        pairs = [];
      for (let i = 0; i + 1 < caps.length; i += 2) pairs.push([caps[i], caps[i + 1]]);
      pairs.sort((p, q) => p[0] - q[0]);
      if (pairs.length < 2) return 10;
      const n = this.factions.length,
        j = pairs.findIndex(p => p[0] >= n);
      if (n < pairs[0][0] || j < 0) return 0;
      if (j === 0 || pairs[j][0] === n) return pairs[j][1];
      const [x0, y0] = pairs[j - 1],
        [x1, y1] = pairs[j];
      return Math.trunc(y0 + ((n - x0) / (x1 - x0)) * (y1 - y0));
    });
    this.transports = [];
    this.campaign = false;
    this.campaignSides = null;
    this.hostilePlayer = null;
    this.lostSources = new Set();
    this.campaignAttacker = -1;
    // companies let out by a structure's spawn squadron; they take no population
    this.uncountedCompanies = new Set();
    this.onTransportOut = null;
    this.garrisons = new Map();
    this.garrisonBusy = 0;
    this.garrisonAt = 0;
    this.garrisonPlanet = null;
    this.flashes = [];
    const p = this.terrain.passability,
      n = this.n;
    this.open = new Uint8Array(n * n);
    this.kind = new Uint16Array(n * n);
    this.wet = new Uint8Array(n * n);
    this.masks = [0];
    this.roomOf = new Map();
    this.openOf = new WeakMap();
    this.groundVer = 0;
    this.tables = null;
    this.weather = {
      phases: [],
      i: 0,
      left: 0,
      name: 'clear',
      strength: 0,
      level: 0,
      ease: 1,
      out: false,
      lightning: 0,
      fog: 0,
      emitter: ''
    };
    const T = this.terrain;
    for (let i = 0; i < n * n; i++) {
      // A TED can mark raised walkways as clear even where the terrain layer has no texture.
      const k = p ? p[i] : T.layers[T.layerIndex[i]]?.texture ? TERRAIN.CLEAR : TERRAIN.IMPASSABLE;
      this.kind[i] = k & ~TERRAIN.CLEAR ? k & ~TERRAIN.CLEAR : k;
      this.open[i] = 1;
      this.wet[i] = k & TERRAIN.WATER || (T.water && T.water.on && T.heights[i] < T.water.level) ? 1 : 0;
    }
    this.baseKind = this.kind.slice();
    this.occ = new Map();
    this.moveTries = new Set();
    this.paths = new LandPaths(this);
  }

  setWeather(name) {
    const s = this.tables && this.tables.scenarios.get(String(name || '').toUpperCase());
    if (!s || !s.phases.length) return;
    const w = this.weather;
    w.phases = s.phases;
    w.emitter = s.emitter;
    w.i = 0;
    w.out = false;
    this.weatherPhase(s.phases[0]);
  }
  weatherPhase(ph) {
    const w = this.weather;
    w.left = ph.seconds;
    w.name = ph.name;
    w.strength = w.level = ph.strength;
    w.lightning = ph.lightning || 0;
    w.fog = ph.fog || 0;
  }
  wxNow() {
    return this.weather.level > 0.5 ? this.weather.name : 'clear';
  }
  wxOf(u) {
    const name = this.wxNow();
    if (u.wx && u.wx.name === name) return u.wx;
    if (this.weatherproof && this.weatherproof.has(u.side)) return (u.wx = { name, sight: 1, speed: 1 });
    const m = this.tables && this.tables.weather.get(name);
    u.wxKeys ??= [...u.type.list('Weather_Category'), u.type.str('MovementClass'), 'Default'].filter(Boolean).map(k => k.toUpperCase());
    const pick = map => {
      for (const k of u.wxKeys) if (map.has(k)) return map.get(k);
      return 1;
    };
    return (u.wx = { name, sight: m ? pick(m.sight) : 1, speed: m ? pick(m.speed) : 1 });
  }
  sightMod(u) {
    return this.wxOf(u).sight * this.combatFactor(u, MOD.SIGHT);
  }
  combatMods(u) {
    return (u.cmods ||= new CombatMods(this.sideMods, u));
  }
  fireDelay(u) {
    return (u.mod ? u.mod.delay : 1) / this.combatFactor(u, MOD.FIRE_RATE);
  }
  combatFactor(u, type) {
    if (u.cmods) return u.cmods.factor(type);
    const s = this.sideMods && u.side >= 0 ? this.sideMods[u.side] : null;
    return s && s.size ? this.combatMods(u).factor(type) : 1;
  }
  addCombatMod(u, type, key, source, value) {
    const m = this.combatMods(u),
      e = type === MOD.ENERGY ? this.energyOf(u) : null,
      cap = e ? e.cap : 0,
      was = type === MOD.HEALTH || type === MOD.SHIELD ? m.factor(type) : 0;
    if (!m.set(type, key, source, value)) return;
    if (was) this.rescaleCombat(u, type, was, true);
    if (e) e.value = Math.min(e.cap, Math.max(0, e.value + e.cap - cap));
  }
  dropCombatMod(u, source) {
    const m = u.cmods;
    if (!m) return;
    const hp = m.factor(MOD.HEALTH),
      sh = m.factor(MOD.SHIELD);
    if (!m.drop(source)) return;
    this.rescaleCombat(u, MOD.HEALTH, hp, false);
    this.rescaleCombat(u, MOD.SHIELD, sh, false);
    if (u.energy && u.energy.value > u.energy.cap) u.energy.value = u.energy.cap;
  }
  energyOf(u) {
    if (u.energy !== undefined) return u.energy;
    const t = u.type,
      powered = t
        .list('Behavior')
        .concat(t.list('LandBehavior'))
        .some(b => b.toUpperCase() === 'POWERED');
    return (u.energy = powered ? new LandEnergy(this, u, t.num('Energy_Capacity', 0), t.num('Energy_Refresh_Rate', 0)) : null);
  }
  serviceEnergy(u, dt) {
    const e = u.energy === undefined ? this.energyOf(u) : u.energy;
    if (!e) return;
    if ((e.tick += dt) < e.every) return;
    e.tick -= e.every;
    e.every = this.energyEvery(u);
    e.value = u.unpowered ? 0 : Math.min(e.cap, Math.max(0, e.value + e.refill * (u.mod ? u.mod.energy : 1)));
  }
  energyEvery(u) {
    return Math.max(
      1 / LOGIC_FPS,
      (this.energyInterval ??= db.constants.num('EnergyRechargeIntervalInSecs', 5)) * (u.mod ? u.mod.energyInterval : 1)
    );
  }
  canShoot(u, w) {
    if (!(w.energy > 0)) return true;
    const e = this.energyOf(u);
    return !!e && e.value >= w.energy;
  }
  burst(u, t, w, dt) {
    if (u.holdFire) return;
    if (this.shooter && !this.shooter.ready(u, t, w)) return;
    const mag = !!this.shooter && !!u.direct;
    if (mag && w.left > 0 && w.left < w.pulses && w.cooldown <= 0) {
      w.left = w.pulses;
      w.timer = 0;
    }
    if (w.left > 0) {
      if ((w.timer -= dt) <= 0 && this.canShoot(u, w)) {
        if (mag && w.left >= w.pulses) w.cooldown = w.recharge * this.fireDelay(u);
        this.fire(u, t, w);
        if (w.energy > 0) u.energy.value = Math.min(u.energy.cap, Math.max(0, u.energy.value - w.energy));
        w.left--;
        w.timer = w.pulseDelay;
      }
    } else if (w.cooldown <= 0 && this.canShoot(u, w)) {
      w.left = w.pulses;
      w.timer = 0;
      w.cooldown = w.recharge * this.fireDelay(u);
    }
  }
  bonusSource(type, side, host = null) {
    const defs = bonusSourceDefs(type, LAND);
    if (!defs.length) return null;
    const h = { type, side, host, defs, keys: defs.map(() => ({})), hit: host ? [] : null, carried: false };
    this.bonusHolders.push(h);
    for (const u of this.units) if (!u.dead) this.giveBonus(h, u);
    return h;
  }
  carryBonuses(company, host, made = [], side = host?.side) {
    if (!company || (host && host.dead) || side === undefined) return;
    for (const t of [company, ...company.list('Company_Units').map(n => db.type(n))])
      if (t && t !== host?.type && !made.includes(t) && bonusSourceDefs(t, LAND).length) {
        const h = this.bonusSource(t, side, host);
        if (h) h.carried = true;
      }
  }
  dropCarried(hosts) {
    const list = this.bonusHolders;
    let k = 0;
    for (const h of list) {
      if (h.carried && h.host && hosts.has(h.host)) {
        for (const u of h.hit) if (!u.dead) for (const key of h.keys) this.dropCombatMod(u, key);
        continue;
      }
      list[k++] = h;
    }
    list.length = k;
  }
  giveBonus(h, u) {
    if (u.dead || u.gone) return;
    let hit = false;
    for (let i = 0; i < h.defs.length; i++) {
      const d = h.defs[i];
      if (u === h.host && !d.self) continue;
      if (
        (d.initially === false || this.powerOverrides) &&
        !powerOn(this, this.factions[h.side], h.type.name, d.name, d.initially !== false)
      )
        continue;
      if (!bonusTypeFits(d, u.type)) continue;
      if (!bonusOwnerFits(d, u.side >= 0 ? this.factions[u.side] : '', this.ally(h.side, u.side))) continue;
      for (const [t, v] of d.mods) {
        const m = this.combatMods(u);
        if (m.lists[t].get(d.key)?.some(x => x.source === h.keys[i] && x.value === v)) continue;
        this.addCombatMod(u, t, d.key, h.keys[i], v);
        hit = true;
      }
    }
    if (hit && h.hit) h.hit.push(u);
  }
  // A story power switched a bonus of this type on or off: its holders take their bonuses back and give them again.
  refreshBonuses(type) {
    for (const h of this.bonusHolders) {
      if (h.type !== type) continue;
      if (h.hit) {
        for (const u of h.hit) if (!u.dead) for (const k of h.keys) this.dropCombatMod(u, k);
        h.hit.length = 0;
      } else for (const u of this.units) if (!u.dead) for (const k of h.keys) this.dropCombatMod(u, k);
      if (!(h.host && (h.host.dead || h.host.gone))) for (const u of this.units) if (!u.dead) this.giveBonus(h, u);
    }
  }
  syncCombatBonuses() {
    const units = this.units,
      list = this.bonusHolders;
    while (this.bonusSeen < units.length) {
      const u = units[this.bonusSeen++];
      if (u.dead || u.gone) continue;
      if (bonusSourceDefs(u.type, LAND).length) this.bonusSource(u.type, u.side, u);
      for (let i = 0; i < list.length; i++) {
        const h = list[i];
        if (h.host !== u && !(h.host && (h.host.dead || h.host.gone))) this.giveBonus(h, u);
      }
    }
    let k = 0;
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (h.host && (h.host.dead || h.host.gone)) {
        for (const u of h.hit) if (!u.dead) for (const key of h.keys) this.dropCombatMod(u, key);
        h.hit.length = 0;
        continue;
      }
      list[k++] = h;
    }
    list.length = k;
  }
  rescaleCombat(u, type, was, adding) {
    const now = u.cmods.factor(type),
      max = type === MOD.HEALTH ? 'maxHealth' : 'maxShield',
      cur = type === MOD.HEALTH ? 'health' : 'shield';
    if (now === was || !(u[max] > 0)) return;
    const next = (u[max] / was) * now;
    if (adding && !u.restoring) u[cur] = Math.max(type === MOD.HEALTH ? Math.min(u[cur], 1) : 0, u[cur] + next - u[max]);
    u[max] = next;
    if (u[cur] > next && !u.restoring) u[cur] = next;
  }
  wxSpread(w) {
    const name = this.wxNow();
    if (w.wxName === name) return w.wxSpread;
    const m = this.tables && this.tables.weather.get(name),
      cat = w.proj.str('Projectile_Category').toUpperCase();
    const a = m
      ? /MPTL/i.test(w.proj.name) && m.aim.has('MPTL_ROCKET')
        ? m.aim.get('MPTL_ROCKET')
        : (m.aim.get(cat) ?? m.aim.get('DEFAULT') ?? 1)
      : 1;
    w.wxName = name;
    return (w.wxSpread = Math.max(0, 2 - a));
  }

  rooms(need = 1) {
    if (this.roomDirty) {
      this.roomOf.clear();
      this.roomByNeed = null;
      this.roomDirty = false;
      this.dirtyCells = null;
    } else if (this.dirtyCells) {
      const cells = this.dirtyCells;
      this.dirtyCells = null;
      this.mendGround(cells);
    }
    const byNeed = (this.roomByNeed ||= []),
      quick = byNeed[need];
    if (quick) return quick;
    const mask = this.maskOf(need),
      have = this.roomOf.get(mask);
    if (have) return (byNeed[need] = have);
    const n = this.n,
      o = this.open,
      room = new Uint8Array(n * n),
      k = this.kind;
    this.roomOf.set(mask, room);
    byNeed[need] = room;
    for (let i = 0; i < n * n; i++) room[i] = o[i] && k[i] && !(k[i] & ~mask) ? 3 : 0;
    for (let level = 1; level <= 2; level++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          if (room[i] !== 3) continue;
          let near = false;
          for (let dy = -1; dy <= 1 && !near; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const X = x + dx,
                Y = y + dy;
              if (X < 0 || Y < 0 || X >= n || Y >= n) continue;
              if (room[Y * n + X] === level - 1) {
                near = true;
                break;
              }
            }
          if (near) room[i] = level;
        }
    return room;
  }

  marketOf(q) {
    return this.market?.[q.side];
  }
  teamColorFor(side, type) {
    // (a colour set from outside for some types, e.g. the Orbital Battlefront's craft keep their space battle's)
    const over = side >= 0 ? this.colorOver?.(side, type) : null;
    if (!(side >= 0)) return this.colors[side] || null;
    return unitTeamColor(this.colorize !== false, type, this.factions[side], over || this.colors[side] || null);
  }
  ally(a, b) {
    return a === b || (this.team[a] !== undefined && this.team[a] === this.team[b]);
  }
  enemy(a, b) {
    return (
      a.side >= 0 &&
      b.side >= 0 &&
      !this.ally(a.side, b.side) &&
      (a.side !== this.wild || !!a.squad?.native) &&
      (b.side !== this.wild || !!b.squad?.native)
    );
  }
  blastReaches(o, side, proj) {
    if (o.inside || !o.type.bool('Collidable_By_Projectile_Living', false)) return false;
    const immune = (proj._blastImmune ??= proj.str('Projectile_Blast_Area_Immune_Faction').trim().toUpperCase());
    if (immune) return (this.factions[o.side] || '').toUpperCase() !== immune;
    return side >= 0 && o.side >= 0 && !this.ally(side, o.side) && (o.side !== this.wild || !!o.squad?.native);
  }
  targetEnemy(a, b) {
    if (b.untargetable || b.limbo || (b.steady && !this.reachesHigh(a))) return false;
    if (this.fowOn && !this.sightOf(a.side, b)) return false;
    // Battlefront has no fog, so nothing else there takes the sight of a cloaked unit from those already shooting at it
    if (this.shooter && b.cloaked && !this.ally(a.side, b.side)) return false;
    if (!(a.confuseUntil > this.time)) return this.enemy(a, b);
    return this.ally(a.side, b.side) && (a.side !== this.wild || !!a.squad?.native) && (b.side !== this.wild || !!b.squad?.native);
  }
  // Whether a squad cannot see anyone of the squad it was sent after.
  lostFoe(squad) {
    if (squad.pursuit) return false;
    const { members } = squad.foe;
    if (this.fowOn) return !members.some(member => !member.dead && this.sightOf(squad.side, member));
    return !!this.shooter && members.every(member => member.dead || member.cloaked);
  }
  registerUnit(unit) {
    this.units.push(unit);
    // Batch a whole company, but make new observers and targets count on the first sight query.
    this.sightDirty = true;
  }

  sightOf(side, e) {
    const T = this.team[side];
    if (T === undefined || e.side < 0 || this.team[e.side] === T) return true;
    if (!hidesInFog(e.type)) return true;
    if (!e.cloaked && this.reveals?.length && this.reveals.some(reveal => reveal.playerOnly === side && this.revealLive(reveal)))
      return true;
    if (this.sightDirty) this.teamSight();
    const v = e.vis && e.vis.get(T);
    if (!v) return false;
    if (e.structure || this.time - v.at <= 0.3) return true;
    const C = (this.fowCell ||= db.constants.num('DesiredLandFOWCellSize', 15));
    return (
      this.time - v.at < (this.fowRegrow ??= db.constants.num('LandFOWRegrowTime', 6)) &&
      v.cell === Math.floor(e.x / C) * 65536 + Math.floor(e.y / C)
    );
  }

  teamSight() {
    if (!this.fowOn || (!this.sightDirty && this.time < (this.sightAt || 0))) return;
    this.sightDirty = false;
    this.sightAt = this.time + 0.25;
    const C = (this.fowCell ||= db.constants.num('DesiredLandFOWCellSize', 15)),
      done = new Set();
    for (let side = 0; side < this.team.length; side++) {
      const T = this.team[side];
      if (T === undefined || done.has(T)) continue;
      done.add(T);
      if (this.revealUntil[side] > this.time) {
        for (const u of this.units)
          if (!u.dead) (u.vis ||= new Map()).set(T, { at: this.time, cell: Math.floor(u.x / C) * 65536 + Math.floor(u.y / C) });
        continue;
      }
      const eyes = [];
      for (const u of this.units)
        if (!u.dead && this.team[u.side] === T)
          eyes.push([
            u.x,
            u.y,
            ((u.sight ??= u.type.num('Land_FOW_Reveal_Range', 150)) * (u.structure ? 1 : this.sightMod(u))) ** 2,
            u.z + Math.max(8, u.aimZ * 1.5)
          ]);
      for (const p of this.points)
        if (p.side >= 0 && this.team[p.side] === T)
          eyes.push([p.x, p.y, (p.sight ??= p.type.num('Land_FOW_Reveal_Range', 250)) ** 2, p.z + 30]);
      for (const p of this.pings) if (this.team[p.side] === T) eyes.push([p.x, p.y, p.r ** 2, 1e6]);
      for (const r of this.reveals)
        if (r.playerOnly === undefined && this.revealLive(r) && r.team.id === T) eyes.push([r.x, r.y, r.r * r.r, 1e6]);
      const g = (this.eyeGrid = gridEyes(this.eyeGrid, eyes));
      for (const u of this.units) {
        if (u.dead || this.team[u.side] === T || u.cloaked) continue;
        let seen = false;
        if (u.spotted) {
          const cx = Math.floor(u.x / C),
            cy = Math.floor(u.y / C);
          for (const s of u.spotted)
            if (s.until > this.time && this.team[s.side] === T && (cx - s.cx) ** 2 + (cy - s.cy) ** 2 <= s.n * s.n) {
              seen = true;
              break;
            }
        }
        if (!seen) seen = this.eyesSee(g, u);
        if (seen) {
          const cell = Math.floor(u.x / C) * 65536 + Math.floor(u.y / C),
            v = (u.vis ||= new Map()).get(T);
          if (v) {
            v.at = this.time;
            v.cell = cell;
          } else u.vis.set(T, { at: this.time, cell });
        }
      }
    }
  }

  eyesSee(g, u) {
    const l = g.cells.get(eyeKey(Math.floor(u.x / EYE_CELL), Math.floor(u.y / EYE_CELL)));
    if (l)
      for (const e of l) if ((u.x - e[0]) ** 2 + (u.y - e[1]) ** 2 <= e[2] && (u.flies || this.sightLine(e[0], e[1], e[3], u))) return true;
    for (const e of g.big)
      if ((u.x - e[0]) ** 2 + (u.y - e[1]) ** 2 <= e[2] && (u.flies || this.sightLine(e[0], e[1], e[3], u))) return true;
    return false;
  }

  teamSides(side) {
    return this.team.map((t, i) => (t === this.team[side] ? i : -1)).filter(i => i >= 0);
  }

  maskOf(need) {
    const i = need >> 2,
      M = this.tables && this.tables.moves;
    if (i) return this.masks[i];
    return (need & 3) > 1
      ? (M && M.get('TRACKED')) || TERRAIN.CLEAR | TERRAIN.SHIELD
      : (M && M.get('INFANTRY')) || TERRAIN.CLEAR | TERRAIN.SHIELD | TERRAIN.INFANTRYONLY;
  }
  needOf(moveClass, room) {
    const M = this.tables && this.tables.moves,
      mask = M && M.get(String(moveClass || '').toUpperCase());
    if (!mask || mask === this.maskOf(room)) return room;
    let i = this.masks.indexOf(mask);
    if (i < 1) {
      i = this.masks.length;
      this.masks.push(mask);
    }
    return room + i * 4;
  }
  // A unit standing on blocked ground (a member of a team that spawned inside a structure and was given a new order
  // before it was out) could take no step at all: it may walk on while it heads for open ground.
  leavingBlocked(u, aim, can) {
    return !can(u.x, u.y) && can(aim.x, aim.y);
  }

  freeOk(x, y) {
    if (!this.shooter) return true;
    const ix = Math.round(x / CELL),
      iy = Math.round(y / CELL);
    return ix >= 0 && iy >= 0 && ix < this.n && iy < this.n && !!this.open[iy * this.n + ix];
  }
  canExit(host, q = null) {
    return canExit(this, host, q);
  }

  sameZone(ax, ay, bx, by, need = 1) {
    const P = this.paths,
      mask = this.maskOf(need),
      cell = v => Math.trunc((v + CELL / 2) / CELL);
    P.sync();
    P.mask = mask;
    const z = P.zoneAt(cell(ax), cell(ay), mask);
    return z >= 0 && P.zoneAt(cell(bx), cell(by), mask) === z;
  }

  isOpen(x, y, need = 1) {
    const ix = Math.round(x / CELL),
      iy = Math.round(y / CELL);
    return ix >= 0 && iy >= 0 && ix < this.n && iy < this.n && this.rooms(need)[iy * this.n + ix] >= (need & 3);
  }

  clear(ax, ay, bx, by, need = 1) {
    const d = Math.hypot(bx - ax, by - ay),
      steps = Math.ceil(d / (CELL * 0.5)),
      n = this.n,
      room = this.rooms(need),
      wide = need & 3;
    const far = this.openness(room, wide),
      per = steps ? d / steps : 0;
    let px = -1,
      py = -1;
    for (let i = 0; i <= steps; ) {
      const t = steps ? i / steps : 0,
        ix = Math.round((ax + (bx - ax) * t) / CELL),
        iy = Math.round((ay + (by - ay) * t) / CELL);
      if (!(ix >= 0 && iy >= 0 && ix < n && iy < n && room[iy * n + ix] >= wide)) return false;
      if (px >= 0 && ix !== px && iy !== py && (room[py * n + ix] < wide || room[iy * n + px] < wide)) return false;
      const r = far[iy * n + ix],
        k = r > 2 && per > 0 ? Math.floor(((r - 2.01) * CELL) / per) : 0;
      if (k > 1) {
        i += k;
        px = -1;
      } else {
        i++;
        px = ix;
        py = iy;
      }
    }
    return true;
  }

  openness(room, wide) {
    let byWide = this.openOf.get(room);
    if (!byWide) this.openOf.set(room, (byWide = []));
    if (byWide[wide]) return byWide[wide];
    const n = this.n,
      d = (byWide[wide] = new Uint8Array(n * n));
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        if (room[i] < wide) continue;
        let m = x > 0 ? d[i - 1] : 0;
        if (y > 0) {
          const a = x > 0 ? d[i - n - 1] : 0,
            b = d[i - n],
            c = x < n - 1 ? d[i - n + 1] : 0;
          if (a < m) m = a;
          if (b < m) m = b;
          if (c < m) m = c;
        } else m = 0;
        d[i] = m + 1 < OPEN_CAP ? m + 1 : OPEN_CAP;
      }
    for (let y = n - 1; y >= 0; y--)
      for (let x = n - 1; x >= 0; x--) {
        const i = y * n + x;
        if (!d[i]) continue;
        let m = x < n - 1 ? d[i + 1] : 0;
        if (y < n - 1) {
          const a = x > 0 ? d[i + n - 1] : 0,
            b = d[i + n],
            c = x < n - 1 ? d[i + n + 1] : 0;
          if (a < m) m = a;
          if (b < m) m = b;
          if (c < m) m = c;
        } else m = 0;
        if (m + 1 < d[i]) d[i] = m + 1;
      }
    return d;
  }

  nearestOpen(x, y, need = 1, taken = null) {
    const n = this.n,
      cx = Math.round(x / CELL),
      cy = Math.round(y / CELL),
      room = this.rooms(need),
      wide = need & 3;
    for (let r = 0; r < 40; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r, edge = dy === -r || dy === r; dx <= r; dx = edge || dx === r ? dx + 1 : r) {
          const ix = cx + dx,
            iy = cy + dy;
          if (ix >= 0 && iy >= 0 && ix < n && iy < n && room[iy * n + ix] >= wide && !(taken && taken.has(iy * n + ix)))
            return { x: ix * CELL, y: iy * CELL };
        }
    return null;
  }

  nearestFree(u, need = 1) {
    const n = this.n,
      taken = new Set();
    for (const v of this.units)
      if (v !== u && !v.dead && !v.structure && !v.inside && !v.flies) {
        const ix = Math.round(v.x / CELL),
          iy = Math.round(v.y / CELL);
        if (Math.abs(v.x - ix * CELL) < 1 && Math.abs(v.y - iy * CELL) < 1) taken.add(iy * n + ix);
      }
    return this.nearestOpen(u.x, u.y, need, taken) || this.nearestOpen(u.x, u.y, need) || (need > 1 ? this.nearestFree(u) : null);
  }

  route(ax, ay, bx, by, need = 1, opt = null) {
    const d = this.routeDanger && !(opt && opt.danger) ? { ...opt, danger: this.routeDanger } : opt;
    return this.paths.route(ax, ay, bx, by, this.maskOf(need), (d && d.clearance) || 0, d);
  }

  // route() !== null, for a caller that only asks whether there is a way
  reaches(ax, ay, bx, by, need = 1) {
    return this.paths.reaches(ax, ay, bx, by, this.maskOf(need), this.routeDanger ? { danger: this.routeDanger } : null);
  }

  moveGoal(from, x, y, need = 1) {
    return this.paths.zoneGoal(from.x, from.y, x, y, this.maskOf(need));
  }

  moveStart(lead, cx, cy, need, radius) {
    const P = this.paths,
      mask = this.maskOf(need),
      cell = v => Math.trunc((v + CELL / 2) / CELL);
    P.sync();
    P.mask = mask;
    const zl = P.zoneAt(cell(lead.x), cell(lead.y), mask);
    if (zl < 0 || P.zoneAt(cell(cx), cell(cy), mask) !== zl) return { x: lead.x, y: lead.y };
    const c = { x: cx, y: cy };
    if (P.line({ x: lead.x, y: lead.y }, c)) return c;
    const way = this.route(lead.x, lead.y, cx, cy, need, { clearance: radius });
    if (!way) return { x: lead.x, y: lead.y };
    let L = 0,
      px = lead.x,
      py = lead.y;
    for (const p of way) {
      L += Math.hypot(p.x - px, p.y - py);
      px = p.x;
      py = p.y;
    }
    return L <= Math.hypot(cx - lead.x, cy - lead.y) * 1.9 ? c : { x: lead.x, y: lead.y };
  }

  moveWidth(q, team) {
    let lo = Infinity,
      hi = -Infinity;
    const k = q.spread || 1;
    for (const u of q.members) {
      if (u.dead || u.inside || u.flies) continue;
      let side, half;
      if (team) {
        if (!u.slot) continue;
        side = u.slot.y;
        half = u.halfW ?? soldierExtent(u, 'Y');
      } else {
        side = u.off ? u.off.y * k : 0;
        half = u.type.num('Custom_Hard_YExtent', 0) || u.body || 10;
      }
      if (side - half < lo) lo = side - half;
      if (side + half > hi) hi = side + half;
    }
    return hi > lo ? hi - lo : 0;
  }

  moveFailed(q, x, y, facing, exact = false) {
    q.moveFailAt = this.time;
    q.moveTry = { x, y, facing, exact, at: this.time + 2 };
    this.moveTries.add(q);
    if (q.box) {
      q.box.path.length = 0;
      q.box.speed = 0;
    }
    for (const u of q.members) if (!u.flies) u.path = [];
    return true;
  }

  retryMoves() {
    for (const q of this.moveTries) {
      const t = q.moveTry;
      if (!t || q.dead || q.foe || !q.members.length || (q.box && q.box.path.length) || q.members.some(u => u.path.length)) {
        q.moveTry = null;
        this.moveTries.delete(q);
        continue;
      }
      if (this.time < t.at) continue;
      q.moveTry = null;
      this.moveTries.delete(q);
      this.order(q, t.x, t.y, t.facing, t.exact);
    }
  }

  stamp(u) {
    const t = u.type;
    if (/\b(WALL|LAND_OBSTACLE)\b/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior')) && u.inst && u.inst.model) {
      const fp = (u.footprint = []),
        proxy = obstacleProxy(t),
        at = { type: t, pos: [u.x, u.y, u.z], rot: [0, 0, u.heading / DEG], scale: 1 };
      if (proxy && landModelName(proxy, this.map) && (!hasObstacleSize(proxy) || proxy.bool('Fine_Tune_Occupied_Passability', true))) {
        loadALO(landModelName(proxy, this.map))
          .catch(() => null)
          .then(box => {
            if (u.dead || u.gone || u.footprint !== fp) return;
            this.blockObstacle(at, u.inst.model, fp, box);
            if (fp.length) this.reroute(fp);
          });
        this.resurface(u);
        return;
      }
      this.blockObstacle(at, u.inst.model, fp);
    } else u.footprint = [];
    this.resurface(u);
    if (u.footprint.length) this.reroute(u.footprint);
  }

  occupy(owner, cells, bits) {
    for (const i of cells) {
      let list = this.occ.get(i);
      if (!list) this.occ.set(i, (list = []));
      list.push(owner, bits);
      this.reKind(i);
    }
  }
  vacate(owner) {
    if (!owner || !owner.length) return;
    for (const i of owner) {
      const list = this.occ.get(i);
      if (!list) continue;
      for (let k = list.length - 2; k >= 0; k -= 2) if (list[k] === owner) list.splice(k, 2);
      if (!list.length) this.occ.delete(i);
      this.reKind(i);
    }
    this.groundChanged(owner);
  }
  reKind(i) {
    let k = this.baseKind[i];
    const list = this.occ.get(i);
    if (list) for (let j = 1; j < list.length; j += 2) k |= list[j];
    this.kind[i] = k & ~TERRAIN.CLEAR || k;
  }

  shieldCover(u, on) {
    const d = u.dome;
    if (!d || !!d.cover === !!on) return;
    if (!on) {
      const cells = d.cover;
      d.cover = null;
      this.vacate(cells);
      return;
    }
    const bits = passBits(u.type.str('SecondaryOccupationPassability')),
      cells = (d.cover = []);
    if (!bits) return;
    const n = this.n,
      r = d.r,
      x0 = Math.max(0, Math.ceil((u.x - r) / CELL)),
      x1 = Math.min(n - 1, Math.floor((u.x + r) / CELL)),
      y0 = Math.max(0, Math.ceil((u.y - r) / CELL)),
      y1 = Math.min(n - 1, Math.floor((u.y + r) / CELL));
    for (let iy = y0; iy <= y1; iy++)
      for (let ix = x0; ix <= x1; ix++) if ((ix * CELL - u.x) ** 2 + (iy * CELL - u.y) ** 2 <= r * r) cells.push(iy * n + ix);
    this.occupy(cells, cells, bits);
    if (cells.length) this.groundChanged(cells);
  }

  resurface(u) {
    const t = u.type,
      layer = t.num('Terrain_Texture_Modifier_Material', -1);
    if (layer < 0 || !t.bool('Terrain_Texture_Modifier_Square', false)) return;
    if (!/\bTERRAIN_TEXTURE_MODIFICATION\b/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior'))) return;
    const C = u.inst && u.inst.model ? collisionOf(u.inst.model) : null,
      B = C ? C.box : null,
      s = t.num('Scale_Factor', 1),
      w = t.num('Obstacle_Width', 0) || (B ? B[4] - B[1] : 2) * s,
      h = t.num('Obstacle_Height', 0) || (B ? B[3] - B[0] : 2) * s,
      ox = t.num('Obstacle_X_Offset', 0) || -w / 2,
      oy = t.num('Obstacle_Y_Offset', 0) || -h / 2,
      cells = new Set();
    this.resurfaceRect(cells, u.x, u.y, u.heading, ox - 40, oy - 40, w + 80, h + 80);
    const join = t.num('Terrain_Texture_Modifier_Join_Distance', 0);
    if (join > 0)
      for (const o of this.units) {
        if (o.dead || !o.structure || o.type.num('Terrain_Texture_Modifier_Material', -1) !== layer) continue;
        if (!/\bTERRAIN_TEXTURE_MODIFICATION\b/i.test(o.type.str('LandBehavior') + ' ' + o.type.str('Behavior'))) continue;
        const dx = o.x - u.x,
          dy = o.y - u.y;
        if (dx * dx + dy * dy > join * join) continue;
        const a = Math.max(60, Math.abs(dx)),
          b = Math.max(60, Math.abs(dy));
        this.resurfaceRect(cells, u.x + dx / 2, u.y + dy / 2, 0, -a / 2, -b / 2, a, b);
      }
    if (cells.size) paveTerrain(this.terrain, cells, layer);
  }

  resurfaceRect(cells, cx, cy, angle, x0, y0, w, h) {
    const T = this.terrain,
      n = this.n,
      H = T.heights,
      odds = Math.round(db.constants.num('Terrain_Resurface_Rand', 2)),
      flat = 1 - db.constants.num('Terrain_Resurface_Tolerance', 0.03),
      c = Math.cos(angle),
      sn = Math.sin(angle);
    let seed = (Math.imul(Math.round(cx), 73856093) ^ Math.imul(Math.round(cy), 19349663)) >>> 0;
    for (let fx = 0; fx <= w; fx += 10)
      for (let fy = 0; fy <= h; fy += 10) {
        seed = (Math.imul(seed, 0x41c64e6d) + 0xbdf) >>> 0;
        if (odds <= 1 || ((seed >>> 10) & 0x7fff) % odds === 0) continue;
        const lx = fx + x0,
          ly = fy + y0,
          ix = Math.min(n - 1, Math.max(0, Math.floor((lx * c - ly * sn + cx) / CELL))),
          iy = Math.min(n - 1, Math.max(0, Math.floor((ly * c + lx * sn + cy) / CELL))),
          i = iy * n + ix;
        if (cells.has(i)) continue;
        const gx = (H[iy * n + Math.max(0, ix - 1)] - H[iy * n + Math.min(n - 1, ix + 1)]) / (2 * CELL),
          gy = (H[Math.max(0, iy - 1) * n + ix] - H[Math.min(n - 1, iy + 1) * n + ix]) / (2 * CELL);
        if (1 / Math.sqrt(gx * gx + gy * gy + 1) >= flat) cells.add(i);
      }
  }

  blockObstacle(o, model, cells = null, boxModel = null) {
    const t = o.type,
      n = this.n,
      T = this.terrain,
      own = cells || [],
      src = obstacleProxy(t) || t,
      scale = src.num('Scale_Factor', 1) * (o.scale || 1),
      shown = m => m.bbox && !m.hidden && !/SHADOW|_ALT[1-9]/i.test(m.name),
      boxOf = mdl => {
        let x0 = Infinity,
          y0 = Infinity,
          z0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity,
          z1 = -Infinity;
        for (const m of mdl ? mdl.meshes : [])
          if (shown(m)) {
            x0 = Math.min(x0, m.bbox[0]);
            y0 = Math.min(y0, m.bbox[1]);
            z0 = Math.min(z0, m.bbox[2]);
            x1 = Math.max(x1, m.bbox[3]);
            y1 = Math.max(y1, m.bbox[4]);
            z1 = Math.max(z1, m.bbox[5]);
          }
        return Number.isFinite(x0) ? [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2] : null;
      },
      box = boxOf(src === t ? model : boxModel || model);
    const w = src.num('Obstacle_Width', 0) || (box ? box[0] * 2 * scale : 0),
      d = src.num('Obstacle_Height', 0) || (box ? box[1] * 2 * scale : 0);
    if (!(w > 0 && d > 0)) return 0;
    const ox = src.num('Obstacle_X_Offset', 0) || -w / 2,
      oy = src.num('Obstacle_Y_Offset', 0) || -d / 2,
      half = (box ? box[2] : 0) * scale,
      bits = passBits(t.str('OverridePassability')) || TERRAIN.OBSTACLE,
      fineModel = src === t ? model : boxModel,
      tune = src.bool('Fine_Tune_Occupied_Passability', true),
      fine = tune ? collisionOf(fineModel) : null;
    // A fine-tuned obstacle occupies only cells hit by a collision mesh.
    if (tune && fineModel && !fine) return 0;
    const a = ((o.rot[2] || 0) * Math.PI) / 180 + FACING,
      c = Math.cos(a),
      sn = Math.sin(a),
      water = T.water && T.water.on ? T.water.level : -Infinity,
      seen = new Set(own),
      added = [];
    let top = 0,
      depth = 0;
    if (fine) {
      top = fine.box[5] + 1;
      depth = top - fine.box[2] + 1;
    }
    // Samples every 10 units from the box edge. A side thinner than one step gets its one sample on its middle line
    // instead of the edge: the edge sample of a thin, fine-tuned slab (Kessel's prison doors, UMP_Moving_Door, are
    // about 5.5 deep) misses the collision mesh, so the closed door would hold no cells and units would walk through.
    const s0 = w < 10 ? w / 2 : 0,
      q0 = d < 10 ? d / 2 : 0;
    for (let s = s0; s < w; s += 10)
      for (let q = q0; q < d; q += 10) {
        const lx = s + ox,
          ly = q + oy,
          x = o.pos[0] + c * lx - sn * ly,
          y = o.pos[1] + sn * lx + c * ly,
          ix = Math.trunc((x + CELL / 2) / CELL),
          iy = Math.trunc((y + CELL / 2) / CELL);
        if (ix < 0 || iy < 0 || ix >= n || iy >= n) continue;
        const k = iy * n + ix;
        if (seen.has(k)) continue;
        if (this.wet[k] && water + 5 > T.heights[k] + half) continue;
        if (fine && meshHit(fine, lx / scale, ly / scale, top, 0, 0, -depth) < 0) continue;
        seen.add(k);
        added.push(k);
      }
    if (!added.length) return 0;
    for (const k of added) own.push(k);
    this.occupy(own, added, bits);
    this.groundChanged(added);
    return added.length;
  }
  async blockWreck(u, t) {
    const n = this.n,
      before = this.groundVer,
      cells = [];
    if (/LAND_OBSTACLE/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior'))) {
      const model = await loadALO(landModelName(t, this.map)).catch(() => null);
      if (u.gone) return;
      this.blockObstacle({ type: t, pos: [u.x, u.y, u.z], rot: [0, 0, u.heading / DEG], scale: 1 }, model, cells);
    } else {
      const s = t.num('Scale_Factor', 1) || 1,
        hx = t.num('Custom_Hard_XExtent', 0) * s,
        hy = t.num('Custom_Hard_YExtent', 0) * s;
      if (!(hx > 0 && hy > 0)) return;
      const ox = t.num('Custom_Hard_XExtent_Offset', 0) * s,
        oy = t.num('Custom_Hard_YExtent_Offset', 0) * s,
        c = Math.cos(u.heading),
        sn = Math.sin(u.heading);
      const cx = u.x + c * ox - sn * oy,
        cy = u.y + sn * ox + c * oy,
        step = CELL / 2;
      for (let lx = -hx; lx <= hx + 1e-6; lx += step)
        for (let ly = -hy; ly <= hy + 1e-6; ly += step) {
          const ix = Math.round((cx + c * lx - sn * ly) / CELL),
            iy = Math.round((cy + sn * lx + c * ly) / CELL),
            k = iy * n + ix;
          if (ix >= 0 && iy >= 0 && ix < n && iy < n && this.open[k]) {
            this.open[k] = 0;
            cells.push(k);
          }
        }
      if (cells.length) this.groundChanged(cells);
      u.footOpen = true;
    }
    u.footprint = cells;
    if (this.groundVer !== before) this.reroute(cells);
  }

  unstamp(u) {
    if (u.dome) this.shieldCover(u, false);
    const fp = u.footprint;
    if (u.footOpen) {
      for (const i of fp || []) this.open[i] = 1;
      this.groundChanged(fp);
    } else this.vacate(fp);
    u.footprint = null;
    u.footOpen = false;
  }

  groundChanged(cells = null) {
    this.groundVer++;
    if (this.roomDirty) return;
    if (!cells || !cells.length) {
      this.roomDirty = true;
      this.dirtyCells = null;
      return;
    }
    const d = (this.dirtyCells ||= []);
    for (const k of cells) d.push(k);
  }

  mendGround(cells) {
    const n = this.n,
      o = this.open,
      kind = this.kind;
    let x0 = n,
      y0 = n,
      x1 = -1,
      y1 = -1;
    for (const k of cells) {
      const x = k % n,
        y = (k / n) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    if (x1 < 0) return;
    const ax = Math.max(0, x0 - 2),
      ay = Math.max(0, y0 - 2),
      bx = Math.min(n - 1, x1 + 2),
      by = Math.min(n - 1, y1 + 2);
    const R = OPEN_CAP + 2,
      oxa = Math.max(0, x0 - R),
      oya = Math.max(0, y0 - R),
      oxb = Math.min(n - 1, x1 + R),
      oyb = Math.min(n - 1, y1 + R);
    for (const [mask, room] of this.roomOf) {
      for (let y = ay; y <= by; y++)
        for (let x = ax; x <= bx; x++) {
          const i = y * n + x;
          room[i] = o[i] && kind[i] && !(kind[i] & ~mask) ? 3 : 0;
        }
      for (let level = 1; level <= 2; level++)
        for (let y = ay; y <= by; y++)
          for (let x = ax; x <= bx; x++) {
            const i = y * n + x;
            if (room[i] !== 3) continue;
            let near = false;
            for (let dy = -1; dy <= 1 && !near; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const X = x + dx,
                  Y = y + dy;
                if (X < 0 || Y < 0 || X >= n || Y >= n) continue;
                if (room[Y * n + X] === level - 1) {
                  near = true;
                  break;
                }
              }
            if (near) room[i] = level;
          }
      const byWide = this.openOf.get(room);
      if (byWide)
        for (let wide = 0; wide < byWide.length; wide++) {
          const d = byWide[wide];
          if (!d) continue;
          for (let y = oya; y <= oyb; y++)
            for (let x = oxa; x <= oxb; x++) {
              const i = y * n + x;
              if (room[i] < wide) {
                d[i] = 0;
                continue;
              }
              let m = x > 0 ? d[i - 1] : 0;
              if (y > 0) {
                const a = x > 0 ? d[i - n - 1] : 0,
                  b = d[i - n],
                  c = x < n - 1 ? d[i - n + 1] : 0;
                if (a < m) m = a;
                if (b < m) m = b;
                if (c < m) m = c;
              } else m = 0;
              d[i] = m + 1 < OPEN_CAP ? m + 1 : OPEN_CAP;
            }
          for (let y = oyb; y >= oya; y--)
            for (let x = oxb; x >= oxa; x--) {
              const i = y * n + x;
              if (!d[i]) continue;
              let m = x < n - 1 ? d[i + 1] : 0;
              if (y < n - 1) {
                const a = x > 0 ? d[i + n - 1] : 0,
                  b = d[i + n],
                  c = x < n - 1 ? d[i + n + 1] : 0;
                if (a < m) m = a;
                if (b < m) m = b;
                if (c < m) m = c;
              } else m = 0;
              if (m + 1 < d[i]) d[i] = m + 1;
            }
        }
    }
  }
  reroute(cells = null) {
    const area = cells && cells.length ? this.areaOf(cells) : null,
      later = (this.toRepath ||= new Set());
    for (const u of this.units) {
      if (u.dead || u.structure || u.flies) continue;
      // a vehicle is moved off by its own size, so one whose body a new structure covers does not stay inside it
      // only because its centre is still on open ground or just outside the structure's cells
      const size = area ? Math.hypot(hardExtent(u, 'X'), hardExtent(u, 'Y')) : 0;
      if ((!area || this.inArea(area, u.x, u.y, size)) && !this.isOpen(u.x, u.y, u.need || 1)) {
        const o = this.nearestFree(u, u.need || 1);
        if (o) {
          u.x = o.x;
          u.y = o.y;
        }
      }
      if (u.path.length && u.path[0] === u.slotPt) continue;
      if (u.path.length && (!area || this.crossesArea(area, u.x, u.y, u.path))) {
        if (area) later.add(u);
        else this.repath(u);
      }
    }
    for (const q of this.squads) {
      const box = q.box;
      if (!box || q.ext || !box.path.length) continue;
      if (area && !this.crossesArea(area, box.x, box.y, box.path)) continue;
      if (area) later.add(q);
      else this.repath(q);
    }
  }

  repath(e) {
    if (e.members) {
      const q = e,
        box = q.box;
      if (!box || q.ext || !box.path.length || !q.members.length) return;
      const need = Math.max(...q.members.map(u => u.need || 1)),
        goal = box.path[box.path.length - 1],
        lead = q.members.find(u => !u.dead && !u.inside) || q.members[0],
        wide = this.moveWidth(q, true);
      const o = this.moveGoal(lead, goal.x, goal.y, need),
        way = o && this.route(box.x, box.y, o.x, o.y, need, { clearance: wide });
      if (!way) {
        this.moveFailed(q, goal.x, goal.y, box.face);
        return;
      }
      box.path = way;
      box.sides = this.sideShifts(q, box, box, way);
      box.along = 0;
      return;
    }
    const u = e;
    if (u.dead || !u.path.length || u.path[0] === u.slotPt) return;
    const goal = u.path[u.path.length - 1],
      o = this.isOpen(goal.x, goal.y) ? goal : this.nearestOpen(goal.x, goal.y);
    u.path = (o && this.route(u.x, u.y, o.x, o.y, u.need)) || [];
  }

  repathSome() {
    const later = this.toRepath;
    if (!later || !later.size) return;
    let n = REPATH_PER_STEP;
    for (const e of later) {
      later.delete(e);
      this.repath(e);
      if (--n <= 0) break;
    }
  }

  areaOf(cells) {
    const n = this.n;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const k of cells) {
      const x = (k % n) * CELL,
        y = ((k / n) | 0) * CELL;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return { x0: x0 - CELL, y0: y0 - CELL, x1: x1 + CELL, y1: y1 + CELL };
  }
  inArea(a, x, y, margin = 0) {
    return x >= a.x0 - margin && x <= a.x1 + margin && y >= a.y0 - margin && y <= a.y1 + margin;
  }
  crossesArea(a, x, y, path) {
    let px = x,
      py = y;
    for (const p of path) {
      const dx = p.x - px,
        dy = p.y - py;
      let t0 = 0,
        t1 = 1,
        ok = true;
      for (const [d, lo, hi, o] of [
        [dx, a.x0, a.x1, px],
        [dy, a.y0, a.y1, py]
      ]) {
        if (Math.abs(d) < 1e-9) {
          if (o < lo || o > hi) {
            ok = false;
            break;
          }
          continue;
        }
        let ta = (lo - o) / d,
          tb = (hi - o) / d;
        if (ta > tb) {
          const t = ta;
          ta = tb;
          tb = t;
        }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
      px = p.x;
      py = p.y;
    }
    return false;
  }

  addPoint(object, side = -1, type = object.type) {
    return this.loadPointModel(object, this.createPoint(object, side, type));
  }

  createPoint(object, side, type) {
    const point = {
      type,
      x: object.pos[0],
      y: object.pos[1],
      z: object.pos[2],
      side,
      taker: -1,
      progress: 0,
      reinforce: type.behaviors().has('REINFORCEMENT_POINT') || /REINFORCEMENT_POINT/i.test(type.name),
      radius: type.num('Capture_Point_Radius', 100),
      seconds: type.num('Capture_Point_Transition_Time_Seconds', 10),
      enable: type.num('Reinforcement_Enabling_Radius', 250),
      cap: type.num('Additional_Population_Capacity', 0),
      hostile: false,
      inst: null
    };
    this.points.push(point);
    return point;
  }

  async loadPointModel(object, point) {
    const type = point.type;
    const model = await loadModel(landModelName(type, this.map), { teamColor: NEUTRAL }).catch(() => null);
    if (!model) return point;
    point.paint = [];
    model.root.traverse(node => {
      const material = node.isMesh && node.material;
      if (!material || !material.uniforms || !material.uniforms.colorization || !material.defines || !material.defines.COLORIZE) return;
      // (its side's colour is its own; the map's lights, fog and shadows stay the ones everything is drawn with)
      const copy = material.clone();
      copy.uniforms = { ...material.uniforms, colorization: { value: material.uniforms.colorization.value.clone() } };
      node.material = copy;
      point.paint.push(copy);
    });
    const group = new THREE.Group();
    group.add(model.root);
    group.position.set(object.pos[0], object.pos[1], object.pos[2]);
    placeRotation(group, object.rot);
    group.scale.setScalar(type.num('Scale_Factor', 1) * (object.scale || 1));
    this.scene.add(group);
    point.inst = model;
    point.holder = group;
    this.showOwner(point);
    return point;
  }

  paintPoint(pt) {
    if (!pt.inst) return;
    const col = side => (side >= 0 && this.colors[side]) || NEUTRAL,
      k = pt.taker !== -1 ? Math.min(1, pt.progress) : 0;
    const c = _paint.copy(col(pt.side)).lerp(col(pt.taker), k);
    for (const m of pt.paint || []) m.uniforms.colorization.value.set(c.r, c.g, c.b, 1);
    const taking = pt.taker >= 0 ? (this.factions[pt.taker] || '').toUpperCase() : '';
    if (taking !== (pt.showing || '') || taking) {
      pt.showing = taking;
      for (const [name, node] of pt.inst.meshByName) {
        const m = /^(EMPIRE|REBEL|UNDERWORLD)_SYMBOL/.exec(name);
        if (!m) continue;
        const holder = pt.side >= 0 && m[1] === (this.factions[pt.side] || '').toUpperCase(),
          coming = !!taking && m[1] === taking;
        const on = coming || (holder && !taking),
          bone = pt.inst.bone(name);
        node.visible = on;
        node.userData.hidByBone = false;
        if (bone) {
          bone.visible = on;
          bone.scale.setScalar(coming ? Math.max(0.05, k) : 1);
        }
      }
      pt.inst.syncFromBones();
    }
  }

  showOwner(pt) {
    if (!pt.inst) return;
    const faction = pt.side < 0 ? '' : (this.factions[pt.side] || '').toUpperCase();
    const rows = pt.type.tuples('Faction_Anim_Subindex');
    if (rows.length) {
      for (const [name, node] of pt.inst.meshByName) {
        const m = /^(.+?)_SYMBOL/.exec(name);
        if (!m) continue;
        const on = !!faction && m[1] === faction,
          bone = pt.inst.bone(name);
        node.visible = true;
        node.userData.hidByBone = false;
        if (bone) {
          bone.visible = on;
          bone.userData.baseVis = on;
          bone.userData.animHid = false;
        }
      }
      const row = rows.find(
        r =>
          String(r[0] || '')
            .trim()
            .toUpperCase() === (faction || 'NEUTRAL')
      );
      const sub = row ? parseInt(row[1], 10) : NaN,
        want = (pt.wantAnim = (pt.wantAnim || 0) + 1);
      if (Number.isFinite(sub)) {
        const files = [animOverride(pt.type), landModelName(pt.type, this.map)].filter(Boolean);
        (async () => {
          let a = null;
          for (const f of files) {
            a = await Promise.resolve(loadALA(animName(f, 'IDLE', sub))).catch(() => null);
            if (a) break;
          }
          if (!a || pt.wantAnim !== want) return;
          pt.anim = new AnimState(pt.inst, a, { loop: true });
          pt.anim.step(0);
          pt.inst.syncFromBones();
        })();
      }
      this.paintPoint(pt);
      return;
    }
    for (const [name, node] of pt.inst.meshByName) {
      const m = /^(EMPIRE|REBEL|UNDERWORLD)_SYMBOL/.exec(name);
      const on = m ? m[1] === faction : name === 'LIGHT_NEUTRAL' ? pt.side < 0 : null;
      if (on === null) continue;
      node.visible = on;
      node.userData.hidByBone = false;
      const bone = pt.inst.bone(name);
      if (bone) bone.visible = on;
    }
    pt.inst.syncFromBones();
    this.paintPoint(pt);
  }

  // What a side sees from: each of its units and posts, pings and reveals, as [x, y, range squared, eye height].
  // `all` is set while the whole map is revealed to it.
  sightEyes(side) {
    const eyes = [];
    for (const u of this.units)
      if (!u.dead && this.ally(u.side, side))
        eyes.push([
          u.x,
          u.y,
          ((u.sight ??= u.type.num('Land_FOW_Reveal_Range', 150)) * (u.structure ? 1 : this.sightMod(u))) ** 2,
          u.z + Math.max(8, u.aimZ * 1.5)
        ]);
    for (const p of this.points)
      if (p.side >= 0 && this.ally(p.side, side))
        eyes.push([p.x, p.y, (p.sight ??= p.type.num('Land_FOW_Reveal_Range', 250)) ** 2, p.z + 30]);
    for (const p of this.pings) if (this.ally(p.side, side)) eyes.push([p.x, p.y, p.r ** 2, 1e6]);
    let all = this.revealUntil[side] > this.time;
    for (const r of this.reveals)
      if (this.revealLive(r) && revealApplies(r, side, this.team[side])) {
        if (r.r >= 1e6) all = true;
        else eyes.push([r.x, r.y, r.r * r.r, 1e6]);
      }
    return { eyes, all };
  }

  // The fog the side's player sees, as [x, y, range] circles (null while all is revealed), from where its units
  // stand right now: the ground's fog follows them every frame while what is seen updates on its own cadence.
  fogEyes(side) {
    const { eyes, all } = this.sightEyes(side);
    if (all) return null;
    for (const eye of eyes) eye[2] = Math.sqrt(eye[2]);
    return eyes;
  }

  revealLive(reveal) {
    return reveal.until > this.time && !(reveal.by && (reveal.by.state === 'over' || reveal.by.env !== reveal.env));
  }

  updateSight(side) {
    if (this.reveals.length) this.reveals = this.reveals.filter(reveal => this.revealLive(reveal));
    const { eyes, all } = this.sightEyes(side);
    this.eyes = all ? null : eyes.map(e => [e[0], e[1], Math.sqrt(e[2])]);
    const g = all ? null : (this.viewEyeGrid = gridEyes(this.viewEyeGrid, eyes));
    for (const u of this.units) {
      if (this.ally(u.side, side)) {
        u.seen = true;
        continue;
      }
      let seen = all || !hidesInFog(u.type);
      if (!seen && !u.cloaked && u.spotted) {
        const C = this.fowCell,
          cx = Math.floor(u.x / C),
          cy = Math.floor(u.y / C);
        for (const s of u.spotted)
          if (s.until > this.time && this.ally(s.side, side) && (cx - s.cx) ** 2 + (cy - s.cy) ** 2 <= s.n * s.n) {
            seen = true;
            break;
          }
      }
      if (!seen && !u.cloaked) seen = this.eyesSee(g, u);
      if (!u.cloaked) {
        const C = (this.fowCell ||= db.constants.num('DesiredLandFOWCellSize', 15)),
          cell = Math.floor(u.x / C) * 65536 + Math.floor(u.y / C);
        const l = (u.lastSeen ||= []);
        let e = null;
        for (const x of l)
          if (x.side === side) {
            e = x;
            break;
          }
        if (seen) {
          if (e) {
            e.cell = cell;
            e.at = this.time;
          } else l.push({ side, cell, at: this.time });
        } else if (e && this.time - e.at < (this.fowRegrow ??= db.constants.num('LandFOWRegrowTime', 6)) && e.cell === cell) seen = true;
      }
      if (seen && u.structure) u.everSeen = true;
      u.seen = !!((seen && !u.cloaked) || (u.structure && u.everSeen) || knownFromStart(u.type));
    }
    this.viewSide = side;
    this.markViewCells();
    for (const s of this.shots) s.hidden = this.shotHidden(s);
  }

  markViewCells() {
    const M = this.map,
      C = (this.fowCell ||= db.constants.num('DesiredLandFOWCellSize', 15)),
      x0 = Math.floor(M.playMin[0] / C) - 1,
      y0 = Math.floor(M.playMin[1] / C) - 1,
      w = Math.floor(M.playMax[0] / C) + 2 - x0,
      h = Math.floor(M.playMax[1] / C) + 2 - y0;
    let g = this.viewCells;
    if (!g || g.x0 !== x0 || g.y0 !== y0 || g.w !== w || g.h !== h)
      g = this.viewCells = { x0, y0, w, h, at: new Float64Array(w * h).fill(-Infinity) };
    g.all = !this.eyes;
    if (g.all) return;
    const at = g.at,
      now = this.time;
    const markDisk = (cx, cy, n, r2) => {
      if (!Number.isFinite(r2)) {
        if (r2 > 0) at.fill(now);
        return;
      }
      const i0 = Math.max(-n, -cx),
        i1 = Math.min(n, w - 1 - cx),
        j0 = Math.max(-n, -cy),
        j1 = Math.min(n, h - 1 - cy);
      if (i0 > i1 || j0 > j1) return;
      for (let j = j0; j <= j1; j++) {
        const rem = r2 - j * j;
        if (rem < 0) continue;
        let hw = Math.floor(Math.sqrt(rem));
        while (hw * hw > rem) hw--;
        while ((hw + 1) * (hw + 1) <= rem) hw++;
        const lo = Math.max(i0, -hw),
          hi = Math.min(i1, hw);
        if (lo <= hi) {
          const row = (cy + j) * w + cx;
          for (let i = lo; i <= hi; i++) at[row + i] = now;
        }
      }
    };
    // Units that stand in the same cell see from its middle, so only the one that sees furthest is worked out.
    const eyeMax = (g.eyeMax ||= new Map()),
      eyeIdx = (g.eyeIdx ||= []),
      eyeR = (g.eyeR ||= []);
    eyeMax.clear();
    let eyeCount = 0;
    for (const [x, y, r] of this.eyes) {
      const cx = Math.floor(x / C) - x0,
        cy = Math.floor(y / C) - y0,
        n = Math.ceil(r / C);
      if (cx + n < 0 || cx - n >= w || cy + n < 0 || cy - n >= h) continue;
      if (cx < 0 || cx >= w || cy < 0 || cy >= h) {
        markDisk(cx, cy, n, (r / C + 0.5) ** 2);
        continue;
      }
      const key = cy * w + cx,
        idx = eyeMax.get(key);
      if (idx === undefined) {
        eyeMax.set(key, eyeCount);
        eyeIdx[eyeCount] = key;
        eyeR[eyeCount] = r;
        eyeCount++;
      } else if (r > eyeR[idx]) eyeR[idx] = r;
    }
    for (let e = 0; e < eyeCount; e++) {
      const key = eyeIdx[e],
        r = eyeR[e];
      markDisk(key % w, (key / w) | 0, Math.ceil(r / C), (r / C + 0.5) ** 2);
    }
    const spotMax = (g.spotMax ||= new Map()),
      spotIdx = (g.spotIdx ||= []),
      spotN = (g.spotN ||= []);
    spotMax.clear();
    let spotCount = 0;
    for (const u of this.units)
      if (!u.dead && u.spotted)
        for (const s of u.spotted)
          if (s.until > now && this.ally(s.side, this.viewSide)) {
            const cx = s.cx - x0,
              cy = s.cy - y0;
            if (cx + s.n < 0 || cx - s.n >= w || cy + s.n < 0 || cy - s.n >= h) continue;
            if (cx < 0 || cx >= w || cy < 0 || cy >= h) {
              markDisk(cx, cy, s.n, s.n * s.n);
              continue;
            }
            const key = cy * w + cx,
              idx = spotMax.get(key);
            if (idx === undefined) {
              spotMax.set(key, spotCount);
              spotIdx[spotCount] = key;
              spotN[spotCount] = s.n;
              spotCount++;
            } else if (s.n > spotN[idx]) spotN[idx] = s.n;
          }
    for (let e = 0; e < spotCount; e++) {
      const key = spotIdx[e],
        n = spotN[e];
      markDisk(key % w, (key / w) | 0, n, n * n);
    }
  }

  viewFogged(x, y) {
    const g = this.viewCells;
    if (this.viewSide === undefined || !g || g.all) return false;
    const cx = Math.floor(x / this.fowCell) - g.x0,
      cy = Math.floor(y / this.fowCell) - g.y0;
    if (cx < 0 || cy < 0 || cx >= g.w || cy >= g.h) return true;
    return this.time - g.at[cy * g.w + cx] >= (this.fowRegrow ??= db.constants.num('LandFOWRegrowTime', 6));
  }

  shotHidden(s) {
    if (s.scriptHidden) return true;
    const P = s.w.proj;
    if (this.viewSide === undefined || !P) return false;
    const b = (P._landFog ??= new Set([...P.list('Behavior'), ...P.list('LandBehavior')].map(x => x.toUpperCase())));
    if (!b.has('HIDE_WHEN_FOGGED')) return false;
    if (s.from && this.ally(s.from.side, this.viewSide) && b.has('REVEAL')) return false;
    return this.viewFogged(s.x, s.y);
  }

  firedOn(u, t) {
    if (t.side < 0 || this.ally(t.side, u.side)) return;
    const until = this.time + db.constants.num('LandFOWRegrowTime', 6),
      C = (this.fowCell ||= db.constants.num('DesiredLandFOWCellSize', 15));
    const cx = Math.floor(u.x / C),
      cy = Math.floor(u.y / C),
      n = Math.floor((u.inst && u.inst.radius ? u.inst.radius * (u.holder ? u.holder.scale.x : 1) : 10) / C + 0.5);
    const list = (u.spotted ||= []);
    for (const s of list)
      if (s.side === t.side) {
        s.cx = cx;
        s.cy = cy;
        s.n = n;
        s.until = until;
        return;
      }
    list.push({ side: t.side, cx, cy, n, until });
  }

  sightLine(ex, ey, ez, u) {
    const tz = u.z + Math.max(8, (u.aimZ || 8) * 1.2),
      d = Math.hypot(u.x - ex, u.y - ey);
    if (d < 60 || ez > 1e5) return true;
    const steps = Math.min(8, Math.ceil(d / 45));
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      if (heightAt(this.terrain, ex + (u.x - ex) * k, ey + (u.y - ey) * k) > ez + (tz - ez) * k + 4) return false;
    }
    return true;
  }

  battleModifiers(side, field) {
    const out = [],
      seen = new Set();
    const visit = (t, owner, lost = false) => {
      if (!t || !t.sub) return;
      for (const node of t.sub('Abilities').flatMap(a => a.all('Battlefield_Modifier_Ability'))) {
        if (!node.val(field).trim() || /^(no|false)$/i.test(node.val('Initially_Enabled').trim())) continue;
        const style = node.val('Activation_Style').trim().toUpperCase();
        if (style === 'SPACE_AUTOMATIC' || (this.campaign && style === 'SKIRMISH_AUTOMATIC')) continue;
        if (/^(yes|true)$/i.test(node.val('Reverse_Application_Logic').trim()) !== lost) continue;
        if (owner !== side && !(this.ally(owner, side) && /^(yes|true)$/i.test(node.val('Apply_To_All_Allies').trim()))) continue;
        const key = owner + ':' + t.name + ':' + (node.attrs.Name || '');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key: t.name + ':' + (node.attrs.Name || ''), value: node.num(field, 1) });
      }
    };
    for (let s = 0; s < this.factions.length; s++) for (const name of this.owned[s] || []) visit(db.type(name), s);
    for (const q of this.squads) if (q.side >= 0 && q.side < this.factions.length && q.members.length) visit(q.type, q.side);
    for (const key of this.lostSources) {
      const [s, name] = key.split('|'),
        owner = +s,
        t = db.type(name);
      if (t && !this.squads.some(q => q.side === owner && q.type === t && q.members.some(u => !u.dead))) visit(t, owner, true);
    }
    return out;
  }
  reinforcementHold(side) {
    if (this.campaign) return 0;
    const base = Math.max(0, Math.round(db.constants.num('Skirmish_Reinforcement_Delay_Frames', 0)));
    let frames = base;
    for (const m of this.battleModifiers(side, 'Reinforcement_Time_Multiplier')) frames += Math.round(base * m.value) - base;
    return Math.max(0, frames) / 30;
  }
  deployInterval(side) {
    const best = new Map();
    for (const m of this.battleModifiers(side, 'Reinforcement_Deploy_Time_Multiplier')) {
      const v = m.value - 1;
      if (!best.has(m.key) || v > best.get(m.key)) best.set(m.key, v);
    }
    let sum = 0;
    for (const v of best.values()) sum += v;
    return 2 * (1 + Math.max(-0.99, sum));
  }
  alwaysSide(t) {
    const c = this.campaignSides;
    if (!c) return undefined;
    if (t.bool('Always_Side_With_Defender')) return c.defender;
    if (t.bool('Always_Side_With_Invader')) return c.attacker;
    return undefined;
  }
  // with side given, what the unit costs that side: nothing when the side has the population cheat on
  popOf(t, side) {
    if (this.shooter) return this.shooter.sizeOf(t);
    return side !== undefined && battlePopulationLifted(this, side) ? 0 : landPop(t);
  }
  popCap(side) {
    if (this.shooter) return this.shooter.fieldCap(side);
    if (battlePopulationLifted(this, side)) return UNLIMITED_POPULATION;
    if (this.popOverride) return this.popOverride;
    if (this.campaign && side !== this.campaignAttacker) return db.constants.num('Max_Ground_Forces_On_Planet', 10);
    if (this.campaign) {
      const base = db.faction(this.factions[side])?.num('Base_Population_Capacity', 0) || 0;
      let capacity = this.points.reduce((n, p) => n + (p.side === side ? p.cap : 0), base);
      for (const u of this.units) if (!u.dead && u.side === side) capacity += u.type.num('Additional_Population_Capacity', 0);
      return Math.min(db.constants.num('Max_Ground_Forces_On_Planet', 10), capacity);
    }
    // Skirmish: the faction's base capacity plus Additional_Population_Capacity of everything the side and its
    // allies own (points, structures, units), as the engine counts it; mods put it on structures, not only points.
    const memo = (this.capMemo ||= { t: -1, by: [] });
    if (memo.t !== this.time) {
      memo.t = this.time;
      memo.by = [];
    }
    if (memo.by[side] !== undefined) return memo.by[side];
    let capacity = db.faction(this.factions[side])?.num('Base_Population_Capacity', 0) || 0;
    for (const p of this.points) if (p.side >= 0 && this.ally(p.side, side)) capacity += p.cap;
    for (const u of this.units)
      if (!u.dead && u.side >= 0 && this.ally(u.side, side)) capacity += u.type.num('Additional_Population_Capacity', 0);
    return (memo.by[side] = Math.min(this.popLimits[side] ?? 10, capacity));
  }
  popUsed(side) {
    if (this.shooter) return this.shooter.popUsed(side);
    if (battlePopulationLifted(this, side)) return 0;
    let total = 0;
    for (const squad of this.squads) {
      if (squad.side !== side || squad.structure || squad.native || this.uncountedCompanies.has(squad.company)) continue;
      if (squad.arriving) {
        total += landPop(squad.type);
        continue;
      }
      for (const member of squad.members) if (!member.dead) total += memberPopShare(squad.type, member.type);
    }
    const whole = Math.floor(total);
    return total - whole > db.constants.num('Allow_Reinforcement_Percentage_Normalized', 0) ? whole + 1 : whole;
  }
  popPlanned(side) {
    let n = this.popUsed(side) + this.ready[side].reduce((a, t) => a + this.popOf(t, side), 0);
    for (const q of this.queues[side] ? this.queues[side].units : []) n += this.popOf(q.type, side);
    return n;
  }

  cantReinforce(side, typeName, x, y, extraPop = 0) {
    return this.cantReinforceAnywhere(side, typeName, extraPop) || this.cantReinforceAt(side, x, y);
  }

  // The reasons that hold for the whole map. Counting the population walks every squad, so a search over many spots
  // asks this once and cantReinforceAt for each spot.
  cantReinforceAnywhere(side, typeName, extraPop = 0) {
    if (this.planetary?.cutOff(side)) return 'Orbit lost. Reinforcements cannot land.';
    const t = db.type(typeName);
    if (!t) return 'Unknown unit';
    if (this.popUsed(side) + extraPop + this.popOf(t, side) > this.popCap(side) && !this.shooter?.passesFieldCap(t))
      return this.shooter ? 'Too many units on the field' : 'Population limit reached - hold more reinforcement points';
    return null;
  }

  cantReinforceAt(side, x, y) {
    if (!this.reinforcementPointAt(side, x, y) && !this.shooter?.nearHome(side, x, y))
      return 'Not near a reinforcement point you hold';
    if (!this.nearestOpen(x, y)) return 'No room there';
    if (this.reinforcementBlocked(side, x, y)) return 'Too close to the enemy base';
    return null;
  }

  reinforcementPointAt(side, x, y) {
    return this.points.find(
      point => point.reinforce && point.side >= 0 && this.ally(point.side, side) && Math.hypot(point.x - x, point.y - y) <= point.enable
    );
  }

  reinforcementBlocked(side, x, y) {
    return this.units.some(
      unit =>
        unit.structure &&
        !unit.dead &&
        unit.noReinforce > 0 &&
        !this.ally(unit.side, side) &&
        Math.hypot(unit.x - x, unit.y - y) <= unit.noReinforce
    );
  }

  updatePoints(dt) {
    for (const pt of this.points) {
      if (pt.locked) continue;
      if (pt.side >= 0 && this.time < (this.captureWait ??= db.constants.num('Land_Capture_Allowed_Countdown_Seconds', 0))) continue;
      const lead = this.pointLead(pt),
        rate = dt / Math.max(1e-3, pt.seconds);
      if (lead === pt.side) {
        if (pt.taker !== -1 && (pt.progress -= rate) <= 0) {
          pt.taker = -1;
          pt.progress = 0;
          this.showOwner(pt);
        }
      } else {
        const mark = lead >= 0 ? lead : -2;
        if (pt.taker !== mark) {
          pt.taker = mark;
          pt.progress = 0;
          if (this.onCaptureStart) this.onCaptureStart(pt, lead);
        }
        pt.progress += rate;
        if (pt.progress >= 1) {
          const was = pt.side;
          pt.side = lead;
          pt.hostile = false;
          pt.taker = -1;
          pt.progress = 0;
          this.showOwner(pt);
          if (this.onCapture) this.onCapture(pt, was);
        }
      }
      if (pt.taker !== -1) this.paintPoint(pt);
    }
  }

  pointLead(pt) {
    if (!pt.ground && this.time >= (pt.siteAt || 0)) {
      pt.siteAt = this.time + 1;
      pt.ground = this.sites.find(s => s.point === pt) || null;
    }
    const s = pt.ground,
      o = s && s.structure && !s.structure.dead ? s.structure : pt.bunker && !pt.bunker.dead ? pt.bunker : null;
    if (s && !s.capturable && (o || s.building)) return pt.side;
    // A garrisoned structure belongs to whoever is inside: it neither decays to neutral nor falls to infantry outside.
    const held = o?.holds?.find(q => q.members.some(u => !u.dead && u.inside === o));
    if (held) return held.side;
    const owned = pt.side >= 0;
    let lead = -1,
      any = false;
    for (const u of this.units) {
      if (u.dead || u.inside || !u.captures || (u.x - pt.x) ** 2 + (u.y - pt.y) ** 2 > pt.radius * pt.radius) continue;
      any = true;
      if (owned) {
        if (!this.ally(pt.side, u.side)) return -1;
      } else if (lead < 0) lead = u.side;
      else if (!this.ally(lead, u.side)) return -1;
    }
    if (owned) return any || pt.reinforce || (pt.sticks ??= pt.type.bool('Ownership_Sticks')) ? pt.side : -1;
    return lead;
  }

  // A build pad the map places on its own, with no capture point under it (Fresia's EMPIRE_BUILD_PAD). The original
  // makes any object with TACTICAL_BUILD_OBJECTS a working pad, so a script can give it an owner and Build() on it
  // (Fresia's anti-aircraft guns). It belongs to its map team, or to nobody until a script hands it over.
  addPlainPad(o, side, hint = '') {
    const site = {
      base: true,
      plain: true,
      hint,
      side,
      point: null,
      pad: o.type,
      x: o.pos[0],
      y: o.pos[1],
      z: o.pos[2],
      rot: o.rot,
      scale: o.scale || 1,
      options: side >= 0 && side < this.factions.length ? buildsFor(o.type, this.factions[side]) : [],
      structure: null,
      building: null
    };
    this.sites.push(site);
    return site;
  }

  addBaseSite(o, side, built = false, directOptions = null) {
    let pad = o.type;
    let options = directOptions;
    if (!options) {
      for (const name of o.type.list('Marker_For_Specific_Object_Type')) {
        pad = db.type(name);
        options = pad && buildsFor(pad, this.factions[side]);
        if (options?.length) break;
      }
    }
    if (!options?.length) return null;
    const site = {
      base: true,
      side,
      point: null,
      pad,
      x: o.pos[0],
      y: o.pos[1],
      z: o.pos[2],
      rot: o.rot,
      scale: o.scale || 1,
      options,
      structure: null,
      building: null,
      padHolder: null,
      padBox: null
    };
    this.sites.push(site);
    const file = site.pad ? landModelName(site.pad, this.map) : '';
    if (file)
      loadModel(file, {
        teamColor: this.teamColorFor(side, site.pad),
        alt: Math.max(
          ...site.pad
            .list('Land_Damage_Alternates')
            .map(Number)
            .filter(n => n > 0),
          0
        )
      })
        .then(inst => {
          if (!inst) return;
          const holder = new THREE.Group();
          holder.add(inst.root);
          holder.position.set(site.x, site.y, heightAt(this.terrain, site.x, site.y));
          placeRotation(holder, site.rot);
          holder.scale.setScalar(site.pad.num('Scale_Factor', 1) * site.scale);
          holder.visible = !site.structure;
          site.padHolder = holder;
          site.padBox = inst.box;
          holder.userData.casts = true;
          this.scene.add(holder);
        })
        .catch(() => {});
    return built ? this.finishSite(site, options[0]).then(() => site) : site;
  }

  deployBuilder(u, on) {
    if (!on) {
      if (u.padSite) {
        this.sites = this.sites.filter(s => s !== u.padSite);
        u.padSite = null;
      }
      return;
    }
    if (
      !u.type
        .list('DeployedBehavior')
        .flatMap(x => x.split(/[\s,]+/))
        .some(x => x.toUpperCase() === 'TACTICAL_BUILD_OBJECTS')
    )
      return;
    const options = buildsFor(u.type, this.factions[u.side], this.campaign);
    if (!options.length || u.padSite) return;
    let x = u.x,
      y = u.y,
      z = u.z;
    const bone = u.inst && u.inst.bone ? u.inst.bone(u.type.str('Tactical_Build_Attachment_Bone_Name').trim()) : null;
    if (bone && u.holder) {
      u.holder.updateMatrixWorld(true);
      this.boneAt(u, bone, _up);
      x = _up.x;
      y = _up.y;
      z = _up.z;
    }
    u.padSite = {
      base: true,
      side: u.side,
      point: null,
      pad: u.type,
      mdu: u,
      x,
      y,
      z,
      rot: [0, 0, (u.heading - FACING) / DEG],
      scale: 1,
      options,
      structure: null,
      building: null,
      readyAt: 0
    };
    this.sites.push(u.padSite);
  }

  // A capture point and what it carries, the same whether the map places it or a script makes one
  // (Create_Generic_Object): a build pad when its type builds (TACTICAL_BUILD_OBJECTS), else a capturable structure
  // unless it only reinforces. Returns the point and that structure, if any.
  async addCapturePoint(object, side = -1, { madeByScript = false } = {}) {
    // Register the point and request its structure in map order, before waiting for artwork.
    const point = this.createPoint(object, side >= 0 && side < this.factions.length ? side : -1, object.type);
    const model = this.loadPointModel(object, point);
    if (madeByScript) (this.scriptPoints ||= []).push(point);
    const behaviors = [...object.type.list('Behavior'), ...object.type.list('LandBehavior')].map(name => name.toUpperCase());
    let capturable = null;
    if (behaviors.includes('TACTICAL_BUILD_OBJECTS')) this.addPadSite(point, object).spawnsGarrison = madeByScript;
    else if (!point.reinforce) capturable = addCapturable(this, point, object);
    const [structure] = await Promise.all([capturable, model]);
    if (structure && point.holder) point.holder.visible = false;
    return { pt: point, capturable: structure };
  }

  addPadSite(pt, o) {
    const site = {
      base: false,
      side: -1,
      point: pt,
      pad: pt.type,
      x: o.pos[0],
      y: o.pos[1],
      z: o.pos[2],
      rot: o.rot,
      scale: o.scale || 1,
      options: null,
      structure: null,
      building: null,
      // what is finished on a pad a script made during the battle (the EaW-X field base pads) spawns its garrison:
      // the engine passes a pad's spawn flag on to what is built on it and only map pads have theirs switched off at
      // the start of the battle (our reading; the field bases' own texts list the squads they put out)
      spawnsGarrison: false
    };
    this.sites.push(site);
    return site;
  }

  siteMenu(site, side) {
    const list = site.base
      ? this.ally(site.side, side)
        ? site.options
        : []
      : site.point.side >= 0 && this.ally(site.point.side, side)
        ? buildsFor(site.point.type, this.factions[side], this.campaign)
        : [];
    return list.slice(0, 6).filter(t => !this.ownsOneOnly(side, t));
  }

  ownsOneOnly(side, t) {
    const made = db.type(t.str('Tactical_Buildable_Constructed')) || t,
      only = x =>
        [...x.list('Behavior'), ...x.list('LandBehavior'), ...x.list('SpaceBehavior')].some(b =>
          /^(SPECIAL_WEAPON|GRAVITY_CONTROL_FIELD|LOBBING_SUPERWEAPON)$/i.test(b)
        );
    if (!only(t) && !only(made)) return false;
    return (
      this.units.some(u => !u.dead && u.side === side && (u.type === made || u.type === t)) ||
      this.sites.some(s => s.building && s.building.side === side && s.building.uc === t)
    );
  }

  siteOptions(site, side) {
    if (site.structure || site.building) return [];
    if (site.readyAt > this.time) return [];
    if (site.mdu) {
      const m = site.mdu,
        r = m.type.num('Capture_Point_Radius', 200);
      if (
        m.dead ||
        !m.deployed ||
        this.units.some(o => !o.dead && o.side >= 0 && !this.ally(o.side, m.side) && Math.hypot(o.x - m.x, o.y - m.y) < r)
      )
        return [];
    }
    return this.siteMenu(site, side);
  }

  startSite(site, uc, side) {
    if (site.padLocked) return 'Locked';
    if (!this.siteOptions(site, side).includes(uc)) return 'Cannot be built there';
    if (this.credits[side] < costOf(uc, this.factions[side])) return 'Not enough credits';
    this.credits[side] -= costOf(uc, this.factions[side]);
    const secs = timeOf(uc) * this.mods[side].build * (this.cheatFlags ? this.cheatFlags.buildFactor(side) : 1);
    site.building = { uc, type: uc, side, left: secs, total: secs };
    return null;
  }

  async finishSite(site, buildType, side = site.side) {
    const type = db.type(buildType.str('Tactical_Buildable_Constructed')) || buildType;
    // Load in parallel, but allocate IDs and draw animation times only on this site's turn.
    const turn = this.spawnTurn();
    try {
      const file = landModelName(type, this.map);
      const model = file && (await loadModel(file, { teamColor: this.teamColorFor(side, type), alts: true }).catch(() => null));
      const idle = model && (await animOf(type, 'IDLE', 0, this.map));
      const build = model && !idle ? await animOf(type, 'BUILD', 0, this.map) : null;
      await turn.ready;
      return this.placeSite(site, buildType, side, type, model, idle, build);
    } finally {
      await turn.ready;
      turn.done();
    }
  }

  placeSite(site, buildType, side, type, model, idleAnimation, buildAnimation) {
    if (!model) {
      site.building = null;
      return null;
    }
    const holder = new THREE.Group();
    holder.add(model.root);
    if (!site.mdu && !site.wall) site.z = heightAt(this.terrain, site.x, site.y);
    holder.position.set(site.x, site.y, site.z);
    placeRotation(holder, site.rot);
    holder.scale.setScalar(type.num('Scale_Factor', 1) * site.scale);
    if (!site.mdu && !site.wall && model.box && !model.box.isEmpty()) {
      holder.updateMatrixWorld(true);
      const b = model.box,
        v = new THREE.Vector3();
      let low = site.z;
      for (let i = 0; i <= 4; i++)
        for (let j = 0; j <= 4; j++) {
          v.set(
            b.min.x + (b.max.x - b.min.x) * (0.06 + (0.88 * i) / 4),
            b.min.y + (b.max.y - b.min.y) * (0.06 + (0.88 * j) / 4),
            0
          ).applyMatrix4(holder.matrixWorld);
          low = Math.min(low, heightAt(this.terrain, v.x, v.y));
        }
      site.z = Math.max(site.z - 45, low);
      holder.position.z = site.z;
    }
    holder.userData.casts = true;
    this.scene.add(holder);
    const squad = new LandSquad(this, type, side, { structure: true });
    const inc = type.sub ? type.sub('Abilities').flatMap(a => a.all('Income_Stream_Ability'))[0] : null;
    const u = landUnit({
      type,
      squad,
      off: { x: 0, y: 0 },
      holder,
      inst: model,
      x: site.x,
      y: site.y,
      z: site.z,
      heading: site.rot[2] * DEG,
      speed: 0,
      turn: 0,
      path: [],
      anims: {},
      anim: null,
      animKind: '',
      side,
      dead: false,
      gone: false,
      target: null,
      untargetable: !acceptsLandFire(type),
      structure: true,
      site,
      maxHealth: landHealth(type, 1000),
      health: landHealth(type, 1000),
      maxShield: type.num('Shield_Points', 0) * (this.mods[side]?.shield ?? 1),
      shield: type.num('Shield_Points', 0) * (this.mods[side]?.shield ?? 1),
      armor: type.str('Armor_Type'),
      aimZ: type.num('Ranged_Target_Z_Adjust', 6),
      range: type.num('Targeting_Max_Attack_Distance', 0),
      weapon: null,
      turret: null,
      kind: 'STRUCTURE',
      hitRadius: Math.max(20, type.num('Select_Box_Scale', 90) * 0.3),
      captures: false,
      inaccuracy: type.tuples('Targeting_Fire_Inaccuracy').map(([c, v]) => [c.toUpperCase(), parseFloat(v)]),
      builds: this.productionOptions(type, side).filter(t => t.has('Company_Units') || isUpgrade(t)),
      queue: [],
      income: inc
        ? {
            value: inc.num('Base_Income_Value', 0),
            every: inc.num('Base_Interval_In_Secs', 5),
            timer: 0,
            skirmish: /^skirmish_automatic$/i.test(inc.val('Activation_Style').trim()),
            ...incomeSplit(inc)
          }
        : null,
      isBase: /COMMAND.?CENTER|PALACE/i.test(type.name),
      heals: landHeals(type)
    });
    this.arm(u, type, side, () => 1);
    if (!u.weapon) this.armHardPoints(u, type, model);
    this.attachHardpointModels(u, type, model, side);
    // A turret armed through hardpoints (no Projectile_Types of its own) still turns its head to the target.
    if (!u.weapon && u.guns) {
      u.turret = typeTurret(type, model);
      if (u.turret) {
        seatGunsOnTurret(u, holder);
        u.fixedHeading = true;
      }
    }
    if (site.pad || site.mdu) {
      const from = buildType !== type ? buildType : site.mdu?.type || site.pad;
      u.noGarrison = site.spawnsGarrison ? false : !(from && isSpawner(from)) || !!site.mdu?.noGarrison;
    }
    const proj = u.weapon && u.weapon.proj;
    if (proj) {
      const tb = model.bone(type.str('Turret_Bone_Name'));
      u.turret = tb
        ? {
            bone: tb,
            yaw: 0,
            extent: Math.PI,
            speed: type.num('Turret_Rotate_Speed', 3),
            axis: type.num('Apply_Z_Turret_Rotate_To_Axis', 2),
            barrel: null,
            pitch: 0,
            wantPitch: 0,
            lift: 0.5,
            pitchAxis: 1
          }
        : null;
      if (!tb) u.turn = 3;
      u.fixedHeading = !!tb;
      if (!u.weapon.muzzles) this.muzzlesOf(u, type, model);
      animReady(type, 'ATTACK', this.map);
    }
    squad.members.push(u);
    this.registerUnit(u);
    this.squads.push(squad);
    if (
      /TACTICAL_SELL/i.test(type.str('Behavior') + ' ' + type.str('LandBehavior')) &&
      site.pad &&
      side >= 0 &&
      side < this.factions.length
    ) {
      u.sellFor = type.num('Tactical_Sell_Credits', 0);
      squad.abilities.push({
        def: {
          kind: 'SELL',
          label: `${db.t('TEXT_TOOLTIP_SELL_STRUCTURE') || ownText('Sell the current structure')} (${u.sellFor})`,
          text: db.t('TEXT_BUTTON_SELL') || ownText('Sell'),
          aim: 'none',
          target: 'none',
          recharge: 0
        },
        active: false,
        cooldown: 0,
        auto: false
      });
    }
    if (idleAnimation)
      u.anim = new AnimState(model, idleAnimation, {
        loop: true,
        time: simRandom() * idleAnimation.duration,
        speed: type.num('Idle_Anim_00_Rate_Mod', 1)
      });
    else if (buildAnimation) {
      new AnimState(model, buildAnimation).seek(1);
      model.syncFromBones();
    } else {
      holder.updateMatrixWorld(true);
      let low = Infinity;
      const part = new THREE.Box3();
      for (const [name, node] of model.meshByName) {
        if (/SHADOW|COLLISION|GIRDER|BLAST|MUZZLE|LIGHT/i.test(name)) continue;
        node.traverse(o => {
          if (!o.isMesh || !o.geometry) return;
          for (let a = o; a && a !== holder.parent; a = a.parent) if (!a.visible) return;
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          low = Math.min(low, part.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).min.z);
        });
      }
      if (Number.isFinite(low) && low - site.z > 4) holder.position.z -= low - site.z;
    }
    equip(u);
    site.structure = u;
    site.building = null;
    site.side = side;
    site.builtFrom = buildType.name;
    this.stamp(u);
    this.syncCombatBonuses();
    return u;
  }

  grant(side, type) {
    this.owned[side].add(type.name);
    for (const u of this.units) if (this.ally(u.side, side) && !u.dead) this.applyUpgrade(u, type);
    if (!type.sub) return;
    const abs = type.sub('Abilities');
    for (const a of abs.flatMap(x => x.all('Bounty_On_Faction_Ability')))
      this.bounty.add(side, a, type.name.toUpperCase(), this.teamSides(side));
    if (abs.some(x => x.all('Weatherproof_Ability').length)) {
      for (const s of this.teamSides(side)) (this.weatherproof ||= new Set()).add(s);
      for (const u of this.units) u.wx = null;
    }
    for (const a of abs.flatMap(x => x.all('Garrison_Upgrade_Ability'))) {
      const base =
        this.units.find(u => u.isBase && !u.dead && this.ally(u.side, side)) ||
        this.units.find(u => u.structure && !u.dead && this.ally(u.side, side));
      if (!base) continue;
      a.val('Additional_Garrison_Units')
        .split(/[\s,]+/)
        .filter(n => db.type(n))
        .forEach((n, i) => {
          const ang = base.heading + 1 + i * 0.9,
            o =
              this.nearestOpen(base.x + Math.cos(ang) * (base.hitRadius + 90), base.y + Math.sin(ang) * (base.hitRadius + 90), 2) ||
              this.nearestOpen(base.x, base.y);
          if (o) Promise.resolve(this.spawn(n, o.x, o.y, ang, side)).catch(() => {});
        });
    }
  }

  applyUpgrade(u, type) {
    if (!type.sub || u.structure) return;
    for (const a of type.sub('Abilities').flatMap(x => x.all('Enable_Ability'))) {
      const names = a
          .val('Applicable_Unit_Types')
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(n => n.toUpperCase()),
        cats = a
          .val('Applicable_Unit_Categories')
          .split(/[\s,|]+/)
          .filter(Boolean)
          .map(n => n.toUpperCase());
      if (!(names.includes(u.type.name.toUpperCase()) || cats.some(c => inCategory(u.type, c)))) continue;
      const d = (u.deflects || []).find(x => x.name === a.val('Ability_Name').toUpperCase());
      if (d) {
        d.on = true;
        u.deflect = u.deflects.some(x => x.on);
      }
    }
    for (const a of type.sub('Abilities').flatMap(x => x.all('Combat_Bonus_Ability'))) {
      const names = a
        .val('Applicable_Unit_Types')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(n => n.toUpperCase());
      const cats = a
        .val('Applicable_Unit_Categories')
        .split(/[\s,|]+/)
        .filter(Boolean)
        .map(n => n.toUpperCase());
      const mine = [u.type.name.toUpperCase(), u.squad.type.name.toUpperCase()];
      if (!(names.some(n => mine.includes(n)) || cats.some(c => inCategory(u.type, c)))) continue;
      const b = combatBonus(a),
        source = 'upgrade:' + type.name.toUpperCase() + ':' + (a.attrs.Name || '').toUpperCase();
      for (const [t, v] of b.mods) this.addCombatMod(u, t, b.key, source, v);
    }
  }

  productionOptions(type, side) {
    const faction = this.factions[side];
    const options = buildsFor(type, faction, this.campaign);
    if (side === this.planetaryDefender) {
      // Planetary defenders can train local companies at surviving factories.
      for (const company of buildsFor(type, faction)) {
        if (company.has('Company_Units') && !isHeroCompany(company) && !options.includes(company)) options.push(company);
      }
    }
    return options;
  }

  buy(u, type, side = u.side, ordered = false) {
    // Battlefront also runs a commander for the human side. Only the player
    // can spend that treasury on extra companies.
    if (this.shooter && !isUpgrade(type) && this.isHumanSide?.(side) && !ordered) return 'Player order required';
    const why = this.cantBuy(u, type, side);
    if (why) return why;
    this.credits[side] -= costOf(type, this.factions[side]);
    const secs =
      timeOf(type) * this.mods[side].build * this.combatFactor(u, MOD.BUILD) * (this.cheatFlags ? this.cheatFlags.buildFactor(side) : 1);
    this.queueOf(side, type).push({ type, left: secs, total: secs, from: u, side });
    return null;
  }
  queueOf(side, type) {
    return isUpgrade(type) ? this.queues[side].upgrades : this.queues[side].units;
  }

  cantBuy(u, type, side = u.side) {
    if (u.dead || !this.ally(u.side, side) || !this.productionOptions(u.type, side).includes(type)) return 'Not sold here';
    if (this.shooter && !isUpgrade(type) && side !== this.planetaryDefender) return 'Units arrive by respawning';
    if (this.queueOf(side, type).length >= 5) return 'The queue is full';
    if (isHeroCompany(type)) {
      const team = this.teamSides(side);
      if (
        this.squads.some(q => q.type === type && q.members.length && team.includes(q.side)) ||
        this.transports.some(t => t.typeName === type.name && team.includes(t.side)) ||
        team.some(s => this.ready[s].includes(type) || this.queues[s].units.some(q => q.type === type))
      )
        return 'Already with your forces';
    }
    const lacks = missingFor(this, side, type);
    if (lacks.length) return 'Requires ' + lacks.map(p => db.t(p.str('Text_ID')) || p.name.replace(/_/g, ' ')).join(', ');
    if (this.credits[side] < costOf(type, this.factions[side])) return 'Not enough credits';
    if (isUpgrade(type)) {
      if (this.owned[side].has(type.name) || this.teamSides(side).some(s => this.queues[s].upgrades.some(q => q.type === type)))
        return 'Already bought';
      return null;
    }
    if (
      this.popPlanned(side) + this.popOf(type, side) > this.popCap(side) &&
      !(this.shooter?.conquest && this.shooter.passesFieldCap(type))
    )
      return this.shooter ? 'Too many units on the field' : 'Population limit reached - hold more reinforcement points';
    return null;
  }

  cancel(side, list, index) {
    const q = list[index];
    if (!q) return;
    list.splice(index, 1);
    this.credits[side] += costOf(q.type, this.factions[side]);
  }
  cancelSite(site) {
    const b = site && site.building;
    if (!b || b.done) return;
    site.building = null;
    this.credits[b.side] += costOf(b.uc, this.factions[b.side]);
  }

  useAbility(squad, kind, tgt = null) {
    return kind === 'SELL' ? this.sell(squad.members[0]) : useAbility(this, squad, kind, tgt);
  }

  abilityBlocked(squad, kind) {
    return abilityBlocked(this, squad, kind);
  }

  sell(u) {
    if (!u || u.dead || !u.structure || u.sellFor === undefined) return 'Cannot be sold';
    if (u.site?.padLocked) return 'Locked';
    this.credits[u.side] += u.sellFor;
    if (this.onSound) this.onSound(u.type.str('SFXEvent_Sold_Tactical'), u.x, u.y);
    u.dead = true;
    u.gone = true;
    u.target = null;
    u.died = -1e9;
    u.health = 0;
    if (u.site) {
      u.site.structure = null;
      u.site.readyAt = this.time + (u.site.pad ? u.site.pad.num('Minimum_Time_Before_Pad_Can_Build_Again', 0) : 0);
    }
    this.unstamp(u);
    if (u.holds && u.holds.length) ungarrison(this, u);
    this.scene.remove(u.holder);
    u.squad.members = [];
    return null;
  }
  groundZ(x, y) {
    return heightAt(this.terrain, x, y);
  }
  bombard(squad, x, y) {
    const mark = {
      x,
      y,
      z: this.groundZ(x, y),
      aimZ: 0,
      kind: 'STRUCTURE',
      hitRadius: -1,
      side: this.wild,
      dead: false,
      flies: false,
      type: squad.type,
      spot: true,
      path: []
    };
    mark.squad = { members: [mark], side: this.wild, spot: true, abilities: [] };
    this.attack(squad, mark.squad);
  }

  sliceOver() {
    return performance.now() - (this.sliceAt || 0) > SLICE_MS;
  }
  nextSlice() {
    return new Promise(r => {
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        if (this.sliceOver()) this.sliceAt = performance.now();
        r();
      };
      requestAnimationFrame(go);
      setTimeout(go, 50);
    });
  }

  squadOf(type, side, extra) {
    return new LandSquad(this, type, side, extra);
  }

  companyLost(u) {
    const q = u.squad;
    if (!q) return false;
    const mates = q.company !== undefined ? this.squads.filter(x => x.company === q.company && x.side === q.side) : [q];
    if (!mates.includes(q)) mates.push(q);
    return !mates.some(x => x.members.some(m => m !== u && !m.dead));
  }

  boneAt(u, bone, out) {
    if (!this.fixed && u.inView !== false) {
      bone.getWorldPosition(out);
      return out;
    }
    const r = bone.userData.restAt;
    if (!r) return out.set(u.x, u.y, u.z);
    const s = u.holder ? u.holder.scale.x : 1,
      T = u.turret;
    let a = (u.loco?.sec && u.face !== undefined ? u.face : u.heading) + Math.PI / 2;
    if (T && (T.axis ?? 2) === 2 && T.bone) {
      let b = bone;
      while (b && b !== T.bone) b = b.parent;
      if (b) a += T.yaw || 0;
    }
    const c = Math.cos(a),
      sn = Math.sin(a);
    return out.set(u.x + (r.x * c - r.y * sn) * s, u.y + (r.x * sn + r.y * c) * s, u.z + r.z * s);
  }

  alignToGround(holder, position, length, width, yaw) {
    const { x, y, z, heading } = position;
    const cosine = Math.cos(heading),
      sine = Math.sin(heading);
    const forward = length / 2,
      lateral = width / 2;
    const terrain = this.terrain;
    const rise =
      forward > 0
        ? heightAt(terrain, x + cosine * forward, y + sine * forward) - heightAt(terrain, x - cosine * forward, y - sine * forward)
        : 0;
    const bank =
      lateral > 0
        ? heightAt(terrain, x - sine * lateral, y + cosine * lateral) - heightAt(terrain, x + sine * lateral, y - cosine * lateral)
        : 0;
    const slope = forward > 0 ? rise / length : 0;
    const crossSlope = lateral > 0 ? bank / width : 0;
    _up.set(-(slope * cosine - crossSlope * sine), -(slope * sine + crossSlope * cosine), 1).normalize();
    holder.quaternion.copy(_tilt.setFromUnitVectors(_Z, _up)).multiply(_turn.setFromAxisAngle(_Z, yaw + Math.PI / 2));
    holder.position.z = z + Math.abs(rise) / 5;
  }

  show(u, dt) {
    const l = this.look;
    const L = u.speed > 0 && !u.structure ? (u.loco ??= this.locoOf(u)) : null,
      yaw = L && L.sec && !u.fixedHeading ? this.secondaryYaw(u, dt) : u.heading;
    if (yaw !== u.heading && u.holder) u.holder.rotation.z = yaw + Math.PI / 2;
    if (
      (u.holder && !u.holder.visible) ||
      (l && (u.x - l.x) ** 2 + (u.y - l.y) ** 2 > l.r * l.r) ||
      (l && l.see && !l.see(u, POSE_MARGIN))
    ) {
      u.lagDt = (u.lagDt || 0) + dt;
      return;
    }
    if (L && (L.len > 0 || L.wid > 0) && !u.foot && !u.flies && !u.flight && u.scriptZ === undefined)
      this.alignToGround(u.holder, u, L.len, L.wid, yaw);
    if (this.interp) {
      if (!u.inPose) {
        u.inPose = true;
        this.toPose.push(u);
      }
      return;
    }
    if (!u.poseDt) this.toPose.push(u);
    u.poseDt = (u.poseDt || 0) + dt;
  }

  poseQueued(dt = 0) {
    const l = this.toPose;
    if (this.interp) {
      if (dt > 0)
        for (let i = 0; i < l.length; i++) {
          const u = l[i];
          if (!u.gone) this.pose(u, dt);
        }
      return;
    }
    for (let i = 0; i < l.length; i++) {
      const u = l[i],
        dt = u.poseDt;
      u.poseDt = 0;
      if (!u.gone) this.pose(u, dt);
    }
    l.length = 0;
  }

  snapPrev() {
    const l = this.toPose;
    for (let i = 0; i < l.length; i++) l[i].inPose = false;
    l.length = 0;
    const step = (this.stepNo = (this.stepNo || 0) + 1);
    for (const u of this.units) {
      u.ix = u.x;
      u.iy = u.y;
      u.iz = u.z;
      u.ih = u.heading;
      u.istep = step;
      const h = u.holder;
      if (h) {
        (u.ipos ||= new THREE.Vector3()).copy(h.position);
        (u.iq ||= new THREE.Quaternion()).copy(h.quaternion);
        u.ihold = h;
      }
      const T = u.turret;
      if (T) {
        T.iyaw = T.yaw;
        T.ipitch = T.pitch;
      }
      if (u.guns)
        for (const g of u.guns) {
          const G = g.turret;
          if (G) {
            G.iyaw = G.yaw;
            G.ipitch = G.pitch;
          }
        }
    }
    for (const s of this.shots) {
      s.ix = s.x;
      s.iy = s.y;
      s.iz = s.z;
      s.istep = step;
    }
  }

  lerpIn(a) {
    const step = this.stepNo,
      L = (this.lerped ||= []),
      S = (this.lerpedShots ||= []);
    L.length = 0;
    S.length = 0;
    if (!(a > 0) || !step) return;
    if (a > 1) a = 1;
    const ang = (from, to) => {
      const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
      return from + d * a;
    };
    for (const u of this.units) {
      if (u.istep !== step || (u.dead && u.gone)) continue;
      const far = Math.max(60, ((u.speed || 0) / LOGIC_FPS) * 3);
      if ((u.x - u.ix) ** 2 + (u.y - u.iy) ** 2 > far * far) continue;
      const r = (u.lerp ||= {});
      r.x = u.x;
      r.y = u.y;
      r.z = u.z;
      r.h = u.heading;
      u.x = u.ix + (u.x - u.ix) * a;
      u.y = u.iy + (u.y - u.iy) * a;
      u.z = u.iz + (u.z - u.iz) * a;
      u.heading = ang(u.ih, u.heading);
      r.lx = u.x;
      r.ly = u.y;
      r.lz = u.z;
      r.lh = u.heading;
      const h = u.holder;
      r.hold = h && u.ihold === h ? h : null;
      if (r.hold) {
        (r.pos ||= new THREE.Vector3()).copy(h.position);
        (r.q ||= new THREE.Quaternion()).copy(h.quaternion);
        h.position.lerpVectors(u.ipos, r.pos, a);
        h.quaternion.slerpQuaternions(u.iq, r.q, a);
        (r.lpos ||= new THREE.Vector3()).copy(h.position);
        (r.lq ||= new THREE.Quaternion()).copy(h.quaternion);
      }
      const T = u.turret;
      if (T && T.iyaw !== undefined) {
        r.ty = T.yaw;
        r.tp = T.pitch;
        T.yaw = ang(T.iyaw, T.yaw);
        T.pitch = T.ipitch + (T.pitch - T.ipitch) * a;
        r.lty = T.yaw;
        r.ltp = T.pitch;
      } else r.ty = undefined;
      if (u.guns) {
        const G = (r.guns ||= []);
        G.length = 0;
        for (const g of u.guns) {
          const t = g.turret;
          if (!t || t.iyaw === undefined) continue;
          G.push(t, t.yaw, t.pitch);
          t.yaw = ang(t.iyaw, t.yaw);
          t.pitch = t.ipitch + (t.pitch - t.ipitch) * a;
          G.push(t.yaw, t.pitch);
        }
      }
      L.push(u);
    }
    for (const s of this.shots) {
      if (s.istep !== step) continue;
      const r = (s.lerp ||= {});
      r.x = s.x;
      r.y = s.y;
      r.z = s.z;
      s.x = s.ix + (s.x - s.ix) * a;
      s.y = s.iy + (s.y - s.iy) * a;
      s.z = s.iz + (s.z - s.iz) * a;
      r.lx = s.x;
      r.ly = s.y;
      r.lz = s.z;
      S.push(s);
    }
  }

  lerpOut() {
    for (const u of this.lerped || []) {
      const r = u.lerp;
      const same = Object.is;
      if (same(u.x, r.lx)) u.x = r.x;
      if (same(u.y, r.ly)) u.y = r.y;
      if (same(u.z, r.lz)) u.z = r.z;
      if (same(u.heading, r.lh)) u.heading = r.h;
      const h = r.hold;
      if (h) {
        if (h.position.equals(r.lpos)) h.position.copy(r.pos);
        if (h.quaternion.equals(r.lq)) h.quaternion.copy(r.q);
      }
      const T = u.turret;
      if (T && r.ty !== undefined) {
        if (same(T.yaw, r.lty)) T.yaw = r.ty;
        if (same(T.pitch, r.ltp)) T.pitch = r.tp;
      }
      const G = r.guns;
      if (G)
        for (let i = 0; i < G.length; i += 5) {
          const t = G[i];
          if (same(t.yaw, G[i + 3])) t.yaw = G[i + 1];
          if (same(t.pitch, G[i + 4])) t.pitch = G[i + 2];
        }
    }
    for (const s of this.lerpedShots || []) {
      const r = s.lerp,
        same = Object.is;
      if (same(s.x, r.lx)) s.x = r.x;
      if (same(s.y, r.ly)) s.y = r.y;
      if (same(s.z, r.lz)) s.z = r.z;
    }
    if (this.lerped) this.lerped.length = 0;
    if (this.lerpedShots) this.lerpedShots.length = 0;
  }

  tickOrders(dt) {
    const guard = db.constants.num('Land_Guard_Range', 150),
      all = this.squads,
      n = all.length;
    if (!n) return;
    this.ordersOwed = Math.min(n, (this.ordersOwed || 0) + (n * dt) / 0.2);
    let k = Math.floor(this.ordersOwed),
      i = this.ordersAt || 0;
    this.ordersOwed -= k;
    const batch = (this.ordersBatch ||= []);
    batch.length = 0;
    while (k-- > 0) {
      if (i >= n) i = 0;
      batch.push(all[i++]);
    }
    this.ordersAt = i;
    for (const q of batch) {
      if (!(q.march || q.post || q.leash || (q.legs && q.legs.length)) || !q.members.length || q.structure) continue;
      const lead = q.members[0],
        moving = q.members.some(u => u.path.length),
        fighting = q.foe || q.members.some(u => u.target);
      if (q.foe && !q.foe.members.length) q.foe = null;
      if (q.post) {
        const follow = q.post.follow;
        if (follow) {
          if (!follow.members.length) q.post = { x: q.post.x, y: q.post.y };
          else if (Math.hypot(follow.x - q.post.x, follow.y - q.post.y) > 60) q.post = { x: follow.x, y: follow.y, follow };
        }
        // a guard engages what comes within its type's Guard_Chase_Range of the spot it guards
        const chase = lead.type.num('Guard_Chase_Range', guard);
        const away = Math.hypot(lead.x - q.post.x, lead.y - q.post.y);
        if (q.foe && away > chase * 2) {
          q.foe = null;
          for (const u of q.members) u.target = null;
          this.order(q, q.post.x, q.post.y);
          continue;
        }
        if (!q.foe) {
          // still further off than it may chase, it goes to its spot first: a foe taken now is dropped again at once
          const e =
            away <= chase * 2 &&
            this.nearestFoe(
              { x: q.post.x, y: q.post.y, side: q.side, type: lead.type, prioSet: lead.prioSet, antiAir: lead.antiAir ?? false },
              this.units,
              chase
            );
          if (e) {
            this.attack(q, e.squad);
            continue;
          }
          if (!moving && away > 60) this.order(q, q.post.x, q.post.y);
        }
        continue;
      }
      if (q.leash && !q.march && !q.post) {
        if (q.foe) continue;
        const L = q.leash;
        q.leash = null;
        if (Math.hypot(lead.x - L.x, lead.y - L.y) > 20) this.order(q, L.x, L.y);
        continue;
      }
      if (q.march) {
        this.groupMarch(this.marchGroup(q));
        if (!q.march || q.foe) continue;
        if (Math.hypot(lead.x - q.march.x, lead.y - q.march.y) < 70) q.march = null;
        else if (!moving && !fighting) {
          const S = q.marchStill;
          if (S && S.of === q.march && Math.hypot(lead.x - S.x, lead.y - S.y) < 15) q.march = null;
          else {
            q.marchStill = { x: lead.x, y: lead.y, of: q.march };
            this.order(q, q.march.x, q.march.y);
          }
        }
        continue;
      }
      if (!moving && !fighting) {
        const p = q.legs.shift();
        if (this.order(q, p.x, p.y) && !q.box) {
          const most = db.constants.num('Max_Move_Frame_Delay', 6);
          for (const u of q.members) if (!u.dead && !(u.v > 0)) u.startAt = this.time + Math.floor(simRandom() * (most + 1)) / LOGIC_FPS;
        }
      }
    }
  }

  marchTogether(squads) {
    const G = { squads: [], foe: null, route: null, leash: null, checkAt: 0, at: -1 };
    for (const q of squads)
      if (q && q.march) {
        q.march.g = G;
        G.squads.push(q);
      }
    return G;
  }

  // Sends squads that have just been ordered to attack on the way: those with a foe in reach begin with it at once instead
  // of turning away first.
  startMarch(squads) {
    this.groupMarch(this.marchTogether(squads));
  }

  marchGroup(q) {
    return q.march.g || this.marchTogether([q]);
  }

  marchSquads(G) {
    return G.squads.filter(q => q.march && q.march.g === G && q.members.length && !q.structure);
  }

  marchNum(q, key) {
    const t = q.type && q.type.has(key) ? q.type : q.members[0].type;
    return t.num(key, 0);
  }

  marchRoute(u, end) {
    const pts = [{ x: u.x, y: u.y, s: 0 }];
    for (const p of [...(u.path || []), end]) {
      const b = pts[pts.length - 1],
        d = Math.hypot(p.x - b.x, p.y - b.y);
      if (d > 1) pts.push({ x: p.x, y: p.y, s: b.s + d });
    }
    return pts;
  }

  routeProgress(R, x, y) {
    let best = 0,
      bd = Infinity;
    for (let i = 1; i < R.length; i++) {
      const a = R[i - 1],
        b = R[i],
        L = b.s - a.s,
        k = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (L * L))),
        d = Math.hypot(a.x + (b.x - a.x) * k - x, a.y + (b.y - a.y) * k - y);
      if (d < bd) {
        bd = d;
        best = a.s + L * k;
      }
    }
    return best;
  }

  leashAt(G) {
    const R = G.route,
      L = G.leash,
      s = Math.min(R[R.length - 1].s, L.s + L.v * Math.max(0, this.time - L.at));
    for (let i = 1; i < R.length; i++)
      if (R[i].s >= s) {
        const a = R[i - 1],
          k = (s - a.s) / (R[i].s - a.s);
        return { x: a.x + (R[i].x - a.x) * k, y: a.y + (R[i].y - a.y) * k };
      }
    return R[R.length - 1];
  }

  marchLead(live) {
    const L = live[0];
    return { L, u: L.members.find(m => !m.dead) || L.members[0] };
  }

  marchHit(live, foe) {
    return live.some(q => q.members.some(m => this.attackedBy(m, foe)));
  }

  // Whether the group takes a foe is asked for the squad that found it (or was hit by it): its own
  // Attack_Move_Response_Range, plus Autonomous_Move_Extension_Vs_Attacker when the foe has hit one of its members, and
  // its own distance from the leash, so a short-ranged leader does not make the whole group refuse what its other
  // squads may still take.
  marchTake(G, live, foe, finder = live[0]) {
    if (!foe || !foe.members.length || foe === G.foe) return false;
    const { L, u } = this.marchLead(live),
      f = this.marchNum(finder, 'Attack_Move_Response_Range');
    if (f < 0) return false;
    G.route ||= this.marchRoute(u, L.march);
    if (G.leash) {
      const at = finder.members.find(m => !m.dead) || finder.members[0],
        hit = finder.members.some(m => this.attackedBy(m, foe)),
        R = f + (hit ? this.marchNum(finder, 'Autonomous_Move_Extension_Vs_Attacker') : 0),
        P = this.leashAt(G);
      if (Math.hypot(at.x - P.x, at.y - P.y) > R) return false;
    }
    let v = Infinity;
    for (const q of live) for (const m of q.members) if (!m.dead && m.speed > 0) v = Math.min(v, m.speed);
    G.foe = foe;
    G.leash = { s: this.routeProgress(G.route, u.x, u.y), at: this.time, v: v === Infinity ? 0 : v };
    G.checkAt = this.time + 1;
    if (live.length > 1) this.attackGroup(live, foe, true);
    else this.attack(live[0], foe, true);
    return true;
  }

  // Ends the group's fight. Gives back the squads that were in it.
  marchPop(G, live) {
    G.foe = null;
    const free = live.filter(q => q.foe || q.members.some(u => u.target));
    for (const q of free) this.releaseOwnFight(q);
    return free;
  }

  chaseOver(G, live) {
    const foe = G.foe,
      { L, u } = this.marchLead(live),
      R =
        this.marchNum(L, 'Attack_Move_Response_Range') +
        (this.marchHit(live, foe) ? this.marchNum(L, 'Autonomous_Move_Extension_Vs_Attacker') : 0),
      P = this.leashAt(G);
    if (Math.hypot(u.x - P.x, u.y - P.y) >= R) return true;
    if (this.fowOn && !foe.members.some(m => !m.dead && this.sightOf(L.side, m))) return true;
    const e = foe.members.find(m => !m.dead) || foe.members[0],
      g = e.path && e.path.length ? e.path[e.path.length - 1] : e,
      d = Math.hypot(g.x - P.x, g.y - P.y);
    return d > R && d - R > (u.range || 0);
  }

  allInRange(live, foe) {
    for (const q of live)
      for (const m of q.members) {
        if (m.dead || !(m.range > 0)) continue;
        if (!foe.members.some(e => !e.dead && Math.hypot(e.x - m.x, e.y - m.y) <= m.range + Math.max(0, e.hitRadius || 0))) return false;
      }
    return true;
  }

  // whether a member of the squad has a member of the foe within its own weapon range
  squadInReach(squad, foe, margin = 0) {
    return squad.members.some(
      m => !m.dead && m.range > 0 && foe.members.some(e => !e.dead && Math.hypot(e.x - m.x, e.y - m.y) <= m.range + this.edgeOf(e) + margin)
    );
  }

  // A squad the group will not send after a foe still fights one within its own weapon range, as in the original
  // game a unit keeps a target it can reach without moving whatever the leash says; it goes on with the march once
  // nothing it fights is in reach any more.
  fightInReach(squad, foe) {
    if (!foe || !foe.members.length || !this.squadInReach(squad, foe)) return false;
    this.attack(squad, foe, true);
    return true;
  }

  releaseOwnFight(squad) {
    squad.wasFighting = null;
    squad.foe = null;
    squad.spot = null;
    for (const u of squad.members) {
      const t = u.target;
      if (t && !t.dead && !u.dead && Math.hypot(t.x - u.x, t.y - u.y) <= u.range + this.edgeOf(t)) squad.wasFighting ||= t.squad;
      else u.target = null;
    }
  }

  // Squads whose fight is over look for the next foe first and only go on with the march when there is none, so they do
  // not turn away for a moment and back.
  groupMarch(G) {
    if (G.at === this.time) return;
    G.at = this.time;
    const live = this.marchSquads(G);
    if (!live.length) return;
    let free = [];
    if (G.foe) {
      // the target's death also ends the leash, so the next foe on the way is taken wherever the leash had got to
      if (!G.foe.members.length) {
        G.leash = null;
        free = this.marchPop(G, live);
      } else if (!live.some(q => q.foe === G.foe)) free = this.marchPop(G, live);
      else {
        if (this.time < G.checkAt) return;
        G.checkAt = this.time + 1;
        if (!this.chaseOver(G, live) || this.allInRange(live, G.foe)) return;
        free = this.marchPop(G, live);
      }
    }
    for (const q of live) {
      if (q.foe && q.foe.members.length && this.squadInReach(q, q.foe)) {
        if (this.marchTake(G, live, q.foe, q)) return;
        continue;
      }
      // a foe at the edge of its reach is not dropped at once: it would be taken again a moment later
      if (q.foe && q.foe.members.length && this.squadInReach(q, q.foe, FEW_STEPS)) continue;
      if (q.foe) {
        this.releaseOwnFight(q);
        free.push(q);
      }
      const f = this.marchNum(q, 'Attack_Move_Response_Range');
      if (f < 0) continue;
      const u = q.members.find(m => !m.dead && m.weapon) || q.members[0],
        e = this.nearestFoe(u, this.units, q.maxRange + f);
      if (e && this.marchTake(G, live, e.squad, q)) return;
      if (e && this.fightInReach(q, e.squad)) continue;
      const near = this.nearestFoe(u, this.units, q.maxRange);
      if (near && near !== e && this.fightInReach(q, near.squad)) continue;
      // what the leader does not reach one of the others may be firing at: they finish that before the squad goes on
      if (q.wasFighting && free.includes(q)) this.fightInReach(q, q.wasFighting);
    }
    for (const q of free) if (!q.foe) this.order(q, q.march.x, q.march.y);
  }

  stop(squad) {
    squad.moveTry = null;
    squad.foe = null;
    squad.pursuit = null;
    squad.leash = null;
    squad.pending = null;
    squad.busy = false;
    squad.march = null;
    squad.post = null;
    squad.legs = null;
    squad.formMove = null;
    for (const u of squad.members) {
      u.path = [];
      u.target = null;
    }
    if (squad.box) {
      squad.box.path.length = 0;
      squad.box.speed = 0;
    }
  }

  incomeMod(u, side = u.side) {
    const best = new Map();
    for (const n of this.owned[side] || []) {
      const t = db.type(n);
      if (!t || !t.sub) continue;
      for (const a of t.sub('Abilities').flatMap(x => x.all('Income_Stream_Mod_Ability'))) {
        if (a.val('Target_Stream_Source').toUpperCase() !== u.type.name.toUpperCase()) continue;
        const k = a.val('Stacking_Category'),
          m = a.num('Income_Multiplier', 1);
        if (!best.has(k) || m > best.get(k)) best.set(k, m);
      }
    }
    let m = 1;
    for (const v of best.values()) m *= v;
    return m;
  }

  crushPass() {
    const cell = 32,
      grid = new Map(),
      list = [];
    for (const u of this.units) {
      if (u.dead || u.structure || u.kind === 'STRUCTURE' || u.flight || u.rope || u.inside || u.cinematicTransport || u.scriptHidden)
        continue;
      const k = Math.floor(u.x / cell) * 4096 + Math.floor(u.y / cell);
      (grid.get(k) || grid.set(k, []).get(k)).push(u);
      if (u.crusher && u.path.length) list.push(u);
    }
    for (const a of list) {
      const gx = Math.floor(a.x / cell),
        gy = Math.floor(a.y / cell);
      for (let i = gx - 1; i <= gx + 1; i++)
        for (let j = gy - 1; j <= gy + 1; j++) {
          for (const b of grid.get(i * 4096 + j) || []) {
            if (
              b === a ||
              b.dead ||
              a.dead ||
              b.flies !== a.flies ||
              b.inside ||
              this.ally(b.side, a.side) ||
              !(b.squashable || (a.supercrusher && b.squashableBig))
            )
              continue;
            const d = Math.hypot(b.x - a.x, b.y - a.y),
              want = a.body + b.body;
            if (d < (b.foot ? want : want * 0.8)) this.hurt(b, 1e9, null, 'CRUSHED');
          }
        }
    }
  }

  // Who an income stream pays and what part of it, as its Income_Stream_Ability says: Split_Income_With_Allies
  // shares it with the owner's team, Full_Amount_To_Everyone gives each of them the whole amount (every stock FoC
  // stream), else it is divided - Split_Favors_Owner keeps Owner_Income_Percentage for the owner and the allies
  // divide the rest. A stream with no split tag at all keeps the earlier rule (base buildings pay the team).
  // Force_Healing_Ability ticks, for structures and units alike. Each tick picks the allied, hurt, applicable objects
  // within Heal_Range (the healer itself included); Single_Target_Heal mends only the least healthy one, otherwise all.
  // With no range the healer mends itself.
  tickHeals(u, dt) {
    for (const h of u.heals) {
      if (!runsAutomatically(h.style, 'land', HEAL_DEFAULT_STYLE)) continue;
      if ((h.timer += dt) < h.every) continue;
      if (u.noForce > this.time) {
        h.timer = h.every;
        continue;
      }
      h.timer -= h.every;
      if (!(h.range > 0)) {
        if (u.health < u.maxHealth) u.health = Math.min(u.maxHealth, u.health + h.amount + u.maxHealth * h.percent);
        continue;
      }
      let worst = null,
        wf = 1;
      const all = h.single === false ? [] : null;
      for (const o of this.units) {
        if (o.dead || o.inside || o.structure || !this.ally(o.side, u.side) || !(o.health > 0) || o.health >= o.maxHealth) continue;
        if ((o.x - u.x) ** 2 + (o.y - u.y) ** 2 > h.range * h.range) continue;
        const name = o.type.name.toUpperCase();
        if (h.excluded.includes(name)) continue;
        if (h.cats.length || h.types.length) {
          const mask = (o.type._catMask ??= o.type
            .str('CategoryMask')
            .toUpperCase()
            .split(/[\s|,]+/));
          if (!h.cats.some(c => mask.includes(c)) && !h.types.includes(name)) continue;
        }
        if (all) all.push(o);
        const f = o.health / o.maxHealth;
        if (f < wf) {
          wf = f;
          worst = o;
        }
      }
      for (const o of all || (worst ? [worst] : [])) {
        o.health = Math.min(o.maxHealth, o.health + h.amount + o.maxHealth * h.percent);
        if (this.onFx) this.onFx(h.fx, o.x, o.y, o.z + o.aimZ);
        if (this.onSound) this.onSound(h.sfx, o.x, o.y, u.side, o);
      }
    }
  }

  incomeShares(u) {
    const inc = u.income,
      team = this.teamSides(u.side);
    if (inc.split === undefined) return (u.site && u.site.base ? team : [u.side]).map(s => [s, 1]);
    const allies = team.filter(s => s !== u.side);
    if (!inc.split || !allies.length) return [[u.side, 1]];
    if (inc.full) return team.map(s => [s, 1]);
    if (!inc.favors || inc.ownerShare === undefined) return team.map(s => [s, 1 / team.length]);
    const mine = Math.max(0, Math.min(1, inc.ownerShare));
    return team.map(s => [s, s === u.side ? mine : (1 - mine) / allies.length]);
  }

  losingTeamBonus(span) {
    const k = db.constants.num('Multiplayer_Losing_Team_Bonus_Credit_Percentage', 0);
    if (!(k > 0)) return;
    const n = Math.min(this.playerSides ?? this.factions.length, this.factions.length),
      byTeam = new Map();
    for (let s = 0; s < n; s++) {
      if (!/^(yes|true)$/i.test(String(db.faction(this.factions[s])?.str('Is_Playable') || '').trim())) continue;
      const T = this.team[s] ?? s;
      (byTeam.get(T) || byTeam.set(T, []).get(T)).push(s);
    }
    if (byTeam.size !== 3) return;
    const rate = new Array(n).fill(0);
    for (const u of this.units) {
      if (!u.structure || u.dead || u.side < 0 || !u.income || (u.income.skirmish && this.campaign)) continue;
      for (const [s, part] of this.incomeShares(u))
        if (s < n) rate[s] += (u.income.value * part * this.incomeMod(u, s)) / Math.max(1e-3, u.income.every);
    }
    losingSideBonus(
      [...byTeam.values()].map(g => ({ players: g, earn: g.reduce((a, s) => a + rate[s], 0), paid: true })),
      s => rate[s],
      k * span,
      (s, g) => {
        const v = g * ((this.mods[s] && this.mods[s].credit) ?? 1);
        this.credits[s] += v;
        if (this.earned) this.earned[s] += v;
      },
      s => this.beaten.has(this.team[s])
    );
  }

  updateEconomy(dt) {
    if (this.shooter) this.shooter.income(dt);
    else if (!this.campaign && (this.bonusTimer = (this.bonusTimer ?? 0.5) - dt) <= 0) {
      this.bonusTimer += 0.5;
      this.losingTeamBonus(0.5);
    }
    for (const u of this.units) {
      if (u.dead || u.side < 0) continue;
      if (!u.structure) {
        if (u.heals && !u.inside) this.tickHeals(u, dt);
        continue;
      }
      // a map structure of the wild side (neutral or hostile) earns for no one
      if (
        u.income &&
        u.side < this.wild &&
        !this.shooter &&
        !(u.income.skirmish && this.campaign) &&
        (u.income.timer += dt) >= u.income.every
      ) {
        u.income.timer -= u.income.every;
        for (const [s, part] of this.incomeShares(u)) {
          const g = u.income.value * part * this.incomeMod(u, s) * this.mods[s].credit;
          this.credits[s] += g;
          if (this.earned) this.earned[s] += g;
        }
      }
      if (u.heals) this.tickHeals(u, dt);
    }
    this.queues.forEach((qs, side) => {
      for (const list of [qs.units, qs.upgrades]) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i].from && list[i].from.dead) this.cancel(side, list, i);
        const q = list[0];
        if (!q || (q.left -= dt) > 0) continue;
        list.shift();
        if (isUpgrade(q.type)) {
          this.grant(side, q.type);
          if (this.campaign && q.type.behaviors().has('DUMMY_UPGRADE'))
            (this.builtUpgrades ||= []).push({ type: q.type.name, owner: this.factions[side] });
        } else {
          if (!this.onCompanyTrained?.(side, q.type)) this.ready[side].push(q.type);
        }
        if (this.onReady) this.onReady(side, q.type);
      }
    });
    for (const site of this.sites) {
      if (site.padHolder) site.padHolder.visible = !site.structure;
      const b = site.building;
      if (b && !site.base && !this.ally(site.point.side, b.side)) {
        site.building = null;
        continue;
      }
      if (b && !b.done && (b.left -= dt) <= 0) {
        b.done = true;
        this.finishSite(site, b.uc, b.side);
      }
    }
  }

  craftOf(typeName) {
    const type = db.type(typeName),
      craft = type && db.type(type.str('Company_Transport_Unit') || '');
    const variant = craft && (db.type(craft.str('Landing_Transport_Variant')) || craft),
      file = craft && landingModel(craft, variant);
    return file ? { file, scale: variant.num('Scale_Factor', craft.num('Scale_Factor', 1)) } : null;
  }

  async landingCraft(typeName) {
    const type = db.type(typeName),
      craft = type && db.type(type.str('Company_Transport_Unit') || ''),
      variant = craft && (db.type(craft.str('Landing_Transport_Variant')) || craft),
      file = craft && landingModel(craft, variant),
      inst = file && (await loadModel(file).catch(() => null));
    if (!inst) return null;
    const [land, off] = await Promise.all(['LAND', 'TAKEOFF'].map(k => Promise.resolve(loadALA(animName(file, k))).catch(() => null)));
    return { inst, land, off, scale: variant.num('Scale_Factor', craft.num('Scale_Factor', 1)) };
  }

  // The landing transport comes in on a spawn turn (see spawnTurn): its craft squad, unit and place in the
  // transports list are added in the order the reinforcements were called, between the same two ticks everywhere.
  reinforce(side, typeName, x, y, heading = 0, landed = null, opts = null) {
    const turn = this.spawnTurn(),
      out = this.reinforceOn(turn, side, typeName, x, y, heading, landed, opts);
    out.then(turn.done, turn.done);
    return out;
  }

  async reinforceOn(turn, side, typeName, x, y, heading = 0, landed = null, opts = null) {
    const cargo = opts?.cargo || null;
    if (!landed && !cargo) this.onReinforce?.(this.factions[side], typeName);
    const type = db.type(typeName),
      craft = type && db.type(type.str('Company_Transport_Unit') || '');
    const pending = type && !landed && !cargo ? new LandSquad(this, type, side, { arriving: true }) : null;
    if (pending) {
      // a placeholder member, so the arriving company counts as alive; the squad's health and shield sums skip it
      pending.members = [0];
      this.squads.push(pending);
    }
    const unpend = () => {
      if (pending) this.squads = this.squads.filter(q => q !== pending);
    };
    const variant = craft && (db.type(craft.str('Landing_Transport_Variant')) || craft);
    const file = craft && landingModel(craft, variant),
      inst = file && (await loadModel(file).catch(() => null));
    const [land, off] = inst
      ? await Promise.all(['LAND', 'TAKEOFF'].map(k => Promise.resolve(loadALA(animName(file, k))).catch(() => null)))
      : [null, null];
    await turn.ready;
    if (pending && this.planetary?.cutOff(side)) {
      unpend();
      return null;
    }
    if (!inst) {
      // what comes next takes turns of its own
      turn.done();
      if (landed) return null;
      if (cargo) {
        await cargo(null);
        return null;
      }
      const q = this.spawn(typeName, x, y, heading, side, null, null, opts?.vehicleMembers);
      Promise.resolve(q).then(unpend, unpend);
      return q;
    }
    const holder = new THREE.Group();
    holder.add(inst.root);
    const kinds = opts?.vehicleMembers || companyMembers(type);
    // Reserve in call order before launching into orbit, so the flight, animation
    // and company all use the same destination even when flights arrive out of order.
    if ((this.orbitalLaunch || opts?.vehicleMembers) && !landed && !cargo) {
      const spot = this.companyLandingSpot(side, x, y, kinds);
      x = spot.x;
      y = spot.y;
    }
    const airborne = kinds.length > 0 && kinds.every(k => /flying/i.test(k.str('MovementClass')));
    const above = airborne ? Math.min(...kinds.map(k => k.num('Hover_Offset', 0))) : 0;
    holder.position.set(x, y, heightAt(this.terrain, x, y) + above);
    holder.rotation.z = heading + Math.PI / 2;
    holder.scale.setScalar(variant.num('Scale_Factor', craft.num('Scale_Factor', 1)));
    holder.userData.casts = true;
    this.scene.add(holder);
    const t = {
      holder,
      inst,
      stage: 'land',
      off,
      anim: land ? new AnimState(inst, land, {}) : null,
      side,
      typeName,
      x,
      y,
      heading,
      wait: 0,
      hold: opts?.hold ?? this.reinforcementHold(side),
      interval: opts?.interval ?? this.deployInterval(side),
      airborne: cargo ? false : airborne,
      cargo,
      vehicleMembers: opts?.vehicleMembers,
      ramp: opts?.ramp ?? 0,
      onLeave: opts?.onLeave || null,
      onLost: opts?.onLost || null,
      keepOpen: opts?.keepOpen || null
    };
    if (t.anim) t.anim.pose();
    t.pending = pending;
    const untargetable = !variant.bool('Is_Valid_Target', craft.bool('Is_Valid_Target', true));
    const cs = new LandSquad(this, craft, side, { structure: true, craft: true });
    const cu = (t.craft = landUnit({
      type: craft,
      squad: cs,
      off: { x: 0, y: 0 },
      holder,
      inst,
      x,
      y,
      z: holder.position.z,
      heading,
      speed: 0,
      turn: 0,
      path: [],
      anims: {},
      anim: null,
      animKind: '',
      side,
      dead: false,
      gone: false,
      target: null,
      structure: true,
      site: null,
      queue: [],
      builds: [],
      income: null,
      isBase: false,
      maxHealth: landHealth(craft, 300),
      health: landHealth(craft, 300),
      maxShield: 0,
      shield: 0,
      armor: craft.str('Armor_Type'),
      aimZ: 20,
      range: 0,
      weapon: null,
      turret: null,
      kind: 'VEHICLE',
      hitRadius: TRANSPORT_RADIUS,
      captures: false,
      inaccuracy: [],
      untargetable,
      invulnUntil: untargetable ? Infinity : 0
    }));
    cs.members.push(cu);
    if (!landed && !cargo) this.orbitalLaunch?.(t);
    if (!t.inOrbit) {
      this.registerUnit(cu);
      this.squads.push(cs);
    }
    this.transports.push(t);
    if (landed) {
      if (t.anim) t.anim.step(1e4);
      t.hold = 0;
      t.landing = true;
      t.stage = 'unload';
      t.out = true;
      if (landed.interval > 0) t.interval = landed.interval;
      t.wait = landed.wait ?? t.interval;
      t.queue = landed.units.filter(u => !u.dead);
      for (const u of t.queue) {
        u.inside = cu;
        u.holder.visible = false;
      }
    }
    return t;
  }

  companyLandingSpot(side, x, y, kinds) {
    const requested = { x, y };
    const occupied = (px, py) =>
      this.transports.some(
        other => !other.craft.dead && other.stage !== 'leave' && Math.hypot(other.x - px, other.y - py) < LANDING_CLEARANCE
      );
    if (!occupied(x, y)) return requested;
    const point = this.reinforcementPointAt(side, x, y);
    if (!point) return requested;
    const vehicle = kinds.find(kind => !/infantry|flying/i.test(kind.str('MovementClass')) && !inCategory(kind, 'INFANTRY'));
    const need = vehicle ? this.needOf(vehicle.str('MovementClass'), 2) : 1;
    const origin = this.isOpen(x, y, need) ? requested : this.nearestOpen(x, y, need);
    if (!origin) return requested;

    // Search nearby rings in a fixed order on every peer. Keep the original
    // queue when the pad has only one reachable landing spot.
    for (let ring = 1; ring <= 3; ring++) {
      const radius = ring * (LANDING_CLEARANCE + CELL);
      const samples = 12 * ring;
      for (let i = 0; i < samples; i++) {
        const angle = (i * 2 * Math.PI) / samples;
        const px = x + radius * Math.cos(angle);
        const py = y + radius * Math.sin(angle);
        if (Math.hypot(px - point.x, py - point.y) > point.enable || !this.inPlay(px, py) || occupied(px, py)) continue;
        if (!this.isOpen(px, py, need) || !this.sameZone(origin.x, origin.y, px, py, need) || this.reinforcementBlocked(side, px, py))
          continue;
        if (
          this.units.some(
            unit =>
              !unit.dead && !unit.inside && !unit.flies && Math.hypot(unit.x - px, unit.y - py) < TRANSPORT_RADIUS + (unit.hitRadius || 0)
          )
        )
          continue;
        return { x: px, y: py };
      }
    }
    return requested;
  }

  transportNear(transport) {
    return this.transports.some(
      other =>
        other !== transport &&
        !other.craft.dead &&
        (other.landing || other.stage === 'unload') &&
        other.stage !== 'leave' &&
        Math.hypot(other.x - transport.x, other.y - transport.y) < LANDING_CLEARANCE
    );
  }
  holdInTransport(t, q) {
    const all = (q.mates || [q]).flatMap(s => s.members).filter(u => !u.dead && !u.inside),
      held = all.slice(1);
    for (const u of held) {
      u.inside = t.craft;
      u.holder.visible = false;
    }
    return held;
  }
  loseInTransport(u) {
    if (!u || u.dead) return;
    u.dead = u.gone = true;
    u.health = 0;
    u.inside = null;
    u.target = null;
    this.unstamp(u);
    if (u.holder) this.scene.remove(u.holder);
    const q = u.squad;
    if (q) q.members = q.members.filter(m => m !== u);
  }
  leaveTransport(t, u) {
    if (!u || u.dead || u.inside !== t.craft) return;
    u.inside = null;
    u.x = t.x;
    u.y = t.y;
    u.z = heightAt(this.terrain, u.x, u.y) + (u.lift || 0) + (u.hoverZ || 0);
    u.holder.visible = !u.scriptHidden;
  }
  updateTransports(dt) {
    let k = 0;
    for (const t of this.transports) {
      if (t.inOrbit) {
        this.transports[k++] = t;
        continue;
      }
      if (t.craft.dead) {
        if (t.stage === 'land' && t.onLost) t.onLost(t);
        while (t.queue?.length) this.loseInTransport(t.queue.shift());
        if (t.stage === 'land') this.squads = this.squads.filter(q => q !== t.pending);
        this.scene.remove(t.holder);
        t.craft.gone = true;
        this.squads = this.squads.filter(q => q !== t.craft.squad);
        continue;
      }
      if (t.stage === 'land' && (t.hold > 0 || (!t.landing && !t.cargo && this.transportNear?.(t)))) {
        if (t.hold > 0) t.hold -= dt;
        this.transports[k++] = t;
        continue;
      }
      t.landing = true;
      const running = t.anim ? t.anim.step(dt) : false;
      if (t.stage === 'land' && !running && t.cargo) {
        t.stage = 'unload';
        t.wait = t.ramp || t.interval || 2;
        t.out = false;
        Promise.resolve(t.cargo(t))
          .catch(() => [])
          .then(list => {
            t.queue = (list || []).filter(u => u && !u.dead);
            for (const u of t.queue) {
              u.inside = t.craft;
              if (u.holder) u.holder.visible = false;
            }
            t.out = true;
          });
      } else if (t.stage === 'land' && !running) {
        t.stage = 'unload';
        t.wait = t.interval || 2;
        t.out = false;
        const out = this.spawn(t.typeName, t.x, t.y, t.heading, t.side, null, { x: t.x, y: t.y }, t.vehicleMembers);
        out.then(
          q => {
            this.squads = this.squads.filter(s => s !== t.pending);
            if (q && !t.airborne && this.holdInTransport) t.queue = this.holdInTransport(t, q);
            t.out = true;
            if (this.onTransportOut) this.onTransportOut(t, q);
            if (t.onOut) t.onOut(q);
          },
          () => {
            this.squads = this.squads.filter(s => s !== t.pending);
            t.out = true;
          }
        );
      } else if (t.stage === 'unload' && t.out && t.airborne) {
        this.scene.remove(t.holder);
        t.craft.dead = true;
        t.craft.gone = true;
        this.squads = this.squads.filter(q => q !== t.craft.squad);
        continue;
      } else if (t.stage === 'unload' && t.out && t.queue?.length) {
        if ((t.wait -= dt) <= 0) {
          const u = t.queue.shift();
          this.leaveTransport(t, u);
          if (t.onLeave && u && !u.dead) t.onLeave(u, t);
          t.wait = t.interval || 2;
        }
      } else if (t.stage === 'unload' && t.out && !(t.keepOpen && t.keepOpen())) {
        t.stage = 'leave';
        t.anim = t.off ? new AnimState(t.inst, t.off, {}) : null;
      } else if (t.stage === 'leave' && !running) {
        this.scene.remove(t.holder);
        t.craft.dead = true;
        t.craft.gone = true;
        this.squads = this.squads.filter(q => q !== t.craft.squad);
        continue;
      }
      this.transports[k++] = t;
    }
    this.transports.length = k;
  }

  positionSpawnedUnit(unit) {
    // Invasions check the 3D capture radius before the first movement update.
    unit.z = unit.scriptZ ?? heightAt(this.terrain, unit.x, unit.y) + (unit.lift || 0) + (unit.hoverZ || 0);
    unit.holder.position.set(unit.x, unit.y, unit.z);
  }

  // Whether the soldiers of a side take orders one by one.
  isSingleSide(side) {
    return this.singleUnits && !!this.isHumanSide?.(side);
  }

  async spawn(typeName, x, y, heading = 0, side = 0, saved = null, from = null, vehicleMembers = null, unitEra = null) {
    const type = db.type(typeName);
    // Older saves can contain spent projectiles in squad slots. Keep the slot empty without replaying the effect.
    if (!type || isLandProjectile(type)) return null;
    let kinds = vehicleMembers || companyMembers(type);
    let riders;
    if (saved) {
      const kept = saved.filter(m => db.type(m.type));
      kinds = kept.map(m => db.type(m.type));
      riders = kept.map(m => (m.rider && db.type(m.rider)) || null);
    } else {
      const body = k => db.type(k.str('Unique_Ground_Unit').trim());
      riders = kinds.map(k => (body(k) ? k : null));
      kinds = kinds.map(k => body(k) || k);
    }
    const stand = k => !!k.str('Lua_Script') && !hasSelection(k);
    const lone = !saved && kinds.some(k => k !== kinds[0]) ? kinds.map(stand) : kinds.map(() => false);
    const pack = kinds.filter((k, n) => !lone[n]).length,
      alone = kinds.length - pack;
    const solo = !saved && kinds.length > 1 && (!!this.shooter || this.isSingleSide(side));
    const max = saved ? 0 : solo ? 1 : type.num('Max_Squad_Size', 0),
      per = max > 0 ? max : Math.max(1, pack),
      sizes = saved || solo ? null : squadSizes(type, pack),
      seats = sizes && seatsOf(sizes),
      packs = sizes ? sizes.length : pack ? Math.ceil(pack / per) : 0,
      groups = Math.max(1, packs + alone);
    const company = ++COMPANY_ID,
      squads = Array.from(
        { length: groups },
        () => new LandSquad(this, type, side, { company, forming: true, unitEra: battleEra(unitEra) })
      );
    this.spawning = squads;
    const slots = [];
    for (let n = 0, p = 0, a = 0; n < kinds.length; n++)
      slots.push(
        lone[n]
          ? { gi: packs + a++, i: 0, inGroup: 1 }
          : seats
            ? seats[p++]
            : { gi: Math.floor(p / per), i: p % per, inGroup: Math.min(per, pack - Math.floor(p++ / per) * per) }
      );
    // How many members each squad gets once its models load, for scripts that count a squad right after spawning it.
    for (const s of slots) squads[s.gi].expected = (squads[s.gi].expected || 0) + 1;
    const foot = kinds[0] && /infantry/i.test(kinds[0].str('MovementClass'));
    const gap = foot ? 14 : 55,
      cols = foot ? 3 : per,
      apart = foot ? gap * (solo ? 1.1 : 4.5) : 60;
    // The members are made one after another in the order Company_Units lists them, never in the order their models
    // and animations happen to finish loading: the unit list, the unit ids, the random numbers each member draws and
    // where it finds room all follow that order, and in a multiplayer battle it must be the same on every machine.
    // The loads run together first; the spawn turn keeps spawns asked for together in the order they were asked for,
    // and the lockstep does not run the next tick while one is still loading (spawnsPending).
    const turn = this.spawnTurn();
    try {
      const assets = await Promise.all(kinds.map(t => memberAssets(t, this.fixed, this.map)));
      await turn.ready;
      const place = (t, n) => {
        const { gi, i, inGroup } = slots[n],
          squad = squads[gi],
          side0 = (gi - (groups - 1) / 2) * apart;
        const { data, anims } = assets[n];
        let inst = null;
        try {
          inst = data ? buildModel(data, { teamColor: this.teamColorFor(side, t) }) : null;
        } catch {
          inst = null;
        }
        if (!inst) return;
        const [idle, move, attack, die] = anims;
        const off = { x: -Math.floor(i / cols) * gap, y: ((i % cols) - (Math.min(cols, inGroup) - 1) / 2) * gap };
        const c = Math.cos(heading),
          s = Math.sin(heading);
        const holder = new THREE.Group();
        holder.add(inst.root);
        holder.scale.setScalar(t.num('Scale_Factor', 1));
        holder.userData.casts = true;
        this.scene.add(holder);
        if (this.prepare) this.prepare(holder);
        const u = landUnit({
          type: t,
          squad,
          off,
          holder,
          inst,
          x: x + c * off.x - s * (off.y + side0),
          y: y + s * off.x + c * (off.y + side0),
          z: 0,
          heading,
          speed: /LOCOMOTOR/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior'))
            ? t.num('Max_Speed', 1) * LOGIC_FPS * landSpeedFactor()
            : 0,
          turn: t.num('Max_Rate_Of_Turn', 10) * LOGIC_FPS * DEG * landSpeedFactor(),
          path: [],
          anims: { idle, move, attack, die },
          anim: null,
          animKind: '',
          side,
          dead: false,
          gone: false,
          target: null,
          untargetable: !acceptsLandFire(t),
          repath: 0,
          maxHealth: landHealth(t, 50),
          health: landHealth(t, 50),
          maxShield: t.num('Shield_Points', 0),
          shield: t.num('Shield_Points', 0),
          armor: t.str('Armor_Type'),
          aimZ: t.num('Ranged_Target_Z_Adjust', 6),
          range: t.num('Targeting_Max_Attack_Distance', 140),
          weapon: null,
          turret: null,
          kind: inCategory(t, 'INFANTRY')
            ? 'INFANTRY'
            : inCategory(t, 'AIR')
              ? 'AIR'
              : inCategory(t, 'STRUCTURE')
                ? 'STRUCTURE'
                : 'VEHICLE',
          hitRadius: t.num('Custom_Soft_Footprint_Radius', 0) || Math.max(4, t.num('Select_Box_Scale', 12) * 0.3),
          // as the engine: every type counts toward a capture point unless it sets Influences_Capture_Point to no
          captures: t.str('Influences_Capture_Point') ? t.bool('Influences_Capture_Point') : true,
          lift: /hover|flying/i.test(t.str('MovementClass')) ? t.num('Hover_Offset', 0) : 0,
          flies: /flying/i.test(t.str('MovementClass')),
          hoverH: /LOCOMOTOR/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior')) ? t.num('Hover_Height', 0) : 0,
          hoverZ: 0,
          hoverState: 0,
          crusher: /SQUASH/i.test(t.str('LandBehavior')) || /crusher/i.test(t.str('Property_Flags')),
          supercrusher: t.bool('Is_Supercrusher'),
          squashable: t.bool('Is_Squashable'),
          squashableBig: t.bool('Is_Squashable_By_Supercrusher'),
          minRange: t.num('Targeting_Min_Attack_Distance', 0),
          inaccuracy: t.tuples('Targeting_Fire_Inaccuracy').map(([c, v]) => [c.toUpperCase(), parseFloat(v)])
        });
        const turret = typeTurret(t, inst);
        if (turret) u.turret = turret;
        this.arm(u, t, u.side, () => simRandom() * 1.2);
        if (u.crusher) {
          const cm = inst.meshByName.get('CRUSHER');
          if (cm) {
            const bb = new THREE.Box3().setFromObject(cm);
            if (!bb.isEmpty()) u.crushR = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y) * 0.5 * holder.scale.x;
          }
        }
        if (u.weapon) this.muzzlesOf(u, t, inst);
        if (u.turret && u.turret.barrel && u.turret.barrel !== u.turret.bone && u.weapon && u.weapon.muzzles[0]) {
          const T = u.turret,
            best = liftOf(holder, T.barrel, u.weapon.muzzles[0].bone, T.pitchAxis);
          if (best && Math.abs(best.dz) > 0.05) {
            T.pitchAxis = best.i;
            T.pitchSign = Math.sign(best.dz);
          }
          T.restUp = Math.abs(t.vec ? t.vec('Turret_Deployed_Rest_Angle', [0, 0, 0])[1] || 0 : 0) * DEG;
          for (const { bone: muzzle } of u.weapon.muzzles) {
            const barrel = muzzle.parent && muzzle.parent !== T.bone ? muzzle.parent : null,
              length = barrel ? muzzle.position.length() : 0;
            if (!(length > 0.5) || T.kicks?.some(kick => kick.bone === barrel)) continue;
            (T.kicks ||= []).push({
              bone: barrel,
              dir: muzzle.position.clone().normalize().applyQuaternion(barrel.quaternion),
              len: length * BARREL_KICK.share,
              at: -99,
              base: new THREE.Vector3(),
              out: null
            });
          }
        }
        if (t.has('Turret_Targets_Ground_Vehicles') || t.has('Turret_Targets_Anything_Else')) {
          const rank = k => t.num('Turret_Targets_' + k, 9999);
          u.ranks = {
            VEHICLE: rank('Ground_Vehicles'),
            INFANTRY: rank('Ground_Infantry'),
            AIR: rank('Air_Vehicles'),
            ELSE: rank('Anything_Else')
          };
        }
        const rocket = landAbilities(t).some(d => d.kind === 'ROCKET_ATTACK');
        if (!rocket || !u.weapon)
          for (const name of t.list('HardPoints')) {
            const h = db.hardpoint(name),
              P = h && db.type(h.str('Fire_Projectile_Type'));
            if (!P) continue;
            (u.guns ||= []).push(this.hardpointGun(u, inst, name, h, P, true));
          }
        for (const g of u.guns || [])
          if (g.turret && !g.turret.bone && inst.bone) {
            const b = inst.bone(g.turret.name);
            if (b) {
              g.turret.bone = b;
              g.turret.base = b.quaternion.clone();
            }
          }
        // A lone forward hardpoint gun becomes the unit's weapon. In Battlefront a soldier always carries its
        // blaster as a weapon even when the mod gives it a turning upper body (a turret bone) or hangs the gun
        // model on the hand (its rest pose points anywhere: the soldier rig aims it), so players and bots fire it
        // like any other soldier's gun: the forward gun, or else the first one that shoots bolts.
        const carried = this.shooter && u.kind === 'INFANTRY';
        let lone =
          u.guns && !u.weapon && (!u.turret || carried)
            ? u.guns.findIndex(g => !g.turret && Math.abs(g.facing) < 30 * DEG && (!rocket || g.modes & 1))
            : -1;
        if (lone < 0 && carried && u.guns && !u.weapon)
          lone = u.guns.findIndex(g => {
            const c = categoryOf(g.proj);
            return !g.turret && g.speed > 0 && c !== CAT.GRENADE && c !== CAT.LIGHT_SABER && (!rocket || g.modes & 1);
          });
        if (lone >= 0) {
          u.weapon = u.guns.splice(lone, 1)[0];
          if (!u.guns.length) u.guns = null;
        }
        if (u.turret && !u.weapon && u.guns) seatGunsOnTurret(u, holder);
        this.attachHardpointModels(u, t, inst, side);
        if (t.sub) {
          const ab = t.sub('Abilities').flatMap(a => a.all('Absorb_Blaster_Ability'))[0];
          u.deflects = t
            .sub('Abilities')
            .flatMap(a => a.all('Redirect_Blaster_Ability'))
            .filter(rb => rb.num('Redirect_Chance', 0) + rb.num('Block_Chance', 0) > 0)
            .map(rb => ({
              name: (rb.attrs.Name || '').toUpperCase(),
              on: !/^(no|false)$/i.test(rb.val('Initially_Enabled')),
              back: rb.num('Redirect_Chance', 0),
              block: rb.num('Block_Chance', 0),
              arc: (rb.num('Reaction_Arc_In_Degrees', 180) * DEG) / 2,
              turn: Math.min(180, Math.max(0, rb.num('Max_Projectile_Redirection_Angle_In_Degrees', 180))) * DEG,
              cats: rb
                .val('Applicable_Unit_Categories')
                .split(/[\s,|]+/)
                .filter(Boolean)
                .map(c => c.toUpperCase()),
              types: rb
                .val('Applicable_Unit_Types')
                .split(/[\s,|]+/)
                .filter(Boolean)
                .map(c => c.toUpperCase()),
              excluded: rb
                .val('Excluded_Unit_Types')
                .split(/[\s,|]+/)
                .filter(Boolean)
                .map(c => c.toUpperCase()),
              sfx: rb.val('SFXEvent_Activate')
            }));
          u.deflect = u.deflects.some(d => d.on);
          if (ab && ab.num('Absorb_Chance', 0) > 0)
            u.absorb = {
              chance: ab.num('Absorb_Chance', 0),
              part: ab.num('Damage_Absorb_Percentage', 0),
              sfx: ab.val('SFXEvent_Activate'),
              color: (ab.val('Owner_Light_Effect_Color') || '').split(',').map(parseFloat),
              secs: ab.num('Owner_Light_Effect_Duration', 0.5)
            };
        }
        if (t.num('Num_Garrison_Slots', 0) > 0) hostOf(u);
        {
          const at = t.list('Land_Damage_Thresholds').map(Number),
            sfx = t.list('Land_Damage_SFX');
          if (at.length > 1 && sfx.length) u.wear = { at, sfx, stage: 0 };
        }
        const o = u.kind === 'STRUCTURE' || this.isOpen(u.x, u.y) ? null : this.nearestFree(u);
        if (o) {
          u.x = o.x;
          u.y = o.y;
        }
        const sv = saved && saved[n],
          kept = !!sv && Number.isFinite(sv.hp);
        if (sv) {
          u.x = sv.x;
          u.y = sv.y;
          u.heading = sv.h;
          u.health = kept ? Math.max(0, sv.hp) : u.maxHealth;
          u.shield = kept ? Math.max(0, sv.sh || 0) : Math.min(u.maxShield, sv.sh || 0);
          if (sv.o) u.off = { x: sv.o[0], y: sv.o[1] };
          if (kept) {
            u.restoring = true;
            (this.restored ||= { units: [], ready: false }).units.push(u);
          }
        }
        if (u.flies) u.captures = false;
        {
          const dm = this.mods[side];
          if (dm && dm.health !== 1) {
            u.maxHealth *= dm.health;
            if (!kept) u.health *= dm.health;
          }
          if (dm && dm.shield !== undefined && dm.shield !== 1 && u.maxShield > 0) {
            u.maxShield *= dm.shield;
            if (!kept) u.shield *= dm.shield;
          }
        }
        this.setAnim(u, 'idle');
        u.mod = { speed: 1, taken: 1, delay: 1, dealt: 1, energy: 1, energyInterval: 1, shieldRegen: 1, shieldInterval: 1, noDiminish: false };
        u.ghost = inst.meshByName.get('STEALTH') || null;
        if (u.ghost) u.ghost.visible = false;
        const walksAsFoot = /infantry/i.test(t.str('MovementClass')) || inCategory(t, 'INFANTRY');
        u.foot = walksAsFoot;
        // In the shooter a turret walker that only paths like infantry is driven and crewed as a vehicle with its own guns.
        if (this.shooter && u.foot && turretWalker(t)) u.foot = false;
        // In the shooter every soldier on foot takes posts, also a foot class the data files as a vehicle.
        if (this.shooter && u.foot && !u.flies) u.captures = true;
        u.body = u.foot ? 5.5 : Math.min(30, Math.max(12, u.hitRadius * 0.9));
        const span = inst.box ? Math.max(inst.box.max.x - inst.box.min.x, inst.box.max.y - inst.box.min.y) * holder.scale.x : Infinity;
        u.need = this.needOf(t.str('MovementClass'), walksAsFoot || span <= CELL ? 1 : 2);
        u.abilityKinds = new Set();
        u.heals = landHeals(t);
        if (!u.heals.length) u.heals = undefined;
        u.needsDeploy = landAbilities(t).some(d => d.kind === 'DEPLOY');
        u.stopTurn = t.num('Stopped_Rate_Of_Turn', 0) > 0 ? t.num('Stopped_Rate_Of_Turn', 0) * LOGIC_FPS * DEG : u.turn;
        {
          u.preTurns = t.bool('Has_Pre_Turn_Anim');
          for (const K of ['TURNL', 'TURNR', ...(u.preTurns ? ['TURNL_HALF', 'TURNR_HALF', 'TURNL_QUARTER', 'TURNR_QUARTER'] : [])])
            variants(t, K, this.map);
        }
        if (t.bool('Walk_Transition')) {
          u.walkTrans = true;
          for (const K of ['MOVESTART', ...WALK_ENDS]) variants(t, K, this.map);
        }
        if (landAbilities(t).length)
          for (const K of [
            'DEPLOY',
            'UNDEPLOY',
            'FL_ATTACK',
            'FW_ATTACK',
            'FTK_ATTACK',
            'FTK_HOLD',
            'FTK_RELEASE',
            'BLOCK_BLASTER',
            'REDIRECT_BLASTER'
          ])
            variants(t, K, this.map);
        for (const d of landAbilities(t))
          if (d.kind === 'DEPLOY_TROOPERS') {
            for (const K of ['ROPE_DROP', 'TROOPDROP', 'ROPE_LIFT']) variants(t, K, this.map);
            const S = db.type(d.node.val('Spawned_Object_Type')),
              kinds = S
                ? S.has('Company_Units')
                  ? S.list('Company_Units')
                      .map(n => db.type(n))
                      .filter(Boolean)
                  : [S]
                : [];
            for (const k of new Set(kinds)) for (const K of ['ROPESLIDE', 'ROPELAND']) variants(k, K, this.map);
          }
        for (const def of landAbilities(t)) {
          u.abilityKinds.add(def.kind);
          if (!squad.abilityState(def.kind))
            squad.abilities.push({
              def,
              active: false,
              left: 0,
              cooldown: 0,
              auto: !!(def.autofire && this.autofireSides?.has(squad.side)),
              pend: !!def.byDefault
            });
        }
        if (squad.scriptDespawned) {
          this.scene.remove(holder);
          return;
        }
        if (squad.scriptPosition) {
          const p = squad.scriptPosition;
          if (!p.preserveFormation) {
            u.x = p.x;
            u.y = p.y;
          }
          if (p.z !== undefined && (u.flies || p.z >= SPACE_LAYER / 2)) {
            u.z = p.z;
            u.scriptZ = p.z;
          }
          const offMap = !(p.x >= 0 && p.y >= 0 && p.x <= (this.n - 1) * 20 && p.y <= (this.n - 1) * 20);
          if (offMap) u.inside = { x: p.x, y: p.y, z: p.z || 0, aimZ: 0, away: true };
        }
        if (squad.scriptHeading !== undefined) u.heading = squad.scriptHeading;
        if (squad.scriptHidden !== undefined) u.scriptHidden = squad.scriptHidden;
        this.positionSpawnedUnit(u);
        holder.rotation.z = u.heading + FACING;
        holder.visible = !u.scriptHidden && !u.inside;
        if (squad.scriptAnimation) this.playOnce(u, squad.scriptAnimation.kind, squad.scriptAnimation.loop, squad.scriptAnimation.index);
        squad.members.push(u);
        this.registerUnit(u);
        for (const n of this.owned[side] || []) {
          const up = db.type(n);
          if (up) this.applyUpgrade(u, up);
        }
        this.syncCombatBonuses();
        if (riders[n]) {
          u.rider = riders[n];
          const h = this.bonusSource(u.rider, side, u);
          if (h) h.carried = true;
        }
      };
      for (let n = 0; n < kinds.length; n++) {
        // a single player battle spreads a big spawn over frames; the order stays the same
        if (!this.fixed && this.sliceOver()) await this.nextSlice();
        place(kinds[n], n);
      }
      const made = squads.filter(q => q.members.length);
      for (const squad of made) {
        if (
          squad.selectable === undefined &&
          !hasSelection(type) &&
          squad.members.every(member => member.untargetable && !hasSelection(member.type))
        ) {
          squad.selectable = false;
          // Keep hidden noncombat helpers out of task forces and free orders.
          if (
            !type.str('Create_Team_Type').trim() &&
            !hasCombatBehavior(type) &&
            squad.members.every(
              member =>
                !member.weapon && !member.guns?.length && !member.type.bool('Is_Valid_Target', true) && !hasCombatBehavior(member.type)
            )
          )
            squad.loose = true;
        }
        squad.full = Math.max(
          squad.full,
          squad.members.reduce((a, u) => a + u.maxHealth, 0)
        );
        squad.mates = made;
        squad.roster = squad.members.map(u => ({ type: u.type.name, ...(u.rider ? { rider: u.rider.name } : {}), o: [u.off.x, u.off.y] }));
        this.squads.push(squad);
      }
      if (type.has('Company_Units') && made[0])
        this.carryBonuses(
          type,
          made[0].members[0],
          made.flatMap(q => q.members.flatMap(u => (u.rider ? [u.type, u.rider] : [u.type])))
        );
      if (this.shooter && !saved) for (const q of made) this.shooter.made(q);
      const exits = saved ? [] : this.unloadGrid(made, x, y, heading, from);
      for (const q of squads) q.forming = false;
      this.walkOut(exits, heading);
      for (const q of made)
        if (q.scriptQueue) {
          const list = q.scriptQueue;
          q.scriptQueue = null;
          for (const go of list) go();
        }
      return made[0] || squads[0];
    } finally {
      turn.done();
    }
  }

  // A turn for something the simulation adds once its files have loaded (a company, a landing transport). Turns are
  // handed out when it is asked for, inside a tick, so the same on every machine; each waits for the turns before it,
  // whichever of their loads finish first. While any is out the land lockstep holds the next tick (spawnsPending),
  // so what it adds comes in between the same two ticks everywhere.
  spawnTurn() {
    const before = this.spawnTail || null;
    let release;
    const mine = new Promise(r => (release = r));
    this.spawnTail = mine;
    this.spawnsPending = (this.spawnsPending || 0) + 1;
    let open = true;
    return {
      ready: before || Promise.resolve(),
      done: () => {
        if (!open) return;
        open = false;
        this.spawnsPending--;
        if (this.spawnTail === mine) this.spawnTail = null;
        release();
      }
    };
  }

  unloadGrid(made, x, y, heading, from = null) {
    const entries = [],
      exits = [];
    for (const q of made) {
      if (q.scriptPosition) return exits;
      const m = q.members.filter(u => !u.dead && !u.inside);
      if (!m.length) continue;
      if (m.length > 1 && m.every(u => u.foot && !u.flies && /LAND_TEAM_INFANTRY_LOCOMOTOR/i.test(u.type.str('LandBehavior')))) {
        let X = 0,
          Y = 0,
          gap = 0;
        for (const u of m) {
          X = Math.max(X, soldierExtent(u, 'X'));
          Y = Math.max(Y, soldierExtent(u, 'Y'));
          gap = Math.max(gap, u.type.num('FormationSpacing', 0) * 20);
        }
        const cols = Math.ceil(Math.sqrt(m.length)),
          rows = Math.ceil(m.length / cols);
        entries.push({ units: m, cx: 1.5 * (rows * (2 * X + gap) - gap), cy: 1.5 * (cols * (2 * Y + gap) - gap) });
      } else
        for (const u of m) {
          // A structure that cannot move stands where it was put, as spawn() keeps it: Coruscant's vault mission
          // places its power-node terminals in the reactor pit, where a search for open ground took them far away.
          if (u.kind === 'STRUCTURE' && !(u.speed > 0)) continue;
          const g = u.type.num('FormationSpacing', 0) * 20;
          entries.push({ units: [u], cx: 2 * soldierExtent(u, 'X') + g, cy: 2 * soldierExtent(u, 'Y') + g });
        }
    }
    const n = entries.length;
    if (!n) return exits;
    const cx = Math.max(...entries.map(e => e.cx)),
      cy = Math.max(...entries.map(e => e.cy)),
      S = Math.sqrt(Math.max(400, n * cx * cy * 1.8)),
      per = Math.max(1, Math.floor(S / cy)),
      rows = Math.ceil(n / per),
      c = Math.cos(heading),
      s = Math.sin(heading),
      placed = [];
    // others are kept clear of where they will stand, not where they are now: a unit still walking out of the same
    // structure would otherwise be given the same spot and the two stop short of each other in the doorway
    const standsAt = body => body.path?.[body.path.length - 1] || body;
    for (const q of this.squads) {
      if (made.includes(q) || q.structure || !q.members.length) continue;
      if (q.box) {
        const at = standsAt(q.box);
        if ((at.x - x) ** 2 + (at.y - y) ** 2 <= (S + 400) ** 2) placed.push({ x: at.x, y: at.y, r: q.box.slack + 15 });
        continue;
      }
      for (const u of q.members) {
        if (u.dead || u.inside || u.flies) continue;
        const at = standsAt(u);
        if ((at.x - x) ** 2 + (at.y - y) ** 2 <= (S + 400) ** 2)
          placed.push({ x: at.x, y: at.y, r: Math.max(10, u.hitRadius || 0, Math.hypot(hardExtent(u, 'X'), hardExtent(u, 'Y'))) });
      }
    }
    entries.forEach((e, i) => {
      const r = Math.floor(i / per),
        cnt = Math.min(per, n - r * per),
        fx = ((rows - 1) / 2 - r) * cx,
        fy = ((i % per) - (cnt - 1) / 2) * (S / cnt);
      const gx = x + c * fx - s * fy,
        gy = y + s * fx + c * fy,
        need = Math.max(...e.units.map(u => u.need || 1)),
        room = Math.min(e.cx, e.cy) / 2,
        // kept as far apart as unit collisions keep them, so none is sent to a spot another already stands on
        reach = Math.hypot(e.cx, e.cy) / 2,
        free = (px, py) => this.isOpen(px, py, need) && !placed.some(p => (p.x - px) ** 2 + (p.y - py) ** 2 < (p.r + reach) ** 2);
      let at = null;
      for (let ring = 0; !at && ring <= 6; ring++)
        for (let k = 0; k < (ring ? 8 * ring : 1) && !at; k++) {
          const a = (k / (8 * ring || 1)) * Math.PI * 2,
            px = gx + Math.cos(a) * ring * room,
            py = gy + Math.sin(a) * ring * room;
          if (free(px, py)) at = { x: px, y: py };
        }
      at ||= this.nearestOpen(gx, gy, need) || { x: gx, y: gy };
      placed.push({ x: at.x, y: at.y, r: reach });
      const mx = e.units.reduce((a, u) => a + u.x, 0) / e.units.length,
        my = e.units.reduce((a, u) => a + u.y, 0) / e.units.length,
        walk = from && e.units.every(u => !u.flies && u.speed > 0),
        team = e.units.length > 1;
      for (const u of e.units) {
        let ux = at.x + u.x - mx,
          uy = at.y + u.y - my;
        if (!this.isOpen(ux, uy, u.need || 1)) {
          const o = this.nearestOpen(ux, uy, u.need || 1);
          ux = o ? o.x : at.x;
          uy = o ? o.y : at.y;
        }
        if (walk) {
          u.exitTo = { x: ux, y: uy };
          ux = from.x + (team ? u.x - mx : 0);
          uy = from.y + (team ? u.y - my : 0);
        }
        u.x = ux;
        u.y = uy;
        this.positionSpawnedUnit(u);
      }
      if (walk) exits.push({ units: e.units, at });
    });
    return exits;
  }

  walkOut(exits, heading) {
    for (const e of exits) {
      const q = e.units[0].squad;
      if (this.teamOf(q)) this.order(q, e.at.x, e.at.y, heading, true);
      else
        for (const u of e.units) {
          u.freeLeg = false;
          u.path = [{ x: u.exitTo.x, y: u.exitTo.y, free: true }];
        }
      for (const u of e.units) u.exitTo = null;
    }
  }

  async playOnce(unit, kind, loop = false, index = 0) {
    if (!kind) return;
    const animation = await animOf(unit.type, kind.toUpperCase(), index, this.map);
    if (!animation || unit.dead) return;
    unit.anim = new AnimState(unit.inst, animation, { loop });
    unit.animKind = '~script';
    unit.once = 'idle';
    unit.onceEnd = loop ? Infinity : this.time + animation.duration;
  }

  extraAnim(u, name) {
    const have = u.anims[name];
    if (have !== undefined) return have || null;
    u.anims[name] = false;
    animOf(u.type, name, 0, this.map)
      .then(a => {
        u.anims[name] = a || false;
        if (a && u.animKind === name) {
          u.animKind = '';
          this.setAnim(u, name);
        } else if (a && !u.dead) u.animKind = '';
      })
      .catch(() => {});
    return null;
  }

  cast(u, KIND, seconds = 0, loop = false, rate = 1, index = 0) {
    const vs = u.dead ? null : variants(u.type, KIND, this.map),
      a = vs && vs[index % vs.length];
    if (!a) return false;
    u.anim = new AnimState(u.inst, a, { loop, speed: rate });
    u.once = null;
    u.animKind = '~cast';
    u.cast = this.time + (seconds || a.duration / rate);
    return true;
  }

  skin(u) {
    if (u.skinOf) return u.skinOf;
    const S = (u.skinOf = { tint: new THREE.Vector4(1, 1, 1, 0), ghost: 0, fade: -1 });
    u.holder.traverse(o => {
      const m = o.material;
      if (!o.isMesh || !m || !m.uniforms || !m.uniforms.tint) return;
      const before = o.onBeforeRender,
        after = o.onAfterRender;
      o.onBeforeRender = function (...x) {
        before.apply(this, x);
        if (S.tint.w !== 0 || S.ghost || S.fade >= 0) {
          const U = this.material.uniforms;
          U.tint.value = S.tint;
          if (U.ghost) U.ghost.value = S.ghost;
          if (U.dissolve) U.dissolve.value = S.fade < 0 ? 0 : this.userData.cloakPart ? 1 - S.fade : S.fade;
          this.material.uniformsNeedUpdate = true;
        }
      };
      o.onAfterRender = function (...x) {
        after.apply(this, x);
        if (S.tint.w !== 0 || S.ghost || S.fade >= 0) {
          const U = this.material.uniforms;
          U.tint.value = NO_TINT;
          if (U.ghost) U.ghost.value = 0;
          if (U.dissolve) U.dissolve.value = 0;
          this.material.uniformsNeedUpdate = true;
        }
      };
    });
    return S;
  }
  glow(u, color, seconds, pulses = 1) {
    if (!u || u.dead || !(seconds > 0)) return;
    this.glows.push({ u, color, from: this.time, until: this.time + seconds, pulses: Math.max(1, pulses) });
  }
  tickSurfaces() {
    const T = this.terrain;
    if (!this.tables || !T) return;
    for (const u of this.units) {
      let s = -1;
      if (!(u.dead || u.inside)) {
        if (u.x !== u.surfX || u.y !== u.surfY) {
          u.surfX = u.x;
          u.surfY = u.y;
          u.surfAt = surfaceAt(T, u.x, u.y);
        }
        s = u.surfAt;
      }
      if (s !== u.surface) {
        u.surface = s;
        const was = u.surf,
          now = surfaceEffect(this.tables, u.type, s);
        if (was !== now) {
          for (const [, source] of was.mods) this.dropCombatMod(u, source);
          for (const [t, source, v] of now.mods) this.combatMods(u).add(t, SURFACE_KEY, source, v);
        }
        u.surf = now;
        u.surfSt = s < 0 || u.structure ? null : surfaceStatus(this.tables, u.type, s);
        u.burnAt = this.time + u.surf.delay;
      } else if (u.surf.damage > 0 && this.time >= u.burnAt) {
        u.burnAt += u.surf.delay;
        this.hurt(u, u.surf.damage, null);
      }
      const st = u.surfSt;
      u.surfaceIcon = (st && st.icon) || '';
      const tint = st && u.holder && !this.shooter && st.tint;
      if (tint) {
        if (u.surfaceLit !== tint) {
          u.surfaceLit = tint;
          u.surfaceFrom = this.time;
        }
        surfaceLight(tint, this.time - u.surfaceFrom, this.skin(u).tint);
      } else if (u.surfaceLit) {
        u.surfaceLit = null;
        if (u.skinOf) u.skinOf.tint.w = 0;
      }
    }
  }
  tickGlows() {
    if (!this.glows.length) return;
    this.glows = this.glows.filter(g => {
      const S = this.skin(g.u),
        k = (this.time - g.from) / (g.until - g.from);
      if (k >= 1 || g.u.gone) {
        S.tint.w = 0;
        return false;
      }
      const p = 1 - Math.abs(((k * g.pulses) % 1) * 2 - 1);
      S.tint.set(Math.min(1, g.color[0] * 2.2), Math.min(1, g.color[1] * 2.2), Math.min(1, g.color[2] * 2.2), 0.15 + 0.5 * p);
      return true;
    });
  }

  oneShot(u, KIND, during, pick = any) {
    const vs = u.dead ? null : variants(u.type, KIND, this.map),
      a = vs && pick(vs);
    if (!a) return false;
    u.anim = new AnimState(u.inst, a, { loop: false, speed: this.animRate(u, KIND) });
    u.once = during;
    u.onceKind = KIND;
    u.onceEnd = this.time + a.duration / u.anim.speed;
    u.animKind = '~';
    return true;
  }

  setAnim(u, kind) {
    if (u.cast) {
      if (this.time < u.cast && !u.dead && kind !== 'die' && !/DIE|CRUSHED/.test(kind)) return;
      u.cast = 0;
      u.animKind = '';
    }
    // A vehicle or a turret stands while it fires; its ATTACK clip belongs to each single shot (recoilFrom).
    if (kind === 'attack' && !u.foot) {
      if (u.structure) return;
      kind = 'idle';
    }
    if (u.once) {
      if (kind === u.once && this.time < u.onceEnd) return;
      u.once = null;
      u.animKind = '';
    }
    const turn = kind === 'turnL' || kind === 'turnR';
    if (u.setup && !u.dead && (kind === 'idle' || kind === 'attack')) {
      const vs = variants(u.type, 'DEPLOY', this.map);
      if (vs) {
        if (u.animKind !== 'DEPLOYED') {
          u.animKind = 'DEPLOYED';
          u.anim = new AnimState(u.inst, vs[0], { loop: false, time: vs[0].duration - 0.02 });
        }
        return;
      }
    }
    if (u.foot && !u.dead) {
      const low = (u.squad.spread || 1) > 1,
        has = K => variants(u.type, K, this.map);
      if (turn) {
        const K = (low ? 'CROUCH' : '') + (kind === 'turnL' ? 'TURNL' : 'TURNR');
        kind = has(K) ? K : 'move';
      }
      if (low && (kind === 'idle' || kind === 'move' || kind === 'attack')) {
        const K = kind === 'move' ? 'CROUCHMOVE' : 'CROUCHIDLE';
        if (this.extraAnim(u, K)) kind = K;
      } else if (kind === 'attack' && has('ATTACKIDLE')) kind = 'ATTACKIDLE';
      else if (kind === 'move' && u.slow && has('WALKMOVE')) kind = 'WALKMOVE';
      else if (kind === 'idle' && this.winner !== undefined && this.winner === this.team[u.side] && has('CELEBRATE')) kind = 'CELEBRATE';
      else if (kind === 'idle' && u.presenceUntil > this.time && has(u.presenceAnim)) kind = u.presenceAnim;
    } else if (turn) {
      const K = kind === 'turnL' ? 'TURNL' : 'TURNR';
      kind = variants(u.type, K, this.map) ? K : 'move';
    }
    if (!u.anims.idle && !u.structure && !u.askedIdle) {
      u.askedIdle = true;
      animOf(u.type, 'IDLE', 0, this.map).then(a => {
        if (a) {
          u.anims.idle = a;
          u.animKind = '';
        }
      });
    }
    if (u.animKind === kind) return;
    u.animKind = kind;
    const once = kind === 'die' || /DIE|CRUSHED|DEATH/.test(kind),
      K = kind.toUpperCase();
    const vs = (u.foot || /^TURN[LR]/.test(K)) && !u.structure ? variants(u.type, K, this.map) : null;
    const a =
      (vs && (K === 'IDLE' ? vs[0] : /MOVE/.test(K) ? vs[(u.gait ??= Math.floor(simRandom() * 6)) % vs.length] : any(vs))) ||
      u.anims[kind] ||
      (once ? null : u.anims.idle);
    const from0 = once || (u.fromStart && K === 'MOVE') || (u.preTurn && /^TURN[LR]/.test(K));
    u.fromStart = false;
    u.anim = a ? new AnimState(u.inst, a, { loop: !once, time: from0 ? 0 : simRandom() * a.duration, speed: this.animRate(u, K) }) : null;
    if (u.anim) {
      u.animAt = this.time;
      u.animT0 = u.anim.time;
    }
  }

  // answering: the squad takes this foe by itself, not by an order. A soldier with a target in reach finishes that one first,
  // instead of turning to the new foe and back.
  attack(squad, enemy, answering = false) {
    // (a craft flying high is no foe for a squad that cannot reach it up there, see reachesHigh)
    const lead = squad.members[0];
    if (enemy?.members?.[0]?.steady && lead && !this.reachesHigh(lead)) return;
    if (answering && squad.foe === enemy) return;
    squad.moveTry = null;
    squad.foe = enemy;
    const individual = squad.members.length === 1 && lead.speed > 0 && !squad.structure && !squad.march && !squad.leash && !squad.post;
    squad.pursuit = individual && this.fowOn ? { x: enemy.x, y: enemy.y, searching: false } : null;
    squad.advance = 0;
    squad.spot = null;
    squad.formSpeed = null;
    for (const u of squad.members) {
      if (answering && u.target && !u.target.dead) continue;
      u.target = null;
      u.awaitsSearch = !u.back;
    }
    const box = this.teamOf(squad);
    if (box && !squad.ext && box.path.length) {
      box.path.length = 0;
      box.speed = 0;
    }
    if (answering && !squad.pursuit && squad.members.some(u => u.target && !u.target.dead)) {
      squad.advance = this.time + 1.5;
      return;
    }
    if (!squad.pursuit || !this.searchHiddenTarget(squad)) this.advance(squad);
  }

  // An individual mover follows the last known destination without tracking movement in fog.
  searchHiddenTarget(squad) {
    const pursuit = squad.pursuit;
    const enemy = squad.foe;
    if (!this.fowOn || !enemy.members.length) return false;
    if (enemy.members.some(member => !member.dead && this.sightOf(squad.side, member))) {
      pursuit.x = enemy.x;
      pursuit.y = enemy.y;
      if (pursuit.searching) {
        pursuit.searching = false;
        squad.advance = 0;
        squad.members[0].path = [];
      }
      return false;
    }
    if (Math.hypot(squad.x - pursuit.x, squad.y - pursuit.y) < 40) this.stop(squad);
    else if (!pursuit.searching || (!squad.members[0].path.length && this.time >= squad.advance)) {
      pursuit.searching = true;
      squad.advance = this.time + 1.5;
      this.order(squad, pursuit.x, pursuit.y);
    }
    return true;
  }

  retaliate(u, from) {
    if (this.calmSides?.has(u.side)) return;
    const q = u.squad,
      t = u.type,
      lb = t.str('LandBehavior') + ' ' + t.str('Behavior'),
      reacts = /\bUNIT_AI\b/i.test(lb),
      f =
        Math.max(0, t.num('Idle_Chase_Range', 0)) +
        (reacts && /\bDAMAGE_TRACKING\b/i.test(lb) ? t.num('Autonomous_Move_Extension_Vs_Attacker', 0) : 0);
    // (a craft flying high over the land, see reachesHigh, is not chased by those that cannot reach it up there)
    if (from.steady && (!this.reachesHigh(u) || Math.abs((from.z || 0) - (u.z || 0)) > (u.range || 0))) return;
    if (q.march) {
      const G = this.marchGroup(q),
        live = this.marchSquads(G);
      if (live.length && !G.foe && !q.foe && !this.marchTake(G, live, from.squad, q)) this.fightInReach(q, from.squad);
      return;
    }
    const lead = q.members.find(m => !m.dead) || u,
      home = q.leash || { x: lead.x, y: lead.y },
      reach = Math.max(...q.members.map(m => m.range || 0)),
      d = Math.hypot(from.x - home.x, from.y - home.y);
    if (!reacts && d > reach + f) return;
    if (d > reach + f) return;
    q.leash = { x: home.x, y: home.y, f };
    this.attack(q, from.squad, true);
  }

  // Whether the squad is on its way to that place already, or near enough to it for the distance, and walks round
  // something at the moment. Sent there again it would turn back to the straight way until it is led round once more.
  goesRound(squad, foe, x, y) {
    const sent = squad.sentTo,
      moved = Math.max(40, Math.hypot(squad.x - x, squad.y - y) / 4);
    squad.sentTo = { foe, x, y };
    if (!sent || sent.foe !== foe || (sent.x - x) ** 2 + (sent.y - y) ** 2 > moved * moved) return false;
    const walkers = squad.box && !squad.ext ? [squad.box] : squad.members;
    if (!walkers.some(walker => walker.path.some(point => point.round))) return false;
    squad.sentTo = sent;
    return true;
  }

  // Where a squad goes to fight from. The place at weapon range on the straight way to the foe may lie where the squad
  // cannot come, up on a plateau for instance; the nearest it can get to that is below the cliff and out of range. Then
  // it takes the way to the foe itself and stops at the first place on it that is in range.
  fightingSpot(squad, from, target, stopRange, weaponRange, straight) {
    const walkers = squad.members.filter(u => !u.dead && !u.inside && !u.flies);
    if (!walkers.length) return straight;
    const lead = walkers[0],
      need = Math.max(...walkers.map(u => u.need || 1)),
      nearest = this.moveGoal(lead, straight.x, straight.y, need);
    if (nearest && Math.hypot(nearest.x - target.x, nearest.y - target.y) <= weaponRange) return straight;
    const goal = this.moveGoal(lead, target.x, target.y, need),
      wide = this.moveWidth(squad, !!this.teamOf(squad)),
      start = goal && this.moveStart(lead, from.x, from.y, need, wide / 2),
      way = goal && this.route(start.x, start.y, goal.x, goal.y, need, { clearance: wide });
    if (!way) return straight;
    let previous = start;
    for (const point of way) {
      const steps = Math.ceil(Math.hypot(point.x - previous.x, point.y - previous.y) / 10);
      for (let i = 1; i <= steps; i++) {
        const x = previous.x + ((point.x - previous.x) * i) / steps,
          y = previous.y + ((point.y - previous.y) * i) / steps;
        if (Math.hypot(x - target.x, y - target.y) <= stopRange) return { x, y };
      }
      previous = point;
    }
    return goal;
  }

  advance(squad) {
    const foe = squad.foe,
      m = squad.members;
    if (!foe || !foe.members.length || !m.length || squad.structure) return;
    const mid = l => ({ x: l.reduce((a, u) => a + u.x, 0) / l.length, y: l.reduce((a, u) => a + u.y, 0) / l.length });
    const a = mid(m),
      b = mid(foe.members),
      d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    squad.advance = this.time + 1.5;
    if (squad.spot) {
      const sp = squad.spot;
      if (sp.foe !== foe || (b.x - sp.x) ** 2 + (b.y - sp.y) ** 2 > 40 * 40) squad.spot = null;
      else if (m.some(u => u.path.length)) return;
    }
    const box = this.teamOf(squad);
    if (box && !squad.ext) {
      const fb = this.teamOf(foe),
        to = fb && !foe.ext ? fb : b,
        edge = fb ? 10 : foe.members[0].body || foe.members[0].hitRadius || 0;
      const R = Math.min(...m.map(u => u.range)),
        dx = to.x - box.x,
        dy = to.y - box.y,
        far = Math.hypot(dx, dy) || 1;
      if (far <= R + edge) return;
      const { x, y } = this.fightingSpot(squad, box, to, R + edge * 0.5, R + edge, {
        x: to.x - (dx / far) * (R + edge * 0.5),
        y: to.y - (dy / far) * (R + edge * 0.5)
      });
      if (this.goesRound(squad, foe, x, y)) return;
      squad.aimAt = { x: to.x, y: to.y, r: R + edge };
      this.order(squad, x, y, Math.atan2(to.y - y, to.x - x));
      squad.aimAt = null;
      return;
    }
    const rim = this.edgeOf(foe.members[0]),
      reach = Math.min(...m.map(u => u.range)) * 0.8 + rim;
    if (d <= reach) return;
    if (m.some(u => u.setup) && d <= Math.min(...m.map(u => u.range)) + rim) return;
    let gx = b.x - ((b.x - a.x) / d) * reach,
      gy = b.y - ((b.y - a.y) / d) * reach;
    const L = squad.leash;
    if (L) {
      const lx = gx - L.x,
        ly = gy - L.y,
        ld = Math.hypot(lx, ly);
      if (ld > L.f) {
        if (!(L.f > 0)) return;
        gx = L.x + (lx / ld) * L.f;
        gy = L.y + (ly / ld) * L.f;
        if (Math.hypot(gx - a.x, gy - a.y) < 4) return;
      }
    } else {
      const weaponRange = Math.min(...m.map(u => u.range)) + rim;
      ({ x: gx, y: gy } = this.fightingSpot(squad, a, b, reach, weaponRange, { x: gx, y: gy }));
    }
    // so short a way is not worth leaving another foe in reach for
    if (Math.hypot(gx - a.x, gy - a.y) <= 2 * FEW_STEPS && m.some(u => u.target && !u.target.dead)) return;
    if (!this.goesRound(squad, foe, gx, gy)) this.order(squad, gx, gy);
  }

  foesNear(x, y, reach) {
    const S = FOE_CELL,
      r = reach + FOE_PAD;
    if (r > S * 12) return this.units;
    if (this.foeGridAt !== this.time) {
      this.foeGridAt = this.time;
      const G = (this.foeGrid ||= new Map());
      for (const l of G.values()) l.length = 0;
      for (const e of this.units) {
        if (!e || e.dead || e.x === undefined) continue;
        const k = Math.floor(e.x / S) * 4096 + Math.floor(e.y / S);
        let l = G.get(k);
        if (!l) G.set(k, (l = []));
        l.push(e);
      }
    }
    const G = this.foeGrid,
      out = (this.foeList ||= []);
    out.length = 0;
    const x0 = Math.floor((x - r) / S),
      x1 = Math.floor((x + r) / S),
      y0 = Math.floor((y - r) / S),
      y1 = Math.floor((y + r) / S);
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const l = G.get(cx * 4096 + cy);
        if (l) for (let i = 0; i < l.length; i++) out.push(l[i]);
      }
    return out;
  }

  arm(u, t, side, cool) {
    const swap = swapMode(t),
      base = u.baseRange;
    u.weapons = t.list('Projectile_Types').map(n => {
      const proj = db.type(n);
      return proj
        ? {
            proj,
            damage: proj.num('Projectile_Damage', 2),
            damageType: proj.str('Damage_Type'),
            speed: proj.num('Max_Speed', 10) * LOGIC_FPS,
            pulses: Math.max(1, fireNum(t, proj, 'Projectile_Fire_Pulse_Count', 1)),
            pulseDelay: fireNum(t, proj, 'Projectile_Fire_Pulse_Delay_Seconds', 0.2),
            recharge: fireNum(t, proj, 'Projectile_Fire_Recharge_Seconds', 1),
            energy: proj.num('Projectile_Energy_Per_Shot', 0),
            cooldown: cool(),
            left: 0,
            timer: 0,
            reach: thrownReach(proj) ?? base,
            inacc:
              swap && proj.has('Targeting_Fire_Inaccuracy')
                ? proj.tuples('Targeting_Fire_Inaccuracy').map(([c, v]) => [c.toUpperCase(), parseFloat(v)])
                : null,
            fixed: -1
          }
        : null;
    });
    u.weaponIndex = Math.min(startingWeapon(t, this.campaign, this.market?.[side]), Math.max(0, u.weapons.length - 1));
    u.weapon = u.weapons[u.weaponIndex] || u.weapons[0] || null;
    if (u.weapon) u.range = u.weapon.reach;
  }

  // One gun per weapon hardpoint, each with its own cone, turret and target, shared by units and structures.
  hardpointGun(u, inst, name, h, P, mobile = false) {
    const minimumRecharge = h.num('Fire_Min_Recharge_Seconds', 1),
      maximumRecharge = h.num('Fire_Max_Recharge_Seconds', minimumRecharge),
      maximumFrames = Math.floor(maximumRecharge * LOGIC_FPS);
    const muzzle = b => {
      const bone = inst.bone(b);
      return bone
        ? { bone, flash: [...inst.meshByName].filter(([k]) => k.startsWith(b.toUpperCase() + '_FLASH')).map(([, m]) => m) }
        : null;
    };
    return {
      proj: P,
      damage: h.num('Projectile_Damage', 0) > 0 ? h.num('Projectile_Damage', 0) : P.num('Projectile_Damage', 2),
      damageType: P.str('Damage_Type'),
      speed: P.num('Max_Speed', 10) * LOGIC_FPS,
      pulses: Math.max(1, h.num('Fire_Pulse_Count', 1)),
      pulseDelay: h.num('Fire_Pulse_Delay_Seconds', 0.2),
      recharge: (minimumRecharge + maximumRecharge) / 2,
      cooldown: Math.floor(simRandom() * (maximumFrames + 1)) / LOGIC_FPS,
      left: 0,
      timer: 0,
      baseRange: h.num('Fire_Range_Distance', u.baseRange ?? u.range),
      minRange: h.num('Fire_Min_Range_Distance', 0),
      modes: hardpointModes(h),
      get range() {
        return u.cmods ? this.baseRange * u.cmods.factor(MOD.RANGE) : this.baseRange;
      },
      spare: new Set(h.list('Fire_Category_Restrictions').map(c => c.toUpperCase())),
      inacc: h.tuples('Fire_Inaccuracy_Distance').map(([c, v]) => [c.toUpperCase(), parseFloat(v)]),
      muzzles: [h.str('Fire_Bone_A'), h.str('Fire_Bone_B')]
        .filter((b, i, l) => b && l.indexOf(b) === i)
        .map(muzzle)
        .filter(Boolean),
      target: null,
      scanAt: 0,
      onHead: false,
      cone: h.num('Fire_Cone_Width', 360) * DEG,
      facing: hardpointFacing(inst, h, mobile, mobile && u?.kind === 'INFANTRY'),
      hp: name,
      fireSfx: h.str('Fire_SFXEvent').trim(),
      turret: h.bool('Is_Turret')
        ? {
            name: h.str('Turret_Bone_Name'),
            extent: h.num('Turret_Rotate_Extent_Degrees', 360) * DEG,
            speed: h.num('Turret_Rotate_Speed', 3),
            yaw: 0,
            bone: null,
            base: null,
            barrelName: h.str('Barrel_Bone_Name'),
            lift: h.num('Turret_Elevate_Extent_Degrees', 0) * DEG,
            pitch: 0,
            barrel: null,
            barrelBase: null,
            pitchAxis: 0,
            pitchSign: 1
          }
        : null
    };
  }

  // Hardpoints that name a Model_To_Attach get that model on their Attachment_Bone, for units and structures alike;
  // the attached model's own turret and muzzle bones then drive the matching gun.
  attachHardpointModels(u, t, inst, side) {
    for (const name of t.list('HardPoints')) {
      const h = db.hardpoint(name),
        file = h && h.str('Model_To_Attach'),
        bone = file && inst.bone ? inst.bone(h.str('Attachment_Bone')) : null;
      if (bone)
        loadModel(file, { teamColor: this.teamColorFor(side, t) })
          .then(a => {
            if (!a || !a.root || u.gone) return;
            bone.add(a.root);
            (inst.attached ||= []).push(a.root);
            (inst.attachedModels ||= []).push(a);
            inst.pcGen = (inst.pcGen || 0) + 1;
            const g = [...(u.guns || []), ...(u.weapons || []), ...(u.weapon && u.weapon.hp ? [u.weapon] : [])].find(
              x => x && x.hp === name
            );
            const own = g && g.turret && a.bone ? a.bone(g.turret.name) : null;
            if (own) {
              g.turret.bone = own;
              g.turret.base = own.quaternion.clone();
            }
            // A turret's muzzles turn with it, so its own model's fire bones win over same-named hull bones.
            const mine =
              g && a.bone && (!g.muzzles.length || g.turret)
                ? [h.str('Fire_Bone_A'), h.str('Fire_Bone_B')]
                    .filter((b, i, l) => b && l.indexOf(b) === i)
                    .map(b => {
                      const m = a.bone(b);
                      return m ? { bone: m, flash: [] } : null;
                    })
                    .filter(Boolean)
                : [];
            if (mine.length) g.muzzles = mine;
            const T = g && g.turret,
              B = T && T.lift > 0 && a.bone ? a.bone(T.barrelName) : null,
              M = g && g.muzzles[0] && g.muzzles[0].bone;
            if (B && M && B !== T.bone) {
              const q0 = B.quaternion.clone(),
                p0 = new THREE.Vector3(),
                p1 = new THREE.Vector3(),
                ax = i => (i === 1 ? _Y : i === 0 ? _X : _Z);
              a.root.updateMatrixWorld(true);
              M.getWorldPosition(p0);
              let best = null;
              for (const i of [0, 1, 2]) {
                B.quaternion.copy(q0).multiply(_q.setFromAxisAngle(ax(i), 0.3));
                B.updateMatrixWorld(true);
                M.getWorldPosition(p1);
                const dz = p1.z - p0.z;
                if (!best || Math.abs(dz) > Math.abs(best.dz) * 1.5) best = { i, dz };
              }
              B.quaternion.copy(q0);
              B.updateMatrixWorld(true);
              if (best && Math.abs(best.dz) > 0.02) {
                T.barrel = B;
                T.barrelBase = q0;
                T.pitchAxis = best.i;
                T.pitchSign = Math.sign(best.dz);
              }
            }
          })
          .catch(() => {});
    }
  }

  // A structure with no weapon of its own fights with its hardpoints, each one a gun that aims and fires on its own.
  armHardPoints(u, t, inst) {
    for (const name of t.list('HardPoints')) {
      const h = db.hardpoint(name),
        P = h && db.type(h.str('Fire_Projectile_Type'));
      if (P) (u.guns ||= []).push(this.hardpointGun(u, inst, name, h, P));
    }
    if (!u.guns) return;
    for (const g of u.guns) {
      const b = g.turret && inst.bone(g.turret.name);
      if (b) {
        g.turret.bone = b;
        g.turret.base = b.quaternion.clone();
      }
    }
    u.range = Math.max(...u.guns.map(g => g.range));
  }

  // Fire_Category_Restrictions applies to the whole CategoryMask, independently of how the target moves.
  gunExcludes(gun, target) {
    if (!gun.spare.size || target.spot) return false;
    const categories = target.type.categories();
    for (const restriction of gun.spare) if (categories.has(restriction)) return true;
    return false;
  }

  barred(u, e) {
    const no = (u.type._barred ??= u.type
      .str('Attack_Category_Restrictions')
      .split(/[\s,|]+/)
      .filter(Boolean)
      .map(c => c.toUpperCase()));
    if (!no.length) return false;
    const cats = e.type.categories();
    for (const c of no) if (cats.has(c)) return true;
    return false;
  }

  muzzlesOf(u, t, inst) {
    const name = (t.str('Muzzle_Bone_Name').trim() || 'MuzzleA').toUpperCase(),
      out = [];
    for (let i = 0; i < 100; i++) {
      const b = name + '_' + String(i).padStart(2, '0'),
        bone = inst.boneByName.has(b) ? inst.bone(b) : null;
      if (!bone) break;
      out.push({ bone, flash: [...inst.meshByName].filter(([k]) => k.startsWith(b + '_FLASH')).map(([, m]) => m) });
    }
    (u.weapons || []).forEach((g, i) => {
      if (g) {
        g.muzzles = out;
        g.fixed = fixedMuzzle(i, u.weapons.length, out.length);
      }
    });
    return out;
  }

  nearestFoe(u, among, reach, gun = null) {
    if ((this.aiSuspended || this.calmSides?.has(u.side)) && among === this.units) return null;
    if (u.retreating) return null;
    const auto = among === this.units;
    if (auto && u.x !== undefined) among = this.foesNear(u.x, u.y, reach + this.edgeMost());
    const w = gun || u.weapon,
      first = this.pickFoe(u, among, reach, gun, null, auto);
    if (!first || !w || !this.clearShooting() || !this.shotBlocked(u, first, w)) return first;
    const skip = new Set([first]);
    for (let i = 0; i < 3; i++) {
      const t = this.pickFoe(u, among, reach, gun, skip, auto);
      if (!t) break;
      if (!this.shotBlocked(u, t, w)) return t;
      skip.add(t);
    }
    return first;
  }

  headTurns(u) {
    return !u.weapon && !u.path.length && !u.rooted && !u.setup && !u.flies && u.speed > 0 && u.turn > 0;
  }

  edgeOf(e) {
    return e.structure && e.hitRadius > 0 ? e.hitRadius : 0;
  }

  edgeMost() {
    if (this.edgeAt !== this.time) {
      this.edgeAt = this.time;
      let m = 0;
      for (const e of this.units) if (e && e.structure && !e.dead && e.hitRadius > m) m = e.hitRadius;
      this.edgeMax = m;
    }
    return this.edgeMax;
  }

  // whether a unit fires at fliers: fliers do, and so do units ranked against air or marked anti-air
  antiAirOf(u) {
    return (u.antiAir ??= !!(
      u.flies ||
      (u.ranks ? u.ranks.AIR < 9999 : /ANTIAIR/i.test(u.type.str('CategoryMask').replace(/\s/g, '')) || /ANTI_AIR/i.test(u.type.name))
    ));
  }

  // Whether a unit may fire up at a craft flying high over the land (e.g. one down from a space battle, see
  // orbitair.js): fliers and units made for anti-air only, not every rifle that may take a shot at a low flier.
  reachesHigh(u) {
    return (u.highAir ??= !!(u.flies || /ANTIAIR/i.test(u.type.str('CategoryMask').replace(/\s/g, '')) || /ANTI_AIR/i.test(u.type.name)));
  }

  pickFoe(u, among, reach, gun, skip, auto = false) {
    // Prevent_Opportunity_Fire also keeps the unit itself from picking targets of opportunity
    if (auto && u.noOpportunity) return null;
    const aa = this.antiAirOf(u);
    const set = setOf(u),
      low = (this.healthLow ??= db.constants.num('Health_Low_Percent_Threshold', 0.33));
    let best = null,
      bd = Infinity,
      bl = false,
      bf = null,
      bp = Infinity,
      shareOf = null,
      share = 0;
    const T = this.team,
      mine = u.confuseUntil > this.time ? undefined : T[u.side];
    // whether u may take e at all: sight, categories, the gun's arc
    const allowed = e => {
      if (!this.targetEnemy(u, e) || e.x === undefined || (skip && skip.has(e))) return false;
      if (gun && this.gunExcludes(gun, e)) return false;
      if (!e.spot && this.barred(u, e)) return false;
      if (this.shooter && !this.shooter.sees(u, e)) return false;
      if (gun && !gun.turret && gun.cone < Math.PI * 2) {
        let a = Math.atan2(e.y - u.y, e.x - u.x) - u.heading - (gun.facing || 0);
        a = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(a) > gun.cone / 2 + (gun.onHead ? u.turret.extent : 0) && !(gun.onHead && this.headTurns(u))) return false;
      }
      return true;
    };
    // Most foes in reach lose to the best one found so far, and for those the answer above does not matter: it is
    // asked only of a foe that would be taken. Not in the shooter, whose sight test keeps its own state and has to
    // be asked of every foe as before.
    const late = !this.shooter;
    for (const e of among) {
      if (mine !== undefined && e && T[e.side] === mine) continue;
      if (
        !e ||
        e.dead ||
        e === u ||
        e.cloaked ||
        e.retreatFlight ||
        e.inside ||
        (auto && e.noOpportunity) ||
        e.side < 0 ||
        (airborne(e) && !aa && !gun) ||
        (e.steady && !this.reachesHigh(u))
      )
        continue;
      // out of reach is the usual answer, so it is asked before the sight and category tests, which cost more
      // (a craft flying high over the land, e.g. one down from a space battle, see orbitair.js, is as far as it is
      // high too: out of a rifle's reach up there)
      const d = (e.x - u.x) ** 2 + (e.y - u.y) ** 2 + (e.steady ? (e.z - (u.z || 0)) ** 2 : 0),
        far = reach + this.edgeOf(e);
      if (d >= far * far) continue;
      if (!late && !allowed(e)) continue;
      let p = this.priorityFor(set, e);
      if (p < 0) {
        if (auto) continue;
        p = 1e18;
      }
      // A hardpoint takes the first opportunity at the best priority, regardless of health or distance.
      if (auto && gun) {
        if (p < bp && (!late || allowed(e))) {
          if (p === 1) return e;
          best = e;
          bp = p;
        }
        continue;
      }
      // the members of a company share one health figure, and they come one after another
      const q = e.squad;
      if (!(q && q === shareOf && q.members.length > 1)) {
        share = this.healthShare(e);
        shareOf = q;
      }
      const l = share <= low;
      let take = !best;
      // As in the original game, a foe of a better priority takes the place of the one found so far, and so does a
      // foe that is no better but can be fired at now or, failing that, is nearer: a vehicle next to the unit can win
      // over infantry further off that comes before it in the priority set.
      if (!take) {
        if (l !== bl) take = l;
        else if (p < bp) take = true;
        else {
          const f = this.canFireNow(u, e, gun);
          if (bf === null) bf = this.canFireNow(u, best, gun);
          take = f !== bf ? f : d < bd;
        }
      }
      if (take && (!late || allowed(e))) {
        bp = p;
        bl = l;
        bd = d;
        bf = null;
        best = e;
      }
    }
    return best;
  }

  priorityFor(set, e) {
    if (!set) return 1;
    const p = priorityOf(set, e.type);
    return p === Infinity ? 1e18 : p;
  }

  healthShare(e) {
    const q = e.squad;
    if (q && q.members.length > 1) {
      let h = 0,
        m = 0;
      for (const x of q.members) {
        h += Math.max(0, x.health);
        m += x.maxHealth;
      }
      m = Math.max(m, q.full || 0);
      return m > 0 ? h / m : 0;
    }
    return e.maxHealth > 0 ? Math.max(0, e.health) / e.maxHealth : 0;
  }

  canFireNow(u, e, gun) {
    if (gun) return true;
    if (!u.weapon) return false;
    const dx = e.x - u.x,
      dy = e.y - u.y;
    // a unit that fires all round has every bearing inside its cone: no angle to work out, as long as there is one
    if (
      !u.turret &&
      (u.cone ??= (u.type.num('Turret_Rotate_Extent_Degrees', 360) || 360) * DEG) >= Math.PI &&
      dx === dx &&
      dy === dy &&
      Number.isFinite(u.heading)
    )
      return true;
    let a = Math.atan2(dy, dx) - u.heading;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    if (u.turret) {
      const d = a - u.turret.yaw;
      return Math.abs(a) <= u.turret.extent && Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 0.12;
    }
    return Math.abs(a) <= (u.cone ??= (u.type.num('Turret_Rotate_Extent_Degrees', 360) || 360) * DEG);
  }

  beats(u, n, c, gun = null) {
    const low = (this.healthLow ??= db.constants.num('Health_Low_Percent_Threshold', 0.33)),
      ln = this.healthShare(n) <= low,
      lc = this.healthShare(c) <= low;
    if (ln !== lc) return ln;
    const set = setOf(u),
      pn = this.priorityFor(set, n),
      pc = this.priorityFor(set, c);
    if (pn < 0) return false;
    // a better priority wins outright; one that is no better still wins when it can be fired at now or is nearer
    if (pc < 0 || pn < pc) return true;
    const fn = this.canFireNow(u, n, gun),
      fc = this.canFireNow(u, c, gun);
    if (fn !== fc) return fn;
    return (n.x - u.x) ** 2 + (n.y - u.y) ** 2 < (c.x - u.x) ** 2 + (c.y - u.y) ** 2;
  }

  tracksDamage(t) {
    return (t._dmgTrack ??= /\bDAMAGE_TRACKING\b/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior')));
  }

  damageTrack(u) {
    const T = u.dmgTrack;
    if (!T) return null;
    const P = 1;
    if (this.time >= T.next) {
      if (!T.acc && !T.by.size) {
        T.rate = 0;
        T.next += Math.ceil((this.time - T.next + 1e-9) / P) * P;
        if (T.next <= this.time) T.next += P;
      } else {
        const decay = (u.maxHealth + (u.maxShield || 0)) * (this.threatDecay ??= db.constants.num('AI_SpaceThreatDecayStep', 0.05));
        while (this.time >= T.next) {
          T.next += P;
          for (const [k, v] of T.by) {
            if (v - decay > 0) T.by.set(k, v - decay);
            else T.by.delete(k);
          }
          T.rate = T.acc / P;
          T.acc = 0;
        }
      }
    }
    return T;
  }

  trackDamage(u, d, from) {
    if (!(d > 0) || !this.tracksDamage(u.type)) return;
    const T =
      this.damageTrack(u) ||
      (u.dmgTrack = { acc: 0, rate: 0, next: this.time + Math.floor(simRandom() * LOGIC_FPS) / LOGIC_FPS, by: new Map() });
    T.acc += d;
    if (from && from !== u && from.type && !from.dead) {
      const k = from.squad || from;
      T.by.set(k, (T.by.get(k) || 0) + d);
    }
  }

  attackedBy(u, foe) {
    const T = this.damageTrack(u);
    return !!(T && foe && T.by.get(foe) > 0);
  }

  timeToKill(e) {
    const T = this.damageTrack(e);
    if (!T || !(T.rate > 0)) return 1e18;
    return (Math.max(0, e.health) + (e.shield || 0)) / T.rate;
  }

  sticky(u, t) {
    const q = t.squad,
      list = q && q.members.length > 1 ? q.members : [t];
    let left = 0,
      any = false;
    for (const m of list)
      if (!m.dead && m.dmgTrack) {
        any = true;
        left += this.timeToKill(m);
      }
    if (!any) return false;
    let th = u.stickiness;
    if (!(th >= 0)) {
      const o = u.squad && u.squad.type && u.squad.type !== u.type ? u.squad.type : u.type;
      th = o.num('Targeting_Stickiness_Time_Threshold', 0);
    }
    return left <= th;
  }

  rethink(u, t, reach, gun = null) {
    if (u.rethinkAt === undefined || this.time < u.rethinkAt) {
      if (u.rethinkAt === undefined) u.rethinkAt = this.time + (30 + Math.floor(simRandom() * 16)) / LOGIC_FPS;
      return t;
    }
    u.rethinkAt = this.time + (30 + Math.floor(simRandom() * 16)) / LOGIC_FPS;
    if (this.priorityFor(setOf(u), t) === 1 || this.sticky(u, t)) return t;
    const n = this.nearestFoe(u, this.units, reach, gun);
    return n && n !== t && this.beats(u, n, t, gun) ? n : t;
  }

  spinAway(u) {
    const A = u.air || {},
      T = u.type.num('Spin_Away_On_Death_Time', 2);
    const v = [A.vx || 0, A.vy || 0, A.vz || 0],
      speed = Math.hypot(v[0], v[1], v[2]);
    const P0 = [u.x, u.y, u.z],
      P1 = P0.map((p, i) => p + v[i] * T),
      d = P1.map((p, i) => p - P0[i]),
      L = Math.hypot(d[0], d[1], d[2]);
    const S = { speed, end: speed * T, done: 0, path: null };
    if (!(L > 0)) return S;
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = a => {
      const l = Math.hypot(a[0], a[1], a[2]);
      return l > 0 ? a.map(x => x / l) : a;
    };
    const mid = P0.map((p, i) => (p + P1[i]) / 2),
      a = cross(
        mid.map(x => x + 1),
        d
      ),
      b = unit(cross(a, d)),
      an = unit(a);
    // the spinning wreck stays a unit until it hits the ground, so its path is the simulation's: the sim generator
    const th = simRandom() * Math.PI * 2,
      sn = Math.sin(th),
      cs = Math.cos(th),
      r = L * 0.3;
    const out = [P1[0] + (sn * b[0] + cs * an[0]) * r, P1[1] + (sn * b[1] + cs * an[1]) * r, P1[2] + Math.abs(sn * b[2] + cs * an[2]) * r];
    S.path = curvePath([P0, mid, out, P1]);
    return S;
  }

  spawnSurvivors(u) {
    const side = u.side >= 0 ? u.side : this.wild;
    for (const pick of survivorPicks(u.type)) {
      const a = simRandom() * Math.PI * 2,
        d = (u.hitRadius > 0 ? u.hitRadius : 10) + 10;
      this.spawn(pick.name, u.x + Math.cos(a) * d, u.y + Math.sin(a) * d, u.heading || 0, side);
    }
  }
  // An aircraft that went down spinning comes to its end.
  spinEnds(unit) {
    const choices = (unit.deathClone || unit.type).list('Death_Explosions');
    if (choices.length) this.onFx?.(choices[Math.floor(Math.random() * choices.length)], unit.x, unit.y, unit.z);
  }

  // What was left of a unit is gone.
  deathEnds(unit, effects) {
    this.deathExplosion(unit, effects, true);
    if (unit.endSfx) this.onSound?.(unit.endSfx, unit.x, unit.y);
  }

  deathExplosion(unit, choices, atEnd = false) {
    if (!choices.length || !this.onFx) return;
    const type = unit.deathClone || unit.type;
    let x = unit.x;
    let y = unit.y;
    if (atEnd) {
      const bounds = unit.inst.box;
      const scale = type.num('Scale_Factor', 1);
      const extent = (tag, axis) => {
        const custom = type.num(tag, 0);
        if (custom > 0) return custom * scale;
        if (!bounds || bounds.isEmpty()) return 0;
        return Math.max(Math.abs(bounds.max[axis]), Math.abs(bounds.min[axis])) * scale;
      };
      const forward = extent('Custom_Hard_XExtent', 'y');
      const lateral = extent('Custom_Hard_YExtent', 'x');
      const cosine = Math.cos(unit.heading);
      const sine = Math.sin(unit.heading);
      x += forward * cosine - lateral * sine;
      y += forward * sine + lateral * cosine;
    }
    const effect = choices[Math.floor(Math.random() * choices.length)];
    this.onFx(effect, x, y, unit.z + type.num('Ranged_Target_Z_Adjust', 6));
  }

  die(unit, how = '') {
    this.endRecoil(unit);
    const kind =
      {
        CRUSHED: 'Damage_Crush',
        FW_DIE: 'Damage_Force_Whirlwind',
        FL_DIE: 'Damage_Force_Lightning',
        FTK_DIE: 'Damage_Force_Telekinesis',
        CA_DIE: 'Damage_Cable_Attack'
      }[how] ||
      unit.lastDamage ||
      'Damage_Normal';
    const pairs = unit.type.list('Death_Clone'),
      matchingClones = damage => {
        const matches = [];
        for (let i = 0; i + 1 < pairs.length; i += 2)
          if (pairs[i].toUpperCase() === damage.toUpperCase()) {
            const candidate = db.type(pairs[i + 1]);
            if (candidate) matches.push(candidate);
          }
        return matches;
      };
    let clones = matchingClones(kind);
    if (!clones.length && kind !== 'Damage_Normal') clones = matchingClones('Damage_Normal');
    const clone = clones.length ? any(clones) : null,
      deathType = clone || unit.type;
    unit.deathClone = clone;
    if (unit.side >= 0 && unit.squad?.type && reversedModifiers(unit.squad.type))
      this.lostSources.add(unit.side + '|' + unit.squad.type.name);
    // Guests receive the survivors selected by the host as regular spawns.
    if (!this.puppet) this.spawnSurvivors(unit);
    if (clone && !unit.structure && clone.bool('Death_Clone_Is_Obstacle')) this.blockWreck(unit, clone);
    if (!unit.spin) this.deathExplosion(unit, deathType.list('Death_Explosions'));
    const sound = deathType.str('Death_SFXEvent_Start_Die') || deathType.str('SFXEvent_Die');
    if (sound) this.onSound?.(sound, unit.x, unit.y);
    // Some replacement types are just a burst or a short-lived model carrying emitters.
    if (!unit.spin && clone && /\bPARTICLE\b/i.test(deathType.str('Behavior') + ' ' + deathType.str('LandBehavior'))) {
      this.onFx?.(deathType.name, unit.x, unit.y, unit.z);
      unit.inst.root.visible = false;
      unit.anim = null;
      unit.vanish = true;
      unit.lieFor = 0;
      return;
    }
    // Keep a building with a distinct zero-health model as rubble unless its site can be rebuilt.
    const rubble =
      unit.structure &&
      !clone &&
      !unit.site?.pad &&
      !unit.site?.base &&
      !deathType.bool('Remove_Upon_Death') &&
      unit.wearShown > 0 &&
      unit.wearAt?.some((threshold, index) => threshold === 0 && unit.wearTo[index] === unit.wearShown);
    const persistence = inCategory(unit.type, 'INFANTRY')
      ? db.constants.num('Override_Death_Persistence_Duration', 30)
      : deathType.num('Death_Persistence_Duration', unit.structure && !rubble ? 0 : -1);
    unit.endFx = deathType.list('Death_Explosions_End');
    unit.endSfx = deathType.str('Death_SFXEvent_End_Die');
    unit.fadeTime = deathType.num('Death_Fade_Time', 0.25);
    const file = landModelName(deathType, this.map);
    const replace = !!file && file.toUpperCase() !== landModelName(unit.type, this.map).toUpperCase();
    const kindName = deathType.str('Specific_Death_Anim_Type').toUpperCase() || 'DIE';
    const index = deathType.num('Specific_Death_Anim_Index', -1);
    const specified = index >= 0 && index !== 65535;
    const clips = variants(deathType, kindName, this.map);
    // Clip length determines when the unit leaves the simulation and its wreck stops blocking paths.
    const selected = clips && (specified ? clips[index] : any(clips));
    const finish = (instance, clip) => {
      if (unit.gone) return;
      if (instance) {
        unit.inst.root.visible = false;
        unit.holder.add(instance.root);
        unit.inst = instance;
        unit.skinOf = null;
      }
      unit.animKind = '~die';
      unit.anim = clip && !unit.ragdoll ? new AnimState(unit.inst, clip, { loop: false }) : null;
      const timedClip = this.fixed ? clip : unit.anim && clip;
      unit.vanish = deathType.bool('Remove_Upon_Death') && !timedClip;
      if (this.gloryCamera && !unit.vanish && unit.seen !== false && !unit.scriptHidden && deathType.str('Glory_Cinematics'))
        this.gloryCamera.begin(deathType, unit.holder);
      const elapsed = this.fixed ? 0 : this.time - unit.died;
      unit.lieFor = unit.vanish ? 0 : persistence < 0 ? Infinity : elapsed + (timedClip?.duration || 0) + persistence;
      if (this.onDeathModel && !unit.vanish && !unit.spin && unit.inst.proxies?.length) {
        unit.anim?.pose();
        this.onDeathModel(unit, !!instance);
      }
    };
    if (!replace && (clips || (!specified && kindName === 'DIE'))) {
      finish(null, clips ? selected : unit.anims.die);
      return;
    }
    // Hold the original in place until both parts of the replacement are ready.
    unit.anim = null;
    unit.lieFor = Infinity;
    const model = replace ? loadModel(file, { teamColor: this.teamColorFor(unit.side, unit.type) }).catch(() => null) : null;
    const animation = clips ? selected : loadALA(animName(animOverride(deathType) || file, kindName, specified ? index : 0));
    return Promise.all([model, Promise.resolve(animation).catch(() => null)]).then(([instance, clip]) =>
      finish(instance, replace && !instance ? unit.anims.die : clip)
    );
  }

  collectBounty(u) {
    const b = this.bounty,
      killer = u.hitBy;
    if (!b.enabled || killer === undefined || killer < 0 || u.side === undefined || u.side < 0 || this.ally(u.side, killer)) return;
    const value = bountyValue(u.type, !this.campaign);
    for (const [s, n] of b.payouts(
      this.credits.map((_, i) => i),
      killer,
      this.factions[u.side],
      value,
      (x, y) => this.ally(x, y)
    )) {
      this.credits[s] = Math.max(0, Math.min(this.creditCap?.[s] ?? Infinity, this.credits[s] + n * this.mods[s].credit));
      this.collected[s] += n;
      this.onBounty?.(u, n, s);
    }
  }

  applyProjectileMod(unit, projectile) {
    this.projectileMods?.apply(this.time, unit, projectile, (victim, modifier, fresh) => {
      this.addCombatMod(victim, modifier.type, modifier.key, modifier, modifier.value);
      if (fresh && modifier.landFx) this.onAttachFx?.(victim, modifier.landFx, modifier.dur);
    });
  }

  placeProjectile(projectile, position, side, player = this.sidePlayers?.[side]) {
    const { x, y, z = this.groundZ(x, y) } = position;
    const shot = new ScriptProjectile(projectile, { x, y, z }, side, player, LOGIC_FPS);
    shot.hidden = this.shotHidden(shot);
    this.shots.push(shot);
    return shot;
  }

  prepareShotCollisions(first = 0) {
    while (first < this.shots.length && this.shots[first].stationary) first++;
    if (first === this.shots.length) return;
    let largest = 0;
    for (const unit of this.units) {
      if (unit.dead) continue;
      this.meshOf(unit);
      largest = Math.max(largest, unit.hitRadius, unit.collR || 0, (unit.structure && this.shooter?.shapeOf(unit)?.radius) || 0);
    }
    this.hitMax = largest;
  }

  // Newly created objects take their turn after the scripts already running this frame.
  stepNewScriptShots(first) {
    if (this.time <= 0 || first >= this.shots.length) return;
    this.prepareShotCollisions(first);
    let kept = first;
    for (let i = first; i < this.shots.length; i++) {
      const shot = this.shots[i];
      if (!shot.scripted || this.flyShot(shot, 1 / LOGIC_FPS)) this.shots[kept++] = shot;
    }
    this.shots.length = kept;
  }

  scriptDetonation(projectile, side, center, shot = null) {
    const radius = projectile.num('Projectile_Blast_Area_Range', 0);
    const modifier = radius > 0 && projectileMod(projectile);
    const stunRadius = projectile.bool('Projectile_Stun_On_Detonation') ? projectile.num('Projectile_Stun_Radius', 0) : 0;
    const frames = projectile.num('Projectile_Stun_Duration_Frames', 0);
    const contact = shot || center;
    blast(this, projectile, contact.x, contact.y, side, null, { skipStun: true, shot });
    if (!modifier && !(stunRadius > 0 && frames)) return;
    const owner = { side };
    const categories = projectile.list('Projectile_Stun_Victims_Category_Mask').map(name => name.toUpperCase());
    const victims = projectile.list('Projectile_Stun_Victims_Unit_Types').map(name => name.toUpperCase());
    for (const unit of this.units) {
      if (unit.dead || unit.inside || unit.limbo || !this.enemy(owner, unit)) continue;
      const type = unit.type;
      const inStunRange = stunRadius > 0 && frames && withinProjectileArea(unit, center, stunRadius);
      const inModifierRange = modifier && modifier.cats.length && withinProjectileArea(unit, center, radius);
      if (!inStunRange && !inModifierRange) continue;
      const behaviors = type.str('Behavior') + ' ' + type.str('LandBehavior');
      if (
        inStunRange &&
        /\bSTUNNABLE\b/i.test(behaviors) &&
        (victims.includes(type.name.toUpperCase()) || categories.some(category => type.categories().has(category)))
      ) {
        unit.stunUntil = this.time + frames / LOGIC_FPS;
        unit.path = [];
        unit.target = null;
        const effect = projectile.str('Projectile_Stun_Spawn_Effect');
        if (effect) this.onFx?.(effect, unit.x, unit.y, unit.z + unit.aimZ);
      }
      if (inModifierRange && (unit.cmods || /\b(WEAPON|SHIELDED|POWERED|TARGETING|TEAM_TARGETING|TURRET)\b/i.test(behaviors)))
        this.applyProjectileMod(unit, projectile);
    }
  }

  hurt(u, amount, from, how = '', shot = null, directHit = null) {
    if (u.dead || u.invulnUntil > this.time || u.limbo) return;
    if (this.cheatFlags && this.cheatFlags.isGodlike(u, u.side)) return;
    if (this.retreatState?.list.has(u)) {
      if (this.retreatState.phase === 'flight') return;
      amount *= this.retreatState.damaged(u.side);
    }
    if (shot && !this.shooter && from && from.type && !(from.mod && from.mod.noDiminish) && normalDamage(shot))
      amount *= diminishedHit(u, this.time);
    // Battlefront soldier-on-soldier blaster hits arrive already fixed; nothing scales them further.
    if (how !== 'fixed') {
      if (this.shooter) amount *= this.shooter.footTaken(u);
      amount *=
        (from instanceof LandUnit && !from.dead ? this.combatFactor(from, MOD.DAMAGE) : 1) *
        // Battlefront: armor research does not shrink damage to soldiers.
        (this.shooter && u.kind === 'INFANTRY' ? 1 : 2 - this.combatFactor(u, MOD.DEFENSE)) *
        (u.mod ? u.mod.taken : 1) *
        (u.shell ? db.constants.num('Base_Shield_Vulnerability_Modifier', 2) : 1);
    }
    if (shot) this.applyProjectileMod(u, shot);
    const soak = absorbWithShield(this, u, amount);
    if (directHit) directHit.shieldAbsorbed = soak > 0 && soak === amount;
    u.health -= amount - soak;
    // Set_Cannot_Be_Killed: the unit still takes damage but keeps a sliver of health, as in space (Bespin's refineries,
    // a gas droid emptying at the shuttle, IG-88 at the server, Tyber at a guard outpost)
    if (u.cannotDie && u.health < 1) u.health = Math.min(1, u.maxHealth || 1);
    u.lastHit = this.time;
    this.trackDamage(u, amount, from);
    if (this.onHurt && amount > 0) this.onHurt(u, from, amount);
    if (from && from.side !== undefined) u.hitBy = from.side;
    if (from && from !== u && from.type && !from.dead) {
      const m = (u.hurtBy ||= new Map()),
        r = m.get(from);
      if (r) {
        r.v = r.v * Math.exp(-(this.time - r.at) / 6) + amount;
        r.at = this.time;
      } else {
        if (m.size > 12) m.clear();
        m.set(from, { v: amount, at: this.time });
      }
    }
    if (u.structure && u.inst && u.inst.alts) {
      const at = (u.wearAt ||= u.type.list('Land_Damage_Thresholds').map(Number)),
        to = (u.wearTo ||= u.type.list('Land_Damage_Alternates').map(Number)),
        f = Math.max(0, u.health) / u.maxHealth;
      let stage = 0;
      while (stage + 1 < at.length && f <= at[stage + 1]) stage++;
      const show = to[stage] ?? 0;
      if (show !== (u.wearShown ?? 0) && u.inst.alts[show]) {
        u.inst.alts.forEach(
          (list, n) =>
            list &&
            list.forEach(m => {
              m.visible = n === show && !m.userData.hiddenByDefault;
            })
        );
        u.wearShown = show;
      }
    }
    if (u.wear && u.health > 0) {
      const W = u.wear,
        f = u.health / u.maxHealth;
      let stage = 0;
      while (stage + 1 < W.at.length && f <= W.at[stage + 1]) stage++;
      if (stage > W.stage) {
        const s = W.sfx[stage];
        if (s && !/^null$/i.test(s) && this.onSound) this.onSound(s, u.x, u.y, undefined, u);
      }
      W.stage = stage;
    }
    if (
      u.health > 0 &&
      u.foot &&
      from &&
      !u.path.length &&
      !u.inside &&
      !(u.once && u.once !== 'attack' && this.time < u.onceEnd) &&
      !(u.cast > this.time) &&
      (u.squad.spread || 1) <= 1 &&
      simRandom() < 0.35
    ) {
      let rel = Math.atan2(from.y - u.y, from.x - u.x) - u.heading;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const side = Math.abs(rel) < Math.PI / 4 ? 'F' : Math.abs(rel) > Math.PI * 0.75 ? 'B' : rel > 0 ? 'L' : 'R';
      const firing = u.animKind === 'ATTACKIDLE' || u.animKind === 'attack' || u.once === 'attack';
      this.oneShot(u, (firing ? 'ATTACKFLINCH' : 'FLINCH') + side, firing ? 'attack' : 'idle');
    }
    if (
      from &&
      !from.dead &&
      !this.ally(from.side, u.side) &&
      !u.structure &&
      !u.squad.foe &&
      !u.squad.busy &&
      (!u.path.length || u.squad.march)
    )
      this.retaliate(u, from);
    if (u.health <= 0) {
      if (shot) u.lastDamage = directHit?.w?.damageType || shot.str('Damage_Type');
      if (u.flies && u.type.bool('Spin_Away_On_Death') && simRandom() <= u.type.num('Spin_Away_On_Death_Chance', 0)) {
        u.spin = this.spinAway(u);
        u.wreck = u;
        if (this.onSound) this.onSound(u.type.str('Spin_Away_On_Death_SFXEvent_Start_Die'), u.x, u.y, undefined, u);
        const ex = u.type.list('Spin_Away_On_Death_Explosion');
        if (ex.length && this.onFx) this.onFx(ex[Math.floor(Math.random() * ex.length)], u.x, u.y, u.z);
      }
      this.collectBounty(u);
      if (this.onDeath) this.onDeath(u);
      u.dead = true;
      const projectile = deathBlast(u.type);
      if (projectile) blast(this, projectile, u.x, u.y, u.side);
      u.path = [];
      u.target = null;
      u.died = this.time;
      if (u.structure) {
        u.died = -1e9;
        if (u.site) {
          u.site.structure = null;
          u.site.readyAt = this.time + (u.site.pad ? u.site.pad.num('Minimum_Time_Before_Pad_Can_Build_Again', 0) : 0);
        }
        this.unstamp(u);
        if (u.holds && u.holds.length) ungarrison(this, u);
        if (
          !this.campaign &&
          u.site &&
          u.site.base &&
          u.side < this.factions.length &&
          !this.beaten.has(this.team[u.side]) &&
          !this.units.some(x => x !== u && x.structure && !x.dead && this.ally(x.side, u.side) && x.site && x.site.base && x.relevant)
        ) {
          this.beaten.add(this.team[u.side]);
          const left = [...new Set(this.team.slice(0, this.playerSides ?? this.team.length))].filter(t => !this.beaten.has(t));
          if (left.length <= 1) {
            this.loser = this.team[u.side];
            this.winner = left[0] ?? -1;
          }
        }
        if (this.onDestroyed) this.onDestroyed(u);
        u.died = this.time;
        this.die(u, how);
      } else {
        if (u.holds && u.holds.length) ungarrison(this, u);
        this.die(u, how);
      }
      u.squad.members = u.squad.members.filter(m => m !== u);
    }
  }

  fire(u, t, w = u.weapon) {
    if (this.shooter && this.shooter.holdsFire(u, t)) return false;
    let sx = u.x,
      sy = u.y,
      z0 = u.z + u.aimZ;
    const M =
      !w.muzzles || !w.muzzles.length
        ? null
        : w.fixed >= 0
          ? w.muzzles[w.fixed] || null
          : w.muzzles[(w.turn = ((w.turn ?? -1) + 1) % w.muzzles.length)];
    if (M) {
      this.boneAt(u, M.bone, _up);
      sx = _up.x;
      sy = _up.y;
      z0 = _up.z;
    }
    const P = w.proj,
      cat = categoryOf(P);
    const tbs =
      t.type && t.inst?.bone
        ? (t.targetBones ??= t.type
            .list('Target_Bones')
            .map(n => t.inst.bone(n))
            .filter(Boolean))
        : null;
    let tx = t.x,
      ty = t.y,
      tz = t.z + t.aimZ;
    if (tbs && tbs.length) {
      this.boneAt(t, tbs[Math.floor(simRandom() * tbs.length)], _tb);
      tx = _tb.x;
      ty = _tb.y;
      tz = _tb.z;
    }
    const speed0 = w.speed;
    const lead = leadTurning(_lead, sx, sy, z0, tx, ty, tz, t.mvx || 0, t.mvy || 0, t.mvz || 0, t.turnW || 0, speed0 > 0 ? speed0 : 1);
    const dist = Math.hypot(lead.x - sx, lead.y - sy, lead.z - z0),
      wxk = this.weatherproof && this.weatherproof.has(u.side) ? 1 : this.wxSpread(w);
    const pick = list => {
      if (list && t.type) for (const [c, v] of list) if (inCategory(t.type, c)) return v;
      return 0;
    };
    let fixed = 0;
    for (const st of u.squad?.abilities || []) {
      const o = st.active && st.def.spec ? st.def.spec.num('Targeting_Fire_Inaccuracy_Fixed_Radius_Override', 0) : 0;
      if (o > 0) {
        fixed = o;
        break;
      }
    }
    if (!fixed) fixed = (u.type._fixedR ??= u.type.num('Targeting_Fire_Inaccuracy_Fixed_Radius', 0)) * wxk;
    const off = w.hp
      ? offAim(_off, Math.hypot(lead.x - sx, lead.y - sy), pick(w.inacc) * wxk, w.range, fixed, false)
      : offAim(
          _off,
          dist,
          Math.max(pick(u.inaccuracy), pick(w.inacc)) * wxk,
          (u.type._maxAtk ??= u.type.num('Targeting_Max_Attack_Distance', 0)) || u.range || dist,
          fixed,
          false
        );
    if (this.shooter) this.shooter.aimError(u, t, dist, off);
    const ax = aimsOff(cat) ? lead.x + off.x : lead.x,
      ay = aimsOff(cat) ? lead.y + off.y : lead.y,
      z1 = aimsOff(cat) ? lead.z + off.z : lead.z;
    let dx = ax - sx,
      dy = ay - sy,
      dz = z1 - z0;
    if (cat === CAT.BOMB) {
      dx = Math.cos(u.heading || 0);
      dy = Math.sin(u.heading || 0);
      dz = 0;
    }
    const d = Math.hypot(dx, dy, dz) || 1;
    let fx = dx / d,
      fy = dy / d,
      fz = dz / d;
    if ((cat === CAT.ROCKET || cat === CAT.MPTL_ROCKET) && M && u.inst && !this.fixed) {
      const late = (u.poseDt || 0) + (u.lagDt || 0);
      if (late > 0 && !this.interp) {
        u.poseDt = 0;
        this.pose(u, late);
      }
      M.bone.updateWorldMatrix(true, false);
      const e = M.bone.matrixWorld.elements,
        l = Math.hypot(e[0], e[1], e[2]);
      if (l > 0) {
        const lag = (u.loco?.sec && u.face !== undefined ? u.face : u.heading) + Math.PI / 2 - (u.holder ? u.holder.rotation.z : 0),
          c = Math.cos(lag),
          sn = Math.sin(lag);
        fx = (e[0] * c - e[1] * sn) / l;
        fy = (e[0] * sn + e[1] * c) / l;
        fz = e[2] / l;
      }
    }
    let speed = speed0,
      vx = fx * speed,
      vy = fy * speed,
      vz = fz * speed,
      total = d;
    if (cat === CAT.GRENADE && lobOf(w) > 0) {
      const D = Math.hypot(dx, dy) || 1,
        Dt = Math.hypot(tx - sx, ty - sy) || 1,
        L = lob(w, Dt, tz - z0);
      if (!L) return false;
      speed = L.v;
      const h = Math.cos(L.angle) * speed;
      vx = (dx / D) * h;
      vy = (dy / D) * h;
      vz = Math.sin(L.angle) * speed;
      total = (Dt / h) * speed;
    }
    if (M)
      for (const f of M.flash) {
        f.visible = true;
        this.flashes.push({ mesh: f, until: this.time + 0.07 });
      }
    if (!w.quiet) this.recoilFrom(u, w, M);
    if (!(speed > 0) && cat !== CAT.STATIC_BOMB) {
      if (u.foot && !u.pilot && w === u.weapon && (u.animKind === 'ATTACKIDLE' || u.once === 'attack')) this.oneShot(u, 'ATTACK', 'attack');
      return;
    }
    const reach =
      (this.shooter ? this.shooter.reach(u, w) : 0) +
      (w.reach || P.num('Projectile_Max_Flight_Distance', 0)) * this.combatFactor(u, MOD.RANGE) +
      (this.meshOf(t) ? t.collR : t.hitRadius > 0 ? t.hitRadius : 0) +
      Math.abs(tz - z0);
    const shot = {
      x: sx,
      y: sy,
      z: z0,
      vx,
      vy,
      vz,
      speed,
      left: reach,
      total: reach,
      arc: 0,
      bz: z0,
      from: u,
      target: t,
      w,
      ax,
      ay,
      damage: w.damage * (u.mod ? u.mod.dealt : 1) * (this.mods[u.side] ? this.mods[u.side].damage : 1),
      mult: (u.mod ? u.mod.dealt : 1) * (this.mods[u.side] ? this.mods[u.side].damage : 1),
      cat,
      sx,
      sy,
      sz: z0,
      aimX: ax,
      aimY: ay,
      aimZ: z1,
      flown: 0,
      reach,
      age: 0,
      fall: 0,
      vz0: vz,
      path: null,
      struck: null,
      ox: off.x * Math.cos(-(t.heading || 0)) - off.y * Math.sin(-(t.heading || 0)),
      oy: off.x * Math.sin(-(t.heading || 0)) + off.y * Math.cos(-(t.heading || 0)),
      oz: off.z
    };
    if (cat === CAT.ROCKET || cat === CAT.MPTL_ROCKET)
      shot.path = rocketPath(P, sx, sy, z0, fx, fy, fz, ax, ay, z1, (x, y) => heightAt(this.terrain, x, y));
    else if (cat === CAT.LIGHT_SABER)
      shot.path = boomerangPath(P, sx, sy, z0, ax, ay, z1, u.x, u.y, z0, (x, y) => heightAt(this.terrain, x, y));
    if (cat === CAT.GRENADE) {
      shot.left = shot.total = total;
    }
    const stop = this.shields.length && cat !== CAT.GRENADE ? shieldStops(this, u, ax, ay, dx / d, dy / d, w) : -1;
    if (stop > 0 && stop < d) {
      shot.cat = undefined;
      shot.vx = (dx / d) * speed;
      shot.vy = (dy / d) * speed;
      shot.vz = (dz / d) * speed;
      shot.left = shot.total = stop;
      shot.dud = true;
      shot.target = { dead: true, x: 0, y: 0, hitRadius: 0 };
      shot.ax = sx + (dx / d) * stop;
      shot.ay = sy + (dy / d) * stop;
    }
    this.shots.push(shot);
    shot.hidden = this.shotHidden(shot);
    if (!w.quiet && (u.revealsFiring ??= landReveals(u.type))) this.firedOn(u, t);
    if (u.foot && !u.pilot && w === u.weapon && (u.animKind === 'ATTACKIDLE' || u.once === 'attack')) this.oneShot(u, 'ATTACK', 'attack');
    if (this.onShot) this.onShot(shot);
  }

  // The recoil of one shot: the unit's own ATTACK clip, and on a turret whose barrel that clip leaves alone a kick of
  // the barrel that fired. Only what is drawn: where a shot starts and hits does not depend on it.
  recoilFrom(u, w, muzzle = null) {
    if (u.foot || u.dead || (w !== u.weapon && !u.weapons?.includes(w))) return;
    const clips = variants(u.type, 'ATTACK', this.map),
      clip = clips ? clips[u.recoils++ % clips.length] : u.anims.attack;
    const kick = muzzle && u.turret?.kicks?.find(kick => kick.bone === muzzle.bone.parent);
    if (kick && !recoilMoves(clip, kick.bone)) kick.at = this.time;
    if (!clip || !u.inst || u.recoil?.slidingBack) return;
    this.endRecoil(u);
    u.recoil = new Recoil(u.inst, clip, u.type);
    if (!u.recoil.bones.length) u.recoil = null;
  }

  endRecoil(u) {
    if (!u.recoil) return;
    if (u.turret) this.restTurret(u.turret);
    u.recoil.lift();
    u.recoil = null;
    u.inst.syncFromBones();
  }

  fly(u, dt) {
    const T = u.type,
      sq = u.squad;
    u.grounded = false;
    const A = (u.air ||= {
      v: u.speed,
      roll: 0,
      pitch: 0,
      alt: u.lift,
      away: false,
      slow: Math.min(u.speed, T.num('Min_Speed', 2) * LOGIC_FPS),
      high: Math.max(u.lift, T.num('Prepare_Strafe_Height', u.lift)),
      bank: T.num('Bank_Turn_Angle', 20) * DEG,
      rollRate: T.num('Max_Rate_Of_Roll', 4.5) * LOGIC_FPS * DEG,
      climb: T.num('Max_Lift', 2.5) * LOGIC_FPS,
      push: T.num('OverrideAcceleration', 0.2) * LOGIC_FPS * LOGIC_FPS,
      vx: 0,
      vy: 0,
      vz: 0,
      arc: Math.max(
        8 * DEG,
        u.weapon && u.weapon.cone < Math.PI * 2 ? u.weapon.cone / 2 : (T.num('Turret_Rotate_Extent_Degrees', 20) * DEG) / 2
      ),
      smoke: 0
    });
    const place = () => {
      u.z = (u.steady && A.ground !== undefined ? A.ground : heightAt(this.terrain, u.x, u.y)) + A.alt;
      u.holder.position.set(u.x, u.y, u.z);
      u.holder.quaternion
        .copy(_turn.setFromAxisAngle(_Z, u.heading + Math.PI / 2))
        .multiply(_q.setFromAxisAngle(_Y, A.roll))
        .multiply(_q.setFromAxisAngle(_X, A.pitch));
      this.show(u, dt);
    };
    if (sq.busy) {
      A.alt = u.lift;
      place();
      return;
    }
    const w = u.weapon,
      foe = sq.foe && sq.foe.members.length ? sq.foe : (sq.foe = null);
    let tg = null;
    if (w && !(u.cloaked && !foe)) {
      w.cooldown -= dt;
      const free = !this.aiSuspended && !this.calmSides?.has(u.side) && (!u.path.length || sq.march);
      tg =
        u.target &&
        !u.target.dead &&
        !u.target.inside &&
        this.targetEnemy(u, u.target) &&
        (foe ? u.target.squad === foe : free && Math.hypot(u.target.x - u.x, u.target.y - u.y) <= u.range * 2)
          ? u.target
          : null;
      if (tg && !foe) tg = this.rethink(u, tg, u.range);
      if (!tg && this.time >= (u.scanAt || 0)) {
        u.scanAt = this.time + 0.25 + simRandom() * 0.15;
        tg = foe ? this.nearestFoe(u, foe.members, 1e6) : free ? this.nearestFoe(u, this.units, u.range) : null;
      }
    }
    u.target = tg;
    let ax,
      ay,
      wantAlt = u.lift,
      wantV = u.speed;
    if (tg) {
      u.anchor = null;
      const dx = tg.x - u.x,
        dy = tg.y - u.y,
        d = Math.hypot(dx, dy);
      let rel = Math.atan2(dy, dx) - u.heading;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const room = Math.max(170, u.range * 0.6),
        M = this.map;
      if (!A.away && (d < 30 || (Math.abs(rel) > 1.2 && d < room * 0.8))) A.away = true;
      if (A.away && (d > room || (M && (u.x < M.playMin[0] || u.y < M.playMin[1] || u.x > M.playMax[0] || u.y > M.playMax[1]))))
        A.away = false;
      if (A.away) {
        ax = u.x + Math.cos(u.heading) * 100;
        ay = u.y + Math.sin(u.heading) * 100;
        wantAlt = A.high;
      } else {
        ax = tg.x;
        ay = tg.y;
        wantAlt = d < u.range * 1.15 ? u.lift : A.high;
        if (d <= u.range && d >= u.minRange && Math.abs(rel) < A.arc) this.burst(u, tg, w, dt);
      }
    } else if (u.path.length) {
      const next = u.path[0];
      u.anchor = null;
      A.away = false;
      ax = next.x;
      ay = next.y;
      if (Math.hypot(ax - u.x, ay - u.y) < 45) {
        u.path.shift();
        if (!u.path.length) u.anchor = { x: next.x, y: next.y };
      }
    } else {
      const R = 90;
      A.away = false;
      wantV = (A.slow + u.speed) / 2;
      u.anchor ||= { x: u.x - Math.sin(u.heading) * R, y: u.y + Math.cos(u.heading) * R };
      const th = Math.atan2(u.y - u.anchor.y, u.x - u.anchor.x) + 0.7;
      ax = u.anchor.x + Math.cos(th) * R;
      ay = u.anchor.y + Math.sin(th) * R;
    }
    let da = Math.atan2(ay - u.y, ax - u.x) - u.heading;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const step = u.turn * dt,
      near = (v, to, by) => v + Math.max(-by, Math.min(by, to - v));
    if (!u.steered) u.heading += Math.max(-step, Math.min(step, da));
    A.roll = near(A.roll, Math.max(-1, Math.min(1, da / 0.5)) * A.bank, A.rollRate * dt);
    A.v = near(A.v, wantV, A.push * dt);
    const go = A.v * (u.mod ? u.mod.speed : 1) * this.combatFactor(u, MOD.SPEED) * this.wxOf(u).speed * (u.gravity ?? 1) * dt,
      was = A.alt;
    if (!u.steered) {
      u.x += Math.cos(u.heading) * go;
      u.y += Math.sin(u.heading) * go;
    }
    A.alt = near(A.alt, wantAlt, A.climb * dt);
    let rise = A.alt - was;
    if (u.steady) {
      // A craft that keeps its height over the land as a whole (one flown down from a space battle, see
      // orbitair.js): it follows the ground under and ahead of it smoothed (`ahead` world units out, closing
      // `follow` of the gap a second, never under it), so it rides over hills instead of every bump, its nose
      // with its climb as it is drawn, `pitch` at most.
      const S = u.steady,
        c = Math.cos(u.heading),
        s = Math.sin(u.heading),
        under = heightAt(this.terrain, u.x, u.y),
        want = Math.max(
          under,
          heightAt(this.terrain, u.x + c * S.ahead, u.y + s * S.ahead),
          heightAt(this.terrain, u.x + c * S.ahead * 2, u.y + s * S.ahead * 2)
        ),
        from = A.ground ?? want;
      A.ground = Math.max(under, from + (want - from) * Math.min(1, dt * S.follow));
      rise = A.ground + A.alt - (from + was);
      A.pitch = near(A.pitch, Math.max(-S.pitch, Math.min(S.pitch, Math.atan2(-rise, Math.max(1, go)))), dt);
    } else A.pitch = near(A.pitch, Math.atan2(was - A.alt, Math.max(1, go)), 2 * dt);
    if (dt > 0) {
      A.vx = (Math.cos(u.heading) * go) / dt;
      A.vy = (Math.sin(u.heading) * go) / dt;
      A.vz = rise / dt;
    }
    this.setAnim(u, 'move');
    if (u.health < u.maxHealth * 0.5 && this.onFx && (A.smoke -= dt) <= 0) {
      A.smoke = 0.35;
      const s = T.str('Damaged_Smoke_Asset_Name');
      if (s) this.onFx(s, u.x, u.y, u.z, u);
    }
    place();
  }

  deflectFor(t, s) {
    const from = s.from,
      name = from.type.name.toUpperCase(),
      P = s.w.proj,
      back = (P._redirectMod ??= P.num('Projectile_Redirect_Chance_Modifier', 1)),
      block = (P._blockMod ??= P.num('Projectile_Block_Chance_Modifier', 1));
    let rel = Math.atan2(from.y - t.y, from.x - t.x) - t.heading;
    rel = Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel)));
    const g = t.blockBoost || 1;
    for (const D of t.deflects) {
      if (!D.on || rel > D.arc || D.excluded.includes(name)) continue;
      if ((D.cats.length || D.types.length) && !D.types.includes(name) && !D.cats.some(c => inCategory(from.type, c))) continue;
      if (back * D.back * g > simRandom()) return [D, true];
      if (block * D.block * g > simRandom()) return [D, false];
    }
    return null;
  }
  deflects(t, s) {
    if (!t.deflect || s.turned || !s.from || s.from.dead || t.stunUntil > this.time || !/LASER/i.test(s.w.proj.str('Projectile_Category')))
      return false;
    const pick = this.deflectFor(t, s);
    if (!pick) return false;
    const [D, back] = pick;
    if (!t.path.length && !(t.cast > this.time) && !(t.pilot && t.once === 'attack' && t.onceEnd > this.time))
      this.cast(t, back ? 'REDIRECT_BLASTER' : 'BLOCK_BLASTER');
    if (this.onSound) this.onSound(D.sfx, t.x, t.y, t.side, t);
    if (back) {
      this.fire(t, s.from, { ...s.w, muzzles: null, quiet: true });
      this.shots[this.shots.length - 1].turned = true;
      this.shots[this.shots.length - 1].damage = s.w.proj.num('Projectile_Damage', s.damage);
    } else {
      const a = Math.atan2(s.from.y - t.y, s.from.x - t.x) + (simRandom() * 2 - 1) * D.turn,
        d = 150 + simRandom() * 150,
        x = t.x + Math.cos(a) * d,
        y = t.y + Math.sin(a) * d;
      const spot = {
        x,
        y,
        z: this.groundZ(x, y),
        aimZ: 0,
        kind: 'STRUCTURE',
        hitRadius: -1,
        side: this.wild,
        dead: false,
        flies: false,
        type: t.type,
        spot: true,
        path: []
      };
      this.fire(t, spot, { ...s.w, muzzles: null, quiet: true, blastR: 0, blastD: 0 });
      const n = this.shots[this.shots.length - 1];
      n.turned = true;
      n.damage = s.w.proj.num('Projectile_Damage', s.damage);
    }
    return true;
  }
  absorbs(t, s) {
    const A = t.absorb;
    if (!A || !/LASER/i.test(s.w.proj.str('Projectile_Category')) || simRandom() >= A.chance) return 1;
    if (this.onSound) this.onSound(A.sfx, t.x, t.y, t.side, t);
    if (A.color.length >= 3) this.glow(t, A.color, A.secs, 1);
    return 1 - A.part;
  }

  flyShot(s, dt) {
    const P = s.w.proj,
      x0 = s.x,
      y0 = s.y,
      z0 = s.z;
    let step = s.speed * dt;
    s.age += dt;
    if (s.scripted) {
      if (s.done || s.dud) {
        s.done = true;
        return false;
      }
      if (s.stationary) {
        if (s.attachment) s.follow();
        return true;
      }
      s.advance(this.time);
      step = Math.hypot(s.x - x0, s.y - y0);
    }
    if (s.dud && s.left <= 0) return this.shotEnds(s, null);
    const cat = s.cat;
    if (!s.scripted && cat === CAT.MISSILE) {
      let T = s.target;
      if (!T || T.dead || T.inside) {
        T = s.target = null;
        const scan = (P._scan ??= P.num('Projectile_Max_Scan_Range', 0));
        if (scan > 0) {
          let bd = scan * scan;
          for (const o of this.foesNear(s.x, s.y, scan))
            if (this.shotMeets(o, s) && !o.spot) {
              const d2 = (o.x - s.x) ** 2 + (o.y - s.y) ** 2 + (o.z - s.z) ** 2;
              if (d2 < bd) {
                bd = d2;
                T = o;
              }
            }
          s.target = T;
        }
      }
      if (T) {
        const turn = (P._turn ??= (P.num('Max_Rate_Of_Turn', 0) * LOGIC_FPS * Math.PI) / 180) * dt;
        let gx = T.x,
          gy = T.y,
          gz = T.z + T.aimZ;
        if (s.ox && s.oy && s.oz) {
          const h = T.heading || 0,
            c = Math.cos(h),
            si = Math.sin(h);
          gx += s.ox * c - s.oy * si;
          gy += s.ox * si + s.oy * c;
          gz += s.oz;
        }
        const wx = gx - s.x,
          wy = gy - s.y,
          wz = gz - s.z,
          wl = Math.hypot(wx, wy, wz) || 1,
          il = 1 / s.speed;
        turnToward(_turn3, s.vx * il, s.vy * il, s.vz * il, wx / wl, wy / wl, wz / wl, turn);
        s.vx = _turn3.x * s.speed;
        s.vy = _turn3.y * s.speed;
        s.vz = _turn3.z * s.speed;
      }
    }
    if (s.path) {
      s.flown += step;
      shotPathAt(_at, s.path, s.flown);
      s.x = _at.x;
      s.y = _at.y;
      s.z = _at.z;
      s.vx = _at.dx * s.speed;
      s.vy = _at.dy * s.speed;
      s.vz = _at.dz * s.speed;
      if (s.flown >= s.path.total) {
        s.ax = s.x;
        s.ay = s.y;
        return this.shotEnds(s, null);
      }
    } else if (!s.scripted && cat !== CAT.STATIC_BOMB) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (cat === CAT.GRENADE) {
        s.vz = s.vz0 - s.w.fall * s.age;
        s.z = s.sz + s.vz0 * s.age - s.w.fall * s.age * s.age * 0.5;
      } else if (cat === CAT.BOMB || cat === CAT.CLUSTER_BOMB) {
        s.fall += (P._fallAcc ??= P.num('Projectile_Bomb_Fall_Accel_Rate', 0) * LOGIC_FPS * LOGIC_FPS) * dt;
        s.z += (s.vz - s.fall) * dt;
      } else s.z += s.vz * dt;
      s.flown += step;
    }
    s.left = cat === CAT.GRENADE ? Math.max(1, s.total - s.age * s.speed) : s.total - s.flown;
    s.bz = s.z;
    if (cat === CAT.LIGHT_SABER) {
      const r = (P._stunR ??= P.num('Projectile_Stun_Radius', 0));
      if (r > 0)
        for (const o of this.foesNear(s.x, s.y, r).slice()) {
          if (!this.shotMeets(o, s) || (o.x - s.x) ** 2 + (o.y - s.y) ** 2 + (o.z + o.aimZ * 0.6 - s.z) ** 2 > r * r) continue;
          this.hurt(o, s.damage * db.damageMod(s.w.damageType, o.armor), s.from, '', s.w.proj);
        }
    } else if (cat !== CAT.STATIC_BOMB) {
      let hit = null,
        ht = 2;
      const contact = s.sticky ? { bone: -1 } : null;
      let hitBone = -1;
      for (const o of this.foesNear(s.x, s.y, step + this.hitMax)) {
        // Nearly every unit the grid hands over is too far for this step. Nothing dead is ever struck, and for a
        // unit whose collision mesh is already known the reach test below can be asked first, before whose side
        // it is on.
        if (o.dead) continue;
        if (!(this.shooter && o.structure) && o.coll !== undefined && o.collModel === (o.inst && o.inst.model)) {
          const near = Math.max(o.coll ? o.collR : o.hitRadius, o.collBall || 0) + step;
          if ((o.x - s.x) ** 2 + (o.y - s.y) ** 2 > near * near) continue;
        }
        if (!this.shotMeets(o, s) && !(this.shooter && this.shooter.blocks(o, s))) continue;
        // in land Battlefront a building or turret is as solid as it is drawn, whichever part of it a shot meets
        const shape = this.shooter && o.structure ? this.shooter.shapeOf(o) : null;
        if (shape) {
          const near = shape.radius + step;
          if ((o.x - s.x) ** 2 + (o.y - s.y) ** 2 > near * near) continue;
          if (contact) contact.bone = -1;
          const at = shape.strike(this.time, x0, y0, z0, s.x, s.y, s.z, contact);
          if (at >= 0 && at < ht) {
            ht = at;
            hit = o;
            if (contact) hitBone = contact.bone;
          }
          // (the computer aims at the middle of a building, which can be a gap between its parts: its shots at a
          // building also hit the collision mesh)
          if (at >= 0 || o !== s.target) continue;
        }
        const C = this.meshOf(o),
          r = C ? o.collR : o.hitRadius,
          h = Math.max(r, o.aimZ * 0.6),
          reach = Math.max(r, o.collBall || 0) + step;
        if ((o.x - s.x) ** 2 + (o.y - s.y) ** 2 > reach * reach) continue;
        const oz = this.fixed && !o.structure ? o.z : o.holder.position.z;
        if (C && (Math.max(z0, s.z) < oz + o.collLo - r || Math.min(z0, s.z) > oz + o.collHi + r)) continue;
        const tall = !C && this.shooter && o.kind === 'INFANTRY' ? this.shooter.heightOf(o) : 0;
        if (contact) contact.bone = -1;
        let tt = C
          ? this.meshStrike(o, x0, y0, z0, s.x, s.y, s.z, contact)
          : tall
            ? sweep(x0, y0, z0, s.x, s.y, s.z, o.x, o.y, o.z + tall * 0.5, 0, r, r, tall * 0.5)
            : sweep(x0, y0, z0, s.x, s.y, s.z, o.x, o.y, o.z + o.aimZ * 0.6, 0, r, r, h);
        if (tt < 0 && o.collBall > 0) tt = sweep(x0, y0, z0, s.x, s.y, s.z, o.x, o.y, o.z, 0, o.collBall, o.collBall, o.collBall);
        if (tt >= 0 && tt < ht) {
          ht = tt;
          hit = o;
          if (contact) hitBone = contact.bone;
        }
      }
      if (s.scripted) return s.finishStep(this, { x: x0, y: y0, z: z0 }, hit, ht, hitBone);
      const gz = heightAt(this.terrain, s.x, s.y);
      const ga = z0 - heightAt(this.terrain, x0, y0),
        T = s.target,
        closing =
          cat === CAT.DEFAULT &&
          !!T &&
          !T.dead &&
          T.x !== undefined &&
          Math.sign(s.x - x0) === Math.sign(T.x - x0) &&
          Math.sign(s.y - y0) === Math.sign(T.y - y0) &&
          Math.sign(s.z - z0) === Math.sign(T.z + (T.aimZ || 0) - z0);
      if (!closing && s.z < gz && ga > 0) {
        const gt = ga / (ga - (s.z - gz));
        if (!hit || gt < ht) {
          hit = null;
          ht = gt;
          s.ground = true;
        }
      }
      let rock = false;
      if (this.shooter && !s.ground) {
        const rt = this.shooter.rockCut(s, x0, y0, z0, s.x, s.y, s.z, true);
        if (rt >= 0 && (!hit || rt < ht)) {
          hit = null;
          ht = rt;
          rock = true;
        }
      }
      if (hit || s.ground || rock) {
        s.x = x0 + (s.x - x0) * ht;
        s.y = y0 + (s.y - y0) * ht;
        s.z = z0 + (s.z - z0) * ht;
        if (s.ground) s.z = heightAt(this.terrain, s.x, s.y);
        s.ax = s.x;
        s.ay = s.y;
        return this.shotEnds(s, hit);
      }
    }
    const life = (P._life ??= P.num('Projectile_Max_Lifetime', 0));
    if (cat !== CAT.LIGHT_SABER && (s.reach > 0 && !(cat === CAT.GRENADE && life > 0) ? s.flown >= s.reach : life > 0 && s.age >= life)) {
      s.ax = s.x;
      s.ay = s.y;
      s.expired = true;
      return this.shotEnds(s, null);
    }
    if (
      cat === CAT.DEFAULT &&
      (P._ewr ??= P.bool('Explode_When_Reached_Target_Radius', false)) &&
      (s.x - s.sx) ** 2 + (s.y - s.sy) ** 2 + (s.z - s.sz) ** 2 >= (s.aimX - s.sx) ** 2 + (s.aimY - s.sy) ** 2 + (s.aimZ - s.sz) ** 2
    ) {
      s.ax = s.x;
      s.ay = s.y;
      return this.shotEnds(s, null);
    }
    return true;
  }

  meshOf(o) {
    const m = o.inst && o.inst.model;
    if (o.coll !== undefined && o.collModel === m) return o.coll;
    if (!m || !o.holder) return null;
    const C = (o.coll = collisionBoxOf(m) || collisionOf(m)),
      k = (o.type._cbm ??= o.type.num('Collision_Box_Modifier', 1)),
      bx = o.inst.box,
      sc = o.holder.scale.x;
    o.collModel = m;
    o.collT = undefined;
    o.collBall = k > 1 && bx && !bx.isEmpty() ? Math.max(bx.max.x - bx.min.x, bx.max.y - bx.min.y, bx.max.z - bx.min.z) * 0.5 * sc * k : 0;
    if (C) {
      const B = C.box;
      o.collLo = B[2] * sc;
      o.collHi = B[5] * sc;
      o.collR = Math.max(Math.hypot(Math.max(-B[0], B[3]), Math.max(-B[1], B[4])) * sc, o.collBall);
      if (o.structure) {
        o.holder.updateMatrixWorld(true);
        o.collInv = new THREE.Matrix4().copy(o.inst.root.matrixWorld).invert();
      }
    } else o.collR = o.collBall;
    return C;
  }

  meshStrike(o, x0, y0, z0, x1, y1, z1, contact = null) {
    if (!o.structure && o.collT !== this.time) {
      const h = o.holder,
        r = o.inst.root;
      o.collT = this.time;
      o.collInv ??= new THREE.Matrix4();
      if (this.fixed)
        o.collInv.compose(
          _msP.set(o.x, o.y, o.z),
          _msQ.setFromAxisAngle(_Z, (o.loco?.sec && o.face !== undefined ? o.face : o.heading) + Math.PI / 2),
          h.scale
        );
      else o.collInv.compose(h.position, h.quaternion, h.scale);
      if (r !== h) o.collInv.multiply(_msM.compose(r.position, r.quaternion, r.scale));
      o.collInv.invert();
    }
    const a = _ms0.set(x0, y0, z0).applyMatrix4(o.collInv),
      b = _ms1.set(x1, y1, z1).applyMatrix4(o.collInv);
    return meshHit(o.coll, a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, contact);
  }

  shotMeets(o, s) {
    if (o.dead || o.inside || o.x === undefined || o.spot || !(o.hitRadius > 0)) return false;
    if (!(o.type.collidable ??= o.type.bool('Collidable_By_Projectile_Living', false))) return false;
    if (o === s.target) return true;
    const side = s.from.side;
    return side >= 0 && o.side >= 0 && !this.ally(side, o.side) && (o.side !== this.wild || !!o.squad?.native);
  }

  shotDamage(s) {
    const sw = s.w;
    sw.blastR ??= sw.proj.num('Projectile_Blast_Area_Range', 0);
    sw.blastD ??= sw.proj.num('Projectile_Blast_Area_Damage', 0);
    return s.damage === 0 && sw.blastR > 0 && sw.blastD > 0 ? sw.blastD * (s.mult ?? 1) : s.damage;
  }

  shotBlast(s, x, y, hit) {
    const sw = s.w;
    sw.blastR ??= sw.proj.num('Projectile_Blast_Area_Range', 0);
    sw.blastD ??= sw.proj.num('Projectile_Blast_Area_Damage', 0);
    if (!(sw.blastR > 0 && sw.blastD > 0) || s.dud) return;
    if (this.onBlast) this.onBlast(x, y, s.z, sw.blastR, sw.proj, s, hit);
    sw.blastTiers ??= sw.proj.bool('Projectile_Blast_Area_Dropoff') ? sw.proj.num('Projectile_Blast_Area_Dropoff_Tiers', 5) : 0;
    sw.blastMax ??= sw.proj.num('Projectile_Blast_Area_Max_Victims', 5000);
    const r2 = sw.blastR * sw.blastR,
      amount = sw.blastD * (s.mult ?? 1);
    let n = 0;
    for (const o of this.foesNear(x, y, sw.blastR).slice()) {
      if (o === hit || o.dead || airborne(o) || !this.blastReaches(o, s.from.side, sw.proj)) continue;
      const d2 = (o.x - x) ** 2 + (o.y - y) ** 2;
      if (d2 > r2) continue;
      this.hurt(
        o,
        amount * blastFactor(Math.sqrt(d2), sw.blastR, sw.blastTiers) * db.damageMod(sw.damageType, o.armor),
        s.from,
        '',
        sw.proj
      );
      if (++n >= sw.blastMax) break;
    }
  }

  shotEnds(s, hit) {
    s.struck = hit || null;
    // share of the damage the target's armour lets through; the impact effects pick the armour-reduced detonation from it
    s.armorShare = hit && hit.armor !== undefined ? db.damageMod(s.w.damageType, hit.armor) : 1;
    if (this.onStrike) this.onStrike(s, hit);
    const blocked = !!hit && !!this.shooter && !this.shotMeets(hit, s);
    if (hit && !blocked) {
      if (!this.deflects(hit, s)) {
        const fixed = this.shooter ? this.shooter.fixedHit(s, hit) : null;
        if (fixed !== null) this.hurt(hit, fixed, s.from, 'fixed', s.w.proj, s);
        else
          this.hurt(
            hit,
            this.shotDamage(s) *
              db.damageMod(s.w.damageType, hit.armor) *
              this.absorbs(hit, s) *
              (this.shooter ? this.shooter.hitScale(s, hit) : 1),
            s.from,
            '',
            s.w.proj,
            s
          );
      }
    } else if (!hit) this.misses = (this.misses || 0) + 1;
    if (!s.shieldAbsorbed) this.shotBlast(s, s.x, s.y, hit);
    if (s.onLand) s.onLand(s);
    else if (this.onImpact) this.onImpact(s);
    s.done = true;
    return false;
  }

  // A hardpoint's own turret turns to `rel` (from where it rests) and lifts its barrels to `rise`, at its own speed.
  turnGunTurret(T, rel, rise, dt) {
    const want = Math.max(-T.extent / 2, Math.min(T.extent / 2, rel)),
      step = T.speed * dt;
    let d = want - T.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    T.yaw += Math.abs(d) <= step ? d : Math.sign(d) * step;
    if (T.bone && T.base) T.bone.quaternion.copy(T.base).multiply(_q.setFromAxisAngle(_Z, T.yaw));
    if (!T.barrel) return;
    const lift = Math.max(-T.lift, Math.min(T.lift, rise)),
      dp = lift - T.pitch;
    T.pitch += Math.abs(dp) <= step ? dp : Math.sign(dp) * step;
    T.barrel.quaternion
      .copy(T.barrelBase)
      .multiply(_q.setFromAxisAngle(T.pitchAxis === 1 ? _Y : T.pitchAxis === 0 ? _X : _Z, T.pitch * T.pitchSign));
  }

  fireGuns(u, dt) {
    if (this.aiSuspended || this.calmSides?.has(u.side)) return;
    if (this.shooter && !this.shooter.manned(u)) return;
    let hidden = null,
      hideG = null,
      seen = false,
      face = null,
      farthestStuck = 0,
      farthestReaching = 0,
      mainGunFace = null;
    const own = u.squad.direct && !(this.shooter && this.shooter.artyOf(u.squad)) ? u.squad.direct : null,
      foe = u.squad.foe && u.squad.foe.members.length ? u.squad.foe : null;
    for (const g of u.guns) {
      g.cooldown -= dt;
      if (!modeAllows(g.modes, u.squad.abilities)) continue;
      const D = own || (this.shooter ? this.shooter.gunner(u) : null),
        a = D && D.firing && D.target;
      let t = D
        ? a && (a.spot && D.far ? true : !a.dead && Math.hypot(a.x - u.x, a.y - u.y) <= g.range + (a.hitRadius > 0 ? a.hitRadius : 0))
          ? a
          : null
        : g.target &&
            !g.target.dead &&
            !g.target.inside &&
            this.targetEnemy(u, g.target) &&
            Math.hypot(g.target.x - u.x, g.target.y - u.y) <= g.range + this.edgeOf(g.target)
          ? g.target
          : null;
      // Losing a target allows an immediate search. Empty scans are more than half a second apart.
      const lostTarget = g.target && !t && g.scanAt !== Infinity;
      if (!D && (lostTarget || this.time >= g.scanAt) && (!t || (foe && t.squad !== foe))) {
        g.scanAt = this.time + (Math.floor(LOGIC_FPS / 2) + 1) / LOGIC_FPS;
        t = (foe && this.nearestFoe(u, foe.members, g.range, g)) || t || this.nearestFoe(u, this.units, g.range, g);
      }
      if (t && g.minRange > 0 && !t.spot && Math.hypot(t.x - u.x, t.y - u.y) < g.minRange) t = null;
      if (t) {
        const head = g.onHead ? u.turret : null,
          cone = () => {
            const r = Math.atan2(t.y - u.y, t.x - u.x) - u.heading - (g.facing || 0) - (head ? head.yaw : 0);
            return Math.atan2(Math.sin(r), Math.cos(r));
          };
        let rel = cone();
        if (
          head &&
          Math.abs(rel) > g.cone / 2 &&
          head.target &&
          head.target !== t &&
          !this.gunExcludes(g, head.target) &&
          !head.target.dead &&
          this.targetEnemy(u, head.target) &&
          Math.hypot(head.target.x - u.x, head.target.y - u.y) <= g.range + this.edgeOf(head.target)
        ) {
          t = head.target;
          rel = cone();
        }
        if (
          head &&
          Math.abs(rel) > g.cone / 2 &&
          (Math.abs(Math.atan2(Math.sin(rel + head.yaw), Math.cos(rel + head.yaw))) <= head.extent + g.cone / 2 || this.headTurns(u))
        ) {
          g.target = t;
          g.left = 0;
          continue;
        }
        const T = g.turret;
        if (T) {
          let rise = 0;
          if (T.barrel) {
            const D = Math.hypot(t.x - u.x, t.y - u.y);
            rise = Math.atan2(t.z + t.aimZ - (u.z + u.aimZ), D);
            if (lobOf(g) > 0) {
              const L = lob(g, D, t.z + t.aimZ - (u.z + u.aimZ));
              if (L) rise = L.angle;
            }
          }
          this.turnGunTurret(T, rel, rise, dt);
          let off = rel - T.yaw;
          off = Math.atan2(Math.sin(off), Math.cos(off));
          if (Math.abs(off) > Math.max(0.12, Math.min(g.cone / 2, 0.3))) {
            const outOfArc = Math.abs(rel) > T.extent / 2;
            if (!D && face === null && outOfArc) face = rel;
            if (!outOfArc) farthestReaching = Math.max(farthestReaching, g.range);
            else if (!D && g.range > farthestStuck) {
              farthestStuck = g.range;
              mainGunFace = rel;
            }
            g.target = t;
            g.left = 0;
            continue;
          }
        } else if (g.cone < Math.PI * 2 && Math.abs(rel) > g.cone / 2) t = null;
      }
      g.target = t;
      if (!t) {
        g.left = 0;
        continue;
      }
      if (this.clearShooting() && !t.spot && this.shotBlocked(u, t, g)) {
        g.left = 0;
        g.target = null;
        if (!hidden) {
          hidden = t;
          hideG = g;
        }
        continue;
      }
      seen = true;
      farthestReaching = Math.max(farthestReaching, g.range);
      if (this.shooter && !this.shooter.footGun(u, t, dt)) continue;
      this.burst(u, t, g, dt);
    }
    // guns of the same range on both flanks would turn it back and forth: one of them reaching is enough
    const followsMainGun = this.hullFollowsMainGun && farthestStuck > farthestReaching;
    if (followsMainGun) face = mainGunFace;
    if (face !== null && (!seen || followsMainGun) && this.headTurns(u)) {
      const step = u.turn * dt;
      u.heading += Math.abs(face) <= step ? face : Math.sign(face) * step;
    }
    if (hidden && !seen && !u.weapon && this.repositions(u.squad)) this.seekClear(u.squad, u, hidden, hideG);
  }

  fight(u, dt) {
    if (u.special && u.special.lock) {
      u.path = [];
      u.target = null;
      return true;
    }
    if ((this.aiSuspended || this.calmSides?.has(u.side)) && !u.squad.foe) {
      u.target = null;
      return false;
    }
    const w = u.weapon;
    if (u.squad.foe && u.squad.pursuit && this.searchHiddenTarget(u.squad)) {
      u.target = null;
      if (w) w.cooldown -= dt;
      return false;
    }
    if (w && u.needsDeploy && !u.deployed) {
      const sq = u.squad,
        e = sq.foe && sq.foe.members[0];
      if (e && !u.setup && !u.rooted && !u.path.length) {
        const d = Math.hypot(e.x - u.x, e.y - u.y);
        if (d <= u.range && d >= u.minRange) this.useAbility(sq, 'DEPLOY');
        else if (d > u.range && this.time >= (sq.advance || 0)) this.advance(sq);
      }
      return false;
    }
    if (!w && u.guns && u.squad.foe && !u.squad.direct) {
      const q = u.squad;
      if (!q.foe.members.length || this.lostFoe(q)) q.foe = null;
      else if (this.time >= (q.advance || 0)) this.advance(q);
    }
    if (!w || (u.cloaked && !u.squad.foe)) return false;
    w.cooldown -= dt;
    const sq = u.squad;
    if (sq.foe && this.lostFoe(sq)) sq.foe = null;
    const foe = sq.foe && sq.foe.members.length ? sq.foe : (sq.foe = null);
    const team = sq.box && !sq.ext ? sq.box : null,
      reach = u.range + (team ? team.slack : 0);
    const D = sq.direct;
    const walking = u.path.length || (team && team.path.length);
    if (w.hp && !D && walking && (!foe || (team && team.path.length)) && !(u.still ??= u.type.bool('Is_Stationary_When_Attacking'))) {
      if (foe && this.time >= sq.advance) this.advance(sq);
      this.moveFire(u, w, foe, reach, dt);
      return false;
    }
    let t = null;
    if (D) {
      if (team && team.path.length) {
        u.target = null;
        return false;
      }
      const a = D.firing && D.target;
      t = a && !a.dead && Math.hypot(a.x - u.x, a.y - u.y) <= reach + (a.hitRadius > 0 ? a.hitRadius : 0) ? a : null;
    } else {
      if (team && team.path.length) {
        if (foe && this.time >= sq.advance) this.advance(sq);
        u.target = null;
        return false;
      }
      if (foe && this.time >= sq.advance && (team || !sq.members.some(m => m.target && m.target.squad === foe))) this.advance(sq);
      t =
        u.target &&
        !u.target.dead &&
        this.targetEnemy(u, u.target) &&
        Math.hypot(u.target.x - u.x, u.target.y - u.y) <= reach + this.edgeOf(u.target)
          ? u.target
          : null;
      if (t && !foe) t = this.rethink(u, t, reach);
      if (!t && u.target) u.awaitsSearch = true;
      if (!t && this.time >= (u.scanAt || 0)) {
        u.awaitsSearch = false;
        u.scanAt = this.time + 0.2 + simRandom() * 0.15;
        if (foe) t = this.nearestFoe(u, foe.members, reach);
        if (!t && (!u.path.length || u.turret || foe)) t = this.nearestFoe(u, this.units, reach);
      }
    }
    if (t && u.minRange > 0 && Math.hypot(t.x - u.x, t.y - u.y) < u.minRange) t = null;
    // Not worth turning to another foe when the squad goes after its own before he could turn there and back.
    if (t && foe && t !== u.target && t.squad !== foe && team && sq.advance > this.time && !this.squadInReach(sq, foe)) {
      const turning = (2 * Math.abs(angleBetween(u.heading, Math.atan2(t.y - u.y, t.x - u.x)))) / (u.turn || 3);
      if (!D && sq.advance - this.time < turning) t = null;
    }
    // With his foe gone he stays facing that way for a moment: mostly another one comes or the squad goes on.
    if (t) u.watchesUntil = this.time + 1;
    u.target = t;
    if (!t) {
      // A soldier who has lost his target stays as he is until he has looked for the next one, instead of turning back to
      // his place for a moment. With nobody in reach teamWalk() turns him.
      const inTeam = !!team && !!u.slot,
        waits = !D && !!u.awaitsSearch;
      if (inTeam && waits) return true;
      const near = foe && !u.path.length && !inTeam ? foe.members.find(m => !m.dead) : null;
      if (near) {
        let rel = Math.atan2(near.y - u.y, near.x - u.x) - u.heading;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        if (u.turret && Math.abs(rel) <= u.turret.extent) {
          u.turret.wantPitch = 0;
          this.aimTurret(u, rel, dt);
        } else if (!u.rooted && !u.steered && !u.setup && u.speed > 0 && this.time >= u.watchesUntil) {
          const step = (u.stopTurn || u.turn) * dt;
          u.heading += Math.abs(rel) <= step ? rel : Math.sign(rel) * step;
        }
        return false;
      }
      if (u.turret && !waits) {
        u.turret.wantPitch = u.setup ? u.turret.restUp || 0 : 0;
        this.aimTurret(u, 0, dt);
      }
      return false;
    }
    const want = Math.atan2(t.y - u.y, t.x - u.x);
    let aimed;
    if (u.turret) {
      let rel = want - u.heading;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const inArc = Math.abs(rel) <= u.turret.extent;
      let rise = Math.atan2(t.z + t.aimZ - (u.z + u.aimZ), Math.hypot(t.x - u.x, t.y - u.y));
      if (lobOf(w) > 0) {
        const L = lob(w, Math.hypot(t.x - u.x, t.y - u.y), t.z + t.aimZ - (u.z + u.aimZ));
        if (L) rise = L.angle;
      }
      u.turret.wantPitch = Math.max(-u.turret.lift, Math.min(u.turret.lift, rise));
      aimed = this.aimTurret(u, Math.max(-u.turret.extent, Math.min(u.turret.extent, rel)), dt) && inArc;
      if (!inArc && !u.path.length && !u.steered) {
        const step = u.turn * dt;
        u.heading += Math.abs(rel) <= step ? rel : Math.sign(rel) * step;
      }
    } else {
      if (u.path.length && !foe) return false;
      if (u.path.length && foe && t.squad !== foe) return false;
      if (u.path.length && sq.clearGo > this.time) return false;
      u.path = [];
      let da = want - u.heading;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const step = u.steered ? 0 : u.turn * dt;
      u.heading += Math.abs(da) <= step ? da : Math.sign(da) * step;
      const cone = (u.cone ??= (u.type.num('Turret_Rotate_Extent_Degrees', 360) || 360) * DEG);
      const stance = animSet(u.type, this.map);
      aimed =
        Math.abs(da - (Math.abs(da) <= step ? da : Math.sign(da) * step)) <= cone &&
        !(stance.ready && stance.kinds.has('ATTACKIDLE') && (u.animKind === 'idle' || u.animKind === 'move'));
    }
    if (aimed && this.clearShooting() && this.shotBlocked(u, t, w)) {
      aimed = false;
      if (!D && this.time >= (u.scanAt || 0)) {
        u.scanAt = this.time + 0.5;
        const alt = (foe && this.nearestFoe(u, foe.members, reach)) || this.nearestFoe(u, this.units, reach);
        if (alt) u.target = alt;
      }
      if (this.repositions(sq)) this.seekClear(sq, u, t, w);
    }
    if (aimed && specialAttack(this, u, t, dt)) {
      if (u.special && u.special.kind === 'quake') this.setAnim(u, 'attack');
      return true;
    }
    if (aimed && (w.modes === undefined || modeAllows(w.modes, sq.abilities))) this.burst(u, t, w, dt);
    if (u.path.length) return false;
    this.setAnim(u, 'attack');
    return true;
  }

  clearShooting() {
    return !!(this.clearShots && globalThis.clearShots);
  }

  repositions(sq) {
    return this.clearShooting() && !(this.time < (sq.clearFail || 0));
  }

  shotBlocked(u, t, w) {
    if (u.flies || !(w.speed > 0) || lobOf(w) > 0) return false;
    const c = categoryOf(w.proj);
    if (c !== CAT.DEFAULT && c !== CAT.LASER && c !== CAT.MISSILE) return false;
    if (w.losT === t && this.time < w.losAt) return w.losBad;
    w.losT = t;
    w.losAt = this.time + 0.5;
    let x = u.x,
      y = u.y,
      z = u.z + u.aimZ;
    const M = w.muzzles && w.muzzles.length ? w.muzzles[w.fixed >= 0 ? w.fixed : 0] : null;
    if (M) {
      this.boneAt(u, M.bone, _up);
      x = _up.x;
      y = _up.y;
      z = _up.z;
    }
    w.muzzleLift = z - u.z;
    return (w.losBad = this.lineBlocked(x, y, z, t));
  }

  lineBlocked(x0, y0, z0, t) {
    const x1 = t.x,
      y1 = t.y,
      z1 = t.z + t.aimZ,
      d = Math.hypot(x1 - x0, y1 - y0),
      n = Math.ceil(d / (CELL * 0.5)),
      tm = this.meshOf(t) ? this.meshStrike(t, x0, y0, z0, x1, y1, z1) : -1,
      end = tm >= 0 ? tm : Math.min(0.95, 1 - Math.max(0, t.hitRadius || 0) / (d || 1));
    for (let i = 1; i < n; i++) {
      const k = i / n;
      if (k > 0.05 && k < end && heightAt(this.terrain, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k) > z0 + (z1 - z0) * k + 1) return true;
    }
    return false;
  }

  seekClear(sq, u, t, w) {
    if (this.time < (sq.clearAt || 0) || sq.direct || u.rooted || u.setup || (u.needsDeploy && u.deployed) || !(u.speed > 0)) return;
    const box = this.teamOf(sq);
    if (sq.members.some(m => m.path.length) || (box && box.path.length)) return;
    sq.clearAt = this.time + 3;
    const live = sq.members.filter(m => !m.dead);
    if (!live.length) return;
    const cx = live.reduce((a, m) => a + m.x, 0) / live.length,
      cy = live.reduce((a, m) => a + m.y, 0) / live.length,
      spread = Math.max(CELL, ...live.map(m => Math.hypot(m.x - cx, m.y - cy))),
      R = Math.min(u.range * 0.85, Math.hypot(u.x - t.x, u.y - t.y)),
      base = Math.atan2(cy - t.y, cx - t.x),
      lift = w?.muzzleLift ?? u.aimZ,
      need = u.need || 1,
      clear = (x, y) => !this.lineBlocked(x, y, heightAt(this.terrain, x, y) + lift, t);
    let best = null;
    for (let k = 0; k <= 24; k++) {
      const a = base + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.26;
      for (const f of [1, 0.65, 0.4]) {
        const r = R * f,
          x = t.x + Math.cos(a) * r,
          y = t.y + Math.sin(a) * r;
        if (r < u.minRange || Math.hypot(x - cx, y - cy) < CELL || !this.isOpen(x, y, need) || !clear(x, y)) continue;
        const px = -Math.sin(a) * spread,
          py = Math.cos(a) * spread,
          bx = Math.cos(a) * spread,
          by = Math.sin(a) * spread,
          score = clear(x + px, y + py) + clear(x - px, y - py) + clear(x + bx, y + by);
        if (score === 3) {
          best = { x, y, score };
          break;
        }
        if (score && (!best || score > best.score)) best = { x, y, score };
      }
      if (best && best.score === 3) break;
    }
    if (best) {
      this.order(sq, best.x, best.y, Math.atan2(t.y - best.y, t.x - best.x));
      sq.clearGo = this.time + 2 + Math.hypot(best.x - cx, best.y - cy) / Math.max(5, u.speed);
      return;
    }
    sq.clearAt = this.time + 6;
    sq.clearFail = this.time + 6;
  }

  moveFire(u, w, foe, reach, dt) {
    let t = u.target && !u.target.inside && this.nearestFoe(u, [u.target], reach, w) ? u.target : null;
    if (!t && this.time >= (u.scanAt || 0)) {
      u.scanAt = this.time + 0.2 + simRandom() * 0.15;
      t = (foe && this.nearestFoe(u, foe.members, reach, w)) || this.nearestFoe(u, this.units, reach, w);
    }
    if (t && u.minRange > 0 && Math.hypot(t.x - u.x, t.y - u.y) < u.minRange) t = null;
    u.target = t;
    if (!t || (this.clearShooting() && this.shotBlocked(u, t, w)) || (w.modes !== undefined && !modeAllows(w.modes, u.squad.abilities))) {
      w.left = 0;
      return;
    }
    this.burst(u, t, w, dt);
  }

  directArcs(u, out = []) {
    out.length = 0;
    if (!u || u.dead) return out;
    const add = (a, half, r) => {
      if (r > 0) out.push({ x: u.x, y: u.y, z: u.z, a, half: Math.min(Math.PI, half), r });
    };
    if (u.weapon) add(u.heading, u.turret ? u.turret.extent : u.direct && u.direct.throttle ? 0.35 : Math.PI, u.range);
    for (const g of u.guns || []) add(u.heading + (g.facing || 0), this.gunHalf(u, g), g.range);
    return out;
  }
  slotOf(lead, u) {
    const dx = u.x - lead.x,
      dy = u.y - lead.y,
      ch = Math.cos(lead.heading),
      sh = Math.sin(lead.heading);
    return { a: dx * ch + dy * sh, c: -dx * sh + dy * ch };
  }

  gunHalf(u, g) {
    const own = g.turret ? g.turret.extent / 2 + Math.min(g.cone / 2, 0.3) : g.cone >= Math.PI * 2 - 1e-3 ? Math.PI : g.cone / 2;
    return Math.min(Math.PI, own + (g.onHead && u.turret ? u.turret.extent : 0));
  }
  directBears(u, t) {
    if (!u || u.dead || !t) return false;
    const d = Math.hypot(t.x - u.x, t.y - u.y),
      hr = t.hitRadius > 0 ? t.hitRadius : 0;
    let rel = Math.atan2(t.y - u.y, t.x - u.x) - u.heading;
    rel = Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel)));
    if (u.weapon && d <= u.range + hr && rel <= (u.turret ? u.turret.extent : u.direct && u.direct.throttle ? 0.35 : Math.PI)) return true;
    return (u.guns || []).some(g => {
      if (d > g.range + hr) return false;
      let r = Math.atan2(t.y - u.y, t.x - u.x) - u.heading - (g.facing || 0);
      r = Math.abs(Math.atan2(Math.sin(r), Math.cos(r)));
      return r <= this.gunHalf(u, g);
    });
  }

  driveOpen(u, x, y) {
    return this.isOpen(x, y, (u.need & ~3) | 1) || !!(this.shooter && this.shooter.driveOk(u, x, y));
  }
  directStep(u, dt) {
    const D = u.direct,
      w = u.weapon;
    u.path = [];
    u.target = null;
    if (u.guns && u.side >= 0) this.fireGuns(u, dt);
    if (u.turret && !u.weapon && u.guns) this.aimHead(u, dt);
    let go = 0;
    const L = D.lead;
    if (u.rooted || u.suspended || u.setup) go = 0;
    else if (u === L || !L || L.dead) {
      u.heading -= Math.max(-1, Math.min(1, D.turn)) * Math.min(u.turn || 2, 2.2) * dt;
      go = (D.throttle > 0 ? u.speed : D.throttle < 0 ? -u.speed * 0.5 : 0) * dt;
      if (go) {
        const fx = u.x + Math.cos(u.heading) * go,
          fy = u.y + Math.sin(u.heading) * go;
        if (u.flies || this.driveOpen(u, fx, fy)) {
          u.x = fx;
          u.y = fy;
        }
      }
    } else {
      const o = D.slots.get(u) || D.slots.set(u, this.slotOf(L, u)).get(u),
        ch = Math.cos(L.heading),
        sh = Math.sin(L.heading);
      const sx = L.x + ch * o.a - sh * o.c,
        sy = L.y + sh * o.a + ch * o.c,
        dx = sx - u.x,
        dy = sy - u.y,
        d = Math.hypot(dx, dy);
      const turn = (want, k = 1) => {
        let da = want - u.heading;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        const s = Math.min(u.turn || 2, 2.2) * 2 * dt * k;
        u.heading += Math.abs(da) <= s ? da : Math.sign(da) * s;
      };
      if (d > 4) {
        const step = Math.min(d, u.speed * (d > 20 ? 1.33 : 1) * dt),
          fx = u.x + (dx / d) * step,
          fy = u.y + (dy / d) * step;
        if (u.flies || this.driveOpen(u, fx, fy)) {
          u.x = fx;
          u.y = fy;
          go = step;
        }
        turn(d > 12 ? Math.atan2(dy, dx) : L.heading);
      } else turn(L.heading);
    }
    u.v = dt > 0 ? Math.abs(go) / dt : 0;
    let shooting = false;
    const t = D.firing || (D.track && u.turret) ? D.target : null;
    if (w && !(u.needsDeploy && !u.deployed)) {
      w.cooldown -= dt;
      if (this.shooter && w.left > 0 && w.left < w.pulses && w.cooldown <= 0) {
        w.left = w.pulses;
        w.timer = 0;
      }
      if (t && (t.spot && D.far ? true : !t.dead && Math.hypot(t.x - u.x, t.y - u.y) <= u.range + (t.hitRadius > 0 ? t.hitRadius : 0))) {
        let rel = Math.atan2(t.y - u.y, t.x - u.x) - u.heading;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        let aimed;
        if (u.turret) {
          let rise = Math.atan2(t.z + t.aimZ - (u.z + u.aimZ), Math.hypot(t.x - u.x, t.y - u.y));
          if (lobOf(w) > 0) {
            const L = lob(w, Math.hypot(t.x - u.x, t.y - u.y), t.z + t.aimZ - (u.z + u.aimZ));
            if (L) rise = L.angle;
          }
          u.turret.wantPitch = Math.max(-u.turret.lift, Math.min(u.turret.lift, rise));
          aimed = this.aimTurret(u, Math.max(-u.turret.extent, Math.min(u.turret.extent, rel)), dt) && Math.abs(rel) <= u.turret.extent;
        } else {
          if (!go) {
            const step = u.turn * dt;
            const turned = Math.abs(rel) <= step ? rel : Math.sign(rel) * step;
            u.heading += turned;
            rel -= turned;
          }
          aimed = Math.abs(rel) < 0.35;
        }
        if (aimed && D.firing) {
          shooting = true;
          this.burst(u, t, w, dt);
        }
      } else if (u.turret) {
        u.turret.wantPitch = 0;
        this.aimTurret(u, 0, dt);
      }
    } else if (u.turret && D.track) {
      u.turret.wantPitch = 0;
      this.aimTurret(u, 0, dt);
    }
    this.setAnim(u, go ? 'move' : shooting ? 'attack' : 'idle');
    if (go) this.moveRate(u);
    if (!u.flies) u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.rotation.z = u.heading + Math.PI / 2;
    this.show(u, dt);
  }

  aimHead(u, dt) {
    const T = u.turret,
      D = this.shooter ? this.shooter.gunner(u) : null,
      aimAt = D && D.target && (D.target.spot || !D.target.dead) ? D.target : null,
      g = aimAt ? null : u.guns.find(g => g.onHead && g.target && !g.target.dead),
      t = aimAt || (g ? g.target : null);
    T.target = t;
    if (!t) {
      T.wantPitch = 0;
      this.aimTurret(u, 0, dt);
      return;
    }
    let rel = Math.atan2(t.y - u.y, t.x - u.x) - u.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const rise = Math.atan2(t.z + t.aimZ - (u.z + u.aimZ), Math.hypot(t.x - u.x, t.y - u.y));
    T.wantPitch = Math.max(-T.lift, Math.min(T.lift, rise));
    this.aimTurret(u, Math.max(-T.extent, Math.min(T.extent, rel)), dt);
    if (!aimAt && Math.abs(rel) > T.extent && this.headTurns(u)) {
      const step = u.turn * dt;
      u.heading += Math.abs(rel) <= step ? rel : Math.sign(rel) * step;
    }
  }

  // Turns a standing unit to what it uses an ability on. False once it faces it or goes somewhere.
  turnForAbility(u, dt) {
    const { x, y } = u.turnsTo,
      wanted = Math.atan2(y - u.y, x - u.x);
    if (u.path.length || (u.squad.box && !u.squad.ext && u.squad.box.path.length) || Math.abs(angleBetween(u.heading, wanted)) < 1e-3) {
      u.turnsTo = null;
      return false;
    }
    u.heading = turnedTowards(u.heading, wanted, u, dt);
    if (u.weapon) u.weapon.cooldown -= dt;
    u.v = u.mv = 0;
    u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.rotation.z = u.heading + Math.PI / 2;
    this.show(u, dt);
    return true;
  }

  ropeStep(u, dt) {
    const R = u.rope;
    if (R.held && (R.from.dead || R.from.gone)) R.held = false;
    if (R.held) {
      this.boneAt(R.from, R.bone, _ropeAt);
      u.x = _ropeAt.x;
      u.y = _ropeAt.y;
      u.z = _ropeAt.z;
      u.heading = R.from.heading;
    } else if (!R.landing) {
      const g = heightAt(this.terrain, u.x, u.y);
      u.z = Math.max(g, u.z - ROPE_SLIDE * dt);
      if (u.z <= g) {
        R.landing = true;
        u.cast = 0;
        if (!this.cast(u, 'ROPELAND')) u.rope = null;
      }
    } else if (this.time >= u.cast) u.rope = null;
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.rotation.z = u.heading + Math.PI / 2;
    this.show(u, dt);
  }

  aimTurret(u, rel, dt) {
    const T = u.turret;
    let d = rel - T.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const step = T.speed * dt;
    T.yaw += Math.abs(d) <= step ? d : Math.sign(d) * step;
    const dp = T.wantPitch - T.pitch;
    T.pitch += Math.abs(dp) <= step ? dp : Math.sign(dp) * step;
    return Math.abs(d) < 0.12;
  }

  pose(u, dt) {
    u.lagDt = 0;
    if (
      this.poseCache &&
      !u.pilot &&
      !u.rigged &&
      !u.recoil &&
      !u.turret?.kicks?.some(kick => this.time - kick.at < BARREL_KICK.snap + BARREL_KICK.back) &&
      cachedPose(u, dt, this)
    ) {
      if (u.looksOf !== false) looks(this, u, dt);
      return;
    }
    settlePose(u.inst);
    const recoil = u.recoil;
    if (recoil) {
      if (u.turret) this.restTurret(u.turret);
      recoil.lift();
      recoil.advance(dt);
      if (recoil.done) this.endRecoil(u);
    }
    if (u.anim) u.anim.step(dt);
    if (u.looksOf !== false) looks(this, u, dt);
    if (u.recoil) {
      u.recoil.lay();
      if (!u.turret) u.inst.syncFromBones();
    }
    if (u.turret) {
      this.turnTurret(u);
      u.inst.syncFromBones();
    }
  }

  // Takes the turret's own turn, tilt and barrel kick off its bones.
  restTurret(T) {
    for (const kick of T.kicks || []) if (kick.out && kick.bone.position.equals(kick.out)) kick.bone.position.copy(kick.base);
    for (const [bone, key] of [
      [T.barrel, 'pitch'],
      [T.bone, 'yaw']
    ])
      if (bone && T[key + 'Out'] && bone.quaternion.equals(T[key + 'Out'])) bone.quaternion.copy(T[key + 'Base']);
  }

  turnTurret(u) {
    const T = u.turret;
    const ax = i => (i === 1 ? _Y : i === 0 ? _X : _Z);
    const turn = (bone, key, axis, angle, lift = 0) => {
      if (!bone) return;
      if (T[key + 'Out'] && bone.quaternion.equals(T[key + 'Out'])) bone.quaternion.copy(T[key + 'Base']);
      (T[key + 'Base'] ||= new THREE.Quaternion()).copy(bone.quaternion);
      bone.quaternion.multiply(_q.setFromAxisAngle(ax(axis), angle));
      if (lift) bone.quaternion.multiply(_q.setFromAxisAngle(ax(T.pitchAxis), lift));
      (T[key + 'Out'] ||= new THREE.Quaternion()).copy(bone.quaternion);
    };
    turn(T.bone, 'yaw', T.axis, T.yaw, T.selfPitch ? T.pitch * (T.pitchSign || 1) : 0);
    if (T.barrel !== T.bone) turn(T.barrel, 'pitch', T.pitchAxis, T.pitch * (T.pitchSign || 1));
    for (const K of T.kicks || []) {
      const b = K.bone;
      if (K.out && b.position.equals(K.out)) b.position.copy(K.base);
      K.base.copy(b.position);
      const e = this.time - K.at,
        k = e < 0 ? 0 : e < BARREL_KICK.snap ? e / BARREL_KICK.snap : Math.max(0, 1 - (e - BARREL_KICK.snap) / BARREL_KICK.back) ** 2;
      if (k > 0) b.position.addScaledVector(K.dir, -K.len * k);
      (K.out ||= new THREE.Vector3()).copy(b.position);
    }
  }

  animRate(u, K) {
    if (u.structure) return 1;
    const t = u.type;
    if (/^MOVE/.test(K)) {
      const B = t.num('Scale_Factor', 1) * t.num('Movement_Animation_Speed', 0);
      return B > 0 && u.speed > 0 ? u.speed / LOGIC_FPS / B : 1;
    }
    if (/^TURN[LR]/.test(K)) {
      const r = t.num('Rotation_Animation_Speed', 0),
        turn = t.num('Stopped_Rate_Of_Turn', 0) > 0 ? t.num('Stopped_Rate_Of_Turn', 0) : t.num('Max_Rate_Of_Turn', 0) * landSpeedFactor();
      return r > 0 && turn > 0 ? turn / r : 1;
    }
    return 1;
  }

  moveRate(u) {
    if (u.animKind !== 'move' || !u.anim || !(u.speed > 0)) return;
    u.anim.speed = this.animRate(u, 'MOVE') * Math.max(0.1, Math.min(1, (u.v || 0) / u.speed));
  }

  startWalk(unit) {
    if (this.oneShot(unit, 'MOVESTART', 'move')) unit.fromStart = true;
  }

  // The step a walker comes to a halt with: the one that carries on from where its legs are. A walker that follows
  // another machine's battle is told which one it is.
  walkEnd(unit, toldKind = null) {
    const kinds = WALK_ENDS.filter(kind => variants(unit.type, kind, this.map));
    if (!kinds.length || (toldKind && !kinds.includes(toldKind))) return;
    const walk = unit.anim,
      starting = unit.once === 'move';
    let step = 0,
      offset = 0;
    if (!starting && walk && unit.animKind === 'move' && walk.anim.duration > 0) {
      const stepTime = walk.anim.duration / kinds.length,
        walked = ((unit.animT0 || 0) + (this.time - (unit.animAt ?? this.time)) * (walk.speed || 1)) % walk.anim.duration;
      step = Math.min(kinds.length - 1, Math.floor(walked / stepTime));
      offset = walked - step * stepTime;
    } else if (!starting && !toldKind) return;
    const kind = toldKind || kinds[step],
      clip = variants(unit.type, kind, this.map)[0];
    unit.anim = new AnimState(unit.inst, clip, { loop: false, time: Math.min(offset, clip.duration * 0.99), speed: this.animRate(unit, kind) });
    unit.once = 'idle';
    unit.onceKind = kind;
    unit.onceEnd = this.time + (clip.duration - unit.anim.time) / unit.anim.speed;
    unit.animKind = '~';
    unit.fromStart = false;
  }

  // Plays what a unit does on the machine that steers it: '~CLIP|during' is a clip played once, anything else a kind of
  // setAnim. Gives back what is shown now: null while a clip played once still has to end, so that it is asked again.
  followAnim(unit, kind, shown) {
    let playing = kind;
    if (kind && kind !== shown) {
      if (kind[0] === '~') {
        const [clipKind, during] = kind.slice(1).split('|');
        if (clipKind === 'MOVESTART') this.startWalk(unit);
        else if (WALK_ENDS.includes(clipKind)) this.walkEnd(unit, clipKind);
        else if (clipKind) this.oneShot(unit, clipKind, during || 'idle');
      } else {
        this.setAnim(unit, kind);
        if (unit.animKind?.startsWith('~')) playing = null;
      }
    }
    this.moveRate(unit);
    return playing;
  }

  locoOf(u) {
    const t = u.type,
      max = t.num('Max_Speed', 1) || 1,
      rate = v => (v > 0 && u.speed > 0 && !u.walkTrans ? (v / max) * u.speed * LOGIC_FPS : Infinity),
      close = t.num('Close_Enough_Angle_For_Move_Start', 0) || db.constants.num('CloseEnoughAngleForMoveStart', 180),
      sc = t.num('Scale_Factor', 1) || 1;
    const walkAcc = u.walkTrans ? this.walkRate(u, 'MOVESTART', u.speed / LOGIC_FPS) : 0,
      walkDec = u.walkTrans ? this.walkDecel(u) : 0;
    return {
      acc: walkAcc > 0 ? walkAcc : rate(t.num('OverrideAcceleration', 0)),
      dec: walkDec > 0 ? walkDec : rate(t.num('OverrideDeceleration', 0)),
      pending: !!u.walkTrans && !(walkAcc > 0),
      minFrac: t.num('Min_Speed_Fraction_For_Turn', 0),
      close: close * DEG,
      len: t.num('Overall_Length', 0) * sc,
      wid: t.num('Overall_Width', 0) * sc,
      sec: t.bool('UseSecondaryFacing')
        ? {
            inPlace: t.num('SecondaryTurnInPlaceROTCoefficient', 0.5),
            angle: (t.num('SecondaryTurnAngle', 90) || 90) * DEG,
            min: t.num('MinSecondaryTurnROTCoefficient', 0),
            max: t.num('MaxSecondaryTurnROTCoefficient', 1),
            look: t.num('SecondaryTurnLookaheadDistance', 0)
          }
        : null
    };
  }

  secondaryYaw(u, dt) {
    const S = u.loco.sec;
    if (u.face === undefined) u.face = u.heading;
    const moving = (u.mv || 0) > 0 && u.path.length > 0;
    let want = u.heading;
    if (moving) {
      let px = u.x,
        py = u.y,
        left = S.look,
        tx = u.path[0].x,
        ty = u.path[0].y;
      for (const p of u.path) {
        const seg = Math.hypot(p.x - px, p.y - py);
        tx = p.x;
        ty = p.y;
        if (seg >= left) {
          if (seg > 0) {
            tx = px + ((p.x - px) / seg) * left;
            ty = py + ((p.y - py) / seg) * left;
          }
          break;
        }
        left -= seg;
        px = p.x;
        py = p.y;
      }
      if (Math.hypot(tx - u.x, ty - u.y) > 1) want = Math.atan2(ty - u.y, tx - u.x);
    }
    let diff = want - u.face;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const k = moving ? Math.min(S.max, Math.max(S.min, (Math.abs(diff) / S.angle) * (u.mv / (u.speed || 1)))) : S.inPlace,
      step = k * u.turn * dt;
    u.face += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
    return u.face;
  }

  preTurnOf(u, da) {
    const deg = Math.abs(da) / DEG,
      L = da > 0 ? 'TURNL' : 'TURNR',
      full = u.stopTurn || u.turn;
    let anim = L,
      rate = full;
    if (deg < 22.5) {
      anim = L + '_QUARTER';
      rate = full * 0.25 * (deg / 11.25);
    } else if (deg < 45) {
      anim = L + '_HALF';
      rate = full * 0.5;
    }
    if (!variants(u.type, anim, this.map)) anim = variants(u.type, L, this.map) ? L : 'move';
    return { anim, rate: Math.max(rate, full * 0.05) };
  }

  walkRate(u, kind, v) {
    const t = u.type,
      B = t.num('Scale_Factor', 1) * t.num('Movement_Animation_Speed', 0),
      s = variants(t, kind, this.map),
      n = s && s[0].frames - (kind === 'MOVESTART' ? 0 : 1);
    if (!(B > 0) || !(n > 0) || !(v > 0)) return 0;
    return (B / n) * (v / B) * (v / B) * LOGIC_FPS * LOGIC_FPS;
  }

  walkDecel(u) {
    const V = u.speed / LOGIC_FPS;
    return this.walkRate(u, 'MOVE_ENDONE', Math.max(0.75 * V, (u.v || u.speed) / LOGIC_FPS));
  }

  walkStopStarts(u, d) {
    const dec = this.walkDecel(u),
      v = u.v || u.speed;
    if (!(dec > 0) || d > (v * v) / (2 * dec)) return false;
    this.walkEnd(u);
    u.stopping = { v, dec, to: u.path[u.path.length - 1] };
    return true;
  }

  walkStop(u, next, d, dt) {
    const s = u.stopping;
    s.v = Math.max(0, s.v - s.dec * dt);
    const go = Math.min(d, s.v * dt);
    if (d > 1e-6 && go > 0) {
      const nx = u.x + ((next.x - u.x) / d) * go,
        ny = u.y + ((next.y - u.y) / d) * go;
      if (this.isOpen(nx, ny, (u.need & ~3) | 1)) {
        u.x = nx;
        u.y = ny;
      }
    }
    u.v = dt > 0 ? go / dt : 0;
    if (s.v <= 0 || d - go < 0.5) {
      u.path = [];
      u.stopping = null;
      u.walking = false;
      u.v = 0;
    }
    u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.rotation.z = u.heading + Math.PI / 2;
    this.show(u, dt);
  }

  hoverStep(u, dt, moving) {
    const rate = u.speed * this.paceOf(u) * dt;
    if (moving && u.hoverState !== 1) u.hoverState = 2;
    if (u.hoverState === 2) {
      u.hoverZ = Math.min(u.hoverH, u.hoverZ + rate);
      if (u.hoverZ >= u.hoverH) u.hoverState = 1;
      return moving;
    }
    if (u.hoverState === 3) {
      u.hoverZ = Math.max(0, u.hoverZ - rate);
      if (u.hoverZ <= 0) u.hoverState = 0;
    }
    return false;
  }

  pursuit(u) {
    const rs = this.retreatState;
    return rs && u.side !== rs.player && u.side !== this.wild && u.side >= 0 && !rs.list.has(u) ? rs.pursue(u.side) : 1;
  }

  paceOf(u) {
    return (
      u.mod.speed *
      this.combatFactor(u, MOD.SPEED) *
      this.pursuit(u) *
      this.wxOf(u).speed *
      (u.gravity ?? 1) *
      (u.shell ? db.constants.num('Base_Shield_Speed_Modifier', 0.5) : 1)
    );
  }

  teamOf(q, keepPositions = false) {
    if (q.box !== undefined) return q.box;
    const m = q.members;
    if (!m.length || q.forming) return null;
    if (q.structure || !m.every(u => u.foot && !u.flies && /LAND_TEAM_INFANTRY_LOCOMOTOR/i.test(u.type.str('LandBehavior'))))
      return (q.box = null);
    const made = db.type(q.type.str('Create_Team_Type')),
      T = made || (q.type.has('ContainerArrangement') ? q.type : m[0].type);
    const num = (a, b) => T.num(a, 0) || T.num(b, 0),
      rate = v => (v > 0 ? v * LOGIC_FPS * LOGIC_FPS * landSpeedFactor() : Infinity),
      close = T.num('Close_Enough_Angle_For_Move_Start', 0) || db.constants.num('CloseEnoughAngleForMoveStart', 180);
    const baseMax = T.num('Max_Speed', m[0].type.num('Max_Speed', 1)) * LOGIC_FPS * landSpeedFactor();
    const box = (q.box = {
      teamType: T,
      x: m.reduce((a, u) => a + u.x, 0) / m.length,
      y: m.reduce((a, u) => a + u.y, 0) / m.length,
      heading: m[0].heading,
      speed: 0,
      path: [],
      face: null,
      baseMax,
      max: q.teamSpeed ?? baseMax,
      turn: T.num('Max_Rate_Of_Turn', 12) * LOGIC_FPS * DEG * landSpeedFactor(),
      accel: rate(num('Override_Acceleration', 'OverrideAcceleration')),
      decel: rate(num('Override_Deceleration', 'OverrideDeceleration')),
      minFrac: T.num('Min_Speed_Fraction_For_Turn', 0),
      close: close * DEG,
      scattered: /dart/i.test(T.str('ContainerArrangement')),
      lay: null,
      n: 0,
      k: 1,
      rear: 0,
      hw: 0,
      slack: 10,
      stall: 0,
      jig: T.num('MaxJiggleDistance', 0),
      started: null,
      // whether the squad still turns on the spot before it sets off, and the direction of the next point of its way
      pivots: false,
      course: 0,
      hl: 0,
      hs: 0,
      // the facing a squad that has arrived still turns to
      turnTo: null,
      // the squads and soldiers it steps round, filled by tickCollisions()
      meets: []
    });
    this.layout(q, box, box.heading);
    if (keepPositions) {
      this.teamExtent(q);
      return box;
    }
    const c = Math.cos(box.heading),
      s = Math.sin(box.heading);
    for (const u of m)
      if (u.slot && !u.inside && this.isOpen(box.x + c * u.slot.x - s * u.slot.y, box.y + s * u.slot.x + c * u.slot.y)) {
        u.x = box.x + c * u.slot.x - s * u.slot.y;
        u.y = box.y + s * u.slot.x + c * u.slot.y;
        // put there, not walked there: not drawn on the way between
        u.istep = undefined;
      }
    this.teamExtent(q);
    return box;
  }

  teamExtent(q) {
    const box = q.box,
      c = Math.cos(box.heading),
      s = Math.sin(box.heading);
    let maxF = 0,
      minF = 0,
      maxS = 0,
      minS = 0;
    for (const u of q.members) {
      if (u.dead || u.inside) continue;
      const dx = u.x - box.x,
        dy = u.y - box.y,
        f = dx * c + dy * s,
        sd = -dx * s + dy * c,
        hx = hardExtent(u, 'X'),
        hy = hardExtent(u, 'Y');
      if (f + hx > maxF) maxF = f + hx;
      if (f - hx < minF) minF = f - hx;
      if (sd + hy > maxS) maxS = sd + hy;
      if (sd - hy < minS) minS = sd - hy;
    }
    box.hl = (maxF - minF) / 2 + (box.jig || 0);
    box.hs = (maxS - minS) / 2 + (box.jig || 0);
    return box;
  }

  layout(q, box, face) {
    const m = q.members.filter(u => !u.dead && !u.inside),
      n = m.length,
      k = q.spread || 1;
    box.lay = face;
    box.n = n;
    box.k = k;
    if (!n) return;
    let X = 0,
      Y = 0,
      gap = 0,
      foot = 0;
    for (const u of m) {
      const t = u.type;
      u.halfW = soldierExtent(u, 'Y');
      u.halfD = soldierExtent(u, 'X');
      X = Math.max(X, u.halfD);
      Y = Math.max(Y, u.halfW);
      gap = Math.max(gap, t.num('FormationSpacing', 0) * 20 * k);
      foot = Math.max(foot, t.num('Custom_Soft_Footprint_Radius', 0) || 3);
    }
    const cols = Math.ceil(Math.sqrt(n)),
      rows = Math.ceil(n / cols),
      side = 2 * Y + gap,
      deep = 2 * X + gap;
    const c = Math.cos(face),
      s = Math.sin(face);
    const along = u => (u.x - box.x) * c + (u.y - box.y) * s,
      across = u => -(u.x - box.x) * s + (u.y - box.y) * c;
    const front = m.slice().sort((a, b) => along(b) - along(a));
    let spots = null;
    if (box.scattered && n > 1) {
      let seed = (q.id * 2654435761 + n * 40503) >>> 0;
      const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const hx = ((rows - 1) / 2) * deep + X,
        hy = ((cols - 1) / 2) * side + Y,
        apart = (foot + 5) ** 2;
      spots = [];
      for (let tries = 0; spots.length < n && tries < 1000; tries++) {
        const p = { x: (rnd() * 2 - 1) * hx, y: (rnd() * 2 - 1) * hy };
        if (!spots.some(o => (o.x - p.x) ** 2 + (o.y - p.y) ** 2 < apart)) spots.push(p);
      }
      if (spots.length < n) spots = null;
      else spots.sort((a, b) => b.x - a.x);
    }
    const rowsOf = [];
    for (let r = 0; r < rows; r++) rowsOf.push(front.slice(r * cols, (r + 1) * cols).sort((a, b) => across(a) - across(b)));
    const depth = rowsOf.map(row => Math.max(...row.map(u => u.halfD)));
    const at = [0];
    for (let r = 1; r < rows; r++) at.push(at[r - 1] - (gap / 2 + depth[r - 1]) - (gap / 2 + depth[r]));
    const span = depth[0] - (at[rows - 1] - depth[rows - 1]),
      lift = span / 2 - depth[0];
    let widest = 0;
    rowsOf.forEach((row, r) => {
      const mine = spots ? spots.slice(r * cols, (r + 1) * cols).sort((a, b) => a.y - b.y) : null;
      const width = row.reduce((a, u) => a + 2 * u.halfW, 0) + gap * (row.length - 1);
      widest = Math.max(widest, width / 2);
      let y = -width / 2;
      row.forEach((u, i) => {
        y += u.halfW;
        const p = mine ? mine[i] : { x: at[r] + lift, y: row.length === 1 ? 0 : y };
        y += u.halfW + gap;
        u.slot = p;
        u.off = { x: p.x / k, y: p.y / k };
        u.jig ||= { x: 0, y: 0 };
      });
    });
    box.rear = spots ? ((rows - 1) / 2) * deep + X : span / 2;
    box.hw = spots ? ((cols - 1) / 2) * side + Y : widest;
    box.slack = Math.hypot(box.rear, box.hw) + 10;
  }

  groundBox(q, x, y) {
    const b = q.box;
    return { x: x ?? b.x, y: y ?? b.y, c: Math.cos(b.heading), s: Math.sin(b.heading), hx: b.rear, hy: b.hw };
  }

  overlap(A, B) {
    const dx = B.x - A.x,
      dy = B.y - A.y;
    let least = 1;
    for (let k = 0; k < 4; k++) {
      const P = k < 2 ? A : B,
        nx = k & 1 ? -P.s : P.c,
        ny = k & 1 ? P.c : P.s;
      const reach =
        A.hx * Math.abs(A.c * nx + A.s * ny) +
        A.hy * Math.abs(-A.s * nx + A.c * ny) +
        B.hx * Math.abs(B.c * nx + B.s * ny) +
        B.hy * Math.abs(-B.s * nx + B.c * ny);
      const v = 1 - Math.abs(dx * nx + dy * ny) / reach;
      if (v <= 0) return 0;
      if (v < least) least = v;
    }
    return least;
  }

  standingOn(q, x, y, over = 0.05) {
    const mine = this.groundBox(q, x, y),
      far = (mine.hx + mine.hy + 60) ** 2;
    for (const o of this.squads) {
      const ob = o.box;
      if (!ob || o === q || o.ext || ob.path.length || !o.members.length || o.members[0].inside) continue;
      if ((ob.x - x) ** 2 + (ob.y - y) ** 2 > far) continue;
      if (this.overlap(mine, this.groundBox(o)) > over) return true;
    }
    return false;
  }

  standMove(b, way) {
    if (b.q) {
      const q = b.q,
        m = q.box;
      m.path = this.steppedWay(m, way, null);
      // it stays facing the way it walked
      m.face = null;
      m.stall = 0;
      for (const u of q.members) u.path = [(u.slotPt ||= { x: u.x, y: u.y })];
      const end = way[way.length - 1];
      if (q.post) q.post = { x: end.x, y: end.y };
      return;
    }
    b.u.path = way;
  }

  tickTeams(dt) {
    for (const q of this.squads) {
      const box = q.box === undefined ? this.teamOf(q) : q.box;
      if (!box) continue;
      let ext = false,
        live = 0,
        sx = 0,
        sy = 0;
      for (const u of q.members) {
        if (u.dead || u.inside) continue;
        live++;
        sx += u.x;
        sy += u.y;
        if (u.path.length && u.path[0] !== u.slotPt) ext = true;
      }
      // A squad wholly inside a transport leaves its formation box where it boarded: mark the box stale so it is
      // centred on the squad again when the soldiers come out, instead of their slots pulling them back there.
      if (!live) {
        q.ext = true;
        continue;
      }
      if (ext) {
        q.ext = true;
        box.path.length = 0;
        box.speed = 0;
        continue;
      }
      if (q.ext) {
        q.ext = false;
        box.x = sx / live;
        box.y = sy / live;
        box.lay = null;
        box.turnTo = null;
        box.pivots = false;
      }
      if (box.lay === null || box.n !== live || box.k !== (q.spread || 1) || Math.cos(box.heading - box.lay) <= 0.99)
        this.layout(q, box, box.heading);
      this.teamExtent(q);
      const p = box.path[0];
      if (!p) {
        box.speed = 0;
        box.pivots = false;
        this.turnStandingTeam(box, dt);
        continue;
      }
      box.turnTo = null;
      if (box.started !== box.path) {
        box.started = box.path;
        box.pivots = !(box.speed > 0) && !p.steps;
        const most = db.constants.num('Max_Move_Frame_Delay', 6);
        for (const u of q.members)
          if (!u.dead && !u.inside && !(u.v > 0)) u.startAt = this.time + Math.floor(simRandom() * (most + 1)) / LOGIC_FPS;
      }
      if (this.time >= (box.nearAt || 0)) {
        box.nearAt = this.time + 0.2;
        const last = box.path[box.path.length - 1],
          ahead = box.max * db.constants.num('MovingVsMovingLookAheadTime', 1.5) + box.rear;
        if (box.path.length === 1 && (last.x - box.x) ** 2 + (last.y - box.y) ** 2 < ahead * ahead && this.standingOn(q, last.x, last.y)) {
          const dx = last.x - box.x,
            dy = last.y - box.y,
            len = Math.hypot(dx, dy) || 1;
          let back = 5;
          while (back < len && this.standingOn(q, last.x - (dx / len) * back, last.y - (dy / len) * back)) back += 5;
          const keep = Math.max(0, len - back + 3);
          if (keep < 4) {
            box.path.length = 0;
            box.speed = 0;
            box.face = null;
            continue;
          }
          box.path[0] = { x: box.x + (dx / len) * keep, y: box.y + (dy / len) * keep };
        }
      }
      const dx = p.x - box.x,
        dy = p.y - box.y,
        d = Math.hypot(dx, dy);
      box.course = Math.atan2(dy, dx);
      let da = box.course - box.heading;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const off = Math.abs(da),
        aligned = p.steps || d <= 1 || off <= box.turn * dt;
      if (d > 1 && !p.steps) {
        const step = box.turn * dt;
        box.heading += Math.abs(da) <= step ? da : Math.sign(da) * step;
      }
      let cap = Math.min(q.formSpeed ? Math.min(box.max, q.formSpeed.v) : box.max, q.ccCap ?? Infinity);
      const c = Math.cos(box.heading),
        s = Math.sin(box.heading);
      if (box.stall < 4)
        for (const u of q.members) {
          if (u.dead || u.inside) continue;
          if (p.steps) break;
          const lag = -((u.x - box.x) * c + (u.y - box.y) * s) - (box.hl + 2);
          if (lag > 0) cap = Math.min(cap, box.max * (1 - Math.min(1, lag / 10)));
        }
      box.stall = cap < 1 ? box.stall + dt : box.speed > 1 ? 0 : box.stall;
      const full = cap;
      if (!aligned) cap = Math.min(cap, off >= Math.PI / 2 ? 0 : (box.turn * d) / (2 * Math.sin(off)));
      if (box.path.length === 1 && box.decel < Infinity) cap = Math.min(cap, Math.sqrt(2 * box.decel * d) + 1);
      const frac = full > 0 ? cap / full : 0;
      if (!aligned && (frac <= box.minFrac || (!(box.speed > 0) && (off > box.close || frac < 0.05)))) cap = 0;
      box.speed = Math.max(0, box.speed + Math.max(-box.decel * dt, Math.min(box.accel * dt, cap - box.speed)));
      if (aligned || box.speed > 0) box.pivots = false;
      const go = Math.min(d, box.speed * dt);
      if (d > 0 && go > 0) {
        const hx = aligned ? dx / d : Math.cos(box.heading),
          hy = aligned ? dy / d : Math.sin(box.heading);
        box.x += hx * go;
        box.y += hy * go;
      }
      if (box.sides) {
        box.along += go;
        const S = box.sides,
          at = box.along;
        let i = 0;
        while (i + 1 < S.s.length && S.s[i + 1] <= at) i++;
        const off = i + 1 < S.s.length ? S.v[i] + ((S.v[i + 1] - S.v[i]) * (at - S.s[i])) / Math.max(1e-6, S.s[i + 1] - S.s[i]) : S.v[i];
        box.ox = -Math.sin(box.heading) * off;
        box.oy = Math.cos(box.heading) * off;
      } else box.ox = box.oy = 0;
      if (Math.hypot(p.x - box.x, p.y - box.y) < Math.max(1, go * 1.5)) {
        box.path.shift();
        if (!box.path.length) {
          box.speed = 0;
          box.turnTo = box.face ?? null;
          box.face = null;
        }
      }
    }
  }

  // A standing squad that only has to go a few steps goes there as it stands, instead of turning there and back.
  steppedWay(box, way, facing) {
    const [to] = way;
    if (way.length === 1 && !(box.speed > 0) && shortStep(to.x - box.x, to.y - box.y, facing ?? box.heading))
      way[0] = { x: to.x, y: to.y, steps: true };
    return way;
  }

  // A soldier on his own who makes room makes those few steps without turning. False when something is in the way.
  stepAsHeStands(u, to, d, dt) {
    const go = Math.min(d, (u.mv = u.speed * this.paceOf(u)) * dt),
      x = u.x + ((to.x - u.x) / (d || 1)) * go,
      y = u.y + ((to.y - u.y) / (d || 1)) * go;
    if (!this.isOpen(x, y, (u.need & ~3) | 1)) {
      to.steps = false;
      return false;
    }
    u.x = x;
    u.y = y;
    u.v = go / dt;
    if (d - go < 0.5) {
      u.path.shift();
      if (!u.path.length) u.mv = 0;
    }
    this.setAnim(u, 'move');
    this.moveRate(u);
    u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.rotation.z = u.heading + Math.PI / 2;
    this.show(u, dt);
    return true;
  }

  // Where a soldier faces while his squad stands: his target or the foe of the squad, or else as the squad does.
  standingHeading(u, box) {
    const foe = u.weapon && (u.target || u.squad.foe?.members.find(m => !m.dead));
    return foe && !foe.dead ? Math.atan2(foe.y - u.y, foe.x - u.x) : box.heading;
  }

  // A squad that has arrived turns to the facing it was ordered to at its own rate.
  turnStandingTeam(box, dt) {
    if (box.turnTo === null) return;
    const off = Math.atan2(Math.sin(box.turnTo - box.heading), Math.cos(box.turnTo - box.heading)),
      step = box.turn * dt;
    if (Math.abs(off) <= step || !(step > 0)) {
      box.heading = box.turnTo;
      box.turnTo = null;
    } else box.heading += Math.sign(off) * step;
  }

  blocked(u, to) {
    if (u.detour) {
      u.detour = null;
      u.detourAt = this.time + 45 / LOGIC_FPS;
      return false;
    }
    if (this.time < (u.detourAt || 0)) return false;
    const foot = u.foot ? (u.need & ~3) | 1 : u.need;
    const team = !!(u.squad && u.squad.box && !u.squad.ext && u.slot);
    if (!team && !this.isOpen(u.x, u.y, foot)) {
      u.path.length = 0;
      return true;
    }
    const way = terrainRound(this, u, to, hardExtent(u, 'X'), hardExtent(u, 'Y'), team);
    if (!way) {
      if (!team) {
        u.path.length = 0;
        return true;
      }
      u.detourAt = this.time + 45 / LOGIC_FPS;
      return false;
    }
    if (team) u.detour = way.filter(p => p.round);
    else u.detourAt = this.time + 0.5;
    return true;
  }

  // How far a soldier goes towards the first point of his way round a corner until his place lies open before him or he has
  // reached that point, or 0 when that is more than a few steps.
  sideStepsPast(u, first, place, need) {
    const dx = first.x - u.x,
      dy = first.y - u.y,
      leg = Math.hypot(dx, dy);
    for (let far = 5; far <= 2 * FEW_STEPS; far += 5) {
      if (far >= leg) return far;
      const x = u.x + (dx / leg) * far,
        y = u.y + (dy / leg) * far;
      if (this.clear(x, y, place.x, place.y, need)) return far + 5;
    }
    return 0;
  }

  teamWalk(u, box, dt) {
    const c = Math.cos(box.heading),
      s = Math.sin(box.heading),
      j = u.jig;
    const lx = u.slot.x + j.x,
      ly = u.slot.y + j.y,
      pt = (u.slotPt ||= { x: 0, y: 0 });
    pt.x = box.x + c * lx - s * ly + (box.ox || 0);
    pt.y = box.y + s * lx + c * ly + (box.oy || 0);
    if (this.shooter && u.foot) this.shooter.fitSlot(u, pt, box.x + (box.ox || 0), box.y + (box.oy || 0));
    if (u.rooted || u.suspended) {
      u.v = 0;
      return false;
    }
    const dx = pt.x - u.x,
      dy = pt.y - u.y,
      pace = this.paceOf(u),
      own = u.speed * pace;
    const L = (u.loco ??= this.locoOf(u)),
      acc = L.acc,
      dec = L.dec;
    let wantH,
      wantV,
      // he makes a few steps to a place without turning to it
      steps = false,
      v = u.v || 0;
    if (box.path.length && box.path[0].steps) {
      const d = Math.hypot(dx, dy);
      wantH = u.squad.foe && this.time >= u.watchesUntil ? this.standingHeading(u, box) : u.heading;
      wantV = u.startAt > this.time ? 0 : Math.min(own, d / dt);
      steps = true;
      u.detour = null;
      u.back = false;
      u.wallAt = null;
    } else if (box.pivots && Math.abs(angleBetween(u.heading, box.course)) < Math.abs(angleBetween(box.heading, box.course))) {
      // The squad still turns on the spot before it sets off. A soldier who faces its way already, from a fight, waits for
      // it instead of following his place round.
      wantH = box.course;
      wantV = 0;
      u.back = false;
      u.wallAt = null;
    } else if (box.path.length) {
      // While the squad still turns to its way, a soldier who faces that way better goes along it instead of turning with it.
      const ahead = Math.abs(angleBetween(u.heading, box.course)) < Math.abs(angleBetween(box.heading, box.course)),
        wx = ahead ? Math.cos(box.course) : c,
        wy = ahead ? Math.sin(box.course) : s;
      const ex = dx * wx + dy * wy,
        ey = -dx * wy + dy * wx,
        ts = Math.min(box.speed, own);
      wantV = Math.abs(ex) <= 1 ? ts : ex > 0 ? ts + (own - ts) * Math.min(1, ex / 10) : ts * (1 - Math.min(1, -ex / 10) ** 2);
      if (u.startAt > this.time) wantV = 0;
      const f = Math.min(0.5, Math.abs(ey) / 10),
        sg = Math.sign(ey),
        courseX = wx * (1 - f) - wy * sg * f,
        courseY = wy * (1 - f) + wx * sg * f,
        push = box.meets.length && v > 0 ? stepRound(this, u, box.meets, courseX, courseY, Math.min(1, v / Math.max(1, own))) : null;
      wantH = push ? Math.atan2(courseY + push.y, courseX + push.x) : Math.atan2(courseY, courseX);
      u.back = false;
      u.wallAt = null;
    } else if (box.turnTo !== null) {
      // the squad turns to its final facing: everyone turns with it, and walks to his place once it has turned
      wantH = box.heading;
      wantV = 0;
      u.back = false;
    } else {
      const d = Math.hypot(dx, dy),
        held = u.wallAt && Math.abs(u.wallAt.x - pt.x) < 1 && Math.abs(u.wallAt.y - pt.y) < 1;
      if (held || (u.back ? d < 1 : d <= 4)) {
        u.back = false;
        u.v = u.mv = 0;
        u.detour = null;
        if (u.path.length && u.path[0] === pt) u.path = [];
        // (one with nothing but guns on its head turns with that to what they fire at, see aimHead)
        const aims = !u.weapon && u.turret?.target && !u.turret.target.dead;
        if (!u.target && !aims && !u.steered && this.time >= u.watchesUntil) {
          const da = angleBetween(u.heading, this.standingHeading(u, box)),
            step = u.turn * dt;
          u.heading += Math.abs(da) <= step ? da : Math.sign(da) * step;
        }
        return false;
      }
      u.back = true;
      wantH = this.standingHeading(u, box);
      steps = shortStep(dx, dy, wantH, 2 * FEW_STEPS);
      if (!steps) wantH = Math.atan2(dy, dx);
      wantV = Math.min(own, dec < Infinity ? Math.sqrt(2 * dec * d) : own);
    }
    if (u.detour) {
      const p0 = u.detour[0],
        ex = p0.x - u.x,
        ey = p0.y - u.y;
      if (ex * ex + ey * ey < 9) {
        u.detour.shift();
        if (!u.detour.length) u.detour = null;
      } else if (this.isOpen(pt.x, pt.y, (u.need & ~3) | 1) && this.clear(u.x, u.y, pt.x, pt.y, (u.need & ~3) | 1)) u.detour = null;
      if (u.detour) {
        const q0 = u.detour[0],
          start = q0.start;
        steps = !!start && (u.x - start.x) ** 2 + (u.y - start.y) ** 2 < start.far ** 2;
        if (!steps) wantH = Math.atan2(q0.y - u.y, q0.x - u.x);
        wantV = own;
      }
    }
    let da = wantH - u.heading;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const step = u.turn * dt;
    u.heading += Math.abs(da) <= step ? da : Math.sign(da) * step;
    if ((u.back || u.detour) && !steps) {
      const left = Math.abs(da - (Math.abs(da) <= step ? da : Math.sign(da) * step)),
        aim0 = u.detour ? u.detour[0] : pt,
        dd = Math.hypot(aim0.x - u.x, aim0.y - u.y);
      if (left > step) wantV = Math.min(wantV, left >= Math.PI / 2 ? 0 : (u.turn * dd) / (2 * Math.sin(left)));
      if (!(v > 0) && left > step && (left > L.close || wantV <= L.minFrac * own || wantV < 0.05 * own)) wantV = 0;
    }
    v = Math.max(0, v + Math.max(-dec * dt, Math.min(acc * dt, wantV - v)));
    u.v = u.mv = v;
    u.slow = pace < 0.75;
    const go = v * dt,
      fx = u.x + Math.cos(u.heading) * go,
      fy = u.y + Math.sin(u.heading) * go;
    const aim = u.detour ? u.detour[0] : pt,
      ax = aim.x - u.x,
      ay = aim.y - u.y,
      ad = Math.hypot(ax, ay) || 1,
      sx = u.x + (ax / ad) * Math.min(ad, go),
      sy = u.y + (ay / ad) * Math.min(ad, go);
    if (!box.path.length) u.freeLeg = false;
    const sh = this.shooter && u.foot ? this.shooter : null,
      can = (x, y) => (sh ? sh.footOk(u, x, y, (u.need & ~3) | 1) : this.isOpen(x, y, (u.need & ~3) | 1));
    if (!steps && ((!sh && u.freeLeg && this.freeOk(fx, fy)) || can(fx, fy) || (!sh && this.leavingBlocked(u, aim, can)))) {
      u.x = fx;
      u.y = fy;
    } else if (go > 0 && can(sx, sy)) {
      u.x = sx;
      u.y = sy;
    } else if (sh && go > 0 && can(sx, u.y)) {
      u.x = sx;
      u.freeLeg = false;
    } else if (sh && go > 0 && can(u.x, sy)) {
      u.y = sy;
      u.freeLeg = false;
    } else {
      const foot = (u.need & ~3) | 1,
        there = this.isOpen(pt.x, pt.y, foot);
      const pace0 = v;
      u.v = v = 0;
      if (!(there || box.path.length) || !this.blocked(u, there ? pt : box.path[0])) {
        if (!box.path.length) {
          u.wallAt = { x: pt.x, y: pt.y };
          u.back = false;
        }
      } else if (u.detour?.length) {
        // Held up by a corner he can often go straight on after a few steps to the side: he makes those without turning.
        const [first] = u.detour,
          far = this.sideStepsPast(u, first, pt, foot);
        if (far > 0) {
          first.start = { x: u.x, y: u.y, far };
          u.v = u.mv = v = pace0;
        }
      }
    }
    if (!u.path.length || u.path[0] !== pt) u.path = [pt];
    this.setAnim(u, v > 2 ? 'move' : u.back && Math.abs(da) > 0.6 ? (da > 0 ? 'turnL' : 'turnR') : 'idle');
    this.moveRate(u);
    return true;
  }

  freeRing(x, y, R, need) {
    const most = Math.min(10, R * 1.5 || 5);
    R ||= 1;
    for (let ring = 0, r = 0, step = 1; ring < 20; ring++) {
      const k = Math.max(ring ? 4 : 1, Math.floor((r * 2 * Math.PI) / R) + 1);
      for (let i = 0; i < k; i++) {
        const a = (i / k) * 2 * Math.PI,
          px = x + Math.cos(a) * r,
          py = y + Math.sin(a) * r;
        if (this.isOpen(px, py, need)) return { x: px, y: py };
      }
      r += step;
      step = Math.min(most, step + 0.8);
    }
    return null;
  }

  ringSpot(x, y, size, need) {
    const step = 1.5 * (size > 0 ? size : 5 / 1.5);
    for (let ring = 1; ring <= 20; ring++) {
      const r = ring * step,
        k = Math.max(4, Math.floor((2 * Math.PI * r) / step) + 1);
      for (let i = 0; i < k; i++) {
        const a = (i / k) * 2 * Math.PI,
          px = x + Math.cos(a) * r,
          py = y + Math.sin(a) * r;
        if (this.isOpen(px, py, need)) return { x: px, y: py };
      }
    }
    return null;
  }

  exitMove(squad, x, y, facing, need) {
    const m = squad.members,
      size = Math.max(...m.map(u => Math.hypot(hardExtent(u, 'X'), hardExtent(u, 'Y')))),
      goal = this.isOpen(x, y, need) ? { x, y } : this.ringSpot(x, y, size, need);
    if (!goal) return this.moveFailed(squad, x, y, facing, true);
    const box = this.teamOf(squad);
    if (box) {
      if (squad.ext) {
        box.x = m.reduce((a, u) => a + u.x, 0) / m.length;
        box.y = m.reduce((a, u) => a + u.y, 0) / m.length;
        squad.ext = false;
      }
      const way = [{ x: goal.x, y: goal.y, free: true }];
      box.path = way;
      box.face = facing;
      box.stall = 0;
      box.sides = this.sideShifts(squad, box, box, way);
      box.along = 0;
      for (const u of m) {
        u.freeLeg = true;
        u.path = [(u.slotPt ||= { x: u.x, y: u.y })];
      }
      return true;
    }
    const cx = m.reduce((a, u) => a + u.x, 0) / m.length,
      cy = m.reduce((a, u) => a + u.y, 0) / m.length,
      face = facing ?? Math.atan2(goal.y - cy, goal.x - cx),
      c = Math.cos(face),
      s = Math.sin(face),
      k = squad.spread || 1;
    for (const u of m) {
      const end = { x: goal.x + (c * u.off.x - s * u.off.y) * k, y: goal.y + (s * u.off.x + c * u.off.y) * k, free: true };
      u.path = [u.flies || this.isOpen(end.x, end.y, u.need) ? end : { x: goal.x, y: goal.y, free: true }];
    }
    return true;
  }

  order(squad, x, y, facing = null, exact = false) {
    const m = squad.members;
    for (const u of m) u.freeLeg = false;
    if (this.clutterAt === this.time) this.clutterSent.push(squad);
    const fp = squad.formPending;
    squad.formPending = null;
    if (fp && this.groups.includes(fp.F) && Math.abs(fp.at.x - x) < 1 && Math.abs(fp.at.y - y) < 1) {
      squad.formMove = fp.F;
      fp.F.members.find(e => e.q === squad).dest = fp.at;
    } else squad.formMove = null;
    if (!m.length || m.every(u => !(u.speed > 0))) return false;
    for (const u of m) u.scriptZ = undefined;
    if (m.some(u => u.setup && u.needsDeploy)) {
      const st = squad.abilityState('DEPLOY');
      if (st && st.active) {
        squad.afterPack = { x, y, facing };
        this.useAbility(squad, 'DEPLOY');
        return true;
      }
    }
    const cx = m.reduce((a, u) => a + u.x, 0) / m.length,
      cy = m.reduce((a, u) => a + u.y, 0) / m.length;
    const face = facing ?? Math.atan2(y - cy, x - cx),
      c = Math.cos(face),
      s = Math.sin(face),
      k = squad.spread || 1;
    const need = Math.max(...m.map(u => u.need || 1)),
      fliers = m.every(u => u.flies);
    squad.moveTry = null;
    if (!fliers && this.time - (squad.moveFailAt ?? -Infinity) < 2) {
      squad.moveTry = { x, y, facing, at: squad.moveFailAt + 2 };
      this.moveTries.add(squad);
      return true;
    }
    const lead = m.find(u => !u.dead && !u.inside && !u.flies) || m[0];
    if (exact && !fliers) return this.exitMove(squad, x, y, facing, need);
    const goal = fliers
      ? this.isOpen(x, y, need)
        ? { x, y }
        : this.freeRing(x, y, Math.max(...m.map(u => Math.hypot(hardExtent(u, 'X'), hardExtent(u, 'Y')))), need)
      : this.moveGoal(lead, x, y, need);
    if (!goal) return fliers ? false : this.moveFailed(squad, x, y, facing);
    if (squad.formSpeed && (squad.formSpeed.x - x) ** 2 + (squad.formSpeed.y - y) ** 2 > 25) squad.formSpeed = null;
    const box = this.teamOf(squad);
    if (box) {
      if (squad.ext) {
        box.x = cx;
        box.y = cy;
        squad.ext = false;
      }
      const wide = this.moveWidth(squad, true),
        at = this.moveStart(lead, box.x, box.y, need, wide / 2);
      {
        const g = this.ground(squad),
          room = db.constants.num('BetweenFormationSpacing', 5),
          come = Math.atan2(goal.y - at.y, goal.x - at.x),
          f = facing ?? come,
          gx = goal.x,
          gy = goal.y;
        const p = this.placeAnchors(gx, gy, need, (A, forced) =>
          this.placeBox({
            A,
            vx: -Math.cos(come),
            vy: -Math.sin(come),
            hx: g.hx + room,
            hy: g.hy + room,
            c: Math.cos(f),
            s: Math.sin(f),
            need,
            first: true,
            several: false,
            placed: [],
            sent: [squad],
            aim: squad.aimAt,
            forced
          })
        );
        if (p) {
          goal.x = p.x;
          goal.y = p.y;
        }
      }
      const way = this.route(at.x, at.y, goal.x, goal.y, need, { clearance: wide });
      if (!way) return this.moveFailed(squad, x, y, facing);
      // A squad that only has to make a few steps makes them as it stands, instead of turning there and back.
      box.path = this.steppedWay(box, way.slice(), facing);
      box.face = facing;
      box.stall = 0;
      box.sides = this.sideShifts(squad, box, at, way);
      box.along = 0;
      for (const u of m) u.path = [(u.slotPt ||= { x: u.x, y: u.y })];
      return true;
    }
    const wide = fliers ? 0 : this.moveWidth(squad, false),
      from = fliers ? { x: cx, y: cy } : this.moveStart(lead, cx, cy, need, wide / 2);
    const way = fliers ? [goal] : this.route(from.x, from.y, goal.x, goal.y, need, { clearance: wide });
    if (!way) return this.moveFailed(squad, x, y, facing);
    for (const u of m) {
      const slot = (px, py, a) => {
        const ca = Math.cos(a),
          sa = Math.sin(a);
        return { x: px + (ca * u.off.x - sa * u.off.y) * k, y: py + (sa * u.off.x + ca * u.off.y) * k };
      };
      let end = { x: goal.x + (c * u.off.x - s * u.off.y) * k, y: goal.y + (s * u.off.x + c * u.off.y) * k };
      if (u.flies) {
        u.path = [end];
        continue;
      }
      if (!this.isOpen(end.x, end.y, u.need)) end = this.nearestOpen(end.x, end.y, u.need) || goal;
      const path = [];
      let px = u.x,
        py = u.y;
      for (let i = 0; i + 1 < way.length; i++) {
        const w = way[i],
          side = slot(w.x, w.y, Math.atan2(w.y - (i ? way[i - 1].y : from.y), w.x - (i ? way[i - 1].x : from.x)));
        const p = this.isOpen(side.x, side.y, u.need) && this.clear(px, py, side.x, side.y, u.need) ? side : w;
        if (p === w && !this.clear(px, py, w.x, w.y, u.need)) {
          const r = this.route(px, py, w.x, w.y, u.need);
          if (r) path.push(...r);
          else path.push(w);
        } else path.push(p);
        px = path[path.length - 1].x;
        py = path[path.length - 1].y;
      }
      if (this.clear(px, py, end.x, end.y, u.need)) path.push(end);
      else {
        const r = this.route(px, py, end.x, end.y, u.need);
        if (r) path.push(...r);
        else path.push(goal);
      }
      u.path = path;
    }
    if (squad.formMove) for (const u of m) if (!u.flies) u.path = [];
    return true;
  }

  sideShifts(q, box, from, way) {
    const m = q.members.filter(u => !u.dead && !u.inside);
    if (!m.length) return null;
    if (box.lay === null || box.lay === undefined || m.some(u => !u.slot)) this.layout(q, box, box.heading);
    let half = 0,
      spacing = 0,
      need = 1;
    for (const u of m) {
      if (!u.slot) continue;
      const t = u.type,
        ext = u.halfW ?? soldierExtent(u, 'Y');
      half = Math.max(half, Math.abs(u.slot.y) + ext);
      spacing = Math.max(spacing, t.num('FormationSpacing', 0));
      need = Math.max(need, u.need || 1);
    }
    if (half < 4) return null;
    return this.routeSides([{ x: from.x, y: from.y }, ...way], half, half + 10 * spacing + 10, (need & ~3) | 1);
  }

  routeSides(pts, half, R, foot) {
    const W = 2 * half;
    const room = (x, y, dx, dy) => {
      for (let d = 3; d <= R; d += 3) if (!this.isOpen(x + dx * d, y + dy * d, foot)) return d - 3;
      return R;
    };
    const S = [],
      L = [],
      Rt = [];
    let s = 0,
      next = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i],
        b = pts[i + 1],
        len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;
      const ux = (b.x - a.x) / len,
        uy = (b.y - a.y) / len,
        px = -uy,
        py = ux;
      for (; next <= s + len; next += 30) {
        const k = next - s,
          x = a.x + ux * k,
          y = a.y + uy * k;
        let l = room(x, y, px, py),
          r = room(x, y, -px, -py);
        if (l < R || r < R)
          for (let j = 1; j <= 4; j++) {
            const ax = x + ux * 15 * j,
              ay = y + uy * 15 * j;
            l = Math.min(l, room(ax, ay, px, py));
            r = Math.min(r, room(ax, ay, -px, -py));
          }
        S.push(next);
        L.push(l);
        Rt.push(r);
      }
      s += len;
    }
    if (S.length < 2) return null;
    const ahead = Math.floor(half / 30) + 1,
      v = new Array(S.length).fill(0),
      free = new Array(S.length).fill(Infinity);
    let any = false;
    for (let i = 0; i < S.length; i++) {
      let l = Infinity,
        r = Infinity;
      for (let j = i; j < Math.min(S.length, i + ahead); j++) {
        l = Math.min(l, L[j]);
        r = Math.min(r, Rt[j]);
      }
      const h = Math.min(W, l + r) / 2;
      if (l < h || r < h) {
        v[i] = r <= l ? h - r : l - h;
        any = true;
      }
      if (l + r < W) {
        free[i] = l + r;
        any = true;
      }
    }
    if (!any) return null;
    const wide = free.slice();
    for (let i = 0; i < S.length; i++)
      if (free[i] < Infinity)
        for (let j = Math.max(0, i - 2); j <= Math.min(S.length - 1, i + 2); j++) wide[j] = Math.min(wide[j], free[i]);
    v[0] = 0;
    for (let i = 1; i < v.length; i++) {
      const lim = S[i] - S[i - 1];
      v[i] = Math.max(v[i - 1] - lim, Math.min(v[i - 1] + lim, v[i]));
    }
    for (let i = v.length - 2; i > 0; i--) {
      const lim = S[i + 1] - S[i];
      v[i] = Math.max(v[i + 1] - lim, Math.min(v[i + 1] + lim, v[i]));
    }
    for (let i = 1; i < v.length; i++) {
      const lim = S[i] - S[i - 1];
      v[i] = Math.max(v[i - 1] - lim, Math.min(v[i - 1] + lim, v[i]));
    }
    return { s: S, v, free: wide };
  }

  groupMove(f, place, face) {
    const from = this.isOpen(f.x, f.y, f.need) ? { x: f.x, y: f.y } : this.nearestOpen(f.x, f.y, f.need) || { x: f.x, y: f.y };
    const way = this.route(from.x, from.y, place.x, place.y, f.need);
    if (!way || !way.length) return null;
    const pts = [from, ...way],
      cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const spacing = Math.max(0, ...f.units.map(u => u.g.q.type.num('FormationSpacing', 0)));
    const F = {
      f,
      face,
      pts,
      cum,
      len: cum[cum.length - 1],
      speed: f.speed,
      layouts: new Map(),
      sides: this.routeSides(pts, f.hw, f.hw + 10 * spacing + 10, (f.need & ~3) | 1),
      members: f.units.map(u => ({ q: u.g.q, g: u.g, dest: null, s: 0, seg: 0, dev: 0, side: 0, off: null }))
    };
    if (F.len < 1) return null;
    this.groups.push(F);
    return F;
  }

  groupAt(F, d) {
    const { pts, cum } = F;
    let i = 1;
    while (i < pts.length - 1 && cum[i] < d) i++;
    const a = pts[i - 1],
      b = pts[i],
      len = cum[i] - cum[i - 1] || 1,
      k = Math.max(0, Math.min(1, (d - cum[i - 1]) / len));
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, h: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  groupPlace(F, m, d, P, along = true) {
    const S = F.sides;
    let shift = 0,
      free = Infinity;
    if (S) {
      let i = 0;
      while (i + 1 < S.s.length && S.s[i + 1] <= d) i++;
      shift = i + 1 < S.s.length ? S.v[i] + ((S.v[i + 1] - S.v[i]) * (d - S.s[i])) / Math.max(1e-6, S.s[i + 1] - S.s[i]) : S.v[i];
      free = S.free[i];
    }
    const f = F.f,
      side = free < Infinity ? Math.max(0.5, Math.round((free / 20) * 2) / 2) : f.S;
    let lay = F.layouts.get(side);
    if (!lay) {
      lay = new Map(this.formationRows(f.form, Math.min(f.S, side), f.mx, f.my, Math.cos(f.dir), Math.sin(f.dir)).map(u => [u.g.q, u.off]));
      F.layouts.set(side, lay);
    }
    const off = lay.get(m.q) || { x: 0, y: 0 },
      ox = along ? off.x : 0,
      c = Math.cos(P.h),
      s = Math.sin(P.h);
    m.off = off;
    m.side = off.y + shift;
    return { x: P.x + c * ox - s * off.y - s * shift, y: P.y + s * ox + c * off.y + c * shift, h: P.h };
  }

  groupAlong(F, m, u) {
    const { pts, cum } = F;
    let best = Infinity,
      at = m.s,
      seg = m.seg,
      side = 0;
    const lo = m.seg ? Math.max(1, m.seg - 1) : 1,
      hi = m.seg ? Math.min(pts.length - 1, m.seg + 4) : pts.length - 1;
    for (let i = lo; i <= hi; i++) {
      const a = pts[i - 1],
        b = pts[i],
        L = cum[i] - cum[i - 1];
      if (L < 1e-6) continue;
      const ux = (b.x - a.x) / L,
        uy = (b.y - a.y) / L,
        t = Math.max(0, Math.min(L, (u.x - a.x) * ux + (u.y - a.y) * uy)),
        d2 = (a.x + ux * t - u.x) ** 2 + (a.y + uy * t - u.y) ** 2;
      if (d2 < best) {
        best = d2;
        at = cum[i - 1] + t;
        seg = i;
        side = -(u.x - a.x) * uy + (u.y - a.y) * ux;
      }
    }
    m.s = at;
    m.seg = seg;
    return side;
  }

  tickGroups(dt) {
    if (!this.groups.length) return;
    const lo = db.constants.num('FormationMinimumSideError', 0.1),
      hi = db.constants.num('FormationMaximumSideError', 30) || 30;
    let k = 0;
    for (const F of this.groups) {
      const live = F.members.filter(m => m.q.formMove === F && m.dest && m.q.members.length && !m.q.dead);
      const lead = q => q.members.find(u => !u.dead && !u.inside);
      const handOff = m => {
        m.q.formMove = null;
        m.q.formSpeed = { v: F.speed, x: m.dest.x, y: m.dest.y };
        this.order(m.q, m.dest.x, m.dest.y, F.face);
      };
      if (live.length < 2) {
        for (const m of live) handOff(m);
        continue;
      }
      const going = [];
      for (const m of live) {
        const u = lead(m.q);
        if (!u) continue;
        const actual = this.groupAlong(F, m, u);
        m.err = 0;
        this.groupPlace(F, m, m.s, this.groupAt(F, m.s), false);
        if (m.s >= F.len + Math.min(0, m.off.x) - 20) {
          handOff(m);
          continue;
        }
        m.fight = !!(m.q.foe || u.target);
        m.err = m.side - actual;
        going.push(m);
      }
      if (going.length < 1) continue;
      let most = 0,
        least = 0;
      for (const m of going) {
        let sum = 0,
          n = 0;
        if (!m.fight)
          for (const o of going) {
            if (o === m || o.fight) continue;
            const miss = o.s - m.s - (o.off.x - m.off.x);
            if (Math.abs(miss) < 0.1) continue;
            sum += miss;
            n++;
          }
        m.dev = n ? sum / n : 0;
        if (m.dev > most) most = m.dev;
        if (m.dev < least) least = m.dev;
      }
      const base = F.speed,
        slow = Math.max(0.4, 1 - Math.abs(least) / 12) * base;
      for (const m of going) {
        if (m.fight) {
          m.q.formSpeed = null;
          continue;
        }
        const u = lead(m.q),
          own = Math.min(...m.q.members.filter(v => !v.dead && !v.inside).map(v => v.speed || 0)),
          dec = (u.loco ??= this.locoOf(u)).dec,
          a = m.dev;
        let v = base;
        if (a > 0 && most > 0) {
          const H = Math.max(most, 12);
          v = base + (own - base) * (a / H);
          v = Math.min(v, base + Math.sqrt(2 * dec * a));
        } else if (a < 0 && least < 0) {
          const L = Math.min(least, -12);
          v = base + (slow - base) * (a / L);
        }
        let lat = Math.abs(m.err) > lo ? (m.err - Math.sign(m.err) * lo) / hi : 0;
        const cap = Math.min(base + Math.sqrt(2 * dec * Math.abs(lat * hi)), own),
          stretch = Math.sqrt(1 + lat * lat);
        v *= stretch;
        lat /= stretch;
        if (lat > 0 && v >= cap / lat) v = cap / lat;
        m.q.formSpeed = { v: Math.max(0, Math.min(own, v)), x: m.dest.x, y: m.dest.y };
      }
      for (const m of going) {
        if (m.fight) continue;
        const d = Math.min(F.len, m.s + 40),
          Q = this.groupAt(F, d),
          at = this.groupPlace(F, m, d, Q, false),
          c = Math.cos(Q.h),
          s = Math.sin(Q.h),
          kk = m.q.spread || 1;
        for (const u of m.q.members) {
          if (u.dead || u.inside || u.target) continue;
          if (u.path.length && u.path[0] !== u.formPt) continue;
          const o = u.off || { x: 0, y: 0 };
          let pt = { x: at.x + (c * o.x - s * o.y) * kk, y: at.y + (s * o.x + c * o.y) * kk };
          if (!this.isOpen(pt.x, pt.y, u.need)) pt = { x: Q.x, y: Q.y };
          u.formPt = pt;
          if (!this.clear(u.x, u.y, pt.x, pt.y, u.need) && this.time >= (u.formRouteAt || 0)) {
            u.formRouteAt = this.time + 1;
            const r = this.route(u.x, u.y, pt.x, pt.y, u.need);
            if (r && r.length) {
              r[r.length - 1] = pt;
              u.path = r;
              continue;
            }
          }
          u.path = [pt];
        }
      }
      this.groups[k++] = F;
    }
    this.groups.length = k;
  }

  ground(q) {
    const m = q.members,
      u = m[0],
      t = u.type,
      box = this.teamOf(q);
    let hx, hy;
    if (box) {
      this.teamExtent(q);
      hx = box.hl;
      hy = box.hs;
    } else {
      const X = hardExtent(u, 'X'),
        Y = hardExtent(u, 'Y');
      let ox = 0,
        oy = 0;
      for (const v of m) {
        ox = Math.max(ox, Math.abs(v.off.x));
        oy = Math.max(oy, Math.abs(v.off.y));
      }
      hx = ox + X;
      hy = oy + Y;
    }
    const gap = t.num('FormationSpacing', 0),
      x = box ? box.x : m.reduce((a, v) => a + v.x, 0) / m.length,
      y = box ? box.y : m.reduce((a, v) => a + v.y, 0) / m.length;
    return {
      q,
      x,
      y,
      hx,
      hy,
      w: (2 * hy) / 20 + gap,
      d: (2 * hx) / 20 + gap,
      team: !!box,
      solo: /solo/i.test(t.str('FormationGrouping')),
      sameOrder: /sameorder/i.test(t.str('FormationGrouping')),
      order: t.num('FormationOrder', 0),
      cls: (/\w*LOCOMOTOR/i.exec(t.str('LandBehavior')) || [''])[0].toUpperCase(),
      hero: inCategory(t, 'HERO') || inCategory(t, 'LANDHERO'),
      range: Math.max(...m.map(v => v.range || 0)),
      need: Math.max(...m.map(v => v.need || 1)),
      flies: m.every(v => v.flies),
      speed: box ? box.max : Math.min(...m.map(v => v.speed))
    };
  }

  formations(list, dir) {
    const all = list.map(q => this.ground(q)),
      per = db.constants.num('Max_Formation_Area', 14) || 14;
    const k = Math.floor(all.reduce((a, g) => a + 4 * g.hx * g.hy, 0) / 400 / per) + 1;
    let clusters = [all];
    if (k > 1 && k <= all.length) {
      all.forEach((g, i) => (g.c = i % k));
      for (let pass = 0; pass < 100; pass++) {
        const mid = Array.from({ length: k }, () => ({ x: 0, y: 0, n: 0 }));
        for (const g of all) {
          const m = mid[g.c];
          m.x += g.x;
          m.y += g.y;
          m.n++;
        }
        let moved = false;
        for (const g of all) {
          let best = g.c,
            bd = Infinity;
          mid.forEach((m, i) => {
            if (!m.n) return;
            const d = (m.x / m.n - g.x) ** 2 + (m.y / m.n - g.y) ** 2;
            if (d < bd) {
              bd = d;
              best = i;
            }
          });
          if (best !== g.c) {
            g.c = best;
            moved = true;
          }
        }
        if (!moved) break;
      }
      clusters = Array.from({ length: k }, (_, i) => all.filter(g => g.c === i)).filter(c => c.length);
    }
    const near = db.constants.num('VehicleFormationRecruitmentDistance', 100),
      split = db.constants.bool('ShouldInfantryTeamsSplitAcrossFormations', true);
    const c = Math.cos(dir),
      s = Math.sin(dir),
      out = [];
    for (const cl of clusters) {
      const left = cl.slice(),
        mx = cl.reduce((a, g) => a + g.x, 0) / cl.length,
        my = cl.reduce((a, g) => a + g.y, 0) / cl.length;
      while (left.length) {
        left.sort((a, b) => (a.x - mx) ** 2 + (a.y - my) ** 2 - (b.x - mx) ** 2 - (b.y - my) ** 2);
        const seed = left.shift(),
          form = [seed];
        if (!seed.solo && !(seed.team && split)) {
          for (let grew = true; grew; ) {
            grew = false;
            for (let i = left.length - 1; i >= 0; i--) {
              const g = left[i];
              if (g.solo || (g.team && split) || g.cls !== seed.cls || ((g.sameOrder || seed.sameOrder) && g.order !== seed.order))
                continue;
              if (!form.some(f => (f.x - g.x) ** 2 + (f.y - g.y) ** 2 <= near * near)) continue;
              form.push(g);
              left.splice(i, 1);
              grew = true;
            }
          }
        }
        const S0 =
          form.length === 1
            ? 0
            : Math.max(
                Math.ceil(Math.sqrt(form.length)) * Math.max(...form.map(g => g.w)) + 0.25,
                Math.sqrt(Math.max(1, 1.8 * form.reduce((a, g) => a + g.w * g.d, 0)))
              );
        const units = this.formationRows(form, S0, mx, my, c, s);
        let hd = 0,
          hw = 0,
          x = 0,
          y = 0;
        for (const u of units) {
          hd = Math.max(hd, Math.abs(u.off.x) + u.g.hx);
          hw = Math.max(hw, Math.abs(u.off.y) + u.g.hy);
          x += u.g.x;
          y += u.g.y;
        }
        out.push({
          units,
          form,
          S: S0,
          mx,
          my,
          dir,
          x: x / units.length,
          y: y / units.length,
          hd,
          hw,
          need: Math.max(...units.map(u => u.g.need)),
          flies: units.every(u => u.g.flies),
          speed: Math.min(...units.map(u => u.g.speed))
        });
      }
    }
    return out;
  }

  formationRows(form, S, mx, my, c, s) {
    const units = [];
    if (form.length === 1) {
      units.push({ g: form[0], off: { x: 0, y: 0 } });
      return units;
    }
    S = Math.max(S, Math.max(...form.map(g => g.w)));
    const key = g => (g.hero ? -1 : g.range);
    let tol = 0,
      kinds;
    const rank = () => {
      const vals = [...new Set(form.map(key))].sort((a, b) => a - b),
        groups = [];
      for (const v of vals) {
        const last = groups[groups.length - 1];
        if (last && v >= 0 && last[0] >= 0 && v - last[0] <= tol) last.push(v);
        else groups.push([v]);
      }
      return groups;
    };
    for (kinds = rank(); kinds.length >= 4 && tol < 600; kinds = rank()) tol += 15;
    const rows = [];
    for (const grp of kinds) {
      const of = form.filter(g => grp.includes(key(g))).sort((a, b) => (a.q.type.name < b.q.type.name ? -1 : 1));
      let row = [],
        wide = 0;
      for (const g of of) {
        if (row.length && wide + g.w > S) {
          rows.push(row);
          row = [];
          wide = 0;
        }
        row.push(g);
        wide += g.w;
      }
      if (row.length) rows.push(row);
    }
    let back = 0,
      prev = 0;
    rows.forEach((row, r) => {
      const deep = Math.max(...row.map(g => g.d));
      if (r) back += ((prev + deep) / 2) * 20;
      prev = deep;
      row.sort((a, b) => -(a.x - mx) * s + (a.y - my) * c - (-(b.x - mx) * s + (b.y - my) * c));
      const gap = (S - row.reduce((a, g) => a + g.w, 0)) / (row.length + 1);
      let at = 0;
      for (const g of row) {
        at += gap + g.w / 2;
        units.push({ g, off: { x: -back, y: (at - S / 2) * 20 } });
        at += g.w / 2;
      }
    });
    for (const u of units) u.off.x += back / 2;
    return units;
  }

  places(squads, x, y, facing = null) {
    const list = squads.filter(q => q.members.length),
      out = new Map();
    if (!list.length) return out;
    if (list.length === 1) {
      out.set(list[0], { x, y, face: facing });
      return out;
    }
    const mx = list.reduce((a, q) => a + q.members[0].x, 0) / list.length,
      my = list.reduce((a, q) => a + q.members[0].y, 0) / list.length;
    const forms = this.formations(list, facing ?? Math.atan2(y - my, x - mx));
    const C = { x: forms.reduce((a, f) => a + f.x, 0) / forms.length, y: forms.reduce((a, f) => a + f.y, 0) / forms.length };
    forms.sort((a, b) => (a.x - C.x) ** 2 + (a.y - C.y) ** 2 - (b.x - C.x) ** 2 - (b.y - C.y) ** 2);
    const P = forms[0],
      from = this.isOpen(P.x, P.y) ? P : P.units[0].g.q.members[0],
      need = Math.max(...forms.map(f => f.need));
    const room = db.constants.num('BetweenFormationSpacing', 5);
    const found = this.placeAnchors(x, y, forms[0].need, (A, forced) => {
      const way = this.route(from.x, from.y, A.x, A.y, need);
      const pts = [from, ...(way && way.length ? way : [A])];
      const start = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      let end = Math.atan2(pts[pts.length - 1].y - pts[pts.length - 2].y, pts[pts.length - 1].x - pts[pts.length - 2].x);
      if (facing !== null && db.constants.bool('Rotate_Formation_Facing_Moves', true)) end = facing;
      const face = facing ?? end,
        theta = end - start,
        ct = Math.cos(theta),
        st = Math.sin(theta),
        c = Math.cos(face),
        s = Math.sin(face);
      const placed = [];
      for (let i = 0; i < forms.length; i++) {
        const f = forms[i];
        let vx = (f.x - C.x) * ct - (f.y - C.y) * st,
          vy = (f.x - C.x) * st + (f.y - C.y) * ct,
          vl = Math.hypot(vx, vy);
        if (vl < 1e-3 || (i === 0 && forms.length === 1)) {
          vx = -Math.cos(end);
          vy = -Math.sin(end);
        } else {
          vx /= vl;
          vy /= vl;
        }
        const hx = f.hd + room,
          hy = f.hw + room;
        const pos = this.placeBox({
          A,
          vx,
          vy,
          hx,
          hy,
          c,
          s,
          need: f.need,
          flies: f.flies,
          first: i === 0,
          several: forms.length > 1,
          placed,
          sent: list,
          slots: f.units.map(u => ({ x: u.off.x, y: u.off.y, hx: u.g.hx, hy: u.g.hy, q: u.g.q })),
          forced
        });
        if (!pos) return null;
        placed.push({ x: pos.x, y: pos.y, hx, hy, f });
      }
      return { placed, face, c, s };
    });
    if (!found) return out;
    const { placed, face, c, s } = found;
    for (const p of placed) {
      const pace = p.f.units.length > 1 ? p.f.speed : null;
      const F = p.f.units.length > 1 && !p.f.flies ? this.groupMove(p.f, p, face) : null;
      for (const u of p.f.units) {
        const at = { x: p.x + c * u.off.x - s * u.off.y, y: p.y + s * u.off.x + c * u.off.y, face };
        out.set(u.g.q, at);
        u.g.q.formSpeed = pace ? { v: pace, x: at.x, y: at.y } : null;
        u.g.q.formPending = F ? { F, at } : null;
      }
    }
    return out;
  }

  placeAnchors(x, y, need, attempt) {
    const held = this.clutterHold();
    try {
      return this.placeAnchorsNow(x, y, need, attempt);
    } finally {
      this.clutterFree(held);
    }
  }

  placeAnchorsNow(x, y, need, attempt) {
    let zone = null;
    for (let k = 0; k <= 41; k++) {
      const forced = k === 41,
        ring = forced || !k ? 0 : ((k + 7) >> 3) * 20,
        turn = ((k & 7) * Math.PI) / 4,
        A = { x: x + Math.cos(turn) * ring, y: y + Math.sin(turn) * ring };
      if (ring) {
        if (!this.isOpen(A.x, A.y, need)) continue;
        zone ??= this.placeZone(x, y, need);
        if (this.placeZone(A.x, A.y, need) !== zone) continue;
        if (!this.clear(A.x, A.y, x, y, need)) {
          const len = this.placeWay(A.x, A.y, x, y, need, false);
          if (len === null || len > 1.8 * Math.hypot(x - A.x, y - A.y)) continue;
        }
      }
      const got = attempt(A, forced);
      if (got) return got;
    }
    return null;
  }

  placeBox(o) {
    const { A, vx, vy, hx, hy, c, s, need, placed } = o,
      kk = Math.min(hx, hy);
    let d = 0,
      linked = false,
      onlyClutter = false,
      zone = null,
      last = { x: A.x, y: A.y };
    for (let n = 0; n < 40; n++) {
      const m = n & 7,
        half = o.first && !linked;
      let px, py;
      if (m < 4) {
        const dd = half ? 0.5 * d * (n & 1 ? -0.75 : 1) : d;
        px = A.x + vx * dd;
        py = A.y + vy * dd;
        d += 7;
      } else {
        const dd = (d - 28) * (half ? 0.5 : 1),
          side = PLACE_SIDES[m - 4];
        px = A.x + vx * dd + side[0] * kk;
        py = A.y + vy * dd + side[1] * kk;
      }
      last = { x: px, y: py };
      const wasClutter = onlyClutter;
      onlyClutter = false;
      if (o.several) {
        const ax = (A.x - px) * c + (A.y - py) * s,
          ay = -(A.x - px) * s + (A.y - py) * c;
        if (Math.abs(ax) < hx && Math.abs(ay) < hy) continue;
      }
      if (
        placed.some(p => {
          const ox = (p.x - px) * c + (p.y - py) * s,
            oy = -(p.x - px) * s + (p.y - py) * c;
          return Math.abs(ox) < hx + p.hx && Math.abs(oy) < hy + p.hy;
        })
      )
        continue;
      if (o.flies) return last;
      if (o.aim && (px - o.aim.x) ** 2 + (py - o.aim.y) ** 2 > o.aim.r * o.aim.r) continue;
      if (!this.isOpen(px, py, need) || !this.inPlay(px, py)) {
        if (linked && wasClutter) return o.forced ? last : null;
        linked = true;
        continue;
      }
      if (linked) {
        zone ??= this.placeZone(A.x, A.y, need);
        if (this.placeZone(px, py, need) !== zone) continue;
        if (!this.clear(A.x, A.y, px, py, need)) {
          const len = this.placeWay(A.x, A.y, px, py, need, true);
          if (len !== null && len > 1.8 * Math.hypot(px - A.x, py - A.y)) continue;
        }
      }
      if (this.cluttered(px, py, hx, hy, c, s, need, o.sent, o.slots)) {
        onlyClutter = linked;
        continue;
      }
      return last;
    }
    return o.forced ? last : null;
  }

  inPlay(x, y) {
    const M = this.map;
    return !M || !M.playMin || !(x <= M.playMin[0] || y <= M.playMin[1] || x >= M.playMax[0] || y >= M.playMax[1]);
  }

  placeZone(x, y, need) {
    const P = this.paths;
    P.sync();
    const r = P.rectOf(x, y);
    return r < 0 ? -1 : P.zones(this.maskOf(need))[r];
  }

  placeWay(ax, ay, bx, by, need, smooth) {
    const P = this.paths;
    P.sync();
    P.mask = this.maskOf(need);
    if (P.rectOf(ax, ay) < 0 || P.rectOf(bx, by) < 0) return null;
    const way = P.request({ x: ax, y: ay }, { x: bx, y: by }, 0, smooth);
    if (!way || !way.length) return null;
    let len = 0,
      px = ax,
      py = ay;
    for (const p of way) {
      len += Math.hypot(p.x - px, p.y - py);
      px = p.x;
      py = p.y;
    }
    return len + Math.hypot(bx - px, by - py);
  }

  // The grid of squads that cluttered() searches. It is filled where a tick first asks for it and kept for the rest
  // of that tick, so the moment of the first question decides which cell a squad that moves later is found in.
  clutterFresh() {
    if (this.clutterAt !== this.time || this.clutterCount !== this.squads.length) {
      this.clutterAt = this.time;
      this.clutterCount = this.squads.length;
      this.clutterGen = (this.clutterGen || 0) + 1;
      const G = (this.clutterGrid ||= new Map());
      for (const l of G.values()) l.length = 0;
      (this.clutterSent ||= []).length = 0;
      for (const q of this.squads) {
        if (!q.members.length) continue;
        const b = q.box && !q.ext ? q.box : q.members[0],
          k = Math.floor(b.x / CLUTTER_CELL) * 4096 + Math.floor(b.y / CLUTTER_CELL);
        let l = G.get(k);
        if (!l) G.set(k, (l = []));
        l.push(q);
      }
    }
  }

  // A search for a free place asks cluttered() about hundreds of spots while nothing on the field moves. Between
  // clutterHold() and clutterFree() the squads' members are read once per grid cell into flat lists (clutterPack),
  // in the order the grid holds them, and every spot of the search is tested against those.
  clutterHold() {
    const was = !!this.clutterHeld;
    if (!was) {
      this.clutterHeld = true;
      this.clutterGen = (this.clutterGen || 0) + 1;
    }
    return was;
  }

  clutterFree(was) {
    this.clutterHeld = was;
  }

  // One grid cell's squads and their members as flat lists. A member's place is read here; what cluttered() works
  // out about it when a spot first comes near (whether it can be in the way at all, its extents, its facing) is
  // kept beside it for the other spots of the same search: state 0 not asked yet, 1 in the way, 2 never.
  clutterPack(l) {
    let P = l.pack;
    if (!P) {
      const f = () => new Float64Array(64),
        lists = { X: f(), Y: f(), C: f(), S: f(), HX: f(), HY: f(), R: f(), state: new Uint8Array(64) };
      P = l.pack = { gen: -1, ...lists, units: [], squads: [], from: [] };
    }
    if (P.gen === this.clutterGen) return P;
    P.gen = this.clutterGen;
    let n = 0;
    P.squads.length = P.from.length = 0;
    for (const q of l) {
      const m = q.members;
      if (!m.length) continue;
      if (n + m.length > P.X.length) {
        const size = Math.max(n + m.length, P.X.length * 2);
        for (const k of ['X', 'Y', 'C', 'S', 'HX', 'HY', 'R', 'state']) {
          const a = new P[k].constructor(size);
          a.set(P[k]);
          P[k] = a;
        }
      }
      P.squads.push(q);
      P.from.push(n);
      for (const u of m) {
        P.X[n] = u.x;
        P.Y[n] = u.y;
        P.state[n] = 0;
        P.units[n++] = u;
      }
    }
    P.from.push(n);
    P.units.length = n;
    return P;
  }

  cluttered(px, py, hx, hy, c, s, need, sent, slots = null) {
    const most = 0.15 * hx * hy,
      wide = Math.hypot(hx, hy) + db.constants.num('Destination_Collision_Query_Extension', 60);
    // This runs thousands of times while a large group is given places, so it keeps its own scratch and leaves
    // out work that cannot change the answer: the sent squads' members are listed only when a box needs them, and
    // overlap() is asked only about a unit whose circle reaches the box's.
    let mine = null;
    const sentMembers = () => {
      mine = [];
      for (const q of sent) for (const u of q.members) if (!u.dead && !u.inside && !u.flies) mine.push(u);
      return mine;
    };
    let boxes;
    if (slots && slots.length)
      boxes = slots.map(b => ({ x: px + c * b.x - s * b.y, y: py + s * b.x + c * b.y, c, s, hx: b.hx, hy: b.hy, q: b.q, r: 0 }));
    else {
      boxes = this.clutterOne ||= [{ x: 0, y: 0, c: 0, s: 0, hx: 0, hy: 0, q: null, r: 0 }];
      const b = boxes[0];
      b.x = px + c * 0 - s * 0;
      b.y = py + s * 0 + c * 0;
      b.c = c;
      b.s = s;
      b.hx = hx;
      b.hy = hy;
    }
    const crushed = (list, u) =>
      list.length > 0 &&
      list.every(v => v.dead || v.inside || (v.crusher && this.enemy(v, u) && (u.squashable || (v.supercrusher && u.squashableBig))));
    let among = null;
    if (sent.length > 4) {
      among = this.clutterAmong ||= new Set();
      among.clear();
      for (const q of sent) among.add(q);
    }
    const ub = (this.clutterUnit ||= { x: 0, y: 0, c: 0, s: 0, hx: 0, hy: 0 });
    for (const b of boxes) b.r = Math.sqrt(b.hx * b.hx + b.hy * b.hy);
    this.clutterFresh();
    // outside a held search nothing says the units stand still between two calls: the cells are read afresh
    if (!this.clutterHeld) this.clutterGen++;
    const grid = this.clutterGrid,
      turns = c === c && s === s,
      reach = wide + FOE_PAD,
      wide2 = wide * wide,
      x0 = Math.floor((px - reach) / CLUTTER_CELL),
      x1 = Math.floor((px + reach) / CLUTTER_CELL),
      y0 = Math.floor((py - reach) / CLUTTER_CELL),
      y1 = Math.floor((py + reach) / CLUTTER_CELL);
    let area = 0;
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const l = grid.get(cx * 4096 + cy);
        if (!l || !l.length) continue;
        const P = this.clutterPack(l),
          { X, Y, C, S, HX, HY, R, state, units, squads, from } = P;
        for (let k = 0; k < squads.length; k++) {
          const q = squads[k];
          if (among ? among.has(q) : sent.includes(q)) continue;
          for (let i = from[k], end = from[k + 1]; i < end; i++) {
            if ((X[i] - px) ** 2 + (Y[i] - py) ** 2 > wide2 || state[i] === 2) continue;
            const u = units[i];
            if (!state[i]) {
              if (u.dead || u.inside || u.flies || (u.ccls ??= collisionClass(u.type)) < 5) {
                state[i] = 2;
                continue;
              }
              state[i] = 1;
              HX[i] = hardExtent(u, 'X');
              HY[i] = hardExtent(u, 'Y');
              R[i] = Math.sqrt(HX[i] * HX[i] + HY[i] * HY[i]);
              C[i] = Math.cos(u.heading);
              S[i] = Math.sin(u.heading);
            }
            const ux = HX[i],
              uy = HY[i],
              ur = R[i];
            let hit = false,
              turned = false;
            for (const b of boxes) {
              // two boxes whose circles stay apart are apart along one of their own axes, where overlap() gives 0
              const far = b.r + ur;
              if (turns && C[i] === C[i] && (b.x - X[i]) ** 2 + (b.y - Y[i]) ** 2 > far * far * FAR_APART) continue;
              if (!turned) {
                turned = true;
                ub.x = X[i];
                ub.y = Y[i];
                ub.c = C[i];
                ub.s = S[i];
                ub.hx = ux;
                ub.hy = uy;
              }
              if (this.overlap(b, ub) <= 0 || crushed(b.q ? b.q.members : mine || sentMembers(), u)) continue;
              hit = true;
              break;
            }
            if (!hit) continue;
            area += ux * uy;
            if (area > most) return true;
          }
        }
      }
    return false;
  }

  attackGroup(squads, foe, answering = false) {
    // those that go for this foe already are not sent anew
    const list = squads.filter(q => q.members.length && !q.structure && !(answering && q.foe === foe));
    if (!list.length || !foe || !foe.members.length) return;
    const tb = this.teamOf(foe),
      fm = foe.members;
    const T = tb && !foe.ext ? tb : { x: fm.reduce((a, u) => a + u.x, 0) / fm.length, y: fm.reduce((a, u) => a + u.y, 0) / fm.length };
    const edge = tb ? Math.max(6, tb.slack - 10) : fm[0].body || fm[0].hitRadius || 0,
      lone = db.constants.num('Solo_Attack_Range', 60);
    const all = list.map(q => this.ground(q)),
      cands = [];
    for (const g of all) {
      const d = Math.hypot(g.x - T.x, g.y - T.y),
        reach = Math.min(...g.q.members.map(u => u.range || 0));
      if (
        g.solo ||
        d <= reach + edge ||
        d < Math.hypot(g.hx, g.hy) + reach + lone ||
        g.q.members.some(u => u.flies || (u.needsDeploy && u.weapon))
      )
        this.attack(g.q, foe, answering);
      else cands.push(g);
    }
    if (!cands.length) return;
    if (cands.length === 1) {
      this.attack(cands[0].q, foe, answering);
      return;
    }
    const R = Math.min(...list.map(q => Math.min(...q.members.map(u => u.range || 0)))) + edge;
    const mx = cands.reduce((a, g) => a + g.x, 0) / cands.length,
      my = cands.reduce((a, g) => a + g.y, 0) / cands.length;
    const P = cands.reduce((a, g) => ((g.x - mx) ** 2 + (g.y - my) ** 2 < (a.x - mx) ** 2 + (a.y - my) ** 2 ? g : a));
    const dir = Math.atan2(P.y - T.y, P.x - T.x),
      c = Math.cos(dir),
      s = Math.sin(dir);
    cands.sort((a, b) => -(a.x - T.x) * s + (a.y - T.y) * c - (-(b.x - T.x) * s + (b.y - T.y) * c));
    const least = edge * 1.4,
      spots = new Map();
    const ring = (set, r, half) => {
      const n = set.length,
        mid = n >> 1,
        out = new Array(n),
        FIVE = 5 * DEG;
      // Whether a squad can stand at an angle of this ring does not change while one attack is planned, and the
      // rings are tried again for every smaller count and every wider arc: each spot is worked out once.
      const stands = (g, ang, px, py) => {
        let byR = spots.get(g);
        if (!byR) spots.set(g, (byR = new Map()));
        let byAng = byR.get(r);
        if (!byAng) byR.set(r, (byAng = new Map()));
        let ok = byAng.get(ang);
        if (ok === undefined) {
          const stop = Math.max(0, r - edge - 10);
          ok =
            this.isOpen(px, py, g.need) &&
            !this.cluttered(px, py, g.hx, g.hy, Math.cos(dir + ang + Math.PI), Math.sin(dir + ang + Math.PI), g.need, list) &&
            this.clear(px, py, px - Math.cos(dir + ang) * stop, py - Math.sin(dir + ang) * stop, 1) &&
            this.reaches(g.x, g.y, px, py, g.need);
          byAng.set(ang, ok);
        }
        return ok;
      };
      const at = (g, ang) => {
        const px = T.x + Math.cos(dir + ang) * r,
          py = T.y + Math.sin(dir + ang) * r;
        for (const o of out) if (o && (o.x - px) ** 2 + (o.y - py) ** 2 < ((o.g.hy + g.hy) * 0.9) ** 2) return null;
        return stands(g, ang, px, py) ? { g, x: px, y: py } : null;
      };
      // the angle between two neighbours of the ring; gap[i] is the one between squads i and i + 1
      const gap = new Array(Math.max(0, n - 1));
      for (let i = 0; i + 1 < n; i++) gap[i] = Math.asin(Math.min(1, (set[i].hy + set[i + 1].hy) / (2 * r)));
      const step = (i, k) => gap[Math.min(i, k)];
      // The squads after k on one side of the ring, each given its first angle past the one before: a squad that
      // has to look further only moves outward, so a ring that does not fit this way cannot be filled at all.
      const fits = (cur, from, way) => {
        for (let k = from; k >= 0 && k < n; k += way) {
          cur += way * (k === mid + way ? 2 : 1) * step(k, k - way);
          if (!(way > 0 ? cur <= half : cur >= -half)) return false;
        }
        return true;
      };
      const next = a => (a === 0 ? FIVE : a > 0 ? -a : -a + FIVE);
      const a0 = n & 1 ? 0 : 2 * Math.asin(Math.min(1, set[mid].hy / (2 * r)));
      let last;
      for (let a = a0; Math.abs(a) <= half; a = next(a)) if (fits(a, mid - 1, -1) && fits(a, mid + 1, 1)) last = a;
      if (last === undefined) return null;
      let a = a0;
      for (; Math.abs(a) <= half && !(out[mid] = at(set[mid], a)); a = next(a)) if (a === last) return null;
      if (!out[mid] || !fits(a, mid - 1, -1) || !fits(a, mid + 1, 1)) return null;
      for (const way of [-1, 1]) {
        let cur = a;
        for (let k = mid + way; k >= 0 && k < n; k += way) {
          const first = cur + way * (k === mid + way ? 2 : 1) * step(k, k - way);
          let ang = first;
          for (; Math.abs(ang) <= half && !(out[k] = at(set[k], ang)); ang += way * FIVE);
          if (!out[k]) return null;
          cur = ang;
          if (ang !== first && !fits(cur, k + way, way)) return null;
        }
      }
      return out;
    };
    const arc = db.constants.num('Base_Land_Targeting_Arc_Angle_Coefficient', 0.2);
    // The search below skips rings that cannot be filled, and with them the spots they would have looked at. The
    // first open spot of the full search is where this tick's clutter grid gets filled, so that moment is kept:
    // the middle squad's spots are walked in the full search's order up to the first open one.
    {
      const D = Math.max(...cands.map(g => g.hx)),
        r = R - D,
        FIVE = 5 * DEG;
      first: for (let k = arc; k > -1; k -= 0.2) {
        if (r - D < least || r < Math.max(least, R * k)) continue;
        const half = ((1 - k) * Math.PI) / 2;
        for (let n = cands.length; n > 0; n--) {
          const g = cands[n >> 1];
          for (
            let a = n & 1 ? 0 : 2 * Math.asin(Math.min(1, g.hy / (2 * r)));
            Math.abs(a) <= half;
            a = a === 0 ? FIVE : a > 0 ? -a : -a + FIVE
          )
            if (this.isOpen(T.x + Math.cos(dir + a) * r, T.y + Math.sin(dir + a) * r, g.need)) {
              this.clutterFresh();
              break first;
            }
        }
      }
    }
    let plan = null;
    const held = this.clutterHold();
    try {
      for (let k = arc; k > -1 && !plan; k -= 0.2) {
        const half = ((1 - k) * Math.PI) / 2,
          got = [];
        let rest = cands.slice(),
          r = R,
          ok = true;
        while (rest.length && ok) {
          const D = Math.max(...rest.map(g => g.hx)),
            at = r - D;
          if (at - D < least || at < Math.max(least, R * k)) {
            ok = false;
            break;
          }
          let put = null,
            n = rest.length;
          for (; n > 0 && !(put = ring(rest.slice(0, n), at, half)); n--);
          if (!put) {
            ok = false;
            break;
          }
          got.push(...put);
          rest = rest.slice(n);
          r = at - D;
        }
        if (ok) plan = got;
      }
    } finally {
      this.clutterFree(held);
    }
    if (!plan) {
      for (const g of cands) this.attack(g.q, foe, answering);
      return;
    }
    for (const p of plan) {
      const q = p.g.q;
      q.foe = foe;
      q.pursuit = null;
      q.advance = this.time + 1.5;
      if (answering && q.members.some(u => u.target && !u.target.dead)) continue;
      for (const u of q.members) u.target = null;
      this.order(q, p.x, p.y, Math.atan2(T.y - p.y, T.x - p.x));
      q.spot = { foe, x: T.x, y: T.y };
    }
  }

  orderGroup(squads, x, y) {
    const at = this.places(squads, x, y);
    for (const [q, p] of at) this.order(q, p.x, p.y, p.face);
    return at;
  }

  checkOverrun() {
    if (this.tacticalRules?.linked) return;
    const C = db.constants,
      multiple = parseFloat(C.str('Tactical_Overrun_Multiple')) || 0,
      teams = [...new Set(this.team)];
    if (!(multiple > 0) || teams.length !== 2 || this.time < C.num('Minimum_Tactical_Overrun_Time_In_Secs', 30)) return;
    const power = [0, 0];
    for (const u of this.units) if (!u.dead) power[teams.indexOf(this.team[u.side])] += Math.max(0, u.type.num('AI_Combat_Power', 0));
    const strong = power[0] >= power[1] ? 0 : 1;
    if (!(power[strong] > power[1 - strong] * multiple) || (this.overrun ||= new Set()).has(teams[strong])) return;
    this.overrun.add(teams[strong]);
    this.team.forEach((t, side) => {
      if (t === teams[strong]) {
        this.revealUntil[side] = Infinity;
        this.onOverrun?.(side);
      }
    });
  }

  settleRestored() {
    const r = this.restored;
    if (!r) return;
    if (!r.ready) {
      r.ready = true;
      return;
    }
    for (const u of r.units) {
      u.restoring = false;
      if (u.health > u.maxHealth) u.health = u.maxHealth;
      if (u.shield > u.maxShield) u.shield = u.maxShield;
    }
    this.restored = null;
  }

  update(dt) {
    if (this.interp) this.snapPrev();
    this.settleRestored();
    this.time += dt;
    const sim = !this.puppet;
    if (sim) {
      this.repathSome();
      if (this.moveTries.size) this.retryMoves();
      this.teamSight();
      if ((this.pointsDt = (this.pointsDt || 0) + dt) >= 0.2) {
        this.updatePoints(this.pointsDt);
        this.projectileMods.tick(this.time, (u, pm) => this.dropCombatMod(u, pm));
        this.pointsDt = 0;
      }
      this.updateTransports(dt);
      this.syncCombatBonuses();
      this.updateEconomy(dt);
      if (this.cheatFlags) topUpLandCredits(this);
      tickCollisions(this);
      this.tickTeams(dt);
      this.tickGroups(dt);
    }
    if (sim && this.campaign && (this.overrunDt = (this.overrunDt || 0) + dt) >= 0.5) {
      this.overrunDt = 0;
      this.checkOverrun();
    }
    const wx = this.weather;
    if (wx.phases.length && (wx.left -= dt) <= 0) {
      if (!wx.out) {
        wx.out = true;
        wx.left = wx.ease = wx.phases[wx.i].ease;
      } else {
        wx.out = false;
        wx.i = (wx.i + 1) % wx.phases.length;
        const was = wx.name;
        this.weatherPhase(wx.phases[wx.i]);
        if (was !== wx.name && this.onWeather) this.onWeather(wx.name);
      }
    }
    if (wx.out) {
      const a = wx.phases[wx.i],
        b = wx.phases[(wx.i + 1) % wx.phases.length],
        f = Math.max(0, Math.min(1, 1 - wx.left / wx.ease)),
        mix = (x, y) => (x || 0) + ((y || 0) - (x || 0)) * f;
      wx.level = mix(a.strength, b.strength);
      wx.lightning = mix(a.lightning, b.lightning);
      wx.fog = mix(a.fog, b.fog);
    }
    if (sim) tickAbilities(this, dt);
    this.tickSurfaces();
    this.tickGlows();
    if (sim) {
      tickBase(this, dt);
      tickClashes(this);
      if (this.time >= (this.sepAt || 0)) {
        this.sepAt = this.time + 0.2;
        this.crushPass();
      }
      this.tickOrders(dt);
    }
    if (dt > 0)
      for (const u of this.units) {
        if (u.lastX !== undefined) {
          u.mvx = (u.x - u.lastX) / dt;
          u.mvy = (u.y - u.lastY) / dt;
          u.mvz = ((u.z || 0) - u.lastZ) / dt;
        }
        u.lastX = u.x;
        u.lastY = u.y;
        u.lastZ = u.z || 0;
        const moving = (u.mvx || 0) ** 2 + (u.mvy || 0) ** 2 > 1,
          h = moving ? Math.atan2(u.mvy, u.mvx) : undefined;
        u.turnW = h === undefined || u.lastH === undefined ? 0 : Math.atan2(Math.sin(h - u.lastH), Math.cos(h - u.lastH)) / dt;
        u.lastH = h;
      }
    let k = 0;
    if (this.shots.length) this.prepareShotCollisions();
    for (const s of this.shots) {
      if (s.cat !== undefined) {
        if (s.scripted) {
          s.pendingTime += dt;
          while (s.pendingTime + 1e-10 >= 1 / LOGIC_FPS) {
            s.pendingTime -= 1 / LOGIC_FPS;
            if (!this.flyShot(s, 1 / LOGIC_FPS)) break;
          }
          if (!s.done) this.shots[k++] = s;
        } else if (this.flyShot(s, dt)) this.shots[k++] = s;
        continue;
      }
      if (s.track && !s.target.dead) {
        const T = s.target,
          sp = s.speed ?? s.w.speed,
          dx = T.x + s.ox - s.x,
          dy = T.y + s.oy - s.y,
          dz = T.z + T.aimZ - s.bz,
          d = Math.hypot(dx, dy, dz) || 1;
        s.vx = (dx / d) * sp;
        s.vy = (dy / d) * sp;
        s.vz = (dz / d) * sp;
        s.left = d;
        s.total = Math.max(s.total, d);
        s.ax = T.x + s.ox;
        s.ay = T.y + s.oy;
      }
      const go = Math.min(s.left, (s.speed ?? s.w.speed) * dt);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.left -= go;
      if (s.track && (s.flown += go) >= s.reach) {
        s.track = false;
        s.ax = s.x;
        s.ay = s.y;
        s.left = 0;
        s.expired = true;
      }
      {
        const k = Math.max(0, 1 - s.left / s.total);
        s.bz += s.vz * dt;
        s.z = s.bz + (s.arc ? s.arc * 4 * k * (1 - k) : 0);
      }
      if (s.left > 8 && s.left < s.total * 0.95) {
        const gz = heightAt(this.terrain, s.x, s.y);
        if (s.z < gz - 2 || (this.shooter && this.shooter.solidAt(s.x, s.y, s.z))) {
          s.ax = s.x;
          s.ay = s.y;
          s.z = gz;
          s.left = 0;
          s.ground = true;
        }
      }
      if (s.left > 0.01) {
        this.shots[k++] = s;
        continue;
      }
      const t = s.target;
      const lands = !s.ground && !s.expired && !t.dead && Math.hypot(t.x - s.ax, t.y - s.ay) <= t.hitRadius && !this.deflects(t, s);
      s.armorShare = lands ? db.damageMod(s.w.damageType, t.armor) : 1;
      s.struck = lands ? t : null;
      if (lands) this.hurt(t, this.shotDamage(s) * s.armorShare * this.absorbs(t, s), s.from, '', s.w.proj, s);
      else this.misses = (this.misses || 0) + 1;
      if (!s.shieldAbsorbed) this.shotBlast(s, s.ax, s.ay, s.struck);
      if (s.onLand) s.onLand(s);
      else if (this.onImpact) this.onImpact(s);
      s.done = true;
    }
    this.shots.length = k;
    if (this.flashes.length) this.flashes = this.flashes.filter(f => (this.time < f.until ? true : (f.mesh.visible = false)));
    let alive = 0;
    for (const u of this.units) {
      if (u.dead && u.flies && !u.gone) {
        const S = u.spin,
          A = u.air;
        if (S && A && S.path && (S.done += S.speed * dt) < S.end) {
          const at = pathAt(S.path, S.done);
          if (at && at.z > heightAt(this.terrain, at.x, at.y)) {
            u.x = at.x;
            u.y = at.y;
            u.z = at.z;
            u.heading = Math.atan2(at.dy, at.dx);
            A.pitch = Math.atan2(-at.dz, Math.hypot(at.dx, at.dy)) || 0;
            A.roll += SPIN_ROLL * dt;
            u.holder.position.set(u.x, u.y, u.z);
            u.holder.quaternion
              .copy(_turn.setFromAxisAngle(_Z, u.heading + Math.PI / 2))
              .multiply(_q.setFromAxisAngle(_Y, A.roll))
              .multiply(_q.setFromAxisAngle(_X, A.pitch));
            this.units[alive++] = u;
            continue;
          }
        }
        if (S) this.spinEnds(u);
        u.gone = true;
        this.scene.remove(u.holder);
        continue;
      }
      if (u.dead) {
        // a ragdoll owns the skeleton: a death clip that finished loading late must not pose it
        if (u.anim && u.ragdoll) u.anim = null;
        else if (u.anim) {
          const l = this.look,
            seen = !l || (u.holder.visible && (u.x - l.x) ** 2 + (u.y - l.y) ** 2 <= l.r * l.r && (!l.see || l.see(u, POSE_MARGIN)));
          const posed = t => (this.poseCache && cachedPose(u, t, this)) || (t ? u.anim.step(t) : u.anim.pose(), true);
          if (seen) posed(dt);
          else u.anim.advance(dt);
          if (u.anim.done) {
            if (!seen) posed(0);
            u.anim = null;
          }
        }
        if (!u.gone && this.time - u.died > (u.lieFor ?? Infinity)) {
          const endFx = u.endFx || [];
          let end = u.vanish || endFx.length > 0 || !(u.fadeTime > 0);
          if (!end) {
            if (u.fadeAt === undefined) {
              u.fadeAt = this.time;
              settlePose(u.inst);
            }
            const w = (2 / u.fadeTime) * (this.time - u.fadeAt),
              left = (1 + w) * Math.exp(-w);
            this.skin(u).fade = 1 - left;
            end = left <= 0.025;
          }
          if (end) {
            u.gone = true;
            this.scene.remove(u.holder);
            if (u.footprint && !u.structure) this.unstamp(u);
            this.deathEnds(u, endFx);
          }
        }
        if (!u.gone) this.units[alive++] = u;
        continue;
      }
      this.units[alive++] = u;
      if (!sim) {
        this.puppet(u, dt);
        continue;
      }
      if (u.energy !== null) this.serviceEnergy(u, dt);
      if (u.maxShield > 0) rechargeShield(this, u, dt);
      if (u.cinematicTransport) continue;
      if (u.structure) {
        if ((u.weapon || u.guns) && u.side >= 0 && !u.unpowered && !(u.stunUntil > this.time)) {
          if (u.weapon) this.fight(u, dt);
          else {
            this.fireGuns(u, dt);
            if (u.turret) this.aimHead(u, dt);
          }
          if (!u.fixedHeading) u.holder.rotation.z = u.heading + Math.PI / 2;
          if (u.turret || u.guns) this.show(u, dt);
        } else if (u.anim) this.show(u, dt);
        continue;
      }
      if (u.inside) {
        u.x = u.inside.x;
        u.y = u.inside.y;
        u.z = u.inside.z + u.inside.aimZ * 0.5;
        if (u.gunner) {
          // Many mod infantry shoot through hardpoints (guns) rather than one weapon, the same as on foot.
          if (u.guns && u.side >= 0) this.fireGuns(u, dt);
          this.fight(u, dt);
        }
        continue;
      }
      if (u.rope) {
        this.ropeStep(u, dt);
        continue;
      }
      if (u.flight) {
        const f = u.flight,
          k = Math.min(1, (f.t += dt) / f.T);
        u.x = f.x0 + (f.x1 - f.x0) * k;
        u.y = f.y0 + (f.y1 - f.y0) * k;
        u.z = heightAt(this.terrain, u.x, u.y) + Math.sin(Math.PI * k) * 45;
        if (f.x1 !== f.x0 || f.y1 !== f.y0) u.heading = turnedTowards(u.heading, Math.atan2(f.y1 - f.y0, f.x1 - f.x0), u, dt);
        u.holder.position.set(u.x, u.y, u.z);
        u.holder.rotation.z = u.heading + Math.PI / 2;
        if (k >= 1) u.flight = null;
        continue;
      }
      if (u.stunUntil > this.time) {
        this.setAnim(u, 'idle');
        u.holder.position.set(u.x, u.y, u.z);
        continue;
      }
      if (u.remote) {
        this.shooter.remoteStep(u, dt);
        continue;
      }
      if (u.pilot) {
        this.shooter.pilotStep(u, dt);
        continue;
      }
      if (u.squad.crew && !u.squad.crew.in && !u.direct) {
        this.shooter.parked(u, dt);
        continue;
      }
      if (u.direct) {
        this.directStep(u, dt);
        if (this.shooter) this.shooter.vehicleFeel(u, dt);
        continue;
      }
      if (u.flies && !u.rooted && !u.suspended && u.scriptZ === undefined) {
        // (an aircraft flown by a fight of its own from outside, e.g. the Orbital Battlefront's dogfights)
        if (this.airFight && this.airFight(u, dt)) continue;
        if (u.guns && u.side >= 0) this.fireGuns(u, dt);
        this.fly(u, dt);
        continue;
      }
      if (u.rooted || u.suspended || u.steered) u.path = [];
      if (u.turnsTo && this.turnForAbility(u, dt)) continue;
      if (u.guns && u.side >= 0 && !(u.cloaked && !u.squad.foe)) this.fireGuns(u, dt);
      if (u.turret && !u.weapon && u.guns) this.aimHead(u, dt);
      const fx0 = u.x,
        fy0 = u.y;
      if (this.fight(u, dt)) {
        // A unit that stopped to fight keeps no stale speed from its last move (fire checks read it).
        if (u.x === fx0 && u.y === fy0) u.v = 0;
        if (u.hoverH > 0) this.hoverStep(u, dt, false);
        u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
        u.holder.position.set(u.x, u.y, u.z);
        u.holder.rotation.z = u.heading + Math.PI / 2;
        this.show(u, dt);
        continue;
      }
      if (u.hoverH > 0 && this.hoverStep(u, dt, !!(u.path.length || (u.squad.box && !u.squad.ext && u.slot && u.squad.box.path.length)))) {
        u.v = 0;
        this.setAnim(u, 'idle');
        u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
        u.holder.position.set(u.x, u.y, u.z);
        u.holder.rotation.z = u.heading + Math.PI / 2;
        this.show(u, dt);
        continue;
      }
      const led = u.squad.box && !u.squad.ext && u.slot ? this.teamWalk(u, u.squad.box, dt) : false;
      const next = led || u.startAt > this.time ? null : u.path[0];
      if (!led) u.v = 0;
      if (led) {
      } else if (next) {
        const dx = next.x - u.x,
          dy = next.y - u.y,
          d = Math.hypot(dx, dy);
        const P = u.ccPush,
          want = P && d > 0 ? Math.atan2(dy / d + P.y, dx / d + P.x) : Math.atan2(dy, dx);
        if (next.steps && this.stepAsHeStands(u, next, d, dt)) continue;
        let da = want - u.heading;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        if (u.stopping && u.stopping.to !== u.path[u.path.length - 1]) u.stopping = null;
        if (u.stopping) {
          this.walkStop(u, next, d, dt);
          continue;
        }
        if (u.walkTrans && u.walking && u.path.length === 1 && Math.abs(da) < 0.6 && this.walkStopStarts(u, d)) {
          this.walkStop(u, next, d, dt);
          continue;
        }
        const L0 = (u.loco ??= this.locoOf(u)),
          rest = !(u.mv > 0),
          gate =
            rest &&
            Math.abs(da) > (u.stopTurn || u.turn) / LOGIC_FPS &&
            (Math.abs(da) > L0.close || Math.abs(da) >= Math.PI / 2 || L0.minFrac > 0);
        if (u.preTurns && !u.preTurn && gate) u.preTurn = this.preTurnOf(u, da);
        const step = (u.preTurn ? u.preTurn.rate : rest ? u.stopTurn || u.turn : u.turn) * dt,
          turned = Math.abs(da) <= step ? da : Math.sign(da) * step;
        u.heading += turned;
        if (u.preTurn && u.preTurn.until && this.time >= u.preTurn.until)
          u.preTurn = Math.abs(da - turned) > 1e-3 ? this.preTurnOf(u, da - turned) : null;
        if (u.preTurn) {
          u.walking = false;
          this.setAnim(u, u.preTurn.anim);
          if (!u.preTurn.until) u.preTurn.until = this.time + (u.anim ? u.anim.anim.duration / (u.anim.speed || 1) : 0);
          u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
          u.holder.position.set(u.x, u.y, u.z);
          u.holder.rotation.z = u.heading + Math.PI / 2;
          this.show(u, dt);
          continue;
        }
        if (u.loco?.pending) u.loco = null;
        const L = (u.loco ??= this.locoOf(u)),
          pace = this.paceOf(u),
          cap = Math.min((u.squad.formSpeed ? Math.min(u.speed, u.squad.formSpeed.v) : u.speed) * pace, u.ccCap ?? Infinity),
          off = Math.abs(da),
          aligned = off <= u.turn * dt;
        if (u.legTo !== next) {
          u.legTo = next;
          u.legFrom = { x: u.x, y: u.y };
        }
        let goal = cap;
        if (!aligned) goal = Math.min(goal, off >= Math.PI / 2 ? 0 : (u.turn * d) / (2 * Math.sin(off)));
        if (u.path.length === 1 && L.dec < Infinity) goal = Math.min(goal, Math.sqrt(2 * L.dec * d));
        else if (u.path.length > 1 && L.dec < Infinity) {
          const after = u.path[1],
            seg = Math.hypot(after.x - next.x, after.y - next.y);
          let bend = Math.atan2(after.y - next.y, after.x - next.x) - Math.atan2(dy, dx);
          bend = Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend)));
          if (bend > 1e-3 && seg > 0) {
            const corner = Math.max(
              0.1 * cap,
              Math.min((u.turn / (1 - Math.cos(bend))) * Math.max(20, Math.min(100, seg / 2)), (seg * u.turn) / (2 * bend))
            );
            goal = Math.min(goal, Math.sqrt(corner * corner + 2 * L.dec * d));
          }
        }
        const frac = cap > 0 ? goal / cap : 0,
          mv = u.mv || 0,
          pivot = !aligned && !(mv > 0) && (off > L.close || frac <= L.minFrac || frac < 0.05);
        if (pivot || (!aligned && mv > 0 && frac <= L.minFrac)) goal = 0;
        u.mv = Math.max(0, Math.min(cap, mv + Math.max(-L.dec * dt, Math.min(L.acc * dt, goal - mv))));
        if (!pivot && !u.walking && u.walkTrans) this.startWalk(u);
        u.walking = !pivot;
        u.slow = pace < 0.75;
        if (!pivot && u.mv > 0) {
          const go = Math.min(d, u.mv * dt);
          u.v = dt > 0 ? go / dt : 0;
          const fx = u.x + Math.cos(u.heading) * go,
            fy = u.y + Math.sin(u.heading) * go;
          const sh = this.shooter && u.foot && !u.flies ? this.shooter : null,
            can = (x, y) => (sh ? sh.footOk(u, x, y, (u.need & ~3) | 1) : this.isOpen(x, y, (u.need & ~3) | 1)),
            gx = u.x + (dx / d) * go,
            gy = u.y + (dy / d) * go;
          if (u.flies || (!sh && next.free && this.freeOk(fx, fy)) || can(fx, fy) || (!sh && this.leavingBlocked(u, next, can))) {
            u.x = fx;
            u.y = fy;
            u.blockFails = 0;
          } else if (can(gx, gy)) {
            u.x = gx;
            u.y = gy;
            u.blockFails = 0;
          } else if (sh && can(gx, u.y)) {
            u.x = gx;
            u.blockFails = (u.blockFails || 0) + 0.25;
            if (u.blockFails >= 5) {
              u.path = [];
              u.blockFails = 0;
            }
          } else if (sh && can(u.x, gy)) {
            u.y = gy;
            u.blockFails = (u.blockFails || 0) + 0.25;
            if (u.blockFails >= 5) {
              u.path = [];
              u.blockFails = 0;
            }
          } else if (sh && !sh.stepOk(u, gx, gy) && (u.blockFails = (u.blockFails || 0) + 1) >= 5) {
            u.path = [];
            u.blockFails = 0;
          } else if (this.time >= (u.detourAt || 0) && !this.blocked(u, next) && (u.blockFails = (u.blockFails || 0) + 1) >= 5) {
            u.path = [];
            u.blockFails = 0;
          }
        }
        const from = u.legFrom || u;
        if (d < Math.max(2, u.speed * dt * 1.5) || (next.x - u.x) * (next.x - from.x) + (next.y - u.y) * (next.y - from.y) <= 0)
          u.path.shift();
        if (!u.path.length) u.mv = 0;
        this.setAnim(u, pivot ? (da > 0 ? 'turnL' : 'turnR') : 'move');
        this.moveRate(u);
      } else {
        if (u.walking && u.walkTrans) this.walkEnd(u);
        u.walking = false;
        u.preTurn = null;
        u.stopping = null;
        u.mv = 0;
        this.setAnim(u, this.shooter && this.shooter.gunPose(u) ? 'attack' : 'idle');
        if (u.foot && u.animKind === 'idle' && this.time > (u.fidgetAt ??= this.time + 5 + simRandom() * 15)) {
          u.fidgetAt = this.time + 8 + simRandom() * 16;
          this.oneShot(u, 'IDLE', 'idle', vs => (vs.length > 1 ? vs[1 + Math.floor(simRandom() * (vs.length - 1))] : null));
        }
      }
      u.z = u.scriptZ ?? heightAt(this.terrain, u.x, u.y) + u.lift + u.hoverZ;
      u.holder.position.set(u.x, u.y, u.z);
      u.holder.rotation.z = u.heading + Math.PI / 2;
      this.show(u, dt);
    }
    this.units.length = alive;
  }
}
