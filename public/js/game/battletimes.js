// The time of day a mode chooses for a battle over land: the <Times> of its file of Data/XML/Grounds. A setting of the mode
// says which, chance or the host decides it before the battle, and every page has the same one. A map has the times it has a
// <Light> for, each with one of the lights of its map file, its haze, and how bright the lamps on it are.
import { hazeOf, rowOf, wordsOf } from './effectrows.js';
import { readDepths } from './grounddepths.js';
import { readHazeLayers } from './hazelayers.js';

const MOST_LAMPS = 16;
const isSame = (one, other) => one.toUpperCase() === other.toUpperCase();

// { setting, rows: [{ value, name }] } of a <Times>, or null.
export function readTimes(node) {
  const setting = (node?.attrs.Setting || '').trim();
  if (!setting) return null;
  const rows = node.all('Time').map(({ attrs }) => ({ value: parseFloat(attrs.Value), name: (attrs.Name || '').trim() }));
  return { setting, rows: rows.filter(({ value, name }) => Number.isFinite(value) && name) };
}

// The groups of lamps of a file, in the order a shader gets them.
export const readLampNames = node => wordsOf(node?.attrs.Names).slice(0, MOST_LAMPS);

// How bright each group is, from "Windows:0.5 Signs:1". One that is not named is as bright as it was made.
function lampsOf(text, names) {
  const lamps = names.map(() => 1);
  for (const word of wordsOf(text)) {
    const [name, bright] = word.split(':'),
      at = names.findIndex(other => isSame(other, name));
    if (at >= 0 && parseFloat(bright) >= 0) lamps[at] = Math.min(4, parseFloat(bright));
  }
  return lamps;
}

// The rows <Light> of a <Ground>: { time, environment (a light of the map file), haze ([from, to] or null), lamps, lampNames, depths,
// hazeLayers (those of its <Air>, null without one) }.
export function readLights(node, lampNames) {
  const rows = node.all('Light').map(row => {
    const { attrs } = row,
      time = (attrs.Time || '').trim();
    return {
      time,
      environment: (attrs.Environment || time).trim(),
      haze: hazeOf(attrs.Haze),
      lamps: lampsOf(attrs.Lamps, lampNames),
      lampNames,
      depths: readDepths(row.child('Depths')),
      hazeLayers: row.child('Air') ? readHazeLayers(row.child('Air')) : null
    };
  });
  if (rows.some(({ time }) => !time)) console.warn('Grounds: a <Light> without a Time is left out');
  return rows.filter(({ time }) => time);
}

// The light of a battle: that of the time its settings ask for, or by chance another one when the map does not have it. Null
// when nothing asks for a time or the map has no lights: it keeps its own.
export function lightFor({ times, lights }, settings, chance) {
  const wished = rowOf(times, settings);
  if (!wished || !lights?.length) return null;
  return lights.find(({ time }) => isSame(time, wished.name)) || lights[Math.floor(chance() * lights.length)];
}

// The light of the map file that a <Light> names, with the haze, its layers, the lamps and depths of its row.
export function environmentOf({ environments = [], environment }, { environment: name, haze, lamps, lampNames, depths, hazeLayers }) {
  const found = environments.find(other => isSame(other.name, name));
  if (!found) console.warn(`Grounds: the map has no light called ${name}`);
  return { ...(found || environment), haze, lamps, lampNames, depths, hazeLayers };
}

// What scripts are told: the name of the time of day, or nothing.
export const timeOfDay = world => world?.ground?.light?.time;
