// Fleets that join a space battle of a conquest while it is fought, for mods that ask for it (<Late_Fleets> in
// <Battle_Rules>). A fleet of either side that is already on its way to the planet comes in later the further out it is.
// Fleets too far away, or later than the battle lasts, travel on and arrive on the map as usual. Without the rule, and in
// multiplayer, only computer fleets on their last jump come in with the first one to arrive (pullIn in fleets.js).
//
//   the map      lateFleets        goes into the battle's setup: [{ side, at, units }], `at` in seconds of battle
//   the battle   placeLateFleets   where each comes in
//                stepLateFleets    they come in; what the population limit has no room for waits in the reserve
//   the map      takeLateFleets    those that came are in orbit now
//                joinNearby        an auto-resolved battle has no clock, so it takes only fleets about to arrive
//
// The rules follow Admiral's Directive by hostileninja.
import { db } from '../gamedata.js';
import { LOGIC_FPS, arrivalSlot, baseSpeed, blocks, legFactor, legFrames } from './fleets.js';
import { battleGid } from './battleunits.js';
import { isTacticalSuperweapon } from './tacticalsuperweapon.js';
import { startWith } from './shiprecords.js';
import { takeUnitName } from './unitnames.js';

// How far behind its side's own place a fleet comes in, and the room between its ships.
const BEHIND = 900,
  SPACING = 420,
  ABREAST = 4;

