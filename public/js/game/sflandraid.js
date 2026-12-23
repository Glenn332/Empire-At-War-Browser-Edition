// Deep Strike's Ground Base target (its `ground` variant): starfighters attack a base on a planet, over a land map's
// ground (sfland.js). Its anti-aircraft guns go first, then its shield generators,
// then its command centre. Phases, tickets, clocks and bomber strikes are Deep Strike's (sfdeepstrike.js), which asks
// here for what differs.
//
// Also how craft come and go over a planet: nobody jumps out of hyperspace into an atmosphere, so every squadron flies in
// from beyond its edge of the battle, for as long as a jump takes, and a strike that is done flies away again.
import { db } from '../gamedata.js';
import { simRandom } from './simrandom.js';
import { getModelData } from '../model.js';
import { preloadModels } from '../model.js';
import { loadMap, skirmishMaps, startEnvironment } from '../ted.js';
import { sfOwn } from './sffactions.js';
import { baseOf, gunShot, stillType } from './sflandbase.js';
import { gunStep } from './sflandguns.js';
import { landSolidOf } from './collmesh.js';
import { landMapFor, landModelOf, layLand } from './sfland.js';
import { isThing, standThings } from './sflandthings.js';
import { footOf, wholeOf } from './sflandseat.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const live = u => !!u && !u.dead;
// (a jump's length: sim.js HYPER.frames and LOGIC_FPS, which this file is loaded too early to read)
const FRAMES = 150,
  FPS = 30;

// The raid's numbers.
export const RAID = {
  tickets: 56,
  // for some sides another number, by game (sffactions.js sfSource), then attacker and defender (their `identity` there),
  // and `any` for the rest of that game's: each attacker wins about half
  attackers: {
    base: {
      REBELLION: { EMPIRE: 43, ZANN: 46 },
      EMPIRE: { REBELLION: 55, ZANN: 32 },
      ZANN: { REBELLION: 60, EMPIRE: 32 }
    },
    // Thrawn's Revenge
    1125571106: { any: 60, NEWREPUBLIC: { EMPIRE: 66 }, EMPIRE: { NEWREPUBLIC: 52 } },
    // Fall of the Republic
    1976399102: { any: 40, CIS: { REPUBLIC: 42 }, REPUBLIC: { CIS: 38 } },
    // Battlefront Commander GCW
    2712013423: { any: 48, REBELLION: { EMPIRE: 45, MANDALORIANS: 64 }, EMPIRE: { REBELLION: 50, MANDALORIANS: 69 }, MANDALORIANS: { REBELLION: 24, EMPIRE: 27 } },
    // Remake
    1770851727: { any: 31, REBELLION: { EMPIRE: 27, ZANN: 26 }, EMPIRE: { REBELLION: 21, ZANN: 26 }, ZANN: { REBELLION: 32, EMPIRE: 46 } },
    // Awakening of the Rebellion
    1397421866: { any: 55, REBELLION: { EMPIRE: 68, BLACK_SUN: 58 }, EMPIRE: { REBELLION: 68, BLACK_SUN: 74 }, BLACK_SUN: { REBELLION: 33, EMPIRE: 37 } }
  },
  // How tough the buildings are for some sides, by game, attacker and defender, as the tickets are, or `any` of either:
  // this many times the hull, and as many strikes to destroy
  tough: {
    base: { REBELLION: { any: 1.4 }, EMPIRE: { REBELLION: 0.85, ZANN: 0.93 } },
    1976399102: { REPUBLIC: { CIS: 0.8 }, CIS: { REPUBLIC: 0.72 } },
    2712013423: { MANDALORIANS: { REBELLION: 1.25, EMPIRE: 1.1 } },
    1770851727: { REBELLION: { EMPIRE: 0.65, ZANN: 1.1 }, EMPIRE: { ZANN: 1.3 }, ZANN: { EMPIRE: 0.55 } },
    1397421866: { any: 0.75, EMPIRE: { BLACK_SUN: 0.65 }, BLACK_SUN: { any: 1.1 } }
  },
  // and what a phase missed on its clock costs of them
  miss: 15,
  // each phase's clock (seconds)
  time: [0, 300, 300, 300],
  // Each stage's buildings: about where each stands (`at`: how far toward the defenders' edge of the battle, and to one
  // side of its middle, as shares of the way), how large it is made (`wide`: units across, never smaller than the game
  // has it), the ground made level for it, its hull, and what a whole bomber strike does to them, in buildings.
  stages: {
    1: { at: [[-0.1, -0.56], [0.04, -0.17], [0.04, 0.22], [-0.1, 0.58]], wide: 92, level: 110, hull: 1500, strike: 1.9 },
    2: { at: [[0.32, -0.56], [0.32, 0.56]], wide: 330, level: 230, hull: 2600, strike: 1.05 },
    3: { at: [[0.42, 0]], wide: 0, level: 330, hull: 9000, strike: 0.5 }
  },
  // how far from there it may be put for better ground (a share of the battle's half), and the least room between two
  about: 0.08,
  apart: 1300,
  // The shield over the command center: this many times as far across as it, at least `least`
  dome: { room: 1.3, least: 200, most: 330 },
  // an anti-aircraft gun's reach, and the share of its usual damage a craft takes
  reach: 1500,
  guns: 0.4,
  // and what that is multiplied by in some games, whose craft are hit more or less often: a fighter then lasts about as
  // long within a gun's reach in all of them
  flak: { 1125571106: 0.78, 1976399102: 0.8, 1770851727: 0.7, 2712013423: 1.25, 1397421866: 1.25 },
  // a fighter's hits on any of them, but for a strike's torpedoes, do this share
  pilots: 0.65,
  // seconds a craft flies in for: from outside the battle's edge, then inside it until it is its pilot's; and its speed
  // as a share of its top speed
  outside: 0.9,
  inside: 1.5,
  pace: 0.9,
  // seconds a pilot's wingmen then keep their places, between one leaving and the next, and each one's easy turn away
  keep: 2,
  next: 0.7,
  peel: 2.5,
  // how far along the edge from there they come in, at most (a share of it)
  along: 0.3,
  // a bomber strike comes in over the nearest edge that is about this far from its target: from its own side's, by the
  // later stages, its time was up before all its torpedoes were away
  strikeFrom: 4400,
  // and how long it lasts (seconds): over by the time the next one comes
  strikeTime: 78
};
// The number `table` (RAID.attackers, RAID.tough) has for side `atk` on side `def` in the game being played, or null.
export function raidFor(table, atk, def) {
  const own = sfOwn(table);
  const ours = own?.[atk?.fleet?.identity];
  return ours?.[def?.fleet?.identity] ?? ours?.any ?? own?.any ?? null;
}
// The share of an anti-aircraft gun's damage a craft takes, in the game being played.
export const flakShare = () => RAID.guns * (sfOwn(RAID.flak) ?? 1);
// The whole of it, at least (flyInstead); it ends at the frame a jump does (`hyper.f`).
export const FLY_IN = RAID.outside + RAID.inside;

