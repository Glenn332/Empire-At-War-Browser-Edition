// The Starfighter modes as the menus know them: their keys and names, the maps they fit, and how many squadrons a side.
import { listMap, loadMapHeader, mapPlaySize, skirmishMaps } from '../ted.js';
import { db } from '../gamedata.js';
import { LAND_MAPS, LAND_NAMES, landMapNear } from './sfland.js';
import { raidReady } from './sflandbase.js';

// The layout of what a Starfighter battle's pages send each other (sfnet.js): the shot rows (shotOut and shot), the
// controls (spacebattlehooks.js encodeDirectState), the snapshot records (writeUnit) and the roster rows. Any change to
// one of them changes this number: a page that joins sends it with its hello, and the host turns away one that differs.
export const SF_NET_FORMAT = 5;

// Deep Strike's targets, as players know them. A battle rolls one unless its set-up names it.
export const DS_VARIANTS = { capital: 'Flagship', station: 'Starbase', convoy: 'Convoy Escort', ground: 'Ground Base' };

// The targets a battle on `map` (loaded) can be against when its set-up names none: the ground base only at a place whose
// land map a raid is fought on, and nothing else on such a land map.
export function dsTargets(map = null) {
  if (map && isRaidMap(map.file)) return ['ground'];
  return Object.keys(DS_VARIANTS).filter(k => k !== 'ground' || (!!raidMaps?.length && raidMaps.includes(landMapNear(map))));
}

// The maps of a raid on a ground base (sfland.js): `file` is one of them; the ones this game or mod has, once looked for
// (null until then, none where it lacks the buildings to raid); a game or mod with none does not offer the target.
export const isRaidMap = file => LAND_MAPS.includes(String(file || '').toUpperCase());
let raidMaps = null;
export const raidMapsKnown = () => raidMaps;
let looking = null;
export const findRaidMaps = () => (looking ||= lookForRaidMaps());
async function lookForRaidMaps() {
  const found = await skirmishMaps().catch(() => null),
    have = new Set([...(found?.land || []), ...(found?.custom?.land || [])].map(m => m.toUpperCase()));
  // (a campaign's map is in no list of the game's)
  for (const [m, name] of Object.entries(LAND_NAMES)) {
    if (!LAND_MAPS.includes(m)) continue;
    const head = await loadMapHeader(m);
    if (head?.kind !== 1) continue;
    const textId = 'SF_LAND_' + name.toUpperCase();
    db.text.set(textId, name);
    listMap(m, { ...head, planet: name, textId, players: 8 });
    have.add(m);
  }
  return (raidMaps = raidReady() ? LAND_MAPS.filter(m => have.has(m)) : []);
}

// The starfighter game modes: their keys, names and the maps they run on. Every mode key used anywhere in the game
// is one of SF_MODES; the keys of the earlier modes are read only where saved settings and links are, through
// sfModeKey.

export const SF_MODES = {
  flash_action: {
    label: 'Flash Action',
    title: 'FLASH ACTION',
    // Starfighter squadrons a side: AI squadrons fill what human pilots leave, and every one can be a player's.
    squads: 10,
    // Ten squadrons a side get lost on the very largest maps (a few mods' maps run past 21,000 a side).
    maxMap: 20200,
    about:
      'Win the opening dogfight to attack first, then destroy the enemy frigates and their flagship. Kills and damage raise morale, and enough of it takes the offense. Lasts up to 20 minutes.'
  },
  bf2_fleet_battle: {
    label: 'Fleet Battle',
    title: 'FLEET BATTLE',
    squads: 64,
    // the counts a set-up may ask for (sfOptions.squads)
    sizes: [96, 84, 64, 32, 22],
    // Its fleets of real-size capital ships need a large map.
    minMap: 12000,
    about:
      'Starfighters fight between two full fleets. Shoot down fighters and corvettes to drain the enemy tickets, and spend Battle Points on Elite craft and Heroes. Large maps only.'
  },
  deep_strike: {
    label: 'Deep Strike',
    title: 'DEEP STRIKE',
    squads: 5,
    // A small raid: room for the target, its cruisers and both launch points, and no more. On a larger map it is fought
    // in an area this wide in the middle of it (sfModeArea).
    minMap: 8000,
    area: 12200,
    about:
      'A raid on a lone capital ship, a starbase, a convoy of six transports or a base on a planet. Attackers have limited tickets to break through its defenses and destroy it before it escapes or help arrives. If one transport escapes, the defenders win. Bomber strikes do most of the damage. Defenders respawn without limit.'
  },
  // Flying lessons, alone, in one craft of each game (sfacademy.js). It needs no setup and takes no map choice.
  flight_academy: {
    label: 'Flight Academy',
    title: 'FLIGHT ACADEMY',
    squads: 1,
    solo: true,
    about: 'Learn the controls one at a time, then use them against a target ship and a drone fighter.'
  }
};

