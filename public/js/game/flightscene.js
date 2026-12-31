// Short scenes of a battle fought from a craft: the opening, the ones a mode's script shows (HUD.Show_Scene), the ending,
// and the ride through hyperspace in a craft that arrives (the rule Ride_Arrival). A mod's HUD can draw over them
// (Draw_Scene and Draw_Arrival, see flighthud.js); without one a scene has black bars with its title.
import * as THREE from 'three';
import { unitById } from './battleids.js';
import { arrivalBlack } from './groundarrival.js';
import { portalOf, secondsToOpen } from './portalrules.js';
import { HYPER, LOGIC_FPS } from './sim.js';
import { cameraAt, craftOf, Follower, halfOf, isHidden, lensFor, planShot, planWide } from './sceneshots.js';
import { releaseAt } from './releaseshot.js';
import { lighting } from '../model.js';
import { ownLine } from '../ownlabels.js';

export const LONGEST_SCENE = 20;
const BARS = 0.11; // of the height
const BARS_CLOSE = 0.8;
const TUNNEL_END = 0.65; // the share of a ride from which it leaves the tunnel
const LEAVES = 0.72; // and the seconds that takes
const FOV = 50;
const RIDE_FOV = 68;
const RIDE_BACK = 4.3; // sizes of the craft the view is behind it
const USUAL_PLACE = 800; // the size of what stands at a place, without one
const USUAL_SHOT = 5; // seconds of a shot without a length
const LARGEST_SHIPS = 10; // the ones shown behind the deploy screen
const JOLT = 0.012, // radians, for a ship lost close by
  JOLT_FADES = 2.2,
  JOLT_PACE = 31;
const _spot = new THREE.Vector3();
const seconds = () => performance.now() / 1000;
const ease = share => share * share * (3 - 2 * share);
const leadOf = craft => (craft?.isSquad ? craft.fighters[0] : craft);

export class FlightScenes {
  constructor(shooter) {
    this.shooter = shooter;
    this.scene = null;
    this.riding = null;
    this.rideFrom = 0; // when the pilot's way in over a ground began
    this.look = null;
    // the shot the camera is in now: { plan, ship, beyond, began, until }
    this.shot = null;
    this.next = 0;
    // the craft the player flew until this scene (releaseshot.js), and the seconds of a shot of it that was left out
    this.released = null;
    this.spare = 0;
    this.jolt = null;
    // the camera behind the deploy screen of a mod, while it shows
    this.backdropCamera = () => this.backdrop && this.shotCamera(this.backdrop);
    this.backdrop = null;
    this.side = 0;
  }

  get isOn() {
    return !!this.scene;
  }

  get hasScreen() {
    const { flightHud, state } = this.shooter;
    return !!this.scene || !!this.riding || (state === 'intro' && !!flightHud?.drawsScenes);
  }

  // A scene of the script. at: a unit's number or a place; nothing leaves the camera at the player's own fleet.
  // With shots it cuts from one to the next. isWon makes it the ending of a battle that is still on.
  show({ title, detail, length, at, size = null, shots = [], isWon = null, shakes = false, stays = false }) {
    if (!/^(fly|deploy|dead)$/.test(this.shooter.state)) return;
    const long = Math.min(LONGEST_SCENE, Math.max(1, length || 6));
    this.scene = { kind: isWon === null ? 'Scene' : 'Ending', isWon: isWon ?? undefined, title, detail, length: long, began: seconds(), at: at || null, size, shots, shakes, stays, byScript: true };
    this.enter();
  }

  // The same after the player let go of the craft in it.
  showAfter(released, scene) {
    this.show(scene);
    this.released = released;
  }

  // After the battle: the camera stays with a ship of the side that won.
  showEnding(won) {
    if (!this.shooter.flightHud?.drawsScenes || !this.shooter.control.Ending_Time) return;
    this.scene = { kind: 'Ending', title: won ? 'Victory' : 'Defeat', detail: '', isWon: won, length: this.shooter.control.Ending_Time, began: seconds(), at: null, subject: this.shooter.biggest(won) };
    this.enter();
  }

  enter() {
    this.look = { angle: Math.random() * Math.PI * 2, last: null };
    this.shot = this.backdrop = this.jolt = this.released = null;
    this.next = this.spare = 0;
    document.body.classList.add('ss-scene');
    this.hold();
  }

  // Keeps the view and the deploy screen out of the way while a scene or a ride runs.
  hold() {
    const { shooter } = this;
    shooter.deploy.classList.add('hidden');
    shooter.r.cameraOverride = this.scene ? () => this.sceneCamera() : () => this.rideCamera();
  }

