import assert from 'node:assert/strict';
import {
  FOTG_STATE,
  SHIP_ROLE,
  Z_LEASH_MIN,
  Z_LEASH_MAX,
  computeLeadPoint,
  fingerFourOffset,
  formationOffset,
  shipRoleProfile,
  findThreatFor,
  findLocalDogfightTarget,
  evaluateFotGFlightAI
} from '../public/js/game/sfdogfightai.js';

function makeWorld() {
  return {
    time: 10,
    inCone(u, x, y, z, yaw, pitch) {
      const dx = x - u.x,
        dy = y - u.y,
        dz = z - u.z;
      const c = Math.cos(u.heading),
        s = Math.sin(u.heading),
        p = u.pitch || 0,
        cp = Math.cos(p),
        sp = Math.sin(p);
      const f = c * dx + s * dy,
        l = c * dy - s * dx,
        fx = f * cp + dz * sp,
        fz = dz * cp - f * sp;
      return Math.abs(Math.atan2(l, fx)) <= yaw && Math.abs(Math.atan2(fz, Math.hypot(fx, l))) <= pitch;
    },
    flight() {
      return { strafe: 260, follow: 90 };
    }
  };
}

function makeFighter(id, x = 0, y = 0, z = 0, heading = 0) {
  return {
    id,
    x,
    y,
    z,
    heading,
    pitch: 0,
    speed: 200,
    turnRate: 1.5,
    hp: 100,
    maxHp: 100,
    shield: 50,
    maxShield: 50,
    dead: false,
    fstate: {},
    weapon: { proj: { num: (_, d) => d } }
  };
}

// 1. Finger-Four & 3 Formation Shapes (Lined Up, Daggers, Square)
const off1 = fingerFourOffset(1);
const off2 = fingerFourOffset(2);
assert(off1.x < 0 && off1.y > 0, 'wingman 1 sits behind and right');
assert(off2.x < off1.x && off2.y < 0, 'wingman 2 sits further back and left');

const line1 = formationOffset(1, 5, 0, 1.0);
const line2 = formationOffset(2, 5, 0, 1.0);
assert(line1.y === 0 && line2.y === 0 && line2.z > line1.z, 'Sword flies in straight line, rising in Z');

const dag1 = formationOffset(1, 5, 1, 1.0);
const dag3 = formationOffset(3, 5, 1, 1.0);
const dag4 = formationOffset(4, 5, 1, 1.0);
assert(dag1.x < 0 && dag3.x < dag1.x && dag4.x < 0, 'Daggers scales cleanly for 5-ship odd squadrons');

const sq1 = formationOffset(1, 4, 2, 1.0);
const sq2 = formationOffset(2, 4, 2, 1.0);
assert(sq1.x === 0 && sq2.x === 0 && sq2.z < 0, 'Shield stacks in one vertical 2D plane');

const pent1 = formationOffset(1, 5, 2, 1.0);
const pent4 = formationOffset(4, 5, 2, 1.0);
assert(pent1.x === 0 && pent4.x === 0 && Math.abs(pent1.y + pent4.y) < 1e-6, 'Shield forms symmetric 5-ship pentagon');

// 2. Velocity lead + Z leash
const shooter = makeFighter(1, 0, 0, 0, 0);
const target = makeFighter(2, 300, 0, 340, 0);
target.pitch = 0.4;
target.speed = 250;
const leadOut = { x: 0, y: 0, z: 0 };
computeLeadPoint(shooter, target, 900, leadOut);
assert(leadOut.x > 300, 'lead point projects ahead of moving target');
assert(leadOut.z <= Z_LEASH_MAX && leadOut.z >= Z_LEASH_MIN, 'lead point respects Z leash');

// 3. Intercept & Pursuit + Firing Cone Discipline
const world = makeWorld();
const enemySquad = { isSquad: true, dead: false, fighters: [target] };
const allySquad = { isSquad: true, mode: 'combat', target: enemySquad, fighters: [shooter], aim: { x: 300, y: 0, z: 0 } };
shooter.squad = allySquad;
const ctx = { squad: allySquad, lead: shooter, mode: 'combat', tgt: enemySquad, top: 260, low: 80, gzBase: 35 };

