// Connects the pilot AI (pilotai/) to this engine: it writes the battle down for the AI once a step, asks it what each craft
// does, and puts the answers back on the game's own ships and squadrons. Nothing else of ours talks to the AI's core, and
// the core knows nothing of World or Unit.
//
// What it reads: World (time, units, squads, projectiles, players, map limits, sfScenery, who flies what), Unit, its fstate
// and hardpoints, Squad (mode, order, target, sfLeash, sfPairAt...), and the tables of sfdifficulty.js and sfdefs.js.
// What it writes: a craft's fstate.fotg (its pilot's state), partner, boostBlend and aimHp, and through sfcruise.js cruise;
// a squadron's sfPairs; and a guided shot that is shaken off loses its target.
import { sbfThrottle } from './sflog.js';
import { humanRow, skillOf } from './sfdifficulty.js';
import { meshHitNormal, solidOf } from './collmesh.js';
import { cruiseSpeed, stepCruise } from './sfcruise.js';
import { safeFloorAt } from './sffloor.js';
import { floorAhead } from './sfland.js';
import { gunSpeed } from './sfordnance.js';
import { isGun } from './sfheat.js';
import { BOOST_REGEN, boostTankOf, sfCraftFlight } from './sfdefs.js';
import * as AI from './pilotai/index.js';

const { SHIP_ROLE, ROLE_PROFILES } = AI;

// Soft Z-axis leash around the tactical plane (keeps dogfights genuinely 3D while ensuring RTS selection
// boxes and AoE abilities still register reliably).
// A Fleet Battle, whose capital ships are stacked at different heights, widens it (setZLeash); every other battle uses
// these. Live bindings: importers see the current values.
export const Z_LEASH_DEFAULT = 520;
export let Z_LEASH_MIN = -Z_LEASH_DEFAULT;
export let Z_LEASH_MAX = Z_LEASH_DEFAULT;
export function setZLeash(half = Z_LEASH_DEFAULT) {
  Z_LEASH_MIN = -half;
  Z_LEASH_MAX = half;
}

export function shipRoleProfile(u) {
  if (u?.squad?.sfAiBomber || u?.sfEventBomber) return ROLE_PROFILES[SHIP_ROLE.BOMBER];
  const t = u?.type;
  if (t && t._sbfRoleProfile) return t._sbfRoleProfile;
  const name = String(t?.name || '').toUpperCase();
  const cats = t?.categories?.();
  let p = ROLE_PROFILES[SHIP_ROLE.FIGHTER];
  if (/BOMBER|Y[-_ ]?WING|B[-_ ]?WING|SKIPRAY/.test(name) || cats?.has('BOMBER')) p = ROLE_PROFILES[SHIP_ROLE.BOMBER];
  else if (/INTERCEPTOR|A[-_ ]?WING|TIE[-_ ]?FIGHTER|TIE[-_ ]?SCOUT|V[-_ ]?WING|Z[-_ ]?95|STARVIPER/.test(name))
    p = ROLE_PROFILES[SHIP_ROLE.INTERCEPTOR];
  if (t) t._sbfRoleProfile = p;
  return p;
}

// Bomber hardpoint priority: a Deep Strike target's key systems (its objective) first, in their own order
// (sfdeepstrike.js markSystems), then Shield Generators -> Hangars -> Heavy Weapons -> the rest.
class Hardpoint extends AI.Part {
  constructor(h) {
    super(h);
    const name = String(h.def?.name || h.type || '').toUpperCase();
    this.kind = /SHIELD/.test(name) ? 4 : /HANGAR|FIGHTER/.test(name) ? 3 : /TURBO|ION|HEAVY|LASER|CONCUSSION|TORP/.test(name) ? 2 : 1;
  }
}

// How fast the shots it aims fly: its weapon's, or (a craft whose guns are hardpoints, as a mod's are) its guns'; in the
// Starfighter modes a fighter's gun shots fly faster, as sim.js launch fires them, and it leads them at that speed.
function unitProjectileSpeed(u, world) {
  const proj = u.weapon?.proj || u.sfGun?.proj || u.hardpoints?.find(h => h.isWeapon && h.alive && isGun(h.proj))?.proj;
  const s = proj ? gunSpeed(u, proj) * 30 : 0;
  if (!(s > 0)) return 900;
  return world?.starfighterMode && u.isFighter && isGun(proj) ? s * 1.55 : s;
}

