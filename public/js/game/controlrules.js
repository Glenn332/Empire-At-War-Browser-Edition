// How a battle fought as one of the units plays for the people in it: how long they wait after a loss, how hard they
// hit, how they heal, what their weapons and craft can do, what earns points and what they may take over. The mode's
// script sets it (the Lua object Control) and the battle only reads the finished values, so a frame costs no Lua. Only
// the host of a multiplayer battle runs the script; the other pages get the same rows over the network.

import { db } from '../gamedata.js';
import { CHASE_VALUES, ChaseValues } from './chasevalues.js';
import { cruiseShareOf } from './craftcruise.js';
import { CraftNumbers, ownNumbersOf } from './craftnumbers.js';
import { CraftOrders, keepRearm } from './craftorders.js';
import { putCraft } from './craftplace.js';
import { sourceOf } from './battleevents.js';
import { MOST_COURSE_POINTS, PilotCourses } from './pilotcourse.js';
import { PilotRefuge } from './pilotrefuge.js';
import { contactOf, contactValues } from './watercontact.js';

// Every rule as [what holds when no script sets it, least, most]. Times are seconds, shares are of 1.
export const RULES = {
  Respawn_Delay: [5, 0, 600],
  // land: a share or factor of what the unit's own data gives, and the hits it takes to kill
  Player_Damage: [1.15, 0, 20],
  Headshot_Damage: [1.5, 1, 20],
  Soldier_Hits: [10, 1, 1000],
  Melee_Hits: [3, 1, 1000],
  Vehicle_Hits: [4, 1, 1000],
  Heal_Delay: [5, 0, 600],
  Heal_Rate: [0.05, 0, 1],
  Post_Heal_Rate: [0.12, 0, 1],
  Fire_Time: [3.5, 0.5, 60],
  Cooling: [0.55, 0.05, 10],
  Rockets: [6, 1, 99],
  Rocket_Reload: [3, 0.1, 60],
  Rocket_Refill: [2.5, 0.1, 60],
  Grenades: [2, 0, 99],
  Grenade_Refill: [6, 0.1, 600],
  // the host lets another player's unit move at most four times its speed
  Sprint_Speed: [1.7, 1, 3],
  Aim_Speed: [0.55, 0.1, 1.5],
  Hip_Speed: [0.9, 0.1, 1.5],
  Dodge_Delay: [1.4, 0.4, 60],
  // space
  Fighter_Damage_Taken: [0.45, 0, 20],
  Ship_Damage_Taken: [0.7, 0, 20],
  Dogfight_Damage_Taken: [2, 0, 20],
  // the share of their usual damage computer pilots do to each other's craft
  Computer_Dogfight_Damage: [1, 0, 20],
  // the least a blaster of one craft takes from the bare hull of another, as a share of all its hull; 0: what the shot does
  Least_Hull_Hit: [0, 0, 1],
  Least_Hull_Hit_Bomber: [0, 0, 1],
  // and from its shields while they are up, as a share of all they hold; ion guns do what they do
  Least_Shield_Hit: [0, 0, 1],
  // a craft that flies into something is hurt by its speed, up to all it has at Crash_Speed times its top speed (0: a
  // crash alone rarely destroys it), and is always destroyed from Crash_Fatal times its top speed (0: never)
  Crash_Speed: [0, 0, 10],
  Crash_Fatal: [0, 0, 10],
  // 1: computer pilots who fly into something are hurt by it as people are
  Computer_Crashes: [0, 0, 1],
  // 1: when a computer pilot crashes that nobody hit or followed, the kill goes to the craft it was chasing
  Crash_Credits_Chased: [0, 0, 1],
  // 1: on the scoreboard a squadron is one pilot, who is lost with the craft that leads it; 0: each craft is one
  Squadron_Pilots: [0, 0, 1],
  // 1: what each person does with their own hands is counted for the mode's screens (pilotrecords.js)
  Pilot_Records: [0, 0, 1],
  // a hit this many seconds before the loss of its target is an assist, worth these points (0: half of the kill's)
  Assist_Time: [5, 0, 60],
  Assist_Points: [0, 0, 10000],
  // a point for so much damage to ships and stations; 0: none
  Damage_Per_Point: [0, 0, 100000],
  // 1: missiles and torpedoes of craft can be fired at anything, also at what the game's files keep them from
  Free_Missiles: [0, 0, 1],
  // how fast the bolts of craft fly against the usual; bolts faster than so many units a second (0: any) then fly at the
  // speed below, those of ion guns at the other one (boltspeeds.js)
  Bolt_Pace: [1, 0.1, 10],
  Bolt_Fastest: [0, 0, 100000],
  Bolt_Speed: [330, 60, 10000],
  Ion_Bolt_Speed: [750, 60, 10000],
  Slowed_Bolt_Size: [1, 0.1, 10], // how many times their usual size those are drawn
  // missiles of craft that see only so many degrees to each side of their nose (missilesights.js), with how fast they turn,
  // in degrees a second, and fly; torpedoes only at craft. 0: they home and fly as in the game
  Missile_Cone: [0, 0, 180],
  Missile_Turning: [24, 1, 720],
  Missile_Speed: [0, 0, 5000],
  Torpedo_Cone: [0, 0, 180],
  Torpedo_Turning: [38, 1, 720],
  Torpedo_Speed: [0, 0, 5000],
  // the same for torpedoes of craft at ships, which always follow them
  Torpedo_Ship_Turning: [140, 1, 720],
  Torpedo_Ship_Speed: [0, 0, 5000],
  // 1: a missile locks on only to what its pilot sees past hulls, rocks, the ground and what is built on it (locksight.js)
  Lock_Needs_Sight: [0, 0, 1],
  // 0: ships with laser defence leave the missiles alone that craft fire at ships
  Shoot_Down_Missiles: [1, 0, 1],
  // 0: ships and stations do not mend themselves or each other by what the game gives them; the repair of craft stays
  Ship_Repairs: [1, 0, 1],
  // the most seconds an ion hit stops the engines of a craft or slows it, whatever the game says
  Longest_Engine_Cut: [600, 0, 600],
  // seconds without a hit until the shield of a craft fills again
  Shield_Pause: [0, 0, 600],
  // how fast the missiles of a craft come back while it flies, against the usual; 0: only a ship that rearms brings them
  Missile_Reload: [1, 0, 20],
  // 0: a pilot hears no sound when the own shots hit or destroy something
  Hit_Sounds: [1, 0, 1],
  // help with the aim of people, who can switch it off: how many degrees off the nose the place to aim at may be for the
  // bolts to go there (0: none), up to what distance (0: as far as the gun reaches), and how many degrees off it an enemy
  // craft nobody marked may be to count as well (0: only the marked target does)
  Aim_Help: [2.6, 0, 15],
  Aim_Help_Reach: [0, 0, 20000],
  Aim_Help_Unmarked: [0, 0, 15],
  Boost_Speed: [1.75, 1, 3],
  Boost_Drain: [0.34, 0, 10],
  Boost_Refill: [0.13, 0, 10],
  // the share of that which comes back at full throttle
  Boost_Refill_Throttle: [1, 0, 1],
  // how full an emptied boost has to be to work again, with the key let go (0: it starts at 15 %, the key may be held)
  Boost_Restart: [0, 0, 1],
  // crossing a battle faster than craft fight (craftcruise.js): the cruising speed against the top speed (1: none), the
  // most any craft cruises at in units a second (0: any), and the seconds it takes to get there and back
  Cruise_Speed: [1, 1, 3],
  Cruise_Fastest: [0, 0, 100000],
  Cruise_Build: [4, 0.1, 600],
  Cruise_Drop: [1.6, 0.1, 60],
  // how hard a turn ends it, without and with a boost, as a share of the hardest (1: none does)
  Cruise_Turn: [0.6, 0, 1],
  Cruise_Boost_Turn: [0.75, 0, 1],
  // how far a boost begun in a cruise goes past that speed (the host lets another player's craft fly four times its top speed)
  Cruise_Boost: [1.2, 1, 1.3],
  // seconds to wait for the next after a hit, after a shot of its own and after a turn
  Cruise_Wait_Hit: [5, 0, 600],
  Cruise_Wait_Fire: [3, 0, 600],
  Cruise_Wait_Turn: [1.5, 0, 600],
  Countermeasure_Delay: [16, 0, 600],
  Volley_Delay: [22, 2, 600],
  Leave_Area_Time: [10, 1, 600],
  // how far past the edge of the battle craft can fly (craftlimits.js)
  Past_Edge: [0, 0, 20000],
  // how far above and below the middle of the battle pilots can fly
  Flight_Height: [3200, 500, 20000],
  // seconds without damage after a bought craft arrives, or until it fires
  Arrival_Protection: [0, 0, 60],
  // guns that run hot (gunheat.js): seconds of firing until the quickest guns overheat, and until slow guns, ion guns
  // and those of heroes do (0: as the others); 0 leaves the guns on a charge that refills
  Gun_Heat: [0, 0, 60],
  Gun_Heat_Slow: [0, 0, 60],
  Gun_Heat_Ion: [0, 0, 60],
  Gun_Heat_Hero: [0, 0, 60],
  Gun_Cooling: [1.5, 0.1, 60],
  Gun_Cooling_Delay: [0.35, 0, 10],
  Gun_Overheat: [2, 0, 60],
  // one strong shot of all guns for craft without missiles (alternatefire.js), in seconds of ordinary fire; 0: none
  Linked_Shot: [0, 0, 20],
  Ion_Shot: [0, 0, 20],
  Linked_Shot_Heat: [0.35, 0, 1],
  Shot_Delay: [5, 0.5, 600],
  Shot_Charge: [1.2, 0, 10],
  Shot_Least_Charge: [0.35, 0, 1],
  // switches: turrets and rear guns that aim and fire by themselves, ion guns at the rate and damage of their hardpoint,
  // and picking between the kinds of guns and launchers of a craft (fighterguns.js); all from the next craft on
  Self_Aimed_Guns: [0, 0, 1],
  Ion_Fire_Rate: [0, 0, 1],
  Weapon_Choice: [0, 0, 1],
  // switches: orders and formations for wingmen (wingorders.js), power to split, countermeasures, and riding along in a
  // craft that arrives from hyperspace (flightscene.js)
  Wing_Orders: [0, 0, 1],
  Power_Split: [1, 0, 1],
  Countermeasures: [1, 0, 1],
  Ride_Arrival: [0, 0, 1],
  // how much long hard turns shake the view
  Turn_Strain: [0, 0, 3],
  // seconds between the end of the battle and the screen with its result
  Ending_Time: [2.6, 0, 20],
  // the hangar of a station: seconds between launches and before the first, and the pads left for people
  Launch_Delay: [15, 1, 600],
  First_Launch: [3, 0, 600],
  Pads_Kept: [2, 0, 20],
  // inside a boarded ship: the hits a console and a guard take, and what a boarder with 100 health loses by each hit
  Console_Hits: [8, 1, 1000],
  Detonator_Console_Hits: [5, 0, 1000],
  Guard_Hits: [3, 1, 100],
  Guard_Damage: [12, 0, 100],
  Guard_Fire_Delay: [1.35, 0.1, 60],
  Boarder_Damage: [25, 0, 100],
  Detonator_Damage: [65, 0, 100],
  Detonators: [2, 0, 20]
};
export const POINTS = {
  Soldier: 100, Vehicle: 250, Capture: 200,
  Fighter: 100, Bomber: 120, Transport: 150, Corvette: 300, Frigate: 600, Capital: 1200, Super: 3000, Structure: 800, Hardpoint: 0,
  Hero: 0 // 0: as others of its size
};
// What a person can take over: units picked on the map, the driver's seat and the guns of a vehicle or ship, a building
// to fire from, and craft and warships in space. Ship_Hangar is landing inside a ship and Boarding going further in.
export const SEATS = ['Take_Over', 'Vehicle', 'Gunner', 'Building', 'Fighter', 'Warship', 'Ship_Hangar', 'Boarding'];
export const MOST_POINTS = 10000;
// What a ship that repairs does (repairships.js), as [when the script leaves it out, least, most]: how near its hull a
// craft has to be, how long without a hit, and the shares of hull and shield and the missiles it gets back each second
// (Missile: those that are no torpedoes or bombs; below 0 as many as Weapon).
export const REPAIRS = { Range: [300, 0, 20000], Delay: [5, 0, 600], Hull: [0.1, 0, 10], Shield: [0.1, 0, 10], Weapon: [0, 0, 100], Missile: [-1, -1, 100] };
const MOST_REPAIR_SHIPS = 64;
const MOST_PILOT_NAMES = 64;
const MOST_SECTORS = 100;
const SECTOR_REACH = 2200;
const DEGREE = Math.PI / 180;