const same = (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase();
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

// The rule as it counts on this map, or null: in multiplayer and where the battles are Battlefront battles it does not.
export function lateFleetRules(game) {
  const modes = game.galaxy?.battleModes,
    battlefront = (modes?.space || modes?.orbital) && !modes.rts;
  return game.net || game.mpBattles || battlefront ? null : game.shipRules?.lateFleets || null;
}

// Seconds of travel until a fleet reaches the planet, or Infinity when it goes elsewhere or is stopped on the way.
export function secondsTo(galaxy, fleet, p) {
  const { leg } = fleet;
  if (!leg || fleet.dest !== p || !(leg.speed > 0)) return Infinity;
  let frames = Math.max(0, legFrames(leg) - (leg.t ?? distance(leg.from, fleet.pos) / leg.speed)),
    at = leg.b;
  for (const next of (fleet.path || []).slice(1)) {
    const here = galaxy.planets[at],
      there = galaxy.planets[next],
      speed = baseSpeed(fleet) * legFactor(galaxy, at, next, fleet.owner);
    if (!(speed > 0) || blocks(galaxy, at, fleet.owner, fleet)) return Infinity;
    frames += Math.max(0, distance(here.pos, there.pos) - (here.radius || 0) - (there.radius || 0)) / speed;
    at = next;
  }
  return at === p ? frames / LOGIC_FPS : Infinity;
}

// The fleets of these sides that reach the planet within `seconds`, soonest first. A raid passes the battle by, and a
// superweapon only comes at the start of one.
function onTheirWay(galaxy, p, sides, seconds) {
  return galaxy.fleets
    .map((fleet, index) => ({ fleet, index, eta: secondsTo(galaxy, fleet, p) }))
    .filter(({ fleet, eta }) => eta <= seconds && fleet.units.length && fleet.raid === undefined && sides.some(side => same(side, fleet.owner)) && !fleet.units.some(unit => isTacticalSuperweapon(unit.type)))
    .sort((a, b) => a.eta - b.eta || a.index - b.index);
}

// The late fleets of a battle's setup. `unitsOf(fleet, index)` gives a fleet's units as the setup has them.
export function lateFleets(game, battle, unitsOf) {
  const rules = lateFleetRules(game);
  if (!rules || battle.linked) return {};
  const late = onTheirWay(game.galaxy, battle.p, [battle.attacker, battle.defender], rules.window)
    .map(({ fleet, index, eta }) => ({
      side: same(fleet.owner, battle.attacker) ? 'attacker' : 'defender',
      at: Math.max(1, Math.round(eta * rules.battleSeconds)),
      units: unitsOf(fleet, index)
    }))
    .filter(({ units }) => units.length);
  return late.length ? { lateFleets: late } : {};
}

// ---- the battle ----

// Each comes in behind where its side began, one beside the other.
export function placeLateFleets(campaign, anchors) {
  const placed = { attacker: 0, defender: 0 };
  for (const fleet of campaign.lateFleets || []) {
    const from = anchors[campaign[fleet.side].team],
      facing = Math.atan2(from.toward.y - from.y, from.toward.x - from.x),
      nth = placed[fleet.side]++,
      across = (nth % 2 ? 1 : -1) * Math.ceil(nth / 2) * SPACING * 3;
    fleet.entry = {
      x: from.x - Math.cos(facing) * BEHIND - Math.sin(facing) * across,
      y: from.y - Math.sin(facing) * BEHIND + Math.cos(facing) * across,
      facing
    };
  }
}

const between = (value, low, high) => (Number.isFinite(low) && Number.isFinite(high) ? Math.max(low, Math.min(high, value)) : value);

// The place of a fleet's nth ship: rows of four, one behind the other.
function berth(world, { x, y, facing }, nth) {
  const back = Math.floor(nth / ABREAST) * SPACING,
    across = ((nth % ABREAST) - (ABREAST - 1) / 2) * SPACING;
  return {
    x: between(x - Math.cos(facing) * back - Math.sin(facing) * across, world.min?.x, world.max?.x),
    y: between(y - Math.sin(facing) * back + Math.cos(facing) * across, world.min?.y, world.max?.y)
  };
}

function waitInReserve(world, book, player, unit, team) {
  player.reinforcements.push(unit.type);
  if (unit.companyType) world.carryOnArrival?.(player, unit.type, unit.companyType);
  if (!player.human) (player.aiPool ||= []).push({ type: unit.type, owner: null });
  const record = { ...unit, team };
  book.waiting.push(record);
  // those that have come stay last (shiprecords.js)
  book.waiting.sort((a, b) => (a.arrived || 0) - (b.arrived || 0));
  return record;
}

function comeIn(game, fleet, index, player) {
  const { world, campaignBook: book } = game,
    side = game.setup.campaign[fleet.side],
    named = [],
    reserve = [];
  let placed = 0;
  fleet.arrived = world.time;
  for (const record of fleet.units) {
    const type = db.type(record.type),
      companyType = record.company && db.type(record.company);
    if (!type) {
      book.absent.push(record.gid);
      continue;
    }
    const unit = { ...record, type, ...(companyType ? { companyType } : {}) };
    side.units.push(unit);
    if (!world.reinforcementFits(player, type)) {
      reserve.push(waitInReserve(world, book, player, unit, side.team));
      continue;
    }
    const { x, y } = berth(world, fleet.entry, placed++),
      ship = world.spawn(type, player, x, y, fleet.entry.facing, { hyperspace: true });
    if (!ship) {
      book.absent.push(record.gid);
      continue;
    }
    book.entity.set(record.gid, ship);
    takeUnitName(ship, unit.unitName);
    startWith(world, ship, unit);
    if (companyType) world.carryBonuses?.(companyType, player, ship);
    if (ship.unitName) named.push([ship, ship.unitName]);
  }
  const sound = placed ? player.faction?.str('Reinforcements_Enroute_SFXEvent') : '';
  if (sound) world.audio?.playFor?.(player, sound);
  game.lateFleetCame?.(index, fleet.arrived, named, reserve);
}

// One step of a battle. Nothing comes once the battle is being decided, and no fleet joins a side that is leaving.
export function stepLateFleets(game) {
  const { world, campaignBook, setup } = game,
    late = setup.campaign?.lateFleets;
  if (!late || !campaignBook || game.over || game.tacticalVictory?.winner || game.retreat?.flight) return;
  late.forEach((fleet, index) => {
    if (fleet.arrived !== undefined || world.time < fleet.at) return;
    const { players } = world.teams[setup.campaign[fleet.side].team],
      player = players.find(one => one.human) || players[0];
    if (game.retreat?.active?.player !== player) comeIn(game, fleet, index, player);
  });
}

// The units of the fleets that came, for the battle's result.
export function cameLate(campaign) {
  const came = (campaign.lateFleets || []).filter(fleet => fleet.arrived !== undefined).flatMap(fleet => fleet.units.map(unit => unit.gid));
  return came.length ? { cameLate: came } : {};
}

// ---- back on the map ----

function intoOrbit(game, fleet, p) {
  const { galaxy, story } = game;
  fleet.slot = fleet.destinationSlot ?? arrivalSlot(galaxy, fleet, p);
  delete fleet.destinationSlot;
  fleet.leg = null;
  fleet.path = [];
  fleet.planet = p;
  story?.fleetEntered?.(fleet, galaxy.planets[p]);
}

// The fleets that came are in orbit when the battle's losses are counted. `gids` finds the units by id (battleunits.js).
export function takeLateFleets(game, result, gids) {
  if (!result.cameLate?.length || result.mode === 'land') return;
  const came = new Set(result.cameLate);
  game.galaxy.fleets.forEach((fleet, at) => {
    if (fleet.leg && fleet.dest === result.planet && fleet.units.some((unit, nth) => came.has(battleGid(gids, unit, at + ':' + nth)))) intoOrbit(game, fleet, result.planet);
  });
}

export function joinNearby(game, p, sides) {
  const rules = lateFleetRules(game);
  if (rules) for (const { fleet } of onTheirWay(game.galaxy, p, sides, rules.autoResolve)) intoOrbit(game, fleet, p);
}
