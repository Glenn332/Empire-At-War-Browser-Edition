import { db } from '../gamedata.js';
import { preloadModels } from '../model.js';
import { modelsForType } from './sim.js';
import { orderMove } from './orders.js';

// Drops from orbit: in the full space battle over a land battle (see skybattle.js) every reinforcement wave is
// carried down by a transport that flies through the space battle first. It leaves from its side's warship
// nearest the drop zone's place in the space battle (or comes out of hyperspace farther out when no warship of
// its side is near), flies to the point drawn over the drop zone, dives out of the battle and hands its load to
// the landing shuttle, which comes down from where the transport was. Shot down on the way, the wave is lost.
// Space units and seconds.
export const DROP = {
  // a warship (or station) within `reach` of the drop's place launches the transport; else it jumps in `reach`
  // out on its station's side
  reach: 1800,
  // over the drop zone within `arrive`, or after `longest` seconds wherever it is
  arrive: 160,
  longest: 45,
  // the dive out of the battle: `dive` down over `diveTime`
  dive: 700,
  diveTime: 2.5,
  // a transport that stopped is sent on again every `reorder` seconds
  reorder: 3,
  // its speed (space units/s) when its type has none, for the launch-time estimate
  speed: 120
};

const SPACE_MOVERS = ['SIMPLE_SPACE_LOCOMOTOR', 'STARSHIP_LOCOMOTOR'];
const flies = t => !!t && t.has('Space_Model_Name') && SPACE_MOVERS.some(b => t.behaviors().has(b));
const scripted = /cinematic|_cin$|tutorial|prologue|_lua|death_clone/i;

export class OrbitDrops {
  constructor(battle) {
    this.battle = battle;
    this.w = battle.w;
    this.drops = [];
    this.byFaction = new Map();
    this.warm();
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
  send(F, company, hold, { land, lost }) {
    const battle = this.battle,
      plan = battle.plan.find(p => p.S.side === F.side),
      type = plan && this.craftFor(db.type(company), plan.player.factionName);
    if (!type) return false;
    const to = battle.spaceUnder(F.o.x, F.o.y),
      from = this.source(plan, to),
      speed = Math.max(30, type.num('Max_Speed', 0) || DROP.speed),
      travel = Math.hypot(from.x - to.x, from.y - to.y) / speed;
    this.drops.push({ F, type, plan, to, land, lost, wait: Math.max(0, hold - travel), stage: 'wait', t: 0, unit: null, orderedAt: 0 });
    return true;
  }

  // Where a side's transport starts: under its warship (or station) nearest the drop's place when one is within
  // reach, else out of hyperspace `reach` away, toward its own station.
  source(plan, to) {
    let best = null,
      bd = DROP.reach * DROP.reach;
    for (const u of this.w.units) {
      if (u.dead || u.hyper || u.player !== plan.player || u.isFighter || u.dropFor) continue;
      if (!u.isStation && !(u.isMobile && u.hasWeapons)) continue;
      const d = (u.x - to.x) ** 2 + (u.y - to.y) ** 2;
      if (d < bd) {
        bd = d;
        best = u;
      }
    }
    if (best) return { x: best.x, y: best.y, z: best.z, jump: false };
    const home = plan.home || this.battle.O,
      dx = home.x - to.x,
      dy = home.y - to.y,
      d = Math.hypot(dx, dy) || 1,
      w = this.w;
    return {
      x: Math.max(w.min.x + 200, Math.min(w.max.x - 200, to.x + (dx / d) * DROP.reach)),
      y: Math.max(w.min.y + 200, Math.min(w.max.y - 200, to.y + (dy / d) * DROP.reach)),
      z: 0,
      jump: true
    };
  }

  // One step of the space battle (inside its tick).
  step(dt) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const D = this.drops[i];
      D.t += dt;
      if (D.stage === 'wait') {
        if (D.t >= D.wait) this.launch(D);
        continue;
      }
      const u = D.unit;
      if (!u || u.dead) {
        this.drops.splice(i, 1);
        D.lost();
        continue;
      }
      if (D.stage === 'fly') {
        const near = Math.hypot(u.x - D.to.x, u.y - D.to.y) < DROP.arrive;
        if (near || D.t >= DROP.longest) {
          D.stage = 'dive';
          D.t = 0;
          D.z0 = u.z;
          u.noAI = true;
        } else if (!u.hyper && D.t - D.orderedAt >= DROP.reorder && !(u.speed > 1)) {
          D.orderedAt = D.t;
          this.order(u, D.to);
        }
        continue;
      }
      // the dive: down and out of the battle, then the landing shuttle takes over from where it is drawn
      const k = Math.min(1, D.t / DROP.diveTime);
      u.z = D.z0 - DROP.dive * k * k;
      u.syncObj?.();
      if (k < 1) continue;
      this.drops.splice(i, 1);
      const at = this.battle.drawnOver(u);
      this.w.removeUnit(u);
      D.land(at);
    }
  }

  // (inside the space battle's tick, so on its own random numbers)
  launch(D) {
    const from = this.source(D.plan, D.to),
      heading = Math.atan2(D.to.y - from.y, D.to.x - from.x),
      unit = this.w.spawn(D.type, D.plan.player, from.x, from.y, heading, from.jump ? { hyperspace: true } : {});
    if (unit) {
      if (unit.garrison) unit.garrison.length = 0;
      if (!from.jump && from.z) unit.z = from.z;
      unit.dropFor = D;
      this.order(unit, D.to);
    }
    if (!unit) {
      // nothing to carry it: the wave comes down as it would without the space battle
      this.drops.splice(this.drops.indexOf(D), 1);
      D.land(null);
      return;
    }
    D.unit = unit;
    D.stage = 'fly';
    D.t = 0;
  }

  order(unit, to) {
    try {
      orderMove([unit], to.x, to.y, false);
    } catch {}
  }

  // Waves still in space for a side (for the HUD).
  inFlight(side) {
    return this.drops.filter(D => D.F.side === side && D.stage !== 'wait').length;
  }

  dispose() {
    this.drops.length = 0;
  }
}
