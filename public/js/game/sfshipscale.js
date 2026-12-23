// How big everything is in the starfighter modes. Fleet ships and starfighters alike, in the base game and in a mod,
// are drawn at their real size in metres times one scale, 1.68 units a metre. An X-wing is 22 units long, a Star
// Destroyer about 122 times that and an Executor about 1,450 times.
//
// A fleet ship takes its length from SHIP_LENGTH_M, the faction table or its mod's rule (sffactions.js). One with none
// of them keeps the size-class factor of sim.js; a structure with none keeps its EaW size. A starfighter takes its size
// from CRAFT_SIZE_M or its mod's rule, and one with neither keeps its EaW size.
//
// The scale is fitted to the common 9,200-unit space map, where a Star Destroyer is about 30% of the map. On a smaller
// map every fleet ship shrinks by the same share (the fighters do not), so the fleets still fit. A larger map keeps the
// real sizes.

export const UNITS_PER_METRE = 1.68;
const REFERENCE_MAP = 9200;

// Lengths in metres. The film and Legends ships are their canon lengths; the EaW and Forces of Corruption designs
// (marked *) have no single canon length and are given one that keeps their place among their faction's ships.
export const SHIP_LENGTH_M = {
  // Empire
  Executor_Super_Star_Destroyer: 19000,
  Star_Destroyer: 1600,
  Victory_Destroyer: 900,
  Acclamator_Assault_Ship: 752,
  Broadside_Class_Cruiser: 300, // *
  Imperial_ATAT_Barge: 120, // *
  Tartan_Patrol_Cruiser: 250,
  // Rebel Alliance
  Home_One: 3200, // (its Legends length, as in Thrawn's Revenge; some sources say 1,300)
  Calamari_Cruiser: 1200,
  Alliance_Assault_Frigate: 700,
  Nebulon_B_Frigate: 300,
  Marauder_Missile_Cruiser: 195,
  Corellian_Corvette: 150,
  Corellian_Gunboat: 120,
  Gallofree_Transport: 90,
  // Zann Consortium
  Jedi_Cruiser: 1137, // the Zann Consortium's Venator
  Kedalbe_Battleship: 1200, // *
  Vengeance_Frigate: 600, // *
  Interceptor4_Frigate: 350, // *
  Crusader_Gunship: 250, // *
  Marauder_Underworld: 195,
  Corellian_Corvette_Underworld: 150,
  Underworld_Vehicle_Transport: 100, // *
  // Deep Strike's Tech 5 starbases (*), and the wrecks they leave
  Empire_Star_Base_5: 1800,
  Empire_Star_Base_5_Death_Clone: 1800,
  Rebel_Star_Base_5: 1400,
  Rebel_Star_Base_5_Death_Clone: 1400,
  Underworld_Star_Base_5: 1400,
  Underworld_Star_Base_5_Death_Clone: 1400
};