const resIntercept = evaluateFotGFlightAI(world, shooter, 1 / 30, ctx);
assert.equal(shooter.fstate.fotg.state, FOTG_STATE.INTERCEPT);
assert(resIntercept.fireAt === null, 'does not fire when target Z is outside 8-deg cone');

target.z = 0;
target.pitch = 0;
let resFire = null;
for (let i = 0; i < 20; i++) {
  world.time += 1 / 30;
  resFire = evaluateFotGFlightAI(world, shooter, 1 / 30, ctx);
}
assert.equal(resFire.fireAt, target, 'fires when target is inside 6-deg forward cone after aim update');

// 4. Evasive Break & Jink on damage spike
shooter.hp = 60; // 40 damage spike > 8% of 150
for (let i = 0; i < 13; i++) {
  world.time += 1 / 30;
  evaluateFotGFlightAI(world, shooter, 1 / 30, ctx);
}
const resEvade = evaluateFotGFlightAI(world, shooter, 1 / 30, ctx);
assert.equal(shooter.fstate.fotg.state, FOTG_STATE.EVADE);
assert.equal(resEvade.modeTag, 'break');
assert.equal(resEvade.fireAt, null, 'evading fighter suppresses weapons');

// 5. Capital Ship Attack Run (approach -> break-off)
const capShip = { isSquad: false, dead: false, x: 100, y: 0, z: 0, hitRadius: 120 };
const striker = makeFighter(3, 50, 0, 0, 0);
const strikeSquad = { isSquad: true, mode: 'combat', target: capShip, fighters: [striker], aim: { x: 100, y: 0, z: 0 } };
striker.squad = strikeSquad;
const resBreak = evaluateFotGFlightAI(world, striker, 1 / 30, {
  squad: strikeSquad,
  lead: striker,
  mode: 'combat',
  tgt: capShip,
  top: 260,
  low: 80,
  gzBase: 35
});
assert.equal(striker.fstate.fotg.state, FOTG_STATE.ATTACK_RUN);
assert.equal(striker.fstate.fotg.runPhase, 'break', 'breaks off when inside minimum safe range');
assert.equal(resBreak.modeTag, 'break');

// 6. Role-based ship profiles (Interceptor / Fighter / Bomber)
assert.equal(shipRoleProfile({ type: { name: 'TIE_Fighter' } }).role, SHIP_ROLE.INTERCEPTOR);
assert.equal(shipRoleProfile({ type: { name: 'X-Wing' } }).role, SHIP_ROLE.FIGHTER);
assert.equal(shipRoleProfile({ type: { name: 'Y-Wing' } }).role, SHIP_ROLE.BOMBER);

// 7. Cross-squadron Cover Me threat detection (finds enemy outside squad.target)
const playerLead = makeFighter(10, 0, 0, 0, 0);
playerLead.player = { id: 0, team: 0 };
const wingman = makeFighter(11, -50, 50, 0, 0);
wingman.player = { id: 0, team: 0 };
const rogueTie = makeFighter(20, -180, 0, 0, 0); // behind player, pointing straight at player
rogueTie.player = { id: 1, team: 1 };
const otherEnemySquad = { isSquad: true, dead: false, player: { id: 1, team: 1 }, fighters: [rogueTie] };
const worldWithSquads = { ...world, squads: [otherEnemySquad] };
const detectedThreat = findThreatFor(worldWithSquads, wingman, playerLead, 900);
assert.equal(detectedThreat, rogueTie, 'Cover Me detects threatening TIE from ANY enemy squadron');

