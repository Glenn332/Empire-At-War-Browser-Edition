// The Lua object Fleet, for the script of a mode with <Direct_Control> in space that decides itself which ships and craft
// are in the battle: it clears the map, brings ships in at places, says which craft each side flies and where they
// arrive, and what a player can buy on the deploy screen (craftoffers.js). A battle whose script calls none of this is
// fought as always.
import { Box3, Vector3 } from '../../vendor/three/build/three.module.js';
import { db } from '../gamedata.js';
import { buildModel, getModelData } from '../model.js';
import { closeShip } from './closedtargets.js';
import { asNumber } from './scriptdisplay.js';
import { screensOf } from './controlscreens.js';
import { jumpOut, setCourse, startDuel, takeAway } from './shipcourse.js';
import { isStillOutside } from './groundarrival.js';
import { cutPower, ramState, startFall, startRam } from './shipram.js';
import { setDefense, setLeastHull, setStrike, strengthenHardpoint, strikeSpent } from './shipdefense.js';
import { scaleIn } from './sim.js';
import { simRandom } from './simrandom.js';

const MOST_STRENGTH = 1000000;
const SCENERY = ['Is_Nebula', 'Is_Ion_Storm', 'Is_Asteroid_Field'];
const DEGREES = Math.PI / 180;
const SMALLEST_SCENERY = 100;
const LONGEST_REACH = 30000;

const listOf = table => (Array.isArray(table) ? table : table && typeof table === 'object' ? Object.values(table) : []);
const share = value => Math.min(4, Math.max(0, asNumber(value, 1)));
const strength = value => Math.min(MOST_STRENGTH, Math.max(1, asNumber(value, 1)));

