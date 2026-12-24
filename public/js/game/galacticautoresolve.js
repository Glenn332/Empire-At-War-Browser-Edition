import { GalacticRandom } from './galacticrandom.js';
import { db } from '../gamedata.js';
import { forceKind } from './galaxy.js';
import { strategicPower, strategicCategories, startingSpawns } from './galacticforces.js';
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';

const key = x => String(x || '').toUpperCase(),
  f = Math.fround;
let categoryMasks = new Map(),
  typeMasks = new WeakMap(),
  nameMasks = new Map(),
  contrastCache = new WeakMap();
const mask = names => names.reduce((m, n) => m | (categoryMasks.get(key(n)) || 0n), 0n);
const typeMask = type => {
  let m = typeMasks.get(type);
  if (m === undefined) {
    m = mask([...strategicCategories(type)]);
    typeMasks.set(type, m);
  }
  return m;
};
const nameMask = name => {
  let m = nameMasks.get(name);
  if (m === undefined) {
    m = mask(name.split(/[\s,|]+/));
    nameMasks.set(name, m);
  }
  return m;
};
const matches = (type, name) =>
  categoryMasks.size ? !!(typeMask(type) & nameMask(name)) : name.split('|').some(n => strategicCategories(type).has(key(n)));
export async function nativeAutoContrast(contrast) {
  const xml = await fetchText('Data/XML/Enum/GameObjectCategoryType.xml');
  categoryMasks = new Map(parseXML(xml || '').children[0]?.children.map(n => [key(n.tag), BigInt(n.text.trim())]) || []);
  typeMasks = new WeakMap();
  nameMasks = new Map();
  contrastCache = new WeakMap();
  let count = 8;
  const list = [],
    value = e => BigInt.asUintN(64, e.mask);
  const bucket = e => {
    const x = (Number(BigInt.asUintN(32, value(e))) ^ 0xdeadbeef) & 0x7fffffff;
    let h = (x % 127773) * 16807 - Math.floor(x / 127773) * 2836;
    if (h < 0) h += 2147483647;
    return h & (count - 1);
  };
  const place = (entry, same) => {
    const after = same.filter(e => value(e) <= value(entry)).at(-1);
    list.splice(same.length ? (after ? list.indexOf(after) + 1 : list.indexOf(same[0])) : list.length, 0, entry);
  };
  for (const [name, weights] of contrast) {
    const entry = { name, weights, mask: mask(name.split(/[\s,|]+/)) };
    if (list.some(e => value(e) === value(entry))) continue;
    if (list.length + 1 > count) {
      count = 2 ** Math.ceil(Math.log2(count < 512 ? count * 8 : list.length + 1));
      const seen = new Map();
      for (const old of [...list]) {
        const b = bucket(old),
          same = seen.get(b) || [];
        if (same.length) {
          list.splice(list.indexOf(old), 1);
          place(old, same);
        }
        same.push(old);
        same.sort((a, b) => (value(a) < value(b) ? -1 : value(a) > value(b) ? 1 : 0));
        seen.set(b, same);
      }
    }
    place(
      entry,
      list.filter(e => bucket(e) === bucket(entry))
    );
  }
  return new Map(list.map(e => [e.name, e.weights]));
}
export function contrastWeight(type, list) {
  if (!list) return 0;
  let cache = contrastCache.get(list);
  if (!cache) {
    cache = new WeakMap();
    contrastCache.set(list, cache);
  }
  if (cache.has(type)) return cache.get(type);
  if (list.types.has(type)) {
    const value = list.types.get(type);
    cache.set(type, value);
    return value;
  }
  let sum = 0,
    count = 0,
    matched = false;
  for (const [category, value] of list.kinds)
    if (matches(type, category)) {
      matched = true;
      if (value !== 1) {
        sum += value;
        count++;
      }
    }
  const value = count ? sum / count : matched ? 1 : 0;
  cache.set(type, value);
  return value;
}
export function namedHero(type, seen = new Set()) {
  if (seen.has(type)) return false;
  seen.add(type);
  return (
    type.bool('Is_Named_Hero') ||
    [...type.list('Company_Units'), ...type.list('Squadron_Units')].some(n => {
      const member = db.type(n);
      return member && namedHero(member, seen);
    })
  );
}
function effective(type, space) {
  for (const name of [...type.list('Company_Units'), ...type.list('Squadron_Units')]) {
    const unique = db.type(db.type(name)?.str(space ? 'Unique_Space_Unit' : 'Unique_Ground_Unit'));
    if (unique) return strategicPower(type) > strategicPower(unique) ? type : unique;
  }
  return type;
}
export function autoCombatant(type, owner, { record = null, station = false, transport = false, space = true, tech = -1 } = {}) {
  const resolved = effective(type, space),
    parts = [];
  if (transport && resolved !== type && forceKind(resolved) !== 'company') transport = false;
  if (!transport) parts.push(resolved);
  const spawns = !transport && tech >= 0 ? startingSpawns(resolved, tech).filter(s => s.count > 0) : [];
  return {
    spawns,
    spawnPower: spawns.reduce((total, spawn) => total + f(strategicPower(spawn.type) * spawn.count), 0),
    type: resolved,
    original: type,
    owner,
    record,
    station,
    transport,
    hero: namedHero(type),
    parts,
    // a ship that is still damaged counts for less (shiprecords.js)
    power: record?.kept?.hull !== undefined ? f(strategicPower(resolved) * record.kept.hull) : strategicPower(resolved)
  };
}
export function specialCombatant(u) {
  const type = u.original,
    children = [...type.list('Company_Units'), ...type.list('Squadron_Units')].map(n => db.type(n)).filter(Boolean);
  return { super: matches(children[0] || type, 'SUPER'), killer: children.some(t => t.bool('Is_Super_Weapon_Killer')) };
}
export function landBomber(g, planet, owner) {
  const tech = g.players.find(p => key(p.faction) === key(owner))?.tech || 0;
  const bomber = t => db.type(t?.str('Land_Bomber_Type'));
  for (const fleet of g.fleets)
    if (fleet.planet === planet && !fleet.leg && key(fleet.owner) === key(owner))
      for (const record of fleet.units) {
        if (record.dead) continue;
        const type = record.type;
        let found = null;
        for (let tier = 0; tier <= Math.min(5, tech) && !found; tier++)
          for (const spawn of startingSpawns(type, tier, true)) {
            for (const name of spawn.type.list('Squadron_Units')) {
              found = bomber(db.type(name));
              if (found) break;
            }
            if (found) break;
          }
        for (const name of [...type.list('Company_Units'), ...type.list('Squadron_Units')]) {
          const actual = bomber(db.type(name));
          if (actual) {
            found = actual;
            break;
          }
        }
        if (found) return found;
      }
  return null;
}
export function orbitBombingRun(g, planet, owner) {
  const tech = g.players.find(p => key(p.faction) === key(owner))?.tech || 0,
    bomber = t => !!t && key(t.str('Ship_Class')) === 'BOMBER',
    members = t => [...t.list('Squadron_Units'), ...t.list('Company_Units')].map(n => db.type(n)).filter(Boolean);
  let count = 0,
    last = null;
  const visit = t => {
    if (bomber(t)) {
      count++;
      last = t;
      return;
    }
    for (let tier = 0; tier <= Math.min(5, tech); tier++)
      for (const spawn of startingSpawns(t, tier, true))
        for (const m of members(spawn.type))
          if (bomber(m)) {
            count++;
            last = m;
          }
  };
  for (const fleet of g.fleets)
    if (fleet.planet === planet && !fleet.leg && key(fleet.owner) === key(owner))
      for (const record of fleet.units) {
        if (record.dead || !record.type) continue;
        visit(record.type);
        for (const m of members(record.type)) visit(m);
      }
  const type = last && last.str('Land_Bomber_Type').trim();
  if (!type || !db.type(type)) return null;
  return { owner, type, count };
}
function buckets(roster, contrast, aggregateOnly) {
  const out = [{ category: null, power: 0 }, ...Array.from(contrast.keys(), category => ({ category, power: 0 }))];
  const add = (type, power) => {
    const row = out.find(entry => entry.category && matches(type, entry.category));
    if (!row && !aggregateOnly) return;
    if (row) row.power += power;
    out[0].power += power;
  };
  for (const u of roster) {
    for (const type of u.parts) add(type, strategicPower(type));
    for (const s of u.spawns || []) add(s.type, f(strategicPower(s.type) * s.count));
  }
  return out;
}
// Each combatant gets one strike. Skip powerless spawns before trying the body or ground base parts.
function firstStrike(combatant) {
  for (const spawn of combatant.spawns || []) {
    if (spawn.count > 0 && strategicPower(spawn.type) > 0) return spawn.type;
  }
  return combatant.parts.find(type => strategicPower(type) > 0);
}

