// How a battle sounds in a mode with <Battle_Sounds>: which sound a gun has, how far and how deep it is heard, the jumps
// of ships, the heights of sounds and the lines at the end. What a gun sounds like is worked out once for each type and
// weapon, and kept for this battle alone.
import { db } from '../gamedata.js';
import { isForThisGame, nameTest } from './standinsounds.js';
import { weaponFireSound } from './weaponswap.js';

// The kinds of guns ships have, by the names of their shots, and what the names of their sounds hold.
const GUN_KINDS = [
  { shots: /(^|_)ION(_|$)/i, sounds: /_ION_/i },
  { shots: /TORPEDO/i, sounds: /TORPEDO/i },
  { shots: /MISSILE|ROCKET/i, sounds: /MISSILE|ROCKET/i },
  { shots: /TURBO/i, sounds: /TURBO/i },
  { shots: /LASER/i, sounds: /LASER/i }
];
const kindOf = shot => GUN_KINDS.find(({ shots }) => shots.test(shot));
const ORDNANCE = /TORPEDO|MISSILE|ROCKET|BOMB/i;
const BOMB_OR_TORPEDO = /TORPEDO|BOMB/i;
const VOICE_RECORDING = /[\\/]Voices?[\\/]|_ENG\.wav$/i;

// What GunHeat (gunheat.js) says of the guns, as the rows for it name it.
const HEAT_WORDS = { warm: 'HOT', locked: 'OVERHEATED', ready: 'READY' };

const eventOf = name => db.sfx.get(String(name || '').trim().toUpperCase());
const isKnown = name => !!eventOf(name);
const clamp = (value, [least, most]) => Math.min(most, Math.max(least, value));

function isVoice(name) {
  const event = eventOf(name);
  if (!event) return false;
  if (event.bool('Is_Unit_Response_VO') || event.bool('Is_HUD_VO') || event.bool('Is_Ambient_VO')) return true;
  return [...event.list('Samples'), ...event.list('Pre_Samples')].some(file => VOICE_RECORDING.test(file));
}

// The sound most of the guns have.
function mostCommon(guns) {
  const counts = new Map();
  let best = '';
  for (const { sound } of guns) {
    counts.set(sound, (counts.get(sound) || 0) + 1);
    if (!best || counts.get(sound) > counts.get(best)) best = sound;
  }
  return best;
}

// The shot and the sound of a hardpoint, or null without both.
function gunOf(definition) {
  const shot = definition?.str('Fire_Projectile_Type').trim(),
    sound = definition?.str('Fire_SFXEvent').trim();
  return shot && isKnown(sound) && !isVoice(sound) ? { shot, sound } : null;
}

export class BattleSounds {
  constructor(rules, world) {
    const { guns, shipPitch } = rules;
    this.rules = rules;
    this.world = world;
    this.guns = guns && { ...guns, rows: guns.rows.filter(isForThisGame), isShipShot: nameTest(guns.shipShots) };
    this.isDeepened = nameTest(shipPitch?.events || []);
    // by type, then by hardpoint or shot: the sound of a gun, and how far and how deep it is heard
    this.shots = new Map();
    this.everyGun = null;
    this.endLines = new Set();
    // when each row for the heat of guns was last heard
    this.heatHeard = new Map();
    if (rules.heights) this.world.audio.heights = true;
  }

  dispose() {
    if (this.rules.heights) this.world.audio.heights = false;
    for (const name of this.endLines) db.sfx.delete(name);
    this.endLines.clear();
    this.shots.clear();
  }

  // ---- guns ----
  shotOf(unit, weapon) {
    let ofType = this.shots.get(unit.type);
    if (!ofType) this.shots.set(unit.type, (ofType = new Map()));
    const key = weapon.def || weapon.proj;
    let shot = ofType.get(key);
    if (!shot) {
      const sound = this.soundOf(unit, weapon);
      ofType.set(key, (shot = { sound, reach: this.reachOf(unit, sound), pitch: this.pitchOf(unit, sound) }));
    }
    return shot;
  }

