// The battle beyond a Fleet Battle's own (sfbackdrop.js) on a thread of its own: the glows, bolts and smoke of each frame
// worked out here, for the page to copy into its batches (sfbackdroplink.js starts it and asks for them).
import { SfBackdrop } from './sfbackdrop.js';

// Batches as render.js has them, without anything to draw with: the same numbers in the same places.
class Sprites {
  constructor(max) {
    this.max = max;
    this.count = 0;
    this.center = new Float32Array(max * 4);
    this.color = new Float32Array(max * 4);
  }
  begin() {
    this.count = 0;
  }
  add(x, y, z, size, r, g, b, a) {
    if (this.count >= this.max) return;
    const i = this.count++ * 4;
    this.center[i] = x;
    this.center[i + 1] = y;
    this.center[i + 2] = z;
    this.center[i + 3] = size;
    this.color[i] = r;
    this.color[i + 1] = g;
    this.color[i + 2] = b;
    this.color[i + 3] = a;
  }
  end() {}
}

class Bolts {
  constructor(max) {
    this.max = max;
    this.count = 0;
    this.a = new Float32Array(max * 4);
    this.b = new Float32Array(max * 4);
    this.c = new Float32Array(max * 3);
  }
  begin() {
    this.count = 0;
  }
  add(x0, y0, z0, x1, y1, z1, width, r, g, b) {
    if (this.count >= this.max) return;
    const i = this.count++,
      k = i * 4,
      k3 = i * 3;
    this.a[k] = x0;
    this.a[k + 1] = y0;
    this.a[k + 2] = z0;
    this.a[k + 3] = width;
    this.b[k] = x1;
    this.b[k + 1] = y1;
    this.b[k + 2] = z1;
    this.b[k + 3] = 0;
    this.c[k3] = r;
    this.c[k3 + 1] = g;
    this.c[k3 + 2] = b;
  }
  end() {}
}

let backdrop = null;
const eye = { x: 0, y: 0, z: 0 },
  look = { x: 0, y: 0, z: 0 },
  sides = [0, 1, 2, 3].map(() => ({ normal: { x: 0, y: 0, z: 0 }, constant: 0 }));

// Arrays handed back by the page are filled again; until then the batch has new ones.
function refill(batch, names, back) {
  for (const n of names) if (back && back[n] && back[n].length === batch[n].length) batch[n] = back[n];
    else if (!batch[n] || batch[n].buffer.byteLength === 0) batch[n] = new Float32Array(batch.max * (n === 'c' ? 3 : 4));
}

onmessage = e => {
  const m = e.data;
  if (m.k === 'init') {
    const { laid, tints, max } = m;
    backdrop = new SfBackdrop(laid, new Sprites(max.glows), new Bolts(max.bolts), tints, new Sprites(max.smoke));
    return;
  }
  if (m.k !== 'frame' || !backdrop) return;
  const g = backdrop.glows,
    b = backdrop.bolts,
    s = backdrop.smoke;
  refill(g, ['center', 'color'], m.back?.glows);
  refill(b, ['a', 'b', 'c'], m.back?.bolts);
  refill(s, ['center', 'color'], m.back?.smoke);
  [eye.x, eye.y, eye.z] = m.eye;
  [look.x, look.y, look.z] = m.look;
  for (let i = 0; i < 4; i++) {
    const p = sides[i];
    [p.normal.x, p.normal.y, p.normal.z, p.constant] = m.sides.slice(i * 4, i * 4 + 4);
  }
  backdrop.frame(m.t, eye, look, sides);
  const out = {
    k: 'frame',
    t: m.t,
    glows: { count: g.count, center: g.center, color: g.color },
    bolts: { count: b.count, a: b.a, b: b.b, c: b.c },
    smoke: { count: s.count, center: s.center, color: s.color },
    booms: backdrop.booms
  };
  postMessage(out, [g.center.buffer, g.color.buffer, b.a.buffer, b.b.buffer, b.c.buffer, s.center.buffer, s.color.buffer]);
};
