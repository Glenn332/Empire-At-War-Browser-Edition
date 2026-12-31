// Pictures at another size than their file has them, for what is seen from close by (groundpictures.js):
// smooth where they are enlarged, with their edges kept, and packed as DXT5 blocks with all their smaller sizes. Plain numbers
// only, so that a worker can do it (sharperworker.js).
import { decodeDXT } from '../ddsdecode.js';
import { clamp } from './groundshape.js';

const isPowerOfTwo = n => n > 0 && (n & (n - 1)) === 0;

// The picture at half its size: red, green, blue and alpha of each dot, as all below.
export function halved(source, width, height) {
  const across = Math.max(1, width >> 1),
    down = Math.max(1, height >> 1),
    out = new Uint8Array(across * down * 4),
    right = width > 1 ? 4 : 0,
    below = height > 1 ? width * 4 : 0;
  for (let y = 0, to = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      let from = (y * (height > 1 ? 2 : 1) * width + x * (width > 1 ? 2 : 1)) * 4;
      for (let part = 0; part < 4; part++, from++, to++)
        out[to] = (source[from] + source[from + right] + source[from + below] + source[from + right + below] + 2) >> 2;
    }
  return out;
}

// The weights of a smooth curve through four dots, a quarter of the way from the second or third to the other.
const CURVE = [-0.0703125, 0.8671875, 0.2265625, -0.0234375];
const PULL = 1.5; // how hard each four new dots are pulled to the colour of the old one: this brings back the edges

// The picture at twice its size, which repeats: along smooth curves, and never past the lightest and darkest dots about,
// so that no edge gets a rim.
export function doubled(source, width, height) {
  const [a, b, c, d] = CURVE,
    wide = new Float32Array(width * 2 * height * 4),
    curved = new Float32Array(width * height * 16),
    out = new Uint8Array(width * height * 16),
    line = width * 8;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [far, left, own, right, farRight] = [-2, -1, 0, 1, 2].map(step => (y * width + ((x + step + width) % width)) * 4),
        to = y * line + x * 8;
      for (let part = 0; part < 4; part++) {
        wide[to + part] = d * source[far + part] + c * source[left + part] + b * source[own + part] + a * source[right + part];
        wide[to + 4 + part] = a * source[left + part] + b * source[own + part] + c * source[right + part] + d * source[farRight + part];
      }
    }
  for (let y = 0; y < height; y++) {
    const [far, above, own, below, farBelow] = [-2, -1, 0, 1, 2].map(step => ((y + step + height) % height) * line);
    for (let i = 0, to = y * 2 * line; i < line; i++, to++) {
      curved[to] = d * wide[far + i] + c * wide[above + i] + b * wide[own + i] + a * wide[below + i];
      curved[to + line] = a * wide[above + i] + b * wide[own + i] + c * wide[below + i] + d * wide[farBelow + i];
    }
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (row, column) => (((row + height) % height) * width + ((column + width) % width)) * 4,
        own = at(y, x),
        about = [at(y - 1, x), at(y + 1, x), at(y, x - 1), at(y, x + 1)],
        to = y * 2 * line + x * 8;
      for (let part = 0; part < 4; part++) {
        const value = source[own + part],
          first = to + part,
          four = [first, first + 4, first + line, first + line + 4],
          off = (value - (curved[four[0]] + curved[four[1]] + curved[four[2]] + curved[four[3]]) / 4) * PULL + 0.5;
        let least = value,
          most = value;
        for (const dot of about) {
          const near = source[dot + part];
          if (near < least) least = near;
          if (near > most) most = near;
        }
        for (const dot of four) out[dot] = clamp(curved[dot] + off, least, most);
      }
    }
  return out;
}

// The picture at any other size, for one that is not as wide as it is high.
function stretched(source, width, height, side) {
  const out = new Uint8Array(side * side * 4),
    at = (row, column) => (((row + height) % height) * width + ((column + width) % width)) * 4;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const u = ((x + 0.5) * width) / side - 0.5,
        v = ((y + 0.5) * height) / side - 0.5,
        column = Math.floor(u),
        row = Math.floor(v),
        right = u - column,
        below = v - row;
      for (let part = 0; part < 4; part++)
        out[(y * side + x) * 4 + part] =
          (source[at(row, column) + part] * (1 - right) + source[at(row, column + 1) + part] * right) * (1 - below) +
          (source[at(row + 1, column) + part] * (1 - right) + source[at(row + 1, column + 1) + part] * right) * below;
    }
  return out;
}

// ---- packed ----

