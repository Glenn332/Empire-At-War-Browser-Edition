// The texts this edition and its own mods add have a translation in every language of the game, and the lookup finds them.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { readLabelFile, useOwnLabels, ownText, ownLine } from '../public/js/ownlabels.js';

const ROOT = path.join(import.meta.dirname, '..', 'public'),
  LANGUAGES = ['german', 'french', 'spanish', 'italian'],
  // named after what is printed on a controller or a key, in every language
  SAME_EVERYWHERE = /^(?:View|Menu|Tab|[LR][BT3]|[ABXYR]| [+/] )+$/;
const files = (folder, ending) =>
  readdirSync(folder, { recursive: true })
    .map(name => path.join(folder, name))
    .filter(name => name.endsWith(ending));
const places = text => (text.match(/\{\w+\}/g) || []).sort().join();
const around = text => [text.match(/^\s*/)[0], text.match(/\s*$/)[0]].join('|');

const tables = {};
for (const language of LANGUAGES) tables[language] = new Map(Object.entries((await import(`../public/js/labels/${language}.js`)).default));

function check(name, labels) {
  for (const [english, text] of labels) {
    assert.ok(text.trim(), `${name}: "${english}" is empty`);
    assert.equal(places(text), places(english), `${name}: the values of "${english}"`);
    assert.equal(around(text), around(english), `${name}: the spaces around "${english}"`);
  }
}
for (const language of LANGUAGES) {
  check(language, tables[language]);
  assert.deepEqual([...tables[language].keys()], [...tables.german.keys()], `${language} has the texts german has`);
}

// every text the code hands to ownText as it stands
const LITERAL = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`,
  valueOf = literal => Function(`return ${literal}`)(),
  missing = new Set();
for (const file of files(path.join(ROOT, 'js'), '.js')) {
  if (file.includes('labels')) continue;
  for (const [, literal] of readFileSync(file, 'utf8').matchAll(new RegExp(String.raw`\bownText\(\s*(${LITERAL})\s*[,)]`, 'g'))) {
    const english = valueOf(literal);
    if (/[a-z]/i.test(english) && !SAME_EVERYWHERE.test(english) && !tables.german.has(english))
      missing.add(`${path.basename(file)}: ${english}`);
  }
}
assert.deepEqual([...missing], [], 'texts of the code without a translation');

// what the mods that come with this edition write on the screen
const SHOWN = [
  /\b(?:Text|Title|Tip|Placeholder|Label) = "([^"]+)"/g,
  /\b(?:Plain|Bold|HUD\.Announce|Battle\.Message)\("([^"]+)"/g,
  /\bText\("\w+", "([^"]+)"\)/g,
  /\b(?:Set_Label|Describe)\("\w+", "([^"]+)"\)/g
];
for (const mod of readdirSync(path.join(ROOT, 'mods'))) {
  const data = path.join(ROOT, 'mods', mod, 'Data');
  if (!existsSync(data)) continue;
  const shown = files(path.join(data, 'Scripts'), '.lua').flatMap(file =>
    SHOWN.flatMap(pattern => [...readFileSync(file, 'utf8').matchAll(pattern)].map(found => found[1].replaceAll('\\n', '\n')))
  );
  for (const file of files(path.join(data, 'XML', 'Modes'), '.xml')) {
    const xml = readFileSync(file, 'utf8');
    shown.push(...[...xml.matchAll(/<(?:Text|Description|Note)>([^<]+)</g)].map(found => found[1]));
    shown.push(...[...xml.matchAll(/<(?:Group|Tweaks_Page) Name="([^"]+)"/g)].map(found => found[1]));
    shown.push(...[...xml.matchAll(/ Label="([^"]+)"/g)].map(found => found[1]));
  }
  for (const language of LANGUAGES) {
    const folder = path.join(data, 'XML', 'Labels', language.toUpperCase()),
      labels = new Map(files(folder, '.xml').flatMap(file => readLabelFile(readFileSync(file, 'utf8'))));
    check(`${mod} in ${language}`, labels);
    useOwnLabels({ own: [...tables[language]], ofMods: [...labels] });
    // the start of a line that ends in a value is part of a text with that value in braces
    const translated = text =>
      labels.has(text) ||
      tables[language].has(text) ||
      ownLine(text) !== text ||
      [...labels.keys()].some(line => line.startsWith(`${text}{`));
    const english = shown.filter(text => /[a-z]{2}/i.test(text) && !translated(text));
    assert.deepEqual([...new Set(english)], [], `${mod} in ${language}: texts without a translation`);
  }
}

// a finished line is found by its text, by a text with values in it, or part by part
useOwnLabels({
  own: [
    ['Soldier', 'Soldat'],
    ['{name} joined the game.', '{name} ist beigetreten.']
  ],
  ofMods: [
    ['{count} units', '{count} Einheiten'],
    ['Give to {team}', 'An {team} geben'],
    ['Team {number}', 'Mannschaft {number}']
  ]
});
assert.equal(ownText('Soldier'), 'Soldat');
assert.equal(ownText('Not translated {name}', { name: 'here' }), 'Not translated here');
assert.equal(ownLine('Ada joined the game.'), 'Ada ist beigetreten.');
assert.equal(ownLine('Give to Team 3'), 'An Mannschaft 3 geben');
assert.equal(ownLine('Empire · 12 units'), 'Empire · 12 Einheiten');
assert.equal(ownLine('Something else'), 'Something else');
assert.deepEqual(readLabelFile('<Labels><Label Text=" for ">für</Label></Labels>'), [[' for ', ' für ']]);
useOwnLabels({ own: [], ofMods: [] });
assert.equal(ownLine('Ada joined the game.'), 'Ada joined the game.');

console.log(`Own labels: ${tables.german.size} texts in ${LANGUAGES.length} languages`);
