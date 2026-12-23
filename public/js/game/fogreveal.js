// Reveal_All fills one player buffer. Area reveals are shared by the team.
export function revealApplies(reveal, playerId, teamId) {
  return reveal.playerOnly === undefined ? reveal.team?.id === teamId : reveal.playerOnly === playerId;
}
