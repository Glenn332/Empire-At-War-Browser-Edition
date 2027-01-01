import { fetchText, fetchBinary, fetchBaseFile } from './vfs.js';
import { readOwnLabels, useOwnLabels } from './ownlabels.js';
import { parseXML } from './xml.js';
import {
  LANGUAGES,
  languageId,
  resolveLanguageText,
  setActiveLanguage,
  activeLanguage,
  installedLanguage,
  setInstalledLanguage,
  storedLanguage,
  textFile,
  refreshLanguageViews
} from './language.js';
import { fillFromEnglish } from './languagefallback.js';
import { settleTypes } from './typeorder.js';
import { loadUnitNames } from './game/unitnames.js';

const XML = 'Data/XML/';

let sealed = false;
let categoryMasks = null;
export function categoryMask(name) {
  return categoryMasks?.get(String(name).trim().toUpperCase()) ?? 0n;
}

// A task force line such as "Corvette | Frigate = 0,3" names categories when every part is in the
// GameObjectCategoryType enum; only otherwise are the parts read as object type names. The engine
// reads the line this way round, so a mod object called Corvette does not hide the category.
export function isCategoryList(names) {
  return !!categoryMasks?.size && names.length > 0 && names.every(name => categoryMask(name) !== 0n);
}
const typeNames = new Map(),
  factionNames = new Map();
function sealedLookup(names, map, name) {
  if (!sealed) return map.get(name.trim().toUpperCase());
  let v = names.get(name);
  if (v === undefined && !names.has(name)) {
    v = map.get(name.trim().toUpperCase());
    if (names.size < 50000) names.set(name, v);
  }
  return v;
}
const baseLevelKeys = new Set(['Required_Ground_Base_Level', 'Required_Star_Base_Level']);

export function isLandBaseComponent(type) {
  return (type._basePart ??= type.list('LandBehavior').some(behavior => behavior.toUpperCase() === 'DUMMY_LAND_BASE_LEVEL_COMPONENT'));
}

export class ObjType {
  constructor(tag, name) {
    this.tag = tag;
    this.name = name;
    this.props = new Map();
    this.subs = new Map();
    this.parent = null;
  }
  raw(k) {
    if (sealed) {
      let c = this._raw || (this._raw = new Map());
      let v = c.get(k);
      if (v === undefined) {
        v = this.lookup(k) || null;
        c.set(k, v);
      }
      return v || undefined;
    }
    return this.lookup(k);
  }
  lookup(k) {
    const v = this.props.get(k.toLowerCase());
    if (v) return v;
    return this.parent ? this.parent.lookup(k) : undefined;
  }
  has(k) {
    const v = this.raw(k);
    return !!v && v.some(s => s !== '');
  }
  baseLevels() {
    if (this._levels) return this._levels;
    const n = k => {
      const v = parseFloat(this.str(k));
      return Number.isFinite(v) ? v : NaN;
    };
    let ground = n('Required_Ground_Base_Level'),
      star = n('Required_Star_Base_Level');
    const cost = n('Build_Cost_Credits'),
      structure = this.str('Behavior')
        .split(/[\s,]+/)
        .some(b => b.toUpperCase() === 'DUMMY_GROUND_STRUCTURE');
    const named = /^(yes|true|1)$/i.test(this.str('Is_Named_Hero').trim());
    if (!(n('Base_Level') > 0) && (cost > 0 || cost === -1) && !named && !structure) {
      if (!(ground > 0) && !(star > 0)) ground = 1;
      else if (ground > 0) star = 0;
    }
    return (this._levels = { Required_Ground_Base_Level: ground, Required_Star_Base_Level: star });
  }
  str(k, def = '') {
    const v = this.raw(k);
    return v && v.length ? v[v.length - 1] : def;
  }
  num(k, def = 0) {
    if (sealed) {
      const c = this._num || (this._num = new Map());
      let v = c.get(k);
      if (v === undefined) {
        v = baseLevelKeys.has(k) ? this.baseLevels()[k] : parseFloat(this.str(k));
        c.set(k, v);
      }
      return Number.isFinite(v) ? v : def;
    }
    const v = parseFloat(this.str(k));
    return Number.isFinite(v) ? v : def;
  }
  bool(k, def = false) {
    if (sealed) {
      const c = this._bool || (this._bool = new Map());
      let v = c.get(k);
      if (v === undefined) {
        v = this.str(k).toLowerCase();
        c.set(k, v);
      }
      if (!v) return def;
      return v === 'yes' || v === 'true' || v === '1';
    }
    const v = this.str(k).toLowerCase();
    if (!v) return def;
    return v === 'yes' || v === 'true' || v === '1';
  }
  list(k) {
    if (sealed) {
      const c = this._list || (this._list = new Map());
      let v = c.get(k);
      if (v === undefined) {
        const r = this.raw(k);
        v = r ? r.flatMap(s => s.split(/[\s,|]+/)).filter(Boolean) : [];
        c.set(k, v);
      }
      return v.slice();
    }
    const v = this.raw(k);
    if (!v) return [];
    return v.flatMap(s => s.split(/[\s,|]+/)).filter(Boolean);
  }
  tuples(k) {
    const v = this.raw(k);
    if (!v) return [];
    return v
      .map(s =>
        s
          .split(',')
          .map(x => x.trim())
          .filter(x => x !== '')
      )
      .filter(t => t.length);
  }
  vec(k, def = [0, 0, 0]) {
    const v = this.str(k);
    if (!v) return def;
    const n = v
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(parseFloat);
    return n.length ? n : def;
  }
  sub(k) {
    const v = this.subs.get(k.toLowerCase());
    if (v) return v;
    return this.parent ? this.parent.sub(k) : [];
  }
  behaviors() {
    if (!this._beh) this._beh = new Set([...this.list('Behavior'), ...this.list('SpaceBehavior')].map(s => s.toUpperCase()));
    return this._beh;
  }
  ownCategories() {
    return (this._own ||= new Set(this.list('CategoryMask').map(s => s.toUpperCase())));
  }
  // A company or squadron is of the categories of the units in it, whatever its own CategoryMask says: a platoon
  // without a mask whose soldiers are Infantry | Clone is both, as in the original game.
  statedCategories(seen = new Set()) {
    seen.add(this);
    for (const list of ['Squadron_Units', 'Company_Units']) {
      const members = this.list(list)
        .map(name => db.type(name))
        .filter(member => member && !seen.has(member));
      if (members.length) return new Set(members.flatMap(member => [...member.statedCategories(new Set(seen))]));
    }
    return new Set(this.ownCategories());
  }
  categories() {
    if (!this._cat) {
      const own = this.statedCategories();
      if (categoryMasks) {
        let m = 0n;
        for (const n of own) m |= categoryMasks.get(n) ?? 0n;
        if (m) for (const [n, v] of categoryMasks) if (v & m) own.add(n);
      }
      this._cat = own;
    }
    return this._cat;
  }
}

