import { hasShadowVolume } from '../alo.js';
import { stepScriptedShips } from './shipcontrol.js';
import { battleEra, spaceLoadout } from './battleera.js';
import { placeAddedBones } from './addedbones.js';
import { revealApplies } from './fogreveal.js';
import { absorb, recharge, sharesOf, strengthen } from './shieldsides.js';
import { addEffect, addScriptedWreck, isEffectType, stepScriptObjects } from './scriptobjects.js';
import { leaveWreck, stepWrecks, stopShot, wreckBlocks, wreckStrike } from './wrecks.js';
import { groundInFront, isBehindGround, isOnGround } from './groundhits.js';
import {
  isBehindPortal,
  isPartBehind,
  isPartlyThrough,
  leaveStep,
  levelOut,
  portalLeft,
  portalOf,
  portalRate,
  strikeThrough
} from './portalrules.js';
import { takeAway } from './shipcourse.js';
import { flyIn, flyStep } from './groundarrival.js';
import { credit, noteHit } from './shiprecords.js';
import { ScanAhead } from './scanjobs.js';
import { topUpSpaceCredits, battlePopulationLifted, liftSpacePopulationCaps } from './cheats.js';
import { TacticalMarker } from './tacticalobjects.js';
import { FighterMoves } from './fightermoves.js';
import { GroundFlight } from './groundflight.js';
import { cruisePilot, cruisingOf } from './pilotcruise.js';
import { FighterDecisions } from './fighterdecisions.js';
import { startFlight, playFlight, predictFlight, noteCourse, leftCourseAt } from './spaceflight.js';
import { wrapAngle as wrapAngleShared } from './fighterflight.js';
import { hardpointModes, hardpointDelays, modeAllows, modeDelay, rechargeDelay } from './firemodes.js';
import { ProjectileMods } from './projectilemods.js';
import { survivorPicks } from './survivors.js';
import { unitTeamColor } from './teamcolor.js';
import * as THREE from '../../vendor/three/build/three.module.js';
import { applyMapAI } from '../ted.js';
import { ARMOR_REDUCED_HIT, db, SPAWN_TIERS, particleFile } from '../gamedata.js';
import { Pathfinder, layerMask, ASTEROID_LAYERS } from './pathfind.js';
import { prioritySet, priorityOf, setOf } from './priorities.js';
import { BountyBook, bountyValue } from './bounty.js';
import { losingSideBonus } from './losingbonus.js';
import { getModelData, buildModel, flattenModel, PartGroup } from '../model.js';
import { flyCourse } from './shipcourse.js';
import { boltSize, boltSpeed } from './boltspeeds.js';
import { isLockCut } from './locksight.js';
import { keepInSight, sightOf, torpedoAtShip } from './missilesights.js';
import { HitGrid } from './hitgrid.js';
import { Shot, ShotStore, SHOT_PLAIN, SHOT_GENERAL } from './shots.js';
import { getALA, animName, AnimState } from '../ala.js';
import {
  parseAbilities,
  autoSpecials,
  attachAbilities,
  tickAbilities,
  useAbility,
  refreshMods,
  addStatus,
  aiUseAbilities,
  inRange
} from './abilities.js';
import { simRandom } from './simrandom.js';
import { deathBlast, projectileDamageDelay } from './deathprojectiles.js';
import { diminishedHit, normalDamage } from './diminishing.js';
import { tacticalCost, padCost, buildListTag, runsAutomatically, HEAL_DEFAULT_STYLE } from './tacticalrules.js';
import { collisionOf, extentBoxOf, meshHit } from './collmesh.js';
import {
  CAT,
  categoryOf,
  aimsOff,
  intercept,
  inaccuracy as offAim,
  turnToward,
  rocketPath,
  pathAt,
  sweep,
  sweepBox,
  leadCircle
} from './projflight.js';
import { fireNum, startingWeapon, fireSound, weaponFireSound, fixedMuzzle, swapMode } from './weaponswap.js';
import { leadPoint, fieldPassed, mergeWings, recheckForces, wingSpeed, dropEscort } from './orders.js';
import { basisOf } from '../particlesim.js';
import { emitterPoints } from './emitterpoints.js';
import { unitNameFor } from './unitnames.js';
import { CombatMods, MOD, SPACE, bonusSourceDefs, bonusTypeFits, bonusOwnerFits } from './combatmods.js';
import { powerOn } from './battlepowers.js';
import { missileReach } from './battleweather.js';
import { canAimAt } from './closedtargets.js';
import { flightsOf, squadronLost, standsForSquadron } from './singleunits.js';
export const spacePop = t =>
  t.has('Space_Override_Population_Value') ? t.num('Space_Override_Population_Value', 0) : t.num('Population_Value', 0);

export const reinforcePop = t => Math.trunc(spacePop(t) + 0.5);

export const LOGIC_FPS = 30;

export function stationLevel(unit) {
  const base = unit.type.num('Base_Level', 0),
    hps = unit.hardpoints.filter(h => h.destroyable),
    total = hps.length,
    gone = hps.filter(h => !h.alive).length;
  if (!total || base > total) return base;
  if (gone >= total) return 0;
  return Math.max(0, Math.min(base, base - Math.trunc((gone * base) / total)));
}

// The station level a computer player goes by: it falls with the lost hard points, and a station that has no
// smaller station of that level to fall back to counts as none at all.
export function standingStationLevel(unit) {
  if (!unit || unit.dead || !(unit.health > 0)) return 0;
  const level = stationLevel(unit);
  let type = unit.type;
  for (const seen = new Set(); type && !seen.has(type); type = db.type(type.str('Prev_Level_Base').trim())) {
    if (type.num('Base_Level', 0) === level) return level;
    seen.add(type);
  }
  return 0;
}
const PROBE_CELL = 1024,
  PROBE_PAD = 80;
const _seek = { p: null, best: null, bi: 0, bd: 0 },
  _nearCap = [],
  byGridAt = (a, b) => a.gridAt - b.gridAt;
const LAUNCHES_PER_STEP = 2;
const ESCORT_SPACING = 140,
  SINGLES_PER_ROW = 12,
  SINGLES_SPACING = 45;
const ESCORT_KEEP = 400;
const ESCORT_EASE = 200;
const NO_CATS = new Set();
const UNIT_CELL = 1024,
  UNIT_PAD = 200;
const HIT_CELL = 256;
// Teams the projectile grid keeps separate lists for; the list after them holds every unit.
const HIT_TEAMS = 7;
// How a hittable unit is tested against a shot's step.
const HIT_SPHERE = 0,
  HIT_BOX = 1,
  HIT_MESH = 2;
// What the shot step keeps for each hittable unit of a step: where it is, how far it reaches, and its hit shape.
function hitNumbersFor(room) {
  const numbers = {};
  for (const name of ['x', 'y', 'z', 'reach', 'radius', 'ball', 'meshReach', 'boxX', 'boxY', 'boxZ', 'boxHeading', 'boxA', 'boxB', 'boxC'])
    numbers[name] = new Float64Array(room);
  numbers.shape = new Uint8Array(room);
  numbers.ownList = new Int32Array(room);
  return numbers;
}
const ATTACKER_DECAY_FRAMES = 150;
const VIS_CELL = 512;
const FIELD_CELL = 1024;
const NO_FIELDS = Object.freeze([]);
const DOG_CELL = 400,
  DOG_NEAR = 80000,
  PAIR_TIME = 10,
  PAIR_CONE = Math.PI / 2,
  RUN_CONE = Math.PI / 4,
  IDLE_NEAR = 90,
  IDLE_SLOT_REACHED = 20,
  IDLE_CELL = 120;
const DEG = Math.PI / 180;
const FACE_SLACK = 10 * DEG;
const _dc = { x: 0, y: 0 };
const TAU = Math.PI * 2;
export const SHIELD_FLASH = 0.1,
  SHIELD_FADE = 0.28;

export const wrapAngle = wrapAngleShared;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + simRandom() * (b - a);
const dist2 = (a, b) => {
  const dx = a.x - b.x,
    dy = a.y - b.y;
  return dx * dx + dy * dy;
};

export const spaceHealthMultiplier = () => db.constants.num('Object_Max_Health_Multiplier_Space', 1);
export const spaceHullHealth = (type, none = 100) => type.num('Tactical_Health', none) * spaceHealthMultiplier();
const unit3 = (x, y, z) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
function frameOf(e, scale, b) {
  const X = unit3(-e[1], e[0], e[2]),
    Y = unit3(-e[5], e[4], e[6]),
    Z = unit3(-e[9], e[8], e[10]);
  const m = b ? 0.5 : 1;
  return {
    ox: (-e[13] - (b ? b[13] : 0)) * m * scale,
    oy: (e[12] + (b ? b[12] : 0)) * m * scale,
    oz: (e[14] + (b ? b[14] : 0)) * m * scale,
    xx: X[0],
    xy: X[1],
    xz: X[2],
    yx: Y[0],
    yy: Y[1],
    yz: Y[2],
    zx: Z[0],
    zy: Z[1],
    zz: Z[2]
  };
}
const WEAPON_HARDPOINTS = new Set([
  'HARD_POINT_WEAPON_LASER',
  'HARD_POINT_WEAPON_MISSILE',
  'HARD_POINT_WEAPON_TORPEDO',
  'HARD_POINT_WEAPON_ION_CANNON',
  'HARD_POINT_WEAPON_MASS_DRIVER'
]);

const SIZE_CLASSES = ['FIGHTER', 'BOMBER', 'TRANSPORT', 'CORVETTE', 'FRIGATE', 'CAPITAL', 'SUPER', 'STRUCTURE'];

// Space Battlefront mode's Fighter size setting: fighters and bombers draw, hit and collide this many times their
// data size (world.craftScale). Mods that build fighters to true scale beside their capital ships (the Remake's
// TIE is about 1/144 of a Star Destroyer, the base game's about 1/42) are hard to follow from a chase camera.
export function craftScaleFor(world, type) {
  const k = world && world.craftScale;
  if (!(k > 0) || k === 1 || !type.behaviors().has('FIGHTER_LOCOMOTOR')) return 1;
  const c = sizeClass(type);
  return c === 'FIGHTER' || c === 'BOMBER' ? k : 1;
}
// The scale a type is drawn at in this battle: its true size where the mode has those (truesizes.js).
export const scaleIn = (world, type) => world?.trueSizes?.scaleOf(type) || type.num('Scale_Factor', 1) * craftScaleFor(world, type);

export function sizeClass(type) {
  const cats = type.categories();
  for (const c of SIZE_CLASSES) if (cats.has(c)) return c;
  const sc = type.str('Ship_Class').toUpperCase();
  return SIZE_CLASSES.includes(sc) ? sc : 'FRIGATE';
}

// A unit still out in hyperspace: before its arrival streak shows it is not in the battle (it cannot be seen,
// targeted or hit). Once it shows (HYPER.show) it fights while it finishes the jump.
// Nor is one whose middle is still behind its portal, as that is where it is aimed at (portalrules.js).
export const inJump = o => !!o.hyper && (!o.hyper.shown || isBehindPortal(o, o.x, o.y));
// Units are more vulnerable right after they are brought in (GameConstants: "Units are more vulnerable right after
// being unloaded"). The engine gives each reinforcement, and each member of a reinforced squadron, a timed DEFENSE
// combat modifier named "Elevated_Vulnerability" of Space_Elevated_Vulnerability_Factor for
// Space_Elevated_Vulnerability_Duration seconds (land: Elevated_Vulnerability_*), in stacking category 0, from the
// moment it is created, in the same place the Defense_Bonus_Percentage of a combat bonus goes. Take_Damage scales
// damage by (1 + attacker damage bonus) * (1 - target defense bonus), the rule bonus.defense already
// follows, so a factor of -2.0 (Thrawn's Revenge) is 3x damage and -3.0 (FoC) 4x. The values the engine's
// GameConstants constructor sets when the tags are missing are 15 s and -3.0.
// The battle keeps it beside the unit's combat modifiers (unit.vulnerable), not in them, because only damage reads
// it and the page mirror does not deal damage; arrivalDefense adds it to the DEFENSE sum the way CombatMods does.
export function elevatedVulnerability(land = false) {
  const c = db.constants,
    pre = land ? '' : 'Space_';
  return { duration: c.num(pre + 'Elevated_Vulnerability_Duration', 15), factor: c.num(pre + 'Elevated_Vulnerability_Factor', -3) };
}
const noVulnerability = new WeakMap();
// A type's Battlefield_Modifier_Ability with Disable_Reinforcement_Vulnerability: null, or whether it covers allies.
function disablesReinforcementVulnerability(type) {
  if (!type || typeof type.sub !== 'function') return null;
  if (noVulnerability.has(type)) return noVulnerability.get(type);
  const yes = v => /^(yes|true)$/i.test(String(v || '').trim());
  let out = null;
  for (const node of type.sub('Abilities').flatMap(a => a.all('Battlefield_Modifier_Ability')))
    if (yes(node.val('Disable_Reinforcement_Vulnerability'))) out = { allies: !!(out?.allies || yes(node.val('Apply_To_All_Allies'))) };
  noVulnerability.set(type, out);
  return out;
}
// The defense damage factor (1 - DEFENSE sum) with one more DEFENSE modifier of `value` in stacking category `key`:
// per category the highest value counts (own and shared lists alike), the categories add up in key order, and the
// sum is held to the DEFENSE limits of combatmods.js (no floor, 0.75 at most).
export function arrivalDefense(m, key, value) {
  const mine = m ? m.lists[MOD.DEFENSE] : null,
    shared = m ? m.shared(MOD.DEFENSE) : null,
    other = shared && shared.size ? shared.lists[MOD.DEFENSE] : null;
  const keys = new Set([key]);
  if (mine) for (const k of mine.keys()) keys.add(k);
  if (other) for (const k of other.keys()) keys.add(k);
  let sum = 0;
  for (const k of [...keys].sort((a, b) => a - b)) {
    let best = k === key ? value : -Infinity;
    for (const list of [mine && mine.get(k), other && other.get(k)]) if (list) for (const x of list) if (x.value > best) best = x.value;
    sum += best;
  }
  return 1 - Math.min(sum, 0.75);
}

export function hiddenInJump(e) {
  const h = (e.isSquad ? e.fighters[0] : e)?.hyper;
  return !!h && !h.shown;
}

export function directState() {
  return {
    turn: 0,
    throttle: 0,
    firing: false,
    target: null,
    spot: {
      x: 0,
      y: 0,
      z: 0,
      dead: false,
      free: true,
      hitRadius: 0,
      heading: 0,
      speed: 0,
      sizeClass: '',
      player: { id: -1, team: { id: -1 } },
      type: { name: '', categories: () => NO_CATS }
    }
  };
}

export function footprintOf(type) {
  if (type._footprint !== undefined) return type._footprint;
  const scale = type.num('Scale_Factor', 1),
    soft = type.num('Custom_Soft_Footprint_Radius', 0);
  let r = soft > 0 ? soft * scale : 0;
  if (!r) {
    const data = getModelData(type.str('Space_Model_Name'));
    for (const m of data ? data.meshes : [])
      if (m.bbox && !m.hidden) r = Math.max(r, Math.hypot(Math.max(-m.bbox[0], m.bbox[3]), Math.max(-m.bbox[1], m.bbox[4])) * scale);
    if (!data) r = type.has('Squadron_Units') ? 40 : 0;
  }
  if (r > 0 || !type.str('Space_Model_Name')) type._footprint = r || 40;
  return r || 40;
}

// A build pad raises what it builds in place. Besides pads without health of their own and types named as pads, any
// fixed object whose build lists hold under-construction types (Tactical_Buildable_Constructed) is one, such as a
// mod's orbital turret station that inherits a satellite pad under another name. A space station or a ship that
// builds defenses around itself (Alliance Rebellion's stations and construction ships) stays a fighting unit: it
// can be targeted and it keeps its side in the battle.
const SHIP_LOCOMOTORS = ['STARSHIP_LOCOMOTOR', 'SIMPLE_SPACE_LOCOMOTOR', 'FIGHTER_LOCOMOTOR'];
const buildPadTypes = new WeakMap();
const isSpaceStationType = (type, behaviors) => type.tag.toLowerCase() === 'starbase' || behaviors.has('DUMMY_STAR_BASE');
export function isBuildPadType(type, behaviors = type.behaviors()) {
  if (type.name.toUpperCase().endsWith('_PAD')) return true;
  if (!behaviors.has('TACTICAL_BUILD_OBJECTS')) return false;
  if (!type.has('Tactical_Health')) return true;
  if (isSpaceStationType(type, behaviors) || SHIP_LOCOMOTORS.some(locomotor => behaviors.has(locomotor))) return false;
  let pad = buildPadTypes.get(type);
  if (pad === undefined) {
    pad = ['Tactical_Buildable_Objects_Campaign', 'Tactical_Buildable_Objects_Multiplayer'].some(tag =>
      type
        .list(tag)
        .flatMap(entry => entry.split(/[\s,]+/))
        .some(name => !!name && !db.faction(name) && !!db.type(name)?.has('Tactical_Buildable_Constructed'))
    );
    buildPadTypes.set(type, pad);
  }
  return pad;
}

export function buildListFor(type, factionName) {
  const out = [];
  let current = null;
  for (const tok of type.list(buildListTag())) {
    if (db.faction(tok)) {
      current = tok.toUpperCase();
      continue;
    }
    if (current === factionName.toUpperCase()) {
      const t = db.type(tok);
      if (t) out.push(t);
    }
  }
  return out;
}

export { particleFile };

const HEAL_PARTICLE_SECONDS = 1;

const xmlList = (node, tag) =>
  node
    .val(tag)
    .split(/[\s,|]+/)
    .filter(Boolean);

function lightFlashOf(node, side) {
  if (!/^color_flash$/i.test(node.val(side + '_Light_Effect_Type'))) return null;
  const color = xmlList(node, side + '_Light_Effect_Color').map(Number);
  if (color.length < 3 || !color.slice(0, 3).every(Number.isFinite)) return null;
  return {
    color: color.slice(0, 3),
    seconds: node.num(side + '_Light_Effect_Duration', 0.5),
    pulses: Math.max(1, node.num(side + '_Light_Effect_Pulse_Count', 1))
  };
}

function healFeedbackLook(node, side) {
  const particle = particleFile(node.val(side + '_Particle_Effect')),
    flash = lightFlashOf(node, side);
  return particle || flash ? { particle, bones: xmlList(node, side + '_Particle_Bone_Name'), flash } : null;
}

export const buildCost = (t, faction = null) =>
  t.has('Tactical_Build_Cost_Multiplayer') || t.has('Tactical_Build_Cost_Campaign')
    ? faction
      ? padCost(t, faction)
      : tacticalCost(t)
    : t.num('Build_Cost_Credits', 0);
export const buildTime = t => t.num('Tactical_Build_Time_Seconds', t.num('Build_Time_Seconds', 10));
export const isSquadronType = t => t.has('Squadron_Units');

// A TED already includes the space layer in its world coordinates. A standalone fighter
// uses a squad wrapper for orders but has no formation height to add to its map position.
export function placeMapShip(entity, placement, tilt = null) {
  applyMapAI(entity, placement);
  const height = placement.pos[2];
  if (entity.isSquad) {
    if (isSquadronType(entity.type)) return;
    entity.flightHeight = height;
  }
  const ship = entity.isSquad ? entity.fighters[0] : entity;
  if (!ship) return;
  ship.z = height;
  tilt?.(ship, placement);
  ship.syncObj();
}

export const isCompanyType = t => t.has('Company_Units');
export function companySpaceUnits(type) {
  const out = [];
  const add = n => {
    const t = db.type(n);
    if (t && (t.has('Space_Model_Name') || t.has('Squadron_Units')) && !out.includes(t)) out.push(t);
  };
  for (const n of type.list('Company_Units')) {
    const hero = db.type(n);
    if (hero) {
      add(hero.str('Unique_Space_Unit'));
      add(n);
    }
  }
  if (!out.length) for (const n of type.list('Company_Transport_Unit')) add(n);
  return out;
}

export const isUpgradeType = t => t.tag.toLowerCase() === 'upgradeobject';

export function modelsForType(type, factions = null, out = new Set(), seen = new Set(), later = null) {
  if (!type || seen.has(type)) return out;
  seen.add(type);
  const m = type.str('Space_Model_Name');
  if (m) out.add(m);
  for (const hpName of type.list('HardPoints')) {
    const hp = db.hardpoint(hpName);
    if (!hp) continue;
    if (hp.str('Model_To_Attach')) out.add(hp.str('Model_To_Attach'));
    modelsForType(db.type(hp.str('Fire_Projectile_Type')), factions, out, seen, later);
  }
  for (const k of [
    'Squadron_Units',
    'Company_Units',
    'Company_Transport_Unit',
    'Unique_Space_Unit',
    'Create_Team_Type',
    'Projectile_Types',
    'Tactical_Buildable_Constructed',
    'Next_Level_Base',
    // for mods: what a battle script brings in for units of this type
    'Script_Spawned_Types'
  ])
    for (const n of type.list(k)) modelsForType(db.type(n), factions, out, seen, later);
  for (let n = 0; n < SPAWN_TIERS; n++)
    for (const tup of [...type.tuples('Starting_Spawned_Units_Tech_' + n), ...type.tuples('Reserve_Spawned_Units_Tech_' + n)])
      modelsForType(db.type(tup[0]), factions, out, seen, later);
  for (const tup of type.tuples('Death_Clone')) modelsForType(db.type(tup[1]), factions, out, seen, later);
  const builds = factions
    ? factions.flatMap(f => buildListFor(type, f))
    : type.list('Tactical_Buildable_Objects_Multiplayer').map(n => db.type(n));
  for (const t of builds) {
    if (!later) modelsForType(t, factions, out, seen);
    else if (t && !seen.has(t) && !later.includes(t)) later.push(t);
  }
  return out;
}

const NEBULA_KEEPS = new Set([
  'HUNT',
  'LURE',
  'LUCKY_SHOT',
  'DEPLOY_TROOPERS',
  'DEPLOY_STORMTROOPERS',
  'SELF_DESTRUCT',
  'SPRINT',
  'ION_CANNON_SHOT',
  'SPOILER_LOCK',
  'MAXIMUM_FIREPOWER',
  'MAX_FIREPOWER',
  'STIM_PACK'
]);

const isFieldType = t => t.bool('Is_Asteroid_Field') || t.bool('Is_Nebula') || t.bool('Is_Ion_Storm');
const LOOK_LAYERS = new Set(['CAPITAL', 'FRIGATE', 'CORVETTE', 'STATICOBJECT', 'SUPERCAPITAL']);
const inLookTree = t =>
  (t._look ??=
    !isFieldType(t) &&
    t
      .str('Space_Layer')
      .toUpperCase()
      .split(/[|,\s]+/)
      .some(k => LOOK_LAYERS.has(k)));
const MODE_PROXY = { pptw: ['POWER_TO_WEAPONS', 'FULL_SALVO'], prs: ['MISSILE_SHIELD'], pem: ['INVULNERABILITY'] };
const modeAbility = (type, mode) => {
  const kinds = (type._modeKinds ??= parseAbilities(type).map(d => d.kind));
  return MODE_PROXY[mode].some(k => kinds.includes(k));
};
const ambientDelay = type => {
  const lo = Math.max(0, type.num('SFXEvent_Ambient_Moving_Min_Delay_Seconds', 0)),
    hi = Math.max(0, type.num('SFXEvent_Ambient_Moving_Max_Delay_Seconds', 0));
  return hi > lo ? rand(lo, hi) : lo;
};
// A fighter-flown unit with no minimum speed (Min_Speed 0) can stand still; real fighters always keep flying.
const stopsWhenIdle = fighter => !(fighter.minSpeed > 0);
export const flownThrough = u => (u.isField ??= isFieldType(u.type) || (u.isStructure && !u.type.behaviors().has('SPACE_OBSTACLE')));

const shadowModels = new WeakMap();
const castsShadow = m => {
  if (!m) return false;
  let v = shadowModels.get(m);
  if (v === undefined) shadowModels.set(m, (v = hasShadowVolume(m)));
  return v;
};
// A point given in a unit's own frame (forward, left, up) placed in the world where the drawn model has it: leaned
// by the unit's bank, tilted by its pitch, then turned to the heading (the unit's own heading unless one is given).
// Hardpoints fire from here and are hit here, so a banking ship's guns stay on its hull.
export function placeOnUnit(unit, forward, left, up, out, heading = unit.heading, origin = unit) {
  const roll = unit.roll || 0,
    pitch = unit.pitch || 0;
  if (roll) {
    const cosRoll = Math.cos(roll),
      sinRoll = Math.sin(roll),
      leaned = left * cosRoll + up * sinRoll;
    up = up * cosRoll - left * sinRoll;
    left = leaned;
  }
  if (pitch) {
    const cosPitch = Math.cos(pitch),
      sinPitch = Math.sin(pitch),
      tilted = forward * cosPitch - up * sinPitch;
    up = forward * sinPitch + up * cosPitch;
    forward = tilted;
  }
  const cosine = Math.cos(heading),
    sine = Math.sin(heading);
  out.x = origin.x + cosine * forward - sine * left;
  out.y = origin.y + sine * forward + cosine * left;
  out.z = (origin.z || 0) + up;
  return out;
}

const _toTarget = { x: 0, y: 0, z: 0 },
  _aimed = { x: 0, y: 0, z: 0 };

const unitDirection = (x, y, z) => {
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
};

// Turns a point about an axis (a unit vector) through a pivot by an angle, in place.
function rotateAbout(point, pivotX, pivotY, pivotZ, axisX, axisY, axisZ, angle) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const x = point.x - pivotX,
    y = point.y - pivotY,
    z = point.z - pivotZ;
  const along = (axisX * x + axisY * y + axisZ * z) * (1 - cos);
  point.x = pivotX + x * cos + (axisY * z - axisZ * y) * sin + axisX * along;
  point.y = pivotY + y * cos + (axisZ * x - axisX * z) * sin + axisY * along;
  point.z = pivotZ + z * cos + (axisX * y - axisY * x) * sin + axisZ * along;
  return point;
}

export function bankIntoTurn(unit, turn, turnRate, dt) {
  const bank = unit.bankAngle;
  if (!(dt > 0)) return;
  if (!(bank > 0) || !(unit.rollRate > 0)) {
    if (!(bank > 0)) unit.roll = 0;
    return;
  }
  // Bank_Turn_Angle is the lean at Max_Rate_Of_Turn; the lean follows how much of that rate the ship is turning at,
  // and moves at no more than Max_Rate_Of_Roll.
  const share = turnRate > 0 ? Math.min(1, Math.abs(turn) / (turnRate * dt)) : 0;
  const want = (turn >= 0 ? bank : -bank) * share;
  const step = unit.rollRate * dt;
  unit.roll = unit.roll < want ? Math.min(want, unit.roll + step) : Math.max(want, unit.roll - step);
}
const spaceSpeedFactor = () => db.constants.num('Object_Max_Speed_Multiplier_Space', 1);

function nextMuzzle(unit, weapon) {
  const { muzzles, fixed } = weapon;
  const index = fixed >= 0 ? fixed : muzzles.length ? weapon.muzzleIndex++ % muzzles.length : -1;
  return muzzles[index] || { x: unit.isFighter ? 8 : 0, y: 0, z: unit.isFighter ? 0 : unit.height * 0.5 };
}

const MISSILE_FLIES_ON = 1.27; // a missile fired from farther off flies so much farther than that, after a target that gets away

function weaponShotOptions(weapon, muzzle) {
  const category = categoryOf(weapon.proj);
  if (category !== CAT.ROCKET && category !== CAT.MPTL_ROCKET) return { range: weapon.range, damage: weapon.damage };
  // The flight around the hull can be longer than the targeting range.
  return { rocketMuzzle: muzzle, range: weapon.proj.num('Projectile_Max_Flight_Distance', weapon.range), damage: weapon.damage };
}

export function shotDamage(proj, override) {
  const d = override > 0 ? override : proj.num('Projectile_Damage', 5);
  if (d !== 0) return d;
  const blast = proj.num('Projectile_Blast_Area_Damage', 0);
  return blast > 0 && proj.num('Projectile_Blast_Area_Range', 0) > 0 ? blast : 0;
}

// Some models have their entire collision mesh above the placement point.
function rangedTargetHeight(target) {
  return target.z + (target.rangedTargetZ || 0);
}

function impactDetail(name) {
  const type = db.type(name);
  return type?.bool('Is_Decoration') ? type.num('No_Particle_Below_Detail_Level', 0) : -1;
}

function projectileEffects(projectile) {
  if (projectile._fx) return projectile._fx;
  const hit = projectile.str('Projectile_Object_Detonation_Particle');
  const armored = projectile.str('Projectile_Object_Armor_Reduced_Detonation_Particle');
  const shield = projectile.str('Projectile_Absorbed_By_Shields_Particle');
  return (projectile._fx ??= {
    hit: particleFile(hit),
    armored: particleFile(armored),
    shield: particleFile(shield),
    hitDetail: impactDetail(hit),
    armoredDetail: impactDetail(armored),
    shieldDetail: impactDetail(shield),
    endDetail: impactDetail(projectile.str('Projectile_Lifetime_Detonation_Particle')),
    sound: projectile.str('Projectile_SFXEvent_Detonate'),
    armoredSound: projectile.str('Projectile_SFXEvent_Detonate_Reduced_By_Armor')
  });
}

function destroyables(o) {
  let n = 0;
  for (const h of o.hardpoints) if (h.destroyable) n++;
  return n;
}

const isYes = v => /^(yes|true)$/i.test(String(v).trim());
function incomeModDefs(t) {
  return (t._incModDefs ??= t
    .sub('Abilities')
    .flatMap(a => a.all('Income_Stream_Mod_Ability'))
    .map(a => ({
      name: String(a.attrs.Name || '').toUpperCase(),
      mult: a.num('Income_Multiplier', 1),
      add: a.num('Income_Additive_Value', 0),
      every: a.num('Interval_Multiplier', 1),
      stack: a.val('Stacking_Category').trim(),
      source: a.val('Target_Stream_Source').trim().toUpperCase(),
      on: isYes(a.val('Initially_Enabled')),
      allied: isYes(a.val('Affects_All_Allied_Sources')),
      reverse: isYes(a.val('Reverse_Application_Logic'))
    })));
}
function incomeModOn(u, m) {
  let on = m.on;
  if (!on)
    for (const h of u.hardpoints)
      if (h.alive && h.kind === 'HARD_POINT_ENABLE_SPECIAL_ABILITY' && h.def.str('Special_Ability_Name').trim().toUpperCase() === m.name) {
        on = true;
        break;
      }
  return m.reverse ? !on : on;
}
// Who holds a capture point: a build pad's holder (or whoever stands on it), a captured object's player, else nobody.
export function captureOwner(u) {
  if (u.isPad) return u.padChild && !u.padChild.dead && u.padChild.player.id >= 0 ? u.padChild.player : u.padOwner || null;
  return u.player && u.player.id >= 0 ? u.player : null;
}

const blastTier = (d, r, tiers) => Math.max(0, Math.min(1, 1 - Math.floor(d * (tiers / r)) / (tiers + 1)));

export const spaceVictoryRelevant = type => type.bool('Victory_Relevant', false) || type.bool('Space_Victory_Relevant', false);

export class Team {
  constructor(id, factionName) {
    this.id = id;
    this.factionName = factionName;
    this.players = [];
    this.station = null;
    this.firstStation = null;
    this.spawnPoints = [];
    this.upgrades = new Set();
    this.incomeMods = [];
    this.defeated = false;
    this.bit = id >= 0 ? 1 << id : 0;
    this.mapSide = false;
  }

  // The station a skirmish begins with. One made at a team's marker counts for nothing to the computer players until
  // it is upgraded; one that stands on the map itself (every map of the first game) counts from the start.
  beginWith(station, { fromMarker = false } = {}) {
    this.station = station;
    this.firstStation = fromMarker ? station : null;
  }
}

export const HYPER = (() => {
  const ease = x => (x <= 0.5 ? (x * 4) / 3 : 2 / 3 + ((x - (x * x) / 2 - 0.5 + 0.125) * 4) / 3 / 0.5);
  const step = f =>
    f < 25 ? 0 : f < 35 ? 750 : f < 45 ? 750 - ease((f - 34) / 10) * 741.875 : f < 120 ? 8.125 : 8.125 - ease((f - 119) / 30) * 8.125;
  const gone = [0];
  for (let f = 0; f < 150; f++) gone.push(gone[f] + step(f));
  return { frames: 150, show: 35, gone, far: gone[150] };
})();

export class Player {
  constructor(id, team, { human = false, credits = 6000, color = null, popCap = 0, name = '', difficulty = 'medium', faction = '' } = {}) {
    this.id = id;
    this.team = team;
    team.players.push(this);
    // a mission ally (linktactical alliedTeam) is its own faction on the team of the side it fights beside
    this.faction = (faction && db.faction(faction)) || db.faction(team.factionName);
    this.factionName = this.faction.name;
    this.human = human;
    this.name = name || (human ? 'You' : 'Bot ' + id);
    this.difficulty = difficulty;
    this.credits = credits;
    if (color instanceof THREE.Color) this.color = color;
    else {
      const c = color || this.faction.vec('Color', [200, 200, 200]);
      this.color = new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255);
    }
    this.pop = 0;
    this.popCap = 0;
    this.popCapFixed = popCap;
    this.stats = { built: 0, lost: 0, killed: 0, earned: 0 };
    this.bounty = 0;
    this.campaignTech = undefined;
    this.creditCap = Infinity;
    this.basePos = { x: 0, y: 0 };
    this.reinforcements = [];
    this.adjust = null;
    this.aiPlayerType = null;
    this.manualStart = 0;
    this.manualSpan = 0;
  }
  get bit() {
    return this.team.bit;
  }
  get upgrades() {
    return this.team.upgrades;
  }
  get incomeMods() {
    return this.team.incomeMods;
  }
  get spawnPoints() {
    return this.team.spawnPoints;
  }
  get station() {
    return this.team.station;
  }
  get techLevel() {
    const st = this.team.station;
    let n = this.campaignTech !== undefined ? this.campaignTech : st && !st.dead ? st.type.num('Base_Level', 1) : 1;
    for (const name of this.team.upgrades) {
      const t = db.type(name);
      if (t && t.bool('Tactical_Build_Increments_Tech_Level')) n++;
    }
    return n;
  }
  set station(s) {
    this.team.station = s;
  }
  get defeated() {
    return this.team.defeated;
  }
  allied(other) {
    return !!other && other.team === this.team;
  }
}

class Hardpoint {
  constructor(unit, def) {
    this.unit = unit;
    this.def = def;
    this.kind = def.str('Type').toUpperCase();
    this.maxHealth = def.num('Health', 100) * spaceHealthMultiplier();
    this.health = this.maxHealth;
    this.alive = true;
    this.mesh = def.str('Collision_Mesh').trim().toUpperCase();
    this.route = null;
    this.canBeAimedAt = def.bool('Is_Targetable', true);
    this.destroyable = def.bool('Is_Destroyable', true);
    this.proj = db.type(def.str('Fire_Projectile_Type'));
    this.isWeapon = !!this.proj;
    this.range = def.num('Fire_Range_Distance', 0);
    this.minRange = def.num('Fire_Min_Range_Distance', 0);
    this.modes = hardpointModes(def);
    this.delays = hardpointDelays(def);
    this.coneWidth = clamp(def.num('Fire_Cone_Width', 0), 0, 360);
    this.coneHalf = Math.min(180, this.coneWidth / 2) * DEG;
    this.coneUp = Math.max(0, def.num('Fire_Cone_Height', 0) / 2) * DEG;
    this.turret = def.bool('Is_Turret') ? def.num('Turret_Rotate_Extent_Degrees', 180) * DEG : -1;
    this.frame = null;
    this.attach = null;
    this.fireYaw = 0;
    this.rechargeMin = def.num('Fire_Min_Recharge_Seconds', 2);
    this.rechargeMax = def.num('Fire_Max_Recharge_Seconds', this.rechargeMin);
    this.pulses = Math.max(1, def.num('Fire_Pulse_Count', 1));
    this.pulseDelay = def.num('Fire_Pulse_Delay_Seconds', 0);
    this.damageType = def.str('Damage_Type') || (this.proj ? this.proj.str('Damage_Type') : 'Damage_Default');
    this.projDamage = def.num('Projectile_Damage', 0);
    this.inaccuracy = new Map(def.tuples('Fire_Inaccuracy_Distance').map(([c, v]) => [c.toUpperCase(), parseFloat(v)]));
    this.fireSfx = def.str('Fire_SFXEvent');
    this.appearanceDelay = Math.max(0, Math.trunc(def.num('Projectile_Appearance_Delay_Frames', 0))) / LOGIC_FPS;
    this.restrict = new Set(def.list('Fire_Category_Restrictions').map(c => c.toUpperCase()));
    this.cooldown = rand(0, this.rechargeMax);
    this.pulsesLeft = 0;
    this.pulseTimer = 0;
    this.fireIndex = 0;
    this.forward = def.bool('Fires_Forward');
    this.target = null;
    this.targetHp = null;
    this.manual = null;
    this.manualBy = null;
    // a player at a gunner seat of the ship (Battlefront mode): aims this hardpoint while they hold the trigger
    this.gunner = null;
    this.local = { x: 0, y: 0, z: 0 };
    this.fireLocal = [];
    this.turretPivot = null;
    // how the battle last told a page that only draws it that this turret stands (spacemirror.js)
    this.toldAim = null;
    // the yaw and pitch a player's craft holds this turret at (craftturrets.js)
    this.heldAim = null;
    this.randomBetweenBones = def.bool('Randomize_Between_Fire_Bones', true);
    this.facing = 0;
    this.model = null;
    this.decal = null;
    this.bone = undefined;
    this.part = undefined;
    this.smoke = undefined;
    this.rules = undefined;
    this.lookAt = undefined;
    this.repairers = null;
  }
  // Never one behind the portal its ship comes through.
  get targetable() {
    return this.canBeAimedAt && !(this.unit.hyper && isPartBehind(this));
  }

  worldPos(out) {
    const local = this.local;
    return placeOnUnit(this.unit, local.x, local.y, local.z, out);
  }
}

export const unitOut = (u, lx, ly, lz, out, spin = 0) => {
  const r = u.roll || 0,
    p = u.pitch || 0;
  if (r) {
    const cr = Math.cos(r),
      sr = Math.sin(r),
      y = ly * cr + lz * sr;
    lz = lz * cr - ly * sr;
    ly = y;
  }
  if (p) {
    const cp = Math.cos(p),
      sp = Math.sin(p),
      x = lx * cp - lz * sp;
    lz = lx * sp + lz * cp;
    lx = x;
  }
  const c = Math.cos(u.heading + spin),
    s = Math.sin(u.heading + spin);
  out.x = c * lx - s * ly;
  out.y = s * lx + c * ly;
  out.z = lz;
  return out;
};

export const unitIn = (u, dx, dy, dz, out, spin = 0) => {
  const c = Math.cos(u.heading + spin),
    s = Math.sin(u.heading + spin),
    p = u.pitch || 0,
    r = u.roll || 0;
  let ax = c * dx + s * dy,
    ay = c * dy - s * dx,
    az = dz;
  if (p) {
    const cp = Math.cos(p),
      sp = Math.sin(p),
      f = ax * cp + az * sp;
    az = az * cp - ax * sp;
    ax = f;
  }
  if (r) {
    const cr = Math.cos(r),
      sr = Math.sin(r),
      y = ay * cr - az * sr;
    az = ay * sr + az * cr;
    ay = y;
  }
  out.x = ax;
  out.y = ay;
  out.z = az;
  return out;
};

const _uo = { x: 0, y: 0, z: 0 },
  _ui = { x: 0, y: 0, z: 0 };

let nextId = 1;
let shotIds = 0;
// The model whose matrices are up to date while its unit is fitted out (Unit.withModelHeld), and whether one is.
let isFitting = false,
  heldRoot = null;
export function resetEntityIds() {
  nextId = 1;
}

export function isFighterFlight(type) {
  return isSquadronType(type) || type.behaviors().has('FIGHTER_LOCOMOTOR') || !!createdTeam(type);
}

export class Unit {
  constructor(world, type, player, x, y, heading, unitEra = null, asShip = false) {
    this.world = world;
    this.id = nextId++;
    this.type = type;
    this.unitName = unitNameFor(type);
    this.unitEra = battleEra(unitEra);
    this.player = player;
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.z = type.num('Layer_Z_Adjust', 0);
    this.speed = 0;
    this.roll = 0;
    this.dead = false;
    this.retreated = false;
    this.selected = false;
    const beh = type.behaviors();
    this.revealsFiring = beh.has('REVEAL');
    // (a script can bring in as a ship what a mod flies the way it flies fighters, as some do with corvettes)
    this.asShip = asShip;
    this.isFighter = beh.has('FIGHTER_LOCOMOTOR') && !asShip;
    this.isMobile = this.isFighter || asShip || beh.has('SIMPLE_SPACE_LOCOMOTOR') || beh.has('STARSHIP_LOCOMOTOR');
    this.isPad = isBuildPadType(type, beh);
    this.isStation = type.tag.toLowerCase() === 'starbase';
    if (beh.has('BUZZ_DROIDS')) {
      this.isMobile = true;
      this.noAI = true;
    }
    this.isStructure = !this.isMobile;
    this.layer = layerMask(type);
    this.attackMoveStops = !type.str('Space_Layer').trim() || type.bool('Disregard_Space_Layer_For_Guard_Attack_Move', false);
    this.facesAuto = null;
    this.asteroidDamage = beh.has('ASTEROID_FIELD_DAMAGE') && ASTEROID_LAYERS.has(this.layer);
    this.underConstruction = beh.has('TACTICAL_UNDER_CONSTRUCTION');
    this.selectable = beh.has('SELECTABLE') || this.isPad || type.has('Tactical_Buildable_Objects_Multiplayer');
    this.rangedTargetZ = type.num('Ranged_Target_Z_Adjust', 0);
    this.targetableUnit = !this.isPad && type.bool('Collidable_By_Projectile_Living', !this.isPad) && type.bool('Is_Valid_Target', true);
    this.sizeClass = sizeClass(type);
    this.scale = scaleIn(world, type);
    this.armor = type.str('Armor_Type', 'Armor_Default');
    this.shieldArmor = type.str('Shield_Armor_Type', 'Shield_Default');
    const M = spaceSpeedFactor();
    this.maxSpeed = type.num('Max_Speed', 0) * LOGIC_FPS * M;
    this.minSpeed = type.num('Min_Speed', 0) * LOGIC_FPS * M;
    this.turnRate = type.num('Max_Rate_Of_Turn', 1) * LOGIC_FPS * DEG * M;
    this.bankAngle = type.num('Bank_Turn_Angle', 0) * DEG;
    this.rollRate = type.num('Max_Rate_Of_Roll', 0) * LOGIC_FPS * DEG * M;
    const fullSpeedChange = this.maxSpeed * LOGIC_FPS;
    this.baseAcceleration = type.num('OverrideAcceleration', 0) * LOGIC_FPS * LOGIC_FPS * M ||
      (this.isFighter ? Math.max(10, this.maxSpeed * 0.6) : fullSpeedChange);
    this.baseDeceleration = type.num('OverrideDeceleration', 0) * LOGIC_FPS * LOGIC_FPS * M || fullSpeedChange;
    this.accel = this.baseAcceleration;
    this.deceleration = this.baseDeceleration;
    this.maxShield = type.num('Shield_Points', 0);
    this.shield = this.maxShield;
    // the sides of its shield, for mods that ask for them, and what another page says of them (shieldsides.js)
    this.shieldSides = null;
    this.shownSides = null;
    // rank and experience of a ship that remembers its battles (shiprecords.js); earned is null for one that does not
    this.shipRank = 0;
    this.rankFireRate = 1;
    this.rankShieldRegen = 1;
    this.earned = null;
    this.hurtByShips = null;
    this.shieldRate = type.num('Shield_Refresh_Rate', 0) / db.constants.num('ShieldRechargeIntervalInSecs', 3);
    this.shieldDownTimer = 0;
    this.shieldTick = 0;
    this.ionStormAt = -1;
    this.shieldBarDown = false;
    this.lastNormalHit = -1;
    this.jammedAt = -1;
    const cap = type.behaviors().has('POWERED') ? type.num('Energy_Capacity', 0) : 0;
    this.energy =
      cap > 0
        ? {
            value: cap,
            cap,
            refill: type.num('Energy_Refresh_Rate', 0),
            tick: 0,
            every: Math.max(0.05, db.constants.num('EnergyRechargeIntervalInSecs', 5))
          }
        : null;
    this.ionUntil = 0;
    this.attackRange = type.num('Targeting_Max_Attack_Distance', 800);
    this.pop = spacePop(type);
    this.hardpoints = [];
    this.baseHealth = spaceHullHealth(type);
    this.maxHealth = this.baseHealth;
    this.health = this.maxHealth;
    this.order = { kind: 'idle' };
    this.target = null;
    this.targetHp = null;
    this.enemies = [];
    this.scanTimer = simRandom() * 0.5;
    this.squad = null;
    this.carrier = null;
    this.radius = 30;
    this.hitRadius = 20;
    this.height = 20;
    this.lastHitTime = -100;
    this.buildQueues = new Map();
    this.buildList = [];
    this.padChild = null;
    this.padOf = null;
    this.capture = null;
    this.income = null;
    this.garrison = [];
    this.spawnTimer = 0;
    this.startingPlaced = false;
    this.fighterStartsPending = false;
    this.hyper = null;
    this.engineGlows = [];
    this.bonus = { damage: 1, defense: 1, speed: 1, health: 1, shield: 1, hm: 1, fireRate: 1, sight: 1 };
    this.cmods = null;
    this.abilities = [];
    this.statuses = [];
    this.cloaked = false;
    this.mods = {
      weaponDelay: 1,
      shieldRegen: 1,
      shieldInterval: 1,
      energyRegen: 1,
      energyInterval: 1,
      speed: 1,
      turn: 1,
      damageTaken: 1,
      damageDealt: 1,
      diminish: true
    };
    this.revealRange = type.num('Space_FOW_Reveal_Range', 600);
    this.seenBy = 0;
    this.everSeenBy = 0;
    this.weapon = null;
    this.weapons = null;
    this.weaponIndex = 0;
    // the numbers a mode gave this craft, and the missile launcher they add (craftfit.js)
    this.numbers = null;
    this.launcher = null;
    this.worth = 0; // points for destroying it, where a script says so
    this.linked = 1; // bolts its own gun fires together
    this.obj = new THREE.Group();
    this.obj.quaternion._onChange(NO_EULER);
    this.model = null;
    this.visualRadius = undefined;
    this.ringSize = undefined;
    this.ringZ = undefined;
    this.engineMeshes = undefined;
    this.parts = undefined;
    this.proxies = undefined;
    this.pendingProxies = undefined;
    this.fxReach = 0;
    this.hasEngineFx = undefined;
    this.shieldMesh = undefined;
    this.shieldFlash = undefined;
    this.shieldAt = undefined;
    this.selectScale = undefined;
    this.hpDriven = undefined;
    this.hpDies = false;
    this.maxRange = undefined;
    this.engageRange = undefined;
    this.hasWeapons = undefined;
    this.turrets = undefined;
    this.anim = undefined;
    this.modelFile = undefined;
    this.buildAnim = undefined;
    this.casters = undefined;
    this.animOwed = undefined;
    this.halfLen = undefined;
    this.halfWid = undefined;
    this.mapIndex = undefined;
    this.gridAt = undefined;
    this.direct = undefined;
    this.pilot = undefined;
    this.view = undefined;
    this.turnVel = undefined;
    this.orderAt = undefined;
    this.held = undefined;
    this.aiWas = undefined;
    this.tfHeld = undefined;
    this.hitA = undefined;
    this.hitB = undefined;
    this.hitC = undefined;
    this.hitZ = undefined;
    this.hitF = undefined;
    this.hitL = undefined;
    this.hitReach = undefined;
    this.l1x = undefined;
    this.l1y = undefined;
    this.l1z = undefined;
    this.l2x = undefined;
    this.l2y = undefined;
    this.l2z = undefined;
    this.coll = undefined;
    this.lookBox = undefined;
    this.extBox = undefined;
    this.cull = undefined;
    this.hpColl = undefined;
    this.pathOff = undefined;
    this.visMask = 0;
    this.collR = undefined;
    this.collBall = undefined;
    this.isField = undefined;
    this.pathExt = undefined;
    this.construction = undefined;
    this.heal = undefined;
    this.heals = undefined;
    // a build pad that arrives as a player's own unit (a pod bought at a station and deployed) is theirs from the start
    this.padOwner = this.isPad && player?.id >= 0 ? player : undefined;
    this.capAff = undefined;
    this.influences = undefined;
    this.fieldTimer = undefined;
    this.inAsteroids = undefined;
    this.inNebula = undefined;
    this.inIon = undefined;
    this.haze = undefined;
    this.fogA = undefined;
    this.fogV = 0;
    this.fogFrame = 0;
    this.fogViewer = undefined;
    this.fogFading = false;
    this.asteroidFx = undefined;
    this.instList = undefined;
    this.instWarm = undefined;
    this.instMoves = undefined;
    this.instStamp = undefined;
    this._iconName = undefined;
    this._iconX = undefined;
    this._iconY = undefined;
    this._iconSize = undefined;
    this._iconFrame = undefined;
    this.darkHooked = undefined;
    this.lightFlash = undefined;
    this.spotted = undefined;
    this.spotLine = undefined;
    this.revealSize = undefined;
    this.lastSeen = undefined;
    this.poseSlot = -1;
    this.wasShown = undefined;
    this.smokingPoints = 0;
    this.instPlan = null;
    this.pitch = undefined;
    this.pitched = undefined;
    this.flip = undefined;
    this.isPlaced = undefined;
    this.launchZ = undefined;
    this.slot = undefined;
    this.member = undefined;
    this.fstate = undefined;
    this.fireCone = undefined;
    this.fireIdle = undefined;
    this.flyBy = undefined;
    this.wreck = undefined;
    this.flyTimer = undefined;
    this.spawnDelay = undefined;
    this.pickAt = undefined;
    this.lossRate = undefined;
    this.vulnerable = null;
    this.lossAt = undefined;
    this.hurtBy = undefined;
    this.hurtByNext = undefined;
    this.radarHit = undefined;
    this.lastAttacker = undefined;
    this.lastAlarm = undefined;
    this.queue = undefined;
    this.route = undefined;
    this.slotCheck = undefined;
    this.slotX = undefined;
    this.slotY = undefined;
    this.slotAt = undefined;
    this.handDeploy = undefined;
    this.guardFollow = undefined;
    this.guardAt = undefined;
    this.guardOf = undefined;
    this.going = false;
    this.coasted = false;
    this.cruise = 0;
    this.flightStop = null;
    this.homeOf = undefined;
    this.home = undefined;
    this.huntTimer = undefined;
    this.sysAt = undefined;
    this.abilityLock = undefined;
    this.slotAt = undefined;
    this.attackPositioning = false;
    this.pendingAbility = undefined;
    this.baseMaxSpeed = undefined;
    this.scripted = undefined;
    this.scriptHidden = undefined;
    // seen from its own cockpit by the player in it, so its model is not drawn
    this.flownInside = false;
    this.cannotDie = undefined;
    this.holdFire = undefined;
    this.invulnerable = undefined;
    this.noAI = undefined;
    this.scriptNoAI = undefined;
    this.scriptSelectable = undefined;
    this.noGarrison = undefined;
    this.building = null; // a building on the ground of a battle over land: { of, times, text } (groundbuildings.js)
    this.scriptOrders = false; // brought in by a mode's script, which alone gives it orders (fleetscript.js)
    this.scriptCourse = null; // where that script flies it (shipcourse.js)
    this.departs = null; // the same of a ship that leaves, on a page that only draws the battle (departure.js)
    this.leastHull = 0; // the share of its hull weapons cannot take
    this.harm = null; // the shares of its damage that reach ships and craft
    this.defense = null; // how much of what hits it counts (shipdefense.js)
    this.strike = null; // its part of the work of a bomber strike
    this.suspended = undefined;
    this.standsStill = false; // held where it is by a mode's script (craftorders.js)
    this.course = null;
    this.restricted = null;
    this.captured = false;
    this.capturedName = null;
    this.aiPower = undefined;
    this.aiPlan = undefined;
    this.goalTarget = undefined;
    this.ckinds = undefined;
    this.fsKind = undefined;
    this.isTypes = undefined;
    this._lists = undefined;
    this.prioSet = undefined;
    this.modsIncome = undefined;
    this.passives = undefined;
    this.tickedAbilities = undefined;
    this.deflectFrom = undefined;
    this.deflectShield = undefined;
    this.deflectJamming = undefined;
    this.instTurretsOnly = undefined;
    this.instPosed = undefined;
    this.aim = undefined;
    this.modeProxies = undefined;
    this.instMerges = undefined;
    this.instMergeOff = undefined;
    this.instStatic = undefined;
    this.instCut = undefined;
    this.fadeMats = undefined;
    this.fadeDone = undefined;
    this.setup();
    if (!this.model && world.lateArt && type.str('Space_Model_Name')) world.lateArt(this);
  }

  setup() {
    const t = this.type,
      w = this.world;
    const data = getModelData(t.str('Space_Model_Name'));
    if (data) this.takeModelShape(data);
    else this.visualRadius = this.radius;
    this.sizeRings();
    this.engineMeshes = [];
    this.parts = [];
    this.proxies = [];
    this.pendingProxies = [];
    this.hasEngineFx = false;
    this.shieldMesh = null;
    this.shieldFlash = 0;
    this.shieldAt = { x: 0, y: 0, z: 0 };
    if (this.model) this.sortModelMeshes();
    this.obj.scale.setScalar(this.scale);
    this.obj.matrixAutoUpdate = false;
    this.obj.updateMatrix();
    this.obj.userData.ship = true;
    this.selectScale = t.num('Select_Box_Scale', this.visualRadius * 2);

    this.withModelHeld(() => {
      for (const name of t.list('HardPoints')) {
        const def = db.hardpoint(name);
        if (!def) continue;
        const hp = new Hardpoint(this, def);
        this.attachHardpoint(hp);
        this.hardpoints.push(hp);
      }
    });
    this.finishHardpoints();
    const destroyable = this.hardpoints.filter(h => h.destroyable);
    this.hpDriven = destroyable.length > 0;
    this.hpDies = this.hpDriven && t.bool('Should_Be_Destroyed_When_All_Hardpoints_Destroyed', true);
    // WEAPON fires the unit's own projectiles independently of armed hardpoints.
    const projectileTypes = t.list('Projectile_Types');
    if (db.type(projectileTypes[0]) && (t.behaviors().has('WEAPON') || !this.hardpoints.some(hardpoint => hardpoint.isWeapon))) {
      const muzzles = this.model ? this.withModelHeld(() => this.modelMuzzles()) : [],
        scatter = o => new Map(o.tuples('Targeting_Fire_Inaccuracy').map(([c, v]) => [c.toUpperCase(), parseFloat(v)])),
        own = scatter(t),
        swap = swapMode(t);
      this.weapons = projectileTypes.map(projectileName => {
        const proj = db.type(projectileName);
        const recharge = proj ? fireNum(t, proj, 'Projectile_Fire_Recharge_Seconds', 2) : 0;
        return proj
          ? {
              proj,
              pulses: Math.max(1, fireNum(t, proj, 'Projectile_Fire_Pulse_Count', 1)),
              pulseDelay: fireNum(t, proj, 'Projectile_Fire_Pulse_Delay_Seconds', 0.1),
              recharge,
              energy: proj.num('Projectile_Energy_Per_Shot', 0),
              cooldown: Math.floor(rand(0, recharge * LOGIC_FPS + 1)) / LOGIC_FPS,
              pulsesLeft: 0,
              pulseTimer: 0,
              range: Math.min(this.attackRange, proj.num('Projectile_Max_Flight_Distance', 600)),
              damageType: t.str('Damage_Type') || proj.str('Damage_Type'),
              damage: t.num('Projectile_Damage', 0),
              inaccuracy: swap ? [own, scatter(proj)] : [own],
              muzzles,
              muzzleIndex: 0,
              fixed: -1
            }
          : null;
      });
      this.weapons.forEach((g, i) => {
        if (g) g.fixed = fixedMuzzle(i, this.weapons.length, muzzles.length);
      });
      this.weaponIndex = Math.min(startingWeapon(t, this.world.campaign, this.world.marketOf(this)), this.weapons.length - 1);
      this.weapon = this.weapons[this.weaponIndex] || this.weapons[0];
    }
    this.maxRange = Math.max(
      this.attackRange,
      ...this.hardpoints.filter(h => h.isWeapon).map(h => h.range),
      this.weapon ? this.weapon.range : 0
    );
    this.engageRange = this.type.num('Targeting_Max_Attack_Distance', 0) || this.maxRange;
    this.hasWeapons = !!this.weapon || this.hardpoints.some(h => h.isWeapon);

    if (this.model) this.withModelHeld(() => this.collectProxies());

    const inc = t.sub('Abilities').flatMap(a => a.all('Income_Stream_Ability'))[0];
    if (inc)
      this.income = {
        value: inc.num('Base_Income_Value', 0),
        interval: inc.num('Base_Interval_In_Secs', 10),
        timer: 0,
        source: t,
        skirmish: /^skirmish_automatic$/i.test(inc.val('Activation_Style').trim())
      };
    if (incomeModDefs(t).length && !this.modsIncome) {
      this.modsIncome = true;
      (this.world.incomeModUnits ??= []).push(this);
    }
    for (const heal of t.sub('Abilities').flatMap(a => a.all('Force_Healing_Ability'))) {
      const names = tag =>
        heal
          .val(tag)
          .split(/[,|\s]+/)
          .filter(Boolean)
          .map(c => c.toUpperCase());
      (this.heals ||= []).push({
        style: heal.val('Activation_Style'),
        range: heal.num('Heal_Range', 0),
        percent: heal.num('Heal_Percent', 0),
        amount: heal.num('Heal_Amount', 0),
        interval: Math.max(0.1, heal.num('Heal_Interval_In_Secs', 1)),
        single: !/^(no|false)$/i.test(heal.val('Single_Target_Heal', 'Yes')),
        cats: names('Applicable_Unit_Categories'),
        types: names('Applicable_Unit_Types'),
        excluded: names('Excluded_Unit_Types'),
        sfx: heal.val('SFXEvent_Target_Affected'),
        // The area overlay shown while the healer is selected (ShadowBlobMaterials.xml), sized to Heal_Range.
        blob: heal.val('Heal_Range_Blob_Material').trim().toUpperCase(),
        targetLook: healFeedbackLook(heal, 'Target'),
        ownerLook: healFeedbackLook(heal, 'Owner'),
        timer: 1
      });
    }
    if (this.heals) this.heal = this.heals[0];
    if (this.player && this.player.id >= 0) {
      this.buildList = buildListFor(t, this.player.factionName);
      for (const entry of spaceLoadout(this.type, this.player, this.unitEra ?? this.world.battleEra)) {
        this.garrison.push({ type: entry.type, want: entry.start, remaining: entry.remaining, live: [] });
      }
      this.spawnDelay = t.num('Spawned_Squadron_Delay_Seconds', 5);
      this.spawnTimer = (this.id % 16) / 16;
    }
    if (t.behaviors().has('CAPTURE_POINT')) {
      this.capture = {
        radius: t.num('Capture_Point_Radius', 500),
        time: t.num('Capture_Point_Transition_Time_Seconds', 10),
        progress: 0,
        by: null
      };
    }
    attachAbilities(this, parseAbilities(t), autoSpecials(t));
    this.applyBonuses();
    this.setupAnimation();
    if (this.model) this.showModel();
    this.syncObj();
    w.scene.add(this.obj);
  }

  // The size, hit and collision shapes a unit takes from its model.
  takeModelShape(data) {
    const t = this.type,
      w = this.world;
    this.model = buildModel(data, {
      teamColor: this.player && this.player.id >= 0 ? unitTeamColor(w.colorize !== false, this.type, this.player.factionName, this.player.color) : null,
      ...w.modelOpts,
      ...(w.ground && !this.isFighter ? { alts: true } : {})
    });
    placeAddedBones(this.model, t);
    this.obj.add(this.model.root);
    if (w.trueSizes) this.scale = scaleIn(w, t);
    const growth = w.trueSizes && !this.isFighter ? w.trueSizes.growthOf(t) : 1;
    const r = this.model.radius * this.scale;
    this.fxReach = Math.max(this.fxReach, this.model.drawRadius * this.scale);
    this.revealSize = r;
    this.height = (this.model.box.max.z - this.model.box.min.z) * this.scale;
    const footprint = t.num('Custom_Soft_Footprint_Radius', 0) || t.num('Custom_Footprint_Radius', 0);
    // (a footprint of its own is meant for the usual size, the model has its true one already)
    this.radius = footprint && growth === 1 ? footprint : Math.max(8, footprint * growth, r * 0.7);
    const hits = this.isFighter ? w.battleRules?.craftHits : null;
    this.hitRadius = hits ? Math.max(hits.least, r * hits.share) : Math.max(10, r * 0.55);
    if (!this.isFighter) {
      const b = this.model.box,
        s = this.scale;
      this.hitA = Math.max(4, (b.max.y - b.min.y) * 0.5 * s);
      this.hitB = Math.max(4, (b.max.x - b.min.x) * 0.5 * s);
      this.hitC = Math.max(4, (b.max.z - b.min.z) * 0.5 * s);
      this.hitZ = (b.max.z + b.min.z) * 0.5 * s;
      this.hitF = -(b.max.y + b.min.y) * 0.5 * s;
      this.hitL = (b.max.x + b.min.x) * 0.5 * s;
    }
    this.coll = collisionOf(data);
    {
      const cb = data && data.meshes ? data.meshes.find(m => m.bbox && /^COLLISIONBOX$/i.test(m.name)) : null;
      this.lookBox = cb ? Float64Array.from(cb.bbox) : null;
    }
    this.extBox = extentBoxOf(data);
    if (this.coll) {
      const B = this.coll.box;
      this.collR = Math.hypot(Math.max(-B[0], B[3]), Math.max(-B[1], B[4]), Math.max(-B[2], B[5])) * this.scale;
    }
    {
      const m = t.num('Collision_Box_Modifier', 1),
        b = this.model.box;
      this.collBall = m > 1 ? Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) * 0.5 * this.scale * m : 0;
      if (this.isFighter && w.trueSizes) this.collBall = w.trueSizes.craftBall(b, this.scale) || this.collBall;
    }
    this.visualRadius = Math.max(10, r);
    if (this.isMobile && !this.isFighter) {
      const b = this.model.box;
      this.halfLen = Math.max(this.radius * 0.8, (b.max.y - b.min.y) * 0.5 * this.scale * 0.9);
      this.halfWid = Math.max(8, Math.min(this.halfLen, (b.max.x - b.min.x) * 0.5 * this.scale * 0.9));
    }
  }

  sizeRings() {
    // As in the original game, a unit shows a selection ring only when Select_Box_Scale is above 0, sized Select_Box_Scale
    // times Scale_Factor with no floor, so mods hide the ring with 0 or with a value smaller than the hull. A type without
    // the tag has no ring either.
    const t = this.type,
      box = t.num('Select_Box_Scale', 0),
      sf = t.num('Scale_Factor', 1);
    this.ringSize = box > 0 ? box * (Number.isFinite(sf) && sf > 0 ? sf : 1) : 0;
    this.ringZ = t.num('Select_Box_Z_Adjust', 0);
  }

  // Blast meshes start hidden, hidden engine meshes glow with the throttle, and a shield mesh flashes on hits.
  sortModelMeshes() {
    for (const [name, mesh] of this.model.meshByName) {
      if (/BLAST/.test(name)) mesh.visible = false;
      else if (/^ENGINE/.test(name) && mesh.userData.hiddenByDefault) this.engineMeshes.push(mesh);
      else if (name === 'SHIELD') {
        if (!mesh.children.some(m => m.material && m.material.userData.shield)) {
          mesh.visible = false;
          continue;
        }
        this.shieldMesh = mesh;
        for (const m of mesh.children) {
          m.renderOrder = 4;
        }
      }
    }
  }

  finishHardpoints() {
    if (this.hpColl) this.collR = Math.max(this.collR || 0, ...this.hpColl.map(p => p.r * this.scale));
    for (const h of this.hardpoints) h.route = h.mesh ? this.hardpoints.find(o => o.mesh === h.mesh) : null;
  }

  modelMuzzles() {
    const muzzles = [];
    for (const [name, bone] of this.model.boneByName)
      if (/^MUZZLE[A-Z]?_\d+$/.test(name) || /^FP_/.test(name)) muzzles.push(this.localOf(bone));
    return muzzles;
  }

  // The particle proxies of the model: engine and damage effects, ion and ability effects.
  collectProxies() {
    const damageBones = new Map();
    for (const hp of this.hardpoints) {
      const b = this.model.bone(hp.def.str('Damage_Particles'));
      if (b) damageBones.set(b, hp);
    }
    for (const px of this.model.proxies) {
      if (px.hidden && /^pi/i.test(px.name)) {
        this.proxies.push({
          name: px.name,
          bone: px.bone,
          local: this.localOf(px.bone),
          damage: false,
          hp: null,
          on: false,
          sys: null,
          byBone: false,
          ion: true
        });
        continue;
      }
      // PPTW, PRS and PEM effects belong to an ability. Some models ship them unhidden (Thrawn's Admonitor, Rogue
      // Squadron, the Arc Hammer); they still show only while the ability is on when the unit has that ability.
      const named = /^(pptw|prs|pem)/i.exec(px.name)?.[1].toLowerCase(),
        mode = named && (px.hidden || modeAbility(this.type, named)) ? named : null;
      if (mode) {
        (this.modeProxies ||= []).push({
          name: px.name,
          bone: px.bone,
          local: this.localOf(px.bone),
          damage: false,
          hp: null,
          on: false,
          sys: null,
          byBone: false,
          mode
        });
        continue;
      }
      let byBone = false;
      for (let b = px.bone; b && b !== this.model.root && !byBone; b = b.parent) byBone = !b.visible;
      // A hidden effect on a bone that is hidden at rest belongs to an animation that shows the bone (the Death
      // Star's superlaser on its ATTACK clips); it plays while the bone is shown.
      if (px.hidden && !byBone) continue;
      let hp = null;
      for (let b = px.bone; b && !hp; b = b.parent) hp = damageBones.get(b) || null;
      const damage = !!hp || /damage|smoke|fire|elec|_ALT\d/i.test(px.name) || /_ALT\d/i.test(px.bone.name);
      const proxy = {
        name: px.name,
        bone: px.bone,
        local: this.localOf(px.bone),
        damage,
        hp,
        on: false,
        sys: null,
        byBone,
        turbo: /^PTE_/i.test(px.name),
        plain: /^pe/i.test(px.name)
      };
      this.proxies.push(proxy);
      if (!damage) this.pendingProxies.push(proxy);
      if (/engine/i.test(px.name)) this.hasEngineFx = true;
    }
    if (this.hasEngineFx) {
      this.engineMeshes.length = 0;
      this.engineGlows.length = 0;
    }
  }

  showModel() {
    const flat = flattenModel(this.model);
    if (flat) {
      this.obj.remove(this.model.root);
      this.obj.add(flat);
    }
    for (const part of this.parts) this.obj.add(part);
    if (castsShadow(this.model.model)) {
      const min = this.model.radius * 0.3;
      this.obj.traverse(o => {
        if (!o.isMesh || !o.material || o.material.transparent || !o.material.uniforms || !o.material.uniforms.shadowMap) return;
        for (let q = o; q && q !== this.obj; q = q.parent) if (!q.visible) return;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        if (o.geometry.boundingSphere.radius >= min) (this.casters ||= []).push(o);
      });
    }
  }

  // A unit made before its models were loaded (a script spawn that could not wait) takes them once they are in.
  takeLateModel() {
    if (this.model || this.dead) return false;
    const data = getModelData(this.type.str('Space_Model_Name'));
    if (!data) return false;
    this.takeModelShape(data);
    this.sizeRings();
    this.selectScale = this.type.num('Select_Box_Scale', this.visualRadius * 2);
    this.sortModelMeshes();
    this.obj.scale.setScalar(this.scale);
    this.obj.updateMatrix();
    for (const hp of this.hardpoints) {
      hp.fireLocal = [];
      this.attachHardpoint(hp);
    }
    this.finishHardpoints();
    if (this.weapons) {
      const muzzles = this.modelMuzzles();
      this.weapons.forEach((weapon, i) => {
        if (!weapon) return;
        weapon.muzzles = muzzles;
        weapon.fixed = fixedMuzzle(i, this.weapons.length, muzzles.length);
      });
    }
    this.collectProxies();
    this.setupAnimation();
    this.showModel();
    this.syncObj();
    this.instList = undefined;
    return true;
  }

  setupAnimation() {
    const t = this.type,
      model = this.model;
    this.turrets = [];
    this.anim = null;
    if (!model) return;
    const speed = d => (d.num('Turret_Rotate_Speed', 3) || 3) * LOGIC_FPS * DEG;
    const turret = (inst, def, hp) => {
      const bone = inst.bone(def.str('Turret_Bone_Name'));
      if (!bone) return;
      const barrel = inst.bone(def.str('Barrel_Bone_Name'));
      const tilt = barrel && barrel !== bone ? barrel : bone;
      inst.root.updateMatrixWorld(true);
      const toBone = inst.root
        .getWorldQuaternion(new THREE.Quaternion())
        .invert()
        .multiply(tilt.getWorldQuaternion(new THREE.Quaternion()))
        .invert();
      const fwd = new THREE.Vector3(0, -1, 0).applyQuaternion(toBone),
        up = new THREE.Vector3(0, 0, 1).applyQuaternion(toBone);
      const axis = fwd.cross(up).normalize();
      const half = d => (Math.min(180, d) * DEG) / 2;
      this.turrets.push({
        inst,
        bone,
        rest: bone.quaternion.clone(),
        yaw: 0,
        hp,
        speed: speed(def),
        tilt,
        tiltRest: tilt.quaternion.clone(),
        axis,
        pitch: 0,
        yawLimit: (Math.min(360, def.num('Turret_Rotate_Extent_Degrees', 360)) * DEG) / 2,
        pitchLimit: half(def.num('Turret_Elevate_Extent_Degrees', 60))
      });
    };
    if (t.str('Turret_Bone_Name')) turret(model, t, null);
    for (const hp of this.hardpoints) {
      const name = hp.def.str('Turret_Bone_Name');
      if (name) turret(hp.model && hp.model.bone(name) ? hp.model : model, hp.def, hp);
    }
    this.modelFile = t.str('Space_Model_Name');
    this.buildAnim = null;
    if (this.underConstruction) {
      const a = getALA(animName(this.modelFile || '', 'BUILD'));
      if (a) {
        this.buildAnim = new AnimState(model, a, {});
        return;
      }
    }
    // A fighter's rest pose is its attack pose (S-foils open). Its DEPLOY clip folds them into the
    // locked cruise pose, so it only plays while Lock S-foils is on; a model built mid-lock starts folded.
    if (this.isFighter) {
      if (this.abilities?.some(s => s.active && s.def.kind === 'SPOILER_LOCK') && this.playAnim('DEPLOY')) this.anim.time = this.anim.anim.duration;
    } else this.playAnim('IDLE', { loop: true, random: true });
  }

  // `reverses` names the clip this one undoes (DEPLOY/UNDEPLOY): when that clip is still playing, the new one
  // starts at the mirrored point so a quick re-toggle turns the parts back instead of snapping, as the engine does.
  playAnim(kind, { loop = false, random = false, reverses = null, index = 0 } = {}) {
    const a = this.model && getALA(animName(this.modelFile || '', kind, index));
    if (!a) return false;
    let time = random ? Math.random() * a.duration : 0;
    const p = this.anim;
    if (reverses && p && !p.done && p.anim.duration > 0 && p.anim === getALA(animName(this.modelFile || '', reverses)))
      time = Math.max(0, Math.min(a.duration, a.duration * (1 - p.time / p.anim.duration)));
    this.anim = new AnimState(this.model, a, { loop, time });
    return true;
  }

  // Stops the clip and puts every bone back to the model's rest pose and visibility (the superweapon's laser parts
  // shown by its ATTACK clip go out again).
  restPose() {
    this.anim = null;
    if (!this.model) return;
    for (const [i, bone] of this.model.bones.entries()) {
      const rest = bone.userData.rest;
      if (rest) {
        bone.position.copy(rest.p);
        bone.quaternion.copy(rest.q);
        bone.scale.copy(rest.s);
      }
      bone.visible = this.model.model.bones[i].visible;
      bone.userData.animHid = !bone.visible;
    }
    this.model.syncFromBones();
  }

  abilityState(kind) {
    return this.abilities.find(s => s.def.kind === kind) || null;
  }
  isActive(kind) {
    const s = this.abilityState(kind);
    return !!s && s.active;
  }

  // Runs `fit` while the model does not move: its matrices are brought up to date once, not for every bone asked about.
  withModelHeld(fit) {
    isFitting = true;
    heldRoot = null;
    try {
      return fit();
    } finally {
      isFitting = false;
      heldRoot = null;
    }
  }

  modelMatrix(node, out) {
    const root = this.model.root;
    if (root !== heldRoot) {
      root.updateWorldMatrix(true, true);
      if (isFitting) heldRoot = root;
    }
    return out.copy(root.matrixWorld).invert().multiply(node.matrixWorld);
  }

  localOf(bone) {
    const matrix = this.modelMatrix(bone, _m1).elements;
    return { x: -matrix[13] * this.scale, y: matrix[12] * this.scale, z: matrix[14] * this.scale, ax: -matrix[1], ay: matrix[0], az: matrix[2] };
  }

  proxyBasis(proxy) {
    if (proxy.basis === undefined) proxy.basis = basisOf(this.modelMatrix(proxy.bone, _m1).elements);
    return proxy.basis;
  }

  proxyPoints(proxy) {
    if (proxy.points === undefined) proxy.points = emitterPoints(this.model, proxy.bone, this.scale);
    return proxy.points;
  }

  // A hardpoint with Is_Turret whose attached model turns on its Turret_Bone_Name (and lifts its Barrel_Bone_Name):
  // where the turret turns and the barrels lift, in the unit's own frame, so its shots leave the barrels where the
  // turret holds them. Only fire bones that ride the turret bone turn with it, and only those riding the barrel bone
  // lift.
  findTurretPivot(hp, attachBone, fireBones) {
    hp.turretPivot = null;
    const def = hp.def,
      turretBone = hp.model.bone(def.str('Turret_Bone_Name'));
    if (hp.turret < 0 || !turretBone) return;
    const ride = bone => fireBones.length > 0 && fireBones.every(fireBone => {
      for (let node = fireBone; node; node = node.parent) if (node === bone) return true;
      return false;
    });
    const barrelBone = hp.model.bone(def.str('Barrel_Bone_Name')),
      liftBone = barrelBone || turretBone;
    const root = hp.model.root;
    root.updateMatrixWorld(true);
    const attachMatrix = this.modelMatrix(attachBone, new THREE.Matrix4()),
      toModel = attachMatrix.clone().multiply(_m3.copy(root.matrixWorld).invert());
    const turret = _m1.copy(toModel).multiply(turretBone.matrixWorld).elements,
      lift = _m2.copy(toModel).multiply(liftBone.matrixWorld).elements,
      attach = attachMatrix.elements;
    // (the turret turns on its own up axis; the barrels lift on the attached model's sideways axis, as drawn)
    const turnAxis = unitDirection(-turret[9], turret[8], turret[10]),
      liftAxis = unitDirection(attach[1], -attach[0], -attach[2]),
      aim = unitDirection(-turret[1], turret[0], turret[2]);
    const offset = def.list('Turret_Rotation_Offset').map(value => (parseFloat(value) || 0) * DEG);
    hp.turretPivot = {
      x: -turret[13] * this.scale,
      y: turret[12] * this.scale,
      z: turret[14] * this.scale,
      axisX: turnAxis.x,
      axisY: turnAxis.y,
      axisZ: turnAxis.z,
      turns: ride(turretBone),
      lifts: !!barrelBone && ride(barrelBone),
      hasBarrel: !!barrelBone,
      liftX: -lift[13] * this.scale,
      liftY: lift[12] * this.scale,
      liftZ: lift[14] * this.scale,
      liftAxisX: liftAxis.x,
      liftAxisY: liftAxis.y,
      liftAxisZ: liftAxis.z,
      aimX: aim.x,
      aimY: aim.y,
      aimZ: aim.z,
      // (the travel goes this far to each side of the rest pose)
      yawLimit: def.num('Turret_Rotate_Extent_Degrees', 180) * DEG,
      pitchLimit: def.num('Turret_Elevate_Extent_Degrees', 90) * DEG,
      speed: def.num('Turret_Rotate_Speed', 1) * LOGIC_FPS * DEG,
      restYaw: offset[2] || 0,
      restPitch: -(offset[1] || 0),
      yaw: offset[2] || 0,
      pitch: 0
    };
    this.hasTurretHardpoints = true;
    // (the battle tells it only when it changes, which can be before the model is here)
    if (hp.toldAim) Object.assign(hp.turretPivot, hp.toldAim);
  }

  // Turret hardpoints turn toward their target, and their barrels lift to it, at Turret_Rotate_Speed and within their
  // rotate and elevate extents; with no target they turn back to rest. The angles are those of the bone the turret is
  // mounted on, so a turret under the hull or on its side turns and lifts toward the target too. The drawn turrets
  // follow this.
  turnTurretHardpoints(dt) {
    for (const hp of this.hardpoints) {
      const pivot = hp.turretPivot;
      if (!pivot || !hp.alive) continue;
      const target = hp.target && !hp.target.dead ? hp.target : null;
      let wantYaw = pivot.restYaw,
        wantPitch = pivot.restPitch;
      if (target) {
        const mount = hp.attach,
          toTarget = unitIn(this, target.x - this.x, target.y - this.y, (target.z || 0) - (this.z || 0), _toTarget),
          x = toTarget.x - mount.ox,
          y = toTarget.y - mount.oy,
          z = toTarget.z - mount.oz,
          side = x * mount.xx + y * mount.xy + z * mount.xz,
          back = x * mount.yx + y * mount.yy + z * mount.yz,
          up = x * mount.zx + y * mount.zy + z * mount.zz;
        wantYaw = wrapAngle(Math.atan2(back, side) + Math.PI / 2);
        wantPitch = Math.atan2(up, Math.hypot(side, back));
        if (pivot.yawLimit > 0 && pivot.yawLimit < Math.PI) wantYaw = wrapAngle(clamp(wantYaw, -pivot.yawLimit, pivot.yawLimit) + pivot.restYaw);
        if (pivot.pitchLimit > 0 && pivot.pitchLimit < Math.PI) wantPitch = clamp(wantPitch, -pivot.pitchLimit, pivot.pitchLimit) + pivot.restPitch;
      }
      // (a turret turns two steps for every step its barrels lift, as in the original game)
      const most = pivot.speed * dt,
        turn = wrapAngle(wantYaw - pivot.yaw);
      if (turn) pivot.yaw = wrapAngle(pivot.yaw + clamp(turn, -2 * most, 2 * most));
      if (pivot.hasBarrel) pivot.pitch += clamp(wantPitch - pivot.pitch, -most, most);
    }
  }

  // Whether a turret hardpoint has turned far enough to fire: its turret points within Fire_Cone_Width of the target.
  // Any other hardpoint has nothing to turn.
  isTurretAimed(hp, target) {
    const pivot = hp.turretPivot;
    if (!pivot) return true;
    const aim = _aimed;
    aim.x = pivot.aimX;
    aim.y = pivot.aimY;
    aim.z = pivot.aimZ;
    if (pivot.yaw) rotateAbout(aim, 0, 0, 0, pivot.axisX, pivot.axisY, pivot.axisZ, pivot.yaw);
    const toTarget = unitIn(this, target.x - this.x, target.y - this.y, (target.z || 0) - (this.z || 0), _toTarget),
      x = toTarget.x - pivot.x,
      y = toTarget.y - pivot.y,
      z = toTarget.z - pivot.z;
    return aim.x * x + aim.y * y + aim.z * z >= Math.cos(hp.coneWidth * DEG) * Math.hypot(x, y, z);
  }

  // A fire point of a turret hardpoint where the turret holds it now: lifted with the barrels, then turned with the
  // turret.
  turnedOnTurret(hp, local, out) {
    const pivot = hp.turretPivot;
    if (!pivot || (!pivot.yaw && !pivot.pitch)) return local;
    out.x = local.x;
    out.y = local.y;
    out.z = local.z;
    if (pivot.lifts && pivot.pitch)
      rotateAbout(out, pivot.liftX, pivot.liftY, pivot.liftZ, pivot.liftAxisX, pivot.liftAxisY, pivot.liftAxisZ, pivot.pitch);
    if (pivot.turns && pivot.yaw) rotateAbout(out, pivot.x, pivot.y, pivot.z, pivot.axisX, pivot.axisY, pivot.axisZ, pivot.yaw);
    return out;
  }

  attachHardpoint(hp) {
    const def = hp.def,
      model = this.model;
    if (!model) return;
    const bone = model.bone(def.str('Attachment_Bone')) || model.bone(def.str('Collision_Mesh'));
    const attach = getModelData(def.str('Model_To_Attach'));
    if (attach && bone)
      hp.model = buildModel(attach, {
        teamColor:
          this.player && this.player.id >= 0
            ? unitTeamColor(this.world.colorize !== false, this.type, this.player.factionName, this.player.color)
            : null,
        ...this.world.modelOpts
      });
    // The attached model's own fire bones come before bones of the same name in the hull.
    const firesFromAttached = !!hp.model?.boneByName.has(def.str('Fire_Bone_A').trim().toUpperCase()),
      fireA = firesFromAttached ? undefined : model.bone(def.str('Fire_Bone_A')),
      fireB = firesFromAttached ? undefined : model.bone(def.str('Fire_Bone_B'));
    const anchor = bone || fireA;
    if (anchor) hp.local = this.localOf(anchor);
    for (const fb of [fireA, fireB]) if (fb) hp.fireLocal.push(this.localOf(fb));
    if (!hp.fireLocal.length) hp.fireLocal.push(hp.local);
    const f = hp.fireLocal[0];
    if (fireA && Math.abs(f.ax) + Math.abs(f.ay) > 0.01) hp.facing = Math.atan2(f.ay, f.ax);
    else hp.facing = Math.atan2(hp.local.y, hp.local.x);
    if (fireA) {
      hp.frame = frameOf(this.modelMatrix(fireA, _m1).elements, this.scale, fireB ? this.modelMatrix(fireB, _m2).elements : null);
      hp.fireYaw = Math.atan2(hp.frame.xy, hp.frame.xx);
      const pivot = this.type.str('Turret_Bone_Name') ? model.bone(this.type.str('Turret_Bone_Name')) : null;
      for (let b = fireA.parent; pivot && b; b = b.parent)
        if (b === pivot) {
          hp.onTurret = true;
          this.turretAim ??= {
            yaw: 0,
            pitch: 0,
            rate: (this.type.num('Turret_Rotate_Speed', 3) || 3) * LOGIC_FPS * DEG,
            limit: (Math.min(360, this.type.num('Turret_Rotate_Extent_Degrees', 360)) * DEG) / 2,
            // the player's turret in a fighter: it is drawn where it is held
            held: false,
            ref: hp
          };
          break;
        }
    }
    if (anchor) hp.attach = frameOf(this.modelMatrix(anchor, _m1).elements, this.scale, null);
    hp.bone = bone;
    const partColl = attach && bone ? collisionOf(attach) : null;
    if (partColl) {
      const at = this.modelMatrix(bone, new THREE.Matrix4()),
        B = partColl.box;
      const v = new THREE.Vector3();
      let r = 0;
      for (const x of [B[0], B[3]])
        for (const y of [B[1], B[4]]) for (const z of [B[2], B[5]]) r = Math.max(r, v.set(x, y, z).applyMatrix4(at).length());
      (this.hpColl ||= []).push({ hp, coll: partColl, inv: at.invert().elements, r });
    }
    if (attach && bone) {
      const own = fireA ? [] : [def.str('Fire_Bone_A'), def.str('Fire_Bone_B')].map(n => n && hp.model.bone(n)).filter(Boolean);
      if (own.length) {
        const at = this.modelMatrix(bone, _m2),
          root = hp.model.root;
        root.updateMatrixWorld(true);
        const inv = _m3.copy(root.matrixWorld).invert();
        const els = [];
        hp.fireLocal = own.map(b => {
          const e = _m1.copy(at).multiply(inv).multiply(b.matrixWorld).elements;
          els.push(e.slice());
          return { x: -e[13] * this.scale, y: e[12] * this.scale, z: e[14] * this.scale, ax: -e[1], ay: e[0] };
        });
        const f0 = hp.fireLocal[0];
        if (Math.abs(f0.ax) + Math.abs(f0.ay) > 0.01) hp.facing = Math.atan2(f0.ay, f0.ax);
        hp.frame = frameOf(els[0], this.scale, els[1] || null);
        hp.fireYaw = Math.atan2(hp.frame.xy, hp.frame.xx);
      }
      this.findTurretPivot(hp, bone, own);
      let part = flattenModel(hp.model);
      if (!part) {
        part = new PartGroup();
        part.matrixAutoUpdate = false;
        part.add(hp.model.root);
      }
      part.matrix.copy(this.modelMatrix(bone, _m1));
      hp.part = part;
      this.parts.push(part);
    }
    hp.decal = model.mesh(def.str('Damage_Decal'));
    if (hp.decal) hp.decal.visible = false;
    const eng = model.bone(def.str('Engine_Particles'));
    if (eng && !this.engineGlows.length && !model.proxies.some(p => /engine/i.test(p.name) && !p.hidden))
      this.engineGlows.push({ local: this.localOf(eng), size: 1.4, hp });
  }

  applyBonuses() {
    const p = this.player,
      m = this.cmods,
      f = t => (m && m.size ? m.factor(t) : 1),
      old = this.bonus;
    const b = {
      damage: f(MOD.DAMAGE),
      defense: 2 - f(MOD.DEFENSE),
      speed: f(MOD.SPEED),
      health: f(MOD.HEALTH),
      shield: f(MOD.SHIELD),
      energy: f(MOD.ENERGY),
      range: f(MOD.RANGE),
      hm: 1,
      fireRate: f(MOD.FIRE_RATE) * this.rankFireRate,
      sight: f(MOD.SIGHT)
    };
    const adj = p && p.adjust,
      hm = adj ? adj.health : 1,
      was = old.hm || 1;
    b.hm = hm;
    if (hm !== was) {
      const k = hm / was;
      this.maxHealth *= k;
      this.health *= k;
      for (const h of this.hardpoints) {
        h.maxHealth *= k;
        h.health *= k;
      }
    }
    if (b.health !== (old.health ?? 1)) this.rescaleHealth(b.health / (old.health ?? 1));
    const oldMax = this.maxShield;
    this.maxShield = (this.numbers?.Shield ?? this.type.num('Shield_Points', 0)) * b.shield * (adj ? adj.shield : 1);
    const sides = this.maxShield > 0 && this.world.battleRules ? sharesOf(this, this.world.battleRules.shieldSides) : null;
    if (sides) strengthen(this, sides, this.maxShield);
    else if (this.maxShield > oldMax) this.shield += this.maxShield - oldMax;
    else if (this.shield > this.maxShield) this.shield = this.maxShield;
    if (this.energy && b.energy !== (old.energy ?? 1)) {
      const e = this.energy,
        cap = e.cap * (b.energy / (old.energy ?? 1));
      if (cap > e.cap) e.value += cap - e.cap;
      e.cap = cap;
      if (e.value > cap) e.value = cap;
    }
    if (b.sight !== (old.sight ?? 1)) this.revealRange *= b.sight / (old.sight ?? 1);
    if (b.range !== (old.range ?? 1)) {
      const k = b.range / (old.range ?? 1);
      this.attackRange *= k;
      for (const h of this.hardpoints) h.range *= k;
      if (this.weapons) for (const g of this.weapons) if (g) g.range *= k;
      if (this.maxRange !== undefined) this.maxRange *= k;
      if (this.engageRange !== undefined) this.engageRange *= k;
    }
    this.bonus = b;
  }

  rescaleHealth(k) {
    const raise = k > 1;
    const next = this.maxHealth * k;
    for (const h of this.hardpoints) {
      h.maxHealth *= k;
      if (raise) {
        if (h.health > 0 && h.destroyable) h.health = Math.min(h.health * k, h.maxHealth);
      } else if (h.health > h.maxHealth) h.health = h.maxHealth;
    }
    if (raise) this.health = Math.min(next, Math.max(0, this.health + next - this.maxHealth));
    else if (this.health > next) this.health = next;
    this.maxHealth = next;
  }

  get alive() {
    return !this.dead;
  }
  get healthFrac() {
    if (!(this.maxHealth > 0)) return 0;
    const f = clamp(this.health / this.maxHealth, 0, 1);
    if (!this.hpDies) return f;
    const s = this.hardpointShare();
    return s < f ? s : f;
  }
  hardpointShare() {
    let h = 0,
      m = 0,
      live = 0;
    for (const p of this.hardpoints)
      if (p.destroyable) {
        m += p.maxHealth;
        if (p.alive && p.health > 0) {
          h += p.health;
          live++;
        }
      }
    return live && h > 0 && m > 0 ? h / m : 0;
  }
  healShare() {
    if (!this.hpDies) return this.maxHealth > 0 ? Math.min(1, this.health / this.maxHealth) : 0;
    let h = 0,
      m = 0;
    for (const p of this.hardpoints)
      if (p.destroyable && p.alive && p.health > 0) {
        h += p.health;
        m += p.maxHealth;
      }
    return h > 0 && m > 0 ? Math.min(1, h / m) : 0;
  }
  get toKill() {
    if (!this.hpDriven) return this.health;
    let s = 0;
    for (const p of this.hardpoints) if (p.destroyable && p.health > 0) s += p.health;
    return s;
  }
  get name() {
    return db.t(this.type.str('Text_ID')) || this.type.name;
  }

  syncObj() {
    if (this.world.modelOpts?.headless) return;
    const o = this.obj;
    o.position.set(this.x, this.y, this.z);
    _qz.setFromAxisAngle(_Z, this.heading + Math.PI / 2);
    if (this.pitch) {
      _qr.setFromAxisAngle(_X, -this.pitch);
      _qz.multiply(_qr);
    }
    if (this.roll) {
      _qr.setFromAxisAngle(_Y, this.roll);
      _qz.multiply(_qr);
    }
    o.quaternion.copy(_qz);
    o.updateMatrix();
  }

  turboOn() {
    return this.abilities.some(a => a.active && a.def.kind === 'TURBO');
  }

  modeOn(mode) {
    const kinds = MODE_PROXY[mode];
    return !!kinds && this.abilities.some(a => a.active && kinds.includes(a.def.kind));
  }

  engineAlive() {
    let any = false;
    for (const h of this.hardpoints)
      if (h.kind === 'HARD_POINT_ENGINE') {
        if (h.alive) return true;
        any = true;
      }
    return !any;
  }
  shieldGenerators() {
    let n = 0,
      up = 0;
    for (const h of this.hardpoints)
      if (h.kind === 'HARD_POINT_SHIELD_GENERATOR') {
        n++;
        if (h.alive || !h.destroyable) up++;
      }
    return n ? up / n : 1;
  }

  setOrder(order, keepQueue = false) {
    if (this.pilot || (this.held && !order.held)) return;
    if (this.world.orderGate && !this.world.orderGate(this, order)) return;
    order = onMap(this.world, order);
    this.order = order;
    if (!keepQueue) this.queue = null;
    if (order.kind !== 'attack') this.targetHp = null;
  }
}

const MAP_EDGE = 100;
// Hunt search moves (our own values): close enough to count as arrived, and how much closer a unit must have come
// in the given time to count as still getting there.
const HUNT_ARRIVED = 400,
  HUNT_PROGRESS_SECONDS = 5,
  HUNT_PROGRESS_MIN = 100;
function onMap(w, o) {
  if (!w?.min || !w.max || (o.kind !== 'move' && o.kind !== 'attackmove') || !Number.isFinite(o.x) || !Number.isFinite(o.y)) return o;
  const x = clamp(o.x, w.min.x + MAP_EDGE, w.max.x - MAP_EDGE),
    y = clamp(o.y, w.min.y + MAP_EDGE, w.max.y - MAP_EDGE);
  return x === o.x && y === o.y ? o : { ...o, x, y };
}

const _Z = new THREE.Vector3(0, 0, 1),
  _Y = new THREE.Vector3(0, 1, 0),
  _X = new THREE.Vector3(1, 0, 0);
const _qz = new THREE.Quaternion(),
  _qr = new THREE.Quaternion();
const NO_EULER = () => {};
const _m1 = new THREE.Matrix4(),
  _m2 = new THREE.Matrix4(),
  _m3 = new THREE.Matrix4();
const _fl = { x: 0, y: 0, z: 0 },
  _firePoint = { x: 0, y: 0, z: 0 },
  _turnedA = { x: 0, y: 0, z: 0 },
  _turnedB = { x: 0, y: 0, z: 0 },
  _origin = { x: 0, y: 0, z: 0 };
const DECK_FIRE_SIN2 = Math.sin((25 * Math.PI) / 180) ** 2;
const _arc = { cos: 1, sin: 0, pitch: 0, roll: 0, deck: false, x: 0, y: 0, z: 0, frame: null, cosFacing: 1, sinFacing: 0, turret: false, turretLimit: 0, coneHalf: 0, coneUp: 0 };
const _p = { x: 0, y: 0, z: 0 },
  _p2 = { x: 0, y: 0, z: 0 },
  _p3 = { x: 0, y: 0, z: 0 },
  _p4 = { x: 0, y: 0, z: 0 },
  _p5 = { x: 0, y: 0, z: 0 },
  _ms0 = { x: 0, y: 0, z: 0 },
  _ms1 = { x: 0, y: 0, z: 0 },
  _ph = { x: 0, y: 0, z: 0 };
const segSeg2 = (ax, ay, bx, by, cx, cy, dx, dy) => {
  const ux = bx - ax,
    uy = by - ay,
    vx = dx - cx,
    vy = dy - cy,
    wx = ax - cx,
    wy = ay - cy;
  const a = ux * ux + uy * uy,
    b = ux * vx + uy * vy,
    c = vx * vx + vy * vy,
    d = ux * wx + uy * wy,
    e = vx * wx + vy * wy,
    D = a * c - b * b;
  let s = 0,
    t = 0;
  if (a <= 1e-9 && c <= 1e-9) return wx * wx + wy * wy;
  if (a <= 1e-9) t = clamp(e / c, 0, 1);
  else if (c <= 1e-9) s = clamp(-d / a, 0, 1);
  else {
    s = D > 1e-9 ? clamp((b * e - c * d) / D, 0, 1) : 0;
    t = (b * s + e) / c;
    if (t < 0) {
      t = 0;
      s = clamp(-d / a, 0, 1);
    } else if (t > 1) {
      t = 1;
      s = clamp((b - d) / a, 0, 1);
    }
  }
  const px = wx + s * ux - t * vx,
    py = wy + s * uy - t * vy;
  return px * px + py * py;
};
const LANE_LAYERS = { CAPITAL: 1, FRIGATE: 2, CORVETTE: 4, STATICOBJECT: 8, SUPERCAPITAL: 32 };
const laneLayers = t =>
  (t._laneLayers ??= t
    .str('Space_Layer')
    .toUpperCase()
    .split(/[|,\s]+/)
    .reduce((m, k) => m | (LANE_LAYERS[k] || 0), 0));
function boxHalfOf(t) {
  if (t._boxHalf) return t._boxHalf;
  const s = t.num('Scale_Factor', 1) || 1,
    data = getModelData(t.str('Space_Model_Name')),
    E = data ? extentBoxOf(data) : null;
  if (!E) return hardExtentsOf(t);
  return (t._boxHalf = [Math.abs(E[0]) * s, Math.abs(E[1]) * s]);
}
function hardExtentsOf(t) {
  if (t._hardExt) return t._hardExt;
  const s = t.num('Scale_Factor', 1) || 1,
    cx = t.num('Custom_Hard_XExtent', 0),
    cy = t.num('Custom_Hard_YExtent', 0);
  if (cx > 0 && cy > 0) return (t._hardExt = [cx * s, cy * s]);
  const data = getModelData(t.str('Space_Model_Name')),
    E = data ? extentBoxOf(data) : null,
    out = [cx > 0 ? cx * s : E ? E[0] * s : 0, cy > 0 ? cy * s : E ? E[1] * s : 0];
  if (data || !t.str('Space_Model_Name')) t._hardExt = out;
  return out;
}
// Whether a gun fires missiles, torpedoes, rockets or bombs.
export const isMissileGun = weapon => (weapon.firesMissiles ??= /MISSILE|TORPEDO|ROCKET|BOMB/i.test(weapon.proj?.str('Projectile_Category') || ''));

function obstacleCircleOf(t) {
  if (t._obstacleCircle) return t._obstacleCircle;
  let r = t.num('Custom_Soft_Footprint_Radius', 0);
  if (!(r > 0)) r = t.num('Space_Obstacle_Radius', 0);
  let known = true;
  if (!(r > 0)) {
    const data = getModelData(t.str('Space_Model_Name')),
      E = data ? extentBoxOf(data) : null;
    r = E ? Math.max(Math.abs(E[0]), Math.abs(E[1])) : 0;
    known = !!data || !t.str('Space_Model_Name');
  }
  const off = t.list('Space_Obstacle_Offset').map(Number),
    out = { r: r * (t.num('Scale_Factor', 1) || 1), ox: off[0] || 0, oy: off[1] || 0 };
  if (known) t._obstacleCircle = out;
  return out;
}
function laneExtentsOf(t) {
  if (t._laneExt) return t._laneExt;
  const members = t.list('Squadron_Units');
  if (!members.length) return hardExtentsOf(t);
  const rows = t.tuples('Squadron_Offsets');
  let hx = 0,
    hy = 0,
    ready = true;
  members.forEach((n, i) => {
    const m = db.type(n),
      e = m ? hardExtentsOf(m) : [0, 0];
    if (m && !m._hardExt) ready = false;
    const r = rows[i] || [];
    hx = Math.max(hx, e[0] + Math.abs(parseFloat(r[0]) || 0));
    hy = Math.max(hy, e[1] + Math.abs(parseFloat(r[1]) || 0));
  });
  const out = [hx, hy];
  if (ready) t._laneExt = out;
  return out;
}
const LANE_FRAMES = 115;

const segNear = (x0, y0, z0, x1, y1, z1, cx, cy, cz, r) => {
  const dx = x1 - x0,
    dy = y1 - y0,
    dz = z1 - z0,
    l = dx * dx + dy * dy + dz * dz;
  let k = l > 0 ? ((cx - x0) * dx + (cy - y0) * dy + (cz - z0) * dz) / l : 0;
  k = k < 0 ? 0 : k > 1 ? 1 : k;
  const ex = x0 + dx * k - cx,
    ey = y0 + dy * k - cy,
    ez = z0 + dz * k - cz;
  return ex * ex + ey * ey + ez * ez <= r * r;
};
const velocityOf = (u, out) => {
  const s = u.speed || 0,
    p = u.pitch || 0,
    f = Math.cos(p) * s,
    h = u.heading || 0;
  out.x = Math.cos(h) * f;
  out.y = Math.sin(h) * f;
  out.z = u.isFighter ? Math.sin(p) * s : 0;
  return out;
};
// The last two positions a unit had before its moves, which lead prediction reads.
function shiftHistory(u) {
  u.l2x = u.l1x;
  u.l2y = u.l1y;
  u.l2z = u.l1z;
  u.l1x = u.x;
  u.l1y = u.y;
  u.l1z = u.z;
}
const leadOf = (out, x, y, z, T, ax, ay, az, speed) => {
  if (T.l1x === undefined) {
    const v = velocityOf(T, _p5);
    return intercept(out, x, y, z, ax, ay, az, v.x, v.y, v.z, speed);
  }
  return leadCircle(out, x, y, z, T, ax - T.x, ay - T.y, az - (T.z || 0), speed);
};

const teamLeaders = new Map();
export function teamLeaderType(type) {
  if (teamLeaders.has(type)) return teamLeaders.get(type);
  const name = type.name.toUpperCase();
  let leader = null;
  for (const n of type.list('Squadron_Units')) {
    const t = db.type(n);
    if (t && t.bool('Create_Team') && t.str('Create_Team_Type').trim().toUpperCase() === name) {
      leader = t;
      break;
    }
  }
  teamLeaders.set(type, leader);
  return leader;
}
export function createdTeam(type) {
  if (isSquadronType(type) || !type.bool('Create_Team')) return null;
  const team = db.type(type.str('Create_Team_Type').trim());
  return team && isSquadronType(team) && teamLeaderType(team) === type ? team : null;
}

// The team a squadron flies as when its Create_Team_Type is a container rather than a squadron (AotR's
// Rogue_Squadron_Space_story makes Rogue_Squadron_Space_Story_Container): scripts and story events name that team.
function squadronTeam(type) {
  const name = type.str('Create_Team_Type').trim(),
    team = name && db.type(name);
  return team && team !== type && !isSquadronType(team) ? team : null;
}

export class Squad {
  constructor(world, type, player, x, y, heading, empty = false, firstMember = 0, memberLimit = Infinity) {
    this.world = world;
    this.id = nextId++;
    this.type = type;
    this.unitName = unitNameFor(type);
    this.mapIndex = undefined;
    this.flightHeight = undefined;
    this.teamOf = teamLeaderType(type);
    this.teamType = squadronTeam(type);
    this.player = player;
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.fighters = [];
    this.order = { kind: 'idle' };
    this.target = null;
    this.selected = false;
    this.dead = false;
    this.retreated = false;
    this.carrier = null;
    this.scanTimer = simRandom();
    this.pop = spacePop(type);
    this.isBomber = type.bool('Is_Bomber', false);
    this.replenish = undefined;
    this.travel = undefined;
    this.about = undefined;
    this.mode = undefined;
    this.tolerance = undefined;
    this.err = undefined;
    // A squadron put down on the map (starting forces, map objects) stands as one that has arrived: it chases what
    // comes within Idle_Chase_Range. Only a Stop order parks it (see squadPick).
    this.alone = true;
    this.route = undefined;
    this.routed = false;
    this.goal = undefined;
    this.aim = undefined;
    this.aimHp = undefined;
    this.approach = undefined;
    this.runIn = undefined;
    this.dogKey = -1;
    this.chase = undefined;
    this.fireTarget = undefined;
    this.pickHp = undefined;
    this.pickOf = undefined;
    this.hyper = undefined;
    this.px = undefined;
    this.py = undefined;
    this.cx = undefined;
    this.cy = undefined;
    this.tx = undefined;
    this.ty = undefined;
    this.ix = undefined;
    this.iy = undefined;
    this.queue = undefined;
    this.homeOf = undefined;
    this.home = undefined;
    this.guardFollow = undefined;
    this.guardAt = undefined;
    this.guardOf = undefined;
    this.cruise = undefined;
    this.huntTimer = undefined;
    this.pendingAbility = undefined;
    this._iconName = undefined;
    this._iconX = undefined;
    this._iconY = undefined;
    this._iconSize = undefined;
    this._iconFrame = undefined;
    this.scripted = undefined;
    this.noAI = undefined;
    this.pilot = undefined;
    this.held = undefined;
    this.aiWas = undefined;
    this.split = undefined;
    // one fighter that takes orders alone, and the squadron it left (singleunits.js)
    this.single = false;
    this.partOf = null;
    this.wingLead = undefined;
    this.flight = undefined;
    this.scriptNoAI = undefined;
    this.scriptSelectable = undefined;
    this.spotted = undefined;
    this.spotLine = undefined;
    this.aiPower = undefined;
    this.aiPlan = undefined;
    this.goalTarget = undefined;
    this.ckinds = undefined;
    this.fsKind = undefined;
    this.isTypes = undefined;
    this._lists = undefined;
    this.idleFrom = undefined;
    const members = empty ? [] : !type.has('Squadron_Units') ? [type.name] : world.controlRules?.craft?.membersOf(type) || type.list('Squadron_Units');
    const offsets = type.tuples('Squadron_Offsets').map(t => t.map(parseFloat));
    this.stacked = offsets.some(o => o[2]);
    this.launch = (name, i, px, py, h) => {
      const ft = db.type(name);
      if (!ft) return null;
      const off = offsets[i] || [-(i * 30), (i % 2 ? 30 : -30) * i, 0];
      const c = Math.cos(h),
        s = Math.sin(h);
      const u = new Unit(world, ft, player, px + c * off[0] - s * off[1], py + s * off[0] + c * off[1], h);
      u.squad = this;
      u.slot = { x: off[0], y: off[1], z: off[2] || 0 };
      if (this.stacked) u.z += 35 + u.slot.z;
      u.member = i;
      u.speed = u.maxSpeed * 0.8;
      u.fstate = {
        mode: 'form',
        timer: 0,
        breakHeading: 0,
        target: null,
        loop: undefined,
        avoid: undefined,
        partner: undefined,
        lock: undefined,
        dog: undefined,
        move: undefined,
        fireAt: null,
        yawRate: 0,
        spin: 0,
        skill: 0,
        tg: undefined,
        mind: null,
        fireDelay: 1,
        missileDelay: 1,
        missileReach: 0, // from how far off it fires missiles, when farther than its launcher reaches
        leaving: null // the place beside a pilot it flew in at (wingarrival.js)
      };
      this.fighters.push(u);
      world.units.push(u);
      if (bonusSourceDefs(ft, SPACE).length) world.bonusSource(ft, player, u);
      world.takeBonuses(u);
      return u;
    };
    this.members = members;
    const end = Math.min(members.length, firstMember + memberLimit);
    this.reserveMembers = members.length - end;
    for (let index = firstMember; index < end; index++) this.launch(members[index], index, x, y, heading);
    this.replenish = this.findReplenish();
    this.size = end - firstMember || 1;
    if (memberLimit !== Infinity) {
      this.pop *= this.size / Math.max(1, members.length);
      this.replenish = undefined;
    }
    const f0 = this.fighters[0];
    if (f0) this.shareAbilities(f0.abilities.map(s => s.def));
    this.speed = f0 ? Math.min(...this.fighters.map(f => f.maxSpeed)) : 100;
    this.sizeClass = f0 ? f0.sizeClass : 'FIGHTER';
    this.selectable = true;
    this.isSquad = true;
  }
  // The leader who calls in new wingmen for the lost ones, and how often.
  findReplenish() {
    for (const f of this.fighters) {
      const ab = f.type
        .sub('Unit_Abilities_Data')
        .flatMap(a => a.all('Unit_Ability'))
        .find(a => a.val('Type').trim().toUpperCase() === 'REPLENISH_WINGMEN');
      if (!ab) continue;
      const every = ab.num('Recharge_Seconds', 60) || 60;
      return { leader: f, every, timer: every, sfx: ab.val('SFXEvent_GUI_Unit_Ability_Activated').trim() };
    }
    return undefined;
  }
  // Every fighter gets the abilities of its leader and those of the squadron and its team.
  shareAbilities(defs) {
    const says = d => d.mods.size + d.node.children.length + (d.spec ? 1 : 0);
    const team = db.type(this.type.str('Create_Team_Type'));
    for (const d of [...parseAbilities(this.type), ...(team ? parseAbilities(team) : [])]) {
      const i = defs.findIndex(x => x.kind === d.kind);
      if (i < 0) defs.push(d);
      else if (says(d) > says(defs[i])) defs[i] = d;
    }
    for (const f of this.fighters) attachAbilities(f, defs, f.passives.map(s => s.def));
  }
  get alive() {
    return !this.dead;
  }
  get name() {
    return db.t(this.type.str('Text_ID')) || this.type.name;
  }
  get healthFrac() {
    let h = 0,
      m = 0;
    for (const f of this.fighters) {
      h += f.health;
      m += f.maxHealth;
    }
    const total = this.size;
    return m ? (h / m) * (this.fighters.length / total) : 0;
  }
  get radius() {
    return 60;
  }
  get visualRadius() {
    return 70;
  }
  setOrder(order, keepQueue = false) {
    if (this.pilot || (this.held && !order.held)) return;
    if (this.world.orderGate && !this.world.orderGate(this, order)) return;
    order = onMap(this.world, order);
    this.order = order;
    if (!keepQueue) this.queue = null;
    this.target = order.kind === 'attack' ? order.target || null : null;
    this.alone = false;
  }
  get abilities() {
    return this.fighters[0] ? this.fighters[0].abilities : [];
  }
  abilityState(kind) {
    return this.abilities.find(s => s.def.kind === kind) || null;
  }
  isActive(kind) {
    const s = this.abilityState(kind);
    return !!s && s.active;
  }
}

export class World {
  constructor({ scene, fx, audio, map, battleEra: era, carrierFighters = true, battleRules = null, singleUnits = false }) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.map = map;
    this.battleEra = battleEra(era);
    this.carrierFighters = carrierFighters !== false;
    // every fighter of a player takes orders alone (singleunits.js), and who hears of each one that leaves its squadron
    this.singleUnits = !!singleUnits;
    this.onParted = null;
    // how large ships and craft are in a mode with sizes of its own (truesizes.js)
    this.trueSizes = null;
    // how guns and jumps sound in a mode with rules of its own for it (battlesounds.js)
    this.sounds = null;
    // what mods change about how battles work (battlerules.js)
    this.battleRules = battleRules;
    // the commanders who fly a craft of theirs, where a mod lets them (squadronpilots.js)
    this.squadronPilots = null;
    // the computer pilots of all its craft, where a mod gives them levels (battlepilots.js)
    this.battlePilots = null;
    // the id of the ship a player picked, while their reinforcement comes in
    this.pickedShip = null;
    // the hulls that destroyed ships left, or null when they leave none (wrecks.js)
    this.wrecks = battleRules?.wrecks ? [] : null;
    this.wreckSeq = 0;
    this.wreckKey = '';
    this.wreckCircles = null;
    this.wrecksChanged = false;
    // the abilities a mode gives its craft (pilotabilities.js), or null
    this.pilotAbilities = null;
    // the land the battle is fought over (flightground.js), or null in space
    this.ground = map.ground || null;
    if (this.ground?.traffic) this.ground.traffic.world = this;
    // the share of a craft's way a pilot aims ahead of it (combatpilots.js), where a mode says how good pilots are
    this.leadShare = null;
    // and how far one misjudges where a craft will be
    this.aimError = null;
    // how craft without a person fly over it (groundflight.js), from the first that does
    this.groundFlight = null;
    this.time = 0;
    // console cheats: whether this battle takes them, and who has which one on
    this.cheats = false;
    this.cheatFlags = null;
    this.units = [];
    this.squads = [];
    this.wings = [];
    this.forces = [];
    this.wingSeq = 0;
    this.forceSeq = 0;
    this.projectiles = [];
    this.pendingShots = [];
    this.shots = null;
    this.shotStore();
    this.obstacles = [];
    this.specialWeapons = [];
    this.tacticalSuperweapons = null;
    this.bounty = new BountyBook();
    this.players = [];
    this.teams = [];
    this.neutral = new Player(-1, new Team(-1, 'Neutral'));
    this.min = { x: map.playMin[0], y: map.playMin[1] };
    this.max = { x: map.playMax[0], y: map.playMax[1] };
    this.paths = new Pathfinder(this);
    this.winner = null;
    this.fog = true;
    this.reveal = false;
    // In a multiplayer battle this machine runs for the others: their eyes (onlookers.js), and who the next effect or
    // sound is for. An effect everyone gets, whatever the fog hides, clears it first.
    this.onlookers = null;
    this.audience = null;
    this.fogTimer = 0;
    this.solid = [];
    this.fighterMoves = new FighterMoves(this);
    this.fighterDecisions = new FighterDecisions(this);
    this.stepTimes = { begin: 0, units: 0, decide: 0, move: 0, fire: 0, squads: 0, shots: 0, fog: 0, end: 0 };
    this.unitGridHitReach = 0;
    this.unitGridCells = { minX: 0, maxX: -1, minY: 0, maxY: -1 };
    this.squadPickCandidates = [];
    this.unitsAroundSeen = null;
    this.beams = [];
    this.reveals = [];
    this.fogLifted = 0;
    this.interdictors = [];
    this.timers = [];
    this.respawns = [];
    this.mapGone = new Set();
    this.fields = [];
    this.fieldGrid = { count: -1, cells: new Map() };
    this.onEvent = () => {};
    this.hitPart = null;
    this.bonusHolders = [];
    this.projectileMods = new ProjectileMods();
  }

  addTeam(t) {
    this.teams.push(t);
    return t;
  }
  addPlayer(p) {
    this.players.push(p);
    return p;
  }

  splitSquad(s) {
    const out = [];
    if (s.dead || s.fighters.length < 2) return out;
    const pop = s.pop / s.fighters.length;
    while (s.fighters.length > 1) {
      const f = s.fighters[s.fighters.length - 1],
        q = this.detachFighter(s, f);
      if (!this.conquestFleet) f.member = 0;
      q.pop = pop;
      out.push(q);
    }
    const f0 = s.fighters[0];
    if (f0) {
      if (!this.conquestFleet) f0.member = 0;
      f0.slot = { x: 0, y: 0, z: f0.slot ? f0.slot.z : 0 };
      s.speed = f0.maxSpeed;
    }
    s.size = 1;
    s.pop = pop;
    s.replenish = undefined;
    s.split = s.split ? s.split.concat(out) : out;
    for (const q of out) if (s.order && s.order.kind !== 'idle') q.setOrder({ ...s.order });
    this.recountPop();
    return out;
  }

  // Takes a fighter out of its squadron into a new one it flies in alone.
  detachFighter(s, f) {
    const q = new Squad(this, s.type, s.player, f.x, f.y, f.heading, true);
    s.fighters.splice(s.fighters.indexOf(f), 1);
    q.isBomber = s.isBomber;
    q.fighters.push(f);
    f.squad = q;
    f.slot = { x: 0, y: 0, z: f.slot ? f.slot.z : 0 };
    q.stacked = s.stacked;
    q.size = 1;
    q.speed = f.maxSpeed;
    q.sizeClass = f.sizeClass;
    q.carrier = s.carrier;
    q.noAI = s.noAI;
    this.squads.push(q);
    return q;
  }

  // The fighters of the players' squadrons leave them to take orders alone. Squadrons come in whole, so what made one
  // can still give it its carrier and orders; they part at the start of the next step.
  partSquadrons() {
    for (const s of this.squads.slice()) {
      if (s.dead || s.fighters.length < 2 || !s.player.human || s.pilot || s.direct || s.scriptSelectable === false) continue;
      for (const f of s.fighters.slice(1)) this.partFighter(s, f);
    }
  }

  // `s` is the squadron as it came: it keeps its first fighter and goes on standing for the others (flightsOf).
  partFighter(s, f) {
    const first = s.partOf || s,
      q = this.detachFighter(s, f);
    if (f.type !== s.fighters[0]?.type) q.shareAbilities(parseAbilities(f.type));
    s.size = 1;
    first.single = q.single = true;
    q.partOf = first;
    (first.split ||= []).push(q);
    q.members = s.members;
    q.pop = s.pop;
    q.hyper = s.hyper;
    q.selectable = s.selectable;
    // the squadron's own script stays with its first flight
    q.scripted = true;
    if (s.order.kind !== 'idle') {
      q.setOrder({ ...s.order });
      s.order.wing?.squads.push(q);
      s.order.force?.squads.push(q);
    }
    if (s.queue) q.queue = s.queue.slice();
    q.alone = s.alone;
    q.target = s.target;
    this.onParted?.(q);
    return q;
  }

  spawn(type, player, x, y, heading = 0, opts = {}) {
    if (isCompanyType(type)) {
      let last = null;
      const made = companySpaceUnits(type);
      for (const ut of made) last = this.spawn(ut, player, x, y, heading, opts);
      if (last) this.carryBonuses(type, player, last, made);
      return last;
    }
    let e;
    const asShip = !!opts.asShip && !isSquadronType(type) && type.behaviors().has('FIGHTER_LOCOMOTOR');
    if (!asShip) type = createdTeam(type) || type;
    if (isSquadronType(type) || (type.behaviors().has('FIGHTER_LOCOMOTOR') && !asShip)) {
      // Only launches from object scripts are automatic. Fleet and editor placement stay available.
      if (!this.carrierFighters && this.scripts?.current?.e) return null;
      const limit = Math.min(opts.flightSize ?? Infinity, this.conquestFleet?.room(player.team) ?? Infinity);
      if (limit <= 0) return null;
      e = new Squad(this, type, player, x, y, heading, false, opts.firstMember, limit);
      if (opts.flightSize != null) e.reserveMembers = 0;
      else if (e.reserveMembers) this.conquestFleet.pending.push(e);
      this.squads.push(e);
      if (isSquadronType(type) && bonusSourceDefs(type, SPACE).length) this.bonusSource(type, player, e);
    } else {
      e = new Unit(this, type, player, x, y, heading, opts.unitEra, asShip);
      e.scriptOrders = !!opts.scriptOrders;
      e.building = opts.building || null;
      this.units.push(e);
      if (bonusSourceDefs(type, SPACE).length) this.bonusSource(type, player, e);
      this.takeBonuses(e);
      // A starbase made for a side whose main station is gone takes its place. Mods start a side on a
      // placeholder station and swap in the real one from Lua (Create_Generic_Object, then Despawn the old):
      // the side keeps a station for the empty-selection build bar, tech level and the loss check.
      const team = player && player.id >= 0 && player.team;
      if (e.isStation && team && (!team.station || team.station.dead)) team.station = e;
    }
    this.tacticalSuperweapons?.add(e);
    // Only something with a locomotor jumps in. A reinforcement that cannot move (a defence platform built and
    // deployed like a unit) is set down where it was placed at once, as the original does.
    if (opts.hyperspace && (e.isSquad || e.isMobile) && !this.tacticalSuperweapons?.record(e)) this.startHyperspace(e);
    this.recountPop();
    this.pilotAbilities?.equip(e);
    return e;
  }

  bonusSource(type, owner, host = null, alias = false, carried = false) {
    const defs = bonusSourceDefs(type, SPACE);
    if (!defs.length || !owner) return null;
    // Units of one type and owner offer the same bonus, and a unit keeps the largest of a category, so they share
    // one source that lives while any of them does (ours): with hundreds of such squadrons every unit took and
    // stored an entry from each, which froze big instant battles while they loaded.
    if (host && !alias && !carried) {
      const gk = type.name + '|' + owner.id,
        groups = (this.bonusGroups ||= new Map());
      const g = groups.get(gk);
      if (g) {
        g.hosts.add(host);
        // the first host takes the bonus from the second one, as each host did from the others
        if (g.hosts.size === 2) for (const o of g.hosts) if (o !== host) this.giveBonus(g, o);
        return g;
      }
      const h = {
        type,
        defs,
        owner,
        host: null,
        hosts: new Set([host]),
        group: gk,
        alias,
        carried,
        keys: defs.map((d, i) => 'bonusgrp:' + gk + ':' + d.index + ':' + i),
        hit: new Set()
      };
      groups.set(gk, h);
      this.bonusHolders.push(h);
      for (const u of this.units) if (!u.dead) this.giveBonus(h, u);
      return h;
    }
    const h = { type, defs, owner, host, alias, carried, keys: defs.map((d, i) => type.name + ':' + d.index + ':' + i), hit: host ? [] : null };
    if (host) {
      const id = host.id;
      h.keys = h.keys.map(k => 'bonus:' + id + ':' + k);
    } else h.keys = h.keys.map(k => 'upgrade:' + owner.id + ':' + k);
    this.bonusHolders.push(h);
    for (const u of this.units) if (!u.dead) this.giveBonus(h, u);
    return h;
  }

  carryOnArrival(owner, type, company) {
    if (company && company !== type) (this.carried ||= []).push({ owner, type, company });
  }

  bonusArrival(owner, type, host) {
    const list = this.carried;
    if (!list || !host) return;
    const i = list.findIndex(c => c.owner === owner && c.type === type);
    if (i < 0) return;
    const [c] = list.splice(i, 1);
    this.carryBonuses(c.company, owner, host);
  }

  carryBonuses(company, owner, host, made = [], keep = null) {
    for (const t of [company, ...company.list('Company_Units').map(n => db.type(n))])
      if (t && t !== host.type && !made.includes(t) && (!keep || keep(t)) && bonusSourceDefs(t, SPACE).length)
        this.bonusSource(t, owner, host, false, true);
  }

  carriedBy(host) {
    const out = [];
    for (const h of this.bonusHolders) if (h.carried && h.host === host) out.push(h.type.name);
    return out;
  }

  carry(names, owner, host) {
    for (const n of names || []) this.bonusSource(db.type(n), owner, host, false, true);
  }

  takeBonuses(u) {
    const list = this.bonusHolders;
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (h.hosts ? h.hosts.size > 0 : !h.host || !squadronLost(h.host)) this.giveBonus(h, u);
    }
  }

  giveBonus(h, u) {
    if (u.dead || !u.player) return;
    let hit = false;
    for (let i = 0; i < h.defs.length; i++) {
      const d = h.defs[i];
      if (u === h.host && !d.self && !h.carried) continue;
      if (h.hosts && !d.self && h.hosts.has(u) && h.hosts.size < 2) continue;
      if ((d.initially === false || this.powerOverrides) && !powerOn(this, h.owner.factionName, h.type.name, d.name, d.initially !== false)) continue;
      if (!bonusTypeFits(d, u.type, h.alias && u.type.parent ? u.type.parent.name.toUpperCase() : '')) continue;
      if (!bonusOwnerFits(d, u.player.factionName, h.owner.team === u.player.team)) continue;
      const m = (u.cmods ||= new CombatMods());
      for (const [t, v] of d.mods) if (m.set(t, d.key, h.keys[i], v)) hit = true;
    }
    if (!hit) return;
    if (h.hosts) {
      if (h.hit.size > 4096) for (const x of h.hit) if (x.dead) h.hit.delete(x);
      h.hit.add(u);
    } else if (h.hit) {
      if (h.hit.length > 512) h.hit = h.hit.filter(x => !x.dead);
      h.hit.push(u);
    }
    u.applyBonuses();
  }

  // A story power switched a bonus of this type on or off: every holder of it takes its bonuses back and gives
  // them again under the new switch.
  refreshBonuses(type) {
    for (const h of this.bonusHolders) {
      if (h.type !== type) continue;
      const hit = h.hosts ? [...h.hit] : h.hit || [];
      for (const u of hit) {
        if (u.dead || !u.cmods) continue;
        let gone = false;
        for (const k of h.keys) if (u.cmods.drop(k)) gone = true;
        if (gone) u.applyBonuses();
      }
      if (h.hosts) h.hit.clear();
      else if (h.hit) h.hit = [];
      if (h.hosts ? h.hosts.size > 0 : !h.host || !squadronLost(h.host)) for (const u of this.units) if (!u.dead) this.giveBonus(h, u);
    }
  }

  tickBonuses() {
    const list = this.bonusHolders;
    let k = 0;
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (h.hosts) {
        let lost = false;
        for (const o of h.hosts)
          if (squadronLost(o)) {
            h.hosts.delete(o);
            lost = true;
          }
        if (lost && h.hosts.size === 1) {
          // a lone host no longer takes its own kind's bonus, unless the ability applies to itself
          const [last] = h.hosts;
          if (last.cmods) {
            let gone = false;
            h.defs.forEach((d, k) => {
              if (!d.self && last.cmods.drop(h.keys[k])) gone = true;
            });
            if (gone) last.applyBonuses();
          }
        }
        if (!h.hosts.size) {
          for (const u of h.hit) {
            if (u.dead || !u.cmods) continue;
            let gone = false;
            for (const key of h.keys) if (u.cmods.drop(key)) gone = true;
            if (gone) u.applyBonuses();
          }
          h.hit.clear();
          this.bonusGroups.delete(h.group);
          continue;
        }
        list[k++] = h;
        continue;
      }
      if (h.host && squadronLost(h.host)) {
        for (const u of h.hit) {
          if (u.dead || !u.cmods) continue;
          let gone = false;
          for (const key of h.keys) if (u.cmods.drop(key)) gone = true;
          if (gone) u.applyBonuses();
        }
        h.hit.length = 0;
        continue;
      }
      list[k++] = h;
    }
    list.length = k;
  }

  spawnSwarm(type, from, at, spec) {
    const u = this.spawn(type, from.player, at.x, at.y, from.heading);
    if (!u || u.isSquad) return u;
    u.swarm = {
      chase: spec.num('Chase_Radius', 0),
      reach: spec.num('Damage_Radius', 0),
      dps: spec.num('Enemy_Damage_Per_Second', 0),
      decay: spec.num('Own_Damage_Per_Second', 0),
      speed: type.num('Max_Speed', 1) * LOGIC_FPS * spaceSpeedFactor()
    };
    return u;
  }

  updateSwarm(u, dt) {
    const s = u.swarm;
    if (s.decay > 0 && (u.health -= s.decay * dt) <= 0) {
      this.kill(u, null);
      return;
    }
    if (!(s.dps > 0)) return;
    const foe = o => !o.dead && !inJump(o) && !o.limbo && o.targetableUnit && o.player.id >= 0 && o.player.team !== u.player.team;
    let prey = null,
      best = s.chase * s.chase;
    for (const o of this.units) {
      if (!foe(o)) continue;
      const d = (o.x - u.x) ** 2 + (o.y - u.y) ** 2;
      if (d <= best) {
        best = d;
        prey = o;
      }
    }
    if (prey) {
      const dx = prey.x - u.x,
        dy = prey.y - u.y,
        d = Math.hypot(dx, dy),
        step = Math.min(s.speed * dt, Math.max(0, d - prey.hitRadius * 0.5));
      if (d > 0) {
        const turn = wrapAngle(Math.atan2(dy, dx) - u.heading), most = u.turnRate * dt;
        u.heading = wrapAngle(u.heading + (most > 0 ? clamp(turn, -most, most) : turn));
        u.x += (dx / d) * step;
        u.y += (dy / d) * step;
      }
    }
    for (const o of this.units) {
      if (!foe(o) || (o.x - u.x) ** 2 + (o.y - u.y) ** 2 > (s.reach + o.hitRadius) ** 2) continue;
      this.damage(o, s.dps * dt, { damageType: 'Damage_Default', attacker: u.player, shields: false, quiet: true });
      if (!o.dead && simRandom() < dt * 6)
        this.forEveryone().fx.hit(o.x + rand(-1, 1) * o.hitRadius * 0.6, o.y + rand(-1, 1) * o.hitRadius * 0.6, o.z + o.height * 0.3, 8);
    }
  }

  startHyperspace(e, delayFrames = null) {
    if (this.ground) {
      flyIn(this, e);
      this.elevateVulnerability(e);
      return;
    }
    const cinematic = delayFrames !== null;
    const startFrame = cinematic ? 25 - Math.max(0, Math.round(delayFrames)) : 0;
    for (const u of e.isSquad ? e.fighters : [e]) {
      u.hyper = { f: startFrame, tx: u.x, ty: u.y, h: u.heading, shown: false, resumes: cinematic };
      if (cinematic) u.scriptHidden = false;
      u.x -= Math.cos(u.heading) * HYPER.far;
      u.y -= Math.sin(u.heading) * HYPER.far;
      u.syncObj();
      u.obj.scale.setScalar(1e-4);
      u.obj.updateMatrix();
    }
    if (e.isSquad) {
      e.hyper = (HYPER.frames - startFrame) / LOGIC_FPS;
      e.alone = true;
    }
    this.elevateVulnerability(e);
  }

  // The arrival vulnerability (see elevatedVulnerability): a DEFENSE modifier in stacking category 0 for the
  // configured time from the moment the unit is brought in. A player holding a Battlefield_Modifier_Ability with
  // Disable_Reinforcement_Vulnerability (FoC Enhanced Deployment) is spared.
  elevateVulnerability(e) {
    const { duration, factor } = elevatedVulnerability(false);
    if (!(duration > 0) || !factor || this.reinforcementVulnerabilityOff(e.player)) return;
    const until = this.time + duration;
    for (const u of e.isSquad ? e.fighters : [e]) if (!u.dead) u.vulnerable = { until, factor };
  }

  // The defense damage factor of a unit, its arrival vulnerability included while that lasts.
  defenseOf(u) {
    const v = u.vulnerable;
    if (!v) return u.bonus.defense;
    if (this.time >= v.until) {
      u.vulnerable = null;
      return u.bonus.defense;
    }
    return arrivalDefense(u.cmods && u.cmods.size ? u.cmods : null, 0, v.factor);
  }

  reinforcementVulnerabilityOff(player) {
    if (!player) return false;
    for (const u of this.units) {
      if (u.dead || !u.player || u.player.team !== player.team) continue;
      const off = disablesReinforcementVulnerability(u.type);
      if (off && (u.player === player || off.allies)) return true;
    }
    return false;
  }

  removeUnit(unit) {
    if (this.fleetLosses && this.players.length > 2 && !unit.dead && unit.player.id >= 0) {
      const squad = unit.squad;
      if ((!squad || squad.fighters.length === 1) && spaceVictoryRelevant(squad?.type || unit.type))
        this.fleetLosses.add(unit.player.team);
    }
    unit.dead = true;
    this.scene.remove(unit.obj);
  }

  // A script took a side's main station away (Despawn, not a kill): another live starbase of the same owner
  // becomes the main one, the newest first, as when a mod swaps its placeholder for the real station.
  handOverStation(u) {
    const team = u.isStation && u.player && u.player.team;
    if (!team || team.station !== u) return;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const s = this.units[i];
      if (s !== u && s.isStation && !s.dead && s.player === u.player) {
        team.station = s;
        return;
      }
    }
  }

  // A side is only beaten when the last of its star bases is gone: a map can give it several (a station and a
  // drydock). While another one stands, that one becomes the main one.
  nextStation(team, lost) {
    const left = s =>
      s !== lost && s.isStation && !s.dead && s.player.team === team && s.type.behaviors().has('DUMMY_STAR_BASE') && spaceVictoryRelevant(s.type);
    return this.units.find(left) || null;
  }

  recountPop() {
    for (const p of this.players) {
      p.pop = 0;
      p.popCap = p.faction ? p.faction.num('Space_Tactical_Unit_Cap', 0) : 0;
      p.popExtra = 0;
    }
    for (const u of this.units) {
      if (u.dead || !u.player || u.player.id < 0) continue;
      if (!u.squad) u.player.pop += u.pop;
      const cap = (u.type._popCapacity ??= u.type.num('Additional_Population_Capacity', 0));
      if (cap) for (const p of u.isStation ? u.player.team.players : [u.player]) p.popExtra += cap;
    }
    for (const p of this.players) if (!(p.popCap > 0)) p.popCap = p.popExtra;
    for (const p of this.players) if (p.popCapFixed > 0) p.popCap = p.popCapFixed;
    if (!this.campaign) for (const p of this.players) for (const t of p.reinforcements) p.pop += spacePop(t);
    for (const s of this.squads) if (!s.dead && !s.carrier && standsForSquadron(s)) s.player.pop += s.pop;
    if (this.cheatFlags) liftSpacePopulationCaps(this);
  }

  *selectables() {
    for (const s of this.squads) if (!s.dead) yield s;
    for (const u of this.units) if (!u.dead && !u.squad && u.selectable && !(u.isPad && u.padChild)) yield u;
  }

  selectablesInto(out) {
    out.length = 0;
    for (const s of this.squads) if (!s.dead) out.push(s);
    for (const u of this.units) if (!u.dead && !u.squad && u.selectable && !(u.isPad && u.padChild)) out.push(u);
    return out;
  }

  ownedCount(player, typeName) {
    const n = typeName.toUpperCase();
    let c = 0;
    for (const u of this.units)
      if (
        !u.dead &&
        !u.squad &&
        (u.player === player || (u.isStation && u.player.team === player.team)) &&
        (u.type.upperName ||= u.type.name.toUpperCase()) === n
      )
        c++;
    for (const s of this.squads)
      if (
        !s.dead &&
        s.player === player &&
        standsForSquadron(s) &&
        ((s.type.upperName ||= s.type.name.toUpperCase()) === n || (s.teamOf && (s.teamOf.upperName ||= s.teamOf.name.toUpperCase()) === n))
      )
        c++;
    return c;
  }

  holdQueues(u) {
    (this.queueHolders ||= new Set()).add(u);
  }
  *withQueues() {
    const set = this.queueHolders;
    if (!set) return;
    for (const u of set) {
      if (u.dead) {
        set.delete(u);
        continue;
      }
      if (u.buildQueues.size) yield u;
    }
  }

  queuedCount(player, type, teamWide = false) {
    let c = 0;
    for (const u of this.withQueues()) {
      if (u.player.team !== player.team) continue;
      for (const q of u.buildQueues.values()) for (const it of q) if (it.type === type && (teamWide || it.player === player)) c++;
    }
    return c;
  }

  queuesOf(builder, player) {
    const out = [];
    for (const [k, q] of builder.buildQueues) if (k.startsWith(player.id + ':')) out.push([k, q]);
    return out;
  }

  buildOptions(builder, player) {
    if (!builder.isPad)
      return builder.player === player ||
        ((builder.isStation || builder.type.bool('Is_Community_Property')) && builder.player.team === player.team)
        ? builder.buildList
        : [];
    if (builder.padOwner !== player || builder.padChild) return [];
    builder._lists ||= new Map();
    let l = builder._lists.get(player);
    if (!l) builder._lists.set(player, (l = buildListFor(builder.type, player.factionName)));
    return l;
  }

  marketOf(u) {
    return this.market?.[u.player?.factionName];
  }

  pursuit(u) {
    const rs = this.retreatState;
    return rs && u.player !== rs.player && u.player.id >= 0 && !rs.list.has(u) && !rs.list.has(u.squad) ? rs.pursue(u.player) : 1;
  }

  cantBuild(builder, type, player = null) {
    const p = player || (builder.isPad ? builder.padOwner : builder.player);
    if (!p) return 'Not under your control';
    if (builder.padLocked) return 'Locked';
    if (!this.buildOptions(builder, p).includes(type)) return 'Not available';
    const nameU = type.name.toUpperCase();
    if (isUpgradeType(type)) {
      if (p.upgrades.has(nameU)) return 'Already researched';
      if (this.queuedCount(p, type, true)) return this.queuedCount(p, type) ? 'In progress' : 'Already being researched by an ally';
    }
    for (const req of type.list('Tactical_Build_Prerequisites')) {
      const rt = db.type(req);
      const met = rt && isUpgradeType(rt) ? p.upgrades.has(req.toUpperCase()) : this.ownedCount(p, req) > 0;
      if (!met) return 'Requires ' + db.t(rt?.str('Text_ID') || req);
    }
    const L = k => type.num(k, 0);
    const standing = q =>
      this.ownedCount(q, type.name) +
      this.queuedCount(q, type) +
      this.companyCount(q, type) +
      q.reinforcements.filter(t => t === type).length;
    const team = (p.team && p.team.players) || [p],
      ever = q => (q.everBought && q.everBought.get(type)) || 0;
    if (L('Build_Limit_Current_Per_Player') > 0 && standing(p) >= L('Build_Limit_Current_Per_Player')) return 'Limit reached';
    if (L('Build_Limit_Current_For_All_Allies') > 0 && team.reduce((n, q) => n + standing(q), 0) >= L('Build_Limit_Current_For_All_Allies'))
      return 'Limit reached';
    if (L('Build_Limit_Lifetime_Per_Player') > 0 && ever(p) >= L('Build_Limit_Lifetime_Per_Player')) return 'Limit reached';
    if (L('Build_Limit_Lifetime_For_All_Allies') > 0 && team.reduce((n, q) => n + ever(q), 0) >= L('Build_Limit_Lifetime_For_All_Allies'))
      return 'Limit reached';
    if (!isUpgradeType(type)) {
      const pop = spacePop(type);
      if (pop > 0 && !battlePopulationLifted(this, p) && p.pop + pop + this.queuedPop(p) > p.popCap) return 'Population cap reached';
    }
    if (p.lockedTech && p.lockedTech.has(type)) return 'Not available';
    // A game mode may hold some types back (Battlefront mode keeps fighter numbers at its quota).
    const held = this.buildGate ? this.buildGate(p, type) : null;
    if (held) return held;
    if (p.human && !builder.isPad && builder.buildQueues) {
      const q = builder.buildQueues.get(p.id + ':' + type.str('Tactical_Production_Queue', 'Tactical_Units'));
      if (q && q.length >= db.constants.num('Max_Build_Queue', 5)) return 'Build queue full';
    }
    if (p.credits < buildCost(type, p.factionName)) return 'Not enough credits';
    return null;
  }

  companyCount(p, type) {
    if (!isCompanyType(type)) return 0;
    let c = 0;
    for (const t of companySpaceUnits(type)) c += this.ownedCount(p, t.name);
    return c;
  }

  queuedPop(p) {
    if (battlePopulationLifted(this, p)) return 0;
    let c = 0;
    for (const u of this.withQueues()) {
      if (u.player.team !== p.team) continue;
      for (const q of u.buildQueues.values()) for (const it of q) if (it.player === p && !isUpgradeType(it.type)) c += spacePop(it.type);
    }
    return c;
  }

  startBuild(builder, type, player = null) {
    const why = this.cantBuild(builder, type, player);
    if (why) return why;
    const p = player || (builder.isPad ? builder.padOwner : builder.player);
    p.credits -= buildCost(type, p.factionName);
    (p.everBought ||= new Map()).set(type, (p.everBought.get(type) || 0) + 1);
    if (builder.isPad) {
      this.raiseOnPad(builder, type, p);
      return null;
    }
    const qn = p.id + ':' + type.str('Tactical_Production_Queue', 'Tactical_Units');
    let q = builder.buildQueues.get(qn);
    if (!q) builder.buildQueues.set(qn, (q = []));
    this.holdQueues(builder);
    const m = builder.cmods,
      secs =
        buildTime(type) *
        (p.adjust ? p.adjust.build.space : 1) *
        (m && m.size ? m.factor(MOD.BUILD) : 1) *
        (this.cheatFlags ? this.cheatFlags.buildFactor(p) : 1);
    q.push({ type, total: secs, left: secs, player: p });
    if (this.bring) this.bring(type);
    this.audio.playFor(p, type.str('SFXEvent_Build_Started'));
    return null;
  }

  raiseOnPad(builder, type, p) {
    if (this.bring) {
      this.bring(type);
      const built = db.type(type.str('Tactical_Buildable_Constructed'));
      if (built) this.bring(built);
    }
    const uc = this.spawn(type, p, builder.x, builder.y, builder.heading);
    uc.padOf = builder;
    builder.padChild = uc;
    const secs = buildTime(type) * (p.adjust ? p.adjust.build.space : 1) * (this.cheatFlags ? this.cheatFlags.buildFactor(p) : 1);
    uc.construction = { left: secs, total: secs, result: db.type(type.str('Tactical_Buildable_Constructed')) };
    builder.obj.visible = !builder.type.bool('Hides_When_Built_On', true);
    this.audio.playFor(p, type.str('SFXEvent_Build_Started'));
    if (this.audible(builder.x, builder.y, p)) this.audio.playAt(p, p.faction.str('SFXEvent_Tactical_Object_Building_Started'), builder.x, builder.y);
    return uc;
  }

  scriptBuild(pad, type, check) {
    const p = pad && pad.isPad ? pad.padOwner : null;
    if (!p || pad.dead || pad.padChild || !type) return false;
    if (check && (!this.buildOptions(pad, p).includes(type) || this.cantBuild(pad, type, p))) return false;
    (p.everBought ||= new Map()).set(type, (p.everBought.get(type) || 0) + 1);
    this.raiseOnPad(pad, type, p);
    return true;
  }

  cancelBuild(builder, queueName, index) {
    const q = builder.buildQueues.get(queueName);
    if (!q || !q[index]) return;
    const [it] = q.splice(index, 1);
    it.player.credits += buildCost(it.type, it.player.factionName);
    if (it.player.everBought && it.player.everBought.get(it.type) > 0)
      it.player.everBought.set(it.type, it.player.everBought.get(it.type) - 1);
    this.audio.playFor(it.player, it.type.str('SFXEvent_Build_Cancelled'));
  }

  completeBuild(builder, type, player = null) {
    const p = player || builder.player;
    p.stats.built++;
    if (isUpgradeType(type)) {
      this.applyUpgrade(p, type, builder);
      this.upgradeObject(p, type, builder);
      this.onEvent('upgrade', { player: p, type });
      return;
    }
    if (p.human) {
      p.reinforcements.push(type);
      this.recountPop();
      if (!this.audio.playFor(p, type.str('SFXEvent_Build_Complete')))
        this.audio.playFor(p, p.faction.str('Reinforcements_Ready_SFXEvent'));
      this.onEvent('reinforcementReady', { player: p, type });
      return;
    }
    if (this.goals && this.scripts && !this.scripts.plansOff) {
      (p.aiPool ||= []).push({ type, owner: null });
      p.reinforcements.push(type);
      this.recountPop();
      this.audio.playFor(p, type.str('SFXEvent_Build_Complete'));
      this.onEvent('reinforcementReady', { player: p, type });
      return;
    }
    this.arrive(p, type, builder);
  }

  arrive(p, type, builder = p.station) {
    const sp = p.spawnPoints.length
      ? p.spawnPoints[p.stats.built % p.spawnPoints.length]
      : { x: (builder ? builder.x : 0) + 400, y: builder ? builder.y : 0, heading: builder ? builder.heading : 0 };
    const jitter = () => rand(-160, 160);
    const e = this.spawn(type, p, sp.x + jitter(), sp.y + jitter(), sp.heading, { hyperspace: true });
    this.audio.playFor(p, type.str('SFXEvent_Build_Complete'));
    this.onEvent('built', { player: p, type, entity: e });
    return e;
  }

  reinforcementFits(player, type) {
    const room = this.popRoom(player);
    return this.conquestFleet ? this.conquestFleet.fits(type, room) : room >= reinforcePop(type);
  }

  reinforceStep(p, pool, at, st) {
    if (this.reinforcementsOff?.has(String(p.factionName || '').toUpperCase())) return null;
    const entry = pool[pool.length - 1],
      type = entry && entry.type;
    if (!type) {
      if (pool.length) pool.pop();
      return null;
    }
    if (!p.reinforcements.includes(type)) {
      pool.pop();
      return null;
    }
    if (!this.reinforcementFits(p, type) || this.conquestFleet?.blocked(p, type)) return null;
    if (this.buildGate && this.buildGate(p, type)) return null;
    const th = this.startFacing(p);
    for (let i = 0; i < 10; i++) {
      const a = th + i * 0.6283185;
      const x = Math.min(this.max.x, Math.max(this.min.x, at.x - Math.cos(a) * st.r));
      const y = Math.min(this.max.y, Math.max(this.min.y, at.y - Math.sin(a) * st.r));
      if (!this.cantReinforce(p, x, y, footprintOf(type), type, th)) {
        pool.pop();
        const k = p.reinforcements.indexOf(type),
          j = p.aiPool ? p.aiPool.indexOf(entry) : -1;
        if (k >= 0) p.reinforcements.splice(k, 1);
        if (j >= 0) p.aiPool.splice(j, 1);
        this.onReinforce?.(p.factionName, type?.name ?? type);
        const e = this.spawn(type, p, x, y, th, { hyperspace: true });
        this.bonusArrival(p, type, e);
        this.audio.playFor(p, p.faction.str('Reinforcements_Enroute_SFXEvent'));
        this.onEvent('built', { player: p, type, entity: e });
        st.r = this.insidePrevention(p, at) ? 1000 : 0;
        return e;
      }
      if (st.r === 0) break;
    }
    st.r += 500;
    return null;
  }

  // Population still free on the battlefield. Skirmish counts queued
  // reinforcements in p.pop, a campaign battle does not.
  popRoom(p) {
    if (battlePopulationLifted(this, p)) return p.popCap;
    let fielded = p.pop;
    if (!this.campaign) for (const t of p.reinforcements) fielded -= spacePop(t);
    return p.popCap - fielded;
  }

  insidePrevention(p, at) {
    for (const u of this.units) {
      if (u.dead || u.player.team === p.team) continue;
      const r = u.type.num('Reinforcement_Prevention_Radius', 0);
      if (r > 0 && (u.x - at.x) ** 2 + (u.y - at.y) ** 2 < r * r) return true;
    }
    return false;
  }

  startFacing(p) {
    const sp = p.spawnPoints && p.spawnPoints[0];
    return sp && Number.isFinite(sp.heading) ? sp.heading : 0;
  }

  laneFor(type, x, y, heading) {
    const own = laneLayers(type),
      squad = !own && type.has('Squadron_Units');
    if (!own && !squad) return null;
    const L = (this._lane ||= {}),
      [along, across] = laneExtentsOf(type),
      K = db.constants.num('Space_Reinforcement_Collision_Check_Distance', 200),
      c = Math.cos(heading),
      s = Math.sin(heading),
      back = K + Math.max(0, along - across),
      front = Math.max(0, along - across);
    L.layer = squad ? 4 : own;
    L.squad = squad;
    L.r = across;
    L.ax = x - c * back;
    L.ay = y - s * back;
    L.bx = x + c * front;
    L.by = y + s * front;
    return L;
  }

  laneHits(L, u) {
    if (u.isFighter || u.isSquad) return false;
    const bits = laneLayers(u.type);
    if (!(bits & 8)) {
      if (!(bits & L.layer)) return false;
      if (L.squad && bits === 4) return false;
    }
    if (u.type.behaviors().has('SPACE_OBSTACLE')) {
      const o = obstacleCircleOf(u.type),
        h = u.heading || 0,
        cx = u.x + Math.cos(h) * o.ox - Math.sin(h) * o.oy,
        cy = u.y + Math.sin(h) * o.ox + Math.cos(h) * o.oy,
        r = L.r + o.r;
      return segSeg2(L.ax, L.ay, L.bx, L.by, cx, cy, cx, cy) < r * r;
    }
    const e = hardExtentsOf(u.type),
      r = L.r + Math.max(e[0], e[1]),
      go = !(bits & 8) && u.speed > 0.5 ? (u.speed * LANE_FRAMES) / LOGIC_FPS : 0,
      ex = u.x + Math.cos(u.heading || 0) * go,
      ey = u.y + Math.sin(u.heading || 0) * go;
    return segSeg2(L.ax, L.ay, L.bx, L.by, u.x, u.y, ex, ey) < r * r;
  }

  // The engine's call-in test: not fogged, outside every enemy Reinforcement_Prevention_Radius, inside the map box,
  // and an arrival lane (the type's hard extents) clear of its own layer and the static layer. Asteroid fields,
  // nebulae and ion storms are static-layer obstacles, so they refuse a drop only when they reach that lane; the
  // ship's whole model footprint is not tested against them. Testing it refused nearly every spot for large ships
  // on maps full of fields. `size` is kept for callers and no longer used.
  cantReinforce(player, x, y, size = 0, type = null, heading = undefined) {
    if (x < this.min.x || x > this.max.x || y < this.min.y || y > this.max.y) return 'Outside the battle area';
    let seen = !this.fog;
    const lane = type ? this.laneFor(type, x, y, heading ?? this.startFacing(player)) : null;
    for (const u of this.units) {
      if (u.dead) continue;
      if (u.hyper) {
        if (!seen && u.player.team === player.team && (u.x - x) ** 2 + (u.y - y) ** 2 <= u.revealRange * u.revealRange) seen = true;
        continue;
      }
      if (lane && this.laneHits(lane, u)) {
        const t = u.type;
        if (t.bool('Is_Ion_Storm')) return 'Inside an ion storm';
        if (t.bool('Is_Nebula')) return 'Inside a nebula';
        if (t.bool('Is_Asteroid_Field')) return 'Inside an asteroid field';
        return 'Something is in the way of the arrival';
      }
      const d2 = (u.x - x) ** 2 + (u.y - y) ** 2;
      if (u.player.team === player.team) {
        if (!seen && d2 <= u.revealRange * u.revealRange) seen = true;
      } else {
        const r = u.type.num('Reinforcement_Prevention_Radius', 0);
        if (r > 0 && d2 < r * r)
          return u.type.bool('Is_Interdictor') ? 'An enemy gravity well blocks hyperspace here' : 'Too close to an enemy structure';
      }
    }
    for (const r of this.reveals) if (revealApplies(r, player.id, player.team.id) && (r.x - x) ** 2 + (r.y - y) ** 2 < r.r * r.r) seen = true;
    return seen ? null : 'No line of sight to that area';
  }

  freeSpot(type, x, y, startDeg = 0) {
    const L = layerMask(type);
    if (type.has('Squadron_Units') || L === 8 || !type.str('Space_Layer').trim() || type.behaviors().has('SPACE_OBSTACLE')) return null;
    const e = boxHalfOf(type),
      step = Math.max(e[0], e[1]) * 2 * 1.2;
    if (!(step > 0)) return null;
    const blocked = (qx, qy) =>
      this.units.some(o => {
        if (o.dead || o.isFighter || o.hyper || o.squad || layerMask(o.type) === 8) return false;
        const f = boxHalfOf(o.type);
        return Math.abs(o.x - qx) <= f[0] + e[0] && Math.abs(o.y - qy) <= f[1] + e[1];
      });
    if (!blocked(x, y)) return null;
    for (let r = step; r < 2500; r += step)
      for (let deg = startDeg; deg <= startDeg + 360; deg += 22.5) {
        const a = (deg * Math.PI) / 180,
          qx = x + Math.cos(a) * r,
          qy = y + Math.sin(a) * r;
        if (!blocked(qx, qy)) return { x: qx, y: qy };
      }
    return null;
  }

  deployReinforcement(player, type, x, y, heading) {
    const i = player.reinforcements.indexOf(type);
    if (i < 0) return 'Not available';
    if (!this.reinforcementFits(player, type)) return 'Population cap reached';
    if (this.conquestFleet?.blocked(player, type)) return 'Fighter quota reached';
    const why = this.cantReinforce(player, x, y, footprintOf(type), type, Number.isFinite(heading) ? heading : this.startFacing(player));
    if (why) return why;
    player.reinforcements.splice(i, 1);
    this.onReinforce?.(player.factionName, type?.name ?? type);
    const e = this.spawn(type, player, x, y, heading, { hyperspace: true });
    this.bonusArrival(player, type, e);
    this.audio.playFor(player, (type?.str ? type.str('SFXEvent_Fleet_Move').trim() : '') || player.faction.str('Reinforcements_Enroute_SFXEvent'));
    this.onEvent('built', { player, type, entity: e });
    return null;
  }

  buildersOf(p) {
    const out = [];
    for (const u of this.units)
      if (
        !u.dead &&
        !u.isPad &&
        !u.construction &&
        u.buildList &&
        u.buildList.length &&
        (u.player === p || u === p.station || (u.player.team === p.team && u.type.bool('Is_Community_Property')))
      )
        out.push(u);
    return out;
  }

  applyUpgrade(p, type, at = null) {
    const raisesStation = type.sub('Abilities').some(ab => ab.children.some(a => a.tag.toLowerCase() === 'starbase_upgrade_ability'));
    if (!raisesStation) p.upgrades.add(type.name.toUpperCase());
    this.bonusSource(type, p, null, true);
    for (const ab of type.sub('Abilities')) {
      for (const a of ab.children) {
        const kind = a.tag.toLowerCase();
        if (kind === 'starbase_upgrade_ability') this.upgradeStation(p, at);
        else if (kind === 'income_stream_mod_ability') {
          p.incomeMods.push({
            mult: a.num('Income_Multiplier', 1),
            add: a.num('Income_Additive_Value', 0),
            stack: a.val('Stacking_Category').trim(),
            source: a.val('Target_Stream_Source').toUpperCase()
          });
        } else if (kind === 'bounty_on_faction_ability') {
          this.bounty.add(
            p,
            a,
            type.name.toUpperCase(),
            this.players.filter(q => q.id >= 0 && q.team === p.team)
          );
        }
      }
    }
  }

  // An effect type a script places, or hangs on a unit (host), by a bone of it if one is named.
  scriptEffect(type, player, at, host = null, bone = '') {
    return addEffect(this, type, player, at, nextId++, host, bone);
  }

  // A finished upgrade is a game object owned by the buyer. Mods hang a Lua_Script on it
  // (Get_Type, Get_Owner, Despawn) to spawn units or grant effects, so it has to exist for scripts.
  upgradeObject(p, type, at = null) {
    if (!type.str('Lua_Script').trim()) return null;
    const host = (at && !at.dead && at) || p.station,
      o = new TacticalMarker(
        { type, id: nextId++, pos: host ? [host.x, host.y, host.z || 0] : [0, 0, 0], rot: [0, 0, host ? (host.heading * 180) / Math.PI : 0] },
        () => p
      );
    this.upgradeObjects = (this.upgradeObjects || []).filter(u => !u.dead);
    this.upgradeObjects.push(o);
    return o;
  }

  upgradeStation(p, at = null) {
    const old = at && at.isStation ? at : p.station;
    if (!old || old.dead) return;
    const main = old === p.station;
    const next = db.type(old.type.str('Next_Level_Base'));
    if (!next) return;
    const frac = old.healthFrac;
    const queues = old.buildQueues;
    const sel = old.selected;
    const pad = old.padOf,
      padOwner = pad && pad.padOwner,
      padShown = pad && pad.obj.visible;
    this.removeUnit(old);
    if (old.mapIndex !== undefined) this.mapGone.add(old.mapIndex);
    const st = this.spawn(next, old.player, old.x, old.y, old.heading);
    if (pad) {
      st.padOf = pad;
      pad.padChild = st;
      pad.padOwner = padOwner;
      pad.obj.visible = padShown;
    }
    st.buildQueues = queues;
    this.holdQueues(st);
    st.selected = sel;
    const carried = old.garrison.flatMap(g => g.live.filter(sq => !sq.dead));
    for (const sq of carried) sq.carrier = st;
    for (const g of st.garrison) {
      g.live = carried.filter(sq => sq.type === g.type);
      g.spawned = Math.min(g.want, g.live.length);
    }
    const kept = new Set(st.garrison.flatMap(g => g.live));
    for (const sq of carried)
      if (!kept.has(sq)) {
        if (st.garrison[0]) st.garrison[0].live.push(sq);
      }
    for (const h of st.hardpoints) h.health = h.maxHealth * Math.max(frac, 0.5);
    st.health = st.maxHealth * Math.max(frac, 0.5);
    if (main) p.station = st;
    this.forEveryone().fx.flash(st.x, st.y, st.z, st.visualRadius * 2.5, 0x99ccff);
    this.onEvent('stationUpgraded', { player: p, station: st, old });
    this.recountPop();
  }

  // A direct impact needs the armour multiplier for its particles and sound. A shield that takes
  // the entire hit returns null. A hit stopped before reaching armour uses the ordinary effects.
  damage(target, amount, opts) {
    if (this.pilotAbilities?.blocks(target, opts)) return;
    if (this.battleRules?.ranks && opts?.from) noteHit(this, target, amount, opts.from);
    const hook = this.onUnitHit,
      from = opts && opts.from;
    if (!hook || !from || target.dead || inJump(target) || target.invulnerable || target.limbo) return this.applyDamage(target, amount, opts);
    const before = target.health + (target.shield || 0);
    const armor = this.applyDamage(target, amount, opts);
    hook(target, from, before - target.health - (target.shield || 0));
    return armor;
  }

  applyDamage(
    target,
    amount,
    {
      damageType,
      hp = null,
      attacker = null,
      shields = true,
      hull = true,
      x,
      y,
      z,
      fx = null,
      quiet = false,
      from = null,
      proj = null,
      script = false
    } = {}
  ) {
    // A script's Take_Damage is plain damage, and the engine lets plain damage through Make_Invulnerable.
    if (target.dead || inJump(target) || (target.invulnerable && !script) || target.limbo) return;
    if (this.cheatFlags && this.cheatFlags.isGodlike(target, target.player)) return;
    const retreating = this.retreatState?.list.has(target);
    if (retreating) {
      if (this.retreatState.phase === 'flight') return;
      amount *= this.retreatState.damaged(target.player);
    }
    if (proj && from && from.mods && from.mods.diminish !== false && normalDamage(proj)) amount *= diminishedHit(target, this.time);
    amount *= target.mods.damageTaken * this.defenseOf(target);
    if (proj) this.projectileMods.apply(this.time, target, proj, (u, pm, fresh) => {
      if ((u.cmods ||= new CombatMods()).set(pm.type, pm.key, pm, pm.value)) u.applyBonuses();
      if (fresh && pm.spaceFx && this.viewerSees(u)) this.fx.attachFx?.(u, pm.spaceFx, pm.dur);
    });
    {
      const by = attacker && (attacker.player || attacker);
      if (by && by.adjust && by !== target.player) amount *= by.adjust.damage;
    }
    if (amount <= 0) return;
    target.lossRate = this.damageRate(target) + amount / 2;
    target.lossAt = this.time;
    if (from && !from.dead) {
      const m = (target.hurtBy ||= new Map()),
        r = m.get(from);
      if (r) {
        r.v = r.v * Math.exp(-(this.time - r.at) / 6) + amount;
        r.at = this.time;
        r.tracked += amount;
      } else {
        if (m.size > 12) m.clear();
        m.set(from, { v: amount, at: this.time, tracked: amount });
      }
      if (target.hurtByNext === undefined) target.hurtByNext = this.nextAttackerDecay(target);
    }
    if (quiet) x = undefined;
    target.lastHitTime = this.time;
    target.radarHit = 3;
    if (attacker) {
      this.lastCombat = this.time;
      const v = this.viewer;
      const from = attacker.player || attacker;
      if (v && (target.player?.team === v.team || from.team === v.team)) this.lastViewerCombat = this.time;
      if (this.onlookers) for (const side of [target.player?.team, from.team]) if (side) side.lastCombat = this.time;
    }
    target.lastAttacker = attacker;
    const alerts = (this.lastBaseAlert ||= new Map()),
      team = target.player.team;
    if (target.isStation && team.players.some(p => p.human) && this.time - (alerts.get(team) ?? -99) > 30) {
      alerts.set(team, this.time);
      const v = this.viewer,
        alarm = target.player.faction.str('SFXEvent_Space_Base_Under_Attack_Announcement');
      if (this.onlookers) for (const player of team.players) player.human && this.audio.playFor(player, alarm);
      else this.audio.playFor(v && v.team === team ? v : team.players.find(p => p.human), alarm);
      this.onEvent('baseAttacked', { unit: target });
    }
    if (shields && target.maxShield > 0 && this.inIonStorm(target)) {
      if (target.isActive('DEFEND')) useAbility(this, target, 'DEFEND', false);
    } else if (shields && target.maxShield > 0 && target.shieldDownTimer > 0) {
      const inc = Math.trunc(LOGIC_FPS * db.constants.num('Depleted_Shield_Damage_Increment', 0.25)) / LOGIC_FPS;
      // (a script can keep a shield down for longer than that)
      if (inc > 0)
        target.shieldDownTimer = Math.max(
          target.shieldDownTimer,
          Math.min(db.constants.num('Depleted_Shield_Disable_Time', 5), target.shieldDownTimer + inc)
        );
    } else if (shields && target.shield > 0 && target.maxShield > 0) {
      const k = db.damageMod(damageType, target.shieldArmor),
        d = amount * k,
        took = target.shieldSides ? absorb(target, d, x, y, from || attacker) : Math.min(d, target.shield);
      if (!target.shieldSides) target.shield -= took;
      if (target.shield <= 0) {
        target.shield = 0;
        target.shieldDownTimer = db.constants.num('Depleted_Shield_Disable_Time', 5);
        if (target.abilities?.some(s => s.def.kind === 'DEFEND' && s.active)) useAbility(this, target, 'DEFEND', false);
      }
      target.shieldFlash = SHIELD_FLASH + SHIELD_FADE;
      if (x !== undefined) {
        target.shieldAt.x = x;
        target.shieldAt.y = y;
        target.shieldAt.z = z ?? target.z;
      } else {
        target.shieldAt.x = target.x;
        target.shieldAt.y = target.y;
        target.shieldAt.z = target.z;
      }
      if (!(k > 0) || d <= took) {
        if (!proj && this.viewerSees(target)) this.fx.shieldHit(x, y, z, target, fx && fx.shield);
        return null; // A fully absorbed shot has a shield impact and no area blast.
      }
      amount = (d - took) / k;
    }
    if (proj && target.energy && target.energy.value > 0 && proj.bool('Projectile_Does_Energy_Damage')) {
      const k = db.damageMod(damageType, target.shieldArmor) || 1,
        d = amount * k,
        drained = Math.min(target.energy.value, d);
      target.energy.value -= drained;
      if (drained > 0 && proj.bool('Projectile_Disables_Engines_When_Power_Drained')) {
        const secs = this.engineCut(target, proj.num('Projectile_Disable_Engines_Duration', 0));
        if (secs > 0) addStatus(this, target, { kind: 'ENGINES_OFF', source: null, dur: secs, speed: 0 });
      }
      if (d <= drained) return;
      amount = (d - drained) / k;
    }
    const armorMod = db.damageMod(damageType, target.armor);
    if (!hull) return armorMod;
    const before = target.healthFrac;
    if (target.player.human && !target.isStation && this.time - (target.lastAlarm ?? -99) > 30) {
      const alarm = target.type.str('SFXEvent_Unit_Under_Attack');
      if (alarm && this.time - (this.lastAlarm ?? -99) > 8) {
        target.lastAlarm = this.lastAlarm = this.time;
        this.audio.playFor(target.player, alarm, target);
      }
    }
    const d = amount * armorMod;
    if (!proj && this.viewerSees(target)) this.fx.hit(x, y, z, Math.min(40, 6 + d * 0.5), fx && fx.hit);
    const part = hp && hp.unit === target ? hp.route : null;
    if (part && part.destroyable) {
      if (!part.alive) return armorMod;
      part.health -= d;
      if (part.health <= 0) {
        this.destroyHardpoint(target, part, attacker);
        if (target.hpDies && !target.hardpoints.some(h => h.destroyable && h.alive)) {
          target.health = 0;
          this.kill(target, attacker);
          return armorMod;
        }
      }
      this.damageProxies(target);
      this.healthVoice(target, before, attacker);
    } else {
      target.health -= d;
      if (target.health <= 0) this.kill(target, attacker);
      else {
        this.damageProxies(target);
        this.healthVoice(target, before, attacker);
      }
    }
    return armorMod;
  }

  pullPools(u) {
    const M = u.maxHealth;
    if (!(M > 0)) return;
    const k = (this.hullGap ??= db.constants.num('Hull_Vs_Hard_Points_Health_Constraint', 0.2));
    let sumH = 0,
      sumM = 0,
      live = 0;
    for (const h of u.hardpoints)
      if (h.destroyable) {
        sumM += h.maxHealth;
        if (h.alive && h.health > 0) {
          sumH += h.health;
          live++;
        }
      }
    if (!(sumM > 0)) return;
    const share = live && sumH > 0 ? sumH / sumM : 0,
      lim = Math.min(1, share + k);
    if (u.hpDies && u.health / M > lim) u.health = Math.min(M, Math.max(0, M * lim));
    const e = Math.max((share - Math.min(u.health / M + k, 1)) * sumM, 0);
    if (e > 0)
      for (const h of u.hardpoints)
        if (h.destroyable && h.alive && h.health > 0) {
          const a = (h.health / sumM) * e;
          if (a > 0) {
            h.health -= a;
            if (h.health <= 0) this.destroyHardpoint(u, h, null);
          }
        }
  }

  damageProxies(u) {
    const loose = u.proxies.filter(p => p.damage && !p.hp);
    if (!loose.length) return;
    const want = Math.floor((1 - u.healthFrac) * (loose.length + 1));
    for (let i = 0; i < want && i < loose.length; i++)
      if (!loose[i].on) {
        loose[i].on = true;
        u.pendingProxies.push(loose[i]);
      }
  }

  randomHardpoint(u) {
    const hs = u.hardpoints,
      n = hs.length;
    if (!u.hpDriven || !n) return null;
    const s = Math.min(n - 1, Math.floor(simRandom() * n));
    for (let k = 0; k < n; k++) {
      const h = hs[(s + k) % n];
      if (h.destroyable && h.alive) return h;
    }
    return null;
  }

  nearestHardpoint(target, x, y, z = 0) {
    let best = null,
      bd = Infinity;
    for (const h of target.hardpoints) {
      if (!h.targetable || (h.destroyable && !h.alive)) continue;
      h.worldPos(_p);
      const d = (_p.x - x) ** 2 + (_p.y - y) ** 2 + (_p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }

  pickHardpoint(target, x, y, by = null) {
    const set = by ? setOf(by) : null,
      order = set && set.hardPoints && set.hardPoints.length ? set.hardPoints : null;
    let best = null,
      bd = Infinity,
      bk = Infinity;
    for (const h of target.hardpoints) {
      if (!canAimAt(h) || !h.destroyable) continue;
      const kind = h.kind.replace(/^HARD_POINT_/, '');
      if (set && set.noHardPoints && set.noHardPoints.has(kind)) continue;
      const i = order ? order.indexOf(kind) : -1,
        k = order ? (i < 0 ? 1e18 : i + 1) : 0;
      h.worldPos(_p);
      const d = x === undefined ? 0 : (_p.x - x) ** 2 + (_p.y - y) ** 2;
      if (k < bk || (k === bk && d < bd)) {
        bk = k;
        bd = d;
        best = h;
      }
    }
    return best;
  }

  destroyHardpoint(unit, hp, attacker) {
    hp.alive = false;
    hp.health = 0;
    hp.worldPos(_p);
    if (this.viewerSees(unit)) {
      this.fx.explosion(_p.x, _p.y, _p.z, 45, false, particleFile(hp.def.str('Death_Explosion_Particles')));
      this.audio.play(hp.def.str('Death_Explosion_SFXEvent'), _p.x, _p.y, undefined, _p.z);
    }
    for (const px of unit.proxies)
      if (px.hp === hp && !px.on) {
        px.on = true;
        unit.pendingProxies.push(px);
      }
    if (hp.part) hp.part.visible = false;
    if (hp.decal) hp.decal.visible = true;
    if (WEAPON_HARDPOINTS.has(hp.kind)) unit.sides = null;
    if (hp.kind === 'HARD_POINT_ENGINE' && !unit.engineAlive())
      for (const st of unit.abilities)
        if (st.active && (st.def.kind === 'TURBO' || st.def.kind === 'SPOILER_LOCK')) useAbility(this, unit, st.def.kind, false);
    if (hp.kind === 'HARD_POINT_GRAVITY_WELL')
      for (const st of unit.abilities) if (st.active && st.def.kind === 'INTERDICT') useAbility(this, unit, 'INTERDICT', false);
    if (hp.kind === 'HARD_POINT_SHIELD_GENERATOR' && unit.shieldGenerators() === 0) {
      unit.shield = 0;
      if (!(unit.shieldDownTimer > 0)) unit.shieldDownTimer = db.constants.num('Depleted_Shield_Disable_Time', 5);
    }
    hp.smoke = !unit.proxies.some(px => px.hp === hp);
    if (hp.smoke) unit.smokingPoints++;
    if (unit.player && unit.player.human) {
      const ev = unit.type.tuples('SFXEvent_Hardpoint_Destroyed').find(t => t[0].toUpperCase() === hp.kind);
      if (ev && ev[1]) this.audio.playFor(unit.player, ev[1], unit);
    }
    if (unit.isStation) {
      const level = stationLevel(unit),
        was = unit.stationLevel ?? unit.type.num('Base_Level', 0);
      if (level !== was) {
        unit.stationLevel = level;
        this.onEvent('stationLevelLost', { unit, level });
      }
    }
  }

  cloneType(t) {
    let l = t._clones;
    if (!l) {
      const all = t.list('Death_Clone'),
        of = k => {
          const out = [];
          for (let i = 0; i + 1 < all.length; i += 2) if (all[i].toUpperCase() === k && db.type(all[i + 1])) out.push(db.type(all[i + 1]));
          return out;
        };
      l = t._clones = of('DAMAGE_NORMAL');
    }
    if (!l.length) return t;
    return l.length === 1 ? l[0] : l[Math.min(l.length - 1, Math.floor(simRandom() * l.length))];
  }

  addCredits(p, v) {
    const was = p.credits;
    p.credits = Math.max(0, Math.min(p.creditCap, was + v));
    return p.credits - was;
  }

  collectBounty(entity, at, killer) {
    const b = this.bounty;
    if (!b.enabled || !killer || killer.id < 0 || entity.isPad || entity.underConstruction) return;
    const owner = entity.player;
    if (owner && owner.team === killer.team) return;
    const value = bountyValue(entity.type, !!this.skirmish);
    for (const [p, n] of b.payouts(
      this.players.filter(q => q.id >= 0),
      killer,
      owner ? owner.factionName : '',
      value,
      (x, y) => x.team === y.team
    )) {
      const got = n * (p.adjust ? p.adjust.credit : 1);
      this.addCredits(p, got);
      p.bounty += n;
      if (this.showsPlayer(p)) this.fx.floatText(at.x, at.y, at.z + at.height, '+' + n);
    }
  }

  razable(t) {
    return !!t && !t.dead && !t.squad && t.mapIndex !== undefined && t.type.num('Tactical_Respawn_Time_In_Secs', 0) > 0;
  }

  respawnLater(u) {
    const after = u.mapIndex !== undefined && !u.squad ? u.type.num('Tactical_Respawn_Time_In_Secs', 0) : 0;
    if (!(after > 0)) return;
    this.respawns.push({
      at: this.time + after,
      type: u.type,
      x: u.x,
      y: u.y,
      z: u.z,
      heading: u.heading,
      mapIndex: u.mapIndex,
      owner: u.capture ? this.neutral : u.player,
      old: u
    });
  }

  respawnDue() {
    const due = this.respawns.filter(r => r.at <= this.time);
    if (!due.length) return;
    this.respawns = this.respawns.filter(r => r.at > this.time);
    for (const r of due) {
      const owner = r.owner && (r.owner.id < 0 || !r.owner.defeated) ? r.owner : this.neutral,
        u = this.spawn(r.type, owner, r.x, r.y, r.heading);
      if (!u || u.isSquad) continue;
      if (r.old && r.old.mapIndex === r.mapIndex) r.old.mapIndex = undefined;
      this.mapGone.delete(r.mapIndex);
      u.z = r.z;
      u.mapIndex = r.mapIndex;
      u.syncObj?.();
      this.mapObjects?.set(r.mapIndex, [u]);
    }
  }

  kill(u, attacker) {
    if (u.dead) return;
    if (u.cannotDie) {
      u.health = Math.max(1, u.health);
      return;
    }
    if (u.hurtByShips) credit(this, u);
    this.removeUnit(u);
    if (u.mapIndex !== undefined && !u.squad) this.mapGone.add(u.mapIndex);
    this.respawnLater(u);
    const projectile = deathBlast(u.type);
    if (projectile) this.detonate(projectile, u.player, u.x, u.y, rangedTargetHeight(u));
    for (const pick of survivorPicks(u.type)) {
      const a = simRandom() * Math.PI * 2,
        d = (u.hitRadius > 0 ? u.hitRadius : 20) + 20;
      this.spawn(pick, u.player, u.x + Math.cos(a) * d, u.y + Math.sin(a) * d, u.heading || 0);
    }
    for (const h of u.hardpoints)
      if (h.destroyable && h.alive) {
        h.alive = false;
        h.health = 0;
      }
    const big = u.visualRadius,
      size = clamp(big * 1.1, 14, 600),
      ct = this.cloneType(u.type),
      spins = ct.bool('Spin_Away_On_Death') && simRandom() <= ct.num('Spin_Away_On_Death_Chance', 0),
      spin = spins && !(this.ground?.numbers.craftFall && isOnGround(this.ground, u)),
      boom = particleFile(u.type.list('Death_Explosions')[0]);
    if (this.viewerSees(u)) {
      if (spin) {
        this.fx.explosion(u.x, u.y, u.z, size, false, particleFile(ct.list('Spin_Away_On_Death_Explosion')[0]));
        const sfx = ct.str('Spin_Away_On_Death_SFXEvent_Start_Die');
        if (sfx) this.audio.playFrom(u, sfx, u.x, u.y);
      } else {
        this.fx.explosion(u.x, u.y, u.z, size, big > 120, boom);
        this.audio.play(
          u.type.str('Death_SFXEvent_Start_Die') || (big > 120 ? 'Unit_Star_Destroyer_Death_SFX' : 'Unit_Fighter_Death_SFX'),
          u.x,
          u.y,
          undefined,
          u.z
        );
      }
    }
    const seen = u.l1x !== undefined;
    // A wreck tumbling away in the fog stays hidden like the ship it was.
    if (!(this.wrecks && leaveWreck(this, u, ct)) && this.viewerSees(u))
      this.fx.deathClone(
      u,
      ct.name,
      spin,
      seen ? (u.x - u.l1x) * LOGIC_FPS : 0,
      seen ? (u.y - u.l1y) * LOGIC_FPS : 0,
      seen ? (u.z - u.l1z) * LOGIC_FPS : 0,
      spin ? boom : '',
      size
    );
    if (this.scripts) addScriptedWreck(this, u, ct, nextId++, spin);
    if (u.player && u.player.id >= 0 && !u.underConstruction) {
      u.player.stats.lost++;
      if (u.player.human && !u.isFighter && this.time - (this.lastLossVoice ?? -99) > 8) {
        this.lastLossVoice = this.time;
        this.audio.playFor(
          u.player,
          u.type.str('SFXEvent_Unit_Lost') ||
            u.player.factionName[0].toUpperCase() + 'HD_' + (u.isStructure ? 'Structure_Destroyed' : 'Unit_Destroyed')
        );
      }
    }
    if (attacker && attacker.id >= 0) attacker.stats.killed++;
    this.onEvent('killed', { unit: u, killer: attacker || null });
    if (u.squad) {
      const s = u.squad;
      s.fighters = s.fighters.filter(f => f !== u);
      this.collectBounty(u, u, attacker);
      if (!s.fighters.length) {
        s.dead = true;
        this.dogRemove(s);
        this.onEvent('died', { entity: s });
      }
    } else {
      this.onEvent('died', { entity: u });
      this.collectBounty(u, u, attacker);
    }
    if (u.padOf) {
      const pad = u.padOf;
      pad.padChild = null;
      // a pad that cannot be captured stays with its player, or nobody could ever build on it again
      pad.padOwner = !pad.capture && pad.player.id >= 0 ? pad.player : null;
      if (pad.capture) pad.capture.progress = 0;
      // Destroy_When_Child_Dies (the mining asteroid under an extractor): the pad goes with its building and
      // comes back after its Tactical_Respawn_Time_In_Secs, not at once.
      if (!pad.dead && pad.type.bool('Destroy_When_Child_Dies') && this.razable(pad)) {
        this.removeUnit(pad);
        this.mapGone.add(pad.mapIndex);
        this.respawnLater(pad);
        this.onEvent('died', { entity: pad });
      } else pad.obj.visible = true;
    }
    if (u.isStation && u.player.team.station === u && !this.campaign) {
      const next = this.nextStation(u.player.team, u);
      if (next) u.player.team.station = next;
      else this.checkVictory(u.player.team);
    }
    this.recountPop();
  }

  checkVictory(loser) {
    loser.defeated = true;
    const alive = this.teams.filter(t => !t.defeated && !t.mapSide);
    if (alive.length === 1) {
      this.winner = alive[0];
      this.onEvent('gameover', { winner: alive[0] });
    } else if (alive.length > 1) this.onEvent('teamDefeated', { team: loser, winner: alive[0] });
  }

  update(dt) {
    this.updateBegin(dt);
    this.updateSome(Infinity);
    this.updateEnd();
  }

  updateBegin(dt) {
    const beginFrom = performance.now();
    this.stepDt = dt;
    this.stepAt = 0;
    this.time += dt;
    this.launches = 0;
    if (this.singleUnits) this.partSquadrons();
    if (this.cheatFlags) topUpSpaceCredits(this);
    if (this.respawns.length) this.respawnDue();
    if (this.repairs && this.repairs.size) this.tickRepairs(dt);
    const units = this.units;
    this.interdictors.length = 0;
    this.obstacles = units.filter(o => !o.dead && (!o.hyper || isPartlyThrough(o)) && inLookTree(o.type));
    const grid = this.obstacleGrid || (this.obstacleGrid = new Map());
    for (const l of grid.values()) l.length = 0;
    for (const o of this.obstacles) {
      const c = this.cullOf(o),
        r =
          Math.max(o.radius || 0, o.hitRadius || 0, o.collR || 0, c ? Math.hypot(c[0] - o.x, c[1] - o.y) + Math.hypot(c[3], c[4]) : 0) +
          PROBE_PAD;
      if (r <= PROBE_PAD) continue;
      const x0 = Math.floor((o.x - r) / PROBE_CELL),
        x1 = Math.floor((o.x + r) / PROBE_CELL),
        y0 = Math.floor((o.y - r) / PROBE_CELL),
        y1 = Math.floor((o.y + r) / PROBE_CELL);
      for (let ix = x0; ix <= x1; ix++)
        for (let iy = y0; iy <= y1; iy++) {
          const k = ix * 65536 + iy;
          let l = grid.get(k);
          if (!l) grid.set(k, (l = []));
          l.push(o);
        }
    }
    const ug = this.unitGrid || (this.unitGrid = new Map());
    for (const l of ug.values()) l.length = 0;
    let hitReach = 0;
    const cells = this.unitGridCells;
    cells.minX = cells.minY = Infinity;
    cells.maxX = cells.maxY = -Infinity;
    for (let i = 0; i < units.length; i++) {
      const o = units[i];
      o.gridAt = i;
      if (o.dead) continue;
      if (o.hitRadius > hitReach) hitReach = o.hitRadius;
      const cellX = Math.floor(o.x / UNIT_CELL),
        cellY = Math.floor(o.y / UNIT_CELL);
      if (cellX < cells.minX) cells.minX = cellX;
      if (cellX > cells.maxX) cells.maxX = cellX;
      if (cellY < cells.minY) cells.minY = cellY;
      if (cellY > cells.maxY) cells.maxY = cellY;
      const k = cellX * 65536 + cellY;
      let l = ug.get(k);
      if (!l) ug.set(k, (l = []));
      l.push(o);
    }
    this.unitGridN = units.length;
    this.unitGridHitReach = hitReach;
    (this.ahead ||= new ScanAhead()).prepare(units, dt);
    if (this.timers.length) {
      const due = this.timers.filter(t => t.at <= this.time);
      if (due.length) {
        this.timers = this.timers.filter(t => t.at > this.time);
        for (const t of due) t.fn();
      }
    }
    this.pilotAbilities?.step(dt);
    if (this.beams.length) this.beams = this.beams.filter(b => b.until > this.time && !b.a.dead);
    if (this.reveals.length)
      this.reveals = this.reveals.filter(r => r.until > this.time && !(r.by && (r.by.state === 'over' || r.by.env !== r.env)));
    const solid = this.solid;
    solid.length = 0;
    for (const u of units) if (!u.dead && !u.isFighter && !u.hyper && !(u.isPad && !u.isStation) && !flownThrough(u)) solid.push(u);
    this.paths.sync();
    if ((this.autoTimer = (this.autoTimer ?? 0.5) - dt) <= 0) {
      this.autoTimer = 0.5;
      for (const u of units) if (u.pendingAbility && !u.dead) this.checkPending(u);
      for (const sq of this.squads) if (sq.pendingAbility && !sq.dead) this.checkPending(sq);
      for (const u of units) {
        if (u.dead || u.player.id < 0 || u.hyper || !u.abilities.length || !u.abilities.some(a => a.auto)) continue;
        if (!u.squad) aiUseAbilities(this, u, true);
        else if (u.squad.fighters[0] === u) aiUseAbilities(this, u.squad, true);
      }
    }
    this.stepTimes.begin += performance.now() - beginFrom;
  }

  updateSome(upTo) {
    const units = this.units,
      dt = this.stepDt,
      from = performance.now();
    let i = this.stepAt;
    for (; i < units.length && i < upTo; i++) {
      const u = units[i];
      if (u.dead) continue;
      if (u.hurtByNext !== undefined && this.time >= u.hurtByNext) this.decayAttackers(u);
      if (u.l1x === undefined) {
        u.l1x = u.x;
        u.l1y = u.y;
        u.l1z = u.z;
      }
      // A fighter moves later, in moveFighters, which shifts its history right before the move.
      if (!u.isFighter || u.hyper) shiftHistory(u);
      if (u.hyper) {
        this.updateHyper(u, dt);
        if (u.hyper && u.hyper.shown && !u.isFighter && !u.dead && u.player.id >= 0) this.arrivalFire(u, dt);
        continue;
      }
      if (u.retreatFlight) continue;
      this.updateUnit(u, dt);
    }
    this.stepAt = i;
    this.stepTimes.units += performance.now() - from;
    return i >= units.length;
  }

  updateEnd() {
    const units = this.units,
      dt = this.stepDt,
      times = this.stepTimes;
    this.moveFighters(dt);
    let at = performance.now();
    this.ahead?.clear();
    if (this.wings.length) mergeWings(this);
    if (this.forces.length) recheckForces(this);
    for (const s of this.squads) if (!s.dead) this.updateSquad(s, dt);
    times.squads += performance.now() - at;
    if (this.scriptedShips?.length) stepScriptedShips(this, dt);
    at = performance.now();
    if (this.bonusHolders.length) this.tickBonuses();
    this.projectileMods.tick(this.time, (u, pm) => {
      if (u.cmods && u.cmods.drop(pm)) u.applyBonuses();
    });
    for (const sw of this.specialWeapons) sw.update();
    this.tacticalSuperweapons?.update();
    if (this.skirmish && (this.bonusTimer = (this.bonusTimer ?? 0.5) - dt) <= 0) {
      this.bonusTimer += 0.5;
      this.losingTeamBonus(0.5);
    }
    if (this.wrecks?.length) stepWrecks(this);
    this.ground?.follow?.(this.time);
    if (this.scriptObjects?.length) stepScriptObjects(this);
    this.ground?.site?.step(dt);
    this.updateProjectiles(dt);
    times.shots += performance.now() - at;
    at = performance.now();
    if ((this.fogTimer -= dt) <= 0) {
      this.fogTimer = 0.25;
      this.updateVisibility();
    }
    times.fog += performance.now() - at;
    at = performance.now();
    if ((this.overrunFrame = (this.overrunFrame || 0) + 1) % 15 === 0) this.checkOverrun();
    if (units.length > 64 && (this._gc = (this._gc || 0) + dt) > 3) {
      this._gc = 0;
      for (const u of units)
        if (u.dead) {
          u.enemies.length = 0;
          u.hurtBy = undefined;
        }
      this.units = units.filter(u => !u.dead);
      if (this.incomeModUnits) this.incomeModUnits = this.incomeModUnits.filter(u => !u.dead);
      this.squads = this.squads.filter(s => !s.dead);
      this.unitGridN = Infinity;
    }
    this.paths.flush();
    times.end += performance.now() - at;
  }

  checkOverrun() {
    if (this.tacticalRules?.linked) return;
    const sides = this.overrunSides,
      C = db.constants,
      multiple = parseFloat(C.str('Tactical_Overrun_Multiple')) || 0;
    if (
      !this.campaign ||
      !this.fog ||
      !sides ||
      !(multiple > 0) ||
      this.overrunFrame < LOGIC_FPS * C.num('Minimum_Tactical_Overrun_Time_In_Secs', 30)
    )
      return;
    const power = team => {
      let n = 0;
      for (const u of this.units) if (!u.dead && u.player.team === team) n += Math.max(0, u.type.num('AI_Combat_Power', 0));
      return n;
    };
    const [a, b] = sides.map(power),
      strong = a >= b ? sides[0] : sides[1];
    if (Math.max(a, b) > Math.min(a, b) * multiple && !(this.fogLifted & strong.bit)) {
      this.fogLifted |= strong.bit;
      this.updateVisibility();
      this.onEvent('overrun', { team: strong });
    }
  }

  // Weapons of a ship still finishing its hyperspace arrival: it picks targets and fires as it would on arrival.
  arrivalFire(u, dt) {
    if (!(u.hasWeapons || u.weapon)) return;
    u.scanTimer -= dt;
    if (u.scanTimer <= 0) {
      u.scanTimer = 0.4 + simRandom() * 0.2;
      this.scan(u);
    }
    this.updateWeapons(u, dt);
    if (u.weapon && !isBehindPortal(u, u.x, u.y)) this.updateTurret(u, dt);
  }

  updateHyper(u, dt) {
    const h = u.hyper;
    if (this.ground) {
      flyStep(this, u, dt);
      return;
    }
    // A mission can bring one ship in while the arriving fleet waits for Resume_Hyperspace_In.
    if (this.holdHyperspace && !h.resumes) return;
    if (this.portals) levelOut(u, dt);
    if (h.out) {
      if (leaveStep(u, dt)) takeAway(this, u);
      return;
    }
    h.f += dt * LOGIC_FPS * portalRate(u);
    if (h.f < 0) return;
    if (h.f >= HYPER.frames) {
      u.x = h.tx;
      u.y = h.ty;
      u.obj.scale.setScalar(u.scale);
      u.syncObj();
      u.hyper = null;
      if (h.resumes) u.suspended = false;
      return;
    }
    const i = Math.floor(h.f),
      gone = HYPER.gone[i] + (HYPER.gone[i + 1] - HYPER.gone[i]) * (h.f - i),
      left = portalLeft(u, h.f, HYPER.far - gone);
    u.x = h.tx - Math.cos(h.h) * left;
    u.y = h.ty - Math.sin(h.h) * left;
    u.syncObj();
    if (!h.shown && h.f >= HYPER.show) {
      h.shown = true;
      u.obj.scale.setScalar(u.scale);
      u.obj.updateMatrix();
      if ((!u.isFighter || u.squad.fighters[0] === u) && this.audible(h.tx, h.ty, u.player))
        this.audio.playAt(
          u.player,
          u.player.faction
            ? u.player.faction.str('SFXEvent_Arrive_From_Hyperspace') || 'Unit_Ship_Hyperspace_Enter'
            : 'Unit_Ship_Hyperspace_Enter',
          u.x,
          u.y,
          null,
          this.sounds?.jumpOf(u) ?? u.z
        );
    }
    h.dark = h.shown ? 1 - (h.f - HYPER.show) / (HYPER.frames - HYPER.show) : 1;
  }

  updateUnit(u, dt) {
    if (u.abilities.length || u.statuses.length || (u.passives && u.passives.length)) {
      tickAbilities(this, u, dt);
      if (u.dead) return;
    }
    if (u.swarm) {
      this.updateSwarm(u, dt);
      if (u.dead) return;
    }
    if (u.energy) {
      const en = u.energy;
      if ((en.tick += dt) >= en.every) {
        en.tick -= en.every;
        en.every = Math.max(0.05, (this.energyInterval ??= db.constants.num('EnergyRechargeIntervalInSecs', 5)) * u.mods.energyInterval);
        en.value = Math.min(en.cap, Math.max(0, en.value + en.refill * u.mods.energyRegen));
      }
    }
    if (u.maxShield > 0) {
      if (u.shieldFlash > 0) u.shieldFlash = Math.max(0, u.shieldFlash - dt);
      if (u.shieldDownTimer > 0) u.shieldDownTimer -= dt;
      const base = (this.shieldInterval ??= Math.max(0.05, db.constants.num('ShieldRechargeIntervalInSecs', 3)));
      const every = Math.max(0.05, base * u.mods.shieldInterval);
      if (u.shieldTick + dt >= every) {
        if (this.ionFieldAt(u)) u.ionStormAt = this.time;
        else if (!this.fields[0]?.h) u.ionStormAt = -1;
      }
      u.shieldBarDown = u.shieldDownTimer > 0 || this.inIonStorm(u);
      if (u.isFighter && this.time - u.lastHitTime < (this.controlRules?.values.Shield_Pause || 0)) u.shieldTick = 0;
      if ((u.shieldTick += dt) >= every && u.ionUntil > this.time) u.shieldTick -= every;
      else if (u.shieldTick >= every) {
        u.shieldTick -= every;
        let next = Math.max(0, Math.min(u.maxShield, u.shield + u.shieldRate * base * u.mods.shieldRegen * u.rankShieldRegen * u.shieldGenerators()));
        if (u.shieldDownTimer > 0) next = Math.min(next, (this.depletedCap ??= db.constants.num('Depleted_Shield_Regen_Cap', 0.25)));
        const gain = next - u.shield;
        if (gain > 0 && u.energy) {
          const cost = gain * (this.energyRate ??= db.constants.num('EnergyToShieldExchangeRate', 5));
          if (cost > u.energy.value) next = u.shield;
          else u.energy.value -= cost;
        }
        u.shield = u.shieldSides ? recharge(u, next) : next;
      }
    }
    if (u.hpDriven) this.pullPools(u);
    if (u.construction) {
      u.construction.left -= dt;
      if (u.construction.left <= 0) this.finishConstruction(u);
      return;
    }
    if (u.buildQueues.size) {
      for (const q of u.buildQueues.values()) {
        if (!q.length) continue;
        q[0].left -= dt;
        if (q[0].left <= 0) {
          if (this.artReady && !this.artReady(q[0].type)) q[0].left = 0;
          else {
            const it = q.shift();
            this.completeBuild(u, it.type, it.player);
          }
        }
      }
    }
    if (u.heals && u.player.id >= 0 && !u.construction) for (const h of u.heals) if (this.mayRepair(u, h)) this.updateHeal(u, dt, h);
    if (u.income && u.player.id >= 0 && !(u.income.skirmish && this.campaign)) {
      const inc = u.income;
      let v = inc.value,
        add = 0,
        mult = 1;
      const src = (u.type._src ??= u.type.name.toUpperCase()),
        bm = (this._incMult ??= new Map()),
        ba = (this._incAdd ??= new Map());
      bm.clear();
      ba.clear();
      for (const m of u.player.incomeMods) {
        if (m.source && !m.source.includes(src)) continue;
        if (!m.stack) {
          mult *= m.mult;
          add += m.add;
          continue;
        }
        const pm = bm.get(m.stack);
        bm.set(m.stack, pm === undefined ? m.mult : Math.max(pm, m.mult));
        const pa = ba.get(m.stack);
        ba.set(m.stack, pa === undefined ? m.add : Math.max(pa, m.add));
      }
      let every = 0;
      const bi = (this._incEvery ??= new Map());
      bi.clear();
      for (const mu of this.incomeModUnits || []) {
        if (mu.dead || mu.player.team !== u.player.team) continue;
        for (const m of incomeModDefs(mu.type)) {
          if (m.source !== src || (!m.allied && mu.player !== u.player) || !incomeModOn(mu, m)) continue;
          const pm = bm.get(m.stack);
          bm.set(m.stack, pm === undefined ? m.mult : Math.max(pm, m.mult));
          const pa = ba.get(m.stack);
          ba.set(m.stack, pa === undefined ? m.add : Math.max(pa, m.add));
          if (m.every !== 1) {
            const pi = bi.get(m.stack);
            bi.set(m.stack, pi === undefined ? m.every - 1 : Math.max(pi, m.every - 1));
          }
        }
      }
      for (const x of bi.values()) every += x;
      if (bm.size) {
        for (const x of bm.values()) mult *= x;
        for (const x of ba.values()) add += x;
      }
      v = v * mult + add;
      inc.rate = v / Math.max(1, (every + 1) * inc.interval);
      const step = inc.rate * dt;
      for (const pl of u.player.team.players) pl.stats.earned += this.addCredits(pl, step * (pl.adjust ? pl.adjust.credit : 1));
      inc.timer += dt;
      if (inc.timer >= inc.interval) {
        inc.timer -= inc.interval;
        if (this.showsSide(u.player.team)) this.fx.floatText(u.x, u.y, u.z + u.height, '+' + Math.round(v));
      }
    }
    if (u.capture) this.updateCapture(u, dt);
    if (u.garrison.length && !(u.isStation && this.skirmish)) this.updateGarrison(u, dt);
    if (this.fields.length && u.player.id >= 0 && (u.fieldTimer = (u.fieldTimer ?? (u.id % 8) * 0.03) - dt) <= 0) {
      u.fieldTimer = 0.25;
      this.updateFields(u, 0.25);
      if (u.dead) return;
    }
    if (u.flyBy === undefined) {
      u.flyBy = (u.type.behaviors().has('AMBIENT_SFX') && u.type.str('SFXEvent_Ambient_Moving')) || null;
      if (u.flyBy) u.flyTimer = ambientDelay(u.type);
    }
    if (u.flyBy && (u.flyTimer -= dt) <= 0) {
      u.flyTimer = ambientDelay(u.type);
      if (u.speed > 1 && (!u.squad || u.squad.fighters?.[0] === u) && this.audible(u.x, u.y, u.player)) this.audio.playAt(u.player, u.flyBy, u.x, u.y, u);
    }
    if (u.player.id < 0) {
      // Neutral traffic can follow orders without scanning for enemies or firing.
      if (!u.isMobile) return;
      const order = (u.squad || u).order;
      if (u.suspended || u.diving || order.kind === 'idle') u.syncObj();
      else if (u.isFighter) this.fighterDecisions.add(u);
      else this.updateShip(u, dt);
      return;
    }

    if (u.hasWeapons || u.squad) {
      u.scanTimer -= dt;
      if (u.scanTimer <= 0) {
        u.scanTimer = (u.isFighter ? 1.2 : 0.4) + simRandom() * 0.2;
        // A fighter flies and fires at its squadron's target and never reads a list of enemies of its own; with
        // thousands of fighters, each listing every enemy in reach, those lists were a large part of a step.
        if (!u.isFighter) this.scan(u);
      }
    }
    // (a craft diving out of an Orbital Battlefront's space battle for the surface is flown by its dive: see
    // orbitdive.js)
    const isHeld = u.standsStill && !u.pilot;
    if (isHeld) u.speed = 0;
    if (u.isFighter) {
      if (isHeld) u.syncObj();
      else if (u.scriptCourse) flyCourse(this, u, dt);
      else if (!u.suspended && !u.diving) this.fighterDecisions.add(u);
    } else {
      if (u.isMobile && !isHeld && !u.suspended && !u.diving) this.updateShip(u, dt);
      this.updateWeapons(u, dt);
      if (u.weapon) this.updateTurret(u, dt);
    }
    if (this.keepOut && !u.isFighter && u.isMobile && !u.suspended && !u.dead) this.keepOut(u, dt);
  }

  finishConstruction(u) {
    const { result } = u.construction;
    const pad = u.padOf;
    const sel = u.selected;
    this.removeUnit(u);
    if (!result) return;
    if (this.audible(u.x, u.y, u.player)) this.audio.playAt(u.player, u.player.faction.str('SFXEvent_Tactical_Object_Building_Complete'), u.x, u.y);
    const built = this.spawn(result, u.player, u.x, u.y, u.heading);
    built.padOf = pad;
    built.selected = sel;
    if (pad) pad.padChild = built;
    this.audio.playFor(u.player, result.str('SFXEvent_Build_Complete') || 'GUI_Build_Complete');
    this.onEvent('built', { player: u.player, type: result, entity: built, replaced: u });
  }

  updateCapture(pad, dt) {
    if (pad.padChild) return;
    const c = pad.capture,
      r2 = c.radius * c.radius;
    const owner = pad.isPad ? pad.padOwner || null : pad.player && pad.player.id >= 0 ? pad.player : null;
    if (owner && this.time < db.constants.num('Space_Capture_Allowed_Countdown_Seconds', 30)) return;
    const aff = (pad.capAff ||= pad.type
      .str('Affiliation')
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(x => x.toUpperCase()));
    let side = null,
      mixed = false,
      kept = !pad.isPad;
    const near = this.near(pad, c.radius, _nearCap);
    for (const o of near) {
      if (o === pad || o.dead || o.hyper || o.isPad || o.player.id < 0) continue;
      if (((o.influences ??= o.type.bool('Influences_Capture_Point', true)), !o.influences)) continue;
      const dz = (o.z || 0) - (pad.z || 0);
      if ((o.x - pad.x) ** 2 + (o.y - pad.y) ** 2 + dz * dz > r2) continue;
      if (aff.length && !aff.includes(o.player.factionName.toUpperCase())) continue;
      if (owner) {
        if (o.player.team !== owner.team) {
          mixed = true;
          break;
        }
        kept = true;
        continue;
      }
      if (!side) side = o.player;
      else if (side.team !== o.player.team) {
        mixed = true;
        break;
      }
    }
    const toward = owner ? (mixed || !kept ? null : owner) : mixed ? null : side;
    if (toward === owner) {
      if (c.progress > 0) c.progress = Math.max(0, c.progress - dt);
      if (c.progress <= 0) c.by = owner;
      return;
    }
    if (c.by !== toward) c.by = toward;
    c.progress += dt;
    if (c.progress < c.time) return;
    c.progress = 0;
    const previous = owner;
    if (previous && !toward) this.audio.playFor(previous, previous.faction.str('SFXEvent_HUD_Build_Pad_Lost'));
    if (pad.isPad) pad.padOwner = toward;
    else {
      pad.player = toward || this.neutral;
      pad.buildList = toward ? buildListFor(pad.type, toward.factionName) : [];
      pad.buildQueues.clear();
    }
    c.by = toward;
    if (!toward) {
      this.onEvent('neutralised', { pad, player: previous });
      return;
    }
    pad.padOwner = toward;
    this.onEvent('captured', { pad, player: toward });
    const ev = toward.faction.tuples('SFXEvent_Tactical_Gain_Friendly_Control').find(t => /Build_Pad/i.test(t[0]));
    this.audio.playFor(toward, ev ? ev[1] : toward.faction.str('SFXEvent_HUD_Build_Pad_Captured'));
  }

  ionHit(p, hit, x, y) {
    const d = p.def;
    if (!(d.num('Projectile_Ion_Stun_Radius', 0) > 0)) {
      this.ionStun(hit, d);
      return;
    }
    const r = d.num('Projectile_Stun_Radius', 0),
      owner = p.owner;
    if (!(r > 0) || !d.num('Projectile_Stun_Duration_Frames', 0)) return;
    for (const o of this.units)
      if (!o.dead && owner && o.player.id >= 0 && o.player.team !== owner.team && (o.x - x) ** 2 + (o.y - y) ** 2 <= r * r)
        this.ionStun(o, d);
  }

  // A mode's rules can shorten what an ion hit does to a craft.
  engineCut(unit, seconds) {
    const most = unit.isFighter ? this.controlRules?.values.Longest_Engine_Cut : undefined;
    return most === undefined ? seconds : Math.min(seconds, most);
  }

  ionStun(u, d) {
    if (u.dead || u.hyper || !u.type.behaviors().has('ION_STUN_EFFECT')) return;
    const dur = d.num('Projectile_Ion_Stun_Duration', 0);
    if (!(dur > 0)) return;
    const stacked = d.bool('Projectile_Ion_Stun_Stack_Duration', false) && u.ionUntil > this.time ? u.ionUntil + dur : this.time + dur,
      until = this.time + this.engineCut(u, stacked - this.time);
    if (!(until > this.time)) return;
    const cut = k => 1 - Math.min(0.99, Math.max(0, d.num(k, 0)));
    addStatus(this, u, {
      kind: 'ION',
      source: null,
      dur: until - this.time,
      speed: cut('Projectile_Ion_Stun_Speed_Reduction_Percent'),
      weaponDelay: 1 / cut('Projectile_Ion_Stun_Shot_Rate_Reduction_Percent')
    });
    u.ionUntil = until;
    if (u.abilities.some(s => s.def.kind === 'DEFEND' && s.active)) useAbility(this, u, 'DEFEND', false);
    for (const px of u.proxies)
      if (px.ion && !px.on) {
        px.on = true;
        u.pendingProxies.push(px);
      }
  }

  deploySquad(u) {
    if (!u.garrison.length) return false;
    const before = u.garrison.reduce((n, g) => n + (g.spawned || 0), 0);
    u.spawnTimer = 0;
    this.updateGarrison(u, 0, true);
    return u.garrison.reduce((n, g) => n + (g.spawned || 0), 0) > before;
  }

  updateGarrison(u, dt, byHand = false) {
    if (!byHand && (u.handDeploy ??= u.abilities.some(a => a.def.kind === 'DEPLOY_SQUAD'))) return;
    if (!u.startingPlaced) {
      u.startingPlaced = true;
      if (!u.noGarrison) this.placeStartingSpawns(u);
    } else if (u.fighterStartsPending && this.carrierFighters && !u.noGarrison) {
      u.fighterStartsPending = false;
      this.placeStartingSpawns(u, true);
    }
    const gs = u.garrison;
    let full = true;
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i],
        live = g.live,
        n = live.length,
        was = n >= g.want;
      let k = 0;
      for (let j = 0; j < n; j++) if (!live[j].dead || live[j].reserveMembers || (live[j].split && live[j].split.some(q => !q.dead))) live[k++] = live[j];
      if (k < n) {
        live.length = k;
        if (full && was) u.spawnTimer = u.spawnDelay;
      }
      full = full && was && k === n;
    }
    if (u.noGarrison || (!this.carrierFighters && gs.every(group => isFighterFlight(group.type)))) return;
    let baysUp = 0;
    for (const h of u.hardpoints) if (h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive) baysUp++;
    if (!baysUp) return;
    u.spawnTimer -= dt;
    if (u.spawnTimer > 0) return;
    if (!byHand && this.launches >= LAUNCHES_PER_STEP) return;
    // Battlefront mode keeps fighter numbers even: a carrier waits while its side is at the fighter quota.
    if (!byHand && this.carrierGate && !this.carrierGate(u)) {
      u.spawnTimer = u.spawnDelay;
      return;
    }
    const first = Math.min(gs.length - 1, Math.floor(rand(0, gs.length)));
    for (let i = 0; i < gs.length; i++) {
      const g = gs[(first + i) % gs.length];
      if (g.live.length >= g.want || g.remaining === 0) continue;
      if (!this.carrierFighters && isFighterFlight(g.type)) continue;
      if (this.conquestFleet?.blocked(u.player, g.type)) {
        u.spawnTimer = u.spawnDelay;
        continue;
      }
      if (g.remaining > 0) g.remaining--;
      g.spawned = (g.spawned || 0) + 1;
      let k = baysUp > 1 ? Math.floor(simRandom() * baysUp) : 0,
        bay = null;
      for (const h of u.hardpoints)
        if (h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive && k-- === 0) {
          bay = h;
          break;
        }
      const p = bay.worldPos({});
      const out = u.heading,
        fly = parseFloat(u.type.list('Spawned_Squadron_Location_Flyout_Distances')[0]) || u.radius;
      const ship = isSquadronType(g.type) || g.type.behaviors().has('FIGHTER_LOCOMOTOR') ? null : this.bayFlyoutSpot(u, bay, g.type);
      if (ship === false) {
        u.spawnTimer = u.spawnDelay;
        return;
      }
      const s = ship ? this.spawn(g.type, u.player, ship.x, ship.y, ship.heading) : this.spawn(g.type, u.player, p.x, p.y, out);
      if (s) {
        s.carrier = u;
        this.recountPop();
        g.live.push(s);
        this.launches++;
        if (s.isSquad)
          for (const f of s.fighters) {
            f.z = u.z;
            f.launchZ = 1;
          }
        if (s.isSquad && u.isMobile) s.setOrder({ kind: 'guard', target: u });
        else if (s.isSquad)
          s.setOrder({
            kind: 'move',
            x: clamp(p.x + Math.cos(out) * fly, this.min.x, this.max.x),
            y: clamp(p.y + Math.sin(out) * fly, this.min.y, this.max.y)
          });
      }
      u.spawnTimer = u.spawnDelay;
      return;
    }
  }

  placeStartingSpawns(u, fightersOnly = false) {
    if (!u.garrison.some(g => g.want > 0)) return;
    const bones = u.type.list('Spawned_Squadron_Location_Bones'),
      flyouts = u.type.list('Spawned_Squadron_Location_Flyout_Distances').map(parseFloat),
      half = boxHalfOf(u.type);
    let x = u.x,
      y = u.y,
      heading = u.heading,
      distance = Math.hypot(half[0], half[1]);
    if (bones.length) {
      const index = Math.min(bones.length - 1, Math.floor(simRandom() * bones.length)),
        bone = u.model?.boneByName.get(bones[index].trim().toUpperCase());
      if (bone) {
        const local = u.localOf(bone),
          c = Math.cos(u.heading),
          s = Math.sin(u.heading);
        x = u.x + c * local.x - s * local.y;
        y = u.y + s * local.x + c * local.y;
        heading = u.heading + Math.atan2(local.ay, local.ax);
      }
      if (index < flyouts.length && Number.isFinite(flyouts[index])) distance = flyouts[index];
    }
    const targetX = x + Math.cos(heading) * distance,
      targetY = y + Math.sin(heading) * distance,
      searchStart = (heading * 180) / Math.PI - 45;
    const bays = u.hardpoints.some(h => h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive);
    for (const g of u.garrison) {
      if (bays && (isSquadronType(g.type) || g.type.behaviors().has('FIGHTER_LOCOMOTOR'))) continue;
      if (fightersOnly && !isFighterFlight(g.type)) continue;
      if (!this.carrierFighters && isFighterFlight(g.type)) {
        u.fighterStartsPending = true;
        continue;
      }
      for (let i = 0; i < g.want; i++) {
        if (g.remaining === 0) break;
        if (this.conquestFleet?.blocked(u.player, g.type)) {
          this.conquestFleet.deferLaunch(u, g, g.want - i);
          break;
        }
        const spot = this.freeSpot(g.type, targetX, targetY, searchStart) || { x: targetX, y: targetY };
        const spawned = this.spawn(g.type, u.player, spot.x, spot.y, heading);
        if (!spawned) continue;
        if (g.remaining > 0) g.remaining--;
        g.spawned = (g.spawned || 0) + 1;
        spawned.carrier = u;
        g.live.push(spawned);
      }
    }
    this.recountPop();
  }

  bayFlyoutSpot(u, bay, type) {
    const p = bay.worldPos({}),
      axis = Number.isFinite(bay.local.ax) ? Math.atan2(bay.local.ay, bay.local.ax) : 0,
      heading = u.heading + axis,
      flyout = bay.def.num('Fighter_Bay_Flyout_Distance', 0),
      x = p.x + Math.cos(heading) * flyout,
      y = p.y + Math.sin(heading) * flyout,
      half = boxHalfOf(type);
    const open = (qx, qy) =>
      !this.units.some(o => {
        if (o.dead || o.isFighter || o.hyper || o.squad || layerMask(o.type) === 8) return false;
        const other = boxHalfOf(o.type);
        return Math.abs(o.x - qx) <= other[0] + half[0] && Math.abs(o.y - qy) <= other[1] + half[1];
      });
    if (open(x, y)) return { x, y, heading };
    for (let r = 200; r < 1000; r += 200)
      for (let deg = 0; deg < 360; deg += 45) {
        const a = heading + (deg * Math.PI) / 180,
          qx = x + Math.cos(a) * r,
          qy = y + Math.sin(a) * r;
        if (open(qx, qy)) return { x: qx, y: qy, heading };
      }
    return false;
  }

  addField(type, x, y, scale = 1) {
    const asteroid = type.bool('Is_Asteroid_Field'),
      nebula = type.bool('Is_Nebula'),
      ion = type.bool('Is_Ion_Storm');
    const r = type.num('Space_Obstacle_Radius', 0) * scale;
    if (!(asteroid || nebula || ion) || r <= 0) return;
    const field = { x, y, r, asteroid, nebula, ion, radar: !type.has('Is_Visible_On_Radar') || type.bool('Is_Visible_On_Radar') };
    this.fields.push(field);
    return field;
  }

  // Whether a unit is in a field: in its circle at any height, or with a height `h` (spacefields.js) in the body drawn for it.
  inField(f, u) {
    const dx = u.x - f.x,
      dy = u.y - f.y,
      up = f.h ? ((u.z || 0) - f.z) / f.h : 0;
    return dx * dx + dy * dy <= f.r * f.r * (1 - up * up);
  }

  jammed(u) {
    return u.jammedAt >= 0 && this.time - u.jammedAt < (this.jamTime ??= db.constants.num('Sensor_Jamming_Time', 0.5));
  }

  // The fields whose circle reaches the cell a point is in. Fields are only ever added, never moved, so the
  // grid is rebuilt when one is added; the checks that use it only count and flag, so order does not matter.
  fieldsNear(x, y) {
    const grid = this.fieldGrid;
    if (grid.count !== this.fields.length) {
      grid.cells.clear();
      for (const f of this.fields) {
        const x0 = Math.floor((f.x - f.r) / FIELD_CELL),
          x1 = Math.floor((f.x + f.r) / FIELD_CELL),
          y0 = Math.floor((f.y - f.r) / FIELD_CELL),
          y1 = Math.floor((f.y + f.r) / FIELD_CELL);
        for (let cellX = x0; cellX <= x1; cellX++)
          for (let cellY = y0; cellY <= y1; cellY++) {
            const key = cellX * 65536 + cellY;
            let list = grid.cells.get(key);
            if (!list) grid.cells.set(key, (list = []));
            list.push(f);
          }
      }
      grid.count = this.fields.length;
    }
    return grid.cells.get(Math.floor(x / FIELD_CELL) * 65536 + Math.floor(y / FIELD_CELL)) || NO_FIELDS;
  }

  ionFieldAt(u) {
    for (const f of this.fieldsNear(u.x, u.y)) if (f.ion && this.inField(f, u)) return true;
    return false;
  }

  inIonStorm(u) {
    return u.ionStormAt >= 0 && this.time - u.ionStormAt < (this.ionShieldTime ??= db.constants.num('Ion_Storm_Shield_Disable_Time', 5));
  }

  updateFields(u, step) {
    let ast = 0,
      neb = false,
      ion = false;
    for (const f of this.fieldsNear(u.x, u.y)) {
      if (!this.inField(f, u)) continue;
      if (f.asteroid) ast++;
      if (f.nebula) neb = true;
      if (f.ion) ion = true;
      // a craft is through a storm with a height sooner than its shields recharge once, so the storm finds it here
      if (f.ion && f.h) u.ionStormAt = this.time;
    }
    const c = db.constants,
      t = u.type;
    const entered = neb && !u.inNebula;
    u.inAsteroids = ast > 0;
    u.inNebula = neb;
    u.inIon = ion;
    if (neb) {
      u.abilityLock = this.time + c.num('Nebula_Ability_Disable_Time', 5);
      if (entered)
        for (const st of u.abilities)
          if (st.active && !NEBULA_KEEPS.has(st.def.kind)) {
            useAbility(this, u.squad || u, st.def.kind, false);
            this.onUnitSignal?.(u.squad || u, 'Unit_Ability_Cancelled', st.def.kind);
          }
    }
    if (ast && u.asteroidDamage && u.speed > 0 && !u.hyper) {
      const p = c.num('Asteroid_Field_Damage_Rate', 0.2);
      let hits = 0;
      for (let k = Math.round(step * 30) * ast; k > 0; k--) if (simRandom() <= p) hits++;
      if (!hits) return;
      const a = rand(0, TAU),
        d = rand(0, u.hitRadius * 0.7);
      const x = u.x + Math.cos(a) * d,
        y = u.y + Math.sin(a) * d;
      const show = this.time >= (u.asteroidFx ?? 0);
      if (show) {
        u.asteroidFx = this.time + rand(0.6, 1.2);
        if (this.audible(x, y, u.player)) this.audio.playAt(u.player, t.str('SFXEvent_Damaged_By_Asteroid'), x, y);
      }
      const dmg = c.num('Asteroid_Field_Damage', 20),
        fx = { hit: particleFile(t.str('Asteroid_Damage_Hit_Particles')) };
      for (let i = 0; i < hits && !u.dead; i++)
        this.damage(u, dmg, {
          damageType: 'Damage_Asteroid',
          hp: this.randomHardpoint(u),
          x,
          y,
          z: u.z + u.height * 0.3,
          quiet: i > 0 || !show,
          fx
        });
    }
  }

  loopEmitters(out) {
    out.length = 0;
    const viewer = this.viewer,
      bit = viewer ? viewer.bit : 0;
    for (const u of this.units) {
      if (u.dead || u.hyper || (bit && !(u.seenBy & bit))) continue;
      const t = u.type;
      let ev;
      if (u.construction) ev = u.player.faction ? u.player.faction.str('SFXEvent_Tactical_Object_Building_Loop') : '';
      else ev = (u.speed > 2 ? t.str('SFXEvent_Engine_Moving_Loop') : t.str('SFXEvent_Engine_Idle_Loop')) || t.str('SFXEvent_Ambient_Loop');
      if (ev) out.push({ id: u.id, event: ev, x: u.x, y: u.y, unit: u });
    }
    return out;
  }

  healthVoice(target, before, attacker) {
    const after = target.healthFrac;
    const low = db.constants.num('Health_Low_Percent_Threshold', 0.33),
      crit = db.constants.num('Health_Critical_Percent_Threshold', 0.1);
    const level = before > crit && after <= crit ? 'Critical' : before > low && after <= low ? 'Low' : null;
    if (!level || this.time - (this.lastHealthVoice ?? -99) < 5) return;
    let ev = '',
      who = null,
      from = null;
    if (target.player.human) {
      ev = target.type.str(`SFXEvent_Health_${level}_Warning`);
      who = target.player;
      from = target;
    } else if (attacker && attacker.human) {
      for (const u of this.units) {
        if (u.dead || u.player !== attacker || (u.target !== target && !(u.squad && u.squad.target === (target.squad || target)))) continue;
        ev = u.type.str(`SFXEvent_Enemy_Damaged_Health_${level}_Warning`);
        from = u;
        if (ev) break;
      }
      who = attacker;
    }
    if (ev && this.audio.playFor(who, ev, from)) this.lastHealthVoice = this.time;
  }

  losingTeamBonus(span) {
    const k = db.constants.num('Multiplayer_Losing_Team_Bonus_Credit_Percentage', 0);
    if (!(k > 0)) return;
    const playable = p => p.id >= 0 && isYes(p.faction.str('Is_Playable'));
    const groups = this.teams.map(t => t.players.filter(playable)).filter(g => g.length);
    if (groups.length !== 3) return;
    const rate = new Map();
    for (const u of this.units)
      if (u.income && !u.dead && !u.construction && u.player.id >= 0)
        rate.set(u.player, (rate.get(u.player) || 0) + (u.income.rate ?? u.income.value / Math.max(1e-3, u.income.interval)));
    losingSideBonus(
      groups.map(g => ({ players: g, earn: g.reduce((a, p) => a + (rate.get(p) || 0), 0), paid: !!g[0].station && !g[0].station.dead })),
      p => rate.get(p) || 0,
      k * span,
      (p, g) => {
        const v = g * (p.adjust ? p.adjust.credit : 1);
        p.credits += v;
        p.stats.earned += v;
      },
      p => p.defeated
    );
  }

  updateVisibility() {
    const units = this.units;
    const all = this.teams.reduce((m, t) => m | t.bit, 0);
    if (!this.fog) {
      for (const u of units) if (!u.dead) u.seenBy = all;
      return;
    }
    const C = VIS_CELL,
      grid = this.visGrid || (this.visGrid = new Map());
    for (const cell of grid.values()) {
      cell.units.length = 0;
      cell.unseen.fill(0);
    }
    let maxHit = 0,
      gx0 = Infinity,
      gx1 = -Infinity,
      gy0 = Infinity,
      gy1 = -Infinity;
    for (const u of units) {
      if (u.dead) continue;
      if (u.player.id < 0) {
        u.seenBy = all;
        continue;
      }
      let mask = u.player.bit | (u.cloaked ? 0 : this.fogLifted);
      if (!u.cloaked) {
        for (const reveal of this.reveals) {
          // A shared sight mask cannot hold a reveal for just one teammate.
          if (reveal.playerOnly !== undefined) {
            if (reveal.pl.team.players.length === 1) mask |= reveal.pl.team.bit;
          } else if ((u.x - reveal.x) ** 2 + (u.y - reveal.y) ** 2 < reveal.r * reveal.r) mask |= reveal.team.bit;
        }
      }
      if (u.spotted && !u.cloaked) {
        const C = this.fowCell,
          cx = Math.floor(u.x / C),
          cy = Math.floor(u.y / C);
        for (const s of u.spotted) if (s.until > this.time && (cx - s.cx) ** 2 + (cy - s.cy) ** 2 <= s.n * s.n) mask |= s.team.bit;
      }
      u.visMask = mask;
      if (u.hitRadius > maxHit) maxHit = u.hitRadius;
      const cx = Math.floor(u.x / C),
        cy = Math.floor(u.y / C),
        k = cx * 65536 + cy;
      if (cx < gx0) gx0 = cx;
      if (cx > gx1) gx1 = cx;
      if (cy < gy0) gy0 = cy;
      if (cy > gy1) gy1 = cy;
      let cell = grid.get(k);
      if (!cell) grid.set(k, (cell = { units: [], unseen: new Int32Array(32) }));
      cell.units.push(u);
    }
    // Each cell counts, per team, the units that team does not see yet, and a squadron's fighters scan their shared
    // cells once (each target still tests every fighter's own circle and cell box). A group skips a cell its team
    // already sees all of; visibility only ever gains bits here, so the result is the same as a full walk.
    const teamBits = this.teams.map(t => t.bit).filter(bit => bit);
    for (const cell of grid.values())
      for (const u of cell.units)
        for (const bit of teamBits) if (!(u.visMask & bit)) cell.unseen[31 - Math.clz32(bit)]++;
    const groups = (this.visGroups ||= new Map()),
      box = (this.visBox ||= []);
    for (const g of groups.values()) g.length = 0;
    box.length = 0;
    for (const o of units) {
      if (o.dead || o.player.id < 0) continue;
      const reach = Math.max(o.revealRange + maxHit, 160);
      if (!(reach >= 0)) continue;
      const key = o.squad || o;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(o, box.length);
      box.push(
        Math.max(gx0, Math.floor((o.x - reach) / C)),
        Math.min(gx1, Math.floor((o.x + reach) / C)),
        Math.max(gy0, Math.floor((o.y - reach) / C)),
        Math.min(gy1, Math.floor((o.y + reach) / C))
      );
    }
    for (const [key, g] of groups) {
      if (!g.length) {
        groups.delete(key);
        continue;
      }
      // A squadron's fighters all belong to one player.
      const bit = g[0].player.bit,
        slot = 31 - Math.clz32(bit);
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity;
      for (let i = 1; i < g.length; i += 2) {
        const b = g[i];
        if (box[b] < x0) x0 = box[b];
        if (box[b + 1] > x1) x1 = box[b + 1];
        if (box[b + 2] < y0) y0 = box[b + 2];
        if (box[b + 3] > y1) y1 = box[b + 3];
      }
      for (let ix = x0; ix <= x1; ix++)
        for (let iy = y0; iy <= y1; iy++) {
          const cell = grid.get(ix * 65536 + iy);
          if (!cell || !cell.unseen[slot]) continue;
          for (const u of cell.units) {
            if (u.visMask & bit) continue;
            for (let i = 0; i < g.length; i += 2) {
              const o = g[i],
                b = g[i + 1];
              if (ix < box[b] || ix > box[b + 1] || iy < box[b + 2] || iy > box[b + 3]) continue;
              const r = u.cloaked ? 160 : o.revealRange + u.hitRadius;
              if (dist2(u, o) <= r * r) {
                u.visMask |= bit;
                cell.unseen[slot]--;
                break;
              }
            }
            if (!cell.unseen[slot]) break;
          }
        }
    }
    const FC = (this.fowCell ||= db.constants.num('DesiredSpaceFOWCellSize', 100)),
      regrow = (this.fowRegrow ??= db.constants.num('SpaceFOWRegrowTime', 6)),
      now = this.time;
    for (const u of units) {
      if (u.dead || u.player.id < 0) continue;
      let mask = u.visMask;
      if (!u.cloaked) {
        const cell = Math.floor(u.x / FC) * 65536 + Math.floor(u.y / FC);
        for (const tm of this.teams) {
          if (tm.bit === u.player.bit || tm === u.player.team) continue;
          const l = (u.lastSeen ||= []);
          let e = null;
          for (const x of l)
            if (x.team === tm) {
              e = x;
              break;
            }
          if (mask & tm.bit) {
            if (e) {
              e.cell = cell;
              e.at = now;
            } else l.push({ team: tm, cell, at: now });
          } else if (e && now - e.at < regrow && e.cell === cell) mask |= tm.bit;
        }
      }
      if (u.isStructure) mask |= u.everSeenBy;
      u.seenBy = mask;
      u.everSeenBy |= mask;
    }
    if (this.reveal && this.viewer) {
      const b = this.viewer.bit;
      for (const u of units) if (!u.dead) u.seenBy |= b;
      for (const s of this.squads) for (const f of s.fighters) f.seenBy |= b;
    }
    this.markViewCells();
    if (this.onlookers) {
      this.onlookers.refresh();
      for (const view of this.onlookers.views) view.cells = this.markCells(view.player, view.cells, view.points);
    }
    for (const p of this.projectiles) if (!p.dead) this.hideShot(p);
  }

  viewGrid(g) {
    const C = this.fowCell,
      x0 = Math.floor(this.min.x / C) - 1,
      y0 = Math.floor(this.min.y / C) - 1,
      w = Math.floor(this.max.x / C) + 2 - x0,
      h = Math.floor(this.max.y / C) + 2 - y0;
    if (g && g.x0 === x0 && g.y0 === y0 && g.w === w && g.h === h) return g;
    return { x0, y0, w, h, at: new Float64Array(w * h).fill(-Infinity) };
  }

  markViewCells() {
    if (this.viewer && this.fog) this.viewCells = this.markCells(this.viewer, this.viewCells);
  }

  // What the side of `v` has in sight, on its grid `cells`. `points` keeps what another side than the viewer's last saw
  // of the capture points, by unit.
  markCells(v, cells, points = null) {
    if (!this.fog) return cells;
    const C = this.fowCell,
      g = this.viewGrid(cells),
      at = g.at,
      now = this.time,
      mark = (x, y, r) => {
        const n = Math.ceil(r / C),
          cx = Math.floor(x / C) - g.x0,
          cy = Math.floor(y / C) - g.y0,
          r2 = (r / C + 0.5) ** 2,
          i0 = Math.max(-n, -cx),
          i1 = Math.min(n, g.w - 1 - cx),
          j0 = Math.max(-n, -cy),
          j1 = Math.min(n, g.h - 1 - cy);
        for (let j = j0; j <= j1; j++) {
          const row = (cy + j) * g.w + cx;
          for (let i = i0; i <= i1; i++) if (i * i + j * j <= r2) at[row + i] = now;
        }
      };
    for (const u of this.units) if (!u.dead && u.player.team === v.team && u.revealRange > 0) mark(u.x, u.y, u.revealRange);
    for (const r of this.reveals) if (revealApplies(r, v.id, v.team.id)) mark(r.x, r.y, r.r);
    for (const u of this.units)
      if (!u.dead && u.spotted)
        for (const s of u.spotted) if (s.team === v.team && s.until > now) mark((s.cx + 0.5) * C, (s.cy + 0.5) * C, s.n * C);
    // Capture points (mining asteroids, build pads) stay on screen under fog, so what the viewer is shown of them is
    // what the viewer last saw: grey until first seen, then the owner at the last look, never a capture it missed.
    // Only a cell in sight this tick counts: the fog's regrow time keeps a cell open after the last look, and a
    // capture made in that window was not seen.
    for (const u of this.units) {
      if (u.dead || !u.capture) continue;
      const cx = Math.floor(u.x / C) - g.x0,
        cy = Math.floor(u.y / C) - g.y0,
        sees = this.fogLifted & v.bit ? true : cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && at[cy * g.w + cx] === now;
      if (points) points.set(u, { sees, owner: sees ? captureOwner(u) : points.get(u)?.owner });
      else {
        u.viewSees = sees;
        if (sees) u.viewOwner = captureOwner(u);
      }
    }
    return g;
  }

  // The owner the viewer is shown for a capture point: the real one when its own side holds it, it is in sight,
  // or there is no fog; otherwise the owner when the viewer last saw it (neutral if never).
  shownOwner(u) {
    const real = captureOwner(u),
      v = this.viewer;
    if (!this.fog || !v || this.reveal || (v.bit && this.fogLifted & v.bit) || (real && real.team === v.team)) return real;
    if (u.viewSees) return real;
    return u.viewOwner && u.viewOwner.team !== v.team ? u.viewOwner : null;
  }

  // Whether the viewer can watch a capture point right now (its capture bar, its build-on child).
  viewWatches(u) {
    const v = this.viewer;
    if (!this.fog || !v || this.reveal || (v.bit && this.fogLifted & v.bit)) return true;
    const real = captureOwner(u);
    if (real && real.team === v.team) return true;
    if (u.capture && u.capture.by && u.capture.by.team === v.team) return true;
    return u.viewSees !== false;
  }

  // Whether a sound made at (x, y) by `player` reaches the viewer: its own side's sounds always do, others only out
  // of the fog, as the original's fogged objects make no sound.
  audible(x, y, player) {
    const own = this.audibleTo(this.viewer, this.viewCells, x, y, player);
    return this.onlookers ? this.onlookers.choose(own, view => this.audibleTo(view.player, view.cells, x, y, player)) : own;
  }

  audibleTo(viewer, cells, x, y, player) {
    if (!this.fog || !viewer || this.reveal) return true;
    if (player && player.team === viewer.team) return true;
    return !this.foggedFor(viewer, cells, x, y);
  }

  // In a battle run for other players too, fog hides a place only when nobody sees it.
  viewFogged(x, y) {
    const own = this.foggedFor(this.viewer, this.viewCells, x, y);
    return this.onlookers ? !this.onlookers.choose(!own, view => !this.foggedFor(view.player, view.cells, x, y)) : own;
  }

  foggedFor(v, g, x, y) {
    if (!this.fog || !v || this.reveal || this.fogLifted & v.bit || !g) return false;
    const cx = Math.floor(x / this.fowCell) - g.x0,
      cy = Math.floor(y / this.fowCell) - g.y0;
    if (cx < 0 || cy < 0 || cx >= g.w || cy >= g.h) return true;
    return this.time - g.at[cy * g.w + cx] >= this.fowRegrow;
  }

  viewerSees(e) {
    const own = !this.fog || !this.viewer || this.reveal || this.canSee(this.viewer, e);
    return this.onlookers ? this.onlookers.choose(own, view => !this.fog || this.reveal || this.canSee(view.player, e)) : own;
  }

  // For an effect everyone gets, also where the fog hides it.
  forEveryone() {
    this.audience = null;
    return this;
  }

  // For what only one player is shown, such as the credits for a kill.
  showsPlayer(player) {
    if (!this.onlookers) return player === this.viewer;
    this.audience = { player: player.id };
    return player === this.viewer || this.onlookers.has(player);
  }

  // For what only one side is shown, such as its income.
  showsSide(team) {
    const own = !!this.viewer && this.viewer.team === team;
    return this.onlookers ? this.onlookers.choose(own, view => view.team === team) : own;
  }

  // For what becomes of a shot, which is not shown to a side the fog hides the shot from.
  showsShot(shot) {
    return this.onlookers ? this.onlookers.choose(!shot.hidden, view => !(shot.hiddenTeams & view.player.bit)) : !shot.hidden;
  }

  hideShot(shot) {
    shot.hidden = this.shotHiddenFrom(shot, this.viewer, this.viewCells);
    if (!this.onlookers) return;
    shot.hiddenTeams = this.onlookers.views.reduce(
      (bits, view) => (this.shotHiddenFrom(shot, view.player, view.cells) ? bits | view.player.bit : bits),
      shot.hidden ? this.viewer.bit : 0
    );
  }

  shotHiddenFrom(p, viewer, cells) {
    const P = p.def,
      hides = (P._hideFogged ??= P.behaviors().has('HIDE_WHEN_FOGGED'));
    if (!hides || !viewer) return false;
    if (p.owner && p.owner.team === viewer.team && (P._reveals ??= P.behaviors().has('REVEAL'))) return false;
    return this.foggedFor(viewer, cells, p.x, p.y);
  }

  tacticalPop(t) {
    return t.has('Space_Override_Population_Value') ? t.num('Space_Override_Population_Value', 0) : undefined;
  }

  applyReveal(r) {
    if (!this.fog) return;
    const inside = u => !u.dead && !u.cloaked && (u.x - r.x) ** 2 + (u.y - r.y) ** 2 < r.r * r.r;
    for (const u of this.units) if (inside(u)) u.seenBy |= r.team.bit;
    for (const s of this.squads) for (const f of s.fighters) if (inside(f)) f.seenBy |= r.team.bit;
  }

  canSee(player, e) {
    if (!this.fog || !player || player.id < 0) return true;
    if (!e.cloaked && this.reveals?.length && this.reveals.some(reveal => reveal.playerOnly === player.id)) return true;
    if (e.isSquad) return e.fighters.some(f => f.seenBy & player.bit);
    return (e.seenBy & player.bit) !== 0;
  }

  near(at, range, out) {
    out.length = 0;
    const ug = this.unitGrid;
    if (!ug || this.unitGridN > this.units.length) {
      for (const o of this.units) out.push(o);
      return out;
    }
    const pad = range + UNIT_PAD,
      x0 = Math.max(this.unitGridCells.minX, Math.floor((at.x - pad) / UNIT_CELL)),
      x1 = Math.min(this.unitGridCells.maxX, Math.floor((at.x + pad) / UNIT_CELL)),
      y0 = Math.max(this.unitGridCells.minY, Math.floor((at.y - pad) / UNIT_CELL)),
      y1 = Math.min(this.unitGridCells.maxY, Math.floor((at.y + pad) / UNIT_CELL));
    for (let ix = x0; ix <= x1; ix++)
      for (let iy = y0; iy <= y1; iy++) {
        const l = ug.get(ix * 65536 + iy);
        if (l) for (const o of l) out.push(o);
      }
    if (out.length > 1) out.sort(byGridAt);
    for (let i = this.unitGridN; i < this.units.length; i++) out.push(this.units[i]);
    return out;
  }

  // The live unit nearest to the point (by centre) that passes the test, searched ring by ring over
  // the unit grid. Ties go to the unit earlier in this.units, as a walk over every unit would give.
  nearestUnit(from, accept) {
    const units = this.units;
    let best = null,
      bestDistance = Infinity;
    const orderOf = unit => (units[unit.gridAt] === unit ? unit.gridAt : units.indexOf(unit));
    const consider = unit => {
      if (unit === from || unit.dead || !accept(unit)) return;
      const distance = Math.hypot(unit.x - from.x, unit.y - from.y);
      if (distance < bestDistance || (distance === bestDistance && orderOf(unit) < orderOf(best))) {
        best = unit;
        bestDistance = distance;
      }
    };
    const grid = this.unitGrid;
    if (!grid || this.unitGridN > units.length) {
      for (const unit of units) consider(unit);
      return best;
    }
    for (let i = this.unitGridN; i < units.length; i++) consider(units[i]);
    const cells = this.unitGridCells,
      centreX = Math.floor(from.x / UNIT_CELL),
      centreY = Math.floor(from.y / UNIT_CELL);
    const lastRing = Math.max(centreX - cells.minX, cells.maxX - centreX, centreY - cells.minY, cells.maxY - centreY);
    const visit = (cellX, cellY) => {
      if (cellX < cells.minX || cellX > cells.maxX || cellY < cells.minY || cellY > cells.maxY) return;
      const list = grid.get(cellX * 65536 + cellY);
      if (list) for (const unit of list) consider(unit);
    };
    for (let ring = 0; ring <= lastRing; ring++) {
      if (best && bestDistance < (ring - 1) * UNIT_CELL - UNIT_PAD) break;
      if (ring === 0) {
        visit(centreX, centreY);
        continue;
      }
      for (let cellX = centreX - ring; cellX <= centreX + ring; cellX++) {
        visit(cellX, centreY - ring);
        visit(cellX, centreY + ring);
      }
      for (let cellY = centreY - ring + 1; cellY <= centreY + ring - 1; cellY++) {
        visit(centreX - ring, cellY);
        visit(centreX + ring, cellY);
      }
    }
    return best;
  }

  // The units that pass the test and whose hit circle can reach within either radius of the two
  // points, in the order of this.units. The test runs on grid cells first and only the units that
  // pass are put in order, so a search over the result picks exactly what a walk over every unit
  // would, without sorting every unit near a crowded fight.
  unitsAround(first, firstRange, second, secondRange, accept, out) {
    out.length = 0;
    const units = this.units,
      grid = this.unitGrid;
    if (!grid || this.unitGridN > units.length) {
      for (const unit of units) if (accept(unit)) out.push(unit);
      return out;
    }
    const cellsSeen = (this.unitsAroundSeen ||= new Set()),
      reach = this.unitGridHitReach + UNIT_PAD;
    cellsSeen.clear();
    // Every unit sits in exactly one cell, so visiting each cell once visits each unit once.
    const gather = (at, range) => {
      const pad = range + reach,
        x0 = Math.max(this.unitGridCells.minX, Math.floor((at.x - pad) / UNIT_CELL)),
        x1 = Math.min(this.unitGridCells.maxX, Math.floor((at.x + pad) / UNIT_CELL)),
        y0 = Math.max(this.unitGridCells.minY, Math.floor((at.y - pad) / UNIT_CELL)),
        y1 = Math.min(this.unitGridCells.maxY, Math.floor((at.y + pad) / UNIT_CELL));
      for (let cellX = x0; cellX <= x1; cellX++)
        for (let cellY = y0; cellY <= y1; cellY++) {
          const key = cellX * 65536 + cellY;
          if (cellsSeen.has(key)) continue;
          cellsSeen.add(key);
          const list = grid.get(key);
          if (list) for (const unit of list) if (accept(unit)) out.push(unit);
        }
    };
    gather(first, firstRange);
    if (second) gather(second, secondRange);
    if (out.length > 1) out.sort(byGridAt);
    for (let i = this.unitGridN; i < units.length; i++) if (accept(units[i])) out.push(units[i]);
    return out;
  }

  // Nearest enemy within a homing projectile's scan range; ties go to the earlier unit, as a scan of this.units in order would.
  seekTarget(p) {
    const ug = this.unitGrid,
      units = this.units,
      sk = _seek;
    sk.p = p;
    sk.best = null;
    sk.bi = 0;
    sk.bd = p.scan * p.scan;
    if (!ug || this.unitGridN > units.length) {
      for (let i = 0; i < units.length; i++) this.seekTake(units[i], i);
      return sk.best;
    }
    const pad = p.scan + UNIT_PAD,
      x0 = Math.max(this.unitGridCells.minX, Math.floor((p.x - pad) / UNIT_CELL)),
      x1 = Math.min(this.unitGridCells.maxX, Math.floor((p.x + pad) / UNIT_CELL)),
      y0 = Math.max(this.unitGridCells.minY, Math.floor((p.y - pad) / UNIT_CELL)),
      y1 = Math.min(this.unitGridCells.maxY, Math.floor((p.y + pad) / UNIT_CELL));
    for (let ix = x0; ix <= x1; ix++)
      for (let iy = y0; iy <= y1; iy++) {
        const l = ug.get(ix * 65536 + iy);
        if (l) for (const o of l) this.seekTake(o, o.gridAt);
      }
    for (let i = this.unitGridN; i < units.length; i++) this.seekTake(units[i], i);
    return sk.best;
  }

  seekTake(o, i) {
    const sk = _seek,
      p = sk.p;
    if (o.dead || inJump(o) || !o.targetableUnit || o.player.id < 0 || o.player.team === p.team) return;
    const d2 = (o.x - p.x) ** 2 + (o.y - p.y) ** 2 + (o.z - p.z) ** 2;
    if ((d2 < sk.bd || (d2 === sk.bd && sk.best && i < sk.bi)) && !this.jammed(o)) {
      sk.bd = d2;
      sk.best = o;
      sk.bi = i;
    }
  }

  // A team told not to engage on its own lists no enemies and fires only at what it was ordered to attack.
  holdScan(u) {
    u.enemies.length = 0;
    if (u.squad) return;
    const ord = u.order,
      ordered = ord.kind === 'attack' && ord.target ? this.resolveTarget(ord.target) : null;
    u.target = ordered && !this.befriended(u, ord.target) ? ordered : null;
  }

  scan(u) {
    if (this.calmTeams?.has(u.player.team)) return this.holdScan(u);
    const range = u.maxRange + 250;
    const r2 = range * range;
    const list = u.enemies;
    list.length = 0;
    const me = u.player;
    const bit = me.bit;
    const take = o => {
      if (
        !(o.dead || o.player.team === me.team || o.player.id < 0 || !o.targetableUnit || inJump(o) || o.limbo || o.noOpportunity || !(o.seenBy & bit)) &&
        dist2(u, o) <= r2
      )
        list.push(o);
    };
    const ug = this.unitGrid,
      pre = this.ahead && this.ahead.take(u);
    if (pre) {
      for (const o of pre) if (!o.dead && !inJump(o)) list.push(o);
      for (let i = this.unitGridN; i < this.units.length; i++) take(this.units[i]);
    } else if (ug && this.unitGridN <= this.units.length) {
      const pad = range + UNIT_PAD,
        x0 = Math.max(this.unitGridCells.minX, Math.floor((u.x - pad) / UNIT_CELL)),
        x1 = Math.min(this.unitGridCells.maxX, Math.floor((u.x + pad) / UNIT_CELL)),
        y0 = Math.max(this.unitGridCells.minY, Math.floor((u.y - pad) / UNIT_CELL)),
        y1 = Math.min(this.unitGridCells.maxY, Math.floor((u.y + pad) / UNIT_CELL));
      for (let ix = x0; ix <= x1; ix++)
        for (let iy = y0; iy <= y1; iy++) {
          const l = ug.get(ix * 65536 + iy);
          if (l) for (const o of l) take(o);
        }
      if (list.length > 1) list.sort((a, b) => a.gridAt - b.gridAt);
      for (let i = this.unitGridN; i < this.units.length; i++) take(this.units[i]);
    } else for (const o of this.units) take(o);
    if (u.squad) return;
    const ord = u.order;
    if (ord.kind === 'attack' && ord.target && this.resolveTarget(ord.target) && !this.befriended(u, ord.target)) {
      u.target = this.resolveTarget(ord.target);
      return;
    }
    // Prevent_Opportunity_Fire: as in the original game the flag also stops the unit picking targets itself, not
    // only others picking it (AotR's Zhar: Sabra must not open fire on the convoy she hides in)
    if (u.noOpportunity) {
      u.target = null;
      return;
    }
    const reach = u.type.num('Targeting_Max_Attack_Distance', 0) || u.maxRange,
      set = setOf(u);
    const inReach = o => dist2(u, o) <= (reach + o.hitRadius) ** 2;
    const rate = o => (set ? priorityOf(set, o.type) : 1);
    let cur =
      u.target && !u.target.dead && !inJump(u.target) && u.target.targetableUnit && !u.target.noOpportunity && u.target.seenBy & bit && inReach(u.target)
        ? u.target
        : null;
    if (cur) {
      const left = (cur.toKill + (cur.shield || 0)) / Math.max(1e-6, this.damageRate(cur));
      if (rate(cur) === 1 || left <= u.type.num('Targeting_Stickiness_Time_Threshold', 0)) {
        u.target = cur;
        return;
      }
    }
    if (this.time < (u.pickAt || 0)) {
      u.target = cur;
      return;
    }
    u.pickAt = this.time + 1 + simRandom() * 0.5;
    const low = db.constants.num('Health_Low_Percent_Threshold', 0.33);
    // whether the best so far is low on health is asked once for each best, not again for every enemy weighed against it
    let best = cur,
      br = cur ? rate(cur) : 0,
      bestIsLow;
    for (const o of list) {
      if (o === cur || !inReach(o)) continue;
      const r = rate(o);
      if (r < 0) continue;
      if (!best) {
        best = o;
        br = r;
        continue;
      }
      const lo = o.healthFrac <= low,
        lb = (bestIsLow ??= best.healthFrac <= low);
      if (lo !== lb ? lo : r !== br ? r < br : dist2(u, o) < dist2(u, best)) {
        best = o;
        br = r;
        bestIsLow = lo;
      }
    }
    u.target = best;
  }

  damageRate(o) {
    return o.lossRate ? o.lossRate * Math.exp(-(this.time - o.lossAt) / 2) : 0;
  }

  befriended(e, t) {
    return !!t && !t.dead && !!t.player && t.player.id >= 0 && t.player.team === e.player.team;
  }

  resolveTarget(t) {
    if (!t || t.dead) return null;
    if (t.isSquad) return t.fighters[0] || null;
    return t;
  }

  bestTarget(u, list) {
    const cats = u.type.categories(),
      set = setOf(u);
    let best = null,
      bs = -Infinity;
    for (const o of list) {
      let s = -Math.sqrt(dist2(u, o));
      if (set) {
        const p = priorityOf(set, o.type);
        if (p < 0) continue;
        s -= (p === Infinity ? 20 : p) * 1e5;
      } else if (cats.has('ANTI' + o.sizeClass)) s += 600;
      if (o.isStructure) s -= 150;
      if (o.underConstruction) s -= 200;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    return best;
  }

  updateShip(u, dt) {
    if (u.pilot) return u.pilot.shipStep(u, dt);
    if (u.scriptCourse) return flyCourse(this, u, dt);
    if (this.altitude) this.altitude(u, dt);
    if (u.direct) return this.steerShip(u, dt);
    this.updateHunt(u, dt);
    const ord = u.order;
    let goal = null,
      stopAt = 12,
      faceOnly = null,
      hold = false,
      chaseDistance = 0;
    u.facesAuto ??= !u.hardpoints.length || db.constants.bool('Auto_Rotate_For_Space_Targeting');
    if ((ord.kind === 'move' || ord.kind === 'attackmove') && ord.startAt > this.time) hold = true;
    else if (ord.kind === 'move' || ord.kind === 'attackmove') {
      goal = ord;
      if (ord.kind === 'attackmove' && u.target && !u.target.dead && dist2(u, u.target) < (u.engageRange * 0.8) ** 2) {
        goal = null;
        if (u.facesAuto) faceOnly = u.target;
      }
    } else if (ord.kind === 'attack') {
      const t = this.resolveTarget(ord.target);
      if (!t || this.befriended(u, t)) {
        u.setOrder({ kind: 'idle' });
      } else {
        const sys =
          u.targetHp && canAimAt(u.targetHp) && u.targetHp.unit === t ? u.targetHp.worldPos((u.sysAt ||= { x: 0, y: 0, z: 0 })) : null;
        const ext = t.hitRadius || 0,
          want = ord.reach
            ? ord.reach + (sys ? 0 : ext)
            : Math.max(u.type.num('Targeting_Min_Attack_Distance', 0) + ext, 0.9 * (u.engageRange + ext));
        const at = sys || t;
        const inReach =
          ord.reached &&
          dist2(u, at) <= (u.engageRange + ext) ** 2 &&
          dist2(u, at) > (u.type.num('Targeting_Min_Attack_Distance', 0) + ext) ** 2;
        if (!inReach) ord.reached = false;
        if (inReach && !ord.reach) faceOnly = t;
        else if (ord.offset && !ord.reach) {
          const L = leadPoint(t, (ord.meetAt ?? this.time) - this.time),
            p = (u.slotAt ||= { x: 0, y: 0 });
          p.x = L.x + ord.offset.x;
          p.y = L.y + ord.offset.y;
          if (ord.startAt > this.time) hold = true;
          else if (dist2(u, p) > 40 * 40) {
            goal = p;
            stopAt = 30;
          } else {
            faceOnly = t;
            ord.reached = true;
          }
        } else if (dist2(u, at) > want * want) {
          goal = at;
          stopAt = want;
          chaseDistance = u.engageRange / 2;
        } else {
          faceOnly = t;
          ord.reached = true;
        }
      }
    } else if (ord.kind === 'guard') {
      const t = ord.target;
      if (t && t.dead) u.setOrder({ kind: 'idle' });
      else {
        const p = this.guardSpot(u, ord);
        const keep = t ? (t.radius || 60) + u.radius + 120 : 30;
        if (dist2(u, p) > keep * keep) {
          goal = p;
          stopAt = keep;
        } else if (u.target && u.facesAuto) faceOnly = u.target;
      }
    } else if (ord.kind === 'idle' && u.target && u.hasWeapons && !u.isStructure) {
      if (u.homeOf !== ord) {
        u.homeOf = ord;
        u.home = { x: u.x, y: u.y };
      }
      const t = u.target,
        chase = u.type.num('Idle_Chase_Range', 0) + (t.target === u ? u.type.num('Autonomous_Move_Extension_Vs_Attacker', 0) : 0);
      if (chase > 0 && u.attackMoveStops && dist2(u, t) > (u.engageRange * 0.8) ** 2 && dist2(u.home, t) < (u.maxRange + chase) ** 2) {
        goal = t;
        stopAt = u.engageRange * 0.7;
        chaseDistance = u.engageRange / 2;
      } else if (u.facesAuto) faceOnly = t;
    }
    if (ord.kind === 'idle' && u.isMobile && !u.isFighter) {
      if (u.homeOf !== ord) {
        u.homeOf = ord;
        u.home = { x: u.x, y: u.y };
      }
      if (!u.target && !goal && dist2(u, u.home) > 150 * 150) {
        goal = u.home;
        stopAt = 40;
      }
    }

    const propulsion = u.engineAlive() ? 1 : db.constants.num('Engines_Disabled_Speed_Modifier', 1);
    const speedScale = u.bonus.speed * u.mods.speed * propulsion;
    const maxSpeed = Math.min(
      u.maxSpeed * speedScale * (ord.pace ?? 1) * this.pursuit(u),
      ord.kind === 'guard' && u.guardFollow ? Math.max(2 * (u.guardFollow.speed || 0), 20) : Infinity
    );
    u.accel = u.baseAcceleration * speedScale;
    u.deceleration = u.baseDeceleration * speedScale;
    u.cruise = maxSpeed;
    u.flightStop = goal ? stopAt : null;
    this.flyShip(u, dt, goal, stopAt, faceOnly, hold, chaseDistance);
  }

  predictShip(unit, interval, horizon, times, positionsX, positionsY, directions) {
    predictFlight(unit, this.time, interval, horizon, times, positionsX, positionsY, directions);
  }

  advanceRoute(unit, route, moving, dt) {
    if (!route.flight) this.paths.changedLayers |= unit.layer;
    const flight = route.flight || startFlight(unit, route, this.time, this.paths.K);
    const heading = unit.heading;
    unit.going = playFlight(flight, this.time, unit);
    unit.tip = undefined;
    unit.turnVel = 0;
    bankIntoTurn(unit, wrapAngle(unit.heading - heading), unit.turnRate, dt);
    unit.x = clamp(unit.x, this.min.x, this.max.x);
    unit.y = clamp(unit.y, this.min.y, this.max.y);
    noteCourse(flight, this.time, unit);
    unit.syncObj();
    if (route.pts) {
      const elapsed = this.time - flight.start / 30;
      while (route.i + 1 < route.pts.length && route.pts[route.i].t - route.plannedAt <= elapsed) route.i++;
    }
    if (!unit.going) {
      this.paths.changedLayers |= unit.layer;
      unit.coasted = true;
      if (route.pts?.at(-1)?.partial) this.paths.finishPartial(route);
      else {
        unit.route = null;
        if (moving) this.arrived(unit);
      }
    }
  }

  flyShip(u, dt, goal, stopAt, faceOnly, hold, chaseDistance) {
    const ord = u.order;
    const maxSpeed = u.cruise;
    const turnRate = u.turnRate;
    let wantSpeed = 0, turn = 0, left = 0;
    if (u.coasted || maxSpeed <= 0) {
      u.speed = 0;
      u.coasted = false;
    }
    if (u.route?.flight && !u.route.paused && (!goal || maxSpeed <= 0 || u.route.order !== ord))
      this.paths.changedLayers |= u.layer;
    if (goal && maxSpeed > 0) {
      const moving = ord.kind === 'move' || ord.kind === 'attackmove';
      const face = moving && goal === ord ? ord.face : undefined;
      if (moving || dist2(u, goal) > stopAt * stopAt) {
        const left = u.route && !u.route.paused && leftCourseAt(u.route.flight, this.time, u);
        if (left) {
          // Something else held or moved it meanwhile: it goes on from where it is, not from where it would have been by now.
          u.route.paused = true;
          u.route.heldAt = { x: left.x, y: left.y, heading: left.heading };
          this.paths.forget?.(u.id);
        }
        const route = this.paths.next(u, goal, stopAt < 60 && moving, face, chaseDistance);
        if (route && route.pts?.length !== 0) return this.advanceRoute(u, route, moving, dt);
        hold ||= !route && !!this.paths.waiting?.(u);
      } else {
        u.route = null;
        this.paths.forget?.(u.id);
      }
    } else {
      // Attack-move holds its course during combat. Recheck the remaining
      // legs when the fight ends, without playing through the paused time.
      if (ord.kind === 'attackmove' && u.route?.order === ord && maxSpeed > 0) {
        u.route.paused = true;
        // (where its course left it, also when something else moved it since)
        const { x, y, heading } = u.route.flight?.last || u;
        u.route.heldAt ||= { x, y, heading };
      } else u.route = null;
      this.paths.forget?.(u.id);
    }
    if (!goal && faceOnly && u.sizeClass !== 'STRUCTURE') {
      if (u.tip === undefined) {
        const want = this.attackFacing(u, faceOnly);
        if (Math.abs(wrapAngle(want - u.heading)) > FACE_SLACK) u.tip = want;
      }
    } else if (ord.kind === 'idle' && ord.face !== undefined && u.tip === undefined && Math.abs(wrapAngle(ord.face - u.heading)) > 0.01)
      u.tip = ord.face;
    if (goal) u.tip = undefined;
    else if (u.tip !== undefined) {
      const r = (turnRate / this.turnSlowdown(u)) * dt,
        d = wrapAngle(u.tip - u.heading);
      turn = clamp(d, -r, r);
      left = d;
      if (Math.abs(d) <= r && !this.turnWeight) u.tip = undefined;
    }
    if (hold) wantSpeed = Math.min(u.speed, maxSpeed);
    u.going = !!goal || (hold && u.speed > 1);
    if (this.turnWeight) {
      turn = this.turnWeight(u, turn, left, turnRate, dt);
      if (u.tip !== undefined && Math.abs(wrapAngle(u.tip - u.heading - turn)) < 1e-3 && Math.abs(u.turnVel) * dt < 1e-3) u.tip = undefined;
    }
    u.heading = wrapAngle(u.heading + turn);
    const a = u.accel * dt;
    u.speed += clamp(wantSpeed - u.speed, -u.deceleration * dt, a);
    bankIntoTurn(u, turn, turnRate, dt);
    if (u.speed > 0.01) {
      u.x += Math.cos(u.heading) * u.speed * dt;
      u.y += Math.sin(u.heading) * u.speed * dt;
    }
    u.x = clamp(u.x, this.min.x, this.max.x);
    u.y = clamp(u.y, this.min.y, this.max.y);
    u.syncObj();
  }

  turnSlowdown(u) {
    if (u.tipSlow !== undefined) return u.tipSlow;
    const c = db.constants,
      L = u.layer;
    return (u.tipSlow =
      L === 1
        ? c.num('TurnInPlaceSlowdownCorvette', 2)
        : L === 2
          ? c.num('TurnInPlaceSlowdownFrigate', 3)
          : L === 4 || L === 8
            ? c.num('TurnInPlaceSlowdownCapital', 4)
            : 1);
  }

  attackFacing(u, t) {
    const h = u.targetHp && canAimAt(u.targetHp) && u.targetHp.unit === t ? u.targetHp.worldPos(_ph) : t;
    const want = Math.atan2(h.y - u.y, h.x - u.x);
    if (!(u.unitAI ??= u.type.behaviors().has('UNIT_AI'))) return want;
    return want + this.facingOffset(u, wrapAngle(want - u.heading));
  }

  facingOffset(u, e) {
    if (!u.hardpoints.length) return 0;
    const S = u.sides || (u.sides = this.sideFirepower(u));
    let best = S[0],
      r = 0;
    if (S[2] > best) {
      best = S[2];
      r = Math.PI / 2;
    }
    if (S[1] > best) r = -Math.PI / 2;
    else if (S[1] === best && r !== 0 && Math.abs(e) > Math.abs(wrapAngle(Math.PI / 2 - e))) r = -Math.PI / 2;
    return r;
  }

  sideFirepower(u) {
    const S = [0, 0, 0, 0],
      power = u.type.num('AI_Combat_Power', 0);
    let sum = 0;
    for (const h of u.hardpoints) if (WEAPON_HARDPOINTS.has(h.kind) && h.proj) sum += h.proj.num('AI_Combat_Power', 0);
    for (const h of u.hardpoints) {
      if (!h.alive || !WEAPON_HARDPOINTS.has(h.kind) || !h.proj || !h.proj.bool('Projectile_Does_Hitpoint_Damage', true)) continue;
      const share = power * (h.proj.num('AI_Combat_Power', 0) / sum),
        f = Math.cos(h.fireYaw),
        g = -Math.sin(h.fireYaw),
        lim = Math.cos((Math.min(180, h.coneWidth) / 2) * DEG);
      if (f >= lim) S[0] += share;
      if (-f >= lim) S[3] += share;
      if (g >= lim) S[2] += share;
      if (-g >= lim) S[1] += share;
    }
    return S;
  }

  steerShip(u, dt) {
    u.tip = undefined;
    u.going = u.speed > 1;
    const D = u.direct,
      engine = u.engineAlive() ? 1 : db.constants.num('Engines_Disabled_Speed_Modifier', 1);
    const maxSpeed = u.maxSpeed * u.bonus.speed * u.mods.speed * engine,
      turnRate = u.turnRate;
    const turn = clamp(-D.turn, -1, 1) * turnRate * dt,
      want = D.throttle > 0 ? maxSpeed * Math.min(1, D.throttle) : 0;
    u.heading = wrapAngle(u.heading + turn);
    const a = u.accel * dt;
    u.speed += clamp(want - u.speed, -a * (D.throttle < 0 ? 3 : 1.5), a);
    if (u.speed < 0) u.speed = 0;
    bankIntoTurn(u, turn, turnRate, dt);
    if (u.speed > 0.01) {
      u.x += Math.cos(u.heading) * u.speed * dt;
      u.y += Math.sin(u.heading) * u.speed * dt;
    }
    u.x = clamp(u.x, this.min.x, this.max.x);
    u.y = clamp(u.y, this.min.y, this.max.y);
    u.syncObj();
  }

  directArcs(e, out = []) {
    out.length = 0;
    if (e.isSquad) {
      for (const f of e.fighters) if (!f.dead) out.push(...this.directArcs(f, (this.arcOne ||= [])));
      return out;
    }
    const lead = e;
    if (!lead || lead.dead) return out;
    const seen = new Set();
    const add = (facing, half, r) => {
      if (!(r > 0)) return;
      half = Math.min(Math.PI, half);
      const k = Math.round(facing * 20) + '|' + Math.round(half * 20) + '|' + Math.round(r / 10);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ x: lead.x, y: lead.y, z: lead.z, a: lead.heading + facing, half, r });
    };
    if (lead.weapon) add(0, lead.isFighter ? this.fireConeOf(lead).yaw : Math.PI, lead.weapon.range);
    for (const hardpoint of lead.hardpoints) {
      if (hardpoint.isWeapon && hardpoint.alive) add(hardpoint.facing || 0, hardpoint.coneHalf, hardpoint.range);
    }
    return out;
  }

  directBears(unit, target) {
    if (!unit || unit.dead || !target) return false;
    if (unit.isSquad) return unit.fighters.some(fighter => this.directBears(fighter, target));
    if (unit.weapon && (target.free || dist2(unit, target) <= (unit.weapon.range + (target.hitRadius || 0)) ** 2)) {
      if (!unit.isFighter || this.canFire(unit, target)) return true;
    }
    return unit.hardpoints.some(hardpoint => hardpoint.isWeapon && hardpoint.alive && this.canBear(unit, hardpoint, target));
  }

  hazardous(f, e) {
    const lead = e.isSquad ? e.fighters[0] : e,
      o = (e.squad || e).order;
    return !!lead && ((f.asteroid && lead.asteroidDamage) || (f.ion && lead.maxShield > 0)) && !(o && o.through && fieldPassed(f, o.through));
  }

  inHazard(e) {
    return this.fields.some(f => this.hazardous(f, e) && (e.x - f.x) ** 2 + (e.y - f.y) ** 2 < f.r * f.r);
  }

  clearOf(e, x, y, through = 0) {
    const pad = (e.radius || 40) + 60;
    for (let pass = 0; pass < 6; pass++) {
      const f = this.fields.find(
        f => this.hazardous(f, e) && !fieldPassed(f, through) && (x - f.x) ** 2 + (y - f.y) ** 2 < (f.r + pad * 0.5) ** 2
      );
      if (!f) break;
      let dx = x - f.x,
        dy = y - f.y,
        d = Math.hypot(dx, dy);
      if (d < 1) {
        dx = -f.x;
        dy = -f.y;
        d = Math.hypot(dx, dy) || 1;
      }
      x = clamp(f.x + (dx / d) * (f.r + pad), this.min.x, this.max.x);
      y = clamp(f.y + (dy / d) * (f.r + pad), this.min.y, this.max.y);
    }
    return { x, y };
  }

  arrived(e) {
    const next = e.queue && e.queue.shift();
    if (next) e.setOrder(next, true);
    else if (e.isSquad && this.guardAfter(e)) {
      e.setOrder({ kind: 'guard', target: this.guardAfter(e) });
      e.alone = false;
    } else {
      e.setOrder(e.order.face !== undefined ? { kind: 'idle', face: e.order.face } : { kind: 'idle' });
      if (e.isSquad) e.alone = true;
    }
  }

  // The ship a squadron guards once a move ends (ours): the one it was guarding when the move was given, else the
  // ship its wing escorted on the way. The guard holds until the player gives the squadron another order.
  guardAfter(s) {
    const ok = t => !!t && !t.dead && !t.isSquad && t.player.team === s.player.team;
    if (ok(s.order.guard)) return s.order.guard;
    const w = s.order.wing,
      ship = w && (w.escort || w.escorted);
    return ok(ship) ? ship : null;
  }

  repairHardpoint(player, u, index) {
    const hp = u && !u.dead && u.isStation && u.hardpoints ? u.hardpoints[index] : null;
    if (!hp || !hp.alive || !(hp.health < hp.maxHealth) || (hp.repairers && hp.repairers.includes(player))) return false;
    (hp.repairers ||= []).push(player);
    (this.repairs ||= new Set()).add(hp);
    return true;
  }

  tickRepairs(dt) {
    const k = dt * 30;
    for (const hp of this.repairs) {
      const u = hp.unit;
      if (u.dead || !hp.alive || (hp.destroyable && hp.health <= 0)) {
        hp.repairers = null;
        this.repairs.delete(hp);
        continue;
      }
      const cost = (hp.repairCost ??= hp.def.num('Repair_Cost_Per_Frame', 0)) * k,
        heal = (hp.repairAmount ??= hp.def.num('Repair_Amount_Per_Frame', 0)) * k;
      hp.repairers = hp.repairers.filter(p => {
        if (!(p.credits >= cost)) return false;
        p.credits -= cost;
        hp.health = Math.min(hp.maxHealth, hp.health + heal);
        const M = u.maxHealth;
        if (u.health > M) u.health = M;
        const hull = u.health / M,
          share = u.hardpointShare();
        if (hull < share) u.health = Math.min(Math.max(0, u.health * (share - hull + 1)), M);
        return true;
      });
      if (hp.health >= hp.maxHealth || !hp.repairers.length) {
        hp.repairers = null;
        this.repairs.delete(hp);
      }
    }
  }

  // Whether a heal works under the rule Ship_Repairs: without it ships are not mended, by themselves or by others.
  mayRepair(unit, heal) {
    if (this.controlRules?.values.Ship_Repairs !== 0) return true;
    return heal.range > 0 ? heal.cats.some(kind => kind === 'FIGHTER' || kind === 'BOMBER') : !!unit.isFighter;
  }

  updateHeal(u, dt, h = u.heal) {
    if (!runsAutomatically(h.style, 'space', HEAL_DEFAULT_STYLE)) return;
    if ((h.timer -= dt) > 0) return;
    h.timer = h.interval;
    const mend = t => {
      let worst = null,
        wf = 1;
      for (const p of t.hardpoints)
        if (p.destroyable && p.alive && p.health > 0) {
          const f = p.health / p.maxHealth;
          if (f < wf) {
            wf = f;
            worst = p;
          }
        }
      if (worst) worst.health = Math.min(worst.maxHealth, Math.max(0, worst.health + worst.maxHealth * h.percent + h.amount));
      else t.health = Math.min(t.maxHealth, Math.max(0, t.health + t.maxHealth * h.percent + h.amount));
    };
    if (h.range <= 0) {
      if (u.healthFrac < 1) {
        mend(u);
        this.showHealFeedback(u, h.ownerLook);
      }
      return;
    }
    let healedAny = false;
    let best = null,
      bf = 1;
    for (const t of this.units) {
      if (t.dead || t === u || t.hyper || t.player.team !== u.player.team || t.isStructure) continue;
      const f = t.healShare();
      if (f >= 1 || (t.x - u.x) ** 2 + (t.y - u.y) ** 2 > h.range * h.range) continue;
      const cats = t.type.categories(),
        name = h.types.length || h.excluded.length ? t.type.name.toUpperCase() : '';
      if (h.excluded.includes(name)) continue;
      if (
        !h.types.includes(name) &&
        (h.cats.length || h.types.length) &&
        !h.cats.some(c => c === 'ALL' || cats.has(c) || (c === 'HERO' && (cats.has('SPACEHERO') || cats.has('HERO'))))
      )
        continue;
      if (!h.single) {
        mend(t);
        this.showHealFeedback(t, h.targetLook);
        healedAny = true;
        continue;
      }
      if (f < bf) {
        bf = f;
        best = t;
      }
    }
    if (best) {
      mend(best);
      this.showHealFeedback(best, h.targetLook);
      healedAny = true;
      if (h.sfx && this.time - (h.said ?? -9) > 1.5) {
        h.said = this.time;
        if (this.audible(best.x, best.y, best.player)) this.audio.playAt(best.player, h.sfx, best.x, best.y);
      }
      this.onEvent('healed', { unit: best, by: u });
    }
    if (healedAny) this.showHealFeedback(u, h.ownerLook);
  }

  showHealFeedback(unit, look) {
    if (!look || !this.viewerSees(unit)) return;
    if (look.particle) this.fx.attachFx?.(unit, look.particle, HEAL_PARTICLE_SECONDS, look.bones);
    if (look.flash) this.fx.unitFlash?.(unit, look.flash.color, look.flash.seconds, look.flash.pulses);
  }

  updateWeapons(u, dt) {
    if (u.turretAim) this.turnTurret(u, dt);
    if (u.hasTurretHardpoints) u.turnTurretHardpoints(dt);
    if (u.cloaked || u.holdFire) return;
    for (const hp of u.hardpoints) {
      if (!hp.isWeapon || !hp.alive || !modeAllows(hp.modes, u.abilities) || (u.hyper && isPartBehind(hp)) || this.isSwitchedOff?.(u, hp))
        continue;
      if (hp.pulsesLeft > 0) {
        if (hp.pulseTimer > 0 && (hp.pulseTimer -= dt) > 0) continue;
      } else {
        hp.cooldown -= dt;
        if (hp.cooldown > 0) continue;
        const t = this.hardpointTarget(u, hp);
        if (!t) {
          hp.cooldown = 0.25 + simRandom() * 0.25;
          continue;
        }
        this.aimHardpoint(u, hp, t);
        hp.pulsesLeft = hp.pulses;
        hp.pulseTimer = 0;
      }
      let fired =
        !!hp.target && !hp.target.dead && (!hp.target.free || !!u.direct || !!hp.gunner) && this.canBear(u, hp, hp.target) && this.fireHardpoint(u, hp, true);
      if (!fired) {
        // Aim again when the target changed, or when the shot had no chosen hardpoint: the one the player ordered
        // may have come into reach since the last aim.
        const o = this.hardpointTarget(u, hp);
        if (o && (o !== hp.target || !hp.targetHp)) {
          this.aimHardpoint(u, hp, o);
          fired = this.fireHardpoint(u, hp, true);
        }
      }
      if (!fired) continue;
      if (--hp.pulsesLeft > 0) hp.pulseTimer = hp.pulseDelay * modeDelay(hp, u.abilities);
      else {
        hp.cooldown = (rand(hp.rechargeMin, hp.rechargeMax) * u.mods.weaponDelay * rechargeDelay(hp, u.abilities)) / u.bonus.fireRate;
        if (hp.manualBy) {
          const p = hp.manualBy;
          p.manualStart = this.time;
          p.manualSpan = Math.round(hp.def.num('Manual_Hardpoint_Firing_Cooldown_Secs', 0) * 30) / 30;
          hp.manual = hp.manualBy = null;
        }
      }
    }
  }

  assignManual(hp, t, player) {
    const u = hp && hp.unit;
    if (!u || u.dead || !hp.alive || hp.manual || !hp.def.bool('Requires_Manual_Target_Assignment')) return false;
    if (t && t.isSquad) t = t.fighters[0];
    if (!t || t.dead || !t.player || t.player.id < 0 || t.player.team === u.player.team) return false;
    if (!this.canSee(u.player, t) || !this.canBear(u, hp, t)) return false;
    hp.rules ??= {
      manual: true,
      idle: hp.def.bool('Allow_Opportunity_Fire_When_Idle', true),
      busy: hp.def.bool('Allow_Opportunity_Fire_When_Targeting', true)
    };
    hp.manual = t;
    hp.manualBy = player;
    return true;
  }

  aimHardpoint(u, hp, t) {
    hp.target = t;
    const ord = u.order.kind === 'attack' && t.hpDriven && this.resolveTarget(u.order.target) === t;
    hp.targetHp = u.targetHp && u.targetHp.unit === t && canAimAt(u.targetHp) ? u.targetHp : ord ? this.orderHp(u, t) : null;
    if (hp.targetHp) {
      // A chosen hardpoint is in reach while it lies within the weapon's range plus the target ship's radius, as in
      // the original game, so a weapon that reaches the hull also reaches a hardpoint deep inside it.
      hp.worldPos(_p);
      hp.targetHp.worldPos(_p2);
      const reach = hp.range + (t.hitRadius || 0);
      if ((_p2.x - _p.x) ** 2 + (_p2.y - _p.y) ** 2 > reach * reach) hp.targetHp = null;
    }
  }

  updateTurret(unit, elapsed) {
    if (unit.holdFire || unit.cloaked || this.isSwitchedOff?.(unit, unit.weapon)) return;
    const weapon = unit.weapon;
    let target = unit.target && !unit.target.dead ? unit.target : null;
    const reach = enemy => (weapon.range + enemy.hitRadius) ** 2;
    if (target && dist2(unit, target) > reach(target)) target = null;
    if (!target && !unit.noOpportunity) {
      let nearest = Infinity;
      for (const enemy of unit.enemies) {
        if (enemy.dead) continue;
        const distance = dist2(unit, enemy);
        if (distance < nearest && distance <= reach(enemy)) {
          nearest = distance;
          target = enemy;
        }
      }
    }
    if (target && this.ground && isBehindGround(this.ground, target, rangedTargetHeight(target) || 0, unit.x, unit.y, unit.z || 0)) target = null;
    if (target) unit.aim = Math.atan2(target.y - unit.y, target.x - unit.x);
    if (weapon.pulsesLeft > 0) {
      weapon.pulseTimer -= elapsed;
      if (weapon.pulseTimer > 0) return;
      if (target) {
        if (!this.canShoot(unit, weapon)) return;
        this.fireUnitWeapon(unit, weapon, target);
      }
      weapon.pulsesLeft--;
      weapon.pulseTimer = weapon.pulseDelay;
      if (!weapon.pulsesLeft) weapon.cooldown = (weapon.recharge * unit.mods.weaponDelay) / unit.bonus.fireRate;
      return;
    }
    weapon.cooldown -= elapsed;
    if (weapon.cooldown <= 0 && target && this.canShoot(unit, weapon)) {
      weapon.pulsesLeft = weapon.pulses;
      weapon.pulseTimer = 0;
    }
  }

  fireUnitWeapon(unit, weapon, target) {
    const projectile = weapon.proj;
    const muzzle = nextMuzzle(unit, weapon);
    const options = weaponShotOptions(weapon, muzzle);
    if (options.rocketMuzzle) {
      placeOnUnit(unit, muzzle.x, muzzle.y, muzzle.z, _firePoint);
    } else {
      const cosine = Math.cos(unit.aim), sine = Math.sin(unit.aim);
      _firePoint.x = unit.x + cosine * muzzle.x - sine * muzzle.y;
      _firePoint.y = unit.y + sine * muzzle.x + cosine * muzzle.y;
      _firePoint.z = unit.z + muzzle.z;
      if ((weapon.forward ??= unit.type.bool('Fires_Forward'))) options.forward = unit.heading;
    }
    const { x, y, z } = _firePoint;
    if (this.launch(projectile, unit, target, null, x, y, z, weapon.damageType, weapon.inaccuracy, options)) this.spendShot(unit, weapon);
    if (weapon.pulsesLeft === weapon.pulses && this.viewerSees(unit)) this.hearWeapon(unit, weapon, x, y, z);
  }

  canShoot(u, w) {
    return !(w.energy > 0) || (u.energy !== null && u.energy.value >= w.energy);
  }

  spendShot(u, w) {
    if (!(w.energy > 0)) return;
    const e = u.energy;
    e.value = Math.min(e.cap, Math.max(0, e.value - w.energy));
  }

  restricted(hardpoint, target) {
    if (!hardpoint.restrict.size || target.free) return false;
    if (this.controlRules?.values.Free_Missiles && hardpoint.unit?.isFighter && isMissileGun(hardpoint)) return false;
    if (hardpoint.restrict.has(target.sizeClass)) return true;
    for (const category of target.type.categories()) if (hardpoint.restrict.has(category)) return true;
    return false;
  }

  canBear(u, hp, t, range = hp.range) {
    hp.worldPos(_ph);
    return this.bearsFrom(hp, t, _ph.x, _ph.y, this.arcOf(u, hp), range);
  }

  // canBear with the hardpoint's place and firing arc already worked out: a hardpoint looking for a target asks this
  // of every enemy in reach, thousands of times a step in a big battle, and neither changes from one enemy to the next.
  bearsFrom(hp, t, hardpointX, hardpointY, arc, range = hp.range) {
    if (this.restricted(hp, t)) return false;
    const dx = t.x - hardpointX,
      dy = t.y - hardpointY;
    const reach = range + t.hitRadius;
    if (!t.free && dx * dx + dy * dy > reach * reach) return false;
    if (hp.minRange > 0 && dx * dx + dy * dy < hp.minRange * hp.minRange) return false;
    if (this.inArc(arc, t.x, t.y, t.z || 0)) return true;
    if (!t.hardpoints) return false;
    for (const h of t.hardpoints) {
      if (!h.alive) continue;
      h.worldPos(_ph);
      if (this.inArc(arc, _ph.x, _ph.y, _ph.z)) return true;
    }
    return false;
  }

  turnTurret(u, dt) {
    const T = u.turretAim,
      t = u.target && !u.target.dead ? u.target : null;
    let want = 0;
    if (t) {
      want = wrapAngle(Math.atan2(t.y - u.y, t.x - u.x) - u.heading - (T.ref.fireYaw || 0));
      if (T.limit < Math.PI) want = clamp(want, -T.limit, T.limit);
    }
    const d = T.limit < Math.PI ? want - T.yaw : wrapAngle(want - T.yaw),
      step = T.rate * dt;
    T.yaw = T.limit < Math.PI ? T.yaw + clamp(d, -step, step) : wrapAngle(T.yaw + clamp(d, -step, step));
  }

  hpInCone(u, hp, x, y, z) {
    return this.inArc(this.arcOf(u, hp), x, y, z);
  }

  // A hardpoint's firing arc as it stands now: where it fires from and which way, from the unit's pose. The one arc
  // is reused, so it is only good until the next call.
  arcOf(u, hp) {
    const arc = _arc,
      h = hp.onTurret && u.turretAim ? u.heading + u.turretAim.yaw : u.heading,
      c = Math.cos(h),
      s = Math.sin(h),
      turret = hp.turret >= 0,
      F = turret ? hp.attach : hp.frame,
      o = F ? null : hp.fireLocal[0] || hp.local;
    const ox = F ? F.ox : o.x,
      oy = F ? F.oy : o.y,
      oz = F ? F.oz : o.z || 0;
    arc.cos = c;
    arc.sin = s;
    arc.pitch = u.pitch || 0;
    arc.roll = u.roll || 0;
    arc.deck = !!(this.overDeck && this.overDeck(u));
    placeOnUnit(u, ox, oy, oz, arc, h);
    arc.frame = F;
    arc.cosFacing = F ? 1 : Math.cos(hp.facing);
    arc.sinFacing = F ? 0 : Math.sin(hp.facing);
    arc.turret = turret;
    arc.turretLimit = hp.turret;
    arc.coneHalf = hp.coneHalf;
    arc.coneUp = hp.coneUp;
    return arc;
  }

  inArc(arc, x, y, z) {
    const c = arc.cos,
      s = arc.sin,
      F = arc.frame;
    const dx = x - arc.x,
      dy = y - arc.y;
    let ax = c * dx + s * dy,
      ay = c * dy - s * dx,
      dz = z - arc.z;
    // Into the unit's own frame when it is pitched or banked (a captained ship can pitch its nose in Battlefront
    // mode): undo the pitch, then the bank, as placeOnUnit applies them the other way round.
    if (arc.pitch) {
      const cp = Math.cos(arc.pitch),
        sp = Math.sin(arc.pitch),
        f = ax * cp + dz * sp;
      dz = dz * cp - ax * sp;
      ax = f;
    }
    if (arc.roll) {
      const cr = Math.cos(arc.roll),
        sr = Math.sin(arc.roll),
        l = ay * cr - dz * sr;
      dz = ay * sr + dz * cr;
      ay = l;
    }
    // Battlefront mode: a captained ship that turns its deck toward a target fires every battery over the top of
    // the hull at it, once the target sits at least DECK_FIRE above the deck.
    if (arc.deck && dz > 0 && dz * dz >= DECK_FIRE_SIN2 * (ax * ax + ay * ay + dz * dz)) return true;
    let lx, ly, lz;
    if (F) {
      lx = ax * F.xx + ay * F.xy + dz * F.xz;
      ly = ax * F.yx + ay * F.yy + dz * F.yz;
      lz = ax * F.zx + ay * F.zy + dz * F.zz;
    } else {
      const cf = arc.cosFacing,
        sf = arc.sinFacing;
      lx = ax * cf + ay * sf;
      ly = ay * cf - ax * sf;
      lz = dz;
    }
    const yaw = lx || ly ? Math.atan2(ly, lx) : 0;
    if (arc.turret) return Math.abs(F ? wrapAngle(yaw + Math.PI / 2) : yaw) <= arc.turretLimit;
    if (Math.abs(yaw) > arc.coneHalf) return false;
    return Math.abs(Math.atan2(lz, Math.hypot(lx, ly))) <= arc.coneUp;
  }

  nearestHp(t, from) {
    let best = null,
      bd = Infinity;
    for (const h of t.hardpoints) {
      if (!h.alive || !h.targetable) continue;
      h.worldPos(_ph);
      const d = (_ph.x - from.x) ** 2 + (_ph.y - from.y) ** 2 + (_ph.z - (from.z || 0)) ** 2;
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }

  // The hardpoint a weapon fires at when none was chosen: the target's nearest one, or else the nearest one inside
  // the weapon's firing arc, so a weapon that cannot bear on the nearest still finds something to hit.
  hardpointInArc(target, unit, weapon) {
    const nearest = this.nearestHp(target, unit);
    if (!nearest) return null;
    nearest.worldPos(_ph);
    if (this.hpInCone(unit, weapon, _ph.x, _ph.y, _ph.z)) return nearest;
    let best = null,
      bestDistance = Infinity;
    for (const hardpoint of target.hardpoints) {
      if (!hardpoint.alive || !hardpoint.targetable || hardpoint === nearest) continue;
      hardpoint.worldPos(_ph);
      const distance = (_ph.x - unit.x) ** 2 + (_ph.y - unit.y) ** 2 + (_ph.z - (unit.z || 0)) ** 2;
      if (distance < bestDistance && this.hpInCone(unit, weapon, _ph.x, _ph.y, _ph.z)) {
        bestDistance = distance;
        best = hardpoint;
      }
    }
    return best || nearest;
  }

  orderHp(u, t) {
    const h = u.orderHp;
    if (h && h.unit === t && canAimAt(h)) return h;
    return (u.orderHp = this.pickHardpoint(t, u.x, u.y, u));
  }

  hardpointTarget(u, hp) {
    if (hp.rules?.manual) {
      const m = hp.manual;
      if (m && m.dead) hp.manual = hp.manualBy = null;
      return m && !m.dead && this.canBear(u, hp, m) ? m : null;
    }
    if (hp.gunner) {
      const t = hp.gunner.hpTarget(u, hp);
      if (t !== undefined) return t;
    }
    if (u.pilot) {
      const t = u.pilot.hpTarget(u, hp);
      if (t !== undefined) return t;
    }
    if (u.direct) {
      const a = u.direct.firing && u.direct.target;
      return a && !a.dead && this.canBear(u, hp, a) ? a : null;
    }
    // A free-aim point from direct control is no enemy: once control ends the hardpoint lets go of it.
    if (hp.target && hp.target.free) hp.target = hp.targetHp = null;
    const D = hp.def,
      ord = u.order.kind === 'attack' && u.target && !u.target.dead && this.resolveTarget(u.order.target) === u.target ? u.target : null;
    if (ord && this.canBear(u, hp, ord)) return ord;
    // Prevent_Opportunity_Fire: the unit picks no target of opportunity of its own, its hardpoints included
    if (u.noOpportunity) return null;
    hp.rules ??= {
      manual: D.bool('Requires_Manual_Target_Assignment'),
      idle: D.bool('Allow_Opportunity_Fire_When_Idle', true),
      busy: D.bool('Allow_Opportunity_Fire_When_Targeting', true)
    };
    if (hp.rules.manual) return this.hardpointTarget(u, hp);
    if (
      !(ord ? hp.rules.busy : hp.rules.idle) &&
      !(!u.player.human && !(hp.rechargeMax > db.constants.num('Hardpoint_Recharge_Cutoff_For_Opportunity_Fire', 3)))
    )
      return null;
    const set = setOf(u),
      rank = o => (set ? priorityOf(set, o.type) : 1);
    const walls = this.wrecks?.length > 0;
    let had = hp.target && !hp.target.dead && hp.target !== ord && this.canBear(u, hp, hp.target) ? hp.target : null;
    if (had && walls && wreckBlocks(this, hp, had)) had = null;
    if (had && (rank(had) === 1 || this.time < (hp.lookAt || 0))) return had;
    if (this.time < (hp.lookAt || 0)) return null;
    hp.lookAt = this.time + 0.5;
    let best = had,
      br = had ? rank(had) : Infinity,
      bd = Infinity,
      behindWreck = null;
    hp.worldPos(_p);
    const px = _p.x,
      py = _p.y,
      range = hp.range,
      arc = this.arcOf(u, hp);
    if (had) bd = (had.x - px) ** 2 + (had.y - py) ** 2;
    for (const o of u.enemies) {
      if (o.dead || o === had) continue;
      const dx = o.x - px,
        dy = o.y - py,
        d = dx * dx + dy * dy,
        reach = range + o.hitRadius;
      if (d > reach * reach) continue;
      const r = rank(o);
      // The held target stays unless something ranks above it; among fresh picks the nearest of the best rank wins.
      if (r < 0 || (best && (r > br || (r === br && (best === had || d >= bd))))) continue;
      if (!this.bearsFrom(hp, o, px, py, arc)) continue;
      if (walls && wreckBlocks(this, hp, o)) {
        behindWreck ||= o;
        continue;
      }
      best = o;
      br = r;
      bd = d;
    }
    return best || behindWreck;
  }

  // Where a hardpoint's shot starts: its fire bones where the drawn model holds them (turret turned, hull banked).
  // With Randomize_Between_Fire_Bones (the default) anywhere in the box the two bones span, otherwise from one bone
  // or the other, as in the original game.
  firePoint(u, hp, out) {
    const bones = hp.fireLocal,
      boneA = bones[0] || hp.local || _origin,
      boneB = bones[1];
    const turnedA = u.turnedOnTurret(hp, boneA, _turnedA);
    const pointA = placeOnUnit(u, turnedA.x, turnedA.y, turnedA.z, out);
    if (!boneB || boneB === boneA) return pointA;
    const turnedB = u.turnedOnTurret(hp, boneB, _turnedB);
    const pointB = placeOnUnit(u, turnedB.x, turnedB.y, turnedB.z, _fl);
    if (!hp.randomBetweenBones) return simRandom() < 0.5 ? pointA : Object.assign(out, pointB);
    out.x = pointA.x + (pointB.x - pointA.x) * simRandom();
    out.y = pointA.y + (pointB.y - pointA.y) * simRandom();
    out.z = pointA.z + (pointB.z - pointA.z) * simRandom();
    return out;
  }

  fireHardpoint(unit, hardpoint, cone = false) {
    const { x, y, z } = this.firePoint(unit, hardpoint, _firePoint);
    const target = hardpoint.target;
    if (cone && !unit.isTurretAimed(hardpoint, target) && !this.overDeck?.(unit)) return false;
    if (this.ground && !unit.isFighter && isBehindGround(this.ground, target, rangedTargetHeight(target) || 0, x, y, z)) return false;
    const targetPart = hardpoint.targetHp || (cone && target.hpDriven ? this.hardpointInArc(target, unit, hardpoint) : null);
    const options = { range: this.flightRange(unit, hardpoint, target), damage: hardpoint.projDamage };
    if (hardpoint.forward) options.forward = unit.heading + hardpoint.facing;
    else if (cone) options.hp = hardpoint;
    if (hardpoint.appearanceDelay) options.delayedHardpoint = hardpoint;
    if (!this.launch(hardpoint.proj, unit, target, targetPart, x, y, z, hardpoint.damageType, hardpoint.inaccuracy, options)) return false;
    if (!hardpoint.appearanceDelay) this.hearHardpoint(unit, hardpoint, x, y, z);
    return true;
  }

  // The shot of a gun is heard: as the data has it, or by the rules of a mode's own (battlesounds.js).
  hearWeapon(unit, weapon, x, y, z) {
    if (this.sounds) return this.sounds.play(unit, weapon, x, y, z);
    const sound = fireSound(unit.type, weapon.proj);
    if (sound) this.audio.play(sound, x, y);
  }

  hearHardpoint(unit, hardpoint, x, y, z) {
    if (!this.audible(x, y, unit.player)) return;
    if (this.sounds) this.sounds.playFrom(unit, hardpoint, x, y, z);
    else this.audio.playFrom(unit, weaponFireSound(unit.type, hardpoint), x, y, this.trueSizes?.hearing(unit));
  }

  fixedScatter(u) {
    for (const st of (u.abilities || []).slice(0, 2)) {
      const o = st.active && st.def.node ? st.def.node.num('Targeting_Fire_Inaccuracy_Fixed_Radius_Override', 0) : 0;
      if (o > 0) return o;
    }
    return (u.type?.num('Targeting_Fire_Inaccuracy_Fixed_Radius', 0) || 0) * 2;
  }

  // Where a shot fired from there meets the target, for one that hits it at tp.
  leadPoint(proj, shooter, target, tp, x, y, z, speed) {
    let lead = leadOf(_p3, x, y, z, target, tp.x, tp.y, tp.z, speed);
    // (pilots of a low level aim short of where a person will be)
    const share = lead && this.leadShare && shooter.isFighter && target.isFighter ? this.leadShare(shooter, target) : 1;
    if (share < 1) for (const axis of ['x', 'y', 'z']) lead[axis] = tp[axis] + (lead[axis] - tp[axis]) * share;
    if (
      lead &&
      !(Math.hypot(lead.x - tp.x, lead.y - tp.y, lead.z - tp.z) <= proj.num('Projectile_Max_Flight_Distance', 2000) + (target.hitRadius || 0))
    )
      lead = null;
    if (!lead) {
      lead = _p3;
      lead.x = tp.x;
      lead.y = tp.y;
      lead.z = tp.z;
    }
    return lead;
  }

  // The same for a bolt fired by its own rules at a target, or at a hardpoint of it.
  boltMeets(proj, shooter, target, targetHp, x, y, z, out) {
    const at = targetHp ? targetHp.worldPos(_p2) : { x: target.x, y: target.y, z: rangedTargetHeight(target) },
      point = this.leadPoint(proj, shooter, target, at, x, y, z, boltSpeed(this.controlRules?.values, shooter, proj));
    out.x = point.x;
    out.y = point.y;
    out.z = point.z;
    return out;
  }

  launch(proj, shooter, target, targetHp, x, y, z, damageType, inaccuracy, opts = null) {
    const sight = isMissileGun((proj.asGun ??= { proj })) ? sightOf(this.controlRules?.values, shooter, proj, target) : null,
      flies = sight || torpedoAtShip(this.controlRules?.values, shooter, proj, target),
      speed = (flies?.speed || boltSpeed(this.controlRules?.values, shooter, proj)) * (opts?.pace || 1);
    if (!(speed > 0)) return;
    if (!targetHp && target.hpDriven) targetHp = this.pickHardpoint(target, x, y, shooter);
    const cat = categoryOf(proj),
      tp = targetHp ? targetHp.worldPos(_p2) : { x: target.x, y: target.y, z: rangedTargetHeight(target) };
    const lead = this.leadPoint(proj, shooter, target, tp, x, y, z, speed);
    if (opts && opts.hp && !this.hpInCone(shooter, opts.hp, lead.x, lead.y, lead.z)) return false;
    const dist = Math.hypot(lead.x - x, lead.y - y, lead.z - z);
    const own = Array.isArray(inaccuracy),
      cats = target.type?.categories?.(),
      pick = m => {
        if (m && cats) for (const [c, v] of m) if (cats.has(c)) return v;
        return 0;
      };
    let spread = 0;
    for (const m of own ? inaccuracy : [inaccuracy]) spread = Math.max(spread, pick(m));
    const off = offAim(
      _p4,
      dist,
      spread * 2,
      own
        ? shooter.type?.num('Targeting_Max_Attack_Distance', 0) || shooter.attackRange || (opts && opts.range) || dist
        : (opts && opts.range) || dist,
      this.fixedScatter(shooter),
      true
    );
    const aim = aimsOff(cat) ? { x: lead.x + off.x, y: lead.y + off.y, z: lead.z + off.z } : { x: lead.x, y: lead.y, z: lead.z };
    if (opts && opts.cone && opts.forward === undefined && cat !== CAT.BOMB) {
      if (!aim.x && !aim.y && !aim.z) return false;
      if (!this.inConeFrom(shooter, x, y, z, aim.x, aim.y, aim.z, opts.cone.yaw, opts.cone.pitch, Infinity)) return false;
    }
    const error = this.aimError && shooter.isFighter && target.isFighter ? this.aimError(shooter, target, proj) : 0;
    if (error) for (const axis of ['x', 'y', 'z']) aim[axis] += (lead[axis] - tp[axis]) * error;
    let dx = aim.x - x,
      dy = aim.y - y,
      dz = aim.z - z;
    if (cat === CAT.BOMB) {
      dx = Math.cos(shooter.heading || 0);
      dy = Math.sin(shooter.heading || 0);
      dz = 0;
    }
    if (opts?.rocketMuzzle) {
      // The muzzle X axis sets the first leg. The spline still ends at the target.
      const muzzle = opts.rocketMuzzle;
      const direction = placeOnUnit(shooter, muzzle.ax ?? 1, muzzle.ay ?? 0, muzzle.az ?? 0, _p5, shooter.heading, _origin);
      dx = direction.x;
      dy = direction.y;
      dz = direction.z;
    } else if (opts?.aimed) {
      ({ x: dx, y: dy, z: dz } = opts.aimed);
    } else if (opts && opts.forward !== undefined) {
      dx = Math.cos(opts.forward);
      dy = Math.sin(opts.forward);
      dz = 0;
      off.x = off.y = off.z = 0;
    }
    const len = Math.hypot(dx, dy, dz) || 1;
    const col = proj.vec('Projectile_Laser_Color', [255, 255, 255, 255]);
    const customRender = (proj._cr ??= proj.num('Projectile_Custom_Render', 0));
    const homing = cat === CAT.MISSILE;
    const drawnSize = (opts?.size || 1) * (this.trueSizes ? this.trueSizes.shotSize(shooter, proj) : 1) * boltSize(this.controlRules?.values, shooter, proj);
    const reach = ((opts && opts.range) || proj.num('Projectile_Max_Flight_Distance', 2000)) + (target.hitRadius || 0) + Math.abs(tp.z - z);
    const mult = shooter.bonus.damage * shooter.mods.damageDealt * (opts && opts.mult ? opts.mult : 1);
    const projectile = {
      id: 0,
      def: proj,
      x,
      y,
      z,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      vz: (dz / len) * speed,
      speed,
      cat,
      target,
      targetHp,
      ox: homing ? off.x * Math.cos(-(target.heading || 0)) - off.y * Math.sin(-(target.heading || 0)) : 0,
      oy: homing ? off.x * Math.sin(-(target.heading || 0)) + off.y * Math.cos(-(target.heading || 0)) : 0,
      oz: homing ? off.z : 0,
      sx: x,
      sy: y,
      sz: z,
      shownFrom: opts?.shownFrom || null,
      aim,
      flown: 0,
      reach,
      ahead: opts?.ahead || 0,
      fall: 0,
      team: shooter.player.team,
      path:
        cat === CAT.ROCKET || cat === CAT.MPTL_ROCKET ? rocketPath(proj, x, y, z, dx / len, dy / len, dz / len, aim.x, aim.y, aim.z) : null,
      damage: shotDamage(proj, opts && opts.damage) * mult,
      mult,
      blastRange: proj.num('Projectile_Blast_Area_Range', 0),
      blastDamage: proj.num('Projectile_Blast_Area_Damage', 0),
      ion: opts ? opts.ion || 0 : 0,
      ionSpeed: opts && opts.ionSpeed,
      ionDelay: opts && opts.ionDelay,
      damageType: damageType || proj.str('Damage_Type'),
      owner: shooter.player,
      from: shooter.isSpecialWeapon ? null : shooter,
      // the number of the person who fired it (pilotrecords.js), null for the computer
      person: this.personOf?.(shooter) ?? null,
      isSelfAimed: !!opts?.isSelfAimed,
      shields: proj.bool('Projectile_Does_Shield_Damage', true),
      hull: proj.bool('Projectile_Does_Hitpoint_Damage', true),
      homing,
      sight,
      turn: flies?.turn || proj.num('Max_Rate_Of_Turn', 0) * LOGIC_FPS * DEG,
      scan: missileReach(this, proj.num('Projectile_Max_Scan_Range', 0)),
      width: proj.num('Projectile_Width', customRender ? 1 : 3) * drawnSize,
      length: proj.num('Projectile_Length', customRender ? 4 : 10) * drawnSize,
      fx: projectileEffects(proj),
      r: col[0] / 255,
      g: col[1] / 255,
      b: col[2] / 255,
      missile: homing || /MISSILE|TORPEDO|ROCKET|BOMB/i.test(proj.str('Projectile_Category')),
      life: proj.num('Projectile_Max_Lifetime', 0),
      end: particleFile(proj.str('Projectile_Lifetime_Detonation_Particle')),
      age: 0,
      fxs: null,
      fxSeen: 0
    };
    const hardpoint = opts?.delayedHardpoint;
    if (hardpoint) this.pendingShots.push({ projectile, hardpoint, due: this.time + hardpoint.appearanceDelay });
    else this.showProjectile(projectile);
    if (shooter.revealsFiring && !shooter.isSpecialWeapon) this.firedOn(shooter, target);
    this.pilotAbilities?.fired(shooter);
    return true;
  }

  showProjectile(projectile) {
    // Shot numbers follow appearance order so the battle view receives every new shot.
    projectile.id = ++shotIds;
    const shot = this.addShot(projectile);
    this.hideShot(shot);
    const { def } = projectile,
      { x, y, z } = projectile.shownFrom || projectile;
    const effect = (def._made ??= particleFile(def.str('Projectile_Object_Creation_Particle')));
    if (effect && this.fx.made && !this.viewFogged(x, y)) this.fx.made(effect, x, y, z);
  }

  revealPendingShots() {
    let remaining = 0;
    for (const pending of this.pendingShots) {
      if (pending.due > this.time + 1e-8) {
        this.pendingShots[remaining++] = pending;
        continue;
      }
      const { projectile, hardpoint } = pending;
      this.showProjectile(projectile);
      this.hearHardpoint(hardpoint.unit, hardpoint, projectile.x, projectile.y, projectile.z);
    }
    this.pendingShots.length = remaining;
  }

  firedOn(u, target) {
    const team = target.player && target.player.id >= 0 ? target.player.team : null;
    if (!team || !this.fog || team === u.player.team) return;
    const until = this.time + db.constants.num('SpaceFOWRegrowTime', 6),
      C = (this.fowCell ||= db.constants.num('DesiredSpaceFOWCellSize', 100));
    const cx = Math.floor(u.x / C),
      cy = Math.floor(u.y / C),
      n = Math.floor((u.revealSize || 10) / C + 0.5);
    const list = (u.spotted ||= []);
    for (const s of list)
      if (s.team === team) {
        s.cx = cx;
        s.cy = cy;
        s.n = n;
        s.until = until;
        return;
      }
    list.push({ team, cx, cy, n, until });
  }

  releaseClusterBombs(unit, bomb, count, seconds) {
    const fuse = Math.max(1, Math.round(seconds * LOGIC_FPS)) / LOGIC_FPS;
    const aimHeight = unit.z + unit.type.num('Ranged_Target_Z_Adjust', 6);
    const box = unit.model?.box;
    let top = unit.z;
    if (box) {
      const pitch = unit.pitch || 0, roll = unit.roll || 0;
      const highest = (axis, weight) => weight * (weight > 0 ? box.max[axis] : box.min[axis]);
      top += unit.scale * (highest('x', -Math.sin(roll) * Math.cos(pitch)) +
        highest('y', -Math.sin(pitch)) + highest('z', Math.cos(roll) * Math.cos(pitch)));
    }
    // The points set the outward directions. The bombs start higher and fly on past the ring.
    for (let i = 0; i < count; i++) {
      const angle = TAU * i / count;
      this.launchPoint(bomb, unit, unit.x, unit.y, aimHeight,
        unit.x + 200 * Math.cos(angle), unit.y + 200 * Math.sin(angle), unit.z, { fuse, lift: top * 0.5 });
    }
  }

  launchPoint(proj, shooter, x, y, z, tx, ty, tz, { fuse = 0, lift = 0 } = {}) {
    if (!proj) return;
    const stationary = fuse > 0 && categoryOf(proj) === CAT.STATIC_BOMB;
    const speed = stationary ? 0 : Math.max(fuse ? 0 : 60, proj.num('Max_Speed', 12) * LOGIC_FPS);
    const dx = tx - x,
      dy = ty - y,
      dz = tz - z,
      len = Math.hypot(dx, dy, dz) || 1;
    const col = proj.vec('Projectile_Laser_Color', [255, 200, 120, 255]);
    const customRender = (proj._cr ??= proj.num('Projectile_Custom_Render', 0));
    this.showProjectile({
      id: 0,
      def: proj,
      x,
      y,
      z: z + lift,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      vz: (dz / len) * speed,
      speed,
      target: null,
      targetHp: null,
      ox: 0,
      oy: 0,
      oz: 0,
      point: fuse ? null : { x: tx, y: ty, z: tz },
      fuse,
      fall: 0,
      cat: stationary ? CAT.STATIC_BOMB : fuse ? CAT.CLUSTER_BOMB : -1,
      flown: 0,
      reach: fuse ? (proj.num('Projectile_Max_Flight_Distance', 0) || Infinity) + Math.abs(z + lift - tz) : len + 50,
      team: shooter.player.team,
      from: shooter,
      damage: (fuse ? shotDamage(proj, 0) : proj.num('Projectile_Damage', 20)) * shooter.bonus.damage * shooter.mods.damageDealt,
      mult: shooter.bonus.damage * shooter.mods.damageDealt,
      damageType: proj.str('Damage_Type'),
      owner: shooter.player,
      shields: proj.bool('Projectile_Does_Shield_Damage', true),
      hull: proj.bool('Projectile_Does_Hitpoint_Damage', true),
      homing: false,
      turn: 0,
      width: proj.num('Projectile_Width', customRender ? 1 : 4),
      length: proj.num('Projectile_Length', customRender ? 4 : 10),
      blastRange: proj.num('Projectile_Blast_Area_Range', 0),
      blastDamage: proj.num('Projectile_Blast_Area_Damage', 0),
      ion: 0,
      fx: projectileEffects(proj),
      r: col[0] / 255,
      g: col[1] / 255,
      b: col[2] / 255,
      missile: !fuse,
      age: 0,
      fxs: null,
      fxSeen: 0
    });
  }

  areaDamage(
    x,
    y,
    radius,
    amount,
    damageType,
    owner,
    { shields = true, hull = true, proj = null, z = 0, from = null, exclude = null, hitHp = null } = {}
  ) {
    const immune = proj ? (proj._blastImmune ??= proj.str('Projectile_Blast_Area_Immune_Faction').trim().toUpperCase()) : '';
    const tiers = proj ? (proj._blastTiers ??= proj.bool('Projectile_Blast_Area_Dropoff') ? proj.num('Projectile_Blast_Area_Dropoff_Tiers', 5) : 0) : 0,
      most = proj ? (proj._blastMax ??= proj.num('Projectile_Blast_Area_Max_Victims', 5000)) : Infinity,
      late = proj ? (proj._aeDelay ??= proj.num('Max_Secs_For_AE_Delayed_Damage', 0)) : 0;
    let victims = 0;
    for (const o of this.units.slice()) {
      if (o.dead || !o.targetableUnit || (o.hyper && (!o.hyper.shown || isBehindPortal(o, x, y)))) continue;
      if (immune) {
        if (String(o.player.factionName || '').toUpperCase() === immune) continue;
      } else if (o.player.id < 0 || (owner && o.player.team === owner.team)) continue;
      if (!(o.type.collidable ??= o.type.bool('Collidable_By_Projectile_Living', false))) continue;
      const dc = Math.hypot(o.x - x, o.y - y);
      if (dc - o.hitRadius > radius) continue;
      const split = destroyables(o) > 0;
      if (o === exclude && !split) continue;
      victims++;
      let f = 1,
        dd = dc;
      if (tiers > 0 && radius > 0) {
        dd = this.blastSurface(o, x, y, z, dc);
        f = blastTier(dd, radius, tiers);
      }
      if (!split) this.blastHit(o, f * amount, null, late > 0 && dd >= 1 ? (dd / radius) * late : 0, damageType, owner, from, shields, hull, proj);
      else {
        let n = 0;
        for (const h of o.hardpoints) {
          if (!h.destroyable || (o === exclude && h === hitHp) || (o.hyper && isPartBehind(h))) continue;
          h.worldPos(_p);
          if ((x - _p.x) ** 2 + (y - _p.y) ** 2 + (z - _p.z) ** 2 < radius * radius) n++;
        }
        if (n > 0)
          for (const h of o.hardpoints) {
            if (!h.destroyable || (o === exclude && h === hitHp) || (o.hyper && isPartBehind(h))) continue;
            h.worldPos(_p);
            const d3 = Math.hypot(x - _p.x, y - _p.y, z - _p.z);
            if (!(d3 < radius) || !h.alive) continue;
            this.blastHit(o, (f * amount) / n, h, (d3 / radius) * late, damageType, owner, from, shields, hull, proj);
            if (o.dead) break;
          }
      }
      if (victims >= most) return;
    }
  }

  blastSurface(o, x, y, z, dc) {
    if (!o.coll) return Math.max(0, dc - o.hitRadius);
    const t = this.meshStep(o, x, y, z, o.x, o.y, o.z, true);
    return t >= 0 && t < 1 ? Math.min(dc, t * dc) : dc;
  }

  blastHit(o, amount, hp, delay, damageType, owner, from, shields, hull, proj) {
    const damageDelay = projectileDamageDelay(proj);
    if (damageDelay > 0) delay = damageDelay;
    if (delay > 0) {
      const options = damageDelay > 0
        ? { damageType, hp, attacker: owner, from, shields, hull, proj, blast: true }
        : { damageType: proj.str('Internal_Damage_Type').trim() || 'Damage_Normal' };
      this.delayed(delay, o.x, o.y, o.z, () => {
        if (!o.dead) this.damage(o, amount, { ...options, x: o.x, y: o.y, z: o.z });
      });
      return;
    }
    this.damage(o, amount, { damageType, hp, attacker: owner, from, shields, hull, x: o.x, y: o.y, z: o.z, proj, blast: true });
  }

  detonate(proj, owner, x, y, z, scale = 1, big = false) {
    const range = proj.num('Projectile_Blast_Area_Range', 150) * scale,
      dmg = proj.num('Projectile_Blast_Area_Damage', 0) || proj.num('Projectile_Damage', 100),
      healing = proj.bool('Projectile_Instant_Heal_On_Detonation'),
      detonationParticle =
        particleFile(proj.str('Projectile_Lifetime_Detonation_Particle')) || particleFile(proj.str('Projectile_Object_Detonation_Particle'));
    const shown = this.audible(x, y, owner);
    if (shown && healing) this.fx.made?.(detonationParticle, x, y, z);
    else if (shown) this.fx.explosion(x, y, z, Math.min(600, range * 0.8), big || range > 300, detonationParticle);
    const sfx = proj.str('Projectile_SFXEvent_Detonate') || (healing ? '' : 'Unit_Star_Destroyer_Death_SFX');
    if (sfx && shown) this.audio.play(sfx, x, y, undefined, z);
    this.areaDamage(x, y, range, dmg, proj.str('Damage_Type'), owner, {
      shields: proj.bool('Projectile_Does_Shield_Damage', true),
      hull: proj.bool('Projectile_Does_Hitpoint_Damage', true),
      proj,
      z
    });
    if (healing && owner) this.instantHeal(proj, owner, x, y);
  }

  // dry: only tell whether anything in reach would be healed.
  instantHeal(proj, owner, x, y, dry = false) {
    const R = proj.num('Projectile_Instant_Heal_Radius', 100),
      add = proj.num('Projectile_Instant_Heal_Health_Increase', 0),
      cats = proj
        .str('Projectile_Instant_Heal_Targets_Category_Mask')
        .split(/[|,\s]+/)
        .filter(Boolean)
        .map(c => c.toUpperCase()),
      file = particleFile(proj.str('Projectile_Instant_Heal_Spawn_Effect')),
      // the healed effect stays on the unit for Projectile_Instant_Heal_Duration_Frames logic frames
      shown = Math.max(1, proj.num('Projectile_Instant_Heal_Duration_Frames', 30)) / LOGIC_FPS;
    const team = owner.team || owner.player?.team;
    for (const u of this.units) {
      if (u.dead || u.hyper || u.player.team !== team || (u.x - x) ** 2 + (u.y - y) ** 2 > R * R) continue;
      if (cats.length) {
        const has = u.type.categories();
        if (!cats.some(c => has.has(c))) continue;
      }
      if (!this.mend(u, add, dry)) continue;
      if (dry) return true;
      if (file && this.viewerSees(u)) this.fx.attachFx?.(u, file, shown);
    }
    return false;
  }

  // Raises the hull and every surviving hardpoint by the same share, so the two health pools stay in step.
  mend(u, amount, dry = false) {
    let parts = false,
      left = 0,
      all = 0;
    if (u.hpDriven)
      for (const p of u.hardpoints) {
        if (!p.destroyable) continue;
        all += p.maxHealth;
        if (!p.alive || !(p.health > 0)) continue;
        left += p.health;
        if (p.health < p.maxHealth) parts = true;
      }
    // Lost hardpoints hold the hull below full for good (pullPools); that is not damage a repair can undo.
    const gap = (this.hullGap ??= db.constants.num('Hull_Vs_Hard_Points_Health_Constraint', 0.2)),
      cap = u.hpDies && all > 0 ? Math.min(1, left / all + gap) : 1;
    if (!(amount > 0) || !(u.maxHealth > 0) || (!parts && !(u.health < u.maxHealth * cap - 1e-6))) return false;
    if (dry) return true;
    const share = amount / u.maxHealth;
    u.health = Math.min(u.maxHealth, u.health + amount);
    if (parts)
      for (const p of u.hardpoints)
        if (p.destroyable && p.alive && p.health > 0) p.health = Math.min(p.maxHealth, p.health + p.maxHealth * share);
    return true;
  }

  delayed(seconds, x, y, z, fn) {
    this.timers.push({ at: this.time + seconds, fn });
  }

  beam(a, b, color, width, bone = null, kind = '', age = 0) {
    // A continuous beam has one strip even when consecutive ticks overlap.
    if (kind) {
      const current = this.beams.find(beam => beam.kind === kind && beam.a === a);
      if (current) {
        current.b = b;
        current.age = age;
        current.until = this.time + 0.06;
        return;
      }
    }
    this.beams.push({ a, b, color, until: this.time + 0.06, width, bone, kind, age });
  }

  useAbility(e, kind, on = true, target = null, approach = false) {
    return useAbility(this, e, kind, on, target, approach);
  }

  checkPending(e) {
    const p = e.pendingAbility;
    if (!p) return;
    const lead = e.isSquad ? e.fighters[0] : e,
      t = p.target,
      ord = e.order;
    const same = ord.kind === 'attack' && ord.reach && (ord.target === t || ord.target === t.squad);
    if (!lead || t.dead || this.time > p.until || !same) {
      e.pendingAbility = null;
      return;
    }
    const st = lead.abilities.find(a => a.def.kind === p.kind);
    if (!st) {
      e.pendingAbility = null;
      return;
    }
    if (!inRange(e.isSquad ? lead : e, t, st.def.range)) return;
    e.pendingAbility = null;
    ord.reach = 0;
    useAbility(this, e, p.kind, true, t);
  }

  shotEnded(p) {
    if (!p.def || !p.owner || p.owner.id === undefined) return;
    for (const pick of survivorPicks(p.def)) this.spawn(pick, p.owner, p.x, p.y, Math.atan2(p.vy || 0, p.vx || 1));
  }

  updateProjectiles(dt) {
    const ps = this.projectiles,
      store = this.shotStore();
    store.nextStep();
    this.alignShotRows();
    if (ps.length) this.makeHitGrid();
    const deflect = (this._deflect ||= []);
    deflect.length = 0;
    if (store.homing > 0)
      for (const u of this.units) {
        if (u.dead) continue;
        let r = (u.type._missileShield ??= u.type.num('Passive_Missile_Shield_Radius', 0));
        const abilities = u.abilities;
        if (abilities.length) {
          // The first ability of each kind decides, as abilityState would pick it. A unit's abilities are looked
          // through once, not for every step: with thousands of units that was a millisecond of each step.
          if (u.deflectFrom !== abilities) {
            u.deflectFrom = abilities;
            u.deflectShield = u.deflectJamming = null;
            for (const a of abilities) {
              const kind = a.def.kind;
              if (kind === 'MISSILE_SHIELD') u.deflectShield ||= a;
              else if (kind === 'SENSOR_JAMMING') u.deflectJamming ||= a;
            }
          }
          const shield = u.deflectShield,
            jamming = u.deflectJamming;
          if (shield && shield.active) r = shield.def.node.num('Effective_Radius', r);
          if (jamming && jamming.active) r = jamming.def.node.num('Effective_Radius', r);
        }
        if (r > 0) deflect.push(u, r);
      }
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const row = this.shotRows[i];
      if (store.dead[row]) {
        store.release(row);
        continue;
      }
      if (store.kind[row] === SHOT_PLAIN) {
        // a plain bolt flies straight from its row of numbers; the shot itself is only needed when it may hit or ends
        // (the first step of one that was fired a moment ago is longer: remoteLaunch in remotepilot.js)
        const time = dt + store.ahead[row],
          step = store.speed[row] * time,
          age = (store.age[row] += time),
          x0 = store.x[row],
          y0 = store.y[row],
          z0 = store.z[row],
          x1 = (store.x[row] = x0 + store.vx[row] * time),
          y1 = (store.y[row] = y0 + store.vy[row] * time),
          z1 = (store.z[row] = z0 + store.vz[row] * time),
          flown = (store.flown[row] += step),
          reach = store.reach[row],
          struck = this.shotStrike(store.team[row], x0, y0, z0, x1, y1, z1, step);
        store.ahead[row] = 0;
        const stopped = this.ground || this.wrecks?.length ? this.stoppedAt(struck, x0, y0, z0, x1, y1, z1) : -1;
        if (struck < 0 && stopped < 0 && !(reach > 0 ? flown >= reach : store.life[row] > 0 && age >= store.life[row])) {
          this.shotRows[n] = row;
          ps[n++] = ps[i];
          continue;
        }
        const p = ps[i];
        if (stopped >= 0) stopShot(this, p, x0, y0, z0, stopped);
        else if (struck >= 0) this.shotStruck(p, struck, x0, y0, z0);
        if (this.shotFliesOn(p, struck < 0 && stopped < 0)) {
          this.shotRows[n] = row;
          ps[n++] = p;
        } else {
          this.shotEnded(p);
          store.release(row);
        }
        continue;
      }
      const p = ps[i];
      let keep = true;
      const step = p.speed * dt;
      p.age += dt;
      if (p.sight) keepInSight(this, p);
      const t = p.target;
      if (p.point) {
        const dx = p.point.x - p.x,
          dy = p.point.y - p.y,
          dz = p.point.z - p.z;
        if (Math.hypot(dx, dy, dz) <= step + 4) {
          const range = p.blastRange || 60;
          if (!this.viewFogged(p.point.x, p.point.y))
            this.fx.explosion(p.point.x, p.point.y, p.point.z, Math.min(160, range * 0.7), false, p.fx.hit);
          this.areaDamage(p.point.x, p.point.y, range, p.blastDamage ? p.blastDamage * p.mult : p.damage, p.damageType, p.owner, {
            shields: p.shields,
            hull: p.hull,
            proj: p.def,
            z: p.point.z
          });
          this.shotEnded(p);
          store.release(row);
          continue;
        }
      }
      if (p.cat < 0) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if ((p.flown += step) >= p.reach) keep = false;
        if (keep) {
          this.shotRows[n] = row;
          ps[n++] = p;
        } else store.release(row);
        continue;
      }
      if (p.homing && !p.sight && (!t || t.dead || inJump(t))) {
        p.target = p.targetHp = null;
        if (p.scan > 0) {
          p.target = this.seekTarget(p);
        }
      }
      const x0 = p.x,
        y0 = p.y,
        z0 = p.z;
      if (p.path) {
        p.flown += step;
        pathAt(_p, p.path, p.flown);
        p.x = _p.x;
        p.y = _p.y;
        p.z = _p.z;
        p.vx = _p.dx * p.speed;
        p.vy = _p.dy * p.speed;
        p.vz = _p.dz * p.speed;
        if (p.flown >= p.path.total) keep = false;
      } else {
        if (p.homing && (p.target || deflect.length)) {
          const tt = p.target && !this.jammed(p.target) ? p.target : null;
          let wx = p.vx,
            wy = p.vy,
            wz = p.vz;
          if (tt) {
            const tp =
              p.sight?.seen ||
              (p.targetHp && p.targetHp.alive && p.targetHp.unit === tt
                ? p.targetHp.worldPos(_p)
                : ((_p.x = tt.x), (_p.y = tt.y), (_p.z = rangedTargetHeight(tt)), _p));
            let gx = tp.x,
              gy = tp.y,
              gz = tp.z;
            if (p.ox && p.oy && p.oz) {
              const h = tt.heading || 0,
                c = Math.cos(h),
                s = Math.sin(h);
              gx += p.ox * c - p.oy * s;
              gy += p.ox * s + p.oy * c;
              gz += p.oz;
            }
            wx = gx - p.x;
            wy = gy - p.y;
            wz = gz - p.z;
          }
          for (let k = 0; k < deflect.length; k += 2) {
            const d = deflect[k],
              r = deflect[k + 1];
            if (d.player.team === p.owner.team) continue;
            const ax = p.x - d.x,
              ay = p.y - d.y,
              az = p.z - (d.z || 0);
            if (ax * ax + ay * ay + az * az < r * r) {
              wx = ax || 1;
              wy = ay;
              wz = az;
              break;
            }
          }
          const wl = Math.hypot(wx, wy, wz) || 1,
            il = 1 / p.speed;
          turnToward(_p4, p.vx * il, p.vy * il, p.vz * il, wx / wl, wy / wl, wz / wl, p.turn * dt);
          p.vx = _p4.x * p.speed;
          p.vy = _p4.y * p.speed;
          p.vz = _p4.z * p.speed;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.cat === CAT.BOMB || p.cat === CAT.CLUSTER_BOMB) {
          p.z -= p.fall * dt;
          p.fall += p.def.num('Projectile_Bomb_Fall_Accel_Rate', 0) * LOGIC_FPS * LOGIC_FPS * dt;
        }
        p.flown += step;
      }
      if (keep && p.cat !== CAT.STATIC_BOMB) {
        const struck = this.shotStrike(p.team, x0, y0, z0, p.x, p.y, p.z, step),
          stopped = this.ground || this.wrecks?.length ? this.stoppedAt(struck, x0, y0, z0, p.x, p.y, p.z) : -1;
        if (stopped >= 0) {
          stopShot(this, p, x0, y0, z0, stopped);
          keep = false;
        } else if (struck >= 0) {
          this.shotStruck(p, struck, x0, y0, z0);
          keep = false;
        }
      }
      if (this.shotFliesOn(p, keep)) {
        this.shotRows[n] = row;
        ps[n++] = p;
      } else {
        this.shotEnded(p);
        store.release(row);
      }
    }
    ps.length = n;
    this.shotRowCount = n;
    // A delayed shot first appears at the original muzzle position and moves on the next frame.
    if (this.pendingShots?.length) this.revealPendingShots();
  }

  // The first unit a shot of this team hits on its step from (x0, y0, z0) to (x1, y1, z1): the unit's place in the
  // step's list of hittable units, or -1. How far along the step it hit (0 to 1) is left in strikeAlong and the
  // hardpoint hit, when the unit's collision mesh tells, in strikePart. A unit with a hit sphere or box is tested
  // from the numbers taken when the grid was made; only a hit, or a unit with a collision mesh, is looked at itself.
  shotStrike(team, x0, y0, z0, x1, y1, z1, step) {
    let hit = -1,
      hitPart = null,
      ht = 2;
    const hitters = this._hitters,
      H = this.hitNumbers,
      hitX = H.x,
      hitY = H.y,
      hitR = H.reach,
      C = HIT_CELL,
      shotTeam = this.hitTeams.get(team),
      everyone = shotTeam === undefined || this.hitTeams.size > HIT_TEAMS;
    if (everyone && !this.hitWhole) this.fileEveryHitter();
    const grid = everyone ? this.hitEveryone : this.hitByTeam,
      list = everyone ? 0 : shotTeam;
    const cx0 = Math.floor(Math.min(x0, x1) / C),
      cx1 = Math.floor(Math.max(x0, x1) / C),
      cy0 = Math.floor(Math.min(y0, y1) / C),
      cy1 = Math.floor(Math.max(y0, y1) / C);
    for (let ix = cx0; ix <= cx1; ix++)
      for (let iy = cy0; iy <= cy1; iy++) {
        if (!grid.find(ix, iy, list)) continue;
        for (let k = grid.from, to = grid.to, source = grid.source; k < to; k++) {
          const index = source[k],
            r = hitR[index] + step,
            awayX = hitX[index] - x1,
            awayY = hitY[index] - y1;
          if (awayX * awayX + awayY * awayY > r * r) continue;
          const shape = H.shape[index];
          this.hitPart = null;
          let tt;
          if (shape === HIT_MESH) {
            const o = hitters[index];
            if (o.dead || o.player.team === team) continue;
            tt = segNear(x0, y0, z0, x1, y1, z1, hitX[index], hitY[index], H.z[index], H.meshReach[index]) ? this.meshStep(o, x0, y0, z0, x1, y1, z1) : -1;
          } else if (shape === HIT_BOX)
            tt = sweepBox(x0, y0, z0, x1, y1, z1, H.boxX[index], H.boxY[index], H.boxZ[index], H.boxHeading[index], H.boxA[index], H.boxB[index], H.boxC[index]);
          else {
            const radius = H.radius[index];
            tt = sweep(x0, y0, z0, x1, y1, z1, hitX[index], hitY[index], H.z[index], 0, radius, radius, radius);
          }
          if (tt < 0 && H.ball[index] > 0) {
            const ball = H.ball[index];
            tt = sweep(x0, y0, z0, x1, y1, z1, hitX[index], hitY[index], H.z[index], 0, ball, ball, ball);
          }
          if (!(tt >= 0 && tt < ht) || isBehindPortal(hitters[index], x0 + (x1 - x0) * tt, y0 + (y1 - y0) * tt)) continue;
          if (shape !== HIT_MESH) {
            const o = hitters[index];
            if (o.dead || o.player.team === team) continue;
          }
          ht = tt;
          hit = index;
          hitPart = this.hitPart;
        }
      }
    this.strikeAlong = ht;
    this.strikePart = hitPart;
    return hit;
  }

  // Where along its step a wreck or the ground stops a shot before it reaches the unit it would strike, or -1.
  stoppedAt(struck, x0, y0, z0, x1, y1, z1) {
    const wreck = this.wrecks?.length ? this.wreckInFront(struck, x0, y0, z0, x1, y1, z1) : -1;
    if (!this.ground) return wreck;
    const met = groundInFront(this.ground, struck >= 0 ? this.strikeAlong : -1, x0, y0, z0, x1, y1, z1);
    return wreck >= 0 && (met < 0 || wreck < met) ? wreck : met;
  }

  wreckInFront(struck, x0, y0, z0, x1, y1, z1) {
    const along = wreckStrike(this, x0, y0, z0, x1, y1, z1);
    return struck >= 0 && this.strikeAlong <= along ? -1 : along;
  }

  // Only the direct impact chooses particles and sound. Splash damage can reach many additional parts.
  projectileImpact(shot, target, armor, x, y, z) {
    const absorbed = armor === null;
    const reduced = !absorbed && armor <= ARMOR_REDUCED_HIT;
    const effects = shot.fx,
      growth = shot.from?.isFighter ? 0 : this.trueSizes && shot.from ? this.trueSizes.hearing(shot.from) : 1;
    if (this.viewerSees(target)) {
      if (absorbed) {
        if (effects.shield) this.fx.shieldHit(x, y, z, target, effects.shield, effects.shieldDetail, shot.def.name, growth);
      } else {
        const armored = reduced && effects.armored;
        const file = armored || effects.hit;
        if (file) this.fx.hit(x, y, z, Math.min(40, 6 + shot.damage * (armor ?? 1) * 0.5), file, armored ? effects.armoredDetail : effects.hitDetail, shot.def.name, growth);
      }
      const extra = absorbed
        ? (target.type._shieldHits ??= target.type.list('Shield_Hit_Particles').map(particleFile))
        : (target.type._damageHits ??= target.type.list('Damage_Hit_Particles').map(particleFile));
      const particle = extra.length > 1 ? extra[Math.floor(Math.random() * extra.length)] : extra[0];
      if (particle) this.fx.made?.(particle, x, y, z);
    }
    const sound = (reduced && effects.armoredSound) || effects.sound;
    if (sound && this.audible(x, y, shot.owner)) this.audio.play(sound, x, y, undefined, z);
  }

  shotStruck(p, struck, x0, y0, z0) {
    const hit = this._hitters[struck],
      ht = this.strikeAlong,
      hitPart = this.strikePart;
    const hx = x0 + (p.x - x0) * ht,
      hy = y0 + (p.y - y0) * ht,
      hz = z0 + (p.z - z0) * ht;
    let hp = p.target === hit && p.targetHp ? p.targetHp : hitPart;
    if (hp && hit.hyper && isPartBehind(hp)) hp = null;
    const armor = this.damage(hit, p.damage, {
      damageType: p.damageType,
      hp,
      attacker: p.owner,
      from: p.from,
      shields: p.shields,
      hull: p.hull,
      x: hx,
      y: hy,
      z: hz,
      proj: p.def,
      person: p.person,
      isSelfAimed: p.isSelfAimed
    });
    this.projectileImpact(p, hit, armor, hx, hy, hz);
    if (p.def.bool('Projectile_Ion_Stun_On_Detonation')) this.ionHit(p, hit, hx, hy);
    if (armor !== null && p.blastRange > 0 && p.blastDamage > 0)
      this.areaDamage(hx, hy, p.blastRange, p.blastDamage * p.mult, p.damageType, p.owner, {
        shields: p.shields,
        hull: p.hull,
        proj: p.def,
        z: hz,
        from: p.from,
        exclude: hit,
        hitHp: hp || hitPart
      });
    p.hitDone = true;
  }

  // After a shot has flown its step: whether it flies on. One that has run out goes off here if it does that.
  shotFliesOn(p, keep) {
    if (keep && (p.reach > 0 ? p.flown >= p.reach : p.life > 0 && p.age >= p.life)) keep = false;
    if (
      keep &&
      p.cat === CAT.DEFAULT &&
      p.def.bool('Explode_When_Reached_Target_Radius', false) &&
      (p.x - p.sx) ** 2 + (p.y - p.sy) ** 2 + (p.z - p.sz) ** 2 >= (p.aim.x - p.sx) ** 2 + (p.aim.y - p.sy) ** 2 + (p.aim.z - p.sz) ** 2
    )
      keep = false;
    if (keep && p.fuse && p.age + 1e-8 >= p.fuse) keep = false;
    if (!keep && p.fuse && this.showsShot(p)) {
      const explosion = particleFile(p.def.list('Death_Explosions')[0]);
      if (explosion) this.fx.explosion(p.x, p.y, p.z, p.blastRange, false, explosion);
      const sound = p.def.str('Death_SFXEvent_Start_Die');
      if (sound && this.audible(p.x, p.y, p.owner)) this.audio.play(sound, p.x, p.y, undefined, p.z);
    }
    if (!keep && p.reach !== undefined && !p.hitDone) {
      if (p.end && this.showsShot(p)) {
        this.fx.hit(p.x, p.y, p.z, 8, p.end, p.fx.endDetail);
        if (p.fx.sound && this.audible(p.x, p.y, p.owner)) this.audio.play(p.fx.sound, p.x, p.y, undefined, p.z);
      }
      if (p.blastRange > 0 && p.blastDamage > 0)
        this.areaDamage(p.x, p.y, p.blastRange, p.blastDamage * p.mult, p.damageType, p.owner, {
          shields: p.shields,
          hull: p.hull,
          proj: p.def,
          z: p.z,
          from: p.from
        });
    }
    return keep;
  }

  // A new shot, as launch and launchPoint describe it.
  addShot(made) {
    const plain =
      !made.point &&
      made.cat >= 0 &&
      !made.homing &&
      !made.path &&
      made.cat !== CAT.BOMB &&
      made.cat !== CAT.STATIC_BOMB &&
      made.cat !== CAT.CLUSTER_BOMB &&
      !(made.cat === CAT.DEFAULT && made.def.bool('Explode_When_Reached_Target_Radius', false));
    const shot = new Shot(this.shotStore(), made, plain ? SHOT_PLAIN : SHOT_GENERAL),
      ps = this.projectiles,
      listed = this.shotRowsOf === ps && this.shotRowCount === ps.length;
    ps.push(shot);
    if (listed) {
      if (this.shotRowCount === this.shotRows.length) {
        const grown = new Int32Array(this.shotRows.length * 2);
        grown.set(this.shotRows);
        this.shotRows = grown;
      }
      this.shotRows[this.shotRowCount++] = shot.row;
    }
    return shot;
  }

  // The rows of this battle's shots; a world put together without its constructor (tests do) gets them on first use.
  shotStore() {
    if (!this.shots) {
      this.shots = new ShotStore();
      this.shotRows = new Int32Array(4096);
      this.shotRowsOf = null;
      this.shotRowCount = 0;
    }
    return this.shots;
  }

  // shotRows[i] is the row of projectiles[i]. Made anew when the list was replaced or changed behind our back.
  alignShotRows() {
    const ps = this.projectiles;
    if (this.shotRowsOf === ps && this.shotRowCount === ps.length) return;
    if (this.shotRows.length < ps.length) this.shotRows = new Int32Array(Math.max(4096, ps.length * 2));
    for (let i = 0; i < ps.length; i++) this.shotRows[i] = ps[i].row;
    this.shotRowsOf = ps;
    this.shotRowCount = ps.length;
  }

  // Each cell keeps its units in unit order, once for every team as the units that team's shots can hit (the
  // other teams' units) and once whole for shots of a team that has none in the grid. A shot then walks only
  // possible targets, in the order the whole list would give them. The lists hold places in the step's list of
  // hittable units, whose position and reach sit in plain number arrays beside it: a shot in a crowd of fighters
  // rules nearly all of them out by distance, and reading that from each unit was most of the cost of moving shots.
  makeHitGrid() {
    const teams = (this.hitTeams ||= new Map()),
      hitters = (this._hitters ||= []);
    teams.clear();
    hitters.length = 0;
    this.hitWhole = false;
    for (const o of this.units) {
      if (o.dead || inJump(o) || !o.targetableUnit || (o.player.id < 0 && !this.razable(o))) continue;
      if (!(o.type.collidable ??= o.type.bool('Collidable_By_Projectile_Living', false))) continue;
      hitters.push(o);
      if (!teams.has(o.player.team)) teams.set(o.player.team, teams.size);
    }
    if (!this.hitNumbers || this.hitNumbers.x.length < hitters.length) this.hitNumbers = hitNumbersFor(Math.max(1024, hitters.length * 2));
    const H = this.hitNumbers;
    for (let i = 0; i < hitters.length; i++) {
      const o = hitters[i];
      if (o.hitA) o.hitReach ??= Math.hypot(o.hitA, o.hitB) + Math.abs(o.hitF) + Math.abs(o.hitL);
      H.x[i] = o.x;
      H.y[i] = o.y;
      H.z[i] = o.z;
      H.reach[i] = Math.max(o.hitReach || o.hitRadius, o.collR || 0, o.collBall || 0);
      H.ownList[i] = teams.get(o.player.team);
      H.ball[i] = o.collBall > 0 ? o.collBall : 0;
      if (o.coll || o.hpColl) {
        H.shape[i] = HIT_MESH;
        H.meshReach[i] = o.collR;
      } else if (o.hitA) {
        const h = o.heading || 0,
          ch = Math.cos(h),
          sh = Math.sin(h);
        H.shape[i] = HIT_BOX;
        H.boxX[i] = o.x + ch * o.hitF - sh * o.hitL;
        H.boxY[i] = o.y + sh * o.hitF + ch * o.hitL;
        H.boxZ[i] = o.z + o.hitZ;
        H.boxHeading[i] = h;
        H.boxA[i] = o.hitA;
        H.boxB[i] = o.hitB;
        H.boxC[i] = o.hitC;
      } else {
        H.shape[i] = HIT_SPHERE;
        H.radius[i] = o.hitRadius;
      }
    }
    const split = teams.size > 0 && teams.size <= HIT_TEAMS;
    if (split) this.fileHitters((this.hitByTeam ||= new HitGrid(HIT_CELL)), H.ownList, teams.size);
    let whole = !split;
    if (!whole) for (let i = 0; i < this.shotRowCount && !whole; i++) if (!teams.has(this.shots.team[this.shotRows[i]])) whole = true;
    if (whole) this.fileEveryHitter();
  }

  // The one list of every hittable unit, for shots of a team that has no unit in the grid (or with too many teams).
  fileEveryHitter() {
    this.hitWhole = true;
    this.fileHitters((this.hitEveryone ||= new HitGrid(HIT_CELL)), null, 1);
  }

  fileHitters(grid, ownList, lists) {
    const edge = HIT_CELL * 4;
    grid.build(this._hitters.length, this.hitNumbers.x, this.hitNumbers.y, this.hitNumbers.reach, ownList, lists, this.min.x - edge, this.min.y - edge, this.max.x + edge, this.max.y + edge);
  }

  cullOf(o) {
    const m = o.model;
    if (!m || !m.box) return null;
    const b = m.box,
      s = o.scale || 1,
      a = (o.heading || 0) + Math.PI / 2,
      ca = Math.cos(a),
      sa = Math.sin(a),
      lx = (b.min.x + b.max.x) * 0.5 * s,
      ly = (b.min.y + b.max.y) * 0.5 * s,
      hx = (b.max.x - b.min.x) * 0.5 * s,
      hy = (b.max.y - b.min.y) * 0.5 * s;
    const c = (o.cull ||= new Float64Array(6));
    c[0] = o.x + ca * lx - sa * ly;
    c[1] = o.y + sa * lx + ca * ly;
    c[2] = o.z + (b.min.z + b.max.z) * 0.5 * s;
    c[3] = Math.abs(ca) * hx + Math.abs(sa) * hy;
    c[4] = Math.abs(sa) * hx + Math.abs(ca) * hy;
    c[5] = (b.max.z - b.min.z) * 0.5 * s;
    return c;
  }

  meshStep(o, x0, y0, z0, x1, y1, z1, bare = false, isWhole = false) {
    if (o.hyper && !isWhole && portalOf(o)) {
      this.hitPart = null;
      return strikeThrough(o, x0, y0, z0, x1, y1, z1, (...step) => this.meshStep(o, ...step, bare, true));
    }
    const k = 1 / (o.scale || 1),
      a = -((o.heading || 0) + Math.PI / 2),
      c = Math.cos(a),
      s = Math.sin(a);
    const P = o.pitch || 0,
      R = o.roll || 0,
      cp = Math.cos(P),
      sp = Math.sin(P),
      cr = Math.cos(-R),
      sr = Math.sin(-R);
    const to = (x, y, z, out) => {
      x -= o.x;
      y -= o.y;
      z -= o.z;
      let X = x * c - y * s,
        Y = x * s + y * c,
        Z = z;
      if (P) {
        const y2 = Y * cp - Z * sp,
          z2 = Y * sp + Z * cp;
        Y = y2;
        Z = z2;
      }
      if (R) {
        const x2 = X * cr + Z * sr,
          z2 = -X * sr + Z * cr;
        X = x2;
        Z = z2;
      }
      out.x = X * k;
      out.y = Y * k;
      out.z = Z * k;
      return out;
    };
    const A = to(x0, y0, z0, _ms0),
      B = to(x1, y1, z1, _ms1);
    let best = o.coll ? meshHit(o.coll, A.x, A.y, A.z, B.x - A.x, B.y - A.y, B.z - A.z) : -1;
    this.hitPart = null;
    if (o.hpColl && !bare)
      for (const part of o.hpColl) {
        if (!part.hp.alive && part.hp.destroyable) continue;
        const e = part.inv,
          ax = e[0] * A.x + e[4] * A.y + e[8] * A.z + e[12],
          ay = e[1] * A.x + e[5] * A.y + e[9] * A.z + e[13],
          az = e[2] * A.x + e[6] * A.y + e[10] * A.z + e[14],
          bx = e[0] * B.x + e[4] * B.y + e[8] * B.z + e[12],
          by = e[1] * B.x + e[5] * B.y + e[9] * B.z + e[13],
          bz = e[2] * B.x + e[6] * B.y + e[10] * B.z + e[14];
        const t = meshHit(part.coll, ax, ay, az, bx - ax, by - ay, bz - az);
        if (t >= 0 && (best < 0 || t < best)) {
          best = t;
          this.hitPart = part.hp;
        }
      }
    return best;
  }

  // Hunt for enemies: an idle or guarding unit goes after the nearest enemy it can see, or searches the map. Guard
  // counts as idle because launched squadrons are always given one on their carrier (and fall back to it after a
  // move), so Hunt would otherwise never start for them. The orders it gives itself are marked as hunt orders and
  // looked at again every second, so a unit that sees an enemy while searching turns on it, and one that reaches
  // its search point (or stops getting closer) picks another.
  updateHunt(e, dt) {
    const order = e.order;
    if (!e.isActive('HUNT') || (order.kind !== 'idle' && order.kind !== 'guard' && !order.hunt)) return;
    if ((e.huntTimer = (e.huntTimer || 0) - dt) > 0) return;
    e.huntTimer = 1;
    if (order.hunt && order.kind === 'attack' && order.target && !order.target.dead) return;
    const prey = this.nearestHuntTarget(e);
    if (prey) {
      e.setOrder({ kind: 'attack', target: prey.squad || prey, hunt: true });
      if (!e.isSquad) e.target = prey;
    } else if (!order.hunt || order.kind !== 'attackmove' || this.huntSearchOver(e, order)) {
      const point = this.clearOf(e, rand(this.min.x, this.max.x) * 0.85, rand(this.min.y, this.max.y) * 0.85);
      e.setOrder({ kind: 'attackmove', ...point, hunt: true, checkX: e.x, checkY: e.y, checkAt: this.time });
    }
  }

  nearestHuntTarget(e) {
    const bit = e.player.bit;
    let best = null,
      bestDistance = Infinity;
    for (const o of this.units) {
      if (o.dead || o.player.id < 0 || o.player.team === e.player.team || !o.targetableUnit || inJump(o) || !(o.seenBy & bit)) continue;
      let distance = dist2(e, o);
      if (o.isStructure) distance *= 4;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = o;
      }
    }
    return best;
  }

  // A search move is over when the unit is near its point, or when it has not come closer for a few seconds
  // (the point lies behind something it cannot pass).
  huntSearchOver(e, order) {
    if ((e.x - order.x) ** 2 + (e.y - order.y) ** 2 < HUNT_ARRIVED ** 2) return true;
    if (this.time - order.checkAt < HUNT_PROGRESS_SECONDS) return false;
    const before = (order.checkX - order.x) ** 2 + (order.checkY - order.y) ** 2,
      now = (e.x - order.x) ** 2 + (e.y - order.y) ** 2;
    if (Math.sqrt(before) - Math.sqrt(now) < HUNT_PROGRESS_MIN) return true;
    order.checkX = e.x;
    order.checkY = e.y;
    order.checkAt = this.time;
    return false;
  }

  closing(s, lead, tgt) {
    if (lead.attackPositioning || lead.type.bool('Keep_Moving_In_Battle')) return false;
    const T = this.posOf(tgt),
      range = lead.type.num('Targeting_Max_Attack_Distance', 0) || lead.maxRange || 0;
    let c = s.chase;
    if (!c || c.of !== tgt) c = s.chase = { of: tgt, x: T.x, y: T.y, at: this.time + 1, done: false };
    else if (this.time >= c.at) {
      c.at = this.time + 1;
      if ((c.x - T.x) ** 2 + (c.y - T.y) ** 2 > (range / 2) ** 2) {
        c.x = T.x;
        c.y = T.y;
        c.done = false;
      }
    }
    return this.squadRoute(s, lead, c.x, c.y, c);
  }

  squadRoute(s, lead, gx, gy, key) {
    let r = s.route;
    if (!r || r.key !== key || r.gx !== gx || r.gy !== gy) {
      const dx = gx - lead.x,
        dy = gy - lead.y,
        d = Math.hypot(dx, dy);
      r = s.route = {
        key,
        gx,
        gy,
        sx: lead.x,
        sy: lead.y,
        dx: d ? dx / d : Math.cos(lead.heading),
        dy: d ? dy / d : Math.sin(lead.heading),
        done: d < 40
      };
    }
    if (!r.done && r.dx * (lead.x - gx) + r.dy * (lead.y - gy) >= -0.001) r.done = true;
    return !r.done;
  }

  sideError(u, r) {
    const lo = (this.sideMin ??= db.constants.num('FormationMinimumSideError', 0.1)),
      e = -(r.dx * (u.y - r.sy) - r.dy * (u.x - r.sx));
    if (!(Math.abs(e) > lo)) return 0;
    return (e - Math.sign(e) * lo) / (this.sideMax ??= db.constants.num('FormationMaximumSideError', 30));
  }

  sideCruise(u, lat, v, top) {
    const t = u.type,
      od = (t._dec ??= t.num('OverrideDeceleration', 0)),
      tm = t.num('Max_Speed', 0),
      dec = tm ? (top / LOGIC_FPS / tm) * od : od,
      x = Math.sqrt(dec * 2 * Math.abs(lat * (this.sideMax ??= db.constants.num('FormationMaximumSideError', 30)))) * LOGIC_FPS,
      cap = Math.min(x + v, top),
      s = Math.sqrt(lat * lat + 1),
      k = 1 / s,
      l = k * lat;
    v /= k;
    if (l > 0 && cap / l <= v) v = cap / l;
    return clamp(v, 0, top);
  }

  matchSpeed(u, s, lead, v, lo, hi, F) {
    const tol = (s.tolerance ??= s.type.num('Squadron_Formation_Error_Tolerance', 0));
    if (Math.abs(s.err || 0) <= tol) return v;
    const l0 = Math.min(lo, hi),
      h0 = Math.max(l0, hi),
      p = lead.pitch || 0,
      c = Math.cos(lead.heading),
      sn = Math.sin(lead.heading),
      dz = s.stacked && u.slot && lead.slot ? lead.slot.z - u.slot.z : 0;
    const along =
      Math.cos(p) * (c * (u.x - lead.x) + sn * (u.y - lead.y) + lead.slot.x - u.slot.x) + Math.sin(p) * (u.z - lead.z + dz);
    const sp = u.speed,
      thr = F.thrust || u.accel;
    if (along > tol) {
      const a = Math.min(l0, sp),
        dDec = (v * v - a * a) / (2 * thr);
      if (dDec <= 0) return l0;
      const k = clamp(along / dDec, 0, 1);
      return (1 - k) * lead.speed + k * l0;
    }
    if (along < -tol) {
      const b = Math.max(h0, sp),
        dAcc = (b * b - v * v) / (2 * thr);
      if (dAcc <= 0) return h0;
      // A wingman behind its slot speeds up towards the upper speed, never past it. Without the limit one far
      // behind (launched late from a hangar, or left behind by a turn) was given many times its top speed and shot
      // across the map and along its edge until it found its slot again.
      const k = clamp(-along / dAcc, 0, 1);
      return (1 - k) * lead.speed + k * h0;
    }
    return v;
  }

  nextAttackerDecay(u) {
    const period = ATTACKER_DECAY_FRAMES / LOGIC_FPS,
      phase = (Math.abs(u.id | 0) % ATTACKER_DECAY_FRAMES) / LOGIC_FPS,
      next = phase + Math.ceil((this.time - phase) / period) * period;
    return next > this.time ? next : next + period;
  }

  decayAttackers(u) {
    const records = u.hurtBy;
    if (records) {
      const drop = (u.maxHealth + u.maxShield) * (this.attackerDecayStep ??= db.constants.num('AI_SpaceThreatDecayStep', 0.05));
      for (const [attacker, record] of records) {
        record.tracked -= drop;
        if (!(record.tracked > 0)) records.delete(attacker);
      }
    }
    if (records && records.size) u.hurtByNext += ATTACKER_DECAY_FRAMES / LOGIC_FPS;
    else {
      u.hurtBy = undefined;
      u.hurtByNext = undefined;
    }
  }

  hurtBy(v, o) {
    const by = o.squad || o;
    for (const u of v.isSquad ? v.fighters : [v]) {
      const m = u.hurtBy;
      if (!m) continue;
      for (const k of m.keys()) if (k === by || (k.squad && k.squad === by)) return true;
    }
    return false;
  }

  // `escorted`: the ship a squadron escorts on an attack order (see escortGoal). The squadron then answers what
  // comes at that ship or at itself as if it guarded the ship, and goes back to the escort once that is dealt with.
  squadPick(s, lead, cur, escorted = null) {
    const ord = escorted ? { kind: 'guard', target: escorted } : s.order,
      kind = ord.kind,
      lt = s.type;
    const range =
      kind === 'guard'
        ? lt.num('Guard_Chase_Range', 0)
        : kind === 'attackmove'
          ? lt.num('Attack_Move_Response_Range', 0)
          : kind === 'idle'
            ? lt.num('Idle_Chase_Range', 0)
            : -1;
    const parked = kind === 'idle' && !s.alone;
    const ext = lt.num('Autonomous_Move_Extension_Vs_Attacker', 0);
    const guarded = kind === 'guard' && ord.target && !ord.target.dead ? ord.target : null;
    const anchor = kind === 'guard' ? (guarded ? this.posOf(guarded) : ord) : kind === 'idle' && s.home ? s.home : lead;
    const hull = guarded ? guarded.radius || 0 : 0;
    const reach = lead.type.num('Targeting_Max_Attack_Distance', 0) || lead.maxRange || 400;
    const inWeapon = o => dist2(lead, o) <= (reach + o.hitRadius) ** 2;
    const respond = (o, start = true) => {
      if (range < 0) return false;
      // Idle squadrons take on what comes into weapon reach, parked ones too (ours: they used to shoot only from where they sat).
      if ((kind === 'idle' || kind === 'guard') && inWeapon(o)) return true;
      const hurt = (ext || parked) && this.hurtBy(s, o);
      if (parked && !hurt) return false;
      const f = hull + range + (ext && (hurt || (guarded && this.hurtBy(guarded, o))) ? ext : 0);
      if (start && kind !== 'attackmove' && dist2(lead, anchor) > f * f) return false;
      return dist2(anchor, o) <= (f + reach + o.hitRadius) ** 2;
    };
    const set = setOf(lead),
      rate = o => (set ? priorityOf(set, o.type) : 1),
      low = db.constants.num('Health_Low_Percent_Threshold', 0.33);
    let keep = cur && !cur.dead ? (cur.isSquad ? cur.fighters[0] : cur) : null;
    // a target that a script has since taken out of opportunity fire is let go of, like one that left the answer range
    if (keep && (keep.noOpportunity || !respond(keep, false))) keep = null;
    const team = s.player.team,
      sight = s.player.bit,
      valid = o => !(o.dead || o.player.team === team || o.player.id < 0 || !o.targetableUnit || inJump(o) || o.noOpportunity || !(o.seenBy & sight));
    const was0 = s.fireTarget && !s.fireTarget.dead ? (s.fireTarget.isSquad ? s.fireTarget.fighters[0] : s.fireTarget) : null,
      was = was0 && valid(was0) ? was0 : null;
    const wp = !!lead.weapon;
    // Two picks from the same scan: what the guns fire at (in weapon reach or answered) and what the squadron goes
    // after (answered only), so an enemy that only passes in front of the guns never hides one that is answered.
    let best = null,
      chase = null;
    if (was && (inWeapon(was) || respond(was)) && rate(was) >= 0) {
      const left = (was.toKill + (was.shield || 0)) / Math.max(1e-6, this.damageRate(was));
      if (rate(was) === 1 || left <= lead.type.num('Targeting_Stickiness_Time_Threshold', 0)) best = was;
    }
    const sticky = !!best;
    if (best && kind !== 'move' && respond(best)) chase = best;
    if (!best || (!chase && kind !== 'move' && range >= 0)) {
      const candidates = this.unitsAround(
        lead,
        reach,
        range < 0 ? null : anchor,
        hull + range + ext + reach,
        o => valid(o) && (inWeapon(o) || respond(o)),
        this.squadPickCandidates
      );
      const fires = new Map(),
        fire = o => {
          let v = fires.get(o);
          if (v === undefined) fires.set(o, (v = this.canFire(lead, o)));
          return v;
        };
      const better = (o, r, b, brate) => {
        const lo = o.healthFrac <= low,
          lb = b.healthFrac <= low;
        if (lo !== lb) return lo;
        if (r !== brate) return r < brate;
        if (wp && fire(b) !== fire(o)) return fire(o);
        return dist2(lead, o) < dist2(lead, b);
      };
      let br = 0,
        cr = 0;
      for (const o of candidates) {
        const r = rate(o);
        if (r < 0) continue;
        if (!sticky && (!best || better(o, r, best, br))) {
          best = o;
          br = r;
        }
        if (kind !== 'move' && respond(o) && (!chase || better(o, r, chase, cr))) {
          chase = o;
          cr = r;
        }
      }
    }
    s.fireTarget = best ? best.squad || best : null;
    if (chase && kind !== 'move') return chase.squad || chase;
    return keep ? cur : null;
  }

  dogGrid() {
    const mn = this.map.playMin,
      mx = this.map.playMax;
    return (this.dogs ||= {
      ox: mn[0],
      oy: mn[1],
      nx: Math.max(1, Math.floor((mx[0] - mn[0]) / DOG_CELL)),
      ny: Math.max(1, Math.floor((mx[1] - mn[1]) / DOG_CELL)),
      cells: new Map()
    });
  }

  dogCentre(key, out) {
    const g = this.dogGrid(),
      c = key % 4096,
      r = (key - c) / 4096;
    out.x = g.ox + c * DOG_CELL + DOG_CELL / 2 + (r & 1 ? DOG_CELL / 2 : 0);
    out.y = g.oy + r * DOG_CELL + DOG_CELL / 2;
    return out;
  }

  dogChoose(x, y) {
    const g = this.dogGrid(),
      r0 = clamp(Math.floor((y - g.oy) / DOG_CELL), 0, g.ny - 1),
      c0 = clamp(Math.floor((x - g.ox - (r0 & 1 ? DOG_CELL / 2 : 0)) / DOG_CELL), 0, g.nx - 1);
    let best = r0 * 4096 + c0,
      bd = Infinity;
    for (let r = Math.max(0, r0 - 1); r <= Math.min(g.ny - 1, r0 + 1); r++)
      for (let c = Math.max(0, c0 - 1); c <= Math.min(g.nx - 1, c0 + 1); c++) {
        const k = r * 4096 + c,
          l = g.cells.get(k);
        let d = 0;
        if (!l || !l.length) {
          this.dogCentre(k, _dc);
          d = (_dc.x - x) ** 2 + (_dc.y - y) ** 2;
        }
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
    return best;
  }

  dogRemove(s) {
    if (s.dogKey < 0) return;
    const l = this.dogGrid().cells.get(s.dogKey);
    if (l) {
      const i = l.indexOf(s);
      if (i >= 0) l.splice(i, 1);
    }
    s.dogKey = -1;
  }

  dogAdd(s, key) {
    const cells = this.dogGrid().cells;
    let l = cells.get(key);
    if (!l) cells.set(key, (l = []));
    if (!l.includes(s)) l.push(s);
    s.dogKey = key;
  }

  dogJoin(s, key) {
    if (s.dogKey === key) {
      const l = this.dogGrid().cells.get(key);
      if (l && l.includes(s)) return;
    }
    this.dogRemove(s);
    this.dogAdd(s, key);
  }

  dogEnemy(s) {
    // Prevent_Opportunity_Fire holds in a dogfight too: such a squadron neither picks nor is picked
    if (s.noOpportunity || s.fighters[0]?.noOpportunity) return null;
    const l = this.dogGrid().cells.get(s.dogKey);
    if (l)
      for (const e of l)
        if (!e.dead && e.fighters.length && e.player.team !== s.player.team && !e.noOpportunity && !e.fighters[0]?.noOpportunity) return e;
    return null;
  }

  dogAnswer(t, by) {
    if (!t.fighters[0] || t.noOpportunity || t.fighters[0].noOpportunity || t.order.kind === 'move' || t.direct || t.isActive('ION_CANNON_SHOT') || t.isActive('LUCKY_SHOT')) return;
    const tt = t.target || t.fireTarget;
    if (tt && !tt.dead && tt.isSquad) return;
    this.autoAttack(t, by);
  }

  autoAttack(s, e) {
    const o = s.order,
      on = o.kind === 'attack';
    s.setOrder({ kind: 'attack', target: e, auto: true, resume: on ? o.resume : o, wasAlone: on ? o.wasAlone : s.alone }, true);
  }

  attackOver(s) {
    const o = s.order,
      r = o.auto ? o.resume : null;
    s.scanTimer = 0;
    s.homeOf = null;
    if (!r || r.kind === 'attack') return this.arrived(s);
    s.setOrder(r, true);
    s.alone = r.kind === 'idle' || !!o.wasAlone;
  }

  inCone(fighter, x, y, z, yaw, pitch, rangeSquared) {
    // Maneuvers use the flight direction independently of the bank of the guns.
    return this.inConeFrom(fighter, fighter.x, fighter.y, fighter.z, x, y, z, yaw, pitch, rangeSquared, 0);
  }

  inConeFrom(fighter, originX, originY, originZ, x, y, z, yaw, pitch, rangeSquared, roll = fighter.roll) {
    const dx = x - originX,
      dy = y - originY,
      dz = z - originZ;
    if (dx * dx + dy * dy + dz * dz > rangeSquared) return false;
    const cosine = Math.cos(fighter.heading),
      sine = Math.sin(fighter.heading),
      cosPitch = Math.cos(fighter.pitch || 0),
      sinPitch = Math.sin(fighter.pitch || 0);
    const along = cosine * dx + sine * dy;
    const forward = along * cosPitch + dz * sinPitch;
    let left = cosine * dy - sine * dx;
    let up = dz * cosPitch - along * sinPitch;
    if (roll) {
      const cosRoll = Math.cos(roll),
        sinRoll = Math.sin(roll);
      const lateral = left * cosRoll - up * sinRoll;
      up = left * sinRoll + up * cosRoll;
      left = lateral;
    }
    return Math.abs(Math.atan2(left, forward)) <= yaw && Math.abs(Math.atan2(up, Math.hypot(forward, left))) <= pitch;
  }

  nearestOf(t, u) {
    let best = null,
      bd = Infinity;
    for (const f of t.fighters) {
      if (f.dead) continue;
      const d = (f.x - u.x) ** 2 + (f.y - u.y) ** 2 + (f.z - u.z) ** 2;
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    return best;
  }

  updateSquad(s, dt) {
    if (s.hyper) {
      s.hyper -= dt;
      if (s.hyper <= 0) s.hyper = 0;
      this.centerSquad(s);
      return;
    }
    const rp = s.replenish;
    const flying = rp && (s.single ? flightsOf(s).flatMap(flight => flight.fighters) : s.fighters);
    if (rp && !rp.leader.dead && flying.length < s.members.length) {
      if ((rp.timer -= dt) <= 0) {
        rp.timer = rp.every;
        const have = new Set(flying.map(f => f.member));
        s.members.forEach((name, i) => {
          if (!have.has(i)) {
            const u = s.launch(name, i, rp.leader.x, rp.leader.y, rp.leader.heading);
            if (u) u.z = rp.leader.z;
          }
        });
        if (rp.sfx) this.audio.playFor(s.player, rp.sfx);
        this.recountPop();
      }
    } else if (rp) rp.timer = rp.every;
    if (s.pilot) {
      s.pilot.squadStep(s);
      return;
    }
    if (s.direct) {
      s.mode = 'idle';
      s.target = null;
      this.dogRemove(s);
      this.centerSquad(s);
      return;
    }
    this.updateHunt(s, dt);
    let ord = s.order;
    s.scanTimer -= dt;
    let tgt = s.target && !s.target.dead ? s.target : null;
    if (s.target && !tgt) {
      s.scanTimer = 0;
      s.homeOf = null;
    }
    // A team held from engaging on its own keeps only a target it was ordered to attack.
    if (ord.kind !== 'attack' && this.calmTeams?.has(s.player.team)) {
      tgt = s.target = s.fireTarget = null;
    }
    s.cruise = undefined;
    const wing = ord.wing && (ord.kind === 'move' || ord.kind === 'attackmove' || ord.kind === 'attack') ? ord.wing : null,
      esc = wing && wing.escort && s.fighters[0] ? this.escortGoal(s, wing) : null;
    const atkTarget = ord.kind === 'attack' && ord.target && !ord.target.dead && !this.befriended(s, ord.target) ? ord.target : null;
    // An escort keeps what it took on in defence of its ship (squadPick with the ship) until that is gone.
    if (ord.kind === 'attack') tgt = esc ? (tgt && tgt !== ord.target && !this.befriended(s, tgt) ? tgt : null) : atkTarget;
    if (!esc && !tgt && s.dogKey >= 0 && (ord.kind === 'attack' || s.target)) {
      const e = this.dogEnemy(s);
      if (e) {
        if (ord.kind === 'attack') s.setOrder({ ...ord, target: e }, true);
        else s.target = e;
        ord = s.order;
        tgt = e;
      }
    }
    if (ord.kind === 'attack' && !tgt && !esc) {
      this.attackOver(s);
      ord = s.order;
    }
    const lead = s.fighters[0];
    if (ord.kind === 'attack' && !esc) s.fireTarget = tgt;
    else if (ord.kind === 'attack' && esc) {
      if (s.scanTimer <= 0 && lead) {
        s.scanTimer = 1 + simRandom() * 0.5;
        tgt = this.squadPick(s, lead, tgt, wing.escort);
      }
      if (!tgt && (!s.fireTarget || s.fireTarget.dead)) s.fireTarget = atkTarget;
    } else if (s.scanTimer <= 0 && lead && s.player.id >= 0 && !this.calmTeams?.has(s.player.team)) {
      s.scanTimer = 1 + simRandom() * 0.5;
      if (ord.kind === 'idle' && s.homeOf !== ord) {
        s.homeOf = ord;
        s.home = { x: lead.x, y: lead.y };
      }
      tgt = s.noOpportunity || lead.noOpportunity ? null : this.squadPick(s, lead, tgt);
    }
    if (s.fireTarget && (s.fireTarget.dead || (s.fireTarget.isSquad && !s.fireTarget.fighters.length))) s.fireTarget = null;
    s.target = tgt;

    if (!lead) {
      this.dogRemove(s);
      return;
    }
    s.x = lead.x;
    s.y = lead.y;
    s.heading = lead.heading;
    let top = Infinity;
    for (const f of s.fighters) if (f.maxSpeed < top) top = f.maxSpeed;
    s.speed = top;
    let mode = 'idle',
      about = null;
    s.approach = false;
    s.routed = false;
    if (tgt) {
      const aim = (s.aim ||= { x: 0, y: 0, z: 0 });
      let hp = null;
      if (tgt.isSquad) {
        const T = this.posOf(tgt);
        aim.x = T.x;
        aim.y = T.y;
        aim.z = T.z;
      } else {
        hp = ord.kind === 'attack' && ord.target === tgt && ord.hp && canAimAt(ord.hp) ? ord.hp : null;
        if (!hp && tgt.hpDriven) {
          if (s.pickOf !== tgt || !s.pickHp || !canAimAt(s.pickHp)) {
            s.pickHp = this.pickHardpoint(tgt, lead.x, lead.y, lead);
            s.pickOf = tgt;
          }
          hp = s.pickHp;
        }
        if (hp) hp.worldPos(aim);
        else {
          aim.x = tgt.x;
          aim.y = tgt.y;
          aim.z = tgt.z;
        }
      }
      s.aimHp = hp;
      const R = this.flight(lead).strafe + (tgt.isSquad ? tgt.radius : tgt.hitRadius),
        dx = aim.x - lead.x,
        dy = aim.y - lead.y,
        same = tgt.isSquad && s.dogKey >= 0 && s.dogKey === tgt.dogKey;
      mode = 'combat';
      if (!same && dx * dx + dy * dy > R * R) {
        this.dogRemove(s);
        if (this.closing(s, lead, tgt)) {
          mode = 'move';
          s.goal = s.chase;
          s.routed = true;
        } else s.approach = true;
      } else if (!tgt.isSquad) {
        this.dogRemove(s);
        s.runIn = this.inCone(lead, aim.x, aim.y, aim.z, RUN_CONE, RUN_CONE, R * R);
      }
    } else {
      this.dogRemove(s);
      s.chase = null;
      if (esc) {
        s.cruise = this.escortSpeed(s, wing, lead);
        if (wing.follow) {
          mode = 'move';
          s.goal = esc;
        } else if (this.squadRoute(s, lead, esc.x, esc.y, wing)) {
          mode = 'move';
          s.goal = esc;
          s.routed = true;
        } else {
          about = esc;
          wing.reached = true;
        }
      } else if (ord.kind === 'move' || ord.kind === 'attackmove') {
        if (wing) s.cruise = wingSpeed(wing, this.time);
        if (this.squadRoute(s, lead, ord.x, ord.y, ord)) {
          mode = 'move';
          s.goal = ord;
          s.routed = true;
        } else {
          about = { x: ord.x, y: ord.y };
          this.arrived(s);
        }
      } else if (ord.kind === 'guard') {
        if (ord.target && ord.target.dead) {
          // As a ship whose guarded unit dies (updateShip): idle where it is, answering what comes within
          // Idle_Chase_Range, not a move to the wreck that answers nothing on the way.
          s.setOrder({ kind: 'idle' });
          s.alone = true;
        } else {
          const p = this.guardSpot(s, ord),
            keep = 150 + (ord.target ? ord.target.radius || 0 : 0);
          if (dist2(lead, p) > keep * keep) {
            mode = 'move';
            s.goal = p;
          } else about = p;
        }
      } else if (ord.kind === 'idle' && s.home && !stopsWhenIdle(lead)) {
        if (dist2(lead, s.home) > IDLE_NEAR * IDLE_NEAR * 4) {
          mode = 'move';
          s.goal = s.home;
        } else about = s.home;
      }
    }
    if (mode === 'idle') {
      const from = about || (s.mode !== 'idle' || !s.about ? lead : null),
        f = s.idleFrom;
      if (from && (s.mode !== 'idle' || !f || f.x !== from.x || f.y !== from.y)) {
        s.idleFrom = { x: from.x, y: from.y };
        s.about = this.idleCell(s, from);
      }
    }
    s.mode = mode;
    let worst = 0;
    const c = Math.cos(lead.heading),
      sn = Math.sin(lead.heading),
      cp = Math.cos(lead.pitch || 0),
      sp = Math.sin(lead.pitch || 0);
    for (let i = 1; i < s.fighters.length; i++) {
      const f = s.fighters[i],
        dz = s.stacked && f.slot && lead.slot ? lead.slot.z - f.slot.z : 0;
      const e = cp * (c * (f.x - lead.x) + sn * (f.y - lead.y) + lead.slot.x - f.slot.x) + sp * (f.z - lead.z + dz);
      if (Math.abs(e) > Math.abs(worst)) worst = e;
    }
    s.err = worst;
  }

  escortGoal(s, w) {
    const sh = w.escort;
    if (sh.dead || sh.hyper) {
      dropEscort(w);
      return null;
    }
    if (this.time >= w.check) {
      w.check = this.time + 1;
      // A ship still on its way to a distant move goal keeps its squadrons: it is only waiting for its staggered
      // start or has stopped to fight on an attack-move. Letting go then sent the whole wing on to its own spot far
      // ahead of the fleet.
      const o = sh.order,
        underway =
          (o.kind === 'move' || o.kind === 'attackmove') &&
          o.x !== undefined &&
          (sh.x - o.x) ** 2 + (sh.y - o.y) ** 2 > (ESCORT_KEEP + (sh.radius || 0)) ** 2;
      // A ship held still for three checks in a row (a route that failed, turning on the spot, a jam) is no
      // longer taking its escort anywhere: the squadrons go on to the target themselves.
      w.still = sh.going && sh.speed < 1 ? (w.still || 0) + 1 : 0;
      if ((!underway && (!sh.going || w.still >= 3)) || (o.kind === 'attack' && o.reached)) {
        dropEscort(w);
        return null;
      }
      let leader = null;
      for (const q of w.squads)
        if (!q.dead && q.fighters[0] && q.order.wing === w) {
          leader = q;
          break;
        }
      leader ||= s;
      const L = leader.fighters[0],
        place = this.escortOffset(leader, w, sh),
        R = Math.min((L.type.num('Targeting_Max_Attack_Distance', 0) || L.maxRange || 0) / 2, db.constants.num('Space_Guard_Range', 750));
      w.follow = (L.x - sh.x - place.x) ** 2 + (L.y - sh.y - place.y) ** 2 + ((L.z || 0) - (sh.z || 0)) ** 2 < R * R;
      if (!w.follow) {
        const at = (w.at ||= { x: sh.x, y: sh.y });
        if (w.reached) {
          const reach = (L.type.num('Targeting_Max_Attack_Distance', 0) || L.maxRange || 0) + (sh.hitRadius || 0),
            px = sh.x + place.x + Math.cos(sh.heading) * sh.speed,
            py = sh.y + place.y + Math.sin(sh.heading) * sh.speed;
          if ((L.x - px) ** 2 + (L.y - py) ** 2 > reach * reach) {
            at.x = sh.x;
            at.y = sh.y;
            w.reached = false;
          }
        }
      }
    }
    const o = sh.order,
      base = !w.follow
        ? w.at
        : o.kind === 'attack' && sh.slotAt && o.offset
          ? sh.slotAt
          : (o.kind === 'move' || o.kind === 'attackmove') && o.x !== undefined
            ? o
            : sh,
      place = this.escortOffset(s, w, sh),
      at = (s.escortAt ||= { x: 0, y: 0, z: 0 });
    at.x = base.x + place.x;
    at.y = base.y + place.y;
    at.z = base.z ?? sh.z;
    return at;
  }

  // Where a squadron keeps itself beside the ship its wing escorts. A squadron moved together with the ship keeps
  // the place it had next to the ship when the order was given and closes in on its own group-move spot only as
  // the ship nears its spot, the way the ships of the fleet close up, so a fleet's squadrons hold their place in
  // the fleet instead of gathering on one ship. Squadrons without a spot of their own line up beside and behind the ship.
  escortOffset(s, w, sh) {
    const place = (s.escortPlace ||= {
      wing: null,
      ship: null,
      fixed: false,
      x: 0,
      y: 0,
      startX: 0,
      startY: 0,
      endX: 0,
      endY: 0,
      goal: null,
      span: 0
    });
    if (place.wing !== w || place.ship !== sh) {
      const own = s.order,
        theirs = sh.order,
        lead = s.fighters[0];
      place.wing = w;
      place.ship = sh;
      place.fixed = !!lead && own.x !== undefined && (theirs.kind === 'move' || theirs.kind === 'attackmove') && theirs.x !== undefined;
      if (place.fixed) {
        place.startX = lead.x - sh.x;
        place.startY = lead.y - sh.y;
        place.endX = own.x - theirs.x;
        place.endY = own.y - theirs.y;
        place.goal = theirs;
        place.span = Math.hypot(theirs.x - sh.x, theirs.y - sh.y);
      }
    }
    if (place.fixed) {
      const left = place.span > 1 ? Math.hypot(place.goal.x - sh.x, place.goal.y - sh.y) / place.span : 0,
        done = clamp(1 - left, 0, 1);
      place.x = place.startX + (place.endX - place.startX) * done;
      place.y = place.startY + (place.endY - place.startY) * done;
      return place;
    }
    let index = 0,
      count = 0;
    for (const q of w.squads)
      if (!q.dead && q.order.wing === w) {
        if (q === s) index = count;
        count++;
      }
    // (fighters that take orders alone line up closer together, in several rows)
    const perRow = s.single ? SINGLES_PER_ROW : count,
      row = Math.floor(index / perRow),
      inRow = Math.min(perRow, count - row * perRow),
      spacing = s.single ? SINGLES_SPACING : ESCORT_SPACING,
      side = ((index % perRow) - (inRow - 1) / 2) * spacing,
      back = -(sh.radius || 0) * 0.5 - row * spacing,
      cos = Math.cos(sh.heading),
      sin = Math.sin(sh.heading);
    place.x = cos * back - sin * side;
    place.y = sin * back + cos * side;
    return place;
  }

  escortSpeed(s, w, lead) {
    const group = wingSpeed(w, this.time);
    if (!w.follow) return group;
    const sh = w.escort,
      place = this.escortOffset(s, w, sh),
      v = sh.cruise || sh.maxSpeed || 0,
      ahead = (lead.x - sh.x - place.x) * Math.cos(sh.heading) + (lead.y - sh.y - place.y) * Math.sin(sh.heading);
    return Math.min(group, v * clamp(1 - ahead / ESCORT_EASE, 0.5, 2));
  }

  idleCell(s, p) {
    const C = IDLE_CELL,
      mn = this.map.playMin,
      mx = this.map.playMax,
      ox = mn[0],
      oy = mn[1];
    const cols = Math.max(1, Math.floor((mx[0] - ox) / C)),
      rows = Math.max(1, Math.floor((mx[1] - oy) / C));
    const cx = (c, r) => ox + c * C + C / 2 + (r & 1 ? C / 2 : 0),
      cy = r => oy + r * C + C / 2;
    const taken = new Set();
    for (const q of this.squads) {
      if (q === s || q.dead || q.mode !== 'idle' || !q.about || !q.about.cell) continue;
      const r = Math.round((q.about.y - oy - C / 2) / C);
      taken.add(r * cols + Math.round((q.about.x - ox - C / 2 - (r & 1 ? C / 2 : 0)) / C));
    }
    const r0 = Math.floor((p.y - oy) / C),
      row = clamp(r0, 0, rows - 1);
    const col = clamp(Math.floor((Math.max(p.x - (r0 & 1 ? C / 2 : 0), ox) - ox) / C), 0, cols - 1);
    if (!taken.has(row * cols + col)) return { x: cx(col, row), y: cy(row), cell: true };
    let looked = 0;
    for (let d = 1; ; d++) {
      const ra = Math.max(0, row - d),
        rb = Math.min(rows - 1, row + d),
        ca = Math.max(0, col - d),
        cb = Math.min(cols - 1, col + d);
      let best = null,
        bd = Infinity;
      for (let r = ra; r <= rb; r++) {
        for (let c = ca; c <= cb; c++) {
          if (c !== ca && r !== ra && r !== rb && !(c === col && r === row)) c = cb;
          if (!taken.has(r * cols + c)) {
            const x = cx(c, r),
              y = cy(r),
              e = (x - p.x) ** 2 + (y - p.y) ** 2;
            if (e < bd) {
              bd = e;
              best = { x, y, cell: true };
            }
          }
          if (++looked >= 64) return { x: p.x, y: p.y, cell: false };
        }
      }
      if (best) return best;
    }
  }

  centerSquad(s) {
    let x = 0,
      y = 0;
    for (const f of s.fighters) {
      x += f.x;
      y += f.y;
    }
    if (s.fighters.length) {
      s.x = x / s.fighters.length;
      s.y = y / s.fighters.length;
    }
  }

  posOf(e) {
    return e.isSquad ? e.fighters[0] || e : e;
  }

  guardSpot(u, ord) {
    const t = ord.target;
    u.guardFollow = null;
    if (!t) return ord;
    const p = this.posOf(t),
      lead = u.isSquad ? u.fighters[0] || u : u;
    const R = Math.min(
      (lead.type.num('Targeting_Max_Attack_Distance', 0) || lead.maxRange || 800) / 2,
      db.constants.num('Space_Guard_Range', 750)
    );
    const o = t.order;
    if (o && (o.kind === 'move' || o.kind === 'attackmove') && o.x !== undefined && dist2(lead, p) <= R * R) {
      u.guardFollow = t;
      return { x: o.x, y: o.y };
    }
    if (!u.guardAt || u.guardOf !== t || dist2(u.guardAt, p) > R * R) {
      u.guardAt = { x: p.x, y: p.y };
      u.guardOf = t;
    }
    return u.guardAt;
  }

  flight(u) {
    const t = u.type;
    return (
      t._fly ||
      (t._fly = {
        lift: t.num('Max_Lift', 0) * LOGIC_FPS * DEG * spaceSpeedFactor(),
        roll: (t.num('Max_Rate_Of_Roll', 0) || 5) * LOGIC_FPS * DEG * spaceSpeedFactor(),
        thrust: t.num('Max_Thrust', 0) * LOGIC_FPS * LOGIC_FPS,
        bank: t.num('Bank_Turn_Angle', 0) * DEG,
        strafe: t.num('Strafe_Distance', 0),
        follow: t.num('Minimum_Follow_Distance', 0)
      })
    );
  }

  dogfight(u, s, t, lead, top, low, st) {
    const out = (st.dog ||= { x: 0, y: 0, z: 0, v: 0 }),
      key = t.dogKey;
    if (key < 0) {
      if (u !== lead) return null;
      this.dogRemove(s);
      const T = this.posOf(t);
      s.dogKey = this.dogChoose(T.x, T.y);
      out.x = T.x;
      out.y = T.y;
      out.z = T.z;
      out.v = top;
      return out;
    }
    const c = this.dogCentre(key, _dc);
    if ((u.x - c.x) ** 2 + (u.y - c.y) ** 2 <= DOG_NEAR) {
      this.dogJoin(s, key);
      this.dogAnswer(t, s);
      let p = st.partner;
      if (p && p.dead) p = st.partner = null;
      const rr = u.attackRange * u.attackRange;
      if (p && this.time < (st.lock || 0)) {
        if (this.inCone(u, p.x, p.y, p.z, PAIR_CONE, PAIR_CONE, rr)) return this.tail(u, p, low, out);
        out.x = p.x;
        out.y = p.y;
        out.z = p.z;
        out.v = top;
        return out;
      }
      if (this.time >= (st.lock || 0)) {
        const l = this.dogGrid().cells.get(key);
        if (l)
          for (const e of l) {
            if (e.dead || e.player.team === s.player.team) continue;
            for (const o of e.fighters) {
              if (o.dead || this.time < (o.fstate.lock || 0) || !this.inCone(u, o.x, o.y, o.z, PAIR_CONE, PAIR_CONE, rr)) continue;
              st.partner = o;
              st.lock = this.time + PAIR_TIME;
              o.fstate.partner = null;
              o.fstate.lock = this.time + PAIR_TIME;
              return this.tail(u, o, low, out);
            }
          }
      }
    } else this.dogJoin(s, key);
    if (u !== lead) return null;
    out.x = c.x;
    out.y = c.y;
    out.z = NaN;
    out.v = top;
    return out;
  }

  tail(u, o, low, out) {
    const mf = this.flight(u).follow;
    out.x = o.x;
    out.y = o.y;
    out.z = o.z;
    if (this.smoothTail) {
      // Battlefront mode: chase where the partner will be, and let the chase point drift rather than jump, so a
      // weaving target does not set the whole furball twitching.
      const d = Math.hypot(o.x - u.x, o.y - u.y, o.z - u.z),
        t = Math.min(1.2, d / Math.max(60, u.speed || 60)),
        c = Math.cos(o.heading || 0),
        s = Math.sin(o.heading || 0),
        p = Math.cos(o.pitch || 0),
        sp = o.speed || 0;
      out.x += c * p * sp * t;
      out.y += s * p * sp * t;
      out.z += Math.sin(o.pitch || 0) * sp * t;
      const st = u.fstate,
        g = st.tg || (st.tg = { x: out.x, y: out.y, z: out.z, o });
      if (g.o !== o) {
        g.o = o;
        g.x = out.x;
        g.y = out.y;
        g.z = out.z;
      }
      const k = Math.min(1, (3 / LOGIC_FPS) * this.smoothTail);
      g.x += (out.x - g.x) * k;
      g.y += (out.y - g.y) * k;
      g.z += (out.z - g.z) * k;
      out.x = g.x;
      out.y = g.y;
      out.z = g.z;
    }
    out.v = (o.x - u.x) ** 2 + (o.y - u.y) ** 2 + (o.z - u.z) ** 2 < mf * mf ? low : o.speed;
    return out;
  }

  updateFighter(u, dt) {
    if (u.pilot) return u.pilot.fighterStep(u, dt);
    const s = u.squad,
      st = u.fstate,
      F = this.flight(u);
    const lead = s ? s.fighters[0] : u,
      mode = s ? s.mode || 'idle' : 'idle',
      own = u.bonus.speed * u.mods.speed * this.pursuit(u);
    const top = (s && mode === 'move' ? s.speed : u.maxSpeed) * own,
      low = u.minSpeed * own;
    const tgt = mode === 'combat' && s.target && !s.target.dead ? s.target : null;
    let gx = 0,
      gy = 0,
      gz = NaN,
      want = top,
      k = 1,
      form = lead !== u,
      guide = null, // the craft it follows
      fireAt = null;
    if (tgt && s.approach) {
      form = false;
      gx = s.aim.x;
      gy = s.aim.y;
      gz = s.aim.z;
      fireAt = tgt;
    } else if (tgt && tgt.isSquad) {
      fireAt = tgt;
      const d = this.dogfight(u, s, tgt, lead, top, low, st);
      if (d) {
        form = false;
        gx = d.x;
        gy = d.y;
        gz = d.z;
        want = d.v;
      }
    } else if (tgt) {
      fireAt = tgt;
      const aim = s.aim;
      gz = aim.z + (lead !== u && s.stacked && u.slot ? u.slot.z - lead.slot.z : 0);
      if (!form) {
        if (s.runIn) {
          gx = aim.x;
          gy = aim.y;
        } else {
          const a = u.speed / Math.max(0.1, u.turnRate);
          gx = u.x + Math.cos(u.heading) * a;
          gy = u.y + Math.sin(u.heading) * a;
        }
      }
    } else if (mode === 'move' && !form) {
      want = (s.cruise !== undefined && s.cruise < top ? s.cruise : top) * (s.order.pace ?? 1);
      if (s.routed && s.route) {
        const r = s.route,
          lat = this.sideError(u, r);
        if (lat) want = this.sideCruise(u, lat, want, top);
        const R = Math.max(want, u.speed) / Math.max(0.1, u.turnRate);
        gx = u.x + r.dx * R - lat * r.dy;
        gy = u.y + r.dy * R + lat * r.dx;
      } else {
        gx = s.goal.x;
        gy = s.goal.y;
      }
    } else if (mode === 'idle' && !form) {
      const c = s ? s.about || u : u,
        d = Math.hypot(u.x - c.x, u.y - c.y);
      if (d < 10) {
        gx = u.x + Math.cos(u.heading) * 50;
        gy = u.y + Math.sin(u.heading) * 50;
      } else {
        gx = c.x;
        gy = c.y;
      }
      want = top;
    }
    if (mode === 'idle' && s && !tgt && stopsWhenIdle(u)) {
      // A ship that flies like a fighter but has no minimum speed (Min_Speed 0, as some mods give corvettes and
      // carriers) brakes and holds where it is when idle, as in the original game, instead of circling a spot.
      form = false;
      const ahead = Math.max(50, u.speed / Math.max(0.1, u.turnRate));
      gx = u.x + Math.cos(u.heading) * ahead;
      gy = u.y + Math.sin(u.heading) * ahead;
      want = 0;
      if (lead !== u) {
        const slotX = lead.x + Math.cos(lead.heading) * (u.slot.x - lead.slot.x) - Math.sin(lead.heading) * (u.slot.y - lead.slot.y),
          slotY = lead.y + Math.sin(lead.heading) * (u.slot.x - lead.slot.x) + Math.cos(lead.heading) * (u.slot.y - lead.slot.y),
          distance = Math.hypot(slotX - u.x, slotY - u.y);
        if (distance > IDLE_SLOT_REACHED) {
          gx = slotX;
          gy = slotY;
          want = Math.min(top, Math.sqrt(2 * (F.thrust || u.accel) * distance));
        }
      }
    } else if (mode === 'idle' && s && !tgt) {
      const c = s.about || lead,
        m = Math.max(1, Math.hypot(lead.x - c.x, lead.y - c.y));
      if (lead !== u) {
        form = false;
        const ch = Math.cos(lead.heading),
          sh = Math.sin(lead.heading),
          ox = u.slot.x - lead.slot.x,
          oy = u.slot.y - lead.slot.y,
          ahead = ((lead.speed * Math.cos(lead.pitch || 0)) / LOGIC_FPS) * 40;
        gx = lead.x + ch * ahead + 0.75 * (ch * ox - sh * oy);
        gy = lead.y + sh * ahead + 0.75 * (sh * ox + ch * oy);
      }
      // Idle squadrons circle their spot at their minimum speed on the tightest circle they can turn (ours: they
      // used to drift at half a unit a frame and looked parked in space).
      const orbit = low > 0 ? Math.max(60, (1.2 * low) / Math.max(0.1, u.turnRate)) : 60;
      if (m < orbit + 30) {
        form = false;
        let dx = u.x - c.x,
          dy = u.y - c.y;
        if (!dx && !dy) dx = 1;
        const nd = Math.hypot(dx, dy);
        if (lead === u) {
          const a = Math.max(10 / nd, 0.5),
            ux = dx / nd,
            uy = dy / nd;
          gx = c.x + orbit * (Math.cos(a) * ux - Math.sin(a) * uy);
          gy = c.y + orbit * (Math.sin(a) * ux + Math.cos(a) * uy);
        }
        want = low > 0 ? low : (nd / m) * 0.5 * LOGIC_FPS;
      } else if (lead !== u) want = low > 0 ? low : top;
      else {
        gx = c.x;
        gy = c.y;
        want = low > 0 ? low : top;
      }
    }
    if (form) {
      const ch = Math.cos(lead.heading),
        sh = Math.sin(lead.heading),
        ox = u.slot.x - lead.slot.x,
        oy = u.slot.y - lead.slot.y;
      guide = lead;
      const v = s.travel ?? top,
        vm = this.matchSpeed(u, s, lead, v, v * 0.5, v * 1.5, F);
      want = vm;
      if (vm > top && top > 0) k = vm / top;
      const px = lead.x + ch * ox - sh * oy,
        py = lead.y + sh * ox + ch * oy,
        ahead = Math.max(vm, u.speed) / Math.max(0.1, u.turnRate);
      gx = px + ch * ahead;
      gy = py + sh * ahead;
    } else if (s && lead === u) {
      // Its wing flies up to half faster than this to keep up. A leader on the tail of an enemy takes over that craft's
      // speed, so without the limit two squadrons on each other's tails drove one another to many times their speed.
      s.travel = Math.min(want, top);
    }
    const D = s ? s.direct : u.direct;
    if (D) {
      const pace = D.throttle > 0 ? top : D.throttle < 0 ? low : (top + low) / 2,
        h = lead.heading - clamp(D.turn, -1, 1) * 1.2;
      if (!form) {
        gx = u.x + Math.cos(h) * 400;
        gy = u.y + Math.sin(h) * 400;
        want = pace;
      } else {
        const ch = Math.cos(lead.heading),
          sh = Math.sin(lead.heading),
          ox = u.slot.x - lead.slot.x,
          oy = u.slot.y - lead.slot.y;
        const px = lead.x + ch * ox - sh * oy,
          py = lead.y + sh * ox + ch * oy,
          behind = (px - u.x) * ch + (py - u.y) * sh;
        gx = px + Math.cos(h) * 400;
        gy = py + Math.sin(h) * 400;
        want = pace * (1 + 0.5 * clamp(behind / 60, -1, 1));
      }
      fireAt = D.firing && D.target && !D.target.dead ? D.target : null;
    } else if (!fireAt && s && s.fireTarget && !s.fireTarget.dead) {
      if (s.mode !== 'idle' || s.order.kind !== 'idle' || (u.fireIdle ??= u.type.bool('Can_Fighter_Fire_When_Idle'))) fireAt = s.fireTarget;
    }
    if (s && s.pilot && lead !== u) {
      const P = s.pilot.wing(u, lead, top, low);
      gx = P.x;
      gy = P.y;
      gz = P.z;
      want = P.v;
      k = P.k;
      guide = lead;
      fireAt = P.fire;
    } else if (s && s.wingLead && this.flightWing && !tgt) {
      const P = this.flightWing(u, s, top, low);
      if (P) {
        gx = P.x;
        gy = P.y;
        gz = P.z;
        want = P.v;
        k = P.k;
        guide = s.wingLead.fighters[0];
        if (P.fire) fireAt = P.fire;
      }
    }
    // Fighters never fly slower than their minimum speed (ours): escorting a slow ship or closing on a target they
    // weave and make passes instead of hanging still.
    if (low > 0 && want < low) want = low;
    st.mode = tgt ? 'attack' : 'form';
    const gzDefault = Number.isNaN(gz)
      ? u.squad?.flightHeight ?? (u.type.num('Layer_Z_Adjust', 0) + 35 + (u.squad?.stacked && u.slot ? u.slot.z : (u.id * 37) % 50))
      : gz;
    let wantIfHit = NaN;
    if (low > 0) {
      const o = s && s.order;
      wantIfHit = o && o.kind === 'guard' && o.target ? Math.min(low, top * 0.5) : low;
    }
    let isSteered = false,
      lowRoom = 0, // how near the ground its pilot wants to fly, in a battle over land
      isOnWay = false; // and whether it follows a way of that land
    // Battlefront mode hooks: a detour around a hangar wins over the evade jink; the obstacle probe in the move
    // step still overrides both.
    const around = this.detour ? this.detour(u, gx, gy, gz !== gz ? gzDefault : gz) : null;
    if (around) {
      gx = around.x;
      gy = around.y;
      gz = around.z;
    } else if (this.evade) {
      const E = this.evade(u, top);
      if (E) {
        gx = E.x;
        gy = E.y;
        gz = E.z;
        want = E.v;
        if (E.k) k = E.k;
        if (E.fire) fireAt = E.fire;
        isSteered = true;
        lowRoom = E.low || 0;
        isOnWay = !!E.isOnWay;
      }
    }
    if (this.controlRules?.values.Cruise_Speed > 1 || st.cruise) {
      want = cruisePilot(
        this,
        u,
        {
          x: gx,
          y: gy,
          leader: isSteered ? null : guide,
          isOwnWay: isSteered,
          canCruise: !around,
          isLow: lowRoom > 0 || isOnWay,
          speed: want,
          top
        },
        dt
      );
      // (those behind it fly by this)
      if (s && lead === u && cruisingOf(u)) s.travel = want;
    }
    st.fireAt = fireAt;
    let loops = !(mode === 'idle' && !tgt),
      leastZ = NaN;
    if (this.ground) {
      const way = (this.groundFlight ||= new GroundFlight(this)).guide(u, gx, gy, gz !== gz ? gzDefault : gz, lowRoom, isOnWay, want, k);
      gx = way.x;
      gy = way.y;
      gz = way.z;
      leastZ = way.least;
      want = way.speed;
      k = way.turn;
      loops &&= way.canLoop && !st.leaving;
    }
    this.fighterMoves.request(u, gx, gy, gz, gzDefault, want, wantIfHit, k, loops, lead === u, leastZ);
  }

  // Every fighter that decided where to go this step moves together (on the job threads when there are any),
  // then fires in unit order from where it ended up.
  moveFighters(dt) {
    const from = performance.now();
    this.fighterDecisions.run(dt);
    const moveFrom = performance.now();
    this.stepTimes.decide += moveFrom - from;
    for (const u of this.units) if (u.isFighter && !u.dead && !u.hyper && u.l1x !== undefined) shiftHistory(u);
    const moved = this.fighterMoves.run(dt);
    const fireFrom = performance.now();
    if (this.keepOut) for (const u of moved) if (!u.dead && !u.suspended) this.keepOut(u, dt);
    for (const u of moved) if (!u.dead && !u.suspended && u.player.id >= 0) this.fireFighterWeapons(u, dt);
    this.stepTimes.move += fireFrom - moveFrom;
    this.stepTimes.fire += performance.now() - fireFrom;
  }

  fireFighterWeapons(fighter, elapsed) {
    const state = fighter.fstate;
    const target = state.fireAt;
    state.fireAt = null;
    if (fighter.cloaked || fighter.holdFire) return;
    // A fighter can carry a separate launcher or ion guns alongside its own weapon.
    if (fighter.hardpoints.length) this.updateFighterHardpoints(fighter, elapsed, target);
    if (fighter.launcher) this.fireFighterWeapon(fighter, fighter.launcher, elapsed, target);
    if (fighter.weapon) this.fireFighterWeapon(fighter, fighter.weapon, elapsed, target);
  }

  fireFighterWeapon(fighter, weapon, elapsed, target) {
    const state = fighter.fstate;
    if (weapon.pulsesLeft > 0) {
      weapon.pulseTimer -= elapsed;
      if (weapon.pulseTimer > 0) return;
      if (!target || target.dead || (target.isSquad && !target.fighters.length)) {
        weapon.pulsesLeft = 0;
        return;
      }
      if (this.canShoot(fighter, weapon) && this.fireFighter(fighter, weapon, target, false)) this.pulseDone(fighter, weapon);
      return;
    }
    weapon.cooldown -= elapsed;
    if (weapon.cooldown > 0 || !target || target.dead || state.mode === 'break') return;
    const nearest = target.isSquad ? this.nearestOf(target, fighter) : target;
    if (!nearest) return;
    const reach = this.reachOf(fighter, weapon, nearest) + nearest.hitRadius;
    if (!nearest.free && dist2(fighter, nearest) > reach * reach) return;
    if (!this.canShoot(fighter, weapon) || this.isHiddenFrom(fighter, nearest, weapon) || this.holdShot?.(fighter, weapon, nearest)) return;
    weapon.pulsesLeft = weapon.pulses;
    if (this.fireFighter(fighter, weapon, target, true)) {
      if (weapon !== fighter.launcher) for (let bolt = 1; bolt < fighter.linked && !nearest.dead; bolt++) this.fireFighter(fighter, weapon, target, false);
      this.pulseDone(fighter, weapon);
    } else weapon.pulsesLeft = 0;
  }

  // Whether the land below a battle is between a craft and its target, so that a shot would only hit that, or a missile
  // of this weapon would find no lock.
  isHiddenFrom(fighter, target, weapon = null) {
    if (!this.ground) return false;
    const { x, y, z } = fighter;
    if (isBehindGround(this.ground, target, rangedTargetHeight(target) || 0, x, y, z || 0)) return true;
    return !!weapon && isMissileGun(weapon) && isLockCut(this, fighter, weapon, target);
  }

  pulseDone(u, w) {
    w.pulsesLeft--;
    if (w.pulsesLeft > 0) w.pulseTimer = w.pulseDelay;
    else w.cooldown = ((w.recharge + Math.floor(simRandom() * (w.isSteady ? 2 : 11)) / LOGIC_FPS) * u.mods.weaponDelay * this.paceOf(u, w)) / u.bonus.fireRate;
  }

  // From how far off the hull of a target a craft fires a gun or launcher, and how far the shot flies: computer pilots may
  // fire missiles from farther than their launcher reaches. At a big ship that counts from the part they go for.
  reachOf(fighter, weapon, target) {
    const farther = fighter.fstate?.missileReach;
    if (!(farther > weapon.range) || !isMissileGun(weapon)) return weapon.range;
    const { squad } = fighter,
      part = target && !target.isFighter && squad?.target === target ? squad.aim : null;
    return part ? Math.max(farther, farther + Math.sqrt(dist2(target, fighter)) - Math.sqrt(dist2(part, fighter)) - target.hitRadius) : farther;
  }

  flightRange(fighter, weapon, target) {
    const reach = this.reachOf(fighter, weapon, target);
    return reach > weapon.range ? reach * MISSILE_FLIES_ON : weapon.range;
  }

  // How much longer a computer pilot waits between two shots than its craft has to.
  paceOf(fighter, weapon) {
    const state = fighter.fstate;
    return state ? (isMissileGun(weapon) ? state.missileDelay : state.fireDelay) : 1;
  }

  fireConeOf(u) {
    return (u.fireCone ||= {
      yaw: u.type.num('Turret_Rotate_Extent_Degrees', 360) * DEG,
      pitch: u.type.bool('Turret_XY_Only') ? Infinity : u.type.num('Turret_Elevate_Extent_Degrees', 180) * DEG
    });
  }

  canFire(fighter, target) {
    const weapon = fighter.weapon;
    if (target.cloaked && target.player !== fighter.player) return false;
    if ((weapon.forward ??= fighter.type.bool('Fires_Forward'))) return true;
    const speed = boltSpeed(this.controlRules?.values, fighter, weapon.proj);
    if (!(speed > 0)) return false;
    const lead = leadOf(_p3, fighter.x, fighter.y, fighter.z, target, target.x, target.y, rangedTargetHeight(target) || 0, speed);
    if (!lead || (!lead.x && !lead.y && !lead.z)) return false;
    const cone = this.fireConeOf(fighter);
    return this.inConeFrom(fighter, fighter.x, fighter.y, fighter.z, lead.x, lead.y, lead.z, cone.yaw, cone.pitch, Infinity);
  }

  updateFighterHardpoints(fighter, elapsed, target) {
    const abilities = (fighter.squad || fighter).abilities;
    for (const hardpoint of fighter.hardpoints) {
      if (!hardpoint.isWeapon || !hardpoint.alive || !modeAllows(hardpoint.modes, abilities)) continue;
      if (hardpoint.pulsesLeft > 0) {
        hardpoint.pulseTimer -= elapsed;
        if (hardpoint.pulseTimer > 0) continue;
      } else {
        hardpoint.cooldown -= elapsed;
        if (hardpoint.cooldown > 0 || fighter.fstate.mode === 'break') continue;
      }
      if (target?.isSquad) target = this.nearestOf(target, fighter);
      if (!target || target.dead || !this.canBear(fighter, hardpoint, target, this.reachOf(fighter, hardpoint, target))) continue;
      if (!hardpoint.pulsesLeft && (this.isHiddenFrom(fighter, target, hardpoint) || this.holdShot?.(fighter, hardpoint, target))) continue;
      hardpoint.target = target;
      hardpoint.targetHp = fighter.squad?.target === target && fighter.squad.aimHp?.alive ? fighter.squad.aimHp : null;
      // Check the predicted impact point against the firing bone on every pulse.
      if (!this.fireHardpoint(fighter, hardpoint, true)) continue;
      if (!hardpoint.pulsesLeft) hardpoint.pulsesLeft = hardpoint.pulses;
      if (--hardpoint.pulsesLeft > 0) hardpoint.pulseTimer = hardpoint.pulseDelay * modeDelay(hardpoint, abilities);
      else {
        const recharge = rand(hardpoint.rechargeMin, hardpoint.rechargeMax);
        hardpoint.cooldown = (recharge * fighter.mods.weaponDelay * rechargeDelay(hardpoint, abilities) * this.paceOf(fighter, hardpoint)) / fighter.bonus.fireRate;
      }
    }
  }

  fireFighter(fighter, weapon, target, first) {
    const projectile = weapon.proj;
    const muzzle = nextMuzzle(fighter, weapon);
    const { x, y, z } = placeOnUnit(fighter, muzzle.x, muzzle.y, muzzle.z, _firePoint);
    if (target.isSquad) {
      target = this.nearestOf(target, _firePoint);
      if (!target) return false;
    }
    const squadron = fighter.squad;
    const hardpoint = squadron?.target === target && squadron.aimHp?.alive ? squadron.aimHp : null;
    const options = weaponShotOptions(weapon, muzzle);
    if (fighter.fstate?.missileReach > weapon.range) options.range = Math.max(options.range, this.flightRange(fighter, weapon, target));
    if ((weapon.forward ??= fighter.type.bool('Fires_Forward'))) options.forward = fighter.heading;
    else options.cone = this.fireConeOf(fighter);
    if (!this.launch(projectile, fighter, target, hardpoint, x, y, z, weapon.damageType, weapon.inaccuracy, options)) return false;
    this.spendShot(fighter, weapon);
    if (first && this.viewerSees(fighter)) this.hearWeapon(fighter, weapon, x, y, z);
    return true;
  }
}
