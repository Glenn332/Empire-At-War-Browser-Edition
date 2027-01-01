// The buildings a mode puts on the ground of a battle over land (Ground.Place_Building in groundscript.js). A building of
// the game's land battles becomes a unit of the battle, of a type made from it (madetypes.js), that craft and shots meet as
// it is drawn; it looks as damaged as it is and leaves its wreck. With it come the ground made level for it, its guns
// (groundguns.js) and the shield over it.
//
// The page that decides the battle keeps all it does to the ground in a row (acts), and every other page does the same in
// the same order, also one that joins late (spacenet.js). Units come to those pages by themselves.
import { db } from '../gamedata.js';
import { getModelData } from '../model.js';
import { drawnSolidOf } from './collmesh.js';
import { placeMatrix, footOf } from './groundseat.js';
import { GroundGun } from './groundguns.js';
import { BUILDING_NAME, landModelName } from './landmodels.js';
import { madeTypes, useMadeTypes } from './madetypes.js';

const MOST_STATES = 9;
const STRAY = 200; // the farthest 1/200 of a model's surface says nothing about its size
const SHIELD = { room: 1.3, least: 200, most: 330 };
const SEEN = 2200; // how far a building sees
const EXPLOSION = 'Huge_Explosion_Land';

// ---- types ----

// What a building is made from: the plainest thing of the game that hangs still in space and can be hit.
let still = null;
function stillType() {
  if (still && db.type(still.name) === still) return still;
  const hangs = [...db.types.values()].filter(type => type.behaviors?.().has('DUMMY_ORBITAL_STRUCTURE') && type.num('Tactical_Health', 0) > 0 && !type.list('Squadron_Units').length && type.str('Space_Model_Name')),
    // (mods have types without a part of their own that only count something)
    real = hangs.filter(type => /\bstructure\b/i.test(type.str('CategoryMask')) && type.str('Armor_Type') && !/dummy/i.test(type.tag + type.name)),
    parts = type => type.list('HardPoints').length;
  return (still = (real.length ? real : hangs).sort((one, other) => parts(one) - parts(other) || (one.name < other.name ? -1 : 1))[0] || null);
}

// (one type for each name it is shown under)
const markOf = text => (text ? '_' + [...text].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 46656, 7).toString(36).toUpperCase() : '');
const plainName = name => name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');

// The type of the unit a building of the land battles becomes. of: its name; times: how much larger it is made; text: the
// name it is shown under.
export function buildingType({ of, times = 1, text = '' }, map) {
  const land = db.type(String(of)),
    base = stillType();
  if (!land || !base) return null;
  const name = `${BUILDING_NAME}${Math.round(times * 1000)}_${plainName(land.name).slice(0, 72)}${markOf(text)}`,
    known = db.type(name);
  if (known) return known;
  const definition = {
    name,
    base: base.name,
    text: text || db.t(land.str('Text_ID')) || land.name,
    parts: [],
    bones: [],
    abilities: [],
    tags: {
      Space_Model_Name: landModelName(land, map),
      Scale_Factor: land.num('Scale_Factor', 1) * times,
      Affiliation: land.str('Affiliation'),
      CategoryMask: 'Structure',
      Space_Layer: 'None',
      SpaceBehavior: 'DUMMY_ORBITAL_STRUCTURE, SELECTABLE, REVEAL, HIDE_WHEN_FOGGED, UNIT_AI, DAMAGE_TRACKING',
      HardPoints: '',
      Projectile_Types: '',
      Shield_Points: 0,
      Space_FOW_Reveal_Range: SEEN,
      Death_Explosions: land.str('Death_Explosions') || EXPLOSION,
      Death_Clone: '',
      SFXEvent_Fire: land.str('SFXEvent_Fire'),
      Turret_Bone_Name: land.str('Turret_Bone_Name'),
      Barrel_Bone_Name: land.str('Barrel_Bone_Name'),
      Turret_Rotate_Extent_Degrees: 360,
      Turret_Elevate_Extent_Degrees: 180
    }
  };
  useMadeTypes([...madeTypes(), definition]);
  return db.type(name) || null;
}

