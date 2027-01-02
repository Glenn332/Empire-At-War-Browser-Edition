import { NO_SCREENS } from './controlscreens.js';
import { isOfferedHero, missilesOffered } from './craftoffers.js';
import * as THREE from 'three';
import { BoardingParty } from './boardingparty.js';
import { canSee, disabled, moveInside, shelterFighter } from './boarding.js';
import { CapitalDeck } from './capitaldeck.js';
import { battleIdOf } from './battleids.js';
import { BayFlight } from './bayflight.js';
import { CapitalBays } from './capitalbay.js';
import { lockMouse } from '../rawmouse.js';
import { gamePad } from '../padview.js';
import { BUTTON as BTN, padKey, padLayoutChanges, padText } from '../padlayouts.js';
import { FlightStick } from '../flightstick.js';
import { FLIGHT_ACTIONS } from './flightkeys.js';
import { db } from '../gamedata.js';
import { LOGIC_FPS, shotDamage } from './sim.js';
import { refreshMods } from './abilities.js';
import { fireSound } from './weaponswap.js';
import { iconUrl } from '../icons.js';
import { ArcView } from './directview.js';
import { modeAllows, modeDelay } from './firemodes.js';
import { COL, VOLLEY, isBomb, isHoming, isMissile } from './craftcommander.js';
import { SelfAimedGuns, gunKind, isIonCannon, launcherKind, nextKind, rechargeTime, selfAimedHardpoints } from './fighterguns.js';
import { activeLoadScreen } from './loadscreen.js';
import { isDecor, spinTime } from './spacefleet.js';
import { MENU_CSS, buildDeploy, refreshDeploy, drawMap, showEnd as endScreen } from './spacemenus.js';
import { FOOT, Walker, crewOf } from './hangar.js';
import { ShooterBattle, lookStep, velOf } from './shooterbattle.js';
import { SpaceOverlord } from './spaceoverlord.js';
import { decidedByHost, PILOT_DEFAULTS, PILOT_KEY } from './battlefrontsettings.js';
import { SeatBoard, seatsOf, seatable, SEAT_NAMES } from './spacegunner.js';
import { SPREAD, loadCfg, updateSpread, scatterShot, pilotReticle } from './infantryaim.js';
import { pressed, keysOf, keyName, held } from './keybinds.js';
import { releaseFrom } from './releaseshot.js';
import { modesWith } from './gamemodes.js';
import { battlefrontResolveAllowed, refusalText } from './battlefrontresolve.js';
import { GunHeat } from './gunheat.js';
import { changesAimHelp } from './controlrules.js';
import { ChaseCamera } from './chasecamera.js';
import { Cruise, cruiseShareOf, cruiseSpeedOf, tellCruise } from './craftcruise.js';
import { cruisingOf } from './pilotcruise.js';
import { enginesOf } from './craftpickup.js';
import { craftLimits, isNearLimits } from './craftlimits.js';
import { fly, takeRearms, WEAPONS } from './craftorders.js';
import { recordRow } from './pilotrecords.js';
import { AlternateFire, isIonGun } from './alternatefire.js';
import { goRound, leavingOf } from './wingarrival.js';
import { ORDERS, WingOrders } from './wingorders.js';
import { FlightFeel } from './flightfeel.js';
import { OWN_ACTIONS } from './flightkeys.js';
import { flyBack } from './flightreturn.js';
import { FlightScenes } from './flightscene.js';
import { OwnKeys } from './ownkeys.js';
import { PilotViews } from './pilotviews.js';
import { crashShare, surfaceAt } from './crashes.js';
import { boltSpeed } from './boltspeeds.js';
import { crashOnGround, groundRules, meetGround, speedAfter, wayAfter } from './groundhits.js';
import { contactOf, deadlyAt, isHeldByWater, leaveWater, touchWater } from './watercontact.js';
import { pilotName } from './abilitytext.js';
import { lockTimes } from './battleclouds.js';
import { LockSight, needsLock } from './locksight.js';
import { isInWeather, missileReach } from './battleweather.js';
import { ownLine, ownText } from '../ownlabels.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// Lasers fire this many times faster than the data cycle, each bolt doing that share of the damage. Ion cannons keep
// their own pulses, recharge and damage in a mode with the rule Ion_Fire_Rate.
const RAPID = 5;
const ENERGY = { secs: 6, fill: 0.3, wait: 1.25 };
const BOOST = { turn: 0.72 };
const BEST_TURN = 1.12; // how much better than its data a craft turns at the best throttle
const CRUISE_FELT = 0.6; // how much of a boost a cruise is to see and hear
const LOCK = { cone: 0.42, time: 0.85, keep: 1.6, reach: 1.4 };
const FULL = 0.95; // the throttle from which it counts as full
const DRIFT = { turn: 1.65, grip: 0.3, drain: 0.55, min: 0.2 };
const VERT = { rate: 14 * DEG, roll: 1.25, ease: 2.2, range: 1000 };
// Captained ships carry their size: turning, pitching and rolling build up and settle over `spin` seconds
// (corvette near the low end, star destroyer near the top), and speed changes ramp their thrust in and out.
// Fighters: thrust takes `ramp` seconds to build, reaches full speed from a standstill in about two seconds and
// eases into the new speed over `close` seconds; boost kicks in harder.
const FTHRUST = { accel: 0.35, most: 0.7, ramp: 0.35, close: 0.3, brake: 1.6, boost: 2.2, boostRamp: 0.15 };
const WEIGHT = { settle: 4.74, ramp: 0.8, brake: 1.6, close: 0.45, floor: 0.2 };
const ASSIST = 2.6 * DEG; // as the rule Aim_Help has it, for craft that fly without rules
const STICKY = { cone: 7 * DEG, pad: 1.4, rate: 30 * DEG, floor: 0.35, reach: 1.6 };
const SIX = { reach: 750, cone: 0.92 };
const FLYBY = { reach: 160, speed: 110, again: 3, gap: 0.35 };
const CM = { reach: 2200 };
const STICK = { gain: 0.0024, back: 1.1, dead: 0.035 };
// Targeting help: the mouse slows (down to `slow` of its speed) as the reticle nears the lead pip within `reach`
// pixels; the reticle counts as on target within `on` pixels of the pip; the bracket flashes for `flash` ms on a
// hit; the focus camera swings toward the target over about 1 / `focus` seconds; Tab favours fighters on you.
const TARGETING = { slow: 0.5, reach: 70, on: 14, flash: 140, focus: 5, hold: 250, threat: 0.45, recent: 6 };
const STEPS = [-0.25, 0, 0.25, 0.5, 0.75, 1];
// a ship left by its captain keeps its attitude until it moves faster than `moving` (units/s), then blends into its
// own pose at this rate (1/s, exponential); below `done` it is drawn from its own pose again
const SETTLE = { rate: 1.6, done: 0.002, moving: 4 };
const INTRO = { ms: 8500 };
const ANN = { ms: 4200, every: 0.5, reinforce: 20, broken: 0.3, floor: 1500 };
const BIG = new Set(['FRIGATE', 'CAPITAL', 'SUPER']);
const VO_GAP = 7;
const LAUNCH = { lift: 1.6, hover: 0.8, accel: 0.7, blend: 1.8, clear: 3, top: 0.85 };
const DOCK = { speed: 0.55, glide: 1.8, settle: 1.2 };
const AIM = { base: 2.4 * DEG, move: 4.5 * DEG, boost: 1.5 * DEG, far: 1.5 * DEG, cone: 14 * DEG };
const WSLOT = [
  [-1.5, 6, 1.6],
  [-1.5, -6, -1.6],
  [-8, 0, 4.5],
  [-3, 11, 3]
];
const LEVER_MOVED = 0.03; // how far the lever of a flight stick goes before the throttle follows it again
const PADC = { dead: 0.14, trigger: 0.35, slow: 0.55, cone: 5 * DEG, reach: 1600, look: 2.6, lift: 1.7, assist: 1.7, tap: 350, step: 0.6, rearm: 0.3 };
const FIRE_TEXT = 'Fire guns',
  SWITCH_TEXT = 'Switch guns / launcher';
const OVERLORD_TEXT = 'Tactical view (overlord mode); there R3 takes the selected ship';
const PAD_HELP = {
  fighter: [
    ['Right stick', 'Pitch and yaw (slows near enemies)'],
    ['Left stick', 'Throttle and roll'],
    ['RT / LT', 'Guns / missile, torpedo or bomb'],
    ['View + X / Y', SWITCH_TEXT],
    ['A (hold)', 'Boost'],
    ['B (hold)', 'Drift'],
    ['X', 'Countermeasures'],
    ['Y', 'Target at the reticle'],
    ['RB / LB', 'Next enemy / your attacker (hold LB: focus on the target)'],
    ['R3', 'Next subsystem'],
    ['L3', 'Wingmen: cover me / attack my target'],
    ['D-pad', 'Power: engines, weapons, shields; down balances; tap twice for all'],
    ['View + D-pad', 'Abilities 1 - 4'],
    ['View + A', OVERLORD_TEXT],
    ['View', 'Show or hide these controls'],
    ['Menu', 'Change ship (hold: game menu)']
  ],
  ship: [
    ['Left stick', 'Turn; push up or down to change throttle step'],
    ['View + left stick', 'Pitch and roll'],
    ['Right stick', 'Orbit the camera'],
    ['RT', 'Target the ship or subsystem at the reticle'],
    ['LT', 'Volley'],
    ['RB / LB', 'Next enemy ship / next subsystem'],
    ['A', 'Focus fire on or off'],
    ['B', 'Helm: bring the strongest side to bear'],
    ['X', 'Fire at will on or off'],
    ['Y', 'Fleet: engage my target'],
    ['L3 / View + Y', 'Fleet: form up on me / back to the AI'],
    ['R3', 'Camera follows the target'],
    ['D-pad', 'Power: engines, weapons, shields; down balances; tap twice for all'],
    ['View + D-pad', 'Abilities 1 - 4'],
    ['View + LB', 'Target your attacker'],
    ['View + A', OVERLORD_TEXT],
    ['View', 'Show or hide these controls'],
    ['Menu', 'Change ship (hold: game menu)']
  ]
};
const onlyKind = kind => {
  const name = ownText(kind);
  return ownText('Only {kind} on this craft', { kind: name === kind ? name.toLowerCase() : name });
};
export const STEP_NAMES = ['REVERSE', 'ALL STOP', '1/4', '1/2', '3/4', 'FULL'];
const EDGE = 700;
const CALM = { turn: 0.7, every: 3.2, side: 0.5 };
// What a ship counts for in the battle reports: the strength of a fleet and its biggest ship.
const WORTH = { FIGHTER: 100, BOMBER: 120, TRANSPORT: 150, CORVETTE: 300, FRIGATE: 600, CAPITAL: 1200, SUPER: 3000, STRUCTURE: 800 };
// Whether the unit's own type belongs to its owner's faction: an unarmed craft a script hands to a side (an
// ejected pilot's seat, an escape pod of the civilians) is not one of its ships to fly.
const fieldedBy = u => {
  const faction = String(u.player?.factionName || '').toUpperCase();
  return String(u.type.str('Affiliation') || '')
    .split(',')
    .some(name => name.trim().toUpperCase() === faction);
};
const strayCraft = u => !u.isFighter && !(u.hasWeapons || u.abilities.length) && !fieldedBy(u);
// The kinds of craft the deploy screen can show, in the order it has when no script gives one.
const SECTIONS = ['Hangar', 'Hero', 'Fighter', 'Bomber', 'Transport', 'Corvette', 'Frigate', 'Capital', 'Super', 'Gunner'];
// A gunner seat's view: the camera sits `side` of the ship's radius out on the seat's side and `up` of it above, and
// the aim takes the nearest ship within `slack` of its size (or `cone` of its distance) of the line of sight, out to
// `reach`, else a point `far` ahead. The aim goes to the host at most `every` seconds apart when it changes.
const GUN = { side: 0.8, up: 0.45, back: 0.25, slack: 1.2, cone: 0.02, reach: 9000, far: 4000, every: 0.05, fov: 60 };
const SEAT_TURN = { fore: 0, port: Math.PI / 2, aft: Math.PI, starboard: -Math.PI / 2 };
const CFG_KEY = PILOT_KEY,
  HINT_KEY = 'swr-space-shooter-hints';
const CFG = { ...PILOT_DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
  if (!(saved.v >= 2)) delete saved.sticky;
  if (!(saved.v >= 3) && saved.sticky === 0.5) delete saved.sticky;
  saved.v = 3;
  Object.assign(CFG, saved);
} catch {}
const saveCfg = () => {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(CFG));
  } catch {}
};
export const spaceCfg = CFG;
export const saveSpaceCfg = () => saveCfg();
// The same look as the land Battlefront HUD: white text with a dimmed second tone, soft blue for your side,
// coral for the enemy, glass panels that fade out with one light accent line, spaced capitals.
const FONT = 'Bahnschrift, "DIN Alternate", Rajdhani, "Segoe UI", system-ui, sans-serif';
const SHADE = 'rgba(0,0,0,0.85)';

// Spaced capitals with the HUD shadow, the canvas twin of the land HUD's .sh-ui-label.
function label(g, text, x, y, { size = 11, color = COL.dim, align = 'left', spacing = 0.16, weight = 600 } = {}) {
  g.font = `${weight} ${size}px ${FONT}`;
  g.fontStretch = 'semi-condensed';
  g.letterSpacing = `${(size * spacing).toFixed(1)}px`;
  g.textAlign = align;
  g.shadowColor = SHADE;
  g.shadowBlur = 3;
  g.shadowOffsetY = 1;
  g.fillStyle = color;
  const t = String(text).toUpperCase();
  g.fillText(t, align === 'right' ? x + size * spacing : x, y);
  const w = g.measureText(t).width;
  g.letterSpacing = '0px';
  g.shadowColor = 'transparent';
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  return w;
}

// The faction of a player as the game names it.
const sideName = player => db.t(player?.faction?.str('Text_ID') || '') || pretty(player?.factionName || '');

// Large tabular numbers (health, tickets, speed).
function bigNum(g, text, x, y, { size = 30, color = COL.text, align = 'left' } = {}) {
  g.font = `600 ${size}px ${FONT}`;
  g.fontStretch = 'normal';
  g.fontVariantNumeric = 'tabular-nums';
  g.textAlign = align;
  g.shadowColor = SHADE;
  g.shadowBlur = 4;
  g.shadowOffsetY = 1;
  g.fillStyle = color;
  g.fillText(String(text), x, y);
  const w = g.measureText(String(text)).width;
  g.shadowColor = 'transparent';
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  return w;
}

// A glass panel that fades out away from its accent edge: 'left' and 'right' carry a 2px light line on that
// edge, 'center' fades both ways, 'top' is a solid card with a light top line.
function glass(g, x, y, w, h, side = 'left') {
  let grad;
  if (side === 'center') {
    grad = g.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, 'rgba(6,10,16,0)');
    grad.addColorStop(0.18, COL.glass);
    grad.addColorStop(0.82, COL.glass);
    grad.addColorStop(1, 'rgba(6,10,16,0)');
  } else if (side === 'top') grad = 'rgba(6,10,16,0.72)';
  else {
    const r = side === 'right';
    grad = g.createLinearGradient(r ? x + w : x, 0, r ? x : x + w, 0);
    grad.addColorStop(0, COL.glass);
    grad.addColorStop(0.7, 'rgba(6,10,16,0.35)');
    grad.addColorStop(1, 'rgba(6,10,16,0)');
  }
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.fillStyle = COL.text;
  if (side === 'left') g.fillRect(x, y, 2, h);
  else if (side === 'right') g.fillRect(x + w - 2, y, 2, h);
  else if (side === 'top') g.fillRect(x, y, w, 2);
}

// A slim meter; `seg` cuts it into that many blocks like the land health bar.
function meter(g, x, y, w, h, f, color = COL.text, seg = 0) {
  f = clamp(f, 0, 1);
  if (!seg) {
    g.fillStyle = COL.faint;
    g.fillRect(x, y, w, h);
    g.fillStyle = color;
    g.fillRect(x, y, w * f, h);
    return;
  }
  const gap = 2,
    bw = (w - gap * (seg - 1)) / seg;
  for (let i = 0; i < seg; i++) {
    const bx = x + i * (bw + gap),
      part = clamp(f * seg - i, 0, 1);
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.fillRect(bx, y, bw, h);
    if (part > 0) {
      g.fillStyle = color;
      g.fillRect(bx, y, bw * part, h);
    }
  }
}

// A key cap and its action, as the land HUD's control tips draw them.
function keyTip(g, key, text, x, y, { size = 12, align = 'center', color = COL.text } = {}) {
  g.font = `600 ${size}px ${FONT}`;
  g.letterSpacing = `${(size * 0.14).toFixed(1)}px`;
  const kw = Math.max(size * 1.6, g.measureText(key.toUpperCase()).width + 10),
    tw = g.measureText(text.toUpperCase()).width,
    total = kw + 10 + tw,
    x0 = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  g.letterSpacing = '0px';
  g.fillStyle = 'rgba(6,10,16,0.55)';
  g.fillRect(x0, y - size - 3, kw, size + 8);
  g.strokeStyle = 'rgba(255,255,255,0.45)';
  g.lineWidth = 1;
  g.strokeRect(x0 + 0.5, y - size - 2.5, kw - 1, size + 7);
  label(g, key, x0 + kw / 2, y, { size, color: COL.text, align: 'center', spacing: 0.08 });
  label(g, text, x0 + kw + 10, y, { size, color, spacing: 0.14 });
}

const CSS = `
.space-shooter-on #hud > *:not(#messages):not(#bench):not(.mode-hud), .space-shooter-on #buildTag, .space-shooter-on .objective-panel { display: none !important; }
.ss-fly #view canvas { cursor: none; }
.hud-hidden .ss-card, .hud-hidden .ss-map, .hud-hidden .ss-ann, .ss-scene .ss-ann, .ss-scene #messages { display: none !important; }
.ss-fly #messages { top: auto; bottom: 190px; }
.ss-deploy.hidden, .ss-card.hidden, .ss-resume.hidden { display: none; }
.ss-card { position: fixed; right: 28px; top: 120px; width: 360px; max-height: calc(100vh - 150px); overflow: hidden; box-sizing: border-box; z-index: 61; padding: 12px 18px; font: 500 11px ${FONT}; color: #eef3f8; background: linear-gradient(270deg, rgba(6,10,16,.82), rgba(6,10,16,.7)); border-top: 2px solid #eef3f8; pointer-events: none; }
.ss-card h2 { margin: 0 0 8px; font: 600 14px ${FONT}; letter-spacing: .2em; color: #eef3f8; text-transform: uppercase; }
.ss-card table { width: 100%; border-collapse: collapse; }
.ss-card td { padding: 3px 14px 3px 0; vertical-align: top; color: rgba(225,234,244,.62); border-bottom: 1px solid rgba(255,255,255,.06); }
.ss-card td:first-child { width: 130px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: #eef3f8; }
.ss-intro { position: fixed; inset: 0; z-index: 63; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; padding-bottom: 13vh; pointer-events: none; font-family: ${FONT}; color: #e8f4ff; background: linear-gradient(180deg, #000 0, #000 7%, rgba(0,0,0,0) 16%, rgba(0,0,0,0) 74%, rgba(0,0,0,.7) 86%, #000 93%, #000 100%); }
.ss-intro.hidden, .ss-ann.hidden, .ss-end.hidden { display: none; }
.ss-intro-k { font: 600 11px ${FONT}; letter-spacing: .4em; color: rgba(225,234,244,.62); text-transform: uppercase; }
.ss-intro-t { margin-top: 8px; font: 600 48px ${FONT}; letter-spacing: .3em; text-transform: uppercase; color: #eef3f8; text-shadow: 0 2px 12px rgba(0,0,0,.6); animation: ss-in 1.6s ease-out; }
.ss-intro-v { margin-top: 12px; font: 600 14px ${FONT}; letter-spacing: .26em; text-transform: uppercase; text-shadow: 0 1px 2px rgba(0,0,0,.9); }
.ss-intro-v b { color: #7cc7ff; font-weight: 600; } .ss-intro-v i { color: #ff7a64; font-style: normal; } .ss-intro-v span { margin: 0 14px; color: rgba(225,234,244,.5); font-weight: 400; }
.ss-intro-s { margin-top: 14px; min-height: 18px; font: 600 13px ${FONT}; letter-spacing: .2em; text-transform: uppercase; color: rgba(225,234,244,.62); text-shadow: 0 1px 2px rgba(0,0,0,.9); animation: ss-in .8s ease-out; }
.ss-intro-x { margin-top: 18px; font: 600 10px ${FONT}; letter-spacing: .2em; color: rgba(225,234,244,.45); text-transform: uppercase; }
@keyframes ss-in { from { opacity: 0; letter-spacing: .4em; } to { opacity: 1; } }
.ss-ann { position: fixed; left: 50%; top: 9%; transform: translateX(-50%); z-index: 62; display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
.ss-ann > div { padding: 7px 56px 8px; text-align: center; white-space: nowrap; font: 600 18px ${FONT}; letter-spacing: .22em; text-transform: uppercase; text-shadow: 0 1px 2px rgba(0,0,0,.9), 0 0 6px rgba(0,0,0,.45); background: linear-gradient(90deg, rgba(6,10,16,0), rgba(6,10,16,.55) 22%, rgba(6,10,16,.55) 78%, rgba(6,10,16,0)); animation: ss-ann ${4.2}s ease forwards; }
.ss-ann > div small { display: block; margin-top: 3px; font: 600 10px ${FONT}; letter-spacing: .18em; color: rgba(225,234,244,.62); }
.ss-ann .good { color: #7cc7ff; } .ss-ann .bad { color: #ff7a64; } .ss-ann .info { color: #eef3f8; } .ss-ann .ace { color: #ffd76a; }
@keyframes ss-ann { 0% { opacity: 0; transform: scale(1.15); } 7% { opacity: 1; transform: scale(1); } 86% { opacity: 1; } 100% { opacity: 0; } }
${MENU_CSS}
.ss-resume { position: fixed; left: 50%; top: 58%; transform: translateX(-50%); z-index: 62; padding: 9px 40px; font: 600 13px ${FONT}; letter-spacing: .2em; color: #eef3f8; text-shadow: 0 1px 2px rgba(0,0,0,.9); background: linear-gradient(90deg, rgba(6,10,16,0), rgba(6,10,16,.6) 20%, rgba(6,10,16,.6) 80%, rgba(6,10,16,0)); pointer-events: none; text-transform: uppercase; }
`;

// Where a segment first enters an obstacle's look box (0..1), -1 for a miss, -2 when it starts inside; the
// collision mesh answers for units without a box. Same model-space test as the fighter flight step.
const FOOT_HELP = [
  ['W A S D', 'Walk'],
  ['Shift', 'Run'],
  ['Mouse', 'Look'],
  ['Right button', 'Aim your blaster'],
  ['Left button', 'Fire'],
  ['E', 'Board the fighter or bomber in front of you'],
  ['Enter', 'Back to the ship list'],
  ['I', 'Show or hide these controls'],
    ['H', 'Hide or show the HUD']
];
const FOOT_PAD_HELP = [
  ['Left stick', 'Walk (L3 to run)'],
  ['Right stick', 'Look'],
  ['LT / RT', 'Aim / fire your blaster'],
  ['A', 'Board the fighter or bomber in front of you'],
  ['Menu', 'Back to the ship list (hold: game menu)'],
  ['View', 'Show or hide these controls']
];
const HELP = {
  fighter: [
    ['Mouse', 'Pitch and yaw'],
    ['A / D', 'Roll'],
    ['Q / E', 'Fine yaw'],
    ['W / S', 'Throttle'],
    ['Shift', 'Boost'],
    ['Space (hold)', 'Drift: cut the engines and slide while turning hard'],
    ['Left button', FIRE_TEXT],
    ['Right button', 'Missile, torpedo or bomb'],
    ['Z / N', SWITCH_TEXT],
    ['T / middle button', 'Target at the reticle'],
    ['Tab / R', 'Next enemy (fighters on you first) / your attacker'],
    ['V', 'Next subsystem of the target'],
    ['X', 'Countermeasures'],
    ['G', 'Wingmen: cover me / attack my target'],
    ['1 - 4', 'Ship abilities'],
    ['Arrow keys', 'Power: engines, weapons, shields; down balances'],
    ['Shift + arrow', 'All power to that system'],
    ['C (hold)', 'Look around'],
    ['F (hold)', 'Focus: swing the view toward your target'],
    ['B / wheel', 'Camera distance'],
    ['E (slow, in your hangar)', 'Land on a free pad'],
    ['Enter', 'Change ship'],
    ['L / scroll far out', 'Tactical view (with overlord mode on)'],
    ['I', 'Show or hide these controls'],
    ['H', 'Hide or show the HUD']
  ],
  ship: [
    ['E / Q', 'Throttle step up / down'],
    ['S / W (hold)', 'Pitch the nose up / down (the ship holds its attitude)'],
    ['Shift + A / D (hold)', 'Roll left / right; turn the deck 30 degrees toward a target and every battery fires over it'],
    ['A / D', 'Turn'],
    ['Mouse / wheel', 'Orbit and zoom the camera'],
    ['Left button', 'Target the ship or subsystem at the reticle'],
    ['Tab / Shift + Tab', 'Next enemy ship / next enemy including fighters'],
    ['R', 'Target your attacker'],
    ['X / Shift + X', 'Next / previous subsystem'],
    ['B', 'Helm: turn to bring the strongest side to bear (A / D takes back the helm)'],
    ['V', 'Volley: every weapon that bears fires now, then catches up on its recharge'],
    ['G', 'Fleet: nearby ships of yours engage your target'],
    ['Shift + G', 'Fleet: nearby ships form up on you'],
    ['Ctrl + G', 'Fleet: hand the ships back to the AI'],
    ['C', 'Camera follows the target'],
    ['Space', 'Focus fire on the target on or off'],
    ['F', 'Fire at will on or off'],
    ['Z', 'Show weapon arcs'],
    ['1 - 6', 'Ship abilities'],
    ['Arrow keys', 'Power: engines, weapons, shields; down balances'],
    ['Shift + arrow', 'All power to that system'],
    ['Enter', 'Change ship'],
    ['L / scroll far out', 'Tactical view (with overlord mode on)'],
    ['I', 'Show or hide these controls'],
    ['H', 'Hide or show the HUD']
  ]
};

const _fv = new THREE.Vector3(),
  _fw = new THREE.Vector3(),
  _fu = new THREE.Vector3(),
  _fx = new THREE.Vector3(),
  _fy = new THREE.Vector3();
const _fa = { x: 0, y: 0, z: 0 },
  _fb = { x: 0, y: 0, z: 0 },
  _fq = new THREE.Quaternion();
const _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _f = new THREE.Vector3(),
  _l = new THREE.Vector3(),
  _u = new THREE.Vector3(),
  _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _q3 = new THREE.Quaternion(),
  _s = { x: 0, y: 0, behind: false },
  _s2 = { x: 0, y: 0, behind: false },
  _hp = { x: 0, y: 0, z: 0 };
const MODEL_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const MODEL_BACK = MODEL_TURN.clone().invert();
const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0),
  Z = new THREE.Vector3(0, 0, 1);

export const spaceShooterWanted = setup => {
  const q = new URLSearchParams(location.search);
  if (setup.orbitalRTS || q.has('nospaceshooter')) return false;
  if (setup.net || setup.campaign?.linked || setup.attract || setup.linkedTactical || setup.spectate || setup.restore || setup.emptyBattle) return false;
  if (setup.benchmark && !q.has('spaceshooter')) return false;
  return q.has('spaceshooter') || !!setup.spaceShooter;
};

