// The Lua object Ships of battle scripts: reading a ship, craft only the script moves, a ship that is held and has systems
// switched off, a ship left behind by a retreat, a captured ship through a save and up to the galaxy map, and the button
// and the bar such a script shows.
import assert from 'node:assert/strict';
import { shipBattles } from './ship-battle.mjs';

const XML = '<Mod_Scripts><Mod_Script Name="Raid"><Battles>Space</Battles><Lua_Script>Mods/Raid</Lua_Script></Mod_Script></Mod_Scripts>';
const LUA = `
  function Definitions() ServiceRate = 0.1 asked = 0 end
  function Read(ship, other)
    return { Class = Ships.Get_Class(ship), Health = Ships.Get_Full_Health(ship), Side = Ships.Get_Side(ship, other), Shield = Ships.Get_Shield_Towards(ship, other),
      Speed = Ships.Get_Number(ship, "No_Such_Tag", 7), Hero = Ships.Get_Flag(ship, "Is_Named_Hero"), Parts = Ships.Get_Hardpoints(ship),
      All = table.getn(Ships.Get_All()), Own = table.getn(Ships.Get_All(ship.Get_Owner())), Tagged = table.getn(Ships.Get_All(nil, "No_Such_Tag")),
      Free = Ships.Can_Change_Hands(ship), Leaving = Ships.Is_Leaving(ship) }
  end
  function Send(from, to, speed) craft = Ships.Launch("Corellian_Corvette", from, 60) Ships.Fly_To(craft, to, speed) return craft end
  function At_Hull() return Ships.Is_At_Hull(craft) end
  function Fix(to) Ships.Attach(craft, to) end
  function Limit(ship, limits) Ships.Restrict(ship, limits) end
  function Take(ship, player) return Ships.Capture(ship, player) end
  function Is_Single(unit) return Ships.Is_Single(unit) end
  function Blow(ship, player) Ships.Destroy(ship, player) end
  function On_Ship_Left_Behind(ship) asked = asked + 1 if raider then Ships.Capture(ship, raider) return true end end
  function Expect_Raider(player) raider = player end
  function On_Battle_Loaded() loaded = true end
  function Was_Loaded() return loaded == true and craft ~= nil and craft.Is_Valid() end
  function Show(player, ship, ready)
    Screen.Show("Raid", { Frame = "Order", Player = player, Text = "Raid", Prompt = "Pick", Units = { { Unit = ship, Count = 2, Ready_At = ready } }, On_Target = function(target, units)
      ordered = { Target = target.Get_Type().Get_Name(), Units = table.getn(units), Player = Screen.Get_Player().Get_ID() }
    end })
    HUD.Unit_Bar("raid", ship, "Going", 2, 5, { Color = "#ff0000", Player = player })
  end
  function Ordered() local was = ordered ordered = nil return was end
`;
const { db, map, battle, again } = await shipBattles({
  files: { 'Data/XML/ModScripts/Raid.xml': XML, 'Data/Scripts/Mods/Raid.lua': LUA },
  models: ['Star_Destroyer', 'Calamari_Cruiser', 'Corellian_Corvette', 'TIE_Fighter_Squadron'],
  rules: { lastingDamage: { autoResolve: 0.5 } }
});
const near = (value, wanted, margin, what) => assert.ok(Math.abs(value - wanted) <= margin, `${what}: ${value}, not ${wanted}`);

const withScript = fight => {
  const { host } = fight,
    [inst] = host.modes.running;
  const given = value => (value?.hardpoints || value?.fighters ? host.wrap(value) : value?.isPlayerObject || value?.factionName ? host.player(value) : value);
  fight.lua = (name, ...values) => {
    const result = host.modes.call(inst, name, ...values.map(given));
    fight.check();
    return result;
  };
  fight.inst = inst;
  return fight;
};
async function raid(options) {
  const fight = withScript(await battle(options));
  fight.hunter = fight.ship('Star_Destroyer', 0, 0, 0);
  fight.prey = fight.ship('Calamari_Cruiser', 1, 1500, 0, Math.PI / 2);
  fight.run(0.5);
  return fight;
}

