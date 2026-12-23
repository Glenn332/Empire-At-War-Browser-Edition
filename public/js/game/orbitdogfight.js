import * as THREE from 'three';
import { db } from '../gamedata.js';
import { LOGIC_FPS } from './sim.js';
import { heightAt } from './terrain.js';
import { CLIMB } from './orbitcraft.js';

// Orbital Battlefront: craft from the space battle fight each other over the battlefield as they do up there. Each
// craft flown down from space that nobody pilots (either side's) takes on the nearest enemy aircraft in the air,
// the player's own craft among them, and flies the fight as a space fighter does: after the target's lead with a
// weave in it, its guns on it when the nose is on, past it and out to come round again, breaking hard when a foe
// sits on its tail, its turn, roll and speed the space battle's own. With no aircraft to fight it goes back to the
// land battle's own flying (strafing the ground for its side, see land.js fly).
// FIGHT: how much nearer its foe counts than another (it keeps the one it has), how far an aircraft is seen to
// fight it (world units), how often a craft looks again (s), how near it
// closes before it passes and extends (and for how long, s), how far behind and in what cone a foe counts as on its
// tail, how much the pilots turn as space pilots do (share of the type's rate), its throttle attacking and extending;
// WEAVE: its period (s) and width (radians off the line), by skill; FIRE: the cone its guns fire in (radians) and
// how far past their reach it opens up (share); AIR: how low it goes (over the ground) and how far ahead it looks
// for the ground (s); its ceiling is the one craft from space fly up to (see orbitcraft.js CLIMB).
const FIGHT = { keep: 0.7, reach: 2600, look: 1.2, close: 110, extend: [2.2, 3.4], tail: 650, cone: 0.85, pilot: 0.72, attack: 0.85, run: 1 };
const WEAVE = { period: [6.5, 5, 3.6], side: [0.1, 0.14, 0.19], lift: 0.45 };
const FIRE = { cone: 9 * (Math.PI / 180), reach: 1.05 };
const AIR = { floor: 60, ahead: 1.6 };
const DEG = Math.PI / 180;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const Z = new THREE.Vector3(0, 0, 1),
  // (a land craft's model is turned a quarter round from the flight's axes: forward x, left y, up z)
  MODEL = new THREE.Quaternion().setFromAxisAngle(Z, Math.PI / 2);
const _f = new THREE.Vector3(),
  _d = new THREE.Vector3(),
  _l = new THREE.Vector3(),
  _u = new THREE.Vector3(),
  _p = new THREE.Vector3(),
  _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _t = new THREE.Quaternion(),
  _x = new THREE.Vector3(1, 0, 0);

// a land shot's aim point
const spot = (x, y, z) => ({ x, y, z, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: true, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [], spot: true });

export class OrbitDogfight {
  constructor(link) {
    this.link = link;
    this.fliers = [];
    this.listAt = -1;
    // the land battle hands its aircraft here first (see land.js airFight)
    link.shooter.world.airFight = (u, dt) => this.step(u, dt);
  }

  get world() {
    return this.link.shooter.world;
  }

  // a craft from the space battle (see orbitcraft.js landTypeOf)
  fromSpace(u) {
    return !!u.type?.orbitSpace;
  }

  // everyone in the air this step (refreshed once per land step)
  air() {
    const w = this.world;
    if (this.listAt === w.time) return this.fliers;
    this.listAt = w.time;
    const out = (this.fliers.length = 0, this.fliers);
    for (const u of w.units) if (u.flies && !u.dead && !u.gone && !u.grounded && u.side >= 0 && !u.inside) out.push(u);
    return out;
  }

