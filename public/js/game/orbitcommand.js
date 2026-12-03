import * as THREE from 'three';
import { db } from '../gamedata.js';
import { held } from './keybinds.js';
import { COL, label, bigNum, glass, meter, keyTip } from './battlehud.js';
import { spaceCfg } from './spaceshooter.js';

// Flying a warship (Orbital Battlefront, see orbitflight.js): a player flying a fighter in the space battle overhead
// can take command of one of their side's frigates or capital ships near it, fly it there (its own guns fire on
// their own, on the aimed-at enemy while the trigger is held), take it down into low orbit over the land battle
// (see loworbit.js) when their faction may bombard from it, steer it there and aim its bombardment, and climb back
// up into the space battle. Leaving the ship (in space: into a fighter launched beside it; in low orbit: into the
// flier the player came up in) hands it back to its side; a ship lost under the player throws them out the same way.
// Space battle units in space, land battle units over the battlefield; seconds.
export const COMMAND = {
  // a warship is close enough to take within `reach` times its radius, plus `reachAdd`
  reach: 3,
  reachAdd: 250,
  // throttle: where it starts, and how fast W and S move it (share per second)
  throttle: 0.5,
  throttleRate: 0.5,
  // the chase camera in space (shares of the ship's radius: behind, above, looking ahead)
  camera: { back: 2.6, up: 0.75, ahead: 4 },
  // the aimed-at enemy: within `cone` radians of where the ship points and `range` of it
  aim: { cone: 0.25, range: 3500 },
  // in low orbit: its speed range (land units/s), the camera behind and above it (shares of its half length), and
  // the aim (mouse radians per pixel; how far it may look to the side and down, in radians)
  low: { speed: 70, back: 2.1, up: 0.75, gain: 0.0025, yaw: 1.2, pitchLow: 0.3, pitchHigh: 1.2, pitch: 0.55, turn: 0.22 }
};

const BIG = new Set(['FRIGATE', 'CAPITAL', 'SUPER']);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const _look = new THREE.Vector3();

export class ShipCommand {
  constructor(orbit) {
    this.orbit = orbit;
    // the warship flown in space (also orbit.craft then), and the low-orbit ship flown over the battlefield
    this.ship = null;
    this.low = null;
    this.offer = null;
    this.target = null;
    this.throttle = COMMAND.throttle;
    this.aim = { yaw: 0, pitch: COMMAND.low.pitch };
    this.speedLow = 0;
    this.gunAt = 0;
    this.was = new Set();
  }

  get shooter() {
    return this.orbit.shooter;
  }

  get battle() {
    return this.orbit.battle || this.orbit.lastBattle;
  }

  radiusOf(unit) {
    return Math.max(20, (unit.model?.radius || unit.hitRadius || 60) * (unit.scale || 1));
  }

  // a key pressed this frame (held now, not the frame before)
  pressed(id) {
    const now = held(this.shooter.keys, id),
      before = this.was.has(id);
    if (now) this.was.add(id);
    else this.was.delete(id);
    return now && !before;
  }

  // ---- in space ----

  // A warship of the player's side within reach of their fighter that they may take.
  nearestShip(fighter) {
    const space = this.battle.w;
    let best = null,
      bestDistance = Infinity;
    for (const unit of space.units) {
      if (unit.dead || unit.hyper || unit.player !== fighter.player || !unit.isMobile || unit.isFighter || unit.isStation) continue;
      if (!BIG.has(unit.sizeClass) || unit.pilot || unit.dropFor || !unit.obj) continue;
      const distance = Math.hypot(unit.x - fighter.x, unit.y - fighter.y, (unit.z || 0) - fighter.z),
        reach = this.radiusOf(unit) * COMMAND.reach + COMMAND.reachAdd;
      if (distance < reach && distance < bestDistance) {
        bestDistance = distance;
        best = unit;
      }
    }
    return best;
  }

