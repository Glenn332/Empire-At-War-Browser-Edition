// The search of the modder documentation (mod-docs.html) finds a page of the reference by the words a modder uses.
import assert from 'node:assert/strict';
import * as docs from '../public/js/moddocsdata.js';
import { createIndex, excerpt, search } from '../public/js/moddocssearch.js';

const chapter = title => ({ title, crumb: '', text: '', group: title, lift: 9 });
const rows = (list, crumb, prefix = '', lift = 0) => list.map(([code, text]) => ({ title: prefix + code, crumb, text, lift }));
const places = [
  ...['Use your own fonts', 'A command bar per faction', 'Add a game mode', 'Screens'].map(chapter),
  { title: 'Use your own fonts', crumb: '', text: 'The original only uses fonts that are installed in Windows.', group: 'Use your own fonts' },
  ...docs.OBJECTS.flatMap(object => rows(object.rows, 'Lua objects › ' + object.name, object.name + '.')),
  ...docs.CALLBACKS.flatMap(group => rows(group.rows, 'What the game calls › ' + group.title)),
  ...docs.TAGS.flatMap(tag => rows(tag.rows, `XML › <${tag.name}>`)),
  ...rows(docs.GAME_FUNCTIONS, "The original's functions › In a battle"),
  ...rows(docs.PLAYER_FUNCTIONS, "The original's functions › A player", 'player.'),
  ...rows(docs.FONT_FACES, 'Use your own fonts'),
  ...rows(docs.BAR_TAGS, 'A command bar per faction'),
  ...rows(docs.PILOT_TAGS, 'Pilots for Battlefront'),
  ...docs.RULE_GROUPS.flatMap(group => rows(Object.entries(group.rules), 'Rules of direct control › ' + group.title))
];
const index = createIndex(places);
const titles = query => search(index, query).results.map(place => place.title.split('(')[0]);

for (const [query, wanted] of [
  ['Battle.Count_Units', 'Battle.Count_Units'],
  ['count units', 'Battle.Count_Units'],
  ['countunits', 'Battle.Count_Units'],
  ['captured planet', 'On_Planet_Captured'],
  ['how do I end a battle', 'Battle.End_Battle'],
  ['custom fonts', 'Use your own fonts'],
  ['command bar', 'A command bar per faction'],
  ['set rule', 'Control.Set_Rule'],
  ['EmpireAtWar-Bold', 'EmpireAtWar-Bold']
])
  assert.equal(titles(query)[0], wanted, query);
// the word a modder uses is not always the word of the page
assert(titles('money').slice(0, 3).includes('player.Give_Money'));
assert(titles('kill').slice(0, 3).includes('On_Unit_Killed'));
assert(titles('tickets').some(title => title.startsWith('Reinforcements.')));
assert(!titles('victory').includes('Use your own fonts'), '"win" is not in "Windows"');

// a misspelling is said, not hidden
const misspelt = search(index, 'respwan');
assert.deepEqual(misspelt.corrections, [['respwan', 'respawn']]);
assert.equal(misspelt.results[0].title, 'Respawn_Delay');
assert.deepEqual(search(index, 'qqqqqq').results, []);
assert.deepEqual(search(index, '  ').results, []);
// words that are not together anywhere: the places with the most of them, and the page says so
assert.equal(search(index, 'hangar planet qqqqqq').complete, false);
// a chapter is listed once, whatever part of it fits
assert.equal(titles('fonts').filter(title => title === 'Use your own fonts').length, 1);

const long = 'word '.repeat(80) + 'needle ' + 'word '.repeat(80);
assert(excerpt(long, ['needle']).includes('needle') && excerpt(long, ['needle']).length < 170);
assert.equal(excerpt('A short text.', ['none']), 'A short text.');
console.log('search of the modder documentation ok');
