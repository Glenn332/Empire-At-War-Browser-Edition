// Reveal_All fills one player buffer. Area reveals are shared by the team.
export function revealApplies(reveal, playerId, teamId) {
  return reveal.playerOnly === undefined ? reveal.team?.id === teamId : reveal.playerOnly === playerId;
}

// Fog of war hides only what the data says it hides: types with the HIDE_WHEN_FOGGED behavior, and the soldiers of a
// TEAM. Everything else is in plain view from the start, such as shield generators and the people a mission is about.
export const hidesInFog = type =>
  (type._hidesInFog ??= /\b(HIDE_WHEN_FOGGED|TEAM)\b/i.test(type.str('LandBehavior') + ' ' + type.str('Behavior')));

// A building the players know of before they have seen it (capturable bunkers, creature caves): it stands in the fog
// from the start, as one that was seen before does.
export const knownFromStart = type =>
  (type._knownFromStart ??= type.bool('Initial_State_Visible_Under_FOW') && type.bool('Last_State_Visible_Under_FOW'));
