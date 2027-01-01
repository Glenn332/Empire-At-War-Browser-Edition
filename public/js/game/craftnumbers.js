// Fighters and bombers with numbers of the mode instead of those of their game (Control.Set_Craft): hull, shields,
// speed, turning, guns and missiles, so that craft of every mod can play alike. A type nobody gave numbers, and every
// value that is left out, stays as the game has it.
import { db } from '../gamedata.js';

// Every number as [least, most]. Distances are units, times seconds, angles degrees.
export const CRAFT_NUMBERS = {
  Hull: [1, 1000000],
  Shield: [0, 1000000],
  Shield_Refill: [0, 100000], // points a second
  Speed: [10, 2000], // at full throttle
  Turning: [1, 720], // a second
  Pickup: [0.2, 60], // seconds from its slowest to its full speed (craftpickup.js)
  Boost_Size: [0.05, 20], // how many times the usual boost it holds, for a person
  Cruise: [1, 3], // how many times that speed it cruises at, with the rule Cruise_Speed; 1: it does not
  // what one shot does to another craft, whatever armor it has, and the time between two shots of all its guns together
  Gun_Damage: [0.01, 100000],
  Gun_Delay: [0.03, 60],
  Gun_Range: [100, 10000],
  Linked: [1, 4], // bolts that leave together
  // how many it carries, 0 for none; what one does to a ship before its armor, and to a craft; and the time between two
  Missiles: [0, 99],
  Missile_Damage: [0.01, 100000],
  Missile_Damage_To_Craft: [0.01, 100000],
  Missile_Delay: [0.1, 600],
  // the share of hull and shield that everybody in the squadron but its leader has
  Wingmen: [0.01, 1],
  Squadron: [1, 24] // how many fly in one
};
const MOST_CRAFT = 256;

const within = (value, [least, most]) => Math.min(most, Math.max(least, value));

// The numbers in a table of a script or in a message of the host; null when there are none.
export function craftNumbersFrom(values) {
  const numbers = {};
  for (const [name, limits] of Object.entries(CRAFT_NUMBERS)) if (Number.isFinite(values?.[name])) numbers[name] = within(values[name], limits);
  for (const name of ['Linked', 'Squadron']) if (numbers[name]) numbers[name] = Math.round(numbers[name]);
  // what a craft without missiles of its own fires
  if (values?.Missile_Shot) numbers.Missile_Shot = String(values.Missile_Shot).slice(0, 100);
  return Object.keys(numbers).length ? numbers : null;
}

export class CraftNumbers {
  constructor() {
    this.byType = new Map();
    this.version = 0;
  }

  set(type, values) {
    this.version++;
    const numbers = craftNumbersFrom(values);
    if (!numbers) return this.byType.delete(type);
    if (this.byType.size >= MOST_CRAFT && !this.byType.has(type)) throw new Error(`No more than ${MOST_CRAFT} types of craft can have numbers`);
    this.byType.set(type, numbers);
    return true;
  }

  // The numbers of a craft: those of its squadron go before its own.
  of(craft) {
    if (!this.byType.size) return null;
    return this.byType.get(craft.squad?.type.name) || this.byType.get(craft.type.name) || null;
  }

  // The same for a type of craft or squadron.
  ofType(type) {
    return this.byType.get(type.name) || null;
  }

  // The craft of a squadron by name: as many as its numbers say, more of the last one where the game has fewer.
  membersOf(type) {
    const members = type.list('Squadron_Units'),
      wanted = (members.length && this.byType.get(type.name)?.Squadron) || members.length;
    return Array.from({ length: wanted }, (_, i) => members[Math.min(i, members.length - 1)]);
  }

  netRows() {
    return [...this.byType];
  }

  takeNet(rows) {
    this.version++;
    this.byType = new Map(
      (Array.isArray(rows) ? rows : []).filter(row => Array.isArray(row) && typeof row[0] === 'string').slice(0, MOST_CRAFT)
        .map(([type, values]) => [type, craftNumbersFrom(values)]).filter(([, numbers]) => numbers)
    );
  }
}

// What the game itself gives a type of craft or the first of a squadron, in the same words.
export function ownNumbersOf(type) {
  const craft = db.type(type.list('Squadron_Units')[0] || '') || type;
  return {
    Hull: craft.num('Tactical_Health', 0) * db.constants.num('Object_Max_Health_Multiplier_Space', 1),
    Shield: craft.num('Shield_Points', 0),
    Shield_Refill: craft.num('Shield_Refresh_Rate', 0) / db.constants.num('ShieldRechargeIntervalInSecs', 3)
  };
}