// A land building as something a starfighter battle can have: one of its game's defence satellites, with the
// building's model and none of its guns but an anti-aircraft gun's (its buildings: sflandbase.js).
function buildingType(name, stage, faction, map) {
  const land = db.type(name),
    sat = stillType();
  if (!land || !sat) return null;
  const model = landModelOf(land, map),
    own = model === land.str('Land_Model_Name') ? '' : '_' + map.terrainType;
  const gun = gunShot(faction);
  return db.derive(`SF_Ground_${name}_${faction}${own}`, sat, {
    Space_Model_Name: model,
    Scale_Factor: land.num('Scale_Factor', 1),
    Text_ID: land.str('Text_ID'),
    Affiliation: faction,
    Shield_Points: 0,
    HardPoints: '',
    Space_FOW_Reveal_Range: 2200,
    Death_Explosions: land.str('Death_Explosions') || 'Huge_Explosion_Land',
    ...(stage === 1
      ? {
          // (its guns turn to what they shoot at, as the land game's do)
          Turret_Bone_Name: land.str('Turret_Bone_Name'),
          Barrel_Bone_Name: land.str('Barrel_Bone_Name'),
          Turret_Rotate_Speed: land.str('Turret_Rotate_Speed') || 10,
          Turret_Rotate_Extent_Degrees: 360,
          Turret_Elevate_Extent_Degrees: 180,
          Projectile_Types: gun.name,
          Projectile_Fire_Pulse_Count: 6,
          Projectile_Fire_Pulse_Delay_Seconds: 0.1,
          Projectile_Fire_Recharge_Seconds: 1.4,
          Targeting_Max_Attack_Distance: RAID.reach,
          Fire_Inaccuracy_Distance: 'Fighter, 14.0;Bomber, 14.0;Transport, 14.0'
        }
      : {
          SpaceBehavior: 'SPACE_OBSTACLE, DUMMY_ORBITAL_STRUCTURE, SELECTABLE, REVEAL, HIDE_WHEN_FOGGED, UNIT_AI, POWERED, SHIELDED, DAMAGE_TRACKING',
          Projectile_Types: '',
          Targeting_Max_Attack_Distance: 0
        })
  });
}

