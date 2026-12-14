import * as THREE from 'three';
import { db } from '../gamedata.js';
import { loadModel } from '../model.js';
import { heightAt } from './terrain.js';
import { instantRoster, shipsOf } from './instantbattle.js';
import { shipClass } from './campaignbattle.js';
import { LaserBatch } from './laser.js';
import { basisOf } from '../particlesim.js';
import { fireSound } from './weaponswap.js';
import { boltLights } from '../model.js';
import { boltTint } from './extrafx.js';
import { Wrecks, crumple } from './landwreck.js';
import { SkyBattle } from './skybattle.js';

// The war in the sky over a Battlefront battle.
//  - Dogfights: each side's starfighters (from its own space roster, so mods bring their own ships) chase and
//    shoot each other over the battlefield, fall burning when shot down and crash. Purely for the eye: every
//    player's screen flies its own.
//  - Strafing runs: now and then a pair of fighters dives on a cluster of enemy troops, guns tearing a strip of
//    ground. These hurt. The side behind on tickets gets them more often. The host decides them and sends them
//    out, so every screen shows the same run.
//  - Capital ships: each side's largest warship hangs in the sky behind its lines, trading turbolaser fire.
// Distances are world units (a soldier is about 14 units tall); times are seconds of game time.
export const SKY = {
  perSide: 6,
  size: { fighter: 28, bomber: 36, capital: 950 },
  speed: 420,
  turn: 1.15,
  // pitch limits (radians): no steep dives
  pitch: [-0.4, 0.7],
  band: [300, 540],
  // ground avoidance: look this far ahead, pull up under this clearance
  floor: { look: 300, min: 160, pull: 3, dive: -0.35 },
  arena: 0.34,
  hp: { fighter: 4, bomber: 6 },
  fire: { range: 560, cone: 0.22, gap: 0.15, burst: [4, 8], rest: [0.8, 1.8], hit: 0.24, speed: 1500 },
  respawn: [5, 12],
  // seconds between the first fighters launching from each capital ship
  launchGap: 1.6,
  // how far below a capital ship's hull craft launch
  launchDrop: 70,
  // the space battle camera (near, far): bolt widths grow with depth against it, so they match space
  spaceCam: { near: 20, far: 90000 },
  // bolt light on hulls: only bolts within reach of the camera, radius per bolt length (at least min)
  boltLight: { reach: 1800, perLength: 4, min: 40, power: 1.4 },
  // a crashed craft: nose-down (min dive), sunk this share of its size into the ground, burns this long (s, the
  // ground vehicles' wreck time), then sinks away at sinkRate (units/s)
  wreck: { nose: 0.55, sink: 0.35, time: 300, sinkRate: 6 },
  // crater radius left by a crashed craft
  crash: { fighter: 24, bomber: 30 },
  retarget: 2,
  flyBy: { near: 320, each: 6, any: 1.1 },
  strafe: {
    // a foe vehicle counts as this many soldiers when picking what a run goes for
    vehicle: 5, first: [35, 60], every: [45, 75], behind: 0.55, speed: 480, start: -2600, smooth: 220, dive: [-1000, -200], pull: [120, 800], drift: { along: 12, side: 7, up: 6, bank: 0.12, turn: 2.2 }, low: 70, high: 430, window: [-240, 70], gap: 0.06, ahead: 115, spread: 16, kill: 11, foot: 0.4, car: 0.05, crater: 4 },
  // ring radius behind the bases (back) or a share of the fog distance (fogRing), at least `apart` ship radii out;
  // stagger: how far round the ring each ship sits from straight behind its base; speed along the ring (units/s)
  capital: { back: 1400, apart: 1.6, fogRing: 0.45, stagger: 0.32, speed: 7, bob: 25, height: [1500, 2100], fogHeight: [0.4, 0.48], shot: [0.5, 1.3], guns: [2, 4], bolt: 1700, flash: 4 }
};

// Ships in the sky per type (Tweaks, Battlefront mode, "Sky ships per type"): how many fighter squadrons, frigates
// and capital ships each side flies over a land battle. `standard` is the sky as it always was (three squadrons, as
// many frigates as the duels have room for, one capital ship); the sky's own dogfighters before the space battle is
// up scale with it (SKY.perSide at standard). Warships stay within the duels' room, so above standard only the
// fighters grow. 0 is an empty sky: no fighters, no warships and no strafing runs.
export const SKY_SHIPS = { standard: 3, min: 0, max: 8 };

const clampSkyShips = value => {
  const count = Math.round(+value);
  return Number.isFinite(count) ? Math.max(SKY_SHIPS.min, Math.min(SKY_SHIPS.max, count)) : SKY_SHIPS.standard;
};

// A count tuned for the standard sky, for this many ships per type.
export const skyScaled = (count, perType) => Math.round((count * perType) / SKY_SHIPS.standard);

// GALACTIC CONQUEST: a land Battlefront battle in a galactic conquest has no ambient ships in its sky at all,
// whatever the Tweaks setting. Ships over a conquest battle are to come from the space battle over the planet,
// not be made up for the eye. (setup.campaign is set on every galactic battle, on every player's screen.)
export const noSkyShipsInConquest = game => !!game.setup?.campaign;

// How many sky ships of each type every side flies over this battle (see SKY_SHIPS). In multiplayer every screen
// takes the host's value (setup.skyShips, which the host fills in when its battle starts and sends with the
// setup): the strafing runs hurt and the sky battle's wrecks land on the battlefield, so the sky must be the same
// for everyone. Alone it is read live from the Tweaks setting.
export function skyShipsPerType(game) {
  if (noSkyShipsInConquest(game)) return 0;
  const setup = game.setup || {};
  if (setup.skyShips !== undefined) return clampSkyShips(setup.skyShips);
  // a host from before the setting flies the standard sky
  if (setup.shooterNet?.role === 'client') return SKY_SHIPS.standard;
  return clampSkyShips(globalThis.shooterSkyShips ?? SKY_SHIPS.standard);
}

const _v = new THREE.Vector3(),
  _w = new THREE.Vector3(),
  _x = new THREE.Vector3(),
  _m = new THREE.Matrix4(),
  UP = new THREE.Vector3(0, 0, 1);
