// Deterministic transcendental math for the simulation.
//
// Browsers do not agree on the last bit of Math.sin, Math.cos, Math.atan2 and the like: the specification leaves
// their precision to each browser, and V8 has changed its implementations between releases (Chromium 147 and 156
// give different Math.atan2 results for the same input). A lockstep battle compares the full state bit for bit, so
// two players on different browser versions drift apart at the first check. Here the functions are computed in plain
// JavaScript arithmetic (only +, -, *, / and sqrt, which IEEE 754 rounds exactly), so every browser gets the same
// answer, and installDetMath puts them on the realm's Math object so every caller (the simulation, three.js, the Lua
// scripts) uses them.
//
// Math.pow is ours too: the browser's gives different last bits on Windows, Linux and between releases. The ** operator
// cannot be replaced, so the simulation uses it only for squares (exact everywhere) and Math.pow for any other power.
// Math.hypot and Math.sqrt are left to the browser: they agree across the systems checked, and mathFingerprint()
// (compared in the lobby) covers them, so a browser where they differ is refused before a game.
//
// The algorithms are ports of FreeBSD's msun / Sun's fdlibm (rem_pio2 as in musl), under this notice:
//
//   Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
//
//   Developed at SunPro, a Sun Microsystems, Inc. business.
//   Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice
//   is preserved.

const F = new Float64Array(1),
  W = new Int32Array(F.buffer),
  LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1,
  H = LITTLE ? 1 : 0,
  L = LITTLE ? 0 : 1;

const hiWord = x => {
  F[0] = x;
  return W[H];
};
const loWord = x => {
  F[0] = x;
  return W[L];
};
const withHi = (x, hi) => {
  F[0] = x;
  W[H] = hi;
  return F[0];
};
const withLo = (x, lo) => {
  F[0] = x;
  W[L] = lo;
  return F[0];
};
const fromWords = (hi, lo) => {
  W[H] = hi;
  W[L] = lo;
  return F[0];
};

// ---- sin / cos / tan kernels on [-pi/4, pi/4] (x + y with |y| tiny) ----

const S1 = -1.66666666666666324348e-1,
  S2 = 8.33333333332248946124e-3,
  S3 = -1.98412698298579493134e-4,
  S4 = 2.75573137070700676789e-6,
  S5 = -2.50507602534068634195e-8,
  S6 = 1.58969099521155010221e-10;

// The kernels are FreeBSD's later k_sin.c / k_cos.c: the same accuracy as fdlibm's without reading the bits of x, which
// costs more in JavaScript than the arithmetic.
function kSin(x, y, iy) {
  const z = x * x,
    w = z * z,
    v = z * x,
    r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
  if (iy === 0) return x + v * (S1 + z * r);
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}

const C1 = 4.16666666666666019037e-2,
  C2 = -1.38888888888741095749e-3,
  C3 = 2.48015872894767294178e-5,
  C4 = -2.75573143513906633035e-7,
  C5 = 2.0875723212981748279e-9,
  C6 = -1.13596475577881948265e-11;

function kCos(x, y) {
  const z = x * x,
    w = z * z,
    r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6)),
    hz = 0.5 * z,
    a = 1 - hz;
  return a + (1 - a - hz + (z * r - x * y));
}

const T0 = 3.33333333333334091986e-1,
  T1 = 1.33333333333201242699e-1,
  T2 = 5.39682539762260521377e-2,
  T3 = 2.18694882948595424599e-2,
  T4 = 8.86323982359930005737e-3,
  T5 = 3.59207910759131235356e-3,
  T6 = 1.45620945432529025516e-3,
  T7 = 5.88041240820264096874e-4,
  T8 = 2.46463134818469906812e-4,
  T9 = 7.817944429395570923e-5,
  T10 = 7.14072491382608190305e-5,
  T11 = -1.85586374855275456654e-5,
  T12 = 2.59073051863633712884e-5,
  PIO4 = 7.85398163397448278999e-1,
  PIO4LO = 3.06161699786838301793e-17;

