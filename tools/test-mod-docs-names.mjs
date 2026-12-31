// The examples of the modder documentation run as printed, so what they name of the game exists there: types, models, maps,
// sounds, weather and sides. Names of a mod's own begin with My.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
import { SNIPPETS, TAGS } from '../public/js/moddocsdata.js';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
globalThis.fetch = async input => {
  const key = archive.resolve(
      decodeURIComponent(
        String(input)
          .replace(/^asset\//, '')
          .split('?')[0]
      )
    ),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();

const files = [...archive.index.keys()].map(name => name.split('\\').pop()),
  types = [...db.types.values()].map(type => (type.name + ' ' + type.str('CategoryMask', '')).toUpperCase()),
  xml = name => new TextDecoder('latin1').decode(archive.read(archive.resolve('DATA/XML/' + name)) || new Uint8Array()),
  weathers = xml('WEATHERSCENARIOS.XML').toUpperCase(),
  sounds = [...db.sfx.keys()];
const isType = name => !!db.type(name),
  isPart = name => types.some(text => text.includes(name.toUpperCase())),
  isModel = name => files.some(file => file.startsWith(name.toUpperCase()) && file.endsWith('.ALO')),
  hasTag = name => [...db.types.values(), ...db.factions.values()].some(type => type.str(name)),
  isSound = name => sounds.some(sound => new RegExp('^' + name.replaceAll('*', '.*') + '$', 'i').test(sound));

const CHECKS = [
  [/<(?:Ship|Hero|Prop_Look)\b[^>]* Types?="([^"]*)"/g, isType, 'a type'],
  [/<(?:Craft|Smooth_Turn)\b[^>]* Types?="([^"]*)"/g, isPart, 'a part of the name or the category of a type'],
  [/\b(?:Of|Lead|Like)="([^"]*_[^"]*)"/g, isType, 'a type'],
  [/<(?:Ship|Craft|Lane)\b[^>]* Models="([^"]*)"/g, isModel, 'a model'],
  [/<Ground Map="([^"]*)"/g, name => files.includes(name.toUpperCase().replace(/(\.TED)?$/, '.TED')), 'a map'],
  [/\bScenario="([^"]*)"/g, name => weathers.includes(`"${name.toUpperCase()}"`), 'a weather'],
  [/\bLines="([^"]*)"/g, name => hasTag(name) || isSound(name), 'a sound or a tag with one'],
  [/\b(?:Bring_In|Place_Building|Find_Object_Type)\("([^"]*)"/g, isType, 'a type'],
  [/\bLike = "([^"]*)"/g, isPart, 'a part of the name of a type'],
  [/\bModels = \{([^}]*)\}/g, isModel, 'a model'],
  [/\bFind_Player\("([^"]*)"/g, name => /^(local|neutral|hostile)$/i.test(name) || db.factions.has(name.toUpperCase()), 'a side'],
  [/\b(?:Factions|Faction)="([^"]*)"/g, name => db.factions.has(name.toUpperCase()), 'a side']
];
const texts = [
  ...Object.entries(SNIPPETS).map(([name, { code }]) => [name, code]),
  ...TAGS.flatMap(({ name, rows = [] }) => rows.map(([code]) => [name, code]))
];
let checked = 0;
const missing = [];
for (const [where, text] of texts)
  for (const [pattern, exists, what] of CHECKS)
    for (const [, found] of text.matchAll(pattern))
      for (const name of found.split(/[\s,"]+/).filter(Boolean)) {
        if (/^my_/i.test(name)) continue;
        checked++;
        if (!exists(name)) missing.push(`${where}: ${name} is not ${what} of the game`);
      }
assert.deepEqual(missing, []);
assert(checked > 40, `only ${checked} names were found`);
console.log(`${checked} names of the game in the examples exist: OK`);