// How far a base's building reaches from its middle, for its marker.
export const reachOf = u => Math.max(u.hitA || 30, u.hitB || 30, u.hitC || 30) * 1.1;

// The types a raid's base is made of, for the side `faction`, and their models' names (loaded before the battle).
export function baseTypes(faction, map) {
  const [gun, generator, centre, around] = baseOf(faction);
  return {
    1: buildingType(gun, 1, faction, map),
    2: buildingType(generator, 2, faction, map),
    3: buildingType(centre, 3, faction, map),
    around: around.map(n => db.type(n))
  };
}
export function baseModels(factions, map) {
  const names = new Set();
  for (const f of factions) {
    const B = baseTypes(f, map);
    for (const k of [1, 2, 3]) if (B[k]) names.add(B[k].str('Space_Model_Name'));
    for (const t of B.around) names.add(landModelOf(t, map));
  }
  return [...names].filter(Boolean);
}

export const GROUND_STAGES = {
  1: {
    atk: { title: 'RAID THE ENEMY BASE', sub: 'DESTROY ITS ANTI-AIRCRAFT GUNS', goal: 'DESTROY THE ANTI-AIRCRAFT GUNS' },
    def: { title: 'DEFEND THE BASE', sub: 'PROTECT ITS ANTI-AIRCRAFT GUNS', goal: 'PROTECT THE ANTI-AIRCRAFT GUNS' }
  },
  2: {
    atk: { title: 'THEIR GUNS ARE DOWN', sub: 'DESTROY THE SHIELD GENERATORS', goal: 'DESTROY THE SHIELD GENERATORS' },
    def: { title: 'WE LOST OUR GUNS', sub: 'PROTECT THE SHIELD GENERATORS', goal: 'PROTECT THE SHIELD GENERATORS' }
  },
  3: {
    atk: { title: 'THEIR SHIELD IS DOWN', sub: 'DESTROY THE COMMAND CENTER', goal: 'DESTROY THE COMMAND CENTER' },
    def: { title: 'WE LOST OUR SHIELD', sub: 'PROTECT THE COMMAND CENTER', goal: 'PROTECT THE COMMAND CENTER' }
  }
};
export const GROUND_TARGET = { name: 'COMMAND CENTER', alert: 'ENEMY REINFORCEMENTS ARE CLOSE', defAlert: 'OUR REINFORCEMENTS ARE CLOSE' };
const LABELS = { 1: 'AA GUN', 2: 'SHIELD GENERATOR', 3: 'COMMAND CENTER' };

// ---- the ground and the base's places on it

// Lays the ground of `setup`'s raid under its battle, whose map is `map`, and chooses where the base stands. Every page of
// the battle, and the battle's own thread, does this for itself from the same set-up and gets the same.
export async function layRaid(map, setup, maps = undefined) {
  const o = (setup.sfOptions ||= {});
  o.variant = 'ground';
  o.landMap = landMapFor(setup, map, maps);
  // (the battle's seed, or one of its own where it has none, which goes with the set-up to every page)
  o.landSeed ??= Number.isFinite(setup.seed) ? setup.seed >>> 0 : (Math.random() * 4294967296) >>> 0;
  setup.mapFile = o.landMap;
  // (where a mod's custom maps are, which a battle's own thread has not looked for yet)
  if (!o.landMap.startsWith('_')) await skirmishMaps().catch(() => null);
  const defender = o.attackerTeam === 1 ? 0 : 1,
    faction = setup.teamFactions?.[defender] || '';
  return layLand(map, o.landMap, loadMap, src => startEnvironment(src, { net: true, seed: o.landSeed }), async land => {
    await preloadModels([...baseModels([faction], land.source), ...land.objects.filter(x => isThing(x.type)).map(x => landModelOf(x.type, land.source))]);
    planBase(land, faction, defender === 0 ? -1 : 1, o.landSeed);
    standThings(land, getModelData);
  });
}

