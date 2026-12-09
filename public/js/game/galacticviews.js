import { db } from '../gamedata.js';

// Co-op on one faction: two human players share the faction's story scripts, and a mod script can keep its
// interface state per faction. Fall of the Republic's build-list filter, for one, places Is_Dummy marker structures
// at the planet last selected and takes them off the planet selected before; ships list those markers in
// Required_Special_Structures. Each player keeps their own view of such markers here:
//
// - a marker a script places at a player's selected planet after that player's select, zoom or interface click is
//   that player's;
// - a player's build list counts only their own markers of the types the scripts move with the selection (and
//   everyone's ordinary structures and other markers);
// - a marker the script takes off after another player's action stays in its owner's view until that owner's own
//   next action changes their markers.
//
// Everything is decided by orders every peer runs in the same order, so all peers agree. In a multiplayer galaxy this
// is kept for every faction a human plays, so a player who joins later finds the others' views already kept; with one
// human on a faction every structure still counts for them as before. Single player keeps nothing here.

const factionKey = faction => String(db.faction(faction)?.name || faction || '').toUpperCase();

const interfaceMarker = record => !!record?.type?.bool?.('Is_Dummy');

// The human players (setup indexes) on a faction in a multiplayer galaxy.
function sharingPlayers(game, faction) {
  if (!game.setup?.net) return null;
  const want = factionKey(faction),
    pids = [];
  (game.setup?.players || []).forEach((player, pid) => {
    if (player?.human && !player.left && factionKey(player.faction) === want) pids.push(pid);
  });
  return pids.length ? pids : null;
}

const playing = (game, pid) => !!game.setup?.players?.[pid]?.human && !game.setup.players[pid].left;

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
  views.pendingFlags = null;
  views.removed = [];
  views.refreshed = [];
  views.provisional = [];
  views.clicked = false;
}

// The first marker change after a player's action replaces what that player's view held. When that action was a
// click that raised story flags, those flags choose the player's interface mode (FotR's build category).
function startChange(views) {
  if (!views.fresh) return;
  views.fresh = false;
  delete views.ghosts[views.actor];
  const pending = views.pendingFlags;
  views.pendingFlags = null;
  if (pending && pending.pid === views.actor) recordMode(views, pending.pid, pending.flags);
}

function recordMode(views, pid, flags) {
  (views.modes ||= {})[pid] = flags.slice();
  if (views.candidates) delete views.candidates[pid];
  const known = (views.modeFlags ||= []);
  for (const flag of flags) if (!known.includes(flag)) known.push(flag);
  views.modeOf = pid;
  // a player's earlier click that raised flags now known as a mode choice was that player's choice (picking the
  // category already shown moves no marker, so it is only known later)
  for (const [other, sets] of Object.entries(views.candidates || {})) {
    const choice = sets.findLast(set => set.every(flag => known.includes(flag)));
    if (!choice) continue;
    views.modes[other] = choice;
    delete views.candidates[other];
  }
}

function rememberCandidate(views, pid, flags) {
  const sets = ((views.candidates ||= {})[pid] ||= []).filter(set => set.join('\n') !== flags.join('\n'));
  sets.push(flags.slice());
  views.candidates[pid] = sets.slice(-8);
}

// After a player's scripted interface click ran. `raised` are the story flags it raised for the faction's scripts.
// A mod script keeps one interface mode per faction (FotR's CategoryFilter holds one active build category), so each
// player's own choice is told to the script again whenever control comes back to that player. `raise(flags)` raises
// story flags for the faction.
//
// Players who have not chosen a mode yet keep the mode the scripts started in. `currentMode()` reads the flag naming
// the scripts' mode right now (before they hear this click); it is read once, at the first click that may choose a
// mode while nobody has chosen one (a click that raises other flags finds nothing and leaves it to the next).
export function noteInterfaceClick(game, pid, faction, raised, raise, currentMode) {
  if (!Number.isInteger(pid) || !sharingPlayers(game, faction)) return;
  const views = viewsOf(game, faction);
  if (raised.length && views.modeOf === undefined && !views.startMode) {
    const start = currentMode?.();
    if (start) views.startMode = [start];
  }
  if (raised.length) {
    views.clicked = true;
    // a flag known to change the markers is a mode choice at once (it may already be the script's mode, and then
    // the script moves no marker); otherwise it counts once the script answers it by changing this player's markers
    if (raised.some(flag => views.modeFlags?.includes(flag))) recordMode(views, pid, raised);
    else {
      views.pendingFlags = { pid, flags: raised.slice() };
      rememberCandidate(views, pid, raised);
    }
    return;
  }
  restoreMode(game, pid, faction, raise);
}

