import { db } from '../gamedata.js';
import { landTypeOf } from './orbitcraft.js';
import { diveStart, diveStep } from './orbitdive.js';

// Orbital Battlefront: each side's starfighters in the space battle (see orbitlink.js) are all the craft it has;
// over the battlefield fly only those it sends down. Every `every` seconds each side weighs the two fights and moves
// squadrons between them (up to `batch` craft at a time):
//  - it wants a share of its fighters over the surface: `base`, more when it is behind on the land battle's tickets
//    (`behind`) or the enemy has more craft over the surface than it has (`match`), less when it has fewer
//    fighters left in space than the enemy (`short`); never more than `most`
//  - short of that share, a squadron dives out of the space battle (see orbitdive.js) and
//    comes out over the battlefield, the same craft (see orbitcraft.js landTypeOf), each with its wear; the land
//    battle flies them at the post its side should take
//  - past it, the craft over the surface the longest climb back up and come out low in the space battle as one
//    squadron again, with their wear
// The player's own craft are the player's to move (see orbitcraft.js). Seconds are land battle time.

// (idle: how soon, seconds, a group left with nothing to do is sent on again; rim: how far inside the battlefield's edges, world units, craft drawn farther out come in, on the line from the
// middle of the fight; apart: how far apart a squadron's craft come in)
const SPLIT = { first: 20, every: 8, idle: 1, batch: 4, base: 0.3, behind: 0.2, match: 0.15, short: 0.15, most: 0.6, out: 500, inside: 1.5, rim: 450, apart: 60 };