// Where the base of the side `side` of the middle (-1 or 1) stands: land.plan, with its ground made level, and what only
// stands about it (land.base).
export function planBase(land, faction, side, seed) {
  land.seed = seed >>> 0;
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const face = side > 0 ? Math.PI : 0,
    sites = { 1: [], 2: [], 3: [] },
    placed = [],
    types = baseTypes(faction, land.source),
    // (either side of the middle, by the seed)
    way = rnd() < 0.5 ? -1 : 1;
  for (const stage of [3, 2, 1]) {
    const S = RAID.stages[stage];
    if (types[stage]) sizeUp(types[stage], db.type(baseOf(faction)[stage - 1]), S.wide);
    // (level for the whole of it, and for the shield's edge)
    const r = Math.max(S.level, spread(types[stage], land) + 60, stage === 3 ? domeOf(types[3], { x: 0, y: 0 }, 0).r + 40 : 0);
    for (const [u, v] of S.at) {
      const p = siteNear(land, side * land.halfX * u, way * land.halfY * v, r * 1.3, placed, rnd);
      land.level(p.x, p.y, r);
      sites[stage].push(p);
      placed.push(Object.assign(p, { r }));
    }
  }
  const at = sites[3][0];
  land.dome = domeOf(types[3], at, land.heightAt(at.x, at.y));
  // the rest of the base, which is only there to be seen (and flown into), round its command center
  const around = types.around;
  const stood = [];
  land.base = around.map((type, k) => {
    // (where the ground is nearest the center's own height, which it is brought to; or further out, at its own height:
    // on one brought up a long way it would stand on a knob)
    const r = Math.max(150, spread(type, land) + 60),
      middle = placed[0].r;
    let x = 0,
      y = 0,
      to = null,
      least = Infinity;
    for (let n = 0; n < 60; n++) {
      const near = n < 30,
        a = face + Math.PI + (k - (around.length - 1) / 2) * 1.1 + (rnd() - 0.5) * 1.4,
        d = near ? land.dome.r + Math.max(230, r + 60) + rnd() * 120 : middle * 1.35 + r + 20 + rnd() * 260,
        px = at.x + Math.cos(a) * d,
        py = at.y + Math.sin(a) * d;
      let bad = 0.5 * roughness(land, px, py, r * 1.5) + (near ? Math.abs(land.heightAt(px, py) - land.dome.z) : 15);
      for (const p of stood) bad += Math.max(0, p.r + r - Math.hypot(px - p.x, py - p.y));
      for (const p of placed) if (p !== at) bad += Math.max(0, p.r * 1.35 + r - Math.hypot(px - p.x, py - p.y));
      if (bad < least) (least = bad), (x = px), (y = py), (to = near ? land.dome.z : null);
    }
    land.level(x, y, r, true, to);
    stood.push({ x, y, r });
    return { type, x, y, z: land.heightAt(x, y), heading: face };
  });
  land.plan = { base: at, face, sites };
  // (each building to destroy, on every page: its place, its state (`alt`, one of its models: 0 new, 3 a wreck) and
  // whether it is gone: tendBase)
  land.standing = [1, 2, 3].flatMap(stage =>
    types[stage] ? sites[stage].map(p => ({ stage, faction, type: types[stage], land: db.type(baseOf(faction)[stage - 1]), x: p.x, y: p.y, z: land.heightAt(p.x, p.y), heading: face, unit: null, alt: 0, gone: false, missed: 0 })) : []
  );
}

