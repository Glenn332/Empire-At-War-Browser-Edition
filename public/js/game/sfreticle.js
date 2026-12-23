// What the pilot reads round the reticle without looking away from the aim: the craft's own shields and hull, and where
// the enemy on its tail is. Also the sound of the pilot's own hits.
import { SF_PREFS } from './sfprefs.js';
import { shieldsJammed } from './sfion.js';

const TICKS = 10,
  // how long the bars stay up after a change, and how long they take to fade (ms)
  STAY = 3000,
  FADE = 500,
  // below this share of the hull they stay up
  HURT = 0.5;
// The tail mark: from how far off an enemy on the tail is marked (as ui.js counts one), and how close is as near as it gets.
const TAIL = { far: 520, near: 140 };
// How long the words stand beside the mark, the first time in a battle that one comes up (ms).
const TAIL_WORDS = 2600;

const share = (v, most) => (most > 0 ? Math.max(0, Math.min(1, (v || 0) / most)) : 0);

function ticks(ctx, x, y, w, h, full, color, alpha) {
  const gap = w / TICKS,
    on = Math.ceil(full * TICKS - 1e-6);
  for (let i = 0; i < TICKS; i++) {
    ctx.fillStyle = i < on ? color : 'rgba(10, 14, 18, 0.6)';
    ctx.globalAlpha = i < on ? alpha : alpha * 0.7;
    ctx.fillRect(x + i * gap, y, gap - 1.5, h);
  }
}

// Shields over hull, under the reticle, while either has just changed or the hull is low. `memo` is kept by the caller.
export function drawHealthTicks(ctx, memo, fighter, { cx, cy, scale, now }) {
  const shields = fighter.maxShield > 0 ? (shieldsJammed(fighter) ? 0 : share(fighter.shield, fighter.maxShield)) : null,
    hull = share(fighter.health, fighter.maxHealth);
  if (memo.id !== fighter.id) {
    memo.id = fighter.id;
    memo.until = 0;
  } else if (Math.abs(hull - memo.hull) > 0.002 || Math.abs((shields ?? 0) - memo.shields) > 0.002) memo.until = now + STAY + FADE;
  memo.hull = hull;
  memo.shields = shields ?? 0;
  const alpha = hull < HURT ? 0.9 : 0.9 * Math.max(0, Math.min(1, (memo.until - now) / FADE));
  if (alpha < 0.02) return;
  const w = 88 * scale,
    h = 4.6 * scale,
    x = cx - w / 2,
    y = cy + 54 * scale;
  ctx.save();
  if (shields !== null) ticks(ctx, x, y, w, h, shields, '#4bc3f7', alpha);
  ticks(ctx, x, y + 7.5 * scale, w, h, hull, hull < 0.3 ? '#ff5a47' : '#6be888', alpha);
  ctx.restore();
}

// An amber mark outside the reticle's ring on the side the enemy on the tail is, growing as it closes in. `threat` is
// where it is ({ x, y, z, d }) and `at` that place in the camera's own axes.
export function drawTailMark(ctx, memo, threat, at, { cx, cy, scale, now, font, clear }) {
  // (one ahead of the view is there to be seen)
  if (at.z < -0.7 * threat.d) return;
  const near = Math.max(0, Math.min(1, (TAIL.far - threat.d) / (TAIL.far - TAIL.near))),
    size = (7 + 8 * near) * scale,
    side = Math.hypot(at.x, at.y),
    // (dead astern: below)
    ang = side > 0.05 * threat.d ? Math.atan2(-at.y, at.x) : Math.PI / 2,
    pulse = 0.72 + 0.28 * Math.sin(now * (0.008 + 0.01 * near));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.translate(74 * scale, 0);
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.45, -size * 0.95);
  ctx.lineTo(0, 0);
  ctx.lineTo(-size * 0.45, size * 0.95);
  ctx.closePath();
  ctx.fillStyle = `rgba(255, 168, 52, ${pulse.toFixed(2)})`;
  ctx.strokeStyle = 'rgba(30, 14, 2, 0.8)';
  ctx.lineWidth = 1.2;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  memo.words ||= now + TAIL_WORDS;
  if (!clear || now > memo.words) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `bold ${Math.round(11 * scale)}px ${font}`;
  ctx.globalAlpha = Math.min(1, (memo.words - now) / FADE);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.fillText('ENEMY ON YOUR SIX', cx + 1, cy - 92 * scale + 1);
  ctx.fillStyle = '#ffd07a';
  ctx.fillText('ENEMY ON YOUR SIX', cx, cy - 92 * scale);
  ctx.restore();
}

