// Which of our cockpits (sfcockpitview.js builds them) a craft is flown from. Every craft has one:
//   1. CRAFT names it, for the base game's oddly named craft and for every craft the faction table (sffactions.js)
//      takes from a mod: a craft of ours that shares its cockpit, else the style (sfcockpitthemes.js) of its makers.
//   2. else its name says what it is (an X-wing, a TIE of some sort, ...), matched as whole words: a mod's "Mankvim
//      Interceptor" is no TIE Interceptor.
//   3. else what it flies as (its archetype or kind, sffactions.js) and whose it is.

import { db } from '../gamedata.js';

export const COCKPITS = [
  'tie_standard',
  'tie_interceptor',
  'tie_bomber',
  'tie_defender',
  'tie_phantom',
  'tie_advanced',
  'slave1',
  'zann_starviper',
  'zann_skipray',
  'zann_houndstooth',
  'zann_ig2000',
  'zann_pirate',
  'rebel_xwing',
  'rebel_ywing',
  'rebel_bwing',
  'rebel_awing',
  'rebel_vwing',
  'rebel_z95',
  'rebel_falcon',
  // styles for the mods' craft (sfcockpitthemes.js)
  'gen_droid',
  'gen_separatist',
  'gen_republic',
  'gen_royal',
  'gen_chiss',
  'gen_veteran',
  'gen_hutt',
  'gen_gunboat',
  'gen_corporate',
  // Humanity's Retaliation (Halo)
  'halo_sabre',
  'halo_broadsword',
  'halo_longsword',
  'halo_banshee',
  'halo_seraph',
  'halo_cov_heavy'
];

