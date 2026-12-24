// The sounds of a mode's own (standinsounds.js, battlesounds.js, audio.js): events that stand in for others, which sound
// a gun has, how deep and how far it is heard and from what height, and the lines at the end. Without the tags every
// sound is as it was.
import assert from 'node:assert/strict';
import { Audio } from '../public/js/audio.js';
import { ObjType, db } from '../public/js/gamedata.js';
import { BattleSounds } from '../public/js/game/battlesounds.js';
import { HitTones } from '../public/js/game/hittones.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { flyCourse, jumpOut } from '../public/js/game/shipcourse.js';
import { addStandIns } from '../public/js/game/standinsounds.js';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const made = (tag, name, fields, into = null) => {
  const object = new ObjType(tag, name);
  for (const [key, value] of Object.entries(fields)) object.props.set(key.toLowerCase(), [].concat(value).map(String));
  into?.set(name.toUpperCase(), object);
  return object;
};
const sound = (name, fields = {}) => made('SFXEvent', name, { Samples: name + '.wav', Is_3D: 'Yes', Max_Instances: 9, Volume_Saturation_Distance: 300, ...fields }, db.sfx);
const samplesOf = name => db.sfx.get(name.toUpperCase()).list('Samples');

// ---- the XML ----
const [full, plain] = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control>
    <Stand_In_Sounds>
      <Sound Event="Missing" Files="M.wav" />
      <Sound Event="Broken_*" As="Good" Replace="Yes" Game="ONLY_HERE NOWHERE" />
      <Sound Event="Broken_*" As="Other" Replace="Yes" />
      <Sound Event="Gun_#* Bomb" Files="G.wav" Volume="50" Replace="Yes" />
      <Sound Event="Good" As="Other" />
      <Sound Event="Elsewhere" As="Good" Replace="Yes" Game="NOWHERE" />
    </Stand_In_Sounds>
    <Battle_Sounds Heights="Yes">
      <Guns No_Voices="Yes" Fill_Missing="Yes" Helpers="DUMMY" Ship_Shots="PROJ_SHIP*" Least_Distance="300" Ion="Ion_Fire" Torpedo="Torpedo_Fire" Missile="Missile_Fire">
        <Gun Shots="PLASMA" Sound="Plasma_Fire" /><Gun Shots="LANCE" Sound="Wrong" Game="NOWHERE" />
      </Guns>
      <Ship_Pitch Length="240" Change="0.09" Range="0.7 1.12" Events="Turbo_Fire" />
      <Jumps Length="22" Leaving="Leap" />
      <Heat_Sound When="Hot" Sound="Nobody_Has_This Beep" Volume="50" Every="20" /><Heat_Sound When="Ready" Sound="Nobody_Has_This" />
      <Hit_Sound When="Shield Hull" Every="0.1" Within="0.5" Softer="0.5" Softest="0.4"><Tone Wave="Sine" From="2000" To="1000" Time="0.1" Volume="50" /></Hit_Sound>
      <Hit_Sound When="Kill"><Tone Wave="Noise" From="2000" To="1000" After="0.2" Time="0.1" Volume="50" /><Tone Wave="Bell" /></Hit_Sound>
      <End_Lines Match_Result="Yes"><End_Line Factions="REBEL" Won="Own_Won" Lost="Own_Lost" /></End_Lines>
    </Battle_Sounds>
  </Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control></Game_Mode>
