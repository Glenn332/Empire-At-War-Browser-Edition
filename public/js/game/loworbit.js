import * as THREE from 'three';
import { db } from '../gamedata.js';
import { skyShot } from './landbase.js';

// Warships in low orbit: in the full space battle over a land battle (see skybattle.js) each side now and then
// sends one of its warships down out of the space battle to hang low over the battlefield and fire on the enemy's
// ground forces with its side's orbital bombardment shot. Only ships the side's faction may bombard from
// (Bombardment_Required_Orbital_Ships; any frigate or capital ship when it names none) go down. While down a
// ship is out of the space battle. Base shields stop its shots at the dome, enemy ground guns in reach fire up at
// it, and it goes back up after a while or once badly hurt; brought down to nothing, it falls onto the battlefield.
// World units and seconds.
export const LOW = {
  // a side's first ship goes down `first` seconds into the battle, the next `every` seconds after one comes back
  first: 45,
  every: 60,
  // its hull this high over the battlefield's middle, drawn this long (shares of the battlefield's side): a
  // capital ship a third of it, a frigate a fifth
  alt: 950,
  // it climbs or sinks at `climb` to keep there, its underside `domeClear` over an enemy base shield
  climb: 140,
  domeClear: 250,
  length: { capital: 0.33, frigate: 0.2 },
  // coming down from where the space battle is drawn, and going back up
  descend: 9,
  ascend: 7,
  // while down: its speed and turn rate, how long it stays and the share of its strength it leaves at
  speed: 45,
  turn: 0.12,
  stay: 75,
  leaveAt: 0.4,
  // where it goes: the biggest group of enemies outside their shields (re-chosen every `rethink` seconds, a group
  // counting the enemies within `group` of one); it stops within `near` of it
  rethink: 8,
  group: 300,
  near: 350,
  // its guns: a shot every `gun` seconds (frigates every `frigateGun`) at an enemy within `reach` of the point
  // below it, scattered up to `scatter`
  gun: 2.4,
  frigateGun: 3.6,
  reach: 1500,
  scatter: 60,
  // enemy ground guns (structures with a weapon) within `upReach` times their reach of the point below it fire up
  // at it, each every `upEvery` seconds, doing `upHit` times their shot's damage
  upReach: 1.8,
  upEvery: 1.5,
  upHit: 4,
  // shot down: it tips over and falls for `fallTime` seconds
  fallTime: 6
};

const _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _Z = new THREE.Vector3(0, 0, 1),
  _X = new THREE.Vector3(1, 0, 0);
