// The page's side of the thread that flies its Starfighter copy's shots (sfcopyworker.js). The page's copy (sfnet.js)
// goes on as before, with the shots that concern its own pilot: theirs, homing ones, and any whose way can come near
// the pilot's craft (the camera without one). Every other shot of the host's is made here as before but flown on the
// thread, on a second copy fed the same news in the same order and told where each of this copy's steps starts and
// ends. After a step the thread says where each such shot is and what each struck or how it ended; just before the
// frame is drawn (sync) this page plays those ends with its own copy's methods (so their sparks, flashes and sounds are
// its own) and puts the shots where the thread has them. A thread that has not answered in time is not waited for: that
// step's shots are flown here, as they were before. ?nocopyworker keeps every shot on the page.
import { pageOverlay } from '../vfs.js';
import { battleSnapshot } from './spaceprobe.js';
import { COPY, END } from './sfcopywire.js';
import { shotPosed, shotMoved, shotShownAt } from './shots.js';

const ON = typeof location === 'undefined' || !new URLSearchParams(location.search).has('nocopyworker');
// How long the page waits for a step's answer before flying that step's shots itself (ms), and after how many such
// steps in a row it stops using the thread.
const WAIT_MS = 6,
  GIVE_UP = 30;
// A shot is near the pilot when it is within REACH of their craft, plus as far as it and the craft (PILOT_SPEED a
// second) can fly towards each other in NEAR_STEPS steps.
const REACH = 500,
  PILOT_SPEED = 1200,
  NEAR_STEPS = 2,
  TICK = 1 / 30;

export function wantsCopyWorker(net) {
  return ON && net.role === 'client' && !net.cfg.inWorker && !!net.world.starfighterMode && typeof SharedArrayBuffer === 'function' && !!globalThis.crossOriginIsolated;
}

export class SfCopyLink {
  constructor(net) {
    this.net = net;
    this.game = net.game;
    this.world = net.world;
    this.remote = new Map(); // id -> a shot flown on the thread
    this.seq = 0; // the copy's steps ended so far
    this.done = 0; // the last of them whose shots are placed
    this.ready = false; // the thread has its copy
    this.live = false; // new shots go to the thread
    this.k = 0; // how far the frame being drawn is between the last two steps (main.js present)
    this.stats = { steps: 0, waited: 0, waitMs: 0, flownHere: 0, overflow: 0, strikes: 0, pilotHits: 0, claimed: 0 };
    this.misses = 0;
    this.ctl = new Int32Array(new SharedArrayBuffer(4 * (COPY.LATEST + 1)));
    this.rowBuf = new SharedArrayBuffer(8 * COPY.SLOTS * COPY.ROW_CAP * COPY.ROW);
    this.outBuf = new SharedArrayBuffer(8 * COPY.SLOTS * COPY.OUT_CAP * COPY.OUT);
    this.rows = new Float64Array(this.rowBuf);
    this.outs = new Float64Array(this.outBuf);
    for (let s = 0; s < COPY.SLOTS; s++) this.ctl[s * COPY.CTL] = -1;
    this.start();
    this.hook();
  }

  start() {
    const g = this.game,
      w = this.world,
      wk = (this.worker = new Worker(new URL('./sfcopyworker.js', import.meta.url), { type: 'module' }));
    wk.onerror = e => this.stop('it failed: ' + e.message);
    wk.onmessage = e => this.hear(e.data);
    wk.postMessage({
      ...battleSnapshot(g, {}, new Map()),
      k: 'run',
      base: new URL('.', location.href).href,
      scenery: (w.sfScenery || []).map(({ type, x, y, z, hitRadius, sfInv, sfScale }) => ({ type: type.name, x, y, z, hitRadius, sfInv, sfScale })),
      me: this.net.cfg.me,
      link: this.net.link,
      ctl: this.ctl.buffer,
      rows: this.rowBuf,
      outs: this.outBuf
    });
  }