const CRAFT = {
  // base game: Vader's TIE Advanced
  TIE_PROTOTYPE: 'tie_advanced',

  // Separatists: their droid fighters fly themselves, and the rest have a pilot
  VULTURE_DROID: 'gen_droid',
  VULTURE_31ST: 'gen_droid',
  TRIFIGHTER: 'gen_droid',
  HYENA_DROID: 'gen_droid',
  BELBULLAB22: 'gen_separatist',
  BELBULLAB24: 'gen_separatist',
  MANKVIM: 'gen_separatist',
  MANKVIM_ESCORT: 'gen_separatist',
  GINIVEX_VULPUS_ESCORT: 'gen_separatist',

  // Republic. The Actis has the TIE's eight-sided window.
  CLONE_ARC_170: 'gen_republic',
  ARC170_SQUAD_SEVEN: 'gen_republic',
  JAG_ARC_170_ESCORT: 'gen_republic',
  ETA2_ACTIS: 'tie_interceptor',
  NTB_630: 'gen_republic',
  N1_BRAVO: 'gen_royal',
  TORRENT: 'gen_republic',

  // Hutts, smugglers and bounty hunters
  MORNINGSTAR_A: 'gen_veteran',
  MORNINGSTAR_C: 'gen_veteran',
  DUNELIZARD_INTERCEPTOR: 'gen_hutt',
  SCYK_HEAVY_FIGHTER: 'gen_hutt',
  KIMOGILA: 'gen_hutt',
  TEROCH_KOMRK: 'slave1',
  KATH_SCARLET: 'slave1',
  AGGRESSOR_ASSAULT_FIGHTER: 'zann_ig2000', // IG-2000 is one

  // New Republic
  E_WING: 'rebel_xwing',

  // Empire at War Remake 4.0
  ROGUE_1: 'rebel_xwing',
  ROGUE_2: 'rebel_xwing', // (leads the squadron in Remake 3.5 and 5.0)
  ROGUE_1_MP: 'rebel_xwing',
  ROGUE_2_MP: 'rebel_xwing',
  'E-WING': 'rebel_xwing',
  CUTLASS: 'rebel_ywing',
  RIHKXYRK: 'zann_pirate',
  HULLCRACKER: 'rebel_z95',
  TIE_SCIMITAR: 'tie_bomber',
  TIE_HUNTER: 'tie_interceptor',

  // Clone Wars Holdout Factions (over Remake 4.0)
  'V-19': 'gen_republic',
  DELTA_7_STARFIGHTER: 'gen_republic',
  J45_SABRE: 'gen_republic',
  HULLCRACKER_REP: 'rebel_z95',
  REAPER_SQUADRON_FIGHTER: 'rebel_z95',
  REAPER_SQUADRON_WHISPER: 'rebel_z95',
  SOLOMAHAL_QUADSTAR_MP: 'gen_veteran',
  BELBULLAB_22: 'gen_separatist',
  BELBULLAB_24: 'gen_separatist',
  ROGUE_CLASS: 'gen_separatist',
  LOSS_FIGHTER_MP: 'gen_separatist',
  HMP_GUNSHIP: 'gen_droid',
  VENTRESS_FANBLADE_MP: 'gen_separatist',
  XANADU_BLOOD_CW_MP: 'gen_separatist', // a Rogue-class too

  // Imperial remnants
  PREYBIRD: 'gen_veteran',
  MISSILE_BOAT: 'gen_gunboat',
  STARWING: 'gen_gunboat',
  RHO_STARWING: 'gen_gunboat',
  TIE_AVENGER: 'tie_advanced',
  TIE_AVENGER_AVENGER: 'tie_advanced',
  TIE_SENTINEL: 'tie_standard',
  TIE_GT: 'tie_bomber',
  TIE_OPPRESSOR: 'tie_bomber',
  SCIMITAR_ASSAULT_BOMBER: 'tie_bomber', // a Sienar TIE-line bomber
  SCIMITAR_ASSAULT_BOMBER_WHITE_DEATH: 'tie_bomber',
  TIE_RAPTOR: 'tie_interceptor',
  A9: 'tie_interceptor', // the A-9 Vigilance, a small fast interceptor
  V38_ASSAULT_FIGHTER: 'tie_phantom', // the TIE Phantom's other name
  TIE_X7_ESCORT: 'tie_defender',
  CLUTCH_BOLT: 'tie_standard',

  // Corporate Sector
  IRDA: 'gen_corporate',
  SHIELDED_IRDA_ESCORT: 'gen_corporate',
  T_WING: 'gen_corporate',
  H_WING: 'gen_corporate',

  // Empire of the Hand
  NSSIS: 'gen_chiss',
  NSSIS_GRAY: 'gen_chiss',
  NSSIS_SPIKE: 'gen_chiss',
  KRSSIS_INTERCEPTOR: 'gen_chiss',
  SCARSSIS: 'gen_chiss',
  FURION: 'gen_chiss',
  SYCA_BOMBER: 'gen_chiss',
  JANAH_BOMBER: 'gen_chiss',

  // Star Wars Battlefront Commander GCW
  GAUNTLET: 'slave1',
  FANG_FIGHTER: 'zann_starviper',
  HAVOC_BOMBER: 'zann_pirate',
  WEDGE_XWING_ROGUE: 'rebel_xwing',
  '181ST_TIE_INTERCEPTOR': 'tie_interceptor',

  // Awakening of the Rebellion
  R_X_WING: 'rebel_xwing',
  RED_LEADER_XWING: 'rebel_xwing',
  WEDGE_XWING: 'rebel_xwing',
  BIGGS_XWING: 'rebel_xwing',
  HOBBIE_XWING: 'rebel_xwing',
  LUKE_XWING: 'rebel_xwing',
  PORKINS_XWING: 'rebel_xwing',
  N_Z95_HEADHUNTER: 'rebel_z95',
  U_Z95_HEADHUNTER: 'rebel_z95',
  R_T_WING: 'gen_corporate',
  U_T_WING: 'gen_corporate',
  R_A_WING: 'rebel_awing',
  R_Y_WING: 'rebel_ywing',
  R_B_WING: 'rebel_bwing',
  R_E_WING: 'rebel_xwing',
  R_K_WING: 'rebel_ywing',
  E_TIE_FIGHTER: 'tie_standard',
  ESCORT_TIE_FIGHTER: 'tie_standard',
  E_TIE_HUNTER: 'tie_interceptor',
  E_TIE_INTERCEPTOR: 'tie_interceptor',
  SOONTIR_FEL: 'tie_interceptor',
  FEL_WINGMANN: 'tie_interceptor',
  E_TIE_BOMBER: 'tie_bomber',
  E_TIE_AVENGER: 'tie_advanced',
  E_TIE_DEFENDER: 'tie_defender',
  E_XG1_STAR_WING: 'gen_gunboat',
  TIE_PROTOTYPE_VADER: 'tie_advanced',
  N_KIHRAXZ_A: 'zann_pirate',
  N_KIHRAXZ_B: 'zann_pirate',
  U_SCURRG: 'zann_pirate',
  U_STARVIPER: 'zann_starviper',
  XIZOR_VIRAGO: 'zann_starviper',
  XIZOR_STAR_VIPER: 'zann_starviper',
  U_SKIPRAY: 'zann_skipray',
  U_RIHKXYRK: 'zann_pirate'
};