  play(unit, weapon, x, y, z) {
    const { sound, reach, pitch } = this.shotOf(unit, weapon);
    if (sound) this.world.audio.play(sound, x, y, undefined, this.placed(reach, pitch, z));
  }

  // The same, along with the unit.
  playFrom(unit, weapon, x, y, z) {
    const { sound, reach, pitch } = this.shotOf(unit, weapon);
    if (sound) this.world.audio.playFrom(unit, sound, x, y, this.placed(reach, pitch, z));
  }

  playPilotShot(unit, weapon, muzzle) {
    const { sound, reach, pitch } = this.shotOf(unit, weapon);
    if (sound) this.world.audio.playPilotShot(sound, muzzle, { reach, pitch });
  }

  placed(reach, pitch, z) {
    return this.rules.heights ? { reach, pitch, z } : { reach, pitch };
  }

  soundOf(unit, weapon) {
    const { type } = unit,
      { guns } = this;
    if (!guns) return weaponFireSound(type, weapon);
    if (unit.isFighter && ORDNANCE.test(weapon.proj.str('Projectile_Category')) && (guns.torpedo || guns.missile)) return this.ordnanceSound(type, weapon);
    return weapon.def && !unit.isFighter ? this.shipGunSound(type, weapon) : this.craftGunSound(type, weapon);
  }

  // Not a voice line, where guns have none.
  gunSound(name) {
    return this.guns.noVoices && isVoice(name) ? '' : name || '';
  }

  rowSound({ name }) {
    return this.guns.rows.find(row => row.words.some(word => name.toUpperCase().includes(word)))?.sound || '';
  }

  craftGunSound(type, weapon) {
    const { guns } = this,
      { proj } = weapon,
      own = this.gunSound(weaponFireSound(type, weapon));
    if (/ION_CANNON/i.test(proj.name) && /TORPEDO/i.test(own) && isKnown(guns.ion)) return guns.ion;
    return isKnown(own) ? own : this.rowSound(proj) || own;
  }

  // Of what a craft launches: never the sound of its lasers, which is what many craft name for all they fire.
  ordnanceSound(type, weapon) {
    const { guns } = this,
      lasers = type.str('SFXEvent_Fire').trim().toUpperCase();
    for (const name of [weapon.fireSfx, weapon.proj.str('SFXEvent_Fire')]) {
      const own = this.gunSound(name);
      if (isKnown(own) && (own.trim().toUpperCase() !== lasers || ORDNANCE.test(own))) return own;
    }
    return this.rowSound(weapon.proj) || (BOMB_OR_TORPEDO.test(weapon.proj.name) ? guns.torpedo || guns.missile : guns.missile || guns.torpedo);
  }

  // A gun of a ship without a sound, or with that of a missile for a gun that fires none, sounds like others of its kind.
  shipGunSound(type, hardpoint) {
    const { guns } = this,
      shot = hardpoint.proj.name,
      own = this.gunSound(weaponFireSound(type, hardpoint));
    if (!guns.fillMissing || guns.helpers.some(word => shot.toUpperCase().includes(word))) return own;
    if (isKnown(own) && (isKnown(hardpoint.fireSfx) || ORDNANCE.test(own) === ORDNANCE.test(shot))) return own;
    return this.likeOthers(type, shot) || this.rowSound(hardpoint.proj) || own;
  }

  likeOthers(type, shot) {
    const kind = kindOf(shot),
      isAlike = gun => !!kind && kindOf(gun.shot) === kind && kind.sounds.test(gun.sound),
      ofShip = type.list('HardPoints').map(name => gunOf(db.hardpoint(name))).filter(Boolean);
    this.everyGun ||= [...db.hardpoints.values()].map(gunOf).filter(Boolean);
    return (
      mostCommon(ofShip.filter(isAlike)) ||
      mostCommon(this.everyGun.filter(gun => gun.shot.toUpperCase() === shot.toUpperCase())) ||
      mostCommon(this.everyGun.filter(gun => this.guns.isShipShot(gun.shot) && isAlike(gun)))
    );
  }

