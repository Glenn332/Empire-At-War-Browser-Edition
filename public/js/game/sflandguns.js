// A ground base's anti-aircraft guns (sflandraid.js): each turns and raises its barrels to where its shots will meet the
// craft it follows, and fires only along them, from their tips, when they point there. The battle's host picks what each
// follows (sfGunAt, which joined pages are sent) and fires; every page turns the barrels itself in the same way.
import { buildModel, getModelData } from '../model.js';
import { skillOf } from './sfdifficulty.js';
import { courseOf, gunSpeed } from './sfordnance.js';
import { sfGunPitch, sfGunReach, sfGunSound } from './sfvoice.js';
import { fireSound } from './weaponswap.js';

const DEG = Math.PI / 180;

export const GUN = {
  // how fast it turns and raises its barrels (radians a second), and how quickly it gets up to that (a second squared):
  // it keeps on a craft passing at a distance, and one crossing close by gets ahead of it
  turn: 50 * DEG,
  start: 220 * DEG,
  // how low and how high its barrels go: any lower, they would meet its own base
  low: -12 * DEG,
  high: 84 * DEG,
  // it opens fire pointing this near to where it should, and stops a burst when this far off
  lined: 2.2 * DEG,
  off: 5 * DEG,
  // its two barrels' shots meet at its target, as far as this lets them
  cross: 1.5 * DEG,
  // how far its aim wanders about the craft, at most (its gunners' difficulty scales it)
  sway: 20,
  // what each shot does and how fast it flies (units a second), whatever its game's bolt does: at the base game's own
  // speed it took four seconds to a craft at the edge of its reach, in some mods half of one
  damage: 5,
  speed: 1400,
  // how often it looks for a craft to follow, and how long it stays with one that is behind a hill (s)
  look: 0.4,
  lost: 1.2,
  // with none, it watches the sky this way and that: how far to either side, how high, and how long that takes (s)
  watch: { side: 45 * DEG, up: 16 * DEG, secs: 16 }
};

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)),
  clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Where gun model `name`'s barrels turn and rise, in its unit's frame (x ahead) at the model's own size: the turret's and
// the barrels' pivots, the barrels' tips from the latter, and the way they point as the model has them. null if it has no
// moving parts or its tips are not on them.
const made = new Map();
export function gunParts(name, turret, barrel) {
  const key = [name, turret, barrel].join('|').toUpperCase();
  if (made.has(key)) return made.get(key);
  made.set(key, null);
  const data = getModelData(name),
    inst = data && buildModel(data, { headless: true, showHidden: true, fresh: true }),
    T = inst?.bone(turret),
    B = (barrel && inst?.bone(barrel)) || T;
  if (!T) return null;
  inst.root.updateMatrixWorld(true);
  const at = b => {
    const e = b.matrixWorld.elements;
    return { x: -e[13], y: e[12], z: e[14], ax: -e[1], ay: e[0], az: e[2] };
  };
  const rides = b => {
    for (; b; b = b.parent) if (b === B) return true;
    return false;
  };
  const tips = [];
  for (const letter of ['A', 'B', 'C', 'D'])
    for (let k = 0; k < 8; k++) {
      const b = inst.bone(`Muzzle${letter}_0${k}`);
      if (b && rides(b)) tips.push(at(b));
    }
  if (!tips.length) return null;
  const t = at(T),
    b = at(B),
    d = tips[0],
    yaw = Math.atan2(d.ay, d.ax),
    pitch = Math.asin(clamp(d.az, -1, 1)),
    c = Math.cos(yaw),
    s = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  const parts = {
    yaw,
    pitch,
    turret: t,
    // the barrels' pivot and tips as they are with the turret facing ahead and the barrels level: ahead, aside and up
    pivot: { x: (b.x - t.x) * c + (b.y - t.y) * s, y: (b.y - t.y) * c - (b.x - t.x) * s, z: b.z },
    tips: tips.map(p => {
      const x = (p.x - b.x) * c + (p.y - b.y) * s,
        z = p.z - b.z;
      return { x: x * cp + z * sp, y: (p.y - b.y) * c - (p.x - b.x) * s, z: z * cp - x * sp };
    })
  };
  made.set(key, parts);
  return parts;
}