// ---- size ----

const reaches = new WeakMap();
// How far a model reaches from its foot, but for a stray piece.
function reachOf(shape) {
  if (reaches.has(shape)) return reaches.get(shape);
  const { T: corners } = shape,
    pieces = [];
  let whole = 0;
  for (let at = 0; at < corners.length; at += 9) {
    const side = (corner, axis) => corners[at + corner * 3 + axis] - corners[at + axis],
      area = Math.hypot(side(1, 1) * side(2, 2) - side(1, 2) * side(2, 1), side(1, 2) * side(2, 0) - side(1, 0) * side(2, 2), side(1, 0) * side(2, 1) - side(1, 1) * side(2, 0));
    let far = 0;
    for (let corner = at; corner < at + 9; corner += 3) far = Math.max(far, Math.hypot(corners[corner], corners[corner + 1], Math.max(0, corners[corner + 2])));
    pieces.push({ far, area });
    whole += area;
  }
  pieces.sort((one, other) => other.far - one.far);
  let left = whole / STRAY,
    reach = 0;
  for (const { far, area } of pieces) {
    reach = far;
    left -= area;
    if (left <= 0) break;
  }
  reaches.set(shape, reach);
  return reach;
}

const solidOf = (type, map, state = 0) => drawnSolidOf(getModelData(landModelName(type, map)), state);

// { Length, Width, Height, Reach, Whole } of a building of the land battles as large as its game has it, or null until its
// model is loaded. Reach: how far it goes from its middle over the ground; Whole: how far any of it is from its foot.
export function sizeOf(type, map) {
  const shape = solidOf(type, map);
  if (!shape) return null;
  const { box } = shape,
    scale = type.num('Scale_Factor', 1),
    corner = Math.hypot(Math.max(-box[0], box[3]), Math.max(-box[1], box[4]), Math.max(0, box[5]));
  return { Length: (box[4] - box[1]) * scale, Width: (box[3] - box[0]) * scale, Height: box[5] * scale, Reach: footOf(shape).wide * scale, Whole: Math.min(corner, reachOf(shape) * 1.2) * scale };
}

// How many times larger one is made that should be `wide` across, but not more than `most` times; its shield, if any, may
// reach no farther than `reach`.
export function timesFor(size, { wide = 0, most = 4, reach = Infinity }) {
  const now = Math.max(size.Length, size.Width, size.Height),
    times = now > 0 ? Math.max(1, Math.min(most, wide / now)) : 1;
  return Math.min(times, reach / Math.max(1, size.Whole));
}

// ---- damage ----

// Which of its damaged states a building with this share of its hull shows, or 0 when its model has none.
export function damageState(type, share, map) {
  const levels = type.list('Land_Damage_Thresholds').map(Number),
    states = type.list('Land_Damage_Alternates').map(Number),
    meshes = getModelData(landModelName(type, map))?.meshes || [];
  let at = 0;
  while (at + 1 < levels.length && share <= levels[at + 1]) at++;
  const state = states[at] || 0;
  return state > 0 && state <= MOST_STATES && meshes.some(({ name }) => new RegExp(`_ALT${state}(?!\\d)`, 'i').test(name)) ? state : 0;
}

function showState(unit, state) {
  unit.model?.alts?.forEach((groups, index) => groups?.forEach(group => (group.visible = index === state && !group.userData.hiddenByDefault)));
}

// ---- on the ground ----

class Building {
  constructor(id, type) {
    this.id = id; // of its unit, as the page that decides has it
    this.type = type; // the building of the land battles
    this.unit = null;
    this.state = -1;
    this.shape = null;
    this.gun = null;
  }
}

