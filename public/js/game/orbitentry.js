import * as THREE from 'three';
import { globeGeometry } from './planetaryflight.js';
import { CloudDeck } from './orbitclouds.js';
import { heightAt } from './terrain.js';
import { lighting } from '../model.js';

const CLEAR_AIR = new THREE.Vector2(15000, 30000); // cloud that hides nothing (from, to)

// Orbital Battlefront: the way into the atmosphere, for whatever carries the player down from the space battle (a
// drop ship's bay, see orbitride.js; a fighter flown down, see orbitcraft.js). `k` runs from 0 (in the space battle)
// to 1 (at the hand-over to the land battle).
//  - the planet below: the space map's own (its planet prop, the largest one below the battle) taken from its place
//    in the sky over the first `planet.reach` of the way down to under the craft; a map without one gets the
//    battlefield's planet as the galaxy draws it. Its edge `planet.from` (radians) below the horizon, coming up to
//    `planet.to`, moving with the horizontal component of the flight, lit
//    `planet.light` times as strongly as the galaxy lights it (its globe cut `planet.cut` times finer, to be seen
//    this close), `planet.haze` lost to the air before the cloud, gone in it by `planet.gone`
//  - the air: a haze of the battlefield's own fog colour from `haze` (the sky turning from black to it over `sky`),
//    cloud from `cloud` (white about the craft at the hand-over); the heat of entry glows outside the craft between
//    `glow.from` and `glow.to` (strongest at `glow.at`, `glow.most` of full)
//  - on the land battle's side the craft stays in the cloud `hold` seconds, then comes out of its underside over
//    `clear` seconds, the cloud thinning in patches; sooner if it comes down faster: out of it by `low` of the way
//    from where it came in to the ground
// far: the fog's reach (space units) before the haze; thick: inside the cloud (either side's units), past what
// the craft keeps clear round the eye (its bay, or the craft in front of the camera); patch: how much the cloud's
// thickness varies as it streams past
// leave: how long (s) the cloud's white takes to go from the air a craft climbs back into
// deck: the banks of the cloud deck (see orbitclouds.js): where the eye is in it (0 its underside, 1 its top) on the
// way down, from `look` (its tops far below) to the hand-over, `show` (from, to) how they come into view; on the
// land battle's side from the middle of it down to `under` below it, `go` of the way out of the cloud before the
// banks overhead start to fade; their colour `tint` (`air` of the way to the planet's air, `bright` times as bright
// deep in the cloud, lit all round; seen from under the deck at least `below` of that, the sky's light on them), and in space how far past the air's reach anything is drawn
// (`cut` times it: none of the space battle shows through the cloud)
export const ENTRY = {
  planet: { from: 0.40, to: 0.055, altitude: 2400, size: 0.45, light: 0.5, cut: 6, haze: 0.45, gone: 0.95, reach: 0.4, rim: 0.3 },
  haze: 0.35,
  sky: 0.3,
  cloud: 0.70,
  glow: { from: 0.25, at: 0.55, to: 0.85, most: 0.32, color: [1, 0.42, 0.14] },
  hold: 0.75,
  clear: 6.25,
  low: 0.72,
  far: 90000,
  thick: 45,
  patch: 0.6,
  // the colour inside the cloud, and the air's when the battlefield has no fog of its own
  leave: 1.2,
  white: [0.86, 0.88, 0.91],
  air: [0.62, 0.74, 0.88],
  deck: {
    look: [
      [0.55, 2.2],
      [0.72, 1],
      [1, 0.5]
    ],
    show: [0.38, 0.74],
    under: -0.8,
    go: 0.55,
    tint: [0.97, 0.97, 0.99],
    air: 0.2,
    bright: 1.35,
    below: 0.6,
    cut: 1.04
  }
};

// where the eye is in the cloud deck at `k` of the way down
function deckAt(k) {
  const L = ENTRY.deck.look;
  if (k <= L[0][0]) return L[0][1];
  for (let i = 1; i < L.length; i++)
    if (k <= L[i][0]) return L[i - 1][1] + ((L[i][1] - L[i - 1][1]) * (k - L[i - 1][0])) / (L[i][0] - L[i - 1][0]);
  return L[L.length - 1][1];
}

export const smooth = (a, b, v) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

// how thick the cloud about the craft is now, 0 to 1 (thicker and thinner banks streaming past)
const patchy = t => 0.5 + 0.5 * (0.6 * Math.sin(t * 1.7) + 0.4 * Math.sin(t * 3.3 + 1.1));

const mixInto = (c, a, b, k) => c.setRGB(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);

