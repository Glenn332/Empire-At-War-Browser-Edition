import { Vector3 } from 'three';
import { cameraEase as easeProgress } from './tacticalsuperweaponcamera.js';
import { infantryShot, vehicleShot, flyingShot } from './landcamerapaths.js';
import { db } from '../gamedata.js';
import { getModelData } from '../model.js';
import { visibleExtentsOf } from './collmesh.js';

const FPS = 30;
const DEG = Math.PI / 180;
const random = (low, high) => low + Math.random() * (high - low);
const randomInt = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
const sign = () => (Math.random() < 0.5 ? -1 : 1);
const NO_PASS_ALTERNATIVE = new Set(['NEBULON_B_FRIGATE', 'ALLIANCE_ASSAULT_FRIGATE']);

export function unitExtents(unit) {
  const type = unit.type;
  const cache = unit.holder ? '_landCinematicExtents' : '_cinematicExtents';
  if (!type[cache]) {
    const data = getModelData(type.str(unit.holder ? 'Land_Model_Name' : 'Space_Model_Name')),
      box = data ? visibleExtentsOf(data) : null,
      fallback = unit.inst?.radius || unit.visualRadius || unit.radius || 50;
    type[cache] = box && Math.max(...box) > 1 ? [Math.abs(box[0]), Math.abs(box[1]), Math.abs(box[2])] : [fallback, fallback, fallback * 0.5];
  }
  const scale = unit.holder?.scale.x || unit.scale || 1,
    extents = type[cache];
  return [extents[0] * scale, extents[1] * scale, extents[2] * scale];
}

function sizeFactor(length) {
  const t = Math.min(1, Math.max(0, (length - 30) / 470));
  return t * t * (3 - 2 * t);
}

const rotatedOffset = new Vector3();

