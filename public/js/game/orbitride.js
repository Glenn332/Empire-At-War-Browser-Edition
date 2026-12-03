import * as THREE from 'three';
import { DIVE } from './orbitdive.js';

// Orbital Battlefront: a player riding a drop ship (see orbitdrops.js) starts in the space battle. From boarding
// until the transport dives out of it, the screen is the space game's, seen from inside the troop bay riding in the
// transport (waiting under its warship, then flying through the fight); then the landing shuttle carries the same
// bay on down over the land battle (shuttle.js, which follows the transport where it is drawn in the sky meanwhile,
// so the hand-over is where the dive ends). The land battle's bay stays the one the player walks in, with the land
// battle's keys and mouse, all the way: the bay in space only shows it, built in the space game's own scene (its
// modules are its own copies) where the transport is, with the riders and the player where they are in the land one.
// BAY: how far below the transport's middle the bay's floor is (times the bay's height), and the camera's near
// plane inside it (space units: the space game's own is far too deep for a room), and how much of the transport's
// dive it leans with

const BAY = { floor: 0.5, near: 0.3, lean: 0.25 };

// The way into the atmosphere. From the space battle the planet (the battlefield's own, as the galaxy draws it) lies
// below, its edge `planet.from` (radians) below the horizon, coming up to `planet.to` through the dive, turning
// `planet.spin` (radians a second, `planet.dive` more in the dive) under the craft, lit `planet.light` times as
// strongly as the galaxy lights it (its globe cut `planet.cut` times finer, to be seen this close), `planet.haze`
// lost to the air before the cloud, gone in it by `planet.gone` of the dive. Through the dive the craft comes into the planet's air: a haze
// of the battlefield's own fog colour from `haze` of the dive (the sky turning from black to it over `sky` of the
// dive), cloud from `cloud` of it (white about the craft at
// the hand-over to the land battle); the windows glow with the heat of entry between `glow.from` and `glow.to`
// (strongest at `glow.at`). On the land battle's side the shuttle stays in the cloud `hold` seconds, then comes out
// of its underside over `clear` seconds, the cloud thinning in patches.
// far: the fog's reach (space units) before the haze; thick: inside the cloud (either side's units), past `inner`
// times the bay's length; patch: how much the cloud's thickness varies as it streams past
const ENTRY = {
  planet: { from: 0.07, to: 0.04, spin: 0.004, dive: 0.03, size: 0.45, light: 0.5, cut: 6, haze: 0.45, gone: 0.95 },
  haze: 0.35,
  sky: 0.3,
  cloud: 0.78,
  glow: { from: 0.25, at: 0.55, to: 0.85, most: 0.32 },
  hold: 2.5,
  clear: 4.5,
  far: 90000,
  thick: 45,
  inner: 1.1,
  patch: 0.6,
  // the colour inside the cloud, and the air's when the battlefield has no fog of its own
  white: [0.86, 0.88, 0.91],
  air: [0.62, 0.74, 0.88]
};

const ENTRY_CSS = `
.orbit-entry { position: fixed; inset: 0; z-index: 70; pointer-events: none; display: none;
  background: radial-gradient(ellipse at 50% 55%, rgba(255,140,60,0) 40%, rgba(255,120,40,.5) 78%, rgba(255,90,30,.85) 100%); }
`;

const smooth = (a, b, v) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

// how thick the cloud about the craft is now, 0 to 1 (thicker and thinner banks streaming past)
const patchy = t => 0.5 + 0.5 * (0.6 * Math.sin(t * 1.7) + 0.4 * Math.sin(t * 3.3 + 1.1));