// iy = 1 gives tan(x + y), iy = -1 gives -1 / tan(x + y)
function kTan(x, y, iy) {
  const hx = hiWord(x),
    ix = hx & 0x7fffffff;
  if (ix < 0x3e300000) return iy === 1 ? x : -1 / x;
  const big = ix >= 0x3fe59428;
  if (big) {
    if (hx < 0) {
      x = -x;
      y = -y;
    }
    x = PIO4 - x + (PIO4LO - y);
    y = 0;
  }
  let z = x * x,
    w = z * z;
  let r = T1 + w * (T3 + w * (T5 + w * (T7 + w * (T9 + w * T11))));
  let v = z * (T2 + w * (T4 + w * (T6 + w * (T8 + w * (T10 + w * T12)))));
  const s = z * x;
  r = y + z * (s * (r + v) + y);
  r += T0 * s;
  w = x + r;
  if (big) {
    v = iy;
    return (1 - ((hx >> 30) & 2)) * (v - 2 * (x - ((w * w) / (w + v) - r)));
  }
  if (iy === 1) return w;
  // -1/(x+r) worked out without losing the low bits
  z = withLo(w, 0);
  v = r - (z - x);
  const a = -1 / w,
    t = withLo(a, 0),
    q = 1 + t * z;
  return t + a * (q + t * v);
}

// ---- argument reduction: x = n * pi/2 + (Y0 + Y1) ----

let Y0 = 0,
  Y1 = 0;
const TOINT = 1.5 / 2.220446049250313e-16,
  INVPIO2 = 6.36619772367581382433e-1,
  PIO2_1 = 1.57079632673412561417,
  PIO2_1T = 6.07710050650619224932e-11,
  PIO2_2 = 6.0771005063039659766e-11,
  PIO2_2T = 2.02226624879595063154e-21,
  PIO2_3 = 2.0222662487111665558e-21,
  PIO2_3T = 8.47842766036889956997e-32;

// thresholds as numbers: |x| < SMALL is fdlibm's high word <= 0x3fe921fb, |x| >= LARGE is >= 0x413921fb
const SMALL = fromWords(0x3fe921fc, 0),
  LARGE = fromWords(0x413921fb, 0),
  TWO_M16 = 1 / 65536,
  TWO_M49 = 1 / 562949953421312;

function remPio2(x) {
  const ax = x < 0 ? -x : x;
  if (ax >= LARGE) return remPio2Large(x);
  // |x| below about 2^20 * pi/2: Cody-Waite in up to three rounds (musl's medium case)
  let fn = x * INVPIO2 + TOINT - TOINT,
    n = fn | 0,
    r = x - fn * PIO2_1,
    w = fn * PIO2_1T;
  if (r - w < -PIO4) {
    n--;
    fn--;
    r = x - fn * PIO2_1;
    w = fn * PIO2_1T;
  } else if (r - w > PIO4) {
    n++;
    fn++;
    r = x - fn * PIO2_1;
    w = fn * PIO2_1T;
  }
  Y0 = r - w;
  // more rounds where Y0 lost many bits to cancellation (musl compares exponents; a slightly wider test only adds
  // precision)
  if ((Y0 < 0 ? -Y0 : Y0) < ax * TWO_M16) {
    let t = r;
    w = fn * PIO2_2;
    r = t - w;
    w = fn * PIO2_2T - (t - r - w);
    Y0 = r - w;
    if ((Y0 < 0 ? -Y0 : Y0) < ax * TWO_M49) {
      t = r;
      w = fn * PIO2_3;
      r = t - w;
      w = fn * PIO2_3T - (t - r - w);
      Y0 = r - w;
    }
  }
  Y1 = r - Y0 - w;
  return n;
}

// Huge arguments (|x| >= 2^20 * pi/2, rare): exact reduction in integers. x is m * 2^e exactly; m * (2/pi scaled by
// 2^P) splits into the quadrant and the remainder, which is then multiplied by pi/2 and rounded to two doubles.
// BigInt arithmetic and BigInt-to-Number conversion are exact and correctly rounded by the language.
const TWO_OVER_PI_BITS = 1280n;
let TWO_OVER_PI = 0n,
  PI_OVER_TWO = 0n; // pi/2 * 2^PIO2_BITS