  // Every frame of the battle; true while the deploy screen has to wait.
  step() {
    const { scene } = this;
    if (scene && (scene.kind !== 'Ending' || scene.byScript) && seconds() - scene.began >= scene.length) this.end();
    if (!this.scene) this.stepRide();
    if (!this.scene && !this.riding) {
      this.stepBackdrop();
      return false;
    }
    this.stepShots();
    this.hold();
    return true;
  }

  // The next shot of the scene once its turn has come.
  stepShots() {
    const { scene, shot } = this;
    if (!scene?.shots?.[this.next] || (shot && seconds() < shot.until)) return;
    this.cutTo(scene.shots[this.next++]);
  }

  // A cut. Without a place for the camera the scene turns round the first of the ships instead.
  cutTo(shot) {
    const { scene } = this;
    if (!scene || !shot) return;
    if (shot.title !== null) scene.title = shot.title;
    if (shot.detail !== null) scene.detail = shot.detail;
    const units = shot.craft ? [this.craft(shot.craft)].filter(Boolean) : this.unitsOf(shot.units),
      left = scene.length - (seconds() - scene.began),
      length = (shot.length || Math.min(USUAL_SHOT, left)) + this.spare;
    this.spare = 0;
    if (!units.length) {
      // (the next one then has the time of a shot of the player's craft)
      if (shot.craft === 'Flown') this.spare = length;
      if (this.shot) this.shot.until = seconds();
      return;
    }
    if (shot.craft === 'Flown') {
      this.shot = this.begin({ release: this.released, unit: units[0], size: 0, name: null }, length);
      scene.subject = units[0];
      return;
    }
    const plan = this.plan(units, this.unitsOf(shot.beyond), shot, length);
    scene.subject = units[0];
    this.look.last = null;
    this.shot = this.begin(plan, length);
  }

  unitsOf(ids) {
    return ids.map(id => unitById(this.shooter.game, id)).filter(unit => unit && !unit.dead);
  }

  craft(side) {
    const { world, game, me } = this.shooter,
      flown = this.released?.unit;
    if (side === 'Flown') return flown && !flown.dead ? flown : null;
    // a player who flies none sees one of their side
    if (side === 'Mine') for (const craft of [me, flown]) if (craft?.isFighter && !craft.dead) return craft;
    return craftOf(world, unit => (unit.player.team === game.human?.team) === (side !== 'Enemy'));
  }

  viewsOf(names) {
    const known = this.shooter.screens.views;
    return names.filter(name => known[name]).map(name => [name, known[name]]);
  }

  plan(units, beyond, { all, views }, length) {
    const { world, r } = this.shooter,
      options = { length, aspect: r.width / Math.max(1, r.height), sun: lighting.sunDir.value, avoid: this.shot?.plan?.name };
    return all && units.length > 1 ? planWide(world, units, options) : planShot(world, units, beyond, this.viewsOf(views), options);
  }

  begin(plan, length) {
    const { shooter } = this,
      now = seconds();
    if (plan) shooter.setNear(Math.min(12, Math.max(1, plan.size * 0.03)));
    return {
      plan, began: now, last: now, until: now + length,
      ship: plan?.unit ? new Follower(plan.unit) : null,
      beyond: plan?.beyond ? new Follower(plan.beyond) : null,
      isComing: !!plan?.unit && isHidden(plan.unit)
    };
  }

  // The camera of a planned shot.
  shotCamera(shot) {
    const { r } = this.shooter,
      { plan, ship, beyond } = shot,
      now = seconds(),
      passed = Math.min(0.1, now - shot.last);
    shot.last = now;
    r.sceneShip = plan.unit || null;
    if (shot.isComing && !isHidden(plan.unit)) {
      shot.isComing = false;
      this.feel(plan.unit);
    }
    if (plan.release) {
      const { eye, look, lens } = releaseAt(plan.release, now - shot.began, passed);
      r.camera.position.set(...eye);
      this.aim(...look, lens);
      return;
    }
    const { eye, look, lens } = cameraAt(plan, now - shot.began, ship ? ship.step(passed) : plan.middle, beyond?.step(passed));
    r.camera.position.set(...eye);
    this.aim(...look, lensFor(lens, r.width / Math.max(1, r.height)));
    this.shake(now);
  }

  // A large ship that comes in or is lost near the camera of a scene that shakes.
  feel(unit) {
    if (!this.scene?.shakes || unit.isFighter || unit.isSquad) return;
    const { position } = this.shooter.r.camera,
      half = halfOf(unit),
      away = Math.hypot(unit.x - position.x, unit.y - position.y, (unit.z || 0) - position.z);
    this.jolt = { at: seconds(), strength: JOLT * Math.min(1, (half * 3) / Math.max(1, away)) };
  }

