// Which cockpit a craft is flown from, for a mode with <Cockpits>: the name of a file in Data/XML/Cockpits that lists the
// cockpits, their models and screens, and the craft each belongs to. No mode shipped with the game has one.
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { FLIGHT_ACTIONS } from './flightkeys.js';

const words = text => (text || '').toUpperCase().split(/[\s,|]+/).filter(Boolean);
const within = (value, least, most, fallback) => (Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : fallback);
const number = (node, name, least, most, fallback) => within(parseFloat(node?.attrs[name]), least, most, fallback);
const yes = text => /^\s*(yes|true|1)\s*$/i.test(text || '');

// "TIE+*BOMBER*": every part has to be in the name, as a word of its own unless a * says it may go on there.
const letters = part => part.replace(/[^A-Z0-9_-]/g, '');
function partTest(part) {
  const open = part.startsWith('*') ? '' : '(^|[^A-Z])',
    shut = part.endsWith('*') ? '' : '([^A-Z]|$)';
  return new RegExp(open + letters(part) + shut);
}
const nameTest = entry => {
  const tests = entry.split('+').filter(letters).map(partTest);
  return name => tests.length > 0 && tests.every(test => test.test(name));
};

const scriptName = text =>
  (text || '')
    .replace(/\\/g, '/')
    .replace(/\.lua$/i, '')
    .toUpperCase();

const readScreen = node => ({
  mesh: (node.attrs.Mesh || '').toUpperCase(),
  script: scriptName(node.attrs.Script),
  width: Math.round(number(node, 'Width', 16, 1024, 256)),
  height: Math.round(number(node, 'Height', 16, 1024, 256)),
  // how often it is drawn again, a second
  rate: number(node, 'Rate', 1, 30, 10)
});

const readFlownAs = node => ({
  factions: words(node.attrs.Faction),
  category: words(node.attrs.Category)[0] || null,
  hero: node.attrs.Hero ? yes(node.attrs.Hero) : null
});

// The two ends of a movement, as "-12 12"; one number alone is what it goes to from nothing.
function ends(text) {
  const [from, to] = (text || '')
    .trim()
    .split(/[\s,]+/)
    .map(parseFloat);
  if (!Number.isFinite(from)) return null;
  return Number.isFinite(to) ? [from, to] : [0, from];
}
const SOURCE_NAMES = ['Pitch', 'Yaw', 'Roll', 'Bank', 'Throttle', 'Boost', 'S_Foils'];
const readPart = node => ({
  bone: (node.attrs.Bone || '').toUpperCase(),
  by: SOURCE_NAMES.find(name => name.toUpperCase() === (node.attrs.By || '').trim().toUpperCase()),
  axis: /^[XYZ]$/i.test(node.attrs.Axis || '') ? node.attrs.Axis.toUpperCase() : 'Y',
  turn: ends(node.attrs.Turn),
  slide: ends(node.attrs.Slide),
  speed: number(node, 'Speed', 0.5, 60, 12)
});

// Numbers in a row, as "0.1 0 -0.2"; null when there are not as many.
function row(text, count) {
  const numbers = (text || '').trim().split(/[\s,]+/).map(parseFloat);
  return numbers.length === count && numbers.every(Number.isFinite) ? numbers : null;
}

// A part cut out of the model by the box it lies in (cockpitpieces.js). Box: two opposite corners. From: another model the
// part is taken from, for a cockpit that has none; At: how far from its place there, and Texture: what it is drawn with.
function readPiece(node) {
  const corners = row(node.attrs.Box, 6),
    name = (node.attrs.Name || '').toUpperCase();
  if (!corners || !name) return null;
  const [from, to] = [corners.slice(0, 3), corners.slice(3)],
    box = { least: from.map((value, axis) => Math.min(value, to[axis])), most: from.map((value, axis) => Math.max(value, to[axis])) };
  return {
    name,
    box,
    pivot: row(node.attrs.Pivot, 3) || box.least.map((value, axis) => (value + box.most[axis]) / 2),
    from: (node.attrs.From || '').trim(),
    at: row(node.attrs.At, 3) || [0, 0, 0],
    texture: (node.attrs.Texture || '').trim()
  };
}

