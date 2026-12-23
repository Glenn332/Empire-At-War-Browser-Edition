// The ground battle a raid flies over (sflandraid.js), only to be seen: a few of the two sides' own ground vehicles
// trading fire, wrecks that smoke, and a walker on patrol beyond the edge. Each page does this for itself, the same
// everywhere: the battle knows nothing of it, so nothing here is ever a target, stops a shot, gives or takes damage, or is
// met by a craft (what stands inside the battle's edges is too low to be).
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { loadModel } from '../model.js';
import { AnimState, animName, loadALA } from '../ala.js';
import { crumple } from './landwreck.js';
import { flame } from './sfdamage.js';
import { CELL } from './sffxcells.js';

const DEG = Math.PI / 180;
export const FIGHT = {
  // ground vehicles are drawn at about 4.6 units a metre, as the trees and buildings about them are, and the modes'
  // craft at 1.68 (sfland.js). At a craft's size a tank is a speck from the air, so this is between the two
  size: 0.56,
  // how tall one may be to stand inside the battle's edges, and to be a walker (units, as drawn here)
  low: 21,
  walker: [27, 92],
  // how many places have a fight, and only wrecks; how far each is from the next, and from the base's buildings
  fights: 2,
  wrecks: 3,
  apart: 1300,
  clear: 560,
  // vehicles a side in a fight, and how far the sides are from each other
  each: 3,
  gap: 250,
  // a shot's speed, how long between a vehicle's bursts (s), shots in one, and the time between those
  speed: 260,
  wait: [1.6, 5],
  burst: 3,
  beat: 0.16,
  // how far off they are drawn, and their shots and smoke
  far: 3200,
  fire: 5200
};

// The vehicles a side of `faction` fields on the ground, by its game's own data: those its companies are made of, that
// are no heroes and carry a gun. (The same list on every page.) `wide`: those whose guns are parts of their own or whose
// shots are models too, as most mods have them.
export function vehiclesOf(faction, wide = false) {
  const F = String(faction || '').toUpperCase(),
    names = new Set();
  for (const t of db.types.values()) if (t.tag === 'GroundCompany' && t.list('Affiliation').some(a => a.toUpperCase() === F)) for (const n of t.list('Company_Units')) names.add(n.toUpperCase());
  const all = [...names]
    .map(n => db.type(n))
    .filter(t => t && t.tag === 'GroundVehicle' && t.has('Land_Model_Name') && !t.bool('Is_Named_Hero') && !/dummy/i.test(t.name) && !t.list('CategoryMask').some(c => (wide ? /^(air.*|landhero|infantry|structure|speeder)$/i : /^(air|landhero|infantry)$/i).test(c.trim())) && gunOf(t, wide))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  // (what any side can hire from pirates is nobody's own)
  const own = all.filter(t => !/pirate|_P$|hutt|mercenary/i.test(t.name));
  return own.length > 1 ? own : all;
}
const gunOf = (t, wide) => {
  const own = t.list('Projectile_Types').map(n => db.type(n));
  if (wide) {
    for (const n of t.list('HardPoints')) own.push(db.type(db.hardpoint(n)?.str('Fire_Projectile_Type')));
    return own.find(p => p && /laser|blaster|cannon|slug|rifle|mass_?driver/i.test(p.name) && !/missile|torpedo|rocket|grenade|flak|dummy|artillery|beam|carbonite|ion_/i.test(p.name)) || null;
  }
  // (a blade, a claw or a rocket is no tracer)
  return own.find(p => p && p.num('Projectile_Custom_Render', 0) > 0 && !/missile|torpedo|rocket|grenade|flak/i.test(p.name)) || null;
};