const rand = (a, b) => a + Math.random() * (b - a);

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A faction's fighters, bombers and biggest regular warship, read from its space roster.
const forces = new Map();
export function airForces(faction) {
  const key = String(faction || '').toUpperCase();
  if (forces.has(key)) return forces.get(key);
  const out = { fighters: [], bombers: [], capital: null };
  try {
    const caps = [],
      seen = new Map(),
      price = new Map(),
      own = t => t.list('Affiliation').some(a => a.toUpperCase() === key),
      root = t => {
        for (let k = 0; k < 8; k++) {
          const up = db.type(t.str('Variant_Of_Existing_Type').trim());
          if (!up || up === t || !up.has('Space_Model_Name')) break;
          t = up;
        }
        return t;
      },
      take = (members, cost) => {
        const each = cost > 0 ? cost / Math.max(1, members.length) : 0;
        for (let m of members) {
          if (!m || !m.has('Space_Model_Name') || isHero(m)) continue;
          // variants (named pilots, escorts, upgrades) fly as the ship they vary
          m = root(m);
          seen.set(m, (seen.get(m) || 0) + 1);
          if (each > 0) price.set(m, Math.min(price.get(m) ?? Infinity, each));
          const c = shipClass(m);
          if (c === 0 && !out.fighters.includes(m)) out.fighters.push(m);
          else if (c === 1 && !out.bombers.includes(m)) out.bombers.push(m);
          else if (c >= 4) caps.push([c === 5 ? 3 : c === 4 ? 2 : 1, cost, m]);
        }
      },
      membersOf = s => (s.has('Squadron_Units') ? s.list('Squadron_Units').map(n => db.type(n)).filter(Boolean) : [s]);
    for (const r of instantRoster(faction, false)) if (!r.hero) for (const s of shipsOf(r.type)) take(membersOf(s), r.cost);
    // the faction's own squadrons too: the rank-and-file fighters are often not buildable in skirmish
    for (const t of db.types.values()) if (t.has('Squadron_Units') && own(t)) take(membersOf(t), t.num('Build_Cost_Credits', 0));
    // craft of the faction itself, not hired or captured ones; cheaper craft fly more often
    for (const k of ['fighters', 'bombers']) {
      const mine = out[k].filter(own);
      if (mine.length) out[k] = mine;
      // how often each flies: how many squadrons carry it, cheaper ones more
      out[k + 'W'] = out[k].map(t => (seen.get(t) || 1) / Math.sqrt((price.get(t) ?? costOf(t)) + 50));
      const order = out[k].map((t, i) => i).sort((a, b) => out[k + 'W'][b] - out[k + 'W'][a]);
      out[k] = order.map(i => out[k][i]);
      out[k + 'W'] = order.map(i => out[k + 'W'][i]);
    }
    caps.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    out.capital = (caps.find(c => own(c[2])) || caps[0])?.[2] || null;
  } catch {}
  forces.set(key, out);
  return out;
}

const isHero = t => /HERO/i.test(t.str('CategoryMask')) || t.bool('Is_Named_Hero');
const costOf = t => t.num('Build_Cost_Credits', 0) || t.num('Tactical_Build_Cost_Multiplayer', 0) || 500;
// One of a list by weight.
const pickCheap = (list, w) => {
  const sum = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum;
  for (let i = 0; i < list.length; i++) if ((r -= w[i]) <= 0) return list[i];
  return list[list.length - 1];
};

// The first laser a ship fires, from its own projectiles or its hardpoints.
function laserOf(t) {
  for (const n of t.list('Projectile_Types')) {
    const P = db.type(n);
    if (P) return P;
  }
  let any = null;
  for (const n of t.list('HardPoints')) {
    const H = db.hardpoint(n) || db.type(n),
      P = H && db.type(H.str('Fire_Projectile_Type'));
    if (P && /turbo/i.test(P.name)) return P;
    any ||= P;
  }
  return any;
}

// An intact ship: the hull's battle-damage parts (blast marks, exposed girders), the shield and the shadow shell
// (a rough hull used only to cast shadows) stay hidden, as in space battles.
function intact(inst) {
  for (const [name, mesh] of inst.meshByName || []) if (/BLAST|GIRDER|SHADOW|COLLISION/i.test(name) || /^SHIELD$/i.test(name)) mesh.visible = false;
  return inst;
}

// The parts a ship's hardpoints bolt onto its hull (turret batteries, shield generators, engine blocks), as space
// battles attach them; without them a hull looks stripped.
function attachParts(inst, type, color) {
  for (const name of type.list('HardPoints')) {
    const h = db.hardpoint(name),
      file = h && h.str('Model_To_Attach'),
      bone = file && inst.bone ? inst.bone(h.str('Attachment_Bone')) : null;
    if (!bone) continue;
    loadModel(file, { teamColor: color })
      .then(a => {
        if (!a || !a.root) return;
        bone.add(intact(a).root);
        bone.updateMatrixWorld(true);
      })
      .catch(() => {});
  }
}

// A ship's engine effects (visible engine proxies, as space battles pick them); a ship with none shows its engine
// glow meshes instead.
export function engineList(inst) {
  const list = (inst.proxies || []).filter(p => /engine/i.test(p.name) && !p.hidden).map(p => ({ proxy: p, sys: null }));
  if (!list.length) for (const [name, m] of inst.meshByName || []) if (/^ENGINE/i.test(name) && m.userData?.hiddenByDefault) m.visible = true;
  return list;
}

// Crumples a crashed hull: the nose pushed in (shorter along its length, a little wider) and its parts bent at
// their bones. Bones are this copy's own, so other ships of the type stay whole.
function particleOf(name) {
  const t = db.type(name);
  return t ? t.str('Land_Model_Name') || t.str('Space_Model_Name') : name;
}

class Craft {
  constructor(sky, side, type, kind, at, F) {
    this.sky = sky;
    this.side = side;
    this.type = type;
    this.kind = kind;
    this.p = at.clone();
    this.F = F.clone().normalize();
    this.U = UP.clone();
    this.bank = 0;
    this.hp = SKY.hp[kind] || 4;
    this.alt = rand(SKY.band[0], SKY.band[1]);
    this.cool = rand(0.5, 2);
    this.burst = 0;
    this.target = null;
    this.lookAt = 0;
    this.flyAt = 0;
    this.falling = false;
    this.fall = null;
    this.smokeAt = 0;
    this.phase = Math.random() * 10;
    this.P = laserOf(type);
    this.v = SKY.speed;
    this.holder = new THREE.Group();
    this.holder.visible = false;
    this.holder.userData.casts = true;
    this.engines = [];
    this.engineAt = 0;
    sky.scene.add(this.holder);
    loadModel(type.str('Space_Model_Name'), { teamColor: sky.colorOf(side, type) })
      .then(inst => {
        if (!inst || this.gone) return;
        this.inst = intact(inst);
        this.holder.add(inst.root);
        attachParts(inst, type, sky.colorOf(side, type));
        this.holder.scale.setScalar((SKY.size[kind] || 22) / Math.max(1, inst.radius || 20));
        this.k = this.holder.scale.x / Math.max(0.05, type.num('Scale_Factor', 1));
        this.engines = engineList(inst);
        this.place();
        this.holder.visible = true;
      })
      .catch(() => {});
  }

