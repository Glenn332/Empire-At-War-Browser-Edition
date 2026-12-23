// How a Fleet Battle's roaming corvettes fly (sffleetbattle.js bf2Roamer): from run to run past the enemy's ships, at one
// steady pace, going where the bow points. A few times a second the corvette looks over the ways it could turn, left,
// right, up, down and between, flies each one out ahead against every hull near it (where each will be by then), and
// takes the one nearest its mark that stays clear of them all (corvetteLook). Between looks it steers there as one curve
// (flyCorvette): the turn and the climb build up and ease off together, it leans into the turn, and it never slides,
// stops or steps from one height to the next.
// Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode.

import { floorAt } from './sffloor.js';

const LOOK_EVERY = 0.4, // seconds between looks
  STEPS = 11, // how many places along each way are checked,
  SPAN = [9, 20], // over this many seconds (least and most; about what a right-angled turn and a half takes)
  TURNS = [0, 0.22, -0.22, 0.5, -0.5, 0.9, -0.9, 1.4, -1.4, 2.1, -2.1], // the headings tried, off the mark's (radians)
  LIFTS = [-0.66, -0.4, -0.18, 0, 0.18, 0.4, 0.66], // and the climbs and dives
  STEEPEST = 0.66, // the steepest it climbs or dives (radians)
  NEAR = 30, // closer than this to a hull (beyond its own beam) counts as a hit,
  ROOM = 170, // and closer than this as too close
  KEEP = 0.3, // how much it holds to the way it chose last time
  JUMP_ROOM = 3300, // a ship jumping in or out needs this much of its course behind or ahead of it
  EDGE = 500, // how far inside the edge of the map it stays
  BANK = 0.46, // how far it leans in its tightest turn (radians)
  SPIN_UP = 0.5, // how fast a turn builds up and eases off: this share of its turn rate a second
  PULL = 0.1; // and its pace, this share of its top speed a second

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export const corvetteMethods = {
  // The hulls near corvette u over the next `span` seconds, each as a box { x, y, z, vx, vy, vz (how it moves), axes, half
  // sizes }: ships, wrecks and stations as they lie, tilt and all, a ship in a jump with the course it streaks down, and
  // the map's rocks. (Nebulae and storms are flown through.)
  corvetteHulls(u, reach, span) {
    const list = [];
    for (const o of this.world.units) {
      if (o === u || o.dead || o.isFighter || o.isSquad || o.isPad || !(o.hitA > 0) || o.type?.bool?.('Is_Nebula') || o.type?.bool?.('Is_Ion_Storm')) continue;
      const j = o.hyper,
        leaving = j ? !!j.out : o.sfFlight?.departAt > 0 && o.sfFlight.departAt - this.time < span,
        long = j || leaving ? JUMP_ROOM / 2 : 0,
        x = j && !j.out ? j.tx : o.x,
        y = j && !j.out ? j.ty : o.y;
      if (Math.hypot(x - u.x, y - u.y) > reach + o.hitA + 2 * long) continue;
      const h = o.heading || 0,
        p = o.pitch || 0,
        r = o.roll || 0,
        ch = Math.cos(h),
        sh = Math.sin(h),
        cp = Math.cos(p),
        sp = Math.sin(p),
        cr = Math.cos(r),
        sr = Math.sin(r);
      // (the bow's way, the left side's and the deck's, as the ship is drawn: sim.js placeOnUnit)
      const f = [ch * cp, sh * cp, sp],
        l = [-sh * cr + ch * sp * sr, ch * cr + sh * sp * sr, -cp * sr],
        d = [-sh * sr - ch * sp * cr, ch * sr - sh * sp * cr, cp * cr];
      const box = this.hullHeight(o),
        ahead = (o.hitF || 0) + (leaving ? long : j ? -long : 0),
        left = o.hitL || 0;
      const b = {
        x: x + f[0] * ahead + l[0] * left + d[0] * box.z0,
        y: y + f[1] * ahead + l[1] * left + d[1] * box.z0,
        z: (o.z || 0) + f[2] * ahead + l[2] * left + d[2] * box.z0,
        vx: 0, vy: 0, vz: 0, f, l, d,
        a: o.hitA + long,
        b: o.hitB || o.hitA * 0.5,
        c: box.h
      };
      const W = o.sfWreck,
        P = o.sfFlight?.push;
      if (W) {
        b.vx = W.vx;
        b.vy = W.vy;
        b.vz = W.vz || 0;
      } else if (P) {
        const moved = o === P.victim || P.phase === 'crash';
        b.vx = moved ? P.vx : 0;
        b.vy = moved ? P.vy : 0;
        b.vz = moved ? (o.sfFall?.vz ?? P.vz) : 0;
      } else if (!j && o.speed > 0) {
        b.vx = f[0] * o.speed;
        b.vy = f[1] * o.speed;
        b.vz = o.sfHelm ? f[2] * o.speed : o.sfVz || 0;
      }
      list.push(b);
    }
    for (const o of this.mapBlocks()) {
      if (Math.hypot(o.x - u.x, o.y - u.y) > reach + o.r) continue;
      list.push({ x: o.x, y: o.y, z: o.z, vx: 0, vy: 0, vz: 0, f: [1, 0, 0], l: [0, 1, 0], d: [0, 0, 1], a: o.r, b: o.r, c: o.h });
    }
    return list;
  },

  // The way corvette u steers now: H.h and H.p (heading and climb), and H.pace, the share of its top speed.
  corvetteLook(u, F, H, top) {
    const w = this.world,
      rate = (u.turnRate || 0.1) * 0.85,
      span = clamp(2.4 / rate, SPAN[0], SPAN[1]),
      step = span / STEPS,
      pace = Math.max(u.speed || 0, top * 0.6),
      me = this.hullHeight(u),
      long = u.hitA || 100,
      wide = Math.max(u.hitB || 0, me.h),
      hulls = this.corvetteHulls(u, pace * span + long + ROOM + wide, span),
      ceiling = this.bf2Clearance || Infinity;
    const dx = F.x - u.x,
      dy = F.y - u.y,
      flat = Math.hypot(dx, dy),
      markH = Math.atan2(dy, dx),
      markP = clamp(Math.atan2((F.z ?? 0) - (u.z || 0), Math.max(1, flat)), -STEEPEST, STEEPEST);
    let best = null;
    // How bad it is to go by heading h and climb p: how far that is off the mark and off the last choice, and what it hits.
    const cost = (h, p) => {
      const off = (h0, p0) => Math.hypot(wrap(h - h0) * Math.cos((p + p0) / 2), p - p0);
      let sum = off(markH, markP) + (H.set ? KEEP * off(H.h, H.p) : 0),
        near = Infinity;
      let hd = u.heading,
        pt = u.pitch || 0,
        x = u.x,
        y = u.y,
        z = (u.z || 0) + me.z0;
      for (let k = 0; k < STEPS; k++) {
        // (it turns at its own rate, a second late: a turn takes that to build up)
        const eh = wrap(h - hd),
          ep = p - pt,
          e = Math.hypot(eh, ep),
          m = e > 1e-6 ? Math.min(1, (rate * Math.max(0, k ? step : step - 1)) / e) : 0,
          cp = Math.cos(pt + (ep * m) / 2),
          a = hd + (eh * m) / 2;
        x += Math.cos(a) * cp * pace * step;
        y += Math.sin(a) * cp * pace * step;
        z += Math.sin(pt + (ep * m) / 2) * pace * step;
        hd += eh * m;
        pt += ep * m;
        if (best && sum >= best.sum) return { sum, near }; // (already worse than another way)
        const t = (k + 1) * step,
          bx = x + Math.cos(hd) * Math.cos(pt) * long,
          by = y + Math.sin(hd) * Math.cos(pt) * long,
          bz = z + Math.sin(pt) * long,
          late = 1 - (0.7 * k) / STEPS;
        for (const o of hulls) {
          const cx = o.x + o.vx * t,
            cy = o.y + o.vy * t,
            cz = o.z + o.vz * t;
          let gap = Infinity;
          for (let i = 0; i < 2; i++) {
            const rx = (i ? bx : x) - cx,
              ry = (i ? by : y) - cy,
              rz = (i ? bz : z) - cz;
            const A = Math.max(0, Math.abs(rx * o.f[0] + ry * o.f[1] + rz * o.f[2]) - o.a),
              B = Math.max(0, Math.abs(rx * o.l[0] + ry * o.l[1] + rz * o.l[2]) - o.b),
              C = Math.max(0, Math.abs(rx * o.d[0] + ry * o.d[1] + rz * o.d[2]) - o.c);
            gap = Math.min(gap, Math.sqrt(A * A + B * B + C * C));
          }
          gap -= wide;
          if (gap < NEAR) {
            sum += 12 * late;
            near = Math.min(near, t);
          } else if (gap < ROOM) sum += 0.7 * late * (1 - (gap - NEAR) / (ROOM - NEAR));
        }
        // (the edge of the map, the planet below, and the top and bottom of the battle)
        if (x < w.min.x + EDGE || x > w.max.x - EDGE || y < w.min.y + EDGE || y > w.max.y - EDGE) sum += 1.5 * late;
        if (bz - me.h < floorAt(w, bx, by)) sum += 12 * late;
        else if (Math.abs(bz) > ceiling) sum += 1.5 * late;
      }
      return { sum, near };
    };
    const tryWay = (h, p) => {
      const c = cost(h, p);
      if (!best || c.sum < best.sum - 1e-9) best = { h: wrap(h), p, ...c };
    };
    tryWay(markH, markP);
    // (nothing in the way of its mark: no need to look further)
    if (best.sum > (H.set ? KEEP * Math.hypot(wrap(markH - H.h), markP - H.p) : 0) + 0.02) {
      if (H.set) tryWay(H.h, H.p);
      for (const t of TURNS) {
        if (t) tryWay(markH + t, markP);
        for (const p of LIFTS) tryWay(markH + t, p);
      }
    }
    H.h = best.h;
    H.p = best.p;
    H.set = true;
    // (still about to hit something: it eases off, which tightens its turn)
    H.pace = best.near < span * 0.5 ? 0.55 : 1;
  },

  // Flies a roaming corvette (flyShip calls this).
  flyCorvette(u, dt) {
    const F = u.sfFlight,
      w = this.world,
      top = (F.speed || u.maxSpeed || 20) * (u.engineAlive?.() === false ? 0.35 : 1),
      rate = u.turnRate || 0.1;
    // (how fast it is turning, climbing over and rolling, and how fast each of those is changing)
    let H = u.sfHelm;
    if (!H) {
      H = u.sfHelm = { h: u.heading, p: 0, set: false, pace: 1, next: 0, yaw: 0, yawUp: 0, lift: 0, liftUp: 0, sway: 0, pull: 0 };
      u.speed = Math.max(u.speed || 0, top * 0.7); // (it comes out of its jump under way)
    }
    if (this.time >= H.next) {
      H.next = this.time + LOOK_EVERY;
      // Its run is over once it is at its mark or past it: on to the next, without a pause.
      const dx = F.x - u.x,
        dy = F.y - u.y,
        d = Math.hypot(dx, dy, (F.z ?? 0) - (u.z || 0)),
        st = this.teamState.get(u.player?.team?.id);
      if (st && (d < 450 || (d < 1400 && dx * Math.cos(u.heading) + dy * Math.sin(u.heading) < 0))) this.bf2Roam(st, u);
      this.corvetteLook(u, u.sfFlight, H, top);
    }
    // The turn and the climb as one: the rate it swings its bow at, toward the way it wants, built up and eased off.
    const pitch = u.pitch || 0,
      cp = Math.max(0.5, Math.cos(pitch)),
      eh = wrap(H.h - u.heading) * cp,
      ep = H.p - pitch,
      e = Math.hypot(eh, ep),
      most = rate * SPIN_UP,
      swing = Math.min(rate, 0.7 * e, 0.8 * Math.sqrt(2 * most * e)),
      wantYaw = e > 1e-5 ? (swing * eh) / e : 0,
      wantLift = e > 1e-5 ? (swing * ep) / e : 0,
      soft = Math.min(1, dt * 5);
    H.yawUp += (clamp((wantYaw - H.yaw) * 2.2, -most, most) - H.yawUp) * soft;
    H.liftUp += (clamp((wantLift - H.lift) * 2.2, -most, most) - H.liftUp) * soft;
    H.yaw += H.yawUp * dt;
    H.lift += H.liftUp * dt;
    u.heading = wrap(u.heading + (H.yaw / cp) * dt);
    u.pitch = pitch + H.lift * dt;
    // It leans into the turn (the inside of it down), as far as the turn is tight.
    const roll = u.roll || 0,
      lean = BANK * clamp(H.yaw / rate, -1, 1);
    H.sway += ((lean - roll) * 1.7 - 2.6 * H.sway) * dt;
    u.roll = roll + H.sway * dt;
    // Its pace.
    const pull = clamp((top * H.pace - (u.speed || 0)) * 0.6, -top * PULL * 1.5, top * PULL);
    H.pull += (pull - H.pull) * Math.min(1, dt * 2.5);
    u.speed = clamp((u.speed || 0) + H.pull * dt, 0, Math.max(top, u.speed || 0));
    const flat = Math.cos(u.pitch) * u.speed;
    u.x = clamp(u.x + Math.cos(u.heading) * flat * dt, w.min.x, w.max.x);
    u.y = clamp(u.y + Math.sin(u.heading) * flat * dt, w.min.y, w.max.y);
    u.z = (u.z || 0) + Math.sin(u.pitch) * u.speed * dt;
    u.going = u.speed > 1;
    u.syncObj();
  }
};
