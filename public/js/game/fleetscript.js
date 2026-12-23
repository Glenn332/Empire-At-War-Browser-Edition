// The Lua object Fleet, for the script of a mode with <Direct_Control> in space that decides itself which ships and craft
// are in the battle: it clears the map, brings ships in at places, says which craft each side flies and where they
// arrive, and what a player can buy on the deploy screen (craftoffers.js). A battle whose script calls none of this is
// fought as always.
import { db } from '../gamedata.js';
import { buildModel, getModelData } from '../model.js';
import { asNumber } from './scriptdisplay.js';
import { jumpOut, setCourse } from './shipcourse.js';

const MOST_STRENGTH = 1000000;
const SCENERY = ['Is_Nebula', 'Is_Ion_Storm', 'Is_Asteroid_Field'];
const DEGREES = Math.PI / 180;

const listOf = table => (Array.isArray(table) ? table : table && typeof table === 'object' ? Object.values(table) : []);
const share = value => Math.min(4, Math.max(0, asNumber(value, 1)));
const strength = value => Math.min(MOST_STRENGTH, Math.max(1, asNumber(value, 1)));

// Takes every ship, craft and building off the map, but not its nebulas and asteroids. No side loses the battle by it.
export function clearMap(world) {
  for (const unit of world.units) if (!unit.dead && !SCENERY.some(tag => unit.type.bool(tag))) world.removeUnit(unit);
  for (const squad of world.squads) squad.dead = true;
  for (const team of world.teams) team.station = null;
  world.recountPop();
}

// Gives a ship its hull and shield as whole numbers, whatever its XML says; its hardpoints grow or shrink with the hull.
function setStrength(ship, health, shield) {
  if (health !== undefined && ship.maxHealth > 0) {
    ship.rescaleHealth(strength(health) / ship.maxHealth);
    ship.health = ship.maxHealth;
    for (const hardpoint of ship.hardpoints) hardpoint.health = hardpoint.maxHealth;
  }
  if (shield !== undefined && ship.maxShield > 0) ship.maxShield = ship.shield = strength(shield);
}

function setHandling(ship, speed, turning) {
  const pace = share(speed);
  ship.maxSpeed *= pace;
  ship.accel *= pace;
  ship.baseAcceleration = ship.accel;
  ship.deceleration = ship.baseDeceleration = ship.accel * 1.5;
  ship.turnRate *= share(turning);
}

// The length, width and height of a type's hull, once its model is loaded.
const hulls = new WeakMap();
function hullOf(type) {
  if (hulls.has(type)) return hulls.get(type);
  const data = getModelData(type.str('Space_Model_Name'));
  if (!data) return undefined;
  const { min, max } = buildModel(data, { headless: true }).box,
    scale = type.num('Scale_Factor', 1),
    hull = { Length: (max.y - min.y) * scale, Width: (max.x - min.x) * scale, Height: (max.z - min.z) * scale };
  hulls.set(type, hull);
  return hull;
}

const harmShare = value => Math.min(100, Math.max(0, asNumber(value, 1)));
// How much of its usual damage a ship or squadron does to ships and to craft.
function setHarm(unit, given) {
  if (given.Damage_To_Ships === undefined && given.Damage_To_Craft === undefined) return;
  const harm = { ships: harmShare(given.Damage_To_Ships), craft: harmShare(given.Damage_To_Craft) };
  for (const each of unit.isSquad ? unit.fighters : [unit]) each.harm = harm;
}

export function fleetObject(scripts) {
  const { world } = scripts;
  const playerOf = player => {
    if (!player?.__player) throw new Error('Fleet needs a player of this battle');
    return player.__player;
  };
  const typeOf = value => value?.__type || db.type(String(value ?? ''));
  const known = types => listOf(types).map(typeOf).filter(Boolean);
  const directed = () => {
    const director = scripts.game.spaceShooter?.director;
    if (scripts.land || !director) throw new Error('Fleet needs a battle in space with Direct_Control');
    return director;
  };
  const shipOf = object => {
    const ship = object?.__entity;
    if (!ship?.scriptOrders) throw new Error('Fleet needs a ship it brought in');
    return ship;
  };
  const placeOf = where => {
    const place = scripts.at(where);
    if (!place) throw new Error('Fleet needs a unit or a position');
    return place;
  };
  return {
    __wrap: true,
    __name: 'Fleet',
    // the edges of the battlefield
    Get_Area: () => {
      const { min, max } = world;
      return { Left: min.x, Right: max.x, Bottom: min.y, Top: max.y };
    },
    Clear_Map: () => {
      directed();
      clearMap(world);
    },
    // starts loading the models of these types, so that they are there when the ships come
    Prepare: types => {
      for (const type of known(types)) scripts.game.artFor?.(type);
    },
    Bring_In: (type, player, where, options) => {
      directed();
      const wanted = typeOf(type),
        owner = playerOf(player),
        place = placeOf(where),
        given = options && typeof options === 'object' ? options : {};
      if (!wanted) throw new Error('Fleet.Bring_In: there is no such type');
      const unit = world.spawn(wanted, owner, place.x, place.y, asNumber(given.Facing) * DEGREES);
      if (!unit) return undefined;
      setHarm(unit, given);
      // what the script brings in takes orders from the script alone
      unit.noAI = true;
      if (!unit.isSquad) {
        setStrength(unit, given.Health, given.Shield);
        setHandling(unit, given.Speed, given.Turning);
        unit.z += asNumber(given.Height);
        unit.scriptOrders = true;
        unit.leastHull = Math.min(1, Math.max(0, asNumber(given.Least_Hull)));
        if (given.Invulnerable === true) unit.invulnerable = true;
        if (given.Targetable === false) unit.targetableUnit = false;
        if (given.Launches === false) unit.noGarrison = true;
      }
      if (given.Jump !== false && (unit.isSquad || unit.isMobile)) world.startHyperspace(unit);
      else unit.syncObj?.();
      return scripts.wrap(unit);
    },
    // flies a ship it brought in straight to a place, at a height and speed; it steers around nothing
    Fly: (ship, where, height, speed) => {
      const unit = shipOf(ship),
        { x, y } = placeOf(where);
      if (!unit.dead) setCourse(unit, { x, y, z: asNumber(height, unit.z), speed: Math.min(1000, Math.max(0, asNumber(speed, unit.maxSpeed))) });
    },
    // the ship leaves by hyperspace, which is no loss
    Jump_Out: ship => {
      const unit = shipOf(ship);
      if (!unit.dead && !unit.hyper) jumpOut(unit);
    },
    // how fast a ship it brought in can go
    Get_Speed: ship => shipOf(ship).maxSpeed,
    Get_Hull_Size: type => {
      const wanted = typeOf(type);
      return wanted && hullOf(wanted);
    },
    // the craft that fill a team's ranks, in this order; the hangar of a station gets the same ones
    Set_Craft: (player, types) => directed().orderCraft(playerOf(player).team, known(types)),
    // where a team's new craft come out of hyperspace, spread over so much room to both sides, and how high
    Set_Arrival: (player, where, facing, spread, height) => {
      const { x, y } = placeOf(where);
      directed().orderArrival(playerOf(player).team, { x, y, h: asNumber(facing) * DEGREES, spread: Math.max(0, asNumber(spread)), z: height === undefined ? undefined : asNumber(height) });
    },
    // the craft of one type in a squadron, 1 for a ship
    Get_Size: type => Math.max(1, typeOf(type)?.list('Squadron_Units').length || 1),
    __missing: scripts.absent('Fleet')
  };
}
