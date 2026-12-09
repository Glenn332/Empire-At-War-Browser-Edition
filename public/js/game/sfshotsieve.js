// Which shots of a step are near anything they could hit, in the Starfighter modes. A big battle has thousands of bolts
// in the air and a few dozen hits a step. Each thing that can be hit is filed once a step, by the box round it, in the
// cells of a flat grid, so a bolt with nothing at its cell is passed over from numbers alone. One that may be near
// something is tested as any shot is (World.shotStrike): what is hit, and where, comes out the same.
const CELL = 256;
// A shot is looked up by the cell its step ends in, so a box is filed as much wider as the longest step it is asked
// about. A shot that goes further in a step is always tested.
const STEP_MOST = 128;
// A little to spare round each box, for the last digits of its sums.
const SPARE = 1;
const BOX = 6;
// How many numbers a hull's frame has (besideHull).
export const HULL_FRAME = 15;

// Whether a shot's step, from and to these places as seen from a ship's own, is wholly to one side of the box round its
// hull. F holds its frame from `at`: what takes a place into its mesh's space (nine numbers) and the box there (six).
export function besideHull(F, at, ax, ay, az, bx, by, bz) {
  for (let i = 0; i < 3; i++) {
    const m = at + i * 3,
      a = F[m] * ax + F[m + 1] * ay + F[m + 2] * az,
      b = F[m] * bx + F[m + 1] * by + F[m + 2] * bz,
      lo = F[at + 9 + i],
      hi = F[at + 12 + i];
    if ((a < lo && b < lo) || (a > hi && b > hi)) return true;
  }
  return false;
}

export class ShotSieve {
  constructor() {
    this.boxes = new Float64Array(BOX * 1024); // lowest x, y, z, then highest, for each thing
    this.craftOf = new Int32Array(1024); // a starfighter's team (its own side's shots pass it), -1 for a ship
    this.framed = new Uint8Array(1024); // whether its hull's own box is all there is of it
    this.starts = new Int32Array(1);
    this.items = new Int32Array(4096);
    this.hull = null; // (sfshotjobs.js: whether a step meets thing i's hull itself)
  }

  // Files `count` things by the step's numbers for them (sim.js makeHitGrid). The cells run over the map, from
  // (fromX, fromY) to (toX, toY).
  build(H, hitters, count, shapes, fromX, fromY, toX, toY) {
    if (this.craftOf.length < count) {
      this.boxes = new Float64Array(BOX * count * 2);
      this.craftOf = new Int32Array(count * 2);
      this.framed = new Uint8Array(count * 2);
    }
    this.H = H;
    const B = this.boxes,
      minX = (this.minX = Math.floor(fromX / CELL)),
      minY = (this.minY = Math.floor(fromY / CELL)),
      width = (this.width = Math.floor(toX / CELL) - minX + 1),
      height = (this.height = Math.floor(toY / CELL) - minY + 1),
      cells = width * height;
    for (let i = 0; i < count; i++) this.box(H, hitters[i], i, shapes);
    if (this.starts.length < cells + 1) this.starts = new Int32Array(cells + 1);
    const starts = this.starts;
    starts.fill(0, 0, cells + 1);
    // (counted, then filed from the back, so each cell's run ends up at starts[cell])
    for (let pass = 0; pass < 2; pass++) {
      if (pass) {
        for (let c = 0; c < cells; c++) starts[c + 1] += starts[c];
        if (this.items.length < starts[cells]) this.items = new Int32Array(starts[cells] * 2);
      }
      for (let i = 0, b = 0; i < count; i++, b += BOX) {
        const x0 = Math.max(0, Math.floor((B[b] - STEP_MOST) / CELL) - minX),
          x1 = Math.min(width - 1, Math.floor((B[b + 3] + STEP_MOST) / CELL) - minX),
          y0 = Math.max(0, Math.floor((B[b + 1] - STEP_MOST) / CELL) - minY),
          y1 = Math.min(height - 1, Math.floor((B[b + 4] + STEP_MOST) / CELL) - minY);
        for (let x = x0; x <= x1; x++)
          for (let y = y0; y <= y1; y++) {
            const c = x * height + y;
            if (pass) this.items[--starts[c]] = i;
            else starts[c]++;
          }
      }
    }
  }

