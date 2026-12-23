// The corvette push, a Fleet Battle scene (after the end of Rogue One): an enemy corvette jumps in beside a capital
// ship, rams its side and shoves it up into another capital ship of its fleet lying just above it, a little to one side;
// the two lose way, fall nose down and break up. Once they meet, the corvette lets go, backs off and jumps out.
// Some battles only, at most once. The rammed ship is the loss the battle has due; the other is one more
// than the plan (the push raises that side's losses by one). Contact is real: rays from the hull meshes' outermost
// points, never boxes. The damage sits where the hulls met: the contact points, in each model's own space, are marked on
// the ships (sfScar) and fires spread from there over the fall (sfdamage.js), the same for every model in every mod.
// Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode. The host decides and flies it; joined pages
// see the ships where the host puts them, and their marks.
import { simRandom } from './simrandom.js';
import { solidOf } from './collmesh.js';
import { floorAt } from './sffloor.js';
import { LOGIC_FPS } from './sim.js';
import { wearOf } from './sfdamage.js';

const PUSH_SHARE = 0.5, // the share of battles that have one
  PUSH_FROM = [200, 700], // from when in the battle it may be played (s)
  HIT_TIME = [26, 34], // a rammed ship that jumped in is hit hard this long before it loses power (s, least and most)
  DEAD_TIME = [24, 36], // and lies dead in space this long before the corvette reaches it
  WORN = 0.5, // a rammed ship already in the battle is at least this worn when the corvette comes (no power loss)
  RAM_LEAD = 25, // the corvette jumps in this long before then
  RUN = 1100, // this far off the rammed ship's side
  HOLD = 0.4, // the share of its acceleration a ship in the scene slows to a stop with
  STALL = 2, // on contact the corvette stops dead in the hull for this long, then opens up its engines:
  JOLT = 3, // (the rammed ship takes this much way from the impact, units a second, and loses it again)
  PUSH_SPEED = [10, 20], // it shoves the ship up to this pace (units a second, by the corvette's speed),
  PUSH_RAMP = 15, // reached over this long: a corvette moving a capital ship
  PUSH_TIME = 90, // a push not home by then is given up
  GAP = [150, 600], // the room between two capital ships' hulls, along the push, for a pair already there
  WARP_GAP = [250, 450], // and that a ship jumped in for the push leaves
  MASS = 12, // the largest ship a corvette can push, in lengths of the corvette (a CR90 on a Star Destroyer: 10.7),
  SMALLEST = 3, // and the smallest: a ship that dwarfs it
  BIG = new Set(['flagship', 'iconic', 'heavy']), // the classes it may push (no dreadnoughts, frigates or cruisers)
  SLEW = [0.012, 0.022], // how fast the shoved ship slews round at full push (radians a second)
  HEEL = [0.18, 0.3], // and how far it heels over (radians)
  SIDE = 0.65, // how square to the rammed ship's side the push must be (cosine of the angle off its beam, at most)
  POINTS = 220, // the outermost points of a hull its contact rays start from
  TOUCH = 4, // units: in contact
  FALL = 4, // once they have met, the two fall: this much faster each second (units a second),
  FALL_MOST = 80, // up to this,
  NOSE_DOWN = -0.75, // pitching over to this (radians), slowly,
  // (each of the two falls its own way: one a little faster than this and one a little slower, turning and rolling
  // opposite ways, and pitching over to its own share of NOSE_DOWN)
  FALL_FAST = [1.08, 1.25],
  FALL_SLOW = [0.75, 0.92],
  FALL_TURN = [0.006, 0.016], // radians a second
  FALL_ROLL = [0.008, 0.02], // radians a second, up to FALL_ROLL_MOST either way
  FALL_ROLL_MOST = 0.6,
  FALL_BURN = 600, // burning all the way down (their end comes from where they fall: pushFalls)
  DEEP = 3500, // they fall this far below the lowest ship of the battle, and are gone there, out of sight,
  CLEAR = 250, // unless a ship lies below them: then they go only this close above it, and break up there
  BACK_OFF = 4, // the corvette backs off this long once they have met, then turns away and jumps out
  LEAVE_SPEED = 30, // at this pace, astern and then ahead,
  LEAVE_PULL = 8, // gathered and lost at this much a second,
  LEAVE_TURN = 0.22, // turning at most this fast (radians a second),
  LEAVE_LEAN = 0.2, // leaning into it this far,
  LEAVE_HALF = 1.7, // astern until it has only this far left to turn (radians)
  SLANT = 0.22, // how steeply the rammed ship is shoved down into the other (rise over run)
  AIM_RAYS = 9; // the heights tried for the corvette's mark (pushRun)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const between = (a, b) => a + simRandom() * (b - a);
const back = d => ({ x: -d.x, y: -d.y, z: -d.z });

// The mesh a ship's contact is checked against: the same one shots hit (sim.js meshStepNormal).
const shapeOf = o => (o._shape !== undefined ? o._shape : (o._shape = o.rawModel ? solidOf(o.rawModel) : null)) || o.coll;
const _n = { x: 0, y: 0, z: 1 };
// A mesh's corners, each once (a corner is in several triangles), worked out once a mesh.
const corners = new WeakMap();
function cornersOf(C) {
  if (!C?.T) return null;
  let V = corners.get(C);
  if (V) return V;
  const T = C.T,
    seen = new Set(),
    out = [];
  for (let i = 0; i < T.length; i += 3) {
    const key = T[i] + ',' + T[i + 1] + ',' + T[i + 2];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(T[i], T[i + 1], T[i + 2]);
  }
  corners.set(C, (V = Float32Array.from(out)));
  return V;
}

