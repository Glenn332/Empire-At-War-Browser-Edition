// Fate of the Galaxy (FotG) + Squadrons/BFII inspired 3D tactical dogfight AI for EaW:BE starfighters.
// Drives 3D flight phases (Formation, Intercept/Pursuit, Extend/Overshoot, Defensive Break, Capital Attack Run)
// with role-based ship personalities (Interceptor / Fighter / Bomber), global local-threat awareness,
// burst-fire cadence, and true 3D altitude bands while preserving vanilla RTS orders & lockstep determinism.

import { sbfThrottle } from './sflog.js';
import { skillOf, skillVs } from './sfdifficulty.js';
import { meshHitNormal, solidOf } from './collmesh.js';
import { cruiseSpeed, stepCruise } from './sfcruise.js';
import { floorAt } from './sffloor.js';
import { courseOf, gunSpeed } from './sfordnance.js';
import { isGun } from './sfheat.js';
import { db } from '../gamedata.js';
import { BOOST_REGEN, boostTankOf, sfCraftFlight } from './sfdefs.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export const FOTG_STATE = {
  FORMATION: 'formation',
  DASH: 'dash',
  INTERCEPT: 'intercept',
  EXTEND: 'extend',
  EVADE: 'evade',
  ATTACK_RUN: 'attack_run',
  RETREAT: 'retreat'
};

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
export const FIRE_CONE_RAD = 9.0 * DEG;

export const FOTG_STALEMATE_TIME = 4.5;
export const FOTG_STALEMATE_DIST = 550;
export const FOTG_GET_AWAY_CHANCE = 0.8;
export const AI_EVADE_COOLDOWN = 4.8;
export const LOCAL_DOGFIGHT_RANGE = 1150;
// Battle awareness: how far a craft counts friends and enemies around it, and how often those counts are redone.
export const ODDS_RANGE = 1500;
const ODDS_EVERY = 0.25;
// Boost: AI craft fly at their ship's top speed at most, faster only on a boost like the player's (visible trail).
// Running from a pursuer (runsFrom): a pilot considers it only with its craft clearly faster than the pursuer's, at
// least RUN_FROM times as fast (a boost ready does not count: the pursuer has one too), runs for RUN_TIME seconds or
// a little more, and stops once RUN_CLEAR away.
const RUN_FROM = 1.1,
  RUN_TIME = 2.4,
  RUN_CLEAR = 1300;
const BOOST_SPEED = 1.3,
  FLAT_OUT = 1.45, // (asking for more than top speed: a boost when one is ready)
  BOOST_TIME = 1.6,
  CRUISE_FROM = 2600, // (a craft cruises to a place further off than this, and slows to its ordinary speed from here in)
  BOOST_COOLDOWN = 6.5;

// Bombers on an attack run: beyond BOMBER_DASH from their aim point they boost; chased, they weave up to BOMBER_WEAVE
// either side of their line at BOMBER_WEAVE_RATE (radians a second); torpedoes are seen BOMBER_MISSILE_REACH times
// further out than other craft see them, and dodged BOMBER_MISSILE_CHANCE more often.
const BOMBER_DASH = 1500,
  BOMBER_WEAVE = 150,
  BOMBER_WEAVE_RATE = 1.7,
  BOMBER_MISSILE_REACH = 1.35,
  BOMBER_MISSILE_CHANCE = 0.25,
  // How much wider than its usual formation a bomber squadron spreads on its way in.
  BOMBER_SPREAD = 2.2;
// A homing shot can be shaken off (see the shaking code) once it is this close: SHAKE_LEAD seconds of its flight,
// and at least SHAKE_MIN.
const SHAKE_LEAD = 0.45,
  SHAKE_MIN = 150;

export const SHIP_ROLE = {
  INTERCEPTOR: 'interceptor',
  FIGHTER: 'fighter',
  BOMBER: 'bomber'
};

const ROLE_PROFILES = {
  [SHIP_ROLE.INTERCEPTOR]: {
    role: SHIP_ROLE.INTERCEPTOR,
    speedScale: 1.04,
    turnMaxRad: 1.22,
    slashDist: 230,
    extendMin: 1.85,
    extendSpan: 0.7,
    burstOn: 1.75,
    burstOff: 0.35,
    altSpan: 320,
    evadeThreshold: 0.14
  },
  [SHIP_ROLE.FIGHTER]: {
    role: SHIP_ROLE.FIGHTER,
    speedScale: 0.98,
    turnMaxRad: 1.06,
    slashDist: 175,
    extendMin: 1.75,
    extendSpan: 0.65,
    burstOn: 1.85,
    burstOff: 0.35,
    altSpan: 260,
    evadeThreshold: 0.16
  },
  [SHIP_ROLE.BOMBER]: {
    role: SHIP_ROLE.BOMBER,
    speedScale: 0.86,
    turnMaxRad: 0.68,
    slashDist: 280,
    extendMin: 2.5,
    extendSpan: 0.95,
    burstOn: 1.9,
    burstOff: 0.55,
    altSpan: 200,
    evadeThreshold: 0.24
  }
};

export function shipRoleProfile(u) {
  if (u?.squad?.sfAiBomber || u?.sfEventBomber) return ROLE_PROFILES[SHIP_ROLE.BOMBER];
  const t = u?.type;
  if (t && t._sbfRoleProfile) return t._sbfRoleProfile;
  const name = String(t?.name || '').toUpperCase();
  const cats = t?.categories?.();
  let p = ROLE_PROFILES[SHIP_ROLE.FIGHTER];
  if (/BOMBER|Y[-_ ]?WING|B[-_ ]?WING|SKIPRAY/.test(name) || cats?.has('BOMBER')) p = ROLE_PROFILES[SHIP_ROLE.BOMBER];
  else if (/INTERCEPTOR|A[-_ ]?WING|TIE[-_ ]?FIGHTER|TIE[-_ ]?SCOUT|V[-_ ]?WING|Z[-_ ]?95|STARVIPER/.test(name)) p = ROLE_PROFILES[SHIP_ROLE.INTERCEPTOR];
  if (t) t._sbfRoleProfile = p;
  return p;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapAngle = a => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
};

// Deterministic pseudo-random in [0, 1) from unit id and world time tick.
function detUnitRand(u, time, salt = 0) {
  let x = ((u.id | 0) * 73856093) ^ ((Math.round(time * 30) | 0) * 19349663) ^ ((salt | 0) * 83492791);
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = (x >>> 16) ^ x;
  return (x >>> 0) / 4294967296;
}

// Finger-Four / V-formation 3D offset in leader-local coordinates (x: forward, y: right, z: up).
export function fingerFourOffset(index, spacingScale = 1.0) {
  if (index <= 0) return { x: 0, y: 0, z: 0 };
  const side = index & 1 ? 1 : -1;
  const rank = Math.ceil(index / 2);
  const back = (-rank * 75 - (index === 2 ? 25 : 0)) * spacingScale;
  const lat = side * (rank * 70 + (index >= 3 ? 30 : 0)) * spacingScale;
  const vert = (index & 1 ? 1 : -1) * (rank * 26) * spacingScale;
  return { x: back, y: lat, z: vert };
}

// Computes 3D wingman slot offset in leader-local coordinates (x: forward, y: right, z: up)
// for formation shape: 0 = Sword (line), 1 = Daggers (pairs), 2 = Shield (vertical 2D plane), 3 = Patrol (echelon).
export function formationOffset(index, count, formation = 1, spacingScale = 1.0) {
  if (index <= 0) return { x: 0, y: 0, z: 0 };
  const sc = spacingScale;
  if (formation === 0) {
    return { x: -index * 72 * sc, y: 0, z: index * 24 * sc };
  }
  if (formation === 2) {
    if (count === 5) {
      const R = 78 * sc;
      const a = (index * Math.PI * 2) / 5;
      return { x: 0, y: Math.sin(a) * R, z: (Math.cos(a) - 1) * R };
    }
    const cols = Math.max(2, Math.ceil(Math.sqrt(Math.max(1, count))));
    const col = index % cols;
    const row = Math.floor(index / cols);
    return { x: 0, y: col * 72 * sc, z: -row * 62 * sc };
  }
  if (formation === 3) {
    const side = index & 1 ? 1 : -1;
    const rank = Math.ceil(index / 2);
    return { x: -rank * 65 * sc, y: side * rank * 55 * sc, z: 0 };
  }
  const pair = Math.floor(index / 2);
  const isWing = (index & 1) === 1;
  if (pair === 0) {
    return { x: -44 * sc, y: 52 * sc, z: -10 * sc };
  }
  const side = pair & 1 ? -1 : 1;
  const baseBack = -pair * 92 * sc;
  const baseLat = side * (86 + (pair - 1) * 44) * sc;
  const baseZ = pair * 16 * sc;
  if (!isWing) return { x: baseBack, y: baseLat, z: baseZ };
  return { x: baseBack - 40 * sc, y: baseLat + side * 44 * sc, z: baseZ - 10 * sc };
}

// Computes a 3D velocity-lead point for projectile speed `projSpeed`, looking at most `most` seconds ahead.
export function computeLeadPoint(shooter, target, projSpeed, out, most = 1.8) {
  const dx = target.x - shooter.x;
  const dy = target.y - shooter.y;
  const dz = (target.z || 0) - (shooter.z || 0);
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-3 || !(projSpeed > 1)) {
    out.x = target.x;
    out.y = target.y;
    out.z = target.z || 0;
    return out;
  }
  const tv = target.speed || 0;
  const to = courseOf(target);
  const vx = to.x * tv;
  const vy = to.y * tv;
  const vz = to.z * tv;
  const t = clamp(dist / projSpeed, 0, most);
  out.x = target.x + vx * t;
  out.y = target.y + vy * t;
  out.z = clamp((target.z || 0) + vz * t, Z_LEASH_MIN, Z_LEASH_MAX);
  return out;
}

// Where a pilot in `shooter` aims so the shots meet `target` (or its hardpoint `hp`): the HUD's lead ring and the
// cockpits' targeting computers both show this point. A pilot's bolts fly at 1.55 times their usual speed (sim.js).
const _aimHp = { x: 0, y: 0, z: 0 };
export function playerLeadPoint(shooter, target, hp, out) {
  const proj = shooter.weapon?.proj || shooter.hardpoints?.find(h => h.isWeapon && h.alive && h.proj)?.proj;
  const speed = (proj ? gunSpeed(shooter, proj) * 30 : 900) * 1.55;
  let at = target;
  if (hp?.alive && typeof hp.worldPos === 'function') {
    hp.worldPos(_aimHp);
    at = { x: _aimHp.x, y: _aimHp.y, z: _aimHp.z, speed: target.speed || 0, heading: target.heading || 0, pitch: target.pitch || 0 };
  }
  return computeLeadPoint(shooter, at, speed, out);
}

// Where a pilot in `shooter` aims a concussion missile so it meets `target` (or its hardpoint `hp`): the HUD's missile
// lead marker and the cockpits' targeting computers show this point. The missile is the one sim.js fires for a missile
// craft; a pilot's flies at 1.55 times its usual speed, and at least MISSILE_LEAST, straight, as far as its range.
const MISSILE_LEAST = 540,
  MISSILE_FLIGHT = 2400;
export function playerMissileLeadPoint(shooter, target, hp, out) {
  const own = shooter.hardpoints?.find(h => h.isWeapon && h.alive && h.proj && /TORPEDO|MISSILE/i.test(h.proj.name));
  const proj =
    (own && /MISSILE/i.test(own.proj.name) ? own.proj : null) ||
    db.type('Proj_Ship_Concussion_Missile') ||
    db.type('Proj_Ship_Concussion_Missile_Bossk') ||
    db.type('Proj_Ship_Proton_Torpedo_Light') ||
    own?.proj;
  const speed = Math.max(MISSILE_LEAST, (proj ? gunSpeed(shooter, proj) * 30 : 0) * 1.55);
  let at = target;
  if (hp?.alive && typeof hp.worldPos === 'function') {
    hp.worldPos(_aimHp);
    at = { x: _aimHp.x, y: _aimHp.y, z: _aimHp.z, speed: target.speed || 0, heading: target.heading || 0, pitch: target.pitch || 0 };
  }
  return computeLeadPoint(shooter, at, speed, out, MISSILE_FLIGHT / speed);
}

// Whether the HUD shows a lead marker yet: once the target is within LEAD_SHOWN times what the shots reach (a pilot's
// gun shots fly at least GUN_REACH, as sim.js fires them; a missile MISSILE_FLIGHT). Further off, nothing reaches it
// and the straight-line guess is no help.
const LEAD_SHOWN = 1.5,
  GUN_REACH = 2100;
export function leadShown(shooter, target, missile = false) {
  const gun = shooter.hardpoints?.find(h => h.isWeapon && h.alive && h.proj && !/TORPEDO|MISSILE/i.test(h.proj.name));
  const reach = missile ? MISSILE_FLIGHT : Math.max(gun?.range || 0, GUN_REACH);
  const d = Math.hypot(target.x - shooter.x, target.y - shooter.y, (target.z || 0) - (shooter.z || 0)) - (target.hitRadius || 0);
  return d <= reach * LEAD_SHOWN;
}

// Whether a pilot's HUD `state` shows the missile lead marker: a craft that fires missiles and has one left.
export const showsMissileLead = state => state?.ordnanceKind === 'missile' && !!state.canTorp && (state.torpAmmo ?? 0) > 0;

// How fast the shots it aims fly: its weapon's, or (a craft whose guns are hardpoints, as a mod's are) its guns'; in the
// Starfighter modes a fighter's gun shots fly faster, as sim.js launch fires them, and it leads them at that speed.
function unitProjectileSpeed(u, world) {
  const proj = u.weapon?.proj || u.sfGun?.proj || u.hardpoints?.find(h => h.isWeapon && h.alive && isGun(h.proj))?.proj;
  const s = proj ? gunSpeed(u, proj) * 30 : 0;
  if (!(s > 0)) return 900;
  return world?.starfighterMode && u.isFighter && isGun(proj) ? s * 1.55 : s;
}

// A step's decisions (FighterDecisions.run) read what other squadrons' craft decided as it was when the step began,
// never what one decided earlier in the same pass: so no squadron's decisions depend on the order squadrons are decided
// in (and they can be split over threads). beginDecisions keeps those values; a craft's own and its squadmates' are read
// as they are. Claims on a ship's hardpoints made in the pass are applied after it, in the order made (endDecisions).
export function beginDecisions(world) {
  for (const u of world.units) {
    const st = u.isFighter && !u.dead ? u.fstate : null;
    if (!st) continue;
    st.partnerWas = st.partner;
    const fg = st.fotg;
    if (fg) {
      fg.stateWas = fg.state;
      fg.evadeWas = fg.evadeTimer;
    }
  }
  for (const q of world.squads || []) {
    if (!q || q.dead) continue;
    q.sfSeekWas = q.sfSeek;
    q.sfSeekUntilWas = q.sfSeekUntil;
    q.sfStrikeWas = q.sfStrikeHp;
  }
  (world._sfHpClaimsDue ||= []).length = 0;
  (world._sfDragDue ||= []).length = 0;
}

// What the pass asked of others, applied once it is over. Where two asked the same of one (two squadrons claiming one
// hardpoint, two craft calling one friend onto their pursuers), the lowest id has it, whatever order they were decided in.
export function endDecisions(world) {
  const due = world._sfHpClaimsDue;
  if (due?.length) {
    const best = new Map();
    for (let i = 0; i < due.length; i += 3) {
      let m = best.get(due[i]);
      if (!m) best.set(due[i], (m = new Map()));
      const had = m.get(due[i + 1]);
      if (!had || due[i + 2].id < had.id) m.set(due[i + 1], due[i + 2]);
    }
    for (const [claims, m] of best) for (const [h, s] of m) claims.set(h, s);
    due.length = 0;
  }
  const calls = world._sfDragDue;
  if (calls?.length) {
    const best = new Map();
    for (let i = 0; i < calls.length; i += 3) {
      const had = best.get(calls[i + 1]);
      if (!had || calls[i].id < had[0].id) best.set(calls[i + 1], [calls[i], calls[i + 2]]);
    }
    for (const [f, [, call]] of best) getFotgState(f).dragCall = call;
    calls.length = 0;
  }
}

// Craft u asks friend f to take the shot at its pursuer (after the pass: endDecisions).
function callDrag(world, u, f, call) {
  if (world._sfDragDue) world._sfDragDue.push(u, f, call);
  else getFotgState(f).dragCall = call;
}

function totalHealth(u) {
  return (u.health ?? u.hp ?? 0) + (u.shield || 0);
}

function getFotgState(u) {
  const st = u.fstate;
  return (st.fotg ||= {
    state: FOTG_STATE.FORMATION,
    evadeTimer: 0,
    evadeCooldown: 0,
    evadeHeading: u.heading || 0,
    evadeZ: u.z || 0,
    extendTimer: 0,
    extendHeading: u.heading || 0,
    extendZ: u.z || 0,
    engageTimer: 0,
    isGetAway: true,
    evadeDir: 1,
    evadePitch: 1,
    evadeMode: 'jink',
    evadePhase: 0,
    evadePhaseTimer: 0,
    evadeThreat: null,
    runPhase: 'approach',
    runTimer: 0,
    lastHealth: totalHealth(u),
    damageAccum: 0,
    checkTimer: 0,
    stalemateTimer: 0,
    aimTimer: 0,
    burstTimer: ((u.id || 0) % 7) * 0.15,
    cachedLeadX: u.x,
    cachedLeadY: u.y,
    cachedLeadZ: u.z || 0,
    smoothGx: null,
    smoothGy: null,
    smoothGz: null,
    // Fields the AI sets later, declared here so every fighter's state has one shape (the engine keeps
    // evaluateDirective optimised only while it sees one).
    aheadAt: undefined,
    boostCd: undefined,
    boostLeft: undefined,
    breakYaw: undefined,
    dragCall: undefined,
    dragMate: undefined,
    ignoredMissileId: undefined,
    lastScanAt: undefined,
    retreatCd: undefined,
    retreatTimer: undefined,
    retreatTo: undefined,
    runThreat: undefined,
    scanTimer: undefined,
    shookId: undefined,
    sixThreat: undefined,
    sixTime: undefined,
    smoothFor: undefined,
    solution: undefined,
    solutionOn: undefined,
    // Starfighter modes: the defence being flown (an index into PLANS) and how it is going, ...
    plan: -1,
    planAt: 0,
    planSeq: 0,
    planGap: 0,
    planFail: 0,
    planClear: 0,
    planTried: 0,
    defendedAt: undefined,
    fleeCd: 0,
    sixSeen: -99,
    spiked: false,
    weaveAt: 0,
    weaveDir: 0,
    weaveOff: 0,
    extendFrom: null,
    extendTurn: 0,
    // ... its pair and its wingman's attacker, and its target, leash and travel.
    pair: null,
    pairNo: 0,
    mateBy: null,
    mateAt: 0,
    mateSeen: 0,
    assist: null,
    assistUntil: 0,
    targetAt: 0,
    chaseAt: 0,
    chaseGap: 0,
    leashBack: false,
    freeAt: -99
  });
}

// Smooths AI steering waypoints so fighters fly graceful, predictable arcs instead of janky tick-to-tick snaps.
function smoothDirective(fg, u, dir, dt, rate = 4.2) {
  if (!dir) return dir;
  // A new state starts from its own goal, not from wherever the last smoothed state was steering (possibly long ago).
  if (fg.smoothFor !== fg.state) {
    fg.smoothFor = fg.state;
    fg.smoothGx = null;
  }
  if (!Number.isFinite(dir.gx) || !Number.isFinite(dir.gy)) {
    dir.gx = u.x + Math.cos(u.heading || 0) * 300;
    dir.gy = u.y + Math.sin(u.heading || 0) * 300;
  }
  if (!Number.isFinite(dir.gz)) dir.gz = u.z || 0;
  const k = Math.min(1, 1 - Math.exp(-rate * dt));
  if (fg.smoothGx === null || !Number.isFinite(fg.smoothGx) || !Number.isFinite(fg.smoothGy) || !Number.isFinite(fg.smoothGz)) {
    fg.smoothGx = dir.gx;
    fg.smoothGy = dir.gy;
    fg.smoothGz = dir.gz ?? (u.z || 0);
  } else {
    fg.smoothGx += (dir.gx - fg.smoothGx) * k;
    fg.smoothGy += (dir.gy - fg.smoothGy) * k;
    fg.smoothGz += ((dir.gz ?? (u.z || 0)) - fg.smoothGz) * k;
  }
  dir.gx = fg.smoothGx;
  dir.gy = fg.smoothGy;
  dir.gz = clamp(fg.smoothGz, Z_LEASH_MIN, Z_LEASH_MAX);
  return dir;
}

