// Fleet Battle (BF2): starfighters fight through the middle of a vast fleet engagement. Every capital ship and frigate
// of both sides flies a course of its own through the battle, with its own heading, height and slope, so nothing is in
// a line or in step: each jumps in at one end of its course and out at the other, and the ship that replaces it flies a
// new one (bf2Course). Corvettes dart through the gaps in three dimensions.
//
// Both sides field the same number of each class of ship (FLEET), and a ship is always replaced by one of its class.
// Ships are relieved one at a time, a ship of one side and then one of the same class of the other (bf2Rotate); the
// only other losses are the scripted scenes (bf2Scene): broadside duels, bomber strikes and barrages. The scenes are
// background: nothing announces them and nothing depends on them. Set-piece hulls cannot be destroyed by weapons fire,
// only by a scene. Where the map has room for both, each fleet is led by a command ship. The two lie low in the battle,
// broadside to each other, and never move (bf2CommandLanes). Every course keeps clear of the map's asteroids and
// wreckage (mapBlocks).
// The battle is won on tickets: each side starts with 250 for every 16 squadrons it fields (bf2StartTickets), and loses
// one for each of its starfighters shot down (a human pilot's the same as an AI's), and fifteen for each of its
// focus-fire corvettes, one of which jumps into the fight every half minute or so, the sides in turn.
// Nothing jumps in until the pre-match Hangar timer runs out (see bf2Launch).
// Large maps only (sfmodes.js).
// Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode.

import { simRandom } from './simrandom.js';
import { buildModel, getModelData } from '../model.js';
import { sfMapHidden, sfBackdropDrop } from './sfscenery.js';
import { solidOf } from './collmesh.js';
import { floorAt } from './sffloor.js';
import { coverIn } from './sfordnance.js';
import { setZLeash } from './sfdogfightai.js';
import { setPlayerZLeash } from './sfflight.js';
import { DS_SQUAD_TICKETS } from './sfdeepstrike.js';
import { sfSquadsPerSide } from './sfmodes.js';
import { rollWear } from './sfdamage.js';
import { travelOf } from './sfarrival.js';

export const BF2_TICKETS = 250; // a side's tickets for every BF2_TICKET_SQUADS squadrons it fields
const BF2_TICKET_SQUADS = 16;
export const BF2_CORVETTE_TICKETS = 15;
// How many ships of each class a side has (bf2ClassType gives the ship each class is in a fleet), and what share of its
// courses are laid beside whichever enemy courses are furthest from a fight.
// (a side's dreadnoughts, where its row has them, take some of its flagships' places: bf2FleetLanes; `iconic` courses
// are always the side's best-known capital ship, its row's first: sffactions.js `iconic`)
const FLEET = { flagship: 7, iconic: 6, heavy: 7, frigate: 7, cruiser: 3 };
const MORE = { flagship: 14, iconic: 12, heavy: 14, frigate: 14, cruiser: 6 }; // (with the set-up's `moreShips`)
const SUPPORT = 0.2;
// (a ship replacing one flies a course elsewhere: its middle this far from the old one's, or turned this far from it,
// tried this many times a round; after this long waiting, any new course)
const NEW_COURSE_AWAY = 2500,
  NEW_COURSE_TURN = 0.6,
  NEW_COURSE_TRIES = 3,
  NEW_COURSE_WAIT = 40;
const NO_COMMAND_CAPITALS = 4;
// How far from the middle of the battle (along x) they go, on their side's own side of it.
const NO_COMMAND_OUT = 3000;
// Courses: how far a ship flies along one, how steeply it may climb or dive, how many are tried for each ship, and how
// far from the middle height they are spread.
const COURSE_MIN = 3500;
const COURSE_MAX = 6500;
const COURSE_SLOPE = 0.05;
const COURSE_TRIES = 18;
const COURSE_HEIGHT = 5200;
// Cruising speeds of lane ships (units/s): one speed per lane, so the ships in a lane keep their spacing.
const LANE_SPEED_MIN = 9;
const LANE_SPEED_MAX = 22;
const LANE_TIME = 420; // about how long (s) a ship takes to cruise its lane
const LANE_PACE = 1.08; // capital ships and frigates cruise this much faster than that, to read as moving (not the corvettes)
// Vertical spread of the 4 stacked 3D tiers (a filled 3D cube rather than a tall tower or flat plane).
export const BF2_Z_RANGE = 1150;
const CLEAR_Z = 150; // vertical clearance between tiers
// How much further apart than the least they need two ships' courses are kept (corvettes and gunboats roam, so not theirs).
const COURSE_ROOM = 1.1;
// (a lane ship's trim and its course's slope pitch and roll it up to about 0.11 rad: its ends and sides rise and fall
// this share of its half length and beam, so crossing courses keep that much more height apart, the more the bigger the ships)
const TILT_ROOM = 0.12;
const EDGE = 150; // lanes stop this far inside the map
const JUMP_PATH = 3300; // how far a ship is seen streaking along its course as it jumps in or out (HYPER in sim.js)
// The room a ship that comes in round the pilots leaves a craft beside its way and over or under it, and how far ahead (s)
// their flight is looked at: a pilot's all along the way in, an AI craft's where the ship comes to rest.
const REAR_ROOM = 220,
  REAR_LOOK = [0, 0.8, 1.7, 3.2],
  REAR_GLIDE = 760; // (it slides this far to its place once it has braked)
const VAN = { ships: 4, from: 0.4, every: 0.95 }; // a side's largest ships come first: how many, when the first jump
// starts and the seconds between them (sfshots.js watches the first)
const MAIN_BY = [9.4, 10.2]; // then the rest of the fleet, the last by now (s; the second with command ships to come)
const MAIN_APART = 4500; // two that come one after the other come out at least this far apart, where the fleets allow
const REAR_SHARE = 0.36; // with no command ships, this share of a side's fleet comes when the pilots have control,
const REAR_FROM = 2, // the first this long after the opening (as the pilots come out of their own jumps),
  REAR_EVERY = [0.9, 1.7]; // and each this long after the one before (s, the least and most)
// A Fleet Battle's opening runs on this long after the last ship it watches is out of its jump (sfmode.js).
export const OPENING_AFTER = 1;
const OPENING_COMMAND = 2.6; // each side's command ship comes last of its fleet, this far apart (the first side's first)
const ARRIVE_EVERY = 4; // the least time between two ships jumping in
const DEPART_EVERY = 8; // the least time between two ships jumping out
const FIRST_RELIEF = 75; // no ship is relieved in the battle's first seconds,
const MIN_STAY = 120; // nor in its own,
const MIN_PROGRESS = 0.55; // nor before it is this far down its lane
const SPOOL = 6; // a ship leaving gathers way for this long before it jumps
const FIRST_LOSS = [90, 150]; // when the battle's first ship may be lost (s, the least and most)
const LOSS_EVERY = [60, 110]; // and the time from one loss to the next falling due
const LOSS_BUDGET = { capital: 2, line: 4 }; // ships each side loses in a battle, by kind (LOSS_KIND)
const LOSS_KIND = { flagship: 'capital', iconic: 'capital', dreadnought: 'capital', heavy: 'line', frigate: 'line' };
const SCENE_RETRY = [15, 25]; // after a scene that ends with no loss, the next is tried this much later
const SCENE_AFTER_ESCAPE = [20, 30]; // and after one whose ship got away crippled, at least this much later
const REPLACE_LOST = [30, 75]; // a ship lost in a scene is replaced this long after it goes up
const BREAKUP = 14; // how long a ship lost in a scene takes to break up
const STRIKE_TIME = 90; // a bomber strike that has not got through by now has failed
const STRIKE_RUN = 12; // bomber-seconds at the target's hull a strike needs to get through
const BIG_GUN_RANGE = 3200; // reach of lane ships' heavy guns (they never fire on fighters)
const HULL_FLOOR = 0.15; // weapons fire never takes a set-piece hull below this share
const MAX_CORVETTES = 2; // live focus-fire corvettes per side
const ROAMERS = 2; // corvettes and gunboats per side that dart about the battle
const ROAMER_EVERY = 30; // seconds before a lost roamer is replaced
const ROAMER_TRIES = 90; // places looked at for one to jump in,
const ROAMER_AHEAD = 700; // each with this much clear space ahead of it
const RUN_PICKS = 6; // how many runs a roamer chooses its next from
const EDGE_RUN = 900; // and how far inside the edge of the map they lie
// The longest a lane runs (units), centred on the map: on a huge or massive map the battle stays one battle.
const MAX_LANE = 12000;
const FIELD = 20000; // the widest and longest the fleets' part of the map can be
// Hangar ships sit this far outside the lanes.
const HANGAR_BACK = 1400;
// Command ships: the room they keep from the edge of the map, how far apart their sides are, how high the middles of
// their hulls are (lower where something on the map is in the way), and how much of the length of the longest that fits
// another must have to be picked instead of it.
const COMMAND_ROOM = 1000;
const COMMAND_GAP = 3300;
const COMMAND_Z = -2600;
const COMMAND_SHARE = 0.75;
// With Battle lines (the set-up's `lines`; the fleets beyond the map face each other across a front along y, the first side's
// on the low x side: sfbackdrop.js FRONT) each side's ships fly the way its own line faces, the first side's towards high x,
// give or take at most LINE_TURN, most of them much less, so a side's ships look to have come in from the same way.
const LINE_TURN = Math.PI / 2;
// Room a fighter has to fly under the lowest hull (and over the highest) before its altitude leash pulls it back.
const UNDER_CLEARANCE = 650;

// The map's asteroids and wreckage: more room over and under them than between courses (a ship rolls and pitches a
// little), and anything bigger than this is a backdrop.
const BLOCK_Z = CLEAR_Z + 100;
const BLOCK_MAX = 4000;
// The highest a background planet's top may reach and still be a floor the battle is fought over (mapFloors).
const FLOOR_TOP_MAX = 4000;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const between = (a, b) => a + simRandom() * (b - a);

// The square of the least distance between segments a and b.
const segDist2 = (ax0, ay0, ax1, ay1, bx0, by0, bx1, by1) => {
  const ux = ax1 - ax0,
    uy = ay1 - ay0,
    vx = bx1 - bx0,
    vy = by1 - by0,
    wx = ax0 - bx0,
    wy = ay0 - by0;
  const a = ux * ux + uy * uy,
    b = ux * vx + uy * vy,
    c = vx * vx + vy * vy,
    d = ux * wx + uy * wy,
    e = vx * wx + vy * wy;
  const D = a * c - b * b;
  let sc, sN, sD = D, tc, tN, tD = D;
  if (D < 1e-6) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) { sN = 0; tN = e; tD = c; }
    else if (sN > sD) { sN = sD; tN = e + b; tD = c; }
  }
  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0;
    else if (-d > a) sN = sD;
    else { sN = -d; sD = a; }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0;
    else if (-d + b > a) sN = sD;
    else { sN = -d + b; sD = a; }
  }
  sc = Math.abs(sN) < 1e-6 ? 0 : sN / sD;
  tc = Math.abs(tN) < 1e-6 ? 0 : tN / tD;
  const dx = wx + sc * ux - tc * vx,
    dy = wy + sc * uy - tc * vy;
  return dx * dx + dy * dy;
};

