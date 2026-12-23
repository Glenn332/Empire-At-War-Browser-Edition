// Voices in the Starfighter modes where a game's own data leaves one out or gets it wrong. Sound only: nothing here is
// part of the simulation.

import { ObjType, db } from '../gamedata.js';
import { SF_SOURCES, sfIdentity, sfOwn, sfSource } from './sffactions.js';
import { weaponFireSound } from './weaponswap.js';

const FOTR = '1976399102',
  HR = '1886416517';

// A craft with no voice of its own speaks with another craft's, by source and type name (a squadron or its craft).
const VOICE_OF = {
  [FOTR]: { VULPUS_SQUADRON_MP: 'Belbullab24', GINIVEX_VULPUS_ESCORT: 'Belbullab24' }
};

// Sounds of the base game the Starfighter modes play that a mod may not have (Humanity's Retaliation has a sound list of
// its own): the base game's recordings, which every mod can reach, how loud, how far heard, and how many at once.
const BASE = {
  SFX_ASTEROID_DETONATION: [['EXP_Asteroid_Ship_1.wav', 'EXP_Asteroid_Ship_2.wav', 'EXP_Asteroid_Ship_3.wav'], 55, 300, 4],
  SFX_SHIELD_ABSORB_DETONATION: [['EXP_Shield_Absorb_1.wav', 'EXP_Shield_Absorb_2.wav', 'EXP_Shield_Absorb_3.wav'], 100, 1000, 2],
  SFX_MAGNEPULSE_DETONATION: [['EXP_Magnepulse_Detonate_3.wav'], 100, 1000, 2],
  SFX_BOMB_BEEP: [['EXP_Bomb_Beep.wav'], 40, 1000, 2],
  SFX_PROTON_TORPEDO_DETONATION: [['Explosion_Proton_Torpedo.wav'], 80, 750, 3],
  SFX_SMALL_DAMAGE_DETONATION: [['EXP_Small_Damage_1.wav', 'EXP_Small_Damage_2.wav', 'EXP_Small_Damage_3.wav'], 35, 200, 4],
  UNIT_TORPEDO_FIRE: [['GUN_Proton_1.wav'], 75, 300, 3],
  UNIT_MISSILE_FIRE: [['GUN_Missile_1.wav', 'GUN_Missile_3.wav'], 75, 300, 3],
  UNIT_TURBO_FIRE: [['GUN_Turbo_1.wav', 'GUN_Turbo_2.wav'], 75, 300, 3],
  UNIT_ANTI_AIR_EXPLOSION_SFX: [['EXP_Anti_Air_2.wav'], 80, 750, 3],
  UNIT_HARDPOINT_SHIELDS_DEATH: [['EXP_HP_SHIELDS_1.wav'], 100, 1000, 2],
  UNIT_HARDPOINT_BAY_DEATH: [['EXP_HP_BAY_1.wav'], 100, 1000, 2],
  UNIT_HARDPOINT_ENGINES_DEATH: [['EXP_HP_ENGINES_1.wav'], 100, 1000, 2]
};
const at = (...files) => files.map(f => f + '.wav');
// Sounds a mod names but has no recording of, by source: [which events, another event of its own or a row of BASE's kind].
// (tools/test-sf-weapon-sounds.mjs finds them.)
const SILENT = {
  // (emptied: its ships' shields take hits in silence, but a pilot has to hear their own)
  1770851727: [
    [/^SFX_SHIELD_ABSORB_DETONATION$/, BASE.SFX_SHIELD_ABSORB_DETONATION],
    [/^UNIT_ION_FIRE_SUPER_HEAVY$/, 'Unit_Ion_Fire_Heavy'],
    // (turned down to a tenth for its commanders: the torpedoes' lock tone, which a pilot has to hear)
    [/^GUI_TOGGLE_ROCKET_ATTACK_ON$/, [at('GUI_Toggle_8'), 100, 400, 3]],
    // (hardpoints' ends its version 5.0 names and does not have)
    [/^CORVETTE_SPACE_EXPLOSION_/, 'Unit_Corvette_Death_SFX'],
    [/^HARDPOINT_SPACE_EXPLOSION_/, 'Unit_Hardpoint_Turbo_Laser_Death']
  ],
  // (named without their .wav)
  [HR]: [
    [/^UNIT_(CRUISER|CORVETTE)_DEATH_SFX$/, 'Unit_UNSC_Frigate_Death'],
    // (its Seraph's fuel rod cannon)
    [/^SFX_GRENADE_DETONATION$/, 'SFX_Fuel_Rod_Death']
  ],
  // (its X-wing's guns, its TIEs' deaths, its turbolasers' hits: a whole set of sounds it names and does not have)
  2712013423: [
    [/^TIE_SPACE_EXPLOSION/, [at('EXP_TIE_Fighter_1', 'EXP_TIE_Fighter_2', 'EXP_Tie_Fighter_3'), 80, 750, 3]],
    [/^([A-Z]_)?WING_SPACE_EXPLOSION/, [at('EXP_A_Wing_1', 'EXP_A_Wing_2', 'EXP_Rebel_Fighter_3'), 80, 750, 3]],
    [/^DETONATION_SPACE_\w*TURBOLASER/, 'SFX_Small_Damage_Detonation'],
    [/^DETONATION_SPACE_STARSHIP/, 'SFX_Concussion_Missile_Detonation'],
    [/^[ENRU]_FIGHTER_\w*LASER/, [at('GUN_X_Wing_1'), 55, 300, 4]],
    [/^[ENRU]_\w*TURBOLASER/, 'Unit_Turbo_Fire'],
    [/^N_STARSHIP_\w*ION_\d/, 'Unit_Ion_Fire'],
    [/^N_STARSHIP_\w*MISSILE/, 'Unit_Missile_Fire'],
    [/^UNIT_HARDPOINT_VENATOR_DEATH$/, 'Unit_Hardpoint_Turbo_Laser_Death']
  ]
};
const standIns = new Map(); // `source|event` -> what sfSound works out for it

