import { db, SPAWN_TIERS, spawnList } from '../gamedata.js';
import { fetchText } from '../vfs.js';
import { ownText } from '../ownlabels.js';

// Scripted eras can extend past the last XML loadout. Default leaves both sources alone.
const LAST_ERA = 7;
export function battleEra(value) {
  return Number.isInteger(value) && value >= 0 && value <= LAST_ERA ? value : null;
}

export function eraSelector(className, value, change, placement = null) {
  const select = document.createElement('select');
  select.className = className;
  const label = placement === 'instant' ? ownText('Add ships') : ownText('Battle era');
  select.setAttribute('aria-label', placement === 'instant' ? ownText('Era for new ships') : label);
  select.title = placement
    ? ownText('Choose an era for the next units you add. Existing units keep their selections.')
    : ownText('Default loadout for all teams. Available loadouts depend on the mod and faction.');
  select.add(new Option(placement === 'instant' ? ownText('Add ships: Battle default') : label + ownText(': Default'), ''));
  for (let era = 1; era <= LAST_ERA; era++)
    select.add(new Option(label + (placement === 'instant' ? ownText(': Era ') : ': ') + era, String(era)));
  select.value = battleEra(value) || '';
  select.onchange = () => change(select.value === '' ? null : Number(select.value));
  return select;
}

export function eraTech(era) {
  return Math.min(era, SPAWN_TIERS - 1);
}

export function scriptedLoadout(type, era) {
  // A scripted carrier can list skirmish squadrons in XML but leave SPAWN_SQUADRON
  // out of its behaviours. Running both launch systems would double its complement.
  return era > 0 && !type.behaviors().has('SPAWN_SQUADRON') && !!type.str('Lua_Script');
}

export function spaceLoadout(type, player, era) {
  if (era == null) return spawnList(type, player.techLevel);
  if (scriptedLoadout(type, era)) return [];
  return spawnList(type, eraTech(era));
}

export function unitGlobal(values, governments, unitEra, key) {
  if (unitEra == null) return values.get(key);
  if (key === 'CURRENT_ERA' || key === 'REGIME_INDEX') return unitEra || undefined;
  if (unitEra > 0 && governments.has(key)) return governments.get(key);
  return values.get(key);
}

export async function applyEraGlobals(values, era, files, mixed = false) {
  const defaults = new Map();
  const active = battleEra(era) > 0;
  if (!active && !mixed) return defaults;
  if (active) {
    values.set('CURRENT_ERA', era);
    values.set('REGIME_INDEX', era);
  }

  // Without a galaxy there is no government change. Use the first literal faction
  // assigned to each host by the government scripts, leaving later transfers alone.
  const governments = files.filter(path => /\\Government[^\\]*\.lua$/i.test(path));
  const sources = await Promise.all(governments.map(path => fetchText(path.replace(/\\/g, '/')).catch(() => null)));
  for (const source of sources) {
    if (!source) continue;
    for (const [, key, faction] of source.matchAll(/^[ \t]*GlobalValue\.Set\(\s*["'](\w+_HOST)["']\s*,\s*["'](\w+)["']\s*\)/gm))
      if (!defaults.has(key) && db.faction(faction)) defaults.set(key, faction);
  }
  if (active) for (const [key, faction] of defaults) if (!values.has(key)) values.set(key, faction);
  return defaults;
}