  hear(m) {
    if (m.k === 'ready') this.ready = true;
    else if (m.k === 'log') console[m.level === 'warn' ? 'warn' : 'error']('[copy thread] ' + m.text);
    else if (m.k === 'failed') this.stop(m.why);
    else if (m.k === 'vfs') this.answerFile(m);
  }

  async answerFile(m) {
    let result;
    try {
      const o = await pageOverlay();
      if (m.op === 'meta') result = o ? { names: o.names, whole: !!o.whole } : null;
      else if (o) result = await o[m.op](...m.args);
    } catch (e) {
      console.warn('copy thread file', m.op, m.args?.[0], e);
    }
    if (result instanceof ArrayBuffer) result = result.slice(0);
    else if (ArrayBuffer.isView(result)) result = result.slice().buffer;
    this.worker?.postMessage({ k: 'vfsr', id: m.id, result }, result instanceof ArrayBuffer ? [result] : []);
  }

  post(m, transfer) {
    if (this.worker) this.worker.postMessage(m, transfer || []);
  }

  // Where the pilot's craft is, for the thread's copy (which does not fly it).
  pilot() {
    const w = this.world,
      id = w.possessedEntityId || 0,
      u = id ? this.net.byId.get(id) : null;
    return u && !u.dead ? [id, u.x, u.y, u.z || 0, u.heading || 0, u.pitch || 0, u.roll || 0, u.speed || 0] : [id];
  }

  hook() {
    const net = this.net,
      w = this.world,
      g = this.game,
      link = this;
    const message = net.clientMessage,
      bytes = net.clientBytes,
      shot = net.shot;
    // (a batch of news is passed on whole: the thread's copy opens it as this one does)
    let inner = 0;
    net.clientMessage = function (m) {
      if (!inner) link.post({ k: 'm', m, now: net.now() });
      inner++;
      try {
        return message.call(this, m);
      } finally {
        inner--;
      }
    };
    net.clientBytes = function (buf) {
      if (link.worker) {
        const b = buf.slice(0);
        link.post({ k: 'b', b, now: net.now() }, [b]);
      }
      return bytes.call(this, buf);
    };
    net.shot = function (r) {
      const ps = w.projectiles,
        n = ps.length;
      shot.call(this, r);
      if (link.live && ps.length > n) {
        const p = ps[ps.length - 1];
        if (!link.local(p)) {
          p.copyBorn = link.seq;
          link.remote.set(p.id, p);
        }
      }
    };
    const begin = w.updateBegin,
      some = w.updateSome,
      end = w.updateEnd,
      fly = w.updateProjectiles;
    w.updateBegin = function (dt) {
      const p = link.worker ? link.pilot() : null,
        r = begin.call(this, dt);
      if (link.worker) link.post({ k: 'tb', c: net.clock, now: net.now(), p });
      return r;
    };
    // (the page runs a step's units over more than one frame, with news heard in between: the thread does the same)
    w.updateSome = function (n) {
      if (link.worker) link.post({ k: 'ts', n, now: net.now(), p: link.pilot() });
      return some.call(this, n);
    };
    w.updateEnd = function () {
      if (link.worker) link.post({ k: 'te', seq: ++link.seq, now: net.now(), p: link.pilot() });
      return end.call(this);
    };
    // (the shots the thread flies are left out of this copy's own step, and kept in the list for what draws them)
    w.updateProjectiles = function (dt) {
      if ((link.check || link.selfFly) && link.remote.size) return link.flyChecked(this, fly, dt);
      if (!link.remote.size) return fly.call(this, dt);
      const all = this.projectiles,
        mine = [],
        theirs = [];
      for (const p of all) (p.copyBorn !== undefined && link.remote.get(p.id) === p ? theirs : mine).push(p);
      this.projectiles = mine;
      try {
        fly.call(this, dt);
      } finally {
        for (const p of theirs) this.projectiles.push(p);
      }
    };
    const present = g.present;
    g.present = function (k) {
      link.k = k;
      return present.call(this, k);
    };
    g.sfCopy = this;
  }

