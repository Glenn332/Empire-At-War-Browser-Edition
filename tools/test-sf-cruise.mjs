// Cruising (public/js/game/sfcruise.js) as a pilot's craft flies it. Needs no game files: it builds slowly from the top
// speed, stops at its cap, and ends, with a wait, on a hit, on firing and in a hard turn. Outside a cruise a boost goes
// no faster than full throttle; one begun in a cruise takes the craft to its cap sooner, never past it. S-foils do not
// add to it, and a strike's bombers never cruise.
import assert from 'node:assert/strict';
import { stepBattlefrontFlight } from '../public/js/game/sfflight.js';
import { CRUISE, cruiseSpeed } from '../public/js/game/sfcruise.js';
import { sfCraftFlight } from '../public/js/game/sfdefs.js';

const STEP = 1 / 30,
  TOP = 150;

function craft(name, { sf = true, event = false } = {}) {
  const type = { name, str: () => '', num: (k, d = 0) => d, bool: () => false, list: () => [], has: () => false, behaviors: () => new Set() };
  const world = { time: 100, units: [], min: { x: -1e6, y: -1e6 }, max: { x: 1e6, y: 1e6 }, starfighterMode: sf ? { kind: 'flash_action' } : null, setPossessed() {}, damage() {}, audio: {} };
  const u = { id: 1, type, world, x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: TOP, maxSpeed: TOP, maxHealth: 100, scale: 1, abilities: [], hardpoints: [], player: {}, isFighter: true, sfEventBomber: event, fstate: {} };
  return { world, u, D: { throttle: 1, turn: 0, pitch: 0, roll: 0 } };
}

// Flies for `secs` on this input and returns the speed at each step.
function fly(c, secs, input = {}) {
  const D = { ...c.D, ...input },
    speeds = [];
  for (let i = 0; i < Math.round(secs / STEP); i++) {
    c.world.time += STEP;
    stepBattlefrontFlight(c.world, c.u, STEP, { D, s: null, lead: c.u, st: c.u.fstate, top: TOP, low: 40, gzBase: 0, k: 1, gx: 0, gy: 0, gz: 0, want: 0, fireAt: null, loopAllowed: false, modeTag: '' });
    const p = c.u.fstate.battlefrontPose;
    Object.assign(c.u, { x: p.x, y: p.y, z: p.z, heading: p.heading, pitch: p.pitch, roll: p.roll, speed: p.speed });
    speeds.push(p.speed);
  }
  return speeds;
}
const topOf = c => TOP * sfCraftFlight(c.u.type).pace;
const report = [];

for (const name of ['A_Wing', 'X-Wing', 'Y-Wing', 'TIE_Interceptor', 'TIE_Bomber']) {
  const c = craft(name),
    top = topOf(c),
    most = cruiseSpeed(c.u, top);
  assert.ok(most > top && most <= CRUISE.cap, `${name} can cruise`);
  const up = fly(c, 16),
    last = up[up.length - 1],
    reached = (up.findIndex(v => v >= top + (most - top) * 0.95) + 1) * STEP;
  assert.ok(Math.abs(last - most) < 2, `${name} cruises at ${most.toFixed(0)} (${last.toFixed(0)})`);
  assert.ok(up.every(v => v <= most + 0.01), `${name} never passes its cruising speed`);
  assert.ok(reached > 4, `${name} builds it slowly (${reached.toFixed(1)} s)`);

  // a hit: quickly back to its ordinary speed, and no more cruising until the wait is over
  c.u.lastHitTime = c.world.time;
  const down = fly(c, CRUISE.after.hit - 0.2),
    back = (down.findIndex(v => v <= top * 1.03) + 1) * STEP;
  assert.ok(back > 0.4 && back < 2, `${name} drops to its ordinary speed soon after a hit (${back.toFixed(1)} s)`);
  assert.ok(back < reached / 2, `${name} loses it much faster than it gains it`);
  assert.ok(down.slice(60).every(v => v <= top * 1.03), `${name} stays there for the wait`);
  assert.ok(down.every(v => v > top * 0.95), `${name} drops no further than that`);
  assert.ok(fly(c, 10).pop() > most - 3, `${name} cruises again after it`);
  report.push(`  ${name.padEnd(16)} top ${top.toFixed(0)}, cruise ${most.toFixed(0)} in ${reached.toFixed(1)} s, back in ${back.toFixed(1)} s`);

  // firing, a torpedo and a hard turn each end it too
  for (const [what, input, wait] of [
    ['firing', { firing: true }, CRUISE.after.fire],
    ['a torpedo', { fireTorp: true }, CRUISE.after.fire],
    ['a hard turn', { turn: 1 }, CRUISE.after.turn]
  ]) {
    fly(c, 16);
    fly(c, 0.8, input);
    assert.equal(c.u.fstate.cruise.speed, 0, `${name}: ${what} ends it`);
    fly(c, wait - 0.3);
    assert.equal(c.u.fstate.cruise.speed, 0, `${name}: and it waits after ${what}`);
  }
  // a gentle turn does not, and nor does looking around
  fly(c, 16);
  fly(c, 1, { turn: 0.3 });
  assert.ok(c.u.fstate.cruise.speed > 0, `${name}: a gentle turn does not end it`);
  // easing off the throttle ends it with no wait
  fly(c, 1, { throttle: 0 });
  assert.equal(c.u.fstate.cruise.speed, 0);
  assert.ok(fly(c, 8).pop() > top * 1.05, `${name}: easing off has no wait`);
}