// ---- reading ----
{
  const { hunter, prey, lua, world, players, host } = await raid();
  const read = lua('Read', prey, hunter);
  assert.equal(read.Class, 'Capital');
  assert.equal(read.Health, prey.maxHealth);
  assert.equal(read.Side, 'Port', 'it lies across, with its left side to the other ship');
  assert.equal(read.Shield, 1);
  assert.equal(read.Speed, 7, 'the usual value of a missing tag');
  assert.equal(read.Hero, false);
  assert.deepEqual([read.Own, read.Tagged], [1, 0]);
  assert.ok(read.All >= 2 && read.Free && !read.Leaving);
  assert.deepEqual(read.Parts.map(part => part.Number), prey.hardpoints.map((_, index) => index + 1));
  assert.deepEqual(read.Parts.map(part => part.Kind), prey.hardpoints.map(hardpoint => hardpoint.kind));
  prey.shield = prey.maxShield / 4;
  near(lua('Read', prey, hunter).Shield, 0.25, 0.001, 'a shield without sides is the same all round');
  const squad = world.spawn(db.type('TIE_Fighter_Squadron'), players[0], 0, 800, 0);
  assert.equal(lua('Is_Single', squad), false);
  assert.equal(lua('Is_Single', undefined), false);
  assert.equal(lua('Is_Single', prey), true);
  prey.cannotDie = true;
  assert.equal(lua('Read', prey, hunter).Free, false, 'a ship a story needs stays with its side');
  assert.equal(lua('Take', prey, players[0]), undefined);
  host.check?.();
}

// ---- craft ----
{
  const { hunter, prey, lua, world, run, players } = await raid();
  lua('Send', hunter, prey, 220);
  const craft = world.units.find(unit => unit.course);
  assert.equal(craft.player, players[0]);
  assert.equal(craft.selectable, false);
  const from = craft.x;
  run(2);
  near(craft.x - from, 440, 20, 'it flies as fast as the script says');
  assert.equal(lua('At_Hull'), false);
  run(8);
  assert.equal(lua('At_Hull'), true);
  const gap = Math.hypot(craft.x - prey.x, craft.y - prey.y);
  assert.ok(gap <= Math.max(40, prey.hitRadius * 0.6) + 10, 'and stops at the hull');
  lua('Fix', prey);
  const [ahead, x] = [craft.y - prey.y, craft.x - prey.x];
  prey.x += 300;
  prey.heading += Math.PI / 2;
  run(0.1);
  near(craft.x - prey.x, -ahead, 5, 'it turns with the ship');
  near(craft.y - prey.y, x, 5, 'and moves with it');
}

// ---- a held ship and its systems ----
{
  const { prey, lua, run, world } = await raid();
  prey.shield = 0;
  prey.holdFire = undefined;
  prey.setOrder({ kind: 'move', x: 4000, y: 3000 });
  const { x, y, heading } = prey,
    gun = prey.hardpoints.findIndex(hardpoint => hardpoint.isWeapon);
  lua('Limit', prey, { Held: true, Silent: [gun + 1], Shield: false, Launches: false, Abilities: false, Fire_Rate: 0.5 });
  run(5);
  assert.deepEqual([prey.x, prey.y, prey.heading], [x, y, heading], 'it neither moves nor turns');
  assert.equal(prey.shield, 0, 'its shield stays down');
  assert.ok(prey.hardpoints[gun].cooldown >= 1, 'the gun stays silent');
  const other = prey.hardpoints.find((hardpoint, index) => hardpoint.isWeapon && index !== gun);
  other.cooldown = 10;
  run(4);
  near(other.cooldown, 8, 0.2, 'half the rate of fire');
  assert.ok(prey.spawnTimer >= 1);
  lua('Limit', prey, undefined);
  run(5);
  assert.ok(prey.shield > 0 && Math.hypot(prey.x - x, prey.y - y) > 10, 'let go, it works again');
  assert.equal(world.scriptedShips.length, 0, 'and costs nothing');
}