const BIG = new Set(['FRIGATE', 'CAPITAL', 'SUPER']);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class LowOrbit {
  constructor(battle) {
    this.battle = battle;
    this.space = battle.w;
    this.ships = [];
    this.nextAt = new Map();
    for (const p of battle.plan) this.nextAt.set(p, LOW.first);
    this.time = 0;
  }

  get land() {
    return this.battle.sky.sh.world;
  }

  // A side's ships down (or on their way) of these size classes, for the director's warship count.
  away(team, classes) {
    let n = 0;
    for (const S of this.ships) if (S.plan.player.team === team && classes.has(S.sizeClass) && S.stage !== 'gone') n++;
    return n;
  }

  // The ships a side's faction may bombard from (none named: any).
  allowed(plan) {
    if (plan.allowedTypes !== undefined) return plan.allowedTypes;
    const F = db.faction(plan.player.factionName),
      names = F ? F.list('Bombardment_Required_Orbital_Ships').map(n => n.toUpperCase()) : [];
    return (plan.allowedTypes = names.length ? new Set(names) : null);
  }

  mayGo(plan, u) {
    if (u.dead || u.hyper || u.player !== plan.player || !u.isMobile || u.isFighter || !u.hasWeapons || u.dropFor || u.pilot) return false;
    return this.bombards(plan, u);
  }

  // a frigate or capital ship of a type the side may bombard from
  bombards(plan, u) {
    if (!BIG.has(u.sizeClass)) return false;
    const names = this.allowed(plan);
    if (!names) return true;
    for (let t = u.type, k = 0; t && k < 6; t = db.type(t.str('Variant_Of_Existing_Type').trim()), k++) if (names.has(t.name.toUpperCase())) return true;
    return false;
  }

  // Each land frame (dt: seconds of the land battle).
  frame(dt) {
    if (!(dt > 0)) return;
    this.time += dt;
    for (const plan of this.battle.plan) {
      if (this.time < this.nextAt.get(plan) || this.ships.some(S => S.plan === plan && S.stage !== 'gone')) continue;
      this.sendDown(plan);
      this.nextAt.set(plan, this.time + LOW.every);
    }
    for (const S of this.ships) this.step(S, dt);
    this.ships = this.ships.filter(S => S.stage !== 'gone');
  }

  // The side's ship nearest the middle of the battle leaves the space battle for low orbit (or `chosen`, flown by
  // the player through `pilot`, see orbitcommand.js). Returns its low-orbit state.
  sendDown(plan, chosen = null, pilot = null) {
    const O = this.battle.O;
    let best = chosen,
      bd = Infinity;
    if (!best)
      for (const u of this.space.units) {
        if (!this.mayGo(plan, u)) continue;
        const d = (u.x - O.x) ** 2 + (u.y - O.y) ** 2;
        if (d < bd) {
          bd = d;
          best = u;
        }
      }
    if (!best || !best.obj) return null;
    const u = best,
      battle = this.battle,
      sky = battle.sky,
      obj = u.obj,
      from = battle.drawnOver(u);
    // its size as the space battle draws it, and the size it is drawn at low over the battlefield
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj),
      drawnLength = box.isEmpty() ? 0 : Math.max(box.max.x - box.min.x, box.max.y - box.min.y),
      fromScale = obj.getWorldScale(new THREE.Vector3()).x,
      want = (u.sizeClass === 'FRIGATE' ? LOW.length.frigate : LOW.length.capital) * sky.mapSide,
      size = drawnLength > 1 ? (fromScale * want) / drawnLength : fromScale;
    battle.isolated(() => this.space.removeUnit(u));
    obj.matrixAutoUpdate = false;
    obj.visible = true;
    obj.userData.casts = true;
    sky.scene.add(obj);
    const S = {
      plan,
      side: plan.S.side,
      type: u.type,
      sizeClass: u.sizeClass,
      obj,
      hp: (u.health || 0) + (u.shield || 0),
      max: Math.max(1, (u.maxHealth || 0) + (u.maxShield || 0)),
      x: from.x,
      y: from.y,
      z: from.z,
      heading: wrap(u.heading + battle.theta),
      from: { x: from.x, y: from.y, z: from.z, scale: fromScale },
      scale: fromScale,
      size,
      // its length drawn at `size`
      length: want,
      stage: 'descend',
      t: 0,
      gunAt: 0,
      goal: null,
      goalAt: 0,
      upAt: new WeakMap(),
      shot: this.shotOf(plan),
      pilot
    };
    if (pilot) u.pilot = undefined;
    this.ships.push(S);
    this.place(S);
    this.tell(S, 'descending to low orbit');
    return S;
  }

  // the side's orbital bombardment shot (the first its faction names), else the ship's own heaviest
  shotOf(plan) {
    const F = db.faction(plan.player.factionName);
    return db.type(F?.list('Bombardment_Projectile')[0] || '') || null;
  }

  // How high the hull hangs while down: `alt` over the battlefield's middle and over the ground below it, and its
  // underside clear of any enemy base shield below (a ship inside the dome would be inside the shield).
  hangZ(S) {
    const sky = this.battle.sky,
      w = this.land,
      half = S.halfLength ?? 200,
      below = S.below ?? 60;
    let z = Math.max(sky.ground(sky.center.x, sky.center.y), sky.ground(S.x, S.y)) + LOW.alt;
    for (const d of w.shields || []) {
      if (w.ally(d.side, S.side)) continue;
      const h = Math.max(0, Math.hypot(S.x - d.x, S.y - d.y) - half);
      if (h >= d.r) continue;
      z = Math.max(z, w.groundZ(d.x, d.y) + Math.sqrt(d.r * d.r - h * h) + below + LOW.domeClear);
    }
    return z;
  }

  step(S, dt) {
    S.t += dt;
    const low = this.hangZ(S);
    if (S.stage === 'descend') {
      const k = Math.min(1, S.t / LOW.descend),
        e = k * k * (3 - 2 * k);
      S.z = S.from.z + (low - S.from.z) * e;
      S.scale = S.from.scale + (S.size - S.from.scale) * e;
      this.steer(S, dt, 0.5);
      if (k >= 1) {
        S.stage = 'down';
        S.t = 0;
      }
    } else if (S.stage === 'down') {
      S.z += Math.max(-LOW.climb * dt, Math.min(LOW.climb * dt, low - S.z));
      this.steer(S, dt, 1);
      if (S.pilot) S.pilot.lowFire(S, this);
      else this.guns(S);
      this.groundFire(S);
      if (S.hp <= 0) return this.shotDown(S);
      // a ship flown by the player stays until they take it back up
      if (!S.pilot && (S.t >= LOW.stay || S.hp / S.max < LOW.leaveAt)) this.climb(S);
    } else if (S.stage === 'ascend') {
      const k = Math.min(1, S.t / LOW.ascend),
        e = k * k * (3 - 2 * k);
      S.z = low + (S.top.z - low) * e;
      S.scale = S.size + (S.top.scale - S.size) * e;
      this.steer(S, dt, 0.5);
      this.groundFire(S);
      if (S.hp <= 0) return this.shotDown(S);
      if (k >= 1) return this.backUp(S);
    } else if (S.stage === 'fall') {
      const k = Math.min(1, S.t / LOW.fallTime),
        ground = this.battle.sky.ground(S.x, S.y);
      S.z = S.fallZ - (S.fallZ - ground) * k * k;
      S.pitch = -0.5 * k;
      S.x += Math.cos(S.heading) * LOW.speed * dt;
      S.y += Math.sin(S.heading) * LOW.speed * dt;
      if (k >= 1) return this.crash(S);
    }
    this.place(S);
  }

  // back up to the space battle
  climb(S) {
    S.stage = 'ascend';
    S.t = 0;
    S.top = { z: S.from.z, scale: S.from.scale };
    this.tell(S, 'leaving low orbit');
  }

  // flown by the player, or on its own toward its goal
  steer(S, dt, pace) {
    if (S.pilot) S.pilot.lowSteer(S, dt, pace);
    else this.move(S, dt, pace);
  }

  // toward its goal, turning slowly; `pace` of its speed
  move(S, dt, pace) {
    if (this.time >= S.goalAt) {
      S.goalAt = this.time + LOW.rethink;
      S.goal = this.goalFor(S);
    }
    const G = S.goal;
    if (!G) return;
    const dx = G.x - S.x,
      dy = G.y - S.y,
      d = Math.hypot(dx, dy);
    if (d < LOW.near) return;
    const off = wrap(Math.atan2(dy, dx) - S.heading);
    S.heading = wrap(S.heading + Math.max(-LOW.turn * dt, Math.min(LOW.turn * dt, off)));
    const v = LOW.speed * pace * Math.max(0, Math.cos(off));
    S.x += Math.cos(S.heading) * v * dt;
    S.y += Math.sin(S.heading) * v * dt;
  }

  enemies(S) {
    const w = this.land,
      out = [];
    for (const u of w.units) if (!u.dead && !u.inside && !u.limbo && u.side >= 0 && !w.ally(u.side, S.side) && u.relevant !== false) out.push(u);
    return out;
  }

  // inside an enemy (to the ship) base shield that is up
  shielded(S, x, y) {
    const w = this.land;
    return (w.shields || []).some(s => !w.ally(s.side, S.side) && Math.hypot(x - s.x, y - s.y) < s.r);
  }

  // the biggest group of enemies outside their shields; else the nearest enemy shield
  goalFor(S) {
    const list = this.enemies(S).filter(u => !this.shielded(S, u.x, u.y));
    if (!list.length) {
      const w = this.land,
        shields = (w.shields || []).filter(s => !w.ally(s.side, S.side));
      return shields.sort((a, b) => Math.hypot(a.x - S.x, a.y - S.y) - Math.hypot(b.x - S.x, b.y - S.y))[0] || null;
    }
    const step = Math.max(1, Math.floor(list.length / 40));
    let best = null,
      bn = -1;
    for (let i = 0; i < list.length; i += step) {
      const u = list[i];
      let n = 0;
      for (const o of list) if (Math.abs(o.x - u.x) < LOW.group && Math.abs(o.y - u.y) < LOW.group) n++;
      if (n > bn) {
        bn = n;
        best = u;
      }
    }
    return best && { x: best.x, y: best.y };
  }

  // a shot at an enemy within reach of the point below it, those outside a shield first (one inside is fired on
  // too, and the dome takes the shot)
  guns(S) {
    if (!S.shot || this.time < S.gunAt) return;
    S.gunAt = this.time + this.gunEvery(S);
    const near = this.enemies(S).filter(u => Math.hypot(u.x - S.x, u.y - S.y) < LOW.reach);
    if (!near.length) return;
    const open = near.filter(u => !this.shielded(S, u.x, u.y)),
      pool = open.length ? open : near,
      target = pool[Math.floor(Math.random() * pool.length)];
    this.shoot(S, target.x + (Math.random() - 0.5) * 2 * LOW.scatter, target.y + (Math.random() - 0.5) * 2 * LOW.scatter);
  }

  gunEvery(S) {
    return S.sizeClass === 'FRIGATE' ? LOW.frigateGun : LOW.gun;
  }

  // one bombardment shot from along the hull's underside at the ground at (ax, ay)
  shoot(S, ax, ay) {
    if (!S.shot) return;
    const w = this.land,
      az = w.groundZ(ax, ay),
      along = (Math.random() - 0.5) * 0.6 * S.halfLength,
      sx = S.x + Math.cos(S.heading) * along,
      sy = S.y + Math.sin(S.heading) * along,
      sz = S.z - S.below;
    skyShot(w, S.shot, S.side, sx, sy, sz, ax, ay, az, { stop: this.domeStop(S, sx, sy, sz, ax, ay, az), reach: Math.hypot(ax - sx, ay - sy, az - sz) });
  }

  // how far a shot from (sx, sy, sz) to (ax, ay, az) flies before an enemy base shield (a dome over its middle)
  // takes it; 0 when none does
  domeStop(S, sx, sy, sz, ax, ay, az) {
    const w = this.land,
      dx = ax - sx,
      dy = ay - sy,
      dz = az - sz,
      L = Math.hypot(dx, dy, dz) || 1;
    let best = 0;
    for (const s of w.shields || []) {
      if (w.ally(s.side, S.side)) continue;
      const cz = w.groundZ(s.x, s.y),
        ox = sx - s.x,
        oy = sy - s.y,
        oz = sz - cz;
      if (ox * ox + oy * oy + oz * oz <= s.r * s.r) continue;
      const b = (ox * dx + oy * dy + oz * dz) / L,
        c = ox * ox + oy * oy + oz * oz - s.r * s.r,
        disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < L && (!best || t < best)) best = t;
    }
    return best;
  }

  // enemy ground guns in reach fire up at it
  groundFire(S) {
    const w = this.land;
    for (const u of w.units) {
      if (u.dead || !u.structure || !u.weapon || u.side < 0 || w.ally(u.side, S.side)) continue;
      const reach = (u.range || u.weapon.reach || 300) * LOW.upReach;
      if (Math.hypot(u.x - S.x, u.y - S.y) > reach || this.time < (S.upAt.get(u) || 0)) continue;
      S.upAt.set(u, this.time + LOW.upEvery * (0.8 + Math.random() * 0.4));
      const P = u.weapon.proj,
        damage = (u.weapon.damage || 0) * LOW.upHit,
        sz = u.z + (u.aimZ || 30),
        along = (Math.random() - 0.5) * 0.8 * S.halfLength,
        tx = S.x + Math.cos(S.heading) * along,
        ty = S.y + Math.sin(S.heading) * along,
        tz = S.z - S.below * 0.6;
      skyShot(w, P, u.side, u.x, u.y, sz, tx, ty, tz, {
        reach: Math.hypot(tx - u.x, ty - u.y, tz - sz),
        onEnd: s => {
          if (S.stage === 'down' || S.stage === 'ascend' || S.stage === 'descend') {
            S.hp -= damage;
            const burst = P.str('Projectile_Object_Detonation_Particle') || P.str('Projectile_Lifetime_Detonation_Particle');
            if (burst && w.onFx) w.onFx(burst, s.x, s.y, s.z);
          }
        }
      });
    }
  }

  // the hull where it is, at its size, pitched as it falls
  place(S) {
    const o = S.obj;
    o.position.set(S.x, S.y, S.z);
    _q.setFromAxisAngle(_Z, S.heading + Math.PI / 2);
    if (S.pitch) _q.multiply(_q2.setFromAxisAngle(_X, -S.pitch));
    o.quaternion.copy(_q);
    o.scale.setScalar(S.scale);
    o.updateMatrix();
    // its length and how far the hull reaches below its middle, measured once it is down at its size
    if (!S.measured && S.stage === 'down') {
      S.measured = true;
      o.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(o);
      S.halfLength = box.isEmpty() ? 200 : Math.max(box.max.x - box.min.x, box.max.y - box.min.y) / 2;
      S.below = box.isEmpty() ? 60 : Math.max(10, S.z - box.min.z);
    }
    S.halfLength ??= 200;
    S.below ??= 60;
  }

  // back in the space battle, over where it left the battlefield, with the strength it has left
  backUp(S) {
    const battle = this.battle,
      at = battle.spaceUnder(S.x, S.y);
    S.obj.parent?.remove(S.obj);
    S.stage = 'gone';
    let back = null;
    battle.isolated(() => {
      const u = this.space.spawn(S.type, S.plan.player, at.x, at.y, wrap(S.heading - battle.theta));
      if (!u) return;
      if (u.garrison) u.garrison.length = 0;
      const share = Math.max(0.05, Math.min(1, S.hp / S.max));
      u.health = Math.max(1, (u.maxHealth || 1) * share);
      u.shield = 0;
      back = u;
    });
    if (S.pilot) S.pilot.backInSpace(back);
  }

  shotDown(S) {
    if (S.pilot) S.pilot.lowLost(S);
    S.stage = 'fall';
    S.t = 0;
    S.fallZ = S.z;
    this.tell(S, 'shot down over the battlefield');
    const boom = S.type.list('Death_Explosions')[0];
    if (boom) this.battle.bigBoom(boom, S.x, S.y, S.z, 2);
    this.place(S);
  }

  crash(S) {
    const battle = this.battle,
      sky = battle.sky,
      g = sky.ground(S.x, S.y),
      r = Math.max(120, S.halfLength * 0.6);
    S.obj.parent?.remove(S.obj);
    S.stage = 'gone';
    for (const name of battle.crashFx ? [battle.crashFx(false)] : []) if (name) battle.bigBoom(name, S.x, S.y, g, Math.min(8, r / 40));
    battle.crush({ u: { player: S.plan.player, type: S.type } }, S.x, S.y, g, r);
    if (!sky.sh.netClient && sky.sh.digCrater) sky.sh.digCrater(S.x, S.y, r, r * 0.2);
  }

  // a line on the battle's notices: "Star Destroyer descending to low orbit"
  tell(S, what) {
    const orbit = this.battle.sky.sh.orbit,
      name = (S.type.str('Text_ID') && db.t?.(S.type.str('Text_ID'))) || S.type.name.replace(/_/g, ' ');
    orbit?.say?.('', `${S.side === this.battle.sky.sh.me ? 'Our' : 'Enemy'} ${name} ${what}`);
  }

  dispose() {
    for (const S of this.ships) S.obj.parent?.remove(S.obj);
    this.ships.length = 0;
  }
}
