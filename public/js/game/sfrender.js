// The renderer's Starfighter methods (Renderer, render.js): the background battle, hyperspace streaks and idle scenery.
import * as THREE from 'three';
import { BACKDROP_CRAFT, BACKDROP_OUTER, BACKDROP_SHIPS, SfBackdrop, layBackdrop, spreadBackdrop } from './sfbackdrop.js';
import { SfBackdropLink } from './sfbackdroplink.js';
import { SfBackdropArt, backdropKinds } from './sfbackdropart.js';
import { SF_SOURCES, sfSource } from './sffactions.js';
import { drawHyper } from './sfhyperfx.js';

const sfLook = new THREE.Vector3(),
  sfView = new THREE.Frustum(),
  sfViewMatrix = new THREE.Matrix4(),
  sfWide = new THREE.Frustum(),
  sfWideMatrix = new THREE.Matrix4();

const NO_SF_BACKDROP = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nobackdrop');

const NO_BD_THREAD = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nobdthread');

export const rendererMethods = ({ BACKDROP_LAYER, glowTex, boltTex, SpriteBatch, BoltBatch, sceneryWait, sceneryPhase, isOwnJump, _frustum, _sphere, _idleBox }) => ({
  // Starfighter modes: a ship's hyperspace jump is drawn by sfhyperfx.js (a lance of light, the hull drawn long as it
  // brakes or leaps, a flash, a wake), scaled to the ship. The regular battle keeps the original arrival (the darkened
  // hull and nothing else).
  hyperStreak(u, sp, bolts, world, lit) {
    // The pilot's own squadron rides the hyperspace tunnel (chaseview.js) instead: it flies in formation at full size
    // from the first frame, with no streak, flash or stretch, while the sim moves it across the battlefield out of sight.
    if (isOwnJump(u, world)) {
      if (u.obj.scale.x !== u.scale || u.obj.scale.y !== u.scale) {
        u.obj.scale.setScalar(u.scale);
        u.obj.updateMatrix();
      }
      if (u.hyperGlow) u.hyperGlow[3] = 0;
      return;
    }
    drawHyper(u, sp, bolts, lit, this.camera.position);
  },

  // Map props' idle animations in a Starfighter battle (they are neutral scenery, and cast no shadow): a prop out of
  // view does not step, and one in view steps at the lower rates of sceneryWait for its distance, catching up on the
  // time it skipped. _frustum is this frame's view.
  // A prop placed in a group of its own (main.js placeScenery) that has not moved since its matrices were last worked
  // out is marked still (userData.still), and draw leaves its matrices as they are: a step works out its model's own
  // (syncFromBones).
  stepIdlers(dt, cam) {
    const list = this.idlers;
    for (let i = 0; i < list.length; i++) {
      const a = list[i],
        root = a.inst.root;
      a.owed ??= sceneryPhase(i);
      const g = root.parent;
      if (g && g.parent === this.scene && g.children.length === 1 && !a.inst.billboards.length) {
        const k = (a.placed ||= new Float64Array(11)),
          p = g.position,
          q = g.quaternion,
          sc = g.scale;
        const still =
          k[10] === 1 && k[0] === p.x && k[1] === p.y && k[2] === p.z && k[3] === q.x && k[4] === q.y && k[5] === q.z && k[6] === q.w && k[7] === sc.x && k[8] === sc.y && k[9] === sc.z;
        if (!still) k.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w, sc.x, sc.y, sc.z, 1]);
        g.userData.still = still;
      }
      _idleBox.copy(a.inst.box).applyMatrix4(root.matrixWorld).getBoundingSphere(_sphere);
      const c = _sphere.center;
      if (!_frustum.intersectsSphere(_sphere) || sceneryWait(c.x, c.y, c.z, _sphere.radius, true, cam.position) > a.owed + dt) {
        a.owed += dt;
        continue;
      }
      a.step(dt + a.owed);
      a.owed = 0;
    }
  },

  // Starts loading particle effects before their first use (a Hero's Seismic Charge and its blast).
  warm(...files) {
    for (const f of files) if (f) this.fxParticles.ready(f);
  },

  // While a battle loads: takes every picture of the battle beyond it, so it is all there when the battle first shows. Gives
  // up after `most` milliseconds (the rest are then taken as the battle runs).
  async readySfBackdrop(world, most = 45000) {
    const until = performance.now() + most;
    do {
      this.updateSfBackdrop(world, 0, this.renderer);
      if (!this.sfBackdrop || (this.sfBackdropArt.done && this.sfBackdropArt.mesh?.parent)) return;
      await new Promise(r => setTimeout(r, 0));
    } while (performance.now() < until && !this.sfBackdropArt.gone && this.sfBackdropArt.tiles.length);
  },

  // The battle beyond a Fleet Battle's own (sfbackdrop.js), drawn with the backdrops.
  updateSfBackdrop(world, dt, r) {
    const mode = world?.starfighterMode;
    if (this.sfBackdropOf !== world) {
      this.sfBackdropOf = world;
      if (this.sfBackdrop) {
        for (const b of [this.sfBackdrop.glows, this.sfBackdrop.bolts, this.sfBackdrop.smoke]) {
          this.scene.remove(b.mesh);
          b.mesh.geometry.dispose();
          b.mesh.material.dispose();
        }
        if (this.sfBackdropArt.mesh) this.scene.remove(this.sfBackdropArt.mesh);
        this.sfBackdropArt.dispose();
        this.sfBackdropLink?.stop();
        this.sfBackdrop = this.sfBackdropArt = this.sfBackdropBall = this.sfBackdropLink = null;
        this.backdrops--;
      }
    }
    if (!this.sfBackdrop) {
      // (once the battle has its two sides)
      if (mode?.kind !== 'bf2_fleet_battle' || NO_SF_BACKDROP || mode.options?.noBackdrop || !(mode.teamState.size > 1)) return;
      const glows = new SpriteBatch(12000, glowTex()),
        bolts = new BoltBatch(7000, boltTex()),
        smoke = new SpriteBatch(10000, glowTex()),
        sides = [...mode.teamState.values()],
        teams = sides.map(s => s.team),
        kinds = sides.map(s => backdropKinds(world, s));
      // (the smoke takes light away, from the sky and the ships' pictures)
      smoke.mesh.material.blendSrc = THREE.ZeroFactor;
      smoke.mesh.material.blendDst = THREE.OneMinusSrcColorFactor;
      smoke.mesh.renderOrder = 4.5;
      for (const b of [glows, bolts, smoke]) {
        b.mesh.layers.set(BACKDROP_LAYER);
        this.scene.add(b.mesh);
      }
      // (a source with much longer ships lays it out as if they were the base game's, then grows it: spreadBackdrop)
      const K = SF_SOURCES[sfSource()]?.backdropSpread || 1,
        mx = (world.min.x + world.max.x) / 2,
        my = (world.min.y + world.max.y) / 2,
        inK = o => ({ ...o, x: mx + (o.x - mx) / K, y: my + (o.y - my) / K, ...(o.z != null ? { z: o.z / K } : {}), ...(o.r != null ? { r: o.r / K } : {}), ...(o.top != null ? { top: o.top / K } : {}) });
      const laid = spreadBackdrop(
        layBackdrop(world.battleSeed >>> 0, inK(world.min), inK(world.max), {
          floors: (mode.mapFloors?.() || []).map(inK),
          solids: (mode.mapSolids?.() || []).map(inK),
          lengths: kinds.map(k => k.map(x => x.length / K)),
          fame: kinds.map(k => k.map(x => x.fame)),
          lines: !!mode.options?.lines,
          // (half of it: half the ships and craft, so half the fire, in the same layout)
          ...(mode.options?.halfBackdrop ? { ships: BACKDROP_SHIPS / 2, outer: BACKDROP_OUTER / 2, craft: BACKDROP_CRAFT / 2 } : {})
        }),
        mx,
        my,
        K
      );
      this.sfBackdropArt = new SfBackdropArt(laid, kinds, world.min, world.max, { nearLeast: SF_SOURCES[sfSource()]?.backdropNear || 0 });
      // (how far it reaches from the middle of the map: the backdrop pass's far plane takes it all in)
      const mid = new THREE.Vector3((world.min.x + world.max.x) / 2, (world.min.y + world.max.y) / 2, 0);
      this.sfBackdropBall = new THREE.Sphere(mid, Math.max(0, ...laid.ships.map(q => Math.hypot(q.x - mid.x, q.y - mid.y, q.z) + q.length + (q.far || 0))));
      // (a source whose guns are not lasers gives each side's colour: sffactions.js gunTints)
      const own = SF_SOURCES[sfSource()]?.gunTints;
      const tints = teams.map((t, i) => {
        const empire = /EMPIRE|IMPERIAL|WARLORD/i.test(t?.factionName || t?.faction || '');
        if (own) return own[empire ? 'empire' : 'other'];
        return empire ? [0.25, 1, 0.3] : i ? [0.35, 0.55, 1] : [1, 0.25, 0.18];
      });
      this.sfBackdrop = new SfBackdrop(laid, glows, bolts, tints, smoke);
      // (its glows, bolts and smoke worked out on a thread of their own: ?nobdthread keeps them on the page)
      if (!NO_BD_THREAD) this.sfBackdropLink = new SfBackdropLink(this.sfBackdrop, laid, tints);
      this.sfBackdropAt = world.time;
      this.backdrops++;
    }
    // (between the battle's steps its time runs on with the frames, never more than a step ahead)
    this.sfBackdropAt = Math.max(world.time - 0.1, Math.min(world.time + 1 / 30, this.sfBackdropAt + (dt || 0)));
    const eye = this.camera.position;
    // (getWorldDirection also brings the camera's own matrices up to date)
    const look = this.camera.getWorldDirection(sfLook),
      sides = sfView.setFromProjectionMatrix(sfViewMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)).planes;
    if (!this.sfBackdropLink?.frame(this.sfBackdropAt, this.sfBackdropAt + (dt || 0), eye, look, this.camera, sfWide, sfWideMatrix)) this.sfBackdrop.frame(this.sfBackdropAt, eye, look, sides);
    const art = this.sfBackdropArt;
    if (!art.done) art.step(r);
    // (no fire before the ships it comes from)
    for (const b of [this.sfBackdrop.glows, this.sfBackdrop.bolts, this.sfBackdrop.smoke]) b.mesh.visible = art.done;
    if (art.mesh && !art.mesh.parent) {
      art.mesh.layers.set(BACKDROP_LAYER);
      this.scene.add(art.mesh);
    }
    art.near(this.sfBackdropAt, eye, this.scene, BACKDROP_LAYER, sides);
    art.place(this.sfBackdropAt, eye, sides);
  },

  // Draws what is on `layer` of the scene: the objects right under it that are on that layer, with all they hold. (The rest is
  // not even looked through: a Fleet Battle's ships have thousands of parts, and none of them is on a layer of its own.)
  drawLayer(r, cam, layer) {
    const scene = this.scene,
      all = scene.children;
    scene.children = all.filter(o => o.layers.isEnabled(layer));
    cam.layers.set(layer);
    try {
      r.render(scene, cam);
    } finally {
      scene.children = all;
      cam.layers.set(0);
    }
  }
});
