// The Lua object Orders, for the script of a game mode with <Direct_Control>: what the squads, flights and warships
// nobody plays do next. Every few seconds the battle describes itself to the script (On_Command_Squads on land,
// On_Command_Flights and On_Command_Warships in space) and the script answers with these orders. The game keeps the
// walking, flying, aiming and cover to itself. An order holds until the script gives another.

const idOf = value => +(value?.Id ?? value);

export function ordersObject(scripts) {
  const command = () => {
    const { shooter, spaceShooter } = scripts.game,
      found = scripts.land ? shooter?.tactics?.command : spaceShooter?.director;
    if (!found) throw new Error('Orders needs a battle with Direct_Control');
    return found;
  };
  const squads = name => {
    if (!scripts.land) throw new Error(`Orders.${name} is for the squads of a land battle`);
    return command();
  };
  const ships = name => {
    if (scripts.land) throw new Error(`Orders.${name} is for the flights and warships of a space battle`);
    return command();
  };
  return {
    __wrap: true,
    __name: 'Orders',
    // land: a squad and a point or contact of the battle the script was told about
    Attack_Point: (squad, point) => squads('Attack_Point').order(idOf(squad), 'attack', idOf(point)),
    Defend_Point: (squad, point) => squads('Defend_Point').order(idOf(squad), 'defend', idOf(point)),
    Hunt: (squad, contact) => squads('Hunt').order(idOf(squad), 'hunt', idOf(contact)),
    Advance: squad => squads('Advance').order(idOf(squad), 'push'),
    // where a side's next soldiers arrive: the place of its own nearest to this point; without one, any of its places
    Set_Rally_Point: (player, point) => {
      if (!player?.__player) throw new Error('Orders.Set_Rally_Point needs a player of this battle');
      squads('Set_Rally_Point').rally(player.__player.id, idOf(point));
    },
    // space: a flight or a group of warships, and a target of the battle the script was told about
    Attack: (group, target) => ships('Attack').orderAttack(idOf(group), idOf(target)),
    Attack_Move: (group, x, y) => ships('Attack_Move').orderMove(idOf(group), +x, +y),
    // one warship of a group turns on a target at once
    Turn_On: (ship, target) => ships('Turn_On').orderShip(idOf(ship), idOf(target)),
    __missing: scripts.absent('Orders')
  };
}
