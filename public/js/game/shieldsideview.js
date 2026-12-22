// Draws the four sides of a ship's shield beside its bars, for mods that use them (shieldsides.js): a ring that turns with the
// ship as the camera sees it, with a mark at the bow. An arc gets shorter as its side drains.
import { AFT, FORE, PORT, sidesOf, STARBOARD } from './shieldsides.js';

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

// barX and barY are the left end of the ship's health bar.
export function drawShieldSides(g, renderer, ship, barX, barY, unit) {
  const angles = sideAngles(renderer, ship);
  if (!angles) return;
  const shares = sidesOf(ship),
    radius = Math.max(7, Math.round(9 * unit)),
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
