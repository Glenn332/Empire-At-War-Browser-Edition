// The Starfighter modes' faction table: which ships and craft fill each faction's slots, for the base game and for
// each mod. The modes spawn by slot (a side's `capital`, its `escortFrigate`, its `station`), never by type name, so
// a faction plays the same in every mode and every mod: only the ships behind its slots change.
//
// A row is a faction identity (the Empire, the Rebellion, the Zann Consortium, ...). A source (the base game, or a
// mod by its Workshop id) gives the row its own ships. A slot lists one type, or a few of the same class to vary
// between: an entry may carry a weight, ['Imperial_II', 1] beside ['Imperial_I', 2], and a cap, the most of it one
// side fields in a Fleet Battle (['Imperator', 1, 1]: a ship the faction had few of). A pick never leaves its slot's
// class: a Victory is never a Capital, an ISD never a Cruiser. Data and pure helpers only.
//
// Slots (classes by what a ship is, not by the mod's category):
//   command        the side's super-heavy flagships, which dwarf the rest of its fleet (Fleet Battle's command ship)
//   dreadnought    (optional) battlecruisers and dreadnoughts, between its capitals and its command ships: Fleet
//                  Battle fields `dreadnoughts` [fewest, most] of them in its capitals' places, and leads with one
//                  where the map has no room for a command ship. A row without them fields capitals there.
//   capital        the battle-line ship (Flash Action's and Deep Strike's flagship, Fleet Battle's capitals)
//   cruiser        a heavy warship below the line
//   frigate        a general frigate
//   escortFrigate  an anti-fighter escort
//   carrier        a fighter carrier
//   corvette       a light raider or gunship
//   convoy         a transport (the convoy objectives)
//   station        the Deep Strike Starbase
//
// Fighters: every offered faction flies 2 multirole, 2 interceptor, 2 bomber (a torpedo-carrying heavy fighter
// counts) and 2 hero craft. The Hangar offers 4 free (2 multirole, 1 interceptor, 1 bomber), 2 Elite (1 interceptor,
// 1 bomber) and 2 Heroes; each roster entry says which it is (`kind`).
// `evenCraft` (optional, 0 to 1): a row whose AI squadrons are bigger than its enemy's flies fewer of them: in
// a Fleet Battle that share of the way to as many AI craft as the enemy, in a Deep Strike all the way (sfmode.js
// aiSquadsWanted).

import { db } from '../gamedata.js';
import { contentNow } from '../content.js';
import { simRandom } from './simrandom.js';
import { setCraftArchetype, starfighterProfileForType } from './sfdefs.js';

// The Hangar's three tiers: four free craft, two Elite craft (no team limit or cooldown) and two Heroes.
export const ELITE_BP_COST = 500;
export const HERO_BP_COST = 2200;
export const HERO_FREIGHTER_BP_COST = 2800;

export const SF_SLOTS = ['command', 'capital', 'cruiser', 'frigate', 'escortFrigate', 'carrier', 'corvette', 'convoy', 'station'];
// The slots a row may leave out (Fleet Battle's only).
export const SF_EXTRA_SLOTS = ['dreadnought', 'heavy'];
export const SF_FIGHTER_KINDS = { multirole: 2, interceptor: 2, bomber: 2, hero: 2 };

// One callsign for each AI pilot a side can have (16, in a Fleet Battle), none repeated.
const CALLSIGNS = {
  REBEL: ['Red Two', 'Gold Three', 'Blue Four', 'Green Five', 'Rogue Six', 'Red Seven', 'Gold Five', 'Blue Two', 'Green Three', 'Rogue Four', 'Red Nine', 'Gold Two', 'Blue Six', 'Green Seven', 'Rogue Nine', 'Red Eleven'],
  EMPIRE: ['Obsidian Two', 'Saber Three', 'Black Four', 'Onyx Five', 'Scimitar Six', 'Alpha Two', 'Omega Three', 'Sigma Four', 'Obsidian Seven', 'Saber Five', 'Black Two', 'Onyx Three', 'Scimitar Four', 'Alpha Six', 'Omega Five', 'Sigma Two'],
  UNDERWORLD: ['Viper Two', 'Krayt Three', 'Talon Four', 'Rancor Five', 'Banshee Six', 'Viper Seven', 'Krayt Five', 'Talon Two', 'Rancor Three', 'Banshee Four', 'Nexu Two', 'Dianoga Three', 'Mynock Four', 'Nexu Five', 'Dianoga Six', 'Mynock Seven'],
  REPUBLIC: ['Shadow Two', 'Gold Three', 'Blue Four', 'Red Five', 'Bravo Six', 'Squad Seven Two', 'Gold Five', 'Blue Two', 'Shadow Three', 'Red Four', 'Bravo Nine', 'Gold Two', 'Blue Six', 'Shadow Seven', 'Red Nine', 'Bravo Eleven'],
  CIS: ['DFS-311', 'DFS-327', 'DFS-412', 'DFS-509', 'DFS-623', 'DFS-718', 'DFS-804', 'DFS-915', 'DFS-1015', 'DFS-1104', 'DFS-1220', 'DFS-1316', 'DFS-1408', 'DFS-1532', 'DFS-1617', 'DFS-1729'],
  HUTTS: ['Ganna Two', 'Besadii Three', 'Desilijic Four', 'Kajidic Five', 'Toong Six', 'Ganna Seven', 'Besadii Five', 'Desilijic Two', 'Kajidic Three', 'Toong Four', 'Anjiliac Two', 'Bootana Three', 'Giordi Four', 'Anjiliac Five', 'Bootana Six', 'Giordi Seven'],
  NEWREPUBLIC: ['Rogue Two', 'Wraith Three', 'Blue Four', 'Green Five', 'Red Six', 'Rogue Seven', 'Wraith Five', 'Blue Two', 'Green Three', 'Red Four', 'Gold Two', 'Phantom Three', 'Blue Six', 'Green Seven', 'Gold Five', 'Phantom Six'],
  ERIADU: ['Eriadu Two', 'Seswenna Three', 'Tarkin Four', 'Lianna Five', 'Sullust Six', 'Eriadu Seven', 'Seswenna Five', 'Tarkin Two', 'Lianna Three', 'Sullust Four', 'Valor Two', 'Nightfall Three', 'Valor Four', 'Nightfall Five', 'Thunder Six', 'Thunder Two'],
  MALDROOD: ['Maldrood Two', 'Kosh Three', 'Bolt Four', 'Rho Five', 'Silverline Six', 'Maldrood Seven', 'Kosh Five', 'Bolt Two', 'Rho Three', 'Silverline Four', 'Lancet Two', 'Crimson Three', 'Lancet Four', 'Crimson Five', 'Shadow Six', 'Shadow Two'],
  PENTASTAR: ['Pentastar Two', 'Whisper Three', 'Sigma Four', 'Kaine Five', 'Entralla Six', 'Pentastar Seven', 'Whisper Five', 'Sigma Two', 'Kaine Three', 'Entralla Four', 'Ironhand Two', 'Oriflamme Three', 'Ironhand Four', 'Oriflamme Five', 'Bastion Six', 'Bastion Two'],
  ZSINJ: ['Raptor Two', 'Iron Fist Three', 'Hawkbat Four', 'Night Caller Five', 'Constitution Six', 'Raptor Seven', 'Iron Fist Five', 'Hawkbat Two', 'Night Caller Three', 'Constitution Four', 'Implacable Two', 'Cauldron Three', 'Implacable Four', 'Cauldron Five', 'Dathomir Six', 'Dathomir Two'],
  CSA: ['Espo Two', 'Sparhawk Three', 'Myrsk Four', 'Bonadan Five', 'Etti Six', 'Espo Seven', 'Sparhawk Five', 'Myrsk Two', 'Bonadan Three', 'Etti Four', 'Ammuud Two', 'Orron Three', 'Ammuud Four', 'Orron Five', 'Kalla Six', 'Kalla Two'],
  EOTH: ['Spike Two', 'Gray Three', 'Nirauan Four', 'Hand Five', 'Admonitor Six', 'Spike Seven', 'Gray Five', 'Nirauan Two', 'Hand Three', 'Admonitor Four', 'Strikefast Two', 'Frontier Three', 'Strikefast Four', 'Frontier Five', 'Csilla Six', 'Csilla Two'],
  MANDALORIANS: ['Fang Two', 'Beskar Three', 'Mythosaur Four', 'Concord Five', 'Keldabe Six', 'Fang Seven', 'Beskar Five', 'Mythosaur Two', 'Concord Three', 'Keldabe Four', 'Talon Two', 'Galaar Three', 'Viper Four', 'Talon Five', 'Galaar Six', 'Viper Two'],
  BLACK_SUN: ['Vigo Two', 'Virago Three', 'Sunspear Four', 'Kihraxz Five', 'Viper Six', 'Vigo Seven', 'Virago Five', 'Sunspear Two', 'Kihraxz Three', 'Viper Four', 'Krayt Two', 'Scurrg Three', 'Talon Four', 'Krayt Five', 'Scurrg Six', 'Talon Seven'],
  UNSC: ['Hawk Two', 'Viper Three', 'Raven Four', 'Talon Five', 'Lancer Six', 'Hawk Seven', 'Viper Five', 'Raven Two', 'Talon Three', 'Lancer Four', 'Sword Two', 'Kestrel Three', 'Sword Four', 'Kestrel Five', 'Harrier Six', 'Harrier Two'],
  COVENANT: ['Blade Two', 'Zealot Three', 'Fang Four', 'Wraith Five', 'Storm Six', 'Blade Seven', 'Zealot Five', 'Fang Two', 'Wraith Three', 'Storm Four', 'Spear Two', 'Ember Three', 'Spear Four', 'Ember Five', 'Shadow Six', 'Shadow Two']
};

// The faction rows. `officer` is the base game announcer whose lines (RHD, EHD or UHD) a Starfighter battle plays
// for a faction whose own game gives it none (the mods leave theirs out). `roles` names the ship a mode's older roles take where a slot lists more than one: `raider`
// (Flash Action's raiders) and `line` (Fleet Battle's smallest battle-line ship), both from the corvettes; and where a
// mod's numbers go against what a corvette is, the ones that `roam` a Fleet Battle or `hold` a course in it (sffleet.js
// corvetteJobs works out the rest from their speed and turn rate). `heavy`
// lists the ships of a Fleet Battle's heavy lanes where they differ from `cruiser`, all of them from the row's slots.
// A mod's row also gives `crafts` (each craft's archetype in sfdefs.js: the vanilla+ profile it flies with and
// its squadron size, in place of the mod's own stats and twelve-craft squadrons) and `lengths` (each ship's length in
// metres, which sfshipscale.js draws it at, as SHIP_LENGTH_M does for the base game's ships).
// Mods by Workshop id.
const FOTR = '1976399102'; // Fall of the Republic
const TR = '1125571106'; // Thrawn's Revenge
const EAWR = '1770851727'; // Empire at War Remake 4.0
const CWH = '2794270450'; // Clone Wars Holdout Factions, a submod of Remake 4.0
const EAWR35 = '2894927178'; // Empire at War Remake 3.5
const EAWR50 = '3689306867'; // Empire at War Remake 5.0
const BFC = '2712013423'; // Star Wars Battlefront Commander GCW
const AOTR = '1397421866'; // Awakening of the Rebellion
const HR = '1886416517'; // Humanity's Retaliation

