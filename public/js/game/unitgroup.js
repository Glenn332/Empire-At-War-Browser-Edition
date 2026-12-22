// Several units together in the 3D view of a script's screen (modelview.js), such as the soldiers of a squad: each with
// the parts on its hardpoints, standing where the script puts it and moving as it does while it waits.
import * as THREE from '../../vendor/three/build/three.module.js';
import { db } from '../gamedata.js';
import { AnimState } from '../ala.js';
import { loadModel } from '../model.js';
import { animOf } from './land.js';

const DEGREES = Math.PI / 180;
const TEAM = '#4d99ff';
const LINE = '#4fb3ff';
const ROOM = 8; // around the outermost units
const PICK_HEIGHTS = [0.1, 0.5, 0.9];
const LONGEST_STEP = 0.1;
const sameUnits = units => JSON.stringify(units.map(({ object, x, y, facing }) => [object, x, y, facing]));

const teamColor = color => new THREE.Color(color || TEAM);
async function figure(type, color) {
  const file = type?.str('Space_Model_Name') || type?.str('Land_Model_Name'),
    options = { teamColor: teamColor(color) },
    model = file ? await loadModel(file, options).catch(() => null) : null;
  if (!model?.bone) return null;
  await Promise.all(
    type.list('HardPoints').map(async name => {
      const part = db.hardpoint(name),
        bone = part && model.bone(part.str('Attachment_Bone')),
        added = bone && part.str('Model_To_Attach') ? await loadModel(part.str('Model_To_Attach'), options).catch(() => null) : null;
      if (added?.root) bone.add(added.root);
    })
  );
  const clip = await animOf(type, 'IDLE').catch(() => null);
  return { model, clip };
}
// Stands in for a unit without a model, so it can still be picked.
function peg() {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 12), new THREE.MeshBasicMaterial({ color: 0x55687a }));
  mesh.rotation.x = Math.PI / 2;
  mesh.position.z = 7;
  return mesh;
}

export class UnitGroup {
  constructor() {
    this.root = new THREE.Group();
    this.standing = new THREE.Group();
    this.rings = new THREE.Group();
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ color: 0x0c1824, transparent: true, opacity: 0.85 }));
    this.floor.position.z = -0.5;
    this.floor.visible = false;
    this.root.add(this.floor, this.standing, this.rings);
    this.units = [];
    this.moving = [];
    this.height = 14;
  }

  // Shows these units, the ones before staying until the new ones are ready. Whether they stand differently than before.
  async show(units, color) {
    const key = sameUnits(units) + color;
    this.units = units;
    if (this.key === key) {
      this.mark();
      return false;
    }
    this.key = key;
    const figures = await Promise.all(units.map(unit => figure(db.type(unit.object || ''), color)));
    if (this.key !== key) return false;
    this.standing.clear();
    this.moving = [];
    figures.forEach((found, index) => this.stand(units[index], found, index));
    this.standing.updateMatrixWorld(true);
    const places = JSON.stringify(units.map(unit => [unit.x, unit.y])),
      moved = places !== this.places;
    this.places = places;
    this.measure();
    this.mark();
    return moved;
  }

  stand(unit, found, index) {
    const holder = new THREE.Group();
    holder.position.set(unit.x, unit.y, 0);
    holder.rotation.z = (unit.facing || 0) * DEGREES;
    this.standing.add(holder);
    if (!found) return void holder.add(peg());
    const { model, clip } = found;
    holder.scale.setScalar(db.type(unit.object).num('Scale_Factor', 1));
    holder.add(model.root);
    holder.updateMatrixWorld(true);
    if (!clip) return model.syncFromBones();
    // each starts at another moment, so they do not move as one
    const motion = new AnimState(model, clip, { loop: true, time: ((index * 0.37) % 1) * clip.duration });
    motion.pose();
    this.moving.push(motion);
  }

  measure() {
    const box = new THREE.Box2();
    for (const unit of this.units) box.expandByPoint(new THREE.Vector2(unit.x, unit.y));
    if (box.isEmpty()) box.expandByPoint(new THREE.Vector2());
    const middle = box.getCenter(new THREE.Vector2()),
      size = box.getSize(new THREE.Vector2());
    this.width = size.y;
    this.middle = new THREE.Vector3(middle.x, middle.y, this.height * 0.6);
    this.reach = Math.max(size.x, size.y) / 2 + ROOM + this.height;
    this.floor.visible = this.units.length > 0;
    this.floor.scale.setScalar(this.reach * 1.15);
    this.floor.position.set(middle.x, middle.y, -0.5);
  }

  // A ring under each unit that has a colour, a wide one under a selected unit.
  mark() {
    for (const ring of this.rings.children) {
      ring.geometry.dispose();
      ring.material.dispose();
    }
    this.rings.clear();
    for (const { x, y, color, selected } of this.units) {
      if (!color && !selected) continue;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(selected ? 6.5 : 6, selected ? 8.2 : 6.6, 32),
        new THREE.MeshBasicMaterial({ color: color || LINE, transparent: true, opacity: selected ? 0.95 : 0.35, depthTest: false })
      );
      ring.position.set(x, y, 0.4);
      ring.renderOrder = 5;
      this.rings.add(ring);
    }
  }

  // The value of the unit nearest to a place of the view, from -1 to 1 each way, if one is close to it.
  under(at, camera) {
    const spot = new THREE.Vector3();
    let best,
      least = Infinity;
    for (const unit of this.units) {
      if (unit.value === undefined) continue;
      const near = PICK_HEIGHTS.map(share => {
        spot.set(unit.x, unit.y, this.height * share).project(camera);
        return Math.hypot((spot.x - at.x) * camera.aspect, spot.y - at.y);
      });
      const distance = Math.min(...near);
      if (distance < least) [least, best] = [distance, unit];
    }
    if (!best) return undefined;
    const away = camera.position.distanceTo(spot.set(best.x, best.y, 0)),
      reach = this.height / (2 * away * Math.tan((camera.fov / 2) * DEGREES));
    return least <= Math.max(0.04, reach) ? best.value : undefined;
  }

  // Whether something moved.
  step(seconds) {
    for (const motion of this.moving) motion.step(Math.min(LONGEST_STEP, seconds));
    return this.moving.length > 0;
  }

  dispose() {
    this.key = null;
    this.units = [];
    this.moving = [];
    this.mark();
    this.standing.clear();
  }
}
