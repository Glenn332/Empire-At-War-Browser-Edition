import * as THREE from 'three';
import { db } from '../gamedata.js';
import { heightAt } from './terrain.js';
import { held } from './keybinds.js';
import { lighting } from '../model.js';
import { LaserBatch } from './laser.js';
import { fireSound } from './weaponswap.js';
import { COL, label, bigNum, glass, meter, keyTip } from './battlehud.js';
import { ShipCommand, COMMAND } from './orbitcommand.js';
import { OrbitHangar } from './orbithangar.js';
import { spaceCfg } from './spaceshooter.js';

// Orbital Battlefront (a prototype, single player): a Battlefront flier can climb out of the land battle, through a
// cloud deck, into the space battle that is fought overhead (the sky battle), and dive back down again.
//  - Upper air: above the flier's usual ceiling the climb goes on, the sky darkens, and a cloud deck lies over the
//    whole battlefield.
//  - The cloud deck hides the change of scale: while the screen is white the flier is parked in the land battle, a
//    fighter of its side is put into the space battle under the player's control, and the view switches from the
//    land battle to the space battle drawn at its own scale (not spread out over the battlefield as seen from the
//    ground), with the planet below.
//  - Diving below the space battle (towards the planet) burns through the atmosphere and comes out of the cloud deck
//    over the land battle, at the matching place, where the flier takes over again.
// Distances on land are world units (a soldier is about 14 tall); in orbit they are the space battle's own units.
export const ORBIT = {
  // the cloud deck's height over the ground at the battlefield's middle, and how far above it a climb may go
  deck: 1150,
  over: 220,
  // a climb above the flier's usual ceiling goes this much faster (about four seconds from the ceiling to the deck
  // at full climb in a speeder; the stars come out on the way)
  climb: 1.2,
  // cloud sheets round the deck (heights relative to it), their size in map widths, and their texture's repeats
  sheets: [-170, -90, -20, 40],
  sheetSize: 3,
  sheetRepeat: 6,
  // the screen turns white this far below the deck; held white this long while the battles swap, then clears in
  // `fadeIn` seconds
  white: 170,
  hold: 0.35,
  fadeIn: 0.9,
  // in orbit: a craft from below comes out at this height, climbing; it starts burning in at `burnZ` and goes down
  // at `downZ`; it may climb to `topZ`
  entryZ: -650,
  burnZ: -800,
  downZ: -1150,
  topZ: 1600,
  // the planet: its radius, the height of its top, its colours (land, sea, cloud) and the glow of the land battle
  planet: { radius: 120000, top: -3200, glow: 2600 },
  stars: 2600,
  // the player's craft: turn rates (radians/s at full stick), speed range (shares of its top speed), boost, and the
  // chase camera (shares of the craft's size: behind, above, looking ahead)
  turn: { yaw: 1.5, pitch: 1.7, response: 5, bank: 0.7, pitchLimit: 1.35 },
  speed: { low: 0.25, cruise: 0.7, boost: 1.6, accel: 1.4 },
  camera: { back: 9, up: 2.4, ahead: 30, follow: 9, near: 0.5, far: 60000, fov: 72 },
  // mouse: radians of stick per pixel, and how fast the stick returns to the middle
  mouse: { gain: 0.012, centre: 3.5 },
  // boost: the share of the meter used per second, and filled again per second
  boost: { drain: 0.3, fill: 0.12 },
  // guns: fire rate multiplier for the player's lasers (damage per shot divided by it), and the aim help cone
  rapid: 3,
  // bolts drawn this much longer and wider than in the space game, where they are seen from much further away
  bolt: { length: 1.8, width: 2.4 },
  assist: 0.07,
  // hits and explosions in orbit: flash sizes (space units) and how long they last
  flash: { hit: 14, explosion: 60, big: 160, life: 0.45, pool: 96 },
  // a start from a hangar: the fighter comes out of its ship's flank (from this share of the ship's radius out from
  // its middle, on the side facing the battle) and flies straight out for `out` seconds, fast enough to clear the
  // hull, before the player has the stick
  hangar: { side: 0.2, clear: 1.3, out: 1.6 },
  // riding a drop ship down: the window view (from the ship's side, this share of its radius out), how far the
  // look may turn from the window (radians), the mouse's radians per pixel, and the view's field
  ride: { side: 0.9, yaw: 1.3, pitch: 0.7, gain: 0.003, fov: 62, look: -0.3 }
};

// the orbit HUD: how long a note shows, and the key tips after reaching orbit (seconds as ms / s)
const HUD = { noteTime: 3200, keysFor: 8 };

// the light in orbit, blended into the land battle's own (so its sun keeps some of its colour)
const SPACE_AMBIENT = new THREE.Color(0.3, 0.32, 0.4),
  SPACE_SUN = new THREE.Color(1.15, 1.1, 1.02);

const _forward = new THREE.Vector3(),
  _position = new THREE.Vector3(),
  _muzzle = new THREE.Vector3(),
  _look = new THREE.Vector3(),
  _inverse = new THREE.Matrix4();

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// a target point for a shot fired at nothing (the space game's projectiles fly to a unit or a point)
const pointTarget = (x, y, z) => ({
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
  type: { name: '', categories: () => null, num: (key, fallback) => fallback }
});

const isMissile = proj => /MISSILE|TORPEDO|ROCKET|BOMB/i.test(proj.str('Projectile_Category') + ' ' + proj.name);

// The Orbital Battlefront tweak (it turns on the land and space Battlefront tweaks with it), or ?orbital in the
// address. Off, the land Battlefront keeps its small air battle overhead.
export const orbitalWanted = () => new URLSearchParams(location.search).has('orbital') || !!globalThis.orbitalMode;

export class OrbitFlight {
  constructor(shooter) {
    this.shooter = shooter;
    // land: the land battle is drawn; rising: white, swapping up; orbit: the space battle is drawn; falling: white,
    // swapping down
    this.phase = 'land';
    this.drawing = false;
    // a climb arms the deck only after the flier has been below it (so coming down does not send it straight back)
    this.armed = true;
    this.parked = null;
    this.craft = null;
    this.squad = null;
    this.phaseTime = 0;
    this.stick = { x: 0, y: 0 };
    this.mouseX = 0;
    this.mouseY = 0;
    this.flight = { heading: 0, pitch: 0, bank: 0, yawRate: 0, pitchRate: 0, throttle: ORBIT.speed.cruise, speed: 0, boost: 1, boosting: false };
    // hints said this battle (each once)
    this.hinted = new Set();
    this.guns = [];
    this.target = null;
    this.whiteness = 0;
    this.burn = 0;
    this.sheets = null;
    this.built = false;
    // flying a warship, in space and down in low orbit (see orbitcommand.js)
    this.command = new ShipCommand(this);
    this.walk = new OrbitHangar(this);
    this.overlays();
    this.listen();
  }

  // the keys fly the craft or ship (held keys only) while the orbit view is up or a low-orbit ship is flown
  get ownsKeys() {
    return this.drawing || this.phase === 'lowering' || this.phase === 'low';
  }

  // the player is up here with nothing of theirs on the battlefield (a start in space): the land battle's
  // deploy screen and controls wait (see ShooterGame.frameCore)
  get holdsPlayer() {
    return this.phase !== 'land' && this.phase !== 'window' && !this.parked;
  }

  // the land battle's camera while a low-orbit ship is flown (see ShooterGame.frameCore)
  landCamera(camera) {
    return this.command.landCamera(camera);
  }

  get world() {
    return this.shooter.world;
  }

  get game() {
    return this.shooter.game;
  }

  // the space battle overhead, when it is up and this screen runs it alone
  get battle() {
    const battle = this.shooter.sky?.space;
    return battle && battle.ready && !battle.failed && !battle.net ? battle : null;
  }

  get available() {
    return orbitalWanted() && this.shooter.sky?.on !== false && !!this.battle;
  }

  // ---- land side ----

  // the cloud deck's height (absolute, world units)
  deckHeight() {
    const sky = this.shooter.sky,
      centre = sky?.center;
    const ground = centre ? sky.ground(centre.x, centre.y) : 0;
    return ground + ORBIT.deck;
  }

  // the flier's ceiling while the climb to orbit is open (absolute height), else null for its usual one
  ceiling() {
    return this.available ? this.deckHeight() + ORBIT.over : null;
  }

  // how much steeper a climb at height z goes (above the usual ceiling, towards the deck)
  climbFactor(z, usualCeiling) {
    return this.available && z > usualCeiling ? ORBIT.climb : 1;
  }

  // the player's flier, when they fly one
  flier() {
    const shooter = this.shooter,
      ride = shooter.rideQ,
      lead = ride && ride.members ? ride.members[0] : null;
    return lead && !lead.dead && lead.pilot === shooter.A ? lead : null;
  }

  frame(real) {
    this.phaseTime += real;
    if (this.phase === 'land') this.landFrame(real);
    else if (this.phase === 'rising') this.risingFrame();
    else if (this.phase === 'orbit') this.orbitFrame(real);
    else if (this.phase === 'falling') this.fallingFrame();
    else if (this.phase === 'ride') this.rideFrame(real);
    else if (this.phase === 'window') this.windowFrame(real);
    else if (this.phase === 'hangar') this.walk.frame(real);
    else if (this.phase === 'lowering') {
      if (this.phaseTime >= ORBIT.hold) this.command.lowered();
    } else if (this.phase === 'low') {
      this.whiteness = Math.max(0, this.whiteness - real / ORBIT.fadeIn);
      this.command.lowFrame();
    }
    this.paintOverlays();
  }

