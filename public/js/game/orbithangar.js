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

// landing back on a pad, as in the space Battlefront: inside the hangar at no more than `speed` of the craft's top
// speed, a glide of `glide` seconds to over the pad (turning to face the mouth) and `settle` seconds down onto it
export const LAND = { speed: 0.55, glide: 1.8, settle: 1.2 };

const _at = { x: 0, y: 0, z: 0 },
  _ahead = { x: 0, y: 0, z: 0 };

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export class OrbitHangar {
  constructor(orbit) {
    this.orbit = orbit;
    this.foot = null;
    this.lift = null;
    this.landing = null;
    this.was = new Set();
  }

  get shooter() {
    return this.orbit.shooter;
  }

  // the side's station hangar with a craft ready on a pad, and the side's plan in the space battle
  // (with `ready` false: whether or not a craft is ready)
  hangarOf(side, ready = true) {
    const battle = this.orbit.battle,
      plan = battle?.plan.find(entry => entry.S.side === side),
      H = plan?.player && battle.director?.hangarOf?.(plan.player.team);
    if (!H || H.gone || (ready && !H.slots.some((slot, i) => H.ready(i)))) return null;
    return { H, plan };
  }

  // on foot just inside the hangar's back door, facing its mouth. False when the side has no hangar up there.
  start(side) {
    const found = this.hangarOf(side),
      orbit = this.orbit;
    if (!found || orbit.phase !== 'land') return false;
    const { H, plan } = found;
    orbit.build();
    orbit.parked = null;
    orbit.openOrbitView();
    orbit.whiteness = 0;
    this.walkOn(H, plan, null);
    orbit.say('Hangar', `Walk to any fighter or bomber and press ${this.shooter.keyText('SHOOTER_ENTER')}, or out of the back door to the drop ships`);
    return true;
  }

  // on foot in hangar H at `at` (hangar-local x, y, yaw), else by its back door
  walkOn(H, plan, at) {
    const tall = H.F * FOOT.tall;
    this.end();
    this.orbit.phase = 'hangar';
    this.orbit.phaseTime = 0;
    H.group.visible = true;
    this.foot = { H, plan, x: at ? at.x : H.door.x + tall * 3, y: at ? at.y : 0, yaw: at ? at.yaw : 0, pitch: 0.18, face: at ? at.yaw : 0, tall, near: -1, boom: 1, walker: new Walker(H.group, crewOf(plan.player.factionName), tall, plan.player.color) };
    this.was.clear();
    // the key that landed may still be down
    if (held(this.shooter.keys, 'SHOOTER_ENTER')) this.was.add('SHOOTER_ENTER');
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
    // the back door leads to the drop ships (a craft in reach comes first)
    F.door = near < 0 && Math.hypot(H.door.x - F.x, H.door.y - F.y) < H.F * FOOT.reach * 1.5;
    if (!this.pressed('SHOOTER_ENTER')) return;
    if (near >= 0) this.board(near);
    else if (F.door) this.toDropShip();
  }

  // Out of the back door to the drop ships: the land battle's deploy screen comes back with the drop ship start
  // picked, for a class and a landing zone, and the ride down goes as from the start.
  toDropShip() {
    const orbit = this.orbit,
      shooter = this.shooter;
    this.end();
    orbit.closeOrbitView();
    orbit.phase = 'land';
    orbit.phaseTime = 0;
    orbit.whiteness = 1;
    shooter.startIn = 'shuttle';
    shooter.hud.style.visibility = '';
    if (document.pointerLockElement) document.exitPointerLock?.();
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
    const L = this.lift || this.landing,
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

  // the craft is gone (shot down, or the player left space) before it was clear or down: free the pad
  drop() {
    for (const L of [this.lift, this.landing]) if (L?.slot.busy === 'player') L.slot.busy = null;
    this.lift = null;
    this.landing = null;
    this.end();
  }

  // ---- landing back on a pad ----

  // The pad the player's fighter may land on now: slow enough inside their side's hangar, an empty pad nearest it,
  // else the nearest craft waiting on one (sent back to the stores). Null when not.
  landPad(craft) {
    const orbit = this.orbit;
    if (!craft || craft.dead || orbit.command.ship || orbit.parked || this.lift || this.landing) return null;
    const found = this.hangarOf(this.shooter.me, false);
    if (!found) return null;
    const { H } = found;
    if (!H.inside(craft.x, craft.y, craft.z, -H.F * 0.2) || orbit.flight.speed > orbit.topSpeed() * LAND.speed) return null;
    const at = H.toLocal(craft.x, craft.y, craft.z, {});
    let best = -1,
      bestScore = Infinity;
    H.slots.forEach((slot, i) => {
      if (slot.loading || slot.busy) return;
      const score = (slot.x - at.x) ** 2 + (slot.y - at.y) ** 2 + (slot.type ? 1e12 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return best >= 0 ? { ...found, i: best } : null;
  }

  // In orbit, each frame before the warship offer: a landing under way, or one asked for. True while landing (the
  // enter key is then not the warship's).
  landFrame() {
    if (this.landing) return true;
    const orbit = this.orbit,
      pad = this.landPad(orbit.craft);
    if (!pad || !orbit.command.pressed('SHOOTER_ENTER')) return false;
    const { H, plan, i } = pad,
      slot = H.slots[i],
      craft = orbit.craft,
      at = H.toLocal(craft.x, craft.y, craft.z, {});
    if (slot.type) H.clear(i);
    slot.busy = 'player';
    this.landing = { H, plan, i, slot, t: 0, fx: at.x, fy: at.y, fz: at.z, heading: orbit.flight.heading, pitch: orbit.flight.pitch, x: at.x, y: at.y, z: at.z, rest: H.F * 0.35 };
    orbit.say('Landing', '');
    return true;
  }

  // the glide to over the pad and down onto it, stepped by the space battle through OrbitFlight.fighterStep
  landStep(unit, dt) {
    const L = this.landing,
      H = L.H,
      slot = L.slot,
      orbit = this.orbit,
      ease = k => k * k * (3 - 2 * k),
      overZ = L.rest + H.F * 0.8;
    L.t += dt;
    let turn;
    if (L.t < LAND.glide) {
      const k = ease(L.t / LAND.glide);
      L.x = L.fx + (slot.x - L.fx) * k;
      L.y = L.fy + (slot.y - L.fy) * k;
      L.z = L.fz + (overZ - L.fz) * k;
      turn = k;
    } else {
      const k = ease(Math.min(1, (L.t - LAND.glide) / LAND.settle));
      L.x = slot.x;
      L.y = slot.y;
      L.z = overZ + (L.rest - overZ) * k;
      turn = 1;
    }
    const at = H.toWorld(L.x, L.y, L.z, _at),
      heading = L.heading + Math.atan2(Math.sin(H.yaw - L.heading), Math.cos(H.yaw - L.heading)) * turn,
      flight = orbit.flight;
    unit.x = at.x;
    unit.y = at.y;
    unit.z = at.z;
    unit.heading = flight.heading = heading;
    unit.pitch = flight.pitch = L.pitch * (1 - turn);
    unit.roll = flight.bank = 0;
    unit.speed = flight.speed = 0;
    flight.yawRate = flight.pitchRate = 0;
    orbit.stick.x = orbit.stick.y = 0;
    orbit.mouseX = orbit.mouseY = 0;
    unit.syncObj();
    if (L.t >= LAND.glide + LAND.settle) this.landed();
  }

  // down: the craft goes back on its pad (ready for anyone) and the player steps out beside it
  landed() {
    const L = this.landing,
      orbit = this.orbit,
      type = orbit.craft?.type;
    this.landing = null;
    orbit.removeCraft();
    L.slot.busy = null;
    if (type) L.H.stock(L.i, type);
    this.walkOn(L.H, L.plan, { x: L.slot.x - L.H.F * 0.6, y: L.slot.y + L.H.F * 0.15, yaw: 0 });
    orbit.say('Landed', 'Pick any craft to fly again');
  }

  // the orbit HUD's landing tip near the player's own hangar
  paintDock(g, width, height, scale) {
    const orbit = this.orbit,
      craft = orbit.craft;
    if (!craft || orbit.command.ship || this.lift) return;
    const size = Math.round(13 * scale),
      y = height * 0.68;
    if (this.landing) return label(g, 'Landing', width / 2, y, { size, color: COL.text, align: 'center' });
    const found = this.hangarOf(this.shooter.me, false);
    if (!found || !found.H.inside(craft.x, craft.y, craft.z, found.H.F * 2)) return;
    if (this.landPad(craft)) keyTip(g, this.shooter.keyText('SHOOTER_ENTER'), 'land on a pad', width / 2 - 60 * scale, y, { size });
    else label(g, orbit.parked ? 'Your flier waits below' : 'Slow down to land', width / 2, y, { size, color: COL.text, align: 'center' });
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
    if (F.door) keyTip(g, key('SHOOTER_ENTER'), 'drop ship to the surface', width / 2 - 110 * scale, height * 0.62, { size: Math.round(12 * scale) });
    const y = height - 34 * scale;
    keyTip(g, 'W A S D', 'walk', width / 2 - 200 * scale, y, { size });
    keyTip(g, key('SHOOTER_SPRINT'), 'run', width / 2 - 40 * scale, y, { size });
    keyTip(g, key('SHOOTER_ENTER'), 'board a craft', width / 2 + 90 * scale, y, { size });
    label(g, 'Hangar', 40 * scale, 40 * scale, { size: Math.round(10 * scale), color: COL.dim, spacing: 0.3 });
  }
}

