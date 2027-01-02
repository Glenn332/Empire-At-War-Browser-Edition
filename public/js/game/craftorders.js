// What a mode's script orders for single craft and ships, whoever flies them: to stand still, which of its weapons
// a craft may use, and how fast it flies for a while. The rules of the mode (controlrules.js) keep it by the number each has
// in the battle and send it on with everything else, since the page of a player who joined flies that player's craft
// itself. The side that runs the battle checks what such a page then says.

import { addStatus, refreshMods } from './abilities.js';
import { isHoming, isMissile } from './craftcommander.js';
import { needsLock } from './locksight.js';
import { contactFrom, contactValues } from './watercontact.js';

export const WEAPONS = ['Guns', 'Missiles', 'Lock', 'Strong_Shot', 'Countermeasures', 'Abilities'];
const PACE = 'MODE_PACE';
const LEAST_PACE = 0.05;
const MOST_PACE = 4;
const NOTHING = {};
const craftIn = entity => (entity.isSquad ? entity.fighters : [entity]);

// Whether the mode's script lets a craft fire this shot. isStrong: it is that of all its guns together (alternatefire.js)
export function mayFire({ orders, values }, id, proj, isStrong = false) {
  if (!orders.rows.size) return true;
  if (isStrong) return orders.allows(id, 'Strong_Shot');
  if (!isMissile(proj)) return orders.allows(id, 'Guns');
  return orders.allows(id, 'Missiles') && (orders.allows(id, 'Lock') || !isHoming(proj) || !needsLock(values, proj));
}

// Missiles a script gave or took while nobody flew the craft: they count from its full load, when somebody sits down.
export function keepRearm(unit, number) {
  (unit.rearms ||= []).push(number);
}

export function takeRearms(unit) {
  const { rearms = [] } = unit;
  if (rearms.length) unit.rearms = undefined;
  return rearms;
}

const paceOf = value => Math.min(MOST_PACE, Math.max(LEAST_PACE, value));
const paceFrom = row =>
  Array.isArray(row) && row.length >= 3 && row.every(Number.isFinite)
    ? { speed: paceOf(row[0]), turn: paceOf(row[1]), until: row[2], cruises: row[3] !== 0 }
    : undefined;

// (Ships turn by their own rate alone, whatever a status says.)
function turnShip(unit, share) {
  if (unit.isFighter || share === (unit.turnShare ?? 1)) return;
  unit.turnRate *= share / (unit.turnShare ?? 1);
  unit.turnShare = share;
}

// Lets a craft fly at this pace from now on; without one at its own again.
export function fly(world, unit, pace) {
  unit.statuses = unit.statuses.filter(({ kind }) => kind !== PACE);
  const left = pace?.until ? pace.until - world.time : Infinity;
  turnShip(unit, pace && left > 0 ? pace.turn : 1);
  if (pace && left > 0) addStatus(world, unit, { kind: PACE, source: null, dur: left, speed: pace.speed, turn: pace.turn });
  else refreshMods(unit);
}

export class CraftOrders {
  constructor(changed) {
    this.changed = changed;
    // by number: { unit, held, off, pace, safe, water }, the unit only where the battle runs
    this.rows = new Map();
  }

  of(id) {
    return (this.rows.size && this.rows.get(id)) || NOTHING;
  }

  holds(id) {
    return !!this.of(id).held;
  }

  // Whether a craft may use one of WEAPONS now.
  allows(id, weapon) {
    const { held, off } = this.of(id);
    return !held && !off?.includes(weapon);
  }

  // entity: a craft, a ship or a squadron with all its craft; valuesOf: what changes in the row of each
  give(entity, valuesOf) {
    for (const unit of craftIn(entity)) {
      const row = { ...this.of(unit.id), ...valuesOf(this.of(unit.id)), unit };
      if (row.held || row.off?.length || row.pace || row.safe || row.water) this.rows.set(unit.id, row);
      else this.rows.delete(unit.id);
    }
    this.changed();
  }

