import * as THREE from 'three';
import { db } from '../gamedata.js';
import { preloadModels } from '../model.js';
import { modelsForType } from './sim.js';
import { orderMove } from './orders.js';
import { skyShot } from './landbase.js';
import { heightAt } from './terrain.js';
import { diveStart, diveStep } from './orbitdive.js';
import { ownText } from '../ownlabels.js';

// Drops from orbit: in the full space battle over a land battle (see skybattle.js) every reinforcement wave is
// carried down by a transport that flies through the space battle first. It leaves from its side's warship
// nearest the drop zone's place in the space battle (or comes out of hyperspace farther out when no warship of
// its side is near), flies to the point drawn over the drop zone, dives out of the battle and hands its load to
// the landing shuttle, which comes down from where the transport was. Shot down on the way, the wave is lost.
// Over an Orbital Battlefront the transports fly through the space game's own battle (see orbitlink.js), the space
// battle drawn over the battlefield being its copy (skymirror.js), and the players riding a wave wait in its troop
// bay all the way (shuttle.js). Space units and seconds.
export const DROP = {
  // a warship (or station) within `reach` of the drop's place launches the transport; else it jumps in `reach`
  // out on its station's side
  reach: 1800,
  // over the drop zone within `arrive`, or after `longest` seconds wherever it is
  arrive: 160,
  longest: 45,
  // a transport that stopped is sent on again every `reorder` seconds
  reorder: 3,
  // its speed (space units/s) when its type has none, for the launch-time estimate
  speed: 120,
  // the riders' troop bay is never carried lower than this over the ground, and is kept `room` clear of the
  // warships drawn round it (land units)
  ride: 560,
  room: 90,
  // a transport launched from a warship (or station) starts this far (space units) under its hull as it is drawn
  // (a station's hangars and towers hang far below its middle), clear of it by its own size or the troop bay riders
  // stand in round its middle (`bay`), whichever is more; it keeps that height on its way, coming down `settle` a
  // second when a hull moves in over its way (checked every `reorder` seconds)
  under: 40,
  bay: 60,
  settle: 60,
  // the landing shuttle takes over at least this high over the ground (land units): the last of the way down, out
  // of the cloud it came into at the end of its dive (see orbitride.js), is a long one
  entry: 2200
};

// Ground fire on the way in: while a landing shuttle that came down from the space battle is on its way down
// (its flight from there and its landing clip), enemy anti-air on the ground (units or structures; craft in the air
// fight it as they fight anything) within `reach` times their weapon's reach of it fire up at it,
// each every `every` seconds (give or take a fifth), doing `hit` times their shot's damage. Land units and seconds.
export const DROP_AA = { reach: 2.5, every: 1.2, hit: 4 };

const _at = new THREE.Vector3();

// Whether the straight way from a to b (x, y) crosses the box x0..x1, y0..y1.
function crosses(a, b, x0, y0, x1, y1) {
  let t0 = 0,
    t1 = 1;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - x0],
    [dx, x1 - a.x],
    [-dy, a.y - y0],
    [dy, y1 - a.y]
  ]) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}
const SPACE_MOVERS = ['SIMPLE_SPACE_LOCOMOTOR', 'STARSHIP_LOCOMOTOR'];
const flies = t => !!t && t.has('Space_Model_Name') && SPACE_MOVERS.some(b => t.behaviors().has(b));
const scripted = /cinematic|_cin$|tutorial|prologue|_lua|death_clone/i;

// Whole companies (including vehicles and heroes) use the same route as
// Battlefront passenger waves. The landing craft waits for the space map.
export class CompanyFlights {
  constructor(link) {
    this.link = link;
    this.game = link.game;
    this.pending = [];
    this.loading = new Map();
    this.waiting = [];
    this.game.world.orbitalLaunch = transport => this.launch(transport);
  }

  connect(drops) {
    this.drops = drops;
    this.unavailable = !drops;
    for (const transport of this.pending.splice(0)) {
      if (!transport.inOrbit) continue;
      if (drops && !this.link.fronts.flightsOver) this.launch(transport);
      else this.arrive(transport);
    }
  }

