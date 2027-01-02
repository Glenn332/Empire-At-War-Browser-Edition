// The abilities a mode gives craft flown by pilots, for modes with <Pilot_Abilities>: the name of a file in
// Data/XML/Pilot_Abilities. An <Ability> says what it does in numbers, how it looks and sounds, what the pilot who is hit
// reads, and when a computer pilot uses it. <Heroes> say which squadron has which. Nothing else in the mode's battles
// changes, and other battles know nothing of the file (pilotabilities.js uses it).
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { modesWith } from './gamemodes.js';
import { color, words } from './effectrows.js';

const DEGREES = Math.PI / 180;

// What an ability can do (abilityacts.js).
export const ACTS = ['Boost', 'Hold', 'Shot', 'Volley', 'Missiles', 'Droids', 'Cloud', 'Blast'];
// Those that need a target the pilot chose.
const AIMED = ['Hold', 'Shot', 'Volley', 'Droids'];
// Those that last. The others are over at once and recharge from then on.
const LASTING = ['Boost', 'Hold', 'Cloud'];

// The numbers of an ability as [when it is left out, least, most]. Times are seconds, distances units, angles degrees to
// each side, shares are of 1.
export const ABILITY_VALUES = {
  Seconds: [5, 0, 600],
  Recharge: [60, 0, 3600],
  // Boost: factors for the user, and what it gives them
  Gun_Rate: [1, 0.1, 10],
  Speed: [1, 0.1, 5],
  Turn: [1, 0.1, 5],
  Shield_Fill: [0, 0, 1], // at once
  Shield_Refill: [0, 0, 10], // in each second
  Jam_Radius: [0, 0, 20000], // nothing can lock on to its side this near
  Seen_Within: [160, 0, 20000], // hidden, it is seen from so near
  // what is aimed at a target, or at what is ahead
  Range: [1100, 0, 50000],
  Cone: [180, 1, 180],
  Break_Range: [0, 0, 50000], // Hold: it lets go past this; 0 for its range
  // Hold: factors for its target
  Target_Speed: [1, 0, 5],
  Target_Turn: [1, 0, 5],
  Target_Damage: [1, 0, 5],
  Shield_Drain: [0, 0, 10000],
  // Shot, Volley, Missiles, Droids
  Aim_Seconds: [0.5, 0, 30],
  Damage: [0, 0, 100000],
  Damage_To_Craft: [0, 0, 100000],
  Shot_Speed: [1, 0.1, 10], // a factor
  Shot_Range: [0, 0, 50000],
  Seconds_Between: [0.09, 0, 5],
  Helpers: [5, 0, 50], // Volley: of the squadron, besides the user
  Missiles: [8, 1, 40],
  Most_Targets: [4, 1, 40],
  Missiles_Each: [4, 1, 40],
  // Droids: until the missile is there, what they do, and how long at what speed the craft shakes them off
  Flight_Seconds: [7, 0.1, 60],
  Hull_Per_Second: [6, 0, 10000],
  Throw_Off_Seconds: [1.5, 0, 60],
  Throw_Off_Speed: [1.1, 0, 5], // of its own top speed
  // Cloud: a puff each time, how long it hangs, how large it is, and what it does
  Every: [0.5, 0.1, 10],
  Hang_Seconds: [9, 0, 120],
  Size: [55, 1, 5000],
  Damage_Per_Second: [14, 0, 10000],
  Most_Damage: [0, 0, 100000], // to one craft; 0 for any
  // Blast: the time until it goes off, and the ring that runs out from it
  Fuse: [1.5, 0, 30],
  Edge_Damage: [0, 0, 100000],
  Edge_Damage_To_Craft: [0, 0, 100000],
  Radius: [400, 1, 20000],
  Wave_Speed: [450, 1, 20000]
};
const FLAGS = ['Exact', 'No_Damage', 'Hides', 'Fill_Boost', 'Craft_Only'];

// How a look is drawn (abilitylooks.js): its shape, where, when, and its numbers.
const LOOK_VALUES = {
  Size: [1, 0, 5000],
  Width: [1, 0.01, 500],
  Count: [3, 1, 60],
  Every: [0, 0, 60],
  Seconds: [0.6, 0.02, 60],
  Pace: [1, -50, 50],
  Strength: [1, 0, 5],
  Dark: [0, 0, 1] // how much light it takes from what is behind it
};

// When a computer pilot uses an ability: a row holds when all it asks for is so.
const USE_VALUES = {
  Enemy_Within: [0, 0, 50000],
  Enemy_Beyond: [0, 0, 50000],
  Aim_Within: [0, 0, 180],
  Aim_Beyond: [0, 0, 180],
  Behind_Within: [0, 0, 50000],
  Craft_Ahead: [0, 0, 50],
  Ahead_Within: [0, 0, 50000], // where those are counted; 0: as far as the ability reaches
  Shield_Below: [0, 0, 2],
  Shield_Above: [0, 0, 2]
};
const USE_FLAGS = ['Is_Hurt', 'Is_Followed', 'Missile_Near', 'Craft_Only'];

const isYes = text => /^\s*(yes|true|1)\s*$/i.test(text || '');
const names = text => (text || '').split(/[\s,]+/).filter(Boolean);
const isNumber = text => Number.isFinite(parseFloat(text));
const within = (text, [, least, most]) => Math.min(most, Math.max(least, parseFloat(text)));

