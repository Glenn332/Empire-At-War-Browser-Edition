// Mist in the hollows of the land, the <Mist> of an <Air>: flat wisps over ground that is lower than the land about it, which
// drift to and fro. Drawn as the haze a craft flies through is (groundair.js), but they stay at their places.
//
//   <Air><Mist Thick="0.35" Color="0.5 0.55 0.6" Around="380" Deep="50" Size="250" Drift="8" /></Air>
import { colorOf, numberIn } from './effectrows.js';
import { AirSheets } from './groundair.js';
import { clamp, easedBetween } from './groundshape.js';

const LONG = 3.8; // times as long as high
const MOST = 900; // wisps, the deepest hollows first
const LEAST = 0.1; // how deep a hollow is at least, beside one that is filled
const ROUND = 8; // places about it that are looked at
const LEVEL = 12; // units: ground so little above the land about it still has some
const NEAR = [0.7, 2.4]; // it fades out as the eye comes nearer than so many times its size

export function readMist(node) {
  if (!node) return null;
  const { attrs } = node;
  return {
    thick: numberIn(attrs.Thick, 0.35, 0, 1),
    color: colorOf(attrs.Color) || [0.75, 0.8, 0.85],
    around: numberIn(attrs.Around, 380, 50, 5000),
    deep: numberIn(attrs.Deep, 50, 5, 5000),
    size: numberIn(attrs.Size, 250, 20, 2000),
    drift: numberIn(attrs.Drift, 8, 0, 200)
  };
}

// Where it lies: { x, y, z, size, share (how deep the hollow is, 0 to 1), turn }, the same on every page.
export function hollowsOf(ground, { around, deep, size }) {
  const found = [],
    step = Math.max(around * 1.13, (2 * Math.max(ground.halfX, ground.halfY)) / 160),
    heightAt = (x, y) => ground.surfaceAt(x, y);
  for (let y = -ground.halfY, n = 0; y < ground.halfY; y += step)
    for (let x = -ground.halfX; x < ground.halfX; x += step, n++) {
      const atX = x + step * ((n * 0.618) % 1),
        atY = y + step * ((n * 0.382) % 1),
        z = heightAt(atX, atY);
      let about = 0;
      for (let k = 0; k < ROUND; k++) {
        const way = (k * 2 * Math.PI) / ROUND;
        about += heightAt(atX + around * Math.cos(way), atY + around * Math.sin(way)) / ROUND;
      }
      const share = clamp((about - z + LEVEL) / deep, 0, 1);
      if (share > LEAST)
        found.push({ x: atX, y: atY, z: z + size * 0.1, size: size * (0.26 + 0.18 * ((n * 0.27) % 1)), share, turn: n * 2.4 });
    }
  return found.sort((one, other) => other.share - one.share).slice(0, MOST);
}

export class HollowMist extends AirSheets {
  constructor(ground, mist, far) {
    const places = hollowsOf(ground, mist);
    super(places.length);
    this.mist = mist;
    this.places = places;
    this.far = far; // where the haze has taken all
  }

  step(time, eye) {
    this.count = 0;
    const { thick, color, drift } = this.mist;
    for (const { x, y, z, size, share, turn } of this.places) {
      // (to and fro over its hollow, never out of it)
      const reach = size * 1.2,
        sway = reach * Math.sin((time * drift) / reach + turn),
        across = Math.cos(turn),
        up = Math.sin(turn),
        atX = x + across * sway,
        atY = y + up * sway,
        away = Math.hypot(atX - eye.x, atY - eye.y, z - eye.z),
        seen = away > this.far ? 0 : thick * share * easedBetween(size * NEAR[0], size * NEAR[1], away);
      if (seen >= 0.004) this.add([atX, atY, z, size], [...color, seen], [across, up, 0, LONG]);
    }
    this.show();
  }
}
