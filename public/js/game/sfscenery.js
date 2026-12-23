// What of a map's own objects a starfighter battle has, by the host's Map options (sfoptions.js): its scenery, its
// asteroids, its nebulae and ion storms, and its structures, each on or off (SF_MAP_DEFAULTS). Scenery is the
// background's small moons and planets and its other props: made for the RTS's view from above, seen from among the ships
// they hang in space like balls, so a battle leaves it out unless asked. The great low-orbit planet under a battle is not
// scenery (only its top is modelled, and the battle is fought over it) and always stays, as do the map's markers, its
// superweapons' targets and anything a side owns (main.js asks only of the rest). What is left out is neither drawn
// (main.js placeMap) nor solid (sffleetbattle.js mapBlocks, mapFloors, mapSolids); a field left out does nothing either.
import { buildModel, getModelData } from '../model.js';
import { isSuperweaponTarget } from './tacticalsuperweapon.js';
import { db } from '../gamedata.js';
import { SF_SOURCES, sfSource } from './sffactions.js';

export const SF_MAP_DEFAULTS = { scenery: false, asteroids: true, nebulae: true, structures: true };

// How far a starfighter battle sets the map's background below it (a planet, a moon) lower than the map has it (units),
// by mode: the battle's own ships are drawn far larger than the RTS's, and need the room over it. Fleet Battle's fleets
// most. Drawn (main.js placeScenery) and solid (sffleetbattle.js mapFloors) alike.
const BACKDROP_DROP = { bf2_fleet_battle: 6000 },
  BACKDROP_DROP_ELSE = 2500;
export function sfBackdropDrop(mode, o) {
  if (!mode || !o?.type?.bool('In_Background') || !o.pos) return 0;
  // (only what lies below the battle)
  if (o.pos[2] + o.type.num('Layer_Z_Adjust', 0) >= 0) return 0;
  return BACKDROP_DROP[mode] ?? BACKDROP_DROP_ELSE;
}

// The sky a starfighter battle is fought under: map environment `env` with one of its source's own skies (sffactions.js
// `skies`) in place of its first, chosen by the map's name so every player has the same. A source without any, and a
// map that has one of them already, keep the map's. Only the picture changes: the map's lights stay.
export function sfSky(map, env = map.environment) {
  const skies = SF_SOURCES[sfSource()]?.skies;
  if (!skies || !env?.skydomes?.length || skies.some(([n]) => env.skydomes.some(t => t.name.toUpperCase() === n.toUpperCase()))) return env;
  let k = 0;
  for (const c of String(map.file || map.planet || '')) k = (Math.imul(k, 31) + c.charCodeAt(0)) >>> 0;
  const [name, tone] = skies[k % skies.length],
    sky = db.type(name);
  return sky?.has('Space_Model_Name') ? { ...env, skydomes: [sky, ...env.skydomes.slice(1)], skyTone: { sky, tone } } : env;
}

// Draws one mesh material of a sky (render.js setEnvironment, its own copy) at the brightness sfSky gave it; the sun in
// it keeps its own.
export function toneSky(m, tone) {
  if (m.userData.additive) return;
  for (const name of ['diffuse', 'emissive', 'specular']) m.uniforms[name]?.value?.multiplyScalar?.(tone);
}

const PLANET = 20000; // a background object at least this big all round (units) is the battle's planet, not scenery
const sizes = new Map();

// How big map object type t's model is (its largest width, scaled).
function sizeOf(t) {
  if (!sizes.has(t)) {
    const data = getModelData(t.str('Space_Model_Name')),
      b = data && buildModel(data, { headless: true }).box;
    let s = null;
    if (b && !b.isEmpty()) {
      const sx = b.max.x - b.min.x,
        sy = b.max.y - b.min.y,
        sz = b.max.z - b.min.z;
      s = { size: Math.max(sx, sy, sz) * t.num('Scale_Factor', 1) };
    }
    sizes.set(t, s);
  }
  return sizes.get(t);
}

// Which of the Map options map object `o` (a placed object of the map) comes under: 'scenery', 'asteroids', 'nebulae'
// or 'structures'; null for one that always stays.
export function sfMapKind(o) {
  const t = o?.type;
  if (!t || t.bool('Is_Marker') || t.behaviors().has('MARKER') || isSuperweaponTarget(t)) return null;
  if (t.bool('Is_Nebula') || t.bool('Is_Ion_Storm')) return 'nebulae';
  if (t.bool('Is_Asteroid_Field') || /ASTEROID/i.test(t.name) || /ASTEROID/i.test(t.str('Space_Model_Name'))) return 'asteroids';
  if (t.bool('In_Background')) {
    const s = sizeOf(t);
    if (!s || s.size <= 2) return null; // (a placeholder with nothing to see)
    return s.size * (o.scale || 1) < PLANET ? 'scenery' : null;
  }
  return 'structures';
}

// Whether map object `o` is left out of a starfighter battle with set-up options `opts` (setup.sfOptions).
export function sfMapHidden(o, opts) {
  const kind = sfMapKind(o);
  if (!kind) return false;
  const on = opts?.map?.[kind];
  return !(typeof on === 'boolean' ? on : SF_MAP_DEFAULTS[kind]);
}