// Where tip `k` of gun `u` is with its barrels at (yaw, pitch) in its own frame; the middle of them all with none.
export function tipOf(u, G, yaw, pitch, k, out) {
  const P = G.parts,
    S = u.scale || 1,
    n = P.tips.length;
  let x = 0,
    y = 0,
    z = 0;
  if (k === undefined) for (const p of P.tips) (x += p.x / n), (y += p.y / n), (z += p.z / n);
  else ({ x, y, z } = P.tips[k % n]);
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    ahead = P.pivot.x + x * cp - z * sp,
    side = P.pivot.y + y,
    h = u.heading,
    c = Math.cos(h + yaw),
    s = Math.sin(h + yaw),
    tx = P.turret.x * Math.cos(h) - P.turret.y * Math.sin(h),
    ty = P.turret.x * Math.sin(h) + P.turret.y * Math.cos(h);
  out.x = u.x + S * (tx + ahead * c - side * s);
  out.y = u.y + S * (ty + ahead * s + side * c);
  out.z = u.z + S * (P.pivot.z + x * sp + z * cp);
  return out;
}

const _a = { x: 0, y: 0, z: 0 },
  _b = { x: 0, y: 0, z: 0 },
  _v = { x: 0, y: 0, z: 0 };

// The yaw and pitch at which gun `u`'s barrels point at (x, y, z).
function toward(u, G, x, y, z, out) {
  let yaw = G.yaw,
    pitch = G.pitch;
  for (let k = 0; k < 3; k++) {
    tipOf(u, G, yaw, pitch, undefined, _a);
    yaw = wrap(Math.atan2(y - _a.y, x - _a.x) - u.heading);
    pitch = Math.atan2(z - _a.z, Math.hypot(x - _a.x, y - _a.y));
  }
  out.yaw = yaw;
  out.pitch = clamp(pitch, GUN.low, GUN.high);
  out.short = pitch < GUN.low - 0.01 || pitch > GUN.high + 0.01;
  return out;
}

const _w = { yaw: 0, pitch: 0, short: false };

// Whether gun `u` sees craft `t`: no hill, nor anything on the land, between its barrels and it.
const sees = (land, u, G, t) => {
  tipOf(u, G, G.yaw, Math.max(G.pitch, 0), undefined, _a);
  return land.hit(_a.x, _a.y, _a.z, t.x, t.y, t.z || 0) < 0;
};

function choose(world, u, G, reach) {
  let best = null,
    least = Infinity;
  for (const t of world.units) {
    if (!t.isFighter || t.dead || t.hyper || t.cloaked || !t.player || t.player.team === u.player.team || t.player.id < 0) continue;
    const d = Math.hypot(t.x - u.x, t.y - u.y, (t.z || 0) - u.z);
    // (one it may not hit yet it follows only when there is no other; and it stays with what it has unless another is much nearer)
    const cost = d * (t.id === u.sfGunAt ? 0.7 : 1) + (t.spawnProtectUntil > world.time ? 5000 : 0);
    if (d < reach && cost < least && sees(world.sfLand, u, G, t)) {
      best = t;
      least = cost;
    }
  }
  return best;
}

