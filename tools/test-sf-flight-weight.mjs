// The weight of a pilot's craft (public/js/game/sfflight.js), in a Starfighter mode and out of one. Needs no
// game files: a turn builds up and stops, the craft slides out of it and straightens up, a heavier one slides further,
// a takeover starts along the nose, the same input always flies the same course, and outside the Starfighter modes a
// craft still goes just where its nose points.
import assert from 'node:assert/strict';
import { stepBattlefrontFlight, FLIGHT_WEIGHT } from '../public/js/game/sfflight.js';
import { sfCraftFlight, sfTurnAtSpeed, starfighterCapabilities } from '../public/js/game/sfdefs.js';

const STEP = 1 / 30;

function craft(name, sf) {
  const type = { name, str: () => '', num: (k, d = 0) => d, bool: () => false, list: () => [], has: () => false, behaviors: () => new Set() };
  const world = {
    time: 0,
    units: [],
    min: { x: -1e6, y: -1e6 },
    max: { x: 1e6, y: 1e6 },
    starfighterMode: sf ? { kind: 'flash_action' } : null,
    setPossessed() {},
    damage() {},
    audio: {}
  };
  const u = { id: 1, type, world, x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 150, maxSpeed: 150, maxHealth: 100, scale: 1, abilities: [], hardpoints: [], player: {}, isFighter: true, fstate: {} };
  return { world, u, D: { throttle: 1, turn: 0, pitch: 0, roll: 0 } };
}

// Flies one step and returns how fast the nose came round (radians a second) and how far off it the course is.
function fly(c, input = {}) {
  Object.assign(c.D, { turn: 0, pitch: 0 }, input);
  c.world.time += STEP;
  const before = { x: c.u.x, y: c.u.y, z: c.u.z, heading: c.u.heading };
  stepBattlefrontFlight(c.world, c.u, STEP, { D: c.D, s: null, lead: c.u, st: c.u.fstate, top: 150, low: 40, gzBase: 0, k: 1, gx: 0, gy: 0, gz: 0, want: 0, fireAt: null, loopAllowed: false, modeTag: '' });
  const p = c.u.fstate.battlefrontPose;
  Object.assign(c.u, { x: p.x, y: p.y, z: p.z, heading: p.heading, pitch: p.pitch, roll: p.roll, speed: p.speed });
  const go = [p.x - before.x, p.y - before.y, p.z - before.z],
    len = Math.hypot(...go),
    cp = Math.cos(p.pitch),
    nose = [Math.cos(p.heading) * cp, Math.sin(p.heading) * cp, Math.sin(p.pitch)],
    dot = go.reduce((t, v, i) => t + (v / len) * nose[i], 0);
  return { rate: Math.abs(Math.atan2(Math.sin(p.heading - before.heading), Math.cos(p.heading - before.heading))) / STEP, off: Math.acos(Math.max(-1, Math.min(1, dot))) };
}

const DEG = 180 / Math.PI;
const report = [];
const slides = {};
for (const name of ['A_Wing', 'X-Wing', 'Y-Wing', 'TIE_Interceptor', 'TIE_Bomber']) {
  const c = craft(name, true);
  for (let i = 0; i < 60; i++) fly(c);
  assert.ok(fly(c).off < 0.002, `${name}: flying straight, it goes where its nose points`);
  const speedBefore = c.u.speed;
  const turn = [];
  // (how hard it turns, at the speed it flies: a turn sheds speed, and a slower craft turns harder, sfTurnAtSpeed)
  const top = 150 * starfighterCapabilities(c.u).profile.speedScale,
    { floor } = sfCraftFlight(c.u.type);
  for (let i = 0; i < 60; i++) {
    const at = sfTurnAtSpeed(c.u.speed / top, floor),
      s = fly(c, { turn: 1 });
    turn.push({ ...s, held: s.rate / at });
  }
  const full = turn[59].rate,
    // (built up once a step adds under 2% more: what is left is the speed it sheds)
    grew = turn.findIndex((s, i) => i > 0 && s.held < turn[i - 1].held * 1.02) + 1,
    most = Math.max(...turn.map(s => s.off)),
    speedTurning = c.u.speed;
  const out = [];
  for (let i = 0; i < 60; i++) out.push(fly(c));
  const stopped = out.findIndex(s => s.rate <= full * 0.1) + 1,
    straight = out.findIndex(s => s.off < 0.035) + 1;
  slides[name] = turn[59].off;
  report.push(`  ${name.padEnd(16)} turn builds ${(grew * STEP).toFixed(2)} s, stops ${(stopped * STEP).toFixed(2)} s, slides ${(turn[59].off * DEG).toFixed(0)} deg, straight again ${(straight * STEP).toFixed(2)} s, speed ${speedBefore.toFixed(0)} to ${speedTurning.toFixed(0)}`);
  assert.ok(grew >= 2 && grew <= 16, `${name}: a turn builds up over a moment (${grew} steps)`);
  assert.ok(stopped > 0 && stopped <= grew, `${name}: and stops sooner than it builds (${stopped} steps)`);
  assert.ok(most > 0.08 && most <= FLIGHT_WEIGHT.most + 0.03, `${name}: it slides, but not too far (${(most * DEG).toFixed(1)} deg)`);
  assert.ok(straight > 0 && straight <= 36, `${name}: it straightens up (${straight} steps)`);
  assert.ok(speedTurning < speedBefore, `${name}: a hard turn costs speed`);

  // one taken over in another state starts along its nose
  c.world.time += 5;
  c.u.heading = 2;
  c.u.fstate.quat = null;
  assert.ok(fly(c).off < 0.002, `${name}: a craft just taken over goes along its nose`);

  // outside the Starfighter modes it goes just where its nose points
  const rts = craft(name, false);
  for (let i = 0; i < 40; i++) assert.ok(fly(rts, { turn: i < 20 ? 1 : -0.5, pitch: 0.4 }).off < 1e-4, `${name}: no slide outside the Starfighter modes`);
  assert.equal(rts.u.fstate.course, undefined);
}
console.log(report.join('\n'));
assert.ok(slides['Y-Wing'] > 0 && slides['A_Wing'] > 0);

// the same input flies the same course, step for step
const path = () => {
  const c = craft('X-Wing', true),
    rows = [];
  for (let i = 0; i < 200; i++) {
    fly(c, { turn: Math.sin(i / 9), pitch: Math.cos(i / 13) * 0.6 });
    rows.push([c.u.x, c.u.y, c.u.z, c.u.heading, c.u.speed]);
  }
  return JSON.stringify(rows);
};
assert.equal(path(), path(), 'the same input flies the same course');
// Coming in: a craft is spawned on the arrival line outside the battlefield a moment before its jump begins, and is not
// warned of leaving it. One that flies out later is, at once.
{
  const c = craft('X-Wing', true);
  Object.assign(c.world, { min: { x: -1000, y: -1000 }, max: { x: 1000, y: 1000 } });
  c.u.x = -1400;
  fly(c);
  assert.equal(c.u.oobTimer, 0, 'no warning as it is spawned');
  c.u.hyper = {};
  for (let i = 0; i < 60; i++) fly(c);
  c.u.hyper = null;
  c.u.x = -1200;
  fly(c);
  assert.equal(c.u.oobTimer, 0, 'nor as it drops out short of the edge');
  c.u.x = 0;
  fly(c);
  c.u.x = 1200;
  fly(c);
  assert.ok(c.u.oobTimer > 0, 'leaving starts the countdown');
}
console.log('sf flight weight: ok');
