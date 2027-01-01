// How well computer pilots fly in a mode with <Computer_Pilots>: the name of a file in Data/XML/Pilots with a level for
// each difficulty. The mode's script says which level a player's craft fly at (Control.Set_Pilots). Without a file the
// squadrons fly as they always do.
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';

// Every value of a level as [when it is left out (null: as another value says), least, most]. Times are seconds,
// distances units, shares are of 1.
export const PILOT_VALUES = {
  Reaction: [1, 0, 20], // an enemy behind it this long is noticed
  Turn: [0.9, 0.2, 1.5], // the share of its turn rate it uses in a fight
  Aim_Delay: [0.15, 0, 5], // between two looks at where its target will be
  Telegraph: [0.1, 0, 5], // the target is in its sights this long before it fires
  Sights: [9, 1, 45], // half the angle it fires within, in degrees
  Fire_Delay: [1, 0.2, 5], // factor for the pause between its shots
  Craft_Aim_Error: [0, 0, 5], // how far it misjudges where a craft without a person will be, as a share of its way there
  Shot_Spread: [1, 0, 5], // factor for the spread of its shots at a person
  // where guns run hot, how hot it lets its own get before it rests them; 1: until they overheat, 0: its guns stay cool
  Gun_Rest: [0, 0, 1],
  Evade_Pause: [4.6, 0, 60], // between two evasions
  Brake: [0.72, 0.3, 1], // the share of its speed it brakes to; above 0.75 it never lets a pursuer fly past
  Surge: [1.1, 0.8, 1.4],
  Jink_Time: [2, 0, 20], // between two turns of an evasion; 0: one clean turn
  Break_Away: [1, 0, 5], // factor for how long it flies on after a pass
  Judgement: [0.6, 0, 1], // how far it picks its evasion by the two craft
  Adapt_Time: [2, 0.2, 60], // an evasion that fails this long is dropped for another
  Break_Curve: [0, 0, 2], // how fast it goes on turning after a pass, in radians a second
  Run_Weave: [1, 0, 3], // factor for how far it swings to either side while it runs from a pursuer
  Run_Turn_Time: [1.1, 0.2, 20], // about so long between two of those swings
  Corkscrew: [0, 0, 300], // how wide it winds round its course while it jinks or flies from a missile
  Missile_Sight: [560, 0, 5000],
  Missile_Dodge: [0.6, 0, 1], // the chance that it breaks away from a missile it sees
  Missile_Dodge_Turn: [1.2, 0.3, 2], // the share of its turn rate it uses for that
  // missiles and torpedoes: the chance to fire at a craft it has lined up, for fighters and for bombers, factors for the
  // wait until the next (Bomber_Missile_Pause also, for a bomber that fired at a craft), and from how far off it fires
  Missile_Chance: [1, 0, 1],
  Bomber_Missile_Chance: [1, 0, 1],
  Missile_Pause: [1, 0.2, 20],
  Bomber_Missile_Pause: [1, 0.2, 20],
  Missile_Pause_Random: [0, 0, 60], // up to so many seconds more, another time after each
  Wingman_Missile_Chance: [1, 0, 1], // instead, for the wingmen of a person
  Missile_First: [0, 0, 60], // seconds until its first
  Missile_Least: [0, 0, 3000],
  Missile_Reach: [0, 0, 20000], // from how far off, when that is farther than its launcher reaches
  // missiles of one side after the same craft at once (0: any number), and the seconds between two of them
  Missiles_On_Craft: [0, 0, 50],
  Missile_Gap_On_Craft: [0, 0, 60],
  Missiles_On_Person: [0, 0, 50],
  Missile_Gap_On_Person: [0, 0, 60],
  Torpedo_Least: [0, 0, 3000],
  // a bomber sent at a ship: seconds it flies on after each run before it turns round for the next (0: it attacks as in
  // every battle), and how far it swings to either side with an enemy behind it
  Run_Break: [0, 0, 20],
  Run_Swing: [0, 0, 2000],
  Help_Reaction: [0.9, 0, 20], // until it turns on whoever attacks its wingman
  Finish_Target: [0, 0, 60], // it stays with an enemy it has before its guns for so long before it helps a friend
  Help_Any_Friend: [0, 0, 1], // the chance that it goes after an enemy who hunts a friend while nobody is after that one
  Teamwork: [0.5, 0, 1], // the chance to come at a shared target from the side
  Drag: [0.4, 0, 1], // the chance to lead a pursuer past the guns of a friend
  Hunt_Strays: [0.5, 0, 1], // how much it prefers enemies who are alone or damaged
  Retreat_Odds: [2.5, 1, 100], // badly hurt, it falls back when this many times outnumbered
  Boost: [0.5, 0, 1], // the chance to boost when that helps
  Ability_Chance: [0.6, 0, 1], // the chance that it uses an ability of <Pilot_Abilities> when it could help, twice a second
  Most_On_Craft: [0, 0, 50], // how many go after one craft, whoever flies it; 0: any number
  Most_On_Person: [2, 1, 50], // how many go after one person
  Most_On_Person_With_Friends: [2, 1, 50],
  // against a craft flown by a person: shares of its speed and turning, and how it lets itself be chased
  Person_Speed: [1, 0.3, 1.5],
  Person_Hit_Speed: [null, 0.3, 1.5], // instead of Person_Speed, just after it was hit
  Person_Craft_Speed: [0, 0, 3], // and never faster than this share of the top speed of the person's craft; 0: no matter
  Person_Boost: [null, 0, 1], // instead of Boost
  Person_Turn: [1, 0.2, 1.5],
  Person_Lead: [1, 0, 1], // how much of the person's own motion its shots are aimed ahead by
  Person_Break_Away: [1, 0, 5],
  Chase_Gap: [0, 0, 3000], // how far ahead of the person it tries to stay; 0: it does not care
  Chase_Turn: [0, 0, 1], // how hard it turns when it gets away in long slow turns; 0: it never does
  Chase_Time: [4, 0, 60],
  // over land: how near the ground and what stands on it it flies when it goes low, and how often it looks for cover there
  Ground_Room: [45, 5, 500],
  Cover: [0, 0, 1],
  Ways: [0.5, 0, 1], // the chance that it takes a way of the land (groundways.js) when one helps
  Foresight: [0, 0, 4], // it looks this many seconds ahead along the way it really flies, and for a way round (groundforesight.js)
  // on a course of the mode's script (pilotcourse.js): how far it goes to the inside of the bends, how much of its turning it
  // plans them with (more than 1 is too fast for them), and how far off it can be at a point, as a share of the room there: with more than 1 it
  // misses some, and comes round again
  Course_Line: [0.6, 0, 1],
  Course_Pace: [0.8, 0.2, 1.4],
  Course_Error: [0, 0, 3],
  Chase_Blindness: [0, 0, 1.5] // so many seconds later it sees what is in its way there while it is close behind an enemy
};