  shake(now) {
    if (!this.jolt) return;
    const since = now - this.jolt.at,
      strength = this.jolt.strength * this.shooter.liking.shake * Math.exp(-since * JOLT_FADES);
    if (strength < 0.0002) {
      this.jolt = null;
      return;
    }
    const { camera } = this.shooter.r;
    camera.rotateX(Math.sin(since * JOLT_PACE) * strength);
    camera.rotateY(Math.sin(since * JOLT_PACE * 0.77 + 1.4) * strength);
  }

  // Behind the deploy screen of a mod: the large ships of either side in turn (HUD.Set_Backdrop).
  stepBackdrop() {
    const { shooter } = this,
      { backdrop } = shooter.screens;
    if (!backdrop || !shooter.deployScreen?.isShown) {
      this.leaveBackdrop();
      return;
    }
    if (!this.backdrop || seconds() >= this.backdrop.until || this.backdrop.plan.unit.dead) {
      const plan = this.plan(this.largeShips(), [], backdrop, backdrop.length);
      if (plan) this.backdrop = this.begin(plan, backdrop.length);
      else if (this.backdrop) this.backdrop.until = seconds() + 1;
    }
    if (this.backdrop) shooter.r.cameraOverride = this.backdropCamera;
  }

  leaveBackdrop() {
    const { shooter } = this;
    if (!this.backdrop) return;
    this.backdrop = null;
    shooter.r.sceneShip = null;
    if (shooter.r.cameraOverride !== this.backdropCamera) return;
    shooter.r.cameraOverride = null;
    this.usualLens();
  }

  // Some of the largest ships of one side in any order; the other side has the next turn.
  largeShips() {
    const { world, game } = this.shooter,
      ownTurn = this.side++ % 2 === 0,
      ships = world.units.filter(unit => !unit.dead && !unit.isFighter && !unit.isPad && unit.hitA > 0 && !isHidden(unit) && unit.player?.id >= 0),
      side = ships.filter(unit => (unit.player.team === game.human?.team) === ownTurn).sort((one, other) => halfOf(other) - halfOf(one)).slice(0, LARGEST_SHIPS);
    return side.map(unit => ({ unit, turn: Math.random() })).sort((one, other) => one.turn - other.turn).slice(0, 3).map(row => row.unit);
  }

  usualLens() {
    const { shooter } = this,
      { camera } = shooter.r;
    shooter.setNear(shooter.camNear);
    camera.fov = shooter.camFov;
    camera.updateProjectionMatrix();
  }

  stepRide() {
    const { shooter } = this,
      lead = shooter.control.Ride_Arrival && shooter.state === 'deploy' ? leadOf(shooter.offers.buyer.arriving) : null,
      riding = lead?.hyper && !lead.dead ? lead : null;
    if (this.riding && !riding) {
      this.riding = null;
      this.giveBack();
    }
    if (riding && riding !== this.riding) this.rideFrom = seconds();
    this.riding = riding;
  }

  end() {
    if (this.shot?.plan && this.shooter.state === 'fly') this.shooter.setNear(this.shooter.flightNear);
    this.scene = this.shot = null;
    document.body.classList.remove('ss-scene');
    this.shooter.r.sceneShip = null;
    this.giveBack();
  }

  // The view of whatever the player does now.
  giveBack() {
    const { shooter } = this,
      { r, state } = shooter;
    if (state === 'over') return;
    if (state === 'fly') r.cameraOverride = dt => shooter.camera(dt);
    else if (state === 'dead') r.cameraOverride = dt => shooter.deadCamera(dt);
    else {
      r.cameraOverride = null;
      this.usualLens();
      if (state === 'deploy') shooter.deploy.classList.remove('hidden');
    }
  }

  // Alone a player can end a scene early.
  get canSkip() {
    return this.scene?.kind === 'Scene' && !this.scene.stays && !this.shooter.net;
  }

  skip() {
    if (this.canSkip) this.end();
  }

  subject() {
    const { shooter, scene } = this,
      unit = scene.subject || (Number.isInteger(scene.at?.unit) ? unitById(shooter.game, scene.at.unit) : scene.at ? null : shooter.biggest(true));
    shooter.r.sceneShip = unit;
    if (unit && !unit.dead) return { x: unit.x, y: unit.y, z: unit.z || 0, size: Math.max(120, unit.hitRadius || 0) };
    // (a joined page may not have the ship yet)
    return this.look.last || (Number.isFinite(scene.at?.x) ? { x: scene.at.x, y: scene.at.y, z: scene.at.z || 0, size: (scene.size || USUAL_PLACE) / 2 } : null);
  }