const draw = seed => {
  let s = (seed ^ 0x51f15e) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// The places for `n` more scenes `r` across on `land`: level, dry, open ground away from the base and from each other.
function placesFor(land, n, r, taken, rnd) {
  const out = [];
  for (let k = 0; k < 500 && out.length < n; k++) {
    const x = (rnd() * 2 - 1) * land.halfX * 0.8,
      y = (rnd() * 2 - 1) * land.halfY * 0.8;
    if (taken.some(p => Math.hypot(p.x - x, p.y - y) < FIGHT.apart * (k < 300 ? 1 : 0.7))) continue;
    if ((land.standing || []).some(s => Math.hypot(s.x - x, s.y - y) < FIGHT.clear + (s.stage === 3 ? land.dome?.r || 0 : 0))) continue;
    if (!fits(land, x, y, r, 0.2)) continue;
    // (in a city, by the side of a wide street or on a square, never in a narrow one)
    if (land.city && land.city.room(x, y) < 90) continue;
    const p = { x, y };
    taken.push(p);
    out.push(p);
  }
  return out;
}
// Whether the ground within `r` of (x, y) is dry and no steeper than `steep`.
function fits(land, x, y, r, steep) {
  const z = land.heightAt(x, y);
  for (let a = 0; a < 8; a++) {
    const h = land.heightAt(x + Math.cos((a * Math.PI) / 4) * r, y + Math.sin((a * Math.PI) / 4) * r);
    if (Math.abs(h - z) > r * steep || (land.water !== null && Math.min(h, z) < land.water + 6)) return false;
  }
  return true;
}

export class LandFight {
  constructor(renderer, world, land, root, kick) {
    this.renderer = renderer;
    this.world = world;
    this.land = land;
    this.kick = kick;
    this.root = new THREE.Group();
    root.add(this.root);
    this.crews = []; // the vehicles that fight or walk
    this.fires = [];
    this.shots = [];
    this.scenes = [];
    this.now = 0;
  }

  async ready(seed) {
    const { land } = this,
      rnd = draw(seed),
      sides = [];
    for (const team of (this.world.teams || []).filter(t => !t.mapSide && this.world.players.some(p => p.id >= 0 && p.team === t)).slice(0, 2)) {
      const faction = team.factionName,
        colour = this.world.players.find(p => p.team === team)?.color || null,
        low = [],
        tall = [],
        plain = vehiclesOf(faction),
        // (a mod may have dozens: a few of them, by the seed)
        kinds = plain.length > 2 ? plain : vehiclesOf(faction, true).map(type => ({ type, at: rnd() })).sort((a, b) => a.at - b.at).map(e => e.type);
      let looked = 0;
      for (const type of kinds) {
        if (kinds !== plain && (looked++ > 11 || (low.length > 2 && tall.length))) break;
        const inst = await loadModel(type.str('Land_Model_Name'), { teamColor: colour }).catch(() => null);
        if (!inst) continue;
        inst.root.updateMatrixWorld(true);
        const box = new THREE.Box3();
        for (const [name, m] of inst.meshByName) if (m.visible !== false && !/SHADOW|COLLISION|STEALTH/i.test(name)) box.expandByObject(m);
        if (box.isEmpty()) continue;
        const k = type.num('Scale_Factor', 1) * FIGHT.size,
          up = box.max.z * k,
          foot = Math.max(0, box.min.z * k), // (what hovers, over the ground)
          long = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * k,
          row = { type, colour, k, up, foot, long, gun: gunOf(type, kinds !== plain), file: type.str('Land_Model_Name') };
        // (a droid on two legs has nothing to hold it up but its animations)
        if (up <= FIGHT.low && up < long * 0.62 && long >= 9 && long <= 52) low.push(row);
        else if (up >= FIGHT.walker[0] && up <= FIGHT.walker[1] && /WALK/i.test(type.str('Behavior') + type.str('LandBehavior'))) tall.push(row);
      }
      sides.push({ faction, low, tall });
    }
    if (sides.length < 2) return;
    this.sides = sides;
    const taken = [],
      any = list => list[Math.floor(rnd() * list.length)];
    if (sides.every(s => s.low.length))
      for (const p of placesFor(land, FIGHT.fights, 170, taken, rnd)) {
        const way = rnd() * Math.PI * 2;
        this.scenes.push({ kind: 'fight', ...p });
        const lines = sides.map((s, i) => {
          const kinds = [any(s.low), any(s.low)],
            h = way + i * Math.PI,
            crew = [];
          return { s, kinds, h, crew };
        });
        for (const { kinds, h, crew } of lines)
          for (let k = 0; k < FIGHT.each; k++) {
            const row = kinds[k % 2],
              side = (k - 1) * (48 + 16 * rnd()),
              back = FIGHT.gap / 2 + 26 * rnd(),
              x = p.x - Math.cos(h) * back - Math.sin(h) * side,
              y = p.y - Math.sin(h) * back + Math.cos(h) * side;
            const u = await this.stand(row, x, y, h + (rnd() - 0.5) * 0.25);
            if (u) crew.push(Object.assign(u, { sway: 5 + 7 * rnd(), beat: rnd() * 40, next: 1 + rnd() * 4, left: 0, seen: rnd }));
          }
        lines[0].crew.forEach(u => (u.foes = lines[1].crew));
        lines[1].crew.forEach(u => (u.foes = lines[0].crew));
        // (and one that has lost, between them or by them)
        const lost = any(sides[Math.floor(rnd() * 2)].low);
        await this.wreck(lost, p.x - Math.sin(way) * (70 + 30 * rnd()), p.y + Math.cos(way) * (70 + 30 * rnd()), rnd);
      }
    const all = sides.flatMap(s => s.low);
    if (all.length)
      for (const p of placesFor(land, FIGHT.wrecks, 90, taken, rnd)) {
        this.scenes.push({ kind: 'wrecks', ...p });
        const n = 1 + Math.floor(rnd() * 2.4);
        for (let k = 0; k < n; k++) await this.wreck(any(all), p.x + (k ? (rnd() - 0.5) * 130 : 0), p.y + (k ? (rnd() - 0.5) * 130 : 0), rnd);
      }
    // a walker (or two), past the edge, where no one flies low
    const walkers = sides.filter(s => s.tall.length);
    for (const s of walkers.slice(0, 1)) {
      const row = any(s.tall);
      for (let k = 0; k < 160; k++) {
        const w = Math.floor(rnd() * 4),
          along = (rnd() * 2 - 1) * 0.6,
          past = 260 + 260 * rnd(),
          x = w < 2 ? (w ? 1 : -1) * (land.halfX + past) : along * land.halfX,
          y = w < 2 ? along * land.halfY : (w === 2 ? 1 : -1) * (land.halfY + past),
          h = w < 2 ? Math.PI / 2 : 0;
        if (![-300, -150, 0, 150, 300].every(d => fits(land, x + Math.cos(h) * d, y + Math.sin(h) * d, 40, k < 110 ? 0.14 : 0.24) && !land.things.near(x + Math.cos(h) * d, y + Math.sin(h) * d, land.heightAt(x + Math.cos(h) * d, y + Math.sin(h) * d) + 15, 30))) continue;
        const u = await this.stand(row, x, y, h, true);
        if (!u) break;
        const move = await this.walkOf(row.file);
        Object.assign(u, { walk: Math.max(3, row.type.num('Max_Speed', 0.6) * 30 * FIGHT.size), anim: move && new AnimState(u.inst, move, { loop: true }) });
        this.scenes.push({ kind: 'walker', x, y });
        break;
      }
    }
    this.kinds = [...new Set(this.crews.map(u => u.row.type.name))];
  }

  async walkOf(file) {
    for (const i of [0, 1]) {
      const a = await Promise.resolve(loadALA(animName(file, 'MOVE', i))).catch(() => null);
      if (a) return a;
    }
    return null;
  }

  // One of `row` at (x, y), if there is room; it stands to the ground.
  async stand(row, x, y, heading, tall = false) {
    const { land } = this;
    if (!fits(land, x, y, row.long * 0.6, 0.35) || (!tall && land.things.near(x, y, land.heightAt(x, y) + 6, row.long * 0.6))) return null;
    const inst = await loadModel(row.file, { teamColor: row.colour }).catch(() => null);
    if (!inst) return null;
    for (const [name, mesh] of inst.meshByName) if (/SHADOW|COLLISION|STEALTH|BLAST|MUZZLE/i.test(name)) mesh.visible = false;
    const holder = new THREE.Group();
    holder.add(inst.root);
    holder.scale.setScalar(row.k);
    this.root.add(holder);
    const u = { row, inst, holder, obj: holder, visualRadius: Math.max(row.long, row.up), x, y, heading, x0: x, y0: y, tall };
    this.seat(u);
    this.crews.push(u);
    return u;
  }

  // It lies on the ground under the whole of it, no part in the air; a walker stands upright, its feet in the ground.
  seat(u) {
    const { land } = this,
      r = u.walk || u.tall ? Math.min(16, u.row.up * 0.25) : u.row.long * 0.4,
      c = Math.cos(u.heading) * r,
      s = Math.sin(u.heading) * r,
      at = (a, b) => land.heightAt(u.x + a * c - b * s, u.y + a * s + b * c),
      z = land.heightAt(u.x, u.y),
      [f, k, l, t] = [at(1, 0), at(-1, 0), at(0, 1), at(0, -1)],
      up = (this.up ||= new THREE.Vector3(0, 0, 1)).set(0, 0, 1);
    let low = Math.min(z, f, k, l, t);
    if (!(u.walk || u.tall)) {
      const along = (f - k) / 2,
        aside = (l - t) / 2;
      up.set(-(along * c - aside * s) / (r * r), -(along * s + aside * c) / (r * r), 1).normalize();
      low = Math.min(z, (f + k) / 2, (l + t) / 2);
    }
    u.holder.position.set(u.x, u.y, low);
    u.holder.quaternion
      .setFromUnitVectors((this.Z ||= new THREE.Vector3(0, 0, 1)), up)
      .multiply((this.q ||= new THREE.Quaternion()).setFromAxisAngle(this.Z, u.heading + Math.PI / 2));
    u.z = low;
  }

  async wreck(row, x, y, rnd) {
    const u = await this.stand(row, x, y, rnd() * Math.PI * 2);
    if (!u) return;
    this.crews.pop();
    crumple(u.inst, 0.8, rnd);
    u.holder.rotateX((rnd() - 0.5) * 0.35);
    u.holder.rotateY((rnd() - 0.5) * 0.35);
    u.holder.position.z -= row.foot + (row.up - row.foot) * 0.12;
    this.scenes.at(-1).wrecks = (this.scenes.at(-1).wrecks || 0) + 1;
    (this.still ||= []).push(u);
    this.fires.push({ x, y, z: u.z + row.up * 0.35, heading: 0.7, size: 5 + row.up * 0.4 + rnd() * 2, p: 0.1 + rnd() * 0.45 });
    this.burns = [...(this.burns || []), [x, y, 60], [x + (rnd() - 0.5) * 90, y + (rnd() - 0.5) * 90, 40]];
  }

  frame(dt) {
    const eye = this.renderer.camera.position;
    if (this.burns && this.kick.burn) {
      for (const b of this.burns) this.kick.burn(...b);
      this.burns = null;
    }
    this.now = this.world.time;
    for (const u of this.still || []) u.holder.visible = Math.hypot(u.x - eye.x, u.y - eye.y) < FIGHT.far;
    for (const u of this.crews) {
      const on = (u.holder.visible = Math.hypot(u.x - eye.x, u.y - eye.y) < FIGHT.far * (u.walk ? 1.6 : 1));
      if (!(dt > 0)) continue;
      if (u.walk) {
        // (there and back, 300 either way, turning on the spot: by the battle's clock, so the same on every page)
        const T = 600 / u.walk,
          turn = 9,
          t = this.now % (2 * (T + turn)),
          back = t >= T + turn,
          s = back ? t - T - turn : t,
          d = (Math.min(s, T) / T) * 600 - 300,
          h0 = u.h0 ?? (u.h0 = u.heading);
        u.x = u.x0 + Math.cos(h0) * (back ? -d : d);
        u.y = u.y0 + Math.sin(h0) * (back ? -d : d);
        u.heading = h0 + (back ? Math.PI : 0) + (s > T ? ((s - T) / turn) * Math.PI : 0);
        if (on) {
          this.seat(u);
          u.anim?.step(dt);
        }
        continue;
      }
      if (!u.foes) continue;
      const d = Math.sin((this.now + u.beat) * 0.22) * u.sway;
      u.x = u.x0 + Math.cos(u.heading) * d;
      u.y = u.y0 + Math.sin(u.heading) * d;
      if (on) this.seat(u);
      if (Math.hypot(u.x - eye.x, u.y - eye.y) > FIGHT.fire || !u.foes.length || !u.row.gun) continue;
      if ((u.next -= dt) > 0) continue;
      if (u.left <= 0) {
        u.left = FIGHT.burst;
        u.at = u.foes[Math.floor(Math.random() * u.foes.length)];
      }
      this.shoot(u, u.at);
      u.next = --u.left > 0 ? FIGHT.beat : FIGHT.wait[0] + (FIGHT.wait[1] - FIGHT.wait[0]) * Math.random();
    }
  }

  shoot(u, foe) {
    const c = Math.cos(u.heading),
      s = Math.sin(u.heading),
      x = u.x + c * u.row.long * 0.5,
      y = u.y + s * u.row.long * 0.5,
      z = u.z + u.row.up * 0.7,
      tx = foe.x + (Math.random() - 0.5) * 34,
      ty = foe.y + (Math.random() - 0.5) * 34,
      tz = this.land.heightAt(tx, ty) + Math.random() * 6,
      l = Math.hypot(tx - x, ty - y, tz - z);
    this.shots.push({ gun: u.row.gun, x, y, z, dx: (tx - x) / l, dy: (ty - y) / l, dz: (tz - z) / l, l, age: 0 });
  }

  // Their shots and fires, with the frame's others.
  draw(fx, dt, eye) {
    if (!this.sides) return;
    const id = (this.id ||= new THREE.Matrix4().elements);
    let n = 0;
    for (const p of this.shots) {
      p.age += dt;
      const d = p.age * FIGHT.speed;
      if (d >= p.l) {
        this.kick.burst?.(p.x + p.dx * p.l, p.y + p.dy * p.l, 3, 0.5);
        fx.fire.add(p.x + p.dx * p.l, p.y + p.dy * p.l, p.z + p.dz * p.l, 3, 1, 0.7, 0.35, 0.8, CELL.ball);
        continue;
      }
      this.shots[n++] = p;
      this.renderer.farShot(p.gun, p.x + p.dx * d, p.y + p.dy * d, p.z + p.dz * d, p.dx, p.dy, p.dz, 10, 1.2, p.age);
    }
    this.shots.length = n;
    for (const f of this.fires) {
      const far = Math.hypot(f.x - eye.x, f.y - eye.y, f.z - eye.z);
      if (far > FIGHT.fire) continue;
      // (a column of smoke stands over it, bent by the wind, to be seen from a way off)
      for (let k = 0; k < 14; k++) {
        const a = (this.world.time * 0.07 + k / 14 + f.p) % 1,
          bend = 70 * a * a;
        fx.smoke.add(f.x - Math.cos(f.heading) * bend + 3 * Math.sin(k * 5 + a * 6), f.y - Math.sin(f.heading) * bend, f.z + f.size * 0.8 + 105 * a, f.size * (0.7 + 2.4 * a), 0.09, 0.085, 0.08, 0.5 * Math.min(1, a * 8) * (1 - a) ** 1.2, CELL.smoke + (k & 3), k * 2.1 + a * 1.5, 1, 0.95);
      }
      flame(f, f.x, f.y, f.z, f.size, f.p, this.world.time, (f.size / Math.max(1, far)) * 900, fx, id, 0, 0, 1);
    }
  }
}
