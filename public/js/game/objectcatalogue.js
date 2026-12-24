// Every object type a battle editor can place, sorted into groups: fighter, corvette, frigate, capital, hero, structure
// and prop in space; infantry, vehicle, air, hero, creature, structure and prop on land.
// It is read from the game data alone (models, locomotors, categories, affiliations), so a mod's own units, structures
// and props show up without anything written for that mod.
import { db } from '../gamedata.js';
import { isCompanyType } from './sim.js';
import { shipClass } from './campaignbattle.js';
import { isHeroType } from './instantbattle.js';

const LEFT_OUT_TAGS = /^(cin_|mov_)|projectile|particle|skydome|planet|upgradeobject|container|specialeffect|marker|^miscobject$/i;
const SPACE_LOCOMOTORS = ['STARSHIP_LOCOMOTOR', 'SIMPLE_SPACE_LOCOMOTOR', 'FIGHTER_LOCOMOTOR'];
const STRUCTURE_TAG = /structure|starbase|base|buildable|building|turret|defen/i;

const upper = text =>
  String(text || '')
    .trim()
    .toUpperCase();
const landBehaviors = type => new Set(type.list('LandBehavior').map(upper));
const isMarkerType = type => type.bool('Is_Marker') || type.behaviors().has('MARKER') || landBehaviors(type).has('MARKER');

export const labelOf = type => {
  const text = type.str('Text_ID').trim();
  const shown = text ? db.text.get(upper(text)) : '';
  return shown || type.name.replace(/_/g, ' ');
};

export const affiliationsOf = type => {
  const own = type.list('Affiliation').map(upper);
  if (own.length) return own;
  const first = db.type(type.list('Company_Units')[0] || type.list('Squadron_Units')[0] || '');
  return first ? first.list('Affiliation').map(upper) : [];
};

function squadronMembers() {
  const members = new Set();
  for (const type of db.types.values()) for (const name of type.list('Squadron_Units')) members.add(upper(name));
  return members;
}

// Types the game only makes on its own: death clones swapped in when a unit dies, and the landing craft that carry a
// company down.
function standIns() {
  const names = new Set();
  for (const type of db.types.values()) {
    for (const row of type.tuples('Death_Clone')) for (const part of row) if (db.type(part)) names.add(upper(part));
    for (const key of ['Company_Transport_Unit', 'Landing_Transport_Variant'])
      for (const name of type.list(key)) names.add(upper(name));
  }
  return names;
}

function companyMembers() {
  const members = new Set();
  for (const type of db.types.values())
    if (isCompanyType(type)) for (const name of type.list('Company_Units')) members.add(upper(name));
  return members;
}

function spaceGroupOf(type, squadronParts) {
  if (type.has('Squadron_Units')) return isHeroType(type) ? 'hero' : 'fighter';
  if (!type.has('Space_Model_Name') || isCompanyType(type)) return null;
  const behaviors = type.behaviors();
  if (SPACE_LOCOMOTORS.some(name => behaviors.has(name))) {
    if (squadronParts.has(upper(type.name)) && behaviors.has('FIGHTER_LOCOMOTOR')) return null;
    if (isHeroType(type)) return 'hero';
    const shipSize = shipClass(type);
    return shipSize <= 1 ? 'fighter' : shipSize <= 3 ? 'corvette' : shipSize === 4 ? 'frigate' : 'capital';
  }
  const structure = STRUCTURE_TAG.test(type.tag) || (affiliationsOf(type).length > 0 && type.num('Tactical_Health', 0) > 0);
  return structure ? 'structure' : 'prop';
}

const LAND_LOCOMOTOR = /LOCOMOTOR/;
function landMoverGroup(type) {
  const categories = type.categories();
  if (isHeroType(type)) return 'hero';
  if (landBehaviors(type).has('INDIGENOUS_UNIT') || /indigenous/i.test(type.tag)) return 'creature';
  if (categories.has('AIR') || /flying/i.test(type.str('MovementClass'))) return 'air';
  if (categories.has('INFANTRY') || /infantry/i.test(type.str('MovementClass'))) return 'infantry';
  return 'vehicle';
}

function landGroupOf(type, companyParts, singles) {
  if (isCompanyType(type)) {
    const members = type
      .list('Company_Units')
      .map(name => db.type(name))
      .filter(member => member && member.has('Land_Model_Name'));
    if (!members.length) return null;
    return isHeroType(type) ? 'hero' : landMoverGroup(members[0]);
  }
  if (!type.has('Land_Model_Name')) return null;
  const behaviors = landBehaviors(type);
  const moves = [...behaviors].some(name => LAND_LOCOMOTOR.test(name)) || !!type.str('MovementClass');
  if (moves && !behaviors.has('DUMMY_GROUND_STRUCTURE')) {
    if (!singles && companyParts.has(upper(type.name))) return null;
    return landMoverGroup(type);
  }
  const structure =
    STRUCTURE_TAG.test(type.tag) || type.behaviors().has('DUMMY_GROUND_STRUCTURE') || (affiliationsOf(type).length > 0 && type.num('Tactical_Health', 0) > 0);
  return structure ? 'structure' : 'prop';
}

const catalogues = new Map();

// Every placeable type for one battle kind, as { type, name, label, group, factions, icon } rows sorted by label.
// singles adds the soldiers and vehicles that the game only ever fields inside a company.
export function objectCatalogue(mode, { singles = false } = {}) {
  const key = mode + (singles ? '+singles' : '');
  if (catalogues.has(key)) return catalogues.get(key);
  const squadronParts = squadronMembers(),
    companyParts = companyMembers(),
    madeByTheGame = standIns(),
    rows = [];
  for (const type of db.types.values()) {
    if (LEFT_OUT_TAGS.test(type.tag) || isMarkerType(type) || madeByTheGame.has(upper(type.name))) continue;
    const group = mode === 'space' ? spaceGroupOf(type, squadronParts) : landGroupOf(type, companyParts, singles);
    if (!group) continue;
    rows.push({
      type,
      name: type.name,
      label: labelOf(type),
      group,
      factions: affiliationsOf(type),
      icon: type.str('Icon_Name') || db.type(type.list('Squadron_Units')[0] || type.list('Company_Units')[0] || '')?.str('Icon_Name') || ''
    });
  }
  rows.sort((a, b) => a.label.localeCompare(b.label));
  catalogues.set(key, rows);
  return rows;
}

const factionLabel = name => db.t(db.faction(name)?.str('Text_ID')) || name;

// The rows of some groups that fit a search: { groups, faction, search, singles }.
export function findObjects(mode, { groups, faction, search, singles }) {
  const words = String(search || '').trim().toLowerCase(),
    wanted = groups?.length ? new Set(groups) : null,
    side = upper(faction);
  return objectCatalogue(mode, { singles }).filter(
    row =>
      (!wanted || wanted.has(row.group)) &&
      (!side || row.factions.includes(side)) &&
      (!words || row.label.toLowerCase().includes(words) || row.name.toLowerCase().includes(words))
  );
}

// The factions named by any row, by their shown name.
export function factionsOf(rows) {
  return [...new Set(rows.flatMap(row => row.factions))]
    .map(name => ({ name, label: factionLabel(name) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
