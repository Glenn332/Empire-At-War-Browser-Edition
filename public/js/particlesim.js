const TAU = Math.PI * 2;
const SAMPLES = 32;

export function sampleGroup(g, out) {
  switch (g.type) {
    case 1:
      for (let i = 0; i < 3; i++) out[i] = g.min[i] + Math.random() * (g.max[i] - g.min[i]);
      break;
    case 2:
      for (let i = 0; i < 3; i++) out[i] = (Math.random() * 2 - 1) * g.cube;
      break;
    case 3: {
      const z = Math.random() * 2 - 1,
        a = Math.random() * TAU,
        s = Math.sqrt(1 - z * z);
      const rad = g.sphereEdge ? g.sphereR : Math.random() * g.sphereR;
      out[0] = Math.cos(a) * s * rad;
      out[1] = Math.sin(a) * s * rad;
      out[2] = z * rad;
      break;
    }
    case 4: {
      const a = Math.random() * TAU,
        rad = g.cylEdge ? g.cylR : Math.random() * g.cylR;
      out[0] = Math.cos(a) * rad;
      out[1] = Math.sin(a) * rad;
      out[2] = Math.random() * g.cylH;
      break;
    }
    default:
      out[0] = g.point[0];
      out[1] = g.point[1];
      out[2] = g.point[2];
  }
  return out;
}

export function sampleTrack(table, k) {
  const x = k * (SAMPLES - 1),
    i = x | 0;
  if (i < 1) return table[0];
  if (i >= SAMPLES - 1) return table[SAMPLES - 1];
  return table[i] + (table[i + 1] - table[i]) * (x - i);
}

class Batch {
  constructor(key, desc) {
    this.key = key;
    this.desc = desc;
    this.told = false;
    this.cap = 256;
    this.count = 0;
    this.center = new Float32Array(this.cap * 4);
    this.tint = new Float32Array(this.cap * 4);
    this.cell = new Float32Array(this.cap * 4);
    this.slot = new Float32Array(this.cap);
    this.dir = desc.stretch ? new Float32Array(this.cap * 4) : null;
  }
  grow() {
    const n = (this.cap *= 2),
      g = (old, per) => {
        const a = new Float32Array(n * per);
        a.set(old);
        return a;
      };
    this.center = g(this.center, 4);
    this.tint = g(this.tint, 4);
    this.cell = g(this.cell, 4);
    this.slot = g(this.slot, 1);
    if (this.dir) this.dir = g(this.dir, 4);
  }
  stretchLast(x, y, z, w) {
    const i = (this.count - 1) * 4,
      d = this.dir;
    d[i] = x;
    d[i + 1] = y;
    d[i + 2] = z;
    d[i + 3] = w;
  }
  add(x, y, z, half, r, g, b, a, col, row, cellSize, angle, slot) {
    if (this.count >= this.cap) {
      if (this.cap >= 16384) return false;
      this.grow();
    }
    const n = this.count++,
      i = n * 4;
    const c = this.center,
      t = this.tint,
      u = this.cell;
    c[i] = x;
    c[i + 1] = y;
    c[i + 2] = z;
    c[i + 3] = half;
    t[i] = r;
    t[i + 1] = g;
    t[i + 2] = b;
    t[i + 3] = a;
    u[i] = col;
    u[i + 1] = row;
    u[i + 2] = cellSize;
    u[i + 3] = angle;
    this.slot[n] = slot;
    return true;
  }
}

const _v = [0, 0, 0],
  _t = [0, 0, 0];

export function basisOf(e) {
  const b = [];
  for (let c = 0; c < 3; c++) {
    const x = e[c * 4],
      y = e[c * 4 + 1],
      z = e[c * 4 + 2],
      l = Math.hypot(x, y, z) || 1;
    b.push(x / l, y / l, z / l);
  }
  return b.every((v, i) => Math.abs(v - (i % 4 === 0 ? 1 : 0)) < 1e-4) ? null : b;
}

