// The loudest moments of a pilot battle, kept from breaking up.
//
// Many shots, blasts and engines at once add up to more than a speaker can be given. What goes over is cut off flat, which
// is heard as a crackle. In pilot battles the whole mix (audio.output: effects, voices and music) goes through this:
// - where it goes over FULL it is turned down for a moment, by about as much as it goes over (`turn`)
// - what is left above KNEE is rounded off, so that nothing reaches full scale
// A sound below KNEE that was not turned down comes out as it went in, and nothing is held back: `turn` listens to what
// has just come out of it (`loop`), so only the listening is late. The browser's own compressor would hold every sound
// back by 6 ms, and an AudioWorklet would move all of the game's sound to a thread that may stutter in a busy battle.

export const KNEE = 0.9; // the level the rounding starts at
const TOP = 0.99, // the level it never reaches
  FULL = 0.9, // turned down from this level on
  RANGE = 8, // the loudest sum the curves know, in times full scale
  PULL = 960, // how quickly it is turned down (a second)
  BACK = 0.08, // seconds until most of it has come back
  MOST = 0.6, // never turned down by more than this part
  BLOCK = 128; // samples the browser works out at once: the shortest a loop can be

// What the rounding makes of a level.
export function rounded(x) {
  const a = Math.abs(x);
  return a <= KNEE ? x : Math.sign(x) * (KNEE + (TOP - KNEE) * Math.tanh((a - KNEE) / (TOP - KNEE)));
}

// How much of a level goes over, as a part of it.
export const excess = x => Math.max(0, 1 - FULL / Math.max(FULL, Math.abs(x)));

// A curve over -range..range. (The browser draws a straight line between its points: one of them lies on 0.)
export function curve(f, range, n = 32769) {
  return Float32Array.from({ length: n }, (_, i) => f(((2 * i) / (n - 1) - 1) * range));
}

// The nodes, made for `ctx`: a sound goes into `input` and comes out of `output`.
export function peakGuard(ctx) {
  const gain = v => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    },
    shaper = (f, range) => {
      const s = ctx.createWaveShaper();
      s.curve = curve(f, range);
      return s;
    },
    turn = gain(1),
    small = gain(1 / RANGE), // (the curves reach from -1 to 1)
    round = shaper(rounded, RANGE),
    over = shaper(excess, RANGE),
    both = gain(2), // (the two ears are turned down alike, or the battle would lean to one side)
    loop = ctx.createDelay(1),
    calm = ctx.createIIRFilter([PULL / ctx.sampleRate], [1, -Math.exp(-1 / (BACK * ctx.sampleRate))]),
    pull = shaper(x => -Math.min(MOST, Math.max(0, x)), 1);
  both.channelCount = 1;
  both.channelCountMode = 'explicit';
  loop.delayTime.value = BLOCK / ctx.sampleRate;
  turn.connect(small);
  small.connect(round);
  small.connect(over);
  over.connect(both);
  both.connect(loop);
  loop.connect(calm);
  calm.connect(pull);
  pull.connect(turn.gain);
  return { input: turn, output: round };
}

// Puts the guard between the game's sound (`audio.output`) and the speakers, or takes it out again: strategy battles
// sound as they always did. Called each frame of a pilot battle, so it has to be cheap where nothing changes.
export function guardPeaks(audio, on) {
  const ctx = audio?.ctx,
    out = audio?.output;
  if (!ctx || !out || (audio.guarded || false) === on) return;
  audio.guarded = on;
  try {
    if (on && !audio.peaks) {
      audio.peaks = peakGuard(ctx);
      audio.peaks.output.connect(ctx.destination);
    }
    if (!audio.peaks) return;
    out.disconnect();
    out.connect(on ? audio.peaks.input : ctx.destination);
  } catch (e) {
    // (a browser without one of these nodes: the sound as it was)
    console.warn('peak guard', e);
    audio.peaks = null;
    out.disconnect();
    out.connect(ctx.destination);
  }
}
