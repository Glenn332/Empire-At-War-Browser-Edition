// The sounds of the Hero abilities that are the Starfighter modes' own (sfheroabilities.js), made here in code: no sound
// files. Each is worked out once, the first time it is heard, and played where it happens like the battle's others.
const TAU = Math.PI * 2;

// A steady hiss, the same each time.
function noise(seed) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return s / 2147483648;
  };
}
// Hiss with everything above (`low`) or below (`high`) about `f` cycles a second taken out.
const lowOf = (n, rate) => {
  let y = 0;
  return f => (y += (n() - y) * Math.min(1, (TAU * f) / rate));
};
const env = (t, up, down) => Math.min(1, t / up) * Math.exp(-Math.max(0, t - up) / down);
// A tone whose pitch moves: call it with the pitch at each sample.
const tone = rate => {
  let p = 0;
  return (f, shape = Math.sin) => shape((p += (TAU * f) / rate));
};
const saw = p => ((p / TAU) % 1) * 2 - 1;

// name: [seconds, how loud, how far it carries, (rate) => t => sample]
const MAKE = {
  // Seismic Charge: a hollow clunk and a falling hum, then a crack and a long bent-metal ring.
  chargeDrop: [1.4, 0.7, 260, r => {
    const a = tone(r), b = tone(r), n = lowOf(noise(3), r);
    return t => env(t, 0.002, 0.05) * n(900) * 2 + env(t, 0.03, 0.5) * 0.5 * (a(210 - 90 * t) + 0.6 * b(316 - 130 * t)) * (0.7 + 0.3 * Math.sin(t * 60));
  }],
  chargeCrack: [3.2, 1.1, 900, r => {
    const n = noise(7), l = lowOf(noise(9), r), o = [1, 1.52, 2.31, 3.78, 5.1].map(() => tone(r)), sub = tone(r);
    return t => {
      let v = env(t, 0.001, 0.018) * n() * 1.4 + env(t, 0.002, 0.35) * l(240) * 3;
      o.forEach((w, i) => (v += env(t, 0.004, 1.1 / (1 + i * 0.5)) * 0.34 * w([1, 1.52, 2.31, 3.78, 5.1][i] * (196 - 96 * Math.min(1, t * 0.55)) * (1 + 0.012 * Math.sin(t * 31 + i)))));
      return v + env(t, 0.004, 0.7) * 0.8 * sub(62 - 20 * Math.min(1, t));
    };
  }],
  tractor: [3.6, 0.6, 260, r => {
    const a = tone(r), b = tone(r), c = tone(r);
    return t => Math.min(1, t * 6) * Math.min(1, (3.6 - t) * 3) * (0.45 + 0.3 * Math.sin(t * 22)) * (0.6 * a(118) + 0.4 * b(177.5 + 6 * Math.sin(t * 4)) + 0.22 * c(472 + 30 * Math.sin(t * 9)));
  }],
  mark: [0.8, 0.45, 300, r => {
    const a = tone(r);
    return t => {
      const k = Math.floor(t / 0.2), q = t - k * 0.2;
      return env(q, 0.004, 0.05) * a([620, 780, 980, 1240][k] || 1240) * 0.8;
    };
  }],
  focus: [1.1, 0.95, 420, r => {
    const n = lowOf(noise(33), r), a = tone(r);
    return t => {
      let v = 0;
      for (let i = 0; i < 6; i++) v += t > i * 0.05 ? env(t - i * 0.05, 0.002, 0.07) : 0;
      return 0.55 * v * (n(1500) * 1.1 + 0.4 * a(300 * Math.exp(-t * 3) + 60)) + env(t, 0.01, 0.35) * n(220) * 1.6;
    };
  }],
  evade: [1.3, 0.6, 240, r => {
    const n = noise(41), l = lowOf(n, r), h = lowOf(n, r);
    return t => {
      const k = Math.sin(Math.min(1, t / 1.3) * Math.PI) ** 1.5;
      return k * 1.2 * (l(500 + 2600 * k) - h(300 + 700 * k));
    };
  }],
  shield: [1.9, 0.7, 380, r => {
    const o = [220, 330, 440, 660, 880].map(() => tone(r)), l = lowOf(noise(51), r);
    return t => o.reduce((v, w, i) => v + 0.2 * env(Math.max(0, t - i * 0.05), 0.12, 0.6) * (t > i * 0.05) * w([220, 330, 440, 660, 880][i] * (1 + 0.004 * Math.sin(t * 24 + i))), 0) + env(t, 0.15, 0.3) * l(700) * 1.2;
  }],
  cluster: [1.6, 0.85, 340, r => {
    const n = lowOf(noise(61), r), m = lowOf(noise(63), r);
    return t => {
      let v = 0;
      for (let i = 0; i < 8; i++) {
        const q = t - i * 0.09;
        if (q > 0) v += env(q, 0.004, 0.11);
      }
      return v * n(2400) * 0.9 + env(t, 0.05, 0.5) * m(300) * 1.4;
    };
  }],
  buzz: [2.6, 0.6, 220, r => {
    const a = tone(r), b = tone(r), n = lowOf(noise(71), r);
    return t => Math.min(1, t * 12) * Math.min(1, (2.6 - t) * 2) * (0.35 * a(310 + 60 * Math.sin(t * 9), saw) * (0.5 + 0.5 * Math.sin(t * 190)) + 0.2 * b(2150 + 350 * Math.sin(t * 13), saw) * (Math.sin(t * 21) > 0.1 ? 1 : 0.1) + n(3800) * 0.5 * (Math.sin(t * 21) > 0.1 ? 1 : 0.2));
  }],
  cloud: [2.6, 0.6, 260, r => {
    const l = lowOf(noise(81), r), a = tone(r);
    return t => Math.min(1, t * 4) * Math.min(1, (2.6 - t) * 1.4) * (l(1600 + 500 * Math.sin(t * 5)) * 1.3 + 0.18 * a(70 + 8 * Math.sin(t * 7)));
  }],
  luckyCalm: [0.62, 0.6, 300, r => {
    const a = tone(r), b = tone(r), c = tone(r);
    return t => (t / 0.62) ** 1.6 * Math.min(1, (0.62 - t) * 30) * 0.34 * (a(294) + b(441) + c(588 + 300 * t));
  }],
  luckyFire: [1.6, 1, 460, r => {
    const n = lowOf(noise(91), r), a = tone(r), b = tone(r);
    return t => env(t, 0.003, 0.22) * n(1800) * 1.6 + env(t, 0.004, 0.45) * 0.8 * a(150 * Math.exp(-t * 2.4) + 48) + env(t, 0.03, 0.5) * 0.2 * b(882 + 10 * Math.sin(t * 34));
  }],
  corrupt: [1.7, 0.65, 300, r => {
    const a = tone(r), b = tone(r), n = noise(101);
    return t => {
      const k = Math.floor(t * 19), q = ((k * 7919 + 13) % 17) / 17;
      return Math.min(1, t * 30) * Math.exp(-t / 0.8) * (0.42 * a(90 + q * 760, saw) * (k % 4 ? 1 : 0.15) + 0.35 * b(58, saw) + (q > 0.75 ? 0.35 * n() : 0));
    };
  }],
  jam: [2.2, 0.55, 300, r => {
    const a = tone(r), l = lowOf(noise(111), r);
    return t => Math.min(1, t * 8) * Math.min(1, (2.2 - t) * 1.2) * (0.3 * a(640 + 420 * Math.sin(t * 17) * Math.sin(t * 5)) + l(3200) * 0.9 * (0.4 + 0.6 * (Math.sin(t * 47) > 0)));
  }],
  flares: [1.3, 0.7, 260, r => {
    const n = lowOf(noise(121), r);
    return t => {
      let v = 0.12 * Math.min(1, t * 5) * Math.exp(-t);
      for (let i = 0; i < 6; i++) {
        const q = t - i * 0.12;
        if (q > 0) v += env(q, 0.002, 0.035);
      }
      return v * n(2800) * 2.2;
    };
  }],
  rapid: [1, 0.65, 260, r => {
    const a = tone(r), b = tone(r);
    return t => env(t, 0.03, 0.55) * (0.4 * a(90 + 330 * t, saw) + 0.3 * b(182 + 670 * t, saw)) * (0.6 + 0.4 * Math.sin(TAU * (9 + 20 * t) * t));
  }],
  slam: [2, 1, 520, r => {
    const n = lowOf(noise(131), r), m = lowOf(noise(133), r), a = tone(r);
    return t => env(t, 0.002, 0.09) * n(2600) * 2 + env(t, 0.004, 0.5) * 0.9 * a(110 * Math.exp(-t * 3) + 38) + env(t, 0.12, 0.8) * m(520) * 2.4;
  }],
  hide: [0.95, 0.5, 240, r => {
    const a = tone(r), b = tone(r), l = lowOf(noise(141), r);
    return t => Math.sin(Math.min(1, t / 0.95) * Math.PI) * (0.25 * a(1100 - 820 * t) + 0.2 * b(1660 - 1240 * t) + l(1500) * 0.6);
  }],
  show: [0.7, 0.5, 240, r => {
    const a = tone(r), b = tone(r), l = lowOf(noise(143), r);
    return t => Math.sin(Math.min(1, t / 0.7) * Math.PI) * (0.25 * a(300 + 980 * t) + 0.2 * b(455 + 1460 * t) + l(1800) * 0.6);
  }],
  plot: [1.8, 0.55, 300, r => {
    const o = [523, 784, 1046, 1568].map(() => tone(r));
    return t => o.reduce((v, w, i) => v + 0.22 * env(t, 0.004, 0.7 / (1 + i * 0.4)) * w([523, 784, 1046, 1568][i] * (1 + 0.002 * i)), 0);
  }],
  ping: [0.35, 0.4, 200, r => {
    const a = tone(r), b = tone(r);
    return t => env(t, 0.001, 0.06) * (0.5 * a(1900 - 500 * t) + 0.35 * b(3130 - 900 * t));
  }]
};