const turn = (B, v) => {
  const x = v[0],
    y = v[1],
    z = v[2];
  v[0] = B[0] * x + B[3] * y + B[6] * z;
  v[1] = B[1] * x + B[4] * y + B[7] * z;
  v[2] = B[2] * x + B[5] * y + B[8] * z;
  return v;
};
const cl = v => (v < 0 ? 0 : v > 255 ? 1 : v / 255);

export function wrapCube(h, v) {
  const e = h + h;
  let d;
  if (v < -h) {
    d = -h - v;
    if (e <= d) d -= Math.trunc(d / e);
    v = h - d;
  }
  if (h < v) {
    d = v - h;
    if (e <= d) d -= Math.trunc(d / e);
    v = d - h;
  }
  return v;
}

export function weatherOrigin(e, f, out) {
  const o = e.weatherOffset,
    h = e.pos.cube;
  out[0] = f.x + (f.dx || 0) * o;
  out[1] = f.y + (f.dy || 0) * o;
  out[2] = f.z + (f.dz || 0) * o;
  for (let i = 0; i < 3; i++) out[3 + i] = h > 0 ? out[i] - 2 * h * Math.trunc((0.5 / h) * out[i]) : 0;
  return out;
}

export function weatherFade(e, dist) {
  const a = e.weatherFadeStart,
    b = e.weatherFadeLength;
  if (dist < a) return 0;
  return dist < a + b && b !== 0 ? (dist - a) / b : 1;
}

const _o = new Float64Array(6);

export const WIND = 9;
const _near = [];
export function windNear(D, parts, f) {
  if (!D || !D.length || !parts.length) return null;
  let reach = 0;
  for (const p of parts) if (p.world) reach = Math.max(reach, Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z));
  _near.length = 0;
  for (let j = 0; j + WIND <= D.length; j += WIND)
    if (Math.hypot(D[j] - f.x, D[j + 1] - f.y, D[j + 2] - f.z) < reach + D[j + 6]) _near.push(j);
  return _near.length ? _near : null;
}

export function windPush(D, near, p, dt) {
  for (const j of near) {
    const ox = p.x - D[j],
      oy = p.y - D[j + 1],
      oz = p.z - D[j + 2],
      vx = D[j + 3],
      vy = D[j + 4],
      vz = D[j + 5],
      dist = Math.hypot(ox, oy, oz),
      t = dist / D[j + 6];
    if (!(t < 1)) continue;
    const vl = Math.hypot(vx, vy, vz),
      d = dist > 0 && vl > 0 ? (ox * vx + oy * vy + oz * vz) / (dist * vl) : 0,
      a = D[j + 8];
    if (a < (a <= 0 ? -(d + 1) / 2 : (d + 1) / 2)) continue;
    const k = D[j + 7] * (1 - 2 * Math.abs(t - 0.5)) * dt;
    p.vx += vx * k;
    p.vy += vy * k;
    p.vz += vz * k;
  }
}

class System {
  constructor(sim, def, f, opts) {
    this.sim = sim;
    this.def = def;
    this.points = opts.points || null;
    this.basis = opts.basis || null;
    this.scale = opts.scale || 1;
    this.slot = opts.slot ?? -1;
    this.density = 1;
    this.near = true;
    this.emitting = true;
    this.age = 0;
    this.maxEmit = opts.maxEmit ?? Infinity;
    this.dead = false;
    this.visible = true;
    this.f = { x: 0, y: 0, z: 0, rot: 0, roll: 0, scale: 1, vx: 0, vy: 0, bright: 1, dx: 0, dy: 0, dz: 0, lr: 0, ll: 0, lt: 0, ...f };
    this.previousX = this.f.x;
    this.previousY = this.f.y;
    this.previousZ = this.f.z;
    this.emitters = def.emitters
      .filter(e => !e.heat || sim.heatOn)
      .map(e => ({
        e,
        time: 0,
        next: e.delay,
        bursts: 0,
        parts: [],
        trailAcc: 0,
        pointIdx: 0,
        accel: this.basis ? turn(this.basis, [...e.accel]) : e.accel
      }));
    for (const s of this.emitters) s.trailState = s.e.trail ? this.emitters.find(o => o.e === s.e.trail) : null;
    for (const s of this.emitters) if (s.e.weather) for (let i = emitterPoolSize(s.e); i > 0 && sim.total <= sim.cap; i--) this.spawnWeather(s);
    // the effect starts already run for its longest skip time, every emitter together, in steps of a tenth of a second
    const skip = Math.max(0, ...this.emitters.map(s => s.e.skipTime || 0));
    for (let t = 0; t < skip - 1e-6; t += 0.1) for (const s of this.emitters) this.stepEmitter(s, 0.1);
  }

