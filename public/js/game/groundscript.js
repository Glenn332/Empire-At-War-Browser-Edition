// The Lua object Ground, for the script of a mode with <Battle_Ground>: how high the ground is, places for buildings, the
// buildings themselves with their guns and shields, and the fight seen below. In a battle in open space Is_On() is false,
// the other functions give nil and do nothing.
import { db } from '../gamedata.js';
import { getModelData } from '../model.js';
import { timeOfDay } from './battletimes.js';
import { buildingType, siteOf, sizeOf, timesFor } from './groundbuildings.js';
import { setLeastHull } from './shipdefense.js';
import { landModelName } from './landmodels.js';
import { asNumber } from './scriptdisplay.js';
import { isOnWater } from './watercontact.js';
import { simRandom } from './simrandom.js';

const DEGREES = Math.PI / 180;
const FACTIONS = /[\s,|]+/;
const TRIES = 90; // places looked at for a building
const LARGEST = 400; // the most of anything in the fight below
const NO_BUILDING = /^UC_|TEMPLATE|BUILD_PAD|DUMMY|SPAWNER|MULTIPLAYER|^CIN_/i;
const WET = { below: 6, costs: 60 };

const tableOf = given => (given && typeof given === 'object' ? given : {});
const listOf = table => (Array.isArray(table) ? table : Object.values(tableOf(table)));
const between = (value, least, most) => Math.min(most, Math.max(least, value));

// ---- which building ----

const isBuilding = type => /structure/i.test(type.tag || '') && !NO_BUILDING.test(type.name) && !!type.str('Land_Model_Name');
const sidesOf = type => type.str('Affiliation').toUpperCase().split(FACTIONS).filter(Boolean);

// The game's building with the first of these models it has, or with a part of a name; of several the one that is most a
// faction's own.
export function findBuilding({ models = [], like = '', faction = '' }) {
  const all = [...db.types.values()].filter(isBuilding),
    side = faction.toUpperCase(),
    strange = type => (sidesOf(type).includes(side) ? 0 : 100) + sidesOf(type).length,
    best = found => found.sort((one, other) => strange(one) - strange(other) || (one.name < other.name ? -1 : 1))[0] || null,
    plain = file => file.toUpperCase().replace(/\.ALO$/, '');
  for (const model of models) {
    const found = best(all.filter(type => plain(type.str('Land_Model_Name')) === plain(String(model))));
    if (found) return found;
  }
  return like ? best(all.filter(type => type.name.toUpperCase().includes(like.toUpperCase()))) : null;
}

// ---- where ----

// How unfit a place is for a building that takes this much room: rough or wet ground, a hill top, others too near.
function faultOf(ground, x, y, { room, apart, from }) {
  const middle = ground.heightAt(x, y),
    wet = ground.water === null ? -Infinity : ground.water + WET.below;
  let rough = middle < wet ? WET.costs : 0,
    around = 0;
  for (let turn = 0; turn < 12; turn++)
    for (const share of [0.5, 1]) {
      const height = ground.heightAt(x + Math.cos((turn * Math.PI) / 6) * room * share, y + Math.sin((turn * Math.PI) / 6) * room * share);
      rough += Math.abs(height - middle) + (height < wet ? WET.costs : 0);
    }
  for (let turn = 0; turn < 8; turn++) around += ground.heightAt(x + Math.cos((turn * Math.PI) / 4) * room * 2, y + Math.sin((turn * Math.PI) / 4) * room * 2) / 8;
  const crowded = from.reduce((sum, place) => sum + Math.max(0, apart - Math.hypot(place.x - x, place.y - y)), 0);
  // (in a city it stands on a square or in a wide street)
  const narrow = ground.city ? Math.max(0, room + 60 - ground.city.roomAt(x, y)) : 0;
  return rough + 0.7 * Math.max(0, middle - around) + crowded + 3 * narrow;
}

export function findPlace(ground, { around, within, room, apart = 0, from = [] }, chance = simRandom) {
  let best = null;
  for (let count = 0; count < TRIES; count++) {
    const x = around.x + (chance() * 2 - 1) * within,
      y = around.y + (chance() * 2 - 1) * within,
      fault = faultOf(ground, x, y, { room, apart, from });
    if (!best || fault < best.fault) best = { x, y, fault };
  }
  return best;
}

// What the file of the map has under a name, in its order: { name, x, y, z, facing }. On a map that is spread out they lie on
// the ground.
export function markersOf(ground, name) {
  const isNamed = text => !!text && text.toUpperCase() === name.trim().toUpperCase();
  return ground.map.objects
    .filter(({ type, hint }) => isNamed(type.name) || isNamed(hint))
    .map(({ type, pos, rot }) => {
      const { x, y } = ground.fromMap(pos[0], pos[1]);
      return {
        name: type.name,
        x,
        y,
        z: ground.numbers.isMade ? ground.fromMapHeight(pos[2]) : ground.surfaceAt(x, y),
        facing: ((rot[2] % 360) + 360) % 360
      };
    });
}

