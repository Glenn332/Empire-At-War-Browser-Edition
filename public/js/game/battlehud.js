// Canvas paint helpers shared by the Battlefront HUDs drawn on a canvas (space Battlefront, the orbit flight).
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// The same look as the land Battlefront HUD: white text with a dimmed second tone, soft blue for your side,
// coral for the enemy, glass panels that fade out with one light accent line, spaced capitals.
const COL = {
  hud: '#eef3f8',
  text: '#eef3f8',
  dim: 'rgba(225,234,244,0.62)',
  faint: 'rgba(255,255,255,0.14)',
  glass: 'rgba(6,10,16,0.62)',
  foe: '#ff7a64',
  foeHot: '#ff5040',
  foeDim: 'rgba(255,122,100,0.5)',
  ally: '#7cc7ff',
  own: '#7cc7ff',
  warn: '#ffd76a',
  shield: '#6cc8ff',
  hull: '#eef3f8',
  hullLow: '#ff5040'
};
const FONT = 'Bahnschrift, "DIN Alternate", Rajdhani, "Segoe UI", system-ui, sans-serif';
const SHADE = 'rgba(0,0,0,0.85)';

// Spaced capitals with the HUD shadow, the canvas twin of the land HUD's .sh-ui-label.
function label(g, text, x, y, { size = 11, color = COL.dim, align = 'left', spacing = 0.16, weight = 600 } = {}) {
  g.font = `${weight} ${size}px ${FONT}`;
  g.fontStretch = 'semi-condensed';
  g.letterSpacing = `${(size * spacing).toFixed(1)}px`;
  g.textAlign = align;
  g.shadowColor = SHADE;
  g.shadowBlur = 3;
  g.shadowOffsetY = 1;
  g.fillStyle = color;
  const t = String(text).toUpperCase();
  g.fillText(t, align === 'right' ? x + size * spacing : x, y);
  const w = g.measureText(t).width;
  g.letterSpacing = '0px';
  g.shadowColor = 'transparent';
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  return w;
}

// Large tabular numbers (health, tickets, speed).
function bigNum(g, text, x, y, { size = 30, color = COL.text, align = 'left' } = {}) {
  g.font = `600 ${size}px ${FONT}`;
  g.fontStretch = 'normal';
  g.fontVariantNumeric = 'tabular-nums';
  g.textAlign = align;
  g.shadowColor = SHADE;
  g.shadowBlur = 4;
  g.shadowOffsetY = 1;
  g.fillStyle = color;
  g.fillText(String(text), x, y);
  const w = g.measureText(String(text)).width;
  g.shadowColor = 'transparent';
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  return w;
}

// A glass panel that fades out away from its accent edge: 'left' and 'right' carry a 2px light line on that
// edge, 'center' fades both ways, 'top' is a solid card with a light top line.
function glass(g, x, y, w, h, side = 'left') {
  let grad;
  if (side === 'center') {
    grad = g.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, 'rgba(6,10,16,0)');
    grad.addColorStop(0.18, COL.glass);
    grad.addColorStop(0.82, COL.glass);
    grad.addColorStop(1, 'rgba(6,10,16,0)');
  } else if (side === 'top') grad = 'rgba(6,10,16,0.72)';
  else {
    const r = side === 'right';
    grad = g.createLinearGradient(r ? x + w : x, 0, r ? x : x + w, 0);
    grad.addColorStop(0, COL.glass);
    grad.addColorStop(0.7, 'rgba(6,10,16,0.35)');
    grad.addColorStop(1, 'rgba(6,10,16,0)');
  }
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.fillStyle = COL.text;
  if (side === 'left') g.fillRect(x, y, 2, h);
  else if (side === 'right') g.fillRect(x + w - 2, y, 2, h);
  else if (side === 'top') g.fillRect(x, y, w, 2);
}

// A slim meter; `seg` cuts it into that many blocks like the land health bar.
function meter(g, x, y, w, h, f, color = COL.text, seg = 0) {
  f = clamp(f, 0, 1);
  if (!seg) {
    g.fillStyle = COL.faint;
    g.fillRect(x, y, w, h);
    g.fillStyle = color;
    g.fillRect(x, y, w * f, h);
    return;
  }
  const gap = 2,
    bw = (w - gap * (seg - 1)) / seg;
  for (let i = 0; i < seg; i++) {
    const bx = x + i * (bw + gap),
      part = clamp(f * seg - i, 0, 1);
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.fillRect(bx, y, bw, h);
    if (part > 0) {
      g.fillStyle = color;
      g.fillRect(bx, y, bw * part, h);
    }
  }
}

// A key cap and its action, as the land HUD's control tips draw them.
function keyTip(g, key, text, x, y, { size = 12, align = 'center', color = COL.text } = {}) {
  g.font = `600 ${size}px ${FONT}`;
  g.letterSpacing = `${(size * 0.14).toFixed(1)}px`;
  const kw = Math.max(size * 1.6, g.measureText(key.toUpperCase()).width + 10),
    tw = g.measureText(text.toUpperCase()).width,
    total = kw + 10 + tw,
    x0 = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  g.letterSpacing = '0px';
  g.fillStyle = 'rgba(6,10,16,0.55)';
  g.fillRect(x0, y - size - 3, kw, size + 8);
  g.strokeStyle = 'rgba(255,255,255,0.45)';
  g.lineWidth = 1;
  g.strokeRect(x0 + 0.5, y - size - 2.5, kw - 1, size + 7);
  label(g, key, x0 + kw / 2, y, { size, color: COL.text, align: 'center', spacing: 0.08 });
  label(g, text, x0 + kw + 10, y, { size, color, spacing: 0.14 });
}

export { COL, FONT, SHADE, label, bigNum, glass, meter, keyTip };
