// What a ship of a conquest remembers between battles, for mods that ask for it (<Lasting_Damage> and <Ship_Ranks> in
// <Battle_Rules>). A ship in a galaxy fleet may carry `kept`: its hull and each hardpoint as a share of full health, and its
// experience. A ship without damage or experience has none, so other fleets and saves stay as they are.
//
//   battle start    startWith         the ship on the field gets its damage and rank
//   in the battle   noteHit, credit   experience for destroyed enemies, shared by the damage each ship did
//   battle end      keptShips         goes into the battle's result
//   on the map      takeKept          the result reaches the fleets; keepAfterAutoBattle for battles nobody fought
//
// Repairs, names and what a computer player does with a damaged fleet are up to the mod's galaxy script (galaxyscripts.js).
//
// The rules follow Admiral's Directive by hostileninja.
import { battleGid } from './battleunits.js';

const UNHARMED = 0.999;
const WEAKEST_SURVIVOR = 0.05;
const MOST_HARDPOINTS = 512;
const thousandths = value => Math.round(value * 1000) / 1000;
const share = value => Math.max(0, Math.min(1, value));
const silent = new Proxy(function () {}, { get: () => silent, apply: () => undefined });

// Single ships only: no squadrons, no companies of troops.
export const isShip = record => !!record?.type && !record.carries && !record.type.list('Squadron_Units').length;
const isShipOnField = unit => !!unit && !unit.isSquad && !unit.fighters && !unit.isFighter && !unit.isStation && !!unit.hardpoints;

export const usesRecords = rules => !!(rules?.lastingDamage || rules?.ranks);
export const hullOf = record => record?.kept?.hull ?? 1;
export const lostHardpoints = record => (record?.kept?.points || []).filter(point => !(point > 0)).length;

export function rankAt(levels, experience) {
  let rank = 0;
  levels.forEach((level, index) => {
    if ((experience || 0) >= level.experience) rank = index;
  });
  return rank;
}

export const copyKept = ({ points, ...rest }) => ({ ...rest, ...(points ? { points: points.slice() } : {}) });
export const keptField = record => (record?.kept ? { kept: copyKept(record.kept) } : {});

// Keeps what is left to remember, or nothing.
function keep(record, kept) {
  const { hull = 1, points, experience = 0 } = kept,
    damaged = hull < UNHARMED || points?.some(point => point < UNHARMED);
  if (!damaged && !(experience > 0)) delete record.kept;
  else record.kept = { ...(damaged ? { hull, ...(points ? { points } : {}) } : {}), ...(experience > 0 ? { experience } : {}) };
}

// ---- in a battle ----

export function damageAsBefore(world, unit, { hull = 1, points }) {
  if (points?.length === unit.hardpoints.length) {
    const { fx, audio } = world;
    // the damage is old: no explosions, and nobody calls it out
    world.fx = world.audio = silent;
    try {
      unit.hardpoints.forEach((hardpoint, index) => {
        if (!hardpoint.destroyable || !hardpoint.alive) return;
        if (points[index] > 0) hardpoint.health = hardpoint.maxHealth * share(points[index]);
        else world.destroyHardpoint(unit, hardpoint, null);
      });
    } finally {
      world.fx = fx;
      world.audio = audio;
    }
  }
  unit.health = Math.max(1, unit.maxHealth * share(hull));
}

export function setRank(world, unit, rank) {
  unit.shipRank = rank;
  const level = world.battleRules.ranks.levels[rank];
  unit.rankFireRate = level.fireRate;
  unit.rankShieldRegen = level.shieldRegen;
  unit.applyBonuses();
}

function nameRank(unit, record, { levels }) {
  const rank = rankAt(levels, record.kept?.experience);
  if (rank > 0 && unit.unitName) unit.unitName += ` (${levels[rank].name})`;
}

// On the page of a player who joined, where the host's battle is only shown: the ships that begin on the field are
// called by their rank too.
export function nameRanks(book, { attacker, defender }, ranks) {
  for (const record of [...attacker.units, ...defender.units]) {
    const unit = book.entity.get(record.gid);
    if (isShipOnField(unit)) nameRank(unit, record, ranks);
  }
}

