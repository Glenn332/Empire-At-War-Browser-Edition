// How a mod wants shots to look, from <Shots> in <Battle_Effects> or from the file that <Shots File> names in
// Data/XML/Shots. shotstyles.js draws them. A row counts for the shots with one of its words in their name, and the first
// that fits is the one; a row with a Game counts only in the game or mod that has that type.
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { color, file, number, scopeOf, words } from './effectrows.js';

const PALE = [1, 1, 1];
const MOST_ROUNDS = 12;

const muzzleOf = (node, own) => node && { size: number(node, 'Size', 10), seconds: number(node, 'Seconds', 0.1, 0.01), color: color(node, 'Color', own), core: 0.35, sparks: 0 };

const trailOf = (node, own) =>
  node && { seconds: number(node, 'Seconds', 1, 0.05), width: number(node, 'Width', 2), color: color(node, 'Color', own), wave: number(node, 'Wave', 0) };

function tracerOf(node) {
  if (!node) return null;
  const long = number(node, 'Long', 30, 1);
  return {
    wide: number(node, 'Wide', 1),
    long,
    rounds: Math.min(MOST_ROUNDS, Math.round(number(node, 'Rounds', 1, 1))),
    apart: number(node, 'Apart', long * 2, 1),
    stray: number(node, 'Stray', 0)
  };
}

function styleOf(row, scope) {
  const own = color(row, 'Color', PALE),
    tracer = tracerOf(row.child('Tracer')),
    trail = trailOf(row.child('Trail'), own),
    length = number(row, 'Length', 0),
    glow = number(row, 'Glow', 0);
  if (!tracer && !trail && !length && !glow) return null;
  return {
    ...scope,
    color: own,
    length,
    width: number(row, 'Width', 1),
    glow,
    glowColor: color(row, 'Glow_Color', own),
    core: number(row, 'Core', 0),
    wake: number(row, 'Wake', 0),
    tracer,
    muzzle: muzzleOf(row.child('Muzzle'), own),
    trail
  };
}

export function readShots(node) {
  const colors = [],
    styles = [],
    borrowed = [];
  for (const row of node.all('Shot')) {
    const scope = scopeOf(row, 'Shots'),
      as = file(row, 'As'),
      style = styleOf(row, { ...scope, sides: words(row.attrs.Side) }),
      own = color(row, 'Color', null);
    if (as) borrowed.push({ ...scope, craft: words(row.attrs.Craft), as });
    else if (style) styles.push(style);
    else if (own) colors.push({ ...scope, color: own });
  }
  return {
    file: file(node, 'File'),
    thinModels: number(node, 'Thin_Models', 0),
    shipSize: number(node, 'Ship_Size', 1, 0.1),
    colors,
    styles,
    borrowed,
    flashes: node.all('Hit_Flash').map(row => ({
      ...scopeOf(row, 'Files'),
      size: number(row, 'Size', 50),
      seconds: number(row, 'Seconds', 0.3, 0.01),
      color: color(row, 'Color', PALE),
      core: 0.35,
      sparks: number(row, 'Sparks', 0)
    }))
  };
}

// The effects of a mode with the rows of its shot file before those of its own XML.
export async function withShotFile(effects) {
  const name = (effects.Shots?.file || '').replace(/\.xml$/i, '');
  if (!name) return effects;
  const text = /^[\w -]+$/.test(name) && (await fetchText(`DATA/XML/SHOTS/${name.toUpperCase()}.XML`).catch(() => null)),
    root = text && parseXML(text).child('Shots');
  if (!root) {
    console.warn(`Shots: Data/XML/Shots/${name}.xml was not found or is not one`);
    return effects;
  }
  const own = effects.Shots,
    more = readShots(root),
    joined = Object.fromEntries(['colors', 'styles', 'borrowed', 'flashes'].map(kind => [kind, [...more[kind], ...own[kind]]]));
  return { ...effects, Shots: { ...own, ...joined } };
}
