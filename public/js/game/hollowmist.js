// Mist in the hollows of the land, the <Mist> of an <Air>: flat wisps over ground that is lower than the land about it, which
// drift to and fro. Drawn as the haze a craft flies through is (groundair.js), but they stay at their places. Each is made to fit
// its hollow: it is thin where it meets the ground or the water, so that it ends softly without a picture of how far things are.
//
//   <Air><Mist Thick="0.35" Color="0.5 0.55 0.6" Around="380" Deep="50" Size="250" Drift="8" /></Air>
import { colorOf, numberIn } from './effectrows.js';
import { AirSheets } from './groundair.js';
import { clamp, easedBetween } from './groundshape.js';
import { lighting } from '../model.js';

const LONGS = [5.4, 4, 3, 2.2, 1.5]; // times as long as high: the first that fits its hollow
const LIFT = 0.87; // its middle is so many times its size over the ground
const SWAY = 1.2; // times its size to and fro, the longest; a shorter one less
const SOFT = 0.1; // it is at most so thick where it meets the ground, beside the deepest hollow's 1
const WHITE = [0.75, 0.8, 0.85]; // in full light, where the file gives no colour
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
    color: colorOf(attrs.Color),
    around: numberIn(attrs.Around, 380, 50, 5000),
    deep: numberIn(attrs.Deep, 50, 5, 5000),
    size: numberIn(attrs.Size, 250, 20, 2000),
    drift: numberIn(attrs.Drift, 8, 0, 200)
  };
}

// How thick a wisp still is where it meets the ground, wherever it sways to: 0 to 1, as the drawing thins it out.
function metBy({ x, y, z, size, long, sway, turn }, heightAt) {
  const across = Math.cos(turn),
    up = Math.sin(turn);
  let most = 0;
  for (const moved of [-sway, 0, sway])
    for (let along = -0.9; along < 1; along += 0.3)
      for (const side of [-0.6, 0, 0.6]) {
        const far = (moved + along * long) * size,
          over = (z - heightAt(x + across * far - up * side * size, y + up * far + across * side * size)) / size;
        if (!side || over < 0) most = Math.max(most, 1 - along * along - side * side - Math.max(over, 0) ** 2);
      }
  return most * most;
}

// The longest that fits, along its own way or across it; where none does the best of them, as thin as it has to be.
function fitted(place, heightAt) {
  let best = null,
    least = Infinity;
  for (const long of LONGS)
    for (const turn of [place.turn, place.turn + Math.PI / 2]) {
      const one = { ...place, long, turn, sway: (SWAY * long) / LONGS[0] },
        met = metBy(one, heightAt);
      if (met * place.share <= SOFT) return one;
      if (met < least) [best, least] = [one, met];
    }
  return { ...best, share: SOFT / least };
}

// Where it lies: { x, y, z, size, long, sway, share (how deep the hollow is, 0 to 1, and less where it fits badly), turn }, the
// same on every page.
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
      if (share <= LEAST) continue;
      const own = size * (0.18 + 0.13 * ((n * 0.27) % 1));
      found.push({ x: atX, y: atY, z: z + own * LIFT, size: own, share, turn: n * 2.4 });
    }
  found.sort((one, other) => other.share - one.share).splice(MOST);
  return found.map(place => fitted(place, heightAt));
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
    const { thick, drift } = this.mist,
      { ambient, sunColor } = lighting,
      color =
        this.mist.color || ['r', 'g', 'b'].map((part, i) => WHITE[i] * Math.min(1, ambient.value[part] + sunColor.value[part] * 0.25));
    for (const { x, y, z, size, long, sway, share, turn } of this.places) {
      // (to and fro over its hollow, never out of it)
      const reach = size * sway,
        moved = reach * Math.sin((time * drift) / reach + turn),
        across = Math.cos(turn),
        up = Math.sin(turn),
        atX = x + across * moved,
        atY = y + up * moved,
        away = Math.hypot(atX - eye.x, atY - eye.y, z - eye.z),
        seen = away > this.far ? 0 : thick * share * easedBetween(size * NEAR[0], size * NEAR[1], away);
      if (seen >= 0.004) this.add([atX, atY, z, size], [...color, seen], [across, up, 0, long]);
    }
    this.show();
  }
}