const _landN = { x: 0, y: 0, z: 1 };
const NO_SHOTS = [],
  NO_PARTS = [];
const SWEEP = 64; // (steps between clearings of the dead from the lists)

// One battle's side of it: the record of each ship and squadron, and the host the AI asks (situation.js Battle).
class Bridge {
  constructor() {
    this.world = null;
    this.B = new AI.Battle(this);
    this.bodies = new Map(); // Unit -> Body
    this.squads = new Map(); // Squad -> its record
    this.sectors = new WeakMap(); // a pair's entry in squad.sfPairAt -> Sector
    this.hardpoints = new WeakMap(); // Unit -> its Hardpoints
    this.task = new AI.Task();
    this.pilotPlaces = new Map(); // player -> where they are, or were until they fly again
    this.inPass = false; // between beginDecisions and endDecisions the records are up to date
    this.partnersMoved = false; // the game has changed who fights whom since they were read
    this.looked = false;
    this.player = undefined; // whose difficulty was read last, and what it was
    this.row = null;
    this.shots = { map: new Map(), at: NaN, of: null, n: 0, last: null };
    this.order = { gx: 0, gy: 0, gz: 0, want: 0, turnFactor: 0, fireAt: null, loopAllowed: false, modeTag: 'form' };
    this.flight = { top: 0, ready: false, load: 0, boosting: false, firing: false };
  }

  // --- the records

  body(u) {
    if (!u) return null;
    let c = this.bodies.get(u);
    if (!c) {
      this.bodies.set(u, (c = new AI.Body(u)));
      if (u.isFighter !== false) {
        const f = sfCraftFlight(u.type);
        c.pace = f.pace;
        c.yaw = f.yaw;
        c.tank = boostTankOf(u.type);
      }
      this.fill(c);
    }
    return c;
  }

  squad(s) {
    if (!s) return null;
    let q = this.squads.get(s);
    if (!q) {
      this.squads.set(s, (q = new AI.Squad(s)));
      this.fillSquad(q);
    }
    return q;
  }

  // A ship's or a squadron's.
  any(t) {
    return !t ? null : t.isSquad ? this.squad(t) : this.body(t);
  }

  fill(c) {
    const u = c.ref,
      p = u.player;
    c.dead = !!u.dead;
    c.isFighter = u.isFighter;
    c.isStation = !!u.isStation;
    c.id = u.id || 0;
    c.team = p?.team;
    c.neutral = !!p && !(p.id >= 0);
    c.x = u.x;
    c.y = u.y;
    c.z = u.z || 0;
    c.heading = u.heading || 0;
    c.pitch = u.pitch || 0;
    c.roll = u.roll || 0;
    c.speed = u.speed || 0;
    c.hitRadius = u.hitRadius || 0;
    const j = u.hyper;
    c.jumping = !!j;
    if (u.isFighter !== false) this.fillCraft(c, u);
    if (u.isFighter) return;
    c.hitA = u.hitA || 0;
    c.hitB = u.hitB || 0;
    c.hitC = u.hitC || 0;
    c.hitZ = u.hitZ || 0;
    c.arriving = !!j && !j.out && c.hitRadius >= 55;
    if (c.arriving) {
      c.arriveX = j.tx;
      c.arriveY = j.ty;
      c.arriveH = j.h;
    }
  }

