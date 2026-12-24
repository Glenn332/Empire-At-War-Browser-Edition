// The sizes of ships and craft in a mode with <True_Sizes>: the name of a file in Data/XML/Sizes that says how long they
// are in metres and how many units a metre is, so all of them are drawn, hit and flown around at one scale. No mode
// shipped with the game has one; without it everything keeps the size its Scale_Factor gives.
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { db } from '../gamedata.js';
import { buildModel, getModelData } from '../model.js';
import { isLandBuilding } from './landmodels.js';

const REACHES = { Length: 'y', Width: 'x', Height: 'z' }; // a model's nose points along y
const MOST_GROWTH = 5;

const names = text => (text || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
const number = (node, name, fallback) => {
  const value = parseFloat(node?.attrs[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const stem = file => file.toUpperCase().replace(/\.ALO$/, '');

function readLengths(node) {
  const lengths = new Map();
  for (const row of node.all('Ship')) {
    const metres = number(row, 'Length', 0);
    if (metres) for (const name of names(row.attrs.Types)) lengths.set(name, metres);
  }
  return lengths;
}

const readShots = node => (node ? node.all('Shot').map(row => ({ words: names(row.attrs.Shots), size: number(row, 'Size', 1) })) : null);

export function readTrueSizes(text) {
  const root = parseXML(text).child('True_Sizes');
  if (!root) return null;
  const craft = new Map();
  for (const row of root.all('Craft')) {
    const reach = Object.keys(REACHES).find(name => number(row, name, 0));
    if (reach) for (const name of names(row.attrs.Models)) craft.set(stem(name), { axis: REACHES[reach], metres: number(row, reach, 0) });
  }
  const hits = root.child('Craft_Hits');
  return {
    unitsPerMetre: number(root, 'Units_Per_Metre', 1),
    // on a map with a shorter side than this, ships shrink with it
    fullSizeMap: number(root, 'Full_Size_Map', 0),
    // what a ship with no known length is of its usual size
    otherShips: number(root, 'Other_Ships', 1),
    ships: readLengths(root),
    craft,
    // what goes for one game or mod alone: Marker is a type only that one has
    games: root.all('Game').map(node => ({ marker: (node.attrs.Marker || '').trim(), modelMetres: number(node, 'Model_Metres', 0), ships: readLengths(node), shipShots: readShots(node.child('Ship_Shots')) })),
    // the ball round a craft that shots have to touch
    craftHits: hits ? { least: number(hits, 'Least', 0), most: number(hits, 'Most', Infinity) } : null,
    // the shots of a ship grow as it does, by the kind of gun
    shipShots: readShots(root.child('Ship_Shots'))
  };
}

const sideOf = (box, axis) => box.max[axis] - box.min[axis];
const longestSide = box => Math.max(sideOf(box, 'x'), sideOf(box, 'y'), sideOf(box, 'z'));

export class TrueSizes {
  constructor(rules, world) {
    const game = rules.games.find(entry => entry.marker && db.type(entry.marker)),
      side = Math.min(world.max.x - world.min.x, world.max.y - world.min.y);
    this.rules = rules;
    this.modelMetres = game?.modelMetres || 0;
    this.lengths = new Map([...rules.ships, ...(game?.ships || [])]);
    this.shipShots = game?.shipShots ? [...game.shipShots, ...(rules.shipShots || [])] : rules.shipShots;
    this.mapShare = rules.fullSizeMap && side > 0 ? Math.min(1, side / rules.fullSizeMap) : 1;
    this.scales = new Map();
    this.shotSizes = new Map();
  }

  // The scale a type is drawn at; 0 for one that keeps its own and while its model is not loaded.
  scaleOf(type) {
    if (this.scales.has(type)) return this.scales.get(type);
    const file = type.str('Space_Model_Name'),
      data = file && getModelData(file);
    if (!data || isLandBuilding(type)) return 0;
    const { box } = buildModel(data, { headless: true }),
      isCraft = type.behaviors().has('FIGHTER_LOCOMOTOR') && !this.lengths.has(type.name.toUpperCase()),
      scale = isCraft ? this.craftScale(type, file, box) : this.shipScale(type, box);
    this.scales.set(type, scale);
    return scale;
  }

  craftScale(type, file, box) {
    const { craft, unitsPerMetre } = this.rules,
      known = craft.get(stem(file)),
      side = known ? sideOf(box, known.axis) : 0;
    if (side > 0) return (known.metres * unitsPerMetre) / side;
    return this.modelMetres * type.num('Scale_Factor', 1) * unitsPerMetre;
  }

  shipScale(type, box) {
    const length = sideOf(box, 'y'),
      own = type.num('Scale_Factor', 1),
      metres = this.lengths.get(type.name.toUpperCase()),
      share = this.rules.unitsPerMetre * this.mapShare;
    if (metres && length > 0) return (metres * share) / length;
    if (!(type.num('Max_Speed', 0) > 0)) return 0;
    return this.modelMetres ? own * this.modelMetres * share : own * this.rules.otherShips;
  }

  // How many times its usual size a ship is.
  growthOf(type) {
    const scale = this.scaleOf(type);
    return scale ? scale / (type.num('Scale_Factor', 1) || 1) : 1;
  }

  craftBall(box, scale) {
    const { craftHits } = this.rules,
      size = longestSide(box) * scale;
    return craftHits ? Math.max(craftHits.least, Math.min(craftHits.most, size), size * 0.55) : 0;
  }

  // How many times its usual size a shot of a ship is.
  shotSize(shooter, shot) {
    const rows = this.shipShots;
    if (!rows || shooter.isFighter || !shooter.type?.num) return 1;
    if (!this.shotSizes.has(shot)) this.shotSizes.set(shot, rows.find(row => row.words.some(word => shot.name.toUpperCase().includes(word)))?.size ?? 1);
    return this.hearing(shooter) * this.shotSizes.get(shot);
  }

  // How much farther than usual the guns of a ship are heard.
  hearing(shooter) {
    if (shooter.isFighter || !shooter.type?.num) return 1;
    return Math.min(MOST_GROWTH, Math.max(1, this.growthOf(shooter.type)));
  }
}

export async function loadTrueSizes(mode, world) {
  const file = (mode?.trueSizes || '').replace(/\.xml$/i, '');
  if (!/^[\w -]+$/.test(file)) return null;
  const text = await fetchText(`DATA/XML/SIZES/${file.toUpperCase()}.XML`).catch(() => null),
    rules = text && readTrueSizes(text);
  if (!rules) console.warn(`True sizes of ${mode.name}: ${file}.xml was not found or is not one`);
  return rules ? new TrueSizes(rules, world) : null;
}