  place() {
    const F = this.F,
      U = _w.copy(UP).addScaledVector(F, -F.dot(UP));
    if (U.lengthSq() < 1e-6) U.set(1, 0, 0);
    U.normalize();
    const R = _x.crossVectors(F, U);
    this.U.copy(U)
      .multiplyScalar(Math.cos(this.bank))
      .addScaledVector(R, Math.sin(this.bank));
    // EaW models face -Y with +Z up.
    const X = _v.crossVectors(_x.copy(F).negate(), this.U);
    _m.makeBasis(X, _x, this.U);
    this.holder.quaternion.setFromRotationMatrix(_m);
    this.holder.position.copy(this.p);
    this.holder.updateMatrixWorld(true);
  }

  // Heading and pitch turn separately at limited rates, like an aircraft: a fighter reversing course banks round
  // instead of tipping over through a dive. urgent doubles the pitch rate (pulling up near the ground).
  steer(D, dt, urgent = false) {
    const F = this.F,
      clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
      h = Math.atan2(F.y, F.x),
      p = Math.asin(clamp(F.z, -1, 1)),
      hd = Math.hypot(D.x, D.y) > 1e-4 ? Math.atan2(D.y, D.x) : h,
      pd = Math.asin(clamp(D.z, -1, 1)),
      step = SKY.turn * dt,
      dh = Math.atan2(Math.sin(hd - h), Math.cos(hd - h)),
      nh = h + clamp(dh, -step, step),
      lift = step * (urgent ? 1.6 : 0.8),
      np = clamp(p + clamp(pd - p, -lift, lift), SKY.pitch[0], SKY.pitch[1]);
    F.set(Math.cos(nh) * Math.cos(np), Math.sin(nh) * Math.cos(np), Math.sin(np));
    const want = clamp((-(nh - h) / Math.max(dt, 1e-3)) * 0.9, -1.2, 1.2);
    this.bank += (want - this.bank) * Math.min(1, dt * 3);
  }

  dispose() {
    this.gone = true;
    for (const e of this.engines) e.sys?.release();
    this.holder.parent?.remove(this.holder);
  }
}

export class SkyWar {
  constructor(shooter) {
    this.sh = shooter;
    this.game = shooter.game;
    this.world = shooter.world;
    this.scene = this.game.scene;
    this.on = true;
    this.crafts = [];
    this.runs = [];
    this.caps = [];
    this.bolts = [];
    this.waiting = [];
    this.nextRun = new Map();
    this.flyAt = 0;
    this.zapAt = 0;
    this.time = 0;
    this.beams = new LaserBatch(700, false, true);
    this.kites = new LaserBatch(700, true, true);
    this.scene.add(this.beams.mesh, this.kites.mesh);
    this.looks = new Map();
    this.sides = [];
    const g = this.game;
    for (let s = 0; s < g.factions.length; s++) {
      const f = airForces(g.factions[s]);
      if (f.fighters.length || f.bombers.length || f.capital) this.sides.push({ side: s, ...f });
    }
    this.frame();
    // capital ships first: fighters launch from them, a few at a time
    for (const S of this.sides) if (S.capital) this.capital(S);
    const fighters = this.fightersPerSide();
    for (const S of this.sides) for (let i = 0; i < fighters; i++) this.waiting.push({ S, at: i * SKY.launchGap + Math.random() });
    // the real space battle takes over the sky once it is up (until then, or if it cannot start, the sky's own)
    this.space = new SkyBattle(this);
  }

  // How many of the sky's own dogfighters each side keeps up (until the space battle takes over).
  fightersPerSide() {
    return skyScaled(SKY.perSide, skyShipsPerType(this.game));
  }

  // The Tweaks setting changed mid-battle: a side short of dogfighters sends more in (one that has too many lets
  // the next lost ones go unreplaced, see dogfight).
  topUp(now) {
    if (this.handed) return;
    const want = this.fightersPerSide();
    for (const S of this.sides) {
      if (!S.fighters.length && !S.bombers.length) continue;
      // a falling craft is replaced once it is down (see dogfight)
      let have = this.waiting.filter(entry => entry.S === S).length;
      for (const craft of this.crafts) if (craft.side === S.side) have++;
      for (let i = 0; have < want; i++, have++) this.waiting.push({ S, at: now + i * SKY.launchGap + rand(SKY.respawn[0], SKY.respawn[1]) });
    }
  }

  // The space battle is up: the sky's own dogfighters and capital ships leave it.
  handOver() {
    this.handed = true;
    for (const c of this.crafts) if (!c.falling) c.dispose();
    this.crafts = this.crafts.filter(c => c.falling);
    this.waiting.length = 0;
    for (const c of this.caps) {
      for (const e of c.engines) e.sys?.release();
      c.holder.parent?.remove(c.holder);
    }
    this.caps = [];
  }

  colorOf(side, type) {
    const w = this.world;
    return w.teamColorFor ? w.teamColorFor(side, type) : w.colors?.[side];
  }

  // Where the fight is: between the sides' home bases, and how far out the fighters roam.
  frame() {
    const w = this.world,
      side = (w.n - 1) * 20,
      homes = this.sides.map(S => this.sh.home(S.side)).filter(Boolean);
    this.mapSide = side;
    this.center = homes.length >= 2 ? { x: homes.reduce((a, h) => a + h.x, 0) / homes.length, y: homes.reduce((a, h) => a + h.y, 0) / homes.length } : { x: side / 2, y: side / 2 };
    this.radius = side * SKY.arena;
    this.homes = new Map();
    for (const S of this.sides) {
      const h = this.sh.home(S.side);
      if (h) this.homes.set(S.side, h);
    }
  }

  ground(x, y) {
    const s = this.mapSide;
    return heightAt(this.world.terrain, Math.max(0, Math.min(s, x)), Math.max(0, Math.min(s, y)));
  }

  // The way out from a side's home (away from the fight), for entries, exits and its capital ship.
  outOf(side) {
    const h = this.homes.get(side),
      C = this.center;
    if (!h) {
      const a = (side / Math.max(1, this.sides.length)) * Math.PI * 2;
      return { x: Math.cos(a), y: Math.sin(a), h: { x: C.x + Math.cos(a) * this.radius, y: C.y + Math.sin(a) * this.radius } };
    }
    const dx = h.x - C.x,
      dy = h.y - C.y,
      d = Math.hypot(dx, dy) || 1;
    return { x: dx / d, y: dy / d, h };
  }

