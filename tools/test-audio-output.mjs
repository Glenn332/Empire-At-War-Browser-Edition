import assert from 'node:assert/strict';
import { Audio } from '../public/js/audio.js';

class FakeNode {
  constructor(kind) {
    this.kind = kind;
    this.to = [];
  }
  connect(node) {
    this.to.push(node);
    return node;
  }
  disconnect() {
    this.to = [];
  }
}
const param = value => ({ value, setValueAtTime() {}, linearRampToValueAtTime() {} });
class FakeContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 0;
    this.destination = new FakeNode('destination');
  }
  createGain() {
    const node = new FakeNode('gain');
    node.gain = param(1);
    return node;
  }
  createDynamicsCompressor() {
    const node = new FakeNode('compressor');
    for (const key of ['threshold', 'knee', 'ratio', 'attack', 'release']) node[key] = param(0);
    return node;
  }
  createBufferSource() {
    const node = new FakeNode('source');
    node.start = node.stop = () => {};
    return node;
  }
  createMediaElementSource(el) {
    const node = new FakeNode('media');
    node.el = el;
    return node;
  }
  resume() {}
}
class FakeElement {
  constructor() {
    this.volume = 1;
  }
  play() {
    return Promise.resolve();
  }
  pause() {}
  // audio.js lets go of a music element by taking its src away
  removeAttribute(name) {
    delete this[name];
  }
  addEventListener() {}
}
const dB = gain => 20 * Math.log10(gain);
const path = from => {
  const kinds = [];
  for (let node = from; node; node = node.to[0]) kinds.push(node.kind);
  return kinds.join(' > ');
};

globalThis.window = { AudioContext: FakeContext, Audio: FakeElement };

// Everything the game plays goes through the master gain, then a limiter, then the speakers.
{
  const audio = new Audio();
  audio.unlock();
  assert.equal(path(audio.master), 'gain > compressor > gain > destination');
  const c = audio.output;
  assert.equal(c.kind, 'compressor');
  assert.equal(c.threshold.value, -3);
  assert.equal(c.knee.value, 0);
  assert.equal(c.ratio.value, 20);
  assert.ok(c.attack.value > 0 && c.attack.value <= 0.003, 'the limiter catches a peak within a few milliseconds');
  // the gain after the compressor takes off the browser's automatic makeup gain: 0.6 * 3 dB * (1 - 1/20)
  assert.ok(Math.abs(dB(c.to[0].gain.value) + 1.71) < 0.01, `makeup taken off: ${dB(c.to[0].gain.value)} dB`);
  assert.equal(audio.master.gain.value, audio.masterVolume);
}

// Music bypasses the master gain (its element's volume already carries the master volume) but not the limiter.
{
  const audio = new Audio();
  audio.unlock();
  audio.playlist = ['Test_Battle_Music.mp3'];
  audio.nextTrack();
  assert.ok(audio.music, 'a music element was made');
  assert.equal(audio.music.node.to[0], audio.output, 'music goes into the limiter');
  audio.stopMusic();
}

// On a Mac the music plays through the audio context instead of an audio element (musictrack.js): that way goes
// through the limiter too.
{
  const platform = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { platform: 'MacIntel' }, configurable: true });
  const audio = new Audio();
  audio.unlock();
  audio.playlist = ['Test_Battle_Music.mp3'];
  audio.nextTrack();
  const track = audio.music;
  assert.ok(track?.webAudio, 'the music is a track in the audio context');
  track.context = audio.ctx;
  track.buffer = {};
  track.play();
  assert.equal(track.levelGain.to[0], audio.output, 'the track goes into the limiter');
  audio.stopMusic();
  if (platform) Object.defineProperty(globalThis, 'navigator', platform);
  else delete globalThis.navigator;
}

// A browser without a compressor plays straight to the speakers, as before.
{
  const audio = new Audio();
  const Plain = class extends FakeContext {};
  Plain.prototype.createDynamicsCompressor = undefined;
  window.AudioContext = Plain;
  audio.unlock();
  assert.equal(path(audio.master), 'gain > destination');
  audio.playlist = ['Test_Battle_Music.mp3'];
  audio.nextTrack();
  assert.equal(audio.music.node.to[0], audio.ctx.destination);
  audio.stopMusic();
  window.AudioContext = FakeContext;
}

console.log('audio output: limiter after the master gain, music through it, makeup gain taken off');
