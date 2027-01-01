// The land maps a mode's battles in space can be fought over: <Battle_Ground File="..." Setting="..." Value="..."/> in a
// game mode names a file of Data/XML/Grounds and the value of one of the mode's settings that asks for it. The file lists
// the maps and how the ground is made of them. Only maps the game that runs has are offered, and without any of them the
// setting does not have that value.
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { db } from '../gamedata.js';
import { loadMapHeader, skirmishMaps } from '../ted.js';
import { readClouds } from './battleclouds.js';
import { readLampNames, readLights, readTimes } from './battletimes.js';
import { readWeathers } from './battleweather.js';
import { readCountry } from './groundcountry.js';
import { readPropFar } from './groundfar.js';
import { readPropLooks } from './groundposes.js';
import { readLanes } from './groundtraffic.js';
import { readWaterContacts } from './watercontact.js';
import { readWaves } from './waves.js';

// The attributes of <Grounds>, or of one <Ground>, and the numbers of the ground they set: name, least, most.
const NUMBERS = {
  Spread: ['spread', 0.5, 6],
  Height: ['height', 0.1, 6],
  Widest: ['widest', 2000, 24000],
  Half: ['half', 1000, 12000],
  Cell: ['cell', 20, 200],
  Margin: ['margin', 1000, 10000],
  Reach: ['reach', 10000, 200000],
  Ceiling: ['ceiling', 200, 10000],
  Clear: ['clearance', 0, 1000],
  Look: ['look', 0, 1000],
  Deadly: ['deadly', 0.01, 10],
  Steepest: ['steepest', 0.2, 20],
  Mountains: ['mountains', 0, 10000],
  Floor: ['floor', -100000, 100000],
  More_Plants: ['morePlants', 0, 10],
  Most_Things: ['mostThings', 0, 100000],
  Fly_Over: ['flyOver', 0, 2000]
};
const MADE_CELL = 20; // the ground of a made map is as fine as the map
const isNo = text => /^\s*(no|false|0)\s*$/i.test(text || '');

export function readBattleGround(node) {
  const { File: file = '', Setting: setting = '', Value: value } = node?.attrs || {};
  if (!file.trim() || !setting || !Number.isFinite(parseFloat(value))) return null;
  return { file: file.trim(), setting, value: parseFloat(value) };
}

function readNumbers({ attrs }) {
  const numbers = {};
  for (const [attribute, [name, least, most]] of Object.entries(NUMBERS)) {
    const value = parseFloat(attrs[attribute]);
    if (Number.isFinite(value)) numbers[name] = Math.min(most, Math.max(least, value));
  }
  if (attrs.Buildings !== undefined) numbers.keepsBuildings = !isNo(attrs.Buildings);
  if (attrs.Falling_Craft !== undefined) numbers.craftFall = !isNo(attrs.Falling_Craft);
  if (attrs.Ways) numbers.ways = attrs.Ways.trim().replace(/\.xml$/i, '');
  return numbers;
}

const wordsOf = text => (text || '').split(/[\s,|]+/).filter(Boolean);

// Two numbers in order, or null.
function rangeOf(text) {
  const [from, to] = wordsOf(text).map(Number);
  return Number.isFinite(from) && to > from ? [from, to] : null;
}

// The <City> of a <Ground>: how the city on the map goes on (groundcity.js). Heights and places are those of the map.
function readCity(node) {
  if (!node) return {};
  const { attrs } = node,
    names = text => wordsOf(text).map(word => word.toUpperCase());
  return {
    city: {
      level: parseFloat(attrs.Level) || 0,
      lots: rangeOf(attrs.Lots),
      open: parseFloat(attrs.Open) || 0,
      avenue: rangeOf(attrs.Avenue),
      quays: rangeOf(attrs.Quays),
      canal: rangeOf(attrs.Canal),
      towers: names(attrs.Towers),
      lines: names(attrs.Lines),
      wall: attrs.Wall || '',
      onWalls: wordsOf(attrs.On_Walls)
    }
  };
}

// The numbers of one <Ground>. A map made for such a battle keeps its size and heights, and how fine it is unless its own
// row says otherwise.
function numbersOf(row, shared) {
  const own = readNumbers(row),
    country = readCountry(row.child('Country'));
  if (isNo(row.attrs.Made ?? 'No')) return { ...shared, ...own, ...readCity(row.child('City')), ...(country ? { country } : {}) };
  const hasCountry = !!country || !isNo(row.attrs.Country ?? 'No');
  return {
    ...shared,
    cell: MADE_CELL,
    ...own,
    spread: 1,
    height: 1,
    isMade: true,
    ...(hasCountry ? { hasCountry: true } : {}),
    ...(country ? { country } : {}),
    isDrawn: !isNo(row.attrs.Drawn),
    notSolid: wordsOf(row.attrs.Not_Solid)
  };
}

