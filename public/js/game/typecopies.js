// Copies of types a mode uses in its battles, for modes with <Type_Copies>: the name of a file in Data/XML/Type_Copies. A
// copy is a type of the game or a mod under another name, with the tags that differ written as in the XML of the game. Every
// page of a multiplayer battle builds the same ones from its own files before the battle starts, as made types
// (madetypes.js), so the next battle has none of them.
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { db } from '../gamedata.js';
import { modesWith } from './gamemodes.js';
import { isMade } from './madetypes.js';

const MOST_CRAFT = 24;

// The craft of the copy of a squadron: `lead` flies first, and with `count` it has at least so many, the last kind
// repeated.
function craftOf(base, lead, count) {
  const own = base.list('Squadron_Units'),
    craft = lead ? [lead, ...own.filter(name => name.toUpperCase() !== lead.toUpperCase())] : [...own];
  while (craft.length && craft.length < count) craft.push(craft.at(-1));
  return craft;
}

function readCopy(node) {
  const { Name: name, Of: of, Text: text, Lead: lead = '', Craft: count } = node.attrs,
    base = db.type(of || ''),
    own = name && db.type(name);
  // a game that has a type of this name, or lacks the one to copy, plays without the copy
  if (!name || !base || (own && !isMade(own))) return null;
  const tags = {},
    blocks = [];
  for (const child of node.children)
    if (child.children.length) blocks.push(child);
    else (tags[child.tag] ||= []).push(child.text.trim());
  const most = Math.min(MOST_CRAFT, parseInt(count, 10) || 0);
  if ((lead || most) && !tags.Squadron_Units) tags.Squadron_Units = [craftOf(base, lead.trim(), most).join(', ')];
  return { name, base: base.name, text: text || '', tags, blocks };
}

export function readTypeCopies(text) {
  return (parseXML(text).child('Type_Copies')?.all('Type_Copy') || []).map(readCopy).filter(Boolean);
}

// The copies the modes of this battle use, for useMadeTypes.
export async function typeCopiesOf(setup) {
  const files = new Set((await modesWith('typeCopies', setup)).map(mode => mode.typeCopies)),
    texts = await Promise.all([...files].map(file => fetchText(`DATA/XML/TYPE_COPIES/${file.toUpperCase()}.XML`).catch(() => null)));
  return texts.filter(Boolean).flatMap(readTypeCopies);
}