// HIGH: how the land battle flies them (see land.js fly): `cruise` world units over the ground, the same whether
// it attacks or not (a land flier dips to strafe; a starfighter keeps its height and fires down), over the ground
// smoothed `ahead` world units ahead, closing `follow` of the gap a second, its nose `pitch` at most up or down
const HIGH = { cruise: 260, ahead: 260, follow: 1.2, pitch: 0.25 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class OrbitAir {
  constructor(link) {
    this.link = link;
    this.groups = new Set();
    this.dives = [];
    this.nextAt = null;
  }

  get shooter() {
    return this.link.shooter;
  }

  get battle() {
    const b = this.shooter.sky?.space;
    return b?.mirror ? b : null;
  }

  frame() {
    const shooter = this.shooter,
      w = shooter.world,
      space = this.link.world;
    if (!space || !this.battle || shooter.ended) return;
    this.stepDives(space);
    for (const G of this.groups) {
      G.units = G.units.filter(u => !u.dead && !u.gone);
      if (!G.units.length) this.groups.delete(G);
      // (a group with nothing to fight and nowhere to go, its prey dead or its post reached, is sent on at once)
      else if (w.time >= (G.idleAt || 0) && G.units.some(u => !u.target && !u.squad?.foe && !u.path?.length)) {
        G.idleAt = w.time + SPLIT.idle;
        this.aim(G);
      }
    }
    if (this.nextAt === null) this.nextAt = w.time + SPLIT.first;
    if (w.time < this.nextAt) return;
    this.nextAt = w.time + SPLIT.every;
    for (let side = 0; side < shooter.game.factions.length; side++) this.weigh(side);
    for (const G of this.groups) this.aim(G);
  }

  // ---- what each side has where ----

  // A land side's player in the space battle (by faction).
  playerOf(side) {
    const faction = String(this.shooter.game.factions[side] || '').toUpperCase(),
      name = p => String(p.factionName || p.team?.faction?.name || '').toUpperCase();
    return faction ? this.link.world.players.find(p => p.id >= 0 && name(p) === faction) || null : null;
  }

  // The side's squadrons in the space battle the side's command may move: in flight, not the player's, not
  // already on their way down.
  squadrons(side) {
    const player = this.playerOf(side),
      ss = this.link.space.spaceShooter;
    if (!player) return [];
    return this.link.world.squads.filter(
      q => !q.dead && q.player === player && q !== ss.ent && !q.pilot && !q.orbitDive && q.fighters?.some(f => !f.dead && !f.hyper && !f.docked && !f.pilot)
    );
  }

  inSpace(side) {
    let n = 0;
    for (const q of this.squadrons(side)) for (const f of q.fighters) if (!f.dead) n++;
    return n;
  }

  overLand(side) {
    let n = 0;
    for (const G of this.groups) if (G.side === side) n += G.units.length;
    return n;
  }

  // ---- the choice ----

  weigh(side) {
    const shooter = this.shooter,
      sides = shooter.game.factions.length,
      foes = [...Array(sides).keys()].filter(s => s !== side && !shooter.world.ally?.(s, side)),
      up = this.inSpace(side),
      down = this.overLand(side),
      total = up + down;
    if (!total) return;
    const T = shooter.tickets,
      behind = !!T && foes.some(s => T[side] < T[s] * 0.9),
      foeDown = Math.max(0, ...foes.map(s => this.overLand(s))),
      foeUp = Math.max(0, ...foes.map(s => this.inSpace(s)));
    let share = SPLIT.base;
    if (behind) share += SPLIT.behind;
    if (foeDown > down) share += SPLIT.match;
    if (up < foeUp) share -= SPLIT.short;
    const want = Math.round(total * clamp(share, 0, SPLIT.most));
    if (down < want) {
      // the lowest squadrons first, each whole when it does not overshoot by more than it brings
      let moved = 0,
        now = down;
      for (const q of this.squadrons(side).sort((a, b) => this.lowest(a) - this.lowest(b))) {
        const n = this.alive(q);
        if (now >= want || moved + n > SPLIT.batch) break;
        if (now + n - want > want - now) continue;
        this.sendDown(q, side);
        moved += n;
        now += n;
      }
    } else if (down > want) {
      // the craft over the surface the longest first
      let moved = 0,
        now = down;
      for (const G of [...this.groups].filter(g => g.side === side).sort((a, b) => a.at - b.at)) {
        const n = G.units.length;
        if (now <= want || moved + n > SPLIT.batch || now - n < want - n / 2) break;
        this.bringUp(G);
        moved += n;
        now -= n;
      }
    }
  }

  alive(q) {
    return q.fighters.filter(f => !f.dead).length;
  }

  lowest(q) {
    return Math.min(...q.fighters.filter(f => !f.dead).map(f => f.z || 0));
  }

  // ---- down ----

  sendDown(q, side) {
    q.orbitDive = { side };
    q.noAI = true;
    for (const f of q.fighters) if (!f.dead) diveStart(f);
    this.dives.push(q);
  }

  // the squadrons diving out of the space battle, by its clock
  stepDives(space) {
    const dt = this.spaceTime === undefined ? 0 : Math.max(0, Math.min(1, space.time - this.spaceTime));
    this.spaceTime = space.time;
    for (let i = this.dives.length - 1; i >= 0; i--) {
      const q = this.dives[i],
        D = q.orbitDive,
        live = q.fighters.filter(f => !f.dead);
      if (!live.length) {
        this.dives.splice(i, 1);
        continue;
      }
      let out = true;
      for (const f of live) out = diveStep(f, dt) && out;
      if (!out) continue;
      this.dives.splice(i, 1);
      this.arrive(q, live, D.side);
    }
  }

  // The squadron out of the space battle and over the battlefield.
  async arrive(q, live, side) {
    const shooter = this.shooter,
      battle = this.battle,
      w = shooter.world,
      type = landTypeOf(db.type(live[0].type.name)),
      S = (w.n - 1) * 20,
      over = this.within(battle.drawnOver(live[0]), S),
      heading = (live[0].heading || 0) + battle.theta,
      wear = live.map(f => (f.maxHealth > 0 ? f.health / f.maxHealth : 1));
    for (const f of live) {
      f.leftSpace = true;
      this.link.world.removeUnit(f);
    }
    if (!type) return;
    const G = { side, from: q.type, units: [], at: w.time };
    for (let i = 0; i < live.length; i++) {
      const off = (i - (live.length - 1) / 2) * SPLIT.apart,
        x = clamp(over.x + Math.cos(heading + Math.PI / 2) * off, SPLIT.rim, S - SPLIT.rim),
        y = clamp(over.y + Math.sin(heading + Math.PI / 2) * off, SPLIT.rim, S - SPLIT.rim),
        made = shooter.single(await shooter.spawnKept(type.name, x, y, heading, side)),
        u = made?.members?.[0];
      if (!u) continue;
      // flown by its own pilot: not a vehicle waiting for a soldier to crew it, the land battle's AI flies it
      shooter.crewed.delete(made);
      made.crew = null;
      made.noAI = false;
      u.health = Math.max(1, u.maxHealth * wear[i]);
      u.fromSpace = { type: q.type };
      u.lift = HIGH.cruise;
      u.steady = HIGH;
      G.units.push(u);
    }
    if (!G.units.length) return;
    // (counted over the surface once its craft are there: the frame's tidy-up drops empty groups)
    this.groups.add(G);
    this.aim(G);
  }

  // A point drawn over the battlefield, or where the line to it from the middle of the fight crosses `rim` inside
  // the battlefield's edges.
  within(p, S) {
    const C = this.shooter.sky.center,
      lo = SPLIT.rim,
      hi = S - SPLIT.rim,
      dx = p.x - C.x,
      dy = p.y - C.y;
    let k = 1;
    if (C.x + dx * k > hi) k = (hi - C.x) / dx;
    if (C.x + dx * k < lo) k = (lo - C.x) / dx;
    if (C.y + dy * k > hi) k = (hi - C.y) / dy;
    if (C.y + dy * k < lo) k = (lo - C.y) / dy;
    return { x: C.x + dx * k, y: C.y + dy * k };
  }

  // A group's craft after the nearest enemy on the ground (each hunting its squad wherever it goes), else at the
  // post their side should take next (they fight whatever they meet on the way): a starfighter does not wait over
  // a post for an enemy to come near.
  aim(G) {
    const shooter = this.shooter,
      lead = G.units[0],
      prey = this.prey(lead);
    if (prey) {
      for (const u of G.units) if (u.squad) u.squad.foe = prey;
      return;
    }
    const o = shooter.objective?.(lead);
    if (!o) return;
    for (const u of G.units) shooter.vorder(u.squad, o.x, o.y);
  }

  // The enemy squad nearest a craft, of those out in the open (not inside, not in the air).
  prey(u) {
    const w = this.shooter.world;
    let best = null,
      bd = Infinity;
    for (const e of w.units) {
      if (e.dead || e.inside || e.limbo || e.flies || e.side < 0 || !e.squad || e.x === undefined || !w.enemy(u, e) || !w.targetEnemy(u, e)) continue;
      const d = (e.x - u.x) ** 2 + (e.y - u.y) ** 2;
      if (d < bd) {
        bd = d;
        best = e.squad;
      }
    }
    return best;
  }

  // ---- up ----

  bringUp(G) {
    const link = this.link,
      battle = this.battle,
      space = link.world,
      ss = link.space.spaceShooter,
      { z: lim, edge } = ss.flightLimits,
      m = edge * SPLIT.inside,
      live = G.units.filter(u => !u.dead),
      lead = live[0];
    this.groups.delete(G);
    if (!lead) return;
    const under = battle.spaceUnder(lead.x, lead.y),
      x = clamp(under.x, space.min.x + m, space.max.x - m),
      y = clamp(under.y, space.min.y + m, space.max.y - m),
      wear = live.map(u => (u.maxHealth > 0 ? u.health / u.maxHealth : 1)),
      q = space.spawn(G.from, this.playerOf(G.side), x, y, lead.heading - battle.theta);
    for (const u of live) this.shooter.discard(u.squad);
    if (!q?.fighters) return;
    // as many craft as came up, each with its wear
    for (const f of q.fighters.slice(live.length)) space.removeUnit(f);
    q.fighters.length = Math.min(q.fighters.length, live.length);
    q.fighters.forEach((f, i) => {
      f.z = -lim + SPLIT.out;
      f.health = Math.max(1, f.maxHealth * wear[i]);
    });
  }

  dispose() {
    this.groups.clear();
    this.dives.length = 0;
  }
}
