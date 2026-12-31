// What a multiplayer room starts: the setup of a campaign or a battle, put together from the room's settings (st) and its
// seats (slots). Used by the staging screen of a hosting player and by the dedicated server (server/room.mjs).
import { db } from '../gamedata.js';
import { offersRandomEvents } from './campaignsettings.js';
import { SPECTATOR_TEAM } from './lobby.js';
import { PALETTE } from './slotrows.js';

export const AI_KINDS = ['easy', 'medium', 'hard'];

const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const taken = slot => slot.kind !== 'closed' && slot.kind !== 'open';
const planetaryType = type => type === 'planetary' || type === 'planetaryRTS';

export function campaignVariant(entry, faction) {
  const key = String(faction || '').toUpperCase();
  return entry.variants?.find(v => String(v.str('Starting_Active_Player')).toUpperCase() === key) || entry.campaign;
}

// How each human side of a single-player conquest is played: the type its own version of the conquest names for it.
function humanTypesOf(entry, players) {
  const typeOf = faction => {
    const version = campaignVariant(entry, faction),
      side = faction.toUpperCase();
    if (String(version.str('Starting_Active_Player')).toUpperCase() !== side) return 'Human';
    return version.tuples('AI_Player_Control').find(control => String(control[0]).toUpperCase() === side)?.[1] || 'Human';
  };
  return Object.fromEntries(players.filter(slot => slot.kind === 'human').map(slot => [slot.faction.toUpperCase(), typeOf(slot.faction)]));
}

// The setup of a campaign and the seats of its hot join, or the computer seat (clash) on a side that is already played.
export function campaignMatch({ st, slots, entry, hotjoin, craftScale, battlefront }) {
  const players = slots.filter(taken);
  // a computer slot on a side someone else already has would be dropped from the galaxy
  const sideOf = slot => String((slot.kind === 'human' && entry.menu) || slot.faction).toUpperCase(),
    held = new Set(players.filter(slot => slot.kind === 'human').map(sideOf));
  for (const slot of players) {
    if (slot.kind === 'human') continue;
    if (held.has(sideOf(slot))) return { clash: slot };
    held.add(sideOf(slot));
  }
  // hot join: an open slot's faction is played by the computer until someone takes it
  const openSides = hotjoin ? slots.filter(slot => slot.kind === 'open' && !held.has(sideOf(slot)) && held.add(sideOf(slot))) : [];
  const seated = [...players, ...openSides];
  const variant = campaignVariant(entry, (players.find(slot => slot.peer === 0) || players[0]).faction);
  const setup = {
    mode: 'galactic',
    type: 'campaign',
    campaign: variant.name,
    singlePlayerCampaign: !!entry.variants,
    humanTypes: entry.variants ? humanTypesOf(entry, players) : null,
    ...(st.battleModes?.space || st.battleModes?.orbital ? { craftScale } : {}),
    battlefront,
    ...(hotjoin ? { hotjoin: true } : {}),
    ...(st.cheats ? { cheats: true } : {}),
    seed: newSeed(),
    options: {
      credits: st.credits,
      tech: st.tech,
      maxTech: st.maxTech,
      autoResolve: st.autoResolve,
      groundAutoResolve: st.groundAutoResolve === true,
      ...(offersRandomEvents() ? { randomEvents: st.randomEvents !== false } : {}),
      battleModes: st.battleModes,
      landPopCap: st.landPopCap || 0,
      spacePopCap: st.spacePopCap || 0,
      ...(st.everyFaction ? { everyFaction: true } : {})
    },
    players: seated.map(slot =>
      slot.kind === 'human'
        ? { human: true, peer: slot.peer, name: slot.name, faction: entry.menu || slot.faction, color: slot.color }
        : { human: false, faction: slot.faction, difficulty: slot.kind === 'open' ? 'medium' : slot.kind, color: slot.color }
    )
  };
  const seats = seated.flatMap((slot, player) =>
    slot.kind === 'human' || slot.kind === 'open'
      ? [
          {
            player,
            peer: slot.kind === 'human' ? slot.peer : null,
            name: slot.kind === 'human' ? slot.name : '',
            was: '',
            team: slot.team,
            color: slot.color,
            faction: slot.faction
          }
        ]
      : []
  );
  return { setup, seats };
}

// Who fights a battle and who watches it, and the teams (used) that fight.
export function battleSides(slots, hotjoin) {
  const players = slots.filter(taken),
    watchers = players.filter(slot => slot.kind === 'human' && slot.team === SPECTATOR_TEAM),
    fighters = players.filter(slot => !watchers.includes(slot));
  // hot join: a team the host gave only open slots is played by the computer until players take them
  if (hotjoin)
    for (const slot of slots)
      if (slot.kind === 'open' && slot.team !== SPECTATOR_TEAM && !fighters.some(fighter => fighter.team === slot.team))
        fighters.push(slot);
  const used = [...new Set(fighters.map(slot => slot.team))].sort((first, second) => first - second);
  return { fighters, watchers, used };
}