// Keys of the modes before they were renamed (Fleet Battle was the morale tug of war, Starfighter Assault the
// battle-line mode that became the BF2 Fleet Battle), and the short names `?sfmode=` takes.
const ALIASES = {
  fleet_battle: 'flash_action',
  starfighter_assault: 'bf2_fleet_battle',
  flash: 'flash_action',
  fleet: 'flash_action',
  squadrons: 'flash_action',
  bf2: 'bf2_fleet_battle',
  classic: 'bf2_fleet_battle',
  deep: 'deep_strike',
  strike: 'deep_strike',
  academy: 'flight_academy'
};

// The mode key for a key or alias, or null when it names no starfighter mode.
export function sfModeKey(k) {
  if (SF_MODES[k]) return k;
  return ALIASES[k] || null;
}

export const isSfMode = k => !!sfModeKey(k);

// Starfighter squadrons a side in a mode, with the battle's set-up options (`squads`: one of the mode's `sizes`).
export const sfSquadsPerSide = (k, options = null) => {
  const m = SF_MODES[sfModeKey(k)];
  return m?.sizes?.includes(options?.squads) ? options.squads : m?.squads || 5;
};

// Human pilots a battle takes at most, half a side: AI flies the other squadrons.
export const SF_MAX_PILOTS = 16;
// Human pilot seats a side in a mode: one a squadron, up to half of SF_MAX_PILOTS.
export const sfPilotsPerSide = (k, options = null) => Math.min(sfSquadsPerSide(k, options), SF_MAX_PILOTS / 2);

// Whether a mode can be played on a map whose play area is `width` by `height`.
export function sfModeFitsMap(k, width, height) {
  const m = SF_MODES[sfModeKey(k)];
  if (!m) return true;
  const small = Math.min(width, height),
    big = Math.max(width, height);
  return (!m.minMap || small >= m.minMap) && (!m.maxMap || big <= m.maxMap);
}

// Where a battle of mode `k` is fought on a map whose play area runs from `min` to `max`: all of it, or for a mode
// with an area, that much of its middle (or all of a smaller map).
export function sfModeArea(k, min, max) {
  const a = SF_MODES[sfModeKey(k)]?.area;
  if (!a) return { min, max };
  const cx = (min.x + max.x) / 2,
    cy = (min.y + max.y) / 2,
    hx = Math.min(a, max.x - min.x) / 2,
    hy = Math.min(a, max.y - min.y) / 2;
  return { min: { x: cx - hx, y: cy - hy }, max: { x: cx + hx, y: cy + hy } };
}

const limited = k => !!(SF_MODES[sfModeKey(k)]?.minMap || SF_MODES[sfModeKey(k)]?.maxMap);

// Whether a mode can be played on the named map (official, custom or dynamic). A map whose size cannot be read is
// allowed.
export async function sfModeFitsMapFile(k, mapFile) {
  if (isRaidMap(mapFile)) return sfModeKey(k) === 'deep_strike';
  if (!limited(k)) return true;
  const s = await mapPlaySize(mapFile).catch(() => null);
  return !s || sfModeFitsMap(k, s.width, s.height);
}

// Of `list`, the maps mode `k` can be played on.
export async function sfMapsFor(k, list) {
  const ok = await Promise.all(list.map(m => sfModeFitsMapFile(k, m)));
  return list.filter((m, i) => ok[i]);
}

// A synchronous map-list filter for the lobbies: each map's size is read once in the background, `onReady` is called
// when new sizes arrive (to fill the list again), and a map whose size is not known yet stays listed.
export function sfMapFilter(onReady) {
  const sizes = new Map();
  const load = list => {
    const todo = list.filter(m => m && !sizes.has(m));
    if (!todo.length) return;
    for (const m of todo) sizes.set(m, undefined);
    Promise.all(todo.map(m => mapPlaySize(m).then(s => sizes.set(m, s || null), () => sizes.set(m, null)))).then(() => onReady?.());
  };
  // (`target`: Deep Strike's, whose ground base has maps of its own)
  const filter = (k, list, target = '') => {
    if (target === 'ground' && sfModeKey(k) === 'deep_strike') {
      if (!raidMaps) findRaidMaps().then(() => onReady?.());
      return raidMaps || [];
    }
    if (!limited(k)) return list;
    load(list);
    return list.filter(m => {
      const s = sizes.get(m);
      return !s || sfModeFitsMap(k, s.width, s.height);
    });
  };
  filter.preload = load;
  return filter;
}

// Fog of war: only Deep Strike's raid is fought half blind; the other modes are open battles.
export const sfModeFog = k => sfModeKey(k) === 'deep_strike';