export class BuildingSite {
  // isHost: this page decides the battle; prepare(type): loads its models, and may return a promise;
  // unitOf(id): the unit of this page for one of the page that decides
  constructor(world, { isHost = true, prepare = () => null, unitOf = id => world.units.find(unit => unit.id === id && !unit.dead) || null } = {}) {
    this.world = world;
    this.ground = world.ground;
    this.isHost = isHost;
    this.acts = [];
    this.buildings = [];
    this.prepare = prepare;
    this.unitOf = unitOf;
  }

  // ---- what is done to the ground, on every page ----

  act(...act) {
    this.acts.push(act);
    return this.apply(act);
  }

  apply([what, ...values]) {
    return this[ACTS[what]]?.(...values);
  }

  load(name) {
    const type = db.type(name),
      unitType = type && buildingType({ of: name }, this.ground.map);
    if (unitType) this.prepare(unitType);
  }

  makeLevel(x, y, radius, height) {
    return this.ground.makeLevel(x, y, radius, { height });
  }

  // Something that only stands there: a building without a part in the battle, or the wreck of one.
  stand(name, x, y, heading, times, state) {
    const { ground } = this,
      type = db.type(name),
      model = type && landModelName(type, ground.map);
    if (!model) return;
    const put = () => {
      const scale = type.num('Scale_Factor', 1) * times,
        shape = solidOf(type, ground.map, state);
      if (!shape) return;
      ground.standing.putBuilding({ type, model, state, x, y, heading, scale, shape });
    };
    if (getModelData(model)) put();
    else Promise.resolve(this.prepare(buildingType({ of: name }, ground.map))).then(put);
  }

  add(id, name) {
    this.buildings.push(new Building(id, db.type(name)));
  }

  arm(id, options) {
    const building = this.of(id);
    if (building) building.gun = new GroundGun(options);
  }

  raiseShield(id, x, y, radius, player) {
    const { ground, world } = this;
    ground.domes.push({ id, x, y, z: ground.heightAt(x, y), radius, height: radius, isUp: true, strength: 1, owner: world.players.find(other => other.id === player) || null });
    this.shieldChanged(id, true);
  }

  // strength: 0 to 1, how steady the dome looks
  weakenShield(id, strength) {
    for (const dome of this.ground.domes) if (dome.id === id) dome.strength = strength;
  }

  lowerShield(id) {
    for (const dome of this.ground.domes) if (dome.id === id) dome.isUp = false;
    this.shieldChanged(id, false);
  }

  // Nothing can hurt what is under a shield.
  shieldChanged(id, isUp) {
    this.ground.touch();
    const unit = this.of(id)?.unit;
    if (this.isHost && unit) unit.invulnerable = isUp;
  }

  // time: of the battle when it began, as another page can hear of it later
  setWaves(heights, seconds, time) {
    this.ground.waves?.setHeights(heights, seconds, time);
  }

  setWaterLevel(level, seconds, time) {
    this.ground.movingWater()?.setLevel(level, seconds, time);
  }

  showFight(fight) {
    this.ground.fight = fight;
  }

  // ---- on the page that decides ----

  of(id) {
    return this.buildings.find(building => building.id === id);
  }

  // Puts a building on the ground and returns its unit. at: { x, y, heading }; options: { level, levelTo, times, text }.
  place(land, player, { x, y, heading }, { level = 0, levelTo = null, times = 1, text = '' }) {
    const { world, ground } = this;
    if (level > 0) this.act('level', x, y, level, levelTo);
    const building = { of: land.name, times, text },
      type = buildingType(building, ground.map),
      unit = type && world.spawn(type, player, x, y, heading, { scriptOrders: true, building });
    if (!unit || unit.isSquad) return null;
    if (player.team.station === unit) player.team.station = null;
    unit.z = ground.heightAt(x, y);
    unit.noAI = unit.noGarrison = true;
    unit.hpDies = false;
    unit.maxSpeed = unit.turnRate = 0;
    unit.syncObj();
    this.act('add', unit.id, land.name);
    this.follow(this.of(unit.id));
    return unit;
  }

