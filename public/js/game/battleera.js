import { db, SPAWN_TIERS, spawnList } from '../gamedata.js';
import { fetchText } from '../vfs.js';

// Scripted eras can extend past the last XML loadout. Default leaves both sources alone.
const LAST_ERA = 7;
export function battleEra(value) {
  return Number.isInteger(value) && value >= 0 && value <= LAST_ERA ? value : null;
}

export function eraSelector(className, value, change) {
  const select = document.createElement('select');
  select.className = className;
  select.setAttribute('aria-label', 'Unit era');
  select.title = 'Starting units and reserves for all teams. The available loadouts depend on the mod and faction.';
  select.add(new Option('Unit era: Default', ''));
  select.add(new Option('Unit era: 0 (XML only)', '0'));
  for (let era = 1; era <= LAST_ERA; era++) select.add(new Option('Unit era: ' + era, String(era)));
  select.value = battleEra(value) ?? '';
  select.onchange = () => change(select.value === '' ? null : Number(select.value));
  return select;
}

export function eraTech(era) {
  return Math.min(era, SPAWN_TIERS - 1);
}

export function spaceLoadout(type, player, era) {
  if (era == null) return spawnList(type, player.techLevel);
  // A scripted carrier can list skirmish squadrons in XML but leave SPAWN_SQUADRON
  // out of its behaviours. Running both launch systems would double its complement.
  if (era > 0 && !type.behaviors().has('SPAWN_SQUADRON') && type.str('Lua_Script')) return [];
  return spawnList(type, eraTech(era));
}

export async function applyEraGlobals(values, era, files) {
  if (battleEra(era) === null || era === 0) return;
  values.set('CURRENT_ERA', era);
  values.set('REGIME_INDEX', era);

  // Without a galaxy there is no government change. Use the first literal faction
  // assigned to each host by the government scripts, leaving later transfers alone.
  const governments = files.filter(path => /\\Government[^\\]*\.lua$/i.test(path));
  const sources = await Promise.all(governments.map(path => fetchText(path.replace(/\\/g, '/')).catch(() => null)));
  for (const source of sources) {
    if (!source) continue;
    for (const [, key, faction] of source.matchAll(/^[ \t]*GlobalValue\.Set\(\s*["'](\w+_HOST)["']\s*,\s*["'](\w+)["']\s*\)/gm))
      if (!values.has(key) && db.faction(faction)) values.set(key, faction);
  }
}