function isEnemyFighter(u, e) {
  if (!e || e.dead) return false;
  if (u.player && e.player) return e.player.id >= 0 && e.player.team !== u.player.team;
  return e !== u;
}

// The craft of every squadron not of `team`, in the order of the battle's squadrons, and where each was at the step's
// first look: x, y and z, three numbers a craft. One in its jump has no place (NaN), so it is always looked at. A craft
// moves less than PLACE_SLACK in a step.
const PLACE_SLACK = 250;
function enemyPlaces(world, team) {
  const all = (world._sfPlaces ||= new Map());
  let P = all.get(team);
  if (!P) all.set(team, (P = { at: NaN, squads: null, n: 0, craft: [], places: new Float64Array(3 * 256) }));
  if (P.at === world.time && P.squads === world.squads && P.n === world.squads.length) return P;
  P.at = world.time;
  P.squads = world.squads;
  P.n = world.squads.length;
  const craft = P.craft;
  craft.length = 0;
  for (const sq of world.squads) {
    if (!sq || sq.dead || !sq.fighters?.length || (sq.player && sq.player.team === team)) continue;
    for (const e of sq.fighters) if (!e.dead) craft.push(e);
  }
  if (P.places.length < craft.length * 3) P.places = new Float64Array(craft.length * 6);
  for (let i = 0, j = 0; i < craft.length; i++, j += 3) {
    const e = craft[i];
    P.places[j] = e.hyper ? NaN : e.x;
    P.places[j + 1] = e.y;
    P.places[j + 2] = e.z || 0;
  }
  return P;
}

// Collects candidate enemy fighters from all enemy squadrons in the world (breaking RTS squad-lock tunnel vision),
// with fallback to `squad.target` for headless unit tests without `world.squads`.
// In a Starfighter mode only those within `range` of `at` are looked at, in the same order (`cb` tests the range itself).
function forEachEnemyFighter(world, fighter, fallbackSquad, at, range, cb) {
  if (world.starfighterMode && world.squads?.length && fighter.player?.team) {
    const { craft, places } = enemyPlaces(world, fighter.player.team),
      reach = range + PLACE_SLACK,
      r2 = reach * reach,
      { x, y } = at,
      z = at.z || 0;
    for (let i = 0, j = 0; i < craft.length; i++, j += 3) {
      const dx = places[j] - x,
        dy = places[j + 1] - y,
        dz = places[j + 2] - z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const e = craft[i];
      if (e.dead || e.squad?.dead || !isEnemyFighter(fighter, e) || e.cloaked || e.hyper) continue;
      if (world.canSee && !world.canSee(fighter.player, e)) continue;
      cb(e);
    }
    return;
  }
  if (world.squads && world.squads.length) {
    const myTeam = fighter.player?.team;
    for (const sq of world.squads) {
      if (!sq || sq.dead || !sq.fighters?.length) continue;
      if (myTeam !== undefined && sq.player && sq.player.team === myTeam) continue;
      for (const e of sq.fighters) {
        if (e.dead || !isEnemyFighter(fighter, e)) continue;
        if (e.cloaked || (e.hyper && world.starfighterMode)) continue;
        if (world.canSee && fighter.player && !world.canSee(fighter.player, e)) continue;
        cb(e);
      }
    }
    return;
  }
  if (fallbackSquad && !fallbackSquad.dead && fallbackSquad.fighters) {
    for (const e of fallbackSquad.fighters) {
      if (!e.dead) cb(e);
    }
  }
}

// Finds an enemy fighter from any squadron currently threatening `protectedUnit` (close and aimed at it).
export function findThreatFor(world, fighter, protectedUnit, maxRange = 950) {
  if (!protectedUnit || protectedUnit.dead) return null;
  const fallback = fighter.squad?.target?.isSquad ? fighter.squad.target : null;
  let best = null;
  let bestScore = Infinity;
  const r2 = maxRange * maxRange;
  forEachEnemyFighter(world, fighter, fallback, protectedUnit, maxRange, e => {
    const dx = protectedUnit.x - e.x;
    const dy = protectedUnit.y - e.y;
    const dz = (protectedUnit.z || 0) - (e.z || 0);
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2) return;
    if (world.inCone(e, protectedUnit.x, protectedUnit.y, protectedUnit.z || 0, 0.72, 0.72, r2)) {
      if (d2 < bestScore) {
        bestScore = d2;
        best = e;
      }
    }
  });
  return best;
}

// The difficulty table and the rule for whose difficulty a craft flies at live in sfdifficulty.js.
export const aiSkillForUnit = skillOf;

// Friends and enemies within ODDS_RANGE of every craft in squadrons, redone every ODDS_EVERY seconds of battle time
// (the same on every machine of a multiplayer battle). `others` leaves out the craft's own squadron, `close` counts
// only friends within mutual-support range (800); `nearShip` says whether a friendly capital ship or station is close
// enough to shelter under.
export function localOdds(world, u) {
  const bucket = Math.floor((world.time || 0) / ODDS_EVERY);
  if (world._fotgOddsAt !== bucket || !world._fotgOdds) {
    world._fotgOddsAt = bucket;
    const map = (world._fotgOdds ||= new Map());
    map.clear();
    const all = [];
    for (const sq of world.squads || []) {
      if (!sq || sq.dead || !sq.fighters) continue;
      for (const f of sq.fighters) if (!f.dead && !f.hyper && f.player) all.push(f);
    }
    const ships = [];
    for (const c of world.units || []) if (!c.dead && !c.isFighter && !c.hyper && c.player && c.player.id >= 0 && (c.isStation || (c.hitRadius || 0) >= 65)) ships.push(c);
    const R2 = ODDS_RANGE * ODDS_RANGE,
      C2 = 800 * 800,
      S2 = 1600 * 1600;
    // (in order of x, so each is only held against those within range of it that way, from a list of their places)
    all.sort((a, b) => a.x - b.x);
    const at = world._fotgOddsPlaces?.length >= all.length * 3 ? world._fotgOddsPlaces : (world._fotgOddsPlaces = new Float64Array(Math.max(768, all.length * 6))),
      odds = all.map((f, i) => {
        at[i * 3] = f.x;
        at[i * 3 + 1] = f.y;
        at[i * 3 + 2] = f.z || 0;
        const o = { friends: 0, others: 0, close: 0, foes: 0, nearShip: false };
        map.set(f.id, o);
        return o;
      });
    for (let i = 0; i < all.length; i++) {
      const a = all[i],
        oa = odds[i],
        ax = at[i * 3],
        ay = at[i * 3 + 1],
        az = at[i * 3 + 2];
      for (let j = i + 1; j < all.length; j++) {
        const dx = at[j * 3] - ax;
        if (dx > ODDS_RANGE) break;
        const d2 = dx ** 2 + (at[j * 3 + 1] - ay) ** 2 + (at[j * 3 + 2] - az) ** 2;
        if (d2 > R2) continue;
        const b = all[j],
          ob = odds[j];
        if (a.player.team === b.player.team) {
          oa.friends++;
          ob.friends++;
          if (d2 <= C2) {
            oa.close++;
            ob.close++;
          }
          if (a.squad !== b.squad) {
            oa.others++;
            ob.others++;
          }
        } else {
          oa.foes++;
          ob.foes++;
        }
      }
      for (const c of ships)
        if (c.player.team === a.player.team && (a.x - c.x) ** 2 + (a.y - c.y) ** 2 < S2) {
          oa.nearShip = true;
          break;
        }
    }
  }
  return world._fotgOdds.get(u.id) || NO_ODDS;
}
const NO_ODDS = { friends: 0, others: 0, close: 0, foes: 0, nearShip: false };

// Finds the best local enemy fighter within the 3D dogfight bubble:
// - Interceptors prioritize enemy bombers, above all bombers near our capital ships.
// - Higher difficulties favour enemies far from their allies, and damaged ones, so a pilot who strays gets hunted.
// - Caps how many craft pursue one human pilot: more when that pilot flies alone, fewer near other friendly squadrons
//   (in a Starfighter mode no more than that: see crowded).
// `idx` shares craft out over the best three (in a Starfighter mode, over those that are nearly as good as the best).
// `accept` can leave targets out.
export function findLocalDogfightTarget(world, fighter, preferredSquad, maxRange = LOCAL_DOGFIGHT_RANGE, idx = 0, accept = null) {
  const r2 = maxRange * maxRange;
  const myRole = shipRoleProfile(fighter).role;
  const skill = aiSkillForUnit(world, fighter);
  const isTargetPossessed = u => (world.isPossessed ? world.isPossessed(u) : !!(world.possessedEntityId && u.id === world.possessedEntityId));
  const sf = !!world.starfighterMode,
    attackerCounts = new Map();
  if (!sf && (world.possessedIds?.size || world.possessedEntityId) && world.squads) {
    const myTeam = fighter.player?.team;
    for (const sq of world.squads) {
      if (!sq || sq.dead || (myTeam !== undefined && sq.player && sq.player.team !== myTeam)) continue;
      for (const f of sq.fighters || []) {
        const pid = !f.dead && f !== fighter ? f.fstate?.partner?.id : 0;
        if (pid) attackerCounts.set(pid, (attackerCounts.get(pid) || 0) + 1);
      }
    }
  }
  const friendlyCaps = [];
  if (sf && myRole !== SHIP_ROLE.BOMBER) {
    for (const u of bigShipObstacles(world)) if (!u.dead && u.player?.team === fighter.player?.team && (u.isStation || (u.hitRadius || 0) >= 65)) friendlyCaps.push(u);
  } else if (world.units && myRole !== SHIP_ROLE.BOMBER) {
    const myTeam = fighter.player?.team;
    for (const u of world.units) {
      if (!u.dead && !u.isFighter && u.player?.team === myTeam && (u.isStation || (u.hitRadius || 0) >= 65)) friendlyCaps.push(u);
    }
  }
  const candidates = [];
  forEachEnemyFighter(world, fighter, preferredSquad, fighter, maxRange, e => {
    const dx = e.x - fighter.x;
    const dy = e.y - fighter.y;
    const dz = (e.z || 0) - (fighter.z || 0);
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2 || (accept && !accept(e))) return;
    let score = d2;
    if (preferredSquad && e.squad === preferredSquad) score *= 0.72;
    if (world.inCone(e, fighter.x, fighter.y, fighter.z || 0, 0.65, 0.65, r2)) score *= 0.6;
    if (shipRoleProfile(e).role === SHIP_ROLE.BOMBER) {
      if (myRole === SHIP_ROLE.INTERCEPTOR) score *= 0.45;
      // Dynamic bomber interception: prioritize bombers threatening our capital ships or station.
      for (const cap of friendlyCaps) {
        const cd2 = (e.x - cap.x) ** 2 + (e.y - cap.y) ** 2;
        if (cd2 < 1100 * 1100) {
          score *= 0.38;
          break;
        }
      }
    }
    if (skill.isolationBias > 0) {
      const o = localOdds(world, e);
      // Alone: up to 45% more attractive. Each ally within 800 makes it 20% less so (including e's own squadron).
      const isolation = o.close === 0 && !o.nearShip ? -0.45 : Math.min(1, (o.close + (o.nearShip ? 2 : 0)) * 0.2);
      const maxHp = (e.maxHealth || e.maxHp || 1) + (e.maxShield || 0);
      const hurt = 1 - clamp(totalHealth(e) / maxHp, 0, 1);
      score *= (1 + skill.isolationBias * isolation) * (1 - skill.isolationBias * 0.3 * hurt);
    }
    if (sf) {
      if (crowded(world, fighter, e, skill)) return;
      // (a squadron fights as pairs: one another pair of its own is already on is left to them while there are others)
      const pair = fighter.fstate?.fotg?.pair;
      for (const m of fighter.squad?.fighters || [])
        if (m !== fighter && !m.dead && m.fstate?.partner === e && !(pair && pair.includes(m))) {
          score *= 2.4;
          break;
        }
    } else if (isTargetPossessed(e)) {
      const cap = localOdds(world, e).others > 0 ? skill.attackersWithAllies : skill.attackersAlone;
      if ((attackerCounts.get(e.id) || 0) >= cap) score *= 9.0;
    }
    candidates.push({ e, score });
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.score - b.score);
  let pickPool = Math.min(candidates.length, 3);
  if (sf) while (pickPool > 1 && candidates[pickPool - 1].score > candidates[0].score * 2.5) pickPool--;
  return candidates[Math.max(0, idx) % pickPool].e;
}

// Per-tick cache of large non-fighter hulls (capitals/frigates/stations) so ~100 AI fighters don't re-scan all 150+ units every step.
const OBS_CELL = 1024;
function bigShipObstacles(world) {
  if (world._fotgObsAt === world.time && world._fotgObs) return world._fotgObs;
  world._fotgObsAt = world.time;
  const list = [];
  for (const o of world.units || []) {
    if (!o.dead && !o.isFighter && !o.isSquad && !o.hyper && (o.isStation || (o.hitRadius || 0) >= 55)) list.push(o);
  }
  // the map's decorations without solid meshes in the Starfighter modes (mesh props use avoidScenery)
  if (world.starfighterMode) for (const o of world.sfScenery || []) if (o.hitRadius >= 55 && !(o.rawModel && o.sfInv)) list.push(o);
  // and where each is, with how near a craft must be along each axis to be looked at (applyObstacleAvoidance), in one
  // array, so the many it passes over are passed over without reading each ship
  const n = list.length,
    box = world._fotgObsBox?.length >= n * 4 ? world._fotgObsBox : (world._fotgObsBox = new Float64Array(Math.max(64, n * 8))),
    cells = (world._fotgObsCells ||= new Map());
  cells.clear();
  for (let i = 0; i < n; i++) {
    const o = list[i],
      near = (o.hitRadius + 65) * 1.4;
    box[i * 4] = o.x;
    box[i * 4 + 1] = o.y;
    box[i * 4 + 2] = o.z || 0;
    const b = (box[i * 4 + 3] = world.starfighterMode ? Math.max(near, (o.hitA || 0) + HULL_MARGIN) : near);
    // (and in the cells it is that near to, in the order of the list)
    const x1 = Math.floor((o.x + b) / OBS_CELL),
      y1 = Math.floor((o.y + b) / OBS_CELL);
    for (let x = Math.floor((o.x - b) / OBS_CELL); x <= x1; x++)
      for (let y = Math.floor((o.y - b) / OBS_CELL); y <= y1; y++) {
        const k = x * 65536 + y,
          at = cells.get(k);
        if (at) at.push(i);
        else cells.set(k, [i]);
      }
  }
  return (world._fotgObs = list);
}

// The guided shots in flight at each target. Gathered once a step, or again when the number of shots changes, instead of
// every craft reading through every shot in the battle.
const NO_SHOTS = [];
// (filed once a step; shots fired since are added on, so a battle with a thousand shots in the air is not read again
// for every craft. Anything else that changed the list since files it all again.)
function missilesAt(world, u) {
  const list = world.projectiles,
    n = list.length;
  let from = world._fotgShotsN;
  const kept = world._fotgShotsAt === world.time && world._fotgShotsOf === list && from <= n && (from === 0 || list[from - 1] === world._fotgShotsLast);
  if (!kept || from !== n) {
    const map = (world._fotgShots ||= new Map());
    if (!kept) {
      map.clear();
      from = 0;
    }
    for (let i = from; i < n; i++) {
      const p = list[i];
      if (!p || !p.missile || p.dead || !p.target) continue;
      const at = map.get(p.target);
      if (at) at.push(p);
      else map.set(p.target, [p]);
    }
    world._fotgShotsAt = world.time;
    world._fotgShotsOf = list;
    world._fotgShotsN = n;
    world._fotgShotsLast = n ? list[n - 1] : null;
  }
  return world._fotgShots.get(u) || NO_SHOTS;
}

// Look-ahead along a craft's path against scenery props' solid meshes (docks, stations, asteroids) so craft steer off
// solid struts while flying cleanly through open hollow bays. Runs after directive smoothing so formation wingmen,
// intercepting craft, and high-speed cruisers all react immediately without smoothing lag.
const DOCK_LOOKAHEAD = 420;
const DOCK_WING_OFF = 24;
const DOCK_HOLD_SECS = 0.35;
const _sceneryNormal = { x: 0, y: 0, z: 0 };
const _bestNormal = { x: 0, y: 0, z: 0 };

function castSceneryRay(mesh, inv, ox, oy, oz, vx, vy, vz, outNormal) {
  const lx0 = inv[0] * ox + inv[4] * oy + inv[8] * oz + inv[12],
    ly0 = inv[1] * ox + inv[5] * oy + inv[9] * oz + inv[13],
    lz0 = inv[2] * ox + inv[6] * oy + inv[10] * oz + inv[14];
  outNormal.x = outNormal.y = outNormal.z = 0;
  return meshHitNormal(
    mesh,
    lx0,
    ly0,
    lz0,
    inv[0] * vx + inv[4] * vy + inv[8] * vz,
    inv[1] * vx + inv[5] * vy + inv[9] * vz,
    inv[2] * vx + inv[6] * vy + inv[10] * vz,
    outNormal
  );
}

function avoidScenery(world, u, fg, dir) {
  const list = world.sfScenery;
  if (!list || !list.length) return;
  const ux = u.x,
    uy = u.y,
    uz = u.z || 0;
  const hx = Math.cos(u.heading || 0),
    hy = Math.sin(u.heading || 0),
    pitch = u.pitch || 0,
    cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  const look = Math.max(DOCK_LOOKAHEAD, (u.speed || 0) * 1.65);
  const vx = hx * cp * look,
    vy = hy * cp * look,
    vz = sp * look;
  const rx = -hy * DOCK_WING_OFF,
    ry = hx * DOCK_WING_OFF;
  const gx = dir.gx - ux,
    gy = dir.gy - uy,
    gz = (dir.gz ?? uz) - uz,
    gl = Math.hypot(gx, gy, gz);
  const hasGoal = gl > 1;
  const gvx = hasGoal ? (gx / gl) * look * 0.85 : 0,
    gvy = hasGoal ? (gy / gl) * look * 0.85 : 0,
    gvz = hasGoal ? (gz / gl) * look * 0.85 : 0;

  let bestHit = Infinity,
    bestInv = null;
  for (let i = 0; i < list.length; i++) {
    const obs = list[i];
    if (!obs || obs.hitRadius < 55 || !obs.rawModel || !obs.sfInv) continue;
    const reach = obs.hitRadius + look + 40;
    const ex = ux - obs.x,
      ey = uy - obs.y,
      ez = uz - (obs.z || 0);
    if (ex > reach || ex < -reach || ey > reach || ey < -reach || ez > reach || ez < -reach) continue;
    const mesh = solidOf(obs.rawModel);
    if (!mesh) continue;
    const inv = obs.sfInv;
    let hit = castSceneryRay(mesh, inv, ux, uy, uz, vx, vy, vz, _sceneryNormal);
    if (hit === null || hit < 0 || hit > 1) {
      hit = castSceneryRay(mesh, inv, ux + rx, uy + ry, uz, vx * 0.85, vy * 0.85, vz * 0.85, _sceneryNormal);
    }
    if (hit === null || hit < 0 || hit > 1) {
      hit = castSceneryRay(mesh, inv, ux - rx, uy - ry, uz, vx * 0.85, vy * 0.85, vz * 0.85, _sceneryNormal);
    }
    if ((hit === null || hit < 0 || hit > 1) && hasGoal) {
      hit = castSceneryRay(mesh, inv, ux, uy, uz, gvx, gvy, gvz, _sceneryNormal);
    }
    if (hit !== null && hit >= 0 && hit <= 1 && hit < bestHit) {
      bestHit = hit;
      bestInv = inv;
      _bestNormal.x = _sceneryNormal.x;
      _bestNormal.y = _sceneryNormal.y;
      _bestNormal.z = _sceneryNormal.z;
    }
  }

  if (bestInv) {
    // Transform local outward surface normal back to world space (sfInv's upper 3x3 transpose, normalized).
    const nlx = _bestNormal.x,
      nly = _bestNormal.y,
      nlz = _bestNormal.z;
    let nx = bestInv[0] * nlx + bestInv[1] * nly + bestInv[2] * nlz,
      ny = bestInv[4] * nlx + bestInv[5] * nly + bestInv[6] * nlz,
      nz = bestInv[8] * nlx + bestInv[9] * nly + bestInv[10] * nlz;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;
    const holding = fg.strutUntil > (world.time || 0);
    const horiz = Math.hypot(nx, ny);
    let sx, sy, sz;
    if (horiz < 0.25) {
      const zDir = holding && fg.strutZDir ? fg.strutZDir : nz >= 0 ? 1 : -1;
      fg.strutZDir = zDir;
      sx = hx;
      sy = hy;
      sz = zDir;
    } else {
      const hnx = nx / horiz,
        hny = ny / horiz;
      const cross = hx * hny - hy * hnx;
      const keepSide = holding && fg.strutSide && cross * fg.strutSide >= -0.75;
      const side = keepSide ? fg.strutSide : cross >= 0 ? 1 : -1;
      fg.strutSide = side;
      // Turn consistently 90° to the locked side of current heading (never crossing 180° when adjacent strut faces differ).
      sx = -hy * side;
      sy = hx * side;
      sz = nz * 0.5;
    }
    const push = clamp(1.35 - bestHit, 0.5, 1.35) * look;
    dir.gx = ux + sx * push;
    dir.gy = uy + sy * push;
    dir.gz = clamp(uz + sz * push, Z_LEASH_MIN, Z_LEASH_MAX);
    dir.cruise = false;
    dir.follow = false;
    dir.loopAllowed = false;
    dir.turnFactor = Math.max(dir.turnFactor || 0, 1.0);
    fg.smoothGx = null;
    fg.strutUntil = (world.time || 0) + DOCK_HOLD_SECS;
    fg.strutSx = sx;
    fg.strutSy = sy;
    fg.strutSz = sz;
    return;
  }

  if (fg.strutUntil > (world.time || 0)) {
    const push = look * 0.75;
    dir.gx = ux + fg.strutSx * push;
    dir.gy = uy + fg.strutSy * push;
    dir.gz = clamp(uz + fg.strutSz * push, Z_LEASH_MIN, Z_LEASH_MAX);
    dir.cruise = false;
    dir.follow = false;
    dir.loopAllowed = false;
    dir.turnFactor = Math.max(dir.turnFactor || 0, 0.9);
    fg.smoothGx = null;
  } else {
    fg.strutSide = 0;
    fg.strutZDir = 0;
  }
}

