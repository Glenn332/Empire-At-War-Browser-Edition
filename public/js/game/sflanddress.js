// The life of a land map under a Starfighter battle (sfland.js), as the land game shows it and with its own parts where
// they can be used as they are: its weather, with its sound and lightning; burns where shots, craft and buildings hit the
// ground; the sky in shining things; props that move, smoke or burn; its animals; and the raid's buildings as damaged as
// they are, with their wrecks. Drawing and sound only: every page does this for itself, and none of it is sent.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { lighting, loadModel } from '../model.js';
import { loadALA, animName, AnimState } from '../ala.js';
import { basisOf } from '../particlesim.js';
import { loadParticles } from '../particles.js';
import { renderSkyAtlas, clearSkyAtlas } from '../skyreflect.js';
import { gfx } from '../gfx.js';
import { loadLandTables } from './landtables.js';
import { Decals } from './landdecals.js';
import { Wildlife, isAmbient } from './landlife.js';
import { lightningState, stepLightning } from './weatherlightning.js';
import { tendBase } from './sflandraid.js';
import { BaseShield, shieldLook } from './sflandshield.js';

const DEG = Math.PI / 180;
// Props' own smoke and steam run within `on` of the view and stop past `off`, the `most` nearest of them; those that move
// do so within `move`.
const NEAR = { on: 2600, off: 3000, most: 36, move: 2600 };
// A mark on the ground is laid this far over it (units).
const OVER = 0.9;
const DecalBatch = Object.getPrototypeOf(Decals);
const _m = new THREE.Matrix4(),
  _p = new THREE.Vector3();

// The land game's marks, on this ground instead of a map's own grid.
function onLand(land) {
  const n = { x: 0, y: 0, z: 1 };
  return function (i, x, y, w, h, angle) {
    land.normalAt(x, y, n);
    const z = land.heightAt(x, y);
    // (it is flat, the ground is not: laid over the highest of what it covers, and smaller where that would show)
    let k = 1,
      up = 0;
    for (; ; k *= 0.7) {
      up = 0;
      const r = (Math.max(w, h) * k) / 4;
      for (let gx = -2; gx < 3; gx++) for (let gy = -2; gy < 3; gy++) up = Math.max(up, land.heightAt(x + gx * r, y + gy * r) - z + (n.x * gx * r + n.y * gy * r) / n.z);
      if (up < 2.2 || k < 0.3) break;
    }
    this.up.set(n.x, n.y, n.z);
    this.q.setFromUnitVectors(this.Z, this.up).multiply(this.qz.setFromAxisAngle(this.Z, angle));
    this.mesh.setMatrixAt(i, this.m.compose(this.p.set(x, y, z + Math.min(up, 2.2) + OVER), this.q, this.s.set(w * k, h * k, 1)));
  };
}

// What the weather `phases` of a map (WeatherScenarios.xml) are `time` seconds into the battle: the same on every page.
// Each lasts its `seconds`, then turns into the next over its `ease` (as land.js steps them).
export function weatherAt(phases, time) {
  let t = time % phases.reduce((s, p) => s + p.seconds + p.ease, 0);
  for (let i = 0; i < phases.length; i++) {
    const a = phases[i],
      b = phases[(i + 1) % phases.length];
    if (t < a.seconds) return { name: a.name, level: a.strength, lightning: a.lightning || 0, fog: a.fog || 0 };
    t -= a.seconds;
    if (t < a.ease) {
      const mix = k => (a[k] || 0) + ((b[k] || 0) - (a[k] || 0)) * (t / a.ease);
      return { name: a.name, level: mix('strength'), lightning: mix('lightning'), fog: mix('fog') };
    }
    t -= a.ease;
  }
  return { name: 'clear', level: 0, lightning: 0, fog: 0 };
}

export class LandDress {
  // `root` takes what is drawn.
  constructor(renderer, world, land, root) {
    this.renderer = renderer;
    this.fx = renderer.fxParticles;
    this.world = world;
    this.land = land;
    this.root = root;
    this.env = land.source.environment;
    this.weather = { name: 'clear', level: 0, lightning: 0, fog: 0 };
    this.sky = { left: 5, wait: 0 };
    this.flash = lightningState();
    this.moving = [];
    this.smoking = [];
    this.wrecks = [];
    this.nextSound = null;
  }