// Samples a second: half of what most sound cards play, which halves the work and is enough for these.
const RATE = 24000;
const made = new Map(); // name -> { d: its samples, i: how many are worked out, at }
// Works out up to `most` more samples of the sound `name`; true once it has them all.
function work(name, most = Infinity, rate = RATE, all = made) {
  let m = all.get(name);
  if (!m) {
    const [secs, , , make] = MAKE[name];
    all.set(name, (m = { d: new Float32Array(Math.ceil(secs * rate)), i: 0, at: make(rate) }));
  }
  const n = m.d.length,
    to = Math.min(n, m.i + most);
  // (a short fade at the end, so none clicks as it stops)
  for (; m.i < to; m.i++) m.d[m.i] = Math.tanh(m.at(m.i / rate) * 0.8) * Math.min(1, (n - m.i) / (rate * 0.03));
  return m.i === n;
}
// Called each frame of a battle: works the sounds out a little at a time, so that the first use of one costs no frame.
let ready = 0;
export function heroWarm(audio) {
  if (ready < heroSounds.length && audio?.ctx?.createBuffer && work(heroSounds[ready], 700)) ready++;
}
const buffers = new WeakMap(); // audio context -> name -> its buffer
function bufferOf(ctx, name) {
  let all = buffers.get(ctx);
  if (!all) buffers.set(ctx, (all = new Map()));
  let buf = all.get(name);
  if (buf) return buf;
  work(name);
  const { d } = made.get(name);
  buf = ctx.createBuffer(1, d.length, RATE);
  buf.getChannelData(0).set(d);
  all.set(name, buf);
  return buf;
}
// (for tools/test-sf-hero-abilities.mjs: the samples of the sound `name`, `rate` a second)
export function heroSamples(name, rate = 8000) {
  const all = new Map();
  work(name, Infinity, rate, all);
  return all.get(name).d;
}
export const heroSounds = Object.keys(MAKE);