  recallPending(side) {
    for (const transport of this.game.world.transports) {
      if (transport.side !== side || !transport.inOrbit) continue;
      transport.recalled = true;
      transport.inOrbit = false;
      transport.craft.dead = true;
    }
  }

  launch(transport) {
    const { fronts } = this.link;
    if (this.unavailable || this.link.failed || fronts.flightsOver || (fronts.conquest && transport.side !== fronts.attacker)) return;
    transport.inOrbit = true;
    transport.holder.visible = false;
    if (!this.drops) return this.pending.push(transport);
    const flight = { side: transport.side, o: transport, load: [] };
    const land = () => this.arrive(transport);
    const lost = () => {
      transport.craft.dead = true;
      transport.inOrbit = false;
      if (transport.side === this.game.me && !transport.recalled) this.game.say('Reinforcement transport lost in orbit');
    };
    const plan = this.drops.battle.plan.find(entry => entry.S.side === transport.side);
    const type = plan && this.drops.craftFor(db.type(transport.typeName), plan.faction);
    const craft = type && this.drops.spaceType(type);
    if (!craft) {
      if (this.game.lock) this.waiting.push({ ready: true, run: land });
      else queueMicrotask(land);
      return;
    }
    const send = () => {
      if (!transport.inOrbit) return;
      if (fronts.flightsOver) return land();
      if (!this.link.gone && !this.drops.send(flight, transport.typeName, transport.hold, { land, lost })) land();
    };
    if (!this.loading.has(craft)) this.loading.set(craft, this.link.space.fetchArt([craft], false, false));
    const loading = this.loading.get(craft);
    if (!this.game.lock) return loading.then(send, land);
    // Asset completion order varies across machines. Commit launches in request order at the next tick.
    const job = { ready: false, run: send };
    this.waiting.push(job);
    const ready = () => {
      job.ready = true;
    };
    loading.then(ready, ready);
  }

  arrive(transport) {
    if (this.link.gone || !transport.inOrbit) return;
    transport.inOrbit = false;
    transport.hold = 0;
    transport.holder.visible = true;
    this.game.world.units.push(transport.craft);
    this.game.world.squads.push(transport.craft.squad);
  }
}

export class OrbitDrops {
  constructor(battle) {
    this.battle = battle;
    this.w = battle.w;
    this.drops = [];
    this.byFaction = new Map();
    if (battle.sky.sh) this.warm();
  }

  // The space battle the transports fly through: the sky battle's own, or the space game's over an Orbital
  // Battlefront (null until it is up).
  get space() {
    const battle = this.battle;
    if (!battle.mirror) return this.w;
    return battle.link?.lib ? battle.link.world : null;
  }

  // A type as that battle knows it (the space game has its own copy of the data).
  spaceType(t) {
    return this.battle.mirror ? this.battle.link.lib.db.type(t.name) || null : t;
  }

  // A side's player in that battle (the space game's by faction).
  spacePlayer(plan) {
    if (!this.battle.mirror || this.battle.sharedPlayers) return plan.player;
    const name = p => String(p.factionName || p.team?.faction?.name || '').toUpperCase();
    return this.space.players.find(p => p.id >= 0 && name(p) === plan.faction) || null;
  }

  // The space craft that carries a company down: its own transport when that flies in space (the space version
  // of a landing craft is the same name without "_Landing"), else its side's cheapest space transport.
  craftFor(company, faction) {
    const own = db.type(company?.str('Company_Transport_Unit') || '');
    if (own) {
      const plain = db.type(own.name.replace(/_Landing$/i, ''));
      if (flies(plain) && !scripted.test(plain.name)) return plain;
      if (flies(own)) return own;
    }
    return this.factionCraft(faction);
  }

  factionCraft(faction) {
    const key = String(faction || '').toUpperCase();
    if (this.byFaction.has(key)) return this.byFaction.get(key);
    let best = null,
      cost = Infinity;
    for (const t of db.types.values()) {
      if (!flies(t) || scripted.test(t.name) || t.bool('Is_Named_Hero') || !/transport/i.test(t.str('CategoryMask'))) continue;
      if (!t.list('Affiliation').some(a => a.toUpperCase() === key)) continue;
      const c = t.num('Build_Cost_Credits', 0);
      if (c < cost) {
        cost = c;
        best = t;
      }
    }
    this.byFaction.set(key, best);
    return best;
  }