  // Where a side's craft come from: under its capital ship's hull, or far out behind its base (in the haze) when
  // it has none.
  launchPoint(side) {
    const sp = this.space?.launchPoint(side);
    if (sp) return sp;
    const cap = this.caps.find(c => c.side === side);
    if (cap) {
      const along = rand(-0.3, 0.3) * cap.r;
      return new THREE.Vector3(cap.p.x + cap.F.x * along, cap.p.y + cap.F.y * along, cap.p.z - (cap.below ?? cap.r * 0.35) - SKY.launchDrop);
    }
    const o = this.outOf(side),
      d = this.radius * 1.6,
      x = o.h.x + o.x * d + rand(-300, 300) * o.y,
      y = o.h.y + o.y * d - rand(-300, 300) * o.x;
    return new THREE.Vector3(x, y, this.ground(o.h.x, o.h.y) + 900);
  }

  // A fighter launches from its side's capital ship and dives toward the battle.
  spawn(S) {
    const fighters = S.fighters.length > 0,
      pool = fighters ? S.fighters : S.bombers;
    if (!pool.length) return;
    const type = pickCheap(pool, fighters ? S.fightersW : S.bombersW),
      kind = S.fighters.includes(type) ? 'fighter' : 'bomber',
      C = this.center,
      at = this.launchPoint(S.side),
      F = new THREE.Vector3(C.x - at.x + rand(-300, 300), C.y - at.y + rand(-300, 300), 0).normalize();
    F.z = SKY.pitch[0];
    F.normalize();
    this.crafts.push(new Craft(this, S.side, type, kind, at, F));
  }

  // The capital ships circle the battle slowly, on opposite sides and staggered, broadside to each other like two
  // battle lines passing; behind the bases and high up, closer and lower on a foggy map so they show in the haze.
  capital(S) {
    const o = this.outOf(S.side),
      C = this.center,
      K = SKY.capital,
      fog = this.game.map?.environment?.fog,
      end = fog && fog.on !== false && fog.end > 0 ? fog.end : 0,
      home = Math.hypot(o.h.x - C.x, o.h.y - C.y),
      R = Math.max(SKY.size.capital * K.apart, end ? Math.min(end * K.fogRing, home + K.back) : home + K.back),
      n = this.caps.length,
      a = Math.atan2(o.y, o.x) + (n % 2 ? K.stagger : -K.stagger),
      z = this.ground(o.h.x, o.h.y) + (end ? end * rand(K.fogHeight[0], K.fogHeight[1]) : rand(K.height[0], K.height[1]));
    const holder = new THREE.Group(),
      cap = { side: S.side, type: S.capital, holder, R, a, z, v: SKY.capital.speed, bank: 0, p: new THREE.Vector3(), F: new THREE.Vector3(), r: SKY.size.capital, at: rand(1, 3), engines: [], P: laserOf(S.capital), bob: Math.random() * 10 };
    this.placeCap(cap, 0);
    holder.visible = false;
    this.scene.add(holder);
    loadModel(S.capital.str('Space_Model_Name'), { teamColor: this.colorOf(S.side, S.capital) })
      .then(inst => {
        if (!inst || this.gone) return;
        holder.add(intact(inst).root);
        attachParts(inst, S.capital, this.colorOf(S.side, S.capital));
        holder.scale.setScalar(SKY.size.capital / Math.max(1, inst.radius || 100));
        cap.k = holder.scale.x / Math.max(0.05, S.capital.num('Scale_Factor', 1));
        cap.engines = engineList(inst);
        cap.instRef = inst;
        // how far the hull reaches below the ship's centre: craft launch from under it
        holder.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(holder);
        if (!box.isEmpty()) cap.below = cap.p.z - box.min.z;
        this.placeCap(cap, 0);
        holder.visible = this.on;
      })
      .catch(() => {});
    this.caps.push(cap);
  }

  placeCap(c, dt) {
    const C = this.center,
      K = SKY.capital;
    c.a += (K.speed / c.R) * dt;
    c.bob += dt;
    c.p.set(C.x + Math.cos(c.a) * c.R, C.y + Math.sin(c.a) * c.R, c.z + Math.sin(c.bob * 0.21) * K.bob);
    c.F.set(-Math.sin(c.a), Math.cos(c.a), 0);
    const H = c.holder,
      X = _v.crossVectors(_x.copy(c.F).negate(), UP).normalize();
    _m.makeBasis(X, _x, _w.crossVectors(X, _x).normalize());
    H.quaternion.setFromRotationMatrix(_m);
    H.position.copy(c.p);
    H.updateMatrixWorld(true);
  }

  look(projectile) {
    if (!projectile) return null;
    let look = this.looks.get(projectile);
    if (!look) {
      const customRender = projectile.num('Projectile_Custom_Render', 0);
      look = {
        laser: LaserBatch.lookOf(projectile),
        long: projectile.num('Projectile_Length', customRender ? 4 : 10),
        wide: projectile.num('Projectile_Width', customRender ? 1 : 3)
      };
      this.looks.set(projectile, look);
    }
    return look;
  }

  // Bolts are the space battles' own: the projectile's length and width, times how much its ship was rescaled.
  bolt(x, y, z, dx, dy, dz, speed, life, P, scale = 1, then = null) {
    const L = this.look(P);
    if (!L) return;
    this.bolts.push({ x, y, z, dx, dy, dz, speed, life, L, P, long: L.long * scale, wide: L.wide * scale, then });
  }

  boom(name, x, y, z, scale = 1) {
    const fx = this.game.fx;
    if (!fx || !name || fx.systems.length > 280) return;
    fx.burst(particleOf(name), x, y, z, scale);
  }

  setOn(on) {
    this.on = on;
    for (const c of this.crafts) c.holder.visible = on && !!c.inst;
    for (const c of this.caps) c.holder.visible = on && c.holder.children.length > 0;
    for (const r of this.runs) for (const c of r.crafts) c.holder.visible = on && !!c.inst;
    this.beams.mesh.visible = this.kites.mesh.visible = on;
  }

  // ---- the frame ----
  step(dt, camera) {
    if (!(dt > 0)) return;
    this.time += dt;
    this.cam = camera?.position;
    if (this.space?.ready && !this.handed) this.handOver();
    this.space?.step(dt);
    if (this.on) {
      this.dogfight(dt);
      this.stepCaps(dt);
    }
    this.stepRuns(dt);
    this.stepWrecks(dt);
    if (!this.sh.netClient) this.planRuns();
    this.stepBolts(dt);
    this.draw(camera);
  }