  async ready() {
    const { land } = this;
    if (land.dome) this.shieldLook = await shieldLook(land.standing[0]?.faction);
    this.tables = await loadLandTables().catch(() => null);
    const s = this.tables?.scenarios.get(String(this.env?.weather || '').toUpperCase());
    if (s?.phases.length) {
      this.phases = s.phases;
      this.emitter = s.emitter;
      if (s.emitter) await Promise.resolve(loadParticles(s.emitter)).catch(() => null);
    }
    // the marks
    const at = { terrain: null, tables: this.tables, time: 0 };
    this.marks = new Decals(at, this.root);
    this.marks.seat = onLand(land);
    this.marks.colors = new DecalBatch(at, this.root, true);
    this.marks.colors.seat = this.marks.seat;
    this.marksOf = at;
    await this.props();
    await this.animals();
    await this.base();
  }

  // The props that move by themselves, and those with smoke, steam or lights of their own.
  async props() {
    const kinds = new Map();
    for (const o of this.land.things.list) {
      let k = kinds.get(o.file);
      if (!k) {
        const inst = await loadModel(o.file).catch(() => null),
          idle = inst && o.type.behaviors && /\bIDLE\b/i.test(o.type.str('Behavior') + ' ' + o.type.str('LandBehavior')) ? await Promise.resolve(loadALA(animName(o.file, 'IDLE'))).catch(() => null) : null;
        inst?.root.updateMatrixWorld(true);
        const fx = (inst?.proxies || []).filter(p => !p.hidden && !/engine/i.test(p.name) && !/_ALT[1-9]/i.test(p.name) && !/_ALT[1-9]/i.test(p.bone.name));
        for (const p of fx) this.fx.state(p.name);
        kinds.set(o.file, (k = { idle, fx }));
      }
      if (k.idle) {
        const inst = await loadModel(o.file),
          holder = new THREE.Group();
        holder.add(inst.root);
        holder.matrixAutoUpdate = false;
        holder.matrix.fromArray(o.m);
        for (const [name, mesh] of inst.meshByName) if (/SHADOW|COLLISION|STEALTH/i.test(name)) mesh.visible = false;
        this.root.add(holder);
        o.moves = true;
        this.moving.push({ x: o.x, y: o.y, holder, anim: new AnimState(inst, k.idle, { loop: true, speed: o.type.num('Idle_Anim_00_Rate_Mod', 1), time: Math.random() * k.idle.duration }) });
      }
      for (const p of k.fx) {
        _m.fromArray(o.m).multiply(p.bone.matrixWorld);
        this.smoking.push({ name: p.name, x: _m.elements[12], y: _m.elements[13], z: _m.elements[14], scale: o.scale, basis: basisOf(_m.elements), sys: null });
      }
    }
  }

  // The land game's animals (landlife.js), on this ground: they keep off its water.
  async animals() {
    const { land } = this,
      flat = { size: 3, heights: new Float32Array(9) },
      open = (x, y) => Math.abs(x) < land.halfX + 400 && Math.abs(y) < land.halfY + 400 && (land.water === null || land.heightAt(x, y) > land.water + 2);
    this.life = new Wildlife({ terrain: flat, units: [], isOpen: open, clear: () => true }, this.root, false);
    for (const o of land.objects) {
      const T = o.type,
        p = land.place(o.pos[0], o.pos[1]);
      if (isAmbient(T)) await this.life.add(T, p.x, p.y, o.rot[2] * DEG, o.scale || 1);
      else if (T.has('Spawned_Indigenous_Units_Type')) {
        const kinds = T.list('Spawned_Indigenous_Units_Type').map(n => db.type(n)),
          r = T.num('Spawn_Indigenous_Units_Radius', 80);
        if (!kinds.length || !kinds.every(t => t && isAmbient(t))) continue;
        for (let i = 0, n = Math.min(12, T.num('Spawned_Indigenous_Units_Quantity', 6)); i < n; i++)
          await this.life.add(kinds[i % kinds.length], p.x + (Math.random() - 0.5) * r, p.y + (Math.random() - 0.5) * r, Math.random() * 6.28);
      }
    }
  }