  // The transports each side may send, loaded ahead so the first wave does not wait for them.
  warm() {
    const sh = this.battle.sky.sh,
      names = new Set(),
      seen = new Set();
    for (const p of this.battle.plan) {
      const faction = p.player.factionName;
      for (const c of sh.classes?.(p.S.side) || []) {
        const t = c.company && this.craftFor(c.company, faction);
        if (t) modelsForType(t, null, names, seen);
      }
      const t = this.factionCraft(faction);
      if (t) modelsForType(t, null, names, seen);
    }
    this.ready = preloadModels([...names].filter(Boolean)).catch(() => null);
  }

  // A wave to carry down: flight F of the land battle's shuttle waves, its company, hold (seconds until it
  // would have landed) and what to do when it is over the zone (land, given the land point it comes down from)
  // or lost. False when this battle cannot carry it (the wave then lands as usual).
  // The wave's flight is given where its riders are meanwhile (F.away, see awayOf).
  send(F, company, hold, { land, lost }) {
    const battle = this.battle,
      plan = battle.plan.find(p => p.S.side === F.side),
      type = plan && this.space && this.craftFor(db.type(company), plan.player.factionName);
    if (!type || !this.spaceType(type) || !this.spacePlayer(plan)) return false;
    const to = battle.spaceUnder(F.o.x, F.o.y),
      from = this.source(plan, to),
      speed = Math.max(30, type.num('Max_Speed', 0) || DROP.speed),
      travel = Math.hypot(from.x - to.x, from.y - to.y) / speed;
    const D = { F, type, plan, to, land, lost, wait: Math.max(0, hold - travel), stage: 'wait', t: 0, unit: null, orderedAt: 0, last: null };
    this.drops.push(D);
    F.away = () => this.awayOf(D);
    return true;
  }

  // Where a wave's riders are while it is still in space, over the battlefield: in their transport where it is
  // drawn in the sky battle (from waiting under its warship to its dive out of the battle, where the landing shuttle
  // takes over; the troop bay is its inside, so its hull is not drawn round them, see skybattle.js lower), and the
  // seconds until it launches. Before the transport is there: where it will leave from.
  awayOf(D) {
    const u = D.unit;
    if (u && !u.dead && D.stage !== 'wait') {
      // (still out in hyperspace: where it comes out)
      const h = u.hyper && !u.hyper.shown ? u.hyper : null,
        at = this.battle.clearOfHulls(this.battle.drawnOver(h ? { x: h.tx, y: h.ty, z: u.z || 0, isFighter: false } : u), DROP.room);
      D.last = { x: at.x, y: at.y, z: at.z };
      u.ridden = true;
    }
    if (!D.last) {
      const from = this.source(D.plan, D.to),
        at = this.battle.drawnOver({ x: from.x, y: from.y, z: from.z || 0, isFighter: false });
      D.last = { x: at.x, y: at.y, z: at.z };
    }
    const S = this.battle.sky.mapSide,
      x = Math.max(0, Math.min(S, D.last.x)),
      y = Math.max(0, Math.min(S, D.last.y)),
      z = Math.max(D.last.z, heightAt(this.battle.sky.world.terrain, x, y) + DROP.ride);
    return { x, y, z, launch: D.stage === 'wait' || D.stage === 'hold' ? Math.ceil(Math.max(0, D.wait - D.t)) : 0 };
  }

