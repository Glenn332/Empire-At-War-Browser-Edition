// Draws the effects a mode asks for in <Battle_Effects> (battleeffects.js): what pilots see of a battle up close. All of
// it is drawing on each player's own page. Nothing here changes a hit, a unit or a random number of the battle. The
// renderer asks for each thing where it would draw its own, and draws its own when the answer is no.
import * as THREE from 'three';
import { loadTexture } from '../dds.js';
import { lighting } from '../model.js';
import { rowFor } from './battleeffects.js';
import { AbilityLooks } from './abilitylooks.js';
import { BattleFlak } from './battleflak.js';
import { BrokenCraft } from './brokencraft.js';
import { CraftBlasts } from './craftblasts.js';
import { hasLeapt } from './departure.js';
import { EffectCards } from './effectcards.js';
import { EngineFlames } from './engineflames.js';
import { boltTint } from './extrafx.js';
import { isJumping } from './groundarrival.js';
import { HullFires } from './hullfires.js';
import { HullMarks } from './hullmarks.js';
import { HullTones } from './hulltones.js';
import { isLeaving, JumpingHulls } from './jumpinghull.js';
import { LaserBatch } from './laser.js';
import { LostEngines } from './lostengines.js';
import { hangOn, nozzlesNow } from './movingnozzles.js';
import { isBehindPortal, portalOf } from './portalrules.js';
import { PortalView } from './portalview.js';
import { BoltBatch } from './render.js';
import { ShotStyles } from './shotstyles.js';
import { HYPER } from './sim.js';
import { tipsAmong, WingVapor } from './wingvapor.js';

