// Auto resolve for the Battlefront modes (land and space). The battle is weighed the way galactic auto resolve
// weighs a fight: every unit still in the field counts by its combat power, and what a side could still bring in
// (its tickets in a skirmish, a company's remaining lives in a galactic conquest battle) counts as reserves of the
// side's own soldiers or fighters. Galactic battles keep their own auto resolve rules (the campaign's contrast
// table, retreat refusals, casualties taken back to the galaxy); a skirmish only needs the winner.
import { autoCombatant } from './galacticautoresolve.js';
import { strategicPower } from './galacticforces.js';
import { beatTeam } from './reinforcements.js';
import { resolveTactical } from './tacticalautoresolve.js';

const fround = Math.fround;

// Whether this battle offers auto resolve at all: galactic battles (single player and multiplayer) when the campaign
// allows it there, and single-player skirmishes. Multiplayer skirmishes never do.
export function battlefrontResolveAllowed(game) {
  const setup = game.setup || {};
  if (setup.benchmark || setup.attract || game.setup.emptyBattle || game.observer || game.spectator || setup.shooterNet?.spectator) return false;
  if (setup.campaign) return !!setup.campaign.autoResolve?.allowed && !setup.campaign.linked;
  return !setup.shooterNet && !setup.net;
}

// The Battlefront mode of this battle that can settle it by auto resolve (land or space), or null.
export function battlefrontResolver(game) {
  const mode = game.shooter || game.spaceShooter;
  return mode?.autoResolve && battlefrontResolveAllowed(game) ? mode : null;
}

// Reserves as combatants: `count` more of the given types, shared out evenly, one combatant per type so each type
// fights with its own strength.
export function reserveCombatants(types, count, owner, entity) {
  const list = [...new Set(types.filter(Boolean))];
  if (!list.length || !(count > 0)) return [];
  const each = Math.floor(count / list.length),
    extra = count % list.length;
  return list
    .map((type, i) => ({ type, count: each + (i < extra ? 1 : 0) }))
    .filter(spawn => spawn.count > 0)
    .map(spawn => ({
      spawns: [spawn],
      spawnPower: fround(strategicPower(spawn.type) * spawn.count),
      type: spawn.type,
      original: spawn.type,
      owner,
      record: null,
      station: false,
      transport: false,
      hero: false,
      parts: [],
      power: 0,
      entity
    }));
}

const rosterPower = roster => roster.reduce((sum, c) => sum + (c.spawnPower || 0) + (c.power || 0), 0);

// Settles a skirmish between the asking team and everyone else; returns the winning team. With more than two teams
// and the others winning, the strongest of them takes the battle.
export function skirmishWinner(rosters, myTeam, space) {
  const mine = rosters.get(myTeam) || [],
    others = [...rosters].filter(([team]) => team !== myTeam);
  const theirs = others.flatMap(([, roster]) => roster);
  const { winner } = resolveTactical([mine, theirs], {}, { space });
  if (winner === 0 || !others.length) return myTeam;
  return others.reduce((best, entry) => (rosterPower(entry[1]) > rosterPower(best[1]) ? entry : best))[0];
}

// --- land ---

// The units of a land Battlefront side still in the field, as auto resolve combatants. Company spawners and the
// soldiers of a conquest company (counted through their company instead) are left out.
function landFieldCombatants(shooter, sides, skip = () => false) {
  const w = shooter.world,
    factions = shooter.game.factions,
    out = [];
  for (const unit of w.units) {
    if (unit.dead || unit.gone || unit.structure || !sides.includes(unit.side) || shooter.isDummy(unit.type) || skip(unit)) continue;
    const combatant = autoCombatant(unit.type, factions[unit.side], { space: false });
    combatant.entity = unit;
    out.push(combatant);
  }
  return out;
}

// Galactic conquest: each side's units in the field, each company's remaining lives as reserves of its soldiers,
// and the reinforcements still waiting to land. Indexes follow `sides` (attacker, defender).
export function landConquestRosters(shooter, sides, waiting = []) {
  const C = shooter.conquest,
    factions = shooter.game.factions,
    pooled = unit => !shooter.world?.planetary?.cutOff(unit.side) && !!C?.pools.has(C.byUnit.get(unit));
  return sides.map(side => {
    const roster = landFieldCombatants(shooter, [side], pooled);
    for (const pool of C?.pools.values() || []) {
      if (pool.side !== side || pool.lives <= 0 || shooter.world?.planetary?.cutOff(side)) continue;
      const soldiers = shooter.poolUnits(pool).filter(type => !shooter.isDummy(type));
      roster.push(...reserveCombatants(soldiers.slice(0, 1), Math.ceil(pool.lives / shooter.conquestMult()), factions[side], { pool, dead: false }));
    }
    for (const entry of waiting) {
      if (entry.side !== side || !entry.type || C?.pools.has(entry.gid)) continue;
      // A partial vehicle company has already put some members on the field.
      for (const type of entry.vehicles || [entry.type]) {
        const combatant = autoCombatant(type, factions[side], { space: false });
        combatant.entity = { waiting: entry, vehicle: entry.vehicles && type, dead: false };
        roster.push(combatant);
      }
    }
    return roster;
  });
}

// A conquest company the auto resolve wiped out: no lives left, and its soldiers in the field fall.
export function loseLandPool(shooter, pool) {
  const w = shooter.world,
    C = shooter.conquest;
  pool.lives = 0;
  for (const unit of w.units) if (!unit.dead && C.byUnit.get(unit) === pool.gid) w.hurt(unit, 1e9, null);
}

// A land skirmish: the winner by field units plus tickets; every other team is beaten and the battle ends as usual.
export function resolveLandSkirmish(shooter, side) {
  const w = shooter.world,
    game = shooter.game,
    tickets = shooter.tickets,
    teams = new Map();
  for (let s = 0; s < game.factions.length; s++) {
    if (w.team?.[s] === undefined || w.beaten?.has(w.team[s])) continue;
    const team = shooter.ticketTeam(s);
    if (!teams.has(team)) teams.set(team, []);
    teams.get(team).push(s);
  }
  const rosters = new Map();
  for (const [team, sides] of teams) {
    const roster = landFieldCombatants(shooter, sides);
    const soldiers = sides.flatMap(s => [...shooter.classes(s).values()].filter(c => c.foot && !c.hero && !c.heroSpawn && c.unit).map(c => c.unit));
    roster.push(...reserveCombatants(soldiers, tickets ? tickets[sides[0]] : 0, game.factions[sides[0]], { tickets: team, dead: false }));
    rosters.set(team, roster);
  }
  const winner = skirmishWinner(rosters, shooter.ticketTeam(side), false);
  for (const [team, sides] of teams) {
    if (team === winner) continue;
    if (tickets) for (const s of sides) shooter.setTickets(s, 0);
    beatTeam(w, w.team[sides[0]]);
  }
  return true;
}

export const AUTO_RESOLVE_REFUSED = 'Auto resolve is not possible right now';

// What a player is told when a galactic battle refuses auto resolve: how long to wait while the battle's opening
// seconds still forbid a retreat, else that it cannot be done now.
export function refusalText(retreat, player) {
  if (!retreat || retreat.canRetreat(player) !== 2) return AUTO_RESOLVE_REFUSED;
  const wait = Math.ceil(retreat.allowedAfter() - (retreat.a.time() - retreat.start));
  return wait > 0 ? `Auto resolve is possible in ${wait} s` : AUTO_RESOLVE_REFUSED;
}
