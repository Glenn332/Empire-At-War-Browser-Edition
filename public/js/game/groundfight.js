// The fight on the ground that a battle over land is flown over, only to be seen: a few of the two sides' own ground
// vehicles that trade fire, wrecks that smoke, and a walker on patrol past the edge. The battle knows nothing of it: none
// of it is ever a target, stops a shot or does harm. Every page makes the same one from the same seed.
//
//   ground.fight    what a mode asks for (Ground.Show_Battle), or null:
//                   { seed, sides: [two factions], fights, wrecks, walkers, places: [{ x, y, room }] to keep clear of }
import * as THREE from 'three';
import { AnimState, animName, loadALA } from '../ala.js';
import { db } from '../gamedata.js';
import { loadModel } from '../model.js';
import { crumple } from './landwreck.js';

// Land vehicles are drawn at about 4.6 units a metre, as the trees and houses round them are, and craft at 1.68. As small
// as craft a tank would be a speck from the air, so these are drawn between the two.
const SIZE = 0.56;
const LOW = { tall: 21, slim: 0.62, long: [9, 52] }, // what may stand inside the edges of the battle: too low to be met
  WALKER = { tall: [27, 92], way: 300, turn: 9 }; // how far a walker goes either way, and how long it takes to turn
const FIGHTS = 2,
  WRECKS = 3,
  APART = 1300, // each place from the next
  CLEAR = 560, // and from any building
  EACH = 3, // vehicles a side
  BETWEEN = 250; // the two sides
const CITY_ROOM = 90;
const SHOT = { speed: 260, long: 10, wide: 1.2, burst: 3, beat: 0.16, wait: [1.6, 5], astray: 34 };
const SEEN_TO = 3200,
  FIRE_SEEN_TO = 5200;
const SMOKE = { puffs: 14, high: 105, bend: 70, color: [0.09, 0.085, 0.08] };
const MOST_KINDS = 11; // how many kinds of a mod's vehicles are looked at
const HIDDEN = /SHADOW|COLLISION|STEALTH|BLAST|MUZZLE/i;

// Numbers from 0 to 1, the same row for the same seed.
export function chancesFrom(seed) {
  let state = (seed ^ 0x51f15e) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
const oneOf = (list, chance) => list[Math.floor(chance() * list.length)];

// ---- the vehicles of a side ----

const NO_TRACER = /missile|torpedo|rocket|grenade|flak|dummy|artillery|beam|carbonite|ion_/i;

function gunOf(type, isWide) {
  const shots = type.list('Projectile_Types').map(name => db.type(name));
  if (!isWide) return shots.find(shot => shot && shot.num('Projectile_Custom_Render', 0) > 0 && !/missile|torpedo|rocket|grenade|flak/i.test(shot.name)) || null;
  for (const name of type.list('HardPoints')) shots.push(db.type(db.hardpoint(name)?.str('Fire_Projectile_Type')));
  return shots.find(shot => shot && /laser|blaster|cannon|slug|rifle|mass_?driver/i.test(shot.name) && !NO_TRACER.test(shot.name)) || null;
}

// The vehicles a faction's companies on land are made of that carry a gun, by the game's own data and in the same order
// on every page. isWide: also those whose guns are parts of their own or whose shots are models, as most mods have them.
export function vehiclesOf(faction, isWide = false) {
  const side = faction.toUpperCase(),
    names = new Set(),
    apart = isWide ? /^(air.*|landhero|infantry|structure|speeder)$/i : /^(air|landhero|infantry)$/i;
  for (const type of db.types.values()) if (type.tag === 'GroundCompany' && type.list('Affiliation').some(name => name.toUpperCase() === side)) for (const unit of type.list('Company_Units')) names.add(unit.toUpperCase());
  const all = [...names]
    .map(name => db.type(name))
    .filter(type => type?.tag === 'GroundVehicle' && type.has('Land_Model_Name') && !type.bool('Is_Named_Hero') && !/dummy/i.test(type.name) && !type.list('CategoryMask').some(word => apart.test(word.trim())) && gunOf(type, isWide))
    .sort((one, other) => (one.name < other.name ? -1 : 1));
  // (what every side can hire is nobody's own)
  const own = all.filter(type => !/pirate|_P$|hutt|mercenary/i.test(type.name));
  return own.length > 1 ? own : all;
}

async function measure(type, isWide, color) {
  const file = type.str('Land_Model_Name'),
    model = await loadModel(file, { teamColor: color }).catch(() => null);
  if (!model) return null;
  model.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const [name, mesh] of model.meshByName) if (mesh.visible !== false && !HIDDEN.test(name)) box.expandByObject(mesh);
  if (box.isEmpty()) return null;
  const scale = type.num('Scale_Factor', 1) * SIZE;
  return { type, file, color, scale, tall: box.max.z * scale, foot: Math.max(0, box.min.z * scale), long: Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * scale, gun: gunOf(type, isWide) };
}

