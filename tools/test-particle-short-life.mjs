import assert from 'node:assert/strict';
const { ParticleSim, FRAME } = await import('../public/js/particlesim.js');

// The light a mod's bolt carries: a hundred particles a second that each last a hundredth of a second.
const track = value => new Float32Array(32).fill(value);
const boltLight = {
  name: 'bolt_light',
  leave: true,
  emitters: [
    {
      texture: 'P_PARTICLE_LIGHT.DDS',
      blend: 1,
      lifetime: Math.fround(0.01),
      interval: 0.01,
      perSecond: 100,
      perBurst: 1,
      burst: false,
      nBursts: 1,
      burstDelay: 0.01,
      delay: 0,
      objectSpace: true,
      inherit: false,
      inheritFraction: 0,
      stretch: false,
      stretchFactor: 50,
      randLife: 0,
      randScale: 0,
      randRot: 0,
      randColor: [0, 0, 0, 0],
      accel: [0, 0, 0],
      gravity: 0,
      radialAccel: 0,
      maxSpeed: 0,
      grid: 10,
      nTextures: 100,
      index: 0,
      linkLife: -1,
      linkDeath: -1,
      emitMode: 0,
      freezeTime: 0,
      skipTime: 0,
      staticRot: false,
      pos: { type: 0, point: [0, 0, 0] },
      vel: { type: 0, point: [0, 0, 0] },
      tracks: [track(12), track(0), track(0), track(12), track(180), track(9), track(0)]
    }
  ]
};

for (const framesPerSecond of [240, 144, 60, 30, 15, 10]) {
  const sim = new ParticleSim();
  sim.defs.set(boltLight.name, boltLight);
  sim.create(1, boltLight.name, { x: 0, y: 0, z: 0 }, { slot: -1 });
  const frame = new Float32Array(FRAME);
  for (const field of [0, 6, 9, 10, 11, 13, 21, 22]) frame[field] = 1;
  for (let i = 0; i < framesPerSecond * 2; i++) {
    sim.step(1 / framesPerSecond, frame);
    const lights = sim.systems.get(1).emitters[0].parts.length;
    assert.ok(lights === 1, `a bolt carries one light at ${framesPerSecond} frames a second, not ${lights}`);
  }
}
console.log('ok');