function frontRules(st, land, craftScale, battlefront) {
  if (st.type === 'planetaryRTS')
    return { orbital: true, orbitalRTS: true, frontRules: st.rules, spaceMap: st.spaceMap, spaceWorker: false };
  if (planetaryType(st.type) && st.spaceMap)
    return { shooter: true, orbital: true, spaceMap: st.spaceMap, controlRules: st.rules, craftScale, battlefront };
  if (!st.shooter) return {};
  return { controlRules: st.rules, battlefront, ...(land ? { shooter: true } : { spaceShooter: true, craftScale }) };
}

export function battleMatch({ st, land, sides: { fighters, watchers, used }, hotjoin, craftScale, battlefront, spaceWorker }) {
  return {
    mode: land ? 'land' : 'space',
    type: st.type,
    preBuilt: st.preBuilt !== false,
    mapFile: st.mapFile,
    credits: st.credits,
    popCap: st.popCap,
    fog: st.fog,
    teamFactions: used.map(team => st.teamFactions[team]),
    seed: newSeed(),
    spaceWorker,
    ...frontRules(st, land, craftScale, battlefront),
    // the host keeps the game open: players take the open seats while the battle runs
    ...(hotjoin ? { hotjoin: true } : {}),
    // the host lets every player use the console cheats
    ...(st.cheats ? { cheats: true } : {}),
    players: fighters.map(slot =>
      slot.kind === 'human'
        ? { human: true, peer: slot.peer, name: slot.name, team: used.indexOf(slot.team), color: slot.color, auto: false }
        : {
            human: false,
            team: used.indexOf(slot.team),
            difficulty: slot.kind === 'open' ? 'medium' : slot.kind,
            color: slot.color,
            auto: false
          }
    ),
    ...(watchers.length ? { spectators: watchers.map(slot => slot.peer), spectatorNames: watchers.map(slot => slot.name) } : {})
  };
}

// What a player picked for their own seat: a team, a faction and a colour, each only where the room offers it. `sides`
// are the factions of a campaign (null in a battle, where the faction is the whole team's).
export function chooseSeat(slot, { team, faction, color }, { st, factions, teams, sides }) {
  if (Number.isInteger(team) && ((team >= 0 && team < teams) || (team === SPECTATOR_TEAM && !sides))) slot.team = team;
  if (typeof faction === 'string') {
    if (sides?.includes(faction)) slot.faction = faction;
    else if (!sides && factions.includes(faction)) st.teamFactions[slot.team] = faction;
  }
  if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
    slot.color = color;
    slot.auto = false;
  }
}

// The seats of a saved game: its players' are open again, under the names they had.
export const savedSlots = ({ slots }) =>
  slots.map((saved, index) => ({
    kind: saved.human ? 'open' : AI_KINDS.includes(saved.difficulty) ? saved.difficulty : 'medium',
    peer: null,
    name: '',
    team: saved.team ?? index % 2,
    color: String(saved.color || PALETTE[index % PALETTE.length]).toLowerCase(),
    auto: false,
    ready: false,
    faction: saved.faction,
    was: saved.human ? saved.name || `Player ${index + 1}` : '',
    saved: true
  }));

// the playable sides of a saved galaxy, the ones its seats played first
export function savedSides(snap) {
  const sides = [...snap.multiplayer.slots, ...(snap.galaxy?.players || [])]
    .map(player => db.faction(player.faction))
    .filter(faction => faction?.bool('Is_Playable') && !faction.bool('Is_Neutral'))
    .map(faction => faction.name);
  return [...new Set(sides)];
}

// The setup that goes on with a saved game.
export function savedMatch({ st, slots, snap, battlefront, spaceWorker }) {
  const base = snap.setup,
    galactic = snap.mode === 'galactic';
  // A saved slot left open is played by the computer, as a side nobody picks is; open and closed slots added to a
  // loaded campaign are dropped (they come after the saved ones, so the saved seats keep their places).
  const played = slot => slot.kind !== 'closed' && (slot.kind !== 'open' || (galactic && slot.saved));
  const players = slots.filter(played).map((slot, index) => {
    const player = { ...(base.players[index] || {}) };
    for (const key of ['peer', 'peers', 'name', 'left', 'difficulty']) delete player[key];
    if (galactic) player.faction = slot.faction;
    if (slot.kind === 'human') return { ...player, human: true, peer: slot.peer, name: slot.name, color: slot.color, auto: false };
    const difficulty = [slot.kind, snap.multiplayer.slots[index]?.difficulty].find(kind => AI_KINDS.includes(kind)) || 'medium';
    return { ...player, human: false, difficulty, color: slot.color, auto: false };
  });
  const { saver } = snap.multiplayer;
  return {
    ...base,
    mode: snap.mode,
    type: st.type,
    battlefront,
    cheats: st.cheats === true,
    players,
    seed: newSeed(),
    // the saver's camera, for whoever plays that seat on the same side
    restoreSlot: players[saver] && players[saver].faction === base.players[saver]?.faction ? saver : -1,
    spaceWorker
  };
}
