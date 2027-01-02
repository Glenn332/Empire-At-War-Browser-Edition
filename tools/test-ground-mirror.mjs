// The water of a battle over land mirrors only what the water in view can show: that part of the mirrored picture is drawn, at the
// very dots it would have in the whole one, and it holds every dot the water's shader can ask for.
import assert from 'node:assert/strict';
import { Box3, PerspectiveCamera, Vector2, Vector3, Vector4 } from 'three';
import { Mirror, mirroredPart } from '../public/js/game/groundwater.js';
import { drawnBy, turnedBy, weatherOnWater } from '../public/js/game/waterweather.js';

// (the same numbers in every run)
let seed = 1;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const LEVEL = 40,
  [WIDE, HIGH] = [1720, 720],
  between = (low, high) => low + Math.random() * (high - low),
  renderer = { getDrawingBufferSize: size => size.set(WIDE, HIGH) };

let smaller = 0,
  asked = 0;
for (let round = 0; round < 400; round++) {
  const camera = new PerspectiveCamera(60, WIDE / HIGH, 0.9, 90000),
    bend = between(0, 1.6),
    // (in every other round rain, snow or dust, as rough as each can be)
    kind = round % 2 ? ['rain', 'snow', 'dust'][round % 3] : null,
    weather = weatherOnWater({ rain: 2, snow: 2, dust: 2 }, kind, 1, 1, new Vector2()),
    reach = bend * (1 + turnedBy(weather) / 3.4),
    drawn = drawnBy(weather),
    // what the shader does with them: waves and ripples of 2 at most, and three layers of rings of drops
    most = 2 * (1 + 0.55 * weather.y) + 0.7 * (2 * (1 + 1.3 * weather.y) + (kind === 'rain' ? 2.3 * 3 * 2.3 * 0.429 : 0));
  camera.up.set(0, 0, 1);
  camera.position.set(between(-3000, 3000), between(-3000, 3000), LEVEL + between(4, 900));
  camera.lookAt(between(-3000, 3000), between(-3000, 3000), LEVEL + between(-200, 600));
  camera.updateMatrixWorld();
  const x = between(-3000, 3000),
    y = between(-3000, 3000),
    box = new Box3(new Vector3(x, y, LEVEL), new Vector3(x + between(50, 2400), y + between(50, 2400), LEVEL)),
    mirror = new Mirror(LEVEL);
  mirror.sizeTo(renderer, 1);
  mirror.place(camera, 0);
  const whole = mirror.eye.projectionMatrix.clone(),
    wholeSky = mirror.plain.clone(),
    [left, low, wide, high] = mirroredPart(mirror.matrix, [box], LEVEL, reach, WIDE, HIGH, drawn);
  assert.ok(left >= 0 && low >= 0 && left + wide <= WIDE && low + high <= HIGH && wide >= 4 && high >= 4);
  mirror.cropTo([box], reach, drawn);
  assert.deepEqual(mirror.target.viewport.toArray(), [left, low, wide, high]);
  smaller += wide * high < WIDE * HIGH * 0.5;
  // every dot of the water in view, with its waves as strong as they can be
  for (let i = 0; i < 60; i++) {
    const at = new Vector3(between(box.min.x, box.max.x), between(box.min.y, box.max.y), LEVEL),
      seen = at.clone().project(camera);
    if (Math.abs(seen.x) > 1 || Math.abs(seen.y) > 1 || Math.abs(seen.z) > 1) continue;
    asked++;
    const dot = new Vector4(at.x, at.y, at.z, 1).applyMatrix4(mirror.matrix);
    for (const side of [-1, 0, 1]) {
      const [u, v] = [dot.x, dot.y].map((value, c) =>
        Math.min(0.998, Math.max(0.002, (value + side * most * bend) / dot.w + c * side * drawn))
      );
      assert.ok(
        u * WIDE >= left && u * WIDE <= left + wide && v * HIGH >= low && v * HIGH <= low + high,
        'what the water asks for is drawn'
      );
    }
  }
  // and what is drawn lies where it did
  for (const [now, before] of [
    [mirror.eye.projectionMatrix, whole],
    [mirror.plain, wholeSky]
  ])
    for (let i = 0; i < 10; i++) {
      const at = new Vector4(between(-200, 200), between(-200, 200), between(-3000, -10), 1),
        [a, b] = [now, before].map(matrix => at.clone().applyMatrix4(matrix));
      assert.ok(Math.abs(left + (a.x / a.w / 2 + 0.5) * wide - (b.x / b.w / 2 + 0.5) * WIDE) < 0.01);
      assert.ok(Math.abs(low + (a.y / a.w / 2 + 0.5) * high - (b.y / b.w / 2 + 0.5) * HIGH) < 0.01);
      assert.ok(Math.abs(a.z / a.w - b.z / b.w) < 1e-6, 'as deep as before');
    }
}
assert.ok(asked > 500, `${asked} dots asked for`);
assert.ok(smaller > 100, `most often it is a small part (${smaller} of 400 under half)`);
console.log('ground mirror ok');
