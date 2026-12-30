// The Lua object Reinforcements, for the script of a game mode with <Direct_Control>: a battle the player fights as one
// of the units. Each team has a number of reinforcements, shown on the screen; a team at zero gets no more. The battle
// says when a unit falls or a replacement arrives (On_Casualty, On_Reinforced) and the script decides what it costs. It
// also sets how many units a side may have, which ones it may send and what a hero asks (forcerules.js).

// On land the numbers belong to the soldier's battle (shooter.js). In a conquest they are the companies that came.
const landReserves = shooter => ({
  // a benchmark is fought without end
  get: player => (shooter.benchN ? Infinity : (shooter.tickets?.[player.id] ?? 0)),
  start: () => (shooter.tickets ? shooter.ticketStart : 0),
  set: (player, amount) => shooter.grantTickets(player.id, amount),
  take: (player, amount) => shooter.spend(player.id, amount, shooter.casualty),
  closed: player => !!shooter.world.planetary?.cutOff(player.id),
  forces: player => shooter.standing(player.id),
  arriving: player => shooter.arriving(player.id),
  fleetValue: () => 0,
  vehiclePower: player => shooter.vehiclePower(player.id),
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
  start: player => director.started.get(player.team) ?? 0,
  set: (player, amount) => director.grant(player.team, amount),
  take: (player, amount) => director.grant(player.team, director.reserve(player.team) - amount),
  closed: () => false,
  forces: player => director.flying(player.team),
  arriving: () => false,
  fleetValue: player => director.fleetValue(player.team),
  vehiclePower: () => 0,
  companyLives() {},
  lastStand() {}
});

export const forceRulesOf = scripts => (scripts.land ? scripts.world.w : scripts.world).forceRules;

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
  const rules = () => {
    const found = forceRulesOf(scripts);
    if (!found) throw new Error('Reinforcements needs a battle with Direct_Control');
    return found;
  };
  // whose limit it is: a player's side on land, a whole team in space; without a player, everyone's
  const ownerOf = player => (player === undefined ? undefined : scripts.land ? playerOf(player).id : playerOf(player).team.id);
  const share = value => Math.min(1, Math.max(0, +value || 0));
  const amountOf = value => Math.max(0, Math.round(+value) || 0);
  return {
    __wrap: true,
    __name: 'Reinforcements',
    Get: player => reserves().get(playerOf(player)),
    // the most a team has had, to tell when it runs low
    Get_Start: player => reserves().start(playerOf(player)),
    Set: (player, amount) => reserves().set(playerOf(player), amountOf(amount)),
    Take: (player, amount) => reserves().take(playerOf(player), amountOf(amount)),
    Are_Cut_Off: player => reserves().closed(playerOf(player)),
    Count_Forces: player => reserves().forces(playerOf(player)),
    Are_Arriving: player => reserves().arriving(playerOf(player)),
    Set_Lives_Per_Soldier: lives => reserves().companyLives(Math.max(0, +lives || 0)),
    Set_Last_Stand: on => reserves().lastStand(!!on),
    // how many units of a kind a side may have; a negative number is no limit
    Get_Limit: (kind, player) => rules().limit(String(kind), ownerOf(player)),
    Set_Limit: (kind, amount, player) => rules().setLimit(String(kind), +amount || 0, ownerOf(player)),
    // whether losses are replaced with a unit and players can choose it
    Set_Available: (type, on, player) => rules().setAvailable(String(type?.__type?.name ?? type), !!on, ownerOf(player)),
    // the build cost of the warships a team has
    Get_Fleet_Value: player => reserves().fleetValue(playerOf(player)),
    // the combat power of the vehicles a land team has, for each of its players
    Get_Vehicle_Power: player => reserves().vehiclePower(playerOf(player)),
    // the points a player needs for a hero, and the shares of its health a hero loses every second and gains by a kill
    Set_Hero_Cost: points => {
      rules().hero.points = amountOf(points);
    },
    Set_Hero_Health: (drain, regain) => Object.assign(rules().hero, { drain: share(drain), regain: share(regain) }) && undefined,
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
