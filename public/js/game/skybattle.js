import * as THREE from 'three';
import { db } from '../gamedata.js';
import { loadMap, skirmishMaps } from '../ted.js';
import { preloadModels } from '../model.js';
import { World, Team, Player, modelsForType, resetEntityIds } from './sim.js';
import { simRandomState, setSimRandomState, seedSim, simRandom } from './simrandom.js';
import { orderMove } from './orders.js';
import { loadPrioritySets } from './priorities.js';
import { instantRoster, shipsOf } from './instantbattle.js';
import { shipClass } from './campaignbattle.js';
import { LaserBatch } from './laser.js';
import { airForces, engineList } from './skywar.js';
import { heightAt } from './terrain.js';
import { crumple, Wrecks, Body } from './landwreck.js';
import { breakModel, hullPoints } from './hullbreak.js';
import { stateHash } from './netgame.js';

// The space battle over a Battlefront battle, fought by the space game's own rules: a space World (the one the
// space battles run) with each side's capital ship, frigates and squadrons from its own roster, given attack-move
// orders against each other. Its ships, hardpoints, fighters and projectiles are the space battle's; the World's
// scene is a group laid over the battlefield (SPACE.height up, side 0's fleet over side 0's base). A ship that dies
// falls out of the sky: a fighter whole, a bigger hull broken into pieces that break again where they land, tumble
// to rest on the ground and lie there, solid, like vehicle wrecks. A lost capital ship or frigate is replaced by
// one jumping in from hyperspace, and lost squadrons are flown in again.
// In multiplayer every screen runs the same battle: the host picks it (seed, map, fleets, start time) and each
// client steps the same World tick for tick against the host's clock (the space game's lockstep rules); the host
// sends the state's hash now and then, and the resting pose of every wreck piece. Its random numbers are kept
// apart from the ground battle's.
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
  // ticks a late joiner (or a slow frame) catches up per frame; the host checks clients run the same battle
  // every hashEvery ticks
  catchUp: 240,
  hashEvery: 90,
  // the fleets: warships only; the fighters are the ones the capital ships launch from their own hangars (as the
  // space game launches them), frigates' hangars stay shut
  // Two battles that never meet. The warships fight in duels drawn along the map's edges (the capital ships in one,
  // a frigate pair in each other), so their wrecks fall clear of the battlefield's middle: each duel has its own
  // place in the space battle, `apart` space units out from the middle in one of four directions, too far for any
  // weapon or sensor to reach another (or the fighters), its ships starting `gap` of their range apart along it.
  // The fighters (three squadrons a side, launched one every `launch` seconds and replaced when lost) fight in the
  // space battle's middle, drawn over the battlefield's, flying out from their capital ship's hull.
  fleet: { capitals: 1, frigates: 3 },
  // (drawn `inset` world units inside their edge: the battlefield's edge is where the scene ends)
  duels: { apart: 3600, gap: 0.65, inset: 450 },
  spare: { squadrons: 3, launch: 3 },
  // fighters dogfight this high over the battlefield (world units over the ground at its middle), well below the
  // capital ships; a fresh one dives down to it over `lowIn` seconds after launch. Only how they are drawn: the
  // space battle itself (and so every screen's) is unchanged.
  fighterHeight: 600,
  // fighters drawn at this size (radius, world units) so they stand true to the soldiers below: an X-Wing then
  // spans about 80 units against a soldier's 14 (the space models are made for a scale where they are tiny)
  fighterSize: { fighter: 40, bomber: 46 },
  // and their flight drawn `spread` times as wide around the dogfight's middle (so as fast, against their size):
  // the space battle flies them at the space view's scale, which at their true size is a crawl in a clump. The
  // middle follows the fighters slowly (`follow` per step), the same on every screen.
  spread: 5,
  follow: 0.02,
  // the warships drawn larger too (`size` times; the fighters' true size would make a Star Destroyer as long as
  // the map), their positions spread `spread` times round the battle's middle so they keep apart, and lifted
  // `lift` world units so their hulls clear the dogfight
  warship: { size: 3, spread: 1.8, lift: 500 },
  lowIn: 5,
  // and never closer to the ground below them than this
  fighterFloor: 120,
  // where each kind starts (space units back from the middle) and how far the line spreads across
  lines: { capital: 1700, frigate: 1350, squad: 1100 },
  across: 900,
  // seconds before a lost ship jumps back in, and between fresh orders
  refill: [8, 16],
  orders: 8,
  // how often (s) squadrons left guarding or stopped are sent on
  unstick: 2,
  // fighters this close to the camera show their engine effects
  engineNear: 1200,
  // fire and smoke trailing from falling pieces (ground battle effect types; a fighter trails them only when
  // within `near` of the camera, `fighter` large), sized by the piece: scale = r / per, within [min, max]. Falling pieces start
  // theirs while the screen has fewer than airCap effects, burning wrecks on the ground fewer than groundCap, so a
  // field of burning wrecks never leaves a falling ship without fire.
  trail: { fire: 'Environmental_Fire_Damage_Particles', smoke: 'Smoke_Big_Land', near: 2500, per: 70, min: 0.6, max: 5, spots: 3, airCap: 400, groundCap: 330, fighter: 0.9 },
  // a hull piece on the ground burns this long (s), then smokes until `smoke`
  burn: { fire: 40, smoke: 120 },
  // a falling ship: fighters drop whole; a bigger hull breaks into pieces (count by its size in world units), each
  // thrown off at `burst` units/s and spun up to `spin` rad/s; a piece bigger than `breakR` breaks again where it
  // lands (keeping `land` of its speed); then the pieces tumble to rest and lie, solid, for `life` seconds
  fall: {
    gravity: 70,
    fighterGravity: 170,
    smallR: 60,
    smoke: 0.3,
    pieces: [
      [350, 5],
      [150, 4],
      [0, 3]
    ],
    burst: [15, 45],
    spin: 0.35,
    breakR: 90,
    land: 0.3,
    life: 300,
    sink: 6,
    crater: 0.06,
    craterMax: 140
  }
};

const _v = new THREE.Vector3(),
  _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _m = new THREE.Matrix4();