// 8. Overshoot -> EXTEND climb arc (breaks flat pure-pursuit circles)
const tie = makeFighter(30, 0, 0, 0, 0);
tie.type = { name: 'TIE_Fighter' };
const passedTarget = makeFighter(31, 300, 10, 0, 0); // ahead of the TIE first...
const extEnemySq = { isSquad: true, dead: false, fighters: [passedTarget] };
const tieSq = { isSquad: true, mode: 'combat', target: extEnemySq, fighters: [tie] };
tie.squad = tieSq;
evaluateFotGFlightAI(world, tie, 1 / 30, { squad: tieSq, lead: tie, mode: 'combat', tgt: extEnemySq, top: 280, low: 80, gzBase: 35 });
passedTarget.x = -80; // ...then passed: behind it inside slashDist
world.time += 1 / 30;
const resExtend = evaluateFotGFlightAI(world, tie, 1 / 30, {
  squad: tieSq,
  lead: tie,
  mode: 'combat',
  tgt: extEnemySq,
  top: 280,
  low: 80,
  gzBase: 35
});
assert.equal(tie.fstate.fotg.state, FOTG_STATE.EXTEND, 'overshooting interceptor transitions to EXTEND climb arc');
assert.equal(resExtend.fireAt, null, 'extending fighter suppresses weapons during climb');

// 9. Combat commitment: fighter under fire stays engaged instead of flying away on an RTS move order
const defender = makeFighter(40, 0, 0, 0, 0);
defender.player = { id: 1, team: 1 };
const attacker = makeFighter(41, -300, 0, 0, 0);
attacker.player = { id: 0, team: 0 };
const atkSquad = { isSquad: true, dead: false, player: { id: 0, team: 0 }, fighters: [attacker] };
const defSquad = { isSquad: true, dead: false, mode: 'move', player: { id: 1, team: 1 }, fighters: [defender] };
defender.squad = defSquad;
const worldEngage = { ...world, squads: [atkSquad, defSquad] };
const resCommit = evaluateFotGFlightAI(worldEngage, defender, 1 / 30, {
  squad: defSquad,
  lead: defender,
  mode: 'move',
  tgt: null,
  top: 260,
  low: 80,
  gzBase: 35
});
assert.equal(defender.fstate.fotg.state, FOTG_STATE.INTERCEPT, 'fighter stays engaged against nearby threat instead of disengaging on RTS move');
assert(resCommit && resCommit.modeTag === 'attack', 'committed fighter returns attack steering');

// 10. Hard AI Hard-Brake Overshoot Trap -> Boost Surge & Corkscrew Jink Reversal
const ace = makeFighter(50, 0, 0, 0, 0);
ace.type = { name: 'X-Wing' };
ace.player = { id: 1, team: 1, difficulty: 'hard' };
const chaser = makeFighter(51, -180, 0, 0, 0); // close on ace's six, pointing straight at ace
chaser.player = { id: 0, team: 0, human: true };
const aceSq = { isSquad: true, dead: false, mode: 'combat', player: ace.player, fighters: [ace] };
const chaserSq = { isSquad: true, dead: false, mode: 'combat', player: chaser.player, fighters: [chaser] };
ace.squad = aceSq;
chaser.squad = chaserSq;
const aceWorld = { ...world, time: 20, squads: [aceSq, chaserSq] };
const aceCtx = { squad: aceSq, lead: ace, mode: 'combat', tgt: chaserSq, top: 144, low: 90, gzBase: 0 };
// Prime health tracking, then apply damage spike with chaser on six -> triggers brake_trap
evaluateFotGFlightAI(aceWorld, ace, 1 / 30, aceCtx);
ace.hp = 60;
let resBrake = null;
for (let i = 0; i < 10; i++) {
  aceWorld.time += 1 / 30;
  resBrake = evaluateFotGFlightAI(aceWorld, ace, 1 / 30, aceCtx);
}
assert.equal(ace.fstate.fotg.state, FOTG_STATE.EVADE, 'Hard ace enters EVADE on damage spike');
assert.equal(ace.fstate.fotg.evadeMode, 'brake_trap', 'Hard ace uses Hard-Brake Overshoot Trap when threatened on six');
assert(resBrake.want < aceCtx.top * 0.72, `Hard ace cuts throttle during brake_trap (got ${resBrake.want})`);
assert(resBrake.turnFactor >= 0.55, `Hard ace pulls committed banked break turn (got ${resBrake.turnFactor})`);
const initialDir = ace.fstate.fotg.evadeDir;
// Chaser overshoots in front of ace -> triggers boost surge & turn reversal
chaser.x = 120;
aceWorld.time += 1 / 30;
const resSurge = evaluateFotGFlightAI(aceWorld, ace, 1 / 30, aceCtx);
assert.equal(ace.fstate.fotg.evadeMode, 'surge', 'Hard ace transitions to boost surge once chaser overshoots');
assert(resSurge.want > aceCtx.top * 1.1, `Hard ace surges to boost speed (got ${resSurge.want})`);
assert.equal(ace.fstate.fotg.evadeDir, -initialDir, 'Hard ace reverses turn direction into counter-turn');


