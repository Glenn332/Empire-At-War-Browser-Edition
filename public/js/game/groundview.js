// All that is seen and heard of the ground in a battle over land (world.ground, flightground.js). Only made for such a
// battle; render.js, main.js and the pilot's screens do nothing about it otherwise.
//
//   groundmesh.js      the ground itself            groundwater.js     water, and what it mirrors
//   groundlight.js     daylight, haze and sky       groundweather.js   rain, snow, storms and lightning
//   groundprops.js     trees, rocks, houses         groundplants.js    grass and leaves
//   groundlife.js      what moves and burns, marks  grounddust.js      dust and spray under craft, shots and blasts
//   groundshadows.js   shadows                      groundshield.js    the domes of shields
//   groundjoined.js    what is alike drawn at once, for WebGL
//   groundfight.js     the fight on the ground      groundcamera.js    the camera kept out of hills
//   trafficview.js     what flies along its lanes
//   groundleaves.js    fuller trees and bushes      groundsway.js      wind and craft that bend plants
//   groundpictures.js  the ground's pictures, larger   landsky.js      a sky for eyes low over the land
//   groundair.js       haze and streaks in the air  groundfalls.js     craft that fall as they burn
//   groundclouds.js    clouds that craft fly through   groundshore.js  wet ground and foam along the water
//   groundlamps.js     the light of lamps on the ground and in the air
//   waterweather.js    what rain, snow and dust do to water
import * as THREE from 'three';
import { releaseCanvas } from '../canvasrelease.js';
import { lighting, resetLighting } from '../model.js';
import { clearSkyAtlas, renderSkyAtlas } from '../skyreflect.js';
import { wetnessAt, windAt } from './battleweather.js';
import { GroundAir } from './groundair.js';
import { GroundCamera } from './groundcamera.js';
import { GroundClouds } from './groundclouds.js';
import { GroundDust } from './grounddust.js';
import { EngineWash } from './enginewash.js';
import { LowDust } from './lowdust.js';
import { GroundFalls } from './groundfalls.js';
import { GroundFight } from './groundfight.js';
import { GroundLamps } from './groundlamps.js';
import { GroundLife, GroundMarks } from './groundlife.js';
import { GroundSky, cloudedShare, hazeLayersOf, setGroundLight } from './groundlight.js';
import { finishValues } from './groundfinish.js';
import { FootShade } from './groundfoot.js';
import { GroundMesh } from './groundmesh.js';
import { GroundColors } from './groundplants.js';
import { GroundProps } from './groundprops.js';
import { GroundBlots, GroundShadows } from './groundshadows.js';
import { GroundShields } from './groundshield.js';
import { GroundSway } from './groundsway.js';
import { GroundWater } from './groundwater.js';
import { GroundWeather } from './groundweather.js';
import { driftHazeLayers } from './hazelayers.js';
import { HollowMist } from './hollowmist.js';
import { loadLandTables } from './landtables.js';
import { drawSky } from './terrain.js';
import { TrafficView } from './trafficview.js';

const SKY_TURNS = 5; // the sky that shiny things mirror is drawn so many times, a second apart, as its pictures arrive
const HIT = { near: 5, size: 9, strength: 0.8 }; // a shot that ends this near to the ground
const BLAST = { near: 0.7, most: 60 }; // and a blast, by its size
const DOME_FALLS = 160;
const SUN_BLOCKED_TO = 20000;
const PICTURE = 256; // dots along each side of the ground's picture on the radar
const RESTS = 1; // seconds the water has to stand still before that is made again: making it takes too long for each frame

const still = group => (group.updateMatrixWorld = () => {});
const daylight = () => ['r', 'g', 'b'].map(part => Math.min(1.15, lighting.ambient.value[part] + lighting.sunColor.value[part] * 0.55));