// The sound event to play for `name` in a Starfighter battle: itself, or what stands in for it. (Audio.play asks, by its
// standIn, which only a Starfighter battle sets: the RTS plays a mod as it is.)
export function sfSound(name) {
  const k = String(name || '').trim().toUpperCase(),
    id = sfSource() + '|' + k;
  let to = standIns.get(id);
  if (to === undefined) standIns.set(id, (to = sfOwn(SILENT)?.find(([re]) => re.test(k))?.[1] || (BASE[k] && !db.sfx.has(k) ? BASE[k] : null)));
  if (!to) return name;
  if (typeof to === 'string') return to;
  const key = 'SF_' + k;
  if (!db.sfx.has(key)) {
    const [files, volume, reach, most] = to,
      ev = new ObjType('SFXEvent', key);
    for (const [t, v] of Object.entries({ samples: files.join(' '), is_3d: 'Yes', min_volume: volume, max_volume: volume, volume_saturation_distance: reach, max_instances: most }))
      ev.props.set(t, [String(v)]);
    db.sfx.set(key, ev);
  }
  return key;
}

// A craft's voice line for `tag` (SFXEvent_Select and the like), or another's that stands in for it. '' for none.
export function craftVoice(type, tag) {
  const own = type?.str?.(tag);
  if (own) return own;
  const other = sfOwn(VOICE_OF)?.[String(type?.name || '').toUpperCase()];
  return (other && db.type(other)?.str(tag)) || '';
}

