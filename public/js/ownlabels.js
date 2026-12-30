// What this edition and the mods with it write on the screen themselves, in the language of the game's text. The code
// says it in English, and the tables in labels/ and the label files of mods say what that is in the other languages. A
// text without a translation stays English.
import { LANGUAGES } from './language.js';
import { fetchText, findFiles } from './vfs.js';
import { parseXML } from './xml.js';

const TABLES = {
  GERMAN: () => import('./labels/german.js'),
  FRENCH: () => import('./labels/french.js'),
  SPANISH: () => import('./labels/spanish.js'),
  ITALIAN: () => import('./labels/italian.js')
};
// The texts with values in them that reach the page as finished lines: from the simulation of a battle, whose words are
// the same on every machine, and from other players.
const LINES_OF_OTHERS = [
  '{name} joined the game.',
  '{name} left the game.',
  '{name} joined the battle',
  '{name} left the battle',
  '{name} disabled',
  '{name} was sent away.',
  '{name} was banned.',
  'An admin set the speed to {speed}.',
  'Loading models ({done})',
  'Loading ships ({done})',
  'Loading units ({done})',
  'Placing the map ({done})',
  'Placing the planets ({done})',
  'Auto resolve is possible in {wait} s',
  'The campaign {name} cannot be started. The installed game and mod files do not contain it.',
  'This browser has no room to keep a game of this size ({size} MB): download it instead.',
  'Lock lost: target {how}',
  'Recharging ({cooldown}s)',
  'Requires {names}',
  'Command post {L}',
  'Team {number}'
];
const MOST_KEPT = 2000;
const BETWEEN = ' · '; // stands between the parts of a line that say things of their own
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

let labels = new Map(),
  templates = [],
  kept = new Map();

const PLACE = /\{(\w+)\}/g;
const fill = (text, values) => text.replace(PLACE, (place, name) => (Object.hasOwn(values, name) ? String(values[name]) : place));

// A text of the code itself. What stands in braces is filled in: ownText('{name} lost', { name }).
export function ownText(english, values) {
  const text = labels.get(english) ?? english;
  return values ? fill(text, values) : text;
}

// A line another part wrote in English, with its values already in it.
export function ownLine(line) {
  if (!labels.size || typeof line !== 'string' || !line) return line;
  const whole = labels.get(line) ?? kept.get(line);
  if (whole !== undefined) return whole;
  let text = line;
  for (const { pattern, names, english } of templates) {
    const found = pattern.exec(line);
    if (!found) continue;
    text = ownText(english, Object.fromEntries(names.map((name, index) => [name, ownLine(found[index + 1])])));
    break;
  }
  if (text === line && line.includes(BETWEEN)) text = line.split(BETWEEN).map(ownLine).join(BETWEEN);
  if (kept.size >= MOST_KEPT) kept.clear();
  kept.set(line, text);
  return text;
}

const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function templateOf(english) {
  const parts = english.split(PLACE), // text, name, text, name, …
    pattern = parts.map((part, index) => (index % 2 ? '([\\s\\S]+?)' : literal(part))).join('');
  return { english, names: parts.filter((_, index) => index % 2), pattern: new RegExp(`^${pattern}$`) };
}

const plain = text => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]).replace(/\\n/g, '\n');
export function readLabelFile(text) {
  const root = parseXML(text).child('Labels');
  return (root?.all('Label') || [])
    .filter(node => node.attrs.Text && node.text.trim())
    .map(node => {
      const english = plain(node.attrs.Text);
      // the spaces around a text that others are put next to are those of the English one
      return [english, english.match(/^\s*/)[0] + plain(node.text.trim()) + english.match(/\s*$/)[0]];
    });
}

// Mods say it in Data/XML/Labels/<language>/*.xml.
async function labelsOfMods(language) {
  const files = await findFiles(`^DATA\\\\XML\\\\LABELS\\\\${language}\\\\[^\\\\]*\\.XML$`).catch(() => []),
    // a file that cannot be read leaves its texts in English
    read = file =>
      fetchText(file.replace(/\\/g, '/'))
        .then(readLabelFile)
        .catch(error => (console.warn(file, error), []));
  return (await Promise.all(files.sort().map(read))).flat();
}

export async function readOwnLabels(id) {
  const language = LANGUAGES[id],
    [own, ofMods] = await Promise.all([TABLES[language]?.().then(module => Object.entries(module.default)) ?? [], labelsOfMods(language)]);
  return { own, ofMods };
}

export function useOwnLabels({ own, ofMods }) {
  labels = new Map([...own, ...ofMods]);
  kept = new Map();
  // the longest first, as it says the most about which line it is
  templates = [...new Set([...LINES_OF_OTHERS, ...ofMods.map(([english]) => english)])]
    .filter(english => english.includes('{') && labels.has(english))
    .sort((a, b) => b.length - a.length)
    .map(templateOf);
}