  // The raid's buildings as models with all their states of damage (land.standing, kept by sflandraid.js tendBase): shown
  // instead of the battle's own once they are damaged.
  async base() {
    for (const s of this.land.standing || []) {
      const owner = this.world.players.find(p => p.team.factionName === s.faction),
        inst = await loadModel(s.type.str('Space_Model_Name'), { teamColor: owner?.color || null, alts: true }).catch(() => null);
      if (!inst) continue;
      const holder = new THREE.Group();
      holder.add(inst.root);
      holder.position.set(s.x, s.y, s.z);
      holder.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), s.heading + Math.PI / 2);
      holder.scale.setScalar(s.type.num('Scale_Factor', 1));
      holder.visible = false;
      for (const [name, mesh] of inst.meshByName) if (/SHADOW|COLLISION|GIRDER|BLAST|MUZZLE|STEALTH|_SHD_/i.test(name)) {
          mesh.visible = false;
          mesh.userData.hiddenByDefault = true;
        }
      this.root.add(holder);
      holder.updateMatrixWorld(true);
      const fx = inst.proxies
        .filter(p => !/engine/i.test(p.name))
        .map(p => ({ name: p.name, alt: +(/_ALT(\d)/i.exec(p.name) || /_ALT(\d)/i.exec(p.bone.name) || [0, -1])[1], bone: p.bone, sys: null }))
        .filter(p => p.alt > 0);
      for (const p of fx) this.fx.state(p.name);
      this.wrecks.push({ s, inst, holder, fx, shown: 0, obj: holder, x: s.x, y: s.y, z: s.z, visualRadius: 220 });
    }
  }

  // How each of them looks now, and the shield.
  tend(dt) {
    const was = this.land.dome?.up;
    tendBase(this.world);
    if (this.land.dome) {
      this.shield ||= new BaseShield(this.land, this.root, this.shieldLook);
      this.shield.frame(dt);
      if (was && !this.land.dome.up && this.told) this.shieldGone();
      this.told = true;
    }
    for (const w of this.wrecks) {
      const { s } = w,
        // (a gun has no such models: it is gone, but for its smoke)
        own = !!w.inst.alts?.[s.alt] && s.alt > 0;
      w.holder.visible = own;
      if (s.unit?.model) {
        s.unit.model.root.visible = !own;
        // (the scaffold a building goes up in is part of its model, and some mods' has nothing of its own to hide it)
        w.scaffold ||= [...(s.unit.model.meshByName || [])].filter(([name]) => /GIRDER/i.test(name)).map(e => e[1]);
        for (const m of w.scaffold) m.visible = false;
      }
      if (s.unit && !s.unit.ownFx) {
        // (their fire and smoke come from here, by how damaged they are)
        s.unit.ownFx = true;
        if (s.unit.proxies) s.unit.proxies = s.unit.proxies.filter(p => !p.damage);
      }
      const at = s.gone ? 3 : s.alt;
      if (w.shown === at) continue;
      w.shown = at;
      w.inst.alts?.forEach((list, k) => list?.forEach(m => (m.visible = k === s.alt && !m.userData.hiddenByDefault)));
      if (s.gone) this.mark(s.stage === 1 ? 'Large_Explosion_Land' : 'Huge_Explosion_Land', s.x, s.y);
      const most = Math.max(0, ...w.fx.map(p => p.alt));
      for (const p of w.fx) {
        const on = p.alt === Math.min(at, most);
        if (!on) {
          p.sys?.release();
          p.sys = null;
        } else if (!p.sys) {
          p.bone.getWorldPosition(_p);
          const { x, y, z } = _p;
          p.sys = this.fx.spawn(p.name, f => ((f.x = x), (f.y = y), (f.z = z)), { scale: w.holder.scale.x, basis: basisOf(p.bone.matrixWorld.elements) });
        }
      }
    }
  }

  // The shield's fall: heard across the battle, and told by the pilot's officer.
  shieldGone() {
    const D = this.land.dome,
      ours = this.land.standing[0]?.faction === this.world.viewer?.team?.factionName,
      who = globalThis.game?.ui?.announcer?.();
    this.renderer.explosion(D.x, D.y, D.z + D.r * 0.6, 160, true);
    this.world.audio?.play?.('Unit_Star_Destroyer_Death_SFX');
    if (who) this.world.audio?.play?.(`${who}_${ours ? '' : 'ENEMY_'}BASE_SHIELD_OFFLINE`);
  }

  // Something of `size` across burns the ground at (x, y); a shot, when it has none.
  burn(x, y, size = 0) {
    if (this.land.water !== null && this.land.heightAt(x, y) < this.land.water) return;
    if (!size) this.marks.surface('EXPLOSION_SCORCH_MARK_TINY', x, y, 0, 'default');
    else this.mark(size < 45 ? 'Small_Explosion_Land' : size < 130 ? 'Large_Explosion_Land' : 'Huge_Explosion_Land', x, y);
  }

  // The burn explosion `name` leaves (as landdecals.js scorch, which asks a map's own grid what the ground is).
  mark(name, x, y) {
    const burn = db.type(name)?.str('Explosion_Scorch_Mark');
    if (burn) this.marks.surface(burn, x, y, 0, 'default');
  }

  frame(dt, r) {
    const { world, renderer } = this,
      eye = renderer.camera.position,
      now = performance.now();
    // the sky, for what shines (a few times over, as its textures come in)
    if (this.sky.left > 0 && now > this.sky.wait && renderer.bgScene.children.length) {
      this.sky.left--;
      this.sky.wait = now + 1000;
      renderSkyAtlas(r, renderer.bgScene);
    }
    this.marksOf.time = world.time;
    this.marks.update();
    this.tend(dt);
    const near2 = (o, d) => (o.x - eye.x) ** 2 + (o.y - eye.y) ** 2 < d * d;
    for (const o of this.moving) if ((o.holder.visible = near2(o, NEAR.move))) o.anim.step(dt);
    if (dt > 0) {
      this.life.update(dt, { x: eye.x, y: eye.y, r: NEAR.move });
      for (const c of this.life.list) {
        const on = near2(c, NEAR.move);
        c.holder.visible = on;
        if (on) c.holder.position.z = this.land.heightAt(c.x, c.y) + c.lift;
      }
    }
    if (now > (this.look || 0)) {
      this.look = now + 400;
      let n = 0;
      for (const p of this.smoking) p.d = Math.hypot(p.x - eye.x, p.y - eye.y);
      this.smoking.sort((a, b) => a.d - b.d);
      for (const p of this.smoking) {
        const on = gfx.particle > 0.3 && n < NEAR.most && p.d < (p.sys ? NEAR.off : NEAR.on);
        if (on) {
          n++;
          p.sys ||= this.fx.spawn(p.name, f => ((f.x = p.x), (f.y = p.y), (f.z = p.z)), { scale: p.scale, basis: p.basis });
        } else if (p.sys) {
          p.sys.release();
          p.sys = null;
        }
      }
    }
    if (this.phases) this.storm(dt, eye);
  }

  storm(dt, eye) {
    const W = (this.weather = weatherAt(this.phases, this.world.time)),
      cam = this.renderer.camera,
      audio = this.world.audio;
    if (this.emitter && W.level > 0.01 && !this.fall)
      this.fall = this.fx.spawn(this.emitter, f => {
        cam.getWorldDirection(_p);
        f.x = eye.x;
        f.y = eye.y;
        f.z = eye.z;
        f.dx = _p.x;
        f.dy = _p.y;
        f.dz = _p.z;
        f.energy = Math.min(1, this.weather.level);
      });
    else if (this.fall && (W.level <= 0.01 || this.fall.dead)) {
      this.fall.stop();
      this.fall = null;
    }
    const heard = list => (list || []).filter(e => e.weather === W.name && W.level >= e.from).sort((a, b) => b.from - a.from)[0],
      T = this.tables?.weatherAudio;
    this.land.weatherLoop = heard(T?.loops)?.event || '';
    const once = heard(T?.now);
    if (once && dt > 0) {
      const wait = () => once.lo + Math.random() * (once.hi - once.lo);
      if ((this.nextSound = (this.nextSound ?? wait()) - dt) <= 0) {
        audio?.play?.(once.event);
        this.nextSound = wait();
      }
    }
    const was = !!this.flash.light,
      light = stepLightning(this.flash, W.lightning, dt);
    if (light) {
      lighting.fillDir2.value.set(...light.dir);
      lighting.fillColor2.value.setRGB(light.strength, light.strength, light.strength);
    } else if (was) lighting.fillColor2.value.setRGB(0, 0, 0);
  }

  dispose() {
    clearSkyAtlas();
    this.land.weatherLoop = '';
    this.fall?.stop();
    for (const p of this.smoking) p.sys?.release();
    for (const w of this.wrecks) for (const p of w.fx) p.sys?.release();
    lighting.fillColor2.value.setRGB(0, 0, 0);
  }
}