// The ground from above for the radar: its hills lit from one side and lighter the higher they are, and its water.
function pictureOf(ground) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PICTURE;
  const context = canvas.getContext('2d'),
    image = context.createImageData(PICTURE, PICTURE),
    facing = { x: 0, y: 0, z: 1 },
    share = value => Math.min(1, Math.max(0, value));
  for (let row = 0, at = 0; row < PICTURE; row++)
    for (let column = 0; column < PICTURE; column++, at += 4) {
      const x = ((column + 0.5) / PICTURE - 0.5) * 2 * ground.halfX,
        y = (0.5 - (row + 0.5) / PICTURE) * 2 * ground.halfY,
        height = ground.heightAt(x, y),
        isWet = ground.waterAt(x, y) > -Infinity;
      ground.normalAt(x, y, facing);
      const lit = share(0.55 + (facing.y - facing.x) * 0.9),
        high = share((height - ground.lowest) / Math.max(1, ground.highest - ground.lowest)),
        light = isWet ? 0.12 : (0.25 + 0.75 * high) * (0.35 + 0.9 * lit);
      image.data.set(isWet ? [150 * light, 60, 130, 255] : [150 * light, 185 * light, 215 * light, 255], at);
    }
  context.putImageData(image, 0, 0);
  return canvas;
}

export class GroundView {
  // renderer: of the battle (render.js); look: groundlook.js; pilot(): the craft the player flies, or null;
  // isWaterDetailed(): the player's own setting; flashes(): the share of the lightning they want
  constructor(
    renderer,
    ground,
    { world, audio = null, look, pilot = () => null, isBoosting = () => false, isWaterDetailed = () => true, flashes = () => 1 }
  ) {
    Object.assign(this, { renderer, ground, world, audio, look, pilot, isBoosting, flashes });
    this.root = new THREE.Group();
    this.root.name = 'BattleLand';
    this.colors = new GroundColors(ground);
    this.camera = new GroundCamera(ground);
    this.sky = new GroundSky(renderer, look.sky);
    this.water = new GroundWater(ground, isWaterDetailed, look.shore?.foam, look.waterWeather);
    this.life = new GroundLife(ground, renderer.fxParticles);
    this.props = new GroundProps(ground, this.colors, model => this.life.moves(model), look.plants, !renderer.gpu, look.manyProps);
    this.sway = look.plants ? new GroundSway(ground, look.plants) : null;
    this.foot = look.footShade ? new FootShade(ground, look.footShade) : null;
    this.blots = new GroundBlots(ground);
    this.shields = new GroundShields(ground, look, dome => this.domeFell(dome));
    // made in load()
    this.mesh = null;
    this.dust = null;
    // what the ground is at a place (grounddust.js)
    this.kindAt = (x, y) => this.dust?.kindAt(x, y).kind;
    this.falls = null;
    this.air = null;
    this.mist = null;
    this.lamps = null;
    this.traffic = null;
    this.clouds = null;
    this.marks = null;
    this.weather = null;
    this.shadows = null;
    this.picture = null;
    this.picturedWater = null; // how high the water is in it,
    this.restsAt = null; // where it was last seen
    this.restsFrom = 0; // and since when it has been there
    this.fight = null;
    this.fightAsked = null; // the ground.fight it was made for
    this.mirrored = new THREE.Scene(); // what the water mirrors, put together each time
    this.mirrored.matrixWorldAutoUpdate = false;
    this.skyTurns = SKY_TURNS;
    this.skyWait = 0;
    this.isCovered = false; // clouds of the weather hide the sun
    this.cloudedShare = 1; // of its light a craft gets under them
    this.hazeFrom = 0;
    this.hazeLayers = [];
    this.isGone = false;
  }

