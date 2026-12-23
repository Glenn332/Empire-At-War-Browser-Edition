// The pilot's warning that an enemy Hero's ability is on them (sfheroabilities.js heroThreat): what it is, how long, and
// what to do about it, above the reticle; and what it does to the view. Drawing only.

// What gets a pilot out of each.
const WAY_OUT = {
  HARMONIC_BOMB: 'TURN AWAY',
  CORRUPT_SYSTEMS: 'GET BEHIND IT',
  LUCKY_SHOT: 'TURN HARD',
  SF_TRACTOR: 'GET BEHIND IT',
  SF_FOCUS: 'TURN HARD',
  SF_BUZZ: 'BOOST TO THROW THEM OFF'
};
const TINT = { HARMONIC_BOMB: '120, 190, 255', CORRUPT_SYSTEMS: '70, 255, 110', LUCKY_SHOT: '255, 90, 70', SF_TRACTOR: '110, 190, 255', SF_FOCUS: '255, 150, 60', SF_BUZZ: '255, 150, 60' };

export const heroWarning = t => (WAY_OUT[t?.kind] ? [t.far != null ? `${t.label} · ${t.far}m` : t.label, WAY_OUT[t.kind]] : null);

const noise = n => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export function drawHeroThreat(ctx, t, { width, height, scale = 1, now = 0, label = true, high = false, font = 'sans-serif' }) {
  const text = heroWarning(t);
  if (!text) return;
  const cx = width / 2,
    cy = height / 2,
    rgb = TINT[t.kind];
  ctx.save();
  if (t.kind === 'CORRUPT_SYSTEMS') {
    // (the instruments break up: torn bars at the sides of the view, the middle left clear)
    const slot = Math.floor(now * 14);
    for (let i = 0; i < 16; i++) {
      if (noise(slot + i * 3.1) < 0.4) continue;
      const side = i % 2,
        w = width * (0.03 + 0.13 * noise(slot * 1.7 + i)),
        h = scale * (1.5 + 7 * noise(i + slot * 0.3));
      ctx.fillStyle = `rgba(${rgb}, ${(0.1 + 0.3 * noise(slot + i * 7)).toFixed(3)})`;
      ctx.fillRect(side ? width - w : 0, height * noise(slot * 2.3 + i * 5.7), w, h);
    }
  } else if (t.kind === 'SF_TRACTOR' || t.kind === 'SF_BUZZ') {
    const g = ctx.createRadialGradient(cx, cy, Math.min(width, height) * 0.45, cx, cy, Math.max(width, height) * 0.7);
    g.addColorStop(0, `rgba(${rgb}, 0)`);
    g.addColorStop(1, `rgba(${rgb}, ${(0.16 + 0.07 * Math.sin(now * 11)).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }
  if (label) {
    const pulse = 0.78 + 0.22 * Math.sin(now * 10);
    ctx.font = `bold ${Math.round(13 * scale)}px ${font}`;
    const w = Math.max(ctx.measureText(text[0]).width, ctx.measureText(text[1]).width) + 34 * scale,
      h = 40 * scale,
      x = cx - w / 2,
      y = Math.max(46 * scale, cy - (high ? 212 : 172) * scale); // (over an incoming missile's warning, and the battlefield edge's)
    ctx.fillStyle = 'rgba(10, 12, 18, 0.72)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = `rgba(${rgb}, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 1.4 * scale;
    ctx.strokeRect(x, y, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(${rgb}, ${pulse.toFixed(3)})`;
    ctx.fillText(text[0], cx, y + 17 * scale);
    ctx.fillStyle = '#eef6ff';
    ctx.font = `bold ${Math.round(11.5 * scale)}px ${font}`;
    ctx.fillText(text[1], cx, y + 33 * scale);
  }
  ctx.restore();
}