// A gun's sound in the Starfighter modes, never a voice line: a mod can give a craft's guns its attack call (Humanity's
// Retaliation's Sabre has SFXEvent_Fire Unit_Attack_UNSC_Sabre), which would then speak at every shot. '' for one.
// A gun of `proj` with no sound of its own (none, a voice, or one the mod does not have: its craft borrow the base
// game's Unit_Y_Wing_Fire) is heard by its source's gunSounds (sffactions.js), where it gives one.
export function sfGunSound(name, proj = null) {
  let own = gunSoundOf(name);
  // (the base game's TIE Defender fires its ion cannon with a torpedo's sound)
  if (proj && /ION_CANNON/i.test(proj.name) && /TORPEDO/i.test(own) && db.sfx.get('UNIT_ION_FIRE')) own = 'Unit_Ion_Fire';
  if (own && db.sfx.get(own.trim().toUpperCase())) return own;
  return sourceSound(proj) || own;
}
const sourceSound = proj => (proj && SF_SOURCES[sfSource()]?.gunSounds?.find(([re]) => re.test(proj.name))?.[1]) || '';

// The sound of a torpedo, missile, rocket or bomb of `proj`, fired by a craft of `type` from its hardpoint `hp` if it is
// one of its own. Never a gun's: most craft get theirs from the Starfighter modes, not their type, whose own
// SFXEvent_Fire is its lasers' (the X-wing's torpedoes, the TIE Phantom's missiles).
export function sfOrdnanceSound(type, proj, hp = null) {
  const lasers = String(type?.str?.('SFXEvent_Fire') || '').trim().toUpperCase();
  for (const name of [hp?.fireSfx, proj.str('SFXEvent_Fire')]) {
    const own = gunSoundOf(name),
      id = own.trim().toUpperCase();
    if (id && db.sfx.get(id) && (id !== lasers || /TORPEDO|MISSILE|ROCKET|BOMB/.test(id))) return own;
  }
  return /TORPEDO|BOMB/i.test(proj.name) ? 'Unit_Torpedo_Fire' : 'Unit_Missile_Fire';
}
function gunSoundOf(name) {
  if (!name) return '';
  const ev = db.sfx.get(String(name).trim().toUpperCase());
  if (!ev) return name;
  if (ev.bool('Is_Unit_Response_VO') || ev.bool('Is_HUD_VO') || ev.bool('Is_Ambient_VO')) return '';
  const all = [...ev.list('Samples'), ...ev.list('Pre_Samples')];
  return all.some(s => /[\\/]Voices?[\\/]|_ENG\.wav$/i.test(s)) ? '' : name;
}

// The sound of a ship's hardpoint gun `hp` (its type `type`): its own, or, where it names none or one the game does not
// have (the Remake's Assault Frigate's lasers), that of another gun of its kind: the ship's own others
// first, then the game's that fire the same shot, then the most common for the kind, then its source's gunSounds. A helper that only aims stays silent.
const KINDS = [
  [/(^|_)ION(_|$)/i, /_ION_/i],
  [/TORPEDO/i, /TORPEDO/i],
  [/MISSILE|ROCKET/i, /MISSILE|ROCKET/i],
  [/TURBO|SPHAT/i, /TURBO/i],
  [/LASER/i, /LASER/i]
];
const THROWN = /TORPEDO|MISSILE|ROCKET|BOMB/i;
const heard = name => !!name && db.sfx.has(String(name).trim().toUpperCase());
const shipSounds = new Map();
export function sfShipSound(type, hp) {
  const own = weaponFireSound(type, hp);
  if (!hp?.proj || /DUMMY|FACING/i.test(hp.proj.name)) return own;
  // (the ship's own sound stands for a gun without one, but not a missile's for a turbolaser: GCW's Kandosii)
  if (heard(own) && (heard(hp.fireSfx) || THROWN.test(own) === THROWN.test(hp.proj.name))) return own;
  const key = type.name + '|' + hp.proj.name;
  let s = shipSounds.get(key);
  if (s === undefined) shipSounds.set(key, (s = standIn(type, hp.proj.name) || sourceSound(hp.proj) || own || ''));
  return s;
}
function standIn(type, proj) {
  const kind = KINDS.find(([re]) => re.test(proj)),
    same = proj.toUpperCase();
  const most = (defs, ok) => {
    const n = new Map();
    let best = '';
    for (const d of defs) {
      const p = d?.str('Fire_Projectile_Type').trim(),
        s = d?.str('Fire_SFXEvent').trim();
      if (!p || !heard(s) || !ok(p, s)) continue;
      n.set(s, (n.get(s) || 0) + 1);
      if (!best || n.get(s) > n.get(best)) best = s;
    }
    return best;
  };
  const alike = (p, s) => kind && KINDS.find(([re]) => re.test(p)) === kind && kind[1].test(s),
    all = [...db.hardpoints.values()];
  return (
    most(type.list('HardPoints').map(n => db.hardpoint(n)), alike) ||
    most(all, p => p.toUpperCase() === same) ||
    most(all, (p, s) => /^PROJ_SHIP/i.test(p) && alike(p, s))
  );
}

