// What a modder can get wrong in a file: every tag of the examples of the guide alone, twice and without what is in it, and
// every attribute the guide has for it empty, a word, negative, huge or gone. Nothing stops, and no number that is none gets to the battle.
import assert from 'node:assert/strict';
import { SNIPPETS, TAGS } from '../public/js/moddocsdata.js';
import { readCockpits } from '../public/js/game/cockpitfiles.js';
import { readPilotAbilities } from '../public/js/game/abilityfile.js';
import { readPilotLevels } from '../public/js/game/pilotlevels.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { readWays } from '../public/js/game/groundways.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { parseXML } from '../public/js/xml.js';

const inMode = xml =>
  readGameModes(`<Game_Modes><Game_Mode Name="My_Mode"><Direct_Control>Yes</Direct_Control>${xml}</Game_Mode></Game_Modes>`);
const ROOTS = {
  Cockpits: readCockpits,
  Pilot_Abilities: readPilotAbilities,
  Computer_Pilots: readPilotLevels,
  Grounds: xml => [readGroundFile(xml), readGroundLook(parseXML(xml).child('Grounds')?.child('Ground_Look'))],
  Ways: xml => readWays(xml, () => {}),
  Game_Modes: readGameModes,
  Engine_Flames: xml => inMode(`<Battle_Effects>${xml}</Battle_Effects>`)
};
const IN_MODE = ['Flight_Keys', 'Battle_Effects', 'Battle_Ground', 'Voices'];
const ODD = [
  '',
  'word',
  '-1',
  '-1000000000',
  '1000000000',
  '1e999',
  'Infinity',
  '1 Infinity',
  '1 2 1e999',
  'NaN',
  '0',
  '1 2',
  '1 x 3 4 5 6 7 8 9',
  '#ffffff',
  '"',
  '/../..'
];
const MOST = 1e10; // more than any limit

// The attributes the guide has for each tag: those in its own row, and in the rows below it up to the next tag.
const attributesOf = new Map();
for (const { rows } of TAGS) {
  let tag = null;
  for (const [row] of rows) {
    const [, name, own = ''] = row.match(/^<([A-Z]\w+)([^>]*)>/) || [];
    if (name) attributesOf.set((tag = name), attributesOf.get(name) || new Set());
    for (const [, attribute] of (name ? own : row).matchAll(/([A-Z]\w*)(?:="[^"]*")?(?=\s|$)/g))
      if (tag) attributesOf.get(tag).add(attribute);
  }
}

const warn = console.warn;
console.warn = () => {};
const seen = new Set(),
  endless = new Set(); // where the plain example has no limit
// every number in what was read
function check(value, path, what, isPlain) {
  if (value === Infinity && isPlain) endless.add(path);
  if (value === Infinity && endless.has(path)) return;
  if (typeof value === 'number') return assert(Math.abs(value) < MOST, `${what}: ${path} is ${value}`);
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  const parts = value instanceof Map ? [...value] : value instanceof Set ? [...value].entries() : Object.entries(value);
  for (const [name, part] of parts) check(part, `${path}.${String(name)}`, what, isPlain);
}

let tried = 0;
const failed = [];
function read(root, xml, what, isPlain = false) {
  tried++;
  seen.clear();
  try {
    check((ROOTS[root] || inMode)(xml), root, what, isPlain);
  } catch (error) {
    failed.push(`${what}: ${error.message}`);
  }
}

for (const [name, { code }] of Object.entries(SNIPPETS)) {
  const root = code.match(/^(?:<\?[^>]*>)?\s*<([A-Z]\w+)/)?.[1];
  if (!ROOTS[root] && !IN_MODE.includes(root)) continue;
  const xml = code.replace(/<!--[^]*?-->/g, '');
  read(root, xml, name, true);
  for (const { 0: whole, 1: tag, 2: attributes, 3: isShort, index } of xml.matchAll(/<([A-Z]\w+)((?:\s+\w+="[^"]*")*)\s*(\/?)>/g)) {
    const before = xml.slice(0, index),
      after = xml.slice(index + whole.length),
      alone = `<${tag} />`,
      rest = isShort ? after : after.slice(after.indexOf(`</${tag}>`) + tag.length + 3),
      row = isShort ? whole : xml.slice(index, xml.length - rest.length);
    read(root, before + alone + rest, `${name}, <${tag}> with nothing`);
    if (before) read(root, before + row + row + rest, `${name}, <${tag}> twice`);
    if (before) read(root, before + rest, `${name}, no <${tag}>`);
    for (const { 0: part, 1: attribute } of attributes.matchAll(/\s+(\w+)="[^"]*"/g)) {
      const put = text => before + whole.replace(part, text) + after;
      read(root, put(''), `${name}, <${tag}> without ${attribute}`);
      for (const odd of ODD) read(root, put(` ${attribute}="${odd.replace('"', '&quot;')}"`), `${name}, <${tag} ${attribute}="${odd}">`);
    }
    for (const attribute of attributesOf.get(tag) || [])
      if (!attributes.includes(` ${attribute}="`))
        for (const odd of ODD) {
          const added = whole.replace(`<${tag}`, `<${tag} ${attribute}="${odd.replace('"', '&quot;')}"`);
          read(root, before + added + after, `${name}, <${tag}> and ${attribute}="${odd}"`);
        }
  }
  // the text of a tag
  for (const { 0: whole, 1: tag, index } of xml.matchAll(/<([A-Z]\w+)>[^<>\n]+<\/\1>/g))
    for (const odd of ODD)
      read(root, `${xml.slice(0, index)}<${tag}>${odd}</${tag}>${xml.slice(index + whole.length)}`, `${name}, <${tag}>${odd}</${tag}>`);
}
console.warn = warn;
assert.deepEqual(failed, [], `${failed.length} of ${tried}`);
assert(tried > 1000, 'the examples of the guide were read');
console.log(`odd rows ok (${tried})`);
