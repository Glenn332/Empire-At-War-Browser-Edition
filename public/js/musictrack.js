import { playableWave } from './wavadpcm.js';

const DEFAULT_FADE_OUT_SECONDS = 1.5;

// On macOS an <audio> element makes the browser keep a system Now Playing session, whose constant redraws stall the
// battle. Music plays through the audio context there. Elsewhere the element stays: it streams the file, while a
// context holds the whole decoded track in memory.
export function playsMusicInContext() {
  if (typeof window === 'undefined' || !(window.AudioContext || window.webkitAudioContext)) return false;
  return /Mac/i.test(globalThis.navigator?.platform || '');
}

// One song played through the audio context: source -> fadeGain -> levelGain -> output (the game's way out to the
// speakers, or the speakers themselves when it gives none). The two gains keep a fade going while the player moves
// the volume. The file waits here undecoded until there is a context to play it.
export class MusicTrack {
  constructor({ level, fadeIn = 0, held = () => false, onended, onerror, output = () => null }) {
    this.webAudio = true;
    this.output = output;
    this.currentLevel = level;
    this.fadeIn = fadeIn;
    this.held = held;
    this.onended = onended;
    this.onerror = onerror;
    this.context = null;
    this.bytes = null;
    this.buffer = null;
    this.source = null;
    this.fadeGain = null;
    this.levelGain = null;
    this.released = false;
    this.appliedLevel = level();
  }

  get volume() {
    return this.appliedLevel;
  }

  set volume(level) {
    this.appliedLevel = Math.max(0, Math.min(1, level));
    if (this.levelGain) this.levelGain.gain.setValueAtTime(this.appliedLevel, this.context.currentTime);
  }

  // Nothing to do: whoever holds the music suspends the context, which stops the track and its fades in place.
  pause() {}

  load(bytes, context) {
    this.bytes = bytes;
    if (context) this.attach(context);
  }

  // Starts the track on this context once it is decoded, unless the music is held; called again when that ends.
  attach(context) {
    if (this.released) return;
    this.context = context;
    if (this.buffer) return this.play();
    if (!this.bytes) return;
    const bytes = this.bytes;
    this.bytes = null;
    context.decodeAudioData(playableWave(bytes.slice(0))).then(
      buffer => {
        if (this.released) return;
        this.buffer = buffer;
        this.play();
      },
      () => {
        if (!this.released) this.onerror?.();
      }
    );
  }

  play() {
    if (this.source || this.released || this.held()) return;
    const context = this.context,
      now = context.currentTime;
    this.fadeGain = context.createGain();
    this.levelGain = context.createGain();
    this.fadeGain.connect(this.levelGain);
    this.levelGain.connect(this.output() || context.destination);
    this.volume = this.currentLevel();
    this.fadeGain.gain.setValueAtTime(this.fadeIn > 0 ? 0 : 1, now);
    if (this.fadeIn > 0) this.fadeGain.gain.linearRampToValueAtTime(1, now + this.fadeIn);
    this.source = context.createBufferSource();
    this.source.buffer = this.buffer;
    this.source.connect(this.fadeGain);
    this.source.onended = () => {
      if (!this.released) this.onended?.();
    };
    this.source.start(0);
  }

  // Fades out from wherever the fade-in had got to, then lets the track go. `fadingOut` lists it until then.
  fadeAway(seconds, fadingOut) {
    if (!this.source) return this.release();
    const fade = this.fadeGain.gain,
      now = this.context.currentTime,
      end = now + (seconds > 0 ? seconds : DEFAULT_FADE_OUT_SECONDS),
      from = fade.value;
    fade.cancelScheduledValues(now);
    fade.setValueAtTime(from, now);
    fade.linearRampToValueAtTime(0, end);
    fadingOut.add(this);
    this.source.onended = () => {
      fadingOut.delete(this);
      this.release();
    };
    this.source.stop(end);
  }

  release() {
    if (this.released) return;
    this.released = true;
    this.onended = this.onerror = null;
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source.buffer = null;
      this.fadeGain.disconnect();
      this.levelGain.disconnect();
    }
    this.source = this.fadeGain = this.levelGain = this.buffer = this.bytes = null;
  }
}