  spawnWeather(s) {
    const e = s.e;
    sampleGroup(e.pos, _v);
    const p = {
      life: e.lifetime * (1 - Math.random() * e.randLife),
      age: Math.random() * e.lifetime,
      x: _v[0],
      y: _v[1],
      z: _v[2],
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      size: 1 + (Math.random() * 2 - 1) * e.randScale,
      angle: 0,
      flip: e.randRotDir && Math.random() < 0.5,
      cr: (Math.random() * e.randColor[0] * 100) | 0,
      cg: 0,
      cb: 0,
      ca: -((Math.random() * e.randColor[3] * 100) | 0),
      world: true
    };
    sampleGroup(e.vel, _v);
    p.vx = _v[0];
    p.vy = _v[1];
    p.vz = _v[2];
    p.cg = e.greyRand ? p.cr : (Math.random() * e.randColor[1] * 100) | 0;
    p.cb = e.greyRand ? p.cr : (Math.random() * e.randColor[2] * 100) | 0;
    if (e.staticRot) p.angle = e.tracks[6][0] * TAU * (1 + (Math.random() * 2 - 1) * e.randRot);
    s.parts.push(p);
    this.sim.total++;
  }

  stepWeather(s, dt) {
    const e = s.e,
      h = e.pos.cube,
      parts = s.parts,
      wrap = this.emitting;
    let n = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.x = wrapCube(h, p.x + p.vx * dt);
      p.y = wrapCube(h, p.y + p.vy * dt);
      p.z = wrapCube(h, p.z + p.vz * dt);
      p.age += dt;
      if (p.age > p.life) {
        if (!wrap) {
          this.sim.total--;
          continue;
        }
        p.age %= p.life;
      }
      if (!e.staticRot) {
        const rs = sampleTrack(e.tracks[6], p.age / p.life);
        if (rs) p.angle += rs * TAU * dt * (1 + (Math.random() * 2 - 1) * e.randRot);
      }
      parts[n++] = p;
    }
    parts.length = n;
  }

  spawn(s, age, at, frameRemaining = 0) {
    const e = s.e,
      f = this.f,
      sc = f.scale * this.scale;
    const total = this.sim.total,
      held = s.parts.length;
    const cap = this.sim.cap;
    const shortEffect = e.shortEffect || this.maxEmit <= SHORT_SYSTEM_SECONDS;
    const budget = shortEffect ? cap : cap * SUSTAINED_SHARE;
    if (
      held > 1500 ||
      total > budget ||
      (!this.near && total > cap * 0.5) ||
      (!shortEffect && held >= 24 && total > budget * 0.75 && Math.random() * budget * 0.25 < total - budget * 0.75)
    )
      return;
    const cr = Math.cos(f.rot),
      sr = Math.sin(f.rot);
    let lx, ly, lz;
    if (at) {
      lx = at[0];
      ly = at[1];
      lz = at[2];
    } else if (e.emitMode && this.points && this.points.length) {
      const pt = this.points[e.emitMode === 3 ? s.pointIdx++ % this.points.length : (Math.random() * this.points.length) | 0];
      lx = pt[0];
      ly = pt[1];
      lz = pt[2];
    } else if (f.ll > 0) {
      const u2 = Math.random(),
        u3 = Math.random(),
        a = Math.random() * TAU;
      let t = (u2 * f.lt) / 2;
      if (u3 < 0.5) t = 1 - t;
      const z = t * f.ll,
        r = (1 - 2 * t) ** 2 * f.lr * (e.pos.cylEdge ? 1 : Math.random());
      const ca = Math.cos(a) * r,
        sa = Math.sin(a) * r,
        hl = Math.hypot(f.dx, f.dy) || 1;
      const bx = hl > 1e-6 ? -f.dy / hl : 1,
        by = hl > 1e-6 ? f.dx / hl : 0,
        cx = f.dy * 0 + -f.dz * by,
        cy = f.dz * bx,
        cz = f.dx * by - f.dy * bx;
      lx = bx * ca + cx * sa + f.dx * z;
      ly = by * ca + cy * sa + f.dy * z;
      lz = cz * sa + f.dz * z;
      sampleGroup(e.vel, _v);
      let vx2 = _v[0],
        vy2 = _v[1],
        vz2 = _v[2];
      const ol2 = Math.hypot(lx, ly, lz);
      let rx2 = 0,
        ry2 = 0,
        rz2 = 0;
      if (e.radialSpeed && ol2 > 1e-4) {
        const k = e.radialSpeed / ol2;
        rx2 = lx * k;
        ry2 = ly * k;
        rz2 = lz * k;
      }
      const q = {
        life: e.lifetime * (1 - Math.random() * e.randLife),
        age: age || 0,
        x: f.x + lx,
        y: f.y + ly,
        z: f.z + lz,
        vx: vx2,
        vy: vy2,
        vz: vz2,
        rx: rx2,
        ry: ry2,
        rz: rz2,
        size: 1 + (Math.random() * 2 - 1) * e.randScale,
        angle: 0,
        flip: e.randRotDir && Math.random() < 0.5,
        cr: (Math.random() * e.randColor[0] * 100) | 0,
        cg: 0,
        cb: 0,
        ca: -((Math.random() * e.randColor[3] * 100) | 0),
        world: true
      };
      q.cg = e.greyRand ? q.cr : (Math.random() * e.randColor[1] * 100) | 0;
      q.cb = e.greyRand ? q.cr : (Math.random() * e.randColor[2] * 100) | 0;
      if (e.staticRot) q.angle = e.tracks[6][0] * TAU * (1 + (Math.random() * 2 - 1) * e.randRot);
      s.parts.push(q);
      this.sim.total++;
      return;
    } else {
      sampleGroup(e.pos, _v);
      if (this.basis) turn(this.basis, _v);
      lx = _v[0] * sc;
      ly = _v[1] * sc;
      lz = _v[2] * sc;
    }
    sampleGroup(e.vel, _v);
    if (this.basis && !at) turn(this.basis, _v);
    let vx = _v[0] * sc,
      vy = _v[1] * sc,
      vz = _v[2] * sc;
    const ol = Math.hypot(lx, ly, lz);
    let rx = 0,
      ry = 0,
      rz = 0;
    if (e.radialSpeed && ol > 1e-4) {
      const k = (e.radialSpeed * sc) / ol;
      rx = lx * k;
      ry = ly * k;
      rz = lz * k;
    }
    const p = {
      life: e.lifetime * (1 - Math.random() * e.randLife),
      age: age || 0,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      size: 1 + (Math.random() * 2 - 1) * e.randScale,
      angle: 0,
      flip: e.randRotDir && Math.random() < 0.5,
      cr: (Math.random() * e.randColor[0] * 100) | 0,
      cg: 0,
      cb: 0,
      ca: -((Math.random() * e.randColor[3] * 100) | 0)
    };
    p.cg = e.greyRand ? p.cr : (Math.random() * e.randColor[1] * 100) | 0;
    p.cb = e.greyRand ? p.cr : (Math.random() * e.randColor[2] * 100) | 0;
    if (e.staticRot) p.angle = e.tracks[6][0] * TAU * (1 + (Math.random() * 2 - 1) * e.randRot);
    if (e.objectSpace && !at) {
      p.x = lx;
      p.y = ly;
      p.z = lz;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.rx = rx;
      p.ry = ry;
      p.rz = rz;
    } else if (at) {
      p.x = lx;
      p.y = ly;
      p.z = lz;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
    } else {
      const ro = f.roll || 0,
        pi = f.pitch || 0;
      if (ro || pi) {
        const co = Math.cos(ro),
          so = Math.sin(ro),
          cq = Math.cos(pi),
          sq = Math.sin(pi),
          tilt = (x, y, z, o) => {
            const ax = x * co + z * so,
              az = z * co - x * so;
            o[0] = ax;
            o[1] = y * cq + az * sq;
            o[2] = az * cq - y * sq;
            return o;
          };
        tilt(lx, ly, lz, _t);
        lx = _t[0];
        ly = _t[1];
        lz = _t[2];
        tilt(vx, vy, vz, _t);
        vx = _t[0];
        vy = _t[1];
        vz = _t[2];
        tilt(rx, ry, rz, _t);
        rx = _t[0];
        ry = _t[1];
        rz = _t[2];
      }
      // Emit along the distance travelled during this frame so fast trails stay continuous.
      p.x = f.x + (this.previousX - f.x) * frameRemaining + cr * lx - sr * ly;
      p.y = f.y + (this.previousY - f.y) * frameRemaining + sr * lx + cr * ly;
      p.z = f.z + (this.previousZ - f.z) * frameRemaining + lz;
      p.vx = cr * vx - sr * vy;
      p.vy = sr * vx + cr * vy;
      p.vz = vz;
      p.rx = cr * rx - sr * ry;
      p.ry = sr * rx + cr * ry;
      p.rz = rz;
    }
    p.world = !e.objectSpace || !!at;
    s.parts.push(p);
    this.sim.total++;
  }

  stepEmitter(s, dt) {
    const e = s.e,
      f = this.f;
    // past its freeze time an emitter stops for good: no new particles, and the ones it has keep their age and
    // place (the galaxy's star field is made this way, a second of stars run ahead and then held still)
    if (s.frozen) return;
    if (e.freezeTime > 0 && s.time + dt > e.freezeTime) s.frozen = true;
    s.time += dt;
    if (e.weather) return this.stepWeather(s, dt);
    if (this.emitting && !e.slave) {
      const cadence = e.emitMode === 3 && !e.burst ? Math.max(e.interval, Math.min(0.25, e.lifetime)) : e.interval;
      while (s.time + 1e-4 >= s.next && (!e.burst || e.nBursts === 0 || s.bursts < e.nBursts)) {
        // a particle that would already have run out within this frame is never made (a bolt's glow lasts a hundredth of
        // a second: made anyway, several of them pile up on every slow frame and the glow grows with the frame time);
        // an effect still shows at least one on its first frame, so a short flash is not lost
        const overdue = s.time - s.next,
          following = s.next + cadence;
        if (overdue + 1e-4 >= e.lifetime && (s.bursts || s.time + 1e-4 >= following)) {
          s.next = following;
          continue;
        }
        const n = (e.burst ? e.perBurst : 1) * (e.emitMode === 3 && this.points ? this.points.length : 1);
        const age = Math.min(overdue, e.lifetime * 0.9) - dt;
        const dens = this.density * (e.burst && n <= 2 ? 1 : this.sim.detail);
        const frameRemaining = !s.bursts || e.objectSpace || e.burst ? 0 : Math.max(0, Math.min(1, overdue / dt));
        for (let i = 0; i < n; i++) if (dens >= 1 || Math.random() < dens) this.spawn(s, age, null, frameRemaining);
        s.bursts++;
        s.next = following;
      }
    }
    const parts = s.parts;
    let n = 0;
    const ax = s.accel[0],
      ay = s.accel[1],
      az = s.accel[2] - e.gravity;
    const k = e.inherit ? e.inheritFraction : 0,
      ix = k * f.vx,
      iy = k * f.vy,
      iz = k * (f.vz || 0);
    const cap = energyCap(e, f.energy ?? 1);
    const W = e.wind && e.windDisturb && dt > 0 ? windNear(this.sim.wind, parts, f) : null;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (i >= cap) {
        parts[n++] = p;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        this.sim.total--;
        continue;
      }
      p.vx += ax * dt;
      p.vy += ay * dt;
      p.vz += az * dt;
      if (W && p.world) windPush(this.sim.wind, W, p, dt);
      if (e.radialAccel) {
        const ox = p.world ? p.x - f.x : p.x,
          oy = p.world ? p.y - f.y : p.y,
          oz = p.world ? p.z - f.z : p.z;
        const l = Math.hypot(ox, oy, oz);
        if (l > 1e-3) {
          const k = (e.radialAccel * dt) / l;
          p.vx += ox * k;
          p.vy += oy * k;
          p.vz += oz * k;
        }
      }
      if (p.world) {
        p.x += (p.vx + p.rx + ix) * dt;
        p.y += (p.vy + p.ry + iy) * dt;
        p.z += (p.vz + p.rz + iz) * dt;
      } else {
        p.x += (p.vx + p.rx) * dt;
        p.y += (p.vy + p.ry) * dt;
        p.z += (p.vz + p.rz) * dt;
      }
      if (!e.staticRot) {
        const rs = sampleTrack(e.tracks[6], p.age / p.life);
        if (rs) p.angle += rs * TAU * dt * (1 + (Math.random() * 2 - 1) * e.randRot);
      }
      parts[n++] = p;
    }
    parts.length = n;
    if (s.trailState && n) {
      const t = s.trailState;
      t.trailAcc += dt * t.e.perSecond;
      const emit = t.trailAcc | 0;
      t.trailAcc -= emit;
      if (emit) {
        const cr = Math.cos(f.rot),
          sr = Math.sin(f.rot),
          co = Math.cos(f.roll || 0),
          so = Math.sin(f.roll || 0),
          cq = Math.cos(f.pitch || 0),
          sq = Math.sin(f.pitch || 0);
        for (const p of parts) {
          let wx = p.x,
            wy = p.y,
            wz = p.z;
          if (!p.world) {
            const lx = p.x * co + p.z * so,
              rz = p.z * co - p.x * so,
              ly = p.y * cq + rz * sq;
            wx = f.x + cr * lx - sr * ly;
            wy = f.y + sr * lx + cr * ly;
            wz = f.z + rz * cq - p.y * sq;
          }
          for (let k = 0; k < emit; k++) this.spawn(t, 0, [wx, wy, wz]);
        }
      }
    }
  }

  update(dt) {
    if ((this.age += dt) > this.maxEmit) this.emitting = false;
    let live = 0,
      pending = false;
    for (const s of this.emitters) {
      this.stepEmitter(s, dt);
      live += s.parts.length;
      const e = s.e;
      if (this.emitting && !e.slave && (!e.burst || e.nBursts === 0 || s.bursts < e.nBursts)) pending = true;
    }
    this.previousX = this.f.x;
    this.previousY = this.f.y;
    this.previousZ = this.f.z;
    if (!live && !pending) this.dead = true;
  }

  draw() {
    if (!this.visible) return;
    const f = this.f,
      cr = Math.cos(f.rot),
      sr = Math.sin(f.rot),
      sc = f.scale * this.scale;
    const co = Math.cos(f.roll || 0),
      so = Math.sin(f.roll || 0),
      cq = Math.cos(f.pitch || 0),
      sq = Math.sin(f.pitch || 0);
    const slot = this.slot;
    for (const s of this.emitters) {
      const e = s.e;
      if (!s.parts.length) continue;
      const batch = this.sim.batch(e);
      const T = e.tracks,
        cell = 1 / e.grid;
      const cap = energyCap(e, this.f.energy ?? 1);
      const wx = e.weather,
        h = e.pos.cube,
        fadeRGB = e.blend === 1 || e.blend === 4,
        fadeA = e.blend === 2 || e.blend === 5 || e.blend === 7,
        stretch = e.stretch ? e.stretchFactor : 0,
        sk = e.maxSpeed > 0 ? 1 / (e.maxSpeed * (wx ? 1 : sc)) : 1e6;
      // a particle that inherits its emitter's motion moves with it, and is stretched by that motion too
      // (a projectile's glow drawn out into a streak along its flight)
      const inherit = stretch && e.inherit ? e.inheritFraction : 0,
        ivx = inherit * (f.vx || 0),
        ivy = inherit * (f.vy || 0),
        ivz = inherit * (f.vz || 0);
      if (wx) weatherOrigin(e, f, _o);
      for (let pi = 0; pi < s.parts.length && pi < cap; pi++) {
        const p = s.parts[pi];
        const k = p.age / p.life;
        const idx = sampleTrack(T[5], k) | 0;
        let x = p.x,
          y = p.y,
          z = p.z,
          at = -1,
          fade = 1;
        if (wx) {
          const dx = wrapCube(h, p.x - _o[3]),
            dy = wrapCube(h, p.y - _o[4]),
            dz = wrapCube(h, p.z - _o[5]);
          x = _o[0] + dx;
          y = _o[1] + dy;
          z = _o[2] + dz;
          fade = weatherFade(e, Math.hypot(_o[0] + _o[0] - dx, _o[1] + _o[1] - dy, _o[2] + _o[2] - dz));
        } else if (!p.world) {
          if (slot >= 0) at = slot;
          else {
            const lx = p.x * co + p.z * so,
              rz = p.z * co - p.x * so,
              ly = p.y * cq + rz * sq,
              lz = rz * cq - p.y * sq;
            x = f.x + cr * lx - sr * ly;
            y = f.y + sr * lx + cr * ly;
            z = f.z + lz;
          }
        }
        const bright = f.bright,
          lit = fadeRGB ? bright * fade : bright;
        const added = batch.add(
          x,
          y,
          z,
          0.5 * sampleTrack(T[4], k) * p.size * (wx ? 1 : sc),
          cl(sampleTrack(T[0], k) + p.cr) * lit,
          cl(sampleTrack(T[1], k) + p.cg) * lit,
          cl(sampleTrack(T[2], k) + p.cb) * lit,
          cl(sampleTrack(T[3], k) + p.ca) * (fadeA ? bright * fade : bright),
          idx % e.grid,
          ((idx / e.grid) | 0) % e.grid,
          cell,
          p.flip ? -p.angle : p.angle,
          at
        );
        if (stretch && added) {
          let vx = p.vx + p.rx,
            vy = p.vy + p.ry,
            vz = p.vz + p.rz;
          if (!p.world) {
            // into the world the way the particle's place was: roll, pitch, then heading (a climbing shot's glow
            // streaks along its climb, not flat along the ground)
            const ax = vx * co + vz * so,
              az = vz * co - vx * so,
              ay = vy * cq + az * sq;
            vz = az * cq - vy * sq;
            vx = cr * ax - sr * ay;
            vy = sr * ax + cr * ay;
          } else {
            vx += ivx;
            vy += ivy;
            vz += ivz;
          }
          batch.stretchLast(vx * sk, vy * sk, vz * sk, stretch);
        }
      }
    }
  }
}