  fillCraft(c, u) {
    const w = this.world,
      st = u.fstate,
      from = u.hitFrom;
    c.squad = u.squad ? this.squad(u.squad) : null;
    c.member = u.member ?? 0;
    c.pilotable = !!st;
    c.flown = w.isPossessed ? w.isPossessed(u) : !!(w.possessedEntityId && u.id === w.possessedEntityId);
    c.cloaked = !!u.cloaked;
    c.withdrawing = !!(u.retreatFlight || u.sfDrone); // (a practice drone takes no targets either: sfacademy.js)
    c.maxSpeed = u.maxSpeed;
    c.turnRate = u.turnRate;
    c.health = (u.health ?? u.hp ?? 0) + (u.shield || 0);
    c.fullHealth = (u.maxHealth || u.maxHp || 1) + (u.maxShield || 0);
    c.hitAt = u.lastHitTime ?? -99;
    c.hitBy = from && !from.dead && !from.isSquad ? this.body(from) : null;
    c.role = shipRoleProfile(u);
    if (u.player !== this.player || !this.row) {
      this.player = u.player;
      this.row = skillOf(w, u);
    }
    c.skill = this.row;
    c.skillVsHuman = humanRow(this.row);
    c.course = st?.course && w.time - st.courseAt < 0.1 ? st.course : null;
    c.cruising = st?.cruise?.speed > 0;
    c.partner = this.body(st?.partner);
    c.fg = st?.fotg || null;
  }

  fillSquad(q) {
    const s = q.ref,
      o = s.order;
    q.id = s.id || 0;
    q.team = s.player?.team;
    q.neutral = !!s.player && s.player.id < 0;
    q.dead = !!s.dead;
    q.fighters.length = 0;
    if (s.fighters) for (const f of s.fighters) q.fighters.push(this.body(f));
    q.mode = s.mode;
    q.direct = !!s.direct;
    q.order = o?.kind || null;
    q.orderTarget = this.any(o?.target);
    q.target = this.any(s.target);
    q.aim = s.aim || null;
    q.goal = s.goal || null;
    q.about = s.about || null;
    q.leash = s.sfLeash || null;
  }

  // Everything, once a step (or whenever the AI is asked something outside a step's decisions).
  refresh() {
    const w = this.world,
      B = this.B;
    this.clock();
    B.filled++;
    this.row = null;
    this.partnersMoved = false;
    const sweep = B.filled % SWEEP === 0;
    for (const [u, c] of this.bodies) {
      // (what is dead has nothing more to say)
      if (!c.dead) this.fill(c);
      else if (sweep) this.bodies.delete(u);
    }
    for (const [s, q] of this.squads) {
      if (!q.dead) this.fillSquad(q);
      else if (sweep) this.squads.delete(s);
    }
    B.listed = !!w.squads?.length;
    B.squads.length = B.ships.length = B.rocks.length = 0;
    for (const s of w.squads || NO_PARTS) if (s && !s.dead) B.squads.push(this.squad(s));
    for (const u of w.units || NO_PARTS)
      if (!u.dead && !u.isFighter && !u.isSquad && (u.isStation || (u.hitRadius || 0) >= 55)) B.ships.push(this.body(u));
    // the map's decorations: those with solid meshes are asked for by solidAhead, the others are steered round as hulls are
    const scenery = B.starfighter ? w.sfScenery : null;
    B.solids = scenery?.length > 0 || !!(B.starfighter && w.sfLand);
    if (scenery) for (const o of scenery) if (o.hitRadius >= 55 && !(o.rawModel && o.sfInv)) B.rocks.push(this.body(o));
    this.fillPilots();
  }

  clock() {
    const w = this.world,
      B = this.B;
    B.time = w.time;
    B.starfighter = !!w.starfighterMode;
    B.zMin = Z_LEASH_MIN;
    B.zMax = Z_LEASH_MAX;
    B.minX = w.min?.x ?? -Infinity;
    B.minY = w.min?.y ?? -Infinity;
    B.maxX = w.max?.x ?? Infinity;
    B.maxY = w.max?.y ?? Infinity;
    B.boostRegen = BOOST_REGEN;
  }

  // Where each person flying is, on whichever page.
  fillPilots() {
    const w = this.world,
      B = this.B;
    for (const at of B.pilots) at.craft = null;
    if (!B.starfighter || !w.possessedByPlayer?.size) return;
    for (const [player, id] of w.possessedByPlayer) {
      const u = id && w.units.find(x => x.id === id);
      if (!u || u.dead) continue;
      let at = this.pilotPlaces.get(player);
      if (!at) {
        this.pilotPlaces.set(player, (at = { x: 0, y: 0, craft: null }));
        B.pilots.push(at);
      }
      at.x = u.x;
      at.y = u.y;
      at.craft = this.body(u);
    }
  }

