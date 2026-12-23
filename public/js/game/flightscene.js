// Short scenes of a battle fought from a craft: the opening, the ones a mode's script shows (HUD.Show_Scene), the ending,
// and the ride through hyperspace in a craft that arrives (the rule Ride_Arrival). A mod's HUD can draw over them
// (Draw_Scene and Draw_Arrival, see flighthud.js); without one a scene has black bars with its title.
import * as THREE from 'three';
import { unitById } from './battleids.js';
import { HYPER, LOGIC_FPS } from './sim.js';

export const LONGEST_SCENE = 20;
const BARS = 0.11; // of the height
const BARS_CLOSE = 0.8;
const TUNNEL_END = 0.65; // the share of a ride from which it leaves the tunnel
const LEAVES = 0.72; // and the seconds that takes
const FOV = 50;
const RIDE_FOV = 68;
const _spot = new THREE.Vector3();
const seconds = () => performance.now() / 1000;
const ease = share => share * share * (3 - 2 * share);
const leadOf = craft => (craft?.isSquad ? craft.fighters[0] : craft);

export class FlightScenes {
  constructor(shooter) {
    this.shooter = shooter;
    this.scene = null;
    this.riding = null;
    this.look = null;
  }

  get isOn() {
    return !!this.scene;
  }

  get hasScreen() {
    const { flightHud, state } = this.shooter;
    return !!this.scene || !!this.riding || (state === 'intro' && !!flightHud?.drawsScenes);
  }

  // A scene of the script. at: a unit's number or a place; nothing leaves the camera at the player's own fleet.
  show({ title, detail, length, at }) {
    if (!/^(fly|deploy|dead)$/.test(this.shooter.state)) return;
    this.scene = { kind: 'Scene', title, detail, length: Math.min(LONGEST_SCENE, Math.max(1, length || 6)), began: seconds(), at: at || null };
    this.enter();
  }

  // After the battle: the camera stays with a ship of the side that won.
  showEnding(won) {
    if (!this.shooter.flightHud?.drawsScenes) return;
    this.scene = { kind: 'Ending', title: won ? 'Victory' : 'Defeat', detail: '', isWon: won, length: this.shooter.control.Ending_Time, began: seconds(), at: null, subject: this.shooter.biggest(won) };
    this.enter();
  }

  enter() {
    this.look = { angle: Math.random() * Math.PI * 2, last: null };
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
    if (scene && scene.kind !== 'Ending' && seconds() - scene.began >= scene.length) this.end();
    if (!this.scene) this.stepRide();
    if (!this.scene && !this.riding) return false;
    this.hold();
    return true;
  }

  stepRide() {
    const { shooter } = this,
      lead = shooter.control.Ride_Arrival && shooter.state === 'deploy' ? leadOf(shooter.offers.buyer.arriving) : null,
      riding = lead?.hyper && !lead.dead ? lead : null;
    if (this.riding && !riding) {
      this.riding = null;
      this.giveBack();
    }
    this.riding = riding;
  }

  end() {
    this.scene = null;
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
      if (state === 'deploy') shooter.deploy.classList.remove('hidden');
    }
  }

  // Alone a player can end a scene early.
  get canSkip() {
    return this.scene?.kind === 'Scene' && !this.shooter.net;
  }

  skip() {
    if (this.canSkip) this.end();
  }

  subject() {
    const { shooter, scene } = this,
      unit = scene.subject || (Number.isInteger(scene.at?.unit) ? unitById(shooter.game, scene.at.unit) : scene.at ? null : shooter.biggest(true));
    shooter.r.sceneShip = unit;
    if (unit && !unit.dead) return { x: unit.x, y: unit.y, z: unit.z || 0, size: Math.max(120, unit.hitRadius || 0) };
    return this.look.last || (scene.at && { x: scene.at.x, y: scene.at.y, z: scene.at.z || 0, size: 400 });
  }

  // A slow turn round the subject.
  sceneCamera() {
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
    camera.position.set(riding.x - ahead.x * size * 4.3, riding.y - ahead.y * size * 4.3, z + size * 1.15);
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
    return { Kind: kind, Title: title, Detail: detail || undefined, Is_Won: isWon, Length: length, Age: seconds() - began, Can_Skip: opening ? true : this.canSkip };
  }

  // The ride: Share is 1 in the tunnel and goes to 0 as the craft leaves it.
  arrival() {
    const { riding } = this;
    if (!riding?.hyper) return undefined;
    const frame = Math.max(0, riding.hyper.f),
      out = (frame - HYPER.show) / LOGIC_FPS;
    return {
      Share: out < 0 ? 1 : Math.max(0, TUNNEL_END * (1 - out / LEAVES)),
      Time: seconds(),
      Left: Math.max(0, (HYPER.frames - frame) / LOGIC_FPS),
      Name: this.shooter.offers.buyer.arriving?.name || riding.name
    };
  }

  // True when a scene or a ride has the screen.
  draw(g, width, height) {
    const hud = this.shooter.flightHud;
    if (this.riding && !this.scene) {
      hud?.drawArrival(g, width, height);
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
  g.fillText(title || '', width / 2, height - high * 0.55, width * 0.9);
  g.fillStyle = 'rgba(225, 234, 244, 0.7)';
  g.font = `600 ${Math.round(high * 0.15)}px sans-serif`;
  g.fillText(detail || '', width / 2, height - high * 0.24, width * 0.9);
  g.restore();
}