  // The shot of the scene, or a slow turn round its subject.
  sceneCamera() {
    if (this.shot?.plan) {
      this.shotCamera(this.shot);
      return;
    }
    const { camera } = this.shooter.r,
      { scene, look } = this,
      at = this.subject();
    if (!at) return;
    look.last = at;
    const share = ease(Math.min(1, (seconds() - scene.began) / scene.length)),
      angle = look.angle + share * 0.7,
      far = at.size * (3 - 0.7 * share);
    camera.position.set(at.x + Math.cos(angle) * far, at.y + Math.sin(angle) * far, at.z + at.size * (0.75 - 0.35 * share));
    this.aim(at.x, at.y, at.z, FOV);
  }

  // Behind the craft, where the pilot's own view is once it has arrived.
  rideCamera() {
    const { riding, shooter } = this;
    if (!riding) return;
    const { camera } = shooter.r,
      size = shooter.sizeOf(riding),
      ahead = _spot.set(Math.cos(riding.heading), Math.sin(riding.heading), 0),
      z = riding.z || 0;
    camera.position.set(riding.x - ahead.x * size * RIDE_BACK, riding.y - ahead.y * size * RIDE_BACK, z + size * 1.15);
    this.aim(riding.x + ahead.x * size * 18, riding.y + ahead.y * size * 18, z + size * 0.7, RIDE_FOV);
  }

  aim(x, y, z, fov) {
    const { camera } = this.shooter.r;
    camera.up.set(0, 0, 1);
    camera.lookAt(x, y, z);
    if (camera.fov === fov) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  // What the HUD of a mod gets to know about the scene.
  state() {
    const opening = this.scene ? null : this.shooter.openingScene(),
      { kind, title, detail, isWon, length, began } = this.scene || opening || {};
    if (!kind) return undefined;
    return { Kind: kind, Title: ownLine(title), Detail: ownLine(detail) || undefined, Is_Won: isWon, Length: length, Age: seconds() - began, Can_Skip: opening ? true : this.canSkip };
  }

  // The ride: Share is 1 in the tunnel and goes to 0 as the craft leaves it.
  arrival() {
    const { riding } = this;
    if (!riding?.hyper) return undefined;
    const frame = Math.max(0, riding.hyper.f),
      portal = portalOf(riding),
      out = portal ? -secondsToOpen(riding, this.shooter.sizeOf(riding) * RIDE_BACK) : (frame - HYPER.show) / LOGIC_FPS;
    return {
      Share: out < 0 ? 1 : Math.max(0, TUNNEL_END * (1 - out / LEAVES)),
      Time: seconds(),
      Left: Math.max(0, (HYPER.frames - frame) / LOGIC_FPS),
      Name: this.shooter.offers.buyer.arriving?.name || riding.name,
      Portal: portal ? { Color: portal.row.color, Deep_Color: portal.row.deep, Opens_In: Math.max(0, -out) } : undefined
    };
  }

  // Over the ground of a planet the pilot sees their craft come in, up out of black.
  drawFlyIn(g, width, height) {
    const black = arrivalBlack(seconds() - this.rideFrom);
    if (black <= 0) return;
    g.fillStyle = `rgba(0, 0, 0, ${black})`;
    g.fillRect(0, 0, width, height);
  }

  // True when a scene or a ride has the screen.
  draw(g, width, height) {
    const hud = this.shooter.flightHud;
    if (this.riding && !this.scene) {
      if (this.riding.world.ground) this.drawFlyIn(g, width, height);
      else hud?.drawArrival(g, width, height);
      return true;
    }
    if (!this.scene) return false;
    if (hud?.drawsScenes) hud.drawScene(g, width, height);
    else drawBars(g, width, height, this.scene);
    return true;
  }
}

function drawBars(g, width, height, { title, detail, began }) {
  const high = height * BARS,
    closed = high * Math.min(1, (seconds() - began) / BARS_CLOSE);
  g.save();
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, closed);
  g.fillRect(0, height - closed, width, closed);
  g.textAlign = 'center';
  g.fillStyle = '#eef3f8';
  g.font = `600 ${Math.round(high * 0.26)}px sans-serif`;
  g.fillText(ownLine(title) || '', width / 2, height - high * 0.55, width * 0.9);
  g.fillStyle = 'rgba(225, 234, 244, 0.7)';
  g.font = `600 ${Math.round(high * 0.15)}px sans-serif`;
  g.fillText(ownLine(detail) || '', width / 2, height - high * 0.24, width * 0.9);
  g.restore();
}