// The ship of a galaxy fleet comes onto the field.
export function startWith(world, unit, record) {
  const rules = world.battleRules;
  if (!rules || !isShipOnField(unit)) return;
  if (rules.ranks) {
    unit.earned = 0;
    const rank = rankAt(rules.ranks.levels, record.kept?.experience);
    if (rank > 0) setRank(world, unit, rank);
    nameRank(unit, record, rules.ranks);
  }
  if (rules.lastingDamage && record.kept && (record.kept.hull !== undefined || record.kept.points)) damageAsBefore(world, unit, record.kept);
}

export const strengthOf = record => (record.type.num('AI_Combat_Power', 0) || 0) * hullOf(record);

// A reinforcement is the ship the player picked, or the strongest of its type still in reserve. The result pairs the reserve with those who came by
// type and in order, the ones still waiting first, so the list is kept in that order.
export function reinforcementArrived(world, book, unit, team) {
  const rules = world.battleRules;
  if (!(usesRecords(rules) || rules?.chooseReinforcements) || !isShipOnField(unit)) return null;
  const waiting = book.waiting.filter(record => record.team === team && record.type === unit.type && !record.arrived);
  if (!waiting.length) return null;
  const record = waiting.find(other => other.gid === world.pickedShip) || waiting.reduce((best, other) => (strengthOf(other) > strengthOf(best) ? other : best));
  record.arrived = 1 + Math.max(0, ...book.waiting.map(other => other.arrived || 0));
  book.waiting.sort((a, b) => (a.arrived || 0) - (b.arrived || 0));
  startWith(world, unit, record);
  return record;
}

const pointsFor = (victim, ranks) => {
  if (victim.isSquad || victim.squad || victim.isFighter) return 0;
  return victim.isStation ? ranks.station : ranks.kill * Math.max(0, victim.type.num('Population_Value', 0));
};

// A ship damaged an enemy. Fighters do it for the ship that launched them.
export function noteHit(world, target, amount, from) {
  const ship = from.earned !== null && from.earned !== undefined ? from : (from.squad?.carrier ?? from.carrier);
  if (!ship || ship.earned === null || ship.earned === undefined || target.dead || !(amount > 0)) return;
  if (target.player?.team === ship.player?.team || !(pointsFor(target, world.battleRules.ranks) > 0)) return;
  const hits = (target.hurtByShips ||= new Map());
  hits.set(ship, (hits.get(ship) || 0) + amount);
}

export function credit(world, victim) {
  const hits = victim.hurtByShips;
  if (!hits) return;
  victim.hurtByShips = null;
  const total = [...hits.values()].reduce((sum, amount) => sum + amount, 0),
    points = pointsFor(victim, world.battleRules.ranks);
  for (const [ship, amount] of hits) ship.earned += Math.round((points * amount) / total);
}

// ---- a battle's end ----

export function damageOf(unit) {
  const hull = share(unit.health / unit.maxHealth),
    points = unit.hardpoints.map(hardpoint => (!hardpoint.destroyable ? 1 : hardpoint.alive ? share(hardpoint.health / hardpoint.maxHealth) : 0));
  return { hull: thousandths(hull), points: points.map(thousandths) };
}

// Every ship that was on the field, by the id the battle knows it by.
function fieldedShips(book) {
  const ships = new Map([...book.entity].filter(([, unit]) => isShipOnField(unit))),
    places = new Map();
  for (const record of book.waiting) {
    if (!record.arrived) continue;
    const key = record.team + ':' + record.type.name,
      place = places.get(key) || 0,
      unit = (book.called?.get(record.team) || []).filter(called => called.type === record.type)[place];
    places.set(key, place + 1);
    if (isShipOnField(unit)) ships.set(record.gid, unit);
  }
  return ships;
}

// For the battle's result: [id, damage, experience earned] of each ship that came out.
export function keptShips(world, book) {
  const { ranks, lastingDamage } = world.battleRules,
    list = [];
  for (const [gid, unit] of fieldedShips(book)) {
    if (unit.dead && !unit.retreated) continue;
    list.push([gid, lastingDamage ? damageOf(unit) : null, ranks ? ranks.survive + (unit.earned || 0) : 0]);
  }
  return list;
}

