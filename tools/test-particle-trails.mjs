import assert from 'node:assert/strict';
import { ParticleSim } from '../public/js/particlesim.js';

const zero = [0, 0, 0];
const smoke = {
  pos: { point: zero },
  vel: { point: zero },
  accel: zero,
  gravity: 0,
  lifetime: 1,
  interval: 1 / 150,
  delay: 0,
  staticRot: true,
  tracks: Array.from({ length: 7 }, () => [0]),
  randLife: 0,
  randScale: 0,
  randColor: [0, 0, 0, 0],
  randRot: 0
};

function trail(steps) {
  const simulation = new ParticleSim();
  simulation.defs.set('trail', { emitters: [smoke, { ...smoke, objectSpace: true }] });
  simulation.create(1, 'trail', { x: 100 }, {});
  const system = simulation.systems.get(1);
  system.update(1 / 30);
  for (let frame = 1; frame <= steps; frame++) {
    system.f.x = 100 + (frame * 10) / steps;
    system.update(1 / (30 * steps));
  }
  const [world, attached] = system.emitters;
  assert(attached.parts.every(particle => particle.x === 0), 'attached particles stay in local coordinates');
  return world.parts.slice(-5).map(particle => Math.round(particle.x * 1000) / 1000);
}

assert.deepEqual(trail(1), [102, 104, 106, 108, 110], 'five births are spaced along the flight within one frame');
assert.deepEqual(trail(2), trail(1), 'the trail is the same at 30 and 60 frames per second');
console.log('particle trails: ok');