function crc32(str) {
  let c,
    crc = 0xffffffff;
  for (let i = 0; i < str.length; i++) {
    c = (crc ^ str.charCodeAt(i)) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export const typeHasProperty = (t, name) =>
  !!t &&
  (t._props ||= new Set(
    t
      .str('Property_Flags')
      .split('|')
      .map(x => x.trim().toUpperCase())
      .filter(Boolean)
  )).has(String(name).trim().toUpperCase());
// Whether any object type in the loaded data carries a property, so a script's filter text can be told apart from a
// category or a type name.
let usedProperties = null;
export function isPropertyList(names) {
  if (!usedProperties) {
    usedProperties = new Set();
    for (const type of db.types.values()) {
      typeHasProperty(type, '');
      for (const name of type._props) usedProperties.add(name);
    }
  }
  return names.length > 0 && names.every(name => usedProperties.has(name.toUpperCase()));
}
export function selectionBoxColors(faction) {
  const c = db.constants,
    pick = c.bool('Use_Neutral_UI_Color', false) ? c.str('Neutral_UI_Color') : db.faction(faction || '')?.str('Color'),
    v = String(pick || '')
      .split(/[\s,]+/)
      .map(parseFloat)
      .filter(Number.isFinite);
  const rgb = v.length >= 3 ? v.slice(0, 3).map(n => Math.round(n)).join(',') : '107,230,117';
  return { stroke: `rgb(${rgb})`, fill: `rgba(${rgb},0.2)` };
}
// the damage share (from damageMod) at or below which a hit counts as reduced by armour: it shows and sounds
// the projectile's armour-reduced detonation when the projectile has one
export const ARMOR_REDUCED_HIT = 0.75;

export const SPAWN_TIERS = 6;
const tierRows = (type, prefix, tech) => {
  if (!(tech >= 0 && tech < SPAWN_TIERS)) return [];
  for (let n = Math.floor(tech); n >= 0; n--) {
    const rows = type.tuples(prefix + n);
    if (rows.length) return rows;
  }
  return [];
};
const pairs = rows =>
  rows.flatMap(row => {
    const out = [];
    for (let i = 0; i + 1 < row.length; i += 2) out.push([row[i], parseInt(row[i + 1], 10)]);
    return out;
  });
export function particleFile(typeName) {
  const type = db.type(String(typeName || '').trim());
  return type ? type.str('Space_Model_Name') || type.str('Land_Model_Name') : '';
}

export function spawnList(type, tech) {
  const reserves = pairs(tierRows(type, 'Reserve_Spawned_Units_Tech_', tech)),
    out = [];
  for (const [name, n] of pairs(tierRows(type, 'Starting_Spawned_Units_Tech_', tech))) {
    const t = db.type(name);
    if (!t) continue;
    const start = Number.isFinite(n) ? n : 1,
      r = reserves.find(e => e[0].toUpperCase() === name.toUpperCase()),
      reserve = r && Number.isFinite(r[1]) ? r[1] : 0;
    out.push({ type: t, start, remaining: reserve < 0 ? -1 : reserve + start });
  }
  return out;
}

export function skirmishStation(faction, marker = null) {
  const m = marker || db.type('Team_00_Space_Station');
  const f = (faction || '').toUpperCase();
  for (const n of m ? m.list('Marker_For_Specific_Object_Type') : []) {
    const t = db.type(n);
    if (t && t.list('Affiliation').some(a => a.toUpperCase() === f)) return t;
  }
  return null;
}

export function factionColor(name) {
  const f = db.faction(name),
    m = f && /(\d+)\D+(\d+)\D+(\d+)/.exec(f.str('Color'));
  return m ? '#' + [1, 2, 3].map(i => Math.min(255, +m[i]).toString(16).padStart(2, '0')).join('') : null;
}

export function autoColors(players, teamFactions, palette) {
  const used = new Set(players.filter(p => !p.auto && p.color).map(p => String(p.color).toLowerCase()));
  for (const p of players) {
    if (!p.auto && p.color) continue;
    const own = factionColor(p.faction || teamFactions[p.team]);
    p.color = own && !used.has(own) ? own : palette.find(c => !used.has(c.toLowerCase())) || p.color || palette[0];
    used.add(String(p.color).toLowerCase());
  }
  return players;
}

export function skirmishFactions() {
  const marked = !!db.type('Team_00_Space_Station');
  const playable = [...db.factions.values()].filter(f => /^(yes|true)$/i.test(f.str('Is_Playable')));
  const stationed = marked ? playable.filter(f => skirmishStation(f.name)) : playable;
  return (stationed.length ? stationed : playable).map(f => f.name);
}

export const db = {
  types: new Map(),
  made: new Set(), // the names of the types made while the game runs, which are in none of its files
  typesByCrc: new Map(),
  hardpoints: new Map(),
  factions: new Map(),
  constants: null,
  armorMod: new Map(),
  sfx: new Map(),
  music: new Map(),
  text: new Map(),
  type(name) {
    return name ? sealedLookup(typeNames, this.types, name) : undefined;
  },
  // A type made while the game runs (an Orbital Battlefront's craft from space, see orbitcraft.js): known by its
  // name from now on, also where it was looked up before it was made.
  addType(t) {
    const key = t.name.toUpperCase();
    this.types.set(key, t);
    this.typesByCrc.set(crc32(key), t);
    this.made.add(key);
    for (const n of typeNames.keys()) if (n.trim().toUpperCase() === key) typeNames.delete(n);
  },
  removeType(name) {
    const key = name.toUpperCase();
    this.types.delete(key);
    this.typesByCrc.delete(crc32(key));
    this.made.delete(key);
    for (const n of typeNames.keys()) if (n.trim().toUpperCase() === key) typeNames.delete(n);
  },
  hardpoint(name) {
    return name ? this.hardpoints.get(name.trim().toUpperCase()) : undefined;
  },
  faction(name) {
    return name ? sealedLookup(factionNames, this.factions, name) : undefined;
  },
  t(id) {
    if (!id) return '';
    const s = this.text.get(id.trim().toUpperCase());
    return s ?? id.replace(/^TEXT_/, '').replace(/_/g, ' ');
  },
  damageMod(damageType, armorType) {
    const v = this.armorMod.get((damageType + '|' + armorType).toUpperCase());
    return v === undefined ? 1 : v;
  }
};

// An empty tag in an object type sets nothing, as in the original game: an earlier value of the same tag, or the one
// from Variant_Of_Existing_Type, stays. A value of TBD counts as empty.
const setsNothing = text => text === '' || text === 'TBD';

// (with `inOrder` the objects go there as they come, also those whose name was read before)
function readObjects(root, into, pendingVariants, inOrder) {
  for (const top of root.children) {
    for (const node of top.children) {
      const name = node.attrs.Name;
      if (!name) continue;
      const t = new ObjType(node.tag, name);
      for (const c of node.children) {
        const key = c.tag.toLowerCase();
        // These faction tags share one message sound. The last tag wins and urgent popups have no separate default.
        if (into === db.factions && /^sfxevent_hud_advisor_(message|urgent|hint)$/.test(key)) t.advisorSound = c.text.trim();
        if (c.children.length) {
          let arr = t.subs.get(key);
          if (!arr) t.subs.set(key, (arr = []));
          arr.push(c);
          // A mod may wrap a value list in one more copy of its tag, as Thrawn's Revenge does for the Eclipse:
          // <HardPoints><HardPoints>HP_...</HardPoints></HardPoints>. The original engine reads the names anyway.
          for (const inner of c.all(key)) {
            if (inner.children.length || !inner.text.trim()) continue;
            let values = t.props.get(key);
            if (!values) t.props.set(key, (values = []));
            values.push(inner.text.trim());
          }
        } else {
          const text = c.text.trim();
          if (into === db.types && setsNothing(text)) continue;
          let arr = t.props.get(key);
          if (!arr) t.props.set(key, (arr = []));
          arr.push(text);
        }
      }
      if (inOrder) {
        inOrder.push(t);
        continue;
      }
      into.set(name.toUpperCase(), t);
      if (pendingVariants && t.props.has('variant_of_existing_type')) pendingVariants.push(t);
    }
  }
}

export async function loadFileList(manifest) {
  const txt = await fetchText(XML + manifest);
  if (!txt) return [];
  const out = [];
  const walk = n => {
    for (const c of n.children) {
      if (c.tag.toLowerCase() === 'file') out.push(c.text.trim());
      else walk(c);
    }
  };
  walk(parseXML(txt));
  return out;
}

async function loadText(language) {
  language ??= new URLSearchParams(globalThis.location?.search || '').get('language');
  await findInstalledLanguage();
  applyText(await readText(languageId(language) ?? storedLanguage()));
}

// The game's own text tells which language is installed; a mod may bring text in others.
async function findInstalledLanguage() {
  for (let id = 0; id < LANGUAGES.length; id++)
    if (await fetchBaseFile(textFile(id)).catch(() => null)) {
      setInstalledLanguage(id);
      return;
    }
}

async function readText(requested) {
  const { language, bytes } = await resolveLanguageText(fetchBinary, requested, installedLanguage),
    labels = await readOwnLabels(language);
  const text = parseText(bytes);
  if (language === 0 || !bytes) return { language, text, labels };
  const [english, gameEnglish, gameBytes] = await Promise.all([
    fetchBinary(textFile(0)),
    fetchBaseFile(textFile(0)).catch(() => null),
    fetchBaseFile(textFile(language)).catch(() => null)
  ]);
  // Text the mod wrote itself is right as it is; the game's own knows nothing of what the mod renamed.
  const fromGame = sameBytes(bytes, gameBytes) && !sameBytes(english, gameEnglish);
  return { language, labels, text: fillFromEnglish(text, parseText(english), fromGame ? parseText(gameEnglish) : null) };
}

function sameBytes(left, right) {
  if (!left || !right || left.byteLength !== right.byteLength) return false;
  const leftBytes = new Uint8Array(left),
    rightBytes = new Uint8Array(right);
  return leftBytes.every((byte, index) => byte === rightBytes[index]);
}

function parseText(buf) {
  const text = new Map();
  if (!buf) return text;
  const dv = new DataView(buf);
  const n = dv.getUint32(0, true);
  if (n > Math.floor((buf.byteLength - 4) / 12)) throw new Error('Truncated text DAT index');
  let vp = 4 + n * 12;
  const lens = [];
  for (let i = 0; i < n; i++) lens.push([dv.getUint32(8 + i * 12, true), dv.getUint32(12 + i * 12, true)]);
  if (lens.reduce((bytes, [vl, kl]) => bytes + vl * 2 + kl, vp) > buf.byteLength) throw new Error('Truncated text DAT values');
  const values = [];
  const u16 = new TextDecoder('utf-16le');
  for (const [vl] of lens) {
    values.push(u16.decode(new Uint8Array(buf, vp, vl * 2)));
    vp += vl * 2;
  }
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < n; i++) {
    let k = '';
    for (let j = 0; j < lens[i][1]; j++) k += String.fromCharCode(bytes[vp + j]);
    vp += lens[i][1];
    text.set(k.toUpperCase(), values[i]);
  }
  return text;
}
function applyText({ language, text, labels }) {
  setActiveLanguage(language);
  useOwnLabels(labels);
  db.text.clear();
  for (const [key, value] of text) db.text.set(key, value);
}

let languageQueue = Promise.resolve();
export function switchLanguage(value) {
  const requested = languageId(value);
  if (requested === null) return Promise.reject(new RangeError('Unknown language: ' + value));
  const work = languageQueue.then(async () => {
    const read = await readText(requested),
      previous = activeLanguage;
    applyText(read);
    await refreshLanguageViews({ previous, language: activeLanguage, requested });
    return activeLanguage;
  });
  languageQueue = work.catch(() => {});
  return work;
}

function acyclic(t, parent) {
  for (let p = parent; p; p = p.parent) if (p === t) return null;
  return parent || null;
}

export async function loadGameData(onProgress = () => {}, { language } = {}) {
  typeNames.clear();
  factionNames.clear();
  onProgress('Reading object manifest');
  const [objFiles, hpFiles, sfxFiles] = await Promise.all([
    loadFileList('GameObjectFiles.xml'),
    loadFileList('HardPointDataFiles.xml'),
    loadFileList('SFXEventFiles.xml')
  ]);
  let done = 0;
  const total = objFiles.length + hpFiles.length + sfxFiles.length + 4;
  const tick = label => onProgress(`${label} (${++done}/${total})`, done / total);

  const objTexts = await Promise.all(objFiles.map(f => fetchText(XML + f).then(t => (tick('Units'), t))));
  const objectsOfFiles = objTexts.map(txt => {
    const objects = [];
    if (txt) readObjects(parseXML(txt), db.types, null, objects);
    return objects;
  });
  for (const [key, t] of settleTypes(objectsOfFiles)) db.types.set(key, t);
  for (const t of db.types.values())
    if (t.props.has('variant_of_existing_type')) t.parent = acyclic(t, db.type(t.str('Variant_Of_Existing_Type')));
  for (const t of db.types.values()) db.typesByCrc.set(crc32(t.name.toUpperCase()), t);

  const hpTexts = await Promise.all(hpFiles.map(f => fetchText(XML + f).then(t => (tick('Hardpoints'), t))));
  // mods derive hardpoints with Variant_Of_Existing_Type too; without the parent link they lose health, type and weapons
  const hpVariants = [];
  for (const txt of hpTexts) if (txt) readObjects(parseXML(txt), db.hardpoints, hpVariants);
  for (const h of hpVariants) h.parent = acyclic(h, db.hardpoint(h.str('Variant_Of_Existing_Type')));

  const sfxTexts = await Promise.all(sfxFiles.map(f => fetchText(XML + f).then(t => (tick('Sound events'), t))));
  for (const txt of sfxTexts) if (txt) readObjects(parseXML(txt), db.sfx, null);
  for (const e of db.sfx.values()) e.parent = acyclic(e, db.sfx.get(e.str('Use_Preset').toUpperCase()));

  const factionFiles = await loadFileList('FactionFiles.xml').then(l => (l.length ? l : ['Factions.xml', 'Expansion_Factions.xml']));
  const [gc, music, ...fs] = await Promise.all(
    ['GameConstants.xml', 'MusicEvents.xml', ...factionFiles].map(f => fetchText(XML + f).then(t => (tick('Rules'), t)))
  );
  const constants = new ObjType('GameConstants', 'GameConstants');
  for (const c of parseXML(gc).children[0].children) {
    const key = c.tag.toLowerCase();
    let arr = constants.props.get(key);
    if (!arr) constants.props.set(key, (arr = []));
    arr.push(c.text.trim());
  }
  db.constants = constants;
  for (const [dmg, armor, mod] of constants.tuples('Damage_To_Armor_Mod')) {
    if (armor) db.armorMod.set((dmg + '|' + armor).toUpperCase(), parseFloat(mod));
  }
  for (const txt of fs) if (txt) readObjects(parseXML(txt), db.factions, null);
  const enumXml = await fetchText(XML + 'Enum/GameObjectCategoryType.xml').catch(() => null);
  categoryMasks = new Map();
  for (const n of (enumXml && parseXML(enumXml).children[0]?.children) || []) {
    try {
      categoryMasks.set(n.tag.toUpperCase(), BigInt(n.text.trim()));
    } catch {}
  }
  for (const t of db.types.values()) t._cat = undefined;
  if (music) readObjects(parseXML(music), db.music, null);

  onProgress('Text');
  await Promise.all([loadText(language), loadUnitNames()]);
  sealed = true;
  return db;
}
