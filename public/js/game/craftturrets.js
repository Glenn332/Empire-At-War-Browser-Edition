// The turrets a craft carries that aim by themselves (fighterguns.js), measured from the drawn model: where they turn,
// where their barrels lift, where the barrels end and which way they point. The battle turns them by this, the picture
// draws them by it, and the shots leave from it. A turret is the craft's own (Turret_Bone_Name of its type), that of
// a hardpoint on the craft's model, or that of the model a hardpoint attaches.
import { Matrix4 } from '../../vendor/three/build/three.module.js';
import { placeOnUnit, unitIn } from './sim.js';

const DEG = Math.PI / 180,
  LOGIC_FPS = 30;
// Barrels count as on target when they point no further than this past it.
export const ON_TARGET = 1.5 * DEG;
// Which gun the craft's own turret goes by in a message, where the others go by the place of their hardpoint.
const OWN_TURRET = -1;

const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const less = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const unitLength = v => {
  const length = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
};

// A vector turned about an axis (a unit vector).
function turned(v, axis, angle) {
  if (!angle) return v;
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    along = dot(axis, v) * (1 - cos),
    side = cross(axis, v);
  return { x: v.x * cos + side.x * sin + axis.x * along, y: v.y * cos + side.y * sin + axis.y * along, z: v.z * cos + side.z * sin + axis.z * along };
}
const turnedAbout = (point, centre, axis, angle) => {
  if (!angle) return point;
  const way = turned(less(point, centre), axis, angle);
  return { x: centre.x + way.x, y: centre.y + way.y, z: centre.z + way.z };
};

// Models look along -Y with X to their left; a unit's own frame is forward, left, up.
const column = (matrix, index) => {
  const e = matrix.elements;
  return unitLength({ x: -e[index * 4 + 1], y: e[index * 4], z: e[index * 4 + 2] });
};
const placeIn = (matrix, scale) => ({ x: -matrix.elements[13] * scale, y: matrix.elements[12] * scale, z: matrix.elements[14] * scale });

const rides = (bone, carrier) => {
  for (let node = bone; node; node = node.parent) if (node === carrier) return true;
  return false;
};

// A bone in its model, with the turret and its barrels at rest whatever way they are drawn now.
function restMatrix(bone, root, resting) {
  const matrix = new Matrix4(),
    local = new Matrix4();
  for (let node = bone; node && node !== root; node = node.parent) {
    const rest = resting.includes(node) ? node.userData.rest : null;
    if (rest) local.compose(rest.p, rest.q, rest.s);
    else local.compose(node.position, node.quaternion, node.scale);
    matrix.premultiply(local);
  }
  return matrix;
}

// Which way a barrel points: along its fire bone's X axis, or, where that points aside, along the axis of the bone
// that runs from the barrel's root to its end.
function barrelWay(bone, from) {
  const reach = less(placeIn(bone, 1), from),
    forward = column(bone, 0);
  if (Math.hypot(reach.x, reach.y, reach.z) < 1e-3) return forward;
  const way = unitLength(reach);
  if (dot(forward, way) >= 0.7) return forward;
  let best = forward,
    most = dot(forward, way);
  for (const index of [0, 1, 2])
    for (const sign of [1, -1]) {
      const axis = column(bone, index),
        close = dot(axis, way) * sign;
      if (close > most + 1e-6) {
        most = close;
        best = { x: axis.x * sign, y: axis.y * sign, z: axis.z * sign };
      }
    }
  return best;
}

export class CraftTurret {
  constructor(unit, { index, held, inst, place, def, turretBone, fireBones }) {
    this.unit = unit;
    this.index = index;
    this.held = held; // the yaw and pitch it is drawn at
    const barrelBone = inst.bone(def.str('Barrel_Bone_Name')),
      liftBone = barrelBone && rides(barrelBone, turretBone) ? barrelBone : turretBone,
      resting = [turretBone, liftBone],
      inUnit = bone => new Matrix4().multiplyMatrices(place, restMatrix(bone, inst.root, resting)),
      turret = inUnit(turretBone),
      lift = inUnit(liftBone),
      { scale } = unit;
    this.centre = placeIn(turret, scale);
    this.axis = column(turret, 2);
    this.liftCentre = placeIn(lift, scale);
    // (as it is drawn: the barrels lift about the model's sideways axis)
    const side = column(place, 0);
    this.liftAxis = { x: -side.x, y: -side.y, z: -side.z };
    this.barrels = fireBones.map(bone => {
      const matrix = inUnit(bone);
      return { tip: placeIn(matrix, scale), way: barrelWay(matrix, placeIn(lift, 1)) };
    });
    // how far a positive pitch lifts the barrels away from the plane the turret turns in
    const rise = fireBones.every(bone => rides(bone, liftBone)) ? dot(cross(this.liftAxis, this.barrels[0].way), this.axis) : 0;
    this.liftSign = Math.abs(rise) > 0.5 ? Math.sign(rise) : 0;
    this.yawLimit = (Math.min(360, def.num('Turret_Rotate_Extent_Degrees', 360)) * DEG) / 2;
    this.pitchLimit = (Math.min(180, def.num('Turret_Elevate_Extent_Degrees', 60)) * DEG) / 2;
    this.rate = (def.num('Turret_Rotate_Speed', 3) || 3) * LOGIC_FPS * DEG;
    held.yaw ||= 0;
    held.pitch ||= 0;
  }