// ---- the Lua object ----

const shotOfHardpoints = type => type.list('HardPoints').map(name => db.hardpoint(name)?.str('Fire_Projectile_Type')).find(name => name && db.type(name)) || '';

const GUN_OPTIONS = {
  Reach: [100, 10000],
  Damage: [0, 100000],
  Speed: [100, 20000],
  Shots: [1, 100],
  Between: [0.02, 10],
  Every: [0.05, 60],
  Turn: [1, 720],
  Sway: [0, 1000],
  Strike: [0, 1]
};

// Without a shot of the game's named they fire the one the building has in land battles.
function gunOptions(given, { of }) {
  const options = {};
  for (const [name, [least, most]] of Object.entries(GUN_OPTIONS)) if (given[name] !== undefined) options[name.toLowerCase()] = between(asNumber(given[name]), least, most);
  if (options.shots) options.shots = Math.round(options.shots);
  const wanted = String(given.Shot?.__type?.name || given.Shot || '');
  options.shot = db.type(wanted) ? wanted : db.type(of).list('Projectile_Types').find(name => db.type(name)) || shotOfHardpoints(db.type(of));
  if (!options.shot) console.warn(`Ground.Set_Guns: ${of} has no shot, and there is none called ${wanted}`);
  return options;
}

// Its hull and shield as whole numbers, whatever its XML says.
function setStrength(unit, { Hull, Shield }) {
  if (Hull !== undefined && unit.maxHealth > 0) {
    unit.rescaleHealth(between(asNumber(Hull), 1, 1000000) / unit.maxHealth);
    unit.health = unit.maxHealth;
  }
  if (Shield !== undefined) unit.maxShield = unit.shield = between(asNumber(Shield), 0, 1000000);
}