const word = w => new RegExp(`(^|[^A-Z])${w}([^A-Z]|$)`);
const TIE = word('TIE');
const NAMES = [
  // Humanity's Retaliation's craft, by their own names (a named ace's craft ends in the name of the one it copies)
  [/(^|_)(B312_)?SABRE$/, 'halo_sabre'],
  [/(^|_)(BROADSWORD|BASELARD)$/, 'halo_broadsword'],
  [/(^|_)(LATE_)?LONGSWORD$|(^|_)SHORTSWORD$/, 'halo_longsword'],
  [/(^|_)BANSHEE$/, 'halo_banshee'],
  [/(^|_)SERAPH$/, 'halo_seraph'],
  [/(^|_)(TARASQUE|CERASTES)$/, 'halo_cov_heavy'],
  [/VADER/, 'tie_advanced'],
  [/SLAVE[-_ ]?(I|1)\b|SLAVE_I/, 'slave1'],
  [/STAR_?VIPER/, 'zann_starviper'],
  [/SKIPRAY/, 'zann_skipray'],
  [/HOUNDS_?TOOTH/, 'zann_houndstooth'],
  [/IG[-_]?2000/, 'zann_ig2000'],
  [/FALCON/, 'rebel_falcon'],
  [/Z[-_]?95|HEADHUNTER/, 'rebel_z95'],
  [/PIRATE/, 'zann_pirate'],
  [/ARC[-_]?170|TORRENT/, 'gen_republic'],
  [/DROID|VULTURE|TRI_?FIGHTER/, 'gen_droid'],
  [/CLAW_?CRAFT|CHISS/, 'gen_chiss'],
  [/NABOO|ROYAL/, 'gen_royal'],
  [/STAR_?WING|GUNBOAT/, 'gen_gunboat'],
  [word('X[-_]?WING'), 'rebel_xwing'],
  [word('Y[-_]?WING'), 'rebel_ywing'],
  [word('B[-_]?WING'), 'rebel_bwing'],
  [word('V[-_]?WING'), 'rebel_vwing'],
  [word('A[-_]?WING'), 'rebel_awing']
];
const TIES = [
  [/BOMBER/, 'tie_bomber'],
  [/DEFENDER/, 'tie_defender'],
  [/PHANTOM/, 'tie_phantom'],
  [/ADVANCED|AVENGER|PROTOTYPE/, 'tie_advanced'],
  [/INTERCEPTOR/, 'tie_interceptor']
];

// By what it flies as, for a craft nothing above knows: [the Empire's, the underworld's, anyone else's].
const ROLES = {
  light: ['gen_gunboat', 'gen_hutt', 'gen_veteran'],
  multirole: ['gen_gunboat', 'gen_hutt', 'gen_veteran'],
  interceptor: ['gen_gunboat', 'gen_hutt', 'gen_corporate'],
  heavy: ['gen_gunboat', 'gen_hutt', 'gen_corporate'],
  bomber: ['gen_gunboat', 'gen_hutt', 'gen_veteran'],
  heavyBomber: ['gen_gunboat', 'gen_hutt', 'gen_veteran'],
  heroAce: ['tie_advanced', 'zann_starviper', 'rebel_xwing'],
  heroFreighter: ['rebel_falcon', 'zann_houndstooth', 'rebel_falcon'],
  heroGunship: ['slave1', 'slave1', 'slave1'],
  hero: ['tie_advanced', 'zann_starviper', 'rebel_xwing']
};

// The cockpit named for a craft, or null when only what it flies as can tell.
export function namedCockpit(shipType) {
  const s = String(shipType || '').toUpperCase();
  if (CRAFT[s]) return CRAFT[s];
  for (const [re, id] of NAMES) if (re.test(s)) return id;
  if (TIE.test(s)) return TIES.find(([re]) => re.test(s))?.[1] || 'tie_standard';
  return null;
}

export function cockpitFor(shipType) {
  const named = namedCockpit(shipType);
  if (named) return named;
  const t = shipType ? db.type?.(shipType) : null;
  if (!t) return 'rebel_xwing';
  // (a shielded interceptor is still an interceptor)
  const role = (t._sfArch === 'shieldedInterceptor' ? 'interceptor' : t._sfArch) || t._sfKind || (t.categories?.().has('BOMBER') ? 'bomber' : 'multirole');
  const whose = (t.list?.('Affiliation') || []).join(' ').toUpperCase();
  const side = /EMPIRE/.test(whose) ? 0 : /UNDERWORLD|PIRATE|HUTT/.test(whose) ? 1 : 2;
  return (ROLES[role] || ROLES.multirole)[side];
}
