const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const PACE = { speed: 0.6, turn: 0.72 };
const FILL = { every: 0.6, out: 260 };
const FLIGHT = { size: 4, reach: 1400, keep: 2600, every: 1 };
const FORCE = { size: 3, reach: 2800, keep: 5000, every: 2 };
const SHIPS = new Set(['CORVETTE', 'FRIGATE', 'CAPITAL', 'SUPER']);
const SLOTS = [
  [-55, 50, 10],
  [-55, -50, -10],
  [-110, 0, 18]
];

export const fleetCfg = () => ({
  cap: Math.round(clamp(+globalThis.spaceShooterCap || 50, 10, 150)),
  tickets: Math.round(clamp(+globalThis.spaceShooterTickets || 300, 50, 1000))
});

export class SpaceDirector {
  constructor(shooter) {
    this.s = shooter;
    this.game = shooter.game;
    this.w = shooter.world;
    const C = fleetCfg();
    this.cap = C.cap;
    this.ticketStart = C.tickets;
    this.sides = null;
    this.paced = new WeakSet();
    this.flights = [];
    this.forces = [];
    this.flightOf = new WeakMap();
    this.forceOf = new WeakMap();
    this.splitAt = 0;
    this.flightAt = 0;
    this.forceAt = 0;
    this.fillAt = 0;
    this.w.flightWing = (u, s, top, low) => this.flightWing(u, s, top, low);
  }

  init() {
    const w = this.w,
      sides = new Map();
    for (const p of w.players) {
      if (p.id < 0 || p.team.mapSide) continue;
      let S = sides.get(p.team);
      if (!S) sides.set(p.team, (S = { team: p.team, players: [], tickets: this.ticketStart, types: [], next: 0, sent: 0, field: 0, full: false }));
      S.players.push(p);
    }
    const add = (S, t, n = 1) => {
      if (!t) return;
      for (let i = 0; i < n; i++) S.types.push(t);
    };
    for (const u of w.units) {
      const S = !u.dead && sides.get(u.player.team);
      if (!S || !u.garrison || !u.garrison.length) continue;
      for (const g of u.garrison) add(S, g.type, g.type.bool('Is_Bomber') ? 1 : 2);
    }
    for (const q of w.squads) {
      const S = !q.dead && sides.get(q.player.team);
      if (S && !S.types.includes(q.type)) add(S, q.type, q.isBomber ? 1 : 2);
    }
    this.sides = sides;
  }

  step(real) {
    const w = this.w;
    if (!this.sides) {
      if (w.time < 0.5) return;
      this.init();
    }
    this.pace();
    if (w.time - this.splitAt >= 0.25) {
      this.splitAt = w.time;
      this.split();
    }
    if (w.time - this.fillAt >= FILL.every) {
      this.fillAt = w.time;
      this.fill();
    }
    if (w.time - this.flightAt >= FLIGHT.every) {
      this.flightAt = w.time;
      this.organize();
    }
    if (w.time - this.forceAt >= FORCE.every) {
      this.forceAt = w.time;
      this.taskForces();
    }
  }

  pace() {
    for (const u of this.w.units) {
      if (!u.isFighter || this.paced.has(u)) continue;
      this.paced.add(u);
      u.maxSpeed *= PACE.speed;
      u.minSpeed *= PACE.speed;
      u.turnRate *= PACE.turn;
      u.speed = Math.min(u.speed, u.maxSpeed);
      const q = u.squad;
      if (q) q.speed = Math.min(...q.fighters.map(f => f.maxSpeed));
    }
  }

  split() {
    const w = this.w,
      list = w.squads;
    for (let i = 0, n = list.length; i < n; i++) {
      const q = list[i];
      if (q.dead || q.fighters.length < 2 || q.pilot || q.hyper || q.fighters.some(f => f.hyper || f.dead)) continue;
      w.splitSquad(q);
    }
  }

  count(S) {
    let n = 0;
    for (const u of this.w.units) if (u.isFighter && !u.dead && u.player.team === S.team && u.player.id >= 0) n++;
    return n;
  }

  source(S) {
    let best = null,
      bv = -1;
    for (const u of this.w.units) {
      if (u.dead || u.hyper || u.player.team !== S.team || u.isFighter) continue;
      let bays = 0;
      for (const h of u.hardpoints) if (h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive) bays++;
      if (!bays) continue;
      const v = (u.isStation ? 10 : 1) + bays;
      if (v > bv) {
        bv = v;
        best = u;
      }
    }
    return best;
  }