// Before a player's select, zoom or flag-free click is heard: when the script's mode is another player's choice,
// raise this player's own mode flags again.
export function restoreMode(game, pid, faction, raise) {
  if (!Number.isInteger(pid) || !sharingPlayers(game, faction)) return;
  const views = viewsOf(game, faction),
    flags = views.modes?.[pid] || views.startMode;
  if (views.modeOf === undefined || views.modeOf === pid || !flags?.length) return;
  raise(flags);
  views.modeOf = pid;
  // the scripts answer these flags as they answer a filter click: by swapping the markers at the selected planet
  views.clicked = true;
}

// The planets a player last selected or zoomed into.
function heldPlanets(views, pid) {
  const held = views.selections[pid] || {};
  return [held.select, held.zoom].filter(Number.isInteger);
}

// A marker placed at the acting player's selected planet is that player's. Its type becomes a view marker once the
// scripts are seen moving the selection's markers: in answer to one action, taking a marker of the same type off
// another planet and placing this one at the acting player's planet, or, in answer to a button click, swapping a known
// view marker for this one in the same galaxy step (a filter button changing the category). A type the
// scripts also place at planets no player has selected (shipyard levels, influence, trade markers) stays shared:
// those count for every player as before.
export function markerSpawned(game, record, faction, planet) {
  const pids = interfaceMarker(record) && planet && sharingPlayers(game, faction);
  if (!pids) return;
  const views = viewsOf(game, faction),
    name = record.type.name.toUpperCase();
  const held = Number.isInteger(views.actor) && heldPlanets(views, views.actor).includes(planet.index);
  // a player left: the scripts may answer the acting player's mode at the planet the leaving player had selected
  // before they reach the acting player's own planet
  const released = !held && Number.isInteger(views.actor) && !!views.released?.includes(planet.index);
  if (!held && !released) {
    // two players selecting within one script update: the scripts answer each selection in turn, so a marker placed
    // at the planet another player selected and the scripts have not answered yet is that player's
    const waiter = answering(game, views, pids, planet.index);
    if (waiter !== undefined) {
      if (views.provisional?.length && Number.isInteger(views.actor)) {
        (views.ghosts[views.actor] ||= []).push(...views.provisional);
        views.provisional = [];
      }
      if (!(views.refreshed ||= []).includes(waiter)) {
        views.refreshed.push(waiter);
        delete views.ghosts[waiter];
      }
      record.viewer = waiter;
      // the scripts now hold that player's planet as the selected one
      views.selectedBy = waiter;
      learnType(game, views, name, planet.index);
      return;
    }
    // a script answering a click may still place markers at the planet the other player selected before it hears
    // this player's own selection again
    if (!pids.some(pid => heldPlanets(views, pid).includes(planet.index))) {
      const shared = (views.sharedTypes ||= []);
      if (!shared.includes(name)) shared.push(name);
    }
    return;
  }
  startChange(views);
  record.viewer = views.actor;
  if (released) return;
  views.released = null;
  views.selectedBy = views.actor;
  views.provisional = [];
  if (views.waiting) delete views.waiting[views.actor];
  learnType(game, views, name, planet.index);
}

// Besides a type moved to another planet and a swap in answer to a click, a type also counts once the scripts take
// another player's marker of it off a planet and place it again at that same planet for the acting player in the same
// galaxy step: both players hold that planet, and the scripts answered this player's selection there.
function learnType(game, views, name, planetIndex) {
  const known = (views.markerTypes ||= []),
    now = game.galaxy.time || 0;
  if (
    !known.includes(name) &&
    (views.removed || []).some(
      ([index, type, at, viewer]) =>
        (type === name && index !== planetIndex) ||
        (views.clicked && at === now && known.includes(type)) ||
        (type === name &&
          index === planetIndex &&
          at === now &&
          Number.isInteger(viewer) &&
          viewer !== views.actor &&
          heldPlanets(views, viewer).includes(planetIndex))
    )
  )
    known.push(name);
}