  // A battle can be left meanwhile: what is made after that is let go at once.
  async load() {
    const { ground, renderer, colors, life, props } = this,
      { environment } = ground.map;
    if (renderer.gpu) await import('../gpu/programs-ground.js');
    // (the setting of the battle can be another one of the map's)
    const setting = this.world.map?.environment || environment;
    setGroundLight(setting, this.look, ground.lowest);
    this.hazeLayers = hazeLayersOf(setting, this.look);
    this.isCovered = !!setting?.cover;
    this.cloudedShare = cloudedShare(setting, this.look);
    this.hazeFrom = lighting.fogRange.value.x;
    if (this.look.lamps) this.lamps = colors.lamps = new GroundLamps(ground, this.look.lamps, setting);
    const tables = await loadLandTables().catch(() => null);
    [this.mesh] = await Promise.all([
      GroundMesh.load(ground, this.look, pictures => this.finish(pictures)),
      colors.load(),
      this.water.load(),
      this.sky.load({ ...ground.map, environment: setting }),
      life.load()
    ]);
    if (this.isGone) return this.letGo();
    if (ground.clouds) this.clouds = new GroundClouds(renderer, ground.clouds);
    await Promise.all([props.load(), this.clouds?.load()]);
    if (this.isGone) return this.letGo();
    const { lowDust, engineWash } = this.look,
      Dust = !lowDust ? GroundDust : engineWash || ground.waves ? EngineWash : LowDust;
    this.dust = new Dust(ground, colors, daylight(), renderer.camera);
    if (ground.numbers.craftFall) this.falls = new GroundFalls(ground, { sprites: renderer.sprites, dust: this.dust });
    if (this.look.air)
      this.air = new GroundAir(
        ground,
        this.look.air,
        daylight().map(value => Math.min(1, 0.35 + 0.65 * value))
      );
    if (this.look.mist) this.mist = new HollowMist(ground, this.look.mist, lighting.fogRange.value.y);
    if (ground.traffic) this.traffic = await new TrafficView(ground.traffic, props).load();
    if (this.isGone) return this.letGo();
    this.marks = new GroundMarks(ground, tables, this.root);
    this.weather = new GroundWeather({
      environment: setting,
      tables,
      particles: renderer.fxParticles,
      audio: this.audio,
      flashes: this.flashes
    });
    const { isDrawn } = ground.numbers;
    this.mesh.root.visible = isDrawn;
    this.shadows = new GroundShadows(ground, isDrawn ? this.mesh : { pieces: [] }, props);
    this.drawPicture();
    still(this.mesh.root);
    still(props.root);
    this.root.add(this.mesh.root, props.root, this.water.root, life.root, this.blots.root, this.shields.root, this.dust.root);
    for (const part of [this.air, this.mist, this.lamps]) if (part) this.root.add(part.root);
    if (this.traffic) this.root.add(this.traffic.root);
    this.root.updateMatrixWorld(true);
    renderer.scene.add(this.root);
    props.show(renderer.camera.position);
    this.joinProps();
    await this.showFight();
    await renderer.renderer.compileAsync?.(renderer.scene, renderer.camera)?.catch?.(() => {});
    return this;
  }

  // What a mod has laid over the ground, which is painted with `pictures`, or null. Only plain water wets its shore: lava and
  // ice do not.
  finish(pictures) {
    const { foot, lamps, ground } = this,
      { shore, cliffs } = this.look,
      water = ground.map.terrain.water?.mode === 1 ? ground.water : null;
    return foot || lamps || cliffs || (shore?.wet && water !== null) ? finishValues({ foot, lamps, shore, water, cliffs, pictures }) : null;
  }

  // ---- each frame ----

  // Before anything is drawn: puts the camera where nothing stands before it.
  keepCamera(position, seconds) {
    const craft = this.pilot();
    this.camera.keep(position, craft?.dead ? null : craft, craft?.visualRadius || 20, seconds);
  }