  // With `check` on, the page flies every shot itself, as before, and notes what became of the thread's (in the
  // thread's terms), for sync to compare with the thread's answer: `checked` and `mismatches` count.
  flyChecked(w, fly, dt) {
    if (this.selfFly && !this.check) {
      fly.call(w, dt);
      const alive = new Set(w.projectiles);
      for (const [id, p] of this.remote) if (!alive.has(p)) this.remote.delete(id);
      return;
    }
    const ids = new Set(this.remote.keys()),
      ends = [],
      note = (kind, p, hit, along, part, x0, y0, z0) =>
        ids.has(p.id) && ends.push([kind, p.id, hit ? hit.id : 0, along, part, x0, y0, z0, p.x, p.y, p.z, p.vx, p.vy, p.vz, p.age, p.flown]);
    const struck = w.shotStruck,
      fliesOn = w.shotFliesOn,
      ended = w.shotEnded;
    w.shotStruck = function (p, k, x0, y0, z0) {
      const hit = this._hitters[k],
        part = this.strikePart;
      note(END.STRIKE, p, hit, this.strikeAlong, part && hit.hardpoints ? hit.hardpoints.indexOf(part) : -1, x0, y0, z0);
      p.copyStruck = true;
      return struck.call(this, p, k, x0, y0, z0);
    };
    w.shotFliesOn = function (p, keep) {
      const on = fliesOn.call(this, p, keep);
      if (!on) p.copyOff = true;
      return on;
    };
    w.shotEnded = function (p) {
      note(p.copyOff || p.copyStruck ? END.OFF : p.hitDone ? END.ROCK : p.point ? END.POINT : END.OFF, p, null, 0, -1, 0, 0, 0);
      return ended.call(this, p);
    };
    try {
      fly.call(w, dt);
    } finally {
      delete w.shotStruck;
      delete w.shotFliesOn;
      delete w.shotEnded;
      if (w.shotStruck !== struck) w.shotStruck = struck;
      if (w.shotFliesOn !== fliesOn) w.shotFliesOn = fliesOn;
      if (w.shotEnded !== ended) w.shotEnded = ended;
    }
    const rows = new Map();
    for (const p of w.projectiles) if (ids.has(p.id)) rows.set(p.id, [p.x, p.y, p.z, p.vx, p.vy, p.vz, p.age, p.flown]);
    for (const id of ids) if (!rows.has(id)) this.remote.delete(id);
    (this.checks ||= new Map()).set(this.seq, { ids, ends, rows });
  }

