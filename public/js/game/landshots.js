import { db } from '../gamedata.js';
import { LaserBatch } from './laser.js';
import { ShotModels, shotEffectFrame, startShotIdle } from './shotmodels.js';

const MAX = 900;

// The tangent of a lob includes its changing vertical speed.
function riseOf(shot) {
  if (!shot.arc) return shot.vz || 0;
  const progress = Math.max(0, 1 - shot.left / shot.total);
  return (shot.vz || 0) + (shot.arc * 4 * (1 - 2 * progress) * (shot.speed ?? shot.w.speed)) / Math.max(1, shot.total);
}

export class Shots {
  constructor(scene, effects) {
    this.fx = effects;
    this.beams = new LaserBatch(MAX, false);
    this.kites = new LaserBatch(MAX, true);
    scene.add(this.beams.mesh, this.kites.mesh);
    this.models = new ShotModels(scene);
    this.looks = new Map();
    this.live = new Map();
    this.frame = 0;
    this.warmup = null;
  }

  lookOf(projectile) {
    let look = this.looks.get(projectile);
    if (look) return look;
    const mode = projectile.num('Projectile_Custom_Render', 0);
    const file = projectile.str('Land_Model_Name').toUpperCase();
    if (mode === 1 || mode === 2) {
      look = {
        kind: 'pill',
        laser: LaserBatch.lookOf(projectile),
        long: projectile.num('Projectile_Length', 4),
        wide: projectile.num('Projectile_Width', 1)
      };
    } else if (!mode && file) {
      // The ALO contents decide whether to draw a model, emit particles, or do both.
      look = {
        kind: 'model',
        file,
        scale: projectile.num('Scale_Factor', 1),
        ready: this.models.prepare(file)
      };
    } else look = { kind: 'none' };
    this.looks.set(projectile, look);
    return look;
  }

  drawModel(shot, look) {
    const model = this.models.byFile.get(look.file);
    if (!model) return;
    let pose = this.live.get(shot);
    if (!pose) {
      pose = { handles: null };
      startShotIdle(pose, shot.w.proj, model);
      this.live.set(shot, pose);
    }
    pose.frame = this.frame;
    pose.x = shot.x;
    pose.y = shot.y;
    pose.z = shot.z;
    pose.vx = shot.vx;
    pose.vy = shot.vy;
    pose.vz = riseOf(shot);
    pose.age = shot.age;
    if (!pose.handles && model.proxies.length) {
      pose.handles = [];
      for (const proxy of model.proxies) {
        const handle = this.fx.spawn(proxy.name, frame => shotEffectFrame(frame, pose, proxy, model, look.scale), { basis: proxy.basis });
        if (handle) pose.handles.push(handle);
      }
    }
    const parts = this.models.partsAt(model, pose);
    if (!parts.length) return;
    const speed = Math.hypot(pose.vx, pose.vy, pose.vz) || 1;
    this.models.add(parts, look.scale, shot.x, shot.y, shot.z, pose.vx / speed, pose.vy / speed, pose.vz / speed);
  }

  update(shots, camera, view) {
    this.frame++;
    this.models.begin();
    if (this.warmup) {
      const { models, x, y, z } = this.warmup;
      for (const model of models) if (model) this.models.add(model.parts, 1, x, y, z, 1, 0, 0);
    }
    const span = 1 / Math.max(1, camera.far - camera.near);
    const beams = this.beams;
    const kites = this.kites;
    beams.begin();
    kites.begin();
    const beamUniforms = beams.mesh.material.uniforms;
    const kiteUniforms = kites.mesh.material.uniforms;
    beamUniforms.depthSpan.value.set(span, camera.near * span);
    kiteUniforms.depthSpan.value.set(span, camera.near * span);
    beamUniforms.zScale.value = db.constants.num('Laser_Beam_Z_Scale_Factor', 8);
    kiteUniforms.zScale.value = db.constants.num('Laser_Kite_Z_Scale_Factor', 1.2);
    for (const shot of shots) {
      if (shot.hidden) continue;
      const look = this.lookOf(shot.w.proj);
      if (look.kind === 'model') {
        this.drawModel(shot, look);
        continue;
      }
      if (look.kind !== 'pill') continue;
      if (view && (shot.x - view.x) ** 2 + (shot.y - view.y) ** 2 > view.r * view.r * 1.5) continue;
      const speed = Math.hypot(shot.vx, shot.vy, shot.vz) || 1;
      const batch = look.laser.kite ? kites : beams;
      const boost = this.boost?.(shot);
      let laser = look.laser;
      if (boost) {
        laser = look.lit ||= { ...laser, r: laser.r * boost.bright, g: laser.g * boost.bright, b: laser.b * boost.bright };
      }
      batch.add(
        shot.x,
        shot.y,
        shot.z,
        shot.vx / speed,
        shot.vy / speed,
        shot.vz / speed,
        look.long * (boost?.long ?? 1),
        look.wide * (boost?.wide ?? 1),
        laser
      );
    }
    beams.end();
    kites.end();
    this.models.end();
    for (const [shot, pose] of this.live) {
      if (pose.frame === this.frame) continue;
      if (pose.handles) for (const handle of pose.handles) handle.release();
      this.live.delete(shot);
    }
  }
}