// Takes every ship, craft and building off the map, and its nebulas and asteroids only when asked. No side loses the
// battle by it.
export function clearMap(world, hasScenery = true) {
  for (const unit of world.units) if (!unit.dead && !(hasScenery && SCENERY.some(tag => unit.type.bool(tag)))) world.removeUnit(unit);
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

// The same as a share of its own hull and shield, for a ship or every craft of a squadron.
function setShare(unit, given) {
  if (given === undefined) return;
  for (const each of unit.isSquad ? unit.fighters : [unit]) setStrength(each, each.maxHealth * share(given), each.maxShield * share(given));
}

function setHandling(ship, speed, turning) {
  const pace = share(speed);
  ship.maxSpeed *= pace;
  ship.accel *= pace;
  ship.baseAcceleration = ship.accel;
  ship.deceleration = ship.baseDeceleration = ship.accel * 1.5;
  ship.turnRate *= share(turning);
}

// Lets the guns of a ship reach at least so far. Guns are words from the names of their shots; without any all do.
function setReach(ship, reach, guns) {
  const words = String(guns ?? '').toUpperCase().split(/[\s,|]+/).filter(Boolean),
    farther = weapon => {
      const shot = weapon.proj?.name.toUpperCase() || '';
      if (!words.length || words.some(word => shot.includes(word))) weapon.range = Math.max(weapon.range || 0, reach);
    };
  for (const hardpoint of ship.hardpoints) if (hardpoint.isWeapon) farther(hardpoint);
  for (const weapon of ship.weapons || []) if (weapon) farther(weapon);
  for (const range of ['attackRange', 'maxRange', 'engageRange']) ship[range] = Math.max(ship[range] || 0, reach);
}

// The planets, wrecks and rocks about the map as upright boxes. A box all round the middle of the battle, as a sky has,
// is none.
export function sceneryBoxes(world, scenery) {
  const boxes = [],
    box = new Box3(),
    middle = new Vector3((world.min.x + world.max.x) / 2, (world.min.y + world.max.y) / 2, 0);
  for (const { group, inst } of scenery || []) {
    if (!inst || inst.box.isEmpty()) continue;
    group.updateMatrixWorld(true);
    box.copy(inst.box).applyMatrix4(inst.root.matrixWorld);
    if (!box.containsPoint(middle)) boxes.push(boxRow(box.getCenter(new Vector3()), box.getSize(new Vector3()), 'Scenery'));
  }
  return boxes;
}

const boxRow = (center, size, kind) => ({
  X: center.x,
  Y: center.y,
  Z: center.z,
  Length: size.x,
  Width: size.y,
  Height: size.z,
  Kind: kind
});

// Those and the asteroid fields, without the small ones. boxes: what the page of a battle on the battle thread measured.
function sceneryOf(world, { scenery, boxes = sceneryBoxes(world, scenery) }) {
  const fields = world.units
    .filter(field => !field.dead && field.type.bool('Is_Asteroid_Field') && field.hitA)
    .map(field => {
      const wide = Math.max(field.hitA, field.hitB) * 2;
      return boxRow({ x: field.x, y: field.y, z: field.z + field.hitZ }, { x: wide, y: wide, z: field.hitC * 2 }, 'Asteroids');
    });
  return [...boxes, ...fields].filter(({ Length, Width, Height }) => Math.max(Length, Width, Height) >= SMALLEST_SCENERY);
}

// The length, width and height of a type's hull and how high its middle is, once its model is loaded.
function hullOf(type, world) {
  const data = getModelData(type.str('Space_Model_Name'));
  if (!data) return undefined;
  const { min, max } = buildModel(data, { headless: true }).box,
    scale = scaleIn(world, type);
  return { Length: (max.y - min.y) * scale, Width: (max.x - min.x) * scale, Height: (max.z - min.z) * scale, Middle: ((max.z + min.z) / 2) * scale };
}

// How a ship slows and leans beside an enemy it passes, from the table Duels of Fleet.Fly.
function duelsOf(given) {
  if (!given || typeof given !== 'object') return null;
  const least = Math.max(0, asNumber(given.Least, 16));
  return {
    reach: Math.max(0, asNumber(given.Reach, 1850)), pace: Math.min(1, Math.max(0, asNumber(given.Pace, 0.3))), lean: asNumber(given.Lean, 4) * DEGREES,
    least, most: Math.max(least, asNumber(given.Most, 22)), rest: Math.max(0, asNumber(given.Rest, 26))
  };
}

const harmShare = value => Math.min(100, Math.max(0, asNumber(value, 1)));
// How much of its usual damage a ship or squadron does to ships and to craft.
function setHarm(unit, given) {
  if (given.Damage_To_Ships === undefined && given.Damage_To_Craft === undefined) return;
  const harm = { ships: harmShare(given.Damage_To_Ships), craft: harmShare(given.Damage_To_Craft) };
  for (const each of unit.isSquad ? unit.fighters : [unit]) each.harm = harm;
}

export function fleetObject(scripts) {
  const { world } = scripts,
    hulls = new Map();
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
  const squadronOf = object => {
    const squadron = object?.__entity;
    if (!squadron || !(squadron.isSquad || squadron.isFighter)) throw new Error('Fleet needs a squadron');
    return squadron;
  };
  // the ships and craft a script can send away: what it brought in, and squadrons nobody of the players flies
  const leaversOf = object => {
    const one = object?.__entity;
    return one?.isSquad || one?.isFighter ? (one.isSquad ? one.fighters : [one]).filter(craft => !craft.pilot) : [shipOf(object)];
  };
  const tableOf = given => (given && typeof given === 'object' ? given : {});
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
    // what stands about the battlefield, for a script that lays courses round it
    Get_Scenery: () => sceneryOf(world, scripts.game),
    Clear_Map: options => {
      directed();
      clearMap(world, options?.Scenery !== false);
      scripts.game.goalLine?.remove(); // there is no station left to destroy
    },
    // starts loading the models of these types, so that they are there when the ships come
    Prepare: types => {
      for (const type of known(types)) scripts.game.artFor?.(type);
    },
    Bring_In: (type, player, where, options) => {
      const director = directed(),
        wanted = typeOf(type),
        owner = playerOf(player),
        place = placeOf(where),
        given = options && typeof options === 'object' ? options : {};
      if (!wanted) throw new Error('Fleet.Bring_In: there is no such type');
      const unit = world.spawn(wanted, owner, place.x, place.y, asNumber(given.Facing) * DEGREES, { scriptOrders: true, asShip: given.As_Ship === true, flightSize: given.Craft > 0 ? Math.round(given.Craft) : undefined });
      if (!unit) return undefined;
      // (the loss of a station decides nothing unless the script says so)
      if (owner.team.station === unit) owner.team.station = null;
      setHarm(unit, given);
      setShare(unit, given.Strength);
      // what the script brings in takes orders from the script alone
      unit.noAI = true;
      if (given.Points > 0) for (const craft of unit.fighters || [unit]) craft.worth = Math.min(10000, asNumber(given.Points));
      if (given.On_Board === false) for (const craft of unit.fighters || [unit]) world.controlRules?.unlisted.add(craft);
      if (given.Pilot > 0) scripts.game.spaceShooter?.scoreScreen?.tally?.seat(unit.fighters?.[0] || unit, Math.round(given.Pilot) - 1);
      if (unit.isSquad && given.Height !== undefined) {
        director.liftTo(unit, asNumber(given.Height));
        for (const craft of unit.fighters) craft.z += (simRandom() - 0.5) * 2 * Math.max(0, asNumber(given.Height_Spread, 0));
      }
      if (!unit.isSquad) {
        setStrength(unit, given.Health, given.Shield);
        setHandling(unit, given.Speed, given.Turning);
        unit.flightHeight = asNumber(given.Height);
        unit.z += unit.flightHeight;
        unit.leastHull = Math.min(1, Math.max(0, asNumber(given.Least_Hull)));
        if (given.Reach !== undefined) setReach(unit, Math.min(LONGEST_REACH, Math.max(0, asNumber(given.Reach))), given.Reach_Guns);
        if (given.Invulnerable === true) unit.invulnerable = true;
        if (given.Targetable === false) closeShip(unit, true);
        if (given.Launches === false) unit.noGarrison = true;
      }
      if (given.Jump !== false && (unit.isSquad || unit.isMobile)) world.startHyperspace(unit);
      else unit.syncObj?.();
      return scripts.wrap(unit);
    },
    // flies a ship it brought in straight to a place, at a height and speed; it steers around nothing unless asked to
    Fly: (ship, where, height, speed, options) => {
      const unit = shipOf(ship),
        { x, y } = placeOf(where),
        given = tableOf(options);
      if (unit.dead) return;
      setCourse(unit, {
        x, y, z: asNumber(height, unit.z), speed: Math.min(1000, Math.max(0, asNumber(speed, unit.maxSpeed))),
        steers: given.Steer === true, bank: Math.min(60, Math.max(0, asNumber(given.Lean))) * DEGREES, duels: duelsOf(given.Duels)
      });
    },
    // it slows and leans toward this enemy for a while, as beside one it passes
    Duel: (ship, enemy, seconds) => {
      const unit = shipOf(ship);
      if (!unit.dead && enemy?.__entity) startDuel(world, unit, enemy.__entity, Math.max(0, asNumber(seconds, 20)));
    },
    // the ship, or the craft of a squadron no person flies, leaves by hyperspace, which is no loss
    Jump_Out: (what, options) => {
      const { Find_Way, Time, Apart } = tableOf(options),
        time = Time === undefined ? undefined : Math.min(60, Math.max(0.1, asNumber(Time))),
        apart = Math.min(10, Math.max(0, asNumber(Apart, 0)));
      leaversOf(what)
        .filter(unit => !unit.dead)
        .forEach((unit, index) => jumpOut(unit, { findsWay: Find_Way === true, time, wait: index * apart }));
    },
    // the craft of a squadron nobody has seen yet, still far off in their jump, never come
    Call_Off: squadron => {
      for (const unit of leaversOf(squadron)) if (!unit.dead && unit.hyper && (!unit.hyper.shown || isStillOutside(unit))) takeAway(world, unit);
    },
    // who flies a squadron: 0 for the player of this page, the number of one who joined, or nil when no person does
    Get_Person: squadron => {
      const flown = squadronOf(squadron),
        { pilot } = [flown, ...(flown.fighters || [])].find(craft => craft.pilot) || {};
      return pilot ? (pilot.isRemote ? pilot.peer : 0) : undefined;
    },
    // its engines and guns fall silent, and it drifts to a stop
    Cut_Power: ship => {
      const unit = shipOf(ship);
      if (!unit.dead) cutPower(unit);
    },
    // flies a ship into another and shoves it along, until its hull meets that of a third
    Ram: (ship, target, options) => {
      const unit = shipOf(ship),
        given = tableOf(options);
      if (unit.dead) return;
      startRam(world, unit, shipOf(target), {
        into: given.Into ? shipOf(given.Into) : null, speed: Math.min(1000, Math.max(1, asNumber(given.Speed, unit.maxSpeed))), push: Math.min(200, Math.max(1, asNumber(given.Push_Speed, 15)))
      });
    },
    // "Coming", "Pushing", "Met" or "Failed"; nil for a ship that rams nothing
    Get_Ram: ship => ramState(shipOf(ship)),
    // it falls out of the battle, nose down
    Fall: (ship, options) => {
      const unit = shipOf(ship),
        given = tableOf(options);
      if (!unit.dead) startFall(unit, { from: given.Away_From ? shipOf(given.Away_From) : null, depth: Math.max(0, asNumber(given.Depth, 3500)), floor: asNumber(given.Floor, -Infinity) });
    },
    // how much of its hull burns, for the effect <Hull_Fires>
    Set_Fires: (ship, amount) => {
      const unit = shipOf(ship),
        screens = screensOf(scripts);
      if (screens) screens.set('fires', { ...screens.fires, [unit.id]: Math.min(1, Math.max(0, asNumber(amount))) });
    },
    // how much of what hits a ship it brought in counts, and what its guns do; changes only what the table names
    // (craft take only Least_Hull)
    Set_Defense: (ship, options) => {
      const target = ship?.__entity,
        given = tableOf(options);
      if (target?.isSquad || target?.isFighter) for (const craft of target.isSquad ? target.fighters : [target]) setLeastHull(craft, given);
      else setDefense(shipOf(ship), given);
    },
    Strengthen_Hardpoint: (ship, number, times) => strengthenHardpoint(shipOf(ship), number, times),
    // the fighters or bombers of a squadron it brought in, which soon fly on their own
    Get_Craft: squadron => {
      const { isSquad, fighters } = squadronOf(squadron);
      return (isSquad ? fighters : [squadron.__entity]).map(craft => scripts.wrap(craft));
    },
    // squadrons that together do a set share of the work on ships with a Strike_Share
    Set_Strike: (squadrons, options) => setStrike(listOf(squadrons).map(squadronOf), tableOf(options)),
    // whether every craft left of a squadron has done its part
    Is_Strike_Spent: squadron => strikeSpent(squadronOf(squadron)),
    // how fast a ship it brought in can go
    Get_Speed: ship => shipOf(ship).maxSpeed,
    Get_Hull_Size: type => {
      const wanted = typeOf(type);
      if (wanted && !hulls.get(wanted)) hulls.set(wanted, hullOf(wanted, world));
      return wanted && hulls.get(wanted);
    },
    // the craft that fill a team's ranks, in this order; the hangar of a station gets the same ones
    Set_Craft: (player, types) => directed().orderCraft(playerOf(player).team, known(types)),
    // where a team's new craft come out of hyperspace, spread over so much room to both sides, and how high
    Set_Arrival: (player, where, facing, spread, height) => {
      const { x, y } = placeOf(where);
      directed().orderArrival(playerOf(player).team, { x, y, h: asNumber(facing) * DEGREES, spread: Math.max(0, asNumber(spread)), z: height === undefined ? undefined : asNumber(height) });
    },
    // the hardpoints of a ship whose kind has this word, such as FIGHTER_BAY: how many work and how many it has
    Count_Hardpoints: (ship, word) => {
      const wanted = String(word ?? '').toUpperCase(),
        found = shipOf(ship).hardpoints.filter(({ kind }) => String(kind || '').toUpperCase().includes(wanted));
      return { Working: found.filter(({ alive }) => alive).length, All: found.length };
    },
    // what the faction of a player can field in space in the game that runs
    Get_Roster: player => directed().rosterOf(playerOf(player)),
    // the craft of one type in a squadron, 1 for a ship
    Get_Size: type => {
      const known = typeOf(type);
      return Math.max(1, (known && world.controlRules.craft.membersOf(known).length) || 1);
    },
    __missing: scripts.absent('Fleet')
  };
}
