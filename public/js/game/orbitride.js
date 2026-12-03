import { DIVE } from './orbitdive.js';

// Orbital Battlefront: a player riding a drop ship (see orbitdrops.js) starts in the space battle. From boarding
// until the transport dives out of it, the screen is the space game's, seen from inside the troop bay riding in the
// transport (waiting under its warship, then flying through the fight); then the landing shuttle carries the same
// bay on down over the land battle (shuttle.js, which follows the transport where it is drawn in the sky meanwhile,
// so the hand-over is where the dive ends). The land battle's bay stays the one the player walks in, with the land
// battle's keys and mouse, all the way: the bay in space only shows it, built in the space game's own scene (its
// modules are its own copies) where the transport is, with the riders and the player where they are in the land one.
// BAY: how far below the transport's middle the bay's floor is (times the bay's height), and the camera's near
// plane inside it (space units: the space game's own is far too deep for a room)

const BAY = { floor: 0.5, near: 0.3 };

// The way into the atmosphere, over the screen: through the dive the bay's windows glow with the heat of entry
// (strongest at `glowAt` of the dive) and fill with cloud from `cloudFrom` of it, white over the hand-over to the
// land battle; on the land battle's side the cloud thins out over `clear` seconds while the shuttle comes down out
// of it. `drift`: how fast (screen heights a second) the cloud streams up past the windows.
const ENTRY = { glow: 0.55, glowAt: 0.45, cloudFrom: 0.45, clear: 2.8, drift: 0.9 };

const ENTRY_CSS = `
.orbit-entry { position: fixed; inset: 0; z-index: 70; pointer-events: none; opacity: 0; display: none; }
.orbit-entry .glow { position: absolute; inset: 0; opacity: 0;
  background: radial-gradient(ellipse at 50% 55%, rgba(255,140,60,0) 35%, rgba(255,120,40,.55) 75%, rgba(255,90,30,.85) 100%); }
.orbit-entry .cloud { position: absolute; inset: -10%; opacity: 0;
  background:
    radial-gradient(ellipse 38% 22% at 22% 30%, rgba(255,255,255,.95), rgba(255,255,255,0) 70%),
    radial-gradient(ellipse 45% 25% at 70% 20%, rgba(245,248,252,.9), rgba(245,248,252,0) 70%),
    radial-gradient(ellipse 50% 30% at 40% 70%, rgba(235,240,246,.95), rgba(235,240,246,0) 70%),
    radial-gradient(ellipse 40% 24% at 85% 75%, rgba(255,255,255,.9), rgba(255,255,255,0) 70%),
    linear-gradient(rgba(225,232,240,.75), rgba(240,244,248,.85));
  background-size: 100% 60%; background-repeat: repeat-y; }
`;

const smooth = (a, b, v) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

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
    this.clearing(dt);
    if (!D) {
      if (!this.on) return;
      // out of the space battle at the end of its dive: down through the cloud on the land battle's side
      if (this.on.unit.leftSpace) this.clearAt = 0;
      else this.entry(0, 0);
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
    this.on = { D, R, bay, mine: () => this.camera(), cam: null, near: cam.near, fov: cam.fov, unit: D.unit, seats: new Set() };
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
    const { D, R, bay, seats } = this.on,
      u = D.unit,
      land = R.bay;
    this.hold(this.link.space.spaceShooter);
    // (the transport is not drawn round the riders, the bay being its inside: see orbitdrops.js awayOf)
    bay.place({ x: u.x, y: u.y }, u.heading || 0, (u.z || 0) - bay.H * BAY.floor, 0, 0);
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
    const k = D.stage === 'dive' && u.diving ? Math.min(1, u.diving.t / DIVE.time) : 0;
    this.entry(ENTRY.glow * smooth(0, ENTRY.glowAt, k) * (1 - smooth(ENTRY.glowAt, 1, k)), smooth(ENTRY.cloudFrom, 1, k));
    const now = performance.now();
    if (now - (this.at || 0) > 250) {
      this.at = now;
      const launch = D.stage === 'hold' ? Math.ceil(Math.max(0, D.wait - D.t)) : 0,
        n = R.F.load.length;
      bay.screen(launch > 0 ? ['STANDBY', `LAUNCH IN ${launch}`, `TROOPS ${n}`] : D.stage === 'dive' ? ['ATMOSPHERE', 'HOLD ON', `TROOPS ${n}`] : ['IN ORBIT', 'RUNNING THE FLEET', `TROOPS ${n}`]);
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
    cam.up.set(0, 0, 1);
    cam.lookAt(eye.x + Math.cos(yaw) * cp, eye.y + Math.sin(yaw) * cp, eye.z + Math.sin(pitch));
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
    on.bay.dispose();
    this.link.watchSpace(false);
  }

  // The entry over the screen: glow and cloud, each 0 to 1.
  entry(glow, cloud) {
    let el = this.entryEl;
    if (!el) {
      if (!glow && !cloud) return;
      const style = document.createElement('style');
      style.textContent = ENTRY_CSS;
      document.head.appendChild(style);
      el = this.entryEl = document.createElement('div');
      el.className = 'orbit-entry';
      el.innerHTML = '<div class="glow"></div><div class="cloud"></div>';
      document.body.appendChild(el);
      this.entryStyle = style;
    }
    const on = glow > 0.004 || cloud > 0.004;
    el.style.display = on ? 'block' : 'none';
    if (!on) return;
    el.style.opacity = 1;
    el.firstChild.style.opacity = glow.toFixed(3);
    const c = el.lastChild;
    c.style.opacity = cloud.toFixed(3);
    // (the cloud streams up past the windows as the craft comes down through it)
    c.style.backgroundPositionY = `${((-performance.now() / 1000) * ENTRY.drift * 60) % 60}%`;
  }

  // the cloud thinning out on the land battle's side after the hand-over (dt: real seconds)
  clearing(dt) {
    if (this.clearAt === undefined || this.clearAt === null) return;
    this.clearAt += dt;
    const left = 1 - this.clearAt / ENTRY.clear;
    this.entry(0, left > 0 ? smooth(0, 1, left) : 0);
    if (left <= 0) this.clearAt = null;
  }

  dispose() {
    this.end();
    this.entryEl?.remove();
    this.entryStyle?.remove();
    this.entryEl = null;
  }
}
