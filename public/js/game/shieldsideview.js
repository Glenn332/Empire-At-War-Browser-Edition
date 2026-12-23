// Draws the four sides of a ship's shield beside its bars, for mods that use them (shieldsides.js): a ring that turns with the
// ship as the camera sees it, with a mark at the bow. An arc gets shorter as its side drains.
//
// A mod can ask for the outline of the ship in place of the ring (<Shield_Side_Outline>): it glows on each side by what
// is left there. That look is from Admiral's Directive by hostileninja.
import { AFT, FORE, PORT, showsOutline, sidesOf, STARBOARD } from './shieldsides.js';
import { outlineOf, tint } from './unitoutline.js';

const FULL_TURN = Math.PI * 2;
const HALF_ARC = Math.PI / 4 - 0.14;
const EMPTY = 'rgba(120,150,180,0.35)';
const colorOf = share => (share > 0.5 ? '#4fb3ff' : share > 0.25 ? '#f2c744' : '#ff5a4d');
const middle = {},
  bow = {},
  port = {};

// The angle on the screen at which each side lies, or null for a ship behind the camera.
export function sideAngles(renderer, ship) {
  const { x, y, z = 0, heading } = ship,
    reach = Math.max(10, ship.visualRadius || 0),
    cos = Math.cos(heading) * reach,
    sin = Math.sin(heading) * reach;
  renderer.project(x, y, z, middle);
  if (middle.behind) return null;
  renderer.project(x + cos, y + sin, z, bow);
  renderer.project(x - sin, y + cos, z, port);
  const ahead = Math.atan2(bow.y - middle.y, bow.x - middle.x),
    left = Math.atan2(port.y - middle.y, port.x - middle.x),
    quarter = Math.sin(left - ahead) >= 0 ? Math.PI / 2 : -Math.PI / 2,
    angles = [];
  angles[FORE] = ahead;
  angles[AFT] = ahead + Math.PI;
  angles[PORT] = ahead + quarter;
  angles[STARBOARD] = ahead - quarter;
  return angles;
}

function arc(g, x, y, radius, angle, half, color) {
  g.strokeStyle = color;
  g.beginPath();
  g.arc(x, y, radius, angle - half, angle + half);
  g.stroke();
}

// ---- the outline of the ship ----

const LEFT_OUT = /SHIELD|BLAST|DECAL|COLL|GIRDER|ENGINE|_ALT|LOD|SHADOW|PROXY/i;
const PICTURE = 96;
const SHAPE = 76;
const GLOW = 5;
const LEVELS = 20;
const GONE = '#5a6b7c';
const BODY = '#16212c';
const AROUND = [0, 1, 2, 3, 4, 5, 6, 7].map(step => [Math.cos((step * Math.PI) / 4) * GLOW, Math.sin((step * Math.PI) / 4) * GLOW]);
// where each side lies in the picture, which has the bow up
const IN_PICTURE = [];
IN_PICTURE[FORE] = -Math.PI / 2;
IN_PICTURE[AFT] = Math.PI / 2;
IN_PICTURE[PORT] = Math.PI;
IN_PICTURE[STARBOARD] = 0;

const outlines = new Map();
const pictures = new WeakMap();

// The outline of this kind of ship; null while it is made, and for good when its model cannot be read.
function outlineFor(type) {
  if (!outlines.has(type)) {
    outlines.set(type, null);
    outlineOf(type, LEFT_OUT)
      .then(outline => outlines.set(type, outline))
      .catch(error => console.warn('Shield sides: ' + error.message));
  }
  return outlines.get(type);
}

