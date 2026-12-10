// Canvas text that stays in the space it is given: it is drawn smaller, down to `min` times its size, and past that it
// is cut short with an ellipsis. Names come from the game's data and from mods, so any length can turn up.

// Sets ctx.font so `text` fits `maxW`, and returns the text to draw.
export function fitText(ctx, text, maxW, size, font, { weight = 'bold', min = 0.78 } = {}) {
  const s = String(text ?? '');
  const wide = k => {
    ctx.font = `${weight} ${Math.max(1, Math.round(size * k * 2) / 2)}px ${font}`;
    return ctx.measureText(s).width;
  };
  const w = wide(1);
  if (w <= maxW) return s;
  // (sizes are rounded to half a pixel, so the first guess can still be a little wide)
  for (let k = Math.max(min, maxW / w); ; k = Math.max(min, k - 0.04)) {
    if (wide(k) <= maxW) return s;
    if (k <= min) break;
  }
  let n = s.length - 1;
  while (n > 0 && ctx.measureText(`${s.slice(0, n).trimEnd()}…`).width > maxW) n--;
  return n > 0 ? `${s.slice(0, n).trimEnd()}…` : '';
}

// Draws `text` at `x`, `y` in the current textAlign, no wider than `maxW`, over a one-pixel shadow if `shadow`.
// Returns the width drawn.
export function drawFit(ctx, text, x, y, maxW, size, font, opts = {}) {
  const s = fitText(ctx, text, maxW, size, font, opts);
  if (!s) return 0;
  if (opts.shadow) {
    const fill = ctx.fillStyle;
    ctx.fillStyle = '#000000';
    ctx.fillText(s, x + 1, y + 1);
    ctx.fillStyle = fill;
  }
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}

// Draws several texts along one row from `x` to `x + w`, with equal gaps, all in one size that fits. Each item is
// { text, color, widest }: `widest` is the longest the text gets, so nothing moves as its numbers change.
// `memo` (an object the caller keeps) holds the size and widths found for the same widest texts and space, so a row
// drawn every frame is measured only when those change; the caller empties it (memo.key = '') when fonts load.
export function drawRow(ctx, items, x, y, w, size, font, gap = 8, memo = null) {
  const room = w - gap * (items.length - 1);
  let widths;
  const key = memo ? `${w}|${size}|${font}|${gap}|${items.map(q => q.widest || q.text).join('\u0001')}` : '';
  if (memo && memo.key === key) {
    ctx.font = memo.font;
    widths = memo.widths;
  } else {
    let f = '';
    for (let k = 1; ; k -= 0.04) {
      ctx.font = f = `bold ${Math.round(size * k * 4) / 4}px ${font}`;
      widths = items.map(q => ctx.measureText(q.widest || q.text).width);
      if (k <= 0.5 || widths.reduce((a, b) => a + b, 0) <= room) break;
    }
    if (memo) {
      memo.key = key;
      memo.font = f;
      memo.widths = widths;
    }
  }
  const space = items.length > 1 ? (w - widths.reduce((a, b) => a + b, 0)) / (items.length - 1) : 0;
  ctx.textAlign = 'left';
  items.forEach((q, i) => {
    ctx.fillStyle = q.color;
    ctx.fillText(q.text, x, y);
    x += widths[i] + space;
  });
}
