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

// (the space battle's ticks a second: how far another player's page carries the host's hyperspace frames on)
const TICKS = 30;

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
    if (!R?.bay || !this.link.lib || this.link.inSpace) return null;
    if (!R.F) return this.netDrop(R);
    if (!drops) return null;
    const D = drops.drops.find(d => d.F === R.F);
    return D && D.unit && !D.unit.dead && (D.stage === 'hold' || D.stage === 'fly' || D.stage === 'dive') ? D : null;
  }

  // On another player's page in multiplayer the host flies the wave (see shuttle.js sendDrops): its transport is
  // this page's copy of it in the space battle, its stage, launch, way out of hyperspace and dive as the host told
  // them (carried on between the host's word). Null once it is out of the space battle (the land battle takes over,
  // as alone) or before it is there.
  netDrop(R) {
    const N = this.shooter.waves.netDrops?.get(R.key),
      m = N?.m;
    if (!m) return null;
    if (m.st === 'out') {
      if (this.on && this.on.D === N.D) this.on.unit.leftSpace = !!m.left;
      return null;
    }
    if (m.st !== 'hold' && m.st !== 'fly' && m.st !== 'dive') return null;
    const space = this.link.world;
    let real = N.real;
    // (this page's copy of the host's battle knows the host's units by the host's own ids, see spacemirror.js)
    if (!real || real.dead || N.realId !== m.id || !space.units.includes(real)) {
      const got = this.link.space.mirror?.byW?.get(m.id);
      real = N.real = got && !got.dead && space.units.includes(got) ? got : null;
      N.realId = m.id;
    }
    if (!real) {
      // (gone from this page's copy a moment before the host's word that it is out: carried on in its dive)
      if (!N.D || this.on?.D !== N.D || m.st !== 'dive') return null;
      if (N.unit.diving) N.unit.diving.t = m.dv + (performance.now() - N.at) / 1000;
      return N.D;
    }
    // (its hull is the bay's inside: not drawn round the rider, as alone)
    real.ridden = true;
    const s = (performance.now() - N.at) / 1000,
      h = Array.isArray(m.hy) ? m.hy : null,
      U = (N.unit ||= {});
    Object.assign(U, {
      x: real.x,
      y: real.y,
      z: real.z || 0,
      heading: real.heading,
      player: real.player,
      dead: false,
      pitch: +m.p || 0,
      diving: m.dv >= 0 ? { t: m.dv + s } : null,
      // (held out in hyperspace, its arrival waits for its launch)
      hyper: h ? { f: h[0] + (m.st === 'hold' ? 0 : s * TICKS), h: h[1], shown: !!h[2] } : null
    });
    N.D ||= { unit: U, F: null };
    return Object.assign(N.D, { stage: m.st, wait: +m.l || 0, t: 0 });
  }

  // the wave's riders other than the player, [seat id, type name] (another player's page: as the host seated them)
  botSeats(R) {
    if (R.F) return R.F.load.filter(e => e.who === 'bot').map(e => [e.sid, this.shooter.waves.seatName(e)]);
    const V = R.V || this.shooter.waves.visuals.get(R.key);
    return (V?.seats || []).filter(x => !x[2]).map(x => [x[0], x[1]]);
  }

  // how many ride in the wave
  riders(R) {
    if (R.F) return R.F.load.length;
    return ((R.V || this.shooter.waves.visuals.get(R.key))?.seats || []).length;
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
    const bay = new link.lib.TroopBay(world, R.F ? R.F.side : shooter.me, R.bay.H);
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
    for (const [sid, name] of this.botSeats(R)) {
      if (seats.has(sid) || !land.sitters.has(sid) || !name) continue;
      seats.add(sid);
      bay.sit(sid, name, String(R.key));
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
        n = this.riders(R);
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
