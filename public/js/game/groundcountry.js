// The open country past the edges of a land map: <Country> in a <Ground> (groundfiles.js), with a <Region> for each kind
// of land the map should have around it. groundbeyond.js shapes and paints them, and groundthings.js sows what stands there.
import { clamp } from './groundshape.js';

export const COUNTRY_LANDS = ['Map', 'Plain', 'Ridge', 'Mesa', 'Canyon', 'Wood', 'Dunes', 'Rocks', 'Lake', 'River'];

const LEAST_SHARE = 0.01,
  MOST_SHARE = 100;
const EVERY = [40, 400], // how far apart things may stand, in units
  FROM = [0, 6000], // how far past the battle the regions may begin
  UNTIL = [500, 16000]; // and how far their trees, and the rest of what stands there, may go on
const LAND_BY_LOWER = new Map(COUNTRY_LANDS.map(land => [land.toLowerCase(), land.toLowerCase()]));

const isYes = text => /^\s*(yes|true|1)\s*$/i.test(text || '');
const isNo = text => /^\s*(no|false|0)\s*$/i.test(text || '');
const wordsOf = text => (text || '').split(/[\s,|]+/).filter(Boolean);

function shareOf(text, attr, warn) {
  if (text === undefined) return null;
  const value = parseFloat(text);
  if (!Number.isFinite(value)) {
    warn(`Region: ${attr} is not a number (${text})`);
    return null;
  }
  return clamp(value, 0, 1);
}

function lengthOf(text, name, [least, most], warn) {
  if (text === undefined) return null;
  const value = parseFloat(text);
  if (Number.isFinite(value)) return clamp(value, least, most);
  warn(`${name} is not a number (${text})`);
  return null;
}

// Reads a <Country> node of a <Ground>. Returns null when the tag is absent.
export function readCountry(node, warn = text => console.warn(text)) {
  if (!node) return null;
  const { attrs } = node;
  let mountains = true;
  if (attrs.Mountains !== undefined) {
    if (isNo(attrs.Mountains)) mountains = false;
    else if (!isYes(attrs.Mountains)) warn(`Country: Mountains must be Yes or No (${attrs.Mountains})`);
  }
  const regions = [];
  for (const row of node.all('Region')) {
    const landName = (row.attrs.Land || '').trim(),
      land = LAND_BY_LOWER.get(landName.toLowerCase());
    if (!land) {
      warn(`Region: there is no land ${landName || '(empty)'}`);
      continue;
    }
    let share = 1;
    if (row.attrs.Share !== undefined) {
      const value = parseFloat(row.attrs.Share);
      if (!Number.isFinite(value) || value <= 0) warn(`Region: Share must be more than 0 (${row.attrs.Share})`);
      else share = clamp(value, LEAST_SHARE, MOST_SHARE);
    }
    regions.push({
      land,
      share,
      trees: shareOf(row.attrs.Trees, 'Trees', warn),
      rocks: shareOf(row.attrs.Rocks, 'Rocks', warn),
      plants: shareOf(row.attrs.Plants, 'Plants', warn),
      clearings: shareOf(row.attrs.Clearings, 'Clearings', warn),
      every: lengthOf(row.attrs.Every, 'Region: Every', EVERY, warn),
      things: wordsOf(row.attrs.Things).map(word => word.toUpperCase()),
      layers: wordsOf(row.attrs.Layers).map(word => word.toUpperCase())
    });
  }
  return {
    mountains,
    from: lengthOf(attrs.From, 'Country: From', FROM, warn),
    until: lengthOf(attrs.Until, 'Country: Until', UNTIL, warn),
    restUntil: lengthOf(attrs.Rest_Until, 'Country: Rest_Until', UNTIL, warn),
    regions
  };
}