const mapFile = name => name.trim().replace(/\.ted$/i, '') + '.TED';

export function readGroundFile(text) {
  const root = parseXML(text).child('Grounds');
  if (!root) return { grounds: [], notWith: [] };
  const shared = readNumbers(root),
    weathers = readWeathers(root.child('Weathers')),
    times = readTimes(root.child('Times')),
    lampNames = readLampNames(root.child('Lamps')),
    sharedClouds = readClouds(root.child('Clouds'));
  const readGround = row => {
    const clouds = readClouds(row.child('Clouds')) || sharedClouds,
      lights = readLights(row, lampNames),
      lanes = readLanes(row),
      looks = readPropLooks([row, root]),
      far = readPropFar([row, root]),
      waves = readWaves(row.child('Waves') || root.child('Waves')),
      contacts = readWaterContacts([row, root]);
    return {
      map: mapFile(row.attrs.Map),
      name: row.attrs.Name || '',
      isOffered: !isNo(row.attrs.Offered),
      numbers: {
        ...numbersOf(row, shared),
        ...(lanes.length ? { lanes } : {}),
        ...(looks.length ? { looks } : {}),
        ...(far.length ? { far } : {}),
        ...(waves ? { waves } : {}),
        ...(contacts.rows.length ? { waterContacts: contacts.rows } : {}),
        ...(contacts.shotsPass ? { shotsPassWater: true } : {})
      },
      ...(weathers ? { weathers } : {}),
      ...(times && lights.length ? { times, lights } : {}),
      ...(clouds ? { clouds } : {})
    };
  };
  return {
    notWith: wordsOf(root.attrs.Not_With),
    grounds: root
      .all('Ground')
      .filter(row => row.attrs.Map)
      .map(readGround)
  };
}

const files = new Map();

async function loadGrounds(file) {
  const text = await fetchText(`DATA/XML/GROUNDS/${file.toUpperCase()}.XML`).catch(() => null);
  if (!text) return [];
  const { grounds, notWith } = readGroundFile(text);
  if (notWith.some(type => db.type(type))) return [];
  // the maps a player can choose for a battle on land, under the name their file has
  const { land, custom } = await skirmishMaps(),
    known = new Map([...land, ...custom.land].map(name => [name.toUpperCase(), name])),
    found = [];
  for (const ground of grounds) {
    const map = known.get(ground.map.toUpperCase());
    if (map) found.push({ ...ground, map });
    else if (!ground.isOffered && (await loadMapHeader(ground.map))?.kind === 1) found.push(ground);
  }
  return found;
}

// The grounds of a mode that this game has: { map, name, isOffered, numbers, weathers, times, lights, clouds }.
export function groundsOf(mode) {
  if (!mode?.ground) return Promise.resolve([]);
  const key = mode.ground.file.toUpperCase();
  if (!files.has(key)) files.set(key, loadGrounds(key));
  return files.get(key);
}

export const offeredGrounds = async mode => (await groundsOf(mode)).filter(ground => ground.isOffered);

// Whether settings of a mode ask for a battle over the ground.
export const asksForGround = (mode, settings) => !!mode?.ground && settings?.[mode.ground.setting] === mode.ground.value;

// Takes the value that asks for a ground out of a setting. The settings are the mode's own, read from its file.
function withoutValue(setting, value) {
  setting.random = setting.random.filter(chance => chance !== value);
  if (setting.maximum !== value || setting.minimum >= value) return;
  setting.maximum = value - setting.step;
  if (setting.choices.length) setting.choices.pop();
}

// Modes just read, without the choice of a ground where this game has no map for it.
export async function withKnownGrounds(modes) {
  for (const mode of modes) {
    if (!mode.ground || (await offeredGrounds(mode)).length) continue;
    const { setting: name, value } = mode.ground,
      settings = [...mode.pages.flatMap(page => page.groups.flatMap(group => group.settings)), ...(mode.scoreScreen?.settings || [])];
    for (const setting of settings) if (setting.name === name && !setting.info && !setting.toggle) withoutValue(setting, value);
  }
  return modes;
}
