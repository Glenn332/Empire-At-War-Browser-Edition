// The Lua objects Hangars and Boarding, for a mode with <Direct_Control>: the craft a side's hangar gets ready, and the
// consoles inside a ship that boarders can destroy. The numbers of both are rules of the Lua object Control.
import { boardingRecord, damageHull, destroySystem, disabled } from './boarding.js';

const MOST_ON_LIST = 60;

const listOf = table => (Array.isArray(table) ? table : table && typeof table === 'object' ? Object.values(table) : []);

// A script's answer to On_Stock_Hangar: places in the list of craft, in the order the pads are filled. Null when no
// script says or none of the places exists.
export function mixFrom(answer, craft) {
  const mix = listOf(answer).slice(0, MOST_ON_LIST).map(place => craft[place - 1]).filter(Boolean);
  return mix.length ? mix : null;
}

// A script's answer to On_Choose_Consoles: rows of { Kind, Name }. Null when no script says.
export function consolesFrom(answer) {
  if (!answer || typeof answer !== 'object') return null;
  return listOf(answer)
    .filter(row => row && typeof row === 'object')
    .map(row => ({ Kind: String(row.Kind ?? ''), Name: row.Name === undefined ? undefined : String(row.Name) }));
}

export function hangarsObject(scripts) {
  const director = () => {
    const found = scripts.game.spaceShooter?.director;
    if (!found) throw new Error('Hangars needs a battle in space with Direct_Control');
    return found;
  };
  const teamOf = player => {
    if (!player?.__player) throw new Error('Hangars needs a player of this battle');
    return player.__player.team;
  };
  return {
    __wrap: true,
    __name: 'Hangars',
    // seconds until craft leave the hangar again; nothing for a side without one
    Get_Next_Launch: player => director().waveIn(teamOf(player)) ?? undefined,
    // asks On_Stock_Hangar again, for the pads filled from now on
    Restock: player => director().restock(teamOf(player)),
    __missing: scripts.absent('Hangars')
  };
}

export function boardingObject(scripts) {
  const shipOf = object => {
    const ship = object?.__entity;
    if (!ship?.hardpoints || scripts.land) throw new Error('Boarding needs a ship of a battle in space');
    return ship;
  };
  // inside On_Console_Destroyed the loss counts for the one who destroyed the console
  const saboteur = () => scripts.modes?.saboteur;
  return {
    __wrap: true,
    __name: 'Boarding',
    Get_Consoles: ship =>
      boardingRecord(shipOf(ship), scripts.world).targets.map(target => ({
        Kind: target.kind,
        Name: target.name,
        Health: target.health / target.strength,
        Is_Destroyed: disabled(target)
      })),
    // every hardpoint of this kind the ship still has
    Destroy_System: (ship, kind) => destroySystem(scripts.world, shipOf(ship), String(kind), saboteur()),
    Damage_Hull: (ship, share) => {
      if (typeof share !== 'number' || !Number.isFinite(share)) throw new Error('Damage_Hull needs a share of the hull');
      damageHull(scripts.world, shipOf(ship), Math.min(1, Math.max(0, share)), saboteur());
    },
    __missing: scripts.absent('Boarding')
  };
}