  landFrame(real) {
    if (this.rideDrop()) return this.startRide();
    const unit = this.available ? this.flier() : null;
    if (!unit) {
      this.whiteness = Math.max(0, this.whiteness - real / ORBIT.fadeIn);
      this.dark = 0;
      this.showSheets(false);
      return;
    }
    const deck = this.deckHeight(),
      ground = heightAt(this.world.terrain, unit.x, unit.y),
      usual = ground + 380,
      height = unit.z;
    this.showSheets(height > usual - 100, deck);
    this.dark = clamp((height - usual) / (deck - usual), 0, 1);
    if (height > usual + 20) this.hint('up', 'Climb through the clouds to reach orbit');
    const white = clamp((height - (deck - ORBIT.white)) / ORBIT.white, 0, 1);
    this.whiteness = Math.max(white, this.whiteness - real / ORBIT.fadeIn);
    if (height < deck - ORBIT.white) this.armed = true;
    if (this.armed && height >= deck) this.goUp(unit);
  }

  // Cloud sheets over the whole battlefield round the deck (drawn on land only).
  showSheets(on, deck) {
    if (!on) {
      if (this.sheets) this.sheets.visible = false;
      return;
    }
    if (!this.sheets) this.makeSheets();
    if (!this.sheets) return;
    const sky = this.shooter.sky;
    this.sheets.visible = true;
    this.sheets.position.set(sky.center.x, sky.center.y, deck);
  }

  makeSheets() {
    const scene = this.game.scene;
    if (!scene) return;
    const texture = new THREE.CanvasTexture(cloudCanvas(256, 1));
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(ORBIT.sheetRepeat, ORBIT.sheetRepeat);
    const size = (this.shooter.sky.mapSide || 4000) * ORBIT.sheetSize,
      group = new THREE.Group();
    ORBIT.sheets.forEach((offset, index) => {
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
      sheet.position.z = offset;
      sheet.rotation.z = index * 0.7;
      sheet.renderOrder = 10;
      group.add(sheet);
    });
    group.name = 'orbit cloud deck';
    scene.add(group);
    this.sheets = group;
  }

  // ---- going up ----

  goUp(unit) {
    const battle = this.battle,
      plan = battle.plan.find(entry => entry.S.side === unit.side);
    if (!plan || !plan.player) {
      // this side has no fleet overhead: the deck is as far as it goes
      this.armed = false;
      return;
    }
    this.build();
    this.phase = 'rising';
    this.phaseTime = 0;
    this.whiteness = 1;
    this.park(unit);
    const shooter = this.shooter,
      sky = shooter.sky;
    // where the flier is, in the space battle (the land battle lies under the space battle's middle)
    _inverse.copy(battle.landM).invert();
    _position.set(unit.x, unit.y, sky.ground(sky.center.x, sky.center.y) + ORBIT.deck).applyMatrix4(_inverse);
    const space = battle.w,
      heading = wrapAngle(unit.heading - battle.theta),
      x = clamp(_position.x, space.min.x + 200, space.max.x - 200),
      y = clamp(_position.y, space.min.y + 200, space.max.y - 200);
    this.spawnCraft(plan, x, y, heading);
    if (!this.craft) {
      this.unpark(unit, false);
      this.phase = 'land';
      this.armed = false;
      return;
    }
    this.flight.heading = heading;
    this.flight.pitch = 0.45;
    this.flight.bank = 0;
    this.flight.yawRate = this.flight.pitchRate = 0;
    this.flight.throttle = ORBIT.speed.cruise;
    this.flight.speed = this.topSpeed() * ORBIT.speed.cruise;
    this.mouseX = this.mouseY = 0;
    this.stick.x = this.stick.y = 0;
  }

  // the flier waits in the land battle, out of sight and out of reach, while its pilot is in orbit
  park(unit) {
    this.parked = unit;
    unit.limbo = true;
    unit.netHidden = true;
    if (unit.holder) unit.holder.visible = false;
  }

  // place: true to come out under the craft in orbit, a point { x, y, z, heading } over the battlefield, or
  // nothing to stay where it was
  unpark(unit, place) {
    unit.limbo = false;
    unit.netHidden = false;
    if (unit.holder) unit.holder.visible = true;
    this.parked = null;
    if (!place) return;
    const shooter = this.shooter,
      top = (this.world.n - 1) * 20;
    if (place === true) {
      const battle = this.battle || this.lastBattle,
        at = battle.toLand(this.craft.x, this.craft.y, 0, new THREE.Vector3());
      place = { x: at.x, y: at.y, z: this.deckHeight() - 40, heading: wrapAngle(this.flight.heading + battle.theta) };
    }
    unit.x = clamp(place.x, 80, top - 80);
    unit.y = clamp(place.y, 80, top - 80);
    unit.z = Math.max(place.z, heightAt(this.world.terrain, unit.x, unit.y) + 60);
    unit.heading = place.heading;
    shooter.yaw = unit.heading;
    shooter.pitch = -0.45;
    const air = shooter.A;
    air.yaw = unit.heading;
    air.pitch = -0.45;
    air.v = Math.max(air.v || 0, unit.speed || 0);
  }

  // A fighter of the flier's side, put into the space battle under the player's control.
  // (`craftType` picks the craft, as a hangar pad does; else the side's first squadron's)
  spawnCraft(plan, x, y, heading, z = ORBIT.entryZ, craftType = null) {
    const battle = this.battle,
      squadronType = plan.squads[0] || null,
      members = squadronType ? (squadronType.has('Squadron_Units') ? squadronType.list('Squadron_Units').map(name => db.type(name)).filter(Boolean) : [squadronType]) : [],
      type = craftType || members[0];
    this.craft = null;
    this.squad = null;
    if (!type) return;
    battle.isolated(() => {
      const squad = battle.w.spawn(type, plan.player, x, y, heading);
      const unit = squad && (squad.fighters ? squad.fighters[0] : squad);
      if (!unit) return;
      // enemy pilots chase it like any of the sky battle's squadrons; it flies itself
      if (squad.fighters) {
        squad.direct = { throttle: 1, turn: 0, firing: false, target: null };
        squad.skyPilot = { phase: 'pick', until: 0, alt: 0 };
        squad.pilot = { squadStep() {}, wing: lead => ({ x: lead.x, y: lead.y, z: lead.z }) };
        for (const other of squad.fighters.slice(1)) battle.w.removeUnit(other);
        squad.fighters.length = 1;
      }
      unit.z = z;
      unit.orbitPlayer = true;
      unit.pilot = this;
      this.craft = unit;
      this.squad = squad;
    });
    this.buildGuns();
  }

  topSpeed() {
    const unit = this.craft;
    return unit ? Math.max(60, unit.maxSpeed || 200) : 200;
  }

  risingFrame() {
    if (this.phaseTime < ORBIT.hold) return;
    this.enterOrbit();
  }

  enterOrbit() {
    this.openOrbitView();
    this.say('Orbit', 'Dive towards the planet to go back down');
  }

  // the space battle's scene leaves its place over the battlefield for the orbit view, at its own scale
  openOrbitView() {
    const battle = this.battle;
    this.build();
    this.phase = 'orbit';
    this.phaseTime = 0;
    this.drawing = true;
    this.lastBattle = battle;
    this.cameraAt = null;
    battle.outer.remove(battle.inner);
    battle.home = this.root;
    battle.orbitView = this;
    this.root.add(battle.inner);
    battle.showAll?.();
    battle.inner.updateMatrixWorld(true);
    this.shooter.hud.style.visibility = 'hidden';
  }

  // and back over the battlefield
  closeOrbitView() {
    const battle = this.lastBattle;
    if (battle && battle.orbitView === this) {
      battle.orbitView = null;
      battle.home = null;
      this.root.remove(battle.inner);
      battle.outer.add(battle.inner);
      battle.inner.updateMatrixWorld(true);
    }
    this.drawing = false;
    this.game.gpu && (this.game.gpu.domElement.style.visibility = '');
  }

  // back to the land battle in the player's flier (from low orbit): at `place`, else where it was parked
  toLand(place) {
    const unit = this.parked;
    this.closeOrbitView();
    if (unit) this.unpark(unit, place);
    else if (place) this.flyDown(place);
    this.phase = 'land';
    this.phaseTime = 0;
    this.armed = false;
    this.burn = 0;
    this.shooter.hud.style.visibility = '';
  }

  // ---- in orbit ----

  orbitFrame(real) {
    this.whiteness = Math.max(0, this.whiteness - real / ORBIT.fadeIn);
    const craft = this.craft;
    if (!craft) return;
    if (craft.dead) return this.command.ship === craft ? this.command.leaveInSpace(true) : this.shotDown();
    // landing back in the side's hangar (see orbithangar.js) takes the enter key before the warship offer
    if (this.walk.landFrame()) {
      this.burn = 0;
      return;
    }
    this.command.spaceFrame();
    if (this.command.ship) {
      this.burn = 0;
      return;
    }
    this.burn = clamp((ORBIT.burnZ - craft.z) / (ORBIT.burnZ - ORBIT.downZ), 0, 1);
    if (craft.z <= ORBIT.downZ) this.goDown();
  }