  // Ready to answer something about the battle as it is now.
  ready() {
    if (!this.inPass) this.refresh();
    else if (this.partnersMoved) {
      this.partnersMoved = false;
      for (const c of this.bodies.values()) if (!c.dead && c.pilotable) c.partner = this.body(c.ref.fstate.partner);
    }
  }

  // --- one craft's decision

  decide(u, dt, ctx) {
    this.ready();
    const T = this.task,
      c = this.body(u),
      st = u.fstate;
    T.squad = this.squad(ctx.squad);
    T.lead = this.body(ctx.lead);
    T.mode = ctx.mode;
    T.tgt = this.any(ctx.tgt);
    T.top = ctx.top;
    T.low = ctx.low;
    T.gzBase = ctx.gzBase;
    T.protectUnit = this.body(ctx.protectUnit);
    T.exactTarget = this.body(ctx.exactTarget);
    this.looked = false;
    const o = AI.flyPilot(this.B, c, dt, T);
    if (this.looked) {
      st.partner = c.partner ? c.partner.ref : null;
      st.boostBlend = c.boostBlend;
      if (c.aimPart !== undefined) st.aimHp = c.aimPart ? c.aimPart.ref : null;
      for (let i = 0; i < T.shotCount; i++) {
        const shot = T.shots[i];
        if (!shot.shaken) continue;
        shot.ref.target = null;
        shot.ref.targetHp = null;
        shot.ref.scan = 0;
      }
      const q = T.squad;
      if (q?.pairsNew) {
        q.pairsNew = false;
        q.ref.sfPairs = q.pairs.map(pair => pair.map(f => f.ref));
      }
    }
    if (!o) {
      // (the game's own dogfight may take it from here, and pair craft up itself)
      if (T.tgt?.isSquad) this.partnersMoved = true;
      return null;
    }
    const r = this.order;
    r.gx = o.gx;
    r.gy = o.gy;
    r.gz = o.gz;
    r.want = o.want;
    r.turnFactor = o.turnFactor;
    r.fireAt = o.fireAt ? o.fireAt.ref : null;
    r.loopAllowed = o.loopAllowed;
    r.modeTag = o.modeTag;
    return r;
  }

  // --- what the AI asks for (situation.js Battle)

  sees(u, e) {
    const w = this.world,
      p = u.ref.player;
    return !w.canSee || !p || w.canSee(p, e.ref);
  }

  look(c, T) {
    const w = this.world,
      u = c.ref,
      st = u.fstate,
      fly = w.flight(u),
      q = T.squad;
    this.looked = true;
    c.strafe = fly.strafe;
    c.follow = fly.follow;
    c.torpsReady = u.sfLoad !== undefined ? u.sfLoad > 0 : (st.aiTorpCd ?? 99) <= 3.5;
    // (a Deep Strike strike: kept as far off as other craft, its bombers never got near enough to a big Starbase to fire)
    c.pressHome = u.sfLoad > 0;
    c.boostBlend = st.boostBlend || 0;
    c.aimPart = undefined;
    // (a Fleet Battle wingman pair's own sector: sfai.js pairSectors, pairFoes)
    const P = this.B.starfighter && q && !q.direct && q.leash && c.fg.pair ? q.ref.sfPairAt?.[c.fg.pair[0].id] : null;
    c.sector = P ? this.sector(P) : null;
    this.fillShots(u, T);
  }

  sector(P) {
    let s = this.sectors.get(P);
    if (!s) this.sectors.set(P, (s = new AI.Sector()));
    s.x = P.x;
    s.y = P.y;
    s.z = P.z || 0;
    s.r = P.r;
    s.foe = this.any(P.foe);
    return s;
  }

