import { db } from '../gamedata.js';

// Co-op on one faction: two human players share the faction's story scripts, and a mod script can keep its
// interface state per faction. Fall of the Republic's build-list filter, for one, places Is_Dummy marker structures
// at the planet last selected and takes them off the planet selected before; ships list those markers in
// Required_Special_Structures. Each player keeps their own view of such markers here:
//
// - a marker a script places after one player's planet select, zoom or interface click is that player's;
// - a player's build list counts only their own markers (and everyone's ordinary structures);
// - a marker the script takes off after another player's action stays in its owner's view until that owner's own
//   next action changes their markers.
//
// Everything is decided by orders every peer runs in the same order, so all peers agree. With one human per faction
// nothing here applies and every structure counts as before.

const factionKey = faction => String(db.faction(faction)?.name || faction || '').toUpperCase();

const interfaceMarker = record => !!record?.type?.bool?.('Is_Dummy');

// The players (setup indexes) sharing a faction, when more than one human plays it.
function sharingPlayers(game, faction) {
  const want = factionKey(faction),
    pids = [];
  (game.setup?.players || []).forEach((player, pid) => {
    if (player?.human && !player.left && factionKey(player.faction) === want) pids.push(pid);
  });
  return pids.length > 1 ? pids : null;
}

function viewsOf(game, faction) {
  const views = (game.galaxy.interfaceViews ||= {});
  return (views[factionKey(faction)] ||= { actor: null, fresh: false, ghosts: {}, selections: {} });
}

// A player's action that a faction script may answer by moving its interface markers.
export function noteInterfaceAction(game, pid, faction) {
  if (!Number.isInteger(pid) || !sharingPlayers(game, faction)) return;
  const views = viewsOf(game, faction);
  views.actor = pid;
  views.fresh = true;
}

// The first marker change after a player's action replaces what that player's view held.
function startChange(views) {
  if (!views.fresh) return;
  views.fresh = false;
  delete views.ghosts[views.actor];
}

export function markerSpawned(game, record, faction) {
  if (!interfaceMarker(record) || !sharingPlayers(game, faction)) return;
  const views = viewsOf(game, faction);
  if (!Number.isInteger(views.actor)) return;
  startChange(views);
  record.viewer = views.actor;
}

export function markerDespawned(game, record, planet) {
  if (!interfaceMarker(record) || !Number.isInteger(record.viewer)) return;
  const views = viewsOf(game, record.owner);
  if (views.actor === record.viewer) {
    startChange(views);
    return;
  }
  (views.ghosts[record.viewer] ||= []).push([planet.index, record.type.name]);
}

// The structure type names standing at a planet for one player's build list: everything when no player is named
// or the faction is not shared, otherwise the ordinary structures, the player's own markers and the markers a
// script has taken off since.
export function viewedStructureNames(galaxy, planet, owner, viewer) {
  const own = [...planet.groundStructures, ...planet.orbitalStructures].filter(u => u.owner === owner);
  const views = Number.isInteger(viewer) && galaxy?.interfaceViews?.[factionKey(owner)];
  if (!views) return own.map(u => u.type.name.toUpperCase());
  const names = own.filter(u => !Number.isInteger(u.viewer) || u.viewer === viewer).map(u => u.type.name.toUpperCase());
  for (const [index, name] of views.ghosts[viewer] || []) if (index === planet.index) names.push(name.toUpperCase());
  return names;
}

// Remembers the planet a player selected or zoomed into, so the faction's scripts can be shown it again before that
// player's next interface click (a filter button acts on the planet the script believes is selected).
export function rememberSelection(game, pid, faction, kind, planetIndex) {
  if (!Number.isInteger(pid) || !sharingPlayers(game, faction)) return;
  const views = viewsOf(game, faction),
    held = (views.selections[pid] ||= {});
  if (planetIndex === null) delete held[kind];
  else held[kind] = planetIndex;
  views.selectedBy = pid;
}

// Before a player's interface click: when another player selected since, tell the scripts this player's selection
// again. `signal(kind, planetIndex)` sends the select or zoom story event as that player.
export function restoreSelection(game, pid, faction, signal) {
  if (!Number.isInteger(pid) || !sharingPlayers(game, faction)) return;
  const views = viewsOf(game, faction);
  if (views.selectedBy === pid || views.selectedBy === undefined) return;
  const held = views.selections[pid] || {};
  if (Number.isInteger(held.select)) signal('select', held.select);
  if (Number.isInteger(held.zoom)) signal('zoom', held.zoom);
  views.selectedBy = pid;
}
