// Names for single units from the ShipNameTextFiles lists in GameConstants.xml ("Type, Data\ShipNames\File.txt"
// pairs). As in the original game, every object of a listed type is given the next name of its list when it is
// made; types that name the same file share one list. Each list is shuffled once, then dealt in order; when a list
// runs out it starts again and the names of each further round carry a Roman numeral ("Name I", "Name II"...).
// The tooltip shows the name in quotes on the line under the type name. A galactic unit keeps its name in the battles
// it fights.
import { db } from '../gamedata.js';
import { fetchBinary } from '../vfs.js';
import { simSeed } from './simrandom.js';

const listsByType = new Map();
let dealSeed = null;
// when each name was dealt, so names given back go back newest first
const dealtOrder = new Map();
let dealCount = 0;

const ROMAN_NUMERALS = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I']
];

export function romanNumeral(value) {
  let text = '';
  for (const [step, letters] of ROMAN_NUMERALS)
    while (value >= step && text.length < 30) {
      text += letters;
      value -= step;
    }
  return text;
}

// Which half of each two-byte pair is mostly zero, for a UTF-16 file saved without a byte order mark (Latin names
// have a zero high byte): 'utf-16le' when the odd bytes are, 'utf-16be' when the even ones are, else null.
function unmarkedUtf16(view) {
  const pairs = Math.min(256, view.length >> 1);
  let evenZeros = 0,
    oddZeros = 0;
  for (let i = 0; i < pairs; i++) {
    if (view[2 * i] === 0) evenZeros++;
    if (view[2 * i + 1] === 0) oddZeros++;
  }
  if (pairs < 2) return null;
  if (oddZeros > pairs * 0.6 && evenZeros < pairs * 0.1) return 'utf-16le';
  if (evenZeros > pairs * 0.6 && oddZeros < pairs * 0.1) return 'utf-16be';
  return null;
}

function decodeNameFile(bytes) {
  const view = new Uint8Array(bytes);
  if (view[0] === 0xff && view[1] === 0xfe) return new TextDecoder('utf-16le').decode(view);
  if (view[0] === 0xfe && view[1] === 0xff) return new TextDecoder('utf-16be').decode(view);
  if (view[0] === 0xef && view[1] === 0xbb && view[2] === 0xbf) return new TextDecoder('utf-8').decode(view);
  const wide = unmarkedUtf16(view);
  if (wide) return new TextDecoder(wide).decode(view);
  return new TextDecoder('windows-1252').decode(view);
}

// The type and file pairs of every ShipNameTextFiles entry; a later entry for the same type replaces the earlier one.
function namedTypeFiles() {
  const pairs = [];
  for (const entry of db.constants?.tuples('ShipNameTextFiles') || [])
    for (let i = 0; i + 1 < entry.length; i += 2) pairs.push([entry[i].toUpperCase(), entry[i + 1].replace(/\\/g, '/')]);
  return pairs;
}

async function readNameList(path) {
  const bytes = await fetchBinary(path).catch(() => null);
  if (!bytes) return [];
  return decodeNameFile(bytes)
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

// Workers keep no names: only the page shows them.
const inWorker = () => typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;

export async function loadUnitNames() {
  listsByType.clear();
  dealSeed = null;
  if (inWorker()) return;
  const listsByFile = new Map();
  for (const [typeName, path] of namedTypeFiles()) {
    const fileKey = path.toUpperCase();
    if (!listsByFile.has(fileKey)) listsByFile.set(fileKey, { file: path, fileOrder: [], names: [], next: 0, round: 0 });
    listsByType.set(typeName, listsByFile.get(fileKey));
  }
  await Promise.all(
    [...listsByFile.values()].map(async list => {
      list.fileOrder = await readNameList(list.file);
      list.names = list.fileOrder.slice();
    })
  );
}

// A small generator of our own, so dealing names never draws from the battle's random numbers.
function nameShuffler(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const nameLists = () => [...new Set(listsByType.values())];

// One deal runs through a whole galactic game and the battles fought in it, as in the original game; a skirmish or
// any other battle of its own starts a new one. Every list is shuffled from its file order with the game's seed.
export function startUnitNames(seed) {
  dealSeed = seed >>> 0;
  dealtOrder.clear();
  const random = nameShuffler(dealSeed ^ 0x5bd1e995);
  for (const list of nameLists()) {
    const names = (list.names = list.fileOrder.slice());
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    list.next = 0;
    list.round = 0;
  }
}

// Where the deal stands, kept in a galactic save so loading it goes on with the same names.
export function unitNamesState() {
  if (dealSeed === null) return null;
  return { seed: dealSeed, lists: nameLists().map(list => [list.file.toUpperCase(), list.next, list.round]) };
}

export function restoreUnitNames(state) {
  if (!state) return false;
  startUnitNames(state.seed);
  const byFile = new Map(nameLists().map(list => [list.file.toUpperCase(), list]));
  for (const [file, next, round] of state.lists || []) {
    const list = byFile.get(file);
    if (!list || !list.names.length) continue;
    list.next = Math.min(Math.max(0, next | 0), list.names.length - 1);
    list.round = Math.max(0, round | 0);
  }
  return true;
}

const nameAt = (list, position, round) => list.names[position] + (round > 0 ? ' ' + romanNumeral(round) : '');

export function unitNameFor(type) {
  if (!type || !listsByType.size) return null;
  const list = listsByType.get(type.name.toUpperCase());
  if (!list || !list.names.length) return null;
  if (dealSeed === null) startUnitNames(simSeed());
  const name = nameAt(list, list.next, list.round);
  dealtOrder.set(name, ++dealCount);
  list.next++;
  if (list.next >= list.names.length) {
    list.next = 0;
    list.round++;
  }
  return name;
}

// Puts back the name dealt last from the type's list, when what was made takes another name instead.
function returnUnitName(type, name) {
  const list = type && listsByType.get(type.name.toUpperCase());
  if (!list || !list.names.length || !name) return;
  const position = list.next > 0 ? list.next - 1 : list.names.length - 1,
    round = list.next > 0 ? list.round : list.round - 1;
  if (round < 0 || nameAt(list, position, round) !== name) return;
  list.next = position;
  list.round = round;
}

// A galactic object's name goes with it into battle: the battle record carries it ...
export const unitNameField = unit => (unit && unit.unitName ? { unitName: unit.unitName } : {});

// ... and what the battle makes from that record takes it, in place of a name of its own: a space unit or
// squadron with its fighters, or every member of the land squads made for it.
export function takeUnitName(made, name) {
  if (!made || !name) return;
  const parts = [];
  for (const entity of Array.isArray(made) ? made : [made]) {
    if (!entity) continue;
    parts.push(entity, ...(entity.members || []), ...(entity.fighters || []));
  }
  // the names they were dealt go back, newest first, so the original order of the deal is kept
  const dealtAt = part => dealtOrder.get(part.unitName) ?? 0;
  // a space squadron lists its members as type names, not units, so only objects can carry a name
  const named = parts.filter(part => part && typeof part === 'object' && 'unitName' in part).sort((a, b) => dealtAt(b) - dealtAt(a));
  for (const part of named) {
    if (part.unitName !== name) returnUnitName(part.type, part.unitName);
    part.unitName = name;
  }
}