  hold(entity, on) {
    for (const unit of craftIn(entity)) unit.standsStill = on;
    this.give(entity, () => ({ held: on }));
  }

  // Whether it may use each of WEAPONS, by name.
  weaponsOf(id) {
    return Object.fromEntries(WEAPONS.map(name => [name, this.allows(id, name)]));
  }

  // values: true or false by the names of WEAPONS; the others stay as they are
  setWeapons(entity, values) {
    for (const name of Object.keys(values))
      if (!WEAPONS.includes(name)) throw new Error(`${name} is not among the weapons of a craft (${WEAPONS.join(', ')})`);
    this.give(entity, ({ off = [] }) => ({ off: WEAPONS.filter(name => (name in values ? values[name] === false : off.includes(name))) }));
  }

  mayCruise(id, time) {
    const { pace } = this.of(id);
    return !pace || pace.cruises || (pace.until > 0 && pace.until <= time);
  }

  // Nothing harms it until that time of the battle.
  shelter(entity, until) {
    this.give(entity, () => ({ safe: until }));
  }

  isSafe(id, time) {
    return this.of(id).safe > time;
  }

  // What water does to it (watercontact.js): values, or null for what the map says.
  setWater(entity, values) {
    const water = values && contactFrom(values);
    if (values && !water) throw new Error(`Control.Set_Water_Contact: ${values.Does} is not known`);
    this.give(entity, () => ({ water: water || undefined }));
  }

  // values: { Speed, Turning } as shares, Cruise and Seconds, without which it lasts; false to end it
  setPace(world, entity, values) {
    const { Speed = 1, Turning = 1, Cruise, Seconds } = values || {},
      pace = values && {
        speed: paceOf(Speed),
        turn: paceOf(Turning),
        until: Seconds === undefined ? 0 : world.time + Math.max(0, Seconds),
        cruises: Cruise !== false
      };
    this.give(entity, () => ({ pace: pace || undefined }));
    for (const unit of craftIn(entity)) fly(world, unit, pace);
  }

  paceOf(id, time) {
    const { pace } = this.of(id);
    if (!pace || (pace.until && pace.until <= time)) return undefined;
    return {
      Speed: pace.speed,
      Turning: pace.turn,
      Seconds: pace.until ? pace.until - time : undefined,
      ...(!pace.cruises && { Cruise: false })
    };
  }

  // Forgets the craft that are lost and what has run out.
  step(time) {
    for (const [id, row] of this.rows) {
      const { unit, held, off, pace, safe, water } = row;
      if (pace?.until && pace.until <= time) {
        row.pace = undefined;
        if (unit) turnShip(unit, 1);
      }
      if (safe <= time) row.safe = undefined;
      if (unit?.dead || !(held || off?.length || row.pace || row.safe || water)) this.rows.delete(id);
    }
  }

  netRows() {
    return [...this.rows].map(([id, { held, off = [], pace, safe, water }]) => [
      id,
      {
        H: held ? 1 : 0,
        W: off,
        ...(pace && { P: [pace.speed, pace.turn, pace.until, ...(pace.cruises ? [] : [0])] }),
        ...(safe && { S: safe }),
        ...(water && { T: contactValues(water) })
      }
    ]);
  }

  takeNet(rows) {
    this.rows = new Map(
      (Array.isArray(rows) ? rows : [])
        .filter(row => Array.isArray(row) && Number.isInteger(row[0]) && row[1] && typeof row[1] === 'object')
        .map(([id, { H, W, P, S, T }]) => [
          id,
          {
            held: H === 1,
            off: Array.isArray(W) ? WEAPONS.filter(name => W.includes(name)) : [],
            pace: paceFrom(P),
            safe: Number.isFinite(S) ? S : undefined,
            water: (T && typeof T === 'object' && contactFrom(T)) || undefined
          }
        ])
    );
  }
}
