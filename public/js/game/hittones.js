// The sounds of a pilot's own hits that a mode makes itself, from <Hit_Sound> in its <Battle_Sounds>: one for each kind of
// hit, put together from short tones. A mode without them has the tones of the game (spaceshooter.js).
const RISE = 0.003;
const SILENT = 0.0001;
const NOISE_LENGTH = 0.5;
const NOISE_WIDTH = 1.2; // how narrow the band of noise is that is heard

export class HitTones {
  constructor(rows, audio) {
    this.rows = new Map(rows.flatMap(row => row.when.map(kind => [kind, row])));
    this.audio = audio;
    this.heardAt = -Infinity;
    this.softness = 1; // of hits that follow each other quickly
    this.noise = null;
  }

  // kind: SHIELD, HULL, TORPEDO or KILL. Returns whether it is heard.
  play(kind, loudness = 1, now = performance.now() / 1000) {
    const row = this.rows.get(kind),
      context = this.audio?.ctx,
      since = now - this.heardAt;
    if (!row || !context || !this.audio.master || since < row.every) return false;
    this.softness = since < row.within ? Math.max(row.softest, this.softness * row.softer) : 1;
    this.heardAt = now;
    const pitch = 1 + row.drift * (Math.random() * 2 - 1),
      volume = loudness * this.softness * (this.audio.sfxVolume ?? 1);
    if (volume > 0) for (const tone of row.tones) this.playTone(context, tone, volume, pitch);
    return true;
  }

  playTone(context, { wave, from, to, after, time, volume }, loudness, pitch) {
    const start = context.currentTime + after,
      gain = context.createGain(),
      { source, frequency } = wave === 'noise' ? this.noiseInto(context, gain) : waveInto(context, gain, wave);
    frequency.setValueAtTime(from * pitch, start);
    frequency.exponentialRampToValueAtTime(to * pitch, start + time);
    gain.gain.setValueAtTime(SILENT, start);
    gain.gain.linearRampToValueAtTime(Math.max(SILENT, volume * loudness), start + Math.min(RISE, time / 2));
    gain.gain.exponentialRampToValueAtTime(SILENT, start + time);
    gain.connect(this.audio.master);
    source.start(start);
    source.stop(start + time + 0.01);
  }

  noiseInto(context, gain) {
    const source = context.createBufferSource(),
      band = context.createBiquadFilter();
    source.buffer = this.noise ||= noiseOf(context);
    source.loop = true;
    band.type = 'bandpass';
    band.Q.value = NOISE_WIDTH;
    source.connect(band);
    band.connect(gain);
    return { source, frequency: band.frequency };
  }
}

function waveInto(context, gain, wave) {
  const source = context.createOscillator();
  source.type = wave;
  source.connect(gain);
  return { source, frequency: source.frequency };
}

function noiseOf(context) {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * NOISE_LENGTH), context.sampleRate),
    samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  return buffer;
}
