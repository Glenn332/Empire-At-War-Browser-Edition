import { padMenuOpen } from './menupad.js';
import { activePad } from './padcursor.js';
import { SfNotices, displayName } from './sfnotices.js';
import { craftVoice } from './sfvoice.js';
import { FAST_FORWARD } from './galacticspeed.js';
import * as THREE from 'three';
import { db, selectionBoxColors } from '../gamedata.js';
import { getModelData, buildModel, setAdditiveOverlayBias } from '../model.js';
import { BeaconView } from './beacons.js';
import { iconUrl, iconCanvasRect, iconAtlas, iconOpaque, drawIcon, tintCanvas, cssRgb } from '../icons.js';
import { nativeAbilityIcon } from './nativeabilityicons.js';
import { loadTextureCanvas } from '../dds.js';
import { buildCost, buildTime, isUpgradeType, isSquadronType, isCompanyType, companySpaceUnits, spacePop, reinforcePop, hiddenInJump, directState, PILOT_HANDOVER_S, HYPER } from './sim.js';
import { ids } from './commands.js';
import { encodeDirectState } from './spacebattlehooks.js';
import { showLiveScoreboard, hideLiveScoreboard } from './sfscoreboard.js';
import { CommandBar } from './hud.js';
import { ACTIONS, pressed, held, groupKey, withKey, bothButtonsRotate, keysOf, keyName, edgePan, mouseBind, scrollScale, fastScrollFactor, actionAllowed } from './keybinds.js';
import { AcademyLessons } from './sfacademyui.js';
// The flight keys that are held rather than pressed (keybinds.js FLIGHT_*)
// Seconds left on a battle clock that are called out; how often (ms) a tail and leaving the battle sound at most, and
// how long a craft must sit on the pilot's tail first.
const SF_CLOCK_CALLS = [60, 10];
const SF_TAIL_ALARM_EVERY = 15000;
const SF_TAIL_HOLD = 1500;
const SF_OOB_ALARM_EVERY = 2000;
// How many of the craft that hit the pilot's own are kept for Target My Attacker.
const ATTACKERS_KEPT = 6;
// Target Ahead (ui.js aimedAt): how far along the nose it looks, how near the aim line a hardpoint counts as aimed at,
// and how much of a unit's drawn radius counts as its body.
const AIM_REACH = 6000,
  AIM_HP_REACH = 45,
  AIM_BODY = 0.75;

// Space pauses a flying pilot as well as the pause key, unless they have bound Space to a flight control.
const spacePauses = e => e.code === 'Space' && !ACTIONS.some(a => a.id.startsWith('FLIGHT_') && keysOf(a.id).includes('Space'));
const HELD_FLIGHT = ['FLIGHT_THROTTLE_UP', 'FLIGHT_THROTTLE_DOWN', 'FLIGHT_ROLL_LEFT', 'FLIGHT_ROLL_RIGHT', 'FLIGHT_BOOST', 'FLIGHT_LOOK_BEHIND'];

// The RTS camera's keys in a Starfighter battle: none held.
const NO_KEYS = new Set();

// RTS keys the browser has a use for of its own (Tab, Ctrl+A): still kept from it in the Starfighter modes, where they
// do nothing.
const RTS_BROWSER_KEYS = ['DROID_ADVISOR', 'MISSION_HOLOCRON', 'SQUAD_CAM', 'BATTLE_CAM', 'SELECT_ALL', 'SELECT_LIKE', 'CAMERA_HOME', 'CAMERA_RESET'];
import { ControlGroups, drawGroupBadge } from './controlgroups.js';

const ORDER_KEYS = [
  ['ATTACK_MOVE', 'attackmove'],
  ['MOVE', 'move'],
  ['ATTACK', 'attack'],
  ['GUARD', 'guard'],
  ['WAYPOINT', 'waypoint']
];
import { Pointers, tacticalPointer } from './pointers.js';
import { Radar } from './radar.js';
import { DoubleClick } from './doubleclick.js';
import { showHand, formation, slotAt, stretched, laidOut, WHEEL_TURN } from './placehand.js';
import { ArcView } from './directview.js';
import { ChaseView } from './chaseview.js';
import { hardcoreOn } from './sfhardcore.js';
import { PlayerFlightInput, playerPhysicsForShip, shipHasSFoils } from './sfplayerflight.js';
import { cruiseShare, cruiseSpeed } from './sfcruise.js';
import { HEAT, gunsLocked, heatOf } from './sfheat.js';
import { CHARGE_TIME, sfAltFire } from './sfaltfire.js';
import { boostTankOf, sfCraftFlight, starfighterCapabilities } from './sfdefs.js';
import { SF_HERO_RULES, heroAbilityView, heroAbilityBlock } from './sfheroabilities.js';
import { FlightFeel } from './sfflightfeel.js';
import { playerZLeash } from './sfflight.js';
// How far into the hyperspace tunnel the view is (chaseview.js hyperFrac) for a craft in its jump `h`: the full tunnel
// from the start of an arrival, blooming to white over its last frames before the drop out. (A jump out: full.)
const rideFrac = h => 0.72 + Math.min(1, ((h.out ? h.f : HYPER.frames - h.f) || 0) / 38) * 0.28;
// How long (ms) the ceiling or floor warning stays after the craft leaves the limit.
const ZEDGE_SHOW = 1600;
import { floorAt } from './sffloor.js';
import { BattlefrontHUD } from './sfhud.js';
import { actionNear, directShots, followUp, frameShot, openingShots, seen } from './sfcinema.js';
import { HangarPicker } from './sfhangar.js';
import { activeLoadScreen } from './loadscreen.js';
import { sbfLog, sbfWarn, sbfThrottle } from './sflog.js';
import { TrackCam, TRACK_LOOK } from './trackcam.js';
import { playerSpecial, specialTargets } from './superweapon.js';
import { spaceBarWidth } from './healthbars.js';
import { officerForFaction } from './sffactions.js';
import { AT_SLACK, shownAt } from './unitposes.js';
// game and mod text goes into markup escaped, so a unit name can't carry HTML
const html = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const $ = id => document.getElementById(id);
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const NO_ARCS = [];
const TURN_DRAG = 0.005;

function iconFor(type) {
  let name = type.str('Icon_Name');
  if (!name)
    for (const k of ['Squadron_Units', 'Company_Units']) {
      const t = db.type(type.list(k)[0]);
      if (t) {
        name = t.str('Icon_Name');
        break;
      }
    }
  return iconUrl(name);
}