  fill() {
    const w = this.w,
      human = this.game.human;
    for (const S of this.sides.values()) {
      S.field = this.count(S);
      if (S.field >= this.cap) S.full = true;
      if (S.field >= this.cap || (S.full && S.tickets <= 0) || !S.types.length) continue;
      const type = S.types[S.next++ % S.types.length],
        player = S.players.includes(human) ? human : S.players.find(p => !p.dead && p.id >= 0) || S.players[0],
        src = this.source(S);
      let q = null;
      if (src) {
        let bay = null;
        const bays = src.hardpoints.filter(h => h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive);
        bay = bays[Math.floor(Math.random() * bays.length)];
        const p = bay.worldPos({}),
          h = src.heading || 0;
        q = w.spawn(type, src.player.team === player.team ? player : src.player, p.x, p.y, h);
        if (q && q.isSquad) {
          q.carrier = src;
          for (const f of q.fighters) {
            f.z = src.z;
            f.launchZ = 1;
          }
          const out = FILL.out + (src.radius || 0);
          q.setOrder({ kind: 'move', x: clamp(p.x + Math.cos(h) * out, w.min.x, w.max.x), y: clamp(p.y + Math.sin(h) * out, w.min.y, w.max.y) });
        }
      } else {
        const at = this.entry(S);
        if (at) q = w.spawn(type, player, at.x, at.y, at.h, { hyperspace: true });
      }
      if (q) {
        const n = q.isSquad ? q.fighters.length : 1;
        if (S.full) S.tickets = Math.max(0, S.tickets - n);
        S.sent += n;
        S.field += n;
      }
    }
  }

  entry(S) {
    const w = this.w;
    let x = 0,
      y = 0,
      n = 0,
      ex = 0,
      ey = 0,
      en = 0;
    for (const u of w.units) {
      if (u.dead || u.player.id < 0 || (!u.isMobile && !u.isStation)) continue;
      if (u.player.team === S.team) {
        x += u.x;
        y += u.y;
        n++;
      } else {
        ex += u.x;
        ey += u.y;
        en++;
      }
    }
    const cx = (w.min.x + w.max.x) / 2,
      cy = (w.min.y + w.max.y) / 2;
    const ox = n ? x / n : cx,
      oy = n ? y / n : cy,
      tx = en ? ex / en : cx,
      ty = en ? ey / en : cy,
      h = Math.atan2(ty - oy, tx - ox),
      j = (Math.random() - 0.5) * 900;
    return {
      x: clamp(ox - Math.cos(h) * 900 - Math.sin(h) * j, w.min.x + 200, w.max.x - 200),
      y: clamp(oy - Math.sin(h) * 900 + Math.cos(h) * j, w.min.y + 200, w.max.y - 200),
      h
    };
  }

  singleOk(q) {
    return !q.dead && q.fighters.length === 1 && !q.hyper && !q.fighters[0].hyper && !q.fighters[0].dead && q.player.id >= 0 && !(this.s.fleet && this.s.fleet.has(q));
  }

  release(q) {
    const F = this.flightOf.get(q);
    if (F) {
      const i = F.members.indexOf(q);
      if (i >= 0) F.members.splice(i, 1);
    }
    this.flightOf.delete(q);
    if (q.wingLead) {
      q.wingLead = undefined;
      q.flight = undefined;
      q.held = false;
      q.noAI = q.aiWas;
      if (!q.dead && !q.pilot) q.setOrder({ kind: 'idle' });
    }
  }

  playerFlight() {
    const me = this.s.ent;
    return me && me.isSquad ? this.flights.find(F => F.lead === me) || null : null;
  }

  wingmen(n = 3) {
    const me = this.s.ent,
      u = this.s.me;
    if (!me || !me.isSquad || !u) return;
    let F = this.flightOf.get(me);
    if (F && F.lead !== me) {
      const old = F;
      this.release(me);
      if (!old.members.length) this.flights.splice(this.flights.indexOf(old), 1);
      F = null;
    }
    if (!F) {
      for (const G of this.flights)
        if (G.lead === me) F = G;
      if (!F) {
        F = { lead: me, members: [], team: me.player.team, bomber: !!me.isBomber };
        this.flights.push(F);
      }
      this.flightOf.set(me, F);
    }
    const pool = this.w.squads
      .filter(q => q !== me && this.singleOk(q) && q.player === me.player && !q.pilot && !this.flightOf.has(q))
      .map(q => [q, (q.fighters[0].x - u.x) ** 2 + (q.fighters[0].y - u.y) ** 2])
      .filter(([, d]) => d < 3000 * 3000)
      .sort((a, b) => a[1] - b[1]);
    for (const [q] of pool) {
      if (F.members.length >= n) break;
      this.join(F, q);
    }
  }