  // Each orbit frame while flying in space: offer the nearest warship to a fighter, or fly the one taken.
  spaceFrame() {
    const orbit = this.orbit,
      craft = orbit.craft;
    const enter = this.pressed('SHOOTER_ENTER'),
      down = this.pressed('SHOOTER_CROUCH');
    this.pressed('SHOOTER_JUMP');
    if (!craft || craft.dead) return;
    if (!this.ship) {
      this.offer = this.nearestShip(craft);
      if (this.offer) orbit.hint('command', `${this.shooter.keyText('SHOOTER_ENTER')} to take command of a warship near you`);
      if (enter && this.offer) this.take(this.offer);
      return;
    }
    this.offer = null;
    if (enter) return this.leaveInSpace();
    if (down) this.goLow();
  }

  take(ship) {
    const orbit = this.orbit;
    orbit.removeCraft();
    ship.pilot = this;
    orbit.craft = ship;
    orbit.squad = null;
    orbit.guns = [];
    this.ship = ship;
    this.throttle = clamp((ship.speed || 0) / Math.max(1, ship.maxSpeed || 1), 0.15, 1);
    const F = orbit.flight;
    F.heading = ship.heading;
    F.pitch = 0;
    F.bank = 0;
    F.speed = ship.speed || 0;
    F.yawRate = F.pitchRate = 0;
    orbit.cameraAt = null;
    orbit.phaseTime = 0;
    orbit.say(orbit.nameOf(ship), this.canGoLow(ship) ? `${this.shooter.keyText('SHOOTER_CROUCH')} takes her down to low orbit` : 'Under your command');
  }

  // back into a fighter, launched beside the ship; the ship goes back to its side's orders
  leaveInSpace(lost = false) {
    const orbit = this.orbit,
      ship = this.ship,
      battle = this.battle,
      plan = battle.plan.find(entry => entry.player === ship.player),
      side = this.radiusOf(ship) * 1.2,
      x = ship.x + Math.cos(ship.heading + Math.PI / 2) * side,
      y = ship.y + Math.sin(ship.heading + Math.PI / 2) * side;
    if (ship.pilot === this) ship.pilot = undefined;
    this.ship = null;
    this.target = null;
    orbit.craft = null;
    orbit.spawnCraft(plan, x, y, ship.heading, ship.z || 0);
    const F = orbit.flight;
    F.heading = ship.heading;
    F.pitch = 0;
    F.throttle = 0.7;
    F.speed = orbit.topSpeed() * 0.7;
    orbit.cameraAt = null;
    if (!orbit.craft) return orbit.shotDown();
    orbit.say('', lost ? 'Your ship is lost: you got away in a fighter' : 'Back in a fighter');
  }

  // The space battle steps the commanded ship through this (its pilot).
  shipStep(unit, dt) {
    if (unit !== this.ship) return;
    const orbit = this.orbit,
      keys = this.shooter.keys,
      F = orbit.flight,
      space = this.battle.w;
    const turnKeys = (held(keys, 'SCROLL_RIGHT') ? 1 : 0) - (held(keys, 'SCROLL_LEFT') ? 1 : 0),
      stick = clamp(orbit.mouseX * 0.02 * (spaceCfg.sens || 1), -1, 1);
    orbit.mouseX = orbit.mouseY = 0;
    const turn = clamp(turnKeys + stick, -1, 1),
      engine = unit.engineAlive?.() === false ? db.constants.num('Engines_Disabled_Speed_Modifier', 1) : 1,
      top = (unit.maxSpeed || 40) * (unit.bonus?.speed ?? 1) * (unit.mods?.speed ?? 1) * engine;
    const throttleKeys = (held(keys, 'SCROLL_UP') ? 1 : 0) - (held(keys, 'SCROLL_DOWN') ? 1 : 0);
    if (throttleKeys) this.throttle = clamp(this.throttle + throttleKeys * dt * COMMAND.throttleRate, 0, 1);
    const want = top * this.throttle,
      accel = Math.max(unit.accel || 10, top * 0.15);
    F.speed += clamp(want - F.speed, -accel * dt, accel * dt);
    F.yawRate += (-turn * (unit.turnRate || 0.2) - F.yawRate) * Math.min(1, dt * 2);
    F.heading = wrapAngle(F.heading + F.yawRate * dt);
    F.bank += (clamp(F.yawRate * 1.5, -0.25, 0.25) - F.bank) * Math.min(1, dt * 2);
    F.throttle = this.throttle;
    unit.heading = F.heading;
    unit.x = clamp(unit.x + Math.cos(F.heading) * F.speed * dt, space.min.x, space.max.x);
    unit.y = clamp(unit.y + Math.sin(F.heading) * F.speed * dt, space.min.y, space.max.y);
    unit.speed = F.speed;
    unit.going = F.speed > 1;
    this.pickTarget(unit);
    orbit.target = this.target;
    unit.target = this.target && this.shooter.fire ? this.target : null;
    unit.syncObj();
  }

