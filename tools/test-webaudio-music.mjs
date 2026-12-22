import assert from 'node:assert/strict';

let htmlAudioCalls = 0;
let decodeCalls = 0;
let startedSources = [];
let ctxCreated = 0;
let ctxState = 'suspended';
let autoplayAllowed = false;

class MockAudioParam {
  constructor(v = 1) {
    this.value = v;
    this.events = [];
  }
  cancelScheduledValues(t) {
    this.events.push({ kind: 'cancel', t });
  }
  setValueAtTime(v, t) {
    this.value = v;
    this.events.push({ kind: 'set', v, t });
  }
  linearRampToValueAtTime(v, t) {
    this.events.push({ kind: 'ramp', v, t });
  }
}

class MockAudioContext {
  constructor() {
    ctxCreated++;
    this.currentTime = 1;
    this.destination = { kind: 'dest' };
    this.onstatechange = null;
    ctxState = 'suspended';
    // a browser that allows it starts the context on its own, a moment after it is made
    if (autoplayAllowed)
      queueMicrotask(() => {
        ctxState = 'running';
        this.onstatechange?.();
      });
  }
  get state() {
    return ctxState;
  }
  resume() {
    ctxState = 'running';
    return Promise.resolve();
  }
  suspend() {
    ctxState = 'suspended';
    return Promise.resolve();
  }
  createGain() {
    return {
      gain: new MockAudioParam(1),
      connect() {},
      disconnect() {}
    };
  }
  createBufferSource() {
    return {
      buffer: null,
      started: false,
      stopped: false,
      stopAt: null,
      onended: null,
      connect() {},
      disconnect() {},
      start() {
        this.started = true;
        startedSources.push(this);
      },
      stop(when) {
        this.stopped = true;
        this.stopAt = when ?? null;
      }
    };
  }
  decodeAudioData(buf) {
    decodeCalls++;
    const tag = new Uint8Array(buf)[0];
    if (tag === 0xff) return Promise.reject(new Error('corrupt audio'));
    return Promise.resolve({ length: 44100, numberOfChannels: 2, duration: 1, tag });
  }
}

globalThis.window = {
  AudioContext: MockAudioContext,
  Audio: class {
    constructor() {
      htmlAudioCalls++;
      throw new Error('HTMLAudioElement must not be created when Web Audio is available');
    }
  }
};
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'MacIntel' }, configurable: true });
globalThis.location = { search: '', href: 'http://localhost/' };

const files = new Map([
  ['DATA/AUDIO/MUSIC/TRACK_A.MP3', new Uint8Array([1, 2, 3, 4]).buffer],
  ['DATA/AUDIO/MUSIC/TRACK_B.MP3', new Uint8Array([2, 2, 3, 4]).buffer],
  ['DATA/AUDIO/MUSIC/CORRUPT.MP3', new Uint8Array([0xff, 0, 0, 0]).buffer]
]);

globalThis.fetch = async url => {
  const s = String(url).toUpperCase();
  for (const [k, buf] of files) if (s.includes(k)) return new Response(buf, { status: 200 });
  return new Response(null, { status: 404 });
};

const { Audio } = await import('../public/js/audio.js');
const flush = () => new Promise(r => setTimeout(r, 20));

const audio = new Audio();
audio.musicVolume = 0.5;
audio.masterVolume = 0.8;

// 1. Until the browser lets a context run, the music waits and no sound effect can queue up on a context
audio.setPlaylist(['TRACK_A.mp3', 'TRACK_B.mp3'], false, false, 0);
await flush();
assert.equal(audio.ctx, null, 'the game has no context before unlock()');
assert.equal(htmlAudioCalls, 0, 'must never instantiate window.Audio when AudioContext exists');
assert.equal(startedSources.length, 0, 'music waits for unlock()');

// unlock() creates AudioContext and decodes/starts the queued track
audio.unlock();
await flush();
assert.equal(ctxCreated, 1);
assert.equal(startedSources.length, 1, 'first track started after unlock()');
assert.ok(audio.music?.webAudio, 'music handle uses Web Audio');
assert.equal(audio.music.volume, 0.4, 'initial level matches musicLevel()');

// 2. Volume and swell updates write only levelGain without disturbing fadeGain
audio.setMusicVolume(0.75);
assert.ok(Math.abs(audio.music.volume - 0.6) < 1e-6, 'setMusicVolume updates level');
audio.setMusicSwell(0);
assert.ok(audio.music.volume < 0.6, 'setMusicSwell scales level');
audio.musicSwell = 1;
audio.setMusicVolume(0.5);

// 3. Ending a track advances to next playlist track and frees finished buffer
const firstSrc = startedSources[0];
firstSrc.onended();
await flush();
assert.equal(startedSources.length, 2, 'onended advances playlist');
assert.equal(firstSrc.buffer, null, 'finished source releases AudioBuffer reference');