// A globe's mesh made round enough to come close to: each triangle cut into n×n, its corners put back on the sphere
// (round `c`, radius r) and the rest of what each corner carries (its place on the texture, its tangents) blended
// between them, so the globe keeps its own look. `realm`: the window whose arrays its renderer takes.
function rounder(g, n, c, r, realm) {
  const src = g.index ? g.index.array : null,
    tris = (src ? src.length : g.attributes.position.count) / 3,
    names = Object.keys(g.attributes),
    per = ((n + 1) * (n + 2)) / 2,
    out = {},
    index = new realm.Uint32Array(tris * n * n * 3);
  for (const k of names) out[k] = new realm.Float32Array(tris * per * g.attributes[k].itemSize);
  let v = 0,
    ix = 0;
  for (let t = 0; t < tris; t++) {
    const A = src ? src[t * 3] : t * 3,
      B = src ? src[t * 3 + 1] : t * 3 + 1,
      C = src ? src[t * 3 + 2] : t * 3 + 2,
      base = v,
      row = i => base + (i * (2 * n + 3 - i)) / 2;
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++, v++) {
        const b = i / n,
          cc = j / n,
          a = 1 - b - cc;
        for (const k of names) {
          const at = g.attributes[k],
            m = at.itemSize,
            o = out[k];
          for (let d = 0; d < m; d++) o[v * m + d] = a * at.array[A * m + d] + b * at.array[B * m + d] + cc * at.array[C * m + d];
        }
        const p = out.position,
          x = p[v * 3] - c.x,
          y = p[v * 3 + 1] - c.y,
          z = p[v * 3 + 2] - c.z,
          l = Math.hypot(x, y, z) || 1;
        p[v * 3] = c.x + (x / l) * r;
        p[v * 3 + 1] = c.y + (y / l) * r;
        p[v * 3 + 2] = c.z + (z / l) * r;
        if (out.normal) {
          out.normal[v * 3] = x / l;
          out.normal[v * 3 + 1] = y / l;
          out.normal[v * 3 + 2] = z / l;
        }
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n - i; j++) {
        const p0 = row(i) + j,
          p1 = row(i + 1) + j,
          p2 = p0 + 1;
        index.set([p0, p1, p2], ix);
        ix += 3;
        if (j < n - i - 1) {
          index.set([p2, p1, p1 + 1], ix);
          ix += 3;
        }
      }
  }
  const made = new g.constructor(),
    Attr = g.attributes.position.constructor;
  for (const k of names) made.setAttribute(k, new Attr(out[k], g.attributes[k].itemSize));
  made.setIndex(new Attr(index.subarray(0, ix), 1));
  made.computeBoundingSphere();
  return made;
}