  // the enemy the ship points at: within the aim cone and range
  pickTarget(unit) {
    const space = this.battle.w,
      cosCone = Math.cos(COMMAND.aim.cone),
      fx = Math.cos(unit.heading),
      fy = Math.sin(unit.heading);
    let best = null,
      bestDot = cosCone;
    for (const other of space.units) {
      if (other.dead || !other.player || other.player.team === unit.player.team || other.player.id < 0 || other.hyper) continue;
      const dx = other.x - unit.x,
        dy = other.y - unit.y,
        distance = Math.hypot(dx, dy) || 1;
      if (distance > COMMAND.aim.range) continue;
      const dot = (dx * fx + dy * fy) / distance;
      if (dot > bestDot) {
        bestDot = dot;
        best = other;
      }
    }
    this.target = best;
  }

  // Each of the ship's guns: the aimed-at enemy while the trigger is held and the gun bears; else its own choice.
  hpTarget(unit, hardpoint) {
    if (unit !== this.ship) return undefined;
    const target = this.target;
    if (this.shooter.fire && target && !target.dead && this.battle.w.canBear(unit, hardpoint, target)) return target;
    return undefined;
  }

  // fighters only: a commanded ship is never one
  fighterStep() {}
  squadStep() {}

  // ---- down to low orbit and back ----

  canGoLow(ship) {
    const battle = this.battle,
      low = battle?.lowOrbit,
      plan = battle?.plan.find(entry => entry.player === ship.player);
    // (the side's own pacing of one ship down at a time is for the ships it sends; the player may join them)
    return !!(low && plan && low.bombards(plan, ship));
  }

  goLow() {
    const orbit = this.orbit;
    if (!this.canGoLow(this.ship)) {
      orbit.say('', 'This ship cannot bombard the surface');
      return;
    }
    orbit.phase = 'lowering';
    orbit.phaseTime = 0;
    orbit.whiteness = 1;
  }

  // (the screen is white) the ship leaves the space battle for low orbit, flown from the land battle's view
  lowered() {
    const orbit = this.orbit,
      ship = this.ship,
      battle = this.battle,
      plan = battle.plan.find(entry => entry.player === ship.player);
    orbit.closeOrbitView();
    // under the cloud deck: no upper-air darkening, stars or deck sheets over the view
    orbit.dark = 0;
    orbit.showSheets(false);
    orbit.craft = null;
    this.ship = null;
    this.target = null;
    const S = battle.lowOrbit.sendDown(plan, ship, this);
    if (!S) {
      orbit.toLand(null);
      return;
    }
    this.low = S;
    this.speedLow = COMMAND.low.speed * 0.4;
    this.aim.yaw = 0;
    this.aim.pitch = COMMAND.low.pitch;
    orbit.phase = 'low';
    orbit.phaseTime = 0;
    this.shooter.hud.style.visibility = 'hidden';
  }

  // Each frame in low orbit (keys: climb back up, leave the ship).
  lowFrame() {
    const S = this.low,
      orbit = this.orbit;
    const enter = this.pressed('SHOOTER_ENTER'),
      up = this.pressed('SHOOTER_JUMP');
    this.pressed('SHOOTER_CROUCH');
    if (!S || S.stage === 'gone') return;
    const gain = COMMAND.low.gain * (spaceCfg.sens || 1);
    this.aim.yaw = clamp(this.aim.yaw + orbit.mouseX * gain, -COMMAND.low.yaw, COMMAND.low.yaw);
    this.aim.pitch = clamp(this.aim.pitch + orbit.mouseY * gain * (spaceCfg.invert ? -1 : 1), COMMAND.low.pitchLow, COMMAND.low.pitchHigh);
    orbit.mouseX = orbit.mouseY = 0;
    if (enter) return this.leaveLow('Back in your flier: the ship returns to its fleet');
    if (up && S.stage === 'down') this.battle.lowOrbit.climb(S);
  }

