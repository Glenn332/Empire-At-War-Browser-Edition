// The Lua object Pilot, for the script of a mode with <Direct_Control> in space: what the person at this computer does in
// their craft, which of their controls work, and which craft they sit in. For training and missions of one player. In a
// multiplayer battle the script runs on the host's computer, so there it is the host.
import { db } from '../gamedata.js';
import { abilitiesOfSquadron } from './abilities.js';
import { pilotName } from './abilitytext.js';
import { FLIGHT_ACTIONS } from './flightkeys.js';
import { wingOf } from './flightreturn.js';
import { AIM, codeOf, PilotWatch } from './pilotwatch.js';
import { asNumber } from './scriptdisplay.js';
import { spaceHullHealth } from './sim.js';
import { ORDERS } from './wingorders.js';

const S_FOILS = 'SPOILER_LOCK';
const DEGREES = 180 / Math.PI;
const listOf = value => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : value === undefined || value === null ? [] : [value]);

// The controls a script names: actions of <Flight_Keys>, Aim, or All.
function controlsIn(names) {
  const known = [AIM, ...Object.keys(FLIGHT_ACTIONS)];
  return listOf(names).flatMap(name => {
    if (/^all$/i.test(name)) return known;
    const found = known.find(action => action.toLowerCase() === String(name).toLowerCase());
    if (!found) throw new Error(`${name} is no control (All, ${known.join(', ')})`);
    return [found];
  });
}

const abilityRow = def => ({
  Kind: def.kind,
  Name: pilotName(def),
  Seconds: Number.isFinite(def.duration) ? def.duration : 0,
  Recharge: def.recharge || 0,
  Needs_Target: def.target === 'unit',
  Is_S_Foils: def.kind === S_FOILS
});

export function craftRow(type, heroes) {
  const craft = db.type(type.list('Squadron_Units')[0] || '') || type;
  return { Hull: spaceHullHealth(craft, 0), Shield: craft.num('Shield_Points', 0), Speed: craft.num('Max_Speed', 0), Abilities: abilitiesOfSquadron(type, craft, heroes).map(abilityRow) };
}

function sFoilsOf(craft) {
  const foils = craft.abilities?.find(({ def }) => def.kind === S_FOILS);
  return foils ? (foils.active ? 'Closed' : 'Open') : undefined;
}

// What the pilot does now; only Is_Flying and Pauses without a craft.
export function pilotState(shooter, watch, wrap) {
  const { me, ent, target, wingOrders, alternate, armedLaunchers } = shooter,
    state = { Is_Flying: shooter.state === 'fly' && !!me && !me.dead, Is_In_Scene: shooter.scenes.isOn, Has_Pad: shooter.pad.active, Is_In_Headset: !!shooter.r?.headset, Pauses: watch.pauses, Shots: shooter.stats.shots, Hits: shooter.stats.hits, On_Target: watch.onTarget };
  if (!state.Is_Flying) return state;
  return {
    ...state,
    Unit: wrap(ent),
    X: me.x,
    Y: me.y,
    Z: me.z || 0,
    Facing: (me.heading || 0) * DEGREES,
    Throttle: shooter.throttle,
    Is_In_Cockpit: !!shooter.cockpit?.wanted && !!shooter.cockpit.cockpit,
    Heat: shooter.control.Gun_Heat > 0 ? shooter.gunHeat.heat : 1 - shooter.energy,
    Turned: { ...watch.turned },
    Rolled: { ...watch.rolled },
    Boosted: watch.boosted,
    Is_Levelling: !!shooter.levelling,
    S_Foils: sFoilsOf(ent),
    Target: target && !target.dead ? wrap(target.squad || target) : undefined,
    Hardpoint: target && !target.dead && shooter.sub >= 0 ? shooter.sub + 1 : undefined,
    Is_Locked: !!shooter.locked,
    Weapon: armedLaunchers.length ? { Left: Math.floor(shooter.ammo), Most: shooter.ammoMax, Fired: watch.weaponsFired, Needs_Lock: !!armedLaunchers[0].homing && shooter.needsLock(armedLaunchers[0]) } : undefined,
    Strong_Shot: alternate.kind,
    Strong_Shots: watch.strongShots,
    Wingmen: Object.values(wingOf(shooter)).flat().length,
    Wing_Order: wingOrders.order,
    Wing_Formation: wingOrders.formation,
    Wing_Spacing: wingOrders.spacing,
    Abilities: (ent.abilities || []).map(({ def, active, cooldown }) => ({ ...abilityRow(def), Is_Active: !!active, Wait: Math.max(0, cooldown || 0) }))
  };
}