</Game_Modes>`);
assert.equal(plain.battleSounds, null);
assert.deepEqual(plain.standIns, []);

// ---- the pilot's own hits ----
{
  const { hits } = full.battleSounds;
  assert.equal(hits[1].tones[1].wave, 'sine', 'an unknown wave');
  const played = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime(value) { this.top = value; }, exponentialRampToValueAtTime() {} });
  const node = more => ({ connect() {}, start(at) { played.push(at); }, stop() {}, frequency: param(), Q: param(), ...more });
  const gains = [];
  const context = {
    currentTime: 5,
    sampleRate: 100,
    createGain: () => (gains.push(node({ gain: param() })), gains.at(-1)),
    createOscillator: () => node(),
    createBufferSource: () => node(),
    createBiquadFilter: () => node(),
    createBuffer: (channels, length) => ({ getChannelData: () => new Float32Array(length) })
  };
  const tones = new HitTones(hits, { ctx: context, master: {}, sfxVolume: 0.5 });
  const top = () => gains.at(-1).gain.top;
  assert(tones.play('HULL', 1, 10));
  assert.equal(top(), 0.25);
  assert(!tones.play('SHIELD', 1, 10.05), 'too soon');
  assert(tones.play('SHIELD', 1, 10.2));
  assert.equal(top(), 0.125, 'softer after another');
  assert(tones.play('SHIELD', 1, 10.4));
  assert.equal(top(), 0.1, 'not softer than Softest');
  assert(tones.play('SHIELD', 2, 12));
  assert.equal(top(), 0.5, 'loud again after a pause');
  assert(tones.play('KILL', 1, 12.01), 'a loss is always heard');
  assert.deepEqual(played.slice(-2), [5.2, 5]);
  assert(!tones.play('TORPEDO', 1, 20), 'no row for it');
  assert(!new HitTones(hits, {}).play('KILL'), 'before there is sound');
}

// ---- stand-ins ----
db.types.set('ONLY_HERE', new ObjType('SpaceUnit', 'ONLY_HERE'));
for (const name of ['Good', 'Other', 'Broken_1', 'Gun_1_A', 'Gun_X', 'Bomb', 'Elsewhere']) sound(name);
const before = [...db.sfx];
const audio = new Audio();
const remove = addStandIns(full.standIns, audio);
assert.deepEqual(samplesOf('Missing'), ['M.wav']);
assert.equal(audio.standIn('Broken_1'), 'Good', 'the first row for this game');
assert.equal(audio.standIn(' broken_unheard_of '), 'Good', 'an event nobody has');
assert.deepEqual(samplesOf(audio.standIn('Gun_1_A')), ['G.wav']);
assert.equal(audio.standIn('Gun_X'), 'Gun_X', '# is a digit');
assert.deepEqual(samplesOf('Bomb'), ['G.wav'], 'Replace');
assert.equal(audio.standIn('Good'), 'Good', 'without Replace an event that has a sound keeps it');
assert.equal(audio.standIn('Elsewhere'), 'Elsewhere', 'a row for another game');
remove();
assert.equal(audio.standIn, null);
assert.deepEqual([...db.sfx], before, 'nothing is left for the next battle');

// ---- guns ----
for (const name of ['Ion_Fire', 'Torpedo_Fire', 'Missile_Fire', 'Plasma_Fire', 'Laser_Fire', 'Ship_Laser_Fire', 'Turbo_Fire', 'Turbo_Rare', 'Unit_Ion_Fire_B']) sound(name);
sound('Quiet_Fire', { Volume_Saturation_Distance: 100 });
sound('Attack_Call', { Is_Unit_Response_VO: 'Yes' });
sound('Attack_File', { Samples: 'Data\\Audio\\Voice\\Go.wav' });
const shotOf = (name, category = '', fire = '') => made('Projectile', name, { Projectile_Category: category, SFXEvent_Fire: fire }, db.types);
const shots = {
  laser: shotOf('PROJ_LASER'), plasma: shotOf('PROJ_PLASMA'), ion: shotOf('PROJ_ION_CANNON'), lance: shotOf('PROJ_LANCE'),
  torpedo: shotOf('PROJ_TORPEDO', 'TORPEDO'), missile: shotOf('PROJ_MISSILE', 'MISSILE', 'Missile_Fire'),
  turbo: shotOf('PROJ_SHIP_TURBOLASER_RED'), dummy: shotOf('PROJ_DUMMY_TURBOLASER'), green: shotOf('PROJ_SHIP_TURBOLASER_GREEN'), shipIon: shotOf('PROJ_SHIP_ION')
};
const hardpointOf = (name, proj, fire) => {
  const def = made('HardPoint', name, { Fire_Projectile_Type: proj.name, Fire_SFXEvent: fire }, db.hardpoints);
  return { def, proj, fireSfx: fire };
};
const played = [];
const recorder = { heights: false };
for (const name of ['play', 'playFrom', 'playPilotShot']) recorder[name] = (...given) => played.push([name, ...given]);
const world = { audio: recorder, trueSizes: null, time: 0, sounds: null };
const sounds = (world.sounds = new BattleSounds(full.battleSounds, world));
assert.equal(recorder.heights, true);
const craftOf = (name, fire) => ({ isFighter: true, type: made('SpaceUnit', name, { SFXEvent_Fire: fire }), hitA: 10 });
const heard = (unit, weapon) => sounds.shotOf(unit, weapon).sound;

const wing = craftOf('WING', 'Laser_Fire');
assert.equal(heard(wing, { proj: shots.laser }), 'Laser_Fire');
assert.equal(heard(craftOf('CALLER', 'Attack_Call'), { proj: shots.laser }), '', 'a gun never speaks');
assert.equal(heard(craftOf('FILER', 'Attack_File'), { proj: shots.plasma }), 'Plasma_Fire', 'the sound for its shot');
assert.equal(heard(craftOf('NAMER', 'Nobody_Has_This'), { proj: shots.lance }), 'Nobody_Has_This', 'a row for another game');
assert.equal(heard(craftOf('DEFENDER', 'Torpedo_Fire'), { proj: shots.ion }), 'Ion_Fire');
assert.equal(heard(wing, { proj: shots.torpedo }), 'Torpedo_Fire', 'not the sound of its lasers');
assert.equal(heard(wing, { proj: shots.missile }), 'Missile_Fire');
assert.equal(heard(wing, hardpointOf('HP_WING', shots.missile, 'Laser_Fire')), 'Missile_Fire');

const others = [hardpointOf('HP_1', shots.turbo, 'Turbo_Fire'), hardpointOf('HP_2', shots.turbo, 'Turbo_Fire'), hardpointOf('HP_3', shots.turbo, 'Turbo_Rare')],
  silent = hardpointOf('HP_SILENT', shots.green, ''),
  shipOf = (name, hardpoints, hitA = 120) => ({ isFighter: false, hitA, type: made('SpaceUnit', name, { HardPoints: hardpoints.join(' ') }) });
assert.equal(heard(shipOf('CRUISER', ['HP_3', 'HP_SILENT']), silent), 'Turbo_Rare', 'as the others of the ship');
assert.equal(heard(shipOf('LONER', ['HP_SILENT']), silent), 'Turbo_Fire', 'as most of its kind in the game');
assert.equal(heard(shipOf('LONER_2', ['HP_SILENT']), hardpointOf('HP_ION', shots.shipIon, 'Nobody_Has_This')), 'Nobody_Has_This', 'nothing fits');
assert.equal(heard(shipOf('HELPER', []), hardpointOf('HP_DUMMY', shots.dummy, '')), '', 'a helper stays as it is');
assert.equal(heard(shipOf('OWN', []), others[2]), 'Turbo_Rare', 'a sound of its own stays');

// how deep, how far and from where
const pitchOf = hitA => sounds.shotOf(shipOf('SHIP_' + hitA, [], hitA), others[0]).pitch;
assert.equal(pitchOf(120), 1);
assert.equal(pitchOf(240), 0.91);
assert.equal(pitchOf(1e6), 0.7);
assert.equal(pitchOf(4), 1.12);
assert.equal(sounds.shotOf(shipOf('RARE', [], 900), others[2]).pitch, 1, 'only the sounds in the list');
world.trueSizes = { hearing: unit => (unit.isFighter ? 1 : 2) };
const quiet = craftOf('QUIET', 'Quiet_Fire'),
  weapon = { proj: shots.laser };
sounds.play(quiet, weapon, 1, 2, 3);
assert.deepEqual(played.pop(), ['play', 'Quiet_Fire', 1, 2, undefined, { reach: 3, pitch: 1, z: 3 }]);
sounds.playPilotShot(quiet, weapon, { x: 1, y: 2, z: 3 });
assert.deepEqual(played.pop(), ['playPilotShot', 'Quiet_Fire', { x: 1, y: 2, z: 3 }, { reach: 3, pitch: 1 }]);
const grown = shipOf('GROWN', [], 240);
sounds.playFrom(grown, others[0], 1, 2, 3);
assert.deepEqual(played.pop(), ['playFrom', grown, 'Turbo_Fire', 1, 2, { reach: 2, pitch: 0.91, z: 3 }]);
const jump = sounds.jumpOf({ hitA: 11 * 16, z: 7 });
assert.deepEqual([jump.reach, jump.z], [2, 7]);
assert(Math.abs(jump.pitch - 16 ** -0.06) < 1e-12);
assert.equal(sounds.jumpOf({ hitA: 1e9, z: 0 }).reach, 6);

// ---- ships a script sends away: heard once as they leap, a squadron as its first craft does ----
recorder.playAt = (...given) => played.push(['playAt', ...given]);
world.audible = () => true;
world.removeUnit = world.recountPop = () => {};
world.min = { x: -1e6, y: -1e6 };
world.max = { x: 1e6, y: 1e6 };
const player = { faction: made('Faction', 'LEAVER', {}) },
  leaverOf = fields => ({ x: 0, y: 0, z: 5, heading: 0, speed: 0, maxSpeed: 10, turnRate: 1, hitA: 11 * 16, player, syncObj() {}, ...fields });
const flyAway = ships => {
  played.length = 0;
  for (const ship of ships) jumpOut(ship, { time: 1 });
  for (let step = 0; step < 30; step++) for (const ship of ships) flyCourse(world, ship, 0.05);
  return played.splice(0);
};
const [leap, ...more] = flyAway([leaverOf({})]);
assert.deepEqual([leap[0], leap[1], leap[2], leap[5], leap[6]], ['playAt', player, 'Leap', null, jump.reach === 2 && { ...jump, z: 5 }]);
assert.equal(more.length, 0);
const squad = { fighters: [] };
squad.fighters.push(...[1, 2, 3].map(() => leaverOf({ isFighter: true, squad })));
assert.equal(flyAway([...squad.fighters]).length, 1);
player.faction = made('Faction', 'LEAVER_2', { SFXEvent_Leave_To_Hyperspace: 'Own_Leap' });
assert.equal(flyAway([leaverOf({})])[0][2], 'Own_Leap');
world.audible = () => false;
assert.equal(flyAway([leaverOf({})]).length, 0);
world.sounds = null;
world.audible = () => true;
assert.equal(flyAway([leaverOf({})]).length, 0, 'silent without the tag');

// ---- the heat of the pilot's own guns ----
sound('Beep');
const page = { boostNext: 0, play: name => played.push([name, page.boostNext]) };
world.time = 5;
assert.equal(sounds.playHeat('warm', page), true);
world.time = 20;
assert.equal(sounds.playHeat('warm', page), true, 'no tone of the game either');
world.time = 26;
sounds.playHeat('warm', page);
assert.deepEqual(played.splice(0), [['Beep', 0.5], ['Beep', 0.5]], 'not twice in 20 seconds');
assert.equal(sounds.playHeat('locked', page), false, 'no row');
assert.equal(sounds.playHeat('ready', page), false, 'no sound that exists');

// ---- the end ----
sound('Own_Won', { Samples: 'Own_Victory_1.wav' });
sound('Own_Lost', { Samples: 'Defeat_1.wav Victory_2.wav Victory_3.wav' });
sound('Usual_Won');
const rebel = made('Faction', 'REBEL', { SFXEvent_HUD_Won_Space_Battle: 'Usual_Won' }),
  empire = made('Faction', 'EMPIRE', { SFXEvent_HUD_Won_Space_Battle: 'Usual_Won' });
assert.equal(sounds.endLine(rebel, 'SFXEvent_HUD_Won_Space_Battle'), 'Own_Won');
assert.equal(sounds.endLine(empire, 'SFXEvent_HUD_Won_Space_Battle'), 'Usual_Won');
const line = sounds.endLine(rebel, 'SFXEvent_HUD_Lost_Space_Battle');
assert.deepEqual(samplesOf(line), ['Defeat_1.wav']);
assert.deepEqual(samplesOf('Own_Lost').length, 3, 'the event itself is as it was');
sounds.dispose();
assert.equal(db.sfx.has(line), false);
assert.equal(recorder.heights, false);

// ---- pitch, heights and recordings that are not there, in the player of sounds ----
const node = (fields = {}) => ({ connect() {}, disconnect() {}, ...fields });
const value = () => ({ value: 0, setTargetAtTime() {}, cancelScheduledValues() {} });
const started = [],
  panners = [];
audio.ctx = {
  currentTime: 0, listener: {},
  createBufferSource: () => { const source = node({ playbackRate: value(), start() { started.push(source); }, stop() {} }); return source; },
  createGain: () => node({ gain: value() }),
  createPanner: () => { const panner = node({ setPosition(...at) { panner.at = at; } }); panners.push(panner); return panner; }
};
audio.master = node();
audio.space3D = { sat: 1, roll: 1, pull: 0 };
audio.ear.placed = true;
const asked = [];
audio.buffer = async file => { asked.push(file); return file.startsWith('Gone') ? null : { duration: 1 }; };
const playOf = async (...given) => { audio.playFrom(...given); await settle(); return [started.at(-1).playbackRate.value, panners.at(-1).at]; };
const unit = { x: 0, y: 0, z: 50 };
assert.deepEqual(await playOf(unit, 'Good', 1, 2, 3), [1, [1, 2, 0]], 'as ever: on the plane, at its own pitch');
await audio.play('Good', 1, 2, null, 80);
await settle();
assert.deepEqual(panners.at(-1).at, [1, 2, 0], 'a height alone does not count');
audio.heights = true;
assert.deepEqual(await playOf(unit, 'Good', 1, 2, { pitch: 0.8 }), [0.8, [1, 2, 50]]);
audio.play('Good', 1, 2, null, 80);
await settle();
assert.deepEqual(panners.at(-1).at, [1, 2, 80]);
await playOf(unit, 'Good', 1, 2, { z: 60 });
unit.z = 100;
audio.followSounds();
assert.deepEqual(panners.at(-1).at, [1, 2, 110], 'along with its unit');
audio.reset();
assert.deepEqual([audio.heights, audio.standIn], [false, null]);

sound('Half_There', { Samples: 'Gone.wav There.wav', Play_Sequentially: 'Yes', Max_Instances: 99 });
for (let count = 0; count < 4; count++) {
  audio.play('Half_There', 1, 2);
  await settle();
}
assert.deepEqual(asked.slice(-4), ['Gone.wav', 'There.wav', 'There.wav', 'There.wav']);
console.log('battle sounds ok');