  fillShots(u, T) {
    const list = this.missilesAt(u),
      team = u.player?.team;
    let n = 0;
    for (const p of list) {
      if (p.dead || p.target !== u) continue;
      if (team !== undefined && (p.team ?? p.owner?.team) === team) continue;
      const s = (T.shots[n] ||= new AI.Shot());
      n++;
      s.ref = p;
      s.id = p.id || Math.round((p.x + p.y) * 0.1);
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
      s.vx = p.vx || 0;
      s.vy = p.vy || 0;
      s.speed = p.speed || 0;
      s.homing = !!p.homing;
      s.tracking = p.track?.t === u;
      // (in the starfighter modes the break has to do it: sfordnance.js)
      s.loses = !p.seek && !!p.homing;
      s.shaken = false;
    }
    T.shotCount = n;
  }

  // The guided shots in flight at a craft. Filed once a step; shots fired since are added on, so a battle with a thousand
  // shots in the air is not read again for every craft. Anything else that changed the list since files it all again.
  missilesAt(u) {
    const list = this.world.projectiles,
      F = this.shots,
      n = list ? list.length : 0;
    if (!n) return NO_SHOTS;
    const kept = F.at === this.world.time && F.of === list && F.n <= n && (F.n === 0 || list[F.n - 1] === F.last);
    if (!kept || F.n !== n) {
      if (!kept) F.map.clear();
      for (let i = kept ? F.n : 0; i < n; i++) {
        const p = list[i];
        if (!p || !p.missile || p.dead || !p.target) continue;
        const at = F.map.get(p.target);
        if (at) at.push(p);
        else F.map.set(p.target, [p]);
      }
      F.at = this.world.time;
      F.of = list;
      F.n = n;
      F.last = list[n - 1];
    }
    return F.map.get(u) || NO_SHOTS;
  }

  newPilot(c) {
    c.ref.fstate.fotg = c.fg;
  }

  shotSpeed(c) {
    return unitProjectileSpeed(c.ref, this.world);
  }

  gunsAllRound(c) {
    const u = c.ref;
    return !!u.weapon && !u.type?.bool?.('Fires_Forward') && this.world.fireConeOf?.(u).yaw > 3;
  }

  parts(ship) {
    const hps = ship.ref.hardpoints;
    if (!hps?.length) return NO_PARTS;
    let list = this.hardpoints.get(ship.ref);
    if (!list) this.hardpoints.set(ship.ref, (list = []));
    for (let i = 0; i < hps.length; i++) {
      const h = hps[i];
      if (list[i]?.ref !== h) list[i] = new Hardpoint(h || {});
      const part = list[i];
      part.alive = !!h?.alive;
      part.objective = !!h?.sfObjective;
      part.worth = part.objective ? 5 + (h.sfObjectiveRank || 0) : part.kind;
    }
    list.length = hps.length;
    return list;
  }

  partPlace(part, out) {
    const h = part.ref;
    if (typeof h.worldPos !== 'function') return false;
    const at = h.worldPos(out);
    if (at && at !== out) {
      out.x = at.x;
      out.y = at.y;
      out.z = at.z;
    }
    return !!at;
  }