// Smoothly steers a fighter's goal around nearby capital ships / stations (tangential hull-skim, never radial bounce.)
// When `strikeTarget` is set (an attacking bomber still on its torpedo run), hold the run against `strikeTarget`
// until real hull collision distance (BOMBER_COLL_MARGIN) while avoiding all other ships normally.
const BOMBER_COLL_MARGIN = 35;
function applyObstacleAvoidance(world, u, dir, strikeTarget = null) {
  if (!dir || !world.units || !world.units.length) return dir;
  const obsList = bigShipObstacles(world);
  if (!obsList.length) return dir;
  const hx = Math.cos(u.heading || 0),
    hy = Math.sin(u.heading || 0),
    ux = u.x,
    uy = u.y,
    uz = u.z || 0,
    at = world._fotgObsBox,
    here = world._fotgObsCells.get(Math.floor(ux / OBS_CELL) * 65536 + Math.floor(uy / OBS_CELL));
  if (!here) return dir;
  for (let n = 0; n < here.length; n++) {
    const i = here[n],
      b = at[i * 4 + 3],
      ex = ux - at[i * 4],
      ey = uy - at[i * 4 + 1],
      ez = uz - at[i * 4 + 2];
    if (ex > b || ex < -b || ey > b || ey < -b || ez > b || ez < -b) continue;
    const obs = obsList[i];
    if (obs === u) continue;
    const isStrikeTgt = strikeTarget && obs === strikeTarget;
    const safeR = obs.hitRadius + (isStrikeTgt ? BOMBER_COLL_MARGIN : 65);
    const dx = u.x - obs.x;
    const dy = u.y - obs.y;
    const dz = (u.z || 0) - (obs.z || 0);
    // (most are too far off along one axis alone, which is cheaper to see than how far off they are)
    const near = isStrikeTgt ? safeR : safeR * 1.4,
      box = world.starfighterMode ? Math.max(near, (obs.hitA || 0) + (isStrikeTgt ? BOMBER_COLL_MARGIN : HULL_MARGIN)) : near;
    if (dx > box || dx < -box || dy > box || dy < -box || dz > box || dz < -box) continue;
    if (world.starfighterMode && hullBoxAvoid(u, obs, dir, dx, dy, dz - (obs.hitZ || 0), isStrikeTgt ? BOMBER_COLL_MARGIN : HULL_MARGIN)) break;
    if (dx > near || dx < -near || dy > near || dy < -near || dz > near || dz < -near) continue;
    const d = Math.hypot(dx, dy, dz);
    if (d > near || d < 1e-3) continue;
    const gx = dir.gx - u.x,
      gy = dir.gy - u.y;
    const toward = -(gx * dx + gy * dy);
    if (toward > 0 || d < safeR) {
      const push = clamp((safeR * 1.45 - d) / safeR, 0.15, 1.35);
      const nx = dx / d,
        ny = dy / d,
        nz = dz / d;
      // Tangential skim around the hull along current velocity side + gentle dorsal/ventral clearance
      const crossZ = hx * ny - hy * nx;
      const side = crossZ >= 0 ? 1 : -1;
      const tx = -ny * side,
        ty = nx * side;
      dir.gx += (tx * 0.8 + nx * 0.45) * safeR * push;
      dir.gy += (ty * 0.8 + ny * 0.45) * safeR * push;
      dir.gz = clamp((dir.gz ?? u.z ?? 0) + (nz >= 0 ? 55 : -55) * Math.min(1, push), Z_LEASH_MIN, Z_LEASH_MAX);
      break;
    }
  }
  return dir;
}

// In the Starfighter modes a craft within HULL_MARGIN of a ship's hull box (its half length, beam and height) steers out
// of it by the nearest face, and along it the way it is already turning, as it does round the sphere. Returns whether it
// was that near.
const HULL_MARGIN = 65;
function hullBoxAvoid(u, obs, dir, dx, dy, dz, margin = HULL_MARGIN) {
  const A = obs.hitA || 0,
    B = obs.hitB || 0,
    C = obs.hitC || 0;
  if (!(A > obs.hitRadius && B > 0 && C > 0)) return false;
  const c = Math.cos(obs.heading || 0),
    s = Math.sin(obs.heading || 0),
    lx = dx * c + dy * s,
    ly = -dx * s + dy * c,
    bx = A + margin,
    by = B + margin,
    bz = C + margin;
  if (Math.abs(lx) >= bx || Math.abs(ly) >= by || Math.abs(dz) >= bz) return false;
  // out by the face it is nearest (in the plane, by the side or an end; over or under when that is nearer)
  const px = bx - Math.abs(lx),
    py = by - Math.abs(ly),
    pz = bz - Math.abs(dz);
  let nx = 0,
    ny = 0,
    nz = 0,
    push;
  // (over or under only where the altitude limits leave room)
  const up = dz >= 0 ? 1 : -1,
    room = Math.abs((obs.z || 0) + (obs.hitZ || 0) + up * bz) < Z_LEASH_MAX;
  if (room && pz < px && pz < py) {
    nz = up;
    push = pz / bz;
  } else if (px < py) {
    nx = lx >= 0 ? c : -c;
    ny = lx >= 0 ? s : -s;
    push = px / bx;
  } else {
    nx = ly >= 0 ? -s : s;
    ny = ly >= 0 ? c : -c;
    push = py / by;
  }
  const reach = Math.max(by, HULL_MARGIN * 4),
    k = clamp(0.4 + push * 2, 0.4, 1.35),
    hx = Math.cos(u.heading || 0),
    hy = Math.sin(u.heading || 0);
  if (nz) {
    dir.gz = clamp((u.z || 0) + nz * reach * k, Z_LEASH_MIN, Z_LEASH_MAX);
    return true;
  }
  // along the face the way the craft is heading, and out of it
  const along = hx * -ny + hy * nx >= 0 ? 1 : -1,
    tx = -ny * along,
    ty = nx * along;
  dir.gx = u.x + (tx * 0.8 + nx * 0.9) * reach * k;
  dir.gy = u.y + (ty * 0.8 + ny * 0.9) * reach * k;
  return true;
}

// The large ships in a jump in, which fill the space at the end of it before bigShipObstacles counts them.
function arrivalsIn(world) {
  if (world._sfInAt === world.time && world._sfIn) return world._sfIn;
  world._sfInAt = world.time;
  const list = (world._sfIn ||= []);
  list.length = 0;
  for (const o of world.units || []) if (o.hyper && !o.hyper.out && !o.dead && !o.isFighter && (o.hitRadius || 0) >= 55) list.push(o);
  return list;
}

// Takes a craft straight out of the space an arriving ship is about to fill, whatever else it was doing.
const ARRIVAL_MARGIN = 130;
function clearArrivals(world, u, dir, top) {
  for (const o of arrivalsIn(world)) {
    const long = Math.max(o.hitA || 0, o.hitRadius) + ARRIVAL_MARGIN,
      wide = (o.hitB || o.hitRadius * 0.5) + ARRIVAL_MARGIN,
      high = (o.hitC || o.hitRadius * 0.4) + ARRIVAL_MARGIN,
      dx = u.x - o.hyper.tx,
      dy = u.y - o.hyper.ty,
      dz = (u.z || 0) - (o.z || 0) - (o.hitZ || 0),
      c = Math.cos(o.hyper.h),
      s = Math.sin(o.hyper.h),
      side = dy * c - dx * s;
    if (Math.abs(dx * c + dy * s) > long || Math.abs(side) > wide || Math.abs(dz) > high) continue;
    // out by the side, or over or under it when that is nearer and inside the altitude limits
    const out = side >= 0 ? 1 : -1,
      up = dz >= 0 ? 1 : -1,
      over = high - Math.abs(dz) < (wide - Math.abs(side)) * 0.5 && Math.abs((o.z || 0) + up * high) < Z_LEASH_MAX;
    dir.gx = u.x + (over ? Math.cos(u.heading) * 250 : -s * out * 600);
    dir.gy = u.y + (over ? Math.sin(u.heading) * 250 : c * out * 600);
    dir.gz = clamp((u.z || 0) + up * (over ? 500 : 60), Z_LEASH_MIN, Z_LEASH_MAX);
    dir.want = top * FLAT_OUT;
    dir.turnFactor = Math.max(dir.turnFactor || 0, 0.9);
    dir.loopAllowed = false;
    return;
  }
}

// Short-range 3D Boids micro-separation so furballs stay clean and legible without clipping through hulls.
// Every live craft, filed once a step by the cell it is in, each with its place in the order of the battle's squads.
// A craft moves far less in a step than a cell beyond the separation reach, so the cells round one hold all it can be
// near.
const SEP_CELL = 160;
const _sepNear = [];
function craftCells(world) {
  if (world._sepAt === world.time && world._sepCells) return world._sepCells;
  const cells = (world._sepCells ||= new Map());
  // (the cells craft have left are kept empty for reuse, up to a point)
  const used = (world._sepUsed ||= []);
  if (cells.size > 4096) cells.clear();
  for (const list of used) list.length = 0;
  used.length = 0;
  let seq = 0;
  for (const sq of world.squads) {
    if (!sq || sq.dead || !sq.fighters?.length) continue;
    for (const o of sq.fighters) {
      o._sepSeq = seq++;
      if (o.dead) continue;
      const k = Math.floor(o.x / SEP_CELL) * 65536 + Math.floor(o.y / SEP_CELL);
      let list = cells.get(k);
      if (!list) cells.set(k, (list = []));
      if (!list.length) used.push(list);
      list.push(o);
    }
  }
  world._sepAt = world.time;
  return cells;
}

function applyFighterSeparation(world, u, dir) {
  if (!dir || !world.squads?.length) return dir;
  const sepR = 58;
  const sepR2 = sepR * sepR;
  let sx = 0,
    sy = 0,
    sz = 0,
    hits = 0;
  // The four nearest in the order of the battle's squads, from the craft filed near this one.
  const near = _sepNear;
  near.length = 0;
  const cells = craftCells(world),
    ix = Math.floor(u.x / SEP_CELL),
    iy = Math.floor(u.y / SEP_CELL);
  for (let x = ix - 1; x <= ix + 1; x++)
    for (let y = iy - 1; y <= iy + 1; y++) {
      const list = cells.get(x * 65536 + y);
      if (!list) continue;
      for (const o of list) {
        if (o === u || o.dead) continue;
        const dx = u.x - o.x,
          dy = u.y - o.y,
          dz = (u.z || 0) - (o.z || 0);
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < sepR2 && d2 >= 1e-3) near.push(o);
      }
    }
  if (near.length > 1) near.sort((a, b) => a._sepSeq - b._sepSeq);
  for (const o of near) {
    const dx = u.x - o.x,
      dy = u.y - o.y,
      dz = (u.z || 0) - (o.z || 0);
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const w = (sepR - d) / sepR;
    sx += (dx / d) * w;
    sy += (dy / d) * w;
    sz += (dz / d) * w;
    if (++hits >= 4) break;
  }
  if (hits > 0) {
    dir.gx += sx * 85;
    dir.gy += sy * 85;
    dir.gz = clamp((dir.gz ?? u.z ?? 0) + sz * 55, Z_LEASH_MIN, Z_LEASH_MAX);
  }
  return dir;
}

const _lead = { x: 0, y: 0, z: 0 };

// A friendly craft close enough to drag a pursuer past: within 1000, not evading itself, and not behind us (we should
// not have to turn back through the pursuer to reach it).
function dragPartner(world, u, threat) {
  const team = u.player?.team;
  if (team === undefined || !world.squads) return null;
  const hx = Math.cos(u.heading || 0),
    hy = Math.sin(u.heading || 0);
  let best = null,
    bd = 1000 * 1000;
  for (const sq of world.squads) {
    if (!sq || sq.dead || sq.player?.team !== team) continue;
    for (const f of sq.fighters || []) {
      if (f === u || f.dead || f.hyper || f === threat || f.fstate?.fotg?.evadeWas > 0) continue;
      if (world.starfighterMode && shipRoleProfile(f).role === SHIP_ROLE.BOMBER) continue; // (it would not take the shot)
      const dx = f.x - u.x,
        dy = f.y - u.y,
        d2 = dx * dx + dy * dy + ((f.z || 0) - (u.z || 0)) ** 2;
      if (d2 >= bd || d2 < 1) continue;
      if ((dx * hx + dy * hy) / Math.sqrt(d2) < -0.2) continue;
      bd = d2;
      best = f;
    }
  }
  return best;
}

// Where a craft losing a fight runs to: the nearest friendly capital ship or station within 6000, else the nearest
// friendly craft of another squadron within 3000, else straight away from the enemy it was fighting.
function retreatPoint(world, u, from) {
  const team = u.player?.team;
  let best = null,
    bd = 6000 * 6000;
  for (const c of bigShipObstacles(world)) {
    if (c.player?.team !== team || !(c.isStation || (c.hitRadius || 0) >= 65)) continue;
    const d2 = (c.x - u.x) ** 2 + (c.y - u.y) ** 2;
    if (d2 < bd) {
      bd = d2;
      best = c;
    }
  }
  if (best) return { x: best.x, y: best.y, z: best.z || 0, ship: best };
  bd = 3000 * 3000;
  for (const sq of world.squads || []) {
    if (!sq || sq.dead || sq === u.squad || sq.player?.team !== team) continue;
    for (const f of sq.fighters || []) {
      if (f.dead || f.hyper) continue;
      const d2 = (f.x - u.x) ** 2 + (f.y - u.y) ** 2;
      if (d2 < bd) {
        bd = d2;
        best = f;
      }
    }
  }
  if (best) return { x: best.x, y: best.y, z: best.z || 0, ship: null };
  const away = from ? Math.atan2(u.y - from.y, u.x - from.x) : u.heading || 0;
  return { x: u.x + Math.cos(away) * 2500, y: u.y + Math.sin(away) * 2500, z: u.z || 0, ship: null };
}

// Whether chased craft `u` runs from `six` instead of turning with it: a choice each pilot makes for itself, only in a
// craft clearly faster than the pursuer's, the more often the faster it is, and the more it is the kind of pilot who
// runs. Only in a Starfighter mode, where every craft flies as a player's does.
export function runsFrom(world, u, fg, six, profile) {
  if (!world.starfighterMode || !six.isFighter || profile.role === SHIP_ROLE.BOMBER) return false;
  const mine = u.maxSpeed * sfCraftFlight(u.type).pace,
    theirs = six.maxSpeed * sfCraftFlight(six.type).pace;
  const edge = mine / Math.max(1, theirs);
  // (a lasting trait of this pilot: fixed by who it is, not by the moment)
  const temper = detUnitRand(u, 0, 41);
  const chance = clamp((edge - RUN_FROM) * 0.9, 0, 0.35) * (0.35 + temper);
  return detUnitRand(u, world.time, 42) < chance;
}

// Speed and boost: no craft flies faster than its ship's top speed except on a boost, which lasts BOOST_TIME, needs
// BOOST_COOLDOWN to come back (both scaled by its class's afterburner, as a pilot's are), and shows as the glow. A craft that wants more than top speed (closing on
// a target, escaping, surging out of a break) boosts if it is ready, as often as its difficulty's boostUse allows. In a
// Starfighter mode a boost is a player's: it brings the craft quickly up to its top speed and no further (fightermoves.js
// gives it the quicker pick-up), so a craft well below its top speed that wants it boosts too; only cruising goes
// faster (and a boost in a cruise, up to the cruising speed: sfcruise.js).
function governSpeed(world, u, fg, skill, dir, top, dt, foe = null) {
  fg.boostLeft = Math.max(0, (fg.boostLeft || 0) - dt);
  fg.boostCd = Math.max(0, (fg.boostCd || 0) - dt);
  const short = world.starfighterMode && dir && dir.want >= top * 0.98 && u.speed < top * 0.8;
  if (dir && (dir.want > top * 1.02 || short) && fg.boostLeft <= 0 && fg.boostCd <= 0 && detUnitRand(u, Math.floor(world.time), 31) < skill.boostUse) {
    const tank = boostTankOf(u.type);
    fg.boostLeft = BOOST_TIME * tank;
    fg.boostCd = fg.boostLeft + (BOOST_COOLDOWN * tank) / BOOST_REGEN;
  }
  const boosting = fg.boostLeft > 0;
  const st = u.fstate;
  st.boostBlend = (st.boostBlend || 0) + ((boosting ? 1 : 0) - (st.boostBlend || 0)) * Math.min(1, dt * (boosting ? 2.5 : 1.2));
  const asked = dir ? dir.want : 0;
  if (dir) dir.want = Math.min(dir.want, top * (boosting && !world.starfighterMode ? BOOST_SPEED : 1));
  // On a long flight it cruises as a pilot does (sfcruise.js).
  if (dir && world.starfighterMode) {
    const load = Math.min(1, Math.abs(wrapAngle(Math.atan2(dir.gy - u.y, dir.gx - u.x) - u.heading)) / 1.15),
      cruising = stepCruise(world, u, dt, { top, ready: !!dir.cruise, load, boosting, firing: !!dir.fireAt });
    // (a leader a little slower than it could, so the craft forming up on it can catch up)
    if (cruising) dir.want = Math.max(dir.want, dir.follow ? Math.min(cruising, asked) : cruising * 0.94);
    // Dealing with a human pilot, it flies no faster than its difficulty's humanPace, or humanPaceHit just after a hit
    // (sfdifficulty.js), so a pilot at full throttle closes. A missile dodge is as fast as it likes.
    // It turns at its difficulty's humanTurn share as well (fightermoves.js).
    // (and gains speed at its humanAccel share; and on Easy and Medium never flies faster than humanPilotPace of the
    // pilot's own craft's top speed, so a fast craft's runs stay within the pilot's reach)
    fg.turnScale = skill.vsHuman ? skill.humanTurn ?? 1 : 1;
    fg.accelScale = skill.vsHuman ? skill.humanAccel ?? 1 : 1;
    if (skill.vsHuman && !(fg.evadeTimer > 0 && fg.evadeMode === 'missile')) {
      dir.want = Math.min(dir.want, top * (world.time - (u.lastHitTime ?? -99) > HUMAN_SHOT_MEMORY ? skill.humanPace : skill.humanPaceHit));
      const fp = foe && skill.humanPilotPace ? sfCraftFlight(foe.type) : null;
      if (fp && foe.maxSpeed > 0) dir.want = Math.min(dir.want, foe.maxSpeed * fp.pace * skill.humanPilotPace);
    }
  }
  return dir;
}