  // The space battle steps the player's craft through this (its pilot): the flight and the guns.
  fighterStep(unit, dt) {
    if (unit !== this.craft || this.phase !== 'orbit') return;
    // lifting off a hangar pad (see orbithangar.js)
    if (this.walk.lift) return this.walk.liftStep(unit, dt);
    if (this.walk.landing) return this.walk.landStep(unit, dt);
    const T = ORBIT.turn,
      F = this.flight,
      keys = this.shooter.keys;
    // straight out of the hangar first, then the stick is the player's
    if (this.launchOut > 0) {
      this.launchOut -= dt;
      this.mouseX = this.mouseY = 0;
      this.stick.x = this.stick.y = 0;
    }
    // the stick: the mouse (or a test's stick) and the turn keys
    const turnKeys = this.launchOut > 0 ? 0 : (held(keys, 'SCROLL_RIGHT') ? 1 : 0) - (held(keys, 'SCROLL_LEFT') ? 1 : 0);
    // the space Battlefront's own settings: mouse sensitivity and inverted pitch
    const gain = ORBIT.mouse.gain * (spaceCfg.sens || 1);
    this.stick.x = clamp(this.stick.x + this.mouseX * gain, -1, 1);
    this.stick.y = clamp(this.stick.y + this.mouseY * gain * (spaceCfg.invert ? -1 : 1), -1, 1);
    this.mouseX = this.mouseY = 0;
    const yawInput = clamp(this.stick.x + turnKeys, -1, 1),
      pitchInput = -this.stick.y;
    const response = Math.min(1, dt * T.response);
    F.yawRate += (-yawInput * T.yaw - F.yawRate) * response;
    F.pitchRate += (pitchInput * T.pitch - F.pitchRate) * response;
    const centre = Math.exp(-dt * ORBIT.mouse.centre);
    this.stick.x *= centre;
    this.stick.y *= centre;
    F.heading = wrapAngle(F.heading + F.yawRate * dt);
    F.pitch = clamp(F.pitch + F.pitchRate * dt, -T.pitchLimit, T.pitchLimit);
    F.bank += (clamp(F.yawRate * T.bank, -1.1, 1.1) - F.bank) * response;
    // throttle: W and S, boost on sprint
    const throttleKeys = (held(keys, 'SCROLL_UP') ? 1 : 0) - (held(keys, 'SCROLL_DOWN') ? 1 : 0),
      S = ORBIT.speed;
    if (throttleKeys) F.throttle = clamp(F.throttle + throttleKeys * dt * 0.8, S.low, 1);
    const boost = held(keys, 'SHOOTER_SPRINT') && F.boost > 0.02,
      top = this.topSpeed(),
      // (out of the hangar at the launch speed)
      want = this.launchOut > 0 ? F.speed : top * (boost ? S.boost : F.throttle);
    F.speed += clamp(want - F.speed, -top * S.accel * dt, top * S.accel * dt);
    F.boosting = boost;
    F.boost = clamp(F.boost + (boost ? -ORBIT.boost.drain : ORBIT.boost.fill) * dt, 0, 1);
    const cosPitch = Math.cos(F.pitch);
    _forward.set(Math.cos(F.heading) * cosPitch, Math.sin(F.heading) * cosPitch, Math.sin(F.pitch));
    const space = this.battle.w;
    unit.x = clamp(unit.x + _forward.x * F.speed * dt, space.min.x, space.max.x);
    unit.y = clamp(unit.y + _forward.y * F.speed * dt, space.min.y, space.max.y);
    unit.z = clamp(unit.z + _forward.z * F.speed * dt, ORBIT.downZ - 100, ORBIT.topZ);
    unit.heading = F.heading;
    unit.pitch = F.pitch;
    unit.roll = F.bank;
    unit.speed = F.speed;
    unit.syncObj();
    this.pickTarget(unit);
    this.fireGuns(unit, dt);
  }

  // the space battle asks this of a piloted squadron's other fighters (there are none) and of its squad
  squadStep() {}

  // ---- guns ----

  buildGuns() {
    const unit = this.craft;
    this.guns = [];
    if (!unit) return;
    for (const weapon of unit.weapons || []) {
      if (!weapon || !weapon.proj || isMissile(weapon.proj)) continue;
      const cycle = Math.max(0.12, weapon.recharge + (weapon.pulses - 1) * weapon.pulseDelay);
      this.guns.push({ weapon, hardpoint: null, proj: weapon.proj, every: cycle / weapon.pulses / ORBIT.rapid, cooldown: 0, range: weapon.range || 800, damage: weapon.damage, damageType: weapon.damageType, muzzle: 0, sound: fireSound(unit.type, weapon.proj) });
    }
    for (const hardpoint of unit.hardpoints || []) {
      if (!hardpoint.isWeapon || !hardpoint.proj || isMissile(hardpoint.proj)) continue;
      const cycle = Math.max(0.12, (hardpoint.rechargeMin + hardpoint.rechargeMax) / 2 + (hardpoint.pulses - 1) * hardpoint.pulseDelay);
      this.guns.push({ weapon: null, hardpoint, proj: hardpoint.proj, every: cycle / hardpoint.pulses / ORBIT.rapid, cooldown: 0, range: hardpoint.range || 800, damage: hardpoint.projDamage, damageType: hardpoint.damageType, muzzle: 0, sound: hardpoint.fireSfx || fireSound(unit.type, hardpoint.proj) });
    }
  }

  // the enemy nearest the aim, within the aim help cone and in range
  pickTarget(unit) {
    const space = this.battle.w;
    let best = null,
      // aim help as the space Battlefront has it set
      bestDot = Math.cos(spaceCfg.assist === false ? 0.01 : ORBIT.assist);
    for (const other of space.units) {
      if (other.dead || !other.player || other.player.team === unit.player.team || other.player.id < 0) continue;
      const dx = other.x - unit.x,
        dy = other.y - unit.y,
        dz = (other.z || 0) - unit.z,
        distance = Math.hypot(dx, dy, dz) || 1;
      if (distance > 1200) continue;
      const dot = (dx * _forward.x + dy * _forward.y + dz * _forward.z) / distance;
      if (dot > bestDot) {
        bestDot = dot;
        best = other;
      }
    }
    this.target = best;
  }

  fireGuns(unit, dt) {
    for (const gun of this.guns) gun.cooldown -= dt;
    if (!this.shooter.fire) return;
    const space = this.battle.w;
    for (const gun of this.guns) {
      if (gun.cooldown > 0) continue;
      if (gun.hardpoint && !gun.hardpoint.alive) continue;
      gun.cooldown = gun.cooldown < -gun.every ? gun.every : gun.cooldown + gun.every;
      const muzzle = this.muzzleOf(unit, gun, _muzzle),
        target = this.target,
        aimAt = target && !target.dead ? pointTarget(target.x, target.y, target.z || 0) : pointTarget(unit.x + _forward.x * gun.range, unit.y + _forward.y * gun.range, unit.z + _forward.z * gun.range);
      const fired = space.launch(gun.proj, unit, aimAt, null, muzzle.x, muzzle.y, muzzle.z, gun.damageType, 0, { range: gun.range * 1.1, damage: gun.damage, mult: 1 / ORBIT.rapid });
      if (fired !== false && gun.sound) this.game.audio?.play(gun.sound);
    }
  }

  muzzleOf(unit, gun, out) {
    let local = null;
    const index = gun.muzzle++;
    if (gun.hardpoint) {
      const list = gun.hardpoint.fireLocal;
      local = (list && list.length ? list[index % list.length] : null) || gun.hardpoint.local;
    } else if (gun.weapon) {
      const list = gun.weapon.muzzles;
      local = gun.weapon.fixed >= 0 ? list[gun.weapon.fixed] : list.length ? list[index % list.length] : null;
    }
    out.set(local ? local.x : 0, local ? local.y : 0, local ? local.z : 0).applyQuaternion(unit.obj.quaternion);
    return out.add(_position.set(unit.x, unit.y, unit.z));
  }

  // ---- starting in space ----

  // A start in a fighter from the hangar of the side's flagship (its biggest warship nearest the battle's middle,
  // else its station). False when the side has none up there.
  launchFromHangar(side) {
    const battle = this.battle,
      plan = battle?.plan.find(entry => entry.S.side === side);
    if (!plan || !plan.player || this.phase !== 'land') return false;
    // on foot in the side's station hangar, when it has one
    if (this.walk.start(side)) return true;
    const carrier = this.flagship(plan);
    if (!carrier) return false;
    this.build();
    const radius = this.command.radiusOf(carrier),
      O = battle.O,
      left = carrier.heading + Math.PI / 2,
      // the flank facing the battle's middle
      toward = Math.cos(left) * (O.x - carrier.x) + Math.sin(left) * (O.y - carrier.y) >= 0,
      heading = toward ? left : left - Math.PI,
      x = carrier.x + Math.cos(heading) * radius * ORBIT.hangar.side,
      y = carrier.y + Math.sin(heading) * radius * ORBIT.hangar.side;
    this.parked = null;
    this.spawnCraft(plan, x, y, heading, carrier.z || 0);
    if (!this.craft) return false;
    const F = this.flight;
    F.heading = heading;
    F.pitch = 0;
    F.bank = F.yawRate = F.pitchRate = 0;
    F.throttle = ORBIT.speed.cruise;
    F.speed = Math.max(this.topSpeed() * ORBIT.speed.cruise, (radius * ORBIT.hangar.clear) / ORBIT.hangar.out);
    this.mouseX = this.mouseY = 0;
    this.stick.x = this.stick.y = 0;
    this.launchOut = ORBIT.hangar.out;
    this.openOrbitView();
    this.whiteness = 0;
    this.say('Launch', `From the hangar of the ${this.nameOf(carrier)}`);
    return true;
  }

