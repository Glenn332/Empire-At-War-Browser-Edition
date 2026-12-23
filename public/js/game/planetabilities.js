import { simRandom } from './simrandom.js';
import { db } from '../gamedata.js';

const key = s =>
  String(s || '')
    .trim()
    .toUpperCase();
const same = (a, b) => key(a) === key(b);
const yes = s => !/^(no|false|0)$/i.test(String(s ?? 'yes').trim() || 'yes');

const holder = p => p.politicalOwner ?? p.owner;

export const planetBonusesOn = p =>
  !!holder(p) && !p.destroyed && (p.currentCorruption ?? -1) !== 0 && !db.faction(holder(p))?.bool('Is_Neutral');

const abilityCache = new WeakMap();
const abilitiesOf = (type, tag) => {
  let byTag = abilityCache.get(type);
  if (!byTag) abilityCache.set(type, (byTag = new Map()));
  let out = byTag.get(tag);
  if (!out)
    byTag.set(
      tag,
      (out = type
        .sub('Abilities')
        .flatMap(n => n.children)
        .filter(a => a.tag.toUpperCase() === tag && yes(a.val('Initially_Enabled', 'Yes'))))
    );
  return out;
};

export function techFactor(g, owner) {
  let sum = 0;
  for (const p of g.planets)
    if (same(holder(p), owner) && planetBonusesOn(p))
      for (const a of abilitiesOf(p.type, 'REDUCE_TECHNOLOGY_PRICE_ABILITY')) sum += Math.min(1, a.num('Price_Reduction_Percentage', 0));
  return Math.max(0.0001, 1 - sum);
}

export function galaxyWideUpgrades(g) {
  const out = {};
  for (const p of g.planets) {
    if (!planetBonusesOn(p)) continue;
    for (const a of abilitiesOf(p.type, 'GALAXY_WIDE_UPGRADE_ABILITY')) {
      const own = (out[holder(p)] ||= { space: [], land: [] });
      for (const [list, tag] of [
        [own.space, 'Space_Upgrade_Type'],
        [own.land, 'Land_Upgrade_Type']
      ]) {
        const name = a.val(tag).trim();
        if (name && db.type(name)) list.push(name);
      }
    }
  }
  return out;
}

export function corruptionUpgrade(faction, corruption) {
  if (!(corruption >= 0)) return null;
  const name = (db.faction(faction)?.list('Automatic_Planetary_Corruption_Upgrade_Type') || [])[corruption];
  return name ? db.type(String(name).trim()) || null : null;
}

export function battleUpgrades(g, planet) {
  const out = galaxyWideUpgrades(g);
  for (const p of g.players || []) {
    const t = corruptionUpgrade(p.faction, planet?.currentCorruption ?? -1);
    if (!t) continue;
    const own = (out[p.faction] ||= { space: [], land: [] });
    own.space.push(t.name);
    own.land.push(t.name);
  }
  for (const u of planet?.upgrades || []) {
    if (!u.mode || !same(u.owner, planet.owner) || !persistentUpgrade(db.type(u.type))) continue;
    const own = (out[planet.owner] ||= { space: [], land: [] });
    (own.built ||= { space: [], land: [] })[u.mode]?.push(u.type);
  }
  return out;
}

const abilityYes = (type, tag) =>
  type.sub('Abilities').some(n => n.children.some(a => a.tag.toUpperCase() === 'BATTLEFIELD_MODIFIER_ABILITY' && yes(a.val(tag, 'No'))));

// Whether an upgrade bought in a battle stays with the planet. Those used up by one shot or bombing run, and those
// whose purchase itself does something once (raises the station, whose level the galaxy keeps, lands a garrison or
// runs a script), are bought anew in each battle.
export function persistentUpgrade(type) {
  if (!type?.behaviors().has('DUMMY_UPGRADE') || type.str('Lua_Script').trim()) return false;
  if ([...type.behaviors()].some(b => b.startsWith('DUMMY_DESTROY_AFTER_'))) return false;
  if (type.bool('Is_Skirmish_Tactical_Super_Weapon') || type.bool('Enable_Special_Weapons') || abilityYes(type, 'Enable_Special_Weapons'))
    return false;
  return !type.sub('Abilities').some(n => n.children.some(a => /^(STARBASE|GARRISON)_UPGRADE_ABILITY$/i.test(a.tag)));
}

// A battle's purchases, for its result.
export function recordBuiltUpgrade(world, type, owner, mode) {
  if (world.campaign && persistentUpgrade(type)) (world.builtUpgrades ||= []).push({ type: type.name, owner, mode });
}

export function storeBuiltUpgrades(planet, built, battleMode) {
  if (planet.destroyed) return;
  for (const u of built || []) {
    const record = { type: u.type, owner: u.owner, mode: u.mode || (battleMode === 'land' ? 'land' : 'space') };
    if (!persistentUpgrade(db.type(record.type))) continue;
    // (a record from an older save does not say which battles it is for: the new one replaces it)
    planet.upgrades = (planet.upgrades || []).filter(
      x => !(same(x.type ?? x, record.type) && (!x.owner || same(x.owner, record.owner)) && (!x.mode || x.mode === record.mode))
    );
    planet.upgrades.push(record);
  }
}

// Upgrades belong to the planet's owner: a conquest ends the former owner's, a failed one the invader's.
export function dropForeignUpgrades(planet) {
  if (planet.upgrades?.length) planet.upgrades = planet.upgrades.filter(u => same(u.owner, planet.owner));
}

// What a side holds as a battle starts: the free upgrades, then those bought in earlier battles on the planet, every
// level of a chain in the order it was bought.
export function giveBattleUpgrades(upgrades, mode, faction, has, give) {
  const own = upgrades?.[faction];
  giveFreeUpgrades(own?.[mode], faction, has, give);
  for (const name of own?.built?.[mode] || []) {
    const type = db.type(name);
    if (type && !has(type)) give(type);
  }
}

export function giveFreeUpgrades(names, faction, has, give) {
  for (const name of names || []) {
    const head = db.type(name);
    if (!head || !head.list('Affiliation').some(n => same(n, faction)) || head.str('Previous_Upgrade_Level_Type').trim()) continue;
    let held = false;
    for (let t = head, seen = new Set(); t && !seen.has(t); t = db.type(t.str('Next_Upgrade_Level_Type').trim())) {
      seen.add(t);
      if (has(t)) {
        held = true;
        break;
      }
    }
    if (!held) give(head);
  }
}

export function stepGambling(g, now, random = simRandom) {
  for (const p of g.planets) {
    const arenas = (p.owner && !p.destroyed ? p.groundStructures : [])
      .filter(u => !u.dead && same(u.owner, p.owner))
      .flatMap(u => abilitiesOf(u.type, 'PLANET_INCOME_GAMBLING_ABILITY').map(a => [u, a]));
    if (!arenas.length) {
      if (p.gambling) p.gambling = null;
      continue;
    }
    const state = (p.gambling ||= { next: 0, mod: 0 });
    if (now + 1e-7 < state.next) continue;
    let mod = 0;
    for (const [, a] of arenas) {
      const lo = a.num('Min_Income_Modifier', 0),
        hi = a.num('Max_Income_Modifier', 0),
        chance = a.num('Chance_To_Win', 0),
        interval = a.num('Evaluation_Interval_In_Secs', 0);
      mod += chance <= random() ? lo * random() : hi * random();
      state.next = now + Math.max(interval, 1);
    }
    state.mod = mod;
  }
}
