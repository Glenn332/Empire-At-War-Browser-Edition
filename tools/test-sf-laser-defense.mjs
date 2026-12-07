// A ship's laser defense in the Starfighter modes (public/js/game/abilities.js). Needs no game files: it shoots down
// enemy torpedoes as it does in the RTS, but not those of a Deep Strike bomber strike. On a joined pilot's page it
// leaves homing shots to the host.
import assert from 'node:assert/strict';
import { tickAbilities } from '../public/js/game/abilities.js';

const own = { id: 0 },
  enemy = { id: 1 };

// Whether a ship with a laser defense, always on or switched on, shoots `shot` down.
function shotDown(shot, always) {
  const def = { kind: 'LASER_DEFENSE', spec: null, mods: new Map(), passive: always, duration: 0 },
    st = { def, active: true, timer: 0, cooldown: 0, data: null, acc: 0, auto: false, pend: false };
  const u = { x: 0, y: 0, z: 0, player: { team: own }, statuses: [], abilities: always ? [] : [st], passives: always ? [st] : [], mods: {} };
  const p = { x: 100, y: 0, z: 0, flown: 500, missile: true, dead: false, owner: { team: enemy }, from: { isFighter: true }, ...shot };
  const world = { time: 10, projectiles: [p], units: [u], fx: { hit() {} }, audio: { play() {} }, beams: [], beam() {}, viewerSees: () => false, viewFogged: () => true };
  tickAbilities(world, u, 1);
  return p.dead;
}

for (const always of [true, false]) {
  const what = always ? 'always on' : 'switched on';
  assert.equal(shotDown({}, always), true, `${what}: an ordinary torpedo is shot down`);
  assert.equal(shotDown({ from: { isFighter: true, sfEventBomber: true } }, always), true, `${what}: so is another mode's strike's`);
  assert.equal(shotDown({ owner: { team: own } }, always), false, `${what}: its own side's is not`);
  assert.equal(shotDown({ x: 900 }, always), false, `${what}: nor one out of reach`);
  // (a bomber that has done its part keeps its load, at nothing, and its last torpedoes are still in flight)
  for (const sfLoad of [0.25, 0])
    assert.equal(shotDown({ from: { isFighter: true, sfLoad } }, always), false, `${what}: nor a Deep Strike strike's (load ${sfLoad})`);
  assert.equal(shotDown({ remote: true }, always), false, `${what}: a joined page leaves a homing shot to the host`);
}
console.log('sf laser defense: ok');
