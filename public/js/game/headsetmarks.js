// The few marks a player in a VR headset gets in place of the HUD, which is flat on the screen: where the guns point,
// the target with the place to aim at for it, and at the table the craft that is next and the edge of the battlefield.
// They stand in the battle itself, so both eyes see them at the right distance.
import * as THREE from 'three';
import { FIGHTER } from './spaceshooter.js';

const COLORS = { aim: 0xffffff, target: 0xff6a50, lead: 0xffc860, pick: 0x7fe0ff, edge: 0x7fb0d0 };
// how large each looks, as a share of its distance
const SIZES = { aim: 0.045, target: 0.06, lead: 0.022, pick: 0.05 };
const IN_FRONT = 60; // drawn after everything of the battle

function picture(draw) {
  const canvas = document.createElement('canvas'),
    size = (canvas.width = canvas.height = 128),
    context = canvas.getContext('2d');
  context.strokeStyle = context.fillStyle = '#fff';
  context.lineWidth = 7;
  draw(context, size / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

const ring = (context, middle) => {
  context.beginPath();
  context.arc(middle, middle, middle - 10, 0, Math.PI * 2);
  context.stroke();
};
const PICTURES = {
  aim(context, middle) {
    context.beginPath();
    context.arc(middle, middle, middle * 0.5, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.arc(middle, middle, 6, 0, Math.PI * 2);
    context.fill();
  },
  target(context, middle) {
    const edge = middle * 2 - 8,
      arm = 30;
    context.beginPath();
    for (const [x, y, inX, inY] of [
      [8, 8, 1, 1],
      [edge, 8, -1, 1],
      [edge, edge, -1, -1],
      [8, edge, 1, -1]
    ]) {
      context.moveTo(x + inX * arm, y);
      context.lineTo(x, y);
      context.lineTo(x, y + inY * arm);
    }
    context.stroke();
  },
  lead: ring,
  pick: ring
};

const _place = new THREE.Vector3(),
  _ahead = new THREE.Vector3();

export class HeadsetMarks {
  constructor(scene, { minX, minY, maxX, maxY }) {
    this.scene = scene;
    this.shape = new THREE.PlaneGeometry(1, 1);
    this.marks = {};
    for (const [name, draw] of Object.entries(PICTURES)) {
      const material = new THREE.MeshBasicMaterial({
          map: picture(draw),
          color: COLORS[name],
          transparent: true,
          depthTest: false,
          depthWrite: false
        }),
        mark = new THREE.Mesh(this.shape, material);
      mark.renderOrder = IN_FRONT;
      mark.frustumCulled = false;
      this.marks[name] = mark;
    }
    const corners = [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY]
    ].map(([x, y]) => new THREE.Vector3(x, y, 0));
    this.edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(corners),
      new THREE.LineBasicMaterial({ color: COLORS.edge, transparent: true, opacity: 0.45, depthWrite: false })
    );
    this.edge.frustumCulled = false;
    this.hide();
    scene.add(this.edge, ...Object.values(this.marks));
  }

  hide() {
    this.edge.visible = false;
    for (const mark of Object.values(this.marks)) mark.visible = false;
  }

  show(name, place, head, least = 0) {
    const mark = this.marks[name];
    mark.visible = true;
    mark.position.copy(place);
    mark.quaternion.copy(head.quaternion);
    mark.scale.setScalar(Math.max(least, head.position.distanceTo(place) * SIZES[name]));
  }

  // head: the middle of the player's head in the battle.
  forPilot(shooter, head) {
    this.hide();
    const { me, target, armedGuns, tTrack, tVel } = shooter,
      gun = armedGuns[0];
    _ahead.set(1, 0, 0).applyQuaternion(shooter.qShow);
    this.show('aim', _place.copy(me).addScaledVector(_ahead, gun ? shooter.aimDistance(gun) : 800), head);
    if (!target || target.dead) return;
    this.show('target', _place.set(target.x, target.y, target.z || 0), head, FIGHTER.sizeOf(target) * 1.6);
    if (gun && target.player.team !== me.player.team)
      this.show('lead', FIGHTER.intercept(me.x, me.y, me.z, target, gun.speed, _place, target === tTrack.u ? tVel : null), head);
  }

  // pick: the craft or ship the player would fly next.
  forTable(pick, head) {
    this.hide();
    this.edge.visible = true;
    const unit = pick?.isSquad ? pick.fighters[0] : pick;
    if (unit && !unit.dead && Number.isFinite(unit.x))
      this.show('pick', _place.set(unit.x, unit.y, unit.z || 0), head, FIGHTER.sizeOf(unit) * 2.4);
  }

  dispose() {
    this.scene.remove(this.edge, ...Object.values(this.marks));
    this.shape.dispose();
    this.edge.geometry.dispose();
    this.edge.material.dispose();
    for (const { material } of Object.values(this.marks)) {
      material.map.dispose();
      material.dispose();
    }
  }
}
