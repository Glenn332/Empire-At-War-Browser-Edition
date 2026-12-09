import * as THREE from 'three';
import { loadModel } from '../model.js';
import { AnimState, animName, loadALA, loopTime } from '../ala.js';
import { db } from '../gamedata.js';
import { LaserBatch } from './laser.js';

const MAX = 900;
const _q = new THREE.Quaternion(),
  _X = new THREE.Vector3(1, 0, 0),
  _up = new THREE.Vector3(0, 0, 1);

// how fast a shot climbs, the lob of an arcing shot included
function riseOf(s) {
  const k = Math.max(0, 1 - s.left / s.total);
  return (s.vz || 0) + (s.arc ? (s.arc * 4 * (1 - 2 * k) * (s.speed ?? s.w.speed)) / Math.max(1, s.total) : 0);
}

export class Shots {
  constructor(scene, fx) {
    this.scene = scene;
    this.fx = fx;
    this.beams = new LaserBatch(MAX, false);
    this.kites = new LaserBatch(MAX, true);
    scene.add(this.beams.mesh, this.kites.mesh);
    this.looks = new Map();
    this.live = new Map();
    this.spare = new Map();
  }

  lookOf(P) {
    let L = this.looks.get(P);
    if (L) return L;
    const file = P.str('Land_Model_Name') || P.str('Space_Model_Name'),
      mode = P.num('Projectile_Custom_Render', 0);
    if (/INVISIBLE/i.test(file)) L = { kind: 'none' };
    else if (!mode && !file) L = { kind: 'none' };
    else if (mode > 0)
      L = { kind: 'pill', laser: LaserBatch.lookOf(P), long: P.num('Projectile_Length', 3), wide: P.num('Projectile_Width', 0.3) };
    else if (/^P_/i.test(file)) L = { kind: 'fx', file };
    else L = { kind: 'model', file, scale: P.num('Scale_Factor', 1) };
    this.looks.set(P, L);
    return L;
  }

  update(shots, camera, look) {
    const seen = new Set(),
      beams = this.beams,
      kites = this.kites;
    beams.begin();
    kites.begin();
    {
      const span = 1 / Math.max(1, camera.far - camera.near),
        C = db.constants,
        bu = beams.mesh.material.uniforms,
        ku = kites.mesh.material.uniforms;
      bu.depthSpan.value.set(span, camera.near * span);
      ku.depthSpan.value.set(span, camera.near * span);
      bu.zScale.value = C.num('Laser_Beam_Z_Scale_Factor', 8);
      ku.zScale.value = C.num('Laser_Kite_Z_Scale_Factor', 1.2);
    }
    for (const s of shots) {
      if (s.hidden) continue;
      const L = this.lookOf(s.w.proj);
      if (L.kind === 'none') continue;
      if (L.kind === 'pill') {
        if (look && (s.x - look.x) ** 2 + (s.y - look.y) ** 2 > look.r * look.r * 1.5) continue;
        const sp = Math.hypot(s.vx, s.vy, s.vz) || 1,
          B = this.boost ? this.boost(s) : null;
        if (B) {
          // a bolt drawn bolder (the player's own): longer, wider and brighter
          const lit = (L.lit ||= { ...L.laser, r: L.laser.r * B.bright, g: L.laser.g * B.bright, b: L.laser.b * B.bright });
          (L.laser.kite ? kites : beams).add(s.x, s.y, s.z, s.vx / sp, s.vy / sp, s.vz / sp, L.long * B.long, L.wide * B.wide, lit);
          continue;
        }
        (L.laser.kite ? kites : beams).add(s.x, s.y, s.z, s.vx / sp, s.vy / sp, s.vz / sp, L.long, L.wide, L.laser);
        continue;
      }
      seen.add(s);
      let it = this.live.get(s);
      if (!it) {
        if (L.kind === 'fx') {
          const sys = this.fx.spawn(L.file, f => {
            f.x = s.x;
            f.y = s.y;
            f.z = s.z;
            f.rot = Math.atan2(s.vy, s.vx) + Math.PI / 2;
            // the effect tips up or down with the shot's flight, its arc included, as a shot model does
            f.pitch = Math.atan2(riseOf(s), Math.hypot(s.vx, s.vy) || 1e-3);
            f.scale = 1;
            f.vx = s.vx;
            f.vy = s.vy;
            f.vz = s.vz || 0;
          });
          if (!sys) continue;
          it = { sys };
        } else {
          const pool = this.spare.get(L.file) || [];
          let holder = pool.pop();
          if (!holder) {
            holder = new THREE.Group();
            loadModel(L.file)
              .then(async inst => {
                if (!inst) return;
                holder.add(inst.root);
                // the model plays its idle animation while it flies, as in the original game (a bolt's bones
                // stretch it into a streak)
                const idle = await Promise.resolve(loadALA(animName(L.file, 'IDLE', 0))).catch(() => null);
                if (idle && idle.frames > 1) holder.userData.idle = new AnimState(inst, idle, { loop: true });
              })
              .catch(() => {});
            this.scene.add(holder);
          }
          // holders are pooled by model file, and projectiles sharing a model differ in Scale_Factor
          holder.scale.setScalar(L.scale);
          holder.visible = true;
          it = { holder, file: L.file, born: performance.now() };
        }
        this.live.set(s, it);
      }
      if (it.holder) {
        const idle = it.holder.userData.idle;
        if (idle) {
          idle.time = ((performance.now() - it.born) / 1000) % loopTime(idle.anim);
          idle.pose();
        }
        const sp = Math.hypot(s.vx, s.vy) || 1e-3,
          rise = riseOf(s);
        it.holder.position.set(s.x, s.y, s.z);
        it.holder.quaternion
          .setFromAxisAngle(_up, Math.atan2(s.vy, s.vx) + Math.PI / 2)
          .multiply(_q.setFromAxisAngle(_X, -Math.atan2(rise, sp)));
      }
    }
    beams.end();
    kites.end();
    for (const [s, it] of this.live) {
      if (seen.has(s)) continue;
      if (it.sys) it.sys.release();
      else {
        it.holder.visible = false;
        if (!this.spare.has(it.file)) this.spare.set(it.file, []);
        this.spare.get(it.file).push(it.holder);
      }
      this.live.delete(s);
    }
  }
}