const pretty = s =>
  String(s || '')
    .replace(/^HARD_POINT_/, '')
    .replace(/^WEAPON_/, '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
// how many a craft carries
const missilesOf = bombs => (bombs ? 6 : 4);
const heroOf = e => !!(e.type.bool('Is_Named_Hero') || (e.isSquad && e.fighters[0] && e.fighters[0].type.bool('Is_Named_Hero')));
const leadOf = e => (e && e.isSquad ? e.fighters[0] : e);
const sizeOf = u => clamp(u.visualRadius || (u.hitRadius > 0 ? u.hitRadius * 1.6 : 20), 6, 2400);
const intercept = (px, py, pz, T, speed, out, vel = null) => {
  if (vel) _v2.copy(vel);
  else velOf(T, _v2);
  const dx = T.x - px,
    dy = T.y - py,
    dz = (T.z || 0) - pz;
  const a = _v2.lengthSq() - speed * speed,
    b = 2 * (dx * _v2.x + dy * _v2.y + dz * _v2.z),
    c = dx * dx + dy * dy + dz * dz;
  let t;
  if (Math.abs(a) < 1e-6) t = b < 0 ? -c / b : 0;
  else {
    const d = b * b - 4 * a * c;
    if (d < 0) t = 0;
    else {
      const r = Math.sqrt(d),
        t1 = (-b - r) / (2 * a),
        t2 = (-b + r) / (2 * a);
      t = Math.min(t1, t2) > 0 ? Math.min(t1, t2) : Math.max(t1, t2);
    }
  }
  if (!(t > 0) || t > 6) t = 0;
  out.set(T.x + _v2.x * t, T.y + _v2.y * t, (T.z || 0) + _v2.z * t);
  return out;
};
const spotAt = (x, y, z) => ({
  x,
  y,
  z,
  dead: false,
  free: true,
  hitRadius: 0,
  heading: 0,
  speed: 0,
  sizeClass: '',
  player: { id: -1, team: { id: -1 } },
  type: { name: '', categories: () => null, num: (k, d) => d }
});

// The fighter rules and look, for a craft flown on with them elsewhere (the Orbital Battlefront's fighter over the
// battlefield, see orbitcockpit.js)
// What the keys of a mode's own layout can do besides the battle's own keys (flightkeys.js).
const HOLDS = () => {};
// the sounds of hits as <Hit_Sound> names them
const HIT_KINDS = { shield: 'SHIELD', hit: 'HULL', kill: 'KILL' };

const FLIGHT_COMMANDS = {
  Fine_Throttle_Up: shooter => shooter.nudgeThrottle(0.05),
  Fine_Throttle_Down: shooter => shooter.nudgeThrottle(-0.05),
  Throttle_Step: shooter => shooter.nextThrottleStep(),
  Yaw_Right: HOLDS,
  Fire: HOLDS,
  Second_Weapon: shooter => { shooter.mouse.rDown = true; },
  Level: shooter => { shooter.levelling = true; },
  Invert_Pitch: shooter => shooter.invertPitch(),
  Nearest_Enemy: shooter => shooter.targetNearest(),
  Look_Behind: shooter => { shooter.cam.ready = false; },
  Pick_View: HOLDS,
  Change_View: shooter => (shooter.views?.leave() ? undefined : shooter.cockpit ? shooter.cockpit.toggle() : shooter.press('KeyB')),
  Hide_HUD: () => document.body.classList.toggle('hud-hidden'),
  Show_Controls: shooter => shooter.toggleHelp(),
  Wing_Attack: shooter => shooter.orderWing('Attack'),
  Wing_Cover: shooter => shooter.orderWing('Cover'),
  Wing_Form_Up: shooter => shooter.orderWing('Form_Up'),
  Wing_Formation: shooter => shooter.changeWing('nextFormation'),
  Wing_Spacing: shooter => shooter.changeWing('nextSpacing'),
  S_Foils: shooter => shooter.abilityOf(({ def }) => def.kind === 'SPOILER_LOCK'),
  Hero_Ability: shooter => (shooter.heroSkills?.hasOwn ? shooter.heroSkills.press() : shooter.fliesHero ? shooter.abilityOf(({ def }) => def.kind !== 'SPOILER_LOCK') : undefined),
  // (opened by the key itself, also before a craft is flown)
  Chat: HOLDS,
  ...Object.fromEntries(OWN_ACTIONS.map(name => [name, shooter => shooter.ownKeys.press(name)])),
  Land: shooter => (shooter.landPad(shooter.me) ? shooter.land() : undefined)
};

export const FOOT_EYE = 0.92; // how high the eyes are, as a share of the height of someone on foot
export const FIGHTER = { LOCK, RAPID, ENERGY, CM, ASSIST, COL, CFG, sizeOf, intercept, isMissile, isHoming, isBomb, missilesOf };

export class SpaceShooter extends ShooterBattle {
  constructor(game) {
    super(game);
    this.capitalBays = new CapitalBays(game);
    this.bayFlight = new BayFlight(this.capitalBays);
    this.r = game.renderer;
    this.sq = null;
    this.keys = new Set();
    this.mouse = { dx: 0, dy: 0, l: false, r: false, rDown: false, m: false };
    this.ctl = { pitch: 0, yaw: 0, roll: 0, fire: false, fire2: false, second: false, boost: false, drift: false };
    this.drifting = false;
    this.bank = 0;
    this.pull = 0;
    this.killMarks = [];
    this.flybys = new WeakMap();
    this.flybyAt = 0;
    this.stick = { x: 0, y: 0 };
    this.throttle = 0.6;
    this.boost = 1;
    this.isBoostSpent = false; // emptied, and not full enough yet to work again
    this.boosting = false;
    this.cruise = new Cruise();
    this.energy = 1;
    this.energyWait = 0;
    this.pow = [2, 2, 2];
    this.sys = 3;
    this.status = null;
    this.qPrev = new THREE.Quaternion();
    this.qShow = new THREE.Quaternion();
    this.av = { p: 0, y: 0, r: 0 };
    this.vel = new THREE.Vector3();
    this.guns = [];
    this.gun2 = [];
    this.sub = -1;
    this.lockT = 0;
    this.locked = false;
    this.lockSight = new LockSight();
    this.ammo = 0;
    this.ammoMax = 0;
    this.ammoT = 0;
    // the kinds of gun and launcher the pilot chose (null: every kind), and the guns that aim themselves
    this.gunChoice = null;
    this.launcherChoice = null;
    this.selfAimed = null;
    this.cm = 0;
    this.wingMode = 'form';
    this.wingOut = { x: 0, y: 0, z: 0, v: 0, k: 1, fire: null };
    this.fireAtWill = true;
    this.focus = true;
    this.step = 4;
    this.sv = 0;
    this.tv = 0;
    this.helm = false;
    this.volleyAt = -1e9;
    this.volleyOwed = [];
    this.fleet = new Map();
    this.fleetKind = '';
    this.fleetUntil = 0;
    this.lookAt = 0;
    this.camTarget = false;
    this.under = null;
    this.cam = {
      q: new THREE.Quaternion(),
      pos: new THREE.Vector3(),
      yaw: 0,
      pitch: 0.25,
      dist: 1,
      lookYaw: 0,
      lookPitch: 0,
      shake: 0,
      behind: false,
      fov: 70,
      ready: false
    };
    this.chase = new ChaseCamera();
    this.camNear = this.r.camera.near;
    this.camFov = this.r.camera.fov;
    this.hits = new WeakMap();
    this.feed = [];
    this.popups = [];
    this.marks = [];
    this.arcsHurt = [];
    this.pain = 0;
    this.hitFlash = 0;
    this.hurtBy = null;
    this.warnings = { missile: 0, missileFrom: null, six: 0, sixFrom: null, edge: false, crash: 0 };
    this.beepAt = 0;
    this.lockBeep = 0;
    this.deadAt = 0;
    this.killer = '';
    this.pick = null;
    this.listAt = 0;
    this.listSig = '';
    this.cands = [];
    this.dust = [];
    this.inside = new Set();
    this.crashed = null;
    this.arcView = null;
    this.showArcs = !!CFG.arcs;
    this.flash = { text: '', until: 0, color: COL.warn };
    this.help = false;
    this.locks = false;
    this.introAt = 0;
    this.introUntil = 0;
    this.introShots = null;
    this.introLine = -1;
    this.annSeen = new WeakSet();
    this.annInit = false;
    this.annAt = 0;
    this.reinforceAt = { ours: -1e9, theirs: -1e9 };
    this.force = { ours: 0, theirs: 0, oursSaid: false, theirsSaid: false };
    this.shieldWas = new WeakMap();
    this.voAt = -1e9;
    this.engine = null;
    this.endEl = null;
    this.disposed = false;
    this.stats = { shots: 0, hits: 0, dealt: 0, best: '', bestPts: 0, streak: 0, bestStreak: 0, fighters: 0, ships: 0, stations: 0, capital: '', flown: [], flyT: 0 };
    this.userSlow = false;
    this.stepAt = 0;
    this.stepFor = this.flown = this.shownTo = 0; // seconds: the last step, all of them, and how much of them is shown
    this.turnedFor = undefined; // how much of that came with the last frame: more or less than the frame is long
    this.foot = null;
    // gunner seats: who holds which on this page (the host's, or a single player's), and the seat this player mans
    this.seats = new SeatBoard(this.world);
    this.gun = null;
    this.seatPicks = new Map();
    this.lift = null;
    this.waitWave = null;
    this.home = null;
    this.hangarPick = null;
    this.tVel = new THREE.Vector3();
    this.tTrack = { u: null, x: 0, y: 0, z: 0 };
    this.pip = { x: 0, y: 0, ok: false, at: 0 };
    this.focusK = 0;
    this.onTarget = false;
    // the view from the craft's own cockpit, in a mode that has cockpits (cockpitview.js)
    this.cockpit = null;
    // the HUD of a mod's own, in a mode that has one (flighthud.js), and what was announced lately for it to show
    this.flightHud = null;
    // the look, the music and the sounds of a mode's own (flighteffects.js, battlemusic.js, standinsounds.js,
    // battlesounds.js)
    this.effects = null;
    this.music = null;
    this.removeStandIns = null;
    this.voices = null;
    // the battle in the distance as the script asked for it last (distantview.js)
    this.distantRequest = null;
    this.distantBattle = null;
    // the deploy screen of a mode's own (deployscreen.js)
    this.deployScreen = null;
    // how the mode is seen in a VR headset (headsetoptions.js)
    this.headsetOptions = null;
    this.news = [];
    // the keys of a mode's own (flightkeys.js), and what its rules can add to flying a craft
    this.flightKeys = null;
    this.views = null;
    this.ownKeys = new OwnKeys(this);
    // the pilot's use of <Pilot_Abilities> (abilitypilot.js), and the sounds a mode makes itself (madesounds.js)
    this.heroSkills = null;
    this.madeSounds = null;
    // what the mode's script watches and locks of the controls (pilotscript.js)
    this.pilotWatch = null;
    this.gunHeat = new GunHeat();
    this.alternate = new AlternateFire(this);
    this.wingOrders = new WingOrders(this);
    // what a HUD of a mod's own says the pilot likes (flighthud.js)
    this.liking = { stick: 0, hits: 1, shake: 1, flashes: 1 };
    this.hitTones = null;
    this.feel = new FlightFeel(this);
    this.scenes = new FlightScenes(this);
    this.levelling = false;
    this.hitFlash = null;
    this.hurtAt = -1e9;
    this.calmed = new Map();
    this.oobAt = 0;
    this.insideCraft = null; // the craft that was away from the edge of the battle already
    this.oobBeep = 0;
    this.oobKill = false;
    this.returnPlace = null; // where a pilot who left the battle is put back (flightreturn.js)
    this.pcol = new Map();
    this.tkHist = [];
    this.tkAt = -1e9;
    this.mapAt = 0;
    this.setEl = null;
    this.zBase = 0;
    this.pv = 0;
    this.rv = 0;
    this.ta = 0;
    this.pa = 0;
    this.ra = 0;
    this.sa = 0;
    this.typeCount = new Map();
    this.flightStick = new FlightStick();
    this.pad = { on: false, active: false, gp: null, held: [], was: [], lx: 0, ly: 0, rx: 0, ry: 0, lift: 0 /* by a hand in VR */, rt: false, step: false, tapAt: [0, 0, 0, 0], combo: false };
    this.handlers = [];
    this.ov = this.makeOverlord();
    this.buildDom();
    this.bind();
    this.begin();
  }

  makeOverlord() {
    return new SpaceOverlord(this, (decidedByHost(this.game.setup, 'spaceOverlord', !!CFG.overlord) || /[?&]overlord(&|$)/.test(location.search)) && !this.game.setup?.benchmark);
  }

  // The modes of this battle that have a part of their own, such as cockpits.
  modesFor(part) {
    return modesWith(part, this.game.setup);
  }

  begin() {
    document.body.classList.add('space-shooter-on');
    this.loadCockpits().catch(error => console.warn(`Cockpits: ${error.message}`));
    this.loadFlightHud().catch(error => console.warn(`Flight HUD: ${error.message}`));
    this.loadDeployScreen().catch(error => console.warn(`Deploy screen: ${error.message}`));
    this.loadScoreScreen().catch(error => console.warn(`Scoreboard: ${error.message}`));
    this.loadEffects().catch(error => console.warn(`Battle effects: ${error.message}`));
    this.loadMusic().catch(error => console.warn(`Battle music: ${error.message}`));
    this.loadHeroSkills();
    this.loadSounds().catch(error => console.warn(`Battle sounds: ${error.message}`));
    this.loadPilots().catch(error => console.warn(`Computer pilots: ${error.message}`));
    this.loadVoices().catch(error => console.warn(`Voices: ${error.message}`));
    this.loadFlightKeys();
    this.loadHeadsetOptions();
    this.startIntro();
  }

  async loadFlightKeys() {
    const [mode] = await this.modesFor('flightKeys');
    this.flightKeys = mode?.flightKeys || null;
    this.views = mode?.pilotViews ? new PilotViews(this, mode.pilotViews) : null;
  }

  async loadHeadsetOptions() {
    this.headsetOptions = (await this.modesFor('headset'))[0]?.headset || null;
  }

  // Whether the player flies with the two controllers of a VR headset, and not with a gamepad or flight stick now.
  get holdsHands() {
    const { hands } = this.r.headset || {};
    return !!hands?.hasHands && !hands.others.isLatest;
  }

  async loadCockpits() {
    const mode = (await this.modesFor('cockpits'))[0];
    if (!mode) return;
    const { CockpitView } = await import('./cockpitview.js'),
      cockpit = await CockpitView.create(this, mode);
    if (this.disposed) return cockpit?.dispose();
    this.cockpit = cockpit;
    if (this.flying && this.kind === 'fighter') cockpit?.choose(this.me);
  }

  async loadFlightHud() {
    const mode = (await this.modesFor('flightHud'))[0];
    if (!mode) return;
    const { FlightHud } = await import('./flighthud.js'),
      hud = await FlightHud.create(this, mode);
    if (!this.disposed) this.flightHud = hud;
    else hud?.dispose();
  }

  async loadDeployScreen() {
    const mode = (await modesWith('deployScreen', this.game.setup))[0];
    if (!mode) return;
    const { DeployScreen } = await import('./deployscreen.js'),
      screen = await DeployScreen.create(this, mode);
    if (this.disposed) return screen?.dispose();
    this.deployScreen = screen;
    // nothing is chosen until the player does
    this.pick = null;
  }

  async loadScoreScreen() {
    const mode = (await modesWith('scoreScreen', this.game.setup))[0];
    if (!mode) return;
    const { ScoreScreen } = await import('./scorescreen.js'),
      screen = await ScoreScreen.create(this, mode);
    if (this.disposed) return screen?.dispose();
    this.scoreScreen = screen;
  }

  async loadEffects() {
    const mode = (await modesWith('battleEffects', this.game.setup))[0];
    if (!mode) return;
    const [{ FlightEffects }, { withShotFile }] = await Promise.all([import('./flighteffects.js'), import('./shotreader.js')]),
      effects = await withShotFile(mode.battleEffects);
    if (!this.disposed) this.r.flightEffects = this.effects = new FlightEffects(this.r, effects, this);
  }

  async loadMusic() {
    const mode = (await modesWith('battleMusic', this.game.setup))[0];
    if (!mode) return;
    const { BattleMusic } = await import('./battlemusic.js'),
      music = await BattleMusic.create(this.game, this, mode);
    if (!this.disposed) this.music = music;
  }

  // The stand-ins first: which sound a gun has depends on which there are.
  async loadSounds() {
    const { setup } = this.game,
      rows = (await modesWith('standIns', setup)).flatMap(mode => mode.standIns),
      [mode] = await modesWith('battleSounds', setup);
    const { loadMadeSounds } = await import('./madesounds.js');
    if (this.disposed) return;
    this.madeSounds = await loadMadeSounds(setup, this.game.audio);
    if (this.disposed) this.madeSounds?.dispose();
    if (rows.length) {
      const { addStandIns } = await import('./standinsounds.js');
      if (!this.disposed) this.removeStandIns = addStandIns(rows, this.game.audio);
    }
    if (mode) {
      const { BattleSounds } = await import('./battlesounds.js');
      if (!this.disposed) this.world.sounds = new BattleSounds(mode.battleSounds, this.world);
      if (mode.battleSounds.deaths.length) {
        const { DeathSounds } = await import('./deathsounds.js');
        if (!this.disposed) this.r.deathSounds = this.deathSounds = new DeathSounds(mode.battleSounds.deaths, this.game.audio);
      }
      if (mode.battleSounds.hits.length) {
        const { HitTones } = await import('./hittones.js');
        this.hitTones = new HitTones(mode.battleSounds.hits, this.game.audio);
      }
    }
  }

  async loadHeroSkills() {
    const { pilotAbilities } = this.world;
    if (!pilotAbilities) return;
    const { AbilityPilot } = await import('./abilitypilot.js');
    this.heroSkills = new AbilityPilot(this, pilotAbilities);
    const hasLooks = [...pilotAbilities.abilities.values()].some(({ looks }) => looks.length);
    if (hasLooks && !(await modesWith('battleEffects', this.game.setup)).length)
      console.warn('Pilot_Abilities: a <Look> is only drawn in a mode with <Battle_Effects>; <Battle_Effects /> is enough');
  }

  async loadVoices() {
    const mode = (await modesWith('voices', this.game.setup))[0];
    if (!mode) return;
    const { PilotVoices } = await import('./pilotvoices.js');
    if (!this.disposed) this.voices = new PilotVoices(this, mode.voices);
  }

  // Builds the battle in the distance when the script asks for one, or for another.
  followDistantBattle() {
    const request = this.screens.distant;
    if (request === this.distantRequest) return;
    this.distantRequest = request;
    this.dropDistantBattle();
    if (request) this.buildDistantBattle(request).catch(error => console.warn(`Distant battle: ${error.message}`));
  }

  async buildDistantBattle(request) {
    const [{ DistantBattle }, modes] = await Promise.all([import('./distantview.js'), modesWith('battleEffects', this.game.setup)]),
      battle = await DistantBattle.create(this.r, this.world, this.game.scenery, request, modes[0]?.battleEffects.Shots?.colors);
    if (this.disposed || request !== this.distantRequest) return battle.dispose();
    this.r.distantBattle = this.distantBattle = battle;
  }

  dropDistantBattle() {
    if (this.distantBattle && this.r.distantBattle === this.distantBattle) this.r.distantBattle = null;
    this.distantBattle?.dispose();
    this.distantBattle = null;
  }

  get respawnDelayMs() {
    return this.controlRules.respawnDelayOf(this.game.human?.id) * 1000;
  }

  get flying() {
    return this.state === 'fly' && !!this.me;
  }

  // and how near the battle's edges it is told to turn back (edge)
  get flightLimits() {
    return { ...super.flightLimits, edge: EDGE };
  }

  // The flown craft has flown into the ground, or into what stands on it (groundhits.js): it is left just off the surface
  // and its nose and course go on along it.
  meetsGround(craft, x, y, z, top, seconds) {
    const { ground } = this.world,
      contact = contactOf(this.world, craft, battleIdOf(this.game, craft)),
      isSolid = !contact || contact.does === 'Crash',
      meet = () => meetGround(ground, craft, craft, { x, y, z }),
      met = isSolid ? meet() : ground.withoutWater(meet);
    if (isSolid) leaveWater(craft);
    if (!met) return isSolid ? null : this.meetsWater(craft, contact, { x, y, z }, top, seconds);
    const speed = craft.speed,
      into = speed * met.into,
      way = wayAfter(_f.copy(X).applyQuaternion(this.q), met.normal, met.into < 0.42 ? 0.08 : 0.25);
    this.q.premultiply(_q.setFromUnitVectors(_f, _v.set(way.x, way.y, way.z))).normalize();
    craft.speed = speedAfter(speed, met.into, top);
    this.sa = 0;
    this.vel.copy(_v).multiplyScalar(craft.speed);
    const share = crashOnGround(crashShare(groundRules(this.control, ground, deadlyAt(ground, contact, craft, met)), into, into / Math.max(1, top)), met);
    if (share > 0 && (met.isDome || this.warnings.crash <= this.world.time)) this.hurtByCrash(craft, ((craft.maxHealth + craft.maxShield) * share) / Math.max(0.01, this.control.Fighter_Damage_Taken));
    return met;
  }

  // Water that is no ground to it (watercontact.js).
  meetsWater(craft, contact, at, top, seconds) {
    const { world } = this,
      way = _f.copy(X).applyQuaternion(this.q),
      met = touchWater(world.ground, contact, craft, at, way, { speed: craft.speed, top: Math.max(1, top), seconds, time: world.time });
    if (!met) return null;
    if (met.way !== way) this.q.premultiply(_q.setFromUnitVectors(way, _v.copy(met.way))).normalize();
    if (met.flat) {
      _v.copy(Z).applyQuaternion(this.q);
      _q2.identity().slerp(_q.setFromUnitVectors(_v, _l.copy(met.normal)), met.flat);
      this.q.premultiply(_q2).normalize();
    }
    if (met.speed < craft.speed) this.sa = Math.min(this.sa, 0);
    craft.speed = met.speed;
    this.vel.copy(_f.copy(X).applyQuaternion(this.q)).multiplyScalar(craft.speed);
    if (met.harm) {
      const harm = ((craft.maxHealth + craft.maxShield) * met.harm) / Math.max(0.01, this.control.Fighter_Damage_Taken);
      if (met.harm > 1) this.hurtByCrash(craft, harm);
      else world.damage(craft, harm, { damageType: 'Damage_Default', attacker: this.chaserOf(craft), x: craft.x, y: craft.y, z: craft.z });
    }
    return met;
  }

  hurtByCrash(craft, harm) {
    const { world } = this;
    this.warnings.crash = world.time + 1.2;
    this.crashed = { name: ownText('the ground') };
    this.say('Collision', COL.foe, 0.8);
    world.damage(craft, harm, { damageType: 'Damage_Default', attacker: this.chaserOf(craft), x: craft.x, y: craft.y, z: craft.z });
    this.crashed = null;
    this.cam.shake = 1;
  }

  // How squarely a craft meets what it flies into, where a mode's crashes hurt by that; 1 for straight in.
  meets(craft, obstacle, x, y, z) {
    const { Crash_Speed: deadly, Crash_Fatal: fatal } = this.control;
    if (!deadly && !fatal) return 1;
    const { normal } = obstacle,
      long = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
    if (normal) return clamp(-(normal.x * this.vel.x + normal.y * this.vel.y + normal.z * this.vel.z) / long, 0, 1);
    if (!obstacle.lookBox && !obstacle.coll) return 1;
    const reach = Math.max(2, (craft.hitRadius || 6) * 0.5) / long,
      to = { x: x + this.vel.x * reach, y: y + this.vel.y * reach, z: z + this.vel.z * reach },
      trace = (a, b) => this.freeShare(obstacle, a.x, a.y, a.z, b.x, b.y, b.z),
      met = trace(craft, to);
    return met < 0 ? 1 : surfaceAt(trace, { x: craft.x, y: craft.y, z: craft.z }, to, met).into;
  }

  buildDom() {
    const st = (this.style = document.createElement('style'));
    st.textContent = CSS;
    document.head.appendChild(st);
    buildDeploy(this);
    const card = (this.card = document.createElement('div'));
    card.className = 'ss-card hidden';
    document.body.appendChild(card);
    const res = (this.resume = document.createElement('div'));
    res.className = 'ss-resume hidden';
    res.textContent = ownText('Click to take the controls');
    document.body.appendChild(res);
    const intro = (this.introEl = document.createElement('div'));
    intro.className = 'ss-intro hidden';
    intro.innerHTML = `<div class="ss-intro-k"></div><div class="ss-intro-t"></div><div class="ss-intro-v"></div><div class="ss-intro-s"></div><div class="ss-intro-x">${ownText('Press any key to skip')}</div>`;
    document.body.appendChild(intro);
    const ann = (this.annEl = document.createElement('div'));
    ann.className = 'ss-ann';
    document.body.appendChild(ann);
  }

  bind() {
    const on = (el, ev, fn, opts) => {
      el.addEventListener(ev, fn, opts);
      this.handlers.push(() => el.removeEventListener(ev, fn, opts));
    };
    on(window, 'keydown', e => this.keyDown(e), true);
    on(window, 'keyup', e => this.keyUp(e), true);
    on(window, 'mousedown', e => this.mouseDown(e), true);
    on(window, 'mouseup', e => this.mouseUp(e), true);
    on(window, 'mousemove', e => this.mouseMove(e), true);
    on(window, 'wheel', e => this.wheel(e), { capture: true, passive: false });
    on(window, 'contextmenu', e => {
      if (this.flying || this.state === 'foot' || this.state === 'gun') e.preventDefault();
    }, true);
    on(window, 'blur', () => {
      this.keys.clear();
      if (this.foot) this.foot.preparing = false;
      this.mouse.l = this.mouse.r = this.mouse.m = false;
    });
    on(document, 'pointerlockchange', () => this.updatePointerLock());
  }

  // Ends the RTS movie camera and the unit track camera: both hide the HUD, and the craft and overlord views
  // run their own cameras, so one left on only shows as a missing interface.
  dropRtsCams() {
    const g = this.game;
    try {
      // Scripted shots too (the galactic battle's opening flyby): they only advance from the cinematic camera's own
      // override, which these views replace, so one left running never ends and keeps the HUD hidden.
      if (g.cine?.on) g.cine.stop();
      if (g.ui?.track?.on || g.ui?.following) g.ui.endTrack();
    } catch {}
  }

  typing(e) {
    return e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName);
  }

  inView(e) {
    const t = e.target;
    return !!t && (t === this.orbitLink?.shooter.canvas() || t === this.r.dom || this.r.dom.contains(t) || t === document.body);
  }

  keyDown(e) {
    const g = this.game;
    if (this.setEl && !this.setEl.classList.contains('hidden')) {
      if (e.code !== 'Escape' || g.menus?.open) return;
      this.setEl.classList.add('hidden');
      e.stopImmediatePropagation();
      return;
    }
    if (this.typing(e) || this.state === 'over') return;
    if (g.menus && g.menus.open) return;
    if (e.code === 'Escape' || /^F\d+$/.test(e.code)) return;
    if (this.openChat(e)) return;
    if (this.toggleOrbitMap && this.state !== 'intro' && pressed(e, 'SHOOTER_MAP')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.toggleOrbitMap();
      return;
    }
    // The movie and squad cameras (Space by default) hide the whole HUD; pressed on the intro or deploy screen
    // they stayed on unseen and left the overlord view without its interface after launch.
    if ((this.state === 'intro' || this.state === 'deploy') && (pressed(e, 'BATTLE_CAM') || pressed(e, 'SQUAD_CAM'))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (this.state === 'intro' && this.introAt) this.endIntro();
      return;
    }
    if (this.state === 'intro') {
      if (!this.introAt) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.endIntro();
      return;
    }
    if (this.state === 'deploy') {
      if (e.target === this.orbitLink?.backEl) return;
      if (this.scoreScreen?.hold(e.code) || (this.deployScreen?.listens && !this.typing(e) && this.deployScreen.key(e.code))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.deployScreen?.leavesEnter ?? true) this.launch();
      }
      return;
    }
    if (this.state === 'command') {
      if (!e.repeat && this.ov.keyPress(e.code)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (this.scenes.isOn) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && /^(Space|Enter|NumpadEnter)$/.test(e.code)) this.scenes.skip();
      return;
    }
    if (this.ownKey(e)) return;
    // This handler stops the key before the base UI sees it, so the HUD toggle has to happen here.
    if (pressed(e, 'TOGGLE_HUD') && /^(fly|dead|foot|gun)$/.test(this.state)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) document.body.classList.toggle('hud-hidden');
      return;
    }
    if (this.state === 'gun') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') this.leaveGun();
      else this.ov.keyPress(e.code);
      return;
    }
    if (this.state !== 'fly' && this.state !== 'dead' && this.state !== 'foot') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (this.state !== 'fly' && this.state !== 'foot') return;
    const first = !this.keys.has(e.code);
    // a key the mode's own layout leaves out does nothing
    if (!this.layout) this.keys.add(e.code);
    if (!first || e.repeat) return;
    // I shows the controls card, as in land Battlefront.
    if (pressed(e, 'SHOOTER_CONTROLS')) return this.toggleHelp();
    if (this.state === 'foot') {
      if (pressed(e, 'DIRECT_VIEW')) return this.switchPilotView();
      if (pressed(e, 'SHOOTER_GRENADE')) return this.prepareThrow();
      return this.footPress(e.code);
    }
    if (this.ov.keyPress(e.code)) return;
    if (this.layout && !/Enter$/.test(e.code)) return;
    this.press(e.code, e.shiftKey);
  }

  // The key a mode has for chat works from the first launch screen on. Without other players it does nothing.
  openChat(e) {
    if (this.flightKeys?.of(e.code) !== 'Chat' || this.kind === 'ship' || this.state === 'intro') return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat || !(this.game.spaceNet?.chat || this.game.lock)) return true;
    this.keys.clear();
    this.mouse.l = this.mouse.r = false;
    this.game.openChat();
    return true;
  }

  // While a line is typed the craft flies straight on.
  get isChatting() {
    return !!this.game.chatDlg;
  }

  // The keys of the mode's own while a craft is flown.
  get layout() {
    return this.state === 'fly' && this.kind === 'fighter' ? this.flightKeys : null;
  }

  ownKey(e) {
    const code = this.layout?.of(e.code),
      picks = this.layout && this.views && this.keys.has('Pick_View') && (e.repeat || this.views.pick(e.code));
    if (!code && !picks) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat && !picks) this.hold(code);
    return true;
  }

  // A key or button of the layout goes down.
  hold(code) {
    if (this.keys.has(code) || this.pilotWatch?.locked.has(code)) return;
    this.keys.add(code);
    this.press(code, false);
  }

  keyUp(e) {
    this.keys.delete(e.code);
    if (this.flightKeys) this.keys.delete(this.flightKeys.of(e.code));
    // (or letting Alt go opens the menu of the browser)
    if (this.flying && this.layout?.of(e.code)) e.preventDefault();
    if (this.foot?.preparing && !held(this.keys, 'SHOOTER_GRENADE') && !this.pad.held[BTN.LB]) this.releaseThrow();
    if (this.flying && !this.typing(e) && e.code !== 'Escape') e.stopImmediatePropagation();
  }

  mouseDown(e) {
    if (this.state === 'over') return;
    const g = this.game;
    if (g.menus && g.menus.open) return;
    if (this.state === 'intro') {
      if (!this.introAt || !this.inView(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.endIntro();
      return;
    }
    if (this.state === 'deploy') {
      if (!this.inView(e) || e.button === 1 || this.scenes.riding) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.button !== 0) return;
      const h = g.ui && g.ui.pick(e.clientX, e.clientY);
      const c = h && this.cands.find(x => x === h || (x.isSquad && h.squad === x));
      if (c) {
        const now = performance.now();
        if (this.pick === c && now - (this.clickAt || 0) < 400) this.launch();
        else this.choose(c);
        this.clickAt = now;
      }
      return;
    }
    if (!this.flying && this.state !== 'dead' && this.state !== 'foot' && this.state !== 'gun') return;
    if (!this.inView(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (this.isChatting) return;
    if (!this.locks) {
      this.lockPointer();
      return;
    }
    if (this.scenes.isOn) return this.scenes.skip();
    if (this.state === 'foot' || this.state === 'gun') {
      if (e.button === 0) this.mouse.l = true;
      else if (e.button === 2) this.mouse.r = true;
      return;
    }
    if (this.state !== 'fly') return;
    if (e.button === 0) {
      this.mouse.l = true;
      if (this.kind === 'ship') {
        const before = this.target;
        this.targetAtReticle(true);
        if (this.target === before && this.under && this.under !== before && this.under.player.team !== this.me.player.team) this.setTarget(this.under);
      }
    } else if (e.button === 2) {
      this.mouse.r = true;
      this.mouse.rDown = true;
    } else if (e.button === 1) {
      this.mouse.m = true;
      const own = this.layout?.of('Mouse_Middle');
      if (own) this.hold(own);
      else this.targetAtReticle(false);
    }
  }

  mouseUp(e) {
    if (e.button === 0) this.mouse.l = false;
    else if (e.button === 2) this.mouse.r = false;
    else if (e.button === 1) {
      this.mouse.m = false;
      if (this.flightKeys) this.keys.delete(this.flightKeys.of('Mouse_Middle'));
    }
    if (this.flying && this.inView(e)) e.stopImmediatePropagation();
  }

  mouseMove(e) {
    if (this.isChatting) return;
    if (!(this.flying || this.state === 'foot' || this.state === 'gun') || !this.locks) return;
    if (Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0) > 3) {
      this.pad.active = false;
      if (this.flightStick.isActive) this.flightStick.sleep();
    }
    this.mouse.dx += e.movementX || 0;
    this.mouse.dy += e.movementY || 0;
  }

  wheel(e) {
    if (this.state === 'command') {
      if (this.inView(e) && this.ov.wheelCommand(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (this.state === 'gun') {
      // a gun seat has no camera distance: scrolling out only builds the pull toward the tactical view
      if (!this.inView(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.ov.wheelOut(e);
      return;
    }
    if (!this.flying && this.state !== 'dead' && this.state !== 'foot') return;
    if (!this.inView(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const own = this.layout?.of(e.deltaY > 0 ? 'Wheel_Down' : 'Wheel_Up');
    if (own) return this.press(own, false);
    const max = this.kind === 'ship' ? 4 : 2.6;
    if (this.state === 'fly' && this.ov.wheelFly(e, this.cam.dist >= max - 1e-6)) return;
    const k = Math.exp((e.deltaY > 0 ? 1 : -1) * 0.12);
    this.cam.dist = clamp(this.cam.dist * k, this.kind === 'ship' ? 0.4 : 0.6, max);
  }

  isDecor(u) {
    return isDecor(u);
  }

  // A Planetary flight keeps one lock on the surface canvas across both views.
  updatePointerLock() {
    const target = this.orbitLink?.shooter.canvas() || this.r.dom;
    this.locks = (!this.orbitLink || this.orbitLink.inSpace) && target.ownerDocument.pointerLockElement === target;
    this.resume.classList.toggle('hidden', this.locks || !this.flying);
  }

  unlockPointer() {
    if (this.orbitLink && !this.orbitLink.inSpace) return;
    const target = this.orbitLink?.shooter.canvas() || this.r.dom;
    if (target.ownerDocument.pointerLockElement === target) target.ownerDocument.exitPointerLock();
  }

  lockPointer() {
    if (this.orbitLink) {
      if (this.orbitLink.inSpace) this.orbitLink.shooter.lock();
      this.updatePointerLock();
      return;
    }
    lockMouse(this.r.dom);
  }

  press(code, shift) {
    if (this.pilotWatch && !this.pilotWatch.takes(code)) return;
    const fighter = this.kind === 'fighter';
    if (fighter && FLIGHT_COMMANDS[code]) return FLIGHT_COMMANDS[code](this);
    const k = code.replace(/^Key/, '').replace(/^Digit/, '');
    if (code === 'Enter' || code === 'NumpadEnter') return this.leave();
    if (code === 'ArrowLeft') return this.power(0, shift);
    if (code === 'ArrowUp') return this.power(1, shift);
    if (code === 'ArrowRight') return this.power(2, shift);
    if (code === 'ArrowDown') return this.power(-1, shift);
    if (code === 'Tab') return this.cycleTarget(fighter || shift);
    if (k === 'R') return this.targetAttacker();
    if (/^[1-6]$/.test(k)) return this.ability(+k - 1);
    if (fighter) {
      if (k === 'E' && this.landPad(this.me)) return this.land();
      if (k === 'T') return this.targetAtReticle(false);
      if (k === 'V') return this.cycleSub(1);
      if (k === 'X') return this.countermeasure();
      if (k === 'Z') return this.switchGuns();
      if (k === 'N') return this.switchLauncher();
      if (k === 'G') return this.toggleWing();
      if (this.cockpit && pressed({ code }, 'DIRECT_VIEW')) return this.cockpit.toggle();
      if (k === 'B') {
        this.cam.dist = this.cam.dist > 1.3 ? 0.8 : this.cam.dist > 0.95 ? 1.6 : 1.05;
        return;
      }
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        if (this.canBoost) this.sound('Unit_Turbo_Boost');
      }
      return;
    }
    if (k === 'W' || k === 'S') return;
    if (k === 'E') return this.setStep(this.step + 1);
    if (k === 'Q') return this.setStep(this.step - 1);
    if (k === 'B') {
      this.helm = !this.helm;
      this.say(this.helm ? 'Helm: bringing guns to bear' : 'Helm: manual', this.helm ? COL.own : COL.dim);
      this.sound('GUI_Toggle_Generic');
      return;
    }
    if (k === 'V') return this.volley();
    if (k === 'G') return this.fleetOrder(this.keys.has('ControlLeft') || this.keys.has('ControlRight') ? 'free' : shift ? 'follow' : 'attack');
    if (k === 'C') {
      this.camTarget = !this.camTarget;
      this.say(this.camTarget ? 'Camera on target' : 'Camera free', COL.dim, 1);
      return;
    }
    if (k === 'X') return this.cycleSub(shift ? -1 : 1);
    if (k === 'F') {
      this.fireAtWill = !this.fireAtWill;
      this.say(this.fireAtWill ? 'Fire at will' : 'Hold fire', this.fireAtWill ? COL.own : COL.warn);
      this.sound(this.fireAtWill ? 'GUI_Toggle_Hunt_On' : 'GUI_Toggle_Hunt_Off');
      return;
    }
    if (code === 'Space') {
      this.focus = !this.focus;
      this.say(this.focus ? 'Focus fire on target' : 'Focus fire off', this.focus ? COL.own : COL.warn);
      this.sound('GUI_Toggle_Generic');
      return;
    }
    if (k === 'Z') {
      this.showArcs = !this.showArcs;
      CFG.arcs = this.showArcs;
      saveCfg();
    }
  }

  setStep(n) {
    const s = clamp(n, 0, STEPS.length - 1);
    if (s === this.step) return;
    this.step = s;
    this.sound('GUI_Dial_Switch_SFX');
  }

  say(text, color = COL.warn, secs = 1.8) {
    this.flash.text = ownLine(text);
    this.flash.color = color;
    this.flash.until = performance.now() + secs * 1000;
  }

  sound(name, x, y) {
    if (!name) return;
    const A = this.game.audio;
    if (x === undefined && this.me) {
      x = this.me.x;
      y = this.me.y;
    }
    try {
      if (x === undefined) A.play(name);
      else A.play(name, x, y);
    } catch {}
  }

  tone(kind, loud = 1) {
    const A = this.game.audio,
      ctx = A && A.ctx;
    if (!ctx || !A.master) return;
    const t = ctx.currentTime;
    const beep = (f, d, type, g, at = 0, f2 = f) => {
      const o = ctx.createOscillator(),
        a = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t + at);
      if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + at + d);
      a.gain.setValueAtTime(0.0001, t + at);
      a.gain.exponentialRampToValueAtTime(g * loud, t + at + 0.006);
      a.gain.exponentialRampToValueAtTime(0.0001, t + at + d);
      o.connect(a);
      a.connect(A.master);
      o.start(t + at);
      o.stop(t + at + d + 0.02);
    };
    if (kind === 'hit') beep(1900, 0.035, 'square', 0.035);
    else if (kind === 'shield') beep(1200, 0.04, 'triangle', 0.05);
    else if (kind === 'kill') {
      beep(880, 0.08, 'square', 0.05);
      beep(1320, 0.12, 'square', 0.05, 0.07);
    } else if (kind === 'lockon') beep(1800, 0.045, 'sine', 0.07);
    else if (kind === 'locked') {
      beep(2400, 0.08, 'sine', 0.08);
      beep(2400, 0.08, 'sine', 0.08, 0.1);
    } else if (kind === 'warn') beep(980, 0.07, 'square', 0.05, 0, 760);
    else if (kind === 'ann') {
      beep(660, 0.09, 'sine', 0.045);
      beep(990, 0.14, 'sine', 0.045, 0.08);
    } else if (kind === 'annBad') {
      beep(520, 0.12, 'triangle', 0.05);
      beep(390, 0.18, 'triangle', 0.05, 0.1);
    } else if (kind === 'ace') {
      beep(880, 0.08, 'sine', 0.05);
      beep(1175, 0.08, 'sine', 0.05, 0.08);
      beep(1480, 0.2, 'sine', 0.05, 0.16);
    }
    else if (kind === 'empty') beep(260, 0.05, 'square', 0.05);
    else if (kind === 'pip') beep(1500, 0.03, 'sine', 0.05);
  }

  candidates() {
    const w = this.world,
      me = this.game.human,
      out = [],
      best = new Map(),
      TC = this.typeCount;
    TC.clear();
    if (!me) return out;
    if (this.offers.mine) return this.offers.mine.slice();
    // In multiplayer every person on a side picks from the same craft: the director spawns them for one of them.
    const N = this.net,
      ours = p => p === me || !!(N && p && p.team === me.team && N.personPlayer(p)),
      flown = e => !!(N && e !== this.ent && N.pilotName(e));
    for (const s of w.squads) {
      const f = s.fighters[0];
      if (s.dead || !ours(s.player) || !f || f.dead || s.hyper || f.hyper || f.suspended || f.scriptHidden || flown(s) || flown(f)) continue;
      if (s.fighters.length > 1) {
        out.push(s);
        continue;
      }
      TC.set(s.type, (TC.get(s.type) || 0) + 1);
      const b = best.get(s.type),
        v = f.healthFrac * 2 + (s === this.pick ? 5 : 0) - (s.flight && s.flight.lead !== s ? 0.5 : 0);
      if (!b || v > b[1]) best.set(s.type, [s, v]);
    }
    for (const [s] of best.values()) out.push(s);
    const H = this.director.hangarOf(me.team);
    if (H) {
      for (let i = out.length - 1; i >= 0; i--) if (out[i].isSquad) out.splice(i, 1);
      const n = H.slots.filter((_, i) => H.ready(i)).length,
        first = H.slots.find(x => x.type);
      const E = (this.hangarPick ||= { isHangar: true, id: 'hangar', name: 'Hangar', H, type: null, x: 0, y: 0, sizeClass: 'HANGAR', healthFrac: 1, ready: 0 });
      E.H = H;
      E.type = first ? first.type : H.order && H.order[0] ? H.order[0] : null;
      E.x = H.x;
      E.y = H.y;
      E.ready = n;
      E.healthFrac = H.slots.length ? n / H.slots.length : 0;
      out.unshift(E);
    }
    for (const u of w.units) {
      if (u.dead || !ours(u.player) || u.squad || !u.isMobile || u.hyper || u.suspended || u.construction || u.isSpecialWeapon || flown(u)) continue;
      // (a warship the director keeps in a task force is still the player's to take)
      if (u.noAI && u.pilot !== this && !u.tfHeld) continue;
      if (!u.targetableUnit || u.scriptHidden) continue;
      if (!u.isFighter && !(u.hasWeapons || u.abilities.length) && !(u.maxSpeed > 0)) continue;
      if (strayCraft(u)) continue;
      out.push(u);
    }
    for (const e of this.seatCandidates()) out.push(e);
    return out;
  }

  // Free gunner seats on friendly warships, whoever flies them.
  seatCandidates() {
    const w = this.world,
      team = this.game.human.team,
      out = [],
      keep = new Set();
    for (const u of w.units) {
      if (u.dead || u.hyper || u.suspended || u.construction || !u.player || u.player.team !== team || !u.isMobile || !seatable(u)) continue;
      const seats = seatsOf(w, u);
      for (const key of Object.keys(seats)) {
        if (this.seatTaken(u, key)) continue;
        const id = 'seat:' + u.id + ':' + key;
        let e = this.seatPicks.get(id);
        if (!e || e.ship !== u)
          this.seatPicks.set(
            id,
            (e = { isSeat: true, id, ship: u, key, name: `${u.name || u.type.name} · ${ownText(SEAT_NAMES[key])}`, type: u.type, x: u.x, y: u.y, sizeClass: 'GUNNER', healthFrac: 1, hardpoints: seats[key], maxHealth: u.maxHealth, maxShield: u.maxShield, maxSpeed: u.maxSpeed })
          );
        e.x = u.x;
        e.y = u.y;
        e.healthFrac = u.healthFrac;
        keep.add(id);
        out.push(e);
      }
    }
    for (const id of this.seatPicks.keys()) if (!keep.has(id)) this.seatPicks.delete(id);
    return out;
  }

  seatTaken(ship, key) {
    return this.net && this.net.role !== 'host' ? this.net.seatTaken(ship, key) : !!this.seats.holder(ship, key);
  }

  groupOf(e) {
    if (e.isSeat) return 'GUNNER';
    if (e.isHangar) return 'HANGAR';
    if (e.isOffer) return e.section;
    if (heroOf(e)) return 'HERO';
    const c = e.sizeClass || leadOf(e).sizeClass;
    return c === 'STRUCTURE' ? 'CAPITAL' : c;
  }

  sides() {
    const g = this.game,
      w = this.world,
      team = g.human.team,
      ours = [],
      theirs = [];
    for (const p of w.players) {
      if (p.id < 0 || p.team.mapSide) continue;
      const n = sideName(p) || ownText('Unknown'),
        L = p.team === team ? ours : theirs;
      if (!L.includes(n)) L.push(n);
    }
    return { ours, theirs };
  }

  mapName() {
    const m = this.game.map;
    return (m && (db.t(m.textId) || m.planet)) || ownText('Space battle');
  }

  biggest(mine) {
    const team = this.game.human.team;
    let best = null,
      bv = -1;
    for (const u of this.world.units) {
      if (u.dead || u.hyper || u.player.id < 0 || u.isFighter || (u.player.team === team) !== mine) continue;
      if (!u.isMobile && !u.isStation) continue;
      const v = (WORTH[u.sizeClass] || 100) + (u.isStation ? 2500 : 0) + (u.maxHealth || 0) * 0.01;
      if (v > bv) {
        bv = v;
        best = u;
      }
    }
    return best;
  }

  center(mine) {
    const team = this.game.human.team;
    let x = 0,
      y = 0,
      z = 0,
      n = 0;
    for (const u of this.world.units) {
      if (u.dead || u.hyper || u.player.id < 0 || (u.player.team === team) !== mine || (!u.isMobile && !u.isStation)) continue;
      x += u.x;
      y += u.y;
      z += u.z || 0;
      n++;
    }
    return n ? { x: x / n, y: y / n, z: z / n } : null;
  }

  startIntro() {
    this.state = 'intro';
    this.deploy.classList.add('hidden');
  }

  introStep(real) {
    const g = this.game,
      now = performance.now();
    if (!this.introAt) {
      if (activeLoadScreen() || this.world.time < 0.3) return;
      const E = this.biggest(false),
        A = this.biggest(true);
      if (!E && !A) {
        this.endIntro();
        return;
      }
      this.introAt = now;
      this.introUntil = now + INTRO.ms;
      const ec = this.center(false),
        ac = this.center(true);
      this.introShots = {
        E,
        A,
        ec: ec || (E ? { x: E.x, y: E.y, z: E.z || 0 } : { x: 0, y: 0, z: 0 }),
        ac: ac || (A ? { x: A.x, y: A.y, z: A.z || 0 } : { x: 0, y: 0, z: 0 }),
        a0: Math.random() * Math.PI * 2
      };
      const S = this.sides(),
        el = this.introEl;
      el.querySelector('.ss-intro-k').textContent = this.screens.label('Mode_Name');
      el.querySelector('.ss-intro-t').textContent = this.mapName();
      el.querySelector('.ss-intro-v').innerHTML = `<b>${esc(S.ours.join(' + ') || ownText('Allies'))}</b><span>${ownText('vs')}</span><i>${esc(S.theirs.join(' + ') || ownText('Enemy'))}</i>`;
      el.classList.remove('hidden');
      this.introLine = -1;
      this.r.cameraOverride = dt => this.introCamera(dt);
    }
    // (a mod's HUD that draws scenes draws this one)
    this.introEl.classList.toggle('hidden', !!this.flightHud?.drawsScenes);
    if (g.paused || (g.menus && g.menus.open)) {
      this.introAt += real * 1000;
      this.introUntil += real * 1000;
    }
    if (now >= this.introUntil) {
      this.endIntro();
      return;
    }
    const k = (now - this.introAt) / INTRO.ms,
      line = k < 0.5 ? 0 : 1;
    if (line !== this.introLine) {
      this.introLine = line;
      const sEl = this.introEl.querySelector('.ss-intro-s'),
        sh = this.introShots,
        team = g.human.team;
      let enemies = 0,
        station = null;
      for (const u of this.world.units)
        if (!u.dead && u.player.id >= 0 && u.player.team !== team) {
          if (u.isMobile && !u.isFighter) enemies++;
          if (u.isStation) station = u;
        }
      sEl.textContent =
        line === 0
          ? sh.E
            ? (sh.E.isStation ? ownText('Enemy station: {name}', { name: sh.E.name }) : ownText('Enemy flagship: {name}', { name: sh.E.name })) + (enemies ? ownText(' · Warships: {enemies}', { enemies }) : '')
            : ownText('Enemy forces inbound')
          : (station && this.screens.label('Objective_Station')) || this.screens.label('Objective');
      sEl.style.animation = 'none';
      void sEl.offsetWidth;
      sEl.style.animation = '';
    }
  }

  // The opening for a HUD that draws scenes itself.
  openingScene() {
    if (this.state !== 'intro' || !this.introAt) return null;
    const { ours, theirs } = this.sides();
    return { kind: 'Opening', title: this.screens.label('Mode_Name') || this.mapName(), detail: `${ours.join(' + ')} \u00b7 ${theirs.join(' + ')}`, length: INTRO.ms / 1000, began: this.introAt / 1000 };
  }

  introCamera() {
    const S = this.introShots,
      cam = this.r.camera;
    if (!S) return;
    const now = performance.now(),
      k = clamp((now - this.introAt) / INTRO.ms, 0, 1),
      ease = t => t * t * (3 - 2 * t);
    if (k < 0.5 && (S.E || !S.A)) {
      const t = ease(k / 0.5),
        E = S.E && !S.E.dead ? S.E : null,
        c = E ? { x: E.x, y: E.y, z: E.z || 0 } : S.ec,
        R = E ? Math.max(sizeOf(E), 120) : 400,
        a = S.a0 + t * 0.8,
        r = R * (2.8 - 0.9 * t);
      cam.position.set(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, c.z + R * (0.7 - 0.45 * t));
      cam.up.set(0, 0, 1);
      cam.lookAt(c.x, c.y, c.z + R * 0.1);
    } else {
      const t = ease(S.E ? (k - 0.5) / 0.5 : k),
        A = S.A && !S.A.dead ? S.A : null,
        c = A ? { x: A.x, y: A.y, z: A.z || 0 } : S.ac,
        R = A ? Math.max(sizeOf(A), 120) : 400;
      let dx = S.ec.x - c.x,
        dy = S.ec.y - c.y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      const back = R * (3.4 - 1.6 * t),
        side = R * 0.9 * (1 - t);
      cam.position.set(c.x - dx * back - dy * side, c.y - dy * back + dx * side, c.z + R * (1.1 - 0.65 * t));
      cam.up.set(0, 0, 1);
      const f = 0.25 + 0.35 * t;
      cam.lookAt(c.x + (S.ec.x - c.x) * f, c.y + (S.ec.y - c.y) * f, c.z + ((S.ec.z || 0) - c.z) * f);
    }
    if (cam.fov !== 50) {
      cam.fov = 50;
      cam.updateProjectionMatrix();
    }
  }

  endIntro() {
    if (this.state !== 'intro') return;
    this.introEl.classList.add('hidden');
    this.introUntil = 0;
    this.openDeploy();
    const f = this.game.human.faction,
      ev = f && f.str('Reinforcements_Selection_SFXEvent');
    if (ev) this.sound(ev);
  }

  // The in-game menu's Auto Resolve: settles the battle for this player; a multiplayer client asks the host, which
  // settles it for the client's side.
  autoResolve() {
    const g = this.game;
    if (this.net && this.net.role !== 'host') {
      this.net.session.send(0, { k: 'ss-do', a: 'resolve' });
      return true;
    }
    if (this.resolveFor(g.human)) return true;
    this.announce(refusalText(g.retreat, g.human), 'bad');
    return false;
  }

  // Settles the battle from what each side has left, for `player`: a galactic battle by the campaign's own auto
  // resolve, a skirmish by the director (field units plus tickets). Returns false when it was refused.
  resolveFor(player) {
    const g = this.game;
    if (g.over || g.orbitalWin || g.world.winner || !player || !battlefrontResolveAllowed(g)) return false;
    if (g.setup.campaign) return !!g.autoResolveNow(player);
    return this.director.resolveSkirmish(player);
  }

  // script: whether the mode's own script said it
  announce(line, tone = 'info', detail = '', script = false) {
    const text = ownLine(line),
      sub = ownLine(detail);
    const el = this.annEl;
    if (!el || !this.screens.shows('Announcements')) return;
    this.tone(tone === 'bad' ? 'annBad' : tone === 'ace' ? 'ace' : 'ann');
    this.news.unshift({ text, tone, detail: sub, script, at: performance.now() });
    this.news.length = Math.min(this.news.length, 4);
    if (this.flightHud?.replaces('Announcements')) return;
    const d = document.createElement('div');
    d.className = tone;
    d.textContent = text;
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      d.appendChild(s);
    }
    el.appendChild(d);
    while (el.children.length > 3) el.firstChild.remove();
    setTimeout(() => d.remove(), ANN.ms);
  }

  voice(name) {
    const w = this.world;
    if (!name || w.time - this.voAt < VO_GAP) return;
    this.voAt = w.time;
    this.sound(name);
  }

  watch() {
    const w = this.world,
      team = this.game.human.team;
    if (w.time - this.annAt < ANN.every) return;
    this.annAt = w.time;
    let ours = 0,
      theirs = 0;
    const came = { ours: [], theirs: [] };
    for (const u of w.units) {
      if (u.dead || u.player.id < 0) continue;
      const mine = u.player.team === team;
      // (those still in hyperspace count: they are no losses)
      if (u.isMobile) {
        const v = WORTH[u.sizeClass] || 100;
        if (mine) ours += v;
        else theirs += v;
      }
      if (!this.annSeen.has(u)) {
        this.annSeen.add(u);
        if (this.annInit && u.isMobile && !u.isFighter && !u.scriptOrders && BIG.has(u.sizeClass)) (mine ? came.ours : came.theirs).push(u.name);
      }
      if (u.isStation && u.maxShield > 0) {
        const was = this.shieldWas.get(u) ?? u.shield;
        if (was > 0 && u.shield <= 0) this.announce(mine ? ownText('Our station shields are down') : ownText('Enemy station shields down'), mine ? 'bad' : 'good', u.name);
        this.shieldWas.set(u, u.shield);
      }
    }
    this.annInit = true;
    if (w.time - this.tkAt >= 5) {
      this.tkAt = w.time;
      const tk = this.tickets();
      if (tk) this.tkHist.push([w.time, tk.ours, tk.theirs]);
    }
    for (const [key, list, text, tone] of [
      ['theirs', came.theirs, ownText('Enemy reinforcements'), 'bad'],
      ['ours', came.ours, ownText('Reinforcements arriving'), 'good']
    ])
      if (list.length && w.time - this.reinforceAt[key] > ANN.reinforce) {
        this.reinforceAt[key] = w.time;
        this.announce(text, tone, [...new Set(list)].slice(0, 3).join(', '));
      }
    const F = this.force;
    F.ours = Math.max(F.ours, ours);
    F.theirs = Math.max(F.theirs, theirs);
    if (!F.theirsSaid && F.theirs >= ANN.floor && theirs <= F.theirs * ANN.broken) {
      F.theirsSaid = true;
      this.announce(ownText('The enemy fleet is breaking'), 'good', ownText('Finish them'));
    }
    if (!F.oursSaid && F.ours >= ANN.floor && ours <= F.ours * ANN.broken) {
      F.oursSaid = true;
      this.announce(ownText('Our fleet is taking heavy losses'), 'bad', ownText('Hold the line'));
    }
  }

  announceDeath(u, mine) {
    if (u.player.id < 0) return;
    const hero = heroOf(u),
      big = u.isStation || (u.isMobile && !u.isFighter && BIG.has(u.sizeClass));
    if (!big && !hero) return;
    const ally = u.player.team === this.game.human.team,
      down = ally
        ? (u.isStation ? ownText('Allied station down') : hero ? ownText('Allied hero down') : ownText('Allied ship down'))
        : (u.isStation ? ownText('Enemy station down') : hero ? ownText('Enemy hero down') : ownText('Enemy ship down'));
    this.announce(
      ally ? ownText('{name} lost', { name: u.name }) : ownText('{name} destroyed', { name: u.name }),
      ally ? 'bad' : mine ? 'ace' : 'good',
      mine ? ownText('Your kill') : down
    );
  }

  engineStep() {
    const A = this.game.audio,
      ctx = A && A.ctx;
    if (!ctx || !A.master) return;
    const u = this.me,
      g = this.game,
      want =
        u && !u.dead && this.state === 'fly' && !A.menuOnly && !g.paused && !(g.menus && g.menus.open)
          ? u.type.str('SFXEvent_Engine_Cinematic_Focus_Loop') || u.type.str('SFXEvent_Engine_Moving_Loop') || u.type.str('SFXEvent_Engine_Idle_Loop')
          : '';
    let E = this.engine;
    if (E && E.event !== want) {
      this.stopEngine();
      E = null;
    }
    if (want && !E) {
      const ev = db.sfx.get(want.trim().toUpperCase()),
        samples = ev ? ev.list('Samples') : [];
      if (!samples.length) return;
      E = this.engine = { event: want, src: null, gain: null, base: ev.num('Max_Volume', 80) / 100 };
      A.buffer(samples[Math.floor(Math.random() * samples.length)]).then(buf => {
        if (!buf || this.engine !== E) return;
        const src = ctx.createBufferSource();
        src.buffer = A.loopable(buf);
        src.loop = true;
        const gn = ctx.createGain();
        gn.gain.value = 0;
        src.connect(gn);
        gn.connect(A.master);
        src.start(0, Math.random() * buf.duration);
        E.src = src;
        E.gain = gn;
      });
    }
    if (!E || !E.src) return;
    const top = Math.max(1, u.maxSpeed || 1),
      fighter = this.kind === 'fighter',
      thr = clamp((fighter ? u.speed || 0 : Math.abs(this.sv)) / top, 0, 1),
      boost = fighter ? this.surge : 0,
      gain = A.ducked(E.base * A.sfxVolume) * (fighter ? 0.22 + 0.4 * thr + 0.22 * boost : 0.18 + 0.32 * thr),
      rate = fighter ? 0.78 + 0.34 * thr + 0.2 * boost : 0.85 + 0.2 * thr,
      t = ctx.currentTime;
    E.gain.gain.setTargetAtTime(gain, t, 0.12);
    E.src.playbackRate.setTargetAtTime(rate, t, 0.18);
  }

  stopEngine() {
    const E = this.engine,
      A = this.game.audio;
    this.engine = null;
    if (!E || !E.src || !A || !A.ctx) return;
    const t = A.ctx.currentTime;
    E.gain.gain.cancelScheduledValues(t);
    E.gain.gain.setTargetAtTime(0, t, 0.1);
    E.src.stop(t + 0.5);
    E.src.onended = () => E.gain.disconnect();
  }

  ended(won, next) {
    if (this.endEl) return;
    this.hasWon = !!won;
    this.finish();
    this.scenes.showEnding(won);
    setTimeout(() => this.showEnd(won, next), this.control.Ending_Time * 1000);
  }

  showEnd(won, next) {
    if (this.endEl) return;
    if (this.scoreScreen?.runs) return this.scoreScreen.open(won, next);
    endScreen(this, won, next);
  }

  get cfg() {
    return CFG;
  }

  saveCfg() {
    saveCfg();
  }

  groups() {
    return this.screens.sectionsOf(SECTIONS);
  }

  // What the mode's script says on the HUD and the deploy screen (controlscreens.js).
  get screens() {
    return this.world.controlScreens || NO_SCREENS;
  }

  // Something the script says to everyone, or to the team of one player; the host's page passes it on.
  announceTo(id, text, tone, detail) {
    this.net?.announce?.(id, text, tone, detail);
    if (id === null || this.world.players.find(player => player.id === id)?.team === this.game.human?.team) this.announce(text, tone, detail, true);
  }

  // A line of the mode's voices for everyone, or for the team of one player.
  speakTo(id, occasion) {
    this.net?.speak?.(id, occasion);
    if (id === null || this.world.players.find(player => player.id === id)?.team === this.game.human?.team) this.voices?.say(occasion);
  }

  // A scene of the script for everyone, or for the team of one player.
  showSceneTo(id, scene) {
    this.net?.showScene?.(id, scene);
    if (id !== null && this.world.players.find(player => player.id === id)?.team !== this.game.human?.team) return;
    if (this.flying && this.kind === 'fighter') this.offers.buyer.protect(this.ent, this.world.time + scene.length + 1);
    if (scene.letsGo) this.scenes.showAfter(this.letGo(), scene);
    else this.scenes.show(scene);
  }

  // Gives up what the player flies, which is no loss. The answer is the craft and the camera it was seen from, or null.
  letGo() {
    const { me, state, cockpit, vel } = this,
      { camera } = this.r,
      isFlown = state === 'fly' && !!me && !me.dead && !me.hyper,
      release = isFlown && releaseFrom(me, { eye: camera.position.toArray(), look: camera.getWorldDirection(_v).toArray(), velocity: vel.toArray(), lens: camera.fov, isInside: !!cockpit?.isInside });
    this.offers.buyer.letGo();
    if (state === 'gun') this.leaveGun();
    else if (state === 'foot' || state === 'fly') this.leave();
    return release || null;
  }

  // The scene of everyone, or of the team of one player, goes on with another shot.
  cutSceneTo(id, shot) {
    this.net?.cutScene?.(id, shot);
    if (id === null || this.world.players.find(player => player.id === id)?.team === this.game.human?.team) this.scenes.cutTo(shot);
  }

  // How near the camera draws in the craft or ship that is flown.
  get flightNear() {
    return this.kind === 'fighter' ? this.fighterNear() : clamp(sizeOf(this.me) * 0.03, 1, 12);
  }

  openDeploy(keepPointer = false) {
    this.state = 'deploy';
    this.deploy.classList.remove('hidden');
    this.card.classList.add('hidden');
    this.resume.classList.add('hidden');
    document.body.classList.remove('ss-fly');
    if (!keepPointer) this.unlockPointer();
    this.r.cameraOverride = null;
    this.setNear(this.camNear);
    this.r.camera.fov = this.camFov;
    this.r.camera.updateProjectionMatrix();
    const rig = this.r.rig;
    if (this.lastPos) {
      rig.x = this.lastPos.x;
      rig.y = this.lastPos.y;
    }
    rig.dist = Math.max(rig.dist, 1400);
    rig.clamp?.();
    this.listSig = '';
    if (this.deployScreen?.runs) this.pick = null;
    this.refreshList(true);
  }

  refreshList(force = false) {
    const now = performance.now();
    if (!force && now - this.listAt < 500) return;
    this.listAt = now;
    const all = (this.cands = this.candidates().filter(craft => this.screens.offers(this.groupOf(craft)) && this.controlRules.allowsCraft(craft)));
    if (this.pick && !all.includes(this.pick)) this.pick = null;
    if (!this.pick && all.length && !this.deployScreen?.runs) {
      const order = this.groups().map(g => g[0]);
      const best = [...all].sort((a, b) => {
        const ga = this.groupOf(a) === 'FIGHTER' ? 0 : 1,
          gb = this.groupOf(b) === 'FIGHTER' ? 0 : 1;
        return ga - gb || order.indexOf(this.groupOf(a)) - order.indexOf(this.groupOf(b));
      })[0];
      this.choose(best, false);
    }
    refreshDeploy(this, all);
  }

  healthOf(e) {
    const L = leadOf(e);
    if (!L) return 0;
    const f = e.isSquad ? e.healthFrac : L.healthFrac;
    return clamp(f || 0, 0, 1);
  }

  choose(e, move = true) {
    if (!e || !e.isHangar) this.waitWave = null;
    this.pick = e;
    this.launchBtn.disabled = !e;
    const ui = this.game.ui;
    if (ui && e) {
      try {
        ui.select(e.isHangar || e.isOffer ? [] : [e.isSeat ? e.ship : e]);
      } catch {}
    }
    if (move && e && !e.isOffer) {
      const L = leadOf(e),
        rig = this.r.rig;
      if (L) {
        rig.x = L.x;
        rig.y = L.y;
        rig.clamp?.();
      }
    }
    this.listSig = '';
    this.refreshList(true);
  }

  launch() {
    if (this.state !== 'deploy' || this.orbitLink?.maps.claiming) return;
    this.refreshList(true);
    const e = this.pick;
    if (!e || !this.cands.includes(e)) {
      this.tone('empty');
      return;
    }
    if (e.isHangar) {
      this.waitWave = e.H;
      this.say('Joining the next wave', COL.hud, 1.5);
      return;
    }
    if (e.isSeat) return this.takeSeat(e.ship, e.key);
    if (e.isOffer) {
      if (this.offers.buy(e)) this.say('Jumping in', COL.hud, 1.5);
      else this.tone('empty');
      return;
    }
    this.take(e);
  }

  // ---- gunner seats ----

  async takeSeat(ship, key) {
    if (this.state !== 'deploy' || this.seatAsk) return;
    let ok;
    if (this.net && this.net.role !== 'host') {
      this.seatAsk = true;
      ok = await this.net.requestSeat(ship, key);
      this.seatAsk = false;
    } else ok = !!this.seats.take(ship, key, 'me', String(this.net?.cfg?.name || 'Host').slice(0, 24));
    if (!ok || ship.dead || this.state !== 'deploy') {
      if (!ok) this.say('That seat is taken', COL.warn, 1.6);
      this.refreshList(true);
      return;
    }
    this.startGun(ship, key);
  }

  startGun(ship, key) {
    const seats = seatsOf(this.world, ship);
    this.gun = { ship, key, hardpoints: (seats && seats[key]) || [], yaw: ship.heading + SEAT_TURN[key], pitch: 0.04, aim: null, sentAt: 0, sent: '' };
    this.dropRtsCams();
    this.state = 'gun';
    this.deploy.classList.add('hidden');
    this.card.classList.add('hidden');
    document.body.classList.add('ss-fly');
    try {
      this.game.ui.select([]);
    } catch {}
    this.r.cameraOverride = () => this.gunCamera();
    this.lockPointer();
    this.say(ownText('{seat} manned - aim with the mouse, fire with the left button', { seat: ownText(SEAT_NAMES[key]) }), COL.hud, 3);
  }

  leaveGun(back = true) {
    const G = this.gun;
    if (!G) return;
    this.gun = null;
    if (this.net && this.net.role !== 'host') this.net.leaveSeat();
    else this.seats.free('me');
    this.mouse.l = false;
    if (back) this.openDeploy();
  }

  // where the seat's camera sits and which way it looks
  gunEye(out) {
    const { sight } = this.gun; // (in a VR headset: where a hand is and the way it points)
    if (sight && this.r.headset) return Object.assign(out, sight);
    const G = this.gun,
      u = G.ship,
      R = u.hitRadius || 100,
      a = u.heading + SEAT_TURN[G.key],
      cp = Math.cos(G.pitch),
      fx = Math.cos(G.yaw) * cp,
      fy = Math.sin(G.yaw) * cp,
      fz = Math.sin(G.pitch);
    out.x = u.x + Math.cos(a) * R * GUN.side - fx * R * GUN.back;
    out.y = u.y + Math.sin(a) * R * GUN.side - fy * R * GUN.back;
    out.z = (u.z || 0) + R * GUN.up - fz * R * GUN.back;
    out.fx = fx;
    out.fy = fy;
    out.fz = fz;
    return out;
  }

  // The seat itself, which a player in a VR headset looks round from.
  gunSeat() {
    const { ship, key } = this.gun,
      size = ship.hitRadius || 100,
      heading = ship.heading + SEAT_TURN[key],
      out = size * (GUN.side - GUN.back);
    return {
      place: { x: ship.x + Math.cos(heading) * out, y: ship.y + Math.sin(heading) * out, z: (ship.z || 0) + size * GUN.up },
      heading,
      size
    };
  }

  gunCamera() {
    const G = this.gun,
      cam = this.r.camera;
    if (!G) return;
    const E = this.gunEye(this.gunAt || (this.gunAt = {}));
    cam.position.set(E.x, E.y, E.z);
    cam.up.set(0, 0, 1);
    cam.lookAt(E.x + E.fx * 1000, E.y + E.fy * 1000, E.z + E.fz * 1000);
    if (cam.fov !== GUN.fov) {
      cam.fov = GUN.fov;
      cam.updateProjectionMatrix();
    }
  }

  // The ship nearest along the line of sight, else a free point far ahead.
  gunAim() {
    const G = this.gun,
      w = this.world,
      E = this.gunEye(this.gunAt || (this.gunAt = {})),
      team = G.ship.player.team;
    let best = null,
      bt = GUN.reach;
    for (const o of w.units) {
      if (o.dead || o === G.ship || o.hyper || !o.player || o.player.id < 0 || o.player.team === team || isDecor(o) || !o.targetableUnit) continue;
      const dx = o.x - E.x,
        dy = o.y - E.y,
        dz = (o.z || 0) - E.z,
        t = dx * E.fx + dy * E.fy + dz * E.fz;
      if (t <= 0 || t >= bt) continue;
      const off = Math.hypot(dx - E.fx * t, dy - E.fy * t, dz - E.fz * t);
      if (off > Math.max(20, (o.hitRadius || 20) * GUN.slack, t * GUN.cone)) continue;
      bt = t;
      best = o;
    }
    G.aimUnit = best;
    G.spot = best ? null : [E.x + E.fx * GUN.far, E.y + E.fy * GUN.far, E.z + E.fz * GUN.far];
    return best || spotAt(G.spot[0], G.spot[1], G.spot[2]);
  }

  gunStep(real) {
    const G = this.gun;
    if (!G) return;
    if (G.ship.dead) {
      this.say('Your ship is lost', COL.warn, 2);
      this.leaveGun();
      return;
    }
    const g = this.game,
      paused = !!g.paused || !!(g.menus && g.menus.open);
    G.yaw -= this.mouse.dx * 0.0026 * CFG.sens;
    G.pitch = clamp(G.pitch - this.mouse.dy * 0.0024 * CFG.sens * (CFG.invert ? -1 : 1), -1.2, 1.2);
    this.mouse.dx = this.mouse.dy = 0;
    const pad = this.pad;
    if (pad.active) {
      G.yaw -= pad.rx * real * PADC.look * CFG.sens;
      G.pitch = clamp(G.pitch + pad.ry * real * PADC.lift * CFG.sens, -1.2, 1.2);
    }
    this.followShip(G.ship);
    const aim = this.gunAim(),
      firing = !paused && (this.mouse.l || (pad.active && pad.held[BTN.RT]));
    if (this.net && this.net.role !== 'host') {
      const now = performance.now(),
        key = (G.aimUnit ? 'u' + this.net.hostId(G.aimUnit) : 's') + (firing ? 1 : 0);
      if (key !== G.sent || (firing && !G.aimUnit && now - G.sentAt >= GUN.every * 1000)) {
        if (now - G.sentAt >= GUN.every * 1000) {
          G.sent = key;
          G.sentAt = now;
          this.net.sendAim(G.aimUnit, G.spot, firing);
        }
      }
    } else {
      const H = this.seats.of('me');
      if (!H) {
        this.leaveGun();
        return;
      }
      H.aim = aim;
      H.firing = firing;
    }
    G.firing = firing;
  }

  drawGun(g, W, H) {
    const G = this.gun;
    if (!G) return;
    const u = G.ship,
      w = this.world,
      cx = W / 2,
      cy = H / 2,
      T = G.aimUnit;
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = G.firing ? COL.warn : COL.hud;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, 14, 0, Math.PI * 2);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      g.moveTo(cx + dx * 20, cy + dy * 20);
      g.lineTo(cx + dx * 30, cy + dy * 30);
    }
    g.stroke();
    // how many of the seat's guns can bear on what is aimed at
    const aim = T || (G.spot ? spotAt(G.spot[0], G.spot[1], G.spot[2]) : null);
    let alive = 0,
      bear = 0;
    for (const hp of G.hardpoints) {
      if (!hp.alive) continue;
      alive++;
      if (aim && w.canBear(u, hp, aim) && !w.restricted(hp, aim)) bear++;
    }
    if (T) {
      const d = Math.hypot(T.x - u.x, T.y - u.y, (T.z || 0) - (u.z || 0)),
        pilot = this.net ? this.net.pilotName(T) : null;
      label(g, `${pilot ? pilot + '  ·  ' : ''}${T.name || T.type.name}  ·  ${Math.round(d)} m`, cx, cy + 50, { size: 12, color: COL.foe, align: 'center', spacing: 0.08 });
    }
    label(g, ownText('{bear} of {alive} guns bear', { bear, alive }), cx, cy - 46, { size: 11, color: bear ? COL.ally : COL.dim, align: 'center', spacing: 0.08 });
    g.restore();
    this.scaled(g, W, H, (w2, h2) => {
      const bw = 300,
        x = w2 / 2 - bw / 2,
        y = h2 - 96;
      glass(g, x - 20, y - 8, bw + 40, 74, 'center');
      label(g, `${u.name || u.type.name}  ·  ${ownText(SEAT_NAMES[G.key])}`, w2 / 2, y + 10, { size: 13, color: COL.text, align: 'center' });
      meter(g, x, y + 22, bw, 6, clamp(u.healthFrac || 0, 0, 1), COL.ally, 10);
      if (u.maxShield > 0) meter(g, x, y + 33, bw, 3, clamp(u.shield / u.maxShield, 0, 1), COL.shield);
      label(g, ownText('Mouse aim  ·  Left button fire  ·  Enter leave the seat'), w2 / 2, y + 56, { size: 9, color: COL.dim, align: 'center', spacing: 0.08 });
      this.drawFeed(g, w2, h2);
    });
  }

  take(e) {
    const w = this.world,
      u = leadOf(e);
    if (!u || u.dead) return;
    this.director.claim(e);
    e.setOrder({ kind: 'idle', now: true });
    this.prevNoAI = e.noAI;
    this.userSlow = false;
    e.noAI = true;
    e.pilot = this;
    if (u !== e) u.pilot = this;
    if (e.isSquad) {
      w.dogRemove(e);
      e.target = null;
      e.fireTarget = null;
    }
    this.ent = e;
    this.me = u;
    this.sq = e.isSquad ? e : null;
    this.kind = u.isFighter ? 'fighter' : 'ship';
    this.voices?.took();
    this.fromEuler(u.heading || 0, u.pitch || 0, u.roll || 0, this.q);
    this.qPrev.copy(this.q);
    this.qShow.copy(this.q);
    _f.copy(X).applyQuaternion(this.q);
    this.vel.copy(_f).multiplyScalar(u.speed || 0);
    this.throttle = clamp(u.maxSpeed > 0 ? (u.speed || 0) / u.maxSpeed : 0.6, 0.35, 1);
    this.av.p = this.av.y = this.av.r = 0;
    this.stick.x = this.stick.y = 0;
    this.sv = u.speed || 0;
    this.tv = 0;
    this.step = this.sv > 1 ? 4 : 1;
    this.boost = 1;
    this.isBoostSpent = false;
    this.cruise = new Cruise();
    this.energy = 1;
    this.cm = 0;
    this.target = null;
    this.sub = -1;
    this.lockT = 0;
    this.locked = false;
    this.wingMode = 'form';
    this.gunHeat.cool();
    this.alternate.reset();
    this.wingOrders.reset();
    this.feel.reset();
    this.levelling = false;
    this.fireAtWill = true;
    this.focus = true;
    this.countSystems();
    this.status = null;
    for (const st of e.abilities || [])
      if (st.active && st.def.toggle && (st.def.mods.get('WEAPON_DELAY_MULTIPLIER') ?? 1) > 1) w.useAbility(e, st.def.kind, false);
    this.applyPower();
    this.buildGuns();
    for (const number of takeRearms(u)) this.rearm(number);
    this.hurtBy = null;
    this.hurtAt = -1e9;
    this.hitFlash = null;
    this.pain = 0;
    this.cam.ready = false;
    this.cam.dist = this.kind === 'ship' ? 1 : CFG.cam;
    this.cam.yaw = u.heading || 0;
    this.cam.pitch = 0.28;
    this.cam.lookYaw = this.cam.lookPitch = 0;
    this.dust.length = 0;
    this.inside.clear();
    this.bayFlight.reset();
    this.pv = this.rv = 0;
    this.ta = this.pa = this.ra = this.sa = 0;
    this.zBase = u.isFighter ? 0 : u.type.num('Layer_Z_Adjust', 0);
    if (!this.stats.flown.includes(e.name)) this.stats.flown.push(e.name);
    this.dropRtsCams();
    this.state = 'fly';
    this.deploy.classList.add('hidden');
    document.body.classList.add('ss-fly');
    try {
      this.game.ui.select([]);
    } catch {}
    this.r.cameraOverride = dt => this.camera(dt);
    this.setNear(this.kind === 'fighter' ? this.fighterNear() : clamp(sizeOf(u) * 0.03, 1, 12));
    if (this.kind === 'fighter') this.cockpit?.choose(u);
    this.lockPointer();
    this.say(`${e.name}`, COL.hud, 2.5);
    const seen = (() => {
      try {
        return JSON.parse(localStorage.getItem(HINT_KEY) || '{}');
      } catch {
        return {};
      }
    })();
    if (!seen[this.kind]) {
      seen[this.kind] = 1;
      try {
        localStorage.setItem(HINT_KEY, JSON.stringify(seen));
      } catch {}
      this.help = false;
      this.toggleHelp();
      this.helpUntil = performance.now() + 14000;
    } else if (this.help) this.renderHelp();
    const sel = u.type.str('SFXEvent_Select') || e.type.str('SFXEvent_Select');
    // (with voices of the mode's own it speaks later, out of hyperspace)
    if (sel && !this.voices?.isArriving) this.sound(sel);
    if (e.isSquad) this.director.wingmen(3);
  }

  // Ships left by their captain keep the attitude they were flown at while they lie still: the hull is drawn at the
  // orientation it had when the captain left, turned with the ship's heading since. Once the ship gets under way it
  // blends into its own pose (about two seconds) and is drawn from that again. The simulation re-syncs a ship's
  // hull from its own heading, pitch and roll every step, so this is drawn every frame after it.
  settle(real) {
    const k = 1 - Math.exp(-real * SETTLE.rate);
    for (const [u, s] of this.settling) {
      if (u.dead || u.pilot || !u.obj) {
        this.settling.delete(u);
        continue;
      }
      if (s.moving || (u.speed || 0) > SETTLE.moving) {
        s.moving = true;
        s.w -= s.w * k;
      }
      if (s.w < SETTLE.done) {
        u.view = undefined;
        u.syncObj();
        this.settling.delete(u);
        continue;
      }
      const o = u.obj;
      u.syncObj();
      _q2.setFromAxisAngle(Z, (u.heading || 0) - s.h).multiply(s.q);
      o.quaternion.slerp(_q2, s.w);
      o.updateMatrix();
      u.view = this.toEuler((s.view ||= { heading: 0, pitch: 0, roll: 0 }), _q3.copy(o.quaternion).multiply(MODEL_BACK));
    }
  }

  release() {
    const u = this.me,
      e = this.ent;
    if (!u || !e) return;
    this.cockpit?.leave();
    if (this.lift?.H.ship) {
      this.endFoot();
      this.lift.H.release(u);
      this.lift = null;
    }
    this.bayFlight.reset();
    // a captained capital ship is drawn at the attitude it was flown at; let it level out from there instead of
    // snapping back to its own (level) pose in one frame
    const v = u.view;
    if (v && u.obj && !u.isFighter && !u.dead && (Math.abs(v.pitch || 0) > 1e-3 || Math.abs(v.roll || 0) > 1e-3))
      (this.settling ||= new Map()).set(u, { q: u.obj.quaternion.clone(), h: u.heading || 0, w: 1 });
    u.view = undefined;
    this.freeFleet();
    this.volleyOwed.length = 0;
    this.helm = false;
    if (this.status) {
      const i = u.statuses.indexOf(this.status);
      if (i >= 0) u.statuses.splice(i, 1);
      this.status = null;
      refreshMods(u);
    }
    this.stopEngine();
    e.pilot = null;
    u.pilot = null;
    if (!u.isFighter && (u.pitch || u.roll)) {
      u.pitch = 0;
      u.roll = 0;
      u.syncObj();
    }
    e.noAI = this.prevNoAI;
    if (!u.dead) {
      if (u.fstate) {
        u.fstate.loop = undefined;
        u.fstate.avoid = undefined;
      }
      u.speed = Math.max(0, u.speed);
      if (!e.dead) e.setOrder({ kind: 'idle', now: true });
    }
    this.lastPos = { x: u.x, y: u.y };
    this.selfAimed?.release();
    this.selfAimed = null;
    this.me = null;
    this.ent = null;
    this.sq = null;
    this.target = null;
    this.guns = [];
    this.gun2 = [];
    this.arcView?.update([]);
  }

  // Whether the person of this page can be put into a craft now.
  get canSit() {
    return !this.scenes.isOn && /^(fly|deploy|dead|foot|gun)$/.test(this.state);
  }

  // Puts them into a craft, whatever they do, without the deploy screen.
  sitIn(craft) {
    this.leaveGun(false);
    this.endFoot();
    this.freeHome();
    this.release();
    this.lift = null;
    this.take(craft);
  }

  leave() {
    if (this.lift?.H.ship) {
      this.freeHome();
      this.release();
      this.openDeploy();
      return;
    }
    if (this.state === 'foot') {
      this.endFoot();
      this.openDeploy();
      return;
    }
    if (!this.me) return;
    this.lift = null;
    const keepPointer = !!this.me.leftSpace;
    this.freeHome();
    this.release();
    this.openDeploy(keepPointer);
  }

  wantsPad(H) {
    return this.waitWave === H || (this.state === 'foot' && !!this.foot && this.foot.H === H);
  }

  onWave(H) {
    if (this.waitWave === H && this.state === 'deploy') {
      this.waitWave = null;
      this.startFoot(H);
    }
  }

  capitalPad(u) {
    const ship = this.bayFlight.carrier;
    if (!ship || !this.controlRules.allows('Ship_Hangar')) return null;
    const bay = this.bayFlight.passage(ship);
    if (!bay || ship.hyper) return null;
    const deck = bay.deck ||= new CapitalDeck(ship, bay);
    const index = deck.available(u);
    return index < 0 ? null : { H: deck, i: index };
  }

  landPad(u) {
    if (this.kind !== 'fighter' || this.lift || !u || u.dead) return null;
    const top = u.maxSpeed * u.bonus.speed * u.mods.speed;
    if (this.bayFlight.carrier) return u.speed <= top * DOCK.speed ? this.capitalPad(u) : null;
    const H = this.director.hangarOf(this.game.human.team);
    if (!H) return null;
    if (!H.inside(u.x, u.y, u.z, -H.F * 0.2) || u.speed > top * DOCK.speed) return null;
    const p = H.toLocal(u.x, u.y, u.z, _fa);
    let best = -1,
      bd = Infinity;
    H.slots.forEach((sl, i) => {
      if (sl.loading || (sl.busy && sl.busy !== 'home') || (sl.type && sl.busy !== 'home')) return;
      const d = (sl.x - p.x) ** 2 + (sl.y - p.y) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best >= 0 ? { H, i: best } : null;
  }

  freeHome() {
    const h = this.home;
    this.home = null;
    if (!h) return;
    const sl = h.H.slots[h.i];
    if (sl && sl.busy === 'home') sl.busy = null;
  }

  land() {
    const u = this.me,
      P = this.landPad(u);
    if (!P) {
      this.tone('empty');
      return;
    }
    const { H, i } = P,
      sl = H.slots[i],
      p = H.toLocal(u.x, u.y, u.z, _fa);
    if (this.home && (this.home.H !== H || this.home.i !== i)) this.freeHome();
    this.home = null;
    if (H.ship) {
      H.begin(u, this.q, i);
      const glide = Math.max(DOCK.glide, Math.abs(sl.x - p.x) / Math.max(1, u.maxSpeed * 0.6));
      this.lift = { H, i, mode: 'land', t: 0, glide, start: H.cameraStart(this.r.camera) };
      this.bayFlight.reset();
      this.boosting = this.drifting = false;
      this.target = null;
      return;
    }
    sl.busy = 'me';
    this.lift = { H, i, mode: 'land', t: 0, fx: p.x, fy: p.y, fz: p.z, q0: this.q.clone(), rest: H.F * 0.35 };
    this.say('Landing', COL.hud, 1.2);
  }

  // The squad stays under pilot control while walking. Its lead is the
  // parked fighter, keeping its health, equipment and campaign identity.
  capitalStep(fighter, seconds) {
    const lift = this.lift;
    const deck = lift.H;
    if (deck.gone) {
      this.leave();
      return;
    }
    this.beginStep(seconds);
    lift.t += seconds;
    const launching = lift.mode === 'launch';
    if (launching) deck.launch(fighter, this.q, lift.t, LAUNCH.lift);
    else deck.land(fighter, this.q, lift.t, lift.glide, DOCK.settle);
    fighter.speed = this.sa = 0;
    this.vel.set(0, 0, 0);
    this.av.p = this.av.y = this.av.r = this.bank = 0;
    this.stick.x = this.stick.y = 0;
    this.toEuler(fighter, this.q);
    fighter.syncObj();
    if (lift.mode === 'land' && lift.t >= lift.glide + DOCK.settle) {
      lift.mode = 'parked';
      const slot = deck.slots[lift.i];
      const side = Math.sign(slot.y);
      this.r.scene.add(deck.group);
      this.startFoot(deck, { x: slot.x, y: slot.y - side * deck.F * 0.67, yaw: side * Math.PI / 2 });
      this.foot.yaw -= deck.direction * side * 0.56;
      this.foot.pitch = -0.07;
      this.foot.face = this.foot.yaw;
      this.foot.near = lift.i;
      this.foot.walker.set(this.foot.x, this.foot.y, 0, this.foot.face);
      if (this.net) this.net.boarding.start(this.foot);
      else this.foot.restoreTargeting = shelterFighter(fighter);
    } else if (launching && lift.t >= 2 * LAUNCH.lift) {
      // Hand control back over the clear centerline. The flight step
      // continues to carry the fighter with the deck until it exits.
      deck.release(fighter);
      this.lift = null;
      this.bayFlight.carrier = this.bayFlight.cameraCarrier = deck.ship;
      this.bayFlight.locate(deck.ship, deck.bay);
      this.bayFlight.remember(deck.ship);
      this.throttle = 0.55;
      this.cam.lookYaw = this.cam.lookPitch = 0;
      this.cam.q.copy(this.q);
      this.say('You have control', COL.own, 1.5);
    }
  }

  landStep(u, dt) {
    const L = this.lift,
      H = L.H,
      F = H.F,
      sl = H.slots[L.i];
    this.beginStep(dt);
    L.t += dt;
    const above = { x: sl.x, y: sl.y, z: L.rest + F * 0.8 },
      ease = k => k * k * (3 - 2 * k);
    let lx, ly, lz;
    if (L.t < DOCK.glide) {
      const k = ease(L.t / DOCK.glide);
      lx = L.fx + (above.x - L.fx) * k;
      ly = L.fy + (above.y - L.fy) * k;
      lz = L.fz + (above.z - L.fz) * k;
      this.q.slerpQuaternions(L.q0, this.fromEuler(H.yaw, 0, 0, _fq), k);
    } else {
      const k = ease(Math.min(1, (L.t - DOCK.glide) / DOCK.settle));
      lx = above.x;
      ly = above.y;
      lz = above.z + (L.rest - above.z) * k;
      this.fromEuler(H.yaw, 0, 0, this.q);
    }
    const P = H.toWorld(lx, ly, lz, _fb);
    u.x = P.x;
    u.y = P.y;
    u.z = P.z;
    u.speed = 0;
    this.vel.set(0, 0, 0);
    this.av.p = this.av.y = this.av.r = 0;
    this.toEuler(u, this.q);
    u.syncObj();
    if (L.t >= DOCK.glide + DOCK.settle) this.dismount(u, H, L.i);
  }

  dismount(u, H, i) {
    const type = u.type,
      sl = H.slots[i],
      w = this.world,
      e = this.ent;
    this.lift = null;
    sl.busy = null;
    H.stock(i, type);
    this.release();
    for (const f of e && e.isSquad ? e.fighters.slice() : [u]) if (!f.dead) w.removeUnit(f);
    if (e && e.isSquad) e.fighters.length = 0;
    this.startFoot(H, { x: sl.x - H.F * 0.6, y: sl.y + H.F * 0.15, yaw: 0 });
    this.say('Landed - pick any craft to fly again', COL.own, 2.2);
  }

  startFoot(H, at = null) {
    const g = this.game,
      me = g.human,
      P = H.F * FOOT.tall;
    this.endFoot();
    const settings = loadCfg();
    this.foot = {
      settings,
      firstPerson: this.pilotFirstPerson ?? settings.view === 'first',
      bloom: 0,
      spread: SPREAD.still,
      H,
      x: at ? at.x : H.door.x + P * 3,
      y: at ? at.y : 0,
      yaw: at ? at.yaw : 0,
      pitch: 0.18,
      P,
      face: 0,
      near: -1,
      moving: false,
      boom: 1,
      aiming: false,
      aimK: 0,
      cool: 0,
      walker: new Walker(H.group, crewOf(me.factionName), P, me.color)
    };
    this.dropRtsCams();
    this.state = 'foot';
    this.deploy.classList.add('hidden');
    this.card.classList.add('hidden');
    document.body.classList.add('ss-fly');
    try {
      g.ui.select([]);
    } catch {}
    this.foot.walker.show(!this.foot.firstPerson);
    if (H.ship) this.foot.boarding = new BoardingParty(this.foot, me, this.world);
    this.r.cameraOverride = dt => this.footCamera(dt);
    this.setNear(Math.max(0.3, P * 0.2));
    this.lockPointer();
    if (!H.ship) this.say(ownText('Walk to any fighter or bomber and press {key}', { key: this.useKey() }), COL.hud, 3);
  }

  endFoot() {
    if (!this.foot) return;
    if (this.foot.boarding) {
      this.r.camera.userData.shipInterior = false;
      this.foot.restoreTargeting?.();
      this.net?.boarding.stop();
      this.foot.boarding.dispose(this.foot);
    }
    this.foot.walker.dispose();
    if (this.foot.H.ship) this.foot.H.group.removeFromParent();
    this.foot = null;
  }

  footStep(real) {
    const F = this.foot,
      H = F.H;
    if (H.ship) {
      if (H.gone) return this.leave();
      H.refresh();
      H.showParked(this.me);
    }
    if (H.gone) {
      this.endFoot();
      this.openDeploy();
      return;
    }
    const boarding = F.boarding;
    const g = this.game,
      P = boarding?.inside ? 1 : F.P,
      paused = !!g.paused || !!(g.menus && g.menus.open);
    const zoom = !paused && (this.mouse.r || (this.pad.active && this.pad.held[BTN.LT]));
    const sensitivity = F.settings.sens * (zoom ? 0.45 * F.settings.ads : 1);
    F.yaw -= this.mouse.dx * 0.0032 * sensitivity;
    F.pitch = clamp(F.pitch + this.mouse.dy * 0.0028 * sensitivity * (F.settings.invert ? -1 : 1), -0.7, 1);
    this.mouse.dx = this.mouse.dy = 0;
    const pad = this.pad;
    if (pad.active) {
      F.yaw -= pad.rx * real * PADC.look * sensitivity;
      F.pitch = clamp(F.pitch + pad.ry * real * PADC.lift * sensitivity, -0.7, 1);
    }
    const { headset } = this.r; // (a player who sees the battle in one looks and aims with head and hand)
    headset?.lookOnFoot(F);
    let fw = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0),
      st = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    if (pad.active && (pad.lx || pad.ly)) {
      fw = -pad.ly;
      st = pad.lx;
    }
    if (headset) [fw, st] = headset.walk(fw, st, F.yaw, H.group.quaternion);
    const run = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || (pad.active && pad.held[BTN.L3]),
      len = Math.hypot(fw, st),
      moving = !paused && len > 0.05;
    F.moving = moving;
    if (moving) {
      const sp = P * (run ? FOOT.run : FOOT.walk) * real,
        cy = Math.cos(F.yaw),
        sy = Math.sin(F.yaw),
        mx = (cy * fw + sy * st) / Math.max(1, len),
        my = (sy * fw - cy * st) / Math.max(1, len);
      if (boarding?.inside) moveInside(boarding.plan, F, mx * sp, my * sp);
      else {
        let nx = F.x + mx * sp,
          ny = F.y + my * sp;
        nx = clamp(nx, -H.D / 2 + P * 0.6, H.D / 2 - P * 1.5);
        ny = clamp(ny, -H.W / 2 + P * 0.6, H.W / 2 - P * 0.6);
        for (const sl of H.slots) {
          if (!sl.holder) continue;
          const dx = nx - sl.x,
            dy = ny - sl.y,
            d = Math.hypot(dx, dy),
            R = H.F * 0.42;
          if (d < R && d > 1e-3) {
            nx = sl.x + (dx / d) * R;
            ny = sl.y + (dy / d) * R;
          }
        }
        F.x = nx;
        F.y = ny;
      }
      const want = Math.atan2(my, mx),
        e = Math.atan2(Math.sin(want - F.face), Math.cos(want - F.face));
      F.face += e * Math.min(1, real * 10);
    }
    const firing = !paused && !F.preparing && (this.mouse.l || (pad.active && pad.held[BTN.RT]));
    const aiming = zoom || firing || F.preparing;
    F.aiming = aiming;
    F.aimK += ((zoom ? 1 : 0) - F.aimK) * Math.min(1, real * 10);
    if (!paused) updateSpread(F, (moving ? (run ? SPREAD.run : SPREAD.walk) : SPREAD.still) * (zoom ? SPREAD.zoom : 1), firing, real);
    if (aiming || F.firstPerson) F.face = F.yaw;
    F.walker.set(F.x, F.y, 0, F.face);
    F.walker.play(moving ? 'MOVE' : aiming ? 'ATTACKIDLE' : 'IDLE');
    F.walker.step(real, moving ? (run ? 1.25 : 0.75) : 1);
    F.cool -= real;
    if (firing && F.cool <= 0) {
      F.cool = FOOT.every;
      if (boarding?.inside) {
        if (boarding.fire(F, this)) this.tone('hit');
      } else this.footFire();
      F.pitch = Math.max(-0.7, F.pitch - (zoom ? 0.004 : 0.009));
    }
    this.stepBolts(real);
    if (boarding?.inside) {
      if (!paused) boarding.step(F, this, Math.min(0.1, real));
      return;
    }
    if (boarding && !paused) boarding.stepCharges(F, this, Math.min(0.1, real));
    let near = -1,
      bd = (H.F * FOOT.reach) ** 2;
    H.slots.forEach((sl, i) => {
      if (!H.ready(i)) return;
      const d = (sl.x - F.x) ** 2 + (sl.y - F.y) ** 2;
      if (d < bd) {
        bd = d;
        near = i;
      }
    });
    F.near = near;
  }

  footFire() {
    const F = this.foot,
      H = F.H,
      { headset } = this.r,
      cam = headset?.aimFrom ?? this.r.camera,
      w = this.world;
    this.footCamera();
    _fv.set(0, 0, -1).applyQuaternion(cam.quaternion);
    scatterShot(_fv, _fv, F.spread).normalize();
    const o = cam.position,
      L = H.toLocal(o.x, o.y, o.z, _fa),
      d = H.ship ? _fv.clone().applyQuaternion(H.inverse).toArray() : [H.cos * _fv.x + H.sin * _fv.y, H.cos * _fv.y - H.sin * _fv.x, _fv.z],
      lo = [-H.D / 2, -H.W / 2, 0],
      hi = [H.D / 2, H.W / 2, H.H],
      p = [L.x, L.y, L.z];
    let best = FOOT.far;
    for (let k = 0; k < 3; k++) {
      if (k === 0 && (H.ship || d[k] > 0)) continue;
      const t = d[k] > 1e-6 ? (hi[k] - p[k]) / d[k] : d[k] < -1e-6 ? (lo[k] - p[k]) / d[k] : Infinity;
      if (t > 0) best = Math.min(best, t);
    }
    for (const sl of H.slots) {
      if (!sl.holder) continue;
      const cx = sl.x - L.x,
        cy = sl.y - L.y,
        cz = sl.rest - L.z,
        tc = cx * d[0] + cy * d[1] + cz * d[2],
        r = H.F * 0.45;
      if (tc <= 0) continue;
      const m2 = cx * cx + cy * cy + cz * cz - tc * tc;
      if (m2 < r * r) best = Math.min(best, tc - Math.sqrt(r * r - m2));
    }
    const hit = _fw.copy(o).addScaledVector(_fv, best),
      from = headset ? _fu.copy(cam.position) : F.walker.muzzleWorld(_fu),
      crew = crewOf(this.game.human.factionName),
      type = crew && crew.type,
      projName = type ? (type.str('Projectile_Types').split(',')[0] || '').trim() : '',
      proj = projName ? db.type(projName) : null,
      col = proj ? proj.vec('Projectile_Laser_Color', [255, 90, 70, 255]) : [255, 90, 70, 255],
      len = F.P * 1.1,
      mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col[0] / 255, col[1] / 255, col[2] / 255), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(F.P * 0.05, F.P * 0.05, len, 6), mat),
      dir = _fx.copy(hit).sub(from),
      dist = dir.length() || 1;
    dir.divideScalar(dist);
    mesh.position.copy(from);
    mesh.quaternion.setFromUnitVectors(_fy.set(0, 1, 0), dir);
    this.r.scene.add(mesh);
    (this.bolts ||= []).push({ mesh, dir: dir.clone(), left: dist, speed: F.P * FOOT.bolt, col });
    this.r.spawnParticle?.(from.x, from.y, from.z, 0, 0, 0, F.P * 0.25, F.P * 0.4, 0.06, col[0] / 255, col[1] / 255, col[2] / 255, 1);
    const sfx = type && proj ? fireSound(type, proj) : '';
    if (sfx) w.audio.play(sfx, from.x, from.y);
  }

  stepBolts(dt) {
    const B = this.bolts;
    if (!B || !B.length) return;
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i],
        step = Math.min(b.left, b.speed * dt);
      b.mesh.position.addScaledVector(b.dir, step);
      b.left -= step;
      if (b.left > 1e-3) continue;
      const p = b.mesh.position,
        c = b.col,
        sz = this.foot ? this.foot.P : 4;
      this.r.spawnParticle?.(p.x, p.y, p.z, 0, 0, 0, sz * 0.3, sz * 0.6, 0.18, c[0] / 255, c[1] / 255, c[2] / 255, 1);
      this.r.scene.remove(b.mesh);
      b.mesh.geometry.dispose();
      b.mesh.material.dispose();
      B.splice(i, 1);
    }
  }

  footCamera() {
    const F = this.foot,
      cam = this.r.camera;
    if (!F) return;
    if (F.boarding?.inside) return F.boarding.camera(F, cam);
    const H = F.H,
      P = F.P,
      cy = Math.cos(F.yaw),
      sy = Math.sin(F.yaw),
      cp = Math.cos(F.pitch),
      sp = Math.sin(F.pitch),
      hx = F.x,
      hy = F.y,
      hz = P * FOOT_EYE,
      side = F.firstPerson ? 0 : P * FOOT.side,
      bk = P * (H.ship ? 3.8 : FOOT.back) * (1 - (1 - FOOT.aim) * (F.aimK || 0)),
      bx = -cy * cp * bk + sy * side,
      by = -sy * cp * bk - cy * side,
      bz = sp * bk + P * FOOT.lift * 0.3,
      m = P * FOOT.pad,
      lo = [-H.D / 2 + m, -H.W / 2 + m, m],
      hi = [H.D / 2 + H.F * 3, H.W / 2 - m, H.H - m],
      hv = [hx, hy, hz],
      bv = [bx, by, bz];
    let t = 1;
    for (let k = 0; k < 3; k++) {
      if (bv[k] > 1e-6) t = Math.min(t, (hi[k] - hv[k]) / bv[k]);
      else if (bv[k] < -1e-6) t = Math.min(t, (lo[k] - hv[k]) / bv[k]);
    }
    t = clamp(t, 0.12, 1);
    F.boom = t < F.boom ? t : F.boom + (t - F.boom) * 0.15;
    const k = F.firstPerson ? 0 : clamp(F.boom, 0.12, 1),
      cx = hx + bx * k,
      cyy = hy + by * k,
      cz = hz + bz * k;
    const a = H.toWorld(cx, cyy, cz, _fa),
      b = H.toWorld(hx + cy * cp * P * 8 + sy * side, hy + sy * cp * P * 8 - cy * side, hz - sp * P * 8, _fb);
    cam.position.set(a.x, a.y, a.z);
    cam.up.copy(H.ship ? H.up : Z);
    cam.lookAt(b.x, b.y, b.z);
    const fov = F.settings.fov * (1 - 0.24 * F.aimK);
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  switchPilotView() {
    const foot = this.foot;
    if (!foot) return;
    this.pilotFirstPerson = foot.firstPerson = !foot.firstPerson;
    foot.walker.show(!foot.firstPerson);
  }

  prepareThrow() {
    const foot = this.foot;
    if (
      foot?.boarding?.inside &&
      foot.boarding.ammunition &&
      foot.boarding.throwCooldown <= 0 &&
      !this.game.paused &&
      !this.game.menus?.open
    )
      foot.preparing = true;
  }

  releaseThrow() {
    const foot = this.foot;
    if (!foot?.preparing) return;
    foot.preparing = false;
    if (!this.game.paused && !this.game.menus?.open) foot.boarding.throwCharge(foot, this);
  }
  footPress(code) {
    const F = this.foot;
    if (!F) return;
    if (code === 'KeyE') return this.useFoot();
    if (code === 'Enter' || code === 'NumpadEnter') return this.leave();
  }

  useFoot() {
    const foot = this.foot;
    if (!foot || this.game?.paused || this.game?.menus?.open) return;
    if (foot.boarding?.interact(foot)) {
      this.r.camera.userData.shipInterior = foot.boarding.inside;
      if (!foot.boarding.inside) this.setNear(Math.max(0.3, foot.P * 0.2));
      return;
    }
    this.board(foot.near);
  }

  board(i) {
    const F = this.foot;
    if (!F || F.boarding?.inside || i < 0) {
      this.tone('empty');
      return;
    }
    const H = F.H,
      sl = H.slots[i];
    if (!H.ready(i)) return;
    if (H.ship) {
      const cam = this.r.camera;
      this.lift.start = H.cameraStart(cam);
      this.lift.t = 0;
      this.lift.mode = 'launch';
      this.endFoot();
      this.state = 'fly';
      this.cam.ready = false;
      this.r.cameraOverride = dt => this.camera(dt);
      this.setNear(clamp(sizeOf(this.me) * 0.08, 0.5, 4));
      return;
    }
    const type = sl.type,
      w = this.world,
      me = this.game.human,
      at = H.padWorld(i),
      cam = this.r.camera,
      cam0 = { p: cam.position.clone(), q: cam.quaternion.clone() },
      lx = sl.x,
      ly = sl.y,
      lz = sl.rest || H.F * 0.2;
    const q = w.spawn(type, me, at.x, at.y, H.yaw);
    if (!q || !q.isSquad || !q.fighters[0]) return;
    for (const f of q.fighters) {
      f.z = at.z;
      f.speed = 0;
      f.pitch = 0;
      f.roll = 0;
    }
    H.handoff(i, q.fighters);
    this.freeHome();
    sl.busy = 'home';
    this.home = { H, i };
    this.endFoot();
    this.take(q);
    this.lift = { H, i, t: 0, lx, ly, lz, z0: lz, v: 0, cam0 };
    this.say(ownText('{name}: lifting off', { name: q.name }), COL.hud, 1.6);
  }

  liftStep(u, dt) {
    const L = this.lift,
      H = L.H,
      F = H.F;
    this.beginStep(dt);
    L.t += dt;
    const top = u.maxSpeed * u.bonus.speed * u.mods.speed,
      hover = L.z0 + F * LAUNCH.hover;
    let pitch = 0;
    if (L.t < LAUNCH.lift) {
      const k = L.t / LAUNCH.lift,
        e = k * k * (3 - 2 * k);
      L.lz = L.z0 + (hover - L.z0) * e;
      L.v = 0;
      pitch = 0.05 * Math.sin(k * Math.PI);
    } else {
      L.v = Math.min(top * LAUNCH.top, L.v + top * LAUNCH.accel * dt);
      L.lx += L.v * dt;
      L.lz += (Math.max(hover, H.H * 0.45) - L.lz) * Math.min(1, dt * 1.2);
    }
    if (H.gone) L.lx = H.D / 2 + F * LAUNCH.clear + 1;
    const P = H.toWorld(L.lx, L.ly, L.lz, _fa);
    u.x = P.x;
    u.y = P.y;
    u.z = P.z;
    u.speed = L.v;
    this.fromEuler(H.yaw, pitch, 0, this.q);
    _f.copy(X).applyQuaternion(this.q);
    this.vel.copy(_f).multiplyScalar(L.v);
    this.av.p = this.av.y = this.av.r = 0;
    this.stick.x = this.stick.y = 0;
    this.toEuler(u, this.q);
    u.syncObj();
    if (L.lx > H.D / 2 + F * LAUNCH.clear) {
      this.lift = null;
      this.throttle = clamp(L.v / Math.max(1, top), 0.35, 1);
      this.say('Clear of the hangar - you have control', COL.own, 2);
    }
  }

  fighterNear() {
    return clamp(sizeOf(this.me) * 0.08, 0.5, 4);
  }

  setNear(n) {
    const c = this.r.camera;
    if (Math.abs(c.near - n) < 1e-3) return;
    c.near = n;
    c.updateProjectionMatrix();
  }

  fromEuler(h, p, r, out) {
    const ch = Math.cos(h),
      sh = Math.sin(h),
      cp = Math.cos(p),
      sp = Math.sin(p);
    _f.set(cp * ch, cp * sh, sp);
    const lx = -sh,
      ly = ch;
    const ux0 = -sp * ch,
      uy0 = -sp * sh,
      uz0 = cp;
    const cr = Math.cos(r),
      sr = Math.sin(r);
    _u.set(ux0 * cr + lx * sr, uy0 * cr + ly * sr, uz0 * cr);
    _l.crossVectors(_u, _f);
    _m.makeBasis(_f, _l, _u);
    return out.setFromRotationMatrix(_m).normalize();
  }

  countSystems() {
    this.sys = this.me.maxShield > 0 ? 3 : 2;
    this.pow = this.sys === 3 ? [2, 2, 2] : [2, 2];
  }

  // The numbers of a mode (craftfit.js) can reach a craft after its pilot has taken it, and bring missiles or shields.
  refit() {
    if (this.armedBy === this.me.numbers) return;
    this.countSystems();
    this.applyPower();
    this.buildGuns();
  }

  buildGuns() {
    const u = this.me;
    this.armedBy = u.numbers;
    this.guns = [];
    this.gun2 = [];
    this.gunChoice = null;
    this.launcherChoice = null;
    // (without these rules only the shots of a gun make it an ion gun, as for its heat)
    const knowsIon = !!(this.control.Ion_Fire_Rate || this.control.Weapon_Choice);
    const add = g => (g.primary ? this.guns : this.gun2).push(g);
    const ws = u.weapons || [];
    for (const w of ws) {
      if (!w) continue;
      const proj = w.proj,
        prim = !isMissile(proj);
      if (prim && w !== u.weapon) continue;
      const cycle = Math.max(w.isSteady ? 0.03 : 0.12, w.recharge + (w.pulses - 1) * w.pulseDelay);
      add({
        w,
        hp: null,
        proj,
        primary: prim,
        homing: isHoming(proj),
        bomb: isBomb(proj),
        speed: Math.max(60, boltSpeed(this.control, u, proj)),
        range: w.range || proj.num('Projectile_Max_Flight_Distance', 800),
        damage: w.damage,
        damageType: w.damageType,
        every: prim ? cycle / w.pulses / this.rapid : w.isSteady ? w.recharge : Math.max(2, w.recharge),
        cd: 0,
        sfx: fireSound(u.type, proj),
        mi: 0,
        ion: prim && knowsIon && isIonCannon(null, proj),
        ownRate: false
      });
    }
    const gunHardpoints = u.hardpoints.filter(hardpoint => hardpoint.isWeapon && !isMissile(hardpoint.proj)),
      selfAimed = this.control.Self_Aimed_Guns ? selfAimedHardpoints(u, gunHardpoints, this.guns.length > 0) : [];
    this.selfAimed = selfAimed.length
      ? new SelfAimedGuns(this.world, u, selfAimed, (sfx, place, hp) => {
          this.stats.shots++;
          this.hearGun({ hp, sfx }, place);
        })
      : null;
    for (const hp of u.hardpoints) {
      if (!hp.isWeapon || !hp.proj || selfAimed.includes(hp)) continue;
      const proj = hp.proj,
        prim = !isMissile(proj);
      const cycle = Math.max(hp.isSteady ? 0.03 : 0.12, (hp.rechargeMin + hp.rechargeMax) / 2 + (hp.pulses - 1) * hp.pulseDelay);
      add({
        w: null,
        hp,
        proj,
        primary: prim,
        homing: isHoming(proj),
        bomb: isBomb(proj),
        speed: Math.max(60, boltSpeed(this.control, u, proj)),
        range: hp.range || proj.num('Projectile_Max_Flight_Distance', 800),
        damage: hp.projDamage,
        damageType: hp.damageType,
        every: prim ? (cycle * (hp.isSteady ? u.linked : 1)) / hp.pulses / this.rapid : hp.isSteady ? cycle : Math.max(2, cycle / hp.pulses),
        cd: 0,
        sfx: hp.fireSfx || fireSound(u.type, proj),
        mi: 0,
        ion: prim && knowsIon && isIonCannon(hp, proj),
        // (numbers a mode gives the craft say how its guns fire)
        ownRate: prim && !!this.control.Ion_Fire_Rate && !u.numbers?.Gun_Delay && isIonCannon(hp, proj),
        pulsesLeft: 0,
        wait: 0
      });
    }
    const groups = new Map();
    for (const g of this.guns) {
      // (guns at their own rate each keep their own pulses and recharge)
      const key = g.proj.name + '|' + (g.damage || 0) + (g.ownRate ? '|' + g.hp.def.name + groups.size : '');
      const G = groups.get(key);
      if (!G) groups.set(key, { ...g, ion: g.ion || isIonGun(g.proj), src: [g], si: 0 });
      else {
        G.src.push(g);
        G.every = Math.min(G.every, g.every);
      }
    }
    this.guns = [...groups.values()];
    for (const G of this.guns) G.every /= G.src.length;
    this.ammoMax = this.gun2.length ? u.numbers?.Missiles || missilesOffered(this.offers.mine, u.type) || missilesOf(this.gun2.some(g => g.bomb)) : 0;
    this.ammo = this.ammoMax;
    this.ammoT = 0;
    let rate = 0;
    for (const g of this.guns) if (!g.ownRate) rate += 1 / g.every;
    this.shotCost = rate > 0 ? 1 / (rate * ENERGY.secs) : 0;
  }

  // Whether the mode's script lets the craft use this (Control.Set_Weapons).
  allows(weapon) {
    const { orders } = this.controlRules;
    return !orders.rows.size || !this.me || orders.allows(battleIdOf(this.game, this.me), weapon);
  }

  // What the player of this page did with their own hands (pilotrecords.js), for the screens of a mode.
  get ownRecord() {
    return recordRow(this.sentRecord || (this.control.Pilot_Records && !this.game.netClient ? this.records.of(0) : undefined));
  }

  // Until when nothing harms the craft because the script says so (Control.Put).
  get safeUntil() {
    return this.controlRules.orders.of(battleIdOf(this.game, this.me)).safe;
  }

  // What the script has switched off, for the HUD of a mode; undefined when nothing is.
  get switchedOff() {
    const off = WEAPONS.filter(weapon => !this.allows(weapon));
    return off.length ? Object.fromEntries(off.map(weapon => [weapon, true])) : undefined;
  }

  // The guns the trigger fires now: the kind the pilot chose, or every kind.
  get armedGuns() {
    if (!this.allows('Guns')) return [];
    return this.gunChoice ? this.guns.filter(gun => gunKind(gun) === this.gunChoice) : this.guns;
  }

  get armedLaunchers() {
    if (!this.allows('Missiles')) return [];
    return this.launcherChoice ? this.gun2.filter(launcher => launcherKind(launcher) === this.launcherChoice) : this.gun2;
  }

  switchGuns() {
    if (!this.control.Weapon_Choice) return;
    const kinds = this.guns.map(gunKind);
    if (new Set(kinds).size < 2) return this.say(kinds.length ? onlyKind(kinds[0]) : 'No guns', COL.dim, 1.2);
    this.gunChoice = nextKind(kinds, this.gunChoice);
    this.pip.ok = false;
    this.say(this.gunChoice || ownText('All guns'), COL.own, 1.2);
    this.sound('GUI_Toggle_Generic');
  }

  switchLauncher() {
    if (!this.control.Weapon_Choice) return;
    const kinds = this.gun2.map(launcherKind);
    if (new Set(kinds).size < 2) return this.say(kinds.length ? onlyKind(kinds[0]) : 'No launcher', COL.dim, 1.2);
    this.launcherChoice = nextKind(kinds, this.launcherChoice);
    this.lockT = 0;
    this.locked = false;
    this.say(this.launcherChoice || ownText('All launchers'), COL.own, 1.2);
    this.sound('GUI_Toggle_Generic');
  }

  // How ready the armed guns are (0 to 1): the charge lasers share, or how far guns at their own rate have recharged.
  get gunCharge() {
    const guns = this.armedGuns;
    if (!guns.length || guns.some(gun => !gun.ownRate)) return this.energy;
    return Math.max(...guns.map(gun => (gun.wait > 0 ? clamp(1 - gun.cd / gun.wait, 0, 1) : 1)));
  }

  get fliesHero() {
    return !!this.ent && (heroOf(this.ent) || isOfferedHero(this.offers.mine, this.ent.type));
  }

  // Whether the guns have the charge for a shot, or have not overheated.
  get gunsReady() {
    const guns = this.armedGuns;
    if (guns.length > 0 && guns.every(gun => gun.ownRate)) return true;
    return this.control.Gun_Heat > 0 ? !this.gunHeat.isLocked(this.world.time) : this.energy >= this.shotCost;
  }

  // The charge or heat of the guns after a shot.
  spendGuns(group) {
    if (this.control.Gun_Heat > 0) {
      this.heard(this.gunHeat.shot(this.control, this.world.time, { every: group.every, ion: group.ion, hero: heroOf(this.ent) }));
      return;
    }
    this.energy -= this.shotCost;
    this.energyWait = ENERGY.wait;
  }

  heatGuns(share) {
    if (this.control.Gun_Heat > 0) this.heard(this.gunHeat.add(this.control, this.world.time, share));
  }

  heard(change) {
    if (change && !this.world.sounds?.playHeat(change, this.game.audio)) this.tone(change === 'ready' ? 'pip' : change === 'locked' ? 'annBad' : 'warn');
  }

  gunsStep(dt) {
    if (this.control.Gun_Heat > 0) {
      this.heard(this.gunHeat.step(this.control, this.world.time, dt));
      // (the gauge of the game's own HUD shows what is left)
      this.energy = this.gunHeat.isLocked(this.world.time) ? 0 : 1 - this.gunHeat.heat;
      return;
    }
    this.energyWait -= dt;
    if (this.energyWait <= 0) this.energy = Math.min(1, this.energy + ENERGY.fill * dt * (0.4 + 0.6 * this.kW));
  }

  emptyWord() {
    if (this.control.Missile_Reload > 0) return ownText('Reloading');
    return this.repairShips.canRearm ? ownText('Empty: rearm at your hangar ship') : ownText('Empty');
  }

  // A ship that rearms gives back so many missiles.
  rearm(amount) {
    this.ammo = Math.max(0, Math.min(this.ammoMax, this.ammo + amount));
  }

  addBoost(share) {
    this.boost = clamp(this.boost + share, 0, 1);
  }

  // Whether there is enough left to begin a boost. Where a mode says how full an emptied one has to be, any other will do.
  get canBoost() {
    return this.control.Boost_Restart > 0 ? this.boost > 0.02 && !this.isBoostSpent : this.boost > 0.15;
  }

  // One step of what is left of the boost, in which `used` a second goes or, without that, some comes back. A craft that
  // holds more has it for longer, and needs as much longer to fill.
  stepBoost(u, dt, used) {
    const { Boost_Refill, Boost_Refill_Throttle, Boost_Restart } = this.control,
      refill = Boost_Refill * (0.5 + 0.5 * this.kE) * (this.throttle > FULL ? Boost_Refill_Throttle : 1),
      holds = u.numbers?.Boost_Size || 1;
    this.boost = used >= 0 ? Math.max(0, this.boost - (used / holds) * dt) : Math.min(1, this.boost + (refill / holds) * dt);
    if (this.boost <= 0.02) this.isBoostSpent = Boost_Restart > 0;
    else if (!this.ctl.boost && this.boost >= Boost_Restart) this.isBoostSpent = false;
  }

  // The pace the mode's script gave the craft (Control.Set_Pace), on a page that only draws the battle: where it runs the
  // craft has it already.
  keepPace(u) {
    if (!this.game.mirror) return;
    const { pace } = this.controlRules.orders.of(battleIdOf(this.game, u)),
      now = pace && (!pace.until || pace.until > this.world.time) ? pace : null;
    if (this.paced?.pace === now && this.paced?.u === u) return;
    if (now || this.paced?.pace) fly(this.world, u, now);
    this.paced = { u, pace: now };
  }

  canUse(hardpoint) {
    return hardpoint.alive && modeAllows(hardpoint.modes, (this.ent || this.me).abilities);
  }

  // The damage a group of guns does in a second of ordinary fire.
  // How many times quicker a person fires than the craft would, each shot doing as much less; guns with numbers of the
  // mode fire as those say.
  get rapid() {
    return this.me?.numbers?.Gun_Delay ? 1 : RAPID;
  }

  damageRate(group) {
    return shotDamage(group.proj, group.damage) * this.me.linked / this.rapid / group.every;
  }

  power(i, all) {
    const n = this.sys,
      P = this.pow,
      total = n * 2,
      hi = n === 3 ? 4 : 3,
      lo = n === 3 ? 0 : 1;
    if (!this.me || !this.control.Power_Split) return;
    if (i >= n) {
      this.tone('empty');
      return;
    }
    if (i < 0) {
      for (let k = 0; k < n; k++) P[k] = 2;
    } else if (all) {
      for (let k = 0; k < n; k++) P[k] = k === i ? hi : (total - hi) / (n - 1);
    } else {
      if (P[i] >= hi) {
        this.tone('empty');
        return;
      }
      let from = -1;
      for (let k = 0; k < n; k++) if (k !== i && P[k] > lo && (from < 0 || P[k] > P[from])) from = k;
      if (from < 0) return;
      P[from]--;
      P[i]++;
    }
    this.tone('pip');
    this.sound('GUI_Dial_Switch_SFX');
    this.applyPower();
  }

  get kE() {
    return this.pow[0] / 2;
  }

  get kW() {
    return this.pow[1] / 2;
  }

  enemies() {
    const w = this.world,
      me = this.me,
      out = (this._en ||= []);
    out.length = 0;
    if (!me) return out;
    for (const o of w.units)
      if (
        !o.dead &&
        !o.hyper &&
        o.player.id >= 0 &&
        o.player.team !== me.player.team &&
        o.targetableUnit &&
        !o.isPad &&
        !(o.cloaked && !o.revealed) &&
        !isDecor(o) &&
        !isInWeather(me, o)
      )
        out.push(o);
    return out;
  }

  calm(t) {
    for (const [u, turn] of this.calmed) {
      if (u === t) continue;
      if (!u.dead) u.turnRate = turn;
      this.calmed.delete(u);
    }
    if (t && t.isFighter && !t.dead && !this.calmed.has(t) && this.me && t.player.team !== this.me.player.team) {
      this.calmed.set(t, t.turnRate);
      t.turnRate *= CALM.turn;
    }
  }

  setTarget(t, quiet = false) {
    if (t === this.target) return;
    this.target = t;
    this.calm(t);
    this.tTrack.u = null;
    this.pip.ok = false;
    this.sub = -1;
    this.lockT = 0;
    this.locked = false;
    if (t && !quiet) {
      this.sound('GUI_Unit_Scroll_SFX');
      const me = this.me;
      if (me && t.player.team !== me.player.team && t.player.id >= 0) this.voice(me.type.str('SFXEvent_Attack') || (this.ent && this.ent.type.str('SFXEvent_Attack')));
    }
  }

  targetAtReticle(subs) {
    const me = this.me;
    if (!me) return;
    const W = this.r.width,
      H = this.r.height;
    let cx = W / 2,
      cy = H / 2;
    if (this.kind === 'fighter' && this.aimScreen) {
      cx = this.aimScreen.x;
      cy = this.aimScreen.y;
    }
    if (subs && this.target && !this.target.dead && this.target.hardpoints.length) {
      let best = -1,
        bd = 22 * 22;
      this.target.hardpoints.forEach((hp, i) => {
        if (!hp.alive || !hp.targetable) return;
        hp.worldPos(_hp);
        this.r.project(_hp.x, _hp.y, _hp.z, _s);
        if (_s.behind) return;
        const d = (_s.x - cx) ** 2 + (_s.y - cy) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (best >= 0) {
        this.sub = best;
        this.sound('GUI_Unit_Scroll_SFX');
        return;
      }
    }
    let best = null,
      bd = Infinity;
    for (const o of this.enemies()) {
      this.r.project(o.x, o.y, o.z || 0, _s);
      if (_s.behind) continue;
      const dist = Math.hypot(o.x - me.x, o.y - me.y, (o.z || 0) - me.z) || 1;
      const rad = Math.max(16, (sizeOf(o) / dist) * (H / 2) / Math.tan((this.r.camera.fov * DEG) / 2));
      const d = Math.hypot(_s.x - cx, _s.y - cy);
      if (d > Math.max(140, rad * 1.2)) continue;
      const score = d / Math.max(1, rad) + dist / 20000;
      if (score < bd) {
        bd = score;
        best = o;
      }
    }
    if (best) this.setTarget(best);
    else if (!subs) this.cycleTarget();
  }

  cycleTarget(small = true) {
    const me = this.me;
    if (!me) return;
    _f.copy(X).applyQuaternion(this.kind === 'ship' ? this.qShow : this.q);
    let all = this.enemies();
    if (!small && all.some(o => !o.isFighter)) all = all.filter(o => !o.isFighter);
    if (all.some(o => !strayCraft(o))) all = all.filter(o => !strayCraft(o));
    // First press with nothing targeted: whoever just hit you, if they are still close.
    const H = this.hurtBy;
    if ((!this.target || this.target.dead) && H && !H.dead && this.world.time - this.hurtAt < TARGETING.recent && all.includes(H)) {
      this.setTarget(H);
      return;
    }
    // Then the closest to your nose, with fighters that are on you counted as much nearer.
    const ent = this.ent;
    const list = all
      .map(o => {
        const dx = o.x - me.x,
          dy = o.y - me.y,
          dz = (o.z || 0) - me.z,
          d = Math.hypot(dx, dy, dz) || 1,
          ahead = (dx * _f.x + dy * _f.y + dz * _f.z) / d,
          onMe = o.isFighter && ((o.fstate && o.fstate.partner === me) || (o.squad && (o.squad.target === ent || o.squad.target === me)));
        return [o, d * (1.6 - ahead * 0.6) * (onMe ? TARGETING.threat : 1)];
      })
      .sort((a, b) => a[1] - b[1])
      .slice(0, 12)
      .map(a => a[0]);
    if (!list.length) {
      this.tone('empty');
      return;
    }
    const i = list.indexOf(this.target);
    this.setTarget(list[(i + 1) % list.length]);
  }

  targetAttacker() {
    const t = this.hurtBy;
    if (t && !t.dead) this.setTarget(t);
    else {
      this.say('No attacker', COL.dim, 1);
      this.tone('empty');
    }
  }

  cycleSub(d) {
    const t = this.target;
    if (!t || t.dead || !t.hardpoints.length) {
      this.tone('empty');
      return;
    }
    const list = t.hardpoints.map((h, i) => [h, i]).filter(([h]) => h.alive && h.targetable && h.destroyable);
    if (!list.length) {
      this.sub = -1;
      return;
    }
    const at = list.findIndex(([, i]) => i === this.sub);
    let n = at + d;
    if (n >= list.length) n = -1;
    else if (n < -1) n = list.length - 1;
    this.sub = n < 0 ? -1 : list[n][1];
    this.sound('GUI_Unit_Scroll_SFX');
  }

  nudgeThrottle(by) {
    this.throttle = clamp(this.throttle + by, 0, 1);
  }

  nextThrottleStep() {
    this.throttle = [0, 1 / 3, 2 / 3, 1].find(step => step > this.throttle + 0.02) ?? 0;
    this.say(ownText('Throttle {percent}%', { percent: Math.round(this.throttle * 100) }), COL.dim, 1);
  }

  invertPitch() {
    CFG.invert = !CFG.invert;
    saveCfg();
    this.say(CFG.invert ? 'Pitch inverted' : 'Pitch not inverted', COL.dim, 1.2);
  }

  targetNearest() {
    const { me } = this;
    let nearest = null,
      least = Infinity;
    for (const unit of this.world.units) {
      if (
        unit.dead ||
        unit.hyper ||
        unit.cloaked ||
        unit.player.id < 0 ||
        unit.player.team === me.player.team ||
        !unit.targetableUnit ||
        isDecor(unit) ||
        isInWeather(me, unit)
      )
        continue;
      const far = (unit.x - me.x) ** 2 + (unit.y - me.y) ** 2 + ((unit.z || 0) - me.z) ** 2;
      if (far < least) [nearest, least] = [unit, far];
    }
    if (nearest) this.setTarget(nearest);
    else this.tone('empty');
  }

  abilityOf(fits) {
    const index = (this.ent.abilities || []).findIndex(fits);
    if (index >= 0) this.ability(index);
    else this.tone('empty');
  }

  sizeOf(unit) {
    return sizeOf(unit);
  }

  hasWing() {
    if (!this.director.playerFlight()?.members.length) this.director.wingmen(3);
    return this.sq?.fighters.length > 1 || !!this.director.playerFlight()?.members.length;
  }

  // The orders of a mode with the rule Wing_Orders (wingorders.js); in others they stand for the two there are.
  orderWing(order) {
    if (!this.control.Wing_Orders) return (order === 'Attack') === (this.wingMode === 'attack') ? undefined : this.toggleWing();
    if (!this.hasWing()) {
      this.say('No wingmen', COL.dim, 1);
      this.tone('empty');
      return;
    }
    this.wingOrders.give(order);
    this.wingChanged();
    this.voices?.order(this.wingOrders.order);
    this.say(ownText('Wingmen: {order}', { order: ownText(ORDERS[this.wingOrders.order]) }), COL.own);
    this.sound('GUI_Button_Press_2_SFX');
  }

  changeWing(change) {
    if (!this.control.Wing_Orders) return;
    this.wingOrders[change]();
    this.wingChanged();
    this.say(change === 'nextSpacing' ? ownText(`Wing spacing: ${this.wingOrders.spacing.toLowerCase()}`) : ownText('Wing formation: {formation}', { formation: ownText(this.wingOrders.formation) }), COL.own);
    this.sound('GUI_Dial_Switch_SFX');
  }

  // (a joined player's page tells the host as well, see spacenet.js)
  wingChanged() {
    const flight = this.director.playerFlight();
    if (flight) this.director.sync(flight);
  }

  toggleWing() {
    if (this.control.Wing_Orders) return this.orderWing(this.wingOrders.order === 'Attack' ? 'Cover' : 'Attack');
    const F = this.director.playerFlight();
    if (!F || !F.members.length) this.director.wingmen(3);
    const G = this.director.playerFlight();
    if (!G || !G.members.length) {
      this.say('No wingmen', COL.dim, 1);
      this.tone('empty');
      return;
    }
    if (this.wingMode === 'form' && !(this.target && !this.target.dead)) {
      this.say('Select a target first', COL.warn, 1.2);
      this.tone('empty');
      return;
    }
    this.wingMode = this.wingMode === 'form' ? 'attack' : 'form';
    this.director.sync(G);
    this.say(this.wingMode === 'attack' ? 'Wingmen: attack my target' : 'Wingmen: cover me', COL.own);
    this.sound('GUI_Button_Press_2_SFX');
  }

  countermeasure() {
    const me = this.me;
    if (!this.control.Countermeasures || !this.allows('Countermeasures')) return;
    if (!me || this.cm > 0) {
      this.tone('empty');
      return;
    }
    this.cm = this.control.Countermeasure_Delay;
    let n = 0;
    for (const p of this.world.projectiles)
      if (p.homing && p.target === me && !p.dead) {
        p.target = null;
        p.targetHp = null;
        p.scan = 0;
        n++;
      }
    const R = this.r;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2,
        b = (Math.random() - 0.5) * 1.6,
        s = 60 + Math.random() * 90;
      R.spawnParticle?.(me.x, me.y, me.z, Math.cos(a) * Math.cos(b) * s - this.vel.x * 0.3, Math.sin(a) * Math.cos(b) * s - this.vel.y * 0.3, Math.sin(b) * s, 3, 10, 1.4, 1, 0.75, 0.35, 1);
    }
    this.say(n ? ownText('Countermeasures — missiles that lost lock: {n}', { n }) : ownText('Countermeasures'), COL.own, 1.5);
    this.tone('pip');
  }

  ability(i) {
    const e = this.ent;
    if (!e) return;
    const list = e.abilities || [];
    const st = list[i];
    if (!st) return;
    if (!this.allows('Abilities')) return this.tone('empty');
    const def = st.def,
      w = this.world;
    let r;
    if (def.toggle && (def.mods.get('WEAPON_DELAY_MULTIPLIER') ?? 1) > 1) this.userSlow = !st.active;
    if (st.active && def.toggle) r = w.useAbility(e, def.kind, false);
    else if (def.target === 'unit') r = w.useAbility(e, def.kind, true, this.target && !this.target.dead ? this.target : null);
    else if (def.target === 'point') {
      const t = this.target && !this.target.dead ? this.target : null,
        me = this.me;
      _f.copy(X).applyQuaternion(this.q);
      r = w.useAbility(e, def.kind, true, t ? { x: t.x, y: t.y } : { x: me.x + _f.x * 600, y: me.y + _f.y * 600 });
    } else r = w.useAbility(e, def.kind, true);
    if (r) {
      this.say(r, COL.warn, 1.4);
      this.sound('GUI_Bad_Sound');
    } else this.sound(def.toggle && st.active ? 'GUI_Toggle_Generic' : 'GUI_Button_Press_2_SFX');
  }

  toggleHelp() {
    this.help = !this.help;
    this.helpUntil = 0;
    if (this.help) this.renderHelp();
    this.showCard();
  }

  // The card with the controls, unless a mod's HUD shows them.
  showCard() {
    this.card.classList.toggle('hidden', !this.help || !!this.flightHud?.replaces('Controls'));
  }

  // Who has the controller: 'own' while Battlefront reads it itself, 'deploy' for the launch screen, where the right
  // stick moves the pointer, 'map' for the tactical view and 'menu' for the settings.
  padMode() {
    if (this.setEl && !this.setEl.classList.contains('hidden')) return 'menu';
    if (this.isChatting) return 'menu';
    if (this.state === 'command') return 'map';
    return this.state === 'deploy' || this.state === 'over' ? 'deploy' : 'own';
  }

  // Which of the player's button layouts the controller has while Battlefront reads it itself. A mode with buttons of
  // its own for the craft keeps those.
  padLayoutId() {
    if (this.state === 'foot') return 'foot';
    if (this.layout?.hasPad) return null;
    return this.kind === 'ship' ? 'ship' : 'fighter';
  }

  // The tactical view's own buttons over those of a battle from above; true for one it took.
  padCommand(button, hasModifier) {
    if (this.state !== 'command') return false;
    if (button === BTN.R3 && !hasModifier) this.ov.padTake();
    else if (button === BTN.MENU && hasModifier) this.ov.toDeploy();
    else return false;
    return true;
  }

  // The flight stick, throttle and pedals: their buttons do what the same actions of a mode's own keys do.
  flightStickStep() {
    const { flightStick } = this;
    flightStick.read();
    const isPaused = !!this.game.paused || !!this.game.menus?.open;
    for (const action of flightStick.released) this.keys.delete(FLIGHT_ACTIONS[action][0]);
    if (isPaused || this.isChatting) return;
    if (this.state === 'deploy' && !this.deployScreen?.runs && !this.r.headset && flightStick.pressed.includes('Fire')) return this.launch();
    if (this.state !== 'fly' || this.scenes.isOn) return;
    if (flightStick.isActive) this.resume.classList.add('hidden');
    for (const action of flightStick.pressed) this.hold(FLIGHT_ACTIONS[action][0]);
  }

  // The throttle goes another way than the lever of the flight stick lies, until that is moved again.
  leaveLever() {
    this.leverLeftAt = this.flightStick.throttle;
  }

  followLever() {
    const { throttle } = this.flightStick;
    if (throttle === null) return;
    if (Number.isFinite(this.leverLeftAt) && Math.abs(throttle - this.leverLeftAt) < LEVER_MOVED) return;
    this.leverLeftAt = null;
    this.throttle = throttle;
  }

  padStep(real) {
    this.flightStickStep();
    const P = this.pad,
      gp = gamePad();
    P.gp = gp;
    if (!gp) {
      P.was.length = 0;
      P.lx = P.ly = P.rx = P.ry = 0;
      P.rt = false;
      P.held.length = 0;
      return;
    }
    const g = this.game,
      dz = v => (Math.abs(v) < PADC.dead ? 0 : Math.sign(v) * (Math.abs(v) - PADC.dead) / (1 - PADC.dead)),
      B = i => !!gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > PADC.trigger),
      was = P.was;
    for (let i = 0; i < gp.buttons.length; i++) P.held[i] = B(i);
    const down = i => P.held[i] && !was[i],
      up = i => !P.held[i] && was[i];
    P.lx = dz(gp.axes[0] || 0);
    P.ly = dz(gp.axes[1] || 0);
    P.rx = dz(gp.axes[2] || 0);
    P.ry = dz(gp.axes[3] || 0);
    const any = P.lx || P.ly || P.rx || P.ry || P.held.some(Boolean);
    if (any && !P.active) {
      P.active = true;
      this.flightStick.sleep();
      if (!P.on) {
        P.on = true;
        if (this.state === 'fly') this.say('Controller active', COL.dim, 1.4);
      }
      if (this.help) this.renderHelp();
      this.resume.classList.add('hidden');
      this.launchBtn.textContent = ownText('Launch (A)');
    }
    if (P.namesOf !== padLayoutChanges()) {
      P.namesOf = padLayoutChanges();
      if (this.help) this.renderHelp();
    }
    const menu = !!(g.menus && g.menus.open);
    if (!menu) {
      if (this.state === 'intro') {
        if (this.introAt && (down(BTN.A) || down(BTN.MENU) || down(BTN.B))) this.endIntro();
      } else if (this.scenes.isOn && this.state !== 'over') {
        if (down(BTN.A)) this.scenes.skip();
      } else if (this.state === 'over') {
        if (this.scoreScreen?.isOpen) this.scoreScreen.padKeys(down, P.lx, P.ly);
        else if (this.endEl && this.endEl.isConnected && down(BTN.A)) this.endEl.querySelector('button')?.click();
      } else if (this.state === 'deploy' && this.deployScreen?.runs) {
        this.deployScreen.padKeys(down, P.lx, P.ly);
      } else if (this.state === 'deploy') {
        if (down(BTN.UP) || down(BTN.DOWN)) {
          const L = this.cands;
          if (L.length) {
            const i = Math.max(0, L.indexOf(this.pick));
            this.choose(L[(i + (down(BTN.DOWN) ? 1 : L.length - 1)) % L.length]);
          }
        }
        if (down(BTN.A)) this.launch();
      } else if (this.state === 'foot') {
        if (down(BTN.A)) this.useFoot();
        if (down(BTN.Y)) this.switchPilotView();
        if (down(BTN.LB)) this.prepareThrow();
        if (up(BTN.LB)) this.releaseThrow();
        if (down(BTN.MENU)) this.leave();
        if (down(BTN.VIEW)) this.toggleHelp();
      } else if (this.state === 'fly') {
        if (this.ov.on && P.held[BTN.VIEW] && down(BTN.A)) {
          P.combo = true;
          this.ov.enterCommand();
        } else {
          if (down(BTN.A) && this.kind === 'fighter' && this.landPad(this.me)) this.land();
          this.padFly(down, up);
        }
      } else if (this.state === 'gun') {
        if (down(BTN.MENU) || down(BTN.B)) this.leaveGun();
        else if (this.ov.on && P.held[BTN.VIEW] && down(BTN.A)) this.ov.enterCommand();
      } else if (this.state === 'command') {
        // (the pointer and the orders are those of a battle from above: see padCommand)
      }
    }
    for (let i = 0; i < gp.buttons.length; i++) was[i] = P.held[i];
  }

  padFly(down, up) {
    const P = this.pad,
      fighter = this.kind === 'fighter',
      view = P.held[BTN.VIEW];
    const { hands } = this.r.headset || {};
    if (this.layout?.hasHands && hands && (hands.hasHands || this.layout.hasPad)) {
      P.rt = P.focus = false;
      const press = code => this.hold(code),
        release = code => this.keys.delete(code);
      this.layout.hands(hands.flightButtons(), press, release);
      if (this.layout.hasPad) this.layout.pad(hands.others.held, hands.others.heldBefore, press, release);
      if (down(BTN.MENU)) this.press('Enter', false);
      return;
    }
    if (this.layout?.hasPad) {
      P.rt = P.focus = false;
      this.layout.pad(P.held, P.was, code => this.hold(code), code => this.keys.delete(code));
      if (down(BTN.MENU) && !this.layout.of('Pad_Menu')) this.press('Enter', false);
      return;
    }
    if (down(BTN.VIEW)) P.combo = false;
    const dirs = [
      [BTN.LEFT, 'ArrowLeft', 0],
      [BTN.UP, 'ArrowUp', 1],
      [BTN.RIGHT, 'ArrowRight', 2],
      [BTN.DOWN, 'ArrowDown', 3]
    ];
    for (const [b, code, i] of dirs) {
      if (!down(b)) continue;
      if (view) {
        P.combo = true;
        this.ability(i);
        continue;
      }
      const now = performance.now(),
        twice = now - P.tapAt[i] < PADC.tap && i !== 3;
      P.tapAt[i] = twice ? 0 : now;
      this.press(code, twice);
    }
    if (up(BTN.VIEW) && !P.combo) this.toggleHelp();
    if (down(BTN.MENU)) return this.leave();
    if (fighter) {
      P.rt = P.held[BTN.RT];
      if (down(BTN.LT)) this.mouse.rDown = true;
      if (down(BTN.A) && this.canBoost) this.sound('Unit_Turbo_Boost');
      const choosing = view && this.control.Weapon_Choice;
      if (down(BTN.X)) {
        if (choosing) {
          P.combo = true;
          this.switchGuns();
        } else this.countermeasure();
      }
      if (down(BTN.Y)) {
        if (view && this.cockpit) {
          P.combo = true;
          this.cockpit.toggle();
        } else if (choosing) {
          P.combo = true;
          this.switchLauncher();
        } else this.targetAtReticle(false);
      }
      if (down(BTN.RB)) this.cycleTarget(true);
      if (down(BTN.LB)) P.lbAt = performance.now();
      P.focus = !!P.held[BTN.LB] && performance.now() - (P.lbAt || 0) > TARGETING.hold;
      if (up(BTN.LB) && performance.now() - (P.lbAt || 0) <= TARGETING.hold) this.targetAttacker();
      if (down(BTN.R3)) this.cycleSub(1);
      if (down(BTN.L3)) this.toggleWing();
      return;
    }
    P.rt = false;
    if (down(BTN.RT)) {
      const before = this.target;
      this.targetAtReticle(true);
      if (this.target === before && this.under && this.under !== before && this.under.player.team !== this.me.player.team) this.setTarget(this.under);
    }
    if (down(BTN.LT)) this.volley();
    if (down(BTN.RB)) this.cycleTarget(false);
    if (down(BTN.LB)) {
      if (view) {
        P.combo = true;
        this.targetAttacker();
      } else this.cycleSub(1);
    }
    if (down(BTN.A)) this.press('Space');
    if (down(BTN.B)) this.press('KeyB');
    if (down(BTN.X)) this.press('KeyF');
    if (down(BTN.Y)) {
      if (view) {
        P.combo = true;
        this.fleetOrder('free');
      } else this.fleetOrder('attack');
    }
    if (down(BTN.L3)) this.fleetOrder('follow');
    if (down(BTN.R3)) this.press('KeyC');
    if (view) P.step = true;
    else if (Math.abs(P.ly) < PADC.rearm) P.step = false;
    else if (!P.step && Math.abs(P.ly) > PADC.step) {
      P.step = true;
      this.setStep(this.step + (P.ly < 0 ? 1 : -1));
    }
  }

  // Mouse aim slows as the reticle closes on the lead pip of an enemy target, so the last bit of the aim is easy;
  // it never slows on the way out (moving away from the pip).
  mouseSlow() {
    const T = this.target,
      A = this.aimScreen,
      p = this.pip;
    if (!CFG.assist || !T || T.dead || !A || !p.ok || !this.me || T.player.team === this.me.player.team) return 1;
    const d = Math.hypot(A.x - p.x, A.y - p.y),
      R = TARGETING.reach * this.uiScale(this.r.width, this.r.height);
    if (d >= R) return 1;
    const toward = (p.x - A.x) * this.mouse.dx + (p.y - A.y) * this.mouse.dy * (CFG.invert ? -1 : 1);
    if (toward < 0) return 1;
    return 1 - (1 - TARGETING.slow) * (1 - d / R);
  }

  aimSlow(u) {
    const team = u.player.team,
      R = PADC.reach,
      c = Math.cos(PADC.cone);
    _f.copy(X).applyQuaternion(this.q);
    const near = o => {
      const dx = o.x - u.x,
        dy = o.y - u.y,
        dz = (o.z || 0) - u.z,
        d = Math.hypot(dx, dy, dz);
      return d > 1 && d < R + sizeOf(o) && (dx * _f.x + dy * _f.y + dz * _f.z) / d > c;
    };
    const T = this.target;
    if (T && !T.dead && T.player.team !== team && near(T)) return true;
    for (const o of this.world.units) {
      if (o.dead || !o.isFighter || o.hyper || o.player.id < 0 || o.player.team === team) continue;
      if (Math.abs(o.x - u.x) > R || Math.abs(o.y - u.y) > R) continue;
      if (near(o)) return true;
    }
    return false;
  }

  rumble(strong, weak, ms) {
    const a = this.pad.active && this.pad.gp && this.pad.gp.vibrationActuator;
    if (!a || !a.playEffect) return;
    try {
      const r = a.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) });
      if (r && r.catch) r.catch(() => {});
    } catch {}
  }

  // The keys and buttons of what the player does now, as [key, what it does].
  controlRows() {
    // (a key of a mode can stand for several actions)
    const said = text => {
      const whole = ownText(text);
      return whole === text ? text.split(' / ').map(part => ownText(part)).join(' / ') : whole;
    };
    if (!this.pad.active || this.layout) return this.knownRows().map(([key, text, group]) => [ownText(key), said(text), group && ownText(group)]);
    const id = this.padLayoutId();
    return this.knownRows().map(([key, text, group]) => [padText(id, key), padText(text === OVERLORD_TEXT ? 'battle' : id, text, said(text)), group && ownText(group)]);
  }

  knownRows() {
    if (this.layout) return (this.holdsHands && this.layout.hasHands ? this.layout.handRows : this.layout.rows).filter(row => row.action !== 'Hero_Ability' || this.fliesHero).map(row => [row.key, row.action === 'Second_Weapon' ? this.secondWeaponText(row.text) : row.text, row.group]);
    const foot = this.state === 'foot',
      rows = foot ? (this.pad.active ? FOOT_PAD_HELP : FOOT_HELP) : (this.pad.active ? PAD_HELP : HELP)[this.kind || 'fighter'];
    return foot
      ? [
          ...rows,
          [this.pad.active ? 'Y' : keyName(keysOf('DIRECT_VIEW')[0]), ownText('First / third person')],
          [this.pad.active ? 'LB' : keyName(keysOf('SHOOTER_GRENADE')[0]), ownText('Inside ships, hold to aim a detonator and release to throw')]
        ]
      : this.cockpit && this.kind === 'fighter'
        ? cockpitRows(this.weaponRows(rows), this.pad.active)
        : this.weaponRows(rows);
  }

  // The rows about guns as the rules of the mode have them.
  weaponRows(rows) {
    const { Weapon_Choice, Self_Aimed_Guns } = this.control;
    return rows
      .filter(([, text]) => Weapon_Choice || text !== SWITCH_TEXT)
      .map(row => (row[1] === SWITCH_TEXT && this.cockpit && this.pad.active ? ['View + X', 'Switch guns'] : row[1] === FIRE_TEXT && Self_Aimed_Guns ? [row[0], 'Fire guns (turrets and rear guns fire by themselves)'] : row));
  }

  secondWeaponText(text) {
    const { kind } = this.alternate;
    if (kind) return ownText('{kind} shot (hold, let go)', { kind: ownText(kind) });
    const [weapon] = this.gun2;
    return weapon ? (weapon.bomb ? ownText('Fire bomb') : weapon.homing ? ownText('Fire missile') : ownText('Fire rocket')) : text;
  }

  renderHelp() {
    const foot = this.state === 'foot',
      controls = this.controlRows();
    this.card.innerHTML = `<h2>${foot ? ownText('On foot') : this.kind === 'ship' ? ownText('Captain controls') : ownText('Pilot controls')}</h2><table>${controls.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>`;
  }

  // The sound of the pilot's own hits, for a rule or the pilot to switch off. isLaunched: by a missile or torpedo
  hitTone(kind, isLaunched = false) {
    if (!this.control.Hit_Sounds || !(this.liking.hits > 0)) return;
    if (this.hitTones) this.hitTones.play(isLaunched ? 'TORPEDO' : HIT_KINDS[kind], this.liking.hits);
    else this.tone(kind, this.liking.hits);
  }

  landed(t, lost, shield, o) {
    this.hits.set(t, this.world.time);
    this.stats.dealt += lost;
    if (this.kind === 'fighter') this.stats.hits++;
    if (t === this.target) this.hitFlash = { at: performance.now(), shield: shield && (t.shield || 0) > 0 };
    if (this.kind === 'fighter' || t === this.target) {
      this.marks.push({ at: performance.now(), shield: shield && (t.shield || 0) > 0, big: lost > (t.maxHealth || 1) * 0.15 });
      if (this.marks.length > 6) this.marks.shift();
      // (a mode's own sounds of a loss say it all)
      if (this.kind === 'fighter' && !(this.hitTones && t.dead)) this.hitTone(shield && (t.shield || 0) > 0 ? 'shield' : 'hit', !!o?.isLaunched || (!!o?.proj && isMissile(o.proj)));
    }
  }

  hurt(lost, shield, o) {
    const me = this.me,
      from = o && o.from;
    if (!me || me.dead) return;
    if (from && !from.dead && from !== me) {
      this.hurtBy = from;
      this.hurtAt = this.world.time;
    }
    const k = lost / Math.max(1, me.maxHealth + me.maxShield);
    this.pain = Math.min(1, this.pain + 0.15 + k * 3);
    if (this.kind === 'fighter') {
      const j = Math.min(1.6, 0.35 + k * 6);
      this.av.p += (Math.random() - 0.5) * j;
      this.av.y += (Math.random() - 0.5) * j;
      this.av.r += (Math.random() - 0.5) * j * 1.5;
    }
    this.cam.shake = Math.min(1, this.cam.shake + 0.25 + k * 4);
    this.rumble(0.12 + k * 2.5, 0.3 + k * 2, 110 + Math.min(240, k * 1200));
    const sx = (o && o.x) ?? (from && from.x),
      sy = (o && o.y) ?? (from && from.y),
      sz = (o && o.z) ?? (from && from.z) ?? me.z;
    if (sx !== undefined && sy !== undefined) {
      const fx = from && !from.dead ? from.x : sx,
        fy = from && !from.dead ? from.y : sy,
        fz = from && !from.dead ? from.z || 0 : sz;
      this.arcsHurt.push({ x: fx, y: fy, z: fz, at: performance.now(), shield });
      if (this.arcsHurt.length > 8) this.arcsHurt.shift();
    }
    if (shield && me.shield <= 0 && me.maxShield > 0 && !this.shieldGoneSaid) {
      this.shieldGoneSaid = true;
      this.say('Shields down', COL.foe, 1.6);
      this.sound('Unit_Shields_Go_Down');
    }
  }

  died(u) {
    const me = this.me,
      w = this.world;
    super.died(u);
    this.scenes.feel(u);
    if (u === me) {
      this.voices?.lost();
      this.freeHome();
      this.score.deaths++;
      this.stats.streak = 0;
      const by = this.hurtBy;
      this.killer = this.oobKill ? ownText('Left the battle area') : this.crashed ? ownText('Collision with {name}', { name: this.crashed.name }) : by ? ownText('by {name}', { name: by.name }) : '';
      this.deathAt = performance.now();
      this.lastPos = { x: u.x, y: u.y };
      this.deathPos = new THREE.Vector3(u.x, u.y, u.z);
      this.release();
      this.state = 'dead';
      this.r.cameraOverride = dt => this.deadCamera(dt);
      this.rumble(1, 1, 450);
      this.feedAdd(this.crashed ? ownText('You crashed into {name}', { name: this.crashed.name }) : by ? ownText('You were shot down by {name}', { name: by.name }) : ownText('You were shot down'), COL.foe);
      return;
    }
    const live = !!me || this.state === 'dead',
      hit = this.hits.get(u),
      human = this.game.human,
      foe = u.player.team !== human.team && u.player.id >= 0,
      final = live && (this.dealing === u || (!!me && this.lastBy.get(u) === me) || (!me && hit !== undefined && w.time - hit < 1.5));
    if (this.state !== 'intro' && this.state !== 'over') this.announceDeath(u, final && foe);
    if (!live) return;
    if ((final || (hit !== undefined && w.time - hit < this.control.Assist_Time)) && foe) {
      const pts = this.controlRules.pointsOfClass(u.sizeClass);
      if (final) {
        const st = this.stats;
        this.score.kills++;
        this.score.points += pts;
        st.streak++;
        st.bestStreak = Math.max(st.bestStreak, st.streak);
        if (u.isFighter) st.fighters++;
        else if (u.isStation) st.stations++;
        else st.ships++;
        if (!u.isFighter && !u.isStation && BIG.has(u.sizeClass) && !st.capital) st.capital = u.name;
        if (pts > st.bestPts) {
          st.bestPts = pts;
          st.best = u.name;
        }
        if (this.score.kills % 5 === 0) {
          const n = this.score.kills / 5;
          this.announce(n === 1 ? ownText('Ace') : ownText('Ace ×{n}', { n }), 'ace', ownText('{kills} kills', { kills: this.score.kills }));
        }
        this.popups.push({ text: `+${pts}  ${u.name.toUpperCase()} DESTROYED`, at: performance.now() });
        this.feedAdd(ownText('You destroyed {name}', { name: u.name }), COL.own);
        this.hitTone('kill');
        this.voices?.say('Kill');
        this.rumble(0.2, 0.6, 140);
        this.marks.push({ at: performance.now(), kill: true });
        this.killMarks.push({ x: u.x, y: u.y, z: u.z || 0, at: performance.now() });
        if (this.killMarks.length > 3) this.killMarks.shift();
        this.cam.shake = Math.max(this.cam.shake, 0.2);
      } else {
        const help = this.controlRules.assistPoints(pts);
        this.score.assists++;
        this.score.points += help;
        this.popups.push({ text: `+${help}  ASSIST`, at: performance.now() });
      }
      if (this.popups.length > 4) this.popups.shift();
      if (u === this.target) this.target = null;
      return;
    }
    if (u === this.target) this.target = null;
    if (u.player.id >= 0 && !u.isFighter && ['FRIGATE', 'CAPITAL', 'SUPER', 'CORVETTE'].includes(u.sizeClass)) {
      const ally = u.player.team === human.team;
      this.feedAdd(ally ? ownText('Allied {name} destroyed', { name: u.name }) : ownText('Enemy {name} destroyed', { name: u.name }), ally ? COL.foe : COL.ally);
    }
  }

  feedAdd(text, color) {
    this.feed.push({ text, color, at: performance.now(), mine: /You/.test(text) });
    if (this.feed.length > 6) this.feed.shift();
  }

  fighterStep(u, dt) {
    if (u !== this.me) return;
    if (this.lift?.H.ship) return this.capitalStep(u, dt);
    if (this.lift) return this.lift.mode === 'land' ? this.landStep(u, dt) : this.liftStep(u, dt);
    const w = this.world,
      F = w.flight(u),
      c = this.ctl;
    this.keepPace(u);
    if (this.isHeld) return this.standStill(u, dt);
    this.bayFlight.carry(u, this, dt);
    this.beginStep(dt);
    if (c.drift && !this.drifting && this.boost > DRIFT.min && u.speed > u.maxSpeed * 0.6) {
      this.drifting = true;
      this.sound('Unit_Turbo_Boost');
    }
    if (this.drifting && (!c.drift || this.boost <= 0.01)) {
      this.drifting = false;
      if (c.boost && this.boost > 0.05 && !this.isBoostSpent) this.boosting = true;
    }
    const sweet = BEST_TURN - 0.5 * Math.abs(this.throttle - 0.45);
    const m = sweet * (this.drifting ? DRIFT.turn : this.boosting ? BOOST.turn : 1) * (u.ionUntil > w.time ? 0.35 : 1);
    const turn = this.director.pilotTurn(u) * u.mods.turn,
      yawR = turn * m,
      pitchR = (F.lift > 0 ? Math.max(F.lift * 0.72, turn) : turn * 1.25) * m,
      rollR = clamp(F.roll * 0.5, 70 * DEG, 105 * DEG) * (u.ionUntil > w.time ? 0.35 : 1);
    const agil = clamp(turn * 3.2, 2.5, 9);
    const ka = Math.min(1, dt * agil),
      kr = Math.min(1, dt * agil * 0.9);
    this.av.p += (c.pitch * pitchR - this.av.p) * ka;
    this.av.y += (c.yaw * yawR - this.av.y) * ka;
    this.av.r += (c.roll * rollR - this.av.r) * kr;
    const turning = Math.hypot(this.av.p / pitchR, this.av.y / yawR);
    this.feel.turning = Math.min(1, turning);
    _v.set(this.av.r * dt, -this.av.p * dt, -this.av.y * dt);
    const ang = _v.length();
    if (ang > 1e-7) {
      _q.setFromAxisAngle(_v.divideScalar(ang), ang);
      this.q.multiply(_q).normalize();
    }
    if (!this.bayFlight.carrier && !this.bayFlight.approach) this.sticky(u, dt);
    _f.copy(X).applyQuaternion(this.q);
    const { z: highest } = this.flightLimits;
    if (Math.abs(u.z + _f.z * 50) > highest && Math.sign(_f.z) === Math.sign(u.z) && !(w.ground && u.z < 0)) {
      _v.copy(Y).applyQuaternion(this.q);
      _q.setFromAxisAngle(_v, Math.sign(_f.z) * pitchR * 0.6 * dt);
      this.q.premultiply(_q).normalize();
      _f.copy(X).applyQuaternion(this.q);
    }
    const top = u.maxSpeed * u.bonus.speed * u.mods.speed * (u.engineAlive() ? 1 : db.constants.num('Engines_Disabled_Speed_Modifier', 1));
    const dock = this.director.hangarOf(u.player.team),
      lo =
        this.bayFlight.carrier || (dock && dock.inside(u.x, u.y, u.z, dock.F * 2)) || isHeldByWater(u, w.time)
          ? 0
          : u.minSpeed > 0
            ? Math.min(u.minSpeed * u.mods.speed, top * 0.6)
            : top * 0.12;
    if (c.boost && this.canBoost) this.boosting = true;
    if (!c.boost || this.boost <= 0.02) this.boosting = false;
    let want = lo + (top - lo) * this.throttle;
    if (this.drifting) {
      this.boosting = false;
      want = u.speed;
      this.stepBoost(u, dt, DRIFT.drain);
    } else if (this.boosting) {
      want = top * this.control.Boost_Speed;
      this.stepBoost(u, dt, this.control.Boost_Drain);
    } else this.stepBoost(u, dt);
    const cruising = this.cruise.step(this.controlRules, u, {
      top,
      time: w.time,
      seconds: dt,
      isReady: !this.drifting && !this.noBoost && (this.boosting || this.throttle > FULL),
      isBoosting: this.boosting,
      load: Math.min(1, (turning * m) / BEST_TURN),
      id: battleIdOf(this.game, u)
    });
    want = Math.max(want, cruising);
    if (this.orbitLink && !this.drifting) want *= this.orbitLink.craft.descentSpeedFactor;
    const acc = clamp(F.thrust || u.accel || 0, top * FTHRUST.accel, top * FTHRUST.most),
      engines = enginesOf(u, { range: top - lo, wanted: want, isBoosting: this.boosting }) || {
        up: acc * (this.boosting ? FTHRUST.boost : 1),
        down: acc * FTHRUST.brake,
        close: FTHRUST.close,
        ramp: this.boosting ? FTHRUST.boostRamp : FTHRUST.ramp
      },
      up = Math.max(engines.up, this.cruise.gain),
      gap = want - u.speed,
      push = clamp(gap / engines.close, -engines.down, up),
      jerk = up / engines.ramp;
    this.sa += clamp(push - this.sa, -jerk * dt, jerk * dt);
    const before = u.speed,
      sp = before + this.sa * dt;
    if ((want - sp) * gap <= 0) {
      u.speed = want;
      this.sa = 0;
    } else u.speed = sp;
    const shed = this.cruise.shed(before, this.drifting ? top : Math.max(want, top), dt);
    // (with less throttle its own brakes do more)
    if (shed !== null && want < top * FULL) u.speed = Math.min(u.speed, shed);
    else if (shed !== null) {
      u.speed = shed;
      this.sa = 0;
    }
    if (u.speed < 0) u.speed = 0;
    if (cruising || this.cruising || shed !== null) tellCruise(u, this.cruise.shareOf(u), w.time);
    this.vel.lerp(_v.copy(_f).multiplyScalar(u.speed), Math.min(1, dt * (this.drifting ? DRIFT.grip : 5)));
    let nx = u.x + this.vel.x * dt,
      ny = u.y + this.vel.y * dt,
      nz = u.z + this.vel.z * dt;
    const hit = this.bayFlight.sweep(u, nx, ny, nz) || this.crash(u, nx, ny, nz);
    if (hit) {
      this.bayFlight.approach = null;
      const sp = u.speed,
        into = this.meets(u, hit, nx, ny, nz);
      if (hit.normal) {
        this.vel.reflect(hit.normal).multiplyScalar(0.35);
      } else {
        this.vel.set(u.x - hit.x, u.y - hit.y, u.z - (hit.z || 0)).normalize().multiplyScalar(sp * 0.5);
      }
      u.speed = sp * 0.35;
      this.sa = 0;
      nx = hit.normal ? u.x : u.x + this.vel.x * dt;
      ny = hit.normal ? u.y : u.y + this.vel.y * dt;
      nz = hit.normal ? u.z : u.z + this.vel.z * dt;
      if (this.warnings.crash <= w.time) {
        this.warnings.crash = w.time + 1.2;
        const dmg = this.crashDamage(u, sp * into, top);
        this.crashed = hit;
        this.say('Collision', COL.foe, 0.8);
        w.damage(u, dmg, { damageType: 'Damage_Default', attacker: this.chaserOf(u), x: u.x, y: u.y, z: u.z });
        this.crashed = null;
        this.cam.shake = 1;
        if (u.dead) return;
      }
    } else this.bayFlight.finish(this.vel);
    const onGround = w.ground && this.meetsGround(u, nx, ny, nz, top, dt);
    if (u.dead || !this.me) return;
    if (onGround) ({ x: nx, y: ny, z: nz } = onGround);
    const limits = craftLimits(w);
    u.x = clamp(nx, limits.minX, limits.maxX);
    u.y = clamp(ny, limits.minY, limits.maxY);
    u.z = clamp(nz, w.ground ? -Infinity : -highest, highest);
    const isNearEdge = isNearLimits(u, limits, EDGE) || (w.ground ? u.z : Math.abs(u.z)) > highest - 200;
    if (!isNearEdge) this.insideCraft = u;
    this.warnings.edge = isNearEdge && !this.isComingIn(u);
    this.toEuler(u, this.q);
    u.syncObj();
    this.gunsStep(dt);
    if (this.cm > 0) this.cm = Math.max(0, this.cm - dt);
    if (this.ammo < this.ammoMax) {
      const g = this.gun2[0],
        every = g ? Math.max(4, g.every * 2.5) : 8;
      if ((this.ammoT += dt * this.control.Missile_Reload) >= every) {
        this.ammoT = 0;
        this.ammo++;
      }
    } else this.ammoT = 0;
    this.lockStep(u, dt);
    this.refit();
    this.fighterGuns(u, dt);
  }

  // How far the craft is into a cruise, 0 to 1 (craftcruise.js), and the fastest it can cruise, 0 when it cannot.
  get cruising() {
    return this.kind === 'fighter' ? cruiseShareOf(this.me, this.world.time) : 0;
  }

  get cruiseSpeed() {
    const { me, kind, world } = this;
    if (kind !== 'fighter') return 0;
    return cruiseSpeedOf(this.controlRules, me, me.maxSpeed * me.bonus.speed * me.mods.speed, world.time, battleIdOf(this.game, me));
  }

  // How much the engines give past full throttle, for the eye and the ear: 1 in a boost.
  get surge() {
    return this.boosting ? 1 : this.cruising * CRUISE_FELT;
  }

  // Whether the mode's script holds the craft where it is (Control.Hold).
  get isHeld() {
    const { orders } = this.controlRules;
    return orders.rows.size > 0 && orders.holds(battleIdOf(this.game, this.me));
  }

  standStill(u, dt) {
    this.beginStep(dt);
    this.vel.set(0, 0, 0);
    this.av.p = this.av.y = this.av.r = 0;
    this.sa = this.sv = this.tv = this.ta = this.pv = this.pa = this.rv = this.ra = 0;
    this.boosting = this.drifting = this.locked = false;
    this.lockT = 0;
    u.speed = 0;
    u.syncObj();
    if (this.kind === 'fighter') this.gunsStep(dt);
  }

  // How far a push of the controller's stick turns: a full push is always a full turn where the pilot chose how it answers.
  stickShare(push) {
    const { stick } = this.liking;
    return stick > 0 ? Math.sign(push) * Math.abs(push) ** (1 / stick) : push * Math.min(1.4, CFG.sens);
  }

  sticky(u, dt) {
    const T = this.target,
      g = this.armedGuns[0];
    const str = CFG.sticky ?? 0.25;
    if (!CFG.assist || !(str > 0) || !T || T.dead || !g || T.player.team === u.player.team) return;
    const L = intercept(u.x, u.y, u.z, T, g.speed, _v2, T === this.tTrack.u ? this.tVel : null),
      dx = L.x - u.x,
      dy = L.y - u.y,
      dz = L.z - u.z,
      d = Math.hypot(dx, dy, dz);
    if (d < 1 || d > g.range * STICKY.reach) return;
    _f.copy(X).applyQuaternion(this.q);
    _l.set(dx / d, dy / d, dz / d);
    const cone = STICKY.cone * (this.pad.active ? STICKY.pad : 1) * (0.5 + 0.5 * Math.min(str, 2)),
      ang = Math.acos(clamp(_f.dot(_l), -1, 1));
    if (ang < 1e-4 || ang > cone) return;
    const step = Math.min(ang, STICKY.rate * str * dt * (STICKY.floor + (1 - STICKY.floor) * (1 - ang / cone)));
    _q2.setFromUnitVectors(_f, _l);
    _q.identity().slerp(_q2, step / ang);
    this.q.premultiply(_q).normalize();
  }

  // Where crashes are deadly, whoever has just hit the craft gets the kill.
  chaserOf(craft) {
    const by = this.control.Crash_Speed ? this.hurtBy : null;
    return by && !by.dead && craft === this.me && this.world.time - this.hurtAt < 8 ? by.player : null;
  }

  crash(u, nx, ny, nz) {
    const hs = this.director.hangars;
    if (hs)
      for (const H of hs.values()) {
        if (H.gone) continue;
        const r = Math.max(2, (u.hitRadius || 6) * 0.5);
        if (H.solid(nx, ny, nz, r) && !H.solid(u.x, u.y, u.z, r)) return H.hitFrom(u.x, u.y, u.z);
      }
    const w = this.world,
      G = w.obstacleGrid;
    if (!G) return null;
    const near = G.get(Math.floor(u.x / 1024) * 65536 + Math.floor(u.y / 1024));
    if (!near) return null;
    const r = Math.max(2, (u.hitRadius || 6) * 0.5),
      dx = nx - u.x,
      dy = ny - u.y,
      dz = nz - u.z,
      dl = Math.hypot(dx, dy, dz) || 1,
      ex = nx + (dx / dl) * r,
      ey = ny + (dy / dl) * r,
      ez = nz + (dz / dl) * r;
    const inside = this.inside;
    for (const o of near) {
      if (o === this.bayFlight.candidate) {
        inside.delete(o);
        continue;
      }
      if (o === u || o.dead || o.isFighter) continue;
      const cc = o.cull;
      if (cc && (Math.abs(nx - cc[0]) > cc[3] + r + 4 || Math.abs(ny - cc[1]) > cc[4] + r + 4 || Math.abs(nz - cc[2]) > cc[5] + r + 4)) {
        inside.delete(o);
        continue;
      }
      if (lookStep(w, o, u.x, u.y, u.z, u.x, u.y, u.z + 0.01) === -2) {
        if (inside.has(o) || !o.coll) {
          inside.add(o);
          continue;
        }
      } else inside.delete(o);
      if (inside.has(o)) continue;
      const t = o.coll ? w.meshStep(o, u.x, u.y, u.z, ex, ey, ez, true) : lookStep(w, o, u.x, u.y, u.z, ex, ey, ez);
      if (t >= 0) return o;
    }
    return null;
  }

  needsLock({ proj }) {
    return needsLock(this.control, proj);
  }

  // Whether the target cannot be locked on because something stands before it (a lock lasts a moment longer).
  get isTargetCovered() {
    return this.lockSight.isCut && !this.locked;
  }

  lockStep(u, dt) {
    if (this.target && this.target.player.team !== u.player.team && isInWeather(u, this.target, 1.1)) this.setTarget(null);
    const T = this.target;
    const g = this.armedLaunchers.find(x => x.homing);
    if (!T || T.dead || !g || !this.allows('Lock') || this.heroSkills?.howHidden(T)) {
      this.lockT = 0;
      this.locked = false;
      this.lockSight.isCut = false;
      return;
    }
    _f.copy(X).applyQuaternion(this.q);
    const dx = T.x - u.x,
      dy = T.y - u.y,
      dz = (T.z || 0) - u.z,
      d = Math.hypot(dx, dy, dz) || 1,
      cos = (dx * _f.x + dy * _f.y + dz * _f.z) / d,
      isCut = this.lockSight.look(this.world, u, this.needsLock(g) ? T : null),
      ok = !isCut && cos > Math.cos(LOCK.cone) && d < missileReach(this.world, g.range * LOCK.reach);
    if (ok) {
      const was = this.lockT;
      this.lockT = Math.min(LOCK.time, this.lockT + dt / lockTimes(this.world, u, T));
      if (!this.locked && this.lockT >= LOCK.time) {
        this.locked = true;
        this.tone('locked');
      } else if (!this.locked && Math.floor(was * 6) !== Math.floor(this.lockT * 6)) this.tone('lockon');
    } else {
      this.lockT = Math.max(0, this.lockT - dt / LOCK.keep);
      if (this.lockT < LOCK.time * 0.7) this.locked = false;
    }
  }

  // Something broke the lock: it has to be built up again.
  breakLock() {
    this.lockT = 0;
    this.locked = false;
  }

  aimDistance(g) {
    const u = this.me,
      T = this.target;
    if (T && !T.dead) {
      _f.copy(X).applyQuaternion(this.q);
      const dx = T.x - u.x,
        dy = T.y - u.y,
        dz = (T.z || 0) - u.z,
        d = Math.hypot(dx, dy, dz) || 1;
      if ((dx * _f.x + dy * _f.y + dz * _f.z) / d > 0.97 && d < g.range * 1.3) return clamp(d, 120, g.range);
    }
    return g.range * 0.8;
  }

  muzzleOf(u, g, out, step = true) {
    let m = null;
    const i = step ? g.mi++ : g.mi;
    if (g.hp) {
      const L = g.hp.fireLocal;
      m = (L && L.length ? L[i % L.length] : null) || g.hp.local;
    } else if (g.w) {
      const M = g.w.muzzles;
      m = g.w.fixed >= 0 ? M[g.w.fixed] : M.length ? M[i % M.length] : null;
    }
    out.set(m ? m.x : 8, m ? m.y : 0, m ? m.z : 0).applyQuaternion(this.q);
    out.x += u.x;
    out.y += u.y;
    out.z += u.z;
    return out;
  }

  // The player's own shot is heard, by the rules of a mode's own when it has them (battlesounds.js).
  hearGun(g, muzzle) {
    const { sounds, audio } = this.world;
    if (sounds) sounds.playPilotShot(this.me, g.hp || g.w, muzzle);
    else if (g.sfx) audio.playPilotShot(g.sfx, muzzle);
  }

  // The place a bolt is helped to, or null: where the marked target will be, or without one near the nose, if the mode
  // wants it, the enemy craft nearest the middle of the sight. The player can switch it off, and a controller gets more.
  // Where a mode changes this help, a marked target that is cloaked gets none.
  helpedAim(u, g, from) {
    const { Aim_Help, Aim_Help_Reach, Aim_Help_Unmarked } = this.control,
      T = this.target,
      isMarked = T && !T.dead && T.player.team !== u.player.team && !(T.cloaked && !T.revealed && changesAimHelp(this.control));
    if (!CFG.assist || !(isMarked || Aim_Help_Unmarked > 0)) return null;
    const more = this.pad.active ? PADC.assist : 1,
      least = Math.cos(Aim_Help * DEG * more),
      reach = Aim_Help_Reach || g.range * 1.1,
      placeFor = T => {
        const L = intercept(from.x, from.y, from.z, T, g.speed, _v2, T === this.tTrack.u ? this.tVel : null),
          lx = L.x - u.x,
          ly = L.y - u.y,
          lz = L.z - u.z,
          ld = Math.hypot(lx, ly, lz) || 1;
        return ld < reach && (lx * _f.x + ly * _f.y + lz * _f.z) / ld > least ? spotAt(L.x, L.y, L.z) : null;
      },
      spot = isMarked ? placeFor(T) : null;
    if (spot || !(Aim_Help_Unmarked > 0)) return spot;
    const near = this.nearestToSight(u, Math.cos(Aim_Help_Unmarked * DEG * more), reach);
    return near && placeFor(near);
  }

  // The enemy craft nearest the middle of the sight, no farther off it than this cosine; null when there is none.
  nearestToSight(u, least, reach) {
    let nearest = null;
    for (const o of this.enemies()) {
      const dx = o.x - u.x,
        dy = o.y - u.y,
        dz = (o.z || 0) - u.z,
        far = Math.hypot(dx, dy, dz) || 1,
        cos = (dx * _f.x + dy * _f.y + dz * _f.z) / far;
      if (o.isFighter && far < reach && cos > least) [nearest, least] = [o, cos];
    }
    return nearest;
  }

  // One bolt of a gun, at what the pilot aims at. shot: its damage and factor, and for a strong shot its size.
  fireGun(G, g, shot) {
    const u = this.me,
      w = this.world;
    const P = this.muzzleOf(u, g, _v),
      D = this.aimDistance(g);
    _f.copy(X).applyQuaternion(this.q);
    const spot = this.helpedAim(u, g, P) || spotAt(u.x + _f.x * D, u.y + _f.y * D, u.z + _f.z * D);
    const ok = w.launch(g.proj, u, spot, null, P.x, P.y, P.z, g.damageType, 0, { range: g.range, ...shot });
    if (ok === false) return false;
    this.stats.shots++;
    this.cruise.fired(this.control, w.time);
    this.hearGun(g, P);
    const col = (g.col ||= g.proj.vec('Projectile_Laser_Color', [255, 120, 90, 255])),
      S = sizeOf(u);
    if (!this.cockpit?.isInside)
      this.r.spawnParticle?.(P.x, P.y, P.z, this.vel.x, this.vel.y, this.vel.z, S * 0.22, S * 0.35, 0.07, col[0] / 255, col[1] / 255, col[2] / 255, 1);
    this.cam.shake = Math.max(this.cam.shake, 0.06);
    return true;
  }

  // The next gun of a group that can fire.
  nextGun(group, abilities) {
    for (let k = 0; k < group.src.length; k++) {
      const gun = group.src[(group.si + k) % group.src.length];
      if (gun.hp && !(gun.hp.alive && modeAllows(gun.hp.modes, abilities))) continue;
      group.si = (group.si + k + 1) % group.src.length;
      return gun;
    }
    return null;
  }

  fighterGuns(u, dt) {
    const w = this.world,
      c = this.ctl;
    for (const g of this.guns) g.cd -= dt;
    for (const g of this.gun2) g.cd -= dt;
    if (u.holdFire) return;
    if (c.fire || c.fire2) this.offers?.fired();
    this.alternate.step(dt, c.second);
    if (this.alternate.kind) c.fire2 = false;
    if (this.selfAimed && this.allows('Guns')) {
      const target = this.target && !this.target.dead && this.target.player.team !== u.player.team ? this.target : null;
      this.selfAimed.step(dt, target, () => this.enemies(), (this.ent || u).abilities);
    }
    if (c.fire && this.guns.length) {
      const ab = (this.ent || u).abilities;
      for (const G of this.armedGuns) {
        if (G.cd > 0 || this.alternate.leavesOut(G)) continue;
        const g = this.nextGun(G, ab);
        if (!g) continue;
        if (!G.ownRate && !this.gunsReady) {
          if (!this.emptySaid) {
            this.emptySaid = true;
            this.tone('empty');
          }
          continue;
        }
        if (G.ownRate) {
          G.pulsesLeft = (G.pulsesLeft || G.hp.pulses) - 1;
          G.wait = G.cd = G.pulsesLeft > 0 ? G.hp.pulseDelay * modeDelay(G.hp, ab) : rechargeTime(u, G.hp, ab);
          this.fireGun(G, g, { damage: g.damage, mult: 1 });
          continue;
        }
        this.emptySaid = false;
        const every = G.every * u.mods.weaponDelay / (u.bonus.fireRate || 1);
        G.cd = G.cd < -every ? every : G.cd + every;
        this.spendGuns(G);
        for (let bolt = 0, gun = g; bolt < u.linked; bolt++, gun = this.nextGun(G, ab)) this.fireGun(G, gun, { damage: gun.damage, mult: 1 / this.rapid });
      }
    }
    if (c.fire2) {
      c.fire2 = false;
      const g = this.armedLaunchers.find(x => x.cd <= 0 && (!x.hp || (x.hp.alive && modeAllows(x.hp.modes, (this.ent || u).abilities)))) || null;
      if (!g || this.ammo < 1) {
        this.tone('empty');
        if (this.armedLaunchers.length && this.ammo < 1) this.say(this.emptyWord(), COL.dim, 0.8);
        return;
      }
      const T = this.target && !this.target.dead ? this.target : null;
      const needsLock = g.homing && this.needsLock(g);
      if (needsLock && !(this.locked && T)) {
        this.tone('empty');
        if (!this.allows('Lock')) return;
        this.say(
          !T ? 'No target' : this.isTargetCovered ? 'The target is behind cover' : 'Hold the target in the sights to lock on',
          COL.warn,
          1.2
        );
        return;
      }
      const P = this.muzzleOf(u, g, _v);
      _f.copy(X).applyQuaternion(this.q);
      let tgt = T,
        th = this.subHp();
      if (!needsLock) {
        const ahead = T && ((T.x - u.x) * _f.x + (T.y - u.y) * _f.y + ((T.z || 0) - u.z) * _f.z) > 0 ? T : null;
        tgt = ahead || spotAt(u.x + _f.x * g.range * 0.8, u.y + _f.y * g.range * 0.8, u.z + _f.z * g.range * 0.8);
        if (!ahead) th = null;
      }
      const ok = w.launch(g.proj, u, tgt, th, P.x, P.y, P.z, g.damageType, 0, { range: g.range * 1.2, damage: g.damage });
      if (ok === false) {
        this.tone('empty');
        return;
      }
      g.cd = g.every * u.mods.weaponDelay;
      this.stats.shots++;
      this.cruise.fired(this.control, w.time);
      this.ammo--;
      this.ammoT = 0;
      this.hearGun(g, P);
    }
  }

  // Where a wingman flies, how fast and at whom it fires.
  wing(u, lead, top, low, slot = -1) {
    const order = this.wingOrder(u, lead, top, low, slot);
    if (this.world.ground) goRound(u, lead, order);
    return order;
  }

  wingOrder(u, lead, top, low, slot) {
    const out = this.wingOut,
      T = this.target && !this.target.dead ? this.target : null;
    if (this.control.Wing_Orders) {
      const mates = Math.max(0, (this.sq?.fighters.length || 1) - 1),
        joined = this.director.playerFlight()?.members.length || 0;
      return this.wingOrders.steer(u, lead, top, low, slot >= 0 ? mates + slot : Math.max(0, (u.member || 1) - 1), mates + joined, out);
    }
    const leaving = leavingOf(this.world, u, lead);
    if (this.wingMode === 'attack' && T && !leaving?.isKept) {
      out.x = T.x;
      out.y = T.y;
      out.z = T.z || 0;
      const mf = this.world.flight(u).follow || 60,
        d2 = (T.x - u.x) ** 2 + (T.y - u.y) ** 2 + ((T.z || 0) - u.z) ** 2;
      out.v = d2 < mf * mf * 4 ? Math.max(low, T.speed || 0) : top;
      out.k = leaving?.turn ?? 1;
      out.fire = T;
      return out;
    }
    if (this.wingMode === 'attack' && !T) this.wingMode = 'form';
    const S = Math.max(sizeOf(lead), 14),
      ws = WSLOT[(slot >= 0 ? slot : Math.max(0, (u.member || 1) - 1)) % WSLOT.length];
    if (leaving?.isKept) _v.set(leaving.place.ahead, leaving.place.aside, leaving.place.up);
    else _v.set(ws[0] * S - 20, ws[1] * S + Math.sign(ws[1]) * 40, ws[2] * S);
    _v.applyQuaternion(this.q);
    _f.copy(X).applyQuaternion(this.q);
    const px = lead.x + _v.x,
      py = lead.y + _v.y,
      pz = lead.z + _v.z,
      ahead = Math.max(lead.speed, u.speed, 30) / Math.max(0.1, u.turnRate);
    out.x = px + _f.x * ahead;
    out.y = py + _f.y * ahead;
    out.z = pz + _f.z * ahead;
    const behind = (px - u.x) * _f.x + (py - u.y) * _f.y + (pz - u.z) * _f.z;
    const v = (lead.speed || 0) + clamp(behind * 1.3, -top * 0.5, top * 0.9);
    out.v = clamp(v, low * 0.5, Math.max(top * 1.6, cruisingOf(u)));
    out.k = (out.v > top && top > 0 ? out.v / top : 1) * (leaving?.turn ?? 1);
    out.fire = T && !leaving?.isKept && (T.x - u.x) ** 2 + (T.y - u.y) ** 2 < 1600 * 1600 ? T : null;
    return out;
  }

  squadStep(s) {
    const lead = s.fighters[0];
    if (!lead) return;
    s.x = lead.x;
    s.y = lead.y;
    s.heading = lead.heading;
    s.mode = 'move';
    s.target = null;
    s.fireTarget = null;
    s.approach = false;
    s.routed = false;
    s.travel = lead.speed;
    s.goal ||= { x: lead.x, y: lead.y };
    s.goal.x = lead.x;
    s.goal.y = lead.y;
    s.err = 0;
    if (s.dogKey >= 0) this.world.dogRemove(s);
  }

  shipStep(u, dt) {
    if (u !== this.me) return;
    this.keepPace(u);
    if (this.isHeld) return this.standStill(u, dt);
    const w = this.world;
    this.beginStep(dt);
    u.tip = undefined;
    const engine = u.engineAlive() ? 1 : db.constants.num('Engines_Disabled_Speed_Modifier', 1);
    const top = u.maxSpeed * u.bonus.speed * u.mods.speed * engine;
    const want = top * STEPS[this.step];
    const spin = this.spinTime(u),
      amax = Math.max(u.accel, top * 0.15),
      gap = want - this.sv,
      pull = gap / (spin * WEIGHT.close),
      push = clamp(Math.sign(gap) * Math.max(Math.abs(pull), Math.min(Math.abs(gap), amax * WEIGHT.floor)), -amax * WEIGHT.brake, amax),
      jerk = (amax * WEIGHT.brake) / (spin * WEIGHT.ramp);
    this.sa += clamp(push - this.sa, -jerk * dt, jerk * dt);
    const sv = this.sv + this.sa * dt;
    if ((want - sv) * gap <= 0) {
      this.sv = want;
      this.sa = 0;
    } else this.sv = sv;
    const P = this.pad,
      view = P.active && !!P.held[BTN.VIEW],
      shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      ad = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    let turnIn = shift ? 0 : ad;
    if (!turnIn && !view && P.active && Math.abs(P.lx) > 0.2) turnIn = P.lx;
    if (!turnIn && this.flightStick.isActive) turnIn = this.flightStick.yaw || this.flightStick.roll;
    const rollIn = shift ? ad : view && Math.abs(P.lx) > 0.2 ? P.lx : 0,
      pitchIn = (this.keys.has('KeyS') ? 1 : 0) - (this.keys.has('KeyW') ? 1 : 0) || (view ? -P.ly : P.lift);
    const T0 = this.target && !this.target.dead ? this.target : null;
    const slow = w.turnSlowdown(u),
      moving = clamp(Math.abs(this.sv) / Math.max(1, top * 0.5), 0, 1),
      rate = (u.turnRate / (1 + (slow - 1) * (1 - moving))) * (u.ionUntil > w.time ? 0.3 : 1) * (0.85 + 0.15 * this.kE),
      wn = WEIGHT.settle / spin;
    if (turnIn) this.helm = false;
    else if (this.helm && T0) {
      const want = Math.atan2(T0.y - u.y, T0.x - u.x),
        e0 = want - u.heading,
        e = Math.atan2(Math.sin(e0), Math.cos(e0)),
        off = w.facingOffset(u, e),
        err = Math.atan2(Math.sin(e - off), Math.cos(e - off)),
        coast = (this.tv * rate * 2) / wn;
      turnIn = clamp(-(err + coast) * 2.5, -1, 1);
      if (Math.abs(err) < 0.03 && Math.abs(this.tv) < 0.05) turnIn = 0;
    }
    [this.tv, this.ta] = this.weigh(this.tv, this.ta, clamp(turnIn, -1, 1), wn, dt);
    const pr = VERT.rate * (0.6 + 0.4 * clamp(u.turnRate / (20 * DEG), 0, 2)) * (u.ionUntil > w.time ? 0.3 : 1);
    [this.pv, this.pa] = this.weigh(this.pv, this.pa, clamp(pitchIn, -1, 1), wn, dt);
    [this.rv, this.ra] = this.weigh(this.rv, this.ra, clamp(rollIn, -1, 1), wn, dt);
    _v.set(this.rv * pr * VERT.roll * dt, -this.pv * pr * dt, -this.tv * rate * dt);
    const ang = _v.length();
    if (ang > 1e-7) {
      _q.setFromAxisAngle(_v.divideScalar(ang), ang);
      this.q.multiply(_q).normalize();
    }
    this.toEuler(u, this.q);
    _f.copy(X).applyQuaternion(this.q);
    const lo = this.zBase - VERT.range,
      hi = this.zBase + VERT.range;
    u.z = clamp(u.z + _f.z * this.sv * dt, lo, hi);
    u.speed = Math.abs(this.sv);
    u.going = u.speed > 1;
    const limits = craftLimits(w),
      nx = clamp(u.x + _f.x * this.sv * dt, limits.minX, limits.maxX),
      ny = clamp(u.y + _f.y * this.sv * dt, limits.minY, limits.maxY);
    const block = this.blocked(u, nx, ny);
    if (block) {
      this.sv *= 0.2;
      this.sa = 0;
      if (this.warnings.crash <= w.time) {
        this.warnings.crash = w.time + 2;
        this.say(ownText('Collision alert \u2014 {name}', { name: block.name }), COL.foe, 1.5);
        this.tone('warn');
      }
    } else {
      u.x = nx;
      u.y = ny;
    }
    if (this.volleyOwed.length && w.time >= this.volleyAt + VOLLEY.settle) {
      for (const [hp, owed] of this.volleyOwed) if (hp.alive) hp.cooldown += owed;
      this.volleyOwed.length = 0;
    }
    this.warnings.edge = isNearLimits(u, limits, EDGE);
    const T = this.target;
    if (T && !T.dead) {
      u.target = T;
      u.targetHp = this.subHp();
    } else {
      u.targetHp = null;
      if (this.target && this.target.dead) this.target = null;
    }
    u.syncObj();
  }

  spinTime(u) {
    return spinTime(u);
  }

  // Critically damped follow: the rate eases in, runs at full tilt and eases out again without overshoot.
  weigh(v, a, target, wn, dt) {
    const n = Math.max(1, Math.ceil((wn * dt) / 0.2)),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      a += (wn * wn * (target - v) - 2 * wn * a) * h;
      v += a * h;
    }
    return [clamp(v, -1, 1), a];
  }

  blocked(u, nx, ny) {
    const w = this.world,
      G = w.obstacleGrid;
    if (!G) return null;
    const near = G.get(Math.floor(nx / 1024) * 65536 + Math.floor(ny / 1024));
    if (!near) return null;
    const foot = (o, x, y) => {
      if (!(o.halfLen > 0)) return o.lookBox ? lookStep(w, o, x, y, u.z, x, y, u.z + 0.01) === -2 : false;
      const c = Math.cos(-o.heading),
        sn = Math.sin(-o.heading),
        dx = x - o.x,
        dy = y - o.y,
        lx = dx * c - dy * sn,
        ly = dx * sn + dy * c,
        dir = Math.atan2(o.y - y, o.x - x) - u.heading,
        m = ((u.halfWid || 0) + ((u.halfLen || 0) - (u.halfWid || 0)) * Math.abs(Math.cos(dir))) * 0.8;
      return Math.abs(lx) < o.halfLen + m && Math.abs(ly) < o.halfWid + m;
    };
    for (const o of near) {
      if (o === u || o.dead || o.isFighter || o.hyper) continue;
      if (foot(o, nx, ny) && !foot(o, u.x, u.y)) return o;
    }
    return null;
  }

  pickReticle(cx, cy) {
    const me = this.me,
      H = this.r.height;
    let best = null,
      bd = Infinity;
    for (const o of this.world.units) {
      if (o.dead || o === me || o.hyper || o.player.id < 0 || o.isPad || !o.targetableUnit || isDecor(o)) continue;
      if (o.player.team !== me.player.team && (o.cloaked || isInWeather(me, o))) continue;
      this.r.project(o.x, o.y, o.z || 0, _s);
      if (_s.behind) continue;
      const dist = Math.hypot(o.x - me.x, o.y - me.y, (o.z || 0) - me.z) || 1;
      const rad = Math.max(14, (sizeOf(o) / dist) * (H / 2) / Math.tan((this.r.camera.fov * DEG) / 2));
      const d = Math.hypot(_s.x - cx, _s.y - cy);
      if (d > rad) continue;
      const score = d / rad + dist / 40000;
      if (score < bd) {
        bd = score;
        best = o;
      }
    }
    return best;
  }

  hpTarget(u, hp) {
    if (u !== this.me) return undefined;
    const T = this.target;
    if (T && !T.dead && this.focus) {
      const w = this.world;
      if (w.canBear(u, hp, T) && !w.restricted(hp, T)) return T;
    }
    return this.fireAtWill ? undefined : null;
  }

  tickets() {
    const D = this.director;
    if (!D || !D.sides) return null;
    const team = this.game.human.team;
    let ours = 0,
      theirs = 0;
    for (const S of D.sides.values())
      if (S.team === team) ours += S.tickets;
      else theirs += S.tickets;
    return { ours, theirs };
  }

  drawTickets(g) {
    const tk = this.tickets();
    if (!tk || !this.screens.shows('Reinforcements')) return;
    const W = g.canvas.width / (g.getTransform().a || 1),
      cx = W / 2,
      y = 14,
      h = 32;
    const me = this.game.human,
      them = this.world.players.find(p => p.id >= 0 && p.team !== me.team);
    const left = sideName(me) || ownText('Allies'),
      right = sideName(them) || ownText('Enemy');
    g.save();
    let grad = g.createLinearGradient(cx, 0, cx - 220, 0);
    grad.addColorStop(0, COL.glass);
    grad.addColorStop(1, 'rgba(6,10,16,0)');
    g.fillStyle = grad;
    g.fillRect(cx - 220, y, 220, h);
    grad = g.createLinearGradient(cx, 0, cx + 220, 0);
    grad.addColorStop(0, COL.glass);
    grad.addColorStop(1, 'rgba(6,10,16,0)');
    g.fillStyle = grad;
    g.fillRect(cx, y, 220, h);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(cx - 0.5, y + 4, 1, h - 8);
    const n1 = bigNum(g, tk.ours, cx - 16, y + 25, { size: 22, color: COL.ally, align: 'right' });
    label(g, left, cx - 28 - n1, y + 21, { size: 11, align: 'right' });
    const n2 = bigNum(g, tk.theirs, cx + 16, y + 25, { size: 22, color: COL.foe });
    label(g, right, cx + 28 + n2, y + 21, { size: 11 });
    g.restore();
  }

  keepFast() {
    const e = this.ent,
      w = this.world;
    if (!e || this.userSlow) return;
    for (const st of e.abilities || [])
      if (st.active && st.def.toggle && (st.def.mods.get('WEAPON_DELAY_MULTIPLIER') ?? 1) > 1) w.useAbility(e, st.def.kind, false);
  }

  frame(real) {
    const g = this.game;
    if (g.orbitalWin) return;
    this.padStep(real);
    this.ov.frame(real);
    if (this.state === 'over') return;
    this.capitalBays.update(this.controlRules.allows('Ship_Hangar'));
    // (where the battle runs elsewhere, this page has no steps of its own)
    if (g.mirror && !g.paused) this.battleStep(real);
    this.director.showCrew(g.paused ? 0 : real * g.speed, (g.owed || 0) * LOGIC_FPS);
    if (this.settling?.size && !g.paused) this.settle(real);
    if (g.over || g.endScreen) {
      this.finish();
      return;
    }
    this.followDistantBattle();
    this.madeSounds?.frame();
    this.scoreScreen?.frame();
    if (this.state === 'intro') {
      this.introStep(real);
      return;
    }
    const waiting = this.scenes.step();
    this.watch();
    this.engineStep();
    this.voices?.step();
    if (this.flying && !g.paused) this.stats.flyT += real;
    const now = performance.now();
    if (this.helpUntil && now > this.helpUntil && this.help) this.toggleHelp();
    if (this.state === 'deploy') {
      if (waiting) return;
      this.refreshList();
      this.deployScreen?.draw();
      if (now - this.mapAt > 100 && !this.deployScreen?.runs) {
        this.mapAt = now;
        drawMap(this);
      }
      if (this.pick && !this.pick.isOffer) {
        const L = leadOf(this.pick),
          rig = this.r.rig;
        if (L && !L.dead) {
          rig.x += (L.x - rig.x) * Math.min(1, real * 4);
          rig.y += (L.y - rig.y) * Math.min(1, real * 4);
        }
      }
      return;
    }
    if (this.state === 'foot') {
      this.footStep(real);
      return;
    }
    if (this.state === 'gun') {
      this.gunStep(real);
      return;
    }
    if (this.state === 'dead') {
      this.pain = Math.max(0, this.pain - real * 0.6);
      if (now - this.deathAt > this.respawnDelayMs) {
        this.openDeploy();
        if (this.orbitLink?.inSpace) this.orbitLink.returnToMaps();
      }
      return;
    }
    const u = this.me;
    if (!u) return;
    if (u.dead) return;
    const paused = !!g.paused || !!(g.menus && g.menus.open);
    const c = this.ctl;
    this.heroSkills?.step();
    this.pilotWatch?.hold();
    if (this.scenes.isOn || (this.isChatting && this.kind === 'fighter')) this.letGoOfStick();
    else if (this.kind === 'fighter') {
      const free = this.keys.has('KeyC');
      const dx = this.mouse.dx,
        dy = this.mouse.dy * (CFG.invert ? -1 : 1);
      const { side = 2.6, down = -1.2, up = 1.2 } = this.cockpit?.reach || {};
      if (free) {
        this.cam.lookYaw = clamp(this.cam.lookYaw - dx * 0.004, -side, side);
        this.cam.lookPitch = clamp(this.cam.lookPitch - dy * 0.004, down, up);
      } else {
        this.cam.lookYaw *= Math.exp(-real * 6);
        this.cam.lookPitch *= Math.exp(-real * 6);
        const slow = this.mouseSlow();
        this.stick.x = clamp(this.stick.x + dx * STICK.gain * CFG.sens * slow, -1, 1);
        this.stick.y = clamp(this.stick.y + dy * STICK.gain * CFG.sens * slow, -1, 1);
      }
      const back = Math.exp(-real * STICK.back * CFG.ret);
      this.stick.x *= back;
      this.stick.y *= back;
      const P = this.pad;
      if (P.active && !free) {
        const k = CFG.assist && (P.rx || P.ry) && this.aimSlow(u) ? PADC.slow : 1;
        this.stick.x = clamp(this.stickShare(P.rx) * k, -1, 1);
        this.stick.y = clamp(this.stickShare(P.ry) * k * (CFG.invert ? -1 : 1), -1, 1);
      } else if (P.active && free) {
        this.cam.lookYaw = clamp(this.cam.lookYaw - P.rx * real * PADC.look, -side, side);
        this.cam.lookPitch = clamp(this.cam.lookPitch - P.ry * real * PADC.lift, down, up);
      }
      const flightStick = this.flightStick.isActive ? this.flightStick : null;
      if (flightStick) {
        // (with another controller in use as well, the one pushed further steers)
        const x = CFG.mouseRoll ? flightStick.roll : flightStick.yaw,
          y = -flightStick.pitch,
          isShared = P.active && !free;
        if (!isShared || Math.abs(x) > Math.abs(this.stick.x)) this.stick.x = x;
        if (!isShared || Math.abs(y) > Math.abs(this.stick.y)) this.stick.y = y;
      }
      const dz = v => (Math.abs(v) < STICK.dead ? 0 : (v - Math.sign(v) * STICK.dead) / (1 - STICK.dead));
      const shape = v => Math.sign(v) * Math.pow(Math.abs(v), 1.25);
      const kAD = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0),
        kQE = (this.keys.has('KeyE') || this.keys.has('Yaw_Right') ? 0.5 : 0) - (this.keys.has('KeyQ') ? 0.5 : 0),
        sx = shape(dz(this.stick.x));
      c.pitch = -shape(dz(this.stick.y));
      if (CFG.mouseRoll) {
        c.roll = clamp(sx, -1, 1);
        c.yaw = clamp(kAD * 0.7 + kQE, -1, 1);
      } else {
        c.yaw = clamp(sx + kQE, -1, 1);
        c.roll = kAD;
      }
      const stickRoll = flightStick ? shape(CFG.mouseRoll ? flightStick.yaw : flightStick.roll) : 0;
      if (stickRoll) {
        if (CFG.mouseRoll) c.yaw = clamp(c.yaw + stickRoll, -1, 1);
        else c.roll = clamp(c.roll + stickRoll, -1, 1);
      }
      this.level(kAD || (P.active && P.lx) || stickRoll);
      const ph = P.active && !this.flightKeys?.hasPad ? P.held : [];
      if (P.active && P.lx) {
        if (CFG.mouseRoll) c.yaw = clamp(c.yaw + P.lx, -1, 1);
        else c.roll = clamp(c.roll + P.lx, -1, 1);
      }
      c.drift = this.keys.has('Space') || !!ph[BTN.B];
      if (!paused) {
        if (this.keys.has('KeyW')) this.throttle = Math.min(1, this.throttle + real * 0.7);
        if (this.keys.has('KeyS')) this.throttle = Math.max(0, this.throttle - real * 0.7);
        if (flightStick && (this.keys.has('KeyW') || this.keys.has('KeyS') || (P.active && P.ly))) this.leaveLever();
        if (flightStick) this.followLever();
        if (P.active && P.ly) this.throttle = clamp(this.throttle - P.ly * real * 0.9, 0, 1);
      }
      // (noBoost: boosting held off from outside, e.g. the Orbital Battlefront's cloud on the way down)
      c.boost = !this.noBoost && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || !!ph[BTN.A]);
      c.fire = (this.mouse.l && this.locks) || (P.active && P.rt) || this.keys.has('Fire');
      c.second = (this.mouse.r && this.locks) || !!ph[BTN.LT] || this.keys.has('Second_Weapon');
      if (this.mouse.rDown) {
        this.mouse.rDown = false;
        c.fire2 = true;
      }
    } else {
      if (this.mouse.dx || this.mouse.dy) this.lookAt = now;
      this.cam.yaw -= this.mouse.dx * 0.0032 * CFG.sens;
      this.cam.pitch = clamp(this.cam.pitch + this.mouse.dy * 0.0032 * CFG.sens * (CFG.invert ? -1 : 1), -0.6, 1.35);
      const P = this.pad;
      if (P.active && (P.rx || P.ry)) {
        this.lookAt = now;
        this.cam.yaw -= P.rx * real * PADC.look * CFG.sens;
        this.cam.pitch = clamp(this.cam.pitch + P.ry * real * PADC.lift * CFG.sens * (CFG.invert ? -1 : 1), -0.6, 1.35);
      }
      if (this.mouse.rDown) this.mouse.rDown = false;
      const T = this.target && !this.target.dead ? this.target : null;
      let aim = null;
      if (this.camTarget && T) aim = Math.atan2(T.y - u.y, T.x - u.x);
      else if (now - this.lookAt > 2500 && Math.abs(this.sv) > 1) aim = u.heading;
      if (aim !== null) {
        const e = Math.atan2(Math.sin(aim - this.cam.yaw), Math.cos(aim - this.cam.yaw));
        this.cam.yaw += e * Math.min(1, real * (this.camTarget ? 3 : 0.8));
      }
      this.fleetStep();
      this.under = this.pickReticle(this.r.width / 2, this.r.height / 2);
    }
    this.mouse.dx = this.mouse.dy = 0;
    this.pilotWatch?.look(real, paused);
    if (this.target && (this.target.dead || this.target.isClosed)) this.setTarget(null, true);
    if (this.target?.hardpoints[this.sub]?.isClosed) this.sub = -1;
    this.pain = Math.max(0, this.pain - real * 0.5);
    if (u.shield > u.maxShield * 0.3) this.shieldGoneSaid = false;
    this.missileWatch(u, now);
    if (this.kind === 'fighter') {
      this.showTurn(now, g.speed);
      const o = u.obj;
      if (o) {
        o.position.set(u.x, u.y, u.z);
        const bank = clamp(this.av.y * 0.32 - this.av.r * 0.04, -0.55, 0.55),
          chase = this.controlRules.chase.of(u);
        if (chase?.Bank !== undefined) this.bank = this.chase.bankFrom(this.bank, this.av.y, Math.abs(this.ctl.roll) > 0.05, real, chase);
        else this.bank += (bank - this.bank) * Math.min(1, real * 6);
        _q2.setFromAxisAngle(X, this.bank);
        o.quaternion.copy(this.qShow).multiply(_q2).multiply(MODEL_TURN);
        o.updateMatrix();
        u.view = this.toEuler((this.viewAng ||= { heading: 0, pitch: 0, roll: 0 }), _q3.copy(this.qShow).multiply(_q2));
      }
    } else {
      this.showTurn(now, g.speed);
      const o = u.obj;
      if (o) {
        o.position.set(u.x, u.y, u.z);
        o.quaternion.copy(this.qShow).multiply(MODEL_TURN);
        o.updateMatrix();
        u.view = this.toEuler((this.viewAng ||= { heading: 0, pitch: 0, roll: 0 }), this.qShow);
      }
      if (this.showArcs) (this.arcView ||= new ArcView(this.r.scene)).update(this.world.directArcs(u, (this.arcList ||= [])));
      else this.arcView?.update([]);
    }
    if (this.kind === 'fighter') {
      this.nearby(u, now);
      this.keepFast();
    }
    this.track(real);
    this.feel.step(real);
    this.ownKeys.step(real);
    this.bounds(u, now);
    this.followShip(u);
  }

  // A scene has the screen: the craft flies on by itself.
  letGoOfStick() {
    const { ctl, mouse, stick } = this;
    ctl.pitch = ctl.yaw = ctl.roll = 0;
    ctl.fire = ctl.fire2 = ctl.second = ctl.boost = ctl.drift = false;
    mouse.dx = mouse.dy = stick.x = stick.y = 0;
    mouse.rDown = false;
  }

  // Rolls the craft level until it is, or until the pilot rolls it.
  level(rolling) {
    if (!this.levelling) return;
    const { roll = 0 } = this.me;
    if (rolling || (Math.abs(roll) < 0.02 && Math.abs(this.av.r) < 0.06)) this.levelling = false;
    else this.ctl.roll = clamp(roll * 1.8, -1, 1);
  }

  // The RTS camera rig, which the sound listener hears from, stays on the craft or ship the player is in.
  followShip(u) {
    const rig = this.r.rig;
    rig.x = u.x;
    rig.y = u.y;
    rig.dist = 320;
  }

  track(real) {
    const T = this.target,
      K = this.tTrack,
      sp = this.game.speed || 1;
    if (!T || T.dead || real <= 0 || this.game.paused) {
      if (!T || T.dead) K.u = null;
      return;
    }
    if (K.u !== T) {
      K.u = T;
      velOf(T, this.tVel);
    } else {
      const k = 1 - Math.exp(-real / 0.3),
        dt = real * sp;
      this.tVel.x += ((T.x - K.x) / dt - this.tVel.x) * k;
      this.tVel.y += ((T.y - K.y) / dt - this.tVel.y) * k;
      this.tVel.z += (((T.z || 0) - K.z) / dt - this.tVel.z) * k;
    }
    K.x = T.x;
    K.y = T.y;
    K.z = T.z || 0;
  }

  // Over land craft start at the edge: nothing is wrong while one that was not inside yet flies towards the middle.
  isComingIn(u) {
    return !!this.world.ground && this.insideCraft !== u && u.x * this.vel.x + u.y * this.vel.y < 0;
  }

  bounds(u, now) {
    const w = this.world;
    if (!this.warnings.edge) {
      this.oobAt = 0;
      return;
    }
    if (!this.oobAt) {
      this.oobAt = w.time;
      this.oobBeep = 0;
    }
    const left = this.control.Leave_Area_Time - (w.time - this.oobAt);
    if (Math.ceil(left) !== this.oobBeep) {
      this.oobBeep = Math.ceil(left);
      this.tone('warn');
    }
    if (left <= 0) {
      this.oobAt = 0;
      if (this.returnPlace) return flyBack(this, this.returnPlace);
      this.oobKill = true;
      w.kill(u);
      this.oobKill = false;
    }
  }

  // A step of the battle turns the craft from here on.
  beginStep(seconds) {
    this.qPrev.copy(this.q);
    this.stepAt = performance.now();
    this.stepFor = seconds;
    this.flown += seconds;
  }

  // Turns the craft that is drawn: between how it stood before the last step and after it.
  showTurn(now, speed) {
    const k = clamp(((now - (this.stepAt || now)) / 1000) * LOGIC_FPS * (speed || 1), 0, 1),
      shownTo = this.flown - (1 - k) * this.stepFor;
    this.qShow.slerpQuaternions(this.qPrev, this.q, k);
    this.turnedFor = Math.max(0, shownTo - this.shownTo);
    this.shownTo = shownTo;
  }

  // Points the flown craft this way, level and at the speed it has.
  faceTo(heading, pitch = 0) {
    this.fromEuler(heading, pitch, 0, this.q);
    this.qPrev.copy(this.q);
    this.qShow.copy(this.q);
    this.vel.copy(X).applyQuaternion(this.q).multiplyScalar(this.me.speed || 0);
    this.av.p = this.av.y = this.av.r = 0;
    this.stick.x = this.stick.y = 0;
  }

  // The craft is somewhere else now (craftplace.js): it flies on from there, and the view does not travel.
  wasPut(u) {
    if (u !== this.me) return;
    this.faceTo(u.heading, u.pitch);
    this.sv = u.speed;
    this.sa = this.tv = this.pv = this.rv = this.ta = this.pa = this.ra = 0;
    this.boosting = this.drifting = false;
    this.oobAt = 0;
    if (this.lift?.H.ship) this.lift.H.release(u);
    this.lift = null;
    this.inside.clear();
    this.bayFlight.reset();
    this.cam.ready = false;
    this.cam.yaw = u.heading;
  }

  drawBounds(g, W, H) {
    if (!this.oobAt) return;
    const left = Math.max(0, this.control.Leave_Area_Time - (this.world.time - this.oobAt)),
      pulse = 0.65 + 0.35 * Math.sin(performance.now() / 120);
    g.textAlign = 'center';
    g.globalAlpha = pulse;
    g.font = `600 ${Math.round(H * 0.026)}px ${FONT}`;
    g.fillStyle = COL.warn;
    g.fillText(ownText('LEAVING THE BATTLE AREA'), W / 2, H * 0.3);
    g.globalAlpha = 1;
    g.font = `300 ${Math.round(H * 0.07)}px ${FONT}`;
    g.fillStyle = left < 4 ? COL.foe : '#ffffff';
    g.fillText(String(Math.ceil(left)), W / 2, H * 0.3 + H * 0.08);
    g.font = `500 ${Math.round(H * 0.016)}px ${FONT}`;
    g.fillStyle = COL.dim;
    g.fillText(this.returnPlace ? ownText('Turn back or you go back to where you began') : ownText('Turn back or your craft is lost'), W / 2, H * 0.3 + H * 0.11);
  }

  nearby(u, now) {
    const w = this.world,
      team = u.player.team;
    _f.copy(X).applyQuaternion(this.q);
    let six = 0,
      sixFrom = null;
    const rv = this.vel;
    for (const o of w.units) {
      if (!o.isFighter || o.dead || o === u || o.hyper || o.player.id < 0) continue;
      const dx = o.x - u.x,
        dy = o.y - u.y,
        dz = (o.z || 0) - u.z,
        d = Math.hypot(dx, dy, dz);
      if (d > SIX.reach) continue;
      if (o.player.team !== team && (dx * _f.x + dy * _f.y + dz * _f.z) / (d || 1) < -0.3) {
        velOf(o, _v);
        const s = _v.length() || 1;
        if ((-dx * _v.x - dy * _v.y - dz * _v.z) / (s * (d || 1)) > SIX.cone && (!six || d < six)) {
          six = d;
          sixFrom = o;
        }
      }
      if (d < FLYBY.reach && now > this.flybyAt) {
        velOf(o, _v);
        const rel = Math.hypot(_v.x - rv.x, _v.y - rv.y, _v.z - rv.z);
        if (rel > FLYBY.speed && !(this.flybys.get(o) > now)) {
          const sfx = o.type.str('SFXEvent_Ambient_Moving');
          if (sfx) {
            this.flybys.set(o, now + FLYBY.again * 1000);
            this.flybyAt = now + FLYBY.gap * 1000;
            this.sound(sfx, o.x, o.y);
          }
        }
      }
    }
    this.warnings.six = six;
    this.warnings.sixFrom = sixFrom;
  }

  enemyShot(o, me) {
    const w = this.world,
      P = w.projectiles[w.projectiles.length - 1];
    if (!P || P.target !== me || P.homing) return true;
    const dx = me.x - o.x,
      dy = me.y - o.y,
      dz = me.z - (o.z || 0),
      d = Math.hypot(dx, dy, dz) || 1,
      p = o.pitch || 0,
      fx = Math.cos(o.heading) * Math.cos(p),
      fy = Math.sin(o.heading) * Math.cos(p),
      fz = Math.sin(p);
    if ((dx * fx + dy * fy + dz * fz) / d < Math.cos(AIM.cone)) {
      w.projectiles.pop();
      return false;
    }
    const turn = clamp(Math.hypot(this.av.p, this.av.y) / Math.max(0.5, (me.turnRate || 1) * 1.2), 0, 1),
      spread = AIM.base + AIM.move * turn + (this.boosting ? AIM.boost : 0) + AIM.far * clamp(d / 800, 0, 1),
      sp = Math.hypot(P.vx, P.vy, P.vz) || 1,
      care = this.combatPilots?.spreadOf(o) ?? 1;
    _f.set(P.vx / sp, P.vy / sp, P.vz / sp);
    _l.crossVectors(_f, Z);
    if (_l.lengthSq() < 1e-4) _l.set(1, 0, 0);
    _l.normalize();
    _u.crossVectors(_l, _f).normalize();
    const a = Math.random() * Math.PI * 2,
      r = Math.tan(spread * care) * Math.sqrt(Math.random()) * 1.4;
    _f.addScaledVector(_l, Math.cos(a) * r).addScaledVector(_u, Math.sin(a) * r).normalize();
    P.vx = _f.x * sp;
    P.vy = _f.y * sp;
    P.vz = _f.z * sp;
    return true;
  }

  missileWatch(u, now) {
    let near = Infinity,
      nearest = null,
      n = 0;
    for (const p of this.world.projectiles)
      if (p.homing && p.target === u && !p.dead) {
        const d = Math.hypot(p.x - u.x, p.y - u.y, p.z - u.z);
        if (d < CM.reach) {
          n++;
          if (d < near) {
            near = d;
            nearest = p;
          }
        }
      }
    this.warnings.missile = n ? near : 0;
    this.warnings.missileFrom = nearest;
    if (n && now > this.beepAt) {
      this.tone('warn');
      this.beepAt = now + clamp(near / 3, 120, 700);
    }
  }

  finish() {
    if (this.state === 'over') return;
    this.records.tell();
    this.release();
    this.stopEngine();
    this.state = 'over';
    this.introEl.classList.add('hidden');
    this.annEl.replaceChildren();
    this.dropView();
  }

  // The camera, the pointer and the panels of a pilot go.
  dropView() {
    this.r.cameraOverride = null;
    this.setNear(this.camNear);
    this.r.camera.fov = this.camFov;
    this.r.camera.updateProjectionMatrix();
    this.deploy.classList.add('hidden');
    this.card.classList.add('hidden');
    this.resume.classList.add('hidden');
    document.body.classList.remove('ss-fly');
    this.unlockPointer();
  }

  camera(dt) {
    const u = this.me,
      cam = this.r.camera;
    if (!u || u.dead) return;
    const S = sizeOf(u);
    const shake = this.cam.shake * this.liking.shake;
    this.cam.shake = Math.max(0, this.cam.shake - dt * 2.2);
    let fov,
      lensPace,
      ofView = 1; // how much of the lens is that of the view from behind the craft
    if (this.kind === 'fighter') {
      _q.copy(this.qShow);
      const T = this.target && !this.target.dead ? this.target : null,
        focus = !!T && (this.keys.has('KeyF') || this.pad.focus);
      this.focusK += ((focus ? 1 : 0) - this.focusK) * Math.min(1, dt * TARGETING.focus);
      if (T && this.focusK > 0.01) {
        // Focus: the camera turns to look from behind the craft toward the target, keeping the craft in frame.
        _v.set(T.x - u.x, T.y - u.y, (T.z || 0) - u.z).normalize();
        _u.copy(Z).applyQuaternion(this.qShow);
        _l.crossVectors(_u, _v);
        if (_l.lengthSq() < 1e-6) _l.set(0, 1, 0);
        _l.normalize();
        _u.crossVectors(_v, _l).normalize();
        _m.makeBasis(_v, _l, _u);
        _q2.setFromRotationMatrix(_m);
        _q.slerp(_q2, this.focusK);
      }
      if (this.cam.lookYaw || this.cam.lookPitch) {
        _q2.setFromAxisAngle(Z, this.cam.lookYaw);
        _q.multiply(_q2);
        _q2.setFromAxisAngle(Y, -this.cam.lookPitch);
        _q.multiply(_q2);
      }
      const behind = this.keys.has('Look_Behind');
      if (behind) _q.multiply(_q2.setFromAxisAngle(Z, Math.PI));
      const turnsRound = behind !== this.cam.behind;
      if (turnsRound) {
        this.cam.behind = behind;
        this.cam.ready = false;
      }
      const chase = this.controlRules.chase.of(u),
        looksAway = this.cam.lookYaw || this.cam.lookPitch || this.focusK > 0.01;
      if (!this.cam.ready) {
        this.cam.q.copy(_q);
        if (turnsRound) this.chase.was.copy(_q);
        else this.chase.reset(_q);
        this.cam.ready = true;
      } else if (chase?.Follow !== undefined)
        // (by the time the craft was turned for, or it would shake in a turn when frames and steps do not fall together)
        this.chase.follow(this.cam.q, _q, looksAway ? dt : (this.turnedFor ?? dt), chase, {
          speed: u.speed,
          isBoosting: this.boosting,
          isDrifting: this.drifting
        });
      else {
        this.cam.q.slerp(_q, 1 - Math.exp(-dt * (this.drifting ? 5 : 9)));
        this.chase.was.copy(_q);
      }
      this.pull += (Math.max(this.surge, this.drifting ? 0.5 : 0) - this.pull) * Math.min(1, dt * 3);
      const asked = this.boosting ? 1 : this.drifting ? 0.5 : 0,
        far = chase ? this.chase.distanceFor(u, chase, S * 4.3) : S * 4.3,
        back = chase?.Distance_Boost === undefined ? 0.28 * this.pull : this.chase.boostedBy(asked * (1 - this.cruising), dt, chase),
        D = far * this.cam.dist * (1 + back),
        Hh = chase?.Height === undefined ? S * 1.15 * Math.sqrt(this.cam.dist) : D * chase.Height;
      _f.copy(X).applyQuaternion(this.cam.q);
      _u.copy(Z).applyQuaternion(this.cam.q);
      cam.position.set(u.x, u.y, u.z).addScaledVector(_f, -D).addScaledVector(_u, Hh);
      if (shake > 0.01) {
        const k = shake * S * 0.12;
        cam.position.x += (Math.random() - 0.5) * k;
        cam.position.y += (Math.random() - 0.5) * k;
        cam.position.z += (Math.random() - 0.5) * k;
      }
      // (it rests while the craft cannot turn, and while the pilot looks elsewhere)
      const steers = !chase || this.lift || this.cam.lookYaw || this.cam.lookPitch || this.isHeld ? 0 : 1 - this.focusK,
        yaw = this.ctl.yaw * steers;
      if (chase) this.chase.slide(cam.position, _q, D, dt, chase, { yaw, pitch: this.ctl.pitch * steers }, behind);
      this.bayFlight.constrainCamera(u, cam.position);
      cam.up.copy(_u);
      _v.set(u.x, u.y, u.z).addScaledVector(_f, S * 18).addScaledVector(_u, Hh * 0.62);
      if (chase?.Look_Ahead) _v.copy(X).applyQuaternion(_q).multiplyScalar(chase.Look_Ahead).add(u);
      cam.lookAt(_v);
      if (chase) cam.rotateZ(this.chase.leanInto(yaw, dt, chase, behind));
      const top = u.maxSpeed || 1;
      const inCockpit = 68 + this.pull * 12 + clamp(u.speed / top, 0, 1.8) * 3;
      fov = chase
        ? this.chase.lensFor({ speed: u.speed, top, boost: asked, cruise: this.cruising, isInBay: !!this.lift?.H.ship }, dt, chase, {
            rest: 68,
            speed: clamp(u.speed / top, 0, 1.8) * 3,
            boost: this.pull * 12
          })
        : inCockpit;
      lensPace = chase?.Lens_Pace;
      const L = this.lift;
      if (L?.H.ship) {
        L.H.camera(cam, u, L, LAUNCH.lift);
        ofView = 0;
      } else if (L && L.cam0 && L.t < LAUNCH.blend) {
        const k = L.t / LAUNCH.blend,
          e = k * k * (3 - 2 * k);
        _fq.copy(cam.quaternion);
        cam.position.lerpVectors(L.cam0.p, cam.position, e);
        cam.quaternion.slerpQuaternions(L.cam0.q, _fq, e);
      } else {
        if (this.cockpit) {
          const inside = this.cockpit.place(cam, dt, S);
          fov += (inCockpit - fov - 4) * inside;
          ofView -= inside;
        }
        const lens = this.views?.place(cam, dt, S, shake);
        if (lens) {
          fov = lens;
          ofView = 0;
        }
      }
    } else {
      const D = S * 2.2 * this.cam.dist + 60,
        Hh = Math.max(u.height || 0, S * 0.25);
      const cy = Math.cos(this.cam.yaw),
        sy = Math.sin(this.cam.yaw),
        cp = Math.cos(this.cam.pitch),
        sp = Math.sin(this.cam.pitch);
      _f.set(cy * cp, sy * cp, -sp);
      const tgt = this.cam.pos;
      if (!this.cam.ready) {
        tgt.set(u.x, u.y, u.z + Hh);
        this.cam.ready = true;
      } else tgt.lerp(_v.set(u.x, u.y, u.z + Hh), 1 - Math.exp(-dt * 8));
      cam.position.copy(tgt).addScaledVector(_f, -D);
      if (shake > 0.01) {
        const k = shake * S * 0.04;
        cam.position.x += (Math.random() - 0.5) * k;
        cam.position.y += (Math.random() - 0.5) * k;
      }
      cam.up.set(0, 0, 1);
      _v.copy(tgt).addScaledVector(_f, D * 0.6);
      cam.lookAt(_v);
      fov = 62;
    }
    const usualShare = Math.min(1, dt * 4),
      share = lensPace ? usualShare + (1 - Math.exp(-lensPace * dt) - usualShare) * ofView : usualShare;
    this.cam.fov += (fov - this.cam.fov) * share;
    if (Math.abs(cam.fov - this.cam.fov) > 0.01) {
      cam.fov = this.cam.fov;
      cam.updateProjectionMatrix();
    }
  }

  deadCamera(dt) {
    const cam = this.r.camera,
      p = this.deathPos;
    if (!p) return;
    const t = (performance.now() - this.deathAt) / 1000;
    const a = t * 0.35;
    _v.set(Math.cos(a) * 160 + p.x, Math.sin(a) * 160 + p.y, p.z + 60 + t * 12);
    cam.position.lerp(_v, 1 - Math.exp(-dt * 2));
    cam.up.set(0, 0, 1);
    cam.lookAt(p);
  }

  // The HUD panels are laid out for a 1280 by 720 screen and scale with it, as the land HUD does; marks that sit
  // on things in the world (brackets, pips, hit marks, the reticle) keep their size.
  uiScale(W, H) {
    return clamp(Math.min(W / 1280, H / 720), 0.55, 1.5);
  }

  scaled(g, W, H, draw) {
    const k = this.uiScale(W, H);
    g.save();
    g.scale(k, k);
    draw(W / k, H / k);
    g.restore();
  }

  overlay(g) {
    if (this.flightHud) this.showCard();
    this.flightHud?.showMap();
    // (a land battle's rider passing through in a drop ship, see orbitride.js: its own screen, nothing drawn over it)
    if (this.passenger) return true;
    if (this.scenes.draw(g, this.r.width, this.r.height)) return true;
    if (this.state === 'intro') {
      if (this.introAt && this.flightHud?.drawsScenes) this.flightHud.drawScene(g, this.r.width, this.r.height);
      return !!this.introAt;
    }
    if (this.state === 'foot') {
      this.drawCrewNames(g);
      this.scaled(g, this.r.width, this.r.height, (w, h) => this.drawFoot(g, w, h));
      return true;
    }
    if (this.state === 'gun') {
      this.drawGun(g, this.r.width, this.r.height);
      this.scaled(g, this.r.width, this.r.height, w => this.ov.drawPull(g, w));
      return true;
    }
    // (a deploy screen of a mod's own shows the battle behind it, without the marks of a strategy game)
    if (this.state === 'deploy' && this.deployScreen?.runs) return true;
    if (this.state !== 'fly' && this.state !== 'dead') return false;
    const W = this.r.width,
      H = this.r.height;
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (this.state === 'dead') {
      this.drawPain(g, W, H);
      this.scaled(g, W, H, (w, h) => {
        label(g, ownText('Shot down'), w / 2, h * 0.42, { size: 28, color: COL.foeHot, align: 'center', spacing: 0.2 });
        if (this.killer) label(g, this.killer, w / 2, h * 0.42 + 34, { size: 13, color: COL.dim, align: 'center', spacing: 0.16 });
        this.drawFeed(g, w, h);
      });
      g.restore();
      return true;
    }
    const u = this.me;
    if (!u || u.dead) {
      g.restore();
      return true;
    }
    // (flat on the glass of a VR headset the dust would hang far ahead)
    if (!this.r.headset) this.drawDust(g, W, H);
    const own = part => !this.flightHud?.replaces(part);
    if (own('Marks')) this.drawMarkers(g, W, H);
    else this.followLead(W, H);
    if (this.kind === 'fighter') this.drawFighterHud(g, W, H, own);
    else {
      this.scaled(g, W, H, (w, h) => this.drawShipHud(g, w, h));
      this.drawHitMarks(g, W / 2, H / 2);
    }
    if (own('Hurt')) {
      this.drawHurtArcs(g, W, H);
      this.drawKillMarks(g, W, H);
      this.drawPain(g, W, H);
    }
    // (a cockpit has instruments of its own for most of these)
    const inside = !!this.cockpit?.isInside;
    this.scaled(g, W, H, (w, h) => {
      if (own('Warnings')) this.drawBounds(g, w, h);
      this.drawDock(g, w, h);
      if (inside) this.drawCockpitLine(g, w, h, own);
      else {
        if (own('Target')) this.drawTargetPanel(g, w, h);
        if (own('Radar')) this.drawRadar(g, w, h);
        if (own('Status')) this.drawStatus(g, w, h);
        if (own('Weapon')) this.drawWeapons(g, w, h);
        if (own('Power')) this.drawPower(g, w, h);
        if (own('Abilities')) this.drawAbilities(g, w, h);
      }
      if (own('Results')) this.drawPopups(g, w, h);
      this.drawFeed(g, w, h, 1, own);
      if (own('Warnings')) this.drawWarnings(g, w, h);
      if (own('Reinforcements')) this.drawTickets(g);
      this.ov.drawPull(g, w);
    });
    g.restore();
    if (this.flightHud?.isShown) this.flightHud.draw(g, W, H);
    return true;
  }

  drawDust(g, W, H) {
    const u = this.me,
      cam = this.r.camera,
      S = sizeOf(u),
      R = clamp(S * 22, 300, 6000),
      dust = this.dust;
    const cp = cam.position;
    while (dust.length < 140) dust.push(new THREE.Vector3(cp.x + (Math.random() - 0.5) * 2 * R, cp.y + (Math.random() - 0.5) * 2 * R, cp.z + (Math.random() - 0.5) * 2 * R));
    const v = this.kind === 'fighter' ? this.vel : _v2.set(Math.cos(u.heading) * this.sv, Math.sin(u.heading) * this.sv, 0);
    const sp = v.length();
    if (sp < 2) return;
    const tail = clamp(0.05 + (this.boosting ? 0.05 : 0), 0.03, 0.12);
    g.lineWidth = 1;
    for (const p of dust) {
      const dx = p.x - cp.x,
        dy = p.y - cp.y,
        dz = p.z - cp.z;
      if (Math.abs(dx) > R || Math.abs(dy) > R || Math.abs(dz) > R) {
        p.set(cp.x - Math.sign(dx) * R * 0.98 + (Math.random() - 0.5) * 0.04 * R, cp.y + (Math.random() - 0.5) * 2 * R, cp.z + (Math.random() - 0.5) * 2 * R);
        if (Math.random() < 0.5) p.set(cp.x + (Math.random() - 0.5) * 2 * R, cp.y - Math.sign(dy) * R * 0.98, cp.z + (Math.random() - 0.5) * 2 * R);
        continue;
      }
      if (this.cockpit?.covers(p.x, p.y, p.z)) continue;
      this.r.project(p.x, p.y, p.z, _s);
      if (_s.behind) continue;
      this.r.project(p.x - v.x * tail, p.y - v.y * tail, p.z - v.z * tail, _s2);
      if (_s2.behind) continue;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / R;
      g.strokeStyle = `rgba(200,225,255,${(0.42 * (1 - d) * clamp(sp / 150, 0.2, 1)).toFixed(3)})`;
      g.beginPath();
      g.moveTo(_s.x, _s.y);
      g.lineTo(_s2.x, _s2.y);
      g.stroke();
    }
  }

  screenBox(o, d, min, max) {
    const B = (this._box ||= { x: 0, y: 0, rx: 0, ry: 0 }),
      box = o.model && o.model.box,
      M = o.obj && o.obj.matrix;
    if (box && M && isFinite(box.min.x) && isFinite(box.max.x)) {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity,
        ok = true;
      for (let i = 0; i < 8 && ok; i++) {
        _v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(M);
        this.r.project(_v.x, _v.y, _v.z, _s2);
        if (_s2.behind) ok = false;
        else {
          if (_s2.x < x0) x0 = _s2.x;
          if (_s2.x > x1) x1 = _s2.x;
          if (_s2.y < y0) y0 = _s2.y;
          if (_s2.y > y1) y1 = _s2.y;
        }
      }
      if (ok) {
        B.x = (x0 + x1) / 2;
        B.y = (y0 + y1) / 2;
        B.rx = clamp((x1 - x0) / 2 + 4, min, max);
        B.ry = clamp((y1 - y0) / 2 + 4, min, max);
        return B;
      }
    }
    this.r.project(o.x, o.y, o.z || 0, _s2);
    B.x = _s2.x;
    B.y = _s2.y;
    B.rx = B.ry = clamp(this.screenRadius(o, d) * 0.7, min, max);
    return B;
  }

  corners(g, B) {
    const kx = Math.min(B.rx * 0.35, 18),
      ky = Math.min(B.ry * 0.35, 18);
    g.beginPath();
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1]
    ]) {
      g.moveTo(B.x + sx * B.rx, B.y + sy * (B.ry - ky));
      g.lineTo(B.x + sx * B.rx, B.y + sy * B.ry);
      g.lineTo(B.x + sx * (B.rx - kx), B.y + sy * B.ry);
    }
    g.stroke();
  }

  screenRadius(o, d) {
    const H = this.r.height;
    return (sizeOf(o) / Math.max(1, d)) * (H / 2) / Math.tan((this.r.camera.fov * DEG) / 2);
  }

  drawDock(g, W, H) {
    const u = this.me;
    if (!u || this.kind !== 'fighter') return;
    const L = this.lift;
    let text = '';
    let key = '';
    if (L && L.mode === 'land') text = ownText('Landing');
    else if (L?.H.ship) text = ownText('Lifting off');
    else if (!L && this.bayFlight.carrier) {
      if (this.landPad(u)) {
        key = this.useKey();
        text = ownText('Land on a pad');
      } else if (this.capitalPad(u)) text = ownText('Slow down to land');
    } else if (!L) {
      const Hg = this.director.hangarOf(this.game.human.team);
      if (Hg && Hg.inside(u.x, u.y, u.z, Hg.F * 2)) {
        if (this.landPad(u)) {
          key = this.useKey();
          text = ownText('Land on a pad');
        } else text = u.speed > u.maxSpeed * DOCK.speed ? ownText('Slow down to land') : ownText('No free pad');
      }
    }
    if (!text) return;
    g.save();
    if (key) keyTip(g, key, text, W / 2, H * 0.68, { size: 13 });
    else label(g, text, W / 2, H * 0.68, { size: 13, color: COL.text, align: 'center' });
    g.restore();
  }

  // The key or button that boards, lands and uses what is in front.
  useKey() {
    return this.pad.active ? padKey(this.padLayoutId(), BTN.A) : 'E';
  }

  footKeys() {
    return this.pad.active ? padText('foot', 'L3 to run  ·  Menu for the ship list') : ownText('Shift to run  ·  Enter for the ship list');
  }

  drawFoot(g, W, H) {
    const F = this.foot;
    if (!F) return;
    g.save();
    g.save();
    g.translate(W / 2, H / 2);
    pilotReticle(g, F, H, this.r.camera.fov);
    g.restore();
    const boarding = F.boarding;
    const prompt = boarding?.prompt(F);
    if (prompt) keyTip(g, this.useKey(), prompt, W / 2, H * 0.66, { size: 13 });
    if (boarding?.inside) this.drawBoarding(g, W, H, F, boarding);
    else if (!prompt && F.near >= 0) {
      const sl = F.H.slots[F.near],
        t = sl.type;
      keyTip(g, this.useKey(), t ? ownText('Board {name}', { name: db.t(t.str('Text_ID')) || t.name }) : ownText('Board craft'), W / 2, H * 0.64, { size: 13 });
    } else if (F.H.ship) {
      if (!prompt)
        label(g, `${ownText('Return to your fighter')}  ·  ${this.footKeys()}`, W / 2, H - 34, { size: 10, align: 'center' });
    } else
      label(g, `${ownText('Walk to a fighter or bomber')}  ·  ${this.footKeys()}`, W / 2, H - 34, {
        size: 10,
        align: 'center'
      });
    if (boarding?.open && !boarding.inside && !prompt) {
      const point = boarding.door.getWorldPosition(_v);
      point.addScaledVector(F.H.up, 1.94 * F.P);
      this.r.project(point.x, point.y, point.z, _s);
      const visible = !_s.behind && _s.x > 0 && _s.x < this.r.width && _s.y > 0 && _s.y < this.r.height;
      const offset = boarding.door.position;
      const left = Math.cos(F.yaw) * (offset.y - F.y) - Math.sin(F.yaw) * (offset.x - F.x) > 0;
      label(
        g,
        visible ? ownText('Ship access') : left ? ownText('‹ Ship access') : ownText('Ship access ›'),
        visible ? (_s.x * W) / this.r.width : left ? 90 : W - 90,
        visible ? (_s.y * H) / this.r.height : H / 2,
        { size: 12, color: COL.own, align: 'center' }
      );
    }
    this.drawFeed(g, W, H);
    this.drawTickets(g);
    g.restore();
  }

  drawBoarding(g, W, H, foot, boarding) {
    const record = boarding.record;
    if (boarding.hurt > 0) {
      g.strokeStyle = COL.foe;
      g.lineWidth = boarding.hurt * 32;
      g.strokeRect(0, 0, W, H);
    }
    if (boarding.hit > 0) {
      g.strokeStyle = COL.text;
      g.lineWidth = 2;
      for (const x of [-1, 1])
        for (const y of [-1, 1]) {
          g.beginPath();
          g.moveTo(W / 2 + x * 6, H / 2 + y * 6);
          g.lineTo(W / 2 + x * 11, H / 2 + y * 11);
          g.stroke();
        }
    }
    const left = 32,
      top = H - 156;
    g.fillStyle = 'rgba(5,13,22,.86)';
    g.fillRect(left - 12, top - 19, 240, 154);
    label(g, boarding.label(boarding.hostile ? 'Boarding_Attack' : 'Boarding_Defend'), left, top, { size: 13, color: COL.text });
    record.targets.forEach((target, index) => {
      const done = disabled(target)||target.health===0;
      label(g, index + 1 + '   ' + target.name + (done ? ownText('  ·  Offline') : '  '+Math.ceil(100*target.health/target.strength)+'%'), left, top + 25 + index * 20, {
        size: 11,
        color: done ? COL.own : COL.text
      });
    });
    label(g, ownText('Health   ') + Math.ceil(boarding.health), left, top + 95, { size: 11, color: COL.text });
    meter(g, left, top + 110, 205, 5, boarding.health / 100, boarding.health > 30 ? COL.own : COL.foe);
    const middle = W - 124,
      scale = 8;
    g.fillStyle = 'rgba(5,13,22,.86)';
    g.fillRect(middle - 96, top - 50, 192, 192);
    for (const [x, y] of boarding.plan.cells) {
      g.fillStyle = '#384955';
      g.fillRect(middle - (y + 2) * scale, top + 110 - (x + 2) * scale, 4 * scale, 4 * scale);
    }
    boarding.plan.terminals.forEach((terminal, index) => {
      label(g, String(index + 1), middle - terminal.y * scale, top + 110 - terminal.x * scale, {
        size: 14,
        align: 'center',
        color: disabled(record.targets[index]) ? COL.own : '#ffba57'
      });
    });
    label(g, ownText('Hangar'), middle, top + 130, { size: 10, align: 'center', color: COL.own });
    g.save();
    g.translate(middle - foot.y * scale, top + 110 - foot.x * scale);
    g.rotate(-foot.yaw);
    g.beginPath();
    g.moveTo(0, -7);
    g.lineTo(-5, 5);
    g.lineTo(5, 5);
    g.closePath();
    g.fillStyle = COL.text;
    g.fill();
    g.restore();
    const grenadeKey = this.pad.active ? padKey('foot', BTN.LB) : keyName(keysOf('SHOOTER_GRENADE')[0]);
    const viewKey = this.pad.active ? padKey('foot', BTN.Y) : keyName(keysOf('DIRECT_VIEW')[0]);
    label(
      g,
      `${grenadeKey}  ${foot.preparing ? ownText('Release to throw') : ownText('Detonators')}  ×${boarding.ammunition}    ${viewKey}  View`,
      W / 2,
      H - 34,
      { size: 11, align: 'center', color: COL.text }
    );
    if (boarding.messageTime > 0 || (boarding.hostile && record.targets.every(disabled))) {
      label(g, boarding.messageTime > 0 ? boarding.message : boarding.label('Boarding_Done'), W / 2, H * 0.78, {
        align: 'center',
        color: COL.own
      });
    }
  }

  drawHitMarks(g, x, y) {
    const now = performance.now();
    for (const m of this.marks) {
      const life = m.kill ? 650 : 360,
        t = (now - m.at) / life;
      if (t > 1 || t < 0) continue;
      const pop = t < 0.15 ? 1 + (0.15 - t) * 2.4 : 1,
        a = (14 + t * 4) * pop,
        b = a + (m.kill ? 15 : m.big ? 12 : 9) * pop;
      g.globalAlpha = t < 0.6 ? 1 : (1 - t) / 0.4;
      for (const pass of [0, 1]) {
        g.strokeStyle = pass ? (m.kill ? COL.foe : m.shield ? COL.shield : '#ffffff') : 'rgba(0,0,0,0.65)';
        g.lineWidth = (m.kill ? 3.4 : m.big ? 3 : 2.4) + (pass ? 0 : 2.4);
        g.beginPath();
        for (const [dx, dy] of [
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1]
        ]) {
          g.moveTo(x + dx * a * 0.7071, y + dy * a * 0.7071);
          g.lineTo(x + dx * b * 0.7071, y + dy * b * 0.7071);
        }
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }

  colorOf(p) {
    let c = this.pcol.get(p);
    if (!c) this.pcol.set(p, (c = p.color && p.color.getHexString ? '#' + p.color.getHexString() : COL.foe));
    return c;
  }

  // In a multiplayer hangar: the other players walking it carry their names over their heads.
  drawCrewNames(g) {
    const crew = this.foot?.boarding ? this.net?.boarding.crew : this.net?.crew;
    if (!crew) return;
    for (const C of crew.walkers.values()) {
      if (!C.name || !C.walker.holder.visible || C.H.gone) continue;
      if (this.foot?.boarding) {
        const party = this.foot.boarding;
        if (C.H !== (party.inside ? party.frame : party.deck)) continue;
        if (party.inside && !canSee(party.plan, this.foot, C)) continue;
      }
      const top = C.H.toWorld(C.x, C.y, C.H.F * FOOT.tall * 1.2, _fa);
      this.r.project(top.x, top.y, top.z, _s);
      if (_s.behind) continue;
      label(g, C.name, _s.x, _s.y, { size: 11, color: C.team === this.game.human.team ? COL.ally : COL.foe, align: 'center', spacing: 0.08 });
    }
  }

  drawMarkers(g, W, H, opacity = 1) {
    const u = this.me,
      w = this.world,
      team = u.player.team,
      reach = this.kind === 'fighter' ? 7000 : 12000;
    g.lineWidth = 1.5;
    for (const o of w.units) {
      if (o.dead || o === u || o.hyper || o.player.id < 0 || o.isPad || !o.targetableUnit || isDecor(o)) continue;
      if (o.player.team !== team && (o.cloaked || isInWeather(u, o))) continue;
      const dx = o.x - u.x,
        dy = o.y - u.y,
        dz = (o.z || 0) - u.z,
        d = Math.hypot(dx, dy, dz);
      if (o === this.target) continue;
      const fighter = o.isFighter;
      if (d > (fighter ? reach * 0.55 : reach)) continue;
      this.r.project(o.x, o.y, o.z || 0, _s);
      if (_s.behind || _s.x < -20 || _s.y < -20 || _s.x > W + 20 || _s.y > H + 20) continue;
      if (this.cockpit?.coversWithScreen(o.x, o.y, o.z || 0)) continue;
      const foe = o.player.team !== team;
      const a = clamp(1.2 - d / (fighter ? reach * 0.55 : reach), 0.35, 1);
      g.globalAlpha = a * opacity;
      const r = fighter ? 4 : o.isMobile ? 6 : 7,
        col = this.colorOf(o.player);
      g.fillStyle = col;
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.lineWidth = 1.5;
      g.beginPath();
      if (foe) {
        g.moveTo(_s.x, _s.y + r);
        g.lineTo(_s.x + r, _s.y - r * 0.6);
        g.lineTo(_s.x - r, _s.y - r * 0.6);
      } else {
        g.moveTo(_s.x, _s.y - r);
        g.lineTo(_s.x + r, _s.y);
        g.lineTo(_s.x, _s.y + r);
        g.lineTo(_s.x - r, _s.y);
      }
      g.closePath();
      g.stroke();
      g.fill();
      // a craft another player flies carries their name, at any range the marker shows
      const pilot = this.net ? this.net.pilotName(o) : null;
      if (pilot) {
        g.globalAlpha = Math.max(a, 0.85);
        label(g, pilot, _s.x, _s.y - r - 6, { size: 10, color: foe ? COL.foe : COL.ally, align: 'center', spacing: 0.08 });
        g.globalAlpha = a;
      } else if (!fighter && d < reach * 0.35) label(g, o.name, _s.x, _s.y - r - 6, { size: 9, color: col, align: 'center', spacing: 0.1 });
      if (!pilot && foe && o.isFighter && o.fstate && o.fstate.skill === 2) {
        g.globalAlpha = Math.max(a, 0.8);
        label(g, ownText('Ace'), _s.x, _s.y - r - 6, { size: 8, color: COL.warn, align: 'center', spacing: 0.12 });
        g.globalAlpha = a;
      }
      if (foe && o.squad && o.squad.target === this.ent) {
        g.fillStyle = COL.foe;
        g.beginPath();
        g.arc(_s.x, _s.y - r - 5, 2.2, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    for (const p of w.projectiles) {
      if (!p.homing || p.target !== u || p.dead) continue;
      this.r.project(p.x, p.y, p.z, _s);
      if (_s.behind) continue;
      g.strokeStyle = COL.warn;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(_s.x, _s.y, 9, 0, Math.PI * 2);
      g.stroke();
    }
    this.drawTargetBracket(g, W, H);
  }

  drawTargetBracket(g, W, H) {
    const u = this.me,
      T = this.target;
    if (!T || T.dead) return;
    const d = Math.hypot(T.x - u.x, T.y - u.y, (T.z || 0) - u.z);
    this.r.project(T.x, T.y, T.z || 0, _s);
    const on = !_s.behind && _s.x > 0 && _s.y > 0 && _s.x < W && _s.y < H;
    const foe = T.player.team !== u.player.team;
    const col = foe ? COL.foe : COL.ally;
    if (!on) {
      let x = _s.x - W / 2,
        y = _s.y - H / 2;
      if (_s.behind) {
        x = -x;
        y = -y;
      }
      const a = Math.atan2(y, x),
        R = Math.min(W, H) * 0.36;
      const px = W / 2 + Math.cos(a) * R,
        py = H / 2 + Math.sin(a) * R;
      g.save();
      g.translate(px, py);
      g.rotate(a);
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(14, 0);
      g.lineTo(-6, -9);
      g.lineTo(-2, 0);
      g.lineTo(-6, 9);
      g.closePath();
      g.fill();
      g.restore();
      label(g, `${Math.round(d)} m`, px, py + 24, { size: 10, color: col, align: 'center', spacing: 0.08 });
      return;
    }
    const B = this.screenBox(T, d, 14, Math.max(W, H)),
      r = Math.max(B.rx, B.ry);
    _s.x = B.x;
    _s.y = B.y;
    const hf = this.hitFlash,
      fl = hf ? 1 - (performance.now() - hf.at) / TARGETING.flash : 0;
    g.strokeStyle = col;
    g.lineWidth = 2;
    this.corners(g, B);
    if (fl > 0) {
      g.globalAlpha = fl;
      g.strokeStyle = hf.shield ? COL.shield : '#ffffff';
      g.lineWidth = 3;
      const grow = 3 * (1 - fl);
      this.corners(g, { x: B.x, y: B.y, rx: B.rx + grow, ry: B.ry + grow });
      g.globalAlpha = 1;
    }
    if (this.kind === 'fighter' && this.locked) {
      g.strokeStyle = COL.warn;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(_s.x, _s.y, r + 6, 0, Math.PI * 2);
      g.stroke();
    } else if (this.kind === 'fighter' && this.lockT > 0) {
      g.strokeStyle = COL.warn;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(_s.x, _s.y, r + 6, -Math.PI / 2, -Math.PI / 2 + (this.lockT / LOCK.time) * Math.PI * 2);
      g.stroke();
    }
    label(g, `${Math.round(d)} m`, B.x + B.rx + 6, B.y + B.ry, { size: 10, color: col, spacing: 0.08 });
    const sx = _s.x,
      sy = _s.y;
    if (T.hardpoints.length && (this.kind === 'ship' || this.sub >= 0 || d < 3000)) {
      T.hardpoints.forEach((hp, i) => {
        if (!hp.destroyable || !hp.targetable) return;
        hp.worldPos(_hp);
        this.r.project(_hp.x, _hp.y, _hp.z, _s2);
        if (_s2.behind) return;
        const f = hp.alive ? clamp(hp.health / hp.maxHealth, 0, 1) : 0;
        g.globalAlpha = hp.alive ? 0.9 : 0.35;
        g.strokeStyle = !hp.alive ? '#777' : f > 0.5 ? COL.warn : COL.foe;
        g.lineWidth = i === this.sub ? 2.2 : 1.2;
        const s = i === this.sub ? 7 : 4;
        g.strokeRect(_s2.x - s, _s2.y - s, s * 2, s * 2);
        if (i === this.sub) {
          g.beginPath();
          g.moveTo(_s2.x - 12, _s2.y);
          g.lineTo(_s2.x - 8, _s2.y);
          g.moveTo(_s2.x + 8, _s2.y);
          g.lineTo(_s2.x + 12, _s2.y);
          g.moveTo(_s2.x, _s2.y - 12);
          g.lineTo(_s2.x, _s2.y - 8);
          g.moveTo(_s2.x, _s2.y + 8);
          g.lineTo(_s2.x, _s2.y + 12);
          g.stroke();
        }
      });
      g.globalAlpha = 1;
    }
    if (this.kind === 'fighter' && this.armedGuns.length) {
      const pp = this.placeLead(T);
      if (pp.ok) {
        _s2.x = pp.x;
        _s2.y = pp.y;
        const close = pp.close,
          inRange = d <= this.armedGuns[0].range;
        this.onTarget = close && inRange;
        g.strokeStyle = close ? (inRange ? '#ffffff' : COL.own) : col;
        g.lineWidth = close ? 2.4 : 1.6;
        if (close && inRange) {
          g.fillStyle = 'rgba(255,255,255,0.85)';
          g.beginPath();
          g.arc(_s2.x, _s2.y, 4.5, 0, Math.PI * 2);
          g.fill();
        }
        g.beginPath();
        g.arc(_s2.x, _s2.y, 7, 0, Math.PI * 2);
        g.moveTo(_s2.x - 12, _s2.y);
        g.lineTo(_s2.x - 4, _s2.y);
        g.moveTo(_s2.x + 4, _s2.y);
        g.lineTo(_s2.x + 12, _s2.y);
        g.stroke();
        g.globalAlpha = 0.35;
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(_s2.x, _s2.y);
        g.stroke();
        g.globalAlpha = 1;
      }
    }
  }

  // Where the guns have to aim to meet the target, on the screen: the mark for it, and what the aiming help goes by.
  placeLead(T) {
    const gun = this.armedGuns[0],
      M = this.muzzleOf(this.me, gun, _v, false),
      P = intercept(M.x, M.y, M.z, T, gun.speed, _v, T === this.tTrack.u ? this.tVel : null);
    this.r.project(P.x, P.y, P.z, _s2);
    const pp = this.pip,
      A = this.aimScreen,
      tn = performance.now(),
      kk = pp.ok ? 1 - Math.exp(-((tn - pp.at) / 1000) * 12) : 1;
    pp.at = tn;
    pp.ok = !_s2.behind;
    if (!pp.ok) return pp;
    pp.x += (_s2.x - pp.x) * kk;
    pp.y += (_s2.y - pp.y) * kk;
    pp.close = !!A && Math.hypot(A.x - pp.x, A.y - pp.y) < TARGETING.on;
    return pp;
  }

  // The same while a mod's HUD draws the marks.
  followLead(W, H) {
    const T = this.target;
    if (!T || T.dead || !this.armedGuns.length) return;
    this.r.project(T.x, T.y, T.z || 0, _s);
    if (!_s.behind && _s.x > 0 && _s.y > 0 && _s.x < W && _s.y < H) this.placeLead(T);
  }

  drawFighterHud(g, W, H, own = () => true) {
    const u = this.me,
      cx = W / 2,
      cy = H / 2;
    _f.copy(X).applyQuaternion(this.qShow);
    const lead = this.armedGuns[0],
      D = lead ? this.aimDistance(lead) : 800;
    this.r.project(u.x + _f.x * D, u.y + _f.y * D, u.z + _f.z * D, _s);
    const A = (this.aimScreen ||= { x: cx, y: cy });
    A.isBehind = _s.behind;
    if (!_s.behind) {
      A.x = _s.x;
      A.y = _s.y;
    }
    // (the cockpit's own instruments show these)
    if (own('Gauges') && !this.cockpit?.isInside) this.scaled(g, W, H, (w, h) => this.drawGauges(g, w, h));
    if (!own('Reticle') || (A.isBehind && this.views?.current)) return;
    const ok = this.gunsReady,
      T = this.target && !this.target.dead ? this.target : null,
      inRange = !!T && !!lead && Math.hypot(T.x - u.x, T.y - u.y, (T.z || 0) - u.z) <= lead.range,
      on = inRange && this.onTarget;
    if (on) {
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.beginPath();
      g.arc(A.x, A.y, 11, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = ok ? 'rgba(255,255,255,0.9)' : COL.foeHot;
    g.lineWidth = on ? 2 : 1.5;
    g.beginPath();
    g.arc(A.x, A.y, 11, 0, Math.PI * 2);
    const t0 = inRange ? 14 : 15,
      t1 = inRange ? 28 : 24;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ]) {
      g.moveTo(A.x + dx * t0, A.y + dy * t0);
      g.lineTo(A.x + dx * t1, A.y + dy * t1);
    }
    g.stroke();
    if (inRange) label(g, on ? ownText('On target') : ownText('In range'), A.x, A.y + 44, { size: 9, color: on ? COL.text : COL.dim, align: 'center' });
    this.onTarget = false;
    g.fillStyle = g.strokeStyle;
    g.beginPath();
    g.arc(A.x, A.y, 1.6, 0, Math.PI * 2);
    g.fill();
    const now = performance.now();
    this.drawHitMarks(g, A.x, A.y);
    const sr = Math.min(W, H) * 0.09;
    g.strokeStyle = COL.faint;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, sr, 0, Math.PI * 2);
    g.stroke();
    const px = cx + this.stick.x * sr,
      py = cy + this.stick.y * sr;
    g.strokeStyle = COL.dim;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(px, py);
    g.stroke();
    g.fillStyle = COL.hud;
    g.beginPath();
    g.arc(px, py, 3, 0, Math.PI * 2);
    g.fill();
  }

  drawGauges(g, W, H) {
    const u = this.me,
      cx = W / 2,
      cy = H / 2,
      R = Math.min(W, H) * 0.2;
    const top = u.maxSpeed * u.bonus.speed * u.mods.speed || 1;
    const arc = (a0, a1, r, col, w) => {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.beginPath();
      g.arc(cx, cy, r, a0, a1);
      g.stroke();
    };
    const L0 = Math.PI * 0.82,
      L1 = Math.PI * 1.18;
    arc(L0, L1, R, COL.faint, 3);
    arc(L1 - (L1 - L0) * this.throttle, L1, R, COL.dim, 3);
    const sp = clamp(u.speed / Math.max(top * this.control.Boost_Speed, this.cruiseSpeed), 0, 1);
    arc(L1 - (L1 - L0) * sp, L1, R - 7, this.boosting ? COL.warn : COL.text, 2);
    arc(L0, L1, R - 13, COL.faint, 2);
    arc(L1 - (L1 - L0) * this.boost, L1, R - 13, this.boosting ? COL.warn : 'rgba(255,215,106,0.55)', 2);
    bigNum(g, Math.round(u.speed), cx - R - 14, cy + 6, { size: 18, align: 'right' });
    label(g, this.boosting ? ownText('Boost') : ownText('Speed'), cx - R - 14, cy + 22, { size: 9, align: 'right', color: this.boosting ? COL.warn : COL.dim });
    const R0 = -Math.PI * 0.18,
      R1 = Math.PI * 0.18;
    const sh = u.maxShield > 0 ? clamp(u.shield / u.maxShield, 0, 1) : 0,
      hl = clamp(u.health / u.maxHealth, 0, 1);
    arc(R0, R1, R, COL.faint, 3);
    if (u.maxShield > 0) arc(R1 - (R1 - R0) * sh, R1, R, COL.shield, 3);
    arc(R0, R1, R - 7, COL.faint, 2);
    arc(R1 - (R1 - R0) * hl, R1, R - 7, hl < 0.3 ? COL.hullLow : COL.hull, 2);
    arc(R0, R1, R - 13, COL.faint, 2);
    const charge = this.gunCharge;
    arc(R1 - (R1 - R0) * charge, R1, R - 13, this.gunsReady && charge >= 0.2 ? COL.dim : COL.foeHot, 2);
  }

  drawShipHud(g, W, H) {
    const u = this.me,
      cx = W / 2,
      cy = H / 2;
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(cx - 14, cy);
    g.lineTo(cx - 5, cy);
    g.moveTo(cx + 5, cy);
    g.lineTo(cx + 14, cy);
    g.moveTo(cx, cy - 14);
    g.lineTo(cx, cy - 5);
    g.moveTo(cx, cy + 5);
    g.lineTo(cx, cy + 14);
    g.stroke();
    const O = this.under;
    if (O && !O.dead) {
      const foe = O.player.team !== u.player.team;
      label(g, `${O.name}${O === this.target ? '' : foe ? ownText('  ·  click to target') : ''}`, cx, cy + 32, { size: 11, color: foe ? COL.foe : COL.ally, align: 'center' });
    }
    // Bottom centre between the status panel and the weapons column; off-centre only when the screen is too
    // narrow to keep it in the middle.
    const w = this.world,
      R = Math.min(W, H) * 0.12,
      left = 28 + 290 + 12,
      right = W - 2 * R - 56 - 18 - 270 - 12,
      fits = Math.min(520, W * 0.4) + 80 <= 2 * Math.min(cx - left, right - cx),
      mid = fits ? cx : (left + right) / 2,
      bw = fits ? Math.min(520, W * 0.4) : Math.max(300, right - left - 60),
      bh = 74,
      bx = mid - bw / 2,
      by = H - 28 - bh;
    glass(g, bx - 40, by, bw + 80, bh, 'center');
    const n = STEPS.length;
    label(g, ownText('Throttle'), mid, by + 18, { size: 9, align: 'center' });
    for (let i = 0; i < n; i++) {
      const x = bx + (bw / n) * (i + 0.5),
        on = i === this.step;
      label(g, ownText(STEP_NAMES[i]), x, by + 38, { size: on ? 12 : 9, color: on ? COL.text : COL.dim, align: 'center', spacing: 0.1 });
      if (on) {
        g.fillStyle = COL.text;
        g.fillRect(x - 16, by + 44, 32, 2);
      }
    }
    const vl = this.volleyAt + this.control.Volley_Delay - w.time,
      hdg = Math.round((((90 - u.heading / DEG) % 360) + 360) % 360),
      bits = [
        [ownText('Spd {sv}', { sv: Math.round(this.sv) }), COL.dim],
        [ownText('Hdg {hdg}°', { hdg: String(hdg).padStart(3, '0') }), COL.dim],
        [this.helm ? ownText('Helm: guns to bear') : ownText('Helm: manual'), this.helm ? COL.own : COL.dim],
        [vl > 0 ? ownText('Volley {vl}s', { vl: Math.ceil(vl) }) : ownText('Volley ready'), vl > 0 ? COL.dim : COL.own]
      ];
    if (this.fleet.size) bits.push([this.fleetKind === 'attack' ? ownText('Fleet {size} · engaging {fleetUntil}s', { size: this.fleet.size, fleetUntil: Math.ceil(this.fleetUntil - w.time) }) : ownText('Fleet {size} · escorting {fleetUntil}s', { size: this.fleet.size, fleetUntil: Math.ceil(this.fleetUntil - w.time) }), COL.ally]);
    g.font = `600 9px ${FONT}`;
    g.letterSpacing = '1.4px';
    const widths = bits.map(([t]) => g.measureText(t.toUpperCase()).width);
    g.letterSpacing = '0px';
    const gapX = Math.min(22, Math.max(10, (bw + 40 - widths.reduce((a, b) => a + b, 0)) / Math.max(1, bits.length - 1)));
    let x = mid - (widths.reduce((a, b) => a + b, 0) + gapX * (bits.length - 1)) / 2;
    bits.forEach(([t, c], i) => {
      label(g, t, x, by + bh - 12, { size: 9, color: c });
      x += widths[i] + gapX;
    });
    this.drawOwnSystems(g, W, H);
    this.drawSchematic(g, W, H, this.target && !this.target.dead ? this.target : null);
  }

  drawSchematic(g, W, H, T) {
    const u = this.me,
      hps = u.hardpoints;
    if (!hps.length) return;
    const bw = 180,
      bh = 190,
      x0 = W - bw - 28,
      y0 = H - Math.min(W, H) * 0.24 - 28 - 26 - bh;
    glass(g, x0, y0, bw, bh, 'right');
    label(g, ownText('Batteries'), x0 + bw - 16, y0 + 20, { size: 10, align: 'right' });
    let ext = 1;
    for (const hp of hps) ext = Math.max(ext, Math.abs(hp.local.x), Math.abs(hp.local.y) * 1.6);
    const cx = x0 + bw / 2,
      cy = y0 + bh / 2 + 8,
      k = (bh * 0.4) / ext;
    let lw = 0,
      lf = 0,
      lb = 0;
    for (const hp of hps) {
      lw = Math.max(lw, Math.abs(hp.local.y));
      lf = Math.max(lf, hp.local.x);
      lb = Math.min(lb, hp.local.x);
    }
    lw = Math.max(lw * k + 8, 14);
    const nose = cy - Math.max(lf * k + 12, 30),
      tail = cy - Math.min(lb * k - 10, -30);
    g.strokeStyle = COL.faint;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(cx, nose);
    g.lineTo(cx + lw, tail - (tail - nose) * 0.12);
    g.lineTo(cx + lw * 0.6, tail);
    g.lineTo(cx - lw * 0.6, tail);
    g.lineTo(cx - lw, tail - (tail - nose) * 0.12);
    g.closePath();
    g.stroke();
    if (T) {
      const a = Math.atan2(T.y - u.y, T.x - u.x) - u.heading,
        r = bh * 0.46;
      g.strokeStyle = COL.foe;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, r, -Math.PI / 2 - a - 0.12, -Math.PI / 2 - a + 0.12);
      g.stroke();
    }
    for (const hp of hps) {
      const px = cx - hp.local.y * k,
        py = cy - hp.local.x * k;
      if (!hp.alive) {
        g.strokeStyle = COL.foe;
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(px - 3, py - 3);
        g.lineTo(px + 3, py + 3);
        g.moveTo(px + 3, py - 3);
        g.lineTo(px - 3, py + 3);
        g.stroke();
        continue;
      }
      if (hp.isWeapon) {
        const bears = T && this.world.canBear(u, hp, T);
        g.fillStyle = bears ? COL.warn : hp.cooldown > 0 || hp.pulsesLeft > 0 ? COL.dim : COL.text;
        g.beginPath();
        g.arc(px, py, bears ? 3.6 : 2.8, 0, Math.PI * 2);
        g.fill();
      } else if (hp.destroyable) {
        g.strokeStyle = 'rgba(255,255,255,0.6)';
        g.lineWidth = 1;
        g.strokeRect(px - 2.5, py - 2.5, 5, 5);
      }
    }
  }

  drawOwnSystems(g, W, H) {
    const u = this.me,
      list = new Map();
    for (const hp of u.hardpoints) {
      if (!hp.destroyable) continue;
      const k = hp.kind;
      const e = list.get(k) || { n: 0, alive: 0, h: 0, m: 0 };
      e.n++;
      if (hp.alive) e.alive++;
      e.h += Math.max(0, hp.health);
      e.m += hp.maxHealth;
      list.set(k, e);
    }
    if (!list.size) return;
    const x = 28,
      rows = [...list.entries()].slice(0, 10),
      h = rows.length * 20 + 38,
      y0 = H - 28 - 94 - 14 - h;
    glass(g, x, y0, 290, h, 'left');
    label(g, ownText('Systems'), x + 16, y0 + 20, { size: 10 });
    rows.forEach(([k, e], i) => {
      const y = y0 + 38 + i * 20;
      const f = e.m > 0 ? e.h / e.m : 0;
      label(g, `${ownText(pretty(k))} ${e.alive}/${e.n}`, x + 16, y + 6, { size: 9, color: e.alive ? COL.text : 'rgba(225,234,244,0.35)', spacing: 0.1 });
      meter(g, x + 170, y, 96, 4, f, f < 0.3 ? COL.foeHot : f < 0.6 ? COL.warn : COL.text);
    });
  }

  panel(g, x, y, w, h) {
    glass(g, x, y, w, h, 'top');
  }

  bar(g, x, y, w, h, f, col, text) {
    meter(g, x, y, w, Math.min(h, 5), f, col);
    if (text) label(g, text, x + w, y - 4, { size: 9, align: 'right' });
  }

  drawTargetPanel(g, W, H) {
    const T = this.target;
    if (!T || T.dead || !this.screens.shows('Target')) return;
    const u = this.me,
      w = 320,
      x = W / 2 - w / 2,
      y = 56;
    const subs = T.hardpoints.filter(h => h.destroyable && h.targetable);
    const rows = this.kind === 'ship' ? Math.min(subs.length, 5) : 0;
    const S = this.subHp(),
      h = 58 + (S ? 18 : 0) + rows * 16;
    glass(g, x - 40, y, w + 80, h, 'center');
    const foe = T.player.team !== u.player.team;
    const pilot = this.net ? this.net.pilotName(T) : null;
    label(g, pilot ? `${pilot}  \u00b7  ${T.name}` : T.name, W / 2, y + 20, { size: 13, color: foe ? COL.foe : COL.ally, align: 'center' });
    label(g, `${Math.round(Math.hypot(T.x - u.x, T.y - u.y, (T.z || 0) - u.z))} m`, x + w, y + 20, { size: 9, align: 'right' });
    meter(g, x + 30, y + 30, w - 60, 6, clamp(T.healthFrac, 0, 1), foe ? COL.foe : COL.ally, 10);
    if (T.maxShield > 0) meter(g, x + 30, y + 41, w - 60, 3, clamp(T.shield / T.maxShield, 0, 1), COL.shield);
    let yy = y + 58;
    if (S) {
      label(g, `${ownText('Subsystem')}  \u00b7  ${ownText(pretty(S.kind))}  ${Math.round((S.health / S.maxHealth) * 100)}%`, W / 2, yy + 4, { size: 10, color: COL.warn, align: 'center' });
      yy += 18;
    }
    for (let i = 0; i < rows; i++) {
      const hp = subs[i],
        idx = T.hardpoints.indexOf(hp);
      label(g, ownText(pretty(hp.kind)), x + 30, yy + 6, { size: 9, color: !hp.alive ? 'rgba(225,234,244,0.3)' : idx === this.sub ? COL.warn : COL.dim, spacing: 0.1 });
      meter(g, x + 180, yy + 1, w - 210, 3, hp.alive ? clamp(hp.health / hp.maxHealth, 0, 1) : 0, idx === this.sub ? COL.warn : COL.foe);
      yy += 16;
    }
  }

  drawRadar(g, W, H) {
    if (!this.screens.shows('Radar')) return;
    const u = this.me,
      R = Math.min(W, H) * 0.12,
      cx = W - R - 28,
      cy = H - R - 28,
      range = this.kind === 'fighter' ? 4500 : 9000,
      team = u.player.team;
    g.fillStyle = 'rgba(6,10,16,0.35)';
    g.beginPath();
    g.arc(cx, cy, R + 4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(6,10,16,0.5)';
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    for (const k of [0.5]) {
      g.beginPath();
      g.arc(cx, cy, R * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(cx, cy - R);
    g.lineTo(cx, cy + R);
    g.moveTo(cx - R, cy);
    g.lineTo(cx + R, cy);
    g.stroke();
    const h = u.heading || 0,
      c = Math.cos(-h + Math.PI / 2),
      s = Math.sin(-h + Math.PI / 2);
    for (const o of this.world.units) {
      if (o.dead || o === u || o.hyper || o.player.id < 0 || o.isPad || isDecor(o)) continue;
      if (o.player.team !== team && (o.cloaked || isInWeather(u, o))) continue;
      const dx = o.x - u.x,
        dy = o.y - u.y,
        d = Math.hypot(dx, dy);
      if (d > range) continue;
      const rx = (dx * c - dy * s) / range,
        ry = (dx * s + dy * c) / range;
      const px = cx + rx * R,
        py = cy - ry * R;
      const foe = o.player.team !== team;
      g.fillStyle = o === this.target ? COL.warn : foe ? COL.foe : COL.ally;
      const dz = (o.z || 0) - u.z;
      if (this.kind === 'fighter' && Math.abs(dz) > 80) {
        g.strokeStyle = g.fillStyle;
        g.globalAlpha = 0.5;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px, py - clamp(dz / range, -1, 1) * R * 0.5);
        g.stroke();
        g.globalAlpha = 1;
      }
      const sz = o.isFighter ? 1.6 : clamp(sizeOf(o) / range * R, 2.5, 7);
      if (o.isFighter) {
        g.beginPath();
        g.arc(px, py, sz, 0, Math.PI * 2);
        g.fill();
      } else g.fillRect(px - sz, py - sz, sz * 2, sz * 2);
    }
    g.fillStyle = COL.text;
    g.beginPath();
    g.moveTo(cx, cy - 6);
    g.lineTo(cx + 4, cy + 4);
    g.lineTo(cx - 4, cy + 4);
    g.closePath();
    g.fill();
    label(g, `${ownText('Radar')}  \u00b7  ${Math.round(range / 1000)}k`, cx, cy - R - 10, { size: 9, align: 'center' });
  }

  drawPower(g, W, H) {
    const n = this.sys,
      R = Math.min(W, H) * 0.12,
      w = 270,
      h = 70,
      x = W - 2 * R - 56 - 18 - w,
      y = H - 28 - 94 - 10 - h;
    glass(g, x, y, w, h, 'right');
    const xr = x + w - 16;
    label(g, ownText('Power'), xr, y + 18, { size: 10, align: 'right' });
    const names = [ownText('Eng'), ownText('Wpn'), ownText('Shd')],
      cols = [COL.warn, COL.foe, COL.shield],
      max = n === 3 ? 4 : 3,
      cw = 58;
    for (let i = 0; i < n; i++) {
      const cx = xr - (n - i) * cw + 4;
      for (let p = 0; p < 4; p++) {
        const on = p < this.pow[i];
        g.fillStyle = on ? cols[i] : p < max ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)';
        g.fillRect(cx + p * 12, y + 32, 10, 5);
      }
      label(g, names[i], cx, y + 54, { size: 9, color: this.pow[i] >= max ? cols[i] : COL.dim });
    }
  }

  drawAbilities(g, W, H) {
    const e = this.ent,
      list = (e && e.abilities) || [];
    if (!list.length || !this.screens.shows('Abilities')) return;
    const n = Math.min(list.length, this.kind === 'ship' ? 6 : 4),
      R = Math.min(W, H) * 0.12,
      bw = 128,
      xr = W - 2 * R - 56 - 18,
      y0 = H - 28 - 94 - 10 - 70 - 10 - 36;
    for (let i = 0; i < n; i++) {
      const st = list[i],
        x = xr - (n - i) * (bw + 6) + 6;
      const cd = st.cooldown > 0;
      g.fillStyle = st.active ? 'rgba(124,199,255,0.16)' : COL.glass;
      g.fillRect(x, y0, bw, 36);
      g.fillStyle = st.active ? COL.own : cd ? 'rgba(255,255,255,0.2)' : COL.text;
      g.fillRect(x, y0 + 34, cd ? bw * clamp(1 - st.cooldown / (st.def.cooldown || st.cooldown || 1), 0, 1) : bw, 2);
      g.strokeStyle = 'rgba(255,255,255,0.45)';
      g.lineWidth = 1;
      g.strokeRect(x + 6.5, y0 + 7.5, 15, 15);
      label(g, String(i + 1), x + 14, y0 + 19, { size: 10, color: COL.text, align: 'center', spacing: 0 });
      label(g, pilotName(st.def).slice(0, 16), x + 28, y0 + 15, { size: 9, color: st.active ? COL.own : cd ? COL.dim : COL.text, spacing: 0.1 });
      const slow = st.active && (st.def.mods.get('WEAPON_DELAY_MULTIPLIER') ?? 1) > 1;
      label(g, slow ? 'Active  \u00b7  slowed' : st.active ? ownText('Active') : cd ? `${Math.ceil(st.cooldown)}s` : ownText('Ready'), x + 28, y0 + 28, { size: 8, color: slow ? COL.warn : st.active ? COL.own : COL.dim });
    }
  }

  drawHurtArcs(g, W, H) {
    const now = performance.now(),
      cam = this.r.camera,
      cx = W / 2,
      cy = H / 2,
      R = Math.min(W, H) * 0.27;
    if (!this.arcsHurt.length) return;
    cam.matrixWorld.extractBasis(_l, _u, _f);
    for (const a of this.arcsHurt) {
      const t = (now - a.at) / 1300;
      if (t > 1) continue;
      _v.set(a.x - cam.position.x, a.y - cam.position.y, a.z - cam.position.z);
      const ang = Math.atan2(-_v.dot(_u), _v.dot(_l));
      g.globalAlpha = (1 - t) * 0.9;
      g.strokeStyle = a.shield ? COL.shield : COL.foe;
      g.lineWidth = 5;
      g.beginPath();
      g.arc(cx, cy, R, ang - 0.22, ang + 0.22);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  drawKillMarks(g, W, H) {
    const now = performance.now();
    for (const k of this.killMarks) {
      const t = (now - k.at) / 700;
      if (t > 1) continue;
      this.r.project(k.x, k.y, k.z, _s);
      if (_s.behind) continue;
      const a = 10 + t * 18;
      g.globalAlpha = 1 - t;
      g.strokeStyle = COL.foe;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(_s.x - a, _s.y - a);
      g.lineTo(_s.x + a, _s.y + a);
      g.moveTo(_s.x + a, _s.y - a);
      g.lineTo(_s.x - a, _s.y + a);
      g.stroke();
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(_s.x, _s.y, a * 1.6, 0, Math.PI * 2);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  drawPopups(g, W, H) {
    const now = performance.now();
    let y = H / 2 + Math.min(W, H) * 0.09;
    g.textAlign = 'center';
    for (const p of this.popups) {
      const t = (now - p.at) / 2200;
      if (t > 1) continue;
      g.globalAlpha = t < 0.8 ? 1 : (1 - t) / 0.2;
      label(g, p.text, W / 2, y + t * -10, { size: 14, color: /kill|destroyed|ace/i.test(p.text) ? COL.warn : COL.text, align: 'center', spacing: 0.1 });
      y += 22;
    }
    g.globalAlpha = 1;
  }

  // In the cockpit, one line under the reticle: the power split, the abilities and the countermeasures.
  drawCockpitLine(g, W, H, own) {
    const { pow, cm } = this,
      craft = [],
      abilities = [];
    if (own('Power')) craft.push([['Eng', 'Wpn', 'Shd'].slice(0, this.sys).map((name, i) => `${name} ${pow[i]}`).join('   '), COL.dim]);
    if (own('Abilities') && this.screens.shows('Abilities'))
      (this.ent?.abilities || []).slice(0, 4).forEach(({ def, active, cooldown }, i) => {
        const state = active ? 'on' : cooldown > 0 ? `${Math.ceil(cooldown)}s` : 'ready';
        abilities.push([`${i + 1} ${pilotName(def)} ${state}`, active ? COL.own : cooldown > 0 ? COL.dim : COL.text]);
      });
    if (own('Weapon') && this.screens.shows('Weapon')) craft.push([cm > 0 ? ownText('Countermeasures {cm}s', { cm: Math.ceil(cm) }) : ownText('Countermeasures ready'), cm > 0 ? COL.dim : COL.own]);
    const rows = [craft, abilities].filter(row => row.length);
    // (as high as the instruments of this cockpit need)
    let y = 132;
    while (y > 84 && this.cockpit.hasInstrumentsAt(this.r.camera, 0.5, 0.5 + (y + 4) / H)) y -= 4;
    for (const row of rows.reverse()) {
      this.drawCockpitRow(g, W / 2, H / 2 + y, row);
      y -= 17;
    }
  }

  drawCockpitRow(g, middle, y, bits) {
    const gap = 22,
      width = text => {
        g.font = `600 9px ${FONT}`;
        g.letterSpacing = '1.4px';
        const wide = g.measureText(text.toUpperCase()).width;
        g.letterSpacing = '0px';
        return wide;
      },
      widths = bits.map(([text]) => width(text));
    let x = middle - (widths.reduce((a, b) => a + b, 0) + gap * (bits.length - 1)) / 2;
    bits.forEach(([text, color], i) => {
      label(g, text, x, y, { size: 9, color });
      x += widths[i] + gap;
    });
  }

  drawFeed(g, W, H, opacity = 1, own = () => true) {
    const now = performance.now();
    if (!this.help && this.state !== 'dead' && this.screens.shows('Controls') && own('Controls')) keyTip(g, 'I', ownText('Show controls'), W - 28, 30, { size: 10, align: 'right', color: COL.dim });
    if (!this.screens.shows('Kill_Feed') || !own('Kill_Feed')) return;
    let y = 62;
    for (const f of this.feed) {
      const t = (now - f.at) / 7000;
      if (t > 1) continue;
      g.globalAlpha = opacity * (t < 0.85 ? 1 : (1 - t) / 0.15);
      g.font = `600 12px ${FONT}`;
      g.letterSpacing = '0.5px';
      const tw = g.measureText(f.text).width;
      g.letterSpacing = '0px';
      const x1 = W - 28,
        x0 = x1 - tw - 36;
      const grad = g.createLinearGradient(x1, 0, x0, 0);
      grad.addColorStop(0, 'rgba(6,10,16,0.6)');
      grad.addColorStop(0.7, 'rgba(6,10,16,0.35)');
      grad.addColorStop(1, 'rgba(6,10,16,0)');
      g.fillStyle = grad;
      g.fillRect(x0, y - 15, x1 - x0, 21);
      if (f.mine) {
        g.fillStyle = COL.text;
        g.fillRect(x1 - 2, y - 15, 2, 21);
      }
      label(g, f.text, x1 - 10, y, { size: 12, color: f.color, align: 'right', spacing: 0.04 });
      y += 24;
    }
    g.globalAlpha = 1;
  }

  // Bottom left, as the land soldier panel: the craft's name, its hull as a big number, hull and shield meters
  // and the match score.
  drawStatus(g, W, H) {
    const u = this.me;
    if (!u || !this.screens.shows('Status')) return;
    const S = this.score,
      x = 28,
      w = 290,
      h = 94,
      y = H - 28 - h,
      hl = clamp(u.healthFrac ?? u.health / u.maxHealth, 0, 1),
      isOut = u.shieldBarDown && !!this.game.fieldRules?.height,
      sh = u.maxShield > 0 ? (isOut ? 0 : clamp(u.shield / u.maxShield, 0, 1)) : -1,
      low = hl < 0.3;
    glass(g, x, y, w, h, 'left');
    label(g, u.name, x + 16, y + 22, { size: 11 });
    const n = bigNum(g, Math.round(hl * 100), x + 16, y + 56, { size: 30, color: low ? COL.hullLow : COL.text });
    const mx = x + 16 + Math.max(n, 46) + 14,
      mw = w - (mx - x) - 22;
    meter(g, mx, y + 36, mw, 6, hl, low ? COL.hullLow : COL.hull, 10);
    if (sh >= 0) meter(g, mx, y + 48, mw, 3, sh, COL.shield);
    label(g, sh >= 0 ? `${ownText('Hull')}  \u00b7  ${ownText('Shield {percent}%', { percent: Math.round(sh * 100) })}` : ownText('Hull'), mx, y + 64, { size: 9 });
    label(g, this.screens.label('Flight_Score', { kills: S.kills, assists: S.assists, deaths: S.deaths, score: S.points }), x + 16, y + h - 12, { size: 9 });
  }

  // Bottom right next to the radar, as the land weapon panel: the guns, their charge, secondaries and
  // countermeasures for a fighter; batteries, focus and fire control for a captained ship.
  drawWeapons(g, W, H) {
    const u = this.me;
    if (!u || !this.screens.shows('Weapon')) return;
    const R = Math.min(W, H) * 0.12,
      w = 270,
      h = 94,
      x = W - 2 * R - 56 - 18 - w,
      y = H - 28 - h;
    glass(g, x, y, w, h, 'right');
    const xr = x + w - 16;
    if (this.kind === 'fighter') {
      const kinds = [...new Set(this.armedGuns.map(gunKind))],
        name = kinds.map(kind => ownText(kind)).join(' + ') || ownText('No guns'),
        charge = this.gunCharge,
        ok = this.gunsReady;
      label(g, name, xr, y + 22, { size: 11, align: 'right' });
      const n = bigNum(g, `${Math.round(charge * 100)}%`, xr, y + 54, { size: 24, color: ok ? COL.text : COL.foeHot, align: 'right' });
      label(g, ownText('Charge'), xr - n - 10, y + 50, { size: 10, align: 'right' });
      meter(g, x + 30, y + 62, xr - x - 30, 4, charge, ok ? COL.text : COL.foeHot);
      const bits = [];
      if (this.armedLaunchers.length) {
        const g2 = this.armedLaunchers[0],
          kind = g2.homing && this.locked ? ownText('Locked') : ownText(launcherKind(g2));
        bits.push([`${kind} ${this.ammo}/${this.ammoMax}`, this.locked ? COL.warn : this.ammo >= 1 ? COL.text : COL.dim]);
      }
      if (this.selfAimed) label(g, this.selfAimed.engaged ? ownText('Turret firing') : ownText('Turret ready'), x + 30, y + 22, { size: 9, color: this.selfAimed.engaged ? COL.warn : COL.dim });
      if (this.allows('Countermeasures')) bits.push([this.cm > 0 ? ownText('Countermeasures {cm}s', { cm: Math.ceil(this.cm) }) : ownText('Countermeasures ready'), this.cm > 0 ? COL.dim : COL.own]);
      let bx = xr;
      for (const [t, c] of bits.reverse()) bx -= label(g, t, bx, y + h - 12, { size: 9, color: c, align: 'right' }) + 16;
      if (this.sq && this.sq.fighters.length > 1)
        label(g, `${ownText('Wingmen')} ${this.sq.fighters.length - 1}  \u00b7  ${this.wingMode === 'attack' ? ownText('attacking') : ownText('covering')}`, xr, y - 8, { size: 9, align: 'right' });
      return;
    }
    const T = this.target && !this.target.dead ? this.target : null;
    let bear = 0,
      all = 0;
    for (const hp of u.hardpoints)
      if (hp.isWeapon && hp.alive) {
        all++;
        if (T && this.world.canBear(u, hp, T)) bear++;
      }
    if (u.weapon) all++;
    label(g, T ? (this.focus ? ownText('Focus fire') : ownText('Batteries')) : ownText('Batteries'), xr, y + 22, { size: 11, align: 'right', color: T && this.focus ? COL.warn : COL.dim });
    const n = bigNum(g, T ? `${bear}/${all}` : `${all}`, xr, y + 54, { size: 24, align: 'right' });
    label(g, T ? ownText('Bear') : ownText('Weapons'), xr - n - 10, y + 50, { size: 10, align: 'right' });
    meter(g, x + 30, y + 62, xr - x - 30, 4, all ? (T ? bear / all : 1) : 0, T && this.focus ? COL.warn : COL.text);
    label(g, this.fireAtWill ? ownText('Fire at will') : ownText('Hold fire'), xr, y + h - 12, { size: 9, align: 'right', color: this.fireAtWill ? COL.own : COL.foe });
  }

  drawWarnings(g, W, H) {
    const now = performance.now(),
      blink = Math.floor(now / 250) % 2 === 0,
      u = this.me;
    const lines = [];
    if (this.warnings.six && !this.warnings.missile) lines.push([ownText('Enemy on your six  ·  {six} m', { six: Math.round(this.warnings.six) }), COL.foe, false]);
    if (this.drifting) lines.push([ownText('DRIFT'), COL.warn, false]);
    if (this.warnings.missile) lines.push([ownText('Missile lock  ·  {missile} m  ·  X', { missile: Math.round(this.warnings.missile) }), COL.foeHot, true]);
    if (this.warnings.edge && !this.oobAt) lines.push([ownText('RETURN TO THE BATTLE AREA'), COL.warn, true]);
    if (u.healthFrac < 0.25) lines.push([ownText('HULL CRITICAL'), COL.foeHot, true]);
    if (this.kind === 'fighter' && !this.gunsReady) lines.push([ownText('WEAPONS DEPLETED'), COL.warn, false]);
    if (u.ionUntil > this.world.time) lines.push([ownText('SYSTEMS IONIZED'), COL.shield, true]);
    let y = H * 0.35;
    for (const [t, c, b] of lines) {
      if (!b || blink) label(g, t, W / 2, y, { size: 14, color: c, align: 'center', spacing: 0.18 });
      y += 24;
    }
    if (this.flash.until > now) {
      g.globalAlpha = clamp((this.flash.until - now) / 400, 0, 1);
      label(g, this.flash.text, W / 2, H * 0.3, { size: 15, color: this.flash.color, align: 'center', spacing: 0.18 });
      g.globalAlpha = 1;
    }
  }

  drawPain(g, W, H) {
    if (this.r.headset) return; // (it fills the edges of a window, and the glass of a headset has its edges in view)
    const p = this.pain;
    if (p < 0.02) return;
    const R = Math.hypot(W, H) / 2,
      grad = g.createRadialGradient(W / 2, H / 2, R * 0.45, W / 2, H / 2, R);
    grad.addColorStop(0, 'rgba(160,0,0,0)');
    grad.addColorStop(1, `rgba(170,10,0,${(p * 0.6).toFixed(3)})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  }

  dispose() {
    this.finish();
    this.disposed = true;
    this.cockpit?.dispose();
    this.flightHud?.dispose();
    this.deployScreen?.dispose();
    this.scoreScreen?.dispose();
    if (this.effects && this.r.flightEffects === this.effects) this.r.flightEffects = null;
    this.effects?.dispose();
    this.world.sounds?.dispose();
    if (this.deathSounds) this.r.deathSounds = null;
    this.world.sounds = null;
    this.removeStandIns?.();
    this.madeSounds?.dispose();
    this.dropDistantBattle();
    this.calm(null);
    this.capitalBays.dispose();
    this.ov.dispose();
    this.director.dispose();
    this.unhook();
    for (const off of this.handlers) off();
    this.handlers = [];
    this.deploy.remove();
    this.card.remove();
    this.resume.remove();
    this.endFoot();
    this.introEl.remove();
    this.setEl?.remove();
    this.annEl.remove();
    this.endEl?.remove();
    this.style.remove();
    if (this.arcView) this.arcView.update([]);
    document.body.classList.remove('space-shooter-on', 'ss-fly', 'ss-scene');
  }
}

// The controls card in a mode with cockpits: the key that otherwise changes the camera distance goes in and out.
function cockpitRows(rows, pad) {
  const others = rows.filter(([key]) => key !== 'B / wheel');
  return [...others, [pad ? 'View + Y' : keyName(keysOf('DIRECT_VIEW')[0]), ownText('Cockpit or view from behind')], ...(pad ? [] : [[ownText('Wheel'), ownText('Camera distance')]])];
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
