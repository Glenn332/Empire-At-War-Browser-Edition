import * as THREE from 'three';
import { db } from '../gamedata.js';
import { loadMap, skirmishMaps } from '../ted.js';
import { preloadModels } from '../model.js';
import { World, Team, Player, modelsForType } from './sim.js';
import { simRandomState, setSimRandomState, seedSim } from './simrandom.js';
import { orderMove } from './orders.js';
import { loadPrioritySets } from './priorities.js';
import { instantRoster, shipsOf } from './instantbattle.js';
import { shipClass } from './campaignbattle.js';
import { LaserBatch } from './laser.js';
import { airForces, engineList } from './skywar.js';
import { heightAt } from './terrain.js';
import { crumple, Wrecks } from './landwreck.js';

// The space battle over a Battlefront battle, fought by the space game's own rules: a space World (the one the
// space battles run) with each side's capital ship, frigates and squadrons from its own roster, given attack-move
// orders against each other. Its ships, hardpoints, fighters and projectiles are the space battle's; the World's
// scene is a group laid over the battlefield (SPACE.height up, side 0's fleet over side 0's base). A ship that dies
// falls out of the sky (on the map, a fighter leaves a burning wreck and a big ship a crater it sinks into); a
// lost capital ship or frigate is replaced by one jumping in from hyperspace, and lost squadrons are flown in
// again. Every screen runs its own: it is for the eye, and its random numbers are kept apart from the ground
// battle's.
export const SPACE = {
  map: '_MP_SPACE_ATRAVIS_MADNESS.TED',
  // world units per space unit, and the battle plane's height over the ground (on a foggy map: shares of the fog
  // distance, so the ships show in the haze)
  scale: 1,
  height: 1500,
  fogHeight: 0.4,
  fogScale: 0.5,
  // the fleets' half width, in space units
  span: 1800,
  tick: 1 / 30,
  maxSteps: 3,
  fleet: { capitals: 1, frigates: 2, fighters: 2, bombers: 1 },
  // where each kind starts (space units back from the middle) and how far the line spreads across
  lines: { capital: 1700, frigate: 1350, squad: 1100 },
  across: 900,
  // seconds before a lost ship jumps back in, and between fresh orders
  refill: [8, 16],
  orders: 8,
  // fighters this close to the camera show their engine effects
  engineNear: 1200,
  fall: { gravity: 60, fighterGravity: 170, smallR: 60, smoke: 0.3, burn: 45, sink: 3, crater: 0.06, craterMax: 140 }
};

const rand = (a, b) => a + Math.random() * (b - a);
const _v = new THREE.Vector3(),
  _m = new THREE.Matrix4();

const isHero = t => /HERO/i.test(t.str('CategoryMask')) || t.bool('Is_Named_Hero') || !!t.str('Unique_Space_Unit');

