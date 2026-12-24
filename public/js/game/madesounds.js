// Sounds a mode has made from tones and hiss instead of recordings, for <Made_Sounds>: the name of a file in
// Data/XML/Made_Sounds. Each <Made_Sound> is an event like any other of the game while the mode's battle lasts, and is
// worked out once. One <Tone> after another is added up; each can glide, tremble, beat and repeat.
import { db, ObjType } from '../gamedata.js';
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { modesWith } from './gamemodes.js';

const RATE = 24000; // samples a second
const LAST_FADE = 0.03; // seconds, so that none clicks as it stops
const LONGEST = 20;
const AT_ONCE = 1200; // samples worked out before the battle goes on
const TURN = Math.PI * 2;
const PREFIX = 'made:';

// The numbers of a tone. Pitches are in cycles a second; for hiss they are the highest that is heard. Times are seconds.
export const TONE_VALUES = {
  Pitch: 440,
  Pitch_To: 0, // where it glides to; 0: it stays
  Glide: 0, // how long that takes; 0: as long as the sound lasts
  Falling: 0, // instead of a glide: it falls to Pitch_To, faster at first, by this much a second
  Above: 0, // hiss: the lowest that is heard
  Above_To: 0,
  Level: 1,
  Start: 0,
  Rise: 0.004,
  Fall: 0, // how long until it has fallen to about a third; 0: it holds
  Fade: 0, // out, at the end of the sound
  Swell: 0, // it swells and sinks once over the whole sound, the more of it in the middle the higher this is
  Grow: 0, // it grows to the end, the later the higher this is
  Repeat: 1,
  Every: 0.1,
  Pitch_Each: 0, // added to the pitch at each repeat
  Waver: 0, // times a second the pitch goes up and down
  Waver_By: 0,
  Tremble: 0, // times a second the loudness goes up and down
  Tremble_By: 0.5, // the share of it that comes and goes
  Gate: 0, // times a second it is cut off
  Gate_To: 0.1, // what is left of it while it is
  Jump: 0 // times a second the pitch jumps to another between Pitch and Pitch_To
};

const numbersOf = node => Object.fromEntries(Object.entries(TONE_VALUES).map(([name, usual]) => [name, Number.isFinite(parseFloat(node.attrs[name])) ? parseFloat(node.attrs[name]) : usual]));

function readSound(node) {
  const { Name: name, Seconds: seconds, Volume: volume, Distance: distance, Most: most } = node.attrs,
    tones = node.all('Tone').map(tone => ({ ...numbersOf(tone), shape: (tone.attrs.Shape || 'Sine').trim().toUpperCase() }));
  if (!name || !tones.length) return null;
  return {
    name: name.trim().toUpperCase(),
    seconds: Math.min(LONGEST, Math.max(0.05, parseFloat(seconds) || 1)),
    volume: Math.min(200, Math.max(0, parseFloat(volume) || 60)),
    distance: Math.max(1, parseFloat(distance) || 300),
    most: Math.max(1, parseInt(most, 10) || 4),
    tones
  };
}

export const readMadeSounds = text => (parseXML(text).child('Made_Sounds')?.all('Made_Sound') || []).map(readSound).filter(Boolean);

// ---- one sample after another ----

// A steady hiss, the same each time.
function hissFrom(seed) {
  let state = seed | 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return state / 2147483648;
  };
}

// Hiss without what is above a pitch.
function hissBelow(hiss, rate) {
  let level = 0;
  return pitch => (pitch > 0 ? (level += (hiss() - level) * Math.min(1, (TURN * pitch) / rate)) : hiss());
}

const SHAPES = { SINE: Math.sin, SAW: phase => ((phase / TURN) % 1) * 2 - 1, SQUARE: phase => (Math.sin(phase) > 0 ? 1 : -1) };

function waveOf({ shape, Above, Above_To, Glide }, seconds, rate, seed) {
  if (shape === 'HISS') {
    const hiss = hissFrom(seed * 2 + 3),
      below = hissBelow(hiss, rate),
      under = hissBelow(hiss, rate);
    return (pitch, time) => below(pitch) - (Above ? under(Above + ((Above_To || Above) - Above) * Math.min(1, time / (Glide || seconds))) : 0);
  }
  const form = SHAPES[shape] || Math.sin;
  let phase = 0;
  return pitch => form((phase += (TURN * pitch) / rate));
}

// A number between 0 and 1 for each jump, the same each time.
const jumpAt = step => ((step * 7919 + 13) % 17) / 17;

function pitchAt(tone, seconds, time) {
  const { Pitch, Pitch_To, Glide, Falling, Jump, Waver, Waver_By, Pitch_Each, Repeat, Every } = tone,
    way = (Pitch_To || Pitch) - Pitch;
  let pitch = Pitch;
  if (Jump) pitch += way * jumpAt(Math.floor(time * Jump));
  else if (Falling) pitch = Pitch_To + (Pitch - Pitch_To) * Math.exp(-time * Falling);
  else pitch += way * Math.min(1, time / (Glide || seconds));
  if (Pitch_Each) pitch += Pitch_Each * Math.min(Repeat - 1, Math.max(0, Math.floor(time / Every)));
  return pitch + (Waver ? Waver_By * Math.sin(TURN * Waver * time) : 0);
}

