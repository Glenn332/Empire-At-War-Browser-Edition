// Reads the rows of <Battle_Effects> and the files beside it: words, numbers and colours in attributes, and which row
// counts for a name.
import { db } from '../gamedata.js';
import { clamp } from './groundshape.js';

export const wordsOf = text => (text || '').split(/[\s,|]+/).filter(Boolean);
export const words = text => wordsOf(text).map(word => word.toUpperCase());
export const number = (node, name, fallback, least = 0) => {
  const value = parseFloat(node.attrs[name]);
  return Number.isFinite(value) ? Math.max(least, value) : fallback;
};
export const numberIn = (text, usual, least, most) => {
  const value = parseFloat(text);
  return Number.isFinite(value) ? clamp(value, least, most) : usual;
};
export const isYes = text => /^\s*(yes|true|1)\s*$/i.test(text || '');
export const isNo = text => /^\s*(no|false|0)\s*$/i.test(text || '');
export const file = (node, name) => (node.attrs[name] || '').trim();

export function color(node, name, fallback) {
  const parts = (node.attrs[name] || '').trim().split(/[\s,]+/).map(parseFloat);
  return parts.length === 3 && parts.every(Number.isFinite) ? parts : fallback;
}

// Three numbers from 0 to `most`, or null.
export function colorOf(text, most = 1) {
  const parts = wordsOf(text).map(Number);
  return parts.length === 3 && parts.every(value => value >= 0 && value <= most) ? parts : null;
}

const FARTHEST = 100000; // the drawing cannot count much further

// From where to where what is far off fades: two numbers, the second larger, or null.
export function hazeOf(text) {
  const parts = wordsOf(text).map(value => Math.min(FARTHEST, Number(value)));
  return parts.length === 2 && parts[0] >= 0 && parts[1] > parts[0] ? parts : null;
}

// The row a setting of the mode chooses: { setting, rows: [{ value, ... }] }. None when the setting has no value.
export function rowOf(choice, settings) {
  const value = settings?.[choice?.setting] ?? '';
  return value === '' ? undefined : choice.rows.find(row => row.value === Number(value));
}

// What a row is for: words of a name, * for all of them, and a type that only one game or mod has when it counts there alone.
export const scopeOf = (row, names) => ({ words: words(row.attrs[names]), game: file(row, 'Game') });
const isHere = row => !row.game || !!db.type(row.game);
export const isFor = (row, name) => row.words.some(word => word === '*' || name.includes(word)) && isHere(row);

// The first row whose words the name holds, without those for another game.
export const rowFor = (rows, name) => rows.find(row => isFor(row, name));
