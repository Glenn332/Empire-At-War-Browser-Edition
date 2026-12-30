import { atlasLayer, pictureLayer, iconSource } from '../icons.js';
import { releaseCanvas } from '../canvasrelease.js';

// Pictures in a zoomed box drawn the way the engine draws them: sampled once from the atlas (or a loose texture, or
// the pieces of a joined button) at the device pixels their quad covers, into one picture the size of the box's
// painted rectangle, so the page shows it one to one instead of stretching the art from its own size. A plain box under
// zoom is painted at its layout rectangle with both edges rounded to whole device pixels (checked with one-pixel dots
// in the battle encyclopedia); a box with a transform is not, so those are left alone.
//
// Covers an <img>'s picture, a box's background layers (sized `100% 100%` or `contain`) and the state variables the
// dialogs swap on hover and press (--up, --over, --down, --off, --on). Anything not registered (icons.js iconSource,
// registerPicture) is left as it is.

const STATE_VARS = ['--up', '--over', '--down', '--off', '--on'];
const CACHE_LIMIT = 1024;
const cache = new Map();
const urlsIn = value => [...String(value || '').matchAll(/url\(\s*"?(.*?)"?\s*\)/g)].map(m => m[1]);

function drawLook(ctx, look, x, y, w, h) {
  if (look.joined) {
    const kx = w / look.w;
    for (const piece of look.joined) if (piece.w > 0) drawLook(ctx, piece.look, x + piece.x * kx, y, piece.w * kx, h);
    return;
  }
  const tint = look.tint ? [...look.tint, 1] : null,
    layer = look.data
      ? pictureLayer(look.data, x, y, w, h, tint)
      : look.canvas
        ? pictureLayer(look.canvas, x, y, w, h, tint)
        : atlasLayer(look.name, x, y, w, h, tint);
  if (!layer) return;
  if (look.additive) {
    // as iconAdditiveUrl shows it: the brightest channel becomes the alpha
    const g = layer.canvas.getContext('2d'),
      px = g.getImageData(0, 0, layer.canvas.width, layer.canvas.height),
      d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = Math.max(d[i], d[i + 1], d[i + 2]);
      if (a <= 0) d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
      else [d[i], d[i + 1], d[i + 2], d[i + 3]] = [(d[i] * 255) / a, (d[i + 1] * 255) / a, (d[i + 2] * 255) / a, a];
    }
    g.putImageData(px, 0, 0);
  }
  ctx.drawImage(layer.canvas, layer.x, layer.y);
  releaseCanvas(layer.canvas);
}

function natural(look) {
  if (look.joined) return { w: look.w, h: look.h };
  if (look.data) return { w: look.data.width, h: look.data.height };
  if (look.canvas) return { w: look.canvas.width, h: look.canvas.height };
  return look.w ? look : null;
}

function rectKey(r, pr) {
  const dx = r.left * pr,
    dy = r.top * pr,
    w = r.width * pr,
    h = r.height * pr,
    X0 = Math.round(dx),
    Y0 = Math.round(dy),
    cw = Math.round(dx + w) - X0,
    ch = Math.round(dy + h) - Y0;
  if (cw <= 0 || ch <= 0 || cw * ch > 4e6) return null;
  return `${(dx - X0).toFixed(3)}|${(dy - Y0).toFixed(3)}|${w.toFixed(3)}|${h.toFixed(3)}|${cw}|${ch}`;
}

// One picture for the painted rectangle of `r` (page pixels) holding `layers` ([look, size] with the top layer first).
function render(layers, r, pr, rk = rectKey(r, pr)) {
  if (!rk) return null;
  const dx = r.left * pr,
    dy = r.top * pr,
    w = r.width * pr,
    h = r.height * pr,
    X0 = Math.round(dx),
    Y0 = Math.round(dy),
    cw = Math.round(dx + w) - X0,
    key = layers.map(([, size, url]) => url + ' ' + size).join(',') + '|' + rk;
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const ch = Math.round(dy + h) - Y0;
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch;
  const ctx = cv.getContext('2d');
  for (let i = layers.length - 1; i >= 0; i--) {
    const [look, size] = layers[i];
    let [qx, qy, qw, qh] = [dx - X0, dy - Y0, w, h];
    // repeated across, each tile drawn at its own place ('tile:' and the tile's width in device pixels)
    if (size.startsWith('tile:')) {
      const tw = parseFloat(size.slice(5));
      if (tw > 0.5) for (let x = qx; x < cw; x += tw) drawLook(ctx, look, x, qy, tw, qh);
      continue;
    }
    const a = size === 'contain' && natural(look);
    if (a?.w && a?.h) {
      const k = Math.min(w / a.w, h / a.h);
      [qw, qh] = [a.w * k, a.h * k];
      [qx, qy] = [qx + (w - qw) / 2, qy + (h - qh) / 2];
    }
    drawLook(ctx, look, qx, qy, qw, qh);
  }
  const url = cv.toDataURL();
  releaseCanvas(cv);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, url);
  return url;
}