const isBetween = (value, [least, most]) => value >= least && value <= most;
const isLow = ({ tall, long }) => tall <= LOW.tall && tall < long * LOW.slim && isBetween(long, LOW.long);
const isWalker = ({ type, tall }) => isBetween(tall, WALKER.tall) && /WALK/i.test(type.str('Behavior') + type.str('LandBehavior'));

async function sideOf(faction, color, chance) {
  const plain = vehiclesOf(faction),
    isWide = plain.length <= 2,
    // (a mod may have dozens: some of them, by the seed)
    kinds = isWide ? vehiclesOf(faction, true).map(type => ({ type, order: chance() })).sort((one, other) => one.order - other.order).slice(0, MOST_KINDS).map(({ type }) => type) : plain,
    measured = (await Promise.all(kinds.map(type => measure(type, isWide, color)))).filter(Boolean);
  return { low: measured.filter(isLow), tall: measured.filter(isWalker) };
}

// ---- places ----

// Whether the ground within `reach` of a place is dry and rises no more than `steep`.
export function isLevel(ground, x, y, reach, steep) {
  const height = ground.heightAt(x, y);
  for (let turn = 0; turn < 8; turn++) {
    const other = ground.heightAt(x + Math.cos((turn * Math.PI) / 4) * reach, y + Math.sin((turn * Math.PI) / 4) * reach);
    if (Math.abs(other - height) > reach * steep || (ground.water !== null && Math.min(other, height) < ground.water + 6)) return false;
  }
  return true;
}

export function findPlaces(ground, count, reach, taken, keepClear, chance) {
  const found = [];
  for (let attempt = 0; attempt < 500 && found.length < count; attempt++) {
    const place = { x: (chance() * 2 - 1) * ground.halfX * 0.8, y: (chance() * 2 - 1) * ground.halfY * 0.8 },
      apart = APART * (attempt < 300 ? 1 : 0.7),
      away = other => Math.hypot(other.x - place.x, other.y - place.y);
    if (taken.some(other => away(other) < apart) || keepClear.some(other => away(other) < CLEAR + (other.room || 0)) || !isLevel(ground, place.x, place.y, reach, 0.2)) continue;
    // (in a city on a square or by the side of a wide street)
    if (ground.city && ground.city.roomAt(place.x, place.y) < CITY_ROOM) continue;
    taken.push(place);
    found.push(place);
  }
  return found;
}

const upward = new THREE.Vector3(0, 0, 1),
  up = new THREE.Vector3(),
  turned = new THREE.Quaternion();

export class GroundFight {
  // marks and dust: groundlife.js and grounddust.js
  constructor(ground, { renderer, marks, dust, colorOf = () => null }) {
    Object.assign(this, { ground, renderer, marks, dust, colorOf });
    this.root = new THREE.Group();
    this.root.name = 'BattleBelow';
    this.crews = [];
    this.wrecks = [];
    this.walkers = [];
    this.shots = [];
    this.fires = [];
    this.isGone = false;
  }

  async load({ seed = 0, sides = [], fights = FIGHTS, wrecks = WRECKS, walkers = 1, places = [] }) {
    const chance = chancesFrom(seed),
      kinds = [];
    for (const faction of sides.slice(0, 2)) kinds.push(await sideOf(faction, this.colorOf(faction), chance));
    if (kinds.length < 2) return this;
    const taken = [],
      keepClear = [...places, ...[...this.ground.standing.solids].filter(thing => thing.unit)];
    if (kinds.every(side => side.low.length)) for (const place of findPlaces(this.ground, fights, 170, taken, keepClear, chance)) await this.addFight(place, kinds, chance);
    const all = kinds.flatMap(side => side.low);
    if (all.length) for (const place of findPlaces(this.ground, wrecks, 90, taken, keepClear, chance)) await this.addWrecks(place, all, chance);
    const tall = kinds.flatMap(side => side.tall);
    for (let i = 0; i < walkers && tall.length; i++) await this.addWalker(oneOf(tall, chance), chance);
    return this;
  }