// 11. Difficulty: reaction time, retreat, isolation targeting, telegraph, drag, top speed.
const team = (id, diff) => ({ id, team: id, difficulty: diff, human: false });
function arena(diff) {
  const blue = team(1, diff),
    red = { id: 0, team: 0, human: true };
  const w = { ...makeWorld(), time: 100, players: [red, blue], squads: [], units: [] };
  const sq = (player, fighters) => {
    const s = { isSquad: true, dead: false, mode: 'combat', player, fighters };
    for (const f of fighters) {
      f.player = player;
      f.squad = s;
    }
    w.squads.push(s);
    return s;
  };
  return { w, blue, red, sq };
}
const step = (w, u, ctx, secs) => {
  let r = null;
  for (let t = 0; t < secs; t += 1 / 30) {
    w.time += 1 / 30;
    r = evaluateFotGFlightAI(w, u, 1 / 30, ctx);
  }
  return r;
};

// Reaction: a pursuer sits on the six. Hard starts a defensive move within half a second; Easy has not after one.
for (const [diff, secs, expectEvade] of [
  ['hard', 0.6, true],
  ['easy', 1.0, false]
]) {
  const { w, blue, red, sq } = arena(diff);
  const me = makeFighter(100, 0, 0, 0, 0);
  me.type = { name: 'X-Wing' };
  const chaser6 = makeFighter(101, -250, 0, 0, 0);
  const mySq = sq(blue, [me]);
  const theirSq = sq(red, [chaser6]);
  step(w, me, { squad: mySq, lead: me, mode: 'combat', tgt: theirSq, top: 200, low: 60, gzBase: 0 }, secs);
  assert.equal(me.fstate.fotg.state === FOTG_STATE.EVADE, expectEvade, `${diff} reacts to a pursuer after ${secs}s: ${expectEvade}`);
}

// Retreat: one Hard craft against three, no friendly ship nearby, falls back.
{
  const { w, blue, red, sq } = arena('hard');
  const me = makeFighter(110, 0, 0, 0, 0);
  me.type = { name: 'X-Wing' };
  const foes = [makeFighter(111, 600, 300, 0, Math.PI), makeFighter(112, 600, -300, 0, Math.PI), makeFighter(113, 700, 0, 0, Math.PI)];
  const mySq = sq(blue, [me]);
  const theirSq = sq(red, foes);
  step(w, me, { squad: mySq, lead: me, mode: 'combat', tgt: theirSq, top: 200, low: 60, gzBase: 0 }, 0.5);
  assert.equal(me.fstate.fotg.state, FOTG_STATE.RETREAT, 'outnumbered Hard craft retreats');
}

// Isolation: Hard prefers a lone enemy over a slightly closer one flying with three friends; Easy just takes the closer.
for (const [diff, wantLone] of [
  ['hard', true],
  ['easy', false]
]) {
  const { w, blue, red, sq } = arena(diff);
  red.human = false;
  const me = makeFighter(120, 0, 0, 0, 0);
  me.type = { name: 'X-Wing' };
  const grouped = makeFighter(121, 600, 0, 0, Math.PI); // dead ahead, in the nose cone
  const pack = [makeFighter(122, 660, 60, 0, 0), makeFighter(123, 660, -60, 0, 0), makeFighter(124, 720, 0, 0, 0)];
  const lone = makeFighter(125, 0, -600, 0, 0); // same distance, off to the side, more than 800 from the pack
  sq(blue, [me]);
  sq(red, [grouped, ...pack]);
  sq(red, [lone]);
  const pick = findLocalDogfightTarget(w, me, null, 1150, 0);
  assert.equal(pick === lone, wantLone, `${diff} isolation targeting picks the lone craft: ${wantLone}`);
}