// --- Starfighter modes: what a craft does, and why -------------------------------------------------------------
// Every AI craft decides for itself, each step. The first of these that applies is what it flies:
//   1. a missile about to hit: break for it;
//   2. its own defence: someone on its tail or shooting it (startDefence, reviewDefence);
//   3. the turn away after it passes its target (extend), or falling back, hurt and outnumbered;
//   4. the pilot's orders, in a squadron a person leads (attack my target, cover me);
//   5. its friends: a pursuer dragged past it, or whoever is attacking its wingman (pairAttacker);
//   6. getting back inside its squadron's leash (squad.sfLeash);
//   7. its own fight: the target it or its pair chose (sfTarget);
//   8. its squadron's job: the target, ship or place its director sent it to (sfDestination);
//   9. nothing at all to do: looking for a fight (seekTarget).
// Orders and leashes choose where 6 to 9 go. They never touch 1 to 5, so a new order cannot pull a craft out of its
// own defence or its wingman's. Staying off hulls and other craft, inside the map and between the altitude limits
// bends whichever of them is flown (here and in fighterflight.js). Craft flown by a person are steered by none of it.
//
// A squadron travels together and fights in pairs. A craft whose wingman is gone pairs up with another left alone, and
// an odd one out joins a pair. Nothing a craft does in a fight is copied by the rest of its squadron: those with
// nothing to fight fly on behind the first craft that is also travelling, never behind one that is fighting.

const TAIL_RANGE = 560, // how near a pursuer must be to be noticed on a craft's tail...
  TAIL_CONE = 0.26, // ...and how closely its nose must be on it (so a squadmate beside its real target does not count)
  SHOT_RANGE = 1700, // who shot a craft matters to it this far out
  PAIR_RANGE = 2300, // how far a craft goes for its wingman (a little further than a pilot's guns reach)
  KEEP_RANGE = 1700, // a target is taken within LOCAL_DOGFIGHT_RANGE and kept until this far
  TARGET_HOLD = 2, // seconds a live target is kept before a nearer one can replace it
  FLEE_COOLDOWN = 12, // seconds between one run and the next
  SEEK_EVERY = 2, // seconds between looks for a fight, for a squadron with nothing to do
  GUARD_ORBIT = 320,
  WATCH_RADIUS = 500,
  FOLLOW_RANGE = 2500;
// A craft goes back inside its leash once it is past it, until it is LEASH_IN of the way out or nearer. It takes on
// targets up to LEASH_TAKE of the way out, so one that sits on the edge does not pull it back and forth.
const LEASH_IN = 0.8,
  LEASH_TAKE = 0.9;
const PLANS = ['jink', 'turn', 'brake_trap', 'spiral', 'drag', 'run'];

// The craft a craft is dealing with right now: whoever it is evading, the one it just passed, or its target.
const foeOf = fg => (fg.evadeTimer > 0 ? fg.evadeThreat : fg.extendTimer > 0 ? fg.extendFrom : fg.foe);
const HUMAN_SHOT_MEMORY = 1; // seconds after a hit that it counts as under fire
const flownByPerson = (world, u) => (world.isPossessed ? world.isPossessed(u) : !!(world.possessedEntityId && u.id === world.possessedEntityId));
const between = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

// How far round a craft's nose another is: 1 dead ahead, 0 abeam, -1 dead astern.
function aheadOf(u, e) {
  const dx = e.x - u.x,
    dy = e.y - u.y,
    dz = (e.z || 0) - (u.z || 0),
    p = u.pitch || 0,
    d = Math.hypot(dx, dy, dz) || 1;
  return ((dx * Math.cos(u.heading) + dy * Math.sin(u.heading)) * Math.cos(p) + dz * Math.sin(p)) / d;
}

// The craft in squadrons, by team, gathered once a step instead of every craft going through every squadron.
function craftByTeam(world) {
  if (world._sfCraftAt === world.time && world._sfCraft) return world._sfCraft;
  world._sfCraftAt = world.time;
  const map = (world._sfCraft ||= new Map());
  for (const list of map.values()) list.length = 0;
  for (const sq of world.squads || []) {
    if (!sq || sq.dead || !sq.player || sq.player.id < 0 || !sq.fighters) continue;
    let list = map.get(sq.player.team);
    if (!list) map.set(sq.player.team, (list = []));
    for (const f of sq.fighters) if (!f.dead && !f.hyper) list.push(f);
  }
  // (and where each was at this first look, in `places`: x, y and z, three numbers a craft)
  for (const list of map.values()) {
    if (!(list.places?.length >= list.length * 3)) list.places = new Float64Array(Math.max(256, list.length * 6));
    for (let i = 0, j = 0; i < list.length; i++, j += 3) {
      list.places[j] = list[i].x;
      list.places[j + 1] = list[i].y;
      list.places[j + 2] = list[i].z || 0;
    }
  }
  return map;
}

// Whether `e` is an enemy craft that can be fought now.
const fightable = (u, e) => !!e && e.isFighter !== false && !e.dead && !e.hyper && !e.cloaked && e.player?.team !== u.player?.team;

// The nearest enemy on this craft's tail: behind it, with its nose on it. (An AI pursuer is known by its target as
// well, so one that is pulling lead still counts.)
function tailOf(world, u, range) {
  const r2 = range * range,
    far = (range + PLACE_SLACK) ** 2,
    ux = u.x,
    uy = u.y,
    uz = u.z || 0;
  let best = null,
    bd = r2;
  for (const [team, list] of craftByTeam(world)) {
    if (team === u.player?.team) continue;
    const places = list.places;
    for (let i = 0, j = 0; i < list.length; i++, j += 3) {
      const px = places[j] - ux,
        py = places[j + 1] - uy,
        pz = places[j + 2] - uz;
      if (px * px + py * py + pz * pz > far) continue;
      const e = list[i];
      if (e.dead || e.cloaked) continue;
      const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2 + ((e.z || 0) - (u.z || 0)) ** 2;
      if (d2 >= bd || aheadOf(u, e) > -0.1) continue;
      const cone = e.fstate?.partnerWas === u && !flownByPerson(world, e) ? 0.72 : TAIL_CONE;
      if (!world.inCone(e, u.x, u.y, u.z || 0, cone, cone, r2) || (world.canSee && !world.canSee(u.player, e))) continue;
      bd = d2;
      best = e;
    }
  }
  return best;
}

// The enemy craft, if any, that last hit this one within `secs`.
function shooterOf(world, u, secs) {
  if (world.time - (u.lastHitTime ?? -99) > secs) return null;
  const by = u.hitFrom;
  return by?.isFighter && fightable(u, by) && (!world.canSee || world.canSee(u.player, by)) ? by : null;
}

// Whether a wingman pair is in a fight: one of its craft is on an enemy craft within PAIR_BUSY, or is being shot at or
// has one on its tail (sfai.js: a pair in a fight takes the sector the fight carries it to).
const PAIR_BUSY = 2500;
export function pairBusy(world, pair) {
  for (const f of pair || []) {
    const fg = !f.dead && !f.hyper ? f.fstate?.fotg : null;
    if (!fg) continue;
    if ((fightable(f, fg.foe) && between(f, fg.foe) < PAIR_BUSY) || fightable(f, fg.sixThreat) || shooterOf(world, f, 3)) return true;
  }
  return false;
}

// Splits a squadron's craft into pairs. Pairs stay together; only craft whose wingman is gone are paired again, and an
// odd one out joins the last pair. A craft flown by a person is in none (its squadmates take its orders instead).
function pairUp(world, squad) {
  let key = 1;
  for (const f of squad.fighters) if (!f.dead && !flownByPerson(world, f)) key = (Math.imul(key, 31) + f.id) | 0;
  if (squad.sfPairKey === key) return;
  squad.sfPairKey = key;
  const live = squad.fighters.filter(f => !f.dead && f.fstate && !flownByPerson(world, f)),
    pairs = [],
    loose = [];
  for (const old of squad.sfPairs || []) {
    const left = old.filter(f => live.includes(f));
    if (left.length >= 2) pairs.push(left.splice(0, 2));
    loose.push(...left);
  }
  for (const f of live) if (!loose.includes(f) && !pairs.some(p => p.includes(f))) loose.push(f);
  loose.sort((a, b) => (a.member ?? 0) - (b.member ?? 0) || a.id - b.id);
  while (loose.length >= 2) pairs.push(loose.splice(0, 2));
  if (loose.length && pairs.length) pairs[pairs.length - 1].push(loose[0]);
  else if (loose.length) pairs.push(loose);
  squad.sfPairs = pairs;
  pairs.forEach((pair, n) => {
    for (const f of pair) {
      const fg = getFotgState(f);
      fg.pair = pair;
      fg.pairNo = n;
    }
  });
}

// Whoever is attacking a craft's wingman: shooting it, or known to be on its tail.
// In a squadron a person leads, its first pair are that pilot's wingmen too: they turn on whoever is shooting the pilot
// or is on the pilot's tail, as on their own wingman's.
function pairAttacker(world, u, fg) {
  if (fg.pair)
    for (const m of fg.pair) {
      if (m === u || m.dead || m.hyper) continue;
      const six = m.fstate?.fotg?.sixThreat,
        by = shooterOf(world, m, 2.5) || (fightable(u, six) ? six : null);
      if (by && between(u, by) < PAIR_RANGE) return by;
    }
  const sq = u.squad;
  if (sq?.direct && !(fg.pairNo > 0))
    for (const m of sq.fighters) {
      if (m === u || m.dead || m.hyper || !flownByPerson(world, m)) continue;
      const by = shooterOf(world, m, 2.5) || tailOf(world, m, TAIL_RANGE * 1.5);
      if (by && fightable(u, by) && between(u, by) < PAIR_RANGE) return by;
    }
  return null;
}

// Whether `e` is a person's craft that as many of this one's side are already attacking as its difficulty sends after
// one: attackersAlone, or attackersWithAllies when that pilot has other friendly squadrons near. Craft defending
// themselves or their wingman do not wait for a place. `held`: for a craft already attacking, which gives its place up
// only to those that come before it.
function crowded(world, u, e, skill, held = false) {
  if (!flownByPerson(world, e)) return false;
  let room = localOdds(world, e).others > 0 ? skill.attackersWithAllies : skill.attackersAlone;
  for (const f of craftByTeam(world).get(u.player?.team) || []) {
    if (f === u || f.dead || f.fstate?.partnerWas !== e || (held && f.id > u.id)) continue;
    const state = f.fstate.fotg?.stateWas;
    if ((state === FOTG_STATE.INTERCEPT || state === FOTG_STATE.EXTEND) && --room <= 0) return true;
  }
  return false;
}

function takeTarget(world, u, fg, e) {
  if (u.fstate.partner !== e) {
    u.fstate.partner = e;
    fg.targetAt = fg.chaseAt = world.time;
    fg.chaseGap = between(u, e);
  }
  fg.engageTimer = Math.max(fg.engageTimer, 4);
  return e;
}

// The leash this craft's squadron fights inside, if its director set one (or its wingman pair's own sector in a Fleet
// Battle: squad.sfPairAt, none while the craft is in a fight); keeps `fg.leashBack`, whether the craft is on
// its way back inside it. (A squadron a person leads has none.)
function leashOf(u, fg, squad) {
  const P = squad && !squad.direct && squad.sfLeash && fg.pair ? squad.sfPairAt?.[fg.pair[0].id] : null;
  const L = P || (squad && !squad.direct ? squad.sfLeash : null);
  // (a pair with a sector of its own is not held back while it fights or goes after the enemy its commander gave it: its
  // sector follows the fight, sfai.js pairSectors)
  if (!L || !(L.r > 0) || (P && (fightable(u, P.foe) || (fightable(u, fg.foe) && between(u, fg.foe) < PAIR_BUSY) || fightable(u, fg.sixThreat)))) {
    fg.leashBack = false;
    return null;
  }
  const d = between(u, L);
  if (d > L.r) fg.leashBack = true;
  else if (d < L.r * LEASH_IN) fg.leashBack = false;
  return L;
}

// The enemy craft this one fights, or null. `doScan`: whether it looks round for a new one this step.
function sfTarget(world, u, fg, ctx, profile, skill, doScan, leash) {
  const { squad, tgt, protectUnit = null, exactTarget = null } = ctx;
  const st = u.fstate,
    now = world.time,
    order = squad?.order,
    bomber = profile.role === SHIP_ROLE.BOMBER;
  // A bomber sent at a ship keeps to it; any other fights back, but only goes looking for craft when sent at them.
  const busy = bomber && ((tgt && !tgt.isSquad) || (order?.kind === 'attack' && order.target && !order.target.dead && !order.target.isSquad && !squad.direct)),
    hunts = !bomber || !!tgt?.isSquad;
  if (exactTarget && !exactTarget.dead && exactTarget.isFighter) return takeTarget(world, u, fg, exactTarget);
  if (u.retreatFlight || u.sfDrone) return null;

  const call = fg.dragCall;
  if (call) {
    if (call.until <= now || !fightable(u, call.threat)) fg.dragCall = null;
    else if (!busy) return takeTarget(world, u, fg, call.threat);
  }
  // The wingman's attacker, after the time it takes to notice, and for a while once it has broken off.
  if (doScan && !protectUnit && !busy) {
    const by = pairAttacker(world, u, fg);
    if (by) {
      if (fg.mateBy !== by) {
        fg.mateBy = by;
        fg.mateAt = now;
      }
      fg.mateSeen = now;
      if (now - fg.mateAt >= skill.mateReaction) {
        fg.assist = by;
        fg.assistUntil = now + 4;
      }
    } else if (fg.mateBy && now - fg.mateSeen > 2) fg.mateBy = null;
  }
  if (fg.assist) {
    if (now < fg.assistUntil && !protectUnit && fightable(u, fg.assist) && between(u, fg.assist) < PAIR_RANGE * 1.2) return takeTarget(world, u, fg, fg.assist);
    fg.assist = null;
  }
  if (protectUnit) {
    if (doScan) {
      const th = findThreatFor(world, u, protectUnit, 1100);
      if (th) return takeTarget(world, u, fg, th);
      if (bomber) st.partner = null;
    } else if (fightable(u, st.partner) && Math.hypot(st.partner.x - protectUnit.x, st.partner.y - protectUnit.y) <= 1250) return st.partner;
  }

  const prefer = tgt ? (tgt.isSquad ? tgt : null) : !squad?.direct && order?.kind === 'attack' && order.target?.isSquad && !order.target.dead ? order.target : null;
  const within = e => !leash || between(e, leash) < leash.r * (fg.leashBack ? LEASH_IN : LEASH_TAKE);
  const shooter = busy ? null : shooterOf(world, u, 2.5);
  let p = fightable(u, st.partner) ? st.partner : null,
    d = p ? between(u, p) : 0;
  if (p) {
    const far = d > (prefer && p.squad === prefer ? KEEP_RANGE * 2 : KEEP_RANGE),
      out = leash && !(p === shooter && d < 1000) && (fg.leashBack ? !within(p) : between(p, leash) > leash.r * 1.1);
    if (far || out || busy || (!hunts && p !== shooter && !(p === fg.sixThreat) && d > 900) || (doScan && world.canSee && !world.canSee(u.player, p))) p = null;
    else if (doScan && p !== shooter && p !== fg.sixThreat && now - fg.targetAt > 4 && crowded(world, u, p, skill, true)) p = null;
  }
  if (!doScan) return (st.partner = p);

  // Whoever is shooting it, unless it is already in a closer fight.
  if (shooter && shooter !== p && (!p || (now - (fg.targetAt ?? -99) > TARGET_HOLD && between(u, shooter) < d * 1.3))) return takeTarget(world, u, fg, shooter);
  if (p && hunts) {
    let other = null;
    if (now - fg.targetAt > TARGET_HOLD && d > 700) other = findLocalDogfightTarget(world, u, null, 480, 0, within);
    // A chase that is not closing, and has no shot, is given up for a target nearer by.
    if (!other && now - fg.chaseAt > skill.adaptTime * 2.5) {
      if (d > 500 && d > fg.chaseGap - 60 && aheadOf(u, p) < 0.97) other = findLocalDogfightTarget(world, u, null, Math.min(d * 0.9, LOCAL_DOGFIGHT_RANGE), 0, e => e !== p && within(e));
      fg.chaseAt = now;
      fg.chaseGap = d;
    }
    if (other && other !== p) return takeTarget(world, u, fg, other);
  }
  if (p || !hunts) return (st.partner = p);

  // Nothing to fight: its pair's target, the best one near, the squadron it was sent at, or a squadmate's attacker.
  const head = fg.pair?.[0];
  const its = head && head !== u && !head.dead ? head.fstate.partner : null;
  if (fightable(u, its) && between(u, its) < KEEP_RANGE * 0.9 && within(its) && !crowded(world, u, its, skill)) return takeTarget(world, u, fg, its);
  const near = findLocalDogfightTarget(world, u, prefer, tgt && !tgt.isSquad && !(fg.engageTimer > 0) ? 900 : LOCAL_DOGFIGHT_RANGE, fg.pairNo || 0, within);
  if (near) return takeTarget(world, u, fg, near);
  if (prefer) {
    const reach = tgt === prefer && squad?.direct ? Infinity : KEEP_RANGE;
    let best = null,
      bd = reach;
    for (const e of prefer.fighters) {
      if (!fightable(u, e) || !within(e) || crowded(world, u, e, skill)) continue;
      const ed = between(u, e);
      if (ed < bd) {
        bd = ed;
        best = e;
      }
    }
    if (best) return takeTarget(world, u, fg, best);
  }
  if (squad && !protectUnit) {
    for (const m of squad.fighters) {
      if (m === u || m.dead) continue;
      const by = shooterOf(world, m, 2.4);
      if (!by || between(u, by) > PAIR_RANGE || !within(by) || crowded(world, u, by, skill)) continue;
      // (rolled for each pair, so the two of them go together)
      if (detUnitRand(fg.pair?.[0] || u, Math.floor(now / 4), 33) < 0.4 + 0.6 * skill.teamwork) return takeTarget(world, u, fg, by);
      break;
    }
  }
  return (st.partner = null);
}

// How well each defence suits this craft against this pursuer, from how they compare. `judgement` sets how far that
// counts: without it a pilot nearly always does the same thing.
function choosePlan(world, u, fg, six, profile, skill, dist, mate) {
  const mine = sfCraftFlight(u.type),
    theirs = sfCraftFlight(six.type),
    speed = (u.maxSpeed * mine.pace) / Math.max(1, six.maxSpeed * theirs.pace) || 1,
    turn = mine.yaw / theirs.yaw || 1,
    hurt = totalHealth(u) / Math.max(1, (u.maxHealth || u.maxHp || 1) + (u.maxShield || 0)) < 0.45,
    bomber = profile.role === SHIP_ROLE.BOMBER,
    j = skill.judgement;
  let best = -1,
    bs = -Infinity;
  for (let i = 0; i < PLANS.length; i++) {
    if (fg.planTried & (1 << i)) continue;
    let s;
    switch (PLANS[i]) {
      case 'jink':
        s = 1;
        break;
      case 'turn': // into the pursuer, to fight it: for a craft that turns as well, and can take some fire
        s = 0.65 + j * (clamp((turn - 1) * 1.2, -0.15, 0.4) + (hurt ? -0.3 : 0.1)) - (dist < 200 ? 0.2 : 0) + (profile.turnFight || 0);
        break;
      case 'brake_trap': // slow and turn so a pursuer closing too fast flies past: best for the slower or heavier craft
        if (skill.brakeFactor >= 0.75 || dist > (bomber ? 520 : 340) || (j >= 0.5 && six.speed < u.speed * 1.12)) continue;
        s = 0.9 + j * (speed < 0.95 || turn < 0.95 ? 0.6 : 0.2);
        break;
      case 'spiral': // a tight climbing or diving spiral: a craft that turns badly does best never easing its turn
        if (!(skill.jinkInterval > 0)) continue;
        s = 0.75 + j * (turn < 0.8 ? 0.4 : 0.1);
        break;
      case 'drag': // across a friend's guns
        if (!mate) continue;
        s = 0.95 + j * (speed < 1 ? 0.5 : 0.15) + (bomber ? 0.3 : 0);
        break;
      default: // run: only with a craft that is clearly faster
        if (!(fg.fleeCd <= world.time) || !runsFrom(world, u, fg, six, profile)) continue;
        s = 1.8;
    }
    s += detUnitRand(u, world.time, 50 + i) * (0.25 + 0.3 * j);
    if (s > bs) {
      bs = s;
      best = i;
    }
  }
  if (best >= 0) return best;
  // Everything that can be flown has been tried: start over, but not with the last one.
  fg.planTried = fg.plan >= 0 ? 1 << fg.plan : 0;
  return fg.plan === 0 ? 1 : 0;
}