// The numbers of a table a row has; a row can start from those of another.
function numbersOf(node, table, base = {}) {
  const values = { ...base };
  for (const [name, limits] of Object.entries(table)) {
    const text = node.attrs[name];
    if (isNumber(text)) values[name] = within(text, limits);
    else values[name] ??= limits[0];
  }
  return values;
}

function flagsOf(node, list, base = {}) {
  const flags = {};
  for (const name of list) flags[name] = node.attrs[name] === undefined ? !!base[name] : isYes(node.attrs[name]);
  return flags;
}

const readLook = node => ({
  ...numbersOf(node, LOOK_VALUES),
  // Model, Hull, Band and Beam (abilityshapes.js)
  model: (node.attrs.Model || '').trim(),
  shader: (node.attrs.Shader || '').trim().toLowerCase(),
  texture: (node.attrs.Texture || '').trim(),
  grows: isNumber(node.attrs.Size_To) ? within(node.attrs.Size_To, LOOK_VALUES.Size) : null,
  facing: (node.attrs.Facing || 'Craft').trim(),
  values: names(node.attrs.Values)
    .slice(0, 4)
    .map(text => (isNumber(text) ? parseFloat(text) : 0)),
  kind: (node.attrs.Kind || '').trim(),
  // where: a name of SPOTS in abilitylooks.js
  on: (node.attrs.On || 'User').trim(),
  during: words(node.attrs.During),
  // Own_Side, Enemy, Pilot, Others or All: who sees it
  seenBy: (node.attrs.Seen_By || '').trim(),
  color: color(node, 'Color', [1, 1, 1]),
  second: color(node, 'Second_Color', null)
});

const readSound = node => ({ at: words(node.attrs.At || 'Start'), events: names(node.attrs.Event) });

const readUse = node => ({ ...numbersOf(node, USE_VALUES), ...flagsOf(node, USE_FLAGS) });

const readWarning = node => ({
  text: (node.attrs.Text || '').trim(),
  wayOut: (node.attrs.Way_Out || '').trim(),
  color: color(node, 'Color', [1, 0.35, 0.27]),
  screen: (node.attrs.Screen || '').trim()
});

// The rows of one kind, or those of the ability it is like when it has none.
const rowsOf = (node, tag, read, base) => (node.all(tag).length ? node.all(tag).map(read) : base || []);

function readAbility(node, known) {
  const { Name: name, Named: named, Like: like, Type: type, Act: act, Text: text, Info: info, Projectile: projectile } = node.attrs,
    base = known.get((like || '').trim().toUpperCase()),
    doing = ACTS.find(each => each.toUpperCase() === (act || '').trim().toUpperCase()) || base?.act;
  if (!name || !doing) return null;
  const values = numbersOf(node, ABILITY_VALUES, base?.values);
  return {
    name: name.trim().toUpperCase(),
    // the kind of the game it stands for, or a kind of its own
    kind: (type || base?.kind || name).trim().toUpperCase(),
    // it takes the place of the others of its kind where the game's own name for that has one of these words
    named: words(named),
    act: doing,
    isAimed: AIMED.includes(doing),
    lasts: LASTING.includes(doing),
    text: text ?? base?.text ?? '',
    info: info ?? base?.info ?? '',
    projectiles: projectile ? names(projectile) : base?.projectiles || [],
    values,
    hasCraftDamage: isNumber(node.attrs.Damage_To_Craft) || !!base?.hasCraftDamage,
    hasCraftEdge: isNumber(node.attrs.Edge_Damage_To_Craft) || !!base?.hasCraftEdge,
    least: Math.cos(values.Cone * DEGREES),
    ...flagsOf(node, FLAGS, base),
    sounds: rowsOf(node, 'Sound', readSound, base?.sounds),
    looks: rowsOf(node, 'Look', readLook, base?.looks),
    uses: rowsOf(node, 'Use', readUse, base?.uses),
    stops: rowsOf(node, 'Stop', readUse, base?.stops),
    warning: node.child('Warning') ? readWarning(node.child('Warning')) : base?.warning || null
  };
}

const readHeroes = node =>
  node.all('Hero').map(row => ({
    types: words(row.attrs.Types),
    // none: those of these kinds its game gives it, else the spare one
    abilities: words(row.attrs.Abilities),
    markers: names(node.attrs.Game)
  }));

export function readPilotAbilities(text) {
  const root = parseXML(text).child('Pilot_Abilities');
  if (!root) return null;
  const abilities = new Map();
  for (const node of root.all('Ability')) {
    const ability = readAbility(node, abilities);
    if (ability) abilities.set(ability.name, ability);
  }
  if (!abilities.size) return null;
  return {
    abilities,
    spare: abilities.get((root.attrs.Spare || '').trim().toUpperCase()) || null,
    // kinds of the game nobody can use in the mode
    off: new Set(words(root.attrs.Off)),
    heroes: root.all('Heroes').flatMap(readHeroes)
  };
}

export async function loadPilotAbilities(setup) {
  const [mode] = await modesWith('pilotAbilities', setup);
  if (!mode) return null;
  const file = mode.pilotAbilities.replace(/\.xml$/i, ''),
    text = /^[\w -]+$/.test(file) && (await fetchText(`DATA/XML/PILOT_ABILITIES/${file.toUpperCase()}.XML`).catch(() => null)),
    abilities = text && readPilotAbilities(text);
  if (!abilities) console.warn(`Pilot abilities of ${mode.name}: ${file}.xml was not found or has no abilities`);
  return abilities || null;
}