  // (check: the thread's answer for step s against what the page made of it)
  compare(s) {
    const c = this.checks?.get(s);
    if (!c) return;
    this.checks.delete(s);
    const slot = s % COPY.SLOTS,
      nRows = this.ctl[slot * COPY.CTL + 1],
      nOuts = this.ctl[slot * COPY.CTL + 2],
      R = this.rows,
      O = this.outs,
      r0 = slot * COPY.ROW_CAP * COPY.ROW,
      o0 = slot * COPY.OUT_CAP * COPY.OUT,
      same = (a, b) => a === b || (a !== a && b !== b);
    const st = (this.checkStats ||= { steps: 0, rows: 0, ends: 0, rowMiss: 0, endMiss: 0, missing: 0 });
    st.steps++;
    let j = 0;
    for (let i = 0; i < nOuts; i++) {
      const o = o0 + i * COPY.OUT;
      if (!c.ids.has(O[o + 1])) continue;
      const e = c.ends[j++];
      st.ends++;
      if (!e) {
        st.endMiss++;
        continue;
      }
      for (let k = 0; k < COPY.OUT; k++)
        if (!same(e[k], O[o + k])) {
          st.endMiss++;
          if ((this.firstMiss ||= []).length < 8) this.firstMiss.push({ s, k, page: e, thread: [...O.subarray(o, o + COPY.OUT)], pageIds: c.ends.map(x => x[0] + ':' + x[1]).join(' '), threadIds: [...Array(nOuts).keys()].map(q => O[o0 + q * COPY.OUT] + ':' + O[o0 + q * COPY.OUT + 1]).filter(t => c.ids.has(+t.split(':')[1])).join(' ') });
          break;
        }
    }
    if (j !== c.ends.length) st.endMiss += Math.abs(c.ends.length - j);
    {
      const key = e => e[0] + ':' + e[1] + ':' + e[2],
        mine = new Set(c.ends.map(key)),
        theirs = new Set();
      for (let i = 0; i < nOuts; i++) {
        const o = o0 + i * COPY.OUT;
        if (c.ids.has(O[o + 1])) theirs.add(O[o] + ':' + O[o + 1] + ':' + O[o + 2]);
      }
      const w = this.world,
        pilot = this.net.byId.get(w.possessedEntityId),
        about = k => {
          const u = this.net.byId.get(+k.split(':')[2]),
            p = this.remote.get(+k.split(':')[1]) || null;
          return k + ' ' + (u ? `${u.type?.name}${u === pilot ? ' PILOT' : ''}${pilot && u.squad && u.squad === pilot.squad ? ' MATE' : ''}${u.hyper ? ' HYPER' : ''}` : '-') + (p?.from ? ' from ' + p.from.type?.name : '');
        };
      for (const k of mine) if (!theirs.has(k) && (this.diffs ||= []).length < 12) this.diffs.push('page only ' + about(k));
      for (const k of theirs) if (!mine.has(k) && (this.diffs ||= []).length < 12) this.diffs.push('thread only ' + about(k));
    }
    let seen = 0;
    for (let i = 0; i < nRows; i++) {
      const o = r0 + i * COPY.ROW,
        a = c.rows.get(R[o]);
      if (!c.ids.has(R[o])) continue;
      seen++;
      st.rows++;
      if (!a) {
        st.rowMiss++;
        continue;
      }
      for (let k = 0; k < 8; k++)
        if (!same(a[k], R[o + 1 + k])) {
          st.rowMiss++;
          break;
        }
    }
    st.missing += Math.abs(c.rows.size - seen);
  }

  // Whether a new shot is this page's to fly: one of its pilot's, a homing one, or one near the pilot (claim takes the
  // thread's shots that come near later).
  local(p) {
    if (p.homing || p.remote || p.missile || p.wait > 0 || p.point || p.path) return true;
    const id = this.world.possessedEntityId;
    if (p.from && id && p.from.id === id) return true;
    const at = this.near();
    return !at || this.isNear(p, at);
  }

  // Where the page's shots are wanted: around the pilot's craft, or the camera without one (null when neither is known).
  near() {
    const id = this.world.possessedEntityId,
      u = id ? this.net.byId.get(id) : null,
      at = (this.nearAt ||= { x: 0, y: 0, z: 0 });
    if (u && !u.dead) {
      at.x = u.x;
      at.y = u.y;
      at.z = u.z || 0;
      return at;
    }
    const c = this.game.renderer?.camera?.position;
    if (!c) return null;
    at.x = c.x;
    at.y = c.y;
    at.z = c.z;
    return at;
  }

  isNear(p, at) {
    const sp = p.speed || Math.hypot(p.vx, p.vy, p.vz);
    if (!(sp >= 0) || !(sp < Infinity)) return true;
    const d = REACH + NEAR_STEPS * TICK * (sp + PILOT_SPEED),
      dx = p.x - at.x,
      dy = p.y - at.y,
      dz = p.z - at.z;
    return !(dx * dx + dy * dy + dz * dz >= d * d);
  }

