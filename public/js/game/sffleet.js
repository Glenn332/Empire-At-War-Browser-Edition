// Fleet ships of a Starfighter battle: placing ships by the size of their hulls, the Hangar ships, Flash Action's
// jump-in tiers, squadrons' launch points, and keeping every ship on station as the line advances.
// Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode.

import { db } from '../gamedata.js';
import { buildModel, getModelData } from '../model.js';
import { simRandom } from './simrandom.js';
import { sfShipScale } from './sfshipscale.js';
import { limitShipHandling, noReinforcements, normalizeCapitalStats, pickShip } from './sfstats.js';
import { matchShip } from './sfshipguns.js';
import { floorAt, safeFloorAt } from './sffloor.js';
import { setZLeash, Z_LEASH_MAX } from './sfdogfightai.js';
import { setPlayerZLeash } from './sfflight.js';

// Clear space kept between two fleet ships' hulls.
const HULL_GAP = 140;
// The longest a squadron or a ship waits its turn to jump in (see jumpIn), in seconds.
const JUMP_QUEUE = 9;
const JUMP_QUEUE_SHIP = 2;

// How far each side's fleet anchor sits from the middle of the map: 42% of the width, but never more than 6500 units,
// so on a huge or massive map the fleets still face each other across one battle rather than 30 km of empty space.
export const SF_MAX_SPAN = 6500;
export const sfFleetSpan = w => {
  const width = w.max.x - w.min.x;
  return Math.min(width / 2 - 380, Math.max(1650, Math.min(SF_MAX_SPAN, width * 0.42)));
};

// The least an escort's guns scatter at a fighter (spawnCapital).
const ESCORT_SCATTER = 14;
// Squadrons jump in at least this far from any enemy ship's hull, an enemy fighter and one of their own ships' hulls,
// when there is such a place (see safestPoint).
const LAUNCH_SHIP_GAP = 1500;
export const LAUNCH_FIGHTER_GAP = 1300;
const LAUNCH_HULL_GAP = 260;
// Deep Strike's squadrons fly in from further out, so they get their bearings before they meet anyone.
export const DS_LAUNCH_FIGHTER_GAP = 2400;
// A Flash Action squadron jumps in this far from the ships being fought over, on its own side of them.
// (An AI squadron with enemies near there goes back as far as the second, rather than to its side's launch point.)
const FLASH_LAUNCH_BACK = 2300;
const FLASH_LAUNCH_FAR = 3200;
// And at least this far back from the middle of the dogfight, so nobody jumps in beyond it.
const FLASH_FIGHT_BACK = 1500;
// How many places are looked at for one.
const LAUNCH_TRIES = 28;
// A Fleet Battle's squadrons jump in anywhere in this much of the map's width and depth.
const BF2_LAUNCH_SPAN = 12000 * 0.42;

// The heights of a Flash Action side's ships, in the order they come in.
const FLASH_HEIGHTS = [70, -90, 110, -40, 50, -120];
// The older single-ship field a slot fell back to, for a fleet whose slot is empty.
const SLOT_FALLBACK = { capital: 'flagship', cruiser: 'heavyFrigate', frigate: 'lightFrigate', escortFrigate: 'escort', carrier: 'lightFrigate', corvette: 'raider', convoy: 'convoy', command: 'command', station: 'station' };
const entryName = e => (Array.isArray(e) ? e[0] : e);
// How nimble a ship is, from its own game data (top speed times turn rate): only compared within one side's ships.
const agility = t => t.num('Max_Speed', 0) * t.num('Max_Rate_Of_Turn', 0);
const isCorvette = t => /(^|\W)Corvette(\W|$)/i.test(t.str('CategoryMask') || '');
const NIMBLE = 0.85; // a corvette this near its side's nimblest roams
const corvetteShares = new WeakMap();