const mixInto = (c, a, b, k) => c.setRGB(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);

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
    this.clearing();
    if (!D) {
      if (!this.on) return;
      // out of the space battle at the end of its dive: down through the cloud on the land battle's side
      if (this.on.unit.leftSpace) this.inCloud(0);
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
    this.showPlanet(true);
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
    bay.place({ x: u.x, y: u.y }, u.heading || 0, (u.z || 0) - bay.H * BAY.floor, u.diving ? Math.max(0, -(u.pitch || 0)) * BAY.lean : 0, 0);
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
    // how far into its dive the transport is (0 before it)
    const k = (on.k = D.stage === 'dive' && u.diving ? Math.min(1, u.diving.t / DIVE.time) : 0),
      G = ENTRY.glow;
    on.dt = dt;
    on.heat = G.most * smooth(G.from, G.at, k) * (1 - smooth(G.at, G.to, k));
    this.glow(on.heat);
    this.spaceAir(k);
    // (the land battle under the cloud from the moment it is reached, so its first frame is in it)
    if (k >= 1) this.inCloud(0);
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
    // (the craft shaking in the heat of entry)
    const heat = this.on.heat || 0;
    if (heat > 0.01) {
      const t = performance.now() / 1000,
        a = heat * bay.H * 0.012;
      eye.x += Math.sin(t * 23) * a;
      eye.y += Math.sin(t * 19 + 1.3) * a;
      eye.z += Math.sin(t * 29 + 2.1) * a;
    }
    cam.up.set(0, 0, 1);
    cam.lookAt(eye.x + Math.cos(yaw) * cp, eye.y + Math.sin(yaw) * cp, eye.z + Math.sin(pitch));
    this.placePlanet(eye);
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
    this.spaceSkyBack(on);
    this.showPlanet(false);
    this.glow(0);
    on.bay.dispose();
    this.link.watchSpace(false);
  }

  // ---- the way into the atmosphere ----

  // the battlefield's air: its own fog colour, else ENTRY.air
  air() {
    const F = this.shooter.game.map?.environment?.fog;
    return F && F.on && F.color ? F.color : ENTRY.air;
  }

  // The space game's fog through the dive (k: 0 to 1): none, then the planet's air, then cloud.
  spaceAir(k) {
    const L = this.link.lib?.lighting,
      on = this.on;
    if (!L) return;
    on.fog ||= { tint: L.fogTint.value.clone(), range: L.fogRange.value.clone() };
    const h = smooth(ENTRY.haze, ENTRY.cloud, k),
      c = smooth(ENTRY.cloud, 1, k);
    if (!h) {
      L.fogTint.value.copy(on.fog.tint);
      L.fogRange.value.copy(on.fog.range);
    } else {
      // (its reach closes in evenly as the air thickens, from far beyond everything to a few ships' lengths, then
      // to the cloud about the craft)
      const clear = 2500;
      let end = ENTRY.far * Math.pow(clear / ENTRY.far, h);
      if (c) end *= Math.pow(ENTRY.thick / clear, c) * (1 + ENTRY.patch * c * (patchy(performance.now() / 1000) - 0.5));
      // (outside the bay: the riders in it stay as clear as its walls)
      const inner = on.bay.L * ENTRY.inner * c;
      L.fogRange.value.set(Math.max(inner, end * 0.66 * (1 - h)), end + inner);
      mixInto(L.fogTint.value, this.air(), ENTRY.white, c);
    }
    this.spaceSky(L, h, smooth(ENTRY.haze, ENTRY.haze + ENTRY.sky, k));
  }

  // The space game's sky in the same air: its domes (each with its own copy of the fog) and the sun's flare, gone
  // once the air is thick enough to hide the sun.
  spaceSky(L, h, blue) {
    const on = this.on,
      r = this.link.space.spaceShooter.r;
    if (!on.sky) {
      on.sky = [];
      for (const dome of r.skydomes)
        dome.root.traverse(o => {
          const u = o.isMesh && o.material?.uniforms;
          if (u?.fogRange && u.fogTint && u.fogRange !== L.fogRange) on.sky.push({ u, range: u.fogRange.value.clone(), tint: u.fogTint.value.clone() });
        });
    }
    // (the black of space giving way to the planet's sky over its own share of the dive, `blue` of the way in: the
    // domes are all about as far as the sky's reach, so a range that far over `blue` tints them that much)
    const far = (r.skyFar || 30000) / 1.1;
    for (const s of on.sky) {
      if (blue > 0.001) s.u.fogRange.value.set(0, far / blue);
      else s.u.fogRange.value.copy(s.range);
      s.u.fogTint.value.copy(L.fogTint.value);
    }
    if (h > 0.5 && r.post?.flare) {
      r.post.flare = false;
      on.flare = true;
    }
  }

  // the space game's own air and sky back after the ride
  spaceSkyBack(on) {
    const L = this.link.lib?.lighting,
      r = this.link.space?.spaceShooter?.r;
    if (L && on.fog) {
      L.fogTint.value.copy(on.fog.tint);
      L.fogRange.value.copy(on.fog.range);
    }
    for (const s of on.sky || []) {
      s.u.fogRange.value.copy(s.range);
      s.u.fogTint.value.copy(s.tint);
    }
    if (on.flare && r?.post) r.post.flare = true;
  }

  // From `t` seconds into the cloud on the land battle's side: the land battle's fog laid over the map's own until
  // the shuttle is out of it.
  inCloud(t) {
    if (this.cloudAt !== undefined && this.cloudAt !== null) return;
    this.cloudAt = t;
    const game = this.shooter.game;
    game.fogOver = (tint, range) => this.landAir(tint, range);
  }

  // (by the land battle's clock, as the shuttle comes down by it)
  clearing() {
    const now = this.shooter.world?.time || 0,
      dt = Math.max(0, Math.min(0.5, now - (this.cloudClock ?? now)));
    this.cloudClock = now;
    if (this.cloudAt === undefined || this.cloudAt === null) return;
    // (still riding through space: the land battle is not seen yet, its cloud waits)
    if (this.on) return;
    this.cloudAt += dt;
    if (this.cloudAt < ENTRY.hold + ENTRY.clear) return;
    this.cloudAt = null;
    if (this.shooter.game.fogOver) this.shooter.game.fogOver = null;
    this.landSky(null, null, 0);
  }

  // the land battle's fog in the cloud (after the map's own: its tint and range, which this changes)
  landAir(tint, range) {
    const t = this.cloudAt;
    if (t === undefined || t === null) return;
    const e = smooth(ENTRY.hold, ENTRY.hold + ENTRY.clear, t),
      own = range.y > 0,
      far = own ? range.y : ENTRY.far,
      // (the cloud starts outside the bay: the riders in it are as clear as its walls)
      inner = (this.shooter.waves?.room?.bay?.L || 0) * ENTRY.inner,
      // (the banks streaming past: more so as the cloud breaks up, gaps opening and closing)
      wobble = 1 + ENTRY.patch * (1 + e) * (patchy(performance.now() / 1000) - 0.5),
      end = Math.min(far, inner + ENTRY.thick * Math.pow(far / ENTRY.thick, e) * wobble),
      start = Math.min(end * 0.9, Math.max(inner * (1 - e), (own ? range.x : far) * e * e));
    const to = own ? [tint.r, tint.g, tint.b] : ENTRY.white;
    mixInto(tint, ENTRY.white, to, e);
    range.set(start, end);
    this.landSky(tint, 1 - e, end);
  }

  // The land battle's sky behind the cloud: its sky is drawn ahead of time, unfogged, so a shell of the cloud's colour
  // round the eye at the cloud's reach covers it as much as the cloud is thick (`thick`: 0 to 1; null: gone).
  landSky(tint, thick, reach) {
    const game = this.shooter.game,
      cam = game.camera;
    let S = this.shell;
    if (thick === null || !(thick > 0.004) || !cam) {
      if (S) S.visible = false;
      if (thick === null && S) {
        S.removeFromParent();
        S.geometry.dispose();
        S.material.dispose();
        this.shell = null;
      }
      return;
    }
    if (!S) {
      S = this.shell = new THREE.Mesh(
        new THREE.SphereGeometry(1, 32, 16),
        new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.BackSide })
      );
      S.frustumCulled = false;
      S.renderOrder = -1;
    }
    if (S.parent !== game.scene) game.scene.add(S);
    S.visible = true;
    S.material.color.copy(tint);
    S.material.opacity = thick;
    S.position.copy(cam.position);
    S.scale.setScalar(Math.min(reach, cam.far * 0.9));
    S.updateMatrixWorld(true);
  }

  // The heat of entry round the windows (0 to 1).
  glow(v) {
    let el = this.entryEl;
    if (!el) {
      if (!(v > 0.004)) return;
      const style = document.createElement('style');
      style.textContent = ENTRY_CSS;
      document.head.appendChild(style);
      el = this.entryEl = document.createElement('div');
      el.className = 'orbit-entry';
      document.body.appendChild(el);
      this.entryStyle = style;
    }
    const on = v > 0.004;
    el.style.display = on ? 'block' : 'none';
    // (flickering as the plasma does)
    if (on) el.style.opacity = (v * (0.85 + 0.15 * Math.sin(performance.now() / 45))).toFixed(3);
  }

  // The planet below the space battle, as the galaxy draws it (loaded once, shown in the space game's sky).
  showPlanet(show) {
    const lib = this.link.lib,
      r = this.link.space?.spaceShooter?.r;
    if (!show) {
      if (this.planet?.inst) r?.bgScene.remove(this.planet.inst.root);
      if (this.planet?.sun && lib) {
        lib.planetLighting.sunDir.value.copy(this.planet.sun);
        lib.planetLighting.sunColor.value.copy(this.planet.sunColor);
      }
      if (this.planet) this.planet.sun = null;
      return;
    }
    if (!lib?.loadModel || !r) return;
    if (!this.planet) {
      const name = this.shooter.game.map?.planet,
        file = name && lib.db.type(name)?.str('Galactic_Model_Name');
      this.planet = { inst: null, r0: 1, spin: 0, ready: file ? this.loadPlanet(file) : null };
    }
    Promise.resolve(this.planet.ready).then(() => {
      const P = this.planet;
      if (!this.on || !P?.inst) return;
      r.bgScene.add(P.inst.root);
      // (lit from above: the battle is fought over the planet's day side; at the galaxy's strength it would glare
      // this close)
      const sun = lib.planetLighting.sunDir.value,
        color = lib.planetLighting.sunColor.value;
      if (!P.sun) {
        P.sun = sun.clone();
        P.sunColor = color.clone();
      }
      sun.set(P.sun.x * 0.5, P.sun.y * 0.5, Math.abs(P.sun.z) + 0.9).normalize();
      color.copy(P.sunColor).multiplyScalar(ENTRY.planet.light);
    });
  }

  async loadPlanet(file) {
    const inst = await this.link.lib.loadModel(file).catch(() => null);
    if (!inst) return;
    inst.root.updateMatrixWorld(true);
    let r0 = 0,
      n = 0;
    const fades = [];
    inst.root.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      // (its flat glows face the galaxy map's camera, not one this close: the globe's own shading has its air)
      if ((o.geometry.attributes.position?.count || 0) <= 4) {
        o.visible = false;
        return;
      }
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const b = o.geometry.boundingSphere;
      o.geometry = rounder(o.geometry, ENTRY.planet.cut, b.center, b.radius, this.link.frameEl?.contentWindow || globalThis);
      r0 = Math.max(r0, b.center.length() + b.radius * o.matrixWorld.getMaxScaleOnAxis());
      // drawn behind the battle as the sky is, its layers in their order
      for (const m of [].concat(o.material)) {
        m.depthTest = false;
        m.depthWrite = false;
      }
      o.renderOrder = 10 + n++;
      o.frustumCulled = false;
      // (faded into the air as the craft comes into it: the globe's own program has no fog)
      if (o.material.uniforms?.opacity) {
        o.material.transparent = true;
        fades.push(o.material.uniforms.opacity);
      }
    });
    this.planet.fades = fades;
    this.planet.inst = inst;
    this.planet.r0 = r0 || 1;
    this.planet.base = inst.root.quaternion.clone();
  }

  // the planet under the eye, its edge coming up toward the horizon as the dive goes on, turning under the craft
  placePlanet(eye) {
    const P = this.planet,
      on = this.on;
    if (!P?.inst || !P.inst.root.parent) return;
    const E = ENTRY.planet,
      r = this.link.space.spaceShooter.r,
      k = smooth(0, 1, on.k),
      below = E.from + (E.to - E.from) * k,
      R = (r.skyFar || 30000) * E.size,
      D = R / Math.cos(below),
      root = P.inst.root,
      h = on.D.unit.heading || 0;
    P.spin += (on.dt || 0) * (E.spin + E.dive * k);
    root.scale.setScalar(R / P.r0);
    root.position.set(eye.x, eye.y, eye.z - D);
    // (the ground going by under the craft the way it flies)
    (P.axis ||= root.position.clone()).set(-Math.sin(h), Math.cos(h), 0);
    root.quaternion.setFromAxisAngle(P.axis, -P.spin).multiply(P.base);
    root.updateMatrixWorld(true);
    // hazier as the air thickens (`planet.haze` of it at most, the sky's colour showing through), gone in the cloud
    const seen = (1 - E.haze * smooth(ENTRY.haze, ENTRY.cloud, on.k)) * (1 - smooth(ENTRY.cloud, E.gone, on.k));
    for (const u of P.fades) u.value = seen;
  }

  dispose() {
    this.end();
    if (this.cloudAt !== null && this.cloudAt !== undefined) this.shooter.game.fogOver = null;
    this.cloudAt = null;
    this.landSky(null, null, 0);
    this.entryEl?.remove();
    this.entryStyle?.remove();
    this.entryEl = null;
    if (this.planet?.inst) this.planet.inst.root.removeFromParent();
    this.planet = null;
  }
}