  flagship(plan) {
    const space = this.battle.w,
      O = this.battle.O,
      rank = { SUPER: 4, CAPITAL: 3, FRIGATE: 2 };
    let best = null,
      bestScore = -Infinity;
    for (const unit of space.units) {
      if (unit.dead || unit.hyper || unit.player !== plan.player || unit.isFighter || !unit.obj || unit.pilot) continue;
      const size = unit.isStation ? 1 : rank[unit.sizeClass] || 0;
      if (!size) continue;
      const score = size * 1e6 - Math.hypot(unit.x - O.x, unit.y - O.y);
      if (score > bestScore) {
        bestScore = score;
        best = unit;
      }
    }
    return best;
  }

  // the point over the battlefield below a craft in orbit, coming out of the clouds
  placeUnder(craft) {
    const battle = this.battle || this.lastBattle,
      at = battle.toLand(craft.x, craft.y, 0, new THREE.Vector3());
    return { x: at.x, y: at.y, z: this.deckHeight() - 40, heading: wrapAngle(this.flight.heading + battle.theta) };
  }

  // The side's own land flier (its cheapest), for a player who started in space and comes down to the battlefield.
  // A side with no flying land unit (the Empire in the base game) gets its land air unit instead, such as the
  // bombing-run TIE Bomber, flown as a flier (see flyDown).
  landFlierType(side) {
    const faction = String(this.game.factions[side] || '').toUpperCase();
    if ((this.fliers ||= new Map()).has(faction)) return this.fliers.get(faction);
    const ours = type =>
        type.has('Land_Model_Name') &&
        !type.bool('Is_Named_Hero') &&
        !/transport|landing/i.test(type.name + ' ' + type.str('CategoryMask')) &&
        type.list('Affiliation').some(name => name.toUpperCase() === faction),
      cheapest = test => {
        let best = null,
          cost = Infinity;
        for (const type of db.types.values()) {
          if (!test(type) || !ours(type)) continue;
          const price = type.num('Build_Cost_Credits', 0);
          if (price < cost) {
            cost = price;
            best = type;
          }
        }
        return best;
      },
      best =
        cheapest(type => /flying/i.test(type.str('MovementClass'))) ||
        cheapest(type => /\bair\b/i.test(type.str('CategoryMask')) && type.has('Projectile_Types') && type.num('Max_Speed', 0) > 0);
    this.fliers.set(faction, best);
    return best;
  }

  // Into a flier of the side's at `place` (a pilot of the side's first trooper class in it), as a deploy into a
  // vehicle does it. Without one the deploy screen comes back.
  async flyDown(place) {
    const shooter = this.shooter,
      side = shooter.me,
      type = this.landFlierType(side);
    if (!type) return;
    const squad = await shooter.spawnKept(type.name, place.x, place.y, place.heading, side),
      vehicle = squad?.members?.[0];
    if (!vehicle) return;
    // a land air unit that is not a flier by its movement (a bombing-run craft) flies as one here
    if (!vehicle.flies) {
      vehicle.flies = true;
      vehicle.captures = false;
      vehicle.lift = type.num('Hover_Offset', 0);
    }
    const classes = shooter.classes(),
      foot = classes.find(entry => !entry.hero && !entry.heroSpawn && !entry.vehicle);
    shooter.role = foot ? shooter.roleOf(foot, classes) : 'trooper';
    // the pilot: a soldier of the side's first trooper class, made as a deploy makes one, on open ground
    const ground = this.world.nearestOpen?.(place.x, place.y) || shooter.home(side) || place,
      made = foot ? await shooter.spawnClassRaw(foot, ground, place.heading, side) : null,
      pilot = made?.members?.[0] || (await shooter.rideBody(squad, side, null));
    if (!pilot || vehicle.dead) return;
    shooter.possess(pilot.squad, pilot, false);
    shooter.drive(squad);
    shooter.panel.style.display = 'none';
    vehicle.z = Math.max(place.z, heightAt(this.world.terrain, vehicle.x, vehicle.y) + 60);
    vehicle.heading = place.heading;
    shooter.yaw = place.heading;
    shooter.pitch = -0.45;
    const air = shooter.A;
    air.yaw = place.heading;
    air.pitch = -0.45;
    air.v = Math.max(air.v || 0, (vehicle.maxSpeed || 60) * 0.6);
  }

  // ---- riding a drop ship down ----

  // The player's own wave on its way through the space battle (see orbitdrops.js), while they sit in it.
  rideDrop() {
    const room = this.shooter.waves?.room,
      drops = this.battle?.drops;
    if (!room || !room.F || !drops || !this.available) return null;
    return drops.drops.find(drop => drop.F === room.F) || null;
  }

  startRide() {
    this.build();
    this.openOrbitView();
    this.phase = 'ride';
    this.look = { yaw: 0, pitch: -0.05 };
    this.whiteness = 0;
    this.say('Drop ship', 'Look out of the window: the landing shuttle takes you down after the space battle');
  }

  rideFrame(real) {
    const drop = this.rideDrop();
    this.whiteness = Math.max(0, this.whiteness - real / ORBIT.fadeIn);
    const R = ORBIT.ride;
    this.look.yaw = clamp(this.look.yaw + this.mouseX * R.gain * (spaceCfg.sens || 1), -R.yaw, R.yaw);
    this.look.pitch = clamp(this.look.pitch - this.mouseY * R.gain * (spaceCfg.sens || 1) * (spaceCfg.invert ? -1 : 1), -R.pitch, R.pitch);
    this.mouseX = this.mouseY = 0;
    this.burn = drop && drop.stage === 'dive' ? Math.min(1, drop.t / 2.5) : 0;
    if (drop) return;
    // over the drop zone (or lost): down through the clouds, still at the window while the landing shuttle
    // descends over the land battle; the troop bay takes over at touchdown
    this.closeOrbitView();
    this.phase = this.shooter.waves?.room?.F ? 'window' : 'land';
    this.phaseTime = 0;
    this.burn = 0;
    this.whiteness = 1;
    this.dark = 0;
    this.windowInfo = null;
    this.windowStart = true;
    if (this.phase === 'land') this.shooter.hud.style.visibility = '';
  }

  windowFrame(real) {
    this.whiteness = Math.max(0, this.whiteness - real / ORBIT.fadeIn);
    const room = this.shooter.waves?.room;
    // (the landing shuttle may still be loading: still on the way down)
    if (room?.F && !room.F.gone && (!room.F.t || room.F.t.stage === 'land')) return;
    // touched down (or the shuttle was lost): the troop bay and its ramp, or the deploy screen
    this.phase = 'land';
    this.phaseTime = 0;
    this.windowInfo = null;
    this.shooter.hud.style.visibility = '';
  }

  // The landing shuttle's window on the way down over the land battle (called from ShuttleWaves.roomFrame):
  // the camera beside the hull, looking out sideways, turned by the shooter's own mouse look within the pane.
  windowCamera(camera, centre, face, bay, altitude, toZone) {
    if (this.phase !== 'window') return false;
    const shooter = this.shooter,
      R = ORBIT.ride,
      side = face + Math.PI / 2,
      out = bay.W * 0.5 + bay.H * 0.4,
      turn = this.windowStart ? 0 : clamp(wrapAngle(shooter.yaw - face - Math.PI), -R.yaw, R.yaw);
    // first frame: looking out and a little down at the battle below
    if (this.windowStart) shooter.pitch = R.look;
    this.windowStart = false;
    shooter.yaw = face + Math.PI + turn;
    shooter.pitch = clamp(shooter.pitch, -R.pitch, R.pitch);
    camera.position.set(centre.x + Math.cos(side) * out, centre.y + Math.sin(side) * out, centre.z + bay.H * 0.3);
    const yaw = side + turn,
      cp = Math.cos(shooter.pitch);
    camera.up.set(0, 0, 1);
    camera.lookAt(camera.position.x + Math.cos(yaw) * cp, camera.position.y + Math.sin(yaw) * cp, camera.position.z + Math.sin(shooter.pitch));
    shooter.setFov(camera, R.fov, 5);
    this.windowInfo = { altitude, toZone };
    return true;
  }