  solidAhead(c, P) {
    let best = Infinity,
      way = null;
    for (const o of this.world.sfScenery || NO_PARTS) {
      if (!o || o.hitRadius < 55 || !o.rawModel || !o.sfInv) continue;
      const reach = o.hitRadius + P.reach + 40,
        ex = P.x - o.x,
        ey = P.y - o.y,
        ez = P.z - (o.z || 0);
      if (ex > reach || ex < -reach || ey > reach || ey < -reach || ez > reach || ez < -reach) continue;
      const mesh = solidOf(o.rawModel);
      if (!mesh) continue;
      const inv = o.sfInv,
        k = P.wing;
      let hit = castRay(mesh, inv, P.x, P.y, P.z, P.vx, P.vy, P.vz);
      if (missed(hit)) hit = castRay(mesh, inv, P.x + P.rx, P.y + P.ry, P.z, P.vx * k, P.vy * k, P.vz * k);
      if (missed(hit)) hit = castRay(mesh, inv, P.x - P.rx, P.y - P.ry, P.z, P.vx * k, P.vy * k, P.vz * k);
      if (missed(hit) && P.goal) hit = castRay(mesh, inv, P.x, P.y, P.z, P.gx, P.gy, P.gz);
      if (missed(hit) || hit >= best) continue;
      best = hit;
      way = inv;
      _best.x = _normal.x;
      _best.y = _normal.y;
      _best.z = _normal.z;
    }
    // (a land map's ground, and what stands on it)
    const land = this.world.sfLand;
    if (land) {
      const k = P.wing,
        ray = (x, y, z, vx, vy, vz) => land.hit(x, y, z, x + vx, y + vy, z + vz, _landN);
      let t = ray(P.x, P.y, P.z, P.vx, P.vy, P.vz);
      if (t < 0) t = ray(P.x + P.rx, P.y + P.ry, P.z, P.vx * k, P.vy * k, P.vz * k);
      if (t < 0) t = ray(P.x - P.rx, P.y - P.ry, P.z, P.vx * k, P.vy * k, P.vz * k);
      if (t < 0 && P.goal) t = ray(P.x, P.y, P.z, P.gx, P.gy, P.gz);
      if (t >= 0 && t < best) {
        P.nx = _landN.x;
        P.ny = _landN.y;
        P.nz = _landN.z;
        return t;
      }
    }
    if (!way) return Infinity;
    // Transform local outward surface normal back to world space (sfInv's upper 3x3 transpose, normalized).
    const nx = way[0] * _best.x + way[1] * _best.y + way[2] * _best.z,
      ny = way[4] * _best.x + way[5] * _best.y + way[6] * _best.z,
      nz = way[8] * _best.x + way[9] * _best.y + way[10] * _best.z,
      d = Math.hypot(nx, ny, nz) || 1;
    P.nx = nx / d;
    P.ny = ny / d;
    P.nz = nz / d;
    return best;
  }

  floorAt(x, y) {
    return safeFloorAt(this.world, x, y);
  }

  floorAhead(c, gx, gy) {
    const land = this.world.sfLand;
    return land ? floorAhead(land, c.x, c.y, c.z, gx, gy, Math.max(500, (c.ref.speed || 0) * 3)) : -Infinity;
  }

  // Over a land map: whether craft c is lower than AI craft keep to by themselves.
  isLow(c) {
    const land = this.world.sfLand;
    return !!land && c.z < land.floorAt(c.x, c.y);
  }

  // Whether nothing stands within `room` of the straight way from `at` along (x, y, z), a unit way, for `far`.
  open(at, x, y, z, far, room) {
    const land = this.world.sfLand,
      h = Math.hypot(x, y) || 1,
      sx = (-y / h) * room * 0.7,
      sy = (x / h) * room * 0.7;
    for (let k = 0; k < 3; k++) {
      const a = k === 2 ? -1 : k,
        fx = at.x + sx * a,
        fy = at.y + sy * a;
      if (land.hit(fx, fy, at.z, fx + x * far, fy + y * far, at.z - (a ? 0 : room) + z * far) >= 0) return false;
    }
    return true;
  }

  // Whether c can go where `o` has it go, however low that is: the way there and the way its nose points must be open.
  clearLow(c, o) {
    if (!this.world.sfLand) return false;
    const room = c.skill.lowClear,
      v = Math.max(120, c.ref.speed || 0),
      dx = o.gx - c.x,
      dy = o.gy - c.y,
      dz = o.gz - c.z,
      d = Math.hypot(dx, dy, dz) || 1,
      p = c.ref.pitch || 0,
      cp = Math.cos(p);
    return this.open(c, dx / d, dy / d, dz / d, Math.min(d, v * 1.8), room) && this.open(c, Math.cos(c.heading) * cp, Math.sin(c.heading) * cp, Math.sin(p), v * 1.1, room);
  }