// What the hands of a player in a VR headset can use (cockpitcontrols.js).
const USES = ['Stick', 'Throttle', 'Button'];
const same = (names, name) => names.find(each => each.toUpperCase() === (name || '').trim().toUpperCase());
function readControl(node) {
  const use = same(USES, node.attrs.Use),
    action = same(Object.keys(FLIGHT_ACTIONS), node.attrs.Action),
    bone = (node.attrs.Bone || '').toUpperCase();
  if (!bone || !use || (use === 'Button' && !action)) {
    console.warn(`Cockpits: a Control needs a Bone, a Use (${USES.join(', ')}) and, as a Button, an Action of Flight_Keys`);
    return null;
  }
  return {
    bone,
    use,
    action: use === 'Button' ? action : null,
    // metres: how near a hand takes hold of it, how far a throttle goes, how deep a button
    reach: number(node, 'Reach', 0.02, 0.5, 0.08),
    travel: number(node, 'Travel', 0.02, 0.6, 0.1),
    depth: number(node, 'Depth', 0.001, 0.05, 0.006),
    label: (node.attrs.Label || '').trim().slice(0, 24),
    labelAt: row(node.attrs.Label_At, 3) || [0, 0, 0.02],
    labelSize: number(node, 'Label_Size', 0.004, 0.1, 0.012)
  };
}

// The lines of a cockpit, and of <Every_Cockpit> those it has none of its own for.
function withShared(own, shared, key) {
  const names = new Set(own.map(each => each[key]));
  return [...own, ...shared.filter(each => !names.has(each[key])).map(each => ({ ...each, isShared: true }))];
}

const readMoving = node => ({
  pieces: node.all('Piece').map(readPiece).filter(Boolean),
  parts: node
    .all('Moving_Part')
    .map(readPart)
    .filter(part => part.bone && part.by && (part.turn || part.slide)),
  controls: node.all('Control').map(readControl).filter(Boolean)
});

const readLight = node => ({ script: scriptName(node?.attrs.Script), rate: number(node, 'Rate', 1, 60, 30) });

const readCockpit = (node, shared) => ({
  name: node.attrs.Name,
  model: node.val('Model'),
  lit: yes(node.val('Lit')),
  light: readLight(node.child('Light')),
  units: new Set(words(node.val('Units'))),
  names: words(node.val('Name_Has')).map(nameTest),
  flownAs: node.all('Flown_As').map(readFlownAs),
  fallback: yes(node.val('Default')),
  screens: node
    .all('Screen')
    .map(readScreen)
    .filter(screen => screen.mesh && screen.script),
  ...movingOf(readMoving(node), shared)
});
const movingOf = ({ pieces, parts, controls }, shared) => ({
  pieces: withShared(pieces, shared.pieces, 'name'),
  parts: withShared(parts, shared.parts, 'bone'),
  controls: withShared(controls, shared.controls, 'bone')
});

export function readCockpits(text) {
  const root = parseXML(text).child('Cockpits');
  if (!root) return null;
  const eye = root.child('Eye'),
    every = root.child('Every_Cockpit'),
    shared = every ? readMoving(every) : { pieces: [], parts: [], controls: [] };
  return {
    // where the pilot's eye is, in sizes of the craft from its middle
    eye: { ahead: number(eye, 'Ahead', -2, 2, 0.28), up: number(eye, 'Up', -2, 2, 0.12) },
    list: root.all('Cockpit').filter(node => node.attrs.Name && node.val('Model')).map(node => readCockpit(node, shared))
  };
}

function flownAs(rule, type) {
  const factions = (type.list?.('Affiliation') || []).map(name => name.toUpperCase());
  if (rule.factions.length && !rule.factions.some(name => factions.includes(name))) return false;
  if (rule.category && !type.categories?.().has(rule.category)) return false;
  return rule.hero === null || rule.hero === !!type.bool?.('Is_Named_Hero');
}

// A craft's own name in <Units> counts first, then what is in its name, then what it flies as; else the default.
export function cockpitFor(book, type) {
  const name = (type?.name || '').toUpperCase();
  return (
    book.list.find(cockpit => cockpit.units.has(name)) ||
    book.list.find(cockpit => cockpit.names.some(has => has(name))) ||
    (type && book.list.find(cockpit => cockpit.flownAs.some(rule => flownAs(rule, type)))) ||
    book.list.find(cockpit => cockpit.fallback) ||
    null
  );
}

export async function loadCockpits(mode) {
  const file = (mode.cockpits || '').replace(/\.xml$/i, '');
  if (!/^[\w -]+$/.test(file)) return null;
  const text = await fetchText(`DATA/XML/COCKPITS/${file.toUpperCase()}.XML`).catch(() => null),
    book = text && readCockpits(text);
  if (!book?.list.length) {
    console.warn(`Cockpits of ${mode.name}: ${file}.xml was not found or lists none`);
    return null;
  }
  return book;
}
