import { DIVE } from './orbitdive.js';
import { smooth } from './orbitentry.js';
import { HYPER } from './sim.js';
import { HyperView } from './orbithyper.js';

// Orbital Battlefront: a player riding a drop ship (see orbitdrops.js) starts in the space battle. From boarding
// until the transport dives out of it, the screen is the space game's, seen from inside the troop bay riding in the
// transport (waiting under its warship, then flying through the fight); then the landing shuttle carries the same
// bay on down over the land battle (shuttle.js, which follows the transport where it is drawn in the sky meanwhile,
// so the hand-over is where the dive ends). The land battle's bay stays the one the player walks in, with the land
// battle's keys and mouse, all the way: the bay in space only shows it, built in the space game's own scene (its
// modules are its own copies) where the transport is, with the riders and the player where they are in the land one.
// BAY: how far below the transport's middle the bay's floor is (times the bay's height), and the camera's near
// plane inside it (space units: the space game's own is far too deep for a room), how much of the transport's dive
// it leans with, and how far it banks (radians) in the S-turns of its way down (one way then the other, from `turns`
// of the way down to the same short of the end), each side's windows dipping toward the planet in turn

const BAY = { floor: 0.5, near: 0.3, lean: 0.25, bank: 0.42, turns: 0.12 };

// The way into the atmosphere (the planet below, the air, the heat and the cloud) is the link's (see orbitentry.js):
// the bay keeps its own length round the eye clear of it (`inner` times), and shakes in the heat of entry.
const INNER = 1.1;

export class OrbitRide {
  constructor(link) {
    this.link = link;
    this.on = null;
  }

  get shooter() {
    return this.link.shooter;
  }

  // the player's own wave while it is in the space battle: its drop (the transport made and still in space)
  drop() {
    const R = this.shooter.waves?.room,
      drops = this.shooter.sky?.space?.drops;
    if (!R?.F || !R.bay || !drops || !this.link.lib || this.link.inSpace) return null;
    const D = drops.drops.find(d => d.F === R.F);
    return D && D.unit && !D.unit.dead && (D.stage === 'hold' || D.stage === 'fly' || D.stage === 'dive') ? D : null;
  }

  // each land frame (dt: real seconds)
  frame(dt) {
    const D = this.link.ready ? this.drop() : null;
    if (!D) {
      if (!this.on) return;
      // out of the space battle at the end of its dive: down through the cloud on the land battle's side
      if (this.on.unit.leftSpace) this.cloud();
      return this.end();
    }
    if (!this.on || this.on.D !== D) {
      if (this.on) this.end();
      this.start(D);
    }
    this.step(dt);
  }

  start(D) {
    const link = this.link,
      shooter = this.shooter,
      ss = link.space.spaceShooter,
      R = shooter.waves.room,
      player = D.unit.player,
      // the space game's world as the troop bay wants one (its scene, the sides' factions and colours)
      world = { scene: ss.r.scene, factions: shooter.game.factions, teamColorFor: () => player?.color },
      cam = ss.r.camera;
    const bay = new link.lib.TroopBay(world, R.F.side, R.bay.H);
    this.on = { D, R, bay, mine: () => this.camera(), cam: null, near: cam.near, fov: cam.fov, unit: D.unit, seats: new Set(), k: 0, at: performance.now() };
    this.hold(ss);
    link.watchSpace(true);
  }

  // The space game's screen for the ride: its camera ours and its own deploy screen out of the way (it takes them
  // back as its own state moves on, e.g. its intro ending, so this is kept up each frame)
  hold(ss) {
    const on = this.on,
      cam = ss.r.camera;
    // (its opening title is for a player who goes up to it, not one passing through)
    if (ss.state === 'intro') ss.endIntro();
    if (ss.r.cameraOverride !== on.mine) {
      on.cam = ss.r.cameraOverride;
      on.near = cam.near;
      on.fov = cam.fov;
      ss.r.cameraOverride = on.mine;
      ss.setNear(BAY.near);
    }
    ss.deploy?.classList.add('hidden');
    ss.passenger = true;
  }