export const FRAME = 24;
export function emitterPoolSize(e) {
  const L = e.weather ? 1 : e.lifetime,
    rate = e.burst ? e.perBurst / Math.max(1e-6, e.burstDelay) : e.perSecond,
    interval = e.burst ? e.burstDelay : 1 / Math.max(1e-6, e.perSecond);
  return Math.min(5003, interval <= L ? Math.ceil(rate * L) : e.burst ? e.perBurst : e.perSecond);
}
export const energyCap = (e, energy) =>
  e.weather && energy < 1 ? Math.ceil(Math.max(0, Math.min(1, energy)) * emitterPoolSize(e)) : Infinity;
export const PARTICLE_CAP = { def: 30000, min: 30000, max: 50000, step: 1000 };
// Emitters that keep running (engines, beams, ambient smoke) stop at this share of the particle budget, so a full
// budget still leaves room for short effects such as explosions, impacts and muzzle flashes.
const SUSTAINED_SHARE = 0.85;
// The blend mode of particles with a normal map, lit by the sun.
const BUMP_BLEND = 11;
const SHORT_SYSTEM_SECONDS = 5;

export class ParticleSim {
  constructor() {
    this.defs = new Map();
    this.systems = new Map();
    this.batches = new Map();
    this.total = 0;
    this.heatOn = false;
    this.heatScene = false;
    this.ownModes = new Set();
    this.detail = 1;
    this.cap = PARTICLE_CAP.def;
    this.wind = null;
  }

