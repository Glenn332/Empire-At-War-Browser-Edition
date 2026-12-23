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
const HIT_EVERY = 125;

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

// A soft tick for a hit on an enemy (duller on shields), a low thump for a kill. Made here, so every game and mod has it.
export class HitSound {
  constructor(audio) {
    this.audio = audio;
    this.last = 0;
  }

  play(kind, now = performance.now()) {
    const kill = kind === 'kill',
      loud = SF_PREFS.hitSound * (this.audio?.sfxVolume ?? 0.7),
      ac = this.audio?.ctx;
    if (!(loud > 0) || ac?.state !== 'running' || (!kill && now - this.last < HIT_EVERY)) return false;
    this.last = now;
    const [from, to, long, peak] = kill ? [150, 58, 0.24, 0.5] : kind === 'shield' ? [620, 480, 0.045, 0.07] : [1350, 900, 0.035, 0.09],
      t = ac.currentTime,
      osc = ac.createOscillator(),
      gain = ac.createGain();
    osc.type = kill ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + long);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak * loud, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + long);
    osc.connect(gain);
    gain.connect(this.audio.master || ac.destination);
    osc.start(t);
    osc.stop(t + long + 0.01);
    return true;
  }
}