// Starts a defence against `six` (null when a craft is hit by something it cannot turn on: it just breaks and jinks).
// Against the same pursuer a pilot tends to repeat its last defence, the more so the less its judgement, until that has
// failed for its difficulty's adaptTime.
function startDefence(world, u, fg, six, profile, skill, gzBase) {
  const now = world.time,
    rand = salt => detUnitRand(u, now, salt);
  if (now - (fg.defendedAt ?? -99) > 6 || fg.evadeThreat !== six) {
    fg.planTried = 0;
    fg.planFail = 0;
    fg.plan = -1;
  }
  const dist = six ? between(u, six) : 0,
    bomber = profile.role === SHIP_ROLE.BOMBER;
  const mate = six && skill.dragChance > 0 && detUnitRand(u, Math.floor(now / 3), 32) < skill.dragChance ? dragPartner(world, u, six) : null;
  let plan = 0;
  if (six) {
    plan = fg.plan;
    const again = (plan === 0 || plan === 1 || plan === 3) && rand(70) >= 0.7 * skill.judgement;
    if (plan >= 0 && fg.planFail >= skill.adaptTime) fg.planTried |= 1 << plan;
    if (!again || fg.planFail >= skill.adaptTime) {
      plan = choosePlan(world, u, fg, six, profile, skill, dist, mate);
      fg.planFail = 0;
    }
  }
  fg.plan = plan;
  fg.planAt = fg.defendedAt = now;
  fg.planGap = dist;
  fg.planClear = 0;
  fg.planSeq = (fg.planSeq || 0) + 1;
  fg.sixTime = 0;
  fg.extendTimer = 0;
  fg.evadeThreat = six;
  fg.evadeMode = PLANS[plan];
  fg.evadeCooldown = skill.evadeCooldown;
  fg.evadeDir = rand(6) >= 0.5 ? 1 : -1;
  fg.evadePitch = (u.z || 0) > gzBase + 340 ? -1 : (u.z || 0) < gzBase - 340 ? 1 : rand(3) >= 0.5 ? 1 : -1;
  fg.evadePhase = 0;
  fg.evadePhaseTimer = skill.jinkInterval || 0;
  fg.evadeTimer = 2 + rand(5);
  fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.15);
  fg.evadeZ = clamp((u.z || 0) + fg.evadePitch * 160, Z_LEASH_MIN, Z_LEASH_MAX);
  switch (fg.evadeMode) {
    case 'turn': {
      // round the side the pursuer is already on
      const side = wrapAngle(Math.atan2(six.y - u.y, six.x - u.x) - u.heading);
      if (Math.abs(side) < 2.9) fg.evadeDir = side < 0 ? -1 : 1;
      fg.evadeTimer = 3.4;
      break;
    }
    case 'brake_trap':
      fg.evadePhaseTimer = 0.9 + rand(13) * 0.4 + (bomber ? 0.5 : 0);
      fg.evadeTimer = 2.4 + (bomber ? 0.6 : 0);
      fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.45);
      break;
    case 'spiral':
      fg.evadeTimer = 3;
      break;
    case 'drag':
      fg.evadeTimer = 3.2;
      fg.evadePhaseTimer = 0;
      fg.dragMate = mate;
      callDrag(world, u, mate, { threat: six, until: now + 4 });
      break;
    case 'run':
      fg.evadeTimer = RUN_TIME + rand(43);
      fg.fleeCd = now + FLEE_COOLDOWN;
      fg.weaveAt = 0;
      break;
  }
  // A bomber calls a friend nearby onto its pursuer whatever it does itself.
  if (bomber && six && fg.evadeMode !== 'drag' && detUnitRand(u, Math.floor(now / 3), 36) < skill.teamwork) {
    const help = dragPartner(world, u, six);
    if (help) callDrag(world, u, help, { threat: six, until: now + 4 });
  }
}

// Watches a defence under way. Once the pursuer is out in front, or has lost it, the craft turns to fight; one that has
// gone on failing for the difficulty's adaptTime is dropped for another that has not been tried. (Easy pilots see a
// move through before they turn back.)
function reviewDefence(world, u, fg, profile, skill, dt, gzBase, fightsBack) {
  const th = fg.evadeThreat,
    now = world.time;
  if (!th || fg.evadeMode === 'missile') return;
  fg.defendedAt = now;
  if (!fightable(u, th)) {
    fg.evadeTimer = 0;
    return;
  }
  const d = between(u, th),
    ahead = aheadOf(u, th),
    flown = now - fg.planAt,
    hit = now - (u.lastHitTime ?? -99) < 0.7 && u.hitFrom === th,
    tailed = ahead < 0 && world.inCone(th, u.x, u.y, u.z || 0, 0.4, 0.4, 1000 * 1000),
    failing = hit || (fg.evadeMode === 'run' ? tailed && flown > 0.8 && d < fg.planGap + 30 * (flown - 0.8) : tailed);
  fg.planFail = failing ? fg.planFail + dt * (hit ? 1.6 : 1) : Math.max(0, fg.planFail - dt * 0.5);
  fg.planClear = tailed || hit ? 0 : fg.planClear + dt;
  if (skill.judgement >= 0.5 && flown > 0.6 && fg.evadeMode !== 'run' && ((ahead > 0.5 && d < 1200) || fg.planClear > 1.1)) {
    fg.evadeTimer = 0;
    fg.evadeCooldown = Math.min(fg.evadeCooldown, 0.6);
    if (fightsBack && d < KEEP_RANGE) takeTarget(world, u, fg, th);
    return;
  }
  if (fg.planFail >= skill.adaptTime && flown >= Math.min(1, skill.adaptTime)) startDefence(world, u, fg, th, profile, skill, gzBase);
  else if (fg.evadeTimer <= dt) {
    if (tailed) fg.evadeCooldown = Math.min(fg.evadeCooldown, skill.adaptTime * 0.5);
    if (fightsBack && d < KEEP_RANGE) takeTarget(world, u, fg, th);
  }
}

// A new course every so often for a craft flying away from `from` toward `base`, at no fixed time or side, so its path
// cannot be led. How wide it swings and how often are its difficulty's.
function weaveCourse(world, u, fg, base, skill, dt) {
  fg.weaveAt = (fg.weaveAt || 0) - dt;
  if (fg.weaveAt <= 0) {
    const now = world.time;
    if (detUnitRand(u, now, 60) < 0.7) fg.weaveDir = -(fg.weaveDir || fg.evadeDir);
    fg.weaveOff = (fg.weaveDir || 1) * (0.45 + 0.75 * detUnitRand(u, now, 61)) * skill.runWeave;
    fg.weaveAt = skill.runTurnEvery * (0.6 + 0.8 * detUnitRand(u, now, 62));
    const up = (u.z || 0) > Z_LEASH_MAX - 120 ? -1 : (u.z || 0) < Z_LEASH_MIN + 120 ? 1 : detUnitRand(u, now, 63) >= 0.5 ? 1 : -1;
    fg.evadeZ = clamp((u.z || 0) + up * (90 + 260 * detUnitRand(u, now, 64)) * skill.runWeave, Z_LEASH_MIN, Z_LEASH_MAX);
  }
  return wrapAngle(base + fg.weaveOff);
}

// Whether this craft should fall back: badly hurt and outnumbered, with no friendly ship near, and no other pair of its
// squadron already falling back, so a squadron never leaves a fight together.
function fallsBack(world, u, fg, squad, skill) {
  if (squad?.direct || totalHealth(u) > 0.5 * ((u.maxHealth || u.maxHp || 1) + (u.maxShield || 0))) return false;
  const o = localOdds(world, u);
  if (o.foes < 2 || o.nearShip || o.foes < (o.friends + 1) * skill.retreatRatio) return false;
  if (squad) for (const f of squad.fighters) if (f !== u && !f.dead && f.fstate?.fotg?.retreatTimer > 0 && !fg.pair?.includes(f)) return false;
  return true;
}

// How many other squadrons of its side are on their way to each enemy squadron.
function seekClaims(world, u, squad) {
  const claimed = new Map();
  for (const q of world.squads) {
    if (q === squad || q.dead || q.player?.team !== u.player?.team) continue;
    const t = q.sfSeekWas && !q.sfSeekWas.dead && world.time < q.sfSeekUntilWas + 1 ? q.sfSeekWas.squad : q.order?.kind === 'attack' ? q.order.target : null;
    if (t) claimed.set(t, (claimed.get(t) || 0) + 1);
  }
  return claimed;
}

// The enemy craft a squadron with nothing to do goes looking for: the nearest, a little further for each friendly
// squadron already on its way to that squadron. One answer for the whole squadron, so it travels together.
function seekTarget(world, u, squad, leash) {
  // (a Fleet Battle wingman pair with its own sector looks for its own: sfai.js pairSectors)
  const box = leash?.head ? leash : squad;
  if (fightable(u, box.sfSeek) && world.time < box.sfSeekUntil) return box.sfSeek;
  box.sfSeekUntil = world.time + SEEK_EVERY;
  // (how many are on their way to each, counted once there is one it may take: an escort often has none in its leash)
  let claimed = null;
  const take = leash ? leash.r * LEASH_TAKE : 0;
  let best = null,
    bs = Infinity;
  for (const [team, list] of craftByTeam(world)) {
    if (team === u.player?.team) continue;
    for (const e of list) {
      if (e.dead || e.cloaked || (leash && (e.x - leash.x > take || leash.x - e.x > take || between(e, leash) > take))) continue;
      claimed ||= seekClaims(world, u, squad);
      const s = between(u, e) + 900 * (claimed.get(e.squad) || 0);
      if (s < bs) {
        bs = s;
        best = e;
      }
    }
  }
  return (box.sfSeek = best);
}

// Where a craft with nothing to fight goes, in `out`: x, y, z, and `r`, how far out it circles once there (0: it flies
// at it).
function sfDestination(world, u, fg, ctx, leash, out) {
  const { squad, tgt, lead, gzBase } = ctx,
    order = squad.order,
    set = (p, r, z = p.z) => {
      out.x = p.x;
      out.y = p.y;
      out.z = z ?? gzBase;
      out.r = r;
      return out;
    };
  if (leash && fg.leashBack) return set(leash, leash.r * 0.4);
  // While squadmates fight a pilot who already has as many attackers as may go after one, the rest do not fly off: they
  // circle the fight, ready for their turn. (An escort stays with what it guards, and bombers with their target.)
  if (order?.kind !== 'guard' && shipRoleProfile(u).role !== SHIP_ROLE.BOMBER)
    for (const f of squad.fighters) {
      const e = f !== u && !f.dead ? f.fstate?.partner : null;
      if (e && flownByPerson(world, e) && fightable(u, e) && between(u, e) < KEEP_RANGE) return set(e, WATCH_RADIUS);
    }
  // (a target outside its leash is not for it: it waits at the leash for what comes in)
  const sent = tgt || (squad.target && !squad.target.dead ? squad.target : null) || (order?.kind === 'attack' && order.target && !order.target.dead ? order.target : null),
    at = sent && (sent.isSquad ? sent.fighters.find(f => !f.dead) : sent);
  if (at && (!leash || between(at, leash) < leash.r + (at.hitRadius || 0))) return set(at, flownByPerson(world, at) ? WATCH_RADIUS : 0);
  if (order?.kind === 'guard' && order.target && !order.target.dead) {
    const g = order.target.isSquad ? order.target.fighters.find(f => !f.dead) : order.target;
    if (g) return set(g, GUARD_ORBIT + (g.isFighter ? 0 : g.hitRadius || 0));
  }
  if ((!order || order.kind === 'idle' || (leash && order.kind !== 'guard')) && shipRoleProfile(u).role !== SHIP_ROLE.BOMBER) {
    const e = seekTarget(world, u, squad, leash);
    if (e) return set(e, flownByPerson(world, e) ? WATCH_RADIUS : 0);
  }
  if (leash) return apart(fg, set(leash, Math.min(600, leash.r * 0.4)), leash.r * 0.4);
  if (squad.mode === 'move' && squad.goal) return apart(fg, set(squad.goal, 0), PAIR_APART);
  return apart(fg, set(squad.about || lead, 400, clamp(gzBase + Math.sin(world.time * 0.42 + (squad.id || 0) * 1.3) * 48, Z_LEASH_MIN, Z_LEASH_MAX)), PAIR_APART);
}

// A squadron's wingman pairs make their own way: the second and later pairs go to a place `most` or less to one side
// of their squadron's, each its own way round and a little higher or lower, so they do not fly as one group.
const PAIR_APART = 700;
function apart(fg, out, most) {
  const n = fg.pairNo || 0;
  if (!n) return out;
  const a = n * 2.4,
    d = Math.min(most, PAIR_APART);
  out.x += Math.cos(a) * d;
  out.y += Math.sin(a) * d;
  out.z = clamp(out.z + (n % 2 ? 160 : -160), Z_LEASH_MIN, Z_LEASH_MAX);
  return out;
}

// Travelling: the first craft of each wingman pair with nothing to fight goes where its pair was sent (or looks for a
// fight), and the others of the pair with nothing to fight keep formation on it, so a squadron travels as its pairs.
// One far from it, or on its way back inside the leash, flies there by itself.
const _dest = { x: 0, y: 0, z: 0, r: 0 };
function travel(world, u, fg, ctx, skill, profile, dt, leash) {
  const { squad, top, low } = ctx;
  fg.state = FOTG_STATE.FORMATION;
  fg.freeAt = world.time;
  let guide = null,
    slot = 0;
  const mates = fg.pair || squad.fighters;
  for (const f of mates) {
    if (f === u) break;
    if (f.dead || f.hyper || !(world.time - (f.fstate?.fotg?.freeAt ?? -99) < 0.05)) continue;
    if (guide) slot++;
    else if (between(u, f) < FOLLOW_RANGE && !f.fstate.fotg.leashBack) guide = f;
  }
  if (guide && !fg.leashBack) {
    const off = formationOffset(slot + 1, mates.length, 1 /* DAGGERS */, 1.6),
      ch = Math.cos(guide.heading),
      sh = Math.sin(guide.heading),
      cp = Math.cos(guide.pitch || 0),
      sp = Math.sin(guide.pitch || 0),
      lr = clamp((guide.roll || 0) * 0.4, -0.5, 0.5),
      ry = off.y * Math.cos(lr) - off.z * Math.sin(lr),
      rz = off.y * Math.sin(lr) + off.z * Math.cos(lr),
      px = guide.x + ch * cp * off.x - sh * ry,
      py = guide.y + sh * cp * off.x + ch * ry,
      along = (px - u.x) * ch + (py - u.y) * sh,
      on = Math.max(guide.speed, u.speed) / Math.max(0.1, u.turnRate);
    return {
      gx: px + ch * on,
      gy: py + sh * on,
      gz: clamp((guide.z || 0) + sp * off.x + cp * rz * 0.6, Z_LEASH_MIN, Z_LEASH_MAX),
      want: clamp(guide.speed + clamp(along * 0.9, -0.28 * top, 0.28 * top), low, world.starfighterMode ? Math.max(top, cruiseSpeed(u, top)) : top),
      cruise: guide.fstate.cruise?.speed > 0, // (with its leader, and no faster than keeps its place)
      follow: true,
      turnFactor: 0.75,
      fireAt: null,
      loopAllowed: true,
      modeTag: 'form'
    };
  }
  const to = sfDestination(world, u, fg, ctx, leash, _dest),
    d = Math.hypot(u.x - to.x, u.y - to.y),
    circling = to.r > 0 && d < to.r * 1.4,
    ang = Math.atan2(u.y - to.y, u.x - to.x) + 0.45,
    // (an escort keeps to the speed of what it guards, which may be a strike's bombers)
    far = squad.order?.kind !== 'guard' && d > CRUISE_FROM + to.r;
  return applyObstacleAvoidance(world, u, {
    cruise: far,
    gx: circling ? to.x + Math.cos(ang) * to.r : to.x,
    gy: circling ? to.y + Math.sin(ang) * to.r : to.y,
    gz: clamp(to.z, Z_LEASH_MIN, Z_LEASH_MAX),
    // (a little under full speed, so the craft forming up on it can catch up)
    want: top * (circling ? 0.75 : far ? 1 : 0.94),
    turnFactor: 0.75,
    fireAt: null,
    loopAllowed: false,
    modeTag: 'form'
  });
}

function burstAllowsFire(fg, profile, dt) {
  const cycle = profile.burstOn + profile.burstOff;
  fg.burstTimer = (fg.burstTimer + dt) % cycle;
  return fg.burstTimer <= profile.burstOn;
}

/**
 * Evaluates FotG + Squadrons/BFII 3D tactical dogfight AI for fighter `u` over step `dt`.
 * Returns a steering directive `{ gx, gy, gz, want, turnFactor, fireAt, loopAllowed, modeTag }`
 * or `null` if vanilla fallback should handle this fighter.
 */
export function evaluateFotGFlightAI(world, u, dt, ctx) {
  const fg = getFotgState(u);
  if (!world.starfighterMode || !ctx.squad) return decide(world, u, fg, dt, ctx);
  // (between decisions it flies and fires by its last one, every step)
  const since = (fg.thinkDt || 0) + dt,
    held = fg.held;
  if (held && since < THINK_MOST && !thinksNow(world, ctx.squad, ctx.tgt)) {
    fg.thinkDt = since;
    if (held.fireAt?.dead) held.fireAt = null;
    return held;
  }
  fg.thinkDt = 0;
  return (fg.held = decide(world, u, fg, since < THINK_MOST ? since : dt, ctx));
}

// In a Starfighter mode a squadron all of whose craft are far from every pilot decides every second step, and one further still every third:
// too far off for the pilot to see a difference. The pilots are the people flying, on whichever page, each where
// their craft is (or was, until they fly again). The craft of a squadron decide on the same step, as they go by each
// other. With nobody flying yet, every craft decides every step, and one sent at a ship always does.
const THINK_FAR = 3500,
  THINK_FURTHER = 6000,
  THINK_MOST = 0.15; // (seconds: a longer gap is a craft that was not being decided, and starts afresh)
function thinksNow(world, squad, tgt) {
  if (squad.sfThinkAt === world.time) return squad.sfThinks;
  squad.sfThinkAt = world.time;
  // (by its nearest craft: its wingman pairs may be far apart)
  let near = Infinity;
  for (const p of pilotPlaces(world).values())
    for (const f of squad.fighters || [squad]) if (!f.dead) near = Math.min(near, (p.x - f.x) ** 2 + (p.y - f.y) ** 2);
  const at = squad.order?.kind === 'attack' && squad.order.target ? squad.order.target : tgt,
    strikes = !!at && !at.isSquad && !at.isFighter;
  const every = strikes || near === Infinity || !(near > THINK_FAR ** 2) ? 1 : near > THINK_FURTHER ** 2 ? 3 : 2;
  return (squad.sfThinks = every === 1 || (Math.round(world.time * 30) + (squad.id || 0)) % every === 0);
}

// Where each person flying is, by player, gathered once a step.
function pilotPlaces(world) {
  const places = (world._sfPilots ||= new Map());
  if (world._sfPilotsAt === world.time || !world.possessedByPlayer?.size) return places;
  world._sfPilotsAt = world.time;
  for (const [player, id] of world.possessedByPlayer) {
    const u = id && world.units.find(x => x.id === id);
    if (u && !u.dead) places.set(player, { x: u.x, y: u.y });
  }
  return places;
}