  // the window view: from the drop ship's side, looking out sideways (turned by the mouse)
  placeRideCamera(real) {
    const drop = this.rideDrop(),
      camera = this.camera;
    if (!drop) return;
    const unit = drop.unit && !drop.unit.dead ? drop.unit : null,
      from = unit || (drop.waitAt ||= this.battle.drops.source(drop.plan, drop.to)),
      heading = unit ? unit.heading : Math.atan2(drop.to.y - from.y, drop.to.x - from.x),
      radius = unit ? this.command.radiusOf(unit) : 40,
      side = heading + Math.PI / 2,
      z = from.z || 0;
    camera.position.set(from.x + Math.cos(side) * radius * ORBIT.ride.side, from.y + Math.sin(side) * radius * ORBIT.ride.side, z + radius * 0.2);
    const yaw = side + this.look.yaw,
      pitch = this.look.pitch;
    _look.set(camera.position.x + Math.cos(yaw) * Math.cos(pitch), camera.position.y + Math.sin(yaw) * Math.cos(pitch), camera.position.z + Math.sin(pitch));
    camera.up.set(0, 0, 1);
    camera.lookAt(_look);
    if (camera.fov !== ORBIT.ride.fov) {
      camera.fov = ORBIT.ride.fov;
      camera.updateProjectionMatrix();
    }
    this.matchBackCamera();
  }

  // the far layer's camera (planet, stars) follows the main one
  matchBackCamera() {
    const camera = this.camera;
    camera.updateMatrixWorld();
    this.backCamera.position.copy(camera.position);
    this.backCamera.quaternion.copy(camera.quaternion);
    this.backCamera.fov = camera.fov;
    this.backCamera.updateProjectionMatrix();
    this.backCamera.updateMatrixWorld();
    this.stars.position.copy(camera.position);
  }

  // ---- going down ----

  goDown() {
    this.phase = 'falling';
    this.phaseTime = 0;
    this.whiteness = 1;
  }

  fallingFrame() {
    if (this.phaseTime < ORBIT.hold) return;
    this.leaveOrbit(true);
  }

  // the player's craft was destroyed in orbit: the flier below is lost with it
  shotDown() {
    const unit = this.parked;
    this.leaveOrbit(false);
    if (unit && !unit.dead) this.world.die(unit, 'orbit');
  }

  leaveOrbit(place) {
    const unit = this.parked;
    if (unit) this.unpark(unit, place);
    // started in space: a flier of the side's comes out of the clouds where the craft went down
    else if (place === true && this.craft) this.flyDown(this.placeUnder(this.craft));
    this.removeCraft();
    this.closeOrbitView();
    this.phase = 'land';
    this.phaseTime = 0;
    this.armed = false;
    this.burn = 0;
    this.shooter.hud.style.visibility = '';
  }

  removeCraft() {
    const battle = this.lastBattle,
      craft = this.craft,
      squad = this.squad;
    this.craft = null;
    this.squad = null;
    this.walk.drop();
    if (!battle || !craft) return;
    // a commanded warship stays in the battle, back under its side's orders
    if (craft === this.command.ship) {
      this.command.dispose();
      return;
    }
    battle.isolated(() => {
      if (!craft.dead) battle.w.removeUnit(craft);
      if (squad && squad !== craft) squad.dead = true;
      battle.w.recountPop();
    });
  }

  // the space battle lost the player's craft (instead of dropping it on the battlefield)
  lost(unit) {
    if (unit === this.craft && unit.obj) unit.obj.parent?.remove(unit.obj);
  }

  // ---- drawing the orbit view ----

  build() {
    if (this.built) return;
    this.built = true;
    this.scene = new THREE.Scene();
    this.root = new THREE.Group();
    this.root.name = 'orbit space battle';
    // the battle's scene is laid out round the map's middle (see SkyBattle.start): put it back in space coordinates
    this.root.position.set(this.battle.O.x, this.battle.O.y, 0);
    this.scene.add(this.root);
    this.camera = new THREE.PerspectiveCamera(ORBIT.camera.fov, 1, ORBIT.camera.near, ORBIT.camera.far);
    this.camera.up.set(0, 0, 1);
    this.backdrop = new THREE.Scene();
    this.backCamera = new THREE.PerspectiveCamera(ORBIT.camera.fov, 1, 200, 2.5e6);
    this.backCamera.up.set(0, 0, 1);
    this.backdrop.add(this.makeStars());
    const battle = this.battle;
    this.planetCentre = new THREE.Vector3(battle.O.x, battle.O.y, ORBIT.planet.top - ORBIT.planet.radius);
    const planet = this.makePlanet();
    this.backdrop.add(planet.surface, planet.air);
    this.planet = planet;
    this.beams = new LaserBatch(1200, false);
    this.kites = new LaserBatch(1200, true);
    this.scene.add(this.beams.mesh, this.kites.mesh);
    this.flashes = this.makeFlashes();
    this.scene.add(this.flashes.points);
    this.cameraAt = null;
  }

