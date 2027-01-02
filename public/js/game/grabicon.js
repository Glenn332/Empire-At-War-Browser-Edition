import { iconCanvasRect, iconAtlas, iconOpaque, drawIcon, tintedPiece, cssRgb } from '../icons.js';

// Resolve the full set of squadron bar textures once when loading the HUD.
export function squadronHealthArt(component, lookup = iconCanvasRect) {
  if (!component) return null;
  const textures = key => component.val(key).split(/[\s,]+/).filter(Boolean).map(lookup);
  const backgrounds = textures('Bar_Texture_Name'),
    overlays = textures('Bar_Overlay_Name'),
    lastLevel = (backgrounds.length || overlays.length) - 1,
    size = backgrounds[0] || overlays[0];
  if (!size) return null;
  const [offsetX, offsetY] = component.val('Offset').split(/[\s,]+/).map(Number);
  return {
    backgrounds,
    overlays,
    lastLevel,
    maximum: component.num('Max_Bar_Level', lastLevel),
    smooth: /^(true|yes|1)$/i.test(component.val('Smooth_Bar')),
    offsetX: offsetX || 0,
    offsetY: offsetY || 0,
    scale: component.num('Scale', 1),
    width: size.w
  };
}

const healthSpriteCache = new WeakMap();

function healthSprite(atlas, texture) {
  if (!atlas || typeof document === 'undefined' || !Number.isFinite(texture.x) || !Number.isFinite(texture.y)) return null;
  let map = healthSpriteCache.get(atlas);
  if (!map) {
    map = new Map();
    healthSpriteCache.set(atlas, map);
  }
  const key = `${texture.x},${texture.y},${texture.w},${texture.h}`;
  let sprite = map.get(key);
  if (!sprite) {
    sprite = document.createElement('canvas');
    sprite.width = texture.w;
    sprite.height = texture.h;
    sprite.getContext('2d').drawImage(atlas, texture.x, texture.y, texture.w, texture.h, 0, 0, texture.w, texture.h);
    map.set(key, sprite);
  }
  return sprite;
}

function drawHealthLayer(context, atlas, texture, x, y, scale, fraction) {
  if (!texture || !fraction) return;
  const width = texture.w * scale,
    height = texture.h * scale,
    sprite = healthSprite(atlas, texture);
  if (sprite) context.drawImage(sprite, 0, 0, texture.w, texture.h, x - width / 2, y - height / 2, width * fraction, height);
  else context.drawImage(atlas, texture.x, texture.y, texture.w, texture.h, x - width / 2, y - height / 2, width * fraction, height);
}

// A picture for a context of pixelRatio pixels a unit, width by height units in size, painted once.
function paintOnce(width, height, pixelRatio, paint) {
  const picture = document.createElement('canvas');
  picture.width = width * pixelRatio;
  picture.height = height * pixelRatio;
  const context = picture.getContext('2d');
  context.scale(pixelRatio, pixelRatio);
  paint(context);
  return picture;
}

// Whether what is painted for one place looks the same at every other place a whole number of units away.
const fallsOnPixels = pixelRatio => pixelRatio > 0 && Number.isInteger(pixelRatio) && typeof document !== 'undefined';

// The bar of one level with both its layers in one picture. Every bar on screen falls on the same part of a pixel (the
// icons stand at whole places), so the picture is the same for all of them and is drawn without any scaling.
function keptBar(atlas, health, level, scale, offsetX, offsetY, pixelRatio) {
  const isSame = (a, b) => Math.abs(a - b) < 1e-6;
  let kept = health.kept;
  if (!kept || kept.atlas !== atlas || kept.scale !== scale || kept.pixelRatio !== pixelRatio || !isSame(kept.offsetX, offsetX) || !isSame(kept.offsetY, offsetY))
    kept = health.kept = { atlas, scale, pixelRatio, offsetX, offsetY, bars: [] };
  return (kept.bars[level] ||= (() => {
    const layers = [health.backgrounds[level], health.overlays[level]].filter(Boolean),
      left = Math.max(...layers.map(layer => (layer.w * scale) / 2)),
      top = Math.max(...layers.map(layer => (layer.h * scale) / 2)),
      x = Math.ceil(left - offsetX) + 1,
      y = Math.ceil(top - offsetY) + 1,
      width = x + Math.ceil(left + offsetX) + 1,
      height = y + Math.ceil(top + offsetY) + 1;
    return { x, y, width, height, picture: paintOnce(width, height, pixelRatio, context => drawBarLayers(context, atlas, health, level, scale, x + offsetX, y + offsetY)) };
  })());
}