// a seeded random source of its own (a falling piece's: when it lands depends on craters, which reach each screen
// at its own time, so what it draws then must not come from the battle's stream)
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
    this.starting = false;
    this.tick = 0;
    this.lost = [];
    this.fallers = [];
    this.bodies = [];
    this.wrecks = [];
    this.pending = new Map();
    this.pieces = new Map();
    this.hashes = new Map();
    this.deaths = 0;
    this.outer = new THREE.Group();
    this.inner = new THREE.Group();
    this.outer.add(this.inner);
    this.outer.visible = false;
    sky.scene.add(this.outer);
    // the ships overhead cast shadows on the battlefield
    this.outer.userData.casts = true;
  }

  get net() {
    return this.game.shooterNet || null;
  }

  get client() {
    return this.net?.role === 'client';
  }

  // The clock the battle runs to: the land battle's time on the host (and alone); on a client the host's time as
  // the client follows it.
  now() {
    return this.client ? this.net.clock : this.sky.world.time;
  }

  begin(info) {
    if (this.starting) return;
    this.starting = true;
    this.start(info).catch(err => {
      this.failed = true;
      console.warn('sky battle: the space battle could not start, the sky keeps its own fight', err);
    });
  }

  // info: the battle every screen runs ({ seed, t0, map, plan: [{ side, ships, squads }] }); the host (or a lone
  // player) makes it, clients take the host's.
  async start(info) {
    const sky = this.sky,
      sides = sky.sides.slice(0, 2);
    if (sides.length < 2) throw new Error('needs two sides');
    if (!info) {
      // any two-player space map does (its bounds and obstacles are all the World needs): the usual one, else the
      // first the install (or mod) lists
      let file = SPACE.map;
      if (!(await loadMap(file, { teams: 2 }).catch(() => null))) {
        file = '';
        for (const name of (await skirmishMaps().catch(() => null))?.space || [])
          if (await loadMap(name, { teams: 2 }).catch(() => null)) {
            file = name;
            break;
          }
      }
      if (!file) throw new Error('no space map');
      const N = SPACE.fleet;
      info = {
        seed: (Math.random() * 4294967296) >>> 0,
        map: file,
        plan: sides.map(S => {
          const F = skyFleet(this.game.factions[S.side]);
          return {
            side: S.side,
            ships: [...F.capitals.slice(0, N.capitals), ...F.frigates.slice(0, N.frigates)].map(t => t.name),
            // fighter squadrons only (bombers have no warships to hunt here): the two the side flies most
            squads: Array.from({ length: SPACE.spare.squadrons }, (_, i) => (F.fighters[i % Math.max(1, Math.min(2, F.fighters.length))] || F.bombers[0])?.name).filter(Boolean)
          };
        })
      };
    }
    const map = await loadMap(info.map, { teams: 2 });
    if (!map) throw new Error('no space map ' + info.map);
    await loadPrioritySets().catch(() => null);
    // turrets turn as the space view turns them
    this.aimer = (await import('./render.js').catch(() => null))?.Renderer?.prototype.aimTurrets || null;
    const plan = info.plan.map(P => ({
      S: sides.find(S => S.side === P.side) || { side: P.side },
      ships: P.ships.map(n => db.type(n)).filter(Boolean),
      squads: P.squads.map(n => db.type(n)).filter(Boolean)
    }));
    if (plan.some(p => !p.ships.length)) throw new Error('a side has no warships');
    const names = new Set(),
      types = new Set();
    for (const p of plan) for (const t of [...p.ships, ...p.squads]) modelsForType(t, null, names, types);
    await preloadModels([...names].filter(Boolean));
    if (this.gone) return;
    const nothing = new Proxy({}, { get: () => () => {} });
    // the World's scene stays off the sky's placement while it is built and stepped (see step)
    this.outer.remove(this.inner);
    this.isolated(() => {
      seedSim(info.seed);
      resetEntityIds();
      this.w = new World({ scene: this.inner, fx: this.fxHooks(), audio: this.audioHooks(nothing), map });
    });
    // routes answered at fixed steps before any ship asks for one, so every screen moves them alike
    await this.w.paths.deterministic?.();
    if (this.gone) return;
    this.isolated(() => {
      const w = this.w;
      w.artReady = () => true;
      w.skirmish = false;
      w.fog = false;
      w.colorize = true;
      // the ship being killed, so its explosion is shown where its (lowered) hull is
      const kill = w.kill.bind(w);
      w.kill = (u, by) => {
        this.killing = u;
        try {
          return kill(u, by);
        } finally {
          this.killing = null;
        }
      };
      w.onEvent = (name, e) => {
        if (name === 'killed' && e?.unit) this.died(e.unit);
      };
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
        p.squadAt = 0;
      });
      w.viewer = w.players[0];
      w.recountPop();
      this.order(true);
    });
    if (info.t0 === undefined) {
      info.t0 = this.now();
      if (this.net?.role === 'host') this.net.skyStart(info);
    }
    this.info = info;
    this.t0 = info.t0;
    this.place();
    this.outer.add(this.inner);
    this.inner.updateMatrixWorld(true);
    this.outer.visible = sky.on;
    this.ready = true;
  }

  colorOf(side, type) {
    const c = this.sky.colorOf(side, type);
    return c && c.isColor ? c : c !== undefined && c !== null ? new THREE.Color(c) : new THREE.Color(0xffffff);
  }

  // The space game's random numbers are shared with the ground battle's: the sky runs on its own stream.
  isolated(f) {
    this.groundRng = simRandomState();
    if (this.rng) setSimRandomState(this.rng);
    this.inSky = true;
    try {
      return f();
    } finally {
      this.inSky = false;
      this.rng = simRandomState();
      setSimRandomState(this.groundRng);
    }
  }

  // A call into the ground battle (effects, craters, wrecks, sounds) from inside a step runs on the ground's
  // random numbers: what it draws (or, on a screen that skips an effect, does not draw) must not move the sky's.
  outside(f) {
    if (!this.inSky) return f();
    const sky = simRandomState();
    setSimRandomState(this.groundRng);
    this.inSky = false;
    try {
      return f();
    } finally {
      this.inSky = true;
      this.groundRng = simRandomState();
      setSimRandomState(sky);
    }
  }

  // a random number from the sky's own stream (only inside isolated): the same on every screen
  srand(a, b) {
    return a + simRandom() * (b - a);
  }

  // The duels' places in the space battle: four directions out from its middle.
  duel(g) {
    const a = (g % 4) * (Math.PI / 2),
      D = SPACE.duels.apart;
    return { x: this.O.x + Math.cos(a) * D, y: this.O.y + Math.sin(a) * D, a };
  }

  // A warship for side p in duel g: at its end of the duel, facing the other, or jumping in there from hyperspace.
  // No warship launches fighters of its own (the squadrons are flown in the middle, see refill).
  bring(p, type, g, jump) {
    const w = this.w,
      kind = shipClass(type) >= 5 ? 'capital' : 'frigate',
      G = this.duel(g),
      tx = -Math.sin(G.a),
      ty = Math.cos(G.a),
      r = (type.num('Targeting_Max_Attack_Distance', 0) || 1500) * SPACE.duels.gap * (jump ? this.srand(1, 1.1) : 1),
      x = G.x - tx * r * p.dir,
      y = G.y - ty * r * p.dir;
    const e = w.spawn(type, p.player, x, y, Math.atan2(ty * p.dir, tx * p.dir), jump ? { hyperspace: true } : {});
    if (e?.garrison) e.garrison.length = 0;
    if (e) {
      e.skyDuel = g;
      (p.live ||= []).push({ e, type, kind, g });
    }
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
    // how far fighters are drawn below the battle plane, in space units
    this.dropS = Math.max(0, H - SPACE.fighterHeight) / K;
    this.theta = Math.atan2(-o0.y, -o0.x);
    this.outer.scale.setScalar(K);
    this.outer.rotation.set(0, 0, this.theta);
    this.outer.position.set(C.x, C.y, sky.ground(C.x, C.y) + H);
    this.outer.updateMatrixWorld(true);
    // space to world: fixed once placed (the World's own scene graph never sees it, below)
    this.landM = new THREE.Matrix4().multiplyMatrices(this.outer.matrixWorld, new THREE.Matrix4().makeTranslation(-this.O.x, -this.O.y, 0));
    // each duel drawn along a map edge (the edge nearest the way its place points), just inside the battlefield
    const inv = this.landM.clone().invert(),
      half = sky.mapSide / 2,
      used = new Set();
    this.duelsDrawn = [0, 1, 2, 3].map(g => {
      const G = this.duel(g),
        want = this.theta + G.a;
      let e = 0,
        bd = Infinity;
      for (let k = 0; k < 4; k++) {
        if (used.has(k)) continue;
        const d = Math.abs(Math.atan2(Math.sin(want - (k * Math.PI) / 2), Math.cos(want - (k * Math.PI) / 2)));
        if (d < bd) {
          bd = d;
          e = k;
        }
      }
      used.add(e);
      const ea = (e * Math.PI) / 2,
        R = half - SPACE.duels.inset,
        mid = new THREE.Vector3(half + Math.cos(ea) * R, half + Math.sin(ea) * R, this.outer.position.z).applyMatrix4(inv),
        turn = ea - want;
      return { G, H: { x: mid.x, y: mid.y }, c: Math.cos(turn), s: Math.sin(turn) };
    });
  }

  toLand(x, y, z, out = _v) {
    return out.set(x, y, z).applyMatrix4(this.landM);
  }

  dirToLand(x, y, z, out) {
    const c = Math.cos(this.theta),
      s = Math.sin(this.theta);
    return out.set(x * c - y * s, x * s + y * c, z);
  }

  // Effects the space World asks for, shown over the battlefield (not while catching up).
  fxHooks() {
    const burst = (file, x, y, z, scale = 1) => {
      const fx = this.game.fx;
      if (this.quiet || !fx || !file) return;
      const p = this.toLand(x, y, z).clone();
      this.outside(() => {
        if (fx.systems.length <= 300 && fx.state(file) === 'ready') fx.burst(file, p.x, p.y, p.z, scale * this.K);
      });
    };
    const hooks = {
      explosion: (x, y, z, size, big, file) => this.burstAt(burst, file, x, y, z, this.kNear(x, y, z), big ? 1.4 : 1),
      hit: (x, y, z, size, file) => this.burstAt(burst, file, x, y, z, this.kNear(x, y, z), 1),
      shieldHit: (x, y, z, target, file) => this.burstAt(burst, file, x, y, z, this.kOf(target), 1),
      made: (file, x, y, z) => this.burstAt(burst, file, x, y, z, this.kNear(x, y, z), 1)
    };
    return new Proxy(hooks, { get: (t, k) => t[k] || (() => {}) });
  }

  audioHooks(nothing) {
    const play = (name, x, y) => {
      if (this.quiet || !name || !/death|die|hyperspace/i.test(name) || x === undefined) return;
      const p = this.toLand(x, y, 0);
      this.outside(() => this.game.audio?.play(name, p.x, p.y));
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

  boom(name, x, y, z, scale) {
    if (!this.quiet) this.outside(() => this.sky.boom(name, x, y, z, scale));
  }

  // A ship the space battle lost (inside a step): a fighter falls whole; a bigger hull breaks apart and its
  // pieces fall. A lost warship comes back later.
  died(u) {
    const obj = u.obj;
    if (u.skyEngines) {
      u.skyEngines.gone = true;
      for (const e of u.skyEngines.engines) e.sys?.release();
    }
    const p = (this.plan || []).find(p => p.player === u.player);
    if (p && !u.isFighter) {
      const k = (p.live || []).findIndex(l => l.e === u);
      if (k >= 0) {
        const L = p.live.splice(k, 1)[0];
        this.lost.push({ p, type: L.type, g: L.g, at: this.tick + Math.round(this.srand(SPACE.refill[0], SPACE.refill[1]) / SPACE.tick) });
      }
    }
    if (!obj) return;
    const F = SPACE.fall,
      id = ++this.deaths,
      T = SPACE.tick;
    // a fighter falls from where it is drawn, at the speed it is drawn flying
    const fly = u.isFighter ? SPACE.warship.spread + (SPACE.spread - SPACE.warship.spread) * this.kOf(u) : SPACE.warship.spread;
    if (u.isFighter) this.placeFighter(u);
    else this.placeShip(u);
    _m.multiplyMatrices(this.landM, obj.matrix);
    obj.matrixAutoUpdate = true;
    _m.decompose(obj.position, obj.quaternion, obj.scale);
    this.sky.scene.add(obj);
    obj.userData.casts = true;
    obj.updateMatrixWorld(true);
    // its speed as drawn (a warship's turned with its duel's line)
    let vx = u.l1x !== undefined ? ((u.x - u.l1x) / T) * fly : 0,
      vy = u.l1y !== undefined ? ((u.y - u.l1y) / T) * fly : 0;
    if (!u.isFighter) {
      const D = this.duelAt(u.x, u.y);
      [vx, vy] = [vx * D.c - vy * D.s, vx * D.s + vy * D.c];
    }
    const v = this.dirToLand(vx, vy, u.l1z !== undefined ? (u.z - u.l1z) / T : 0, new THREE.Vector3()).multiplyScalar(this.K),
      r = u.isFighter && u.model ? u.model.radius * obj.scale.x : (u.visualRadius || 20) * this.K * SPACE.warship.size,
      boom = u.type.list('Death_Explosions')[0] || '',
      spin = (f, rate) => {
        f.spin = new THREE.Vector3(this.srand(-1, 1), this.srand(-1, 1), this.srand(-0.3, 0.3)).normalize();
        f.rate = rate;
        f.rnd = seeded(simRandom() * 4294967296);
        return f;
      };
    if (u.isFighter || r < F.smallR) {
      this.fallers.push(spin({ u, obj, v, r, small: true, smokeAt: 0, boom, key: 'f' + id }, this.srand(1.5, 4)));
      return;
    }
    const n = F.pieces.find(([min]) => r >= min)[1],
      c = obj.position.clone(),
      parts = breakModel(obj, n, this.sky.scene, simRandom) || [{ group: obj, r }];
    for (const P of parts) P.group.userData.casts = true;
    parts.forEach((P, i) => {
      const out = P.group.position.clone().sub(c);
      if (out.lengthSq() < 1e-6) out.set(this.srand(-1, 1), this.srand(-1, 1), 0);
      out.normalize();
      // bigger pieces fly apart faster, so a capital ship's break shows at its size
      const pv = v.clone().addScaledVector(out, this.srand(F.burst[0], F.burst[1]) * Math.max(1, P.r / 120));
      pv.z += this.srand(0, 15);
      this.fallers.push(spin({ u, obj: P.group, v: pv, r: P.r, small: false, smokeAt: 0, boom, key: 'p' + id + '.' + i }, this.srand(0.02, F.spin) * Math.min(1, 120 / P.r)));
    });
    this.boom(boom, c.x, c.y, c.z, 3);
  }

  // ---- the frame ----
  step(dt) {
    if (!this.ready) {
      // a client runs the host's battle once it knows it
      if (!this.starting && (!this.client || this.net.skyInfo)) this.begin(this.client ? this.net.skyInfo : null);
      return;
    }
    this.outer.visible = this.sky.on;
    // wreck poses the host sent before this battle was up
    const later = this.net?.skyPoses;
    if (later && later.length) for (const [key, P] of later.splice(0)) this.poseFor(key, P);
    const T = this.now();
    if (T === null || T === undefined) return;
    const want = Math.floor((T - this.t0) / SPACE.tick),
      behind = want - this.tick;
    if (behind > 0) {
      const far = behind > SPACE.maxSteps * 4,
        n = far ? Math.min(behind, SPACE.catchUp) : Math.min(behind, SPACE.maxSteps);
      this.quiet = far;
      // The space game works out muzzle and hardpoint spots from its scene graph; under the sky's placement (a
      // scale, a turn and a height that differ a hair between screens) the rounding would differ and the screens'
      // battles drift apart. So it steps in plain space coordinates, off the placement.
      this.outer.remove(this.inner);
      this.isolated(() => {
        for (let i = 0; i < n && this.w.paths.ready(); i++) this.oneTick();
      });
      this.outer.add(this.inner);
      this.inner.updateMatrixWorld(true);
      this.quiet = false;
    }
    this.lower();
    this.aim(dt);
    this.engines();
    this.trails();
  }

  // Fire and smoke streaming from what falls: each hull piece burns at a few spots with smoke pouring off it, left
  // behind in the air as it drops; a shot-down fighter near the camera trails smoke. Only for the eye.
  trails() {
    const fx = this.game.fx,
      T = SPACE.trail;
    if (!fx || this.quiet || !this.sky.on || (!this.fallers.length && !this.toBurn?.length)) return;
    const fileOf = name => {
      const t = db.type(name);
      return t ? t.str('Land_Model_Name') || t.str('Space_Model_Name') || name : name;
    };
    const fire = (this.fireFile ??= fileOf(T.fire)),
      smoke = (this.smokeFile ??= fileOf(T.smoke)),
      cam = this.sky.cam;
    // hull pieces come to rest burning, each its own fires and smoke (sized to it, unlike a vehicle wreck's)
    const B = this.toBurn || [];
    for (let i = B.length - 1; i >= 0 && fx.systems.length <= SPACE.trail.groundCap; i--) {
      const e = B[i];
      if (fx.state(fire) !== 'ready' || fx.state(smoke) !== 'ready') break;
      B.splice(i, 1);
      const o = e.o,
        s = Math.max(1e-3, o.scale.x),
        scale = Math.max(T.min, Math.min(T.max, e.r / T.per)),
        spots = Math.max(1, Math.min(T.spots, Math.round(e.r / 80))),
        t0 = this.sky.time;
      for (let k = 0; k < spots; k++) {
        const off = k ? new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, 0.3).multiplyScalar((e.r * 0.8) / s) : new THREE.Vector3(0, 0, (e.r * 0.2) / s),
          at = new THREE.Vector3(),
          follow = until => fr => {
            at.copy(off).applyMatrix4(o.matrixWorld);
            fr.x = at.x;
            fr.y = at.y;
            fr.z = at.z;
            fr.rot = 0;
            fr.scale = 1;
            fr.vx = fr.vy = fr.vz = 0;
            return o.parent !== null && this.sky.time < until;
          };
        fx.spawn(fire, follow(t0 + SPACE.burn.fire * (k ? 0.7 : 1)), { scale: scale * (k ? 1.1 : 1.5) });
        fx.spawn(smoke, follow(t0 + SPACE.burn.smoke * (k ? 0.6 : 1)), { scale: scale * (k ? 0.9 : 1.3) });
      }
    }
    for (const f of this.fallers) {
      if (f.trails) continue;
      if (fx.systems.length > T.airCap) return;
      if (f.small && (!cam || f.obj.position.distanceToSquared(cam) > T.near * T.near)) continue;
      const fireOk = fx.state(fire) === 'ready',
        smokeOk = fx.state(smoke) === 'ready';
      if (!smokeOk && !fireOk) continue;
      f.trails = [];
      const o = f.obj,
        s = Math.max(1e-3, o.scale.x),
        // a shot-down fighter burns too, its trail at least `fighter` large so it reads at a distance
        scale = f.small ? T.fighter : Math.max(T.min, Math.min(T.max, f.r / T.per)),
        spots = f.small ? 1 : Math.max(1, Math.min(T.spots, Math.round(f.r / 80)));
      for (let k = 0; k < spots; k++) {
        // a spot on the piece (in its own frame), the first in its middle
        const off = k ? new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar((f.r * 0.9) / s) : new THREE.Vector3(),
          at = new THREE.Vector3();
        const follow = fr => {
          at.copy(off).applyMatrix4(o.matrixWorld);
          fr.x = at.x;
          fr.y = at.y;
          fr.z = at.z;
          fr.rot = 0;
          fr.scale = 1;
          fr.vx = fr.vy = fr.vz = 0;
          return !f.done && o.parent !== null;
        };
        if (fireOk) f.trails.push(fx.spawn(fire, follow, { scale: scale * (f.small ? 0.8 : k ? 1.3 : 1.8) }));
        if (smokeOk && (k === 0 || !f.small)) f.trails.push(fx.spawn(smoke, follow, { scale: scale * (k ? 0.8 : 1.2) }));
      }
    }
  }

  oneTick() {
    const w = this.w;
    w.updateBegin(SPACE.tick);
    w.updateSome(Infinity);
    w.updateEnd();
    this.tick++;
    this.follow();
    this.refill();
    if (this.tick >= (this.orderAt || 0)) this.order(false);
    if (this.tick % Math.round(SPACE.unstick / SPACE.tick) === 0) this.unstick();
    this.stepFallers(SPACE.tick);
    this.stepBodies(SPACE.tick);
    this.stepWrecks(SPACE.tick);
    if (this.tick % SPACE.hashEvery === 0) this.checkHash();
  }

  // The host tells clients the battle's state every few seconds; a client that ran a different one says so.
  checkHash() {
    const N = this.net;
    if (!N) return;
    const h = stateHash(this.w) >>> 0;
    this.hashes.set(this.tick, h);
    if (this.hashes.size > 40) this.hashes.delete(this.hashes.keys().next().value);
    if (N.role === 'host') {
      if (N.peers?.size) N.events.push(['skyh', this.tick, h]);
      return;
    }
    const want = this.wantHash?.get(this.tick);
    if (want !== undefined) this.compare(this.tick, want);
  }

  hostHash(tick, h) {
    if (this.hashes.has(tick)) return this.compare(tick, h);
    (this.wantHash ||= new Map()).set(tick, h);
  }

  compare(tick, h) {
    const mine = this.hashes.get(tick);
    this.wantHash?.delete(tick);
    this.checked = (this.checked || 0) + 1;
    if (mine === h >>> 0) return;
    this.desynced = (this.desynced || 0) + 1;
    if (this.desynced === 1) console.warn('sky battle: this screen ran a different space battle from the host at tick ' + tick);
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
        u.obj.getWorldPosition(p);
        if (p.distanceToSquared(cam) > near) continue;
      }
      if (!c) {
        const outer = this.outer;
        c = u.skyEngines = { engines: engineList(u.model), inst: u.model, F: new THREE.Vector3(), v: 0, bank: 0, gone: false };
        // the holder the sky's engine code reads: the ship's size in the world and whether it shows
        c.H = {
          scale: { x: 1 },
          get visible() {
            return u.obj.visible && !u.dead && outer.visible;
          }
        };
      }
      if (!c.engines.length) continue;
      this.dirToLand(Math.cos(u.heading), Math.sin(u.heading), 0, c.F);
      // the speed it moved at over the last step, so the exhaust streams out behind
      c.v = u.l1x !== undefined ? (Math.hypot(u.x - u.l1x, u.y - u.l1y) / SPACE.tick) * this.K : 0;
      c.bank = u.roll || 0;
      c.H.scale.x = u.obj.scale.x * this.K;
      this.sky.engines(c, c.H, c.F);
    }
  }

  // Lost ships jump back in; a side whose squadrons are all gone gets them flown in again.
  refill() {
    const now = this.tick;
    for (let i = this.lost.length - 1; i >= 0; i--) {
      const L = this.lost[i];
      if (now < L.at) continue;
      this.lost.splice(i, 1);
      const e = this.bring(L.p, L.type, L.g ?? 0, true);
      if (e) this.attack(L.p, [e]);
    }
    // each side's squadrons, one at a time, flown out from its capital ship (else a frigate) to the middle
    for (const p of this.plan) {
      if (!p.squads.length || now < (p.squadAt || 0)) continue;
      const mine = this.w.squads.filter(s => s.player === p.player && !s.dead && s.fighters?.some(f => !f.dead));
      if (mine.length >= p.squads.length) continue;
      const home = (p.live || []).filter(l => !l.e.dead && !l.e.hyper),
        from = (home.find(l => l.kind === 'capital') || home[0])?.e;
      if (!from) continue;
      p.squadAt = now + Math.round(SPACE.spare.launch / SPACE.tick);
      const n = (p.launched = (p.launched || 0) + 1),
        t = p.squads[n % p.squads.length],
        e = this.w.spawn(t, p.player, this.O.x - p.dir * 500, this.O.y + ((n % 3) - 1) * 250, p.dir > 0 ? 0 : Math.PI);
      if (!e) continue;
      // drawn leaving the hull it came from
      e.skyFrom = this.layer(from.x, from.y, from.z, 0, new THREE.Vector3());
      this.attack(p, [e]);
    }
  }

  // Every ship attack-moves on the enemy fleet's middle, so the lines close and fight by the space rules.
  order(first) {
    this.orderAt = this.tick + Math.round(SPACE.orders / SPACE.tick);
    for (const p of this.plan) {
      const mine = [...this.w.units.filter(u => u.player === p.player && !u.dead && !u.isFighter), ...this.w.squads.filter(s => s.player === p.player && !s.dead)];
      const idle = first ? mine : mine.filter(e => !(e.target && !e.target.dead) && !(e.path && e.path.length));
      if (idle.length) this.attack(p, idle);
    }
  }

  // Squadrons a carrier launches come out guarding it, and a guarding squadron whose foe is out of reach sits
  // still, nose up, until it moves on: such squadrons, and any whose fighters have stopped, are sent after the
  // enemy fleet.
  unstick() {
    for (const p of this.plan) {
      const stuck = this.w.squads.filter(s => {
        if (s.player !== p.player || s.dead) return false;
        const o = s.order,
          kind = o && (o.kind || o.type);
        return kind === 'guard' || (s.fighters || []).every(f => f.dead || !(f.speed > 1));
      });
      if (stuck.length) this.attack(p, stuck);
    }
  }

  // A warship attack-moves on the enemy in its own duel (or holds its end of it when there is none); a squadron on
  // the enemy fighters in the middle.
  attack(p, list) {
    for (const e of list) {
      let x, y;
      if (e.isSquad || e.fighters) {
        const foe = this.w.units.filter(u => u.isFighter && !u.dead && u.player !== p.player && u.player.id >= 0),
          lim = SPACE.duels.apart * 0.4;
        x = foe.length ? foe.reduce((a, u) => a + u.x, 0) / foe.length : this.O.x;
        y = foe.length ? foe.reduce((a, u) => a + u.y, 0) / foe.length : this.O.y;
        x = Math.max(this.O.x - lim, Math.min(this.O.x + lim, x));
        y = Math.max(this.O.y - lim, Math.min(this.O.y + lim, y));
      } else {
        const g = e.skyDuel ?? 0,
          foe = this.w.units.filter(u => !u.dead && !u.isFighter && u.skyDuel === g && u.player !== p.player && u.player.id >= 0);
        if (foe.length) {
          x = foe.reduce((a, u) => a + u.x, 0) / foe.length;
          y = foe.reduce((a, u) => a + u.y, 0) / foe.length;
        } else {
          const G = this.duel(g);
          x = G.x;
          y = G.y;
        }
      }
      try {
        orderMove([e], x, y, true);
      } catch {}
    }
  }

  // Turrets turn to their targets, as the space view turns them.
  aim(dt) {
    if (!this.aimer) return;
    for (const u of this.w.units) if (!u.dead && u.turrets && u.turrets.length) this.aimer.call(null, u, dt);
  }

  // Falling craft and hull pieces (inside a step, so every screen drops them alike).
  stepFallers(dt) {
    const F = SPACE.fall,
      sky = this.sky;
    for (let i = this.fallers.length - 1; i >= 0; i--) {
      const f = this.fallers[i],
        o = f.obj;
      f.v.z -= (f.small ? F.fighterGravity : F.gravity) * dt;
      o.position.addScaledVector(f.v, dt);
      o.rotateOnAxis(f.spin, f.rate * dt);
      if ((f.smokeAt -= dt) <= 0) {
        f.smokeAt = F.smoke * (f.small ? 0.5 : 1.5);
        this.boom(f.boom, o.position.x, o.position.y, o.position.z, f.small ? 0.3 : Math.min(2, f.r / 80));
      }
      const g = sky.ground(o.position.x, o.position.y);
      if (o.position.z - (f.small ? 0 : f.r * 0.35) > g) continue;
      this.fallers.splice(i, 1);
      f.done = true;
      o.updateMatrixWorld(true);
      this.crash(f, g);
    }
  }

  crash(f, g) {
    const sky = this.sky,
      sh = sky.sh,
      F = SPACE.fall,
      o = f.obj,
      x = o.position.x,
      y = o.position.y,
      inside = x >= 0 && y >= 0 && x <= sky.mapSide && y <= sky.mapSide;
    this.boom(f.boom, x, y, g + 4, f.small ? 1.6 : Math.min(5, f.r / 40));
    const snd = f.u.type.str('Death_SFXEvent_Start_Die');
    if (snd && !this.quiet) this.outside(() => this.game.audio?.play(snd, x, y));
    if (!inside) {
      o.parent?.remove(o);
      return;
    }
    const R = f.small ? 24 : Math.min(F.craterMax, f.r * F.crater * 4 + 30);
    this.outside(() => {
      sh.digCrater(x, y, R, R * 0.28);
      if (!this.quiet) sh.stirMusic?.(f.small ? 0.12 : 0.4, x, y);
    });
    if (f.small) {
      // nose down in the ground, crumpled, burning: a solid wreck for the wreck time
      o.position.z = g - f.r * 0.3;
      const fwd = _v.set(0, -1, 0).applyQuaternion(o.quaternion);
      o.lookAt(o.position.x + fwd.x, o.position.y + fwd.y, o.position.z - Math.max(0.55, -fwd.z) * 2);
      o.updateMatrixWorld(true);
      if (f.u.model) crumple(f.u.model, 1, f.rnd);
      const W = { holder: o, inst: f.u.model, gone: false, skyKey: f.key, x: o.position.x, y: o.position.y, z: o.position.z };
      this.pieces.set(W.skyKey, W);
      const told = this.pending.get(W.skyKey);
      this.pending.delete(W.skyKey);
      this.outside(() => sh.addWreckFx?.(x, y, g + Math.max(4, f.r * 0.3), W));
      this.settle(W, told || null);
      return;
    }
    // a big piece breaks again on the ground; then every piece tumbles to rest on the slope
    const c = o.position.clone(),
      rand = (a, b) => a + f.rnd() * (b - a),
      parts = (f.r > F.breakR && breakModel(o, f.r > 250 ? 3 : 2, sky.scene, f.rnd)) || [{ group: o, r: f.r }];
    for (const P of parts) P.group.userData.casts = true;
    parts.forEach((P, i) => {
      const key = parts.length > 1 ? f.key + '.' + i : f.key,
        u = { holder: P.group, x: P.group.position.x, y: P.group.position.y, z: P.group.position.z, hitRadius: P.r, gone: false, skyKey: key },
        out = P.group.position.clone().sub(c).setZ(0),
        v = f.v.clone().multiplyScalar(F.land).setZ(rand(5, 25));
      if (out.lengthSq() > 1e-6) v.addScaledVector(out.normalize(), rand(10, 30));
      const w = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-0.4, 0.4)).multiplyScalar(rand(0.2, 0.8) * Math.min(1, 80 / P.r));
      this.pieces.set(key, u);
      (this.toBurn ||= []).push({ o: P.group, r: P.r });
      const told = this.pending.get(key);
      if (told) {
        this.pending.delete(key);
        this.settle(u, told);
        return;
      }
      // it rests on its own shape's outermost points, not a box round it (a wedge of hull would hover on the box)
      const points = hullPoints(P.group).map(q => q.multiply(P.group.scale));
      u.body = new Body(u, null, (x, y) => heightAt(sky.world.terrain, x, y), { v, w, points });
      this.bodies.push(u);
    });
    // fires along the wreckage, as on a ground wreck
    for (let k = 0; k < Math.min(8, parts.length); k++) {
      const p = parts[k].group.position;
      this.outside(() => sh.addWreckFx?.(p.x, p.y, sky.ground(p.x, p.y) + 12, null));
    }
  }

  // Pieces tumbling to rest (four body steps a tick).
  stepBodies(dt) {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const u = this.bodies[i],
        b = u.body;
      let done = false;
      for (let s = 0; s < 4 && !done; s++) done = b.step(dt / 4);
      b.place();
      if (!done) continue;
      this.bodies.splice(i, 1);
      u.body = null;
      this.settle(u);
    }
  }

  // A piece at rest: solid for its life, then it sinks away. pose: the host's resting pose for it.
  settle(u, pose = null) {
    const sh = this.sky.sh,
      h = u.holder,
      wb = (sh.wreckBodies ||= new Wrecks(sh));
    if (pose) {
      const i = this.bodies.indexOf(u);
      if (i >= 0) this.bodies.splice(i, 1);
      u.body = null;
      this.outside(() => wb.pose(u, pose));
    } else this.outside(() => wb.settled(u));
    if (!this.wrecks.some(k => k.W === u)) {
      const g = this.sky.ground(h.position.x, h.position.y);
      this.wrecks.push({ W: u, until: this.tick + Math.round(SPACE.fall.life / SPACE.tick), sink: g - (u.hitRadius || 40) * 1.5 });
    }
  }

  // The host's resting pose of a piece (multiplayer): taken now, or when this screen's piece comes down.
  poseFor(key, P) {
    const u = this.pieces.get(key);
    if (!u) {
      this.pending.set(key, P);
      return;
    }
    this.settle(u, P);
  }

  stepWrecks(dt) {
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const k = this.wrecks[i];
      if (this.tick < k.until) continue;
      k.W.holder.position.z -= dt * SPACE.fall.sink;
      if (k.W.holder.position.z < k.sink) {
        k.W.gone = true;
        k.W.holder.parent?.remove(k.W.holder);
        this.pieces.delete(k.W.skyKey);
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
      // a bolt between fighters is drawn in their (spread, lowered) layer; one between a fighter and a ship up in
      // the plane passes from one to the other on its way
      const inv = 1 / p.speed,
        T = p.target && p.target.x !== undefined ? p.target : null,
        k0 = this.kOf(p.owner),
        k1 = T ? this.kOf(T) : k0;
      let k = k0,
        kStep = 0;
      const step = 20;
      if (k1 !== k0 && T && p.sx !== undefined) {
        const a = Math.hypot(p.x - p.sx, p.y - p.sy, p.z - p.sz),
          c = Math.hypot(T.x - p.x, T.y - p.y, T.z - p.z),
          L = Math.max(1, a + c);
        k = k0 + ((k1 - k0) * a) / L;
        kStep = ((k1 - k0) * step) / L;
      }
      const m1 = this.layer(p.x, p.y, p.z, k, _a),
        m2 = this.layer(p.x + p.vx * inv * step, p.y + p.vy * inv * step, p.z + p.vz * inv * step, k + kStep, _b),
        at = this.toLand(m1.x, m1.y, m1.z),
        grow = this.grow(k);
      this.dirToLand(m2.x - m1.x, m2.y - m1.y, m2.z - m1.z, d).normalize();
      (L.kite ? kites : beams).add(at.x, at.y, at.z, d.x, d.y, d.z, (p.length || 10) * K * grow, (p.width || 3) * K * Math.sqrt(grow), L);
      if (near) near.push({ x: at.x, y: at.y, z: at.z, P: p.def, L: { laser: L }, long: (p.length || 10) * K });
    }
  }

  // The fighters' layer: a point of the space battle as drawn among the fighters, k of the way there (0: where the
  // space battle has it, as for the warships; 1: spread round the dogfight's middle and lowered to the dogfight
  // height). out in space coordinates.
  layer(x, y, z, k, out) {
    const O = this.O,
      A = this.A || O,
      W = SPACE.warship,
      s = SPACE.spread,
      // the warships' place (k = 0: round their duel's place on its map edge) and the fighters' (k = 1)
      D = this.duelAt(x, y),
      dx = (x - D.G.x) * W.spread,
      dy = (y - D.G.y) * W.spread,
      wx = D.H.x + dx * D.c - dy * D.s,
      wy = D.H.y + dx * D.s + dy * D.c,
      wz = z + W.lift / this.K,
      fx = A.x + (x - A.x) * s,
      fy = A.y + (y - A.y) * s,
      fz = z - (this.dropS || 0);
    return out.set(wx + (fx - wx) * k, wy + (fy - wy) * k, wz + (fz - wz) * k);
  }

  // The duel a point of the space battle belongs to (the nearest duel place), with where it is drawn: H, its map
  // edge's middle in the space battle's own frame (so the placement over the battlefield then applies), and the
  // turn (c, s) that lays the duel's line along that edge.
  duelAt(x, y) {
    const L = this.duelsDrawn;
    let best = L[0],
      bd = Infinity;
    for (const D of L) {
      const d = (D.G.x - x) ** 2 + (D.G.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = D;
      }
    }
    return best;
  }

  // how much larger things are drawn in the layer at k (warships' size at 0, fighters' at 1)
  grow(k) {
    return SPACE.warship.size + (SPACE.spread - SPACE.warship.size) * k;
  }

  // A warship drawn in its place, at its drawn size (a ship arriving from hyperspace keeps the size the jump
  // gives it until it shows).
  placeShip(u) {
    const m = this.layer(u.x, u.y, u.z, 0, _a);
    u.obj.position.copy(m);
    if (!(u.hyper && !u.hyper.shown)) u.obj.scale.setScalar((u.scale || 1) * SPACE.warship.size);
    u.obj.updateMatrix();
  }

  // how far into the fighters' layer a ship is drawn: a fighter's dive into it after launch, nothing for the rest
  kOf(u) {
    return u && u.isFighter ? u.skyK || 0 : 0;
  }

  // the layer at a point: the ship being killed there, else the nearest fighter close by
  kNear(x, y, z) {
    const k = this.killing;
    if (k) return this.kOf(k);
    let best = 0,
      bd = 60 * 60;
    for (const u of this.w.units) {
      if (!u.isFighter || u.dead) continue;
      const d = (u.x - x) ** 2 + (u.y - y) ** 2 + (u.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = u.skyK || 0;
      }
    }
    return best;
  }

  burstAt(burst, file, x, y, z, k, scale) {
    const m = this.layer(x, y, z, k, _a);
    burst(file, m.x, m.y, m.z, scale * this.grow(k));
  }

  // The dogfight's middle follows the fighters (inside a step, from the space battle: the same on every screen).
  follow() {
    let x = 0,
      y = 0,
      n = 0;
    for (const u of this.w.units)
      if (u.isFighter && !u.dead) {
        x += u.x;
        y += u.y;
        n++;
      }
    const A = (this.A ||= { x: this.O.x, y: this.O.y });
    if (!n) return;
    A.x += (x / n - A.x) * SPACE.follow;
    A.y += (y / n - A.y) * SPACE.follow;
  }

  // A fighter drawn in the fighters' layer (diving into it after launch), at its true size, clear of the ground.
  placeFighter(u) {
    if (u.skyBorn === undefined) {
      u.skyBorn = this.tick;
      const R = u.model?.radius;
      if (R > 0) u.skyScale = (SPACE.fighterSize[shipClass(u.type) === 1 ? 'bomber' : 'fighter'] || 40) / (R * this.K);
    }
    if (u.skyScale && u.obj.scale.x !== u.skyScale && !u.hyper) u.obj.scale.setScalar(u.skyScale);
    const t = Math.min(1, (this.tick - u.skyBorn) / (SPACE.lowIn / SPACE.tick)),
      e = t * t * (3 - 2 * t),
      from = u.skyFrom || u.squad?.skyFrom,
      m = this.layer(u.x, u.y, u.z, 1, _a);
    // a fighter is in the fighters' layer; a fresh one is drawn flying there from the hull it launched from
    u.skyK = 1;
    if (from && e < 1) m.lerpVectors(from, _c.copy(m), e);
    const at = this.toLand(m.x, m.y, m.z, _b),
      clear = at.z - this.sky.ground(at.x, at.y) - SPACE.fighterFloor;
    if (clear < 0) m.z -= clear / this.K;
    u.obj.position.copy(m);
    u.obj.updateMatrix();
  }

  lower() {
    for (const u of this.w.units) if (!u.dead && u.obj) u.isFighter ? this.placeFighter(u) : this.placeShip(u);
  }

  // Where a side's strafing craft come from: under its capital ship (or any warship it has up there).
  launchPoint(side) {
    if (!this.ready) return null;
    const p = this.plan.find(p => p.S.side === side);
    const live = p && (p.live || []).filter(l => !l.e.dead && !l.e.hyper && !l.e.isSquad);
    if (!live || !live.length) return null;
    const best = live.find(l => l.kind === 'capital') || live[0],
      u = best.e,
      m = this.layer(u.x, u.y, u.z, 0, _b),
      at = this.toLand(m.x, m.y, m.z, new THREE.Vector3());
    at.z -= (u.height || 100) * 0.5 * this.K * SPACE.warship.size + 70;
    return at;
  }

  // every settled piece's pose, for a player joining late
  poses() {
    const out = [];
    for (const [key, u] of this.pieces) if (!u.body && !u.gone && u.holder) out.push([key, ...poseOf(u.holder)]);
    return out;
  }

  dispose() {
    this.gone = true;
    this.outer.parent?.remove(this.outer);
    for (const f of this.fallers) {
      f.done = true;
      f.obj.parent?.remove(f.obj);
    }
    for (const u of this.bodies) u.holder.parent?.remove(u.holder);
    for (const k of this.wrecks) {
      k.W.gone = true;
      k.W.holder.parent?.remove(k.W.holder);
    }
    this.fallers.length = this.wrecks.length = this.bodies.length = 0;
  }
}

// a holder's pose as sent: position and quaternion, rounded
export function poseOf(h) {
  const r = v => Math.round(v * 100) / 100,
    q = v => Math.round(v * 1e5) / 1e5;
  return [r(h.position.x), r(h.position.y), r(h.position.z), q(h.quaternion.x), q(h.quaternion.y), q(h.quaternion.z), q(h.quaternion.w)];
}
