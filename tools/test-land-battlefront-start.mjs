import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The land harness opens the Star Wars Empire at War install with the expansion disabled.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const harness = fileURLToPath(new URL('./test-lockstep-land.mjs', import.meta.url));
  execFileSync(process.execPath, [harness, '--child', '--battlefront-start', '--map', '_MP_LAND_BOTHAWUI'], { stdio: 'inherit' });
  console.log('Bothawui armies start apart and both receive shuttle reinforcements');
}

export async function checkBattlefrontStart(game) {
  const { world, shooter } = game;
  assert.equal(game.map.file.toUpperCase(), '_MP_LAND_BOTHAWUI.TED');
  const sides = [0, 1];
  const points = sides.map(side => world.points.find(point => point.reinforce && point.side === side));
  assert.equal(world.points.filter(point => point.reinforce && point.side < 0).length, 2);
  const troops = side => world.units.filter(unit => unit.side === side && !unit.structure && !unit.dead);
  const initial = sides.map(side => troops(side).length);
  for (const side of sides) {
    assert.ok(shooter.hq(side));
    assert.ok(points[side]);
    assert.ok(initial[side] > 0);
    for (const unit of troops(side)) {
      const distance = point => Math.hypot(unit.x - point.x, unit.y - point.y);
      assert.ok(distance(points[side]) < distance(points[1 - side]));
    }
    assert.ok(shooter.respawnOne(side));
  }
  for (let i = 0; i < 1200; i++) {
    world.time += 1 / 30;
    shooter.waves.step();
    world.updateTransports(1 / 30);
    if (i % 15 === 0) await new Promise(resolve => setTimeout(resolve, 5));
  }
  for (const side of sides) assert.ok(troops(side).length > initial[side]);

  // Even with scripted command active and no mining goals, bots research
  // through the normal production queue before stronger units can respawn.
  const enemy = 1;
  const initialCompanies = new Set(shooter.classes(enemy, true).map(card => card.company.name));
  const credits = world.credits[enemy];
  game.ai[enemy].led = true;
  world.credits[enemy] = 0;
  game.think(enemy, false);
  const queue = world.queues[enemy].upgrades;
  assert.equal(queue.length, 0);
  world.credits[enemy] = credits;
  game.think(enemy, false);
  game.think(enemy, false);
  assert.equal(queue.length, 1);
  const research = queue[0];
  assert.ok(research.type.bool('Tactical_Build_Increments_Tech_Level'));
  assert.ok(world.credits[enemy] < credits);
  assert.ok(!world.owned[enemy].has(research.type.name));
  world.updateEconomy(research.left);
  assert.ok(world.owned[enemy].has(research.type.name));
  assert.ok(shooter.classes(enemy, true).some(card => !initialCompanies.has(card.company.name)));
}