// An atlas piece at a size on screen, for places at whole units.
export function drawPieceAt(context, atlas, piece, x, y, width, height, pixelRatio, kept) {
  if (!fallsOnPixels(pixelRatio)) {
    context.drawImage(atlas, piece.x, piece.y, piece.w, piece.h, x, y, width, height);
    return;
  }
  const key = width * 4096 + height;
  if (kept.atlas !== atlas || kept.pixelRatio !== pixelRatio) Object.assign(kept, { atlas, pixelRatio, pictures: new Map() });
  let picture = kept.pictures.get(key);
  if (!picture) {
    picture = paintOnce(width, height, pixelRatio, own => own.drawImage(atlas, piece.x, piece.y, piece.w, piece.h, 0, 0, width, height));
    kept.pictures.set(key, picture);
  }
  context.drawImage(picture, x, y, width, height);
}

// pixelRatio: how many pixels the context has a unit, when that is known.
export function drawSquadronHealth(context, atlas, health, centerX, centerY, hudScale, fraction, pixelRatio = 0) {
  const level = Math.max(0, Math.min(health.lastLevel, Math.ceil(fraction * health.maximum))),
    scale = health.scale * hudScale;
  if (!fallsOnPixels(pixelRatio) || !(health.backgrounds[level] || health.overlays[level])) {
    drawBarLayers(context, atlas, health, level, scale, centerX, centerY);
    return;
  }
  // (never split at a round part of a pixel, where two bars could fall to different sides)
  const column = Math.round(centerX - 0.123),
    row = Math.round(centerY - 0.123),
    bar = keptBar(atlas, health, level, scale, centerX - column, centerY - row, pixelRatio);
  context.drawImage(bar.picture, column - bar.x, row - bar.y, bar.width, bar.height);
}

// Smooth_Bar shortens the chosen overlay from the right, keeping its left edge fixed.
function drawBarLayers(context, atlas, health, level, scale, centerX, centerY) {
  const fill = health.smooth && health.lastLevel ? level / health.lastLevel : 1;
  drawHealthLayer(context, atlas, health.backgrounds[level], centerX, centerY, scale, 1);
  drawHealthLayer(context, atlas, health.overlays[level], centerX, centerY, scale, fill);
}