function modelToWorld(unit, local, out, pose = unit.obj || unit.holder || unit) {
  if (pose.quaternion && !unit.world?.modelOpts?.headless) {
    rotatedOffset.fromArray(local).applyQuaternion(pose.quaternion);
    out.x = unit.x + rotatedOffset.x;
    out.y = unit.y + rotatedOffset.y;
    out.z = (unit.z || 0) + rotatedOffset.z;
    return out;
  }
  const heading = pose.heading ?? unit.heading ?? 0;
  const c = Math.cos(heading),
    s = Math.sin(heading),
    forward = -local[1],
    left = local[0];
  out.x = unit.x + c * forward - s * left;
  out.y = unit.y + s * forward + c * left;
  out.z = (unit.z || 0) + local[2];
  return out;
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function salient(game, candidate) {
  const type = candidate.type;
  if (candidate.dead || candidate.hyper || candidate.cloaked || candidate.isPad) return false;
  if (candidate.player?.id < 0) return false;
  if (!type.bool('Movie_Object', true) || !type.str(game.landBattle ? 'Land_Model_Name' : 'Space_Model_Name')) return false;
  if (candidate.fogA < 0.9 || /^(Team|Transport)$/i.test(type.tag)) return false;
  if (type.categories?.().has('WALL')) return false;
  return game.cine.visible(candidate);
}

function scoreCandidates(game, list) {
  const constants = db.constants,
    weights = {
      size: constants.num('Saliency_Size', 1),
      power: constants.num('Saliency_Power', 1),
      x: constants.num('Saliency_X', 0.5),
      y: constants.num('Saliency_Y', 0.5),
      health: constants.num('Saliency_Health', 1),
      targets: constants.num('Saliency_Targets', 1.5),
      speed: constants.num('Saliency_Speed', 1)
    };
  const targeted = new Map();
  for (const unit of list) {
    let count = 0;
    for (const source of [unit, ...(unit.hardpoints || unit.guns || [])]) {
      if (!source.target || source.target.dead) continue;
      targeted.set(source.target, (targeted.get(source.target) || 0) + 1);
      count++;
    }
    targeted.set(unit, targeted.has(unit) ? targeted.get(unit) + 1 : count);
  }
  const rows = list.map(unit => {
    const extents = unitExtents(unit);
    return {
      unit,
      size: extents[0] ** 2 + extents[1] ** 2 + extents[2] ** 2,
      power: unit.type.num('AI_Combat_Power', 0),
      x: unit.x,
      y: unit.y,
      health: unit.health,
      targets: targeted.get(unit) || 0,
      speed: game.landBattle ? Math.hypot(unit.mvx || 0, unit.mvy || 0) :
        unit.l1x === undefined ? unit.speed || 0 : Math.hypot(unit.x - unit.l1x, unit.y - unit.l1y, unit.z - unit.l1z)
    };
  });
  const range = key => {
    let low = Infinity,
      high = -Infinity,
      sum = 0;
    for (const row of rows) {
      low = Math.min(low, row[key]);
      high = Math.max(high, row[key]);
      sum += row[key];
    }
    return { low, span: high - low, mean: sum / rows.length };
  };
  const ranges = Object.fromEntries(Object.keys(weights).map(key => [key, range(key)]));
  const norm = (key, value) => (ranges[key].span > 0 ? (value - ranges[key].low) / ranges[key].span : 0);
  const central = (key, value) => (ranges[key].span > 0 ? 1 - Math.abs(value - ranges[key].mean) / ranges[key].span : 1);
  for (const axis of ['x', 'y']) {
    let low = 1, high = 0;
    for (const row of rows) {
      const value = central(axis, row[axis]);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    weights[axis] *= high - low;
  }
  for (const row of rows)
    row.score =
      weights.size * norm('size', row.size) +
      weights.power * norm('power', row.power) +
      weights.x * central('x', row.x) +
      weights.y * central('y', row.y) +
      weights.health * (1 - norm('health', row.health)) +
      weights.targets * norm('targets', row.targets) +
      weights.speed * norm('speed', row.speed);
  return rows.sort((a, b) => b.score - a.score).map(row => row.unit);
}

export function pickCinematicSubject(game, previous, first) {
  const world = game.world;
  if (first) {
    const own = world.units.filter(unit =>
      (game.landBattle ? unit.side === game.me : unit.player === game.human) && salient(game, unit));
    if (own.length) return { unit: own[randomInt(0, own.length - 1)] };
  }
  if (previous && !previous.dead && randomInt(0, 2) > 0) {
    const target = previous.target;
    if (target?.type && salient(game, target)) return { unit: target };
  }
  const candidates = world.units.filter(unit =>
    (game.landBattle ? !unit.structure && !unit.flies && unit.speed > 0 : unit.isMobile) && salient(game, unit));
  if (!candidates.length) return null;
  const ranked = scoreCandidates(game, candidates);
  const top = Math.min(ranked.length - 1, 10);
  let unit = ranked[0];
  for (let attempt = 0; attempt < top; attempt++) {
    const candidate = ranked[randomInt(0, top)];
    if (candidate !== previous && candidate.type !== previous?.type) {
      unit = candidate;
      break;
    }
  }
  if (randomInt(0, 3) > 0 && unit.hardpoints?.length) {
    for (let attempt = 0; attempt < unit.hardpoints.length; attempt++) {
      const hardpoint = unit.hardpoints[randomInt(0, unit.hardpoints.length - 1)];
      if ((!hardpoint.destroyable || hardpoint.alive) && hardpoint.target && !hardpoint.target.dead) return { unit, hardpoint };
    }
  }
  return { unit };
}

function pathShot({ unit, duration, lag = 0.9, camera, look }) {
  return { unit, duration: Math.trunc(duration * FPS + 1e-8) / FPS, lag, camera, look };
}

function orbitShot(unit, extents) {
  const length = Math.hypot(...extents),
    f = sizeFactor(length),
    direction = sign(),
    start = Math.random() < 0.5 ? 0 : Math.PI,
    period = 600 / FPS,
    duration = (90 + Math.trunc(180 * f)) / FPS;
  return pathShot({
    unit,
    duration,
    camera: (t, out) => {
      const turn = direction * ((2 * Math.PI) / period) * duration * easeProgress(t / duration, 0.25, 0),
        angle = start + turn;
      out.x = unit.x + Math.cos(angle) * 2 * length;
      out.y = unit.y + Math.sin(angle) * 2 * length;
      out.z = (unit.z || 0) + 1.25 * extents[2];
    },
    look: (t, out) => modelToWorld(unit, [0, 0, 0], out)
  });
}

function passShot(unit, extents) {
  const length = Math.hypot(...extents),
    f = sizeFactor(length);
  if (Math.random() < 0.5 && !NO_PASS_ALTERNATIVE.has(unit.type.name.toUpperCase())) {
    const duration = Math.trunc((1 + f) * 8 * FPS) / FPS,
      from = [0, -0.6 * extents[1], -extents[2]],
      to = [0, 3 * extents[1], -1.5 * extents[2]];
    return pathShot({
      unit,
      duration,
      camera: (t, out) => modelToWorld(unit, mix(from, to, easeProgress(t / duration, 0.1, 0)), out),
      look: (t, out) => modelToWorld(unit, [0, -6 * extents[1], 0], out)
    });
  }
  const side = sign(),
    frozen = { heading: unit.heading, quaternion: (unit.obj || unit.holder)?.quaternion?.clone() },
    duration = Math.trunc((3 + 4 * f) * FPS) / FPS,
    from = [2 * extents[0], 2 * side * extents[1], 2 * extents[2]],
    to = [2 * extents[0], -2 * side * extents[1], 2 * extents[2]];
  return pathShot({
    unit,
    duration,
    camera: (t, out) => modelToWorld(unit, mix(from, to, easeProgress(t / duration, 0.25, 0.25)), out, frozen),
    look: (t, out) => modelToWorld(unit, [0, 0, 0], out)
  });
}

function fighterShot(unit, extents) {
  const length = Math.hypot(...extents),
    theta = (Math.random() < 0.5 ? randomInt(-45, 45) : randomInt(135, 225)) * DEG,
    c = Math.cos(theta),
    s = Math.sin(theta);
  let from, to, duration;
  if (Math.random() < 0.5) {
    duration = randomInt(60, 120) / FPS;
    const side = sign();
    from = [6 * length * c, side * Math.random() * length, 6 * length * s];
    to = [6 * length * c, side * Math.random() * length, 6 * length * s];
  } else {
    duration = 4;
    from = [3 * length * c, -Math.random() * length, 3 * length * s];
    to = [3 * length * c, Math.random() * length, 3 * length * s];
  }
  const shot = pathShot({
    unit,
    duration,
    lag: 0.99,
    camera: (t, out) => modelToWorld(unit, mix(from, to, easeProgress(t / duration, 0.1, 0)), out),
    look: (t, out) => modelToWorld(unit, [0, 0, 0], out)
  });
  shot.fighterLength = length;
  return shot;
}

function flybyShot(unit, extents) {
  const length = Math.hypot(...extents),
    azimuth = random(0, 360) * DEG,
    elevation = random(20, 45) * DEG * sign(),
    distance = random(2 * length, 4 * length),
    centre = { x: unit.x, y: unit.y, z: unit.z || 0 },
    camera = {
      x: centre.x + distance * Math.cos(elevation) * Math.cos(azimuth),
      y: centre.y + distance * Math.cos(elevation) * Math.sin(azimuth),
      z: centre.z + distance * Math.sin(elevation)
    };
  return pathShot({
    unit,
    duration: 60 / FPS,
    lag: 0,
    camera: (t, out) => Object.assign(out, camera),
    look: (t, out) => Object.assign(out, centre)
  });
}

function targetInFront(unit) {
  const target = unit.target;
  if (!target || target.dead) return null;
  const dx = target.x - unit.x,
    dy = target.y - unit.y;
  if (Math.hypot(dx, dy) <= 80) return null;
  return dx * Math.cos(unit.heading) + dy * Math.sin(unit.heading) > 0 ? target : null;
}

function frigateShot(unit, extents) {
  const largest = Math.max(extents[0], extents[2]),
    hold = randomInt(90, 120) / FPS,
    start = [0, randomInt(5, 10) * extents[1], randomInt(1, 7) * largest],
    target = targetInFront(unit);
  if (!target) {
    const end = [0, 0, largest],
      ahead = [0, -5 * random(1, 2) * extents[1], 0];
    return pathShot({
      unit,
      duration: hold,
      camera: (t, out) => modelToWorld(unit, mix(start, end, easeProgress(t / hold, 0, 0.25)), out),
      look: (t, out) => modelToWorld(unit, mix([0, 0, 0], ahead, Math.min(1, t / hold)), out)
    });
  }
  const targetExtents = unitExtents(target),
    onTarget = [0, -1.5 * targetExtents[1], 2 * targetExtents[2]],
    from = { x: 0, y: 0, z: 0 },
    to = { x: 0, y: 0, z: 0 };
  return pathShot({
    unit,
    duration: 2 * hold,
    camera: (t, out) => {
      if (t < hold) return modelToWorld(unit, start, out);
      modelToWorld(unit, start, from);
      modelToWorld(target, onTarget, to);
      const k = easeProgress((t - hold) / hold, 0, 0.5);
      out.x = from.x + (to.x - from.x) * k;
      out.y = from.y + (to.y - from.y) * k;
      out.z = from.z + (to.z - from.z) * k;
    },
    look: (t, out) => {
      const k = Math.min(1, Math.max(0, (t - hold) / hold));
      out.x = unit.x + (target.x - unit.x) * k;
      out.y = unit.y + (target.y - unit.y) * k;
      out.z = (unit.z || 0) + ((target.z || 0) - (unit.z || 0)) * k;
    }
  });
}

function stationShot(unit, extents) {
  const hold = randomInt(60, 90) / FPS,
    sideX = sign(),
    sideY = sign(),
    from = [sideX * extents[0], sideY * extents[1], 2 * extents[2]],
    to = [2 * sideX * extents[0], 2 * sideY * extents[1], 3 * extents[2]],
    target = unit.target && !unit.target.dead ? unit.target : null;
  return pathShot({
    unit,
    duration: target ? 2 * hold : hold,
    camera: (t, out) => modelToWorld(unit, mix(from, to, easeProgress(t / hold, 0.25, 0.25)), out),
    look: (t, out) => {
      const k = target ? Math.min(1, Math.max(0, (t - hold) / hold)) : 0;
      out.x = unit.x + ((target?.x ?? unit.x) - unit.x) * k;
      out.y = unit.y + ((target?.y ?? unit.y) - unit.y) * k;
      out.z = (unit.z || 0) + ((target?.z ?? unit.z ?? 0) - (unit.z || 0)) * k;
    }
  });
}

function hardpointShot(game, unit, hardpoint) {
  const target = hardpoint.target;
  if (!target || target.dead || !game.cine.visible(target)) return null;
  const point = { x: 0, y: 0, z: 0 };
  const shot = pathShot({
    unit,
    duration: randomInt(120, 180) / FPS,
    camera: (t, out) => {
      hardpoint.worldPos(point);
      out.x = point.x;
      out.y = point.y;
      out.z = point.z + 200;
    },
    look: (t, out) => {
      out.x = target.x;
      out.y = target.y;
      out.z = target.z || 0;
    }
  });
  shot.zoomMode = randomInt(0, 2);
  shot.zoomTarget = target;
  shot.shakeDuration = shot.duration * 2;
  return shot;
}

export function shotAngle(shot, angle, distance) {
  if (!shot?.zoomMode || shot.zoomTarget.dead) return angle;
  const frame = Math.floor(shot.t * FPS + 1e-6);
  const end = Math.round(shot.duration * FPS);
  const staged = shot.zoomMode === 2;
  if (!shot.zoom) {
    if (frame <= Math.floor(end / 2) - (staged ? 5 : 0) || end - frame < 36) return angle;
    const apparent = 2 * Math.atan2(Math.hypot(...unitExtents(shot.zoomTarget)), distance) / DEG;
    if (Math.abs(apparent - angle) <= 10) return angle;
    shot.zoom = { start: frame, angle: Math.max(25, Math.min(55, apparent)) };
  }
  const elapsed = frame - shot.zoom.start;
  const initial = easeProgress((elapsed - 1) / 6, 0.1, 0.1);
  const progress = staged ? 0.75 * initial + 0.25 * easeProgress((elapsed - 22) / 6, 0.1, 0.1) : initial;
  return angle + (shot.zoom.angle - angle) * progress;
}

export function cinematicShot(game, unit, hardpoint) {
  const extents = unitExtents(unit),
    categories = unit.type.categories();
  if (hardpoint) {
    const shot = hardpointShot(game, unit, hardpoint);
    if (shot) return shot;
  }
  if (categories.has('FIGHTER')) return fighterShot(unit, extents);
  if (game.landBattle && categories.has('INFANTRY')) return infantryShot(unit, extents);
  if (randomInt(0, 3) === 0) return flybyShot(unit, extents);
  if (categories.has('BOMBER') || categories.has('CORVETTE')) return Math.random() < 0.5 ? frigateShot(unit, extents) : fighterShot(unit, extents);
  if (categories.has('FRIGATE')) return frigateShot(unit, extents);
  if (game.landBattle) {
    if (categories.has('VEHICLE')) return vehicleShot(unit, extents);
    if (unit.flies) return flyingShot(unit, extents);
    if (!unit.structure) return Math.hypot(...extents) < 30 ? infantryShot(unit, extents) : vehicleShot(unit, extents);
  }
  if (!unit.isMobile) return stationShot(unit, extents);
  return Math.random() < 0.5 ? orbitShot(unit, extents) : passShot(unit, extents);
}