const heroTypes = new WeakMap();
const heroType = t => {
  if (!t) return false;
  let v = heroTypes.get(t);
  if (v === undefined) heroTypes.set(t, (v = t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero') || t.bool('Show_Hero_Head')));
  return v;
};
const unitIcon = s => !s.isPad && (!!s.isSquad || heroType(s.type) || !!globalThis.showAllUnitIcons);
const ARMED_ORDERS = new Set(['guard', 'attack', 'move', 'attackmove']);

function iconNameFor(type) {
  let name = type.str('Icon_Name');
  if (!name)
    for (const k of ['Squadron_Units', 'Company_Units']) {
      const t = db.type(type.list(k)[0]);
      if (t) {
        name = t.str('Icon_Name');
        break;
      }
    }
  return name;
}

const defaultAbilityIcon = kind => nativeAbilityIcon(kind) || 'i_sa_' + kind.toLowerCase() + '.tga';
// The health bar under a unit's overlay. A unit without an icon takes a bar as wide as it shows on screen; a squadron
// or a fighter hero under its icon takes the icon's grab-bar width. A hero ship keeps the bar its size gives it, as
// wide as any ship that size, and never less than the grab bar: the icon above it does not make a capital ship's
// bar small.
export function overlayBarWidth(s, hasIcon, screenRadius, iconSize, grabHealth) {
  const bySize = Math.max(26, Math.min(120, screenRadius * 1.5));
  if (!hasIcon) return bySize;
  const icon = grabHealth || iconSize;
  return s.isSquad || s.isFighter ? icon : Math.max(icon, bySize);
}

export function abilityIconName(kind, override = '') {
  for (const n of [override, defaultAbilityIcon(kind), 'i_sa_blank_button.tga'])
    if (n && iconCanvasRect(n)) return n;
  return null;
}

export function shownAbility(abilities) {
  for (let i = 0; i < Math.min(2, abilities?.length || 0); i++) if (abilities[i]?.active) return abilities[i];
  return null;
}

function abilityIcon(kind, override = '') {
  return (
    (override && iconUrl(override)) ||
    iconUrl(defaultAbilityIcon(kind)) ||
    iconUrl('i_sa_blank_button.tga')
  );
}

function ghostModels(type) {
  const out = [];
  const one = (t, x, y, up = 0) => {
    const f = t.str('Space_Model_Name');
    if (!f) return;
    const hardpoints = t
      .list('HardPoints')
      .map(n => db.hardpoint(n))
      .filter(Boolean)
      .map(h => ({ model: h.str('Model_To_Attach'), bone: h.str('Attachment_Bone') || h.str('Collision_Mesh') }))
      .filter(h => h.model && h.bone);
    out.push({ file: f, x: y, y: -x, z: t.num('Layer_Z_Adjust', 0) + up, scale: t.num('Scale_Factor', 1), hardpoints });
  };
  if (isSquadronType(type)) {
    const offs = type.tuples('Squadron_Offsets').map(t => t.map(parseFloat));
    type.list('Squadron_Units').forEach((n, i) => {
      const t = db.type(n);
      if (t) one(t, (offs[i] || [0, 0])[0], (offs[i] || [0, 0])[1], (offs[i] || [])[2] || 0);
    });
  } else if (isCompanyType(type)) {
    for (const t of companySpaceUnits(type)) one(t, 0, 0);
  } else one(type, 0, 0);
  return out;
}

const reticles = new Map();
function reticle(kind, tracked, color) {
  const key = kind + (tracked ? '|T|' : '|') + color;
  let r = reticles.get(key);
  if (r !== undefined) return r;
  reticles.set(key, null);
  const tag = tracked ? 'HardPoint_Target_Reticle_Enemy_Tracked_Texture' : 'HardPoint_Target_Reticle_Enemy_Texture';
  const hit = db.constants.tuples(tag).find(t => t[0].toUpperCase() === kind);
  loadTextureCanvas((hit ? hit[1] : 'I_Hard_Point_Reticle_Generic' + (tracked ? '_Tracked' : '')) + '.dds').then(src => {
    if (!src) return;
    const cv = document.createElement('canvas');
    cv.width = src.width;
    cv.height = src.height;
    const g = cv.getContext('2d');
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = 0.75;
    g.fillStyle = color;
    g.fillRect(0, 0, cv.width, cv.height);
    reticles.set(key, cv);
  });
  return null;
}

function describe(type) {
  const ids = type.list('Encyclopedia_Text');
  for (const k of ['Squadron_Units', 'Company_Units'])
    if (!ids.length) {
      const t = db.type(type.list(k)[0]);
      if (t) ids.push(...t.list('Encyclopedia_Text'));
    }
  return ids
    .map(id => db.text.get(id.toUpperCase()))
    .filter(Boolean)
    .join(' ')
    .replace(/\\n/g, ' ');
}

function typeName(type) {
  let id = type.str('Text_ID');
  if (!id || !db.text.has(id.toUpperCase()))
    for (const k of ['Squadron_Units', 'Company_Units']) {
      const t = db.type(type.list(k)[0]);
      if (t) {
        id = t.str('Text_ID');
        break;
      }
    }
  return db.t(id) || type.name.replace(/_/g, ' ');
}

const ICON_LIFT = 0.048;
// Analog flight input goes to the other peers at most this often (one lockstep turn at 30 steps a second); the slots of
// the bfSteer message that are buttons or picks (see encodeDirectState) go as soon as they change.
const MP_STEER_MS = 100;
const SF_DEV_KEYS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sfdev');
const STEER_BUTTONS = [2, 3, 4, 10, 11, 12, 13, 14, 15, 17, 18, 19];
// How far from a dogfight cell's centre a squadron's fighters may be for its icon to take its place there: twice the
// distance the battle holds dogfighting fighters within (DOG_NEAR in sim.js, a squared distance).
const DOGFIGHT_PLACE_REACH = 2 * Math.sqrt(80000);

const autoRetarget = st => !!st && st.auto && st.active && !st.def.toggle && st.def.duration > 0 && st.def.target !== 'none';

// A Starfighter cutscene cannot be skipped for this long after it starts (seconds).
const SF_SKIP_AFTER = 1.5;
// (seconds left of the Hangar countdown from which the picked craft's cockpit is made: the whole countdown, so the
// pick the Hangar opens on is made in its first frame, as the load screen lifts, and a new pick when it is made)
const SF_COCKPIT_WARM_AT = 60;

export class UI {
  // The flight controls of the craft we pilot. In a lockstep game they live here, on our page only: the battle is shared
  // by every peer, so it may change only through the bfSteer command, which lands on all of them on the same step.
  // Writing our stick straight into the craft (as a single-player battle does) put our peer a turn ahead of the rest.
  get ctl() {
    if (!this.direct) return null;
    return this.game.lock ? this.lockDirect || null : this.direct.direct;
  }

  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.r = game.renderer;
    this.player = game.human;
    this.selection = [];
    this.radar = new Radar();
    this.groups = new ControlGroups();
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, inside: false };
    this.drag = null;
    this.hover = null;
    this.armed = null;
    this.armedUsers = null;
    this.lastClick = { t: 0, type: null };
    this.hudTimer = 0;
    this.buildSig = '';
    this.selSig = '';
    this.pings = [];
    this.rightTwice = new DoubleClick();
    this.mapTwice = new DoubleClick();
    this.midTwice = new DoubleClick();
    this.lastAlert = -100;
    this.placing = null;
    this.reinSig = null;
    this.bar = !this.world?.starfighterMode && game.hudAssets ? new CommandBar(game, this, game.hudAssets) : null;
    document.body.classList.toggle('original-hud', !!this.bar);
    setAdditiveOverlayBias(!!this.world?.starfighterMode);
    if (this.world?.starfighterMode && typeof document !== 'undefined') {
      document.body.classList.add('sbf-flight');
      (this.battlefrontHud ||= new BattlefrontHUD()).ensureStyle();
    }
    this.bind();
  }

  bind() {
    const dom = this.r.dom;
    this.handlers = [];
    const on = (el, ev, fn, opts) => {
      el.addEventListener(ev, fn, opts);
      this.handlers.push(() => el.removeEventListener(ev, fn, opts));
    };
    on(dom, 'contextmenu', e => e.preventDefault());
    on(dom, 'mousedown', e => this.mouseDown(e));
    on(window, 'mousemove', e => this.mouseMove(e));
    on(window, 'mouseup', e => this.mouseUp(e));
    on(
      dom,
      'wheel',
      e => {
        e.preventDefault();
        this.wheel(e);
      },
      { passive: false }
    );
    this.sfNotices = new SfNotices();
    // (noteAttacker)
    this.attackers = [];
    this.targetRound = null; // Cycle Targets' round so far (cycleTarget)
    this.attackersOf = null;
    on(window, 'keydown', e => this.keyDown(e));
    on(window, 'keyup', e => {
      this.keys.delete(e.code);
      if (this.liveScoreKey === e.code) this.holdLiveScoreboard('key', false);
      // (macOS sends no keyup for a key let go while Cmd is held: a pilot's held keys all go up with Cmd)
      if (e.key === 'Meta' && (this.ctl?.battlefront || this.world?.starfighterMode)) {
        if (this.liveScoreHeld?.has('key')) this.holdLiveScoreboard('key', false);
        this.keys.clear();
      }
    });
    on(window, 'blur', () => {
      if (this.liveScoreHeld?.has('key')) this.holdLiveScoreboard('key', false);
      this.keys.clear();
      // (a pilot's trigger lets go when the window does; the game's own direct control keeps firing, as upstream)
      if (this.ctl?.battlefront || this.world?.starfighterMode) {
        this.fireHeld = false;
        this.freeLookHeld = false;
      }
    });
    on(dom, 'mouseleave', () => {
      this.mouse.inside = false;
    });
    on(dom, 'mouseenter', e => {
      this.mouse.inside = true;
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });
    const mm = $('minimap');
    on(mm, 'mousedown', e => this.minimapClick(e));
    on(mm, 'mousemove', e => {
      if (e.buttons & 1) this.minimapClick(e);
    });
    on(mm, 'contextmenu', e => e.preventDefault());
  }

  destroy() {
    for (const off of this.handlers) off();
    this.releaseDirect();
    this.hangarPicker?.destroy?.();
    this.academy?.dispose();
    this.hangarPicker = null;
    if (this.r) this.r.cameraOverride = null;
    this.battlefrontHud?.destroy?.();
    this.battlefrontHud = null;
    // (nothing of this battle's screen carries into the next: its cutscene look, a held scoreboard, a hidden HUD)
    setAdditiveOverlayBias(false);
    if (typeof document !== 'undefined') document.body.classList.remove('sbf-flight', 'sbf-hud-hidden', 'sbf-cinematic');
    hideLiveScoreboard();
    this.sfCutscene = null;
    this.endTrack();
    this.track?.destroy();
    this.r.chase?.destroy();
    this.r.chase = null;
    if (this.bar) this.bar.destroy();
    this.game.superweaponHUD?.destroy();
    this.game.pauseShell?.dispose();
    this.game.pauseShell = null;
  }

  wheel(e) {
    if (this.game.controlsLocked) {
      this.zoom(e.deltaY);
      return;
    }
    if (this.r.chase?.on) {
      if (this.ctl?.battlefront) {
        if (!this.game.paused && this.flightInput && actionAllowed('FLIGHT_THROTTLE_UP')) {
          this.flightInput.stepThrottle(-Math.sign(e.deltaY) * 0.08);
        }
      } else {
        this.r.chase.wheel(e.deltaY / 100);
      }
      return;
    }
    if (this.world?.starfighterMode) return;
    if (this.track?.on) {
      this.r.rig.wheel(e.deltaY / 100);
      return;
    }
    const d = Math.sign(e.deltaY),
      pl = this.placing,
      md = this.moveDrag;
    if (md && md.on) {
      md.perm += d;
      return;
    }
    if (pl && (e.shiftKey || (pl.press && Math.hypot(this.mouse.x - pl.press.sx, this.mouse.y - pl.press.sy) > 8))) {
      pl.perm = (pl.perm || 0) + d;
      return;
    }
    if (pl && globalThis.reinforceTurn !== false) {
      this.turnPlacing(e.deltaY);
      return;
    }
    this.zoom(e.deltaY);
  }

  zoom(delta) {
    if (this.game.controlsLocked) return;
    const rig = this.r.rig;
    const before = this.r.pickGround(this.mouse.x, this.mouse.y);
    rig.wheel(delta / 100);
    rig.apply(0);
    this.r.camera.updateMatrixWorld();
    const after = this.r.pickGround(this.mouse.x, this.mouse.y);
    if (before && after) {
      rig.x += before.x - after.x;
      rig.y += before.y - after.y;
      rig.clamp();
    }
  }

  touchView(dx, dy, turn) {
    if (this.game.controlsLocked || this.game.cine.on || this.world?.starfighterMode) return;
    const rig = this.r.rig,
      k = (rig.dist / this.r.height) * 1.1;
    rig.pan(-dx * k, dy * k);
    rig.yaw += turn;
  }

  mouseDown(e) {
    if (this.game.controlsLocked) return;
    this.game.audio.unlock();
    if (this.game.cine.on) {
      if (!this.game.cine.sequence) this.game.cine.stop();
      return;
    }
    if (this.direct) {
      if (e.button === 0) this.fireHeld = true;
      if (e.button === 2 && this.ctl?.battlefront && actionAllowed('ALT_FIRE')) {
        e.preventDefault();
        const lead = this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
        const capsT = lead && starfighterCapabilities(lead);
        const canTorp = lead && capsT.canTorp && (this.torpAmmo ?? 0) > 0 && !(this.torpReloadTimer > 0);
        if (this.altFire(lead)) {
          if (!this.chargeAlt(lead, 'mouse')) this.game.audio?.play?.('GUI_Button_Press_2_SFX');
        } else if (capsT?.ionAlt && this.flightInput?.sFoils !== false) {
          this.fireTorpPulse = 0.12;
          this.fireTorpDumbfire = true;
        } else if (canTorp && this.flightInput?.sFoils !== false) {
          const hasLock = this.torpedoLockTimer >= 2.0 && this.battlefrontTarget && !this.battlefrontTarget.dead;
          this.fireTorpPulse = 0.25;
          this.fireTorpDumbfire = !hasLock;
          if (hasLock) this.torpedoLockTimer = 0;
          sbfLog('Weapons', hasLock ? 'launched Homing Torpedo' : 'launched Dumbfire Torpedo', { targetId: this.battlefrontTarget?.id || null });
        } else {
          this.game.audio?.play?.('GUI_Button_Press_2_SFX');
        }
      }
      if (e.button === 1 && this.ctl?.battlefront) {
        e.preventDefault();
        this.freeLookHeld = true;
      }
      if (this.ctl?.battlefront && document.pointerLockElement !== this.r.dom) {
        try {
          const p = this.r.dom.requestPointerLock?.();
          if (p && p.catch) p.catch(() => {});
        } catch {}
      }
      return;
    }
    if (this.world?.starfighterMode) return;
    if (this.track?.on) {
      this.track.relock();
      return;
    }
    const m = this.mouse;
    m.x = e.clientX;
    m.y = e.clientY;
    if (bothButtonsRotate() && (e.buttons & 3) === 3 && !this.placing) {
      this.drag = null;
      this.pendingCommand = null;
      this.endMoveDrag();
      this.turnDrag = { x: m.x };
      return;
    }
    // The camera turn / tilt drag (Ctrl + middle by default) only takes over once the mouse moves, so a click on its
    // button still does what that button does.
    const orbit = this.placing ? 0 : mouseBind(e, 'CAMERA_ORBIT');
    this.ctrlTurn = orbit ? { x: m.x, y: m.y, bit: orbit, button: e.button } : null;
    if (orbit && e.button === 1) e.preventDefault();
    if (this.placing) {
      if (e.button === 0 && !this.placing.dragging && (this.placing.list.length > 1 || globalThis.reinforceTurn !== false)) {
        const g = this.r.pickGround(m.x, m.y);
        if (g) this.placing.press = { sx: m.x, sy: m.y, x: g.x, y: g.y };
      } else if (e.button === 0) this.finishPlacing(m.x, m.y);
      else this.cancelPlacing();
      return;
    }
    if (e.button === 0) {
      if (ARMED_ORDERS.has(this.armed)) {
        if (this.armed !== 'guard') this.arm(null);
        return;
      }
      if (this.armed) {
        if (this.runArmed(m.x, m.y, e.detail >= 2) && !e.shiftKey && this.armed !== 'waypoint') this.arm(null);
        return;
      }
      const fix = this.repairTarget(m.x, m.y);
      if (fix) {
        this.game.command({ c: 'repair', t: this.hover.id, hp: this.hover.hardpoints.indexOf(fix) });
        this.say(this.player.faction, 'SFXEvent_HUD_Repairing');
        return;
      }
      this.drag = { x0: m.x, y0: m.y, x1: m.x, y1: m.y, box: false, shift: e.shiftKey };
    } else if (e.button === 2) {
      if (ARMED_ORDERS.has(this.armed)) {
        if (this.runArmed(m.x, m.y, e.detail >= 2) && !e.shiftKey && this.armed !== 'attackmove') this.arm(null);
        return;
      }
      if (this.armed) {
        this.arm(null);
        return;
      }
      this.pendingCommand = { x: m.x, y: m.y, ctrl: e.ctrlKey, shift: e.shiftKey || e.altKey, fast: this.rightTwice.hit(m.x, m.y) };
      const movers = this.mine().filter(s => !s.dead && (s.isSquad || s.isMobile)),
        g = this.r.pickGround(m.x, m.y),
        h = this.pick(m.x, m.y);
      if (globalThis.lineMove !== false && movers.length > 1 && g && !(h && h.player.id >= 0 && h.player.team !== this.player.team))
        this.moveDrag = { sx: m.x, sy: m.y, a: { x: g.x, y: g.y }, movers, on: false, perm: 0, ghosts: [] };
      else if (movers.length === 1 && !movers[0].isSquad && g) {
        const own = h && (h.squad || h);
        this.moveDrag = { sx: m.x, sy: m.y, a: { x: g.x, y: g.y }, movers, on: false, perm: 0, ghosts: [], single: true, turn: own === movers[0] };
      }
    } else if (e.button === 1) {
      e.preventDefault();
      // A double tap of the middle button puts the camera back to its starting angle, as in the original game.
      if (this.midTwice.hit(m.x, m.y)) this.resetAngle();
      else if (!orbit) this.panDrag = { x: m.x, y: m.y };
    }
  }

  // Turns and tilts the camera back to where the battle started it, keeping the zoom and the spot it looks at.
  resetAngle() {
    const rig = this.r.rig,
      h = rig.home;
    if (!h) return;
    this.turnDrag = this.panDrag = null;
    rig.yaw = h.yaw;
    rig.pitch = h.pitch;
    rig.clamp();
  }

  mouseMove(e) {
    if (this.game.controlsLocked) return;
    const m = this.mouse;
    if (this.r.chase?.on) {
      if (this.ctl?.battlefront) {
        if (this.sfMenuUp()) return;
        if (this.freeLookHeld) this.r.chase.freeLook(e.movementX || 0, e.movementY || 0);
        else (this.flightInput ||= new PlayerFlightInput()).onMouseMove(e.movementX || 0, e.movementY || 0);
      } else {
        this.r.chase.look(e.movementX || 0, e.movementY || 0);
      }
      return;
    }
    if (this.track?.on) {
      const rig = this.r.rig;
      rig.yaw -= (e.movementX || 0) * TRACK_LOOK;
      rig.pitch = Math.min(1.5, Math.max(-1.5, rig.pitch + (e.movementY || 0) * TRACK_LOOK));
      return;
    }
    if (this.panDrag) {
      const k = (this.r.rig.dist / this.r.height) * 1.1;
      // the middle drag moves the camera the way the mouse goes
      this.r.rig.pan((e.clientX - this.panDrag.x) * k, -(e.clientY - this.panDrag.y) * k);
      this.panDrag.x = e.clientX;
      this.panDrag.y = e.clientY;
    }
    if (
      this.ctrlTurn &&
      !this.turnDrag &&
      e.buttons & this.ctrlTurn.bit &&
      Math.abs(e.clientX - this.ctrlTurn.x) + Math.abs(e.clientY - this.ctrlTurn.y) > 5
    ) {
      this.pendingCommand = null;
      this.endMoveDrag();
      this.drag = this.panDrag = null;
      this.turnDrag = { x: e.clientX, y: e.clientY, tilt: true, button: this.ctrlTurn.button };
    }
    if (this.turnDrag) {
      this.r.rig.yaw -= (e.clientX - this.turnDrag.x) * TURN_DRAG;
      this.turnDrag.x = e.clientX;
      if (this.turnDrag.tilt) {
        this.r.rig.tilt((e.clientY - this.turnDrag.y) * TURN_DRAG);
        this.turnDrag.y = e.clientY;
      }
    }
    m.x = e.clientX;
    m.y = e.clientY;
    m.moved = true;
    if (this.drag) {
      this.drag.x1 = m.x;
      this.drag.y1 = m.y;
      if (Math.abs(m.x - this.drag.x0) + Math.abs(m.y - this.drag.y0) > 8) this.drag.box = true;
    }
  }

  mouseUp(e) {
    if (this.game.controlsLocked) return;
    if (e.button === 1) this.freeLookHeld = false;
    if (this.direct && e.button === 2 && this.altCharge?.by === 'mouse') this.releaseAlt();
    if (this.direct && e.button === 0) {
      this.fireHeld = false;
      return;
    }
    if (e.button === 1) this.panDrag = null;
    if (e.button === this.ctrlTurn?.button) this.ctrlTurn = null;
    if (this.turnDrag?.tilt ? e.button === this.turnDrag.button : (e.button === 0 || e.button === 2) && this.turnDrag) {
      this.turnDrag = null;
      return;
    }
    if (e.button === 2 && this.moveDrag) {
      const md = this.moveDrag;
      this.endMoveDrag();
      if (md.on) {
        this.pendingCommand = null;
        const h = md.single ? this.pick(e.clientX, e.clientY) : null;
        if (h && !h.dead && h.player.id >= 0 && h.player.team !== this.player.team && !h.isPad) this.commandAt(e.clientX, e.clientY, false);
        else this.finishMoveDrag(md, e.ctrlKey);
        return;
      }
    }
    if (e.button === 2 && this.pendingCommand) {
      const p = this.pendingCommand;
      this.pendingCommand = null;
      this.commandAt(p.x, p.y, p.ctrl, p.shift, p.fast);
      return;
    }
    if (e.button === 0 && this.placing && this.placing.press) {
      this.finishPlacing(e.clientX, e.clientY);
      if (this.placing) this.placing.press = null;
      return;
    }
    if (e.button === 0 && this.placing && this.placing.dragging) {
      this.placing.dragging = false;
      if (e.target === this.r.dom) this.finishPlacing(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0 || !this.drag) return;
    const d = this.drag;
    this.drag = null;
    if (d.box) {
      const x0 = Math.min(d.x0, d.x1),
        x1 = Math.max(d.x0, d.x1),
        y0 = Math.min(d.y0, d.y1),
        y1 = Math.max(d.y0, d.y1);
      const hits = [];
      for (const s of this.world.selectables()) {
        if (s.player !== this.player || !(s.isSquad || s.isMobile)) continue;
        const p = this.screenOf(s);
        if (!p.behind && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) hits.push(s);
      }
      this.select(hits, d.shift);
    } else {
      const hit = this.pick(d.x0, d.y0);
      const now = performance.now();
      if (hit && hit.player === this.player && now - this.lastClick.t < 350 && this.lastClick.type === hit.type) {
        const same = [];
        for (const s of this.world.selectables()) {
          if (s.player !== this.player || s.type !== hit.type) continue;
          const p = this.screenOf(s);
          if (!p.behind && p.x >= 0 && p.x <= this.r.width && p.y >= 0 && p.y <= this.r.height) same.push(s);
        }
        this.select(same, false);
      } else if (!hit) this.select([], d.shift);
      else if (this.canSelect(hit)) this.select([hit], d.shift);
      this.lastClick = { t: now, type: hit ? hit.type : null };
    }
  }

  keyDown(e) {
    if (this.hangarPicker?.visible) {
      // (the Hangar has the keys, but Escape still opens the menu)
      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        this.game.toggleMenu();
      }
      return;
    }
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const game = this.game;
    if (
      e.code === 'Escape' &&
      (game.controlsLocked || game.tacticalCinematics?.on || game.tacticalMovies?.active) &&
      (game.scripts ? game.scripts.storyEscape() : !!game.storyEscape?.())
    ) {
      e.preventDefault();
      return;
    }
    if (game.controlsLocked) return;
    if (this.sfMenuUp()) {
      if (e.code === 'Escape') game.toggleMenu();
      return;
    }
    this.keys.add(e.code);
    if (game.setup.attract) return;
    // A Starfighter phase cutscene is only this page's camera: Escape, Space or Enter skips it back to the cockpit
    // (not in multiplayer, where every pilot comes out of it at the same moment).
    if (this.sfCutscene?.left > 0 && this.canSkipSfCutscene() && (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      this.keys.delete(e.code);
      // (a key held from before it started does not skip it either)
      if (!e.repeat && this.sfSkipReady()) this.sfCutscene.left = 0.001;
      return;
    }
    if (e.code === 'F2') {
      e.preventDefault();
      game.toggleBenchmark();
      return;
    }
    // In a Starfighter battle none of the RTS's keys do anything, in flight or out of it (the flight keys, Escape, pause
    // and chat are its own).
    const flightOnly = !!this.world?.starfighterMode;
    if (flightOnly && (RTS_BROWSER_KEYS.some(id => pressed(e, id)) || groupKey(e)?.assign)) e.preventDefault();
    if (!flightOnly && (pressed(e, 'DROID_ADVISOR') || pressed(e, 'MISSION_HOLOCRON'))) {
      e.preventDefault();
      if (pressed(e, 'DROID_ADVISOR')) game.advisor?.openLog();
      else game.advisor?.openHolocron();
      return;
    }
    // A multiplayer battle cannot pause: in a Starfighter battle the pause key shows the scoreboard while it is held.
    if ((game.lock || game.sfNet) && this.world?.starfighterMode && (pressed(e, 'PAUSE') || (this.ctl?.battlefront && spacePauses(e)))) {
      e.preventDefault();
      this.liveScoreKey = e.code;
      this.holdLiveScoreboard('key', true);
      return;
    }
    if (this.ctl?.battlefront && (spacePauses(e) || pressed(e, 'PAUSE'))) {
      e.preventDefault();
      game.togglePause();
      return;
    }
    const squadCam = pressed(e, 'SQUAD_CAM');
    if (!flightOnly && (squadCam || pressed(e, 'BATTLE_CAM'))) {
      e.preventDefault();
      const pick = this.selection.find(s => !s.dead);
      if (this.track?.on && this.track.whole !== squadCam) this.track.start(squadCam);
      else if (!game.cine.on && (this.following || pick)) {
        if (this.following) this.endTrack();
        else this.startTrack(pick, squadCam);
      } else if (!squadCam) game.cine.toggle();
      return;
    }
    if (game.cine.on) {
      if (e.code === 'Escape' && !game.cine.sequence) game.cine.stop();
      else if (pressed(e, 'PAUSE')) game.togglePause();
      return;
    }
    if (e.code === 'Escape' && this.track?.on) {
      this.endTrack();
      return;
    }
    if (e.code === 'Escape' && this.placing) {
      this.cancelPlacing();
      return;
    }
    // Starfighter testing hotkeys: single player only, and only with ?sfdev in the address.
    if (this.world?.starfighterMode && !this.game.lock && !this.game.sfThread && !this.game.setup?.sfNet && !this.game.setup?.net && !this.world.winner && SF_DEV_KEYS) {
      const sf = this.world.starfighterMode;
      const mySt = sf.teamState?.get(this.player?.team?.id);
      const enSt = mySt && sf.otherTeam(mySt);
      if (e.code === 'F6' && mySt && enSt) {
        e.preventDefault();
        if (sf.kind === 'flash_action') {
          if (sf.phase === 'dogfight' || sf.attackerTeamIdx !== mySt.index) {
            sf.beginOffense(mySt.index);
          } else if (enSt.frigates.some(f => f && !f.dead)) {
            for (const f of [...enSt.frigates]) {
              if (f && !f.dead) this.world.damage(f, f.maxHealth * 10 + 99999, { from: this.player, shields: false });
            }
          } else if (enSt.flagship && !enSt.flagship.dead) {
            this.world.damage(enSt.flagship, enSt.flagship.maxHealth * 10 + 99999, { from: this.player, shields: false });
          } else {
            sf.beginOffense(mySt.index);
          }
        } else if (sf.kind === 'deep_strike') {
          // Wins the current phase's objective (the last one: the target).
          const def = sf.deepStrikeSides().def,
            t = def?.target;
          if (sf.dsPhase === 1 || sf.variant === 'convoy') {
            for (const c of sf.deepStrikeShips()) this.world.damage(c, c.maxHealth * 10 + 99999, { from: this.player, shields: false });
          } else if (sf.dsPhase === 2) {
            for (const h of t?.sfSystems || []) if (h.alive) this.world.destroyHardpoint(t, h, this.player);
          } else if (t && !t.dead) this.world.damage(t, t.maxHealth * 10 + 99999, { from: this.player, shields: false });
        } else {
          // Fleet Battle: the enemy loses 50 tickets.
          enSt.tickets = Math.max(1, (enSt.tickets ?? 0) - 50);
        }
        return;
      }
      if (e.code === 'F7' && mySt) {
        e.preventDefault();
        const atkSt = sf.attackerTeamIdx >= 0 ? sf.teamState.get(sf.teams[sf.attackerTeamIdx]?.id) : mySt;
        sf.activeEvent = null;
        sf.triggerBomberStrikeEvent(atkSt || mySt);
        return;
      }
      if (e.code === 'F8') {
        e.preventDefault();
        sf.awardBP(this.player, 3000, 'DEV TEST BP');
        return;
      }
      if (e.code === 'F9' && mySt) {
        e.preventDefault();
        sf.declareVictory(mySt);
        return;
      }
      if (e.code === 'F10' && enSt) {
        e.preventDefault();
        sf.declareVictory(enSt);
        return;
      }
    }
    if (!flightOnly && pressed(e, 'DIRECT_CONTROL')) {
      const canPossess =
        this.ctl?.battlefront ||
        (this.game.setup?.spaceBattlefront &&
          this.selection.some(s => !s.dead && s.player === this.player && (s.isSquad ? s.fighters.length > 0 : s.isFighter)));
      if (canPossess) {
        const now = performance.now();
        if (now - (this.lastPossessAt || 0) < 900) return;
        this.lastPossessAt = now;
        this.togglePossession();
        return;
      }
      this.toggleDirect();
      return;
    }
    // (pressed() matches a key's modifiers itself, so a flight key rebound to a Ctrl or Alt combination works)
    if (this.ctl?.battlefront) {
      // (the Starfighter modes' cinematic cameras: hold their key, then a digit; a digit alone stays a wingman order)
      if (this.world?.starfighterMode) {
        if (pressed(e, 'FLIGHT_CINEMA')) return;
        const d = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
        if (d && held(this.keys, 'FLIGHT_CINEMA')) {
          this.cinemaShot(+d[1]);
          return;
        }
      }
      if (pressed(e, 'FLIGHT_CAMERA')) {
        const fi = (this.flightInput ||= new PlayerFlightInput());
        fi.toggleCameraMode(!!this.world?.starfighterMode);
        if (this.r.chase) this.r.chase.mode = fi.cameraMode;
        return;
      }
      // (the Starfighter modes' only: elsewhere the key is free for what the RTS gives it)
      if (this.world?.starfighterMode && pressed(e, 'FLIGHT_HERO_ABILITY')) {
        this.heroAbilityKey();
        return;
      }
      if (pressed(e, 'FLIGHT_SFOILS')) {
        const lead = this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
        if (!shipHasSFoils(lead)) return;
        const now = performance.now();
        // (and not while the S-foils are still moving: a clip turned back partway jumps on some models)
        if (now - (this.lastSFoilAt || 0) < 2200 || lead?.foilsMoving?.()) return;
        this.lastSFoilAt = now;
        (this.flightInput ||= new PlayerFlightInput()).toggleSFoils();
        return;
      }
      if (pressed(e, 'FLIGHT_INVERT')) {
        const inv = (this.flightInput ||= new PlayerFlightInput()).toggleInvertPitch();
        this.game.message(inv ? 'PITCH · INVERTED' : 'PITCH · STANDARD', 'good');
        return;
      }
      if (pressed(e, 'FLIGHT_TARGET')) {
        const lead = this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
        if (lead) this.targetAhead(lead);
        return;
      }
      if (pressed(e, 'FLIGHT_NEAREST')) {
        const lead = this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
        const picked = lead && this.findNearestEnemyFighter(lead);
        if (picked) {
          this.battlefrontTarget = picked;
          this.battlefrontTargetHp = null;
          this.torpedoLockTimer = 0;
          sbfLog('Targeting', `locked nearest enemy ${picked.type?.name || picked.id}`);
        }
        return;
      }
      if (pressed(e, 'FLIGHT_TARGET_ATTACKER')) {
        const lead = this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
        if (!lead) return;
        this.noteAttacker(lead);
        const picked = this.attackers.find(u => this.canLockTarget(u, lead));
        if (picked) {
          this.battlefrontTarget = picked;
          this.battlefrontTargetHp = this.pickHardpointNearAim(lead, picked);
          this.torpedoLockTimer = 0;
          sbfLog('Targeting', `locked attacker ${picked.type?.name || picked.id}`);
        }
        return;
      }
      if (pressed(e, 'FLIGHT_TARGET_CYCLE')) {
        const lead = this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
        if (lead) this.cycleTarget(lead);
        return;
      }
      if (pressed(e, 'FLIGHT_HARDPOINT')) {
        this.cycleBattlefrontHardpoint();
        return;
      }
      if (pressed(e, 'FLIGHT_WING_ATTACK')) {
        this.setWingmanDirective('ATTACK MY TARGET', 1);
        return;
      }
      if (pressed(e, 'FLIGHT_WING_COVER')) {
        this.setWingmanDirective('COVER ME', 2);
        return;
      }
      if (pressed(e, 'FLIGHT_WING_FORM')) {
        this.setWingmanDirective('FORM UP', 3);
        return;
      }
      if (pressed(e, 'FLIGHT_WING_SPACING')) {
        this.cycleWingmanSpacing();
        return;
      }
      if (pressed(e, 'FLIGHT_WING_FORMATION')) {
        this.cycleWingmanFormation();
        return;
      }
      if (pressed(e, 'FLIGHT_SQUAD_PREV')) {
        this.hopBattlefrontSquadron(-1);
        return;
      }
      if (pressed(e, 'FLIGHT_SQUAD_NEXT')) {
        this.hopBattlefrontSquadron(1);
        return;
      }
      if (pressed(e, 'FLIGHT_CONTROLS')) {
        this.showBattlefrontControls = !this.showBattlefrontControls;
        return;
      }
      if (pressed(e, 'FLIGHT_HUD')) {
        this.hideBattlefrontHud = !this.hideBattlefrontHud;
        if (typeof document !== 'undefined') document.body.classList.toggle('sbf-hud-hidden', this.hideBattlefrontHud);
        sbfLog('HUD', this.hideBattlefrontHud ? 'HUD hidden' : 'HUD visible');
        return;
      }
      if (pressed(e, 'FLIGHT_LEVEL')) {
        (this.flightInput ||= new PlayerFlightInput()).joyX = 0;
        this.flightInput.joyY = 0;
        this.levelTimer = 2.0;
        sbfLog('FlightInput', 'auto-leveling ship upright');
        return;
      }
      // (the held flight keys are read each frame; here they only keep the key from anything else)
      if (HELD_FLIGHT.some(id => pressed(e, id)) || spacePauses(e)) return;
    }
    if (pressed(e, 'DIRECT_VIEW') && this.direct && !this.ctl?.battlefront) {
      this.toggleChase();
      return;
    }
    if (!flightOnly && pressed(e, 'TOGGLE_HUD')) {
      document.body.classList.toggle('hud-hidden');
      return;
    }
    if (e.code === 'Escape' && this.direct) {
      if (this.world?.starfighterMode) game.toggleMenu();
      else this.releaseDirect();
      return;
    }
    if (game.menus && game.menus.open) {
      if (e.code === 'Escape') game.toggleMenu();
      return;
    }
    if ((game.lock || game.sfNet) && pressed(e, 'INITIATE_CHAT')) {
      e.preventDefault();
      game.openChat();
      return;
    }
    if (e.code === 'Escape') {
      if (flightOnly) game.toggleMenu();
      else if (this.armed) this.arm(null);
      else if (this.selection.length) this.select([]);
      else game.toggleMenu();
      return;
    }
    if (pressed(e, 'PAUSE')) {
      game.togglePause();
      return;
    }
    if (flightOnly) return;
    // Two battle speeds (ours): normal and fast forward, as the fast forward button.
    if (pressed(e, 'SPEED_UP')) {
      game.setSpeed(FAST_FORWARD);
      return;
    }
    if (pressed(e, 'SPEED_DOWN')) {
      game.setSpeed(1);
      return;
    }
    if (pressed(e, 'STOP')) {
      this.stop();
      return;
    }
    for (let n = 1; n <= 5; n++)
      if (pressed(e, 'ABILITY_' + n)) {
        this.useAbilityAt(n);
        return;
      }
    if (pressed(e, 'SUPER_WEAPON')) {
      this.bar?.bWeapon?.click();
      return;
    }
    if (pressed(e, 'PLACE_BEACON')) {
      this.bar?.bPing?.click();
      return;
    }
    if (pressed(e, 'REINFORCE')) {
      this.bar?.bReinforce?.click();
      return;
    }
    if (pressed(e, 'RETREAT')) {
      this.bar?.bRetreat?.click();
      return;
    }
    if (pressed(e, 'SELECT_ALL')) {
      e.preventDefault();
      this.select(this.world.selectables().filter(s => s.player === this.player && (s.isSquad || s.isMobile) && this.canSelect(s)));
      return;
    }
    if (pressed(e, 'SELECT_LIKE')) {
      e.preventDefault();
      const h = this.hover;
      if (h && !h.dead && h.player === this.player) {
        const same = [];
        for (const s of this.world.selectables()) {
          if (s.player !== this.player || s.type !== h.type) continue;
          const p = this.screenOf(s);
          if (!p.behind && p.x >= 0 && p.x <= this.r.width && p.y >= 0 && p.y <= this.r.height) same.push(s);
        }
        this.select(same, true);
      }
      return;
    }
    const armKey = ORDER_KEYS.find(([id]) => pressed(e, id))?.[1];
    if (armKey) {
      this.arm(this.armed === armKey ? null : armKey);
      return;
    }
    const home = pressed(e, 'CAMERA_HOME');
    if (home || pressed(e, 'CAMERA_RESET')) {
      e.preventDefault();
      const rig = this.r.rig,
        h = rig.home;
      if (h) {
        if (home) {
          this.following = null;
          rig.x = h.x;
          rig.y = h.y;
        }
        rig.dist = h.dist;
        rig.yaw = h.yaw;
        rig.pitch = h.pitch;
        rig.fovH = h.fovH;
        rig.clamp();
      }
      return;
    }
    const group = groupKey(e);
    if (group) {
      const n = group.n;
      if (group.assign) {
        e.preventDefault();
        this.groups.set(n, this.selection.slice());
        this.game.message(`Group ${n} set`);
      } else {
        const g = (this.groups.get(n) || []).filter(s => !s.dead);
        if (g.length) {
          const same = g.length === this.selection.length && g.every(s => this.selection.includes(s));
          this.select(g, false);
          if (same) {
            let x = 0,
              y = 0;
            for (const s of g) {
              x += s.x;
              y += s.y;
            }
            this.r.rig.x = x / g.length;
            this.r.rig.y = y / g.length;
          }
        }
      }
    }
  }

  mine() {
    return this.selection.filter(s => s.player === this.player && !s.dead);
  }

  pingTarget(e, hp, color) {
    const at = { x: e.x, y: e.y, z: e.isSquad ? (e.fighters[0] ? e.fighters[0].z : 40) : e.z };
    if (hp) hp.worldPos(at);
    this.pings.push({ x: at.x, y: at.y, z: at.z, t: 0, color, r: 50 });
  }

  voiceOf(list) {
    const s = list[0];
    this.speaker = s || null;
    return s ? (s.isSquad ? s.fighters[0]?.type : s.type) : null;
  }

  speak(name) {
    const A = this.game.audio;
    return A.playVoice ? A.playVoice(this.speaker, name) : A.play(name);
  }

  say(voice, ...keys) {
    if (!voice) return;
    for (const k of keys) {
      const ev = voice.str(k);
      if (ev && this.speak(ev)) return;
    }
  }

  sayMove(mine, x, y, attackMove) {
    const voice = this.voiceOf(mine);
    if (attackMove) return this.say(voice, 'SFXEvent_Attack');
    const inField = kind => this.game.world.fields?.some(f => f[kind] && (x - f.x) ** 2 + (y - f.y) ** 2 < f.r * f.r);
    const remark = inField('asteroid')
      ? voice?.str('SFXEvent_Move_Into_Asteroid_Field')
      : inField('nebula')
        ? voice?.str('SFXEvent_Move_Into_Nebula')
        : '';
    if (remark && this.speak(remark)) return;
    const u = mine[0];
    if (mine.length > 1) return this.say(voice, 'SFXEvent_Fleet_Move', 'SFXEvent_Group_Move', 'SFXEvent_Move');
    let d = Math.atan2(y - u.y, x - u.x) - u.heading;
    d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    if (d > 2.2 && !u.isSquad) return this.say(voice, 'SFXEvent_Move_Opposite', 'SFXEvent_Move');
    this.say(voice, 'SFXEvent_Move');
  }

  sayAttack(mine, hardpoint) {
    const voice = this.voiceOf(mine);
    if (voice && hardpoint) {
      const t = voice.tuples('SFXEvent_Attack_Hardpoint').find(x => x[0].toUpperCase() === hardpoint.kind);
      if (t && t[1] && this.speak(t[1])) return;
    }
    this.say(voice, 'SFXEvent_Attack');
  }

  stop() {
    const mine = this.mine();
    if (mine.length) this.game.command({ c: 'stop', u: ids(mine) });
    this.arm(null);
    this.say(this.voiceOf(mine.filter(s => s.isSquad || s.isMobile)), 'SFXEvent_Stop');
  }

  startTrack(e, whole) {
    this.following = e;
    (this.track ||= new TrackCam(this.r.dom, () => this.endTrack())).start(whole);
    if (!this.r.rig.free) this.trackPitch = this.r.rig.pitch;
    this.r.rig.free = true;
  }

  endTrack() {
    if (!this.direct) this.following = null;
    this.track?.stop();
    const rig = this.r?.rig;
    if (!rig?.free) return;
    rig.free = false;
    rig.z = 0;
    rig.pitch = this.trackPitch ?? rig.pitch;
    rig.tilt(0);
    rig.clamp();
  }

  togglePossession(forceEntity = null) {
    if (this.direct && !forceEntity) {
      if (this.world?.starfighterMode) return; // Cockpit-only Starfighter Space Battle mode: no RTS exit
      return this.releaseDirect();
    }
    if (!forceEntity && !this.game.setup?.spaceBattlefront) {
      this.game.message('Turn on Squadron piloting in Skirmish Advanced Settings to pilot fighters', 'bad');
      return;
    }
    const e =
      forceEntity ||
      this.selection.find(s => !s.dead && s.player === this.player && (s.isSquad ? s.fighters.length > 0 : s.isFighter));
    if (!e) {
      this.game.message('Select one of your starfighter squadrons to pilot', 'bad');
      return;
    }
    this.cancelPlacing();
    this.arm(null);
    const D = directState();
    D.battlefront = true;
    if (this.game.lock) {
      // The battle takes control (and makes this craft ours to fly) when our first bfSteer lands; see applyDirect.
      this.lockDirect = D;
      this.mpSteerKey = '';
      this.mpSteerAt = 0;
    } else {
      e.setOrder({ kind: 'idle' });
      e.direct = D;
    }
    const fi = (this.flightInput ||= new PlayerFlightInput());
    fi.reset();
    const leadInit = e.isSquad ? e.fighters.find(f => !f.dead) : e;
    const lockedInRts = !!leadInit?.abilities?.some(a => a.active && a.def.kind === 'SPOILER_LOCK');
    fi.sFoils = !lockedInRts;
    D.sFoils = fi.sFoils;
    this.endTrack();
    this.direct = e;
    this.following = e;
    this.select([]);
    const lead = e.isSquad ? e.fighters.find(f => !f.dead) : e;
    if (lead) {
      // Smooth takeover: keep the ship's current pitch/roll for 1.0s, then gently auto-right over 1.6s
      // (cancelled immediately if the player moves mouse, A/D, or controller stick).
      this.takeoverGrace = 1.0;
      this.takeoverAutoRight = 1.6;
      if (!this.game.lock) {
        lead.sfPiloted = true;
        this.world.setPossessed ? this.world.setPossessed(this.player, lead.id) : (this.world.possessedEntityId = lead.id);
      }
      const C = (this.r.chase ||= new ChaseView(this.r.dom));
      C.onLost = () => {
        if (this.world?.starfighterMode) return;
        if (this.ctl?.battlefront) this.releaseDirect();
        else C.exit();
      };
      C.mode = fi.cameraMode;
      // If the fighter is currently in hyperspace (scale 1e-4 until shown), defer full C.enter until hyperspace finishes.
      this.sfNeedChaseEnter = !!lead.hyper;
      if (!lead.hyper) C.enter(lead.x, lead.y, lead.z, lead.hitRadius, lead.heading, 55, lead.obj, lead.scale);
      C.prewarmCockpit(lead.type?.name || '');
      const caps = starfighterCapabilities(lead);
      this.torpAmmo = caps.torpMax;
      this.battlefrontTarget = null;
      this.battlefrontTargetHp = null;
      this.torpedoLockTimer = 0;
      this.torpReloadTimer = 0;
      this.fireTorpPulse = 0;
      this.altCharge = null;
      this.wingmanDirective = 'ENGAGE AT WILL';
      this.wingmanSpacingLabel = 'REGULAR';
      this.wingmanFormationLabel = 'DAGGERS';
      this.possessedLeadId = lead.id;
      this.spottedHostileIds = new Set();
      this.lastSpotAlertAt = 0;
      this.showBattlefrontControls = false;
      const initMfd = {
        fighter: lead,
        target: null,
        world: this.world,
        throttle: fi.throttle,
        afterburner: fi.afterburner,
        sFoils: fi.sFoils,
        hasSFoils: caps.hasSFoils,
        hasAutoTurret: caps.hasAutoTurret,
        canTorp: caps.canTorp,
        ordnanceKind: caps.ordnanceKind,
        torpedoLock: 0,
        torpAmmo: this.torpAmmo,
        wingmanMode: 0,
        wingmanOrder: this.wingmanDirective,
        wingmanFormation: this.wingmanFormationLabel,
        wingmanSpacing: this.wingmanSpacingLabel
      };
      // Seed initial flight pose & HUD state immediately so entering 1st-person while PAUSED renders cockpit + HUD right away.
      C.setFlightPose(
        lead.x,
        lead.y,
        lead.z,
        lead.heading,
        lead.pitch || 0,
        lead.roll || 0,
        fi.cameraMode,
        fi.throttle,
        0,
        0,
        0,
        0,
        lead.type?.name || '',
        lead.speed || 0,
        initMfd
      );
      this.lastHudState = {
        width: this.r.width,
        height: this.r.height,
        camera: this.r.camera,
        world: this.world,
        fighter: lead,
        flightInput: fi,
        target: null,
        targetHp: null,
        torpedoLock: 0,
        torpAmmo: this.torpAmmo,
        torpReload: 0,
        canTorp: caps.canTorp,
        hasSFoils: caps.hasSFoils,
        hasAutoTurret: caps.hasAutoTurret,
        wingmanMode: 0,
        wingmanOrder: this.wingmanDirective,
        wingmanFormation: this.wingmanFormationLabel,
        wingmanSpacing: this.wingmanSpacingLabel,
        paused: !!this.game.paused,
        showControls: false,
        hideHud: false
      };
      if (typeof document !== 'undefined') document.body.classList.add('sbf-flight');
      (this.battlefrontHud ||= new BattlefrontHUD()).show(true);
      sbfLog('Possession', `possessed ${lead.type?.name || 'fighter'} (id=${lead.id})`, { squadId: e.id, mode: fi.cameraMode });
    }
  }

  lockNearestBattlefrontTarget() {
    const e = this.direct;
    const lead = e && (e.isSquad ? e.fighters.find(f => !f.dead) : e);
    if (!lead) return;
    const cone = (15 * Math.PI) / 180;
    let best = null,
      bestDist = Infinity;
    const consider = u => {
      if (!u || u.dead || u.player.id < 0 || u.player.team === this.player.team) return;
      if (this.world.viewerSees && !this.world.viewerSees(u)) return;
      if (!this.world.inCone(lead, u.x, u.y, u.z || 0, cone, cone, Infinity)) return;
      const d = (u.x - lead.x) ** 2 + (u.y - lead.y) ** 2 + ((u.z || 0) - (lead.z || 0)) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = u;
      }
    };
    for (const u of this.world.units) consider(u);
    for (const q of this.world.squads) for (const f of q.fighters) consider(f);
    this.battlefrontTarget = best;
    this.battlefrontTargetHp = null;
    this.torpedoLockTimer = 0;
    sbfLog('Target', best ? `locked ${best.type?.name || 'unit'} (id=${best.id})` : 'no enemy in 15-deg forward cone');
  }

  targetableHardpointsOf(t) {
    // A Fleet Battle ship's hardpoints are no target (sfNoHp): it is aimed at, and hit, as one hull.
    if (!t || t.dead || t.isFighter || t.sfNoHp || !t.hardpoints || !t.hardpoints.length) return [];
    const dest = t.hardpoints.filter(hp => hp.alive && hp.targetable && hp.destroyable);
    return dest.length ? dest : t.hardpoints.filter(hp => hp.alive && hp.targetable);
  }

  // Target Ahead (T, a controller's LT): what the nose is on is locked, every time. A hardpoint the aim is on, with its
  // ship; else a ship whose hull the aim crosses, the nearest; else what is ahead or the nearest enemy, as before.
  targetAhead(lead) {
    const on = this.aimedAt(lead);
    const picked = on?.u || this.findTargetInFront(lead) || this.findNearestEnemyFighter(lead);
    if (!picked) return;
    this.battlefrontTarget = picked;
    this.battlefrontTargetHp = on ? on.hp : this.pickHardpointNearAim(lead, picked);
    this.torpedoLockTimer = 0;
    sbfLog('Targeting', `locked target ${picked.type?.name || picked.id}`, { hp: this.battlefrontTargetHp?.kind || null, aimed: !!on });
  }

  // What the nose points at: { u, hp } for a lockable unit's hardpoint within AIM_HP_REACH of the aim line, or { u, hp:
  // null } for a unit whose body (AIM_BODY of its drawn radius) the line crosses; the nearest along the line wins.
  aimedAt(lead) {
    const cp = Math.cos(lead.pitch || 0),
      fx = Math.cos(lead.heading) * cp,
      fy = Math.sin(lead.heading) * cp,
      fz = Math.sin(lead.pitch || 0),
      wp = { x: 0, y: 0, z: 0 };
    // (how far from the aim line a point is, and how far along it; null behind or out of reach)
    const line = (x, y, z) => {
      const dx = x - lead.x,
        dy = y - lead.y,
        dz = z - (lead.z || 0),
        along = dx * fx + dy * fy + dz * fz;
      if (along < 1 || along > AIM_REACH) return null;
      return { along, off: Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along)) };
    };
    let best = null;
    for (const u of this.world.units) {
      if (!this.canLockTarget(u, lead)) continue;
      const r = Math.max(u.visualRadius || 0, u.hitRadius || 0);
      const c = line(u.x, u.y, u.z || 0);
      if (!c || c.off > r + AIM_HP_REACH) continue;
      // (on one unit, the hardpoint nearest the aim line; else its body, if the line crosses it)
      let mine = null;
      for (const hp of this.targetableHardpointsOf(u)) {
        if (typeof hp.worldPos !== 'function') continue;
        hp.worldPos(wp);
        const h = line(wp.x, wp.y, wp.z || 0);
        if (h && h.off <= AIM_HP_REACH && (!mine || h.off < mine.off)) mine = { u, hp, along: h.along, off: h.off };
      }
      if (!mine && c.off <= r * AIM_BODY) mine = { u, hp: null, along: c.along };
      if (mine && (!best || mine.along < best.along)) best = mine;
    }
    return best;
  }

  pickHardpointNearAim(lead, t, maxDeg = 24) {
    const list = this.targetableHardpointsOf(t);
    if (!list.length || !lead) return null;
    const cp = Math.cos(lead.pitch || 0);
    const fx = Math.cos(lead.heading) * cp,
      fy = Math.sin(lead.heading) * cp,
      fz = Math.sin(lead.pitch || 0);
    const minDot = Math.cos((maxDeg * Math.PI) / 180);
    let best = null,
      bestDot = minDot;
    const wp = { x: 0, y: 0, z: 0 };
    for (const hp of list) {
      if (typeof hp.worldPos !== 'function') continue;
      hp.worldPos(wp);
      const dx = wp.x - lead.x,
        dy = wp.y - lead.y,
        dz = (wp.z || 0) - (lead.z || 0);
      const d = Math.hypot(dx, dy, dz);
      if (d < 1) continue;
      const dot = (dx * fx + dy * fy + dz * fz) / d;
      if (dot > bestDot) {
        bestDot = dot;
        best = hp;
      }
    }
    return best;
  }

  cycleBattlefrontHardpoint() {
    const lead = this.direct && (this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct);
    let t = this.battlefrontTarget;
    let list = this.targetableHardpointsOf(t);
    if (!list.length && lead) {
      // If nothing (or a fighter) is locked, auto-lock the capital ship / structure in front of the nose.
      const cand = this.findTargetInFront(lead);
      const candList = this.targetableHardpointsOf(cand);
      if (cand && candList.length) {
        t = this.battlefrontTarget = cand;
        list = candList;
        this.battlefrontTargetHp = null;
        this.torpedoLockTimer = 0;
      }
    }
    if (!list.length) {
      this.battlefrontTargetHp = null;
      sbfLog('Target', 'no hardpoints on current target');
      return;
    }
    if (!this.battlefrontTargetHp) {
      // First press: lock the hardpoint closest to the player's crosshairs if pointing near one, otherwise the first hardpoint.
      this.battlefrontTargetHp = this.pickHardpointNearAim(lead, t, 35) || list[0];
    } else {
      const idx = list.indexOf(this.battlefrontTargetHp);
      this.battlefrontTargetHp = list[(idx + 1) % list.length];
    }
    this.game.audio?.play?.('GUI_Button_Press_2_SFX');
    sbfLog('Target', `sub-targeted hardpoint: ${this.battlefrontTargetHp.kind || this.battlefrontTargetHp.def?.name}`, { unitId: t.id });
  }

  onBattlefrontHit(d) {
    if (this.ctl?.battlefront) this.battlefrontHud?.noteHit(d);
  }

  onBattlefrontDamaged(d) {
    if (!this.ctl?.battlefront) return;
    this.battlefrontHud?.noteDamaged(d);
    this.feel().damaged(d, this.r.chase);
  }

  feel() {
    return (this.flightFeel ||= new FlightFeel(this.game.audio));
  }

  // An alarm when an enemy craft has sat on the pilot's tail for SF_TAIL_HOLD (ms), at most every SF_TAIL_ALARM_EVERY,
  // heard with the HUD off too. Returns `tailed`.
  tailAlarm(tailed, nowMs) {
    if (!tailed || !this.world?.starfighterMode || this.world.winner) {
      this.sfTailedAt = 0;
      return tailed;
    }
    this.sfTailedAt ||= nowMs;
    const audio = this.game.audio;
    if (audio?.play && nowMs - this.sfTailedAt >= SF_TAIL_HOLD && nowMs - (this.lastTailAlarmAt || 0) > SF_TAIL_ALARM_EVERY) {
      this.lastTailAlarmAt = nowMs;
      audio.boostNext = 0.5;
      audio.play('GUI_Enemy_Fleet_Alarm');
    }
    return tailed;
  }

  // 'ceiling' or 'floor' for a moment after the pilot's craft reaches the top or bottom of the battle (its altitude
  // limit, or a planet below), so the push back is understood; '' otherwise. (sfhud.js draws it.)
  zEdgeWarn(lead, nowMs) {
    if (!lead || lead.hyper || !this.world?.starfighterMode) return '';
    const [lo, hi] = playerZLeash(),
      z = lead.z || 0,
      floor = Math.max(lo, floorAt(this.world, lead.x, lead.y));
    if (z >= hi - 8) this.zEdgeHit = { at: nowMs, side: 'ceiling' };
    else if (z <= floor + 8) this.zEdgeHit = { at: nowMs, side: 'floor' };
    const h = this.zEdgeHit;
    return h && nowMs - h.at < ZEDGE_SHOW ? h.side : '';
  }

  // The craft the player is flying in a starfighter mode (or riding out of hyperspace), if any.
  flownLead() {
    const e = this.direct;
    if (!e || this.sfCutscene || !this.world?.starfighterMode) return null;
    return (e.isSquad ? e.fighters.find(f => !f.dead) : e) || null;
  }

  updateFlightFeel() {
    if (!this.world?.starfighterMode) return this.flightFeel?.rush(0);
    const lead = this.flownLead();
    if (this.sfArrival && lead && !lead.hyper) {
      this.game.audio?.play?.(this.sfArrival);
      this.sfArrival = null;
    }
    if (this.game.audio?.ear && !this.game.paused) this.feel().update(this.world, lead, this.flightInput, this.r.chase);
    else this.flightFeel?.rush(0);
  }

  flightLoops(list) {
    if (this.world?.starfighterMode && this.game.audio?.ear) this.feel().loops(this.world, this.flownLead(), this.flightInput, list);
  }

  playFactionSfx(tag, fallback = null) {
    const a = this.game?.audio;
    if (!a?.play) return;
    const ev = this.player?.faction?.str?.(tag);
    if (ev) {
      a.play(ev);
    } else if (fallback) {
      a.play(fallback);
    }
  }

  // The faction's announcer, as the prefix of its announcements' sound events (RHD, EHD or UHD), from the first of
  // them it has. A mod's faction may lack the base game's: in a Starfighter battle it then has its row's officer.
  announcer() {
    const f = this.player?.faction;
    for (const tag of ['Reinforcements_Enroute_SFXEvent', 'SFXEvent_Mission_Added', 'SFXEvent_Space_Base_Under_Attack_Announcement']) {
      const m = /^([A-Z0-9]+HD)_/i.exec(f?.str?.(tag) || '');
      if (m) return m[1].toUpperCase();
    }
    return this.world?.starfighterMode ? officerForFaction(this.player?.team?.faction || this.player?.factionName) || '' : '';
  }

  // A call heard with the HUD off too: the first of the faction's `tags` that this game has, else the first of
  // `lines` it has (`*` is the faction's announcer). Lines every game has stand in for a mod's missing announcements.
  playCall(tags, lines = []) {
    const a = this.game?.audio;
    if (!a?.play) return;
    const own = tags.map(t => this.player?.faction?.str?.(t)).find(ev => this.ownCall(ev));
    if (own) return a.play(own);
    const has = ev => !!ev && db.sfx.has(ev.toUpperCase());
    const who = this.announcer(),
      line = lines.map(l => (l.includes('*') ? (who ? l.replace('*', who) : '') : l)).find(has);
    if (line) a.play(line);
  }

  // The spoken call for a bomber strike, heard with the HUD off too. An enemy strike is the faction's own officer
  // warning of a bombardment; a friendly one, a bomber pilot starting a run, else the officer's word that it has begun.
  playStrikeVoice(friendly) {
    const pilot = { RHD: 'Unit_Bombing_Run_Y_Wing', EHD: 'Unit_Bombing_Run_TIE_Bomber', UHD: 'Unit_Attack_Skipray' }[this.announcer()];
    const urgent = [this.player?.faction?.str?.('SFXEvent_HUD_Advisor_Urgent')].find(ev => this.ownCall(ev)) || '';
    if (friendly) this.playCall([], [pilot, '*_Bombing_Run_Start', ...this.hintLines()].filter(Boolean));
    else this.playCall([], ['*_Bombard_Incoming', urgent, 'GUI_Button_Press_2_SFX'].filter(Boolean));
  }

  // What a faction without the base game's advisor hint hears for news that helps its side.
  hintLines() {
    const hint = this.player?.faction?.str?.('SFXEvent_HUD_Advisor_Hint');
    return [this.ownCall(hint) ? hint : '', '*_Mission_Updated', 'GUI_Button_Press_2_SFX'].filter(Boolean);
  }

  // Whether the faction's own sound event `ev` is one to play for a call: one this game has, and not R2's beeps for a
  // side whose officer is not a Rebel's (the base game gives the Empire and Zann's Underworld R2's too).
  ownCall(ev) {
    if (!ev || !db.sfx.has(ev.toUpperCase())) return false;
    return !(/DROID|R2/i.test(ev) && this.announcer() && this.announcer() !== 'RHD');
  }

  onStarfighterEvent(kind, d) {
    if (!this.world?.starfighterMode) return;
    if (kind === 'sfPlayerSpawned' && d?.player === this.player && d.squad) {
      this.hangarPicker?.hide();
      if (this.direct) this.releaseDirect();
      this.togglePossession(d.squad);
      // (the pilot speaks as their craft drops out of hyperspace, which is heard then too: updateFlightFeel)
      const lead = d.squad.isSquad ? d.squad.fighters?.find(f => !f.dead) : d.squad;
      this.sfArrival = craftVoice(lead?.type, 'SFXEvent_Select') || craftVoice(d.squad?.type, 'SFXEvent_Select') || null;
      return;
    }
    if (kind === 'sfSquadWiped' && d?.player === this.player) {
      const deadLead = this.direct?.isSquad ? this.direct.fighters?.[0] : this.direct;
      const lostVoice = craftVoice(deadLead?.type, 'SFXEvent_Unit_Lost') || craftVoice(this.direct?.type, 'SFXEvent_Unit_Lost');
      this.sfArrival = null;
      if (lostVoice) this.game.audio?.play?.(lostVoice);
      else this.playCall([], ['*_Unit_Destroyed', 'GUI_Button_Press_2_SFX']);
      if (this.direct) this.releaseDirect();
      if (d.killer && !d.killer.dead) {
        this.sfDeathCam = {
          killer: d.killer,
          killerName: d.killerName || displayName(d.killer.type),
          left: 2.8
        };
        this.sfNotices.show('banner', { title: 'SQUADRON DESTROYED', subtitle: `BY ${this.sfDeathCam.killerName}` }, 2800);
      } else {
        this.openHangarPicker();
      }
      return;
    }
    if (kind === 'sfEndCutscene' && d) {
      if (this.direct) this.releaseDirect();
      this.hangarPicker?.hide();
      this.sfDeathCam = null;
      this.sfCutscene = null;
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      this.select([]);
      const dur = d.duration || 4.5;
      // (the battle chose what to watch; sfcinema.js chooses the angles, and cuts to a fight nearby in a long shot)
      this.sfEndCutscene = { ...d, shots: directShots(this.world, d.shots || [], dur), elapsed: 0, cutsceneDur: dur };
      return;
    }
    if (kind === 'sfOpening' && d) {
      // The battle's opening: the fleets come in, as this pilot's side sees it (sfcinema.js); their own jump follows.
      const mode = this.world?.starfighterMode;
      if (!mode || this.game.observer) return;
      const dur = d.duration || 7,
        mine = mode.teamState?.get(this.player?.team?.id),
        theirs = mine && mode.otherTeam(mine);
      const ds = d.kind === 'deep_strike';
      this.sfDeathCam = null;
      this.sfCutscene = {
        opening: true,
        duration: dur,
        left: dur,
        playing: false,
        // (Deep Strike's orders come as its own banner)
        title: ds ? '' : d.kind === 'bf2_fleet_battle' ? 'FLEET BATTLE' : 'FLASH ACTION',
        subtitle: ds || !mine || !theirs ? '' : `${mode.sideName(mine).toUpperCase()} · ${mode.sideName(theirs).toUpperCase()}`,
        shots: openingShots(this.world, mode, this.player?.team, dur)
      };
      this.hangarPicker?.hide();
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      return;
    }
    if (kind === 'sfCutscene' && d) {
      const dur = d.duration || 6.5;
      this.sfDeathCam = null; // Never let killer cam delay the phase cutscene
      const foe = d.foeTitle && d.teamId !== undefined && d.teamId !== this.player?.team?.id;
      const title = foe ? d.foeTitle : d.title,
        subtitle = foe ? d.foeSubtitle : d.subtitle;
      this.sfCutscene = { ...d, title, subtitle, duration: dur, left: dur, playing: false };
      this.sfNotices.show('banner', { title, subtitle }, dur * 1000);
      // Hide Hangar Picker & cockpit for all players during cinematic phase transitions
      this.hangarPicker?.hide();
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      this.playFactionSfx('SFXEvent_Arrive_From_Hyperspace', 'GUI_TOGGLE_ROCKET_ATTACK_ON');
      if (d.teamId !== undefined && d.teamId === this.player?.team?.id) this.playCall(['Reinforcements_Enroute_SFXEvent'], ['*_Reinforcements_En_Route']);
      else this.playCall([], ['*_Enemy_Fleet', 'GUI_Enemy_Fleet_Alarm']);
      return;
    }
    if (kind === 'sfPhaseBanner' && d) {
      const isAtk = d.attackerTeamId !== undefined && d.attackerTeamId === this.player?.team?.id;
      const title = d.attackerTeamId !== undefined ? (isAtk ? d.atkTitle : d.defTitle) : d.title;
      const subtitle = d.attackerTeamId !== undefined ? (isAtk ? d.atkSubtitle : d.defSubtitle) : d.subtitle;
      // (a pilot bringing in a Hero knows it: the others hear of it)
      if (d.kind === 'hero_arrival' && d.pilotId !== undefined && d.pilotId === this.player?.id) return;
      // A Hero's arrival and a clock running low change nothing a pilot has to do: news. The rest are orders.
      if (d.kind === 'hero_arrival' || d.kind === 'deep_strike_alert') this.sfNotices.show('news', { text: [title, subtitle].filter(Boolean).join(' · ') });
      else this.sfNotices.show('banner', { title, subtitle });
      if (d.kind === 'bomber_raid') {
        this.playStrikeVoice(isAtk);
      } else if (d.kind === 'hero_arrival') {
        if (isAtk) this.playCall(['Reinforcements_Enroute_SFXEvent'], ['*_Reinforcements_En_Route', ...this.hintLines()]);
        else this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Enemy_Hero_Detected', '*_Enemy_Fleet']);
      } else if (d.kind === 'corvettes') {
        if (isAtk) this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Enemy_Fleet']);
        else this.playCall(['Reinforcements_Enroute_SFXEvent'], ['*_Reinforcements_En_Route', ...this.hintLines()]);
      } else if (d.kind === 'capital_lost' || d.kind === 'deep_strike_alert' || (d.kind === 'deep_strike_missed' && isAtk)) {
        this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      } else if (d.attackerTeamId !== undefined) {
        this.playCall([isAtk ? 'SFXEvent_HUD_Advisor_Hint' : 'SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      } else {
        this.playCall(['SFXEvent_HUD_Advisor_Hint'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      }
      return;
    }
    if (kind === 'sfVictoryNear' && d) {
      const mode = this.world.starfighterMode,
        side = mode.teamState?.get(this.player?.team?.id);
      if (d.teamId === this.player?.team?.id) {
        this.playCall(['SFXEvent_HUD_Advisor_Hint'], ['GUI_Text_Hint_SFX', '*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      } else if (mode.kind === 'deep_strike' && mode.variant === 'station' && side && side.index !== mode.attackerTeamIdx) {
        // (the defenders' own Starbase is about to fall)
        this.playCall(['SFXEvent_Space_Base_Under_Attack_Announcement', 'SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated']);
      } else {
        this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      }
      return;
    }
    if (kind === 'sfKillNote' && d?.player === this.player) {
      const text = `${d.kind === 'assist' ? 'ASSIST' : 'KILL'} · ${d.name}${d.bp ? `  +${d.bp} BP` : ''}`;
      this.sfNotices.show('feed', { text, assist: d.kind === 'assist' });
      // (a quiet tick for a kill, heard with the HUD off too)
      if (d.kind !== 'assist' && this.game.audio?.play) {
        this.game.audio.boostNext = 0.5;
        this.game.audio.play('GUI_Ability_Recharge_SFX');
      }
      return;
    }
    if (kind === 'sfScore' && d?.player === this.player && d.reason) {
      this.sfNotices.show('reward', { text: `${d.reason}  +${d.bp} BP` });
      if (/HARDPOINT|FRIGATE|CORVETTE|ESCORT|TRANSPORT|FLAGSHIP/i.test(d.reason)) {
        this.game.audio?.play?.('GUI_Button_Press_2_SFX');
      }
    }
  }

  // The shots of a reinforcement cutscene: the place they arrive, wide, as they drop out of hyperspace; then the biggest
  // of them up close; then a starfighter nearby with it beyond (else the next biggest going by).
  arrivalShots(c) {
    const at = { x: c.focusX, y: c.focusY },
      ships = this.world.units
        .filter(u => !u.dead && !u.isFighter && u.player?.team?.id === c.teamId && u.hyper && !u.hyper.out && Math.hypot(u.x - at.x, u.y - at.y) < 6000)
        .sort((a, b) => (b.hitA || 0) - (a.hitA || 0));
    const total = c.duration || 6.5,
      big = ships[0],
      spread = Math.max(900, ...ships.map(u => Math.hypot(u.x - at.x, u.y - at.y) + (u.hitA || 200)));
    // (the wide shot looks at where the biggest will come out, from off its bow, to see it drop in)
    const wide = big
      ? { x: big.hyper?.tx ?? big.x, y: big.hyper?.ty ?? big.y, z: big.z || 0, heading: big.hyper?.h ?? big.heading, radius: (big.hitA || 400) * 1.4, side: 0.3, style: 'orbit' }
      : { x: at.x, y: at.y, z: c.focusZ || 30, heading: c.heading || 0, radius: spread * 0.8, side: 0.68, style: 'orbit' };
    if (!big) return [{ ...wide, at: 0, dur: total }];
    const near = actionNear(this.world, at, null, 5000);
    const third = near ? { unit: near[0], other: big, style: 'pair', side: -0.6 } : ships[1] ? { unit: ships[1], style: 'flyby', side: -0.7 } : { unit: big, style: 'orbit', side: -0.7 };
    return [
      { ...wide, at: 0, dur: total * 0.32 },
      { at: total * 0.32, unit: big, style: (big.hitA || 0) > 900 ? 'belly' : 'crane', side: 0.6, dur: total * 0.36 },
      { ...third, at: total * 0.68, dur: total * 0.32 }
    ];
  }

  // A phase cutscene can be skipped only when no one else is watching it with this pilot.
  canSkipSfCutscene() {
    return !this.game.sfNet && !this.game.lock;
  }

  // Whether a press now skips the cutscene. Not in its first moments: the same buttons pick a craft in the Hangar and
  // fly it, and a press meant for those would skip a cutscene nobody had seen start.
  sfSkipReady() {
    const c = this.sfCutscene;
    return !!(c && c.left > 0 && this.canSkipSfCutscene() && (c.duration || 6.5) - c.left > SF_SKIP_AFTER);
  }

  openHangarPicker() {
    if (!this.world?.starfighterMode || this.world.winner || this.game.observer || this.sfCutscene) return;
    if (!this.hangarPicker) {
      this.hangarPicker = new HangarPicker(shipKey => {
        if (this.game.lock) this.game.command({ c: 'sfSpawn', ship: shipKey });
        else this.world.starfighterMode?.spawnPlayerSquadron(this.player, shipKey);
      });
    }
    const hud = this.world.starfighterMode.getHudState(this.player);
    // (until the pilot first has a craft in this battle, the Hangar hides it: their first look is their own jump in)
    this.hangarPicker.show(this.player?.team?.faction || this.player?.factionName, hud, this.sfFlownIn !== this.world);
    this.playCall(['Reinforcements_Selection_SFXEvent'], ['*_Choose_Reinforcements']);
  }

  tickStarfighterMode(dt) {
    const sf = this.world?.starfighterMode;
    if (!sf) return;
    // Wait until the user clicks "Begin" on the loading screen before showing the Hangar Picker.
    if (activeLoadScreen()) return;
    if (typeof document !== 'undefined' && !document.body.classList.contains('sbf-flight')) document.body.classList.add('sbf-flight');
    const hud = sf.getHudState(this.player);
    if (sf.kind === 'flight_academy') (this.academy ||= new AcademyLessons(this)).update(dt);
    // The battle clock's last minute and last ten seconds, heard with the HUD off too.
    const left = hud?.matchTimeLeft;
    if (left != null && !this.world.winner)
      for (const at of SF_CLOCK_CALLS)
        if (left <= at && left > 0 && (this.sfClockCalled ?? Infinity) > at) {
          this.sfClockCalled = at;
          this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
        }
    // Every piece of page UI (RTS HUD, minimap, messages, reticle, objectives) is off for a cutscene and for the end of the
    // battle; the letterbox and title are drawn by the Battlefront HUD and the scoreboard sits on top of the rest.
    const cinematic = !!this.world.winner || (!!this.sfCutscene && this.sfCutscene.left > 0);
    if (typeof document !== 'undefined' && document.body.classList.contains('sbf-cinematic') !== cinematic)
      document.body.classList.toggle('sbf-cinematic', cinematic);
    if (this.world.winner) {
      if (this.r.chase) this.r.chase.hyperFrac = 0;
      if (this.liveScoreHeld?.size) {
        this.liveScoreHeld.clear();
        hideLiveScoreboard();
      }
      this.hangarPicker?.hide();
      this.sfDeathCam = null;
      if (this.sfEndCutscene) {
        const ec = this.sfEndCutscene;
        ec.elapsed += dt;
        // One shot after another (sfending.js, framed by sfcinema.js).
        const shots = ec.shots || [];
        let shot = shots[0],
          i = 0;
        shots.forEach((q, k) => ec.elapsed >= q.at && ((shot = q), (i = k)));
        if (shot && shot.unit && !shot.insert && !seen(shot.unit)) {
          // Its subject is gone: after its jump flash, or its blast, a fight nearby for the rest of the shot.
          shot.goneAt ??= ec.elapsed;
          const end = i + 1 < shots.length ? shots[i + 1].at : ec.cutsceneDur,
            look = ec.elapsed - shot.goneAt > (shot.unit.dead ? 3.2 : 1.2) && end - ec.elapsed > 1.5 && !(ec.elapsed < shot.lookAt),
            next = look && followUp(this.world, shot, end - ec.elapsed);
          if (look && !next) shot.lookAt = ec.elapsed + 0.25; // (a scan of the field, four times a second at most)
          if (next) {
            next.at = ec.elapsed;
            shots.splice(i + 1, 0, next);
            shot = next;
          } else if (ec.elapsed - shot.goneAt > 3.2) shot.insert = true; // (nothing to cut to: it holds, and stops looking)
        }
        if (shot) {
          const into = ec.elapsed - shot.at;
          this.r.cameraOverride = () => frameShot(this.r.camera, shot, into);
        }
        if (ec.elapsed < ec.cutsceneDur) {
          const won = ec.winnerTeamId === this.player?.team?.id;
          (this.battlefrontHud ||= new BattlefrontHUD()).show(true);
          this.pendingHudState = {
            width: this.r.width,
            height: this.r.height,
            cutsceneOnly: true,
            sfBanner: {
              title: won ? 'VICTORY' : 'DEFEAT',
              subtitle: (won ? ec.winText : ec.loseText) || (won ? 'ENEMY FLEET DESTROYED' : 'OUR FLEET WAS DESTROYED')
            }
          };
        } else {
          this.battlefrontHud?.show(false);
        }
      }
      return;
    }
    if (this.sfDeathCam) {
      this.sfDeathCam.left = Math.max(0, this.sfDeathCam.left - dt);
      const k = this.sfDeathCam.killer;
      if (k && !k.dead && this.sfDeathCam.left > 0) {
        this.r.cameraOverride = () => {
          const cam = this.r.camera;
          const h = k.heading || 0;
          const dist = Math.max(48, (k.visualRadius || k.hitRadius || 16) * 2.8);
          cam.position.set(k.x - Math.cos(h) * dist, k.y - Math.sin(h) * dist, (k.z || 0) + dist * 0.32);
          cam.up.set(0, 0, 1);
          cam.lookAt(k.x, k.y, k.z || 0);
        };
        return;
      }
      this.sfDeathCam = null;
    }
    if (!this.direct && hud?.needsPick && !this.hangarPicker?.visible && !this.game.observer) {
      this.openHangarPicker();
    }
    if (this.hangarPicker?.visible) {
      this.hangarPicker.update(hud);
      // Before the battle goes live, the squadron highlighted when the Hangar opens is the pick until the pilot picks
      // another (A, Enter or a second click): it is sent once, so a pilot who picks nothing still jumps in with everyone
      // else. Moving over the cards only looks at them.
      if (!sf.matchLive && (hud?.preMatchTimer ?? 0) > 0.05 && hud?.needsPick) {
        const entry = this.hangarPicker.roster?.[this.hangarPicker.selectedIdx];
        if (entry && !hud.queuedShip && !this.sfQueuedSent && this.hangarPicker.canLaunch(entry).ok) {
          this.sfQueuedSent = entry.key;
          this.hangarPicker.onLaunch?.(entry.key);
        }
      } else this.sfQueuedSent = null;
      // The picked craft's cockpit and the flight view's speed streaks are made in the Hangar, for the craft picked:
      // made as the pilot takes the craft, they cost the frame the battle goes live (togglePossession) about 80 ms more.
      if (!sf.matchLive && (hud?.preMatchTimer ?? 0) > 0.05 && hud.preMatchTimer < SF_COCKPIT_WARM_AT) {
        const t = db.type(this.hangarPicker.roster?.[this.hangarPicker.selectedIdx]?.key || ''),
          craft = t && (t.has('Squadron_Units') ? t.list('Squadron_Units')[0] : t.name);
        if (craft && craft !== this.sfCockpitWarm) {
          this.sfCockpitWarm = craft;
          const C = (this.r.chase ||= new ChaseView(this.r.dom));
          C.prewarmCockpit(craft);
          C.initSpeedStreaks(this.r.scene);
          // (and their shaders and textures readied on the card, without drawing them: their first draw otherwise
          // costs the first flown frame 100-200 ms)
          const gl = this.r.renderer;
          for (const g of [C.cockpit?.root, C.speedLines])
            if (g && gl?.compile) {
              const was = g.visible;
              g.visible = true;
              try {
                g.updateMatrixWorld(true);
                gl.compile(g, this.r.camera);
              } catch (e) {
                console.warn('cockpit warm-up', e);
              } finally {
                g.visible = was;
              }
            }
        }
      }
      // 10-second Pre-Match Hangar Lobby auto-launch when countdown reaches 0 (throttled for MP lockstep).
      const nowMs = performance.now();
      if (!sf.matchLive && (hud?.preMatchTimer ?? 1) <= 0.05 && hud?.needsPick && nowMs - (this.sfAutoLaunchAt || 0) > 650) {
        this.sfAutoLaunchAt = nowMs;
        const roster = this.hangarPicker.roster || [],
          queued = roster.findIndex(r => r.key === hud.queuedShip);
        this.hangarPicker.tryLaunch(queued >= 0 ? queued : this.hangarPicker.selectedIdx || 0);
      }
    }
    // Camera ownership in Starfighter Mode: never show the top-down RTS camera.
    const lead = this.direct && (this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct);
    // (the pilot has had a craft in this battle, however it was launched: the Hangar shows the battle behind it from now on)
    if (lead) this.sfFlownIn = this.world;
    if (this.sfCutscene && this.sfCutscene.left > 0) {
      if (this.r.chase) this.r.chase.hyperFrac = 0;
      // Extended Hyperspace Reinforcement Cutscene (6.5s-7.5s wide sweeping look at arriving frigates/flagship, ALL UI OFF for all players)
      this.sfCutscene.playing = true;
      // The controller is not read during a cutscene, so a held Menu button cannot be seen let go: drop its scoreboard.
      if (this.liveScoreHeld?.has('pad')) this.holdLiveScoreboard('pad', false);
      this.sfCutscene.left = Math.max(0, this.sfCutscene.left - dt);
      // A on a controller skips it too (once let go of: a held A from flying does not)
      if (this.canSkipSfCutscene() && typeof navigator !== 'undefined' && navigator.getGamepads) {
        const pad = activePad();
        const a = !!pad?.buttons?.[0]?.pressed;
        if (a && this.sfCutscene.padAUp && this.sfSkipReady()) this.sfCutscene.left = 0.001;
        this.sfCutscene.padAUp = !a;
      }
      this.hangarPicker?.hide();
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      const c = this.sfCutscene;
      const total = c.duration || 6.5;
      const elapsed = Math.max(0, total - c.left);
      // (on a joined pilot's page the ships may come a moment after the news of them)
      if (!c.opening && (!c.shots || (c.shots.length === 1 && elapsed < 1.5 && !(elapsed < c.lookAt)))) {
        c.shots = this.arrivalShots(c);
        c.lookAt = elapsed + 0.2;
      }
      let shot = c.shots[0],
        prev = null;
      for (const q of c.shots) if (elapsed >= q.at) (prev = shot), (shot = q);
      // (a shot that picks its subject as it starts: what has arrived by then)
      if (shot.pick && !shot.picked) {
        const p = shot.pick();
        shot.picked = true;
        if (p && (p.unit || p.x !== undefined)) Object.assign(shot, p, { radius: p.radius || 0 });
        else if (prev && prev !== shot) Object.assign(shot, { ...prev, at: shot.at, dur: shot.dur, style: 'orbit', side: -(prev.side || 0.65), _at: prev._at });
      }
      this.r.cameraOverride = () => frameShot(this.r.camera, shot, elapsed - shot.at);
      // Render only clean cinematic letterbox bars + phase title (suppresses all flight UI, crosshairs, radar, Hangar, & RTS HUD)
      (this.battlefrontHud ||= new BattlefrontHUD()).show(true);
      this.pendingHudState = {
        width: this.r.width,
        height: this.r.height,
        cutsceneOnly: true,
        skipHint: this.sfSkipReady() ? 'SKIP: SPACE OR A BUTTON' : null,
        sfBanner: { title: c.title, subtitle: c.subtitle }
      };
      if (this.sfCutscene.left <= 0) {
        // An opening skipped (a battle of one's own only): the pilot's jump need not wait for it any more.
        const m = this.world.starfighterMode;
        if (c.opening && m && this.canSkipSfCutscene() && m.openingUntil > this.world.time) {
          this.game.sfThread?.skipOpening();
          m.openingUntil = this.world.time;
          for (const u of this.world.units) if (u.player === this.player && u.hyper && !u.hyper.out && u.hyper.holdUntil > this.world.time) u.hyper.holdUntil = this.world.time;
        }
        this.sfCutscene = null;
        this.r.cameraOverride = null;
      }
    } else if (lead && lead.hyper) {
      const isCockpit = (this.flightInput?.cameraMode || 'chase') === 'cockpit';
      this.sfWasHyper = true;
      if (this.r.chase) this.r.chase.hyperFrac = rideFrac(lead.hyper);
      if (isCockpit && this.r.chase) {
        // Ride hyperspace arrival RIGHT inside the 3D cockpit instead of staring at the back of the ship.
        if (this.r.cameraOverride) this.r.cameraOverride = null;
        if (this.sfNeedChaseEnter) {
          this.sfNeedChaseEnter = false;
          this.r.chase.mode = 'cockpit';
          this.r.chase.enter(lead.x, lead.y, lead.z || 0, lead.hitRadius, lead.heading, 55, lead.obj, lead.scale);
          this.r.chase.k = 1;
          this.r.chase.yaw = lead.heading || 0;
          this.r.chase.pitch = 0;
          this.r.chase.roll = 0;
        }
        this.r.chase.boosting = 1.0;
        if (this.r.chase.cockpit?.root) this.r.chase.cockpit.root.visible = true;
      } else {
        // 3rd-person chase: smoothly follow our squadron out of hyperspace into exact chase distance (zero jump on exit.)
        const endDist = Math.max(24, (lead.hitRadius || 8) * 3.8);
        const endHeight = Math.max(7, (lead.hitRadius || 8) * 0.95);
        if (this.r.chase) {
          this.r.chase.boosting = 1.0;
          // (this camera drives the view, and the chase view's own blend stands still: one changed to from the cockpit
          // mid-jump, even while paused, leaves the cockpit at once, or the pilot's craft stays hidden as in the cockpit)
          if (this.r.chase.mode === 'cockpit' || this.r.chase.cockpitBlend > 0) {
            this.r.chase.mode = this.flightInput?.cameraMode || 'chase';
            this.r.chase.cockpitBlend = 0;
            if (this.r.chase.cockpit?.root) this.r.chase.cockpit.root.visible = false;
          }
        }
        this.r.cameraOverride = () => {
          const cam = this.r.camera;
          const h = lead.hyper?.h ?? lead.heading ?? 0;
          const frac = Math.max(0, Math.min(1, (lead.hyper?.f || 0) / 38));
          const ease = 1 - (1 - frac) * (1 - frac);
          const dist = 105 + (endDist - 105) * ease;
          const ht = 26 + (endHeight - 26) * ease;
          const px = Number.isFinite(lead.x) ? lead.x : lead.hyper?.tx || 0;
          const py = Number.isFinite(lead.y) ? lead.y : lead.hyper?.ty || 0;
          const pz = lead.z || 0;
          cam.position.set(px - Math.cos(h) * dist, py - Math.sin(h) * dist, pz + ht);
          cam.up.set(0, 0, 1);
          cam.lookAt(px + Math.cos(h) * 45, py + Math.sin(h) * 45, pz + 2);
        };
      }
    } else if (!this.direct) {
      if (this.r.chase) this.r.chase.hyperFrac = 0;
      // Hangar Picker orbital backdrop looking at your Flagship / fleet staging area
      const mySt = sf.teamState?.get(this.player?.team?.id);
      const home = mySt?.flagship && !mySt.flagship.dead ? mySt.flagship : mySt?.stageAnchor || { x: 0, y: 0, heading: 0 };
      this.r.cameraOverride = () => {
        const cam = this.r.camera;
        const ang = (home.heading || 0) + Math.PI * 0.78 + Math.sin(performance.now() * 0.00015) * 0.18;
        // (well clear of a Flagship's hull)
        const back = Math.max(440, (home.hitA || 0) * 1.6);
        cam.position.set(home.x + Math.cos(ang) * back, home.y + Math.sin(ang) * back, back * 0.33);
        cam.up.set(0, 0, 1);
        cam.lookAt(home.x, home.y, 18);
      };
    } else if (this.leadLost?.at && this.direct?.handoverAt > this.world.time) {
      // The pilot's craft is gone: the view backs off from where it was and watches it go (steerDirect).
      const L = this.leadLost;
      if (this.r.chase?.cockpit) this.r.chase.cockpit.root.visible = false;
      this.r.cameraOverride = dt => {
        const cam = this.r.camera,
          [x, y, z] = L.at;
        if (L.from) {
          const dx = L.from.x - x,
            dy = L.from.y - y,
            dz = L.from.z - z,
            d = Math.hypot(dx, dy, dz) || 1,
            to = Math.max(d, L.back),
            r = d + (to - d) * Math.min(1, (dt || 0) * 4);
          cam.position.set(x + (dx / d) * r, y + (dy / d) * r, z + (dz / d) * r);
          L.from.copy(cam.position);
        }
        cam.up.set(0, 0, 1);
        cam.lookAt(x, y, z);
      };
    } else {
      if (this.r.cameraOverride) this.r.cameraOverride = null;
      if (this.sfWasHyper && lead && !lead.hyper) {
        this.sfWasHyper = false;
        this.sfHyperExitUntil = performance.now() + 720;
        if (this.r.chase) this.r.chase.hyperShake = 0.48;
        // (the chase view was entered before the jump and its blend stood still while the arrival camera drove the
        // view; it is whole again here, or it would swoop in from the battle view's place)
        if (this.r.chase?.on && this.r.chase.k < 1) {
          this.r.chase.k = 1;
          this.r.chase.chaseHead = lead.heading || 0;
          this.r.chase.chasePitch = lead.pitch || 0;
        }
      }
      if (this.sfNeedChaseEnter && lead && !lead.hyper && this.r.chase) {
        this.sfNeedChaseEnter = false;
        this.r.chase.mode = this.flightInput?.cameraMode || 'chase';
        this.r.chase.enter(lead.x, lead.y, lead.z, lead.hitRadius, lead.heading, 55, lead.obj, lead.scale);
        // Snap ChaseView blend k=1 and heading/pitch immediately so hyperspace hands off smoothly with zero jump.
        this.r.chase.k = 1;
        this.r.chase.dist = Math.max(this.r.chase.min, Math.min(this.r.chase.max, (lead.hitRadius || 8) * 3.8));
        this.r.chase.yaw = lead.heading || 0;
        this.r.chase.chaseHead = lead.heading || 0;
        this.r.chase.chasePitch = lead.pitch || 0;
      }
    }
  }

  hopBattlefrontSquadron(dir = 1) {
    if (!this.ctl?.battlefront || !this.world || !this.player) return;
    const pool = [];
    for (const q of this.world.squads || []) {
      if (!q.dead && q.player === this.player && q.fighters?.some(f => !f.dead && !f.hyper)) pool.push(q);
    }
    for (const u of this.world.units || []) {
      if (!u.dead && !u.hyper && !u.squad && u.isFighter && u.player === this.player) pool.push(u);
    }
    if (pool.length <= 1) return;
    const curIdx = pool.indexOf(this.direct);
    const next = pool[(curIdx + dir + pool.length) % pool.length];
    if (!next || next === this.direct) return;
    const prevPos = this.r.camera ? this.r.camera.position.clone() : null;
    const prevQuat = this.r.camera ? this.r.camera.quaternion.clone() : null;
    this.releaseDirect();
    this.select([next]);
    this.togglePossession();
    if (this.r.chase && prevPos && prevQuat) {
      this.r.chase.transferFromPos.copy(prevPos);
      this.r.chase.transferFromQuat.copy(prevQuat);
      this.r.chase.transferT = 0;
      this.r.chase.k = 1;
    }
  }

  // The alternate fire of the craft flown that is not torpedoes or missiles, in a Starfighter battle (sfaltfire.js).
  altFire(lead) {
    return this.world?.starfighterMode ? sfAltFire(lead) : null;
  }

  // Fires it, charged `charge` (0 to 1). Returns false when it is not ready, or the guns are too hot or stowed.
  askAltFire(lead, charge = 1) {
    if (lead.fstate?.altCd > 0.1 || this.flightInput?.sFoils === false || gunsLocked(lead, this.world.time)) return false;
    this.fireTorpPulse = 0.25;
    this.fireTorpDumbfire = true;
    this.altShot = charge;
    return true;
  }

  // The alternate fire is charged: held (right mouse, or RB: `by`), it fires when let go (releaseAlt), the stronger the
  // longer it was held, up to CHARGE_TIME (sfaltfire.js). Begins only when it is ready; false when it is not.
  chargeAlt(lead, by) {
    if (lead.fstate?.altCd > 0.1 || this.flightInput?.sFoils === false || gunsLocked(lead, this.world.time)) return false;
    this.altCharge = { from: this.world.time, by };
    return true;
  }

  // How far charged it is (0 to 1), or null when it is not being charged.
  altCharged() {
    return this.altCharge ? Math.min(1, Math.max(0, (this.world.time - this.altCharge.from) / CHARGE_TIME)) : null;
  }

  releaseAlt() {
    const charge = this.altCharged();
    this.altCharge = null;
    const lead = this.direct?.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
    if (charge == null || !lead || !this.altFire(lead)) return;
    if (!this.askAltFire(lead, charge)) this.game.audio?.play?.('GUI_Button_Press_2_SFX');
  }

  onBattlefrontTorp(d) {
    if (d && typeof d.ammo === 'number') this.torpAmmo = d.ammo;
    if (d && typeof d.reload === 'number') this.torpReloadTimer = d.reload;
    this.fireTorpPulse = 0;
    this.torpedoLockTimer = 0;
  }

  // Whether a menu is open over a Starfighter battle: the keys and the mouse are the menu's, not the craft's.
  sfMenuUp() {
    return !!this.world?.starfighterMode && !!this.game.menus?.open;
  }

  // Shows the live scoreboard while the keyboard pause key or the controller Menu button is held (either one keeps it up).
  holdLiveScoreboard(source, on) {
    const held = (this.liveScoreHeld ||= new Set());
    if (on) held.add(source);
    else held.delete(source);
    if (held.size && !this.world?.winner) showLiveScoreboard(this.game);
    else hideLiveScoreboard();
  }

  // Wingman orders: 1 attack my target, 2 cover me, 3 form up. Giving the order already in force again returns the
  // wingmen to 0, engaging at will (in the starfighter modes the first wingman covers you and the rest fly free).
  // A cinematic camera (hold the cinematic key, then `n`): 1 chase, 2 cockpit, 3 hull, the rest chaseview.js CINE_SHOTS.
  // The view cuts to it.
  cinemaShot(n) {
    const fi = (this.flightInput ||= new PlayerFlightInput());
    fi.setCameraMode(n === 1 ? 'chase' : n === 2 ? 'cockpit' : n === 3 ? 'hull' : 'cine' + n);
    const C = this.r.chase;
    if (C) {
      C.mode = fi.cameraMode;
      C.cut();
    }
  }

  // The controller's way through the cinematic cameras: the next (`dir` 1) or previous one, in the order of their keys
  // (1-9, then 0), from the view now.
  cinemaStep(dir) {
    const order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0],
      m = this.flightInput?.cameraMode || 'chase',
      now = m === 'chase' ? 1 : m === 'cockpit' ? 2 : m === 'hull' ? 3 : +m.slice(4),
      i = order.indexOf(now);
    this.cinemaShot(order[(i + dir + order.length) % order.length]);
  }

  setWingmanDirective(dir, mode = 0) {
    if (mode !== 0 && (this.ctl?.wingmanMode || 0) === mode) {
      mode = 0;
      dir = 'ENGAGE AT WILL';
    }
    this.wingmanDirective = dir;
    if (this.ctl) this.ctl.wingmanMode = mode;
    sbfLog('Wingman', `directive issued: ${dir}`, { mode });
    this.game.message(`WINGMEN · ${dir}`, 'good');
    const lead = this.direct?.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
    const tag = mode === 1 ? 'SFXEvent_Attack' : mode === 2 ? 'SFXEvent_Guard' : 'SFXEvent_Move';
    const sfx = craftVoice(lead?.type, tag);
    if (sfx) this.game.audio?.play?.(sfx);
  }

  cycleWingmanSpacing() {
    const labels = ['CLOSE', 'REGULAR', 'LOOSE'];
    const D = this.ctl;
    const next = ((D?.wingmanSpacing ?? 1) + 1) % 3;
    if (D) D.wingmanSpacing = next;
    this.wingmanSpacingLabel = labels[next];
    sbfLog('Wingman', `formation spacing: ${labels[next]}`, { spacing: next });
    this.game.message(`WING SPACING · ${labels[next]}`, 'good');
  }

  cycleWingmanFormation() {
    const labels = ['SWORD', 'DAGGERS', 'SHIELD'];
    const D = this.ctl;
    const next = ((D?.wingmanFormation ?? 1) + 1) % 3;
    if (D) D.wingmanFormation = next;
    this.wingmanFormationLabel = labels[next];
    sbfLog('Wingman', `formation shape: ${labels[next]}`, { formation: next });
    this.game.message(`WING FORMATION · ${labels[next]}`, 'good');
  }

  toggleDirect() {
    if (this.direct) return this.releaseDirect();
    if (!globalThis.directControl) return;
    if (this.game.lock) {
      this.game.message('Direct control is not available in multiplayer', 'bad');
      return;
    }
    const e = this.selection.find(s => !s.dead && s.player === this.player && (s.isSquad ? s.fighters.length > 0 : s.isMobile));
    if (!e) {
      this.game.message('Select one of your ships or squadrons to take control of it', 'bad');
      return;
    }
    this.cancelPlacing();
    this.arm(null);
    e.setOrder({ kind: 'idle' });
    e.direct = directState();
    this.endTrack();
    this.direct = e;
    this.following = e;
    this.select([e]);
  }

  releaseDirect() {
    // (the game's own direct control, outside Battlefront and the Starfighter modes, lets go as upstream does; a pilot's
    // HUD is there from their first craft on, even once that craft and its control are gone)
    if (!this.ctl?.battlefront && !this.battlefrontHud && !this.world?.starfighterMode) {
      const e = this.direct;
      if (!e) return;
      e.direct = null;
      this.game.mirror?.steer(e, null);
      this.direct = null;
      this.following = null;
      this.fireHeld = false;
      this.r.chase?.exit();
      return;
    }
    if (typeof document !== 'undefined') {
      if (this.world?.starfighterMode) document.body.classList.remove('hud-hidden');
      else document.body.classList.remove('sbf-flight', 'sbf-hud-hidden', 'hud-hidden');
    }
    if (!this.world?.starfighterMode) this.hideBattlefrontHud = false;
    this.battlefrontHud?.show(false);
    const e = this.direct;
    if (!e) return;
    if (this.ctl?.battlefront) sbfLog('Possession', `released control of entity ${e.id}`);
    if (!this.game.lock) {
      e.direct = null;
      if (this.world) this.world.setPossessed ? this.world.setPossessed(this.player, 0) : (this.world.possessedEntityId = 0);
    }
    this.lockDirect = null;
    if (this.liveScoreHeld?.has('pad')) this.holdLiveScoreboard('pad', false);
    if (this.game.lock) {
      const enc = this.game.mirror?.encodeDirect ? this.game.mirror.encodeDirect(e, null) : encodeDirectState(e, null);
      if (enc) this.game.command({ c: 'bfSteer', id: enc.id, m: null });
      this.mpSteerKey = '';
    } else {
      this.game.mirror?.steer(e, null);
    }
    this.direct = null;
    this.possessedLeadId = 0;
    this.following = null;
    this.fireHeld = false;
    this.freeLookHeld = false;
    this.battlefrontTarget = null;
    this.battlefrontTargetHp = null;
    this.torpedoLockTimer = 0;
    this.torpReloadTimer = 0;
    this.battlefrontHud?.show(false);
    this.pendingHudState = null;
    this.lastHudState = null;
    if (!this.world?.starfighterMode) {
      this.hideBattlefrontHud = false;
      if (typeof document !== 'undefined') document.body.classList.remove('sbf-flight', 'sbf-hud-hidden');
    }
    const lead = e.isSquad ? e.fighters.find(f => !f.dead) : e;
    if (lead?.obj) lead.obj.visible = true;
    this.r.chase?.exit();
    this.icons?.delete(e);
    if (!e.dead && (!e.isSquad || e.fighters.length)) this.select([e]);
  }

  toggleChase() {
    const C = (this.r.chase ||= new ChaseView(this.r.dom));
    C.onLost = () => C.exit();
    if (C.on) {
      C.exit();
      return;
    }
    const e = this.direct,
      lead = e.isSquad ? e.fighters.find(f => !f.dead) : e;
    let spread = 0;
    if (lead && e.isSquad) for (const f of e.fighters) if (!f.dead) spread = Math.max(spread, Math.hypot(f.x - lead.x, f.y - lead.y));
    if (lead) {
      C.mode = 'orbit';
      C.enter(lead.x, lead.y, lead.z, lead.hitRadius, lead.heading, spread * 1.6, lead.obj);
    }
  }

  driveDirect(dt = 1 / 30) {
    this.steerDirect(dt);
    if (!this.direct) return;
    if (this.game.lock) {
      const enc = this.game.mirror?.encodeDirect ? this.game.mirror.encodeDirect(this.direct, this.ctl) : encodeDirectState(this.direct, this.ctl);
      if (enc) {
        const key = enc.id + ':' + (enc.m ? enc.m.join(',') : '-');
        if (key !== this.mpSteerKey) {
          // Stick and throttle move a little every frame; sending each change made a command per frame per pilot. They go
          // out once per lockstep turn at most. A button (fire, torpedo, boost, S-foils, target, wingmen) goes at once.
          const buttons = enc.m ? STEER_BUTTONS.map(i => enc.m[i]).join(',') : '-';
          const now = performance.now();
          if (buttons !== this.mpSteerButtons || now - (this.mpSteerAt || 0) >= MP_STEER_MS) {
            this.mpSteerKey = key;
            this.mpSteerButtons = buttons;
            this.mpSteerAt = now;
            this.game.command({ c: 'bfSteer', id: enc.id, m: enc.m });
          }
        }
      }
      return;
    }
    this.game.mirror?.steer(this.direct, this.ctl);
  }

  steerDirect(dt = 1 / 30) {
    const e = this.direct,
      D = this.ctl;
    if (!D || (D.battlefront && (this.game.paused || this.sfCutscene?.playing || this.game.chatDlg))) return;
    if (e.dead || (e.isSquad && !e.fighters.length) || (!D.battlefront && !globalThis.directControl)) {
      if (D.battlefront) sbfWarn('Possession', `unit/squadron ${e.id} destroyed, returning to RTS view`);
      this.releaseDirect();
      return;
    }
    // (a battle others are in goes on behind a menu, and the craft flies straight on)
    if (D.battlefront && this.sfMenuUp()) {
      this.keys.clear();
      this.fireHeld = this.freeLookHeld = false;
      if (this.flightInput) this.flightInput.joyX = this.flightInput.joyY = 0;
    }
    const k = this.keys,
      m = this.mouse;
    if (D.battlefront) {
      let lead = e.isSquad ? e.fighters.find(f => !f.dead) : e;
      if (!lead || lead.dead) {
        sbfWarn('Possession', `squadron ${e.id} has no surviving fighters, returning to RTS`);
        this.releaseDirect();
        return;
      }
      // In a Starfighter mode the pilot sees their craft go for PILOT_HANDOVER_S before they take the next wingman (the
      // battle holds the squadron's controls for as long: World.kill). Copy pages, where the battle does not see the
      // craft die, start the wait here.
      if (this.world?.starfighterMode && this.possessedLeadId && this.possessedLeadId !== lead.id) {
        const w = this.world;
        if (this.leadLost?.id !== this.possessedLeadId) {
          if (!(e.handoverAt > w.time)) e.handoverAt = w.time + PILOT_HANDOVER_S;
          // (a copy page may have given the wingman to the pilot on the step that saw the craft go)
          if (!this.game.lock && w.isPossessed?.(lead)) w.setPossessed(this.player, 0);
          const cam = this.r.camera,
            gone = this.flownCraft;
          this.leadLost = {
            id: this.possessedLeadId,
            from: cam ? cam.position.clone() : null,
            at: gone && Number.isFinite(gone.x) ? [gone.x, gone.y, gone.z || 0] : null,
            back: Math.max(40, (gone?.hitRadius || 8) * 5)
          };
        }
        if (e.handoverAt > w.time) {
          this.fireHeld = false;
          this.heroAbilityPulse = 0;
          return;
        }
      }
      this.leadLost = null;
      this.flownCraft = lead;
      if (this.possessedLeadId && this.possessedLeadId !== lead.id) {
        sbfLog('Possession', `player fighter destroyed, auto-transferred to wingman ${lead.id}`);
        const caps = starfighterCapabilities(lead);
        this.torpAmmo = caps.torpMax;
        this.torpReloadTimer = 0;
        this.torpedoLockTimer = 0;
        const lockedInRts = !!lead.abilities?.some(a => a.active && a.def.kind === 'SPOILER_LOCK');
        if (this.flightInput) this.flightInput.sFoils = !lockedInRts;
        if (this.r.chase) {
          this.r.chase.fit(lead.hitRadius, lead.obj, lead.scale);
          this.r.chase.beginTransferGlide(this.r.camera);
        }
      }
      this.possessedLeadId = lead.id;
      // In a lockstep game the battle hands control to the next wingman itself when our fighter dies (World.kill).
      if (this.world && !this.game.lock && !this.world.isPossessed?.(lead))
        this.world.setPossessed ? this.world.setPossessed(this.player, lead.id) : (this.world.possessedEntityId = lead.id);
      const fi = (this.flightInput ||= new PlayerFlightInput());
      fi.notch = !!this.world?.starfighterMode;
      this.noteAttacker(lead);
      const canSFoils = shipHasSFoils(lead);
      if (!canSFoils && fi.sFoils === false) fi.sFoils = true;
      // (a menu over the battle has the controller, and the craft flies straight on)
      const menuUp = !!this.world?.starfighterMode && padMenuOpen();
      const polled = fi.pollGamepad(dt, null, menuUp);
      if (menuUp) fi.padYaw = fi.padPitch = fi.padRoll = 0;
      const pad = menuUp ? null : polled;
      // (a charged alternate fire from RB fires when RB is let go: chargeAlt)
      if (this.altCharge?.by === 'pad' && !pad?.altHeld) this.releaseAlt();
      if (pad) {
        if (pad.exitToRts) {
          this.togglePossession();
          return;
        }
        if (pad.toggleCamera) {
          fi.toggleCameraMode(!!this.world?.starfighterMode);
          if (this.r.chase) this.r.chase.mode = fi.cameraMode;
        }
        if (pad.toggleSFoils && canSFoils) {
          const now = performance.now();
          if (now - (this.lastSFoilAt || 0) >= 2200 && !lead?.foilsMoving?.()) {
            this.lastSFoilAt = now;
            fi.toggleSFoils();
          }
        }
        if (pad.toggleInvertPitch) {
          const inv = fi.toggleInvertPitch();
          this.game.message(inv ? 'PITCH · INVERTED' : 'PITCH · STANDARD', 'good');
        }
        if (pad.cycleThrottle) fi.cycleThrottlePreset();
        if (pad.targetLock) this.targetAhead(lead);
        else if (pad.lockNearest) {
          const best = this.findNearestEnemyFighter(lead);
          if (best) {
            this.battlefrontTarget = best;
            this.battlefrontTargetHp = null;
            this.torpedoLockTimer = 0;
            sbfLog('Targeting', `locked nearest target ${best.type?.name || best.id} (Gamepad)`);
          }
        }
        if (pad.heroAbility) this.heroAbilityKey();
        if (pad.fireTorp && fi.sFoils !== false) {
          const capsT = starfighterCapabilities(lead);
          const canTorp = capsT.canTorp && (this.torpAmmo ?? 0) > 0 && !(this.torpReloadTimer > 0.08);
          if (this.altFire(lead)) {
            if (!this.chargeAlt(lead, 'pad')) this.game.audio?.play?.('GUI_Bad_Sound');
          } else if (capsT.ionAlt) {
            this.fireTorpPulse = 0.12;
            this.fireTorpDumbfire = true;
          } else if (canTorp) {
            const hasLock = this.torpedoLockTimer >= 2.0 && this.battlefrontTarget && !this.battlefrontTarget.dead;
            this.fireTorpPulse = 0.35;
            this.fireTorpDumbfire = !hasLock;
            sbfLog('Weapons', hasLock ? 'launched Homing Torpedo (Gamepad)' : 'launched Dumbfire Torpedo (Gamepad)', {
              targetId: this.battlefrontTarget?.id || null
            });
          } else {
            this.game.audio?.play?.('GUI_Bad_Sound');
          }
        }
        if (pad.autoLevel) {
          fi.joyX = fi.joyY = 0;
          this.levelTimer = 2.0;
        }
        if (pad.wingAttack) this.setWingmanDirective('ATTACK MY TARGET', 1);
        if (pad.wingCover) this.setWingmanDirective('COVER ME', 2);
        if (pad.wingForm) this.setWingmanDirective('FORM UP', 3);
        if (pad.wingFormation) this.cycleWingmanFormation();
        if (pad.wingSpacing) this.cycleWingmanSpacing();
        if (this.world?.starfighterMode) {
          if (pad.cinePrev) this.cinemaStep(-1);
          if (pad.cineNext) this.cinemaStep(1);
        } else if (pad.hopSquadPrev) {
          this.hopBattlefrontSquadron(-1);
          return;
        } else if (pad.hopSquadNext) {
          this.hopBattlefrontSquadron(1);
          return;
        }
        if (pad.cycleHardpoint) this.cycleBattlefrontHardpoint();
        if (pad.toggleHelp) this.showBattlefrontControls = !this.showBattlefrontControls;
        if (pad.openMenu) {
          this.holdLiveScoreboard('pad', false);
          this.game.toggleMenu();
        } else {
          const online = !!(this.game.lock || this.game.sfNet);
          this.holdLiveScoreboard('pad', !!pad.scoreHeld || (online && !!pad.menuHeld));
          if (!online && pad.togglePause) this.game.togglePause();
        }
        if (pad.toggleHud) {
          this.hideBattlefrontHud = !this.hideBattlefrontHud;
          if (typeof document !== 'undefined') document.body.classList.toggle('sbf-hud-hidden', this.hideBattlefrontHud);
          sbfLog('HUD', this.hideBattlefrontHud ? 'HUD hidden (Gamepad)' : 'HUD visible (Gamepad)');
        }
      }
      const rollAxis = (held(k, 'FLIGHT_ROLL_LEFT') ? 1 : 0) - (held(k, 'FLIGHT_ROLL_RIGHT') ? 1 : 0);
      const throtDelta = ((held(k, 'FLIGHT_THROTTLE_UP') ? 1 : 0) - (held(k, 'FLIGHT_THROTTLE_DOWN') ? 1 : 0)) * dt * 1.1;
      if (throtDelta) fi.stepThrottle(throtDelta);
      const boostHeld = held(k, 'FLIGHT_BOOST') || !!pad?.boost;
      if (lead) fi.boostTank = boostTankOf(lead.type);
      fi.applyToDirect(D, dt, rollAxis, boostHeld);
      // Cancel smooth takeover / auto-level immediately if player gives any steering/roll input.
      const playerSteered = Math.abs(D.turn) > 0.04 || Math.abs(D.pitch) > 0.04 || Math.abs(D.roll) > 0.04;
      if (playerSteered) {
        this.takeoverGrace = 0;
        this.takeoverAutoRight = 0;
        this.levelTimer = 0;
      }
      if (this.takeoverGrace > 0) {
        this.takeoverGrace = Math.max(0, this.takeoverGrace - dt);
      } else if (this.takeoverAutoRight > 0) {
        this.takeoverAutoRight = Math.max(0, this.takeoverAutoRight - dt);
      }
      if (this.levelTimer > 0) {
        this.levelTimer = Math.max(0, this.levelTimer - dt);
        D.level = true;
      } else if (this.takeoverGrace <= 0 && this.takeoverAutoRight > 0) {
        D.level = true;
      } else {
        D.level = false;
      }
      sbfThrottle('flight', 1000, 'Flight', `pos=(${Math.round(lead.x)},${Math.round(lead.y)},${Math.round(lead.z)})`, {
        spd: Math.round(lead.speed),
        throt: Math.round(fi.throttle * 100) + '%',
        ab: Math.round(fi.afterburner * 100) + '%',
        cam: fi.cameraMode,
        sFoils: fi.sFoils
      });
      const C = this.r.chase;
      if (C && C.on) {
        C.paused = !!this.game.paused;
        C.lookBehind = held(k, 'FLIGHT_LOOK_BEHIND') || !!pad?.lookBehind;
        if (pad?.freeLook) C.freeLook(pad.freeLookX * dt * 420, pad.freeLookY * dt * 420);
        C.freeLookActive = !!this.freeLookHeld || !!pad?.freeLook;
        // Cruising widens the view and lengthens the streaks (sfcruise.js). In the Starfighter modes a boost goes no
        // faster than full throttle outside a cruise, so it shows less than it does elsewhere.
        const cruise = this.world.starfighterMode ? cruiseShare(lead, lead.maxSpeed * sfCraftFlight(lead.type).pace) : 0;
        C.cruise = (C.cruise || 0) + (cruise - (C.cruise || 0)) * Math.min(1, dt * 4);
        C.setFlightPose(
          lead.x,
          lead.y,
          lead.z,
          lead.heading,
          lead.pitch || 0,
          lead.roll || 0,
          fi.cameraMode,
          fi.throttle + C.cruise,
          this.world.starfighterMode ? fi.boostVisual * 0.45 : fi.boostVisual,
          D.turn || 0,
          D.pitch || 0,
          D.roll || 0,
          lead.type?.name || '',
          lead.speed || 0,
          {
            fighter: lead,
            target: this.battlefrontTarget,
            targetHp: this.battlefrontTargetHp?.unit === this.battlefrontTarget ? this.battlefrontTargetHp : null,
            world: this.world,
            throttle: fi.throttle,
            afterburner: fi.afterburner,
            sFoils: fi.sFoils,
            hasSFoils: canSFoils,
            hasAutoTurret: !!playerPhysicsForShip(lead.type).hasAutoTurret,
            canTorp: starfighterCapabilities(lead).canTorp,
            ordnanceKind: starfighterCapabilities(lead).ordnanceKind,
            altFire: this.altFire(lead),
            altWait: lead.fstate?.altCd || 0,
            altCharge: this.altCharged(),
            torpedoLock: this.torpedoLockTimer || 0,
            torpInRange: !!this.torpInRange,
            // (the cockpit's speed and gun heat bars, in the Starfighter modes)
            ...(this.world.starfighterMode
              ? {
                  speedTop: lead.maxSpeed * sfCraftFlight(lead.type).pace,
                  cruiseTop: cruiseSpeed(lead, lead.maxSpeed * sfCraftFlight(lead.type).pace),
                  heat: heatOf(lead, this.world.time),
                  heatWarn: HEAT.warn,
                  gunsLocked: gunsLocked(lead, this.world.time)
                }
              : {}),
            torpReload: this.torpReloadTimer || 0,
            torpAmmo: this.torpAmmo ?? 6,
            wingmanMode: D.wingmanMode || 0,
            wingmanOrder: this.wingmanDirective || 'ENGAGE AT WILL',
            wingmanFormation: this.wingmanFormationLabel || 'DAGGERS',
            wingmanSpacing: this.wingmanSpacingLabel || 'REGULAR'
          }
        );
      }
      if (this.battlefrontTarget && this.battlefrontTarget.dead) {
        // Auto-switch to the closest visible enemy when the currently tracked target is destroyed.
        const nextTgt = this.findNearestEnemyFighter(lead);
        this.battlefrontTarget = nextTgt || null;
        this.battlefrontTargetHp = null;
        this.torpedoLockTimer = 0;
        if (nextTgt) sbfLog('Targeting', `auto-switched to nearest enemy ${nextTgt.type?.name || nextTgt.id}`);
      }
      if (this.battlefrontTargetHp && !this.battlefrontTargetHp.alive) {
        // Auto-advance to the next alive destroyable hardpoint on the same target.
        const rem = this.targetableHardpointsOf(this.battlefrontTarget);
        this.battlefrontTargetHp = rem.length ? this.pickHardpointNearAim(lead, this.battlefrontTarget, 45) || rem[0] : null;
      }
      const locked = this.battlefrontTarget;
      const lockedHp = this.battlefrontTargetHp && this.battlefrontTargetHp.alive && this.battlefrontTargetHp.unit === locked ? this.battlefrontTargetHp : null;
      const lockedPos = lockedHp && typeof lockedHp.worldPos === 'function' ? lockedHp.worldPos({ x: 0, y: 0, z: 0 }) : locked;
      const physCur = playerPhysicsForShip(lead.type);
      const lockNeed = locked && !locked.isFighter ? physCur.torpLockTime : 2.0;
      const prevLock = this.torpedoLockTimer || 0;
      if (this.torpReloadTimer > 0) this.torpReloadTimer = Math.max(0, this.torpReloadTimer - dt);
      const capsNow = starfighterCapabilities(lead);
      const isMissileShip = capsNow.ordnanceKind === 'missile';
      const lockedDist = lockedPos ? Math.hypot(lockedPos.x - lead.x, lockedPos.y - lead.y, (lockedPos.z || 0) - (lead.z || 0)) : Infinity;
      // EaW proton torpedoes have 2200m max flight distance -> 1850m effective lock range (Concussion Missiles are unguided dumbfire.)
      const torpLockMaxRange = 1850 + (lockedHp ? 120 : locked?.hitRadius || 0);
      const lockedAngPad = locked
        ? Math.min(0.7, Math.atan2(lockedHp ? 65 : Math.max(locked.hitRadius || 0, locked.visualRadius || 0) * 0.85, Math.max(20, lockedDist)))
        : 0;
      const lockCone = (20 * Math.PI) / 180 + lockedAngPad;
      // Whether a torpedo could be locked on from here, which the cockpit's targeting computers show (sfcockpitscopes.js).
      // False without a guided torpedo left to fire.
      this.torpInRange = !!(!isMissileShip && capsNow.canTorp && locked && lockedPos && (this.torpAmmo ?? 0) > 0 && lockedDist <= torpLockMaxRange);
      if (
        this.torpInRange &&
        !(this.torpReloadTimer > 0) &&
        this.world.inCone(lead, lockedPos.x, lockedPos.y, lockedPos.z || 0, lockCone, lockCone, Infinity)
      ) {
        this.torpedoLockTimer = Math.min(2.0, prevLock + (dt * 2.0) / lockNeed);
        const nowLockMs = performance.now();
        if (prevLock < 2.0 && this.torpedoLockTimer >= 2.0) {
          this.game.audio?.play?.('GUI_TOGGLE_ROCKET_ATTACK_ON');
          setTimeout(() => this.game.audio?.play?.('GUI_TOGGLE_ROCKET_ATTACK_ON'), 120);
        } else if (this.torpedoLockTimer > 0.15 && this.torpedoLockTimer < 2.0) {
          const pingGap = this.torpedoLockTimer > 1.2 ? 240 : 400;
          if (nowLockMs - (this.lastLockPingAt || 0) > pingGap) {
            this.lastLockPingAt = nowLockMs;
            // (quiet: a lock takes a few of them)
            if (this.game.audio) this.game.audio.boostNext = 0.45;
            this.game.audio?.play?.('GUI_Button_Press_2_SFX');
          }
        }
      } else {
        this.torpedoLockTimer = 0;
      }
      // Always keep forward aim spot fresh so dumbfire Concussion Missiles & unlocked Torpedoes fire cleanly even when a target is locked.
      const cpSpot = Math.cos(lead.pitch || 0);
      D.spot.x = lead.x + Math.cos(lead.heading) * cpSpot * 2000;
      D.spot.y = lead.y + Math.sin(lead.heading) * cpSpot * 2000;
      D.spot.z = (lead.z || 0) + Math.sin(lead.pitch || 0) * 2000;
      if (locked) {
        D.target = locked;
        D.targetHp = this.battlefrontTargetHp;
      } else {
        D.target = D.spot;
        D.targetHp = null;
      }
      if (this.fireTorpPulse > 0) {
        this.fireTorpPulse = Math.max(0, this.fireTorpPulse - dt);
        D.fireTorp = true;
        D.torpDumbfire = !!this.fireTorpDumbfire;
        D.altCharge = this.altShot ?? 1;
      } else {
        D.fireTorp = false;
        D.torpDumbfire = false;
      }
      // (held long enough for the host to see it: the sim fires once for each press, sfheroabilities.js)
      D.heroAbility = this.heroAbilityPulse > 0;
      if (this.heroAbilityPulse > 0) this.heroAbilityPulse = Math.max(0, this.heroAbilityPulse - dt);
      // (a joined pilot's overheated guns stop on the host too: the trigger is let go for them)
      D.firing = (!!this.fireHeld || !!pad?.firing) && actionAllowed('FIRE') && !(this.world.starfighterMode && gunsLocked(lead, this.world.time));
      // Detect if an enemy fighter is closely tailing & aiming at the player for HUD threat alert,
      // and spot newly visible hostile squadrons entering sensor range so they never blend into the starfield.
      let threatOnSix = false;
      let spottedHostile = null;
      let incomingMissile = null;
      let bestMissileD2 = 1400 * 1400;
      const seenSet = (this.spottedHostileIds ||= new Set());
      const nowMs = performance.now();
      if (this.world.projectiles) {
        for (const p of this.world.projectiles) {
          if (!p || !p.missile || p.dead) continue;
          if ((p.team ?? p.owner?.team) === lead.player.team) continue;
          const dx = p.x - lead.x,
            dy = p.y - lead.y,
            dz = (p.z || 0) - (lead.z || 0);
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= bestMissileD2) continue;
          const targetedMe = p.target === lead || p.target === lead.squad;
          const closing = dx * (p.vx || 0) + dy * (p.vy || 0) + dz * (p.vz || 0) < -50;
          if (targetedMe || (d2 < 650 * 650 && closing)) {
            bestMissileD2 = d2;
            incomingMissile = {
              x: p.x,
              y: p.y,
              z: p.z || 0,
              dist: Math.round(Math.sqrt(d2)),
              isTorp: /TORP/i.test(p.def?.name || '')
            };
          }
        }
        if (incomingMissile) {
          // Subtle, low-volume cockpit RWR chime instead of loud rapid-fire GUI clack spam.
          const beepGap = incomingMissile.dist < 380 ? 680 : 1200;
          if (nowMs - (this.lastMissileBeepAt || 0) > beepGap) {
            this.lastMissileBeepAt = nowMs;
            const ctx = this.game.audio?.ctx;
            if (ctx && ctx.state === 'running') {
              try {
                const t0 = ctx.currentTime;
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(incomingMissile.dist < 380 ? 880 : 720, t0);
                osc.frequency.exponentialRampToValueAtTime(incomingMissile.dist < 380 ? 660 : 540, t0 + 0.09);
                gain.gain.setValueAtTime(0.0001, t0);
                gain.gain.linearRampToValueAtTime(0.038, t0 + 0.012);
                gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(t0);
                osc.stop(t0 + 0.12);
              } catch {}
            }
          }
        }
      }
      // An enemy craft settling on the pilot's tail, and the pilot leaving the battle, heard with the HUD off too.
      const audio = this.game.audio;
      if (this.world.starfighterMode && audio?.play && !this.world.winner) {
        if ((lead.oobTimer || 0) > 0 && !lead.hyper && nowMs - (this.lastOobAlarmAt || 0) > SF_OOB_ALARM_EVERY) {
          this.lastOobAlarmAt = nowMs;
          audio.boostNext = 0.6;
          audio.play('SFX_UMP_EmpireKesselAlarm');
        }
      }
      const units = this.world.units,
        at = shownAt(this.world),
        near2 = (2400 + AT_SLACK) ** 2,
        lz = lead.z || 0;
      for (let i = 0; i < units.length; i++) {
        // (most of a big battle's units are too far off to count: where each is shown is read side by side first)
        if (at !== null) {
          const ax = at[3 * i] - lead.x,
            ay = at[3 * i + 1] - lead.y,
            az = at[3 * i + 2] - lz;
          if (!(ax * ax + ay * ay + az * az <= near2)) continue;
        }
        const u = units[i];
        if (u.dead || u.player.id < 0 || u.player.team === lead.player.team) continue;
        const d2 = (u.x - lead.x) ** 2 + (u.y - lead.y) ** 2 + ((u.z || 0) - (lead.z || 0)) ** 2;
        if (u.isFighter && d2 < 520 * 520 && this.world.inCone(u, lead.x, lead.y, lead.z || 0, 0.45, 0.45, 520 * 520)) threatOnSix = true;
        if (d2 < 2400 * 2400 && (!this.world.viewerSees || this.world.viewerSees(u))) {
          const gid = u.squad ? `sq:${u.squad.id}` : `u:${u.id}`;
          if (!seenSet.has(gid)) {
            seenSet.add(gid);
            if (!spottedHostile && nowMs - (this.lastSpotAlertAt || 0) > 4500) {
              this.lastSpotAlertAt = nowMs;
              spottedHostile = displayName(u.squad?.type || u.type);
              this.game.audio?.play?.('GUI_Button_Press_2_SFX');
            }
          }
        }
      }
      // The Hangar re-arm is counted by the battle on the craft's own controls (in a lockstep game those are not ours, D).
      const SD = e.direct || D;
      if (SD.rearmAdd > 0) {
        const add = SD.rearmAdd;
        SD.rearmAdd = 0;
        const capMax = starfighterCapabilities(lead).torpMax;
        if (capMax > 0 && (this.torpAmmo ?? 0) < capMax) {
          this.torpAmmo = Math.min(capMax, (this.torpAmmo ?? 0) + add);
          if (this.torpAmmo >= capMax) this.playFactionSfx('SFXEvent_Build_Complete', 'GUI_TOGGLE_ROCKET_ATTACK_ON');
        }
      }
      const sfHud = this.world.starfighterMode ? this.world.starfighterMode.getHudState(this.player) : null;
      const curHyperFrac = lead?.hyper
        ? rideFrac(lead.hyper)
        : this.sfHyperExitUntil && this.sfHyperExitUntil > nowMs
          ? ((this.sfHyperExitUntil - nowMs) / 720) * 0.64
          : 0;
      if (this.r.chase) this.r.chase.hyperFrac = curHyperFrac;
      this.pendingHudState = {
        width: this.r.width,
        height: this.r.height,
        camera: this.r.camera,
        world: this.world,
        fighter: lead,
        flightInput: fi,
        // (a Starfighter battle online cannot pause: the pause key holds the scoreboard up)
        online: !!(this.game.lock || this.game.sfNet),
        target: locked,
        targetHp: this.battlefrontTargetHp,
        torpedoLock: this.torpedoLockTimer,
        canTorp: capsNow.canTorp,
        ordnanceKind: capsNow.ordnanceKind,
        altFire: this.altFire(lead),
        altWait: lead.fstate?.altCd || 0,
        altCharge: this.altCharged(),
        torpAmmo: this.torpAmmo ?? 6,
        heroAbility: this.world?.starfighterMode ? this.heroAbilityShown() : null,
        accelNorm: this.r.chase?.accelNorm || 0,
        cockpitBlend: this.r.chase?.cockpitBlend || 0,
        hullBlend: this.r.chase?.hullBlend || 0,
        strain: this.world?.starfighterMode ? this.r.chase?.strain || 0 : 0,
        cruise: this.world?.starfighterMode ? this.r.chase?.cruise || 0 : 0,
        heat: this.world?.starfighterMode ? heatOf(lead, this.world.time) : 0,
        gunsLocked: !!this.world?.starfighterMode && gunsLocked(lead, this.world.time),
        // (Hardcore's HUD has no "enemy on your six" and no lead marker: sfhardcore.js)
        hardcore: !!this.world?.starfighterMode && hardcoreOn(this.world),
        threatOnSix: this.world?.starfighterMode && hardcoreOn(this.world) ? false : this.tailAlarm(threatOnSix, nowMs),
        incomingMissile,
        spottedHostile,
        oobTimer: lead && !lead.hyper ? lead.oobTimer || 0 : 0,
        zEdge: this.zEdgeWarn(lead, nowMs),
        sfRepairing: !!lead?.sfRepairing,
        spawnProtectLeft: Math.max(0, (lead?.spawnProtectUntil || 0) - (this.world?.time || 0)),
        hyperExitFrac: 0,
        sfMode: sfHud,
        sfBanner: this.sfNotices.live('banner')[0] || null,
        sfReward: this.sfNotices.live('reward')[0] || null,
        sfNews: this.sfNotices.live('news'),
        sfFeed: this.sfNotices.live('feed'),
        hideHud: !!this.hideBattlefrontHud,
        paused: !!this.game.paused,
        wingmanOrder: this.wingmanDirective || 'ENGAGE AT WILL',
        wingmanSpacing: this.wingmanSpacingLabel || 'REGULAR',
        wingmanFormation: this.wingmanFormationLabel || 'DAGGERS',
        hasSFoils: canSFoils,
        hasAutoTurret: !!physCur.hasAutoTurret,
        showControls: !!this.showBattlefrontControls
      };
      return;
    } else {
      D.turn = (held(k, 'SCROLL_RIGHT') ? 1 : 0) - (held(k, 'SCROLL_LEFT') ? 1 : 0);
      D.throttle = (held(k, 'SCROLL_UP') ? 1 : 0) - (held(k, 'SCROLL_DOWN') ? 1 : 0);
    }
    const lead = e.isSquad ? e.fighters[0] : e,
      C = this.r.chase;
    if (C && C.on) {
      if (lead) C.setPivot(lead.x, lead.y, lead.z);
      const c = (this.centre ||= { x: 0, y: 0, z: 0 }),
        W = this.r.width / 2,
        H = this.r.height / 2;
      C.aimPoint(this.r.camera, lead ? lead.z : 0, C.dist + 3000, c);
      let t = null;
      const h = this.pick(W, H);
      if (h && !h.dead && h.player.id >= 0 && h.player.team !== this.player.team) {
        if (h.isSquad) {
          let bd = Infinity;
          for (const f of h.fighters) {
            const p = this.screenOf(f, (this.centreP ||= {})),
              d = (p.x - W) ** 2 + (p.y - H) ** 2;
            if (!f.dead && d < bd) {
              bd = d;
              t = f;
            }
          }
        } else t = h;
      }
      if (!t) {
        D.spot.x = c.x;
        D.spot.y = c.y;
        D.spot.z = c.z;
        t = D.spot;
      }
      D.target = t;
      D.firing = !!this.fireHeld;
      C.aim(this.world.directBears(e, t) ? 'in' : 'out');
      return;
    }
    const g = m.inside ? this.r.pickGround(m.x, m.y, undefined, lead ? lead.z : 0) : null;
    let t = null;
    const h = m.inside ? this.pick(m.x, m.y) : null;
    if (h && !h.dead && h.player.id >= 0 && h.player.team !== this.player.team) {
      if (h.isSquad) {
        let bd = Infinity;
        for (const f of h.fighters) {
          const d = g ? (f.x - g.x) ** 2 + (f.y - g.y) ** 2 : 0;
          if (!f.dead && d < bd) {
            bd = d;
            t = f;
          }
        }
      } else t = h;
    }
    if (!t && g) {
      D.spot.x = g.x;
      D.spot.y = g.y;
      D.spot.z = lead ? lead.z : 0;
      t = D.spot;
    }
    D.target = t;
    D.firing = !!this.fireHeld && !!t;
  }

  updateMoveDrag() {
    const md = this.moveDrag,
      m = this.mouse;
    md.movers = md.movers.filter(s => !s.dead && !(s.isSquad && !s.fighters.length));
    if (!md.movers.length) {
      this.endMoveDrag();
      return;
    }
    if (!md.on && (md.single ? Math.max(Math.abs(m.x - md.sx), Math.abs(m.y - md.sy)) > db.constants.num('MinimumDragDistance', 4) : Math.hypot(m.x - md.sx, m.y - md.sy) > 8)) {
      md.on = true;
      md.ghosts = md.movers.map(s => this.r.makeGhost(ghostModels(s.type)));
    }
    if (!md.on) return;
    const g = this.r.pickGround(m.x, m.y);
    if (!g) return;
    if (md.single) {
      if (Math.hypot(g.x - md.a.x, g.y - md.a.y) < 1) return;
      const s = md.movers[0],
        p = md.turn ? { x: s.x, y: s.y } : md.a;
      md.face = Math.atan2(g.y - md.a.y, g.x - md.a.x);
      md.at = [p];
      md.ghosts[0].set(p.x, p.y, md.face, true);
      showHand([s.type], m.x, m.y);
      return;
    }
    const L = laidOut(
      md.movers.map(s => s.type),
      md.ghosts.map(gh => Math.max(40, gh.radius || 0)),
      md.perm,
      r => stretched(r, 30, md.a, g)
    );
    md.at = L.pts;
    md.face = L.facing;
    md.ghosts.forEach((gh, i) => gh.set(L.pts[i].x, L.pts[i].y, L.facing, true));
    showHand(
      L.seq.map(i => md.movers[i].type),
      m.x,
      m.y
    );
  }

  endMoveDrag() {
    const md = this.moveDrag;
    if (!md) return;
    for (const gh of md.ghosts) gh.remove();
    this.moveDrag = null;
    if (!this.placing) showHand(null);
  }

  finishMoveDrag(md, attackMove) {
    if (!md.at) return;
    if (md.turn) {
      this.game.command({ c: 'face', u: ids(md.movers), h: md.face });
      return;
    }
    const w = this.world,
      clampP = p => ({ x: Math.max(w.min.x, Math.min(w.max.x, p.x)), y: Math.max(w.min.y, Math.min(w.max.y, p.y)) });
    const p = md.movers.map((s, i) => {
      const q = clampP(md.at[i]);
      return [s.id, q.x, q.y];
    });
    this.game.command({ c: 'formmove', p, h: md.face, attack: !!attackMove });
    for (const [, x, y] of p) this.pings.push({ x, y, t: 0, color: attackMove ? '#ffb347' : '#6be675', r: 30 });
    this.sayMove(md.movers, p[0][1], p[0][2], attackMove);
  }

  startPlacing(type, dragging) {
    this.cancelPlacing();
    this.placing = { list: [], ghosts: [], slots: [], dragging, ok: false, x: 0, y: 0, heading: 0, turned: false, why: '' };
    this.addPlacing(type);
    if (this.placing && !this.placing.list.length) this.cancelPlacing();
  }

  // A placement for another tool (the sandbox): the same ghosts, formation, wheel turning and drag line as calling in
  // reinforcements, without the reinforcement pool, unit cap or reinforcement zones. onPlace gets the spots and facing
  // of a click and returns whether to stay on for another.
  startCustomPlacing(types, onPlace) {
    this.cancelPlacing();
    const pl = (this.placing = { list: [], ghosts: [], slots: [], dragging: false, ok: false, x: 0, y: 0, heading: 0, turned: false, why: '', onPlace });
    for (const type of types) {
      pl.list.push(type);
      pl.ghosts.push(this.r.makeGhost(ghostModels(type)));
    }
    pl.slots = formation(
      pl.ghosts.map(g => Math.max(40, g.radius || 0)),
      30
    );
    this.hudTimer = 0;
  }

  addPlacing(type) {
    const pl = this.placing;
    if (!pl || pl.dragging) {
      if (!pl || pl.list.length) return this.startPlacing(type, false);
    }
    const have = this.player.reinforcements.filter(t => t === type).length;
    let picked = reinforcePop(type);
    for (const t of pl.list) picked += reinforcePop(t);
    if (pl.list.filter(t => t === type).length >= have || picked > this.world.popRoom(this.player)) {
      this.game.audio.play('GUI_Bad_Sound');
      return;
    }
    pl.list.push(type);
    pl.ghosts.push(this.r.makeGhost(ghostModels(type)));
    pl.slots = formation(
      pl.ghosts.map(g => Math.max(40, g.radius || 0)),
      30
    );
    this.hudTimer = 0;
  }

  cancelPlacing() {
    if (!this.placing) return;
    for (const g of this.placing.ghosts) g.remove();
    this.placing = null;
    showHand(null);
  }

  updatePlacing() {
    const pl = this.placing;
    const g = this.r.pickGround(this.mouse.x, this.mouse.y);
    if (!g) {
      pl.ok = false;
      showHand(pl.dragging ? null : pl.list, this.mouse.x, this.mouse.y);
      return;
    }
    pl.x = g.x;
    pl.y = g.y;
    if (!pl.turned) {
      const sp = this.player.spawnPoints?.[0];
      if (sp && Number.isFinite(sp.heading)) pl.heading = sp.heading;
      else {
        const st = this.player.station;
        const bx = st && !st.dead ? st.x : 0,
          by = st && !st.dead ? st.y : 0;
        const d = Math.hypot(g.x - bx, g.y - by);
        pl.heading = d > 200 ? Math.atan2(g.y - by, g.x - bx) : Math.atan2(-by, -bx);
      }
    }
    let at = null,
      heading = pl.heading;
    const pr = pl.press,
      radii = pl.ghosts.map(gh => Math.max(40, gh.radius || 0));
    let L;
    if (pr && pl.list.length === 1 && Math.hypot(this.mouse.x - pr.sx, this.mouse.y - pr.sy) > 8) {
      L = { pts: [{ x: pr.x, y: pr.y }], seq: [0] };
      at = L.pts;
      heading = pl.heading = Math.atan2(g.y - pr.y, g.x - pr.x);
      pl.turned = true;
    } else if (pr && Math.hypot(this.mouse.x - pr.sx, this.mouse.y - pr.sy) > 8) {
      L = laidOut(pl.list, radii, pl.perm || 0, r => stretched(r, 30, pr, g));
      at = L.pts;
      if (globalThis.reinforceTurn !== false) heading = L.facing;
    } else {
      const c = pr || g;
      L = laidOut(pl.list, radii, pl.perm || 0, r => formation(r, 30).map(o => slotAt(o, c.x, c.y, pl.heading)));
      at = L.pts;
    }
    showHand(pl.dragging ? null : L.seq.map(i => pl.list[i]), this.mouse.x, this.mouse.y);
    pl.at = at;
    pl.face = heading;
    pl.why = '';
    pl.ok = true;
    pl.ghosts.forEach((gh, i) => {
      const p = at[i],
        why = pl.onPlace ? '' : this.world.cantReinforce(this.player, p.x, p.y, gh.radius || 0, pl.list[i], heading) || '';
      if (why && !pl.why) pl.why = why;
      gh.set(p.x, p.y, heading, !why);
    });
    pl.ok = !pl.why;
  }

  turnPlacing(delta) {
    const pl = this.placing;
    if (pl.press) return;
    pl.turned = true;
    pl.heading += Math.sign(delta) * WHEEL_TURN;
  }

  finishPlacing(x, y) {
    const pl = this.placing;
    if (!pl) return;
    this.mouse.x = x;
    this.mouse.y = y;
    this.updatePlacing();
    if (!pl.ok) {
      this.game.message(pl.why || 'Cannot call reinforcements there', 'bad');
      this.game.audio.play('GUI_Bad_Sound');
      return;
    }
    if (pl.onPlace) {
      const keep = pl.onPlace(
        pl.list.map((type, i) => ({ type, x: pl.at[i].x, y: pl.at[i].y })),
        pl.face
      );
      pl.press = null;
      if (!keep) this.cancelPlacing();
      return;
    }
    let r = null;
    for (let i = 0; i < pl.list.length; i++) {
      const p = pl.at[i];
      r = this.game.command({ c: 'reinforce', type: pl.list[i].name, x: p.x, y: p.y, h: pl.face });
      if (r && r.why) return;
    }
    const one = pl.list.length === 1 && pl.list[0],
      left = one ? this.player.reinforcements.filter(t => t === one).length - (r ? 0 : 1) : 0;
    const more = left > 0 && this.keys.has('ShiftLeft');
    if (!more) this.cancelPlacing();
    this.hudTimer = 0;
  }

  refreshReinforcements() {
    const el = $('reinforce'),
      pool = this.player.reinforcements;
    const counts = new Map();
    for (const t of pool) counts.set(t, (counts.get(t) || 0) + 1);
    const sig = [...counts].map(([t, n]) => t.name + n).join();
    if (sig === this.reinSig) return;
    this.reinSig = sig;
    el.replaceChildren();
    if (!counts.size) return;
    const head = document.createElement('div');
    head.className = 'head';
    head.innerHTML = '<span>Reinforcements</span><span>drag onto the map</span>';
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const [t, n] of counts) {
      const d = document.createElement('div');
      d.className = 'b';
      const url = iconFor(t);
      if (url) d.style.backgroundImage = `url(${url})`;
      else d.innerHTML = `<span class="label">${html(typeName(t))}</span>`;
      const c = document.createElement('span');
      c.className = 'n';
      c.textContent = n > 1 ? n : '';
      d.appendChild(c);
      d.title = typeName(t);
      d.onmousedown = ev => {
        if (ev.button === 0) {
          ev.preventDefault();
          if (globalThis.multiPlace === false) this.startPlacing(t, true);
          else this.reinPress = t;
        }
      };
      d.onmouseleave = ev => {
        if (this.reinPress === t && ev.buttons & 1) {
          this.reinPress = null;
          this.startPlacing(t, true);
        }
      };
      d.onmouseup = ev => {
        if (ev.button === 0 && this.reinPress === t) {
          this.reinPress = null;
          this.addPlacing(t);
        }
      };
      grid.appendChild(d);
    }
    el.append(head, grid);
  }

  // The Hero Ability key, in the Starfighter modes: a Hero craft fires its first ability ready (sfheroabilities.js).
  heroAbilityKey() {
    if (!this.world?.starfighterMode) return;
    const shown = this.heroAbilityShown();
    if (!shown.length) return;
    if (!shown.some(a => (a[3] <= 0 && a[2] <= 0 && !a[5]) || (a[0] === 'STEALTH' && a[2] > 0))) {
      this.game.audio?.play?.('GUI_Bad_Sound');
      return;
    }
    this.heroAbilityPulse = 0.3;
  }

  // What the pilot's HUD shows of the flown craft's Hero abilities (sfheroabilities.js heroAbilityView): its own, or on a
  // page that shows another's battle (a joined pilot, or a battle on its own thread) the host's word, counted down.
  heroAbilityShown() {
    const lead = this.flownLead?.();
    if (!lead || lead.dead) return [];
    // (a new craft starts with nothing on)
    if (this.heroModsLead !== lead) {
      this.heroModsLead = lead;
      this.heroTurboOn = this.heroRapidOn = false;
    }
    const copy = !!(this.world.netCopy || this.game.sfNet?.role === 'client' || this.game.sfThread);
    let list;
    if (copy) {
      const note = this.heroAbilityNote;
      if (!note) return [];
      const gone = Math.max(0, this.world.time - note.at);
      list = note.list.map(([k, label, on, wait, whole]) => [k, label, on > 0 ? Math.max(0, on - gone) : 0, on > 0 ? 0 : Math.max(0, wait - gone), whole]);
    } else list = heroAbilityView(lead);
    const turbo = list.some(a => a[0] === 'TURBO' && a[2] > 0),
      rapid = list.some(a => a[0] === 'POWER_TO_WEAPONS' && a[2] > 0);
    // (SLAM fills the afterburner as it starts)
    if (turbo && !this.heroTurboOn && this.flightInput) this.flightInput.afterburner = 1;
    // (a page that flies a copy of its craft fires its guns and sets its pace itself: Rapid Fire and SLAM there too)
    if (copy && lead.mods) {
      const R = SF_HERO_RULES;
      if (rapid !== !!this.heroRapidOn) lead.mods.gunRate = rapid ? R.POWER_TO_WEAPONS.gunRate : 1;
      if (turbo !== !!this.heroTurboOn) lead.mods.speed = turbo ? lead.mods.speed * R.TURBO.speed : lead.mods.speed / R.TURBO.speed;
    }
    this.heroTurboOn = turbo;
    this.heroRapidOn = rapid;
    // (and, for one aimed at a target, why it cannot go off at the pilot's locked target now)
    const D = this.ctl,
      at = D?.target && D.target !== D.spot ? D.target : null;
    return list.map(a => [...a.slice(0, 5), heroAbilityBlock(lead, a[0], at)]);
  }

  useAbilityAt(n) {
    const kind = this.bar ? this.bar.abilityAt(n)?.kind : [...new Set(this.mine().flatMap(s => s.abilities.map(a => a.def.kind)))][n - 1];
    if (kind) this.useAbility(kind);
  }

  useAbility(kind = null) {
    const mine = this.mine();
    if (!kind) {
      for (const s of mine)
        if (s.abilities.length) {
          kind = s.abilities[0].def.kind;
          break;
        }
    }
    const users = mine.filter(s => s.abilityState(kind));
    if (!users.length) return;
    const def = users[0].abilityState(kind).def;
    const anyActive = users.some(s => s.abilityState(kind).active);
    const ready = s => {
      const st = s.abilityState(kind),
        lead = s.isSquad ? s.fighters[0] || s : s;
      return !st.active && !(st.cooldown > 0) && !((lead.abilityLock || 0) > this.world.time);
    };
    const turnOn = users.some(ready);
    if (!anyActive && !turnOn) return;
    if (def.target !== 'none' && (turnOn || users.some(s => autoRetarget(s.abilityState(kind))))) {
      this.arm(this.armed === 'ability:' + kind ? null : 'ability:' + kind);
      return;
    }
    const r = this.game.command({ c: 'ability', u: ids(users), kind, on: turnOn });
    if (!r || r.ok) {
      const t = this.player.faction
        .tuples('SFXEvent_GUI_Toggle_Non_Hero_Ability_' + (turnOn ? 'On' : 'Off'))
        .find(x => x[0].toUpperCase() === kind);
      if (t && t[1]) this.game.audio.play(t[1]);
    }
    this.hudTimer = 0;
  }

  screenOf(s, out = {}) {
    const a = this.iconAt(s);
    if (!s.isSquad) return this.r.project(a.x, a.y, s.z, out);
    this.r.project(a.x, a.y, a.z, out);
    out.y -= ICON_LIFT * this.r.height;
    return out;
  }

  // How many logic frames of battle time went by since the overlay was last drawn (a fraction at a high frame rate,
  // none while the battle is paused). The battle time is the one being shown: the mirror's display clock when the
  // battle runs on its own thread.
  logicFramesSince() {
    const mirror = this.game.mirror,
      shown = mirror && mirror.clock !== undefined ? mirror.clock : this.world.time,
      before = this.overlayBattleTime;
    this.overlayBattleTime = shown;
    return before === undefined ? 0 : Math.max(0, Math.min(6, (shown - before) * 30));
  }

  layoutDogfights() {
    const w = this.world,
      want = (this.dfWant ||= new Map());
    want.clear();
    const g = w.dogs;
    if (!g) return;
    const P = (30 * this.r.height) / 768,
      c = (this._dfc ||= {}),
      m = (this._dfm ||= { x: 0, y: 0 }),
      me = this.player;
    for (const [key, l] of g.cells) {
      const n = l.length;
      if (!n) continue;
      w.dogCentre(key, m);
      this.r.project(m.x, m.y, l[0].type.num('Layer_Z_Adjust', 0), c);
      if (c.behind) continue;
      const cols = Math.ceil(Math.sqrt(n)),
        x0 = c.x - (Math.min(n, cols) * P) / 2;
      let x = x0,
        y = c.y,
        k = 0;
      for (const s of l) {
        if (s.dead || s.player !== me || !s.fighters.length) continue;
        // A squadron keeps its place in the cell's rows, but its icon only sits there while its fighters are at the
        // dogfight (ours). One that is still flying in, or was called back to the ship it guards, keeps its icon over
        // its fighters; before, the icon stayed at the dogfight far from the squadron until the fight was dropped.
        const middle = this.boxCentre(s, (this._bc ||= {})),
          z = middle.z,
          atDogfight = (middle.x - m.x) ** 2 + (middle.y - m.y) ** 2 <= DOGFIGHT_PLACE_REACH ** 2,
          q = atDogfight ? this.r.pickGround(x, y + ICON_LIFT * this.r.height, {}, z) : null;
        if (q) {
          q.z = z;
          want.set(s, q);
        }
        x += P;
        if (++k % cols === 0) {
          x = x0;
          y += P;
        }
      }
    }
  }

  boxCentre(s, out) {
    let x0 = Infinity,
      y0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      z1 = -Infinity;
    for (const f of s.fighters) {
      if (f.dead) continue;
      if (f.x < x0) x0 = f.x;
      if (f.x > x1) x1 = f.x;
      if (f.y < y0) y0 = f.y;
      if (f.y > y1) y1 = f.y;
      if (f.z < z0) z0 = f.z;
      if (f.z > z1) z1 = f.z;
    }
    if (x0 === Infinity) {
      out.x = s.x;
      out.y = s.y;
      out.z = s.type.num('Layer_Z_Adjust', 0);
    } else {
      out.x = (x0 + x1) / 2;
      out.y = (y0 + y1) / 2;
      out.z = (z0 + z1) / 2;
    }
    return out;
  }

  iconAt(s) {
    if (!s.isSquad) return s;
    const m = (this.icons ||= new WeakMap()),
      f = this.overlayFrame,
      parked = !s.direct && s.mode === 'idle' && s.about && s.about.cell;
    let p = m.get(s);
    if (!p) {
      const c = this.boxCentre(s, {});
      if (parked) {
        c.x = s.about.x;
        c.y = s.about.y;
        c.z = s.type.num('Layer_Z_Adjust', 0);
      }
      m.set(s, (p = { x: c.x, y: c.y, z: c.z, tx: c.x, ty: c.y, tz: c.z, v: 0, f, docked: false }));
      return p;
    }
    if (p.f === f) return p;
    const stale = f - p.f > 1;
    p.f = f;
    if (s.hyper || stale) {
      const c = this.boxCentre(s, (this._bc ||= {}));
      p.x = p.tx = c.x;
      p.y = p.ty = c.y;
      p.z = p.tz = c.z;
      p.v = 0;
      return p;
    }
    // An icon is docked at its place in one dogfight cell: when the squadron takes another cell it glides there
    // with its fighters instead of jumping to the new place.
    if (!(s.mode === 'combat' && s.target && s.target.isSquad) || p.dockedCell !== s.dogKey) p.docked = false;
    const slot = this.dfWant && this.dfWant.get(s);
    if (slot) {
      p.tx = slot.x;
      p.ty = slot.y;
      p.tz = slot.z;
      if (p.docked) {
        p.x = slot.x;
        p.y = slot.y;
        p.z = slot.z;
        return p;
      }
    } else if (!parked) {
      const c = this.boxCentre(s, (this._bc ||= {}));
      p.tx = c.x;
      p.ty = c.y;
      p.tz = c.z;
    }
    const lead = s.fighters[0],
      a = lead ? lead.type.num('Max_Thrust', 0) : 0;
    let top = 0;
    for (const u of s.fighters) if (u.speed > top) top = u.speed;
    top /= 30;
    const dx = p.tx - p.x,
      dy = p.ty - p.y,
      dz = p.tz - p.z,
      d = Math.hypot(dx, dy, dz);
    // The glide is the engine's, in logic frames: it runs for as much battle time as passed since the last drawn
    // frame. Run once per drawn frame it went several times too fast at a high frame rate, and the icon flew to a far
    // dogfight place long before its fighters, and back again when they turned to another target.
    const frames = this.logicFramesShown || 0;
    if ((slot || parked) && a > 0 && (p.v * p.v) / (2 * a) >= d) p.v -= a * frames;
    else p.v += a * frames;
    p.v = Math.max(0, Math.min(p.v, top));
    const glide = p.v * frames;
    if (d < glide || d < 1e-3) {
      p.x = p.tx;
      p.y = p.ty;
      p.z = p.tz;
      if (slot) {
        p.docked = true;
        p.dockedCell = s.dogKey;
      }
    } else {
      p.x += (dx / d) * glide;
      p.y += (dy / d) * glide;
      p.z += (dz / d) * glide;
    }
    return p;
  }

  screenRadius(s, sp) {
    const a = this.iconAt(s),
      c = this.r.camera.position;
    const d = Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z);
    const k = this.r.height / (2 * Math.tan((this.r.camera.fov * Math.PI) / 360) * d);
    return Math.max(12, (s.isSquad ? 80 : s.visualRadius) * k);
  }

  pick(x, y) {
    let best = null,
      bd = Infinity;
    const p = {},
      all = this.world.selectablesInto((this.picking ||= []));
    for (const s of all) {
      if (s._iconFrame !== this.overlayFrame || s.dead) continue;
      const h = s._iconSize / 2 + 2;
      if (Math.abs(x - s._iconX) > h || Math.abs(y - s._iconY) > h) continue;
      const d = Math.hypot(x - s._iconX, y - s._iconY);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    if (best) return best;
    for (const s of all) {
      if (!this.sees(s)) continue;
      this.screenOf(s, p);
      if (p.behind) continue;
      const r = this.screenRadius(s);
      let d = Math.hypot(p.x - x, p.y - y);
      if (d > r) {
        if (d > r * 4 || s.isSquad || !s.hpDriven || !this.hardpointAt(s, x, y, 26)) continue;
        d = r;
      }
      const score = d / r + r * 0.002;
      if (score < bd) {
        bd = score;
        best = s;
      }
    }
    return best;
  }

  // An ability aimed for units that are not selected (the Death Star II's superlaser switch).
  armAbilityFor(kind, users) {
    this.arm('ability:' + kind);
    this.armedUsers = users;
  }

  abilityUsers() {
    return this.armedUsers ? this.armedUsers.filter(unit => !unit.dead) : this.mine();
  }

  arm(mode) {
    this.armedUsers = null;
    if (
      mode &&
      mode !== 'special' &&
      mode !== 'beacon' &&
      !mode.startsWith('ability:') &&
      !this.mine().some(s => s.isSquad || s.isMobile || s.hasWeapons)
    )
      mode = null;
    this.armed = mode;
    this.hudTimer = 0;
  }

  runArmed(x, y, fast = false) {
    if (this.armed.startsWith('ability:')) return this.runAbility(this.armed.slice(8), x, y);
    if (this.armed === 'beacon') {
      const g = this.r.pickGround(x, y);
      if (g && this.game.beaconReady?.()) this.game.command({ c: 'beacon', x: g.x, y: g.y, z: 0 });
      return true;
    }
    if (this.armed === 'special') {
      const sp = playerSpecial(this.world, this.player),
        hit = this.pick(x, y);
      if (!sp) return true;
      if (!hit || !specialTargets(this.world, sp, hit)) {
        this.game.message('Not a valid target', 'bad');
        this.game.audio.play('GUI_Bad_Sound');
        return false;
      }
      const r = this.game.command({ c: 'special', t: hit.id });
      if (r && r.why) return true;
      this.pingTarget(hit, null, '#ff5a4d');
      return true;
    }
    const mine = this.mine().filter(s => s.isSquad || s.isMobile || s.hasWeapons);
    if (!mine.length) return true;
    const voice = this.voiceOf(mine);
    const hit = this.systemUnder(this.hover, x, y) || this.pick(x, y);
    const hostile = hit && hit.player.id >= 0 && hit.player.team !== this.player.team && !hit.isPad;
    if (this.armed === 'attack') {
      if (!hostile) {
        this.game.message('Select an enemy to attack', 'bad');
        return false;
      }
      const hp = this.hardpointAt(hit, x, y);
      this.game.command({ c: 'attack', u: ids(mine), t: hit.id, hp: hp && hit.hardpoints ? hit.hardpoints.indexOf(hp) : -1 });
      this.pingTarget(hit, hp, '#ff5a4d');
      this.sayAttack(mine, hp);
      return true;
    }
    if (this.armed === 'guard') {
      const friend = hit && hit.player.team === this.player.team && !hit.isPad && !mine.includes(hit) ? hit : null;
      const g = friend || this.r.pickGround(x, y);
      if (!g) return false;
      this.game.command({ c: 'guard', u: ids(mine), t: friend ? friend.id : 0, x: g.x, y: g.y });
      if (friend) this.pingTarget(friend, null, '#4fb3ff');
      else this.pings.push({ x: g.x, y: g.y, t: 0, color: '#4fb3ff', r: 50 });
      this.say(voice, 'SFXEvent_Guard', 'SFXEvent_Move');
      return true;
    }
    const g = this.r.pickGround(x, y);
    if (!g) return false;
    const w = this.world;
    g.x = Math.max(w.min.x, Math.min(w.max.x, g.x));
    g.y = Math.max(w.min.y, Math.min(w.max.y, g.y));
    const am = this.armed === 'attackmove',
      way = this.armed === 'waypoint';
    this.game.command({ c: 'move', u: ids(mine), x: g.x, y: g.y, attack: am, waypoint: way, fast: fast && !way });
    this.pings.push({ x: g.x, y: g.y, t: 0, color: am ? '#ffb347' : way ? '#7fd4ff' : '#6be675', r: 40 });
    this.sayMove(mine, g.x, g.y, am);
    return true;
  }

  runAbility(kind, x, y) {
    const users = this.abilityUsers().filter(s => s.abilityState(kind));
    if (!users.length) return true;
    const def = users[0].abilityState(kind).def;
    let target;
    if (def.target === 'unit') {
      target = this.pick(x, y);
      if (!target || target.player.id < 0 || target.player.team === this.player.team || target.isPad) {
        this.game.message('Select an enemy target', 'bad');
        return false;
      }
    } else {
      const hit = this.pick(x, y);
      target = hit && !hit.isPad ? { x: hit.x, y: hit.y, z: hit.z } : this.r.pickGround(x, y);
      if (!target) return false;
    }
    const r = this.game.command(
      def.target === 'unit'
        ? { c: 'ability', u: ids(users), kind, on: true, t: target.id }
        : { c: 'ability', u: ids(users), kind, on: true, x: target.x, y: target.y, z: target.z || 0 }
    );
    if (r && !r.ok) return false;
    if (def.target === 'unit') this.pingTarget(target, null, '#ffd76a');
    else {
      this.pings.push({ x: target.x, y: target.y, t: 0, color: '#ffd76a', r: 50 });
      this.radarClick(target.x, target.y, true);
    }
    if (kind === 'BARRAGE') this.say(this.voiceOf(users), 'SFXEvent_Barrage', 'SFXEvent_Attack');
    else if (def.target === 'unit') this.say(this.voiceOf(users), 'SFXEvent_Attack_With_Non_Hero_Ability', 'SFXEvent_Attack');
    this.hudTimer = 0;
    return true;
  }

  // The object under the mouse, once a frame. While the mouse rests, the hovered object stays hovered for as long
  // as the cursor is still on it: a squadron icon or a small ship crossing over it (own fighters swarming the
  // enemy they attack) no longer takes the hover for a frame and hands it back, which flipped the pointer between
  // the attack and the select or move pointer many times a second.
  updateHover(m) {
    const prev = this.hover,
      can = m.inside && !this.drag?.box && !this.placing,
      resting = can && !!prev && m.x === this.hoverX && m.y === this.hoverY;
    this.hoverX = m.x;
    this.hoverY = m.y;
    if (resting && this.stillUnder(prev, m.x, m.y)) return (this.hover = prev);
    const onSystem = prev && can && this.systemUnder(prev, m.x, m.y);
    this.hover = onSystem ? prev : can ? this.pick(m.x, m.y) : null;
    if (
      !this.hover &&
      prev &&
      !prev.dead &&
      !prev.isSquad &&
      prev.hpDriven &&
      m.inside &&
      this.sees(prev) &&
      this.amongHardpoints(prev, m.x, m.y)
    )
      this.hover = prev;
    return this.hover;
  }

  // Whether the cursor is still on this object by the tests pick() uses: its icon, its screen circle, or for a
  // ship with hardpoints a hardpoint or the spread of its hardpoints.
  stillUnder(s, x, y) {
    if (!s || s.dead || !this.sees(s) || hiddenInJump(s)) return false;
    if (s._iconFrame === this.overlayFrame) {
      const h = s._iconSize / 2 + 2;
      if (Math.abs(x - s._iconX) <= h && Math.abs(y - s._iconY) <= h) return true;
    }
    const p = this.screenOf(s, (this._still ||= {}));
    if (!p.behind && Math.hypot(p.x - x, p.y - y) <= this.screenRadius(s)) return true;
    return !s.isSquad && !!s.hpDriven && (!!this.hardpointAt(s, x, y, 26) || this.amongHardpoints(s, x, y));
  }

  systemUnder(unit, x, y) {
    if (!unit || unit.dead || unit.isSquad || !unit.hpDriven || !this.sees(unit)) return null;
    return this.hardpointAt(unit, x, y) ? unit : null;
  }

  amongHardpoints(unit, x, y, margin = 40) {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    const w = {},
      p = {};
    this.screenOf(unit, p);
    if (!p.behind) {
      x0 = x1 = p.x;
      y0 = y1 = p.y;
    }
    for (const h of unit.hardpoints) {
      if (!h.alive || !h.targetable || !h.destroyable) continue;
      h.worldPos(w);
      this.r.project(w.x, w.y, w.z, p);
      if (p.behind) continue;
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
    return x >= x0 - margin && x <= x1 + margin && y >= y0 - margin && y <= y1 + margin;
  }

  repairTarget(x, y) {
    const h = this.hover;
    if (!h || h.dead || !h.isStation || h.player.id < 0 || h.player.team !== this.player.team) return null;
    const hp = this.hardpointAt(h, x, y);
    return hp && hp.health < hp.maxHealth * 0.99 ? hp : null;
  }

  hardpointAt(unit, x, y, reach = 20) {
    if (unit.isSquad || !unit.hpDriven) return null;
    let best = null,
      bd = reach;
    const w = {},
      p = {};
    for (const h of unit.hardpoints) {
      if (!h.alive || !h.targetable || !h.destroyable) continue;
      h.worldPos(w);
      this.r.project(w.x, w.y, w.z, p);
      if (p.behind) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }

  canSelect(s) {
    const me = this.player;
    if (!s || s.dead || s.type.bool('Not_Really_Selectable')) return false;
    if (s.isPad) return s.padOwner === me;
    return s.player === me || (s.player.id >= 0 && s.player.team === me.team && s.type.bool('Is_Community_Property'));
  }

  select(list, add) {
    if (!add) for (const s of this.selection) s.selected = false;
    const next = add ? this.selection.slice() : [];
    const fresh = list.filter(s => !next.includes(s));
    for (const s of list) if (!next.includes(s)) next.push(s);
    this.selection = next;
    for (const s of next) s.selected = true;
    this.game.tacticalStory?.selected?.(fresh);
    if (list.length && list[0].player === this.player) {
      const t = this.voiceOf(list) || list[0].type;
      this.speak(t.str('SFXEvent_Select'));
    }
    this.selSig = '';
  }

  commandAt(x, y, attackMove, waypoint = false, fast = false) {
    const mine = this.mine().filter(s => s.isSquad || s.isMobile || s.hasWeapons);
    if (!mine.length) return;
    const hit = this.systemUnder(this.hover, x, y) || this.pick(x, y) || (this.hover && !this.hover.dead ? this.hover : null);
    const voice = this.voiceOf(mine);
    if (hit && hit.player.team !== this.player.team && hit.player.id >= 0 && !hit.isPad) {
      const hp = this.hardpointAt(hit, x, y);
      this.game.command({ c: 'attack', u: ids(mine), t: hit.id, hp: hp && hit.hardpoints ? hit.hardpoints.indexOf(hp) : -1 });
      this.pingTarget(hit, hp, '#ff5a4d');
      this.sayAttack(mine, hp);
      return;
    }
    const g = this.r.pickGround(x, y);
    if (!g) return;
    const w = this.world;
    g.x = Math.max(w.min.x, Math.min(w.max.x, g.x));
    g.y = Math.max(w.min.y, Math.min(w.max.y, g.y));
    this.game.command({ c: 'move', u: ids(mine), x: g.x, y: g.y, attack: !!attackMove, waypoint: !!waypoint, fast: !!fast });
    this.pings.push({ x: g.x, y: g.y, t: 0, color: attackMove ? '#ffb347' : waypoint ? '#7fd4ff' : '#6be675', r: 40 });
    this.radarClick(g.x, g.y, attackMove);
    this.sayMove(mine, g.x, g.y, attackMove);
  }

  radarClick(x, y, attack, twice = false) {
    this.radar.click(x, y, attack, twice);
  }

  minimapClick(e) {
    if (this.game.controlsLocked || this.world?.starfighterMode) return;
    if (e.button === 0) this.following = null;
    const mm = $('minimap'),
      rect = mm.getBoundingClientRect();
    const w = this.world;
    const fx = (e.clientX - rect.left) / rect.width,
      fy = (e.clientY - rect.top) / rect.height;
    const x = w.min.x + fx * (w.max.x - w.min.x),
      y = w.max.y - fy * (w.max.y - w.min.y);
    const armed = (e.button === 0 || e.button === 2) && ['attackmove', 'guard', 'move', 'waypoint'].includes(this.armed) ? this.armed : null;
    if (e.button === 2 || armed) {
      if (e.type === 'mousemove') {
        e.preventDefault();
        return;
      }
      const mine = this.mine().filter(s => s.isSquad || s.isMobile || s.hasWeapons);
      if (mine.length) {
        const attack = armed ? armed === 'attackmove' : e.ctrlKey;
        if (armed === 'guard') this.game.command({ c: 'guard', u: ids(mine), t: 0, x, y });
        else this.game.command({ c: 'move', u: ids(mine), x, y, attack: !!attack, waypoint: armed === 'waypoint', fast: e.detail >= 2 && armed !== 'waypoint' });
        this.pings.push({ x, y, t: 0, color: attack ? '#ffb347' : '#6be675', r: 40 });
        this.radarClick(x, y, attack);
        if (armed === 'guard') this.say(this.voiceOf(mine), 'SFXEvent_Guard', 'SFXEvent_Move');
        else this.sayMove(mine, x, y, attack);
      }
      if (armed && !e.shiftKey && armed !== 'waypoint' && armed !== 'attackmove') this.arm(null);
    } else {
      this.r.rig.x = x;
      this.r.rig.y = y;
      this.r.rig.clamp();
    }
    e.preventDefault();
  }

  waypointsUp() {
    return this.keys.has('AltLeft') || this.keys.has('AltRight') || this.armed === 'waypoint';
  }

  waypointPaths() {
    const out = (this._wpPaths ||= []);
    out.length = 0;
    if (!this.waypointsUp()) return out;
    for (const u of this.selection) {
      const o = u.order;
      if (u.dead || u.player !== this.player || !o || (o.kind !== 'move' && o.kind !== 'attackmove') || o.x === undefined) continue;
      const z = u.isSquad ? this.iconAt(u).z : u.z || 0,
        pts = [
          { x: u.x, y: u.y, z, start: true },
          { x: o.x, y: o.y, z: 0 }
        ];
      for (const q of u.queue || [])
        if ((q.kind === 'move' || q.kind === 'attackmove') && q.x !== undefined) pts.push({ x: q.x, y: q.y, z: 0 });
      out.push(pts);
    }
    return out;
  }

  updateWaypointBeacons() {
    const pool = (this.beacons ||= []),
      paths = this.waypointPaths();
    let n = 0;
    const file = (this.beaconFile ??= db.constants.str('WaypointFlagModelName').trim());
    const data = file && getModelData(file);
    if (data)
      for (const pts of paths)
        for (const p of pts) {
          if (p.start) continue;
          let b = pool[n];
          if (!b) {
            const inst = buildModel(data);
            b = pool[n] = new THREE.Group();
            b.add(inst.root);
            this.r.scene.add(b);
            this.r.addIdle(inst, file);
          }
          b.position.set(p.x, p.y, p.z);
          b.visible = true;
          n++;
        }
    for (let i = n; i < pool.length; i++) pool[i].visible = false;
  }

  drawWaypointLines(g) {
    const paths = this._wpPaths;
    if (!paths || !paths.length) return;
    const a = (this._wa ||= {}),
      b = (this._wb ||= {});
    g.strokeStyle = 'rgba(255,128,128,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    for (const pts of paths)
      for (let i = 1; i < pts.length; i++) {
        this.r.project(pts[i - 1].x, pts[i - 1].y, pts[i - 1].z, a);
        this.r.project(pts[i].x, pts[i].y, pts[i].z, b);
        if (!a.behind && !b.behind) {
          g.moveTo(a.x, a.y);
          g.lineTo(b.x, b.y);
        }
      }
    g.stroke();
  }

  update(dt) {
    if (this.world?.starfighterMode) this.tickStarfighterMode(dt);
    const rig = this.r.rig,
      k = this.world?.starfighterMode ? NO_KEYS : this.keys;
    this.updateWaypointBeacons();
    const w = this.world;
    if (w.beacons) {
      this.beaconView ||= new BeaconView(this.r.scene, 'Space_Model_Name', {
        colorOf: p => p.color,
        onModel: (inst, file) => this.r.addIdle(inst, file)
      });
      this.beaconView.update(w.beacons.live(w.time).filter(b => b.owner.team === this.player.team));
    }
    // space Battlefront keeps Shift for its own controls, so its deploy overview pans at the normal pace
    const pan = rig.dist * 0.9 * dt * scrollScale() * (this.game.spaceShooter ? 1 : fastScrollFactor(k));
    let px = 0,
      py = 0;
    if (held(k, 'SCROLL_LEFT')) px -= 1;
    if (held(k, 'SCROLL_RIGHT')) px += 1;
    if (held(k, 'SCROLL_UP')) py += 1;
    if (held(k, 'SCROLL_DOWN')) py -= 1;
    const m = this.mouse;
    if (k !== NO_KEYS && m.inside && m.moved && edgePan() && !this.drag && !this.track?.on && document.hasFocus()) {
      const edge = 6;
      if (m.x < edge) px -= 1;
      else if (m.x > this.r.width - edge) px += 1;
      if (m.y < edge) py += 1;
      else if (m.y > this.r.height - edge) py -= 1;
    }
    // a story's SCROLL_LOCK holds the camera still
    if (this.game.scrollLocked) px = py = 0;
    if (this.direct) {
      px = py = 0;
      this.driveDirect(dt);
    }
    (this.arcView ||= new ArcView(this.r.scene)).update(
      this.direct && !this.ctl?.battlefront ? this.world.directArcs(this.direct, (this.arcs ||= [])) : NO_ARCS
    );
    const f = this.following;
    if (f && (f.dead || (f.isSquad && !f.fighters.length) || px || py || this.panDrag)) this.following = null;
    if (this.track?.on && this.following !== f) this.endTrack();
    else if (f && this.following) {
      const c = this.track?.on ? this.track.focus(f) : f;
      rig.x = c.x;
      rig.y = c.y;
      if (this.track?.on) rig.z = c.z;
    }
    if (px || py) rig.pan(px * pan, py * pan);
    if (held(k, 'ROTATE_LEFT')) rig.yaw -= dt * 1.2;
    if (held(k, 'ROTATE_RIGHT')) rig.yaw += dt * 1.2;
    if (held(k, 'TILT_UP')) rig.tilt(-dt * 0.9);
    if (held(k, 'TILT_DOWN')) rig.tilt(dt * 0.9);
    if (k.has('PageUp')) rig.dist *= Math.exp(-dt * 1.5);
    if (k.has('PageDown')) rig.dist *= Math.exp(dt * 1.5);
    rig.clamp();

    this.selection = this.selection.filter(s => !s.dead);
    const pointers = (this.pointers ||= new Pointers(this.r.dom));
    if (this.world?.starfighterMode) {
      // Never show RTS hover or attack/move cursors in Starfighter Mode (including hangar & first jump-in).
      this.hover = null;
      pointers.set('POINTER_DEFAULT');
    } else {
      this.updateHover(m);
      if (this.armed?.startsWith('ability:')) {
        const kind = this.armed.slice(8);
        if (
          !this.abilityUsers().some(s => {
            const st = s.abilityState(kind);
            return st && ((!st.active && !(st.cooldown > 0)) || autoRetarget(st));
          })
        )
          this.arm(null);
      }
      if (this.armed === 'special') {
        const sp = playerSpecial(this.world, this.player),
          action = sp ? (sp.weapon ? sp.weapon.action : sp.station.type.num('Special_Weapon_Target_Action_Index', 0)) : 0;
        pointers.set(
          'POINTER_ATTACK_WITH_SPECIAL_WEAPON_' + (sp && this.hover && specialTargets(this.world, sp, this.hover) ? Math.min(2, action) : 'INVALID')
        );
      } else if (!this.armed && !this.placing && !this.drag?.box && !this.direct && m.inside && this.repairTarget(m.x, m.y)) {
        pointers.set('POINTER_REPAIR_HARDPOINT');
      } else {
        const h = this.hover,
          sel = this.selection.filter(s => s.player === this.player && (s.isSquad || s.isMobile || s.hasWeapons));
        pointers.set(
          tacticalPointer({
            turning: !!this.turnDrag,
            scrolling: !!this.panDrag,
            direct: this.direct ? (this.world.directBears(this.direct, this.direct.direct?.target) ? 'in' : 'out') : null,
            box: this.drag?.box,
            armed: this.armed,
            placing: this.placing,
            hover: !h ? null : h.player === this.player ? 'own' : h.player.id >= 0 && h.player.team !== this.player.team ? 'enemy' : 'other',
            act: sel.length > 0,
            attack: sel.some(s => s.hasWeapons || (s.isSquad && s.fighters.some(f => !f.dead && f.hasWeapons))),
            force: k.has('ControlLeft') || k.has('ControlRight')
          })
        );
      }
    }
    if (this.placing) this.updatePlacing();
    if (this.moveDrag) this.updateMoveDrag();
    this.r.updateSelection(this.game.endScreen || this.track?.on ? [] : this.selection, this.player);
    this.r.fogPlacing = !!this.placing && !this.placing.onPlace;
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.15;
      this.refreshHud();
    } else if (this.bar) this.bar.refreshCredits();
  }

  drawPredictionPaths(g) {
    const me = this.player,
      p = (this._pp ||= {}),
      q = (this._pq ||= {});
    g.strokeStyle = 'rgba(128,255,128,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    for (const u of this.selection) {
      const o = u.order;
      if (
        u.dead ||
        u.isSquad ||
        u.isFighter ||
        !u.isMobile ||
        u.player !== me ||
        !o ||
        (o.kind !== 'move' && o.kind !== 'attackmove') ||
        o.x === undefined
      )
        continue;
      const r = u.route,
        pts = r && r.pts && (r.gx - o.x) ** 2 + (r.gy - o.y) ** 2 <= 150 * 150 ? r.pts : null;
      let lx = u.x,
        ly = u.y;
      this.r.project(lx, ly, u.z, p);
      const to = (x, y) => {
        if ((x - lx) ** 2 + (y - ly) ** 2 <= 400) return;
        this.r.project(x, y, u.z, q);
        if (!p.behind && !q.behind) {
          g.moveTo(p.x, p.y);
          g.lineTo(q.x, q.y);
        }
        lx = x;
        ly = y;
        p.x = q.x;
        p.y = q.y;
        p.behind = q.behind;
      };
      if (pts) for (let i = r.i; i < pts.length; i++) if (!pts[i].turn) to(pts[i].x, pts[i].y);
      to(o.x, o.y);
    }
    g.stroke();
  }

  sees(s) {
    return this.game.observer ? this.world.viewerSees(s) : this.world.canSee(this.player, s);
  }

  // Whether `u` is something the pilot flying `lead` can lock: an enemy they can see, not scenery (a Fleet Battle set
  // piece, a nebula), not invincible or just arrived.
  canLockTarget(u, lead) {
    if (!u || u.dead || u.sfInvincible || u.sfSetPiece || !u.player || u.player.id < 0 || u.player.team === lead.player.team || !this.world.viewerSees(u)) return false;
    if ((u.spawnProtectUntil || 0) > this.world.time) return false;
    if (u.isPad && !(u.maxHealth > 0)) return false;
    return !(u.type && (u.type.bool('Is_Nebula') || u.type.bool('Is_Ion_Storm')));
  }

  // Who has hit the craft the pilot is flying, the latest first (a few of them, for Target My Attacker): the same craft
  // again moves to the front. A new craft starts a new list.
  noteAttacker(lead) {
    if (this.attackersOf !== lead) {
      this.attackersOf = lead;
      this.attackers.length = 0;
    }
    let a = lead.hitFrom || lead.lastAttacker;
    if (a?.isSquad) a = a.fighters.find(f => !f.dead);
    if (!a || a.dead || a === this.attackers[0]) return;
    const i = this.attackers.indexOf(a);
    if (i >= 0) this.attackers.splice(i, 1);
    this.attackers.unshift(a);
    if (this.attackers.length > ATTACKERS_KEPT) this.attackers.length = ATTACKERS_KEPT;
  }

  // Cycle Targets: each press takes the next of the nearest enemy, the nearest enemy starfighter, the nearest objective
  // and the nearest hardpoint, passing over one that is what an earlier press of the round took, then starts again. A
  // target picked any other way starts a new round.
  cycleTarget(lead) {
    const d2 = (x, y, z) => (x - lead.x) ** 2 + (y - lead.y) ** 2 + ((z || 0) - (lead.z || 0)) ** 2;
    const nearest = list => {
      let best = null,
        bestD = Infinity;
      for (const u of list) {
        const d = d2(u.x, u.y, u.z);
        if (d < bestD) {
          bestD = d;
          best = u;
        }
      }
      return best;
    };
    const lockable = this.world.units.filter(u => this.canLockTarget(u, lead));
    const hardpoint = () => {
      const wp = { x: 0, y: 0, z: 0 };
      let best = null,
        bestD = Infinity;
      for (const u of lockable)
        for (const hp of this.targetableHardpointsOf(u)) {
          if (typeof hp.worldPos !== 'function') continue;
          hp.worldPos(wp);
          const d = d2(wp.x, wp.y, wp.z);
          if (d < bestD) {
            bestD = d;
            best = { u, hp };
          }
        }
      return best;
    };
    const ship = u => u && { u, hp: this.pickHardpointNearAim(lead, u) };
    const steps = [
      () => ship(nearest(lockable)),
      () => ship(nearest(lockable.filter(u => u.isFighter))),
      () => ship(nearest((this.world.starfighterMode?.objectiveUnits?.(this.player) || []).filter(u => this.canLockTarget(u, lead)))),
      hardpoint
    ];
    const R = this.targetRound;
    const fresh = !R || R.lead !== lead || this.battlefrontTarget !== R.last;
    const round = fresh ? { lead, step: 0, picks: [], last: null } : R;
    for (let tries = 0; tries < 2 * steps.length; tries++) {
      if (round.step >= steps.length) Object.assign(round, { step: 0, picks: [] });
      const pick = steps[round.step++]();
      if (!pick || round.picks.some(p => p.u === pick.u && (round.step < steps.length || p.hp === pick.hp))) continue;
      round.picks.push(pick);
      round.last = pick.u;
      this.targetRound = round;
      this.battlefrontTarget = pick.u;
      this.battlefrontTargetHp = pick.hp;
      this.torpedoLockTimer = 0;
      sbfLog('Targeting', `cycled to ${pick.u.type?.name || pick.u.id}`, { step: round.step, hp: pick.hp?.kind || null });
      return;
    }
  }

  findTargetInFront(lead) {
    const cp = Math.cos(lead.pitch || 0);
    const fx = Math.cos(lead.heading) * cp,
      fy = Math.sin(lead.heading) * cp,
      fz = Math.sin(lead.pitch || 0);
    const pick = minDot => {
      let best = null,
        bestScore = Infinity;
      for (const u of this.world.units) {
        if (!this.canLockTarget(u, lead)) continue;
        const dx = u.x - lead.x,
          dy = u.y - lead.y,
          dz = (u.z || 0) - (lead.z || 0);
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1 || dist > 3800) continue;
        const dot = (dx * fx + dy * fy + dz * fz) / dist;
        if (dot < minDot) continue;
        const score = (1 - dot) * 2200 + dist * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = u;
        }
      }
      return best;
    };
    return pick(0.95) || pick(0.72);
  }

  findNearestEnemyFighter(lead) {
    let bestFighter = null,
      bestFighterD2 = Infinity;
    let bestOther = null,
      bestOtherD2 = Infinity;
    for (const u of this.world.units) {
      if (u.dead || u.player.id < 0 || u.player.team === lead.player.team || !this.world.viewerSees(u)) continue;
      const d2 = (u.x - lead.x) ** 2 + (u.y - lead.y) ** 2 + ((u.z || 0) - (lead.z || 0)) ** 2;
      if (u.isFighter) {
        if (d2 < bestFighterD2) {
          bestFighterD2 = d2;
          bestFighter = u;
        }
      } else if (d2 < bestOtherD2) {
        bestOtherD2 = d2;
        bestOther = u;
      }
    }
    return bestFighter || bestOther;
  }

  drawOverlay(g) {
    if (this.game.endScreen) return;
    if (this.world?.starfighterMode && !this.direct) {
      this.r.overlay?.clearRect?.(0, 0, this.r.width, this.r.height);
      // A cutscene's bars and title, also with no craft of the player's own (as in a battle's ending).
      if (this.pendingHudState?.cutsceneOnly) this.battlefrontHud?.update(this.pendingHudState);
      this.pendingHudState = null;
      return;
    }
    if (this.ctl?.battlefront && this.game.paused && this.flightInput) {
      if (this.r.chase) this.r.chase.paused = true;
      const polled = this.flightInput.pollGamepad(1 / 60, null, true);
      // (the pause menu, when it is up, has the controller: menupad.js)
      const pad = this.world?.starfighterMode && padMenuOpen() ? null : polled;
      if (pad?.exitToRts && !this.world?.starfighterMode) {
        this.togglePossession();
        return;
      }
      if (this.r.chase) {
        if (pad?.freeLook) this.r.chase.freeLook(pad.freeLookX * (1 / 60) * 420, pad.freeLookY * (1 / 60) * 420);
        this.r.chase.freeLookActive = !!this.freeLookHeld || !!pad?.freeLook;
        this.r.chase.lookBehind = !!pad?.lookBehind;
      }
      if (pad?.toggleCamera) {
        this.flightInput.toggleCameraMode(!!this.world?.starfighterMode);
        if (this.r.chase) this.r.chase.mode = this.flightInput.cameraMode;
      }
      // (the cinematic cameras can be stepped through while paused, as the keyboard's can: a still to look round)
      if (this.world?.starfighterMode && pad?.cinePrev) this.cinemaStep(-1);
      if (this.world?.starfighterMode && pad?.cineNext) this.cinemaStep(1);
      if (pad?.togglePause && !this.game.lock) this.game.togglePause();
      if (pad?.toggleHelp) this.showBattlefrontControls = !this.showBattlefrontControls;
      if (pad?.toggleHud) {
        this.hideBattlefrontHud = !this.hideBattlefrontHud;
        if (typeof document !== 'undefined') document.body.classList.toggle('sbf-hud-hidden', this.hideBattlefrontHud);
      }
      if (this.lastHudState) {
        this.lastHudState.width = this.r.width;
        this.lastHudState.height = this.r.height;
        this.lastHudState.cockpitBlend = this.r.chase?.cockpitBlend ?? (this.flightInput.cameraMode === 'cockpit' ? 1 : 0);
        this.lastHudState.paused = !!this.game.paused;
        this.lastHudState.showControls = !!this.showBattlefrontControls;
        this.lastHudState.hideHud = !!this.hideBattlefrontHud;
        try {
          this.battlefrontHud?.update(this.lastHudState);
        } catch (err) {
          console.error('[SBF:HUD]', err);
        }
      }
      return;
    }
    if (this.pendingHudState) {
      this.lastHudState = this.pendingHudState;
      try {
        this.battlefrontHud?.update(this.pendingHudState);
      } catch (err) {
        console.error('[SBF:HUD]', err);
      }
      this.pendingHudState = null;
    }
    // Suppress RTS squad icons, health bars, and space building tooltips during 1st/3rd-person flight or Starfighter Mode / cutscenes.
    if (this.ctl?.battlefront || this.sfCutscene || this.world?.starfighterMode) return;
    // Self-healing guard: guarantee RTS HUD classes are never left hidden after exiting flight.
    if (typeof document !== 'undefined' && (document.body.classList.contains('sbf-flight') || document.body.classList.contains('sbf-hud-hidden'))) {
      document.body.classList.remove('sbf-flight', 'sbf-hud-hidden');
    }
    this.layoutDogfights();
    const p = {},
      me = this.player;
    const unit = Math.min(this.r.height / 768, this.r.width / 1024);
    const iconSize = Math.max(22, Math.round(28 * unit));
    const gb = this.grabBar(),
      grab = gb && gb.blank ? Math.max(16, Math.round(gb.blank.w * gb.scale * unit)) : 0;
    const grabHealth = gb && gb.health ? Math.max(10, Math.round(gb.health.w * gb.healthScale * unit)) : 0;
    this.overlayFrame = (this.overlayFrame || 0) + 1;
    this.logicFramesShown = this.logicFramesSince();
    for (const s of this.world.selectablesInto((this.shown ||= []))) {
      // A capture point shows the owner the viewer last saw, not one it changed to out of sight.
      const owner = s.capture && this.world.shownOwner ? this.world.shownOwner(s) : s.player.id >= 0 ? s.player : null,
        enemy = !!owner && owner.team !== me.team;
      if (s.player.team !== me.team && s.player.id >= 0 && !this.sees(s)) continue;
      if (hiddenInJump(s)) continue;
      this.screenOf(s, p);
      if (p.behind || p.x < -100 || p.x > this.r.width + 100 || p.y < -100 || p.y > this.r.height + 100) continue;
      const size = grab ? grab : s.isSquad || s.isFighter ? Math.round(iconSize * 0.9) : iconSize;
      const hasIcon = (unitIcon(s) || !!this.world.flagshipRiders?.has(s)) && this.drawUnitIcon(g, s, p.x, p.y, enemy, size);
      // the size on screen only matters without an icon, or for the corners drawn around a selected or hovered unit
      const cornered = !this.r.rings && (s.selected || s === this.hover);
      const r = !hasIcon || cornered ? Math.min(this.screenRadius(s), 260) : 0;
      const col = !owner ? '#b9c4cf' : enemy ? '#ff5a4d' : owner === me ? '#6be675' : (owner._hex ||= '#' + owner.color.getHexString());
      if (cornered) {
        g.strokeStyle = col;
        g.lineWidth = s.selected ? 1.6 : 1;
        g.globalAlpha = s.selected ? 0.95 : 0.6;
        const c = Math.max(5, r * 0.3);
        g.beginPath();
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1]
        ]) {
          g.moveTo(p.x + sx * r, p.y + sy * r - sy * c);
          g.lineTo(p.x + sx * r, p.y + sy * r);
          g.lineTo(p.x + sx * r - sx * c, p.y + sy * r);
        }
        g.stroke();
        g.globalAlpha = 1;
      }
      if (!s.isPad) {
        // whole pixels: a bar filled at a fractional position gets soft, blended edges
        const w = Math.round(overlayBarWidth(s, hasIcon, r, size, grabHealth)),
          x = Math.round(p.x - w / 2),
          y = Math.round(hasIcon ? p.y + size / 2 + 9 : p.y - r - 9);
        // As in the original game, only the selection and the unit under the cursor show health and shield bars,
        // full health or not; GUI_Hide_Health_Bar hides a selected unit's bars until the cursor is on it.
        const showsBars = s === this.hover || (s.selected && !s.type.bool('GUI_Hide_Health_Bar'));
        if (showsBars) {
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(x - 1, y - 1, w + 2, 5);
          const f = s.healthFrac;
          g.fillStyle = f > 0.5 ? '#5fe067' : f > 0.25 ? '#f2c744' : '#ff5a4d';
          g.fillRect(x, y, Math.round(w * f), 3);
          const n = this.groups.numberOf(s);
          if (n !== undefined) drawGroupBadge(g, n, x - 3, y + 1.5, 10, true);
        }
        if (!enemy && s.player.id >= 0) {
          const a = shownAbility(s.abilities),
            name = a && abilityIconName(a.def.kind, a.def.icon),
            rect = name && iconCanvasRect(name);
          if (rect) {
            const z = Math.round(size * 0.8),
              top = hasIcon ? p.y - size / 2 - z - 3 : y - z - 8;
            g.drawImage(this.atlasStamp(name, rect, z), Math.round(p.x - z / 2), Math.round(top), z, z);
          }
        }
        if (hasIcon && s.carrier && !enemy && s.player.id >= 0) {
          const rect = iconCanvasRect('i_garrison_flag.tga');
          if (rect) {
            const k = size / 28,
              fw = Math.round(rect.w * k),
              fh = Math.round(rect.h * k);
            const fx = Math.round(p.x + Math.max(size, w) / 2 + 1);
            g.drawImage(iconAtlas(), rect.x, rect.y, rect.w, rect.h, fx, Math.round(y + 3 - fh), fw, fh);
          }
        }
        if (showsBars && !s.isSquad && s.maxShield > 0) {
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(x - 1, y - 6, w + 2, 4);
          g.fillStyle = '#4fb3ff';
          g.fillRect(x, y - 5, Math.round(w * (s.shieldBarDown ? 0 : Math.max(0, s.shield / s.maxShield))), 2);
        }
        if (s.construction) {
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(x - 1, y + 5, w + 2, 4);
          g.fillStyle = '#ffd76a';
          g.fillRect(x, y + 6, Math.round(w * (1 - s.construction.left / s.construction.total)), 2);
        }
        if (s === this.hover && this.game.setup.net && owner && owner !== me) {
          const ty = hasIcon ? p.y - size / 2 - 5 : y - 10;
          g.font = 'bold 12px "Segoe UI", sans-serif';
          g.textAlign = 'center';
          const tw = g.measureText(owner.name).width;
          g.fillStyle = 'rgba(0,0,0,0.7)';
          g.fillRect(p.x - tw / 2 - 4, ty - 12, tw + 8, 16);
          g.fillStyle = owner._hex ||= '#' + owner.color.getHexString();
          g.fillText(owner.name, p.x, ty);
        }
      }
    }
    if ((this.predictionPaths ??= db.constants.bool('ShouldDisplayPredictionPaths', false))) this.drawPredictionPaths(g);
    this.drawWaypointLines(g);
    const W = this.world,
      vbit = W.viewer && W.fog && !W.reveal ? W.viewer.bit : 0;
    for (const u of W.units) {
      if (u.dead || !u.capture) continue;
      // A pad hides under what is built on it; while the viewer cannot see that, the pad still shows what it last saw.
      const child = u.padChild;
      if (child && (!vbit || child.player.team === W.viewer.team || child.seenBy & vbit)) continue;
      this.r.project(u.x, u.y, u.z, p);
      if (p.behind) continue;
      const owner = W.shownOwner ? W.shownOwner(u) : u.isPad ? u.padOwner : u.player.id >= 0 ? u.player : null;
      const c = u.capture;
      g.lineWidth = 2;
      if (owner) {
        g.strokeStyle = '#' + owner.color.getHexString();
        g.beginPath();
        g.arc(p.x, p.y, 15, 0, 6.283);
        g.stroke();
      }
      if (globalThis.showCaptureBars && c.by && c.by !== owner && c.progress > 0 && c.progress < c.time && (!W.viewWatches || W.viewWatches(u))) {
        g.strokeStyle = '#' + c.by.color.getHexString();
        g.beginPath();
        g.arc(p.x, p.y, 19, -1.57, -1.57 + (6.283 * c.progress) / c.time);
        g.stroke();
      }
    }
    let n = 0;
    for (const pg of this.pings) {
      pg.t += 0.016;
      if (pg.t > 0.6) continue;
      this.r.project(pg.x, pg.y, pg.z || 0, p);
      g.strokeStyle = pg.color;
      g.globalAlpha = 1 - pg.t / 0.6;
      g.lineWidth = 2;
      g.beginPath();
      g.ellipse(p.x, p.y, 8 + pg.t * 40, (8 + pg.t * 40) * 0.6, 0, 0, 6.283);
      g.stroke();
      if (pg.twice) {
        g.beginPath();
        g.ellipse(p.x, p.y, 4 + pg.t * 70, (4 + pg.t * 70) * 0.6, 0, 0, 6.283);
        g.stroke();
      }
      this.pings[n++] = pg;
    }
    this.pings.length = n;
    g.globalAlpha = 1;
    if (this.drag && this.drag.box) {
      const d = this.drag;
      const tone = (this.boxTone ||= selectionBoxColors(this.player?.faction));
      g.strokeStyle = tone.stroke;
      g.fillStyle = tone.fill;
      g.lineWidth = 3;
      g.fillRect(d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0);
      g.strokeRect(d.x0 + 0.5, d.y0 + 0.5, d.x1 - d.x0, d.y1 - d.y0);
    }
    const hv = this.hover;
    const tracked = new Set();
    for (const s of this.selection)
      if (!s.isSquad && s.player === me && s.targetHp && s.targetHp.alive && !s.targetHp.unit.dead) tracked.add(s.targetHp);
    const drawHp = (h, focus, isTracked) => {
      const w = {};
      h.worldPos(w);
      this.r.project(w.x, w.y, w.z, p);
      if (p.behind) return;
      // A hardpoint shows its health by its reticle's tint, as in the original game; the bar under it is a tweak.
      const f = h.health / h.maxHealth;
      const color = f >= 0.66 ? '#6be675' : f >= 0.33 ? '#f2c744' : '#ff5a4d';
      const img = reticle(h.kind, isTracked || focus, color);
      const s = focus ? 38 : isTracked ? 34 : 26;
      if (img) {
        g.globalAlpha = focus || isTracked ? 1 : 0.85;
        g.drawImage(img, p.x - s / 2, p.y - s / 2, s, s);
        g.globalAlpha = 1;
      } else {
        g.strokeStyle = color;
        g.lineWidth = 1.5;
        g.strokeRect(p.x - s / 3, p.y - s / 3, s / 1.5, s / 1.5);
      }
      if (globalThis.showHardpointBars) {
        const barWidth = s * 0.8;
        g.fillStyle = 'rgba(0,0,0,0.65)';
        g.fillRect(p.x - barWidth / 2 - 1, p.y + s / 2, barWidth + 2, 4);
        g.fillStyle = color;
        g.fillRect(p.x - barWidth / 2, p.y + s / 2 + 1, barWidth * f, 2);
      }
      if (focus) {
        g.font = 'bold 12px "Segoe UI", sans-serif';
        g.textAlign = 'center';
        const label = `${db.t(h.def.str('Tooltip_Text')) || h.kind.replace('HARD_POINT_', '').replace(/_/g, ' ').toLowerCase()} ${Math.round(100 * f)}%`;
        g.fillStyle = 'rgba(0,0,0,0.7)';
        g.fillRect(p.x - g.measureText(label).width / 2 - 4, p.y - s / 2 - 19, g.measureText(label).width + 8, 16);
        g.fillStyle = '#fff';
        g.fillText(label, p.x, p.y - s / 2 - 7);
      }
    };
    if (hv && !hv.isSquad && hv.hpDriven && this.sees(hv)) {
      const focus = this.hardpointAt(hv, this.mouse.x, this.mouse.y);
      for (const h of hv.hardpoints) if (h.alive && h.targetable && h.destroyable && h !== focus) drawHp(h, false, tracked.has(h));
      if (focus) drawHp(focus, true, tracked.has(focus));
      for (const h of hv.hardpoints) tracked.delete(h);
    }
    for (const h of tracked) drawHp(h, false, true);
    if (this.armed?.startsWith('ability:') && this.mouse.inside) {
      g.font = '12px "Segoe UI", sans-serif';
      g.textAlign = 'left';
      g.fillStyle = '#ffd76a';
      const ab = this.armed.startsWith('ability:')
        ? this.abilityUsers()
            .map(s => s.abilityState(this.armed.slice(8)))
            .find(Boolean)
        : null;
      if (ab) g.fillText(ab.def.label, this.mouse.x + 18, this.mouse.y + 20);
    }
    if (this.direct) {
      g.font = '13px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#ffd76a';
      const msg = `Direct control: W A S D to steer, hold the left button to fire, ${keyName(keysOf('DIRECT_VIEW')[0] || null)} for the view behind it, V or Esc to let go`;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(msg, this.r.width / 2, 64);
      g.fillText(msg, this.r.width / 2, 64);
    }
    if (this.placing && this.placing.why && this.mouse.inside) {
      g.font = '12px "Segoe UI", sans-serif';
      g.textAlign = 'left';
      g.fillStyle = '#ff8a7a';
      g.fillText(this.placing.why, this.mouse.x + 18, this.mouse.y + 4);
    }
    if (this.hover && this.hover.player !== me) {
      g.font = '12px "Segoe UI", sans-serif';
      g.textAlign = 'left';
      g.fillStyle = '#d7e6f5';
      g.fillText(this.hover.name, this.mouse.x + 16, this.mouse.y + 4);
    }
  }

  grabBar() {
    if (this._grab !== undefined) return this._grab;
    const c = this.game.hudAssets?.comps?.get('ST_GRAB_BAR'),
      tex = k => (c?.val(k) || '').trim().split(/\s+/).filter(Boolean)[0] || '';
    const rgba = (c?.val('Color') || '')
        .trim()
        .split(/[\s,]+/)
        .map(Number),
      hb = this.game.hudAssets?.comps?.get('ST_HEALTH_BAR');
    const health = hb && iconCanvasRect((hb.val('Bar_Texture_Name') || '').trim().split(/\s+/)[0] || '');
    return (this._grab = c
      ? {
          blank: iconCanvasRect(tex('Blank_Texture_Name')),
          selected: iconCanvasRect(tex('Selected_Texture_Name')),
          over: iconCanvasRect(tex('Mouse_Over_Texture_Name')),
          lit: new Set(
            ['Blank_Texture_Name', 'Selected_Texture_Name', 'Mouse_Over_Texture_Name'].filter(k => iconOpaque(tex(k))).map(k => k[0])
          ),
          scale: c.num('Scale', 1),
          alpha: rgba.length >= 4 && Number.isFinite(rgba[3]) ? rgba[3] / 255 : 1,
          health,
          healthScale: hb ? hb.num('Scale', 1) : 1
        }
      : null);
  }

  drawUnitIcon(g, s, x, y, enemy, size) {
    const own = unitIcon(s),
      rect = own ? iconCanvasRect((s._iconName ??= iconNameFor(s.type) || '')) : null;
    if (own && !rect) return false;
    const ix = Math.round(x - size / 2),
      iy = Math.round(y - size / 2);
    s._iconX = x;
    s._iconY = y;
    s._iconSize = size;
    s._iconFrame = this.overlayFrame;
    const selected = s.selected && !enemy;
    const alpha = (s.isSquad ? s.fighters[0]?.cloaked : s.cloaked) ? 0.4 : s === this.hover || selected ? 1 : 0.9;
    const shown = s.capture && this.world.shownOwner ? this.world.shownOwner(s) : s.player.id >= 0 ? s.player : null,
      color = !shown ? '#9aa7b4' : (shown._hex ||= '#' + shown.color.getHexString());
    const mode = selected ? 2 : s === this.hover ? 1 : 0,
      pad = 12;
    const seen = (this.iconSeen ||= new WeakMap()).get(s);
    let stamp =
      seen &&
      seen.stamp &&
      seen.color === color &&
      seen.size === size &&
      seen.mode === mode &&
      seen.alpha === alpha &&
      seen.name === s._iconName &&
      seen.gen === this.stampGen
        ? seen.stamp
        : null;
    if (own) {
      if (!stamp) stamp = this.iconStamp(s._iconName, rect, color, size, mode, alpha, selected, pad, s);
      g.drawImage(stamp, ix - pad, iy - pad, size + pad * 2, size + pad * 2);
    }
    const riders = this.world.flagshipRiders?.get(s),
      first = own ? 1 : 0;
    if (riders)
      riders.forEach((t, i) => {
        const name = (t._riderIcon ??= iconNameFor(t) || ''),
          r = name && iconCanvasRect(name);
        if (!r) return;
        const stampR = this.iconStamp(name, r, color, size, mode, alpha, selected, pad, s);
        g.drawImage(stampR, ix + (size + 4) * (i + first) - pad, iy - pad, size + pad * 2, size + pad * 2);
      });
    return true;
  }

  // An atlas icon at `size` CSS pixels at the screen's pixel ratio, drawn once with drawIcon and cached.
  atlasStamp(name, rect, size) {
    const key = name + '|' + size;
    const stamps = (this.atlasStamps ||= new Map());
    let stamp = stamps.get(key);
    if (!stamp) {
      const pr = Math.min(devicePixelRatio, 2);
      stamp = document.createElement('canvas');
      stamp.width = stamp.height = Math.ceil(size * pr);
      drawIcon(stamp.getContext('2d'), iconAtlas(), rect.x, rect.y, rect.w, rect.h, 0, 0, stamp.width, stamp.height);
      stamps.set(key, stamp);
    }
    return stamp;
  }

  iconStamp(name, rect, color, size, mode, alpha, selected, pad, s) {
    const key = name + '|' + color + '|' + size + '|' + mode + '|' + alpha;
    const stamps = this.iconStamps || (this.iconStamps = new Map());
    let stamp = stamps.get(key);
    if (!stamp) {
      const pr = Math.min(devicePixelRatio, 2),
        dim = size + pad * 2;
      stamp = document.createElement('canvas');
      stamp.width = Math.ceil(dim * pr);
      stamp.height = Math.ceil(dim * pr);
      const c = stamp.getContext('2d');
      c.scale(pr, pr);
      const art = (r, x, y, w, h, ctx = c) => drawIcon(ctx, iconAtlas(), r.x, r.y, r.w, r.h, x, y, w, h);
      const bar = this.grabBar();
      const tinted = (r, inset = 0) => {
        const n = size - inset * 2;
        const t = document.createElement('canvas');
        t.width = t.height = Math.ceil(n * pr);
        const tc = t.getContext('2d');
        tc.scale(pr, pr);
        art(r, 0, 0, n, n, tc);
        tintCanvas(tc, t.width, t.height, cssRgb(tc, color));
        c.drawImage(t, pad + inset, pad + inset, n, n);
      };
      c.globalAlpha = alpha * (bar ? bar.alpha : 1);
      const lit = r => {
        c.globalCompositeOperation = 'lighter';
        art(r, pad, pad, size, size);
        c.globalCompositeOperation = 'source-over';
      };
      if (bar) {
        if (bar.blank) {
          if (bar.lit.has('B')) lit(bar.blank);
          else tinted(bar.blank);
        }
        const inset = Math.round((size * 7) / 60);
        tinted(rect, inset);
      } else {
        c.fillStyle = 'rgba(4,10,20,0.55)';
        c.fillRect(pad, pad, size, size);
        c.lineWidth = 1.75;
        c.strokeStyle = color;
        c.beginPath();
        c.roundRect(pad - 0.5, pad - 0.5, size + 1, size + 1, 3.5);
        c.stroke();
        art(rect, pad, pad, size, size);
      }
      c.globalAlpha = 1;
      const top = bar && (mode === 2 ? bar.selected : mode === 1 ? bar.over : null);
      if (top && bar.lit.has(mode === 2 ? 'S' : 'M')) lit(top);
      else if (top) art(top, pad, pad, size, size);
      else if (mode && !bar) {
        c.lineWidth = 3;
        c.strokeStyle = mode === 2 ? '#ffd421' : color;
        c.beginPath();
        c.roundRect(pad - 1.5, pad - 1.5, size + 3, size + 3, 4.5);
        c.stroke();
      }
      if (stamps.size > 400) {
        stamps.clear();
        this.stampGen = (this.stampGen || 0) + 1;
      }
      stamps.set(key, stamp);
    }
    let seen = this.iconSeen.get(s);
    if (!seen) this.iconSeen.set(s, (seen = {}));
    seen.stamp = stamp;
    seen.color = color;
    seen.size = size;
    seen.mode = mode;
    seen.alpha = alpha;
    seen.name = name;
    seen.gen = this.stampGen;
    return stamp;
  }

  refreshHud() {
    const p = this.player,
      w = this.world;
    $('credits').textContent = Math.floor(p.credits).toLocaleString();
    $('pop').textContent = `${p.pop}/${p.popCap}`;
    $('clock').textContent = fmtTime(w.time);
    $('speed').textContent = this.game.paused ? 'PAUSED' : this.game.speed !== 1 ? this.game.speed + '×' : '';
    let inc = 0;
    for (const u of w.units) if (!u.dead && u.player.team === p.team && u.income) inc += (u.income.value / u.income.interval) * 60;
    $('income').textContent = inc ? `+${Math.round(inc)}/min` : '';
    this.drawMinimap();
    if (this.bar) {
      this.bar.refresh();
      return;
    }
    this.refreshReinforcements();
    this.refreshQueue();
    this.refreshSelection();
    this.refreshBuild();
  }

  refreshSelection() {
    const el = $('selection'),
      sel = this.selection,
      me = this.player;
    if (!sel.length) {
      if (this.selSig || el.firstChild) {
        el.replaceChildren();
        this.selSig = '';
      }
      return;
    }
    const one = sel.length === 1 ? sel[0] : null;
    const kinds = new Map();
    for (const s of sel)
      if (s.player === me)
        for (const st of s.abilities) {
          const k = st.def.kind;
          if (!kinds.has(k)) kinds.set(k, []);
          kinds.get(k).push(s);
        }
    const canCommand = sel.some(s => s.player === me && (s.isSquad || s.isMobile));
    const sig = sel.map(s => s.id).join(',') + '|' + [...kinds.keys()].join() + '|' + canCommand;
    if (sig !== this.selSig) {
      this.selSig = sig;
      el.replaceChildren();
      const title = document.createElement('div');
      title.className = 'title';
      const sub = document.createElement('div');
      sub.className = 'sub';
      el.append(title, sub);
      const row = document.createElement('div');
      row.className = 'selrow';
      const cards = document.createElement('div');
      cards.className = 'icons';
      for (const s of sel.slice(0, 36)) {
        const d = document.createElement('div');
        d.className = 'u';
        const url = iconFor(s.type);
        if (url) d.style.backgroundImage = `url(${url})`;
        d.title = s.name;
        d.innerHTML = '<b></b><i></i>';
        d.onclick = ev => {
          if (ev.ctrlKey || ev.shiftKey)
            this.select(
              this.selection.filter(x => x !== s),
              false
            );
          else this.select([s], false);
        };
        d.ondblclick = () => {
          this.r.rig.x = s.x;
          this.r.rig.y = s.y;
        };
        d._s = s;
        cards.appendChild(d);
      }
      const abil = document.createElement('div');
      abil.className = 'abilities';
      for (const [kind, units] of kinds) {
        const b = document.createElement('button');
        b.className = 'ab';
        const def = units[0].abilityState(kind).def;
        const url = abilityIcon(kind, def.icon);
        if (url) b.style.backgroundImage = `url(${url})`;
        b.innerHTML = '<span></span>';
        const n = [...kinds.keys()].indexOf(kind) + 1;
        b.title =
          (n <= 5 ? withKey(def.label, 'ABILITY_' + n) : def.label) +
          (def.target === 'unit' ? ' — then click an enemy' : def.target === 'point' ? ' — then click a location' : '') +
          (def.recharge ? ` · ${Math.round(def.recharge)}s recharge` : '');
        b.onclick = () => this.useAbility(kind);
        b._kind = kind;
        abil.appendChild(b);
      }
      const cmds = document.createElement('div');
      cmds.className = 'commands';
      if (canCommand) {
        const COMMANDS = [
          ['move', 'i_button_command_bar_move.tga', withKey('Move', 'MOVE') + ' — go there, ignoring enemies on the way'],
          ['attack', 'i_button_command_bar_attack.tga', withKey('Attack', 'ATTACK') + ' — attack the enemy you click'],
          [
            'attackmove',
            'i_button_command_bar_attack_move.tga',
            withKey('Attack move', 'ATTACK_MOVE') + ' — go there, engaging enemies on the way'
          ],
          [
            'guard',
            'i_button_command_bar_guard.tga',
            withKey('Guard', 'GUARD') + ' — escort the friendly unit you click, or hold the clicked position'
          ],
          ['stop', 'i_button_command_bar_stop.tga', withKey('Stop', 'STOP')]
        ];
        for (const [mode, icon, tip] of COMMANDS) {
          const b = document.createElement('button');
          b.className = 'ab cmd';
          const url = iconUrl(icon);
          if (url) b.style.backgroundImage = `url(${url})`;
          else b.textContent = mode;
          b.title = tip;
          b.onclick = () => {
            if (mode === 'stop') this.stop();
            else this.arm(this.armed === mode ? null : mode);
          };
          b._mode = mode;
          cmds.appendChild(b);
        }
      }
      row.append(cmds, abil);
      el.append(cards, row);
      if (one) {
        const hps = document.createElement('div');
        hps.className = 'hps';
        el.appendChild(hps);
      }
      this.selTitle = title;
      this.selSub = sub;
    }
    for (const d of el.querySelectorAll('.u')) {
      const s = d._s;
      d.lastChild.style.width = 100 * s.healthFrac + '%';
      d.firstChild.style.width = (!s.isSquad && s.maxShield > 0 && !s.shieldBarDown ? (100 * s.shield) / s.maxShield : 0) + '%';
      d.classList.toggle(
        'active',
        s.abilities.some(st => st.active)
      );
    }
    for (const b of el.querySelectorAll('.cmd')) b.classList.toggle('on', b._mode === this.armed);
    for (const b of el.querySelectorAll('.ab:not(.cmd)')) {
      const units = (kinds.get(b._kind) || []).filter(s => !s.dead);
      if (!units.length) continue;
      const states = units.map(s => s.abilityState(b._kind)).filter(Boolean);
      if (!states.length) continue;
      const d = states[0].def;
      const active = states.some(a => a.active),
        ready = states.some(a => !a.active && a.cooldown <= 0);
      b.classList.toggle('on', active || this.armed === 'ability:' + b._kind);
      b.classList.toggle('cool', !active && !ready);
      b.firstChild.textContent = active
        ? d.duration
          ? Math.ceil(Math.max(...states.map(a => a.timer)))
          : 'ON'
        : ready
          ? ''
          : Math.ceil(Math.min(...states.map(a => a.cooldown)));
    }
    if (one) {
      const who = pl => (pl === me ? pl.factionName : `${pl.name} · ${pl.factionName}`);
      const shown = one.capture && this.world.shownOwner ? this.world.shownOwner(one) : null,
        owner = one.capture && this.world.shownOwner ? (shown ? who(shown) : 'Neutral') : one.player.id < 0 ? (one.isPad && one.padOwner ? who(one.padOwner) : 'Neutral') : who(one.player);
      const hasShield = !one.isSquad && one.maxShield > 0;
      this.selTitle.textContent = one.name;
      let sub = owner;
      if (one.isSquad) sub += ` · ${one.fighters.length} craft`;
      else if (!one.isPad)
        sub +=
          ` · Hull ${Math.ceil(one.health)}/${Math.ceil(one.maxHealth)}` +
          (hasShield ? ` · Shields ${Math.ceil(one.shield)}/${Math.ceil(one.maxShield)}` : '');
      if (one.construction) sub += ` · Building ${Math.round(100 * (1 - one.construction.left / one.construction.total))}%`;
      this.selSub.textContent = sub;
      const hps = el.querySelector('.hps');
      if (!one.isSquad && one.hardpoints.length) {
        const list = one.hardpoints.filter(h => h.destroyable);
        if (hps.childElementCount !== list.length) {
          hps.replaceChildren(
            ...list.map(h => {
              const sp = document.createElement('span');
              sp.innerHTML = '<em></em><b></b>';
              sp.firstChild.textContent =
                db.t(h.def.str('Tooltip_Text')) || h.kind.replace('HARD_POINT_', '').replace(/_/g, ' ').toLowerCase();
              sp.firstChild.style.fontStyle = 'normal';
              return sp;
            })
          );
        }
        list.forEach((h, i) => {
          const sp = hps.children[i];
          sp.className = h.alive ? '' : 'dead';
          sp.lastChild.textContent = h.alive ? Math.round((100 * h.health) / h.maxHealth) + '%' : '—';
        });
      }
    } else {
      const mine = sel.filter(s => s.player === me).length;
      this.selTitle.textContent = `${sel.length} units selected`;
      this.selSub.textContent = mine === sel.length ? 'Click a card to select it · Ctrl-click to remove' : '';
    }
  }

  builder() {
    const sel = this.selection.length === 1 ? this.selection[0] : null;
    if (sel && !sel.isSquad && !sel.construction) {
      if (sel.isPad && !sel.padChild) return sel;
      if (this.world.buildOptions(sel, this.player).length) return sel;
    }
    const st = this.player.station;
    return st && !st.dead ? st : null;
  }

  refreshBuild() {
    const el = $('build'),
      b = this.builder(),
      w = this.world,
      p = this.player;
    if (!b) {
      el.replaceChildren();
      this.buildSig = '';
      return;
    }
    const list = w.buildOptions(b, p);
    const queues = w.queuesOf(b, p);
    const sig = b.id + '|' + list.map(t => t.name).join() + '|' + (b.isPad ? b.padOwner === p : '');
    if (sig !== this.buildSig) {
      this.buildSig = sig;
      el.replaceChildren();
      const head = document.createElement('div');
      head.className = 'head';
      head.innerHTML = '<span></span><span></span>';
      head.firstChild.textContent = b.name;
      if (b.isPad && b.padOwner !== p) head.lastChild.textContent = 'Move ships here to take control';
      const grid = document.createElement('div');
      grid.className = 'grid';
      for (const t of list) {
        const d = document.createElement('div');
        d.className = 'b';
        const url = iconFor(t);
        if (url) d.style.backgroundImage = `url(${url})`;
        else d.innerHTML = `<span class="label">${html(typeName(t))}</span>`;
        const cost = document.createElement('span');
        cost.className = 'cost';
        cost.textContent = buildCost(t);
        const n = document.createElement('span');
        n.className = 'n';
        d.append(cost, n);
        d._t = t;
        d.onclick = ev => {
          const r = this.game.command({ c: 'build', b: b.id, type: t.name, n: ev.shiftKey ? 5 : 1 });
          if (!(r && r.why)) this.game.audio.play('GUI_Button_Press_2_SFX');
          this.hudTimer = 0;
        };
        d.onmouseenter = () => this.showTip(d, t, b);
        d.onmouseleave = () => $('tooltip').classList.add('hidden');
        grid.appendChild(d);
      }
      el.append(head, grid);
    }
    for (const d of el.querySelectorAll('.grid .b')) {
      const t = d._t,
        why = w.cantBuild(b, t, p);
      const done = isUpgradeType(t) && p.upgrades.has(t.name.toUpperCase());
      d.classList.toggle('off', !!why && !done);
      d.classList.toggle('done', done);
      let q = 0;
      for (const [, items] of queues) for (const it of items) if (it.type === t) q++;
      d.querySelector('.n').textContent = q || '';
    }
  }

  refreshQueue() {
    const el = $('queue'),
      w = this.world,
      p = this.player;
    const items = [];
    for (const u of w.units) {
      if (u.dead || !u.buildQueues.size) continue;
      for (const [name, q] of w.queuesOf(u, p)) q.forEach((it, i) => items.push({ u, name, it, i }));
    }
    const sig = items.map(x => x.u.id + x.name + x.it.type.name).join();
    if (sig !== this.queueSig) {
      this.queueSig = sig;
      el.replaceChildren();
      if (!items.length) return;
      const head = document.createElement('div');
      head.className = 'head';
      const research = items.filter(x => isUpgradeType(x.it.type)).length,
        recruit = items.length - research;
      head.innerHTML = '<span></span><span>click or right-click to cancel</span>';
      head.firstChild.textContent = [recruit ? `Recruitment ${recruit}` : '', research ? `Research ${research}` : '']
        .filter(Boolean)
        .join(' · ');
      const grid = document.createElement('div');
      grid.className = 'grid';
      for (const x of items) {
        const d = document.createElement('div');
        d.className = 'b' + (isUpgradeType(x.it.type) ? ' research' : '');
        const url = iconFor(x.it.type);
        if (url) d.style.backgroundImage = `url(${url})`;
        else d.innerHTML = `<span class="label">${html(typeName(x.it.type))}</span>`;
        const prog = document.createElement('span');
        prog.className = 'prog';
        const t = document.createElement('span');
        t.className = 'cost';
        d.append(prog, t);
        d.title = typeName(x.it.type);
        d.onclick = () => {
          this.game.command({ c: 'cancel', b: x.u.id, q: x.name, i: x.u.buildQueues.get(x.name).indexOf(x.it), type: x.it.type.name });
          this.hudTimer = 0;
        };
        d.oncontextmenu = e => {
          e.preventDefault();
          d.onclick();
        };
        d._x = x;
        grid.appendChild(d);
      }
      el.append(head, grid);
    }
    for (const d of el.querySelectorAll('.b')) {
      const it = d._x.it,
        active = d._x.u.buildQueues.get(d._x.name)?.[0] === it;
      d.querySelector('.prog').style.height = 100 * (1 - it.left / it.total) + '%';
      d.querySelector('.cost').textContent = active ? Math.ceil(it.left) + 's' : '';
      d.classList.toggle('waiting', !active);
    }
  }

  showTip(anchor, type, builder) {
    const tip = $('tooltip');
    const why = this.world.cantBuild(builder, type, this.player);
    const pop = spacePop(type);
    tip.innerHTML = `<b></b><br><span class="c">${buildCost(type)} credits</span> · ${Math.round(buildTime(type))}s${pop ? ` · ${pop} pop` : ''}<div class="w"></div><p></p>`;
    tip.querySelector('b').textContent = typeName(type);
    tip.querySelector('.w').textContent = why && !(isUpgradeType(type) && this.player.upgrades.has(type.name.toUpperCase())) ? why : '';
    tip.querySelector('p').textContent = describe(type).slice(0, 420);
    tip.classList.remove('hidden');
    const r = anchor.getBoundingClientRect(),
      tr = tip.getBoundingClientRect();
    tip.style.left = Math.max(4, Math.min(innerWidth - tr.width - 4, r.left + r.width / 2 - tr.width / 2)) + 'px';
    tip.style.top = Math.max(4, r.top - tr.height - 8) + 'px';
  }

  drawMinimap() {
    const now = performance.now(),
      dt = Math.min(0.5, (now - (this.radarAt || now)) / 1000);
    this.radarAt = now;
    // (Hardcore has no minimap: sfhardcore.js)
    const mm = $('minimap'),
      hide = !!this.world?.starfighterMode && hardcoreOn(this.world);
    if (mm && (mm.style.visibility === 'hidden') !== hide) mm.style.visibility = hide ? 'hidden' : '';
    if (hide) return;
    this.radar.draw(mm, this, dt * (this.game.paused ? 0 : this.game.speed || 1));
  }
}