// A faction's fleet for the sky: its biggest regular warship, its frigates and corvettes, and fighter and bomber
// squadrons, cheapest first (what it fields most).
const fleets = new Map();
export function skyFleet(faction) {
  const key = String(faction || '').toUpperCase();
  if (fleets.has(key)) return fleets.get(key);
  const out = { capitals: [], frigates: [], fighters: [], bombers: [] };
  try {
    const own = t => t.list('Affiliation').some(a => a.toUpperCase() === key),
      seen = new Set(),
      add = (t, cost) => {
        if (!t || seen.has(t) || isHero(t)) return;
        seen.add(t);
        const c = shipClass(t);
        if (t.has('Squadron_Units')) {
          if (c === 0) out.fighters.push([cost, t]);
          else if (c === 1) out.bombers.push([cost, t]);
          return;
        }
        if (!t.has('Space_Model_Name')) return;
        if (c >= 5) out.capitals.push([cost, t]);
        else if (c === 4 || c === 3) out.frigates.push([cost, t]);
      };
    for (const r of instantRoster(faction, false)) if (!r.hero) for (const s of shipsOf(r.type)) add(s, r.cost || s.num('Build_Cost_Credits', 0));
    // the faction's own squadrons too: the rank-and-file fighters are often not buildable in skirmish
    for (const t of db.types.values()) if (t.has('Squadron_Units') && own(t)) add(t, t.num('Build_Cost_Credits', 0));
    // its own ships: affiliated to it, and not a hired variant of another faction's ship
    const root = t => {
        for (let k = 0; k < 8; k++) {
          const up = db.type(t.str('Variant_Of_Existing_Type').trim());
          if (!up || up === t) break;
          t = up;
        }
        return t;
      },
      member = t => db.type(t.list('Squadron_Units')[0]) || t,
      // a variant counts when the ship it varies is first of all this faction's (a hired pirate frigate varies
      // one that is the pirates' first)
      first = t => String(t.list('Affiliation')[0] || '').toUpperCase(),
      mine1 = m => own(m) && (root(m) === m || !root(m).list('Affiliation').length || first(root(m)) === key),
      mine = t => mine1(t) && (!t.has('Squadron_Units') || mine1(member(t)));
    // squadrons in the order the faction flies their craft most (airForces), frigates before corvettes
    const air = airForces(faction),
      rank = (list, t) => {
        const i = list.indexOf(root(member(t)));
        return i < 0 ? (list.indexOf(member(t)) < 0 ? 99 : list.indexOf(member(t))) : i;
      };
    for (const k of Object.keys(out)) {
      const keep = out[k].filter(([, t]) => mine(t)),
        list = keep.length ? keep : out[k];
      if (k === 'capitals') list.sort((a, b) => b[0] - a[0]);
      else if (k === 'fighters') list.sort((a, b) => rank(air.fighters, a[1]) - rank(air.fighters, b[1]) || a[0] - b[0]);
      else if (k === 'bombers') list.sort((a, b) => rank(air.bombers, a[1]) - rank(air.bombers, b[1]) || a[0] - b[0]);
      else {
        // a mix each match: the frigates shuffled, corvettes after them
        for (const e of list) e.push(Math.random());
        list.sort((a, b) => (shipClass(b[1]) === 4) - (shipClass(a[1]) === 4) || a[2] - b[2]);
      }
      out[k] = list.map(e => e[1]);
    }
  } catch {}
  fleets.set(key, out);
  return out;
}

export class SkyBattle {
  constructor(sky) {
    this.sky = sky;
    this.game = sky.game;
    this.ready = false;
    this.failed = false;
    this.acc = 0;
    this.orderAt = 0;
    this.lost = [];
    this.fallers = [];
    this.wrecks = [];
    this.near = [];
    this.outer = new THREE.Group();
    this.inner = new THREE.Group();
    this.outer.add(this.inner);
    this.outer.visible = false;
    sky.scene.add(this.outer);
    this.start().catch(err => {
      this.failed = true;
      console.warn('sky battle: the space battle could not start, the sky keeps its own fight', err);
    });
  }

  async start() {
    const sky = this.sky,
      sides = sky.sides.slice(0, 2);
    if (sides.length < 2) throw new Error('needs two sides');
    // any two-player space map does (its bounds and obstacles are all the World needs): the usual one, else the
    // first the install (or mod) lists
    let map = await loadMap(SPACE.map, { teams: 2 }).catch(() => null);
    if (!map) {
      const list = (await skirmishMaps().catch(() => null))?.space || [];
      for (const name of list) if ((map = await loadMap(name, { teams: 2 }).catch(() => null))) break;
    }
    if (!map) throw new Error('no space map');
    await loadPrioritySets().catch(() => null);
    // turrets turn as the space view turns them
    this.aimer = (await import('./render.js').catch(() => null))?.Renderer?.prototype.aimTurrets || null;
    const plan = sides.map(S => {
      const F = skyFleet(this.game.factions[S.side]),
        N = SPACE.fleet;
      return {
        S,
        F,
        ships: [...F.capitals.slice(0, N.capitals), ...F.frigates.slice(0, N.frigates)],
        squads: [...F.fighters.slice(0, 1).flatMap(t => Array(N.fighters).fill(t)), ...F.bombers.slice(0, 1).flatMap(t => Array(N.bombers).fill(t))]
      };
    });
    if (plan.some(p => !p.ships.length)) throw new Error('a side has no warships');
    const names = new Set(),
      types = new Set();
    for (const p of plan) for (const t of [...p.ships, ...p.squads]) modelsForType(t, null, names, types);
    await preloadModels([...names].filter(Boolean));
    if (this.gone) return;
    this.isolated(() => {
      seedSim((Math.random() * 4294967296) >>> 0);
      const nothing = new Proxy({}, { get: () => () => {} });
      const w = (this.w = new World({ scene: this.inner, fx: this.fxHooks(), audio: this.audioHooks(nothing), map }));
      w.artReady = () => true;
      w.skirmish = false;
      w.fog = false;
      w.colorize = true;
      const O = { x: (w.min.x + w.max.x) / 2, y: (w.min.y + w.max.y) / 2 };
      this.O = O;
      this.inner.position.set(-O.x, -O.y, 0);
      this.plan = plan;
      plan.forEach((p, i) => {
        const team = w.addTeam(new Team(i, this.game.factions[p.S.side])),
          color = this.colorOf(p.S.side, p.ships[0]),
          player = w.addPlayer(new Player(i, team, { credits: 0, color }));
        player.popCap = 9999;
        p.player = player;
        p.dir = i ? -1 : 1;
        p.ships.forEach((t, k) => this.bring(p, t, k, false));
        p.squads.forEach((t, k) => this.bring(p, t, k, false));
      });
      w.viewer = w.players[0];
      w.recountPop();
      this.order(true);
    });
    this.place();
    this.outer.visible = sky.on;
    this.ready = true;
  }