// Plays `name` at a place in the battle, or with no place (the pilot's own craft) in the pilot's ears. Returns how to stop
// it early.
export function heroSound(audio, name, at = null, loud = 1) {
  const ctx = audio?.ctx;
  if (!ctx?.createBuffer || !audio.master || audio.sealed || audio.menuOnly || ctx.state === 'closed') return () => {};
  const [, level, carry] = MAKE[name],
    src = ctx.createBufferSource(),
    g = ctx.createGain();
  src.buffer = bufferOf(ctx, name);
  const v = level * loud * audio.sfxVolume;
  g.gain.value = audio.ducked ? audio.ducked(v) : v;
  src.connect(g);
  const panner = at && !audio.spatial ? audio.placedPanner?.(carry, at.x, at.y, false, at.z || 0) : null;
  if (at && audio.spatial) audio.spatial.route(g, at.x, at.y, at.z || 0);
  else if (panner) g.connect(panner).connect(audio.master);
  else g.connect(audio.master);
  src.start();
  return () => {
    g.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    src.stop(ctx.currentTime + 0.4);
  };
}

// The battle falls silent near a Seismic Charge, for the moment before it goes off.
export function heroHush(audio, secs) {
  const g = audio?.master?.gain,
    ctx = audio?.ctx;
  if (!g || !ctx) return;
  const now = ctx.currentTime,
    full = audio.masterVolume ?? g.value;
  g.cancelScheduledValues(now);
  g.setTargetAtTime(full * 0.06, now, 0.03);
  g.setTargetAtTime(full, now + secs, 0.008);
  // (left at just what the options have it at)
  setTimeout(() => {
    g.cancelScheduledValues(ctx.currentTime);
    g.value = audio.masterVolume ?? full;
  }, secs * 1000 + 250);
}