  // After a step's answer: each of the thread's shots that has come near is the page's to fly from the next step on,
  // from where the thread has it (the thread's copy flies every shot, and goes on with its own; what it says of this
  // one is not heard any more).
  claim() {
    const at = this.near();
    for (const [id, p] of this.remote)
      if (!p.copyGone && (!at || this.isNear(p, at))) {
        this.remote.delete(id);
        this.stats.claimed++;
      }
  }

  // Just before the frame is drawn: the steps ended since the last frame, played from the thread's answers.
  sync() {
    if (this.done >= this.seq) return;
    if (!this.worker) return this.flyHere();
    const ctl = this.ctl;
    if (!this.live) {
      // (the thread is still catching up with the copy's steps: the page flies every shot until it has)
      this.done = this.seq;
      if (this.ready && Atomics.load(ctl, COPY.LATEST) >= this.seq - 2) this.live = true;
      return;
    }
    if (this.selfFly) {
      this.done = this.seq;
      this.checks?.clear();
      return;
    }
    if (this.check) {
      const t1 = performance.now();
      while (Atomics.load(ctl, COPY.LATEST) < this.seq && performance.now() - t1 < 50);
      for (let s = this.done + 1; s <= this.seq; s++) if (Atomics.load(ctl, (s % COPY.SLOTS) * COPY.CTL) === s) this.compare(s);
      this.done = this.seq;
      return;
    }
    const t0 = performance.now();
    let waited = false;
    while (Atomics.load(ctl, COPY.LATEST) < this.seq) {
      waited = true;
      if (performance.now() - t0 > WAIT_MS) break;
    }
    this.lastWait = waited ? performance.now() - t0 : 0;
    if (waited) {
      this.stats.waited++;
      this.stats.waitMs += this.lastWait;
    }
    for (let s = this.done + 1; s <= this.seq; s++) {
      const slot = s % COPY.SLOTS;
      if (Atomics.load(ctl, slot * COPY.CTL) !== s || ctl[slot * COPY.CTL + 3]) {
        if (ctl[slot * COPY.CTL + 3]) this.stats.overflow++;
        return this.flyHere();
      }
    }
    this.misses = 0;
    const net = this.net;
    net.stepping++;
    try {
      for (let s = this.done + 1; s <= this.seq; s++) this.play(s);
    } finally {
      net.stepping--;
    }
    this.stats.steps += this.seq - this.done;
    this.done = this.seq;
    this.claim();
    this.drop();
  }

  // The thread has not answered for these steps: their shots are flown here, as the page did before, from where its
  // copy had everything at the step's end (main.js settle puts back what the frame's drawing moved).
  flyHere() {
    const w = this.world,
      g = this.game,
      n = this.seq - this.done;
    this.stats.flownHere += n;
    if (++this.misses >= GIVE_UP) this.stop('it fell behind');
    this.done = this.seq;
    if (!this.remote.size) return;
    g.settle?.();
    const all = w.projectiles,
      mine = [],
      theirs = [];
    for (const p of all) (this.remote.get(p.id) === p ? theirs : mine).push(p);
    w.projectiles = theirs;
    this.net.stepping++;
    let left = theirs;
    try {
      for (let i = 0; i < n; i++) this.flyTheirs(w);
    } finally {
      this.net.stepping--;
      left = w.projectiles;
      w.projectiles = mine;
      for (const p of left) {
        w.projectiles.push(p);
        if (shotPosed(p)) shotMoved(p, false);
      }
      const kept = new Set(left);
      for (const p of theirs) if (!kept.has(p)) this.remote.delete(p.id);
    }
    if (!this.worker)
      for (const p of left) {
        delete p.copyBorn;
        this.remote.delete(p.id);
      }
    g.present?.(this.k);
  }

  flyTheirs(w) {
    const fly = Object.getPrototypeOf(w).updateProjectiles;
    fly.call(w, 1 / 30);
  }