  makeStars() {
    const count = ORBIT.stars,
      positions = new Float32Array(count * 3),
      colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const z = Math.random() * 2 - 1,
        angle = Math.random() * Math.PI * 2,
        ring = Math.sqrt(1 - z * z),
        brightness = 0.35 + Math.random() ** 3 * 0.65,
        warm = Math.random() * 0.15;
      positions.set([Math.cos(angle) * ring * 1.5e6, Math.sin(angle) * ring * 1.5e6, z * 1.5e6], i * 3);
      colours.set([brightness, brightness * (1 - warm * 0.3), brightness * (1 - warm)], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    const stars = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false, fog: false }));
    stars.frustumCulled = false;
    this.stars = stars;
    return stars;
  }

  // The planet below: a sphere drawn with land, sea and clouds from noise, lit by the battle's sun, with a thin
  // atmosphere at its rim and the land battle glowing and flickering on its surface right under the space battle.
  makePlanet() {
    const P = ORBIT.planet,
      tint = this.landTint();
    const uniforms = {
      sunDir: lighting.sunDir,
      landColor: { value: tint.land },
      seaColor: { value: tint.sea },
      battleAt: { value: new THREE.Vector3(this.planetCentre.x, this.planetCentre.y, P.top) },
      battleReach: { value: P.glow },
      flicker: { value: 0 },
      time: { value: 0 }
    };
    const surface = new THREE.Mesh(
      new THREE.SphereGeometry(P.radius, 160, 120),
      new THREE.ShaderMaterial({ uniforms, vertexShader: PLANET_VERTEX, fragmentShader: PLANET_FRAGMENT, fog: false })
    );
    surface.position.copy(this.planetCentre);
    const air = new THREE.Mesh(
      new THREE.SphereGeometry(P.radius * 1.012, 160, 120),
      new THREE.ShaderMaterial({
        uniforms: { sunDir: lighting.sunDir, airColor: { value: tint.air } },
        vertexShader: PLANET_VERTEX,
        fragmentShader: AIR_FRAGMENT,
        side: THREE.BackSide,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false
      })
    );
    air.position.copy(this.planetCentre);
    return { surface, air, uniforms };
  }

  // the planet's colours, from the land battle's own look (its fog colour), kept within believable ranges
  landTint() {
    const fog = this.game.scene?.fog?.color || this.game.map?.environment?.fog?.color,
      base = fog && fog.isColor ? fog.clone() : new THREE.Color(0.55, 0.6, 0.7),
      land = new THREE.Color(0.52, 0.46, 0.33).lerp(base, 0.45),
      sea = new THREE.Color(0.07, 0.17, 0.33).lerp(base, 0.1),
      air = new THREE.Color(0.35, 0.55, 1.0).lerp(base, 0.25);
    return { land, sea, air };
  }

  makeFlashes() {
    const F = ORBIT.flash,
      positions = new Float32Array(F.pool * 3),
      sizes = new Float32Array(F.pool),
      colours = new Float32Array(F.pool * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    const material = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 600 } },
      vertexShader: FLASH_VERTEX,
      fragmentShader: FLASH_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return { points, list: [], geometry };
  }

  // the space battle's hits and explosions while in orbit
  flash(x, y, z, kind) {
    const F = ORBIT.flash,
      list = this.flashes?.list;
    if (!list) return;
    if (list.length >= F.pool) list.shift();
    const size = kind === 'big' ? F.big : kind === 'explosion' ? F.explosion : F.hit;
    list.push({ x, y, z, size, born: performance.now() });
  }

  stepFlashes() {
    const F = ORBIT.flash,
      { list, geometry } = this.flashes,
      now = performance.now(),
      positions = geometry.attributes.position.array,
      sizes = geometry.attributes.size.array,
      colours = geometry.attributes.color.array;
    let count = 0;
    for (const flash of list) {
      const age = (now - flash.born) / 1000 / F.life;
      if (age >= 1) continue;
      const fade = 1 - age;
      positions[count * 3] = flash.x;
      positions[count * 3 + 1] = flash.y;
      positions[count * 3 + 2] = flash.z;
      sizes[count] = flash.size * (0.6 + age * 0.8);
      colours[count * 3] = fade;
      colours[count * 3 + 1] = fade * (0.7 - age * 0.3);
      colours[count * 3 + 2] = fade * (0.35 - age * 0.25);
      list[count++] = flash;
    }
    list.length = count;
    geometry.setDrawRange(0, count);
    for (const name of ['position', 'size', 'color']) geometry.attributes[name].needsUpdate = true;
  }

  // Every ship and bolt of the space battle at its own place and size, then the chase camera.
  poseBattle() {
    const space = this.battle.w;
    for (const unit of space.units) {
      if (unit.dead || !unit.obj) continue;
      if (unit !== this.craft) unit.syncObj?.();
      if (!unit.hyper) unit.obj.scale.setScalar(unit.scale || 1);
      unit.obj.updateMatrix();
    }
    this.battle.inner.updateMatrixWorld(true);
  }

  drawBolts() {
    const beams = this.beams,
      kites = this.kites,
      space = this.battle.w,
      span = 1 / (ORBIT.camera.far - ORBIT.camera.near),
      constants = db.constants;
    beams.begin();
    kites.begin();
    for (const [batch, key] of [
      [beams, 'Laser_Beam_Z_Scale_Factor'],
      [kites, 'Laser_Kite_Z_Scale_Factor']
    ]) {
      const uniforms = batch.mesh.material.uniforms;
      uniforms.depthSpan.value.set(span, ORBIT.camera.near * span);
      uniforms.zScale.value = constants.num(key, key.includes('Beam') ? 8 : 1.2);
    }
    for (const projectile of space.projectiles) {
      if (projectile.hidden || !(projectile.speed > 0)) continue;
      const look = LaserBatch.lookOf(projectile.def);
      if (!look) continue;
      const length = Math.hypot(projectile.vx, projectile.vy, projectile.vz) || 1;
      (look.kite ? kites : beams).add(projectile.x, projectile.y, projectile.z, projectile.vx / length, projectile.vy / length, projectile.vz / length, (projectile.length || 10) * ORBIT.bolt.length, (projectile.width || 3) * ORBIT.bolt.width, look);
    }
    beams.end();
    kites.end();
  }

  placeCamera(real) {
    const craft = this.craft,
      C = ORBIT.camera,
      camera = this.camera;
    if (this.phase === 'ride') return this.placeRideCamera(real);
    if (this.phase === 'hangar') return this.walk.camera();
    if ((this.walk.lift || this.walk.landing) && this.walk.liftCamera()) return;
    if (!craft || !craft.obj) return;
    for (const view of [camera, this.backCamera])
      if (view.fov !== C.fov) {
        view.fov = C.fov;
        view.updateProjectionMatrix();
      }
    // a warship is followed further back, by its own size
    const ship = craft === this.command.ship,
      shape = ship ? COMMAND.camera : C,
      size = ship ? this.command.radiusOf(craft) : Math.max(4, (craft.model?.radius || 6) * (craft.scale || 1)),
      F = this.flight,
      cosPitch = Math.cos(F.pitch),
      z = craft.z || 0;
    _forward.set(Math.cos(F.heading) * cosPitch, Math.sin(F.heading) * cosPitch, Math.sin(F.pitch));
    const want = _position.set(craft.x, craft.y, z).addScaledVector(_forward, -shape.back * size);
    want.z += shape.up * size;
    if (!this.cameraAt) this.cameraAt = want.clone();
    else this.cameraAt.lerp(want, Math.min(1, real * C.follow));
    camera.position.copy(this.cameraAt);
    _look.set(craft.x, craft.y, z).addScaledVector(_forward, shape.ahead * size);
    camera.up.set(0, 0, 1).applyAxisAngle(_forward, -F.bank * 0.35);
    camera.lookAt(_look);
    camera.updateMatrixWorld();
    this.backCamera.position.copy(camera.position);
    this.backCamera.quaternion.copy(camera.quaternion);
    this.backCamera.updateMatrixWorld();
    this.stars.position.copy(camera.position);
  }

  // Draws the orbit view with the WebGL renderer (WebGPU's canvas is hidden meanwhile).
  render(renderer, real) {
    if (!this.built || !this.battle) return;
    const gpu = this.game.gpu;
    if (gpu) gpu.domElement.style.visibility = this.game.gpuOn ? 'hidden' : '';
    const size = renderer.getSize(new THREE.Vector2()),
      aspect = size.x / Math.max(1, size.y);
    for (const camera of [this.camera, this.backCamera]) {
      if (camera.aspect !== aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
    }
    this.poseBattle();
    this.placeCamera(real);
    this.drawBolts();
    this.stepFlashes();
    this.planet.uniforms.time.value += real;
    this.planet.uniforms.flicker.value = 0.6 + 0.4 * Math.random();
    if (!this.noShadow) this.noShadow = emptyShadow(renderer);
    const clearColour = renderer.getClearColor(new THREE.Color()),
      clearAlpha = renderer.getClearAlpha(),
      restore = this.spaceLight();
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(this.backdrop, this.backCamera);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    restore();
    renderer.setClearColor(clearColour, clearAlpha);
  }

  // The land battle's lighting is shared by every model: its shadows, fog, fog of war and cloud shadows have no
  // place up here (fog of war and cloud shadows are read by map position, and the space battle lies beyond the
  // land map), and space is lit harder and colder. Set for the orbit view's draw, then put back.
  spaceLight() {
    const L = lighting,
      saved = {
        shadow: L.shadowOn.value,
        fog: L.fogRange.value.clone(),
        fow: L.fowSide.value,
        cloud: L.cloudAt.value.clone(),
        ambient: L.ambient.value.clone(),
        sun: L.sunColor.value.clone(),
        shadowMap: L.shadowMap.value
      };
    L.shadowOn.value = 0;
    // the land's shadow map cannot be sampled in this pass (every lit model's draw fails): a small one of our own
    L.shadowMap.value = this.noShadow;
    L.fogRange.value.set(0, 0);
    L.fowSide.value = 0;
    L.cloudAt.value.z = 0;
    L.ambient.value.copy(saved.ambient).lerp(SPACE_AMBIENT, 0.6);
    L.sunColor.value.copy(saved.sun).lerp(SPACE_SUN, 0.5);
    return () => {
      L.shadowOn.value = saved.shadow;
      L.fogRange.value.copy(saved.fog);
      L.fowSide.value = saved.fow;
      L.cloudAt.value.copy(saved.cloud);
      L.ambient.value.copy(saved.ambient);
      L.sunColor.value.copy(saved.sun);
      L.shadowMap.value = saved.shadowMap;
    };
  }

  // ---- screen overlays ----

  overlays() {
    const make = css => {
      const element = document.createElement('div');
      element.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;' + css;
      document.body.appendChild(element);
      return element;
    };
    // the sky darkening towards space, from the top of the screen down, and the stars coming out in it
    this.darkEl = make('z-index:38;background:linear-gradient(to bottom, rgba(2,4,14,0.95), rgba(4,10,30,0.55) 55%, rgba(10,20,50,0.1));');
    this.starsEl = make('z-index:38;background-repeat:repeat;-webkit-mask-image:linear-gradient(to bottom, #000, rgba(0,0,0,0.6) 45%, transparent 75%);mask-image:linear-gradient(to bottom, #000, rgba(0,0,0,0.6) 45%, transparent 75%);');
    this.starsEl.style.backgroundImage = 'url(' + starCanvas(512).toDataURL() + ')';
    // re-entry: hot glow round the edges
    this.burnEl = make('z-index:38;background:radial-gradient(ellipse at center, rgba(255,140,40,0) 35%, rgba(255,110,30,0.55) 75%, rgba(255,200,120,0.9));mix-blend-mode:screen;');
    // the cloud deck's white
    const cloud = cloudCanvas(256, 0.5);
    this.whiteEl = make('z-index:39;background-color:rgb(236,240,246);background-size:cover;');
    this.whiteEl.style.backgroundImage = 'url(' + cloud.toDataURL() + ')';
    // the flight's own HUD in orbit (and the notes on the way up)
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:41;';
    document.body.appendChild(this.hudCanvas);
    this.note = null;
  }

  // a note at the top of the screen: a title and a line under it, for a few seconds
  say(title, line = '') {
    this.note = { title, line, at: performance.now() };
  }

  // A side's drop ship shot down in the space battle, its wave lost.
  dropLost(side) {
    this.say('', side === this.shooter.me ? 'Our drop ship was shot down in orbit' : 'Enemy drop ship shot down in orbit');
  }

  hint(key, line) {
    if (this.hinted.has(key)) return;
    this.hinted.add(key);
    this.say('', line);
  }

  paintOverlays() {
    const orbit = this.drawing,
      dark = orbit ? 0 : this.dark || 0;
    this.darkEl.style.opacity = dark * 0.9;
    this.starsEl.style.opacity = dark * dark;
    this.whiteEl.style.opacity = Math.min(1, this.whiteness * 1.15);
    this.burnEl.style.opacity = orbit ? this.burn * 0.9 : 0;
    this.paintHud();
  }

  // ---- the orbit HUD (the space Battlefront's look) ----

  paintHud() {
    const canvas = this.hudCanvas,
      ratio = Math.min(2, window.devicePixelRatio || 1),
      width = window.innerWidth,
      height = window.innerHeight;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const g = canvas.getContext('2d'),
      noteOn = this.note && performance.now() - this.note.at < HUD.noteTime,
      flying = this.drawing && this.phase === 'orbit' && this.craft && !this.craft.dead,
      low = this.phase === 'low' && !!this.command.low,
      walking = this.phase === 'hangar';
    if (!noteOn && !flying && !low && !walking && !this.hudDrawn) return;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, height);
    this.hudDrawn = noteOn || flying || low;
    const scale = Math.max(0.75, Math.min(width / 1280, height / 720));
    if (walking) {
      this.hudDrawn = true;
      this.walk.paint(g, width, height, scale);
      if (noteOn) this.paintNote(g, width, height, scale);
      return;
    }
    if (this.phase === 'ride' || this.phase === 'window') {
      this.hudDrawn = true;
      this.paintRide(g, width, height, scale);
      if (noteOn) this.paintNote(g, width, height, scale);
      return;
    }
    if (noteOn) this.paintNote(g, width, height, scale);
    if (low) {
      this.command.paintLow(g, width, height, scale);
      this.paintTickets(g, scale);
      return;
    }
    if (!flying) return;
    this.paintReticle(g, width / 2, height / 2, scale);
    this.paintTarget(g, width, height, scale);
    this.paintTickets(g, scale);
    if (this.command.ship) {
      this.command.paintShip(g, width, height, scale);
      return;
    }
    this.paintCraft(g, height, scale);
    this.paintAltitude(g, width, height, scale);
    this.paintKeys(g, width, height, scale);
    this.walk.paintDock(g, width, height, scale);
    this.command.paintOffer(g, width, height, scale);
  }

  // the drop ship's window: dark hull round a rounded pane, and where the ride is at
  paintRide(g, width, height, scale) {
    const drop = this.rideDrop(),
      inset = 70 * scale,
      radius = 90 * scale;
    g.save();
    g.fillStyle = 'rgba(8,10,14,0.92)';
    g.beginPath();
    g.rect(0, 0, width, height);
    g.roundRect(inset, inset * 0.8, width - inset * 2, height - inset * 1.6, radius);
    g.fill('evenodd');
    g.strokeStyle = 'rgba(120,130,140,0.5)';
    g.lineWidth = 3 * scale;
    g.beginPath();
    g.roundRect(inset, inset * 0.8, width - inset * 2, height - inset * 1.6, radius);
    g.stroke();
    g.restore();
    if (!drop) {
      const info = this.windowInfo;
      if (!info) return;
      label(g, 'Landing shuttle', width / 2, height - inset * 0.8 + 22 * scale, { size: Math.round(10 * scale), color: COL.dim, align: 'center', spacing: 0.3 });
      label(g, `Descent  alt ${info.altitude}  LZ ${info.toZone}`, width / 2, height - inset * 0.8 + 40 * scale, { size: Math.round(13 * scale), color: COL.own, align: 'center', spacing: 0.2 });
      return;
    }
    const own = drop.F.side,
      wait = Math.max(0, Math.ceil(drop.wait - drop.t)),
      line = drop.stage === 'wait' ? (wait > 0 ? `Launch in ${wait} s` : 'Launching') : drop.stage === 'fly' ? 'Through the space battle to the drop zone' : 'Entering the atmosphere';
    label(g, 'Drop ship', width / 2, height - inset * 0.8 + 22 * scale, { size: Math.round(10 * scale), color: COL.dim, align: 'center', spacing: 0.3 });
    label(g, line, width / 2, height - inset * 0.8 + 40 * scale, { size: Math.round(13 * scale), color: COL.own, align: 'center', spacing: 0.2 });
    const tickets = this.battle?.ticketsOf?.(own);
    if (tickets !== undefined && tickets !== null) label(g, `space battle tickets ${Math.round(tickets)}`, inset + 10 * scale, inset * 0.8 - 12 * scale, { size: Math.round(9 * scale), color: COL.dim });
  }

  paintNote(g, width, height, scale) {
    const note = this.note,
      age = (performance.now() - note.at) / HUD.noteTime,
      fade = Math.min(1, age * 8, (1 - age) * 4);
    g.globalAlpha = Math.max(0, fade);
    const y = this.drawing ? 110 * scale : height * 0.4;
    if (note.title) label(g, note.title, width / 2, y, { size: Math.round(22 * scale), color: COL.text, align: 'center', spacing: 0.4 });
    if (note.line) label(g, note.line, width / 2, y + (note.title ? 26 : 0) * scale, { size: Math.round(12 * scale), color: COL.dim, align: 'center', spacing: 0.18 });
    g.globalAlpha = 1;
  }

  paintReticle(g, x, y, scale) {
    const radius = 15 * scale,
      gap = 6 * scale,
      colour = this.target ? COL.foe : COL.text;
    g.strokeStyle = colour;
    g.lineWidth = 1.5;
    g.globalAlpha = 0.9;
    g.beginPath();
    g.arc(x, y, radius, 0, Math.PI * 2);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ]) {
      g.moveTo(x + dx * (radius + gap), y + dy * (radius + gap));
      g.lineTo(x + dx * (radius + gap + 7 * scale), y + dy * (radius + gap + 7 * scale));
    }
    g.stroke();
    g.fillStyle = colour;
    g.fillRect(x - 1, y - 1, 2, 2);
    g.globalAlpha = 1;
  }

  // brackets round the enemy under the aim, with its name, hull and shield
  paintTarget(g, width, height, scale) {
    const target = this.target;
    if (!target || target.dead) return;
    const at = _look.set(target.x, target.y, target.z || 0).project(this.camera);
    if (at.z > 1) return;
    const x = ((at.x + 1) / 2) * width,
      y = ((1 - at.y) / 2) * height,
      distance = this.camera.position.distanceTo(_position.set(target.x, target.y, target.z || 0)),
      size = clamp((((target.model?.radius || 10) * (target.scale || 1)) / Math.max(1, distance)) * height * 0.9, 14 * scale, 160 * scale),
      corner = size * 0.35;
    g.strokeStyle = COL.foe;
    g.lineWidth = 2;
    g.beginPath();
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1]
    ]) {
      const cx = x + sx * size,
        cy = y + sy * size;
      g.moveTo(cx, cy - sy * corner);
      g.lineTo(cx, cy);
      g.lineTo(cx - sx * corner, cy);
    }
    g.stroke();
    const barWidth = Math.max(60 * scale, size * 2),
      top = y - size - 10 * scale;
    label(g, this.nameOf(target), x, top - 10 * scale, { size: Math.round(11 * scale), color: COL.foe, align: 'center' });
    meter(g, x - barWidth / 2, top - 4 * scale, barWidth, 3 * scale, target.health / Math.max(1, target.maxHealth), COL.foe);
    if (target.maxShield > 0) meter(g, x - barWidth / 2, top, barWidth, 2 * scale, target.shield / target.maxShield, COL.shield);
    label(g, Math.round(distance) + ' m', x, y + size + 16 * scale, { size: Math.round(10 * scale), color: COL.foeDim, align: 'center' });
  }

  // the unit's name as the land Battlefront shows names (the game's text, else its type name)
  nameOf(unit) {
    return this.shooter.nameOf?.(unit.type) || (unit.type?.name || '').replace(/_/g, ' ');
  }

  // bottom left: the craft, its speed, throttle and boost, hull and shield
  paintCraft(g, height, scale) {
    const craft = this.craft,
      F = this.flight,
      x = 28 * scale,
      panelWidth = 300 * scale,
      panelHeight = 118 * scale,
      y = height - panelHeight - 28 * scale;
    glass(g, x, y, panelWidth, panelHeight, 'left');
    const left = x + 18 * scale;
    label(g, this.nameOf(craft), left, y + 22 * scale, { size: Math.round(12 * scale), color: COL.own });
    const speedWidth = bigNum(g, Math.round(F.speed), left, y + 62 * scale, { size: Math.round(34 * scale) });
    label(g, 'speed', left + speedWidth + 8 * scale, y + 62 * scale, { size: Math.round(10 * scale) });
    const meterLeft = left + 140 * scale,
      meterWidth = 120 * scale;
    label(g, 'throttle', meterLeft, y + 38 * scale, { size: Math.round(9 * scale) });
    meter(g, meterLeft, y + 43 * scale, meterWidth, 3 * scale, F.boosting ? 1 : F.throttle, COL.text);
    label(g, 'boost', meterLeft, y + 62 * scale, { size: Math.round(9 * scale), color: F.boosting ? COL.own : COL.dim });
    meter(g, meterLeft, y + 67 * scale, meterWidth, 3 * scale, F.boost, COL.own, 8);
    const hull = craft.health / Math.max(1, craft.maxHealth);
    label(g, 'hull', left, y + 88 * scale, { size: Math.round(9 * scale) });
    meter(g, left, y + 93 * scale, 260 * scale, 5 * scale, hull, hull < 0.3 ? COL.hullLow : COL.hull, 10);
    if (craft.maxShield > 0) {
      label(g, 'shield', left, y + 108 * scale, { size: Math.round(9 * scale), color: COL.shield });
      meter(g, left + 54 * scale, y + 104 * scale, 206 * scale, 3 * scale, craft.shield / craft.maxShield, COL.shield);
    }
  }

  // top left: each side's tickets in the space battle (the full battle's; the small one has none)
  paintTickets(g, scale) {
    const battle = this.battle,
      own = this.parked?.side ?? this.craft?.player?.team?.id,
      sides = (battle.plan || []).map(entry => ({ side: entry.S.side, tickets: battle.ticketsOf?.(entry.S.side) })).filter(entry => entry.tickets !== null && entry.tickets !== undefined);
    if (!sides.length) return;
    const x = 28 * scale,
      y = 28 * scale,
      width = 220 * scale,
      inbound = battle.drops?.inFlight(own) || 0,
      height = (inbound ? 82 : 64) * scale;
    glass(g, x, y, width, height, 'left');
    label(g, 'space battle tickets', x + 18 * scale, y + 20 * scale, { size: Math.round(9 * scale) });
    sides.forEach((entry, index) => {
      const left = x + 18 * scale + index * 100 * scale,
        colour = entry.side === own ? COL.own : COL.foe,
        numberWidth = bigNum(g, Math.round(entry.tickets), left, y + 50 * scale, { size: Math.round(22 * scale), color: colour });
      label(g, this.shooter.game.factions[entry.side] || '', left + numberWidth + 6 * scale, y + 50 * scale, { size: Math.round(9 * scale), color: colour });
    });
    if (inbound) label(g, inbound === 1 ? 'our drop ship on its way down' : `${inbound} of our drop ships on their way down`, x + 18 * scale, y + 72 * scale, { size: Math.round(9 * scale), color: COL.own });
  }

  // right edge: the way down to the atmosphere, with the re-entry band marked
  paintAltitude(g, width, height, scale) {
    const craft = this.craft,
      top = height * 0.3,
      bottom = height * 0.7,
      x = width - 46 * scale,
      at = value => bottom - ((value - ORBIT.downZ) / (ORBIT.topZ - ORBIT.downZ)) * (bottom - top);
    g.fillStyle = COL.faint;
    g.fillRect(x, top, 3 * scale, bottom - top);
    g.fillStyle = 'rgba(255,140,60,0.7)';
    g.fillRect(x, at(ORBIT.burnZ), 3 * scale, bottom - at(ORBIT.burnZ));
    const y = at(clamp(craft.z, ORBIT.downZ, ORBIT.topZ)),
      burning = craft.z < ORBIT.burnZ;
    g.fillStyle = burning ? COL.warn : COL.text;
    g.beginPath();
    g.moveTo(x - 4 * scale, y);
    g.lineTo(x - 12 * scale, y - 5 * scale);
    g.lineTo(x - 12 * scale, y + 5 * scale);
    g.fill();
    label(g, 'atmosphere', x + 3 * scale, bottom + 18 * scale, { size: Math.round(9 * scale), align: 'right', color: burning ? COL.warn : COL.dim });
    label(g, Math.max(0, Math.round(craft.z - ORBIT.downZ)) + ' m', x - 16 * scale, y + 4 * scale, { size: Math.round(10 * scale), align: 'right', color: burning ? COL.warn : COL.text });
  }

  paintKeys(g, width, height, scale) {
    if (this.phaseTime > HUD.keysFor) return;
    const y = height - 150 * scale,
      size = Math.round(11 * scale);
    keyTip(g, 'W S', 'throttle', width / 2 - 220 * scale, y, { size });
    keyTip(g, 'Shift', 'boost', width / 2 - 40 * scale, y, { size });
    keyTip(g, 'A D', 'turn', width / 2 + 120 * scale, y, { size });
    keyTip(g, 'Dive', 'land', width / 2 + 260 * scale, y, { size });
  }

  listen() {
    this.onMouse = event => {
      if (!this.ownsKeys || !document.pointerLockElement) return;
      this.mouseX += event.movementX || 0;
      this.mouseY += event.movementY || 0;
    };
    window.addEventListener('mousemove', this.onMouse, true);
  }

  dispose() {
    window.removeEventListener('mousemove', this.onMouse, true);
    if (this.phase === 'low' || this.phase === 'lowering') this.toLand(null);
    else if (this.phase !== 'land') this.leaveOrbit(false);
    this.walk.drop();
    this.command.dispose();
    for (const element of [this.darkEl, this.starsEl, this.burnEl, this.whiteEl, this.hudCanvas]) element?.remove();
    this.sheets?.parent?.remove(this.sheets);
  }
}