  standOnly(land, { x, y, heading }, { level = 0, levelTo = null, times = 1 }) {
    if (level > 0) this.act('level', x, y, level, levelTo);
    this.act('stand', land.name, x, y, heading, times, 0);
  }

  shield(unit, land, { room = SHIELD.room, least = SHIELD.least, most = SHIELD.most }) {
    const whole = (sizeOf(land, this.ground.map)?.Whole || 0) * (unit.building?.times || 1),
      radius = Math.max(least, Math.min(most, whole * room));
    this.act('raise', unit.id, unit.x, unit.y, radius, unit.player.id);
  }

  // A destroyed building leaves its wreck, if its model has one.
  fall({ unit, type }) {
    const state = damageState(type, 0, this.ground.map);
    if (this.ground.domes.some(dome => dome.id === unit.id && dome.isUp)) this.act('lower', unit.id);
    this.act('gone', unit.id);
    if (state) this.act('stand', type.name, unit.x, unit.y, unit.heading, unit.building.times, state);
  }

  remove(id) {
    const building = this.of(id);
    if (!building) return;
    if (building.shape) this.ground.standing.setBuilding(building.unit, null);
    this.buildings = this.buildings.filter(other => other !== building);
  }

  // ---- every step, on every page ----

  step(seconds) {
    for (const building of this.buildings) {
      building.unit ||= this.unitOf(building.id);
      const { unit, gun } = building;
      if (!unit) continue;
      if (unit.dead) {
        if (this.isHost) this.fall(building);
        continue;
      }
      this.follow(building);
      gun?.step(this.world, unit, seconds, this.isHost);
    }
  }

  // Keeps a building looking, and being, as damaged as its hull.
  follow(building) {
    building.unit ||= this.unitOf(building.id);
    if (!building.unit) return;
    const { unit, type } = building,
      { map, standing } = this.ground,
      state = damageState(type, unit.maxHealth > 0 ? unit.health / unit.maxHealth : 1, map);
    if (state !== building.state || (!building.shape && unit.model)) {
      const shape = solidOf(type, map, state);
      if (!shape) return;
      if (!building.shape) unit.z = this.ground.heightAt(unit.x, unit.y);
      building.state = state;
      building.shape = shape;
      standing.setBuilding(unit, shape);
      showState(unit, state);
    }
    // (a model that came late brings a hull of its own)
    if (unit.coll !== building.shape) {
      const { box } = building.shape;
      unit.coll = building.shape;
      unit.collR = Math.hypot(Math.max(-box[0], box[3]), Math.max(-box[1], box[4]), Math.max(-box[2], box[5])) * unit.scale;
      showState(unit, state);
    }
  }

  // ---- what other pages are told ----

  // The craft each gun follows, as [building, craft, building, craft, ...].
  aims() {
    return this.buildings.flatMap(({ id, gun }) => (gun ? [id, gun.target?.id || 0] : []));
  }

  takeAims(aims) {
    for (let at = 0; at + 1 < aims.length; at += 2) {
      const gun = this.of(aims[at])?.gun;
      if (gun) gun.target = aims[at + 1] ? this.unitOf(aims[at + 1]) : null;
    }
  }
}

const ACTS = {
  load: 'load',
  level: 'makeLevel',
  stand: 'stand',
  add: 'add',
  arm: 'arm',
  raise: 'raiseShield',
  weaken: 'weakenShield',
  lower: 'lowerShield',
  gone: 'remove',
  fight: 'showFight',
  waves: 'setWaves',
  tide: 'setWaterLevel'
};

// The building site of a battle, made with the first thing a script does to its ground.
export const siteOf = (world, options) => (world.ground.site ||= new BuildingSite(world, options));

// The type of a unit another page tells of, which may be a building this page has not made a type for yet.
export const spawnedType = (world, { type, flight }) => (flight?.building && world.ground ? buildingType(flight.building, world.ground.map) : db.type(type));
