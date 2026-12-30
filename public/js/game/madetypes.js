// Types a mod makes while a conquest runs, such as a player's own version of a ship. Each is a variant of a type of the
// game's or a mod's XML: it names that type, the tags that differ, hardpoints of its own, places added to the model and
// the abilities it has. A made type is plain data, so it goes into saves, battles and other players' maps as it is, and
// each page or thread builds the same type from it. It never changes once made; it can only be retired or removed.
// Rules that name a type (limits, locks, discounts, bonuses) mean its variants as well: see baseOf.
import { db, ObjType } from '../gamedata.js';
import { XNode } from '../xml.js';
import { markedIconName } from '../icons.js';
import { onLanguageChange } from '../language.js';

const NAME = /^[A-Z0-9_]{1,96}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const TAG = /^[A-Za-z][A-Za-z0-9_]{0,95}$/;
const MOST_TYPES = 2000;
const MOST_PARTS = 200;
const MOST_TAGS = 200;
const MOST_ROWS = 200;
const LONGEST_VALUE = 2000;
const LONGEST_TEXT = 60;
const DEEPEST_BLOCK = 6;
const key = name => String(name ?? '').trim().toUpperCase();

const made = new Map();
const madeFrom = new WeakMap();
const boneLists = new WeakMap();
const retired = new WeakSet();
let version = 0;

// The type a made type is a variant of; any other type is its own.
export const baseOf = type => (version && type && madeFrom.get(type)) || type;
export const isMade = type => madeFrom.has(type);
export const isRetired = type => retired.has(type);
export const addedBones = type => boneLists.get(type);
// Changes whenever types come or go, for lists of types that are kept.
export const madeVersion = () => version;
// What the page has now, for the battle thread.
export const madeTypes = () => [...made.values()].map(entry => entry.definition);

// ---- reading a definition, which can come from a script, a save or another player ----

const textOf = (value, longest) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, longest);
const rowsOf = value => (Array.isArray(value) ? value.slice(0, MOST_ROWS) : [value]).map(row => (typeof row === 'boolean' ? (row ? 'Yes' : 'No') : textOf(row, LONGEST_VALUE)));
const tagsOf = tags =>
  Object.fromEntries(
    Object.entries(tags && typeof tags === 'object' ? tags : {})
      .filter(([name]) => TAG.test(name))
      .slice(0, MOST_TAGS)
      .map(([name, value]) => [name, rowsOf(value)])
  );
const listOf = (value, most = MOST_PARTS) => (Array.isArray(value) ? value.slice(0, most) : []);
const numberOf = value => (Number.isFinite(+value) ? +value : 0);

// A part of a type's XML with parts of its own, such as Unit_Abilities_Data, as plain data.
function blockOf(raw, depth = 0) {
  const attrs = Object.entries(raw?.attrs && typeof raw.attrs === 'object' ? raw.attrs : {}).slice(0, MOST_TAGS);
  return {
    tag: textOf(raw?.tag, 96),
    attrs: Object.fromEntries(attrs.map(([name, value]) => [name, textOf(value, LONGEST_VALUE)])),
    text: textOf(raw?.text, LONGEST_VALUE),
    children: depth < DEEPEST_BLOCK ? listOf(raw?.children).filter(child => TAG.test(child?.tag)).map(child => blockOf(child, depth + 1)) : []
  };
}