export const bf2Methods = {
  // The solid things on the map that never move, as { x, y, z, r, h }: r across and h up and down from the middle. They
  // are the asteroid fields and wreckage ships can hit, and the rocks that are only scenery, which are not units.
  mapBlocks() {
    if (this.mapBlockList) return this.mapBlockList;
    const list = coverIn(this.world).map(u => {
      const k = this.hullHeight(u),
        r = Math.max(u.hitA || 0, u.hitB || 0) || u.visualRadius || 0;
      // (a field of rocks is a loose cloud: its stragglers stand off its model's box, up and down as well as across)
      return { x: u.x, y: u.y, z: (u.z || 0) + k.z0, r, h: Math.max(k.h, r * 0.7) };
    });
    const sizes = new Map();
    for (const o of this.world.map?.objects || []) {
      const t = o.type;
      if (!t || !o.pos || t.bool('In_Background') || t.bool('Is_Marker') || t.behaviors().has('MARKER') || sfMapHidden(o, this.options)) continue;
      if (!t.bool('Is_Decoration') && t.behaviors().size) continue;
      if (!sizes.has(t)) {
        const data = getModelData(t.str('Space_Model_Name')),
          b = data && buildModel(data, { headless: true }).box;
        const half = b ? Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2 : 0;
        sizes.set(t, half * t.num('Scale_Factor', 1));
      }
      const r = sizes.get(t) * (o.scale || 1);
      if (r > 0 && r < BLOCK_MAX) list.push({ x: o.pos[0], y: o.pos[1], z: o.pos[2] + t.num('Layer_Z_Adjust', 0), r, h: r });
    }
    return (this.mapBlockList = list);
  },

  // The planets and moons of the map's background that lie below the battle, as { x, y, r, w, top }: the ball their
  // surface is part of (r), how far they reach across (w), and the height of their top. Ships keep above them (bf2Course, bf2CommandLanes, bf2Roamer). (One whose top
  // pokes a little above the middle of the battle counts too: the battle is fought over it.)
  mapFloors() {
    if (this.mapFloorList) return this.mapFloorList;
    const list = [];
    const w = this.world,
      pad = 1500;
    const xLo = w.min.x - pad,
      xHi = w.max.x + pad,
      yLo = w.min.y - pad,
      yHi = w.max.y + pad;
    const DEG = Math.PI / 180;
    for (const o of w.map?.objects || []) {
      const t = o.type;
      if (!t || !o.pos || !t.bool('In_Background') || t.bool('Is_Marker') || t.behaviors().has('MARKER') || sfMapHidden(o, this.options)) continue;
      const data = getModelData(t.str('Space_Model_Name')),
        b = data && buildModel(data, { headless: true }).box;
      if (!b || b.isEmpty()) continue;
      const k = t.num('Scale_Factor', 1) * (o.scale || 1),
        ox = o.pos[0],
        oy = o.pos[1],
        oz = o.pos[2] + t.num('Layer_Z_Adjust', 0) - sfBackdropDrop(this.kind, o);
      const rx = (o.rot?.[0] || 0) * DEG,
        ry = (o.rot?.[1] || 0) * DEG,
        rz = (o.rot?.[2] || 0) * DEG;
      if (Math.abs(rx) < 1e-4 && Math.abs(ry) < 1e-4) {
        const top = oz + b.max.z * k,
          bottom = oz + b.min.z * k,
          w = (Math.max(b.max.x - b.min.x, b.max.y - b.min.y) / 2) * k,
          h = top - bottom;
        // (a low-orbit planet's model is only its top, far wider than it is high: its surface is the ball through its
        // top and its rim, far larger than its width, or its rim would be thousands of units below where it is drawn)
        if (bottom < 0 && top < FLOOR_TOP_MAX) list.push({ x: ox, y: oy, r: h > 0 && h < w ? (w * w + h * h) / (2 * h) : w, w, top });
        continue;
      }
      // Tilted background planet/backdrop (Euler ZYX * _modelTurnQ(+90° Z), matching main.js placeScenery):
      // use bone-transformed solidOf(data) vertices over the playable map so tilted edges 50k units off-map don't inflate top.
      const solid = solidOf(data);
      const verts = solid?.T;
      if (!verts?.length) continue;
      const cx = Math.cos(rx), sx = Math.sin(rx),
        cy = Math.cos(ry), sy = Math.sin(ry),
        cz = Math.cos(rz), sz = Math.sin(rz);
      // R = Rz(rz) * Ry(ry) * Rx(rx) * Rz(+90°)
      const r00 = cz * cy, r01 = cz * sy * sx - sz * cx, r02 = cz * sy * cx + sz * sx;
      const r10 = sz * cy, r11 = sz * sy * sx + cz * cx, r12 = sz * sy * cx - cz * sx;
      const r20 = -sy,     r21 = cy * sx,                r22 = cy * cx;
      // Right-multiply by Rz(+90°): (x, y, z) -> (-y, x, z), so col0' = col1, col1' = -col0, col2' = col2
      const m00 = r01 * k, m01 = -r00 * k, m02 = r02 * k;
      const m10 = r11 * k, m11 = -r10 * k, m12 = r12 * k;
      const m20 = r21 * k, m21 = -r20 * k, m22 = r22 * k;
      let minZ = Infinity, topIn = -Infinity, topX = ox, topY = oy;
      let ix0 = Infinity, ix1 = -Infinity, iy0 = Infinity, iy1 = -Infinity;
      for (let i = 0; i < verts.length; i += 3) {
        const lx = verts[i], ly = verts[i + 1], lz = verts[i + 2];
        const wx = ox + m00 * lx + m01 * ly + m02 * lz;
        const wy = oy + m10 * lx + m11 * ly + m12 * lz;
        const wz = oz + m20 * lx + m21 * ly + m22 * lz;
        if (wz < minZ) minZ = wz;
        if (wx >= xLo && wx <= xHi && wy >= yLo && wy <= yHi) {
          if (wz > topIn) {
            topIn = wz;
            topX = wx;
            topY = wy;
          }
          if (wx < ix0) ix0 = wx;
          if (wx > ix1) ix1 = wx;
          if (wy < iy0) iy0 = wy;
          if (wy > iy1) iy1 = wy;
        }
      }
      if (minZ < 0 && topIn > -Infinity && topIn < FLOOR_TOP_MAX) {
        // Center the floor cap at (topX, topY) with generous radius so floorAt's hemisphere never dips below the high edge.
        const r = Math.hypot(ix1 - ix0, iy1 - iy0) * 1.5;
        if (r > 0) list.push({ x: topX, y: topY, r, w: r, top: topIn });
      }
    }
    return (this.mapFloorList = list);
  },

  // Every thing on the map that has a model (planets, moons, stations, rocks, wrecks and the like, in the background or
  // not), as a ball { x, y, z, r } round it: the background battle keeps its ships out of them. (A ball round the middle of
  // the map, as a sky would be, is left out: the battle is inside it.)
  mapSolids() {
    if (this.mapSolidList) return this.mapSolidList;
    const w = this.world,
      mx = (w.min.x + w.max.x) / 2,
      my = (w.min.y + w.max.y) / 2,
      boxes = new Map(),
      list = this.mapBlocks().map(b => ({ x: b.x, y: b.y, z: b.z, r: Math.hypot(b.r, b.h) }));
    for (const o of w.map?.objects || []) {
      const t = o.type;
      if (!t || !o.pos || t.bool('Is_Marker') || t.behaviors().has('MARKER') || sfMapHidden(o, this.options)) continue;
      if (!boxes.has(t)) {
        const data = getModelData(t.str('Space_Model_Name')),
          b = data && buildModel(data, { headless: true }).box;
        boxes.set(t, b && !b.isEmpty() ? b : null);
      }
      const b = boxes.get(t);
      if (!b) continue;
      const k = t.num('Scale_Factor', 1) * (o.scale || 1),
        sx = (b.max.x - b.min.x) / 2,
        sy = (b.max.y - b.min.y) / 2,
        sz = (b.max.z - b.min.z) / 2,
        // (a ball's model fits in a ball as wide as it; anything else in one round its box's corners, however it is turned)
        round = Math.max(sx, sy, sz) < 1.15 * Math.min(sx, sy, sz),
        off = Math.hypot((b.max.x + b.min.x) / 2, (b.max.y + b.min.y) / 2, (b.max.z + b.min.z) / 2),
        r = ((round ? Math.max(sx, sy, sz) : Math.hypot(sx, sy, sz)) + off) * k,
        z = o.pos[2] + t.num('Layer_Z_Adjust', 0);
      if (r > 0 && Math.hypot(o.pos[0] - mx, o.pos[1] - my, z) > r) list.push({ x: o.pos[0], y: o.pos[1], z, r });
    }
    return (this.mapSolidList = list);
  },

  // The highest top of the floors (mapFloors) within `half` of the line from (x0, y0) to (x1, y1), or -Infinity.
  floorAlong(x0, y0, x1, y1, half) {
    const dx = x1 - x0,
      dy = y1 - y0,
      d2 = dx * dx + dy * dy || 1;
    let top = -Infinity;
    for (const f of this.mapFloors()) {
      const k = clamp(((f.x - x0) * dx + (f.y - y0) * dy) / d2, 0, 1),
        need = half + f.w;
      if ((x0 + dx * k - f.x) ** 2 + (y0 + dy * k - f.y) ** 2 < need * need) top = Math.max(top, f.top);
    }
    return top;
  },

  // The things in mapBlocks within `half` of the line from (x0, y0) to (x1, y1), at any height.
  blocksAlong(x0, y0, x1, y1, half) {
    const dx = x1 - x0,
      dy = y1 - y0,
      d2 = dx * dx + dy * dy || 1;
    return this.mapBlocks().filter(b => {
      const k = clamp(((b.x - x0) * dx + (b.y - y0) * dy) / d2, 0, 1),
        need = half + b.r;
      return (x0 + dx * k - b.x) ** 2 + (y0 + dy * k - b.y) ** 2 < need * need;
    });
  },

  setupBf2FleetBattle() {
    this.phase = 'fleet';
    // The ships the battle will lose, in order: each side loses LOSS_BUDGET's ships in an order of its own, and the
    // sides take strict turns, the first chosen at random.
    const first = simRandom() < 0.5 ? 0 : 1,
      orders = [first, 1 - first].map(side => {
        const kinds = Object.entries(LOSS_BUDGET).flatMap(([kind, n]) => Array(n).fill(kind));
        for (let i = kinds.length - 1; i > 0; i--) {
          const j = Math.floor(simRandom() * (i + 1));
          [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
        }
        return kinds.map(kind => ({ side, kind }));
      });
    this.lossPlan = orders[0].flatMap((e, i) => [e, orders[1][i]]);
    this.lossDue = between(...FIRST_LOSS);
    this.storyAt = this.lossDue;
    this.lossSide = first;
    this.planPush();
    this.bf2Tickets = this.bf2StartTickets();
    this.relief = { at: FIRST_RELIEF, side: simRandom() < 0.5 ? 0 : 1, answer: null };
    const sides = [...this.teamState.values()].sort((a, b) => a.index - b.index);
    for (const st of sides) st.tickets = this.bf2Tickets;
    const lanes = this.bf2PlanLanes(sides);
    // Fighters may climb and dive past the fleets, AI and pilots alike: the altitude leash reaches well beyond the
    // highest and lowest hull there can be, so there is always room to fly under (or over) any ship.
    const reach = Math.max(BF2_Z_RANGE + 420, ...lanes.map(l => Math.abs(l.z + l.z0) + l.hz));
    this.bf2Reach = reach;
    this.bf2Clearance = reach + UNDER_CLEARANCE;
    this.bf2Leash();
    for (const st of sides) {
      st.lanes = lanes.filter(l => l.st === st);
      st.stageAnchor = this.bf2StageAnchor(st, lanes);
    }
  },

  // How high and low starfighters may fly. (A joined pilot's page sets it from what the host worked out: sfnet.js.)
  bf2Leash() {
    if (!(this.bf2Clearance > 0)) return;
    setZLeash(this.bf2Clearance);
    setPlayerZLeash(this.bf2Clearance + 50);
  },

  // The battle goes live (the pre-match timer has run out): the fleets jump in, every ship to its place in its lane.
  bf2Launch() {
    if (this.bf2Launched) return;
    this.bf2Launched = true;
    const sides = [...this.teamState.values()];
    // Ships arrive one at a time, both sides at the same rate. A side's largest come first, then the rest of its fleet at
    // gaps that get shorter, and two in a row are never close together. The command ships come last, one side's and then
    // the other's, so the opening can watch both (sfshots.js). With no command ships, the end of each fleet comes in round
    // its pilots when they have control (bf2OpeningPoint).
    const now = this.world.time,
      commands = [],
      van = [],
      main = [],
      rear = [];
    for (const st of sides) {
      // In the first part of its course, so every ship has most of it ahead.
      const ships = st.lanes.map(lane => {
        const dist = lane.slots[0].hull.hx + lane.travel * 0.4 * simRandom();
        return { st, lane, slot: lane.slots[0], dist, x: lane.startX + lane.dx * dist, y: lane.startY + lane.dy * dist };
      });
      ships.sort((a, b) => b.slot.hull.hx - a.slot.hull.hx || a.lane.seq - b.lane.seq || a.dist - b.dist);
      const cmd = q => q.slot.cls === 'command',
        line = ships.filter(q => !cmd(q));
      commands.push(...ships.filter(cmd));
      van.push(line.splice(0, VAN.ships));
      // (its next largest leads the ships that come round the pilots; the rest of them are any of the others)
      const late = [];
      const n = ships.some(cmd) ? 0 : Math.round((line.length + VAN.ships) * REAR_SHARE);
      while (late.length < n && line.length) late.push(...line.splice(late.length ? Math.floor(simRandom() * line.length) : 0, 1));
      rear.push(late);
      main.push(line);
    }
    let end = now;
    const launch = (q, at) => {
      const u = this.bf2LaneShip(q.st, q.lane, q.slot, q.dist);
      if (!u?.hyper) return null;
      u.hyper.holdUntil = at;
      return u;
    };
    const intro = (q, at) => {
      const u = launch(q, at);
      if (u) end = Math.max(end, at + travelOf(u).done);
      return u;
    };
    // The sides take turns at coming in first (and at being made first), so neither has a head start.
    const first = simRandom() < 0.5 ? 0 : 1,
      turns = k => ((k + first) % 2 ? [1, 0] : [0, 1]);
    for (let k = 0; k < VAN.ships; k++) turns(k).forEach((s, i) => van[s]?.[k] && intro(van[s][k], now + VAN.from + (k + (i ? between(0.3, 0.6) : 0)) * VAN.every));
    const from = VAN.from + VAN.ships * VAN.every,
      by = MAIN_BY[commands.length ? 1 : 0],
      count = Math.max(...main.map(l => l.length), 1);
    let last = [];
    for (let k = 0; k < count; k++)
      for (const [i0, s] of turns(k).entries()) {
        const l = main[s];
        if (!l?.length) continue;
        const room = q => Math.min(Infinity, ...last.map(p => Math.hypot(p.x - q.x, p.y - q.y)));
        let i = Math.floor(simRandom() * l.length);
        if (room(l[i]) < MAIN_APART) for (let j = 0; j < l.length; j++) if (room(l[j]) > room(l[i])) i = j;
        const [q] = l.splice(i, 1);
        last = [...last, q].slice(-3);
        intro(q, now + from + (by - from) * Math.min(1, (k + between(0, 0.35) + i0 * 0.5) / count) ** 0.8);
      }
    this.bf2CommandIds = commands.map((q, k) => {
      const u = intro(q, now + by + 1 + k * OPENING_COMMAND);
      return u ? u.id : -1;
    });
    // (when the last of them is out of its jump: the opening lasts until a little after, sfmode.js)
    this.bf2ArrivedBy = end;
    const live = end + OPENING_AFTER;
    const at = rear.map((l, s) => live + REAR_FROM + (s === first ? 0 : 0.5));
    for (const st of sides) st.rear = [];
    for (let k = 0; k < Math.max(...rear.map(l => l.length)); k++)
      for (const s of turns(k)) {
        if (!rear[s]?.[k]) continue;
        const u = launch(rear[s][k], at[s]);
        if (u) sides[s].rear.push(u);
        at[s] += between(...REAR_EVERY);
      }
    for (const st of sides) {
      // The side's roaming corvettes, each on its own somewhere in the 3D cube (never in pairs: user 2026-12-09), picked
      // from its nimble corvettes (sffleet.js corvetteJobs).
      for (let i = 0; i < ROAMERS; i++) this.bf2Roamer(st, this.pickFor(st, 'corvette'));
    }
  },

  // Where pilot `k` of a side comes in with the battle: beside the way one of its own ships is about to come, a little
  // behind where that will come out and turned the way it goes, so it drops in ahead of them as they start to fly; with none
  // to come, by the largest it has nearby. Another of its ships for each pilot. `k` counts the tries too.
  bf2OpeningPoint(st, pilot, k) {
    const all = (st.rear?.length ? st.rear : st.lanes.flatMap(l => l.ships)).filter(u => u && !u.dead),
      u = all[(pilot + Math.floor(k / 4)) % Math.max(1, all.length)];
    if (!u) return null;
    // (alongside its way and never across it, so a pilot who flies straight on is always clear of it)
    const x = u.hyper ? u.hyper.tx : u.x,
      y = u.hyper ? u.hyper.ty : u.y,
      a = u.hitA || 400,
      side = simRandom() < 0.5 ? 1 : -1,
      off = (u.hitB || 200) + between(550, 900),
      back = a + between(500, 1100),
      c = Math.cos(u.heading),
      s = Math.sin(u.heading),
      w = this.world,
      p = { x: x - c * back - s * side * off, y: y - s * back + c * side * off },
      hull = { hx: 60, hy: 60, hz: 40, z0: 0 },
      z = (u.z || 0) + between(-250, 350),
      heading = u.heading;
    if (p.x < w.min.x + 400 || p.x > w.max.x - 400 || p.y < w.min.y + 400 || p.y > w.max.y - 400) return null;
    return this.bf2PathClear(p.x, p.y, z, hull, heading, 0, 2500, 120, 100) ? { ...p, z, heading } : null;
  },

  // The ships still to come in round the pilots: one whose turn has come waits while a craft is in its way.
  bf2RearGuard() {
    const now = this.world.time;
    for (const st of this.teamState.values()) {
      if (!st.rear?.length) continue;
      st.rear = st.rear.filter(u => !u.dead && u.hyper && !u.hyper.out && u.hyper.f <= 0);
      for (const u of st.rear) if (u.hyper.holdUntil < now + 0.1 && !this.bf2WayIn(u)) u.hyper.holdUntil = now + 0.4;
    }
  },

  // Whether no craft is, or is about to be, where ship `u` will come in.
  bf2WayIn(u) {
    const H = u.hyper,
      c = Math.cos(H.h),
      s = Math.sin(H.h),
      a = (u.hitA || 400) + REAR_ROOM,
      b = (u.hitB || 200) + REAR_ROOM,
      h = this.hullHeight(u);
    for (const f of this.world.units) {
      if (!f.isFighter || f.dead || f.hyper?.out) continue;
      const x = (f.hyper ? f.hyper.tx : f.x) - H.tx,
        y = (f.hyper ? f.hyper.ty : f.y) - H.ty,
        z = (f.z || 0) - (u.z || 0) - h.z0,
        v = f.speed || 0,
        flat = v * Math.cos(f.pitch || 0),
        back = f.player?.human ? JUMP_PATH : REAR_GLIDE;
      for (const t of REAR_LOOK) {
        const dx = x + Math.cos(f.heading) * flat * t,
          dy = y + Math.sin(f.heading) * flat * t,
          along = dx * c + dy * s;
        if (along < a && along > -a - back && Math.abs(dy * c - dx * s) < b && Math.abs(z + Math.sin(f.pitch || 0) * v * t) < h.h + REAR_ROOM) return false;
      }
    }
    return true;
  },

  // The hull of a lane ship type: half length (along its lane), half width, half height and the height of its middle.
  bf2Hull(typeName) {
    const h = this.hullOf(typeName);
    return h ? { hx: h.hx, hy: h.hy, hz: h.hz || h.hy * 0.4, z0: h.z0 || 0 } : null;
  },

  // The ship a class is in a fleet: a pick from the class's slot (sffactions.js), made once for each lane. Every class
  // is in every fleet, so the two sides always match. The battle line's smallest class is a corvette that holds its course (sffleet.js lineCorvette).
  // (a side's capped ships count against what it already fields: bf2FleetLanes keeps the count)
  bf2ClassType(st, cls) {
    const f = st.fleet;
    if (cls === 'cruiser') return this.lineCorvette(f) || f.convoy;
    if (cls === 'iconic') return f.iconic;
    const taken = this.bf2Taken?.get(st) || null;
    const type = this.pickFor(st, { flagship: 'capital', dreadnought: 'dreadnought', heavy: f.ships.heavy ? 'heavy' : 'cruiser', frigate: 'frigate' }[cls], taken);
    if (taken && type) taken.set(type, (taken.get(type) || 0) + 1);
    return type;
  },

  // What planning a course needs to know of the ship that flies it.
  bf2CourseSpec(st, cls, type = this.bf2ClassType(st, cls)) {
    const hull = this.bf2Hull(type);
    return hull && { st, cls, slots: [{ cls, type, hull, ship: null, openAt: 0 }], half: hull.hy, len: 2 * hull.hx };
  },

  // The part of the map the fleets fight over: all of it but its edges, and no wider or longer than FIELD.
  bf2Field() {
    const w = this.world;
    return {
      cx: (w.min.x + w.max.x) / 2,
      cy: (w.min.y + w.max.y) / 2,
      spanX: Math.min(FIELD, Math.max(4000, w.max.x - w.min.x - 2 * EDGE)),
      spanY: Math.min(FIELD, Math.max(4000, w.max.y - w.min.y - 2 * EDGE))
    };
  },

  // A course for the ship of `spec`, clear of every course in `others` and of the map (its jumps too), or null. Several are tried, anywhere in the
  // battle (near `at` when given) and at any heading, each at the clear height nearest the one wanted; the one kept is
  // least like its neighbours, whichever way they fly, has an enemy course close by, and is nearest its wanted height.
  bf2Course(spec, others, { at = null, z = null, top = Infinity } = {}) {
    const { cx, cy, spanX, spanY } = this.bf2Area;
    const hull = spec.slots[0].hull;
    let best = null;
    const facing = this.bf2LineFacing(spec.st);
    for (let i = 0; i < COURSE_TRIES; i++) {
      const angle = facing === null ? (simRandom() * 2 - 1) * Math.PI : facing + LINE_TURN * (simRandom() + simRandom() - 1);
      const dx = Math.cos(angle),
        dy = Math.sin(angle),
        ax = Math.abs(dx),
        ay = Math.abs(dy);
      const room = Math.min(
        ax > 1e-4 ? (spanX - 2 * spec.half * ay) / ax : Infinity,
        ay > 1e-4 ? (spanY - 2 * spec.half * ax) / ay : Infinity
      );
      const length = Math.min(room, spec.len + between(COURSE_MIN, COURSE_MAX));
      if (length < spec.len + COURSE_MIN * 0.4) continue;
      // Where its middle can be with the whole of it inside the field.
      const offX = Math.max(0, spanX / 2 - (length / 2) * ax - spec.half * ay),
        offY = Math.max(0, spanY / 2 - (length / 2) * ay - spec.half * ax);
      const x = cx + (at ? clamp(at.x + (simRandom() - 0.5) * 2200 - cx, -offX, offX) : (simRandom() * 2 - 1) * offX),
        y = cy + (at ? clamp(at.y + (simRandom() - 0.5) * 2200 - cy, -offY, offY) : (simRandom() * 2 - 1) * offY);
      const rise = (simRandom() * 2 - 1) * COURSE_SLOPE * length;
      const c = {
        angle, dx, dy, x, y, length, rise,
        travel: length - spec.len,
        hz: hull.hz + Math.abs(rise) / 2,
        z0: hull.z0,
        startX: x - (dx * length) / 2,
        startY: y - (dy * length) / 2,
        endX: x + (dx * length) / 2,
        endY: y + (dy * length) / 2
      };
      // The heights the courses that cross it take up, and the clear height nearest the one wanted.
      const wish = (z ?? (simRandom() * 2 - 1) * COURSE_HEIGHT) - hull.z0;
      const taken = [];
      for (const o of others) {
        const need = (spec.half + o.half + 200) * COURSE_ROOM;
        if (segDist2(c.startX, c.startY, c.endX, c.endY, o.startX, o.startY, o.endX, o.endY) >= need * need) continue;
        const mid = o.z + o.z0 - hull.z0,
          h = (c.hz + o.hz + CLEAR_Z) * COURSE_ROOM + TILT_ROOM * ((spec.len + (o.len || 0)) / 2 + spec.half + o.half);
        taken.push([mid - h, mid + h]);
      }
      const jx = dx * JUMP_PATH,
        jy = dy * JUMP_PATH;
      for (const b of this.blocksAlong(c.startX - jx, c.startY - jy, c.endX + jx, c.endY + jy, spec.half + 100)) {
        const h = c.hz + b.h + BLOCK_Z;
        taken.push([b.z - hull.z0 - h, b.z - hull.z0 + h]);
      }
      // (and nothing below a planet or moon under it, nor, to keep clear of one, above the top of the battle)
      const floor = this.floorAlong(c.startX - jx, c.startY - jy, c.endX + jx, c.endY + jy, spec.half + 100);
      if (floor > -Infinity) taken.push([-Infinity, floor - hull.z0 + c.hz + BLOCK_Z]);
      const ok = v =>
        Number.isFinite(v) &&
        Math.abs(v + hull.z0) + c.hz <= top &&
        (floor === -Infinity || v + hull.z0 + c.hz <= COURSE_HEIGHT + CLEAR_Z) &&
        taken.every(([lo, hi]) => v <= lo || v >= hi);
      const heights = [wish, ...taken.flat()].filter(ok).sort((p, q) => Math.abs(p - wish) - Math.abs(q - wish));
      if (!heights.length) continue;
      c.z = heights[0];
      let alike = 0,
        foe = Infinity;
      for (const o of others) {
        const near = 1 / (1 + ((o.x - x) ** 2 + (o.y - y) ** 2 + (o.z - c.z) ** 2) / (3500 * 3500));
        const same = Math.cos(o.angle - angle);
        alike += near * (same > 0 ? 1 : 0.5) * same ** 8;
        if (o.st !== spec.st) foe = Math.min(foe, this.bf2CourseGap(c, o));
      }
      // Never one behind another on the same heading.
      const line = others.some(o => {
        if (Math.cos(o.angle - angle) < 0.9 || Math.abs(o.z - c.z) > 700) return false;
        return Math.abs((o.x - x) * dy - (o.y - y) * dx) < 900 && Math.abs((o.x - x) * dx + (o.y - y) * dy) < 9000;
      });
      const cost = 2 * alike + (line ? 6 : 0) + (foe < Infinity ? Math.max(0, foe - 1500) / 1000 : 0) + Math.abs(c.z - wish) / 1500;
      if (!best || cost < best.cost) best = { ...c, cost };
    }
    if (best) best.speed = clamp((best.travel / LANE_TIME) * between(0.8, 1.2), LANE_SPEED_MIN, LANE_SPEED_MAX) * (spec.cls === 'cruiser' ? 1 : LANE_PACE);
    return best;
  },

  // The way side `st`'s line faces with Battle lines (radians), or null without them.
  bf2LineFacing(st) {
    return this.options?.lines ? (st.index === 0 ? 0 : Math.PI) : null;
  },

  // About how far apart two courses are.
  bf2CourseGap(l, o) {
    let sum = 0;
    for (const k of [0.2, 0.5, 0.8]) {
      const px = l.startX + (l.endX - l.startX) * k,
        py = l.startY + (l.endY - l.startY) * k;
      const along = clamp((px - o.startX) * o.dx + (py - o.startY) * o.dy, 0, o.length);
      sum += Math.hypot(px - o.startX - o.dx * along, py - o.startY - o.dy * along, l.z + l.z0 - o.z - o.z0);
    }
    return sum / 3;
  },

  // The height a ship of this course flies at `along` it.
  bf2CourseZ(lane, along) {
    return lane.z + lane.rise * (clamp(along / lane.length, 0, 1) - 0.5);
  },

  // Every ship's course (`lane`): the command ships' first, then the fleets', the two sides in turn and the biggest ships
  // first, at heights spread evenly from the bottom of the battle to the top and dealt out at random.
  bf2PlanLanes(sides) {
    this.bf2Area = this.bf2Field();
    // The command ships come only where every other ship still has a course.
    const command = this.bf2CommandLanes(sides);
    const lanes = this.bf2FleetLanes(sides, command);
    if (!command.length || lanes.length === command.length + this.bf2Dealt) return lanes;
    const without = this.bf2FleetLanes(sides, []);
    return without.length > lanes.length - command.length ? without : lanes;
  },

  // How many ships of each class a side has: with no command ships (the set-up's `noCommand`), NO_COMMAND_CAPITALS more
  // capital ships each, in the room theirs would take.
  bf2Classes() {
    const base = this.options?.moreShips ? MORE : FLEET;
    return this.options?.noCommand ? { ...base, flagship: base.flagship + NO_COMMAND_CAPITALS } : base;
  },

  // The fleets' courses, clear of the command ships' places in `command`, and those.
  bf2FleetLanes(sides, command) {
    const lanes = [...command];
    const deal = [],
      base = this.bf2Classes();
    // Each side's dreadnoughts (its row's `dreadnoughts`, rolled) take its first capitals' places; with the set-up's
    // `noDread`, two capital ships come for each instead.
    this.bf2Taken = new Map(sides.map(st => [st, new Map()]));
    const rolled = new Map(
      sides.map(st => {
        const [lo, hi] = st.fleet.dreadnoughts || [0, 0];
        // (rolled only where there is a choice, so a fleet without one plans as it always has)
        return [st, Math.min(base.flagship - 1, hi > lo ? lo + Math.floor(simRandom() * (hi - lo + 1)) : lo)];
      })
    );
    const noDread = !!this.options?.noDread,
      dreads = new Map(sides.map(st => [st, noDread ? 0 : rolled.get(st)])),
      extra = new Map(sides.map(st => [st, noDread ? rolled.get(st) : 0])),
      most = Math.max(0, ...extra.values()),
      classes = { ...base, flagship: base.flagship + most };
    for (const [cls, n] of Object.entries(classes)) for (let k = 0; k < n; k++) deal.push(cls);
    const rank = deal.map((cls, i) => deal.slice(0, i).filter(c => c === cls).length);
    // (a side with fewer added capitals than the most has fewer courses: the last of its flagships' are skipped)
    const skip = (st, cls, i) => cls === 'flagship' && rank[i] >= base.flagship + extra.get(st);
    this.bf2Dealt = sides.reduce((n, st) => n + deal.filter((cls, i) => !skip(st, cls, i)).length, 0);
    const filler = (cls, i) => !!this.options?.noCommand && cls === 'flagship' && rank[i] < NO_COMMAND_CAPITALS;
    const total = deal.length * sides.length;
    const heights = Array.from({ length: total }, (_, i) => (((i + simRandom()) / total) * 2 - 1) * COURSE_HEIGHT);
    for (let i = total - 1; i > 0; i--) {
      const k = Math.floor(simRandom() * (i + 1));
      [heights[i], heights[k]] = [heights[k], heights[i]];
    }
    const add = (spec, opts) => {
      const c = this.bf2Course(spec, lanes, opts) || this.bf2Course(spec, lanes);
      if (c) lanes.push({ ...spec, ...c, seq: lanes.length, ships: [] });
    };
    // The last of the ships of each side, a SUPPORT share of them (dealt from all its classes) go where an enemy has nobody to fight.
    const support = new Set(),
      helps = Math.round(deal.length * SUPPORT);
    for (let k = 0; k < helps; k++) support.add(deal.length - 1 - Math.floor((k * deal.length) / helps));
    const run = helpers =>
      deal.forEach((cls, i) => {
        if (support.has(i) !== helpers) return;
        for (const st of sides) {
          if (skip(st, cls, i)) continue;
          const spec = this.bf2CourseSpec(st, cls === 'flagship' && rank[i] < dreads.get(st) ? 'dreadnought' : cls);
          if (!spec) continue;
          const z = heights.pop();
          const alone = l => Math.min(...lanes.filter(o => o.st !== l.st).map(o => this.bf2CourseGap(l, o)));
          const mark = helpers && lanes.filter(l => l.st !== st && !l.helped).sort((p, q) => alone(q) - alone(p) || p.seq - q.seq)[0];
          // (with no command ships, the capitals added for them take their place: low in the battle, each side's on
          // its own side of the middle, where its command ship would lie)
          if (!helpers && filler(cls, i)) {
            const side = st.index === 0 ? -1 : 1;
            add(spec, { at: { x: this.bf2Area.cx + side * NO_COMMAND_OUT, y: this.bf2Area.cy }, z: COMMAND_Z + between(-600, 600) });
          } else if (mark) {
            mark.helped = true;
            add(spec, { at: mark, z: mark.z + mark.z0 + (simRandom() < 0.5 ? -1 : 1) * (mark.hz + spec.slots[0].hull.hz + between(200, 800)) });
          } else add(spec, { z });
        }
      });
    run(false);
    run(true);
    return lanes;
  },

  // The command ships, at their real sizes, where the map has room for one of each side's (the Executor is 19 km long:
  // only a Massive map has). Each side has one of its longest that fit, on its own side of the battle. The two lie
  // across from each other, broadside on and level, low in the battle: most of the fleets fight above them, and some
  // below. They never move, leave or are lost before the battle ends.
  bf2CommandLanes(sides) {
    const w = this.world,
      { cx, cy } = this.bf2Area;
    if (this.options?.noCommand || sides.length < 2 || sides[0].fleet.identity === sides[1].fleet.identity) return [];
    // Each may take half the width there is, less the gap between them, and all of the length.
    const roomX = (w.max.x - w.min.x - 2 * (EDGE + COMMAND_ROOM) - COMMAND_GAP) / 2,
      roomY = w.max.y - w.min.y - 2 * (EDGE + COMMAND_ROOM);
    const specs = sides.map(st => {
      if (!st.fleet.command) return null;
      // (a dreadnought leads where none of them fits, unless the set-up has none)
      const all = [...st.fleet.ships.command, ...((!this.options?.noDread && st.fleet.ships.dreadnought) || [])]
        .map(e => this.bf2CourseSpec(st, 'command', Array.isArray(e) ? e[0] : e))
        .filter(q => q && q.len <= roomY && 2 * q.half <= roomX);
      const top = Math.max(...all.map(q => q.len));
      const best = all.filter(q => q.len >= top * COMMAND_SHARE);
      return best[Math.floor(simRandom() * best.length)];
    });
    if (specs.some(q => !q)) return [];
    // (with Battle lines, side by side facing their lines' ways where the map has the room; else as without them)
    const lined = this.options?.lines ? this.bf2CommandLines(specs) : [];
    if (lined.length) return lined;
    const widths = specs.map(q => 2 * q.half);
    const left = cx - (widths[0] + COMMAND_GAP + widths[1]) / 2;
    const xs = [left + widths[0] / 2, left + widths[0] + COMMAND_GAP + widths[1] / 2];
    // Under everything on the map above or beside them.
    let mid = COMMAND_Z;
    specs.forEach((q, i) => {
      const { hx, hz } = q.slots[0].hull;
      for (const b of this.blocksAlong(xs[i], cy - hx, xs[i], cy + hx, q.half + 100)) mid = Math.min(mid, b.z - b.h - BLOCK_Z - hz);
      // (but above a planet or moon under them)
      mid = Math.max(mid, this.floorAlong(xs[i], cy - hx, xs[i], cy + hx, q.half + 100) + BLOCK_Z + hz);
    });
    const turn = simRandom() < 0.5 ? 1 : -1;
    const apart = xs[1] - xs[0];
    return specs.map((spec, i) => {
      const hull = spec.slots[0].hull,
        angle = ((i === 0 ? turn : -turn) * Math.PI) / 2,
        dx = Math.cos(angle),
        dy = Math.sin(angle),
        x = xs[i];
      return {
        ...spec, angle, dx, dy, x, y: cy, z: mid - hull.z0, seq: i, length: spec.len, rise: 0, travel: 0, hz: hull.hz, z0: hull.z0,
        startX: x - dx * hull.hx, startY: cy - dy * hull.hx, endX: x + dx * hull.hx, endY: cy + dy * hull.hx,
        speed: 0, ships: [], command: true, helped: true, reach: apart * 1.1
      };
    });
  },

  // The command ships with Battle lines: side by side across the middle of the battle, each facing the way its own line
  // does (so they lie broadside on, bow to the other's stern), the first side's on the low y side or the high one at random.
  // Each takes half the length there is, less the gap between them, and all of the width.
  bf2CommandLines(specs) {
    const w = this.world,
      { cx, cy } = this.bf2Area,
      roomX = w.max.x - w.min.x - 2 * (EDGE + COMMAND_ROOM),
      roomY = (w.max.y - w.min.y - 2 * (EDGE + COMMAND_ROOM) - COMMAND_GAP) / 2;
    if (specs.some(q => q.len > roomX || 2 * q.half > roomY)) return [];
    const widths = specs.map(q => 2 * q.half),
      first = simRandom() < 0.5 ? 1 : -1,
      ys = [cy - (first * (widths[1] + COMMAND_GAP)) / 2, cy + (first * (widths[0] + COMMAND_GAP)) / 2];
    let mid = COMMAND_Z;
    specs.forEach((q, i) => {
      const { hx, hz } = q.slots[0].hull;
      for (const b of this.blocksAlong(cx - hx, ys[i], cx + hx, ys[i], q.half + 100)) mid = Math.min(mid, b.z - b.h - BLOCK_Z - hz);
      mid = Math.max(mid, this.floorAlong(cx - hx, ys[i], cx + hx, ys[i], q.half + 100) + BLOCK_Z + hz);
    });
    const apart = Math.abs(ys[1] - ys[0]);
    return specs.map((spec, i) => {
      const hull = spec.slots[0].hull,
        angle = this.bf2LineFacing(spec.st),
        dx = Math.cos(angle),
        dy = Math.sin(angle),
        y = ys[i];
      return {
        ...spec, angle, dx, dy, x: cx, y, z: mid - hull.z0, seq: i, length: spec.len, rise: 0, travel: 0, hz: hull.hz, z0: hull.z0,
        startX: cx - dx * hull.hx, startY: y - dy * hull.hx, endX: cx + dx * hull.hx, endY: y + dy * hull.hx,
        speed: 0, ships: [], command: true, helped: true, reach: apart * 1.1
      };
    });
  },

  // The middle of a side's rear, beyond the lanes: where its Hangar's camera looks from. Squadrons jump in anywhere
  // (bf2LaunchPoint), and the mode has no Hangar ships.
  bf2StageAnchor(st, lanes) {
    const w = this.world,
      out = st.index === 0 ? -1 : 1,
      cx = (w.min.x + w.max.x) / 2;
    const outer = lanes.length ? Math.max(...lanes.map(l => Math.max((l.startX - cx) * out, (l.endX - cx) * out) + l.half)) : 0;
    return this.clearPoint(cx + out * (outer + HANGAR_BACK), (w.min.y + w.max.y) / 2, st.anchor.heading, EDGE + 300);
  },

  // The ship of `slot`, jumping in at distance `dist` along its 360° lane to cruise for the far end.
  bf2LaneShip(st, lane, slot, dist) {
    const role = slot.cls === 'frigate' || slot.cls === 'cruiser' ? 'frigate' : 'capital';
    const x = lane.startX + lane.dx * dist,
      y = lane.startY + lane.dy * dist;
    const u = this.spawnCapital(st.owner, slot.type, x, y, lane.angle, 1.0, role, true, { exact: true });
    if (!u) return null;
    slot.ship = u;
    u.sfSlot = slot;
    u.sfSince = this.time;
    u.sfWear = rollWear(simRandom, this.time < FIRST_RELIEF);
    u.sfSetPiece = true;
    u.sfHullFloor = HULL_FLOOR;
    u.sfNoHp = true;
    // Strip tractor/proton/superlaser/laser-defense beam abilities on Fleet Battle set-piece ships so ISDs don't clip beams through other ships.
    // Their passive abilities and auras go too.
    const stripped = a => !['TRACTOR_BEAM', 'ENERGY_WEAPON', 'LEECH_SHIELDS', 'SUPER_LASER', 'LASER_DEFENSE'].includes(a.def?.kind);
    if (u.abilities?.length) u.abilities = u.abilities.filter(stripped);
    if (u.passives?.length) u.passives = [];
    if (u.abilities) u.tickedAbilities = u.abilities;
    // Set-piece capitals/frigates in Fleet Battle fire 20% slower so the battlefield stays readable and fair.
    // (a command ship's heavy guns reach the other's)
    const reach = Math.max(BIG_GUN_RANGE, lane.reach || 0);
    if (u.hardpoints) {
      for (const hp of u.hardpoints) {
        if (hp.isWeapon) {
          if (hp.rechargeMin > 0) hp.rechargeMin *= 1.25;
          if (hp.rechargeMax > 0) hp.rechargeMax *= 1.25;
          const name = String(hp.proj?.name || '');
          if (/TURBO|ION|HEAVY/i.test(name) && !/MISSILE|TORP|ROCKET/i.test(name)) hp.range = Math.max(hp.range || 0, reach);
        }
      }
    }
    if (u.weapon) {
      if (u.weapon.rechargeMin > 0) u.weapon.rechargeMin *= 1.25;
      if (u.weapon.rechargeMax > 0) u.weapon.rechargeMax *= 1.25;
    }
    if (u.weapons) {
      for (const g of u.weapons) {
        if (!g) continue;
        if (g.rechargeMin > 0) g.rechargeMin *= 1.25;
        if (g.rechargeMax > 0) g.rechargeMax *= 1.25;
      }
    }
    u.maxRange = Math.max(u.maxRange || 0, reach);
    u.attackRange = Math.max(u.attackRange || 0, reach);
    u.sfLane = lane;
    u.z = this.bf2CourseZ(lane, dist);
    u.maxSpeed = lane.speed;
    u.accel = Math.max(u.accel || 0, lane.speed);
    // Subtle permanent 3D attitude trim (±6° roll, ±3.5° pitch) so the 5-tier cube reads like true 3D space, not a flat tabletop.
    const trimRoll = slot.cls === 'command' ? 0 : (simRandom() - 0.5) * 0.22;
    const trimPitch = slot.cls === 'command' ? 0 : (simRandom() - 0.5) * 0.12 + Math.atan2(lane.rise, lane.length);
    u.roll = trimRoll;
    u.pitch = trimPitch;
    u.sfFlight = { x: lane.endX, y: lane.endY, speed: lane.speed, lane: true, still: !!lane.command, trimRoll, trimPitch };
    u.syncObj?.();
    lane.ships.push(u);
    (role === 'capital' ? st.capitals : st.frigates).push(u);
    return u;
  },

  // True when a ship of hull { hx, hy, hz, z0 } at (x, y, z) facing `angle` is clear of all live ships in 3D.
  bf2SpotClear(x, y, z, hull, padXY = 140, padZ = 100, angle = 0) {
    return !hull || this.bf2PathClear(x, y, z, hull, angle, 0, 0, padXY, padZ);
  },

  // True when the space that hull sweeps from `back` behind (x, y, z) to `ahead` of it along `angle` is clear of every
  // live ship but `ignore` (one still in its jump counts where it will arrive). Ships are boxes turned to their
  // headings: an upright box round a long ship on a slant is several times its size, and made good places look taken.
  bf2PathClear(x, y, z, hull, angle, back, ahead, padXY = 140, padZ = 100, ignore = null) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const mid = (ahead - back) / 2,
      px = x + c * mid,
      py = y + s * mid,
      hx = hull.hx + (ahead + back) / 2 + padXY,
      hy = hull.hy + padXY;
    for (const o of this.world.units) {
      if (o === ignore || o.dead || o.isFighter || o.isSquad || o.isPad) continue;
      const oh = this.hullHeight(o);
      if (Math.abs(z + (hull.z0 || 0) - (o.z || 0) - oh.z0) >= hull.hz + oh.h + padZ) continue;
      const A = o.hitA || o.visualRadius || 100,
        B = o.hitB || A * 0.5;
      const dx = (o.hyper ? o.hyper.tx : o.x) - px,
        dy = (o.hyper ? o.hyper.ty : o.y) - py;
      const t = (o.heading || 0) - angle,
        ct = Math.abs(Math.cos(t)),
        st = Math.abs(Math.sin(t));
      // Two boxes are apart when some side of either has the other wholly beyond it.
      if (Math.abs(dx * c + dy * s) >= hx + ct * A + st * B || Math.abs(dy * c - dx * s) >= hy + st * A + ct * B) continue;
      const oc = Math.cos(o.heading || 0),
        os = Math.sin(o.heading || 0);
      if (Math.abs(dx * oc + dy * os) >= A + ct * hx + st * hy || Math.abs(dy * oc - dx * os) >= B + st * hx + ct * hy) continue;
      return false;
    }
    return true;
  },

  // A corvette that roams the battle (bf2Roam), jumping in where its place, the course it streaks down and the space it
  // comes out into are clear of every ship, rock and planet. Null where there is no such place now.
  bf2Roamer(st, type = this.pickFor(st, 'corvette'), focus = false, at = null) {
    const lanes = [...this.teamState.values()].flatMap(s => s.lanes || []);
    const w = this.world;
    const cx = (w.min.x + w.max.x) / 2,
      cy = (w.min.y + w.max.y) / 2;
    const spread = lanes.length ? Math.max(...lanes.map(l => Math.abs(l.x - cx) + l.half)) : 2000;
    const hull = this.bf2Hull(type) || { hx: 140, hy: 70, hz: 50, z0: 0 };
    const zSpan = Math.max(BF2_Z_RANGE, (this.bf2Clearance || BF2_Z_RANGE + UNDER_CLEARANCE) - UNDER_CLEARANCE);
    // (`back`: how much of the course behind it must be clear; less of it once many places have been tried)
    const clear = (x, y, z, heading, back) => {
      if (!this.bf2PathClear(x, y, z, hull, heading, back, ROAMER_AHEAD, 160, 120)) return false;
      const bx = x - Math.cos(heading) * JUMP_PATH,
        by = y - Math.sin(heading) * JUMP_PATH;
      if (this.blocksAlong(bx, by, x, y, hull.hx + 100).some(b => Math.abs(z + hull.z0 - b.z) < b.h + hull.hz + BLOCK_Z)) return false;
      if (z + hull.z0 - hull.hz < this.floorAlong(bx, by, x, y, hull.hx + 100) + BLOCK_Z) return false;
      // Roaming corvettes come in well apart, never as a pair or a bunch.
      for (const s of this.teamState.values())
        for (const o of [...(s.roamers || []), ...(s.escorts || [])]) {
          if (!o || o.dead) continue;
          if (Math.hypot(x - (o.hyper ? o.hyper.tx : o.x), y - (o.hyper ? o.hyper.ty : o.y), z - (o.z || 0)) < 1100) return false;
        }
      return true;
    };
    let p = null;
    for (let tries = 0; tries < ROAMER_TRIES && !p; tries++) {
      const q = {
        x: at && !tries ? at.x : cx + (simRandom() - 0.5) * 2 * spread,
        y: at && !tries ? at.y : cy + (simRandom() - 0.5) * Math.min(MAX_LANE, w.max.y - w.min.y) * 0.8,
        z: (simRandom() - 0.5) * 2 * zSpan,
        heading: simRandom() * Math.PI * 2
      };
      if (clear(q.x, q.y, q.z, q.heading, tries < ROAMER_TRIES * 0.6 ? JUMP_PATH : 400)) p = q;
    }
    if (!p) return null;
    const e = this.spawnCapital(st.owner, type, p.x, p.y, p.heading, focus ? 0.9 : 1.0, 'escort', true, { exact: true });
    if (!e) return null;
    e.z = p.z;
    e.sfRoamer = true;
    e.setOrder({ kind: 'idle' });
    e.sfFlight = null;
    this.bf2Roam(st, e);
    e.syncObj?.();
    if (focus) st.escorts.push(e);
    else st.roamers.push(e);
    return e;
  },

  // A roaming corvette's next run: past an enemy lane ship, off its flank and above or below it. Of a few picked at random
  // it takes the one that asks least of it: near ahead, neither close by nor right across the battle, and no steeper than
  // it can climb or dive.
  bf2Roam(st, e) {
    const enemy = this.otherTeam(st);
    const marks = (enemy?.lanes || []).flatMap(l => l.ships).filter(u => u && !u.dead && !u.hyper && !this.bf2Going(u));
    const w = this.world;
    const speed = Math.max((e.maxSpeed || 40) * 0.96, 38);
    if (!marks.length) {
      e.sfFlight = { x: (w.min.x + w.max.x) / 2, y: (w.min.y + w.max.y) / 2, z: 0, speed, until: this.time + 20 };
      return;
    }
    const zMax = Math.max(BF2_Z_RANGE + 300, (this.bf2Clearance || 0) - UNDER_CLEARANCE);
    let best = null;
    for (let i = 0; i < RUN_PICKS; i++) {
      const m = marks[Math.floor(simRandom() * marks.length)];
      const side = simRandom() < 0.5 ? -1 : 1;
      const hz = this.hullHeight(m);
      // Off the mark's own flank, whatever its heading, and at any height the battle reaches.
      const flank = side * ((m.hitB || 300) + between(350, 1000)),
        along = (simRandom() - 0.5) * 2 * (m.hitA || 500),
        x = clamp(m.x - Math.sin(m.heading) * flank + Math.cos(m.heading) * along, w.min.x + EDGE_RUN, w.max.x - EDGE_RUN),
        y = clamp(m.y + Math.cos(m.heading) * flank + Math.sin(m.heading) * along, w.min.y + EDGE_RUN, w.max.y - EDGE_RUN),
        z = clamp((m.z || 0) + (simRandom() < 0.5 ? -1 : 1) * (hz.h + between(150, 600)), -zMax, zMax);
      const far = Math.hypot(x - e.x, y - e.y),
        steep = Math.abs(z - (e.z || 0)) / Math.max(1, far),
        turn = Math.abs(wrap(Math.atan2(y - e.y, x - e.x) - e.heading)),
        cost = turn + (far < 1500 ? (1500 - far) / 500 : Math.max(0, far - 4000) / 3000) + Math.max(0, steep - 0.45) * 4;
      if (!best || cost < best.cost) best = { x, y, z, far, cost };
    }
    // (a new run once it is there or past it, sfcorvette.js, or after about twice the time that takes)
    e.sfFlight = { x: best.x, y: best.y, z: best.z, speed, until: this.time + 15 + (2 * best.far) / speed };
  },

  // `n` 3D sector points spread over the whole battle cube: along each axis the points fall one to each equal slice of
  // the full range (the first at the low end, the last at the high end), and the three axes are shuffled against each
  // other by an irrational stride, so every part of the box has a point and no two axes line up.
  bf2Sectors(n) {
    const w = this.world;
    const lanes = [...this.teamState.values()].flatMap(s => s.lanes || []);
    const cx = (w.min.x + w.max.x) / 2,
      cy = (w.min.y + w.max.y) / 2;
    const loX = lanes.length ? Math.min(...lanes.map(l => Math.min(l.startX, l.endX))) : cx - 2500,
      hiX = lanes.length ? Math.max(...lanes.map(l => Math.max(l.startX, l.endX))) : cx + 2500;
    const loY = lanes.length ? Math.min(...lanes.map(l => Math.min(l.startY, l.endY))) : cy - 2500,
      hiY = lanes.length ? Math.max(...lanes.map(l => Math.max(l.startY, l.endY))) : cy + 2500;
    const zSpan = Math.max(800, (this.bf2Clearance || 1200) - 350);
    const k = Math.max(4, n);
    // The slice each point takes along an axis: its rank among the points by the fractional part of i * stride.
    const slices = stride => {
      const order = Array.from({ length: k }, (_, i) => i).sort((a, b) => ((a * stride + 0.5) % 1) - ((b * stride + 0.5) % 1) || a - b);
      const at = new Array(k);
      order.forEach((i, r) => (at[i] = r));
      return at;
    };
    const sx = slices(0.8191725),
      sy = slices(0.6710436),
      sz = slices(0.5497005);
    return Array.from({ length: k }, (_, i) => ({
      x: loX + ((sx[i] + 0.5) / k) * (hiX - loX),
      y: loY + ((sy[i] + 0.5) / k) * (hiY - loY),
      z: ((sz[i] + 0.5) / k - 0.5) * 2 * zSpan
    }));
  },

  // Half height and middle height of any ship, from its model, as drawn.
  hullHeight(u) {
    if (u.sfHz === undefined) {
      const b = u.model?.box;
      const s = u.scale || 1;
      u.sfHz = b ? ((b.max.z - b.min.z) / 2) * s : (u.hitB || 40) * 0.5;
      u.sfZ0 = b ? ((b.max.z + b.min.z) / 2) * s : 0;
    }
    return { h: u.sfHz, z0: u.sfZ0 };
  },

  // The ships a flying ship may have to get past, gathered once per step.
  flightObstacles() {
    if (this.obstaclesAt === this.world.time && this.obstacleList) return this.obstacleList;
    this.obstaclesAt = this.world.time;
    return (this.obstacleList = this.world.units.filter(o => !o.dead && !o.hyper && !o.isFighter && !o.isSquad && o.hitA > 0));
  },

  // Flies a Fleet Battle ship (sim.js calls this instead of its own movement for a ship with `sfFlight`). Lane ships fly
  // straight: their lanes never meet. Roaming corvettes steer round everything in three dimensions (sfcorvette.js).
  flyShip(u, dt) {
    const F = u.sfFlight;
    if (!F || u.hyper) return;
    if (F.push) return this.flyPush(u, dt); // a corvette push (sfpush.js)
    if (F.course) return this.flyCourse(u, dt); // Deep Strike's moving target
    if (!F.lane && !u.sfDoom) return this.flyCorvette(u, dt);
    // A command ship stays where it is until it breaks up (a jump out is flown by sim.js).
    if (F.still && !u.sfDoom) {
      u.speed = 0;
      return;
    }
    const w = this.world;
    const engine = u.engineAlive?.() === false ? 0.35 : 1;
    // A ship about to jump out gathers way; one breaking up has lost its engines (bf2Doom).
    const top = (F.speed || u.maxSpeed || 20) * engine * (F.departAt ? 2.6 : 1);
    const dx = F.x - u.x,
      dy = F.y - u.y,
      d = Math.hypot(dx, dy);
    const wantH = d > 1 ? Math.atan2(dy, dx) : u.heading;
    const lane = F.lane ? u.sfLane : null;
    let wantZ = lane ? this.bf2CourseZ(lane, (u.x - lane.startX) * lane.dx + (u.y - lane.startY) * lane.dy) : (F.z ?? u.z ?? 0),
      want = top;
    const me = this.hullHeight(u);
    const uz = (u.z || 0) + me.z0;
    if (F.lane) wantZ = this.overWrecks(u, wantZ, me, uz);
    if (d < 1 || u.sfDoom) {
      want = 0;
    } else {
      // Dynamic broadside duels: when passing an opposing capital within 1850u, slow to ~30% for 16-22s to trade heavy broadsides.
      if (this.time >= (F.duelCheckAt || 0)) {
        F.duelCheckAt = this.time + 2.2;
        if (this.time >= (F.duelCooldown || 0) && this.time >= (F.duelUntil || 0)) {
          const myTeam = u.player?.team;
          for (const o of this.flightObstacles()) {
            if (o === u || !o.sfLane || o.player?.team === myTeam) continue;
            if (Math.hypot(o.x - u.x, o.y - u.y, (o.z || 0) - (u.z || 0)) < 1850) {
              F.duelUntil = this.time + 16 + simRandom() * 6;
              F.duelCooldown = F.duelUntil + 26;
              const side = -(o.x - u.x) * Math.sin(u.heading) + (o.y - u.y) * Math.cos(u.heading);
              F.duelBank = side >= 0 ? 0.065 : -0.065;
              break;
            }
          }
        }
      }
      if (!F.departAt) {
        if (this.time < (F.duelUntil || 0)) want = top * 0.28;
        // Ease off at the course's end until relieved.
        want *= clamp(((lane.endX - u.x) * lane.dx + (lane.endY - u.y) * lane.dy - (u.hitA || 0)) / 500, 0, 1);
      }
    }
    const diff = wrap(wantH - u.heading);
    // A turn builds up and eases off: a ship has weight, and never snaps to a new heading.
    const rate = u.turnRate || 0.1;
    const wantYaw = clamp(diff * 0.6, -rate, rate);
    u.sfYaw = (u.sfYaw || 0) + clamp(wantYaw - (u.sfYaw || 0), -rate * 0.45 * dt, rate * 0.45 * dt);
    const turn = u.sfYaw * dt;
    u.heading = wrap(u.heading + turn);
    if (Math.abs(diff) > 1.2) want *= 0.55;
    const a = (u.sfDoom ? top * 0.06 : Math.max(u.accel || 8, top * 0.3)) * dt;
    u.speed = clamp((u.speed || 0) + clamp(want - (u.speed || 0), -a * 1.5, a), 0, top);
    if (u.sfDoom) wantZ = u.sfDoom.z - 120;
    const maxClimb = Math.max(12, top * 0.52);
    const wantVz = clamp((wantZ - (u.z || 0)) * 0.85, -maxClimb, maxClimb);
    u.sfVz = (u.sfVz || 0) + (wantVz - (u.sfVz || 0)) * Math.min(1, dt * 3.2);
    const dz = u.sfVz * dt;
    u.z = (u.z || 0) + dz;
    // It holds its own trim, with a list in a duel.
    const bankTarget = u.sfDoom ? u.sfDoom.roll : (F.trimRoll || 0) + (this.time < (F.duelUntil || 0) ? F.duelBank || 0 : 0);
    u.roll = (u.roll || 0) + (bankTarget - (u.roll || 0)) * Math.min(1, dt * 0.35);
    const targetPitch = u.sfDoom ? -0.11 : F.trimPitch || 0;
    u.pitch = (u.pitch || 0) + (targetPitch - (u.pitch || 0)) * Math.min(1, dt * 0.35);
    if (u.speed > 0.01) {
      u.x += Math.cos(u.heading) * u.speed * dt;
      u.y += Math.sin(u.heading) * u.speed * dt;
    }
    u.going = u.speed > 1;
    u.x = clamp(u.x, w.min.x, w.max.x);
    u.y = clamp(u.y, w.min.y, w.max.y);
    u.syncObj();
  },

  // Every two seconds: the place of a ship that has left or been lost is filled by a fresh one of the same class, one
  // ship at a time; roaming corvettes start new runs, and lost ones are replaced.
  driveLanes() {
    if (!this.bf2Launched) return;
    const open = [];
    for (const st of this.teamState.values())
      for (const lane of st.lanes || []) {
        lane.ships = lane.ships.filter(u => u && !u.dead);
        for (const slot of lane.slots) {
          const u = slot.ship;
          if (u && (u.dead || (u.hyper && u.hyper.out))) {
            slot.ship = null;
            slot.openAt = this.time + (u.sfScuttled ? between(...REPLACE_LOST) : between(3, 6));
          }
          if (!slot.ship && this.time >= slot.openAt) open.push({ st, lane, slot });
        }
      }
    open.sort((a, b) => a.slot.openAt - b.slot.openAt || a.lane.seq - b.lane.seq);
    if (this.time >= this.nextArrive) {
      const all = [...this.teamState.values()].flatMap(st => st.lanes || []);
      for (const o of open) {
        // The fresh ship flies a new course, so the battle never falls into a pattern: somewhere else in the battle, or
        // at another heading, never where the last one flew (the slot waits for one; after a long wait any new course,
        // and only then the old one).
        const others = all.filter(l => l !== o.lane),
          waited = this.time - o.slot.openAt;
        let course = null;
        for (let k = 0; k < NEW_COURSE_TRIES && !course; k++) {
          const c = this.bf2Course(o.lane, others, { top: this.bf2Reach });
          if (c && (waited > NEW_COURSE_WAIT || this.bf2Elsewhere(o.lane, c))) course = c;
        }
        if (!course && waited < NEW_COURSE_WAIT * 2) continue;
        if (course) Object.assign(o.lane, course);
        if (!this.bf2Entry(o.lane, o.slot) || !this.bf2LaneShip(o.st, o.lane, o.slot, o.slot.hull.hx)) continue;
        this.nextArrive = this.time + ARRIVE_EVERY;
        break;
      }
    }
    for (const st of this.teamState.values()) {
      st.roamers = (st.roamers || []).filter(e => e && !e.dead);
      for (const e of [...st.roamers, ...st.escorts.filter(e => e && !e.dead && e.sfRoamer)]) {
        if (e.hyper) continue;
        const F = e.sfFlight;
        if (!F || this.time > F.until) this.bf2Roam(st, e);
      }
      if (st.roamers.length < ROAMERS && (st.roamerTimer -= 2) <= 0) {
        st.roamerTimer = ROAMER_EVERY;
        this.bf2Roamer(st);
      }
    }
  },

  // Whether course c is elsewhere than `lane` (the one it would replace): its middle well away, or its heading well turned.
  bf2Elsewhere(lane, c) {
    const mx = (lane.startX + lane.endX) / 2 - (c.startX + c.endX) / 2,
      my = (lane.startY + lane.endY) / 2 - (c.startY + c.endY) / 2,
      turn = Math.abs(Math.atan2(Math.sin(c.angle - lane.angle), Math.cos(c.angle - lane.angle)));
    return Math.hypot(mx, my) > Math.max(NEW_COURSE_AWAY, 1.5 * (lane.len || 0)) || turn > NEW_COURSE_TURN;
  },

  // Whether the ship of `slot` can jump in at the start of its course now: its place and the course it is seen streaking
  // down are clear. A ship kept waiting by something behind its course takes a shorter clear course.
  bf2Entry(lane, slot) {
    const waited = this.time - slot.openAt,
      path = waited > 50 ? 0 : waited > 20 ? 1000 : JUMP_PATH,
      h = slot.hull;
    return this.bf2PathClear(lane.startX + lane.dx * h.hx, lane.startY + lane.dy * h.hx, this.bf2CourseZ(lane, h.hx), h, lane.angle, path, 0, 100, 60);
  },

  // How far down its lane a ship is (0 to 1).
  bf2Progress(u) {
    const l = u.sfLane,
      h = u.hitA || 0;
    return ((u.x - l.startX) * l.dx + (u.y - l.startY) * l.dy - h) / Math.max(1, l.length - 2 * h);
  },

  // Whether a ship is on its way out: leaving, crippled or breaking up.
  bf2Going(u) {
    return !!(u.sfDoom || u.sfCrippled || u.sfFlight?.departAt || (u.hyper && u.hyper.out));
  },

  // Whether a ship is free for something new: on station, not on its way out, and not in a scene.
  bf2Free(u) {
    const s = this.story;
    return !!(u && !u.dead && !u.hyper && u.sfSlot && !this.bf2Going(u)) && !(s && (s.victim === u || s.attackers.includes(u)));
  },

  // Whether a ship can jump out where it is: nothing ahead of it on the course it is seen streaking down.
  bf2CanJump(u) {
    return this.bf2PathClear(u.x, u.y, u.z, u.sfSlot.hull, u.heading, 0, JUMP_PATH + 250, 60, 40, u);
  },

  // Sends a ship off: it gathers way for a few seconds, then jumps (updateDepartures). Jumps out never come together.
  bf2Depart(u) {
    if (!u?.sfFlight || u.sfFlight.departAt) return;
    u.sfFlight.departAt = Math.max(this.time + SPOOL, this.nextDepart);
    this.nextDepart = u.sfFlight.departAt + DEPART_EVERY;
  },

  // Relief: one ship at a time, the furthest down its lane, leaves the battle, and is answered some seconds later by one
  // of the same class of the other side. A side already short of a ship of that class sends no more away.
  bf2Rotate() {
    const R = this.relief;
    if (this.time < R.at) return;
    if (R.answer && this.time > R.answer.until) R.answer = null;
    const st = [...this.teamState.values()].find(q => q.index === (R.answer ? R.answer.side : R.side));
    let best = null,
      bestScore = 0;
    for (const lane of st?.lanes || [])
      for (const u of lane.ships) {
        if (!this.bf2Free(u) || u.sfSlot.cls === 'command' || this.time - u.sfSince < MIN_STAY) continue;
        const cls = u.sfSlot.cls;
        if (R.answer && cls !== R.answer.cls) continue;
        if (st.lanes.some(l => l.slots.some(q => q.cls === cls && (!q.ship || q.ship.dead || this.bf2Going(q.ship))))) continue;
        const p = this.bf2Progress(u);
        if (p < MIN_PROGRESS) continue;
        if (p > bestScore && this.bf2CanJump(u)) {
          best = u;
          bestScore = p;
        }
      }
    if (!best) {
      R.at = this.time + 2;
      if (!R.answer) R.side = 1 - R.side;
      return;
    }
    this.bf2Depart(best);
    if (R.answer) {
      R.answer = null;
      R.at = this.time + between(12, 20);
    } else {
      R.answer = { side: 1 - st.index, cls: best.sfSlot.cls, until: this.time + 40 };
      R.side = 1 - st.index;
      R.at = this.time + between(8, 13);
    }
  },

  // Ships on their way out jump when their time comes, ships crippled in a scene burn until they get away, and ships
  // lost in one break up.
  updateDepartures() {
    for (const st of this.teamState.values())
      for (const lane of st.lanes || [])
        for (const u of lane.ships) {
          if (u.dead || u.hyper) continue;
          if (u.sfDoom) this.bf2Burn(st, u);
          else {
            if (u.sfCrippled && this.time >= u.sfCrippled.next) {
              u.sfCrippled.next = this.time + between(0.5, 1.1);
              this.bf2HullBlast(u, between(40, 110));
            }
            if (u.sfFlight?.departAt && this.time >= u.sfFlight.departAt) this.world.startHyperOut(u);
          }
        }
  },

  // An explosion somewhere on a ship's hull, larger on the largest ships.
  bf2HullBlast(u, size, big = false) {
    size *= Math.max(1, (u.hitA || 0) / 1000) ** 0.8;
    const hh = this.hullHeight(u),
      a = (simRandom() * 1.6 - 0.8) * (u.hitA || 100),
      b = (simRandom() - 0.5) * 0.8 * (u.hitB || 50),
      up = (simRandom() - 0.3) * hh.h,
      c = Math.cos(u.heading),
      s = Math.sin(u.heading);
    if (this.world.viewerSees(u)) this.world.fx.explosion(u.x + c * a - s * b, u.y + s * a + c * b, u.z + hh.z0 + up, size, big);
  },

  // Ship `u` is lost: its guns and engines fail, it lists and settles with explosions running along the hull, and
  // BREAKUP seconds later it goes up.
  bf2Doom(u, burn = BREAKUP) {
    if (!u || u.dead || u.hyper || u.sfDoom) return;
    u.sfDoom = { at: this.time + burn, burn, next: this.time, z: u.z, roll: simRandom() < 0.5 ? -0.2 : 0.2 };
    if (u.sfFlight) u.sfFlight.departAt = 0;
    u.sfHullFloor = 0.01;
    u.sfFocusFoe = null;
  },

  bf2Burn(st, u) {
    const left = u.sfDoom.at - this.time;
    if (left <= 0) {
      this.bf2Scuttle(st, u);
      return;
    }
    const k = 1 - left / u.sfDoom.burn;
    u.health = Math.min(u.health, u.maxHealth * Math.max(0.02, 0.5 * (1 - k)));
    u.shield = 0;
    if (this.time < u.sfDoom.next) return;
    u.sfDoom.next = this.time + (left < 2 ? 0.15 : between(0.35, 0.9) * (1.2 - k));
    this.bf2HullBlast(u, (50 + 170 * k) * between(0.7, 1.2), left < 2);
    this.world.damageProxies(u);
  },

  // The end of a lost ship.
  bf2Scuttle(st, u) {
    u.sfHullFloor = 0;
    u.sfScuttled = true;
    // A big ship goes up all along its length.
    if (u.hitA > 600) for (let i = 0; i < 3 + Math.min(7, Math.round(u.hitA / 2000)); i++) this.bf2HullBlast(u, between(220, 380), true);
    this.world.damage(u, u.maxHealth * 10 + 99999, { shields: false });
  },

  // A side's tickets at the start: BF2_TICKETS for every BF2_TICKET_SQUADS squadrons a side.
  bf2StartTickets() {
    return Math.round((BF2_TICKETS * sfSquadsPerSide(this.kind, this.options)) / BF2_TICKET_SQUADS);
  },

  // The scenes of the battle, one at a time, each one the loss next due in the plan (lossPlan): a broadside duel, a
  // bomber strike or a barrage, the kinds taken in turn, skipping any that cannot be played for that ship now. A scene
  // whose ship is destroyed spends its place in the plan; one with no loss, or whose ship gets away crippled, leaves
  // it due, for the next scene.
  updateStory(dt) {
    const s = this.story;
    if (!s) {
      if (!this.lossPlan.length) return;
      const want = this.lossPlan[0];
      // A corvette push (sfpush.js) wants two ships lying just right, so it is looked for often, from a little before
      // the next loss is due.
      if (this.pushAt && this.time >= this.pushAt && this.time >= this.storyAt - 40) {
        this.lossSide = want.side;
        this.story = this.bf2Scene('push', want.kind);
        if (this.story) return;
        this.pushAt = this.time + 6;
      }
      if (this.time < this.storyAt) return;
      this.lossSide = want.side;
      for (let i = 0; i < 3 && !this.story; i++) this.story = this.bf2Scene(['duel', 'strike', 'barrage'][this.storySeq++ % 3], want.kind);
      if (!this.story) this.storyAt = this.time + 5;
      return;
    }
    if (s.kind === 'push') return this.updatePush(s);
    const v = s.victim;
    if (v.dead || v.hyper) {
      this.bf2EndScene();
      return;
    }
    if (s.kind === 'strike') {
      // The target is lost if enough of the bombers last long enough at its hull.
      const live = s.units.filter(f => f && !f.dead);
      for (const f of live) if (!f.hyper && this.bf2HullGap(f, v) < 600) s.run += dt;
      if (s.run >= STRIKE_RUN) {
        this.bf2EndScene(true);
        this.bf2Doom(v);
      } else if (!live.length || this.time >= s.until) {
        this.bf2EndScene();
      }
      return;
    }
    if (this.time < s.until) return;
    // Every third ship beaten this way gets away: crippled, it jumps out burning.
    this.scenesLost++;
    if (this.scenesLost % 3 === 0 && this.bf2CanJump(v)) {
      this.bf2EndScene();
      this.storyAt = Math.max(this.lossDue, this.time + between(...SCENE_AFTER_ESCAPE));
      v.sfCrippled = { next: this.time };
      v.health = Math.min(v.health, v.maxHealth * 0.25);
      this.world.damageProxies(v);
      this.bf2Depart(v);
    } else {
      this.bf2EndScene(true);
      this.bf2Doom(v);
    }
  },

  // How far point p is from the box of ship u's hull (0 inside it).
  bf2HullGap(p, u) {
    const c = Math.cos(u.heading),
      s = Math.sin(u.heading),
      dx = p.x - u.x,
      dy = p.y - u.y,
      hh = this.hullHeight(u);
    return Math.hypot(
      Math.max(0, Math.abs(dx * c + dy * s) - (u.hitA || 100)),
      Math.max(0, Math.abs(dy * c - dx * s) - (u.hitB || 50)),
      Math.max(0, Math.abs((p.z || 0) - (u.z || 0) - hh.z0) - hh.h)
    );
  },

  // The scene is over; `lost` when its ship was destroyed, which spends the loss due and sets when the next falls due.
  bf2EndScene(lost = false) {
    const s = this.story;
    if (!s) return;
    for (const u of [s.victim, ...s.attackers]) u.sfFocusFoe = null;
    this.story = null;
    if (lost) {
      this.lossPlan.shift();
      this.lossDue += between(...LOSS_EVERY);
      this.storyAt = Math.max(this.lossDue, this.time + between(...SCENE_RETRY));
    } else this.storyAt = this.time + between(...SCENE_RETRY);
  },

  // Sets up a scene in which side lossSide may lose a ship of loss kind `want` (LOSS_KIND), or returns null when there is
  // no good place for one now. A duel is fought with one enemy capital ship and a barrage fired by two or three enemy
  // ships, the nearest to the victim and all within reach of it.
  bf2Scene(kind, want) {
    const vic = [...this.teamState.values()].find(t => t.index === this.lossSide);
    const atk = vic && this.otherTeam(vic);
    if (!atk) return null;
    const shipsOf = st => (st.lanes || []).flatMap(l => l.ships).filter(u => this.bf2Free(u) && u.sfSlot.cls !== 'command');
    const heavy = u => u.sfSlot.cls === 'flagship' || u.sfSlot.cls === 'iconic' || u.sfSlot.cls === 'dreadnought' || u.sfSlot.cls === 'heavy';
    const wanted = u => LOSS_KIND[u.sfSlot.cls] === want;
    const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
    if (kind === 'push') return this.bf2PushScene(vic, atk, shipsOf, wanted);
    if (kind === 'strike') {
      const marks = shipsOf(vic).filter(wanted);
      if (!marks.length || atk.aiBombers.some(b => b && !b.dead)) return null;
      const victim = marks[Math.floor(simRandom() * marks.length)];
      const units = [];
      for (const sq of this.spawnAiWave(atk, true, 2, victim)) units.push(...(sq.isSquad ? sq.fighters : [sq]));
      if (!units.length) return null;
      return { kind, side: atk, victim, attackers: [], units, run: 0, until: this.time + STRIKE_TIME };
    }
    const duel = kind === 'duel';
    const guns = shipsOf(atk).filter(a => !duel || heavy(a));
    let best = null;
    for (const v of shipsOf(vic)) {
      if (!wanted(v) || (duel && !heavy(v))) continue;
      const near = guns
        .filter(a => far(a, v) < BIG_GUN_RANGE)
        .sort((a, b) => far(a, v) - far(b, v) || a.id - b.id)
        .slice(0, duel ? 1 : 3);
      if (near.length < (duel ? 1 : 2)) continue;
      const score = near.reduce((n, a) => n + far(a, v), 0) / near.length - 900 * near.length;
      if (!best || score < best.score) best = { v, near, score };
    }
    if (!best) return null;
    const until = this.time + (duel ? 26 : 20);
    best.v.sfFocusFoe = best.near[0];
    for (const a of best.near) a.sfFocusFoe = best.v;
    for (const u of [best.v, ...best.near]) {
      const foe = u.sfFocusFoe,
        F = u.sfFlight;
      F.duelUntil = until;
      F.duelCooldown = until + 26;
      F.duelBank = -(foe.x - u.x) * Math.sin(u.heading) + (foe.y - u.y) * Math.cos(u.heading) >= 0 ? 0.065 : -0.065;
    }
    return { kind, side: atk, victim: best.v, attackers: best.near, until };
  },

  updateBf2(dt) {
    this.bf2RearGuard();
    this.bf2Rotate();
    this.updateStory(dt);
    this.updateDepartures();
    this.updateWrecks(dt);
    this.updatePushes();
    // Focus-fire corvettes, the two sides in turn.
    this.corvetteTimer -= dt;
    if (this.corvetteTimer <= 0) {
      // (one corvette at a time, the sides in turn: as many as the pairs of old, never two together)
      this.corvetteTimer = 27 + simRandom() * 8;
      const st = this.teams[this.corvetteSide % 2] && this.teamState.get(this.teams[this.corvetteSide % 2].id);
      this.corvetteSide++;
      if (st) this.bf2Corvettes(st);
    }
    // Ambient long-range flak puffs between opposing capital ships in the 5-tier cube (purely visual, Battle of Coruscant feel).
    this.flakTimer -= dt;
    if (this.flakTimer <= 0 && this.bf2Launched && this.world.fx?.hit) {
      this.flakTimer = 0.65 + simRandom() * 0.7;
      const obs = this.flightObstacles();
      if (obs.length >= 2) {
        const a = obs[Math.floor(simRandom() * obs.length)];
        const b = obs[Math.floor(simRandom() * obs.length)];
        if (a && b && a.player?.team !== b.player?.team) {
          const d = Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
          if (d > 400 && d < 3200) {
            const t = 0.25 + simRandom() * 0.5;
            const fx = a.x + (b.x - a.x) * t + (simRandom() - 0.5) * 240;
            const fy = a.y + (b.y - a.y) * t + (simRandom() - 0.5) * 240;
            const fz = (a.z || 0) + ((b.z || 0) - (a.z || 0)) * t + (simRandom() - 0.5) * 180;
            this.world.fx.hit(fx, fy, fz, 16 + simRandom() * 20);
          }
        }
      }
    }
  },

  // One of side `st`'s nimble corvettes jumps in on its own, somewhere near the middle of the battle, and starts making
  // runs on the enemy fleet: a prize worth fifteen of its tickets to the enemy. A side has at most MAX_CORVETTES.
  bf2Corvettes(st) {
    const live = st.escorts.filter(e => e && !e.dead && e.sfFocus).length;
    if (live >= MAX_CORVETTES) return;
    const w = this.world;
    const cx = (w.min.x + w.max.x) / 2,
      cy = (w.min.y + w.max.y) / 2;
    const span = Math.min(MAX_LANE, w.max.y - w.min.y) / 2;
    const spawned = [];
    const e = this.bf2Roamer(st, this.pickFor(st, 'corvette'), true, { x: cx + (simRandom() - 0.5) * 1600, y: cy + (simRandom() - 0.5) * span });
    if (e) {
      e.sfFocus = true;
      spawned.push(e);
    }
    if (!spawned.length) return;
    // No banner: like every Fleet Battle scene they just arrive (their PROTECT and FOCUS FIRE markers show them).
    if (!this.corvetteBanners) return;
    const enemy = this.otherTeam(st);
    this.world.onEvent('sfPhaseBanner', {
      kind: 'corvettes',
      attackerTeamId: enemy?.team.id,
      atkTitle: 'ENEMY CORVETTES ARRIVED',
      atkSubtitle: `DESTROY THEM · ${BF2_CORVETTE_TICKETS} TICKETS EACH`,
      defTitle: 'FRIENDLY CORVETTES ARRIVED',
      defSubtitle: `PROTECT THEM · ${BF2_CORVETTE_TICKETS} TICKETS EACH`
    });
  },

  // A Fleet Battle's clock has run out: the side with more tickets left wins. Level on tickets, then the higher total
  // score of its pilots, then more kills, then fewer deaths, then the side that took the last tickets. (The fleet ships
  // are set pieces whose fates are scripted, so their hulls say nothing about who fought better.)
  bf2TimeWinner(a, b) {
    const sum = (st, k) => [...this.playerState.values()].filter(ps => ps.player.team === st.team).reduce((n, ps) => n + (ps[k] || 0), 0);
    const tests = [
      [a.tickets, b.tickets],
      [sum(a, 'score'), sum(b, 'score')],
      [sum(a, 'kills'), sum(b, 'kills')],
      [sum(b, 'deaths'), sum(a, 'deaths')],
      [this.lastTicketsTo === a ? 1 : 0, this.lastTicketsTo === b ? 1 : 0]
    ];
    for (const [x, y] of tests) if (Math.abs(x - y) > 1e-6) return x > y ? a : b;
    return a;
  },

  // A unit has died in a Fleet Battle: its side pays the tickets it is worth.
  bf2Kill(u, vicSt) {
    if (!vicSt || this.world.winner) return;
    let cost = 0;
    if (u.isFighter) {
      // (a craft: its share of DS_SQUAD_TICKETS for its whole squadron, the fractions carried for its side)
      const sq = u.squad?.isSquad ? u.squad : null;
      const size = sq ? Math.max(sq.members?.length || sq.type?.list?.('Squadron_Units')?.length || 0, sq.fighters.filter(f => f !== u).length + 1) : 1;
      vicSt.ticketDebt += DS_SQUAD_TICKETS / Math.max(1, size);
      cost = Math.floor(vicSt.ticketDebt + 1e-9);
      vicSt.ticketDebt -= cost;
    } else if (u.sfFocus) cost = BF2_CORVETTE_TICKETS;
    if (!cost) return;
    vicSt.tickets = Math.max(0, vicSt.tickets - cost);
    const enemy = this.otherTeam(vicSt);
    this.lastTicketsTo = enemy; // (the last tie-break when time runs out, bf2TimeWinner)
    if (vicSt.tickets <= this.bf2Tickets * 0.15 && !this.victoryNearFired.has(`tickets_${vicSt.team.id}`)) {
      this.victoryNearFired.add(`tickets_${vicSt.team.id}`);
      if (enemy) this.world.onEvent('sfVictoryNear', { teamId: enemy.team.id });
    }
    if (vicSt.tickets <= 0 && enemy) this.declareVictory(enemy);
  }
};