const strikeAt = ({ Rise, Fall }, since) => (since < 0 ? 0 : Math.min(1, since / Math.max(1e-4, Rise)) * (Fall ? Math.exp(-Math.max(0, since - Rise) / Fall) : 1));

function loudnessAt(tone, seconds, time) {
  const { Level, Repeat, Every, Fade, Swell, Grow, Tremble, Tremble_By, Gate, Gate_To } = tone;
  let loudness = 0;
  for (let count = 0; count < Repeat; count++) loudness += strikeAt(tone, time - count * Every);
  if (Fade) loudness *= Math.min(1, (seconds - time) / Fade);
  if (Swell) loudness *= Math.sin(Math.min(1, time / seconds) * Math.PI) ** Swell;
  if (Grow) loudness *= (time / seconds) ** Grow;
  if (Tremble) loudness *= 1 - Tremble_By / 2 + (Tremble_By / 2) * Math.sin(TURN * Tremble * time);
  if (Gate) loudness *= Math.sin(TURN * Gate * time) > 0 ? 1 : Gate_To;
  return loudness * Level;
}

// Gives the samples of a sound a part at a time: next(count) fills in that many more, and says whether it has them all.
export function soundMaker({ seconds, tones }, rate = RATE) {
  const samples = new Float32Array(Math.ceil(seconds * rate)),
    voices = tones.map((tone, index) => ({ tone, wave: waveOf(tone, seconds, rate, index) }));
  let filled = 0;
  const next = (count = Infinity) => {
    const end = Math.min(samples.length, filled + count);
    for (; filled < end; filled++) {
      const time = filled / rate;
      let sum = 0;
      for (const { tone, wave } of voices) {
        const since = time - tone.Start;
        if (since >= 0) sum += wave(pitchAt(tone, seconds, since), since) * loudnessAt(tone, seconds, since);
      }
      samples[filled] = Math.tanh(sum * 0.8) * Math.min(1, (samples.length - filled) / (rate * LAST_FADE));
    }
    return filled === samples.length;
  };
  return { samples, next };
}

// ---- among the sounds of the game ----

function eventFor({ name, volume, distance, most }) {
  const event = new ObjType('SFXEvent', name),
    values = { samples: PREFIX + name, is_3d: 'Yes', min_volume: volume, max_volume: volume, volume_saturation_distance: distance, max_instances: most };
  for (const [tag, value] of Object.entries(values)) event.props.set(tag, [String(value)]);
  return event;
}

function bufferFor(context, maker) {
  maker.next();
  const buffer = context.createBuffer(1, maker.samples.length, RATE);
  buffer.getChannelData(0).set(maker.samples);
  return buffer;
}

export class MadeSounds {
  constructor(sounds, audio) {
    this.audio = audio;
    this.before = new Map();
    this.sounds = new Map(sounds.map(sound => [(PREFIX + sound.name).toUpperCase(), sound]));
    this.makers = new Map();
    this.buffers = new Map();
    for (const sound of sounds) {
      this.before.set(sound.name, db.sfx.get(sound.name));
      db.sfx.set(sound.name, eventFor(sound));
    }
    this.audio.madeSounds = this;
  }

  makerOf(file) {
    let maker = this.makers.get(file);
    if (!maker) this.makers.set(file, (maker = soundMaker(this.sounds.get(file))));
    return maker;
  }

  // What audio.js plays for the name of a file, or nothing when it is not one of these.
  buffer(name) {
    const file = name.toUpperCase(),
      sound = this.sounds.get(file);
    if (!sound) return null;
    let buffer = this.buffers.get(file);
    if (!buffer) {
      this.buffers.set(file, (buffer = bufferFor(this.audio.ctx, this.makerOf(file))));
      this.makers.delete(file);
    }
    return buffer;
  }

  // Works them out a little each frame, so that the first use of one costs none.
  frame() {
    for (const file of this.sounds.keys())
      if (!this.buffers.has(file)) {
        if (this.makerOf(file).next(AT_ONCE) && this.audio.ctx?.createBuffer) this.buffer(file);
        return;
      }
  }

  dispose() {
    for (const [name, was] of this.before)
      if (was) db.sfx.set(name, was);
      else db.sfx.delete(name);
    if (this.audio.madeSounds === this) this.audio.madeSounds = null;
  }
}

export async function loadMadeSounds(setup, audio) {
  const [mode] = await modesWith('madeSounds', setup);
  if (!mode) return null;
  const file = mode.madeSounds.replace(/\.xml$/i, ''),
    text = /^[\w -]+$/.test(file) && (await fetchText(`DATA/XML/MADE_SOUNDS/${file.toUpperCase()}.XML`).catch(() => null)),
    sounds = text ? readMadeSounds(text) : [];
  if (!sounds.length) console.warn(`Made sounds of ${mode.name}: ${file}.xml was not found or has no sounds`);
  return sounds.length ? new MadeSounds(sounds, audio) : null;
}
