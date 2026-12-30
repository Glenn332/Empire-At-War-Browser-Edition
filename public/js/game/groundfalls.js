// Craft shot down in a battle over land with Falling_Craft (groundfiles.js). Those that spin away as they die
// (Spin_Away_On_Death) keep their way here and fall, burning, until they meet the ground or something on it. render.js
// moves the wreck with step() of what begin() gives, and blows it up where it came down; groundview.js draws the fire and
// the smoke behind it.
import * as THREE from 'three';
import { clamp } from './groundshape.js';

export const FALL = { pull: 62, drag: 0.16, seconds: 9 }; // the longest it falls: past the edge of the land there may be no ground
const STEP = 0.04;
const TURNS = { least: 1.6, more: 2.2 }; // how fast it rolls over (radians a second)
const FOLLOWS = 2.2; // how quickly its nose goes with its way
const SMOKE = { every: 0.045, life: 2.6, thick: 0.95, color: [0.13, 0.125, 0.12], from: 3000 };
const SIZE = { share: 0.5, least: 9, most: 22 };
const FLAMES = { count: 7, seconds: 0.11 }; // they stream back as far as it came in that time

const aside = () => Math.random() - 0.5;

// Moves a falling thing at `place` on by so many seconds, and changes its speed `way` ({ x, y, z }). True once it lies on
// the ground, or on what it struck.
export function fallOn(ground, place, way, seconds) {
  const steps = Math.max(1, Math.ceil(seconds / STEP)),
    part = seconds / steps,
    slower = Math.exp(-FALL.drag * part);
  for (let i = 0; i < steps; i++) {
    way.x *= slower;
    way.y *= slower;
    way.z = way.z * slower - FALL.pull * part;
    const { x, y, z } = place,
      met = ground.hit(x, y, z, x + way.x * part, y + way.y * part, z + way.z * part),
      share = met >= 0 ? met : 1;
    place.x = x + way.x * part * share;
    place.y = y + way.y * part * share;
    place.z = z + way.z * part * share;
    if (met >= 0) return true;
    const height = ground.surfaceAt(place.x, place.y);
    if (place.z <= height) {
      place.z = height;
      return true;
    }
  }
  return false;
}

const AHEAD = new THREE.Vector3(0, 1, 0),
  SIDE = new THREE.Vector3(1, 0, 0),
  UP = new THREE.Vector3(0, 0, 1),
  turn = new THREE.Quaternion();

export class GroundFalls {
  constructor(ground, { sprites, dust }) {
    Object.assign(this, { ground, sprites, dust });
    this.falling = new Set();
    this.time = 0;
  }

  // A wreck begins to fall. holder: its model; pose: { heading, pitch, roll }, which is changed; way: its speed; size: of its blast
  begin(holder, pose, way, size) {
    const wreck = {
        place: holder.position,
        way,
        size: clamp(size * SIZE.share, SIZE.least, SIZE.most),
        wait: 0,
        beat: Math.random() * 100
      },
      rolls = (pose.roll < 0 || (!pose.roll && Math.random() < 0.5) ? -1 : 1) * (TURNS.least + TURNS.more * Math.random());
    this.falling.add(wreck);
    return {
      seconds: FALL.seconds,
      // false once it is down
      step: seconds => {
        if (fallOn(this.ground, holder.position, way, seconds)) {
          this.falling.delete(wreck);
          return false;
        }
        const along = Math.hypot(way.x, way.y),
          share = 1 - Math.exp(-seconds * FOLLOWS),
          off = along > 1 ? Math.atan2(way.y, way.x) - pose.heading : 0;
        pose.heading += Math.atan2(Math.sin(off), Math.cos(off)) * share;
        pose.pitch += (Math.atan2(way.z, along) - pose.pitch) * share;
        pose.roll += rolls * seconds;
        holder.quaternion
          .setFromAxisAngle(UP, pose.heading + Math.PI / 2)
          .multiply(turn.setFromAxisAngle(SIDE, -pose.pitch))
          .multiply(turn.setFromAxisAngle(AHEAD, pose.roll));
        return true;
      },
      end: () => this.falling.delete(wreck)
    };
  }

  step(seconds, eye) {
    this.time += seconds;
    for (const wreck of this.falling) {
      const { place, size } = wreck;
      if (Math.hypot(place.x - eye.x, place.y - eye.y, place.z - eye.z) > SMOKE.from) continue;
      this.burn(wreck);
      wreck.wait -= seconds;
      if (seconds <= 0 || wreck.wait > 0) continue;
      wreck.wait = SMOKE.every * (0.7 + 0.6 * Math.random());
      this.dust.smoke(place.x + aside() * size * 0.5, place.y + aside() * size * 0.5, place.z + aside() * size * 0.5, SMOKE.color, {
        alongX: aside() * 8,
        alongY: aside() * 8,
        rise: 3 + 4 * Math.random(),
        size: size * (0.45 + 0.4 * Math.random()),
        grow: size * (1 + 1.2 * Math.random()),
        thick: SMOKE.thick * (0.6 + 0.4 * Math.random()),
        life: SMOKE.life * (0.55 + 0.45 * Math.random())
      });
    }
  }

  burn({ place: { x, y, z }, way, size, beat }) {
    for (let i = 0; i < FLAMES.count; i++) {
      const life = (this.time * 2.3 + i / FLAMES.count + beat) % 1,
        back = life * FLAMES.seconds,
        flicker = 0.75 + 0.25 * Math.sin(this.time * 27 + i * 9 + beat * 40);
      this.sprites.add(
        x - way.x * back + Math.sin(i * 2.4 + this.time * 5) * size * 0.2,
        y - way.y * back + Math.cos(i * 1.7 + this.time * 4) * size * 0.2,
        z - way.z * back + size * 0.3,
        size * (1.1 - 0.6 * life),
        1,
        0.5 - 0.25 * life,
        0.12,
        0.85 * (1 - life) * flicker
      );
    }
  }
}