// Keeps up with the raid's buildings in `world`, on the battle's own thread and on every page of it: each looks as
// damaged as it is, and is solid as it looks, and a destroyed one's wreck stays.
export function tendBase(world) {
  const land = world.sfLand;
  if (!land?.standing) return;
  for (const s of land.standing) {
    if (s.gone) continue;
    if (!s.unit) {
      s.unit = world.units.find(u => u.sfGround === s.stage && !u.dead && Math.abs(u.x - s.x) + Math.abs(u.y - s.y) < 20) || null;
      if (s.unit) (land.raid ||= []).includes(s.unit) || land.raid.push(s.unit);
      // (a page that joins late never sees one that went before)
      else if (world.units.some(u => u.isFighter) && ++s.missed > 20) s.gone = true;
    }
    const u = s.unit,
      model = getModelData(s.type.str('Space_Model_Name'));
    if (u?.dead) s.gone = true;
    else if (u && s.stage === 1) gunStep(world, u);
    const at = s.land.list('Land_Damage_Thresholds').map(Number),
      to = s.land.list('Land_Damage_Alternates').map(Number),
      left = s.gone ? 0 : u ? u.health / u.maxHealth : 1;
    let k = 0;
    while (k + 1 < at.length && left <= at[k + 1]) k++;
    const alt = to[k] || 0,
      made = alt && model?.meshes.some(m => new RegExp('_ALT' + alt + '(?!\\d)', 'i').test(m.name)),
      shows = made ? alt : 0;
    if (u && !s.gone && (u._shape === undefined || s.alt !== shows)) u._shape = landSolidOf(model, shows);
    s.alt = shows;
    // (a gun has no wreck of its own to leave)
    if (s.gone && made) land.things?.put({ type: s.land, name: s.land.name, x: s.x, y: s.y, z: s.z, rot: [0, 0, (s.heading * 180) / Math.PI], scale: s.type.num('Scale_Factor', 1) }, landSolidOf(model, shows));
  }
  // the shield falls with the last of its generators, and nothing hurts what it covers before then
  const D = land.dome,
    centre = land.standing.find(s => s.stage === 3);
  D.left = land.standing.filter(s => s.stage === 2 && !s.gone).length;
  D.up = D.left > 0 && !centre?.gone;
  if (centre?.unit && !world.netCopy) centre.unit.invulnerable = D.up;
}

// Makes raid building `type` `wide` units across, if the game's own (`land`) is smaller; any mod's, however it is scaled.
function sizeUp(type, land, wide) {
  const box = landSolidOf(getModelData(type.str('Space_Model_Name')))?.box,
    scale = land.num('Scale_Factor', 1),
    // (a slim tower goes by its height)
    is = box ? Math.max(box[3] - box[0], box[4] - box[1], box[5]) * scale : 0;
  type.props.set('scale_factor', [String(is > 0 ? scale * Math.max(1, Math.min(4, wide / is)) : scale)]);
  // (a command center no larger than the largest shield there may be over it)
  const { most } = RAID.dome,
    r = wide ? 0 : domeOf(type, { x: 0, y: 0 }, 0).r;
  if (r > most) type.props.set('scale_factor', [String((scale * most) / r)]);
  // (numbers are read once)
  type._num = type._raw = undefined;
}

// How far building `type` reaches over the ground from its middle.
function spread(type, land) {
  const shape = type && landSolidOf(getModelData(type.str('Space_Model_Name') || landModelOf(type, land.source)));
  return shape ? footOf(shape).wide * type.num('Scale_Factor', 1) : 0;
}

// The shield over command center `type` at `at`: a ball about its foot, clear of the whole of it. `up` while any of the
// `of` generators stand, `left` of them.
function domeOf(type, at, z) {
  const shape = type && landSolidOf(getModelData(type.str('Space_Model_Name'))),
    b = shape?.box || [-100, -100, 0, 100, 100, 60],
    k = type ? type.num('Scale_Factor', 1) : 1,
    // (one stray piece of a model is no reason for a shield twice the size)
    far = Math.min(Math.hypot(Math.max(-b[0], b[3]), Math.max(-b[1], b[4]), Math.max(0, b[5])), shape ? wholeOf(shape) * 1.2 : Infinity) * k;
  return { x: at.x, y: at.y, z, r: Math.max(RAID.dome.least, far * RAID.dome.room), up: true, left: RAID.stages[2].at.length, of: RAID.stages[2].at.length };
}

// How uneven the ground is within `r` of (x, y): the most it differs from its middle, much worse where it is water.
function roughness(land, x, y, r) {
  const z = land.heightAt(x, y);
  let most = 0;
  for (let a = 0; a < 12; a++)
    for (const d of [0.5, 1]) {
      const px = x + Math.cos((a * Math.PI) / 6) * r * d,
        py = y + Math.sin((a * Math.PI) / 6) * r * d,
        h = land.heightAt(px, py);
      most = Math.max(most, Math.abs(h - z));
      if (land.water !== null && h < land.water + 6) most += 60;
    }
  return most;
}

