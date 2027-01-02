// The few marks a player in a VR headset gets in place of the HUD, which is flat on the screen: where the guns point,
// the target with the place to aim at for it, and at the table the craft that is next and the edge of the battlefield.
// They stand in the battle itself, so both eyes see them at the right distance.
import * as THREE from 'three';
import { FIGHTER } from './spaceshooter.js';
import { heightAt } from './terrain.js';

const COLORS = {
  aim: 0xffffff,
  target: 0xff6a50,
  lead: 0xffc860,
  pick: 0x7fe0ff,
  own: 0x6be675,
  foe: 0xff6a50,
  other: 0xb9c4cf,
  hardpoint: 0xffc860,
  edge: 0x7fb0d0
};
// how large each looks, as a share of its distance
const SIZES = { aim: 0.045, target: 0.06, lead: 0.022, pick: 0.05, own: 0.035, foe: 0.035, other: 0.035, hardpoint: 0.02 };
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
  pick: ring,
  own: ring,
  foe: ring,
  other: ring,
  hardpoint: ring
};
const CIRCLE_CORNERS = 64;
const ORDER_SHOWN = 700; // milliseconds

const _place = new THREE.Vector3(),
  _ahead = new THREE.Vector3(),
  _part = {};

export class HeadsetMarks {
  // floor: how high the table is in the battle.
  constructor(scene, { minX, minY, maxX, maxY }, floor = 0) {
    this.scene = scene;
    this.spots = []; // where a soldier can start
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
    ].map(([x, y]) => new THREE.Vector3(x, y, floor));
    this.edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(corners),
      new THREE.LineBasicMaterial({ color: COLORS.edge, transparent: true, opacity: 0.45, depthWrite: false })
    );
    this.edge.frustumCulled = false;
    const round = Array.from({ length: CIRCLE_CORNERS }, (_, corner) => {
      const angle = (corner / CIRCLE_CORNERS) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
    });
    this.roundShape = new THREE.BufferGeometry().setFromPoints(round);
    // on the table: what a hand draws round units to select them, and where the last order went
    this.circle = this.makeCircle(COLORS.own);
    this.order = this.makeCircle(COLORS.own);
    this.orderedAt = -Infinity;
    this.hide();
    scene.add(this.edge, this.circle, this.order, ...Object.values(this.marks));
  }

  makeCircle(color) {
    const circle = new THREE.LineLoop(
      this.roundShape,
      new THREE.LineBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false })
    );
    circle.frustumCulled = false;
    circle.renderOrder = IN_FRONT;
    return circle;
  }

  drawCircle({ x, y }, radius) {
    this.circle.visible = radius > 0;
    this.circle.position.set(x, y, 0);
    this.circle.scale.setScalar(radius);
  }

  // { x, y, z, color }: where an order just went.
  ordered({ x, y, z = 0, color }, size) {
    this.orderedAt = performance.now();
    this.orderSize = size;
    this.order.position.set(x, y, z);
    this.order.material.color.set(color);
  }

  fadeOrder() {
    const left = 1 - (performance.now() - this.orderedAt) / ORDER_SHOWN;
    this.order.visible = left > 0;
    if (left <= 0) return;
    this.order.material.opacity = left;
    this.order.scale.setScalar(this.orderSize * (0.4 + left * 0.6));
  }

  hide() {
    this.edge.visible = this.circle.visible = this.order.visible = false;
    for (const mark of Object.values(this.marks)) mark.visible = false;
    for (const spot of this.spots) spot.visible = false;
  }

  show(name, place, head, least = 0) {
    this.put(this.marks[name], name, place, head, least);
  }

  put(mark, name, place, head, least = 0) {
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

  // The target of a captain, and the part of it the guns are on.
  forCaptain({ target, sub }, head) {
    this.hide();
    if (!target || target.dead) return;
    this.show('target', _place.set(target.x, target.y, target.z || 0), head, FIGHTER.sizeOf(target) * 1.6);
    const part = target.hardpoints?.[sub];
    if (!part?.alive) return;
    part.worldPos(_part);
    this.show('lead', _place.set(_part.x, _part.y, _part.z), head);
  }

  // pick: the craft or ship the player would fly next.
  forTable(pick, head) {
    this.hide();
    this.edge.visible = true;
    this.fadeOrder();
    const unit = pick?.isSquad ? pick.fighters[0] : pick;
    if (unit && !unit.dead && Number.isFinite(unit.x))
      this.show('pick', _place.set(unit.x, unit.y, unit.z || 0), head, FIGHTER.sizeOf(unit) * 2.4);
  }

  // What a soldier or vehicle aims at, red with an enemy there.
  forSoldier({ aim, aimHit, world, body }, head) {
    this.hide();
    if (!aim || !body) return;
    this.show('aim', _place.copy(aim), head);
    this.marks.aim.material.color.set(aimHit && !aimHit.dead && world.enemy(body, aimHit) ? COLORS.foe : COLORS.aim);
  }

  placeOf({ x, y }) {
    return _place.set(x, y, heightAt(this.terrain, x, y));
  }

  // The places a soldier can start at, with the chosen one marked.
  forGround(shooter, head) {
    this.hide();
    this.terrain = shooter.world.terrain;
    this.edge.visible = true;
    if (shooter.panel.style.display === 'none') return;
    shooter.spawnSpots().forEach((spot, index) => {
      if (!this.spots[index]) {
        const mark = (this.spots[index] = new THREE.Mesh(this.shape, this.marks.own.material));
        mark.renderOrder = IN_FRONT;
        mark.frustumCulled = false;
        this.scene.add(mark);
      }
      const name = spot === shooter.from ? 'pick' : 'own';
      this.spots[index].material = this.marks[name].material;
      this.put(this.spots[index], name, this.placeOf(spot), head);
    });
  }

  dispose() {
    this.scene.remove(...this.spots, this.edge, this.circle, this.order, ...Object.values(this.marks));
    this.shape.dispose();
    this.roundShape.dispose();
    this.circle.material.dispose();
    this.order.material.dispose();
    this.edge.geometry.dispose();
    this.edge.material.dispose();
    for (const { material } of Object.values(this.marks)) {
      material.map.dispose();
      material.dispose();
    }
  }
}