  // The nearest enemy aircraft to fight, the ones on this craft first; null for none in reach.
  pick(u) {
    const w = this.world;
    let best = null,
      bd = Infinity;
    for (const o of this.air()) {
      if (o === u || w.ally(o.side, u.side)) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y, (o.z || 0) - u.z);
      if (d > FIGHT.reach) continue;
      const on = (o.dog?.foe === u || (o.pilot && o.side >= 0) ? 0.6 : 1) * (o === u.dog?.foe ? FIGHT.keep : 1);
      if (d * on < bd) {
        bd = d * on;
        best = o;
      }
    }
    return best;
  }

  // its fight state: pose, speed, rates, skill
  stateOf(u) {
    if (u.dog) return u.dog;
    const t = u.type.parent || u.type,
      turn = t.num('Max_Rate_Of_Turn', 1) * LOGIC_FPS * DEG * db.constants.num('Object_Max_Speed_Multiplier_Space', 1) * FIGHT.pilot,
      skill = Math.floor(Math.random() * 3);
    const q = new THREE.Quaternion().setFromAxisAngle(Z, u.heading || 0);
    return (u.dog = {
      q,
      v: Math.max(1, u.speed || 1) * FIGHT.attack,
      turn: clamp(turn, 0.6, 4),
      roll: 0,
      foe: null,
      lookAt: 0,
      extendUntil: 0,
      skill,
      phase: Math.random() * 10,
      fresh: true
    });
  }

  // One land step of a craft from space: true when it flew the fight, false to leave it to the land battle.
  step(u, dt) {
    if (!this.fromSpace(u) || u.pilot || u.direct) return false;
    const w = this.world,
      D = this.stateOf(u);
    if (w.time >= D.lookAt || !D.foe || D.foe.dead || D.foe.gone || D.foe.grounded) {
      D.lookAt = w.time + FIGHT.look * (0.8 + Math.random() * 0.4);
      const was = D.foe;
      D.foe = this.pick(u);
      if (D.foe && D.foe !== was) D.extendUntil = 0;
    }
    const T = D.foe;
    if (!T) {
      // (back to the land battle's own flying, from where the fight left it)
      if (u.dog) {
        if (u.air) u.air.v = D.v;
        u.dog = null;
      }
      return false;
    }
    if (D.fresh) {
      // (taken from the land battle's flying: from the way it faces, at its speed)
      D.q.setFromAxisAngle(Z, u.heading || 0);
      D.v = u.air?.v || D.v;
      D.fresh = false;
    }
    const top = Math.max(1, u.speed || 1);
    _f.set(1, 0, 0).applyQuaternion(D.q);
    const dx = T.x - u.x,
      dy = T.y - u.y,
      dz = (T.z || 0) - u.z,
      dist = Math.hypot(dx, dy, dz) || 1,
      ahead = (dx * _f.x + dy * _f.y + dz * _f.z) / dist;
    // its foe's guns on its tail: break
    const tf = T.dog ? _l.set(1, 0, 0).applyQuaternion(T.dog.q) : T.mvx !== undefined ? _l.set(T.mvx, T.mvy, T.mvz || 0).normalize() : null,
      tail = !!tf && dist < FIGHT.tail && ahead < -0.3 && -(dx * tf.x + dy * tf.y + dz * tf.z) / dist > FIGHT.cone;
    // past it, or too close: out and round again
    if (!D.extendUntil && (dist < FIGHT.close || (ahead < -0.2 && dist < FIGHT.close * 3)))
      D.extendUntil = w.time + FIGHT.extend[0] + Math.random() * (FIGHT.extend[1] - FIGHT.extend[0]);
    if (D.extendUntil && w.time > D.extendUntil) D.extendUntil = 0;
    const speed = Math.max(1, u.weapon?.speed || 600);
    let want = FIGHT.attack;
    D.phase += dt;
    if (tail) {
      // a hard turn across its line, climbing or diving with the weave
      _l.crossVectors(Z, _f).normalize();
      const s = Math.sin(D.phase * 1.7) >= 0 ? 1 : -1;
      _d.copy(_f).addScaledVector(_l, s * 1.6).addScaledVector(Z, Math.sin(D.phase * 0.9) * 0.6).normalize();
      want = FIGHT.run;
    } else if (D.extendUntil) {
      // out along its nose, a little up, then round
      _d.copy(_f).addScaledVector(Z, 0.15).normalize();
      want = FIGHT.run;
    } else {
      // after its lead, weaving
      const t = Math.min(3, dist / speed),
        lx = T.x + (T.mvx || 0) * t,
        ly = T.y + (T.mvy || 0) * t,
        lz = (T.z || 0) + (T.mvz || 0) * t;
      _d.set(lx - u.x, ly - u.y, lz - u.z).normalize();
      const k = D.skill,
        per = WEAVE.period[k],
        a = Math.sin((D.phase * 2 * Math.PI) / per) * WEAVE.side[k] * clamp(dist / 600, 0.3, 1);
      _l.crossVectors(Z, _d).normalize();
      _d.addScaledVector(_l, a).addScaledVector(Z, Math.sin((D.phase * Math.PI) / per) * WEAVE.side[k] * WEAVE.lift).normalize();
      // its guns, once the nose is on the lead and the foe in reach
      const wp = u.weapon;
      if (wp) {
        wp.cooldown -= dt;
        _p.set(lx - u.x, ly - u.y, lz - u.z);
        const pd = _p.length() || 1,
          on = (_p.x * _f.x + _p.y * _f.y + _p.z * _f.z) / pd > Math.cos(FIRE.cone),
          reach = (wp.reach || u.range || 400) * FIRE.reach;
        if (on && pd < reach) w.burst(u, spot(lx, ly, lz), wp, dt);
      }
    }
    // the ground and the ceiling: never into the one, never above the other
    const T0 = w.terrain,
      side = (w.n - 1) * 20,
      ax = clamp(u.x + _f.x * D.v * AIR.ahead, 0, side),
      ay = clamp(u.y + _f.y * D.v * AIR.ahead, 0, side),
      ground = Math.max(heightAt(T0, u.x, u.y), heightAt(T0, ax, ay));
    if (u.z + _d.z * D.v * AIR.ahead < ground + AIR.floor) _d.z = Math.max(_d.z, 0.35);
    if (u.z > ground + CLIMB.ceil - CLIMB.hint && _d.z > 0) _d.z = -0.1;
    _d.normalize();
    // turn toward it at the craft's rate, banking into the turn (left wing down turning left), by how hard it turns
    const ang = Math.acos(clamp(_f.dot(_d), -1, 1)),
      step = Math.min(ang, D.turn * dt),
      left = Math.sign(_l.crossVectors(_f, _d).dot(Z)),
      bankWant = left * clamp(ang / 0.6, 0, 1) * 1.1;
    if (ang > 1e-4) {
      _q.setFromUnitVectors(_f, _d);
      _f.applyQuaternion(_t.identity().slerp(_q, step / ang)).normalize();
    }
    D.roll += (bankWant - D.roll) * Math.min(1, dt * 4);
    _l.crossVectors(Z, _f);
    if (_l.lengthSq() < 1e-6) _l.set(0, 1, 0);
    _l.normalize();
    _u.crossVectors(_f, _l).normalize();
    D.q.setFromRotationMatrix(_m.makeBasis(_f, _l, _u));
    D.q.multiply(_q.setFromAxisAngle(_x, -D.roll));
    // speed: its throttle for what it is doing
    D.v += clamp(top * want - D.v, -top * 0.8 * dt, top * 0.6 * dt);
    let x = clamp(u.x + _f.x * D.v * dt, 20, side - 20),
      y = clamp(u.y + _f.y * D.v * dt, 20, side - 20),
      z = u.z + _f.z * D.v * dt;
    const under = heightAt(T0, x, y) + AIR.floor * 0.5;
    if (z < under) z = under;
    u.x = x;
    u.y = y;
    u.z = z;
    u.heading = Math.atan2(_f.y, _f.x);
    u.v = D.v;
    u.path.length = 0;
    if (u.guns && u.side >= 0) w.fireGuns(u, dt);
    w.setAnim(u, 'move');
    w.show(u, dt);
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.quaternion.copy(D.q).multiply(MODEL);
    return true;
  }

  dispose() {
    if (this.world?.airFight) this.world.airFight = null;
  }
}
