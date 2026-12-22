// The Lua object Fronts, for the script of a game mode with <Fronts>Space Land</Fronts>: a battle on land and in space at
// once. Its fronts are "Land" and "Space"; its players are the ones Battle.Get_Players() gives.
const NAMES = { surface: 'Land', space: 'Space' };
export const frontName = front => NAMES[front];

export function frontsObject(scripts) {
  const fronts = () => scripts.game.fronts;
  const frontOf = name => {
    const front = Object.keys(NAMES).find(id => NAMES[id].toLowerCase() === String(name).toLowerCase());
    if (!front) throw new Error('A front is "Land" or "Space"');
    return front;
  };
  const sideOf = player => {
    if (!player?.__player) throw new Error('Fronts needs a player of this battle');
    return player.__player.id;
  };
  const playerAt = side => (side >= 0 ? scripts.player(scripts.world.w.sidePlayers[side]) : undefined);
  return {
    __wrap: true,
    __name: 'Fronts',
    Get_Winner: name => playerAt(fronts()?.[frontOf(name)]?.side),
    Is_Conquest: () => !!fronts()?.conquest,
    Is_Planet_Destroyed: () => !!fronts()?.destroyed,
    Get_Attacker: () => playerAt(fronts()?.attacker),
    Get_Defender: () => playerAt(fronts()?.defender),
    Has_Landing_Force: () => !!fronts()?.landingForce,
    Has_Fleet: player => !!fronts()?.spaceOpen(sideOf(player)),
    Set_Winner: (name, player) => fronts()?.setWinner(frontOf(name), sideOf(player)),
    Set_Landings: (player, open) => fronts()?.setLandings(sideOf(player), !!open),
    Set_Retreat: (player, allowed) => fronts()?.setRetreat(sideOf(player), !!allowed),
    Set_Result: (player, won, title) => fronts()?.setResult(sideOf(player), !!won, String(title ?? '')),
    __missing: scripts.absent('Fronts')
  };
}
