import { MAX_SLOTS } from './slotrows.js';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) && !Object.hasOwn(value, '__proto__');
const records = values => Array.isArray(values) && values.every(record);
const name = value => typeof value === 'string' && value.length > 0;
const peerId = value => Number.isSafeInteger(value) && value >= 0;
const sameName = (first, second) => name(first) && name(second) && first.toUpperCase() === second.toUpperCase();

function sameMatch(setup, previous) {
  if (setup.mode !== previous.mode || setup.players.length !== previous.players.length) return false;
  if (setup.mode === 'galactic') return sameName(setup.campaign, previous.campaign);
  return (
    setup.mapFile === previous.mapFile &&
    setup.teamFactions.length === previous.teamFactions.length &&
    setup.teamFactions.every((faction, index) => sameName(faction, previous.teamFactions[index]))
  );
}

// Seats can change on a hot join, but the game, team assignments and permissions cannot.
export function validMatchSetup(setup, cheats, previous = null, localPeer = 0) {
  if (!record(setup) || setup.restore !== undefined || setup.net !== undefined || setup.shooterNet !== undefined) return false;
  if ((setup.cheats ?? false) !== (cheats === true)) return false;
  if (!Array.isArray(setup.players) || !setup.players.length || setup.players.length > MAX_SLOTS) return false;
  const galaxy = setup.mode === 'galactic';
  if (galaxy) {
    if (!name(setup.campaign)) return false;
  } else {
    if (setup.mode !== 'space' && setup.mode !== 'land') return false;
    if (
      !name(setup.mapFile) ||
      !Array.isArray(setup.teamFactions) ||
      setup.teamFactions.length > MAX_SLOTS ||
      !setup.teamFactions.every(name)
    )
      return false;
  }
  if (previous && !sameMatch(setup, previous)) return false;
  const previousSeats = new Map();
  previous?.players.forEach((player, index) => {
    if (player.human) for (const peer of player.peers || [player.peer]) previousSeats.set(peer, index);
  });
  for (const peer of previous?.spectators || []) previousSeats.set(peer, -1);
  const seated = new Set();
  for (let i = 0; i < setup.players.length; i++) {
    const player = setup.players[i];
    if (!record(player) || typeof player.human !== 'boolean') return false;
    if (galaxy ? !name(player.faction) : !Number.isInteger(player.team) || !setup.teamFactions[player.team]) return false;
    if (previous && (galaxy ? !sameName(player.faction, previous.players[i].faction) : player.team !== previous.players[i].team))
      return false;
    // Battlefront keeps additional pilots separately from the original player.
    const pilots = !galaxy && (setup.shooter || setup.spaceShooter);
    if (!player.human && !pilots) continue;
    const peers = player.peers ?? [];
    if (!Array.isArray(peers)) return false;
    const occupants = pilots && !player.human ? peers : peers.includes(player.peer) ? peers : [player.peer, ...peers];
    if (!pilots && player.peers && !peers.includes(player.peer)) return false;
    for (const peer of occupants) {
      if (!peerId(peer) || seated.has(peer)) return false;
      if (previousSeats.has(peer) && previousSeats.get(peer) !== i) return false;
      seated.add(peer);
    }
  }
  if (setup.spectators !== undefined) {
    if (!Array.isArray(setup.spectators)) return false;
    for (const peer of setup.spectators) {
      if (!peerId(peer) || seated.has(peer)) return false;
      if (previousSeats.has(peer) && previousSeats.get(peer) !== -1) return false;
      seated.add(peer);
    }
  }
  return seated.has(0) && seated.has(localPeer);
}

const body = unit => record(unit) && Number.isFinite(unit.x) && Number.isFinite(unit.y);
const namedBody = unit => body(unit) && name(unit.type);

function validBattle(battle, setup) {
  if (!record(battle) || battle.kind !== setup.mode || !Number.isFinite(battle.time)) return false;
  if (setup.mode === 'land') {
    return (
      records(battle.sites) &&
      Array.isArray(battle.squads) &&
      battle.squads.every(
        squad =>
          record(squad) &&
          name(squad.type) &&
          Number.isInteger(squad.side) &&
          Array.isArray(squad.members) &&
          squad.members.length > 0 &&
          squad.members.every(namedBody)
      )
    );
  }
  if (!records(battle.teams) || !records(battle.players)) return false;
  // Neutral map objects can have negative owner IDs.
  return (
    Array.isArray(battle.entities) &&
    battle.entities.every(
      entity =>
        namedBody(entity) &&
        Number.isInteger(entity.p) &&
        (!entity.squad || (Array.isArray(entity.f) && entity.f.length > 0 && entity.f.every(body)))
    )
  );
}

// Called after the common save format check. These checks run only on a load, never during simulation.
export function matchesSnapshot(snapshot, setup) {
  if (!record(snapshot) || !record(setup) || !Array.isArray(setup.players) || !setup.players.length || setup.players.length > MAX_SLOTS)
    return false;
  const saved = snapshot.setup;
  const multiplayer = snapshot.multiplayer;
  if (snapshot.mode !== setup.mode || !record(saved) || !record(multiplayer) || saved.restore !== undefined || saved.net !== undefined)
    return false;
  if (!records(saved.players) || !records(multiplayer.slots) || multiplayer.slots.length !== saved.players.length) return false;
  if (setup.type && multiplayer.type !== setup.type) return false;
  if (!Number.isInteger(snapshot.version) || snapshot.version < 1 || saved.shooterNet !== undefined) return false;
  if (setup.mode === 'galactic') {
    const galaxy = snapshot.galaxy;
    return (
      record(galaxy) &&
      sameName(saved.campaign, setup.campaign) &&
      sameName(galaxy.campaign, setup.campaign) &&
      records(galaxy.players) &&
      records(galaxy.planets) &&
      records(galaxy.fleets) &&
      galaxy.fleets.every(fleet => Number.isInteger(fleet.planet) && Array.isArray(fleet.units)) &&
      multiplayer.slots.every((slot, index) => typeof slot.human === 'boolean' && sameName(slot.faction, saved.players[index].faction)) &&
      // a loaded campaign may get more seats and its players may change sides, but only to a side of the saved galaxy
      setup.players.every(
        player => record(player) && typeof player.human === 'boolean' && galaxy.players.some(side => sameName(side.faction, player.faction))
      )
    );
  }
  if (saved.players.length !== setup.players.length) return false;
  if (
    !multiplayer.slots.every((slot, index) => {
      const player = setup.players[index];
      if (!record(player) || typeof slot.human !== 'boolean') return false;
      return Number.isInteger(player.team) && slot.team === player.team && saved.players[index].team === player.team;
    })
  )
    return false;
  return (
    saved.mapFile === setup.mapFile &&
    Array.isArray(saved.teamFactions) &&
    Array.isArray(setup.teamFactions) &&
    saved.teamFactions.length === setup.teamFactions.length &&
    saved.teamFactions.every((faction, index) => sameName(faction, setup.teamFactions[index])) &&
    validBattle(snapshot.battle, setup)
  );
}