  // Two lines that face each other, and one between them that has lost.
  async addFight(place, sides, chance) {
    const way = chance() * Math.PI * 2,
      lines = [[], []];
    for (const [i, side] of sides.entries()) {
      const heading = way + i * Math.PI,
        kinds = [oneOf(side.low, chance), oneOf(side.low, chance)];
      for (let member = 0; member < EACH; member++) {
        const beside = (member - 1) * (48 + 16 * chance()),
          back = BETWEEN / 2 + 26 * chance(),
          x = place.x - Math.cos(heading) * back - Math.sin(heading) * beside,
          y = place.y - Math.sin(heading) * back + Math.cos(heading) * beside,
          vehicle = await this.stand(kinds[member % 2], x, y, heading + (chance() - 0.5) * 0.25);
        const traits = { sway: 5 + 7 * chance(), beat: chance() * 40, wait: 1 + chance() * 4 };
        if (vehicle) lines[i].push(Object.assign(vehicle, traits, { left: 0, foe: null }));
      }
    }
    lines.forEach((line, i) => line.forEach(vehicle => (vehicle.foes = lines[1 - i])));
    this.crews.push(...lines.flat());
    const aside = 70 + 30 * chance();
    await this.addWreck(oneOf(oneOf(sides, chance).low, chance), place.x - Math.sin(way) * aside, place.y + Math.cos(way) * aside, chance);
  }

  async addWrecks(place, kinds, chance) {
    const count = 1 + Math.floor(chance() * 2.4);
    for (let i = 0; i < count; i++) await this.addWreck(oneOf(kinds, chance), place.x + (i ? (chance() - 0.5) * 130 : 0), place.y + (i ? (chance() - 0.5) * 130 : 0), chance);
  }

  async addWreck(kind, x, y, chance) {
    const wreck = await this.stand(kind, x, y, chance() * Math.PI * 2);
    if (!wreck) return;
    const { holder, model } = wreck;
    crumple(model, 0.8, chance);
    holder.rotateX((chance() - 0.5) * 0.35);
    holder.rotateY((chance() - 0.5) * 0.35);
    holder.position.z -= kind.foot + (kind.tall - kind.foot) * 0.12;
    this.wrecks.push(wreck);
    this.fires.push({ x, y, z: wreck.z + kind.tall * 0.35, wind: 0.7, size: 5 + kind.tall * 0.4 + chance() * 2, beat: 0.1 + chance() * 0.45 });
    this.marks.burn(x, y, 60);
    this.marks.burn(x + (chance() - 0.5) * 90, y + (chance() - 0.5) * 90, 40);
  }

  // A walker goes there and back past the edge, where no one flies low.
  async addWalker(kind, chance) {
    const { halfX, halfY } = this.ground;
    for (let attempt = 0; attempt < 160; attempt++) {
      const edge = Math.floor(chance() * 4),
        along = (chance() * 2 - 1) * 0.6,
        past = 260 + 260 * chance(),
        isSide = edge < 2,
        x = isSide ? (edge ? 1 : -1) * (halfX + past) : along * halfX,
        y = isSide ? along * halfY : (edge === 2 ? 1 : -1) * (halfY + past),
        heading = isSide ? Math.PI / 2 : 0;
      if (!this.isWayClear(x, y, heading, attempt < 110 ? 0.14 : 0.24)) continue;
      const walker = await this.stand(kind, x, y, heading, true);
      if (!walker) return;
      const step = await this.stepsOf(kind.file);
      this.walkers.push(Object.assign(walker, { speed: Math.max(3, kind.type.num('Max_Speed', 0.6) * 30 * SIZE), animation: step && new AnimState(walker.model, step, { loop: true }) }));
      return;
    }
  }

  isWayClear(x, y, heading, steep) {
    return [-300, -150, 0, 150, 300].every(along => {
      const atX = x + Math.cos(heading) * along,
        atY = y + Math.sin(heading) * along;
      return isLevel(this.ground, atX, atY, 40, steep) && !this.ground.standing.near(atX, atY, this.ground.heightAt(atX, atY) + 15, 30);
    });
  }