export function groundObject(scripts) {
  const { world, game } = scripts,
    ground = () => world.ground || null,
    site = () => siteOf(world, { prepare: type => game.artFor?.(type) });
  const playerOf = player => {
    if (!player?.__player) throw new Error('Ground needs a player of this battle');
    return player.__player;
  };
  const placeOf = where => {
    const place = scripts.at(where);
    if (!place) throw new Error('Ground needs a unit or a position');
    return place;
  };
  const landType = value => {
    const type = value?.__type || db.type(String(value ?? ''));
    if (!type?.str('Land_Model_Name')) throw new Error(`Ground: there is no building called ${value?.__type?.name ?? value}`);
    return type;
  };
  const buildingOf = object => {
    const unit = object?.__entity;
    if (!unit?.building) throw new Error('Ground needs a building it placed');
    return unit;
  };
  // (every page loads what is about to be placed)
  const prepare = type => {
    const isAsked = site().acts.some(([what, name]) => what === 'load' && name === type.name);
    if (!isAsked) site().act('load', type.name);
  };
  const timesOf = (type, { Size, Most_Larger, Most_Reach }) => {
    const size = sizeOf(type, ground().map);
    return size ? timesFor(size, { wide: asNumber(Size), most: between(asNumber(Most_Larger, 4), 1, 20), reach: Most_Reach > 0 ? asNumber(Most_Reach) : Infinity }) : 1;
  };
  const placeBuilding = (what, player, where, facing, options) => {
    const type = landType(what),
      { x, y } = placeOf(where),
      given = tableOf(options),
      at = { x, y, heading: asNumber(facing) * DEGREES },
      how = { level: between(asNumber(given.Level), 0, 2000), levelTo: given.Level_To === undefined ? null : asNumber(given.Level_To), times: timesOf(type, given), text: String(given.Name ?? '').slice(0, 60) };
    prepare(type);
    if (given.Scenery === true) {
      site().standOnly(type, at, how);
      return undefined;
    }
    const unit = site().place(type, playerOf(player), at, how);
    if (!unit) return undefined;
    setStrength(unit, given);
    setLeastHull(unit, given);
    return scripts.wrap(unit);
  };
  const showBattle = given => {
    const { Players, Fights, Wrecks, Walkers } = tableOf(given),
      { levels } = ground(),
      count = (value, usual) => Math.round(between(asNumber(value, usual), 0, LARGEST)),
      // (what the fight stays clear of)
      places = [...levels.map(({ x, y, radius }) => ({ x, y, room: radius })), ...site().buildings.filter(({ unit }) => unit).map(({ unit }) => ({ x: unit.x, y: unit.y, room: unit.visualRadius }))];
    site().act('fight', { seed: Math.floor(simRandom() * 4294967296), sides: listOf(Players).map(player => playerOf(player).team.factionName), fights: count(Fights, 2), wrecks: count(Wrecks, 3), walkers: count(Walkers, 1), places });
  };
  // Without a ground a function gives nil.
  const overGround = work => (...values) => (ground() ? work(...values) : undefined);
  return {
    __wrap: true,
    __name: 'Ground',
    Is_On: () => !!ground(),
    // of the ground, or of the water over it
    Get_Height: overGround(where => {
      const { x, y } = placeOf(where);
      return ground().surfaceAt(x, y);
    }),
    // the name of the time of day the <Times> of the ground's file gave this battle
    Get_Time_Of_Day: () => timeOfDay(world),
    // the places the map has marked: things of its file whose type, or the text they have in the map editor, is this name
    Get_Markers: overGround(name =>
      markersOf(ground(), String(name ?? '')).map(({ name: type, x, y, z, facing }) => ({
        Name: type,
        Position: scripts.pos(x, y, z),
        Facing: facing
      }))
    ),
    Find_Building: overGround(options => {
      const { Models, Like, Player } = tableOf(options),
        found = findBuilding({ models: listOf(Models), like: String(Like ?? ''), faction: Player ? playerOf(Player).team.factionName : '' });
      if (!found || !buildingType({ of: found.name }, ground().map)) return undefined;
      prepare(found);
      return found.name;
    }),
    // as large as its game has it; nil while its model loads, which the first call starts
    Get_Size: overGround(what => {
      const type = landType(what),
        size = getModelData(landModelName(type, ground().map)) && sizeOf(type, ground().map);
      if (!size) {
        prepare(type);
        return undefined;
      }
      const { Length, Width, Height, Reach } = size;
      return { Length, Width, Height, Reach };
    }),
    // the most level dry place about another one
    Find_Place: overGround(options => {
      const { Around, Within, Room, Apart, From } = tableOf(options),
        found = findPlace(ground(), { around: placeOf(Around), within: Math.max(0, asNumber(Within, 400)), room: Math.max(10, asNumber(Room, 100)), apart: Math.max(0, asNumber(Apart)), from: listOf(From).map(placeOf) });
      return scripts.pos(found.x, found.y, ground().surfaceAt(found.x, found.y));
    }),
    Place_Building: overGround(placeBuilding),
    Set_Guns: overGround((what, options) => {
      const { id, building } = buildingOf(what);
      site().act('arm', id, gunOptions(tableOf(options), building));
    }),
    // while it is up nothing hurts the building
    Raise_Shield: overGround((building, options) => {
      const unit = buildingOf(building),
        { Room, Radius_Least, Radius_Most } = tableOf(options),
        least = between(asNumber(Radius_Least, 200), 10, 3000);
      if (unit.dead) return;
      site().shield(unit, db.type(unit.building.of), { room: between(asNumber(Room, 1.3), 0.1, 10), least, most: Math.max(least, asNumber(Radius_Most, 330)) });
    }),
    Lower_Shield: overGround(building => {
      const { id } = buildingOf(building);
      if (ground().domes.some(dome => dome.id === id && dome.isUp)) site().act('lower', id);
    }),
    // from 1 to 0: below 0.4 the dome begins to flicker, but it holds
    Set_Shield_Strength: overGround((building, strength) => {
      const { id } = buildingOf(building),
        share = between(asNumber(strength, 1), 0, 1);
      if (ground().domes.some(dome => dome.id === id && dome.isUp && dome.strength !== share)) site().act('weaken', id, share);
    }),
    Show_Battle: overGround(showBattle),
    // heights: a share of those in <Waves>, or a list with the height of each
    Set_Waves: overGround((heights, seconds) => {
      if (!ground().waves?.waves.length) return console.warn('Ground.Set_Waves needs <Waves> for this map');
      const list =
        heights && typeof heights === 'object' ? listOf(heights).map(height => asNumber(height)) : Math.max(0, asNumber(heights, 1));
      site().act('waves', list, Math.max(0, asNumber(seconds)), world.time);
    }),
    Get_Waves: overGround(() => ground().waves?.waves.map(({ now }) => now) || []),
    Set_Water_Level: overGround((height, seconds) => {
      if (ground().water === null) return console.warn('Ground.Set_Water_Level: this map has no water');
      site().act('tide', between(asNumber(height), -10000, 10000), Math.max(0, asNumber(seconds)), world.time);
    }),
    // a craft that touches the water, or lies on it
    Is_On_Water: overGround(unit => {
      const entity = unit?.__entity,
        craft = entity?.isSquad ? entity.fighters.find(other => !other.dead) : entity;
      if (!entity) throw new Error('Ground.Is_On_Water needs a craft or a squadron');
      return !!craft && isOnWater(world, craft);
    }),
    Get_Water_Level: overGround(() => ground().water ?? undefined),
    __missing: scripts.absent('Ground')
  };
}