// In multiplayer the result comes from a player: only what makes sense, for ships that were in the battle.
export function checkedDamage(damage) {
  const fair = value => Number.isFinite(value) && value >= 0 && value <= 1,
    sound = damage && fair(damage.hull) && Array.isArray(damage.points) && damage.points.length <= MOST_HARDPOINTS && damage.points.every(fair);
  return sound ? { hull: damage.hull, points: damage.points.slice() } : null;
}
export function checkedKept(list, roster) {
  if (!Array.isArray(list)) return undefined;
  return list
    .filter(entry => Array.isArray(entry) && roster.has(entry[0]))
    .map(([gid, damage, experience]) => [gid, checkedDamage(damage), Number.isFinite(experience) ? Math.max(0, Math.round(experience)) : 0]);
}

// ---- on the map ----

// The rules a mod's setting switched off, or a mod that is gone, leave nothing behind on the ships.
export function dropUnusedRecords(galaxy, rules) {
  for (const fleet of galaxy.fleets)
    for (const record of fleet.units)
      if (record.kept)
        keep(record, {
          ...(rules?.lastingDamage ? { hull: record.kept.hull, points: record.kept.points } : {}),
          experience: rules?.ranks ? record.kept.experience : 0
        });
}

// Returns the ship's new rank if this gave it one.
export function addExperience(record, points, rules) {
  if (!rules?.ranks || !isShip(record) || !(points > 0)) return 0;
  const { levels } = rules.ranks,
    before = record.kept?.experience || 0;
  record.kept = { ...record.kept, experience: before + points };
  const rank = rankAt(levels, before + points);
  return rank > rankAt(levels, before) ? rank : 0;
}

// The galaxy takes a battle's result, before the lost ships leave their fleets. Returns the ships with a new rank.
export function takeKept(galaxy, result, gids, rules) {
  const promoted = [];
  if (!usesRecords(rules) || !Array.isArray(result.kept)) return promoted;
  const byId = new Map(result.kept.map(([gid, damage, experience]) => [gid, { damage, experience }]));
  galaxy.fleets.forEach((fleet, fleetIndex) =>
    fleet.units.forEach((record, index) => {
      const outcome = byId.get(battleGid(gids, record, fleetIndex + ':' + index));
      if (!outcome || !isShip(record)) return;
      if (outcome.damage && rules.lastingDamage) keep(record, { ...record.kept, ...outcome.damage });
      const rank = addExperience(record, outcome.experience, rules);
      if (rank) promoted.push([record, rank]);
    })
  );
  return promoted;
}

// A battle nobody fought: the survivors take a part of what their side lost as damage to the hull.
export function keepAfterAutoBattle(result, rules) {
  const promoted = [];
  result.sides.forEach((side, index) => {
    const before = result.initial[index][0].power,
      lost = before > 0 ? share(1 - Math.max(0, result.remaining[index][0].power) / before) : 0,
      damage = lost * (rules.lastingDamage?.autoResolve || 0);
    for (const { record, station, transport } of side.alive) {
      if (station || transport || !isShip(record)) continue;
      if (damage > 0) keep(record, { ...record.kept, hull: thousandths(Math.max(WEAKEST_SURVIVOR, hullOf(record) * (1 - damage))) });
      const rank = addExperience(record, rules.ranks?.survive, rules);
      if (rank) promoted.push([record, rank]);
    }
  });
  return promoted;
}

// Repairs a share of the full health. Destroyed hardpoints only come back when `rebuild` is set.
export function repair(record, amount, rebuild) {
  if (!record.kept || !(amount > 0)) return;
  const { hull = 1, points } = record.kept;
  keep(record, {
    ...record.kept,
    hull: thousandths(share(hull + amount)),
    ...(points ? { points: points.map(point => (point > 0 || rebuild ? thousandths(share(point + amount)) : 0)) } : {})
  });
}