  barrel(index) {
    return this.barrels[index % this.barrels.length];
  }

  // The end of a barrel in the craft's frame, with the turret turned like that.
  tipAt({ tip }, yaw = this.held.yaw, pitch = this.held.pitch) {
    return turnedAbout(turnedAbout(tip, this.liftCentre, this.liftAxis, pitch), this.centre, this.axis, yaw);
  }

  wayAt({ way }, yaw = this.held.yaw, pitch = this.held.pitch) {
    return turned(turned(way, this.liftAxis, pitch), this.axis, yaw);
  }

  // How the turret has to stand for the barrel to point at a point of the craft's frame, whatever its limits.
  bearing(barrel, point) {
    let { yaw, pitch } = this.held;
    // (the end of the barrel moves as the turret turns, so the answer closes in on itself)
    for (let round = 0; round < 4; round++) {
      const way = unitLength(less(point, this.tipAt(barrel, yaw, pitch))),
        height = clamp(dot(way, this.axis), -1, 1),
        rest = clamp(dot(barrel.way, this.axis), -1, 1);
      pitch = this.liftSign * (Math.asin(height) - Math.asin(rest));
      const lifted = turned(barrel.way, this.liftAxis, pitch);
      yaw = Math.atan2(dot(cross(lifted, way), this.axis), dot(lifted, way) - dot(lifted, this.axis) * height);
    }
    return { yaw, pitch };
  }

  allows({ yaw, pitch }) {
    return (this.yawLimit >= Math.PI || Math.abs(yaw) <= this.yawLimit + ON_TARGET) && Math.abs(pitch) <= this.pitchLimit + ON_TARGET;
  }

  turn({ yaw, pitch }, elapsed) {
    const { held, yawLimit, pitchLimit } = this,
      most = this.rate * elapsed,
      round = yawLimit >= Math.PI,
      turn = round ? wrapAngle(yaw - held.yaw) : clamp(yaw, -yawLimit, yawLimit) - held.yaw;
    held.yaw = round ? wrapAngle(held.yaw + clamp(turn, -most, most)) : held.yaw + clamp(turn, -most, most);
    held.pitch += clamp(clamp(pitch, -pitchLimit, pitchLimit) - held.pitch, -most, most);
  }

  isOn(barrel, point) {
    return dot(this.wayAt(barrel), unitLength(less(point, this.tipAt(barrel)))) >= Math.cos(ON_TARGET);
  }

  muzzle(barrel, out) {
    const tip = this.tipAt(barrel);
    return placeOnUnit(this.unit, tip.x, tip.y, tip.z, out);
  }
}

const fireBonesOn = (inst, def, turretBone) =>
  [...new Set([def.str('Fire_Bone_A'), def.str('Fire_Bone_B')].map(name => inst.bone(name)))].filter(bone => bone && rides(bone, turretBone));