  colorOf(side, type) {
    const c = this.sky.colorOf(side, type);
    return c && c.isColor ? c : c !== undefined && c !== null ? new THREE.Color(c) : new THREE.Color(0xffffff);
  }

  // The space game's random numbers are shared with the ground battle's: the sky runs on its own stream.
  isolated(f) {
    const ground = simRandomState();
    if (this.rng) setSimRandomState(this.rng);
    try {
      return f();
    } finally {
      this.rng = simRandomState();
      setSimRandomState(ground);
    }
  }

  // A ship or squadron for side p: in its line behind the middle, or jumping in from hyperspace.
  bring(p, type, k, jump) {
    const w = this.w,
      L = SPACE.lines,
      kind = type.has('Squadron_Units') ? 'squad' : shipClass(type) >= 5 ? 'capital' : 'frigate',
      back = L[kind] * (jump ? rand(1, 1.15) : 1),
      off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (SPACE.across / 2) + rand(-120, 120),
      x = this.O.x - p.dir * back,
      y = this.O.y + off;
    const e = w.spawn(type, p.player, x, y, p.dir > 0 ? 0 : Math.PI, jump ? { hyperspace: true } : {});
    if (e) (p.live ||= []).push({ e, type, kind });
    return e;
  }

  // Lay the space battle over the battlefield: side 0's fleet over side 0's base, the plane high up.
  place() {
    const sky = this.sky,
      C = sky.center,
      o0 = sky.outOf(this.plan[0].S.side),
      fog = this.game.map?.environment?.fog,
      end = fog && fog.on !== false && fog.end > 0 ? fog.end : 0,
      K = end ? Math.min(SPACE.scale, (end * SPACE.fogScale) / SPACE.span) : SPACE.scale,
      H = end ? Math.min(SPACE.height, end * SPACE.fogHeight) : SPACE.height;
    this.K = K;
    this.theta = Math.atan2(-o0.y, -o0.x);
    this.outer.scale.setScalar(K);
    this.outer.rotation.set(0, 0, this.theta);
    this.outer.position.set(C.x, C.y, sky.ground(C.x, C.y) + H);
    this.outer.updateMatrixWorld(true);
  }

  toLand(x, y, z, out = _v) {
    return out.set(x, y, z).applyMatrix4(this.inner.matrixWorld);
  }

  dirToLand(x, y, z, out) {
    const c = Math.cos(this.theta),
      s = Math.sin(this.theta);
    return out.set(x * c - y * s, x * s + y * c, z);
  }

  // Effects the space World asks for, shown over the battlefield.
  fxHooks() {
    const burst = (file, x, y, z, scale = 1) => {
      const fx = this.game.fx;
      if (!fx || !file || fx.systems.length > 300 || fx.state(file) !== 'ready') return;
      const p = this.toLand(x, y, z);
      fx.burst(file, p.x, p.y, p.z, scale * this.K);
    };
    const hooks = {
      explosion: (x, y, z, size, big, file) => burst(file, x, y, z, big ? 1.4 : 1),
      hit: (x, y, z, size, file) => burst(file, x, y, z),
      shieldHit: (x, y, z, target, file) => burst(file, x, y, z),
      made: (file, x, y, z) => burst(file, x, y, z),
      deathClone: (u, name, spin, vx, vy, vz) => this.died(u, vx, vy, vz)
    };
    return new Proxy(hooks, { get: (t, k) => t[k] || (() => {}) });
  }

