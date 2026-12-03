import { held } from './keybinds.js';
import { Walker, crewOf } from './hangar.js';
import { FOOT, spaceCfg } from './spaceshooter.js';
import { COL, label, keyTip } from './battlehud.js';

// A start in the side's station hangar (the space battle's own, see spacefleet.js): the player walks its deck in
// third person, picks any ready fighter or bomber on a pad, and lifts off out of the hangar's mouth into the
// space battle. Sizes are shares of the hangar's craft size (H.F), as in the space Battlefront's hangar.
//  - look: radians per mouse pixel; lift: seconds to rise off the pad, hover: how high (shares of H.F), accel and
//    top: speed out of the mouth (shares of the craft's top speed), clear: how far past the mouth before the
//    player has the stick; fov: the walking camera's field
//  - back, up, ahead: the lift-off camera (shares of the craft's size)
export const WALK = { look: 0.0032, lift: 1.6, hover: 0.8, accel: 0.7, top: 0.85, clear: 3, fov: 70, back: 3.5, up: 1.4, ahead: 6 };

const _at = { x: 0, y: 0, z: 0 },
  _ahead = { x: 0, y: 0, z: 0 };

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export class OrbitHangar {
  constructor(orbit) {
    this.orbit = orbit;
    this.foot = null;
    this.lift = null;
    this.was = new Set();
  }

  get shooter() {
    return this.orbit.shooter;
  }

  // the side's station hangar with a craft ready on a pad, and the side's plan in the space battle
  hangarOf(side) {
    const battle = this.orbit.battle,
      plan = battle?.plan.find(entry => entry.S.side === side),
      H = plan?.player && battle.director?.hangarOf?.(plan.player.team);
    if (!H || H.gone || !H.slots.some((slot, i) => H.ready(i))) return null;
    return { H, plan };
  }

  // on foot just inside the hangar's back door, facing its mouth. False when the side has no hangar up there.
  start(side) {
    const found = this.hangarOf(side),
      orbit = this.orbit;
    if (!found || orbit.phase !== 'land') return false;
    const { H, plan } = found,
      tall = H.F * FOOT.tall;
    orbit.build();
    orbit.parked = null;
    orbit.openOrbitView();
    orbit.phase = 'hangar';
    orbit.whiteness = 0;
    H.group.visible = true;
    this.foot = { H, plan, x: H.door.x + tall * 3, y: 0, yaw: 0, pitch: 0.18, face: 0, tall, near: -1, boom: 1, walker: new Walker(H.group, crewOf(plan.player.factionName), tall, plan.player.color) };
    this.was.clear();
    orbit.say('Hangar', `Walk to any fighter or bomber and press ${this.shooter.keyText('SHOOTER_ENTER')}`);
    return true;
  }

  end() {
    this.foot?.walker.dispose();
    this.foot = null;
  }

  pressed(id) {
    const now = held(this.shooter.keys, id),
      before = this.was.has(id);
    if (now) this.was.add(id);
    else this.was.delete(id);
    return now && !before;
  }

  // walking: the mouse turns, the move keys walk (sprint runs), round the parked craft and inside the walls
  frame(real) {
    const F = this.foot,
      orbit = this.orbit;
    if (!F) return;
    const H = F.H;
    if (H.gone) {
      this.end();
      orbit.closeOrbitView();
      orbit.phase = 'land';
      this.shooter.hud.style.visibility = '';
      return;
    }
    const sens = spaceCfg.sens || 1;
    F.yaw -= orbit.mouseX * WALK.look * sens;
    F.pitch = clamp(F.pitch + orbit.mouseY * WALK.look * 0.9 * sens * (spaceCfg.invert ? -1 : 1), -0.7, 1);
    orbit.mouseX = orbit.mouseY = 0;
    const keys = this.shooter.keys,
      forward = (held(keys, 'SCROLL_UP') ? 1 : 0) - (held(keys, 'SCROLL_DOWN') ? 1 : 0),
      strafe = (held(keys, 'SCROLL_RIGHT') ? 1 : 0) - (held(keys, 'SCROLL_LEFT') ? 1 : 0),
      run = held(keys, 'SHOOTER_SPRINT'),
      length = Math.hypot(forward, strafe),
      moving = length > 0.05 && !this.shooter.game.paused;
    if (moving) {
      const step = F.tall * (run ? FOOT.run : FOOT.walk) * real,
        cos = Math.cos(F.yaw),
        sin = Math.sin(F.yaw),
        mx = (cos * forward + sin * strafe) / Math.max(1, length),
        my = (sin * forward - cos * strafe) / Math.max(1, length);
      let x = clamp(F.x + mx * step, -H.D / 2 + F.tall * 0.6, H.D / 2 - F.tall * 1.5),
        y = clamp(F.y + my * step, -H.W / 2 + F.tall * 0.6, H.W / 2 - F.tall * 0.6);
      for (const slot of H.slots) {
        if (!slot.holder) continue;
        const dx = x - slot.x,
          dy = y - slot.y,
          d = Math.hypot(dx, dy),
          r = H.F * 0.42;
        if (d < r && d > 1e-3) {
          x = slot.x + (dx / d) * r;
          y = slot.y + (dy / d) * r;
        }
      }
      F.x = x;
      F.y = y;
      const want = Math.atan2(my, mx);
      F.face += Math.atan2(Math.sin(want - F.face), Math.cos(want - F.face)) * Math.min(1, real * 10);
    }
    F.walker.set(F.x, F.y, 0, F.face);
    F.walker.play(moving ? 'MOVE' : 'IDLE');
    F.walker.step(real, moving ? (run ? 1.25 : 0.75) : 1);
    let near = -1,
      best = (H.F * FOOT.reach) ** 2;
    H.slots.forEach((slot, i) => {
      if (!H.ready(i)) return;
      const d = (slot.x - F.x) ** 2 + (slot.y - F.y) ** 2;
      if (d < best) {
        best = d;
        near = i;
      }
    });
    F.near = near;
    if (this.pressed('SHOOTER_ENTER') && near >= 0) this.board(near);
  }

  // over the shoulder, kept inside the hangar's walls (its mouth is open)
  camera() {
    const F = this.foot,
      camera = this.orbit.camera;
    if (!F) return false;
    const H = F.H,
      P = F.tall,
      cos = Math.cos(F.yaw),
      sin = Math.sin(F.yaw),
      cp = Math.cos(F.pitch),
      sp = Math.sin(F.pitch),
      head = [F.x, F.y, P * 0.92],
      side = P * FOOT.side,
      back = P * FOOT.back,
      arm = [-cos * cp * back + sin * side, -sin * cp * back - cos * side, sp * back + P * FOOT.lift * 0.3],
      pad = P * FOOT.pad,
      low = [-H.D / 2 + pad, -H.W / 2 + pad, pad],
      high = [H.D / 2 + H.F * 3, H.W / 2 - pad, H.H - pad];
    let t = 1;
    for (let k = 0; k < 3; k++) {
      if (arm[k] > 1e-6) t = Math.min(t, (high[k] - head[k]) / arm[k]);
      else if (arm[k] < -1e-6) t = Math.min(t, (low[k] - head[k]) / arm[k]);
    }
    t = clamp(t, 0.12, 1);
    F.boom = t < F.boom ? t : F.boom + (t - F.boom) * 0.15;
    const k = clamp(F.boom, 0.12, 1),
      eye = H.toWorld(head[0] + arm[0] * k, head[1] + arm[1] * k, head[2] + arm[2] * k, _at),
      look = H.toWorld(head[0] + cos * cp * P * 8 + sin * side, head[1] + sin * cp * P * 8 - cos * side, head[2] - sp * P * 8, _ahead);
    camera.position.set(eye.x, eye.y, eye.z);
    camera.up.set(0, 0, 1);
    camera.lookAt(look.x, look.y, look.z);
    if (camera.fov !== WALK.fov) {
      camera.fov = WALK.fov;
      camera.updateProjectionMatrix();
    }
    this.orbit.matchBackCamera();
    return true;
  }

  // into the craft on pad i: it is the player's fighter from here, lifting off and out of the mouth
  board(i) {
    const F = this.foot,
      orbit = this.orbit,
      H = F.H,
      slot = H.slots[i];
    if (!H.ready(i)) return;
    const at = H.padWorld(i, {}),
      type = slot.type,
      rest = slot.rest || H.F * 0.2;
    orbit.spawnCraft(F.plan, at.x, at.y, H.yaw, at.z, type);
    const craft = orbit.craft;
    if (!craft) return;
    H.handoff(i, [craft]);
    // the pad stays the player's until they are out, so the hangar does not restock it under them
    slot.busy = 'player';
    // the key that boarded is still down: it must not also take command of a warship next frame
    orbit.command.was.add('SHOOTER_ENTER');
    this.end();
    const flight = orbit.flight;
    flight.heading = H.yaw;
    flight.pitch = 0;
    flight.bank = flight.yawRate = flight.pitchRate = 0;
    flight.speed = 0;
    orbit.stick.x = orbit.stick.y = 0;
    orbit.launchOut = 0;
    orbit.cameraAt = null;
    orbit.phase = 'orbit';
    orbit.phaseTime = 0;
    this.lift = { H, slot, t: 0, x: slot.x, y: slot.y, z: rest, z0: rest, v: 0 };
    orbit.say('Lifting off', orbit.nameOf(craft));
  }

  // the craft's lift-off, stepped by the space battle through OrbitFlight.fighterStep: up off the pad, then out
  // through the mouth, before the stick is the player's
  liftStep(unit, dt) {
    const L = this.lift,
      H = L.H,
      F = H.F,
      orbit = this.orbit,
      top = orbit.topSpeed(),
      hover = L.z0 + F * WALK.hover;
    L.t += dt;
    if (L.t < WALK.lift) {
      const k = L.t / WALK.lift;
      L.z = L.z0 + (hover - L.z0) * k * k * (3 - 2 * k);
    } else {
      L.v = Math.min(top * WALK.top, L.v + top * WALK.accel * dt);
      L.x += L.v * dt;
      L.z += (Math.max(hover, H.H * 0.45) - L.z) * Math.min(1, dt * 1.2);
    }
    if (H.gone) L.x = H.D / 2 + F * WALK.clear + 1;
    const at = H.toWorld(L.x, L.y, L.z, _at),
      flight = orbit.flight;
    unit.x = at.x;
    unit.y = at.y;
    unit.z = at.z;
    unit.heading = H.yaw;
    unit.pitch = unit.roll = 0;
    unit.speed = L.v;
    unit.syncObj();
    flight.heading = H.yaw;
    flight.pitch = 0;
    flight.speed = L.v;
    orbit.mouseX = orbit.mouseY = 0;
    if (L.x > H.D / 2 + F * WALK.clear) {
      this.lift = null;
      if (L.slot.busy === 'player') L.slot.busy = null;
      flight.throttle = clamp(L.v / Math.max(1, top), 0.35, 1);
      orbit.say('Clear of the hangar', 'You have control');
    }
  }

  // during the lift-off: behind and above the craft as the chase camera would be, but kept inside the hangar's
  // walls and roof (the chase camera eases on from here once the craft is out)
  liftCamera() {
    const L = this.lift,
      orbit = this.orbit,
      craft = orbit.craft,
      camera = orbit.camera;
    if (!L || !craft) return false;
    const H = L.H,
      size = Math.max(4, (craft.model?.radius || 6) * (craft.scale || 1)),
      pad = H.F * 0.3,
      x = clamp(L.x - size * WALK.back, -H.D / 2 + pad, H.D / 2 + H.F * 3),
      y = clamp(L.y, -H.W / 2 + pad, H.W / 2 - pad),
      z = clamp(L.z + size * WALK.up, pad, H.H - pad),
      eye = H.toWorld(x, y, z, _at),
      look = H.toWorld(L.x + size * WALK.ahead, L.y, L.z + size * 0.3, _ahead);
    camera.position.set(eye.x, eye.y, eye.z);
    camera.up.set(0, 0, 1);
    camera.lookAt(look.x, look.y, look.z);
    if (camera.fov !== WALK.fov) {
      camera.fov = WALK.fov;
      camera.updateProjectionMatrix();
    }
    orbit.cameraAt = camera.position.clone();
    orbit.matchBackCamera();
    return true;
  }

  // the craft is gone (shot down, or the player left space) before it was clear: free the pad
  drop() {
    if (this.lift?.slot.busy === 'player') this.lift.slot.busy = null;
    this.lift = null;
    this.end();
  }

  paint(g, width, height, scale) {
    const F = this.foot;
    if (!F) return;
    const key = id => this.shooter.keyText(id),
      size = Math.round(11 * scale);
    if (F.near >= 0) {
      const type = F.H.slots[F.near].type;
      keyTip(g, key('SHOOTER_ENTER'), `board: ${this.shooter.nameOf?.(type) || type.name.replace(/_/g, ' ')}`, width / 2 - 90 * scale, height * 0.62, { size: Math.round(12 * scale) });
    }
    const y = height - 34 * scale;
    keyTip(g, 'W A S D', 'walk', width / 2 - 200 * scale, y, { size });
    keyTip(g, key('SHOOTER_SPRINT'), 'run', width / 2 - 40 * scale, y, { size });
    keyTip(g, key('SHOOTER_ENTER'), 'board a craft', width / 2 + 90 * scale, y, { size });
    label(g, 'Hangar', 40 * scale, 40 * scale, { size: Math.round(10 * scale), color: COL.dim, spacing: 0.3 });
  }
}