// The definition as it is kept, or a text that says what is wrong with it.
export function readDefinition(raw) {
  const name = key(raw?.name),
    base = db.type(String(raw?.base ?? ''));
  if (!NAME.test(name)) return 'the name can only have letters, digits and underscores';
  if (!base) return `there is no type called ${raw?.base}`;
  if (isMade(base)) return `${raw.base} is itself a made type`;
  if (!made.has(name) && db.type(name)) return `there is already a type called ${name}`;
  const parts = [];
  for (const part of listOf(raw.parts)) {
    const partName = key(part?.name),
      from = db.hardpoint(String(part?.base ?? ''));
    if (!NAME.test(partName) || !from) return `the hardpoint ${part?.name} has no known base`;
    if (db.hardpoint(partName) && !made.get(name)?.definition.parts.some(own => own.name === partName)) return `there is already a hardpoint called ${partName}`;
    parts.push({ name: partName, base: from.name, tags: tagsOf(part.tags) });
  }
  const bones = listOf(raw.bones).map(bone => ({ name: key(bone?.name), at: [0, 1, 2].map(axis => numberOf(bone?.at?.[axis])), yaw: numberOf(bone?.yaw), pitch: numberOf(bone?.pitch) }));
  if (bones.some(bone => !NAME.test(bone.name))) return 'a place on the model has no name';
  const definition = { name, base: base.name, text: textOf(raw.text, LONGEST_TEXT), tags: tagsOf(raw.tags), parts, bones };
  if (Array.isArray(raw.abilities)) definition.abilities = listOf(raw.abilities).map(ability => textOf(ability, 200));
  if (raw.mark !== undefined) {
    if (!COLOR.test(raw.mark)) return 'the icon mark is not a colour such as #ffcd3c';
    definition.mark = raw.mark;
  }
  if (Array.isArray(raw.blocks)) definition.blocks = listOf(raw.blocks).filter(block => TAG.test(block?.tag)).map(block => blockOf(block));
  if (raw.retired === true) definition.retired = true;
  return definition;
}

// ---- building ----

const withTags = (type, base, tags) => {
  type.parent = base;
  for (const [name, rows] of Object.entries(tags)) type.props.set(name.toLowerCase(), rows.slice());
  type.props.set('variant_of_existing_type', [base.name]);
  return type;
};

export const activatedAbilities = type => type.sub('Unit_Abilities_Data').flatMap(block => block.all('Unit_Ability'));
export const abilityKind = ability => key(ability.val('Type'));
// The entry among a type's Abilities that an activated ability works with.
export function abilityDetails(type, ability) {
  const name = key(ability.val('GUI_Activated_Ability_Name'));
  const details = type.sub('Abilities').flatMap(block => block.children);
  return (name && details.find(entry => key(entry.attrs?.Name) === name)) || null;
}
// An ability is named by a type that has it and its kind, as STAR_DESTROYER:TRACTOR_BEAM.
export function findAbility(id) {
  const [owner, kind] = String(id).split(':'),
    type = db.type(owner),
    ability = type && activatedAbilities(type).find(entry => abilityKind(entry) === key(kind));
  return ability ? { type, ability, details: abilityDetails(type, ability) } : null;
}

// The base keeps what works by itself, such as an aura; its activated abilities make way for the chosen ones.
function giveAbilities(type, base, ids) {
  const chosen = ids.map(findAbility).filter(Boolean),
    own = new Set(activatedAbilities(base).map(ability => abilityDetails(base, ability))),
    data = new XNode('Unit_Abilities_Data', { SubObjectList: 'Yes' }),
    details = new XNode('Abilities', { SubObjectList: 'Yes' });
  data.children = chosen.map(entry => entry.ability);
  details.children = [
    ...base
      .sub('Abilities')
      .flatMap(block => block.children)
      .filter(entry => !own.has(entry)),
    ...chosen.map(entry => entry.details).filter(Boolean)
  ];
  type.subs.set('unit_abilities_data', [data]);
  type.subs.set('abilities', [details]);
}

function nodeOf({ tag, attrs, text, children }) {
  const node = new XNode(tag, attrs);
  node.text = text;
  node.children = children.map(nodeOf);
  return node;
}

const textIdOf = definition => 'TEXT_' + definition.name;

// The text of another language comes without the lines of the made types.
onLanguageChange(() => {
  for (const definition of madeTypes()) if (definition.text) db.text.set(textIdOf(definition), definition.text);
}, 0);