  audioHooks(nothing) {
    const play = (name, x, y) => {
      if (!name || !/death|die|hyperspace/i.test(name) || x === undefined) return;
      const p = this.toLand(x, y, 0);
      this.game.audio?.play(name, p.x, p.y);
    };
    return new Proxy(
      {
        play: (name, x, y) => play(name, x, y),
        playAt: (who, name, x, y) => play(name, x, y),
        playFrom: (u, name, x, y) => play(name, x ?? u?.x, y ?? u?.y)
      },
      { get: (t, k) => t[k] || nothing[k] }
    );
  }

  // A ship the space battle lost: its hull leaves the battle plane and falls out of the sky.
  died(u, vx = 0, vy = 0, vz = 0) {
    const obj = u.obj;
    if (u.skyEngines) {
      u.skyEngines.gone = true;
      for (const e of u.skyEngines.engines) e.sys?.release();
    }
    if (!obj) return;
    this.inner.updateMatrixWorld(true);
    _m.multiplyMatrices(this.inner.matrixWorld, obj.matrix);
    obj.matrixAutoUpdate = true;
    _m.decompose(obj.position, obj.quaternion, obj.scale);
    this.sky.scene.add(obj);
    const v = this.dirToLand(vx, vy, vz, new THREE.Vector3()).multiplyScalar(this.K),
      r = (u.visualRadius || 20) * this.K,
      small = r < SPACE.fall.smallR;
    this.fallers.push({
      u,
      obj,
      v,
      r,
      small,
      spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-0.3, 0.3)).normalize(),
      rate: small ? rand(1.5, 4) : rand(0.03, 0.08),
      smokeAt: 0,
      boom: u.type.list('Death_Explosions')[0] || ''
    });
    const p = (this.plan || []).find(p => p.player === u.player);
    if (p && !u.isFighter) {
      const k = (p.live || []).findIndex(l => l.e === u);
      if (k >= 0) {
        const L = p.live.splice(k, 1)[0];
        this.lost.push({ p, type: L.type, at: this.sky.time + rand(SPACE.refill[0], SPACE.refill[1]) });
      }
    }
  }

  // ---- the frame ----
  step(dt) {
    if (!this.ready || !(dt > 0)) return;
    this.outer.visible = this.sky.on;
    this.acc = Math.min(this.acc + dt, SPACE.tick * SPACE.maxSteps);
    if (this.acc >= SPACE.tick && this.w.paths.ready())
      this.isolated(() => {
        while (this.acc >= SPACE.tick) {
          this.acc -= SPACE.tick;
          this.w.updateBegin(SPACE.tick);
          this.w.updateSome(Infinity);
          this.w.updateEnd();
        }
        this.refill();
        if (this.sky.time >= this.orderAt) this.order(false);
      });
    this.aim(dt);
    this.engines();
    this.stepFallers(dt);
  }

  // Engine effects as space shows them: on every warship, and on fighters near the camera.
  engines() {
    const cam = this.sky.cam,
      near = SPACE.engineNear * SPACE.engineNear,
      p = new THREE.Vector3();
    for (const u of this.w.units) {
      if (u.dead || !u.model || u.hyper) continue;
      let c = u.skyEngines;
      if (u.isFighter && !c) {
        if (!cam) continue;
        this.toLand(u.x, u.y, u.z, p);
        if (p.distanceToSquared(cam) > near) continue;
      }
      if (!c) {
        const outer = this.outer;
        c = u.skyEngines = { engines: engineList(u.model), inst: u.model, F: new THREE.Vector3(), v: 0, bank: 0, gone: false };
        // the holder the sky's engine code reads: the ship's size in the world and whether it shows
        c.H = { scale: { x: 1 }, get visible() { return u.obj.visible && !u.dead && outer.visible; } };
      }
      if (!c.engines.length) continue;
      this.dirToLand(Math.cos(u.heading), Math.sin(u.heading), 0, c.F);
      // the speed it moved at over the last step, so the exhaust streams out behind
      c.v = u.l1x !== undefined ? Math.hypot(u.x - u.l1x, u.y - u.l1y) / SPACE.tick * this.K : 0;
      c.bank = u.roll || 0;
      c.H.scale.x = u.obj.scale.x * this.K;
      this.sky.engines(c, c.H, c.F);
    }
  }

  // Lost ships jump back in; a side whose squadrons are all gone gets them flown in again.
  refill() {
    const now = this.sky.time;
    for (let i = this.lost.length - 1; i >= 0; i--) {
      const L = this.lost[i];
      if (now < L.at) continue;
      this.lost.splice(i, 1);
      const e = this.bring(L.p, L.type, Math.floor(Math.random() * 3), true);
      if (e) this.attack(L.p, [e]);
    }
    for (const p of this.plan) {
      const squads = this.w.squads.filter(s => s.player === p.player && !s.dead && s.fighters?.some(f => !f.dead)).length;
      if (squads >= p.squads.length || now < (p.squadAt || 0)) continue;
      p.squadAt = now + rand(SPACE.refill[0], SPACE.refill[1]);
      const t = p.squads[Math.floor(Math.random() * p.squads.length)],
        e = this.bring(p, t, Math.floor(Math.random() * 3), true);
      if (e) this.attack(p, [e]);
    }
  }

  // Every ship attack-moves on the enemy fleet's middle, so the lines close and fight by the space rules.
  order(first) {
    this.orderAt = this.sky.time + SPACE.orders;
    for (const p of this.plan) {
      const mine = [...this.w.units.filter(u => u.player === p.player && !u.dead && !u.isFighter), ...this.w.squads.filter(s => s.player === p.player && !s.dead)];
      const idle = first ? mine : mine.filter(e => !(e.target && !e.target.dead) && !(e.path && e.path.length));
      if (idle.length) this.attack(p, idle);
    }
  }

  attack(p, list) {
    const foe = this.w.units.filter(u => u.player !== p.player && u.player.id >= 0 && !u.dead && !u.isFighter);
    let x = this.O.x + p.dir * SPACE.lines.capital,
      y = this.O.y;
    if (foe.length) {
      x = foe.reduce((a, u) => a + u.x, 0) / foe.length;
      y = foe.reduce((a, u) => a + u.y, 0) / foe.length;
    }
    // stay over the battlefield: never past the far line
    const lim = SPACE.span;
    x = Math.max(this.O.x - lim, Math.min(this.O.x + lim, x));
    y = Math.max(this.O.y - lim, Math.min(this.O.y + lim, y));
    try {
      orderMove(list, x, y, true);
    } catch {}
  }

  // Turrets turn to their targets, as the space view turns them.
  aim(dt) {
    if (!this.aimer) return;
    for (const u of this.w.units) if (!u.dead && u.turrets && u.turrets.length) this.aimer.call(null, u, dt);
  }

  stepFallers(dt) {
    const F = SPACE.fall,
      sky = this.sky;
    for (let i = this.fallers.length - 1; i >= 0; i--) {
      const f = this.fallers[i],
        o = f.obj;
      if (f.down) {
        // a big hull settles into its crater while it burns, then is gone
        if ((f.burn -= dt) > 0) continue;
        o.position.z -= dt * F.sink * Math.max(1, f.r / 60);
        if (o.position.z < f.floor - f.r * 1.2) {
          o.parent?.remove(o);
          this.fallers.splice(i, 1);
        }
        continue;
      }
      f.v.z -= (f.small ? F.fighterGravity : F.gravity) * dt;
      o.position.addScaledVector(f.v, dt);
      o.rotateOnAxis(f.spin, f.rate * dt);
      if (sky.time >= f.smokeAt) {
        f.smokeAt = sky.time + F.smoke * (f.small ? 0.5 : 1);
        sky.boom(f.boom, o.position.x, o.position.y, o.position.z, f.small ? 0.3 : 0.8);
      }
      const g = sky.ground(o.position.x, o.position.y);
      if (o.position.z - (f.small ? 0 : f.r * 0.3) > g) continue;
      this.crash(f, g);
      if (!f.down) this.fallers.splice(i, 1);
    }
  }

  crash(f, g) {
    const sky = this.sky,
      sh = sky.sh,
      o = f.obj,
      x = o.position.x,
      y = o.position.y,
      inside = x >= 0 && y >= 0 && x <= sky.mapSide && y <= sky.mapSide;
    sky.boom(f.boom, x, y, g + 4, f.small ? 1.6 : 4);
    const snd = f.u.type.str('Death_SFXEvent_Start_Die');
    if (snd) this.game.audio?.play(snd, x, y);
    if (!inside) {
      o.parent?.remove(o);
      return;
    }
    const R = f.small ? 24 : Math.min(SPACE.fall.craterMax, f.r * SPACE.fall.crater + 40);
    if (!this.game.shooterNet) sh.digCrater(x, y, R, R * 0.28);
    sh.stirMusic?.(f.small ? 0.12 : 0.4, x, y);
    if (f.small) {
      // nose down in the ground, crumpled, burning: a solid wreck for the wreck time
      o.position.z = g - f.r * 0.3;
      const fwd = _v.set(0, -1, 0).applyQuaternion(o.quaternion);
      o.lookAt(o.position.x + fwd.x, o.position.y + fwd.y, o.position.z - Math.max(0.55, -fwd.z) * 2);
      if (f.u.model) crumple(f.u.model);
      const W = { holder: o, inst: f.u.model, gone: false };
      sh.addWreckFx?.(x, y, g + Math.max(4, f.r * 0.3), W);
      (sh.wreckBodies ||= new Wrecks(sh)).settled(W);
      this.wrecks.push({ W, until: sky.time + 300, sink: g - f.r * 1.5 });
      return;
    }
    f.down = true;
    f.floor = g;
    f.burn = SPACE.fall.burn;
    if (f.u.model) crumple(f.u.model, 0.5);
    // fires along the broken hull, as on a ground wreck
    const along = _v.set(0, -1, 0).applyQuaternion(o.quaternion);
    along.z = 0;
    along.normalize();
    for (let k = -2; k <= 2; k++) {
      const fx = x + along.x * k * f.r * 0.3 + rand(-0.1, 0.1) * f.r,
        fy = y + along.y * k * f.r * 0.3 + rand(-0.1, 0.1) * f.r;
      sh.addWreckFx?.(fx, fy, sky.ground(fx, fy) + 12, null);
    }
  }

  stepWrecks(dt) {
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const k = this.wrecks[i];
      if (this.sky.time < k.until) continue;
      k.W.holder.position.z -= dt * 6;
      if (k.W.holder.position.z < k.sink) {
        k.W.gone = true;
        k.W.holder.parent?.remove(k.W.holder);
        this.wrecks.splice(i, 1);
      }
    }
  }

  // The space battle's bolts, drawn into the sky's bolt batches; the nearest light the hulls they pass.
  drawBolts(beams, kites, eye, near) {
    if (!this.ready || !this.sky.on) return;
    const K = this.K,
      d = new THREE.Vector3();
    for (const p of this.w.projectiles) {
      if (p.hidden || !(p.speed > 0)) continue;
      const L = LaserBatch.lookOf(p.def);
      if (!L) continue;
      const at = this.toLand(p.x, p.y, p.z),
        inv = 1 / p.speed;
      this.dirToLand(p.vx * inv, p.vy * inv, p.vz * inv, d);
      (L.kite ? kites : beams).add(at.x, at.y, at.z, d.x, d.y, d.z, (p.length || 10) * K, (p.width || 3) * K, L);
      if (near) near.push({ x: at.x, y: at.y, z: at.z, P: p.def, L: { laser: L }, long: (p.length || 10) * K });
    }
  }

  // Where a side's strafing craft come from: under its capital ship (or any warship it has up there).
  launchPoint(side) {
    if (!this.ready) return null;
    const p = this.plan.find(p => p.S.side === side);
    const live = p && (p.live || []).filter(l => !l.e.dead && !l.e.hyper && !l.e.isSquad);
    if (!live || !live.length) return null;
    const best = live.find(l => l.kind === 'capital') || live[0],
      u = best.e,
      at = this.toLand(u.x, u.y, u.z, new THREE.Vector3());
    at.z -= (u.height || 100) * 0.5 * this.K + 70;
    return at;
  }

  dispose() {
    this.gone = true;
    this.outer.parent?.remove(this.outer);
    for (const f of this.fallers) f.obj.parent?.remove(f.obj);
    for (const k of this.wrecks) {
      k.W.gone = true;
      k.W.holder.parent?.remove(k.W.holder);
    }
    this.fallers.length = this.wrecks.length = 0;
  }
}