// A globe's mesh made round enough to come close to: each triangle cut into n×n, its corners put back on the sphere
// (round `c`, radius r) and the rest of what each corner carries (its place on the texture, its tangents) blended
// between them, so the globe keeps its own look (whatever way its corners are stored, read back as plain numbers).
// T, realm: the three.js and the window whose arrays its renderer takes.
const GET = ['getX', 'getY', 'getZ', 'getW'];
function rounder(g, n, c, r, T, realm) {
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
          for (let d = 0; d < m; d++) o[v * m + d] = a * at[GET[d]](A) + b * at[GET[d]](B) + cc * at[GET[d]](C);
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
  const made = new T.BufferGeometry();
  for (const k of names) made.setAttribute(k, new T.BufferAttribute(out[k], g.attributes[k].itemSize));
  made.setIndex(new T.BufferAttribute(index.subarray(0, ix), 1));
  made.computeBoundingSphere();
  return made;
}

// a material of its own for a borrowed mesh: the lights and textures still shared, its opacity and depth its own
function ownMaterial(m) {
  const c = m.clone();
  if (m.uniforms) {
    c.uniforms = { ...m.uniforms };
    if (m.uniforms.opacity) c.uniforms.opacity = { value: m.uniforms.opacity.value };
  }
  return c;
}

export class OrbitEntry {
  constructor(link) {
    this.link = link;
    // the space side: who is going down (a token), how far (k), what it keeps clear round the eye (inner)
    this.by = null;
    this.k = 0;
    this.heat = 0;
    this.inner = 0;
    this.fog = null;
    this.sky = null;
    this.flare = false;
    this.planet = null;
    this.glowMesh = null;
    // the land side: seconds into the cloud (null: not in it) and what it keeps clear round the eye there
    this.cloudAt = null;
    this.cloudInner = null;
    this.shell = null;
    // the cloud deck's banks on either side (made when first seen), the space camera's own reach while it is cut
    // short, the air's reach there, and how far into the cloud a craft climbing out of the land battle is (0 to 1)
    this.spaceDeck = null;
    this.landDeck = null;
    this.farWas = null;
    this.reach = null;
    this.up = 0;
  }

  get shooter() {
    return this.link.shooter;
  }

  get ss() {
    return this.link.space?.spaceShooter || null;
  }

  // ---- the space side ----

  // Each frame of the way down: `by` going `k` of the way, keeping `inner` (space units) round
  // the eye clear of the air. False when someone else is going down.
  step(by, k, inner) {
    if (this.by && this.by !== by) return false;
    if (!this.by) {
      this.by = by;
      this.showPlanet(true);
    }
    const G = ENTRY.glow;
    this.k = k;
    this.inner = inner;
    this.heat = G.most * smooth(G.from, G.at, k) * (1 - smooth(G.at, G.to, k));
    this.spaceAir(k);
    return true;
  }

  // Place the planet and clouds around the camera as the craft moves.
  place(by, eye, craft, cloudHeight = null) {
    if (this.by !== by) return;
    this.placePlanet(eye, craft);
    this.placeGlow(eye);
    this.placeDeck(cloudHeight);
    this.cut();
  }

  // Out of the space side (down, or back up out of the air): the space game's own sky back.
  stop(by) {
    if (!this.by || this.by !== by) return;
    this.by = null;
    this.k = this.heat = 0;
    this.spaceSkyBack();
    this.showPlanet(false);
    if (this.glowMesh) this.glowMesh.visible = false;
    this.spaceDeck?.hide();
    this.uncut();
  }

  // the battlefield's air: its own fog colour, else ENTRY.air
  air() {
    const F = this.shooter.game.map?.environment?.fog;
    return F && F.on && F.color ? F.color : ENTRY.air;
  }

  // The space game's fog on the way down: none, then the planet's air, then cloud.
  spaceAir(k) {
    const L = this.link.lib?.lighting;
    if (!L) return;
    this.fog ||= { tint: L.fogTint.value.clone(), range: L.fogRange.value.clone() };
    const h = smooth(ENTRY.haze, ENTRY.cloud, k),
      c = smooth(ENTRY.cloud, 1, k);
    this.reach = null;
    if (!h) {
      L.fogTint.value.copy(this.fog.tint);
      L.fogRange.value.copy(this.fog.range);
      L.cloudRange.value.set(0, 0);
    } else {
      // (its reach closes in evenly as the air thickens, from far beyond everything to a few ships' lengths, then
      // to the cloud about the craft)
      const clear = 2500;
      let end = ENTRY.far * Math.pow(clear / ENTRY.far, h);
      if (c) end *= Math.pow(ENTRY.thick / clear, c) * (1 + ENTRY.patch * c * (patchy(performance.now() / 1000) - 0.5));
      // (outside the craft: what it keeps clear round the eye stays as clear as the craft itself)
      const inner = this.inner;
      L.fogRange.value.set(Math.max(inner, end * 0.66 * (1 - h)), end + inner);
      // (ships' shadows, their bolts and glows go in it with the ships)
      L.cloudRange.value.copy(L.fogRange.value);
      this.reach = end + inner;
      mixInto(L.fogTint.value, this.air(), ENTRY.white, Math.max(c, this.whiteLeft()));
    }
    this.spaceSky(L, h, smooth(ENTRY.haze, ENTRY.haze + ENTRY.sky, k));
  }

