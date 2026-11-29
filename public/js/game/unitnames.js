// Names for single units from the ShipNameTextFiles lists in GameConstants.xml ("Type, Data\ShipNames\File.txt"
// pairs). As in the original game, every object of a listed type is given the next name of its list when it is
// made; types that name the same file share one list. Each list is shuffled once, then dealt in order; when a list
// runs out it starts again and the names of each further round carry a Roman numeral ("Name I", "Name II"...).
// The tooltip shows the name in quotes on the line under the type name.
import { db } from '../gamedata.js';
import { fetchBinary } from '../vfs.js';
import { simSeed, simSeedCount } from './simrandom.js';

const listsByType = new Map();
let dealtForSeed = -1;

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

function decodeNameFile(bytes) {
  const view = new Uint8Array(bytes);
  if (view[0] === 0xff && view[1] === 0xfe) return new TextDecoder('utf-16le').decode(view);
  if (view[0] === 0xfe && view[1] === 0xff) return new TextDecoder('utf-16be').decode(view);
  if (view[0] === 0xef && view[1] === 0xbb && view[2] === 0xbf) return new TextDecoder('utf-8').decode(view);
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
  dealtForSeed = -1;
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

// Each battle (each new random seed) shuffles the lists again and deals from the start.
function shuffleForSeed() {
  const seedKey = simSeedCount();
  if (dealtForSeed === seedKey) return;
  dealtForSeed = seedKey;
  const random = nameShuffler(simSeed() ^ 0x5bd1e995);
  for (const list of new Set(listsByType.values())) {
    const names = (list.names = list.fileOrder.slice());
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    list.next = 0;
    list.round = 0;
  }
}

export function unitNameFor(type) {
  if (!type || !listsByType.size) return null;
  const list = listsByType.get(type.name.toUpperCase());
  if (!list || !list.names.length) return null;
  shuffleForSeed();
  const name = list.names[list.next] + (list.round > 0 ? ' ' + romanNumeral(list.round) : '');
  list.next++;
  if (list.next >= list.names.length) {
    list.next = 0;
    list.round++;
  }
  return name;
}