  async stepsOf(file) {
    for (const variant of [0, 1]) {
      const animation = await Promise.resolve(loadALA(animName(file, 'MOVE', variant))).catch(() => null);
      if (animation) return animation;
    }
    return null;
  }

  // Stands one on the ground if there is room for it, or returns null.
  async stand(kind, x, y, heading, isTall = false) {
    const { ground } = this;
    if (!isLevel(ground, x, y, kind.long * 0.6, 0.35) || (!isTall && ground.standing.near(x, y, ground.heightAt(x, y) + 6, kind.long * 0.6))) return null;
    const model = await loadModel(kind.file, { teamColor: kind.color }).catch(() => null);
    if (!model || this.isGone) return null;
    for (const [name, mesh] of model.meshByName) if (HIDDEN.test(name)) mesh.visible = false;
    const holder = new THREE.Group(),
      vehicle = { kind, model, holder, x, y, z: 0, heading, homeX: x, homeY: y, homeHeading: heading, isTall };
    holder.add(model.root);
    holder.scale.setScalar(kind.scale);
    this.root.add(holder);
    this.seat(vehicle);
    return vehicle;
  }

  // A vehicle lies on the ground as the ground lies, no part of it in the air; a walker stands upright.
  seat(vehicle) {
    const { kind, holder, heading, x, y, isTall } = vehicle,
      reach = isTall ? Math.min(16, kind.tall * 0.25) : kind.long * 0.4,
      cos = Math.cos(heading) * reach,
      sin = Math.sin(heading) * reach,
      heightAt = (ahead, aside) => this.ground.heightAt(x + ahead * cos - aside * sin, y + ahead * sin + aside * cos),
      here = this.ground.heightAt(x, y),
      [front, back, left, right] = [heightAt(1, 0), heightAt(-1, 0), heightAt(0, 1), heightAt(0, -1)];
    up.copy(upward);
    vehicle.z = Math.min(here, front, back, left, right);
    if (!isTall) {
      const along = (front - back) / 2,
        aside = (left - right) / 2;
      up.set(-(along * cos - aside * sin) / reach ** 2, -(along * sin + aside * cos) / reach ** 2, 1).normalize();
      vehicle.z = Math.min(here, (front + back) / 2, (left + right) / 2);
    }
    holder.position.set(x, y, vehicle.z);
    holder.quaternion.setFromUnitVectors(upward, up).multiply(turned.setFromAxisAngle(upward, heading + Math.PI / 2));
  }

  // ---- as it goes ----

  // time: of the battle, so that all move the same on every page
  step(seconds, time, eye) {
    const away = thing => Math.hypot(thing.x - eye.x, thing.y - eye.y);
    for (const wreck of this.wrecks) wreck.holder.visible = away(wreck) < SEEN_TO;
    for (const walker of this.walkers) {
      walker.holder.visible = away(walker) < SEEN_TO * 1.6;
      this.walk(walker, time, seconds);
    }
    for (const vehicle of this.crews) {
      const distance = away(vehicle);
      vehicle.holder.visible = distance < SEEN_TO;
      const sway = Math.sin((time + vehicle.beat) * 0.22) * vehicle.sway;
      vehicle.x = vehicle.homeX + Math.cos(vehicle.heading) * sway;
      vehicle.y = vehicle.homeY + Math.sin(vehicle.heading) * sway;
      if (vehicle.holder.visible) this.seat(vehicle);
      if (seconds > 0 && distance < FIRE_SEEN_TO) this.fire(vehicle, seconds);
    }
    this.flyShots(seconds);
    for (const fire of this.fires) if (away(fire) < FIRE_SEEN_TO) this.burn(fire, time, eye);
  }

  // There and back, turning on the spot at each end.
  walk(walker, time, seconds) {
    const { way, turn } = WALKER,
      legSeconds = (2 * way) / walker.speed,
      round = time % (2 * (legSeconds + turn)),
      isBack = round >= legSeconds + turn,
      since = isBack ? round - legSeconds - turn : round,
      along = ((Math.min(since, legSeconds) / legSeconds) * 2 - 1) * way * (isBack ? -1 : 1);
    walker.x = walker.homeX + Math.cos(walker.homeHeading) * along;
    walker.y = walker.homeY + Math.sin(walker.homeHeading) * along;
    walker.heading = walker.homeHeading + (isBack ? Math.PI : 0) + (Math.max(0, since - legSeconds) / turn) * Math.PI;
    if (!walker.holder.visible) return;
    this.seat(walker);
    walker.animation?.step(seconds);
  }