  // How many times as far as its event says: as a ship has grown, and at least as far as the mode asks.
  reachOf(unit, sound) {
    const least = this.guns?.leastDistance || 0,
      own = eventOf(sound)?.num('Volume_Saturation_Distance', least) || 0;
    return (this.world.trueSizes?.hearing(unit) || 1) * (own > 0 ? Math.max(1, least / own) : 1);
  }

  pitchOf(unit, sound) {
    const { shipPitch } = this.rules;
    if (!shipPitch || unit.isFighter || !(unit.hitA > 0) || !this.isDeepened(sound.trim())) return 1;
    return clamp(1 - Math.log2((unit.hitA * 2) / shipPitch.length) * shipPitch.change, shipPitch.range);
  }

  // The guns of the pilot at this page got hot, overheated or can fire again. False when the mode has no sound for it.
  // audio: that of the page, as nobody else hears it.
  playHeat(change, audio) {
    const { time } = this.world,
      row = this.rules.heat.find(({ when }) => when.includes(HEAT_WORDS[change])),
      name = row?.sounds.find(isKnown);
    if (!name) return false;
    if (time - (this.heatHeard.get(row) ?? -Infinity) <= row.every) return true;
    this.heatHeard.set(row, time);
    audio.boostNext = row.volume;
    audio.play(name);
    return true;
  }

  // ---- ships that come and go ----
  jumpOf(unit) {
    const { jumps, heights } = this.rules;
    if (!jumps) return undefined;
    const size = Math.max(1, ((unit.hitA || 0) * 2) / jumps.length),
      placement = { pitch: size ** -jumps.deeper, reach: Math.min(jumps.farthest, size ** jumps.farther) };
    return heights ? { ...placement, z: unit.z } : placement;
  }

  // A ship or craft that leaves by hyperspace leaps (shipcourse.js). A squadron is heard once, as its first craft goes.
  playLeaving(unit) {
    const { jumps } = this.rules,
      { player, squad, x, y } = unit;
    if (!jumps?.leaving || (unit.isFighter && squad && squad.fighters.find(craft => !craft.dead) !== unit) || !this.world.audible(x, y, player)) return;
    this.world.audio.playAt(player, player.faction?.str('SFXEvent_Leave_To_Hyperspace') || jumps.leaving, x, y, null, this.jumpOf(unit));
  }

  // ---- the end of the battle ----
  // The line a faction speaks: one of the mode's own for it, without recordings named for the other result.
  endLine(faction, tag) {
    const { ends } = this.rules,
      usual = faction.str(tag);
    if (!ends) return usual;
    const isLost = /LOST/i.test(tag),
      name = faction.name.toUpperCase(),
      row = ends.rows.find(entry => entry.factions.includes(name) && isForThisGame(entry)),
      own = row && (isLost ? row.lost : row.won),
      line = isKnown(own) ? own : usual;
    return ends.matchResult ? this.withoutOtherResult(line, isLost) : line;
  }

  withoutOtherResult(line, isLost) {
    const event = eventOf(line),
      others = isLost ? /VICTORY|WIN/i : /DEFEAT|LOST|LOSE/i,
      all = event?.list('Samples') || [],
      fitting = all.filter(file => !others.test(file));
    if (!fitting.length || fitting.length === all.length) return line;
    const name = 'END_LINE_' + line.trim().toUpperCase(),
      own = Object.create(event, { name: { value: name }, list: { value: tag => (tag === 'Samples' ? fitting : event.list(tag)) } });
    db.sfx.set(name, own);
    this.endLines.add(name);
    return name;
  }
}