const DEFAULTS = Object.fromEntries(Object.entries(RULES).map(([name, [value]]) => [name, value]));

export const nameIn = (names, name, what) => {
  const found = names.find(known => known.toLowerCase() === String(name).toLowerCase());
  if (!found) throw new Error(`${name} is no ${what} (${names.join(', ')})`);
  return found;
};
const within = (value, least, most) => Math.min(most, Math.max(least, value));
const numberFor = (name, value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} needs a number`);
  return value;
};

const repairsFrom = values => Object.fromEntries(Object.entries(REPAIRS).map(([name, [standard, least, most]]) => [name, Number.isFinite(values?.[name]) ? within(values[name], least, most) : standard]));

export class ControlRules {
  constructor() {
    this.values = DEFAULTS;
    this.points = POINTS;
    this.closed = new Set();
    // the ships that repair craft near them, by their number in the battle
    this.repairs = new Map();
    // the level the craft of a player fly at, by the player's number (combatpilots.js); only where the battle runs
    this.pilots = new Map();
    // the same for single craft and squadrons a script chose: { level, passive, around, radius, speed, keeps }; keeps: they
    // use no ability by themselves
    this.flyers = new WeakMap();
    // the parts of the battle the pairs of a player's pilots keep to: { places, reach } (pilotsectors.js)
    this.sectors = new Map();
    // seconds until the next craft for the people of one player's side, by player; others follow Respawn_Delay
    this.waits = new Map();
    // hull, speed, guns and more of types of craft, instead of their game's
    this.craft = new CraftNumbers();
    // the view from behind a craft, instead of the usual one
    this.chase = new ChaseValues();
    // what single craft may and may not do
    this.orders = new CraftOrders(() => this.version++);
    // where computer pilots hide, and what they keep out of; only where the battle runs
    this.refuge = new PilotRefuge();
    // the courses they fly; the same
    this.courses = new PilotCourses();
    // craft that are nobody on the scoreboard
    this.unlisted = new WeakSet();
    // what the computer pilots of a player are called on the scoreboard (scoretally.js); only where the battle runs
    this.pilotNames = new Map();
    // grows with every change, for the host's page that sends it on
    this.version = 0;
  }

  get(name) {
    return this.values[nameIn(Object.keys(RULES), name, 'rule')];
  }

  set(name, value) {
    const known = nameIn(Object.keys(RULES), name, 'rule'),
      [, least, most] = RULES[known],
      kept = within(numberFor(known, value), least, most);
    if (this.values[known] === kept) return;
    this.values = { ...this.values, [known]: kept };
    this.version++;
  }

  setPoints(kind, points) {
    const known = nameIn(Object.keys(POINTS), kind, 'kind that gives points'),
      kept = Math.round(within(numberFor(known, points), 0, MOST_POINTS));
    if (this.points[known] === kept) return;
    this.points = { ...this.points, [known]: kept };
    this.version++;
  }

  // The points of a craft or warship by the size class of the battle.
  pointsOfClass(sizeClass) {
    const name = String(sizeClass || '');
    return this.points[name.charAt(0) + name.slice(1).toLowerCase()] ?? this.points.Fighter;
  }

  // The points for destroying a unit; a mode can give one number for every hero.
  pointsFor(unit) {
    return unit.worth || (this.points.Hero && unit.type?.bool('Is_Named_Hero') && this.points.Hero) || this.pointsOfClass(unit.sizeClass);
  }

  // What an assist is worth when the kill brings these points.
  assistPoints(points) {
    return this.values.Assist_Points || points >> 1;
  }

  // values: null when the ship no longer repairs
  setRepairs(id, values) {
    const repairs = new Map(this.repairs);
    if (values) repairs.set(id, repairsFrom(values));
    else repairs.delete(id);
    if (repairs.size > MOST_REPAIR_SHIPS) throw new Error(`No more than ${MOST_REPAIR_SHIPS} ships can repair`);
    this.repairs = repairs;
    this.version++;
  }

  setPilots(player, level) {
    this.pilots.set(player, String(level).toUpperCase());
  }

  // values: null to fly as the others of its side again
  setPilot(craft, values) {
    if (values) this.flyers.set(craft, values);
    else this.flyers.delete(craft);
  }

  setRespawnDelay(player, seconds) {
    if (seconds === null) this.waits.delete(player);
    else this.waits.set(player, Math.min(RULES.Respawn_Delay[2], Math.max(0, seconds)));
    this.version++;
  }

  respawnDelayOf(player) {
    return this.waits.get(player) ?? this.values.Respawn_Delay;
  }

  setCraft(type, values) {
    this.craft.set(type, values);
    this.version++;
  }

  setChaseCamera(type, values) {
    this.chase.set(type, values);
    this.version++;
  }

  setPilotNames(player, names) {
    this.pilotNames.set(player, names.slice(0, MOST_PILOT_NAMES).map(name => String(name).slice(0, 40)));
  }

  setSectors(player, places, reach) {
    if (places.length) this.sectors.set(player, { places: places.slice(0, MOST_SECTORS), reach: within(reach, 200, 20000) });
    else this.sectors.delete(player);
  }

  allows(seat) {
    return !this.closed.has(seat);
  }

  allow(seat, on) {
    const known = nameIn(SEATS, seat, 'thing to take over');
    if (this.allows(known) === on) return;
    const closed = new Set(this.closed);
    if (on) closed.delete(known);
    else closed.add(known);
    this.closed = closed;
    this.version++;
  }

  // Whether a person may fly this squadron, warship, gunner seat or the next craft of a hangar.
  allowsCraft(craft) {
    if (craft.isSeat) return this.allows('Gunner');
    if (craft.isOffer) return true;
    return this.allows(craft.isHangar || craft.isSquad || craft.isFighter ? 'Fighter' : 'Warship');
  }

  // Whether a person may take this land unit over from the map.
  allowsUnit(unit) {
    return this.allows('Take_Over') && (!unit.squad?.crew || this.allows('Vehicle'));
  }

  netRows() {
    return {
      V: this.values,
      P: this.points,
      X: [...this.closed],
      R: [...this.repairs],
      N: this.craft.netRows(),
      C: this.chase.netRows(),
      W: [...this.waits],
      O: this.orders.netRows()
    };
  }

  takeNet(rows) {
    if (!rows || typeof rows !== 'object') return;
    const numbers = (known, from, limitsOf) =>
      Object.fromEntries(Object.entries(known).map(([name, value]) => [name, Number.isFinite(from?.[name]) ? within(from[name], ...limitsOf(name)) : value]));
    this.values = numbers(DEFAULTS, rows.V, name => RULES[name].slice(1));
    this.points = numbers(POINTS, rows.P, () => [0, MOST_POINTS]);
    this.closed = new Set(Array.isArray(rows.X) ? rows.X.filter(seat => SEATS.includes(seat)) : []);
    this.repairs = new Map((Array.isArray(rows.R) ? rows.R : []).filter(row => Array.isArray(row) && Number.isInteger(row[0])).slice(0, MOST_REPAIR_SHIPS).map(([id, values]) => [id, repairsFrom(values)]));
    this.craft.takeNet(rows.N);
    this.chase.takeNet(rows.C);
    this.orders.takeNet(rows.O);
    this.waits = new Map((Array.isArray(rows.W) ? rows.W : []).filter(row => Array.isArray(row) && Number.isInteger(row[0]) && Number.isFinite(row[1])).slice(0, 16));
    this.version++;
  }
}

export const NO_CONTROL = new ControlRules();

export const controlRulesOf = world => world?.controlRules || NO_CONTROL;

// Whether a mode gave people another help with the aim than the usual one.
export const changesAimHelp = values => ['Aim_Help', 'Aim_Help_Reach', 'Aim_Help_Unmarked'].some(name => values[name] !== DEFAULTS[name]);

// The units people play right now, as [unit or squadron, its owner's player index]; on land the vehicle they drive.
function played({ land, game }) {
  if (land) {
    const { shooter } = game,
      people = [...(shooter?.body ? [[shooter.body, shooter.rideQ]] : []), ...[...(shooter?.remotes?.values() || [])].map(unit => [unit, unit.remote?.ride])];
    return people.filter(([unit]) => !unit.dead).map(([unit, ride]) => [ride || unit.squad || unit, unit.side]);
  }
  const { spaceShooter } = game,
    craft = [spaceShooter?.ent, ...[...(spaceShooter?.net?.remote?.values() || [])].map(pilot => pilot.ent)];
  return craft.filter(entity => entity && !entity.dead).map(entity => [entity, entity.player.id]);
}

function craftOf({ land }, value, call) {
  const entity = land ? null : value?.__entity;
  if (!Number.isInteger(entity?.id)) throw new Error(`${call} needs a craft, squadron or ship of a battle in space`);
  return entity;
}

// One craft, squadron or ship, or a list of them.
function unitsOf(scripts, value, call) {
  const list = value && typeof value === 'object' && !value.__entity ? Object.values(value) : [value];
  return list.map(unit => craftOf(scripts, unit, call));
}

// Whom a call for computer pilots is about: "All", the player of a side, or craft and squadrons.
const pilotsOf = (scripts, value, call) =>
  value === 'All' ? value : value?.__player ? { player: value.__player } : new Set(unitsOf(scripts, value, call));

const secondsFrom = ({ world }, name, seconds) =>
  seconds === undefined || seconds === null ? Infinity : world.time + Math.max(0, numberFor(name, seconds));

function courseFrom(scripts, points, { Laps = 1, Radius = 150, Speed = 1, Fight = false }) {
  const list = Object.values(points),
    speedOf = value => within(numberFor('Speed', value), 0.2, 1.5),
    roomOf = value => within(numberFor('Radius', value), 10, 5000);
  if (list.length < 2 || list.length > MOST_COURSE_POINTS) throw new Error(`Control.Set_Course needs 2 to ${MOST_COURSE_POINTS} points`);
  return {
    laps: Math.max(0, Math.round(numberFor('Laps', Laps))),
    speed: speedOf(Speed),
    fights: Fight === true,
    told: new WeakSet(),
    points: list.map(point => {
      const place = scripts.at(point?.Position ?? point);
      if (!place) throw new Error('Control.Set_Course needs positions');
      return { x: place.x, y: place.y, z: place.z || 0, room: roomOf(point.Radius ?? Radius), speed: speedOf(point.Speed ?? 1) };
    })
  };
}

const leadIdOf = entity => (entity.isSquad ? entity.fighters[0]?.id : entity.id);

const NO_TALLY = { pilotsOf: () => [], spend: () => false, totalOf: () => ({ points: 0, kills: 0, deaths: 0 }) };

function playerId(player) {
  if (!player?.__player) throw new Error('This needs a player of the battle');
  return player.__player.id;
}

function tallyOf({ game }, player) {
  playerId(player);
  return game.spaceShooter?.scoreScreen?.tally || NO_TALLY;
}

function craftTypeOf(scripts, type, call) {
  const known = type?.__type || db.type(String(type ?? ''));
  if (!known) throw new Error(`${call}: there is no type ${type}`);
  return known;
}

// The host of a multiplayer battle begins alone; the others come in as their pages are ready.
function loadingPlayers({ setup, spaceShooter }) {
  if (setup?.shooterNet?.role !== 'host') return 0;
  const { peers, gone } = spaceShooter?.net || {},
    awaited = new Set((setup.players || []).flatMap(player => [...(player.human ? [player.peer] : []), ...(player.peers || [])]).filter(peer => peer));
  return [...awaited].filter(peer => !peers?.has(peer) && !gone?.has(peer)).length;
}

// The Lua object Control, for a mode with <Direct_Control>.
export function controlObject(scripts) {
  const rules = () => {
    const found = (scripts.land ? scripts.world.w : scripts.world).controlRules;
    if (!found) throw new Error('Control needs a battle with Direct_Control');
    return found;
  };
  return {
    __wrap: true,
    __name: 'Control',
    Get_Rule: name => rules().get(name),
    Set_Rule: (name, value) => rules().set(name, value),
    // what a kill of this kind earns, or Capture for a command post
    Get_Points: kind => rules().points[nameIn(Object.keys(POINTS), kind, 'kind that gives points')],
    Set_Points: (kind, points) => rules().setPoints(kind, points),
    // whether people may take over such a seat or unit
    Allow: (seat, on) => rules().allow(seat, on !== false),
    // a ship that repairs and rearms the pilots near it: { Range, Delay, Hull, Shield, Weapon, Missile }, or false to stop
    Set_Repairs: (ship, values) => {
      const number = ship?.__entity?.id;
      if (!Number.isInteger(number)) throw new Error('Control.Set_Repairs needs a ship of this battle');
      rules().setRepairs(number, values === false ? null : values && typeof values === 'object' ? values : {});
    },
    // how well the computer pilots of a player fly: a level of the mode's <Computer_Pilots>
    Set_Pilots: (player, level) => {
      if (!player?.__player) throw new Error('Control.Set_Pilots needs a player of this battle');
      rules().setPilots(player.__player.id, level);
    },
    // parts of the battle for the pairs of a player's pilots, as a list of { X, Y, Z }, and how far from theirs they fight
    Set_Sectors: (player, places, reach) => {
      if (!player?.__player) throw new Error('Control.Set_Sectors needs a player of this battle');
      const list = Object.values(places || {}).map(({ X, Y, Z }) => ({ x: numberFor('X', X), y: numberFor('Y', Y), z: Number.isFinite(Z) ? Z : 0 }));
      rules().setSectors(player.__player.id, list, Number.isFinite(reach) ? reach : SECTOR_REACH);
    },
    // the hull, speed, guns and more of a type of craft or squadron: { Hull, Shield, Speed, ... }, or false for its game's
    Set_Craft: (type, values) => rules().setCraft(craftTypeOf(scripts, type, 'Control.Set_Craft').name, values && typeof values === 'object' ? values : null),
    Get_Craft: type => {
      const known = craftTypeOf(scripts, type, 'Control.Get_Craft');
      return { ...ownNumbersOf(known), ...rules().craft.ofType(known) };
    },
    // the view from behind a craft people fly (chasecamera.js), for all or for one type; false for the usual one
    Set_Chase_Camera: (values, type) => {
      const given = values && typeof values === 'object' ? values : {};
      for (const name of Object.keys(given)) numberFor(name, given[nameIn(Object.keys(CHASE_VALUES), name, 'value of the camera')]);
      rules().setChaseCamera(type === undefined || type === null ? '' : craftTypeOf(scripts, type, 'Control.Set_Chase_Camera').name, given);
    },
    // what stands still until it is let go, whoever flies it
    Hold: (units, on) => {
      for (const entity of unitsOf(scripts, units, 'Control.Hold')) rules().orders.hold(entity, on !== false);
    },
    Is_Held: unit => rules().orders.holds(leadIdOf(craftOf(scripts, unit, 'Control.Is_Held'))),
    // which weapons they may use, whoever flies them: { Guns, Missiles, Lock, Strong_Shot, Countermeasures, Abilities }
    Set_Weapons: (units, values) => {
      for (const entity of unitsOf(scripts, units, 'Control.Set_Weapons'))
        rules().orders.setWeapons(entity, values && typeof values === 'object' ? values : {});
    },
    Get_Weapons: unit => rules().orders.weaponsOf(leadIdOf(craftOf(scripts, unit, 'Control.Get_Weapons'))),
    // how fast they fly for a while: { Speed, Turning, Seconds, Cruise }, false for as usual; Cruise: false for none;
    // Boost: what the person who flies one gets of the boost, or loses below 0
    Set_Pace: (units, values) => {
      const given = values && typeof values === 'object' ? values : {};
      for (const name of ['Speed', 'Turning', 'Seconds', 'Boost']) if (given[name] !== undefined) numberFor(name, given[name]);
      const { Boost, ...pace } = given;
      for (const entity of unitsOf(scripts, units, 'Control.Set_Pace')) {
        if (values === false || Object.keys(pace).length) rules().orders.setPace(scripts.world, entity, values === false ? null : pace);
        if (Boost) for (const { pilot } of entity.isSquad ? entity.fighters : [entity]) pilot?.addBoost?.(Boost);
      }
    },
    // what water does to them over land: the name of a kind or a table of a <Water_Contact>, or false for what the map says
    Set_Water_Contact: (units, values) => {
      const given = typeof values === 'string' ? { Does: values } : values && typeof values === 'object' ? values : null;
      for (const entity of unitsOf(scripts, units, 'Control.Set_Water_Contact')) rules().orders.setWater(entity, given);
    },
    Get_Water_Contact: unit => {
      const entity = craftOf(scripts, unit, 'Control.Get_Water_Contact'),
        craft = entity.isSquad ? entity.fighters[0] : entity,
        contact = craft && contactOf(scripts.world, craft);
      return contact ? contactValues(contact) : undefined;
    },
    // the same table, with the seconds left, or nil when it flies as usual
    Get_Pace: unit => rules().orders.paceOf(leadIdOf(craftOf(scripts, unit, 'Control.Get_Pace')), scripts.world.time),
    // how far a craft, or the first of a squadron, is into a cruise, 0 to 1
    Get_Cruise: unit => {
      const entity = craftOf(scripts, unit, 'Control.Get_Cruise');
      return cruiseShareOf(entity.isSquad ? entity.fighters[0] : entity, scripts.world.time);
    },
    // puts a craft, squadron or ship somewhere else at once; facing and pitch in degrees, options: { Safe }
    Put: (craft, where, facing, pitch, speed, options) => {
      const entity = craftOf(scripts, craft, 'Control.Put'),
        place = scripts.at(where),
        given = (name, value) => (value === undefined || value === null ? undefined : numberFor(name, value)),
        degrees = (name, value) => given(name, value) * DEGREE;
      if (!place) throw new Error('Control.Put needs a position');
      const heading = given('Facing', facing) === undefined ? undefined : degrees('Facing', facing),
        isThere = putCraft(scripts.world, entity, {
          x: place.x,
          y: place.y,
          z: place.z || 0,
          heading,
          pitch: given('Pitch', pitch) === undefined ? 0 : degrees('Pitch', pitch),
          speed: given('Speed', speed)
        });
      if (isThere && options?.Safe > 0) rules().orders.shelter(entity, scripts.world.time + options.Safe);
      return isThere;
    },
    // gives a person so many missiles, or takes them with a number below 0
    Rearm: (units, number) => {
      const amount = number === undefined ? 99 : numberFor('Control.Rearm', number);
      for (const unit of unitsOf(scripts, units, 'Control.Rearm').flatMap(entity => (entity.isSquad ? entity.fighters : [entity]))) {
        if (unit.pilot?.rearm) unit.pilot.rearm(amount);
        else keepRearm(unit, amount);
      }
    },
    // puts a person into a craft of their side, whatever they do now; person: the number On_Flight_Key gives
    Seat: (person, craft) => {
      const entity = craftOf(scripts, craft, 'Control.Seat'),
        { seating } = scripts.game.spaceShooter || {};
      return !!seating?.ask(numberFor('Control.Seat', person), entity.squad || entity);
    },
    // what a person has done with their own hands so far, with the rule Pilot_Records (pilotrecords.js)
    Get_Record: person =>
      rules().get('Pilot_Records') ? scripts.game.spaceShooter?.records?.rowOf(numberFor('Control.Get_Record', person)) : undefined,
    // everyone in the battle, whether they fly or not: a list of { Person, Name, Player, Craft }
    Get_People: () =>
      (scripts.game.spaceShooter?.seating?.people() || []).map(({ person, name, player, craft }) => ({
        Person: person,
        Name: name,
        Player: scripts.player(player),
        Craft: craft ? scripts.wrap(craft.squad || craft) : undefined
      })),
    // the computer pilots of a player on the scoreboard: as many as there are names
    Set_Pilot_Names: (player, names) => {
      if (!player?.__player) throw new Error('Control.Set_Pilot_Names needs a player of this battle');
      rules().setPilotNames(player.__player.id, Object.values(names || {}));
    },
    // those pilots, with the points each has earned and not spent: a list of { Name, Points, Crafts }
    Get_Pilots: player => tallyOf(scripts, player).pilotsOf(player.__player.team).map(({ name, points, crafts }) => ({ Name: name, Points: points, Crafts: crafts })),
    // takes points from one of them by the number in that list; whether it had so many
    Spend_Points: (player, number, points) => tallyOf(scripts, player).spend(player.__player.team, numberFor('Control.Spend_Points', number) - 1, Math.max(0, numberFor('Control.Spend_Points', points))),
    // what everybody on a side has done so far: { Points, Kills, Deaths }
    Get_Score: player => {
      const { points, kills, deaths } = tallyOf(scripts, player).totalOf(player.__player.team);
      return { Points: points, Kills: kills, Deaths: deaths };
    },
    // how long the people of one player wait for their next craft; nil: as Respawn_Delay says
    Set_Respawn_Delay: (player, seconds) => rules().setRespawnDelay(playerId(player), seconds === undefined || seconds === null ? null : numberFor('Control.Set_Respawn_Delay', seconds)),
    // the same for one squadron: { Level, Is_Passive, Around, Radius, Speed, Keeps_Abilities }, or false for the level of its side again
    Set_Pilot: (squadron, values) => {
      const craft = squadron?.__entity;
      if (!craft?.isSquad && !craft?.isFighter) throw new Error('Control.Set_Pilot needs a squadron of this battle');
      const { Level, Is_Passive, Around, Radius, Speed, Keeps_Abilities, Stay_Within } = values && typeof values === 'object' ? values : {},
        level = Level === undefined ? rules().pilots.get(craft.player.id) : String(Level).toUpperCase();
      rules().setPilot(
        craft,
        values === false
          ? null
          : {
              level,
              passive: Is_Passive === true,
              around: Around?.__entity || (Around ? scripts.at(Around) : { x: craft.x, y: craft.y, z: 0 }),
              radius: within(Number.isFinite(Radius) ? Radius : 500, 100, 5000),
              speed: within(Number.isFinite(Speed) ? Speed : 1, 0.2, 2),
              keeps: Keeps_Abilities === true,
              stay: Stay_Within > 0 ? within(Stay_Within, 200, 20000) : 0
            }
      );
    },
    // computer pilots get behind something, seen from a unit, a position, "Sun" or { Facing, Height }; false: out again
    Take_Cover: (pilots, from, seconds) => {
      const { refuge } = rules();
      if (pilots === false) return refuge.endCover();
      refuge.takeCover(
        pilotsOf(scripts, pilots, 'Control.Take_Cover'),
        sourceOf(scripts, from, 'Control.Take_Cover'),
        secondsFrom(scripts, 'Seconds', seconds)
      );
    },
    // a region they keep out of, round a position or a unit it goes along with; without a place it is open again
    Avoid: (name, where, radius, options) => {
      const { refuge } = rules(),
        { Pilots = 'All', Seconds } = options || {};
      if (where === undefined || where === null || where === false) return refuge.avoid(String(name), null);
      const place = scripts.of(where) || scripts.at(where);
      if (!place) throw new Error('Control.Avoid needs a unit or a position');
      refuge.avoid(String(name), {
        who: pilotsOf(scripts, Pilots, 'Control.Avoid'),
        where: place,
        radius: within(numberFor('Radius', radius), 50, 100000),
        until: secondsFrom(scripts, 'Seconds', Seconds)
      });
    },
    // computer pilots fly past these points in turn; points: positions, or { Position, Radius, Speed }; false: they are free again
    Set_Course: (pilots, points, options) => {
      const craft = unitsOf(scripts, pilots, 'Control.Set_Course').flatMap(entity => (entity.isSquad ? entity.fighters : [entity])),
        { courses } = rules();
      if (!craft.every(({ isFighter }) => isFighter)) throw new Error('Control.Set_Course is for fighters and bombers');
      if (points === false || points === undefined || points === null) return courses.set(craft, null);
      courses.set(craft, courseFrom(scripts, points, options || {}));
    },
    // { Point, Lap, Distance }: the point a craft comes to next, or nil without a course
    Get_Course: unit => {
      const entity = craftOf(scripts, unit, 'Control.Get_Course');
      return rules().courses.stateOf(entity.isSquad ? entity.fighters[0] : entity);
    },
    // how many of the people in the game are not in the battle yet, because their pages are still loading
    Get_Loading_Players: () => loadingPlayers(scripts.game),
    // the units people play now, of one player or of all
    Get_Units: player =>
      played(scripts)
        .filter(([, owner]) => !player?.__player || player.__player.id === owner)
        .map(([entity]) => scripts.wrap(entity)),
    __missing: scripts.absent('Control')
  };
}