// ---- a retreat ----
const { spaceRetreat } = await import('../public/js/game/spacecampaign.js');
const flee = async raider => {
  const fight = await raid(),
    { game, world, players, prey, lua, run } = fight;
  const second = fight.ship('Calamari_Cruiser', 1, 1500, 2500);
  prey.holdFire = second.holdFire = undefined;
  if (raider) lua('Expect_Raider', players[0]);
  const ended = [];
  game.tacticalVictory = { request: team => ended.push(team) };
  game.retreat = spaceRetreat(game, { attacker: { team: 0 }, defender: { team: 1 }, sides: null });
  game.retreat.begin(players[1]);
  assert.ok(world.retreatState.list.has(prey));
  lua('Limit', prey, { Held: true });
  assert.ok(!world.retreatState.list.has(prey), 'a held ship drops out');
  assert.equal(prey.holdFire, undefined, 'and fights on');
  game.retreat.go(players[1]);
  for (let step = 0; step < 600 && game.retreat.flight; step++) {
    game.retreat.stepFlight(1 / 30);
    run(1 / 30);
  }
  assert.ok(second.retreated && ended.length === 1);
  return fight;
};
{
  const { prey, world } = await flee(false);
  assert.ok(prey.retreated && prey.dead, 'without an answer it gets away');
  assert.equal(world.shipsTaken, undefined);
}
{
  const { prey, world, players } = await flee(true);
  assert.ok(prey.dead && !prey.retreated);
  assert.equal(world.shipsTaken[0].player, players[0]);
}

