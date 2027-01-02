// Which <Ground_Look> of a file counts for a map (groundlook.js): one for all, one for a kind of land and one for a single
// map, each over the one before it. A file with one alone is read as before. What is written wrongly in any of its rows
// never leaves a number that would stop a battle or blind a pilot.
import assert from 'node:assert/strict';
import { groundLookFor, readGroundLook } from '../public/js/game/groundlook.js';
import { parseXML } from '../public/js/xml.js';

const lookOf = (text, place) => groundLookFor(parseXML(`<Grounds>${text}</Grounds>`).child('Grounds'), place);

assert.deepEqual(groundLookFor(null, {}), readGroundLook(null), 'no file');
assert.deepEqual(lookOf('<Ground Map="A" />', { map: 'A.TED', land: 'Desert' }), readGroundLook(null), 'no row');
const one = '<Ground_Look Sun="1.1" Haze="900, 7000"><Plants Fuller="0.5" /><Low_Flight Over="Snow" Event="Howl" /></Ground_Look>';
assert.deepEqual(lookOf(one, { map: 'A.TED', land: 'Desert' }), readGroundLook(parseXML(one).child('Ground_Look')), 'one row for all');

const file = `${one}
  <Ground_Look Lands="Desert, Volcanic" Sun="1.5"><Foot_Shade /><Low_Flight Over="Snow" Event="Hiss" /></Ground_Look>
  <Ground Map="My_Dunes"><Ground_Look Sun="1.7"><Plants Fuller="0" /></Ground_Look></Ground>
  <Ground Map="My_Rock"><Ground_Look Alone="Yes"><Shore /></Ground_Look></Ground>
  <Ground Map="My_Fields" />`;
const facts = place => {
  const { sun, haze, plants, footShade, shore, lowFlight } = lookOf(file, place);
  return [sun, haze[0], plants?.fuller, !!footShade, !!shore, lowFlight.Snow?.event];
};
assert.deepEqual(
  facts({ map: 'My_Fields.ted', land: 'Temperate' }),
  [1.1, 900, 0.5, false, false, 'Howl'],
  'other land has the first alone'
);
assert.deepEqual(facts({ map: 'My_Fields.TED', land: 'desert' }), [1.5, 900, 0.5, true, false, 'Hiss'], 'a kind of land goes over it');
assert.deepEqual(
  facts({ map: 'Data\\Art\\Maps\\MY_DUNES.TED', land: 'Desert' }),
  [1.7, 900, 0, true, false, 'Hiss'],
  'and the map over both'
);
assert.deepEqual(
  facts({ map: 'My_Rock.ted', land: 'Desert' }),
  [readGroundLook(null).sun, 2500, undefined, false, true, undefined],
  'one that stands alone'
);
const many = `<Ground_Look /><Ground_Look Lands="Urban" Many_Props="Yes" />
  <Ground Map="My_City"><Ground_Look Many_Props="No" /></Ground><Ground Map="My_Wood"><Ground_Look Many_Props="Yes" /></Ground>`;
assert.deepEqual(
  [{ land: 'Desert' }, { land: 'Urban' }, { map: 'My_City', land: 'Urban' }, { map: 'My_Wood' }].map(
    place => lookOf(many, place).manyProps
  ),
  [false, true, false, true],
  'props are drawn in blocks only where a file says so'
);
assert.deepEqual(facts({}), [1.1, 900, 0.5, false, false, 'Howl'], 'a map that is not known');

// Every attribute of every row, with nothing in it and with what does not belong there.
const HIGHEST = 100000,
  ROWS = {
    Ground_Look: ['Haze', 'Sun', 'Dimmest', 'Water_Setting', 'Many_Props', 'Lands', 'Alone'],
    Low_Flight: ['Over', 'Event', 'Volume'],
    Air: ['Haze', 'Streaks'],
    Depths: [],
    Ground_Detail: ['Close', 'Contrast'],
    Sharper_Pictures: ['Most'],
    Land_Sky: ['Clouds', 'Glow'],
    Plants: ['Fuller', 'Sway', 'Bend'],
    Foot_Shade: ['Strength'],
    Shore: ['Wet', 'Foam'],
    Shield: ['Unit', 'Color']
  };
function checkNumbers(value, where) {
  if (typeof value === 'number') assert.ok(value >= 0 && value <= HIGHEST, `${where} is ${value}`);
  else if (value && typeof value === 'object') for (const key of Object.keys(value)) checkNumbers(value[key], `${where} ${key}`);
}
for (const [tag, names] of Object.entries(ROWS)) {
  const inLook = row => (tag === 'Ground_Look' ? row : `<Ground_Look>${row}${row}</Ground_Look>`);
  checkNumbers(lookOf(inLook(`<${tag} />`), {}), `<${tag} />`);
  for (const name of names)
    for (const value of ['', ' ', 'word', '-3', '1e30', '1e999', 'NaN', '1, 2, 3, 4', '-1, -1, -1', '9e99, 9e99', ',', '0'])
      checkNumbers(lookOf(inLook(`<${tag} ${name}="${value}" />`), {}), `<${tag} ${name}="${value}">`);
}
for (const file of [
  '',
  '<Ground_Look>',
  '<Ground_Look /><Ground_Look />',
  '<Ground />',
  '<Ground Map="" ><Ground_Look Sun="9" /></Ground>'
])
  assert.equal(lookOf(file, {}).sun, readGroundLook(null).sun, `'${file}' is as without rows`);

console.log('ground looks ok');
