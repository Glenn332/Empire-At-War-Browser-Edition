// What a ground base's raid (sflandraid.js) is made of, in the base game and in every mod: a side's own anti-aircraft gun,
// shield generator, command center and other buildings, the gun's shot, and the kind of thing they are in space.
import { db } from '../gamedata.js';
import { sfIdentity } from './sffactions.js';

// The land models each side's base is built of, best first: its gun, its shield generator, its command center, and what
// stands about that. By its fleet's name (sffactions.js). They are looked for in the game being played, among what it has
// for that side first (no game has all of them, and most share a generator between sides: then each side takes another of
// the shared ones, so that no two bases look alike).
const REBELS = [
    ['RB_AA-TURRET'],
    ['RB_SHIELD-GENERATOR', 'DSS-02_SHIELD_GENERATOR'],
    ['RB_COMMANDCENTER'],
    ['RB_INFANTRYBARRACKS', 'RB_HEAVYVEHICLEFACTORY', 'RB_LIGHTVEHICLEFACTORY']
  ],
  EMPIRE = [
    ['EB_AATURRET'],
    ['EB_GRAVCONTROLGEN', 'SLD-14_SHIELD_GENERATOR', 'NB_BASESHIELDGEN'],
    ['EB_COMMANDCENTER'],
    ['EB_INFANTRYBARRACKS', 'EB_VEHICLEFACTORY', 'EB_LIGHTFACTORY', 'EB_MEGAADVANCEDWEAPONS']
  ],
  UNDERWORLD = [
    ['UB_TURRETMST50'],
    ['UB_GRAVCONTROLGEN', 'NB_BASESHIELDGEN'],
    ['UB_PALACE'],
    ['UB_BARRACKS', 'UB_HEAVYFACTORY', 'UB_DROIDWORKS', 'UB_BUNKER']
  ],
  BUILT = {
    REBELLION: REBELS,
    NEWREPUBLIC: REBELS,
    EMPIRE,
    ZANN: UNDERWORLD,
    BLACK_SUN: UNDERWORLD,
    MANDALORIANS: [...UNDERWORLD.slice(0, 3), ['MB_ADVBARRACKS', ...UNDERWORLD[3]]],
    CIS: [['SEPERATIST_ANTI_AIRCRAFT_TURRET'], ['SLD-14_SHIELD_GENERATOR'], ['CIS_LOCAL_GOVERNMENT'], ['CIS_INFANTRY_FACTORY', 'CIS_HEAVY_FACTORY', 'CIS_DROID_VEHICLE_FACTORY']],
    REPUBLIC: [['REPUBLIC_ANTI_AIRCRAFT_TURRET'], ['DSS-02_SHIELD_GENERATOR'], ['REPUBLIC_GOVERNMENT_OFFICE'], ['REPUBLIC_BARRACKS', 'REPUBLIC_HEAVY_FACTORY', 'REPUBLIC_LIGHT_FACTORY']]
  };
const LIKE = [/^(?!UC_)\w+_Anti_?Air(craft)?_Turret(_[A-Z])?$/i, /^Power_Generator(_[A-Z])?$/i, /^(?!UC_)\w*(Command_Center(_[A-Z])?|Ground_Palace)$/i],
  PARTS = 3;

const stands = t => !!t?.str('Land_Model_Name'),
  sidesOf = t => t.str('Affiliation').toUpperCase().split(/[\s,|]+/).filter(Boolean),
  fileOf = t => t.str('Land_Model_Name').toUpperCase().replace(/\.ALO$/, ''),
  // (a building itself: no prop, marker, vehicle, place to build one, or story's copy)
  isBuilding = t => stands(t) && /structure/i.test(t.tag) && !/^(cin|multi|template)/i.test(t.tag) && !/^UC_|template|build_pad|dummy|spawner/i.test(t.name),
  found = new Map();

// The names of the types side `faction` has its base of: [gun, generator, command center, [what stands about it]].
export function baseOf(faction) {
  const F = String(faction || '').toUpperCase(),
    key = F + '|' + (sfIdentity(faction) || '');
  if (found.has(key)) return found.get(key);
  const all = [...db.types.values()].filter(isBuilding),
    parts = BUILT[sfIdentity(faction)] || (F.startsWith('EMPIRE') ? EMPIRE : F.startsWith('UNDERWORLD') ? UNDERWORLD : REBELS),
    // the one with that model that is most this side's own
    built = file => {
      const like = all.filter(t => fileOf(t) === file),
        rank = t => {
          const s = sidesOf(t);
          return (s.includes(F) ? 0 : 1000) + s.length;
        };
      return like.sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : 1))[0] || null;
    },
    base = parts.slice(0, PARTS).map((files, k) => {
      const like = all.filter(t => LIKE[k].test(t.name));
      return (files.map(built).find(Boolean) || like.find(t => sidesOf(t).includes(F)) || like[0])?.name;
    });
  base.push(parts[PARTS].map(built).filter(Boolean).slice(0, 3).map(t => t.name));
  // (before the game's data is in there are none)
  if (base.slice(0, PARTS).every(Boolean)) found.set(key, base);
  return base;
}

// What its buildings are in space: a fixed thing with no guns of its own (`null`: this game has none to go by).
let still = null;
export function stillType() {
  if (still && db.type(still.name) === still) return still;
  return (still =
    db.type('Empire_Defense_Satellite_Laser') ||
    [...db.types.values()].find(t => /DUMMY_ORBITAL_STRUCTURE/i.test(t.str('SpaceBehavior')) && /defense_satellite/i.test(t.name) && t.num('Tactical_Health', 0) > 0) ||
    null);
}

// Its anti-aircraft gun's shot: a small laser bolt, green for the Empire's and those like it, blue for the Republic's where
// its game has one, else red.
export function gunShot(faction) {
  const F = String(faction || '').toUpperCase(),
    lasers = [...db.types.values()].filter(t => /laser/i.test(t.name) && t.num('Max_Speed', 0) > 0 && /laser/i.test(t.str('Projectile_Category')));
  for (const colour of [sfIdentity(faction) === 'REPUBLIC' ? 'Blue' : null, F.startsWith('EMPIRE') ? 'Green' : 'Red']) {
    const own =
      colour &&
      (db.type(`Proj_Ship_Small_Laser_Cannon_${colour}`) ||
        lasers.find(t => new RegExp(`(small|fighter|light).*${colour}|${colour}.*(small|fighter|light)`, 'i').test(t.name)) ||
        lasers.find(t => new RegExp(colour, 'i').test(t.name)));
    if (own) return own;
  }
  return lasers[0] || null;
}

// Sides whose mod left the base game's buildings as they are, which would look out of place as theirs.
const NO_BASE = ['UNSC', 'COVENANT'];

// Whether this game has all a raid needs.
export const raidReady = () => !NO_BASE.includes(sfIdentity('Rebel')) && !!(stillType() && gunShot('') && baseOf('REBEL').slice(0, 3).every(Boolean));