function paintOutline(paint, outline, levels) {
  const scale = SHAPE / Math.max(outline.width, outline.height),
    width = outline.width * scale,
    height = outline.height * scale,
    draw = (color, sideways, along, spare = 0) =>
      paint.drawImage(
        tint(outline, color),
        sideways - width / 2 - spare,
        along - height / 2 - spare,
        width + 2 * spare,
        height + 2 * spare
      );
  paint.clearRect(-PICTURE / 2, -PICTURE / 2, PICTURE, PICTURE);
  paint.globalAlpha = 0.55;
  draw('#000000', 0, 0, 9);
  levels.forEach((level, side) => {
    const share = level / LEVELS,
      angle = IN_PICTURE[side];
    paint.save();
    paint.beginPath();
    paint.moveTo(0, 0);
    paint.arc(0, 0, PICTURE, angle - Math.PI / 4, angle + Math.PI / 4);
    paint.clip();
    paint.globalAlpha = share > 0 ? 0.4 + 0.6 * share : 0.35;
    for (const [sideways, along] of AROUND) draw(share > 0 ? colorOf(share) : GONE, sideways, along);
    paint.restore();
  });
  paint.globalAlpha = 1;
  draw(BODY, 0, 0);
}

// The picture of one ship, painted again only when a side changed.
function pictureOf(ship, outline, shares) {
  const levels = shares.map(share => (ship.shieldBarDown ? 0 : Math.ceil(Math.max(0, Math.min(1, share)) * LEVELS))),
    state = levels.join();
  let picture = pictures.get(ship);
  if (!picture) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PICTURE;
    const paint = canvas.getContext('2d');
    paint.translate(PICTURE / 2, PICTURE / 2);
    pictures.set(ship, (picture = { canvas, paint, state: '' }));
  }
  if (picture.state !== state) {
    picture.state = state;
    paintOutline(picture.paint, outline, levels);
  }
  return picture.canvas;
}

function drawOutline(g, ship, outline, shares, angles, barX, barY, unit) {
  // the ship itself is as long as 30 pixels on a screen of 768 lines
  const length = Math.max(24, Math.round(30 * unit)),
    size = (length * PICTURE) / SHAPE,
    portRight = Math.sin(angles[PORT] - angles[FORE]) > 0;
  g.save();
  g.translate(Math.round(barX - length / 2 - 8), Math.round(barY - 2));
  g.rotate(angles[FORE] + Math.PI / 2);
  // seen from below, its sides are swapped
  if (portRight) g.scale(-1, 1);
  g.drawImage(pictureOf(ship, outline, shares), -size / 2, -size / 2, size, size);
  g.fillStyle = '#e8f1fb';
  g.beginPath();
  g.moveTo(0, -length / 2 - 6);
  g.lineTo(-2.5, -length / 2 - 2);
  g.lineTo(2.5, -length / 2 - 2);
  g.fill();
  g.restore();
}

// barX and barY are the left end of the ship's health bar.
export function drawShieldSides(g, renderer, ship, barX, barY, unit) {
  const angles = sideAngles(renderer, ship);
  if (!angles) return;
  const shares = sidesOf(ship),
    outline = showsOutline(ship) ? outlineFor(ship.type) : null;
  if (outline) return drawOutline(g, ship, outline, shares, angles, barX, barY, unit);
  const radius = Math.max(7, Math.round(9 * unit)),
    x = barX - radius - 8,
    y = barY - 2;
  g.save();
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.beginPath();
  g.arc(x, y, radius + 3, 0, FULL_TURN);
  g.fill();
  g.lineWidth = 3;
  angles.forEach((angle, side) => {
    arc(g, x, y, radius, angle, HALF_ARC, EMPTY);
    if (!ship.shieldBarDown && shares[side] > 0) arc(g, x, y, radius, angle, HALF_ARC * Math.min(1, shares[side]), colorOf(shares[side]));
  });
  g.fillStyle = '#e8f1fb';
  g.beginPath();
  g.arc(x + Math.cos(angles[FORE]) * (radius + 4), y + Math.sin(angles[FORE]) * (radius + 4), 1.8, 0, FULL_TURN);
  g.fill();
  g.restore();
}