// A depth texture with nothing in it, for the models' shadow lookups in the orbit view (shadows are off there).
function emptyShadow(renderer) {
  const depth = new THREE.DepthTexture(4, 4);
  depth.compareFunction = THREE.LessEqualCompare;
  const target = new THREE.WebGLRenderTarget(4, 4, { depthTexture: depth });
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.setRenderTarget(previous);
  return depth;
}

// Stars for the darkening sky of the upper air (a tiling texture).
function starCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  for (let i = 0; i < 140; i++) {
    const brightness = 0.35 + Math.random() ** 3 * 0.65,
      radius = Math.random() < 0.08 ? 1.2 : 0.7;
    context.fillStyle = `rgba(255,255,255,${brightness.toFixed(2)})`;
    context.beginPath();
    context.arc(Math.random() * size, Math.random() * size, radius, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

// A tiling cloud texture: soft blobs of value noise, white with alpha (or opaque, alpha = 1 everywhere shaded).
function cloudCanvas(size, alphaFloor) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d'),
    image = context.createImageData(size, size),
    grid = (cells, seed) => {
      const values = new Float32Array(cells * cells);
      let state = seed;
      for (let i = 0; i < values.length; i++) {
        state = (state * 1664525 + 1013904223) >>> 0;
        values[i] = state / 4294967296;
      }
      return (x, y) => {
        const gx = (x / size) * cells,
          gy = (y / size) * cells,
          x0 = Math.floor(gx),
          y0 = Math.floor(gy),
          fx = gx - x0,
          fy = gy - y0,
          sx = fx * fx * (3 - 2 * fx),
          sy = fy * fy * (3 - 2 * fy),
          at = (i, j) => values[((j + cells) % cells) * cells + ((i + cells) % cells)];
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx,
          bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
        return top + (bottom - top) * sy;
      };
    };
  const octaves = [grid(4, 7), grid(8, 19), grid(16, 37), grid(32, 71)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let value = 0,
        weight = 0.5,
        total = 0;
      for (const octave of octaves) {
        value += octave(x, y) * weight;
        total += weight;
        weight *= 0.5;
      }
      value /= total;
      const cover = Math.max(0, Math.min(1, (value - 0.38) * 2.6)),
        index = (y * size + x) * 4,
        shade = 215 + cover * 40;
      image.data[index] = shade;
      image.data[index + 1] = shade + 3;
      image.data[index + 2] = shade + 8;
      image.data[index + 3] = Math.round(255 * Math.max(alphaFloor === 1 ? 0 : alphaFloor, cover));
    }
  context.putImageData(image, 0, 0);
  return canvas;
}

const PLANET_VERTEX = `
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const NOISE = `
float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float value = 0.0;
  float weight = 0.5;
  for (int i = 0; i < 5; i++) {
    value += noise(p) * weight;
    p *= 2.03;
    weight *= 0.5;
  }
  return value;
}`;

const PLANET_FRAGMENT = `
uniform vec3 sunDir;
uniform vec3 landColor;
uniform vec3 seaColor;
uniform vec3 battleAt;
uniform float battleReach;
uniform float flicker;
uniform float time;
varying vec3 vWorld;
varying vec3 vNormal;
${NOISE}
void main() {
  vec3 normal = normalize(vNormal);
  float continents = fbm(vWorld / 14000.0);
  float detail = fbm(vWorld / 2600.0);
  float isLand = smoothstep(0.4, 0.44, continents);
  vec3 ground = mix(seaColor * (0.85 + 0.3 * detail), landColor * (0.7 + 0.6 * detail), isLand);
  float clouds = smoothstep(0.52, 0.72, fbm(vWorld / 5200.0 + vec3(time * 0.01, 0.0, 0.0)));
  vec3 colour = mix(ground, vec3(0.92, 0.94, 0.97), clouds * 0.85);
  float light = max(dot(normal, normalize(sunDir)), 0.0) * 0.95 + 0.06;
  colour *= light;
  float near = distance(vWorld, battleAt);
  float glow = exp(-near / battleReach) * (0.5 + 0.5 * flicker) * (1.0 - clouds * 0.6);
  colour += vec3(1.0, 0.55, 0.2) * glow * 0.9;
  vec3 view = normalize(cameraPosition - vWorld);
  float rim = pow(1.0 - max(dot(view, normal), 0.0), 4.0);
  colour = mix(colour, vec3(0.45, 0.65, 1.0) * (light + 0.15), rim * 0.6);
  gl_FragColor = vec4(colour, 1.0);
}`;

const AIR_FRAGMENT = `
uniform vec3 sunDir;
uniform vec3 airColor;
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vec3 normal = normalize(vNormal);
  vec3 view = normalize(cameraPosition - vWorld);
  float edge = pow(1.0 - abs(dot(view, normal)), 3.0);
  float light = max(dot(normal, normalize(sunDir)), 0.0) * 0.8 + 0.2;
  gl_FragColor = vec4(airColor * edge * light * 1.4, edge);
}`;

const FLASH_VERTEX = `
attribute float size;
attribute vec3 color;
uniform float scale;
varying vec3 vColour;
void main() {
  vColour = color;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(size * scale / max(1.0, -view.z), 1.0, 256.0);
  gl_Position = projectionMatrix * view;
}`;

const FLASH_FRAGMENT = `
varying vec3 vColour;
void main() {
  vec2 offset = gl_PointCoord - 0.5;
  float fall = exp(-dot(offset, offset) * 14.0);
  gl_FragColor = vec4(vColour * fall * 1.6, fall);
}`;