// The most level, dry place about (x, y) for a building needing `r` of it, well away from those already `placed`.
function siteNear(land, x, y, r, placed, rnd) {
  let best = null,
    least = Infinity;
  for (let k = 0; k < 90; k++) {
    const px = x + (rnd() - 0.5) * 2 * RAID.about * land.halfX,
      py = y + (rnd() - 0.5) * 2 * RAID.about * land.halfY;
    let bad = roughness(land, px, py, r);
    // (nor on the top of a hill, which would be cut to a stand for it)
    let about = 0;
    for (let a = 0; a < 8; a++) about += land.heightAt(px + Math.cos((a * Math.PI) / 4) * r * 2, py + Math.sin((a * Math.PI) / 4) * r * 2) / 8;
    bad += 0.7 * Math.max(0, land.heightAt(px, py) - about);
    // (in a city, on a square or a wide street)
    if (land.city) bad += 3 * Math.max(0, r + 60 - land.city.room(px, py));
    for (const p of placed) bad += Math.max(0, RAID.apart - Math.hypot(p.x - px, p.y - py));
    if (bad < least) {
      least = bad;
      best = { x: px, y: py };
    }
  }
  return best;
}

export const landRaidMethods = {
  // ---- the base

  setupGround(st) {
    const land = this.world.sfLand,
      B = baseTypes(st.team.factionName || '', land.source),
      { base: at, face, sites } = land.plan,
      tough = raidFor(RAID.tough, this.otherTeam(st), st) ?? 1;
    st.base = at;
    st.ground = { 1: [], 2: [], 3: [] };
    for (const stage of [3, 2, 1])
      for (const p of sites[stage]) {
        const u = B[stage] && this.world.spawn(B[stage], st.owner, p.x, p.y, face);
        if (!u || u.isSquad) continue;
        u.z = land.heightAt(p.x, p.y);
        u.noGarrison = true;
        u.sfRole = 'ground';
        u.sfGround = stage;
        u.sfNoHp = true;
        u.hpDies = false;
        u.maxSpeed = u.turnRate = 0;
        u.maxHealth = u.health = RAID.stages[stage].hull * tough;
        u.maxShield = u.shield = 0;
        // (solid as it is drawn)
        u._shape = landSolidOf(getModelData(B[stage].str('Space_Model_Name')));
        u.syncObj?.();
        st.ground[stage].push(u);
      }
    land.raid = [1, 2, 3].flatMap(k => st.ground[k]);
    st.target = st.ground[3][0] || null;
    this.holdGround(st);
    tendBase(this.world);
  },

  // A building that is not this stage's yet cannot be destroyed, and the defenders come in behind this stage's.
  holdGround(st) {
    const land = this.world.sfLand,
      side = st.index === 0 ? -1 : 1,
      now = this.groundShips(st);
    for (const stage of [1, 2, 3]) for (const u of st.ground[stage]) u.sfHullFloor = stage > this.dsPhase && stage < 3 ? 0.85 : stage === 3 ? 0.002 : 0;
    if (!now.length) return;
    const x = now.reduce((s, u) => s + u.x, 0) / now.length,
      y = now.reduce((s, u) => s + u.y, 0) / now.length;
    st.stageAnchor = { x: side * land.halfX, y: y * 0.5, heading: st.anchor.heading };
    st.midAnchor = { ...st.midAnchor, x: x + side * 900, y };
  },

  groundShips(def, stage = this.dsPhase) {
    return (def.ground?.[stage] || []).filter(live);
  },

  // The markers of this stage's buildings, for a side attacking them (`foe`) or guarding them.
  groundMarks(foe) {
    // (big, for its dark edge, to be read against bright ground; an arrow to the first when that is out of view)
    return this.deepStrikeShips().map((u, k) => ({
      x: u.x,
      y: u.y,
      z: u.z + (u.hitC || 30),
      label: foe ? LABELS[u.sfGround] : 'PROTECT',
      color: foe ? '#ff6a48' : '#7dff9c',
      big: true,
      half: reachOf(u),
      plate: true,
      edge: k === 0
    }));
  },

  // ---- coming and going

  // How a craft comes in and leaves (the cutscenes ask this): it is in sight all the way, with no flash.
  travel(u) {
    if (!this.world.sfLand) return null;
    return {
      shown: 0,
      done: FLY_IN,
      leaves: FRAMES / FPS,
      slow: false,
      flash: false,
      place: (c, t) => {
        const h = c.hyper;
        if (!h?.fly) return { x: c.x, y: c.y };
        const s = h.fly * t;
        return { x: c.x + Math.cos(h.h) * s, y: c.y + Math.sin(h.h) * s };
      }
    };
  },

  // Where a squadron crosses its side's edge, heading for the base, clear of the hills and all else in front of it.
  // (`from`: over one of the edges beside that, this far from the building, when its own edge is further)
  landLaunch(st, from = 0) {
    const w = this.world,
      land = w.sfLand,
      side = st.index === 0 ? -1 : 1,
      now = this.deepStrikeShips(),
      base = this.deepStrikeSides().def?.base || { x: 0, y: 0 };
    return this.safestPoint(st, k => {
      // (toward one of this stage's buildings)
      const to = now.length ? now[Math.floor(simRandom() * now.length)] : base;
      if (from && Math.abs(side * land.halfX - to.x) > from) {
        const y = ((Math.abs(to.y) > 400 ? to.y : simRandom() - 0.5) < 0 ? -1 : 1) * land.halfY,
          x = to.x + side * Math.sqrt(Math.max(0, from * from - (y - to.y) ** 2)) + (simRandom() * 2 - 1) * 500,
          heading = Math.atan2(to.y - y, to.x - x);
        return { x, y, z: this.clearHeight(x, y, heading), heading };
      }
      const x = side * land.halfX,
        y = clamp(to.y * 0.6 + (simRandom() * 2 - 1) * land.halfY * (RAID.along + k * 0.03), 400 - land.halfY, land.halfY - 400),
        heading = Math.atan2(to.y - y, to.x - x);
      return { x, y, z: this.clearHeight(x, y, heading), heading };
    });
  },

  // A height clear of the ground and of all that stands on it, for a whole squadron, from where it starts on its way in
  // over (x, y) to well past there.
  clearHeight(x, y, heading) {
    const land = this.world.sfLand,
      c = Math.cos(heading),
      s = Math.sin(heading);
    let z = -Infinity;
    for (let d = -600; d <= 1500; d += 100) z = Math.max(z, land.floorAt(x + c * d, y + s * d));
    const open = h => [-110, -55, 0, 55, 110].every(o => land.hit(x - c * 600 - s * o, y - s * 600 + c * o, h, x + c * 1500 - s * o, y + s * 1500 + c * o, h) < 0);
    for (let k = 0; k < 12 && !open(z - 15); k++) z += 45;
    return z;
  },

  // Squadron or craft `e`, just given its jump (sffleet.js jumpIn), flies in instead. A pilot's own (`own`) has its other
  // craft beside and a little ahead of the pilot's, in their view.
  flyInstead(e, own) {
    const crew = (e.isSquad ? e.fighters : [e]).filter(u => u.hyper),
      lead = crew[0];
    if (!lead) return;
    const { h: heading, tx, ty } = lead.hyper,
      c = Math.cos(heading),
      s = Math.sin(heading),
      land = this.world.sfLand,
      fly = Math.min(...crew.map(f => Math.max(90, (f.maxSpeed || 150) * RAID.pace)));
    // (over the edge at its place in the squadron, and on from there)
    let ahead = -Infinity;
    crew.forEach((u, k) => {
      const h = u.hyper;
      if (own && k && u.isFighter) {
        const pair = Math.ceil(k / 2),
          fwd = 40 + pair * 32,
          out = (k % 2 ? 1 : -1) * (10 + pair * 26);
        h.tx = tx + c * fwd - s * out;
        h.ty = ty + s * fwd + c * out;
        u.z = lead.z + 2 + pair * 3;
        // (they keep these places a little after the pilot takes over, then leave one after another: peelOff)
        h.slot = { x: fwd, y: out, z: 2 + pair * 3, wait: RAID.keep + (k - 1) * RAID.next };
      }
      // how far back along its way the edge is
      const out = (at, half, v) => (Math.abs(v) < 0.05 ? Infinity : Math.max(0, (half + at * Math.sign(v)) / Math.abs(v)));
      ahead = Math.max(ahead, Math.min(4000, out(h.tx, land.halfX, c), out(h.ty, land.halfY, s)));
    });
    // (so that the foremost of them starts outside it too)
    const more = Math.max(0, (ahead + 20) / fly - RAID.outside),
      ride = RAID.outside + more + RAID.inside;
    for (const u of crew) {
      const h = u.hyper;
      h.fly = fly;
      h.from = h.f = FRAMES - ride * FPS;
      h.h = heading;
      h.tx += c * fly * RAID.inside;
      h.ty += s * fly * RAID.inside;
      u.x = h.tx - c * fly * ride;
      u.y = h.ty - s * fly * ride;
      u.speed = fly;
      u.pitch = u.roll = 0;
      h.dark = 0;
      if (u.spawnProtectUntil) u.spawnProtectUntil += more;
      u.syncObj?.();
    }
    if (e.isSquad) e.hyper += ride - FRAMES / FPS;
  }
};