const PIO2_BITS = 160n;
function piConstants() {
  if (TWO_OVER_PI) return;
  // pi by Machin's formula with guard bits, all in integers
  const bits = TWO_OVER_PI_BITS + 64n,
    one = 1n << bits;
  const arctanInv = k => {
    const kk = BigInt(k),
      k2 = kk * kk;
    let term = one / kk,
      sum = term,
      i = 1n,
      sign = -1n;
    while (term) {
      term /= k2;
      i += 2n;
      sum += (sign * term) / i;
      sign = -sign;
    }
    return sum;
  };
  const pi = 4n * (4n * arctanInv(5) - arctanInv(239)); // pi * 2^bits
  TWO_OVER_PI = ((2n << bits) << TWO_OVER_PI_BITS) / pi; // floor(2/pi * 2^TWO_OVER_PI_BITS)
  PI_OVER_TWO = pi >> (bits + 1n - PIO2_BITS);
}

// v * 2^-n by exact powers of two (built from their bits, in steps that stay normal)
function scaleDown(v, n) {
  while (n > 1000) {
    v *= fromWords((1023 - 1000) << 20, 0);
    n -= 1000;
  }
  return v * fromWords((1023 - n) << 20, 0);
}

function remPio2Large(x) {
  const hx = hiWord(x),
    ix = hx & 0x7fffffff;
  if (ix >= 0x7ff00000) {
    Y0 = Y1 = x - x;
    return 0;
  }
  piConstants();
  const e = (ix >> 20) - 1075, // x = m * 2^e, e >= -1 here
    m = BigInt(((ix & 0xfffff) | 0x100000) >>> 0) * 4294967296n + BigInt(loWord(x) >>> 0);
  // m * 2/pi * 2^e = q / 2^s
  const q = m * TWO_OVER_PI,
    s = TWO_OVER_PI_BITS - BigInt(e),
    unit = 1n << s,
    mask = unit - 1n;
  let n = q >> s,
    frac = q & mask;
  if (frac >= unit >> 1n) {
    n += 1n;
    frac -= unit;
  }
  // remainder * pi/2, scaled by 2^(s + PIO2_BITS), down to about 120 significant bits
  let r = frac * PI_OVER_TWO,
    scale = s + PIO2_BITS;
  const neg = r < 0n;
  if (neg) r = -r;
  const len = BigInt(r.toString(2).length);
  if (len > 120n) {
    const drop = len - 120n;
    r >>= drop;
    scale -= drop;
  }
  const hi = Number(r),
    lo = Number(r - BigInt(hi));
  Y0 = scaleDown(hi, Number(scale));
  Y1 = scaleDown(lo, Number(scale));
  if (neg) {
    Y0 = -Y0;
    Y1 = -Y1;
  }
  let quadrant = Number(n & 3n);
  if (hx < 0) {
    Y0 = -Y0;
    Y1 = -Y1;
    quadrant = -quadrant;
  }
  return quadrant;
}

export function sin(x) {
  const ax = x < 0 ? -x : x;
  if (ax < SMALL) return ax < 7.450580596923828e-9 ? x : kSin(x, 0, 0);
  if (!(ax < Infinity)) return x - x;
  switch (remPio2(x) & 3) {
    case 0:
      return kSin(Y0, Y1, 1);
    case 1:
      return kCos(Y0, Y1);
    case 2:
      return -kSin(Y0, Y1, 1);
    default:
      return -kCos(Y0, Y1);
  }
}

export function cos(x) {
  const ax = x < 0 ? -x : x;
  if (ax < SMALL) return kCos(x, 0);
  if (!(ax < Infinity)) return x - x;
  switch (remPio2(x) & 3) {
    case 0:
      return kCos(Y0, Y1);
    case 1:
      return -kSin(Y0, Y1, 1);
    case 2:
      return -kCos(Y0, Y1);
    default:
      return kSin(Y0, Y1, 1);
  }
}

export function tan(x) {
  const ax = x < 0 ? -x : x;
  if (ax < SMALL) return kTan(x, 0, 1);
  if (!(ax < Infinity)) return x - x;
  const n = remPio2(x);
  return kTan(Y0, Y1, 1 - ((n & 1) << 1));
}

// ---- atan / atan2 ----

const ATANHI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.570796326794896558],
  ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17],
  AT0 = 3.33333333333329318027e-1,
  AT1 = -1.99999999998764832476e-1,
  AT2 = 1.42857142725034663711e-1,
  AT3 = -1.1111110405462355788e-1,
  AT4 = 9.09088713343650656196e-2,
  AT5 = -7.69187620504482999495e-2,
  AT6 = 6.66107313738753120669e-2,
  AT7 = -5.83357013379057348645e-2,
  AT8 = 4.97687799461593236017e-2,
  AT9 = -3.6531572744216915527e-2,
  AT10 = 1.62858201153657823623e-2;

