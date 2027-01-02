// What the Lua script of a cockpit screen or a flight HUD draws with (see cockpitscreens.js and flighthud.js): a pen on
// one canvas. Colours are text such as
// '#ffb02e' or 'rgba(255, 90, 40, 0.6)'; places are in the canvas's own points, from its top left corner until Move.
import { loadTextureCanvas } from '../dds.js';
import { fontFamily } from '../fonts.js';
import { drawIcon, iconAtlas, iconCanvasRect } from '../icons.js';
import { listed } from './typescripts.js';

const MOST_NUMBERS = 4000;
const LONGEST_TEXT = 120;
const MOST_SAVED = 32;
const MOST_PICTURES = 64;
const FULL = Math.PI * 2;
const FONTS = { FIXED: 'Consolas, monospace', GAME: null };
const num = value => (Number.isFinite(value) ? value : 0);
const size = value => Math.max(0, num(value));
const colour = value => String(value).slice(0, 60);

const pictures = new Map();
let pictureLoader = loadTextureCanvas;

// Lets tests swap how picture files are loaded, and drops any cached ones.
export function setPictureLoader(loader = loadTextureCanvas) {
  pictureLoader = loader;
  pictures.clear();
}

function pictureOf(file) {
  const name = String(file ?? '').trim();
  if (!name || name.includes('..')) return null;
  const key = name.toUpperCase();
  if (pictures.has(key)) return pictures.get(key);
  if (pictures.size >= MOST_PICTURES) return null;
  pictures.set(key, 'loading');
  Promise.resolve()
    .then(() => pictureLoader(name))
    .then(
      image => {
        if (pictures.get(key) === 'loading') pictures.set(key, image && image.width > 0 && image.height > 0 ? image : null);
      },
      () => {
        if (pictures.get(key) === 'loading') pictures.set(key, null);
      }
    );
  return 'loading';
}

// numbers one by one or in tables: Draw_Lines(0, 0, 10, 10) and Draw_Lines({0, 0, 10, 10}) are the same
const flat = values => values.flatMap(value => (value && typeof value === 'object' ? listed(value) : [value])).slice(0, MOST_NUMBERS).map(num);

export class CockpitPen {
  // scale: how many of the canvas's own points one point of the script is
  constructor(context, width, height, scale = 1) {
    this.scale = scale;
    this.context = context;
    this.width = width;
    this.height = height;
    this.saved = 0;
    this.fonts = [];
    this.font = FONTS.FIXED;
    this.weight = 'bold';
    // the part of the canvas that can be drawn on, in its own points; null for all of it
    this.clip = null;
  }

  // Every drawing starts from the same state, whatever the last one left behind.
  begin() {
    const g = this.context;
    this.end();
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.globalAlpha = 1;
    g.lineWidth = 1;
    g.lineCap = g.lineJoin = 'round';
    g.setLineDash([]);
    g.strokeStyle = g.fillStyle = '#ffffff';
    g.letterSpacing = '0px';
    this.font = FONTS.FIXED;
    this.weight = 'bold';
    this.clip = null;
  }

  end() {
    while (this.saved) this.restore();
  }

  restore() {
    if (!this.saved) return;
    this.saved--;
    this.context.restore();
    Object.assign(this, this.fonts.pop());
  }