const okSize = size => size === '100% 100%' || size === 'contain';

// The size a state variable's picture is drawn at: its own `/ size` if it carries one, else the box's.
function varSize(value, cs, own = false) {
  // a data URL has slashes of its own
  const m = /\/\s*([^,]*?)\s*(?:no-repeat|repeat|$)/.exec(String(value).replace(/url\([^)]*\)/g, 'url()'));
  return (m ? m[1] : own ? '100% 100%' : cs.backgroundSize).trim().replace(/\s+/g, ' ');
}

export function snapPictures(root, pr = devicePixelRatio || 1) {
  if (!root?.isConnected) return;
  // a scaled (transformed) root is drawn as a group and filtered again anyway: nothing in it can be one to one
  for (let e = root; e && e !== document.documentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.transform !== 'none' || cs.translate !== 'none' || cs.scale !== 'none') return;
  }
  // boxes under a transformed box are painted in its space, not on the device pixel grid
  const moved = new Set();
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (moved.has(el.parentElement)) {
      moved.add(el);
      continue;
    }
    const cs = getComputedStyle(el);
    if (cs.transform !== 'none' || cs.translate !== 'none' || cs.scale !== 'none') {
      moved.add(el);
      continue;
    }
    if (cs.display === 'none') continue;
    let r = null;
    const rect = () => (r ||= el.getBoundingClientRect());
    // an <img>
    if (el.tagName === 'IMG') {
      const now = el.getAttribute('src');
      if (now !== el._picSnapped) el._picSource = now;
      const look = iconSource(el._picSource);
      if (look && rect().width > 0 && rect().height > 0) {
        const box = rect(),
          rk = rectKey(box, pr);
        if (!rk) continue;
        const sk = `img|${el._picSource}|${rk}|${pr}`;
        if (now === el._picSnapped && el._snapKey === sk) continue;
        const url = render([[look, '100% 100%', el._picSource]], box, pr, rk);
        if (url && now !== url) el.src = url;
        if (url) {
          el._picSnapped = url;
          el._snapKey = sk;
        }
      }
      continue;
    }
    // the state variables a dialog control swaps on hover and press
    let states = false;
    // a box may name more of its variables whose pictures cover it (el._snapVars)
    for (const name of el._snapVars ? [...STATE_VARS, ...el._snapVars] : STATE_VARS) {
      const now = el.style.getPropertyValue(name);
      if (!now) continue;
      states = true;
      const snapped = (el._varSnapped ||= {}),
        source = (el._varSource ||= {}),
        varKeys = (el._varSnapKeys ||= {});
      if (now !== snapped[name]) source[name] = now;
      const urls = urlsIn(source[name]),
        size = varSize(source[name], cs, !!el._snapVars?.includes(name)),
        look = urls.length === 1 && iconSource(urls[0]);
      if (!look || !okSize(size) || !(rect().width > 0) || !(rect().height > 0)) continue;
      const box = rect(),
        rk = rectKey(box, pr);
      if (!rk) continue;
      const sk = `var|${urls[0]}|${size}|${rk}|${pr}`;
      if (now === snapped[name] && varKeys[name] === sk) continue;
      const url = render([[look, size, urls[0]]], box, pr, rk);
      if (!url) continue;
      const next = source[name].replace(urls[0], url);
      if (now !== next) el.style.setProperty(name, next);
      snapped[name] = next;
      varKeys[name] = sk;
    }
    // a box's own background (not one drawn through the state variables: an inline picture would beat :hover)
    if (states) continue;
    const now = el.style.backgroundImage;
    if (now !== el._bgSnapped) el._bgSource = null;
    const source = el._bgSource || cs.backgroundImage;
    if (!source || source === 'none') continue;
    const urls = urlsIn(source),
      looks = urls.map(iconSource);
    if (!urls.length || looks.some(l => !l)) continue;
    const sizes = cs.backgroundSize.split(',').map(v => v.trim());
    if (el._bgSizes) sizes.splice(0, sizes.length, ...el._bgSizes);
    // tiled across (a progress bar's middle): drawn tile by tile over the box, or over el._tileSpan (page units at
    // zoom 1) for a fill that grows from the left
    const tile =
      el._bgTile ||
      (looks.length === 1 &&
        /^repeat-x|^repeat no-repeat/.test(cs.backgroundRepeat) &&
        parseFloat(cs.backgroundPositionX) === 0 &&
        /^([\d.]+)px (?:100%|auto)$/.exec(sizes[0]) && { w: parseFloat(sizes[0]) });
    if (tile && rect().height > 0) {
      const z = el.currentCSSZoom || 1,
        r = rect(),
        w = (el._tileSpan ?? r.width / z) * z;
      if (!(w > 0)) continue;
      const tr = { left: r.left, top: r.top, width: w, height: r.height },
        rk = rectKey(tr, pr);
      if (!rk) continue;
      const sk = `tile|${urls[0]}|${tile.w}|${z}|${pr}|${rk}`;
      if (
        now === el._bgSnapped &&
        el._snapKey === sk &&
        el.style.backgroundSize === el._snapSize &&
        el.style.backgroundRepeat === 'no-repeat'
      )
        continue;
      const url = render([[looks[0], 'tile:' + tile.w * z * pr, urls[0]]], tr, pr, rk);
      if (!url) continue;
      el._bgTile = tile;
      el._bgSource = source;
      const next = `url("${url}")`,
        size = (Math.round((r.left + w) * pr) - Math.round(r.left * pr)) / (pr * z) + 'px 100%';
      if (el.style.backgroundImage !== next) el.style.backgroundImage = next;
      if (el.style.backgroundSize !== size) el.style.backgroundSize = size;
      if (el.style.backgroundRepeat !== 'no-repeat') el.style.backgroundRepeat = 'no-repeat';
      el._bgSnapped = el.style.backgroundImage;
      el._snapSize = el.style.backgroundSize;
      el._snapKey = sk;
      continue;
    }
    // a bar's fill: its picture as wide as the whole bar from the left, cut off by the box's own width
    const bar = sizes.length === 1 && looks.length === 1 && /^([\d.]+)px (?:100%|auto)$/.exec(sizes[0]);
    if (bar && parseFloat(cs.backgroundPositionX) === 0 && rect().height > 0) {
      const z = el.currentCSSZoom || 1,
        r = rect(),
        w = parseFloat(bar[1]) * z,
        br = { left: r.left, top: r.top, width: w, height: r.height },
        rk = rectKey(br, pr);
      if (!rk) continue;
      const sk = `bar|${urls[0]}|${bar[1]}|${z}|${pr}|${rk}`;
      if (now === el._bgSnapped && el._snapKey === sk && el.style.backgroundSize === el._snapSize) continue;
      const url = render([[looks[0], '100% 100%', urls[0]]], br, pr, rk);
      if (!url) continue;
      el._bgSource = source;
      el._bgSizes = sizes;
      const next = `url("${url}")`,
        size = (Math.round((r.left + w) * pr) - Math.round(r.left * pr)) / (pr * z) + 'px 100%';
      if (el.style.backgroundImage !== next) el.style.backgroundImage = next;
      if (el.style.backgroundSize !== size) el.style.backgroundSize = size;
      el._bgSnapped = el.style.backgroundImage;
      el._snapSize = el.style.backgroundSize;
      el._snapKey = sk;
      continue;
    }
    if (sizes.some(v => !okSize(v)) || !(rect().width > 0) || !(rect().height > 0)) continue;
    const box = rect(),
      rk = rectKey(box, pr);
    if (!rk) continue;
    const sk = `bg|${urls.map((u, i) => u + ' ' + (sizes[i] || sizes[0])).join(',')}|${rk}|${pr}`;
    if (now === el._bgSnapped && el._snapKey === sk && el.style.backgroundSize === el._snapSize) continue;
    const url = render(
      looks.map((look, i) => [look, sizes[i] || sizes[0], urls[i]]),
      box,
      pr,
      rk
    );
    if (!url) continue;
    el._bgSource = source;
    el._bgSizes = sizes;
    const next = `url("${url}")`;
    if (el.style.backgroundImage !== next) {
      el.style.backgroundImage = next;
      el.style.backgroundSize = '100% 100%';
    }
    el._bgSnapped = el.style.backgroundImage;
    el._snapSize = el.style.backgroundSize;
    el._snapKey = sk;
  }
}

// Snaps a root's pictures on the next frame, and again whenever a box in it changes style or shows.
export function watchPictures(root) {
  let frame = 0,
    snapping = false,
    observer = null;
  const queue = () => {
    if (frame || snapping) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      snapping = true;
      try {
        snapPictures(root);
        observer?.takeRecords();
      } finally {
        snapping = false;
      }
    });
  };
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(queue);
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'hidden', 'class', 'src'] });
  }
  queue.disconnect = () => {
    observer?.disconnect();
    observer = null;
    if (frame) {
      globalThis.cancelAnimationFrame?.(frame);
      frame = 0;
    }
  };
  queue();
  return queue;
}