  batch(e) {
    let b = e._batch;
    const heat = e.heat && this.heatScene,
      // (a blend mode whose effect the mod brings is drawn with that effect)
      own = !heat && this.ownModes.has(e.blend);
    if (b && b.heat === heat && b.own === own) return b.batch;
    const additive = e.blend === 1 || e.blend === 4;
    const stretch = !!e.stretch && !heat,
      normals = e.blend === BUMP_BLEND && !heat && !own ? e.normals || null : null;
    const key =
      e.texture.toUpperCase() + (heat ? '|H' : own ? '|M' + e.blend : additive ? '|A' : normals ? '|L' + normals.toUpperCase() : '|B') + (e.noDepth ? 'N' : '') + (stretch ? 'S' : '');
    let batch = this.batches.get(key);
    if (!batch)
      this.batches.set(
        key,
        (batch = new Batch(key, { key, texture: e.texture, normals, additive, noDepth: !!e.noDepth, heat: !!heat, stretch, mode: own ? e.blend : null }))
      );
    e._batch = { heat, own, batch };
    return batch;
  }

  create(id, key, f, opts) {
    const def = this.defs.get(key);
    if (!def) return;
    this.systems.set(id, new System(this, def, f, opts));
  }

  step(dt, frames) {
    const dead = [];
    for (let i = 0; i + FRAME <= frames.length; i += FRAME) {
      const id = frames[i],
        s = this.systems.get(id);
      if (!s) continue;
      if (frames[i + 12]) {
        for (const em of s.emitters) this.total -= em.parts.length;
        this.systems.delete(id);
        dead.push(id);
        continue;
      }
      const f = s.f;
      f.x = frames[i + 1];
      f.y = frames[i + 2];
      f.z = frames[i + 3];
      f.rot = frames[i + 4];
      f.roll = frames[i + 5];
      f.scale = frames[i + 6];
      f.vx = frames[i + 7];
      f.vy = frames[i + 8];
      f.bright = frames[i + 13];
      f.dx = frames[i + 14];
      f.dy = frames[i + 15];
      f.dz = frames[i + 16];
      f.lr = frames[i + 17];
      f.ll = frames[i + 18];
      f.lt = frames[i + 19];
      f.vz = frames[i + 20];
      s.visible = frames[i + 9] !== 0;
      s.density = frames[i + 10];
      s.near = frames[i + 21] !== 0;
      f.energy = frames[i + 22];
      f.pitch = frames[i + 23];
      if (frames[i + 11] !== 1) s.emitting = false;
    }
    for (const b of this.batches.values()) b.count = 0;
    for (const [id, s] of this.systems) {
      if (dt > 0) s.update(dt);
      if (s.dead) {
        this.systems.delete(id);
        dead.push(id);
        continue;
      }
      s.draw();
    }
    return dead;
  }
}