// The frame round a hero's (or squadron's) icon over it in a tactical battle, space and land alike: the HUD's
// ST_GRAB_BAR component gives the blank, selected and mouse-over textures, its Scale and the alpha of its Color;
// ST_HEALTH_BAR supplies the squadron bar below it.
export function grabBarArt(comps) {
  const grab = comps?.get('ST_GRAB_BAR');
  if (!grab) return null;
  const texture = key => (grab.val(key) || '').trim().split(/\s+/).filter(Boolean)[0] || '';
  const rgba = (grab.val('Color') || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
  return {
    blank: iconCanvasRect(texture('Blank_Texture_Name')),
    selected: iconCanvasRect(texture('Selected_Texture_Name')),
    over: iconCanvasRect(texture('Mouse_Over_Texture_Name')),
    lit: new Set(
      ['Blank_Texture_Name', 'Selected_Texture_Name', 'Mouse_Over_Texture_Name'].filter(key => iconOpaque(texture(key))).map(key => key[0])
    ),
    scale: grab.num('Scale', 1),
    alpha: rgba.length >= 4 && Number.isFinite(rgba[3]) ? rgba[3] / 255 : 1,
    health: squadronHealthArt(comps.get('ST_HEALTH_BAR'))
  };
}

// The icon's size on screen: the blank frame's width at its Scale, at the HUD's 1024x768 scale.
export function grabIconSize(bar, hudScale) {
  return bar && bar.blank ? Math.max(16, Math.round(bar.blank.w * bar.scale * hudScale)) : 0;
}

export function grabHealthWidth(bar, hudScale) {
  return bar && bar.health ? Math.max(10, Math.round(bar.health.width * bar.health.scale * hudScale)) : 0;
}

export const ICON_MODE = { plain: 0, hovered: 1, selected: 2 };

const STAMP_CACHE_LIMIT = 1024;

// One icon in its frame, tinted the owner's colour, drawn once per look and kept. `pad` is the margin round the
// icon the hover and selection art may spill into; draw the stamp at (x - pad, y - pad), size + 2 * pad square.
export class GrabIconStamps {
  constructor() {
    this.stamps = new Map();
    this.generation = 0;
  }

  stamp(bar, name, rect, color, size, mode, alpha, pad) {
    const key = name + '|' + color + '|' + size + '|' + mode + '|' + alpha;
    let stamp = this.stamps.get(key);
    if (stamp) {
      this.stamps.delete(key);
      this.stamps.set(key, stamp);
      return stamp;
    }
    stamp = paintGrabIcon(bar, rect, color, size, mode, alpha, pad);
    if (this.stamps.size >= STAMP_CACHE_LIMIT) this.stamps.delete(this.stamps.keys().next().value);
    this.stamps.set(key, stamp);
    return stamp;
  }
}

function paintGrabIcon(bar, rect, color, size, mode, alpha, pad) {
  const pixelRatio = Math.min(devicePixelRatio, 2),
    dimension = size + pad * 2;
  const stamp = document.createElement('canvas');
  stamp.width = Math.ceil(dimension * pixelRatio);
  stamp.height = Math.ceil(dimension * pixelRatio);
  const context = stamp.getContext('2d');
  context.scale(pixelRatio, pixelRatio);
  const art = (r, x, y, width, height, target = context) => drawIcon(target, iconAtlas(), r.x, r.y, r.w, r.h, x, y, width, height);
  const tinted = (r, inset = 0) => {
    const side = size - inset * 2;
    const piece = tintedPiece(r, cssRgb(context, color));
    if (piece) drawIcon(context, piece, 0, 0, piece.width, piece.height, pad + inset, pad + inset, side, side);
  };
  const lit = r => {
    context.globalCompositeOperation = 'lighter';
    art(r, pad, pad, size, size);
    context.globalCompositeOperation = 'source-over';
  };
  context.globalAlpha = alpha * (bar ? bar.alpha : 1);
  if (bar) {
    if (bar.blank) {
      if (bar.lit.has('B')) lit(bar.blank);
      else tinted(bar.blank);
    }
    tinted(rect, Math.round((size * 7) / 60));
  } else {
    context.fillStyle = 'rgba(4,10,20,0.55)';
    context.fillRect(pad, pad, size, size);
    context.lineWidth = 1.75;
    context.strokeStyle = color;
    context.beginPath();
    context.roundRect(pad - 0.5, pad - 0.5, size + 1, size + 1, 3.5);
    context.stroke();
    art(rect, pad, pad, size, size);
  }
  context.globalAlpha = 1;
  const top = bar && (mode === ICON_MODE.selected ? bar.selected : mode === ICON_MODE.hovered ? bar.over : null);
  if (top && bar.lit.has(mode === ICON_MODE.selected ? 'S' : 'M')) lit(top);
  else if (top) art(top, pad, pad, size, size);
  else if (mode && !bar) {
    context.lineWidth = 3;
    context.strokeStyle = mode === ICON_MODE.selected ? '#ffd421' : color;
    context.beginPath();
    context.roundRect(pad - 1.5, pad - 1.5, size + 3, size + 3, 4.5);
    context.stroke();
  }
  return stamp;
}
