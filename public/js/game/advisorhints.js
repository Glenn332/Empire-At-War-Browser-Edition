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

// A guest's saved game is written by the host and gets the guest's own hint state back.
export function saveAdvisorState(players, savedPlayers, faction) {
  const player = players.find(other => other.faction === faction);
  const saved = savedPlayers?.find(other => other.faction === faction);
  if (!player || !saved) return;
  saved.advisorHints = { ...advisorHints(player) };
  saved.advisorHintIndex = player.advisorHintIndex || 0;
  saved.advisorHintFrame = player.advisorHintFrame ?? 90;
}