// How much further than its own a gun's sound is heard in the Starfighter modes: as far as the base game's guns
// (their sounds' Volume_Saturation_Distance), where a mod's fade within a few lengths (Humanity's Retaliation's at
// 50 to 150). 1 for one heard that far already.
const GUN_HEARD = 300;
export function sfGunReach(name) {
  const sat = name ? db.sfx.get(String(name).trim().toUpperCase())?.num('Volume_Saturation_Distance', GUN_HEARD) : GUN_HEARD;
  return sat > 0 ? Math.max(1, GUN_HEARD / sat) : 1;
}

// How deep a ship's gun sounds for the ship's size, as a share of its sound's own pitch. Only for the sounds the base game
// (and most mods) give every ship alike: one turbolaser is heard from a gunboat and from a Super Star Destroyer. A sound
// a mod made for one ship or one size of gun stays as it is.
const SHARED = /^UNIT_(TURBO|ION|UNDERWORLD_TURBO|UNDERWORLD_ION|(REBEL|EMPIRE|UNDERWORLD|PIRATE)_SHIP_LASER(_CANNON)?)_FIRE$/i;
const FRIGATE = 120; // half the length of a ship heard as the sound was made
export function sfGunPitch(ship, name) {
  if (!ship || ship.isFighter || !(ship.hitA > 0) || !SHARED.test(String(name || '').trim())) return 1;
  return Math.max(0.7, Math.min(1.12, 1 - Math.log2(ship.hitA / FRIGATE) * 0.09));
}

// How a ship's jump in or out of hyperspace sounds, by its length: a fighter's as the game has it, a Star Destroyer's a
// quarter deeper and heard three times as far.
export function hyperVoice(ship) {
  const k = Math.max(1, (ship.hitA || 0) / 11);
  return { pitch: k ** -0.06, reach: Math.min(6, k ** 0.25) };
}

// A side's own lines for winning and losing, by identity, where its faction borrows another side's announcer.
const OWN_END = {
  CIS: ['CIS_Battle_Victory', 'CIS_Battle_Lost'],
  REPUBLIC: ['Republic_Battle_Victory', 'Republic_Battle_Lost']
};
const has = n => !!n && db.sfx.has(n.toUpperCase());

// The line `faction` speaks for the end of a battle (`tag` is SFXEvent_HUD_Won_Space_Battle or the like), without any
// of its recordings named for the other result (a mod's defeat line that holds a victory, say).
export function sfEndLine(faction, tag) {
  const won = !/LOST/i.test(tag),
    own = OWN_END[sfIdentity(faction?.name)]?.[won ? 0 : 1],
    name = has(own) ? own : faction?.str?.(tag) || '';
  const ev = db.sfx.get(name.toUpperCase());
  if (!ev) return name;
  const wrong = won ? /DEFEAT|LOST|LOSE/i : /VICTORY|WIN/i,
    all = ev.list('Samples'),
    keep = all.filter(s => !wrong.test(s));
  if (!keep.length || keep.length === all.length) return name;
  const key = 'SF_' + name.toUpperCase();
  if (!db.sfx.has(key)) {
    const only = Object.create(ev);
    only.list = k => (k === 'Samples' ? keep : ev.list(k));
    db.sfx.set(key, only);
  }
  return key;
}