// Telegraph: Easy holds fire until the target has stayed in its cone a moment; Hard fires at once.
for (const [diff, firstFire] of [
  ['easy', 0.4],
  ['hard', 0.05]
]) {
  const { w, blue, red, sq } = arena(diff);
  const me = makeFighter(130, 0, 0, 0, 0);
  const prey = makeFighter(131, 420, 0, 0, 0);
  prey.speed = 0;
  const mySq = sq(blue, [me]);
  const theirSq = sq(red, [prey]);
  const ctx2 = { squad: mySq, lead: me, mode: 'combat', tgt: theirSq, top: 200, low: 60, gzBase: 0 };
  let firedAt = null;
  for (let t = 0; t < 1.2 && firedAt === null; t += 1 / 30) {
    w.time += 1 / 30;
    me.fstate.fotg && (me.fstate.fotg.burstTimer = 0);
    if (evaluateFotGFlightAI(w, me, 1 / 30, ctx2)?.fireAt) firedAt = t;
  }
  assert(firedAt !== null, `${diff} eventually fires`);
  if (diff === 'easy') assert(firedAt >= firstFire, `easy lines up before firing (fired at ${firedAt.toFixed(2)}s)`);
  else assert(firedAt <= 0.3, `hard fires without waiting (fired at ${firedAt.toFixed(2)}s)`);
}

// Drag: a Hard craft with a friend ahead leads its pursuer past the friend, and the friend is asked to take the shot.
{
  const { w, blue, red, sq } = arena('hard');
  const me = makeFighter(140, 0, 0, 0, 0);
  me.type = { name: 'X-Wing' };
  const friend = makeFighter(141, 700, 150, 0, Math.PI);
  const chaser6 = makeFighter(142, -250, 0, 0, 0);
  const mySq = sq(blue, [me]);
  sq(blue, [friend]);
  const theirSq = sq(red, [chaser6]);
  let dragged = false;
  // The drag is a chance per 3-second window: try a few windows.
  for (let k = 0; k < 6 && !dragged; k++) {
    w.time = 300 + k * 3;
    me.fstate = {};
    friend.fstate = {};
    step(w, me, { squad: mySq, lead: me, mode: 'combat', tgt: theirSq, top: 200, low: 60, gzBase: 0 }, 0.6);
    dragged = me.fstate.fotg.evadeMode === 'drag';
  }
  assert(dragged, 'Hard craft drags its pursuer toward a friend');
  assert.equal(friend.fstate.fotg?.dragCall?.threat.ref, chaser6, 'the friend is called onto the pursuer');
}

// Top speed: without a boost no craft asks for more than its ship's top speed.
{
  const { w, blue, red, sq } = arena('easy');
  const me = makeFighter(150, 0, 0, 0, 0);
  me.type = { name: 'TIE_Interceptor' };
  const far = makeFighter(151, 1100, 0, 0, 0);
  const mySq = sq(blue, [me]);
  const theirSq = sq(red, [far]);
  const ctx3 = { squad: mySq, lead: me, mode: 'combat', tgt: theirSq, top: 200, low: 60, gzBase: 0 };
  for (let i = 0; i < 90; i++) {
    w.time += 1 / 30;
    const r = evaluateFotGFlightAI(w, me, 1 / 30, ctx3);
    const boosting = me.fstate.fotg.boostLeft > 0;
    assert(r.want <= 200 * (boosting ? 1.3 : 1) + 1e-6, `speed capped at top unless boosting (want ${r.want.toFixed(0)}, boosting ${boosting})`);
  }
}