// The turret a hardpoint's shots leave from, or null for a gun that is fixed to the hull. `known`: the turrets found so
// far, as several hardpoints can sit on the craft's own.
function turretOf(unit, hardpoint, known) {
  const { model } = unit,
    { def } = hardpoint,
    index = unit.hardpoints.indexOf(hardpoint),
    find = (inst, name) => {
      const turretBone = inst?.bone(name),
        fireBones = turretBone ? fireBonesOn(inst, def, turretBone) : [];
      return fireBones.length ? { inst, turretBone, fireBones } : null;
    };
  // (the fire bones of an attached model often have the names of the hull's own guns)
  const attached = hardpoint.bone && find(hardpoint.model, def.str('Turret_Bone_Name')),
    onCraft = !attached && hardpoint.onTurret && unit.turretAim && find(model, unit.type.str('Turret_Bone_Name')),
    own = attached || (!onCraft && find(model, def.str('Turret_Bone_Name')));
  if (own) {
    const place = attached ? unit.modelMatrix(hardpoint.bone, new Matrix4()) : new Matrix4();
    return new CraftTurret(unit, { ...own, index, place, def, held: (hardpoint.heldAim ||= { yaw: 0, pitch: 0 }) });
  }
  if (!onCraft) return null;
  unit.turretAim.held = true;
  const turret = new CraftTurret(unit, { ...onCraft, index: OWN_TURRET, place: new Matrix4(), def: unit.type, held: unit.turretAim }),
    shared = known.find(other => other.index === OWN_TURRET);
  // (a hardpoint that names the same turret is drawn by it too)
  if (model.bone(def.str('Turret_Bone_Name')) === onCraft.turretBone) hardpoint.heldAim = unit.turretAim;
  if (!shared) return turret;
  // each gun keeps its own barrels on the turret they share
  turret.shares = shared;
  return turret;
}

// The turrets of those hardpoints, by hardpoint.
export function craftTurrets(unit, hardpoints) {
  const turrets = new Map();
  if (unit.model) for (const hardpoint of hardpoints) {
    const turret = turretOf(unit, hardpoint, [...turrets.values()]);
    if (turret) turrets.set(hardpoint, turret);
  }
  return turrets;
}

// How a craft's turrets are held, for the machine that runs the battle: a hardpoint, its yaw and its pitch each.
export function heldTurrets(turrets) {
  const rows = [];
  for (const { index, held, shares } of turrets.values()) if (!shares) rows.push(index, +held.yaw.toFixed(4), +held.pitch.toFixed(4));
  return rows;
}

export function holdTurrets(unit, rows) {
  if (!Array.isArray(rows) || rows.length > (unit.hardpoints.length + 1) * 3 || !rows.every(Number.isFinite)) return;
  for (let i = 0; i + 2 < rows.length; i += 3) {
    const yaw = wrapAngle(rows[i + 1]),
      pitch = clamp(rows[i + 2], -Math.PI / 2, Math.PI / 2),
      hardpoint = unit.hardpoints[rows[i]];
    if (rows[i] === OWN_TURRET && unit.turretAim) Object.assign(unit.turretAim, { yaw, pitch, held: true });
    else if (hardpoint) hardpoint.heldAim = Object.assign(hardpoint.heldAim || {}, { yaw, pitch });
  }
}

// What a page that only draws the battle is told of it, in the state of the hardpoint (spacerecord.js, spacemirror.js).
export const HELD_TURRET = 4;
export const heldAimOf = (unit, hardpoint) => hardpoint.heldAim || (hardpoint.onTurret && unit.turretAim?.held ? unit.turretAim : null);

export function takeHeldAim(unit, hardpoint, state, yaw, pitch) {
  const isHeld = !!(state & HELD_TURRET);
  if (hardpoint.onTurret && unit.turretAim) {
    if (isHeld || unit.turretAim.held) Object.assign(unit.turretAim, { yaw: isHeld ? yaw : 0, pitch: isHeld ? pitch : 0, held: isHeld });
  } else hardpoint.heldAim = isHeld ? { yaw, pitch } : null;
}

// Nobody holds the turrets any more: they are drawn by the battle's own rules again.
export function letTurretsGo(unit) {
  for (const hardpoint of unit.hardpoints) hardpoint.heldAim = null;
  if (unit.turretAim) Object.assign(unit.turretAim, { yaw: 0, pitch: 0, held: false });
}

const _own = { x: 0, y: 0, z: 0 };

// Where the craft stood at the battle's step before this one. The picture shows a craft on its way from there, so a
// shot has to come out of the gun as it stood there to be seen leaving it.
export class LastPose {
  constructor(world, unit) {
    this.world = world;
    this.unit = unit;
    this.time = -Infinity;
  }

  keep() {
    const { x, y, z, heading, pitch, roll } = this.unit;
    this.pose = { x, y, z: z || 0, heading, pitch, roll };
    this.time = this.world.time;
  }

  // A place on the craft as it was then, or null when that is too long ago.
  placed({ x, y, z }, elapsed) {
    if (!(this.world.time - this.time <= elapsed * 1.5)) return null;
    const { unit } = this;
    unitIn(unit, x - unit.x, y - unit.y, z - (unit.z || 0), _own);
    return placeOnUnit(this.pose, _own.x, _own.y, _own.z, { x: 0, y: 0, z: 0 });
  }
}