function build(definition) {
  const base = db.type(definition.base),
    type = withTags(new ObjType(base.tag, definition.name), base, definition.tags),
    textId = textIdOf(definition);
  for (const part of definition.parts) {
    const from = db.hardpoint(part.base);
    db.hardpoints.set(part.name, withTags(new ObjType(from.tag, part.name), from, part.tags));
  }
  if (definition.text) {
    db.text.set(textId, definition.text);
    type.props.set('text_id', [textId]);
  }
  // looked up directly: what str() has read once, it keeps
  const icon = type.lookup('Icon_Name')?.at(-1);
  if (definition.mark && icon) type.props.set('icon_name', [markedIconName(icon, definition.mark)]);
  if (definition.abilities) giveAbilities(type, base, definition.abilities);
  for (const block of definition.blocks || []) type.subs.set(block.tag.toLowerCase(), [nodeOf(block)]);
  madeFrom.set(type, base);
  if (definition.bones.length) boneLists.set(type, definition.bones);
  db.addType(type);
  return type;
}

function takeAway({ definition }) {
  for (const part of definition.parts) db.hardpoints.delete(part.name);
  db.text.delete(textIdOf(definition));
  db.removeType(definition.name);
}

const setRetired = (entry, on) => {
  if (on) retired.add(entry.type);
  else retired.delete(entry.type);
};
const lasting = ({ retired: none, ...definition }) => JSON.stringify(definition);

// Makes exactly the types of this list, which is that of a conquest. A type that is already there stays the same object.
export function useMadeTypes(list) {
  if (!list?.length && !made.size) return;
  const wanted = new Map();
  for (const raw of (list || []).slice(0, MOST_TYPES)) {
    const definition = readDefinition(raw);
    if (typeof definition === 'string') console.warn(`The type ${raw?.name} is left out: ${definition}`);
    else wanted.set(definition.name, definition);
  }
  let changed = false;
  for (const [name, entry] of made) {
    if (wanted.has(name) && lasting(wanted.get(name)) === entry.json) continue;
    takeAway(entry);
    made.delete(name);
    changed = true;
  }
  for (const [name, definition] of wanted) {
    let entry = made.get(name);
    if (!entry) made.set(name, (entry = { type: build(definition), json: lasting(definition) }));
    else if (!!entry.definition.retired === !!definition.retired) continue;
    entry.definition = definition;
    setRetired(entry, definition.retired);
    changed = true;
  }
  if (changed) version++;
}

// ---- in a conquest ----

// Adds a type to a conquest; what is wrong with it, or null.
export function makeType(galaxy, raw) {
  const definition = readDefinition(raw);
  if (typeof definition === 'string') return definition;
  if (made.has(definition.name)) return `there is already a type called ${definition.name}`;
  if ((galaxy.madeTypes || []).length >= MOST_TYPES) return 'there are too many made types';
  galaxy.madeTypes = [...(galaxy.madeTypes || []), definition];
  useMadeTypes(galaxy.madeTypes);
  return null;
}

// A retired type can no longer be built. Units that have it keep it.
export function retireType(galaxy, type, on) {
  galaxy.madeTypes = (galaxy.madeTypes || []).map(definition => {
    if (definition.name !== key(type.name)) return definition;
    const { retired: none, ...rest } = definition;
    return on ? { ...rest, retired: true } : rest;
  });
  useMadeTypes(galaxy.madeTypes);
}

export function typeInUse(galaxy, type) {
  const units = [...galaxy.fleets.flatMap(fleet => fleet.units), ...galaxy.planets.flatMap(planet => [...planet.garrison, ...planet.groundStructures, ...planet.orbitalStructures])];
  return (
    units.some(unit => unit.type === type || unit.carries === type) ||
    galaxy.planets.some(planet => planet.station === type || Object.values(planet.production || {}).some(queue => queue.some(job => job.type === type)))
  );
}

// Takes a type away for good, unless something still is one; whether it is gone.
export function removeType(galaxy, type) {
  if (!isMade(type) || typeInUse(galaxy, type)) return false;
  const rest = (galaxy.madeTypes || []).filter(definition => definition.name !== key(type.name));
  if (rest.length) galaxy.madeTypes = rest;
  else delete galaxy.madeTypes;
  useMadeTypes(rest);
  return true;
}