  join(F, q) {
    const was = this.flightOf.get(q);
    if (was === F) return;
    if (was) this.release(q);
    F.members.push(q);
    this.flightOf.set(q, F);
    q.aiWas = q.noAI;
    q.noAI = true;
    q.aiPlan = null;
    q.held = true;
    q.wingLead = F.lead;
    q.flight = F;
  }

  organize() {
    const w = this.w,
      Fs = this.flights;
    for (let i = Fs.length - 1; i >= 0; i--) {
      const F = Fs[i],
        L = F.lead,
        lu = L.fighters[0],
        playerLed = !!L.pilot;
      if (L.dead || !lu || lu.dead) {
        const rest = F.members.slice();
        for (const q of rest) this.release(q);
        this.flightOf.delete(L);
        Fs.splice(i, 1);
        continue;
      }
      for (const q of F.members.slice()) {
        const f = q.fighters[0];
        if (!this.singleOk(q) || q.pilot || !f || (f.x - lu.x) ** 2 + (f.y - lu.y) ** 2 > FLIGHT.keep * FLIGHT.keep) this.release(q);
      }
      if (!F.members.length && !playerLed && this.flightOf.get(L) === F) {
        this.flightOf.delete(L);
        Fs.splice(i, 1);
      }
    }
    for (const q of w.squads) {
      if (!this.singleOk(q) || q.pilot || this.flightOf.has(q)) continue;
      const f = q.fighters[0];
      let best = null,
        bd = FLIGHT.reach * FLIGHT.reach;
      for (const F of Fs) {
        if (F.team !== q.player.team || F.lead.pilot || !!F.bomber !== !!q.isBomber || F.members.length >= FLIGHT.size - 1 || F.lead.player !== q.player) continue;
        const lu = F.lead.fighters[0],
          d = (lu.x - f.x) ** 2 + (lu.y - f.y) ** 2;
        if (d < bd) {
          bd = d;
          best = F;
        }
      }
      if (best) this.join(best, q);
      else {
        const F = { lead: q, members: [], team: q.player.team, bomber: !!q.isBomber };
        Fs.push(F);
        this.flightOf.set(q, F);
      }
    }
    for (const F of Fs) this.sync(F);
  }

  sync(F) {
    const L = F.lead,
      sh = this.s,
      playerLed = !!L.pilot;
    let T = null;
    if (playerLed) T = sh.wingMode === 'attack' && sh.target && !sh.target.dead ? sh.target : null;
    else if (L.order && L.order.kind === 'attack' && L.order.target && !L.order.target.dead) T = L.order.target;
    else if (L.mode === 'combat' && L.target && !L.target.dead) T = L.target;
    if (T && T.isFighter && T.squad) T = T.squad;
    const lu = L.fighters[0],
      O = L.order,
      go = !T && !playerLed && O && (O.kind === 'move' || O.kind === 'attackmove') && O.x !== undefined ? O : null;
    for (const q of F.members) {
      if (T) {
        if (!(q.order && q.order.kind === 'attack' && q.order.target === T)) q.setOrder({ kind: 'attack', target: T, held: true });
      } else if (go) {
        const o = q.order;
        if (!(o && o.kind === 'attackmove' && Math.abs(o.x - go.x) < 300 && Math.abs(o.y - go.y) < 300)) q.setOrder({ kind: 'attackmove', x: go.x, y: go.y, held: true });
      } else if (q.mode !== 'combat' && lu && !(q.order && q.order.kind === 'attackmove' && Math.abs(q.order.x - lu.x) < 400 && Math.abs(q.order.y - lu.y) < 400))
        q.setOrder({ kind: 'attackmove', x: lu.x, y: lu.y, held: true });
    }
  }

  flightWing(u, q, top, low) {
    const F = q.flight,
      L = q.wingLead,
      lu = L && L.fighters[0];
    if (!F || !lu || lu.dead) return null;
    const i = Math.max(0, F.members.indexOf(q));
    if (L.pilot) return L.pilot.wing(u, lu, top, low, i);
    const sl = SLOTS[i % SLOTS.length],
      ch = Math.cos(lu.heading),
      sn = Math.sin(lu.heading),
      px = lu.x + ch * sl[0] - sn * sl[1],
      py = lu.y + sn * sl[0] + ch * sl[1],
      ahead = Math.max(lu.speed, u.speed, 30) / Math.max(0.1, u.turnRate),
      behind = (px - u.x) * ch + (py - u.y) * sn,
      v = clamp((lu.speed || 0) + clamp(behind * 1.2, -top * 0.5, top * 0.8), low * 0.6, top * 1.5),
      out = (this.wOut ||= { x: 0, y: 0, z: 0, v: 0, k: 1, fire: null });
    out.x = px + ch * ahead;
    out.y = py + sn * ahead;
    out.z = lu.z + sl[2];
    out.v = v;
    out.k = v > top && top > 0 ? v / top : 1;
    out.fire = null;
    return out;
  }

