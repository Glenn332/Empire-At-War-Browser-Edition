// Changed XML values of object types and hard points for one battle: a game mode with a stat editor sets them, and they go
// back to the game's own when the battle ends, so no other battle sees them. They are kept per game mode and per game and
// mod set (Forces of Corruption, Empire at War, each mod list).
import { db } from '../gamedata.js';
import { loadContent } from '../content.js';

// Lazily filled lookups an object type keeps for its values; they are dropped after a change so the new value is read.
const TYPE_CACHES = ['_raw', '_num', '_bool', '_list', '_beh', '_cat', '_own', '_props', '_levels', '_landBeh'];

// Tags whose spelling cannot be told from their lower-case key.
const SPELLED = ['Space_FOW_Reveal_Range', 'Land_FOW_Reveal_Range'];

// Fields whose value names other objects the editor can open: projectiles, hard points, squadron and company members.
const LINK_FIELDS = [
  'Projectile_Types',
  'Fire_Projectile_Type',
  'HardPoints',
  'Squadron_Units',
  'Company_Units',
  'Unique_Ground_Unit',
  'Unique_Space_Unit',
  'Variant_Of_Existing_Type'
];

const upper = text =>
  String(text || '')
    .trim()
    .toUpperCase();

export const objectKey = object => (db.hardpoint(object.name) === object ? 'hardpoint:' : 'type:') + upper(object.name);
export const objectOf = key => {
  const [kind, name] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  return kind === 'hardpoint' ? db.hardpoint(name) : db.type(name);
};
export const findObject = name => db.type(name) || db.hardpoint(name) || null;

// Every value the object has, its own and those it takes from the type it is a variant of, as [field, text] pairs.
export function fieldsOf(object) {
  const seen = new Map();
  for (let at = object, guard = 0; at && guard < 16; at = at.parent, guard++)
    for (const [field, values] of at.props) if (!seen.has(field)) seen.set(field, values);
  const named = new Map(SPELLED.concat(LINK_FIELDS).map(field => [field.toLowerCase(), field]));
  return [...seen].map(([field, values]) => [named.get(field) || prettyField(object, field), values.length ? values[values.length - 1] : '']);
}

// The XML tag as written in the data where the object holds it, else the lower-case key.
function prettyField(object, field) {
  return field.replace(/(^|_)([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());
}

export function linksOf(object) {
  const out = [];
  for (const field of LINK_FIELDS)
    for (const name of object.list(field)) {
      const target = findObject(name);
      if (target && !out.includes(target)) out.push(target);
    }
  return out;
}

const isNumber = text => /^\s*-?\d+(\.\d+)?\s*$/.test(String(text));
export const looksNumeric = text => isNumber(text);

function forgetCaches() {
  for (const group of [db.types, db.hardpoints])
    for (const object of group.values()) for (const cache of TYPE_CACHES) if (object[cache] !== undefined) object[cache] = undefined;
}

export class ObjectValues {
  constructor(modeId) {
    this.storageKey = `swr-${modeId.toLowerCase()}-stats`;
    this.contentKey = 'unknown';
    this.contentLabel = '';
    this.changes = new Map(); // object key -> Map(field lower case -> text)
    this.originals = new Map(); // object key -> Map(field lower case -> original value array or null)
  }

  async load() {
    const content = await loadContent().catch(() => null);
    const mods = (content?.mods || []).map(mod => (mod.workshop ? 'workshop ' + mod.workshop : String(mod.name).toLowerCase()));
    this.contentKey = (content?.edition || 'foc') + (mods.length ? '|' + mods.join('+') : '');
    this.contentLabel =
      (content?.edition === 'eaw' ? 'Empire at War' : 'Forces of Corruption') + (mods.length ? ' + ' + content.mods.map(mod => mod.name).join(' + ') : '');
    const all = this.readAll()[this.contentKey] || {};
    for (const [key, fields] of Object.entries(all)) {
      const object = objectOf(key);
      if (!object) continue;
      for (const [field, text] of Object.entries(fields)) this.write(object, key, field, text);
    }
    forgetCaches();
  }

  readAll() {
    try {
      return JSON.parse(localStorage.getItem(this.storageKey) || '{}') || {};
    } catch {
      return {};
    }
  }

  persist() {
    const all = this.readAll(),
      mine = {};
    for (const [key, fields] of this.changes) if (fields.size) mine[key] = Object.fromEntries(fields);
    if (Object.keys(mine).length) all[this.contentKey] = mine;
    else delete all[this.contentKey];
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(all));
    } catch {}
  }

  write(object, key, field, text) {
    const lower = field.toLowerCase();
    if (!this.originals.has(key)) this.originals.set(key, new Map());
    const originals = this.originals.get(key);
    if (!originals.has(lower)) {
      const own = object.props.get(lower);
      originals.set(lower, own ? own.slice() : null);
    }
    object.props.set(lower, [String(text)]);
    if (!this.changes.has(key)) this.changes.set(key, new Map());
    this.changes.get(key).set(lower, String(text));
  }

  set(object, field, text) {
    this.write(object, objectKey(object), field, text);
    forgetCaches();
    this.persist();
  }

  changed(object, field) {
    return !!this.changes.get(objectKey(object))?.has(field.toLowerCase());
  }

  original(object, field) {
    const kept = this.originals.get(objectKey(object))?.get(field.toLowerCase());
    if (kept === undefined) return null;
    return kept ? kept[kept.length - 1] : this.inherited(object, field);
  }

  inherited(object, field) {
    return object.parent ? object.parent.str(field) : '';
  }

  reset(object, field) {
    const key = objectKey(object),
      lower = field.toLowerCase(),
      kept = this.originals.get(key)?.get(lower);
    if (kept === undefined) return;
    if (kept) object.props.set(lower, kept);
    else object.props.delete(lower);
    this.originals.get(key).delete(lower);
    this.changes.get(key)?.delete(lower);
    forgetCaches();
    this.persist();
  }

  resetObject(object) {
    const key = objectKey(object);
    for (const field of [...(this.changes.get(key)?.keys() || [])]) this.reset(object, field);
  }

  resetAll() {
    for (const key of [...this.changes.keys()]) {
      const object = objectOf(key);
      if (object) this.resetObject(object);
    }
    this.changes.clear();
    this.persist();
  }

  changedObjects() {
    return [...this.changes]
      .filter(([, fields]) => fields.size)
      .map(([key]) => objectOf(key))
      .filter(Boolean);
  }

  // Puts the game's own values back for the rest of the session without forgetting the saved changes.
  restoreGameValues() {
    for (const [key, fields] of this.originals) {
      const object = objectOf(key);
      if (!object) continue;
      for (const [lower, kept] of fields) {
        if (kept) object.props.set(lower, kept);
        else object.props.delete(lower);
      }
    }
    this.originals.clear();
    forgetCaches();
  }

  // The changes as XML a mod can take over: one element per changed object, with only the changed values.
  exportXml() {
    const lines = ['<?xml version="1.0" ?>', `<!-- Changed values for ${this.contentLabel} -->`, '<Changed_Values>'];
    for (const object of this.changedObjects()) {
      const fields = this.changes.get(objectKey(object));
      lines.push(`\t<${object.tag} Name="${object.name}">`);
      for (const [lower, text] of fields) {
        const tag = fieldsOf(object).find(([field]) => field.toLowerCase() === lower)?.[0] || lower;
        lines.push(`\t\t<${tag}>${text}</${tag}>`);
      }
      lines.push(`\t</${object.tag}>`);
    }
    lines.push('</Changed_Values>', '');
    return lines.join('\n');
  }
}