export function pilotObject(scripts) {
  const { world, game } = scripts;
  const flown = () => {
    if (scripts.land || !game.spaceShooter) throw new Error('Pilot needs a battle in space with Direct_Control');
    if (game.spaceShooter.net?.isPageless)
      throw new Error('Pilot, except for Recall and Get_Craft, does not work in a mode with Battle_Thread');
    return game.spaceShooter;
  };
  const watch = () => {
    const shooter = flown();
    return (shooter.pilotWatch ||= new PilotWatch(shooter));
  };
  const typeOf = value => {
    const type = value?.__type || db.type(String(value ?? ''));
    if (!type) throw new Error('Pilot.Get_Craft: there is no such type');
    return type;
  };
  return {
    __wrap: true,
    __name: 'Pilot',
    Get_State: () => pilotState(flown(), watch(), unit => scripts.wrap(unit)),
    // how often the pilot has used one of the controls of <Flight_Keys>
    Get_Uses: control => controlsIn(control).reduce((sum, name) => sum + watch().usesOf(codeOf(name)), 0),
    // these controls do nothing until they are unlocked
    Lock_Controls: controls => watch().lock(controlsIn(controls ?? 'All')),
    Unlock_Controls: controls => watch().unlock(controlsIn(controls ?? 'All')),
    // seats the pilot in a craft of their side at once, whatever they fly now; true when they fly it
    Take: craft => {
      const shooter = flown(),
        entity = craft?.__entity,
        unit = entity?.isSquad ? entity.fighters[0] : entity;
      if (!unit?.isFighter || unit.player !== game.human) throw new Error('Pilot.Take needs a craft of the pilot\'s own side');
      if (unit.dead || unit.hyper || !/^(fly|deploy|dead)$/.test(shooter.state)) return false;
      if (shooter.scenes.isOn) return false;
      shooter.release();
      // (each craft of a squadron flies on its own in these battles, and the nearest become the pilot's wingmen)
      if (entity.isSquad && entity.fighters.length > 1) world.splitSquad(entity);
      shooter.take(unit.squad || entity);
      return true;
    },
    // the pilot leaves the craft, which stays in the battle, for the deploy screen
    // person: the number of a player who joined, as On_Flight_Key gives it; 0 or nothing for the one at this computer
    Recall: person => {
      const { net } = game.spaceShooter || {};
      if (person > 0 || net?.isPageless) return net?.recall?.(person || 0);
      const shooter = flown();
      if (shooter.me) shooter.leave();
      else if (shooter.state === 'dead') shooter.openDeploy();
    },
    // where the craft goes back to when the pilot has been outside the battle for too long, instead of being lost; nil: it is
    Set_Return: (where, facing) => {
      const place = where ? scripts.at(where) : null;
      flown().returnPlace = place && { x: place.x, y: place.y, z: place.z || 0, heading: asNumber(facing) / DEGREES };
    },
    Rearm: amount => flown().rearm(Math.max(0, asNumber(amount, 99))),
    // the craft mends this share of its hull over so many seconds; false when it is whole or already at it
    // person: as for Recall
    Repair: (hull, seconds, person) => flown().repairShips.mend(asNumber(person, 0), Math.min(1, Math.max(0, asNumber(hull, 0))), Math.min(120, Math.max(0.2, asNumber(seconds, 1)))),
    // an order of the rule Wing_Orders, without a word on the screen
    Order_Wing: order => {
      const name = Object.keys(ORDERS).find(known => known.toLowerCase() === String(order).toLowerCase());
      if (!name) throw new Error(`${order} is no order (${Object.keys(ORDERS).join(', ')})`);
      const shooter = flown();
      shooter.wingOrders.order = name;
      shooter.wingChanged();
    },
    // the wingmen fly along and do not shoot
    Hold_Wing_Fire: hold => {
      const { fighters, flight } = wingOf(flown());
      for (const fighter of [...fighters, ...flight.flatMap(mate => mate.fighters)]) fighter.holdFire = hold !== false;
    },
    // takes the rest of the pilot's squadron out of the battle, which is no loss
    Dismiss_Wingmen: () => {
      const shooter = flown(),
        { fighters, flight } = wingOf(shooter);
      for (const mate of [...flight]) {
        shooter.director.release(mate);
        fighters.push(...mate.fighters.splice(0));
        mate.dead = true;
      }
      for (const fighter of fighters) world.removeUnit(fighter);
      if (shooter.sq) shooter.sq.fighters = shooter.sq.fighters.filter(fighter => fighter === shooter.me);
      world.recountPop();
    },
    // the hull, shield, speed and abilities of a type of craft
    Get_Craft: type => craftRow(typeOf(type), world.pilotAbilities),
    __missing: scripts.absent('Pilot')
  };
}