  path(values) {
    const g = this.context,
      points = flat(values);
    g.beginPath();
    for (let i = 0; i + 1 < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
  }

  blend(gradient, stops) {
    const list = listed(stops);
    for (let i = 0; i + 1 < list.length && i < 24; i += 2) gradient.addColorStop(Math.min(1, size(list[i])), colour(list[i + 1]));
    return gradient;
  }

  setText(height) {
    this.context.font = `${this.weight} ${Math.min(400, size(height ?? 16))}px ${this.font}`;
  }

  // Where a box lies on the canvas, cut off at the part that can be drawn on; null when nothing of it is left.
  boxOnScreen(x, y, width, height) {
    const { a, b, c, d, e, f } = this.context.getTransform(),
      [left, top, wide, high] = [x, y, width, height].map(num),
      corners = [[left, top], [left + wide, top], [left, top + high], [left + wide, top + high]],
      across = corners.map(([px, py]) => (a * px + c * py + e) / this.scale),
      down = corners.map(([px, py]) => (b * px + d * py + f) / this.scale),
      from = this.clip || { x: 0, y: 0, width: this.width, height: this.height },
      box = { x: Math.max(from.x, Math.min(...across)), y: Math.max(from.y, Math.min(...down)) };
    box.width = Math.min(from.x + from.width, Math.max(...across)) - box.x;
    box.height = Math.min(from.y + from.height, Math.max(...down)) - box.y;
    return box.width > 0 && box.height > 0 ? box : null;
  }

  fillWith(style, x, y, width, height) {
    const g = this.context,
      before = g.fillStyle;
    g.fillStyle = style;
    g.fillRect(x, y, width, height);
    g.fillStyle = before;
  }

  functions() {
    const g = this.context;
    return {
      Get_Width: () => this.width,
      Get_Height: () => this.height,
      Clear: color => {
        g.save();
        g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
        g.globalAlpha = 1;
        g.clearRect(0, 0, this.width, this.height);
        if (color !== undefined && color !== null) this.fillWith(colour(color), 0, 0, this.width, this.height);
        g.restore();
      },
      Set_Color: color => {
        g.strokeStyle = g.fillStyle = colour(color);
      },
      Set_Opacity: share => {
        g.globalAlpha = Math.min(1, size(share));
      },
      Set_Line_Width: width => {
        g.lineWidth = Math.max(0.1, num(width));
      },
      Set_Dashes: (on, off) => g.setLineDash(on ? [size(on), size(off ?? on)] : []),
      // what follows changes colour between two heights, with stops {0, '#fff5c8', 1, '#c4962c'}
      Set_Shaded_Color: (top, bottom, stops) => {
        g.strokeStyle = g.fillStyle = this.blend(g.createLinearGradient(0, num(top), 0, num(bottom)), stops);
      },
      Set_Spacing: room => {
        g.letterSpacing = `${Math.min(100, Math.max(-100, num(room)))}px`;
      },
      Set_Font: (name, weight) => {
        const known = String(name).toUpperCase();
        if (!(known in FONTS)) throw new Error(`${name} is no font for a screen (Fixed, Game)`);
        this.font = FONTS[known] || fontFamily('EmpireAtWar-Medium');
        this.weight = /^normal$/i.test(weight) ? 'normal' : 'bold';
      },
      Save: () => {
        if (this.saved >= MOST_SAVED) throw new Error('Save was called too often without Restore');
        this.saved++;
        this.fonts.push({ font: this.font, weight: this.weight, clip: this.clip });
        g.save();
      },
      Restore: () => this.restore(),
      Move: (x, y) => g.translate(num(x), num(y)),
      Turn: angle => g.rotate(num(angle)),
      Stretch: (across, down) => g.scale(num(across), num(down ?? across)),
      // nothing of what follows shows outside this box, until Restore
      Clip_Box: (x, y, width, height) => {
        this.clip = this.boxOnScreen(x, y, width, height) || { x: 0, y: 0, width: 0, height: 0 };
        g.beginPath();
        g.rect(num(x), num(y), num(width), num(height));
        g.clip();
      },
      // a picture of the command bar by its name, as large as fits in the box; false when there is none
      Draw_Icon: (name, x, y, width, height) => {
        const rect = iconCanvasRect(String(name ?? ''));
        if (!rect) return false;
        const fit = Math.min(size(width) / rect.w, size(height) / rect.h),
          wide = rect.w * fit,
          high = rect.h * fit;
        drawIcon(g, iconAtlas(), rect.x, rect.y, rect.w, rect.h, num(x) + (num(width) - wide) / 2, num(y) + (num(height) - high) / 2, wide, high);
        return true;
      },
      // a picture file from Data/Art/Textures (PNG, WebP, JPG, DDS or TGA), as large as fits in the box; false when missing
      Draw_Picture: (file, x, y, width, height) => {
        const image = pictureOf(file);
        if (!image) return false;
        if (image === 'loading') return true;
        const fit = Math.min(size(width) / image.width, size(height) / image.height),
          wide = image.width * fit,
          high = image.height * fit;
        if (wide > 0 && high > 0) g.drawImage(image, num(x) + (num(width) - wide) / 2, num(y) + (num(height) - high) / 2, wide, high);
        return true;
      },
      Draw_Lines: (...points) => {
        this.path(points);
        g.stroke();
      },
      Fill_Shape: (...points) => {
        this.path(points);
        g.closePath();
        g.fill();
      },
      // as Fill_Shape, shaded from its top to its bottom with stops {0, '#5c4c1a', 1, '#221c0b'}
      Fill_Shaded_Shape: (stops, ...points) => {
        const heights = flat(points).filter((_, index) => index % 2),
          before = g.fillStyle;
        if (!heights.length) return;
        this.path(points);
        g.closePath();
        g.fillStyle = this.blend(g.createLinearGradient(0, heights.reduce((a, b) => Math.min(a, b)), 0, heights.reduce((a, b) => Math.max(a, b))), stops);
        g.fill();
        g.fillStyle = before;
      },
      // a start, then a bend and an end for every piece
      Draw_Curve: (...values) => {
        const p = flat(values);
        g.beginPath();
        g.moveTo(p[0] ?? 0, p[1] ?? 0);
        for (let i = 2; i + 3 < p.length; i += 4) g.quadraticCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3]);
        g.stroke();
      },
      Draw_Circle: (x, y, radius, from, to) => {
        g.beginPath();
        g.arc(num(x), num(y), size(radius), num(from ?? 0), num(to ?? FULL));
        g.stroke();
      },
      Fill_Circle: (x, y, radius) => {
        g.beginPath();
        g.arc(num(x), num(y), size(radius), 0, FULL);
        g.fill();
      },
      Draw_Oval: (x, y, across, down) => {
        g.beginPath();
        g.ellipse(num(x), num(y), size(across), size(down), 0, 0, FULL);
        g.stroke();
      },
      Draw_Box: (x, y, width, height) => g.strokeRect(num(x), num(y), num(width), num(height)),
      Fill_Box: (x, y, width, height) => g.fillRect(num(x), num(y), num(width), num(height)),
      // from top to bottom, with stops {0, '#5c4c1a', 1, '#221c0b'}
      Fill_Shaded_Box: (x, y, width, height, stops) =>
        this.fillWith(this.blend(g.createLinearGradient(0, num(y), 0, num(y) + num(height)), stops), num(x), num(y), num(width), num(height)),
      // from the middle outwards
      Fill_Glow: (x, y, radius, stops) =>
        this.fillWith(this.blend(g.createRadialGradient(num(x), num(y), 0, num(x), num(y), size(radius)), stops), num(x) - size(radius), num(y) - size(radius), 2 * size(radius), 2 * size(radius)),
      Get_Text_Width: (text, height) => {
        this.setText(height);
        return g.measureText(String(text).slice(0, LONGEST_TEXT)).width;
      },
      Write: (text, x, y, height, align, widest) => {
        this.setText(height);
        g.textAlign = align === 'center' || align === 'right' ? align : 'left';
        g.fillText(String(text).slice(0, LONGEST_TEXT), num(x), num(y), ...(widest > 0 ? [widest] : []));
      }
    };
  }
}