  dogfight(dt) {
    const now = this.time,
      C = this.center,
      live = this.crafts;
    for (let i = live.length - 1; i >= 0; i--) {
      const c = live[i];
      if (c.falling) {
        this.crash(c, dt);
        if (c.gone || c.wrecked) {
          live.splice(i, 1);
          const S = this.sides.find(s => s.side === c.side);
          if (S) this.waiting.push({ S, at: now + rand(SKY.respawn[0], SKY.respawn[1]) });
        }
        continue;
      }
      if (now >= c.lookAt) {
        c.lookAt = now + SKY.retarget + Math.random();
        let best = null,
          bd = Infinity;
        for (const e of live) {
          if (e.side === c.side || e.falling || this.world.ally?.(e.side, c.side)) continue;
          const d = e.p.distanceToSquared(c.p);
          if (d < bd) {
            bd = d;
            best = e;
          }
        }
        c.target = best;
      }
      const t = c.target && !c.target.falling && !c.target.gone ? c.target : null;
      const D = _v;
      if (t) {
        const lead = c.p.distanceTo(t.p) / SKY.fire.speed;
        D.copy(t.p).addScaledVector(t.F, SKY.speed * lead).sub(c.p).normalize();
      } else {
        D.set(-(c.p.y - C.y), c.p.x - C.x, 0).normalize();
      }
      // a fighter with an enemy on its tail jinks
      for (const e of live)
        if (e.target === c && !e.falling && e.p.distanceToSquared(c.p) < 350 * 350) {
          const s = Math.sin(now * 2.3 + c.phase);
          D.x += -c.F.y * s * 0.9;
          D.y += c.F.x * s * 0.9;
          D.z += Math.cos(now * 1.7 + c.phase) * 0.4;
          break;
        }
      const off = Math.hypot(c.p.x - C.x, c.p.y - C.y);
      if (off > this.radius) {
        const k = Math.min(1.5, (off - this.radius) / 300);
        D.x += ((C.x - c.p.x) / off) * k;
        D.y += ((C.y - c.p.y) / off) * k;
      }
      // hold the altitude band, and pull up hard when the ground ahead (a hill, a mesa) comes too close
      const g = this.ground(c.p.x, c.p.y),
        ahead = Math.max(g, this.ground(c.p.x + c.F.x * SKY.floor.look, c.p.y + c.F.y * SKY.floor.look)),
        clear = c.p.z - ahead;
      D.z += Math.max(-0.6, Math.min(0.6, (g + c.alt - c.p.z) / 200));
      D.normalize();
      // no steep dives, and the pull-up starts higher the faster the fighter is sinking (a pull-out takes room)
      if (D.z < SKY.floor.dive) {
        // cap the dive angle, keeping the heading (or the current one when the target is straight below)
        let hx = D.x,
          hy = D.y,
          h = Math.hypot(hx, hy);
        if (h < 1e-3) {
          hx = c.F.x;
          hy = c.F.y;
          h = Math.hypot(hx, hy) || 1;
        }
        const k = Math.sqrt(1 - SKY.floor.dive * SKY.floor.dive) / h;
        D.set(hx * k, hy * k, SKY.floor.dive);
      }
      const need = SKY.floor.min + Math.max(0, -c.F.z) * (SKY.speed / SKY.turn),
        low = clear < need;
      if (low) {
        D.z += SKY.floor.pull * (1 - Math.max(0, clear) / need);
        D.normalize();
      }
      c.steer(D, dt, low);
      c.p.addScaledVector(c.F, SKY.speed * dt);
      // a fighter that still meets the ground crashes there
      if (c.p.z < this.ground(c.p.x, c.p.y) + 4) {
        c.hp = 1;
        this.hit(c);
        c.fall.v.set(0, 0, -1);
      }
      c.place();
      this.engines(c, c.holder, c.F);
      this.guns(c, t, dt);
      this.flyBy(c);
    }
    this.topUp(now);
    const want = this.fightersPerSide();
    for (let i = this.waiting.length - 1; i >= 0; i--)
      if (now >= this.waiting[i].at) {
        const S = this.waiting[i].S;
        this.waiting.splice(i, 1);
        if (live.filter(craft => craft.side === S.side && !craft.falling).length < want) this.spawn(S);
      }
  }

  guns(c, t, dt) {
    c.cool -= dt;
    if (!t || c.cool > 0 || !c.P) return;
    const rel = _w.copy(t.p).sub(c.p),
      d = rel.length();
    if (d > SKY.fire.range || c.F.dot(rel.divideScalar(d || 1)) < Math.cos(SKY.fire.cone)) return;
    if (c.burst <= 0) c.burst = Math.round(rand(SKY.fire.burst[0], SKY.fire.burst[1]));
    c.burst--;
    c.cool = c.burst > 0 ? SKY.fire.gap : rand(SKY.fire.rest[0], SKY.fire.rest[1]);
    const R = _x.crossVectors(c.F, c.U).normalize(),
      hit = Math.random() < SKY.fire.hit * (1 - (d / SKY.fire.range) * 0.5),
      life = hit ? d / SKY.fire.speed : 0.8;
    for (const k of [-1, 1]) {
      const x = c.p.x + R.x * k * 2.5,
        y = c.p.y + R.y * k * 2.5,
        z = c.p.z + R.z * k * 2.5;
      this.bolt(x, y, z, c.F.x, c.F.y, c.F.z, SKY.fire.speed, life, c.P, c.k || 1, k > 0 && hit ? () => this.hit(t) : null);
    }
    this.zap(c);
  }

  hit(t) {
    if (t.falling || t.gone) return;
    this.boom(t.type.list('Death_Explosions')[0], t.p.x, t.p.y, t.p.z, 0.35);
    if (--t.hp > 0) return;
    t.falling = true;
    t.fall = { v: t.F.clone().multiplyScalar(SKY.speed * 0.75), spin: rand(2, 5) * (Math.random() < 0.5 ? -1 : 1) };
    this.boom(t.type.list('Death_Explosions')[0], t.p.x, t.p.y, t.p.z, 1);
    for (const e of t.engines) e.sys?.release();
    t.engines = [];
  }

  crash(c, dt) {
    const f = c.fall;
    f.v.z -= 160 * dt;
    c.p.addScaledVector(f.v, dt);
    c.bank += f.spin * dt;
    if (f.v.lengthSq() > 1) c.F.copy(f.v).normalize();
    c.place();
    if (this.time >= c.smokeAt) {
      c.smokeAt = this.time + 0.14;
      this.boom(c.type.list('Death_Explosions')[0], c.p.x, c.p.y, c.p.z, 0.3);
    }
    const g = this.ground(c.p.x, c.p.y);
    if (c.p.z > g + 2) return;
    const name = c.type.list('Death_Explosions')[0];
    this.boom(name, c.p.x, c.p.y, g + 2, 1.6);
    const snd = c.type.str('Death_SFXEvent_Start_Die') || c.type.str('SFXEvent_Die');
    if (snd) this.game.audio?.play(snd, c.p.x, c.p.y);
    if (!this.game.shooterNet) this.sh.digCrater(c.p.x, c.p.y, SKY.crash[c.kind] || SKY.crash.fighter, (SKY.crash[c.kind] || SKY.crash.fighter) * 0.28);
    this.sh.stirMusic?.(0.12, c.p.x, c.p.y);
    this.wreck(c);
  }

