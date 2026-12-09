// A helper of a Starfighter battle's thread (sfshotjobs.js): it sleeps until a step's shots are there to be looked at.
import { CTL, ShotScene } from './sfshotjobs.js';

self.onmessage = e => {
  const scene = new ShotScene(e.data),
    ctl = e.data.ctl;
  let seen = Atomics.load(ctl, CTL.GEN);
  Atomics.add(ctl, CTL.READY, 1);
  for (;;) {
    Atomics.wait(ctl, CTL.GEN, seen);
    seen = Atomics.load(ctl, CTL.GEN);
    // (odd: the battle is changing what the helpers read)
    if (seen & 1) continue;
    Atomics.add(ctl, CTL.ACTIVE, 1);
    try {
      if (Atomics.load(ctl, CTL.GEN) === seen) scene.work();
    } catch (e) {
      // (the battle stops waiting for this step's answers and tests every shot itself: sfshotjobs.js giveUp)
      console.error('Starfighter shot helper failed', e);
    } finally {
      if (Atomics.sub(ctl, CTL.ACTIVE, 1) === 1) Atomics.notify(ctl, CTL.ACTIVE);
    }
  }
};
