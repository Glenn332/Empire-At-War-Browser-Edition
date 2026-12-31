// Where heavy shots struck the hull of a ship, from <Hull_Marks> of <Battle_Effects> (battleeffects.js): a scorch that lies on
// the hull and goes with it, hot at first. Drawn by each page for itself (flighteffects.js), as cards (effectcards.js).
import * as THREE from 'three';
import { getModelData } from '../model.js';
import { drawnSolidOf, facingOf, nearestOn } from './collmesh.js';
import { rowFor } from './effectrows.js';
import { PICTURE } from './effectcards.js';

const MOST = 90; // marks at once
const REACH = 30; // units a hit may be off the hull that is drawn
const HOT = 5; // seconds its middle glows, and its rim
const RIM = 14;
const FADES = 10; // the last seconds of a mark
const SMALLEST = 4; // dots across below which it is not drawn
const DOT = 0.00075; // about the size of a dot, for each unit of the way to it
const SOOT = [0.03, 0.028, 0.03];
const EVERY = 0.5; // seconds between two kinds of ship whose hull is made ready

const _place = new THREE.Vector3(),
  _facing = new THREE.Vector3(),
  _inverse = new THREE.Matrix4();
const modelNamed = unit => getModelData(unit.type.str('Space_Model_Name'));
const between = (one, other, share) => one.map((value, i) => value + (other[i] - value) * share);

export class HullMarks {
  constructor(rows, modelOf = modelNamed) {
    this.rows = rows;
    this.modelOf = modelOf;
    this.marks = [];
    this.kinds = new Map(); // by the name of a shot: its row
    this.waiting = new Set(); // models whose hull is not ready
    this.known = new WeakSet();
    this.wait = 0;
  }

  // Gets the hull of a ship ready before it is struck, as that takes a moment.
  prepare(unit) {
    const model = !unit.isFighter && this.modelOf(unit);
    if (!model || this.known.has(model)) return;
    this.known.add(model);
    this.waiting.add(model);
  }

  rowOf(shotName) {
    if (!this.kinds.has(shotName)) this.kinds.set(shotName, rowFor(this.rows, shotName.toUpperCase()) || null);
    return this.kinds.get(shotName);
  }

  // A shot struck a hull at a place in the world.
  struck(units, x, y, z, shotName) {
    const row = shotName && this.rowOf(shotName);
    if (!row) return;
    let nearest = null;
    for (const unit of units) {
      if (unit.isFighter || unit.isSquad || unit.dead || !unit.obj) continue;
      const reach = Math.max(unit.hitRadius || 0, unit.hitA || 0, unit.hitB || 0) + REACH;
      if (Math.abs(unit.x - x) > reach || Math.abs(unit.y - y) > reach) continue;
      const found = placeOn(unit, drawnSolidOf(this.modelOf(unit)), x, y, z);
      if (found && (!nearest || found.away < nearest.away)) nearest = found;
    }
    if (!nearest) return;
    if (this.marks.length >= MOST) this.marks.shift();
    this.marks.push({ ...nearest, row, age: 0, turn: Math.random() * Math.PI * 2 });
  }

  step(seconds, eye, cards) {
    this.wait -= seconds;
    if (this.wait <= 0 && this.waiting.size) {
      const [model] = this.waiting;
      this.waiting.delete(model);
      drawnSolidOf(model);
      this.wait = EVERY;
    }
    this.marks = this.marks.filter(mark => {
      mark.age += seconds;
      if (mark.age >= mark.row.seconds || mark.unit.dead) return false;
      if (mark.unit.obj?.visible && !mark.unit.hyper) this.draw(mark, eye, cards);
      return true;
    });
  }

  draw({ unit, place, facing, row, age, turn }, eye, { smoke, fire }) {
    const { size, color, seconds } = row,
      { matrix } = unit.obj;
    _place.copy(place).applyMatrix4(matrix);
    if (size < Math.max(1, _place.distanceTo(eye)) * DOT * SMALLEST) return;
    const on = _facing.copy(facing).transformDirection(matrix),
      off = Math.max(0.6, size * 0.04),
      put = (batch, out, wide, tint, thick, picture, hides) =>
        batch.add(_place.x + on.x * out, _place.y + on.y * out, _place.z + on.z * out, wide, tint, thick, picture, { turn, hides, on });
    put(smoke, off, size / 2, SOOT, 0.92 * Math.min(1, (seconds - age) / Math.min(FADES, seconds / 2)), PICTURE.scorch, 1);
    // (its torn rim glows on after the middle, so that it shows on a dark hull as well)
    const rim = Math.max(0, 1 - age / RIM) ** 1.6,
      middle = Math.max(0, 1 - age / HOT) ** 2;
    put(fire, off * 1.3, size * 0.4, between([1, 0.2, 0.05], [1, 0.55, 0.2], rim), 0.85 * rim, PICTURE.ring, 0);
    put(fire, off * 1.5, size * 0.19, between([0.6, 0.1, 0.03], color, middle), 0.9 * middle, PICTURE.fire, 0);
  }
}

// The nearest place on the hull of a ship, in its model's own space, and the way the hull faces there.
function placeOn(unit, hull, x, y, z) {
  const scale = unit.scale || 1;
  if (!hull) return null;
  _place.set(x, y, z).applyMatrix4(_inverse.copy(unit.obj.matrix).invert());
  const near = nearestOn(hull, _place.x, _place.y, _place.z, REACH / scale);
  if (!near) return null;
  // (the way its corners go round says which side is outside, as only that side is drawn)
  return {
    unit,
    place: new THREE.Vector3(near.x, near.y, near.z),
    facing: facingOf(hull, near.triangle, 0, 0, 0, new THREE.Vector3()),
    away: near.away * scale
  };
}