// One step of gun `u` of `world`, on its host and on every page that shows it.
export function gunStep(world, u) {
  const G = (u.gunPose ??= makeGun(u));
  if (!G) return;
  const now = world.time,
    dt = Math.min(0.1, now - (G.at ?? now));
  if (G.at !== undefined && !(dt > 0)) return;
  G.at = now;
  const host = !world.netCopy,
    land = world.sfLand,
    W = u.weapon,
    reach = u.attackRange || W?.range || 1500;
  let t = u.sfGunAt ? (G.target?.id === u.sfGunAt ? G.target : world.units.find(x => x.id === u.sfGunAt)) || null : null;
  if (host) {
    // (the battle's own rules for a fixed gun, which fire at once whichever way it faces, are not for these)
    u.holdFire = true;
    if (t && (t.dead || t.hyper || t.cloaked || Math.hypot(t.x - u.x, t.y - u.y, (t.z || 0) - u.z) > reach * 1.1)) t = null;
    if (now >= (G.lookAt || 0)) {
      G.lookAt = now + GUN.look;
      const best = choose(world, u, G, reach);
      if (best) {
        t = best;
        G.seen = now;
      } else if (now - (G.seen || 0) > GUN.lost) t = null;
      G.clear = !!best;
    }
    u.sfGunAt = t ? t.id : 0;
  }
  if (t?.dead) t = null;
  G.target = t;
  // where its barrels should point
  let far = 0;
  if (t) {
    tipOf(u, G, G.yaw, G.pitch, undefined, _a);
    const v = G.speed,
      way = courseOf(t, _v),
      pace = t.speed || 0;
    way.x *= pace;
    way.y *= pace;
    way.z *= pace;
    let time = 0;
    for (let k = 0; k < 4; k++) {
      _b.x = t.x + way.x * time;
      _b.y = t.y + way.y * time;
      _b.z = (t.z || 0) + way.z * time;
      far = Math.hypot(_b.x - _a.x, _b.y - _a.y, _b.z - _a.z);
      time = Math.min(2.5, far / v);
    }
    // (its gunners' aim wanders about that, more for the easier ones)
    const sway = GUN.sway * (world.isPossessed?.(t) ? Math.min(2, skillOf(world, u).flakVsPlayer || 1) : 1),
      p = now + u.x * 0.01;
    _b.x += sway * Math.sin(p * 1.7);
    _b.y += sway * Math.sin(p * 2.3 + 1);
    _b.z += sway * 0.6 * Math.sin(p * 1.9 + 2);
    toward(u, G, _b.x, _b.y, _b.z, _w);
  } else {
    const k = (now / GUN.watch.secs + u.y * 0.001) * Math.PI * 2;
    _w.yaw = GUN.watch.side * Math.sin(k);
    _w.pitch = GUN.watch.up + 6 * DEG * Math.sin(k * 0.5);
    _w.short = true;
  }
  if (dt > 0) {
    // (it turns as fast as what it follows does, and closes on it)
    const same = G.of === (t?.id ?? 0),
      ease = (key, want, d) => {
        const was = G['want' + key],
          rate = same && was !== undefined ? clamp(wrap(want - was) / dt, -GUN.turn, GUN.turn) : 0,
          go = clamp(rate + d * 7, -GUN.turn, GUN.turn),
          v = (G['v' + key] += clamp(go - G['v' + key], -GUN.start * dt, GUN.start * dt));
        G['want' + key] = want;
        return Math.abs(d) < Math.abs(v * dt) && Math.sign(d) === Math.sign(v) && Math.abs(rate) < 0.02 ? d : v * dt;
      };
    G.yaw = wrap(G.yaw + ease('Yaw', _w.yaw, wrap(_w.yaw - G.yaw)));
    G.pitch = clamp(G.pitch + ease('Pitch', _w.pitch, _w.pitch - G.pitch), GUN.low, GUN.high);
    G.of = t?.id ?? 0;
  }
  const held = G.held.turretPivot;
  held.yaw = wrap(G.yaw - G.parts.yaw);
  held.pitch = G.pitch - G.parts.pitch;
  // (the page's drawn gun is held as this has it: render.js aimTurrets)
  for (const d of u.turrets || []) if (!d.hp) d.hp = G.held;
  if (!host || !W) return;
  G.wrong = Math.hypot(wrap(_w.yaw - G.yaw) * Math.cos(G.pitch), _w.pitch - G.pitch);
  const may = t && G.clear && !_w.short && far < reach * 1.05 && !(t.spawnProtectUntil > now) && !u.cloaked;
  G.wait -= dt;
  if (!may || G.wrong > (G.left > 0 ? GUN.off : GUN.lined)) {
    if (G.left > 0 && G.left < W.pulses) {
      G.left = 0;
      G.wait = W.recharge;
    }
    return;
  }
  if (G.wait > 0) return;
  if (!(G.left > 0)) G.left = W.pulses;
  const first = G.left === W.pulses,
    k = G.shots++;
  tipOf(u, G, G.yaw, G.pitch, k, _a);
  // (along its barrel, a hair toward where they meet)
  const side = G.parts.tips[k % G.parts.tips.length].y * (u.scale || 1),
    yaw = u.heading + G.yaw - clamp(Math.atan2(side, Math.max(150, far)), -GUN.cross, GUN.cross),
    cp = Math.cos(G.pitch),
    aimDir = { x: Math.cos(yaw) * cp, y: Math.sin(yaw) * cp, z: Math.sin(G.pitch) };
  const { x, y, z } = _a;
  if (world.launch(W.proj, u, t, null, x, y, z, W.damageType, null, { range: reach, damage: GUN.damage, speedMult: GUN.speed / Math.max(1, gunSpeed(u, W.proj) * 30), forward: yaw, aimDir }) !== false && first && world.viewerSees(u)) {
    const sound = sfGunSound(fireSound(u.type, W.proj), W.proj);
    if (sound) world.audio?.play?.(sound, x, y, undefined, { z, reach: sfGunReach(sound), pitch: sfGunPitch(u, sound) });
  }
  G.wait = --G.left > 0 ? W.pulseDelay : (W.recharge * (u.mods?.weaponDelay ?? 1)) / (u.bonus?.fireRate || 1);
}

function makeGun(u) {
  const T = u.type,
    parts = gunParts(T.str('Space_Model_Name'), T.str('Turret_Bone_Name'), T.str('Barrel_Bone_Name'));
  if (!parts) return null;
  return {
    parts,
    yaw: 0,
    pitch: GUN.watch.up,
    vYaw: 0,
    vPitch: 0,
    left: 0,
    wait: 1,
    shots: 0,
    speed: GUN.speed,
    held: { alive: true, target: null, turretPivot: { stepped: true, yaw: 0, pitch: 0 } }
  };
}