  // A craft back from the land battle leaves the cloud it came through: as white as there, then the air's own colour.
  comeUp() {
    this.cameUpAt = performance.now();
  }

  whiteLeft() {
    return 1 - smooth(0, ENTRY.leave, (performance.now() - (this.cameUpAt ?? -Infinity)) / 1000);
  }

  // The space game's sky in the same air: its domes (each with its own copy of the fog) and the sun's flare, gone
  // once the air is thick enough to hide the sun.
  spaceSky(L, h, blue) {
    const r = this.ss.r;
    if (!this.sky) {
      this.sky = [];
      for (const dome of r.skydomes)
        dome.root.traverse(o => {
          const u = o.isMesh && o.material?.uniforms;
          if (u?.fogRange && u.fogTint && u.fogRange !== L.fogRange) this.sky.push({ u, range: u.fogRange.value.clone(), tint: u.fogTint.value.clone() });
        });
    }
    // (the black of space giving way to the planet's sky over its own share of the way down, `blue` of it: the
    // domes are all about as far as the sky's reach, so a range that far over `blue` tints them that much)
    const far = (r.skyFar || 30000) / 1.1;
    for (const s of this.sky) {
      if (blue > 0.001) s.u.fogRange.value.set(0, far / blue);
      else s.u.fogRange.value.copy(s.range);
      s.u.fogTint.value.copy(L.fogTint.value);
    }
    if (h > 0.5 && r.post?.flare) {
      r.post.flare = false;
      this.flare = true;
    } else if (h <= 0.5 && this.flare && r.post) {
      r.post.flare = true;
      this.flare = false;
    }
  }

  // the space game's own air and sky back
  spaceSkyBack() {
    const L = this.link.lib?.lighting,
      r = this.ss?.r;
    if (L && this.fog) {
      L.fogTint.value.copy(this.fog.tint);
      L.fogRange.value.copy(this.fog.range);
      L.cloudRange.value.set(0, 0);
    }
    for (const s of this.sky || []) {
      s.u.fogRange.value.copy(s.range);
      s.u.fogTint.value.copy(s.tint);
    }
    if (this.flare && r?.post) r.post.flare = true;
    this.fog = null;
    this.sky = null;
    this.flare = false;
  }