// 12. Homing shots: a hard break close to impact can shake the lock (the shot flies on without a target), a bomber
// more often than a fighter; a shot still far off, a friendly one, or one at another craft is never shaken. Rolled once
// per shot and deterministic (the same on every machine).
{
  const shake = (u, place = d => ({ x: u.x - d, y: u.y, z: u.z }), d = 100, team = 'B') => {
    const w = makeWorld();
    w.projectiles = [];
    let shaken = 0;
    for (let id = 1; id <= 300; id++) {
      const p = { id, missile: true, homing: true, target: u, ...place(d), speed: 600, vx: 600, vy: 0, team };
      w.projectiles = [p];
      w.time += 1 / 30;
      evaluateFotGFlightAI(w, u, 1 / 30, { squad: null, lead: u, mode: 'combat', tgt: null, top: 260, low: 80, gzBase: 0 });
      if (p.target === null) shaken++;
    }
    return shaken / 300;
  };
  const bomber = { ...makeFighter(40), type: { name: 'Y-Wing' }, sfEventBomber: true, player: { team: 'A' } };
  const fighter = { ...makeFighter(41), type: { name: 'X-Wing' }, player: { team: 'A' } };
  const b = shake(bomber),
    f = shake(fighter);
  assert(b > 0.3 && b < 1, `a bomber shakes a good share of the shots at it (${b.toFixed(2)})`);
  assert(f > 0.1 && f < b * 0.75, `a fighter shakes fewer (${f.toFixed(2)} against ${b.toFixed(2)})`);
  assert.equal(shake({ ...makeFighter(40), type: { name: 'Y-Wing' }, sfEventBomber: true, player: { team: 'A' } }), b, 'the same craft and shots: the same result');
  assert.equal(shake(bomber, undefined, 2000), 0, 'a shot still far off is not shaken');
  assert.equal(shake(bomber, undefined, 100, 'A'), 0, 'a friendly shot is not shaken');
  // A shot homing on another craft is not this craft's to shake.
  {
    const w = makeWorld(),
      other = makeFighter(43);
    let shaken = 0;
    for (let id = 1; id <= 100; id++) {
      const p = { id, missile: true, homing: true, target: other, x: bomber.x - 100, y: bomber.y, z: 0, speed: 600, vx: 600, vy: 0, team: 'B' };
      w.projectiles = [p];
      w.time += 1 / 30;
      evaluateFotGFlightAI(w, bomber, 1 / 30, { squad: null, lead: bomber, mode: 'combat', tgt: null, top: 260, low: 80, gzBase: 0 });
      if (p.target !== other) shaken++;
    }
    assert.equal(shaken, 0, 'shots at another craft are left alone');
  }
}

// 13. A bomber squadron sent at a ship (an attack order) and still on its way dashes for it: it heads for the target
// and does not turn to fight a pursuer.
{
  const w = makeWorld();
  w.projectiles = [];
  const target = { isSquad: false, dead: false, x: 6000, y: 0, z: 0, hitRadius: 300 };
  const lead = { ...makeFighter(50, 0, 0, 0, Math.PI / 2), type: { name: 'Y-Wing' }, player: { team: 'A' } };
  const sq = { isSquad: true, sfAiBomber: true, mode: 'move', order: { kind: 'attack', target }, target: null, fighters: [lead] };
  lead.squad = sq;
  const r = evaluateFotGFlightAI(w, lead, 1 / 30, { squad: sq, lead, mode: 'move', tgt: null, top: 260, low: 80, gzBase: 0 });
  assert.equal(lead.fstate.fotg.state, FOTG_STATE.DASH, 'a bomber on its way to its target dashes');
  assert(r.gx > 1000 && Math.abs(r.gy) < r.gx, `the dash heads for the target (goal ${Math.round(r.gx)}, ${Math.round(r.gy)})`);
  assert(r.want > 260, `far from it, the dash is flown on a boost (want ${Math.round(r.want)})`);
  // A fighter squadron on the same order does not dash.
  const fl = { ...makeFighter(51), type: { name: 'X-Wing' }, player: { team: 'A' } };
  const fsq = { isSquad: true, mode: 'move', order: { kind: 'attack', target }, target: null, fighters: [fl] };
  fl.squad = fsq;
  evaluateFotGFlightAI(w, fl, 1 / 30, { squad: fsq, lead: fl, mode: 'move', tgt: null, top: 260, low: 80, gzBase: 0 });
  assert.notEqual(fl.fstate.fotg.state, FOTG_STATE.DASH, 'a fighter squadron does not dash');
}

console.log('fotg flight ai: ok');
