// Space Battlefront overlord mode: zoom out of your craft far enough (or press the Tactical View key) and the
// camera pulls back into the RTS view, where you order your ships as in a normal battle; zoom all the way in on
// one of your ships or fighters (or select one and press the key) and you take its controls. Orders you give
// here hold against your side's AI and the fleet director until they are done.
import * as THREE from 'three';
import { keysOf, keyName } from './keybinds.js';
import { ownText } from '../ownlabels.js';
import { BUTTON, padKey, padLayoutChanges, padText } from '../padlayouts.js';

const OV = {
  pullStep: 0.34,
  pullIdle: 1.2,
  pullDecay: 1.6,
  outDur: 1.1,
  inDur: 0.9,
  arc: 0.25,
  startDist: 2600,
  takeZoom: 1.12,
  hold: 120,
  near: 300,
  tick: 0.5
};
const ORDERS = new Set(['move', 'formmove', 'face', 'attack', 'guard', 'stop']);
const ease = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const html = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const _p = new THREE.Vector3(),
  _q = new THREE.Quaternion();

export class SpaceOverlord {
  constructor(ss, on) {
    this.ss = ss;
    this.on = !!on;
    this.pull = 0;
    this.pullAt = 0;
    this.blend = null;
    this.hover = null;
    this.mouse = { x: 0, y: 0 };
    this.held = new Set();
    this.tickAt = 0;
    this.els = [];
    if (!this.on) return;
    this.dom();
    this.wrapCommand();
    this.onMove = e => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    };
    addEventListener('mousemove', this.onMove, true);
  }

  key() {
    return keyName(keysOf('SHOOTER_OVERLORD')[0] || null) || 'L';
  }

  dom() {
    const css = document.createElement('style');
    css.textContent = `
.sov-banner { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); z-index: 46; display: none; max-width: calc(100vw - 32px); overflow: hidden; box-sizing: border-box; align-items: center; gap: 14px; padding: 7px 44px 8px; white-space: nowrap; pointer-events: none; font: 600 11px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif; letter-spacing: .16em; text-transform: uppercase; color: rgba(225,234,244,.62); text-shadow: 0 1px 2px rgba(0,0,0,.9); background: linear-gradient(90deg, rgba(6,10,16,0), rgba(6,10,16,.62) 18%, rgba(6,10,16,.62) 82%, rgba(6,10,16,0)); }
.sov-banner b { font-size: 13px; letter-spacing: .22em; color: #eef3f8; }
.sov-banner kbd { display: inline-block; min-width: 1.5em; margin-right: 6px; padding: 1px 5px; text-align: center; font: inherit; letter-spacing: .08em; color: #eef3f8; border: 1px solid rgba(255,255,255,.45); background: rgba(6,10,16,.45); }
.sov-banner i { font-style: normal; color: rgba(255,255,255,.3); }
.ss-command .sov-banner { display: flex; }
.sov-tip { position: fixed; z-index: 47; display: none; padding: 4px 12px 5px; pointer-events: none; transform: translate(16px, 16px); white-space: nowrap; font: 600 11px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif; letter-spacing: .14em; text-transform: uppercase; color: #eef3f8; background: rgba(6,10,16,.7); border-left: 2px solid #eef3f8; }
.sov-tip span { margin-left: 10px; color: rgba(225,234,244,.62); }
.sov-veil { position: fixed; inset: 0; z-index: 44; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(0,0,0,.75) 100%); }
.sov-card { position: fixed; left: 50%; top: 40%; transform: translate(-50%, -50%); z-index: 47; pointer-events: none; opacity: 0; white-space: nowrap; text-align: center; font: 600 30px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif; letter-spacing: .3em; text-transform: uppercase; color: #eef3f8; text-shadow: 0 2px 12px rgba(0,0,0,.6); }
.sov-card small { display: block; margin-top: 8px; font-size: 12px; letter-spacing: .22em; color: rgba(225,234,244,.62); }`;
    const mk = cls => {
      const e = document.createElement('div');
      e.className = cls;
      document.body.appendChild(e);
      this.els.push(e);
      return e;
    };
    document.head.appendChild(css);
    this.els.push(css);
    this.banner = mk('sov-banner');
    this.banner.innerHTML = `<b>${ownText('Overlord')}</b><span>${ownText('Order your ships')}</span><i>|</i><span>${ownText('Scroll in on a ship to take it')}</span><i>|</i><span><kbd>${html(this.key())}</kbd>${ownText('Take selected')}</span><i>|</i><span><kbd>Enter</kbd>${ownText('Ship list')}</span>`;
    this.tip = mk('sov-tip');
    this.veil = mk('sov-veil');
    this.card = mk('sov-card');
  }

  dispose() {
    for (const e of this.els) e.remove();
    if (this.onMove) removeEventListener('mousemove', this.onMove, true);
    document.body.classList.remove('ss-command');
    if (this.command) this.ss.game.command = this.command;
    for (const e of [...this.held]) this.unhold(e);
  }

  // ---- orders given in the RTS view hold against the side's AI and the fleet director ----

  wrapCommand() {
    const g = this.ss.game,
      orig = g.command.bind(g);
    this.command = g.command;
    g.command = cmd => {
      if (!this.on || this.ss.state !== 'command' || !cmd || !ORDERS.has(cmd.c)) return orig(cmd);
      return this.issue(cmd, this.ownOf(cmd));
    };
  }

  issue(command, entities, submit = this.command || this.ss.game.command) {
    const director = this.ss.director, game = this.ss.game;
    for (const entity of entities) this.free(entity);
    const previous = director.bypass;
    director.bypass = true;
    try {
      const result = submit.call(game, command);
      for (const entity of entities) this.hold(entity);
      return result;
    } finally {
      director.bypass = previous;
    }
  }

  ownOf(cmd) {
    const w = this.ss.world,
      me = this.ss.game.human,
      ids = [...(Array.isArray(cmd.u) ? cmd.u : []), ...(Array.isArray(cmd.p) ? cmd.p.map(p => p && p[0]) : [])];
    const out = [];
    for (const id of ids) {
      const e = w.squads?.find?.(q => q.id === id) || w.units.find(u => u.id === id);
      if (e && !e.dead && e.player === me && !out.includes(e)) out.push(e);
    }
    return out;
  }

  // Off the director's flights and task forces and free of earlier holds, so the new order lands.
  free(e) {
    this.ss.director.claim(e);
    e.held = false;
    for (const f of e.isSquad ? e.fighters : [e]) if (f.tfHeld) f.tfHeld = false;
  }

  hold(e) {
    if (e.dead) return;
    if (!this.held.has(e)) e.ovWas = e.noAI;
    e.noAI = true;
    e.aiPlan = null;
    e.held = true;
    e.ovHeld = this.ss.world.time + OV.hold;
    this.held.add(e);
  }

  unhold(e) {
    if (!this.held.has(e)) return;
    this.held.delete(e);
    e.ovHeld = undefined;
    e.held = false;
    if (!e.pilot) e.noAI = !!e.ovWas;
    e.ovWas = undefined;
  }

  // An order is done when the ship is idle, its target is gone, or it reached its point; held orders also
  // run out after OV.hold seconds.
  tickHeld() {
    const w = this.ss.world;
    for (const e of [...this.held]) {
      const o = e.order,
        u = e.isSquad ? e.fighters[0] : e;
      const done =
        e.dead ||
        !u ||
        w.time > e.ovHeld ||
        !o ||
        o.kind === 'idle' ||
        ((o.kind === 'attack' || o.kind === 'guard') && o.target && o.target.dead) ||
        ((o.kind === 'move' || o.kind === 'attackmove') && Number.isFinite(o.x) && (o.x - u.x) ** 2 + (o.y - u.y) ** 2 < OV.near * OV.near);
      if (done) this.unhold(e);
    }
  }

  // ---- what can be taken ----

  takeable(e, me = this.ss.game.human) {
    const ss = this.ss;
    if (!e || e.dead || e.hyper || e.player.team !== me.team || e.player.id < 0) return false;
    if (e.isSquad) {
      const f = e.fighters[0];
      return e.fighters.length >= 1 && !!f && !f.dead && !f.hyper && !e.pilot && !f.pilot;
    }
    return e.isMobile && !e.isFighter && !e.pilot && !e.isStation && e.sizeClass !== 'STRUCTURE' && !ss.isDecor(e);
  }

  entityAt(x, y) {
    const ui = this.ss.game.ui,
      h = ui && ui.pick && ui.pick(x, y);
    if (!h) return null;
    const e = h.isFighter && h.squad ? h.squad : h;
    return this.takeable(e) ? e : null;
  }

  picked() {
    const sel = (this.ss.game.ui?.selection || []).filter(e => !e.dead);
    return sel.length === 1 && this.takeable(sel[0]) ? sel[0] : null;
  }

  // ---- getting in and out ----

  // While flying: scrolling out past the farthest chase camera builds up a pull; enough pull leaves the craft.
  wheelFly(e, atMax) {
    return atMax && this.wheelOut(e);
  }

  // Scrolling out from a gun seat, or past the farthest chase camera, builds up the pull.
  wheelOut(e) {
    if (!this.on || this.blend || e.deltaY <= 0) return false;
    this.pullAt = performance.now();
    this.pull = Math.min(1, this.pull + OV.pullStep);
    if (this.pull >= 1) this.enterCommand();
    return true;
  }

  wheelCommand(e) {
    const ss = this.ss,
      rig = ss.r.rig;
    if (!this.on || this.blend || e.deltaY >= 0) return false;
    if (rig.dist > rig.minDist * OV.takeZoom) return false;
    const t = this.entityAt(e.clientX, e.clientY) || this.picked();
    if (!t) return false;
    this.takeOver(t);
    return true;
  }

  keyPress(code) {
    if (!this.on || this.blend) return false;
    const ss = this.ss;
    if (ss.state === 'command') {
      if (code === 'Enter' || code === 'NumpadEnter') {
        this.toDeploy();
        return true;
      }
      if (!keysOf('SHOOTER_OVERLORD').includes(code) && code !== 'KeyL') return false;
      const t = this.entityAt(this.mouse.x, this.mouse.y) || this.picked();
      if (t) this.takeOver(t);
      else ss.say(ownText('Point at one of your ships or select one, then press {key}', { key: this.key() }), '#eef3f8', 2);
      return true;
    }
    if ((ss.state === 'fly' || ss.state === 'gun') && (keysOf('SHOOTER_OVERLORD').includes(code) || code === 'KeyL')) {
      this.enterCommand();
      return true;
    }
    return false;
  }

  enterCommand() {
    const ss = this.ss,
      r = ss.r,
      g = ss.game;
    if (!this.on || (ss.state !== 'fly' && ss.state !== 'gun') || g.over) return;
    const seat = ss.state === 'gun' ? ss.gun : null,
      left = seat ? seat.ship : ss.ent,
      u = seat ? seat.ship : ss.me;
    this.lastLeft = left;
    ss.dropRtsCams();
    this.startBlend('out', ownText('Tactical view'), ownText('Command your fleet'));
    if (seat) ss.leaveGun(false);
    else {
      ss.lift = null;
      ss.freeHome?.();
      ss.release();
    }
    ss.state = 'command';
    this.pull = 0;
    ss.keys.clear();
    ss.mouse.l = ss.mouse.r = false;
    ss.unlockPointer();
    ss.card.classList.add('hidden');
    ss.resume.classList.add('hidden');
    document.body.classList.remove('ss-fly', 'space-shooter-on');
    document.body.classList.add('ss-command');
    ss.setNear(ss.camNear);
    r.camera.fov = ss.camFov;
    r.camera.updateProjectionMatrix();
    const rig = r.rig;
    if (u) {
      rig.x = u.x;
      rig.y = u.y;
    }
    rig.dist = Math.max(rig.minDist, Math.min(rig.maxDist, OV.startDist));
    rig.clamp?.();
    r.cameraOverride = dt => {
      rig.apply(dt);
      this.applyBlend(r.camera);
      if (!this.blend) r.cameraOverride = null;
    };
    try {
      if (left && !left.dead) g.ui.select([left]);
    } catch {}
  }

  leaveCommand() {
    document.body.classList.remove('ss-command');
    document.body.classList.add('space-shooter-on');
    this.tip.style.display = 'none';
  }

  takeOver(e) {
    const ss = this.ss;
    if (!this.takeable(e)) return;
    if (!ss.controlRules.allows('Take_Over') || !ss.controlRules.allowsCraft(e)) return ss.say('That craft cannot be taken over', '#eef3f8', 2);
    this.startBlend('in', e.name || e.type?.name || ownText('Ship'), ownText('Taking the controls'));
    this.unhold(e);
    try {
      ss.game.ui.select([]);
    } catch {}
    this.leaveCommand();
    ss.take(e);
    const base = ss.r.cameraOverride;
    ss.r.cameraOverride = dt => {
      base(dt);
      this.applyBlend(ss.r.camera);
      if (!this.blend) ss.r.cameraOverride = base;
    };
  }

  // Controller: R3 takes the selected ship, else the one under the cursor, else the craft you just left.
  padTake() {
    if (!this.on || this.blend || this.ss.state !== 'command') return;
    const L = this.lastLeft,
      t = this.picked() || this.hover || (this.takeable(L) ? L : null);
    if (t) this.takeOver(t);
    else this.ss.say(ownText('Select one of your ships, then press {key}', { key: padKey('battle', BUTTON.R3) }), '#eef3f8', 2);
  }

  banners(pad) {
    const shown = pad ? padLayoutChanges() : -1;
    if (this.bannerOf === shown) return;
    this.bannerOf = shown;
    this.banner.innerHTML = pad
      ? `<b>${ownText('Overlord')}</b><span>${ownText('Order your ships')}</span><i>|</i><span><kbd>${padKey('battle', BUTTON.R3)}</kbd>${ownText('Take selected')}</span><i>|</i><span><kbd>${padText('battle', 'LB + Menu')}</kbd>${ownText('Ship list')}</span>`
      : `<b>${ownText('Overlord')}</b><span>${ownText('Order your ships')}</span><i>|</i><span>${ownText('Scroll in on a ship to take it')}</span><i>|</i><span><kbd>${html(this.key())}</kbd>${ownText('Take selected')}</span><i>|</i><span><kbd>Enter</kbd>${ownText('Ship list')}</span>`;
  }

  toDeploy() {
    this.leaveCommand();
    this.ss.openDeploy();
  }

  startBlend(kind, title, sub) {
    const cam = this.ss.r.camera;
    this.blend = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov, t0: performance.now(), dur: kind === 'out' ? OV.outDur : OV.inDur, kind };
    this.card.innerHTML = `${html(title)}<small>${html(sub)}</small>`;
    this.ss.tone?.(kind === 'out' ? 'ann' : 'lockon');
  }

  applyBlend(cam) {
    const B = this.blend;
    if (!B) return;
    const k = Math.min(1, (performance.now() - B.t0) / (B.dur * 1000)),
      e = ease(k),
      s = Math.sin(Math.PI * k);
    _p.copy(cam.position);
    _q.copy(cam.quaternion);
    const span = B.p.distanceTo(_p);
    cam.position.lerpVectors(B.p, _p, e);
    cam.position.z += Math.sin(Math.PI * e) * span * OV.arc;
    cam.quaternion.slerpQuaternions(B.q, _q, e);
    const fov = B.fov + (cam.fov - B.fov) * e;
    if (Math.abs(cam.fov - fov) > 1e-3) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    this.veil.style.opacity = (s * 0.9).toFixed(3);
    this.card.style.opacity = Math.max(0, Math.sin(Math.PI * Math.min(1, k * 1.3))).toFixed(3);
    if (k >= 1) {
      this.blend = null;
      this.veil.style.opacity = this.card.style.opacity = '0';
    }
  }

  // ---- every frame ----

  frame(real) {
    if (!this.on && !this.held.size) return;
    if (this.pull > 0 && performance.now() - this.pullAt > OV.pullIdle * 1000) this.pull = Math.max(0, this.pull - real * OV.pullDecay);
    const w = this.ss.world;
    if (w.time - this.tickAt >= OV.tick) {
      this.tickAt = w.time;
      this.tickHeld();
    }
    if (!this.on || this.ss.state !== 'command') return;
    this.banners(!!this.ss.pad.active);
    const t = this.blend ? null : this.entityAt(this.mouse.x, this.mouse.y);
    this.hover = t;
    if (t) {
      const zoomed = this.ss.r.rig.dist <= this.ss.r.rig.minDist * OV.takeZoom;
      this.tip.innerHTML = `${html(t.name || t.type?.name)}<span>${zoomed ? ownText('Scroll in to take it') : ownText('{key} or zoom all the way in to take it', { key: html(this.key()) })}</span>`;
      this.tip.style.left = `${this.mouse.x}px`;
      this.tip.style.top = `${this.mouse.y}px`;
      this.tip.style.display = 'block';
    } else this.tip.style.display = 'none';
  }

  // The pull meter while flying: a thin bar under the tickets that fills as you scroll out.
  drawPull(g, W) {
    if (!this.on || this.pull <= 0.01 || (this.ss.state !== 'fly' && this.ss.state !== 'gun')) return;
    const w = 180,
      x = W / 2 - w / 2,
      y = 52;
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(x, y, w, 3);
    g.fillStyle = '#eef3f8';
    g.fillRect(x, y, w * this.pull, 3);
    g.font = '600 9px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif';
    g.letterSpacing = '1.4px';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(225,234,244,0.62)';
    g.fillText(ownText('KEEP SCROLLING OUT FOR THE TACTICAL VIEW'), W / 2, y + 16);
    g.letterSpacing = '0px';
  }
}
