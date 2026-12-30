// Craft that go to pieces as they are destroyed, from <Broken_Craft> of <Battle_Effects> (battleeffects.js): their own hull
// breaks and flies on the way the craft had, burning. Drawn by each page for itself; the battle knows nothing of it.
import * as THREE from 'three';
import { getModelData, buildModel } from '../model.js';
import { fallOn } from './groundfalls.js';
import { breakModel } from './hullbreak.js';
import { laySoot } from './hullsoot.js';

const MOST = { craft: 9, kinds: 48, reach: 3000 }; // broken at once, hulls kept, and how far off they are drawn
const APART = { least: 0.7, more: 1.1 }; // how fast pieces leave the middle, in sizes of the craft a second
const TURN = 3.2; // radians a second at most
const SLOWER = 0.12; // the share of its speed a piece loses each second
const GONE = 0.12; // the last share of its time, in which it shrinks away
const FIRE_SIZE = 5; // the size of a piece that fire files are made for
const SLIVER = 0.14; // the least piece, for the largest
const aside = () => Math.random() - 0.5;

// (copies share the shapes and the paint)
function copyOf(piece) {
  const copy = piece.clone(true),
    from = [];
  piece.traverse(part => from.push(part));
  let next = 0;
  copy.traverse(part => (part.onBeforeRender = from[next++].onBeforeRender));
  return copy;
}

// The wings off the body, which begin about a third of the way out, and the body in as many as are left. (A model has x across
// it and y along it.) Slivers are not seen.
function byWings(holder, count, at) {
  const pieces = breakModel(holder, 3, at, Math.random, { axis: 0, at: [0.35, 0.65] });
  if (!pieces || count < 4) return pieces;
  const body = pieces.reduce((one, other) => (Math.abs(other.group.position.x) < Math.abs(one.group.position.x) ? other : one)),
    parts = Math.min(3, count - 2),
    cuts = Array.from({ length: parts - 1 }, (_, i) => (i + 0.9) / parts),
    all = [...pieces.filter(piece => piece !== body), ...(breakModel(body.group, parts, at, Math.random, { axis: 1, at: cuts }) || [body])],
    most = Math.max(...all.map(piece => piece.r));
  return all.filter(piece => piece.r > SLIVER * most);
}

export class BrokenCraft {
  constructor(renderer, look) {
    Object.assign(this, { renderer, look });
    this.hulls = new Map(); // the pieces of each kind of craft, broken once
    this.flying = [];
  }

  piecesOf(unit, isBurnt) {
    const { type, player } = unit,
      key = `${type.name} ${player?.id}`;
    if (this.hulls.has(key)) return this.hulls.get(key);
    const file = type.str('Space_Model_Name'),
      data = file && getModelData(file),
      at = new THREE.Group();
    if (!data || this.hulls.size >= MOST.kinds) return [];
    const holder = new THREE.Group().add(buildModel(data, { teamColor: player?.id >= 0 ? player.color : null }).root);
    at.add(holder);
    const pieces = (this.look.wings ? byWings(holder, this.look.pieces, at) : breakModel(holder, this.look.pieces, at)) || [];
    for (const { group, r } of pieces) {
      group.removeFromParent();
      if (isBurnt) laySoot(group, r);
    }
    this.hulls.set(key, pieces);
    return pieces;
  }

  // Breaks a craft that flew `way` ({ x, y, z } a second) where its model `at` is. blast: how the pieces burn (craftblasts.js).
  // False when it is not to be seen, or cannot be broken.
  begin(unit, way, at = unit.obj, blast = null) {
    const { renderer, look } = this,
      eye = renderer.camera.position;
    if (!at?.visible || this.flying.length >= MOST.craft * look.pieces || at.position.distanceTo(eye) > MOST.reach) return false;
    const pieces = this.piecesOf(unit, !!blast);
    if (!pieces.length) return false;
    const size = unit.visualRadius || 10,
      { position, quaternion } = at;
    for (const { group, r } of pieces) {
      const piece = copyOf(group),
        out = group.position.clone().multiplyScalar(unit.scale).applyQuaternion(quaternion);
      piece.position.copy(out).add(position);
      piece.quaternion.premultiply(quaternion);
      piece.scale.multiplyScalar(unit.scale);
      if (out.lengthSq() > 1e-6) out.normalize();
      const speed = size * (APART.least + APART.more * Math.random());
      renderer.scene.add(piece);
      this.flying.push({
        piece,
        size: r * unit.scale,
        scale: piece.scale.clone(),
        age: 0,
        isDown: false,
        fire: null,
        look: look.fire ? null : blast,
        craft: size,
        way: {
          x: way.x + (out.x + aside() * 0.5) * speed,
          y: way.y + (out.y + aside() * 0.5) * speed,
          z: way.z + (out.z + aside() * 0.5) * speed
        },
        turn: new THREE.Vector3(aside(), aside(), aside()).normalize(),
        pace: TURN * (0.3 + 0.7 * Math.random()),
        life: look.seconds * (0.7 + 0.3 * Math.random())
      });
    }
    return true;
  }

  step(seconds, ground = null) {
    const slower = Math.exp(-SLOWER * seconds),
      turned = new THREE.Quaternion();
    this.flying = this.flying.filter(part => {
      const { piece, way } = part;
      part.age += seconds;
      if (part.age >= part.life) {
        this.end(part);
        return false;
      }
      if (ground && !part.isDown) part.isDown = fallOn(ground, piece.position, way, seconds);
      else if (!ground) {
        piece.position.x += way.x * seconds;
        piece.position.y += way.y * seconds;
        piece.position.z += way.z * seconds;
        for (const axis of ['x', 'y', 'z']) way[axis] *= slower;
      }
      if (!part.isDown) piece.quaternion.premultiply(turned.setFromAxisAngle(part.turn, part.pace * seconds));
      piece.scale.copy(part.scale).multiplyScalar(Math.min(1, (1 - part.age / part.life) / GONE));
      this.burn(part);
      return true;
    });
  }

  burn(part) {
    const { fire } = this.look,
      particles = this.renderer.fxParticles;
    if (!fire || part.fire || part.age > part.life / 2 || particles.state(fire) !== 'ready') return;
    const { position } = part.piece;
    part.fire = particles.spawn(
      fire,
      frame => Object.assign(frame, { x: position.x, y: position.y, z: position.z, rot: 0, scale: 1, vx: part.way.x, vy: part.way.y }),
      { scale: part.size / FIRE_SIZE }
    );
  }

  end({ piece, fire }) {
    fire?.release();
    this.renderer.scene.remove(piece);
  }

  dispose() {
    for (const part of this.flying) this.end(part);
    this.flying = [];
    for (const pieces of this.hulls.values()) for (const { group } of pieces) group.traverse(part => part.geometry?.dispose());
    this.hulls.clear();
  }
}
