// The air over the land, for the pilot on this page (<Air> in <Ground_Look>): soft haze, and at speed thin streaks, that
// hang where they are while the craft flies through them. The wind of the weather is not in it. Only drawn: the battle
// knows nothing of it.
import * as THREE from 'three';
import { airMaterial } from './groundmaterials.js';
import { clamp, easedBetween } from './groundshape.js';

// `count` of them in a box so wide round the eye, which repeats; none nearer than `near` or past `far`
const HAZE = { count: 44, box: 1500, near: 110, far: 700, size: 34, thick: 0.32 },
  STREAKS = { count: 110, box: 460, near: 20, far: 215, size: 0.45, thick: 0.6 };
const ABOVE = 26; // so high over the ground it begins, as dust is below; all of it at three times that
const AIM = [0.93, 0.985]; // it thins out toward the way ahead, where the pilot aims
const FASTEST = 1.6; // times the speed a craft flies at full throttle

// Places in the box, the same every time: three shares of its sides and a number of its own.
function placesOf(count, seed) {
  const places = new Float32Array(count * 4);
  for (let i = 0, value = seed; i < places.length; i++) {
    value = (value * 48271) % 2147483647;
    places[i] = value / 2147483647;
  }
  return places;
}
const around = (place, eye, box) => ((((place * box - eye) % box) + box) % box) - box / 2;

// Soft sheets that face the eye, each drawn out along a way: `most` of them at the most.
export class AirSheets {
  constructor(most, material = airMaterial()) {
    const geometry = (this.geometry = new THREE.InstancedBufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.attributes = ['center', 'tint', 'way'].map(name => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    });
    this.root = new THREE.Mesh(geometry, material);
    this.root.frustumCulled = this.root.matrixAutoUpdate = false;
    this.root.renderOrder = 5;
    this.count = 0;
  }

  // center: place and size; tint: colour and how thick; way: along which it is drawn out, and how many times as long as wide
  add(...rows) {
    const at = this.count++ * 4;
    rows.forEach((row, i) => this.attributes[i].array.set(row, at));
  }

  show() {
    this.root.visible = this.count > 0;
    this.geometry.instanceCount = this.count;
    if (!this.count) return;
    for (const attribute of this.attributes) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * 4);
      attribute.needsUpdate = true;
    }
  }

  dispose() {
    this.geometry.dispose();
    this.root.material.dispose();
  }
}

export class GroundAir extends AirSheets {
  // air: { haze, streaks }, how much of each; color: of the haze, red, green and blue
  constructor(ground, air, color) {
    const kinds = [
      { ...HAZE, thick: HAZE.thick * air.haze, places: placesOf(HAZE.count, 7717) },
      { ...STREAKS, thick: STREAKS.thick * air.streaks, places: placesOf(STREAKS.count, 90281), isStreak: true }
    ].filter(({ thick }) => thick > 0);
    super(kinds.reduce((sum, { count }) => sum + count, 0));
    this.ground = ground;
    this.color = color;
    this.kinds = kinds;
  }

  // craft: the one the pilot on this page flies, or null
  step(craft, isBoosting, eye) {
    this.count = 0;
    if (craft && !craft.dead && !craft.hyper) this.fill(craft, isBoosting ? 1 : 0, eye);
    this.show();
  }

  fill(craft, boost, eye) {
    const pace = clamp((craft.speed || 0) / Math.max(1, craft.maxSpeed || 1), 0, FASTEST),
      flat = Math.cos(craft.pitch || 0),
      way = [Math.cos(craft.heading) * flat, Math.sin(craft.heading) * flat, Math.sin(craft.pitch || 0)];
    for (const kind of this.kinds) {
      const share = kind.isStreak
          ? easedBetween(0.45, 1.1, pace) * (0.4 + 0.6 * boost)
          : 0.55 + 0.45 * clamp(0.25 + 0.6 * pace + 0.5 * boost, 0, 1.4),
        long = kind.isStreak ? 7 + 9 * pace + 12 * boost : 1.2 + 0.6 * pace + 0.5 * boost;
      if (share > 0.01) this.hang(kind, kind.thick * share, long, way, eye);
    }
  }

  hang({ places, box, near, far, size }, thick, long, way, eye) {
    for (let i = 0; i < places.length; i += 4) {
      const x = around(places[i], eye.x, box),
        y = around(places[i + 1], eye.y, box),
        z = around(places[i + 2], eye.z, box),
        own = places[i + 3],
        away = Math.hypot(x, y, z);
      if (away < near || away > far) continue;
      const ahead = (x * way[0] + y * way[1] + z * way[2]) / away,
        high = eye.z + z - this.ground.surfaceAt(eye.x + x, eye.y + y),
        seen =
          thick *
          (0.5 + 0.5 * own) *
          easedBetween(near, near * 1.8, away) *
          (1 - easedBetween(far * 0.6, far, away)) *
          (1 - easedBetween(...AIM, ahead)) *
          easedBetween(ABOVE, ABOVE * 3, high);
      if (seen < 0.004) continue;
      this.add([eye.x + x, eye.y + y, eye.z + z, size * (0.6 + 0.9 * own)], [...this.color, Math.min(1, seen)], [...way, long]);
    }
  }
}