  // Turns `o` toward cover from `by`, if any is near: a way on, then a turn behind something that hides c from whoever
  // follows it there. False: there is none.
  takeCover(c, by, fg, o) {
    const land = this.world.sfLand,
      now = this.world.time;
    if (!land) return false;
    const room = c.skill.lowClear,
      sharp = c.skill.cover, // (how steeply it dives for it, and how hard it takes the corner)
      v = Math.max(120, c.ref.speed || 0),
      low = (x, y, from, far) => Math.max(land.surfaceAt(x, y) + room * 1.3, from - far * (0.35 + 0.5 * sharp)),
      to = fg.coverTo;
    if (to && Math.hypot(to.x - c.x, to.y - c.y) < v * 0.5) fg.coverTo = to.then;
    if (!(fg.coverLook > now) && !(fg.coverTo && !fg.coverTo.then)) {
      fg.coverLook = now + 0.4;
      fg.coverTo = null;
      const leg = v * 1.05,
        A = { x: 0, y: 0, z: 0, then: null };
      let best = 0;
      for (let k = -3; k <= 3; k++) {
        const h = c.heading + k * 0.34;
        A.x = c.x + Math.cos(h) * leg;
        A.y = c.y + Math.sin(h) * leg;
        A.z = low(A.x, A.y, c.z, leg);
        if (Math.abs(A.x) > land.halfX || Math.abs(A.y) > land.halfY) continue;
        const d = Math.hypot(leg, A.z - c.z);
        if (!this.open(c, (A.x - c.x) / d, (A.y - c.y) / d, (A.z - c.z) / d, d, room)) continue;
        for (let t = -2; t <= 2; t++) {
          if (!t) continue;
          const q = h + Math.sign(t) * (Math.abs(t) === 1 ? 0.8 : 1.35),
            x = A.x + Math.cos(q) * leg,
            y = A.y + Math.sin(q) * leg,
            z = low(x, y, A.z, leg);
          if (Math.abs(x) > land.halfX || Math.abs(y) > land.halfY) continue;
          // (hidden from where the pursuer will be, about here, and better from where it is too)
          if (land.hit(c.x, c.y, c.z, x, y, z) < 0) continue;
          const mark = 1 + (land.hit(by.x, by.y, by.z, x, y, z) >= 0 ? 0.4 : 0) + Math.min(1, (land.floorAt(x, y) - z) / 400) * 0.4 + (Math.abs(t) - 1) * 0.2;
          if (mark <= best) continue;
          const e = Math.hypot(leg, z - A.z);
          if (!this.open(A, (x - A.x) / e, (y - A.y) / e, (z - A.z) / e, e, room)) continue;
          best = mark;
          fg.coverTo = { x: A.x, y: A.y, z: A.z, then: { x, y, z, then: null } };
        }
      }
    }
    const at = fg.coverTo;
    if (!at) return false;
    o.gx = at.x;
    o.gy = at.y;
    o.gz = at.z;
    o.turnFactor = Math.max(o.turnFactor || 0, (c.skill.evadeTurnCap ?? 0.72) * (0.6 + 0.4 * sharp));
    return true;
  }

  cruiseSpeed(c, top) {
    return cruiseSpeed(c.ref, top);
  }

  cruise(c, dt, top, ready, load, boosting, firing) {
    const f = this.flight;
    f.top = top;
    f.ready = ready;
    f.load = load;
    f.boosting = boosting;
    f.firing = firing;
    return stepCruise(this.world, c.ref, dt, f);
  }

  note(what, c, a, b) {
    const id = c.id;
    if (what === 'retreat')
      sbfThrottle(`retreat-${id}`, 1000, 'FotGAI', `fighter ${id} outnumbered, falling back`, { foes: a, friends: b });
    else if (what === 'break')
      sbfThrottle(`atk-break-${id}`, 1000, 'FotGAI', `fighter ${id} breaking off capital attack run`, { dist: Math.round(a) });
    else if (what === 'attack')
      sbfThrottle(`atk-in-${id}`, 1000, 'FotGAI', `fighter ${id} starting capital attack run`, { dist: Math.round(a) });
    else sbfThrottle(`stalemate-${id}`, 1000, 'FotGAI', `fighter ${id} breaking stalemate into climb`, { dist: Math.round(a) });
  }
}

const _normal = { x: 0, y: 0, z: 0 },
  _best = { x: 0, y: 0, z: 0 };