// Starfighters by model, so every variant of a craft and every hero who flies one is the same size, in any game with
// that model: the size in metres along its length ('y', forward), its width ('x') or its height ('z'). Where published
// sizes differ, this has the one nearest the model; craft marked * have none we know of.
const CRAFT_SIZE_M = {
  rv_xwing: [13.1, 'y'], // (12.5 to 13.4)
  rv_awing: [6.9, 'y'],
  rv_bwing: [16.9, 'x'],
  bwing: [16.9, 'z'], // (Thrawn's Revenge's, modelled on its side)
  rv_ywing: [23.4, 'y'],
  'rv_z-95': [11.8, 'y'],
  'z-95_headhunter': [11.8, 'y'],
  nv_vwing: [7.9, 'y'],
  'v-wing_starfighter': [7.9, 'y'],
  rv_mfalcon: [34.75, 'y'],
  ev_tiefighter: [8.8, 'z'],
  tie_fighter: [8.8, 'z'],
  ev_tie_interceptor: [9.2, 'y'],
  ev_tiebomber: [11, 'x'],
  ev_tie_defender: [9.6, 'x'],
  ev_tieadvanced: [9.2, 'y'],
  ev_tie_phantom: [10.4, 'y'], // *
  ev_tiescout: [9, 'y'], // *
  ev_slave1_space: [21.5, 'z'],
  uv_ig2000: [20, 'y'],
  uv_houndstooth: [37, 'y'], // *
  uv_skipray: [25, 'y'],
  nv_virago: [21, 'z'],
  nv_black_sun_fighter: [16, 'y'], // *
  cis_vulturecis: [6.96, 'y'],
  cis_vulturetrf: [6.96, 'y'],
  // Empire at War Remake 4.0
  rebel_x_wing: [13.1, 'y'],
  rebel_a_wing: [6.9, 'y'],
  rebel_b_wing: [16.9, 'z'],
  rebel_y_wing: [23.4, 'y'],
  rebel_e_wing: [11.2, 'y'],
  rebel_cutlass: [14, 'y'], // *
  'neutral_yt-1300': [34.75, 'y'],
  'neutral_republic_z95_headhunter': [11.8, 'y'],
  'neutral_republic_v-wing': [7.9, 'y'],
  'neutral_republic_arc-170': [12.71, 'y'],
  empire_tie_fighter: [8.8, 'z'],
  empire_tie_interceptor: [9.2, 'y'],
  empire_tie_bomber: [11, 'x'],
  empire_tie_defender: [9.6, 'x'],
  empire_tie_advanced: [9.2, 'y'],
  empire_tie_avenger: [10.4, 'y'],
  empire_tie_hunter: [9.5, 'y'], // *
  empire_tie_scimitar: [13.8, 'y'],
  empire_xg1_starwing: [10, 'y'],
  underworld_black_sun_rihkxyrk: [14, 'y'], // *
  underworld_black_sun_skipray: [25, 'y'],
  neutral_mandalorian_starviper: [21, 'z'],
  neutral_mandalorian_starviper_black: [21, 'z'],
  // Clone Wars Holdout Factions (over Remake 4.0)
  rep_v19: [6, 'y'],
  rep_z95_headhunter: [11.8, 'y'],
  rep_z95_headhunter_reaper: [11.8, 'y'],
  'neutral_republic_delta-7': [8, 'y'],
  rep_ywing_proto: [23.4, 'y'],
  neutral_republic_solomahal_quadstar: [40, 'y'], // * (as much larger than the mod's Hound's Tooth as its model)
  neutral_cis_vulture_droid: [6.96, 'y'],
  neutral_cis_hyena_droid: [12.5, 'y'],
  neutral_cis_tri_fighter: [5.4, 'y'],
  neutral_cis_belbullab: [6.71, 'y'],
  neutral_cis_hmp_gunship: [12.3, 'y'],
  'cis_porax-38': [12.7, 'y'],
  nv_xanadu_blood: [12.7, 'y'],
  // Star Wars Battlefront Commander GCW
  rev_z95_headhunter: [11.8, 'y'],
  rv_e_wing: [11.2, 'y'],
  rv_rogue_squad: [13.1, 'y'],
  ev_tiebrute: [11.8, 'x'],
  ev_tiehunter: [9.5, 'y'], // *
  ev_tie_interceptor_181st: [9.2, 'y'],
  mv_fang_fighter: [6, 'y'],
  gauntlet: [25, 'y'], // *
  rep_vwing: [7.9, 'y'],
  nv_havoc: [22, 'y'],
  // Awakening of the Rebellion
  rv_x_wing: [13.1, 'y'],
  ga_awing: [6.9, 'y'],
  rv_y_wing: [23.4, 'y'],
  rv_ewing: [11.2, 'y'],
  rv_twing: [10.5, 'y'], // *
  k_wing: [16, 'y'],
  ev_tie_interceptor_e: [9.2, 'y'],
  ev_tiebomber_brun: [11, 'x'],
  ev_defender: [9.6, 'x'],
  tie_avenger: [10.4, 'y'],
  assault_gunboat: [10, 'y'],
  bs_kihraxz_a: [11.5, 'y'],
  bs_kihraxz_b: [11.5, 'y'],
  uv_z95: [11.8, 'y'],
  uv_t_wing: [10.5, 'y'], // *
  uv_starviper: [21, 'z'],
  uv_virago: [21, 'z'],
  havoc: [22, 'y'],
  bs_slave1_space: [21.5, 'z'],
  // Humanity's Retaliation (Halo), lengths from Halopedia
  unsc_sabre: [24.6, 'y'],
  unsc_broad: [20.2, 'y'],
  unsc_baselard_2: [19.6, 'y'],
  unsc_shortsword: [27.3, 'y'],
  unsc_longsword: [64.1, 'y'],
  unsc_c712: [33.5, 'y'],
  covn_seraph_2: [23.9, 'y'],
  covn_banshee: [10.9, 'y'],
  covn_cerastes: [32, 'y'], // smaller than its listed 41 m: at that size a boost through a hard turn did not shake a torpedo
  covn_tarasque: [28, 'y'] // *
};

const sideOf = (box, axis) => box.max[axis] - box.min[axis];
const longest = box => Math.max(sideOf(box, 'x'), sideOf(box, 'y'), sideOf(box, 'z'));