export const fleetMethods = {
  // One ship for a slot of a side's fleet (sffactions.js): a seeded pick between the slot's ships, so a faction's
  // variants all take their turn; a fleet without the slot keeps its older single ship. `taken`: see pickShip.
  pickFor(st, slot, taken = null) {
    const f = st.fleet;
    if (this.kind === 'bf2_fleet_battle' && slot === 'corvette') {
      const { roam } = this.corvetteJobs(f);
      if (roam.length) return pickShip({ ships: { corvette: roam } }, slot, taken);
    }
    return (f.ships?.[slot]?.length && pickShip(f, slot, taken)) || f[SLOT_FALLBACK[slot]] || null;
  },

  // What each of a side's corvettes does in a Fleet Battle: `roam` (they fly about it and make the focus-fire runs) or
  // `hold` (they fly a course, as the rest of the fleet does). No ship does both, and none is left to chance. The ship's
  // own speed and turn rate decide, so it is the same in every mod: those about as nimble as the side's nimblest roam.
  // Where a mod's numbers go against what a ship is, its row says so (sffactions.js `roles`: `roam`, `hold`). The ships
  // looked at are the row's `corvette` slot and the corvettes of its `escortFrigate` slot. Fleet Battle only (user
  // 2026-12-09: Flash Action's and Deep Strike's escorts wait for those modes' own reviews).
  corvetteJobs(f) {
    if (corvetteShares.has(f)) return corvetteShares.get(f);
    const roam = [],
      hold = [],
      seen = new Set(),
      all = [];
    for (const slot of ['corvette', 'escortFrigate'])
      for (const e of f.ships?.[slot] || []) {
        const n = entryName(e),
          t = db.type(n);
        if (!t || seen.has(n) || (slot === 'escortFrigate' && !isCorvette(t))) continue;
        seen.add(n);
        all.push({ e: slot === 'corvette' ? e : n, n, a: agility(t) });
      }
    const named = k => new Set(f.corvettes?.[k] || []),
      roams = named('roam'),
      holds = named('hold');
    const best = Math.max(0, ...all.filter(x => !holds.has(x.n)).map(x => x.a));
    for (const x of all) (roams.has(x.n) || (!holds.has(x.n) && x.a >= NIMBLE * best) ? roam : hold).push(x.e);
    // (every one as nimble as the next: the row's battle-line corvette flies the line, the others roam)
    if (!hold.length && roam.length > 1) {
      const i = roam.findIndex(e => entryName(e) === f.cruiser);
      if (i >= 0) hold.push(...roam.splice(i, 1));
    }
    const jobs = { roam, hold };
    corvetteShares.set(f, jobs);
    return jobs;
  },

  // The battle line's corvette for one course (sffleetbattle.js bf2ClassType): the row's own (its `line`), unless that one
  // roams: then one of those that hold.
  lineCorvette(f) {
    const { roam, hold } = this.corvetteJobs(f);
    if (hold.length && roam.some(e => entryName(e) === f.cruiser)) return pickShip({ ships: { corvette: hold } }, 'corvette');
    return f.cruiser;
  },

  // The first ship of a slot (or its older single field): whether the slot has anything at all.
  slotFallbackName(st, slot) {
    return entryName(st.fleet.ships?.[slot]?.[0]) || st.fleet[SLOT_FALLBACK[slot]] || null;
  },

  // The largest hull of a slot's ships, for laying out lanes before the pick is made.
  slotHull(f, slot) {
    const names = (f.ships?.[slot] || []).map(entryName);
    if (!names.length && f[SLOT_FALLBACK[slot]]) names.push(f[SLOT_FALLBACK[slot]]);
    let best = null;
    for (const h of names.map(n => this.hullOf(n)).filter(Boolean))
      best = best ? { hx: Math.max(h.hx, best.hx), hy: Math.max(h.hy, best.hy), hz: Math.max(h.hz, best.hz), z0: best.z0 } : { ...h };
    return best;
  },

  // Half the length (hx), half the width (hy) and half the height (hz, with z0 the height of its middle) of a fleet
  // ship of this type, as it will be drawn here, facing along x. Measured from its model before it is made, so ships can be placed by their size before they jump in.
  hullOf(typeName) {
    const cache = (this.hullCache ||= new Map());
    if (cache.has(typeName)) return cache.get(typeName);
    const t = db.type(typeName);
    const data = t && getModelData(t.str('Space_Model_Name'));
    let hull = null;
    if (data) {
      const box = buildModel(data, { headless: true }).box;
      const s = sfShipScale(this.world, t, box) || t.num('Scale_Factor', 1) * 2.5;
      hull = {
        hx: ((box.max.y - box.min.y) / 2) * s,
        hy: ((box.max.x - box.min.x) / 2) * s,
        hz: ((box.max.z - box.min.z) / 2) * s,
        z0: ((box.max.z + box.min.z) / 2) * s
      };
    }
    cache.set(typeName, hull);
    return hull;
  },

  // The axis-aligned half extents of a fleet ship's hull where it is now (where it will be, while it is in a jump).
  hullBox(u) {
    const A = u.hitA || u.visualRadius || 100,
      B = u.hitB || A * 0.5;
    const c = Math.abs(Math.cos(u.heading || 0)),
      s = Math.abs(Math.sin(u.heading || 0));
    const at = u.hyper ? { x: u.hyper.tx, y: u.hyper.ty } : u;
    return { x: at.x, y: at.y, hx: c * A + s * B, hy: s * A + c * B };
  },

  // Whether point p is within `pad` of ship u's hull.
  nearHull(p, u, pad) {
    const b = this.hullBox(u);
    return Math.abs(p.x - b.x) < b.hx + pad && Math.abs(p.y - b.y) < b.hy + pad;
  },

  // How far point p is from ship u's hull, height and all (0 inside it): its box as it lies, where it will be if it is
  // still in a jump.
  hullGap(p, u) {
    const A = u.hitA || u.visualRadius || 100,
      B = u.hitB || A * 0.5,
      h = this.hullHeight(u);
    const at = u.hyper && !u.hyper.out ? { x: u.hyper.tx, y: u.hyper.ty } : u,
      c = Math.cos(u.heading || 0),
      s = Math.sin(u.heading || 0),
      dx = p.x - at.x,
      dy = p.y - at.y;
    return Math.hypot(
      Math.max(0, Math.abs(dx * c + dy * s) - A),
      Math.max(0, Math.abs(dy * c - dx * s) - B),
      Math.max(0, Math.abs((p.z || 0) - (u.z || 0) - h.z0) - h.h)
    );
  },

  // How safe point p is for side `st` to jump in at: 1 when it is far enough from everything (LAUNCH_*_GAP), less the
  // closer it is to the worst of them.
  launchSafety(st, p) {
    const fighterGap = this.rules.launchGap;
    let worst = 1;
    for (const u of this.world.units) {
      if (u.dead || u.isPad) continue;
      if (!u.player || u.player.id < 0) {
        // Keep squadrons out of neutral asteroid fields and large rocks.
        const rockR = u.type?.bool('Is_Asteroid_Field') || (u.hitRadius || 0) >= 80 ? Math.max(u.hitRadius || 0, u.visualRadius || 0, u.collR || 0) : 0;
        if (rockR > 0) {
          const d = Math.hypot(p.x - u.x, p.y - u.y, (p.z || 0) - (u.z || 0));
          if (d < rockR + 120) worst = Math.min(worst, Math.max(0, (d - rockR) / 120));
        }
        continue;
      }
      const foe = u.player.team !== st.team;
      if (u.isFighter) {
        if (!foe || u.hyper?.out) continue;
        const at = u.hyper ? { x: u.hyper.tx, y: u.hyper.ty } : u;
        worst = Math.min(worst, Math.hypot(p.x - at.x, p.y - at.y, (p.z || 0) - (u.z || 0)) / fighterGap);
      } else if (u.hitA > 0) worst = Math.min(worst, this.hullGap(p, u) / (foe ? LAUNCH_SHIP_GAP : LAUNCH_HULL_GAP));
    }
    for (const o of this.world.sfScenery || []) {
      if (!(o.hitRadius > 0) || o.hitRadius >= 4000) continue;
      const d = Math.hypot(p.x - o.x, p.y - o.y, (p.z || 0) - (o.z || 0));
      if (d < o.hitRadius + 120) worst = Math.min(worst, Math.max(0, (d - o.hitRadius) / 120));
    }
    return worst;
  },

  // Widens both AI and player altitude leashes (never narrows them) when a Flash Action / Deep Strike ship or spawn
  // reaches up to topZ, or (a big target) down to bottomZ, so craft can fly over and under all of it.
  widenZLeash(topZ, bottomZ = Infinity) {
    if (this.kind === 'bf2_fleet_battle') return;
    const half = Math.max(topZ + 300 > Z_LEASH_MAX ? topZ + 650 : 0, bottomZ - 300 < -Z_LEASH_MAX ? 650 - bottomZ : 0);
    if (half > Z_LEASH_MAX) {
      this.zLeashHalf = half;
      this.applyZLeash();
    }
  },

  // Sets the leashes to the widened height (a joined pilot's page too, from the host's zLeashHalf: sfnetclient.js).
  applyZLeash() {
    if (this.kind === 'bf2_fleet_battle' || !(this.zLeashHalf > Z_LEASH_MAX)) return;
    setZLeash(this.zLeashHalf);
    setPlayerZLeash(this.zLeashHalf + 50);
  },

  // The first safe place of those `place(k)` gives for k = 0, 1, 2..., else the safest of them.
  safestPoint(st, place, tries = LAUNCH_TRIES) {
    let best = null,
      bs = -1;
    for (let k = 0; k < tries; k++) {
      const p = place(k);
      const fl = safeFloorAt(this.world, p.x, p.y);
      if (Number.isFinite(fl)) p.z = Math.max(p.z || 0, fl);
      const s = this.launchSafety(st, p);
      if (s >= 1) {
        this.widenZLeash(p.z || 0);
        return p;
      }
      if (s > bs) {
        bs = s;
        best = p;
      }
    }
    if (best) this.widenZLeash(best.z || 0);
    return best;
  },

  // Where a Fleet Battle squadron jumps in, pilots' and the AI's alike: anywhere in the battle, at any height, that is
  // clear of enemies. `near`: a few thousand units from this ship, facing it. `height`: at about this height.
  bf2LaunchPoint(st, near = null, height = null, pilot = false) {
    const w = this.world,
      cx = (w.min.x + w.max.x) / 2,
      cy = (w.min.y + w.max.y) / 2,
      spanX = Math.min(BF2_LAUNCH_SPAN, (w.max.x - w.min.x) * 0.42),
      spanY = Math.min(BF2_LAUNCH_SPAN, (w.max.y - w.min.y) * 0.42),
      spanZ = Math.max(800, (this.bf2Clearance || 1200) - 350);
    // Each squadron starts from a height of its own, so they come in at every level.
    const level = ++st.waveZSeq % 5;
    // (a pilot who comes in with the battle: by one of their own ships, where there is a place)
    const first = pilot && this.openingUntil > w.time ? (st.openingPilots = (st.openingPilots || 0) + 1) - 1 : -1;
    return this.safestPoint(st, k => {
      const by = first >= 0 && k < LAUNCH_TRIES / 2 ? this.bf2OpeningPoint(st, first, k) : null;
      if (by) return by;
      if (near) {
        const a = Math.atan2(cy - near.y, cx - near.x) + (simRandom() - 0.5) * (1.6 + k * 0.15),
          d = (near.hitA || 500) + 2600;
        const x = Math.max(w.min.x + 300, Math.min(w.max.x - 300, near.x + Math.cos(a) * d)),
          y = Math.max(w.min.y + 300, Math.min(w.max.y - 300, near.y + Math.sin(a) * d));
        return { x, y, z: (near.z || 0) + (simRandom() - 0.5) * 500, heading: Math.atan2(near.y - y, near.x - x) };
      }
      const x = cx + (simRandom() * 2 - 1) * spanX,
        y = cy + (simRandom() * 2 - 1) * spanY;
      const heading = Math.atan2(cy - y, cx - x) + (simRandom() - 0.5) * 0.9;
      if (height !== null) return { x, y, z: Math.max(-spanZ, Math.min(spanZ, height + (simRandom() - 0.5) * (400 + k * 100))), heading };
      // (a pilot's squadron comes in nearer the middle height, some way above or below it, wider only if crowded there)
      if (pilot) return { x, y, z: (simRandom() * 2 - 1) * spanZ * Math.min(0.7, 0.3 + 0.05 * k), heading };
      const z = (((level + k) % 5) + 0.5) / 2.5 - 1;
      return { x, y, z: z * spanZ + (simRandom() - 0.5) * spanZ * 0.25, heading };
    });
  },

  // Where a Flash Action battle is being fought: the middle of the map in the opening dogfight, then the ships of the
  // side on defense (its Flagship, else its frigates; those still jumping in count where they will arrive).
  flashFront() {
    const w = this.world,
      def = this.phase === 'dogfight' ? null : this.teamState.get(this.teams[1 - this.attackerTeamIdx]?.id);
    if (!def) return { x: (w.min.x + w.max.x) / 2, y: (w.min.y + w.max.y) / 2 };
    const live = u => u && !u.dead;
    const ships = live(def.flagship) ? [def.flagship] : def.frigates.filter(live);
    if (!ships.length) return def.midAnchor;
    const at = k => ships.reduce((n, u) => n + (u.hyper ? u.hyper['t' + k] : u[k]), 0) / ships.length;
    return { x: at('x'), y: at('y') };
  },

  // The middle of the dogfight along x: as many fighters are on one side of it as on the other (null when there are too
  // few to tell). Bombers on a strike are on their way to it, not in it.
  flashFight() {
    const xs = [];
    for (const u of this.world.units) if (u.isFighter && !u.dead && !u.hyper && !u.sfEventBomber && u.player?.id >= 0) xs.push(u.x);
    if (xs.length < 8) return null;
    xs.sort((a, b) => a - b);
    return xs[xs.length >> 1];
  },

  // How far forward (along x) a side's squadrons jump in: `x`, or in Flash Action further forward when the battle has
  // moved away from there, so the flight back is about as long in every phase. Never past the dogfight, which can be
  // well short of the ships being attacked.
  launchLine(st, x, back = FLASH_LAUNCH_BACK) {
    if (this.kind !== 'flash_action') return x;
    const dir = st.index === 0 ? 1 : -1,
      fight = this.flashFight(),
      front = this.flashFront().x - dir * back,
      line = fight === null ? front : dir > 0 ? Math.min(front, fight - FLASH_FIGHT_BACK) : Math.max(front, fight + FLASH_FIGHT_BACK);
    return dir > 0 ? Math.max(x, line) : Math.min(x, line);
  },

  // Where a pilot's squadron jumps in (in a Fleet Battle, see bf2LaunchPoint).
  launchPoint(st) {
    return this.rules.launchPoint(this, st);
  },

  // Outside a Fleet Battle: behind the side's launch point (see launchLine) in one of eight places taken in turn, or
  // when enemies are near there, further along the side's edge of the battle, at other heights.
  stagePoint(st) {
    if (this.world.sfLand) return this.landLaunch(st);
    const w = this.world,
      dir = st.index === 0 ? 1 : -1,
      first = st.launchSeq++,
      lineX = this.launchLine(st, st.stageAnchor.x),
      clampX = v => Math.max(w.min.x + 260, Math.min(w.max.x - 260, v)),
      clampY = v => Math.max(w.min.y + 260, Math.min(w.max.y - 260, v));
    return this.safestPoint(st, k => {
      const slot = (first + k) % 8,
        // the first eight places are the launch point's own; then each side of it in turn, further and further out
        out = k < 8 ? 0 : (k % 2 ? 1 : -1) * 750 * Math.ceil((k - 7) / 2);
      return {
        x: clampX(lineX - dir * Math.floor(slot / 4) * 150),
        y: clampY(st.stageAnchor.y + ((slot % 4) - 1.5) * 190 + out),
        z: 45 + (slot % 3) * 35 + (k >= 8 ? ((k % 3) - 1) * 220 : 0),
        heading: st.anchor.heading
      };
    });
  },

  // Where an AI squadron jumps in, outside a Fleet Battle: ahead of its side's line on a wide flank, so dogfights
  // spread across the battlefield, or when enemies are near there, further back toward its own launch point.
  wavePoint(st) {
    if (this.world.sfLand) return this.landLaunch(st);
    const dir = st.index === 0 ? 1 : -1,
      w = this.world;
    // Ahead of the Flagship's bow when that is further forward than the frigate line, so no squadron jumps in inside it.
    // (A convoy's defenders jump in behind it: its ships are small, and their midAnchor is clear of them.)
    const fl = this.variant === 'convoy' ? null : [st.flagship, st.target].find(u => u && !u.dead) || null;
    // (A Starbase's defenders jump in level with its middle, on either side of it: it is so deep that its front is most
    // of the way to the attackers.)
    const base = fl?.isStructure && this.kind === 'deep_strike' ? this.hullBox(fl) : null;
    const bowX = fl ? fl.x + dir * (this.hullBox(fl).hx + 480) : st.midAnchor.x;
    const x0 = base ? fl.x : this.launchLine(st, dir > 0 ? Math.max(st.midAnchor.x, bowX) : Math.min(st.midAnchor.x, bowX));
    const farX = this.launchLine(st, st.stageAnchor.x, FLASH_LAUNCH_FAR);
    return this.safestPoint(st, k => {
      const back = Math.min(1, Math.floor(k / 6) / 4),
        x = x0 - dir * (fl && k < 6 ? 0 : 120 + simRandom() * 240),
        y = (base ? fl.y : st.midAnchor.y) + (simRandom() < 0.5 ? -1 : 1) * ((base ? base.hy + 100 : 0) + 280 + simRandom() * (620 + 1400 * back));
      return {
        x: Math.max(w.min.x + 260, Math.min(w.max.x - 260, x + (farX - x) * back)),
        y: Math.max(w.min.y + 260, Math.min(w.max.y - 260, y)),
        z: -180 + simRandom() * 380,
        heading: st.anchor.heading + (simRandom() - 0.5) * 0.7
      };
    });
  },

  // Where a fleet ship of this type, wanted at (x, y) facing along x, goes: the nearest place to it where its whole
  // hull is on the map and clear of every other fleet ship's, preferring to stay in its rank (sideways moves cost less
  // than moves forward or back) and, among equals, the `flankSign` side. A ship under a third of its length does not
  // move it (a corvette never pushes a Star Destroyer off its line): those it lands on are returned in `evict`, to be
  // moved out of its way.
  placeHull(typeName, x, y, flankSign = 1, ignore = null) {
    const me = this.hullOf(typeName);
    if (!me) return { x, y, evict: [] };
    const w = this.world,
      m = 120;
    const fit = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    const fx = v => fit(v, w.min.x + me.hx + m, w.max.x - me.hx - m),
      fy = v => fit(v, w.min.y + me.hy + m, w.max.y - me.hy - m);
    const others = [],
      small = [];
    for (const o of w.units) {
      if (o === ignore || o.dead || !o.type || o.isFighter || o.isPad || !o.isMobile) continue;
      const b = this.hullBox(o);
      (Math.max(b.hx, b.hy) < me.hx / 3 ? small : others).push({ u: o, x: b.x, y: b.y, sx: me.hx + b.hx + HULL_GAP, sy: me.hy + b.hy + HULL_GAP });
    }
    const free = (px, py) => others.every(o => Math.abs(px - o.x) >= o.sx - 1e-6 || Math.abs(py - o.y) >= o.sy - 1e-6);
    const done = p => ({ ...p, evict: small.filter(o => Math.abs(p.x - o.x) < o.sx && Math.abs(p.y - o.y) < o.sy).map(o => o.u) });
    const want = { x: fx(x), y: fy(y) };
    if (free(want.x, want.y)) return done(want);
    // Candidates: just clear of each ship in the way, beside it or ahead of / behind it; then those moved once more.
    let cands = [];
    for (const o of others) cands.push([want.x, o.y + o.sy], [want.x, o.y - o.sy], [o.x + o.sx, want.y], [o.x - o.sx, want.y]);
    const more = [];
    for (const [cx, cy] of cands) for (const o of others) more.push([cx, o.y + o.sy], [cx, o.y - o.sy], [o.x + o.sx, cy], [o.x - o.sx, cy]);
    cands = cands.concat(more);
    let best = null,
      bd = Infinity;
    for (const [cx, cy] of cands) {
      const px = fx(cx),
        py = fy(cy);
      if (!free(px, py)) continue;
      const dy = py - want.y;
      const d = (px - want.x) ** 2 * 2.25 + dy ** 2 + (dy * flankSign < 0 ? 1 : 0);
      if (d < bd) {
        bd = d;
        best = { x: px, y: py };
      }
    }
    return done(best || want);
  },

  // Moves fleet ships out from under a ship that has just taken their place (see placeHull): each is given the nearest
  // clear station and flies to it.
  evictFrom(units) {
    for (const o of units) {
      if (o.dead || !o.sfStation) continue;
      const p = this.placeHull(o.type.name, o.sfStation.x, o.sfStation.y, o.sfStation.flankSign || 1, o);
      Object.assign(o.sfStation, { x: p.x, y: p.y, baseX: p.x, baseY: p.y });
      o.setOrder({ kind: 'move', x: p.x, y: p.y, attack: false });
    }
  },

  clearOfHazards(x, y, pad = 260, avoidShips = true, ignoreUnit = null, flankBias = 0) {
    let rx = x,
      ry = y;
    for (let pass = 0; pass < 4; pass++) {
      for (const u of this.world.units) {
        if (u.dead || u === ignoreUnit || !u.type) continue;
        // Without avoidShips nothing that moves counts: a big ship (collR >= 90) is no map obstacle, and ships that push
        // each other a little differently every step walk a whole line sideways.
        if (!avoidShips && u.isMobile) continue;
        const isHazard = u.type.bool('Is_Nebula') || u.type.bool('Is_Ion_Storm') || u.type.bool('Is_Asteroid_Field');
        const isMapObstacle = !u.isFighter && !u.isPad && (u.isStructure || (u.collR || 0) >= 90 || (u.player === this.world.neutral && (u.hitRadius || 0) >= 60));
        const isOtherShip = avoidShips && !u.isFighter && !u.isPad && !isHazard;
        if (!isHazard && !isMapObstacle && !isOtherShip) continue;
        const r =
          isHazard || isMapObstacle
            ? Math.max(u.radius || 0, u.visualRadius || 0, u.collR || 0, u.hitRadius || 0, u.hitA || 0, u.hitB || 0, 220) + pad
            : Math.max(u.hitRadius || 0, u.visualRadius || 0, 140) + Math.min(pad, 220);
        const dx = rx - u.x,
          dy = ry - u.y;
        const d = Math.hypot(dx, dy);
        if (d < r) {
          const push = r - d + 55;
          // When splitting around a large central obstacle, bias deflection cleanly onto the ship's flank (+Y or -Y),
          // flipping to -flankBias if pushing that way would hit the map edge and clamp back into the hazard.
          if (flankBias && (isHazard || isMapObstacle)) {
            const edgePad = Math.max(260, pad);
            const nextY = ry + flankBias * push;
            if (nextY >= this.world.min.y + edgePad && nextY <= this.world.max.y - edgePad) {
              ry = nextY;
            } else {
              ry -= flankBias * push;
            }
          } else {
            const nx = d > 1 ? dx / d : 0;
            const ny = d > 1 ? dy / d : flankBias || (ry >= 0 ? 1 : -1);
            rx += nx * push;
            ry += ny * push;
          }
        }
      }
      for (const b of this.mapBlocks?.() || []) {
        const r = b.r + pad;
        const dx = rx - b.x,
          dy = ry - b.y;
        const d = Math.hypot(dx, dy);
        if (d < r) {
          const push = r - d + 55;
          if (flankBias) {
            const edgePad = Math.max(260, pad);
            const nextY = ry + flankBias * push;
            if (nextY >= this.world.min.y + edgePad && nextY <= this.world.max.y - edgePad) {
              ry = nextY;
            } else {
              ry -= flankBias * push;
            }
          } else {
            const nx = d > 1 ? dx / d : 0;
            const ny = d > 1 ? dy / d : flankBias || (ry >= 0 ? 1 : -1);
            rx += nx * push;
            ry += ny * push;
          }
        }
      }
      rx = Math.max(this.world.min.x + 260, Math.min(this.world.max.x - 260, rx));
      ry = Math.max(this.world.min.y + 260, Math.min(this.world.max.y - 260, ry));
    }
    return { x: rx, y: ry };
  },

  // `opts.exact`: spawn at (x, y) as given, for a ship whose place is already known to be clear (a Fleet Battle lane).
  spawnCapital(owner, typeName, x, y, heading, hpScale = 1, role = 'frigate', warpIn = false, opts = {}) {
    const t = db.type(typeName);
    if (!t || !owner) return null;
    const cy = (this.world.min.y + this.world.max.y) * 0.5;
    const flankSign = y >= cy ? 1 : -1;
    let place = { x, y, evict: [] };
    if (!opts.exact) {
      const me = this.hullOf(typeName);
      const pad = Math.max(260, (me ? Math.max(me.hx, me.hy) : 0) + 120);
      const safe = this.clearOfHazards(x, y, pad, false, null, flankSign);
      place = this.placeHull(typeName, safe.x, safe.y, flankSign);
    }
    x = place.x;
    y = place.y;
    const u = this.world.spawn(t, owner, x, y, heading);
    if (!u || u.isSquad) return null;
    this.evictFrom(place.evict);
    u.noGarrison = true;
    noReinforcements(u);
    u.sfRole = role;
    u.sfInvincible = role === 'hangar';
    // a mod's ships at the base game's pace (sffactions.js)
    if (t._sfSpeedScale) {
      u.maxSpeed *= t._sfSpeedScale;
      u.accel *= t._sfSpeedScale;
    }
    if (role === 'hangar') {
      u.invulnerable = true;
      u.targetableUnit = false; // No AI bomber, fighter, or cruiser will ever target the invincible rear Hangar ship.
      u.maxSpeed = 0;
      u.turnRate = 0;
    } else if (role === 'flagship' || role === 'capital') {
      // Heavy dreadnought weight: slow, deliberate turns so EaW pathfinding never pirouettes.
      u.maxSpeed *= 0.4;
      u.turnRate *= 0.22;
      u.accel *= 0.4;
    } else if (role === 'frigate') {
      // Heavy cruiser feel
      u.maxSpeed *= 0.46;
      u.turnRate *= 0.28;
      u.accel *= 0.48;
    } else {
      // Corvettes, Raiders, Convoys: smoother, less jittery turns than raw EaW RTS pathfinding
      u.maxSpeed *= 0.65;
      u.turnRate *= 0.48;
      u.accel *= 0.65;
    }
    if (role !== 'hangar') limitShipHandling(u);
    // (sim.js updateShip works out a ship's pace each step from these)
    u.baseAcceleration = u.accel;
    u.deceleration = u.baseDeceleration = u.accel * 1.5;
    // Flash Action's ships sit a little above and below each other (the two sides mirrored), so a line is not a flat
    // sheet. Nothing like a Fleet Battle's levels: all of it stays within easy reach.
    if (this.kind === 'flash_action') {
      const st = this.teamState.get(owner.team?.id);
      if (st) {
        const k = ++st.heightSeq % FLASH_HEIGHTS.length;
        u.z = (u.z || 0) + FLASH_HEIGHTS[k] * (st.index === 0 ? 1 : -1);
      }
    }
    if (this.kind !== 'bf2_fleet_battle') {
      const fl = floorAt(this.world, x, y);
      if (Number.isFinite(fl)) {
        u.z = Math.max(u.z || 0, fl + (u.hitC || 0) - (u.hitZ || 0));
        u.syncObj?.();
      }
      // craft can fly over and under the whole of every ship, however tall
      this.widenZLeash((u.z || 0) + (u.hitZ || 0) + (u.hitC || 0), (u.z || 0) + (u.hitZ || 0) - (u.hitC || 0));
    }
    u.sfStation = { x, y, baseX: x, baseY: y, heading, flankSign, patrolPhase: simRandom() * Math.PI * 2 };
    u.setOrder({ kind: 'idle', face: heading });
    normalizeCapitalStats(u, role, hpScale);
    if (role === 'hangar') {
      // Rear Hangar ship provides close-range spawn-camp deterrence (~620u) without firing into the main battlefield
      const HANGAR_DEF_RANGE = 620;
      if (u.weapon) u.weapon.range = Math.min(u.weapon.range || HANGAR_DEF_RANGE, HANGAR_DEF_RANGE);
      if (u.weapons) for (const g of u.weapons) if (g) g.range = Math.min(g.range || HANGAR_DEF_RANGE, HANGAR_DEF_RANGE);
      if (u.hardpoints) for (const hp of u.hardpoints) if (hp.isWeapon) hp.range = Math.min(hp.range || HANGAR_DEF_RANGE, HANGAR_DEF_RANGE);
      u.maxRange = Math.min(u.maxRange || HANGAR_DEF_RANGE, HANGAR_DEF_RANGE);
      u.attackRange = Math.min(u.attackRange || HANGAR_DEF_RANGE, HANGAR_DEF_RANGE);
    }
    if (role === 'escort' && u.hardpoints) {
      // An escort's guns scatter at least ESCORT_SCATTER at a fighter, so its flak can be flown through.
      for (const hp of u.hardpoints) {
        if (!hp.isWeapon) continue;
        const scatter = new Map(hp.inaccuracy);
        for (const cat of ['FIGHTER', 'BOMBER']) scatter.set(cat, Math.max(scatter.get(cat) || 0, ESCORT_SCATTER));
        hp.inaccuracy = scatter;
      }
    }
    // (its recharge, hardpoints and gun range as its class's, before its missiles are held to their own reach)
    matchShip(u, this.kind === 'deep_strike');
    // Cap long-range artillery missile/torpedo ranges on all large ships (prevents Broadside/Marauder cross-map spam.)
    const MAX_CAP_MISSILE_RANGE = 1050;
    if (u.weapon?.proj && /MISSILE|TORP|ROCKET/i.test(u.weapon.proj.name)) {
      u.weapon.range = Math.min(u.weapon.range || MAX_CAP_MISSILE_RANGE, MAX_CAP_MISSILE_RANGE);
    }
    if (u.weapons) {
      for (const g of u.weapons) {
        if (g?.proj && /MISSILE|TORP|ROCKET/i.test(g.proj.name)) {
          g.range = Math.min(g.range || MAX_CAP_MISSILE_RANGE, MAX_CAP_MISSILE_RANGE);
        }
      }
    }
    if (u.hardpoints) {
      for (const hp of u.hardpoints) {
        if (hp.isWeapon && hp.proj && /MISSILE|TORP|ROCKET/i.test(hp.proj.name)) {
          hp.range = Math.min(hp.range || MAX_CAP_MISSILE_RANGE, MAX_CAP_MISSILE_RANGE);
        }
      }
    }
    if (u.maxRange > MAX_CAP_MISSILE_RANGE && (u.weapon?.proj && /MISSILE|TORP|ROCKET/i.test(u.weapon.proj.name))) {
      u.maxRange = MAX_CAP_MISSILE_RANGE;
      u.attackRange = Math.min(u.attackRange || MAX_CAP_MISSILE_RANGE, MAX_CAP_MISSILE_RANGE);
    }
    if (warpIn) this.jumpIn(u);
    return u;
  },

  // Brings a squadron or ship in out of hyperspace. Squadrons and ships called in together arrive one after another, a
  // fraction of a second apart, and so do the craft of a squadron, as no two jumps are ever quite in step. `now`: a
  // pilot's own squadron, which does not wait and comes in as one, in formation through the tunnel round its pilot;
  // `hold`: seconds everyone waits first.
  jumpIn(e, { now = false, hold = 0 } = {}) {
    const w = this.world;
    w.startHyperspace(e);
    let at = hold;
    if (!now) {
      const from = Math.max(w.time + hold, this.nextJumpAt || 0),
        most = e.isSquad ? JUMP_QUEUE : JUMP_QUEUE_SHIP;
      at = from - w.time;
      if (at - hold > most) at = hold + simRandom() * most;
      else this.nextJumpAt = from + 0.2 + simRandom() * 0.45;
    }
    for (const u of e.isSquad ? e.fighters : [e]) {
      if (u.dead || !u.hyper) continue;
      if (at > 0) u.hyper.holdUntil = w.time + at;
      if (!now) at += 0.07 + simRandom() * 0.2;
    }
    if (e.isSquad) e.hyper += at;
    // (over a planet they fly in: sflandraid.js)
    if (w.sfLand) this.flyInstead(e, now);
  },

  // A point on the map, `pad` inside its edges.
  clearPoint(x, y, heading, pad = 260) {
    const w = this.world;
    return { x: Math.max(w.min.x + pad, Math.min(w.max.x - pad, x)), y: Math.max(w.min.y + pad, Math.min(w.max.y - pad, y)), heading };
  },

  // Fleet Battle lanes of one side: the Flagship holds the centre line; the frigates of every tier come in on lanes
  // either side of it, wide enough that it can jump in between them; the Hangar ship sits behind the line on the outer
  // edge of one frigate lane, and pilots launch from just ahead of its bow.
  fleetLanes(st) {
    const f = st.fleet;
    const flag = this.slotHull(f, 'capital') || { hx: 1000, hy: 500 };
    const frigHy = Math.max(200, ...['frigate', 'cruiser'].map(s => this.slotHull(f, s)?.hy || 0));
    const frigate = Math.max(390, flag.hy + frigHy + HULL_GAP + 60);
    // Where the Flagship's bow will be, so the escorts that come before it screen ahead of it rather than sit in its way.
    const dir = st.index === 0 ? 1 : -1,
      w = this.world;
    const flagX = Math.max(w.min.x + flag.hx + 120, Math.min(w.max.x - flag.hx - 120, st.anchor.x));
    const escHx = this.slotHull(f, 'escortFrigate')?.hx || 120;
    const ahead = (a, b) => (dir > 0 ? Math.max(a, b) : Math.min(a, b));
    const escortX = ahead(st.midAnchor.x + dir * 130, flagX + dir * (flag.hx + HULL_GAP + escHx));
    return { flag, frigate, hangar: frigate + frigHy + HULL_GAP, escortX };
  },

  setupFlashAction() {
    this.phase = 'dogfight';
    this.morale = 0;
    this.attackerTeamIdx = -1;
    // Each side's invincible Hangar ship, far behind its line: it waits in hyperspace through the Hangar, and comes in
    // when the battle goes live, in front of the opening's cameras (sfmode.js beginLiveBattle).
    for (const st of this.teamState.values()) {
      this.spawnHangarShip(st);
      if (st.hangarShip) {
        this.world.startHyperspace(st.hangarShip);
        st.hangarShip.hyper.holdUntil = 1e9;
      }
    }
  },

  // A side's invincible Hangar ship, behind its line on the outer edge of a frigate lane; pilots launch from just
  // ahead of its bow.
  spawnHangarShip(st) {
    const side = st.index === 0 ? -1 : 1,
      dir = -side;
    const lanes = this.fleetLanes(st);
    // the side's carrier: where its pilots launch and re-arm
    const carrier = this.pickFor(st, 'carrier');
    const hangarHy = this.hullOf(carrier)?.hy || 150;
    st.hangarShip = this.spawnCapital(st.owner, carrier, st.stageAnchor.x, st.stageAnchor.y + side * (lanes.hangar + hangarHy), st.anchor.heading, 1.0, 'hangar', false);
    const hs = st.hangarShip;
    // (room for the eight launch places, two deep, clear of its bow)
    if (hs) st.stageAnchor = this.clearPoint(hs.x + dir * ((hs.hitA || 150) + 480), hs.y, st.anchor.heading);
  },

  warpInDefenseTier(defSt, tier) {
    defSt.tier = tier;
    defSt.frigates = defSt.frigates.filter(f => f && !f.dead);
    defSt.escorts = defSt.escorts.filter(e => e && !e.dead);
    const f = defSt.fleet;
    const dir = defSt.index === 0 ? 1 : -1;
    let focusX = defSt.midAnchor.x,
      focusY = defSt.midAnchor.y,
      title = 'REINFORCEMENTS ARRIVING',
      subtitle = '',
      foeTitle = 'ENEMY REINFORCEMENTS',
      them = 'THEM';

    const defFac = this.sideName(defSt).toUpperCase();
    const lanes = this.fleetLanes(defSt);
    if (tier === 1) {
      const a = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'frigate'), defSt.midAnchor.x, defSt.midAnchor.y + lanes.frigate, defSt.anchor.heading, 0.75, 'frigate', true);
      const b = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'frigate'), defSt.midAnchor.x, defSt.midAnchor.y - lanes.frigate, defSt.anchor.heading, 0.75, 'frigate', true);
      const e = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'escortFrigate'), lanes.escortX, defSt.midAnchor.y, defSt.anchor.heading, 0.9, 'escort', true);
      if (a) defSt.frigates.push(a);
      if (b) defSt.frigates.push(b);
      if (e) defSt.escorts.push(e);
      subtitle = `${defFac} LIGHT FRIGATES`;
    } else if (tier === 2) {
      const a = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'cruiser'), defSt.midAnchor.x - dir * 120, defSt.midAnchor.y + lanes.frigate, defSt.anchor.heading, 0.9, 'frigate', true);
      const b = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'cruiser'), defSt.midAnchor.x - dir * 120, defSt.midAnchor.y - lanes.frigate, defSt.anchor.heading, 0.9, 'frigate', true);
      const e = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'escortFrigate'), lanes.escortX - dir * 40, defSt.midAnchor.y, defSt.anchor.heading, 0.9, 'escort', true);
      if (a) defSt.frigates.push(a);
      if (b) defSt.frigates.push(b);
      if (e) defSt.escorts.push(e);
      focusX = defSt.midAnchor.x - dir * 120;
      subtitle = `${defFac} HEAVY FRIGATES`;
    } else if (tier === 3) {
      defSt.flagship = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'capital'), defSt.anchor.x, defSt.anchor.y, defSt.anchor.heading, 1.0, 'flagship', true);
      defSt.flagEscortRespawns = 0;
      // Its escorts screen its bow.
      const fl = defSt.flagship;
      const bow = fl ? fl.x + dir * (this.hullBox(fl).hx + (this.slotHull(f, 'escortFrigate')?.hx || 120) + HULL_GAP) : defSt.anchor.x + dir * 280;
      const spread = Math.max(420, (lanes.flag.hy || 0) * 0.7);
      for (const oy of [-spread, 0, spread]) {
        const e = this.spawnCapital(defSt.owner, this.pickFor(defSt, 'escortFrigate'), bow, (fl ? fl.y : defSt.anchor.y) + oy, defSt.anchor.heading, 0.8, 'escort', true);
        if (e) defSt.escorts.push(e);
      }
      focusX = fl ? fl.x : defSt.anchor.x;
      focusY = fl ? fl.y : defSt.anchor.y;
      title = 'CAPITAL SHIP ARRIVING';
      foeTitle = 'ENEMY CAPITAL SHIP';
      subtitle = `${defFac} FLAGSHIP AND ESCORTS`;
      them = 'IT';
    }

    const dur = tier >= 3 ? 7.5 : 6.5;
    this.protectPilots(dur);
    this.cutsceneTimer = dur;
    // Each side reads it as its own: the defenders' ships to defend, the attackers' to destroy (ui.js picks by teamId).
    this.cutsceneInfo = {
      focusX, focusY, focusZ: 30, heading: defSt.anchor.heading, tier, duration: dur, teamId: defSt.team.id,
      title, subtitle: `${subtitle} · DEFEND ${them}`, foeTitle, foeSubtitle: `${subtitle} · DESTROY ${them}`
    };
    this.world.onEvent('sfCutscene', this.cutsceneInfo);
  },

  // Fighters, pilots' and the AI's alike, fly and fight on through a cutscene. A pilot's squadron cannot be hurt while
  // the cutscene has the controls.
  protectPilots(holdFor) {
    for (const sq of this.world.squads) {
      if (sq.dead || !(sq.player?.human || sq.sfPlayerOwner !== undefined)) continue;
      for (const f of sq.fighters) if (!f.dead) f.spawnProtectUntil = Math.max(f.spawnProtectUntil || 0, this.world.time + holdFor + 1);
    }
  },

  holdFleetFormation() {
    const cx = (this.world.min.x + this.world.max.x) * 0.5;
    const halfSpan = sfFleetSpan(this.world);
    const frigateStop = Math.max(520, halfSpan * 0.36); // Frigates stop ~36% short of center
    const flagshipStop = Math.max(920, halfSpan * 0.62); // Flagships stay deep in home territory (~62% from center)
    for (const st of this.teamState.values()) {
      const sign = st.index === 0 ? -1 : 1;
      const dir = -sign; // +1 for team 0 moving right, -1 for team 1 moving left
      const liveEscorts = st.escorts.filter(e => e && !e.dead && !e.hyper);
      const fleetShips = [st.hangarShip, st.flagship, ...st.capitals, ...st.frigates, ...liveEscorts, st.raider].filter(u => u && !u.dead && !u.hyper);
      for (const u of fleetShips) {
        const home = u.sfStation;
        // (a ship on a course of its own flies it, and a Deep Strike cruiser on one only chooses where to point)
        if (this.kind === 'deep_strike' && u.sfCruiser && u.sfFlight && this.variant === 'capital') this.cruiserFacing(u, this.coursePoint(u.sfFlight.along).heading);
        if (!home || u.sfFlight) continue;
        const heavy = u.sfRole === 'flagship' || u.sfRole === 'capital';
        const rankStop = heavy ? flagshipStop : frigateStop;
        // Frigates & Flagships glacially creep toward their forward stop line once battle is live (never crowding center.).
        if (!this.rules.creeps) {
          // (Deep Strike) A Starbase's cruisers hold their station.
        } else if (this.matchLive && (u.sfRole === 'frigate' || heavy)) {
          const stopX = cx + sign * Math.max(220, rankStop);
          const distToStop = (stopX - home.x) * dir;
          if (distToStop > 12) {
            const step = Math.min(distToStop, 8); // ~4 u/s (called every 2.0s)
            // Split cleanly around any large central obstacle on the frigate's flank (+Y / -Y) while still stopping at stopX.
            // Map obstacles only: ships push each other differently each step, which walked whole lines sideways. Ships
            // were already spaced apart when they came in.
            const nextPos = this.clearOfHazards(home.x + dir * step, home.y, 160, false, u, home.flankSign || 1);
            home.x = (stopX - nextPos.x) * dir < 0 ? stopX : nextPos.x;
            home.y = nextPos.y;
          }
        } else if (this.matchLive && u.sfRole === 'escort') {
          // Corvettes fly smooth, continuous, evenly-spaced elliptical screening orbits (never awkward back-and-forth U-turns.)
          const eIdx = Math.max(0, liveEscorts.indexOf(u));
          const eCount = Math.max(1, liveEscorts.length);
          const orbitCenter =
            (st.flagship && !st.flagship.dead ? st.flagship : null) ||
            st.frigates[eIdx % Math.max(1, st.frigates.length)] ||
            { x: home.baseX ?? home.x, y: home.baseY ?? home.y };
          const ang = this.time * 0.075 + (eIdx * Math.PI * 2) / eCount;
          // The orbit rings the hull it screens, whatever that ship's size.
          const ob = orbitCenter.type ? this.hullBox(orbitCenter) : { hx: 0, hy: 0 };
          const rx = ob.hx + 210 + (eIdx % 2) * 70;
          const ry = ob.hy + 360 + (eIdx % 2) * 90;
          const wantX = orbitCenter.x + Math.cos(ang) * rx;
          const wantY = orbitCenter.y + Math.sin(ang) * ry;
          const nextPos = this.clearOfHazards(wantX, wantY, 130, true, u, home.flankSign || 1);
          home.x = nextPos.x;
          home.y = nextPos.y;
        }
        const drift = Math.hypot(u.x - home.x, u.y - home.y);
        if (drift > 45) {
          u.setOrder({ kind: 'move', x: home.x, y: home.y, attack: false });
        } else {
          const face = this.kind === 'deep_strike' && u.sfCruiser ? this.cruiserFacing(u, home.heading) : home.heading;
          if (!u.order || u.order.kind !== 'idle') u.setOrder({ kind: 'idle', face });
          else if (this.kind === 'deep_strike' && u.order.face !== face) u.order.face = u.tip = face;
        }
      }
    }
  }
};