function terrainFactor(type, terrain) {
  if (!terrain) return 1;
  const member = db.type(type.list('Company_Units')[0]) || type;
  return terrain.get(key(member.str('MovementClass').trim())) ?? 1;
}

export function subtractForces(roster, initial, contrast, attackOnly = [], scale = 1, { terrain, space = true } = {}) {
  const out = initial.map(r => ({ ...r }));
  const bonuses = new Map();
  for (const u of roster) {
    const type = db.type(u.type.list('Company_Units')[0]) || db.type(u.type.list('Squadron_Units')[0]) || u.type;
    for (const root of type.sub('Abilities'))
      for (const ability of root.children) {
        const categories = mask(ability.val('Unit_Strength_Category').split(/[\s,|]+/)),
          bonus = f(ability.num('Unit_Strength_Factor', 1) - 1);
        for (let i = 0; i < 32; i++) if (categories & (1n << BigInt(i))) bonuses.set(i, Math.max(bonuses.get(i) || 0, bonus));
      }
  }
  for (const combatant of attackOnly.concat(roster)) {
    const type = firstStrike(combatant);
    if (!type) continue;
    const original = f(strategicPower(type) * scale),
      effectiveness = terrainFactor(type, terrain);
    if (!(original > 0)) continue;
    let factor = 0;
    const cats = typeMask(type);
    for (let i = 0; i < 32; i++) if (cats & (1n << BigInt(i)) && (bonuses.get(i) || 0) > factor) factor = f(bonuses.get(i) + 1);
    const power = f(original * (factor || 1));
    let chosen = 0,
      best = 0,
      weight = 0;
    for (let j = 1; j < out.length; j++)
      if (out[j].power > 0) {
        const contrastValue = contrastWeight(type, contrast.get(out[j].category)),
          effectiveWeight = contrastValue * effectiveness;
        if (!(effectiveWeight > 0)) continue;
        const potential = original * effectiveWeight,
          targetPower = out[j].power,
          score = effectiveWeight * Math.max(0, 1 - ((targetPower - potential) / Math.max(targetPower, potential)) ** 2);
        if (score > best) {
          best = score;
          chosen = j;
          weight = space ? f(contrastValue) : f(f(contrastValue) * f(effectiveness));
        }
      }
    if (!chosen) {
      out[0].power -= power;
      continue;
    }
    const damage = Math.min(f(out[chosen].power), f(power * weight)),
      remaining = f(f(1 - f(damage / f(power * weight))) * original);
    out[chosen].power -= damage;
    out[0].power -= f(damage + remaining);
  }
  return out;
}
const positiveTotal = rows => rows.reduce((n, r) => n + Math.max(0, r.power), 0);
function downgrade(type, budget, allowance) {
  const seen = new Set();
  budget = f(budget);
  while (type && f(strategicPower(type) * allowance) > budget) {
    if (seen.has(type)) return null;
    seen.add(type);
    const name = type.name;
    type = db.type(name.slice(0, -1) + String.fromCharCode(name.charCodeAt(name.length - 1) - 1));
  }
  return type;
}