  // While the battle's sprites and bolts are gathered.
  step(seconds) {
    const { renderer, world } = this,
      eye = renderer.camera.position;
    if (this.mesh.followLevels()) {
      this.water.followLevels();
      this.drawPicture();
    }
    this.props.follow();
    this.foot?.follow();
    this.lamps?.follow();
    this.props.show(eye);
    this.mesh.step(seconds);
    this.ground.follow(world.time);
    this.pictureWater(world.time);
    this.water.step(seconds);
    this.sky.step(seconds);
    this.weather.step(seconds, world.time, renderer.camera);
    lighting.fogRange.value.x = this.hazeFrom * (1 - this.weather.now.fog);
    driftHazeLayers(lighting, this.hazeLayers, world.time);
    const { wind, seed } = this.ground.weather || {};
    lighting.weatherWind.value = wind ? windAt(wind, seed, world.time) : null;
    this.water.fallOn(this.weather.kind, this.weather.now.level, lighting.weatherWind.value?.strength ?? null);
    lighting.wetness.value = wetnessAt(this.ground.weather || {}, world.time);
    this.sway?.step(world.units, seconds, world.time, eye);
    this.life.step(seconds, eye);
    this.marks.step(world.time);
    this.shields.step(seconds);
    this.blots.root.visible = !renderer.shadowsOn;
    if (this.blots.root.visible) this.blots.show(world.units, eye);
    this.dust.followCraft(world.units, this.pilot(), seconds, eye);
    if (this.ground.fight !== this.fightAsked) this.showFight().catch(error => console.warn('fight below', error));
    this.fight?.step(seconds, world.time, eye);
    this.traffic?.step(seconds, eye);
    this.falls?.step(seconds, eye);
    this.dust.step(seconds, eye);
    this.air?.step(this.pilot(), this.isBoosting(), eye);
    this.mist?.step(world.time, eye);
    this.lamps?.step(eye);
    this.clouds?.step(world.time, (this.weather.lightning.light?.strength || 0) * this.flashes(), this.mesh);
    this.shadows.followMovers(renderer.shadowsOn ? this.movers() : []);
  }

  drawPicture() {
    releaseCanvas(this.picture);
    this.picture = pictureOf(this.ground);
    this.picturedWater = this.ground.water;
  }

  // Once water that a script moves has come to rest, the radar shows its new shore.
  pictureWater(time) {
    const { water } = this.ground;
    if (water !== this.restsAt) {
      this.restsAt = water;
      this.restsFrom = time;
    } else if (water !== this.picturedWater && time - this.restsFrom >= RESTS) this.drawPicture();
  }

  movers() {
    const moving = this.life.moving.map(({ holder, thing, x, y }) => ({ obj: holder, x, y, z: thing.z, visualRadius: 60 }));
    return this.fight ? [...this.fight.casters(), ...moving] : moving;
  }

  joinProps() {
    const { camera } = this.renderer;
    if (!this.props.joined) return;
    camera.updateMatrixWorld();
    this.props.join(camera, this.water.mirror ? this.ground.water : null);
  }

  // Before the picture itself is drawn: what is mirrored.
  drawMirrors(drawer) {
    this.joinProps();
    this.drawSkyAtlas(drawer);
    this.clouds?.draw(drawer);
    const { renderer, water, dust } = this,
      { units } = this.world,
      eye = renderer.camera.position,
      seen = dust?.hides ? units.filter(unit => !dust.hides(unit, eye)) : units;
    water.reflect(drawer, renderer.camera, renderer.skyFar || 0, seen, (eye, craft) => this.drawMirrored(drawer, eye, craft));
  }

  drawMirrored(drawer, eye, craft) {
    const { renderer, mirrored } = this,
      { z } = eye.position,
      objects = craft.map(unit => unit.obj).filter(object => object.parent === renderer.scene);
    // (the sky goes with the camera: seen from under the water, its far side would show)
    eye.position.z = renderer.camera.position.z;
    eye.updateMatrixWorld();
    drawSky(drawer, renderer.bgScene, eye);
    eye.position.z = z;
    eye.updateMatrixWorld();
    drawer.clearDepth();
    for (const object of objects) object.updateMatrixWorld();
    mirrored.children = [this.root, ...objects];
    drawer.render(mirrored, eye);
    mirrored.children = [];
  }