  shipOk(u) {
    const sh = this.s;
    return (
      !u.dead &&
      !u.hyper &&
      !u.suspended &&
      u.isMobile &&
      !u.isFighter &&
      !u.squad &&
      u.player.id >= 0 &&
      SHIPS.has(u.sizeClass) &&
      u.hasWeapons &&
      !u.isSpecialWeapon &&
      !u.pilot &&
      !(sh.fleet && sh.fleet.has(u))
    );
  }

  freeShip(u) {
    const F = this.forceOf.get(u);
    if (F) {
      const i = F.members.indexOf(u);
      if (i >= 0) F.members.splice(i, 1);
    }
    this.forceOf.delete(u);
    if (u.tfHeld) {
      u.tfHeld = false;
      u.held = false;
      u.noAI = u.aiWas;
      if (!u.dead && !u.pilot) u.setOrder({ kind: 'idle' });
    }
  }

  taskForces() {
    const w = this.w,
      Fs = this.forces;
    for (let i = Fs.length - 1; i >= 0; i--) {
      const F = Fs[i],
        L = F.lead;
      if (!this.shipOk(L)) {
        for (const u of F.members.slice()) this.freeShip(u);
        this.forceOf.delete(L);
        Fs.splice(i, 1);
        continue;
      }
      for (const u of F.members.slice()) if (!this.shipOk(u) || (u.x - L.x) ** 2 + (u.y - L.y) ** 2 > FORCE.keep * FORCE.keep) this.freeShip(u);
    }
    for (const u of w.units) {
      if (!this.shipOk(u) || this.forceOf.has(u)) continue;
      let best = null,
        bd = FORCE.reach * FORCE.reach;
      for (const F of Fs) {
        if (F.lead.player !== u.player || F.members.length >= FORCE.size - 1) continue;
        const d = (F.lead.x - u.x) ** 2 + (F.lead.y - u.y) ** 2;
        if (d < bd) {
          bd = d;
          best = F;
        }
      }
      if (best) {
        best.members.push(u);
        this.forceOf.set(u, best);
        u.aiWas = u.noAI;
        u.noAI = true;
        u.aiPlan = null;
        u.held = true;
        u.tfHeld = true;
      } else {
        const F = { lead: u, members: [] };
        Fs.push(F);
        this.forceOf.set(u, F);
      }
    }
    for (const F of Fs) {
      const L = F.lead;
      let T = L.order && L.order.kind === 'attack' && L.order.target && !L.order.target.dead ? L.order.target : null;
      if (!T && L.target && !L.target.dead && L.target.player && L.target.player.team !== L.player.team) T = L.target;
      if (T && (T.isSquad || T.isFighter)) T = null;
      for (const u of F.members) {
        if (T) {
          if (!(u.order && u.order.kind === 'attack' && u.order.target === T)) u.setOrder({ kind: 'attack', target: T, held: true });
        } else if (!(u.order && u.order.kind === 'guard' && u.order.target === L)) u.setOrder({ kind: 'guard', target: L, held: true });
      }
    }
  }

  claim(e) {
    if (e.isSquad) {
      const F = this.flightOf.get(e);
      if (F && F.lead !== e) this.release(e);
      return;
    }
    const F = this.forceOf.get(e);
    if (!F) return;
    if (F.lead === e) {
      for (const u of F.members.slice()) this.freeShip(u);
      this.forceOf.delete(e);
      this.forces.splice(this.forces.indexOf(F), 1);
    } else this.freeShip(e);
  }

  forceSize(u) {
    const F = this.forceOf.get(u);
    return F ? F.members.length + 1 : 1;
  }

  dispose() {
    for (const F of this.flights) for (const q of F.members.slice()) this.release(q);
    for (const F of this.forces) for (const u of F.members.slice()) this.freeShip(u);
    this.flights = [];
    this.forces = [];
    if (this.w.flightWing) this.w.flightWing = null;
  }
}