// ---- a captured ship, in a save and on the map ----
const { battleResult } = await import('../public/js/game/campaignbattle.js');
const { capturedShips } = await import('../public/js/game/shipcontrol.js');
{
  const fight = await raid(),
    { hunter, prey, lua, run, world, players, seen } = fight;
  prey.unitName = 'Home One';
  prey.health = prey.maxHealth * 0.4;
  prey.hardpoints[1].health *= 0.5;
  prey.shield = prey.maxShield * 0.2;
  const damage = prey.hardpoints.map(hardpoint => hardpoint.health),
    shield = prey.shield,
    before = seen.events.length;
  lua('Send', hunter, prey, 100);
  lua('Take', prey, players[0]);
  const [ship] = world.shipsTaken;
  assert.ok(prey.dead && ship.player === players[0] && ship.type === prey.type);
  near(ship.health / ship.maxHealth, 0.4, 0.001, 'the hull');
  ship.hardpoints.forEach((hardpoint, index) => near(hardpoint.health, damage[index], 1, 'hardpoint ' + index));
  near(ship.shield, shield, 1, 'the shield');
  assert.equal(ship.unitName, 'Home One');
  assert.deepEqual(seen.named, ['Home One'], 'the page hears its name');
  assert.ok(seen.events.slice(before).some(([kind, data]) => kind === 'died' && data.entity === prey));
  assert.equal(players[1].pop, 0);
  run(20);
  assert.ok(!world.squads.some(squad => squad.carrier === ship), 'no fighters');

  const loaded = withScript(await again(fight));
  loaded.run(0.5);
  assert.equal(loaded.lua('Was_Loaded'), true);
  assert.equal(loaded.world.shipsTaken?.length, 1, 'a save knows it was captured');
  const { captured } = capturedShips(loaded.world);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].type, 'Calamari_Cruiser');
  assert.equal(captured[0].unitName, 'Home One', 'and under which name');
  assert.equal(captured[0].owner, players[0].factionName);
  near(captured[0].kept.hull, 0.4, 0.01, 'the damage goes with it');
  world.kill(ship, null);
  assert.deepEqual(capturedShips(world), {}, 'a captured ship that is lost later is nobody\'s');
}
{
  const { prey, lua, players, seen, world } = await raid();
  lua('Blow', prey, players[0]);
  assert.ok(prey.dead);
  assert.ok(seen.events.some(([kind, data]) => kind === 'killed' && data.unit === prey && data.killer === players[0]));
  assert.equal(world.shipsTaken, undefined);
}
{
  const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
  const { joinCaptured, checkedCaptured } = await import('../public/js/game/capturedships.js');
  const data = await loadCampaignData(),
    galaxy = startingGalaxy(data, data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE')),
    planet = galaxy.planets.find(one => one.owner && !one.background),
    kept = { hull: 0.4, points: [1, 0.5] };
  galaxy.fleets = [];
  const result = { captured: [{ type: 'Calamari_Cruiser', owner: 'Empire', kept, unitName: 'Home One' }, { type: 'No_Such_Type', owner: 'Empire' }, { type: 'Calamari_Cruiser', owner: 'Nobody' }] };
  joinCaptured(galaxy, planet, result, { lastingDamage: {} });
  const units = galaxy.fleets.flatMap(fleet => fleet.units.map(unit => [fleet.planet, fleet.owner.toUpperCase(), unit.type.name, unit.unitName, unit.kept]));
  assert.deepEqual(units, [[planet.index, 'EMPIRE', 'Calamari_Cruiser', 'Home One', kept]]);
  joinCaptured(galaxy, planet, {}, null);
  assert.equal(galaxy.fleets.length, 1);

  // what another player reports
  const roster = new Map([['0:0', { side: 1, type: db.type('Calamari_Cruiser') }]]),
    sides = ['Empire', 'Rebel'];
  const checked = checkedCaptured([{ type: 'Star_Destroyer', owner: 'Empire' }, { type: 'Calamari_Cruiser', owner: 'empire', kept: { hull: 9, points: [] }, unitName: 'x'.repeat(99) }, { type: 'Calamari_Cruiser', owner: 'Empire' }, null], roster, sides);
  assert.deepEqual(checked, [{ type: 'Calamari_Cruiser', owner: 'Empire', unitName: 'x'.repeat(60) }], 'only a ship that was there, and once');
  assert.deepEqual(checkedCaptured('nonsense', roster, sides), []);
}

// ---- the button and the bar ----
{
  const { hunter, prey, lua, host, run, seen, players } = await raid();
  const { cleanElement, cleanScreen, inputsOf, acceptedInput } = await import('../public/js/game/modescreendata.js');
  lua('Show', players[0], hunter, 12);
  run(0.2);
  const [screen] = seen.screens.values(),
    { order, mode } = screen;
  assert.equal(screen.player, 0);
  assert.deepEqual([order.text, order.prompt, order.units], ['Raid', 'Pick', [{ id: hunter.id, count: 2, ready: 12 }]]);
  const click = (target, units, player) => {
    host.modes.input(mode, order.target, [target, units], player);
    return lua('Ordered');
  };
  assert.deepEqual(click(prey.id, String(hunter.id), 0), { Target: 'CALAMARI_CRUISER', Units: 1, Player: 0 });
  assert.equal(click(prey.id, String(hunter.id), 1), undefined, 'nobody orders the ships of others');
  assert.equal(click(prey.id, String(prey.id), 0), undefined);
  assert.equal(click(99999, String(hunter.id), 0), undefined);
  const [bar] = seen.hud;
  assert.deepEqual([bar.kind, bar.unit, bar.text, bar.value, bar.parts, bar.player], ['unitbar', hunter.id, 'Going', 2, 5, 0]);

  // the same for a guest
  const { player, mode: _, ...plain } = screen,
    sent = cleanScreen(JSON.parse(JSON.stringify(plain)));
  assert.deepEqual(sent.order, order);
  const input = inputsOf(sent).get(order.target);
  assert.ok(acceptedInput(input, [prey.id, String(hunter.id)]));
  for (const wrong of [[prey.id, 'x'], [prey.id], ['x', String(hunter.id)]]) assert.ok(!acceptedInput(input, wrong), JSON.stringify(wrong));
  assert.equal(cleanElement(JSON.parse(JSON.stringify(bar))).unit, hunter.id);
}
assert.ok(map && battleResult);
console.log('ship control ok');
