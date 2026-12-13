import { iconCanvasRect, iconAtlas, iconOpaque, drawIcon, tintCanvas, cssRgb } from '../icons.js';

// The frame round a hero's (or squadron's) icon over it in a tactical battle, space and land alike: the HUD's
// ST_GRAB_BAR component gives the blank, selected and mouse-over textures, its Scale and the alpha of its Color;
// ST_HEALTH_BAR gives the bar texture whose width the bar under the icon takes.
export function grabBarArt(comps) {
  const grab = comps?.get('ST_GRAB_BAR');
  if (!grab) return null;
  const texture = key => (grab.val(key) || '').trim().split(/\s+/).filter(Boolean)[0] || '';
  const rgba = (grab.val('Color') || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number),
    healthBar = comps.get('ST_HEALTH_BAR');
  const health = healthBar && iconCanvasRect((healthBar.val('Bar_Texture_Name') || '').trim().split(/\s+/)[0] || '');
  return {
    blank: iconCanvasRect(texture('Blank_Texture_Name')),
    selected: iconCanvasRect(texture('Selected_Texture_Name')),
    over: iconCanvasRect(texture('Mouse_Over_Texture_Name')),
    lit: new Set(
      ['Blank_Texture_Name', 'Selected_Texture_Name', 'Mouse_Over_Texture_Name'].filter(key => iconOpaque(texture(key))).map(key => key[0])
    ),
    scale: grab.num('Scale', 1),
    alpha: rgba.length >= 4 && Number.isFinite(rgba[3]) ? rgba[3] / 255 : 1,
    health,
    healthScale: healthBar ? healthBar.num('Scale', 1) : 1
  };
}

// The icon's size on screen: the blank frame's width at its Scale, at the HUD's 1024x768 scale.
export function grabIconSize(bar, hudScale) {
  return bar && bar.blank ? Math.max(16, Math.round(bar.blank.w * bar.scale * hudScale)) : 0;
}

export function grabHealthWidth(bar, hudScale) {
  return bar && bar.health ? Math.max(10, Math.round(bar.health.w * bar.healthScale * hudScale)) : 0;
}

export const ICON_MODE = { plain: 0, hovered: 1, selected: 2 };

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
    if (stamp) return stamp;
    stamp = paintGrabIcon(bar, rect, color, size, mode, alpha, pad);
    if (this.stamps.size > 400) {
      this.stamps.clear();
      this.generation++;
    }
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
    const tint = document.createElement('canvas');
    tint.width = tint.height = Math.ceil(side * pixelRatio);
    const tintContext = tint.getContext('2d');
    tintContext.scale(pixelRatio, pixelRatio);
    art(r, 0, 0, side, side, tintContext);
    tintCanvas(tintContext, tint.width, tint.height, cssRgb(tintContext, color));
    context.drawImage(tint, pad + inset, pad + inset, side, side);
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
