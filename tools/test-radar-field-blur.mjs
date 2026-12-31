import assert from 'node:assert/strict';

let putCalls = 0;
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    let w = 0,
      h = 0;
    return {
      get width() {
        return w;
      },
      set width(v) {
        w = v | 0;
      },
      get height() {
        return h;
      },
      set height(v) {
        h = v | 0;
      },
      getContext() {
        return {
          createImageData(cw, ch) {
            return { width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) };
          },
          putImageData(img) {
            putCalls++;
            this.lastImage = img;
          }
        };
      }
    };
  }
};

const { Radar, blurRadarField } = await import('../public/js/game/radar.js');

function blurRef(src, w0, h0) {
  const out = new Uint8Array(w0 * h0),
    k = [1, 2, 1];
  for (let y = 0; y < h0; y++)
    for (let x = 0; x < w0; x++) {
      let sum = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const xx = Math.min(w0 - 1, Math.max(0, x + i)),
            yy = Math.min(h0 - 1, Math.max(0, y + j));
          sum += src[yy * w0 + xx] * k[i + 1] * k[j + 1];
        }
      out[y * w0 + x] = sum >> 4;
    }
  return out;
}

let seed = 42;
const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24;

// 1. Exact byte-for-byte parity across degenerate and normal sizes (binary masks and arbitrary bytes)
for (const [w, h] of [
  [1, 1],
  [1, 7],
  [7, 1],
  [2, 2],
  [3, 5],
  [13, 19],
  [64, 48]
]) {
  for (const binary of [true, false]) {
    const src = new Uint8Array(w * h);
    for (let i = 0; i < src.length; i++) src[i] = binary ? (next() > 180 ? 255 : 0) : next();
    const expected = blurRef(src, w, h);
    const actual = blurRadarField(src, w, h);
    assert.deepEqual(actual, expected, `mismatch at ${w}x${h} (binary=${binary})`);
  }
}

// 2. Speed benchmark at 520x520
const W = 520,
  H = 520,
  big = new Uint8Array(W * H);
for (let i = 0; i < big.length; i++) big[i] = next() > 200 ? 255 : 0;
// warm up
blurRef(big, W, H);
blurRadarField(big, W, H);
const t0 = performance.now();
const refOut = blurRef(big, W, H);
const refMs = performance.now() - t0;
const t1 = performance.now();
const sepOut = blurRadarField(big, W, H);
const sepMs = performance.now() - t1;
assert.deepEqual(sepOut, refOut, '520x520 parity');

// 3. fieldLayer caching across repeated calls, resize, and world swap
const radar = Object.create(Radar.prototype);
const S = { field: [128, 128, 250, 255], fieldBorder: [98, 98, 150, 255] };
const w1 = { radarFields: [{ x: 0, y: 0, rx: 100, ry: 80 }] };
const w2 = { radarFields: [{ x: 50, y: -30, rx: 60, ry: 60 }] };
const X = x => 64 + x * 0.2,
  Y = y => 64 - y * 0.2;

putCalls = 0;
for (let i = 0; i < 50; i++) radar.fieldLayer(w1, 128, 128, X, Y, 0.2, 0.2, S);
assert.equal(putCalls, 1, 'same world & size rebuilds once');
radar.fieldLayer(w1, 160, 160, X, Y, 0.2, 0.2, S);
assert.equal(putCalls, 2, 'resize triggers rebuild');
radar.fieldLayer(w2, 160, 160, X, Y, 0.2, 0.2, S);
assert.equal(putCalls, 3, 'new world with same field count must rebuild');

console.log(
  JSON.stringify({
    refMs: Number(refMs.toFixed(2)),
    sepMs: Number(sepMs.toFixed(2)),
    speedup: Number((refMs / Math.max(0.01, sepMs)).toFixed(2))
  })
);
console.log('radar field blur ok');