  step(dt) {
    const on = this.on,
      { D, R, bay, seats } = on,
      u = D.unit,
      land = R.bay;
    this.hold(this.link.space.spaceShooter);
    // (the transport is not drawn round the riders, the bay being its inside: see orbitdrops.js awayOf)
    // (the bay going over with the transport's nose as it dives, `BAY.lean` as far: the eye stays level, as a
    // rider's does, so the windows lean down toward the planet)
    const dk = D.stage === 'dive' && u.diving ? Math.min(1, u.diving.t / DIVE.time) : 0,
      bank = BAY.bank * smooth(0, BAY.turns, dk) * (1 - smooth(1 - BAY.turns, 1, dk)) * Math.sin(dk * Math.PI * 2);
    bay.place({ x: u.x, y: u.y }, u.heading || 0, (u.z || 0) - bay.H * BAY.floor, u.diving ? Math.max(0, -(u.pitch || 0)) * BAY.lean : 0, bank);
    // the riders in their seats, chosen as the land bay chose them (same order, same seed)
    for (const e of R.F.load) {
      if (e.who !== 'bot' || seats.has(e.sid) || !land.sitters.has(e.sid)) continue;
      seats.add(e.sid);
      bay.sit(e.sid, this.shooter.waves.seatName(e), String(R.key));
    }
    const me = land.me;
    bay.me.x = me.x;
    bay.me.y = me.y;
    bay.me.yaw = me.yaw;
    bay.me.pitch = me.pitch;
    bay.rampOpen = false;
    bay.step(dt, null);
    // coming in out of hyperspace: its tunnel round the bay (see orbithyper.js)
    const h = u.hyper;
    if (h && !on.hyper && !on.hyperDone) on.hyper = new HyperView(this.link.lib.THREE, this.link.space.spaceShooter.r.scene, bay.L);
    if (on.hyper) {
      if (h) on.hyperH = h.h;
      if (!on.hyper.step(on.hyperH || 0, h ? h.f : null, HYPER.show, dt) && !h) {
        on.hyper.dispose();
        on.hyper = null;
        on.hyperDone = true;
      }
    }
    // how far into its dive the transport is (0 before it)
    const k = (on.k = dk);
    this.link.entry.step(this, k, dt, bay.L * INNER);
    // (the land battle under the cloud from the moment it is reached, so its first frame is in it)
    if (k >= 1) this.cloud();
    const now = performance.now();
    if (now - (this.at || 0) > 250) {
      this.at = now;
      const launch = D.stage === 'hold' ? Math.ceil(Math.max(0, D.wait - D.t)) : 0,
        n = R.F.load.length;
      const jumping = !!u.hyper && !u.hyper.shown;
      bay.screen(jumping ? ['HYPERSPACE', launch > 0 ? `ARRIVAL IN ${launch}` : 'DROPPING OUT', `TROOPS ${n}`] : launch > 0 ? ['STANDBY', `LAUNCH IN ${launch}`, `TROOPS ${n}`] : D.stage === 'dive' ? ['ATMOSPHERE', 'HOLD ON', `TROOPS ${n}`] : ['IN ORBIT', 'RUNNING THE FLEET', `TROOPS ${n}`]);
    }
  }

  // the space game's camera: the player's eye in the bay, looking where they look in the land one, as wide
  camera() {
    if (!this.on) return;
    const { D, bay } = this.on,
      cam = this.link.space.spaceShooter.r.camera,
      eye = bay.eyeWorld(cam.position),
      yaw = (D.unit.heading || 0) + bay.me.yaw,
      pitch = bay.me.pitch,
      cp = Math.cos(pitch),
      fov = this.shooter.game.camera?.fov;
    if (fov && cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    // (the craft shaking in the heat of entry)
    const heat = this.link.entry.by === this ? this.link.entry.heat : 0;
    if (heat > 0.01) {
      const t = performance.now() / 1000,
        a = heat * bay.H * 0.012;
      eye.x += Math.sin(t * 23) * a;
      eye.y += Math.sin(t * 19 + 1.3) * a;
      eye.z += Math.sin(t * 29 + 2.1) * a;
    }
    cam.up.set(0, 0, 1);
    cam.lookAt(eye.x + Math.cos(yaw) * cp, eye.y + Math.sin(yaw) * cp, eye.z + Math.sin(pitch));
    this.on.hyper?.place(eye);
    this.link.entry.place(this, eye, D.unit.heading || 0);
  }

  // down through the cloud on the land battle's side, the bay round the eye kept clear of it
  cloud() {
    this.link.entry.cloud(() => (this.shooter.waves?.room?.bay?.L || 0) * INNER);
  }

  end() {
    const on = this.on;
    this.on = null;
    if (!on) return;
    const ss = this.link.space?.spaceShooter;
    if (ss) {
      ss.passenger = false;
      ss.r.cameraOverride = on.cam;
      ss.r.camera.fov = on.fov;
      ss.r.camera.updateProjectionMatrix();
      ss.setNear(on.near);
      if (ss.state === 'deploy') ss.deploy?.classList.remove('hidden');
    }
    this.link.entry.stop(this);
    on.hyper?.dispose();
    on.bay.dispose();
    this.link.watchSpace(false);
  }

  dispose() {
    this.end();
  }
}
