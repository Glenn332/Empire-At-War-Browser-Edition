// The Lua object Ships of battle scripts: single ships of a battle in space (shipcontrol.js does the work).
import { db } from '../gamedata.js';
import { canChangeHands, capture, fixToHull, flyToHull, isLeaving, isSingleShip, launchCraft, restrict } from './shipcontrol.js';
import { SIDES, sideFacing, sideShare } from './shieldsides.js';
import { asNumber } from './scriptdisplay.js';

const nameOfClass = sizeClass => sizeClass.charAt(0) + sizeClass.slice(1).toLowerCase();
const numbersOf = list => (list && typeof list === 'object' ? Object.values(list) : []).map(number => Math.trunc(number) - 1).filter(number => number >= 0);

export function shipsObject(scripts) {
  const { world } = scripts;
  const shipOf = object => {
    const ship = object?.__entity;
    if (scripts.land || !isSingleShip(ship)) throw new Error('Ships needs a single ship of a battle in space');
    return ship;
  };
  const placeOf = what => {
    const place = scripts.at(what);
    if (!place) throw new Error('Ships needs a unit or a position');
    return place;
  };
  const playerOf = player => {
    if (!player?.__player) throw new Error('Ships needs a player of this battle');
    return player.__player;
  };
  const typeOf = value => value?.__type || db.type(String(value ?? ''));
  const sideTo = (ship, what) => {
    const { x, y } = placeOf(what);
    return sideFacing(ship, x, y);
  };
  return {
    __wrap: true,
    __name: 'Ships',
    // the ships of a player, or only those with a tag in their XML
    Get_All: (player, tag) =>
      scripts.land
        ? []
        : world.units
            .filter(unit => !unit.dead && isSingleShip(unit) && (!player || scripts.owner(unit) === playerOf(player)) && (tag === undefined || unit.type.has(String(tag))))
            .map(unit => scripts.wrap(unit)),
    Is_Single: unit => !scripts.land && isSingleShip(unit?.__entity),
    Get_Class: ship => nameOfClass(shipOf(ship).sizeClass),
    Get_Number: (ship, tag, usual) => shipOf(ship).type.num(String(tag), asNumber(usual)),
    Get_Flag: (ship, tag) => shipOf(ship).type.bool(String(tag)),
    Get_Full_Health: ship => shipOf(ship).maxHealth,
    Get_Hardpoints: ship => {
      const unit = shipOf(ship),
        place = {};
      return unit.hardpoints.map((hardpoint, index) => {
        hardpoint.worldPos(place);
        return {
          Number: index + 1,
          Kind: hardpoint.kind,
          Is_Weapon: !!hardpoint.isWeapon,
          Is_Working: !!hardpoint.alive,
          Side: SIDES[sideFacing(unit, place.x, place.y)],
          Full_Health: hardpoint.destroyable ? hardpoint.maxHealth : 0,
          Position: scripts.pos(place.x, place.y, place.z)
        };
      });
    },
    // the side of a ship that faces something, and what is left of the shield there
    Get_Side: (ship, what) => SIDES[sideTo(shipOf(ship), what)],
    Get_Shield_Towards: (ship, what) => {
      const unit = shipOf(ship);
      if (!(unit.maxShield > 0)) return 0;
      return unit.shieldSides ? sideShare(unit, sideTo(unit, what)) : unit.shield / unit.maxShield;
    },
    Is_Leaving: ship => isLeaving(shipOf(ship)),
    Can_Change_Hands: ship => canChangeHands(shipOf(ship)),
    // craft that only the script moves
    Launch: (type, ship, aside) => {
      const wanted = typeOf(type);
      if (!wanted) throw new Error('Ships.Launch: there is no such type');
      const craft = launchCraft(world, wanted, shipOf(ship), asNumber(aside));
      return craft ? scripts.wrap(craft) : undefined;
    },
    Fly_To: (craft, ship, speed) => flyToHull(world, shipOf(craft), shipOf(ship), Math.max(0, asNumber(speed))),
    Is_At_Hull: craft => !!shipOf(craft).course?.atHull,
    Attach: (craft, ship) => fixToHull(world, shipOf(craft), shipOf(ship)),
    Restrict: (ship, limits) => {
      const unit = shipOf(ship);
      if (!limits || typeof limits !== 'object') return restrict(world, unit, null);
      restrict(world, unit, {
        held: limits.Held === true,
        silent: numbersOf(limits.Silent),
        fireRate: Math.min(1, Math.max(0, asNumber(limits.Fire_Rate, 1))),
        noShield: limits.Shield === false,
        noLaunches: limits.Launches === false,
        noAbilities: limits.Abilities === false
      });
    },
    Capture: (ship, player) => {
      const unit = shipOf(ship);
      if (!canChangeHands(unit)) return undefined;
      const taken = capture(world, unit, playerOf(player));
      if (taken.unitName) scripts.game.unitNamed?.(taken, taken.unitName);
      return scripts.wrap(taken);
    },
    Destroy: (ship, player) => world.kill(shipOf(ship), player ? playerOf(player) : null),
    __missing: scripts.absent('Ships')
  };
}
