// Reads the rows of <Battle_Effects> and the files beside it: words, numbers and colours in attributes, and which row
// counts for a name.
import { db } from '../gamedata.js';

export const words = text => (text || '').toUpperCase().split(/[\s,|]+/).filter(Boolean);
export const number = (node, name, fallback, least = 0) => {
  const value = parseFloat(node.attrs[name]);
  return Number.isFinite(value) ? Math.max(least, value) : fallback;
};
export const file = (node, name) => (node.attrs[name] || '').trim();

export function color(node, name, fallback) {
  const parts = (node.attrs[name] || '').trim().split(/[\s,]+/).map(parseFloat);
  return parts.length === 3 && parts.every(Number.isFinite) ? parts : fallback;
}

// What a row is for: words of a name, * for all of them, and a type that only one game or mod has when it counts there alone.
export const scopeOf = (row, names) => ({ words: words(row.attrs[names]), game: file(row, 'Game') });
const isHere = row => !row.game || !!db.type(row.game);
export const isFor = (row, name) => row.words.some(word => word === '*' || name.includes(word)) && isHere(row);

// The first row whose words the name holds, without those for another game.
export const rowFor = (rows, name) => rows.find(row => isFor(row, name));