export function atan(x) {
  if (x !== x) return x + x;
  const neg = x < 0;
  let ax = neg ? -x : x,
    id;
  // the thresholds are fdlibm's high-word tests, written as numbers
  if (ax >= 7.378697629483821e19) return neg ? -ATANHI[3] - ATANLO[3] : ATANHI[3] + ATANLO[3];
  if (ax < 0.4375) {
    if (ax < 7.450580596923828e-9) return x;
    id = -1;
    ax = x;
  } else if (ax < 1.1875) {
    if (ax < 0.6875) {
      id = 0;
      ax = (2 * ax - 1) / (2 + ax);
    } else {
      id = 1;
      ax = (ax - 1) / (ax + 1);
    }
  } else if (ax < 2.4375) {
    id = 2;
    ax = (ax - 1.5) / (1 + 1.5 * ax);
  } else {
    id = 3;
    ax = -1 / ax;
  }
  const z = ax * ax,
    w = z * z,
    s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10))))),
    s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));
  if (id < 0) return ax - ax * (s1 + s2);
  const r = ATANHI[id] - (ax * (s1 + s2) - ATANLO[id] - ax);
  return neg ? -r : r;
}

const PI = 3.141592653589793116,
  PI_LO = 1.2246467991473531772e-16,
  PI_O_2 = 1.570796326794896558,
  PI_O_4 = 7.85398163397448279e-1;

const TWO60 = 1152921504606846976,
  TWO_M60 = 1 / TWO60;

export function atan2(y, x) {
  if (x !== x || y !== y) return x + y;
  if (x === 1) return atan(y);
  const yneg = y < 0 || (y === 0 && 1 / y < 0),
    xneg = x < 0 || (x === 0 && 1 / x < 0);
  let m = (yneg ? 1 : 0) | (xneg ? 2 : 0);
  if (y === 0) return m < 2 ? y : m === 2 ? PI : -PI;
  if (x === 0) return yneg ? -PI_O_2 : PI_O_2;
  const ax = xneg ? -x : x,
    ay = yneg ? -y : y;
  if (ax === Infinity) {
    if (ay === Infinity) return [PI_O_4, -PI_O_4, 3 * PI_O_4, -3 * PI_O_4][m];
    return [0, -0, PI, -PI][m];
  }
  if (ay === Infinity) return yneg ? -PI_O_2 : PI_O_2;
  const q = ay / ax;
  let z;
  if (q > TWO60) {
    // +-pi/2 whatever the sign of x
    z = PI_O_2 + 0.5 * PI_LO;
    m &= 1;
  } else if (xneg && q < TWO_M60) z = 0;
  else z = atan(q);
  switch (m) {
    case 0:
      return z;
    case 1:
      return -z;
    case 2:
      return PI - (z - PI_LO);
    default:
      return z - PI_LO - PI;
  }
}

// ---- asin / acos ----

const PIO2_HI = 1.570796326794896558,
  PIO2_LO = 6.12323399573676603587e-17,
  PIO4_HI = 7.85398163397448278999e-1,
  PS0 = 1.66666666666666657415e-1,
  PS1 = -3.25565818622400915405e-1,
  PS2 = 2.01212532134862925881e-1,
  PS3 = -4.00555345006794114027e-2,
  PS4 = 7.91534994289814532176e-4,
  PS5 = 3.4793310759602116757e-5,
  QS1 = -2.40339491173441421878,
  QS2 = 2.02094576023350569471,
  QS3 = -6.8828397160545329303e-1,
  QS4 = 7.70381505559019352791e-2;

const pOf = t => t * (PS0 + t * (PS1 + t * (PS2 + t * (PS3 + t * (PS4 + t * PS5)))));
const qOf = t => 1 + t * (QS1 + t * (QS2 + t * (QS3 + t * QS4)));

