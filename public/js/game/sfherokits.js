// What each Hero can do in the Starfighter modes: by game (sffactions.js SF_SOURCES) and by its key in the Hangar's
// roster, the kinds its Hero Ability key fires (sfheroabilities.js SF_HERO_RULES), in the order the key tries them. Heroes
// are listed by what their craft carry and what they are known for; where a game has a name for it, it has that name.
// One side's two never have the same first ability.
//
// A kind its game gives the Hero is written by name alone, and keeps its game's label, sound and effects (a version of a
// game that does not give it that kind leaves it out). One our modes give it ({ k, label, look }) needs its name here;
// `look` picks how a kind with several looks is drawn (sfherofx.js).
// A Hero that is not listed keeps every kind its game gives it, or Rapid Fire where that is none (SPARE).
export const SPARE = { k: 'POWER_TO_WEAPONS', label: 'Rapid Fire' };

const CLUSTER = { k: 'SF_CLUSTER', label: 'Cluster Missiles' }, // (Vader's TIE Advanced; gunships and Z-95s with launchers)
  FOCUS = { k: 'SF_FOCUS', label: 'Concentrate Fire' }, // (the base game's name)
  SHIELDS = { k: 'SF_SHIELD', label: 'Boost Shield Power' }, // (every game's name)
  EVADE = { k: 'SF_EVADE', label: 'Evasive Maneuvers' }, // (Thrawn's Revenge's name)
  BUZZ = { k: 'SF_BUZZ', label: 'Buzz Droids' }; // (the base game's StarViper's)

const REMAKE = {
  ROGUE_SQUADRON_MP: [FOCUS],
  MILLENNIUM_FALCON: ['INVULNERABILITY', 'TURBO'],
  BLACK_SQUADRON: [CLUSTER],
  R5_BLACK_SQUADRON: ['POWER_TO_WEAPONS'],
  BOBA_FETT_SLAVE_I: ['HARMONIC_BOMB'],
  PEGGAT_SQUADRON: ['SENSOR_JAMMING'],
  XIZOR_VIRAGO: ['SENSOR_JAMMING'],
  BOSSK_HOUNDSTOOTH: ['SENSOR_JAMMING']
};