  // The box round thing i: its hull's (a mesh), its hit box's or its hit sphere's, and its collision ball's.
  box(H, o, i, shapes) {
    const B = this.boxes,
      b = i * BOX,
      x = H.x[i],
      y = H.y[i],
      z = H.z[i],
      ball = H.ball[i];
    this.craftOf[i] = o.isFighter ? H.ownList[i] : -1;
    this.framed[i] = 0;
    let cx = x,
      cy = y,
      cz = z,
      hx,
      hy,
      hz;
    if (H.shape[i] === shapes.MESH) {
      const F = H.frame,
        at = i * HULL_FRAME,
        k2 = F[at] * F[at] + F[at + 1] * F[at + 1] + F[at + 2] * F[at + 2];
      hx = hy = hz = 0;
      // (a hull with no box at all is never met: only its ball counts)
      for (let r = 0; r < 3 && F[at + 12] >= F[at + 9]; r++) {
        const lo = F[at + 9 + r],
          hi = F[at + 12 + r],
          m = (lo + hi) / 2 / k2,
          h = (hi - lo) / 2 / k2,
          a = F[at + r * 3],
          c = F[at + r * 3 + 1],
          d = F[at + r * 3 + 2];
        cx += a * m;
        cy += c * m;
        cz += d * m;
        hx += Math.abs(a) * h;
        hy += Math.abs(c) * h;
        hz += Math.abs(d) * h;
      }
      this.framed[i] = ball > 0 ? 0 : 1;
    } else if (H.shape[i] === shapes.BOX) {
      cx = H.boxX[i];
      cy = H.boxY[i];
      cz = H.boxZ[i];
      hx = hy = Math.hypot(H.boxA[i], H.boxB[i]);
      hz = H.boxC[i] || H.boxB[i];
    } else hx = hy = hz = H.radius[i];
    B[b] = Math.min(cx - hx, x - ball) - SPARE;
    B[b + 1] = Math.min(cy - hy, y - ball) - SPARE;
    B[b + 2] = Math.min(cz - hz, z - ball) - SPARE;
    B[b + 3] = Math.max(cx + hx, x + ball) + SPARE;
    B[b + 4] = Math.max(cy + hy, y + ball) + SPARE;
    B[b + 5] = Math.max(cz + hz, z + ball) + SPARE;
  }

  // Whether a shot of team `own` (its place in the step's list of teams) may be near something on its step, `step` long.
  near(own, step, x0, y0, z0, x1, y1, z1) {
    const column = Math.floor(x1 / CELL) - this.minX,
      row = Math.floor(y1 / CELL) - this.minY;
    if (!(step <= STEP_MOST && column >= 0 && column < this.width && row >= 0 && row < this.height)) return true;
    const c = column * this.height + row,
      starts = this.starts,
      items = this.items,
      B = this.boxes;
    for (let k = starts[c], to = starts[c + 1]; k < to; k++) {
      const i = items[k],
        b = i * BOX;
      if ((x0 < B[b] && x1 < B[b]) || (x0 > B[b + 3] && x1 > B[b + 3])) continue;
      if ((y0 < B[b + 1] && y1 < B[b + 1]) || (y0 > B[b + 4] && y1 > B[b + 4])) continue;
      if ((z0 < B[b + 2] && z1 < B[b + 2]) || (z0 > B[b + 5] && z1 > B[b + 5])) continue;
      if (this.craftOf[i] >= 0 && this.craftOf[i] === own) continue;
      if (this.framed[i]) {
        const H = this.H,
          x = H.x[i],
          y = H.y[i],
          z = H.z[i];
        if (besideHull(H.frame, i * HULL_FRAME, x0 - x, y0 - y, z0 - z, x1 - x, y1 - y, z1 - z)) continue;
        if (this.hull && !this.hull(i, x0, y0, z0, x1, y1, z1)) continue;
      }
      return true;
    }
    return false;
  }
}
