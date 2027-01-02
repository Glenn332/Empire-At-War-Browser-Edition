import { LateFleetHud } from './latefleethud.js';
import { tacticalTutorialInput } from './tutorialrewards.js';
import { stepSpeed } from './galacticspeed.js';
import * as THREE from 'three';
import { db, selectionBoxColors } from '../gamedata.js';
import { drawShieldSides } from './shieldsideview.js';
import { getModelData, buildModel } from '../model.js';
import { BeaconView } from './beacons.js';
import { iconUrl, iconCanvasRect, iconAtlas, drawIcon } from '../icons.js';
import { nativeAbilityIcon } from './nativeabilityicons.js';
import { loadTextureCanvas } from '../dds.js';
import { buildCost, buildTime, isUpgradeType, isSquadronType, isCompanyType, companySpaceUnits, spacePop, reinforcePop, hiddenInJump, directState } from './sim.js';
import { ids } from './commands.js';
import { CommandBar } from './hud.js';
import { RightButtonScroll } from './rightscroll.js';
import { pressed, held, groupKey, withKey, bothButtonsRotate, rightButtonScroll, keysOf, keyName, edgePan, mouseBind, scrollScale, fastScrollFactor } from './keybinds.js';
import { ControlGroups, drawGroupBadge } from './controlgroups.js';

const ORDER_KEYS = [
  ['ATTACK_MOVE', 'attackmove'],
  ['MOVE', 'move'],
  ['ATTACK', 'attack'],
  ['GUARD', 'guard'],
  ['WAYPOINT', 'waypoint']
];
import { Pointers, tacticalPointer } from './pointers.js';
import { PointerLine, pointedByShape } from './pointershape.js';
import { Radar } from './radar.js';
import { DoubleClick } from './doubleclick.js';
import { showHand, formation, slotAt, stretched, laidOut, WHEEL_TURN } from './placehand.js';
import { ArcView } from './directview.js';
import { ChaseView } from './chaseview.js';
import { TrackCam, TRACK_LOOK } from './trackcam.js';
import { playerSpecial, specialTargets } from './superweapon.js';
import { showsHealthBar } from './healthbars.js';
import { grabBarArt, grabIconSize, grabHealthWidth, drawSquadronHealth, drawPieceAt, GrabIconStamps } from './grabicon.js';
import { escapeStoryCutscene } from './cutsceneskip.js';
import { pilotSquadron } from './squadronpiloting.js';
import { ownLine, ownText } from '../ownlabels.js';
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

const heroIcons = new WeakMap();
function hasHeroIcon(type) {
  if (!type) return false;
  let visible = heroIcons.get(type);
  if (visible === undefined) {
    visible = type.bool('Is_Named_Hero') || type.bool('Show_Hero_Head');
    heroIcons.set(type, visible);
  }
  return visible;
}
// A standalone fighter uses a squad for flight orders, but has no squadron icon.
export const unitIcon = entity =>
  !entity.isPad && ((entity.isSquad && isSquadronType(entity.type)) || hasHeroIcon(entity.type) || !!globalThis.showAllUnitIcons);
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

