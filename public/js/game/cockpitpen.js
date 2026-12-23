// What the Lua script of a cockpit screen or a flight HUD draws with (see cockpitscreens.js and flighthud.js): a pen on
// one canvas. Colours are text such as
// '#ffb02e' or 'rgba(255, 90, 40, 0.6)'; places are in the canvas's own points, from its top left corner until Move.
import { fontFamily } from '../fonts.js';
import { listed } from './typescripts.js';

const MOST_NUMBERS = 4000;
const LONGEST_TEXT = 120;
const MOST_SAVED = 32;
const FULL = Math.PI * 2;
const FONTS = { FIXED: 'Consolas, monospace', GAME: null };
const num = value => (Number.isFinite(value) ? value : 0);
const size = value => Math.max(0, num(value));
const colour = value => String(value).slice(0, 60);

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
    this.font = FONTS.FIXED;
  }

  end() {
    while (this.saved) this.restore();
  }

  restore() {
    if (!this.saved) return;
    this.saved--;
    this.context.restore();
    this.font = this.fonts.pop();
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
    this.context.font = `bold ${Math.min(400, size(height ?? 16))}px ${this.font}`;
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
      Set_Font: name => {
        const known = String(name).toUpperCase();
        if (!(known in FONTS)) throw new Error(`${name} is no font for a screen (Fixed, Game)`);
        this.font = FONTS[known] || fontFamily('EmpireAtWar-Medium');
      },
      Save: () => {
        if (this.saved >= MOST_SAVED) throw new Error('Save was called too often without Restore');
        this.saved++;
        this.fonts.push(this.font);
        g.save();
      },
      Restore: () => this.restore(),
      Move: (x, y) => g.translate(num(x), num(y)),
      Turn: angle => g.rotate(num(angle)),
      Stretch: (across, down) => g.scale(num(across), num(down ?? across)),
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