  // One step's answer: the ends, in the order they happened, then where the rest are.
  play(s) {
    const w = this.world,
      net = this.net,
      slot = s % COPY.SLOTS,
      c = slot * COPY.CTL,
      nRows = this.ctl[c + 1],
      nOuts = this.ctl[c + 2],
      R = this.rows,
      O = this.outs,
      r0 = slot * COPY.ROW_CAP * COPY.ROW,
      o0 = slot * COPY.OUT_CAP * COPY.OUT;
    const put = (p, a, o) => {
      p.x = a[o];
      p.y = a[o + 1];
      p.z = a[o + 2];
      p.vx = a[o + 3];
      p.vy = a[o + 4];
      p.vz = a[o + 5];
      p.age = a[o + 6];
      p.flown = a[o + 7];
    };
    for (let i = 0; i < nOuts; i++) {
      const o = o0 + i * COPY.OUT,
        p = this.remote.get(O[o + 1]);
      if (!p || p.copyGone) continue;
      const kind = O[o];
      put(p, O, o + 8);
      if (kind === END.STRIKE) {
        const hit = net.byId.get(O[o + 2]);
        if (!hit) continue;
        const hitters = w._hitters,
          along = w.strikeAlong,
          part = w.strikePart;
        w._hitters = [hit];
        w.strikeAlong = O[o + 3];
        w.strikePart = O[o + 4] >= 0 ? hit.hardpoints?.[O[o + 4]] || null : null;
        try {
          w.shotStruck(p, 0, O[o + 5], O[o + 6], O[o + 7]);
        } finally {
          w._hitters = hitters;
          w.strikeAlong = along;
          w.strikePart = part;
        }
        this.stats.strikes++;
        if (hit.id === w.possessedEntityId) this.stats.pilotHits++;
      } else if (kind === END.ROCK) {
        if (!w.viewFogged(p.x, p.y)) w.fx.hit(p.x, p.y, p.z, 24, p.fx && p.fx.hit);
        p.hitDone = true;
        this.end(p);
      } else if (kind === END.POINT) {
        const range = p.blastRange || 60;
        if (!w.viewFogged(p.point.x, p.point.y)) w.fx.explosion(p.point.x, p.point.y, p.point.z, Math.min(160, range * 0.7), false, p.fx.hit);
        w.areaDamage(p.point.x, p.point.y, range, p.blastDamage ? p.blastDamage * p.mult : p.damage, p.damageType, p.owner, {
          shields: p.shields,
          hull: p.hull,
          proj: p.def,
          z: p.point.z
        });
        this.end(p);
      } else {
        w.shotFliesOn(p, false);
        this.end(p);
      }
    }
    for (let i = 0; i < nRows; i++) {
      const o = r0 + i * COPY.ROW,
        p = this.remote.get(R[o]);
      if (!p || p.copyGone) continue;
      put(p, R, o + 1);
      p.copySeen = s;
      // (as main.js remember has it after a step: where the shot was and where it is now)
      if (shotPosed(p)) shotMoved(p, true);
    }
    // (one the thread no longer has, and has said nothing of, ended without a word: a shot that only flies)
    for (const p of this.remote.values()) if (!p.copyGone && p.copyBorn < s && p.copySeen !== s) this.end(p, true);
  }

  end(p, quiet = false) {
    if (!quiet) this.world.shotEnded(p);
    p.copyGone = true;
  }

  // Ended shots leave the list; the rest are shown where this frame has them between the last two steps.
  drop() {
    const w = this.world,
      store = w.shotStore(),
      k = this.k;
    let n = 0;
    const ps = w.projectiles;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.copyGone) {
        if (this.remote.get(p.id) === p) {
          this.remote.delete(p.id);
          store.release(p.row);
        }
        continue;
      }
      ps[n++] = p;
      if (p.copySeen === this.done && shotPosed(p)) shotShownAt(p, k);
    }
    ps.length = n;
  }

  stop(why) {
    if (why) console.warn('[copy thread] stopped:', why);
    this.worker?.terminate();
    this.worker = null;
    this.live = false;
  }
}