export function typeName(type) {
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
// How far from a dogfight cell's centre a squadron's fighters may be for its icon to take its place there: twice the
// distance the battle holds dogfighting fighters within (DOG_NEAR in sim.js, a squared distance).
const DOGFIGHT_PLACE_REACH = 2 * Math.sqrt(80000);

const autoRetarget = st => !!st && st.auto && st.active && !st.def.toggle && st.def.duration > 0 && st.def.target !== 'none';

export class UI {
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
    this.waitForPointerMove = false;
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
    this.rightScroll = new RightButtonScroll();
    this.reinSig = null;
    this.lateFleetHud = null;
    this.bar = game.hudAssets ? new CommandBar(game, this, game.hudAssets) : null;
    document.body.classList.toggle('original-hud', !!this.bar);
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
    on(window, 'keydown', e => this.keyDown(e));
    on(window, 'keyup', e => this.keys.delete(e.code));
    on(window, 'blur', () => this.keys.clear());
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
    this.endTrack();
    this.track?.destroy();
    this.r.chase?.destroy();
    this.r.chase = null;
    if (this.bar) this.bar.destroy();
    this.lateFleetHud?.remove();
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
      this.r.chase.wheel(e.deltaY / 100);
      return;
    }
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
    if (this.game.controlsLocked || this.game.cine.on) return;
    const rig = this.r.rig,
      k = (rig.dist / this.r.height) * 1.1;
    rig.pan(-dx * k, dy * k);
    rig.yaw += turn;
  }

  // Moves the camera the way the mouse goes, for the middle drag and the right drag.
  panCamera(mouseX, mouseY) {
    const scale = (this.r.rig.dist / this.r.height) * 1.1;
    this.r.rig.pan(mouseX * scale, -mouseY * scale);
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
      return;
    }
    if (this.track?.on) {
      this.track.relock();
      return;
    }
    if (e.button === 0 || e.button === 2) tacticalTutorialInput(this.game, 'click');
    const m = this.mouse;
    m.x = e.clientX;
    m.y = e.clientY;
    if (bothButtonsRotate() && (e.buttons & 3) === 3 && !this.placing) {
      this.drag = null;
      this.pendingCommand = null;
      this.endMoveDrag();
      this.rightScroll.stop();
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
      // With the option on, a right drag scrolls and so cannot lay out a line or a heading too.
      if (rightButtonScroll() && !orbit && !this.game.scrollLocked) {
        this.rightScroll.press(m.x, m.y, this.r.width, this.r.height);
        return;
      }
      const movers = this.mine().filter(s => !s.dead && (s.isSquad || s.isMobile)),
        g = this.r.pickGround(m.x, m.y),
        h = this.pick(m.x, m.y);
      if (globalThis.lineMove !== false && movers.length > 1 && g && !this.canAttack(h))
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
    if (e.movementX || e.movementY) this.waitForPointerMove = false;
    const m = this.mouse;
    if (this.r.chase?.on) {
      this.r.chase.look(e.movementX || 0, e.movementY || 0);
      return;
    }
    if (this.track?.on) {
      const rig = this.r.rig;
      rig.yaw -= (e.movementX || 0) * TRACK_LOOK;
      rig.pitch = Math.min(1.5, Math.max(-1.5, rig.pitch + (e.movementY || 0) * TRACK_LOOK));
      return;
    }
    if (this.panDrag) {
      this.panCamera(e.clientX - this.panDrag.x, e.clientY - this.panDrag.y);
      this.panDrag.x = e.clientX;
      this.panDrag.y = e.clientY;
    }
    if (!(e.buttons & 2)) this.rightScroll.stop();
    const scrolled = this.rightScroll.move(e.clientX, e.clientY);
    if (scrolled) {
      this.pendingCommand = null;
      this.panCamera(scrolled.x, scrolled.y);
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
    if (this.direct && e.button === 0) {
      this.fireHeld = false;
      return;
    }
    if (e.button === 1) this.panDrag = null;
    if (e.button === 2) this.rightScroll.stop();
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
        if (!h?.dead && this.canAttack(h)) this.commandAt(e.clientX, e.clientY, false);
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
      if (hits.length || (d.shift && this.selection.length)) tacticalTutorialInput(this.game, 'drag_select');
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
        this.select(same, d.shift);
      } else if (!hit) this.select([], d.shift);
      else if (this.canSelect(hit)) this.select([hit], d.shift);
      this.lastClick = { t: now, type: hit ? hit.type : null };
    }
  }

  keyDown(e) {
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const game = this.game;
    const storyEscape = () => (game.scripts ? game.scripts.storyEscape() : !!game.storyEscape?.());
    if (
      e.code === 'Escape' &&
      escapeStoryCutscene(game, storyEscape)
    ) {
      e.preventDefault();
      return;
    }
    if (game.controlsLocked) return;
    this.keys.add(e.code);
    if (game.setup.attract) return;
    if (e.code === 'F2') {
      e.preventDefault();
      game.toggleBenchmark();
      return;
    }
    if (pressed(e, 'DROID_ADVISOR') || pressed(e, 'MISSION_HOLOCRON')) {
      e.preventDefault();
      if (pressed(e, 'DROID_ADVISOR')) game.advisor?.openLog();
      else game.advisor?.openHolocron();
      return;
    }
    const squadCam = pressed(e, 'SQUAD_CAM');
    if (squadCam || pressed(e, 'BATTLE_CAM')) {
      e.preventDefault();
      const pick = this.selection.find(s => !s.dead);
      if (this.track?.on && this.track.whole !== squadCam) this.track.start(squadCam);
      else if (!game.cine.on && (this.following || pick)) {
        if (this.following) this.endTrack();
        else this.startTrack(pick, squadCam);
      } else if (!squadCam) game.cine.toggle();
      return;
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
    if (pressed(e, 'DIRECT_CONTROL')) {
      this.toggleDirect();
      return;
    }
    if (pressed(e, 'DIRECT_VIEW') && this.direct) {
      this.toggleChase();
      return;
    }
    if (pressed(e, 'TOGGLE_HUD')) {
      document.body.classList.toggle('hud-hidden');
      return;
    }
    if (e.code === 'Escape' && this.direct) {
      this.releaseDirect();
      return;
    }
    if (game.menus && game.menus.open) {
      if (e.code === 'Escape') game.toggleMenu();
      return;
    }
    if (game.lock && pressed(e, 'INITIATE_CHAT')) {
      e.preventDefault();
      game.openChat();
      return;
    }
    if (e.code === 'Escape') {
      if (this.armed) this.arm(null);
      else if (this.selection.length) this.select([]);
      else game.toggleMenu();
      return;
    }
    if (pressed(e, 'PAUSE')) {
      game.togglePause();
      return;
    }
    // The speed keys step through the Game Speed slider's five rates (ours).
    if (pressed(e, 'SPEED_UP')) {
      game.setSpeed(stepSpeed(game.speed, 1));
      return;
    }
    if (pressed(e, 'SPEED_DOWN')) {
      game.setSpeed(stepSpeed(game.speed, -1));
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
      this.selectAll();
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
        this.game.message(ownText('Group {n} set', { n }));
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

  toggleDirect() {
    if (this.direct) return this.releaseDirect();
    if (pilotSquadron(this.game, this.selection)) return;
    if (!globalThis.directControl) return;
    if (this.game.lock) {
      this.game.message(ownText('Direct control is not available in multiplayer'), 'bad');
      return;
    }
    const e = this.selection.find(s => !s.dead && s.player === this.player && (s.isSquad ? s.fighters.length > 0 : s.isMobile));
    if (!e) {
      this.game.message(ownText('Select one of your ships or squadrons to take control of it'), 'bad');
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
    const e = this.direct;
    if (!e) return;
    e.direct = null;
    this.game.mirror?.steer(e, null);
    this.direct = null;
    this.following = null;
    this.fireHeld = false;
    this.r.chase?.exit();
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
    if (lead) C.enter(lead.x, lead.y, lead.z, lead.hitRadius, lead.heading, spread * 1.6, lead.obj);
  }

  driveDirect() {
    this.steerDirect();
    if (this.direct) this.game.mirror?.steer(this.direct, this.direct.direct);
  }

  steerDirect() {
    const e = this.direct,
      D = e && e.direct;
    if (!D) return;
    if (e.dead || (e.isSquad && !e.fighters.length) || !globalThis.directControl) {
      this.releaseDirect();
      return;
    }
    const k = this.keys,
      m = this.mouse;
    D.turn = (held(k, 'SCROLL_RIGHT') ? 1 : 0) - (held(k, 'SCROLL_LEFT') ? 1 : 0);
    D.throttle = (held(k, 'SCROLL_UP') ? 1 : 0) - (held(k, 'SCROLL_DOWN') ? 1 : 0);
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

  // A placement for another tool (the battle editor): the same ghosts, formation, wheel turning and drag line as calling in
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
    const hands = this.r.headset?.hands, // (in a VR headset a hand points at the place)
      g = hands ? hands.ground : this.r.pickGround(this.mouse.x, this.mouse.y);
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
    const isDrawn = pr && (hands ? hands.isDrawn(pr, g) : Math.hypot(this.mouse.x - pr.sx, this.mouse.y - pr.sy) > 8);
    if (isDrawn && pl.list.length === 1) {
      L = { pts: [{ x: pr.x, y: pr.y }], seq: [0] };
      at = L.pts;
      heading = pl.heading = Math.atan2(g.y - pr.y, g.x - pr.x);
      pl.turned = true;
    } else if (isDrawn) {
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
      this.game.message(pl.why || ownText('Cannot call reinforcements there'), 'bad');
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
      r = this.game.command({ c: 'reinforce', type: pl.list[i].name, x: p.x, y: p.y, h: pl.face, ...(pl.ship ? { ship: pl.ship } : {}) });
      if (r && r.why) return;
      pl.ship = null;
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
    head.innerHTML = `<span>${ownText('Reinforcements')}</span><span>${ownText('drag onto the map')}</span>`;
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
    if (!s.isSquad || a.isFighter) return this.r.project(a.x, a.y, a.z, out);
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
    if (!unitIcon(s) && s.fighters.length) return s.fighters[0];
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
    const line = this.pointerLine(x, y);
    let nearest = null,
      nearestDistance = Infinity,
      nearestScore = Infinity;
    for (const s of all) {
      if (s.scriptHidden || !this.sees(s)) continue;
      this.screenOf(s, p);
      if (p.behind) continue;
      const r = this.screenRadius(s);
      let d = Math.hypot(p.x - x, p.y - y);
      const inCircle = d <= r,
        byShape = inCircle && pointedByShape(s, r),
        distance = byShape ? line.distanceTo(this.world, s) : Infinity;
      if (!inCircle || (byShape && distance === Infinity)) {
        if (d > r * 4 || s.isSquad || !s.hpDriven || !this.hardpointAt(s, x, y, 26)) continue;
        d = Math.min(d, r);
      }
      const score = d / r + r * 0.002;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestScore = score;
        nearest = s;
      } else if (distance === Infinity && score < bd) {
        bd = score;
        best = s;
      }
    }
    return nearestScore < bd ? nearest : best;
  }

  pointerLine(x, y) {
    return (this.line ||= new PointerLine()).aim(this.r.camera, x, y, this.r.width, this.r.height);
  }

  // Whether an attack order can be given on this object: an enemy's, and one that shots can hit.
  canAttack(s) {
    return !!s && !s.isPad && s.player.id >= 0 && s.player.team !== this.player.team && (s.isSquad || s.targetableUnit);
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
        this.game.message(ownText('Not a valid target'), 'bad');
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
    const hostile = this.canAttack(hit);
    if (this.armed === 'attack') {
      if (!hostile) {
        this.game.message(ownText('Select an enemy to attack'), 'bad');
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
    return this.abilityOn(kind, this.pick(x, y), () => this.r.pickGround(x, y));
  }

  // hit: what is pointed at, groundAt(): the place on the ground there.
  abilityOn(kind, hit, groundAt) {
    const users = this.abilityUsers().filter(s => s.abilityState(kind));
    if (!users.length) return true;
    const def = users[0].abilityState(kind).def;
    let target;
    if (def.target === 'unit') {
      target = hit;
      if (!target || target.player.id < 0 || target.player.team === this.player.team || target.isPad) {
        this.game.message(ownText('Select an enemy target'), 'bad');
        return false;
      }
    } else {
      target = hit && !hit.isPad ? { x: hit.x, y: hit.y, z: hit.z } : groundAt();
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
    if (this.r?.headset) return (this.hover = this.r.headset.hands.pointed); // (pointed at with a hand, not the mouse)
    if (this.waitForPointerMove) return (this.hover = null);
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
    if (!s || s.dead || s.scriptHidden || !this.sees(s) || hiddenInJump(s)) return false;
    if (s._iconFrame === this.overlayFrame) {
      const h = s._iconSize / 2 + 2;
      if (Math.abs(x - s._iconX) <= h && Math.abs(y - s._iconY) <= h) return true;
    }
    const p = this.screenOf(s, (this._still ||= {}));
    const radius = this.screenRadius(s);
    if (!p.behind && Math.hypot(p.x - x, p.y - y) <= radius)
      if (!pointedByShape(s, radius) || this.pointerLine(x, y).distanceTo(this.world, s) < Infinity) return true;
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

  selectAll() {
    this.select([...this.world.selectables()].filter(s => s.player === this.player && (s.isSquad || s.isMobile) && this.canSelect(s)));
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
    const hit = this.systemUnder(this.hover, x, y) || this.pick(x, y) || (this.hover && !this.hover.dead ? this.hover : null);
    const isTarget = this.canAttack(hit);
    this.orderAt(
      { hit, hardpoint: isTarget ? this.hardpointAt(hit, x, y) : null, ground: isTarget ? null : this.r.pickGround(x, y) },
      { attackMove, waypoint, fast }
    );
  }

  // Sends the selected units against what is pointed at, or to the place on the ground.
  orderAt({ hit, hardpoint: hp, ground: g }, { attackMove = false, waypoint = false, fast = false } = {}) {
    const mine = this.mine().filter(s => s.isSquad || s.isMobile || s.hasWeapons);
    if (!mine.length) return;
    if (this.canAttack(hit)) {
      this.game.command({ c: 'attack', u: ids(mine), t: hit.id, hp: hp && hit.hardpoints ? hit.hardpoints.indexOf(hp) : -1 });
      this.pingTarget(hit, hp, '#ff5a4d');
      this.sayAttack(mine, hp);
      return;
    }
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
    if (this.game.controlsLocked) return;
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
    const rig = this.r.rig,
      k = this.keys;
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
    if (m.inside && m.moved && edgePan() && !this.drag && !this.track?.on && document.hasFocus()) {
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
      this.driveDirect();
    }
    (this.arcView ||= new ArcView(this.r.scene)).update(this.direct ? this.world.directArcs(this.direct, (this.arcs ||= [])) : NO_ARCS);
    const f = this.following;
    if (f && (f.dead || (f.isSquad && !f.fighters.length) || px || py || this.panDrag || this.rightScroll.on)) this.following = null;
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
    this.updateHover(m);
    const pointers = (this.pointers ||= new Pointers(this.r.dom));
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
          scrolling: !!this.panDrag || this.rightScroll.on,
          direct: this.direct ? (this.world.directBears(this.direct, this.direct.direct?.target) ? 'in' : 'out') : null,
          box: this.drag?.box,
          armed: this.armed,
          placing: this.placing,
          pad: () => !!h?.isPad && this.world.buildOptions(h, this.player).length > 0,
          hover: !h ? null : h.player === this.player ? 'own' : this.canAttack(h) ? 'enemy' : 'other',
          act: sel.length > 0,
          attack: sel.some(s => s.hasWeapons || (s.isSquad && s.fighters.some(f => !f.dead && f.hasWeapons))),
          force: k.has('ControlLeft') || k.has('ControlRight')
        })
      );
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

  drawOverlay(g) {
    if (this.game.endScreen) return;
    this.layoutDogfights();
    const p = {},
      me = this.player;
    const unit = Math.min(this.r.height / 768, this.r.width / 1024);
    const iconSize = Math.max(22, Math.round(28 * unit));
    const gb = this.grabBar(),
      grab = grabIconSize(gb, unit);
    const grabHealth = grabHealthWidth(gb, unit);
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
        const squadronBar = s.isSquad && hasIcon && gb?.health;
        const w = Math.round(overlayBarWidth(s, hasIcon, r, size, grabHealth)),
          centerX = squadronBar ? Math.trunc(p.x) + squadronBar.offsetX * unit : p.x,
          x = Math.round(centerX - w / 2),
          y = squadronBar ? Math.trunc(p.y) - squadronBar.offsetY * unit : Math.round(hasIcon ? p.y + size / 2 + 9 : p.y - r - 9);
        const showHealth = showsHealthBar(s, s.selected, s === this.hover, hasIcon);
        if (showHealth) {
          const fraction = s.healthFrac;
          if (squadronBar) {
            drawSquadronHealth(g, iconAtlas(), squadronBar, centerX, y, unit, fraction, this.r.overlayRatio);
          } else {
            g.fillStyle = 'rgba(0,0,0,0.6)';
            g.fillRect(x - 1, y - 1, w + 2, 5);
            g.fillStyle = fraction > 0.5 ? '#5fe067' : fraction > 0.25 ? '#f2c744' : '#ff5a4d';
            g.fillRect(x, y, Math.round(w * fraction), 3);
          }
          const groupNumber = this.groups.numberOf(s);
          if (groupNumber !== undefined) drawGroupBadge(g, groupNumber, x - 3, squadronBar ? y : y + 1.5, 10, true);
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
            drawPieceAt(g, iconAtlas(), rect, fx, Math.round(y + 3 - fh), fw, fh, this.r.overlayRatio, (this.garrisonFlags ||= {}));
          }
        }
        if (showHealth && !s.isSquad && s.maxShield > 0 && (s.selected || !s.type.bool('GUI_Hide_Health_Bar'))) {
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(x - 1, y - 6, w + 2, 4);
          g.fillStyle = '#4fb3ff';
          g.fillRect(x, y - 5, Math.round(w * (s.shieldBarDown ? 0 : Math.max(0, s.shield / s.maxShield))), 2);
        }
        if ((s.shieldSides || s.shownSides) && (s.selected || s === this.hover)) drawShieldSides(g, this.r, s, x, y, unit);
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
      if (ab) g.fillText(ownText(ab.def.label), this.mouse.x + 18, this.mouse.y + 20);
    }
    if (this.direct) {
      g.font = '13px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#ffd76a';
      const msg = ownText('Direct control: W A S D to steer, hold the left button to fire, {key} for the view behind it, V or Esc to let go', { key: keyName(keysOf('DIRECT_VIEW')[0] || null) });
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(msg, this.r.width / 2, 64);
      g.fillText(msg, this.r.width / 2, 64);
    }
    if (this.placing && this.placing.why && this.mouse.inside) {
      g.font = '12px "Segoe UI", sans-serif';
      g.textAlign = 'left';
      g.fillStyle = '#ff8a7a';
      g.fillText(ownLine(this.placing.why), this.mouse.x + 18, this.mouse.y + 4);
    }
    if (this.hover && this.hover.player !== me) {
      g.font = '12px "Segoe UI", sans-serif';
      g.textAlign = 'left';
      g.fillStyle = '#d7e6f5';
      g.fillText(this.hover.name, this.mouse.x + 16, this.mouse.y + 4);
    }
  }

  grabBar() {
    if (this._grab === undefined) this._grab = grabBarArt(this.game.hudAssets?.comps);
    return this._grab;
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
    const stamps = (this.grabStamps ||= new GrabIconStamps()),
      stamp = stamps.stamp(this.grabBar(), name, rect, color, size, mode, alpha, pad);
    this.stampGen = stamps.generation;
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
    $('speed').textContent = this.game.paused ? ownText('PAUSED') : this.game.speed !== 1 ? this.game.speed + '×' : '';
    let inc = 0;
    for (const u of w.units) if (!u.dead && u.player.team === p.team && u.income) inc += (u.income.value / u.income.interval) * 60;
    $('income').textContent = inc ? `+${Math.round(inc)}/min` : '';
    this.drawMinimap();
    if (this.game.setup.campaign?.lateFleets) (this.lateFleetHud ||= new LateFleetHud(this)).refresh();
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
          (n <= 5 ? withKey(ownText(def.label), 'ABILITY_' + n) : ownText(def.label)) +
          (def.target === 'unit' ? ownText(' — then click an enemy') : def.target === 'point' ? ownText(' — then click a location') : '') +
          (def.recharge ? ownText(' · {recharge}s recharge', { recharge: Math.round(def.recharge) }) : '');
        b.onclick = () => this.useAbility(kind);
        b._kind = kind;
        abil.appendChild(b);
      }
      const cmds = document.createElement('div');
      cmds.className = 'commands';
      if (canCommand) {
        const COMMANDS = [
          ['move', 'i_button_command_bar_move.tga', withKey(ownText('Move'), 'MOVE', this.game.setup) + ownText(' — go there, ignoring enemies on the way')],
          ['attack', 'i_button_command_bar_attack.tga', withKey(ownText('Attack'), 'ATTACK') + ownText(' — attack the enemy you click')],
          [
            'attackmove',
            'i_button_command_bar_attack_move.tga',
            withKey(ownText('Attack move'), 'ATTACK_MOVE') + ownText(' — go there, engaging enemies on the way')
          ],
          [
            'guard',
            'i_button_command_bar_guard.tga',
            withKey(ownText('Guard'), 'GUARD') + ownText(' — escort the friendly unit you click, or hold the clicked position')
          ],
          ['stop', 'i_button_command_bar_stop.tga', withKey(ownText('Stop'), 'STOP')]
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
        owner = one.capture && this.world.shownOwner ? (shown ? who(shown) : ownText('Neutral')) : one.player.id < 0 ? (one.isPad && one.padOwner ? who(one.padOwner) : ownText('Neutral')) : who(one.player);
      const hasShield = !one.isSquad && one.maxShield > 0;
      this.selTitle.textContent = one.name;
      let sub = owner;
      if (one.isSquad) sub += ownText(' · {count} craft', { count: one.fighters.length });
      else if (!one.isPad)
        sub +=
          ownText(' · Hull {health}/{maxHealth}', { health: Math.ceil(one.health), maxHealth: Math.ceil(one.maxHealth) }) +
          (hasShield ? ownText(' · Shields {shield}/{maxShield}', { shield: Math.ceil(one.shield), maxShield: Math.ceil(one.maxShield) }) : '');
      if (one.construction) sub += ownText(' · Building {left}%', { left: Math.round(100 * (1 - one.construction.left / one.construction.total)) });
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
      this.selTitle.textContent = ownText('{count} units selected', { count: sel.length });
      this.selSub.textContent = mine === sel.length ? ownText('Click a card to select it · Ctrl-click to remove') : '';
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
      if (b.isPad && b.padOwner !== p) head.lastChild.textContent = ownText('Move ships here to take control');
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
      head.innerHTML = `<span></span><span>${ownText('click or right-click to cancel')}</span>`;
      head.firstChild.textContent = [recruit ? ownText('Recruitment {recruit}', { recruit }) : '', research ? ownText('Research {research}', { research }) : '']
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
    tip.innerHTML = `<b></b><br><span class="c">${ownText('{cost} credits', { cost: buildCost(type) })}</span> · ${Math.round(buildTime(type))}s${pop ? ownText(' · {pop} pop', { pop }) : ''}<div class="w"></div><p></p>`;
    tip.querySelector('b').textContent = typeName(type);
    tip.querySelector('.w').textContent = why && !(isUpgradeType(type) && this.player.upgrades.has(type.name.toUpperCase())) ? ownLine(why) : '';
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
    this.radar.draw($('minimap'), this, dt * (this.game.paused ? 0 : this.game.speed || 1), this.r.groundView?.picture);
  }
}
