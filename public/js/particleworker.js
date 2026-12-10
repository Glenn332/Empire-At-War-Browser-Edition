import { ParticleSim } from './particlesim.js';

const sim = new ParticleSim();

const spare = new Map();
const give = buf => {
  const l = spare.get(buf.byteLength);
  if (l) l.push(buf);
  else spare.set(buf.byteLength, [buf]);
};
const take = bytes => {
  const size = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, bytes))));
  const l = spare.get(size);
  return l && l.length ? l.pop() : new ArrayBuffer(size);
};

onmessage = ev => {
  const m = ev.data;
  if (m.type === 'def') sim.defs.set(m.key, m.def);
  else if (m.type === 'create') {
    sim.heatOn = !!m.heatOn;
    sim.create(m.id, m.key, m.f, m.opts);
  } else if (m.type === 'step') {
    sim.detail = m.detail;
    if (m.cap > 0) sim.cap = m.cap;
    sim.wind = m.wind || null;
    sim.heatOn = !!m.heatOn;
    sim.heatScene = !!m.heatScene;
    sim.ownModes = new Set(m.own || []);
    for (const b of m.free || []) give(b);
    const dead = sim.step(m.dt, m.frames);
    // Every batch's columns go in one buffer (centre, tint, cell, slot, then direction, each `count` long, from `at`),
    // passed back and forth with the page: two buffers a message rather than four or five for each batch, which the
    // page's garbage collector had to sweep.
    let size = 0;
    for (const b of sim.batches.values()) if (b.count || !b.told) size += b.count * (b.dir ? 17 : 13);
    const pack = take(size * 4),
      P = new Float32Array(pack),
      batches = [];
    let at = 0;
    const put = (src, n) => {
      P.set(src.subarray(0, n), at);
      at += n;
    };
    for (const b of sim.batches.values()) {
      if (!b.count && b.told) continue;
      const n = b.count,
        out = { key: b.key, count: n, at, dir: !!b.dir };
      put(b.center, n * 4);
      put(b.tint, n * 4);
      put(b.cell, n * 4);
      put(b.slot, n);
      if (b.dir) put(b.dir, n * 4);
      if (!b.told) {
        out.desc = b.desc;
        b.told = true;
      }
      batches.push(out);
    }
    const framesBuf = m.frames.buffer;
    postMessage({ type: 'drawn', batches, pack, dead, total: sim.total, framesBuf }, [pack, framesBuf]);
  }
};