  // Where a side's transport starts: under its warship (or station) nearest the drop's place when one is within
  // reach, else out of hyperspace `reach` away, toward its own station. A galactic conquest's invader has no
  // station or hangar there: its transports always come out of hyperspace (see fronts.js).
  source(plan, to) {
    const space = this.space,
      player = this.spacePlayer(plan),
      fronts = this.battle.link?.fronts;
    let best = null,
      bd = DROP.reach * DROP.reach;
    for (const u of fronts?.conquest && plan.S.side === fronts.attacker ? [] : space.units) {
      if (u.dead || u.hyper || u.player !== player || u.isFighter || u.dropFor) continue;
      if (!u.isStation && !(u.isMobile && u.hasWeapons)) continue;
      const d = (u.x - to.x) ** 2 + (u.y - to.y) ** 2;
      if (d < bd) {
        bd = d;
        best = u;
      }
    }
    if (best) return { x: best.x, y: best.y, z: best.z || 0, jump: false };
    const home = plan.home || this.battle.O,
      dx = home.x - to.x,
      dy = home.y - to.y,
      d = Math.hypot(dx, dy) || 1,
      w = space;
    return {
      x: Math.max(w.min.x + 200, Math.min(w.max.x - 200, to.x + (dx / d) * DROP.reach)),
      y: Math.max(w.min.y + 200, Math.min(w.max.y - 200, to.y + (dy / d) * DROP.reach)),
      z: 0,
      jump: true
    };
  }

  // The height (z) under every hull over a point or over the straight way from it to the drop's place (warships,
  // stations, whoever's, as they are drawn), `pad` clear of each, so the transport flies under them, not through
  // them. z: the highest it may be.
  underHulls(at, to, pad, z = 0) {
    const T = this.battle.mirror ? this.battle.link.lib.THREE : THREE,
      box = (this._box ||= new T.Box3()),
      room = pad + DROP.under;
    for (const o of this.space.units) {
      if (o.dead || o.isFighter || o.dropFor || o.isProjectile) continue;
      let x0, y0, x1, y1, bottom;
      if (o.obj) {
        box.setFromObject(o.obj);
        if (box.isEmpty()) continue;
        x0 = box.min.x;
        y0 = box.min.y;
        x1 = box.max.x;
        y1 = box.max.y;
        bottom = box.min.z;
      } else {
        const r = o.visualRadius || o.radius || 0;
        if (!(r > 0)) continue;
        x0 = o.x - r;
        y0 = o.y - r;
        x1 = o.x + r;
        y1 = o.y + r;
        bottom = (o.z || 0) - r;
      }
      if (bottom - room < z && crosses(at, to, x0 - room, y0 - room, x1 + room, y1 + room)) z = bottom - room;
    }
    return z;
  }

  leaveOrbit(drop) {
    const unit = drop.unit;
    if (!unit) return null;
    let entry = null;
    if (drop.stage === 'dive') {
      entry = this.battle.drawnOver(unit);
      const { terrain } = this.battle.sky.world;
      const clamp = value => Math.max(0, Math.min(this.battle.sky.mapSide, value));
      entry.z = Math.max(entry.z, heightAt(terrain, clamp(entry.x), clamp(entry.y)) + DROP.entry);
      drop.last = { x: entry.x, y: entry.y, z: entry.z };
    }
    unit.leftSpace = true;
    this.space.removeUnit(unit);
    return entry;
  }

  resolveOrbit(fronts) {
    for (const drop of this.drops.splice(0)) {
      const unit = drop.unit;
      if (unit?.dead) {
        drop.lost();
        continue;
      }
      const entry = this.leaveOrbit(drop);
      if (fronts.surface || (drop.stage !== 'dive' && fronts.cutOff?.(drop.F.side))) {
        if (drop.F.o.inOrbit) drop.F.o.recalled = true;
        drop.lost();
      } else drop.land(entry);
    }
  }

  // Calls back a side's transports that are not yet on their way down through the clouds.
  recall(side) {
    for (const drop of this.drops.filter(({ F, stage }) => F.side === side && stage !== 'dive')) {
      this.drops.splice(this.drops.indexOf(drop), 1);
      this.leaveOrbit(drop);
      if (drop.F.o.inOrbit) drop.F.o.recalled = true;
      drop.lost();
    }
  }