// The sound of the pilot's own hits (never an AI's, nor another pilot's), so a hit is known by ear alone: a glassy tick on
// shields, a dry knock on the hull, a heavy knock for a torpedo or missile, and a crack with a low thump after it for a
// kill. Made here, so every game and mod has it. Each is a few short layers:
//   [wave ('noise': a band of noise), pitch from, pitch to (Hz), when it starts, how long it lasts (s), how loud]
export const HIT_CUES = {
  shield: [
    ['sine', 2350, 1800, 0, 0.07, 0.17],
    ['sine', 3500, 2700, 0, 0.045, 0.08]
  ],
  hull: [
    ['triangle', 1500, 620, 0, 0.04, 0.34],
    ['noise', 3200, 2400, 0, 0.022, 0.3]
  ],
  torpedo: [
    ['noise', 1500, 500, 0, 0.09, 0.5],
    ['triangle', 420, 140, 0, 0.13, 0.5],
    ['sine', 120, 52, 0.01, 0.26, 0.7]
  ],
  kill: [
    ['noise', 2600, 1200, 0, 0.05, 0.45],
    ['triangle', 980, 300, 0, 0.07, 0.4],
    ['sine', 150, 55, 0.07, 0.3, 0.8]
  ]
};
// Under rapid fire: a tick at most every HIT_EVERY ms, each softer than the last down to RUN_LOW while hits keep coming
// within RUN_GAP ms of one another, and none at quite the same pitch.
const HIT_EVERY = 125,
  RUN_GAP = 450,
  RUN_STEP = 0.9,
  RUN_LOW = 0.6,
  DRIFT = 0.05;

export class HitSound {
  constructor(audio) {
    this.audio = audio;
    this.last = -Infinity;
    this.run = 1;
    this.noise = null;
  }

  play(kind, now = performance.now()) {
    const cue = HIT_CUES[kind] || HIT_CUES.hull,
      tick = kind !== 'kill' && kind !== 'torpedo',
      vol = SF_PREFS.hitSound * (this.audio?.sfxVolume ?? 0.7),
      ac = this.audio?.ctx;
    if (!(vol > 0) || ac?.state !== 'running' || (tick && now - this.last < HIT_EVERY)) return false;
    this.run = tick && now - this.last < RUN_GAP ? Math.max(RUN_LOW, this.run * RUN_STEP) : 1;
    this.last = now;
    const pitch = tick ? 1 + DRIFT * (Math.random() * 2 - 1) : 1;
    for (const layer of cue) this.layer(ac, layer, vol * this.run, pitch);
    return true;
  }

  layer(ac, [wave, from, to, wait, long, loud], vol, pitch) {
    const t = ac.currentTime + wait,
      gain = ac.createGain();
    let src, tone;
    if (wave === 'noise') {
      src = ac.createBufferSource();
      src.buffer = this.noise ||= hiss(ac);
      const band = ac.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 1.2;
      tone = band.frequency;
      src.connect(band);
      band.connect(gain);
    } else {
      src = ac.createOscillator();
      src.type = wave;
      tone = src.frequency;
      src.connect(gain);
    }
    tone.setValueAtTime(from * pitch, t);
    tone.exponentialRampToValueAtTime(to * pitch, t + long);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(loud * vol, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + long);
    gain.connect(this.audio.master || ac.destination);
    src.start(t);
    src.stop(t + long + 0.01);
  }
}

function hiss(ac) {
  const n = Math.ceil(ac.sampleRate * 0.12),
    buf = ac.createBuffer(1, n, ac.sampleRate),
    d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