  // A crashed craft stays: nose down in the crater, crumpled, burning and smoking like a ground vehicle wreck, then
  // sinks away.
  wreck(c) {
    // off the map there is no ground to lie on
    if (c.p.x < 0 || c.p.y < 0 || c.p.x > this.mapSide || c.p.y > this.mapSide) {
      c.dispose();
      return;
    }
    const W = SKY.wreck,
      g = this.ground(c.p.x, c.p.y),
      r = SKY.size[c.kind] || SKY.size.fighter;
    c.wrecked = true;
    c.F.set(c.F.x, c.F.y, Math.min(c.F.z, -W.nose)).normalize();
    c.p.z = g - r * W.sink;
    c.bank += rand(-0.6, 0.6);
    c.place();
    if (c.inst) crumple(c.inst);
    this.sh.addWreckFx?.(c.p.x, c.p.y, g + Math.max(4, r * 0.3), c);
    // solid: soldiers walk around it and it stops shots
    (this.sh.wreckBodies ||= new Wrecks(this.sh)).settled(c);
    (this.wrecks ||= []).push({ c, until: this.time + W.time, sink: g - r * 1.2 });
  }

  stepWrecks(dt) {
    const list = this.wrecks || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const k = list[i];
      if (this.time < k.until) continue;
      // after the fire: down into the ground over a few seconds
      k.c.p.z -= dt * SKY.wreck.sinkRate;
      k.c.place();
      if (k.c.p.z < k.sink) {
        k.c.dispose();
        list.splice(i, 1);
      }
    }
  }

  flyBy(c) {
    const cam = this.cam;
    if (!cam || this.time < this.flyAt || this.time < c.flyAt) return;
    if (c.p.distanceToSquared(cam) > SKY.flyBy.near * SKY.flyBy.near) return;
    const snd = c.type.str('SFXEvent_Ambient_Moving');
    if (!snd) return;
    c.flyAt = this.time + SKY.flyBy.each;
    this.flyAt = this.time + SKY.flyBy.any;
    this.game.audio?.play(snd, c.p.x, c.p.y);
  }

  zap(c) {
    const cam = this.cam;
    if (!cam || this.time < this.zapAt || c.p.distanceToSquared(cam) > 500 * 500) return;
    this.zapAt = this.time + 0.25;
    const snd = fireSound(c.type, c.P);
    if (snd) this.game.audio?.play(snd, c.p.x, c.p.y);
  }

  // Engines as space battles show them: each engine effect starts once on its bone, turns with the ship and
  // carries its speed, so the exhaust streams out behind.
  engines(c, holder, F) {
    const fx = this.game.fx;
    if (!fx || !c.engines.length) return;
    for (const e of c.engines) {
      if (e.sys || fx.state(e.proxy.name) !== 'ready' || fx.systems.length > 260) continue;
      const bone = e.proxy.bone,
        at = new THREE.Vector3(),
        inst = c.inst || c.instRef;
      bone.updateWorldMatrix(true, false);
      const rel = inst ? _m.copy(inst.root.matrixWorld).invert().multiply(bone.matrixWorld) : bone.matrixWorld;
      e.sys = fx.spawn(
        e.proxy.name,
        f => {
          bone.getWorldPosition(at);
          const v = c.v || 0;
          f.x = at.x;
          f.y = at.y;
          f.z = at.z;
          f.rot = Math.atan2(c.F.y, c.F.x) + Math.PI / 2;
          f.roll = c.bank || 0;
          f.scale = 1;
          f.vx = c.F.x * v;
          f.vy = c.F.y * v;
          f.vz = c.F.z * v;
          return holder.visible !== false && !c.gone && !c.falling && !c.wrecked;
        },
        { scale: holder.scale.x, basis: basisOf(rel.elements) }
      );
    }
  }

  // Turbolaser volleys from the side facing the enemy ship into its hull, with flashes where they land.
  stepCaps(dt) {
    const K = SKY.capital;
    for (const c of this.caps) {
      this.placeCap(c, dt);
      if (!c.holder.children.length) continue;
      this.engines(c, c.holder, c.F);
      if ((c.at -= dt) > 0) continue;
      c.at = rand(K.shot[0], K.shot[1]);
      const foe = this.caps.find(o => o !== c && o.holder.children.length && !this.world.ally?.(o.side, c.side)),
        P = c.P || foe?.P;
      if (!foe || !P) continue;
      const tx = foe.p.x - c.p.x,
        ty = foe.p.y - c.p.y,
        d0 = Math.hypot(tx, ty) || 1,
        boom = P.str('Projectile_Object_Detonation_Particle') || foe.type.list('Death_Explosions')[0];
      for (let k = Math.round(rand(K.guns[0], K.guns[1])); k > 0; k--) {
        const along = rand(-0.55, 0.55) * c.r,
          fx = c.p.x + c.F.x * along + (tx / d0) * c.r * 0.18,
          fy = c.p.y + c.F.y * along + (ty / d0) * c.r * 0.18,
          fz = c.p.z + rand(-0.02, 0.1) * c.r,
          hit = rand(-0.5, 0.5) * foe.r,
          hx = foe.p.x + foe.F.x * hit - (tx / d0) * foe.r * 0.12,
          hy = foe.p.y + foe.F.y * hit - (ty / d0) * foe.r * 0.12,
          hz = foe.p.z + rand(-0.04, 0.08) * foe.r,
          d = Math.hypot(hx - fx, hy - fy, hz - fz) || 1,
          dx = (hx - fx) / d,
          dy = (hy - fy) / d,
          dz = (hz - fz) / d,
          late = rand(0, 0.35);
        this.bolt(fx - dx * K.bolt * late, fy - dy * K.bolt * late, fz - dz * K.bolt * late, dx, dy, dz, K.bolt, d / K.bolt + late, P, c.k || 1, () => this.boom(boom, hx, hy, hz, K.flash));
      }
    }
  }

  stepBolts(dt) {
    const B = this.bolts;
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i];
      const s = Math.min(dt, b.life) * b.speed;
      b.x += b.dx * s;
      b.y += b.dy * s;
      b.z += b.dz * s;
      if ((b.life -= dt) > 0) continue;
      if (b.then) b.then();
      B.splice(i, 1);
    }
  }

  draw(camera) {
    const beams = this.beams,
      kites = this.kites;
    beams.begin();
    kites.begin();
    if (this.on && camera) {
      // the space battle camera's depth range, so bolts keep the width they have in space
      const span = 1 / (SKY.spaceCam.far - SKY.spaceCam.near),
        C = db.constants;
      for (const [M, k] of [
        [beams, 'Laser_Beam_Z_Scale_Factor'],
        [kites, 'Laser_Kite_Z_Scale_Factor']
      ]) {
        const u = M.mesh.material.uniforms;
        u.depthSpan.value.set(span, SKY.spaceCam.near * span);
        u.zScale.value = C.num(k, k.includes('Beam') ? 8 : 1.2);
      }
      for (const b of this.bolts) (b.L.laser.kite ? kites : beams).add(b.x, b.y, b.z, b.dx, b.dy, b.dz, b.long, b.wide, b.L.laser);
      const spaceBolts = (this.spaceBolts ||= []);
      spaceBolts.length = 0;
      this.space?.drawBolts(beams, kites, camera.position, spaceBolts);
      this.light(camera.position);
    }
    beams.end();
    kites.end();
  }

  // The bolts nearest the camera light up the hulls (and soldiers) they pass, as in space: they take the free bolt
  // light slots after the ground battle's own (8 of 16).
  light(eye) {
    const B = this.spaceBolts && this.spaceBolts.length ? this.bolts.concat(this.spaceBolts) : this.bolts,
      A = boltLights.boltAt.value,
      Tn = boltLights.boltTint.value,
      L = SKY.boltLight;
    let n = boltLights.boltN.value;
    if (n >= A.length || !B.length) return;
    const near = [];
    for (const b of B) {
      const d = (b.x - eye.x) ** 2 + (b.y - eye.y) ** 2 + (b.z - eye.z) ** 2;
      if (d < L.reach * L.reach) near.push([d, b]);
    }
    near.sort((a, c) => a[0] - c[0]);
    for (const [, b] of near) {
      if (n >= A.length) break;
      const t = boltTint(b.P, b.L.laser.r, b.L.laser.g, b.L.laser.b);
      A[n].set(b.x, b.y, b.z, Math.max(L.min, b.long * L.perLength));
      Tn[n++].set(t[0], t[1], t[2], L.power);
    }
    boltLights.boltN.value = n;
  }

  // ---- strafing runs ----
  planRuns() {
    const w = this.world,
      sh = this.sh;
    // an empty sky (Tweaks set to 0 mid-battle) sends no runs either
    if (!this.on || sh.ended || skyShipsPerType(this.game) === 0) return;
    for (const S of this.sides) {
      const type = S.fighters[0] || S.bombers[0];
      if (!type || !laserOf(type)) continue;
      if (!this.nextRun.has(S.side)) {
        this.nextRun.set(S.side, w.time + rand(SKY.strafe.first[0], SKY.strafe.first[1]));
        continue;
      }
      if (w.time < this.nextRun.get(S.side)) continue;
      const T = sh.tickets,
        mine = T ? T[S.side] : 0,
        theirs = T ? Math.max(...T.filter((_, i) => i !== S.side && !w.ally?.(i, S.side))) : 0,
        behind = T && mine < theirs * 0.9;
      this.nextRun.set(S.side, w.time + rand(SKY.strafe.every[0], SKY.strafe.every[1]) * (behind ? SKY.strafe.behind : 1));
      const target = this.pickTarget(S.side);
      if (!target) continue;
      const o = this.outOf(S.side);
      let dx = target.x - o.h.x,
        dy = target.y - o.h.y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      const ev = [S.side, type.name, (Math.random() * 1e9) | 0, Math.round(target.x), Math.round(target.y), +dx.toFixed(4), +dy.toFixed(4)];
      this.startRun(ev, true);
      this.game.shooterNet?.air?.(ev);
    }
  }

  pickTarget(side) {
    const w = this.world,
      foes = w.units.filter(u => !u.dead && !u.inside && !u.flies && !u.structure && u.side >= 0 && u.side !== w.wild && !u.squad?.native && u.speed > 0 && !w.ally(u.side, side));
    const V = SKY.strafe.vehicle,
      car = o => !o.foot && o.kind !== 'INFANTRY';
    // vehicles first: every vehicle is tried, then soldiers by chance
    const cars = foes.filter(car),
      tries = [...cars.slice(0, 24)];
    for (let k = 0; k < 12 && foes.length; k++) tries.push(foes[Math.floor(Math.random() * foes.length)]);
    let best = null,
      bs = 1.5;
    for (const u of tries) {
      let s = 0;
      for (const o of w.units) {
        if (o.dead || o.inside || o.flies || o.side < 0 || Math.abs(o.x - u.x) > 70 || Math.abs(o.y - u.y) > 70) continue;
        if (Math.hypot(o.x - u.x, o.y - u.y) > 70) continue;
        s += w.ally(o.side, side) ? -3 : car(o) ? V : 1;
      }
      if (s > bs) {
        bs = s;
        best = u;
      }
    }
    return best;
  }

  // ev: [side, type, seed, target x, target y, dir x, dir y]; the same on every screen.
  startRun(ev, host = false) {
    const [side, name, seed, tx, ty, dx, dy] = ev,
      type = db.type(name);
    if (!type) return;
    const kind = shipClass(type) === 1 ? 'bomber' : 'fighter',
      run = { side, type, P: laserOf(type), host, rng: seeded(seed), tx, ty, dx, dy, s: SKY.strafe.start, crafts: [], fireAt: [0, 0], hits: 0, warned: false };
    // One flight path for the pair: the highest ground under both lanes, smoothed along the run, so they hold
    // formation and never dip into a hill; the run starts up at the side's capital ship height.
    const S = SKY.strafe,
      step = 40,
      n = Math.ceil((1400 - S.start) / step) + 1,
      floor = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = S.start + i * step;
      let g = -Infinity;
      for (const lat of [-40, 0, 40]) g = Math.max(g, this.ground(tx + dx * s - dy * lat, ty + dy * s + dx * lat));
      floor[i] = g;
    }
    const k = Math.round(S.smooth / step);
    run.floor = floor.map((_, i) => {
      let m = -Infinity;
      for (let j = Math.max(0, i - k); j <= Math.min(n - 1, i + k); j++) m = Math.max(m, floor[j]);
      return m;
    });
    run.step = step;
    const cap = this.caps.find(c => c.side === side),
      from = this.space?.launchPoint(side);
    run.top = from ? from.z : cap ? cap.p.z : this.ground(tx, ty) + 900;
    for (const lat of [-34, 34]) {
      const c = new Craft(this, side, type, kind, new THREE.Vector3(tx, ty, 0), new THREE.Vector3(dx, dy, 0));
      c.lat = lat;
      c.v = SKY.strafe.speed;
      run.crafts.push(c);
    }
    this.runs.push(run);
    const sh = this.sh,
      b = sh.body || sh.fellAt;
    if (b && Math.hypot(b.x - tx, b.y - ty) < 700) {
      const ours = this.world.ally(side, sh.me);
      sh.announce?.(ours ? 'Air support inbound' : 'Enemy fighters inbound', ours ? 'good' : 'bad');
    }
    const snd = type.str('SFXEvent_Ambient_Moving');
    if (snd) this.game.audio?.play(snd, tx - dx * 400, ty - dy * 400);
  }

  // Height of a strafing run above its floor at s along the run (the target is at 0).
  heightOn(s, r) {
    const S = SKY.strafe;
    if (s < -1300 && r) {
      const k = (s - S.start) / (-1300 - S.start);
      return (r.top - this.floorAt(r, s)) * (1 - k) + S.high * k;
    }
    // an eased dive onto the target and an eased pull-out, long enough to carry some weight
    const ease = t => t * t * (3 - 2 * t),
      [d0, d1] = S.dive,
      [p0, p1] = S.pull;
    if (s < d0) return S.high;
    if (s < d1) return S.high + (S.low - S.high) * ease((s - d0) / (d1 - d0));
    if (s < p0) return S.low;
    return S.low + (S.high - S.low) * ease(Math.min(1, (s - p0) / (p1 - p0)));
  }

  floorAt(r, s) {
    const f = (s - SKY.strafe.start) / r.step,
      i = Math.max(0, Math.min(r.floor.length - 2, Math.floor(f))),
      t = Math.max(0, Math.min(1, f - i));
    return r.floor[i] * (1 - t) + r.floor[i + 1] * t;
  }

  stepRuns(dt) {
    const S = SKY.strafe;
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const r = this.runs[i];
      r.s += S.speed * dt;
      const done = r.s > 1300,
        s = r.s,
        z = this.floorAt(r, s) + this.heightOn(s, r),
        z2 = this.floorAt(r, s + 30) + this.heightOn(s + 30, r);
      r.crafts.forEach((c, k) => {
        // the pair flies the same line side by side, each with its own slow drift and the wingman a little behind;
        // the nose turns toward the path with some lag, so dives and pull-outs carry weight
        const J = (c.jit ||= { a: Math.random() * 10, b: Math.random() * 10, back: k ? rand(30, 60) : 0 }),
          T = this.time,
          D = SKY.strafe.drift,
          sa = s - J.back + Math.sin(T * 0.6 + J.a) * D.along,
          lat = c.lat + Math.sin(T * 0.7 + J.a) * D.side,
          x = r.tx + r.dx * sa - r.dy * lat,
          y = r.ty + r.dy * sa + r.dx * lat,
          zc = (k ? this.floorAt(r, sa) + this.heightOn(sa, r) : z) + Math.sin(T * 0.9 + J.b) * D.up;
        c.p.set(x, y, zc);
        _w.set(r.dx * 30, r.dy * 30, (k ? this.floorAt(r, sa + 30) + this.heightOn(sa + 30, r) : z2) - (k ? zc - Math.sin(T * 0.9 + J.b) * D.up : z)).normalize();
        if (!c.runF) c.runF = _w.clone();
        c.runF.lerp(_w, Math.min(1, dt * D.turn)).normalize();
        c.F.copy(c.runF);
        c.bank = Math.cos(T * 0.7 + J.a) * D.bank;
        c.place();
        c.holder.visible = this.on && !!c.inst;
        this.engines(c, c.holder, c.F);
        this.flyBy(c);
        if (s < S.window[0] || s > S.window[1]) return;
        r.fireAt[k] -= dt;
        while (r.fireAt[k] <= 0) {
          r.fireAt[k] += S.gap;
          this.strafeShot(r, c);
        }
      });
      if (done) {
        for (const c of r.crafts) c.dispose();
        this.runs.splice(i, 1);
      }
    }
  }

  strafeShot(r, c) {
    const S = SKY.strafe,
      jit = (r.rng() * 2 - 1) * S.spread,
      along = S.ahead + (r.rng() * 2 - 1) * 25,
      gx = c.p.x + r.dx * along - r.dy * jit,
      gy = c.p.y + r.dy * along + r.dx * jit,
      gz = this.ground(gx, gy),
      d = Math.hypot(gx - c.p.x, gy - c.p.y, gz - c.p.z) || 1,
      speed = 1400,
      P = r.P;
    if (!P) return;
    this.bolt(c.p.x, c.p.y, c.p.z, (gx - c.p.x) / d, (gy - c.p.y) / d, (gz - c.p.z) / d, speed, d / speed, P, c.k || 1, () => this.strafeHit(r, gx, gy, gz));
    this.zap(c);
  }

  strafeHit(r, x, y, z) {
    const P = r.P,
      w = this.world,
      sh = this.sh;
    this.boom(P.str('Projectile_Ground_Detonation_Particle') || P.str('Projectile_Object_Detonation_Particle'), x, y, z + 1, 1.3);
    const near = sh.body || sh.fellAt;
    if (near && Math.hypot(near.x - x, near.y - y) < 500) sh.stirMusic?.(0.06, x, y);
    if (!r.host) return;
    r.hits++;
    if (r.hits % SKY.strafe.crater === 0) sh.digCrater(x, y, 7, 1.4);
    const name = r.type.str('Text_ID') ? db.t(r.type.str('Text_ID')) || r.type.name : r.type.name;
    for (const u of w.units.slice()) {
      if (u.dead || u.inside || u.flies || u.structure || u.side < 0 || w.ally(u.side, r.side)) continue;
      if (Math.abs(u.x - x) > SKY.strafe.kill || Math.abs(u.y - y) > SKY.strafe.kill || Math.hypot(u.x - x, u.y - y) > SKY.strafe.kill) continue;
      sh.lastStrike = { t: w.time, blast: { x, y, z, r: 16 } };
      sh.airHurt(u, u.maxHealth * (u.foot ? SKY.strafe.foot : SKY.strafe.car), r.side, name, P);
    }
  }

  dispose() {
    this.gone = true;
    this.space?.dispose();
    for (const c of this.crafts) c.dispose();
    for (const k of this.wrecks || []) k.c.dispose();
    for (const r of this.runs) for (const c of r.crafts) c.dispose();
    for (const c of this.caps) {
      for (const e of c.engines) e.sys?.release();
      c.holder.parent?.remove(c.holder);
    }
    this.beams.mesh.parent?.remove(this.beams.mesh);
    this.kites.mesh.parent?.remove(this.kites.mesh);
    this.crafts = [];
    this.runs = [];
    this.caps = [];
    this.bolts = [];
  }
}