  step(dt) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const D = this.drops[i];
      D.t += dt;
      if (D.stage === 'wait') {
        // over an Orbital Battlefront the transport is there from the start, waiting under its warship with the
        // riders aboard (see awayOf)
        if (D.t >= D.wait) this.launch(D);
        else if (this.battle.mirror) this.launch(D, true);
        if (D.stage === 'wait' || D.stage === 'hold') continue;
      }
      const u = D.unit;
      if (!u || u.dead) {
        this.drops.splice(i, 1);
        D.lost();
        continue;
      }
      if (D.stage === 'hold') {
        u.speed = 0;
        // (one coming out of hyperspace waits out there, its arrival starting at its launch)
        if (u.hyper) u.hyper.f = 0;
        if (D.t < D.wait) continue;
        u.noAI = false;
        D.stage = 'fly';
        D.t = 0;
        D.orderedAt = 0;
        this.order(u, D.to);
        continue;
      }
      // (at the height clear of the hulls over its way: the space battle's own flying would take it back up to its
      // layer, through them)
      if (D.stage === 'fly' && D.z !== undefined) {
        if (D.t - (D.clearAt || 0) >= DROP.reorder) {
          D.clearAt = D.t;
          D.z = this.underHulls(u, D.to, D.pad, D.z);
        }
        D.at ??= D.z;
        D.at += Math.max(-DROP.settle * dt, Math.min(DROP.settle * dt, D.z - D.at));
        u.z = D.at;
      }
      if (D.stage === 'fly') {
        const near = Math.hypot(u.x - D.to.x, u.y - D.to.y) < DROP.arrive;
        if (near || D.t >= DROP.longest) {
          D.stage = 'dive';
          D.t = 0;
          u.noAI = true;
          diveStart(u);
        } else if (!u.hyper && D.t - D.orderedAt >= DROP.reorder && !(u.speed > 1)) {
          D.orderedAt = D.t;
          this.order(u, D.to);
        }
        continue;
      }
      // the dive out of the battle (see orbitdive.js), then the landing shuttle takes over from where it is drawn
      if (!diveStep(u, dt)) continue;
      this.drops.splice(i, 1);
      const at = this.leaveOrbit(D);
      D.land(at);
    }
  }

  // (inside the space battle's tick, so on its own random numbers); `hold`: made now, held still until its time
  launch(D, hold = false) {
    const from = this.source(D.plan, D.to),
      heading = Math.atan2(D.to.y - from.y, D.to.x - from.x),
      unit = this.space.spawn(this.spaceType(D.type), this.spacePlayer(D.plan), from.x, from.y, heading, from.jump ? { hyperspace: true } : {});
    if (unit) {
      if (unit.garrison) unit.garrison.length = 0;
      unit.dropFor = D;
      unit.keepZ = true;
      unit.pitch = 0;
      // (under the hulls over its start and its way, by its own size or the troop bay's)
      D.pad = Math.max(unit.visualRadius || unit.radius || 0, DROP.bay);
      // (from where it is made: one jumping in comes out of hyperspace from far off, along its way)
      D.z = unit.z = this.underHulls(from.jump ? from : unit, D.to, D.pad, Math.min(0, from.z));
      if (hold) {
        unit.noAI = true;
        unit.speed = 0;
      } else this.order(unit, D.to);
    }
    if (!unit) {
      // nothing to carry it: the wave comes down as it would without the space battle
      this.drops.splice(this.drops.indexOf(D), 1);
      D.land(null);
      return;
    }
    D.unit = unit;
    if (hold) {
      D.stage = 'hold';
      return;
    }
    D.stage = 'fly';
    D.t = 0;
  }

  order(unit, to) {
    const move = this.battle.mirror ? this.battle.link.lib.orderMove : orderMove;
    try {
      move([unit], to.x, to.y, false);
    } catch {}
  }

  // One land frame (dt seconds of the land battle): enemy anti-air fires at landing shuttles still coming down
  // from where their transports left the space battle. A shuttle shot down there loses its wave.
  groundFire(dt) {
    const w = this.battle.sky.world;
    this.landTime = (this.landTime || 0) + dt;
    for (const t of w.transports || []) {
      // (t.launch is set once the shuttle has started down; before that it still sits on its landing zone)
      if (!t.from || t.stage !== 'land' || t.launch === undefined || !t.craft || t.craft.dead || !t.holder || !t.inst) continue;
      const at = this.drawnAt(t),
        next = (t.aaAt ||= new Map());
      for (const u of w.units) {
        if (u.dead || u.limbo || u.inside || u.flies || !u.weapon || u.side < 0 || u.x === undefined || !w.enemy(u, t.craft)) continue;
        if (!w.antiAirOf(u)) continue;
        const sz = (u.z || 0) + (u.aimZ || 20),
          reach = (u.range || u.weapon.reach || 200) * DROP_AA.reach;
        if (Math.hypot(at.x - u.x, at.y - u.y, at.z - sz) > reach || this.landTime < (next.get(u) || 0)) continue;
        next.set(u, this.landTime + DROP_AA.every * (0.8 + Math.random() * 0.4));
        this.fireUp(w, u, t, at, sz);
      }
    }
  }

  // The enemy anti-air over (x, y) for a side's shuttle coming down there: how many guns would reach it, and
  // the damage per second they would do (by their shot's damage and how often they fire up).
  coverAt(side, x, y) {
    const w = this.battle.sky.world,
      against = { side },
      cover = { guns: 0, dps: 0 };
    for (const u of w.units) {
      if (u.dead || u.limbo || u.inside || u.flies || !u.weapon || u.x === undefined || !w.enemy(u, against) || !w.antiAirOf(u)) continue;
      const reach = (u.range || u.weapon.reach || 200) * DROP_AA.reach;
      if (Math.hypot(u.x - x, u.y - y) > reach) continue;
      cover.guns++;
      cover.dps += ((u.weapon.damage || u.weapon.proj?.num('Projectile_Damage', 0) || 0) * DROP_AA.hit) / DROP_AA.every;
    }
    return cover;
  }

  threatAt(side, x, y) {
    return this.coverAt(side, x, y).dps;
  }

  // The landing zone a side's own waves should take: the least covered by enemy anti-air, the zones equally
  // safe taken in turn from `turn` (so waves still spread over them).
  safestZone(side, zones, turn) {
    let best = null,
      least = Infinity;
    for (let k = 0; k < zones.length; k++) {
      const z = zones[(turn + k) % zones.length],
        threat = this.threatAt(side, z.x, z.y);
      if (threat < least - 1e-6) {
        least = threat;
        best = z;
      }
    }
    return best;
  }

  // Where a descending shuttle is drawn: the middle of its bones (its holder carries the landing clip's offset).
  drawnAt(t) {
    const c = this.battle.sky.sh.waves?.centroid?.(t, _at);
    return c ? { x: c.x, y: c.y, z: c.z } : { x: t.x, y: t.y, z: t.holder.position.z };
  }

  fireUp(w, u, t, at, sz) {
    const P = u.weapon.proj;
    if (!P) return;
    const damage = (u.weapon.damage || P.num('Projectile_Damage', 0)) * DROP_AA.hit,
      tx = at.x + (Math.random() - 0.5) * 30,
      ty = at.y + (Math.random() - 0.5) * 30,
      tz = at.z + (Math.random() - 0.5) * 20;
    skyShot(w, P, u.side, u.x, u.y, sz, tx, ty, tz, {
      reach: Math.hypot(tx - u.x, ty - u.y, tz - sz),
      onEnd: s => {
        const c = t.craft;
        if (c.dead || t.stage !== 'land') return;
        const burst = P.str('Projectile_Object_Detonation_Particle') || P.str('Projectile_Lifetime_Detonation_Particle');
        if (burst && w.onFx) w.onFx(burst, s.x, s.y, s.z);
        c.health -= damage;
        if (c.health <= 0) this.shotDown(t);
      }
    });
  }

  // a landing shuttle lost on its way in: it blows up where it is and the land battle drops it with its riders
  shotDown(t) {
    const c = t.craft,
      at = this.drawnAt(t),
      boom = c.type.list('Death_Explosions')[0];
    c.health = 0;
    c.dead = true;
    if (boom) this.battle.bigBoom(boom, at.x, at.y, at.z, 1.5);
    const sh = this.battle.sky.sh;
    sh.note?.(t.side === sh.me ? ownText('Our drop ship was shot down on its way in') : ownText('Enemy drop ship shot down on its way in'));
  }

  // Waves still in space for a side (for the HUD).
  inFlight(side) {
    return this.drops.filter(D => D.F.side === side && D.stage !== 'wait').length;
  }

  dispose() {
    this.drops.length = 0;
  }
}