const within = (value, [standard, least, most]) => (Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : standard);

function readLevel(node, base) {
  const level = { ...base };
  for (const [name, limits] of Object.entries(PILOT_VALUES)) {
    const text = node.val(name);
    if (text) level[name] = within(parseFloat(text), limits);
    else level[name] ??= limits[0];
  }
  return level;
}

// The levels by name in capitals. Like="Hard" starts a level from an earlier one.
export function readPilotLevels(text) {
  const root = parseXML(text).child('Computer_Pilots');
  if (!root) return null;
  const levels = new Map();
  for (const node of root.all('Level')) {
    const name = (node.attrs.Name || '').trim().toUpperCase();
    if (name) levels.set(name, readLevel(node, levels.get((node.attrs.Like || '').trim().toUpperCase())));
  }
  return levels.size ? levels : null;
}

export async function loadPilotLevels(mode) {
  const file = (mode?.computerPilots || '').replace(/\.xml$/i, '');
  if (!/^[\w -]+$/.test(file)) return null;
  const text = await fetchText(`DATA/XML/PILOTS/${file.toUpperCase()}.XML`).catch(() => null),
    levels = text && readPilotLevels(text);
  if (!levels) console.warn(`Computer pilots of ${mode.name}: ${file}.xml was not found or has no levels`);
  return levels || null;
}
