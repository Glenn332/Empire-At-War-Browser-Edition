// The Lua object Reinforcements, for the script of a game mode with <Direct_Control>: a battle the player fights as one
// of the units. Each team has a number of reinforcements, shown on the screen; a team at zero gets no more. The battle
// says when a unit falls or a replacement arrives (On_Casualty, On_Reinforced) and the script decides what it costs.

// On land the numbers belong to the soldier's battle (shooter.js). In a conquest they are the companies that came.
const landReserves = shooter => ({
  get: player => shooter.tickets?.[player.id] ?? 0,
  set: (player, amount) => shooter.grantTickets(player.id, amount),
  take: (player, amount) => shooter.spend(player.id, amount, shooter.casualty),
  closed: player => !!shooter.world.planetary?.cutOff(player.id),
  forces: player => shooter.standing(player.id),
  arriving: player => shooter.arriving(player.id),
  companyLives: lives => {
    shooter.companyLives = lives;
  },
  lastStand: on => {
    shooter.finalStand = on;
  }
});

// In space they belong to the fleet director (spacefleet.js). In a conquest they are the ships and craft left.
const spaceReserves = director => ({
  get: player => director.reserve(player.team),
  set: (player, amount) => director.grant(player.team, amount),
  take: (player, amount) => director.grant(player.team, director.reserve(player.team) - amount),
  closed: () => false,
  forces: player => director.flying(player.team),
  arriving: () => false,
  companyLives() {},
  lastStand() {}
});

export function reinforcementsObject(scripts) {
  const reserves = () => {
    const { shooter, spaceShooter } = scripts.game;
    if (scripts.land && shooter) return landReserves(shooter);
    if (!scripts.land && spaceShooter) return spaceReserves(spaceShooter.director);
    throw new Error('Reinforcements needs a battle with Direct_Control');
  };
  const playerOf = player => {
    if (!player?.__player) throw new Error('Reinforcements needs a player of this battle');
    return player.__player;
  };
  const amountOf = value => Math.max(0, Math.round(+value) || 0);
  return {
    __wrap: true,
    __name: 'Reinforcements',
    Get: player => reserves().get(playerOf(player)),
    Set: (player, amount) => reserves().set(playerOf(player), amountOf(amount)),
    Take: (player, amount) => reserves().take(playerOf(player), amountOf(amount)),
    Are_Cut_Off: player => reserves().closed(playerOf(player)),
    Count_Forces: player => reserves().forces(playerOf(player)),
    Are_Arriving: player => reserves().arriving(playerOf(player)),
    Set_Lives_Per_Soldier: lives => reserves().companyLives(Math.max(0, +lives || 0)),
    Set_Last_Stand: on => reserves().lastStand(!!on),
    __missing: scripts.absent('Reinforcements')
  };
}

// A land team is out of the battle; the last one left has won it.
export function beatTeam(world, team) {
  if (team === undefined || world.beaten.has(team)) return;
  world.beaten.add(team);
  const left = [...new Set(world.team.slice(0, world.playerSides ?? world.team.length))].filter(other => !world.beaten.has(other));
  if (left.length > 1) return;
  world.loser = team;
  world.winner = left[0] ?? -1;
}