const EFFECT_SIZE = 100; // the size explosion files are made for
const MOST_SYSTEMS = 450;
const MOST_BOLTS = 6000;
const WHITE = [1, 0.98, 0.94];
const ION = { body: [0.2, 0.5, 1], core: [0.4, 0.6, 0.8] };
const clamp01 = value => Math.min(1, Math.max(0, value));
const wave = (seed, scale = 127.1) => {
  const value = Math.sin(seed * scale + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

// ---- shots: half their width drawn and their length, by the width in their data ----
const DART = { wide: 0.4, long: 6 };
const BEAM = { wide: 0.95, long: 12 };
const STREAK_TIME = 0.035; // seconds of flight a shot is drawn longer by
const THIN = { wide: 0.25, long: 0.45 }; // a thin model's shot, by its data
// the pilot's own as they leave the gun
const OWN = { long: 4, wide: 1.15, after: 2, hold: 0.12, ease: 0.25 };
const FLASH_TIME = 0.05;
const FLASH_LIGHT = { time: 0.08, reach: 40, power: 2.4 };

const HURT = { most: 16, reach: 1500 };
const DUST = { box: 500, near: 12, fade: 90, streak: 0.02, most: 7, front: 0.2, dots: 2.5 };
const ARCS = { perSecond: 14, reach: 5000 };
const JUMP = { lead: 5, flight: 10, shutter: 0.8, places: 96, craft: 22, threads: 8, mostThreads: 60, leaving: 2000 };
const MOST_NOZZLES = 30;
const MOST_CORNERS = 16; // a mesh whose corners are the places of engines has no more (a Corellian ship has 15)

const _cell = { u: 0, v: 0, size: 0.5, r: 1, g: 1, b: 1 };
const NOT_MOVED = { shift: 0, faster: 0 };

const isIon = def => (def._ionShot ??= /ION/i.test(def.name));
const isDart = def => (def._dartShot ??= def.num('Projectile_Custom_Render', 0) === 2);

export class FlightEffects {
  constructor(renderer, effects, shooter) {
    this.renderer = renderer;
    this.effects = effects;
    this.shooter = shooter;
    this.world = null;
    this.dt = 0;
    this.boost = 0;
    this.eye = renderer.camera.position;
    this.batch = null;
    this.hurt = [];
    this.burning = new Map();
    this.stunned = new Map();
    this.threads = [];
    this.nozzles = new WeakMap();
    this.flameLooks = new Map();
    this.hulls = new Map();
    this.tips = new Map();
    this.jumped = new WeakSet();
    this.motes = Float32Array.from({ length: (effects.Dust?.amount || 0) * 4 }, (_, i) => wave(i, 12.9898));
    this.streaks = this.motes.length ? new BoltBatch(this.motes.length / 4, streakTexture()) : null;
    if (this.streaks) renderer.scene.add(this.streaks.mesh);
    this.hullFires = effects.Hull_Fires ? new HullFires(this, effects.Hull_Fires) : null;
    this.brokenCraft = effects.Broken_Craft ? new BrokenCraft(renderer, effects.Broken_Craft) : null;
    this.engineFlames = effects.Engine_Flames ? new EngineFlames(renderer) : null;
    this.lostEngines = effects.Engine_Flames ? new LostEngines(this) : null;
    this.wingVapor = effects.Wing_Vapor ? new WingVapor(renderer, effects.Wing_Vapor, unit => this.tipsOf(unit)) : null;
    this.craftBlasts = effects.Craft_Blasts
      ? new CraftBlasts(type => rowFor(effects.Craft_Blasts.craft, type.name.toUpperCase()) || effects.Craft_Blasts.usual)
      : null;
    this.portals = effects.Portals?.length ? new PortalView(renderer.scene) : null;
    this.cards = effects.Hull_Marks || effects.Craft_Blasts || this.portals ? new EffectCards(renderer.scene) : null;
    this.hullMarks = effects.Hull_Marks ? new HullMarks(effects.Hull_Marks.rows) : null;
    this.flak = effects.Flak ? new BattleFlak(this, effects.Flak) : null;
    this.jumpingHulls = effects.Hyperspace_Streaks?.stretch ? new JumpingHulls(this) : null;
    if (effects.picture) this.takePicture(effects.picture);
    this.styles = ShotStyles.wanted(effects.Shots) ? new ShotStyles(this, effects.Shots) : null;
    this.effectSizes = new Map();
    // what the abilities of <Pilot_Abilities> look like, in a mode with them
    this.abilityLooks = shooter.world.pilotAbilities ? new AbilityLooks(this) : null;
    this.hullTones = effects.Hull_Tones ? new HullTones(effects.Hull_Tones) : null;
    this.warm();
  }

  // The picture has four cells: the light of a laser and its core, and below them those of an ion shot. Each flies to the
  // top right.
  takePicture(name) {
    this.batch = new LaserBatch(MOST_BOLTS, false);
    this.batch.mesh.material.uniforms.map.value = loadTexture(name, { repeat: false });
    this.renderer.scene.add(this.batch.mesh);
  }

  // Loads the files before they are needed.
  warm() {
    const { Explosions, Strikes, Damaged_Craft, Broken_Craft, Engine_Flames, Flak, Hull_Fires } = this.effects;
    const files = [
      Explosions?.small,
      Explosions?.large,
      Explosions?.huge,
      Strikes?.hull,
      Strikes?.shield,
      Damaged_Craft?.smoke,
      Damaged_Craft?.fire,
      Broken_Craft?.fire,
      Engine_Flames?.usual.fire,
      ...(Engine_Flames?.craft || []).map(row => row.fire),
      Flak?.file,
      Hull_Fires?.fire,
      Hull_Fires?.smoke,
      Hull_Fires?.blast
    ];
    for (const name of new Set(files)) if (name) this.renderer.fxParticles.state(name);
  }

  dispose() {
    for (const { handle } of this.burning.values()) handle.release();
    this.burning.clear();
    this.hullFires?.dispose();
    this.brokenCraft?.dispose();
    this.engineFlames?.dispose();
    this.lostEngines?.dispose();
    this.wingVapor?.dispose();
    this.portals?.dispose();
    this.cards?.dispose();
    this.hullTones?.dispose();
    this.abilityLooks?.dispose();
    for (const batch of [this.batch, this.streaks]) {
      if (!batch) continue;
      this.renderer.scene.remove(batch.mesh);
      batch.mesh.geometry.dispose();
      batch.mesh.material.dispose();
    }
    this.streaks?.mesh.material.uniforms.map.value.dispose();
  }

  begin(world, dt) {
    this.world = world;
    this.dt = dt || 0;
    this.hurt.length = 0;
    this.hullFires?.begin();
    this.engineFlames?.begin(this.dt);
    this.portals?.begin(this.dt);
    if (world) this.flak?.step(this.dt);
    if (world) this.brokenCraft?.step(this.dt, world.ground);
    this.styles?.begin(world, this.dt, this.shooter.cockpit?.isInside ? this.flown : null);
    const { batch, renderer } = this;
    if (!batch) return;
    batch.begin();
    batch.mesh.material.uniforms.depthSpan.value.copy(renderer.pills.mesh.material.uniforms.depthSpan.value);
  }

  end() {
    this.drawHurt();
    this.portals?.end(this.cards, this.renderer.sprites, this.renderer.bolts);
    if (this.world) this.flak?.atCraft?.draw(this.renderer.sprites, this.renderer.bolts);
    if (this.world) {
      this.hullFires?.end();
      this.jumpingHulls?.end(this.dt, this.renderer.sprites);
    }
    this.engineFlames?.end();
    this.lostEngines?.end();
    if (this.world?.ground) this.wingVapor?.step(this.world.units, this.dt, placing, this.shooter.boosting ? this.flown : null);
    if (this.world) this.hullMarks?.step(this.dt, this.eye, this.cards);
    if (this.world)
      this.craftBlasts?.step(this.dt, {
        eye: this.eye,
        cards: this.cards,
        ground: this.world.ground,
        pieces: this.brokenCraft?.flying,
        flashes: this.shooter.liking.flashes
      });
    this.cards?.end();
    this.styles?.end(this.renderer.sprites, this.renderer.bolts);
    if (this.world) this.abilityLooks?.draw(this.world, this.dt);
    this.streaks?.begin();
    this.drawDust();
    this.streaks?.end();
    this.drawThreads();
    this.batch?.end();
  }

  // The craft this page's player flies, or null.
  get flown() {
    const { shooter } = this;
    return shooter.flying && shooter.kind === 'fighter' && !shooter.me.dead ? shooter.me : null;
  }

  // ---- explosions and strikes ----

  play(name, x, y, z, scale) {
    const particles = this.renderer.fxParticles;
    if (!name || particles.systems.length >= MOST_SYSTEMS || particles.state(name) !== 'ready') return false;
    particles.burst(name, x, y, z, scale, Infinity);
    return true;
  }

  explosion(x, y, z, size, big) {
    const files = this.effects.Explosions;
    if (!files) return false;
    const name = size >= files.hugeFrom ? files.huge : big ? files.large : files.small;
    return this.play(name, x, y, z || 0, size / EFFECT_SIZE);
  }

  // A craft that flew `way` is destroyed where its model `at` is: true when it goes to pieces.
  craftGone(unit, way, at = unit.obj) {
    const look = this.craftBlasts?.begin(unit, way, at.position, this.world?.ground);
    return !!this.brokenCraft?.begin(unit, way, at, look);
  }

  strike(x, y, z, shotName, absorbed, growth = 1) {
    if (!absorbed && this.world) this.hullMarks?.struck(this.world.units, x, y, z || 0, shotName);
    const strikes = this.effects.Strikes,
      row = strikes && shotName && rowFor(strikes.shots, shotName.toUpperCase());
    if (!row || (strikes.shipsOnly && !growth)) return false;
    const size = row.size * (growth || 1);
    return size > strikes.above && this.play(absorbed ? strikes.shield : strikes.hull, x, y, z || 0, size);
  }

  // The light where a shot with this effect lands. The effect itself plays as well.
  hitFlash(effect, x, y, z) {
    this.styles?.hit(effect, x, y, z);
  }

  // How large an effect on the model of a ship or craft is drawn, of its own size.
  effectSize(name) {
    const rows = this.effects.Effect_Sizes;
    if (!rows) return 1;
    let size = this.effectSizes.get(name);
    if (size === undefined) this.effectSizes.set(name, (size = rowFor(rows, name.toUpperCase())?.size ?? 1));
    return size;
  }

  // ---- shots ----

  // A line of the picture from (x, y, z), its front, back along its way.
  line(cell, x, y, z, dx, dy, dz, length, wide, tint, strength = 1) {
    const back = length / 2;
    _cell.u = cell % 2 ? 0.5 : 0;
    _cell.v = cell > 1 ? 0.5 : 0;
    _cell.r = tint[0] * strength;
    _cell.g = tint[1] * strength;
    _cell.b = tint[2] * strength;
    this.batch.add(x - dx * back, y - dy * back, z - dz * back, dx, dy, dz, length, wide, _cell);
  }

  // The kind of shot whose light a shot shows: its own, or the one its craft borrows.
  lookOf(shot) {
    return this.styles ? this.styles.lookOf(shot) : shot.def;
  }

  tintOf(shot) {
    if (shot.style) return shot.style.color;
    const def = this.lookOf(shot);
    return (def._ownTint ??= rowFor(this.effects.Shots?.colors || [], def.name.toUpperCase())?.color || (def === shot.def ? boltTint(def, shot.r, shot.g, shot.b) : boltTint(def)));
  }

  // Draws a shot whose look the mode describes in a row of its own, whatever model or particles it has. False for others.
  styled(shot, sprites, bolts, lights) {
    const style = this.styles?.styleOf(shot);
    if (!style) return false;
    const inverse = shot.speed > 0 ? 1 / shot.speed : 0;
    this.gunFlash(shot, inverse, sprites, lights);
    this.styles.draw(shot, style, inverse, sprites, bolts);
    return true;
  }

  // Whether the model of a craft's shot is so thin that it is drawn as a bolt instead.
  isThin(shot, look) {
    const least = this.effects.Shots?.thinModels;
    if (!least || !this.batch || shot.missile || !shot.from?.isFighter || !look.parts.length) return false;
    return (shot.def._thinModel ??= narrowest(look) * shot.def._shotModel.scale < least);
  }

  // Draws a shot without a model. False when the mode has no look for it.
  shot(shot, inverse, thin = false) {
    if (!this.effects.Shots || !this.batch) return false;
    const def = this.lookOf(shot),
      size = shot.from && !shot.from.isFighter ? this.effects.Shots.shipSize : 1,
      width = shot.width * (thin ? THIN.wide : size),
      length = shot.length * (thin ? THIN.long : size),
      flown = Math.max(0, shot.flown || 0),
      ion = isIon(def),
      dx = shot.vx * inverse,
      dy = shot.vy * inverse,
      dz = shot.vz * inverse;
    let wide, long;
    if (shot.from && shot.from === this.flown) {
      const past = clamp01((shot.age - OWN.hold) / OWN.ease);
      wide = width * (OWN.wide + (1 - OWN.wide) * past);
      long = Math.max(length, Math.min(length * (OWN.long + (OWN.after - OWN.long) * past), length + flown));
    } else {
      const shape = isDart(def) ? DART : BEAM;
      wide = width * shape.wide;
      // its tail never reaches back past the gun
      long = Math.min(Math.max(length, width * shape.long) + shot.speed * STREAK_TIME, length / 2 + flown);
    }
    const front = length / 2,
      x = shot.x + dx * front,
      y = shot.y + dy * front,
      z = shot.z + dz * front,
      cell = ion ? 2 : 0;
    this.line(cell, x, y, z, dx, dy, dz, long, wide, ion ? ION.body : this.tintOf(shot), 1.15);
    this.line(cell + 1, x, y, z, dx, dy, dz, long, wide, ion ? ION.core : WHITE);
    return true;
  }

  // The flash at the pilot's gun and its light on the craft. It goes along with the craft.
  gunFlash(shot, inverse, sprites, lights) {
    const flash = this.effects.Gun_Flash,
      craft = shot.from;
    if (!flash || !craft || shot.missile || shot.age >= FLASH_LIGHT.time || craft !== this.flown) return;
    // (the age of a shot seen leaving its gun runs with where it is drawn)
    const back = shot.shownFrom ? shot.age : (shot.flown || 0) * inverse,
      along = shot.age * (craft.speed || 0),
      level = Math.cos(craft.pitch || 0),
      x = shot.x - shot.vx * back + Math.cos(craft.heading) * level * along,
      y = shot.y - shot.vy * back + Math.sin(craft.heading) * level * along,
      z = shot.z - shot.vz * back + Math.sin(craft.pitch || 0) * along,
      [r, g, b] = isIon(shot.def) ? ION.body : this.tintOf(shot),
      left = 1 - shot.age / FLASH_TIME,
      bright = this.shooter.liking.flashes;
    if (left > 0) {
      sprites.add(x, y, z, flash.size * (0.7 + 0.3 * left), r, g, b, 0.9 * left * bright);
      sprites.add(x, y, z, flash.size * 0.4, 1, 0.96, 0.88, 0.9 * left * bright);
    }
    lights?.add(x, y, z, FLASH_LIGHT.reach, r, g, b, FLASH_LIGHT.power * bright * (1 - shot.age / FLASH_LIGHT.time), 1, 0);
  }

  // The glow and trail of a craft's missile or torpedo. True when its model is to stay hidden.
  missile(shot, sprites, look) {
    const glow = this.effects.Missile_Glow;
    if (!glow || !shot.from?.isFighter) return false;
    const name = shot.def.name.toUpperCase(),
      own = !look && shot.def.num('Projectile_Custom_Render', 0) > 0 ? LaserBatch.lookOf(shot.def) : null,
      [r, g, b] = own ? [own.r, own.g, own.b] : name.includes('TORP') ? glow.torpedo : glow.missile,
      size = own ? glow.size * 0.5 + shot.width * 2.2 : glow.size,
      lift = own ? 0.25 : 0;
    sprites.add(shot.x, shot.y, shot.z, size, Math.min(1, r + lift), Math.min(1, g + lift), Math.min(1, b + lift), 1.3);
    sprites.add(shot.x, shot.y, shot.z, size * 0.43, 1, 0.95, 0.85, 1.1);
    if (Math.random() < this.dt * 45) this.renderer.spawnParticle(shot.x, shot.y, shot.z, 0, 0, 0, size * 0.14, size * 0.24, 0.45, r * 0.7, g * 0.7, b * 0.7, 0.55);
    return !!look && glow.hidden.some(word => name.includes(word));
  }

  // ---- units ----

  unit(unit, sprites, bolts, lights = null) {
    this.hullTones?.unit(unit);
    this.hullMarks?.prepare(unit);
    if (this.portals && unit.hyper && portalOf(unit)) {
      const isOwn = this.isRiding(unit);
      this.portals.unit(unit, isOwn, lights);
      if (unit.hyper.shown && !isOwn) this.flames(unit);
      return;
    }
    if (isJumping(unit) || isLeaving(unit)) {
      this.jump(unit, sprites);
      return;
    }
    this.jumpingHulls?.burnUp(unit, sprites);
    this.hullFires?.unit(unit, sprites);
    if (this.effects.Ion_Lightning) this.lightning(unit, sprites, bolts);
    this.flames(unit);
    if (!unit.isFighter) return;
    this.engines(unit, sprites);
    this.watchHurt(unit);
  }

  watchHurt(unit) {
    const { Damaged_Craft: damaged } = this.effects;
    // the pilot's own would fill their view with smoke
    if (!damaged || !(unit.maxHealth > 0) || unit.health > unit.maxHealth * damaged.smokeBelow || unit === this.flown) return;
    const away = distance(this.eye, unit.x, unit.y, unit.z || 0);
    if (away < HURT.reach) this.hurt.push({ unit, away });
  }

  drawHurt() {
    const { Damaged_Craft: damaged } = this.effects;
    if (!damaged) return;
    if (this.hurt.length > HURT.most) this.hurt.sort((a, b) => a.away - b.away).length = HURT.most;
    const shown = new Map(this.hurt.map(({ unit }) => [unit, unit.health < unit.maxHealth * damaged.fireBelow ? damaged.fire : damaged.smoke]));
    for (const [unit, { name, handle }] of this.burning)
      if (shown.get(unit) !== name) {
        handle.release();
        this.burning.delete(unit);
      }
    const particles = this.renderer.fxParticles;
    for (const [unit, name] of shown) {
      if (!name || this.burning.has(unit) || particles.systems.length >= MOST_SYSTEMS || particles.state(name) !== 'ready') continue;
      const size = Math.min(9, Math.max(3, (unit.visualRadius || 10) * 0.45)),
        handle = particles.spawn(name, frame => woundOf(unit, size, frame), { scale: size / 5 });
      if (handle) this.burning.set(unit, { name, handle });
    }
  }

  // The flames of a unit's engines. The pilot sees none of their own from inside.
  flames(unit) {
    const { engineFlames, shooter } = this,
      isOwn = unit === this.flown;
    if (!engineFlames || !unit.isMobile || (isOwn && shooter.cockpit?.isInside)) return;
    // (over land water may mirror what is behind the camera)
    if (unit.isFighter && !isOwn && !this.world.ground && engineFlames.isBehind(unit)) return;
    const asked = isOwn && { throttle: shooter.throttle, boost: shooter.boosting ? 1 : shooter.cruising || 0 };
    const look = this.flameLook(unit.type),
      all = this.nozzlesOf(unit);
    let nozzles = this.lostEngines.working(unit, unit.isFighter ? nozzlesNow(all, unit) : all, look.fire);
    if (unit.hyper) nozzles = this.throughPortal(unit, nozzles);
    if (nozzles.length) engineFlames.draw(unit, nozzles, look, placing(unit), asked, stunnedUntil(unit) > this.world.time, all.length);
  }

  // The places of a unit that are on this side of the portal it comes through.
  throughPortal(unit, places) {
    const place = placing(unit);
    return places.filter(({ x, y, z }) => {
      place(x, y, z);
      return !isBehindPortal(unit, _at.x, _at.y);
    });
  }

  flameLook(type) {
    const { usual, craft } = this.effects.Engine_Flames;
    if (!this.flameLooks.has(type)) this.flameLooks.set(type, rowFor(craft, type.name.toUpperCase()) || usual);
    return this.flameLooks.get(type);
  }

  // Whether <Engine_Flames> take the place of an engine effect on a model.
  replaces(name) {
    return !!this.engineFlames && IS_ENGINE.test(name);
  }

  engines(unit, sprites) {
    const glow = this.effects.Engine_Glow,
      pilot = unit === this.flown;
    if (!glow || this.engineFlames || !unit.engineAlive()) return;
    if (!pilot && !(this.shooter.me && unit.squad && unit.squad === this.shooter.me.squad)) return;
    const pace = (unit.speed || 0) / Math.max(1, unit.maxSpeed || 1),
      boost = pilot ? this.boostOf() : clamp01((pace - 1.05) * 2.5);
    if (!pilot && boost < 0.05) return;
    const thrust = Math.min(1.4, Math.max(0.18, pace)),
      scale = Math.min(2.4, Math.max(0.8, (unit.scale || 0.7) / 0.7)) * glow.size,
      [r, g, b] = this.engineTint(unit.type),
      place = placing(unit);
    for (const nozzle of this.nozzlesOf(unit)) {
      const puff = (back, size, red, green, blue, strength) => {
        place(nozzle.x - back * scale, nozzle.y, nozzle.z);
        sprites.add(_at.x, _at.y, _at.z, size * scale, red, green, blue, strength);
      };
      if (pilot) {
        const core = 0.65 + thrust * 0.52 + boost * 0.42;
        puff(0.4, core, Math.min(1, r + boost * 0.2), Math.min(1, g + boost * 0.2), Math.min(1, b + boost * 0.2), Math.min(0.75, 0.35 + thrust * 0.25 + boost * 0.1));
        puff(1.2, core * 0.7, r, g * 0.72, b * 0.75, Math.min(0.55, 0.2 + thrust * 0.2 + boost * 0.12));
      }
      if (boost > 0.05) {
        puff(2.2, 0.8 + boost * 0.65, 0.72, 0.92, 1, 0.32 * boost);
        puff(3.8, 0.55 + boost * 0.48, 1, 0.5, 0.28, 0.18 * boost);
      }
    }
  }

  engineTint(type) {
    const glow = this.effects.Engine_Glow;
    return (type._engineTint ??= rowFor(glow.craft, type.name.toUpperCase())?.color || glow.color);
  }

  boostOf() {
    const wanted = this.shooter.boosting ? 1 : this.shooter.cruising || 0;
    this.boost += (wanted - this.boost) * Math.min(1, this.dt * 6);
    return this.boost;
  }

  nozzlesOf(unit) {
    let list = this.nozzles.get(unit);
    if (!list) {
      const name = unit.type.name.toUpperCase(),
        row = rowFor(this.effects.Engine_Glow?.craft || [], name),
        own = this.effects.Engine_Flames && rowFor(this.effects.Engine_Flames.craft, name)?.engines;
      this.nozzles.set(unit, (list = own?.length ? own : findNozzles(unit, row?.engines)));
      if (this.engineFlames) darkenEngines(unit);
    }
    return list;
  }

  // Lightning over the hull of a unit an ion shot has stunned: strongest right after the hit.
  lightning(unit, sprites, bolts) {
    const now = this.world.time,
      until = stunnedUntil(unit),
      left = until - now;
    if (!(left > 0)) {
      if (this.stunned.size) this.stunned.delete(unit);
      return;
    }
    const z = unit.z || 0,
      away = distance(this.eye, unit.x, unit.y, z);
    if (away > ARCS.reach) return;
    let stun = this.stunned.get(unit);
    if (!stun || until > stun.until + 0.05) this.stunned.set(unit, (stun = { until, since: now }));
    const burst = clamp01(1 - (now - stun.since) / 0.9),
      slot = Math.floor(now * ARCS.perSecond),
      reach = Math.max(5, (unit.visualRadius || 10) * 0.75),
      fade = Math.min(1, left / 1.5),
      width = Math.max(reach * 0.018, away * 0.0007) * (1 + 0.6 * burst),
      arcs = away < 1500 ? 4 + Math.round(burst * 6) : 2 + Math.round(burst * 2);
    for (let arc = 0; arc < arcs; arc++) {
      const seed = unit.id * 13.7 + slot * 7.3 + arc * 31.1;
      if (burst < 0.05 && wave(seed) < 0.3) continue; // it crackles
      let turn = wave(seed + 1) * Math.PI * 2,
        lift = (wave(seed + 2) - 0.5) * 2.4,
        last = null;
      for (let bend = 0; bend < 4; bend++) {
        const out = reach * (0.7 + 0.45 * wave(seed + 3 + bend)),
          at = [unit.x + Math.cos(turn) * Math.cos(lift) * out, unit.y + Math.sin(turn) * Math.cos(lift) * out, z + Math.sin(lift) * out * 0.6];
        if (last) {
          bolts.add(...last, ...at, width * 3, 0.1 * fade, 0.28 * fade, 0.75 * fade);
          bolts.add(...last, ...at, width, 0.65 * fade, 0.88 * fade, fade);
        }
        last = at;
        turn += (wave(seed + 10 + bend) - 0.5) * 1.8;
        lift += (wave(seed + 20 + bend) - 0.5) * 1.3;
      }
      sprites.add(...last, width * 5, 0.5, 0.8, 1, 0.8 * fade);
    }
    sprites.add(unit.x, unit.y, z, reach * (1.5 + 1.8 * burst), 0.2, 0.5, 1, (0.14 + 0.06 * wave(slot) + 0.6 * burst) * fade);
  }

  // ---- hyperspace ----

  get showsJumps() {
    return !!this.effects.Hyperspace_Streaks && !!this.batch;
  }

  // Whether this unit's jump is drawn as streaks, so its hull is not darkened.
  lights(unit) {
    return this.showsJumps && !this.isRiding(unit) && !portalOf(unit);
  }

  // The pilot's own squadron rides along: they see the tunnel instead.
  isRiding(unit) {
    const { me } = this.shooter;
    return !!me && (unit === me || (!!unit.squad && unit.squad === me.squad));
  }

  // A ship in its jump, smeared along its way into lines of its own lit hull and its engines.
  jump(unit, sprites) {
    if (!this.lights(unit)) return;
    const { hyper } = unit,
      size = Math.max(6, 2 * (unit.hitA || unit.visualRadius || 20)),
      scale = size / JUMP.craft,
      reach = Math.max(1, scale ** 0.55);
    let speed = 0,
      strength = 1;
    const { shift, faster } = this.jumpingHulls?.draw(unit, sprites) || NOT_MOVED;
    if (hyper && !(hyper.f > 0)) {
      // another player's battle does not say how far the jump is
      if (!faster) return;
    } else if (hyper) {
      const frame = Math.max(0, Math.min(HYPER.frames - 1, Math.floor(hyper.f)));
      if (frame < HYPER.show - JUMP.lead) return;
      speed = HYPER.gone[frame + 1] - HYPER.gone[frame];
      strength = clamp01(1 - (HYPER.show - hyper.f) / JUMP.lead);
    } else speed = (unit.speed || 0) / 30;
    speed += faster;
    const long = Math.max(0, speed - JUMP.flight) * JUMP.shutter * reach;
    if (long < size * 0.02) return;
    const way = [Math.cos(unit.heading), Math.sin(unit.heading)];
    const drawn = shift ? Object.create(unit, { x: { value: unit.x + way[0] * shift }, y: { value: unit.y + way[1] * shift } }) : unit;
    this.smear(drawn, way, long, strength * Math.min(1, (long / size) * 1.6) * 0.8 * (1 + long / size) ** -0.35, size);
    this.smearEngines(drawn, this.nozzlesOf(unit), way, long * 1.6, strength, sprites);
    if (!this.jumped.has(unit)) this.leaveThreads(unit, way, long, size, scale);
  }

  smear(unit, [fx, fy], long, strength, size) {
    const hull = this.hullOf(unit),
      apparent = size / (distance(this.eye, unit.x, unit.y, unit.z || 0) * 0.00075),
      count = Math.max(6, Math.min(hull.length / 6, Math.round(apparent / 5))),
      wide = Math.max(0.3, ((unit.hitB || size * 0.3) * 1.1) / Math.sqrt(count)),
      sun = lighting?.sunDir?.value,
      base = this.effects.Hyperspace_Streaks.color,
      scale = unit.scale || 1;
    for (let i = 0; i < count; i++) {
      const at = i * 6,
        x = hull[at] * scale,
        y = hull[at + 1] * scale,
        nx = fx * hull[at + 3] - fy * hull[at + 4],
        ny = fy * hull[at + 3] + fx * hull[at + 4],
        day = sun ? Math.max(0, nx * sun.x + ny * sun.y + hull[at + 5] * sun.z) : 0.5,
        light = (0.2 + 0.8 * day) * (0.65 + 0.6 * ((i * 0.7548776662) % 1));
      this.line(0, unit.x + fx * x - fy * y, unit.y + fy * x + fx * y, (unit.z || 0) + hull[at + 2] * scale, fx, fy, 0, long, wide, [base[0] + 0.5 * light, base[1] + 0.46 * light, base[2] + 0.38 * light], strength * (0.35 + 0.65 * light));
    }
  }

  smearEngines(unit, nozzles, [fx, fy], long, strength, sprites) {
    const wide = Math.max(0.6, ((unit.hitB || 10) * 0.34) / Math.sqrt(nozzles.length)),
      place = placing(unit),
      tint = this.engineFlames ? this.flameLook(unit.type).color : this.effects.Engine_Glow ? this.engineTint(unit.type) : [0.5, 0.72, 1];
    for (const nozzle of nozzles) {
      place(nozzle.x, nozzle.y, nozzle.z);
      this.line(0, _at.x, _at.y, _at.z, fx, fy, 0, long, wide, tint, 0.8 * strength);
      this.line(1, _at.x, _at.y, _at.z, fx, fy, 0, long, wide * 0.8, WHITE, 0.7 * strength);
      sprites.add(_at.x, _at.y, _at.z, wide * 1.4, tint[0], tint[1], tint[2], 0.6 * strength);
    }
  }

  // Thin lines that hang along the way it came for a moment.
  leaveThreads(unit, way, long, size, scale) {
    this.jumped.add(unit);
    if (this.threads.length < JUMP.mostThreads) this.threads.push({ unit, way, long: Math.max(long, HYPER.far - HYPER.gone[HYPER.show]), size, age: 0, life: 0.7 * scale ** 0.2, x: 0, y: 0, z: 0 });
  }

  drawThreads() {
    if (!this.threads.length) return;
    this.threads = this.threads.filter(thread => {
      const { unit, way, size } = thread,
        [fx, fy] = way;
      if (thread.age === 0 && !unit.dead && (unit.hyper ? unit.hyper.f < HYPER.show + 10 : hasLeapt(unit))) {
        thread.x = unit.x;
        thread.y = unit.y;
        thread.z = unit.z || 0;
        return true;
      }
      thread.age += this.dt;
      const strength = 0.75 * clamp01(1 - thread.age / thread.life) ** 1.7;
      if (!(strength > 0.01) || !this.batch) return thread.age < thread.life;
      const hull = this.hullOf(unit);
      for (let i = 0; i < JUMP.threads; i++) {
        const y = hull[i * 6 + 1] * (unit.scale || 1),
          z = hull[i * 6 + 2] * (unit.scale || 1);
        this.line(0, thread.x - fy * y, thread.y + fx * y, thread.z + z, fx, fy, 0, thread.long, Math.max(0.15, size * 0.006), [0.3, 0.6, 1], strength * (0.5 + 0.5 * ((i * 0.618) % 1)));
      }
      return true;
    });
  }

  // Calls back with each place of a unit's own frame as it is in the world. The same object is used for all of them.
  atPlaces(unit, places, use) {
    const place = placing(unit);
    places.forEach(({ x, y, z }, index) => {
      place(x, y, z);
      use(_at, index);
    });
  }

  // Places spread over the hull of a kind of unit, as x forward, y left, z up and the way the hull faces there.
  hullOf(unit) {
    const { name } = unit.type;
    let places = this.hulls.get(name);
    if (!places) this.hulls.set(name, (places = hullPlaces(unit)));
    return places;
  }

  // The wing tips of a kind of craft.
  tipsOf(unit) {
    const { name } = unit.type;
    if (!this.tips.has(name)) this.tips.set(name, wingTips(unit));
    return this.tips.get(name);
  }

  // ---- dust ----

  // Motes at places of their own in a box that repeats, so they stand still while the craft flies past them.
  drawDust() {
    const craft = this.flown,
      { motes, eye } = this;
    if (!motes.length || !craft || craft.hyper || this.shooter.scenes?.riding) return;
    const sprites = this.renderer.sprites,
      half = DUST.box / 2,
      level = Math.cos(craft.pitch || 0),
      long = Math.min(DUST.most, (craft.speed || 0) * DUST.streak),
      dx = Math.cos(craft.heading) * level,
      dy = Math.sin(craft.heading) * level,
      dz = Math.sin(craft.pitch || 0),
      // half the least width of a streak at a distance of 1: thinner than a dot of the screen it would break into dashes
      thin = (DUST.dots * 2) / (this.renderer.camera.projectionMatrix.elements[5] * this.renderer.renderer.domElement.height),
      wrap = value => (((value % DUST.box) + DUST.box) % DUST.box) - half;
    for (let i = 0; i < motes.length; i += 4) {
      const x = wrap(motes[i] * DUST.box - eye.x),
        y = wrap(motes[i + 1] * DUST.box - eye.y),
        z = wrap(motes[i + 2] * DUST.box - eye.z),
        away = Math.sqrt(x * x + y * y + z * z);
      if (away > half || away < DUST.near) continue;
      const own = motes[i + 3],
        size = 0.3 + 0.5 * own,
        strength = (0.15 + 0.2 * own) * Math.min(1, (half - away) / DUST.fade) * Math.min(1, (away - DUST.near) / 25);
      // a streak seen from its end is a dot, and seen from the side only a line
      const ahead = (x * dx + y * dy + z * dz) / away,
        shown = (long * Math.sqrt(Math.max(0, 1 - ahead * ahead))) / size,
        dot = strength * Math.max(0, 1 - shown / 3);
      if (dot > 0) sprites.add(eye.x + x, eye.y + y, eye.z + z, size, 0.78, 0.84, 0.95, dot);
      if (long <= size) continue;
      const lead = long * DUST.front,
        wide = Math.max(size, away * thin),
        light = (strength * 1.3 * size) / wide / 2.2, // the material multiplies it by 2.2
        tailX = eye.x + x - dx * long,
        tailY = eye.y + y - dy * long,
        tailZ = eye.z + z - dz * long;
      this.streaks.add(
        tailX,
        tailY,
        tailZ,
        eye.x + x + dx * lead,
        eye.y + y + dy * lead,
        eye.z + z + dz * lead,
        wide,
        0.78 * light,
        0.84 * light,
        0.95 * light
      );
    }
  }
}

// One streak of dust, its front at the top: soft across, and thinner toward its end. The colour alone is used: alpha is
// the white core of a shot.
function streakTexture() {
  const wide = 32,
    high = 64,
    pixels = new Uint8Array(wide * high * 4);
  for (let row = 0; row < high; row++) {
    const along = row / (high - 1),
      shown = Math.min(1, (along / (1 - DUST.front)) ** 0.7, (1 - along) / DUST.front);
    for (let column = 0; column < wide; column++) {
      const across = Math.abs((column / (wide - 1)) * 2 - 1),
        i = (row * wide + column) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255 * shown * (1 - across) ** 2.2;
    }
  }
  const texture = new THREE.DataTexture(pixels, wide, high, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const distance = (eye, x, y, z) => Math.max(1, Math.hypot(eye.x - x, eye.y - y, eye.z - z));

function stunnedUntil(unit) {
  let until = unit.ionUntil || 0;
  for (const status of unit.statuses || []) if (status.kind === 'ENGINES_OFF' && status.until > until) until = status.until;
  return until;
}

// Half the width of the narrowest part of a shot's model, which flies along its y axis.
function narrowest(look) {
  return Math.min(
    ...look.parts.map(({ geo }) => {
      if (!geo.boundingBox) geo.computeBoundingBox();
      const { min, max } = geo.boundingBox;
      return Math.max(max.x - min.x, max.z - min.z) / 2;
    })
  );
}

// Where a craft smokes: behind its middle, on a side of its own.
function woundOf(unit, size, frame) {
  const level = Math.cos(unit.pitch || 0),
    fx = Math.cos(unit.heading) * level,
    fy = Math.sin(unit.heading) * level,
    fz = Math.sin(unit.pitch || 0),
    side = (unit.id % 2 ? 1 : -1) * size * 0.45,
    speed = unit.speed || 0;
  frame.x = unit.x - fx * size * 0.8 - Math.sin(unit.heading) * side;
  frame.y = unit.y - fy * size * 0.8 + Math.cos(unit.heading) * side;
  frame.z = (unit.z || 0) - fz * size * 0.8 + size * 0.2;
  frame.rot = 0;
  frame.scale = 1;
  frame.vx = fx * speed;
  frame.vy = fy * speed;
  frame.vz = fz * speed;
}

// Puts a point of a unit's own frame into the world, turned as its model is.
const _at = { x: 0, y: 0, z: 0 };
function placing(unit) {
  const view = unit.view || unit,
    ch = Math.cos(view.heading),
    sh = Math.sin(view.heading),
    cr = Math.cos(view.roll || 0),
    sr = Math.sin(view.roll || 0),
    cp = Math.cos(view.pitch || 0),
    sp = Math.sin(view.pitch || 0);
  return (x, y, z) => {
    const side = y * cr + z * sr,
      up = z * cr - y * sr,
      ahead = x * cp - up * sp;
    _at.x = unit.x + ch * ahead - sh * side;
    _at.y = unit.y + sh * ahead + ch * side;
    _at.z = (unit.z || 0) + x * sp + up * cp;
    return _at;
  };
}

// Hides the glowing meshes at the engines of a model, for the flames that are drawn there.
function darkenEngines(unit) {
  for (const [name, group] of unit.model?.meshByName || [])
    if (IS_ENGINE.test(name) && group.children.some(mesh => mesh.material?.userData?.additive)) group.visible = false;
  unit.instPlan = null;
}

// The points of a list, those closer together than a share of the craft taken as one.
function distinct(points, near) {
  const kept = [];
  for (const point of points)
    if (!kept.some(other => Math.abs(other.x - point.x) < near && Math.abs(other.y - point.y) < near && Math.abs(other.z - point.z) < near)) kept.push(point);
  return kept;
}

const IS_ENGINE = /engine|thrust|exhaust|(^|_)eng(_|\d|$)/i;
const _matrix = new THREE.Matrix4();
const _point = new THREE.Vector3();
const _facing = new THREE.Vector3();

// A model's forward is its -y and its left its x.
const ofModel = (point, scale) => ({ x: -point.y * scale, y: point.x * scale, z: point.z * scale });

// A part that hangs on a bone keeps its place in the model itself.
const placeInModel = (unit, group, mesh) => (group.userData.bone ? group.matrix : unit.modelMatrix(mesh, _matrix));

// Where a unit's engines are: at its engine particles, else at the corners of its engine mesh, else where the game has
// its engine glow, else where the mod says they are, else on the back of the hull.
export function findNozzles(unit, listed = []) {
  const near = Math.max(0.5, (unit.visualRadius || 10) * 0.06),
    scale = unit.scale || 1;
  let points = [];
  for (const proxy of unit.proxies || []) {
    if (proxy.damage || proxy.byBone || !(IS_ENGINE.test(proxy.name) || proxy.plain)) continue;
    const { x: ahead, y: left, z: up } = unit.localOf(proxy.bone),
      corners = distinct(
        (unit.proxyPoints(proxy) || []).map(([x, y, z]) => ({ x: ahead - y, y: left + x, z: up + z })),
        near
      );
    points.push(
      ...(corners.length && corners.length <= MOST_CORNERS ? corners : [{ x: ahead, y: left, z: up }]).map(place =>
        hangOn(proxy.bone, place, unit)
      )
    );
  }
  if (!points.length && unit.model)
    for (const [name, group] of unit.model.meshByName) {
      if (!/^ENGINE/i.test(name)) continue;
      for (const mesh of group.children) {
        const places = mesh.geometry?.attributes.position;
        if (!places || places.count > 400) continue;
        const matrix = placeInModel(unit, group, mesh),
          skin = unit.model.skins?.find(one => one.mesh === mesh),
          bones = mesh.geometry.attributes.skinIndex;
        for (let i = 0; i < places.count; i++) {
          const place = ofModel(_point.fromBufferAttribute(places, i).applyMatrix4(matrix), scale),
            bone = skin ? unit.model.bones[skin.boneMap[bones.getX(i)]] : group.userData.bone || group.parent;
          points.push(bone ? hangOn(bone, place, unit, !!skin) : place);
        }
      }
    }
  points = distinct(points, near);
  if (!points.length) points = (unit.engineGlows || []).map(glow => glow.local);
  // a hull has other lights, and thrusters at its sides
  const back = Math.min(0, ...points.map(point => point.x)) * 0.5;
  points = points.filter(point => point.x < 0 && point.x <= back);
  if (!points.length && listed.length) return listed;
  if (!points.length) {
    const length = unit.hitA || (unit.visualRadius || 10) * 0.9,
      side = (unit.hitB || length * 0.5) * 0.22;
    // nearer the middle where the body is narrow
    for (const share of [1, 0.6, 0.3]) {
      points = [side, -side].map(y => ({ x: rearOfHull(unit, y * share, 0), y: y * share, z: 0 }));
      if (points.every(point => point.x !== null)) break;
    }
    for (const point of points) point.x ??= -length * 0.95;
  }
  const step = Math.ceil(points.length / MOST_NOZZLES);
  return points.filter((_, i) => i % step === 0);
}

// How far back the hull reaches on a line along the craft, or null where the line misses it.
function rearOfHull(unit, y, z) {
  let rear = null;
  for (const [name, group] of unit.model?.meshByName || []) {
    if (NOT_HULL.test(name) || !group.visible) continue;
    for (const mesh of group.children) {
      const { index, attributes } = mesh.geometry || {},
        { position } = attributes || {};
      if (!position) continue;
      const matrix = placeInModel(unit, group, mesh),
        corner = i => ofModel(_point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrix), unit.scale || 1),
        count = index ? index.count : position.count;
      for (let i = 0; i + 2 < count; i += 3) {
        const x = lineThrough(corner(i), corner(i + 1), corner(i + 2), y, z);
        if (x !== null && (rear === null || x < rear)) rear = x;
      }
    }
  }
  return rear;
}

// Where a line along x crosses a triangle.
function lineThrough(a, b, c, y, z) {
  const area = (b.y - a.y) * (c.z - a.z) - (c.y - a.y) * (b.z - a.z);
  if (Math.abs(area) < 1e-9) return null;
  const v = ((y - a.y) * (c.z - a.z) - (c.y - a.y) * (z - a.z)) / area,
    w = ((b.y - a.y) * (z - a.z) - (y - a.y) * (b.z - a.z)) / area;
  return v < 0 || w < 0 || v + w > 1 ? null : a.x + (b.x - a.x) * v + (c.x - a.x) * w;
}

const NOT_HULL = /SHADOW|LIGHT|BLAST|SHIELD|STEALTH|GLOW|COLLISION|ENGINE|_ALT[1-9]/i;

function wingTips(unit) {
  const points = [];
  for (const [name, group] of unit.model?.meshByName || []) {
    if (NOT_HULL.test(name) || !group.visible) continue;
    for (const mesh of group.children) {
      const places = mesh.geometry?.attributes.position;
      if (!places) continue;
      const matrix = placeInModel(unit, group, mesh);
      for (let i = 0; i < places.count; i++)
        points.push(ofModel(_point.fromBufferAttribute(places, i).applyMatrix4(matrix), unit.scale || 1));
    }
  }
  const half = (unit.visualRadius || 10) * 0.6;
  return tipsAmong(
    points.length
      ? points
      : [
          { x: 0, y: half, z: 0 },
          { x: 0, y: -half, z: 0 }
        ]
  );
}

function hullPlaces(unit) {
  const places = new Float32Array(JUMP.places * 6),
    meshes = [];
  let total = 0;
  for (const [name, group] of unit.model?.meshByName || []) {
    if (NOT_HULL.test(name) || !group.visible) continue;
    for (const mesh of group.children) {
      const { position, normal } = mesh.geometry?.attributes || {};
      if (!position || !normal) continue;
      meshes.push({ group, mesh, position, normal, from: total });
      total += position.count;
    }
  }
  const length = unit.hitA || (unit.visualRadius || 20) * 0.95,
    width = unit.hitB || length * 0.6,
    height = unit.hitC || length * 0.25,
    scale = unit.scale || 1;
  for (let i = 0; i < JUMP.places; i++) {
    if (!total) {
      const turn = wave(i) * Math.PI * 2;
      places.set([((wave(i + 200) * 2 - 1) * length) / scale, (Math.cos(turn) * width * 0.8) / scale, (Math.sin(turn) * height * 0.8) / scale, 0, Math.cos(turn), Math.sin(turn)], i * 6);
      continue;
    }
    // steps of the golden ratio: however many are taken, they are spread out
    const wanted = Math.floor(((i * 0.6180339887 + 0.37) % 1) * total),
      part = meshes.findLast(({ from }) => from <= wanted),
      matrix = placeInModel(unit, part.group, part.mesh),
      at = ofModel(_point.fromBufferAttribute(part.position, wanted - part.from).applyMatrix4(matrix), 1),
      facing = ofModel(_facing.fromBufferAttribute(part.normal, wanted - part.from).transformDirection(matrix), 1);
    places.set([at.x, at.y, at.z, facing.x, facing.y, facing.z], i * 6);
  }
  return places;
}