  // The heat of entry outside the craft: a shell round the eye just past what it keeps clear (the craft's walls
  // hide it but for its windows), glowing most below and ahead where the air meets it.
  placeGlow(eye) {
    const lib = this.link.lib,
      r = this.ss?.r,
      v = this.heat;
    let G = this.glowMesh;
    if (!(v > 0.004) || !lib?.THREE || !r) {
      if (G) G.visible = false;
      return;
    }
    if (!G) {
      const T = lib.THREE,
        geo = new T.SphereGeometry(1, 32, 16),
        pos = geo.attributes.position,
        col = new Float32Array(pos.count * 3),
        [cr, cg, cb] = ENTRY.glow.color;
      for (let i = 0; i < pos.count; i++) {
        const w = 0.25 + 0.75 * smooth(0.1, -0.9, pos.getZ(i));
        col[i * 3] = cr * w;
        col[i * 3 + 1] = cg * w;
        col[i * 3 + 2] = cb * w;
      }
      geo.setAttribute('color', new T.BufferAttribute(new (this.link.frameEl?.contentWindow || globalThis).Float32Array(col), 3));
      G = this.glowMesh = new T.Mesh(
        geo,
        new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: T.BackSide, blending: T.AdditiveBlending })
      );
      G.frustumCulled = false;
      G.renderOrder = 50;
    }
    if (G.parent !== r.scene) r.scene.add(G);
    G.visible = true;
    G.material.opacity = v;
    G.position.copy(eye);
    G.scale.setScalar(Math.max(1, this.inner));
    G.updateMatrixWorld(true);
  }

  // The cloud deck's banks round the space game's eye: its tops far below coming up to the craft, then streaming
  // past it until the hand-over.
  placeDeck(cloudHeight) {
    const lib = this.link.lib,
      r = this.ss?.r,
      D = ENTRY.deck,
      amount = smooth(D.show[0], D.show[1], this.k);
    if (!lib?.THREE || !r) return;
    if (!(amount > 0)) return this.spaceDeck?.hide();
    const frame = this.link.frameEl?.contentWindow;
    this.spaceDeck ||= new CloudDeck(lib.THREE, frame || globalThis, frame?.document || document);
    r.camera.updateMatrixWorld();
    this.spaceDeck.draw(r.scene, r.camera, deckAt(this.k), this.inner, amount, this.deckTint(smooth(ENTRY.cloud, 1, this.k)), r.camera.far, this.reach ?? Infinity, cloudHeight);
  }

  // the banks' colour: white, a little of the planet's air in it; `inside` (0 to 1) how deep in the cloud the eye
  // is, where the light comes through all round and the banks' undersides are lit (`bright` times)
  deckTint(inside) {
    const t = ENTRY.deck.tint,
      a = this.air(),
      m = ENTRY.deck.air,
      lit = 1 + (ENTRY.deck.bright - 1) * inside,
      c = (this.tint ||= [0, 0, 0]);
    for (let i = 0; i < 3; i++) c[i] = (t[i] + (a[i] - t[i]) * m) * lit;
    return c;
  }

  // Nothing of the space battle past the air's reach: what the fog hides fully (and what it never covers, its
  // glows and bolts) is not drawn, so nothing shows through the cloud.
  cut() {
    const cam = this.ss?.r?.camera;
    if (!cam) return;
    if (this.reach === null) return this.uncut();
    if (this.farWas === null) this.farWas = cam.far;
    const far = Math.min(this.farWas, Math.max(this.inner * 2, this.reach * ENTRY.deck.cut));
    if (Math.abs(cam.far - far) > 1e-3) {
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  }

  uncut() {
    const cam = this.ss?.r?.camera;
    if (this.farWas === null || !cam) return;
    cam.far = this.farWas;
    cam.updateProjectionMatrix();
    this.farWas = null;
  }

  // ---- the planet below ----

  // The space map's planet: the largest of its scenery below the battle with a globe (not only flat glows).
  mapPlanet() {
    const space = this.link.space,
      r = this.ss?.r;
    let best = null,
      most = 0;
    for (const s of space?.scenery || []) {
      const g = s.group;
      if (!g || g.parent !== r?.scene || g.position.z >= 0) continue;
      let size = 0;
      g.updateMatrixWorld(true);
      g.traverseVisible(mesh => {
        if (!mesh.isMesh || !globeGeometry(mesh.geometry)) return;
        size = Math.max(size, mesh.geometry.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis());
      });
      if (size > most) {
        most = size;
        best = g;
      }
    }
    return best;
  }

  showPlanet(show) {
    const lib = this.link.lib,
      r = this.ss?.r,
      P = this.planet;
    if (!show) {
      if (P?.root) P.root.removeFromParent();
      for (const { copy } of P?.rim || []) copy.removeFromParent();
      if (P?.prop) P.prop.visible = P.propSeen;
      if (P?.sun && lib) {
        lib.planetLighting.sunDir.value.copy(P.sun);
        lib.planetLighting.sunColor.value.copy(P.sunColor);
      }
      if (P) P.sun = null;
      return;
    }
    if (!lib?.loadModel || !r) return;
    // (one per space map: its own planet if it has one)
    if (P?.prop && P.prop.parent !== r.scene) this.dropPlanet();
    if (!this.planet) {
      const prop = this.mapPlanet(),
        name = this.shooter.game.map?.planet,
        file = !prop && name && lib.db.type(name)?.str('Galactic_Model_Name');
      this.planet = { root: null, prop, r0: 1, fades: [], sun: null };
      this.planet.ready = prop ? this.borrowPlanet(prop) : file ? this.loadPlanet(file) : null;
    }
    const Q = this.planet;
    Q.previousX = Q.previousY = null;
    Q.rotation = null;
    if (Q.prop) Q.propSeen = Q.prop.visible;
    Promise.resolve(Q.ready).then(() => {
      if (!this.by || this.planet !== Q || !Q.root) return;
      r.bgScene.add(Q.root);
      const sun = lib.planetLighting.sunDir.value;
      if (!Q.sun) {
        Q.sun = sun.clone();
        Q.sunColor = lib.planetLighting.sunColor.value.clone();
      }
    });
  }

  // The map's own planet, drawn behind the battle as the sky is (a copy: the map's stays as it is, hidden while the
  // copy is shown).
  borrowPlanet(prop) {
    const root = prop.clone(true);
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.scale.set(1, 1, 1);
    this.prepGlobe(root, true);
    const P = this.planet;
    P.rim = this.borrowRim(prop);
    P.from = { pos: prop.position.clone(), scale: prop.scale.x, quat: prop.quaternion.clone() };
    P.base = prop.quaternion.clone();
    return this.readyToDraw(root);
  }

  // The glow round the map's planet: flat cards that only fit it seen from afar, so they fade as the craft nears it.
  borrowRim(prop) {
    const rim = [];
    prop.traverseVisible(card => {
      const material = card.isMesh && card.material;
      if (!material?.uniforms?.opacity || !material.userData.additive || globeGeometry(card.geometry)) return;
      const copy = card.clone(false);
      copy.material = ownMaterial(material);
      copy.material.depthTest = false;
      copy.matrixAutoUpdate = copy.frustumCulled = false;
      copy.renderOrder = 9;
      rim.push({ card, copy, opacity: material.uniforms.opacity.value });
    });
    return rim;
  }

  // The rim round the globe where it is now, `k` of the way there from its place in the sky.
  placeRim(k) {
    const { rim, from, root, r0 } = this.planet,
      left = 1 - smooth(0, ENTRY.planet.rim, k),
      size = (root.scale.x * r0) / (from.scale * r0);
    for (const { card, copy, opacity } of rim) {
      copy.visible = k > 0 && left > 0;
      if (!copy.visible) continue;
      if (copy.parent !== root.parent) root.parent.add(copy);
      card.updateWorldMatrix(true, false);
      copy.matrix.copy(card.matrixWorld);
      const place = copy.matrix.elements;
      for (let i = 0; i < 12; i++) place[i] *= size;
      place[12] = root.position.x + (place[12] - from.pos.x) * size;
      place[13] = root.position.y + (place[13] - from.pos.y) * size;
      place[14] = root.position.z + (place[14] - from.pos.z) * size;
      copy.updateMatrixWorld(true);
      copy.material.uniforms.opacity.value = opacity * left;
    }
  }

  // The globe once it can be drawn: until then the map's own planet stays, or the sky would be empty for a moment.
  async readyToDraw(root) {
    const P = this.planet,
      { renderer, camera, bgScene, post } = this.ss?.r || {};
    if (renderer?.compileAsync) {
      const parts = [root, ...(P.rim || []).map(({ copy }) => copy)],
        target = renderer.getRenderTarget();
      if (post?.active) renderer.setRenderTarget(post.ensureTargets().scene);
      const made = parts.map(part => renderer.compileAsync(part, camera, bgScene));
      renderer.setRenderTarget(target);
      await Promise.all(made).catch(() => {});
    }
    if (this.planet !== P) return;
    root.visible = false;
    P.root = root;
  }

  async loadPlanet(file) {
    const inst = await this.link.lib.loadModel(file).catch(() => null),
      P = this.planet;
    if (!inst || this.planet !== P) return;
    this.prepGlobe(inst.root, false);
    P.base = inst.root.quaternion.clone();
    await this.readyToDraw(inst.root);
    inst.root.visible = true;
  }

  // a globe drawn behind the battle as the sky is, its layers in their order, round enough to come close to, faded
  // into the air as the craft comes into it (the globe's own program has no fog)
  prepGlobe(root, own) {
    const P = this.planet,
      realm = this.link.frameEl?.contentWindow || globalThis;
    root.updateMatrixWorld(true);
    const excluded = [];
    let r0 = 0,
      n = 0;
    root.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      if (!globeGeometry(o.geometry)) {
        excluded.push(o);
        return;
      }
      if (own) o.material = Array.isArray(o.material) ? o.material.map(ownMaterial) : ownMaterial(o.material);
      const b = o.geometry.boundingSphere;
      o.geometry = rounder(o.geometry, ENTRY.planet.cut, b.center, b.radius, this.link.lib.THREE, realm);
      r0 = Math.max(r0, b.center.length() + b.radius * o.matrixWorld.getMaxScaleOnAxis());
      for (const m of [].concat(o.material)) {
        m.depthTest = false;
        m.depthWrite = false;
        if (m.uniforms?.opacity) {
          m.transparent = true;
          P.fades.push(m.uniforms.opacity);
        }
      }
      o.renderOrder = 10 + n++;
      o.frustumCulled = false;
    });
    // Detach after traversal. The discarded cards still share the map's
    // geometry and materials and must stay out of the copy's disposal pass.
    for (const mesh of excluded) mesh.removeFromParent();
    P.r0 = r0 || 1;
  }

  // the planet under the eye, its edge coming up toward the horizon on the way down, turning under the craft (the
  // map's own coming there from its place in the sky)
  placePlanet(eye, craft) {
    const P = this.planet,
      lib = this.link.lib;
    if (!P?.root || !P.root.parent) return;
    const E = ENTRY.planet,
      r = this.ss.r,
      kk = this.k,
      k = smooth(0, ENTRY.cloud, kk),
      b = P.from ? smooth(0, E.reach, kk) : 1,
      below = E.from + (E.to - E.from) * k,
      R = (r.skyFar || 30000) * E.size,
      D = R / Math.cos(below),
      root = P.root;
    // (the map's own drawn as itself until the way down takes it from its place)
    if (P.prop) {
      P.prop.visible = b > 0 ? false : P.propSeen;
      root.visible = b > 0;
    }
    // Approach along an arc. A straight line between the scenery and the
    // point below the passenger can take the globe right through the cabin.
    if (P.from && b < 1) {
      const direction = root.position.subVectors(P.from.pos, eye);
      const distance = Math.max(1, direction.length());
      const radius = Math.max(0.001, P.from.scale * P.r0);
      const initialAngle = Math.acos(Math.min(1, Math.max(-1, -direction.z / distance)));
      const angle = initialAngle * (1 - b);
      const bearing = Math.atan2(direction.y, direction.x);
      const horizon = Math.acos(Math.min(1, radius / distance));
      const size = radius * Math.pow(R / radius, b);
      const range = size / Math.cos(horizon + (below - horizon) * b);
      direction.set(Math.cos(bearing) * Math.sin(angle), Math.sin(bearing) * Math.sin(angle), -Math.cos(angle));
      root.position.multiplyScalar(range).add(eye);
      root.scale.setScalar(size / P.r0);
    } else {
      root.position.set(eye.x, eye.y, eye.z - D);
      root.scale.setScalar(R / P.r0);
    }
    // A turn changes the direction of the next step only. Scale the angle by
    // the distance to the globe so the ground does not race past near the cloud.
    const x = craft.x - (P.previousX ?? craft.x),
      y = craft.y - (P.previousY ?? craft.y),
      angle = (b * Math.hypot(x, y) * (D - R)) / (R * E.altitude);
    P.previousX = craft.x;
    P.previousY = craft.y;
    (P.axis ||= root.position.clone()).set(-y, x, 0).normalize();
    P.rotation ||= P.base.clone();
    P.increment ||= P.base.clone();
    P.rotation.premultiply(P.increment.setFromAxisAngle(P.axis, -angle)).normalize();
    root.quaternion.copy(P.rotation);
    root.updateMatrixWorld(true);
    if (P.rim) this.placeRim(b);
    // hazier as the air thickens (`planet.haze` of it at most, the sky's colour showing through), gone in the cloud
    const seen = (1 - E.haze * smooth(ENTRY.haze, ENTRY.cloud, kk)) * (1 - smooth(ENTRY.cloud, E.gone, kk));
    for (const u of P.fades) u.value = seen;
    // (lit from above as it comes under the craft: the battle is fought over the planet's day side; at the galaxy's
    // strength it would glare this close)
    if (P.sun && lib) {
      const sun = lib.planetLighting.sunDir.value,
        up = Math.abs(P.sun.z) + 0.9;
      sun.set(P.sun.x * (1 - 0.5 * b), P.sun.y * (1 - 0.5 * b), P.sun.z + (up - P.sun.z) * b).normalize();
      lib.planetLighting.sunColor.value.copy(P.sunColor).multiplyScalar(1 + (E.light - 1) * b);
    }
  }

  dropPlanet() {
    const P = this.planet;
    this.planet = null;
    if (!P?.root) return;
    P.root.removeFromParent();
    for (const { copy } of P.rim || []) {
      copy.removeFromParent();
      copy.material.dispose();
    }
    if (P.prop) {
      P.prop.visible = P.propSeen ?? P.prop.visible;
      // (the copy's own geometry and materials; its textures are the map's)
      P.root.traverse(o => {
        if (!o.isMesh) return;
        o.geometry?.dispose();
        for (const m of [].concat(o.material)) m?.dispose();
      });
    }
  }

  // ---- the land side ----

  prepareSurface() {
    this.landDeck ||= new CloudDeck(THREE, globalThis, document);
  }

  crossing(bearing) {
    this.prepareSurface();
    this.takeSpaceLights(bearing);
    this.landDeck.followDeck(Number.isFinite(this.spaceDeck?.x) ? this.spaceDeck : null, bearing);
    this.crossingReach = this.inner > 0 && this.reach ? this.reach / this.inner : null;
  }

  // The space battle's lights, turned to the battlefield (`bearing`): a craft in the cloud is lit the same on both sides.
  takeSpaceLights(bearing) {
    const source = this.link.lib?.lighting;
    if (!source) return;
    const up = new THREE.Vector3(0, 0, 1);
    this.flightLights = [];
    for (const name of ['sunDir','fillDir','fillDir2','sunColor','sunSpecular','fillColor','fillColor2','ambient']) {
      const value = source[name].value.clone();
      if (value.isVector3) value.applyAxisAngle(up, bearing);
      this.flightLights.push({name, value, saved:value.clone()});
    }
    this.wrap = source.fillWrap.value;
  }

  // How much of them there is on the land side: all of it on arrival, wearing off with `arrival`, and again on the way up
  // through the cloud.
  spaceLight(arrival) {
    return this.flightLights ? Math.max(arrival || 0, smooth(0.4, 0.95, this.up)) : 0;
  }

  // Limit the override to the visible surface pass. Shadows, other views and
  // the next frame still start from the map's own lighting.
  lightFlight(lights, amount) {
    for (const light of this.flightLights) {
      const target = lights[light.name].value;
      light.saved.copy(target);
      target.lerp(light.value, amount);
      if (target.isVector3) target.normalize();
    }
    this.savedWrap = lights.fillWrap.value;
    lights.fillWrap.value += (this.wrap - this.savedWrap) * amount;
  }

  restoreLights(lights) {
    for (const light of this.flightLights) lights[light.name].value.copy(light.saved);
    lights.fillWrap.value = this.savedWrap;
  }

  // From the hand-over, the land battle under the cloud: its fog laid over the map's own until the craft is out of
  // it. `inner`: what the craft keeps clear round the eye there (world units, asked each frame).
  cloud(inner) {
    this.cloudInner = inner;
    this.up = 0;
    if (this.cloudAt !== null) return;
    this.landDeck?.followDeck(null);
    this.landCloudHeight = null;
    this.cloudAt = 0;
    this.cloudH = null;
    this.shooter.game.fogOver = (tint, range) => this.landAir(tint, range);
  }

  // A fighter crossing the cloud in either direction: `f` of the way into the cloud above (0: under it, clear; 1: in the
  // thick of it, where the space battle takes over), `inner` what it keeps clear round the eye (world units).
  rise(f, inner, cloudHeight, unitScale = 1) {
    if (this.cloudAt !== null) return;
    f = Math.max(0, Math.min(1, f));
    if (!(f > 0)) {
      if (this.up > 0) this.clearLand();
      return;
    }
    this.landCloudHeight ??= cloudHeight;
    this.landUnitScale = unitScale;
    this.up = f;
    this.cloudInner = inner;
    this.shooter.game.fogOver = (tint, range) => this.landAir(tint, range);
  }

  // Whether the eye is in the cloud, on either side (a craft does not boost through it: the cloud is passed at
  // its own pace).
  clouded() {
    return this.cloudAt !== null || this.up > 0 || this.k >= ENTRY.deck.show[0];
  }

  // out of the cloud on the land battle's side: its own fog and sky back
  clearLand() {
    this.landCloudHeight = null;
    this.cloudAt = null;
    this.cloudInner = null;
    this.up = 0;
    if (this.shooter.game.fogOver) this.shooter.game.fogOver = null;
    this.landSky(null, null, 0);
    lighting.cloudRange.value.set(0, 0);
    this.groundLevel = null;
    // A pilot can climb back into the same banks after clearing their underside.
    this.landDeck?.hide();
    this.crossingReach = null;
    this.flightLights = null;
  }

  // how far out of the cloud the land battle's eye is (`e`: 0 in it, 1 clear of it), where it is in the deck
  // (`at`) and how much of the deck there is still to see (`amount`)
  landDepth() {
    const D = ENTRY.deck;
    if (this.cloudAt === null) {
      const f = this.up;
      return { e: 1 - f, at: D.under + (0.5 - D.under) * f, amount: smooth(0, 0.15, f) };
    }
    const t = this.cloudAt,
      all = ENTRY.hold + ENTRY.clear;
    return {
      e: smooth(ENTRY.hold, all, t),
      at: 0.5 + (D.under - 0.5) * Math.min(1, t / all),
      amount: 1 - smooth(ENTRY.hold + ENTRY.clear * D.go, all, t)
    };
  }

  // each land frame: out of the cloud by the land battle's clock (as the craft comes down by it)
  frame() {
    const now = this.shooter.world?.time || 0,
      dt = Math.max(0, Math.min(0.5, now - (this.cloudClock ?? now)));
    this.cloudClock = now;
    if (this.cloudAt === null) return;
    // (still coming down through space: the land battle is not seen yet, its cloud waits)
    if (this.by) return;
    this.cloudAt += dt;
    // A fast shuttle catches up to the underside as it descends.
    const cam = this.shooter.game.camera,
      w = this.shooter.world,
      all = ENTRY.hold + ENTRY.clear;
    if (cam && w?.terrain) {
      const h = cam.position.z - heightAt(w.terrain, cam.position.x, cam.position.y);
      // (from the highest it has been since the hand-over: the first frames may be from before the camera got there)
      this.cloudH = Math.max(this.cloudH ?? h, h);
      if (h < this.cloudH && this.cloudH > 0) {
        const descent = Math.min(1, (this.cloudH - h) / (this.cloudH * ENTRY.low));
        // A ridge or a delayed position update must not clear the entire deck in one frame.
        this.cloudAt += Math.min(dt * 0.5, Math.max(0, descent * all - this.cloudAt));
      }
    }
    if (this.cloudAt < all) return;
    this.clearLand();
  }

  // the land battle's fog in the cloud (after the map's own: its tint and range, which this changes)
  landAir(tint, range) {
    if (this.cloudAt === null && !(this.up > 0)) return;
    const { e, at, amount } = this.landDepth(),
      own = range.y > 0,
      far = own ? range.y : ENTRY.far,
      inner = Math.max(0, this.cloudInner?.() || 0),
      // Keep a broad band of haze between the cabin and the ground. Restore
      // the map's own near fog limit only after the distant terrain is visible.
      initial = this.crossingReach && inner ? inner * this.crossingReach : inner + ENTRY.thick,
      close = Math.min(far, initial + (inner + ENTRY.thick - initial) * smooth(0, 0.4, e)),
      end = close + (far - close) * e * (own ? 1 : e),
      restore = smooth(0.65, 1, e),
      start = Math.min(inner, close * 0.9) * (1 - restore) + (own ? range.x : far * 0.5) * restore;
    const to = own ? [tint.r, tint.g, tint.b] : ENTRY.white;
    mixInto(tint, ENTRY.white, to, e);
    // (the banks: streaming past, then overhead as the craft comes out under them, thinning away)
    const cam = this.shooter.game.camera;
    this.groundAir(range, Math.min(start, end - 0.001), end, e);
    // (this one ends out of reach, not in the map's own fog, or things far off would jump into sight as it is lifted)
    lighting.cloudRange.value.copy(range).lerp(CLEAR_AIR, smooth(0.5, 1, e));
    this.landSky(tint, 1 - e, cam ? cam.far : close);
    if (cam && inner > 0) {
      this.prepareSurface();
      cam.updateMatrixWorld();
      this.landDeck.draw(this.shooter.game.scene, cam, at, inner, amount, this.deckTint(Math.max(1 - e, ENTRY.deck.below)), cam.far, end, this.landCloudHeight, this.landUnitScale);
    }
  }

  // Air of `start` to `end` as it is with only `clear` (0 to 1) of the way out of the cloud behind the craft: thicker, so
  // that the ground under the eye comes through by that much. All of it is distance fog, so whatever stands on the
  // ground comes into sight, and goes, with the ground it stands on.
  groundAir(range, start, end, clear) {
    const cam = this.shooter.game.camera,
      terrain = this.shooter.world?.terrain;
    if (!cam || !terrain) return range.set(start, end);
    // (the ground's height where the passage began: a ridge passed over must not thin the cloud at once)
    this.groundLevel ??= heightAt(terrain, cam.position.x, cam.position.y);
    const down = Math.max(1, cam.position.z - this.groundLevel),
      seen = Math.max(0, Math.min(1, (end - down) / (end - start))) * clear,
      near = Math.min(start, down * 0.5),
      reach = seen < 1 ? Math.min(end, (down - near * seen) / (1 - seen)) : end,
      own = smooth(0.5, 1, clear);
    return range.set(near + (start - near) * own, reach + (end - reach) * own);
  }

  // A fading veil over the sky alone, behind everything on the ground (the fog hides that).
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

  dispose() {
    if (this.by) this.stop(this.by);
    this.clearLand();
    this.spaceDeck?.dispose();
    this.landDeck?.dispose();
    this.spaceDeck = this.landDeck = null;
    this.dropPlanet();
    if (this.glowMesh) {
      this.glowMesh.removeFromParent();
      this.glowMesh.geometry.dispose();
      this.glowMesh.material.dispose();
      this.glowMesh = null;
    }
  }
}