  // LowOrbit steps the flown ship through these: its steering, and its guns at the aimed point
  lowSteer(S, dt, pace) {
    const keys = this.shooter.keys,
      L = COMMAND.low,
      turn = (held(keys, 'SCROLL_RIGHT') ? 1 : 0) - (held(keys, 'SCROLL_LEFT') ? 1 : 0),
      throttle = (held(keys, 'SCROLL_UP') ? 1 : 0) - (held(keys, 'SCROLL_DOWN') ? 1 : 0);
    if (throttle) this.speedLow = clamp(this.speedLow + throttle * L.speed * dt * 0.6, 0, L.speed);
    S.heading = wrapAngle(S.heading - turn * L.turn * dt);
    const top = (this.shooter.world.n - 1) * 20,
      v = this.speedLow * pace,
      pull = L.speed * 2 * dt;
    S.x += Math.cos(S.heading) * v * dt;
    S.y += Math.sin(S.heading) * v * dt;
    // kept over the battlefield: a ship that came down off its edge is drawn back over it
    S.x += clamp(clamp(S.x, 0, top) - S.x, -pull, pull);
    S.y += clamp(clamp(S.y, 0, top) - S.y, -pull, pull);
  }

  lowFire(S, low) {
    if (!this.shooter.fire || low.time < S.gunAt) return;
    const at = this.aimPoint();
    if (!at) return;
    S.gunAt = low.time + low.gunEvery(S);
    low.shoot(S, at.x, at.y);
  }

  // the ground under the middle of the screen
  aimPoint() {
    const game = this.shooter.game;
    return game.groundAt ? game.groundAt(innerWidth / 2, innerHeight / 2) : null;
  }

  // back in the space battle: the ship the climb put there is the player's again
  backInSpace(unit) {
    const orbit = this.orbit;
    this.low = null;
    if (!unit) return orbit.toLand(null);
    orbit.openOrbitView();
    orbit.whiteness = 1;
    this.take(unit);
  }

  // shot down over the battlefield: the player gets out in their flier
  lowLost(S) {
    this.leaveLow('Your ship is going down: back in your flier', S);
  }

  leaveLow(line, S = this.low) {
    const orbit = this.orbit;
    this.low = null;
    if (S && S.pilot === this) S.pilot = null;
    orbit.toLand(S ? { x: S.x - Math.cos(S.heading) * (S.halfLength || 200), y: S.y - Math.sin(S.heading) * (S.halfLength || 200), z: S.z - (S.below || 60) - 60, heading: S.heading } : null);
    orbit.say('', line);
  }