export function asin(x) {
  const hx = hiWord(x),
    ix = hx & 0x7fffffff;
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | loWord(x)) === 0) return x * PIO2_HI + x * PIO2_LO;
    return NaN;
  }
  if (ix < 0x3fe00000) {
    if (ix < 0x3e400000) return x;
    const t = x * x;
    return x + x * (pOf(t) / qOf(t));
  }
  const w0 = 1 - Math.abs(x),
    t = w0 * 0.5,
    p = pOf(t),
    q = qOf(t),
    s = Math.sqrt(t);
  let r;
  if (ix >= 0x3fef3333) r = PIO2_HI - (2 * (s + s * (p / q)) - PIO2_LO);
  else {
    const w = withLo(s, 0),
      c = (t - w * w) / (s + w),
      pp = 2 * s * (p / q) - (PIO2_LO - 2 * c),
      qq = PIO4_HI - 2 * w;
    r = PIO4_HI - (pp - qq);
  }
  return hx > 0 ? r : -r;
}

export function acos(x) {
  const hx = hiWord(x),
    ix = hx & 0x7fffffff;
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | loWord(x)) === 0) return hx > 0 ? 0 : PI + 2 * PIO2_LO;
    return NaN;
  }
  if (ix < 0x3fe00000) {
    if (ix <= 0x3c600000) return PIO2_HI + PIO2_LO;
    const z = x * x;
    return PIO2_HI - (x - (PIO2_LO - x * (pOf(z) / qOf(z))));
  }
  if (hx < 0) {
    const z = (1 + x) * 0.5,
      s = Math.sqrt(z),
      w = (pOf(z) / qOf(z)) * s - PIO2_LO;
    return PI - 2 * (s + w);
  }
  const z = (1 - x) * 0.5,
    s = Math.sqrt(z),
    df = withLo(s, 0),
    c = (z - df * df) / (s + df),
    w = (pOf(z) / qOf(z)) * s + c;
  return 2 * (df + w);
}

// ---- exp / log / log2 ----

const O_THRESHOLD = 7.09782712893383973096e2,
  U_THRESHOLD = -7.4513321910194110842e2,
  LN2HI = 6.9314718036912381649e-1,
  LN2LO = 1.90821492927058770002e-10,
  INVLN2 = 1.442695040888963387,
  TWOM1000 = 9.3326361850321887899e-302,
  P1 = 1.66666666666666019037e-1,
  P2 = -2.77777777770155933842e-3,
  P3 = 6.61375632143793436117e-5,
  P4 = -1.6533902205465251539e-6,
  P5 = 4.13813679705723846039e-8;

export function exp(x) {
  let hx = hiWord(x);
  const xsb = (hx >>> 31) & 1;
  hx &= 0x7fffffff;
  if (hx >= 0x40862e42) {
    if (hx >= 0x7ff00000) {
      if (x !== x) return x + x;
      return xsb === 0 ? x : 0;
    }
    if (x > O_THRESHOLD) return Infinity;
    if (x < U_THRESHOLD) return 0;
  }
  let hi = 0,
    lo = 0,
    k = 0;
  if (hx > 0x3fd62e42) {
    if (hx < 0x3ff0a2b2) {
      hi = xsb ? x + LN2HI : x - LN2HI;
      lo = xsb ? -LN2LO : LN2LO;
      k = 1 - xsb - xsb;
    } else {
      k = (INVLN2 * x + (xsb ? -0.5 : 0.5)) | 0;
      hi = x - k * LN2HI;
      lo = k * LN2LO;
    }
    x = hi - lo;
  } else if (hx < 0x3e300000) return 1 + x;
  const t = x * x,
    c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - (lo - (x * c) / (2 - c) - hi);
  if (k >= -1021) {
    if (k === 1024) return y * 2 * 8.98846567431158e307;
    return withHi(y, hiWord(y) + (k << 20));
  }
  return withHi(y, hiWord(y) + ((k + 1000) << 20)) * TWOM1000;
}

const TWO54 = 1.8014398509481984e16,
  LG1 = 6.66666666666673513e-1,
  LG2 = 3.999999999940941908e-1,
  LG3 = 2.857142874366239149e-1,
  LG4 = 2.222219843214978396e-1,
  LG5 = 1.818357216161805012e-1,
  LG6 = 1.531383769920937332e-1,
  LG7 = 1.479819860511658591e-1;