// The player (other than the acting one) whose selection of this planet the scripts are answering now: their latest
// select or zoom, not yet answered, or answered within this same galaxy step (a script places several markers at
// once). Unanswered selections lapse after a few seconds (a planet the scripts place nothing at).
function answering(game, views, pids, planetIndex) {
  const now = game.galaxy.time || 0;
  for (const pid of pids) {
    const wait = views.waiting?.[pid];
    if (!wait || wait.planet !== planetIndex || pid === views.actor) continue;
    if (wait.at === null && now - wait.since <= 5) wait.at = now;
    if (wait.at === now) return pid;
  }
  return undefined;
}

function awaitAnswer(game, views, pid, planetIndex) {
  (views.waiting ||= {})[pid] = { planet: planetIndex, since: game.galaxy.time || 0, at: null };
}

export function markerDespawned(game, record, planet) {
  if (!interfaceMarker(record)) return;
  const views = game.galaxy.interfaceViews?.[factionKey(record.owner)];
  if (!views) return;
  // markers taken off since the latest player action
  if (views.removed && views.removed.length < 64)
    views.removed.push([planet.index, record.type.name.toUpperCase(), game.galaxy.time || 0, record.viewer ?? null]);
  if (!Number.isInteger(record.viewer)) return;
  startChange(views);
  if (views.actor === record.viewer) {
    // the acting player's own marker: gone for good if the scripts place theirs anew, kept in their view if the
    // scripts go on to answer another player's selection instead
    (views.provisional ||= []).push([planet.index, record.type.name]);
    return;
  }
  // a player who left keeps no view (a player taking their seat later starts afresh)
  if (playing(game, record.viewer)) (views.ghosts[record.viewer] ||= []).push([planet.index, record.type.name]);
}

const isViewMarker = (views, name) =>
  !!views.markerTypes?.includes(name.toUpperCase()) && !views.sharedTypes?.includes(name.toUpperCase());

// The structure type names standing at a planet for one player's build list: everything when no player is named
// or the faction is not shared, otherwise the ordinary structures, the player's own markers and the markers a
// script has taken off since.
export function viewedStructureNames(galaxy, planet, owner, viewer) {
  const own = [...planet.groundStructures, ...planet.orbitalStructures].filter(u => u.owner === owner);
  const views = Number.isInteger(viewer) && galaxy?.interfaceViews?.[factionKey(owner)];
  if (!views) return own.map(u => u.type.name.toUpperCase());
  const names = own
    .filter(u => !Number.isInteger(u.viewer) || u.viewer === viewer || !isViewMarker(views, u.type.name))
    .map(u => u.type.name.toUpperCase());
  for (const [index, name] of views.ghosts[viewer] || [])
    if (index === planet.index && isViewMarker(views, name)) names.push(name.toUpperCase());
  return names;
}

// Remembers the planet a player selected or zoomed into, so the faction's scripts can be shown it again before that
// player's next interface click (a filter button acts on the planet the script believes is selected).
export function rememberSelection(game, pid, faction, kind, planetIndex) {
  if (!Number.isInteger(pid) || !sharingPlayers(game, faction)) return;
  const views = viewsOf(game, faction),
    held = (views.selections[pid] ||= {});
  if (planetIndex === null) delete held[kind];
  else {
    held[kind] = planetIndex;
    awaitAnswer(game, views, pid, planetIndex);
  }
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

// A player on the faction leaves (before their slot is marked left). Their view goes, so a player who takes their seat
// later starts afresh. When one human is left on the faction, that player's own selection and mode are told to the
// scripts once more, so their build list is theirs again at once. `signal(kind, planetIndex)` and `raise(flags)` act
// for the staying player.
export function playerLeaving(game, pid, faction, signal, raise) {
  const pids = sharingPlayers(game, faction);
  if (!pids || !pids.includes(pid)) return;
  const views = viewsOf(game, faction);
  const others = pids.filter(other => other !== pid).flatMap(other => heldPlanets(views, other));
  views.released = heldPlanets(views, pid).filter(index => !others.includes(index));
  for (const held of [views.ghosts, views.selections, views.modes, views.candidates, views.waiting]) if (held) delete held[pid];
  if (views.selectedBy === pid) views.selectedBy = null;
  if (views.modeOf === pid) views.modeOf = null;
  const rest = pids.filter(other => other !== pid);
  if (rest.length !== 1) return;
  const stay = rest[0];
  noteInterfaceAction(game, stay, faction);
  restoreSelection(game, stay, faction, signal);
  restoreMode(game, stay, faction, raise);
}