function decide(world, u, fg, dt, ctx) {
  const dir = evaluateDirective(world, u, dt, ctx);
  if (dir && world.starfighterMode) {
    clearArrivals(world, u, dir, ctx.top);
    avoidScenery(world, u, fg, dir);
    // (above a planet or moon below the battle, where it is going and where it is: sffloor.js)
    if (Number.isFinite(dir.gz)) dir.gz = Math.max(dir.gz, floorAt(world, dir.gx, dir.gy), floorAt(world, u.x, u.y));
  }
  const foe = foeOf(fg);
  return governSpeed(world, u, fg, skillVs(world, u, foe), dir, ctx.top, dt, foe);
}

function evaluateDirective(world, u, dt, ctx) {
  const fg = getFotgState(u);
  const sf = !!world.starfighterMode;
  // (a Fleet Battle wingman pair with its own sector goes after its own enemy, not its squadron's: sfai.js pairFoes)
  const P = sf && ctx.squad && !ctx.squad.direct && ctx.squad.sfLeash && fg.pair ? ctx.squad.sfPairAt?.[fg.pair[0].id] : null;
  if (P) ctx = { ...ctx, tgt: P.foe && !P.foe.dead ? P.foe : null };
  const { squad, lead, mode, top, low, gzBase, protectUnit = null, exactTarget = null } = ctx;
  let tgt = ctx.tgt;
  const leash = sf ? leashOf(u, fg, squad) : null;
  const profile = shipRoleProfile(u);
  const skill = skillVs(world, u, foeOf(fg));
  const idx = squad ? Math.max(0, squad.fighters.indexOf(u)) : 0;
  // A bomber squadron still on its way to the ship it was sent at (an attack order, not yet in range of it).
  const dashTo =
    profile.role === SHIP_ROLE.BOMBER && squad && mode === 'move' && squad.order?.kind === 'attack' && squad.order.target && !squad.order.target.dead && !squad.order.target.isSquad
      ? squad.order.target
      : null;

  // Always advance burst cadence so cooldown recovers naturally while turning.
  const canBurstNow = burstAllowsFire(fg, profile, dt);
  // Throttle expensive world threat scans to ~4 Hz per fighter (immediate on first tick, then staggered by unit id).
  fg.scanTimer = (fg.scanTimer === undefined ? 0 : fg.scanTimer) - dt;
  const doScan = fg.scanTimer <= 0;
  if (doScan) {
    fg.scanTimer = 0.21 + ((u.id || 0) % 5) * 0.015;
    if (sf && squad) pairUp(world, squad);
  }

  // 1. Track damage spikes & combat commitment so squadrons don't randomly disengage mid-dogfight.
  fg.evadeCooldown = Math.max(0, fg.evadeCooldown - dt);
  fg.engageTimer = Math.max(0, (fg.engageTimer || 0) - dt);
  const curHealth = totalHealth(u);
  if (curHealth < fg.lastHealth) {
    fg.damageAccum += fg.lastHealth - curHealth;
    // Taking fire commits the fighter to defending/dogfighting rather than flying away on an RTS move order.
    if (!u.retreatFlight) fg.engageTimer = Math.max(fg.engageTimer, 6.0);
  }
  fg.lastHealth = curHealth;
  fg.checkTimer += dt;
  if (fg.checkTimer >= 0.22) {
    const maxTotal = (u.maxHealth || u.maxHp || 1) + (u.maxShield || 0);
    const spikeThreshold = Math.max(8, maxTotal * profile.evadeThreshold * (skill.evadeTriggerScale ?? 1.0));
    if (sf) fg.spiked = fg.damageAccum >= spikeThreshold;
    else if (fg.damageAccum >= spikeThreshold && fg.evadeTimer <= 0 && fg.evadeCooldown <= 0 && (tgt || protectUnit || fg.engageTimer > 0)) {
      const sixThreat = profile.role !== SHIP_ROLE.BOMBER ? findThreatFor(world, u, u, 360) : null;
      const canBrakeTrap = !!(sixThreat && skill.brakeFactor < 0.75);
      fg.evadeTimer = (canBrakeTrap ? 2.1 : 1.9) + detUnitRand(u, world.time, 1) * 1.05;
      fg.evadeCooldown = skill.evadeCooldown ?? AI_EVADE_COOLDOWN;
      fg.extendTimer = 0;
      fg.isGetAway = detUnitRand(u, world.time, 9) < FOTG_GET_AWAY_CHANCE;
      fg.evadeDir = detUnitRand(u, world.time, 2) >= 0.5 ? 1 : -1;
      fg.evadePitch = (u.z || 0) > gzBase + 340 ? -1 : (u.z || 0) < gzBase - 340 ? 1 : detUnitRand(u, world.time, 3) >= 0.5 ? 1 : -1;
      fg.evadeMode = canBrakeTrap ? 'brake_trap' : 'jink';
      fg.evadePhase = 0;
      fg.evadeThreat = sixThreat;
      fg.evadePhaseTimer = canBrakeTrap ? 0.8 + detUnitRand(u, world.time, 13) * 0.3 : skill.jinkInterval || 0;
      // Higher-skill pilots break harder and snap altitude faster so they aren't sitting ducks when hit.
      const turnAmt = (canBrakeTrap ? 1.48 : fg.isGetAway ? 0.92 : 1.35) * fg.evadeDir * clamp(skill.turnSkill || 1, 0.75, 1.25);
      fg.evadeHeading = wrapAngle(u.heading + turnAmt);
      fg.evadeZ = clamp((u.z || 0) + fg.evadePitch * (210 * clamp(skill.turnSkill || 1, 0.8, 1.3)), Z_LEASH_MIN, Z_LEASH_MAX);
    }
    fg.damageAccum = 0;
    fg.checkTimer = 0;
  }

  // Detect incoming enemy missiles / proton torpedoes within difficulty-scaled reaction range & probability.
  // Easy pilots rarely notice/dodge in time; Medium pilots break moderately; Hard aces snap sharp perpendicular evasive maneuvers.
  // Bombers know torpedoes are what kills them: they notice them further out, more surely, and break for one even
  // straight after another evasive move.
  const bomberRole = profile.role === SHIP_ROLE.BOMBER;
  const mReact = skill.missileReactDist * (bomberRole ? BOMBER_MISSILE_REACH : 1);
  const mReact2 = mReact * mReact;
  const mChance = Math.min(1, (skill.missileEvadeChance ?? 0.62) + (bomberRole ? BOMBER_MISSILE_CHANCE : 0));
  const mTurn = skill.missileEvadeTurn ?? 1.15;
  if (fg.evadeTimer <= 0 && (fg.evadeCooldown <= 0 || bomberRole) && world.projectiles && world.projectiles.length) {
    for (const p of missilesAt(world, u)) {
      if (p.dead) continue;
      if (u.player?.team !== undefined && (p.team ?? p.owner?.team) === u.player.team) continue;
      const d2 = (p.x - u.x) ** 2 + (p.y - u.y) ** 2 + ((p.z || 0) - (u.z || 0)) ** 2;
      if (d2 < mReact2) {
        const pid = p.id || Math.round((p.x + p.y) * 0.1);
        if (fg.ignoredMissileId === pid) continue;
        // Roll once per incoming projectile so lower-difficulty AI doesn't re-roll every tick until it dodges.
        const roll = detUnitRand(u, pid * 13 + 7, 19);
        if (roll >= mChance) {
          fg.ignoredMissileId = pid;
          continue;
        }
        fg.ignoredMissileId = null;
        fg.evadeTimer = 1.45 + 0.55 * clamp(skill.turnSkill || 1, 0.6, 1.15);
        fg.evadeCooldown = Math.min(skill.evadeCooldown ?? 3.4, 2.2 + (1 - mChance) * 3.0);
        fg.evadeDir = detUnitRand(u, world.time, 6) >= 0.5 ? 1 : -1;
        fg.evadeMode = 'missile';
        fg.evadePhase = 0;
        fg.evadePhaseTimer = skill.jinkInterval || 0;
        fg.evadeThreat = null;
        const incomingAngle = Math.atan2(u.y - p.y, u.x - p.x);
        fg.evadeHeading = wrapAngle(incomingAngle + fg.evadeDir * mTurn);
        fg.evadeZ = clamp(
          (u.z || 0) + (detUnitRand(u, world.time, 7) >= 0.5 ? 1 : -1) * profile.altSpan * (0.45 + 0.35 * clamp(skill.turnSkill || 1, 0.6, 1.15)),
          Z_LEASH_MIN,
          Z_LEASH_MAX
        );
        break;
      }
    }
  }

  // Shaking a homing shot: with it about to hit, a hard break can lose its lock (it flies on straight). A bomber has
  // its difficulty's chance of dodging a missile at it; any other craft half that. Rolled once per shot, the same on
  // every machine of a multiplayer battle.
  if (world.projectiles && world.projectiles.length) {
    for (const p of missilesAt(world, u)) {
      // (a missile tracking it too: the break takes it out of the missile's small cone, sfordnance.js TRACK)
      if (p.dead || (!p.homing && p.track?.t !== u) || p.target !== u) continue;
      if (u.player?.team !== undefined && (p.team ?? p.owner?.team) === u.player.team) continue;
      const pd = Math.hypot(p.x - u.x, p.y - u.y, (p.z || 0) - (u.z || 0));
      if (pd > Math.max(SHAKE_MIN, (p.speed || 600) * SHAKE_LEAD)) continue;
      const pid = p.id || Math.round((p.x + p.y) * 0.1);
      if (fg.shookId === pid) continue;
      fg.shookId = pid;
      if (detUnitRand(u, pid * 17 + 3, 23) >= (bomberRole ? mChance : mChance * 0.5)) continue;
      // (in the starfighter modes the break has to do it: sfordnance.js)
      if (!p.seek && p.homing) {
        p.target = null;
        p.targetHp = null;
        p.scan = 0;
      }
      // The break itself: hard across the shot's path, on a boost if one is ready.
      fg.evadeTimer = Math.max(fg.evadeTimer, 1.2);
      fg.evadeMode = 'missile';
      fg.evadeDir = detUnitRand(u, pid, 24) >= 0.5 ? 1 : -1;
      fg.evadeHeading = wrapAngle(Math.atan2(p.vy || 0, p.vx || 1) + fg.evadeDir * 1.45);
      fg.evadeZ = clamp((u.z || 0) + (detUnitRand(u, pid, 25) >= 0.5 ? 1 : -1) * profile.altSpan * 0.6, Z_LEASH_MIN, Z_LEASH_MAX);
    }
  }

  // Someone on our six: the craft notices only after the pursuer has stayed there for its reaction time (Hard about
  // a third of a second, Easy a second and a half), so a skilled pilot can hold a firing solution for a moment. Then
  // it commits to one defensive move: lead the pursuer across a nearby friend's guns, bait an overshoot with a
  // brake turn when the pursuer is close, or break and jink. A bomber pressing an attack run holds its course.
  if (doScan) {
    const since = world.time - (fg.lastScanAt ?? world.time);
    fg.lastScanAt = world.time;
    const pressingRun = (fg.state === FOTG_STATE.ATTACK_RUN && fg.runPhase === 'approach' && profile.role === SHIP_ROLE.BOMBER) || !!dashTo;
    if (sf) {
      let th = pressingRun ? null : tailOf(world, u, TAIL_RANGE);
      if (!th && !pressingRun) {
        // Whoever is shooting it from further back.
        const by = shooterOf(world, u, 1.2);
        if (by && aheadOf(u, by) < 0.2 && between(u, by) < SHOT_RANGE) th = by;
      }
      fg.runThreat = pressingRun ? findThreatFor(world, u, u, 650) : null;
      // (a pursuer out of sight for a moment, in a turn, has not gone)
      if (th) {
        fg.sixTime = th === fg.sixThreat ? (fg.sixTime || 0) + since : 0;
        fg.sixThreat = th;
        fg.sixSeen = world.time;
      } else if (!fightable(u, fg.sixThreat) || pressingRun || world.time - fg.sixSeen > 0.6) {
        fg.sixTime = 0;
        fg.sixThreat = null;
      }
    } else {
      const th = pressingRun ? null : findThreatFor(world, u, u, 420);
      fg.runThreat = pressingRun ? findThreatFor(world, u, u, 650) : null;
      fg.sixTime = th && th === fg.sixThreat ? (fg.sixTime || 0) + since : 0;
      fg.sixThreat = th;
    }
  }
  const six = fg.sixThreat;
  if (sf) {
    // A hard hit is noticed at once, a pursuer after the craft's reaction time. An attacker in front is fought, not
    // run from, unless the craft is nearly lost.
    const job = bomberRole && squad?.order?.kind === 'attack' && squad.order.target && !squad.order.target.dead && !squad.order.target.isSquad && !squad.direct;
    if (fg.evadeTimer > 0) reviewDefence(world, u, fg, profile, skill, dt, gzBase, !job);
    else if (fg.evadeCooldown <= 0) {
      if (fightable(u, six) && (fg.sixTime >= skill.reaction || fg.spiked)) startDefence(world, u, fg, six, profile, skill, gzBase);
      else if (fg.spiked) {
        const by = job ? null : shooterOf(world, u, 1);
        if (!by || aheadOf(u, by) < 0.2 || totalHealth(u) < 0.3 * ((u.maxHealth || u.maxHp || 1) + (u.maxShield || 0))) startDefence(world, u, fg, by, profile, skill, gzBase);
      }
    }
    fg.spiked = false;
  } else if (six && !six.dead && fg.sixTime >= skill.reaction && fg.evadeTimer <= 0 && fg.evadeCooldown <= 0) {
    // Running straight out of an extension is the worst place to be with someone behind: that ends it too.
    fg.sixTime = 0;
    fg.extendTimer = 0;
    const sixDist = Math.hypot(six.x - u.x, six.y - u.y, (six.z || 0) - (u.z || 0));
    const mate = skill.dragChance > 0 && detUnitRand(u, Math.floor(world.time / 3), 32) < skill.dragChance ? dragPartner(world, u, six) : null;
    fg.evadeCooldown = skill.evadeCooldown ?? AI_EVADE_COOLDOWN;
    fg.isGetAway = detUnitRand(u, world.time, 9) < FOTG_GET_AWAY_CHANCE;
    fg.evadeDir = detUnitRand(u, world.time, 6) >= 0.5 ? 1 : -1;
    fg.evadePitch = -Math.sign((u.z || 0) - gzBase) || 1;
    fg.evadePhase = 0;
    fg.evadeThreat = six;
    if (mate) {
      // Drag: fly past the friend's nose with the pursuer in tow and ask the friend to take the shot.
      fg.evadeMode = 'drag';
      fg.dragMate = mate;
      fg.evadeTimer = 3.2;
      fg.evadePhaseTimer = 0;
      callDrag(world, u, mate, { threat: six, until: world.time + 4 });
    } else {
      const canBrakeTrap = skill.brakeFactor < 0.75 && sixDist < 320 && profile.role !== SHIP_ROLE.BOMBER;
      fg.evadeTimer = 2.0 + detUnitRand(u, world.time, 5) * 0.95;
      fg.evadeMode = canBrakeTrap ? 'brake_trap' : 'jink';
      fg.evadePhaseTimer = canBrakeTrap ? 0.8 + detUnitRand(u, world.time, 14) * 0.3 : skill.jinkInterval || 0;
      fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (canBrakeTrap ? 1.45 : 0.9));
      fg.evadeZ = clamp((u.z || 0) + fg.evadePitch * (canBrakeTrap ? 135 : 100), Z_LEASH_MIN, Z_LEASH_MAX);
    }
  }

  // State: EVADE (Difficulty-scaled multi-phase defensive combat maneuvers:
  // Hard-Brake Overshoot Trap -> Boost Surge Reversal & Corkscrew S-Turn Jinks on Medium/Hard;
  // clean smooth break turn on Easy.)
  if (fg.evadeTimer > 0) {
    fg.evadeTimer = Math.max(0, fg.evadeTimer - dt);
    fg.state = FOTG_STATE.EVADE;
    // (in a Starfighter mode the craft goes back to its fight afterwards)
    if (!sf) u.fstate.partner = null;

    let want = top * (profile.speedScale * 0.96);
    const maxEvadeTurn = skill.evadeTurnCap ?? 0.72;
    let turnCap = clamp((profile.turnMaxRad * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.1, maxEvadeTurn);

    if (fg.evadeMode === 'drag') {
      const m = fg.dragMate;
      if (!m || m.dead) fg.evadeMode = 'jink';
      else {
        // Pass 140 units to one side of the friend, heading where it is pointed, so the pursuer crosses its nose.
        const side = fg.evadeDir * 140;
        const mh = m.heading || 0;
        const px = m.x + Math.cos(mh) * 180 - Math.sin(mh) * side,
          py = m.y + Math.sin(mh) * 180 + Math.cos(mh) * side;
        fg.evadeHeading = Math.atan2(py - u.y, px - u.x);
        fg.evadeZ = clamp(m.z || 0, Z_LEASH_MIN, Z_LEASH_MAX);
        want = top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.95, 1.24);
        // Past the friend: break away hard and leave the pursuer to it.
        if (Math.hypot(px - u.x, py - u.y) < 160) {
          fg.evadeMode = 'surge';
          fg.evadeDir = -fg.evadeDir;
          fg.evadePhaseTimer = skill.jinkInterval || 0.9;
          fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.2);
          fg.evadeTimer = Math.min(fg.evadeTimer, 1.4);
        }
      }
    }
    if (fg.evadeMode === 'brake_trap') {
      fg.evadePhaseTimer -= dt;
      // Smooth throttle cut + committed banked break turn (realistic ship momentum, never stopping on a dime)
      // (a heavy craft slows more: it needs the pursuer to fly past)
      want = Math.max(low * 0.82, top * (skill.brakeFactor - (sf && bomberRole ? 0.2 : 0)));
      turnCap = clamp((profile.turnMaxRad * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.14, maxEvadeTurn);
      let overshotUs = false;
      const th = fg.evadeThreat;
      if (th && !th.dead) {
        const tdx = th.x - u.x;
        const tdy = th.y - u.y;
        const td = Math.hypot(tdx, tdy, (th.z || 0) - (u.z || 0));
        const inFrontDot = td > 1 ? (tdx * Math.cos(u.heading) + tdy * Math.sin(u.heading)) / Math.max(1, Math.hypot(tdx, tdy)) : 0;
        if (inFrontDot > 0.25 || td > 420) overshotUs = true;
      }
      if (overshotUs || fg.evadePhaseTimer <= 0) {
        // (a trap that did not work is a defence that has failed)
        if (sf && !overshotUs && skill.judgement >= 0.5) fg.planFail = Math.max(fg.planFail, skill.adaptTime);
        fg.evadeMode = 'surge';
        fg.evadePhase++;
        fg.evadeDir = -fg.evadeDir;
        fg.evadePitch = -fg.evadePitch;
        fg.evadePhaseTimer = skill.jinkInterval || 0.9;
        want = top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.95, 1.24);
        if (th && !th.dead && overshotUs) {
          // Chaser overshot. Snap counter-turn back toward their six while surging to boost speed.
          fg.evadeHeading = wrapAngle(Math.atan2(th.y - u.y, th.x - u.x) + fg.evadeDir * 0.35);
          fg.evadeZ = clamp((th.z || 0) + fg.evadePitch * 45, Z_LEASH_MIN, Z_LEASH_MAX);
        } else {
          fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (1.1 + detUnitRand(u, world.time, 15) * 0.45));
          fg.evadeZ = clamp((u.z || 0) + fg.evadePitch * 120, Z_LEASH_MIN, Z_LEASH_MAX);
        }
      }
    } else if (fg.evadeMode === 'surge' || fg.evadeMode === 'missile') {
      // Boost surge away or into a counter-turn, with periodic corkscrew S-turn reversals on Medium/Hard. Away from a
      // missile it is a real boost, when one is ready.
      want = fg.evadeMode === 'missile' ? top * 1.25 : top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.95, 1.24);
      if (skill.jinkInterval > 0) {
        fg.evadePhaseTimer -= dt;
        if (fg.evadePhaseTimer <= 0) {
          fg.evadePhase++;
          fg.evadeDir = -fg.evadeDir;
          fg.evadePitch = (u.z || 0) > gzBase + 340 ? -1 : (u.z || 0) < gzBase - 340 ? 1 : -fg.evadePitch;
          fg.evadePhaseTimer = skill.jinkInterval * (0.85 + detUnitRand(u, world.time, 16) * 0.3);
          fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (0.95 + detUnitRand(u, world.time, 17) * 0.45));
          fg.evadeZ = clamp((u.z || 0) + fg.evadePitch * (190 + detUnitRand(u, world.time, 18) * 90), Z_LEASH_MIN, Z_LEASH_MAX);
        }
      }
    } else if (fg.evadeMode === 'run') {
      // Flat out (on a boost when one is ready), changing course as it goes, away from the edge of the battle; done
      // once it is well clear.
      want = top * FLAT_OUT;
      const th = fg.evadeThreat;
      if (!th || th.dead || Math.hypot(th.x - u.x, th.y - u.y, (th.z || 0) - (u.z || 0)) > RUN_CLEAR) fg.evadeTimer = 0;
      else {
        fg.evadeHeading = weaveCourse(world, u, fg, Math.atan2(u.y - th.y, u.x - th.x), skill, dt);
        const ax = u.x + Math.cos(fg.evadeHeading) * 1500,
          ay = u.y + Math.sin(fg.evadeHeading) * 1500;
        if (ax < world.min.x || ax > world.max.x || ay < world.min.y || ay > world.max.y)
          fg.evadeHeading = wrapAngle(fg.evadeHeading + fg.evadeDir * 1.1);
      }
    } else if (fg.evadeMode === 'turn' && fg.evadeThreat) {
      // Round to face the pursuer, always the same way, climbing or diving out of its plane.
      const th = fg.evadeThreat,
        side = wrapAngle(Math.atan2(th.y - u.y, th.x - u.x) - u.heading);
      fg.evadeHeading = wrapAngle(u.heading + (Math.abs(side) > 2.3 || side * fg.evadeDir < -0.4 ? fg.evadeDir * 1.6 : side));
      fg.evadeZ = clamp((th.z || 0) + fg.evadePitch * 110, Z_LEASH_MIN, Z_LEASH_MAX);
      want = top * 0.86;
    } else if (fg.evadeMode === 'spiral') {
      // One hard turn held all the way round, climbing or diving steeply and easing the throttle in and out.
      fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.5);
      fg.evadeZ = clamp((u.z || 0) + fg.evadePitch * 320, Z_LEASH_MIN, Z_LEASH_MAX);
      if (Math.abs(fg.evadeZ - (u.z || 0)) < 60) fg.evadePitch = -fg.evadePitch;
      want = top * (0.84 + 0.12 * Math.sin(world.time * 2.3 + u.id));
    } else if (fg.evadeMode !== 'drag' && skill.jinkInterval > 0) {
      // Multi-phase Corkscrew / Jink S-Turns: alternate sharp throttle-chop snap turns with boost-surge reversals.
      fg.evadePhaseTimer -= dt;
      if (fg.evadePhaseTimer <= 0) {
        fg.evadePhase++;
        // (in a Starfighter mode neither the side nor the moment can be counted on)
        if (!sf || detUnitRand(u, world.time, 22) < 0.75) fg.evadeDir = -fg.evadeDir;
        fg.evadePitch = (u.z || 0) > gzBase + 340 ? -1 : (u.z || 0) < gzBase - 340 ? 1 : -fg.evadePitch;
        fg.evadePhaseTimer = skill.jinkInterval * (sf ? 0.4 + detUnitRand(u, world.time, 19) * 0.65 : 0.85 + detUnitRand(u, world.time, 19) * 0.3);
        fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (1.0 + detUnitRand(u, world.time, 20) * 0.5));
        fg.evadeZ = clamp((u.z || 0) + fg.evadePitch * (190 + detUnitRand(u, world.time, 21) * 90), Z_LEASH_MIN, Z_LEASH_MAX);
      }
      const isChopPhase = (fg.evadePhase & 1) === 0;
      want = isChopPhase
        ? Math.max(low * 0.78, top * Math.min(0.92, skill.brakeFactor + 0.12))
        : top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.96, 1.22);
    }

    const dist = Math.max(460, u.speed * 2.1);
    // Subtle helical corkscrew offset during defensive breaks & missile dodges for Star Wars evasive banking
    const weave = skill.breakHelix ?? 75,
      helix = (fg.evadeMode === 'missile' || fg.evadeMode === 'jink') && weave > 0 ? Math.sin(world.time * 3.4 + u.id * 1.3) * weave : 0;
    const gx = u.x + Math.cos(fg.evadeHeading) * dist - Math.sin(fg.evadeHeading) * helix;
    const gy = u.y + Math.sin(fg.evadeHeading) * dist + Math.cos(fg.evadeHeading) * helix;
    const gzHelix = clamp(fg.evadeZ + Math.cos(world.time * 3.4 + u.id * 1.3) * (helix ? (55 * weave) / 75 : 0), Z_LEASH_MIN, Z_LEASH_MAX);
    // A craft whose own guns turn all the way round (the Millennium Falcon's) goes on firing them at its pursuer.
    const back =
      sf && skill.judgement >= 0.5 && canBurstNow && fg.evadeThreat && fg.evadeMode !== 'missile' && u.weapon && !u.type?.bool?.('Fires_Forward') && world.fireConeOf?.(u).yaw > 3 && fightable(u, fg.evadeThreat)
        ? fg.evadeThreat
        : null;
    return smoothDirective(
      fg,
      u,
      applyFighterSeparation(
        world,
        u,
        applyObstacleAvoidance(world, u, {
          gx,
          gy,
          gz: gzHelix,
          want,
          turnFactor: turnCap,
          fireAt: back,
          loopAllowed: false,
          modeTag: back ? 'attack' : 'break'
        })
      ),
      dt,
      skill.jinkInterval > 0 ? 7.0 : 4.2
    );
  }

  // State: EXTEND (Clean 2.4-3.8s banked straightaway climb/dive, creates fun, readable kill windows.)
  if (fg.extendTimer > 0) {
    fg.extendTimer = Math.max(0, fg.extendTimer - dt);
    fg.state = FOTG_STATE.EXTEND;
    if (sf) {
      // A curving break, not a straight line, and over once there is room to turn back in on the target.
      fg.extendHeading = wrapAngle(fg.extendHeading + fg.extendTurn * dt);
      if (!fightable(u, fg.extendFrom) || (skill.judgement >= 0.5 && between(u, fg.extendFrom) > 520)) fg.extendTimer = 0;
    } else u.fstate.partner = null;
    const dist = Math.max(500, u.speed * 2.2);
    const gx = u.x + Math.cos(fg.extendHeading) * dist;
    const gy = u.y + Math.sin(fg.extendHeading) * dist;
    const turnCap = clamp((profile.turnMaxRad * (sf ? 0.8 : 0.6)) / Math.max(0.1, u.turnRate || 1.5), 0.05, sf ? 0.5 : 0.32);
    const allowSplitS = Math.abs((u.z || 0) - gzBase) > 130 && profile.role !== SHIP_ROLE.BOMBER;
    return smoothDirective(
      fg,
      u,
      applyFighterSeparation(
        world,
        u,
        applyObstacleAvoidance(world, u, {
          gx,
          gy,
          gz: fg.extendZ,
          want: top * Math.min(0.94, profile.speedScale),
          turnFactor: turnCap,
          fireAt: null,
          loopAllowed: allowSplitS,
          modeTag: 'break'
        })
      ),
      dt,
      3.8
    );
  }

  // State: RETREAT. A craft clearly losing the local fight (enemies near it outnumber friends by its difficulty's
  // retreatRatio, with no friendly capital ship close) breaks for the nearest friendly ship or squadron, boosting if
  // it can, then turns back in. Chasing it there means flying into its friends' guns. Escorts of a human pilot and
  // craft ordered onto one exact target stay put. (In a Starfighter mode it must be badly hurt as well: fallsBack.)
  fg.retreatCd = Math.max(0, (fg.retreatCd || 0) - dt);
  if (fg.retreatTimer > 0) {
    fg.retreatTimer = Math.max(0, fg.retreatTimer - dt);
    const o = localOdds(world, u);
    if (o.nearShip && fg.retreatTo?.ship) fg.retreatTimer = Math.min(fg.retreatTimer, 0.6);
    if (fg.retreatTimer <= 0) fg.retreatCd = 6;
    fg.state = FOTG_STATE.RETREAT;
    u.fstate.partner = null;
    const rt = fg.retreatTo;
    if (rt?.ship && !rt.ship.dead) {
      rt.x = rt.ship.x;
      rt.y = rt.ship.y;
    }
    let toX = rt.x,
      toY = rt.y,
      toZ = rt.z;
    if (sf && Math.hypot(rt.x - u.x, rt.y - u.y) > 900) {
      const c = weaveCourse(world, u, fg, Math.atan2(rt.y - u.y, rt.x - u.x), skill, dt);
      toX = u.x + Math.cos(c) * 600;
      toY = u.y + Math.sin(c) * 600;
      toZ = fg.evadeZ;
    }
    return smoothDirective(
      fg,
      u,
      applyFighterSeparation(
        world,
        u,
        applyObstacleAvoidance(world, u, {
          gx: toX,
          gy: toY,
          gz: clamp(toZ, Z_LEASH_MIN, Z_LEASH_MAX),
          want: top * 1.25,
          turnFactor: clamp((profile.turnMaxRad * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.1, skill.evadeTurnCap ?? 0.6),
          fireAt: null,
          loopAllowed: false,
          modeTag: 'break'
        })
      ),
      dt,
      4.2
    );
  }
  if (doScan && fg.retreatCd <= 0 && !protectUnit && !exactTarget && !u.retreatFlight && !(fg.state === FOTG_STATE.ATTACK_RUN && fg.runPhase === 'approach')) {
    const o = localOdds(world, u);
    if (sf ? fallsBack(world, u, fg, squad, skill) : o.foes >= 2 && !o.nearShip && o.foes >= (o.friends + 1) * skill.retreatRatio) {
      fg.retreatTimer = 3.5 + detUnitRand(u, world.time, 34) * 1.5;
      fg.retreatTo = retreatPoint(world, u, u.fstate.partner || fg.sixThreat);
      sbfThrottle(`retreat-${u.id}`, 1000, 'FotGAI', `fighter ${u.id} outnumbered, falling back`, { foes: o.foes, friends: o.friends });
    }
  }

  // Opportunistic local dogfight acquisition:
  // - Non-bombers break RTS tunnel vision if an enemy fighter is threatening them or close in the dogfight bubble.
  // - Idle friendly/enemy squadrons scramble to intercept nearby enemy fighters instead of passively orbiting.
  let dogfightTarget = sf ? sfTarget(world, u, fg, ctx, profile, skill, doScan, leash) : null;
  if (!sf) {
    if (exactTarget && !exactTarget.dead && exactTarget.isFighter) {
      dogfightTarget = exactTarget;
      u.fstate.partner = exactTarget;
    }
    const call = fg.dragCall;
    if (!dogfightTarget && call && call.until > world.time && call.threat && !call.threat.dead && profile.role !== SHIP_ROLE.BOMBER) {
      dogfightTarget = call.threat;
      u.fstate.partner = call.threat;
      fg.engageTimer = Math.max(fg.engageTimer, 4);
    } else if (call && call.until <= world.time) fg.dragCall = null;
    if (!dogfightTarget && protectUnit) {
      if (doScan) {
        dogfightTarget = findThreatFor(world, u, protectUnit, 1100);
        if (dogfightTarget) u.fstate.partner = dogfightTarget;
        else if (profile.role === SHIP_ROLE.BOMBER) u.fstate.partner = null;
      } else if (u.fstate.partner && !u.fstate.partner.dead && Math.hypot(u.fstate.partner.x - protectUnit.x, u.fstate.partner.y - protectUnit.y) <= 1250) {
        dogfightTarget = u.fstate.partner;
      }
    }
    if (!dogfightTarget && tgt && tgt.isSquad) {
      // Wingman pair screen across all enemy squadrons.
      if (doScan && squad && idx > 0 && (idx & 1) === 1) {
        const pairLeader = squad.fighters[idx - 1] || lead;
        dogfightTarget = findThreatFor(world, u, pairLeader, 750);
      }
      if (!dogfightTarget) {
        let partner = u.fstate.partner;
        const partnerDist = partner && !partner.dead ? Math.hypot(partner.x - u.x, partner.y - u.y) : Infinity;
        // Dynamically break RTS squad-lock if a much closer enemy fighter or immediate threat enters our bubble.
        if (doScan && profile.role !== SHIP_ROLE.BOMBER && partnerDist > 560) {
          const closeThreat = findThreatFor(world, u, u, 680) || findLocalDogfightTarget(world, u, null, 540, idx);
          if (closeThreat && closeThreat !== partner) {
            partner = closeThreat;
            u.fstate.partner = partner;
          }
        }
        if (!partner || partner.dead || (partner.squad && partner.squad !== tgt && partnerDist > LOCAL_DOGFIGHT_RANGE)) {
          partner = findLocalDogfightTarget(world, u, tgt, LOCAL_DOGFIGHT_RANGE * 1.6, idx);
          if (!partner) {
            const enemies = tgt.fighters.filter(f => !f.dead);
            if (enemies.length) {
              enemies.sort((a, b) => (a.x - u.x) ** 2 + (a.y - u.y) ** 2 - ((b.x - u.x) ** 2 + (b.y - u.y) ** 2));
              partner = enemies[idx % enemies.length];
            }
          }
          u.fstate.partner = partner;
        }
        dogfightTarget = partner;
      }
    } else if (!dogfightTarget && profile.role !== SHIP_ROLE.BOMBER && !u.retreatFlight) {
      let partner = u.fstate.partner;
      if (partner && !partner.dead && Math.hypot(partner.x - u.x, partner.y - u.y) <= LOCAL_DOGFIGHT_RANGE) {
        dogfightTarget = partner;
      } else if (doScan) {
        const scrambleRange = fg.engageTimer > 0 || !tgt ? LOCAL_DOGFIGHT_RANGE : 900;
        const localEnemy = findThreatFor(world, u, u, scrambleRange) || findLocalDogfightTarget(world, u, null, scrambleRange, idx);
        if (localEnemy) {
          dogfightTarget = localEnemy;
          u.fstate.partner = localEnemy;
          fg.engageTimer = Math.max(fg.engageTimer, 4.0);
        } else {
          u.fstate.partner = null;
        }
      }
    }

    // Wingman teamwork ("clear my six"): a craft with nothing to fight goes after whoever is shooting a squadmate. With
    // its difficulty's teamwork chance (rolled every 2 seconds, not every scan) it also drops its own target for one
    // sitting on a squadmate's tail, so chasing one craft of a pair brings the other onto yours.
    const helping = doScan && squad && squad.fighters && squad.fighters.length > 1 && profile.role !== SHIP_ROLE.BOMBER && !u.retreatFlight;
    const teamPlay = helping && !!dogfightTarget && detUnitRand(u, Math.floor(world.time / 2), 33) < skill.teamwork;
    if (helping && (!dogfightTarget || teamPlay)) {
      const pairMate = squad.fighters[idx ^ 1] || lead;
      const mates = pairMate && pairMate !== u && !pairMate.dead ? [pairMate, ...squad.fighters] : squad.fighters;
      const curD = dogfightTarget ? Math.hypot(dogfightTarget.x - u.x, dogfightTarget.y - u.y) : Infinity;
      for (const mate of mates) {
        if (!mate || mate === u || mate.dead) continue;
        if (!dogfightTarget && world.time - (mate.lastHitTime || -99) >= 2.4) continue;
        const sixThreat = findThreatFor(world, u, mate, skill.clearSixRange || 750);
        if (sixThreat && sixThreat !== dogfightTarget && Math.hypot(sixThreat.x - u.x, sixThreat.y - u.y) < curD * 1.3) {
          dogfightTarget = sixThreat;
          u.fstate.partner = sixThreat;
          fg.engageTimer = Math.max(fg.engageTimer, 4.5);
          break;
        }
      }
    }
  }

  fg.foe = dogfightTarget;

  // State: ATTACK_RUN (Capital Ship / Non-Squadron Target, smooth dive curves & grazing fly-past climb-outs.)
  if (sf && !dogfightTarget && squad && !squad.direct && !bomberRole) {
    // A squadron's craft attack the ship they were sent at even while its leader is off in a fight, but not one outside
    // their leash, or on their way back inside it.
    const ship = !tgt && u !== lead && lead.fstate?.partner && squad.order?.kind === 'attack' ? squad.order.target : null;
    if (ship && !ship.dead && !ship.isSquad && between(u, ship) < (ship.hitRadius || 0) + (fg.state === FOTG_STATE.ATTACK_RUN ? 2200 : 900)) tgt = ship;
    if (tgt && !tgt.isSquad && leash && (fg.leashBack || between(tgt, leash) > leash.r + (tgt.hitRadius || 0))) tgt = null;
  }
  if (!dogfightTarget && tgt && !tgt.isSquad) {
    fg.state = FOTG_STATE.ATTACK_RUN;
    u.fstate.partner = null;
    // Bomber hardpoint priority: a Deep Strike target's key systems (its objective) first, in their own order
    // (sfdeepstrike.js markSystems), then Shield Generators -> Hangars -> Heavy Weapons -> the rest. While no key system is
    // left, each squadron on the same ship takes its own hardpoint (the best one no other squadron has), keeps it until it
    // is destroyed, and joins another squadron's once none is free; the craft of a squadron all go for its one.
    let priHp = null;
    if (tgt.hardpoints && tgt.hardpoints.length) {
      const rank = h => {
        const hn = String(h.def?.name || h.type || '').toUpperCase();
        return h.sfObjective ? 5 + (h.sfObjectiveRank || 0) : /SHIELD/.test(hn) ? 4 : /HANGAR|FIGHTER/.test(hn) ? 3 : /TURBO|ION|HEAVY|LASER|CONCUSSION|TORP/.test(hn) ? 2 : 1;
      };
      const own = sf && squad && !squad.direct ? squad.sfStrikeHp : null;
      const claims = sf && squad && !squad.direct ? (tgt.sfHpClaims ||= new Map()) : null;
      const takenByOther = h => {
        const s = claims?.get(h);
        return !!s && s !== squad && !s.dead && s.sfStrikeWas?.hp === h && s.sfStrikeWas.tgt === tgt;
      };
      let bestPri = -1,
        freeBest = null,
        freePri = -1,
        objective = false;
      for (const h of tgt.hardpoints) {
        if (!h || !h.alive) continue;
        const pri = rank(h);
        if (h.sfObjective) objective = true;
        if (pri > bestPri) {
          bestPri = pri;
          priHp = h;
        }
        if (pri > freePri && !takenByOther(h)) {
          freePri = pri;
          freeBest = h;
        }
      }
      if (claims && !objective) {
        if (own && own.tgt === tgt && own.hp.alive) priHp = own.hp;
        else if (freeBest) priHp = freeBest;
        squad.sfStrikeHp = { tgt, hp: priHp };
        // (after the pass: beginDecisions)
        if (world._sfHpClaimsDue) world._sfHpClaimsDue.push(claims, priHp, squad);
        else claims.set(priHp, squad);
      }
    }
    u.fstate.aimHp = priHp;
    const hpPos = priHp && typeof priHp.worldPos === 'function' ? priHp.worldPos({ x: 0, y: 0, z: 0 }) : null;
    const aim = hpPos || (squad && !squad.direct && squad.aim ? squad.aim : { x: tgt.x, y: tgt.y, z: tgt.z || 0 });
    const slotOff = idx > 0 ? fingerFourOffset(idx, 1.15) : { x: 0, y: 0, z: 0 };
    // Rotate formation slot into the approach heading frame so squadrons fan cleanly across the attack axis
    const approachYaw = Math.atan2(aim.y - u.y, aim.x - u.x);
    const ca = Math.cos(approachYaw),
      sa = Math.sin(approachYaw);
    const perchSign = idx % 3 === 0 ? 1 : idx % 3 === 1 ? -1 : 0.35;
    const perchZ = perchSign * (profile.altSpan * 0.55);
    const flankYaw = approachYaw + Math.PI + ((idx % 4) - 1.5) * 0.34;
    const flankDist = Math.max(0, (tgt.hitRadius || 80) * 0.3);
    const ax = aim.x + (ca * slotOff.x - sa * slotOff.y) * 0.35 + Math.cos(flankYaw) * flankDist;
    const ay = aim.y + (sa * slotOff.x + ca * slotOff.y) * 0.35 + Math.sin(flankYaw) * flankDist;
    const az = clamp((aim.z || 0) + slotOff.z * 1.2, Z_LEASH_MIN, Z_LEASH_MAX);

    const dx = ax - u.x;
    const dy = ay - u.y;
    const dz = az - (u.z || 0);
    const dist = Math.hypot(dx, dy, dz);
    const minSafe = Math.max((tgt.hitRadius || 80) + 125, (world.flight(u).strafe || 260) * 0.48);
    const reentryDist = minSafe + Math.max(420, u.speed * 2.4);

    if (fg.runPhase === 'approach') {
      if (dist <= minSafe) {
        fg.runPhase = 'break';
        fg.runTimer = 2.9 + (idx % 3) * 0.4;
        // Fly-through break heading: continue past the hull at ±28° tangent and climb/dive steeply over/under before banking back.
        fg.breakYaw = wrapAngle(u.heading + (idx & 1 ? 0.48 : -0.48));
        sbfThrottle(`atk-break-${u.id}`, 1000, 'FotGAI', `fighter ${u.id} breaking off capital attack run`, { dist: Math.round(dist) });
      }
    } else {
      fg.runTimer -= dt;
      if ((fg.runTimer <= 0 && dist >= reentryDist) || fg.runTimer <= -3.5) {
        fg.runPhase = 'approach';
        sbfThrottle(`atk-in-${u.id}`, 1000, 'FotGAI', `fighter ${u.id} starting capital attack run`, { dist: Math.round(dist) });
      }
    }

    if (fg.runPhase === 'break') {
      const flyYaw = fg.breakYaw ?? wrapAngle(u.heading + (idx & 1 ? 0.48 : -0.48));
      const gx = u.x + Math.cos(flyYaw) * 520;
      const gy = u.y + Math.sin(flyYaw) * 520;
      const gz = clamp((tgt.z || gzBase) + perchZ * 1.75, Z_LEASH_MIN, Z_LEASH_MAX);
      return smoothDirective(
        fg,
        u,
        applyObstacleAvoidance(world, u, {
          gx,
          gy,
          gz,
          want: top * profile.speedScale,
          turnFactor: clamp(profile.turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.2, 0.55),
          fireAt: null,
          loopAllowed: true,
          modeTag: 'break'
        }),
        dt,
        4.2
      );
    }

    const inFireCone = world.inCone(u, ax, ay, az, FIRE_CONE_RAD * 1.5, FIRE_CONE_RAD * 1.5, Infinity);
    const canBurst = inFireCone && canBurstNow;
    // Smoothstep dive curve from 900u -> 260u so bombers dive gracefully onto shield generators/hardpoints (no nose-bob step.)
    const diveT = clamp((dist - 260) / 640, 0, 1);
    const smoothDive = diveT * diveT * (3 - 2 * diveT);
    const approachZ = clamp(az + perchZ * smoothDive, Z_LEASH_MIN, Z_LEASH_MAX);
    // A bomber uses its speed getting there: full throttle on the long approach, boosting while it is still far out,
    // and with a pursuer behind it weaves (boosting whenever it can) so a chaser cannot simply sit on its tail.
    let runWant = top * (profile.role === SHIP_ROLE.BOMBER ? profile.speedScale : profile.speedScale * 0.95),
      gx = ax,
      gy = ay,
      gz = approachZ;
    if (profile.role === SHIP_ROLE.BOMBER) {
      const chased = fg.runThreat && !fg.runThreat.dead;
      if (dist > BOMBER_DASH || chased) runWant = top * (dist > minSafe * 2 ? 1.25 : 1);
      else if (dist > minSafe * 2) runWant = top;
      if (chased && dist > minSafe * 2.5) {
        const ph = world.time * BOMBER_WEAVE_RATE + (u.id || 0) * 1.7,
          side = Math.sin(ph) * Math.min(BOMBER_WEAVE, dist * 0.12);
        gx += -Math.sin(approachYaw) * side;
        gy += Math.cos(approachYaw) * side;
        gz = clamp(gz + Math.cos(ph * 0.8) * BOMBER_WEAVE * 0.5, Z_LEASH_MIN, Z_LEASH_MAX);
      }
    }
    const holdTorpRun =
      world.starfighterMode &&
      profile.role === SHIP_ROLE.BOMBER &&
      (u.sfLoad !== undefined ? u.sfLoad > 0 : (u.fstate?.aiTorpCd ?? 99) <= 3.5)
        ? tgt
        : null;
    return smoothDirective(
      fg,
      u,
      applyObstacleAvoidance(
        world,
        u,
        {
          gx,
          gy,
          gz,
          want: runWant,
          turnFactor: clamp(profile.turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.2, 0.55),
          fireAt: canBurst ? tgt : null,
          loopAllowed: true,
          modeTag: 'attack'
        },
        holdTorpRun
      ),
      dt,
      5.0
    );
  }

  // State: INTERCEPT / PURSUIT (3D Dogfighting with Overshoot -> Extend Rhythm & Burst Cadence)
  if (dogfightTarget && !dogfightTarget.dead) {
    fg.state = FOTG_STATE.INTERCEPT;
    const projSpeed = unitProjectileSpeed(u, world);
    fg.aimTimer -= dt;
    if (fg.aimTimer <= 0) {
      fg.aimTimer = skill.aimDelay;
      computeLeadPoint(u, dogfightTarget, projSpeed, _lead);
      fg.cachedLeadX = _lead.x;
      fg.cachedLeadY = _lead.y;
      fg.cachedLeadZ = _lead.z;
    } else {
      const tv = dogfightTarget.speed || 0;
      const tp = dogfightTarget.pitch || 0;
      const tc = Math.cos(tp);
      fg.cachedLeadX += Math.cos(dogfightTarget.heading || 0) * tc * tv * dt;
      fg.cachedLeadY += Math.sin(dogfightTarget.heading || 0) * tc * tv * dt;
      fg.cachedLeadZ = clamp(fg.cachedLeadZ + Math.sin(tp) * tv * dt, Z_LEASH_MIN, Z_LEASH_MAX);
    }

    // Add gentle lateral flank offset for wingmen attacking the same target so they don't stack in one line.
    let aimX = fg.cachedLeadX;
    let aimY = fg.cachedLeadY;
    let aimZ = fg.cachedLeadZ;
    const dx = aimX - u.x;
    const dy = aimY - u.y;
    const dz = aimZ - (u.z || 0);
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 320) {
      // Pincer: when a squadmate is already on the same target, the second craft swings wide and high to come at it
      // from the flank (difficulty's teamwork chance, rolled every 3 seconds).
      let pincer = false;
      if (sf) pincer = !!fg.pair && fg.pair[0] !== u && dist > 380 && fg.pair[0].fstate?.partner === dogfightTarget && detUnitRand(u, Math.floor(world.time / 3), 35) < skill.teamwork;
      else if (idx > 0 && squad && dist > 380 && detUnitRand(u, Math.floor(world.time / 3), 35) < skill.teamwork) {
        for (const m of squad.fighters) if (m !== u && !m.dead && m.fstate?.partner === dogfightTarget && squad.fighters.indexOf(m) < idx) pincer = true;
      }
      if (pincer) {
        const side = idx & 1 ? 1 : -1;
        const flank = side * Math.min(dist * 0.5, 420);
        const th = Math.atan2(dy, dx);
        aimX += -Math.sin(th) * flank;
        aimY += Math.cos(th) * flank;
        aimZ = clamp(aimZ + side * Math.min(dist * 0.2, 160), Z_LEASH_MIN, Z_LEASH_MAX);
      } else if (idx > 0) {
        const flank = (idx & 1 ? 1 : -1) * skill.flankSpread;
        const th = Math.atan2(dy, dx);
        aimX += -Math.sin(th) * flank;
        aimY += Math.cos(th) * flank;
      }
      // Smooth distance-interpolated High-Yo-Yo climb-and-dive arc (no step-function nose-bob.)
      const vertSign = (u.id & 1) ? 1 : -1;
      const yoFrac = clamp((dist - 280) / 340, 0, 1);
      const vertOff = (profile.role === SHIP_ROLE.INTERCEPTOR ? 210 : 145) * (yoFrac * yoFrac * (3 - 2 * yoFrac));
      aimZ = clamp(aimZ + vertSign * vertOff, Z_LEASH_MIN, Z_LEASH_MAX);
    }

    const canShoot = world.inCone(u, fg.cachedLeadX, fg.cachedLeadY, fg.cachedLeadZ, FIRE_CONE_RAD * skill.coneScale, FIRE_CONE_RAD * skill.coneScale, Infinity);
    // Lining up: the target must stay in the cone for the difficulty's telegraph time before the first shot.
    fg.solution = canShoot && fg.solutionOn === dogfightTarget ? (fg.solution || 0) + dt : 0;
    fg.solutionOn = canShoot ? dogfightTarget : null;

    // Overshoot / Too-Close Tail-Crowd -> EXTEND transition (prevents AI from parking right on your tail.).
    const toTgtDot =
      dist > 1
        ? (dx * Math.cos(u.heading) + dy * Math.sin(u.heading)) / Math.max(1, Math.hypot(dx, dy))
        : 1;
    const realDist = Math.hypot(dogfightTarget.x - u.x, dogfightTarget.y - u.y, (dogfightTarget.z || 0) - (u.z || 0));
    // Overshot: we passed the target (or are about to ram it) and should extend and come back around. Not when the
    // target is behind us pointing at us: that is someone on our six, which the defensive moves above handle, and
    // flying straight away from it would only hand it the shot.
    // A craft that was in front of us within the last 1.5 s and is now behind is one we passed, even though it points
    // at us right after the pass.
    if (toTgtDot > 0.3) fg.aheadAt = world.time;
    const justPassed = world.time - (fg.aheadAt ?? -99) < 1.5;
    const chasingUs = !justPassed && world.inCone(dogfightTarget, u.x, u.y, u.z || 0, 0.72, 0.72, Infinity);
    const overshot = !chasingUs && ((dist < profile.slashDist && toTgtDot < 0.15) || realDist < 145 || (realDist < 185 && !canBurstNow));
    if (overshot) {
      const extScale = skill.extendScale ?? 0.85;
      fg.extendTimer = (profile.extendMin + detUnitRand(u, world.time, 11) * profile.extendSpan) * extScale;
      const peelSign = detUnitRand(u, world.time, 12) >= 0.5 ? 1 : -1;
      fg.extendHeading = wrapAngle(u.heading + peelSign * (realDist < 185 ? 0.65 : 0.32));
      fg.extendFrom = dogfightTarget;
      fg.extendTurn = peelSign * skill.extendCurve;
      const climbSign = (u.z || 0) > gzBase + 120 ? -1 : (u.z || 0) < gzBase - 120 ? 1 : idx & 1 ? 1 : -1;
      fg.extendZ = clamp((u.z || 0) + climbSign * profile.altSpan * 0.8, Z_LEASH_MIN, Z_LEASH_MAX);
      fg.stalemateTimer = 0;
      fg.state = FOTG_STATE.EXTEND;
      return smoothDirective(
        fg,
        u,
        applyFighterSeparation(
          world,
          u,
          applyObstacleAvoidance(world, u, {
            gx: u.x + Math.cos(fg.extendHeading) * 520,
            gy: u.y + Math.sin(fg.extendHeading) * 520,
            gz: fg.extendZ,
            want: top * clamp(profile.speedScale * (skill.surgeFactor || 1.08), 0.96, 1.2),
            turnFactor: clamp((profile.turnMaxRad * 0.65 * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.08, 0.55),
            fireAt: null,
            loopAllowed: false,
            modeTag: 'break'
          })
        ),
        dt,
        3.8
      );
    }

    // Stalemate detection: break turning circles after 4.5s into a clean climbing extension.
    if (dist <= FOTG_STALEMATE_DIST && !canShoot) {
      fg.stalemateTimer += dt;
      if (fg.stalemateTimer >= (profile.stalemateTime ?? FOTG_STALEMATE_TIME)) {
        fg.stalemateTimer = 0;
        fg.extendTimer = (profile.extendMin + detUnitRand(u, world.time, 7) * profile.extendSpan) * (skill.extendScale ?? 0.85);
        fg.extendHeading = wrapAngle(u.heading + (detUnitRand(u, world.time, 8) >= 0.5 ? 0.5 : -0.5));
        fg.extendFrom = dogfightTarget;
        fg.extendTurn = Math.sign(wrapAngle(fg.extendHeading - u.heading)) * skill.extendCurve;
        fg.extendZ = clamp((u.z || 0) + ((u.z || 0) > gzBase ? -1 : 1) * profile.altSpan * 0.85, Z_LEASH_MIN, Z_LEASH_MAX);
        sbfThrottle(`stalemate-${u.id}`, 1000, 'FotGAI', `fighter ${u.id} breaking stalemate into climb`, { dist: Math.round(dist) });
      }
    } else {
      fg.stalemateTimer = Math.max(0, fg.stalemateTimer - dt * 0.6);
    }

    // Realistic pursuit standoff & difficulty-scaled energy management (matches player speed band & surges to close).
    const spdCap = top * clamp(profile.speedScale, 0.72, 1.22);
    const standoff = Math.max(240, (world.flight(u).follow || 90) * 2.5);
    const turnCap = clamp((profile.turnMaxRad * skill.turnSkill) / Math.max(0.1, u.turnRate || 1.5), 0.1, skill.interceptTurnCap ?? 0.74);
    const tgtSpd = dogfightTarget.speed || top * 0.86;
    const minDogfightSpd = Math.max(low * 0.9, spdCap * 0.56);
    let want;
    if (realDist < standoff * 0.85) {
      // Match or brake behind a slower target to stay in the guns envelope instead of overshooting
      want = clamp(tgtSpd * 0.84, minDogfightSpd, spdCap);
    } else if (realDist < standoff * 1.45) {
      // Guns engagement envelope: pace the target with clean closing energy
      const closeFrac = (realDist - standoff * 0.85) / (standoff * 0.6);
      want = clamp(tgtSpd * (0.94 + closeFrac * 0.26), minDogfightSpd, spdCap);
    } else {
      want = spdCap;
    }
    // Subtle organic pursuit weave inside the engagement envelope so chasers don't look glued on rails
    if (realDist > 180 && realDist < 520) {
      const weave = Math.sin(world.time * 1.15 + u.id * 2.3) * 28;
      const th = Math.atan2(dy, dx);
      aimX += -Math.sin(th) * weave;
      aimY += Math.cos(th) * weave;
      aimZ = clamp(aimZ + Math.cos(world.time * 0.9 + u.id * 1.7) * 18, Z_LEASH_MIN, Z_LEASH_MAX);
    }
    const fireNow = canShoot && canBurstNow && fg.solution >= skill.telegraph;
    return smoothDirective(
      fg,
      u,
      applyFighterSeparation(
        world,
        u,
        applyObstacleAvoidance(world, u, {
          gx: aimX,
          gy: aimY,
          gz: aimZ,
          want,
          turnFactor: turnCap,
          fireAt: fireNow ? dogfightTarget : null,
          loopAllowed: false,
          modeTag: 'attack'
        })
      ),
      dt,
      4.5
    );
  }

  // State: DASH. Bombers on their way to their target fly flat out in a loose spread, boosting while far from it, and
  // weave (boosting whenever they can) once someone is on their tail. The attack run takes over in range of it.
  if (dashTo) {
    fg.state = FOTG_STATE.DASH;
    const yaw = Math.atan2(dashTo.y - u.y, dashTo.x - u.x),
      dist = Math.hypot(dashTo.x - u.x, dashTo.y - u.y, (dashTo.z || 0) - (u.z || 0)),
      slot = fingerFourOffset(idx, 1.15),
      c = Math.cos(yaw),
      s = Math.sin(yaw);
    let gx = dashTo.x - s * slot.y * BOMBER_SPREAD,
      gy = dashTo.y + c * slot.y * BOMBER_SPREAD,
      gz = clamp((dashTo.z || 0) + slot.z * BOMBER_SPREAD, Z_LEASH_MIN, Z_LEASH_MAX);
    const chased = fg.runThreat && !fg.runThreat.dead;
    if (chased) {
      const ph = world.time * BOMBER_WEAVE_RATE + (u.id || 0) * 1.7,
        side = Math.sin(ph) * Math.min(BOMBER_WEAVE * 6, dist * 0.45);
      gx += -s * side;
      gy += c * side;
      gz = clamp(gz + Math.cos(ph * 0.8) * Math.min(BOMBER_WEAVE * 3, dist * 0.25), Z_LEASH_MIN, Z_LEASH_MAX);
    }
    return smoothDirective(
      fg,
      u,
      applyFighterSeparation(
        world,
        u,
        applyObstacleAvoidance(world, u, {
          gx,
          gy,
          gz,
          want: top * (dist > BOMBER_DASH || chased ? 1.25 : 1),
          turnFactor: clamp(profile.turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.2, 0.55),
          fireAt: null,
          loopAllowed: false,
          modeTag: 'form'
        })
      ),
      dt,
      3.2
    );
  }

  if (sf && squad && !squad.direct) return travel(world, u, fg, ctx, skill, profile, dt, leash);

  // State: PATROL (idle at destination with gentle undulating 3D altitude orbits & tight 3D wingman formation)
  if (squad && mode === 'idle' && !tgt) {
    fg.state = FOTG_STATE.FORMATION;
    const center = squad.about || lead;
    const patrolR = 400;
    const patrolZ = clamp(gzBase + Math.sin(world.time * 0.42 + (squad.id || 0) * 1.3) * 48, Z_LEASH_MIN, Z_LEASH_MAX);
    if (u === lead) {
      const ang = Math.atan2(u.y - center.y, u.x - center.x) + 0.45;
      return {
        gx: center.x + Math.cos(ang) * patrolR,
        gy: center.y + Math.sin(ang) * patrolR,
        gz: patrolZ,
        want: Math.max(low, top * 0.68),
        turnFactor: 0.65,
        fireAt: null,
        loopAllowed: false,
        modeTag: 'form'
      };
    }
    const off = formationOffset(idx, squad.fighters.length, 3 /* PATROL */, 1.6);
    const ch = Math.cos(lead.heading),
      sh = Math.sin(lead.heading);
    const cp = Math.cos(lead.pitch || 0),
      sp = Math.sin(lead.pitch || 0);
    const px = lead.x + ch * cp * off.x - sh * off.y;
    const py = lead.y + sh * cp * off.x + ch * off.y;
    const pz = clamp((lead.z || patrolZ) + sp * off.x + off.z * 0.5, Z_LEASH_MIN, Z_LEASH_MAX);
    const along = (px - u.x) * ch + (py - u.y) * sh;
    return {
      gx: px + ch * 140,
      gy: py + sh * 140,
      gz: pz,
      want: clamp(lead.speed + clamp(along * 0.9, -0.28 * top, 0.28 * top), low, top),
      turnFactor: 0.75,
      fireAt: null,
      loopAllowed: false,
      modeTag: 'form'
    };
  }

  // State: WINGMAN FORMATION (true 3D transit formation with longitudinal catch-up speed control)
  if (squad && u !== lead && mode === 'move') {
    fg.state = FOTG_STATE.FORMATION;
    const off = formationOffset(Math.max(1, idx), squad.fighters.length, 1 /* DAGGERS */, 1.6);
    const ch = Math.cos(lead.heading),
      sh = Math.sin(lead.heading);
    const cp = Math.cos(lead.pitch || 0),
      sp = Math.sin(lead.pitch || 0);
    const lr = clamp((lead.roll || 0) * 0.4, -0.5, 0.5);
    const ry = off.y * Math.cos(lr) - off.z * Math.sin(lr);
    const rz = off.y * Math.sin(lr) + off.z * Math.cos(lr);
    const px = lead.x + ch * cp * off.x - sh * ry;
    const py = lead.y + sh * cp * off.x + ch * ry;
    const pz = clamp((lead.z || gzBase) + sp * off.x + cp * rz * 0.6, Z_LEASH_MIN, Z_LEASH_MAX);
    const along = (px - u.x) * ch + (py - u.y) * sh;
    const ahead = Math.max(lead.speed, u.speed) / Math.max(0.1, u.turnRate);
    return {
      gx: px + ch * ahead,
      gy: py + sh * ahead,
      gz: pz,
      want: clamp(lead.speed + clamp(along * 0.9, -0.28 * top, 0.28 * top), low, top),
      turnFactor: 0.75,
      fireAt: null,
      loopAllowed: true,
      modeTag: 'form'
    };
  }

  return null;
}