function transportSurvivors(roster, won, playable, losses) {
  const transports = roster.filter(unit => unit.transport);
  if (won) return new Set(transports);
  const alive = new Set();
  if (!playable || transports.length <= 1) return alive;
  const quota = Math.floor(f(f(f(1 - losses) * transports.length) + 0.5));
  for (const hero of [true, false]) {
    for (const unit of transports) {
      if (alive.size >= quota) return alive;
      if (!!unit.hero === hero) alive.add(unit);
    }
  }
  return alive;
}

function casualties(roster, budget, won, playable, settings, drawIndex, enemyKiller) {
  const alive = transportSurvivors(roster, won, playable, settings.transportLosses),
    stations = new Map(),
    // Only rescued hero transports leave the draw list during transport selection.
    pending = roster.filter(unit => won || !unit.transport || !unit.hero || !alive.has(unit));
  let smallest = null;
  for (const unit of roster) {
    if (!unit.transport && !unit.groundBase && (!smallest || unit.power < smallest.power)) smallest = unit;
  }
  while (pending.length) {
    const priority = pending.findIndex(unit => unit.hero || forceKind(unit.original) === 'ground structure'),
      index = priority >= 0 ? priority : pending.length === 1 ? 0 : drawIndex(pending.length),
      unit = pending.splice(index, 1)[0];
    if (unit.transport) continue;
    if (unit.groundBase) {
      if (won) alive.add(unit);
      continue;
    }
    if (!won && (!playable || (!unit.hero && forceKind(unit.original) === 'ground structure'))) continue;
    if (matches(unit.type, 'SUPER')) {
      if (won || !enemyKiller) {
        alive.add(unit);
        if (unit.station) stations.set(unit, unit.original);
      }
      continue;
    }
    if (unit.spawnPower) budget = Math.max(0, budget - unit.spawnPower);
    if (unit.station) {
      const type = won ? downgrade(unit.original, budget, settings.allowance) : null;
      if (type) {
        alive.add(unit);
        stations.set(unit, type);
        budget = Math.max(0, budget - strategicPower(type));
      }
    } else if (budget > f(unit.power * settings.allowance)) {
      alive.add(unit);
      budget = Math.max(0, budget - unit.power);
    }
  }
  if (won && !alive.size && smallest) {
    alive.add(smallest);
    if (smallest.station) stations.set(smallest, smallest.original);
  }
  return { alive, stations };
}