  fire(vehicle, seconds) {
    if (!vehicle.kind.gun || !vehicle.foes.length || (vehicle.wait -= seconds) > 0) return;
    if (vehicle.left <= 0) {
      vehicle.left = SHOT.burst;
      vehicle.foe = oneOf(vehicle.foes, Math.random);
    }
    this.shoot(vehicle, vehicle.foe);
    vehicle.left--;
    vehicle.wait = vehicle.left > 0 ? SHOT.beat : SHOT.wait[0] + (SHOT.wait[1] - SHOT.wait[0]) * Math.random();
  }

  shoot({ kind, x, y, z, heading }, foe) {
    const from = new THREE.Vector3(x + Math.cos(heading) * kind.long * 0.5, y + Math.sin(heading) * kind.long * 0.5, z + kind.tall * 0.7),
      to = new THREE.Vector3(foe.x + (Math.random() - 0.5) * SHOT.astray, foe.y + (Math.random() - 0.5) * SHOT.astray, 0);
    to.z = this.ground.heightAt(to.x, to.y) + Math.random() * 6;
    const way = to.clone().sub(from),
      [red, green, blue] = kind.gun.vec('Projectile_Laser_Color', [255, 90, 70, 255]);
    this.shots.push({ from, long: way.length(), way: way.normalize(), color: [red / 255, green / 255, blue / 255], age: 0 });
  }

  flyShots(seconds) {
    this.shots = this.shots.filter(shot => {
      const { from, way, long, color } = shot;
      shot.age += seconds;
      const flown = shot.age * SHOT.speed,
        at = from.clone().addScaledVector(way, Math.min(flown, long));
      if (flown >= long) {
        this.dust.burst(at.x, at.y, 3, 0.5);
        this.renderer.spawnParticle(at.x, at.y, at.z, 0, 0, 0, 3, 5, 0.18, 1, 0.7, 0.35, 0.8);
        return false;
      }
      const tail = from.clone().addScaledVector(way, Math.max(0, flown - SHOT.long));
      this.renderer.bolts.add(tail.x, tail.y, tail.z, at.x, at.y, at.z, SHOT.wide, ...color);
      return true;
    });
  }

  // Flames, and a column of smoke over them that the wind bends, to be seen from far off.
  burn({ x, y, z, wind, size, beat }, time, eye) {
    const { batch } = this.dust;
    for (let i = 0; i < SMOKE.puffs; i++) {
      const risen = (time * 0.07 + i / SMOKE.puffs + beat) % 1,
        bend = SMOKE.bend * risen * risen,
        atX = x - Math.cos(wind) * bend + 3 * Math.sin(i * 5 + risen * 6),
        atY = y - Math.sin(wind) * bend,
        atZ = z + size * 0.8 + SMOKE.high * risen;
      batch.add(atX, atY, atZ, size * (0.7 + 2.4 * risen), SMOKE.color, 1, 0.5 * Math.min(1, risen * 8) * (1 - risen) ** 1.2, i & 3, i * 2.1 + risen * 1.5, false, Math.hypot(atX - eye.x, atY - eye.y, atZ - eye.z));
    }
    for (let i = 0; i < 5; i++) {
      const life = (time * 1.7 + i / 5 + beat) % 1,
        flicker = 0.75 + 0.25 * Math.sin(time * 23 + i * 9 + beat * 40);
      this.renderer.sprites.add(x + Math.sin(i * 2.4 + time * 3) * size * 0.22, y + Math.cos(i * 1.7 + time * 2.6) * size * 0.22, z + size * (0.1 + life * 1.1), size * (0.75 - 0.5 * life), 1, 0.5 - 0.25 * life, 0.12, 0.8 * (1 - life) * flicker);
    }
  }

  // What throws a shadow of its own: [{ obj, x, y, z, visualRadius }].
  casters() {
    return [...this.crews, ...this.walkers, ...this.wrecks].map(({ holder, x, y, z, kind }) => ({ obj: holder, x, y, z, visualRadius: Math.max(kind.long, kind.tall) }));
  }

  dispose() {
    this.isGone = true;
  }
}
