// The picture of the thin clouds far above (groundclouds.js), made from numbers alone. It repeats without a seam.
import { RoundNoise } from './cloudnoise.js';
import { clamp, easedBetween } from './groundshape.js';

const EVERY_WAY = Math.PI * 2;

// Red has long streaks that curl at their ends, green small ripples in rows, blue a torn veil, and alpha in which parts of
// the sky there is any.
export function highPicture({ side = 1024 } = {}) {
  const noise = new RoundNoise(1291),
    data = new Uint8Array(side * side * 4);
  for (let row = 0, at = 0; row < side; row++)
    for (let column = 0; column < side; column++, at += 4) {
      const x = column / side,
        y = row / side,
        bendX = noise.layers(x, y, 3, 3),
        bendY = noise.layers(x + 0.3, y + 0.6, 3, 3),
        [alongX, alongY] = [x + 0.04 * bendY, y + 0.05 * bendX + 0.006 * noise.layers(x, y, 11, 2)],
        tuft = noise.layers(x + 0.12 * bendY + 0.03 * noise.layers(x, y, 22, 3), y + 0.12 * bendX, 4, 5, 0.6),
        hair =
          0.6 * noise.at(alongX, alongY, 6, 56) +
          0.45 * noise.at(alongX + 0.4, alongY, 11, 130) +
          0.3 * noise.at(alongX, alongY + 0.3, 20, 290),
        rows =
          0.5 +
          0.5 *
            Math.sin(
              EVERY_WAY * (46 * y + 9 * x + 2 * bendX + 1.4 * bendY + 0.9 * noise.layers(x, y, 14, 2) + 0.9 * noise.layers(x, y, 31, 2))
            ),
        dots = 0.5 + 0.9 * noise.layers(x + 0.02 * bendX, y, 64, 3),
        veil = 0.5 + 0.9 * noise.layers(x + 0.1 * bendX, y + 0.1 * bendY, 5, 6, 0.58);
      data[at] = 255 * easedBetween(0.05, 1.35, hair + 2.6 * tuft);
      data[at + 1] = 255 * easedBetween(0.5, 1.15, 0.4 * rows + 0.85 * dots + 0.5 * noise.layers(x, y + 0.5, 13, 3));
      data[at + 2] = 255 * clamp(veil, 0, 1);
      data[at + 3] = 255 * clamp(0.5 + 1.1 * noise.layers(x + 0.7, y + 0.1, 3, 4), 0, 1);
    }
  return data;
}