export function log(x) {
  let hx = hiWord(x),
    k = 0;
  const lx = loWord(x);
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -Infinity;
    if (hx < 0) return NaN;
    k -= 54;
    x *= TWO54;
    hx = hiWord(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  let i = (hx + 0x95f64) & 0x100000;
  x = withHi(x, hx | (i ^ 0x3ff00000));
  k += i >> 20;
  const f = x - 1;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0) return k === 0 ? 0 : k * LN2HI + k * LN2LO;
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    return k === 0 ? f - R : k * LN2HI - (R - k * LN2LO - f);
  }
  const s = f / (2 + f),
    z = s * s,
    w = z * z,
    j = 0x6b851 - hx,
    t1 = w * (LG2 + w * (LG4 + w * LG6)),
    t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7))),
    R = t2 + t1;
  i = (hx - 0x6147a) | j;
  if (i > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return f - (hfsq - s * (hfsq + R));
    return k * LN2HI - (hfsq - (s * (hfsq + R) + k * LN2LO) - f);
  }
  if (k === 0) return f - s * (f - R);
  return k * LN2HI - (s * (f - R) - k * LN2LO - f);
}

const IVLN2HI = 1.44269504072144627571,
  IVLN2LO = 1.67517131648865118353e-10;

export function log2(x) {
  let hx = hiWord(x),
    k = 0;
  const lx = loWord(x);
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -Infinity;
    if (hx < 0) return NaN;
    k -= 54;
    x *= TWO54;
    hx = hiWord(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  if (hx === 0x3ff00000 && lx === 0) return 0;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000;
  x = withHi(x, hx | (i ^ 0x3ff00000));
  k += i >> 20;
  const y = k,
    f = x - 1,
    hfsq = 0.5 * f * f,
    s = f / (2 + f),
    z = s * s,
    w = z * z,
    r = s * (hfsq + (z * (LG1 + w * (LG3 + w * (LG5 + w * LG7))) + w * (LG2 + w * (LG4 + w * LG6)))),
    hi = withLo(f - hfsq, 0),
    lo = f - hi - hfsq + r;
  let valHi = hi * IVLN2HI,
    valLo = (lo + hi) * IVLN2LO + lo * IVLN2HI;
  const sum = y + valHi;
  valLo += y - sum + valHi;
  valHi = sum;
  return valLo + valHi;
}

// ---- pow (x ** 2 stays the exact product x * x everywhere; any other power goes through Math.pow) ----

const POW_BP = [1, 1.5],
  POW_DP_HI = [0, 5.84962487220764160156e-1],
  POW_DP_LO = [0, 1.35003920212974897128e-8],
  POW_TWO53 = 9007199254740992,
  POW_HUGE = 1e300,
  POW_TINY = 1e-300,
  POW_L1 = 5.99999999999994648725e-1,
  POW_L2 = 4.28571428578550184252e-1,
  POW_L3 = 3.33333329818377432918e-1,
  POW_L4 = 2.72728123808534006489e-1,
  POW_L5 = 2.30660745775561754067e-1,
  POW_L6 = 2.06975017800338417784e-1,
  POW_P1 = 1.66666666666666019037e-1,
  POW_P2 = -2.77777777770155933842e-3,
  POW_P3 = 6.61375632143793436117e-5,
  POW_P4 = -1.6533902205465251539e-6,
  POW_P5 = 4.13813679705723846039e-8,
  POW_LG2 = 6.93147180559945286227e-1,
  POW_LG2_HI = 6.93147182464599609375e-1,
  POW_LG2_LO = -1.90465429995776804525e-9,
  POW_OVT = 8.0085662595372944372e-17,
  POW_CP = 9.61796693925975554329e-1,
  POW_CP_HI = 9.61796700954437255859e-1,
  POW_CP_LO = -7.02846165095275826516e-9,
  POW_IVLN2 = 1.442695040888963387,
  POW_IVLN2_HI = 1.44269502162933349609,
  POW_IVLN2_LO = 1.92596299112661746887e-8,
  POW_TWOM54 = 5.55111512312578270212e-17;

// z * 2^n with one rounding, for a result that may be subnormal
function scaleByPowerOfTwo(z, n) {
  const exponent = ((hiWord(z) >> 20) & 0x7ff) + n;
  if (exponent > 0x7fe) return z * Infinity;
  if (exponent > 0) return withHi(z, (hiWord(z) & 0x800fffff) | (exponent << 20));
  if (exponent <= -54) return z * 0;
  return withHi(z, (hiWord(z) & 0x800fffff) | ((exponent + 54) << 20)) * POW_TWOM54;
}

// 0 when y is not an integer, 1 when it is odd, 2 when it is even (only asked for |y| >= 1)
function integerKind(iy, ly) {
  if (iy >= 0x43400000) return 2;
  if (iy < 0x3ff00000) return 0;
  const exponent = (iy >> 20) - 0x3ff;
  if (exponent > 20) {
    const bits = ly >>> (52 - exponent);
    return (bits << (52 - exponent)) >>> 0 === ly ? 2 - (bits & 1) : 0;
  }
  if (ly !== 0) return 0;
  const bits = iy >> (20 - exponent);
  return bits << (20 - exponent) === iy ? 2 - (bits & 1) : 0;
}

export function pow(x, y) {
  const hx = hiWord(x),
    lx = loWord(x) >>> 0,
    hy = hiWord(y),
    ly = loWord(y) >>> 0,
    iy = hy & 0x7fffffff;
  let ix = hx & 0x7fffffff;

  if ((iy | ly) === 0) return 1;
  if (x !== x || y !== y) return NaN;
  // here JavaScript differs from C: 1 ** Infinity is NaN
  if (iy === 0x7ff00000 && ly === 0) {
    if (((ix - 0x3ff00000) | lx) === 0) return NaN;
    if (ix >= 0x3ff00000) return hy >= 0 ? y : 0;
    return hy < 0 ? -y : 0;
  }
  if (hx === 0x3ff00000 && lx === 0) return 1;

  const yKind = hx < 0 ? integerKind(iy, ly) : 0;

  if (ly === 0) {
    if (iy === 0x3ff00000) return hy < 0 ? 1 / x : x;
    if (hy === 0x40000000) return x * x;
    if (hy === 0x3fe00000 && hx >= 0) return Math.sqrt(x);
  }

  let ax = Math.abs(x);
  if (lx === 0 && (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000)) {
    let z = hy < 0 ? 1 / ax : ax;
    if (hx < 0) {
      if (((ix - 0x3ff00000) | yKind) === 0) z = NaN;
      else if (yKind === 1) z = -z;
    }
    return z;
  }

  // a negative base needs an integer power
  if (hx < 0 && yKind === 0) return NaN;
  const sign = hx < 0 && yKind === 1 ? -1 : 1;

  // log2(|x|) as t1 + t2
  let t1, t2;
  if (iy > 0x41e00000) {
    // |y| > 2^31
    if (iy > 0x43f00000) {
      if (ix <= 0x3fefffff) return hy < 0 ? Infinity : 0;
      if (ix >= 0x3ff00000) return hy > 0 ? Infinity : 0;
    }
    if (ix < 0x3fefffff) return hy < 0 ? sign * Infinity : sign * 0;
    if (ix > 0x3ff00000) return hy > 0 ? sign * Infinity : sign * 0;
    // |1 - x| <= 2^-20: log(x) from its series
    const t = ax - 1,
      w = t * t * (0.5 - t * (3.3333333333333331e-1 - t * 0.25)),
      u = POW_IVLN2_HI * t,
      v = t * POW_IVLN2_LO - w * POW_IVLN2;
    t1 = withLo(u + v, 0);
    t2 = v - (t1 - u);
  } else {
    let n = 0;
    if (ix < 0x00100000) {
      ax *= POW_TWO53;
      n -= 53;
      ix = hiWord(ax);
    }
    n += (ix >> 20) - 0x3ff;
    const j = ix & 0x000fffff;
    let k;
    ix = j | 0x3ff00000;
    if (j <= 0x3988e) k = 0;
    else if (j < 0xbb67a) k = 1;
    else {
      k = 0;
      n += 1;
      ix -= 0x00100000;
    }
    ax = withHi(ax, ix);

    // ss = sHi + sLo = (x - 1) / (x + 1) or (x - 1.5) / (x + 1.5)
    const u0 = ax - POW_BP[k],
      v0 = 1 / (ax + POW_BP[k]),
      ss = u0 * v0,
      sHi = withLo(ss, 0),
      tHi0 = fromWords(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0),
      tLo0 = ax - (tHi0 - POW_BP[k]),
      sLo = v0 * (u0 - sHi * tHi0 - sHi * tLo0);
    let s2 = ss * ss,
      r = s2 * s2 * (POW_L1 + s2 * (POW_L2 + s2 * (POW_L3 + s2 * (POW_L4 + s2 * (POW_L5 + s2 * POW_L6)))));
    r += sLo * (sHi + ss);
    s2 = sHi * sHi;
    const tHi = withLo(3 + s2 + r, 0),
      tLo = r - (tHi - 3 - s2),
      u = sHi * tHi,
      v = sLo * tHi + tLo * ss,
      pHi = withLo(u + v, 0),
      pLo = v - (pHi - u),
      zHi = POW_CP_HI * pHi,
      zLo = POW_CP_LO * pHi + pLo * POW_CP + POW_DP_LO[k],
      t = n;
    t1 = withLo(zHi + zLo + POW_DP_HI[k] + t, 0);
    t2 = zLo - (t1 - t - POW_DP_HI[k] - zHi);
  }

  // y * log2(|x|) as pHi + pLo
  const y1 = withLo(y, 0);
  const pLo = (y - y1) * t1 + y * t2;
  let pHi = y1 * t1;
  let z = pLo + pHi;
  const j = hiWord(z),
    i = loWord(z);
  if (j >= 0x40900000) {
    if (((j - 0x40900000) | i) !== 0 || pLo + POW_OVT > z - pHi) return sign * POW_HUGE * POW_HUGE;
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    if (((j - (0xc090cc00 | 0)) | i) !== 0 || pLo <= z - pHi) return sign * POW_TINY * POW_TINY;
  }

  // 2^(pHi + pLo)
  const magnitude = j & 0x7fffffff;
  let k = (magnitude >> 20) - 0x3ff,
    n = 0;
  if (magnitude > 0x3fe00000) {
    n = j + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff;
    const whole = fromWords(n & ~(0x000fffff >> k), 0);
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (j < 0) n = -n;
    pHi -= whole;
  }
  const t = withLo(pLo + pHi, 0),
    u = t * POW_LG2_HI,
    v = (pLo - (t - pHi)) * POW_LG2 + t * POW_LG2_LO;
  z = u + v;
  const w = v - (z - u),
    zz = z * z,
    c = z - zz * (POW_P1 + zz * (POW_P2 + zz * (POW_P3 + zz * (POW_P4 + zz * POW_P5)))),
    r = (z * c) / (c - 2) - (w + z * w);
  z = 1 - (r - z);
  const high = hiWord(z) + (n << 20);
  z = high >> 20 <= 0 ? scaleByPowerOfTwo(z, n) : withHi(z, high);
  return sign * z;
}

// ---- installing and checking ----

const OURS = { sin, cos, tan, atan, atan2, asin, acos, exp, log, log2, pow };

// ?browsermath (or SWR_BROWSERMATH in Node) leaves the browser's own functions in place, for timing comparisons. The
// lobby check then turns away players on a normal page.
const keepBrowserMath = () => {
  if (globalThis.SWR_BROWSERMATH) return true;
  try {
    return new URLSearchParams(globalThis.location?.search || '').has('browsermath');
  } catch {
    return false;
  }
};

// Plain assignments only: a new property on Math, or redefining its attributes, can turn Math into a slow dictionary
// object, and then every Math.floor, Math.abs and Math.min in the game loses its fast path.
export function installDetMath(M = globalThis.Math) {
  if (M.sin === sin || keepBrowserMath()) return;
  for (const name in OURS) M[name] = OURS[name];
}

// A short hash of what this realm's math gives for a fixed spread of inputs: the functions above and the ones still
// left to the browser. Two players whose fingerprints differ would drift apart in a battle.
export function mathFingerprint(M = globalThis.Math) {
  let h = 0x811c9dc5 | 0,
    s = 0x9e3779b9 | 0;
  const mix = v => {
    F[0] = v;
    h = Math.imul(h ^ W[0], 0x01000193);
    h = Math.imul(h ^ W[1], 0x01000193);
  };
  const next = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  for (let i = 0; i < 512; i++) {
    const a = (next() - 0.5) * 40,
      b = (next() - 0.5) * 40,
      c = next() * 2 - 1,
      d = next() * 1000 + 1e-3;
    mix(M.sin(a));
    mix(M.cos(b));
    mix(M.tan(c));
    mix(M.atan(a));
    mix(M.atan2(a, b));
    mix(M.asin(c));
    mix(M.acos(c));
    mix(M.exp(c * 20));
    mix(M.log(d));
    mix(M.log2(d));
    mix(M.pow(d, c * 3));
    mix(a ** 2);
    mix(M.hypot(a, b));
    mix(M.hypot(a, b, c));
    mix(M.sqrt(d));
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

installDetMath();