export const SF_FACTIONS = {
  REBELLION: {
    label: 'Rebel Alliance',
    callsigns: CALLSIGNS.REBEL,
    officer: 'RHD',
    sources: {
      base: {
        command: ['Home_One'],
        capital: ['Calamari_Cruiser'],
        cruiser: ['Alliance_Assault_Frigate'],
        frigate: ['Nebulon_B_Frigate'],
        escortFrigate: ['Corellian_Corvette'], // the base game's Rebels have no escort frigate: the CR90 stands in
        carrier: ['Nebulon_B_Frigate'], // nor a carrier: the Nebulon-B stands in
        corvette: ['Corellian_Gunboat', 'Corellian_Corvette', 'Marauder_Missile_Cruiser'],
        convoy: ['Gallofree_Transport'],
        station: ['Rebel_Star_Base_5'],
        roles: { raider: 'Corellian_Gunboat', line: 'Marauder_Missile_Cruiser' },
        aiFighters: ['Rebel_X-Wing_Squadron', 'A_Wing_Squadron', 'Z95_Headhunter_Rebel_Squadron'],
        aiBombers: ['Y-Wing_Squadron', 'B-Wing_Squadron'],
        roster: [
          { key: 'Rebel_X-Wing_Squadron', kind: 'multirole', name: 'X-Wing', role: 'Fighter', desc: 'Balanced shields, quad blasters and 6 proton torpedoes.', bp: 0 },
          { key: 'VWing_Squadron_R', kind: 'interceptor', name: 'V-Wing', role: 'Interceptor', desc: 'Fast-firing close-range dogfighter with a linked shot.', bp: 0 },
          { key: 'Z95_Headhunter_Rebel_Squadron', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Heavy shields and 8 concussion missiles.', bp: 0 },
          { key: 'Y-Wing_Squadron', kind: 'bomber', name: 'Y-Wing', role: 'Bomber', desc: '12 proton torpedoes and a dorsal ion auto-turret.', bp: 0 },
          { key: 'A_Wing_Squadron', kind: 'interceptor', name: 'A-Wing', role: 'Interceptor', desc: 'Top speed, tight turn rate and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'B-Wing_Squadron', kind: 'bomber', name: 'B-Wing', role: 'Heavy Bomber', desc: 'Heavy armor, heavy blasters and 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Red_Squadron', kind: 'hero', name: 'Red Squadron', role: 'Hero', desc: 'Six-ship X-Wing squadron with 8 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Millennium_Falcon', kind: 'hero', name: 'Millennium Falcon', role: 'Hero', desc: 'Fast YT-1300 freighter with auto-turret and 10 missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ]
      },
      [EAWR]: {
        command: ['Viscount_Star_Defender'],
        capital: [['MC-80_Star_Cruiser', 2], ['MC-75_Cruiser_MP', 1], ['MC-80_Wingless_Cruiser', 1], ['Nebula_Star_Destroyer', 1]],
        cruiser: [['Dauntless_Cruiser_R', 2], ['Assault_Frigate_Mark_II', 2], ['Bothan_Assault_Cruiser_R', 1]],
        frigate: [['Nebulon_B_Frigate', 2], ['MC-50_Frigate', 2], ['MC-30_Frigate', 1]],
        escortFrigate: [['CR-90_Corvette', 2], ['DP-20_Corvette', 1]],
        carrier: [['Quasar_Carrier_R', 2], ['Liberator_Carrier_R', 1]],
        corvette: ['DP-20_Corvette', 'CR-90_Corvette', 'Marauder_Missile_Cruiser'],
        convoy: ['Gallofree_Transport'],
        station: ['Skirmish_Rebel_Star_Base_5'],
        roles: { raider: 'DP-20_Corvette', line: 'Marauder_Missile_Cruiser' },
        aiFighters: ['X-Wing_Squadron', 'V-Wing_Squadron_R', 'Z-95_Squadron_R', 'A-Wing_Squadron', 'E-Wing_Squadron'],
        aiBombers: ['Y-Wing_Squadron', 'Cutlass_Squadron'],
        roster: [
          { key: 'X-Wing_Squadron', kind: 'multirole', name: 'X-Wing', role: 'Fighter', desc: 'Balanced shields, quad blasters and 6 proton torpedoes.', bp: 0 },
          { key: 'V-Wing_Squadron_R', kind: 'interceptor', name: 'V-Wing', role: 'Interceptor', desc: 'Fast-firing shielded dogfighter with a linked shot.', bp: 0 },
          { key: 'Z-95_Squadron_R', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Twin blasters, shields and 8 concussion missiles.', bp: 0 },
          { key: 'Y-Wing_Squadron', kind: 'bomber', name: 'Y-Wing', role: 'Bomber', desc: 'Shielded bomber with ion cannons, auto-turret and 12 proton torpedoes.', bp: 0 },
          { key: 'A-Wing_Squadron', kind: 'interceptor', name: 'A-Wing', role: 'Interceptor', desc: 'Top speed, tight turn rate, shields and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'B-Wing_Squadron', kind: 'bomber', name: 'B-Wing', role: 'Heavy Bomber', desc: 'Heavy armor, shields, heavy blasters and 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Rogue_Squadron_MP', kind: 'hero', name: 'Rogue Squadron', role: 'Hero', desc: 'Six-ship shielded X-Wing squadron with 8 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Millennium_Falcon', kind: 'hero', name: 'Millennium Falcon', role: 'Hero', desc: 'Fast shielded YT-1300 freighter with auto-turret and 10 missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          'X-Wing_Squadron': { arch: 'multirole' },
          'Z-95_Squadron_R': { arch: 'multirole', missiles: 8 },
          'V-Wing_Squadron_R': { arch: 'interceptor', tweak: { canTorp: false, torpMax: 0, sfHull: 52, sfShield: 35 } },
          'A-Wing_Squadron': { arch: 'interceptor', missiles: 6 },
          'E-Wing_Squadron': { arch: 'multirole' },
          'Y-Wing_Squadron': { arch: 'bomber' },
          'Cutlass_Squadron': { arch: 'bomber' },
          'B-Wing_Squadron': { arch: 'heavyBomber' },
          Rogue_Squadron_MP: { arch: 'heroAce', as: 'multirole' },
          Millennium_Falcon: { arch: 'heroFreighter' }
        },
        lengths: {
          Viscount_Star_Defender: 17000,
          'MC-80_Star_Cruiser': 1200,
          'Death_Clone_MC-80': 1200,
          'MC-75_Cruiser_MP': 1204,
          'Death_Clone_MC-75_Cruiser': 1204,
          'MC-80_Wingless_Cruiser': 1200,
          'Death_Clone_MC-80_Wingless': 1200,
          Nebula_Star_Destroyer: 1040,
          Dauntless_Cruiser_R: 1000, // *
          Death_Clone_Dauntless_Cruiser: 1000,
          Assault_Frigate_Mark_II: 700,
          Death_Clone_Assault_Frigate: 700,
          Bothan_Assault_Cruiser_R: 850,
          Nebulon_B_Frigate: 300,
          'MC-50_Frigate': 580, // *
          'MC-30_Frigate': 560, // *
          Death_Clone_MC30_Frigate: 560,
          Quasar_Carrier_R: 340,
          Liberator_Carrier_R: 700,
          'CR-90_Corvette': 150,
          Death_Clone_Corellian_Corvette: 150,
          'DP-20_Corvette': 120,
          Death_Clone_Corellian_Gunboat: 120,
          Marauder_Missile_Cruiser: 195,
          Gallofree_Transport: 90,
          DC_Gallofree_Transport: 90,
          Skirmish_Rebel_Star_Base_5: 1800, // *
          Rebel_Shield_Gate_5_Death_Clone: 1800
        }
      },
      // Remake 3.5: Remake 4.0's row, but its corvettes come as squadrons of three (these are the ships in them), and a few
      // ships and the stations go by other names
      [EAWR35]: {
        capital: [['MC-80_Star_Cruiser', 2], ['MC-75_Cruiser', 1], ['MC-80_Wingless_Cruiser', 1], ['Nebula_Star_Destroyer', 1]],
        escortFrigate: [['CR-90_Corvette_Base', 2], ['DP-20_Corvette_Base', 1]],
        corvette: ['DP-20_Corvette_Base', 'CR-90_Corvette_Base', 'Marauder_Missile_Cruiser'],
        station: ['Skirmish_Rebel_Starbase_Lv5'],
        roles: { raider: 'DP-20_Corvette_Base', line: 'Marauder_Missile_Cruiser' },
        lengths: {
          'MC-75_Cruiser': 1204,
          'CR-90_Corvette_Base': 150,
          'DP-20_Corvette_Base': 120,
          Gallofree_Transport_Death_Clone: 90,
          Skirmish_Rebel_Starbase_Lv5: 2600 // a Golan III, Legends
        }
      },
      // Remake 5.0: Remake 4.0's row, with its corvettes from pairs (these are the ships in them) and the ships it renamed
      [EAWR50]: {
        capital: [['MC-80_Star_Cruiser', 3], ['MC-75_Cruiser_MP', 1], ['Nebula_Star_Destroyer', 1]],
        cruiser: [['Dauntless_Cruiser_MP', 2], ['Assault_Frigate_Mark_II', 2], ['Bothan_Assault_Cruiser_R', 1]],
        escortFrigate: [['CR-90_Corvette_Unit', 2], ['DP-20_Corvette_Unit', 1]],
        corvette: ['DP-20_Corvette_Unit', 'CR-90_Corvette_Unit', 'Marauder_Corvette_Unit'],
        roles: { raider: 'DP-20_Corvette_Unit', line: 'Marauder_Corvette_Unit' },
        lengths: {
          Dauntless_Cruiser_MP: 1000,
          'CR-90_Corvette_Unit': 150,
          'DP-20_Corvette_Unit': 120,
          Marauder_Corvette_Unit: 195
        }
      },
      [BFC]: {
        command: ['Viscount_Star_Defender'],
        dreadnought: [['Starhawk', 2], ['Home_One', 1, 1]],
        dreadnoughts: [1, 2],
        capital: [['Calamari_Cruiser', 2], ['Mc80a_Star_Cruiser_Wingless', 2], ['MC_75_Cruiser', 1], ['MC80B', 1]],
        cruiser: [['Alliance_Assault_Frigate', 2], ['Alliance_Assault_FrigateII', 2], ['Venator_Reb', 1]],
        frigate: [['Nebulon_B_Frigate', 2], ['Nebulon_B2_Frigate', 2], ['MC30_Frigate', 1]],
        escortFrigate: ['Corellian_Corvette', 'Hammerhead_Corvette'],
        carrier: ['Quasar_Carrier'],
        corvette: ['Corellian_Gunboat', 'Marauder_Missile_Cruiser', 'Corellian_Corvette'],
        convoy: ['Gallofree_Transport'],
        station: ['Skirmish_Rebel_Star_Base_5'],
        roles: { raider: 'Corellian_Gunboat', line: 'Corellian_Corvette' },
        aiFighters: ['Rebel_X-Wing_Squadron', 'A_Wing_Squadron', 'Z95_Headhunter_Rebel_Squadron'],
        aiBombers: ['Y-Wing_Squadron', 'B-Wing_Squadron'],
        roster: [
          { key: 'Rebel_X-Wing_Squadron', kind: 'multirole', name: 'X-Wing', role: 'Fighter', desc: 'Balanced shielded fighter with quad blasters and 6 proton torpedoes.', bp: 0 },
          { key: 'Z95_Headhunter_Rebel_Squadron', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded multirole fighter with paired blasters and 6 proton torpedoes.', bp: 0 },
          { key: 'A_Wing_Squadron', kind: 'interceptor', name: 'A-Wing', role: 'Interceptor', desc: 'Fast, tight-turning shielded interceptor with 6 concussion missiles.', bp: 0 },
          { key: 'Y-Wing_Squadron', kind: 'bomber', name: 'Y-Wing', role: 'Bomber', desc: 'Shielded bomber with an auto-turret and 12 proton torpedoes.', bp: 0 },
          { key: 'E_Wing_Squadron', kind: 'interceptor', name: 'E-Wing', role: 'Interceptor', desc: 'Fast shielded interceptor with heavy blasters and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'B-Wing_Squadron', kind: 'bomber', name: 'B-Wing', role: 'Heavy Bomber', desc: 'Heavy shielded assault bomber carrying 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Rogue_Squadron_Space', kind: 'hero', name: 'Rogue Squadron', role: 'Hero', desc: 'Wedge Antilles and Rogue Squadron with 6 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Millennium_Falcon', kind: 'hero', name: 'Millennium Falcon', role: 'Hero', desc: 'Han and Chewie in a heavy shielded freighter with 10 concussion missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          'Rebel_X-Wing_Squadron': { arch: 'multirole' },
          Z95_Headhunter_Rebel_Squadron: { arch: 'multirole' },
          A_Wing_Squadron: { arch: 'interceptor' },
          'Y-Wing_Squadron': { arch: 'bomber' },
          E_Wing_Squadron: { arch: 'interceptor' },
          'B-Wing_Squadron': { arch: 'heavyBomber' },
          Rogue_Squadron_Space: { arch: 'heroAce', as: 'multirole' },
          Millennium_Falcon: { arch: 'heroFreighter' }
        },
        lengths: {
          Viscount_Star_Defender: 17000,
          Home_One: 3200,
          Starhawk: 2400,
          Starhawk_Death_Clone: 2400,
          Calamari_Cruiser: 1200,
          Calamari_Cruiser_Death_Clone: 1200,
          Mc80a_Star_Cruiser_Wingless: 1200,
          MC_75_Cruiser: 1204,
          Profundity_Death_Clone: 1204,
          MC80B: 1200,
          Venator_Reb: 1137,
          Venator_Death_Clone: 1137,
          Alliance_Assault_Frigate: 700,
          Assault_Frigate_Death_Clone: 700,
          Alliance_Assault_FrigateII: 700,
          Reb_Assault_Frigate_Death_Clone: 700,
          Nebulon_B_Frigate: 300,
          Nebulon_Death_Clone: 300,
          Nebulon_B2_Frigate: 320, // *
          NebulonB2_Death_Clone: 320,
          MC30_Frigate: 560,
          MC30_Frigate_Death_Clone: 560,
          Quasar_Carrier: 340,
          Quasar_Carrier_Reb_Death_Clone: 340,
          Corellian_Corvette: 150,
          Corellian_Corvette_Death_Clone: 150,
          Hammerhead_Corvette: 116,
          Hammerhead_Corvette_Death_Clone: 116,
          Corellian_Gunboat: 120,
          Corellian_Gunboat_Death_Clone: 120,
          Marauder_Missile_Cruiser: 195,
          Marauder_Missile_Cruiser_Death_Clone: 195,
          Gallofree_Transport: 90,
          Gallofree_Transport_Death_Clone: 90,
          Skirmish_Rebel_Star_Base_5: 1800, // *
          Rebel_Star_Base_5_Death_Clone: 1800
        }
      },
      [AOTR]: {
        command: ['R_Mandator_Dreadnaught'],
        dreadnought: [['R_Mediator_Battlecruiser', 1], ['R_MC80_Independence', 1]],
        dreadnoughts: [1, 1],
        capital: [['R_MC80_Liberty', 2], ['R_MC80a_Alliance', 2], ['R_MC75_Profundity', 1], ['R_Dauntless_Cruiser', 1]],
        cruiser: [['R_Alliance_Assault_Frigate', 2], ['R_Dreadnaught_Cruiser', 2]],
        frigate: [['R_Nebulon_B_Frigate', 2], ['R_Corona_Frigate', 2], ['R_MC30_Frigate', 1]],
        escortFrigate: [['R_Corellian_Corvette', 2], ['R_Corona_Frigate', 1]],
        carrier: [['R_Quasar_Fire_Carrier', 2], ['R_Liberator_Cruiser', 1]],
        corvette: ['R_Corellian_Gunship', 'R_Corellian_Corvette', 'R_Hammerhead_Corvette', 'R_Marauder_Cruiser'],
        convoy: ['Gallofree_Transport'],
        station: ['Rebel_Star_Base_3'],
        roles: { raider: 'R_Corellian_Gunship', line: 'R_Marauder_Cruiser' },
        aiFighters: ['R_X_Wing_S', 'R_Z95_Headhunter_S', 'R_T_Wing_S'],
        aiBombers: ['R_Y_Wing_S', 'R_B_Wing_S'],
        roster: [
          { key: 'R_X_Wing_S', kind: 'multirole', name: 'X-Wing', role: 'Fighter', desc: 'Balanced shields, quad blasters and 6 proton torpedoes.', bp: 0 },
          { key: 'R_Z95_Headhunter_S', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded multirole fighter with 6 proton torpedoes.', bp: 0 },
          { key: 'R_T_Wing_S', kind: 'interceptor', name: 'T-Wing', role: 'Interceptor', desc: 'Fast shielded dogfighter with 6 concussion missiles.', bp: 0 },
          { key: 'R_Y_Wing_S', kind: 'bomber', name: 'Y-Wing', role: 'Bomber', desc: '12 proton torpedoes and a dorsal ion auto-turret.', bp: 0 },
          { key: 'R_A_Wing_S', kind: 'interceptor', name: 'A-Wing', role: 'Interceptor', desc: 'Top speed, tight turn rate and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'R_B_Wing_S', kind: 'bomber', name: 'B-Wing', role: 'Heavy Bomber', desc: 'Heavy armor, heavy blasters and 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Red_Squadron', kind: 'hero', name: 'Red Squadron', role: 'Hero', desc: 'Six-ship X-Wing squadron with 8 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Millennium_Falcon', kind: 'hero', name: 'Millennium Falcon', role: 'Hero', desc: 'Fast YT-1300 freighter with auto-turret and 10 missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          R_X_Wing_S: { arch: 'multirole', tweak: { sfHull: 61, sfShield: 26, laserDmg: 4.02 } },
          R_Z95_Headhunter_S: { arch: 'multirole', tweak: { sfHull: 54, sfShield: 21, laserDmg: 4.02 } },
          R_T_Wing_S: { arch: 'interceptor', tweak: { sfHull: 42, sfShield: 20 } },
          R_Y_Wing_S: { arch: 'bomber' },
          R_A_Wing_S: { arch: 'interceptor' },
          R_B_Wing_S: { arch: 'heavyBomber' },
          R_E_Wing_S: { arch: 'multirole' },
          R_K_Wing_S: { arch: 'heavyBomber' },
          Red_Squadron: { arch: 'heroAce' },
          Millennium_Falcon: { arch: 'heroFreighter' }
        },
        lengths: {
          R_Mandator_Dreadnaught: 8000,
          Mandator_Death_Clone: 8000,
          R_Mediator_Battlecruiser: 2000, // *
          Mediator_Calamari_Cruiser_Death_Clone: 2000,
          R_MC80_Independence: 1300,
          MC80_Independence_Death_Clone: 1300,
          R_MC80_Liberty: 1200,
          MC80_Liberty_Death_Clone: 1200,
          R_MC80a_Alliance: 1200,
          MC80a_Death_Clone: 1200,
          R_MC75_Profundity: 1204,
          MC75_Profundity_Death_Clone: 1204,
          R_Dauntless_Cruiser: 1200,
          Dauntless_Class_Cruiser_Death_Clone: 1200,
          R_Alliance_Assault_Frigate: 700,
          Reb_Assault_Frigate_Death_Clone: 700,
          R_Bothan_Assault_Cruiser: 850,
          BothanAssaultCruiserCruiser_Death_Clone: 850,
          R_MC60_Cruiser: 800, // *
          MC60_Death_Clone: 800,
          R_Dreadnaught_Cruiser: 600,
          Alliance_Dreadnaught_Death_Clone: 600,
          R_Liberator_Cruiser: 600,
          Rebel_Liberator_Death_Clone: 600,
          R_Nebulon_B_Frigate: 300,
          Nebulon_B_Death_Clone_01: 300,
          R_MC40_Destroyer: 500,
          MC40_Death_Clone: 500,
          R_MC30_Frigate: 450,
          R_Corona_Frigate: 275,
          R_Quasar_Fire_Carrier: 340,
          Rebel_Quasar_Death: 340,
          R_Corellian_Corvette: 150,
          Corellian_Corvette_Death_Clone: 150,
          R_Corellian_Gunship: 120,
          Corellian_Gunboat_Death_Clone: 120,
          R_Hammerhead_Corvette: 116,
          R_Marauder_Cruiser: 195,
          Gallofree_Transport: 90,
          Rebel_Star_Base_3: 1600 // *
        }
      }
    }
  },
  EMPIRE: {
    label: 'Galactic Empire',
    callsigns: CALLSIGNS.EMPIRE,
    officer: 'EHD',
    sources: {
      base: {
        command: ['Executor_Super_Star_Destroyer'],
        capital: ['Star_Destroyer'],
        cruiser: ['Victory_Destroyer'],
        frigate: ['Acclamator_Assault_Ship'],
        escortFrigate: ['Tartan_Patrol_Cruiser'],
        carrier: ['Acclamator_Assault_Ship'], // the Acclamator carries fighters too
        corvette: ['Broadside_Class_Cruiser'],
        convoy: ['Imperial_ATAT_Barge'],
        station: ['Empire_Star_Base_5'],
        aiFighters: ['TIE_Fighter_Squadron', 'TIE_Interceptor_Squadron', 'TIE_Defender_Squadron'],
        aiBombers: ['TIE_Bomber_Squadron'],
        roster: [
          { key: 'TIE_Fighter_Squadron', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship wing with higher hull durability than the Interceptor.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed and rapid quad blasters on a light hull.', bp: 0 },
          { key: 'TIE_Scout_Squadron', kind: 'multirole', name: 'TIE Scout', role: 'Fighter', desc: 'Shielded recon fighter with extended sensors and 6 missiles.', bp: 0 },
          { key: 'TIE_Bomber_Squadron', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Four-ship bomber wing carrying 16 proton torpedoes.', bp: 0 },
          { key: 'TIE_Phantom_Squadron', kind: 'interceptor', name: 'TIE Phantom', role: 'Interceptor', desc: 'High-speed shielded ambush fighter with heavy blaster output.', bp: ELITE_BP_COST, elite: true },
          { key: 'TIE_Defender_Squadron', kind: 'bomber', name: 'TIE Defender', role: 'Heavy Fighter', desc: 'Heavy shields, strong blasters and 10 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Darth_Vader_TIE_Fighter_Squadron', kind: 'hero', name: "Vader's TIE Adv.", role: 'Hero', desc: 'Darth Vader and Black Squadron with 6 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Slave_I', kind: 'hero', name: 'Slave I', role: 'Hero', desc: 'Boba Fett heavy gunship with 12 concussion missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ]
      },
      [EAWR]: {
        command: [['Executor_Star_Dreadnought', 2], ['Eclipse_Star_Dreadnought', 1]],
        capital: [['Star_Destroyer', 2], ['Star_Destroyer_II', 2], ['Secutor_Empire', 1]],
        cruiser: [['Victory_Destroyer', 2], ['Procursator', 2], ['Enforcer_Cruiser', 1]],
        frigate: [['Vindicator_Cruiser', 2], ['Gladiator_Star_Destroyer', 2], ['Acclamator_II', 1]],
        escortFrigate: [['Lancer', 2], ['Vigil_Corvette', 1]],
        carrier: [['Ton_Falk_Carrier', 2], ['Imperial_Escort_Carrier', 1]],
        corvette: ['Vigil_Corvette', 'Arquitens_E', 'Broadside_Cruiser'],
        convoy: ['Imperial_ATAT_Barge'],
        station: ['Skirmish_Empire_Star_Base_5'],
        roles: { raider: 'Vigil_Corvette', line: 'Arquitens_E', hold: ['Arquitens_E'] },
        aiFighters: ['TIE_Fighter_Squadron', 'TIE_Interceptor_Squadron', 'TIE_Hunter_Squadron', 'XG1_Starwing_Squadron'],
        aiBombers: ['TIE_Bomber_Squadron', 'TIE_Scimitar_Squadron'],
        roster: [
          { key: 'TIE_Fighter_Squadron', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship unshielded wing with a linked shot and sturdier hull.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed, rapid quad blasters and a linked shot on a light hull.', bp: 0 },
          { key: 'XG1_Starwing_Squadron', kind: 'multirole', name: 'Alpha-class Starwing', role: 'Fighter', desc: 'Shielded assault fighter with ion cannons and 6 proton torpedoes.', bp: 0 },
          { key: 'TIE_Bomber_Squadron', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Shielded bomber with an auto-turret and 12 proton torpedoes.', bp: 0 },
          { key: 'TIE_Avenger_Squadron', kind: 'interceptor', name: 'TIE Avenger', role: 'Interceptor', desc: 'Fast shielded interceptor with heavy blasters and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'TIE_Defender_Squadron', kind: 'bomber', name: 'TIE Defender', role: 'Heavy Fighter', desc: 'Heavy shields, blasters, ion cannons and 10 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Black_Squadron', kind: 'hero', name: 'Black Squadron', role: 'Hero', desc: 'Six-ship Vader squadron with heavy shields and a linked shot.', bp: HERO_BP_COST, hero: true },
          { key: 'Boba_Fett_Slave_I', kind: 'hero', name: 'Slave I', role: 'Hero', desc: 'Boba Fett shielded gunship with ion cannons and 12 concussion missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          TIE_Fighter_Squadron: { arch: 'light', tweak: { sfHull: 80 } },
          XG1_Starwing_Squadron: { arch: 'multirole', tweak: { sfHull: 62, sfShield: 35, sfEffSpeed: 4.9 } },
          TIE_Hunter_Squadron: { arch: 'multirole' },
          TIE_Interceptor_Squadron: { arch: 'interceptor', tweak: { sfHull: 62 } },
          TIE_Avenger_Squadron: { arch: 'interceptor', missiles: 6 },
          TIE_Bomber_Squadron: { arch: 'bomber' },
          TIE_Scimitar_Squadron: { arch: 'bomber' },
          TIE_Defender_Squadron: { arch: 'heavy' },
          Black_Squadron: { arch: 'heroAce', as: 'interceptor', tweak: { canTorp: false, torpMax: 0 } },
          Boba_Fett_Slave_I: { arch: 'heroGunship' }
        },
        lengths: {
          Executor_Star_Dreadnought: 19000,
          Eclipse_Star_Dreadnought: 17500,
          Star_Destroyer: 1600,
          Star_Destroyer_II: 1600,
          Death_Clone_Star_Destroyer: 1600,
          Death_Clone_Star_Destroyer_II: 1600,
          Secutor_Empire: 2200,
          Victory_Destroyer: 900,
          Procursator: 1200,
          Death_Clone_Procursator: 1200,
          Death_Clone_Victory_Destroyer: 900,
          Enforcer_Cruiser: 600,
          Death_Clone_Immobilizer_Cruiser: 600,
          Vindicator_Cruiser: 600,
          Death_Clone_Vindicator_Cruiser: 600,
          Gladiator_Star_Destroyer: 500,
          Death_Clone_Gladiator: 500,
          Acclamator_II: 752,
          Death_Clone_Acclamator: 752,
          Lancer: 250,
          Vigil_Corvette: 255,
          Arquitens_E: 325,
          Ton_Falk_Carrier: 500,
          Imperial_Escort_Carrier: 350, // *
          Broadside_Cruiser: 500, // *
          Imperial_ATAT_Barge: 120,
          DC_Imperial_ATAT_Barge: 120,
          Skirmish_Empire_Star_Base_5: 1800, // *
          Empire_Shield_Gate_5_Death_Clone: 1800
        }
      },
      // (Remake 3.5: as the Rebels')
      [EAWR35]: {
        escortFrigate: [['Lancer_Base', 2], ['Vigil_Spawn_TIE_Fighter', 1]],
        corvette: ['Vigil_Spawn_TIE_Fighter', 'Arquitens_Empire_Base', 'Broadside_Cruiser'],
        station: ['Skirmish_Empire_Starbase_Lv5'],
        roles: { raider: 'Vigil_Spawn_TIE_Fighter', line: 'Arquitens_Empire_Base', hold: ['Arquitens_Empire_Base'] },
        lengths: {
          Death_Clone_Executor: 19000,
          Death_Clone_Secutor: 2200,
          Lancer_Base: 250,
          Vigil_Spawn_TIE_Fighter: 255, // (the mod's name for the Vigil itself)
          Arquitens_Empire_Base: 325,
          Imperial_ATAT_Barge_Death_Clone: 120,
          Skirmish_Empire_Starbase_Lv5: 2600
        }
      },
      // (Remake 5.0: as the Rebels')
      [EAWR50]: {
        cruiser: [['Victory_Destroyer_MK_I', 2], ['Procursator', 2], ['Enforcer_Cruiser', 1]],
        frigate: [['Vindicator_Cruiser', 2], ['Gladiator_Star_Destroyer', 2], ['Acclamator_E', 1]],
        escortFrigate: [['Lancer_Corvette_Unit', 2], ['Vigil_Corvette_Unit', 1]],
        corvette: ['Vigil_Corvette_Unit', 'Arquitens_E', 'Broadside_Cruiser'],
        roles: { raider: 'Vigil_Corvette_Unit', line: 'Arquitens_E', hold: ['Arquitens_E', 'Broadside_Cruiser', 'Lancer_Corvette_Unit'] },
        rosterSwaps: { Black_Squadron: { key: 'R5_Black_Squadron' } }, // (the source's aces: Vader leads it)
        crafts: { R5_Black_Squadron: { arch: 'heroAce', as: 'interceptor', tweak: { canTorp: false, torpMax: 0 } } },
        lengths: {
          Victory_Destroyer_MK_I: 900,
          Death_Clone_Victory_Destroyer_MK_I: 900,
          Death_Clone_Secutor_Empire: 2200,
          Acclamator_E: 752,
          Lancer_Corvette_Unit: 250,
          Vigil_Corvette_Unit: 255
        }
      },
      [BFC]: {
        command: ['Executor_Super_Star_Destroyer'],
        dreadnought: [['Bellator_Star_Destroyer', 1], ['Secutor_Star_Destroyer', 2]],
        dreadnoughts: [1, 2],
        capital: [['Star_Destroyer_I', 3], ['Star_Destroyer_II', 2], ['Star_Destroyer_Interdictor', 1], ['Star_Destroyer_Onager', 1]],
        cruiser: [['Victory_Destroyer', 2], ['Victory_Destroyer_II', 2], ['Procursator', 1], ['Venator_IMP', 1]],
        frigate: [['Acclamator_Assault_Ship', 2], ['Gladiator_Class_Destroyer', 2], ['Imperial_Light_Cruiser', 1], ['Imperial_Nebulon_B_Frigate', 1]],
        escortFrigate: ['Raider_Corvette', 'Tartan_Patrol_Cruiser'],
        carrier: ['Escort_Carrier', 'Quasar_Carrier_IMP'],
        corvette: ['Raider_Corvette', 'Broadside_Class_Cruiser', 'Tartan_Patrol_Cruiser'],
        convoy: ['Imperial_ATAT_Barge'],
        station: ['Skirmish_Empire_Star_Base_5'],
        roles: { raider: 'Raider_Corvette', line: 'Tartan_Patrol_Cruiser' },
        aiFighters: ['TIE_Fighter_Squadron', 'TIE_Interceptor_Squadron', 'TIE_Defender_Squadron'],
        aiBombers: ['TIE_Bomber_Squadron', 'TIE_Defender_Squadron'],
        roster: [
          { key: 'TIE_Fighter_Squadron', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship unshielded wing with a linked shot and sturdier hull.', bp: 0 },
          { key: 'TIE_Hunter_Squadron', kind: 'multirole', name: 'TIE Hunter', role: 'Fighter', desc: 'Shielded Imperial multirole fighter with 6 proton torpedoes.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed, rapid quad blasters and a linked shot on a light hull.', bp: 0 },
          { key: 'TIE_Bomber_Squadron', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Shielded bomber with an auto-turret and 12 proton torpedoes.', bp: 0 },
          { key: 'TIE_Phantom_Squadron', kind: 'interceptor', name: 'TIE Phantom', role: 'Interceptor', desc: 'Fast shielded ambush interceptor with 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'TIE_Defender_Squadron', kind: 'bomber', name: 'TIE Defender', role: 'Heavy Fighter', desc: 'Heavy shields, strong blasters and 10 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Darth_Vader_TIE_Fighter_Squadron', kind: 'hero', name: "Vader's TIE Adv.", role: 'Hero', desc: 'Darth Vader and Black Squadron with heavy shields and 6 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: '181st_Squadron', kind: 'hero', name: '181st Squadron', role: 'Hero', desc: 'Elite 181st TIE Interceptor aces with rapid quad blasters.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          TIE_Fighter_Squadron: { arch: 'light', tweak: { sfHull: 80 } },
          TIE_Hunter_Squadron: { arch: 'multirole' },
          TIE_Interceptor_Squadron: { arch: 'interceptor', size: 5, tweak: { sfHull: 62 } },
          TIE_Bomber_Squadron: { arch: 'bomber' },
          TIE_Phantom_Squadron: { arch: 'interceptor' },
          TIE_Defender_Squadron: { arch: 'heavy' },
          Darth_Vader_TIE_Fighter_Squadron: { arch: 'heroAce', as: 'multirole' },
          '181st_Squadron': { arch: 'heroAce', as: 'interceptor' }
        },
        lengths: {
          Executor_Super_Star_Destroyer: 19000,
          Executor_Death_Clone: 19000,
          Bellator_Star_Destroyer: 7200,
          Bellator_Death_Clone: 7200,
          Secutor_Star_Destroyer: 2200,
          Secutor_Star_Destroyer_Death_Clone: 2200,
          Star_Destroyer_I: 1600,
          Star_Destroyer_I_Death_Clone: 1600,
          Star_Destroyer_II: 1600,
          Star_Destroyer_Death_Clone: 1600,
          Star_Destroyer_Interdictor: 1600,
          Star_Destroyer_Interdictor_Death_Clone: 1600,
          Star_Destroyer_Onager: 1400, // *
          Star_Destroyer_Onager_Death_Clone: 1400,
          Victory_Destroyer: 900,
          Victory_Destroyer_II: 900,
          Victory_Destroyer_Death_Clone: 900,
          Procursator: 1200,
          Procursator_Death_Clone: 1200,
          Venator_IMP: 1137,
          Acclamator_Assault_Ship: 752,
          Acclamator_Death_Clone: 752,
          Gladiator_Class_Destroyer: 500,
          Gladiator_Class_Destroyer_Death_Clone: 500,
          Imperial_Light_Cruiser: 325,
          Imperial_Light_Cruiser_Death_Clone: 325,
          Imperial_Nebulon_B_Frigate: 300,
          Imperial_Nebulon_B_Frigate_Death_Clone: 300,
          Escort_Carrier: 500,
          Escort_Carrier_Death_Clone: 500,
          Quasar_Carrier_IMP: 340,
          Quasar_Carrier_IMP_Death_Clone: 340,
          Raider_Corvette: 150,
          Raider_Corvette_Death_Clone: 150,
          Tartan_Patrol_Cruiser: 250,
          Tartan_Patrol_Cruiser_Death_Clone: 250,
          Broadside_Class_Cruiser: 500,
          Broadside_Class_Cruiser_Death_Clone: 500,
          Imperial_ATAT_Barge: 120,
          Imperial_ATAT_Barge_Death_Clone: 120,
          Skirmish_Empire_Star_Base_5: 2200, // *
          Death_Clone_Shieldgate_L5: 2200
        }
      },
      [AOTR]: {
        command: ['E_Executor_Star_Destroyer'],
        dreadnought: [['E_Bellator_Star_Destroyer', 1, 1], ['E_Allegiance_Star_Destroyer', 2]],
        dreadnoughts: [1, 1],
        capital: [['E_Imperial_Star_Destroyer_2', 2], ['E_Imperial_Star_Destroyer_1', 2], ['E_Tector_Star_Destroyer', 1]],
        cruiser: [['E_Victory_Star_Destroyer_2', 2], ['E_Victory_Star_Destroyer_1', 1], ['E_Vindicator_Cruiser', 2], ['E_Gladiator_Star_Destroyer', 1]],
        frigate: [['E_Strike_Cruiser', 2], ['E_Arquitens_Light_Cruiser', 2], ['E_Carrack_Cruiser', 1]],
        escortFrigate: [['E_Lancer_Frigate', 2], ['E_Nebulon_B2_Frigate', 1]],
        carrier: [['E_Ton_Falk_Carrier', 2], ['E_Gladiator_Star_Destroyer', 1]],
        corvette: ['E_Raider_Corvette', 'E_Imperial_Escort_Frigate', 'E_Beta_Cruiser'],
        convoy: ['T_Imperial_Action_Transport'],
        station: ['Empire_Star_Base_3'],
        roles: { raider: 'E_Raider_Corvette', line: 'E_Beta_Cruiser', roam: ['E_Raider_Corvette'], hold: ['E_Imperial_Escort_Frigate'] },
        aiFighters: ['E_TIE_Fighter_S', 'E_TIE_Interceptor_S', 'E_TIE_Hunter_S'],
        aiBombers: ['E_TIE_Bomber_S', 'E_TIE_Defender_S', 'E_XG1_Star_Wing_S'],
        roster: [
          { key: 'E_TIE_Fighter_S', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Agile unshielded fighter with rapid twin blasters and a linked shot.', bp: 0 },
          { key: 'E_TIE_Hunter_S', kind: 'multirole', name: 'TIE Hunter', role: 'Fighter', desc: 'Shielded multirole fighter with 6 proton torpedoes.', bp: 0 },
          { key: 'E_TIE_Interceptor_S', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'Fast unshielded dogfighter with quad blasters and a linked shot.', bp: 0 },
          { key: 'E_TIE_Bomber_S', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Shielded bomber with 12 proton torpedoes and a dorsal auto-turret.', bp: 0 },
          { key: 'E_TIE_Avenger_S', kind: 'interceptor', name: 'TIE Avenger', role: 'Interceptor', desc: 'Shielded high-speed interceptor with 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'E_TIE_Defender_S', kind: 'bomber', name: 'TIE Defender', role: 'Heavy Fighter', desc: 'Shielded tri-wing strike fighter with 8 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Darth_Vader_TIE_Fighter_Squadron', kind: 'hero', name: 'Darth Vader', role: 'Hero', desc: 'TIE Advanced x1 with 5 escorts and 8 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Soontir_Fel_Squadron', kind: 'hero', name: '181st Fighter Wing', role: 'Hero', desc: 'Six-ship elite TIE Interceptor squadron led by Baron Fel.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          E_TIE_Fighter_S: { arch: 'light', tweak: { sfHull: 82, laserDmg: 4.1 } },
          E_TIE_Hunter_S: { arch: 'multirole' },
          E_TIE_Interceptor_S: { arch: 'interceptor', size: 5, tweak: { sfHull: 72, laserDmg: 4.4 } },
          E_TIE_Bomber_S: { arch: 'bomber' },
          E_TIE_Avenger_S: { arch: 'interceptor' },
          E_TIE_Defender_S: { arch: 'heavy' },
          E_XG1_Star_Wing_S: { arch: 'heavyBomber' },
          Darth_Vader_TIE_Fighter_Squadron: { arch: 'heroAce' },
          Soontir_Fel_Squadron: { arch: 'heroAce', tweak: { maxSpeed: 290, turnRate: 2.25, sfHull: 185, sfShield: 0, fireCd: 0.11, laserDmg: 7.5 } }
        },
        lengths: {
          E_Executor_Star_Destroyer: 19000,
          Executor_Death_Clone: 19000,
          E_Bellator_Star_Destroyer: 7200,
          Bellator_Death_Clone: 7200,
          E_Allegiance_Star_Destroyer: 2200,
          Star_Destroyer_Allegiance_Death_Clone: 2200,
          E_Imperial_Star_Destroyer_2: 1600,
          Star_DestroyerII_Death_Clone: 1600,
          E_Imperial_Star_Destroyer_1: 1600,
          Star_Destroyer_Death_Clone: 1600,
          E_Tector_Star_Destroyer: 1600,
          Tector_Star_Destroyer_Death_Clone: 1600,
          E_Victory_Star_Destroyer_2: 900,
          Imperial_VictoryII_Destroyer_Death_Clone: 900,
          E_Victory_Star_Destroyer_1: 900,
          Imperial_Victory1_Destroyer_Death_Clone: 900,
          E_Vindicator_Cruiser: 600,
          Vindicator_Death_Clone: 600,
          E_Gladiator_Star_Destroyer: 600,
          Gladiator_Death_Clone: 600,
          E_Strike_Cruiser: 450,
          Imperial_StrikeCruiser_Death_Clone: 450,
          E_Arquitens_Light_Cruiser: 325,
          Arquitens_Death_Clone_00: 325,
          E_Carrack_Cruiser: 350,
          E_Lancer_Frigate: 250,
          E_Nebulon_B2_Frigate: 253,
          NebulonB2_Death_Clone: 253,
          E_Ton_Falk_Carrier: 500,
          Ton_Falk_Death: 500,
          E_Raider_Corvette: 150,
          E_Imperial_Escort_Frigate: 250, // *
          E_Beta_Cruiser: 200, // *
          T_Imperial_Action_Transport: 125,
          Empire_Star_Base_3: 2000, // *
          Template_FondorYard_3_Death_Clone: 2000
        }
      },
      [TR]: {
        // (the Praetor, near five kilometres, leads where the others have no room: it is too big for a dreadnought's lane)
        command: ['Executor_Star_Dreadnought', 'Sovereign_Star_Dreadnought', 'Skirmish_Praetor_II_Battlecruiser'],
        dreadnought: ['Skirmish_Tagge_Battlecruiser'],
        dreadnoughts: [1, 2],
        capital: [['Skirmish_Imperial_I_Star_Destroyer', 2], ['Skirmish_Imperial_II_Star_Destroyer', 1]],
        cruiser: ['Skirmish_Victory_I_Star_Destroyer', 'Skirmish_Victory_II_Star_Destroyer', 'Skirmish_Procursator_Star_Destroyer'],
        frigate: [['Skirmish_Strike_Cruiser', 2], ['Skirmish_Imperial_DHC', 2], ['Skirmish_Vindicator_Cruiser', 2], ['Skirmish_Acclamator_II', 1]],
        escortFrigate: ['Skirmish_Lancer_Frigate', 'Skirmish_Patrol_Nebulon_B'],
        carrier: ['Skirmish_Ton_Falk_Escort_Carrier', 'Skirmish_Imperial_Escort_Carrier'],
        corvette: ['Skirmish_IPV1', 'Skirmish_Crusader', 'Skirmish_Carrack_Cruiser'],
        convoy: ['Skirmish_Star_Galleon'],
        station: ['Empire_Star_Base_5'],
        roles: { raider: 'Skirmish_IPV1', line: 'Skirmish_Carrack_Cruiser' },
        aiFighters: ['TIE_Fighter_Squadron_Buildable', 'TIE_Interceptor_Squadron_Buildable', 'Preybird_Squadron_Buildable'],
        aiBombers: ['TIE_Bomber_Squadron_Buildable', 'Missile_Boat_Squadron_Buildable'],
        roster: [
          { key: 'TIE_Fighter_Squadron_Buildable', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship wing: fast, light and numerous.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed and rapid quad blasters on a light hull.', bp: 0 },
          { key: 'Preybird_Squadron_Buildable', kind: 'multirole', name: 'Preybird', role: 'Fighter', desc: 'Heavy, shielded fighter with strong blasters.', bp: 0 },
          { key: 'TIE_Bomber_Squadron_Buildable', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Twin-pod bomber with a heavy torpedo load.', bp: 0 },
          { key: 'TIE_Avenger_Squadron_Buildable', kind: 'interceptor', name: 'TIE Avenger', role: 'Interceptor', desc: 'Shielded, hyperdrive-equipped interceptor: the fastest TIE.', bp: ELITE_BP_COST, elite: true },
          { key: 'Missile_Boat_Squadron_Buildable', kind: 'bomber', name: 'Missile Boat', role: 'Heavy Bomber', desc: 'Fast assault boat with a huge missile load.', bp: ELITE_BP_COST, elite: true },
          { key: 'Soontir_Fel_181st_Squadron_MP', kind: 'hero', name: '181st Fighter Group', role: 'Hero', desc: 'Soontir Fel\'s 181st TIE Interceptor aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Maarek_Stele_181st_Squadron_MP', kind: 'hero', name: 'Stele\'s Defenders', role: 'Hero', desc: 'Maarek Stele\'s TIE Defender aces.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          TIE_Fighter_Squadron_Buildable: { arch: 'light' },
          TIE_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          Preybird_Squadron_Buildable: { arch: 'multirole' },
          TIE_Bomber_Squadron_Buildable: { arch: 'bomber' },
          TIE_Avenger_Squadron_Buildable: { arch: 'interceptor' },
          Missile_Boat_Squadron_Buildable: { arch: 'heavyBomber' },
          Soontir_Fel_181st_Squadron_MP: { arch: 'heroAce', as: 'interceptor' },
          Maarek_Stele_181st_Squadron_MP: { arch: 'heroAce', as: 'heavy' }
        }
      }
    }
  },
  ZANN: {
    label: 'Zann Consortium',
    callsigns: CALLSIGNS.UNDERWORLD,
    officer: 'UHD',
    sources: {
      base: {
        command: ['Kedalbe_Battleship'], // the Zann Consortium has no super-heavy: its largest battleship leads
        capital: ['Kedalbe_Battleship'],
        cruiser: ['Vengeance_Frigate'],
        frigate: ['Interceptor4_Frigate'],
        escortFrigate: ['Crusader_Gunship'],
        carrier: ['Jedi_Cruiser'], // the Venator it fields
        corvette: ['Marauder_Underworld'],
        convoy: ['Underworld_Vehicle_Transport'],
        station: ['Underworld_Star_Base_5'],
        // no command ship in a Fleet Battle (sffleetbattle.js leaves the lane out), as before
        noCommand: true,
        aiFighters: ['Underworld_Pirate_Fighter_Squadron', 'StarViper_Squadron', 'VWing_Squadron_P', 'Z95_Headhunter_Underworld_Squadron'],
        aiBombers: ['Skipray_Squadron'],
        roster: [
          { key: 'Underworld_Pirate_Fighter_Squadron', kind: 'multirole', name: 'Pirate Fighter', role: 'Fighter', desc: 'Sturdy frontline fighter armed with 8 concussion missiles.', bp: 0 },
          { key: 'VWing_Squadron_P', kind: 'interceptor', name: 'Pirate V-Wing', role: 'Interceptor', desc: 'Light, fast-firing dogfighter with a linked shot.', bp: 0 },
          { key: 'Z95_Headhunter_Underworld_Squadron', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded raider armed with 6 proton torpedoes.', bp: 0 },
          { key: 'Skipray_Squadron', kind: 'bomber', name: 'Skipray Blastboat', role: 'Bomber', desc: 'Armored gunboat with 12 proton torpedoes and an ion turret.', bp: 0 },
          { key: 'StarViper_Squadron', kind: 'interceptor', name: 'StarViper', role: 'Interceptor', desc: 'High agility, heavy blasters and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'Underworld_TIE_Defender_Squadron', kind: 'bomber', name: 'Stolen TIE Defender', role: 'Heavy Fighter', desc: 'Heavy shields, strong blasters and 10 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'IG-2000', kind: 'hero', name: 'IG-2000', role: 'Hero', desc: 'IG-88 solo interceptor with heavy regenerating shields.', bp: HERO_BP_COST, hero: true },
          { key: 'Houndstooth', kind: 'hero', name: "Hound's Tooth", role: 'Hero', desc: 'Bossk armored freighter with heavy shields and 16 missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ]
      },
      [EAWR]: {
        command: ['Subjugator_Zann'],
        capital: [['Krayt_Class_Destroyer', 2], ['Sabaoth_Destroyer', 2], ['Kedalbe_Battleship_U', 1], ['Hutt_Capital', 1]],
        cruiser: [['Vengeance_Frigate', 2], ['Javelin_U', 2], ['Hutt_Destroyer', 1]],
        frigate: [['Hutt_Medium_Frigate', 2], ['Hammerhead_B_Frigate', 2], ['Hutt_MRCruiser_U', 1]],
        escortFrigate: [['Crusader_Gunship_U', 2], ['Interceptor_IV', 1]],
        carrier: [['Quasar_Carrier_U', 2], ['Liberator_Carrier_U', 1]],
        corvette: ['Interceptor_IV', 'Interceptor_V', 'Marauder_Missile_Cruiser_U'],
        convoy: ['Action_Transport'],
        station: ['Skirmish_Underworld_Star_Base_5'],
        roles: { raider: 'Interceptor_IV', line: 'Marauder_Missile_Cruiser_U' },
        aiFighters: ['Rihkxyrk_Squadron', 'V-Wing_Squadron_U', 'Arc-170_Squadron_U', 'StarViper_Squadron_U'],
        aiBombers: ['Hullcracker_Squadron_U'],
        roster: [
          { key: 'Rihkxyrk_Squadron', kind: 'multirole', name: 'Rihkxyrk', role: 'Fighter', desc: 'Heavy Black Sun fighter with shields and 6 concussion missiles.', bp: 0 },
          { key: 'V-Wing_Squadron_U', kind: 'interceptor', name: 'V-Wing', role: 'Interceptor', desc: 'Fast-firing shielded dogfighter with a linked shot.', bp: 0 },
          { key: 'Arc-170_Squadron_U', kind: 'multirole', name: 'ARC-170', role: 'Fighter', desc: 'Shielded clone-era fighter with heavy blasters and 6 proton torpedoes.', bp: 0 },
          { key: 'Hullcracker_Squadron_U', kind: 'bomber', name: 'Hullcracker', role: 'Bomber', desc: 'Shielded Z-95 assault bomber with auto-turret and 12 proton torpedoes.', bp: 0 },
          { key: 'StarViper_Squadron_U', kind: 'interceptor', name: 'StarViper', role: 'Interceptor', desc: 'Agile shielded Mandalorian interceptor with heavy blasters and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'Skipray_Squadron', kind: 'bomber', name: 'Skipray Blastboat', role: 'Heavy Bomber', desc: 'Heavily shielded gunship with ion cannons and 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Peggat_Squadron', kind: 'hero', name: 'Peggat Squadron', role: 'Hero', desc: 'Six-ship shielded Mandalorian StarViper squadron with 8 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Bossk_Houndstooth', kind: 'hero', name: "Hound's Tooth", role: 'Hero', desc: 'Bossk shielded freighter with ion cannons, auto-turret and 10 missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          Rihkxyrk_Squadron: { arch: 'multirole', missiles: 6, tweak: { sfHull: 76, sfShield: 44 } },
          'Arc-170_Squadron_U': { arch: 'multirole', tweak: { sfHull: 78, sfShield: 46 } },
          'V-Wing_Squadron_U': { arch: 'interceptor', tweak: { canTorp: false, torpMax: 0, sfHull: 56, sfShield: 38 } },
          StarViper_Squadron_U: { arch: 'interceptor', tweak: { sfHull: 62, sfShield: 46 } },
          Hullcracker_Squadron_U: { arch: 'bomber' },
          Skipray_Squadron: { arch: 'heavyBomber' },
          Peggat_Squadron: { arch: 'heroAce', as: 'interceptor' },
          Bossk_Houndstooth: { arch: 'heroFreighter', profile: 'houndstooth' }
        },
        lengths: {
          Subjugator_Zann: 4800,
          Krayt_Class_Destroyer: 1480, // * (Remake model 672.6 × 2.20 m/u)
          Sabaoth_Destroyer: 1200, // Legends & Remake model (546.5 × 2.20)
          Kedalbe_Battleship_U: 1200, // * (matches SHIP_LENGTH_M.Kedalbe_Battleship)
          Hutt_Capital: 1500, // * (Chelandion-class; Remake model 722.8, 94% of ISD)
          Vengeance_Frigate: 600, // * (matches SHIP_LENGTH_M.Vengeance_Frigate)
          Javelin_U: 510, // * (Remake model 232.6 × 2.20 m/u)
          Death_Clone_Javelin: 510,
          Hutt_Destroyer: 900, // * (Darran Tan-class; Remake model 403.2 × 2.20 = 887)
          Hutt_Medium_Frigate: 480, // * (Tarrada-class; Remake model 214.9 × 2.20 = 473)
          Hammerhead_B_Frigate: 300, // modified EF76 Nebulon-B (Remake XML)
          Hutt_MRCruiser_U: 800, // * (Dor'bulla light cruiser in Remake)
          Crusader_Gunship_U: 150, // Legends & Remake model (69.9 × 2.20 = 154)
          Quasar_Carrier_U: 340,
          Liberator_Carrier_U: 700,
          Interceptor_IV: 150, // Legends
          Interceptor_V: 130, // * (Remake model 42.4 vs Interceptor_IV 49.4)
          Marauder_Missile_Cruiser_U: 195,
          Action_Transport: 125,
          Skirmish_Underworld_Star_Base_5: 1800, // * (same Shieldgate model as Empire_Star_Base_5)
          Underworld_Shield_Gate_5_Death_Clone: 1800
        }
      },
      // (Remake 3.5: as the Rebels')
      [EAWR35]: {
        escortFrigate: [['Crusader_Gunship_Base', 2], ['Interceptor_4_Base', 1]],
        carrier: [['Quasar_Carrier_U', 2], ['Liberator_Carrier_U2', 1]],
        corvette: ['Interceptor_4_Base', 'Interceptor_5_Base', 'Marauder_Missile_Cruiser_U'],
        convoy: ['Transport_Action_VI'],
        station: ['Skirmish_Underworld_Starbase_Lv5'],
        roles: { raider: 'Interceptor_4_Base', line: 'Marauder_Missile_Cruiser_U' },
        lengths: {
          Crusader_Gunship_Base: 150,
          Liberator_Carrier_U2: 700,
          Interceptor_4_Base: 150,
          Interceptor_5_Base: 130,
          Transport_Action_VI: 125,
          Skirmish_Underworld_Starbase_Lv5: 2600
        }
      },
      // (Remake 5.0: as the Rebels'. The V-Wing is a hired one there, the Hammerhead is the Old Republic's, and the Peggat
      // Squadron is gone: Xizor flies in its place)
      [EAWR50]: {
        capital: [['Aggressor_Destroyer', 2], ['Sabaoth_Destroyer', 2], ['Kedalbe_Battleship', 1], ['Hutt_Capital_Chelandion', 1]],
        cruiser: [['Vengeance_Destroyer', 2], ['Javelin_U', 2], ['Hutt_Destroyer', 1]],
        frigate: [['Hutt_Medium_Frigate', 2], ['Hammerhead_Frigate_U', 2], ['Hutt_MRCruiser_U', 1]],
        escortFrigate: [['Crusader_Gunship_Unit', 2], ['Interceptor_IV_Corvette_Unit', 1]],
        carrier: ['Freighter_Quasar_U'],
        corvette: ['Interceptor_IV_Corvette_Unit', 'Interceptor_III_Corvette_Unit', 'Marauder_Corvette_Unit'],
        roles: { raider: 'Interceptor_IV_Corvette_Unit', line: 'Marauder_Corvette_Unit' },
        aiFighters: ['Rihkxyrk_Squadron', 'V-Wing_Squadron_Merc_U', 'Arc-170_Squadron_U', 'StarViper_Squadron_U'],
        rosterSwaps: {
          'V-Wing_Squadron_U': { key: 'V-Wing_Squadron_Merc_U' },
          Peggat_Squadron: { key: 'Xizor_Virago', name: 'Virago', desc: "Prince Xizor's StarViper, with strong regenerating shields and concussion missiles." }
        },
        crafts: {
          'V-Wing_Squadron_Merc_U': { arch: 'interceptor', tweak: { canTorp: false, torpMax: 0, sfHull: 56, sfShield: 38 } },
          Xizor_Virago: { arch: 'heroGunship' }
        },
        lengths: {
          Aggressor_Destroyer: 1480,
          Kedalbe_Battleship: 1200,
          Hutt_Capital_Chelandion: 1500,
          Vengeance_Destroyer: 600,
          Hammerhead_Frigate_U: 315, // Legends
          Crusader_Gunship_Unit: 150,
          Freighter_Quasar_U: 340,
          Interceptor_IV_Corvette_Unit: 150, // Legends
          Interceptor_III_Corvette_Unit: 150, // * (the same size as the Interceptor IV)
          Marauder_Corvette_Unit: 195
        }
      }
    }
  },
  // Fall of the Republic (the mod names the Republic "Empire" and the Confederacy "Rebel")
  REPUBLIC: {
    label: 'Galactic Republic',
    callsigns: CALLSIGNS.REPUBLIC,
    officer: 'RHD',
    sources: {
      [FOTR]: {
        // (the Praetor, near four kilometres, leads where the Mandator has no room: it is too big for a dreadnought's lane)
        command: ['Mandator_II_Dreadnought', 'Skirmish_Praetor_I_Battlecruiser'],
        dreadnought: ['Skirmish_Procurator_Battlecruiser'],
        dreadnoughts: [1, 1],
        // (the Imperator and the Victory were new at the end of the war: few of them)
        capital: [['Skirmish_Venator_Star_Destroyer', 6], ['Skirmish_Imperator_Star_Destroyer', 1, 1]],
        cruiser: ['Skirmish_Victory_I_Star_Destroyer', 'Skirmish_REP_DHC'],
        heavy: [['Skirmish_Venator_Star_Destroyer', 2], ['Skirmish_Victory_I_Star_Destroyer', 1, 1], ['Skirmish_REP_DHC', 1]],
        frigate: ['Skirmish_Acclamator_I_Assault', 'Skirmish_Acclamator_II'],
        escortFrigate: ['Skirmish_Pelta', 'Skirmish_Arquitens'],
        carrier: ['Skirmish_Acclamator_I_Carrier', 'Skirmish_Starbolt'],
        corvette: ['Skirmish_DP20', 'Skirmish_Charger_C70', 'Skirmish_CR90'],
        convoy: ['Skirmish_Consular_Refit'],
        station: ['Empire_Star_Base_5'],
        roles: { raider: 'Skirmish_DP20', line: 'Skirmish_CR90' },
        aiFighters: ['ARC_170_Squadron_Buildable', 'Torrent_Squadron_Buildable', 'Clone_Z95_Headhunter_Squadron_Buildable'],
        aiBombers: ['Clone_BTLB_Y_Wing_Squadron_Buildable', 'NTB_630_Squadron_Buildable'],
        roster: [
          { key: 'ARC_170_Squadron_Buildable', kind: 'multirole', name: 'ARC-170', role: 'Fighter', desc: 'Heavy clone fighter with a tail gunner and 6 proton torpedoes.', bp: 0 },
          { key: 'Torrent_Squadron_Buildable', kind: 'interceptor', name: 'V-19 Torrent', role: 'Interceptor', desc: 'Fast-firing close-range dogfighter with a linked shot.', bp: 0 },
          { key: 'Clone_Z95_Headhunter_Squadron_Buildable', kind: 'multirole', name: 'Clone Z-95', role: 'Fighter', desc: 'Shielded clone Headhunter with 8 concussion missiles.', bp: 0 },
          { key: 'Clone_BTLB_Y_Wing_Squadron_Buildable', kind: 'bomber', name: 'BTL-B Y-Wing', role: 'Bomber', desc: '12 proton torpedoes and a dorsal ion turret.', bp: 0 },
          { key: 'Eta2_Actis_Squadron_Buildable', kind: 'interceptor', name: 'Eta-2 Actis', role: 'Interceptor', desc: 'Jedi interceptor: the fastest, tightest-turning craft in the fleet.', bp: ELITE_BP_COST, elite: true },
          { key: 'NTB_630_Squadron_Buildable', kind: 'bomber', name: 'NTB-630', role: 'Heavy Bomber', desc: 'Naval torpedo bomber with heavy armor and 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Odd_Ball_ARC170_Squad_Seven_Squadron_MP', kind: 'hero', name: 'Squad Seven', role: 'Hero', desc: "Odd Ball's ARC-170 squadron with 8 proton torpedoes.", bp: HERO_BP_COST, hero: true },
          { key: 'Rhys_Dallows_Bravo_Squadron_MP', kind: 'hero', name: 'Bravo Squadron', role: 'Hero', desc: "Rhys Dallows' fast, shielded N-1 squadron.", bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          ARC_170_Squadron_Buildable: { arch: 'multirole' },
          // (each craft flies the base game's craft of its role: the Clone Z-95 the Z-95, the V-19 Torrent the A-wing (the
          // Rebels' interceptor) with its linked shot in place of missiles,
          // the Eta-2 the A-wing as the Elite interceptor; the CIS's unshielded Hyena the TIE Bomber, four to a wing)
          Clone_Z95_Headhunter_Squadron_Buildable: { arch: 'multirole', profile: 'z95' },
          Torrent_Squadron_Buildable: { arch: 'interceptor', profile: 'awing', tweak: { canTorp: false, torpMax: 0 } },
          Eta2_Actis_Squadron_Buildable: { arch: 'interceptor', profile: 'awing', tweak: {} },
          Clone_BTLB_Y_Wing_Squadron_Buildable: { arch: 'bomber' },
          NTB_630_Squadron_Buildable: { arch: 'heavyBomber' },
          Odd_Ball_ARC170_Squad_Seven_Squadron_MP: { arch: 'heroAce', as: 'heavy' },
          Rhys_Dallows_Bravo_Squadron_MP: { arch: 'heroAce', as: 'interceptor' }
        },
        lengths: {
          Skirmish_Praetor_I_Battlecruiser: 3878,
          Mandator_II_Dreadnought: 8000,
          Skirmish_Procurator_Battlecruiser: 2592,
          Skirmish_Venator_Star_Destroyer: 1137,
          Skirmish_Imperator_Star_Destroyer: 1600,
          Skirmish_Victory_I_Star_Destroyer: 900,
          Skirmish_REP_DHC: 600,
          Skirmish_Acclamator_I_Assault: 752,
          Skirmish_Acclamator_II: 752,
          Skirmish_Acclamator_I_Carrier: 752,
          Skirmish_Pelta: 282,
          Skirmish_Arquitens: 325,
          Skirmish_Starbolt: 466,
          Skirmish_CR90: 150,
          Skirmish_DP20: 120,
          Skirmish_Charger_C70: 133,
          Skirmish_Consular_Refit: 139
        }
      },
      // Clone Wars Holdout Factions: the Republic Hardliners, with the war's ships and blue guns
      [CWH]: {
        label: 'Republic Hardliners',
        short: 'Hardliners',
        command: [['Praetor_Battlecruiser_Republic', 2], ['Mandator_II_Republic', 1]],
        dreadnought: ['Secutor_Rep_MP'],
        dreadnoughts: [1, 1],
        capital: [['Venator_Rep_MP', 5], ['Star_Destroyer_Rep_MP', 1, 1], ['Tector_Star_Destroyer_Republic_MP', 1, 1]],
        cruiser: [['Victory_Destroyer_Rep_MP', 2], ['VictoryII_Star_Destroyer_Rep_MP', 1], ['Provocator_Star_Destroyer_MP', 1]],
        frigate: [['Acclamator_Rep_MP', 3], ['Dreadnaught_Cruiser_Rep_MP', 1], ['Carrack_Strike_Cruiser_Rep_MP', 1]],
        escortFrigate: [['Pelta_Rep_MP', 2], ['Arquitens_Rep_MP', 1]],
        carrier: ['Acclamator_Rep_MP'], // (no carrier of its own but the Venator: the Acclamator launches V-19s)
        corvette: ['DP-20_Corvette_Rep', 'CR-90_Corvette_Rep', 'Sentinel_Rep_MP'],
        convoy: ['Consular_Rep_MP'],
        station: ['Skirmish_Republic_Star_Base_5'],
        roles: { raider: 'DP-20_Corvette_Rep', line: 'Sentinel_Rep_MP' },
        aiFighters: ['Arc-170_Squadron_Rep_MP', 'V-Wing_Squadron_Republic', 'Z-95_Squadron_Rep_MP', 'V-19_Squadron_Rep_MP'],
        aiBombers: ['BTL-B_Y-Wing_Squadron', 'Hullcracker_Squadron_Rep_MP'],
        roster: [
          { key: 'Arc-170_Squadron_Rep_MP', kind: 'multirole', name: 'ARC-170', role: 'Fighter', desc: 'Shielded clone fighter with heavy blasters and 6 proton torpedoes.', bp: 0 },
          { key: 'V-Wing_Squadron_Republic', kind: 'interceptor', name: 'V-Wing', role: 'Interceptor', desc: 'Fast-firing shielded dogfighter with a linked shot.', bp: 0 },
          { key: 'Z-95_Squadron_Rep_MP', kind: 'multirole', name: 'Clone Z-95', role: 'Fighter', desc: 'Shielded clone Headhunter with 8 concussion missiles.', bp: 0 },
          { key: 'BTL-B_Y-Wing_Squadron', kind: 'bomber', name: 'BTL-B Y-Wing', role: 'Bomber', desc: 'Shielded bomber with ion cannons, auto-turret and 12 proton torpedoes.', bp: 0 },
          { key: 'Delta_7_Starfighter_Squadron_Rep_MP', kind: 'interceptor', name: 'Delta-7', role: 'Interceptor', desc: 'Jedi interceptor: top speed, tight turn rate, shields and a linked shot.', bp: ELITE_BP_COST, elite: true },
          { key: 'J45_Sabre_Squadron_Rep_MP', kind: 'bomber', name: 'J-45 Sabre', role: 'Heavy Fighter', desc: 'Heavy shields, four heavy blasters and 10 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Reaper_Z95CVMR_Fighter_Squadron_MP', kind: 'hero', name: 'Reaper Squadron', role: 'Hero', desc: 'Six-ship clone Z-95 squadron with heavy shields and 8 proton torpedoes.', bp: HERO_BP_COST, hero: true },
          { key: 'Solomahal_Quadstar_MP', kind: 'hero', name: "Solomahal's Quadstar", role: 'Hero', desc: "General Solomahal's shielded gunship with ion cannons and 12 concussion missiles.", bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          'Arc-170_Squadron_Rep_MP': { arch: 'multirole' },
          'V-Wing_Squadron_Republic': { arch: 'interceptor', tweak: { canTorp: false, torpMax: 0, sfHull: 52, sfShield: 35 } },
          'Z-95_Squadron_Rep_MP': { arch: 'multirole', missiles: 8 },
          'V-19_Squadron_Rep_MP': { arch: 'interceptor' },
          'BTL-B_Y-Wing_Squadron': { arch: 'bomber' },
          Hullcracker_Squadron_Rep_MP: { arch: 'bomber' },
          Delta_7_Starfighter_Squadron_Rep_MP: { arch: 'interceptor', tweak: { canTorp: false, torpMax: 0, sfHull: 56, sfShield: 42, sfShieldRegen: 4, laserDmg: 4.24 } },
          J45_Sabre_Squadron_Rep_MP: { arch: 'heavy' },
          Reaper_Z95CVMR_Fighter_Squadron_MP: { arch: 'heroAce', as: 'multirole' },
          Solomahal_Quadstar_MP: { arch: 'heroGunship' }
        },
        // (as in Fall of the Republic, and * by the mod's own model at 2.2 m a unit)
        lengths: {
          Praetor_Battlecruiser_Republic: 4800, // Legends
          Mandator_II_Republic: 8000, // Legends
          Secutor_Rep_MP: 2200, // Legends
          Death_Clone_Secutor: 2200,
          Star_Destroyer_Rep_MP: 1600, // canon
          Death_Clone_Star_Destroyer_Rep: 1600,
          Tector_Star_Destroyer_Republic_MP: 1600, // Legends
          Death_Clone_Tector_Star_Destroyer: 1600,
          Venator_Rep_MP: 1137, // canon
          Death_Clone_Venator: 1137,
          Victory_Destroyer_Rep_MP: 900, // Legends
          VictoryII_Star_Destroyer_Rep_MP: 900,
          Death_Clone_Victory_Destroyer: 900,
          Provocator_Star_Destroyer_MP: 700, // *
          Death_Clone_Provocator: 700,
          Acclamator_Rep_MP: 752, // Legends
          Death_Clone_Acclamator: 752,
          Dreadnaught_Cruiser_Rep_MP: 600, // Legends
          Death_Clone_Dreadnaught_Cruiser_Rep: 600,
          Carrack_Strike_Cruiser_Rep_MP: 350, // Legends
          Pelta_Rep_MP: 282, // canon
          Arquitens_Rep_MP: 325, // Legends
          'DP-20_Corvette_Rep': 120, // Legends
          Death_Clone_Corellian_Gunboat: 120,
          'CR-90_Corvette_Rep': 150, // canon
          Death_Clone_Corellian_Corvette: 150,
          Sentinel_Rep_MP: 190, // *
          Consular_Rep_MP: 139, // the refit, canon
          Skirmish_Republic_Star_Base_5: 1800, // *
          Republic_Shield_Gate_5_Death_Clone: 1800
        }
      }
    }
  },
  CIS: {
    label: 'Confederacy of Independent Systems',
    short: 'Separatists',
    callsigns: CALLSIGNS.CIS,
    officer: 'EHD',
    sources: {
      [FOTR]: {
        command: ['Skirmish_Subjugator'],
        dreadnought: ['Skirmish_Lucrehulk_Battleship'],
        dreadnoughts: [1, 2],
        // (as many in the lanes as other fleets' dreadnoughts, but a few more of them in the battle all round)
        backdropFame: { Skirmish_Lucrehulk_Battleship: 6 },
        capital: [['Skirmish_Providence_Dreadnought', 2], ['Skirmish_Recusant_Dreadnought', 1]],
        cruiser: [['Skirmish_Recusant_Light_Destroyer', 3], ['Skirmish_Bulwark_I', 1]],
        frigate: ['Skirmish_Munificent'],
        escortFrigate: ['Skirmish_Diamond_Frigate', 'Skirmish_Lupus_Missile_Frigate'],
        carrier: ['Skirmish_Providence', 'Skirmish_Captor'],
        corvette: ['Skirmish_Marauder_Cruiser', 'Skirmish_Hardcell', 'Skirmish_Munifex'],
        convoy: ['Skirmish_C9979_Carrier'],
        station: ['Rebel_Star_Base_5'],
        roles: { raider: 'Skirmish_Marauder_Cruiser', line: 'Skirmish_Munifex' },
        aiFighters: ['Vulture_Squadron_Buildable', 'TriFighter_Squadron_Buildable', 'Belbullab22_Squadron_Buildable'],
        aiBombers: ['Hyena_Squadron_Buildable', 'Belbullab24_Squadron_Buildable'],
        // (its droid squadrons are bigger than the Republic's: half way to as many AI craft in a Fleet Battle, and all the way in a Deep Strike)
        evenCraft: 0.5,
        roster: [
          { key: 'Vulture_Squadron_Buildable', kind: 'multirole', name: 'Vulture Droid', role: 'Fighter', desc: 'Seven-droid swarm with light blasters and a linked shot.', bp: 0 },
          { key: 'TriFighter_Squadron_Buildable', kind: 'interceptor', name: 'Droid Tri-Fighter', role: 'Interceptor', desc: 'Fast, agile droid interceptor with a heavy nose blaster.', bp: 0 },
          { key: 'Belbullab22_Squadron_Buildable', kind: 'multirole', name: 'Belbullab-22', role: 'Fighter', desc: 'Shielded heavy fighter with rapid triple blasters.', bp: 0 },
          { key: 'Hyena_Squadron_Buildable', kind: 'bomber', name: 'Hyena Bomber', role: 'Bomber', desc: 'Droid bomber with proton torpedoes and concussion bombs.', bp: 0 },
          { key: 'Mankvim_Squadron_Buildable', kind: 'interceptor', name: 'Mankvim-814', role: 'Interceptor', desc: 'Shielded light interceptor built for speed.', bp: ELITE_BP_COST, elite: true },
          { key: 'Belbullab24_Squadron_Buildable', kind: 'bomber', name: 'Belbullab-24', role: 'Heavy Bomber', desc: 'Shielded strike bomber with a heavy torpedo load.', bp: ELITE_BP_COST, elite: true },
          { key: 'Vulpus_Squadron_MP', kind: 'hero', name: 'Vulpus Squadron', role: 'Hero', desc: "Asajj Ventress' Ginivex fanblade and its escorts.", bp: HERO_BP_COST, hero: true },
          { key: 'DFS1VR_31st_Squadron', kind: 'hero', name: '31st Flight', role: 'Hero', desc: 'DFS-1VR and the droids of the 31st Flight.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          Vulture_Squadron_Buildable: { arch: 'light' },
          Belbullab22_Squadron_Buildable: { arch: 'multirole' },
          TriFighter_Squadron_Buildable: { arch: 'interceptor' },
          Mankvim_Squadron_Buildable: { arch: 'interceptor', profile: 'awing', tweak: {} },
          Hyena_Squadron_Buildable: { arch: 'bomber', profile: 'tiebomber', size: 4 },
          Belbullab24_Squadron_Buildable: { arch: 'heavyBomber' },
          Vulpus_Squadron_MP: { arch: 'heroAce', as: 'interceptor' },
          DFS1VR_31st_Squadron: { arch: 'heroAce', as: 'multirole' }
        },
        lengths: {
          Skirmish_Subjugator: 4845,
          Skirmish_Lucrehulk_Battleship: 3170,
          Skirmish_Providence_Dreadnought: 2177,
          Skirmish_Recusant_Dreadnought: 2560,
          Skirmish_Recusant_Light_Destroyer: 1187,
          Skirmish_Bulwark_I: 1023,
          Skirmish_Munificent: 825,
          Skirmish_Diamond_Frigate: 250,
          Skirmish_Lupus_Missile_Frigate: 203,
          Skirmish_Providence: 1088,
          Skirmish_Captor: 616,
          Skirmish_Munifex: 300,
          Skirmish_Marauder_Cruiser: 195,
          Skirmish_Hardcell: 220,
          Skirmish_C9979_Carrier: 210
        }
      },
      // Clone Wars Holdout Factions: the Separatist Holdouts
      [CWH]: {
        label: 'Separatist Holdouts',
        short: 'Separatists',
        command: ['Subjugator_CIS_MP'],
        dreadnought: ['Lucrehulk_Battleship_CIS_MP'],
        dreadnoughts: [1, 1],
        backdropFame: { Lucrehulk_Battleship_CIS_MP: 4 },
        capital: [['Providence_Destroyer_CIS_MP', 3], ['Sabaoth_Destroyer_CIS_MP', 1]],
        cruiser: [['Recusant_Destroyer_CIS_MP', 2], ['Commerce_Guild_Light_Cruiser_CIS_MP', 1]],
        frigate: [['Munificent_Frigate_CIS_MP', 3], ['Fantail_Destroyer_CIS_MP', 1]],
        escortFrigate: [['Diamond_CIS_MP', 2], ['Geonosian_Cruiser_CIS_MP', 1]],
        carrier: ['Captor_HMC_CIS_MP'],
        // (the Hardcell comes in pairs in the mod: this is the ship of the pair)
        corvette: ['Hardcell_Battle_Refit', 'XX_777_Droid_Frigate_CIS_MP', 'Lupus_CIS_MP'],
        convoy: ['C9979_Carrier_CIS_MP'],
        station: ['Skirmish_CIS_Star_Base_5'],
        roles: { raider: 'Hardcell_Battle_Refit', line: 'Lupus_CIS_MP' },
        aiFighters: ['Vulture_Droid_Squadron_CIS', 'Tri_Fighter_Squadron_CIS', 'Belbullab_22_Squadron_CIS_MP', 'LOSS_Fighter_Squadron_CIS_MP'],
        aiBombers: ['Hyena_Droid_Squadron_CIS', 'Belbullab_24_Squadron_CIS_MP'],
        roster: [
          { key: 'Vulture_Droid_Squadron_CIS', kind: 'multirole', name: 'Vulture Droid', role: 'Fighter', desc: 'Seven-droid unshielded swarm with a linked shot.', bp: 0 },
          { key: 'Tri_Fighter_Squadron_CIS', kind: 'interceptor', name: 'Droid Tri-Fighter', role: 'Interceptor', desc: 'Seven fast, agile droids with rapid blasters and a linked shot.', bp: 0 },
          { key: 'Belbullab_22_Squadron_CIS_MP', kind: 'multirole', name: 'Belbullab-22', role: 'Fighter', desc: 'Shielded fighter with heavy blasters and 6 concussion missiles.', bp: 0 },
          { key: 'Hyena_Droid_Squadron_CIS', kind: 'bomber', name: 'Hyena Bomber', role: 'Bomber', desc: 'Four unshielded droid bombers with 16 proton torpedoes each.', bp: 0 },
          { key: 'Rogue_Class_Squadron_CIS_MP', kind: 'interceptor', name: 'Rogue-Class', role: 'Interceptor', desc: "The MagnaGuards' fast fighter, with shields, heavy blasters and a linked shot.", bp: ELITE_BP_COST, elite: true },
          { key: 'HMP_Gunship_Squadron_CIS', kind: 'bomber', name: 'HMP Gunship', role: 'Heavy Fighter', desc: 'Droid gunship with heavy shields, four blasters and 10 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Ventress_Fanblade_MP', kind: 'hero', name: "Ventress' Fanblade", role: 'Hero', desc: "Asajj Ventress' lone interceptor, with ion cannons and strong regenerating shields.", bp: HERO_BP_COST, hero: true },
          { key: 'Xanadu_Blood_CW_MP', kind: 'hero', name: 'Xanadu Blood', role: 'Hero', desc: "Cad Bane's heavily shielded gunship with 12 concussion missiles.", bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          Vulture_Droid_Squadron_CIS: { arch: 'light', tweak: { sfHull: 80 } },
          Tri_Fighter_Squadron_CIS: { arch: 'interceptor', tweak: { sfHull: 62 } },
          Belbullab_22_Squadron_CIS_MP: { arch: 'multirole', missiles: 6 },
          LOSS_Fighter_Squadron_CIS_MP: { arch: 'interceptor' },
          Hyena_Droid_Squadron_CIS: { arch: 'bomber', profile: 'tiebomber', size: 4 },
          Belbullab_24_Squadron_CIS_MP: { arch: 'bomber' },
          Rogue_Class_Squadron_CIS_MP: { arch: 'interceptor', tweak: { canTorp: false, torpMax: 0, sfHull: 56, sfShield: 42, sfShieldRegen: 4, laserDmg: 4.24 } },
          HMP_Gunship_Squadron_CIS: { arch: 'heavy' },
          Ventress_Fanblade_MP: { arch: 'heroGunship', profile: 'ig2000' },
          Xanadu_Blood_CW_MP: { arch: 'heroGunship' }
        },
        lengths: {
          Subjugator_CIS_MP: 4845, // Legends
          Lucrehulk_Battleship_CIS_MP: 3170, // canon
          Death_Clone_Lucrehulk: 3170,
          Providence_Destroyer_CIS_MP: 1088, // Legends
          Death_Clone_Providence: 1088,
          Sabaoth_Destroyer_CIS_MP: 1200, // as Remake 4.0's
          Recusant_Destroyer_CIS_MP: 1187, // canon
          Commerce_Guild_Light_Cruiser_CIS_MP: 910, // *
          Death_Clone_Commerce_Guild_Light_Cruiser_CIS: 910,
          Munificent_Frigate_CIS_MP: 825, // canon
          Death_Clone_Munificent_Frigate_CIS: 825,
          Fantail_Destroyer_CIS_MP: 608, // *
          Death_Clone_Fantail_Destroyer: 608,
          Diamond_CIS_MP: 250, // as in Fall of the Republic
          Geonosian_Cruiser_CIS_MP: 513, // *
          Captor_HMC_CIS_MP: 616, // as in Fall of the Republic
          Death_Clone_Captor_HMC: 616,
          Hardcell_Battle_Refit: 220, // Legends
          XX_777_Droid_Frigate_CIS_MP: 144, // *
          Lupus_CIS_MP: 203, // as in Fall of the Republic
          C9979_Carrier_CIS_MP: 210, // canon
          Skirmish_CIS_Star_Base_5: 1800, // *
          CIS_Shield_Gate_5_Death_Clone: 1800
        }
      }
    }
  },
  HUTTS: {
    label: 'Hutt Cartels',
    callsigns: CALLSIGNS.HUTTS,
    officer: 'UHD',
    sources: {
      [FOTR]: {
        command: ['Skirmish_DorBulla_Warship'],
        capital: ['Skirmish_Vontor_Destroyer'],
        cruiser: ['Skirmish_Karagga_Destroyer', 'Skirmish_Szajin_Cruiser'],
        frigate: ['Skirmish_Kossak_Frigate', 'Skirmish_Barabbula_Frigate'],
        escortFrigate: ['Skirmish_Juvard_Frigate'],
        carrier: ['Skirmish_Voracious_Carrier'],
        corvette: ['Skirmish_IPV1_Gunboat', 'Skirmish_Kaloth_Battlecruiser'],
        convoy: ['Skirmish_Raka_Freighter_Tender', 'Skirmish_Light_Minstrel_Yacht'],
        station: ['Hutt_Star_Base_5'],
        roles: { raider: 'Skirmish_IPV1_Gunboat', line: 'Skirmish_Kaloth_Battlecruiser' },
        aiFighters: ['MorningStar_A_Squadron_Buildable', 'Dunelizard_Interceptor_Squadron_Buildable', 'PDF_Z95_Headhunter_Squadron_Buildable'],
        aiBombers: ['MorningStar_C_Squadron_Buildable', 'Kimogila_Squadron_Buildable'],
        roster: [
          { key: 'MorningStar_A_Squadron_Buildable', kind: 'multirole', name: 'MorningStar-A', role: 'Fighter', desc: 'Rugged cartel fighter with paired blasters and missiles.', bp: 0 },
          { key: 'Dunelizard_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'Dunelizard', role: 'Interceptor', desc: 'Light, quick interceptor for chasing down bombers.', bp: 0 },
          { key: 'PDF_Z95_Headhunter_Squadron_Buildable', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded Headhunter with 8 concussion missiles.', bp: 0 },
          { key: 'MorningStar_C_Squadron_Buildable', kind: 'bomber', name: 'MorningStar-C', role: 'Bomber', desc: 'Armored cartel bomber with a proton torpedo load.', bp: 0 },
          { key: 'Scyk_Heavy_Fighter_Squadron_Buildable', kind: 'interceptor', name: 'Scyk', role: 'Interceptor', desc: 'Fast, hard-hitting M3-A interceptor.', bp: ELITE_BP_COST, elite: true },
          { key: 'Kimogila_Squadron_Buildable', kind: 'bomber', name: 'Kimogila', role: 'Heavy Fighter', desc: 'Shielded heavy fighter with strong blasters and 10 torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Piknab_Carsels_Gungan_Glory_Squadron_MP', kind: 'hero', name: 'Gungan Glory', role: 'Hero', desc: "Piknab Carsel's Z-95 squadron.", bp: HERO_BP_COST, hero: true },
          { key: 'Teroch_Komrk_Squadron', kind: 'hero', name: "Teroch's Kom'rk", role: 'Hero', desc: "Teroch's armored Mandalorian gunship with heavy missiles.", bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          MorningStar_A_Squadron_Buildable: { arch: 'multirole' },
          PDF_Z95_Headhunter_Squadron_Buildable: { arch: 'multirole' },
          Dunelizard_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          Scyk_Heavy_Fighter_Squadron_Buildable: { arch: 'interceptor' },
          MorningStar_C_Squadron_Buildable: { arch: 'bomber' },
          Kimogila_Squadron_Buildable: { arch: 'heavy' },
          Piknab_Carsels_Gungan_Glory_Squadron_MP: { arch: 'heroAce', as: 'multirole' },
          Teroch_Komrk_Squadron: { arch: 'heroGunship', tweak: { sfHull: 1100, sfShield: 180, sfEffSpeed: 5.9, laserDmg: 9.6, fireCd: 0.2, torpMax: 16 } }
        },
        lengths: {
          Skirmish_DorBulla_Warship: 4011,
          Skirmish_Vontor_Destroyer: 1600,
          Skirmish_Karagga_Destroyer: 1140,
          Skirmish_Szajin_Cruiser: 884,
          Skirmish_Kossak_Frigate: 378,
          Skirmish_Barabbula_Frigate: 419,
          Skirmish_Juvard_Frigate: 558,
          Skirmish_Voracious_Carrier: 2143,
          Skirmish_IPV1_Gunboat: 120,
          Skirmish_Kaloth_Battlecruiser: 307,
          Skirmish_Raka_Freighter_Tender: 200,
          Skirmish_Light_Minstrel_Yacht: 119,
          Hutt_Star_Base_5: 1800
        }
      },
      [TR]: {
        command: ['Skirmish_DorBulla_Warship'],
        capital: [['Skirmish_Vontor_Destroyer', 2], ['Skirmish_Karabos_Destroyer', 1]],
        cruiser: ['Skirmish_Karagga_Destroyer', 'Skirmish_Szajin_Cruiser'],
        frigate: ['Skirmish_Kossak_Frigate', 'Skirmish_Barabbula_Frigate'],
        escortFrigate: ['Skirmish_Juvard_Frigate'],
        carrier: ['Skirmish_Batil_Carrier'],
        corvette: ['Skirmish_IPV1_Gunboat', 'Skirmish_Kaloth_Battlecruiser'],
        convoy: ['Skirmish_Raka_Freighter_Tender', 'Skirmish_Hutt_Galleon'],
        station: ['Hutt_Star_Base_5'],
        roles: { raider: 'Skirmish_IPV1_Gunboat', line: 'Skirmish_Kaloth_Battlecruiser' },
        aiFighters: ['Aggressor_Assault_Fighter_Squadron_Buildable', 'Dunelizard_Interceptor_Squadron_Buildable', 'Z95_Squadron_Buildable'],
        aiBombers: ['BTLS1_Y_Wing_Squadron_Buildable', 'Kimogila_Squadron_Buildable'],
        roster: [
          { key: 'Aggressor_Assault_Fighter_Squadron_Buildable', kind: 'multirole', name: 'Aggressor', role: 'Fighter', desc: 'Heavy assault fighter with strong blasters.', bp: 0 },
          { key: 'Dunelizard_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'Dunelizard', role: 'Interceptor', desc: 'Light, quick interceptor for chasing down bombers.', bp: 0 },
          { key: 'Z95_Squadron_Buildable', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded veteran fighter with concussion missiles.', bp: 0 },
          { key: 'BTLS1_Y_Wing_Squadron_Buildable', kind: 'bomber', name: 'BTL-B Y-Wing', role: 'Bomber', desc: 'Proton torpedoes and a dorsal ion turret.', bp: 0 },
          { key: 'StarViper_Squadron_Buildable', kind: 'interceptor', name: 'StarViper', role: 'Interceptor', desc: 'High agility and heavy blasters.', bp: ELITE_BP_COST, elite: true },
          { key: 'Kimogila_Squadron_Buildable', kind: 'bomber', name: 'Kimogila', role: 'Heavy Fighter', desc: 'Shielded heavy fighter with strong blasters and torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Thweek_StarViper_II_Squadron_MP', kind: 'hero', name: 'Thweek', role: 'Hero', desc: 'Thweek\'s StarViper aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Kath_Scarlet', kind: 'hero', name: 'Kath Scarlet', role: 'Hero', desc: 'Kath Scarlet\'s heavily armed pirate gunship.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          Aggressor_Assault_Fighter_Squadron_Buildable: { arch: 'multirole' },
          Dunelizard_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          Z95_Squadron_Buildable: { arch: 'multirole' },
          BTLS1_Y_Wing_Squadron_Buildable: { arch: 'bomber' },
          StarViper_Squadron_Buildable: { arch: 'interceptor' },
          Kimogila_Squadron_Buildable: { arch: 'heavy' },
          Thweek_StarViper_II_Squadron_MP: { arch: 'heroAce', as: 'interceptor' },
          Kath_Scarlet: { arch: 'heroGunship', tweak: { sfHull: 840, sfShield: 280, sfEffSpeed: 7.3, laserDmg: 11.2, fireCd: 0.22, torpMax: 10 } }
        },
        lengths: { Hutt_Star_Base_5: 1800 }
      }
    }
  },
  // Thrawn's Revenge
  NEWREPUBLIC: {
    label: 'New Republic',
    callsigns: CALLSIGNS.NEWREPUBLIC,
    officer: 'RHD',
    sources: {
      [TR]: {
        command: ['Viscount_Star_Defender'],
        dreadnought: ['Skirmish_Mediator', 'Skirmish_Home_One_Type'],
        dreadnoughts: [1, 1],
        capital: [['Skirmish_Nebula_Star_Destroyer', 2], ['Skirmish_MC80B_Early', 1], ['Skirmish_MC90', 1]],
        cruiser: ['Skirmish_Dauntless', 'Skirmish_Majestic', 'Skirmish_MC75'],
        frigate: [['Skirmish_Alliance_Assault_Frigate', 2], ['Skirmish_Nebulon_B_Frigate_Early', 2], ['Skirmish_Alliance_Assault_Frigate_II', 1], ['Skirmish_MC40a', 1]],
        escortFrigate: ['Skirmish_Nebulon_B_Frigate_Early', 'Skirmish_Belarus'],
        carrier: ['Skirmish_Endurance_Fleet_Carrier', 'Skirmish_Quasar'],
        corvette: ['Skirmish_Warrior_Gunship', 'Skirmish_CR90', 'Skirmish_Corona', 'Skirmish_Marauder_NR'],
        convoy: ['Skirmish_DP20'],
        station: ['Rebel_Star_Base_5'],
        roles: { raider: 'Skirmish_Warrior_Gunship', line: 'Skirmish_Marauder_NR', hold: ['Skirmish_Marauder_NR'] },
        aiFighters: ['X_Wing_Squadron_Buildable', 'A_Wing_Squadron_Buildable', 'Z95_Squadron_Buildable'],
        aiBombers: ['Y_Wing_Squadron_Buildable', 'B_Wing_Squadron_Buildable'],
        roster: [
          { key: 'X_Wing_Squadron_Buildable', kind: 'multirole', name: 'X-Wing', role: 'Fighter', desc: 'Balanced shields, quad blasters and proton torpedoes.', bp: 0 },
          { key: 'A_Wing_Squadron_Buildable', kind: 'interceptor', name: 'A-Wing', role: 'Interceptor', desc: 'Top speed, tight turn rate and concussion missiles.', bp: 0 },
          { key: 'Z95_Squadron_Buildable', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded veteran fighter with concussion missiles.', bp: 0 },
          { key: 'Y_Wing_Squadron_Buildable', kind: 'bomber', name: 'BTL-S3 Y-Wing', role: 'Bomber', desc: 'Proton torpedoes and a dorsal ion turret.', bp: 0 },
          { key: 'E_Wing_Squadron_Buildable', kind: 'interceptor', name: 'E-Wing', role: 'Interceptor', desc: 'Fast escort fighter with heavy triple blasters.', bp: ELITE_BP_COST, elite: true },
          { key: 'B_Wing_Squadron_Buildable', kind: 'bomber', name: 'B-Wing', role: 'Heavy Bomber', desc: 'Heavy armor, heavy blasters and a big torpedo load.', bp: ELITE_BP_COST, elite: true },
          { key: 'Wedge_Antilles_Rogue_Xwing_MP', kind: 'hero', name: 'Rogue Squadron', role: 'Hero', desc: 'Wedge Antilles and Rogue Squadron\'s X-Wing aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Alexandra_Winger_Blue_Squadron_MP', kind: 'hero', name: 'Blue Squadron', role: 'Hero', desc: 'Alexandra Winger\'s Blue Squadron X-Wing aces.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          X_Wing_Squadron_Buildable: { arch: 'multirole' },
          A_Wing_Squadron_Buildable: { arch: 'interceptor' },
          Z95_Squadron_Buildable: { arch: 'multirole' },
          Y_Wing_Squadron_Buildable: { arch: 'bomber' },
          E_Wing_Squadron_Buildable: { arch: 'interceptor' },
          B_Wing_Squadron_Buildable: { arch: 'heavyBomber' },
          Wedge_Antilles_Rogue_Xwing_MP: { arch: 'heroAce', as: 'multirole', tweak: { laserDmg: 6.9 } },
          Alexandra_Winger_Blue_Squadron_MP: { arch: 'heroAce', as: 'multirole', tweak: { sfShield: 170, sfShieldRegen: 11 } }
        },
        lengths: { Rebel_Star_Base_5: 1400 }
      }
    }
  },
  ERIADU: {
    label: 'Eriadu Authority',
    callsigns: CALLSIGNS.ERIADU,
    officer: 'EHD',
    sources: {
      [TR]: {
        // (the Praetor, near five kilometres, leads where the others have no room: it is too big for a dreadnought's lane)
        command: ['Assertor_Star_Dreadnought', 'Sovereign_Star_Dreadnought', 'Praetor_II_Battlecruiser'],
        dreadnought: [['Skirmish_Tagge_Battlecruiser', 1], ['Bellator_Star_Dreadnought', 1, 1]],
        dreadnoughts: [1, 2],
        capital: [['Skirmish_Imperial_I_Star_Destroyer', 2], ['Skirmish_Imperial_II_Star_Destroyer', 1]],
        cruiser: ['Skirmish_Victory_I_Star_Destroyer'],
        frigate: [['Skirmish_Imperial_I_Frigate', 2], ['Skirmish_Gladiator_I', 2], ['Skirmish_Acclamator_Patrol_Refit', 1]],
        escortFrigate: ['Skirmish_Arquitens'],
        carrier: ['Skirmish_Imperial_Escort_Carrier'],
        corvette: ['Skirmish_IPV1', 'Skirmish_Raider_II_Corvette', 'Skirmish_Charger_C70', 'Skirmish_Adz_Patrol_Destroyer'],
        convoy: ['Skirmish_Galleon'],
        station: ['Empire_Star_Base_5'],
        roles: { raider: 'Skirmish_IPV1', line: 'Skirmish_Adz_Patrol_Destroyer', hold: ['Skirmish_Adz_Patrol_Destroyer'] },
        aiFighters: ['TIE_Fighter_Squadron_Buildable', 'TIE_Interceptor_Squadron_Buildable', 'TIE_Sentinel_Squadron_Buildable'],
        aiBombers: ['TIE_Bomber_Squadron_Buildable', 'Scimitar_Squadron_Buildable'],
        roster: [
          { key: 'TIE_Fighter_Squadron_Buildable', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship wing: fast, light and numerous.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed and rapid quad blasters on a light hull.', bp: 0 },
          { key: 'TIE_Sentinel_Squadron_Buildable', kind: 'multirole', name: 'TIE Sentinel', role: 'Fighter', desc: 'Shielded heavy TIE with concussion missiles.', bp: 0 },
          { key: 'TIE_Bomber_Squadron_Buildable', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Twin-pod bomber with a heavy torpedo load.', bp: 0 },
          { key: 'A9_Squadron_Buildable', kind: 'interceptor', name: 'A-9 Vigilance', role: 'Interceptor', desc: 'Very fast, light interceptor.', bp: ELITE_BP_COST, elite: true },
          { key: 'Scimitar_Squadron_Buildable', kind: 'bomber', name: 'Scimitar', role: 'Heavy Bomber', desc: 'Fast assault bomber with a heavy torpedo load.', bp: ELITE_BP_COST, elite: true },
          { key: 'Tomax_Bren_White_Death_Squadron', kind: 'hero', name: 'White Death', role: 'Hero', desc: 'Tomax Bren\'s Scimitar bomber aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Nerwal_Avenger_Squadron_MP', kind: 'hero', name: 'Avenger Squadron', role: 'Hero', desc: 'Nerwal\'s TIE Avenger aces.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          TIE_Fighter_Squadron_Buildable: { arch: 'light' },
          TIE_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          TIE_Sentinel_Squadron_Buildable: { arch: 'multirole' },
          TIE_Bomber_Squadron_Buildable: { arch: 'bomber' },
          A9_Squadron_Buildable: { arch: 'interceptor' },
          Scimitar_Squadron_Buildable: { arch: 'heavyBomber' },
          Tomax_Bren_White_Death_Squadron: { arch: 'heroAce', as: 'bomber' },
          Nerwal_Avenger_Squadron_MP: { arch: 'heroAce', as: 'interceptor' }
        }
      }
    }
  },
  MALDROOD: {
    label: 'Greater Maldrood',
    callsigns: CALLSIGNS.MALDROOD,
    officer: 'EHD',
    sources: {
      [TR]: {
        command: ['Sovereign_Star_Dreadnought', 'Bellator_Star_Dreadnought'],
        dreadnought: ['Skirmish_Tagge_Battlecruiser'],
        dreadnoughts: [1, 1],
        capital: [['Skirmish_Imperial_I_Star_Destroyer', 2], ['Skirmish_Imperial_II_Star_Destroyer', 1], ['Skirmish_Tector_Star_Destroyer', 1]],
        cruiser: [['Skirmish_Crimson_Victory_II_Star_Destroyer', 2], ['Skirmish_Victory_I_Star_Destroyer', 1]],
        frigate: [['Skirmish_Vindicator_Cruiser', 2], ['Skirmish_Strike_Cruiser', 2], ['Skirmish_Acclamator_II', 1], ['Skirmish_Imperial_II_Frigate', 1]],
        escortFrigate: ['Skirmish_Tartan_Patrol_Cruiser'],
        carrier: ['Skirmish_Imperial_Escort_Carrier'],
        corvette: ['Skirmish_IPV1_Zeta', 'Skirmish_Customs_Corvette', 'Skirmish_Carrack_Cruiser'],
        convoy: ['Skirmish_Star_Galleon'],
        station: ['Empire_Star_Base_5'],
        roles: { raider: 'Skirmish_IPV1_Zeta', line: 'Skirmish_Carrack_Cruiser' },
        aiFighters: ['TIE_Fighter_Squadron_Buildable', 'TIE_Interceptor_Squadron_Buildable', 'TIE_gt_Squadron_Buildable'],
        aiBombers: ['TIE_Bomber_Squadron_Buildable', 'TIE_Oppressor_Squadron_Buildable'],
        roster: [
          { key: 'TIE_Fighter_Squadron_Buildable', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship wing: fast, light and numerous.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed and rapid quad blasters on a light hull.', bp: 0 },
          { key: 'TIE_gt_Squadron_Buildable', kind: 'multirole', name: 'TIE/gt', role: 'Fighter', desc: 'Ground-attack TIE with concussion missiles.', bp: 0 },
          { key: 'TIE_Bomber_Squadron_Buildable', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Twin-pod bomber with a heavy torpedo load.', bp: 0 },
          { key: 'TIE_Avenger_Squadron_Buildable', kind: 'interceptor', name: 'TIE Avenger', role: 'Interceptor', desc: 'Shielded, hyperdrive-equipped interceptor: the fastest TIE.', bp: ELITE_BP_COST, elite: true },
          { key: 'TIE_Oppressor_Squadron_Buildable', kind: 'bomber', name: 'TIE Oppressor', role: 'Heavy Bomber', desc: 'Fast attack bomber with torpedoes and proton bombs.', bp: ELITE_BP_COST, elite: true },
          { key: 'Tyresi_Gurtt_Bolt_Squadron_MP', kind: 'hero', name: 'Bolt Squadron', role: 'Hero', desc: 'Tyresi Gurtt\'s Clutch fighter aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Vynder_Rho_Squadron_MP', kind: 'hero', name: 'Rho Squadron', role: 'Hero', desc: 'Vynder\'s Star Wing gunboat aces.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          TIE_Fighter_Squadron_Buildable: { arch: 'light' },
          TIE_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          TIE_gt_Squadron_Buildable: { arch: 'multirole', missiles: 6 },
          TIE_Bomber_Squadron_Buildable: { arch: 'bomber' },
          TIE_Avenger_Squadron_Buildable: { arch: 'interceptor' },
          TIE_Oppressor_Squadron_Buildable: { arch: 'heavyBomber' },
          Tyresi_Gurtt_Bolt_Squadron_MP: { arch: 'heroAce', as: 'multirole' },
          Vynder_Rho_Squadron_MP: { arch: 'heroAce', as: 'heavy' }
        }
      }
    }
  },
  PENTASTAR: {
    label: 'Pentastar Alignment',
    callsigns: CALLSIGNS.PENTASTAR,
    officer: 'EHD',
    sources: {
      [TR]: {
        // (the Praetor, near five kilometres, leads where the others have no room: it is too big for a dreadnought's lane)
        command: ['Reaper', 'Mandator_III_Dreadnought', 'Skirmish_Praetor_Carrier_Battlecruiser'],
        dreadnought: ['Skirmish_Tagge_Battlecruiser'],
        dreadnoughts: [1, 2],
        capital: [['Skirmish_Imperial_I_Star_Destroyer', 2], ['Skirmish_Secutor_Star_Destroyer', 1], ['Skirmish_Tector_Star_Destroyer', 1]],
        cruiser: ['Skirmish_Procursator_Star_Destroyer', 'Skirmish_Venator_Star_Destroyer'],
        frigate: ['Skirmish_Acclamator_I_Assault', 'Skirmish_Enforcer_Picket_Cruiser', 'Skirmish_Imperial_DHC'],
        escortFrigate: ['Skirmish_Tartan_Patrol_Cruiser', 'Skirmish_Trenchant'],
        carrier: ['Skirmish_Ton_Falk_Escort_Carrier'],
        corvette: ['Skirmish_Raider_I_Corvette', 'Skirmish_Corellian_Buccaneer', 'Skirmish_Marauder_Picket_Cruiser'],
        convoy: ['Skirmish_Imperial_Cargo_Ship'],
        station: ['Empire_Star_Base_5'],
        roles: { raider: 'Skirmish_Raider_I_Corvette', line: 'Skirmish_Marauder_Picket_Cruiser', hold: ['Skirmish_Marauder_Picket_Cruiser'] },
        aiFighters: ['TIE_Fighter_Squadron_Buildable', 'TIE_Interceptor_Squadron_Buildable', 'TIE_gt_Squadron_Buildable'],
        aiBombers: ['TIE_Bomber_Squadron_Buildable', 'Starwing_Squadron_Buildable'],
        roster: [
          { key: 'TIE_Fighter_Squadron_Buildable', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship wing: fast, light and numerous.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed and rapid quad blasters on a light hull.', bp: 0 },
          { key: 'TIE_gt_Squadron_Buildable', kind: 'multirole', name: 'TIE/gt', role: 'Fighter', desc: 'Ground-attack TIE with concussion missiles.', bp: 0 },
          { key: 'TIE_Bomber_Squadron_Buildable', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Twin-pod bomber with a heavy torpedo load.', bp: 0 },
          { key: 'V38_Assault_Fighter_Buildable', kind: 'interceptor', name: 'V38', role: 'Interceptor', desc: 'Very fast, shielded assault fighter.', bp: ELITE_BP_COST, elite: true },
          { key: 'Starwing_Squadron_Buildable', kind: 'bomber', name: 'Xg-1 Star Wing', role: 'Heavy Bomber', desc: 'Armored assault gunboat with a heavy missile load.', bp: ELITE_BP_COST, elite: true },
          { key: 'Whisper_Sigma_Squadron_MP', kind: 'hero', name: 'Sigma Squadron', role: 'Hero', desc: 'Whisper\'s cloaking TIE Phantom aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Imperial_Ace_Squadron_MP', kind: 'hero', name: 'Imperial Aces', role: 'Hero', desc: 'TIE X7 prototype pilots.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          TIE_Fighter_Squadron_Buildable: { arch: 'light' },
          TIE_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          TIE_gt_Squadron_Buildable: { arch: 'multirole', missiles: 6 },
          TIE_Bomber_Squadron_Buildable: { arch: 'bomber' },
          V38_Assault_Fighter_Buildable: { arch: 'interceptor' },
          Starwing_Squadron_Buildable: { arch: 'heavyBomber' },
          Whisper_Sigma_Squadron_MP: { arch: 'heroAce', as: 'interceptor' },
          Imperial_Ace_Squadron_MP: { arch: 'heroAce', as: 'heavy' }
        }
      }
    }
  },
  ZSINJ: {
    label: "Zsinj's Empire",
    callsigns: CALLSIGNS.ZSINJ,
    officer: 'EHD',
    sources: {
      [TR]: {
        command: ['Vengeance_Star_Dreadnought', 'Sovereign_Star_Dreadnought'],
        dreadnought: [['Skirmish_Sorannan_Star_Destroyer', 3], ['Skirmish_Tagge_Battlecruiser', 1]],
        dreadnoughts: [1, 2],
        capital: [['Skirmish_Imperial_I_Star_Destroyer', 2], ['Skirmish_Imperial_II_Star_Destroyer', 1], ['Skirmish_Aggressor_Star_Destroyer', 1]],
        cruiser: [['Skirmish_Victory_II_Star_Destroyer', 2], ['Skirmish_Dragon_Heavy_Cruiser', 1]],
        frigate: [['Skirmish_Imperial_Nebulon_B', 3], ['Skirmish_Neutron_Star', 2], ['Skirmish_Vengeance_Frigate', 1]],
        escortFrigate: ['Skirmish_Lancer_Frigate', 'Skirmish_Imperial_Nebulon_B'],
        carrier: ['Skirmish_Quasar_Empire'],
        corvette: ['Skirmish_CR92', 'Skirmish_Imperial_CR90', 'Skirmish_Interceptor_IV_Frigate'],
        convoy: ['Skirmish_Super_Transport_XI'],
        station: ['Empire_Star_Base_5'],
        roles: { raider: 'Skirmish_CR92', line: 'Skirmish_Interceptor_IV_Frigate' },
        aiFighters: ['TIE_Fighter_Squadron_Buildable', 'TIE_Interceptor_Squadron_Buildable', 'Z95_Squadron_Buildable'],
        aiBombers: ['TIE_Bomber_Squadron_Buildable', 'Starwing_Squadron_Buildable'],
        roster: [
          { key: 'TIE_Fighter_Squadron_Buildable', kind: 'multirole', name: 'TIE Fighter', role: 'Fighter', desc: 'Seven-ship wing: fast, light and numerous.', bp: 0 },
          { key: 'TIE_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'TIE Interceptor', role: 'Interceptor', desc: 'High speed and rapid quad blasters on a light hull.', bp: 0 },
          { key: 'Z95_Squadron_Buildable', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded veteran fighter with concussion missiles.', bp: 0 },
          { key: 'TIE_Bomber_Squadron_Buildable', kind: 'bomber', name: 'TIE Bomber', role: 'Bomber', desc: 'Twin-pod bomber with a heavy torpedo load.', bp: 0 },
          { key: 'TIE_Raptor_Squadron_Buildable', kind: 'interceptor', name: 'TIE Raptor', role: 'Interceptor', desc: 'Zsinj\'s fast, light interceptor.', bp: ELITE_BP_COST, elite: true },
          { key: 'Starwing_Squadron_Buildable', kind: 'bomber', name: 'Xg-1 Star Wing', role: 'Heavy Bomber', desc: 'Armored assault gunboat with a heavy missile load.', bp: ELITE_BP_COST, elite: true },
          { key: 'Tetran_Cowall_False_181st_Squadron_MP', kind: 'hero', name: 'False 181st', role: 'Hero', desc: 'Tetran Cowall\'s TIE Interceptor aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Jag_127th_Squadron_MP', kind: 'hero', name: '127th Squadron', role: 'Hero', desc: 'Jag\'s ARC-170 veterans.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          TIE_Fighter_Squadron_Buildable: { arch: 'light' },
          TIE_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          Z95_Squadron_Buildable: { arch: 'multirole' },
          TIE_Bomber_Squadron_Buildable: { arch: 'bomber' },
          TIE_Raptor_Squadron_Buildable: { arch: 'interceptor', missiles: 6 },
          Starwing_Squadron_Buildable: { arch: 'heavyBomber' },
          Tetran_Cowall_False_181st_Squadron_MP: { arch: 'heroAce', as: 'interceptor' },
          Jag_127th_Squadron_MP: { arch: 'heroAce', as: 'heavy' }
        }
      }
    }
  },
  CSA: {
    label: 'Corporate Sector Authority',
    short: 'Corporate Sector',
    callsigns: CALLSIGNS.CSA,
    officer: 'UHD',
    sources: {
      [TR]: {
        command: ['Mandator_II_Dreadnought'],
        dreadnought: [['Skirmish_Lucrehulk', 2], ['Skirmish_CSA_Tagge_Battlecruiser', 1]],
        dreadnoughts: [1, 2],
        capital: [['Skirmish_Invincible', 3], ['Skirmish_Bulwark_II', 1], ['Skirmish_Keldabe', 1]],
        cruiser: [['Skirmish_CSA_Victory_I_Star_Destroyer', 2], ['Skirmish_Bulwark_I', 1], ['Skirmish_Recusant_Light_Destroyer', 1]],
        frigate: [['Skirmish_Liberator_Cruiser', 2], ['Skirmish_CSA_Gladiator_I', 2], ['Skirmish_Neutron_Star_CSA', 1]],
        escortFrigate: ['Skirmish_CSA_Nebulon_B', 'Skirmish_Marauder'],
        carrier: ['Skirmish_DHC_Carrier'],
        corvette: ['Skirmish_Etti_Lighter', 'Skirmish_Vigil'],
        convoy: ['Skirmish_Galleon'],
        station: ['CSA_Star_Base_5'],
        roles: { raider: 'Skirmish_Etti_Lighter', line: 'Skirmish_Vigil' },
        aiFighters: ['IRDA_Squadron_Buildable', 'T_Wing_Squadron_Buildable', 'Z95_Squadron_Buildable'],
        aiBombers: ['BTLB_Y_Wing_Squadron_Buildable', 'H_Wing_Squadron_Buildable'],
        roster: [
          { key: 'IRDA_Squadron_Buildable', kind: 'multirole', name: 'IRD', role: 'Fighter', desc: 'The Authority\'s standard Espo fighter.', bp: 0 },
          { key: 'T_Wing_Squadron_Buildable', kind: 'interceptor', name: 'T-Wing', role: 'Interceptor', desc: 'Fast interceptor with a missile launcher.', bp: 0 },
          { key: 'Z95_Squadron_Buildable', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded veteran fighter with concussion missiles.', bp: 0 },
          { key: 'BTLB_Y_Wing_Squadron_Buildable', kind: 'bomber', name: 'BTL-B Y-Wing', role: 'Bomber', desc: 'Proton torpedoes and a dorsal ion turret.', bp: 0 },
          { key: 'Mankvim_Squadron_Buildable', kind: 'interceptor', name: 'Mankvim-814', role: 'Interceptor', desc: 'Shielded light interceptor built for speed.', bp: ELITE_BP_COST, elite: true },
          { key: 'H_Wing_Squadron_Buildable', kind: 'bomber', name: 'H-Wing', role: 'Heavy Bomber', desc: 'Long-range heavy bomber with a big torpedo load.', bp: ELITE_BP_COST, elite: true },
          { key: 'Sparhawk_Squadron', kind: 'hero', name: 'Sparhawk Squadron', role: 'Hero', desc: 'Espo IRD pilots of Sparhawk Squadron.', bp: HERO_BP_COST, hero: true },
          { key: 'Myrsk_Mankvim_Squadron', kind: 'hero', name: 'Myrsk\'s Mankvims', role: 'Hero', desc: 'Myrsk\'s Mankvim interceptor aces.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          IRDA_Squadron_Buildable: { arch: 'multirole' },
          T_Wing_Squadron_Buildable: { arch: 'interceptor' },
          Z95_Squadron_Buildable: { arch: 'multirole' },
          BTLB_Y_Wing_Squadron_Buildable: { arch: 'bomber' },
          Mankvim_Squadron_Buildable: { arch: 'interceptor' },
          H_Wing_Squadron_Buildable: { arch: 'heavyBomber' },
          Sparhawk_Squadron: { arch: 'heroAce', as: 'multirole' },
          Myrsk_Mankvim_Squadron: { arch: 'heroAce', as: 'interceptor' }
        },
        lengths: { CSA_Star_Base_5: 1400 }
      }
    }
  },
  EOTH: {
    label: 'Empire of the Hand',
    callsigns: CALLSIGNS.EOTH,
    officer: 'EHD',
    sources: {
      [TR]: {
        command: ['Skirmish_Intego_Destroyer'],
        noCommand: true, // (no ship of theirs dwarfs their Star Destroyers)
        capital: [['Skirmish_Phalanx_Destroyer', 2], ['Skirmish_Syndic_Destroyer', 1], ['Skirmish_EOTH_Imperial_I_Star_Destroyer', 1]],
        cruiser: [['Skirmish_Chaf_Destroyer', 3], ['Skirmish_EotH_Victory_I_Star_Destroyer', 1], ['Skirmish_Raju', 1]],
        frigate: [['Skirmish_Kynigos_Cruiser', 2], ['Skirmish_Rohkea_Frigate', 2], ['Skirmish_Shandian', 1]],
        escortFrigate: ['Skirmish_Fruoro_Picket_Ship', 'Skirmish_Syzygos_Corvette'],
        carrier: ['Skirmish_EotH_Ton_Falk_Escort_Carrier', 'Skirmish_Ormos_Carrier'],
        corvette: ['Skirmish_Kuuro_Gunship', 'Skirmish_Krini_Corvette', 'Skirmish_Muqaraea_Corvette'],
        convoy: ['Skirmish_Baomu_Tender'],
        station: ['EotH_Star_Base_5'],
        roles: { raider: 'Skirmish_Kuuro_Gunship', line: 'Skirmish_Muqaraea_Corvette' },
        aiFighters: ['Nssis_Squadron_Buildable', 'Krssis_Interceptor_Squadron_Buildable', 'Furion_Squadron_Buildable'],
        aiBombers: ['Syca_Bomber_Squadron_Buildable', 'Janah_Bomber_Squadron_Buildable'],
        roster: [
          { key: 'Nssis_Squadron_Buildable', kind: 'multirole', name: 'Nssis Clawcraft', role: 'Fighter', desc: 'TIE-derived Clawcraft: the Hand\'s mainstay fighter.', bp: 0 },
          { key: 'Krssis_Interceptor_Squadron_Buildable', kind: 'interceptor', name: 'Krssis', role: 'Interceptor', desc: 'Fast, light Chiss interceptor.', bp: 0 },
          { key: 'Furion_Squadron_Buildable', kind: 'multirole', name: 'Furion', role: 'Fighter', desc: 'Sturdy heavy fighter.', bp: 0 },
          { key: 'Syca_Bomber_Squadron_Buildable', kind: 'bomber', name: 'Syca Bomber', role: 'Bomber', desc: 'Chiss bomber with a torpedo load.', bp: 0 },
          { key: 'Scarssis_Squadron_Buildable', kind: 'interceptor', name: 'Scarssis', role: 'Interceptor', desc: 'Shielded, very fast interceptor.', bp: ELITE_BP_COST, elite: true },
          { key: 'Janah_Bomber_Squadron_Buildable', kind: 'bomber', name: 'Janah Bomber', role: 'Heavy Bomber', desc: 'Armored heavy bomber.', bp: ELITE_BP_COST, elite: true },
          { key: 'Soontir_Fel_Gray_Squadron_MP', kind: 'hero', name: 'Gray Squadron', role: 'Hero', desc: 'Soontir Fel\'s Clawcraft aces.', bp: HERO_BP_COST, hero: true },
          { key: 'Jagged_Fel_Spike_Squadron_MP', kind: 'hero', name: 'Spike Squadron', role: 'Hero', desc: 'Jagged Fel\'s Clawcraft aces.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          Nssis_Squadron_Buildable: { arch: 'multirole' },
          Krssis_Interceptor_Squadron_Buildable: { arch: 'interceptor' },
          Furion_Squadron_Buildable: { arch: 'multirole' },
          Syca_Bomber_Squadron_Buildable: { arch: 'bomber' },
          Scarssis_Squadron_Buildable: { arch: 'interceptor' },
          Janah_Bomber_Squadron_Buildable: { arch: 'heavyBomber' },
          Soontir_Fel_Gray_Squadron_MP: { arch: 'heroAce', as: 'interceptor' },
          Jagged_Fel_Spike_Squadron_MP: { arch: 'heroAce', as: 'multirole' }
        },
        lengths: { EotH_Star_Base_5: 1400 }
      }
    }
  },
  MANDALORIANS: {
    label: 'Mandalorians',
    callsigns: CALLSIGNS.MANDALORIANS,
    officer: 'UHD',
    sources: {
      [BFC]: {
        command: ['Veragitor'],
        capital: [['Kedalbe_Battleship', 2], ['Kandosii', 2], ['Krayt_Class_Destroyer', 1], ['Venator_U', 1]],
        cruiser: [['Mandalorian_Cruiser_01', 2], ['Mandalorian_Cruiser_02', 2], ['Kyramud', 1]],
        frigate: [['Jehavey_Frigate', 2], ['Sabaoth_frigate', 2], ['Acclamator_Assault_Ship_U', 1], ['Munificent_Frigate_M', 1]],
        escortFrigate: ['Crusader_Gunship', 'Interceptor4_Frigate'],
        carrier: ['Sabaoth_frigate'], // stand-in carrier for Mandalorian fleets
        corvette: ['Crusader_Gunship', 'Corellian_Corvette_Underworld', 'Imperial_Gozanti_Cruiser_U'],
        convoy: ['Underworld_Vehicle_Transport'],
        station: ['Skirmish_Underworld_Star_Base_5'],
        roles: { raider: 'Crusader_Gunship', line: 'Corellian_Corvette_Underworld' },
        aiFighters: ['Fang_Figther_Squadron', 'StarViper_Squadron', 'VWing_Squadron_U'],
        aiBombers: ['Skipray_Squadron', 'Underworld_Havoc_Bomber_Squadron'],
        roster: [
          { key: 'StarViper_Squadron', kind: 'multirole', name: 'StarViper', role: 'Fighter', desc: 'Shielded Mandalorian heavy fighter with 6 proton torpedoes.', bp: 0 },
          { key: 'Gauntlet_Squadron', kind: 'multirole', name: 'Kom\'rk Gauntlet', role: 'Fighter', desc: 'Three-ship Mandalorian assault wing with shields and 6 proton torpedoes.', bp: 0 },
          { key: 'Fang_Figther_Squadron', kind: 'interceptor', name: 'Fang Fighter', role: 'Interceptor', desc: 'Agile shielded Mandalorian interceptor with 6 concussion missiles.', bp: 0 },
          { key: 'Skipray_Squadron', kind: 'bomber', name: 'Skipray Blastboat', role: 'Bomber', desc: 'Shielded blastboat with an auto-turret and 12 proton torpedoes.', bp: 0 },
          { key: 'VWing_Squadron_U', kind: 'interceptor', name: 'V-Wing', role: 'Interceptor', desc: 'Fast shielded interceptor with heavy blasters and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'Underworld_Havoc_Bomber_Squadron', kind: 'bomber', name: 'Scurrg H-6 Bomber', role: 'Heavy Bomber', desc: 'Shielded heavy bomber carrying 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'IG-2000', kind: 'hero', name: 'IG-2000', role: 'Hero', desc: 'IG-88 shielded gunship with ion cannons and 12 concussion missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true },
          { key: 'Houndstooth', kind: 'hero', name: "Hound's Tooth", role: 'Hero', desc: 'Bossk heavy shielded freighter with 10 concussion missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          StarViper_Squadron: { arch: 'multirole', tweak: { sfHull: 78, sfShield: 44, laserDmg: 4.5 } },
          Gauntlet_Squadron: { arch: 'multirole' },
          Fang_Figther_Squadron: { arch: 'interceptor', tweak: { sfHull: 54, sfShield: 40, laserDmg: 4.3, fireCd: 0.11 } },
          Skipray_Squadron: { arch: 'bomber', tweak: { sfHull: 76, sfShield: 45 } },
          VWing_Squadron_U: { arch: 'interceptor' },
          Underworld_Havoc_Bomber_Squadron: { arch: 'heavyBomber' },
          'IG-2000': { arch: 'heroGunship' },
          Houndstooth: { arch: 'heroFreighter' }
        },
        lengths: {
          Veragitor: 4500, // *
          Veragitor_Death_Clone: 4500,
          Kedalbe_Battleship: 1200, // *
          Kedalbe_Battleship_Death_Clone: 1200,
          Kandosii: 1400,
          Kandosii_Death_Clone: 1400,
          Krayt_Class_Destroyer: 1500, // *
          Krayt_Class_Destroyer_Death_Clone: 1500,
          Venator_U: 1137,
          Mandalorian_Cruiser_01: 1000, // *
          Mandalorian_Cruiser_01_Death_Clone: 1000,
          Mandalorian_Cruiser_02: 1050, // *
          Mandalorian_Cruiser_02_Death_Clone: 1050,
          Kyramud: 750,
          Vengeance_Frigate: 700, // *
          Vengeance_Death_Clone: 700,
          Jehavey_Frigate: 700,
          Jehavey_Death_Clone: 700,
          Acclamator_Assault_Ship_U: 752,
          Munificent_Frigate_M: 825,
          Death_Clone_Munificent_Frigate: 825,
          Sabaoth_frigate: 450, // *
          Sabaoth_frigate_Death_Clone: 450,
          Interceptor4_Frigate: 400, // *
          Interceptor4_Frigate_Death_Clone: 400,
          Crusader_Gunship: 150,
          Crusader_Gunship_Death_Clone: 150,
          Corellian_Corvette_Underworld: 150,
          Imperial_Gozanti_Cruiser_U: 64,
          Gozanti_Empire_Death_Clone: 64,
          Underworld_Vehicle_Transport: 90,
          Underworld_Vehicle_Transport_Death_Clone: 90,
          Skirmish_Underworld_Star_Base_5: 1400,
          Underworld_Star_Base_5_Death_Clone: 1400
        }
      }
    }
  },
  BLACK_SUN: {
    label: 'The Black Sun',
    short: 'Black Sun',
    callsigns: CALLSIGNS.BLACK_SUN,
    officer: 'UHD',
    sources: {
      [AOTR]: {
        command: ['U_Lucrehulk_Battleship'],
        dreadnought: [['U_Magnetar_Dreadnought', 1]],
        dreadnoughts: [1, 1],
        capital: [['U_Keldabe_Battleship', 3], ['U_Providence_Cruiser', 2], ['U_Aggressor_Destroyer', 1]],
        cruiser: [['U_Recusant_Light_Destroyer', 2], ['U_Corellian_Destroyer', 2], ['U_Vengeance_Frigate', 1]],
        frigate: ['U_Corona_Armed_Frigate'],
        escortFrigate: [['U_Crusader_Gunship', 2], ['U_Corona_Armed_Frigate', 1]],
        carrier: [['U_CorSec_Carrier', 2], ['U_Captor_Carrier_Fighter', 1]],
        corvette: ['U_Crusader_Gunship', 'U_Interceptor_4_Frigate', 'U_Trireme_Corvette', 'U_Etti_Cruiser'],
        convoy: ['U_ActionIV_Freighter'],
        station: ['Underworld_Star_Base_3'],
        roles: { raider: 'U_Crusader_Gunship', line: 'U_Interceptor_4_Frigate' },
        aiFighters: ['U_Kihraxz_S', 'U_Z95_Headhunter_S', 'U_T_Wing_S'],
        aiBombers: ['U_Scurrg_S', 'U_Skipray_S'],
        roster: [
          { key: 'U_Kihraxz_S', kind: 'multirole', name: 'Kihraxz Fighter', role: 'Fighter', desc: 'Agile syndicate fighter with shields and 6 proton torpedoes.', bp: 0 },
          { key: 'U_Z95_Headhunter_S', kind: 'multirole', name: 'Z-95 Headhunter', role: 'Fighter', desc: 'Shielded multirole fighter with 6 proton torpedoes.', bp: 0 },
          { key: 'U_T_Wing_S', kind: 'interceptor', name: 'T-Wing', role: 'Interceptor', desc: 'Fast shielded dogfighter with 6 concussion missiles.', bp: 0 },
          { key: 'U_Scurrg_S', kind: 'bomber', name: 'Scurrg H-6 Bomber', role: 'Bomber', desc: 'Heavy shielded bomber with 12 proton torpedoes and an auto-turret.', bp: 0 },
          { key: 'U_StarViper_S', kind: 'interceptor', name: 'StarViper', role: 'Interceptor', desc: 'Elite MandalMotors interceptor with shields and 6 concussion missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'U_Skipray_S', kind: 'bomber', name: 'Skipray Blastboat', role: 'Heavy Bomber', desc: 'Heavily armed blastboat with 18 proton torpedoes.', bp: ELITE_BP_COST, elite: true },
          { key: 'Xizor_Star_Viper', kind: 'hero', name: 'Prince Xizor (Virago)', role: 'Hero', desc: 'Custom StarViper gunship with heavy blasters and 12 missiles.', bp: HERO_BP_COST, hero: true },
          { key: 'Slave_I', kind: 'hero', name: 'Slave I', role: 'Hero', desc: 'Boba Fett\'s Firespray gunship with twin blasters and 12 missiles.', bp: HERO_FREIGHTER_BP_COST, hero: true }
        ],
        crafts: {
          U_Kihraxz_S: { arch: 'multirole', tweak: { sfHull: 78, sfShield: 42, laserDmg: 4.6 } },
          U_Z95_Headhunter_S: { arch: 'multirole', tweak: { sfHull: 76, sfShield: 42, laserDmg: 4.5 } },
          U_T_Wing_S: { arch: 'interceptor', tweak: { sfHull: 52, sfShield: 40, laserDmg: 4.2 } },
          U_Scurrg_S: { arch: 'bomber' },
          U_StarViper_S: { arch: 'interceptor' },
          U_Skipray_S: { arch: 'heavyBomber' },
          U_Rihkxyrk_S: { arch: 'heavy' },
          Xizor_Star_Viper: { arch: 'heroAce', tweak: { maxSpeed: 280, turnRate: 2.2 } },
          Slave_I: { arch: 'heroGunship' }
        },
        lengths: {
          U_Lucrehulk_Battleship: 3170,
          Lucrehulk_Death_Clone: 3170,
          U_Magnetar_Dreadnought: 2000, // *
          Magnetar_Death_Clone: 2000,
          U_Keldabe_Battleship: 750,
          Kedalbe_Battleship_Death_Clone: 750,
          U_Aggressor_Destroyer: 1100, // *
          Aggressor_Death_Clone: 1100,
          U_Providence_Cruiser: 1088,
          Providence_Cruiser_Death_Clone: 1088,
          U_Sabaoth_Cruiser: 900, // *
          Sabaoth_Death_Clone: 900,
          U_Munificient_Light_Destroyer: 825,
          Munificient_Destroyer_Death_Clone: 825,
          U_Recusant_Light_Destroyer: 1187,
          BS_Recusant_Destroyer_Death_Clone: 1187,
          U_Vengeance_Frigate: 700, // *
          Vengeance_Death_Clone: 700,
          U_Corellian_Destroyer: 600, // *
          Corellian_Destroyer_Death_Clone: 600,
          U_CorSec_Frigate: 400, // *
          U_Corona_Armed_Frigate: 275,
          U_Mere_Cruiser: 400, // *
          U_CorSec_Carrier: 350, // *
          CorSec_Light_Frigate_Death_Clone: 350,
          U_Captor_Carrier_Fighter: 500, // *
          Captor_Death_Clone: 500,
          U_Crusader_Gunship: 150,
          U_Heavy_Corellian_Gunship: 180, // *
          U_Interceptor_4_Frigate: 350, // *
          U_Trireme_Corvette: 200, // *
          U_Etti_Cruiser: 200, // *
          U_ActionIV_Freighter: 125,
          Underworld_Star_Base_3: 1600, // *
          Underworld_Star_Base_3_Death_Clone: 1600
        }
      }
    }
  },
  // Humanity's Retaliation (Halo): the UNSC and the Covenant. Lengths are canon (Halopedia); a ship with none known
  // (* Buckler) is drawn by its model. Named aces (HR's source `aces`) fill the hero and second-craft places the mod
  // has no craft for.
  UNSC: {
    label: 'UNSC',
    callsigns: CALLSIGNS.UNSC,
    officer: 'RHD',
    sources: {
      [HR]: {
        command: [['UNSC_PUNIC', 2], ['UNSC_ETERNITY', 1, 1], ['UNSC_INFINITY', 1, 1]],
        capital: [['UNSC_AUTUMN', 2], ['UNSC_VALIANT', 1], ['UNSC_VINDICATION', 1]],
        cruiser: [['UNSC_MARATHON', 2], ['UNSC_HALCYON', 2]],
        frigate: [['UNSC_STRIDENT', 2], ['UNSC_PARIS', 2], ['UNSC_STALWART', 1]],
        escortFrigate: [['UNSC_HALBERD', 1], ['UNSC_DILIGENCE_REFIT', 1], ['UNSC_HILLSBOROUGH', 1]],
        carrier: [['UNSC_EPOCH', 2], ['UNSC_PHOENIX', 1], ['UNSC_POSEIDON', 2]],
        corvette: ['UNSC_GLADIUS', 'UNSC_SCHOLTE', 'UNSC_Buckler', 'UNSC_MAKO'],
        convoy: ['UNSC_CHARON'],
        station: ['Skirmish_Rebel_Star_Base_5'],
        roles: { raider: 'UNSC_GLADIUS', line: 'UNSC_SCHOLTE' },
        aiFighters: ['Sabre_Squadron', 'Broadsword_Squadron', 'Baselard_Squadron'],
        aiBombers: ['Shortsword_Squadron', 'Late_Longsword_Squadron'],
        roster: [
          { key: 'Sabre_Squadron', kind: 'multirole', name: 'Sabre', role: 'Fighter', desc: 'Shielded space superiority fighter with a missile pod.', bp: 0 },
          { key: 'Broadsword_Squadron', kind: 'multirole', name: 'Broadsword', role: 'Fighter', desc: 'Heavy strike fighter with twin cannons and missiles.', bp: 0 },
          { key: 'Baselard_Squadron', kind: 'interceptor', name: 'Baselard', role: 'Interceptor', desc: 'Light, fast assault fighter.', bp: 0 },
          { key: 'Shortsword_Squadron', kind: 'bomber', name: 'Shortsword', role: 'Bomber', desc: 'Long-range bomber with a heavy ordnance load.', bp: 0 },
          { key: 'Longsword_Squadron', kind: 'interceptor', name: 'C709 Longsword', role: 'Interceptor', desc: 'Big interceptor with an autocannon and missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'Late_Longsword_Squadron', kind: 'bomber', name: 'C712 Longsword', role: 'Heavy Bomber', desc: 'Anti-ship spaceplane with coilguns and missiles.', bp: ELITE_BP_COST, elite: true },
          { key: 'HR_Noble_Six_Squadron', kind: 'hero', name: 'Noble Six', role: 'Hero', desc: "Noble Six's Sabre with a wing of Sabres.", bp: HERO_BP_COST, hero: true },
          { key: 'HR_Chief_Broadsword_Squadron', kind: 'hero', name: "Master Chief's Broadsword", role: 'Hero', desc: 'John-117 in a Broadsword, with three wingmen.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          // (a little tougher than their kind: the Covenant won 5 of 5 Fleet Battles and 9 of 12 of Flash Action)
          Sabre_Squadron: { arch: 'multirole', tweak: { sfHull: 80, sfShield: 40 } },
          Broadsword_Squadron: { arch: 'multirole', tweak: { sfHull: 80, sfShield: 40 } },
          Baselard_Squadron: { arch: 'interceptor', tweak: { sfHull: 62 } },
          Shortsword_Squadron: { arch: 'bomber' },
          Longsword_Squadron: { arch: 'interceptor' },
          Late_Longsword_Squadron: { arch: 'heavyBomber' },
          HR_Noble_Six_Squadron: { arch: 'heroAce', as: 'multirole' },
          HR_Chief_Broadsword_Squadron: { arch: 'heroAce', as: 'heavy', size: 4 }
        },
        lengths: {
          UNSC_INFINITY: 5694,
          UNSC_ETERNITY: 5694,
          UNSC_PUNIC: 4000,
          UNSC_AUTUMN: 1425,
          UNSC_VALIANT: 1518,
          UNSC_VINDICATION: 1580,
          UNSC_MARATHON: 1192,
          UNSC_HALCYON: 1171,
          UNSC_STRIDENT: 575,
          UNSC_PARIS: 535,
          UNSC_STALWART: 478,
          UNSC_CHARON: 490,
          UNSC_HALBERD: 485,
          UNSC_DILIGENCE_REFIT: 550,
          UNSC_HILLSBOROUGH: 526,
          UNSC_EPOCH: 2563,
          UNSC_PHOENIX: 2500,
          UNSC_POSEIDON: 719,
          UNSC_GLADIUS: 243,
          UNSC_SCHOLTE: 258,
          UNSC_MAKO: 162
        }
      }
    }
  },
  COVENANT: {
    label: 'Covenant',
    callsigns: CALLSIGNS.COVENANT,
    officer: 'EHD',
    sources: {
      [HR]: {
        command: ['COVN_CAS'],
        dreadnought: ['COVN_ORS'],
        dreadnoughts: [1, 1],
        capital: [['COVN_CCS', 2], ['COVN_RCS', 1]],
        cruiser: ['COVN_CPV'],
        frigate: ['COVN_CAR'],
        escortFrigate: ['COVN_CRS'],
        carrier: ['COVN_DDS'],
        corvette: ['COVN_CRS', 'COVN_SDV'],
        convoy: ['COVN_CRS'],
        station: ['Skirmish_Empire_Star_Base_5'],
        roles: { raider: 'COVN_CRS', line: 'COVN_SDV' },
        aiFighters: ['Seraph_Squadron', 'HR_Morsam_Seraph_Squadron', 'Banshee_Squadron'],
        aiBombers: ['Cerastes_Squadron', 'Tarasque_Squadron'],
        roster: [
          { key: 'Seraph_Squadron', kind: 'multirole', name: 'Seraph', role: 'Fighter', desc: 'Shielded fighter with plasma cannons.', bp: 0 },
          { key: 'HR_Morsam_Seraph_Squadron', kind: 'multirole', name: 'Morsam Seraph', role: 'Fighter', desc: 'Larger, tougher Seraph pattern.', bp: 0 },
          { key: 'Banshee_Squadron', kind: 'interceptor', name: 'Banshee', role: 'Interceptor', desc: 'Small, quick strike fighter.', bp: 0 },
          { key: 'Cerastes_Squadron', kind: 'bomber', name: 'Gigas', role: 'Bomber', desc: 'World-striker fighter-bomber.', bp: 0 },
          { key: 'HR_Ultra_Banshee_Squadron', kind: 'interceptor', name: 'Ultra Banshee', role: 'Interceptor', desc: 'Banshees flown by Ultra pilots.', bp: ELITE_BP_COST, elite: true },
          { key: 'Tarasque_Squadron', kind: 'bomber', name: 'Tarasque', role: 'Heavy Bomber', desc: 'Heavy shielded strike craft.', bp: ELITE_BP_COST, elite: true },
          { key: 'HR_Zealot_Seraph_Squadron', kind: 'hero', name: 'Zealot Lance', role: 'Hero', desc: 'A Zealot and his lance of Seraphs.', bp: HERO_BP_COST, hero: true },
          { key: 'HR_SpecOps_Banshee_Squadron', kind: 'hero', name: 'Spec Ops Lance', role: 'Hero', desc: 'Spec Ops Sangheili in Banshees.', bp: HERO_BP_COST, hero: true }
        ],
        crafts: {
          // (a Seraph squadron is two craft, a UNSC fighter squadron three: each Seraph carries half as much again)
          Seraph_Squadron: { arch: 'multirole', tweak: { sfHull: 105, sfShield: 52, laserDmg: 6.2 } },
          HR_Morsam_Seraph_Squadron: { arch: 'multirole', tweak: { sfHull: 125, sfShield: 62, laserDmg: 6.2, sfEffSpeed: 4.6 } },
          Banshee_Squadron: { arch: 'interceptor' },
          // (two to a squadron against the Shortsword's three, as the Seraph)
          Cerastes_Squadron: { arch: 'bomber', tweak: { sfHull: 105, sfShield: 60 } },
          HR_Ultra_Banshee_Squadron: { arch: 'interceptor' },
          Tarasque_Squadron: { arch: 'heavyBomber' },
          HR_Zealot_Seraph_Squadron: { arch: 'heroAce', as: 'multirole', size: 4 },
          HR_SpecOps_Banshee_Squadron: { arch: 'heroAce', as: 'interceptor', size: 4 }
        },
        lengths: {
          COVN_CAS: 5346,
          COVN_ORS: 3000,
          COVN_DDS: 3000,
          COVN_RCS: 2000,
          COVN_CCS: 1782,
          COVN_CPV: 1664,
          COVN_CAR: 1000,
          COVN_SDV: 956,
          COVN_CRS: 300
        }
      }
    }
  }
};

// The sources: the base game, and each supported mod by Workshop id. `factions` maps the engine's faction names to
// rows (a mod can reuse the base game's names for other factions: Fall of the Republic's "Rebel" is the CIS);
// `marker` is a type only that mod has: the mod is in play where the game data has it.
export const SF_SOURCES = {
  base: {
    label: 'Star Wars: Empire at War',
    // gunLooks: a craft whose lasers the game has in the other side's colour, and the shot they are drawn as (drawnAs): the
    // Rebels' B-wing and V-wing fire the Empire's green. What the shot does is unchanged.
    gunLooks: {
      'B-WING': ['Proj_Ship_Small_Laser_Cannon_Green', 'Proj_Ship_Small_Laser_Cannon_Red'],
      'V-WING_FIGHTER_R': ['Proj_Ship_Small_Laser_Cannon_Green', 'Proj_Ship_Small_Laser_Cannon_Red']
    },
    factions: { REBEL: 'REBELLION', EMPIRE: 'EMPIRE', UNDERWORLD: 'ZANN' }
  },
  // speedScale: a mod's ships fly at its RTS speeds times this, to the base game's pace (Fall of the Republic's ships are
  // about 2.2 times as fast as the base game's of their class)
  [FOTR]: { label: 'Fall of the Republic', marker: 'Hyena_Squadron_Buildable', speedScale: 0.45, modelMetres: 2, factions: { REBEL: 'CIS', EMPIRE: 'REPUBLIC', HUTT_CARTELS: 'HUTTS' } },
  // modelMetres: a ship the row gives no length, and a starfighter, is as long, in metres, as its model times its
  // Scale_Factor times this (both mods build to scale, starfighters too: Thrawn's Revenge's ISD comes to 1,572 m and its
  // X-wing to 13.2 m, Fall of the Republic's ARC-170 to 12.6 m). lengths: the ships it does not build to scale, for
  // every faction that flies them. Thrawn's Revenge makes its largest about two thirds of their size (* ones have no
  // length we know of, and are made as much larger as the others). Its Hapes Consortium is not offered: one fighter
  // and one bomber.
  [TR]: {
    label: "Thrawn's Revenge",
    marker: 'Nssis_Squadron_Buildable',
    speedScale: 0.4,
    modelMetres: 2,
    lengths: {
      Executor_Star_Dreadnought: 19000,
      Reaper: 19000,
      Vengeance_Star_Dreadnought: 19000, // *
      Viscount_Star_Defender: 17000,
      Sovereign_Star_Dreadnought: 15000,
      Assertor_Star_Dreadnought: 15000,
      Mandator_III_Dreadnought: 12000, // *
      Mandator_II_Dreadnought: 8000,
      Bellator_Star_Dreadnought: 7200,
      Praetor_II_Battlecruiser: 4800,
      Skirmish_Praetor_II_Battlecruiser: 4800
    },
    factions: {
      REBEL: 'NEWREPUBLIC',
      EMPIRE: 'EMPIRE',
      HUTT_CARTELS: 'HUTTS',
      ERIADU_AUTHORITY: 'ERIADU',
      GREATER_MALDROOD: 'MALDROOD',
      PENTASTAR: 'PENTASTAR',
      ZSINJ_EMPIRE: 'ZSINJ',
      CORPORATE_SECTOR: 'CSA',
      EMPIREOFTHEHAND: 'EOTH'
    }
  },
  [EAWR]: {
    label: 'Empire at War Remake 4.0',
    marker: 'Arc-175_Squadron',
    speedScale: 0.55,
    modelMetres: 2.2,
    factions: { REBEL: 'REBELLION', EMPIRE: 'EMPIRE', UNDERWORLD: 'ZANN' }
  },
  // kin: the source this one is a relative of (a submod of it, or another version of the mod). Whatever this one does not
  // set itself is its kin's: its rows, each field of a row, and every table read with sfOwn.
  [CWH]: {
    kin: EAWR,
    label: 'Remake 4.0 with Clone Wars Holdout Factions',
    marker: 'LOSS_Fighter_Squadron_CIS_MP',
    speedScale: 0.55,
    modelMetres: 2.2,
    factions: { REBEL: 'REBELLION', EMPIRE: 'EMPIRE', UNDERWORLD: 'ZANN', REPUBLIC: 'REPUBLIC', CIS: 'CIS' }
  },
  [EAWR35]: {
    kin: EAWR,
    label: 'Remake 3.5',
    marker: 'Interceptor_4_Base',
    speedScale: 0.55,
    modelMetres: 2.2,
    factions: { REBEL: 'REBELLION', EMPIRE: 'EMPIRE', UNDERWORLD: 'ZANN' }
  },
  [EAWR50]: {
    kin: EAWR,
    label: 'Remake 5.0',
    // soon: not on the supported list yet (README.md): the menus say so before they open (sfSoon)
    soon: true,
    marker: 'A-Wing_Squadron_RA',
    speedScale: 0.55,
    modelMetres: 2.2,
    factions: { REBEL: 'REBELLION', EMPIRE: 'EMPIRE', UNDERWORLD: 'ZANN' },
    // (the mod lists Vader's TIE Advanced last in his squadron: the pilot flies the first craft)
    aces: { R5_Black_Squadron: { from: 'Black_Squadron', lead: 'TIE_Advanced' } }
  },
  [BFC]: {
    label: 'Battlefront Commander GCW',
    marker: 'Fang_Figther_Squadron',
    speedScale: 0.85,
    modelMetres: 2,
    factions: { REBEL: 'REBELLION', EMPIRE: 'EMPIRE', UNDERWORLD: 'MANDALORIANS' }
  },
  [AOTR]: {
    label: 'Awakening of the Rebellion',
    marker: 'U_Magnetar_Dreadnought',
    speedScale: 0.75,
    modelMetres: 2,
    factions: { REBEL: 'REBELLION', EMPIRE: 'EMPIRE', UNDERWORLD: 'BLACK_SUN' }
  },
  // aces: named aces, each a copy of one of the mod's own squadrons (`from`) with craft of its own, so the faction table
  // can give it a Hangar place and a profile apart from the squadron it is copied from (ensureAces)
  [HR]: {
    label: "Humanity's Retaliation",
    marker: 'UNSC_INFINITY',
    // (its ships' heavy guns may not fire at craft in the mod: sfshipguns.js lets them in the Starfighter modes)
    gunsAtCraft: true,
    // craftHitMax: the most one hit from a ship takes from a craft (sfshipguns.js shipHitLimit): its MAC shells and
    // missiles are made to break ships, and the lightest craft here has 54 points of hull and shields together
    craftHitMax: { gun: 24, ordnance: 40 },
    // icons: an Icon_Name the mod has no picture for, and the mod's own picture of the same craft
    icons: { 'I_BUTTON_UNSC_BROADSWORD.TGA': 'I_BUTTON_UNSC_BROAD.TGA' },
    // weaponClasses: how heavy a fleet ship's shot is drawn (sfshipscale.js), first match by projectile name. The mod's
    // shots are particle effects with glows of their own, far larger than a laser bolt's: its plasma would otherwise
    // be drawn as heaviest of all and fill the view.
    weaponClasses: [
      [/PLASMA_BEAM_CORVETTE/i, 0.1],
      [/PLASMA_BEAM/i, 0.12],
      [/PLASMA_LANCE/i, 0.2],
      [/HEAVY_PLASMA/i, 0.6],
      [/PLASMA|PULSE_LASER/i, 0.5],
      [/SUPER.*MAC|PUNIC_MAC|SOF_MAC/i, 0.8],
      [/HEAVY_MAC/i, 0.6],
      [/MAC_SHELL_.*LIGHT|MAC_SHELL_GLADIUS/i, 0.4],
      [/MAC_SHELL/i, 0.5]
    ],
    // backdropSpread: its ships are about twice the base game's length, so its battle beyond lies twice as far off
    // (sfbackdrop.js spreadBackdrop): seen from the map it looks as the base game's does, not a wall of flat pictures
    backdropSpread: 2,
    // backdropNear: its ships near enough are drawn as models, at least this many of them, though its detailed models
    // pass the triangles the battle beyond is given for them (sfbackdropart.js near): user 2026-12-10, 8
    backdropNear: 8,
    // gunTints: the background battle's fire for each side (the Covenant is the Empire's side): its colour, and what it
    // fires (sfbackdrop.js fireStyled: 1 the UNSC's autocannons, MACs and missiles, 2 the Covenant's plasma)
    gunTints: { other: [1, 0.55, 0.18, 1], empire: [0.5, 0.35, 1, 2] },
    // gunSounds: a gun's sound where the mod gives it none it has (its craft name the base game's Unit_Y_Wing_Fire,
    // and the Sabre its attack call): sfvoice.js sfGunSound, first match by projectile name
    gunSounds: [
      [/COVIE_FIGHTER_PLASMA|BANSHEE/i, 'Unit_Ion_Fire'],
      // (ships' guns the mod leaves silent, each heard as its nearest kin)
      [/STREAK_MISSILE/i, 'Unit_UNSC_MISSILE'],
      // (its craft's own missiles and the Shortsword's cluster bombs)
      [/MK208_CLUSTER|MEDUSA|ASGM10/i, 'Unit_UNSC_MISSILE_FIGHTER'],
      [/BULLET_BREAK/i, 'Unit_UNSC_BULLET_ONAGER'],
      [/PLASMA_LANCE/i, 'Unit_COVN_PBEAM'],
      [/^PROJ_UNSC_(ASWAC|M2056|110MM|120MM)/i, 'Unit_UNSC_Machinegun_Fighter']
    ],
    // skies: the mod's own nebulae, one to a map (sfscenery.js sfSky): most of its maps have plain dark stars.
    // Each with how bright it is drawn, of its own light: at full, the shots and the far ships are lost against them.
    skies: [
      ['Teal_Neubula_01', 0.5],
      ['Blue_Neubula_01', 0.6],
      ['Purple_Neubula_01', 0.3],
      ['Orange_Neubula_01', 0.3]
    ],
    // slipspace: its ships come and go through a portal (sfslip.js), not in a streak of light. Each side's: its rim's
    // color, how wide the rim is (a share of the portal), the color inside, and how bright the folds of light in it are.
    // From the games: the UNSC's a dark swirl in a thin blue rim, the Covenant's a pale one with a broad violet rim.
    slipspace: {
      REBEL: { rim: [0.3, 0.78, 1], width: 0.1, deep: [0.02, 0.075, 0.2], folds: 0.55 },
      EMPIRE: { rim: [0.62, 0.5, 1], width: 0.2, deep: [0.1, 0.13, 0.42], folds: 1.15 }
    },
    // effectScale: lights drawn smaller than the mod has them (sfcraftlook.js). Its craft's running lights and engine
    // glows are as large as the craft, for a camera far above: at a pilot's distance they flood the view.
    effectScale: [
      [/NAVLIGHT/i, 0.05],
      [/COVIE_SERENGINE|BANSHEE_ENGINE/i, 0.4],
      [/UNSC_FIGHTERENGINES/i, 0.6]
    ],
    // craftLooks: a craft's hull tone and engine color, by model file (sfcraftlook.js). The Sabre's pale plates are lit
    // to plain white by these maps: Reach's is dark gunmetal.
    craftLooks: [
      [/UNSC_SABRE/i, { tone: 0.16, fill: 0.3, glow: 0, engine: [1, 0.6, 0.28] }],
      [/UNSC_(SHORTSWORD|LONGSWORD)/i, { tone: 0.55, glow: 0.3, engine: [1, 0.6, 0.28] }],
      [/^UNSC/i, { engine: [1, 0.6, 0.28] }],
      [/^COVN/i, { engine: [0.5, 0.42, 1] }]
    ],
    // shotStyles: how each shot looks (sfshotstyles.js), first match by projectile name. The mod's own are particle
    // effects that fall behind a shot as fast as these modes fly it. The UNSC fires tracers, white-gold MAC shells that
    // light their whole path, and missiles on long pale trails; the Covenant fires violet plasma.
    shotStyles: [
      // The bullets: a white-hot thread in orange. The battle counts one shot for a burst of a fast gun, so those show
      // several rounds to a shot (only seen). First the craft's own guns.
      [/^PROJ_UNSC_M2056/i, { color: [1, 0.52, 0.14], tracer: { wide: 0.8, long: 26, rounds: 2, apart: 62, stray: 1.2 }, muzzle: { size: 7, secs: 0.05, color: [1, 0.6, 0.2] } }],
      [/^PROJ_UNSC_ASWAC/i, { color: [1, 0.55, 0.16], tracer: { wide: 0.9, long: 20, rounds: 2, apart: 38, stray: 1.4 }, muzzle: { size: 8, secs: 0.05, color: [1, 0.6, 0.2] } }],
      [/^PROJ_UNSC_(110MM|120MM)/i, { color: [1, 0.6, 0.2], tracer: { wide: 1.3, long: 34 }, muzzle: { size: 12, secs: 0.07, color: [1, 0.6, 0.2] } }],
      [/COVIE_FIGHTER_PLASMA/i, { color: [0.45, 0.3, 1], len: 46, width: 2.6, glow: 5 }],
      [/FUEL_?ROD/i, { color: [0.3, 1, 0.35], len: 0, width: 0, glow: 26, core: 9, trail: { secs: 0.7, width: 2.2, color: [0.2, 0.9, 0.3] } }],
      [/PLASMA_LANCE/i, { color: [0.75, 0.5, 1], len: 460, width: 26, glow: 46, core: 20, muzzle: { size: 110, secs: 0.12, color: [0.6, 0.35, 1] } }],
      [/PLASMA_BEAM/i, { color: [0.6, 0.3, 1], len: 330, width: 14, glow: 0, muzzle: { size: 50, secs: 0.08, color: [0.55, 0.3, 1] } }],
      [/PULSE_LASER/i, { color: [0.85, 0.3, 0.95], len: 220, width: 8, glow: 20 }],
      [/CLUSTER_TORPEDO|COV_TORPEDO/i, { color: [0.8, 0.3, 1], len: 60, width: 10, glow: 62, core: 26, trail: { secs: 1.3, width: 10, color: [0.6, 0.25, 1], wave: 18 }, muzzle: { size: 90, secs: 0.25, color: [0.6, 0.3, 1] } }],
      [/SDV_BOMBARDMENT|HEAVY_PLASMA/i, { color: [0.5, 0.35, 1], len: 90, width: 17, glow: 46, core: 18, muzzle: { size: 60, secs: 0.15, color: [0.5, 0.35, 1] } }],
      [/PLASMA/i, { color: [0.45, 0.4, 1], len: 74, width: 13, glow: 34, core: 13, muzzle: { size: 40, secs: 0.12, color: [0.5, 0.35, 1] } }],
      [/MAC_SHELL/i, { color: [1, 0.78, 0.4], len: 1100, width: 30, glow: 110, core: 40, wake: 0.5, muzzle: { size: 260, secs: 0.4, color: [1, 0.66, 0.26] } }],
      [/SHIVA|BIDENT/i, { color: [1, 0.8, 0.55], len: 0, width: 0, glow: 46, core: 18, trail: { secs: 2.6, width: 12, color: [0.72, 0.68, 0.85] } }],
      [/ARCHER_MISSILE|MEDUSA|ASGM/i, { color: [1, 0.75, 0.45], len: 0, width: 0, glow: 18, core: 7, trail: { secs: 1.3, width: 2.4, color: [0.7, 0.66, 0.85] } }],
      [/ARCHER|HOWLER|ARES|STREAK/i, { color: [1, 0.75, 0.45], len: 0, width: 0, glow: 26, core: 10, trail: { secs: 2.2, width: 7.5, color: [0.72, 0.66, 0.82] }, muzzle: { size: 50, secs: 0.2, color: [1, 0.7, 0.4] } }],
      // (ships' guns: coilguns' slugs, naval guns' heavy single rounds, then the autocannons' and point defence's streams)
      [/ONAGER|CASTOR|COIL|BULLET_BREAK/i, { color: [1, 0.74, 0.4], tracer: { wide: 7, long: 520 }, muzzle: { size: 50, secs: 0.1, color: [1, 0.72, 0.35] } }],
      [/SPITFIRE|SENTRY/i, { color: [1, 0.6, 0.22], tracer: { wide: 7, long: 240 }, muzzle: { size: 60, secs: 0.12, color: [1, 0.62, 0.24] } }],
      [/BULLET_DECK|M910/i, { color: [1, 0.55, 0.17], tracer: { wide: 3.8, long: 74, rounds: 5, apart: 150, stray: 5 }, muzzle: { size: 30, secs: 0.05, color: [1, 0.6, 0.2] } }],
      [/GUARDHOUSE/i, { color: [1, 0.58, 0.2], tracer: { wide: 4.2, long: 78, rounds: 3, apart: 160, stray: 5 }, muzzle: { size: 32, secs: 0.05, color: [1, 0.6, 0.2] } }],
      [/^PROJ_UNSC_/i, { color: [1, 0.5, 0.14], tracer: { wide: 3.2, long: 36, rounds: 3, apart: 78, stray: 4 }, muzzle: { size: 22, secs: 0.05, color: [1, 0.6, 0.2] } }],
      // (what these modes give a craft that has no missile of its own: each side's as its own are)
      [
        /PROTON_TORPEDO_LIGHT|CONCUSSION_MISSILE/i,
        {
          color: [1, 0.75, 0.45], len: 0, width: 0, glow: 18, core: 7, trail: { secs: 1.3, width: 2.4, color: [0.7, 0.66, 0.85] },
          EMPIRE: { color: [0.8, 0.3, 1], len: 0, width: 0, glow: 28, core: 10, trail: { secs: 0.9, width: 2.6, color: [0.6, 0.25, 1], wave: 4 } }
        }
      ]
    ],
    // hitFlashes: the light where such a shot lands, by the mod's own hit effect, which plays with it
    hitFlashes: [
      [/EXPLOSION_MAC/i, { size: 300, secs: 0.6, color: [1, 0.7, 0.3] }],
      [/NUKE|EM_EXPLODE/i, { size: 700, secs: 0.9, color: [0.8, 0.85, 1] }],
      [/COVIE_TORPEDO/i, { size: 190, secs: 0.55, color: [0.7, 0.35, 1] }],
      [/COVIE_PLASMA/i, { size: 80, secs: 0.3, color: [0.5, 0.35, 1] }],
      [/DAMAGE_SPACE_COVIE/i, { size: 60, secs: 0.16, color: [0.65, 0.4, 1] }],
      [/EXPLOSION_MISSILE|EXPLOSION_LAND/i, { size: 80, secs: 0.3, color: [1, 0.62, 0.25] }],
      [/UNSC_BULLET|SMALL_DAMAGE/i, { size: 12, secs: 0.16, color: [1, 0.62, 0.26], sparks: 24 }]
    ],
    speedScale: 0.4,
    modelMetres: 2,
    factions: { REBEL: 'UNSC', EMPIRE: 'COVENANT' },
    aces: {
      HR_Noble_Six_Squadron: { from: 'B312_Squadron' }, // (its wingmen are the free Sabre)
      HR_Chief_Broadsword_Squadron: { from: 'Broadsword_Squadron', count: 4 },
      HR_Morsam_Seraph_Squadron: { from: 'Seraph_Squadron' },
      HR_Ultra_Banshee_Squadron: { from: 'Banshee_Squadron' },
      HR_Zealot_Seraph_Squadron: { from: 'Seraph_Squadron', count: 4 },
      HR_SpecOps_Banshee_Squadron: { from: 'Banshee_Squadron', count: 4 }
    }
  }
};

// The source in play: a supported mod that is loaded, else the base game. A mod on the list is only in play if its
// types are in the game data: the list can name one whose files the page does not read (a game folder chosen in the
// browser takes the place of the server's files, its mods with them).
export function sfSource() {
  return ensureAces(findSource());
}
// A source and the ones it falls back on, nearest first (`kin`).
const chains = new Map();
export function sfKin(source = sfSource()) {
  let chain = chains.get(source);
  if (!chain) {
    chain = [];
    for (let s = source; s && !chain.includes(s); s = SF_SOURCES[s]?.kin) chain.push(s);
    chains.set(source, chain);
  }
  return chain;
}
// What a table keyed by source holds for this one: its own entry, or its nearest kin's.
export function sfOwn(table, source = sfSource()) {
  for (const s of sfKin(source)) if (table?.[s] !== undefined) return table[s];
}
// Whether the source is Empire at War Remake, in any version or with a submod of its own.
export const sfIsRemake = () => sfKin().includes(EAWR);
const KIN = Object.keys(SF_SOURCES).filter(k => SF_SOURCES[k].kin);

// (its kin have its marker too: a relative whose own marker is there is the one in play, whatever the load order and
// whether or not the list knows its id)
function findSource() {
  const found = findListed();
  return KIN.find(k => k !== found && sfKin(k).includes(found) && db.type?.(SF_SOURCES[k].marker)) || found;
}
// The mod in play's name while it is set up but not supported yet, or null.
export function sfSoon() {
  const s = SF_SOURCES[sfSource()];
  return s?.soon ? s.label : null;
}
function findListed() {
  const mods = contentNow()?.mods || [];
  for (let i = mods.length - 1; i >= 0; i--) {
    const id = mods[i].workshop;
    if (id && SF_SOURCES[id] && db.type?.(SF_SOURCES[id].marker)) return id;
  }
  for (const [key, s] of Object.entries(SF_SOURCES)) if (key !== 'base' && s.marker && db.type?.(s.marker)) return key;
  return 'base';
}

// A source's named aces, made once its mod is in play (on every page and battle thread alike, so a joined page knows
// them too): the squadron, deriving from the one it copies, and each of its craft, so marks and profiles set on the
// ace (markCraft) never reach the squadron it was copied from. Returns the source.
const ACE_JOIN = '__';
function ensureAces(source) {
  const aces = SF_SOURCES[source]?.aces;
  if (!aces || !db.derive) return source;
  for (const [name, { from, count, lead }] of Object.entries(aces)) {
    if (db.type(name)) continue;
    const base = db.type(from);
    if (!base) continue;
    // (`count`: the ace flies with more craft than its squadron has, its last craft repeated)
    const units = base.list('Squadron_Units').slice();
    while (count && units.length && units.length < count) units.push(units[units.length - 1]);
    // (`lead`: this one of the squadron's craft flies first, and the craft are the squadron's own)
    if (lead) {
      db.derive(name, base, { Squadron_Units: [lead, ...units.filter(u => u !== lead)].join(', ') });
      continue;
    }
    const craft = new Map();
    for (const u of new Set(units)) {
      const t = db.type(u);
      if (t) craft.set(u, db.derive(name + ACE_JOIN + u, t).name);
    }
    db.derive(name, base, { Squadron_Units: units.map(u => craft.get(u) || u).join(', ') });
  }
  return source;
}

// Submods: the mods turned on with the supported mod the Starfighter modes play by (sfSource), by name. They may change
// its balance, its ships' behaviour and add factions; the Starfighter modes keep the supported mod's set-up: only factions
// with a row of its own are offered (sfFactionOffer), craft fly on one stat curve (sfstats.js), and capital ships are
// as the mods have them. None when no supported mod is on (an unknown mod plays by the base game's rows).
export function sfSubmods() {
  const parent = sfSource();
  if (parent === 'base') return [];
  const mods = contentNow()?.mods || [];
  // (a supported mod found by its units alone, from a folder of its own, cannot be told from its submods: none named)
  // (and a supported submod's own parent is part of the set-up, not a submod)
  const known = sfKin(parent);
  if (!mods.some(m => String(m.workshop || '') === parent)) return [];
  return mods.filter(m => !known.includes(String(m.workshop || ''))).map(m => m.name || 'a mod');
}

// The row of an engine faction name in a source: by the source's own map, then as the base game names them.
export function sfIdentity(factionName, source = sfSource()) {
  const k = String(factionName || '').toUpperCase();
  const map = SF_SOURCES[source]?.factions || {};
  if (map[k]) return map[k];
  for (const [name, id] of Object.entries(map)) if (k.includes(name)) return id;
  if (k.includes('EMPIRE')) return 'EMPIRE';
  if (k.includes('UNDERWORLD') || k.includes('CONSORTIUM') || k.includes('ZANN') || k.includes('PIRATE')) return 'ZANN';
  return 'REBELLION';
}

const entryName = e => (Array.isArray(e) ? e[0] : e);
const entryWeight = e => (Array.isArray(e) ? e[1] : 1);
const entryCap = e => (Array.isArray(e) && e[2] > 0 ? e[2] : Infinity);
const exists = n => !!db.type?.(n);

// A side's fleet, as the modes read it: each slot's list (`ships`, with weights, only types the game has), the older
// role fields the modes use (`flagship`, `lightFrigate`, `heavyFrigate`, `escort`, `raider`, `convoy`, `cruiser`,
// `command`, `station`: each slot's first ship, or the row's `roles`), and its fighters.
const FLEET_KEYS = { flagship: 'capital', heavyFrigate: 'cruiser', lightFrigate: 'frigate', escort: 'escortFrigate', convoy: 'convoy', station: 'station', command: 'command' };
function fleetOf(row, identity, source) {
  const ships = {};
  for (const slot of SF_SLOTS) {
    const all = row[slot] || [];
    const have = all.filter(e => exists(entryName(e)));
    // nothing of it in the game: keep the list as written (the offer check reports it; the modes skip what is missing)
    ships[slot] = have.length ? have : all;
  }
  // (Fleet Battle's dreadnoughts and heavy lanes, where the row lists ships for them)
  for (const slot of SF_EXTRA_SLOTS) {
    const have = (row[slot] || []).filter(e => exists(entryName(e)));
    if (have.length) ships[slot] = have;
  }
  const first = slot => entryName(ships[slot][0]) || null;
  const fleet = { identity, source, ships, dreadnoughts: ships.dreadnought ? row.dreadnoughts || [1, 1] : [0, 0], evenCraft: row.evenCraft || 0 };
  for (const [k, slot] of Object.entries(FLEET_KEYS)) fleet[k] = first(slot);
  if (row.noCommand) fleet.command = null;
  // (what the side is called: a mod's own name for it, where the row gives one)
  fleet.label = row.label || SF_FACTIONS[identity]?.label;
  fleet.short = row.short || (row.label ? '' : SF_FACTIONS[identity]?.short) || '';
  // (Fleet Battle's iconic courses: the side's best-known capital ship)
  fleet.iconic = fleet.flagship;
  // (how often a ship comes in the battle all round, where the row says: sfbackdropart.js backdropKinds)
  if (row.backdropFame) fleet.backdropFame = row.backdropFame;
  fleet.raider = row.roles?.raider || first('corvette');
  fleet.cruiser = row.roles?.line || entryName(ships.corvette[ships.corvette.length - 1]) || null;
  fleet.corvettes = { roam: row.roles?.roam || [], hold: row.roles?.hold || [] };
  fleet.aiFighters = row.aiFighters || [];
  // (a strike flies the free bombers: a bomber the Hangar sells for Battle Points comes only when a pilot buys it)
  const free = (row.aiBombers || []).filter(k => !((row.roster || []).find(r => r.key === k)?.bp > 0));
  fleet.aiBombers = free.length ? free : row.aiBombers || [];
  fleet.roster = row.roster || [];
  markCraft(row, SF_SOURCES[source]);
  markShips(row, SF_SOURCES[source]);
  return fleet;
}

// Each craft the row flies learns what it is: its Hangar kind (multirole, interceptor, bomber, hero; isBomberType reads
// it), its source's model rule (sfshipscale.js), and, where the row's `crafts` names one, its archetype
// (sfdefs.js: its profile and squadron size). A squadron's craft learn it too, so a squadron and the fighters
// in it agree.
function markCraft(row, src = {}) {
  if (!db.type) return;
  const kinds = new Map((row.roster || []).map(r => [r.key, r.kind]));
  for (const k of row.aiBombers || []) if (!kinds.has(k)) kinds.set(k, 'bomber');
  for (const k of row.aiFighters || []) if (!kinds.has(k)) kinds.set(k, 'multirole');
  for (const [key, kind] of kinds) {
    const t = db.type(key);
    if (!t) continue;
    let craft = row.crafts?.[key];
    const members = [...new Set(t.list?.('Squadron_Units') || [])].map(n => db.type(n)).filter(Boolean);
    // (an interceptor its mod gives shields keeps them; an Elite one gets its edge: setCraftArchetype)
    if (craft?.arch === 'interceptor') {
      const shielded = [t, ...members].some(u => (u.num?.('Shield_Points', 0) || 0) > 0),
        elite = !!(row.roster || []).find(r => r.key === key)?.elite;
      craft = { ...craft, arch: shielded ? 'shieldedInterceptor' : 'interceptor', elite };
    }
    for (const u of [t, ...members]) {
      if (kind && !u._sfKind) u._sfKind = kind;
      if (src.modelMetres) u._sfModelMetres = src.modelMetres;
      if (craft?.arch) setCraftArchetype(u, craft.arch, craft);
    }
  }
  heroFloor(row);
}

// Every Hero stays ahead of the other craft of its side: its leader's guns do at least HERO_FLOOR.guns times the damage a
// second of the side's best-armed other craft, and its hull and shields come to at least HERO_FLOOR.pools times the
// toughest's (a mod's own balance can make a free craft hit harder than the ace profile does).
const HERO_FLOOR = { guns: 1.3, pools: 4 };
const gunDps = p => (p.laserDmg || 0) / (p.fireCd || 0.145);
function heroFloor(row) {
  const lead = t => db.type(t.list?.('Squadron_Units')?.[0] || '') || t,
    roster = (row.roster || []).map(r => ({ kind: r.kind, t: db.type(r.key) })).filter(r => r.t),
    others = roster.filter(r => r.kind !== 'hero').map(r => starfighterProfileForType(lead(r.t)));
  if (!others.length) return;
  const guns = Math.max(...others.map(gunDps)) * HERO_FLOOR.guns,
    pools = Math.max(...others.map(p => (p.sfHull || 0) + (p.sfShield || 0))) * HERO_FLOOR.pools;
  for (const r of roster) {
    if (r.kind !== 'hero') continue;
    const t = lead(r.t),
      p = starfighterProfileForType(t),
      pool = (p.sfHull || 0) + (p.sfShield || 0),
      weak = gunDps(p) < guns,
      thin = pool > 0 && pool < pools;
    if (!weak && !thin) continue;
    t._sbfProfile = {
      ...p,
      ...(weak ? { laserDmg: +(guns * (p.fireCd || 0.145)).toFixed(2) } : {}),
      ...(thin ? { sfHull: Math.round(((p.sfHull || 0) * pools) / pool), sfShield: Math.round(((p.sfShield || 0) * pools) / pool) } : {})
    };
  }
}

// Each ship the row gives a length learns it (sfshipscale.js draws it at that length), else its source's model rule; and
// each ship in its slots its source's speed scale (sffleet.js flies it at that share of its RTS speed).
function markShips(row, src = {}) {
  if (!db.type) return;
  for (const [name, metres] of Object.entries({ ...src.lengths, ...row.lengths })) {
    const t = db.type(name);
    if (t) t._sfLengthM = metres;
  }
  for (const slot of [...SF_SLOTS, ...SF_EXTRA_SLOTS])
    for (const e of row[slot] || []) {
      const t = db.type(entryName(e));
      if (!t) continue;
      if (src.speedScale && src.speedScale !== 1) t._sfSpeedScale = src.speedScale;
      if (src.modelMetres && !t._sfLengthM) t._sfModelMetres = src.modelMetres;
    }
  if (src.shotStyles)
    for (const t of db.types.values())
      if (t.tag === 'Projectile' && !t._sfStyle) {
        const hit = src.shotStyles.find(([re]) => re.test(t.name));
        if (hit) t._sfStyle = hit[1];
      }
  if (src.weaponClasses)
    for (const t of db.types.values())
      if (t.tag === 'Projectile' && t._sfClass === undefined) {
        const hit = src.weaponClasses.find(([re]) => re.test(t.name));
        if (hit) t._sfClass = hit[1];
      }
}

// The fleet table as the base game has it (the tests read every ship it names).
export const FACTION_FLEETS = {
  REBEL: fleetOf(SF_FACTIONS.REBELLION.sources.base, 'REBELLION', 'base'),
  EMPIRE: fleetOf(SF_FACTIONS.EMPIRE.sources.base, 'EMPIRE', 'base'),
  UNDERWORLD: fleetOf(SF_FACTIONS.ZANN.sources.base, 'ZANN', 'base')
};

// A faction's row for a source: its own over its kin's, field by field (`crafts` and `lengths` entry by entry, and
// `rosterSwaps` changes the fields given of a Hangar entry, by its kin's key).
export function kinRow(own, source) {
  let row = null;
  for (const s of sfKin(source).slice().reverse()) {
    const r = own.sources[s];
    if (!r) continue;
    if (!row) row = r;
    else {
      const roster = r.roster || row.roster.map(e => (r.rosterSwaps?.[e.key] ? { ...e, ...r.rosterSwaps[e.key] } : e));
      row = { ...row, ...r, roster, crafts: { ...row.crafts, ...r.crafts }, lengths: { ...row.lengths, ...r.lengths } };
    }
  }
  return row;
}

// A faction's row for a source, and the source it is from.
function rowOf(identity, source) {
  const own = SF_FACTIONS[identity] || SF_FACTIONS.REBELLION;
  // a faction the source has no ships for (Thrawn's Revenge's Hapes, a mod's row without its mod): the base game's
  // Rebels stand in so nothing breaks, and the offer check turns it away
  const row = kinRow(own, source);
  if (row) return { row, from: source, unsupported: false };
  return { row: (own.sources.base ? own : SF_FACTIONS.REBELLION).sources.base, from: 'base', unsupported: true };
}

const fleets = new Map();
export function fleetForFaction(name) {
  const source = sfSource(),
    identity = sfIdentity(name, source);
  const key = source + '|' + identity;
  if (!fleets.has(key)) {
    const { row, from, unsupported } = rowOf(identity, source);
    const fleet = fleetOf(row, identity, from);
    if (unsupported) fleet.unsupported = true;
    fleets.set(key, fleet);
  }
  return fleets.get(key);
}

export function rosterForFaction(name) {
  return fleetForFaction(name).roster.filter(r => exists(r.key));
}

export function officerForFaction(name) {
  return (SF_FACTIONS[sfIdentity(name)] || SF_FACTIONS.REBELLION).officer;
}

export function callsignsForFaction(name) {
  return (SF_FACTIONS[sfIdentity(name)] || SF_FACTIONS.REBELLION).callsigns;
}

// The i'th AI pilot's callsign from a side's list, never repeated: past the list's end, more of the same flights
// ('Red Twelve') or, for designations ('DFS-311'), more numbers.
const MORE = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export function callsignAt(list, i) {
  if (i < list.length) return list[i];
  const used = new Set(list),
    flights = [...new Set(list.map(n => n.split(' ')).filter(w => w.length === 2 && MORE.includes(w[1])).map(w => w[0]))],
    more = [];
  for (const num of MORE) for (const f of flights) if (!used.has(`${f} ${num}`)) more.push(`${f} ${num}`);
  const k = i - list.length;
  if (k < more.length) return more[k];
  const pre = /^([A-Z]+-)\d+$/.exec(list[0] || '')?.[1] || 'Pilot ';
  return `${pre}${1800 + k}`;
}

// One ship for `slot` of a fleet: its only ship, or a weighted roll between its ships (the battle's seeded random, so
// every page and replay rolls the same).
// `taken`, where given: how many of each ship the side already fields, so a capped ship (entryCap) is passed over once
// it has its most (unless every ship of the slot has).
export function pickShip(fleet, slot, taken = null) {
  let list = fleet?.ships?.[slot] || [];
  if (taken) {
    const open = list.filter(e => (taken.get(entryName(e)) || 0) < entryCap(e));
    if (open.length) list = open;
  }
  if (list.length < 2) return entryName(list[0]) || null;
  const total = list.reduce((n, e) => n + entryWeight(e), 0);
  let r = simRandom() * total;
  for (const e of list) if ((r -= entryWeight(e)) < 0) return entryName(e);
  return entryName(list[list.length - 1]);
}

// Every type a fleet's battles can field, for its models to be loaded first: each slot has several ships, and which of
// them flies is rolled in the battle. The command ships, by far the largest models, are in a Fleet Battle only.
export function fleetTypes(fleet, { command = false } = {}) {
  const ships = SF_SLOTS.filter(s => s !== 'command' || (command && fleet.command)).flatMap(s => fleet.ships[s].map(entryName));
  if (command) ships.push(...(fleet.ships.dreadnought || []).map(entryName));
  return [...new Set([...ships, fleet.raider, fleet.cruiser, ...fleet.aiFighters, ...fleet.aiBombers, ...fleet.roster.map(r => r.key)])].filter(Boolean);
}

// Whether a faction can be offered in the Starfighter modes: every slot holds a ship the game has, and its craft meet
// the fighter rule. `{ ok, missing: [why, ...] }`. It reads the table only (fleetForFaction marks the fleet's types,
// which would stay marked for a battle in another mode), so the menus can ask.
export function sfFactionOffer(name) {
  const source = sfSource(),
    k = String(name || '').toUpperCase();
  if (source !== 'base' && !SF_SOURCES[source]?.factions?.[k]) {
    return { ok: false, missing: [`${k} is not mapped in ${SF_SOURCES[source]?.label || source}`] };
  }
  const { row, unsupported } = rowOf(sfIdentity(name, source), source);
  const missing = [];
  if (unsupported) return { ok: false, missing: [`no ${sfIdentity(name)} ships in ${SF_SOURCES[source]?.label || 'this game'}`] };
  for (const slot of SF_SLOTS) {
    if (slot === 'command' && (row.noCommand || !row.command?.length)) continue;
    if (!(row[slot] || []).some(e => exists(entryName(e)))) missing.push(`no ${slot} ship`);
  }
  const roster = (row.roster || []).filter(r => exists(r.key));
  for (const [kind, n] of Object.entries(SF_FIGHTER_KINDS)) {
    const have = roster.filter(r => r.kind === kind).length;
    if (have < n) missing.push(`${have} ${kind} craft, needs ${n}`);
  }
  return { ok: !missing.length, missing };
}

// The factions of `list` the Starfighter modes offer (all of them where none has a whole fleet, as with a mod the table
// does not know).
export function sfFactionsOf(list) {
  const ok = list.filter(f => sfFactionOffer(f).ok);
  return ok.length ? ok : list;
}

// Each side's faction in a Starfighter battle: the one picked, or where it is not offered one that is (and not the
// other side's, if it can be helped). The picks are left as they are, for the other modes.
export function sfPicks(picks, list) {
  const ok = sfFactionsOf(list);
  return picks.map((f, t) => (ok.includes(f) ? f : ok.find(x => x !== picks[1 - t]) || ok[0]));
}

// The projectile shot p is drawn as: its own, but for a craft its source gives another look (gunLooks).
export function drawnAs(p) {
  const t = p.from?.type;
  if (!t) return p.def;
  // (looked up once for a craft: this is asked of every shot, every frame)
  const as = (t._sfGunLook ??= SF_SOURCES[sfSource()]?.gunLooks?.[String(t.name).toUpperCase()] || NO_LOOK);
  return (as !== NO_LOOK && as[0].toUpperCase() === String(p.def.name).toUpperCase() && db.type(as[1])) || p.def;
}
const NO_LOOK = [];

// The light shot p throws: the colour its bolt shows (a mod's shot can be named for another: Fall of the Republic's blue
// 'Green_Blue', the Remake's 'Laser_Medium_G'), or null where that cannot be told.
export function shotLight(p) {
  const d = drawnAs(p);
  if (d._sfLight === undefined) d._sfLight = gunColour(d.name);
  return d._sfLight;
}

// The colours of a side's big guns, for the battle beyond (sfbackdrop.js): read from what its own ships fire, the one most
// of its fleet's laser guns have first. It holds in any mod (Fall of the Republic's Republic fires blue on the Empire's
// side, its Hutts yellow) with no list to keep.
const GUN_COLOURS = [
  // (a shot named for two colours is the one its model shows, so the model's name is read first)
  [/PURPLE|MAGENTA|_M\d?(_|\.|$)/i, [0.75, 0.3, 1]],
  [/CYAN/i, [0.25, 0.9, 1]],
  [/YELLOW|_Y\d?(_|\.|$)/i, [1, 0.8, 0.25]],
  [/ORANGE/i, [1, 0.55, 0.2]],
  [/BLUE|_B\d?[A-Z]?(_|\.|$)/i, [0.35, 0.55, 1]],
  [/GREEN|_G\d?[A-Z]?(_|\.|$)|LASER_[A-Z]+G\./i, [0.25, 1, 0.3]],
  [/RED|_R\d?[A-Z]?(_|\.|$)/i, [1, 0.25, 0.18]]
];
export function gunColour(projectile) {
  const t = db.type(projectile);
  if (!t || !/LASER|_TL_|_LC_|MASER/i.test(t.name) || /ION/i.test(t.name)) return null;
  for (const name of [t.str('Space_Model_Name') || '', t.name]) {
    const hit = GUN_COLOURS.find(([re]) => re.test(name));
    if (hit) return hit[1];
  }
  return null;
}
export function fleetGunColours(name) {
  const fleet = fleetForFaction(name),
    votes = new Map();
  for (const slot of ['capital', 'cruiser', 'frigate'])
    for (const e of fleet.ships[slot] || []) {
      const t = db.type(entryName(e));
      if (!t) continue;
      const guns = [...t.list('HardPoints').map(h => db.hardpoint(h)?.str('Fire_Projectile_Type')), ...t.list('Projectile_Types')];
      for (const g of guns) {
        const c = g && gunColour(g);
        if (c) votes.set(c, (votes.get(c) || 0) + 1);
      }
    }
  return [...votes].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