// One step of craft `u` flying in, or away for good, in `world` (sim.js updateHyper).
export function flyStep(world, u, dt) {
  const h = u.hyper;
  if (h.out) {
    // away: straight on and up, faster and faster, until the haze has it
    h.f -= dt * FPS * 0.6;
    h.fly = Math.min(620, h.fly + 90 * dt);
    h.climb = Math.min(0.32, h.climb + 0.16 * dt);
    const c = Math.cos(h.climb);
    u.x += Math.cos(h.h) * c * h.fly * dt;
    u.y += Math.sin(h.h) * c * h.fly * dt;
    u.z += Math.sin(h.climb) * h.fly * dt;
    u.pitch = h.climb;
    u.speed = h.fly;
    u.syncObj();
    if (h.f <= 0) world.leaveMap(u);
    return;
  }
  h.f += dt * FPS;
  if (!h.shown) {
    h.shown = true;
    u.obj.scale.setScalar(u.scale);
    u.obj.updateMatrix();
  }
  const left = Math.max(0, FRAMES - h.f) / FPS;
  u.x = h.tx - Math.cos(h.h) * h.fly * left;
  u.y = h.ty - Math.sin(h.h) * h.fly * left;
  u.speed = h.fly;
  u.syncObj();
  if (left > 0) return;
  if (h.slot && u.fstate) {
    u.fstate.formOff = { x: h.slot.x, y: h.slot.y, z: h.slot.z };
    u.fstate.peel = { ...h.slot, at: world.time + h.slot.wait, way: h.h };
  }
  u.hyper = null;
  u.hyperEnd = world.time;
  if (u.fstate) u.fstate.thrustSpool = u.speed;
}