// The scale a starfighter of `type`, whose model has bounding box `box`, is drawn at in a starfighter mode; 0 when its
// size is not known.
export function sfCraftScale(type, box) {
  if (!type || !box) return 0;
  const [metres, axis] = CRAFT_SIZE_M[type.str('Space_Model_Name').toLowerCase().replace(/\.alo$/, '')] || [];
  const side = axis ? sideOf(box, axis) : 0;
  if (side > 0) return (metres * UNITS_PER_METRE) / side;
  return (type._sfModelMetres || 0) * type.num('Scale_Factor', 1) * UNITS_PER_METRE;
}

// A starfighter's size beside an X-wing's, for its engine glows.
export function sfCraftSize(box, scale) {
  return (longest(box) * scale) / (13.1 * UNITS_PER_METRE);
}

// The radius of the sphere round a starfighter that a shot must touch to hit it, for every pilot and every craft: as
// long as the craft itself, as it is for the base game's. It has a least size, so a droid fighter can be hit at all,
// and a greatest, so a shot that passes well clear of a bomber misses it.
export function sfCraftBall(box, scale) {
  const size = longest(box) * scale;
  return Math.max(14, Math.min(26, size), size * 0.55);
}

// The share of its canon size every fleet ship is drawn at on this map (1 on the common map and larger ones).
export function sfMapFit(world) {
  if (!world?.min || !world?.max) return 1;
  const side = Math.min(world.max.x - world.min.x, world.max.y - world.min.y);
  return side > 0 ? Math.min(1, side / REFERENCE_MAP) : 1;
}

// The scale a fleet ship of `type`, whose model has bounding box `box` (forward along the model's y axis), is drawn at
// in a starfighter mode; 0 when its length is not in the table (nor the faction table's, for a mod).
export function sfShipScale(world, type, box) {
  const modelLen = box ? box.max.y - box.min.y : 0;
  // a mod's ships have theirs from the faction table, or its model rule (sffactions.js modelMetres)
  const metres =
    SHIP_LENGTH_M[type?.name] || type?._sfLengthM || (type?._sfModelMetres ? modelLen * type.num('Scale_Factor', 1) * type._sfModelMetres : 0);
  if (!metres || !(modelLen > 0)) return 0;
  return (metres * UNITS_PER_METRE * sfMapFit(world)) / modelLen;
}

// Weapon classes, by projectile name: how heavy a gun's shots look beside a medium turbolaser's.
const WEAPON_CLASSES = [
  [/MASS_DRIVER|SPINAL|PLASMA|SUPERLASER|GRAVITY|MAGNETIC/i, 2.0], // the Keldabe's and Vengeance's mass drivers and the like
  [/ION_CANNON_LARGE|HEAVY_ION/i, 1.5],
  [/HEAVY|LARGE_TURBO|_XL/i, 1.45],
  [/(^|_)ION/i, 1.2], // not concussION
  [/TURBOLASER/i, 1.0],
  [/LARGE_LASER/i, 0.8],
  [/MEDIUM_LASER/i, 0.62],
  [/LIGHT|SMALL|POINT_DEF|FLAK/i, 0.5]
];
const weaponClassOf = proj => {
  if (proj._sfClass !== undefined) return proj._sfClass;
  const n = String(proj.name || '');
  return (proj._sfClass = WEAPON_CLASSES.find(([re]) => re.test(n))?.[1] ?? 1);
};

// How much larger a fleet ship's shots (and their impacts) are drawn in a starfighter mode: as much larger as the ship
// itself is drawn than in the RTS, times its weapon's class, so a heavy turbolaser on a Star Destroyer throws a far
// heavier bolt than a Corvette's laser cannon. 1 for fighters and outside the modes.
export function sfWeaponVfx(shooter, proj) {
  if (!shooter || shooter.isFighter || !proj || !shooter.world?.starfighterMode) return 1;
  return sfShipGrowth(shooter) * weaponClassOf(proj);
}

// How much larger than in the RTS a fleet ship is drawn in a starfighter mode (1 to 5; 1 for fighters and outside the
// modes). Its guns are heard as much further off (audio.js play): beside its hull a pilot is as near its guns as
// the RTS's camera is beside the smaller ship.
export function sfShipGrowth(shooter) {
  if (!shooter || shooter.isFighter || !shooter.world?.starfighterMode) return 1;
  const base = shooter.type?.num('Scale_Factor', 1) || 1;
  return Math.max(1, Math.min(5, (shooter.scale || base) / base));
}
