// The peak guard for pilot battle audio (audiopeaks.js): quiet sound passes as it is, nothing reaches full scale, and
// strategy battles are left untouched.
import assert from 'node:assert/strict';
import { KNEE, curve, excess, guardPeaks, rounded } from '../public/js/game/audiopeaks.js';

// ---- curves ----
for (const x of [0, 0.3, -0.7, KNEE, -KNEE]) assert.equal(rounded(x), x, `${x} is left alone`);
let last = 0;
for (let x = 0; x <= 8; x += 0.01) {
  const y = rounded(x);
  assert(y >= last - 1e-12 && y < 1, 'louder in is never softer out and never reaches full scale');
  assert(Math.abs(rounded(-x) + y) < 1e-12, 'rounding is symmetric');
  last = y;
}
assert.equal(excess(0.9), 0, 'level at FULL has no excess');
assert(Math.abs(excess(1.8) - 0.5) < 1e-9, 'double FULL has half excess');
const c = curve(rounded, 8);
assert.equal(c.length % 2, 1, 'curve has an odd number of samples');
assert(Object.is(c[(c.length - 1) / 2], 0), 'silence stays silence');

// ---- routing in and out of a pilot battle ----
const param = v => ({
  value: v,
  setTargetAtTime(x, t) {
    this.last = [x, t];
  },
  cancelScheduledValues() {
    this.last = null;
  }
});
const node = kind => ({
  kind,
  to: [],
  gain: param(1),
  delayTime: param(0),
  connect(o) {
    this.to.push(o);
    return o;
  },
  disconnect() {
    this.to = [];
  }
});
const ctx = {
  sampleRate: 48000,
  currentTime: 5,
  destination: node('speakers'),
  createGain: () => node('gain'),
  createWaveShaper: () => node('shaper'),
  createDelay: () => node('delay'),
  createIIRFilter: () => node('filter')
};
const audio = { ctx, output: node('output'), master: node('master') };
audio.output.connect(ctx.destination);

guardPeaks(audio, false);
assert.deepEqual([audio.output.to[0], audio.peaks], [ctx.destination, undefined], 'nothing is made before a pilot battle');

guardPeaks(audio, true);
assert.equal(audio.output.to.length, 1, 'output connects only to the guard');
assert.equal(audio.output.to[0], audio.peaks.input, 'output feeds peak guard input');
assert.equal(audio.peaks.output.to[0], ctx.destination, 'peak guard output feeds speakers');

const { peaks } = audio;
guardPeaks(audio, false);
assert.deepEqual(
  [audio.output.to[0], audio.output.to.length, audio.output.gain.value],
  [ctx.destination, 1, 1],
  'after the battle output goes straight to speakers'
);

guardPeaks(audio, true);
assert.equal(audio.peaks, peaks, 'peak guard nodes are made once and reused');

// ---- fallback on a browser missing a Web Audio node ----
const old = { ctx: { ...ctx, createIIRFilter: undefined }, output: node('output'), master: node('master') },
  warn = console.warn;
console.warn = () => {};
guardPeaks(old, true);
console.warn = warn;
assert.equal(old.output.to[0], ctx.destination, 'missing Web Audio node falls back to speakers');
guardPeaks(null, true);

console.log('audio-peaks ok');