const KITS = {
  base: {
    RED_SQUADRON: ['LUCKY_SHOT'],
    MILLENNIUM_FALCON: ['INVULNERABILITY'],
    DARTH_VADER_TIE_FIGHTER_SQUADRON: [CLUSTER],
    SLAVE_I: ['HARMONIC_BOMB'],
    'IG-2000': ['CORRUPT_SYSTEMS'],
    HOUNDSTOOTH: ['SENSOR_JAMMING']
  },
  // Empire at War Remake 4.0, 3.5 and 5.0
  1770851727: REMAKE,
  2894927178: REMAKE,
  3689306867: { ...REMAKE, BOSSK_HOUNDSTOOTH: ['TURBO'] },
  // Remake 4.0 with the Clone Wars Holdout Factions
  2794270450: {
    ...REMAKE,
    REAPER_Z95CVMR_FIGHTER_SQUADRON_MP: [CLUSTER],
    SOLOMAHAL_QUADSTAR_MP: ['STEALTH', 'CORRUPT_SYSTEMS'],
    VENTRESS_FANBLADE_MP: [SPARE],
    XANADU_BLOOD_CW_MP: ['STEALTH', 'SENSOR_JAMMING']
  },
  // Thrawn's Revenge
  1125571106: {
    WEDGE_ANTILLES_ROGUE_XWING_MP: [FOCUS],
    ALEXANDRA_WINGER_BLUE_SQUADRON_MP: [SHIELDS],
    SOONTIR_FEL_181ST_SQUADRON_MP: [EVADE],
    MAAREK_STELE_181ST_SQUADRON_MP: [{ k: 'SF_TRACTOR', label: 'Tractor Beam' }],
    THWEEK_STARVIPER_II_SQUADRON_MP: [BUZZ],
    KATH_SCARLET: ['TURBO'],
    TOMAX_BREN_WHITE_DEATH_SQUADRON: ['LUCKY_SHOT'],
    NERWAL_AVENGER_SQUADRON_MP: ['SENSOR_JAMMING'],
    TYRESI_GURTT_BOLT_SQUADRON_MP: ['POWER_TO_WEAPONS'],
    VYNDER_RHO_SQUADRON_MP: ['LUCKY_SHOT', 'TURBO'],
    WHISPER_SIGMA_SQUADRON_MP: ['STEALTH'],
    IMPERIAL_ACE_SQUADRON_MP: ['POWER_TO_WEAPONS'],
    TETRAN_COWALL_FALSE_181ST_SQUADRON_MP: ['POWER_TO_WEAPONS'],
    JAG_127TH_SQUADRON_MP: ['SENSOR_JAMMING'],
    SPARHAWK_SQUADRON: [SHIELDS],
    MYRSK_MANKVIM_SQUADRON: ['POWER_TO_WEAPONS'],
    SOONTIR_FEL_GRAY_SQUADRON_MP: [EVADE],
    JAGGED_FEL_SPIKE_SQUADRON_MP: [FOCUS]
  },
  // Fall of the Republic
  1976399102: {
    VULPUS_SQUADRON_MP: ['POWER_TO_WEAPONS'],
    DFS1VR_31ST_SQUADRON: [BUZZ],
    ODD_BALL_ARC170_SQUAD_SEVEN_SQUADRON_MP: ['SENSOR_JAMMING'],
    RHYS_DALLOWS_BRAVO_SQUADRON_MP: ['POWER_TO_WEAPONS'],
    PIKNAB_CARSELS_GUNGAN_GLORY_SQUADRON_MP: [SHIELDS],
    TEROCH_KOMRK_SQUADRON: [CLUSTER]
  },
  // Battlefront Commander: Galactic Civil War
  2712013423: {
    ROGUE_SQUADRON_SPACE: ['POWER_TO_WEAPONS'],
    MILLENNIUM_FALCON: ['INVULNERABILITY'],
    DARTH_VADER_TIE_FIGHTER_SQUADRON: [CLUSTER],
    '181ST_SQUADRON': [EVADE],
    'IG-2000': ['CORRUPT_SYSTEMS'],
    HOUNDSTOOTH: ['SENSOR_JAMMING']
  },
  // Awakening of the Rebellion
  1397421866: {
    RED_SQUADRON: ['LUCKY_SHOT'],
    MILLENNIUM_FALCON: ['INVULNERABILITY'],
    DARTH_VADER_TIE_FIGHTER_SQUADRON: [CLUSTER],
    SOONTIR_FEL_SQUADRON: ['POWER_TO_WEAPONS'],
    XIZOR_STAR_VIPER: [{ k: 'SF_CLOUD', label: 'Particle Cloud' }],
    SLAVE_I: ['HARMONIC_BOMB']
  },
  // Humanity's Retaliation (Halo)
  1886416517: {
    HR_NOBLE_SIX_SQUADRON: [{ ...CLUSTER, label: 'Medusa Missiles' }],
    HR_CHIEF_BROADSWORD_SQUADRON: [{ k: 'SF_SHIELD', label: 'Overshield', look: 'overshield' }],
    HR_ZEALOT_SERAPH_SQUADRON: ['SENSOR_JAMMING'],
    HR_SPECOPS_BANSHEE_SQUADRON: [{ k: 'STEALTH', label: 'Active Camouflage', look: 'camo' }]
  }
};

// The kinds listed for the Hero `key` in the game `source`, each { k, label, look }, or null for one that is not listed.
export function heroKit(source, key) {
  const kit = KITS[source]?.[String(key || '').toUpperCase()];
  return kit ? kit.map(e => (typeof e === 'string' ? { k: e } : e)) : null;
}
// (for tools/test-sf-hero-abilities.mjs: every key listed for a game)
export const kitKeys = source => Object.keys(KITS[source] || {});