  // The land battle's camera while the player flies a low-orbit ship: behind and above the hull, looking where the
  // player aims. True when it placed the camera.
  landCamera(camera) {
    const S = this.low;
    if (!S || this.orbit.phase !== 'low') return false;
    const L = COMMAND.low,
      half = ((S.length || 400) / 2) * (S.scale / Math.max(1e-6, S.size)),
      yaw = S.heading + this.aim.yaw,
      pitch = this.aim.pitch,
      back = half * L.back,
      sky = this.shooter.sky;
    const x = S.x - Math.cos(yaw) * back,
      y = S.y - Math.sin(yaw) * back,
      z = Math.max(S.z + half * L.up, sky.ground(x, y) + 80);
    camera.position.set(x, y, z);
    _look.set(Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch));
    camera.up.set(0, 0, 1);
    camera.lookAt(x + _look.x, y + _look.y, z + _look.z);
    camera.updateMatrixWorld();
    const view = this.shooter.game.view,
      at = this.aimPoint() || S;
    view.x = at.x;
    view.y = at.y;
    // the land fog moves out with the view's distance: as far as the camera is from where it looks, and then some
    view.dist = Math.max(1300, Math.hypot(at.x - x, at.y - y, z - sky.ground(at.x, at.y)) * 1.5);
    return true;
  }

  // ---- HUD ----

  paintShip(g, width, height, scale) {
    const ship = this.ship,
      F = this.orbit.flight;
    this.panel(g, height, scale, this.orbit.nameOf(ship), F.speed, this.throttle, ship.health / Math.max(1, ship.maxHealth), ship.maxShield > 0 ? ship.shield / ship.maxShield : null);
    if (this.orbit.phaseTime > 8) return;
    const y = height - 150 * scale,
      size = Math.round(11 * scale),
      key = id => this.shooter.keyText(id);
    keyTip(g, 'W S', 'throttle', width / 2 - 300 * scale, y, { size });
    keyTip(g, 'A D', 'turn', width / 2 - 150 * scale, y, { size });
    keyTip(g, 'Fire', 'focus guns', width / 2 - 20 * scale, y, { size });
    if (this.canGoLow(ship)) keyTip(g, key('SHOOTER_CROUCH'), 'low orbit', width / 2 + 130 * scale, y, { size });
    keyTip(g, key('SHOOTER_ENTER'), 'leave', width / 2 + 270 * scale, y, { size });
  }

  paintOffer(g, width, height, scale) {
    const ship = this.offer;
    if (!ship || this.ship) return;
    keyTip(g, this.shooter.keyText('SHOOTER_ENTER'), `take command: ${this.orbit.nameOf(ship)}`, width / 2 - 120 * scale, height * 0.62, { size: Math.round(12 * scale) });
  }

  paintLow(g, width, height, scale) {
    const S = this.low;
    if (!S) return;
    this.orbit.paintReticle(g, width / 2, height / 2, scale);
    const name = this.shooter.nameOf?.(S.type) || S.type.name.replace(/_/g, ' ');
    this.panel(g, height, scale, name, this.speedLow, this.speedLow / COMMAND.low.speed, Math.max(0, S.hp) / S.max, null);
    const y = height - 150 * scale,
      size = Math.round(11 * scale),
      key = id => this.shooter.keyText(id);
    if (S.stage === 'descend') label(g, 'descending to low orbit', width / 2, height * 0.3, { size: Math.round(12 * scale), color: COL.own, align: 'center' });
    if (S.stage === 'ascend') label(g, 'climbing back to orbit', width / 2, height * 0.3, { size: Math.round(12 * scale), color: COL.own, align: 'center' });
    if (this.orbit.phaseTime > 10) return;
    keyTip(g, 'W S', 'speed', width / 2 - 300 * scale, y, { size });
    keyTip(g, 'A D', 'turn', width / 2 - 160 * scale, y, { size });
    keyTip(g, 'Fire', 'bombard', width / 2 - 30 * scale, y, { size });
    keyTip(g, key('SHOOTER_JUMP'), 'back to orbit', width / 2 + 110 * scale, y, { size });
    keyTip(g, key('SHOOTER_ENTER'), 'leave', width / 2 + 280 * scale, y, { size });
  }

  // bottom left: the ship, its speed and throttle, hull and shield
  panel(g, height, scale, name, speed, throttle, hull, shield) {
    const x = 28 * scale,
      panelWidth = 300 * scale,
      panelHeight = 118 * scale,
      y = height - panelHeight - 28 * scale,
      left = x + 18 * scale;
    glass(g, x, y, panelWidth, panelHeight, 'left');
    label(g, name, left, y + 22 * scale, { size: Math.round(12 * scale), color: COL.own });
    const speedWidth = bigNum(g, Math.round(speed), left, y + 62 * scale, { size: Math.round(34 * scale) });
    label(g, 'speed', left + speedWidth + 8 * scale, y + 62 * scale, { size: Math.round(10 * scale) });
    label(g, 'throttle', left + 140 * scale, y + 38 * scale, { size: Math.round(9 * scale) });
    meter(g, left + 140 * scale, y + 43 * scale, 120 * scale, 3 * scale, throttle, COL.text);
    label(g, 'hull', left, y + 88 * scale, { size: Math.round(9 * scale) });
    meter(g, left, y + 93 * scale, 260 * scale, 5 * scale, hull, hull < 0.3 ? COL.hullLow : COL.hull, 10);
    if (shield !== null) {
      label(g, 'shield', left, y + 108 * scale, { size: Math.round(9 * scale), color: COL.shield });
      meter(g, left + 54 * scale, y + 104 * scale, 206 * scale, 3 * scale, shield, COL.shield);
    }
  }

  dispose() {
    if (this.ship && this.ship.pilot === this) this.ship.pilot = undefined;
    if (this.low && this.low.pilot === this) this.low.pilot = null;
    this.ship = this.low = null;
  }
}
