// Far capital-ship bolts for a page that is not sent them whole (sfnethost.js snapshotFor, link `bolts`): a ship's
// shot past the link's reach goes to the page as a short record, only to be seen. The page flies each one straight
// from where it was fired until where it would stop, and the renderer draws it with the other bolts (render.js). It
// strikes nothing and makes no spark, flash or sound: the battle's own copy of the shot does all of that.

// The first byte of such a packet (a snapshot's is sfnetwire.js SNAP_BYTES), and the bytes of each bolt in it.
export const BOLTS_BYTES = 2;
const HEAD = 11,
  EACH = 29;
// Each bolt's columns on the page:
//   0..2: origin (x, y, z)
//   3..5: velocity (vx, vy, vz)
//   6: stop time, 7: fire time
//   8: width, 9: length, 10: vfx
//   11..13: unit direction (dx, dy, dz), precomputed once in add()
export const FAR_BOLT_STRIDE = 14;
const C = FAR_BOLT_STRIDE;
// rows: [x, y, z, vx, vy, vz, how far it flies, def id, width, length, vfx], as packets of no more than `most` bytes
export function packFarBolts(t, rows, most = Infinity) {
  const per = Math.max(1, Math.min(65535, Math.floor((most - HEAD) / EACH))),
    parts = [];
  for (let a = 0; a < rows.length; a += per) parts.push(packPart(t, rows, a, Math.min(rows.length, a + per)));
  return parts;
}

function packPart(t, rows, a, b) {
  const n = b - a,
    out = new Uint8Array(HEAD + n * EACH),
    dv = new DataView(out.buffer);
  dv.setUint8(0, BOLTS_BYTES);
  dv.setFloat64(1, t);
  dv.setUint16(9, n);
  for (let i = 0, o = HEAD; i < n; i++, o += EACH) {
    const [x, y, z, vx, vy, vz, stop, d, width, length, vfx] = rows[a + i],
      speed = Math.hypot(vx, vy, vz) || 1;
    dv.setFloat32(o, x);
    dv.setFloat32(o + 4, y);
    dv.setFloat32(o + 8, z);
    dv.setInt16(o + 12, Math.round((vx / speed) * 32767));
    dv.setInt16(o + 14, Math.round((vy / speed) * 32767));
    dv.setInt16(o + 16, Math.round((vz / speed) * 32767));
    dv.setUint16(o + 18, Math.min(65535, Math.round(speed)));
    dv.setUint16(o + 20, Math.min(65535, Math.max(0, Math.round(stop))));
    dv.setUint16(o + 22, d);
    dv.setUint16(o + 24, Math.min(65535, Math.round(width * 10)));
    dv.setUint16(o + 26, Math.min(65535, Math.round(length * 10)));
    dv.setUint8(o + 28, Math.min(255, Math.round((vfx || 1) * 10)));
  }
  return out;
}

// The bolts a page is flying, in rows of C numbers.
export class FarBolts {
  // (`net` the page's SfNet client: its defs, and its clock of the battle it shows)
  constructor(net) {
    this.net = net;
    this.n = 0;
    this.cap = 0;
    this.grow(256);
    // (what the renderer is handed for each bolt: one object, refilled)
    this.view = { def: null, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 1, width: 1, length: 1, vfx: 1 };
  }

  grow(cap) {
    const f = new Float64Array(cap * C),
      defs = new Array(cap);
    if (this.f) {
      f.set(this.f);
      for (let i = 0; i < this.n; i++) defs[i] = this.defs[i];
    }
    this.f = f;
    this.defs = defs;
    this.cap = cap;
  }

  // A packet of them (packFarBolts), each with its gun's def from the page's list.
  add(buf) {
    const defs = this.net.defs,
      dv = new DataView(buf),
      t = dv.getFloat64(1),
      n = dv.getUint16(9);
    if (buf.byteLength !== HEAD + n * EACH || !Number.isFinite(t)) return;
    // (a page that has not drawn for a while has only stopped ones to forget)
    if (this.n + n > this.cap) this.prune(t);
    if (this.n + n > this.cap) this.grow(Math.max(this.cap * 2, this.n + n));
    const f = this.f,
      list = this.defs;
    for (let i = 0, o = HEAD; i < n; i++, o += EACH) {
      const def = defs.get(dv.getUint16(o + 22));
      if (!def) continue;
      if (def.num && !(def._cr ??= def.num('Projectile_Custom_Render', 0)) && !(def._sm ??= def.str('Space_Model_Name'))) continue;
      const idx = this.n++,
        k = idx * C;
      f[k] = dv.getFloat32(o);
      f[k + 1] = dv.getFloat32(o + 4);
      f[k + 2] = dv.getFloat32(o + 8);
      const speed = dv.getUint16(o + 18);
      let dx = dv.getInt16(o + 12) / 32767,
        dy = dv.getInt16(o + 14) / 32767,
        dz = dv.getInt16(o + 16) / 32767;
      const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      dx /= dl;
      dy /= dl;
      dz /= dl;
      f[k + 3] = dx * speed;
      f[k + 4] = dy * speed;
      f[k + 5] = dz * speed;
      f[k + 6] = t + dv.getUint16(o + 20) / Math.max(1, speed); // when it stops
      f[k + 7] = t;
      f[k + 8] = dv.getUint16(o + 24) / 10;
      f[k + 9] = dv.getUint16(o + 26) / 10;
      f[k + 10] = dv.getUint8(o + 28) / 10 || 1;
      f[k + 11] = dx;
      f[k + 12] = dy;
      f[k + 13] = dz;
      list[idx] = def;
    }
  }

  // Drops stopped bolts in O(1) per expired bolt via swap-remove.
  prune(t) {
    const f = this.f,
      list = this.defs;
    let i = 0,
      n = this.n;
    while (i < n) {
      const k = i * C;
      if (t >= f[k + 6]) {
        const last = --n;
        if (i !== last) {
          const lk = last * C;
          for (let c = 0; c < C; c++) f[k + c] = f[lk + c];
          list[i] = list[last];
        }
        list[last] = null;
      } else i++;
    }
    this.n = n;
  }

  // The battle's time a frame drawn now shows: the copy's shots are drawn between its last two steps (main.js present),
  // so the bolts are put that far between the clock's last two readings, by the time since it last moved.
  shownAt() {
    const c = this.net.clock,
      now = performance.now();
    if (c === null) return null;
    if (c !== this.lastClock) {
      this.step = this.lastClock === undefined ? 0 : Math.min(0.1, Math.max(0, c - this.lastClock));
      this.lastClock = c;
      this.movedAt = now;
    }
    return c - this.step + Math.min(this.step, (now - this.movedAt) / 1000);
  }

  // Each bolt where it is at the battle's time `t`, handed to `draw` (if any); those that have stopped are dropped.
  each(t, draw) {
    this.prune(t);
    if (!draw) return;
    const f = this.f,
      list = this.defs,
      v = this.view;
    for (let i = 0, n = this.n; i < n; i++) {
      const k = i * C,
        a = t - f[k + 7];
      if (a < 0) continue;
      v.def = list[i];
      v.vx = f[k + 3];
      v.vy = f[k + 4];
      v.vz = f[k + 5];
      v.x = f[k] + v.vx * a;
      v.y = f[k + 1] + v.vy * a;
      v.z = f[k + 2] + v.vz * a;
      v.speed = Math.sqrt(v.vx * v.vx + v.vy * v.vy + v.vz * v.vz) || 1;
      v.width = f[k + 8];
      v.length = f[k + 9];
      v.vfx = f[k + 10];
      draw(v);
    }
  }
}