// 4. Volume change during fade-in leaves fadeGain ramp intact; crossfade mid-fade-in starts from live fadeGain.value
audio.setPlaylist(['TRACK_A.mp3'], false, false, 4);
await flush();
const trackA = audio.music,
  trackASource = trackA.source;
assert.deepEqual(
  trackA.fadeGain.gain.events.map(e => [e.kind, e.v]),
  [
    ['set', 0],
    ['ramp', 1]
  ],
  'fade-in automates fadeGain 0 -> 1'
);
// Change volume mid-fade-in: fadeGain must NOT be cancelled or jumped to full
audio.setMusicVolume(0.9);
assert.equal(trackA.fadeGain.gain.events.length, 2, 'setMusicVolume must not cancel fadeGain ramp');
assert.ok(Math.abs(trackA.levelGain.gain.value - 0.72) < 1e-6, 'levelGain updated independently');

// Simulate fadeGain at 0.15 mid-ramp and trigger crossfade to track B
trackA.fadeGain.gain.value = 0.15;
audio.setPlaylist(['TRACK_B.mp3'], true, false, 2);
await flush();
assert.equal(
  trackA.fadeGain.gain.events.at(-2).v,
  0.15,
  'crossfade mid-fade-in must start fade-out from live fadeGain.value (0.15), not target 1.0'
);
assert.equal(trackA.fadeGain.gain.events.at(-1).v, 0, 'crossfade ramps fadeGain to 0');
assert.equal(trackASource.stopped, true, 'fade-out schedules audio-clock src.stop(now + span)');
assert.equal(audio.fadingOut.has(trackA), true, 'fading-out track tracked for stopMusic/volume updates');

// stopMusic() mid-crossfade immediately releases BOTH current and fading-out tracks
const trackB = audio.music;
audio.stopMusic();
assert.equal(trackA.released, true, 'stopMusic releases fading-out track immediately');
assert.equal(trackB.released, true, 'stopMusic releases active track immediately');
assert.equal(audio.fadingOut.size, 0);

// 5. hold() while decoding defers start until release()
audio.hold();
assert.equal(ctxState, 'suspended');
audio.setPlaylist(['TRACK_A.mp3'], false, true, 0);
await flush();
const countBeforeRelease = startedSources.length;
audio.release();
assert.equal(ctxState, 'running');
assert.equal(startedSources.length, countBeforeRelease + 1, 'release() starts decoded track');

// 6. once=true clears playlist when track finishes
startedSources.at(-1).onended();
await flush();
assert.equal(audio.music, null, 'once=true clears music after ending');
assert.equal(audio.playlist.length, 0, 'once=true clears playlist');

// 7. Missing and corrupt tracks are skipped cleanly without stalling
audio.setPlaylist(['MISSING.mp3', 'CORRUPT.mp3', 'TRACK_B.mp3'], false, true, 0.5);
await flush();
assert.ok(audio.music?.source, 'skips missing and corrupt tracks to play TRACK_B');
assert.equal(htmlAudioCalls, 0, 'zero HTMLAudioElement created across full lifecycle');

// 8. Where the browser allows it, music starts with no click at all, unless the page is held
autoplayAllowed = true;
{
  const frame = new Audio(),
    before = startedSources.length;
  frame.setPlaylist(['TRACK_A.mp3'], false, false, 0);
  await flush();
  assert.ok(frame.ctx, 'a context that runs on its own is used');
  assert.equal(startedSources.length, before + 1, 'music starts without unlock()');
  frame.stopMusic();

  const held = new Audio();
  held.hold();
  held.setPlaylist(['TRACK_A.mp3'], false, false, 0);
  await flush();
  assert.equal(startedSources.length, before + 1, 'a held page stays quiet');
  assert.equal(ctxState, 'suspended');
  held.release();
  await flush();
  assert.equal(startedSources.length, before + 2, 'and plays on when released');
  held.stopMusic();
}

// 9. Everywhere but macOS the <audio> element stays, which streams the file instead of holding it decoded
{
  Object.defineProperty(globalThis, 'navigator', { value: { platform: 'Win32' }, configurable: true });
  let elements = 0;
  window.Audio = class {
    constructor() {
      elements++;
    }
    addEventListener() {}
    removeAttribute() {}
    pause() {}
    play() {
      return Promise.resolve();
    }
  };
  const before = startedSources.length,
    windows = new Audio();
  windows.setPlaylist(['TRACK_A.mp3'], false, false, 0);
  await flush();
  assert.equal(elements, 1);
  assert.equal(startedSources.length, before);
  assert.ok(!windows.music.webAudio);
  windows.stopMusic();
}

console.log(JSON.stringify({ htmlAudioCalls, decodeCalls, started: startedSources.length }));
console.log('webaudio music ok');
