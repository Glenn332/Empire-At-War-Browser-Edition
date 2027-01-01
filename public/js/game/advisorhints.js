export const advisorHintFlags = saved => ({
  Galactic: saved?.Galactic ?? true,
  Space: saved?.Space ?? true,
  Land: saved?.Land ?? true
});

export const advisorHints = player => (player.advisorHints ||= advisorHintFlags());

export function setAdvisorHints(player, on) {
  const flags = advisorHints(player);
  flags.Galactic = flags.Space = flags.Land = on;
}

// The hints box of the droid log on the galaxy map, or of a battle fought over it
export function chooseAdvisorHints(game, on) {
  const player = game.galaxy.players.find(other => other.faction === game.me);
  if (!player) return;
  setAdvisorHints(player, on);
  // the host writes the saved games, so it has to know what this player chose
  if (game.net && !game.net.host) game.order({ c: 'advisorHints', on });
}

// One box covers the galaxy map and its battles. A battle in a frame uses the setting of the galaxy it lies over;
// a battle with the page to itself uses the galaxy it was started with, which goes back to the map afterwards.
// Null in a skirmish, which belongs to no galaxy.
export function battleAdvisorHints(game, view = typeof window === 'undefined' ? null : window) {
  const faction = game.human?.factionName;
  const kept = [];
  for (let current = game; current; ) {
    if (current.galactic) {
      const player = current.galaxy.players.find(other => other.faction === current.me);
      return player ? { flags: advisorHints(player), choose: on => chooseAdvisorHints(current, on) } : null;
    }
    for (const galaxy of [current.setup?.campaign?.galaxy, current.tacticalCampaign?.galaxy]) {
      const player = galaxy?.players?.find(other => other.faction === faction);
      if (player) kept.push(player);
    }
    if (!view || view.parent === view) break;
    view = view.parent;
    try {
      current = view.game;
    } catch {
      // the game is shown inside a page of another site
      break;
    }
  }
  return kept.length ? { flags: advisorHints(kept[0]), choose: on => kept.forEach(player => setAdvisorHints(player, on)) } : null;
}

const MODES = ['Galactic', 'Space', 'Land'];

// Which hint comes next, when it is due and whether hints are on belong to each player's own screen. The host's
// galaxy never advances them for the other players, so its updates must not put them back. Scripts run on the host
// though, and what they switch arrives as a change between two updates. Call the result once the update is applied.
export function keepAdvisorState(players, incoming, previous) {
  if (!previous) return () => {};
  const own = new Map(
    players.map(player => [player.faction, {
      advisorHints: { ...advisorHints(player) },
      advisorHintIndex: player.advisorHintIndex,
      advisorHintFrame: player.advisorHintFrame
    }])
  );
  const flagsOf = (list, faction) => advisorHintFlags(list?.find(player => player.faction === faction)?.advisorHints);
  return () => {
    for (const player of players) {
      const state = own.get(player.faction);
      const before = flagsOf(previous, player.faction);
      const after = flagsOf(incoming, player.faction);
      for (const mode of MODES) if (before[mode] !== after[mode]) state.advisorHints[mode] = after[mode];
      Object.assign(player, state);
    }
  };
}

// A guest's saved game is written by the host, and a battle's outcome and saved game by its own thread: they get the
// hint state of the player's screen back.
export function saveAdvisorState(players, savedPlayers, faction) {
  const player = players?.find(other => other.faction === faction);
  const saved = savedPlayers?.find(other => other.faction === faction);
  if (!player || !saved) return;
  saved.advisorHints = { ...advisorHints(player) };
  saved.advisorHintIndex = player.advisorHintIndex || 0;
  saved.advisorHintFrame = player.advisorHintFrame ?? 90;
}