  drawSkyAtlas(drawer) {
    if (!this.skyTurns || performance.now() < this.skyWait || !this.renderer.bgScene.children.length) return;
    this.skyTurns--;
    this.skyWait = performance.now() + 1000;
    renderSkyAtlas(drawer, this.renderer.bgScene);
  }

  // ---- what happens near the ground ----

  // A shot ends at a place.
  struck(x, y, z) {
    if (this.shields.strike(x, y, z, 14) || !this.dust.isAtGround(x, y, z, HIT.near)) return;
    this.dust.burst(x, y, HIT.size, HIT.strength);
    this.marks.burn(x, y);
  }

  blasted(x, y, z, size) {
    if (this.shields.strike(x, y, z, 14 + size * 0.5) || !this.dust.isAtGround(x, y, z, size * BLAST.near)) return;
    this.dust.burst(x, y, Math.min(BLAST.most, size * BLAST.near));
    this.marks.burn(x, y, size);
  }

  domeFell({ x, y, z, radius }) {
    this.renderer.explosion(x, y, z + radius, DOME_FALLS, true);
  }

  // ---- the fight on the ground ----

  // Makes the one ground.fight asks for, in place of the one there was.
  async showFight() {
    const asked = (this.fightAsked = this.ground.fight || null);
    this.endFight();
    if (!asked) return;
    const { players } = this.world,
      colorOf = faction => players.find(player => player.id >= 0 && player.team?.factionName?.toUpperCase() === faction.toUpperCase())?.color || null,
      fight = new GroundFight(this.ground, { renderer: this.renderer, marks: this.marks, dust: this.dust, colorOf });
    await fight.load(asked);
    // (another was asked for meanwhile, or the battle is over)
    if (this.isGone || asked !== this.fightAsked) {
      fight.dispose();
      return;
    }
    this.fight = fight;
    this.root.add(fight.root);
  }

  endFight() {
    this.fight?.dispose();
    this.fight?.root.removeFromParent();
    this.fight = null;
  }

  // ---- what others ask ----

  // The sounds that go on about the listener: the weather, and what a low craft throws up.
  addSounds(sounds, { x, y }) {
    if (this.weather.loop) sounds.push({ id: 'ground-weather', event: this.weather.loop, x, y });
    const { under } = this.dust,
      over = { snow: 'Snow', water: 'Water' }[under?.kind] || 'Dust',
      wind = this.look.lowFlight[over] || this.look.lowFlight.Dust;
    if (under?.share > 0.03 && wind) sounds.push({ id: 'ground-wind', event: wind.event, x, y, volume: wind.volume * under.share });
  }

  // Whether a hill or a closed sky is before the sun. way: toward it, of length 1
  blocksSun({ x, y, z }, way) {
    return (
      this.isCovered || this.ground.hit(x, y, z, x + way.x * SUN_BLOCKED_TO, y + way.y * SUN_BLOCKED_TO, z + way.z * SUN_BLOCKED_TO) >= 0
    );
  }

  dispose() {
    this.isGone = true;
    this.endFight();
    this.root.removeFromParent();
    clearSkyAtlas();
    this.letGo();
    this.renderer.gpu?.forget?.();
    resetLighting();
  }

  letGo() {
    for (const part of [
      this.life,
      this.weather,
      this.marks,
      this.dust,
      this.air,
      this.mist,
      this.lamps,
      this.clouds,
      this.traffic,
      this.shields,
      this.blots,
      this.foot,
      this.shadows,
      this.props,
      this.water,
      this.mesh,
      this.sky
    ])
      part?.dispose();
    releaseCanvas(this.picture);
    this.picture = null;
    return this;
  }
}