// A boost takes a slow craft up to its full-throttle speed quickly, never past it; begun in a cruise, it takes the craft
// on to its cruising speed sooner, and no further.
{
  const c = craft('X-Wing'),
    top = topOf(c),
    most = cruiseSpeed(c.u, top);
  fly(c, 4, { throttle: 0 });
  const slow = c.u.speed;
  const boosted = fly(c, 1.5, { throttle: 0, boost: true });
  const plain = craft('X-Wing');
  fly(plain, 4, { throttle: 0 });
  const unboosted = fly(plain, 1.5);
  assert.ok(slow < top * 0.7, 'it starts slow');
  assert.ok(boosted.pop() > unboosted.pop() + 5, 'a boost picks up speed faster than the throttle alone');
  const held = fly(c, 3, { throttle: 0, boost: true });
  assert.ok(held.pop() > top * 0.97, 'a boost reaches full-throttle speed');
  assert.ok(boosted.every(v => v <= top + 0.01), 'and never passes it');
  // (held, it counts as full throttle, so cruising can follow)
  assert.ok(held.every(v => v <= most + 0.01));

  // a boost begun in a cruise gets there sooner than the cruise alone, goes on past the cruising speed (boostOver), and
  // no further than that; let go, it settles back to its cruising speed
  const k = craft('X-Wing'),
    q = craft('X-Wing');
  const both = [...fly(k, 2), ...fly(k, 2, { boost: true })],
    alone = [...fly(q, 2), ...fly(q, 2)];
  assert.ok(k.u.fstate.cruise.speed > 0 && both.at(-1) > alone.at(-1) + 0.1 * (most - top), 'a boost in a cruise gains speed sooner');
  const on = fly(k, 4, { boost: true });
  assert.ok([...both, ...on].every(v => v <= most * CRUISE.boostOver + 0.01), 'and never passes boostOver times the cruising speed');
  assert.ok(on.at(-1) > most * 1.05, 'it goes past the cruising speed');
  const after = fly(k, 4);
  assert.ok(after.at(-1) <= most * 1.02 && after.at(-1) > most * 0.97, 'let go, it settles back to its cruising speed ' + [most, after[0], after.at(-1)].map(Math.round));
  // let go, it keeps what it gained and cruises on
  const kept = k.u.speed;
  assert.ok(fly(k, 1).every(v => v >= kept * 0.97), 'it keeps its speed once the boost is let go');

  // in the wait after a hit a boost still brings it up to its top speed, but no further
  const h = craft('X-Wing');
  fly(h, 2, { throttle: 0 });
  const hit = [];
  for (let i = 0; i < 4; i++) {
    h.u.lastHitTime = h.world.time;
    hit.push(...fly(h, 1, { throttle: 0, boost: true }));
  }
  assert.ok(h.u.speed > top * 0.9, 'a boost still works after a hit');
  assert.ok(hit.every(v => v <= top + 0.01));
  assert.equal(h.u.fstate.cruise.speed, 0);

  // closed S-foils and cruising together go no faster than cruising (with a boost, than a boost in a cruise)
  const s = craft('X-Wing');
  s.u.abilities = [{ def: { kind: 'SPOILER_LOCK' }, active: true }];
  const all = [...fly(s, 8, { sFoils: false }), ...fly(s, 6, { sFoils: false, boost: true })];
  assert.ok(Math.max(...all) <= most * CRUISE.boostOver + 0.01, 'S-foils do not add to it');
}

// A strike's bombers never cruise, nor does anything outside the Starfighter modes.
{
  const e = craft('Y-Wing', { event: true });
  assert.ok(Math.max(...fly(e, 15)) <= topOf(e) + 0.01, 'a strike bomber does not cruise');
  const r = craft('X-Wing', { sf: false });
  assert.ok(Math.max(...fly(r, 15)) <= topOf(r) + 0.01, 'nothing cruises outside the Starfighter modes');
  assert.equal(r.u.fstate.cruise, undefined);
}
console.log(report.join('\n'));
console.log('sf cruise: ok');