// A pilot's wingman `u` after flying in beside them: its `place` beside the pilot's craft to `keep` for now, then how hard
// it may turn (`ease`, up to 1) as it leaves for a fight or for its place in the squadron. Null for any other craft.
export function peelOff(world, u) {
  const p = u.fstate?.peel;
  if (!p) return null;
  // (a pilot who turns away is let go at once, or places ahead of them would sweep across their nose)
  const lead = u.squad?.fighters[0];
  if (lead && world.time < p.at && Math.cos(lead.heading - p.way) < 0.96) p.at = world.time;
  const t = world.time - p.at;
  if (t >= RAID.peel) {
    u.fstate.peel = null;
    return null;
  }
  return { place: p, keep: t < 0, ease: t < 0 ? 1 : 0.3 + (0.7 * t) / RAID.peel };
}

// Craft `u` of a pilot's squadron, heading for `g`, goes round its pilot's craft `lead` and not through it on its way from
// a place ahead of them to one behind: aside, on the side it is on, the harder the nearer it is.
const ROOM = 85;
export function roomBeside(u, lead, g) {
  const dx = u.x - lead.x,
    dy = u.y - lead.y,
    dz = (u.z || 0) - (lead.z || 0),
    d = Math.hypot(dx, dy, dz);
  if (d >= ROOM) return;
  const c = Math.cos(lead.heading),
    s = Math.sin(lead.heading),
    b = dy * c - dx * s,
    side = (Math.abs(b) > 2 ? Math.sign(b) : u.id % 2 ? 1 : -1) * (1 - d / ROOM) * 420;
  g.x -= s * side;
  g.y += c * side;
  g.z += (dz < 0 ? -0.2 : 0.3) * Math.abs(side);
}

// How black the pilot's view is as their craft `lead` comes in (0 to 1): black, then up out of it.
export function arrivalBlack(lead, time) {
  const h = lead && !lead.dead && lead.hyper;
  if (!h?.fly || h.out || h.holdUntil > time) return 0;
  const k = clamp(((h.f - h.from) / FPS - 0.2) / 0.9, 0, 1);
  return 1 - k * k * (3 - 2 * k);
}