// The picture as DXT5 blocks. ddsmips.js does this for all kinds; this is many times as quick, which counts when a battle waits
// for a hundred pictures. The colours of each block lie on the line that runs through most of them.
export function blocksOf(rgba, W, H) {
  const bw = Math.max(1, (W + 3) >> 2),
    bh = Math.max(1, (H + 3) >> 2),
    out = new Uint8Array(bw * bh * 16),
    R = new Float32Array(16),
    G = new Float32Array(16),
    Q = new Float32Array(16),
    A = new Uint8Array(16);
  let p = 0;
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++, p += 16) {
      let mr = 0,
        mg = 0,
        mb = 0,
        lo = 255,
        hi = 0;
      for (let i = 0; i < 16; i++) {
        const x = Math.min(W - 1, bx * 4 + (i & 3)),
          o = (Math.min(H - 1, by * 4 + (i >> 2)) * W + x) * 4,
          a = rgba[o + 3];
        mr += R[i] = rgba[o];
        mg += G[i] = rgba[o + 1];
        mb += Q[i] = rgba[o + 2];
        A[i] = a;
        if (a < lo) lo = a;
        if (a > hi) hi = a;
      }
      out[p] = hi;
      out[p + 1] = lo;
      if (hi > lo) {
        const step = 7 / (hi - lo);
        for (let half = 0; half < 2; half++) {
          let bits = 0;
          for (let i = 0; i < 8; i++) {
            const k = ((A[half * 8 + i] - lo) * step + 0.5) | 0;
            bits |= (k === 7 ? 0 : k === 0 ? 1 : 8 - k) << (3 * i);
          }
          out[p + 2 + half * 3] = bits;
          out[p + 3 + half * 3] = bits >> 8;
          out[p + 4 + half * 3] = bits >> 16;
        }
      }
      mr /= 16;
      mg /= 16;
      mb /= 16;
      let xx = 0,
        xy = 0,
        xz = 0,
        yy = 0,
        yz = 0,
        zz = 0;
      for (let i = 0; i < 16; i++) {
        const r = (R[i] -= mr),
          g = (G[i] -= mg),
          b = (Q[i] -= mb);
        xx += r * r;
        xy += r * g;
        xz += r * b;
        yy += g * g;
        yz += g * b;
        zz += b * b;
      }
      let vr = 1,
        vg = 1,
        vb = 1;
      for (let k = 0; k < 4; k++) {
        const r = xx * vr + xy * vg + xz * vb,
          g = xy * vr + yy * vg + yz * vb,
          b = xz * vr + yz * vg + zz * vb,
          m = Math.max(Math.abs(r), Math.abs(g), Math.abs(b));
        if (m < 1e-6) break;
        vr = r / m;
        vg = g / m;
        vb = b / m;
      }
      const l = 1 / Math.sqrt(vr * vr + vg * vg + vb * vb);
      vr *= l;
      vg *= l;
      vb *= l;
      let s0 = 1e9,
        s1 = -1e9;
      for (let i = 0; i < 16; i++) {
        const t = R[i] * vr + G[i] * vg + Q[i] * vb;
        if (t < s0) s0 = t;
        if (t > s1) s1 = t;
      }
      const pack = t =>
        (Math.round((clamp(mr + vr * t, 0, 255) * 31) / 255) << 11) |
        (Math.round((clamp(mg + vg * t, 0, 255) * 63) / 255) << 5) |
        Math.round((clamp(mb + vb * t, 0, 255) * 31) / 255);
      let a = pack(s1),
        b = pack(s0);
      if (a < b) [a, b] = [b, a];
      out[p + 8] = a;
      out[p + 9] = a >> 8;
      out[p + 10] = b;
      out[p + 11] = b >> 8;
      if (a === b) continue;
      const r0 = ((a >> 11) * 255) / 31,
        g0 = (((a >> 5) & 63) * 255) / 63,
        b0 = ((a & 31) * 255) / 31;
      let dr = ((b >> 11) * 255) / 31 - r0,
        dg = (((b >> 5) & 63) * 255) / 63 - g0,
        db = ((b & 31) * 255) / 31 - b0;
      const f = 3 / (dr * dr + dg * dg + db * db);
      dr *= f;
      dg *= f;
      db *= f;
      const from = (mr - r0) * dr + (mg - g0) * dg + (mb - b0) * db + 0.5;
      let bits = 0;
      for (let i = 0; i < 16; i++) {
        const t = R[i] * dr + G[i] * dg + Q[i] * db + from;
        // (first end, second end, then the two between)
        bits |= (t < 1 ? 0 : t < 2 ? 2 : t < 3 ? 3 : 1) << (2 * i);
      }
      out[p + 12] = bits;
      out[p + 13] = bits >> 8;
      out[p + 14] = bits >> 16;
      out[p + 15] = bits >> 24;
    }
  return out;
}

// DXT1 blocks as DXT5 ones.
function dxt5Of(blocks) {
  const count = blocks.length / 8,
    out = new Uint8Array(count * 16);
  for (let i = 0; i < count; i++) {
    out[i * 16] = out[i * 16 + 1] = 255;
    out.set(blocks.subarray(i * 8, i * 8 + 8), i * 16 + 8);
  }
  return out;
}

const dotsOf = ({ data, width, height }, kind) => (kind ? decodeDXT(data, width, height, kind) : data);

// A picture and all its smaller sizes as DXT5 blocks, `size` across. sizes: those of its file, each with its data, width and
// height; kind: how they are packed (1, 3 or 5 for DXT, 0 for plain dots). The blocks of the file are kept where they fit.
export function sharperPicture({ sizes, kind, size }) {
  const out = [];
  let width = size,
    dots = null,
    from = kind === 1 || kind === 5 ? sizes.findIndex(one => one.width === size && one.height === size) : -1;
  if (from >= 0) {
    for (; sizes[from]?.width === width && sizes[from].height === width; from++) {
      out.push(kind === 1 ? dxt5Of(sizes[from].data) : sizes[from].data);
      if (width === 1) return out;
      width >>= 1;
    }
    const last = sizes[from - 1];
    dots = halved(dotsOf(last, kind), last.width, last.height);
  } else {
    const file = [...sizes].reverse().find(one => one.width >= size && one.height >= size) || sizes[0];
    let side = file.width;
    dots = dotsOf(file, kind);
    if (side !== file.height || !isPowerOfTwo(side)) {
      side = clamp(2 ** Math.round(Math.log2(Math.max(side, file.height))), 4, size);
      dots = stretched(dots, file.width, file.height, side);
    }
    for (; side > size; side >>= 1) dots = halved(dots, side, side);
    for (; side < size; side *= 2) dots = doubled(dots, side, side);
  }
  for (; ; width >>= 1) {
    out.push(blocksOf(dots, width, width));
    if (width === 1) return out;
    dots = halved(dots, width, width);
  }
}