// Overrun is checked before matching contrast categories. Count the stationed forces themselves.
function overrunPower(roster) {
  let total = 0;
  for (const unit of roster) {
    for (const type of unit.parts) total = f(total + strategicPower(type));
  }
  return total;
}

export function overrunSide(attacker, defender, contrast, constants = db.constants) {
  const multiple = f(constants.num('Overrun_Auto_Resolve_Multiple', 0));
  if (!(multiple > 0)) return -1;
  const attackPower = overrunPower(attacker),
    defensePower = overrunPower(defender),
    weak = attackPower < defensePower ? 0 : 1;
  if (f(Math.min(attackPower, defensePower) * multiple) >= Math.max(attackPower, defensePower)) return -1;
  return (weak === 0 ? attacker : defender).some(unit => unit.hero) ? -1 : weak;
}

function battleWinner(remaining, playable, humanBattle, firstSide) {
  const scores = remaining.map(positiveTotal);
  if (!scores[0] && !scores[1]) return 1;
  if (scores[0] && scores[1] && !humanBattle) {
    if (!playable[firstSide]) return 1 - firstSide;
    if (!playable[1 - firstSide]) return firstSide;
  }
  return scores[firstSide] > scores[1 - firstSide] ? firstSide : 1 - firstSide;
}

export function resolveAutoBattle(
  attacker,
  defender,
  contrast,
  {
    space = true,
    random,
    galacticRandom = new GalacticRandom(),
    constants = db.constants,
    bombardment = null,
    scale = 1,
    terrain = null,
    aggregateOnly = false,
    humanBattle = false
  } = {}
) {
  const settings = {
    allowance: f(constants.num('AutoResolveAttritionAllowanceFactor', 0.333333)),
    transportLosses: f(constants.num('AutoResolveTransportLosses', 0.333333))
  };
  const conditions = { terrain, space },
    rosters = [attacker, defender],
    initial = rosters.map(roster => buckets(roster, contrast, aggregateOnly)),
    support = !space && bombardment ? [{ parts: [bombardment] }] : [],
    remaining = [
      subtractForces(defender, initial[0], contrast, [], 1, conditions),
      subtractForces(attacker, initial[1], contrast, support, 1, conditions)
    ];
  const playable = rosters.map(roster => db.faction(roster[0]?.owner)?.bool('Is_Playable') || false),
    special = rosters.map(roster => roster.map(specialCombatant)),
    supers = special.map(side => side.some(unit => unit.super)),
    killers = special.map(side => side.some(unit => unit.killer));
  if (space && initial.every(rows => rows[0].power <= 0) && !supers.some(Boolean)) {
    return {
      winner: attacker.length > defender.length ? 0 : 1,
      initial,
      remaining,
      retreat: true,
      sides: rosters.map(roster => ({
        alive: new Set(roster),
        stations: new Map(roster.filter(unit => unit.station).map(unit => [unit, unit.original]))
      }))
    };
  }
  // Defending fleets enter first. A lone defending station enters after the attacking fleet.
  const firstSide = space && defender.length && defender.every(unit => unit.station) ? 0 : 1,
    overrun = overrunSide(attacker, defender, contrast, constants);
  let winner = overrun >= 0 ? 1 - overrun : battleWinner(remaining, playable, humanBattle, firstSide);
  if (supers[1] && !killers[0]) winner = 1;
  else if (supers[0] && !killers[1]) winner = 0;

  const result = [],
    drawIndex = random ? count => Math.min(count - 1, Math.floor(random() * count)) : count => galacticRandom.index(count);
  for (const side of [firstSide, 1 - firstSide]) {
    const won = side === winner,
      name = (overrun >= 0 ? 'Retreat' : '') + (won ? 'AutoResolveWinnerAttrition' : 'AutoResolveLoserAttrition'),
      attrition = constants.num(name, overrun >= 0 ? (won ? 0.5 : 0.65) : won ? 0.75 : 0.8),
      residual = remaining[side][0].power,
      lost = initial[side][0].power - residual,
      budget = !won && !playable[side] ? 0 : (residual + lost * f(1 - f(attrition))) * scale;
    result[side] = casualties(rosters[side], budget, won, playable[side], settings, drawIndex, killers[1 - side]);
  }
  return {
    winner,
    initial,
    remaining,
    sides: result,
    retreat: result[1 - winner].alive.size > 0,
    superweaponDestroyed: supers[1 - winner] && killers[winner]
  };
}

export const packContrast = table =>
  table ? [...table].map(([name, w]) => [name, { types: [...w.types].map(([t, v]) => [t.name, v]), kinds: [...w.kinds] }]) : [];
export const unpackContrast = data =>
  new Map(
    (data || []).map(([name, w]) => [
      name,
      {
        types: new Map(
          w.types.flatMap(([n, v]) => {
            const t = db.type(n);
            return t ? [[t, v]] : [];
          })
        ),
        kinds: new Map(w.kinds)
      }
    ])
  );