export const pushMethods = {
  // Whether this battle has a push, and from when (setupBf2FleetBattle).
  planPush() {
    this.pushAt = simRandom() < PUSH_SHARE ? between(...PUSH_FROM) : 0;
  },

  // A point of ship o's hull, in model units, where it is in the world now.
  pushWorld(o, m, out) {
    const s = o.scale || 1,
      R = o.roll || 0,
      P = o.pitch || 0,
      g = (o.heading || 0) + Math.PI / 2;
    let x = m[0] * s,
      y = m[1] * s,
      z = m[2] * s;
    const x1 = x * Math.cos(R) + z * Math.sin(R);
    z = -x * Math.sin(R) + z * Math.cos(R);
    x = x1;
    const y2 = y * Math.cos(P) + z * Math.sin(P);
    z = -y * Math.sin(P) + z * Math.cos(P);
    y = y2;
    out.x = o.x + x * Math.cos(g) - y * Math.sin(g);
    out.y = o.y + x * Math.sin(g) + y * Math.cos(g);
    out.z = (o.z || 0) + z;
    return out;
  },

  // The POINTS points of ship o's hull furthest out toward direction d, as they are now: those that would touch first.
  pushPoints(o, d) {
    const V = cornersOf(shapeOf(o));
    if (!V) return [];
    const p = { x: 0, y: 0, z: 0 },
      m = [0, 0, 0],
      n = V.length / 3,
      k = new Float64Array(n),
      at = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      m[0] = V[3 * i];
      m[1] = V[3 * i + 1];
      m[2] = V[3 * i + 2];
      this.pushWorld(o, m, p);
      k[i] = (p.x - o.x) * d.x + (p.y - o.y) * d.y + (p.z - (o.z || 0)) * d.z;
      at[i] = i;
    }
    at.sort((a, b) => k[b] - k[a] || a - b);
    const out = [];
    for (let i = 0; i < Math.min(POINTS, n); i++) out.push([V[3 * at[i]], V[3 * at[i] + 1], V[3 * at[i] + 2]]);
    return out;
  },

  // How far ship a can move along direction d before its hull touches ship b's (Infinity if not within `reach`), from a's
  // points `pa` (pushPoints toward d) and b's `pb` (toward -d).
  pushGap(a, pa, b, pb, d, reach) {
    const w = this.world,
      p = { x: 0, y: 0, z: 0 };
    let best = Infinity;
    // (where: the point of each hull that meets the other's, in the world: `this.pushMet`)
    const met = (this.pushMet ||= { a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: 0 } });
    for (const m of pa) {
      this.pushWorld(a, m, p);
      const t = w.meshStepNormal(b, p.x, p.y, p.z, p.x + d.x * reach, p.y + d.y * reach, p.z + d.z * reach, _n);
      if (t >= 0 && t * reach < best) {
        best = t * reach;
        Object.assign(met.a, p);
        met.b.x = p.x + d.x * best;
        met.b.y = p.y + d.y * best;
        met.b.z = p.z + d.z * best;
      }
    }
    for (const m of pb) {
      this.pushWorld(b, m, p);
      const t = w.meshStepNormal(a, p.x, p.y, p.z, p.x - d.x * reach, p.y - d.y * reach, p.z - d.z * reach, _n);
      if (t >= 0 && t * reach < best) {
        best = t * reach;
        Object.assign(met.b, p);
        met.a.x = p.x - d.x * best;
        met.a.y = p.y - d.y * best;
        met.a.z = p.z - d.z * best;
      }
    }
    return best;
  },

  // A point in the world as a point of ship o's model, in its own units (as sim.js meshStep has it).
  pushLocal(o, p) {
    const k = 1 / (o.scale || 1),
      a = -((o.heading || 0) + Math.PI / 2),
      P = o.pitch || 0,
      R = o.roll || 0;
    const x = p.x - o.x,
      y = p.y - o.y,
      z = p.z - (o.z || 0);
    let X = x * Math.cos(a) - y * Math.sin(a),
      Y = x * Math.sin(a) + y * Math.cos(a),
      Z = z;
    const y2 = Y * Math.cos(P) - Z * Math.sin(P);
    Z = Y * Math.sin(P) + Z * Math.cos(P);
    Y = y2;
    const x2 = X * Math.cos(-R) + Z * Math.sin(-R);
    Z = -X * Math.sin(-R) + Z * Math.cos(-R);
    X = x2;
    return [X * k, Y * k, Z * k];
  },

  // Marks where ship o was struck (world point p): fires spread from there (sfdamage.js drawScars). Each mark is x, y, z
  // in the model's own space, when (battle time), and the number its fires are laid out by.
  pushScar(o, p) {
    const [x, y, z] = this.pushLocal(o, p);
    o.sfScar = [...(o.sfScar || []), Math.round(x), Math.round(y), Math.round(z), Math.round(this.time * 10) / 10, o.id];
  },

  // Sets up a push on side `vic`'s ships by side `atk`'s corvette, the rammed ship one of loss kind `want`, or returns
  // null when there is no place for one now (sffleetbattle.js bf2Scene). The rammed ship (v) is one already lying right
  // beside another of its fleet (p), or, more often, one like p that jumps in just above it (it is shoved down into p, as in the film), on
  // the same heading, a little to one side and a little along. Either way v is hit hard and loses power first
  // (HIT_TIME), lies dead in space (DEAD_TIME) while the corvette comes, and only then is rammed and shoved.
  bf2PushScene(vic, atk, ships, wanted) {
    // (the side's corvettes, smallest first, the first that has a ship to push taken: some lists carry gunboats and
    // light cruisers too, and a ship too big for the smallest may suit the next)
    const types = [
      ...new Set(
        (atk.fleet?.ships?.corvette || [])
          .map(e => (Array.isArray(e) ? e[0] : e))
          .filter(n => this.bf2Hull(n))
          .sort((a, b) => this.bf2Hull(a).hx - this.bf2Hull(b).hx || (a < b ? -1 : 1))
      ),
    ];
    if (!types.length) types.push(this.pickFor(atk, 'corvette'));
    for (const type of types) {
      const scene = this.bf2PushWith(vic, atk, ships, wanted, type);
      if (scene) return scene;
    }
    return null;
  },

  // bf2PushScene with corvette type `type`.
  bf2PushWith(vic, atk, ships, wanted, type) {
    const hull = type && this.bf2Hull(type);
    // A capital ship, several times the corvette's length (never a frigate or cruiser of about its own size), and not
    // the largest of all.
    const big = u => BIG.has(u.sfSlot?.cls) && (u.hitA || 0) >= SMALLEST * hull.hx && (u.hitA || 0) <= MASS * hull.hx;
    if (!hull) return null;
    const mine = ships(vic),
      pairs = [];
    for (const v of mine) {
      if (!wanted(v) || !big(v)) continue;
      const vh = this.hullHeight(v);
      for (const p of mine) {
        if (p === v) continue;
        const ph = this.hullHeight(p),
          dx = p.x - v.x,
          dy = p.y - v.y,
          dz = (p.z || 0) + ph.z0 - (v.z || 0) - vh.z0,
          d = Math.hypot(dx, dy, dz);
        if (d < 1 || d > (v.hitA || 0) + (p.hitA || 0) + GAP[1] + 200) continue;
        // (v the higher of the two: it is shoved down into p)
        if (dz > -0.1 * d) continue;
        // (the push can be on a slant: the fleets fly at every height, and seldom two at one)
        const dir = { x: dx / d, y: dy / d, z: dz / d };
        if (Math.abs(dir.x * Math.cos(v.heading) + dir.y * Math.sin(v.heading)) > SIDE) continue;
        pairs.push({ v, p, dir, vh, d: d - Math.max(v.hitB || 0, vh.h) - Math.max(p.hitB || 0, ph.h) });
      }
    }
    // (the real gaps of the nearest few pairs only: each takes the hulls' corners)
    pairs.sort((a, b) => Math.abs(a.d - 400) - Math.abs(b.d - 400) || a.v.id - b.v.id || a.p.id - b.p.id);
    let best = null;
    for (const { v, p, dir, vh } of pairs.slice(0, 4)) {
      const gap = this.pushGap(v, this.pushPoints(v, dir), p, this.pushPoints(p, back(dir)), dir, GAP[1] + 600);
      if (gap >= GAP[0] && gap <= GAP[1] && this.pushRun(v, vh, dir, hull)) {
        best = { v, p, dir };
        break;
      }
    }
    if (!best)
      for (const p of mine) {
        if (!wanted(p) || !big(p)) continue;
        const at = this.pushPlace(p, hull);
        if (!at) continue;
        const v = this.spawnCapital(vic.owner, p.type.name, at.x, at.y, p.heading, 1, 'frigate', true, { exact: true });
        if (!v) continue;
        v.z = at.z;
        v.pitch = p.pitch || 0;
        v.roll = p.roll || 0;
        v.sfSetPiece = true;
        v.sfHullFloor = 0.15; // (as a lane ship's: weapons fire never takes it lower)
        v.sfNoHp = true;
        v.sfRoamer = true;
        v.sfWear = p.sfWear;
        v.setOrder({ kind: 'idle' });
        v.syncObj?.();
        best = { v, p, dir: at.dir, warped: true };
        break;
      }
    if (!best) return null;
    const { v, p } = best,
      push = { phase: best.warped ? 'hit' : 'dead', ram: null, type, hull, victim: v, other: p, warped: !!best.warped, dir: best.dir, vx: 0, vy: 0, vz: 0, next: 0, at: 0 };
    // (a ship already in the battle skips the jump in, the beating and the power loss: it shows some damage, and the
    // corvette comes for it at once)
    if (!best.warped) {
      const w = wearOf(v, this.time);
      v.sfSince = this.time;
      v.sfWear = [+w.toFixed(3), Math.max(w, WORN), 10];
      push.at = this.time;
      push.contactAt = this.time + RAM_LEAD;
      push.corvetteAt = this.time;
    }
    for (const u of [v, p]) {
      u.sfFocusFoe = null;
      u.sfFlight = { ...(u.sfFlight || {}), push, was: u.sfFlight || null };
    }
    this.pushAt = 0;
    this.pushNow = push;
    return { kind: 'push', side: atk, victim: v, attackers: [p], push };
  },

  // Where a ship like p would lie for a push into p, worked out against the real hulls: just above p (shoved down into it),
  // a little to one side and along, the gap between them along the push WARP_GAP. Its course in is clear, and so is the
  // corvette's run at it. Null if there is no such place. (p is slowing to a stop: the place is beside where it stops.)
  pushPlace(p, hull) {
    const ph = this.hullHeight(p),
      stop = (p.speed || 0) ** 2 / (2 * Math.max(1, (p.accel || 4) * HOLD)),
      s = simRandom() < 0.5 ? 1 : -1,
      down = 1, // (always above: the rammed ship careens down into p)
      ch = Math.cos(p.heading),
      sh = Math.sin(p.heading),
      bx = -sh * s,
      by = ch * s,
      lift = -SLANT * down,
      n = Math.hypot(1, lift),
      dir = { x: -bx / n, y: -by / n, z: lift / n }, // (from the new ship toward p)
      slide = (simRandom() - 0.5) * 0.3 * (p.hitA || 0),
      want = between(...WARP_GAP),
      ghost = Object.create(p); // (the new ship's hull where it would be: it is a ship like p)
    const px = p.x + ch * stop,
      py = p.y + sh * stop;
    // (only a little above or below: the two hulls' edges are to meet, a little offset, as in the film)
    for (const drop of [0.5, 0.4, 0.6, 0.7]) {
      const place = L => {
        ghost.x = px + ch * slide + bx * L;
        ghost.y = py + sh * slide + by * L;
        ghost.z = (p.z || 0) + down * drop * ph.h;
        const real = { x: p.x, y: p.y };
        p.x = px;
        p.y = py;
        const gap = this.pushGap(ghost, this.pushPoints(ghost, dir), p, this.pushPoints(p, back(dir)), dir, 6000);
        p.x = real.x;
        p.y = real.y;
        return gap;
      };
      let L = 2 * (p.hitB || ph.h) + 900,
        gap = place(L);
      if (!Number.isFinite(gap)) continue;
      L -= (gap - want) * n;
      gap = place(L);
      if (Math.abs(gap - want) > 150) continue;
      const at = { x: ghost.x, y: ghost.y, z: ghost.z, dir };
      if (!this.bf2PathClear(at.x, at.y, at.z, this.bf2Hull(p.type.name), p.heading, 3300, 0, 80, 60, p)) continue;
      if (!this.pushRun(ghost, this.hullHeight(p), dir, hull)) continue;
      return at;
    }
    return null;
  },

  // The corvette's run at ship v (its hull height vh) along direction dir: off v's other side, square on, aimed at the
  // point of v's hull that stands out farthest on that side (the edge of a wedge, not the tower on its back), where it
  // comes out and its streak in are clear. Null if there is none.
  pushRun(v, vh, dir, hull) {
    const cz = hull.z0 || 0,
      along = (simRandom() - 0.5) * 0.6 * (v.hitA || 0),
      ox = v.x + Math.cos(v.heading) * along,
      oy = v.y + Math.sin(v.heading) * along,
      run = Math.max(v.hitB || 0, vh.h) + hull.hx + RUN,
      angle = Math.atan2(dir.y, dir.x);
    // (rays in along the run at heights over the hull's: the one that meets it soonest)
    let lift = 0,
      soonest = Infinity;
    for (let i = 0; i < AIM_RAYS; i++) {
      const h = (i / (AIM_RAYS - 1) - 0.5) * 1.8 * vh.h,
        sx = ox - dir.x * run,
        sy = oy - dir.y * run,
        sz = (v.z || 0) + vh.z0 + h - dir.z * run,
        t = this.world.meshStepNormal(v, sx, sy, sz, sx + dir.x * (run + 200), sy + dir.y * (run + 200), sz + dir.z * (run + 200), _n);
      if (t >= 0 && t < soonest - 1e-4) {
        soonest = t;
        lift = h;
      }
    }
    if (!Number.isFinite(soonest)) return null;
    const x = ox - dir.x * run,
      y = oy - dir.y * run,
      z = (v.z || 0) + vh.z0 + lift - dir.z * run - cz;
    if (!this.bf2SpotClear(x, y, z, hull, 200, 120, angle)) return null;
    if (!this.bf2PathClear(x, y, z, hull, angle, 3300, (run - Math.max(v.hitB || 0, vh.h) - hull.hx - 60) * Math.hypot(dir.x, dir.y), 80, 60, v)) return null;
    if (this.world.meshStepNormal(v, x, y, z + cz, x + dir.x * (run + 200), y + dir.y * (run + 200), z + cz + dir.z * (run + 200), _n) < 0) return null;
    if (floorAt(this.world, x, y) > z - hull.hz) return null;
    return { x, y, z, angle, along, lift };
  },

  // The scene's turn (updateStory): v hit hard and losing power, the corvette's run, the push and the crash.
  updatePush(s) {
    const P = s.push,
      { victim: v, other: p } = P,
      c = P.ram;
    const gone = u => !u || u.dead || u.hyper?.out || u.sfDoom; // (a ship jumped in for the scene may still be on its way)
    if (gone(v) || gone(p)) return this.pushOff(s);
    if (P.phase === 'hit' || P.phase === 'dead') {
      if (v.hyper) return;
      if (!P.at) {
        // In and under fire: its wear climbs to burning all over within HIT_TIME, with blasts along the hull.
        P.at = this.time;
        P.hitFor = between(...HIT_TIME);
        v.sfSince = this.time;
        v.sfWear = [+Math.max(0, Math.min(0.5, v.sfWear?.[0] ?? 0)).toFixed(3), 0.95, Math.round(P.hitFor)];
        P.next = this.time;
      }
      if (P.phase === 'hit') {
        if (this.time >= P.next) {
          P.next = this.time + between(0.5, 1.3);
          this.bf2HullBlast(v, between(50, 130));
        }
        if (this.time < P.at + P.hitFor) return;
        // Its power goes: one last blast deep in the hull, and its guns fall silent and its engines die.
        P.phase = 'dead';
        v.holdFire = true;
        for (let i = 0; i < 3; i++) this.bf2HullBlast(v, between(160, 260), i === 2);
        this.pushScar(v, { x: v.x, y: v.y, z: (v.z || 0) + this.hullHeight(v).z0 });
        P.contactAt = this.time + between(...DEAD_TIME);
        P.corvetteAt = P.contactAt - RAM_LEAD;
        return;
      }
      // Dead in space; the corvette jumps in in time to reach it when it is due.
      if (!c && this.time >= P.corvetteAt) {
        const run = this.pushRun(v, this.hullHeight(v), P.dir, P.hull);
        if (!run) {
          if (this.time > P.contactAt + 10) return this.pushOff(s);
          P.corvetteAt = this.time + 1;
          return;
        }
        const r = this.spawnCapital(s.side.owner, P.type, run.x, run.y, run.angle, 1, 'escort', true, { exact: true });
        if (!r) return this.pushOff(s);
        r.z = run.z;
        r.pitch = Math.asin(P.dir.z);
        // (nothing can shoot it down or lock on to it, and it carries no marker: it is the scene, not a prize)
        r.sfRoamer = true;
        r.sfInvincible = true;
        r.sfSetPiece = true;
        r.setOrder({ kind: 'idle' });
        r.sfFlight = { push: P, was: null };
        r.syncObj?.();
        P.ram = r;
        P.along = run.along;
        P.lift = run.lift;
        P.phase = 'ram';
        P.until = P.contactAt + 30;
        s.attackers.push(r);
      }
      return;
    }
    if (P.phase === 'ram') {
      if (c.dead || this.time > P.until) return this.pushOff(s);
      if (c.hyper) return;
      P.pv ||= this.pushPoints(c, P.dir);
      P.qv ||= this.pushPoints(v, back(P.dir));
      const step = Math.max(10, (c.speed || 0) * 0.3);
      if (this.time >= P.next || P.gap < step * 3) {
        P.gap = this.pushGap(c, P.pv, v, P.qv, P.dir, Math.max(600, step * 10));
        P.next = this.time + 0.5;
      }
      if (P.gap > (c.speed || 0) / LOGIC_FPS + TOUCH) return;
      // Contact: the corvette stops dead in v's side, the hull gives, and v takes a jolt; then it opens up its engines.
      P.phase = 'stall';
      P.pushFrom = this.time + STALL;
      P.vx = P.dir.x * JOLT;
      P.vy = P.dir.y * JOLT;
      P.vz = P.dir.z * JOLT;
      P.top = clamp((c.maxSpeed || 40) * 0.35, PUSH_SPEED[0], PUSH_SPEED[1]);
      const ch = Math.cos(v.heading),
        sh = Math.sin(v.heading),
        a = (c.x - v.x) * ch + (c.y - v.y) * sh;
      P.at = { m: this.pushLocal(v, c), h: wrap(c.heading - v.heading), p: (c.pitch || 0) - (v.pitch || 0), r: (c.roll || 0) - (v.roll || 0) };
      // (struck off its middle it slews round as it goes, and heels over away from the corvette: it careens)
      const side = Math.sign(-P.dir.x * sh + P.dir.y * ch) || 1;
      P.spin = (Math.abs(a) > 0.1 * (v.hitA || 0) ? Math.sign(-a) : simRandom() < 0.5 ? -1 : 1) * side * between(...SLEW);
      P.heel = side * between(...HEEL);
      this.pushScar(v, this.pushMet.b);
      this.pushSparks(c, 4, true);
      P.pv = this.pushPoints(v, P.dir);
      P.qv = this.pushPoints(p, back(P.dir));
      P.gap = Infinity;
      P.next = 0;
      P.until = this.time + PUSH_TIME;
      return;
    }
    if (P.phase === 'stall') {
      if (this.time >= P.pushFrom) P.phase = 'push';
      return;
    }
    if (P.phase === 'push') {
      if (this.time >= P.sparks || !P.sparks) {
        P.sparks = this.time + between(0.4, 0.9);
        this.pushSparks(c, 1, false);
      }
      const speed = Math.hypot(P.vx, P.vy, P.vz);
      if (this.time >= P.next || P.gap < speed * 2 + 40) {
        P.gap = this.pushGap(v, P.pv, p, P.qv, P.dir, Math.max(800, speed * 12));
        P.next = this.time + 0.5;
      }
      if (this.time > P.until) return this.pushOff(s);
      if (P.gap > speed / LOGIC_FPS + TOUCH) return;
      // The crash: both are lost; they lose way together and fall, and the corvette lets go (flyPush).
      P.phase = 'crash';
      P.vx *= 0.4;
      P.vy *= 0.4;
      P.vz *= 0.4;
      this.pushScar(v, this.pushMet.a);
      this.pushScar(p, this.pushMet.b);
      this.pushSparks(v, 4, true, p);
      this.bf2EndScene(true);
      this.bf2Doom(v, FALL_BURN);
      this.bf2Doom(p, FALL_BURN);
      v.sfNoWreck = p.sfNoWreck = true; // (they leave no wreck: pushFalls)
      P.fallNext = 0;
      // (each falls its own way: which of them falls faster is rolled; each turns and rolls away from the other, so
      // the two part rather than meet)
      const fast = simRandom() < 0.5;
      [v, p].forEach((u, i) => {
        const o = i ? v : p,
          left = Math.cos(u.heading) * (o.y - u.y) - Math.sin(u.heading) * (o.x - u.x) > 0 ? 1 : -1;
        u.sfFall = {
          vz: P.vz,
          k: between(...((i === 0) === fast ? FALL_FAST : FALL_SLOW)),
          nose: NOSE_DOWN * between(0.7, 1.1),
          turn: -left * between(...FALL_TURN),
          rollRate: left * between(...FALL_ROLL),
          roll: 0
        };
      });
    }
  },

  // After the crash, once the story has moved on (updateBf2): a ship that jumped in for the scene is on no lane, so its
  // breakup is run from here. (The corvette has let go and is on its way out: flyPush.)
  updatePushes() {
    const P = this.pushNow;
    if (!P || P.phase !== 'crash') {
      if (P?.phase === 'done') this.pushNow = null;
      return;
    }
    const { victim: v, other: o } = P;
    if (P.warped && v.sfDoom && !v.dead && !v.hyper) this.bf2Burn(null, v);
    this.pushFalls(P);
    if (v.dead && o.dead) {
      P.phase = 'done';
      this.pushNow = null;
    }
  },

  // How far the two falling ships go (every half second): DEEP below the lowest ship of the battle, where each is
  // simply gone (out of sight from the battle); or, when a ship lies in the way below one, or the planet does, CLEAR
  // above it, where it breaks up (the end of the burn, bf2Burn). The room a falling hull takes is its length all round
  // (it falls nose down and turns); a ship below is in the way if their circles overlap where the falling one will be
  // by the time it gets down to it.
  pushFalls(P) {
    if (this.time < (P.fallNext || 0)) return;
    P.fallNext = this.time + 0.5;
    const falling = [P.victim, P.other].filter(u => u && !u.dead && u.sfDoom && u.sfNoWreck);
    if (!falling.length) return;
    const below = this.fallBelow([...falling, P.ram]);
    for (const u of falling) {
      const end = this.fallEnd(u, below, P.vx, P.vy, u.sfFall?.vz ?? P.vz);
      if (!end) continue;
      if (end === 'hit') {
        u.sfDoom.at = this.time; // (breaks up: bf2Burn)
        if (!P.warped || u !== P.victim) this.bf2Burn(null, u);
      } else {
        u.sfNoRemains = true;
        u.sfHullFloor = 0;
        this.world.kill(u, null);
      }
    }
  },

  // What lies below ships falling out of the battle (pushFalls, sfwrecks.js updateWrecks), leaving out `skip`: the
  // lowest ship's bottom, and every ship with its top and its reach across.
  fallBelow(skip) {
    let lowest = Infinity;
    const ships = [];
    for (const o of this.world.units) {
      if (o.dead || o.isFighter || o.isSquad || o.hyper || !(o.hitA > 0) || o.sfWreck || skip.includes(o)) continue;
      const oh = this.hullHeight(o),
        bottom = (o.z || 0) + oh.z0 - oh.h;
      if (bottom < lowest) lowest = bottom;
      ships.push({ o, top: (o.z || 0) + oh.z0 + oh.h, R: Math.max(o.hitA || 0, o.hitB || 0) });
    }
    return { lowest, ships };
  },

  // Whether falling ship u (moving vx, vy, vz) has come to its end: 'gone' DEEP below the lowest ship of the battle (`below`,
  // fallBelow), where it is simply gone, out of sight from the battle; or 'hit' CLEAR above a ship in its way below it, or
  // the planet, where it breaks up. Null while it falls on. The room a falling hull takes below it is `deep` (its length,
  // for a ship falling nose down; a wreck falls level: its hull's depth); a ship below is in the way if their circles
  // across overlap where the falling one will be by the time it gets down to it.
  fallEnd(u, { lowest, ships }, vx, vy, vz, deep = u.hitA || 0) {
    const R = deep,
      A = u.hitA || 0,
      uz = u.z || 0,
      fall = Math.max(20, -vz);
    let stop = (Number.isFinite(lowest) ? lowest : uz) - DEEP - R,
      hit = false;
    const floor = floorAt(this.world, u.x, u.y) + R + CLEAR;
    if (floor > stop) {
      stop = floor;
      hit = true;
    }
    for (const { o, top, R: oR } of ships) {
      const at = top + R + CLEAR;
      if (at <= stop || at > uz + R) continue;
      const t = Math.max(0, (uz - at) / fall),
        dx = u.x + vx * t - o.x,
        dy = u.y + vy * t - o.y;
      if (dx * dx + dy * dy < (A + oR) ** 2) {
        stop = at;
        hit = true;
      }
    }
    if (uz > stop) return null;
    return hit ? 'hit' : 'gone';
  },

  // The scene is given up before the crash (a ship in it gone some other way, or the corvette kept from its mark): the
  // ships go back to what they were doing. A rammed ship that has already lost power is lost all the same (it is the
  // loss the battle has due); one jumped in that has not leaves the way it came, and so does the corvette.
  pushOff(s) {
    const P = s.push,
      v = P.victim;
    const dead = P.phase !== 'hit' && v && !v.dead && !v.hyper && !v.sfDoom;
    P.phase = 'done';
    this.bf2EndScene(dead);
    for (const u of [P.ram, v, P.other]) {
      if (!u || u.dead || !u.sfFlight?.push) continue;
      u.sfFlight = u.sfFlight.was;
      if (u === v && dead) {
        if (P.warped) u.sfFlight = null;
        this.bf2Doom(u);
        if (P.warped) this.pushNow = { ...P, phase: 'crash', ram: null, other: { dead: true } }; // (its breakup run from updatePushes)
        continue;
      }
      if (u === P.ram || (P.warped && u === v)) {
        u.sfFlight = null;
        if (!u.hyper) this.world.startHyperOut(u);
      }
    }
  },

  // Sparks and blasts where the corvette meets the hull (or, `b` given, where the two capital ships meet).
  pushSparks(c, n, big, b = null) {
    const w = this.world;
    if (!w.fx || !w.viewerSees(c)) return;
    const P = c.sfFlight?.push;
    const d = P?.dir || { x: Math.cos(c.heading), y: Math.sin(c.heading) },
      hh = this.hullHeight(c);
    for (let i = 0; i < n; i++) {
      const reach = b ? (c.hitB || 0) : (c.hitA || 0),
        x = c.x + d.x * reach + (simRandom() - 0.5) * (b ? c.hitA : c.hitB),
        y = c.y + d.y * reach + (simRandom() - 0.5) * (b ? c.hitA : c.hitB),
        z = (c.z || 0) + hh.z0 + (simRandom() - 0.5) * hh.h;
      w.fx.explosion(x, y, z, (big ? 160 : 60) * between(0.7, 1.3), big);
    }
  },

  // Flies a ship in a push (flyShip calls this for one with sfFlight.push).
  flyPush(u, dt) {
    const F = u.sfFlight,
      P = F.push,
      w = this.world;
    const ease = k => Math.min(1, dt * k);
    const stopping = () => {
      u.speed = Math.max(0, (u.speed || 0) - Math.max(1, (u.accel || 4) * HOLD) * dt);
      u.x += Math.cos(u.heading) * u.speed * dt;
      u.y += Math.sin(u.heading) * u.speed * dt;
    };
    if (u === P.ram) {
      if (P.phase === 'ram') {
        // At its mark's side, homing on the point it was aimed at, at the pace that has it there when it is due.
        const v = P.victim,
          vh = this.hullHeight(v),
          me = this.hullHeight(u),
          top = Math.max(u.maxSpeed || 40, 50) * 1.3,
          tx = v.x + Math.cos(v.heading) * P.along - u.x,
          ty = v.y + Math.sin(v.heading) * P.along - u.y,
          tz = (v.z || 0) + vh.z0 + (P.lift || 0) - (u.z || 0) - me.z0,
          left = Math.hypot(tx, ty, tz),
          pace = clamp(left / Math.max(0.5, P.contactAt - this.time), top * 0.4, top),
          S = (F.steer ||= { yaw: 0, lift: 0 }), // (its turn and its climb, built up and eased off)
          swing = (rate, off) => rate + clamp(clamp(off, -0.12, 0.12) - rate, -0.15 * dt, 0.15 * dt);
        u.speed = clamp(pace, (u.speed || 0) - top * 0.3 * dt, (u.speed || 0) + top * 0.3 * dt);
        S.yaw = swing(S.yaw, wrap(Math.atan2(ty, tx) - u.heading));
        S.lift = swing(S.lift, Math.atan2(tz, Math.hypot(tx, ty)) - (u.pitch || 0));
        u.heading = wrap(u.heading + S.yaw * dt);
        u.pitch = clamp((u.pitch || 0) + S.lift * dt, -1.2, 1.2);
        u.roll = (u.roll || 0) * (1 - ease(2));
        const flat = Math.cos(u.pitch) * u.speed;
        u.x += Math.cos(u.heading) * flat * dt;
        u.y += Math.sin(u.heading) * flat * dt;
        u.z = (u.z || 0) + Math.sin(u.pitch) * u.speed * dt;
      } else if (P.phase === 'crash' || P.phase === 'done') {
        // Its work done, it lets go: it backs off the way it came, swings its bow round as it goes astern, then goes ahead
        // on the curve until it points away, and jumps out. (`way`: its speed along its keel, astern below 0; it starts at
        // what the shoved ship has left, so its bow comes out of the hull and is never driven back into it.)
        const away = Math.atan2(-P.dir.y, -P.dir.x),
          L = (F.leave ||= { at: this.time, way: Math.min(u.speed || 0, Math.hypot(P.vx, P.vy, P.vz)), pull: 0, yaw: 0, lift: 0, side: wrap(away - u.heading) < 0 ? -1 : 1 }),
          t = this.time - L.at,
          left = t > BACK_OFF ? wrap(away - u.heading) * L.side : 0,
          still = left < -0.5 ? left + 2 * Math.PI : left, // (how far it still has to turn, that way round)
          astern = t <= BACK_OFF || still > LEAVE_HALF;
        L.pull += (clamp((astern ? -LEAVE_SPEED : LEAVE_SPEED) - L.way, -LEAVE_PULL, LEAVE_PULL) - L.pull) * ease(2);
        L.way += L.pull * dt;
        L.yaw += (clamp(0.6 * still, 0, LEAVE_TURN) * L.side - L.yaw) * ease(1);
        u.heading = wrap(u.heading + L.yaw * dt);
        L.lift += (clamp(t > BACK_OFF ? -0.5 * (u.pitch || 0) : 0, -LEAVE_TURN / 2, LEAVE_TURN / 2) - L.lift) * ease(1);
        u.pitch = (u.pitch || 0) + L.lift * dt;
        u.roll = (u.roll || 0) + ((L.yaw / LEAVE_TURN) * LEAVE_LEAN - (u.roll || 0)) * ease(1);
        u.speed = Math.abs(L.way);
        const flat = Math.cos(u.pitch || 0) * L.way * dt;
        u.x += Math.cos(u.heading) * flat;
        u.y += Math.sin(u.heading) * flat;
        u.z = (u.z || 0) + Math.sin(u.pitch || 0) * L.way * dt;
        if (t > BACK_OFF && Math.abs(wrap(away - u.heading)) < 0.15 && L.way > LEAVE_SPEED * 0.5 && !u.hyper) {
          u.sfFlight = null;
          this.world.startHyperOut(u);
          return;
        }
      } else if (P.at?.m) {
        // Dug into v's side, held in v's own frame, so it stays put on the hull as v is shoved.
        const v = P.victim;
        this.pushWorld(v, P.at.m, u);
        u.heading = wrap(v.heading + P.at.h);
        u.pitch = (v.pitch || 0) + P.at.p;
        u.roll = (v.roll || 0) + (P.at.r || 0);
        u.speed = Math.hypot(P.vx, P.vy, P.vz);
      } else u.speed = 0;
    } else if (P.phase === 'hit' || P.phase === 'dead' || P.phase === 'ram' || (P.phase !== 'crash' && P.phase !== 'done' && u === P.other)) {
      // Before the push (and the other ship all through it): slowing to a stop, holding the heading.
      stopping();
      if (u === P.victim && P.phase === 'dead') u.roll = (u.roll || 0) + (0.04 - (u.roll || 0)) * ease(0.1); // (dead: it heels a little)
    } else {
      // The rammed ship: jolted, then shoved, slowly gathering way (a corvette's engines against a capital ship's
      // weight); both, once they have met, carried on together, losing way and falling nose down.
      if (u === P.victim) {
        if (P.phase === 'stall') {
          const slow = Math.exp(-dt / 1.5);
          P.vx *= slow;
          P.vy *= slow;
          P.vz *= slow;
        } else if (P.phase === 'push') {
          const want = Math.min(P.top, Math.hypot(P.vx, P.vy, P.vz) + (P.top / PUSH_RAMP) * dt);
          P.vx = P.dir.x * want;
          P.vy = P.dir.y * want;
          P.vz = P.dir.z * want;
          const k = Math.min(1, want / P.top);
          u.heading = wrap(u.heading + P.spin * k * dt);
          u.roll = (u.roll || 0) + (P.heel * k - (u.roll || 0)) * ease(0.25);
          u.pitch = (u.pitch || 0) + (-0.08 * k - (u.pitch || 0)) * ease(0.2);
        } else {
          const slow = Math.exp(-dt / 12);
          P.vx *= slow;
          P.vy *= slow;
          P.vz = Math.max(-FALL_MOST, P.vz - FALL * dt);
        }
      }
      // (once falling, each at its own pace: sfFall)
      const fall = u.sfFall;
      if (fall) fall.vz = Math.max(-FALL_MOST * fall.k, fall.vz - FALL * fall.k * dt);
      const vz = fall ? fall.vz : P.vz;
      u.x += P.vx * dt;
      u.y += P.vy * dt;
      u.z = (u.z || 0) + vz * dt;
      u.speed = Math.hypot(P.vx, P.vy, vz);
      if (u.sfDoom) {
        const me = this.hullHeight(u);
        // (nose down, the way they fall, each turning and rolling its own way; never through a planet below)
        u.z = Math.max(u.z || 0, floorAt(w, u.x, u.y) + me.h - me.z0);
        if (fall) {
          fall.roll = clamp(fall.roll + fall.rollRate * dt, -FALL_ROLL_MOST, FALL_ROLL_MOST);
          u.heading = wrap(u.heading + fall.turn * dt);
        }
        u.roll = (u.roll || 0) + (u.sfDoom.roll + (fall?.roll || 0) - (u.roll || 0)) * ease(0.2);
        u.pitch = (u.pitch || 0) + ((fall ? fall.nose : NOSE_DOWN * (u === P.victim ? 1 : 0.8)) - (u.pitch || 0)) * ease(0.12);
      }
    }
    u.going = u.speed > 1;
    u.x = clamp(u.x, w.min.x, w.max.x);
    u.y = clamp(u.y, w.min.y, w.max.y);
    u.syncObj();
  }
};