const missed = hit => hit === null || hit < 0 || hit > 1;

// How far along a ray a mesh is, in the mesh's own space; the way it faces there in `_normal`.
function castRay(mesh, inv, ox, oy, oz, vx, vy, vz) {
  _normal.x = _normal.y = _normal.z = 0;
  return meshHitNormal(
    mesh,
    inv[0] * ox + inv[4] * oy + inv[8] * oz + inv[12],
    inv[1] * ox + inv[5] * oy + inv[9] * oz + inv[13],
    inv[2] * ox + inv[6] * oy + inv[10] * oz + inv[14],
    inv[0] * vx + inv[4] * vy + inv[8] * vz,
    inv[1] * vx + inv[5] * vy + inv[9] * vz,
    inv[2] * vx + inv[6] * vy + inv[10] * vz,
    _normal
  );
}

// (kept on the world, so a copy of one that shares its ships shares it too)
function bridgeOf(world) {
  const b = (world._pilotAI ||= new Bridge());
  b.world = world;
  return b;
}

// --- what the rest of the game calls ---------------------------------------------------------------------------

/**
 * One AI craft's decision over step `dt`. `ctx`: its squadron (`squad`, `lead`, `mode`), what it is sent at (`tgt`), its
 * fastest and slowest (`top`, `low`), the height it keeps (`gzBase`), and at will `protectUnit` and `exactTarget`.
 * Returns `{ gx, gy, gz, want, turnFactor, fireAt, loopAllowed, modeTag }` (the same object every time), or `null` if the
 * game's own flying should handle this fighter.
 */
export const evaluateFotGFlightAI = (world, u, dt, ctx) => bridgeOf(world).decide(u, dt, ctx);

// Around a step's decisions (FighterDecisions.run).
export function beginDecisions(world) {
  const b = bridgeOf(world);
  b.inPass = false;
  b.refresh();
  b.inPass = true;
  AI.beginStep(b.B);
}

export function endDecisions(world) {
  const b = bridgeOf(world);
  AI.endStep(b.B);
  b.inPass = false;
}

// A person's craft has flown its step among those decisions: it may have crashed, or changed course.
export function craftFlown(world, u) {
  const b = bridgeOf(world);
  if (!b.inPass) return;
  b.fill(b.body(u));
  if (u.squad) b.fillSquad(b.squad(u.squad));
}

// An enemy craft threatening `protectedUnit`, or null.
export function findThreatFor(world, fighter, protectedUnit, maxRange) {
  const b = bridgeOf(world);
  b.ready();
  return AI.findThreatFor(b.B, b.body(fighter), b.body(protectedUnit), maxRange)?.ref || null;
}

// The best enemy craft near `fighter`, or null.
export function findLocalDogfightTarget(world, fighter, preferredSquad, maxRange, idx) {
  const b = bridgeOf(world);
  b.ready();
  return AI.findLocalDogfightTarget(b.B, b.body(fighter), b.squad(preferredSquad), maxRange, idx)?.ref || null;
}

// How the fight round a craft stands: { friends, others, close, foes, nearShip }.
export function localOdds(world, u) {
  const b = bridgeOf(world);
  b.clock();
  if (AI.oddsDue(b.B)) b.ready();
  return AI.localOdds(b.B, b.body(u));
}

// Whether a wingman pair is in a fight.
export function pairBusy(world, pair) {
  const b = bridgeOf(world);
  b.clock();
  const bodies = pair.map(f => b.body(f));
  if (!b.inPass)
    for (const c of bodies) {
      b.fill(c);
      if (c.fg?.foe) b.fill(c.fg.foe);
      if (c.fg?.sixThreat) b.fill(c.fg.sixThreat);
      if (c.hitBy) b.fill(c.hitBy);
    }
  return AI.pairBusy(b.B, bodies);
}

// Whether chased craft `u` would run from `six` now.
export function runsFrom(world, u, fg, six, profile) {
  const b = bridgeOf(world);
  b.ready();
  return AI.runsFrom(b.B, b.body(u), fg, b.body(six), profile);
}
