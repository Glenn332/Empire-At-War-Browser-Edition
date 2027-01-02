import * as THREE from 'three';
import { SPREAD, RETICLE, CFG_KEY, loadCfg, updateSpread, scatterShot } from './infantryaim.js';
import { lockMouse } from '../rawmouse.js';
import { gamePad } from '../padview.js';
import { BUTTON, isPadMoved, padKey, padText } from '../padlayouts.js';
import { db, spawnList } from '../gamedata.js';
import { heightAt } from './terrain.js';
import { StructureShape } from './structureshape.js';
import { buildsFor, costOf, inCategory, isUpgrade, missingFor, isHeroCompany, animReady, animClip, turretWalker, airborne } from './land.js';
import { AnimState } from '../ala.js';
import { setParticleDepth } from '../particles.js';
import { PostFX } from './post.js';
import { lensMaterial } from './lens.js';
import { lighting, boltLights } from '../model.js';
import { gfx } from '../gfx.js';
import { surfaceAt, SURFACES } from './landsurface.js';
import { activeLoadScreen } from './loadscreen.js';
import { iconUrl } from '../icons.js';
import { simRandom } from './simrandom.js';
import { settlePose } from './posecache.js';
import { MOD } from './combatmods.js';
import { GroundTactics } from './groundtactics.js';
import { categoryOf, CAT } from './projflight.js';
import { weaponFireSound } from './weaponswap.js';
import { pressed, held, keysOf, keyName } from './keybinds.js';
import { canGarrison, putInside, ungarrison } from './landbase.js';
import { MOST_POINTS, controlRulesOf } from './controlrules.js';
import { Overlord } from './overlord.js';
import { PlanetaryDeploy } from './planetarydeploy.js';
import { ShuttleWaves } from './shuttle.js';
import { isSpawner, sideTech } from './landgarrison.js';
import { eawSkin } from './eawskin.js';
import { TERRAIN } from './landtables.js';
import { thiefOut } from './landabilities.js';
import { SoldierRig, ROLL_TIME, rollTravel } from './soldierrig.js';
import { Ragdolls, RAG } from './ragdoll.js';
import { DigMesh, craterFor } from './terraindig.js';
import { SkyWar } from './skywar.js';
import { battlefrontResolveAllowed, resolveLandSkirmish, refusalText } from './battlefrontresolve.js';
import { LaserBatch } from './laser.js';
import { groundKind } from './landdecals.js';
import { Wrecks, WRECK } from './landwreck.js';
import { poseOf } from './skybattle.js';
import { defendingForces } from './campaignland.js';
import { OrbitLink, orbitalWanted, orbitalPlayable } from './orbitlink.js';
import { NO_RULES } from './forcerules.js';
import { NO_SCREENS } from './controlscreens.js';
import { modesWith } from './gamemodes.js';
import { ownLine, ownText } from '../ownlabels.js';
import { releaseCanvas } from '../canvasrelease.js';

// a seeded random source (the same numbers for the same seed on every screen)
function seededRandom(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Company spawners and other unselectable script objects, by type: never soldiers.
const DUMMY_TYPES = new WeakMap();
// A soldier on foot: infantry, or anything that walks as infantry (droids some mods give only a Droid category).
const POPUP_TIME = 1100; // milliseconds the points for a kill stay
const soldier = u => !!u && (u.kind === 'INFANTRY' || (!!u.foot && !u.structure && !u.flies));
// A type that fights on foot: walks as infantry and is not a turret walker (a crewed AT-PT or AT-MP).
const walksFoot = t => !!t && /infantry/i.test(t.str('MovementClass')) && !turretWalker(t);
// A type the player drives from the seat: it moves, does not walk as infantry and is no building.
const drivable = t => !!t && !!t.str('MovementClass') && !walksFoot(t) && !inCategory(t, 'STRUCTURE') && t.tag !== 'GroundStructure';
// What a type fights with: a weapon of its own or a hardpoint that fires (many mod heroes carry their lightsaber or
// blaster on a hardpoint and list no Projectile_Types). `carried`: a weapon a soldier on foot aims itself, so not a
// turning turret (a walker hero with turret guns cannot be played on foot).
const ARMED_TYPES = new WeakMap();
const armed = (t, carried = false) => {
  if (!t) return false;
  let v = ARMED_TYPES.get(t);
  if (v === undefined) {
    v = { any: !!t.str('Projectile_Types'), carried: !!t.str('Projectile_Types') };
    for (const name of t.list('HardPoints')) {
      const hardpoint = db.hardpoint(name);
      if (!hardpoint || !db.type(hardpoint.str('Fire_Projectile_Type'))) continue;
      v.any = true;
      if (!hardpoint.bool('Is_Turret')) v.carried = true;
    }
    ARMED_TYPES.set(t, v);
  }
  return carried ? v.carried : v.any;
};
const REACH = 1600,
  STRAY = 500,
  SENS = 0.0022,
  JUMP = 70,
  GRAVITY = 190,
  DEATH_CAM = 3,
  CREW_REACH = 500,
  FOV = 70,
  ZOOM_FOV = 32,
  MOD_KEY = 917001,
  RANGE_UP = { INFANTRY: 1.5, VEHICLE: 1, AIR: 0.5 },
  VISION = 1.4,
  // Bots with a melee weapon (whose reach is no vision at all) look for foes within `seek`, charge them, and
  // re-aim the charge every `repath` s, without side-hops or cover on the way in.
  BOT_MELEE = { seek: 300, repath: 1 },
  // A team out of reinforcements fights on with what it has standing, but for at most `limit` s: then it is beaten
  // (with both teams out, the one with fewer standing, or on a tie the one out first). Meanwhile every bot hunts
  // the nearest foe instead of going for posts, so the last stand is fought, not waited out at the two bases.
  LAST_STAND = { limit: 90 },
  // A bot off on its own picks the post to take by distance, `held` times as far for one the enemy holds (a free
  // post first), and `crowd` further for each teammate already there or on the way (within `near`), so a side
  // spreads over the posts instead of all running at the nearest, often the enemy's stronghold.
  OBJECTIVE = { held: 1.35, crowd: 60, near: 250 },
  IDLE_GO = 1.5,
  PATROL_TIME = 40, // how long a team guards one post before it walks to the next (s), see patrolGoal
  BOT_TICK = 0.25,
  LIGHT_HIT = 14,
  AIR = { slow: 0.35, cruise: 0.7, accel: 0.8, floor: 12, ceil: 380, climb: 0.9, lift: 0.6, roll: 0.9, look: 60 },
  // setting a craft down (see touchDown): braking (times the fliers' acceleration), sinking (units/s, at least, and
  // the share of the height left per second), and the speed it counts as stopped under
  TOUCH = { brake: 1.6, sink: 40, ease: 1.2, still: 4 },
  RADAR = { size: 170, range: 900 },
  HOME = { reach: 420, out: 70, tries: 12 },
  HEAT = { delay: 0.3, unlock: 0.25, minShots: 6 },
  GRENADE_ROUNDS = 4,
  CELL_SWAP = { time: 1.3, min: 0.35 },
  // Soldiers near the camera get the full-body rig too: within range, up to max of them, picked a few times a second.
  // hipSpeed: how fast (units/s) a bot must move before its hips turn into the move; hipRate: how fast they turn
  BOT_RIG = { range: 320, keep: 1.2, max: 18, pick: 0.3, fits: 4, ready: 1.5, hipSpeed: 6, hipRate: 8, hipEvery: 0.15 },
  REGEN = { reach: 1.25, tick: 0.5 },
  KICK = { heat: 0.012, ammo: 0.05, yaw: 0.35, recover: 7 },
  BOB = { walk: 0.012, run: 0.02, rate: 0.055 },
  // With the full-body rig the dodge is a dive roll: roll seconds, distance in seconds of the soldier's speed.
  DODGE = { speed: 2.6, time: 0.32, roll: ROLL_TIME, dist: 0.85 },
  SPRINT_FOV = 8,
  MARKERS = { fade: 140, names: 220, maxFeed: 5, feedLife: 6, feedNear: 700 },
  COMPASS = { w: 460, h: 30, span: Math.PI * 0.9, font: '600 13px Bahnschrift,"Segoe UI",sans-serif', small: '600 11px Bahnschrift,"Segoe UI",sans-serif' },
  INTRO = { ms: 7000 },
  PAD_TOPS = { cell: 10, kinds: /(Build|Outpost|Mineral_Processor)_Pad/i, inset: 3, maxUp: 24 },
  INCOME_PER_MIN = 2000,
  BOT_RESPAWN = { delay: 10, perTick: 3 },
  // Both sides field specialists (any foot class well above the side's basic trooper in cost) at the same
  // rate, and vehicles by tier at the same odds: light, medium and heavy by cost per unit.
  ALLY_TAGS = { range: 700, size: 4.5, min: 2.2 },
  RECOIL = 0.09,
  FP_TILT = { min: -0.1, max: 0.45 },
  FIX = { yaw: 0.9, pitch: 0.8 },
  FP_MUZZLE_Y = -0.42,
  SOUND_FALLOFF = 2,
  DUMMY = { wait: 15 },
  // another player's soldier or vehicle on the host: played back behind the sender's clock (mapped to the host's by
  // the quickest arrival, allowed to drift `drift` per second) by `delay`, or by the gap between that player's samples
  // plus how late they come (up to `most`; what was heard fades by `forget` a second), and carried on along its last
  // velocity for at most `ahead` seconds when the next sample is late all the same
  // The playback time never runs backwards: it runs between `slow` and `fast` of real time to follow a changing delay,
  // and only jumps when it is more than `jump` seconds off.
  REMOTE = { delay: 0.1, most: 0.25, margin: 0.03, forget: 0.5, keep: 10, fire: 0.04, reach: 45, drift: 0.05, ahead: 0.2, slow: 0.75, fast: 1.25, jump: 0.5 },
  // how far another player's page may move its own soldier or vehicle between two reports, against that unit's
  // speed: sprinting, dodging and a late report go well past it; further than this is cut short
  REMOTE_MOVE = { least: 40, speed: 4, slack: 0.5, base: 30 },
  IDLE_GUN = { firing: false, target: null },
  LAG = { reach: 60 },
  PLAYER_TAG = { reach: 2400, foeReach: 700, font: 15, edge: 40, showDist: 120 },
  CONQUEST = { mult: 2, crewMax: 30 },
  GUN_POSE = { face: 0.3, hold: 1.2 },
  SLOT_ROUTE = { every: 1.5 },
  // A crew claim that gets no closer than this (units) in this long (seconds) is given up.
  CREW_STALL = { gain: 10, after: 8 },
  // Soldiers with no headway toward their slot for this long look for a walkable way round (units).
  STUCK = { after: 1.5, near: 10, step: 8, reach: 56 },
  // How far a soldier walled into ground with no route out may hop to free itself (units).
  TRAP = { step: 10, reach: 80 },
  BAY_LIGHT = { tilt: -0.45, side: 0.2 },
  ROCK = { cell: 8, minH: 12, minW: 20, steps: 4, maxSteps: 160, climb: 7, wall: 10, foot: 6, steep: 0.6, headroom: 22, closeHits: 1, keep: 1 },
  CATCHUP = { delay: 4 },
  SHORT = { range: 80 },
  // soldiers up to this many times the price of the cheapest count as basic troopers when ranges are evened out
  BASIC_PRICE = 1.6,
  RAPID = { rate: 3.5, damage: 1 / 3 },
  FOOT_TAKEN = 6,
  MELEE = { cone: 0.95, reach: 1.15, seek: 2.6, lunge: 3.4, lungeTime: 0.22, hitAt: 0.42, queue: 0.35, combo: 0.7, slow: 0.35, finisher: 1.35, shake: 0.5, dip: 0.12, guard: 2, guardSlow: 0.55, turn: 22, fallback: 0.6, cam: 1.7 },
  STALL = { fails: 3, still: 15, moved: 30, avoid: 60, skip: 10 },
  SCORE = { assistMin: 10, assistMax: 90, assistStep: 5 },
  WALK = { slope: 1, wet: 6, drive: 0.9 },
  THROW = { time: 0.55, up: 1.7, down: -0.5, peak: 0.4 },
  MUZZLE = 0.55,
  REPOS = { hits: 3, still: 7, moved: 15, rings: [35, 60, 90], turns: [0, 0.5, -0.5, 1, -1, 1.5, -1.5], wait: 4 },
  SQUAD_ICON = { reach: 900, up: 1.5, size: 9 },
  WATCH = { back: 34, up: 16, side: 9, swap: 20, ease: 4 },
  // skyFar: how far up the sun the shadow camera stands while ships fly overhead, so their shadows are cast
  SHADOW = { half: 700, ahead: 0.35, skyFar: 5000 },
  GLOW = { slots: 8, reach: 700, radius: 38, power: 0.9, blast: 110, blastPower: 1.6, blastTime: 0.18 },
  OCCLUDE = { slots: 16, reach: 320, foot: 7, footPower: 0.45, car: 1.3, carPower: 0.55 },
  GRADE = { bloom: 0.4, cutoff: 0.96, sun: 0.12, sat: 1.08, contrast: 1.06, vignette: 0.22, focus: 6, motion: 0.35, motionMax: 0.02 },
  CLUTTER = { maxR: 18, copies: 2, ring: [18, 55], reach: 650, max: 450, tick: 1 },
  DAMAGE_FX = { smoke: 0.5, fire: 0.25, every: 0.35, reach: 1600, smokeFx: 'Smoke_Medium_Land', fireFx: 'Environmental_Fire_Damage_Particles', bigFx: 'Smoke_Big_Land' },
  FEEL = { roll: 0.07, pitch: 0.07, max: 0.12, sway: 0.035, stride: 40, shake: 0.5, settle: 5 },
  BOOST = { speed: 1.6, fov: 10, roll: 0.75, side: 1.3 },
  WARN = { beep: 0.6 },
  ARTY = { reach: 0.97, pad: 6, arc: 40, blast: 20 },
  ARTY_CAM = { perRad: 600, back: 140, backK: 0.3, up: 0.75, ease: 5, blend: 3.5, lift: 0.35, tilt: 0.2 },
  GRENADE = { speed: 1.3, radius: 2.2, damage: 4, arc: 28, reach: 0.92 },
  LOCK = { cone: 0.09, time: 1.2, damage: 1.5, reach: 1.1 },
  // Scout sniper scope; other rifles get a lighter scope with the mouse wheel while aiming down the sights.
  SCOPE = { fov: 12, damage: 1.6, spread: 0.15, sens: 0.18, rifleFov: 14, rifleSens: 0.22 },
  HEAVY = { heat: 0.55 },
  HERO = { landingWait: 90 },
  SQUAD_SPAWN = { calm: 5, max: 4 },
  AUDIO = { air: 300, airMin: 1800, muffle: 700, quiet: 0.55, occReach: 2500, hrtf: 1500, wetMax: 0.4, wetTick: 0.5, whiz: 35, whizGap: 120, stride: 15, stepReach: 150, stepMax: 6, fight: 900, verb: 1.6 },
  STEP_SFX = { grass: 'GRASS', snow: 'SNOW', ice: 'SNOW', water: 'WATER', concrete: 'CONCRETE', mud: 'MUD' },
  ENGAGE_SCAN = 0.4,
  TURN_HOLD = 0.6, // seconds a computer soldier stays with a target it has just turned to
  FIGHT_HOLD = 12,
  FP_EYE = { back: 0.135, right: -0.06, up: 0.087, crouchLift: 0.12, headroom: 0.08 },
  AIM_PITCH = { chest: 0.35, arms: 0.65, raise: 0.45, min: -1, max: 1.1 },
  SPREAD_OUT = { far: 120, min: 10, max: 55 },
  CALM = { end: 1.5, stop: 60 },
  SEP = { gap: 1.7, min: 11, speed: 20 },
  SKILL = {
    easy: { cover: 0.3, aim: 1.5, react: [0.45, 0.8] },
    normal: { cover: 0.6, aim: 1, react: [0.25, 0.6] },
    hard: { cover: 0.85, aim: 0.7, react: [0.18, 0.4] }
  },
  TEAM = { size: 4, join: 450, tick: 2, bound: 260, slot: 24, follow: 45, look: 300, reroute: 80, routeAge: 12, offRoute: 140 },
  SUPP = { near: 26, add: 0.3, decay: 2.5, cover: 0.55, aim: 2 },
  ACC = { base: 0.012, tSpeed: 60, own: 40, settle: 0.35, settleT: 2.5 },
  VEH = { bail: 0.2 },
  // A bot-flown gunship's attack runs: a new run every few seconds while idle, aimed past the target so it
  // overflies it and turns back rather than hovering on top.
  FLY_RUN = { every: 4, past: 250, reach: 2500 },
  // The foe under the crosshair: name and health at the top of the screen, kept a moment after the aim leaves it (ms).
  TARGET_HUD = { linger: 600 },
  // Music heat: what each event adds, how fast it cools (s), and the floors that keep the battle music going.
  MUSIC = { shot: 0.012, blast: 0.12, hurt: 0.2, kill: 0.1, cool: 8, lowTickets: 0.25, stakes: 0.55, post: 0.45 },
  // clear: no foe within this many weapon ranges before a wounded bot goes to heal; near: a foe this close (or a
  // hit in the last `hit` seconds) turns it back to fight
  RETREAT = { below: 0.3, until: 0.75, time: 25, clear: 1.3, near: 0.7, hit: 3 },
  // How far the hips turn into a move while aiming (radians); the chest twists back to the aim.
  HIP_TURN = 0.95,
  HEAD_FROM = 0.8,
  SIGHT_TTL = 0.4,
  // Mouse aim assist (a setting, off by default): the aim turns `slow` as fast while it is over or near a foe, and
  // aiming down the sights pulls `snap` of the way onto a seen foe within `cone` radians.
  MOUSE_ASSIST = { slow: 0.62, snap: 0.55, cone: 0.12, every: 30 },
  // Hit sounds: at most one tick every `gap` ms.
  HIT_SOUND = { gap: 45 },
  // Damage numbers: rise `rise` px over `life` ms, hits on one target within `stack` ms add up in one number.
  DMG_NUM = { life: 850, rise: 34, stack: 350, max: 24 },
  // The player's own bolts drawn `long` times longer, `wide` times wider and `bright` times brighter.
  BOLT_LOOK = { long: 1.5, wide: 1.4, bright: 1.8 },
  // The muzzle flash: `size` world units across, for `time` ms.
  MUZZLE_FLASH = { size: 4.2, time: 55 },
  // Impacts: shots landing within `reach` of the eye (the player's own anywhere) throw sparks (`metal` off a vehicle
  // or building, `armor` off a soldier, `hard` off hard ground, `soft` off dirt or grass, times `others` for other
  // shooters'), the ground's own puff (the game's projectile surface table), a scorch (`scorch` of them), and the
  // player's a ricochet sound `ricochet` of the time.
  IMPACT = { reach: 260, others: 0.5, metal: 14, armor: 6, hard: 7, soft: 3, scorch: 0.7, ricochet: 0.35, max: 360, gravity: 260 };

const PALETTES = {
  normal: { enemy: '#ff5040', enemyRGB: '255,80,64', enemySoft: '#ff7a64', ally: '#5fb3ff', allyRGB: '95,179,255', allySoft: '#7cc7ff', friend: '#4fd06a', friendRGB: '70,235,110' },
  safe: { enemy: '#ff9f1a', enemyRGB: '255,159,26', enemySoft: '#ffb85c', ally: '#4aa8ff', allyRGB: '74,168,255', allySoft: '#8cc8ff', friend: '#5ad1ff', friendRGB: '90,209,255' }
};
const PAL = { ...PALETTES.normal };
const _mf = new THREE.Vector3(),
  _dn = new THREE.Vector3();
function usePalette(safe) {
  Object.assign(PAL, safe ? PALETTES.safe : PALETTES.normal);
  const r = document.documentElement.style;
  r.setProperty('--sh-ally-soft', PAL.allySoft);
  r.setProperty('--sh-enemy-soft', PAL.enemySoft);
  r.setProperty('--sh-friend', PAL.friend);
  r.setProperty('--sh-enemy', PAL.enemy);
}
const SOLDIER_ROLES = new Set(['trooper', 'rocket', 'scout', 'heavy']);
// The controller's buttons for the actions the screen names.
const PAD_BUTTONS = {
  SHOOTER_ENTER: [BUTTON.X],
  SHOOTER_SPRINT: [BUTTON.L3],
  SHOOTER_CROUCH: [BUTTON.B],
  SHOOTER_JUMP: [BUTTON.A],
  SHOOTER_DODGE: [BUTTON.RB],
  SHOOTER_GRENADE: [BUTTON.LB],
  SHOOTER_SCORES: [BUTTON.VIEW],
  SHOOTER_SETTINGS: [BUTTON.MENU],
  SHOOTER_MAP: [BUTTON.DOWN],
  DIRECT_VIEW: [BUTTON.Y],
  SHOOTER_ABILITY_1: [BUTTON.UP],
  SHOOTER_ABILITY_2: [BUTTON.LEFT],
  SHOOTER_ABILITY_3: [BUTTON.RIGHT],
  SHOOTER_OVERLORD: [BUTTON.VIEW, BUTTON.A]
};
const PAD = { dead: 0.16, look: 2.8, adsLook: 0.5, assist: 0.45, cone: 0.07, trigger: 0.4 };

const LOWER_BONES = /ROOT|PELVIS|HIP|THIGH|CALF|SHIN|FOOT|TOE|LEG/i;

const RIDE_CAM = { tall: 1.6, back: 1.9, side: 0.32, lift: 1.12, eye: 1.04, ahead: 0.62, settle: 7 },
  SHOT_GAIN = { foot: 1.7, ride: 1.35 };

const SHOOTER_CSS = `
.sh-hit { position: absolute; left: 50%; top: 50%; width: 40px; height: 40px; margin: -20px 0 0 -20px; opacity: 0; transition: opacity .18s ease-out; filter: drop-shadow(0 0 1px #000); }
.sh-hit.pop { animation: sh-pop .14s ease-out; }
.sh-dmg { position: absolute; left: 0; top: 0; font: 700 calc(15px * var(--eaw-k, 1)) var(--sh-ui); color: #fff; text-shadow: 0 1px 2px #000, 0 0 5px rgba(0,0,0,.65); white-space: nowrap; pointer-events: none; will-change: transform, opacity; }
.sh-dmg.head { color: #ffd23a; font-size: calc(18px * var(--eaw-k, 1)); }
.sh-dmg.kill { color: #ff5a3c; font-size: calc(19px * var(--eaw-k, 1)); }
.sh-hit.kill svg { transform: scale(1.2); }
@keyframes sh-pop { from { transform: scale(1.35); } to { transform: scale(1); } }
.sh-part-off { display: none !important; }
.hud-hidden .sh-hud, .hud-hidden .sh-tickets, .hud-hidden .sh-banner, .hud-hidden .sh-hints, .hud-hidden .sh-ann { display: none !important; }
.sh-banner.show { animation: sh-fade 3.2s linear forwards; }
@keyframes sh-fade { 0% { opacity: 0; } 8% { opacity: 1; } 82% { opacity: 1; } 100% { opacity: 0; } }
.sh-vig { position: absolute; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(150,0,0,.5) 85%, rgba(110,0,0,.8) 100%); }
@keyframes sh-pop-up { 0% { opacity: 0; transform: translateY(4px); } 12% { opacity: 1; transform: translateY(0); } 100% { opacity: 0; transform: translateY(-22px); } }
.sh-scope { position: fixed; inset: 0; z-index: 39; pointer-events: none; display: none; background: radial-gradient(circle at center, transparent 0, transparent 34vmin, rgba(0,0,0,.94) calc(34vmin + 2px)); }
.sh-scope::before { content: ''; position: absolute; left: 50%; top: 16vmin; bottom: 16vmin; width: 1px; background: rgba(0,0,0,.85); }
.sh-scope::after { content: ''; position: absolute; top: 50%; left: calc(50% - 34vmin); right: calc(50% - 34vmin); height: 1px; background: rgba(0,0,0,.85); }
:root { --sh-ui: "Bahnschrift", "DIN Alternate", "Rajdhani", "Segoe UI", system-ui, sans-serif; --sh-text: #eef3f8; --sh-dim: rgba(225,234,244,.62); --sh-glass: rgba(6,10,16,.62); --sh-track: rgba(255,255,255,.14); --sh-shade: 0 1px 2px rgba(0,0,0,.9), 0 0 6px rgba(0,0,0,.45); }
.sh-ui-label { font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); font-stretch: 87.5%; letter-spacing: .16em; text-transform: uppercase; color: var(--sh-dim); text-shadow: var(--sh-shade); }
.sh-meter { position: relative; height: calc(6px * var(--eaw-k, 1)); background: var(--sh-track); overflow: hidden; }
.sh-meter > i { position: absolute; left: 0; top: 0; bottom: 0; display: block; width: 100%; background: var(--sh-text); transition: width .12s linear, background-color .2s; }
.sh-meter.seg { background: rgba(255,255,255,.2); -webkit-mask-image: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); mask-image: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); }
.sh-meter.thin { height: calc(3px * var(--eaw-k, 1)); }
.sh-banner { position: fixed; left: 50%; top: 22%; transform: translateX(-50%); z-index: 55; pointer-events: none; font: 600 calc(28px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--sh-enemy, #ff5040); text-shadow: var(--sh-shade); opacity: 0; white-space: nowrap; }
.sh-me { position: absolute; left: 28px; bottom: 28px; width: calc(270px * var(--eaw-k, 1)); padding: 10px 18px 12px 16px; background: linear-gradient(90deg, var(--sh-glass), rgba(6,10,16,.35) 70%, rgba(6,10,16,0)); border-left: 2px solid var(--sh-text); }
.sh-me-n { margin-bottom: 6px; }
.sh-me-row { display: flex; align-items: center; gap: 12px; }
.sh-me-hp { min-width: 2.2em; font: 600 calc(30px * var(--eaw-k, 1))/1 var(--sh-ui); font-variant-numeric: tabular-nums; color: var(--sh-text); text-shadow: var(--sh-shade); }
.sh-me-hp.low { color: var(--sh-enemy, #ff5040); }
.sh-me-meters { flex: 1; display: flex; flex-direction: column; gap: 4px; }
.sh-me-s { margin-top: 8px; font-size: calc(10px * var(--eaw-k, 1)); white-space: pre; }
.sh-wpn { position: absolute; right: 214px; bottom: 28px; width: calc(250px * var(--eaw-k, 1)); padding: 10px 16px 12px 18px; display: flex; flex-direction: column; align-items: flex-end; text-align: right; background: linear-gradient(270deg, var(--sh-glass), rgba(6,10,16,.35) 70%, rgba(6,10,16,0)); border-right: 2px solid var(--sh-text); }
.sh-wpn-n { order: 0; }
.sh-wpn-s { order: 1; margin: 4px 0 7px; font: 600 calc(24px * var(--eaw-k, 1))/1 var(--sh-ui); font-variant-numeric: tabular-nums; letter-spacing: .04em; color: var(--sh-text); text-shadow: var(--sh-shade); white-space: nowrap; }
.sh-wpn-bar { order: 2; width: 100%; }
.sh-wpn-x { order: 3; margin-top: 6px; font-size: calc(10px * var(--eaw-k, 1)); letter-spacing: .1em; }
.sh-wpn-x:empty { display: none; }
.sh-wpn.heat .sh-wpn-s::before { content: attr(data-label); margin-right: 10px; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--sh-dim); vertical-align: middle; }
.sh-wpn.hot .sh-wpn-s { color: var(--sh-enemy, #ff5040); animation: sh-blink .5s steps(2) infinite; }
@keyframes sh-blink { 50% { opacity: .4; } }
.sh-pop { position: absolute; left: 50%; top: 50%; margin: -52px 0 0 24px; font: 600 calc(15px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .1em; color: var(--sh-text); text-shadow: var(--sh-shade); pointer-events: none; animation: sh-pop-up .9s linear forwards; }
.sh-pop.assist { color: var(--sh-dim); font-size: calc(12px * var(--eaw-k, 1)); }
.sh-pop.kill { color: #ffd76a; }
.sh-compass { position: absolute; left: 50%; top: 54px; transform: translateX(-50%); width: 460px; height: 30px; -webkit-mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent); mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent); }
.sh-ctl-tip { position: absolute; right: 28px; top: 16px; font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .14em; text-transform: uppercase; color: var(--sh-dim); text-shadow: var(--sh-shade); }
.sh-ctl-tip b { display: inline-block; min-width: 1.5em; margin-right: 8px; padding: 1px 5px; text-align: center; font-weight: 600; color: var(--sh-text); border: 1px solid rgba(255,255,255,.45); border-radius: 2px; background: rgba(6,10,16,.45); }
.sh-feed { position: absolute; right: 28px; top: calc(26px + 24px * var(--eaw-k, 1)); display: flex; flex-direction: column; align-items: flex-end; gap: 3px; font: 600 calc(12px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .04em; text-shadow: 0 1px 2px rgba(0,0,0,.85); }
.sh-feed-row { padding: 3px 10px 3px 26px; background: linear-gradient(270deg, rgba(6,10,16,.6), rgba(6,10,16,.35) 70%, rgba(6,10,16,0)); }
.sh-feed-row.mine { border-right: 2px solid var(--sh-text); }
.sh-feed-row i { font-style: normal; color: var(--sh-dim); margin: 0 8px; }
.sh-ann { position: fixed; left: 50%; top: 168px; transform: translateX(-50%); z-index: 45; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; }
.sh-ann-row { font: 600 calc(14px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; text-shadow: var(--sh-shade); animation: sh-fade 4s linear forwards; }
.sh-ann-row.good { color: var(--sh-ally-soft, #7cc7ff); } .sh-ann-row.bad { color: var(--sh-enemy-soft, #ff7a64); } .sh-ann-row.info { color: var(--sh-text); }
.sh-cap { position: absolute; left: 50%; top: 92px; transform: translateX(-50%); width: calc(320px * var(--eaw-k, 1)); padding: 7px 46px 9px; text-align: center; background: linear-gradient(90deg, rgba(6,10,16,0), rgba(6,10,16,.55) 22%, rgba(6,10,16,.55) 78%, rgba(6,10,16,0)); }
.sh-cap-t { margin-bottom: 6px; }
.sh-cap-bar i { transition: width .2s linear; }
.sh-tgt { position: absolute; left: 50%; top: 92px; transform: translateX(-50%); width: calc(230px * var(--eaw-k, 1)); display: none; text-align: center; }
.sh-tgt-n { margin-bottom: 5px; font: 600 calc(13px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--sh-enemy-soft, #ff7a64); text-shadow: var(--sh-shade); white-space: nowrap; }
.sh-tgt.ally .sh-tgt-n { color: var(--sh-friend, #4fd06a); }
.sh-tgt-on .sh-cap { top: calc(100px + 34px * var(--eaw-k, 1)); }
.sh-tgt-sh { margin-top: 2px; }
.sh-tgt-sh > i { background: #6cc8ff; }
.sh-vhud { position: absolute; left: 50%; bottom: 28px; transform: translateX(-50%); width: calc(320px * var(--eaw-k, 1)); padding: 10px 40px 12px; background: linear-gradient(90deg, rgba(6,10,16,0), var(--sh-glass) 16%, var(--sh-glass) 84%, rgba(6,10,16,0)); }
.sh-vh-n { margin-bottom: 6px; text-align: center; color: var(--sh-text); }
.sh-vh-row { display: flex; align-items: center; gap: 10px; margin: 4px 0; }
.sh-vh-row span { width: calc(58px * var(--eaw-k, 1)); font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .14em; text-transform: uppercase; color: var(--sh-dim); }
.sh-vh-row .sh-meter { flex: 1; }
.sh-vh-rd { display: flex; align-items: center; gap: 3px; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); color: var(--sh-text); white-space: nowrap; }
.sh-vh-rd i { width: calc(4px * var(--eaw-k, 1)); height: calc(10px * var(--eaw-k, 1)); background: var(--sh-track); }
.sh-vh-rd i.on { background: var(--sh-text); }
.sh-vh-row i.s { background: #6cc8ff; }
.sh-vh-info { margin-top: 6px; text-align: center; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .1em; color: var(--sh-dim); }
.sh-vh-warn { display: none; margin-top: 6px; text-align: center; font: 600 calc(13px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .18em; text-transform: uppercase; color: var(--sh-enemy, #ff5040); text-shadow: var(--sh-shade); animation: sh-blink .5s steps(1) infinite; }
.sh-hints { position: fixed; right: 28px; top: 120px; z-index: 46; padding: 12px 18px 12px; pointer-events: none; background: linear-gradient(270deg, rgba(6,10,16,.82), rgba(6,10,16,.7)); border-top: 2px solid var(--sh-text); }
.sh-hints-t { margin-bottom: 8px; font: 600 calc(14px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--sh-text); }
.sh-hints table { border-collapse: collapse; font: 500 calc(11px * var(--eaw-k, 1)) var(--sh-ui); color: var(--sh-text); }
.sh-hints td { padding: 3px 14px 3px 0; border-bottom: 1px solid rgba(255,255,255,.06); }
.sh-hints td:first-child { font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: var(--sh-dim); }
.sh-hints td:last-child { color: var(--sh-dim); }
.sh-hints-k { margin-top: 8px; font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .14em; text-transform: uppercase; color: var(--sh-dim); }
.sh-tickets { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); z-index: 45; display: flex; pointer-events: none; white-space: nowrap; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--sh-dim); text-shadow: var(--sh-shade); }
.sh-tickets span { display: flex; align-items: center; gap: 12px; padding: 5px 16px; }
.sh-tickets span:first-child { background: linear-gradient(270deg, var(--sh-glass), rgba(6,10,16,0)); }
.sh-tickets span:last-child { flex-direction: row-reverse; background: linear-gradient(90deg, var(--sh-glass), rgba(6,10,16,0)); }
.sh-tickets span:only-child { flex-direction: row; background: var(--sh-glass); }
.sh-tickets span + span { border-left: 1px solid rgba(255,255,255,.3); }
.sh-tickets b { font: 600 calc(22px * var(--eaw-k, 1))/1 var(--sh-ui); font-variant-numeric: tabular-nums; letter-spacing: .02em; color: var(--sh-enemy-soft, #ff7a64); }
.sh-tickets span.mine b { color: var(--sh-ally-soft, #7cc7ff); }
.sh-hudtext { font: 600 calc(12px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .1em; color: var(--sh-text); text-shadow: var(--sh-shade); }
.sh-credit { font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--sh-dim); text-shadow: var(--sh-shade); }
.sh-radar { border-radius: 50%; background: rgba(6,10,16,.5); box-shadow: 0 0 0 1px rgba(255,255,255,.4), 0 0 0 4px rgba(6,10,16,.35), 0 4px 18px rgba(0,0,0,.4); }
.sh-panel { position: relative; box-sizing: border-box; padding: calc(20px * var(--eaw-k, 1)) calc(24px * var(--eaw-k, 1)) calc(20px * var(--eaw-k, 1)); background: linear-gradient(180deg, rgba(14,20,28,.94), rgba(6,10,16,.92)); border-top: 2px solid var(--sh-text); box-shadow: 0 24px 60px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.06); color: var(--sh-text); font-family: var(--sh-ui); }
.sh-btn { appearance: none; box-sizing: border-box; flex: none; height: calc(36px * var(--eaw-k, 1)); min-width: calc(120px * var(--eaw-k, 1)); padding: 0 calc(20px * var(--eaw-k, 1)); cursor: pointer; white-space: nowrap; font: 600 calc(12px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .18em; text-transform: uppercase; color: var(--sh-text); background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.28); border-radius: 0; transition: background .12s, border-color .12s, color .12s; }
.sh-btn:hover:not(:disabled) { background: rgba(255,255,255,.14); border-color: rgba(255,255,255,.8); }
.sh-btn:active:not(:disabled) { background: rgba(255,255,255,.22); }
.sh-btn:disabled { cursor: default; opacity: .38; }
.sh-btn.sh-go { color: #0a0f16; background: var(--sh-text); border-color: var(--sh-text); }
.sh-btn.sh-go:hover:not(:disabled) { background: #fff; border-color: #fff; }
.sh-btn.sh-go:disabled { color: var(--sh-dim); background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.2); opacity: 1; }
.sh-in { appearance: none; box-sizing: border-box; height: calc(30px * var(--eaw-k, 1)); padding: 0 28px 0 10px; font: 600 calc(12px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .08em; color: var(--sh-text); border: 1px solid rgba(255,255,255,.25); border-radius: 0; cursor: pointer; background: rgba(255,255,255,.05) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23eef3f8' stroke-width='1.5'/%3E%3C/svg%3E") right 10px center no-repeat; }
.sh-in:hover { border-color: rgba(255,255,255,.7); }
.sh-in option { color: var(--sh-text); background: #0b1118; }
.sh-range { appearance: none; height: 18px; margin: 0; background: transparent; cursor: pointer; }
.sh-range::-webkit-slider-runnable-track { height: 3px; background: linear-gradient(90deg, var(--sh-text) var(--fill, 50%), rgba(255,255,255,.18) var(--fill, 50%)); }
.sh-range::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; margin-top: -4.5px; background: var(--sh-text); border-radius: 50%; box-shadow: 0 0 0 3px rgba(238,243,248,.18); }
.sh-range::-moz-range-track { height: 3px; background: rgba(255,255,255,.18); }
.sh-range::-moz-range-progress { height: 3px; background: var(--sh-text); }
.sh-range::-moz-range-thumb { width: 12px; height: 12px; border: 0; background: var(--sh-text); border-radius: 50%; }
.sh-check { appearance: none; position: relative; margin: 0; width: calc(34px * var(--eaw-k, 1)); height: calc(18px * var(--eaw-k, 1)); cursor: pointer; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.25); border-radius: 9px; transition: background .15s; }
.sh-check::after { content: ''; position: absolute; top: 2px; left: 2px; width: calc(12px * var(--eaw-k, 1)); height: calc(12px * var(--eaw-k, 1)); border-radius: 50%; background: var(--sh-dim); transition: left .15s, background .15s; }
.sh-check:checked { background: rgba(238,243,248,.85); border-color: var(--sh-text); }
.sh-check:checked::after { left: calc(100% - 14px * var(--eaw-k, 1)); background: #0a0f16; }
.sh-bigmap { position: fixed; inset: 0; z-index: 58; display: flex; align-items: center; justify-content: center; background: rgba(2,4,8,.55); pointer-events: none; }
.sh-bigmap-box { padding-top: calc(14px * var(--eaw-k, 1)); }
.sh-bigmap canvas { display: block; width: min(74vh, 74vw); height: min(74vh, 74vw); margin-top: 10px; box-shadow: 0 0 0 1px rgba(255,255,255,.12); }
.sh-intro { position: fixed; inset: 0; z-index: 62; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; padding-bottom: 14vh; pointer-events: none; background: linear-gradient(180deg, rgba(0,0,0,.45), transparent 22%, transparent 60%, rgba(0,0,0,.6)); font-family: var(--sh-ui); }
.sh-intro-t { font: 600 calc(48px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .3em; text-align: center; text-transform: uppercase; color: var(--sh-text); text-shadow: 0 2px 12px rgba(0,0,0,.6); animation: sh-fade-in 1s linear; }
.sh-intro-s { margin-top: 10px; font: 600 calc(13px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .24em; text-transform: uppercase; color: var(--sh-dim); text-shadow: var(--sh-shade); }
.sh-intro-c { margin-top: 18px; font: 600 calc(28px * var(--eaw-k, 1)) var(--sh-ui); font-variant-numeric: tabular-nums; color: var(--sh-text); text-shadow: var(--sh-shade); }
.sh-intro-k { margin-top: 10px; font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--sh-dim); }
@keyframes sh-fade-in { from { opacity: 0; } to { opacity: 1; } }
.sh-end { position: fixed; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center; background: rgba(2,4,8,.65); }
.sh-panel.sh-end-box { width: min(calc(1000px * var(--eaw-k, 1)), 96vw); }
.sh-end-body { display: grid; grid-template-columns: 1fr 1fr; gap: calc(28px * var(--eaw-k, 1)); padding: 6px 0 4px; }
.sh-end-graph { line-height: 0; box-shadow: 0 0 0 1px rgba(255,255,255,.1); }
.sh-end-body canvas { width: 100%; height: auto; display: block; }
.sh-end-you { margin-top: 12px; font: 600 calc(12px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .06em; color: var(--sh-dim); }
.sh-end-aw div { display: flex; justify-content: space-between; gap: 16px; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,.07); font: 600 calc(12px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .06em; color: var(--sh-text); }
.sh-end .sh-foot { padding-top: calc(18px * var(--eaw-k, 1)); }
.sh-tbl { width: 100%; border-collapse: collapse; font: 600 calc(12px * var(--eaw-k, 1)) var(--sh-ui); font-variant-numeric: tabular-nums; color: var(--sh-text); }
.sh-tbl th { text-align: left; padding: 4px 8px 6px; font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--sh-dim); border-bottom: 1px solid rgba(255,255,255,.22); }
.sh-tbl td { padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,.06); }
.sh-tbl tr.me td { background: rgba(255,255,255,.09); }
.sh-tbl tr.me td:first-child { box-shadow: inset 2px 0 0 var(--sh-text); }
.sh-tbl td:not(:first-child), .sh-tbl th:not(:first-child) { text-align: right; }
.sh-card.ride::after, .sh-card.hero::after { position: absolute; top: 5px; right: 6px; padding: 1px 5px; font: 600 calc(8px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .14em; text-transform: uppercase; color: #0a0f16; background: var(--sh-text); }
.sh-card.ride::after { content: attr(data-badge); }
.sh-card.hero::after { content: attr(data-badge); background: #ffd76a; }
.sh-card.locked { opacity: .4; }
.sh-set { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; background: rgba(2,4,8,.6); }
.sh-panel.sh-set-box { width: min(calc(580px * var(--eaw-k, 1)), 94vw); max-height: 94vh; display: flex; flex-direction: column; }
.sh-set-body { padding: 4px 6px 2px 0; display: flex; flex-direction: column; min-height: 0; overflow-y: auto; }
.sh-set-body, .sh-cards, .sh-panel { scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.3) transparent; }
.sh-set-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: calc(34px * var(--eaw-k, 1)); flex: none; border-bottom: 1px solid rgba(255,255,255,.06); font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .14em; text-transform: uppercase; color: var(--sh-dim); }
.sh-set-row:hover { color: var(--sh-text); }
.sh-set-row .sh-in { width: calc(200px * var(--eaw-k, 1)); }
.sh-set-range { display: flex; align-items: center; gap: 12px; }
.sh-set-range input { width: calc(190px * var(--eaw-k, 1)); }
.sh-set-range b { width: calc(62px * var(--eaw-k, 1)); text-align: right; font: 600 calc(13px * var(--eaw-k, 1)) var(--sh-ui); font-variant-numeric: tabular-nums; letter-spacing: .02em; text-transform: none; color: var(--sh-text); }
.sh-set .sh-foot { padding-top: calc(16px * var(--eaw-k, 1)); }
.sh-setbtn { margin: 0; }
.sh-tip { padding: 10px 0 0; font: 500 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .04em; color: var(--sh-dim); }
.sh-deploy { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at center, rgba(2,4,8,.35), rgba(2,4,8,.7)); }
.sh-panel.sh-frame { width: min(calc(1180px * var(--eaw-k, 1)), 96vw); }
.sh-head { display: flex; align-items: baseline; justify-content: space-between; gap: 20px; padding-bottom: calc(14px * var(--eaw-k, 1)); margin-bottom: calc(14px * var(--eaw-k, 1)); border-bottom: 1px solid rgba(255,255,255,.1); }
.sh-title { font: 600 calc(24px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .22em; text-transform: uppercase; color: var(--sh-text); }
.sh-sub { font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .18em; text-transform: uppercase; color: var(--sh-dim); }
.sh-body { display: flex; gap: calc(24px * var(--eaw-k, 1)); }
.sh-mapbox { flex: 0 0 auto; width: min(calc(500px * var(--eaw-k, 1)), 44vw); }
.sh-mapwrap { line-height: 0; width: 100%; box-shadow: 0 0 0 1px rgba(255,255,255,.14); }
.sh-map { display: block; width: 100%; height: auto; aspect-ratio: 1; cursor: pointer; }
.sh-maphint { margin-top: 10px; font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--sh-dim); }
.sh-side { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; }
.sh-label { margin-bottom: 10px; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--sh-dim); }
.sh-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(128px * var(--eaw-k, 1)), 1fr)); gap: calc(6px * var(--eaw-k, 1)); max-height: calc(272px * var(--eaw-k, 1)); overflow: auto; padding-right: 2px; }
.sh-card { appearance: none; position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 6px 8px; cursor: pointer; font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .08em; text-transform: uppercase; color: var(--sh-dim); background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.09); border-radius: 0; transition: background .12s, border-color .12s, color .12s; }
.sh-card:hover:not(.locked) { color: var(--sh-text); background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.3); }
.sh-card.on { color: var(--sh-text); background: rgba(255,255,255,.12); border-color: rgba(255,255,255,.75); box-shadow: inset 0 -2px 0 var(--sh-text); }
.sh-icon { width: calc(54px * var(--eaw-k, 1)); height: calc(54px * var(--eaw-k, 1)); background: #000 center / cover no-repeat; box-shadow: 0 0 0 1px rgba(255,255,255,.14); }
.sh-group { grid-column: 1 / -1; margin-top: 8px; padding-bottom: 4px; border-bottom: 1px solid rgba(255,255,255,.14); font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .18em; text-transform: uppercase; color: var(--sh-dim); }
.sh-group:first-child { margin-top: 0; }
.sh-group:empty { margin-top: 2px; }
.sh-cname { max-width: 100%; text-align: center; line-height: 1.25; min-height: 2.5em; overflow-wrap: anywhere; }
.sh-cost { font: 600 calc(9px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .14em; color: var(--sh-dim); opacity: .8; }
.sh-detail { display: flex; gap: 16px; margin-top: 14px; padding: 12px 14px; background: rgba(255,255,255,.035); border-left: 2px solid var(--sh-text); }
.sh-portrait { flex: 0 0 calc(92px * var(--eaw-k, 1)); height: calc(92px * var(--eaw-k, 1)); background: #000 center / cover no-repeat; box-shadow: 0 0 0 1px rgba(255,255,255,.14); }
.sh-dtext { flex: 1 1 auto; min-width: 0; }
.sh-dname { font: 600 calc(17px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .12em; text-transform: uppercase; color: var(--sh-text); overflow-wrap: anywhere; }
.sh-dkind { margin: 3px 0 10px; font: 500 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .03em; color: var(--sh-dim); }
.sh-stat { display: flex; align-items: center; gap: 10px; margin: 6px 0; font: 600 calc(10px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--sh-dim); }
.sh-stat span { flex: 0 0 calc(84px * var(--eaw-k, 1)); }
.sh-stat .sh-meter { flex: 1 1 auto; height: calc(4px * var(--eaw-k, 1)); }
.sh-foot { display: flex; align-items: center; justify-content: flex-end; gap: calc(10px * var(--eaw-k, 1)); margin-top: auto; padding-top: calc(14px * var(--eaw-k, 1)); }
.sh-status { flex: 1 1 auto; min-width: 0; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .12em; text-transform: uppercase; color: var(--sh-dim); }
.sh-tip.sh-warn { color: var(--sh-enemy-soft, #ff7a64); }
.sh-go { min-width: calc(150px * var(--eaw-k, 1)); }
.sh-board { position: fixed; left: 50%; top: 50%; transform: translate(-50%,-50%); z-index: 65; min-width: calc(500px * var(--eaw-k, 1)); display: none; pointer-events: none; }
.sh-board .sh-title { margin-bottom: 12px; }
.sh-board-line { margin-top: 10px; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .1em; color: var(--sh-dim); }
`;

const _fwd = new THREE.Vector3(),
  _hd = new THREE.Vector3(),
  _nu = new THREE.Vector3(),
  _tq = new THREE.Quaternion(),
  _sv = new THREE.Vector3(),
  _lk = new THREE.Vector3(),
  _v = new THREE.Vector3(),
  _box = new THREE.Box3(),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _mz = new THREE.Vector3(),
  _gpv = new THREE.Vector3(),
  _gs = new THREE.Vector3(),
  _gm = new THREE.Matrix4(),
  _gm2 = new THREE.Matrix4(),
  _ndc = new THREE.Vector3(),
  _bw = new THREE.Vector3(),
  _off = new THREE.Vector3(),
  _rot = new THREE.Vector3(),
  _pq = new THREE.Quaternion(),
  _barrelQuat = new THREE.Quaternion(),
  _barrelDir = new THREE.Vector3(),
  _gp = new THREE.Vector3(),
  _ax = new THREE.Vector3(),
  _X = new THREE.Vector3(1, 0, 0),
  _Y = new THREE.Vector3(0, 1, 0),
  _Z = new THREE.Vector3(0, 0, 1);

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export const shooterWanted = setup =>
  !setup.orbitalRTS &&
  setup.mode === 'land' &&
  !setup.net &&
  !setup.campaign?.linked &&
  !setup.emptyBattle &&
  !setup.restore &&
  (!setup.benchmark || new URLSearchParams(location.search).has('shooter')) &&
  !setup.spectate &&
  (new URLSearchParams(location.search).has('shooter') || !!setup.shooter);

// for the HUD of a mod's own (groundsight.js)
export { ALLY_TAGS, PLAYER_TAG, RADAR, soldier };

export class Shooter {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.me = game.me;
    // Set now, not on the first tick: the start forces' company spawners run their scripts before that.
    if (this.world) this.world.onScriptSpawn = (q, by, made) => this.scriptSpawned(q, by, made);
    this.body = null;
    this.rideQ = null;
    this.state = 'deploy';
    this.deadAt = 0;
    this.readyAt = 0;
    this.cfg = loadCfg();
    usePalette(this.cfg.colorblind);
    this.third = this.cfg.view !== 'first';
    this.yaw = 0;
    this.pitch = -0.05;
    this.keys = new Set();
    this.fire = false;
    this.zoom = false;
    this.pick = null;
    this.from = null;
    this.spawning = false;
    this.crewed = new Set();
    // hero vehicles the player drives: crewed only while the player is in them, then the AI has them back
    this.heroRides = new WeakSet();
    this.crewAt = 0;
    this.kills = 0;
    this.deaths = 0;
    this.lastCam = null;
    this.eye = 10;
    this.camBack = 30;
    this.P = { f: 0, s: 0, run: false, crouch: false, jump: false, h: 0, vz: 0, fire: false, zoom: false, spot: null, yaw: 0, dodge: false, dash: null };
    this.spot = { x: 0, y: 0, z: 0, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: true, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [], spot: true };
    this.aim = { x: 0, y: 0, z: 0, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: true, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [], spot: true };
    this.spread = SPREAD.still;
    this.bloom = 0;
    this.los = new WeakMap();
    this.heights = new Map();
    this.blockers = [];
    this.blockersAt = -1;
    this.headUntil = 0;
    // the HUD of a mod's own, in a mode that has one (groundhud.js), and the points shown lately for it
    this.groundHud = null;
    this.results = [];
    this.isScoped = false;
    this.hurtMarks = [];
    this.bots = new Map();
    this.tactics = new GroundTactics(this);
    this.offsets = new Map();
    this.raw = false;
    this.botAt = 0;
    this.A = { throttle: 0, turn: 0, up: 0, yaw: 0, pitch: 0, v: 0, roll: 0, tilt: 0, boost: false, barrel: null };
    this.gunQ = null;
    this.gunD = null;
    this.post = null;
    this.rideLead = null;
    this.aimHit = null;
    this.stats = { heads: 0, vehicles: 0 };
    this.losses = [];
    this.counted = new WeakSet();
    this.twist = { bone: null, head: null, arms: [], want: 0, pitch: 0, raise: 0, live: [], overlay: false, upper: null, muzzle: null, barrel: null, loose: [], fixYaw: 0, fixPitch: 0, mask: null, rigid: [], kick: 0 };
    // The mode's script hands out the tickets and says what costs them (reinforcements.js). Without it there are none.
    this.ticketStart = 1;
    this.tickets = null;
    this.casualty = null;
    this.companyLives = 0;
    this.finalStand = false;
    this.conquest = game.setup.campaign
      ? { ready: false, pools: new Map(), vehicleCompanies: new Map(), byUnit: new WeakMap(), crewed: new WeakSet() }
      : null;
    this.ticketEl = null;
    this.radarAt = 0;
    this.ended = false;
    this.letters = new Map();
    this.dummyOf = new Map();
    this.remotes = new Map();
    this.peerDealt = new WeakMap();
    this.bornOf = new WeakMap();
    this.siblingOf = new WeakMap();
    this.madeBy = new WeakMap();
    this.companyOf = new Map();
    this.companyOfSquad = new WeakMap();
    this.studied = new WeakSet();
    this.mute = new WeakSet();
    this.spent = new Set();
    this.kept = new WeakSet();
    this.pendingDummies = [];
    this.singles = new WeakSet();
    this.firstOf = new WeakMap();
    this.shapes = new WeakMap(); // unit -> StructureShape
    this.rocks = null;
    this.rocksClosed = false;
    this.closedCells = null;
    this.structN = undefined;
    this.evenAt = 0;
    this.ammoOf = new WeakMap();
    this.ammoAt = new WeakMap();
    this.reloadOf = new WeakMap();
    this.fpZ = undefined;
    this.dealt = new WeakMap();
    this.assists = 0;
    this.pops = 0;
    this.crouched = false;
    this.throwAt = -9;
    this.benchN = game.setup.benchmark || 0;
    this.watched = null;
    this.watchAt = 0;
    this.watchCam = null;
    this.padWas = [];
    this.padActive = false;
    this.padOn = false;
    this.padMove = { f: 0, s: 0, run: false };
    this.carriers = new Map();
    this.tipAt = 0;
    this.tipN = Math.floor(Math.random() * 1000);
    this.screensDrawn = -1;
    this.hinted = false;
    this.postFx = null;
    this.postReady = false;
    this.postCompiled = false;
    this.lens = null;
    this.focusK = 0;
    this.lastLook = null;
    this.flashes = [];
    this.groundU = [];
    this.boltTint = new Map();
    this.clutterAt = 0;
    this.clutterN = 0;
    this.cluttered = new WeakSet();
    this.wrecks = [];
    this.fxAt = 0;
    this.feel = { u: null, h: 0, v: 0, roll: 0, pitch: 0, phase: 0, step: 0 };
    this.shake = 0;
    this.melee = false;
    this.swing = null;
    this.landingIn = false;
    this.cockpit = false;
    this.seatBox = { u: null, len: 0, top: 0 };
    this.stomps = new Map();
    this.warnAt = 0;
    this.warning = '';
    this.role = 'trooper';
    this.roles = new Map();
    this.nades = 0;
    this.nadeAt = 0;
    this.nadeW = undefined;
    this.nadeHeld = false;
    this.nadeSpot = { x: 0, y: 0, z: 0, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: true, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [], spot: true };
    this.lockT = null;
    this.lockK = 0;
    this.scopedShots = new WeakSet();
    // the score at which the last hero was taken
    this.heroFrom = 0;
    // the sides whose soldiers have been given their roles for the other players
    this.rolesRead = new Set();
    this.heroSaid = false;
    this.squadSpots = new WeakMap();
    this.ear = { x: 0, y: 0, z: 0, ready: false };
    this.verbIn = null;
    this.verbNode = null;
    this.wet = 0;
    this.wetAt = 0;
    this.whizzed = new WeakSet();
    this.passing = new Set();
    this.whizAt = 0;
    this.strides = new Map();
    this.stepNames = new Map();
    this.teams = [];
    this.teamOf = new Map();
    this.teamN = 0;
    this.directAt = 0;
    this.supp = new Map();
    this.aimOf = new Map();
    this.vstate = new Map();
    this.armorKill = new Map();
    this.ledger = new Map();
    this.names = new Map();
    this.nameCount = [];
    this.feed = [];
    this.history = [];
    this.historyAt = 0;
    this.announces = [];
    this.introAt = 0;
    this.introUntil = 0;
    this.caps = 0;
    this.gun = { kind: 'heat', heat: 0, hot: false, lastShot: -9, per: 0.1, ammo: 0, max: 0, refillAt: 0, reloadAt: 0, swapAt: 0, kick: KICK.heat };
    this.kickDebt = 0;
    this.pain = 0;
    this.beatAt = 0;
    this.bobPhase = 0;
    this.dip = 0;
    this.smoothZ = null;
    this.fovNow = FOV;
    this.dodgeAt = -9;
    this.healing = false;
    this.regenAt = 0;
    this.matchScore = 0;
    this.sfxCtx = null;
    this.hqs = new Map();
    this.respawns = [];
    this.spawningN = [];
    this.carsComing = [];
    this.powerComing = [];
    // sides that had a building which makes vehicles
    this.hadVehicleWorks = new Set();
    this.optionsAt = [];
    this.options = [];
    this.noFootClass = [];
    this.respawnAt = 0;
    this.sizes = new Map();
    this.homes = new Map();
    this.fpMuzzleY = FP_MUZZLE_Y;
    this.eyeAt = new THREE.Vector3();
    this.lastOf = new WeakMap();
    this.hitUntil = 0;
    this.killUntil = 0;
    this.hooked = false;
    this.dom();
    this.loadGroundHud().catch(error => console.warn(`Ground HUD: ${error.message}`));
    this.input();
    this.ov = new Overlord(this);
    this.waves = new ShuttleWaves(this);
    if (game.audio) game.audio.falloff = SOUND_FALLOFF;
    setParticleDepth(true);
    game.ground?.traverse?.(o => {
      const U = o.material && o.material.uniforms;
      if (U && U.texU && U.detail) {
        U.detail.value = 1;
        if (U.glowAt) this.groundU.push(U);
      }
    });
    for (let i = 1; i < this.groundU.length; i++) {
      const U = this.groundU[i];
      U.glowAt.value = this.groundU[0].glowAt.value;
      U.glowTint.value = this.groundU[0].glowTint.value;
      U.occAt.value = this.groundU[0].occAt.value;
    }
    const gpuSide = game.gpuOn ? Promise.all([import('../gpu/programs-space.js'), import('../gpu/programs-lens.js')]) : Promise.resolve();
    gpuSide.then(
      () => {
        this.postReady = true;
      },
      () => {
        this.postReady = false;
      }
    );
    document.body.classList.add('shooter-on');
  }

  made(q) {
    for (const m of q.members) this.veil(m);
    if (this.netClient) return;
    this.recordMembers(q);
    this.learnDummy(q);
    this.learnSibling(q);
    if (this.mute.has(q) && q.members[0]) {
      this.mute.delete(q);
      this.discard(q);
      return;
    }
    if (this.extra(q) || this.trim(q)) return;
    const u = q.members[0];
    for (const m of q.members) {
      const up = RANGE_UP[m.kind];
      if (!up || q.native || q.side < 0 || q.side === this.world.wild || m.structure || !(m.speed > 0) || m.minRange > 0 || !(m.range >= 60)) continue;
      this.world.addCombatMod(m, MOD.RANGE, MOD_KEY, 'shooter', up);
    }
    if (!u || q.structure || q.craft || q.native || u.structure || !(u.speed > 0)) return;
    if ((u.kind !== 'VEHICLE' && u.kind !== 'AIR') || u.foot) return;
    if (inCategory(u.type, 'HERO') || isHeroCompany(q.type) || u.type.bool('Is_Named_Hero')) return;
    q.crew = { in: null, claim: null, at: 0, gunner: null, gunClaim: null, gunAt: 0, guns: !!(u.guns && u.guns.length) };
    q.noAI = true;
    this.crewed.add(q);
  }

  isDummy(t) {
    if (!t) return false;
    let v = DUMMY_TYPES.get(t);
    if (v === undefined) DUMMY_TYPES.set(t, (v = !!t.str('Lua_Script') && !/\bSELECTABLE\b/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior'))));
    return v;
  }

  scriptSpawned(q, by, made = null) {
    const lead = by.members ? by.members[0] : by,
      t = by.scriptType || (lead && lead.type) || by.type;
    if (!this.isDummy(t)) return;
    const from = by.squad || by;
    // A company spawner that has made its company is done: Battlefront gives it no part to play after that.
    if (from.members && !from.members.some(m => m.structure)) this.spent.add(from);
    this.recordCompany(t, from, made || [q]);
    if (this.studied.has(from)) {
      for (const sq of made || [q]) {
        this.siblingOf.set(sq, t);
        this.learnSibling(sq);
        if (sq.members[0]) this.discard(sq);
        else this.mute.add(sq);
      }
      return;
    }
    this.bornOf.set(q, { t, by: from });
    this.madeBy.set(from, (made || [q]).slice());
    // The rest of the company the script made: only their soldier kinds are learned.
    for (const sq of made || [])
      if (sq !== q) {
        this.siblingOf.set(sq, t);
        if (sq.members[0]) this.learnSibling(sq);
      }
    if (q.members[0]) this.learnDummy(q);
  }

  // What a company spawner makes, as its script was first seen to do it. Squads still loading are added once they stand.
  recordCompany(spawnerType, spawner, squads) {
    let company = this.companyOf.get(spawnerType);
    if (!company) this.companyOf.set(spawnerType, (company = { spawner, loading: new Set(), members: [] }));
    if (company.spawner !== spawner) return;
    for (const squad of squads) {
      company.loading.add(squad);
      this.companyOfSquad.set(squad, company);
      this.recordMembers(squad);
    }
  }

  recordMembers(squad) {
    const company = this.companyOfSquad.get(squad);
    if (!company || !squad.members.length) return;
    this.companyOfSquad.delete(squad);
    company.loading.delete(squad);
    for (const member of squad.members) company.members.push(member.type);
  }

  // The units a company brings, with what its spawners make in their place (spawners made by spawners too), or null
  // while one of them has not been seen at work yet.
  fullCompany(types, side, depth = 0) {
    const members = [];
    for (const type of types) {
      if (!this.isDummy(type)) {
        members.push(type);
        continue;
      }
      if (depth > 3) continue;
      const company = this.companyOf.get(type);
      if (!company) this.study(type, side);
      if (!company || [...company.loading].some(squad => !squad.dead && !squad.scriptDespawned)) return null;
      const made = this.fullCompany(company.members, side, depth + 1);
      if (!made) return null;
      members.push(...made);
    }
    return members;
  }

  learnSibling(q) {
    const t = this.siblingOf.get(q);
    if (!t || !q.members[0]) return;
    this.siblingOf.delete(q);
    let L = this.dummyOf.get(t);
    if (!L) this.dummyOf.set(t, (L = new Map()));
    for (const x of q.members) if (!x.structure && !this.isDummy(x.type)) L.set(x.type, (L.get(x.type) || 0) + 1);
  }

  learnDummy(q) {
    const b = this.bornOf.get(q),
      m = q.members[0];
    if (!b || !m || b.done) return;
    b.done = true;
    if (m.structure) return;
    const C = this.conquest,
      byGid = C && (C.byUnit.get(b.by.members?.[0]) || C.byUnit.get(b.by));
    if (byGid) C.byUnit.set(m, byGid);
    let L = this.dummyOf.get(b.t);
    if (!L) this.dummyOf.set(b.t, (L = new Map()));
    // Every soldier the spawner's company makes, not only the lead: a platoon of sergeant, riflemen and
    // rocketeers offers each of them as a class.
    for (const x of q.members) if (!x.structure && !this.isDummy(x.type)) L.set(x.type, (L.get(x.type) || 0) + 1);
    const now = this.world.time;
    this.pendingDummies = this.pendingDummies.filter(p => now < p.until);
    const p = this.pendingDummies.find(p => p.take && p.by === b.by);
    if (p) {
      const take = p.take;
      p.take = null;
      if (!walksFoot(m.type)) {
        // Whoever waits for this company wants a soldier, and it brings vehicles.
        this.discard(q);
        take(null);
        return;
      }
      this.kept.add(q);
      take(q);
    }
  }

  realTypes(t) {
    const L = this.dummyOf.get(t);
    return L && L.size ? [...L.keys()] : null;
  }

  realOf(t) {
    const L = this.dummyOf.get(t);
    if (!L || !L.size) return null;
    let best = null,
      bn = -1;
    for (const [k, n] of L) if (n > bn) {
      bn = n;
      best = k;
    }
    return best;
  }

  // One class card per kind of soldier a company holds (a platoon of sergeant, riflemen and rocketeers
  // gives three cards), so the player picks the soldier itself. Companies of one kind, vehicles and
  // spawners whose soldiers are not known yet keep a single card.
  splitCard(base, units, lead) {
    const kinds = [];
    if (base.foot)
      for (const u of units || [])
        if (u && !kinds.includes(u) && !this.isDummy(u) && walksFoot(u) && !inCategory(u, 'HERO') && !inCategory(u, 'VEHICLE') && !u.bool('Is_Named_Hero')) kinds.push(u);
    if (kinds.length < 2) return [[base.gid ? 'gid:' + base.gid : base.company.name, { ...base, unit: lead, units }]];
    return kinds.map(u => [(base.gid ? 'gid:' + base.gid : base.company.name) + '>' + u.name, { ...base, unit: u, units: [u] }]);
  }

  addCards(out, base, units, lead) {
    for (const [key, c] of this.splitCard(base, units, lead)) {
      if (out.has(key)) continue;
      // The same soldier offered by two companies shows once.
      if (!base.gid && c.units.length === 1 && c.unit !== c.dummy && [...out.values()].some(x => x.unit === c.unit && !x.hero && !x.vehicle)) continue;
      out.set(key, c);
    }
  }

  // Two soldiers of one company with the same name (a rifleman and a grenade variant) get the part of the
  // type name that tells them apart.
  cardLabel(c, cls) {
    const name = this.cardName(c);
    if (c.hero || c.heroSpawn || c.vehicle) return name;
    const twins = cls.filter(x => x !== c && x.company === c.company && !x.hero && !x.heroSpawn && !x.vehicle && this.cardName(x) === name);
    if (!twins.length) return name;
    const sets = twins.map(x => new Set(x.unit.name.toLowerCase().split('_'))),
      extra = c.unit.name.split('_').filter(p => p && sets.every(S => !S.has(p.toLowerCase())));
    return extra.length ? `${name} (${extra.join(' ')})` : name;
  }

  cardName(c) {
    return c.dummy && c.unit === c.dummy ? this.nameOf(c.company) : this.nameOf(c.unit);
  }

  trim(q) {
    const w = this.world,
      m = q.members[0];
    if (this.spawning || this.kept.has(q) || !m || q.side < 0 || q.side === w.wild || q.native || q.structure || m.structure || !(m.speed > 0)) return false;
    if (inCategory(m.type, 'HERO') || m.type.bool('Is_Named_Hero')) return false;
    // A company spawner takes no soldier slot; trimming it would lose its whole company. The soldiers it makes
    // are trimmed like any others.
    if (this.isDummy(m.type)) return false;
    if (m.foot) {
      const queued = this.conquest || this.noFootClass[q.side] ? 0 : this.respawns[q.side]?.length || 0;
      if (this.popUsed(q.side) + (this.spawningN[q.side] || 0) + queued <= this.fieldCap(q.side)) return false;
    } else {
      if (this.conquest || (m.kind !== 'VEHICLE' && m.kind !== 'AIR')) return false;
      let n = 0;
      for (const u of w.units) if (u.side === q.side && this.isGroundVehicle(u) && (u.kind === 'VEHICLE' || u.kind === 'AIR') && !u.squad?.native) n++;
      if (n <= this.vehicleCap(q.side)) return false;
    }
    this.discard(q);
    return true;
  }

  spawnKept(name, x, y, face, side) {
    const w = this.world;
    w.spawning = null;
    const made = w.spawn(name, x, y, face, side);
    for (const q of w.spawning || []) this.kept.add(q);
    return made;
  }

  probe(c, side) {
    if (c.dummy && c.unit === c.dummy) this.study(c.dummy, side);
  }

  // Learns which soldiers a company spawner makes without anyone seeing it: the spawner is spawned hidden
  // at the side's base, and whatever its script makes is read and removed before it is drawn.
  study(d, side) {
    if (!d || this.realTypes(d) || this.netClient) return;
    const seen = (this.probing ||= new Set()),
      key = d.name + '@' + side;
    if (seen.has(key)) return;
    seen.add(key);
    const w = this.world,
      h = this.home(side) || this.hq(side);
    if (!h) return seen.delete(key);
    const o = w.nearestOpen(h.x, h.y) || h;
    w.spawning = null;
    Promise.resolve(w.spawn(d.name, o.x, o.y, 0, side)).catch(() => null);
    for (const q of w.spawning || []) {
      this.kept.add(q);
      this.studied.add(q);
      for (const m of q.members) this.veil(m);
    }
  }

  // A company spawner has no body to show: it stays hidden and out of targeting until it is removed.
  veil(m) {
    if (!m || m.structure || !this.isDummy(m.type)) return;
    m.netHidden = true;
    m.untargetable = true;
    if (m.holder) m.holder.visible = false;
  }

  single(q) {
    if (q && this.isDummy(q.members[0]?.type)) this.singles.add(q);
    return q;
  }

  extra(q) {
    const b = this.bornOf.get(q);
    if (!b || !this.singles.has(b.by) || !q.members[0]) return false;
    const first = this.firstOf.get(b.by);
    if (!first || first === q || first.dead || !first.members.length) {
      this.firstOf.set(b.by, q);
      return false;
    }
    if (this.kept.has(q)) return false;
    this.discard(q);
    return true;
  }

  discard(q) {
    const w = this.world;
    q.scriptDespawned = true;
    q.forming = false;
    for (const u of q.members) {
      u.dead = u.gone = true;
      u.health = 0;
      u.target = null;
      w.unstamp(u);
      if (u.holder) w.scene.remove(u.holder);
    }
    q.members.length = 0;
  }

  botRespawnDelay(side) {
    const w = this.world;
    let own = 0,
      foe = 0;
    for (const p of w.points) {
      if (!p.reinforce || p.side < 0) continue;
      if (w.ally(p.side, side)) own++;
      else foe++;
    }
    return own < foe ? CATCHUP.delay : BOT_RESPAWN.delay;
  }

  reachOfClass(c) {
    return c.unit.num('Targeting_Max_Attack_Distance', 0) || this.statsOf(c).range || 0;
  }

  rocketsLeft(u) {
    if (!this.antiArmor(u) || !this.aiShooter(u)) return Infinity;
    const n = this.ammoOf.get(u);
    return n === undefined ? this.control.Rockets : n;
  }

  shotFired(s) {
    const u = s.from;
    if (u && this.body && this.mine(u)) this.muzzleFlash(s);
    if (u && !u.structure) this.stirMusic(MUSIC.shot, s.x, s.y);
    const BR = this.botRigs;
    if (BR && u) {
      BR.fired.set(u, this.world.time);
      BR.live.get(u)?.kick(KICK.heat);
    }
    if (!u || u.dead || s.w !== u.weapon || !this.antiArmor(u) || !this.aiShooter(u)) return;
    const left = Math.max(0, this.rocketsLeft(u) - 1);
    this.ammoOf.set(u, left);
    if (left <= 0 && !this.reloadOf.has(u)) this.reloadOf.set(u, this.world.time + this.control.Rocket_Reload);
  }

  reach(u) {
    if (this.body && (u === this.body || (this.rideQ && u.squad === this.rideQ))) return REACH;
    return u.kind === 'INFANTRY' || u.kind === 'VEHICLE' ? STRAY : 0;
  }

  parked(u, dt) {
    const w = this.world;
    u.path.length = 0;
    u.target = null;
    u.v = 0;
    w.setAnim(u, 'idle');
    if (!u.flies) u.z = u.scriptZ ?? heightAt(w.terrain, u.x, u.y) + u.lift + u.hoverZ;
    else {
      const g = heightAt(w.terrain, u.x, u.y) + Math.min(u.lift || 0, 6);
      u.z = u.z > g ? Math.max(g, u.z - 50 * dt) : g;
      u.grounded = u.z <= g + 0.5;
    }
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.rotation.z = u.heading + Math.PI / 2;
    w.show(u, dt);
  }

  pilotStep(u, dt) {
    // (a craft with handling of its own, e.g. one flown down from a space battle, see orbitflight.js, flies by it)
    if (u.pilot === this.A) return u.handling && !this.A.land ? u.handling.step(u, dt, this) : this.airStep(u, dt);
    const w = this.world,
      P = u.pilot;
    u.path.length = 0;
    u.target = null;
    let f = P.f,
      s = P.s;
    const l = Math.hypot(f, s);
    if (l > 1) {
      f /= l;
      s /= l;
    }
    const mel = this.meleeOf(u),
      sw = mel ? this.swingStep(u, P, dt) : null;
    if (!mel && this.swing) this.swing = null;
    this.melee = mel;
    u.blockBoost = mel && P.zoom && !sw ? MELEE.guard : undefined;
    const aiming = mel ? !!sw || P.zoom || P.fire : P.fire || P.zoom;
    const sp =
      u.speed *
      (sw ? MELEE.slow : mel && P.zoom ? MELEE.guardSlow : mel && P.fire ? 1 : P.run && f > 0 && !aiming ? this.control.Sprint_Speed : P.zoom ? this.control.Aim_Speed : aiming ? this.control.Hip_Speed : 1) *
      (P.crouch ? (this.rig ? 0.38 : 0.45) : 1),
      cy = Math.cos(P.yaw),
      sy = Math.sin(P.yaw),
      need = (u.need & ~3) | 1;
    let dx = (cy * f + sy * s) * sp * dt,
      dy = (sy * f - cy * s) * sp * dt;
    if (P.dodge) {
      P.dodge = false;
      if (w.time >= this.dodgeAt + this.control.Dodge_Delay && P.h <= 0) {
        this.dodgeAt = w.time;
        const l = Math.hypot(f, s) || 1,
          mf = f || s ? f / l : 0,
          ms = f || s ? s / l : 1;
        if (this.rig && this.cfg.rig !== false) P.dash = { t: 0, dur: DODGE.roll, roll: true, x: cy * mf + sy * ms, y: sy * mf - cy * ms };
        else {
          P.dash = { t: DODGE.time, x: cy * mf + sy * ms, y: sy * mf - cy * ms };
          this.dip = Math.max(this.dip, this.eye * 0.35);
        }
      }
    }
    if (P.dash?.roll) {
      // Moves along the roll's own travel: a fast dive, a slower roll, the get-up.
      const D = P.dash,
        k0 = D.t / D.dur;
      D.t = Math.min(D.dur, D.t + dt);
      const v = u.speed * DODGE.dist * (rollTravel(D.t / D.dur) - rollTravel(k0));
      dx = D.x * v;
      dy = D.y * v;
      if (D.t >= D.dur) P.dash = null;
    } else if (P.dash) {
      const v = u.speed * DODGE.speed * dt;
      dx = P.dash.x * v;
      dy = P.dash.y * v;
      if ((P.dash.t -= dt) <= 0) P.dash = null;
    }
    let go = 0;
    if (dx || dy) {
      const x0 = u.x,
        y0 = u.y;
      if (this.walkable(u.x + dx, u.y, need)) u.x += dx;
      if (this.walkable(u.x, u.y + dy, need)) u.y += dy;
      go = Math.hypot(u.x - x0, u.y - y0);
    }
    {
      const fp = this.third === false && !mel,
        tw = (aiming || fp) && !mel;
      const ws = !!(sw && go && sw.clip);
      let want = sw ? sw.face : P.yaw;
      if (go && (!sw || ws)) {
        const md = Math.atan2(dy, dx),
          face = ws ? sw.face : P.yaw,
          rel = wrap(md - face);
        // With the full-body rig the hips turn well into a sideways move (the legs take a diagonal step instead of a
        // crab shuffle) and the chest twists back to the aim; moving mostly backwards they turn the other way, so
        // the legs backpedal straight.
        const turnIn = this.rig && !ws ? HIP_TURN : 1,
          back = this.rig && !ws && Math.abs(rel) > Math.PI / 2 + 0.1,
          twist = back ? rel - Math.sign(rel) * Math.PI : rel;
        want = ws || aiming || fp ? (!this.rig && Math.abs(rel) > 2.2 ? face : face + Math.max(-turnIn, Math.min(turnIn, twist))) : md;
      }
      const da = wrap(want - u.heading),
        st = (sw ? MELEE.turn : 10) * dt;
      u.heading += Math.abs(da) <= st ? da : Math.sign(da) * st;
      this.twist.want = ws ? Math.max(-1.1, Math.min(1.1, wrap(sw.face - u.heading))) : tw ? Math.max(-1.1, Math.min(1.1, wrap(P.yaw - u.heading))) : 0;
      this.twist.pitch = tw ? Math.max(AIM_PITCH.min, Math.min(AIM_PITCH.max, this.pitch)) : 0;
      this.twist.raise = fp ? AIM_PITCH.raise : 0;
    }
    if (P.jump && P.h <= 0) P.vz = JUMP;
    P.jump = false;
    if (P.h > 0 || P.vz > 0) {
      P.vz -= GRAVITY * dt;
      P.h = Math.max(0, P.h + P.vz * dt);
      if (P.h <= 0) {
        this.dip = Math.max(this.dip, Math.min(this.eye * 0.3, -P.vz * 0.03));
        P.vz = 0;
      }
    }
    u.z = heightAt(w.terrain, u.x, u.y) + P.h;
    u.v = dt > 0 ? go / dt : 0;
    const wpn = u.weapon;
    let shooting = false;
    const S = SPREAD,
      want = (P.h > 0 ? S.air : P.run && go ? S.run : go ? S.walk : S.still) * (P.crouch ? S.crouch : 1) * (P.zoom ? (this.role === 'scout' ? SCOPE.spread : S.zoom) : 1);
    if (mel) shooting = !!sw;
    else if (wpn) {
      wpn.cooldown -= dt;
      if (P.fire && P.spot && this.canFire()) {
        shooting = true;
        this.jitter(u);
        const L = this.lockK >= 1 && this.lockT && !this.lockT.dead ? this.lockT : null;
        w.burst(u, L || this.spot, wpn, dt);
      } else if (P.fire && !this.canFire()) this.denied();
    }
    updateSpread(this, want, shooting, dt);
    const has = K => animReady(u.type, K),
      fp = this.third === false && !mel;
    let kind;
    const walkSwing = !!(sw && go && sw.clip);
    this.twist.swing = walkSwing ? sw : null;
    this.twist.overlay = walkSwing || (!mel && ((go && (shooting || aiming)) || fp) && !(go && has('FIRE_MOVE')) && has('ATTACKIDLE'));
    if (walkSwing) kind = P.run && has('MOVE') ? 'move' : has('WALKMOVE') ? 'WALKMOVE' : 'move';
    else if (sw) {
      kind = 'attack';
      this.holdSwing(u, sw);
    } else if (go) kind = shooting || aiming ? (has('FIRE_MOVE') ? 'FIRE_MOVE' : has('WALKMOVE') ? 'WALKMOVE' : 'move') : P.crouch && has('CROUCHMOVE') ? 'CROUCHMOVE' : 'move';
    else if (shooting) kind = 'attack';
    else if (aiming || fp) kind = has('ATTACKIDLE') ? 'attack' : 'idle';
    else kind = P.crouch && has('CROUCHIDLE') ? 'CROUCHIDLE' : 'idle';
    w.setAnim(u, kind);
    if (go) w.moveRate(u);
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.rotation.z = u.heading + Math.PI / 2;
    w.show(u, dt);
  }

  spend(side, n, u = null) {
    const T = this.tickets,
      w = this.world,
      C = this.conquest;
    if (C?.ready) {
      if (u) {
        const P = C.pools.get(C.byUnit.get(u));
        if (P && P.lives > 0) P.lives--;
      } else {
        let best = null;
        for (const P of C.pools.values()) if (P.side === side && P.lives > 0 && (!best || P.lives > best.lives)) best = P;
        if (best) best.lives = Math.max(0, best.lives - n);
      }
      this.conquestTally();
      return;
    }
    if (!T || T[side] <= 0) return;
    this.setTickets(side, Math.max(0, T[side] - n));
  }

  ticketTeam(s) {
    const t = this.world.team?.[s];
    return t === undefined ? 's' + s : t;
  }

  // Something a mode's script says to everyone, or to the team of one side; the host's page passes it on.
  announceTo(side, text, tone, detail) {
    this.game.shooterNet?.announce(side, text, tone, detail);
    if (side === null || side === this.me || this.world.ally(side, this.me)) this.announce(detail ? `${text} - ${detail}` : text, tone);
  }

  // Gives a side's team its tickets, and shows them from now on.
  grantTickets(side, amount) {
    if (this.benchN) return;
    this.showTickets();
    this.setTickets(side, amount);
    this.ticketStart = Math.max(this.ticketStart, amount);
  }

  showTickets() {
    if (this.tickets) return;
    this.tickets = this.game.factions.map(() => 0);
    this.ticketBar();
  }

  // What the host of a multiplayer battle says is left.
  takeTickets(amounts, start) {
    this.showTickets();
    this.tickets = amounts.map(amount => +amount || 0);
    if (start > 0) this.ticketStart = start;
  }

  // A soldier or vehicle fell: the script decides what that costs. In a conquest its own company pays.
  reportCasualty(u) {
    const modes = this.game.scripts?.host?.modes;
    if (!modes || u.side < 0 || u.side >= this.game.factions.length || u.structure) return;
    this.casualty = this.conquest?.ready ? u : null;
    modes.casualty(this.world.sidePlayers[u.side], u.foot ? 'Soldier' : 'Vehicle', u.type);
    this.casualty = null;
  }

  setTickets(side, v) {
    const k = this.ticketTeam(side);
    for (let s = 0; s < this.tickets.length; s++) if (this.ticketTeam(s) === k) this.tickets[s] = v;
  }

  // The faction of a side as the game names it.
  sideName(side) {
    const name = this.game.factions[side];
    return db.t(db.faction(name)?.str('Text_ID') || '') || name || ownText('Side {side}', { side });
  }

  teamTickets() {
    const T = this.tickets,
      g = this.game,
      out = [],
      seen = new Map();
    if (!T) return out;
    for (let s = 0; s < T.length; s++) {
      const k = this.ticketTeam(s);
      let e = seen.get(k);
      if (!e) {
        e = { team: k, side: s, names: [], t: T[s], mine: false };
        seen.set(k, e);
        out.push(e);
      }
      const displayName = this.sideName(s);
      if (!e.names.includes(displayName)) e.names.push(displayName);
      if (s === this.me) e.mine = true;
    }
    for (const e of out) e.label = e.names.join(' / ');
    return out;
  }

  nominalSoldiers(t, depth = 0) {
    const list = t.list('Company_Units');
    if (!list.length || depth > 3) return 1;
    let n = 0;
    for (const name of list) {
      const k = db.type(name);
      if (!k || inCategory(k, 'HERO') || k.bool('Is_Named_Hero')) continue;
      n += k.has('Company_Units') ? this.nominalSoldiers(k, depth + 1) : Math.max(1, k.list('Squad_Units').length || 1);
    }
    return Math.max(1, n);
  }

  leafTypes(t, depth = 0) {
    const out = [];
    for (const name of t.list('Company_Units')) {
      const k = db.type(name);
      if (!k) continue;
      if (k.has('Company_Units') && depth < 3) out.push(...this.leafTypes(k, depth + 1));
      else out.push(k);
    }
    return out;
  }

  addCompanyPool(gid, type, side) {
    if (!type || isHeroCompany(type)) return false;
    const infantry = this.leafTypes(type).filter(unit =>
      walksFoot(unit) && !inCategory(unit, 'HERO') && !inCategory(unit, 'STRUCTURE') &&
      unit.tag !== 'GroundStructure' && !unit.bool('Is_Named_Hero')
    );
    if (!infantry.length) return false;
    const units = infantry.map(unit => this.isDummy(unit) ? this.realOf(unit) || unit : unit);
    const size = this.nominalSoldiers(type);
    this.conquest.pools.set(gid, {
      gid, side, type, units, dummy: this.isDummy(infantry[0]) ? infantry[0] : null,
      lives: Math.round(size * this.conquestMult()), size, alive: 0, pending: 0
    });
    return true;
  }

  trainCompany(gid, type, side) {
    if (!this.conquest?.ready || !this.addCompanyPool(gid, type, side)) return false;
    this.conquestTally();
    this.ticketStart = Math.max(this.ticketStart, ...this.tickets);
    return true;
  }

  conquestSetup() {
    const C = this.conquest,
      cb = this.game.setup.campaign,
      book = this.game.invasionBook;
    if (!C || C.ready || !cb || !book || book.pending) return;
    this.showTickets();
    for (const force of [cb.attacker, ...defendingForces(cb)]) {
      for (const record of force.units || []) this.addCompanyPool(record.gid, db.type(record.type), force.side);
    }
    // A company supplies either Battlefront respawns or a whole RTS drop.
    // Keep its campaign record until a soldier actually deploys.
    for (const record of book.waiting) {
      if (!C.pools.has(record.gid)) continue;
      const ready = this.world.ready[record.side];
      const index = ready.indexOf(record.type);
      if (index >= 0) ready.splice(index, 1);
    }
    C.ready = true;
    C.start = new Map();
    this.conquestMap();
    this.conquestTally();
    for (let s = 0; s < this.tickets.length; s++) C.start.set(s, this.tickets[s]);
    this.ticketStart = Math.max(1, ...this.tickets);
    this.crewVehicles();
  }

  claimFor(q, gid) {
    const C = this.conquest;
    if (!C) return;
    const P = C.pools.get(gid);
    if (P) P.deployed = true;
    for (const m of q.mates ? q.mates.flatMap(x => x.members) : q.members)
      if (!C.byUnit.has(m)) {
        C.byUnit.set(m, gid);
        if (P && !m.dead) P.alive++;
      }
  }

  // Once it is known what a company's spawner brings, the company gets its real size, landed or not: the data lists one
  // spawner, so it started as one soldier, and it is worth every soldier it holds. One that brings vehicles lives as
  // long as they do: every vehicle counts once, those that have not landed yet come down like any other vehicle
  // company, and it has no soldiers to deploy.
  sortSpawnerCompanies() {
    const { pools, vehicleCompanies } = this.conquest,
      book = this.game.invasionBook;
    for (const pool of [...pools.values()]) {
      if (!pool.dummy || pool.members) continue;
      const members = this.fullCompany(this.leafTypes(pool.type), pool.side);
      if (!members) continue;
      pool.members = members;
      const { gid, side } = pool;
      if (!members.some(type => this.isVehicleType(type))) {
        const extra = Math.max(0, members.length - pool.size),
          lives = Math.round(extra * this.conquestMult());
        pool.size += extra;
        pool.lives += lives;
        this.raiseStart(side, lives);
        continue;
      }
      this.raiseStart(side, members.length - pool.lives);
      pools.delete(gid);
      vehicleCompanies.set(gid, { gid, side, size: members.length, units: new Set() });
      const record = book.waiting.find(waiting => waiting.gid === gid && !waiting.vehicles);
      if (!record) continue;
      record.vehicles = members.slice();
      (book.vehicleSizes ||= new Map()).set(gid, members.length);
    }
  }

  // What a team started with, corrected when one of its companies turns out bigger or smaller than its data said.
  raiseStart(side, amount) {
    const { start } = this.conquest;
    for (const other of start?.keys() || []) if (this.ticketTeam(other) === this.ticketTeam(side)) start.set(other, start.get(other) + amount);
    if (start) this.ticketStart = Math.max(1, ...start.values());
  }

  // Every squad that came from a company spawner, also through a spawner it made.
  companySquads(spawner) {
    return (this.madeBy.get(spawner) || []).flatMap(squad => [squad, ...this.companySquads(squad)]);
  }

  conquestMap() {
    const C = this.conquest,
      book = this.game.invasionBook;
    if (!C?.ready || !book) return;
    this.sortSpawnerCompanies();
    for (const [gid, squads] of book.companies) {
      const pool = C.pools.get(gid),
        vehicleCompany = C.vehicleCompanies.get(gid);
      if (!pool && !vehicleCompany) continue;
      for (const squad of squads || []) {
        // A company that arrives as a spawner: the units its script made belong to the same company.
        for (const unit of [squad, ...this.companySquads(squad)].flatMap(part => part.members)) {
          if (this.isDummy(unit.type)) continue;
          if (!C.byUnit.has(unit)) C.byUnit.set(unit, gid);
          vehicleCompany?.units.add(unit);
        }
      }
    }
  }

  conquestMult() {
    return this.companyLives || CONQUEST.mult;
  }

  conquestTally() {
    const C = this.conquest,
      w = this.world,
      T = this.tickets;
    if (!C?.ready || !T) return;
    for (const P of C.pools.values()) P.alive = 0;
    const cars = new Map();
    for (const u of w.units) {
      if (u.dead || u.gone) continue;
      const P = C.pools.get(C.byUnit.get(u));
      if (P) P.alive++;
      else if (u.side >= 0 && (C.vehicleCompanies.has(C.byUnit.get(u)) || (u.squad && this.crewed.has(u.squad) && u === u.squad.members[0])))
        cars.set(u.side, (cars.get(u.side) || 0) + 1);
    }
    const cb = this.game.setup.campaign,
      teams = new Set([this.ticketTeam(cb.attacker.side), this.ticketTeam(cb.defender.side)]),
      sum = new Map();
    for (let s = 0; s < T.length; s++) {
      const k = this.ticketTeam(s);
      if (!teams.has(k)) continue;
      let n = cars.get(s) || 0;
      if (!w.planetary?.cutOff(s)) {
        n += this.incomingVehicles(s);
        for (const record of this.game.invasionBook?.waiting || []) if (record.side === s && record.vehicles) n += record.vehicles.length;
      }
      for (const pool of C.pools.values()) if (pool.side === s) n += w.planetary?.cutOff(s) ? pool.alive : pool.lives;
      sum.set(k, (sum.get(k) || 0) + n);
    }
    for (let s = 0; s < T.length; s++) if (sum.has(this.ticketTeam(s))) T[s] = sum.get(this.ticketTeam(s));
  }

  // A pool's soldiers, with its spawner swapped for the soldiers its script was seen to make.
  // Vehicles it makes are nobody to deploy as, nor to crew another vehicle with.
  poolUnits(P) {
    if (!P.dummy) return P.units;
    const real = this.realTypes(P.dummy);
    return real ? [...new Set([...P.units, ...real])].filter(unit => !this.isDummy(unit) && walksFoot(unit)) : P.units;
  }

  conquestClasses(side) {
    if (this.world.planetary?.cutOff(side) || this.world.planetary?.surface) return [];
    const C = this.conquest,
      out = [];
    if (!C?.ready) return out;
    for (const P of C.pools.values()) {
      if (P.side !== side) continue;
      const spare = Math.min(P.lives, P.size) - P.alive - P.pending;
      if (spare <= 0) continue;
      const units = this.poolUnits(P);
      if (!units.length) continue;
      for (const [, c] of this.splitCard({ company: P.type, foot: true, cost: 0, gid: P.gid, spare, dummy: P.dummy }, units, units[0])) out.push(c);
    }
    return out;
  }

  crewType(side) {
    const C = this.conquest;
    for (const P of C?.pools.values() || []) {
      if (P.side !== side) continue;
      const k = this.poolUnits(P).find(u => !this.isDummy(u));
      if (k) return k;
    }
    // A side that came with vehicles only: a soldier it has on the field, else the cheapest its faction trains.
    const soldier = this.world.units.find(unit => unit.side === side && !unit.dead && unit.foot && !unit.structure && walksFoot(unit.type) &&
      !this.isDummy(unit.type) && !this.isHeroType(unit.type));
    if (soldier) return soldier.type;
    const faction = String(this.game.factions[side] || '').toUpperCase();
    let best = null,
      bc = Infinity;
    for (const t of db.types.values()) {
      if (!t || !t.str || !t.has('Company_Units') || isHeroCompany(t)) continue;
      const aff = t.list('Affiliation').map(a => a.toUpperCase());
      if (!aff.includes(faction)) continue;
      const k = this.leafTypes(t).find(x => walksFoot(x) && !inCategory(x, 'HERO') && !x.bool('Is_Named_Hero') && !this.isDummy(x));
      if (!k) continue;
      const c = costOf(t, this.game.factions[side]) || 0;
      if (c < bc) {
        bc = c;
        best = k;
      }
    }
    return best;
  }

  async crewVehicles() {
    const C = this.conquest,
      w = this.world;
    if (!C) return;
    let n = 0;
    for (const q of [...this.crewed]) {
      const v = q.members[0];
      if (!v || v.dead || q.crew.in || C.crewed.has(q) || q.side < 0 || n >= CONQUEST.crewMax) continue;
      if (w.planetary?.cutOff(q.side)) continue;
      C.crewed.add(q);
      const t = this.crewType(q.side);
      if (!t) continue;
      n++;
      this.spawning = true;
      const sq = await w.spawn(t.name, v.x, v.y, v.heading, q.side);
      this.spawning = false;
      const u = sq && sq.members[0];
      if (!u || v.dead || q.crew.in) {
        if (u) this.trimNow(sq);
        continue;
      }
      this.board(u, q);
    }
  }

  trimNow(q) {
    const w = this.world;
    for (const u of q.members) {
      u.dead = u.gone = true;
      u.health = 0;
      if (u.holder) w.scene.remove(u.holder);
    }
    q.members.length = 0;
  }

  // What each company spawner was seen to make, for clients, which run no scripts: [spawner, [soldier, count]...].
  netDummyRows() {
    if (!this.dummyOf.size) return null;
    return [...this.dummyOf].map(([t, L]) => [t.name, ...[...L].map(([k, n]) => [k.name, n])]);
  }

  learnNet(rows) {
    for (const row of rows) {
      const t = Array.isArray(row) && db.type(String(row[0]));
      if (!t) continue;
      const L = new Map();
      for (const [name, n] of row.slice(1)) {
        const k = db.type(String(name));
        if (k) L.set(k, +n || 1);
      }
      if (L.size) this.dummyOf.set(t, L);
    }
  }

  netClassRows() {
    const C = this.conquest,
      out = {};
    if (!C?.ready) return null;
    for (const P of C.pools.values()) {
      const spare = Math.min(P.lives, P.size) - P.alive - P.pending;
      if (this.world.planetary?.cutOff(P.side) || spare <= 0) continue;
      const units = this.poolUnits(P);
      if (!units.length) continue;
      for (const [, c] of this.splitCard({ company: P.type, foot: true, cost: 0, gid: P.gid, spare, dummy: P.dummy }, units, units[0])) (out[P.side] ||= []).push([P.type.name, c.unit.name, spare, P.gid]);
    }
    return out;
  }

  conquestHolds(winner) {
    const C = this.conquest,
      cb = this.game.setup.campaign;
    if (!C?.ready || winner === null || winner === undefined) return false;
    const losers = (winner === cb.attacker.side ? defendingForces(cb) : [cb.attacker]).map(force => force.side);
    return losers.some(loser => {
      if (this.world.planetary?.cutOff(loser)) return false;
      if (this.game.invasionBook?.vehicles?.nextDrop(loser)) return true;
      for (const P of C.pools.values()) if (P.side === loser && P.lives > P.alive && this.points(loser).length) return true;
      return false;
    });
  }

  conquestOutcome(out) {
    const C = this.conquest;
    if (!C?.ready || !out || !Array.isArray(out.alive)) return;
    const alive = new Set(out.alive);
    const campaign = this.world.planetary;
    for (const P of C.pools.values()) {
      const stranded = campaign?.stranded && P.side === campaign.attacker && (P.deployed || !out.reserves?.includes(P.gid));
      if (stranded ? P.alive > 0 : P.lives > 0) alive.add(P.gid);
      else alive.delete(P.gid);
    }
    for (const company of C.vehicleCompanies.values()) {
      if (this.vehicleCompanyHolds(company)) alive.add(company.gid);
      else alive.delete(company.gid);
    }
    if (out.reserves) out.reserves = out.reserves.filter(id => !C.pools.get(id)?.deployed);
    // Local recruits have no fleet or garrison id yet.
    for (const record of this.game.invasionBook?.trained || []) alive.delete(record.gid);
    out.alive = [...alive];
  }

  // Whether enough of a vehicle company is left, on the field, on its way down or not sent yet, to stay a company.
  vehicleCompanyHolds({ gid, side, size, units }) {
    const book = this.game.invasionBook;
    this.conquestMap();
    let left = 0;
    for (const unit of units) if ((!unit.dead || unit.retreated) && unit.side === side) left++;
    for (const record of book.waiting) if (record.gid === gid) left += record.vehicles?.length || 0;
    for (const [transport, id] of book.transports)
      if (id === gid && (transport.recalled || (transport.stage === 'land' && !transport.craft.dead))) left += transport.vehicleMembers?.length || 0;
    return left > 0 && left / size >= db.constants.num('Transport_Refill_Threshold', 0.5);
  }

  // A team's units still in the fight, and whether more of them are on their way down.
  standing(side) {
    const w = this.world,
      team = w.team[side];
    return w.units.filter(u => !u.dead && !u.gone && u.side >= 0 && w.team[u.side] === team && !u.structure && u.speed > 0 && !u.squad?.native).length;
  }

  arriving(side) {
    const w = this.world,
      team = w.team[side];
    return w.transports.some(t => t.stage === 'land' && w.team[t.side] === team) || w.team.some((other, s) => other === team && (this.spawningN[s] || 0) > 0);
  }

  // In a last stand (a team out of reinforcements), where a unit goes: the nearest foe standing that is not cloaked.
  huntGoal(u) {
    if (!this.finalStand) return null;
    const w = this.world;
    let best = null,
      bd = Infinity;
    for (const e of w.units) {
      if (e.dead || e.gone || e.inside || e.cloaked || e.side < 0 || e.structure || e.squad?.native || !w.enemy(u, e)) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best ? { x: best.x, y: best.y } : null;
  }

  // Whether a Galactic Conquest battle is down to a team without reinforcements.
  get conquestStand() {
    return this.finalStand && !!this.game.setup.campaign;
  }

  // Where a unit goes then: to the nearest foe or the nearest post its side does not hold safely, whichever is closer.
  standGoal(u) {
    const w = this.world,
      team = this.teamOf.get(u),
      away = place => Math.hypot(place.x - u.x, place.y - u.y),
      held = post => post.side >= 0 && w.ally(post.side, u.side),
      safe = post => held(post) && (post.taker === -1 || (post.taker >= 0 && w.ally(post.taker, u.side)));
    let nearest = null;
    for (const post of w.points) {
      if (post.locked || safe(post) || (team && !this.canGo(team, post))) continue;
      if (!nearest || away(post) < away(nearest)) nearest = post;
    }
    const foe = team?.pushFoe > w.time ? null : this.huntGoal(u);
    if (foe && (!nearest || away(foe) < away(nearest))) return foe;
    return nearest || this.tactics.lastContact(u) || this.patrolGoal(u, w.points.filter(held));
  }

  // With nothing to take and nobody in sight, the teams walk from one of their posts to the next.
  patrolGoal(u, posts) {
    if (!posts.length) return this.points(u.side)[0] || null;
    const turn = this.teamOf.get(u)?.n ?? this.world.units.indexOf(u);
    return posts[(turn + Math.floor(this.world.time / PATROL_TIME)) % posts.length];
  }

  ticketBar() {
    const e = (this.ticketEl = document.createElement('div'));
    e.className = 'sh-tickets';
    this.screensDrawn = -1;
    document.body.appendChild(e);
  }

  drawTickets(container = this.ticketEl, teams = null) {
    if (!container) return;
    teams ??= this.teamTickets();
    const key = teams.map(team => `${team.mine ? 1 : 0}${team.label}:${team.t}`).join('|');
    if (container.ticketKey === key) return;
    container.ticketKey = key;
    container.replaceChildren(
      ...teams.map(team => {
        const faction = document.createElement('span'),
          count = document.createElement('b');
        if (team.mine) faction.className = 'mine';
        faction.textContent = team.label;
        count.textContent = String(team.t);
        faction.appendChild(count);
        return faction;
      })
    );
  }

  skill(side) {
    if (side === this.me || this.world.ally(side, this.me)) return SKILL.normal;
    const d = String(this.game.players[side]?.difficulty || 'normal').toLowerCase();
    return /easy/.test(d) ? SKILL.easy : /hard/.test(d) ? SKILL.hard : SKILL.normal;
  }

  hook() {
    const w = this.world,
      order = w.order,
      advance = w.advance;
    const pace = w.paceOf;
    w.paceOf = unit => {
      const normal = pace.call(w, unit);
      const state = unit.foot && this.bots.get(unit);
      if (!state || !this.isBot(unit.squad)) return normal;
      if (state.sprintUntil > w.time) return normal * 1.18;
      return state.mode === 'fight' && !this.meleeOf(unit) ? normal * 0.94 : normal;
    };
    w.advance = sq => {
      if (this.isBot(sq) && this.bots.has(sq.members[0])) {
        sq.advance = w.time + 1.5;
        return;
      }
      return advance.call(w, sq);
    };
    w.order = (sq, x, y, facing = null, exact = false) => {
      if (!this.raw && sq.direct) return true;
      if (!this.raw && sq.crew && !sq.held && !sq.noAI && !this.playerHeld(sq)) {
        if (this.tactics.trips.has(sq.members[0])) return true;
        const vs = this.vstate.get(sq);
        if (vs && w.time < vs.halt) {
          vs.later = [x, y];
          return true;
        }
      }
      if (!this.raw && this.isBot(sq)) {
        if (this.teamOf.has(sq.members[0])) return true;
        const st = this.bots.get(sq.members[0]);
        if (st && (st.mode === 'cover' || st.mode === 'fight' || st.mode === 'retreat') && w.time < st.until) {
          st.later = [x, y, facing, exact];
          return true;
        }
        const u = sq.members[0];
        if (!exact && Math.hypot(x - u.x, y - u.y) > SPREAD_OUT.far) {
          let o = this.offsets.get(sq);
          if (!o) {
            const r = SPREAD_OUT.min + Math.random() * (SPREAD_OUT.max - SPREAD_OUT.min),
              a = Math.random() * Math.PI * 2;
            this.offsets.set(sq, (o = { x: Math.cos(a) * r, y: Math.sin(a) * r }));
          }
          const p = w.nearestOpen(x + o.x, y + o.y, (u.need & ~3) | 1);
          if (p) {
            x = p.x;
            y = p.y;
          }
        }
      }
      return order.call(w, sq, x, y, facing, exact);
    };
  }

  meleeOf(u) {
    if (!u || !u.foot || !u.weapon || u.structure || u.flies) return false;
    const M = (this.meleeTypes ||= new Map()),
      t = u.type;
    let m = M.get(t);
    if (m === undefined) {
      const r = t.num('Targeting_Max_Attack_Distance', 0) || u.weapon.reach || 0;
      M.set(t, (m = inCategory(t, 'MELEEUNIT') || (r > 0 && r < SHORT.range)));
    }
    if (m) animReady(t, 'ATTACK');
    return m;
  }

  meleeReach(u) {
    return Math.max(8, (u.range || u.weapon.reach || 20) * MELEE.reach);
  }

  meleeTarget(u, reach, cone, face) {
    const w = this.world;
    let best = null,
      score = Infinity;
    for (const e of w.foesNear(u.x, u.y, reach + 40)) {
      if (e === u || e.dead || e.inside || airborne(e) || e.side < 0 || e.untargetable || e.limbo || !w.enemy(u, e)) continue;
      const dx = e.x - u.x,
        dy = e.y - u.y,
        d = Math.hypot(dx, dy) - Math.max(0, e.hitRadius || 0);
      if (d > reach) continue;
      const rel = Math.abs(wrap(Math.atan2(dy, dx) - face));
      if (rel > cone) continue;
      const k = d / reach + rel / cone;
      if (k < score) {
        score = k;
        best = e;
      }
    }
    return best;
  }

  swingStep(u, P, dt) {
    const w = this.world,
      wp = u.weapon,
      now = w.time;
    wp.cooldown -= dt;
    let S = this.swing;
    if (S && S.u !== u) S = this.swing = null;
    if (S && P.fire && now >= S.t0 + (S.end - S.t0) * MELEE.queue) this.swingQueued = true;
    if (S && !S.struck && now >= S.hit) {
      S.struck = true;
      this.strike(u, S);
    }
    if (S && now >= S.end) {
      this.comboAt = S.last ? -99 : now;
      this.comboIdx = S.idx;
      S = this.swing = null;
    }
    if (!S && this.swingQueued && now - (this.comboAt ?? -99) > MELEE.combo) this.swingQueued = false;
    if (!S && (P.fire || this.swingQueued) && wp.cooldown <= 0 && !P.dash) {
      this.swingQueued = false;
      S = this.startSwing(u, P);
    }
    if (S && S.dash > 0) {
      const t = S.target,
        stop = this.meleeReach(u) * 0.55;
      S.dash -= dt;
      if (t && !t.dead) {
        const dx = t.x - u.x,
          dy = t.y - u.y,
          l = Math.hypot(dx, dy) || 1,
          d = l - Math.max(0, t.hitRadius || 0);
        S.face = Math.atan2(dy, dx);
        if (d > stop) {
          const step = Math.min(d - stop, S.lungeV * dt),
            need = (u.need & ~3) | 1;
          if (this.walkable(u.x + (dx / l) * step, u.y, need)) u.x += (dx / l) * step;
          if (this.walkable(u.x, u.y + (dy / l) * step, need)) u.y += (dy / l) * step;
        } else S.dash = 0;
      } else S.dash = 0;
    }
    return S;
  }

  holdSwing(u, S) {
    if (!S.clip || (u.anim && u.anim.anim === S.clip && u.once === 'attack')) return;
    const w = this.world;
    u.anim = new AnimState(u.inst, S.clip, { loop: false, speed: S.rate, time: Math.max(0, Math.min(S.clip.duration - 1e-4, (w.time - S.t0) * S.rate)) });
    u.once = 'attack';
    u.onceKind = 'ATTACK';
    u.onceEnd = S.end;
    u.animKind = '~';
  }

  startSwing(u, P) {
    const w = this.world,
      wp = u.weapon,
      now = w.time,
      idx = now - (this.comboAt ?? -99) < MELEE.combo ? (this.comboIdx ?? -1) + 1 : 0,
      reach = this.meleeReach(u),
      target = this.meleeTarget(u, reach * MELEE.seek, MELEE.cone, P.yaw);
    let n = 1;
    const played = w.oneShot(u, 'ATTACK', 'attack', vs => vs[idx % (n = vs.length)]),
      dur = played ? Math.max(0.2, u.onceEnd - now) : Math.max(0.35, (wp.recharge || 1) * MELEE.fallback),
      near = target ? Math.hypot(target.x - u.x, target.y - u.y) - Math.max(0, target.hitRadius || 0) : 0;
    wp.cooldown = (wp.recharge || 1) * w.fireDelay(u);
    return (this.swing = {
      u,
      clip: played && u.anim ? u.anim.anim : null,
      rate: played && u.anim ? u.anim.speed || 1 : 1,
      t0: now,
      end: now + dur,
      hit: now + dur * MELEE.hitAt,
      idx,
      last: n > 1 && idx % n === n - 1,
      target,
      face: target ? Math.atan2(target.y - u.y, target.x - u.x) : P.yaw,
      dash: target && near > reach * 0.7 ? MELEE.lungeTime : 0,
      lungeV: Math.max(u.speed * MELEE.lunge, (near - reach * 0.55) / MELEE.lungeTime),
      struck: false
    });
  }

  strike(u, S) {
    const w = this.world,
      wp = u.weapon,
      reach = this.meleeReach(u);
    let t = S.target;
    const fits = e => {
      if (!e || e.dead || e.inside) return false;
      const d = Math.hypot(e.x - u.x, e.y - u.y) - Math.max(0, e.hitRadius || 0);
      return d <= reach && Math.abs(wrap(Math.atan2(e.y - u.y, e.x - u.x) - u.heading)) <= MELEE.cone * 1.2;
    };
    if (!fits(t)) t = this.meleeTarget(u, reach, MELEE.cone, u.heading);
    if (!t) {
      const A = this.game.audio;
      if (A) {
        A.forceNext = true;
        A.play(weaponFireSound(u.type, wp), u.x, u.y);
      }
      return;
    }
    const n = w.shots.length;
    w.fire(u, t, wp);
    const shot = w.shots.length > n ? w.shots[w.shots.length - 1] : null;
    if (shot && S.last) {
      shot.damage *= MELEE.finisher;
      shot.finisher = true;
    }
    this.shake = Math.max(this.shake, MELEE.shake * (S.last ? 1.6 : 1));
    this.dip = Math.max(this.dip, this.eye * MELEE.dip);
  }

  deployHint(q, lead, moving) {
    if (!lead.needsDeploy || !lead.weapon || this.netClient) return;
    const w = this.world;
    if (w.time < (this.deployHintAt || 0)) return;
    const i = q.abilities.filter(a => !/^(SELL|SPREAD_OUT)$/.test(a.def.kind)).findIndex(a => a.def.kind === 'DEPLOY'),
      key = i >= 0 && i < 3 ? this.keyText('SHOOTER_ABILITY_' + (i + 1)) : '';
    let text = '';
    if (lead.setup && moving) text = lead.deployed ? key ? ownText('Deployed - {key} to pack up and drive', { key }) : ownText('Deployed - pack up and drive') : ownText('Deploying');
    else if (!lead.setup && !lead.deployed && this.fire) text = key ? ownText('{key} to deploy before firing', { key }) : ownText('Deploy before firing');
    else if (!lead.setup && lead.cast > w.time) text = ownText('Packing up');
    if (!text) return;
    this.deployHintAt = w.time + 1.2;
    this.flash(text);
  }

  playerHeld(q) {
    if (!q) return false;
    if (q.direct || q === this.rideQ || q === this.gunQ) return true;
    if (this.body && !this.body.dead && q === this.body.squad) return true;
    return !!q.members && q.members.some(m => m.remote);
  }

  isBot(sq) {
    const u = sq && sq.members.length === 1 ? sq.members[0] : null;
    if (!u || u.dead || u.gone || u.remote || u === this.body || sq.held || sq.entering || sq.arriving) return false;
    return !!u && (u.kind === 'INFANTRY' || (u.foot && !u.structure)) && !u.pilot && !u.inside && u.speed > 0 && sq.side >= 0 && sq.side !== this.world.wild && !sq.native && !sq.direct && !sq.noAI;
  }

  send(sq, x, y, face, hold) {
    const w = this.world,
      L = sq.members[0],
      need = L ? (L.need & ~3) | 1 : 1,
      straight = !L || L.flies || (w.clear(L.x, L.y, x, y, need) && this.lineOk(L, x, y, need));
    this.raw = true;
    let r;
    try {
      r = w.order(sq, x, y, face, straight);
    } finally {
      this.raw = false;
    }
    sq.clearGo = this.world.time + hold;
    const u = sq.members[0];
    if (!u || r === false) return false;
    return u.path.length > 0 || !!(sq.box && !sq.ext && sq.box.path && sq.box.path.length) || Math.hypot(x - u.x, y - u.y) < 12;
  }

  canGo(T, p) {
    return !p || !(T.avoid && T.avoid.get(p) > this.world.time);
  }

  giveUp(T) {
    const now = this.world.time;
    if (T.post) (T.avoid ||= new Map()).set(T.post, now + STALL.avoid);
    if (T.role === 'push') {
      const goal = this.conquestStand ? this.standGoal(T.lead) : null;
      if (this.world.points.includes(goal)) (T.avoid ||= new Map()).set(goal, now + STALL.avoid);
      else T.pushFoe = now + STALL.avoid;
    }
    const live = T.mates.filter(m => !m.dead && m !== T.lead);
    if (live.length) T.lead = live[Math.floor(Math.random() * live.length)];
    T.post = null;
    T.prey = null;
    T.role = '';
    T.spot = null;
    T.fails = 0;
    T.sAt = now;
    T.moveAt = now + 1;
  }

  fake(at, like) {
    return { x: at.x, y: at.y, z: heightAt(this.world.terrain, at.x, at.y), kind: like.kind, type: like.type, holder: like.holder, aimZ: like.aimZ, hitRadius: like.hitRadius, flies: false };
  }

  think() {
    const w = this.world,
      now = w.time;
    this.tactics.scan();
    for (const unit of this.bots.keys()) if (unit.dead || unit.gone || !this.isBot(unit.squad)) this.bots.delete(unit);
    for (const sq of w.squads) {
      if (!this.isBot(sq)) continue;
      const u = sq.members[0];
      let st = this.bots.get(u);
      if (!st) this.bots.set(u, (st = this.newBot(now + Math.random() * 1.5)));
      if (this.tactics.evade(u, st, now)) continue;
      if (now >= st.roleAt) {
        st.roleAt = now + 2;
        st.role = this.tactics.role(u, this.teamOf.get(u));
        this.tactics.support(u);
      }
      const box = sq.box && !sq.ext ? sq.box : null,
        walking = u.path.length > 0 || (!!box && box.path.length > 0);
      if (!walking && now >= (st.unstickAt || 0)) {
        st.unstickAt = now + 2;
        const need = (u.need & ~3) | 1;
        if (!w.isOpen(u.x, u.y, need) || this.inWall(u.x, u.y)) {
          const o = this.outOfWall(u, need) || w.nearestOpen(u.x, u.y, need);
          if (o && Math.hypot(o.x - u.x, o.y - u.y) < 60) {
            u.x = o.x;
            u.y = o.y;
            u.z = heightAt(w.terrain, u.x, u.y);
            if (u.holder) u.holder.position.set(u.x, u.y, u.z);
          }
        }
      }
      // Wounded bots go to heal only once they are out of the fight, and turn to fight again when attacked or met
      // up close on the way: they never break off a duel.
      if (st.mode === 'retreat') {
        if ((u.health >= u.maxHealth * RETREAT.until && this.rocketsLeft(u) >= this.control.Rockets) || now >= st.until || this.engaged(u, now, RETREAT.near)) st.mode = '';
        else {
          if (!walking && !this.inHealZone(u) && now >= st.retryAt) {
            st.retryAt = now + 2;
            const h = this.healSpot(u);
            if (h) this.send(sq, h.x, h.y, null, 1);
          }
          continue;
        }
      } else if (u.health < u.maxHealth * RETREAT.below && now >= st.retreatAt && !this.inHealZone(u) && !this.engaged(u, now, RETREAT.clear)) {
        const h = this.healSpot(u);
        if (h && Math.hypot(h.x - u.x, h.y - u.y) > 80) {
          st.mode = 'retreat';
          st.until = now + RETREAT.time;
          st.retreatAt = now + RETREAT.time + 10;
          st.later = null;
          st.resume = null;
          u.target = null;
          this.send(sq, h.x, h.y, null, 1);
          continue;
        }
      }
      if (st.mode === 'cover') {
        if (now < st.until) continue;
        st.mode = '';
        const opening = st.opening;
        st.opening = null;
        if (opening && st.memory?.until > now && this.tactics.open(u, opening)) {
          st.chaseAt = st.followAt = now + 0.8;
          if (this.send(sq, opening.x, opening.y, null, 0.8)) continue;
        }
        const L = st.later;
        st.later = null;
        if (L) w.order(sq, L[0], L[1], L[2], L[3]);
      }
      if (now >= (st.scan || 0)) {
        st.scan = now + ENGAGE_SCAN + Math.random() * 0.15;
        if (this.combat(sq, u, st, now)) {
          st.idleSince = now;
          if (this.stuck(u, st, now) && this.reposition(sq, u, st, u.target, now)) continue;
        }
        else if (st.mode === 'fight' && (st.calmAt = st.calmAt || now + CALM.end) <= now) {
          st.calmAt = 0;
          st.mode = '';
          st.approached = false;
          const memory = st.memory;
          st.memory = null;
          if (memory?.until > now && !this.teamOf.get(u)?.post && Math.hypot(memory.x - u.x, memory.y - u.y) > 40) {
            const spot = w.nearestOpen(memory.x, memory.y, (u.need & ~3) | 1);
            if (spot && this.send(sq, spot.x, spot.y, null, 1)) continue;
          }
          const L = st.later || (st.resume ? [st.resume.x, st.resume.y, null, false] : null);
          st.later = null;
          st.resume = null;
          if (sq.foe && (!sq.foe.members.length || !sq.foe.members.some(m => !m.dead))) sq.foe = null;
          if (L) {
            w.order(sq, L[0], L[1], L[2], L[3]);
            continue;
          }
        }
      }
      if (st.mode !== 'fight' && !walking && !u.target && !sq.aiPlan && !this.teamOf.has(u)) {
        st.idleSince ??= now;
        if (now - st.idleSince > IDLE_GO) {
          st.idleSince = now + 4;
          const goal = this.objective(u);
          if (goal) {
            w.order(sq, goal.x, goal.y);
            continue;
          }
        }
      } else st.idleSince = now;
      const t = u.target;
      if (!t || t.dead || t.cloaked || !w.targetEnemy(u, t) || !this.sees(u, t) || this.meleeOf(u)) continue;
      const reloading = this.reloadOf.has(u);
      const wounded = now - (u.lastHit ?? -9) < 2 && u.health < u.maxHealth * 0.6;
      const pinned = this.suppressed(u) > SUPP.cover;
      const skill = this.skill(sq.side);
      const exposed = walking && !st.approached && st.mode === 'fight' && now >= st.sprintUntil;
      if ((wounded || pinned || reloading || exposed) && now >= st.covered) {
        st.approached = true;
        st.covered = now + 2;
        const spot = this.tactics.cover(u, t);
        if (spot) {
          const duration = Math.hypot(spot.x - u.x, spot.y - u.y) / Math.max(10, u.speed);
          if (this.send(sq, spot.x, spot.y, Math.atan2(t.y - spot.y, t.x - spot.x), duration + 0.3)) {
            st.mode = 'cover';
            st.opening = spot.opening;
            st.sprintUntil = now + duration;
            st.until = Math.max(this.reloadOf.get(u) || 0, now + duration + 1.7 - skill.cover);
            st.next = st.covered = st.until + 2;
            continue;
          }
        }
      }
      if (!walking && now >= st.next && st.role !== 'marksman' && st.role !== 'heavy') {
        st.next = now + 5;
        if (pinned || wounded) this.reposition(sq, u, st, t, now);
      }
    }
    this.march();
    this.drivers();
  }

  spreadOut(dt) {
    const w = this.world,
      C = SEP.min * 2,
      grid = (this.sepGrid ||= new Map()),
      list = [];
    grid.clear();
    for (const u of w.units) {
      if (u.dead || u.inside || !u.foot || u.structure || u.flies || u.speed <= 0) continue;
      const k = Math.floor(u.x / C) * 4096 + Math.floor(u.y / C);
      let b = grid.get(k);
      if (!b) grid.set(k, (b = []));
      b.push(u);
      list.push(u);
    }
    const step = SEP.speed * dt;
    for (const u of list) {
      if (u === this.body || u.v > 2 || !this.isBot(u.squad)) continue;
      const gx = Math.floor(u.x / C),
        gy = Math.floor(u.y / C);
      let px = 0,
        py = 0;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const b = grid.get((gx + i) * 4096 + gy + j);
          if (!b) continue;
          for (const o of b) {
            if (o === u) continue;
            const want = Math.max(SEP.min, ((u.hitRadius || 0) + (o.hitRadius || 0)) * SEP.gap),
              dx = u.x - o.x,
              dy = u.y - o.y,
              d2 = dx * dx + dy * dy;
            if (d2 >= want * want) continue;
            const d = Math.sqrt(d2);
            if (d < 1e-3) {
              const a = (u.uid || 0) * 2.399;
              px += Math.cos(a);
              py += Math.sin(a);
            } else {
              const f = (want - d) / want;
              px += (dx / d) * f;
              py += (dy / d) * f;
            }
          }
        }
      const m = Math.hypot(px, py);
      if (m < 1e-3) continue;
      const k = Math.min(step, step * m) / m,
        nx = u.x + px * k,
        ny = u.y + py * k,
        need = (u.need & ~3) | 1;
      if (!this.footOk(u, nx, ny, need)) continue;
      const sq = u.squad,
        box = sq && sq.box && !sq.ext ? sq.box : null;
      if (box && box.path && box.path.length) continue;
      const ddx = nx - u.x,
        ddy = ny - u.y;
      u.x = nx;
      u.y = ny;
      if (box) {
        box.x += ddx;
        box.y += ddy;
      }
    }
  }

  stuck(u, st, now) {
    const t = u.target;
    if (!t || t.dead || now < st.reposAt || st.mode !== 'fight') return false;
    if (st.fAt < 0 || Math.hypot(u.x - st.fx, u.y - st.fy) > REPOS.moved) {
      st.fx = u.x;
      st.fy = u.y;
      st.fAt = now;
    }
    if (st.groundHits >= REPOS.hits) return true;
    return now - st.fAt > REPOS.still && now - st.hitAt > REPOS.still;
  }

  reposition(sq, u, st, t, now) {
    const w = this.world,
      need = (u.need & ~3) | 1,
      base = Math.atan2(t.y - u.y, t.x - u.x);
    st.reposAt = now + REPOS.wait;
    st.groundHits = 0;
    st.fAt = -1;
    let best = null;
    for (const r of REPOS.rings) {
      for (const da of REPOS.turns) {
        const a = base + da,
          x = u.x + Math.cos(a) * r,
          y = u.y + Math.sin(a) * r;
        if (!this.tactics.open(u, { x, y }) || !this.lineClear(this.fake({ x, y }, u), t)) continue;
        best = { x, y };
        break;
      }
      if (best) break;
    }
    if (!best) {
      const d = Math.hypot(t.x - u.x, t.y - u.y),
        k = Math.min(0.45, 90 / Math.max(1, d)),
        o = w.nearestOpen(u.x + (t.x - u.x) * k, u.y + (t.y - u.y) * k, need);
      if (!o) return false;
      best = o;
    }
    const go = Math.hypot(best.x - u.x, best.y - u.y) / Math.max(10, u.speed) + 0.5;
    st.next = now + go + 0.5;
    st.chaseTo = best;
    if (st.mode === 'cover') st.mode = 'fight';
    this.send(sq, best.x, best.y, Math.atan2(t.y - best.y, t.x - best.x), go);
    const m = this.los.get(u);
    if (m) m.delete(t);
    return true;
  }

  shotLanded(s) {
    const f = s.from;
    if (!f || f.side < 0 || !s.target || s.target.spot) return;
    const st = this.bots.get(f);
    if (!st) return;
    if (s.struck) {
      if (s.struck === s.target || !s.struck.structure) {
        st.groundHits = 0;
        st.hitAt = this.world.time;
      }
      return;
    }
    const t = s.target;
    if (t.dead || t.x === undefined) return;
    if (Math.hypot(s.x - t.x, s.y - t.y) > 25 && Math.hypot(s.x - f.x, s.y - f.y) < Math.hypot(t.x - f.x, t.y - f.y)) st.groundHits++;
  }

  roleMark(x, cx, cy, role, r, col) {
    x.save();
    x.translate(cx, cy);
    x.lineWidth = Math.max(1.2, r * 0.28);
    x.strokeStyle = col;
    x.fillStyle = col;
    x.beginPath();
    if (role === 'defend') {
      x.moveTo(0, -r);
      x.lineTo(r * 0.85, -r * 0.6);
      x.lineTo(r * 0.7, r * 0.25);
      x.lineTo(0, r);
      x.lineTo(-r * 0.7, r * 0.25);
      x.lineTo(-r * 0.85, -r * 0.6);
      x.closePath();
      x.stroke();
    } else if (role === 'hunt') {
      x.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      x.moveTo(-r, 0);
      x.lineTo(r, 0);
      x.moveTo(0, -r);
      x.lineTo(0, r);
      x.stroke();
    } else if (role === 'attack') {
      x.moveTo(-r * 0.8, r * 0.8);
      x.lineTo(r * 0.8, -r * 0.8);
      x.moveTo(r * 0.8, r * 0.8);
      x.lineTo(-r * 0.8, -r * 0.8);
      x.stroke();
      x.beginPath();
      x.moveTo(r * 0.8, -r * 0.8);
      x.lineTo(r * 0.25, -r * 0.8);
      x.lineTo(r * 0.8, -r * 0.25);
      x.closePath();
      x.moveTo(-r * 0.8, -r * 0.8);
      x.lineTo(-r * 0.25, -r * 0.8);
      x.lineTo(-r * 0.8, -r * 0.25);
      x.closePath();
      x.fill();
    } else {
      x.arc(0, 0, r * 0.45, 0, Math.PI * 2);
      x.fill();
    }
    x.restore();
  }

  squadBadge(x, cx, cy, T, r, dpr) {
    const col = `rgb(${PAL.friendRGB})`;
    x.fillStyle = 'rgba(8,10,14,0.72)';
    x.strokeStyle = col;
    x.lineWidth = 1.5 * dpr;
    x.beginPath();
    x.moveTo(cx - r * 2.2, cy - r * 1.3);
    x.lineTo(cx + r * 2.2, cy - r * 1.3);
    x.lineTo(cx + r * 2.2, cy + r * 0.9);
    x.lineTo(cx, cy + r * 1.6);
    x.lineTo(cx - r * 2.2, cy + r * 0.9);
    x.closePath();
    x.fill();
    x.stroke();
    for (let i = 0; i < Math.min(4, T.mates.length); i++) {
      x.fillStyle = col;
      x.beginPath();
      x.arc(cx - r * 1.45 + i * r * 0.62, cy + r * 0.95 - r * 0.25, r * 0.2, 0, Math.PI * 2);
      x.fill();
    }
    this.roleMark(x, cx, cy - r * 0.25, T.role, r * 0.75, T.role === 'defend' ? `rgb(${PAL.allyRGB})` : T.role === 'hunt' ? '#ffd76a' : col);
  }

  newBot(next) {
    return { next, roleAt: 0, sprintUntil: 0, evadeUntil: 0, mode: '', until: 0, later: null, covered: 0, scan: 0, resume: null, attacker: null, attackedAt: -99, reactAt: 0, chaseAt: 0, idleSince: undefined, retryAt: 0, retreatAt: 0, followAt: 0, unstickAt: 0, groundHits: 0, hitAt: 0, reposAt: 0, fx: 0, fy: 0, fAt: -1, skip: null, skipUntil: 0 };
  }

  destOf(u) {
    const sq = u.squad,
      box = sq && sq.box && !sq.ext ? sq.box : null,
      list = u.path.length ? u.path : box && box.path.length ? box.path : null;
    return list ? list[list.length - 1] : null;
  }

  healSpot(u) {
    let best = null,
      bd = Infinity;
    for (const p of this.points(u.side)) {
      const d = Math.hypot(p.x - u.x, p.y - u.y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (!best) return null;
    const a = Math.random() * Math.PI * 2,
      r = Math.random() * (best.radius || 100) * 0.4;
    return this.world.nearestOpen(best.x + Math.cos(a) * r, best.y + Math.sin(a) * r, (u.need & ~3) | 1) || best;
  }

  // In a fight: hit in the last few seconds, or a living foe within `reach` times its weapon range.
  engaged(u, now, reach) {
    if (now - (u.lastHit ?? -99) < RETREAT.hit) return true;
    const R = (u.range || 150) * reach,
      t = u.target;
    if (t && !t.dead && !t.cloaked && Math.hypot(t.x - u.x, t.y - u.y) < R && this.sees(u, t)) return true;
    const w = this.world;
    for (const e of w.foesNear ? w.foesNear(u.x, u.y, R) : []) if (!e.dead && !e.inside && !e.structure && !e.cloaked && w.targetEnemy(u, e) && Math.hypot(e.x - u.x, e.y - u.y) < R && this.sees(u, e)) return true;
    return false;
  }

  antiArmor(u) {
    const t = u.type;
    let v = this.armorKill.get(t);
    if (v === undefined) {
      const c = u.weapon && u.weapon.proj ? categoryOf(u.weapon.proj) : -1;
      v = c === CAT.ROCKET || c === CAT.MPTL_ROCKET || c === CAT.MISSILE;
      this.armorKill.set(t, v);
    }
    return v;
  }

  aiShooter(u) {
    if (!u || u === this.body || u.remote || u.structure || u.side < 0) return false;
    const q = u.squad;
    return !q || (q !== this.rideQ && q !== this.gunQ);
  }

  footGun(u, t, dt) {
    if (!u.foot || u.weapon || u.pilot || u.direct || u === this.body) return true;
    if ((u.v || 0) > 2) return false;
    let rel = Math.atan2(t.y - u.y, t.x - u.x) - u.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const step = (u.stopTurn || u.turn || 3) * dt;
    u.heading += Math.abs(rel) <= step ? rel : Math.sign(rel) * step;
    u.gunAt = this.world.time;
    return Math.abs(rel) <= GUN_POSE.face;
  }

  gunPose(u) {
    return u.foot && !u.weapon && this.world.time - (u.gunAt ?? -99) < GUN_POSE.hold;
  }

  ready(u, t, wp) {
    if (u.foot && !u.pilot && u.once === 'attack' && this.world.time < u.onceEnd && !(wp && wp.left > 0) && this.meleeOf(u)) return false;
    if (!soldier(u) || !t || !this.aiShooter(u)) return true;
    if (this.rocketsLeft(u) <= 0) return false;
    if ((u.v || 0) > 2 || (t.x !== undefined && !t.spot && !this.sees(u, t))) return false;
    const now = this.world.time;
    let a = this.aimOf.get(u);
    if (!a) this.aimOf.set(u, (a = { t: null, since: 0, at: 0 }));
    if (a.t !== t) {
      const R = this.skill(u.side).react;
      a.t = t;
      a.since = now;
      a.at = now + R[0] + Math.random() * (R[1] - R[0]);
    }
    return now >= a.at;
  }

  aimError(u, t, dist, off) {
    if (u && u === this.body && this.swing && this.swing.u === u) {
      off.x = off.y = off.z = 0;
      return;
    }
    if (u && u.remote && t && t.spot) {
      off.x = off.y = off.z = 0;
      return;
    }
    if (!t || t.structure || !this.aiShooter(u)) return;
    const now = this.world.time,
      a = this.aimOf.get(u),
      on = a && a.t === t ? now - a.since : soldier(u) ? 0 : ACC.settleT * 0.6,
      ts = Math.hypot(t.mvx || 0, t.mvy || 0),
      os = Math.hypot(u.mvx || 0, u.mvy || 0),
      far = 0.6 + 0.8 * Math.min(1.5, dist / Math.max(60, u.range || dist)),
      ang =
        ACC.base *
        this.skill(u.side).aim *
        far *
        (1 + ts / ACC.tSpeed) *
        (1 + os / ACC.own) *
        (1 + SUPP.aim * this.suppressed(u)) *
        Math.max(ACC.settle, 1 - on / ACC.settleT),
      r = dist * ang * Math.sqrt(Math.random()),
      th = Math.random() * Math.PI * 2;
    off.x += Math.cos(th) * r;
    off.y += Math.sin(th) * r;
    off.z += (Math.random() - 0.5) * r * 0.6;
  }

  suppressed(u) {
    const s = this.supp.get(u);
    return s ? s.v * Math.exp(-(this.world.time - s.at) / SUPP.decay) : 0;
  }

  suppress(u, from) {
    const now = this.world.time,
      v = Math.min(1, this.suppressed(u) + SUPP.add);
    let s = this.supp.get(u);
    if (!s) this.supp.set(u, (s = { v: 0, at: 0 }));
    s.v = v;
    s.at = now;
    if (from && from.x !== undefined && !from.dead) this.react(u, from);
  }

  nearMiss(s) {
    const f = s.from,
      w = this.world;
    if (!f || f.side < 0 || f.x === undefined) return;
    const t = s.target;
    if (t && t !== s.struck && !t.dead && t.x !== undefined && soldier(t) && this.bots.has(t) && w.enemy(t, f)) this.suppress(t, f);
    const N = SUPP.near;
    for (const u of this.bots.keys()) {
      if (u === t || u === s.struck || u.dead || Math.abs(u.x - s.x) > N || Math.abs(u.y - s.y) > N) continue;
      if (Math.hypot(u.x - s.x, u.y - s.y) > N || !w.enemy(u, f)) continue;
      this.suppress(u, f);
    }
  }

  callOut(u, from) {
    const T = this.teamOf.get(u);
    if (!T) return;
    const now = this.world.time;
    for (const m of T.mates) {
      if (m === u || m.dead || (m.target && !m.target.dead)) continue;
      const st = this.bots.get(m);
      if (!st || st.mode === 'retreat') continue;
      st.attacker = from;
      st.attackedAt = now;
      st.scan = 0;
    }
  }

  organize() {
    const w = this.world;
    for (const [u, T] of this.teamOf) if (u.dead || u.gone || !this.isBot(u.squad)) this.teamOf.delete(u);
    for (const u of this.aimOf.keys()) if (u.dead || u.gone) this.aimOf.delete(u);
    for (const u of this.supp.keys()) if (u.dead || u.gone) this.supp.delete(u);
    for (const q of this.vstate.keys()) if (q.dead || !q.members.length) this.vstate.delete(q);
    this.teams = this.teams.filter(T => {
      T.mates = T.mates.filter(m => this.teamOf.get(m) === T);
      if (!T.mates.includes(T.lead)) T.lead = T.mates[0];
      return T.mates.length > 0;
    });
    const join = u => {
      let best = null,
        bd = TEAM.join;
      for (const T of this.teams) {
        if (T.side !== u.side || !T.mates.length || T.mates.length >= TEAM.size || T.mates.includes(u)) continue;
        const d = Math.hypot(T.lead.x - u.x, T.lead.y - u.y);
        if (d < bd) {
          bd = d;
          best = T;
        }
      }
      return best;
    };
    for (const sq of w.squads) {
      if (!this.isBot(sq)) continue;
      const u = sq.members[0];
      if (this.teamOf.has(u)) continue;
      let T = join(u);
      if (!T) this.teams.push((T = { side: u.side, lead: u, mates: [], post: null, role: '', prey: null, spot: null, moveAt: 0, swapAt: 0, phase: 0, n: ++this.teamN, fails: 0, avoid: null, sx: u.x, sy: u.y, sAt: this.world.time, pushFoe: 0 }));
      T.mates.push(u);
      this.teamOf.set(u, T);
      // Bots fire their blasters at the players' rate, so soldiers deal and take the same damage over time.
      this.rapid(u);
    }
    for (const T of this.teams) {
      if (T.mates.length !== 1) continue;
      const u = T.mates[0],
        O = join(u);
      if (!O || !O.mates.length) continue;
      O.mates.push(u);
      this.teamOf.set(u, O);
      T.mates.length = 0;
    }
    this.teams = this.teams.filter(T => T.mates.length > 0);
    this.tactics.command.update();
  }

  task(team, role, post, prey) {
    if (team.role === role && team.post === post && team.prey === prey) return;
    team.role = role;
    team.post = post;
    team.prey = prey;
    team.spot = null;
    team.route = null;
    team.reassigned = true;
    team.fails = 0;
    team.sAt = this.world.time;
    team.moveAt = 0;
    team.swapAt = 0;
  }

  goalOf(T) {
    const w = this.world;
    const S = this.shelterOf(T.lead);
    if (S) return this.shelterSpot(T, S, T.lead);
    if (T.role === 'hunt') return T.prey && !T.prey.dead ? T.prey : null;
    if (T.role === 'push') return T.pushFoe > this.world.time && !this.conquestStand ? this.tactics.lastContact(T.lead) : this.objective(T.lead);
    const p = T.post;
    if (!p) return null;
    if (!T.spot) {
      const a = Math.random() * Math.PI * 2,
        r = Math.random() * (p.radius || 100) * 0.5;
      T.spot = w.nearestOpen(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, (T.lead.need & ~3) | 1) || { x: p.x, y: p.y };
    }
    return T.spot;
  }

  alongRoute(T, L, gx, gy, need, fresh = false) {
    const w = this.world,
      now = w.time;
    let R = T.route;
    if (fresh || !R || Math.hypot(R.gx - gx, R.gy - gy) > TEAM.reroute || now - R.at > TEAM.routeAge) {
      const way = w.route(L.x, L.y, gx, gy, need);
      if (!way || !way.length) {
        T.route = null;
        return null;
      }
      R = T.route = { gx, gy, at: now, pts: [{ x: L.x, y: L.y }, ...way] };
    }
    const P = R.pts;
    let bi = 0,
      bt = 0,
      bd = Infinity;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i],
        b = P[i + 1],
        vx = b.x - a.x,
        vy = b.y - a.y,
        t = Math.max(0, Math.min(1, ((L.x - a.x) * vx + (L.y - a.y) * vy) / (vx * vx + vy * vy || 1))),
        dx = L.x - (a.x + vx * t),
        dy = L.y - (a.y + vy * t),
        dd = dx * dx + dy * dy;
      if (dd < bd) {
        bd = dd;
        bi = i;
        bt = t;
      }
    }
    if (bd > TEAM.offRoute * TEAM.offRoute) return fresh ? null : this.alongRoute(T, L, gx, gy, need, true);
    let ax = P[bi].x + (P[bi + 1].x - P[bi].x) * bt,
      ay = P[bi].y + (P[bi + 1].y - P[bi].y) * bt,
      left = TEAM.bound;
    for (let i = bi; i < P.length - 1; i++) {
      const b = P[i + 1],
        seg = Math.hypot(b.x - ax, b.y - ay);
      if (seg >= left) return { x: ax + ((b.x - ax) * left) / seg, y: ay + ((b.y - ay) * left) / seg };
      left -= seg;
      ax = b.x;
      ay = b.y;
    }
    return { x: gx, y: gy };
  }

  boundTo(L, gx, gy, T = null) {
    const w = this.world,
      d = Math.hypot(gx - L.x, gy - L.y),
      need = (L.need & ~3) | 1;
    if (d <= TEAM.bound * 1.3) return { x: gx, y: gy };
    if (T) {
      const p = this.alongRoute(T, L, gx, gy, need);
      if (p) {
        if (T.role !== 'attack') return p;
        const waypoint = this.tactics.command.advance(T, L, p);
        const angle = Math.atan2(waypoint.y - L.y, waypoint.x - L.x) + this.tactics.command.flank(T) * Math.PI / 2;
        const flank = { x: waypoint.x + Math.cos(angle) * 70, y: waypoint.y + Math.sin(angle) * 70 };
        return w.clear(L.x, L.y, flank.x, flank.y, need) && w.clear(flank.x, flank.y, waypoint.x, waypoint.y, need) ? flank : waypoint;
      }
    }
    const ux = (gx - L.x) / d,
      uy = (gy - L.y) / d,
      bx = L.x + ux * TEAM.bound,
      by = L.y + uy * TEAM.bound,
      look = this.fake({ x: bx + ux * TEAM.look, y: by + uy * TEAM.look }, L);
    let best = null,
      bs = Infinity;
    for (let k = 0; k < 7; k++) {
      const a = (k * Math.PI) / 3,
        r = k ? 45 : 0,
        x = bx + Math.cos(a) * r,
        y = by + Math.sin(a) * r;
      if (!w.isOpen(x, y, need)) continue;
      const s = (this.lineClear(look, this.fake({ x, y }, L)) ? 100 : 0) + r * 0.2 + Math.random() * 5;
      if (s < bs) {
        bs = s;
        best = { x, y };
      }
    }
    return best || { x: gx, y: gy };
  }

  march() {
    const w = this.world,
      now = w.time;
    for (const T of this.teams) {
      let L = T.lead;
      if (!L || L.dead || !this.isBot(L.squad)) continue;
      const modeOf = m => {
        const st = this.bots.get(m);
        if (!this.isBot(m.squad) || st?.evadeUntil > now) return 'busy';
        return st && st.mode && (st.mode !== 'fight' && st.mode !== 'cover' ? true : now < st.until) ? st.mode : '';
      };
      if (modeOf(L) === 'retreat') {
        const alt = T.mates.find(member => !member.dead && !modeOf(member));
        if (!alt) continue;
        T.lead = L = alt;
      }
      if (T.mates.some(m => modeOf(m) === 'fight' || modeOf(m) === 'cover')) {
        T.sx = L.x;
        T.sy = L.y;
        T.sAt = now;
        this.tactics.regroup(T, this.goalOf(T), now);
        continue;
      }
      const goal = this.goalOf(T);
      if (!goal) continue;
      const hold = T.post ? (T.post.radius || 100) * 0.6 : 60,
        dist = Math.hypot(goal.x - L.x, goal.y - L.y),
        dest = this.destOf(L),
        there = dist <= hold && !dest;
      if (there || Math.hypot(L.x - T.sx, L.y - T.sy) > STALL.moved) {
        T.sx = L.x;
        T.sy = L.y;
        T.sAt = now;
      } else if (now - T.sAt > STALL.still) {
        this.giveUp(T);
        continue;
      }
      if (!modeOf(L) && now >= T.moveAt) {
        if (dest && dist > hold && now - T.sAt >= STALL.still / 2 && T.sidestepAt !== T.sAt) {
          T.sidestepAt = T.sAt;
          if (this.tactics.sidestep(T, goal, now)) continue;
        }
        T.moveAt = now + (there ? 2 : 1.5);
        if (!there && (T.reassigned || !dest || T.role === 'hunt' || Math.hypot(dest.x - goal.x, dest.y - goal.y) > TEAM.bound * 1.5 + 10)) {
          const b = this.boundTo(L, goal.x, goal.y, T);
          if (b && this.send(L.squad, b.x, b.y, null, 0.5)) {
            T.fails = 0;
            T.reassigned = false;
          } else if (this.freeTrapped(L, goal)) T.fails = 0;
          else if (++T.fails >= STALL.fails) {
            this.giveUp(T);
            continue;
          }
        }
      }
      const anchor = this.destOf(L) || L,
        dir = anchor === L ? Math.atan2(goal.y - L.y, goal.x - L.x) : Math.atan2(anchor.y - L.y, anchor.x - L.x),
        cd = Math.cos(dir),
        sd = Math.sin(dir),
        rest = T.mates.length - 1;
      let i = 0;
      for (const m of T.mates) {
        if (m === L || m.dead) continue;
        i++;
        const st = this.bots.get(m);
        if (!st || modeOf(m) || now < st.followAt) continue;
        let x, y;
        if (there) {
          const a = (i / Math.max(1, rest)) * Math.PI * 2 + T.n,
            r = hold * 0.7;
          x = L.x + Math.cos(a) * r;
          y = L.y + Math.sin(a) * r;
        } else {
          const k = Math.ceil(i / 2),
            back = TEAM.slot * k,
            width = TEAM.slot * k * 1.35,
            side = i % 2 ? 1 : -1,
            wide = { x: anchor.x - cd * back - sd * side * width, y: anchor.y - sd * back + cd * side * width },
            lat = w.clear(anchor.x, anchor.y, wide.x, wide.y, (m.need & ~3) | 1) ? side * width : side * 5;
          x = anchor.x - cd * back - sd * lat;
          y = anchor.y - sd * back + cd * lat;
        }
        const md = this.destOf(m);
        if (Math.hypot(m.x - x, m.y - y) <= TEAM.follow || (md && Math.hypot(md.x - x, md.y - y) <= TEAM.follow)) continue;
        const o = w.nearestOpen(x, y, (m.need & ~3) | 1);
        if (!o) continue;
        st.followAt = now + 1;
        if (!there && Math.hypot(m.x - L.x, m.y - L.y) > TEAM.slot * 4) st.sprintUntil = now + 1.5;
        this.send(m.squad, o.x, o.y, there ? null : dir, 0.5);
      }
    }
  }

  vorder(squad, x, y) {
    this.raw = true;
    try {
      // Ground vehicles need the normal route planner and footprint clearance.
      // A direct exit path is only appropriate for the flying units here.
      return this.world.order(squad, x, y, null, !!squad.members[0]?.flies);
    } finally {
      this.raw = false;
    }
  }

  drivers() {
    const now = this.world.time;
    for (const squad of this.crewed) {
      const crew = squad.crew;
      const vehicle = squad.members[0];
      if (!vehicle || vehicle.dead || !crew.in || crew.in.dead || crew.in.remote || crew.in === this.body ||
          crew.gunner?.remote || this.playerHeld(squad) || squad.noAI || squad.held) {
        this.vstate.delete(squad);
        continue;
      }
      let state = this.vstate.get(squad);
      if (!state) {
        state = { halt: 0, later: null, sign: 1, checkAt: 0, routeAt: 0, boardAt: 0, returnUntil: 0 };
        this.vstate.set(squad, state);
      }
      if (vehicle.health < vehicle.maxHealth * VEH.bail) {
        this.tactics.unload(vehicle);
        for (const member of [crew.in, crew.gunner]) if (member && !member.dead) this.eject(member, squad, false);
        continue;
      }
      if (vehicle.flies) {
        this.flyRun(squad, vehicle, state, now);
        continue;
      }
      if (now < state.halt) continue;
      this.tactics.drive(vehicle, state, now);
    }
  }

  combat(sq, u, st, now) {
    const w = this.world,
      R = Math.max(1, u.range || 0),
      mel = !!this.meleeOf(u),
      V = mel ? Math.max(R * VISION, BOT_MELEE.seek) : R * VISION,
      cur = u.target && !u.target.dead && !u.target.inside ? u.target : null,
      anti = this.antiArmor(u),
      near = [];
    for (const e of w.foesNear(u.x, u.y, V)) {
      if (e.dead || e.inside || e.side < 0 || e.cloaked || !w.enemy(u, e) || !w.targetEnemy(u, e)) continue;
      if (!anti && this.harmless(e)) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y);
      if (d <= V) near.push([d, e]);
    }
    near.sort((a, b) => a[0] - b[0]);
    let best = null,
      bs = Infinity;
    const score = (e, d) => {
      const hp = e.maxHealth > 0 ? e.health / e.maxHealth : 1;
      let s = d / R + hp * 0.35;
      // one just turned to is kept unless another is far better: else a soldier hit from two sides turns to and fro
      if (e === cur) s -= now - (st.pickedAt ?? -Infinity) < TURN_HOLD ? 1 : 0.3;
      if (e === st.attacker && now - (st.attackedAt || -99) < 4) s -= 0.6;
      if (e.structure) s += 0.4;
      if (anti) s += soldier(e) ? 0.25 : e.structure ? 0 : -0.8;
      return s;
    };
    for (let i = 0; i < near.length && i < 8; i++) {
      const [d, e] = near[i];
      if (e === st.skip && now < st.skipUntil) continue;
      if (!this.sees(u, e)) continue;
      const s = score(e, d);
      if (s < bs) {
        bs = s;
        best = e;
      }
    }
    const a = st.attacker;
    if (a && !a.cloaked && !a.dead && !a.inside && a !== best && !(a === st.skip && now < st.skipUntil) && now - (st.attackedAt || -99) < 4 && w.enemy(u, a) && w.targetEnemy(u, a)) {
      const d = Math.hypot(a.x - u.x, a.y - u.y);
      if (d <= V * 1.5 && this.sees(u, a)) {
        const s = score(a, d);
        if (s < bs) {
          bs = s;
          best = a;
        }
      }
    }
    if (!best) return false;
    if (cur !== best) {
      this.callOut(u, best);
      st.pickedAt = now;
    }
    st.memory = this.tactics.observe(u, best, now);
    if (best !== cur || sq.foe !== best.squad || st.mode !== 'fight') this.engage(sq, u, best, st);
    st.until = now + FIGHT_HOLD;
    st.calmAt = 0;
    const d = Math.hypot(best.x - u.x, best.y - u.y);
    if (d > R * 0.95 && now >= (st.chaseAt || 0) && u.speed > 0) {
      st.chaseAt = now + (mel ? BOT_MELEE.repath : 2.5);
      const preferred = st.role === 'marksman' || st.role === 'heavy' ? 0.9 : 0.7;
      const k = Math.max(0, d - R * preferred) / Math.max(1, d),
        x = u.x + (best.x - u.x) * k,
        y = u.y + (best.y - u.y) * k,
        o = w.nearestOpen(x, y, (u.need & ~3) | 1);
      if (!o || !this.send(sq, o.x, o.y, Math.atan2(best.y - o.y, best.x - o.x), 1.6)) {
        st.skip = best;
        st.skipUntil = now + STALL.skip;
      } else st.chaseTo = o;
    } else if (d <= R * 0.9 && u.path.length && !(sq.clearGo > now)) {
      const end = this.destOf(u),
        chase = st.chaseTo && end && Math.hypot(end.x - st.chaseTo.x, end.y - st.chaseTo.y) < 30;
      if (end && !chase && Math.hypot(end.x - u.x, end.y - u.y) > CALM.stop) {
        u.path.length = 0;
        if (sq.box && !sq.ext && sq.box.path) sq.box.path.length = 0;
      }
    }
    return true;
  }

  // Nothing else gives a bot pilot's flyer orders (the side's army orders leave flyers out), so an idle one
  // makes attack runs at the nearest foe, or at the nearest post it does not hold.
  flyRun(q, v, vs, now) {
    if (now < (vs.runAt || 0) || v.path.length > 1) return;
    vs.runAt = now + FLY_RUN.every;
    const f = this.nearestFoe(v),
      t = f && Math.hypot(f.x - v.x, f.y - v.y) <= FLY_RUN.reach ? f : this.objective(v) || f;
    if (!t) return;
    const d = Math.hypot(t.x - v.x, t.y - v.y) || 1,
      top = (this.world.n - 1) * 20,
      x = Math.max(20, Math.min(top - 20, t.x + ((t.x - v.x) / d) * FLY_RUN.past)),
      y = Math.max(20, Math.min(top - 20, t.y + ((t.y - v.y) / d) * FLY_RUN.past));
    this.vorder(q, x, y);
  }

  nearestFoe(u) {
    const w = this.world;
    let best = null,
      bd = Infinity;
    for (const e of w.units) {
      if (e.dead || e.inside || e.cloaked || e.side < 0 || e.structure || !w.enemy(u, e)) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  // A base shield a side's AI keeps under, from the battle's own rule (an Orbital Battlefront in a galactic
  // conquest: a defender with no invader ashore, see fronts.js), else null.
  shelterOf(u) {
    return (u && this.game.fronts?.shelter(u)) || null;
  }

  // a spot of its own under the shelter for a team or unit (`key`), kept while it stays under the same one
  shelterSpot(key, S, u) {
    const kept = (this.shelterSpots ||= new WeakMap()).get(key);
    if (kept && kept.x0 === S.x && kept.y0 === S.y) return kept.spot;
    const a = Math.random() * Math.PI * 2,
      r = Math.random() * S.r * 0.6,
      spot = this.world.nearestOpen(S.x + Math.cos(a) * r, S.y + Math.sin(a) * r, ((u?.need ?? 0) & ~3) | 1) || { x: S.x, y: S.y };
    this.shelterSpots.set(key, { x0: S.x, y0: S.y, spot });
    return spot;
  }

  objective(u) {
    const S = this.shelterOf(u);
    if (S) return this.shelterSpot(u, S, u);
    if (this.conquestStand) return this.standGoal(u);
    const hunt = this.huntGoal(u);
    if (hunt) return hunt;
    const w = this.world,
      O = OBJECTIVE;
    let best = null,
      bd = Infinity;
    for (const p of w.points) {
      if (p.locked || (p.side >= 0 && w.ally(p.side, u.side))) continue;
      let crowd = 0;
      for (const m of w.units) {
        if (m === u || m.dead || m.inside || !m.captures || m.side < 0 || !w.ally(m.side, u.side)) continue;
        const at = this.destOf(m) || m;
        if (Math.abs(at.x - p.x) < O.near && Math.abs(at.y - p.y) < O.near) crowd++;
      }
      const d = Math.hypot(p.x - u.x, p.y - u.y) * (p.side >= 0 ? O.held : 1) + crowd * O.crowd;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (best) return best;
    if (!u.flies) return this.tactics.lastContact(u) || this.points(u.side)[0] || null;
    for (const e of w.units) {
      if (e.dead || e.inside || e.cloaked || e.side < 0 || !w.enemy(u, e)) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  engage(sq, u, e, st) {
    const box = sq.box && !sq.ext ? sq.box : null,
      list = u.path.length ? u.path : box && box.path.length ? box.path : null;
    if (list && st && !st.resume) {
      const p = list[list.length - 1];
      st.resume = { x: p.x, y: p.y };
    }
    if (list && st && st.mode === 'fight') sq.foe = e.squad;
    else this.world.attack(sq, e.squad);
    u.target = e;
    if (st) {
      st.next = this.world.time + 0.8 + Math.random() * 0.8;
      st.mode = 'fight';
      st.until = this.world.time + FIGHT_HOLD;
    }
  }

  react(u, from) {
    const w = this.world,
      sq = u.squad;
    if (!from || from.dead || from.x === undefined || !from.squad || !this.isBot(sq) || !w.enemy(u, from)) return;
    let st = this.bots.get(u);
    if (!st) this.bots.set(u, (st = this.newBot(w.time)));
    st.attacker = from;
    st.attackedAt = w.time;
    this.callOut(u, from);
    if (st.mode === 'retreat' || st.evadeUntil > w.time) return;
    if (st.mode === 'cover' && w.time < st.until) return;
    if (w.time < (st.reactAt || 0)) return;
    st.reactAt = w.time + 0.4;
    this.combat(sq, u, st, w.time);
  }

  jitter(unit) {
    const aim = this.aim;
    const distance = Math.hypot(aim.x - unit.x, aim.y - unit.y, aim.z - unit.z - this.eye);
    scatterShot(this.spot, aim, this.spread, distance);
  }

  heightOf(u) {
    const t = u.type;
    let h = this.heights.get(t);
    if (h === undefined) {
      h = 0;
      if (u.holder) {
        _box.setFromObject(u.holder);
        h = _box.max.z - _box.min.z;
      }
      if (!(h >= 4 && h <= 60)) h = Math.max(8, (u.aimZ || 6) * 1.6);
      this.heights.set(t, h);
    }
    return h;
  }

  eyeOf(u) {
    return u.z + (soldier(u) ? this.heightOf(u) * 0.9 : Math.max(u.aimZ || 0, u.hitRadius * 0.6, 6));
  }

  sees(u, e) {
    const w = this.world,
      now = w.time;
    let m = this.los.get(u);
    if (!m) this.los.set(u, (m = new Map()));
    const c = m.get(e);
    if (c !== undefined && now < Math.abs(c)) return c > 0;
    if (m.size > 48) m.clear();
    const ok = this.lineClear(u, e);
    const until = now + SIGHT_TTL + Math.random() * 0.2;
    m.set(e, ok ? until : -until);
    return ok;
  }

  lineClear(u, e) {
    const w = this.world,
      T = w.terrain,
      ex = u.x,
      ey = u.y,
      ez = soldier(u) ? u.z + this.heightOf(u) * MUZZLE : this.eyeOf(u),
      tx = e.x,
      ty = e.y,
      tz = e.structure ? e.z + Math.max(8, e.hitRadius * 0.5) : e.z + (soldier(e) ? this.heightOf(e) * MUZZLE : Math.max(e.aimZ || 0, 6)),
      dx = tx - ex,
      dy = ty - ey,
      d = Math.hypot(dx, dy);
    if (d < 40 || u.flies || e.flies) return true;
    const steps = Math.min(40, Math.ceil(d / 20));
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      const sx = ex + dx * k,
        sy = ey + dy * k,
        lz = ez + (tz - ez) * k + 1;
      if (heightAt(T, sx, sy) > lz) return false;
    }
    if (this.rocks) {
      const fr = (u.hitRadius || 0) + 6,
        tr = (e.hitRadius || 0) * 1.2 + 6,
        m = Math.ceil(d / (ROCK.cell * 0.5));
      for (let i = 1; i < m; i++) {
        const k = i / m,
          sx = ex + dx * k,
          sy = ey + dy * k;
        if (!this.solidAt(sx, sy, ez + (tz - ez) * k)) continue;
        if (Math.hypot(sx - ex, sy - ey) > fr && Math.hypot(sx - tx, sy - ty) > tr) return false;
      }
    }
    if (w.time >= this.blockersAt) {
      this.blockersAt = w.time + 1;
      this.blockers = w.units.filter(b => b.structure && !b.dead && b.hitRadius > 14);
    }
    const L2 = d * d;
    for (const b of this.blockers) {
      if (b === e || b === u || b.dead) continue;
      const k = ((b.x - ex) * dx + (b.y - ey) * dy) / L2;
      if (k <= 0.02 || k >= 0.98) continue;
      const px = ex + dx * k - b.x,
        py = ey + dy * k - b.y,
        r = b.hitRadius * 0.7;
      if (px * px + py * py < r * r && ez + (tz - ez) * k < b.z + b.hitRadius) return false;
    }
    return true;
  }

  footTaken(u) {
    if (!soldier(u) || u.structure || !u.type) return 1;
    const t = u.type,
      m = (this.softFoot ||= new WeakMap());
    let k = m.get(t);
    if (k === undefined) m.set(t, (k = inCategory(t, 'HERO') || t.bool('Is_Named_Hero') ? 1 : FOOT_TAKEN));
    return k;
  }

  // Fixed damage into a non-hero soldier, whatever the weapon's own data says: a regular bolt from another soldier
  // (Soldier_Hits) or from a vehicle, gunship or turret (Vehicle_Hits), or a melee strike (Melee_Hits); null
  // for anything else (heroes, rockets, grenades, splash), headshot and scope bonuses included.
  fixedHit(s, hit) {
    const f = s.from;
    // Any soldier on foot that is not a hero (Dark Troopers count, though their data gives them vehicle armor).
    const soldier = u => u.foot && !u.structure && !u.flies && !inCategory(u.type, 'HERO') && !u.type.bool('Is_Named_Hero');
    if (!f || !hit || !soldier(hit)) return null;
    // Vehicles, gunships and defensive structures (turrets, towers) alike.
    const vehicle = !f.foot && (f.structure || f.kind === 'VEHICLE' || f.kind === 'AIR');
    if (!soldier(f) && !vehicle) return null;
    if (!vehicle && this.meleeOf(f)) return (hit.maxHealth / this.control.Melee_Hits) * (s.finisher ? MELEE.finisher : 1) * (f === this.body || f.remote ? this.control.Player_Damage : 1);
    const P = s.w && s.w.proj,
      cat = P ? categoryOf(P) : CAT.DEFAULT;
    if (cat === CAT.ROCKET || cat === CAT.MPTL_ROCKET || cat === CAT.MISSILE || cat === CAT.GRENADE) return null;
    return (hit.maxHealth / (vehicle ? this.control.Vehicle_Hits : this.control.Soldier_Hits)) * this.hitScale(s, hit);
  }

  hitScale(s, hit) {
    const b = this.body;
    if (s.from && s.from.remote) {
      if (!soldier(hit) || s.z < hit.z + this.heightOf(hit) * HEAD_FROM) return this.control.Player_Damage;
      s.head = true;
      return this.control.Headshot_Damage * this.control.Player_Damage;
    }
    if (!b || s.from !== b) return 1;
    let k = (this.scopedShots.has(s) ? SCOPE.damage : 1) * this.control.Player_Damage;
    if (this.role === 'rocket' && !soldier(hit) && !hit.structure) k *= LOCK.damage;
    if (!soldier(hit) || s.z < hit.z + this.heightOf(hit) * HEAD_FROM) return k;
    this.headUntil = performance.now() + 400;
    s.headshot = true;
    this.stats.heads++;
    return this.control.Headshot_Damage * k;
  }

  airStep(u, dt) {
    u.grounded = false;
    if (this.A.land) return this.touchStep(u, dt);
    const w = this.world,
      A = this.A,
      T = w.terrain,
      top = (w.n - 1) * 20;
    const want = u.speed * (A.throttle > 0 ? (A.boost ? BOOST.speed : 1) : A.throttle < 0 ? AIR.slow : AIR.cruise);
    A.v += Math.max(-u.speed * AIR.accel * dt, Math.min(u.speed * AIR.accel * dt, want - A.v));
    const rate = Math.max(1.2, Math.min(2.4, u.turn || 1.5)),
      da = wrap(A.yaw - u.heading) + A.turn * -0.6,
      step = rate * dt,
      turned = Math.abs(da) <= step ? da : Math.sign(da) * step;
    u.heading += turned;
    A.roll += (Math.max(-AIR.roll, Math.min(AIR.roll, (turned / Math.max(dt, 1e-3)) * 0.45)) - A.roll) * Math.min(1, dt * 4);
    const vz = (Math.sin(Math.max(-0.7, Math.min(0.7, A.pitch + 0.08))) * AIR.climb + A.up * AIR.lift) * Math.max(A.v, u.speed * 0.4);
    const ch = Math.cos(u.heading),
      sh = Math.sin(u.heading);
    let x = u.x + ch * A.v * dt,
      y = u.y + sh * A.v * dt,
      spin = 0;
    if (A.barrel) {
      const B = A.barrel;
      B.t = Math.min(1, B.t + dt / BOOST.roll);
      const k = B.t * B.t * (3 - 2 * B.t);
      spin = B.dir * Math.PI * 2 * k;
      const side = B.dir * BOOST.side * u.speed * Math.sin(Math.PI * B.t) * dt;
      x += sh * side;
      y -= ch * side;
      if (B.t >= 1) A.barrel = null;
    }
    x = Math.max(20, Math.min(top - 20, x));
    y = Math.max(20, Math.min(top - 20, y));
    const ground = Math.max(heightAt(T, x, y), heightAt(T, x + ch * AIR.look, y + sh * AIR.look)),
      floor = ground + Math.max(AIR.floor, (u.lift || 0) * 0.5),
      ceil = ground + AIR.ceil;
    let z = u.z + vz * dt;
    if (z < floor) z = Math.min(floor, u.z + Math.max(vz, 60) * dt + (floor - u.z) * Math.min(1, dt * 6));
    if (z < floor - 2) z = floor - 2;
    z = Math.min(ceil, z);
    const climb = dt > 0 ? (z - u.z) / dt : 0;
    A.tilt += (Math.atan2(climb, Math.max(A.v, 1)) - A.tilt) * Math.min(1, dt * 5);
    u.x = x;
    u.y = y;
    u.z = z;
    u.v = A.v;
    u.path.length = 0;
    u.target = null;
    const D = u.squad.direct;
    if (D) {
      if (u.guns && u.guns.length) w.fireGuns(u, dt);
      const wp = u.weapon;
      if (wp) {
        wp.cooldown -= dt;
        if (D.firing && D.target) w.burst(u, D.target, wp, dt);
      }
    }
    w.setAnim(u, 'move');
    w.show(u, dt);
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.quaternion
      .setFromAxisAngle(_Z, u.heading + Math.PI / 2)
      .multiply(_q.setFromAxisAngle(_Y, A.roll + spin))
      .multiply(_q.setFromAxisAngle(_X, A.tilt));
  }

  reticle() {
    this.retKey = '';
  }

  // The reticle drawn round the shot spread (gap: px from the middle to where the spread ends), in the player's
  // shape, colour and size, with the class's mark on it (a rocket's dashes, a heavy's thicker lines, a scout's
  // thinner ones, a hero's tint). Redrawn only when something in it changes.
  drawReticle(gap) {
    const C = this.cfg,
      R = RETICLE,
      k = Math.max(0.5, Math.min(2, +C.crossSize || 1)),
      shape = R.shapes.some(s => s[0] === C.crosshair) ? C.crosshair : 'cross',
      g = Math.max(R.gap * k, Math.min(R.gapMax, gap)),
      over = this.aimState(),
      key = `${shape}|${C.crossColor}|${k}|${C.crossDot}|${this.role}|${g.toFixed(1)}|${over}|${PAL.enemy}`;
    if (key === this.retKey) return;
    this.retKey = key;
    const named = R.colors.find(c => c[0] === C.crossColor),
      col = over === 'foe' ? PAL.enemy : over === 'friend' ? PAL.friend : this.role === 'hero' && (!named || named[0] === 'white') ? R.hero : (named || R.colors[0])[2],
      t = R.line * k * (this.role === 'heavy' ? 1.4 : this.role === 'scout' ? 0.75 : 1),
      L = R.arm * k,
      dash = this.role === 'rocket' ? ` stroke-dasharray="${(3 * k).toFixed(1)} ${(2.5 * k).toFixed(1)}"` : '',
      parts = [],
      f = v => v.toFixed(2),
      line = (x1, y1, x2, y2) => parts.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`),
      arc = (r, a0, a1) => {
        const p = a => `${f(r * Math.cos(a))} ${f(r * Math.sin(a))}`;
        parts.push(`<path d="M ${p(a0)} A ${f(r)} ${f(r)} 0 0 1 ${p(a1)}"/>`);
      };
    let dot = C.crossDot !== false;
    if (shape === 'cross' || shape === 'crossdot' || shape === 'tcross') {
      line(g, 0, g + L, 0);
      line(-g, 0, -g - L, 0);
      line(0, g, 0, g + L);
      if (shape !== 'tcross') line(0, -g, 0, -g - L);
      if (shape === 'crossdot') dot = true;
    } else if (shape === 'ring' || shape === 'ringdot') {
      parts.push(`<circle r="${f(g + t / 2)}"/>`);
      if (shape === 'ringdot') dot = true;
    } else if (shape === 'brackets') {
      const r = g + t / 2 + 1,
        w = 0.42;
      for (let i = 0; i < 4; i++) arc(r, (i + 0.5) * (Math.PI / 2) - w, (i + 0.5) * (Math.PI / 2) + w);
    } else if (shape === 'chevron') {
      const y = g + t / 2;
      parts.push(`<polyline points="${f(-L)} ${f(y + L * 0.8)} 0 ${f(y)} ${f(L)} ${f(y + L * 0.8)}"/>`);
    } else dot = true;
    // over a friend: a slash through it (hold fire)
    if (over === 'friend') line(-(g + L) * 0.72, (g + L) * 0.72, (g + L) * 0.72, -(g + L) * 0.72);
    const s = Math.ceil(2 * (g + L + t + 4)),
      h = s / 2,
      shapes = parts.join(''),
      d = R.dot * k * (shape === 'dot' ? 1.5 : 1),
      dots = dot ? `<circle r="${f(d / 2 + 1)}" fill="rgba(0,0,0,.55)"/><circle r="${f(d / 2)}" fill="${col}"/>` : '';
    this.cross.style.width = this.cross.style.height = `${s}px`;
    this.cross.style.margin = `${-h}px 0 0 ${-h}px`;
    this.cross.innerHTML =
      `<svg width="${s}" height="${s}" viewBox="${-h} ${-h} ${s} ${s}" fill="none" style="display:block">` +
      `<g stroke="rgba(0,0,0,.55)" stroke-width="${f(t + 2)}"${dash}>${shapes}</g>` +
      `<g stroke="${col}" stroke-width="${f(t)}"${dash}>${shapes}</g>${dots}</svg>`;
  }

  // What the aim is on: 'foe' (a seen enemy), 'friend' (one of ours) or ''.
  aimState() {
    const b = this.body,
      h = this.aimHit,
      w = this.world;
    if (!b || b.dead || !h || h.dead || h.side < 0 || h.squad?.native) return '';
    if (w.enemy(b, h)) return h.cloaked ? '' : 'foe';
    return w.ally(b.side, h.side) ? 'friend' : '';
  }

  // Mouse aim assist: is a foe under or near the aim (asked at most every MOUSE_ASSIST.every ms)?
  assistNow() {
    const now = performance.now();
    if (now - (this.assistAt || 0) < MOUSE_ASSIST.every) return this.assistWas;
    this.assistAt = now;
    return (this.assistWas = this.assistTarget());
  }

  // Aiming down the sights pulls the aim part of the way onto the seen foe nearest it (within MOUSE_ASSIST.cone).
  aimSnap() {
    const b = this.body,
      E = this.eyeAt,
      w = this.world,
      M = MOUSE_ASSIST;
    if (!b || b.dead || !E || this.seatOf()) return;
    const cy = Math.cos(this.yaw),
      sy = Math.sin(this.yaw),
      cp = Math.cos(this.pitch),
      sp = Math.sin(this.pitch);
    let best = null,
      ba = M.cone;
    for (const e of w.foesNear(b.x, b.y, (b.range || 400) * 1.2)) {
      if (e.dead || e.inside || e.side < 0 || e.cloaked || !w.enemy(b, e)) continue;
      const dx = e.x - E.x,
        dy = e.y - E.y,
        dz = e.z + (soldier(e) ? this.heightOf(e) * 0.7 : Math.max(e.aimZ || 0, 6)) - E.z,
        l = Math.hypot(dx, dy, dz);
      if (l < 1) continue;
      const a = Math.acos(Math.max(-1, Math.min(1, (dx * cy * cp + dy * sy * cp + dz * sp) / l)));
      if (a < ba && this.sees(b, e)) {
        ba = a;
        best = [dx, dy, dz];
      }
    }
    if (!best) return;
    const [dx, dy, dz] = best;
    this.yaw = wrap(this.yaw + wrap(Math.atan2(dy, dx) - this.yaw) * M.snap);
    this.pitch = Math.max(-1.4, Math.min(1.35, this.pitch + (Math.atan2(dz, Math.hypot(dx, dy)) - this.pitch) * M.snap));
  }

  // A damage number over what the player hit (a setting, on by default); hits on one target in quick succession
  // add up in one number.
  damageNumber(u, amount) {
    if (!(amount > 0) || this.cfg.dmgNumbers === false) return;
    const now = performance.now(),
      list = (this.dmgNums ||= []),
      head = now < this.headUntil && now > this.headUntil - 380 && soldier(u),
      kill = u.dead;
    let n = list.find(d => d.u === u && now - d.at < DMG_NUM.stack);
    if (!n) {
      if (list.length >= DMG_NUM.max) list.shift().el.remove();
      const el = document.createElement('div');
      el.className = 'sh-dmg';
      (this.dmgLayer ||= Object.assign(this.hud.appendChild(document.createElement('div')), { style: 'position:absolute;inset:0;pointer-events:none;overflow:hidden' })).appendChild(el);
      n = { u, el, sum: 0, x: u.x, y: u.y, z: u.z + (soldier(u) ? this.heightOf(u) * 0.95 : Math.max(u.aimZ || 0, 6) * 1.6), jx: (Math.random() - 0.5) * 18 };
      list.push(n);
    }
    n.sum += amount;
    n.at = now;
    n.head ||= head;
    n.kill ||= kill;
    n.el.textContent = String(Math.max(1, Math.round(n.sum)));
    n.el.className = `sh-dmg${n.kill ? ' kill' : n.head ? ' head' : ''}`;
  }

  // The muzzle flash of a shot the player fired: a bright star at the gun's muzzle, in the bolt's colour.
  muzzleFlash(s) {
    const T = this.twist,
      g = this.game,
      P = s.w && s.w.proj;
    if (!P || this.rideQ || this.gunQ || this.post || !g.scene) return;
    const c = categoryOf(P);
    if (c === CAT.GRENADE || c === CAT.BOMB || c === CAT.LIGHT_SABER) return;
    if (!this.flashTex) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const x = cv.getContext('2d'),
        r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.18, 'rgba(255,255,255,.9)');
      r.addColorStop(0.45, 'rgba(255,255,255,.28)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = r;
      x.fillRect(0, 0, 64, 64);
      // four short rays
      x.globalCompositeOperation = 'lighter';
      x.fillStyle = 'rgba(255,255,255,.55)';
      x.fillRect(4, 30, 56, 4);
      x.fillRect(30, 4, 4, 56);
      this.flashTex = new THREE.CanvasTexture(cv);
      this.flashTex.colorSpace = THREE.SRGBColorSpace;
    }
    const sp = (this.flashPool ||= []).find(f => !f.visible) || this.newFlash();
    if (!sp) return;
    const t = this.tintOf(P),
      at = T.muzzle && T.muzzle.parent && this.body?.holder?.visible !== false ? T.muzzle.getWorldPosition(_mf) : _mf.set(s.x, s.y, s.z ?? this.body.z + 8);
    sp.position.copy(at);
    sp.material.color.setRGB(0.45 + t[0] * 0.75, 0.45 + t[1] * 0.75, 0.45 + t[2] * 0.75);
    sp.material.rotation = Math.random() * Math.PI;
    sp.material.opacity = 1;
    sp.scale.setScalar(MUZZLE_FLASH.size * (0.8 + Math.random() * 0.4));
    sp.visible = true;
    sp.userData.until = performance.now() + MUZZLE_FLASH.time;
  }

  newFlash() {
    if (this.flashPool.length >= 6) return null;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.renderOrder = 7;
    sp.visible = false;
    this.game.scene.add(sp);
    this.flashPool.push(sp);
    return sp;
  }

  // A shot landing: sparks off what it hit, and off the ground the ground's own puff and a scorch (see IMPACT).
  hitFx(s) {
    const P = s.w && s.w.proj,
      E = this.eyeAt,
      g = this.game,
      w = this.world;
    if (!P || s.expired || (!s.struck && !s.ground)) return;
    const c = categoryOf(P);
    if (c === CAT.ROCKET || c === CAT.MPTL_ROCKET || c === CAT.MISSILE || c === CAT.GRENADE || c === CAT.BOMB || c === CAT.LIGHT_SABER) return;
    const x = s.ax ?? s.x,
      y = s.ay ?? s.y,
      mine = !!s.from && this.mine(s.from);
    if (!mine && (!E || (x - E.x) ** 2 + (y - E.y) ** 2 > IMPACT.reach * IMPACT.reach)) return;
    const k = mine ? 1 : IMPACT.others,
      t = this.tintOf(P),
      hit = s.struck;
    if (hit) {
      const z = s.z ?? hit.z + 6;
      this.sparks(x, y, z, Math.round((soldier(hit) ? IMPACT.armor : IMPACT.metal) * k), t, soldier(hit) ? 0.7 : 1.15);
      return;
    }
    const z = heightAt(w.terrain, x, y),
      kind = groundKind(w, x, y),
      D = g.decals;
    if (kind !== 'water' && kind !== 'snow') this.sparks(x, y, z + 0.4, Math.round((kind === 'concrete' ? IMPACT.hard : IMPACT.soft) * k), t, 0.8);
    if (!D) return;
    if (Math.random() < IMPACT.scorch * (mine ? 1 : 0.6)) D.surface('EXPLOSION_SCORCH_MARK_TINY', x, y);
    const e = D.surface(s.from && soldier(s.from) ? 'PROJECTILE_INFANTRY' : 'PROJECTILE', x, y),
      file = e && e.particle ? db.type(e.particle)?.str('Land_Model_Name') : '',
      fx = g.fx;
    if (file && fx && fx.systems.length < 280 && fx.ready(file)) fx.burst(file, x, y, z + 0.5, mine ? 1 : 0.8);
    if (mine && e && e.sound && Math.random() < IMPACT.ricochet) g.audio?.play(e.sound, x, y);
  }

  // A craft that came down from the space battle (Orbital Battlefront) is got out of on the ground: in the air the
  // exit key sets it down first (touchStep), and it is left parked there for anyone to fly off in again.
  mustLand() {
    const v = this.rideQ?.members[0];
    return !!v && !v.dead && v.flies && !!v.fromSpace && v.pilot === this.A;
  }

  // The handling of its own of the craft the player flies (see orbitflight.js), while it flies; null when it has none.
  ownHandling() {
    const v = this.rideQ?.members[0];
    return this.state === 'alive' && v && !v.dead && v.handling && v.pilot === this.A && !this.A.land ? v.handling : null;
  }

  touchDown() {
    if (this.A.land) return;
    this.A.land = { t: 0 };
    this.A.boost = false;
    this.A.barrel = null;
    this.note(ownText('Setting down'));
  }

  // Setting down: slowing to a stop and sinking to the ground (the parked height) with the wings level, then out.
  touchStep(u, dt) {
    const w = this.world,
      A = this.A,
      top = (w.n - 1) * 20;
    A.land.t += dt;
    A.v = Math.max(0, A.v - Math.max(u.speed, 20) * AIR.accel * TOUCH.brake * dt);
    const x = Math.max(20, Math.min(top - 20, u.x + Math.cos(u.heading) * A.v * dt)),
      y = Math.max(20, Math.min(top - 20, u.y + Math.sin(u.heading) * A.v * dt)),
      g = heightAt(w.terrain, x, y) + Math.min(u.lift || 0, 6);
    u.x = x;
    u.y = y;
    u.z = Math.max(g, u.z - Math.max(TOUCH.sink, (u.z - g) * TOUCH.ease) * dt);
    u.v = A.v;
    A.roll -= A.roll * Math.min(1, dt * 4);
    A.tilt -= A.tilt * Math.min(1, dt * 4);
    u.path.length = 0;
    u.target = null;
    w.setAnim(u, 'move');
    w.show(u, dt);
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.quaternion
      .setFromAxisAngle(_Z, u.heading + Math.PI / 2)
      .multiply(_q.setFromAxisAngle(_Y, A.roll))
      .multiply(_q.setFromAxisAngle(_X, A.tilt));
    if (u.z > g + 0.5 || A.v > TOUCH.still) return;
    A.land = null;
    A.v = 0;
    u.grounded = true;
    this.leave();
  }

  // n sparks flying off (x, y, z), hot white going to the bolt's colour t, `big` their size and speed.
  sparks(x, y, z, n, t, big) {
    const S = (this.sparkList ||= []);
    for (let i = 0; i < n && S.length < IMPACT.max; i++) {
      const a = Math.random() * Math.PI * 2,
        up = 0.25 + Math.random() * 0.75,
        v = (40 + Math.random() * 90) * big,
        h = Math.sqrt(1 - up * up);
      S.push({ x, y, z, vx: Math.cos(a) * h * v, vy: Math.sin(a) * h * v, vz: up * v, age: 0, life: 0.12 + Math.random() * 0.25, big, t });
    }
  }

  // Per frame: sparks, muzzle flashes and damage numbers.
  feelFx(dt, cam) {
    const now = performance.now();
    for (const f of this.flashPool || []) {
      if (!f.visible) continue;
      const left = (f.userData.until - now) / MUZZLE_FLASH.time;
      if (left <= 0) f.visible = false;
      else f.material.opacity = Math.min(1, left * 1.6);
    }
    const S = this.sparkList;
    if (S && (S.length || this.sparkBatch)) {
      if (!this.sparkBatch) {
        this.sparkBatch = new LaserBatch(IMPACT.max, false);
        this.game.scene.add(this.sparkBatch.mesh);
      }
      const B = this.sparkBatch,
        u = B.mesh.material.uniforms,
        span = 1 / Math.max(1, cam.far - cam.near),
        L = (this.sparkLook ||= { kite: false, u: 0.5, v: 0, size: 0.25, r: 1, g: 1, b: 1 });
      if (u?.depthSpan) u.depthSpan.value.set(span, cam.near * span);
      if (u?.zScale) u.zScale.value = 1;
      B.begin();
      for (let i = S.length - 1; i >= 0; i--) {
        const p = S[i];
        p.age += dt;
        if (p.age >= p.life) {
          S[i] = S[S.length - 1];
          S.pop();
          continue;
        }
        p.vz -= IMPACT.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const sp = Math.hypot(p.vx, p.vy, p.vz) || 1,
          f = 1 - p.age / p.life,
          hot = Math.min(1, f * 1.6);
        L.r = (1.6 * hot + p.t[0] * (1 - hot)) * f * 1.6;
        L.g = (1.25 * hot + p.t[1] * 0.8 * (1 - hot)) * f * 1.6;
        L.b = (0.8 * hot + p.t[2] * 0.6 * (1 - hot)) * f * 1.6;
        B.add(p.x, p.y, p.z, p.vx / sp, p.vy / sp, p.vz / sp, Math.min(4, sp * 0.022) * p.big, 0.16 * p.big, L);
      }
      B.end();
    }
    const list = this.dmgNums;
    if (list && list.length) {
      // the camera was placed this frame: bring its view matrix up to date before projecting (drawTags does the same)
      cam.updateMatrixWorld();
      const W = innerWidth,
        H = innerHeight;
      for (let i = list.length - 1; i >= 0; i--) {
        const d = list[i],
          age = (now - d.at) / DMG_NUM.life;
        if (age >= 1) {
          d.el.remove();
          list.splice(i, 1);
          continue;
        }
        _dn.set(d.x, d.y, d.z).project(cam);
        if (_dn.z > 1 || _dn.z < -1) {
          d.el.style.opacity = '0';
          continue;
        }
        const px = ((_dn.x + 1) / 2) * W + d.jx,
          py = ((1 - _dn.y) / 2) * H - age * DMG_NUM.rise,
          pop = 1 + Math.max(0, 0.35 - (now - d.at) / 300);
        d.el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
        d.el.style.opacity = String(Math.min(1, (1 - age) * 3));
      }
    }
  }

  saveCfg() {
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(this.cfg));
    } catch {}
  }

  setCfg(key, value) {
    const C = this.cfg;
    C[key] = value;
    if (key === 'view') this.third = value !== 'first';
    if (key === 'crosshair' || key.startsWith('cross')) this.reticle();
    if (key === 'colorblind') {
      usePalette(value);
      this.feedDirty = true;
      this.annDirty = true;
    }
    this.saveCfg();
  }

  openSettings() {
    if (!this.setEl) this.buildSettings();
    this.setEl.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.fire = this.zoom = false;
  }

  closeSettings() {
    if (this.setEl) this.setEl.style.display = 'none';
  }

  buildSettings() {
    const rangeFill = i => i.style.setProperty('--fill', `${((i.value - i.min) / (i.max - i.min || 1)) * 100}%`);
    const E = (this.setEl = document.createElement('div'));
    E.className = 'sh-set';
    E.style.display = 'none';
    E.innerHTML = `<div class="sh-panel sh-set-box"><div class="sh-head"><div class="sh-title">${ownText('Battlefront Settings')}</div></div><div class="sh-set-body"></div><div class="sh-foot"><div></div><button class="sh-btn sh-go">${ownText('Done')}</button></div></div>`;
    document.body.appendChild(E);
    const body = E.querySelector('.sh-set-body'),
      C = this.cfg;
    const row = (label, input) => {
      const r = document.createElement('label');
      r.className = 'sh-set-row';
      const t = document.createElement('span');
      t.textContent = label;
      r.append(t, input);
      body.appendChild(r);
      return input;
    };
    const range = (label, key, min, max, step, fmt) => {
      const wrapEl = document.createElement('div'),
        i = document.createElement('input'),
        v = document.createElement('b');
      wrapEl.className = 'sh-set-range';
      i.type = 'range';
      i.className = 'sh-range';
      i.min = min;
      i.max = max;
      i.step = step;
      i.value = C[key];
      v.textContent = fmt(C[key]);
      rangeFill(i);
      i.oninput = () => {
        this.setCfg(key, +i.value);
        v.textContent = fmt(+i.value);
        rangeFill(i);
      };
      wrapEl.append(i, v);
      row(label, wrapEl);
    };
    const check = (label, get, set) => {
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.className = 'sh-check';
      i.checked = get();
      i.onchange = () => set(i.checked);
      row(label, i);
    };
    const pick = (label, key, opts) => {
      const i = document.createElement('select');
      i.className = 'sh-in';
      for (const [v, t] of opts) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = ownText(t);
        i.appendChild(o);
      }
      i.value = C[key];
      i.onchange = () => this.setCfg(key, i.value);
      row(label, i);
    };
    range(ownText('Field of view'), 'fov', 55, 100, 1, v => ownText('{v} deg', { v }));
    range(ownText('Mouse sensitivity'), 'sens', 0.3, 2.5, 0.05, v => `${v.toFixed(2)}x`);
    range(ownText('Aiming sensitivity'), 'ads', 0.3, 2, 0.05, v => `${v.toFixed(2)}x`);
    check(ownText('Invert look'), () => C.invert, v => this.setCfg('invert', v));
    pick(ownText('Default view'), 'view', [
      ['third', ownText('Third person')],
      ['first', ownText('First person')]
    ]);
    pick(ownText('Reticle shape'), 'crosshair', RETICLE.shapes);
    pick(
      ownText('Reticle colour'),
      'crossColor',
      RETICLE.colors.map(([v, t]) => [v, t])
    );
    range(ownText('Reticle size'), 'crossSize', 0.6, 1.8, 0.05, v => `${v.toFixed(2)}x`);
    check(ownText('Reticle centre dot'), () => C.crossDot !== false, v => this.setCfg('crossDot', v));
    check(ownText('Damage numbers'), () => C.dmgNumbers !== false, v => this.setCfg('dmgNumbers', v));
    check(ownText('Mouse aim assist'), () => !!C.mouseAssist, v => this.setCfg('mouseAssist', v));
    check(ownText('Head bob'), () => C.bob, v => this.setCfg('bob', v));
    check(ownText('Full-body soldier animation'), () => C.rig !== false, v => this.setCfg('rig', v));
    check(ownText('Shuttle deploys'), () => C.shuttle !== false, v => this.setCfg('shuttle', v));
    check(ownText('Air battle overhead'), () => C.sky !== false, v => {
      this.setCfg('sky', v);
      this.sky?.setOn(v);
    });
    const level = (label, name, key, id) => {
      const wrapEl = document.createElement('div'),
        i = document.createElement('input'),
        v = document.createElement('b'),
        now = Math.round((typeof globalThis[name] === 'number' ? globalThis[name] : globalThis[name] === false ? 0 : name === 'shooterFocus' ? 1 : 0) * 100),
        txt = n => (n > 0 ? `${n}%` : ownText('Off'));
      wrapEl.className = 'sh-set-range';
      i.type = 'range';
      i.className = 'sh-range';
      i.min = 0;
      i.max = 100;
      i.step = 5;
      i.value = now;
      v.textContent = txt(now);
      rangeFill(i);
      i.oninput = () => {
        rangeFill(i);
        const n = +i.value;
        globalThis[name] = n / 100;
        v.textContent = txt(n);
        try {
          localStorage.setItem(key, String(n));
        } catch {}
        const page = document.getElementById(id);
        if (page) page.value = n;
      };
      wrapEl.append(i, v);
      row(label, wrapEl);
    };
    level(ownText('Aim focus blur'), 'shooterFocus', 'swr-shooter-focus', 'optShooterFocus');
    level(ownText('Motion blur'), 'shooterBlur', 'swr-shooter-blur', 'optShooterBlur');
    check(ownText('Colourblind-safe markers'), () => C.colorblind, v => this.setCfg('colorblind', v));
    check(ownText('Gamepad aim assist'), () => C.assist, v => this.setCfg('assist', v));
    E.querySelector('.sh-go').onclick = () => this.closeSettings();
    E.addEventListener('mousedown', e => e.stopPropagation());
    E.addEventListener('keydown', e => e.stopPropagation());
  }

  // Who has the controller: 'own' while Battlefront reads it itself, 'deploy' for the deploy screen, where the right
  // stick moves the pointer, 'map' for the tactical view and 'menu' for the settings. In space the craft there says it.
  padMode() {
    if (this.link?.inSpace && !this.link.maps.open) return this.link.space?.spaceShooter?.padMode() || 'own';
    if (this.setEl && this.setEl.style.display !== 'none') return 'menu';
    if (this.state === 'command') return 'map';
    return this.state === 'alive' || this.waves?.inRoom() ? 'own' : 'deploy';
  }

  // Which of the player's button layouts the controller has while Battlefront reads it itself.
  padLayoutId() {
    if (this.link?.inSpace && !this.link.maps.open) return this.link.space?.spaceShooter?.padLayoutId();
    return 'land';
  }

  // The tactical view's own buttons over those of a battle from above; true for one it took.
  padCommand(button, hasModifier) {
    if (this.link?.inSpace && !this.link.maps.open) return !!this.link.space?.spaceShooter?.padCommand(button, hasModifier);
    if (this.state !== 'command') return false;
    if (button === 11 && !hasModifier) this.ov.keyPress();
    else if (button === 9 && hasModifier) this.ov.deployMenu();
    else return false;
    return true;
  }

  gamepad(real) {
    const gp = gamePad(),
      M = this.padMove;
    if (!gp || (this.link?.inSpace && !this.link.maps.open)) {
      if (this.padOn) this.fire = this.zoom = false;
      this.padWas.length = 0;
      M.f = M.s = 0;
      return;
    }
    const B = i => !!gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > PAD.trigger),
      was = this.padWas,
      down = i => B(i) && !was[i],
      up = i => !B(i) && was[i],
      dz = v => (Math.abs(v) < PAD.dead ? 0 : Math.sign(v) * ((Math.abs(v) - PAD.dead) / (1 - PAD.dead)) ** 1.6),
      ax = i => dz(gp.axes[i] || 0);
    const lx = ax(0),
      ly = ax(1),
      rx = ax(2),
      ry = ax(3);
    const any = lx || ly || rx || ry || gp.buttons.some(b => b && b.pressed);
    if (any) this.padActive = true;
    if (this.hintEl?.closesOnPress && gp.buttons.some((button, i) => down(i))) this.hintEl.close();
    if (any && !this.padOn) {
      this.padOn = true;
      this.note(ownText('Gamepad connected - left stick moves, right stick looks, triggers aim and fire'));
    }
    if (this.state === 'command') {
      M.f = M.s = 0;
    } else if (this.state !== 'alive') {
      M.f = M.s = 0;
      if (this.link?.maps.choosing && this.panel.style.display !== 'none') {
        if (down(14) || down(15)) this.link.maps.focusBattle(down(15));
        if (down(0)) this.link.maps.confirmBattle();
        return;
      }
      if (down(0)) {
        if (this.introUntil > performance.now()) this.introUntil = 0;
        else this.deploy();
      }
      if ((down(14) || down(15)) && this.panel.style.display !== 'none') {
        const cls = this.cards();
        if (cls.length) {
          const i = Math.max(0, cls.findIndex(c => c.unit === this.pick?.unit && c.vehicle === this.pick.vehicle));
          this.pick = cls[(i + (down(15) ? 1 : cls.length - 1)) % cls.length];
          this.refreshDeploy(true);
        }
      }
      if ((down(4) || down(5)) && this.panel.style.display !== 'none') {
        const pts = this.spawnSpots();
        if (pts.length) {
          const i = Math.max(0, pts.indexOf(this.from));
          this.from = pts[(i + (down(5) ? 1 : pts.length - 1)) % pts.length];
          this.refreshDeploy(true);
        }
      }
      if (down(9)) this.openSettings();
    } else if (!this.setEl || this.setEl.style.display === 'none') {
      M.f = -ly;
      M.s = lx;
      if (down(10)) M.run = !M.run;
      if (Math.hypot(lx, ly) < 0.3) M.run = false;
      const C = this.cfg;
      let rate = PAD.look * C.sens * real * (this.zoom ? PAD.adsLook * C.ads : 1);
      if (C.assist && (rx || ry) && this.assistTarget()) rate *= PAD.assist;
      this.yaw = wrap(this.yaw - rx * rate);
      this.pitch = Math.max(-1.4, Math.min(1.35, this.pitch - ry * rate * (C.invert ? -1 : 1)));
      if (down(7)) this.fire = true;
      if (up(7)) this.fire = false;
      if (down(6)) this.zoom = true;
      if (up(6)) this.zoom = false;
      if (B(8) && down(0) && this.ov?.on) this.ov.keyPress();
      else if (down(0)) this.P.jump = true;
      if (down(1) && !this.seatOf()) this.crouched = !this.crouched;
      if (down(2)) this.seated() ? this.leave() : this.enter();
      if (down(3)) {
        if (this.seatOf() && !this.post) this.cockpit = !this.cockpit;
        else this.third = !this.third;
      }
      if (down(5)) this.P.dodge = true;
      if (down(4)) this.nadeHeld = true;
      if (up(4) && this.nadeHeld) {
        this.nadeHeld = false;
        this.throwNade();
      }
      if (down(12)) this.ability(0);
      if (down(14)) this.ability(1);
      if (down(15)) this.ability(2);
      if (down(13)) {
        if (this.link) this.link.maps.toggle();
        else this.bigMap.style.display = this.bigMap.style.display === 'none' ? 'flex' : 'none';
      }
      this.scoreEl.style.display = B(8) || held(this.keys, 'SHOOTER_SCORES') ? 'block' : 'none';
      if (down(9)) this.openSettings();
    }
    for (let i = 0; i < gp.buttons.length; i++) was[i] = B(i);
  }

  assistTarget() {
    const b = this.body,
      E = this.eyeAt,
      w = this.world;
    if (!b || !E) return false;
    const h = this.aimHit;
    if (h && !h.dead && h.side >= 0 && w.enemy(b, h)) return true;
    const cy = Math.cos(this.yaw),
      sy = Math.sin(this.yaw),
      cp = Math.cos(this.pitch),
      sp = Math.sin(this.pitch),
      R = (b.range || 400) * 1.2;
    for (const e of w.foesNear(b.x, b.y, R)) {
      if (e.dead || e.inside || e.side < 0 || !w.enemy(b, e)) continue;
      const dx = e.x - E.x,
        dy = e.y - E.y,
        dz = e.z + (e.aimZ || 6) - E.z,
        l = Math.hypot(dx, dy, dz);
      if (l < 1) continue;
      if (Math.acos(Math.max(-1, Math.min(1, (dx * cy * cp + dy * sy * cp + dz * sp) / l))) < PAD.cone) return true;
    }
    return false;
  }

  hints() {
    if (this.hinted) return;
    this.hinted = true;
    let seen = false;
    try {
      seen = localStorage.getItem('swr-shooter-hints') === '1';
    } catch {}
    if (seen) return;
    try {
      localStorage.setItem('swr-shooter-hints', '1');
    } catch {}
    this.showControls(15000);
  }

  toggleControls() {
    if (this.hintEl?.isConnected) return this.hintEl.close();
    if (performance.now() - (this.hintClosedAt || 0) < 100) return;
    this.showControls(0);
  }

  showControls(closeAfter) {
    this.hintEl?.close?.();
    const K = id => keyName(keysOf(id)[0] || null),
      pad = text => padText('land', text),
      abilities = [BUTTON.UP, BUTTON.LEFT, BUTTON.RIGHT],
      E = document.createElement('div');
    E.className = 'sh-hints';
    const rows = [
      [ownText('Move'), `${K('SCROLL_UP')} ${K('SCROLL_LEFT')} ${K('SCROLL_DOWN')} ${K('SCROLL_RIGHT')}`, ownText('Left stick')],
      [ownText('Look, fire, aim'), ownText('Mouse, left and right button'), pad('Right stick, RT, LT')],
      [ownText('Sprint, crouch, jump'), `${K('SHOOTER_SPRINT')}, ${K('SHOOTER_CROUCH')}, ${K('SHOOTER_JUMP')}`, pad('L3, B, A')],
      [ownText('Dodge'), K('SHOOTER_DODGE'), pad('RB')],
      [ownText('Scope in / out'), ownText('Wheel up / down while aiming'), ''],
      [ownText('Thermal detonator'), ownText('hold {key}', { key: K('SHOOTER_GRENADE') }), pad('hold LB')],
      [ownText('Reload / cell swap'), K('SHOOTER_RELOAD'), ownText('automatic when empty or overheated')],
      [ownText('Enter or leave'), K('SHOOTER_ENTER'), pad('X')],
      [ownText('Abilities'), `${K('SHOOTER_ABILITY_1')} ${K('SHOOTER_ABILITY_2')} ${K('SHOOTER_ABILITY_3')}`, isPadMoved('land', abilities) ? abilities.map(button => padKey('land', button)).join(', ') : ownText('D-pad')],
      [ownText('View, map, scores'), `${K('DIRECT_VIEW')}, ${K('SHOOTER_MAP')}, ${K('SHOOTER_SCORES')}`, pad('Y, D-pad down, View')],
      [ownText('Settings'), K('SHOOTER_SETTINGS'), pad('Menu (hold: game menu)')],
      [ownText('Show controls'), K('SHOOTER_CONTROLS'), '-'],
      ...(this.ov?.on ? [[ownText('Tactical view'), ownText('{key}, scroll out', { key: K('SHOOTER_OVERLORD') }), `${pad('View + A')}; ${ownText('there {key} takes a unit', { key: padKey('battle', BUTTON.R3) })}`]] : [])
    ];
    E.innerHTML = `<div class="sh-hints-t">${ownText('Controls')}</div><table></table><div class="sh-hints-k">${ownText('Click or press any key to close')}</div>`;
    const t = E.querySelector('table');
    for (const [a, k, p] of rows) {
      const tr = document.createElement('tr');
      for (const v of [a, k, p]) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.appendChild(td);
      }
      t.appendChild(tr);
    }
    document.body.appendChild(E);
    const close = () => {
      if (!E.isConnected) return;
      E.remove();
      E.closesOnPress = false;
      this.hintClosedAt = performance.now();
      removeEventListener('keydown', close, true);
      removeEventListener('mousedown', close, true);
      clearTimeout(timer);
    };
    const timer = closeAfter > 0 ? setTimeout(close, closeAfter) : 0;
    setTimeout(() => {
      if (!E.isConnected) return;
      E.closesOnPress = true;
      addEventListener('keydown', close, true);
      addEventListener('mousedown', close, true);
    }, 600);
    E.close = close;
    this.hintEl = E;
  }

  postFor(R) {
    if (!this.postReady) return null;
    let P = this.postFx;
    if (!P) {
      P = this.postFx = new PostFX(R);
      P.strength = GRADE.bloom;
      P.mBright.uniforms.cutoff.value = GRADE.cutoff;
      this.lens = lensMaterial();
      P.finish = mid => {
        const u = this.lens.uniforms;
        u.map.value = mid.texture;
        u.texel.value.set(1 / mid.width, 1 / mid.height);
        P.pass(this.lens, P.output);
      };
      this.postCompiled = !R.compileAsync || !!R.isMirror || R === this.game.gpu;
      if (!this.postCompiled)
        (async () => {
          for (const m of [P.mBright, P.mBlur, P.mCombine, this.lens]) {
            P.quad.material = m;
            await Promise.resolve(R.compileAsync(P.quad, P.quadCam, P.quadScene)).catch(() => {});
          }
          this.postCompiled = true;
        })();
    }
    if (!this.postCompiled) return null;
    P.r = R;
    if (P.w !== innerWidth || P.h !== innerHeight || P.pr !== R.getPixelRatio()) {
      P.resize(innerWidth, innerHeight);
      P.pr = R.getPixelRatio();
    }
    P.bloom = !!gfx.bloom;
    this.grade();
    return P;
  }

  grade() {
    const u = this.lens.uniforms,
      sc = lighting.sunColor.value,
      top = Math.max(1e-3, sc.r, sc.g, sc.b),
      orbitalLight = this.link?.entry?.spaceLight(this.ownHandling()?.orbitalLight) || 0,
      surface = 1 - orbitalLight,
      k = GRADE.sun * surface,
      real = this.realDt || 0.016;
    u.tint.value.setRGB(1 + (sc.r / top - 1) * k, 1 + (sc.g / top - 1) * k, 1 + (sc.b / top - 1) * k);
    const spacePost = this.link?.space?.spaceShooter?.r?.post;
    this.postFx.strength = GRADE.bloom * surface + (spacePost?.strength ?? 1) * orbitalLight;
    this.postFx.mBright.uniforms.cutoff.value = GRADE.cutoff * surface + (spacePost?.mBright?.uniforms.cutoff.value ?? 0.9) * orbitalLight;
    u.sat.value = 1 + (GRADE.sat - 1) * surface;
    u.contrast.value = 1 + (GRADE.contrast - 1) * surface;
    u.vignette.value = GRADE.vignette * surface;
    const focus = typeof globalThis.shooterFocus === 'number' ? globalThis.shooterFocus : globalThis.shooterFocus === false ? 0 : 1,
      aim = this.state === 'alive' && this.zoom && focus > 0 && !(this.role === 'scout' && !this.seatOf());
    this.focusK += ((aim ? focus : 0) - this.focusK) * Math.min(1, real * GRADE.focus);
    u.focus.value = this.focusK < 0.01 ? 0 : this.focusK;
    const L = this.lastLook || (this.lastLook = { yaw: this.yaw, pitch: this.pitch });
    let mx = 0,
      my = 0;
    const blur = typeof globalThis.shooterBlur === 'number' ? globalThis.shooterBlur : globalThis.shooterBlur ? 1 : 0;
    if (blur > 0 && this.state === 'alive' && orbitalLight < 1) {
      const cam = this.game.camera,
        fy = (cam.fov * Math.PI) / 180,
        fx = 2 * Math.atan(Math.tan(fy / 2) * cam.aspect);
      mx = (wrap(this.yaw - L.yaw) / fx) * GRADE.motion * blur;
      my = (-(this.pitch - L.pitch) / fy) * GRADE.motion * blur;
      const l = Math.hypot(mx, my);
      if (l > GRADE.motionMax) {
        mx *= GRADE.motionMax / l;
        my *= GRADE.motionMax / l;
      }
    }
    u.motion.value.set(mx, my);
    L.yaw = this.yaw;
    L.pitch = this.pitch;
  }

  shadowPass(on) {
    const bay = this.waves?.room?.bay;
    if (bay && !this.waves.room.exited) bay.castPass(on);
  }

  shadowBox(size) {
    const bay = this.waves?.room?.bay;
    if (bay && !this.waves.room.exited) {
      const v = bay.shadowView(),
        tx = (2 * v.half) / Math.max(1, size);
      return { x: Math.round(v.x / tx) * tx, y: Math.round(v.y / tx) * tx, z: v.z, half: v.half, every: true, dir: { x: Math.cos(v.yaw) * BAY_LIGHT.tilt - Math.sin(v.yaw) * BAY_LIGHT.side, y: Math.sin(v.yaw) * BAY_LIGHT.tilt + Math.cos(v.yaw) * BAY_LIGHT.side, z: 1 } };
    }
    if ((this.state !== 'alive' && !(this.benchN && this.watched)) || !this.eyeAt) return null;
    const half = SHADOW.half,
      tx = (2 * half) / Math.max(1, size),
      x = this.eyeAt.x + Math.cos(this.yaw) * half * SHADOW.ahead,
      y = this.eyeAt.y + Math.sin(this.yaw) * half * SHADOW.ahead;
    return { x: Math.round(x / tx) * tx, y: Math.round(y / tx) * tx, half, far: this.sky?.space?.ready && this.sky.on ? SHADOW.skyFar : undefined };
  }

  flashAt(s) {
    const c = s.w && s.w.proj ? categoryOf(s.w.proj) : -1;
    if (c !== CAT.ROCKET && c !== CAT.MPTL_ROCKET && c !== CAT.MISSILE && c !== CAT.GRENADE && c !== CAT.BOMB) return;
    this.flashes.push({ x: s.x, y: s.y, z: (s.z ?? heightAt(this.world.terrain, s.x, s.y)) + 6, until: performance.now() + GLOW.blastTime * 1000 });
    if (this.flashes.length > 6) this.flashes.shift();
  }

  tintOf(P) {
    let t = this.boltTint.get(P);
    if (!t) {
      const n = P.name;
      t = /green/i.test(n) ? [0.35, 1, 0.4] : /blue/i.test(n) ? [0.4, 0.6, 1] : /red/i.test(n) ? [1, 0.3, 0.2] : [1, 0.65, 0.3];
      this.boltTint.set(P, t);
    }
    return t;
  }

  feedGround() {
    const U = this.groundU[0];
    if (!U) return;
    const w = this.world,
      E = this.eyeAt,
      G = U.glowAt.value,
      C = U.glowTint.value,
      O = U.occAt.value,
      now = performance.now(),
      R2 = GLOW.reach * GLOW.reach;
    let n = 0;
    this.flashes = this.flashes.filter(f => now < f.until);
    for (const f of this.flashes) {
      if (n >= GLOW.slots) break;
      const k = (f.until - now) / (GLOW.blastTime * 1000);
      G[n].set(f.x, f.y, f.z, GLOW.blast);
      C[n++].set(1, 0.7, 0.35, GLOW.blastPower * k);
    }
    if (E && n < GLOW.slots) {
      const near = this.nearShots || (this.nearShots = []);
      near.length = 0;
      for (const s of w.shots) {
        if (s.done || s.hidden || !s.w || !s.w.proj) continue;
        const d2 = (s.x - E.x) ** 2 + (s.y - E.y) ** 2;
        if (d2 < R2) near.push(d2, s);
      }
      while (n < GLOW.slots && near.length) {
        let bi = 0;
        for (let i = 2; i < near.length; i += 2) if (near[i] < near[bi]) bi = i;
        const s = near[bi + 1],
          t = this.tintOf(s.w.proj);
        near.splice(bi, 2);
        G[n].set(s.x, s.y, s.z ?? heightAt(w.terrain, s.x, s.y) + 6, GLOW.radius);
        C[n++].set(t[0], t[1], t[2], GLOW.power);
      }
    }
    {
      const A = boltLights.boltAt.value,
        B = boltLights.boltTint.value;
      for (let i = 0; i < n; i++) {
        A[i].copy(G[i]);
        B[i].copy(C[i]);
      }
      boltLights.boltN.value = n;
    }
    for (; n < GLOW.slots; n++) G[n].w = 0;
    let m = 0;
    if (E) {
      const RR = OCCLUDE.reach;
      for (const u of w.units) {
        if (m >= OCCLUDE.slots) break;
        if (u.dead || u.inside || u.flies || u.structure || !u.holder || !u.holder.visible || Math.abs(u.x - E.x) > RR || Math.abs(u.y - E.y) > RR) continue;
        const foot = u.foot;
        O[m++].set(u.x, u.y, foot ? OCCLUDE.foot : Math.max(8, u.hitRadius * OCCLUDE.car), foot ? OCCLUDE.footPower : OCCLUDE.carPower);
      }
    }
    for (; m < OCCLUDE.slots; m++) O[m].z = 0;
  }

  clutter() {
    const g = this.game,
      w = this.world,
      E = this.eyeAt,
      props = g.props;
    if (!props || !E || this.clutterN >= CLUTTER.max) return;
    const R = CLUTTER.reach,
      add = [];
    for (const p of props) {
      if (p.clutter || this.cluttered.has(p) || p.scriptHidden || !p.inst || !p.grp || p.grp.parent !== g.scene) continue;
      if (Math.abs(p.x - E.x) > R || Math.abs(p.y - E.y) > R) continue;
      this.cluttered.add(p);
      const r = (p.inst.radius || 0) * p.grp.scale.x;
      if (!(r > 0) || r > CLUTTER.maxR || (p.inst.skins && p.inst.skins.length) || (g.propAnims || []).some(a => a.grp === p.grp)) continue;
      for (let i = 0; i < CLUTTER.copies && this.clutterN < CLUTTER.max; i++) {
        const a = Math.random() * Math.PI * 2,
          d = CLUTTER.ring[0] + Math.random() * (CLUTTER.ring[1] - CLUTTER.ring[0]),
          x = p.x + Math.cos(a) * d,
          y = p.y + Math.sin(a) * d;
        if (!w.isOpen(x, y, 1)) continue;
        const c = p.grp.clone();
        c.position.set(x, y, heightAt(w.terrain, x, y) + (p.grp.position.z - heightAt(w.terrain, p.x, p.y)));
        c.rotation.z = Math.random() * Math.PI * 2;
        c.scale.multiplyScalar(0.7 + Math.random() * 0.4);
        c.matrixAutoUpdate = true;
        c.updateMatrixWorld(true);
        c.traverse(o => {
          o.matrixAutoUpdate = false;
        });
        c.matrixWorldAutoUpdate = false;
        c.userData.casts = true;
        g.scene.add(c);
        add.push({ grp: c, holder: c, inst: p.inst, x, y, scriptHidden: false, clutter: true });
        this.clutterN++;
      }
    }
    for (const e of add) props.push(e);
  }

  vehicleFeel(u, dt) {
    if (u !== this.rideLead || !this.rideQ || u.flies || !u.holder || !(dt > 0)) return;
    const F = this.feel,
      T = this.world.terrain;
    if (F.u !== u) {
      F.u = u;
      F.h = u.heading;
      F.v = u.v || 0;
      F.roll = F.pitch = F.phase = 0;
      F.step = 0;
    }
    const sp = Math.max(1, u.speed),
      rate = wrap(u.heading - F.h) / dt,
      acc = ((u.v || 0) - F.v) / dt,
      k = Math.min(1, (u.v || 0) / sp);
    F.h = u.heading;
    F.v = u.v || 0;
    const lim = a => Math.max(-FEEL.max, Math.min(FEEL.max, a));
    F.roll += (lim(-rate * k * FEEL.roll) - F.roll) * Math.min(1, dt * FEEL.settle);
    F.pitch += (lim((-acc / sp) * FEEL.pitch * 3) - F.pitch) * Math.min(1, dt * FEEL.settle * 0.8);
    let sway = 0;
    const stomp = this.stompOf(u);
    if (stomp) {
      const was = Math.floor(F.phase / Math.PI);
      F.phase += ((u.v || 0) * dt * Math.PI) / FEEL.stride;
      sway = Math.sin(F.phase) * FEEL.sway * k;
      if (Math.floor(F.phase / Math.PI) !== was && k > 0.1) {
        this.shake = Math.max(this.shake, FEEL.shake);
        this.game.audio.play(stomp, u.x, u.y);
      }
    }
    const L = u.loco,
      c = Math.cos(u.heading),
      sn = Math.sin(u.heading),
      a = L && L.len > 0 ? L.len / 2 : 0,
      b = L && L.wid > 0 ? L.wid / 2 : 0,
      fz = a > 0 ? heightAt(T, u.x + c * a, u.y + sn * a) - heightAt(T, u.x - c * a, u.y - sn * a) : 0,
      sz = b > 0 ? heightAt(T, u.x - sn * b, u.y + c * b) - heightAt(T, u.x + sn * b, u.y - c * b) : 0,
      gx = a > 0 ? fz / (2 * a) : 0,
      gy = b > 0 ? sz / (2 * b) : 0;
    _nu.set(-(gx * c - gy * sn), -(gx * sn + gy * c), 1).normalize();
    u.holder.quaternion
      .copy(_tq.setFromUnitVectors(_Z, _nu))
      .multiply(_q.setFromAxisAngle(_Z, u.heading + Math.PI / 2))
      .multiply(_q.setFromAxisAngle(_Y, F.roll + sway))
      .multiply(_q.setFromAxisAngle(_X, F.pitch));
  }

  stompOf(u) {
    const t = u.type;
    if (this.stomps.has(t)) return this.stomps.get(t);
    let name = '';
    const parts = t.name.toUpperCase().split('_');
    for (let n = parts.length; n > 0 && !name; n--) {
      const k = `UNIT_ANIM_${parts.slice(0, n).join('_')}_FOOT_PLANT`;
      if (db.sfx.get(k)) name = k;
    }
    if (!name && /walker/i.test(t.str('MovementClass'))) name = db.sfx.get('UNIT_ANIM_AT_ST_FOOT_PLANT') ? 'UNIT_ANIM_AT_ST_FOOT_PLANT' : '';
    this.stomps.set(t, name);
    return name;
  }

  heightOfSeat(v) {
    const B = this.seatBox;
    const now = this.world.time;
    if (B.u !== v || now - B.at < 2 || now >= B.next) {
      if (B.u !== v) {
        B.u = v;
        B.at = now;
        B.z = null;
      }
      B.next = now + 1;
      _box.setFromObject(v.holder);
      B.top = Math.max(4, _box.max.z - v.z);
      B.len = Math.max(4, Math.hypot(_box.max.x - _box.min.x, _box.max.y - _box.min.y) * 0.5);
    }
    return B.top;
  }

  seatView(v, d, real = 0.016) {
    const B = this.seatBox;
    this.heightOfSeat(v);
    if (this.gunQ && v === this.gunQ.members[0]) {
      const bone = v.turret?.barrel || v.guns?.find(g => g.muzzles && g.muzzles.length)?.muzzles[0]?.bone || v.weapon?.muzzles?.[0]?.bone;
      if (bone) {
        bone.updateWorldMatrix(true, false);
        _sv.setFromMatrixPosition(bone.matrixWorld);
        return _sv.set(_sv.x + d.x * 5, _sv.y + d.y * 5, Math.max(_sv.z + 2, v.z + B.top + 3) + d.z * 5);
      }
    }
    const c = Math.cos(v.heading),
      s = Math.sin(v.heading),
      tall = !v.flies && B.top > v.hitRadius * RIDE_CAM.tall,
      want = v.z + B.top * (tall ? RIDE_CAM.eye : 0.95) + 1.5;
    B.z = B.z === null || Math.abs(want - B.z) > B.top * 0.5 ? want : B.z + (want - B.z) * Math.min(1, real * RIDE_CAM.settle);
    const ahead = B.len * (tall ? RIDE_CAM.ahead : 0.35);
    return _sv.set(v.x + c * ahead, v.y + s * ahead, B.z);
  }

  damageFx() {
    const w = this.world,
      now = w.time,
      // the player's eye, or the camera while there is none (deploying, dead, watching)
      at = this.state === 'alive' || !this.game.camera ? this.eyeAt : this.game.camera.position,
      R = DAMAGE_FX.reach,
      fx = name => (db.type(name) ? name : '');
    if (!w.onFx) return;
    this.fxNames ||= { smoke: fx(DAMAGE_FX.smokeFx), fire: fx(DAMAGE_FX.fireFx), big: fx(DAMAGE_FX.bigFx) };
    const N = this.fxNames;
    for (const u of w.units) {
      if (u.dead || u.structure || u.foot || u.flies || u.inside || !(u.speed > 0) || (u.kind !== 'VEHICLE' && u.kind !== 'AIR')) continue;
      if (u.health >= u.maxHealth * DAMAGE_FX.smoke || Math.abs(u.x - at.x) > R || Math.abs(u.y - at.y) > R) continue;
      if (this.cockpit && this.rideQ && u === this.rideQ.members[0]) continue;
      const top = u.z + Math.max(u.aimZ || 0, u.hitRadius * 0.6, 6),
        back = u.hitRadius * 0.5,
        rx = u.x - Math.cos(u.heading) * back,
        ry = u.y - Math.sin(u.heading) * back;
      const own = u.type.str('Damaged_Smoke_Asset_Name');
      if (N.smoke || own) w.onFx(own || N.smoke, rx, ry, top);
      if (u.health < u.maxHealth * DAMAGE_FX.fire && N.fire) w.onFx(N.fire, rx, ry, top - 2);
    }
    this.wrecks = this.wrecks.filter(r => now < r.smoke && !(r.u && r.u.gone));
    for (const r of this.wrecks) {
      // a death clip that loads late sets its own lie time: the wreck still stays its full time
      if (r.u && r.u.died !== undefined && r.u.lieFor !== Infinity && !(r.u.lieFor >= WRECK.life)) r.u.lieFor = WRECK.life;
      if (Math.abs(r.x - at.x) > R || Math.abs(r.y - at.y) > R) continue;
      if (N.fire && now < r.fire) w.onFx(N.fire, r.x, r.y, r.z);
      if (N.big || N.smoke) w.onFx(now < r.fire ? N.big || N.smoke : N.smoke || N.big, r.x, r.y, r.z + 4);
    }
  }

  // A wreck came to rest here: the host sends its pose so every screen has it lying the same way.
  wreckSettled(u) {
    const N = this.game.shooterNet;
    if (N?.role !== 'host' || !u.holder) return;
    const key = u.skyKey || (N.ids.has(u) ? 'v' + N.ids.get(u) : '');
    if (key) N.wreckRest(key, poseOf(u.holder));
  }

  isWreck(u) {
    return !(u.structure || u.foot || u.flies || u.side < 0 || (u.kind !== 'VEHICLE' && u.kind !== 'AIR') || !(u.speed > 0));
  }

  // A killed vehicle stays as a wreck for WRECK.life seconds: burning, then smoking, then just lying there.
  wrecked(u) {
    if (!this.isWreck(u) || u.wreckAt !== undefined) return;
    const w = this.world;
    u.wreckAt = w.time;
    if (u.vanish) u.vanish = false;
    if (u.lieFor !== Infinity) u.lieFor = Math.max(u.lieFor || 0, WRECK.life);
    u.fadeTime = Math.max(u.fadeTime || 0, WRECK.fade);
    this.addWreckFx(u.x, u.y, heightAt(w.terrain, u.x, u.y) + Math.max(4, (u.aimZ || 6) * 0.6), u);
  }

  addWreckFx(x, y, z, u = null) {
    const t = this.world.time;
    this.wrecks.push({ u, x, y, z, fire: t + WRECK.fire, smoke: t + WRECK.smoke });
  }

  vehicleWarning(v) {
    const w = this.world;
    let msg = '';
    for (const s of w.shots) {
      if (s.done || s.target !== v || !s.from || !w.enemy(v, s.from)) continue;
      const c = categoryOf(s.w.proj);
      if (c === CAT.ROCKET || c === CAT.MPTL_ROCKET || c === CAT.MISSILE) {
        msg = ownText('MISSILE INCOMING');
        break;
      }
    }
    if (!msg)
      for (const u of this.bots.keys())
        if (!u.dead && u.target === v && this.antiArmor(u) && w.enemy(v, u)) {
          msg = ownText('LOCK-ON WARNING');
          break;
        }
    return msg;
  }

  // What the instruments of a vehicle say: how far its gun is loaded (0 to 1) and the shots left in it, the speed in km/h
  // and, for a craft, the height in metres.
  vehicleReadings(v) {
    const w = this.world,
      wp = v.weapon || (v.guns && v.guns[0]),
      mostShots = wp ? Math.max(1, wp.pulses || 1) : 0;
    return {
      ready: wp ? 1 - Math.max(0, Math.min(1, (wp.cooldown || 0) / Math.max(0.1, (wp.recharge || 1) * w.fireDelay(v)))) : 1,
      speed: Math.round((v.flies ? this.A.v : v.v || 0) * 0.45),
      height: v.flies ? Math.round((v.z - heightAt(w.terrain, v.x, v.y)) / 8) : null,
      shots: !wp ? 0 : wp.left > 0 ? wp.left : (wp.cooldown || 0) <= 0 ? mostShots : 0,
      mostShots
    };
  }

  drawVehicleHud(now) {
    const seat = this.rideQ || this.gunQ,
      v = seat ? seat.members[0] : null,
      E = this.vhud;
    if (!v || v.dead) {
      if (E.style.display !== 'none') E.style.display = 'none';
      this.warning = '';
      return;
    }
    E.style.display = 'block';
    const hull = Math.max(0, Math.min(1, v.health / (v.maxHealth || 1))),
      sh = v.maxShield > 0 ? Math.max(0, Math.min(1, v.shield / v.maxShield)) : -1,
      { ready, speed: spd, height: alt, shots: left, mostShots: max } = this.vehicleReadings(v),
      warn = this.vehicleWarning(v);
    this.vhN.textContent = `${this.nameOf(v.type)}${this.gunQ === seat ? '  -  gunner' : ''}`;
    this.vhHull.style.width = `${Math.round(hull * 100)}%`;
    this.vhHull.style.background = hull < DAMAGE_FX.fire ? '#ff4a32' : hull < DAMAGE_FX.smoke ? '#ffa040' : '#5fd27a';
    this.vhShRow.style.display = sh >= 0 ? 'flex' : 'none';
    if (sh >= 0) this.vhSh.style.width = `${Math.round(sh * 100)}%`;
    this.vhWp.style.width = `${Math.round(ready * 100)}%`;
    {
      const key = max + ':' + left;
      if (this.vhRdKey !== key) {
        this.vhRdKey = key;
        this.vhRd.innerHTML = max > 1 && max <= 12 ? Array.from({ length: max }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('') + `&nbsp;${left} / ${max}` : max ? `${left} / ${max}` : '';
      }
    }
    const info = `${spd} km/h${alt !== null ? `   ALT ${alt} m` : ''}${this.A.boost && v.flies ? '   BOOST' : ''}`;
    if (this.vhInfo.textContent !== info) this.vhInfo.textContent = info;
    if (warn !== this.warning) {
      this.warning = warn;
      this.vhWarn.textContent = warn;
      this.vhWarn.style.display = warn ? 'block' : 'none';
    }
    if (warn && now >= this.warnAt) {
      this.warnAt = now + WARN.beep * 1000 * (warn === 'MISSILE INCOMING' ? 0.5 : 1);
      this.sfx('warn');
    }
  }

  light(v) {
    return !!v && (v.flies || v.kind === 'AIR' || v.hitRadius < LIGHT_HIT);
  }

  mine(from) {
    const b = this.body;
    return !!b && (from === b || (!!from.squad && (from.squad === this.rideQ || from.squad === this.gunQ)));
  }

  seated() {
    return !!(this.rideQ || this.gunQ || this.post);
  }

  seatOf() {
    return this.rideQ ? this.rideQ.members[0] || this.rideLead : this.gunQ ? this.gunQ.members[0] : this.post;
  }

  gunner(u) {
    if (this.gunQ && u.squad === this.gunQ) return this.gunD;
    return u.squad?.crew?.gunner?.remote ? IDLE_GUN : null;
  }

  listen(L, cam) {
    this.hearing(cam);
    const b = this.body,
      at = this.state === 'alive' && b ? this.seatOf() || b : null;
    if (!at) return;
    L.x = at.x;
    L.y = at.y;
    L.dist = Math.max(40, Math.min(160, Math.hypot(cam.position.x - at.x, cam.position.y - at.y, cam.position.z - at.z)));
  }

  soundSetup() {
    const A = this.game.audio,
      ctx = A && A.ctx;
    if (!ctx || !A.master || this.verbIn) return !!this.verbIn;
    const n = Math.floor(ctx.sampleRate * AUDIO.verb),
      ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2);
    }
    this.verbNode = ctx.createConvolver();
    this.verbNode.buffer = ir;
    this.verbIn = ctx.createGain();
    this.verbIn.gain.value = 0;
    this.verbIn.connect(this.verbNode);
    this.verbNode.connect(A.master);
    A.spatial = this;
    return true;
  }

  // z: the sound's height when it is not on the ground (an aircraft overhead)
  route(g, x, y, zAt) {
    const A = this.game.audio,
      ctx = A.ctx,
      E = this.ear,
      T = this.world.terrain,
      z = zAt ?? heightAt(T, x, y) + 6,
      d = Math.hypot(x - E.x, y - E.y, z - E.z);
    if (!Number.isFinite(d)) {
      g.connect(A.master);
      return;
    }
    let out = g,
      f = d <= AUDIO.air ? 22050 : Math.max(AUDIO.airMin, 22050 * Math.pow(AUDIO.air / d, 0.9));
    if (d > 60 && d < AUDIO.occReach && this.occludes(x, y, z)) {
      f = Math.min(f, AUDIO.muffle);
      g.gain.value *= AUDIO.quiet;
    }
    if (f < 18000) {
      const q = ctx.createBiquadFilter();
      q.type = 'lowpass';
      q.frequency.value = f;
      out.connect(q);
      out = q;
    }
    const p = ctx.createPanner();
    p.panningModel = d < AUDIO.hrtf ? 'HRTF' : 'equalpower';
    p.distanceModel = 'linear';
    p.rolloffFactor = 0;
    if (p.positionX) {
      p.positionX.value = x;
      p.positionY.value = y;
      p.positionZ.value = z;
    } else p.setPosition(x, y, z);
    out.connect(p);
    p.connect(A.master);
    if (this.verbIn && this.wet > 0.01) p.connect(this.verbIn);
  }

  occludes(x, y, z) {
    const E = this.ear,
      T = this.world.terrain,
      dx = x - E.x,
      dy = y - E.y,
      dz = z - E.z,
      d = Math.hypot(dx, dy),
      steps = Math.min(16, Math.ceil(d / 60));
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      if (heightAt(T, E.x + dx * k, E.y + dy * k) > E.z + dz * k + 4) return true;
    }
    return false;
  }

  enclosure() {
    const w = this.world,
      T = w.terrain,
      E = this.ear;
    let n = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4,
        c = Math.cos(a),
        s = Math.sin(a);
      if (heightAt(T, E.x + c * 60, E.y + s * 60) > E.z + 20 || heightAt(T, E.x + c * 130, E.y + s * 130) > E.z + 45) n++;
    }
    if (w.time >= this.blockersAt) {
      this.blockersAt = w.time + 1;
      this.blockers = w.units.filter(b => b.structure && !b.dead && b.hitRadius > 14);
    }
    let walls = 0;
    for (const b of this.blockers || []) if (!b.dead && Math.hypot(b.x - E.x, b.y - E.y) < b.hitRadius + 70) walls++;
    return Math.min(1, n / 8 + walls * 0.25);
  }

  hearing(cam) {
    if (!this.soundSetup()) return;
    const A = this.game.audio,
      ctx = A.ctx,
      E = this.ear,
      Lr = ctx.listener;
    cam.getWorldDirection(_fwd);
    E.x = cam.position.x;
    E.y = cam.position.y;
    E.z = cam.position.z;
    E.ready = true;
    if (Lr.positionX) {
      Lr.positionX.value = E.x;
      Lr.positionY.value = E.y;
      Lr.positionZ.value = E.z;
      Lr.forwardX.value = _fwd.x;
      Lr.forwardY.value = _fwd.y;
      Lr.forwardZ.value = _fwd.z;
      Lr.upX.value = 0;
      Lr.upY.value = 0;
      Lr.upZ.value = 1;
    } else {
      Lr.setPosition(E.x, E.y, E.z);
      Lr.setOrientation(_fwd.x, _fwd.y, _fwd.z, 0, 0, 1);
    }
    const now = performance.now() / 1000;
    if (now >= this.wetAt) {
      this.wetAt = now + AUDIO.wetTick;
      this.wet = this.enclosure() * AUDIO.wetMax;
      this.verbIn.gain.setTargetAtTime(this.wet * (A.sfxVolume ?? 0.7), ctx.currentTime, 0.3);
    }
    const b = this.body;
    if (this.state !== 'alive' || !b || b.dead) return;
    this.whizzes(b);
    this.footsteps(b);
  }

  whizzes(b) {
    const w = this.world,
      hz = b.z + this.heightOf(b) * 0.9,
      R = AUDIO.whiz;
    const now = performance.now();
    for (const s of this.passing) {
      if (s.done) {
        this.passing.delete(s);
        continue;
      }
      if ((s.vx || 0) * (s.x - b.x) + (s.vy || 0) * (s.y - b.y) <= 0) continue;
      this.passing.delete(s);
      if (now < this.whizAt) continue;
      this.whizAt = now + AUDIO.whizGap;
      this.whiz(s.x, s.y, s.vx || 0, s.vy || 0);
    }
    for (const s of w.shots) {
      if (s.done || !s.from || s.from.side < 0 || this.whizzed.has(s) || this.mine(s.from) || !w.enemy(b, s.from)) continue;
      if (Math.abs(s.x - b.x) > R || Math.abs(s.y - b.y) > R || Math.hypot(s.x - b.x, s.y - b.y, (s.z ?? hz) - hz) > R) continue;
      this.whizzed.add(s);
      this.passing.add(s);
    }
  }

  whiz(x, y, vx, vy) {
    const A = this.game.audio,
      ctx = A.ctx;
    this.sfx('noise');
    const t = ctx.currentTime,
      src = ctx.createBufferSource(),
      f = ctx.createBiquadFilter(),
      g = ctx.createGain(),
      v = Math.hypot(vx, vy) || 1;
    if (!Number.isFinite(x + y + vx + vy) || !this.noiseBuf) return;
    src.buffer = this.noiseBuf;
    f.type = 'bandpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(2600, t);
    f.frequency.exponentialRampToValueAtTime(700, t + 0.28);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * (A.sfxVolume ?? 0.7), t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    src.connect(f);
    f.connect(g);
    this.route(g, x + (vx / v) * 20, y + (vy / v) * 20);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.32);
  }

  stepEvent(u) {
    const T = this.world.terrain,
      L = T.padTop;
    let key = '';
    if (L && u.x >= 0 && u.y >= 0) {
      const i = (u.x / L.cell) | 0,
        j = (u.y / L.cell) | 0;
      if (i < L.w && j < L.w && L.a[j * L.w + i] > 0 && Math.abs(L.a[j * L.w + i] - u.z) < 3) key = 'CONCRETE';
    }
    if (!key) key = STEP_SFX[SURFACES[surfaceAt(T, u.x, u.y)]] || 'DIRT';
    let name = this.stepNames.get(key);
    if (name === undefined) {
      const want = `UNIT_ANIM_${key}_INFANTRY_FOOT_PLANT`;
      name = db.sfx.get(want) ? want : db.sfx.get('UNIT_ANIM_DIRT_INFANTRY_FOOT_PLANT') ? 'UNIT_ANIM_DIRT_INFANTRY_FOOT_PLANT' : '';
      this.stepNames.set(key, name);
    }
    return name;
  }

  footsteps(b) {
    const w = this.world,
      A = this.game.audio,
      T = w.terrain,
      list = [];
    if (!b.inside && b.foot) list.push(b);
    for (const u of w.units) {
        if (u === b || u.dead || u.inside || !u.foot || u.flies || Math.abs(u.x - b.x) > AUDIO.stepReach || Math.abs(u.y - b.y) > AUDIO.stepReach) continue;
        if (Math.hypot(u.x - b.x, u.y - b.y) > AUDIO.stepReach) continue;
        list.push(u);
      if (list.length > AUDIO.stepMax) break;
    }
    const seen = new Set(list);
    for (const u of this.strides.keys()) if (!seen.has(u)) this.strides.delete(u);
    for (const u of list) {
      let s = this.strides.get(u);
      if (!s) this.strides.set(u, (s = { x: u.x, y: u.y, acc: Math.random() * AUDIO.stride }));
      const d = Math.hypot(u.x - s.x, u.y - s.y);
      s.x = u.x;
      s.y = u.y;
      if (d > 30 || u.z > heightAt(T, u.x, u.y) + 2) continue;
      if ((s.acc += d) < AUDIO.stride) continue;
      s.acc = 0;
      const name = this.stepEvent(u);
      if (!name) continue;
      if (u === b) A.forceNext = true;
      A.play(name, u.x, u.y);
    }
  }

  nearFight(x, y) {
    const at = this.state === 'alive' && this.body ? this.body : this.lastCam ? this.lastCam.p : null;
    return !!at && Math.abs(x - at.x) < AUDIO.fight && Math.abs(y - at.y) < AUDIO.fight && Math.hypot(x - at.x, y - at.y) < AUDIO.fight;
  }

  ability(n) {
    const w = this.world,
      sq = this.rideQ || (this.body && this.body.squad);
    if (!sq) return;
    const list = sq.abilities.filter(a => !/^(SELL|SPREAD_OUT)$/.test(a.def.kind));
    const st = list[n];
    if (!st) return;
    const def = st.def,
      hit = this.aimHit && !this.aimHit.dead ? this.aimHit : null;
    let tgt = null;
    if (def.aim === 'point') tgt = { x: this.aim.x, y: this.aim.y, ...(hit ? { unit: hit } : {}) };
    else if (def.aim && def.aim !== 'none') {
      if (!hit) {
        this.flash(ownText('Aim at a target'));
        return;
      }
      tgt = { unit: hit };
      const c = sq.members.find(u => !u.dead && u.abilityKinds?.has(def.kind)) || this.body;
      if (!this.rideQ && def.range > 0 && c && Math.hypot(hit.x - c.x, hit.y - c.y) > def.range) {
        this.flash(ownText('Get closer'));
        return;
      }
    }
    if (this.netClient) {
      const Nn = this.game.shooterNet,
        tu = tgt?.unit && Nn?.ids.get(tgt.unit);
      Nn?.session?.send(0, { k: 'sh-ab', n, x: tgt?.x, y: tgt?.y, t: tu || 0 });
      return;
    }
    const why = w.useAbility(sq, def.kind, tgt);
    if (typeof why === 'string' && why) this.flash(why);
  }

  flash(line) {
    const text = ownLine(line);
    this.note(text);
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.tip.textContent === text && this.note(''), 1800);
  }

  popup(text, kind = '') {
    const result = { text, kind, at: performance.now() };
    this.results.push(result);
    const e = document.createElement('div');
    e.className = 'sh-pop' + (kind ? ' ' + kind : '');
    e.textContent = text;
    e.style.marginTop = `${-54 - (this.pops % 3) * 24}px`;
    this.pops++;
    this.hud.appendChild(e);
    setTimeout(() => {
      e.remove();
      this.pops = Math.max(0, this.pops - 1);
      this.results.splice(this.results.indexOf(result), 1);
    }, POPUP_TIME);
  }

  creditKill(u) {
    this.stirMusic(MUSIC.kill);
    const b = this.body,
      now = performance.now(),
      pts = soldier(u) ? this.rewards.Soldier : this.rewards.Vehicle;
    if (this.role === 'hero' && b && !b.dead) b.health = Math.min(b.maxHealth, b.health + b.maxHealth * this.rules.hero.regain);
    this.killUntil = now + 900;
    this.sfx('kill');
    this.kills++;
    this.matchScore += pts;
    this.popup(`${now < this.headUntil && soldier(u) ? ownText('HEADSHOT') : ownText('KILL')} +${pts}`, 'kill');
  }

  creditAssist(u, dealt) {
    const full = soldier(u) ? this.rewards.Soldier : this.rewards.Vehicle,
      raw = (Math.min(1, dealt / Math.max(1, u.maxHealth)) * full) / SCORE.assistStep,
      pts = Math.max(SCORE.assistMin, Math.min(Math.round(full * SCORE.assistMax / 100), Math.round(raw) * SCORE.assistStep));
    this.assists++;
    this.matchScore += pts;
    this.popup(`${ownText('ASSIST')} +${pts}`, 'assist');
  }

  hurtSeen(u, from) {
    const b = this.body;
    if (!b || !from || from.x === undefined || from === b) return;
    if (u !== b && !(this.rideQ && u.squad === this.rideQ)) return;
    const now = performance.now(),
      list = this.hurtMarks;
    this.lastHitBy = from;
    this.lastHitAt = this.world.time;
    const old = list.find(m => m.from === from);
    if (old) old.at = now;
    else {
      list.push({ from, at: now });
      if (list.length > 4) list.shift();
    }
  }

  // Ragdolls and craters: what struck a soldier, a body for every soldier that dies, and a crater for every
  // ground blast. Runs on the host and on clients (which skip the sim tick).
  hookBodies() {
    if (this.rags) return;
    const w = this.world;
    this.rags = new Ragdolls((x, y, z) => {
      const g = heightAt(w.terrain, x, y),
        r = this.rockAt(x, y);
      return r > g && z > r - 8 ? r : g;
    });
    // A client learns of a death from the host a moment after its own replay of the shot, so the last bolt
    // into each soldier and the last few blasts are kept for a short while.
    w.onStrike = (s, hit) => {
      const f = s.from;
      this.lastStrike = { t: w.time, bolt: { x: s.x, y: s.y, z: s.z, vx: s.vx || 0, vy: s.vy || 0, vz: s.vz || 0, from: f, heavy: !!f && !f.foot } };
      if (hit && !hit.structure) hit.struckBy = this.lastStrike;
    };
    w.onBlast = (x, y, z, r, P, s, hit) => {
      this.lastStrike = { t: w.time, blast: { x, y, z, r } };
      this.stirMusic(MUSIC.blast, x, y);
      const B = (this.blasts ||= []);
      B.push(this.lastStrike);
      if (B.length > 16) B.shift();
      this.blastCrater(x, y, z, r, P, hit);
    };
    const die = w.die;
    w.die = (u, how) => {
      const r = die.call(w, u, how);
      this.ragdollFor(u, how);
      if (this.isWreck(u) && u.holder && !u.gone) {
        this.wrecked(u);
        // in multiplayer the crumple is seeded by the unit, the host sends the throw and then the resting pose
        const N = this.game.shooterNet,
          id = N?.ids?.get(u),
          body = (this.wreckBodies ||= new Wrecks(this)).start(u, this.strikeFor(u), id !== undefined ? seededRandom(id * 7919 + 17) : Math.random);
        if (N && id !== undefined) {
          N.wreckThrow(u, body);
          const V = N.vehThrows?.get(id),
            P = N.vehPoses?.get(id);
          if (V) {
            N.vehThrows.delete(id);
            N.thrown(id, V);
          }
          if (P) {
            N.vehPoses.delete(id);
            this.wreckBodies.pose(u, P);
          }
        }
      }
      return r;
    };
  }

  tick(dt) {
    const w = this.world;
    for (const q of this.spent) if (!this.pendingDummies.some(p => p.take && p.by === q)) {
      this.spent.delete(q);
      if (!q.dead && q.members.length) this.discard(q);
    }
    if (!this.padsDone && w.points.length) {
      this.padsDone = true;
      this.easySlopes();
      this.padLayer();
      this.rockLayer();
    }
    if (!this.hooked) {
      this.hooked = true;
      // the player's own bolts drawn bolder
      if (this.game.shotLooks) this.game.shotLooks.boost = s => (s.from && this.body && this.mine(s.from) ? BOLT_LOOK : null);
      const prev = w.onImpact;
      w.onImpact = s => {
        if (prev) prev(s);
        this.impact(s);
      };
      this.hook();
      w.noGarrison = q => this.playerHeld(q);
      const shotWas = w.onShot;
      w.onShot = s => {
        if (shotWas) shotWas(s);
        this.shotFired(s);
      };
      const cap = w.onCapture;
      w.onCapture = (pt, was) => {
        if (cap) cap(pt, was);
        this.captured(pt, was);
      };
      this.hookBodies();
      const hurt = w.hurt;
      w.hurt = (u, amount, from, how, shot) => {
        if (amount > 0) {
          this.hurtSeen(u, from);
          if (u === this.body || (this.rideQ && u.squad === this.rideQ)) this.hurtMe(amount);
          if (!u.dead && from) this.react(u, from.inside && from.inside.x !== undefined && !from.gunner ? from.inside : from);
        }
        const hp0 = u.health,
          sh0 = u.shield || 0,
          mineHit = amount > 0 && !!from && this.mine(from) && u.side >= 0 && !w.ally(u.side, this.me) && !u.structure,
          peerHit = amount > 0 && from?.remote && u.side >= 0 && !w.ally(u.side, from.side) && !u.structure ? from.remote.peer : null;
        const r = hurt.call(w, u, amount, from, how, shot);
        if (mineHit) {
          this.dealt.set(u, (this.dealt.get(u) || 0) + Math.max(0, hp0 - Math.max(0, u.health)));
          this.damageNumber(u, hp0 + sh0 - Math.max(0, u.health) - (u.shield || 0));
        }
        if (peerHit !== null) {
          let D = this.peerDealt.get(u);
          if (!D) this.peerDealt.set(u, (D = new Map()));
          D.set(peerHit, (D.get(peerHit) || 0) + Math.max(0, hp0 - Math.max(0, u.health)));
        }
        // A company spawner removing itself is bookkeeping, not a loss: no ticket, kill or feed line.
        if (u.dead && !this.counted.has(u) && this.isDummy(u.type)) this.counted.add(u);
        if (u.dead && !this.counted.has(u)) {
          this.counted.add(u);
          if (u.side >= 0 && !w.ally(u.side, this.me)) {
            if (from && this.mine(from)) this.creditKill(u);
            else if (!u.structure && (this.dealt.get(u) || 0) > 0) this.creditAssist(u, this.dealt.get(u));
          }
          this.peerCredit(u, from, shot);
          this.tactics.command.lost(u);
          if (u.side >= 0) this.losses[u.side] = (this.losses[u.side] || 0) + 1;
          this.reportCasualty(u);
          if (from && this.mine(from) && u.side >= 0 && !w.ally(u.side, this.me) && !soldier(u) && !u.structure) this.stats.vehicles++;
          if (u.side >= 0 && !u.structure && u.side !== w.wild && !u.squad?.native) this.logKill(from, u);
          this.wrecked(u);
          if (u.structure && !u.squad?.craft) this.rocksDirty = true;
        }
        return r;
      };
    }
    if (this.state === 'alive' && this.body && this.body.dead) this.died();
    if (this.rideQ && (this.rideQ.dead || !this.rideQ.members.length)) this.leave(true);
    if (this.gunQ && (this.gunQ.dead || !this.gunQ.members.length)) this.leave(true);
    if (this.post && this.post.dead) this.leave(true);
    const b0 = this.body;
    if (this.state === 'alive' && b0 && !b0.dead && !this.rideQ && b0.inside?.thief === b0 && !b0.inside.dead && b0.inside.squad) this.drive(b0.inside.squad);
    this.keepOutOfOrders(b0);
    if (this.post && b0 && !b0.dead && b0.weapon) {
      const wp = b0.weapon;
      wp.cooldown -= dt;
      if (this.fire && this.canFire()) {
        this.jitter(b0);
        w.burst(b0, this.spot, wp, dt);
      }
    }
    for (const q of this.crewed) {
      const C = q.crew;
      if (q.dead || !q.members.length) {
        const lightV = this.light(this.lastOf.get(q));
        for (const c of [C.in, C.gunner]) {
          if (!c || c === this.body || c.dead) continue;
          if (lightV) {
            c.inside = undefined;
            c.holder.visible = true;
            w.hurt(c, 1e9, null);
          } else this.eject(c, q, true);
        }
        C.gunner = null;
        for (const c of [C.claim, C.gunClaim]) if (c && !c.dead) c.squad.noAI = false;
        this.crewed.delete(q);
        continue;
      }
      if (q.members[0]) this.lastOf.set(q, q.members[0]);
      if (C.gunner && C.gunner.dead) C.gunner = null;
      const gc = C.gunClaim;
      if (gc && (gc.dead || gc.inside || gc.pilot || C.gunner)) {
        if (!gc.dead && !gc.inside) gc.squad.noAI = false;
        C.gunClaim = null;
      }
      if (C.gunClaim && this.crewStalled(C, C.gunClaim, q)) C.gunClaim = null;
      if (C.gunClaim) {
        const v = q.members[0],
          c = C.gunClaim;
        if (Math.hypot(c.x - v.x, c.y - v.y) <= v.hitRadius * 2 + 30) this.seat(c, q);
        else if (w.time >= C.gunAt) {
          C.gunAt = w.time + 1.5;
          w.order(c.squad, v.x, v.y);
        }
      }
      if (C.in) {
        if (C.in.dead) {
          C.in = null;
          q.noAI = true;
        }
        continue;
      }
      const c = C.claim;
      if (c && (c.dead || c.inside || c.pilot)) C.claim = null;
      if (C.claim && this.crewStalled(C, c, q)) C.claim = null;
      if (!C.claim) continue;
      const v = q.members[0],
        d = Math.hypot(c.x - v.x, c.y - v.y);
      if (d <= v.hitRadius * 2 + 30) this.board(c, q);
      else if (w.time >= C.at) {
        C.at = w.time + 1.5;
        w.order(c.squad, v.x, v.y);
      }
    }
    if (w.time >= this.fxAt) {
      this.fxAt = w.time + DAMAGE_FX.every;
      this.damageFx();
    }
    if (!this.netClient && w.time >= this.directAt) {
      this.directAt = w.time + TEAM.tick;
      this.organize();
    }
    if (!this.netClient && w.time >= this.botAt) {
      this.botAt = w.time + BOT_TICK;
      this.think();
    }
    this.spreadOut(dt);
    if (w.time >= this.crewAt) {
      this.crewAt = w.time + 1;
      if (this.conquest) {
        if (!this.conquest.ready) this.conquestSetup();
        else {
          this.game.invasionBook?.vehicles?.fill();
          this.conquestMap();
          this.conquestTally();
          this.crewVehicles();
        }
      }
      this.claimCrews();
      this.homeDrops();
      let ns = 0;
      for (const u of w.units) if (u.structure && !u.dead && !u.gone && !u.squad?.craft) ns++;
      if (ns !== this.structN) {
        if (this.structN !== undefined) this.rocksDirty = true;
        this.structN = ns;
      }
      if (this.rocksDirty) this.rockLayer();
    }
    this.coolGun(dt);
    if (w.time >= this.historyAt && this.tickets) {
      this.historyAt = w.time + 5;
      this.history.push([w.time, ...this.tickets]);
    }
    if (w.time >= this.regenAt) {
      this.regenAt = w.time + REGEN.tick;
      this.regen();
    }
    if (w.time >= this.respawnAt) {
      this.respawnAt = w.time + 0.5;
      this.respawnBots();
    }
    this.takeLandedHero();
    for (const p of this.pendingDummies)
      if (p.take && w.time >= p.until) {
        const take = p.take;
        p.take = null;
        take(null);
      }
    this.waves.step();
    if (this.state === 'dead' && !this.game.over && w.time >= this.deadAt + DEATH_CAM && this.panel.style.display === 'none' && !this.waves.riding()) this.respawnView();
    this.refreshDeploy();
    this.ov?.tickHeld();
    this.drawTickets();
  }

  clientTick(dt) {
    const w = this.world;
    if (this.state === 'alive' && this.body && this.body.dead) this.died();
    if (this.rideQ && (this.rideQ.dead || !this.rideQ.members.length || this.rideQ.members.every(m => m.dead))) this.leave(true);
    this.sayHeroUnlocked();
    if (w.time >= this.fxAt) {
      this.fxAt = w.time + DAMAGE_FX.every;
      this.damageFx();
    }
    if (w.time >= this.crewAt) {
      this.crewAt = w.time + 1;
      let ns = 0;
      for (const u of w.units) if (u.structure && !u.dead && !u.gone && !u.squad?.craft) ns++;
      if (ns !== this.structN) {
        if (this.structN !== undefined) this.rocksDirty = true;
        this.structN = ns;
      }
      if (this.rocksDirty && this.padsDone) this.rockLayer();
    }
    if ((this.gunQ && (this.gunQ.dead || !this.gunQ.members.length)) || (this.post && this.post.dead)) this.leave(true);
    const b0 = this.body;
    if (this.post && b0 && !b0.dead && b0.weapon) {
      const wp = b0.weapon;
      wp.cooldown -= dt;
      if (this.fire && this.canFire()) {
        this.jitter(b0);
        w.burst(b0, this.spot, wp, dt);
      }
    }
    this.coolGun(dt);
    if (w.time >= this.historyAt && this.tickets) {
      this.historyAt = w.time + 5;
      this.history.push([w.time, ...this.tickets]);
    }
    this.waves.stepVisuals(dt);
    if (this.state === 'dead' && !this.game.over && w.time >= this.deadAt + DEATH_CAM && this.panel.style.display === 'none' && !this.waves.riding()) this.respawnView();
    this.refreshDeploy();
    this.ov?.tickHeld();
    this.drawTickets();
  }

  // A bot walking to crew a vehicle that makes no headway (blocked ground) is handed back to the AI and not
  // asked by that vehicle again; otherwise it would stand there with no orders for good.
  crewStalled(C, c, q) {
    const v = q.members[0],
      w = this.world;
    if (!v || c.dead) return false;
    const d = Math.hypot(c.x - v.x, c.y - v.y),
      P = C.prog;
    if (!P || P.u !== c) {
      C.prog = { u: c, d, t: w.time };
      return false;
    }
    if (d < P.d - CREW_STALL.gain) {
      P.d = d;
      P.t = w.time;
      return false;
    }
    if (w.time - P.t < CREW_STALL.after) return false;
    c.squad.noAI = false;
    (C.skip ||= new WeakSet()).add(c);
    C.prog = null;
    return true;
  }

  claimCrews() {
    const w = this.world,
      taken = new Set();
    for (const q of this.crewed) {
      if (q.crew.claim) taken.add(q.crew.claim);
      if (q.crew.gunClaim) taken.add(q.crew.gunClaim);
    }
    for (const q of this.crewed) {
      const C = q.crew;
      const needGun = C.in && C.guns && !C.gunner && !C.gunClaim && this.gunQ !== q && this.rideQ !== q;
      if (!needGun && (C.in || C.claim)) continue;
      const v = q.members[0];
      if (!C.in && v && v.health < v.maxHealth * VEH.bail) continue;
      let best = null,
        bd = CREW_REACH;
      for (const s of w.squads) {
        const m = s.members[0];
        if (s.side !== q.side || s.members.length !== 1 || !m || m.dead || m.inside || m.pilot || !soldier(m)) continue;
        if (s.noAI || s.entering || s.arriving || taken.has(m) || C.skip?.has(m) || inCategory(m.type, 'HERO') || m.type.bool('Is_Named_Hero')) continue;
        const d = Math.hypot(m.x - v.x, m.y - v.y);
        if (d < bd) {
          bd = d;
          best = m;
        }
      }
      if (best) {
        if (needGun) {
          C.gunClaim = best;
          C.gunAt = 0;
        } else {
          C.claim = best;
          C.at = 0;
        }
        best.squad.noAI = true;
        taken.add(best);
      }
    }
  }

  board(u, q) {
    const v = q.members[0];
    u.inside = v;
    u.gunner = false;
    u.path.length = 0;
    u.target = null;
    u.holder.visible = false;
    if (q.crew) {
      q.crew.in = u;
      q.crew.claim = null;
    }
    if (u !== this.body) {
      q.noAI = false;
      // drive off at once toward the nearest post to take (the side AI only picks the vehicle up on its next plan,
      // which left a freshly crewed vehicle parked for ten seconds or more)
      const o = !v.flies && !this.destOf(v) ? this.objective(v) : null;
      if (o) {
        const at = this.world.nearestOpen(o.x, o.y, v.need) || o;
        this.vorder(q, at.x, at.y);
      }
    }
  }

  seat(u, q) {
    const v = q.members[0];
    u.inside = v;
    u.gunner = false;
    u.path.length = 0;
    u.target = null;
    u.holder.visible = false;
    q.crew.gunner = u;
    q.crew.gunClaim = null;
  }

  manned(u) {
    const q = u.squad,
      C = q && q.crew;
    if (!C) return true;
    return !!C.gunner || this.rideQ === q || this.gunQ === q;
  }

  eject(u, q, hurt) {
    const w = this.world,
      v = q.members[0] || u.inside;
    u.inside = undefined;
    const a = (v?.heading || 0) + Math.PI / 2,
      r = (v?.hitRadius || 10) + 12,
      o = w.nearestOpen((v?.x ?? u.x) + Math.cos(a) * r, (v?.y ?? u.y) + Math.sin(a) * r) || { x: u.x, y: u.y };
    u.x = o.x;
    u.y = o.y;
    u.z = heightAt(w.terrain, u.x, u.y);
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.visible = true;
    if (hurt) u.health = Math.max(1, Math.min(u.health, u.maxHealth * 0.3));
    if (u !== this.body) u.squad.noAI = false;
    if (q.crew && q.crew.in === u) {
      q.crew.in = null;
      if (!q.dead) q.noAI = true;
    }
    if (q.crew && q.crew.gunner === u) q.crew.gunner = null;
  }

  near(v, pad) {
    const b = this.body;
    return Math.hypot(v.x - b.x, v.y - b.y) - v.hitRadius < pad;
  }

  enter() {
    const b = this.body,
      w = this.world;
    if (!b || b.inside) return;
    if (this.netClient) return this.netEnter();
    let best = null,
      bd = Infinity;
    for (const q of this.mayTake('Vehicle') ? this.crewed : []) {
      const v = q.members[0];
      if (!v || q.crew.in || !this.world.ally(q.side, this.me)) continue;
      const d = Math.hypot(v.x - b.x, v.y - b.y) - v.hitRadius;
      if (d < 45 && d < bd) {
        bd = d;
        best = q;
      }
    }
    if (best) return this.drive(best);
    for (const q of this.mayTake('Gunner') ? this.crewed : []) {
      const v = q.members[0];
      if (v && q.crew.in && w.ally(q.side, this.me) && v.guns && v.guns.length && !q.crew.gunner && this.near(v, 45)) return this.takeGun(q);
    }
    for (const h of this.mayTake('Building') ? w.units : []) {
      if (h.dead || !h.slots || !w.ally(h.side, this.me) || !this.near(h, 60) || !canGarrison(w, b.squad, h)) continue;
      if (!putInside(w, b.squad, h)) continue;
      b.gunner = false;
      this.post = h;
      this.yaw = h.heading || this.yaw;
      this.note(ownText('{name}: fire from inside, {key} to get out', { name: this.nameOf(h.type), key: this.keyText('SHOOTER_ENTER') }));
      return;
    }
  }

  // The key of an action, or its button while the player uses a controller.
  keyText(id) {
    if (this.padActive && PAD_BUTTONS[id]) return PAD_BUTTONS[id].map(button => padKey('land', button)).join(' + ');
    return keyName(keysOf(id)[0] || null);
  }

  drive(q) {
    const b = this.body;
    if (q.crew?.claim) {
      q.crew.claim.squad.noAI = false;
      q.crew.claim = null;
    }
    this.board(b, q);
    const lead = q.members[0];
    const D = { turn: 0, throttle: 0, firing: false, target: null, lead, spot: this.spot, far: true, track: true };
    D.slots = new Map();
    q.direct = D;
    for (const m of q.members) m.direct = D;
    q.foe = null;
    for (const m of q.members) {
      m.path = [];
      m.target = null;
    }
    this.rideQ = q;
    this.rideLead = lead;
    this.yaw = lead.heading;
    if (lead.flies) {
      const A = this.A;
      A.v = 0;
      A.land = null;
      A.roll = A.tilt = 0;
      A.yaw = lead.heading;
      lead.pilot = A;
      this.pitch = 0.15;
      if (lead.handling)
        this.note(ownText('{name}: mouse to fly, A D roll, Q E turn, W S throttle, {key} boost, {switchHint}{key2} to set down', { name: this.nameOf(lead.type), key: this.keyText('SHOOTER_SPRINT'), switchHint: lead.handling.pit?.switchHint || '', key2: this.keyText('SHOOTER_ENTER') }));
      else this.note(
        ownText('{name}: mouse to steer and climb, W S speed, {key} boost, {key2} barrel roll, {key3} {key4} up and down, {key5} to get out', { name: this.nameOf(lead.type), key: this.keyText('SHOOTER_SPRINT'), key2: this.keyText('SHOOTER_DODGE'), key3: this.keyText('SHOOTER_JUMP'), key4: this.keyText('SHOOTER_CROUCH'), key5: this.keyText('SHOOTER_ENTER') })
      );
    } else {
      this.pitch = -0.05;
      this.kickDebt = 0;
      this.note(ownText('{name}: W S to drive, A D to turn, mouse to aim, {key} cockpit view, {key2} to get out', { name: this.nameOf(lead.type), key: this.keyText('DIRECT_VIEW'), key2: this.keyText('SHOOTER_ENTER') }));
    }
  }

  takeGun(q) {
    const b = this.body,
      v = q.members[0];
    b.inside = v;
    b.gunner = false;
    b.path.length = 0;
    b.target = null;
    b.holder.visible = false;
    this.gunQ = q;
    if (q.crew?.gunClaim) {
      q.crew.gunClaim.squad.noAI = false;
      q.crew.gunClaim = null;
    }
    if (q.crew) q.crew.gunner = b;
    this.gunD = { turn: 0, throttle: 0, firing: false, target: null, lead: v, slots: new Map(), spot: this.spot, far: true };
    this.note(ownText('{name} gunner: mouse to aim, {key} barrel view, {key2} to get out', { name: this.nameOf(v.type), key: this.keyText('DIRECT_VIEW'), key2: this.keyText('SHOOTER_ENTER') }));
  }

  leave(lost = false) {
    const b = this.body,
      w = this.world,
      alive = b && !b.dead;
    if (this.netClient && (this.rideQ || this.gunQ || this.post)) this.game.shooterNet?.session?.send(0, { k: 'sh-exit' });
    if (this.netClient && this.post) {
      const h = this.post;
      this.post = null;
      if (alive && b.inside === h) this.eject(b, { members: [h] }, false);
    }
    if (this.rideQ) {
      const q = this.rideQ,
        v = q.members[0] || this.rideLead;
      for (const m of q.members) {
        m.direct = null;
        if (m.pilot === this.A) m.pilot = undefined;
        if (m.flies && !m.dead) {
          m.holder.rotation.x = 0;
          m.holder.rotation.y = 0;
        }
      }
      q.direct = null;
      this.rideQ = null;
      this.rideLead = null;
      if (alive && b.inside && v && v.thief === b) {
        if (!lost && !v.dead && w.useAbility(q, 'EJECT_VEHICLE_THIEF') !== null) {
          thiefOut(w, v);
          this.eject(b, q, false);
        }
      } else if (alive && b.inside) {
        if (lost && this.light(v)) {
          b.inside = undefined;
          b.holder.visible = true;
          w.hurt(b, 1e9, null);
        } else this.eject(b, q, lost);
      } else if (q.crew) q.crew.in = null;
      if (this.heroRides.has(q)) {
        this.releaseHeroRide(q);
        // out of the hero's vehicle the player is its crew soldier again, with no hero health drain
        if (alive) this.role = this.footRole(b);
      }
    }
    if (this.gunQ) {
      const q = this.gunQ,
        v = q.members[0] || b?.inside;
      this.gunQ = null;
      this.gunD = null;
      if (q.crew && q.crew.gunner === b) q.crew.gunner = null;
      if (alive && b.inside) {
        if (lost && this.light(v)) {
          b.inside = undefined;
          b.holder.visible = true;
          w.hurt(b, 1e9, null);
        } else this.eject(b, q, lost);
      }
    }
    if (this.post) {
      const h = this.post;
      this.post = null;
      if (alive && b.inside === h) {
        if (h.dead) {
          b.inside = undefined;
          this.eject(b, { members: [h] }, true);
          h.holds = (h.holds || []).filter(q => q !== b.squad);
        } else {
          ungarrison(w, h, null, null, b.squad);
          this.stepOut(b, h);
        }
        b.holder.visible = true;
      }
    }
    this.note('');
  }

  // Garrison orders skip player-held squads (world.noGarrison), but a body that
  // still ends up inside a garrison some other way counts as sitting in it, so
  // the Enter / Leave key gets it out.
  keepOutOfOrders(b) {
    if (!b || b.dead || this.state !== 'alive') return;
    if (this.post && b.inside !== this.post) {
      this.post = null;
      this.note('');
    }
    const h = b.inside;
    if (!h || this.seated() || h.dead || !h.holds?.includes(b.squad)) return;
    b.gunner = false;
    this.post = h;
    this.note(ownText('{name}: fire from inside, {key} to get out', { name: this.nameOf(h.type), key: this.keyText('SHOOTER_ENTER') }));
  }

  // Leaving a bunker puts the soldier at its door and orders a walk out, but the
  // player's own body ignores orders and only steps onto walkable ground, so
  // inside a blocked footprint it could never move again. Place it outside on
  // the side it came in from.
  stepOut(u, h) {
    const w = this.world,
      need = (u.need & ~3) | 1,
      ok = (x, y) => this.walkable(x, y, need) && !this.inWall(x, y),
      f = u.garrisonFrom,
      a0 = f ? Math.atan2(f.y - h.y, f.x - h.x) : h.heading || 0,
      r0 = (h.hitRadius || 10) + 12;
    let o = null;
    for (let r = r0; !o && r <= r0 + 200; r += 10)
      for (let i = 0; i < 16 && !o; i++) {
        const a = a0 + (i & 1 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8),
          x = h.x + Math.cos(a) * r,
          y = h.y + Math.sin(a) * r;
        if (ok(x, y)) o = { x, y };
      }
    if (!o && f && ok(f.x, f.y)) o = f;
    o ||= w.nearestOpen(h.x, h.y, need);
    if (!o) return;
    u.x = o.x;
    u.y = o.y;
    u.z = heightAt(w.terrain, u.x, u.y);
    u.path = [];
    u.target = null;
    u.holder.position.set(u.x, u.y, u.z);
  }

  nameOf(t) {
    return (t && (db.t(t.str('Text_ID')) || t.name.replace(/_/g, ' '))) || '';
  }

  classes(side = this.me, vehicles = false) {
    const w = this.world,
      faction = this.game.factions[side],
      out = new Map();
    const netCls = this.netClient && this.conquest ? this.game.shooterNet?.netClasses?.[side] || [] : null;
    if (this.conquest?.ready || netCls) {
      if (netCls && !w.planetary?.cutOff(side))
        for (const [cname, uname, spare, gid] of netCls) {
          const t = db.type(cname),
            k = db.type(uname);
          if (t && k && !out.has('gid:' + gid + '>' + uname)) out.set('gid:' + gid + '>' + uname, { company: t, unit: k, units: [k], foot: true, cost: 0, gid, spare });
        }
      else if (!netCls) for (const c of this.conquestClasses(side)) out.set('gid:' + c.gid + '>' + c.unit.name, c);
      // Field heroes are cards for the player to take, never something a bot respawns as (the bots' list asks for vehicles).
      for (const q of vehicles ? [] : w.squads) {
        const m = q.members[0];
        if (q.side !== side || q.members.length !== 1 || !this.fieldHero(q)) continue;
        out.set('hero:' + m.type.name, { company: q.type, unit: m.type, cost: 0, hero: q });
      }
      return this.studyCards([...out.values()], side);
    }
    for (const u of w.units) {
      if (u.dead || !u.structure || !w.ally(u.side, side)) continue;
      for (const t of buildsFor(u.type, faction, w.campaign)) {
        if (out.has(t.name) || isUpgrade(t) || !t.has('Company_Units') || isHeroCompany(t)) continue;
        const kinds = t
          .list('Company_Units')
          .map(n => db.type(n))
          .filter(Boolean);
        const k = kinds[0];
        if (!k || inCategory(k, 'HERO') || k.bool('Is_Named_Hero')) continue;
        const dummy = this.isDummy(k) ? k : null,
          real = dummy ? this.realOf(dummy) : null,
          shape = real || k,
          // Anything that walks as infantry fights on foot, armored troopers (vehicle armor) included.
          foot = walksFoot(shape);
        if (!foot && !vehicles) continue;
        if (inCategory(shape, 'STRUCTURE') || shape.tag === 'GroundStructure') continue;
        if (!foot) this.hadVehicleWorks.add(side);
        if (missingFor(w, side, t).length) continue;
        this.addCards(out, { company: t, foot, cost: Math.max(0, Math.round(costOf(t, faction) / Math.max(1, kinds.length))), dummy }, dummy ? this.realTypes(dummy) || kinds : kinds, real || k);
      }
    }
    if (vehicles && !this.hadVehicleWorks.has(side)) this.addFactionVehicles(out, side, faction);
    const buildsInfantry = [...out.values()].some(c => c.foot);
    for (const holder of buildsInfantry ? [] : w.units) {
      if (holder.dead || holder.inside || !w.ally(holder.side, side) || !isSpawner(holder.type)) continue;
      for (const entry of spawnList(holder.type, sideTech(w, holder.side))) {
        const t = entry.type;
        if (out.has(t.name) || t.has('Company_Units') || t.has('Squadron_Units') || inCategory(t, 'HERO') || t.bool('Is_Named_Hero')) continue;
        if (!walksFoot(t) || inCategory(t, 'VEHICLE') || inCategory(t, 'STRUCTURE')) continue;
        out.set(t.name, { company: t, unit: t, units: [t], foot: true, cost: 0 });
      }
    }
    for (const q of vehicles ? [] : w.squads) {
      const m = q.members[0];
      if (q.side !== side || q.members.length !== 1 || !this.fieldHero(q)) continue;
      out.set('hero:' + m.type.name, { company: q.type, unit: m.type, cost: 0, hero: q });
    }
    // No soldier class from the side's own buildings (it lost the one that trains them, or the faction starts with
    // only a command center and builds its barracks on pads, which Battlefront's AI never does; vehicle classes do
    // not count): the infantry companies the faction can train anywhere in a skirmish.
    if (![...out.values()].some(c => c.foot && !c.hero))
      for (const t of this.factionCompanies(faction)) {
        const kinds = t
            .list('Company_Units')
            .map(n => db.type(n))
            .filter(Boolean),
          k = kinds[0],
          dummy = this.isDummy(k) ? k : null,
          real = dummy ? this.realOf(dummy) : null;
        this.addCards(out, { company: t, foot: true, cost: Math.max(0, Math.round(costOf(t, faction) / Math.max(1, kinds.length))), dummy }, dummy ? this.realTypes(dummy) || kinds : kinds, real || k);
      }
    // Still none (a faction whose data trains no infantry): the kinds of soldier the side has on the field.
    if (![...out.values()].some(c => c.foot && !c.hero))
      for (const q of w.squads) {
        const m = q.members[0];
        if (q.side !== side || !m || !m.foot || !(m.speed > 0) || this.isDummy(m.type) || inCategory(m.type, 'STRUCTURE') || inCategory(m.type, 'HERO') || out.has(m.type.name)) continue;
        out.set(m.type.name, { company: q.type, unit: m.type, units: [m.type], foot: true, cost: 0 });
      }
    return this.studyCards([...out.values()], side);
  }

  // A hero on the field the player can take: one on foot, or a hero vehicle (taken from the driver's seat).
  fieldHero(q) {
    const m = q.members[0];
    if (!m || m.dead || m.inside || m.pilot || q === this.rideQ || !this.isHeroType(m.type) || !this.playableHero(m.type)) return false;
    return walksFoot(m.type) ? !m.flies : !q.crew?.in;
  }

  // Platoons whose soldiers are not known yet are studied in the background; their card shows once they are.
  studyCards(all, side) {
    const list = all.filter(c => c.hero || this.rules.allows(side, c.company, c.unit));
    let open = false;
    for (const c of list)
      if (c.dummy && c.unit === c.dummy) {
        this.study(c.dummy, side);
        open = true;
      }
    if (!open) return list;
    const known = list.filter(c => !(c.dummy && c.unit === c.dummy));
    return known.some(c => c.foot && !c.hero && !c.heroSpawn) ? known : list;
  }

  // A side whose base came without a factory (Battlefront's AI never builds one) sends the vehicles its faction can
  // build at a base in a skirmish. A side that lost its factories goes without. Tech counts only for a side with a
  // command center: without one nobody can research.
  addFactionVehicles(out, side, faction) {
    const researches = !!this.hq(side);
    for (const company of this.factionVehicles(faction)) {
      if (out.has(company.name) || (researches && missingFor(this.world, side, company).length)) continue;
      const kinds = company.list('Company_Units').map(name => db.type(name)).filter(Boolean),
        dummy = this.isDummy(kinds[0]) ? kinds[0] : null,
        real = dummy ? this.realOf(dummy) : null;
      this.addCards(out, { company, foot: false, cost: Math.max(0, Math.round(costOf(company, faction) / Math.max(1, kinds.length))), dummy }, dummy ? this.realTypes(dummy) || kinds : kinds, real || kinds[0]);
    }
  }

  factionVehicles(faction) {
    const known = (this.trainableVehicles ||= new Map());
    if (!known.has(faction)) {
      // Base buildings have a price; a captured outpost that sells pirate vehicles has none.
      const companies = new Set();
      for (const holder of db.types.values()) {
        if (!holder.has('Tactical_Buildable_Objects_Multiplayer') || !(holder.num('Build_Cost_Credits', 0) > 0)) continue;
        for (const company of buildsFor(holder, faction)) if (company.has('Company_Units') && !isUpgrade(company) && !isHeroCompany(company)) companies.add(company);
      }
      known.set(faction, [...companies].filter(company => {
        const lead = db.type(company.list('Company_Units')[0]);
        return lead && !inCategory(lead, 'HERO') && !lead.bool('Is_Named_Hero') && this.isVehicleType((this.isDummy(lead) && this.realOf(lead)) || lead);
      }));
    }
    return known.get(faction);
  }

  factionCompanies(faction) {
    const C = (this.trainable ||= new Map());
    let list = C.get(faction);
    if (list) return list;
    const seen = new Set();
    list = [];
    for (const h of db.types.values()) {
      if (!h.has('Tactical_Buildable_Objects_Multiplayer')) continue;
      for (const t of buildsFor(h, faction)) {
        if (seen.has(t) || !t.has('Company_Units') || isUpgrade(t) || isHeroCompany(t)) continue;
        seen.add(t);
        const k = db.type(t.list('Company_Units')[0]);
        if (!k || inCategory(k, 'HERO') || k.bool('Is_Named_Hero')) continue;
        const shape = (this.isDummy(k) && this.realOf(k)) || k;
        if (!walksFoot(shape) && !inCategory(shape, 'INFANTRY')) continue;
        if (!this.isDummy(k) && inCategory(shape, 'VEHICLE')) continue;
        list.push(t);
      }
    }
    C.set(faction, list);
    return list;
  }

  points(side = this.me) {
    const w = this.world,
      list = w.points.filter(p => p.reinforce && p.side >= 0 && w.ally(p.side, side)),
      h = this.home(side);
    if (h) list.push(h);
    return list;
  }

  respawnBots() {
    const w = this.world,
      now = w.time,
      T = this.tickets;
    for (let s = 0; s < this.game.factions.length; s++) {
      const q = (this.respawns[s] ||= []);
      if (w.beaten.has(w.team[s]) || (T && T[s] <= 0)) {
        q.length = 0;
        continue;
      }
      let coming = 0;
      for (const t of w.transports) if (t.side === s && t.stage === 'land' && !t.cargo) coming += this.sizeOf(db.type(t.typeName));
      const available = Math.max(0, this.fieldCap(s) - this.popUsed(s) - coming - (this.spawningN[s] || 0));
      // A player may have deployed or the slider may have changed during the delay.
      if (this.conquest && q.length > available) q.length = available;
      const want = available - q.length;
      const delay = this.benchN ? 0 : this.botRespawnDelay(s);
      for (let i = 0; i < want; i++) q.push(now + delay);
      let n = 0;
      while (q.length && q[0] <= now && n < (this.benchN ? 12 : BOT_RESPAWN.perTick)) {
        if (!this.respawnOne(s)) break;
        q.shift();
        n++;
      }
    }
  }

  // The class a bot comes back as: the mode's script chooses, else any soldier.
  chooseUnit(side, soldiers, vehicles) {
    const choices = [...soldiers, ...vehicles],
      described = choices.map(c => ({ Type: c.unit, Kind: c.foot ? 'Soldier' : 'Vehicle', Cost: c.cost || 0, Range: this.reachOfClass(c), Power: this.combatPower(c.unit), ...(c.gid ? { Reserve: c.spare || 0 } : {}) })),
      chosen = this.game.scripts?.host?.modes?.chooseUnit(this.world.sidePlayers[side], described) ?? -1;
    return choices[chosen] || soldiers[Math.floor(Math.random() * soldiers.length)];
  }

  // A vehicle on the field. The craft of a Planetary space battle that fly over the ground are none: they take no
  // vehicle's place.
  isGroundVehicle(u) {
    return !u.dead && !u.gone && !u.foot && !u.structure && u.speed > 0 && !u.type.orbitSpace;
  }

  combatPower(type) {
    return Math.max(0, type.num('AI_Combat_Power', 0));
  }

  // The combat power of the vehicles a team has on the field and on their way, for each of its players.
  vehiclePower(side) {
    const w = this.world,
      sides = this.game.factions.map((faction, other) => other).filter(other => w.ally(other, side));
    let power = 0;
    for (const other of sides) power += this.powerComing[other] || 0;
    for (const u of w.units)
      if (sides.includes(u.side) && this.isGroundVehicle(u) && !this.isHeroType(u.type)) power += this.combatPower(u.type);
    return power / Math.max(1, sides.length);
  }

  // Battlefront: a vehicle that carries troops inside (a garrison transport: GARRISON_VEHICLE or GARRISON_HOVER;
  // GARRISON_UNIT only means a unit can board one) does not fire on soldiers.
  // A bot rifleman does not stop to shoot a structure that cannot hurt anyone (a hut, a barracks, a factory):
  // only rocket troopers take those on.
  holdsFire(u, t) {
    if (!u || !t) return false;
    if (u.foot && t.structure) return this.bots.has(u) && this.harmless(t) && !this.antiArmor(u);
    if (u.foot || u.structure || !t.foot || t.structure) return false;
    return this.carrier(u);
  }

  carrier(u) {
    let v = this.carriers.get(u.type);
    if (v === undefined) this.carriers.set(u.type, (v = /\bGARRISON_(VEHICLE|HOVER)\b/i.test(u.type.str('LandBehavior') + ' ' + u.type.str('Behavior'))));
    return v;
  }

  // A structure with no gun of its own, nobody firing from inside and no post under it (one built on a post
  // keeps that post until it falls, so it is still worth shooting).
  harmless(e) {
    if (!e.structure || e.weapon || (e.weapons && e.weapons.length) || (e.guns && e.guns.length) || (e.holds && e.holds.length)) return false;
    return !this.world.sites.some(s => s.point && s.structure === e);
  }

  respawnOne(s) {
    const w = this.world,
      now = w.time;
    if (now >= (this.optionsAt[s] || 0) || this.conquest?.ready) {
      this.optionsAt[s] = now + 5;
      this.options[s] = this.classes(s, true);
    }
    const opts = this.options[s] || [],
      feet = opts.filter(c => c.foot && !c.hero && (!c.gid || c.spare > 0)),
      // A hero card is no vehicle: a bot taking one would spawn a copy of the hero.
      cars = opts.filter(c => !c.foot && !c.hero && !c.heroSpawn),
      pts = this.points(s);
    this.noFootClass[s] = !feet.length;
    if (!feet.length || !pts.length) return false;
    // Vehicles still on their way count too, or several respawns in a row all see room under the cap.
    let rides = this.carsComing[s] || 0;
    if (cars.length) for (const u of w.units) if (u.side === s && this.isGroundVehicle(u)) rides++;
    const pick = this.chooseUnit(s, feet, rides < this.vehicleCap(s) ? cars : []);
    const kinds = pick.units || [pick.unit],
      t = kinds[Math.floor(Math.random() * kinds.length)],
      p = this.tactics.command.spawnPoint(s, pts),
      need = t.str('MovementClass').match(/infantry/i) ? 1 : 3,
      o = this.spawnNear(p, need);
    if (!o) return false;
    const release = this.reserveSpawn(s, pick.gid);
    const car = !pick.foot,
      power = this.combatPower(t);
    if (car) {
      this.carsComing[s] = (this.carsComing[s] || 0) + 1;
      this.powerComing[s] = (this.powerComing[s] || 0) + power;
    }
    if (pick.gid) pick.spare--;
    const face = Math.atan2(w.n * 10 - o.y, w.n * 10 - o.x),
      done = q => {
        release();
        if (car) {
          this.carsComing[s] = Math.max(0, (this.carsComing[s] || 1) - 1);
          this.powerComing[s] = Math.max(0, (this.powerComing[s] || 0) - power);
        }
        if (q && pick.gid) this.claimFor(q, pick.gid);
      };
    if (this.waves.on()) {
      this.waves.add({ side: s, who: 'bot', unit: t, company: pick.company, car: !pick.foot, done });
      return true;
    }
    Promise.resolve(this.spawnKept(t.name, o.x, o.y, face, s))
      .catch(() => null)
      .then(q => done(this.single(q)));
    return true;
  }

  // An open spot a short way from a spawn point, inside the playable area and on ground that walks to the point:
  // open cells on a cliff top or past the map's edge next to a post would strand whatever spawns there.
  spawnNear(p, need) {
    const w = this.world,
      at = w.isOpen(p.x, p.y, need) ? p : w.nearestOpen(p.x, p.y, need),
      zone = at ? w.placeZone(at.x, at.y, need) : -1;
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2,
        r = 30 + Math.random() * 50,
        o = w.nearestOpen(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, need);
      if (o && w.inPlay(o.x, o.y) && (zone < 0 || w.placeZone(o.x, o.y, need) === zone)) return o;
    }
    return at ? { x: at.x, y: at.y } : null;
  }

  hq(side) {
    const w = this.world;
    let h = this.hqs.get(side);
    if (!h || h.dead) {
      h = w.units.find(u => u.isBase && !u.dead && u.side === side) || null;
      this.hqs.set(side, h);
    }
    return h;
  }

  home(side) {
    const h = this.hq(side);
    if (!h) {
      const a = this.conquest && this.game.invasionBook?.anchors?.[side];
      if (!a) return null;
      let p = this.homes.get(side);
      if (!p || p.of !== a) {
        const o = this.world.nearestOpen(a.x, a.y) || { x: a.x, y: a.y };
        p = { x: o.x, y: o.y, side, reinforce: true, home: true, of: a, enable: HOME.reach };
        this.homes.set(side, p);
      }
      return p;
    }
    let p = this.homes.get(side);
    if (!p || p.of !== h) {
      const w = this.world,
        a0 = Math.atan2(w.n * 10 - h.y, w.n * 10 - h.x),
        r = h.hitRadius + HOME.out,
        goals = w.points.filter(q => q.reinforce);
      let best = null,
        bs = -1;
      for (let i = 0; i < HOME.tries; i++) {
        const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ((Math.PI * 2) / HOME.tries),
          o = w.nearestOpen(h.x + Math.cos(a) * r, h.y + Math.sin(a) * r);
        if (!o) continue;
        let n = 0;
        for (const q of goals) {
          const way = w.route(o.x, o.y, q.x, q.y, 1);
          if (way && way.length) n++;
        }
        if (n > bs) {
          bs = n;
          best = o;
        }
        if (n === goals.length) break;
      }
      const o = best || w.nearestOpen(h.x + Math.cos(a0) * r, h.y + Math.sin(a0) * r) || { x: h.x + r, y: h.y };
      p = { x: o.x, y: o.y, side, reinforce: true, home: true, of: h, enable: HOME.reach };
      this.homes.set(side, p);
    }
    return p;
  }

  nearHome(side, x, y) {
    const w = this.world;
    for (let s = 0; s < w.team.length; s++) {
      if (!w.ally(s, side)) continue;
      const h = this.hq(s);
      if (h && Math.hypot(h.x - x, h.y - y) <= h.hitRadius + HOME.reach) return true;
      // a galactic attacker has no base; its landing zone at the entry marker is its home
      const landingZone = h ? null : this.home(s);
      if (landingZone && Math.hypot(landingZone.x - x, landingZone.y - y) <= HOME.reach) return true;
    }
    return false;
  }

  homeDrops() {
    const w = this.world;
    for (let s = 0; s < this.game.factions.length; s++) {
      const list = w.ready[s];
      if (!list || !list.length || w.points.some(p => p.reinforce && p.side >= 0 && w.ally(p.side, s))) continue;
      const h = this.home(s);
      if (!h) continue;
      const t = list[0],
        a = Math.random() * Math.PI * 2,
        o = w.nearestOpen(h.x + Math.cos(a) * 40, h.y + Math.sin(a) * 40);
      if (!o || w.cantReinforce(s, t.name, o.x, o.y)) continue;
      list.splice(0, 1);
      w.reinforce(s, t.name, o.x, o.y, Math.atan2(w.n * 10 - o.y, w.n * 10 - o.x));
    }
  }

  rockLayer() {
    const g = this.game,
      w = this.world,
      T = w.terrain,
      side = (T.size - 1) * 20,
      C = ROCK.cell,
      W = Math.ceil(side / C) + 1,
      a = new Float32Array(W * W).fill(-Infinity),
      lo = new Float32Array(W * W).fill(Infinity),
      flat = this.liftedOver ? null : new Float32Array(W * W).fill(Infinity),
      top = new Float32Array(W * W).fill(-Infinity);
    T.rockTop = null;
    let any = false;
    const solids = [];
    for (const p of g.props || []) if (!p.clutter && !p.scriptHidden && p.grp && p.grp.parent === g.scene) solids.push(p.grp);
    const props = solids.length,
      domes = new Map(),
      shaped = new Set();
    for (const u of w.units)
      if (u.structure && !u.dead && !u.gone && !u.squad?.craft && u.holder && u.holder.visible !== false && !(u.speed > 0)) {
        solids.push(u.holder);
        if (u.dome?.meshes) domes.set(u.holder, u.dome.meshes);
        if (u.hitRadius > 0 && this.shapeOf(u)) shaped.add(u.holder);
      }
    // wrecks of vehicles and crashed craft: walls like rocks, with a top a soldier can climb if it is low enough
    const wrecks = solids.length,
      // walls for shots: buildings and turrets are left out, a shot meets their models themselves (shapeOf)
      shotTop = new Float32Array(W * W).fill(-Infinity),
      shotLow = new Float32Array(W * W).fill(Infinity);
    for (const h of this.wreckBodies ? this.wreckBodies.holders() : []) solids.push(h);
    let n = 0;
    const cache = (this.rockCache ||= new WeakMap());
    for (const grp of solids) {
      const prop = n < props ? true : n >= wrecks ? 'wreck' : false;
      n++;
      let c = cache.get(grp);
      if (!c || flat) {
        c = this.rockMarks(grp, prop, domes, flat, W, C);
        cache.set(grp, c);
      }
      if (c.any) any = true;
      const stopsShots = !shaped.has(grp);
      for (let q = 0; q < c.k.length; q++) {
        const k = c.k[q];
        if (c.hi[q] > a[k]) a[k] = c.hi[q];
        if (c.lo[q] < lo[k]) lo[k] = c.lo[q];
        if (!stopsShots) continue;
        if (c.hi[q] > shotTop[k]) shotTop[k] = c.hi[q];
        if (c.lo[q] < shotLow[k]) shotLow[k] = c.lo[q];
      }
      for (let q = 0; q < (c.sk ? c.sk.length : 0); q++) if (c.sz[q] > top[c.sk[q]]) top[c.sk[q]] = c.sz[q];
    }
    this.rockGround(top, a, lo, W, C);
    for (let k = 0; k < a.length; k++) {
      if (a[k] === -Infinity) continue;
      const i = k % W,
        j = (k / W) | 0,
        g0 = heightAt(T, (i + 0.5) * C, (j + 0.5) * C);
      if (a[k] < g0 + 3) {
        a[k] = -Infinity;
        lo[k] = Infinity;
      }
      if (shotTop[k] < g0 + 3) shotTop[k] = -Infinity;
    }
    if (!this.liftedOver) {
      this.liftedOver = true;
      this.liftOverheads(a, lo, flat, W, C);
    }
    if (!this.rocks) this.homes.clear();
    this.closeRocks(a, lo, W, C);
    this.rocks = any ? { cell: C, w: W, a, lo, shotTop, shotLow } : null;
    this.rocksDirty = false;
  }

  // Rock faces a soldier can walk on become ground (heightAt reads terrain.rockTop): the cells reached from the
  // terrain by steps no higher than ROCK.climb, so hills and ramps of rock are climbed, while tops behind a
  // steep wall and overhangs (walked under) are left out.
  rockGround(top, a, lo, W, C) {
    const T = this.world.terrain,
      g = k => heightAt(T, ((k % W) + 0.5) * C, (((k / W) | 0) + 0.5) * C),
      wall = k => a[k] !== -Infinity && a[k] > g(k) + ROCK.wall && lo[k] < g(k) + ROCK.foot,
      out = new Float32Array(W * W).fill(-Infinity),
      queue = [];
    for (let k = 0; k < top.length; k++)
      if (top[k] !== -Infinity && top[k] - g(k) > 1 && top[k] - g(k) <= ROCK.climb && !wall(k)) {
        out[k] = top[k];
        queue.push(k);
      }
    while (queue.length) {
      const k = queue.pop(),
        i = k % W,
        j = (k / W) | 0;
      for (const n of [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, j > 0 ? k - W : -1, j < W - 1 ? k + W : -1]) {
        if (n < 0 || out[n] !== -Infinity || top[n] === -Infinity || Math.abs(top[n] - out[k]) > ROCK.climb || wall(n)) continue;
        out[n] = top[n];
        queue.push(n);
      }
    }
    let any = false;
    for (let k = 0; k < out.length && !any; k++) if (out[k] !== -Infinity) any = true;
    T.rockTop = any ? { cell: C, w: W, a: out } : null;
  }

  rockMarks(grp, prop, domes, flat, W, C) {
    const T = this.world.terrain,
      box = new THREE.Box3(),
      A = new THREE.Vector3(),
      B = new THREE.Vector3(),
      D = new THREE.Vector3(),
      P = new THREE.Vector3(),
      cells = new Map(),
      surf = new Map(),
      out = { any: false, k: [], hi: [], lo: [], sk: [], sz: [] },
      mark = (x, y, z) => {
        const i = Math.floor(x / C),
          j = Math.floor(y / C);
        if (i < 0 || j < 0 || i >= W || j >= W) return;
        const k = j * W + i,
          e = cells.get(k);
        if (!e) cells.set(k, [z, z]);
        else {
          if (z > e[0]) e[0] = z;
          if (z < e[1]) e[1] = z;
        }
      };
    const p = { grp };
    p.grp.updateMatrixWorld(true);
    box.setFromObject(p.grp);
    if (box.isEmpty()) return out;
    const ground = heightAt(T, (box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2);
    if (box.max.z - ground < (prop === true ? ROCK.minH : ROCK.minH * 0.6) || Math.max(box.max.x - box.min.x, box.max.y - box.min.y) < (prop === true ? ROCK.minW : ROCK.minW * 0.4)) return out;
    const skip = new Set(domes.get(grp) || []);
    p.grp.traverse(o => {
      if (!o.isMesh || !o.visible || !o.geometry || !o.geometry.attributes.position || skip.has(o) || [].concat(o.material || []).some(m => m && m.transparent)) return;
      const pos = o.geometry.attributes.position,
        idx = o.geometry.index,
        M = o.matrixWorld,
        n = idx ? idx.count : pos.count;
      for (let t = 0; t + 2 < n; t += 3) {
        const ia = idx ? idx.getX(t) : t,
          ib = idx ? idx.getX(t + 1) : t + 1,
          ic = idx ? idx.getX(t + 2) : t + 2;
        A.fromBufferAttribute(pos, ia).applyMatrix4(M);
        B.fromBufferAttribute(pos, ib).applyMatrix4(M);
        D.fromBufferAttribute(pos, ic).applyMatrix4(M);
        const ux = B.x - A.x,
          uy = B.y - A.y,
          uz = B.z - A.z,
          vx = D.x - A.x,
          vy = D.y - A.y,
          vz = D.z - A.z,
          nx = uy * vz - uz * vy,
          ny = uz * vx - ux * vz,
          nz = ux * vy - uy * vx,
          nl = Math.hypot(nx, ny, nz);
        if (!(nl > 1e-6)) continue;
        const steep = Math.abs(nz) / nl <= ROCK.steep;
        // samples closer together than a cell, even on a big mesa wall, or the wall gets one-cell gaps a soldier
        // can slip through (the old cap of 32 steps left 14-unit gaps on 450-unit faces)
        const span = Math.max(A.distanceTo(B), B.distanceTo(D), D.distanceTo(A)),
          m = Math.max(1, Math.min(ROCK.maxSteps, Math.ceil(span / (C * 0.6))));
        if (!steep) {
          for (let u = 0; u <= m; u++)
            for (let v = 0; u + v <= m; v++) {
              P.copy(A)
                .multiplyScalar(1 - (u + v) / m)
                .addScaledVector(B, u / m)
                .addScaledVector(D, v / m);
              const i = Math.floor(P.x / C),
                j = Math.floor(P.y / C);
              if (flat && i >= 0 && j >= 0 && i < W && j < W && P.z < flat[j * W + i]) flat[j * W + i] = P.z;
              // a wreck is one solid block, its top included
              if (prop === 'wreck') mark(P.x, P.y, P.z);
              // a rock's sloped and flat faces: ground a soldier can stand on, if it can be climbed from the ground
              else if (prop && i >= 0 && j >= 0 && i < W && j < W) {
                const k = j * W + i,
                  e = surf.get(k);
                if (e === undefined || P.z > e) surf.set(k, P.z);
              }
            }
          continue;
        }
        for (let u = 0; u <= m; u++)
          for (let v = 0; u + v <= m; v++) {
            P.copy(A)
              .multiplyScalar(1 - (u + v) / m)
              .addScaledVector(B, u / m)
              .addScaledVector(D, v / m);
            mark(P.x, P.y, P.z);
          }
      }
      out.any = true;
    });
    for (const [k, e] of cells) {
      // a low wreck (a hover tank on its belly) still stops soldiers: as high as a wall at least
      // and solid down to the ground: no walking (or shooting) under a hull lying on a slope
      if (prop === 'wreck') {
        const g = heightAt(T, ((k % W) + 0.5) * C, (((k / W) | 0) + 0.5) * C);
        if (e[0] > g + 3) {
          e[0] = Math.max(e[0], g + ROCK.wall + 0.5);
          e[1] = Math.min(e[1], g);
        }
      }
      out.k.push(k);
      out.hi.push(e[0]);
      out.lo.push(e[1]);
    }
    for (const [k, z] of surf) {
      out.sk.push(k);
      out.sz.push(z);
    }
    return out;
  }

  liftOverheads(a, lo, flat, W, C) {
    const w = this.world,
      T = w.terrain,
      N = w.n,
      lifted = [];
    if (!w.occ) return;
    for (const [k, list] of w.occ) {
      if (!list || !list.length) continue;
      const ix = k % N,
        iy = (k / N) | 0,
        x = ix * 20,
        y = iy * 20,
        g0 = heightAt(T, x, y);
      let over = 0,
        wall = 0;
      for (let oy = -8; oy <= 8; oy += 8)
        for (let ox = -8; ox <= 8; ox += 8) {
          const i = Math.floor((x + ox) / C),
            j = Math.floor((y + oy) / C);
          if (i < 0 || j < 0 || i >= W || j >= W) continue;
          const r = j * W + i;
          if (a[r] !== -Infinity) {
            if (lo[r] < g0 + ROCK.headroom) wall++;
            else over++;
          } else if (flat && flat[r] >= g0 + ROCK.headroom && flat[r] < Infinity) over++;
        }
      if (wall || !over) continue;
      for (let m = list.length - 2; m >= 0; m -= 2) if (Array.isArray(list[m])) list.splice(m, 2);
      if (!list.length) w.occ.delete(k);
      w.reKind(k);
      lifted.push(k);
    }
    if (!lifted.length) return;
    w.groundChanged(lifted);
    if (w.reroute) w.reroute(lifted);
    this.liftedCells = lifted.length;
  }

  closeRocks(a, lo, W, C) {
    this.rocksClosed = true;
    const w = this.world,
      T = w.terrain,
      N = w.n,
      cells = [],
      wallAt = (x, y, g) => {
        const i = Math.floor(x / C),
          j = Math.floor(y / C);
        if (i < 0 || j < 0 || i >= W || j >= W) return false;
        const k = j * W + i;
        return a[k] > g + ROCK.wall && lo[k] < g + ROCK.foot;
      };
    for (let iy = 0; iy < N; iy++)
      for (let ix = 0; ix < N; ix++) {
        const k = iy * N + ix;
        if (!w.open[k] && !(this.closedCells && this.closedCells.has(k))) continue;
        const x = ix * 20,
          y = iy * 20,
          g0 = heightAt(T, x, y);
        let hits = 0;
        for (let oy = -7; oy <= 7; oy += 7) for (let ox = -7; ox <= 7; ox += 7) if (wallAt(x + ox, y + oy, g0)) hits++;
        if (hits >= ROCK.closeHits) cells.push(k);
      }
    const had = this.closedCells || new Set(),
      now = new Set(cells),
      changed = [];
    for (const k of had) if (!now.has(k)) {
      w.open[k] = 1;
      changed.push(k);
    }
    for (const k of now) if (!had.has(k)) {
      w.open[k] = 0;
      changed.push(k);
    }
    for (const k of had) if (now.has(k)) w.open[k] = 0;
    this.closedCells = now;
    if (!changed.length) return;
    w.groundChanged(changed);
    this.keepLinks(now, changed, a, lo, W, C);
    if (w.reroute) w.reroute(changed);
  }

  keepLinks(closed, changed, a, lo, W, C) {
    const w = this.world,
      N = w.n,
      T = w.terrain,
      sides = this.game.factions.length,
      ends = [];
    for (let s = 0; s < sides; s++) {
      const h = this.home(s);
      if (h) ends.push(h);
    }
    const goals = w.points.filter(p => p.reinforce);
    if (!ends.length || !goals.length) return;
    const reach = (p, q) => {
      w.paths?.sync?.();
      const r = w.route(p.x, p.y, q.x, q.y, 1);
      return !!(r && r.length);
    };
    // the ground is only looked over when a post was cut off: that takes many times as long as asking for the ways, and
    // this runs again for every wreck that comes to rest
    const cutOff = ends.map(from => [from, goals.filter(goal => !reach(from, goal))]).filter(([, lost]) => lost.length);
    if (!cutOff.length) return;
    const wet = T.water && T.water.on ? T.water.level : -Infinity,
      ok = new Uint8Array(W * W),
      pass = new Uint8Array(N * N),
      all = [...closed];
    for (const k of all) w.open[k] = 1;
    w.groundChanged(all);
    for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) if (w.isOpen(ix * 20, iy * 20, 1)) pass[iy * N + ix] = 1;
    for (const k of all) if (closed.has(k)) w.open[k] = 0;
    w.groundChanged(all);
    for (let j = 0; j < W; j++)
      for (let i = 0; i < W; i++) {
        const x = (i + 0.5) * C,
          y = (j + 0.5) * C,
          ix = Math.round(x / 20),
          iy = Math.round(y / 20);
        if (ix < 0 || iy < 0 || ix >= N || iy >= N) continue;
        const k = iy * N + ix;
        if (!pass[k]) continue;
        const g = heightAt(T, x, y),
          r = j * W + i;
        if (a[r] > g + ROCK.wall && lo[r] < g + ROCK.foot) continue;
        if (g < wet - WALK.wet) continue;
        const sl = Math.max(Math.abs(heightAt(T, x + 10, y) - heightAt(T, x - 10, y)), Math.abs(heightAt(T, x, y + 10) - heightAt(T, x, y - 10))) / 20;
        if (sl > WALK.slope) continue;
        ok[r] = 1;
      }
    const cellOf = p => Math.min(W - 1, Math.max(0, Math.floor(p.y / C))) * W + Math.min(W - 1, Math.max(0, Math.floor(p.x / C)));
    const opened = [];
    for (const [h, want] of cutOff) {
      const from = new Int32Array(W * W).fill(-1),
        start = cellOf(h),
        queue = [start];
      from[start] = start;
      for (let qi = 0; qi < queue.length; qi++) {
        const r = queue[qi],
          i = r % W,
          j = (r / W) | 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = i + di,
            nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= W || nj >= W) continue;
          const nr = nj * W + ni;
          if (from[nr] >= 0 || !ok[nr]) continue;
          from[nr] = r;
          queue.push(nr);
        }
      }
      for (const q of want) {
        let r = cellOf(q);
        if (from[r] < 0) {
          let best = -1,
            bd = Infinity;
          const qi = r % W,
            qj = (r / W) | 0;
          for (let dj = -3; dj <= 3; dj++)
            for (let di = -3; di <= 3; di++) {
              const nr = (qj + dj) * W + qi + di;
              if (nr >= 0 && nr < W * W && from[nr] >= 0 && di * di + dj * dj < bd) {
                bd = di * di + dj * dj;
                best = nr;
              }
            }
          if (best < 0) continue;
          r = best;
        }
        for (let guard = 0; guard < W * W && r !== start; guard++, r = from[r]) {
          const x = ((r % W) + 0.5) * C,
            y = (((r / W) | 0) + 0.5) * C,
            ix = Math.round(x / 20),
            iy = Math.round(y / 20);
          for (let dy = -ROCK.keep; dy <= ROCK.keep; dy++)
            for (let dx = -ROCK.keep; dx <= ROCK.keep; dx++) {
              const ax = ix + dx,
                ay = iy + dy,
                k = ay * N + ax;
              if (ax < 0 || ay < 0 || ax >= N || ay >= N || !closed.has(k)) continue;
              if (!ok[cellOf({ x: ax * 20, y: ay * 20 })]) continue;
              closed.delete(k);
              w.open[k] = 1;
              opened.push(k);
            }
        }
      }
    }
    if (!opened.length) return;
    w.groundChanged(opened);
    for (const k of opened) changed.push(k);
    this.keptLinks = opened.length;
  }

  inWall(x, y) {
    const R = this.rocks;
    if (!R || x < 0 || y < 0) return false;
    const i = Math.floor(x / R.cell),
      j = Math.floor(y / R.cell);
    if (i >= R.w || j >= R.w) return false;
    const k = j * R.w + i;
    if (R.a[k] === -Infinity) return false;
    const g = heightAt(this.world.terrain, x, y);
    return R.a[k] > g + ROCK.wall && R.lo[k] < g + ROCK.foot;
  }

  lineOk(u, x, y, need) {
    const d = Math.hypot(x - u.x, y - u.y),
      n = Math.max(1, Math.ceil(d / (ROCK.cell * 0.5)));
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      if (!this.footOk(u, u.x + (x - u.x) * k, u.y + (y - u.y) * k, need)) return false;
    }
    return true;
  }

  footOk(u, x, y, need) {
    const w = this.world;
    if (w.isOpen(x, y, need)) return this.stepOk(u, x, y);
    if (!this.closedCells) return false;
    const ix = Math.round(x / 20),
      iy = Math.round(y / 20);
    return ix >= 0 && iy >= 0 && ix < w.n && iy < w.n && this.closedCells.has(iy * w.n + ix) && this.stepOk(u, x, y);
  }

  stepOk(u, x, y) {
    return !u.foot || u.flies || u.structure || !this.rocks || !this.inWall(x, y) || this.inWall(u.x, u.y);
  }

  fitSlot(u, pt, cx, cy) {
    const w = this.world,
      need = (u.need & ~3) | 1,
      ok = (x, y) => this.footOk(u, x, y, need) && !this.inWall(x, y);
    if (!ok(pt.x, pt.y)) {
      const x0 = pt.x,
        y0 = pt.y;
      let fit = false;
      for (let k = 1; k <= 4 && !fit; k++) {
        const f = k / 4,
          x = x0 + (cx - x0) * f,
          y = y0 + (cy - y0) * f;
        if (ok(x, y)) {
          pt.x = x;
          pt.y = y;
          fit = true;
        }
      }
      if (!fit) {
        if (ok(u.x, u.y)) {
          pt.x = u.x;
          pt.y = u.y;
        }
        // Slot and the way back to the formation are both in a wall (fine wall cells at base edges the
        // coarse path ignores). Standing still here leaves the formation waiting for this member for good,
        // so walk around to where the formation is heading.
        const B = u.squad && u.squad.box,
          goal = B && B.path.length ? B.path[B.path.length > 1 ? 1 : 0] : null,
          now = w.time;
        if (goal && !u.detour && now >= (u.slotRouteAt || 0)) {
          u.slotRouteAt = now + SLOT_ROUTE.every;
          const from = w.isOpen(u.x, u.y, need) ? null : this.outOfWall(u, need) || w.nearestOpen(u.x, u.y, need),
            a = from || u,
            way = w.route(a.x, a.y, goal.x, goal.y, need);
          if (way && way.length) {
            const pts = way.map(p => ({ x: p.x, y: p.y }));
            if (from) pts.unshift({ x: from.x, y: from.y });
            u.detour = pts;
          }
        }
        return;
      }
    }
    const now = w.time;
    if (this.unstick(u, pt, need, now)) return;
    if (u.detour || now < (u.slotRouteAt || 0) || Math.hypot(pt.x - u.x, pt.y - u.y) < 12 || this.lineOk(u, pt.x, pt.y, need)) return;
    u.slotRouteAt = now + SLOT_ROUTE.every;
    const from = w.isOpen(u.x, u.y, need) ? null : this.outOfWall(u, need) || w.nearestOpen(u.x, u.y, need),
      a = from || u,
      way = w.route(a.x, a.y, pt.x, pt.y, need);
    if (!way || !way.length) return;
    const pts = way.map(p => ({ x: p.x, y: p.y }));
    if (from) pts.unshift({ x: from.x, y: from.y });
    u.detour = pts;
  }

  // A soldier that makes no headway toward its slot is pressing into ground the coarse route crosses but
  // the fine step check refuses (prop footprints, base edges). After a moment it looks for a nearby spot it
  // can walk to, from which the route on is walkable too, and detours through it.
  unstick(u, pt, need, now) {
    const S = (u.stk ||= { x: u.x, y: u.y, t: now });
    if (Math.hypot(u.x - S.x, u.y - S.y) > 4) {
      S.x = u.x;
      S.y = u.y;
      S.t = now;
      return false;
    }
    const goal = u.detour ? u.detour[u.detour.length - 1] : pt;
    if (now - S.t < STUCK.after || Math.hypot(goal.x - u.x, goal.y - u.y) < STUCK.near) return false;
    S.t = now;
    const w = this.world,
      at = (x, y) => {
        const v = Object.create(u);
        v.x = x;
        v.y = y;
        return v;
      };
    for (let r = STUCK.step; r <= STUCK.reach; r += STUCK.step)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.atan2(goal.y - u.y, goal.x - u.x),
          x = u.x + Math.cos(a) * r,
          y = u.y + Math.sin(a) * r;
        if (!this.footOk(u, x, y, need) || !this.lineOk(u, x, y, need)) continue;
        const way = w.route(x, y, goal.x, goal.y, need) || [],
          first = way[0] || goal;
        if (!this.lineOk(at(x, y), first.x, first.y, need)) continue;
        u.detour = [{ x, y }, ...way.map(p => ({ x: p.x, y: p.y }))];
        if (!way.length) u.detour.push({ x: goal.x, y: goal.y });
        u.slotRouteAt = now + SLOT_ROUTE.every;
        return true;
      }
    return this.freeTrapped(u, goal);
  }

  // A soldier on a patch of ground with no route out at all (an open cell walled in by closed ones) hops to
  // the nearest spot within reach that does have a route to where it is going.
  freeTrapped(u, goal) {
    const w = this.world,
      need = (u.need & ~3) | 1;
    if (w.route(u.x, u.y, goal.x, goal.y, need)) return false;
    for (let r = TRAP.step; r <= TRAP.reach; r += TRAP.step)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.atan2(goal.y - u.y, goal.x - u.x),
          x = u.x + Math.cos(a) * r,
          y = u.y + Math.sin(a) * r;
        if (!w.isOpen(x, y, need) || !this.footOk(u, x, y, need) || !w.route(x, y, goal.x, goal.y, need)) continue;
        u.x = x;
        u.y = y;
        u.path.length = 0;
        u.detour = null;
        if (u.stk) {
          u.stk.x = x;
          u.stk.y = y;
          u.stk.t = w.time;
        }
        return true;
      }
    return false;
  }

  outOfWall(u, need) {
    const w = this.world;
    for (let r = ROCK.cell; r <= ROCK.cell * 8; r += ROCK.cell)
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2,
          x = u.x + Math.cos(a) * r,
          y = u.y + Math.sin(a) * r;
        if (w.isOpen(x, y, need) && !this.inWall(x, y)) return { x, y };
      }
    return null;
  }

  // Whether a rock, a wreck or a building is there; without the buildings for a shot, which meets their models themselves.
  solidAt(x, y, z, forShot = false) {
    const R = this.rocks;
    if (!R || x < 0 || y < 0) return false;
    const i = Math.floor(x / R.cell),
      j = Math.floor(y / R.cell);
    if (i >= R.w || j >= R.w) return false;
    const k = j * R.w + i;
    return forShot ? z < R.shotTop[k] && z > R.shotLow[k] - 1 : z < R.a[k] && z > R.lo[k] - 1;
  }

  // The shape shots meet on a building or turret, or null for anything else (a landed craft moves as a unit does).
  shapeOf(unit) {
    if (!unit.structure || unit.speed > 0 || unit.squad?.craft || !unit.holder) return null;
    let shape = this.shapes.get(unit);
    if (!shape) this.shapes.set(unit, (shape = new StructureShape(unit)));
    if (!shape.count) shape.refresh(this.world.time);
    return shape.count ? shape : null;
  }

  rockAt(x, y) {
    const R = this.rocks;
    if (!R || x < 0 || y < 0) return -Infinity;
    const i = Math.floor(x / R.cell),
      j = Math.floor(y / R.cell);
    return i < R.w && j < R.w ? R.a[j * R.w + i] : -Infinity;
  }

  rockCut(s, x0, y0, z0, x1, y1, z1, forShot = false) {
    if (!this.rocks) return -1;
    const f0 = s.from,
      f = f0 && f0.inside && f0.inside.x !== undefined ? f0.inside : f0 && f0 === this.body && this.post ? this.post : f0,
      t = s.target && s.target.x !== undefined && !s.target.spot ? s.target : null,
      fr = f ? (f.hitRadius || 0) + 6 : 0,
      tr = t ? (t.hitRadius || 0) * 1.2 + 6 : 0,
      d = Math.hypot(x1 - x0, y1 - y0),
      n = Math.max(1, Math.ceil(d / (ROCK.cell * 0.5)));
    for (let i = 1; i <= n; i++) {
      const k = i / n,
        x = x0 + (x1 - x0) * k,
        y = y0 + (y1 - y0) * k;
      if (f && Math.abs(x - f.x) < fr && Math.abs(y - f.y) < fr && Math.hypot(x - f.x, y - f.y) < fr) continue;
      if (t && Math.abs(x - t.x) < tr && Math.abs(y - t.y) < tr && Math.hypot(x - t.x, y - t.y) < tr) continue;
      if (this.solidAt(x, y, z0 + (z1 - z0) * k, forShot)) return k;
    }
    return -1;
  }

  // A level pad on sloping terrain can expose its underside at eye level.
  // Extend only the lower rim of this instance, leaving the walking surface
  // and every other instance of the model at their original heights.
  groundPad(mesh, terrain, base) {
    const geometry = mesh.geometry;
    const bounds = geometry.boundingBox;
    const matrix = mesh.matrixWorld.elements;
    if (mesh.isSkinnedMesh || matrix[10] <= 0 || Math.abs(matrix[2]) + Math.abs(matrix[6]) > 0.001) return;
    const thickness = (bounds.max.z - bounds.min.z) * matrix[10];
    if (thickness <= 0 || thickness > PAD_TOPS.maxUp) return;

    const bottom = bounds.min.z * matrix[10] + matrix[14];
    if (bottom > base + 0.01) return;
    let ground = bottom;
    const sample = new THREE.Vector3();
    const columns = Math.ceil((bounds.max.x - bounds.min.x) * Math.hypot(matrix[0], matrix[1]) / PAD_TOPS.cell);
    const rows = Math.ceil((bounds.max.y - bounds.min.y) * Math.hypot(matrix[4], matrix[5]) / PAD_TOPS.cell);
    if (!columns || !rows) return;
    for (let i = 0; i <= columns; i++)
      for (let j = 0; j <= rows; j++) {
        const x = THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, i / columns);
        const y = THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, j / rows);
        sample.set(x, y, bounds.min.z).applyMatrix4(mesh.matrixWorld);
        ground = Math.min(ground, heightAt(terrain, sample.x, sample.y));
      }
    if (ground >= bottom - 0.01) return;
    const extended = geometry.clone();
    const positions = extended.attributes.position;
    for (let i = 0; i < positions.count; i++)
      if (positions.getZ(i) <= bounds.min.z + 0.001) positions.setZ(i, (ground - matrix[14]) / matrix[10]);
    extended.computeBoundingBox();
    extended.computeBoundingSphere();
    mesh.geometry = extended;
  }

  padLayer() {
    const w = this.world,
      T = w.terrain,
      side = (T.size - 1) * 20,
      C = PAD_TOPS.cell,
      W = Math.ceil(side / C) + 1,
      a = new Float32Array(W * W).fill(-Infinity),
      inv = new THREE.Matrix4(),
      m = new THREE.Matrix4(),
      box = new THREE.Box3(),
      part = new THREE.Box3(),
      p = new THREE.Vector3();
    let any = false;
    for (const pt of w.points) {
      const h = pt.holder;
      if (!h || !PAD_TOPS.kinds.test(pt.type.name)) continue;
      h.updateMatrixWorld(true);
      inv.copy(h.matrixWorld).invert();
      box.makeEmpty();
      const surfaces = [];
      const world = new THREE.Box3(),
        shown = o => {
          for (let a = o; a && a !== h.parent; a = a.parent) if (a.visible === false) return false;
          return true;
        };
      h.traverse(o => {
        if (!o.isMesh || !o.geometry || !shown(o) || [].concat(o.material || []).some(q => q && q.transparent)) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        part.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
        box.union(part);
        part.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
        world.union(part);
        surfaces.push(o);
      });
      if (box.isEmpty()) continue;
      const top = world.max.z - 0.5,
        inset = PAD_TOPS.inset / Math.max(1e-3, h.scale.x);
      if (top - heightAt(T, (world.min.x + world.max.x) / 2, (world.min.y + world.max.y) / 2) > PAD_TOPS.maxUp) continue;
      for (const surface of surfaces) this.groundPad(surface, T, world.min.z);
      for (let j = Math.max(0, Math.floor(world.min.y / C)); j <= Math.min(W - 1, Math.ceil(world.max.y / C)); j++)
        for (let i = Math.max(0, Math.floor(world.min.x / C)); i <= Math.min(W - 1, Math.ceil(world.max.x / C)); i++) {
          p.set((i + 0.5) * C, (j + 0.5) * C, top).applyMatrix4(inv);
          if (p.x < box.min.x + inset || p.x > box.max.x - inset || p.y < box.min.y + inset || p.y > box.max.y - inset) continue;
          const k = j * W + i;
          if (top > a[k]) a[k] = top;
          any = true;
        }
    }
    T.padTop = any ? { cell: C, w: W, a } : null;
  }

  blocks(o, s) {
    const f = s.from;
    return !!o.structure && !o.dead && !o.gone && !o.inside && o.hitRadius > 0 && o !== f && !(f && f.inside === o) && o.holder?.visible !== false;
  }

  captured(pt, was) {
    const w = this.world,
      L = pt.reinforce ? this.letterOf(pt) : '',
      label = L ? ownText('Command post {L}', { L }) : ownText('Capture point');
    if (pt.side >= 0) {
      for (const u of w.units)
        if (!u.dead && !u.inside && !u.structure && u.captures !== false && u.side >= 0 && w.ally(u.side, pt.side) && Math.hypot(u.x - pt.x, u.y - pt.y) <= (pt.radius || 100) * 1.2) {
          this.record(u).caps++;
          if (u === this.body) {
            this.caps++;
            this.matchScore += this.rewards.Capture;
            this.popup(`${ownText('CAPTURE')} +${this.rewards.Capture}`, 'kill');
          }
        }
    }
    if (!pt.reinforce) return;
    if (pt.side >= 0 && w.ally(pt.side, this.me)) this.announce(ownText('{label} captured', { label }), 'good');
    else if (was >= 0 && w.ally(was, this.me)) this.announce(ownText('{label} lost', { label }), 'bad');
    else if (pt.side >= 0) this.announce(ownText('Enemy took {label}', { label }), 'bad');
  }

  letterOf(p) {
    let l = this.letters.get(p);
    if (l === undefined) {
      const list = this.world.points.filter(q => q.reinforce);
      list.forEach((q, i) => this.letters.set(q, String.fromCharCode(65 + (i % 26))));
      l = this.letters.get(p) ?? '';
      if (!this.letters.has(p)) this.letters.set(p, '');
    }
    return l;
  }

  nameFor(u) {
    if (!u) return '';
    if (u === this.body || (this.rideQ && u.squad === this.rideQ)) return ownText('You');
    let n = this.names.get(u);
    if (!n) {
      const s = u.side >= 0 ? u.side : 9,
        k = (this.nameCount[s] = (this.nameCount[s] || 0) + 1);
      n = `${this.nameOf(u.type)} ${k}`;
      this.names.set(u, n);
    }
    return n;
  }

  record(u) {
    const key = u === this.body || (this.rideQ && u.squad === this.rideQ) ? 'me' : u;
    let r = this.ledger.get(key);
    if (!r) this.ledger.set(key, (r = { name: key === 'me' ? ownText('You') : this.nameFor(u), side: u.side, kills: 0, vkills: 0, caps: 0, me: key === 'me' }));
    return r;
  }

  logKill(killer, victim) {
    const w = this.world,
      b = this.body,
      mine = killer && this.mine(killer),
      me = victim === b;
    if (killer && killer.side >= 0 && killer.x !== undefined) {
      const r = this.record(killer);
      if (soldier(victim)) r.kills++;
      else r.vkills++;
    }
    const at = b || this.fellAt;
    if (!mine && !me && at && Math.hypot(victim.x - at.x, victim.y - at.y) > MARKERS.feedNear) return;
    this.feed.push({
      a: killer && killer.x !== undefined ? this.nameFor(killer) : '',
      as: killer ? killer.side : -1,
      v: me ? ownText('You') : this.nameFor(victim),
      vs: victim.side,
      mine: mine || me,
      at: performance.now()
    });
    if (this.feed.length > MARKERS.maxFeed) this.feed.shift();
    this.feedDirty = true;
  }

  announce(line, tone = 'info') {
    const text = ownLine(line);
    this.announces.push({ text, tone, at: performance.now() });
    if (this.announces.length > 3) this.announces.shift();
    this.annDirty = true;
  }

  income(dt) {
    if (this.game.setup.campaign?.orbital) return;
    const w = this.world,
      g = (INCOME_PER_MIN / 60) * dt;
    for (let s = 0; s < this.game.factions.length; s++) {
      if (w.beaten.has(w.team[s])) continue;
      w.credits[s] += g;
      if (w.earned) w.earned[s] += g;
    }
  }

  watch(cam, real) {
    const w = this.world,
      now = w.time;
    let u = this.watched;
    if (!u || u.dead || u.inside || now >= this.watchAt) {
      let best = null,
        bs = -1;
      const pool = this.netClient ? w.units.filter(x => x.foot && !x.structure).map(x => [x, null]) : this.bots;
      for (const [b, st] of pool) {
        if (b.dead || b.inside || b.side !== this.me) continue;
        const s = (st ? (st.mode === 'fight' ? 2 : 0) : (b.v || 0) > 2 ? 1 : 0) + Math.random();
        if (s > bs) {
          bs = s;
          best = b;
        }
      }
      if (best) {
        u = this.watched = best;
        this.watchAt = now + WATCH.swap;
        this.watchCam = null;
      }
    }
    if (!u) return false;
    const h = u.heading,
      c = Math.cos(h),
      s = Math.sin(h),
      want = { x: u.x - c * WATCH.back + s * WATCH.side, y: u.y - s * WATCH.back - c * WATCH.side, z: u.z + WATCH.up };
    const C = (this.watchCam ||= { ...want }),
      k = Math.min(1, real * WATCH.ease);
    C.x += (want.x - C.x) * k;
    C.y += (want.y - C.y) * k;
    C.z += (want.z - C.z) * k;
    C.z = Math.max(C.z, heightAt(w.terrain, C.x, C.y) + 3);
    cam.position.set(C.x, C.y, C.z);
    cam.up.set(0, 0, 1);
    cam.lookAt(u.x + c * 60, u.y + s * 60, u.z + 10);
    this.yaw = h;
    this.pitch = 0;
    this.setFov(cam, this.cfg.fov, 1);
    this.eyeAt.copy(cam.position);
    const v = this.game.view;
    v.x = u.x;
    v.y = u.y;
    v.dist = 1300;
    this.feedGround();
    if (w.time >= this.clutterAt) {
      this.clutterAt = w.time + CLUTTER.tick;
      this.clutter();
    }
    return true;
  }

  vehicleCap(side) {
    return this.rules.limit('Vehicle', side);
  }

  vehicleMembers(type) {
    if (!type || this.heroCompany(type) || this.isHeroType(type)) return [];
    const members = type.has('Company_Units') ? this.leafTypes(type) : [type];
    return members.filter(member => this.isVehicleType(member));
  }

  isVehicleType(type) {
    return !walksFoot(type) && !this.isHeroType(type) && !this.isDummy(type) &&
      !inCategory(type, 'INFANTRY') && !inCategory(type, 'STRUCTURE') && type.tag !== 'GroundStructure';
  }

  incomingVehicles(side) {
    let count = 0;
    for (const transport of this.world.transports) {
      if (transport.side === side && transport.vehicleMembers && !transport.craft.dead && !transport.out)
        count += transport.vehicleMembers.length;
    }
    return count;
  }

  // Company drops and building garrisons can load models at the same time.
  reserveVehicles(side, count) {
    const loading = (this.loadingVehicles ||= []);
    loading[side] = (loading[side] || 0) + count;
    return () => { loading[side] -= count; };
  }

  vehicleRoom(side) {
    let room = this.vehicleCap(side) - this.incomingVehicles(side) - (this.loadingVehicles?.[side] || 0);
    for (const squad of this.crewed) {
      const vehicle = squad.members[0];
      if (squad.side === side && vehicle && !vehicle.dead && !vehicle.gone && !this.heroRides.has(squad)) room--;
    }
    return Math.max(0, room);
  }

  fieldCap(side) {
    return this.benchN || this.rules.limit('Soldier', side);
  }

  sizeOf(type) {
    if (!type) return 1;
    if (this.sizes.has(type)) return this.sizes.get(type);
    const company = type.has('Company_Units');
    let size = company ? Math.max(1, type.list('Company_Units').length) : 1;
    if (this.conquest) {
      const members = company ? this.leafTypes(type) : [type];
      size = members.filter(member => walksFoot(member) && !this.isHeroType(member)).length;
    }
    this.sizes.set(type, size);
    return size;
  }

  popUsed(side) {
    let count = 0;
    for (const unit of this.world.units) {
      if (unit.dead || unit.gone || unit.side !== side || !unit.foot || unit.structure || unit.squad?.native || !(unit.speed > 0) || this.isDummy(unit.type)) continue;
      if (this.conquest) {
        if ((unit.inside && !unit.boarding) || this.isHeroType(unit.type)) continue;
      } else if (unit.pilot) continue;
      count++;
    }
    return count;
  }

  soldierFull(side) {
    return this.conquest && this.popUsed(side) + (this.spawningN[side] || 0) >= this.fieldCap(side);
  }

  reserveSpawn(side, gid) {
    const pool = this.conquest?.pools.get(gid);
    this.spawningN[side] = (this.spawningN[side] || 0) + 1;
    if (pool) pool.pending++;
    return () => {
      this.spawningN[side]--;
      if (pool) pool.pending--;
    };
  }

  async deploy() {
    const w = this.world,
      c = this.pick,
      p = this.from;
    if (this.link?.maps.choosing || this.link?.maps.claiming || w.planetary?.surface || !c || this.spawning || this.state === 'alive') return;
    if (w.time < this.readyAt) return;
    const heroic = !!(c.hero || c.heroSpawn);
    if (heroic && !this.heroUnlocked()) return;
    if (c.reserve) return this.landReserveHero(c, p, true);
    if (c.aiOnly) return;
    if (this.netClient && c.vehicle) return this.netRide(c);
    if (this.netClient && heroic) return this.netDeploy(c, this.from || { x: c.hero?.members[0]?.x ?? 0, y: c.hero?.members[0]?.y ?? 0 }, true);
    this.role = this.roleOf(c, this.classes());
    if (c.hero) {
      const u = c.hero.members[0];
      if (!u || u.dead || u.inside) return;
      if (!walksFoot(u.type)) return void this.rideHero(c.hero);
      this.heroUsed();
      this.possess(c.hero, u, true);
      return;
    }
    if (c.vehicle) {
      const q = c.vehicle,
        v = q.members[0],
        foot = this.classes().find(x => !x.hero && !x.heroSpawn && !x.vehicle);
      if (!v || v.dead || !this.world.ally(q.side, this.me)) return;
      if (this.tickets && this.tickets[this.me] <= 0) return;
      if (!this.takeSeat(q, foot)) return;
      this.spawning = true;
      const u = await this.rideBody(q, this.me, foot);
      this.spawning = false;
      if (!u) return;
      this.role = foot ? this.roleOf(foot, this.classes()) : 'trooper';
      this.possess(u.squad, u, false);
      if (!q.dead && q.members.length && !q.crew.in) this.drive(q);
      return;
    }
    const cost = this.tickets ? 0 : c.cost;
    if (this.tickets && this.tickets[this.me] <= 0) return;
    if (!p || w.credits[this.me] < cost) return;
    if (w.planetary?.cutOff(this.me)) return;
    if (this.netClient) return this.netDeploy(c, p);
    if (c.gid && this.soldierFull(this.me)) return this.flash(ownText('Soldier limit reached. Take over a friendly unit.'));
    if (this.waves.on() && !heroic) {
      if (this.waves.waiting(this.me, 'me')) return;
      this.probe(c, this.me);
      w.credits[this.me] -= cost;
      this.boardCost = cost;
      this.boardHero = heroic;
      this.waves.add({ side: this.me, who: 'me', cls: c, unit: c.unit, company: c.company, point: p });
      this.refreshDeploy(true);
      return;
    }
    this.spawning = true;
    const a = simRandom() * Math.PI * 2,
      o = w.nearestOpen(p.x + Math.cos(a) * 40, p.y + Math.sin(a) * 40) || { x: p.x, y: p.y };
    const face = Math.atan2(this.game.view.y - o.y, this.game.view.x - o.x);
    w.credits[this.me] -= cost;
    const q = await this.spawnClass(c, o, face, this.me);
    this.spawning = false;
    const u = q && q.members[0];
    if (!u) {
      w.credits[this.me] += cost;
      return;
    }
    if (heroic && !walksFoot(u.type)) {
      if (!(await this.rideHero(q))) this.flash(ownText('Could not deploy'));
      return;
    }
    if (heroic) this.heroUsed();
    this.possess(q, u, heroic);
  }

  boarded(e, u) {
    this.boardCost = 0;
    this.landingIn = true;
    this.possess(u.squad, u, false);
  }

  boardFailed(shot = false) {
    if (this.boardCost) this.world.credits[this.me] += this.boardCost;
    this.boardCost = 0;
    if (this.world.planetary?.surface) return;
    this.flash(shot ? ownText('Your shuttle was shot down') : ownText('Could not deploy'));
    if (this.state !== 'alive' && !this.game.over) this.openDeploy();
  }

  async spawnClass(c, o, face, side) {
    if (!c.gid) return this.spawnClassRaw(c, o, face, side);
    if (this.soldierFull(side)) return null;
    const release = this.reserveSpawn(side, c.gid);
    try {
      const squad = await this.spawnClassRaw(c, o, face, side);
      if (squad) this.claimFor(squad, c.gid);
      return squad;
    } finally {
      release();
    }
  }

  async spawnClassRaw(c, o, face, side) {
    if (c.whole) return this.spawnKept(c.company.name, o.x, o.y, face, side);
    const w = this.world,
      unit = c.dummy && c.unit === c.dummy ? this.realOf(c.dummy) || c.unit : c.unit;
    if (unit !== c.dummy) return this.spawnKept(unit.name, o.x, o.y, face, side);
    const entry = { by: null, until: w.time + DUMMY.wait, take: null },
      got = new Promise(res => {
        entry.take = res;
      });
    const was = this.spawning;
    this.spawning = false;
    // Kept, so a side at its soldier cap does not trim the spawner before its
    // script has made the soldiers this deploy waits for.
    const dq = this.single(await this.spawnKept(c.unit.name, o.x, o.y, face, side));
    this.spawning = was;
    entry.by = dq;
    this.pendingDummies.push(entry);
    const q = dq ? await got : null;
    // The spawner has done its job; left behind it would hold a soldier slot.
    if (dq && dq.members.length && dq.members.every(m => this.isDummy(m.type))) this.discard(dq);
    return q && q.members[0] && !q.members[0].dead ? q : null;
  }

  async netDeploy(c, p, hero = false) {
    const N = this.game.shooterNet;
    if (!N || this.spawning) return;
    this.spawning = true;
    const u = await N.requestDeploy(c.company.name, p.x, p.y, 0, c.unit?.name || '');
    this.spawning = false;
    if (!u || u.dead || this.state === 'alive') {
      if (!u) {
        // (a wave the host lost on the way down, or that never came: out of its troop bay, back to the deploy screen)
        if (this.waves.room && !this.waves.room.F) {
          this.waves.endRoom();
          if (this.state !== 'alive' && !this.game.over) this.openDeploy();
        }
        if (this.state !== 'command') this.flash(ownText('Could not deploy'));
      }
      return;
    }
    if (hero) this.heroUsed();
    this.possess(u.squad, u, hero);
  }

  async netRide(c) {
    const N = this.game.shooterNet,
      v = c.vehicle.members[0],
      foot = this.classes().find(x => !x.hero && !x.heroSpawn && !x.vehicle);
    if (!N || !v || (!foot && !this.conquest) || this.spawning) return;
    this.spawning = true;
    const u = await N.requestDeploy(foot ? foot.company.name : '', v.x, v.y, N.ids.get(v));
    this.spawning = false;
    if (!u || u.dead || this.state === 'alive') {
      if (!u) this.flash(ownText('Could not deploy'));
      return;
    }
    this.role = foot ? this.roleOf(foot, this.classes()) : 'trooper';
    this.possess(u.squad, u, false);
    if (!c.vehicle.dead && c.vehicle.members.length) this.drive(c.vehicle);
  }

  async netEnter() {
    const b = this.body,
      N = this.game.shooterNet;
    if (!N || this.entering) return;
    this.entering = true;
    const got = await N.requestEnter();
    this.entering = false;
    const t = got && got.unit;
    if (!got || !t || !this.body || this.body.dead || t.dead) {
      if (!got) this.flash(ownText('Nothing to enter here'));
      return;
    }
    if (got.seat === 'drive') this.drive(t.squad);
    else if (got.seat === 'gun') this.takeGun(t.squad);
    else if (got.seat === 'post') {
      b.inside = t;
      b.gunner = false;
      b.path.length = 0;
      b.target = null;
      b.holder.visible = false;
      this.post = t;
      this.yaw = t.heading || this.yaw;
      this.note(ownText('{name}: fire from inside, {key} to get out', { name: this.nameOf(t.type), key: this.keyText('SHOOTER_ENTER') }));
    }
  }

  get respawnDelay() {
    return this.control.Respawn_Delay;
  }

  // The side a person plays, or -1 for someone without a seat (a spectator, or a player still picking a slot)
  seatSide(peer) {
    return this.game.players.findIndex(p => (p.human && p.peer === peer) || p.peers?.includes(peer));
  }

  // The side a person's page shows: their own, or the host's for someone who only watches
  peerSide(peer) {
    const i = this.seatSide(peer);
    return i >= 0 ? i : this.me;
  }

  async remoteDeploy(peer, name, x, y, vid = 0, notify = null, unit = '') {
    if (this.world.planetary?.surface) return null;
    const w = this.world,
      side = this.peerSide(peer),
      had = this.remotes.get(peer);
    if (had && !had.dead) return null;
    if (vid) {
      const v = this.game.shooterNet?.byId.get(vid),
        q = v && v.squad,
        foot = this.classes(side).find(k => !k.hero && !k.heroSpawn && !k.vehicle && k.company.name === name) || this.classes(side).find(k => !k.hero && !k.heroSpawn && !k.vehicle);
      if (!v || v.dead || !q || !this.crewed.has(q) || this.heroRides.has(q) || !w.ally(q.side, side)) return null;
      if (!foot && !this.footless(side)) return null;
      if (this.tickets && this.tickets[side] <= 0) return null;
      if (!this.takeSeat(q, foot)) return null;
      this.spawning = true;
      const u = await this.rideBody(q, side, foot);
      this.spawning = false;
      if (!u) return null;
      const sq = u.squad;
      sq.noAI = true;
      sq.selectable = false;
      sq.foe = null;
      u.path.length = 0;
      u.target = null;
      u.remote = { peer, s: [], kind: '', hero: false };
      this.rapid(u);
      this.remotes.set(peer, u);
      if (!q.dead && !q.crew.in) this.remoteEnter(peer, v);
      return u;
    }
    const mine = this.classes(side).filter(k => k.company.name === name && !k.vehicle),
      c = mine.find(k => k.unit?.name === unit) || mine[Math.floor(simRandom() * mine.length)];
    if (!c || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (this.tickets && this.tickets[side] <= 0) return null;
    if (c.gid && this.soldierFull(side)) return null;
    const hero = !!(c.hero || c.heroSpawn);
    let q = null;
    if (c.hero) {
      const h = c.hero.members[0];
      if (!h || h.dead || h.inside || h.remote || h === this.body) return null;
      q = c.hero;
    } else if (this.waves.on()) {
      if (this.waves.waiting(side, peer)) return null;
      if (notify) notify({ in: this.waves.launchIn(side) });
      const got = await new Promise(res => this.waves.add({ side, who: peer, cls: c, unit: c.unit, company: c.company, point: { x, y }, resolve: res, notify }));
      q = got && !got.dead ? got.squad : null;
    } else {
      const a = simRandom() * Math.PI * 2,
        o = w.nearestOpen(x + Math.cos(a) * 40, y + Math.sin(a) * 40) || { x, y };
      this.spawning = true;
      q = await this.spawnClass(c, o, a + Math.PI, side);
      this.spawning = false;
    }
    const u = q && q.members[0];
    if (!u) return null;
    q.noAI = true;
    q.selectable = false;
    q.foe = null;
    u.path.length = 0;
    u.target = null;
    if (!hero) {
    }
    u.remote = { peer, s: [], kind: '', hero };
    if (!hero) this.rapid(u);
    this.remotes.set(peer, u);
    return u;
  }

  freeRideIds() {
    const N = this.game.shooterNet,
      out = {};
    if (!N) return out;
    for (const q of this.crewed) {
      const v = q.members[0];
      if (!v || v.dead || q.side < 0 || this.heroRides.has(q) || v.health < v.maxHealth * VEH.bail) continue;
      if (q.crew.in && !this.botCrew(q)) continue;
      (out[q.side] ||= []).push(N.idOf(v));
    }
    return out;
  }

  remoteSeat(peer) {
    const w = this.world,
      u = this.remotes.get(peer);
    if (!u || u.dead || u.inside) return null;
    const near = (v, pad) => Math.hypot(v.x - u.x, v.y - u.y) - v.hitRadius < pad;
    let best = null,
      bd = Infinity;
    for (const q of this.mayTake('Vehicle') ? this.crewed : []) {
      const v = q.members[0];
      if (!v || v.dead || q.crew.in || !w.ally(q.side, u.side)) continue;
      const d = Math.hypot(v.x - u.x, v.y - u.y) - v.hitRadius;
      if (d < REMOTE.reach && d < bd) {
        bd = d;
        best = q;
      }
    }
    if (best && this.remoteEnter(peer, best.members[0])) return { seat: 'drive', id: best.members[0] };
    for (const q of this.mayTake('Gunner') ? this.crewed : []) {
      const v = q.members[0];
      if (!v || v.dead || !q.crew.in || q.crew.gunner || !w.ally(q.side, u.side) || !v.guns || !v.guns.length || !near(v, REMOTE.reach)) continue;
      if (q.crew.gunClaim) {
        q.crew.gunClaim.squad.noAI = false;
        q.crew.gunClaim = null;
      }
      this.seat(u, q);
      u.remote.gun = q;
      return { seat: 'gun', id: v };
    }
    for (const h of this.mayTake('Building') ? w.units : []) {
      if (h.dead || !h.slots || !w.ally(h.side, u.side) || !near(h, REMOTE.reach + 15) || !canGarrison(w, u.squad, h)) continue;
      if (!putInside(w, u.squad, h)) continue;
      u.gunner = false;
      u.remote.post = h;
      return { seat: 'post', id: h };
    }
    return null;
  }

  remoteEnter(peer, v) {
    const u = this.remotes.get(peer),
      q = v && v.squad;
    if (!u || u.dead || u.inside || !q || v.dead || !this.crewed.has(q) || q.crew.in || !this.world.ally(q.side, u.side)) return false;
    if (Math.hypot(v.x - u.x, v.y - u.y) - v.hitRadius > REMOTE.reach + 25) return false;
    if (q.crew.claim) {
      q.crew.claim.squad.noAI = false;
      q.crew.claim = null;
    }
    this.board(u, q);
    q.noAI = true;
    q.foe = null;
    for (const m of q.members) {
      m.path = [];
      m.target = null;
      m.remote = { peer, s: [], kind: '', car: true };
    }
    u.remote.ride = q;
    return true;
  }

  // The in-game menu's Auto Resolve: settles the battle from what each side has left (battlefrontresolve.js), for
  // `side`. A galactic battle uses the campaign's own auto resolve; a multiplayer client asks the host, which settles
  // it for the client's side.
  autoResolve(side = this.me, peer = null) {
    const g = this.game;
    if (g.over || this.world.planetary?.surface || !battlefrontResolveAllowed(g)) return false;
    if (this.netClient) {
      g.shooterNet?.session?.send(0, { k: 'sh-ar' });
      return true;
    }
    const done = g.setup.campaign ? g.autoResolveNow(side) : resolveLandSkirmish(this, side);
    if (done) return true;
    const why = refusalText(g.landRetreat, side);
    if (peer === null) this.announce(why, 'bad');
    else g.shooterNet?.session?.send(peer, { k: 'sh-why', t: why });
    return false;
  }

  remoteExit(peer) {
    const w = this.world,
      u = this.remotes.get(peer),
      R = u?.remote;
    if (!R) return;
    if (R.ride) {
      const q = R.ride;
      for (const m of q.members) {
        m.remote = null;
        if (m.flies && m.netRoll !== undefined) {
          m.netRoll = m.netTilt = undefined;
          m.holder.rotation.x = m.holder.rotation.y = 0;
        }
      }
      R.ride = null;
      if (!u.dead && u.inside) this.eject(u, q, false);
    }
    if (R.gun) {
      const q = R.gun;
      R.gun = null;
      if (q.crew && q.crew.gunner === u) q.crew.gunner = null;
      if (!u.dead && u.inside) this.eject(u, q, false);
      u.squad.noAI = true;
    }
    if (R.post) {
      const h = R.post;
      R.post = null;
      if (!u.dead && u.inside === h) {
        if (h.dead) {
          u.inside = undefined;
          this.eject(u, { members: [h] }, true);
          h.holds = (h.holds || []).filter(q => q !== u.squad);
        } else ungarrison(w, h, null, null, u.squad);
        u.holder.visible = true;
      }
      u.squad.noAI = true;
    }
  }

  remoteUnit(peer, id) {
    const u = this.remotes.get(peer);
    if (!u || u.dead || !u.remote) return null;
    if (!id) return u.inside && !u.remote.post ? null : u;
    const v = this.game.shooterNet?.byId.get(id);
    if (!v || v.dead) return null;
    if (v.remote && v.remote.peer === peer && v.remote.car) return v;
    return u.remote.gun && v.squad === u.remote.gun && u.remote.gun.crew?.gunner === u ? v : null;
  }

  remoteAbility(peer, m) {
    const w = this.world,
      u = this.remotes.get(peer);
    if (!u || u.dead || !u.remote) return;
    const sq = u.remote.ride || u.squad;
    if (!sq) return;
    const list = sq.abilities.filter(a => !/^(SELL|SPREAD_OUT)$/.test(a.def.kind)),
      st = list[m.n | 0];
    if (!st) return;
    const def = st.def,
      hit = m.t ? this.game.shooterNet?.byId.get(m.t) : null;
    let tgt = null;
    if (def.aim === 'point') {
      if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
      tgt = { x: m.x, y: m.y, ...(hit && !hit.dead ? { unit: hit } : {}) };
    } else if (def.aim && def.aim !== 'none') {
      if (!hit || hit.dead) return;
      tgt = { unit: hit };
    }
    const why = w.useAbility(sq, def.kind, tgt);
    if (typeof why === 'string' && why) this.game.shooterNet?.session?.send(peer, { k: 'sh-why', t: why.slice(0, 80) });
  }

  peerCredit(u, from, shot) {
    const N = this.game.shooterNet,
      D = this.peerDealt.get(u);
    if (!N || u.side < 0) return;
    const killer = from?.remote && !this.world.ally(u.side, from.side) ? from.remote.peer : null,
      full = soldier(u) ? this.rewards.Soldier : this.rewards.Vehicle;
    if (killer !== null && from.remote.hero && !from.dead) from.health = Math.min(from.maxHealth, from.health + from.maxHealth * this.rules.hero.regain);
    if (killer !== null) N.credit(killer, { c: 'kill', pts: full, inf: soldier(u) ? 1 : 0, head: shot?.head ? 1 : 0, car: !soldier(u) && !u.structure ? 1 : 0 });
    if (!D || u.structure) return;
    for (const [peer, dealt] of D) {
      if (peer === killer || !(dealt > 0)) continue;
      const raw = (Math.min(1, dealt / Math.max(1, u.maxHealth)) * full) / SCORE.assistStep,
        pts = Math.max(SCORE.assistMin, Math.min(Math.round((full * SCORE.assistMax) / 100), Math.round(raw) * SCORE.assistStep));
      N.credit(peer, { c: 'assist', pts });
    }
  }

  netCredit(m) {
    const now = performance.now(),
      pts = Math.max(0, Math.min(MOST_POINTS, +m.pts || 0));
    if (m.c === 'kill') {
      this.killUntil = now + 900;
      this.sfx('kill');
      this.kills++;
      this.matchScore += pts;
      if (m.head) this.stats.heads++;
      if (m.car) this.stats.vehicles++;
        this.popup(`${m.head && m.inf ? ownText('HEADSHOT') : ownText('KILL')} +${pts}`, 'kill');
    } else if (m.c === 'assist') {
      this.assists++;
      this.matchScore += pts;
      this.popup(`${ownText('ASSIST')} +${pts}`, 'assist');
    }
  }

  remoteFire(peer, m) {
    const w = this.world,
      u = this.remotes.get(peer),
      N = this.game.shooterNet;
    if (!u || u.dead || !u.remote || !N) return;
    const R = u.remote,
      now = w.time,
      nade = m.w === -2,
      shooter = this.remoteUnit(peer, m.u | 0);
    if (!shooter) return;
    if (nade ? now < (R.nadeAt || 0) : now < (R.fireAt || 0)) return;
    const W = nade ? (shooter === u ? this.nadeWeapon() : null) : m.w === 0 ? shooter.weapon : shooter.guns?.[m.w - 1];
    if (!W || ![m.x, m.y, m.z].every(Number.isFinite)) return;
    if (nade) R.nadeAt = now + 0.8;
    else R.fireAt = now + REMOTE.fire;
    const tu = m.t ? N.byId.get(m.t) : null,
      t = tu && !tu.dead ? tu : (R.spot ||= { x: 0, y: 0, z: 0, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: true, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [], spot: true });
    if (t === R.spot) {
      t.x = m.x;
      t.y = m.y;
      t.z = m.z;
      const hu = m.h ? N.byId.get(m.h) : null;
      if (hu && !hu.dead && !hu.inside && w.enemy(shooter, hu) && Number.isFinite(m.hx) && Number.isFinite(m.hy)) {
        const dx = hu.x - m.hx,
          dy = hu.y - m.hy;
        if (dx * dx + dy * dy <= LAG.reach * LAG.reach) {
          t.x += dx;
          t.y += dy;
          t.z += Number.isFinite(m.hz) ? hu.z - m.hz : 0;
        }
      }
    }
    w.fire(shooter, t, W);
  }

  remoteState(peer, m) {
    const ride = this.remotes.get(peer)?.remote?.ride;
    if (ride && (ride.dead || !ride.members.length || ride.members.every(x => x.dead))) this.remoteExit(peer);
    const u = this.remoteUnit(peer, m.id | 0);
    if (!u) return;
    const n = [m.x, m.y, m.z, m.h];
    if (!n.every(Number.isFinite)) return;
    const R = u.remote,
      now = this.world.time;
    {
      const last = R.s.length ? R.s[R.s.length - 1] : u,
        since = R.heardAt === undefined ? 0 : Math.max(0, now - R.heardAt),
        most = REMOTE_MOVE.base + Math.max(REMOTE_MOVE.least, u.speed || 0) * REMOTE_MOVE.speed * (since + REMOTE_MOVE.slack),
        dx = m.x - last.x,
        dy = m.y - last.y,
        d = Math.hypot(dx, dy);
      R.heardAt = now;
      if (d > most) {
        m.x = last.x + (dx / d) * most;
        m.y = last.y + (dy / d) * most;
        const network = this.game.shooterNet;
        network?.battle?.correct(peer, network.ids.get(u), [m.x - n[0], m.y - n[1], 0]);
      }
    }
    let at = now;
    // stamped with the sender's clock: even spacing whatever the network did, and late or reordered samples dropped
    if (Number.isFinite(m.t)) {
      // (that clock runs in real time, the battle at its own speed)
      const pace = this.game.speed || 1,
        sent = m.t * pace,
        gap = now - sent;
      if (R.pace !== pace) {
        R.pace = pace;
        R.off = R.offAt = R.late = undefined;
        R.s.length = 0;
      }
      const since = R.offAt === undefined ? 0 : Math.max(0, now - R.offAt);
      R.off = R.off === undefined ? gap : Math.min(gap, R.off + since * REMOTE.drift);
      R.offAt = now;
      const fade = Math.max(0, 1 - since * REMOTE.forget),
        last = R.s.length ? R.s[R.s.length - 1].sent : undefined;
      R.late = Math.max(gap - R.off, (R.late || 0) * fade);
      R.spacing = Math.max(last !== undefined ? sent - last : 0, (R.spacing || 0) * fade);
      R.delay = Math.min(REMOTE.most, Math.max(REMOTE.delay, R.late + R.spacing + REMOTE.margin));
      at = sent + R.off;
      if (R.s.length && at <= R.s[R.s.length - 1].t) return;
    }
    R.s.push({ t: at, sent: Number.isFinite(m.t) ? m.t * (this.game.speed || 1) : undefined, x: m.x, y: m.y, z: m.z, h: m.h, r: Number.isFinite(m.r) ? m.r : 0, p: Number.isFinite(m.p) ? m.p : 0, kind: typeof m.a === 'string' ? m.a.slice(0, 40) : R.kind });
    if (R.s.length > REMOTE.keep) R.s.splice(0, R.s.length - REMOTE.keep);
  }

  remoteStep(u, dt) {
    const w = this.world,
      R = u.remote,
      S = R.s;
    u.path.length = 0;
    u.target = null;
    if (R.hero && !u.inside && dt > 0) {
      const loss = u.maxHealth * this.rules.hero.drain * dt;
      if (u.health > loss + 1) u.health -= loss;
      else {
        w.hurt(u, u.health + 1, null);
        return;
      }
    }
    if (u.inside && !R.car) {
      u.x = u.inside.x;
      u.y = u.inside.y;
      u.z = u.inside.z + (u.inside.aimZ || 0) * 0.5;
      return;
    }
    if (S.length) {
      const want = w.time - (R.delay || REMOTE.delay);
      if (R.play === undefined || Math.abs(want - R.play) > REMOTE.jump) R.play = want;
      else R.play += dt * Math.min(REMOTE.fast, Math.max(REMOTE.slow, 1 + (want - R.play) * 4));
      const c = R.play;
      let a = S[0],
        b = S[0];
      for (const s of S) {
        if (s.t <= c) a = s;
        b = s;
        if (s.t >= c) break;
      }
      let k = b.t > a.t ? Math.max(0, Math.min(1, (c - a.t) / (b.t - a.t))) : 1;
      // the next sample is late: go on along the last two for a moment rather than stand and then jump
      const late = S.length > 1 && c > b.t ? Math.min(c - b.t, REMOTE.ahead) : 0,
        P = late ? S[S.length - 2] : null;
      if (late && b.t > P.t) {
        a = P;
        k = 1 + late / (b.t - P.t);
      }
      const nx = a.x + (b.x - a.x) * k,
        ny = a.y + (b.y - a.y) * k;
      u.v = dt > 0 ? Math.hypot(nx - u.x, ny - u.y) / dt : 0;
      u.x = nx;
      u.y = ny;
      u.z = a.z + (b.z - a.z) * Math.min(k, 1);
      u.heading = a.h + wrap(b.h - a.h) * k;
      if (u.flies) {
        u.netRoll = (a.r || 0) + ((b.r || 0) - (a.r || 0)) * k;
        u.netTilt = (a.p || 0) + ((b.p || 0) - (a.p || 0)) * k;
      }
      const kind = k < 0.5 ? a.kind : b.kind;
      if (kind) {
        R.kind = kind;
        R.shownKind = w.followAnim(u, kind, R.shownKind);
      }
    }
    u.holder.position.set(u.x, u.y, u.z);
    if (u.flies && u.netRoll !== undefined) u.holder.rotation.set(u.netTilt, u.netRoll, u.heading + Math.PI / 2, 'ZYX');
    else u.holder.rotation.z = u.heading + Math.PI / 2;
    w.show(u, dt);
  }

  // Limits, heroes and roles, as the mode sets them (forcerules.js).
  get rules() {
    return this.world.forceRules || NO_RULES;
  }

  // How it plays for the people in it, what earns points and what they may take over (controlrules.js).
  get control() {
    return controlRulesOf(this.world).values;
  }

  get rewards() {
    return controlRulesOf(this.world).points;
  }

  mayTake(seat) {
    return controlRulesOf(this.world).allows(seat);
  }

  // What its script says on the HUD and the deploy screen (controlscreens.js).
  get screens() {
    return this.world.controlScreens || NO_SCREENS;
  }

  // Hides the parts of the HUD the script turned off.
  showParts() {
    const { screens } = this;
    if (this.screensDrawn === screens.version) return;
    this.screensDrawn = screens.version;
    const parts = {
      Reinforcements: [this.ticketEl, this.credit],
      Status: [this.bars],
      Weapon: [this.wpn],
      Abilities: [this.abil],
      Radar: [this.radar],
      Compass: [this.compass],
      Kill_Feed: [this.feedEl],
      Target: [this.tgtEl],
      Controls: [this.controlsTip],
      Announcements: [this.annEl]
    };
    for (const [part, nodes] of Object.entries(parts)) for (const node of nodes) node?.classList.toggle('sh-part-off', !screens.shows(part));
    this.listKey = '';
    this.tipAt = 0;
  }

  // The score at which the player can take the next hero.
  get heroAt() {
    return this.heroFrom + this.rules.hero.points;
  }

  heroUnlocked() {
    return this.matchScore >= this.heroAt;
  }

  sayHeroUnlocked() {
    if (this.heroSaid || !this.rules.hero.points || !this.heroUnlocked()) return;
    this.heroSaid = true;
    const text = this.screens.label('Hero_Unlocked');
    if (text) this.announce(text, 'good');
  }

  spendHeroUnlock() {
    this.heroFrom = this.matchScore;
    this.heroSaid = false;
  }

  tipText() {
    return this.screens.tip(this.tipN, this.rules.hero.points);
  }

  heroUsed() {
    this.spendHeroUnlock();
    this.role = 'hero';
  }

  respawnView() {
    if (this.ov?.on && !this.ov.wantDeploy) this.ov.enterCommand();
    else this.openDeploy();
  }

  untwist() {
    const T = this.twist;
    this.rig?.dispose();
    this.rig = null;
    this.rigLive = false;
    if (T.head) T.head.scale.setScalar(1);
    if (this.body && this.body.inst) {
      this.body.inst.skinMask = null;
      this.body.inst.skinPin = null;
      for (const o of T.rigid || []) o.visible = true;
      this.body.inst.syncFromBones();
    }
    T.mask = null;
    T.rigid = [];
    T.bone = T.head = null;
    T.arms = [];
    T.loose = [];
    T.live = [];
  }

  possess(q, u, hero) {
    const landed = !!this.waves?.inRoom() || this.landingIn;
    this.landingIn = false;
    this.waves?.endRoom();
    q.noAI = true;
    q.selectable = false;
    q.foe = null;
    u.path.length = 0;
    u.target = null;
    this.P.h = this.P.vz = 0;
    this.game.keys?.clear?.();
    this.lastHitBy = null;
    this.P.yaw = this.yaw = u.heading;
    this.pitch = -0.05;
    u.pilot = this.P;
    settlePose(u.inst);
    this.body = u;
    this.spread = SPREAD.still;
    this.bloom = 0;
    this.hurtMarks.length = 0;
    this.setupGun(u);
    this.nades = this.role === 'trooper' && this.nadeWeapon() ? this.control.Grenades : 0;
    this.nadeAt = 0;
    this.lockT = null;
    this.lockK = 0;
    this.reticle();
    this.smoothZ = null;
    this.dip = 0;
    this.kickDebt = 0;
    this.pain = 0;
    this.state = 'alive';
    _box.setFromObject(u.holder);
    const h = Math.max(6, Math.min(40, _box.max.z - _box.min.z || u.aimZ * 1.6 || 10));
    this.eye = h * 0.9;
    this.camBack = h * 2.6;
    this.big = !soldier(u) && !u.foot ? { top: Math.max(4, _box.max.z - u.z), len: Math.max(4, Math.hypot(_box.max.x - _box.min.x, _box.max.y - _box.min.y) * 0.5), z: null } : null;
    const T = this.twist;
    T.bone = u.inst?.bone('B_CHEST') || u.inst?.bone('B_SPINE') || u.inst?.bone('B_TORSO') || null;
    T.head = u.inst?.bone('B_HEAD') || null;
    T.arms = [
      ['B_CLAV_R', 'B_BICEP_R', 'B_UPPERARM_R'],
      ['B_CLAV_L', 'B_BICEP_L', 'B_UPPERARM_L']
    ]
      .map(names => names.map(n => u.inst?.bone(n)).find(Boolean))
      .filter(Boolean);
    T.live = [];
    T.muzzle = u.inst?.bones?.find(x => /^MUZZLE/i.test(x.name)) || null;
    {
      const keep = new Set(),
        bones = u.inst?.bones || [],
        all = new Set(bones);
      T.gunRoot = null;
      if (T.muzzle && T.bone) {
        const under = new Set();
        T.bone.traverse(o => under.add(o));
        if (!under.has(T.muzzle)) {
          const above = new Set();
          for (let a = T.bone.parent; a; a = a.parent) above.add(a);
          let g = T.muzzle;
          while (g.parent && all.has(g.parent) && !above.has(g.parent)) g = g.parent;
          T.gunRoot = g;
        }
      }
      const armParts = ['CLAV', 'BICEP', 'FARM', 'HAND'].flatMap(part => ['R', 'L'].map(side => u.inst?.bone(`B_${part}_${side}`))).filter(Boolean),
        fingers = T.arms.length ? bones.filter(bone => /FINGER|THUMB/i.test(bone.name)) : [],
        chestTree = new Set();
      T.bone?.traverse(o => chestTree.add(o));
      T.loose = T.bone ? [...armParts, ...fingers].filter(bone => !chestTree.has(bone) && !armParts.includes(bone.parent) && !fingers.includes(bone.parent)) : [];
      for (const root of [...T.arms, ...armParts, ...fingers, ...(T.gunRoot ? [T.gunRoot] : [])]) root.traverse(o => all.has(o) && keep.add(o));
      T.mask = keep.size ? new Set(bones.filter(x => !keep.has(x))) : null;
      // (with a VR headset only the weapon and the hand that holds it: the player's own arms are elsewhere)
      T.handMask = T.mask && new Set([...T.mask, ...bones.filter(bone => /CLAV|BICEP|UPPERARM|FARM|_L$/i.test(bone.name))]);
      T.hand = bones.find(bone => /HAND_R$/i.test(bone.name));
      T.rigid = [];
      if (T.mask) for (const bn of T.mask) for (const c of bn.children) if (!all.has(c) && c.visible) T.rigid.push(c);
    }
    T.fixYaw = T.fixPitch = 0;
    this.rig?.dispose();
    this.rig = null;
    this.rigFor = null;
    this.rigLive = false;
    this.rigM = null;
    T.calib = null;
    T.heads = null;
    T.headNow = 0;
    this.fpZ = undefined;
    T.anchor = null;
    T.barrel = null;
    T.gunRel = null;
    this.panel.style.display = 'none';
    this.hud.style.display = 'block';
    this.ov?.possessed(u, landed);
    this.lock();
    if (!this.link?.inSpace) this.hints();
  }

  // The foe under the crosshair, shown at the top of the screen with its name and health, as in the classic
  // Battlefront games.
  targetHud(off = false) {
    const b = this.body,
      w = this.world,
      h = this.aimHit,
      now = performance.now();
    if (!off && b && !b.dead && h && !h.dead && h.side >= 0 && !h.squad?.native && (w.enemy(b, h) ? !h.cloaked : w.ally(b.side, h.side))) {
      this.tgtU = h;
      this.tgtUntil = now + TARGET_HUD.linger;
    }
    const u = this.tgtU;
    if (off || !u || u.dead || u.gone || now > this.tgtUntil) {
      this.tgtU = null;
      if (this.tgtEl.style.display !== 'none') {
        this.tgtEl.style.display = 'none';
        this.hud.classList.remove('sh-tgt-on');
      }
      return;
    }
    if (this.tgtEl.style.display !== 'block') {
      this.tgtEl.style.display = 'block';
      this.hud.classList.add('sh-tgt-on');
    }
    const friend = !!b && !w.enemy(b, u);
    this.tgtEl.classList.toggle('ally', friend);
    const name = this.nameFor(u);
    if (this.tgtN.textContent !== name) this.tgtN.textContent = name;
    const hp = u.maxHealth > 0 ? Math.max(0, Math.min(1, u.health / u.maxHealth)) : 0;
    this.tgtHp.style.width = `${(hp * 100).toFixed(1)}%`;
    this.tgtHp.style.background = friend ? PAL.friend : PAL.enemy;
    const sh = u.maxShield > 0;
    this.tgtShRow.style.display = sh ? 'block' : 'none';
    if (sh) this.tgtSh.style.width = `${(Math.max(0, Math.min(1, (u.shield || 0) / u.maxShield)) * 100).toFixed(1)}%`;
  }

  died() {
    this.targetHud(true);
    const fell = this.body;
    if (fell) this.fellAt = { x: fell.x, y: fell.y, z: fell.z + this.eye * 0.5 };
    const k = this.lastHitBy;
    this.killer = k && this.world.time - (this.lastHitAt || -99) < 4 && k.x !== undefined ? k : null;
    this.killerName = this.killer ? this.nameOf(this.killer.type) : this.airBy && this.world.time - this.airBy.t < 4 ? this.airBy.name : '';
    this.deathCam = null;
    this.leave(true);
    this.untwist();
    const w = this.world;
    this.deaths++;
    this.state = 'dead';
    this.deadAt = w.time;
    this.readyAt = w.time + this.respawnDelay;
    if (this.body) this.body.pilot = undefined;
    this.body = null;
    this.fire = this.zoom = false;
    // Dying drops the scope: the death camera and the respawn shuttle use the normal view.
    this.scopeIn = false;
    this.scopeEl.style.display = 'none';
    this.fovNow = this.cfg.fov;
    if (this.game.camera) this.setFov(this.game.camera, this.cfg.fov, 1);
    this.crouched = false;
    this.hud.style.display = 'none';
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (this.killerName) this.banner(ownText('Killed by {killerName}', { killerName: this.killerName }));
    this.game.keys?.clear?.();
  }

  // Gone from the field without dying (the Orbital Battlefront's climb out to the space battle): the craft the
  // player flies and the pilot in it leave the battle, and the deploy screen is where the player comes back to.
  departed() {
    const b = this.body,
      q = this.rideQ;
    this.targetHud(true);
    this.leave(false);
    this.untwist();
    if (b) {
      b.pilot = undefined;
      if (b.squad) this.discard(b.squad);
    }
    if (q) this.discard(q);
    this.state = 'deploy';
    this.body = null;
    this.fire = this.zoom = false;
    this.scopeIn = false;
    this.scopeEl.style.display = 'none';
    this.fovNow = this.cfg.fov;
    if (this.game.camera) this.setFov(this.game.camera, this.cfg.fov, 1);
    this.crouched = false;
    this.game.keys?.clear?.();
  }

  banner(text) {
    let e = this.bannerEl;
    if (!e) {
      e = this.bannerEl = document.createElement('div');
      e.className = 'sh-banner';
      document.body.appendChild(e);
    }
    e.textContent = text;
    e.classList.remove('show');
    void e.offsetWidth;
    e.classList.add('show');
  }

  intro(cam) {
    const now = performance.now();
    if (!this.introAt && (activeLoadScreen() || this.world.time < 0.3)) return true;
    if (!this.introAt) {
      this.introAt = now;
      this.introUntil = now + INTRO.ms;
      const name = (db.t(this.game.map?.textId) || this.game.map?.planet || ownText('Battle')).replace(/^.*?[-\u2013:]\s*/, '');
      this.introEl.innerHTML = `<div class="sh-intro-t"></div><div class="sh-intro-s"></div><div class="sh-intro-c"></div><div class="sh-intro-k">${ownText('Press any key to skip')}</div>`;
      this.introEl.querySelector('.sh-intro-t').textContent = name;
      this.introEl.querySelector('.sh-intro-s').textContent = this.screens.label('Objective');
      this.introEl.style.display = 'flex';
      this.panel.style.display = 'none';
    }
    if (now >= this.introUntil) {
      if (this.introEl.style.display !== 'none') this.introEl.style.display = 'none';
      return false;
    }
    const w = this.world,
      side = (w.n - 1) * 20,
      k = (now - this.introAt) / INTRO.ms,
      home = this.home(this.me) || { x: side / 2, y: side / 2 },
      cx = side / 2,
      cy = side / 2,
      a0 = Math.atan2(home.y - cy, home.x - cx),
      a = a0 + k * 0.9,
      r = side * (0.42 - 0.12 * k),
      x = cx + Math.cos(a) * r,
      y = cy + Math.sin(a) * r,
      z = heightAt(w.terrain, x, y) + 520 - 220 * k;
    cam.position.set(x, y, Math.max(z, heightAt(w.terrain, x, y) + 60));
    cam.up.set(0, 0, 1);
    cam.lookAt(cx, cy, heightAt(w.terrain, cx, cy));
    this.setFov(cam, 55, 5);
    const left = Math.ceil((this.introUntil - now) / 1000),
      c = this.introEl.querySelector('.sh-intro-c'),
      t = ownText('Deploying in {left}', { left });
    if (c && c.textContent !== t) c.textContent = t;
    return true;
  }

  killCam(cam, real) {
    const at = this.fellAt,
      k = this.killer,
      w = this.world,
      t = Math.min(1, (w.time - this.deadAt) / 0.8),
      ease = t * t * (3 - 2 * t);
    const D = (this.deathCam ||= { from: this.lastCam.p.clone(), q: this.lastCam.q.clone(), fov: cam.fov || FOV });
    if (!at) {
      cam.position.copy(D.from);
      cam.quaternion.copy(D.q);
      return;
    }
    const tx = k ? k.x : at.x + Math.cos(this.yaw) * 50,
      ty = k ? k.y : at.y + Math.sin(this.yaw) * 50,
      tz = k ? k.z + (soldier(k) ? this.heightOf(k) * 0.6 : Math.max(k.aimZ || 0, (k.hitRadius || 8) * 0.5)) : at.z;
    const dx = tx - at.x,
      dy = ty - at.y,
      dl = Math.hypot(dx, dy) || 1;
    const clearance = this.lastCam.clearance || 22;
    const ex = at.x - (dx / dl) * clearance,
      ey = at.y - (dy / dl) * clearance,
      ez = Math.max(heightAt(w.terrain, ex, ey) + 6, at.z + Math.max(16, clearance * 0.7));
    cam.position.set(D.from.x + (ex - D.from.x) * ease, D.from.y + (ey - D.from.y) * ease, D.from.z + (ez - D.from.z) * ease);
    cam.up.set(0, 0, 1);
    cam.lookAt(tx, ty, tz);
    _q2.copy(cam.quaternion);
    cam.quaternion.copy(D.q).slerp(_q2, ease);
    const d = Math.hypot(tx - cam.position.x, ty - cam.position.y, tz - cam.position.z),
      size = k ? Math.max(12, (k.hitRadius || 6) * 3) : 40,
      want = Math.max(22, Math.min(FOV, ((2 * Math.atan(size / Math.max(1, d))) * 180) / Math.PI));
    this.setFov(cam, Math.round((D.fov + (want - D.fov) * ease) * 10) / 10, 1);
  }

  shotBoost(s) {
    return this.seatOf() && s && s.w !== this.body?.weapon ? SHOT_GAIN.ride : SHOT_GAIN.foot;
  }

  recoil(from, s) {
    if (from !== this.body || this.melee) return;
    if (s && s.w === this.nadeW) return;
    if (s && this.role === 'scout' && this.zoom) this.scopedShots.add(s);
    this.twist.kick = Math.min(0.3, this.twist.kick + RECOIL);
    const g = this.gun,
      w = this.world;
    g.lastShot = w.time;
    if (g.kind === 'heat') {
      g.heat = Math.min(1, g.heat + g.per);
      if (g.heat >= 1 && !g.hot) {
        g.hot = true;
        this.sfx('vent');
      }
    } else {
      g.ammo = Math.max(0, g.ammo - 1);
      if (!g.ammo) this.reload();
    }
    const k = g.kick * (this.zoom ? 0.6 : 1) * (this.P.crouch ? 0.7 : 1);
    this.rig?.kick(k);
    this.pitch = Math.min(1.35, this.pitch + k);
    this.kickDebt += k;
    this.yaw = wrap(this.yaw + (Math.random() - 0.5) * k * KICK.yaw);
  }

  setupGun(u) {
    const g = this.gun,
      wp = u.weapon,
      P = wp && wp.proj,
      cat = P ? categoryOf(P) : CAT.DEFAULT;
    g.heat = 0;
    g.hot = false;
    g.lastShot = -9;
    g.refillAt = 0;
    g.reloadAt = 0;
    g.swapAt = 0;
    this.rigM = null;
    g.name = this.nameOf(u.type);
    if (cat === CAT.ROCKET || cat === CAT.MPTL_ROCKET || cat === CAT.MISSILE || cat === CAT.GRENADE) {
      g.kind = 'ammo';
      g.max = g.ammo = cat === CAT.GRENADE ? GRENADE_ROUNDS : this.control.Rockets;
      g.kick = KICK.ammo;
    } else {
      g.kind = 'heat';
      this.rapid(u);
      const rate = wp ? Math.max(1, wp.pulses || 1) / Math.max(0.05, (wp.recharge || 1) * this.world.fireDelay(u)) : 4;
      g.per = 1 / Math.max(HEAT.minShots, Math.round(rate * this.control.Fire_Time));
      if (this.role === 'heavy') g.per *= HEAVY.heat;
      g.kick = KICK.heat;
    }
  }

  // Every regular rifleman reaches as far as the longest-ranged basic trooper of any side, so no faction opens
  // every firefight first; snipers and melee troopers (well outside that range) keep their own.
  evenRange(u) {
    if (!u || !u.foot || !u.weapon || u.evenRange || this.footTaken(u) === 1) return;
    u.evenRange = true;
    const P = u.weapon.proj,
      cat = P ? categoryOf(P) : CAT.DEFAULT;
    if (cat === CAT.ROCKET || cat === CAT.MPTL_ROCKET || cat === CAT.MISSILE || cat === CAT.GRENADE) return;
    if (this.footRange === undefined) {
      this.footRange = 0;
      for (let side = 0; side < this.game.factions.length; side++) {
        const feet = this.classes(side).filter(c => c.foot && !c.hero && c.unit);
        if (!feet.length) continue;
        const min = Math.min(...feet.map(c => c.cost || 0));
        for (const c of feet) if ((c.cost || 0) <= Math.max(min * BASIC_PRICE, min + 10)) this.footRange = Math.max(this.footRange, c.unit.num('Targeting_Max_Attack_Distance', 0));
      }
    }
    const R = this.footRange,
      base = u.baseRange || 0;
    if (!(R > 0) || base >= R || base < R * 0.75) return;
    if (u.weapon.reach === base) u.weapon.reach = R;
    u.range = R;
  }

  rapid(u) {
    this.evenRange(u);
    const w = this.world;
    if (!u || !u.weapon || !u.foot || u.rapid || this.meleeOf(u)) return;
    const P = u.weapon.proj,
      cat = P ? categoryOf(P) : CAT.DEFAULT;
    if (cat === CAT.ROCKET || cat === CAT.MPTL_ROCKET || cat === CAT.MISSILE || cat === CAT.GRENADE) return;
    u.rapid = true;
    w.addCombatMod(u, MOD.FIRE_RATE, MOD_KEY + 7, 'shooter-rapid', RAPID.rate - 1);
    w.addCombatMod(u, MOD.DAMAGE, MOD_KEY + 7, 'shooter-rapid', RAPID.damage - 1);
  }

  canFire() {
    const g = this.gun;
    if (this.P.dash?.roll) return false;
    return g.kind === 'heat' ? !g.hot && !g.swapAt : g.ammo > 0 && !g.reloadAt;
  }

  reload() {
    const g = this.gun;
    if (g.kind === 'heat') {
      if (g.hot || g.swapAt || g.heat < CELL_SWAP.min || this.melee) return;
      g.swapAt = this.world.time + CELL_SWAP.time;
      this.sfx('reload');
      return;
    }
    if (g.kind !== 'ammo' || g.reloadAt || g.ammo >= g.max || this.melee) return;
    g.reloadAt = this.world.time + this.control.Rocket_Reload;
    g.refillAt = 0;
    this.sfx('reload');
  }

  denied() {
    const now = performance.now();
    if (now < (this.deniedAt || 0)) return;
    this.deniedAt = now + 450;
    this.sfx('empty');
  }

  coolGun(dt) {
    const g = this.gun,
      w = this.world;
    if (g.kind === 'heat') {
      if (g.swapAt && w.time >= g.swapAt) {
        g.swapAt = 0;
        g.heat = 0;
        g.hot = false;
        this.sfx('loaded');
      }
      if (w.time - g.lastShot > HEAT.delay) g.heat = Math.max(0, g.heat - this.control.Cooling * dt * (g.hot ? 0.8 : 1));
      if (g.hot && g.heat <= HEAT.unlock) g.hot = false;
    } else if (g.reloadAt) {
      if (w.time >= g.reloadAt) {
        g.reloadAt = 0;
        g.ammo = g.max;
        this.sfx('loaded');
      }
    } else if (g.ammo < g.max && this.body && this.inHealZone(this.body)) {
      if (w.time >= g.refillAt) {
        if (g.refillAt > 0) g.ammo++;
        g.refillAt = w.time + this.control.Rocket_Refill;
      }
    } else g.refillAt = 0;
    if (this.role === 'trooper' && this.nadeW && this.nades < this.control.Grenades && this.body && this.inHealZone(this.body)) {
      if (w.time >= this.nadeAt) {
        if (this.nadeAt > 0) this.nades++;
        this.nadeAt = w.time + this.control.Grenade_Refill;
      }
    } else this.nadeAt = 0;
    const b = this.body;
    if (this.role === 'hero' && this.state === 'alive' && b && !b.dead && !b.inside) {
      const loss = b.maxHealth * this.rules.hero.drain * dt;
      if (b.health > loss + 1) b.health -= loss;
      else w.hurt(b, b.health + 1, null);
    }
    this.sayHeroUnlocked();
  }

  // The map's STEEP marks cover whole hillsides the player walks up. Bots and vehicles may cross them too where
  // the slope is within what a vehicle (WALK.drive: plain ground) or a soldier (WALK.slope: infantry-only ground)
  // can climb; the real cliffs stay STEEP.
  easySlopes() {
    const w = this.world,
      T = w.terrain,
      n = w.n,
      K = [w.kind, w.baseKind].filter(Boolean);
    let changed = 0;
    for (let i = 0; i < n * n; i++) {
      if (!(w.kind[i] & TERRAIN.STEEP)) continue;
      const x = (i % n) * 20,
        y = ((i / n) | 0) * 20;
      let s = 0;
      for (const [dx, dy] of [[10, 0], [0, 10], [7, 7], [7, -7]]) s = Math.max(s, Math.abs(heightAt(T, x + dx, y + dy) - heightAt(T, x - dx, y - dy)) / 20);
      if (s > WALK.slope) continue;
      for (const k of K) if (k[i] & TERRAIN.STEEP) k[i] = (k[i] & ~TERRAIN.STEEP) | (s <= WALK.drive ? 0 : TERRAIN.INFANTRYONLY) || TERRAIN.CLEAR;
      changed++;
    }
    if (changed) w.groundChanged();
    return changed;
  }

  driveOk(u, x, y) {
    const w = this.world,
      ix = Math.round(x / 20),
      iy = Math.round(y / 20);
    if (ix < 0 || iy < 0 || ix >= w.n || iy >= w.n) return false;
    const k = iy * w.n + ix;
    if (!w.open[k] || w.kind[k] & ~(TERRAIN.CLEAR | TERRAIN.STEEP | TERRAIN.SHIELD)) return false;
    const T = w.terrain,
      h = heightAt(T, x, y),
      wet = T.water;
    if (wet && wet.on && wet.level !== undefined && h < wet.level - WALK.wet) return false;
    const s = Math.max(Math.abs(heightAt(T, x + 10, y) - heightAt(T, x - 10, y)), Math.abs(heightAt(T, x, y + 10) - heightAt(T, x, y - 10))) / 20;
    return s <= WALK.drive;
  }

  walkable(x, y, need) {
    const w = this.world;
    if (w.isOpen(x, y, need)) return true;
    const ix = Math.round(x / 20),
      iy = Math.round(y / 20);
    if (ix < 0 || iy < 0 || ix >= w.n || iy >= w.n || !w.open[iy * w.n + ix]) return false;
    const T = w.terrain,
      h = heightAt(T, x, y),
      wet = T.water;
    if (wet && wet.level !== undefined && h < wet.level - WALK.wet) return false;
    const s = Math.max(Math.abs(heightAt(T, x + 10, y) - heightAt(T, x - 10, y)), Math.abs(heightAt(T, x, y + 10) - heightAt(T, x, y - 10))) / 20;
    return s <= WALK.slope;
  }

  throwPitch() {
    const k = (this.world.time - this.throwAt) / THROW.time;
    if (k < 0 || k > 1) return 0;
    if (k < THROW.peak) {
      const a = k / THROW.peak;
      return THROW.up * a * a * (3 - 2 * a);
    }
    const b = (k - THROW.peak) / (1 - THROW.peak);
    return b < 0.5 ? THROW.up + (THROW.down - THROW.up) * (b / 0.5) : THROW.down * (1 - (b - 0.5) / 0.5);
  }

  roleOf(c, cls) {
    if (c.hero || c.heroSpawn) return 'hero';
    if (c.vehicle) return 'trooper';
    const known = this.roles.get(c.unit) || this.rules.roles.get(c.unit.name);
    if (known) return known;
    const launcher = this.hasLauncher(c.unit),
      modes = this.game.scripts?.host?.modes;
    if (!modes) return launcher ? 'rocket' : 'trooper';
    const soldiers = cls.filter(x => x.foot && !x.hero && !x.heroSpawn && !x.vehicle);
    // the card may come from an earlier list than the one it is compared with
    let place = soldiers.findIndex(x => x.unit === c.unit);
    if (place < 0) place = soldiers.push(c) - 1;
    const described = soldiers.map(x => {
        const stats = this.statsOf(x);
        return { Type: x.unit, Health: stats.health, Firepower: stats.fire, Range: stats.range, Launcher: this.hasLauncher(x.unit) };
      }),
      chosen = String(modes.chooseRole(described[place], described)).toLowerCase(),
      role = SOLDIER_ROLES.has(chosen) ? chosen : launcher ? 'rocket' : 'trooper';
    this.roles.set(c.unit, role);
    return role;
  }

  hasLauncher(type) {
    const projectile = db.type((type.str('Projectile_Types').split(',')[0] || '').trim()),
      category = projectile ? categoryOf(projectile) : -1;
    return category === CAT.ROCKET || category === CAT.MPTL_ROCKET || category === CAT.MISSILE;
  }

  // Limits, heroes and the roles of every soldier the sides can send, for pages that run no scripts.
  netRules() {
    this.game.factions.forEach((faction, side) => {
      const classes = this.options[side] || (this.rolesRead.has(side) ? [] : this.classes(side));
      this.rolesRead.add(side);
      for (const c of classes) if (c.foot && !c.hero && !c.dummy) this.roleOf(c, classes);
    });
    return this.rules.netRows(this.roles);
  }

  heroCards() {
    const w = this.world,
      side = this.me,
      faction = this.game.factions[side],
      out = new Map();
    for (const u of w.units) {
      if (u.dead || !u.structure || !w.ally(u.side, side)) continue;
      for (const t of buildsFor(u.type, faction, w.campaign)) {
        if (out.has(t.name) || !this.heroCompany(t) || missingFor(w, side, t).length) continue;
        const lead = this.heroLead(t, side);
        if (!lead || !this.rules.allows(side, t, lead.unit)) continue;
        if (w.units.some(x => !x.dead && !x.gone && x.type === lead.unit && w.ally(x.side, side))) continue;
        // a hero the player cannot play (unarmed, or armed only with a walker's turret) can still be sent in as AI
        out.set(t.name, { company: t, unit: lead.unit, dummy: lead.dummy, whole: lead.whole, cost: 0, heroSpawn: true, aiOnly: !this.playableHero(lead.unit) });
      }
    }
    return [...out.values()];
  }

  // Galactic heroes still waiting in the reinforcement pool. The respawn pools leave hero companies out, so
  // without these cards a hero brought from the galaxy map would never reach the battle.
  reserveHeroCards() {
    const w = this.world,
      waiting = this.conquest?.ready && !this.netClient ? w.ready[this.me] : null,
      out = new Map();
    for (const company of waiting || []) {
      if (out.has(company.name) || !(isHeroCompany(company) || this.isHeroType(company))) continue;
      const lead = this.heroLead(company, this.me);
      if (!lead) continue;
      out.set(company.name, { company, unit: lead.unit, cost: 0, heroSpawn: true, reserve: true, aiOnly: !this.playableHero(lead.unit) });
    }
    return [...out.values()];
  }

  isHeroType(t) {
    return inCategory(t, 'HERO') || inCategory(t, 'LANDHERO') || t.bool('Is_Named_Hero');
  }

  // A company that brings a hero: by its tag or category, or by a named hero among its units (a mod hero such as a
  // general in his walker can be a plain company of a named-hero vehicle).
  heroCompany(t) {
    return isHeroCompany(t) || t.list('Company_Units').some(name => {
      const unit = db.type(name);
      return !!unit && this.isHeroType(unit);
    });
  }

  // A hero the player can play: armed, and on foot or in a vehicle the player drives.
  // A walker that moves as infantry but turns a turret (an AT-PT style hero) fires only from that turret.
  playableHero(t) {
    if (!walksFoot(t)) return drivable(t) && armed(t);
    return armed(t, true) && !(t.str('Turret_Bone_Name').trim() && !inCategory(t, 'INFANTRY'));
  }

  // The hero a hero company brings: the hero among its units, or its first. A hero that fights in a body of its own on
  // land (Unique_Ground_Unit, a general in his walker) gives that body, and the whole company is spawned so the hero
  // rides in it. A company spawner (a script makes the company) gives the hero it was seen to make; until then it is
  // studied in the background and gives none.
  heroLead(company, side) {
    const leaves = company.has('Company_Units') ? this.leafTypes(company) : [company],
      first = leaves.find(k => this.isHeroType(k)) || leaves[0],
      body = first && db.type(first.str('Unique_Ground_Unit').trim());
    if (body) return { unit: body, dummy: null, whole: true };
    if (!first || !this.isDummy(first)) return first ? { unit: first, dummy: null, whole: false } : null;
    const made = this.realTypes(first);
    if (!made) {
      this.study(first, side);
      return null;
    }
    return { unit: made.find(k => this.isHeroType(k)) || this.realOf(first), dummy: first, whole: false };
  }

  // Puts the player in the driver's seat of a hero vehicle: a crew soldier boards it and the player drives.
  async rideHero(q) {
    const v = q.members[0];
    if (!v || v.dead || q.crew?.in) return false;
    if (!q.crew) {
      q.crew = { in: null, claim: null, at: 0, gunner: null, gunClaim: null, gunAt: 0, guns: !!(v.guns && v.guns.length) };
      this.crewed.add(q);
      this.heroRides.add(q);
    }
    const foot = this.classes().find(x => !x.hero && !x.heroSpawn && !x.vehicle);
    this.spawning = true;
    const u = await this.rideBody(q, this.me, foot);
    this.spawning = false;
    if (!u || v.dead || q.crew?.in) {
      if (u) this.trimNow(u.squad);
      this.releaseHeroRide(q);
      return false;
    }
    this.heroUsed();
    this.possess(u.squad, u, true);
    this.drive(q);
    q.noAI = true;
    return true;
  }

  footRole(u) {
    const cls = this.classes(),
      c = cls.find(k => !k.vehicle && !k.hero && !k.heroSpawn && (k.unit === u.type || (k.units || []).includes(u.type)));
    return c ? this.roleOf(c, cls) : 'trooper';
  }

  // The player left a hero vehicle: the side AI drives it again.
  releaseHeroRide(q) {
    if (!this.heroRides.has(q)) return;
    this.heroRides.delete(q);
    this.crewed.delete(q);
    q.crew = undefined;
    q.noAI = false;
  }

  // The driver's seat of a friendly vehicle for the player: free, or a bot's, which then steps out and fights on foot
  // (with no soldier class to spawn, the player takes the bot itself).
  takeSeat(q, foot) {
    const bot = this.botCrew(q);
    if (q.crew.in && !bot) return false;
    if (bot && foot) this.eject(bot, q, false);
    return true;
  }

  // Campaign vehicles and heroes can land even with a full infantry roster.
  passesFieldCap(t) {
    return !!t && (isHeroCompany(t) || this.isHeroType(t) || (this.conquest && this.sizeOf(t) === 0));
  }

  heroSpawnPoint(p) {
    const w = this.world,
      a = simRandom() * Math.PI * 2;
    return w.nearestOpen(p.x + Math.cos(a) * 40, p.y + Math.sin(a) * 40) || { x: p.x, y: p.y };
  }

  landReserveHero(c, p, play) {
    const w = this.world,
      side = this.me,
      waiting = w.ready[side],
      at = waiting ? waiting.indexOf(c.company) : -1;
    if (at < 0 || !p || (play && c.aiOnly)) return;
    const o = this.heroSpawnPoint(p),
      refused = w.cantReinforce(side, c.company.name, o.x, o.y);
    if (refused) {
      this.flash(refused);
      return;
    }
    waiting.splice(at, 1);
    this.heroLanding = play ? { unit: c.unit, until: w.time + HERO.landingWait } : null;
    w.reinforce(side, c.company.name, o.x, o.y, Math.atan2(w.n * 10 - o.y, w.n * 10 - o.x));
    this.announce(ownText('{name} is landing', { name: this.cardName(c) }), 'good');
    this.refreshDeploy(true);
  }

  takeLandedHero() {
    const landing = this.heroLanding,
      w = this.world;
    if (!landing) return;
    if (this.state === 'alive' || w.time > landing.until) {
      this.heroLanding = null;
      return;
    }
    for (const q of w.squads) {
      if (q.side !== this.me || q.arriving) continue;
      const u = q.members.find(m => m && !m.dead && !m.inside && m.type === landing.unit);
      if (!u) continue;
      this.heroLanding = null;
      if (!walksFoot(u.type)) return void this.rideHero(q);
      this.role = 'hero';
      this.possess(q, u, true);
      return;
    }
  }

  async sendHeroAsAI() {
    const w = this.world,
      c = this.pick,
      p = this.from;
    if (!c || !c.heroSpawn || !p || this.netClient || this.spawning || !this.heroUnlocked()) return;
    if (c.reserve) return this.landReserveHero(c, p, false);
    const o = this.heroSpawnPoint(p);
    this.spawning = true;
    const q = await this.spawnClass(c, o, Math.atan2(w.n * 10 - o.y, w.n * 10 - o.x), this.me);
    this.spawning = false;
    if (!q || !q.members[0]) {
      this.flash(ownText('Could not deploy'));
      return;
    }
    this.spendHeroUnlock();
    this.announce(ownText('{name} joins the battle', { name: this.cardName(c) }), 'good');
    this.refreshDeploy(true);
  }

  rides() {
    const out = [];
    if (!this.mayTake('Vehicle')) return out;
    if (this.netClient) {
      const N = this.game.shooterNet;
      for (const id of N?.freeRides || []) {
        const v = N.byId.get(id),
          q = v && v.squad;
        if (!v || v.dead || !q || q === this.rideQ) continue;
        out.push({ company: q.type || v.type, unit: v.type, cost: 0, vehicle: q });
      }
      return out;
    }
    for (const q of this.crewed) {
      const v = q.members[0];
      if (this.world.planetary?.cutOff(this.me) && !this.botCrew(q)) continue;
      if (!v || v.dead || this.heroRides.has(q) || !this.world.ally(q.side, this.me) || (q.crew.in && !this.botCrew(q)) || q === this.rideQ || v.health < v.maxHealth * VEH.bail) continue;
      out.push({ company: q.type, unit: v.type, cost: 0, vehicle: q });
    }
    return out;
  }

  footless(side) {
    return !!this.conquest?.ready && !this.classes(side).some(k => !k.hero && !k.heroSpawn && !k.vehicle);
  }

  botCrew(q) {
    const u = q.crew?.in;
    return u && !u.dead && u !== this.body && !u.remote ? u : null;
  }

  async rideBody(q, side, foot) {
    const w = this.world,
      v = q.members[0],
      bot = foot ? null : this.botCrew(q);
    if (bot) {
      this.eject(bot, q, false);
      return bot;
    }
    if (!v || w.planetary?.cutOff(side)) return null;
    const a = v.heading + Math.PI / 2,
      o = w.nearestOpen(v.x + Math.cos(a) * (v.hitRadius + 12), v.y + Math.sin(a) * (v.hitRadius + 12)) || { x: v.x, y: v.y };
    // A company spawner is no body: it has no model and cannot be hit. Take a soldier its script makes.
    let t = foot ? foot.unit : null;
    if (t && this.isDummy(t)) {
      const real = this.realTypes(t);
      if (!real) return (await this.spawnClassRaw(foot, o, v.heading, side))?.members[0] || null;
      t = real[Math.floor(simRandom() * real.length)];
    }
    t ||= this.crewType(side);
    if (!t) return null;
    const sq = await w.spawn(t.name, o.x, o.y, v.heading, side);
    return (sq && sq.members[0]) || null;
  }

  cards() {
    const cards = { SOLDIER: this.classes(), VEHICLE: this.rides(), HERO: [...this.heroCards(), ...this.reserveHeroCards()] };
    return this.screens.sectionsOf(['Soldier', 'Vehicle', 'Hero']).flatMap(([section]) => cards[section]);
  }

  // whether the space battle is a start at all (offered from the first deploy screen on, waiting while it loads)
  // (in a galactic conquest only to a side with something up there: a defender whose orbit was lost has no station
  // to start from, see fronts.js)
  spaceOffered() {
    return orbitalPlayable(this.game) && !!this.link && !this.link.failed && this.link.fronts.canEnterSpace(this.me);
  }

  // Enemy anti-air over the landing zone a deploy from point p comes down at, when the drop comes down through
  // the space battle overhead (see orbitdrops.js): { guns, dps }, else null. Kept for half a second per point.
  dropCover(p) {
    const drops = this.waves.on() && this.waves.hostDrops();
    if (!drops || !p || p.squad || p.home) return null;
    const now = performance.now(),
      cache = (this.coverCache ||= new Map()),
      kept = cache.get(p);
    if (kept && now - kept.at < 500) return kept.cover;
    const zone = this.waves.near(this.waves.zones(this.me), p) || p,
      cover = drops.coverAt(this.me, zone.x, zone.y);
    if (cache.size > 64) cache.clear();
    cache.set(p, { at: now, cover });
    return cover;
  }

  spawnSpots() {
    const list = this.points(),
      w = this.world,
      now = w.time;
    let n = 0;
    for (const T of this.teams) {
      if (T.side !== this.me || n >= SQUAD_SPAWN.max) continue;
      const L = T.lead;
      if (!L || L.dead || L.inside) continue;
      const st = this.bots.get(L);
      if ((st && st.mode === 'fight' && now < st.until) || now - (L.lastHit ?? -99) < SQUAD_SPAWN.calm) continue;
      let s = this.squadSpots.get(T);
      if (!s)
        this.squadSpots.set(
          T,
          (s = {
            squad: T,
            n: 0,
            get x() {
              return T.lead.x;
            },
            get y() {
              return T.lead.y;
            }
          })
        );
      s.n = ++n;
      list.push(s);
    }
    return list;
  }

  nadeWeapon() {
    if (this.nadeW !== undefined) return this.nadeW;
    let P = null,
      any = null;
    for (const t of db.types.values()) {
      if (!t || !t.str || !/^GRENADE$/i.test(t.str('Projectile_Category')) || !(t.num('Projectile_Blast_Area_Range', 0) > 0)) continue;
      any ||= t;
      if (/thermal/i.test(t.str('Projectile_Ground_Detonation_Particle'))) {
        P = t;
        break;
      }
    }
    P ||= any;
    if (!P) return (this.nadeW = null);
    const reachOf = W => {
      const g = this.lobGravity(W);
      return g > 0 ? ((W.speed * W.speed) / g) * GRENADE.reach : 0;
    };
    const W = {
      proj: P,
      damage: 0,
      damageType: P.str('Damage_Type'),
      speed: P.num('Max_Speed', 10) * 30 * GRENADE.speed,
      pulses: 1,
      pulseDelay: 0,
      recharge: 1,
      cooldown: 0,
      left: 0,
      timer: 0,
      baseRange: 0,
      range: 0,
      spare: new Set(),
      inacc: [],
      muzzles: [],
      target: null,
      fixed: -1,
      blastR: Math.max(12, P.num('Projectile_Blast_Area_Range', 0)) * GRENADE.radius,
      blastD: Math.max(10, P.num('Projectile_Blast_Area_Damage', 0)) * GRENADE.damage
    };
    W.range = W.baseRange = reachOf(W);
    return (this.nadeW = W);
  }

  lobGravity(W) {
    return W.proj.num('Projectile_Grenade_Gravity', 0) * W.proj.num('Projectile_Grenade_Gravity_Lob_Mod', 1) * 900;
  }

  lobPlan(W, D, dz) {
    const g = this.lobGravity(W),
      x = D || 0.0001;
    if (!(g > 0)) return null;
    let v = W.speed,
      best = null;
    for (let k = 0; k < 64 && v > 0; k++, v *= 0.8) {
      const v2 = v * v,
        disc = v2 * v2 - 2 * g * dz * v2 - g * g * x * x;
      if (disc < 0) break;
      const u2 = (v2 - g * dz - Math.sqrt(disc)) / (((dz * dz) / (x * x) + 1) * 2);
      if (u2 < 0) break;
      best = { v, angle: Math.acos(Math.min(1, Math.sqrt(u2) / v)), g };
      if (!W.proj.bool('Projectile_Grenade_Can_Lob_Slower')) break;
    }
    return best;
  }

  artyOf(q) {
    const v = q && q.members[0],
      W = v && !v.dead && v.weapon;
    return W && /^GRENADE$/i.test(W.proj.str('Projectile_Category')) && this.lobGravity(W) > 0 ? v : null;
  }

  artyControl(v) {
    const A = (this.artyView ||= { on: false, r: 0, saved: 0, fresh: true, fx: 0, fy: 0, fz: 0, px: 0, py: 0, pz: 0, p: new THREE.Vector3(), d: new THREE.Vector3() });
    if (!A.on) {
      const T = this.artySpot;
      A.r = T ? Math.hypot(T.x - v.x, T.y - v.y) : ((v.minRange || 0) + (v.range || 0)) / 2;
      A.saved = this.pitch;
      A.on = true;
    } else A.r += this.pitch * ARTY_CAM.perRad;
    this.pitch = 0;
    const lo = (v.minRange || 0) + ARTY.pad,
      hi = Math.max(lo, (v.range || v.weapon.reach || 0) * ARTY.reach);
    A.r = Math.max(lo, Math.min(hi, A.r));
    const a = this.aim;
    a.x = v.x + Math.cos(this.yaw) * A.r;
    a.y = v.y + Math.sin(this.yaw) * A.r;
    a.z = heightAt(this.world.terrain, a.x, a.y);
    const T = this.artyTarget(v);
    A.r = Math.hypot(T.x - v.x, T.y - v.y);
  }

  artyPose(v, real) {
    const A = (this.artyView ||= { on: false, r: 0, saved: 0, fresh: true, fx: 0, fy: 0, fz: 0, px: 0, py: 0, pz: 0, p: new THREE.Vector3(), d: new THREE.Vector3() }),
      T = this.artySpot || this.artyTarget(v),
      dx = T.x - v.x,
      dy = T.y - v.y,
      r = Math.hypot(dx, dy) || 1,
      cy = dx / r,
      sy = dy / r,
      back = ARTY_CAM.back + r * ARTY_CAM.backK,
      wx = T.x - cy * back,
      wy = T.y - sy * back,
      wz = Math.max(T.z, v.z) + back * ARTY_CAM.up,
      k = A.fresh ? 1 : Math.min(1, real * ARTY_CAM.ease);
    A.fresh = false;
    A.px += (wx - A.px) * k;
    A.py += (wy - A.py) * k;
    A.pz += (wz - A.pz) * k;
    A.fx += (T.x - A.fx) * k;
    A.fy += (T.y - A.fy) * k;
    A.fz += (T.z - A.fz) * k;
    A.p.set(A.px, A.py, A.pz);
    A.d.set(A.fx - A.px, A.fy - A.py, A.fz - A.pz).normalize();
    return A;
  }

  artyTarget(v) {
    const W = v.weapon,
      a = this.aim,
      T = (this.artySpot ||= { x: 0, y: 0, z: 0, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: true, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [], spot: true, out: '' }),
      z0 = v.z + (v.aimZ || 0),
      ter = this.world.terrain;
    let dx = a.x - v.x,
      dy = a.y - v.y,
      d = Math.hypot(dx, dy);
    if (!(d > 1)) {
      dx = Math.cos(this.yaw);
      dy = Math.sin(this.yaw);
      d = 1;
    }
    const ux = dx / d,
      uy = dy / d,
      lo = (v.minRange || 0) + ARTY.pad,
      hi = Math.max(lo, (v.range || W.reach || 0) * ARTY.reach),
      ok = D => !!this.lobPlan(W, D, heightAt(ter, v.x + ux * D, v.y + uy * D) - z0);
    let D = Math.max(lo, Math.min(hi, d));
    if (!ok(D)) {
      let a0 = lo,
        a1 = D;
      for (let i = 0; i < 14; i++) {
        const m = (a0 + a1) / 2;
        if (ok(m)) a0 = m;
        else a1 = m;
      }
      D = a0;
    }
    T.out = d > D + 1 ? 'far' : d < lo ? 'near' : '';
    T.x = v.x + ux * D;
    T.y = v.y + uy * D;
    T.z = heightAt(ter, T.x, T.y);
    return T;
  }

  lobArc(x, cam, dpr, sx, sy, z0, t, W, R, arcCol, ringCol, steps, fill = '') {
    const w = this.world,
      D = Math.hypot(t.x - sx, t.y - sy),
      L = this.lobPlan(W, D, t.z - z0);
    if (!L) return false;
    const ux = (t.x - sx) / (D || 1),
      uy = (t.y - sy) / (D || 1),
      vh = Math.cos(L.angle) * L.v,
      vz = Math.sin(L.angle) * L.v,
      T = D / Math.max(1, vh);
    x.strokeStyle = arcCol;
    x.lineWidth = 2 * dpr;
    x.setLineDash([6 * dpr, 5 * dpr]);
    x.beginPath();
    let first = true;
    for (let i = 1; i <= steps; i++) {
      const s = (T * i) / steps;
      _ndc.set(sx + ux * vh * s, sy + uy * vh * s, z0 + vz * s - 0.5 * L.g * s * s).project(cam);
      if (_ndc.z > 1) {
        first = true;
        continue;
      }
      const px = (_ndc.x * 0.5 + 0.5) * x.canvas.width,
        py = (-_ndc.y * 0.5 + 0.5) * x.canvas.height;
      if (first) x.moveTo(px, py);
      else x.lineTo(px, py);
      first = false;
    }
    x.stroke();
    x.setLineDash([]);
    x.beginPath();
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2,
        px0 = t.x + Math.cos(a) * R,
        py0 = t.y + Math.sin(a) * R;
      _ndc.set(px0, py0, heightAt(w.terrain, px0, py0) + 1).project(cam);
      if (_ndc.z > 1) continue;
      const px = (_ndc.x * 0.5 + 0.5) * x.canvas.width,
        py = (-_ndc.y * 0.5 + 0.5) * x.canvas.height;
      if (i) x.lineTo(px, py);
      else x.moveTo(px, py);
    }
    x.strokeStyle = ringCol;
    if (fill) {
      x.fillStyle = fill;
      x.fill();
      x.lineWidth = 3 * dpr;
    }
    x.stroke();
    x.lineWidth = 2 * dpr;
    return true;
  }

  drawArty(x, cam, dpr, v) {
    const W = v.weapon,
      t = this.artyTarget(v),
      ready = !v.needsDeploy || v.deployed,
      loaded = ready && W.cooldown <= 0,
      R = Math.max(ARTY.blast, W.proj.num('Projectile_Blast_Area_Range', 0));
    let sx = v.x,
      sy = v.y,
      z0 = v.z + (v.aimZ || 0);
    const M = W.muzzles && W.muzzles[0];
    if (M && M.bone) {
      M.bone.getWorldPosition(_lk);
      sx = _lk.x;
      sy = _lk.y;
      z0 = _lk.z;
    }
    const arc = !ready ? 'rgba(200,200,200,0.55)' : loaded ? 'rgba(255,215,106,0.9)' : 'rgba(255,215,106,0.45)',
      ring = !ready ? 'rgba(200,200,200,0.7)' : t.out ? 'rgba(255,170,60,0.95)' : 'rgba(255,90,60,0.95)';
    this.lobArc(x, cam, dpr, sx, sy, z0, t, W, R, arc, ring, ARTY.arc, ready ? 'rgba(255,90,60,0.18)' : 'rgba(200,200,200,0.12)');
    _ndc.set(t.x, t.y, t.z + 2).project(cam);
    if (_ndc.z < 1) {
      const px = (_ndc.x * 0.5 + 0.5) * x.canvas.width,
        py = (-_ndc.y * 0.5 + 0.5) * x.canvas.height,
        m = Math.round(Math.hypot(t.x - v.x, t.y - v.y)),
        label = !ready ? ownText('deploy to fire') : t.out === 'far' ? ownText('max range {m}', { m }) : t.out === 'near' ? ownText('min range {m}', { m }) : loaded ? `${m}` : ownText('reloading');
      x.font = `bold ${Math.round(14 * dpr)}px sans-serif`;
      x.textAlign = 'center';
      x.lineWidth = 3 * dpr;
      x.strokeStyle = 'rgba(0,0,0,0.75)';
      x.strokeText(label, px, py + 22 * dpr);
      x.fillStyle = ring;
      x.fillText(label, px, py + 22 * dpr);
    }
  }

  nadeTarget() {
    const b = this.body,
      W = this.nadeW,
      a = this.aim,
      T = this.nadeSpot;
    let dx = a.x - b.x,
      dy = a.y - b.y,
      d = Math.hypot(dx, dy);
    if (!(d > 1)) {
      dx = Math.cos(this.yaw);
      dy = Math.sin(this.yaw);
      d = 1;
    }
    const k = Math.min(d, W.range) / d;
    T.x = b.x + dx * k;
    T.y = b.y + dy * k;
    T.z = heightAt(this.world.terrain, T.x, T.y);
    return T;
  }

  throwNade() {
    const b = this.body,
      w = this.world,
      W = this.nadeWeapon();
    if (!W || !b || b.dead || this.seatOf() || this.role !== 'trooper') return;
    if (this.nades <= 0) {
      this.denied();
      return;
    }
    const t = this.nadeTarget();
    if (w.fire(b, t, W) === false) {
      this.flash(ownText('Out of reach'));
      return;
    }
    this.nades--;
    this.throwAt = w.time;
    if (animReady(b.type, 'BOMBTOSS') && w.oneShot(b, 'BOMBTOSS', 'toss')) b.cast = b.onceEnd;
  }

  lockOn(real, d) {
    const b = this.body;
    if (this.role !== 'rocket' || !this.zoom || !b || this.seatOf()) {
      this.lockT = null;
      this.lockK = 0;
      return;
    }
    const w = this.world,
      E = this.eyeAt,
      R = (b.range || 300) * LOCK.reach;
    let best = null,
      ba = LOCK.cone;
    for (const e of w.units) {
      if (e.dead || e.inside || e.structure || e.foot || (e.kind !== 'VEHICLE' && e.kind !== 'AIR') || e.side < 0 || !w.enemy(b, e)) continue;
      const dx = e.x - E.x,
        dy = e.y - E.y,
        dz = e.z + (e.aimZ || 0) - E.z,
        l = Math.hypot(dx, dy, dz);
      if (l > R || l < 1) continue;
      const a = Math.acos(Math.max(-1, Math.min(1, (dx * d.x + dy * d.y + dz * d.z) / l)));
      if (a < ba) {
        ba = a;
        best = e;
      }
    }
    if (best && !this.sees(b, best)) best = null;
    if (best !== this.lockT) {
      if (best && this.lockK < 1) this.sfx('empty');
      this.lockT = best;
      this.lockK = 0;
    } else if (best) {
      const was = this.lockK;
      this.lockK = Math.min(1, this.lockK + real / LOCK.time);
      if (was < 1 && this.lockK >= 1) this.sfx('lock');
    }
  }

  drawAimAids(x, cam, dpr) {
    const b = this.body,
      w = this.world;
    if (!b || this.state !== 'alive') return;
    if (this.nadeHeld && this.role === 'trooper' && this.nadeW && this.nades > 0 && !this.seatOf())
      this.lobArc(x, cam, dpr, b.x, b.y, b.z + (b.aimZ || 0), this.nadeTarget(), this.nadeW, this.nadeW.blastR, 'rgba(255,215,106,0.9)', 'rgba(255,90,60,0.9)', GRENADE.arc);
    const ar = this.rideQ && this.seatOf() && !this.netClient ? this.artyOf(this.rideQ) : null;
    if (ar) this.drawArty(x, cam, dpr, ar);
    const e = this.lockT;
    if (e && !e.dead) {
      _ndc.set(e.x, e.y, e.z + (e.aimZ || e.hitRadius * 0.5 || 8)).project(cam);
      if (_ndc.z < 1) {
        const px = (_ndc.x * 0.5 + 0.5) * x.canvas.width,
          py = (-_ndc.y * 0.5 + 0.5) * x.canvas.height,
          locked = this.lockK >= 1,
          dist = Math.max(1, cam.position.distanceTo(_lk.set(e.x, e.y, e.z))),
          focal = x.canvas.height / 2 / Math.tan((cam.fov * Math.PI) / 360),
          fit = Math.max(22 * dpr, Math.min(180 * dpr, (Math.max(e.hitRadius || 0, e.aimZ || 0) * 0.75 * focal) / dist)),
          r = locked ? fit : fit + (1 - this.lockK) * 30 * dpr,
          c = r * 0.4;
        x.strokeStyle = locked ? 'rgba(255,74,50,1)' : 'rgba(255,215,106,0.95)';
        x.lineWidth = 2.5 * dpr;
        x.beginPath();
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1]
        ]) {
          x.moveTo(px + sx * r, py + sy * (r - c));
          x.lineTo(px + sx * r, py + sy * r);
          x.lineTo(px + sx * (r - c), py + sy * r);
        }
        x.stroke();
        x.font = `bold ${11 * dpr}px Arial,sans-serif`;
        x.textAlign = 'center';
        x.textBaseline = 'top';
        x.fillStyle = x.strokeStyle;
        x.fillText(locked ? ownText('LOCKED') : ownText('LOCKING {percent}%', { percent: Math.round(this.lockK * 100) }), px, py + r + 4 * dpr);
      }
    }
  }

  inHealZone(u) {
    const w = this.world;
    for (const p of w.points)
      if (p.reinforce && p.side >= 0 && w.ally(p.side, u.side) && Math.hypot(p.x - u.x, p.y - u.y) <= (p.radius || 100) * REGEN.reach) return true;
    const h = this.home(u.side);
    return !!h && Math.hypot(h.x - u.x, h.y - u.y) <= 100 * REGEN.reach;
  }

  regen() {
    const w = this.world,
      now = w.time,
      k = REGEN.tick;
    this.healing = false;
    for (const u of w.units) {
      if (u.dead || u.structure || u.inside || !u.foot || u.side < 0 || u === this.body) continue;
      const left = this.rocketsLeft(u),
        due = this.reloadOf.get(u);
      if (due !== undefined) {
        if (now >= due) {
          this.reloadOf.delete(u);
          this.ammoOf.set(u, this.control.Rockets);
        }
        continue;
      }
      if (left < this.control.Rockets && this.inHealZone(u)) {
        const at = this.ammoAt.get(u) || 0;
        if (now >= at) {
          if (at > 0) this.ammoOf.set(u, left + 1);
          this.ammoAt.set(u, now + this.control.Rocket_Refill);
        }
      } else this.ammoAt.delete(u);
    }
    for (const u of w.units) {
      if (u.dead || u.structure || u.inside || !u.foot || u.side < 0 || u.health >= u.maxHealth || (u === this.body && this.role === 'hero')) continue;
      let r = 0;
      const atPost = this.inHealZone(u);
      if (atPost) r = this.control.Post_Heal_Rate;
      else if (now - (u.lastHit ?? -99) > this.control.Heal_Delay) r = this.control.Heal_Rate;
      if (!r) continue;
      u.health = Math.min(u.maxHealth, u.health + u.maxHealth * r * k);
      if (u === this.body && atPost) this.healing = true;
    }
  }

  sfx(kind) {
    const A = this.game.audio,
      ctx = A && A.ctx;
    if (!ctx || !A.master) return;
    const t = ctx.currentTime,
      vol = (A.sfxVolume ?? 0.7) * 0.9,
      tone = (f, d, type, g, at = 0, f2 = f) => {
        const o = ctx.createOscillator(),
          a = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f, t + at);
        if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + at + d);
        a.gain.setValueAtTime(0.0001, t + at);
        a.gain.exponentialRampToValueAtTime(g * vol, t + at + 0.005);
        a.gain.exponentialRampToValueAtTime(0.0001, t + at + d);
        o.connect(a);
        a.connect(A.master);
        o.start(t + at);
        o.stop(t + at + d + 0.02);
      },
      noise = (d, g, freq) => {
        const n = Math.floor(ctx.sampleRate * d),
          buf = (this.noiseBuf ||= ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate));
        if (!this.noiseFilled) {
          this.noiseFilled = true;
          const ch = buf.getChannelData(0);
          for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
        }
        const src = ctx.createBufferSource(),
          f = ctx.createBiquadFilter(),
          a = ctx.createGain();
        src.buffer = buf;
        f.type = 'bandpass';
        f.frequency.value = freq;
        f.Q.value = 0.8;
        a.gain.setValueAtTime(g * vol, t);
        a.gain.exponentialRampToValueAtTime(0.0001, t + d);
        src.connect(f);
        f.connect(a);
        a.connect(A.master);
        src.start(t, 0, Math.min(1, n / ctx.sampleRate));
        src.stop(t + d);
      };
    if (kind === 'lock') {
      tone(2300, 0.05, 'square', 0.08);
      tone(3100, 0.07, 'square', 0.07, 0.045);
    } else if (kind === 'vent') noise(0.6, 0.25, 2600);
    else if (kind === 'noise') noise(0.001, 0.0002, 1000);
    else if (kind === 'warn') {
      tone(1350, 0.06, 'square', 0.07);
      tone(1350, 0.06, 'square', 0.07, 0.11);
    }
    else if (kind === 'hit') {
      // a crisp tick
      tone(2600, 0.035, 'triangle', 0.13);
      noise(0.025, 0.16, 5200);
    } else if (kind === 'head') {
      // a brighter ring with a metallic edge
      tone(3400, 0.07, 'sine', 0.14);
      tone(5100, 0.09, 'sine', 0.08, 0.012);
      noise(0.03, 0.2, 7200);
    } else if (kind === 'kill') {
      // a low thunk under a short chime
      tone(190, 0.13, 'sine', 0.38, 0, 85);
      tone(1250, 0.16, 'triangle', 0.1, 0.03);
      tone(1870, 0.22, 'sine', 0.08, 0.07);
    }
    else if (kind === 'empty') tone(320, 0.03, 'square', 0.06);
    else if (kind === 'reload') {
      noise(0.08, 0.3, 1400);
      tone(520, 0.04, 'square', 0.05, 0.12);
    } else if (kind === 'loaded') {
      tone(700, 0.04, 'square', 0.06);
      tone(980, 0.05, 'square', 0.06, 0.07);
    }
    else if (kind === 'beat') {
      tone(62, 0.13, 'sine', 0.5);
      tone(55, 0.12, 'sine', 0.35, 0.22);
    }
  }

  hurtMe(amount) {
    const b = this.body;
    if (!b || !(amount > 0)) return;
    this.stirMusic(MUSIC.hurt);
    if (this.game.music) this.game.music.fought = this.world.time;
    this.pain = Math.min(1, this.pain + 0.25 + (amount / Math.max(1, b.maxHealth)) * 2);
  }

  impact(s) {
    this.nearMiss(s);
    this.shotLanded(s);
    this.flashAt(s);
    this.hitFx(s);
    const b = this.body;
    if (!b || !s.struck || s.struck.side < 0 || !this.world.enemy(b, s.struck)) return;
    if (!this.mine(s.from)) return;
    const now = performance.now();
    this.hitUntil = now + 120;
    // heard: a tick per hit, a ring for a headshot (the kill has its own sound)
    if (now < this.killUntil - 800 || now - (this.hitHeard || 0) < HIT_SOUND.gap) return;
    this.hitHeard = now;
    this.sfx(s.headshot || (now < this.headUntil && now > this.headUntil - 380) ? 'head' : 'hit');
  }

  owns(e) {
    if (this.game.menus?.open || this.game.over) return false;
    if (e && e.type && e.type.startsWith('key') && (e.code === 'Escape' || /^F\d+$/.test(e.code))) return false;
    return true;
  }

  canvas() {
    return this.game.renderer.domElement;
  }

  get spaceMouse() {
    return this.link?.inSpace && document.pointerLockElement === this.canvas() ? this.link.space.spaceShooter : null;
  }

  lock() {
    if (this.link?.maps.open || this.game.headset?.isOn) return;
    lockMouse(this.canvas());
  }

  input() {
    const g = this.game,
      on = (ev, fn) => g.listen(ev, fn, { capture: true });
    const onMouse = (type, method, surface) => {
      const route = event => {
        const space = this.spaceMouse;
        if (!space) return surface(event);
        event.stopImmediatePropagation();
        space[method](event);
      };
      g.listen(type, route, { capture: true, passive: false });
    };
    on('keydown', e => {
      if (e.code === 'Escape') this.escAt = performance.now();
      if (e.code === 'Escape' && document.pointerLockElement === this.canvas()) document.exitPointerLock?.();
      if (e.code === 'Escape' && !this.game.menus?.open && this.setEl && this.setEl.style.display !== 'none') {
        this.closeSettings();
        e.stopImmediatePropagation();
        return;
      }
      if (!this.owns(e)) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (this.setEl && this.setEl.style.display !== 'none') {
        if (pressed(e, 'SHOOTER_SETTINGS')) this.closeSettings();
        e.stopImmediatePropagation();
        return;
      }
      if (this.link && pressed(e, 'SHOOTER_MAP')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) this.link.maps.toggle();
        return;
      }
      if (this.link?.maps.open) {
        e.stopImmediatePropagation();
        return;
      }
      if (this.ov?.on && pressed(e, 'SHOOTER_OVERLORD')) {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (!e.repeat) this.ov.keyPress();
        return;
      }
      if (this.state === 'command') {
        if (e.code === 'Enter') {
          e.stopImmediatePropagation();
          this.ov.deployMenu();
        }
        return;
      }
      if (this.state !== 'alive' && this.waves?.inRoom()) {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (pressed(e, 'SHOOTER_SETTINGS')) this.openSettings();
        else this.keys.add(e.code);
        return;
      }
      if (this.state !== 'alive') {
        if (pressed(e, 'SHOOTER_SETTINGS')) {
          this.openSettings();
          e.stopImmediatePropagation();
          return;
        }
        if (this.introUntil > performance.now()) {
          this.introUntil = 0;
          e.stopImmediatePropagation();
          return;
        }
        if (this.link?.maps.choosing) {
          if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') this.link.maps.focusBattle(e.code === 'ArrowRight');
          if (e.code === 'Enter' && !e.repeat) this.link.maps.confirmBattle();
          if (e.code === 'Tab' || e.code === 'Space') return;
          e.preventDefault();
        } else if (e.code === 'Enter' && e.target !== this.link?.maps.back) this.deploy();
        else if (/^(Key[WASD]|Arrow)/.test(e.code)) return;
        e.stopImmediatePropagation();
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      if (pressed(e, 'TOGGLE_HUD')) {
        if (!e.repeat) document.body.classList.toggle('hud-hidden');
        return;
      }
      // (a craft flown with a cockpit of its own takes its keys first: see orbitcockpit.js)
      const pit = this.state === 'alive' && this.ownHandling()?.pit;
      const took = pit ? pit.key(e) : false;
      if (took === 'hold') this.keys.add(e.code);
      if (took === 'exit' && !e.repeat) this.mustLand() ? this.touchDown() : this.leave();
      if (took) return;
      this.keys.add(e.code);
      if (e.repeat) return;
      if (pressed(e, 'SHOOTER_JUMP')) {
        this.P.jump = true;
        this.crouched = false;
      }
      if (pressed(e, 'SHOOTER_CROUCH') && !this.seatOf()) this.crouched = !this.crouched;
      if (pressed(e, 'SHOOTER_DODGE')) this.P.dodge = true;
      if (pressed(e, 'SHOOTER_GRENADE')) this.nadeHeld = true;
      const rl = pressed(e, 'SHOOTER_RELOAD');
      if (rl && this.state === 'alive' && !this.seatOf()) this.reload();
      if (pressed(e, 'SHOOTER_SETTINGS')) this.openSettings();
      if (pressed(e, 'SHOOTER_MAP')) this.bigMap.style.display = this.bigMap.style.display === 'none' ? 'flex' : 'none';
      if (pressed(e, 'SHOOTER_ENTER')) this.seated() ? (this.mustLand() ? this.touchDown() : this.leave()) : this.enter();
      if (pressed(e, 'DIRECT_VIEW')) {
        if (this.seatOf() && !this.post) this.cockpit = !this.cockpit;
        else this.third = !this.third;
      }
      if (pressed(e, 'SHOOTER_SCORES')) this.scoreEl.style.display = 'block';
      if (pressed(e, 'SHOOTER_CONTROLS')) this.toggleControls();
      for (let n = 1; n <= 3; n++) if (pressed(e, 'SHOOTER_ABILITY_' + n) || (!rl && pressed(e, 'ABILITY_' + n))) this.ability(n - 1);
    });
    on('keyup', e => {
      this.keys.delete(e.code);
      // Releasing Alt on its own would move focus to the browser's menu.
      if (/^Alt/.test(e.code) && this.state === 'alive') e.preventDefault();
      if (!held(this.keys, 'SHOOTER_SCORES')) this.scoreEl.style.display = 'none';
      if (this.nadeHeld && !held(this.keys, 'SHOOTER_GRENADE')) {
        this.nadeHeld = false;
        if (this.state === 'alive') this.throwNade();
      }
      if (this.state === 'alive' && this.owns(e)) e.stopImmediatePropagation();
    });
    onMouse('mousemove', 'mouseMove', e => {
      if ((this.state !== 'alive' && !this.waves?.inRoom()) || document.pointerLockElement !== this.canvas()) return;
      e.stopImmediatePropagation();
      const C = this.cfg,
        k = (this.zoom ? (this.role === 'scout' && !this.seatOf() ? SCOPE.sens : this.scopeIn && !this.seatOf() ? SCOPE.rifleSens : 0.45) * C.ads : 1) * C.sens;
      // mouse aim assist (a setting): slower over or near a foe
      const a = C.mouseAssist && this.state === 'alive' && !this.seatOf() && this.assistNow() ? MOUSE_ASSIST.slow : 1;
      // (a craft with handling of its own takes the mouse as its stick)
      if (Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0) > 3) this.padActive = false;
      const own = this.ownHandling();
      if (own) return own.mouse(e.movementX, e.movementY);
      this.yaw = wrap(this.yaw - e.movementX * SENS * k * a);
      this.pitch = Math.max(-1.4, Math.min(1.35, this.pitch - e.movementY * SENS * k * a * (C.invert ? -1 : 1)));
    });
    onMouse('mousedown', 'mouseDown', e => {
      if (this.introUntil > performance.now()) this.introUntil = 0;
      if (!this.owns(e)) return;
      if (this.state === 'command') return;
      if (e.target !== this.canvas()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      // (in the shuttle's troop bay too: a click takes the mouse back after the menu)
      if (this.state !== 'alive' && !this.waves?.inRoom()) return;
      if (document.pointerLockElement !== this.canvas()) {
        this.lock();
        return;
      }
      if (this.state !== 'alive') return;
      if (this.ownHandling()?.pit?.button(e.button, true)) return;
      if (e.button === 0) this.fire = true;
      if (e.button === 2) {
        if (!this.zoom && this.cfg.mouseAssist) this.aimSnap();
        this.zoom = true;
      }
    });
    onMouse('mouseup', 'mouseUp', e => {
      if (e.button === 0) this.fire = false;
      if (e.button === 2) this.zoom = false;
      this.ownHandling()?.pit?.button(e.button, false);
      if (this.state === 'alive' && this.owns(e)) e.stopImmediatePropagation();
    });
    onMouse('wheel', 'wheel', e => {
      if (!this.owns(e)) return;
      // Aiming down the sights: wheel up looks through the scope, wheel down comes back out.
      if (this.state === 'alive' && this.zoom && !this.seatOf() && !this.melee && e.deltaY) {
        this.scopeIn = e.deltaY < 0;
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      if (this.state === 'alive' || (this.ov?.on && this.waves.inRoom())) {
        e.stopImmediatePropagation();
        this.ov?.wheelAlive(e);
      } else if (this.state === 'command' && this.ov?.wheelCommand(e)) e.stopImmediatePropagation();
    });
    on('contextmenu', e => {
      if (this.spaceMouse || this.state === 'alive') e.preventDefault();
    });
    on('blur', () => {
      this.keys.clear();
      this.fire = this.zoom = false;
      this.scoreEl.style.display = 'none';
    });
    document.addEventListener(
      'pointerlockchange',
      () => {
        if (this.link?.inSpace) this.link.space.spaceShooter.updatePointerLock();
        if (document.pointerLockElement !== this.canvas()) {
          this.fire = this.zoom = false;
          this.keys.clear();
          this.lostLock();
        }
      },
      { signal: g.life.signal }
    );
  }

  // The mouse was let go while playing: the browser takes the first Escape for that (the page never sees it), so
  // the game menu opens here, as it would on Escape. Not when we let it go ourselves (settings, death, the end),
  // nor when the Escape reached the page (the game's own handler opens the menu then).
  lostLock() {
    if (this.link?.maps.open || this.link?.inSpace || this.game.headset?.isOn) return;
    const g = this.game;
    if (this.gone || g.over || g.menus?.open || (this.state !== 'alive' && !this.waves?.inRoom())) return;
    if (this.setEl && this.setEl.style.display !== 'none') return;
    if (performance.now() - (this.escAt || 0) < 400) return;
    setTimeout(() => {
      if (document.pointerLockElement === this.canvas() || g.menus?.open || g.over || this.gone) return;
      if (performance.now() - (this.escAt || 0) < 400) return;
      g.toggleMenu?.();
    }, 60);
  }

  aimRay(o, d) {
    const w = this.world,
      skip = this.body,
      ride = this.rideQ,
      gq = this.gunQ,
      post = this.post;
    let best = REACH,
      hit = null;
    for (const u of w.units) {
      if (u.dead || u.inside || u === skip || u === post || (ride && u.squad === ride) || (gq && u.squad === gq) || !(u.hitRadius > 0) || u.holder?.visible === false) continue;
      const shape = this.shapeOf(u);
      if (shape) {
        const at = shape.strike(w.time, o.x, o.y, o.z, o.x + d.x * best, o.y + d.y * best, o.z + d.z * best);
        if (at >= 0) {
          best *= at;
          hit = u;
        }
        continue;
      }
      const tall = soldier(u) ? this.heightOf(u) : 0,
        r = u.structure ? u.hitRadius * 0.8 : Math.max(u.hitRadius, 3),
        cx = u.x - o.x,
        cy = u.y - o.y,
        cz = (tall ? u.z + tall * 0.5 : u.z + (u.aimZ || 0) * 0.6) - o.z,
        t = cx * d.x + cy * d.y + cz * d.z;
      if (t <= 0 || t - r > best) continue;
      const px = cx - d.x * t,
        py = cy - d.y * t,
        pz = (cz - d.z * t) * (u.structure ? 1 : tall ? r / (tall * 0.5) : 0.6);
      if (px * px + py * py + pz * pz <= r * r) {
        best = t;
        hit = u;
      }
    }
    let prev = 0;
    for (let t = 4; t < best; t += t < 200 ? 4 : 10) {
      if (o.z + d.z * t <= heightAt(w.terrain, o.x + d.x * t, o.y + d.y * t)) {
        best = (prev + t) / 2;
        hit = null;
        break;
      }
      prev = t;
    }
    const s = this.aim;
    s.x = o.x + d.x * best;
    s.y = o.y + d.y * best;
    s.z = o.z + d.z * best;
    this.spot.x = s.x;
    this.spot.y = s.y;
    this.spot.z = s.z;
    this.aimHit = hit;
    return hit;
  }

  frame(real, cam) {
    if (this.link?.fronts?.surface && !this.link.failed) {
      if (this.game.over && !this.ended) this.endStats();
      this.link.frame();
      return;
    }
    const commanding = this.state === 'command' && this.ov?.on;
    // A battle won or lost from Overlord's tactical view ends there too: the soldier view's own end check never
    // runs while the player commands squads, and the results screen is what hands the battle back.
    if (commanding && this.game.over && !this.ended) {
      this.ov.leaveCommand();
      this.endStats();
    }
    if (commanding) {
      if (!this.ended) this.ov.frame(real, cam);
    } else {
      if (this.state === 'alive' || this.waves.inRoom()) this.ov?.tickAlive(real);
      this.frameCore(real, cam);
    }
    // Impacts and flashes outlive the pilot. Keep aging them through the kill camera and deployment.
    this.feelFx(real, cam);
    this.ov?.after(cam);
    this.stepBotRigs(real, cam);
    this.hookBodies();
    const t = this.world.time,
      dt = Math.min(0.1, t - (this.ragT ?? t));
    if (this.rags) this.rags.step(dt);
    this.ragT = t;
    if (this.wreckBodies) {
      this.wreckBodies.step(dt);
      // a wreck that settled or went away changes the rock grid (walls for soldiers and shots)
      if (this.wreckBodies.dirty && this.padsDone && t >= (this.wreckGridAt || 0)) {
        this.wreckBodies.dirty = false;
        this.wreckGridAt = t + 0.5;
        this.rockLayer();
      }
    }
    this.digs?.flush();
    // (the Orbital Battlefront tweak needs the air battle overhead: the space battle is fought there)
    if (!this.sky && (this.cfg.sky !== false || orbitalWanted(this.game.setup)) && t > 1 && this.game.scene && !this.ended) this.sky = new SkyWar(this);
    this.sky?.step(dt, this.game.camera);
    // the Orbital Battlefront's space battle, fought alongside in the space game's own frame (alone, or a
    // multiplayer galactic conquest's)
    if (!this.link) this.openOrbit();
    this.link?.frame();
    this.musicStep(dt);
  }

  openOrbit() {
    if (!this.link && orbitalWanted(this.game.setup) && orbitalPlayable(this.game) && !this.ended) this.link = new OrbitLink(this);
    return this.link;
  }

  // How hot the fight is around the player, 0 to 1: shots and blasts nearby, hits taken, kills, air strikes.
  // It cools over a few seconds; low tickets or a post changing hands nearby keep it up. The music follows it.
  stirMusic(k, x, y) {
    if (x !== undefined) {
      const b = this.body || this.fellAt;
      if (!b || Math.hypot(b.x - x, b.y - y) > AUDIO.fight) return;
    }
    this.heat = Math.min(1, (this.heat || 0) + k);
    if (k >= 0.05 && this.game.music) this.game.music.fought = this.world.time;
  }

  musicStep(dt) {
    if (!(dt > 0)) return;
    let H = (this.heat || 0) * Math.exp(-dt / MUSIC.cool);
    const T = this.tickets;
    if (T && T.length) {
      this.tickets0 = Math.max(this.tickets0 || 0, ...T);
      if (Math.min(...T) < this.tickets0 * MUSIC.lowTickets) H = Math.max(H, MUSIC.stakes);
    }
    if (this.cap && this.cap.style.display !== 'none' && this.capT && /capturing|contested/i.test(this.capT.textContent)) H = Math.max(H, MUSIC.post);
    this.heat = H;
  }

  // A soldier that dies near the camera falls as a ragdoll, pushed by what killed it. Special deaths (force
  // powers, crushing, death models of their own) keep their clips.
  ragdollFor(u, how) {
    if (!this.rags || !u.foot || u.flies || u.structure || !u.inst || u.gone) return;
    if (how && how !== 'fixed') return;
    const c = u.deathClone;
    if (c && (c.str('Specific_Death_Anim_Type') || (c.str('Land_Model_Name') && c.str('Land_Model_Name').toUpperCase() !== u.type.str('Land_Model_Name').toUpperCase()))) return;
    const cam = this.game.camera?.position;
    if (cam && Math.hypot(u.x - cam.x, u.y - cam.y) > RAG.range) return;
    this.rags.start(u, this.strikeFor(u));
  }

  // The bolt or blast that killed u: this frame's, the last bolt into it, or a blast it stood in.
  strikeFor(u) {
    const w = this.world,
      fresh = S => !!S && w.time - S.t <= RAG.recent;
    let S = this.lastStrike && this.lastStrike.t === w.time ? this.lastStrike : null;
    if (!S && fresh(u.struckBy)) S = u.struckBy;
    if (!S)
      for (let i = (this.blasts || []).length - 1; i >= 0 && !S; i--) {
        const B = this.blasts[i];
        if (fresh(B) && Math.hypot(B.blast.x - u.x, B.blast.y - u.y) <= B.blast.r * 1.2 + (u.hitRadius || 0)) S = B;
      }
    return S;
  }

  // A blast on the ground digs a crater (on the host; clients get the host's craters).
  blastCrater(x, y, z, r, P, hit) {
    if (this.netClient) return;
    const w = this.world,
      T = w.terrain,
      g = heightAt(T, x, y);
    if (z !== undefined && z > g + Math.max(6, r * 0.5)) return;
    if (hit && (hit.structure || hit.flies)) return;
    const cat = P ? categoryOf(P) : CAT.DEFAULT;
    if (cat === CAT.LIGHT_SABER) return;
    const c = craterFor(r, cat === CAT.LASER || cat === CAT.DEFAULT ? 'laser' : 'blast');
    if (c) this.digCrater(x, y, c[0], c[1]);
  }

  // Digs a crater of radius R and depth D where the ground allows it (not in water, on rocks or under buildings),
  // on the host, and sends it to clients.
  digCrater(x, y, R, D) {
    if (this.netClient) return;
    const w = this.world,
      T = w.terrain,
      g = heightAt(T, x, y);
    if (T.water && T.water.on && g < T.water.level + 1) return;
    if (this.rockAt(x, y) > g + 2) return;
    for (const o of w.units) if (o.structure && !o.dead && Math.hypot(o.x - x, o.y - y) < R * 0.8 + (o.hitRadius || 0)) return;
    // whole units and the sent precision, so clients dig exactly the host's crater
    const C = [Math.round(x), Math.round(y), +R.toFixed(1), +D.toFixed(2)];
    this.applyCrater(C);
    this.game.shooterNet?.crater(...C);
  }

  // Damage from an air strike; the kill feed and the death screen name the craft.
  airHurt(u, amount, side, name, P) {
    const n0 = this.feed.length;
    if (u === this.body) this.airBy = { name, t: this.world.time };
    this.world.hurt(u, amount, null, '', P);
    if (u.dead && this.feed.length > n0) {
      const f = this.feed[this.feed.length - 1];
      if (!f.a) {
        f.a = name;
        f.as = side;
        this.feedDirty = true;
      }
    }
  }

  applyCrater(c) {
    const g = this.game,
      w = this.world,
      T = w.terrain;
    if (!g.ground || !(c && c.length >= 4)) return;
    if (!this.digs) this.digs = new DigMesh(T, g.ground);
    const x = +c[0],
      y = +c[1],
      R = +c[2];
    // small props and grass around the crater: how high each stood over the old ground
    const near = [];
    for (const p of g.props || []) {
      if (p.scriptHidden || !p.grp || !p.inst || (p.inst.skins && p.inst.skins.length) || (g.propAnims || []).some(a => a.grp === p.grp)) continue;
      const r = (p.inst.radius || 0) * p.grp.scale.x;
      if (!(r > 0) || r > CLUTTER.maxR) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > R * 1.4 + r) continue;
      near.push([p, d, p.grp.position.z - heightAt(T, p.x, p.y)]);
    }
    this.digs.dig(x, y, R, +c[3]);
    // inside the bowl they are blown away, around it they settle on the new ground
    for (const [p, d, lift] of near) {
      if (d < R * 0.8) {
        p.scriptHidden = true;
        p.grp.visible = false;
        if (!p.clutter) this.rocksDirty = true;
        continue;
      }
      const G = p.grp;
      G.position.z = heightAt(T, p.x, p.y) + lift;
      G.updateMatrix();
      G.matrixWorld.copy(G.matrix);
      if (G.parent && G.parent !== g.scene) G.matrixWorld.premultiply(G.parent.matrixWorld);
      G.traverse(o => {
        if (o !== G) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
      });
    }
    g.decals?.dug(x, y, R);
  }

  craterList() {
    return this.digs ? this.digs.craters : [];
  }

  // Full-body rig for the soldiers closest to the camera (bots and other players); the rest keep their clips.
  stepBotRigs(real, cam) {
    const B = (this.botRigs ||= { live: new Map(), rigs: new WeakMap(), bad: new Set(), fired: new WeakMap(), at: 0, I: null, aim: { x: 0, y: 0, z: 0 } });
    const now = performance.now();
    if (this.cfg.rig === false) for (const R of B.live.values()) R.out = true;
    else if (now >= B.at) {
      B.at = now + BOT_RIG.pick * 1000;
      this.pickBotRigs(cam);
    }
    for (const [u, R] of B.live) {
      if (!this.botRigOk(u)) {
        this.dropBotRig(u);
        continue;
      }
      const I = this.botRigInput(u, R, real);
      this.botHips(u, R, I, real);
      R.solve(I);
      u.inst.syncFromBones();
      if (R.out && R.w <= 0) this.dropBotRig(u);
    }
  }

  // A bot moving while it aims turns its hips into the move like the player (the legs step instead of
  // crab-shuffling) and its chest twists back to the target. Only the drawn body turns: the bot's facing, which
  // decides when it may fire, stays on the target.
  botHips(u, R, I, dt) {
    if (dt > 0) {
      // the move over the last stretch of time (frames can pass without the bot moving)
      const px = R.hipX ?? u.x,
        py = R.hipY ?? u.y;
      R.hipT = (R.hipT || 0) + dt;
      if (R.hipT >= BOT_RIG.hipEvery) {
        R.hipV = Math.hypot(u.x - px, u.y - py) / R.hipT;
        R.hipA = Math.atan2(u.y - py, u.x - px);
        R.hipX = u.x;
        R.hipY = u.y;
        R.hipT = 0;
      }
    }
    let want = 0;
    if (dt > 0 && I.aimPoint && (R.hipV || 0) > BOT_RIG.hipSpeed) {
      const rel = wrap(R.hipA - u.heading),
        twist = Math.abs(rel) > Math.PI / 2 + 0.1 ? rel - Math.sign(rel) * Math.PI : rel;
      want = Math.max(-HIP_TURN, Math.min(HIP_TURN, twist));
    }
    // a rig's first frame can pass no time (paused, or a frame with no step): R.hip is unset then, and adding it
    // to the facing would leave the body's rotation NaN for good
    R.hip ||= 0;
    if (dt > 0) R.hip += (want - R.hip) * Math.min(1, dt * BOT_RIG.hipRate);
    if (Math.abs(R.hip) < 1e-3 || u.fixedHeading) return;
    u.holder.rotation.z = u.heading + Math.PI / 2 + R.hip;
    u.holder.updateMatrixWorld(true);
    I.heading = u.heading + R.hip;
  }

  botRigOk(u) {
    return !!(u.foot && !u.dead && !u.gone && !u.inside && u.inst && u.holder && u.holder.visible !== false && u !== this.body && !u.pilot && !u.flies && !(u.cast > this.world.time) && !this.meleeOf(u));
  }

  pickBotRigs(cam) {
    const B = this.botRigs,
      w = this.world,
      cx = cam.position.x,
      cy = cam.position.y,
      fx = -cam.matrixWorld.elements[8],
      fy = -cam.matrixWorld.elements[9],
      fl = Math.hypot(fx, fy) || 1,
      r = BOT_RIG.range,
      list = [];
    for (const u of w.units) {
      if (!this.botRigOk(u) || B.bad.has(u.type)) continue;
      const dx = u.x - cx,
        dy = u.y - cy,
        d = Math.hypot(dx, dy),
        live = B.live.has(u);
      if (d > r * (live ? BOT_RIG.keep : 1)) continue;
      if ((dx * fx + dy * fy) / fl < -Math.min(d, 40)) continue;
      list.push({ u, d: live ? d * 0.8 : d });
    }
    list.sort((a, b) => a.d - b.d);
    const want = new Set();
    let fits = 0;
    for (const { u } of list) {
      if (want.size >= BOT_RIG.max) break;
      if (B.live.has(u)) {
        B.live.get(u).out = false;
        want.add(u);
        continue;
      }
      let R = B.rigs.get(u);
      if (R === undefined) {
        if (fits >= BOT_RIG.fits) continue;
        const aim = animClip(u.type, 'ATTACKIDLE') || animClip(u.type, 'IDLE');
        if (!aim) continue;
        fits++;
        settlePose(u.inst);
        R = SoldierRig.fit(u, { idle: animClip(u.type, 'IDLE'), aim, height: this.heightOf(u) });
        B.rigs.set(u, R);
        if (!R) B.bad.add(u.type);
      }
      if (!R) continue;
      settlePose(u.inst);
      R.reset();
      R.out = false;
      u.rigged = true;
      B.live.set(u, R);
      want.add(u);
    }
    // Out of range: fade back to the clips before letting go.
    for (const [u, R] of B.live) if (!want.has(u)) R.out = true;
  }

  dropBotRig(u) {
    const B = this.botRigs,
      R = B.live.get(u);
    if (R && (u.dead || u.gone)) {
      R.dispose();
      B.rigs.delete(u);
    } else R?.hideProps();
    B.live.delete(u);
    u.rigged = false;
  }

  botRigInput(u, R, real) {
    const B = this.botRigs,
      w = this.world,
      wt = w.time,
      a = this.aimOf.get(u),
      cand = a && a.t ? a.t : u.target,
      t = cand && !cand.dead && cand.x !== undefined ? cand : null,
      kind = (u.remote && u.remote.kind) || u.animKind || '',
      I = (B.I ||= { ground: (x, y) => heightAt(w.terrain, x, y), sprint: false, ads: false, air: false, fp: false, cam: null, dip: 0 });
    let yaw = u.heading,
      pitch = 0,
      aimP = null;
    if (t) {
      const tz = (t.z || 0) + (soldier(t) ? this.heightOf(t) * 0.6 : (t.aimZ || t.hitRadius || 0) * 0.6),
        dx = t.x - u.x,
        dy = t.y - u.y,
        d = Math.hypot(dx, dy) || 1;
      yaw = Math.atan2(dy, dx);
      pitch = Math.atan2(tz - (u.z + (R.height || 10) * (R.sc || 1) * 0.75), d);
      aimP = B.aim;
      aimP.x = t.x;
      aimP.y = t.y;
      aimP.z = tz;
    }
    const rl = this.reloadOf.get(u);
    I.dt = real;
    I.sprint = this.bots.get(u)?.sprintUntil > wt && u.v > 2;
    I.yaw = yaw;
    I.pitch = pitch;
    I.heading = u.heading;
    I.crouch = /CROUCH/.test(kind);
    I.ready = !!t && (wt - (B.fired.get(u) ?? -9) < BOT_RIG.ready || /ATTACK|FIRE/.test(kind) || !!(a && a.t === t && wt >= a.at));
    I.aimPoint = aimP;
    I.move = rl ? { kind: 'rocket', k: 1 - (rl - wt) / this.control.Rocket_Reload } : null;
    I.fadeTo = R.out ? 0 : 1;
    // Engaging someone: rifle up at the shoulder with the sight at the eye, standing or advancing.
    I.ads = I.ready;
    return I;
  }

  // Retract the chase camera before a wall cuts across the view of the vehicle.
  clearVehicleCamera(camera, vehicle, height) {
    if (!this.rocks) return;
    const position = camera.position;
    const distance = Math.hypot(position.x - vehicle.x, position.y - vehicle.y);
    const start = vehicle.z + height;
    const hit = this.rockCut({}, vehicle.x, vehicle.y, start, position.x, position.y, position.z);
    if (hit < 0) return;
    const fraction = Math.max(0, hit - (this.rocks.cell + camera.near * 2) / Math.max(distance, 1));
    position.x = vehicle.x + (position.x - vehicle.x) * fraction;
    position.y = vehicle.y + (position.y - vehicle.y) * fraction;
    position.z = start + (position.z - start) * fraction;
  }

  frameCore(real, cam) {
    const g = this.game,
      w = this.world,
      v = g.view;
    const P = this.P;
    this.realDt = real;
    this.groundHud?.makeRoom();
    this.gamepad(real);
    // (a player who sees the battle in a VR headset looks and aims with head and hand)
    const headset = g.headset?.isOn ? g.headset : null;
    headset?.look(this);
    // up in the space battle (see orbitlink.js): the land battle goes on undrawn and its deploy screen waits
    if (this.link?.inSpace) return;
    if (g.over && !this.ended) this.endStats();
    if ((this.benchN || this.game.setup.shooterNet?.spectator) && this.state !== 'alive') {
      this.panel.style.display = 'none';
      this.introUntil = 0;
      this.introAt = 1;
      if (this.watch(cam, real)) return;
    }
    // A ramp exit can transfer control to a soldier during roomFrame.
    // Read the body afterwards so that the exit frame uses its camera.
    if (this.state !== 'alive' && this.waves.inRoom()) {
      const forward = (held(this.keys, 'SCROLL_UP') ? 1 : 0) - (held(this.keys, 'SCROLL_DOWN') ? 1 : 0) + this.padMove.f;
      const sideways = (held(this.keys, 'SCROLL_RIGHT') ? 1 : 0) - (held(this.keys, 'SCROLL_LEFT') ? 1 : 0) + this.padMove.s;
      if (this.waves.roomFrame(cam, real, { f: Math.max(-1, Math.min(1, forward)), s: Math.max(-1, Math.min(1, sideways)) })) {
        this.lastCam = null;
        return;
      }
    }
    const b = this.body;
    if (this.state !== 'alive' || !b) {
      if (this.state === 'dead' && this.lastCam && w.time < this.deadAt + DEATH_CAM) {
        this.killCam(cam, real);
        return;
      }
      if (this.lastCam) {
        const at = this.fellAt || this.lastCam.p;
        v.x = at.x;
        v.y = at.y;
        v.dist = 460;
        v.pitch = 55 * (Math.PI / 180);
        this.lastCam = null;
      }
      if (this.state === 'deploy' && this.intro(cam, real)) return;
      this.setFov(cam, 55, 5);
      if (this.state === 'deploy' && !g.over && this.panel.style.display === 'none') this.openDeploy();
      return;
    }
    const k = this.keys,
      ride = this.rideQ,
      seat = this.seatOf();
    const M = this.padMove,
      f = Math.max(-1, Math.min(1, (held(k, 'SCROLL_UP') ? 1 : 0) - (held(k, 'SCROLL_DOWN') ? 1 : 0) + M.f)),
      s = Math.max(-1, Math.min(1, (held(k, 'SCROLL_RIGHT') ? 1 : 0) - (held(k, 'SCROLL_LEFT') ? 1 : 0) + M.s));
    const up = (held(k, 'SHOOTER_JUMP') ? 1 : 0) - (held(k, 'SHOOTER_CROUCH') ? 1 : 0);
    if (seat) {
      P.f = P.s = 0;
      P.fire = false;
      const lead = ride ? ride.members[0] : null,
        D = ride && ride.direct;
      if (D && lead) {
        if (D.lead !== lead) {
          D.lead = lead;
          D.slots.clear();
        }
        for (const m of ride.members) m.direct = D;
        D.turn = s;
        D.throttle = f;
        this.deployHint(ride, lead, f || s);
      }
      if (lead && lead.pilot === this.A) {
        const A = this.A;
        A.throttle = f;
        A.turn = s;
        A.up = up;
        A.yaw = this.yaw;
        A.pitch = this.pitch;
        A.boost = held(k, 'SHOOTER_SPRINT') && f > 0;
        if (lead.handling && !A.land) {
          const yawKeys = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
          lead.handling.input({ roll: s, yaw: yawKeys, faster: f > 0, slower: f < 0, boost: held(k, 'SHOOTER_SPRINT') }, real, null);
        } else if (P.dodge && !A.barrel) A.barrel = { t: 0, dir: s < 0 ? -1 : 1 };
      }
      P.dodge = false;
    } else {
      P.f = f;
      P.s = s;
      P.run = held(k, 'SHOOTER_SPRINT') || M.run;
      if (P.run && (P.f || P.s)) this.crouched = false;
      P.crouch = this.crouched;
      P.yaw = this.yaw;
      P.zoom = this.zoom;
    }
    const cy = Math.cos(this.yaw),
      sy = Math.sin(this.yaw),
      cp = Math.cos(this.pitch),
      sp = Math.sin(this.pitch);
    const d = _v.set(cy * cp, sy * cp, sp);
    if (!this.zoom || seat || this.melee) this.scopeIn = false;
    const scoped = !headset && !seat && this.zoom && (this.role === 'scout' || this.scopeIn),
      pk = this.ov ? this.ov.pull * this.ov.pull : 0,
      fp = !seat && (!this.third || scoped) && pk < 0.02 && !this.melee;
    {
      const r = Math.min(this.kickDebt, this.kickDebt * KICK.recover * real);
      this.pitch -= r;
      this.kickDebt -= r;
      this.dip *= Math.exp(-real * 9);
      if (this.smoothZ === null || Math.abs(b.z - this.smoothZ) > this.eye * 3) this.smoothZ = b.z;
      else this.smoothZ += (b.z - this.smoothZ) * Math.min(1, real * (b.z > this.smoothZ ? 14 : 22));
    }
    const moving = !seat && (b.v || 0) > 1 && P.h <= 0,
      running = moving && P.run && !this.zoom,
      hh = this.eye / 0.9;
    if (moving) this.bobPhase += real * (b.v || 0) * BOB.rate;
    const bobA = moving && this.cfg.bob ? hh * (running ? BOB.run : BOB.walk) * (this.zoom ? 0.35 : 1) : 0,
      bobZ = Math.abs(Math.sin(this.bobPhase)) * bobA - this.dip,
      bobX = Math.sin(this.bobPhase) * bobA * 0.6,
      bz = this.smoothZ ?? b.z;
    const artyV = seat && ride && !this.post && !this.netClient ? this.artyOf(ride) : null,
      artyOn = !!artyV && artyV.deployed,
      overWant = artyOn && this.cockpit,
      AB = (this.artyBlend ||= { raise: 0, over: 0, was: false });
    if (artyOn && !AB.was) this.flash(ownText('{key} for the artillery view', { key: this.keyText('DIRECT_VIEW') }));
    AB.was = artyOn;
    if (artyV) {
      const k = Math.min(1, real * ARTY_CAM.blend);
      AB.raise += ((artyOn ? 1 : 0) - AB.raise) * k;
      AB.over += ((overWant ? 1 : 0) - AB.over) * k;
    } else AB.raise = AB.over = 0;
    const A = this.artyView;
    if (overWant) this.artyControl(artyV);
    else if (A?.on) {
      A.on = false;
      this.pitch = A.saved;
    }
    if (AB.raise > 0.001) {
      const p = this.pitch - AB.raise * ARTY_CAM.tilt,
        c = Math.cos(p);
      d.set(cy * c, sy * c, Math.sin(p));
    }
    const inner = !artyOn && !!seat && !this.post && this.cockpit && pk < 0.02;
    if (inner) cam.position.copy(this.seatView(seat, d, real));
    else if (seat) {
      const top = this.heightOfSeat(seat),
        tall = !seat.structure && !seat.flies && !this.post && top > seat.hitRadius * RIDE_CAM.tall,
        big = seat.structure ? seat.hitRadius * 1.6 : seat.hitRadius * 4.5,
        back = Math.max(this.post ? 40 : 60, big, tall ? top * RIDE_CAM.back : 0) * (this.zoom ? 0.6 : 1) * (1 + pk * 1.8),
        side = tall ? top * RIDE_CAM.side : 0,
        pz = (tall ? seat.z + top * RIDE_CAM.lift : seat.z + Math.max(seat.aimZ || 0, seat.hitRadius * 0.8) + back * 0.12) + back * ARTY_CAM.lift * AB.raise;
      cam.position.set(seat.x - d.x * back + sy * side, seat.y - d.y * back - cy * side, pz - d.z * back);
    } else if (fp && this.big) {
      const G = this.big,
        want = bz + G.top * RIDE_CAM.eye + 1.5,
        ahead = G.len * RIDE_CAM.ahead,
        hc = Math.cos(b.heading),
        hs = Math.sin(b.heading);
      G.z = G.z === null || Math.abs(want - G.z) > G.top * 0.5 ? want : G.z + (want - G.z) * Math.min(1, real * RIDE_CAM.settle);
      cam.position.set(b.x + hc * ahead, b.y + hs * ahead, G.z);
    } else if (fp && this.rigLive && this.rig?.eyeOk) {
      const R = this.rig,
        e = this.cfg.bob ? R.eyeRel : R.eyeRelStill,
        a = b.heading + Math.PI / 2,
        c = Math.cos(a),
        s = Math.sin(a),
        k = R.sc || 1;
      cam.position.set(b.x + (e.x * c - e.y * s) * k, b.y + (e.x * s + e.y * c) * k, bz + e.z * k - this.dip);
    } else if (fp) {
      const h = this.eye / 0.9,
        back = h * FP_EYE.back,
        side = h * FP_EYE.right;
      const hn = this.twist.headNow,
        floor = hn > 0 ? bz + hn + this.eye * 0.03 + h * (FP_EYE.up + (P.crouch ? FP_EYE.crouchLift : 0)) : -Infinity,
        byBox = P.crouch ? bz + this.eye * 0.65 + h * FP_EYE.up : bz + this.eye + h * FP_EYE.up,
        off = Math.max(hn > 0 ? Math.min(byBox, floor + h * FP_EYE.headroom) : byBox, floor) - bz;
      this.fpZ = this.fpZ === undefined ? off : this.fpZ + (off - this.fpZ) * Math.min(1, real * 10);
      const ez = bz + this.fpZ;
      cam.position.set(b.x - cy * back + sy * (side + bobX), b.y - sy * back - cy * (side + bobX), ez + bobZ);
    } else if (this.big) {
      const G = this.big,
        back = Math.max(this.camBack, G.top * RIDE_CAM.back) * (this.zoom ? 0.6 : 1) * (1 + pk * 2.6),
        side = G.top * RIDE_CAM.side,
        pz = bz + G.top * RIDE_CAM.lift + pk * back * 0.5;
      cam.position.set(b.x - d.x * back + sy * side, b.y - d.y * back - cy * side, pz - d.z * back);
    } else {
      const back = this.camBack * (this.melee ? MELEE.cam : this.zoom ? 0.55 : 1) * (1 + pk * 2.6),
        side = this.eye * 0.35,
        pz = bz + this.eye * (P.crouch ? 0.75 : 1.05) + bobZ * 0.5 + pk * this.camBack * 1.2;
      cam.position.set(b.x - d.x * back + sy * side, b.y - d.y * back - cy * side, pz - d.z * back);
    }
    if (artyV && AB.over > 0.001) {
      const V = this.artyPose(artyV, real),
        e = AB.over * AB.over * (3 - 2 * AB.over);
      cam.position.lerp(V.p, e);
      d.lerp(V.d, e).normalize();
    } else if (this.artyView) this.artyView.fresh = true;
    if (this.shake > 0.01) {
      const m = this.shake * (inner ? 1.4 : 2.5);
      cam.position.x += (Math.random() - 0.5) * m;
      cam.position.y += (Math.random() - 0.5) * m;
      cam.position.z += (Math.random() - 0.5) * m;
    }
    this.shake *= Math.exp(-real * 8);
    if (!inner && seat && !seat.structure && !seat.flies && !this.post && !artyOn)
      this.clearVehicleCamera(cam, seat, this.heightOfSeat(seat));
    else if (!seat && this.big && !fp) this.clearVehicleCamera(cam, b, this.big.top);
    const floor = heightAt(w.terrain, cam.position.x, cam.position.y) + 2;
    if (cam.position.z < floor) cam.position.z = floor;
    const own = seat && this.ownHandling();
    if (own) own.view(cam, d, real, seat, w.terrain);
    else {
      cam.up.set(0, 0, 1);
      cam.lookAt(cam.position.x + d.x, cam.position.y + d.y, cam.position.z + d.z);
    }
    // First person dodge roll: the view dips and tilts with the roll instead of turning over.
    if (fp && this.rigLive && this.rig?.rollW > 0) {
      cam.rotateX(this.rig.camTilt.pitch);
      cam.rotateZ(this.rig.camTilt.roll);
    }
    {
      const boosting = !!seat && this.A.boost && this.rideQ && this.rideQ.members[0]?.pilot === this.A,
        want = this.zoom && !(this.melee && !seat) ? (scoped ? (this.role === 'scout' ? SCOPE.fov : SCOPE.rifleFov) : ZOOM_FOV * (this.cfg.fov / FOV)) : this.cfg.fov + (running ? SPRINT_FOV : 0) + (boosting ? BOOST.fov : 0);
      this.fovNow += (want - this.fovNow) * Math.min(1, real * 10);
      // (a craft with handling of its own frames its own view)
      if (own && own.fov > 0) this.setFov(cam, Math.round(own.fov * 10) / 10, own.near || 1);
      else this.setFov(cam, Math.round(this.fovNow * 10) / 10, fp || inner ? 0.3 : 1);
    }
    headset?.takeView(cam, d);
    b.holder.visible = !b.inside;
    this.eyeAt.copy(cam.position);
    this.pose(b, fp && !this.big);
    if (scoped) {
      b.holder.visible = false;
      this.rig?.hideProps();
    }
    this.isScoped = scoped;
    this.scopeEl.style.display = scoped ? 'block' : 'none';
    // the scope has its own crosshair
    this.cross.style.visibility = scoped ? 'hidden' : '';
    this.feedGround();
    if (w.time >= this.clutterAt) {
      this.clutterAt = w.time + CLUTTER.tick;
      this.clutter();
    }
    this.lockOn(real, d);
    if (overWant) this.aimHit = null;
    else this.aimRay(headset?.aimFrom.position ?? cam.position, d);
    this.targetHud();
    P.spot = this.aim;
    P.fire = !seat && this.fire;
    if (ride && ride.direct) {
      const L = this.artyOf(ride);
      ride.direct.target = L ? this.artyTarget(L) : this.aim;
      ride.direct.firing = this.fire;
    }
    if (this.gunD) {
      this.gunD.target = this.aim;
      this.gunD.firing = this.fire;
    }
    const at = seat || b;
    v.x = at.x;
    v.y = at.y;
    v.dist = 1300;
    (this.lastCam ||= { p: new THREE.Vector3(), q: new THREE.Quaternion() }).p.copy(cam.position);
    this.lastCam.q.copy(cam.quaternion);
    // The seat may be gone by the next frame. Pull clear of the explosion and smoke on aircraft deaths.
    this.lastCam.clearance = seat?.flies ? Math.max(45, (seat.hitRadius || 0) * 3) : 22;
    this.drawHud();
    this.drawTags(cam);
    this.groundHud?.drawOver();
  }

  pose(u, fp) {
    const T = this.twist,
      B = T.bone;
    if (T.head) {
      const s = fp ? 0.001 : 1;
      if (T.head.scale.x !== s) T.head.scale.setScalar(s);
    }
    const view = fp && !u.inside && T.mask && T.mask.size > 0;
    const isInHand = !!this.game.headset?.isOn,
      mask = view ? (isInHand ? T.handMask : T.mask) : null;
    if (mask !== u.inst.skinMask) {
      u.inst.skinMask = mask;
      u.inst.skinPin = view ? (isInHand && T.hand) || T.bone : null; // (what is hidden is folded away there)
      for (const o of T.rigid) o.visible = !view;
    }
    for (const L of T.live)
      if (L.bone.quaternion.equals(L.after)) {
        L.bone.quaternion.premultiply(_q2.copy(L.delta).invert());
        if (L.pos0 && L.bone.position.equals(L.pos1)) L.bone.position.copy(L.pos0);
      }
    T.live.length = 0;
    this.rigLive = false;
    if (this.rigPose(u, fp)) return;
    const base = u.anim && u.anim.anim;
    if (fp && base && T.head && !u.inside) {
      const heads = (T.heads ||= new Map());
      if (!heads.has(base)) {
        new AnimState(u.inst, base, { loop: true }).pose();
        u.holder.updateMatrixWorld(true);
        T.head.getWorldPosition(_hd);
        heads.set(base, _hd.z - u.holder.position.z);
        u.anim.pose();
      }
      T.headNow = heads.get(base);
    }
    if (!T.calib && T.muzzle && T.muzzle.parent && !u.inside) {
      const clip = animClip(u.type, 'ATTACKIDLE');
      if (clip) {
        new AnimState(u.inst, clip, { loop: true }).pose();
        u.inst.root.updateMatrixWorld(true);
        if (T.gunRoot) T.anchor = u.inst.bone('B_HAND_R') || u.inst.bone('B_HAND_L') || T.bone;
        T.barrel = this.barrelBone(T);
        T.barrel.getWorldQuaternion(_barrelQuat).invert();
        T.calib = { axis: new THREE.Vector3(Math.cos(u.heading), Math.sin(u.heading), 0).applyQuaternion(_barrelQuat) };
        if (T.gunRoot) T.gunRel = T.anchor ? new THREE.Matrix4().copy(T.anchor.matrixWorld).invert().multiply(T.gunRoot.matrixWorld) : null;
      }
    }
    if (T.overlay && !u.inside) {
      const S = T.swing && T.swing === this.swing ? T.swing : null,
        clip = S ? S.clip : animClip(u.type, 'ATTACKIDLE');
      if (clip) {
        if (!T.upper || T.upper.anim !== clip || T.upper.inst !== u.inst) {
          T.upper = new AnimState(u.inst, clip, { loop: !S });
          T.upper.bound = T.upper.bound.filter(b => !LOWER_BONES.test(b.bone.name));
        }
        if (S) T.upper.time = Math.max(0, Math.min(clip.duration - 1e-4, (this.world.time - S.t0) * S.rate));
        else T.upper.advance(this.realDt || 0);
        T.upper.pose();
      }
    }
    const yaw = u.inside ? 0 : T.want,
      pitch = u.inside ? 0 : T.pitch,
      rx = Math.sin(this.yaw),
      ry = -Math.cos(this.yaw);
    const bend = (bone, a, p, pivot = null) => {
      if (!bone || !bone.parent || (Math.abs(a) < 1e-3 && Math.abs(p) < 1e-3)) return;
      bone.parent.getWorldQuaternion(_q2);
      _pq.copy(_q2);
      _q2.invert();
      const delta = new THREE.Quaternion();
      if (Math.abs(p) >= 1e-3) delta.setFromAxisAngle(_ax.set(rx, ry, 0).applyQuaternion(_q2).normalize(), p);
      if (Math.abs(a) >= 1e-3) delta.multiply(_q.setFromAxisAngle(_ax.copy(_Z).applyQuaternion(_q2).normalize(), a));
      const pos0 = pivot ? bone.position.clone() : null;
      if (pivot) {
        bone.getWorldPosition(_bw);
        _off.copy(pivot).sub(_bw);
        _rot.copy(_off).applyQuaternion(_q.copy(_pq).multiply(delta).multiply(_q2));
        _bw.add(_off).sub(_rot);
        bone.position.copy(bone.parent.worldToLocal(_bw));
      }
      bone.quaternion.premultiply(delta);
      T.live.push({ bone, delta, after: bone.quaternion.clone(), pos0, pos1: pos0 ? bone.position.clone() : null });
    };
    const aimed = !u.inside && Math.abs(T.want) + Math.abs(T.pitch) + (T.overlay ? 1 : 0) > 1e-3;
    if (!aimed) {
      T.fixYaw *= 0.8;
      T.fixPitch *= 0.8;
    }
    const held = view && T.overlay && T.upper,
      chestYaw = yaw + (aimed ? T.fixYaw : 0),
      chestPitch = held ? pitch : pitch * (T.arms.length ? AIM_PITCH.chest : 1),
      gunPivot = (T.gunRoot || T.loose.length) && B ? (held ? _gpv.copy(this.eyeAt) : B.getWorldPosition(_gpv)) : null;
    bend(B, chestYaw, chestPitch, held ? this.eyeAt : null);
    const kick = T.kick;
    T.kick *= Math.exp(-(this.realDt || 0) * 14);
    const armPitch = (held ? 0 : pitch * AIM_PITCH.arms) + (u.inside ? 0 : T.raise || 0) + (aimed ? T.fixPitch : 0) + kick;
    const toss = u === this.body ? this.throwPitch() : 0;
    for (const arm of T.arms) if (!T.loose.includes(arm)) bend(arm, 0, armPitch + (arm === T.arms[0] ? toss : 0));
    if (gunPivot) for (const part of T.loose) bend(part, chestYaw, chestPitch + armPitch + (part.name === T.arms[0]?.name ? toss : 0), gunPivot);
    const pinned = T.overlay && T.gunRel && T.anchor && T.gunRoot.parent;
    if (pinned) {
      const G = T.gunRoot;
      T.anchor.updateWorldMatrix(true, false);
      G.parent.updateWorldMatrix(true, false);
      _gm.copy(G.parent.matrixWorld).invert().multiply(_gm2.multiplyMatrices(T.anchor.matrixWorld, T.gunRel));
      _gm.decompose(G.position, G.quaternion, _gs);
    } else if (gunPivot && T.gunRoot) bend(T.gunRoot, chestYaw, chestPitch + armPitch, gunPivot);
    const M = T.muzzle,
      G = M && (T.barrel || M.parent);
    if (aimed && G && G.isBone !== false) {
      M.getWorldPosition(_mz);
      if (T.calib) _barrelDir.copy(T.calib.axis).applyQuaternion(G.getWorldQuaternion(_barrelQuat));
      else _barrelDir.copy(_mz).sub(G.getWorldPosition(_gp));
      const ey = wrap(Math.atan2(_barrelDir.y, _barrelDir.x) - this.yaw),
        ep = Math.atan2(_barrelDir.z, Math.hypot(_barrelDir.x, _barrelDir.y)) - this.pitch - kick;
      if (T.calib && Math.abs(ey) < 1.4) T.fixYaw = Math.max(-FIX.yaw, Math.min(FIX.yaw, T.fixYaw - ey * 0.35));
      if (fp) {
        const C = this.game.camera;
        C.updateMatrixWorld();
        _ndc.copy(_mz).project(C);
        let err = _ndc.z < 1 ? _ndc.y - this.fpMuzzleY : 0;
        if (ep > FP_TILT.max) err = Math.max(err, (ep - FP_TILT.max) * 2);
        if (ep < FP_TILT.min) err = Math.min(err, (ep - FP_TILT.min) * 2);
        T.fixPitch = Math.max(-FIX.pitch, Math.min(FIX.pitch, T.fixPitch - err * 0.25));
      } else if (T.calib && Math.abs(ep) < 1.4) T.fixPitch = Math.max(-FIX.pitch, Math.min(FIX.pitch, T.fixPitch - ep * 0.3));
    }
    if (B || T.head || T.arms.length) u.inst.syncFromBones();
  }

  // Our own full-body animation for the player's soldier; false when the model cannot use it.
  rigPose(u, fp) {
    // Melee swings and the setting switch hand the body back to its clips with a crossfade.
    const soft = this.cfg.rig === false || this.melee;
    if (u.inside || this.big || u !== this.body || (soft && !(this.rig && this.rigFor === u && this.rig.w > 0))) {
      this.rig?.hideProps();
      return false;
    }
    if (this.rigFor !== u) {
      this.rig?.dispose();
      const idle = animClip(u.type, 'IDLE'),
        aim = animClip(u.type, 'ATTACKIDLE') || animClip(u.type, 'IDLE');
      if (!aim) return false;
      this.rigFor = u;
      this.rig = SoldierRig.fit(u, { idle, aim, height: this.eye / 0.9 });
    }
    const R = this.rig;
    if (!R) return false;
    const P = this.P,
      g = this.gun,
      w = this.world,
      t = w.time,
      ready = !!(this.fire || this.zoom || t - g.lastShot < 1.2 || this.nadeHeld),
      headset = this.game.headset?.isOn ? this.game.headset : null;
    R.solve({
      dt: this.realDt || 0,
      yaw: this.yaw,
      pitch: this.pitch,
      heading: u.heading,
      crouch: !!P.crouch,
      sprint: !!(P.run && P.f > 0 && !this.zoom && !this.fire && !headset),
      ads: !!this.zoom && !headset,
      ready,
      air: P.h > 0,
      fp,
      cam: headset?.gunFrom(R.reach * (R.sc || 1)) ?? this.game.camera,
      aimPoint: this.aim && !(this.aim.x === 0 && this.aim.y === 0) ? this.aim : null,
      move: this.rigMove(),
      roll: P.dash?.roll ? { k: P.dash.t / P.dash.dur, x: P.dash.x, y: P.dash.y } : null,
      dip: this.dip,
      ground: (x, y) => heightAt(w.terrain, x, y),
      fadeTo: soft ? 0 : 1
    });
    this.rigLive = fp && !soft && R.w > 0.5;
    u.inst.syncFromBones();
    return true;
  }

  // The keyframed move the rig plays now: grenade throw, rocket reload or power-cell swap.
  rigMove() {
    const t = this.world.time,
      g = this.gun;
    let M = this.rigM;
    if (M && t - M.t0 >= M.dur) M = this.rigM = null;
    const tk = (t - this.throwAt) / THROW.time;
    if (tk >= 0 && tk <= 1) return { kind: 'throw', k: tk };
    if (!M) {
      if (g.kind === 'ammo' && g.reloadAt) M = { kind: 'rocket', t0: g.reloadAt - this.control.Rocket_Reload, dur: this.control.Rocket_Reload };
      else if (g.kind === 'heat' && g.swapAt) M = { kind: 'cell', t0: g.swapAt - CELL_SWAP.time, dur: CELL_SWAP.time };
      else if (g.kind === 'heat' && g.hot) M = { kind: 'cell', t0: t, dur: HEAT.delay + Math.max(0.4, g.heat - HEAT.unlock) / (this.control.Cooling * 0.8) };
      this.rigM = M;
    }
    return M ? { kind: M.kind, k: (t - M.t0) / M.dur } : null;
  }

  barrelBone(T) {
    if (T.gunRoot !== T.muzzle || !T.anchor) return T.muzzle.parent;
    let held = null;
    T.anchor.traverse(bone => {
      if (!held && bone !== T.anchor && /GUN|WEAPON|RIFLE|BLASTER|PISTOL/i.test(bone.name)) held = bone;
    });
    return held || T.anchor;
  }

  endStats() {
    this.ended = true;
    this.panel.style.display = 'none';
    const g = this.game,
      w = this.world,
      won = g.fronts?.won ?? w.winner === g.myTeam,
      el = document.createElement('div');
    el.className = 'sh-end';
    el.innerHTML = `<div class="sh-panel sh-end-box"><div class="sh-head"><div class="sh-title"></div><div class="sh-sub"></div></div>
      <div class="sh-end-body"><div><div class="sh-label">${ownText('Reinforcements')}</div><div class="sh-end-graph"><canvas width="420" height="200"></canvas></div><div class="sh-end-you"></div><div class="sh-end-pl" style="margin-top:10px"></div></div>
      <div><div class="sh-label">${ownText('Top Soldiers')}</div><table class="sh-end-t sh-tbl"></table><div class="sh-label" style="margin-top:12px">${ownText('Awards')}</div><div class="sh-end-aw"></div></div></div>
      <div class="sh-foot"><div></div><button class="sh-btn sh-go">${ownText('Continue')}</button></div></div>`;
    el.querySelector('.sh-title').textContent = ownLine(this.endTitle) || (won ? ownText('Victory') : ownText('Defeat'));
    el.querySelector('.sh-sub').textContent = this.tickets ? this.teamTickets().map(e => `${e.label} ${e.t}`).join('   ') : g.factions.join('   ');
    el.querySelector('.sh-end-pl').replaceChildren(...this.rowsTable(this.playerTable()));
    el.querySelector('.sh-end-you').textContent = ownText('You: {kills} kills, {assists} assists, {heads} headshots, {vehicles} vehicles, {caps} captures, {deaths} deaths, score {matchScore}', { kills: this.kills, assists: this.assists, heads: this.stats.heads, vehicles: this.stats.vehicles, caps: this.caps, deaths: this.deaths, matchScore: this.matchScore });
    const rows = [...this.ledger.values()].sort((p, q) => q.kills + q.vkills * 2 + q.caps - (p.kills + p.vkills * 2 + p.caps)),
      t = el.querySelector('.sh-end-t');
    t.innerHTML = `<tr><th>${ownText('Name')}</th><th>${ownText('Kills')}</th><th>${ownText('Vehicles')}</th><th>${ownText('Captures')}</th></tr>`;
    for (const r of rows.slice(0, 5)) {
      const tr = document.createElement('tr');
      if (r.me) tr.className = 'me';
      for (const v of [r.name, r.kills, r.vkills, r.caps]) {
        const td = document.createElement('td');
        td.textContent = String(v);
        tr.appendChild(td);
      }
      if (r.side >= 0) tr.firstChild.style.color = w.ally(r.side, this.me) ? PAL.allySoft : PAL.enemySoft;
      t.appendChild(tr);
    }
    const best = key => rows.reduce((m, r) => (r[key] > (m ? m[key] : 0) ? r : m), null),
      aw = el.querySelector('.sh-end-aw'),
      list = [
        [ownText('Most kills'), best('kills'), 'kills'],
        [ownText('Vehicle hunter'), best('vkills'), 'vkills'],
        [ownText('Point taker'), best('caps'), 'caps']
      ];
    for (const [title, r, key] of list) {
      const d = document.createElement('div'),
        a = document.createElement('span'),
        v = document.createElement('span');
      a.textContent = title;
      v.textContent = r ? `${r.name} (${r[key]})` : '-';
      d.append(a, v);
      aw.appendChild(d);
    }
    const cv = el.querySelector('canvas'),
      x = cv.getContext('2d'),
      H = this.history.concat(this.tickets ? [[w.time, ...this.tickets]] : []);
    x.fillStyle = 'rgba(0,0,0,0.35)';
    x.fillRect(0, 0, cv.width, cv.height);
    if (H.length > 1) {
      const t0 = H[0][0],
        t1 = H[H.length - 1][0] || 1,
        top = Math.max(1, ...H.flatMap(r => r.slice(1)));
      for (const e of this.teamTickets()) {
        const s = e.side;
        x.strokeStyle = w.ally(s, this.me) || e.mine ? PAL.ally : PAL.enemy;
        x.lineWidth = 2.5;
        x.beginPath();
        H.forEach((r, i) => {
          const px = 10 + ((r[0] - t0) / Math.max(1e-3, t1 - t0)) * (cv.width - 20),
            py = cv.height - 10 - (r[s + 1] / top) * (cv.height - 20);
          if (i) x.lineTo(px, py);
          else x.moveTo(px, py);
        });
        x.stroke();
      }
    }
    el.querySelector('.sh-go').onclick = () => {
      el.remove();
      if (g.campaignOutcome) g.returnToGalaxy();
      else if (!g.menus?.open) g.toggleMenu?.();
    };
    document.body.appendChild(el);
    this.endEl = el;
    this.hud.style.display = 'none';
    this.panel.style.display = 'none';
    this.bigMap.style.display = 'none';
    this.introEl.style.display = 'none';
    if (this.ticketEl) this.ticketEl.style.display = 'none';
    if (document.pointerLockElement) document.exitPointerLock?.();
  }

  setFov(cam, fov, near) {
    if (cam.fov !== fov || cam.near !== near) {
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  }

  async loadGroundHud() {
    const [mode] = await modesWith('groundHud', this.game.setup);
    if (!mode) return;
    const { GroundHud } = await import('./groundhud.js'),
      hud = await GroundHud.create(this, mode);
    if (!this.disposed) this.groundHud = hud;
    else hud?.dispose();
  }

  // Whether the view of the player leaves this unit out: the own shuttle from inside, and the own soldier in a scope.
  hides(unit) {
    return (this.isScoped && unit === this.body) || this.waves.hides(unit);
  }

  // Whether the game draws this part of its HUD, not a mod's own in its place.
  drawsPart(part) {
    return !this.groundHud?.replaces(part);
  }

  dom() {
    const el = (tag, css, parent = document.body) => {
      const e = document.createElement(tag);
      if (css) e.style.cssText = css;
      parent.appendChild(e);
      return e;
    };
    eawSkin();
    if (!document.getElementById('shooter-css')) {
      const st = document.createElement('style');
      st.id = 'shooter-css';
      st.textContent = SHOOTER_CSS;
      document.head.appendChild(st);
    }
    this.hud = el('div', 'position:fixed;inset:0;pointer-events:none;z-index:40;display:none');
    this.hud.classList.add('sh-hud');
    this.cross = el('div', 'position:absolute;left:50%;top:50%;line-height:0', this.hud);
    this.cross.className = 'sh-cross';
    this.vhud = el('div', '', this.hud);
    this.vhud.className = 'sh-vhud';
    this.vhud.style.display = 'none';
    this.vhud.innerHTML =
      '<div class="sh-vh-n sh-ui-label"></div><div class="sh-vh-row"><span>Hull</span><div class="sh-meter"><i class="h"></i></div></div><div class="sh-vh-row s"><span>Shield</span><div class="sh-meter"><i class="s"></i></div></div><div class="sh-vh-row"><span>Weapon</span><div class="sh-meter"><i class="w"></i></div><b class="sh-vh-rd"></b></div><div class="sh-vh-info"></div><div class="sh-vh-warn"></div>';
    this.vhN = this.vhud.querySelector('.sh-vh-n');
    this.vhHull = this.vhud.querySelector('i.h');
    this.vhSh = this.vhud.querySelector('i.s');
    this.vhShRow = this.vhud.querySelector('.sh-vh-row.s');
    this.vhWp = this.vhud.querySelector('i.w');
    this.vhRd = this.vhud.querySelector('.sh-vh-rd');
    this.vhInfo = this.vhud.querySelector('.sh-vh-info');
    this.vhWarn = this.vhud.querySelector('.sh-vh-warn');
    this.tgtEl = el('div', '', this.hud);
    this.tgtEl.className = 'sh-tgt';
    this.tgtEl.innerHTML = '<div class="sh-tgt-n"></div><div class="sh-meter seg"><i></i></div><div class="sh-tgt-sh sh-meter thin"><i></i></div>';
    this.tgtN = this.tgtEl.querySelector('.sh-tgt-n');
    this.tgtHp = this.tgtEl.querySelector('.seg > i');
    this.tgtShRow = this.tgtEl.querySelector('.sh-tgt-sh');
    this.tgtSh = this.tgtShRow.querySelector('i');
    this.tgtU = null;
    this.tgtUntil = 0;
    this.scopeEl = el('div', '', document.body);
    this.scopeEl.className = 'sh-scope';
    this.wpnX = null;
    this.compass = el('canvas', '', this.hud);
    this.compass.className = 'sh-compass';
    this.compass.width = COMPASS.w;
    this.compass.height = COMPASS.h;
    this.controlsTip = el('div', '', this.hud);
    this.controlsTip.className = 'sh-ctl-tip';
    this.feedEl = el('div', '', this.hud);
    this.feedEl.className = 'sh-feed';
    this.annEl = el('div', '', document.body);
    this.annEl.className = 'sh-ann';
    this.bigMap = el('div', '', document.body);
    this.bigMap.className = 'sh-bigmap';
    this.bigMap.style.display = 'none';
    this.bigMap.innerHTML = `<div class="sh-panel sh-bigmap-box"><div class="sh-title">${ownText('Battlefield')}</div><canvas width="760" height="760"></canvas><div class="sh-maphint">${ownText('M to close')}</div></div>`;
    this.bigCv = this.bigMap.querySelector('canvas');
    this.introEl = el('div', '', document.body);
    this.introEl.className = 'sh-intro';
    this.introEl.style.display = 'none';
    this.vig = el('div', '', this.hud);
    this.vig.className = 'sh-vig';
    this.wpn = el('div', '', this.hud);
    this.wpn.className = 'sh-wpn';
    this.wpn.innerHTML = '<div class="sh-wpn-n sh-ui-label"></div><div class="sh-wpn-bar sh-meter"><i></i></div><div class="sh-wpn-s"></div>';
    this.wpnN = this.wpn.querySelector('.sh-wpn-n');
    this.wpnBar = this.wpn.querySelector('i');
    this.wpnS = this.wpn.querySelector('.sh-wpn-s');
    this.wpnS.dataset.label = ownText('Heat');
    this.wpnX = el('div', '', this.wpn);
    this.wpnX.className = 'sh-wpn-x sh-ui-label';
    this.mark = el('div', '', this.hud);
    this.mark.className = 'sh-hit';
    this.mark.innerHTML =
      '<svg viewBox="0 0 40 40" width="40" height="40"><path d="M6 6L15 15M34 6L25 15M6 34L15 25M34 34L25 25" fill="none" stroke-width="3.2" stroke-linecap="round"/></svg>';
    this.markPath = this.mark.querySelector('path');
    this.markShown = 0;
    this.arcs = [0, 1, 2, 3].map(() =>
      el(
        'div',
        'position:absolute;left:50%;top:50%;width:180px;height:180px;margin:-90px 0 0 -90px;border-radius:50%;border:5px solid transparent;border-top-color:rgba(255,40,30,.85);display:none',
        this.hud
      )
    );
    for (const arc of this.arcs) arc.className = 'sh-arc';
    this.bars = el('div', '', this.hud);
    this.bars.className = 'sh-me';
    this.name = el('div', '', this.bars);
    this.name.className = 'sh-me-n sh-ui-label';
    const row = el('div', '', this.bars);
    row.className = 'sh-me-row';
    this.hpNum = el('b', '', row);
    this.hpNum.className = 'sh-me-hp';
    const meters = el('div', '', row);
    meters.className = 'sh-me-meters';
    const bar = (cls, color) => {
      const o = el('div', '', meters);
      o.className = cls;
      return el('i', `width:100%;background:${color}`, o);
    };
    // Ten segments: a soldier takes ten blaster hits.
    this.hpBar = bar('sh-meter seg', '#eef3f8');
    this.shBar = bar('sh-meter thin', '#6cc8ff');
    this.shBar.parentElement.style.display = 'none';
    this.score = el('div', '', this.bars);
    this.score.className = 'sh-me-s sh-ui-label';
    this.hint = el('div', 'position:absolute;left:50%;top:62%;transform:translateX(-50%)', this.hud);
    this.hint.className = 'sh-hudtext sh-hint';
    this.tip = el('div', 'position:absolute;left:50%;top:86px;transform:translateX(-50%);white-space:nowrap', this.hud);
    this.tip.className = 'sh-hudtext sh-hint';
    this.credit = el('div', `position:absolute;right:28px;bottom:${28 + RADAR.size + 10}px;width:${RADAR.size}px;text-align:center`, this.hud);
    this.credit.className = 'sh-credit';
    this.radar = el(
      'canvas',
      `position:absolute;right:28px;bottom:28px;width:${RADAR.size}px;height:${RADAR.size}px`,
      this.hud
    );
    this.radar.className = 'sh-radar';
    this.radar.width = this.radar.height = RADAR.size;
    this.tagCv = el('canvas', 'position:absolute;inset:0;width:100%;height:100%', this.hud);
    this.cap = el('div', '', this.hud);
    this.cap.className = 'sh-cap';
    this.cap.innerHTML = '<div class="sh-cap-t sh-ui-label"></div><div class="sh-cap-bar sh-meter thin"><i></i></div>';
    this.capT = this.cap.querySelector('.sh-cap-t');
    this.capBar = this.cap.querySelector('i');
    this.abil = el('div', 'position:absolute;left:22px;bottom:122px;line-height:18px', this.hud);
    this.abil.className = 'sh-hudtext sh-abil';
    this.scoreEl = el('div', '');
    this.scoreEl.className = 'sh-board sh-panel';
    this.panel = el('div', '');
    this.panel.className = 'sh-deploy';
    this.panel.style.display = 'none';
    this.panel.innerHTML = `
      <div class="sh-frame sh-panel">
        <div class="sh-head"><div class="sh-title">${ownText('Deploy')}</div><div class="sh-sub"></div></div>
        <div class="sh-body">
          <div class="sh-mapbox"><div class="sh-mapwrap"><canvas class="sh-map" width="460" height="460"></canvas></div><div class="sh-maphint"></div></div>
          <div class="sh-side">
            <div class="sh-label sh-list-title"></div>
            <div class="sh-cards"></div>
            <div class="sh-detail">
              <div class="sh-portrait"></div>
              <div class="sh-dtext"><div class="sh-dname"></div><div class="sh-dkind"></div><div class="sh-stats"></div></div>
            </div>
            <div class="sh-foot"><div class="sh-status"></div><button class="sh-btn sh-ai">${ownText('Send In as AI')}</button><button class="sh-btn sh-go">${ownText('Deploy')}</button></div>
          </div>
        </div>
      </div>`;
    for (const ev of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu']) this.panel.addEventListener(ev, e => e.stopPropagation());
    const q = s => this.panel.querySelector(s);
    this.title = q('.sh-title');
    this.sub = q('.sh-sub');
    this.cardsTitle = q('.sh-list-title');
    this.mapHint = q('.sh-maphint');
    this.list = q('.sh-cards');
    this.mapCv = q('.sh-map');
    this.portrait = q('.sh-portrait');
    this.dname = q('.sh-dname');
    this.dkind = q('.sh-dkind');
    this.statBars = q('.sh-stats');
    this.wait = q('.sh-status');
    this.go = q('.sh-go');
    this.go.onclick = () => this.deploy();
    this.goAI = q('.sh-ai');
    this.goAI.title = ownText('Put this hero in the field under the control of your side, without playing it yourself');
    this.goAI.onclick = () => this.sendHeroAsAI();
    this.mapCv.addEventListener('mousedown', e => this.mapClick(e));
    this.mapCv.addEventListener('mousemove', e => {
      this.mapHover = this.mapPoint(e);
      const controls = this.link?.maps.deployLandControls;
      const marker = controls?.nearest(controls.point(e));
      this.mapCv.style.cursor = this.link?.maps.choosing || this.mapHover || (marker && controls.canTake(marker.unit)) ? 'pointer' : 'default';
    });
  }

  note(text) {
    this.tip.textContent = ownLine(text);
  }

  groundImage() {
    const ui = this.game.ui;
    if (!ui) return null;
    if (!ui.ground && ui.radarGround) ui.ground = ui.radarGround();
    return ui.ground || null;
  }

  mapFrame(cv = this.mapCv) {
    const g = this.game,
      lo = g.map.playMin || [0, 0],
      side = (g.terrain.size - 1) * 20,
      hi = g.map.playMax || [side, side],
      W = cv.width,
      span = Math.max(hi[0] - lo[0], hi[1] - lo[1]),
      k = W / span,
      ox = (W - (hi[0] - lo[0]) * k) / 2,
      oy = (W - (hi[1] - lo[1]) * k) / 2;
    return { lo, hi, k, ox, oy, W, side, X: x => ox + (x - lo[0]) * k, Y: y => W - oy - (y - lo[1]) * k };
  }

  mapPoint(e) {
    const r = this.mapCv.getBoundingClientRect(),
      F = this.mapFrame(),
      sx = ((e.clientX - r.left) / r.width) * F.W,
      sy = ((e.clientY - r.top) / r.height) * F.W;
    let best = null,
      bd = 26;
    for (const p of this.spawnSpots()) {
      const d = Math.hypot(F.X(p.x) - sx, F.Y(p.y) - sy);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  mapClick(e) {
    const p = this.mapPoint(e);
    if (!p) return;
    this.from = p;
    this.game.view.x = p.x;
    this.game.view.y = p.y;
    this.refreshDeploy(true);
  }

  drawMap(cv = this.mapCv, controls) {
    const big = cv !== this.mapCv,
      x = cv.getContext('2d'),
      F = this.mapFrame(this.mapCv),
      w = this.world,
      preview = this.link?.maps.surface,
      ground = preview || this.groundImage(),
      t = performance.now() / 1000,
      S = cv.width / F.W;
    controls?.begin(F.ox * S, F.oy * S, F.k * S, F.lo[0], F.hi[1], F.hi[0], F.lo[1]);
    x.setTransform(S, 0, 0, S, 0, 0);
    x.fillStyle = '#05080b';
    x.fillRect(0, 0, F.W, F.W);
    if (ground) {
      const C = 20;
      x.imageSmoothingEnabled = true;
      if (preview) x.drawImage(preview, F.ox, F.oy, F.W - 2 * F.ox, F.W - 2 * F.oy);
      else x.drawImage(ground, F.lo[0] / C, (F.side - F.hi[1]) / C, (F.hi[0] - F.lo[0]) / C, (F.hi[1] - F.lo[1]) / C, F.ox, F.oy, (F.hi[0] - F.lo[0]) * F.k, (F.hi[1] - F.lo[1]) * F.k);
      x.fillStyle = 'rgba(0,0,0,0.3)';
      x.fillRect(0, 0, F.W, F.W);
    }
    x.strokeStyle = 'rgba(255,255,255,0.06)';
    x.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const v = (F.W / 8) * i;
      x.beginPath();
      x.moveTo(v, 0);
      x.lineTo(v, F.W);
      x.moveTo(0, v);
      x.lineTo(F.W, v);
      x.stroke();
    }
    for (const u of w.units) {
      if (u.dead || u.inside || u.side < 0 || u.side === w.wild) continue;
      const ally = w.ally(u.side, this.me);
      x.fillStyle = ally ? `rgba(${PAL.allyRGB},0.9)` : `rgba(${PAL.enemyRGB},0.9)`;
      const px = F.X(u.x),
        py = F.Y(u.y);
      controls?.mark(u, px * S, py * S);
      if (u.structure) x.fillRect(px - 3, py - 3, 6, 6);
      else x.fillRect(px - 1.5, py - 1.5, soldier(u) ? 3 : 4.5, soldier(u) ? 3 : 4.5);
    }
    const mine = this.spawnSpots();
    for (const p of [...w.points, ...mine.filter(m => m.home || m.squad)]) {
      const px = F.X(p.x),
        py = F.Y(p.y),
        spawn = mine.includes(p),
        sel = p === this.from,
        hov = p === this.mapHover;
      if (spawn) {
        const r = sel ? 13 : hov ? 12 : 10;
        if (sel) {
          x.strokeStyle = `rgba(238,243,248,${0.5 + 0.5 * Math.sin(t * 5)})`;
          x.lineWidth = 2;
          x.beginPath();
          x.arc(px, py, r + 6 + 3 * Math.sin(t * 5), 0, Math.PI * 2);
          x.stroke();
        }
        // a drop zone under enemy anti-air: a dashed ring in the enemy's colour (outside the selection's pulse),
        // marked AA
        if (this.dropCover(p)?.guns) {
          x.strokeStyle = `rgba(${PAL.enemyRGB},0.95)`;
          x.lineWidth = 2.5;
          x.setLineDash([5, 4]);
          x.beginPath();
          x.arc(px, py, r + 11, 0, Math.PI * 2);
          x.stroke();
          x.setLineDash([]);
          x.fillStyle = `rgba(${PAL.enemyRGB},1)`;
          x.font = 'bold 9px Bahnschrift,"Segoe UI",sans-serif';
          x.textAlign = 'center';
          x.textBaseline = 'bottom';
          x.fillText('AA', px, py - r - 13);
        }
        x.fillStyle = sel ? '#eef3f8' : p.squad ? `rgba(${PAL.allyRGB},0.95)` : 'rgba(80,200,120,0.95)';
        x.strokeStyle = '#05080b';
        x.lineWidth = 2;
        x.beginPath();
        x.arc(px, py, r, 0, Math.PI * 2);
        x.fill();
        x.stroke();
        x.fillStyle = '#05080b';
        x.font = 'bold 12px Bahnschrift,"Segoe UI",sans-serif';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(p.home ? 'H' : p.squad ? 'S' + p.n : this.letterOf(p) || String(mine.indexOf(p) + 1), px, py + 0.5);
      } else {
        x.fillStyle = p.side < 0 ? 'rgba(190,190,190,0.85)' : w.ally(p.side, this.me) ? `rgba(${PAL.allyRGB},0.85)` : `rgba(${PAL.enemyRGB},0.9)`;
        x.beginPath();
        x.moveTo(px, py - 7);
        x.lineTo(px + 7, py);
        x.lineTo(px, py + 7);
        x.lineTo(px - 7, py);
        x.closePath();
        x.fill();
        if (p.reinforce) {
          x.fillStyle = '#05080b';
          x.font = 'bold 9px Bahnschrift,"Segoe UI",sans-serif';
          x.textAlign = 'center';
          x.textBaseline = 'middle';
          x.fillText(this.letterOf(p), px, py + 0.5);
        }
      }
    }
    if (big && this.body) {
      const b = this.body,
        px = F.X(b.x),
        py = F.Y(b.y),
        a = -this.yaw;
      x.save();
      x.translate(px, py);
      x.rotate(a);
      x.fillStyle = '#eef3f8';
      x.strokeStyle = '#05080b';
      x.lineWidth = 2;
      x.beginPath();
      x.moveTo(10, 0);
      x.lineTo(-6, 6);
      x.lineTo(-3, 0);
      x.lineTo(-6, -6);
      x.closePath();
      x.fill();
      x.stroke();
      x.restore();
    }
    const at = this.lastCam ? this.lastCam.p : null;
    if (at && this.state === 'dead') {
      x.strokeStyle = '#ff4a32';
      x.lineWidth = 2.5;
      const px = F.X(at.x),
        py = F.Y(at.y);
      x.beginPath();
      x.moveTo(px - 6, py - 6);
      x.lineTo(px + 6, py + 6);
      x.moveTo(px + 6, py - 6);
      x.lineTo(px - 6, py + 6);
      x.stroke();
    }
    const players = this.game.shooterNet?.playerUnits();
    if (players)
      for (const [u, p] of players) {
        if (u.dead) continue;
        const px = F.X(u.x),
          py = F.Y(u.y),
          ally = w.ally(u.side, this.me);
        this.playerMark(x, px, py, ally, 7);
        x.font = '700 12px Bahnschrift,"Segoe UI",sans-serif';
        x.textAlign = 'left';
        x.textBaseline = 'middle';
        const tw = x.measureText(p.n).width;
        x.fillStyle = 'rgba(8,10,14,0.8)';
        x.fillRect(px + 9, py - 9, tw + 10, 18);
        x.fillStyle = ally ? PAL.ally : PAL.enemy;
        x.fillRect(px + 9, py - 9, 3, 18);
        x.fillStyle = '#fff';
        x.fillText(p.n, px + 15, py);
      }
  }

  statsOf(c) {
    const w = this.world,
      t = c.unit,
      u = (c.hero && c.hero.members[0]) || w.units.find(x => !x.dead && x.type === t);
    const wp = u && u.weapon;
    return {
      health: u ? u.maxHealth : t.num('Tactical_Health', 0),
      fire: wp ? (wp.damage * Math.max(1, wp.pulses || 1)) / Math.max(0.1, wp.recharge || 1) : 0,
      range: u ? u.range : t.num('Targeting_Max_Attack_Distance', 0),
      speed: t.num('Max_Speed', 0)
    };
  }

  openDeploy() {
    if (this.world.planetary?.surface) return;
    this.panel.style.display = 'flex';
    this.link?.maps.resetDeployment();
    this.listKey = '';
    this.refreshDeploy(true);
  }

  chooseCard(card) {
    this.pick = card;
    this.refreshDeploy(true);
  }

  chooseSpot(spot) {
    this.from = spot;
    this.refreshDeploy(true);
  }

  refreshDeploy(force = false) {
    if (this.panel.style.display === 'none') return;
    const now = performance.now();
    if (now >= (this.mapAt || 0)) {
      this.mapAt = now + 50;
      this.drawMap(this.mapCv, this.link?.maps.deployLandControls);
    }
    if (!force && now < (this.panelAt || 0)) return;
    this.panelAt = now + 400;
    this.showParts();
    const w = this.world,
      g = this.game,
      cls = this.cards(),
      pts = this.spawnSpots(),
      heroOk = this.heroUnlocked(),
      { screens } = this;
    if (!this.pick || !cls.some(c => c.unit === this.pick.unit && c.vehicle === this.pick.vehicle)) this.pick = cls[0] || null;
    else this.pick = cls.find(c => c.unit === this.pick.unit && c.vehicle === this.pick.vehicle);
    if (!this.from || !pts.includes(this.from)) this.from = pts[0] || null;
    const key = cls.map(c => c.unit.name + c.cost + (c.vehicle ? 'v' : '')).join() + '|' + this.pick?.unit.name + '|' + heroOk;
    if (key !== this.listKey) {
      this.listKey = key;
      this.title.textContent = this.state === 'dead' ? (this.killerName ? screens.label('Killed_By', { name: this.killerName }) : screens.label('Killed')) : screens.label('Title');
      this.cardsTitle.textContent = screens.label('Cards');
      // with a battle overhead the two maps have hints of their own (orbitmaps.js)
      if (!this.link) this.mapHint.textContent = screens.label('Map_Hint');
      this.list.textContent = '';
      // Soldiers of one company (a platoon split into its soldiers) sit under its name.
      const mates = c => (c.hero || c.heroSpawn || c.vehicle ? 1 : cls.filter(x => x.company === c.company && !x.hero && !x.heroSpawn && !x.vehicle).length);
      let group = null;
      for (const c of cls) {
        const split = mates(c) > 1 ? c.company : null;
        if (split !== group && (split || group)) {
          const h = document.createElement('div');
          h.className = 'sh-group';
          if (split) h.textContent = this.nameOf(split);
          this.list.appendChild(h);
        }
        group = split;
        const b = document.createElement('button');
        const heroic = c.hero || c.heroSpawn;
        b.dataset.badge = heroic ? ownText('Hero') : ownText('Ride');
        b.className = 'sh-card' + (c === this.pick ? ' on' : '') + (heroic ? ' hero' : '') + (c.vehicle ? ' ride' : '') + (heroic && !heroOk ? ' locked' : '');
        const icon = this.iconOf(c.unit);
        b.innerHTML = `<div class="sh-icon"${icon ? ` style="background-image:url('${icon}')"` : ''}></div><div class="sh-cname"></div><div class="sh-cost"></div>`;
        b.querySelector('.sh-cname').textContent = this.cardLabel(c, cls);
        b.querySelector('.sh-cost').textContent = heroic ? (heroOk ? ownText('Hero') : screens.label('Hero_Cost', { points: this.heroAt })) : c.vehicle ? ownText('Vehicle') : this.tickets ? screens.label('Free') : ownText('{cost} credits', { cost: c.cost });
        b.onclick = () => {
          this.pick = c;
          this.refreshDeploy(true);
        };
        this.list.appendChild(b);
      }
      const c = this.pick;
      if (c) {
        const icon = this.iconOf(c.unit);
        this.portrait.style.backgroundImage = icon ? `url('${icon}')` : 'none';
        this.dname.textContent = this.cardLabel(c, cls);
        this.dkind.textContent = c.hero
          ? screens.describe('Hero_In_Field', 'Hero')
          : c.heroSpawn
            ? screens.describe('Hero')
            : c.vehicle
              ? screens.describe('Vehicle')
              : screens.describe(this.roleOf(c, cls), 'Soldier');
        const all = cls.map(x => this.statsOf(x)),
          mine = this.statsOf(c),
          rows = [
            [ownText('Health'), 'health'],
            [ownText('Firepower'), 'fire'],
            [ownText('Range'), 'range'],
            [ownText('Speed'), 'speed']
          ];
        this.statBars.textContent = '';
        for (const [label, key2] of rows) {
          const max = Math.max(1e-6, ...all.map(s => s[key2])),
            row = document.createElement('div');
          row.className = 'sh-stat';
          row.innerHTML = '<span></span><div class="sh-meter"><i></i></div>';
          row.querySelector('span').textContent = label;
          row.querySelector('i').style.width = `${Math.round((mine[key2] / max) * 100)}%`;
          this.statBars.appendChild(row);
        }
      }
    }
    const left = Math.ceil(this.readyAt - w.time),
      money = Math.floor(w.credits[this.me]);
    const out = this.tickets && this.tickets[this.me] <= 0;
    this.sub.textContent = `${this.sideName(this.me)}${this.tickets ? `  -  ${screens.label('Amount', { amount: this.tickets[this.me] })}` : ownText('  -  {money} credits', { money })}`;
    const pc = this.pick,
      locked = !!pc && (pc.hero || pc.heroSpawn) && !heroOk,
      free = !!pc && (pc.hero || pc.vehicle);
    if (now >= this.tipAt) {
      this.tipAt = now + 7000;
      this.tipN++;
      if (this.tipEl) this.tipEl.textContent = this.tipText();
    }
    if (!this.tipEl && this.go && this.go.parentElement) {
      const foot = this.go.parentElement;
      this.tipEl = document.createElement('div');
      this.tipEl.className = 'sh-tip';
      this.tipEl.textContent = this.tipText();
      foot.parentElement.insertBefore(this.tipEl, foot);
      const b = document.createElement('button');
      b.className = 'sh-btn sh-setbtn';
      b.textContent = ownText('Settings');
      b.onclick = () => this.openSettings();
      foot.insertBefore(b, this.goAI);
      if (this.ov?.on) {
        const t = document.createElement('button');
        t.className = 'sh-btn sh-setbtn';
        t.textContent = ownText('Tactical View');
        t.title = ownText('{key}: command your squads from the tactical view', { key: this.ov.key() });
        t.onclick = () => this.ov.keyPress();
        foot.insertBefore(t, b);
      }
    }
    if (g.setup.campaign?.orbital && this.tipEl && !g.spectator && !g.setup.shooterNet?.spectator) {
      this.planetaryDeploy ||= new PlanetaryDeploy(this);
      this.planetaryDeploy.update();
    }
    this.link?.maps.updateDeployment(!!pc && !out);
    const canSendAI = !!pc && !!pc.heroSpawn && !this.netClient;
    this.goAI.style.display = canSendAI ? '' : 'none';
    this.goAI.disabled = !canSendAI || locked || !this.from || this.spawning;
    const boarding = this.waves.waiting(this.me, 'me') || (this.netClient && this.waves.clientWait > performance.now());
    if (boarding) {
      const left = this.netClient ? Math.max(0, Math.ceil((this.waves.clientWait - performance.now()) / 1000)) : this.waves.launchIn(this.me);
      this.wait.textContent = left > 0 ? ownText('Boarding - shuttle launches in {left} s', { left }) : ownText('Boarding - shuttle launching');
      this.go.disabled = true;
      return;
    }
    const coverGuns = (!free && this.dropCover(this.from)?.guns) || 0;
    // a full-width line over the footer when the chosen drop zone is under enemy anti-air
    if (!this.coverEl && this.tipEl) {
      this.coverEl = document.createElement('div');
      this.coverEl.className = 'sh-tip sh-warn';
      this.tipEl.parentElement.insertBefore(this.coverEl, this.tipEl.nextSibling);
    }
    if (this.coverEl) {
      this.coverEl.style.display = coverGuns ? '' : 'none';
      this.coverEl.textContent = coverGuns ? ownText('Drop zone under fire (enemy anti-air guns: {coverGuns}): your shuttle may be shot down on the way in', { coverGuns }) : '';
    }
    this.wait.textContent = this.heroLanding
      ? ownText('Your hero is landing - you take command when they reach the ground')
      : w.planetary?.cutOff(this.me) && !free
      ? ownText('Orbit lost · No reinforcements. Use M to take over a surviving unit.')
      : out
      ? screens.label('No_Reinforcements')
      : locked
        ? screens.label('Hero_Locked', { points: this.heroAt, score: this.matchScore })
      : pc?.aiOnly
        ? ownText('This hero cannot be played on foot - send them in as AI')
      : left > 0
        ? ownText('Ready in {left} s', { left })
        : this.pick && !this.tickets && !this.pick.hero && money < this.pick.cost
          ? ownText('Not enough credits')
          : !this.from && !free
            ? ownText('Hold a reinforcement point to spawn')
            : this.from?.squad && !free
              ? ownText('Spawn with squad {n} - press Enter or Deploy', { n: this.from.n })
              : screens.label('Ready');
    this.go.disabled = !!this.heroLanding || !!pc?.aiOnly || out || locked || left > 0 || !this.pick || (!this.from && !free) || (!this.tickets && !this.pick?.hero && money < (this.pick?.cost || 0));
  }

  iconOf(t) {
    const n = t.str('Icon_Name');
    return n ? iconUrl(n) : '';
  }

  // How far from the middle of the screen a shot can go, in points of the screen.
  get spreadOnScreen() {
    const focal = innerHeight / 2 / Math.tan((this.game.camera.fov * Math.PI) / 360);
    return this.rideQ ? 8 : Math.tan(this.spread) * focal;
  }

  drawHud() {
    const b = this.body,
      now = performance.now(),
      ride = this.rideQ,
      u = ride ? ride.members[0] : b;
    if (!u) return;
    this.name.textContent = this.nameOf(u.type);
    const tip = `<b>${this.keyText('SHOOTER_CONTROLS')}</b> ${ownText('Show controls')}`;
    if (this.controlsTip.innerHTML !== tip) this.controlsTip.innerHTML = tip;
    const hpK = Math.max(0, Math.min(1, u.health / (u.maxHealth || 1))),
      low = hpK < 0.3,
      hpT = String(Math.ceil(Math.max(0, u.health)));
    this.hpBar.style.width = `${hpK * 100}%`;
    this.hpBar.style.background = low ? PAL.enemy : '#eef3f8';
    if (this.hpNum.textContent !== hpT) this.hpNum.textContent = hpT;
    this.hpNum.classList.toggle('low', low);
    const sh = u.maxShield > 0;
    this.shBar.parentElement.style.display = sh ? 'block' : 'none';
    if (sh) this.shBar.style.width = `${Math.max(0, Math.min(1, u.shield / u.maxShield)) * 100}%`;
    this.showParts();
    this.score.textContent = this.screens.label('Score', { kills: this.kills, deaths: this.deaths, score: this.matchScore });
    this.credit.textContent = this.tickets ? `${this.screens.label('Reinforcements')} ${this.tickets[this.me]}` : ownText('Credits {credits}', { credits: Math.floor(this.world.credits[this.me]) });
    {
      const hit = Math.max(this.hitUntil, this.killUntil, this.headUntil);
      if (hit !== this.markShown && now < hit) {
        this.markShown = hit;
        this.mark.classList.remove('pop');
        void this.mark.offsetWidth;
        this.mark.classList.add('pop');
      }
      const on = now < hit;
      this.mark.style.opacity = on ? '1' : '0';
      this.markPath.style.stroke = now < this.killUntil ? '#ff4a32' : now < this.headUntil ? '#ffd23a' : '#ffffff';
      this.mark.classList.toggle('kill', now < this.killUntil);
    }
    if (this.drawsPart('Reticle')) this.drawReticle(this.spreadOnScreen);
    const marks = this.hurtMarks;
    for (let i = 0; i < this.arcs.length; i++) {
      const m = marks[i],
        a = this.arcs[i],
        age = m ? (now - m.at) / 1000 : 9;
      if (age > 1.2 || !m.from || m.from.x === undefined) {
        a.style.display = 'none';
        continue;
      }
      const rel = Math.atan2(m.from.y - u.y, m.from.x - u.x) - this.yaw;
      a.style.display = 'block';
      a.style.opacity = String(Math.max(0, 1 - age / 1.2));
      a.style.transform = `rotate(${-rel}rad)`;
    }
    this.drawAbilities();
    this.drawWeapon(now, u);
    this.drawVehicleHud(now);
    if (this.drawsPart('Compass')) this.drawCompass(u);
    this.drawFeed(now);
    if (!this.link && this.bigMap.style.display !== 'none' && now >= (this.bigAt || 0)) {
      this.bigAt = now + 100;
      this.drawMap(this.bigCv);
    }
    this.drawCapture(u);
    if (now >= this.radarAt) {
      this.radarAt = now;
      if (this.drawsPart('Radar')) this.drawRadar(u);
      if (this.scoreEl.style.display === 'block') this.drawBoard();
    }
    const locked = this.padActive || document.pointerLockElement === this.canvas();
    let hint = this.healing ? ownText('Healing') : '';
    if (this.post && !this.post.dead) hint = ownText('{key}: leave {name}', { key: this.keyText('SHOOTER_ENTER'), name: this.nameOf(this.post.type) });
    if (locked && !ride && !this.post && b) {
      for (const q of this.crewed) {
        const v = q.members[0];
        if (v && !q.crew.in && this.mayTake('Vehicle') && this.world.ally(q.side, this.me) && Math.hypot(v.x - b.x, v.y - b.y) - v.hitRadius < 45) {
          hint = ownText('{key}: get in {name}', { key: this.keyText('SHOOTER_ENTER'), name: this.nameOf(v.type) });
          break;
        }
        if (v && q.crew.in && !q.crew.gunner && this.mayTake('Gunner') && this.world.ally(q.side, this.me) && v.guns && v.guns.length && Math.hypot(v.x - b.x, v.y - b.y) - v.hitRadius < 45) {
          hint = ownText('{key}: man the guns of {name}', { key: this.keyText('SHOOTER_ENTER'), name: this.nameOf(v.type) });
          break;
        }
      }
      if (!hint && this.mayTake('Building'))
        for (const h of this.world.units)
          if (!h.dead && h.slots && this.world.ally(h.side, this.me) && this.near(h, 60) && canGarrison(this.world, b.squad, h)) {
            hint = ownText('{key}: go into {name}', { key: this.keyText('SHOOTER_ENTER'), name: this.nameOf(h.type) });
            break;
          }
    }
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
  }

  drawTags(cam) {
    const players = this.game.shooterNet ? this.game.shooterNet.playerUnits() : null;
    const cv = this.tagCv,
      w = this.world,
      dpr = Math.min(2, window.devicePixelRatio || 1),
      W = Math.round(innerWidth * dpr),
      H = Math.round(innerHeight * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const x = cv.getContext('2d');
    x.clearRect(0, 0, W, H);
    const b = this.body,
      seat = this.seatOf(),
      at = cam.position,
      R = ALLY_TAGS.range;
    cam.updateMatrixWorld();
    if (this.drawsPart('Aim_Aids')) this.drawAimAids(x, cam, dpr);
    if (!this.drawsPart('Marks')) return;
    for (const p of w.points) {
      if (!p.reinforce) continue;
      const d = Math.hypot(p.x - at.x, p.y - at.y),
        fade = Math.min(1, Math.max(0, (d - MARKERS.fade * 0.5) / MARKERS.fade));
      if (fade <= 0.02) continue;
      _ndc.set(p.x, p.y, (p.z || heightAt(w.terrain, p.x, p.y)) + 70).project(cam);
      if (_ndc.z > 1 || _ndc.z < -1 || Math.abs(_ndc.x) > 1 || Math.abs(_ndc.y) > 1) continue;
      const px = (_ndc.x * 0.5 + 0.5) * W,
        py = (-_ndc.y * 0.5 + 0.5) * H,
        r = 12 * dpr,
        own = p.side >= 0 && w.ally(p.side, this.me),
        col = p.side < 0 ? '190,190,190' : own ? PAL.allyRGB : PAL.enemyRGB,
        busy = p.taker !== -1,
        pulse = busy ? 0.55 + 0.45 * Math.sin(performance.now() / 160) : 1;
      x.globalAlpha = fade * 0.95;
      x.fillStyle = `rgba(8,10,14,0.75)`;
      x.beginPath();
      x.arc(px, py, r, 0, Math.PI * 2);
      x.fill();
      x.lineWidth = 2.5 * dpr;
      x.strokeStyle = `rgba(${col},${pulse})`;
      x.stroke();
      if (busy) {
        x.strokeStyle = p.taker >= 0 && w.ally(p.taker, this.me) ? `rgba(${PAL.allyRGB},1)` : `rgba(${PAL.enemyRGB},1)`;
        x.beginPath();
        x.arc(px, py, r + 3 * dpr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.progress));
        x.stroke();
      }
      x.fillStyle = `rgb(${col})`;
      x.font = `bold ${13 * dpr}px Arial,sans-serif`;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(this.letterOf(p), px, py + dpr);
      x.font = `${10 * dpr}px Arial,sans-serif`;
      x.fillStyle = 'rgba(232,220,184,0.85)';
      x.fillText(`${Math.round(d / 8)} m`, px, py + r + 9 * dpr);
    }
    x.globalAlpha = 1;
    for (const T of this.teams) {
      const L = T.lead;
      if (!L || L.dead || L.inside || !this.world.ally(T.side, this.me) || !T.role) continue;
      const d = Math.hypot(L.x - at.x, L.y - at.y);
      if (d > SQUAD_ICON.reach || d < 30) continue;
      _ndc.set(L.x, L.y, L.z + this.heightOf(L) * SQUAD_ICON.up + 4).project(cam);
      if (_ndc.z > 1 || Math.abs(_ndc.x) > 1 || Math.abs(_ndc.y) > 1) continue;
      x.globalAlpha = Math.min(1, Math.max(0.35, 1.2 - d / SQUAD_ICON.reach));
      this.squadBadge(x, (_ndc.x * 0.5 + 0.5) * W, (-_ndc.y * 0.5 + 0.5) * H, T, SQUAD_ICON.size * dpr, dpr);
    }
    x.globalAlpha = 1;
    x.fillStyle = `rgba(${PAL.friendRGB},0.95)`;
    x.strokeStyle = 'rgba(0,0,0,0.75)';
    x.lineWidth = 1.5 * dpr;
    for (const u of w.units) {
      if (u.dead || u.inside || u.holder?.visible === false || u.structure || u === b || u === seat || u.side < 0 || !w.ally(u.side, this.me) || !(u.speed > 0)) continue;
      const dx = u.x - at.x,
        dy = u.y - at.y;
      if (dx * dx + dy * dy > R * R) continue;
      const top = soldier(u) ? this.heightOf(u) * 1.15 : Math.max(u.aimZ || 0, u.hitRadius || 8) * 1.3;
      _ndc.set(u.x, u.y, u.z + top).project(cam);
      if (_ndc.z > 1 || _ndc.z < -1 || Math.abs(_ndc.x) > 1.05 || Math.abs(_ndc.y) > 1.05) continue;
      const d = Math.sqrt(dx * dx + dy * dy),
        r = Math.max(ALLY_TAGS.min, ALLY_TAGS.size * (1 - (d / R) * 0.5)) * dpr,
        px = (_ndc.x * 0.5 + 0.5) * W,
        py = (-_ndc.y * 0.5 + 0.5) * H;
      x.beginPath();
      x.arc(px, py, r, 0, Math.PI * 2);
      x.fill();
      x.stroke();
      if (d < MARKERS.names && !players?.has(u)) {
        x.font = `${10 * dpr}px Arial,sans-serif`;
        x.textAlign = 'center';
        x.textBaseline = 'bottom';
        x.fillStyle = 'rgba(150,240,170,0.9)';
        x.fillText(this.nameFor(u), px, py - r - 2 * dpr);
        x.fillStyle = `rgba(${PAL.friendRGB},0.95)`;
      }
    }
    if (players && players.size) this.drawPlayerTags(x, cam, at, players, W, H, dpr);
  }

  drawPlayerTags(x, cam, at, players, W, H, dpr) {
    const w = this.world,
      b = this.body;
    for (const [u, p] of players) {
      if (u.dead || (u.holder?.visible === false && !p.seat)) continue;
      const ally = w.ally(u.side, this.me),
        dx = u.x - at.x,
        dy = u.y - at.y,
        d = Math.hypot(dx, dy);
      if (ally ? d > PLAYER_TAG.reach : d > PLAYER_TAG.foeReach || !b || b.dead || !this.sees(b, u)) continue;
      const top = soldier(u) ? this.heightOf(u) * 1.15 : Math.max(u.aimZ || 0, u.hitRadius || 8) * 1.4;
      _ndc.set(u.x, u.y, u.z + top).project(cam);
      if (_ndc.z > 1 || _ndc.z < -1) continue;
      let px = (_ndc.x * 0.5 + 0.5) * W,
        py = (-_ndc.y * 0.5 + 0.5) * H;
      const off = Math.abs(_ndc.x) > 1 || Math.abs(_ndc.y) > 1;
      if (off && !ally) continue;
      const pad = PLAYER_TAG.edge * dpr;
      px = Math.max(pad, Math.min(W - pad, px));
      py = Math.max(pad, Math.min(H - pad, py));
      const col = ally ? PAL.allyRGB : PAL.enemyRGB,
        k = Math.max(0.75, 1 - (d / PLAYER_TAG.reach) * 0.4),
        fs = Math.round(PLAYER_TAG.font * k * dpr),
        label = p.n + (ally && d > PLAYER_TAG.showDist ? `  ${Math.round(d / 8)} m` : '');
      x.font = `700 ${fs}px Arial,sans-serif`;
      const tw = x.measureText(label).width,
        bw = tw + 14 * dpr,
        bh = fs + 8 * dpr,
        cy = py - 12 * dpr - bh / 2;
      x.globalAlpha = off ? 0.75 : 1;
      x.fillStyle = 'rgba(8,10,14,0.78)';
      x.strokeStyle = `rgba(${col},0.95)`;
      x.lineWidth = 1.5 * dpr;
      x.beginPath();
      x.rect(px - bw / 2, cy - bh / 2, bw, bh);
      x.fill();
      x.stroke();
      x.fillStyle = `rgba(${col},0.95)`;
      x.fillRect(px - bw / 2, cy - bh / 2, 3 * dpr, bh);
      x.fillStyle = '#fff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(label, px + 1.5 * dpr, cy + dpr);
      x.fillStyle = `rgba(${col},0.95)`;
      x.beginPath();
      x.moveTo(px - 8 * dpr, py - 11 * dpr);
      x.lineTo(px + 8 * dpr, py - 11 * dpr);
      x.lineTo(px, py - 2 * dpr);
      x.closePath();
      x.fill();
      x.globalAlpha = 1;
    }
  }

  playerMark(x, px, py, ally, r) {
    x.fillStyle = ally ? PAL.ally : PAL.enemy;
    x.strokeStyle = '#fff';
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(px, py - r * 1.3);
    x.lineTo(px + r, py + r * 0.9);
    x.lineTo(px - r, py + r * 0.9);
    x.closePath();
    x.fill();
    x.stroke();
  }

  drawWeapon(now, u) {
    const g = this.gun,
      b = this.body,
      seat = this.rideQ || this.gunQ;
    this.wpn.style.display = seat ? 'none' : '';
    if (!seat) {
      if (this.wpnN.textContent !== g.name) this.wpnN.textContent = g.name || '';
      if (this.melee && b && b.weapon) {
        const S = this.swing,
          wp = b.weapon,
          k = S ? 1 - (S.end - this.world.time) / Math.max(0.01, S.end - S.t0) : 1 - Math.max(0, wp.cooldown) / Math.max(0.05, wp.recharge || 1);
        this.wpnBar.style.width = `${Math.round(Math.max(0, Math.min(1, k)) * 100)}%`;
        this.wpnBar.style.background = S && S.last ? '#ffa040' : '';
        const t = S ? (S.last ? ownText('FINISHER') : ownText('COMBO {hit}', { hit: S.idx + 1 })) : b.blockBoost ? ownText('GUARD') : ownText('READY');
        if (this.wpnS.textContent !== t) this.wpnS.textContent = t;
        this.wpn.classList.remove('hot', 'heat');
      } else if (g.kind === 'heat') {
        this.wpnBar.style.width = `${Math.round(g.heat * 100)}%`;
        this.wpnBar.style.background = g.hot ? '#ff4a32' : g.heat > 0.7 ? '#ffa040' : '';
        const t = g.hot ? ownText('OVERHEATED') : g.swapAt ? ownText('SWAPPING CELL') : `${Math.round(g.heat * 100)}%`;
        if (this.wpnS.textContent !== t) this.wpnS.textContent = t;
        this.wpn.classList.toggle('hot', g.hot);
        this.wpn.classList.toggle('heat', !g.hot && !g.swapAt);
      } else {
        const R = g.reloadAt ? 1 - Math.max(0, g.reloadAt - this.world.time) / this.control.Rocket_Reload : 0;
        this.wpnBar.style.width = `${Math.round((g.reloadAt ? R : g.ammo / Math.max(1, g.max)) * 100)}%`;
        this.wpnBar.style.background = g.reloadAt ? '#ffa040' : g.ammo ? '' : '#ff4a32';
        const t = g.reloadAt ? ownText('RELOADING') : `${g.ammo} / ${g.max}${g.ammo < g.max && this.healing ? ownText('  restocking') : ''}`;
        if (this.wpnS.textContent !== t) this.wpnS.textContent = t;
        this.wpn.classList.toggle('hot', !g.ammo && !g.reloadAt);
        this.wpn.classList.remove('heat');
      }
      const extra = this.melee
        ? ownText('Click to swing, hold to chain a combo, right mouse to guard')
        : this.role === 'trooper' && this.nadeW
          ? ownText('Thermal detonators {nades} / {Grenades}  ({key})', { nades: this.nades, Grenades: this.control.Grenades, key: this.keyText('SHOOTER_GRENADE') })
          : this.role === 'rocket'
            ? this.lockK >= 1
              ? ownText('Target locked')
              : ownText('Aim at a vehicle to lock on')
            : this.role === 'scout'
              ? ownText('Right mouse for the scope')
              : this.role === 'hero'
                ? ownText('Hero - kills restore health')
                : '';
      if (this.wpnX && this.wpnX.textContent !== extra) this.wpnX.textContent = extra;
    }
    const real = Math.min(0.1, (now - (this.hudAt || now)) / 1000);
    this.hudAt = now;
    this.pain = Math.max(0, this.pain - real * 0.9);
    const low = b && b.maxHealth > 0 ? 1 - b.health / b.maxHealth : 0,
      v = Math.min(1, this.pain + Math.max(0, low - 0.6) * 1.2);
    this.vig.style.opacity = v.toFixed(3);
    if (b && b.health < b.maxHealth * 0.3 && now >= this.beatAt) {
      this.beatAt = now + 900;
      this.sfx('beat');
    }
  }

  drawCompass(at) {
    const c = this.compass,
      x = c.getContext('2d'),
      W = COMPASS.w,
      H = COMPASS.h,
      span = COMPASS.span,
      w = this.world,
      toX = a => W / 2 - (wrap(a - this.yaw) / span) * W;
    x.clearRect(0, 0, W, H);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180,
        px = toX(a);
      if (px < 0 || px > W) continue;
      const card = { 90: 'N', 0: 'E', 270: 'S', 180: 'W' }[deg];
      if (card) {
        x.fillStyle = '#eef3f8';
        x.font = COMPASS.font;
        x.fillText(card, px, H / 2 + 2);
      } else {
        x.fillStyle = deg % 45 ? 'rgba(238,243,248,0.35)' : 'rgba(238,243,248,0.7)';
        x.fillRect(px - 0.5, deg % 45 ? H - 7 : H - 11, 1, deg % 45 ? 5 : 9);
      }
    }
    for (const p of w.points) {
      if (!p.reinforce) continue;
      const px = toX(Math.atan2(p.y - at.y, p.x - at.x));
      if (px < 8 || px > W - 8) continue;
      x.fillStyle = p.side < 0 ? '#bbb' : w.ally(p.side, this.me) ? PAL.ally : PAL.enemy;
      x.font = COMPASS.small;
      x.fillText(this.letterOf(p), px, 7);
    }
    const now = performance.now();
    for (const m of this.hurtMarks) {
      if (now - m.at > 2500 || !m.from || m.from.x === undefined) continue;
      const px = toX(Math.atan2(m.from.y - at.y, m.from.x - at.x));
      if (px < 4 || px > W - 4) continue;
      x.fillStyle = 'rgba(255,60,40,0.9)';
      x.beginPath();
      x.moveTo(px, H - 2);
      x.lineTo(px - 5, H - 10);
      x.lineTo(px + 5, H - 10);
      x.fill();
    }
    x.fillStyle = '#eef3f8';
    x.beginPath();
    x.moveTo(W / 2 - 4, 0);
    x.lineTo(W / 2 + 4, 0);
    x.lineTo(W / 2, 5);
    x.fill();
  }

  drawFeed(now) {
    const live = this.feed.filter(f => now - f.at < MARKERS.feedLife * 1000);
    if (live.length !== this.feed.length) {
      this.feed = live;
      this.feedDirty = true;
    }
    if (this.feedDirty) {
      this.feedDirty = false;
      const w = this.world,
        tint = s => (s < 0 ? '#bbb' : w.ally(s, this.me) ? PAL.allySoft : PAL.enemySoft);
      this.feedEl.textContent = '';
      for (const f of this.feed) {
        const row = document.createElement('div');
        row.className = 'sh-feed-row' + (f.mine ? ' mine' : '');
        const a = document.createElement('span'),
          k = document.createElement('i'),
          v = document.createElement('span');
        a.textContent = f.a || ownText('Unknown');
        a.style.color = tint(f.as);
        k.textContent = '\u2715';
        v.textContent = f.v;
        v.style.color = tint(f.vs);
        row.append(a, k, v);
        this.feedEl.appendChild(row);
      }
    }
    const ann = this.announces.filter(a => now - a.at < 4000);
    if (ann.length !== this.announces.length || this.annDirty) {
      this.announces = ann;
      this.annDirty = false;
      this.annEl.textContent = '';
      for (const a of ann) {
        const d = document.createElement('div');
        d.className = 'sh-ann-row ' + a.tone;
        d.textContent = a.text;
        this.annEl.appendChild(d);
      }
    }
  }

  drawCapture(at) {
    const w = this.world,
      g = this.game;
    let pt = null,
      bd = Infinity;
    for (const p of w.points) {
      if (p.locked) continue;
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d <= (p.radius || 100) * 1.15 && d < bd) {
        bd = d;
        pt = p;
      }
    }
    if (!pt) {
      if (this.cap.style.display !== 'none') this.cap.style.display = 'none';
      return;
    }
    this.cap.style.display = 'block';
    const name = s => (s >= 0 ? this.sideName(s) : ownText('Neutral')),
      kind = pt.reinforce ? ownText('Reinforcement point') : ownText('Capture point'),
      mine = pt.side >= 0 && w.ally(pt.side, this.me);
    let text, fill, color;
    if (pt.taker === -1) {
      text = `${kind} - ${pt.side >= 0 ? ownText('held by ') + name(pt.side) : 'neutral'}`;
      fill = pt.side >= 0 ? 1 : 0;
      color = pt.side < 0 ? '#9a9a9a' : mine ? PAL.friend : PAL.enemy;
    } else if (pt.taker >= 0) {
      const us = w.ally(pt.taker, this.me);
      text = `${kind} - ${us ? 'capturing' : name(pt.taker) + ownText(' capturing')}`;
      fill = Math.min(1, pt.progress);
      color = us ? PAL.friend : PAL.enemy;
    } else {
      text = ownText('{kind} - contested', { kind });
      fill = Math.min(1, pt.progress);
      color = '#ffd76a';
    }
    if (this.capT.textContent !== text) this.capT.textContent = text;
    this.capBar.style.width = `${Math.round(fill * 100)}%`;
    this.capBar.style.background = color;
  }

  // The abilities the player has a key for.
  get shownAbilities() {
    const sq = this.rideQ || (this.body && this.body.squad);
    return sq ? sq.abilities.filter(a => !/^(SELL|SPREAD_OUT)$/.test(a.def.kind)).slice(0, 3) : [];
  }

  abilityName(state) {
    return ownText(state.def.kind.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase()));
  }

  drawAbilities() {
    const text = this.shownAbilities
      .map((st, i) => {
        const name = this.abilityName(st);
        const left = st.waitExit ? ownText(' (in use)') : st.cooldown > 0 ? ` (${Math.ceil(st.cooldown)} s)` : st.active ? ownText(' (on)') : '';
        return `${this.keyText('SHOOTER_ABILITY_' + (i + 1))}  ${name}${left}`;
      })
      .join('\n');
    if (this.abilText !== text) {
      this.abilText = text;
      this.abil.textContent = '';
      for (const line of text ? text.split('\n') : []) {
        const d = document.createElement('div');
        d.textContent = line;
        this.abil.appendChild(d);
      }
    }
  }

  drawRadar(at) {
    const c = this.radar,
      x = c.getContext('2d'),
      S = RADAR.size,
      R = RADAR.range,
      k = S / 2 / R,
      w = this.world,
      rot = -this.yaw + Math.PI / 2,
      cr = Math.cos(rot),
      sr = Math.sin(rot);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, S, S);
    x.save();
    x.beginPath();
    x.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
    x.clip();
    const ground = this.groundImage();
    if (ground) {
      const C = 20,
        side = (this.game.terrain.size - 1) * C;
      x.setTransform(k * cr * C, -k * sr * C, k * sr * C, k * cr * C, S / 2 + k * (-cr * at.x - sr * (side - at.y)), S / 2 - k * (-sr * at.x + cr * (side - at.y)));
      x.globalAlpha = 0.85;
      x.imageSmoothingEnabled = true;
      x.drawImage(ground, 0, 0);
      x.globalAlpha = 1;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = 'rgba(0,0,0,0.25)';
      x.fillRect(0, 0, S, S);
    }
    const put = (px, py) => {
      const dx = px - at.x,
        dy = py - at.y;
      return [S / 2 + (dx * cr - dy * sr) * k, S / 2 - (dx * sr + dy * cr) * k];
    };
    for (const p of w.points) {
      if (Math.hypot(p.x - at.x, p.y - at.y) > R * 1.1) continue;
      const [px, py] = put(p.x, p.y);
      x.fillStyle = p.side < 0 ? '#bbb' : w.ally(p.side, this.me) ? PAL.friend : PAL.enemy;
      x.beginPath();
      x.moveTo(px, py - 6);
      x.lineTo(px + 6, py);
      x.lineTo(px, py + 6);
      x.lineTo(px - 6, py);
      x.closePath();
      x.fill();
    }
    for (const u of w.units) {
      if (u.dead || u.inside || u === this.body || u.side < 0) continue;
      const dx = u.x - at.x,
        dy = u.y - at.y;
      if (dx * dx + dy * dy > R * R) continue;
      const [px, py] = put(u.x, u.y),
        ally = w.ally(u.side, this.me);
      x.fillStyle = u.side === w.wild ? '#c8b070' : ally ? PAL.ally : PAL.enemy;
      const r = u.structure ? 3.5 : soldier(u) ? 1.6 : 2.6;
      if (u.structure) x.fillRect(px - r, py - r, r * 2, r * 2);
      else {
        x.beginPath();
        x.arc(px, py, r, 0, Math.PI * 2);
        x.fill();
      }
    }
    for (const T of this.teams) {
      const L = T.lead;
      if (!L || L.dead || !w.ally(T.side, this.me) || !T.role) continue;
      const dx = L.x - at.x,
        dy = L.y - at.y;
      if (dx * dx + dy * dy > R * R) continue;
      const [px, py] = put(L.x, L.y);
      this.roleMark(x, px, py - 7, T.role, 4, T.role === 'defend' ? PAL.ally : T.role === 'hunt' ? '#ffd76a' : PAL.friend);
    }
    const players = this.game.shooterNet?.playerUnits();
    if (players)
      for (const [u] of players) {
        if (u.dead) continue;
        const dx = u.x - at.x,
          dy = u.y - at.y;
        if (dx * dx + dy * dy > R * R) continue;
        const [px, py] = put(u.x, u.y);
        const ally = this.world.ally(u.side, this.me),
          pulse = 7 + 2 * Math.sin(performance.now() / 180);
        x.strokeStyle = ally ? PAL.ally : PAL.enemy;
        x.lineWidth = 1.5;
        x.beginPath();
        x.arc(px, py, pulse, 0, Math.PI * 2);
        x.stroke();
        this.playerMark(x, px, py, ally, 5.5);
      }
    x.restore();
    x.fillStyle = '#ffd76a';
    x.beginPath();
    x.moveTo(S / 2, S / 2 - 7);
    x.lineTo(S / 2 + 5, S / 2 + 5);
    x.lineTo(S / 2 - 5, S / 2 + 5);
    x.closePath();
    x.fill();
  }

  drawBoard() {
    const w = this.world,
      g = this.game,
      rows = [];
    rows.push([ownText('Side'), ownText('Soldiers'), ownText('Vehicles'), ownText('Lost'), ownText('Points')]);
    for (let s = 0; s < g.factions.length; s++) {
      let foot = 0,
        cars = 0;
      for (const u of w.units) {
        if (u.dead || u.side !== s || u.structure) continue;
        if (soldier(u)) foot++;
        else cars++;
      }
      const pts = w.points.filter(p => p.side === s).length;
      rows.push([this.sideName(s), foot, cars, this.losses[s] || 0, pts, s === this.me]);
    }
    const lines = [];
    if (this.tickets) lines.push(this.screens.label('Reinforcements') + ': ' + this.teamTickets().map(e => `${e.label} ${e.t}`).join('   '));
    lines.push(ownText('You: {kills} kills   {heads} headshots   {vehicles} vehicles   {deaths} deaths', { kills: this.kills, heads: this.stats.heads, vehicles: this.stats.vehicles, deaths: this.deaths }));
    const players = this.playerTable(),
      key = JSON.stringify([rows, lines, players]);
    if (this.boardKey === key) return;
    this.boardKey = key;
    const head = document.createElement('div'),
      t = document.createElement('table');
    head.className = 'sh-title';
    head.textContent = ownText('Scores');
    t.className = 'sh-tbl';
    rows.forEach((r, i) => {
      const tr = document.createElement('tr');
      if (r[5]) tr.className = 'me';
      for (const v of r.slice(0, 5)) {
        const c = document.createElement(i ? 'td' : 'th');
        c.textContent = String(v);
        tr.appendChild(c);
      }
      t.appendChild(tr);
    });
    const out = [head, t];
    for (const l of lines) {
      const d = document.createElement('div');
      d.className = 'sh-board-line';
      d.textContent = l;
      out.push(d);
    }
    out.push(...this.rowsTable(players));
    this.scoreEl.replaceChildren(...out);
  }

  rowsTable(rows) {
    if (!rows || rows.length < 2) return [];
    const t = document.createElement('table');
    t.className = 'sh-tbl';
    t.style.marginTop = '8px';
    rows.forEach((r, i) => {
      const tr = document.createElement('tr');
      if (r.me) tr.className = 'me';
      for (const v of r) {
        const c = document.createElement(i ? 'td' : 'th');
        c.textContent = String(v);
        tr.appendChild(c);
      }
      t.appendChild(tr);
    });
    return [t];
  }

  playerTable() {
    const N = this.game.shooterNet,
      P = N ? N.playerRows() : null;
    if (!P || P.length < 2) return [];
    const out = [[ownText('Player'), ownText('Kills'), ownText('Assists'), ownText('Deaths'), ownText('Score')]];
    for (const p of [...P].sort((a, b) => (b.st?.[3] || 0) - (a.st?.[3] || 0))) {
      const st = p.st || [0, 0, 0, 0, 0],
        row = [String(p.n || '').slice(0, 24), st[0], st[1], st[2], st[3]];
      row.me = N.isMe(p);
      out.push(row);
    }
    return out;
  }

  dispose() {
    this.disposed = true;
    this.groundHud?.dispose();
    this.link?.dispose();
    this.waves?.dispose();
    if (this.game.shotLooks) this.game.shotLooks.boost = null;
    for (const f of this.flashPool || []) f.parent?.remove(f);
    this.sparkBatch?.mesh.parent?.remove(this.sparkBatch.mesh);
    this.dmgLayer?.remove();
    if (this.game.audio) this.game.audio.falloff = 1;
    setParticleDepth(false);
    if (this.world?.terrain) {
      this.world.terrain.padTop = null;
      this.world.terrain.dig = null;
      this.world.terrain.rockTop = null;
    }
    this.digs?.dispose();
    this.rags?.clear();
    this.wreckBodies?.clear();
    this.sky?.dispose();
    document.body.classList.remove('shooter-on');
    this.hud.remove();
    this.panel.remove();
    this.endEl?.remove();
    this.ticketEl?.remove();
    this.bannerEl?.remove();
    this.setEl?.remove();
    this.hintEl?.remove();
    for (const U of this.groundU) {
      for (const v of U.glowAt.value) v.w = 0;
      boltLights.boltN.value = 0;
      for (const v of U.occAt.value) v.z = 0;
    }
    if (this.game.props) {
      const keep = this.game.props.filter(p => !p.clutter);
      for (const p of this.game.props) if (p.clutter) p.grp.removeFromParent();
      this.game.props.length = 0;
      this.game.props.push(...keep);
    }
    this.scopeEl?.remove();
    this.ov?.dispose();
    releaseCanvas(this.tagCv);
    this.tagCv = null;
    if (this.game.audio && this.game.audio.spatial === this) this.game.audio.spatial = null;
    this.verbIn?.disconnect();
    this.verbNode?.disconnect();
    this.annEl?.remove();
    this.bigMap?.remove();
    this.introEl?.remove();
    this.scoreEl?.remove();
    if (document.pointerLockElement) document.exitPointerLock?.();
  }
}

// the land fliers' flight limits (the Orbital Battlefront's climb out to space reads the ceiling)
export { AIR };
