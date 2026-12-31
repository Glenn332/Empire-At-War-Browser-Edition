// Sides that come and go through a portal (<Portals>, portalrules.js), in the original game: what is behind it cannot be hit,
// aimed at or run into, a ship moves slowly and ends in its place, a page that only draws the battle has the same portal
// from the first row on, however late, and a side without a row jumps as always and sends the same numbers.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
// a file of a mod beside those of the game
const MODES = 'DATA\\XML\\MODES\\MINE.XML',
  MODE = `<Game_Modes><Game_Mode Name="Mine"><Direct_Control>Yes</Direct_Control><Lua_Script>Modes/Mine</Lua_Script>
    <Battle_Effects><Portals><Portal Factions="REBEL" /></Portals></Battle_Effects></Game_Mode></Game_Modes>`;
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const wanted = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys(), MODES].filter(name => wanted.test(name))));
  }
  if (/modes[\\/]mine\.xml/i.test(decodeURIComponent(path))) return new Response(MODE);
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { readBattleEffects } = await import('../public/js/game/battleeffects.js');
const { parseXML } = await import('../public/js/xml.js');
const S = await import('../public/js/game/sim.js');
const { jumpOut } = await import('../public/js/game/shipcourse.js');
const { setDefense } = await import('../public/js/game/shipdefense.js');
const { stateOf, takeHardpointState } = await import('../public/js/game/closedtargets.js');
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js');
const { addPortals, isBehindPortal, isPartBehind, jumpNumber, portalOf, secondsToOpen, takeJump } = await import(
  '../public/js/game/portalrules.js'
);

const STEP = 1 / 30;
const portalsOf = text => {
  const root = parseXML(`<Battle_Effects>${text}</Battle_Effects>`);
  return readBattleEffects(root.child('Battle_Effects') || root).Portals;
};
assert.equal(portalsOf('<Dust />'), undefined);
const rows = portalsOf('<Portals><Portal Factions="REBEL" Rim="9" /></Portals>');
assert.deepEqual([rows[0].color, rows[0].rim], [[0.3, 0.78, 1], 0.5]);
assert(rows[0].deep[2] > rows[0].deep[0], 'the color inside goes with that of the rim');

// only a battle fought as one of its units has them, on its thread as on its page: a battle of strategy draws none
for (const [world, count] of [
  [{}, undefined],
  [{ controlRules: {} }, 1]
]) {
  await addPortals(world, { modes: [{ id: 'MINE' }] });
  assert.equal(world.portals?.length, count);
}

const nothing = new Proxy(function () {}, {
  get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nothing),
  apply: () => undefined
});
const map = await loadMap(
  [...archive.index.keys()]
    .find(name => /\\MAPS\\[^\\]*SPACE_PLANET[^\\]*KUAT[^\\]*\.TED$/i.test(name))
    .split('\\')
    .pop()
);
const types = { rebel: ['Calamari_Cruiser', 'Corellian_Corvette', 'Rebel_X-Wing_Squadron'], empire: ['Star_Destroyer'] };
const typeOf = name => db.type(name) || assert.fail(name);
const names = new Set();
for (const name of Object.values(types).flat()) S.modelsForType(typeOf(name), null, names, new Set());
await preloadModels([...names].filter(Boolean)).catch(() => {});

function battle(portals) {
  S.resetEntityIds();
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  Object.assign(world, { modelOpts: { headless: true }, artReady: () => true, onEvent() {} });
  if (portals) world.portals = portals;
  ['Rebel', 'Empire'].forEach((faction, i) =>
    world.addPlayer(new S.Player(i, world.addTeam(new S.Team(i, faction)), { color: new THREE.Color(1) }))
  );
  return world;
}
const spawned = (world, name, player, x, y, heading) => {
  const made = world.spawn(typeOf(name), world.players[player], x, y, heading);
  return made.isSquad ? made.fighters[0] : made;
};
// what the row of a unit says of its jump
const sent = world => {
  const recorder = new SpaceRecorder(world);
  recorder.write();
  return [recorder.units[12], recorder.units[1]];
};

// ---- without a row nothing changes ----
{
  const run = portals => {
    const world = battle(portals),
      ship = spawned(world, 'Star_Destroyer', 1, 100, 50, 0.4),
      track = [];
    world.startHyperspace(ship);
    for (let i = 0; i < 160; i++) {
      if (ship.hyper) world.updateHyper(ship, STEP);
      track.push(ship.x, ship.y, ship.hyper?.f ?? -1, ...sent(world));
    }
    return track;
  };
  assert.deepEqual(run(null), run(rows), 'a side without a row jumps as in a battle without portals');
}

// ---- through a portal, both ways ----
let hidden = 0,
  met = 0;
for (const name of types.rebel)
  for (const isOut of [false, true]) {
    const world = battle(rows),
      ship = spawned(world, name, 0, 300, -200, 0.7),
      what = `${name} ${isOut ? 'leaving' : 'coming'}`,
      { box } = ship.model,
      [bow, stern] = [-box.min.y * ship.scale, box.max.y * ship.scale],
      place = [ship.x, ship.y],
      aheadX = Math.cos(ship.heading),
      aheadY = Math.sin(ship.heading);
    ship.maxHealth = ship.health = 1e6;
    if (isOut) {
      jumpOut(ship);
      for (let i = 0; i < 400 && !ship.hyper; i++) world.update(STEP);
      assert(ship.hyper?.out && !ship.scriptCourse, `${what}: it goes by the portal`);
    } else world.startHyperspace(ship);
    const portal = portalOf(ship),
      pages = [];
    let last = null,
      steps = 0;
    while (ship.hyper && !ship.dead && steps++ < 700) {
      world.updateHyper(ship, STEP);
      if (!ship.hyper || ship.dead) break;
      if (!ship.hyper.shown) {
        assert.equal(
          world.meshStep(ship, ship.x - aheadX * 900, ship.y - aheadY * 900, ship.z, ship.x + aheadX * 900, ship.y + aheadY * 900, ship.z),
          -1,
          `${what}: nothing to hit yet`
        );
        continue;
      }
      if (last) {
        const gone = (ship.x - last[0]) * aheadX + (ship.y - last[1]) * aheadY;
        assert(gone > -1e-6 && gone <= Math.max(portal.pace, portal.lastPace) * STEP * 1.05, `${what}: slowly and never back (${gone})`);
      }
      last = [ship.x, ship.y];
      if (steps % 9) continue;
      // a page that hears of the jump now, with the numbers as they are sent
      const page = {
        world,
        isFighter: ship.isFighter,
        player: ship.player,
        model: ship.model,
        coll: ship.coll,
        scale: ship.scale,
        x: Math.fround(ship.x),
        y: Math.fround(ship.y),
        heading: Math.fround(ship.heading),
        hyper: { f: 0, shown: true }
      };
      takeJump(page, Math.fround(jumpNumber(ship)));
      pages.push(portalOf(page));
      assert(
        Math.hypot(pages.at(-1).x - portal.x, pages.at(-1).y - portal.y) < 0.05,
        `${what}: a page that hears of it late has the same portal`
      );
      assert(!!page.hyper.out === isOut && Math.abs(page.hyper.f - ship.hyper.f) < 1e-3);
      for (let i = 0; i <= 20; i++) {
        const along = -stern + ((bow + stern) * (i + 0.4)) / 21,
          x = ship.x + aheadX * along,
          y = ship.y + aheadY * along,
          hit = world.meshStep(ship, x, y, ship.z + 900, x, y, ship.z - 900);
        if (isBehindPortal(ship, x, y)) {
          assert.equal(hit, -1, `${what}: hit behind its portal`);
          hidden++;
        } else if (hit >= 0) met++;
      }
      for (const part of ship.hardpoints) if (isPartBehind(part)) assert(!part.targetable, `${what}: a part behind it can be aimed at`);
      assert.equal(S.inJump(ship), isBehindPortal(ship, ship.x, ship.y));
    }
    if (isOut) assert(ship.dead, `${what}: it is gone`);
    else assert(!ship.hyper && Math.hypot(ship.x - place[0], ship.y - place[1]) < 1e-6, `${what}: it ends in its place`);
    assert(Math.abs(steps * STEP - portal.seconds - (isOut ? 0 : 35 / 30)) < 0.1, `${what}: takes as long as it should (${steps * STEP})`);
  }
assert(hidden > 100 && met > 100, `enough was tried (${hidden} behind it, ${met} hits)`);

// ---- in a battle ----
{
  const world = battle(rows),
    ship = spawned(world, 'Calamari_Cruiser', 0, 0, 0, 0);
  for (const y of [-500, 500]) spawned(world, 'Star_Destroyer', 1, 900, y, 3);
  world.startHyperspace(ship);
  const addShot = world.addShot.bind(world);
  let shots = 0;
  world.addShot = shot => {
    if (shot.from === ship && ship.hyper) {
      shots++;
      const { x, y, outX, outY } = portalOf(ship);
      assert((shot.x - x) * outX + (shot.y - y) * outY > -30, 'a gun behind the portal fired');
    }
    return addShot(shot);
  };
  while (ship.hyper) {
    for (const unit of world.units) unit.health = unit.maxHealth;
    const wasShown = ship.hyper.shown;
    world.update(STEP);
    if (wasShown) assert(world.obstacles.includes(ship), 'what comes through is in the way');
  }
  assert(shots > 0, 'what is through fires');
}

// ---- hardpoints a script closes ----
// (the battle's own ship, and the same ship on a page that is told the state of each hardpoint)
{
  const world = battle(rows),
    ship = spawned(world, 'Calamari_Cruiser', 0, 0, 0, 0),
    page = spawned(battle(rows), 'Calamari_Cruiser', 0, 0, 0, 0),
    aimed = ({ hardpoints }) => hardpoints.map(({ targetable }) => targetable),
    tell = () => page.hardpoints.forEach((part, index) => takeHardpointState(part, stateOf(ship.hardpoints[index]))),
    usual = aimed(ship),
    only = usual.map((is, index) => is && index === usual.indexOf(true)),
    none = usual.map(() => false);
  assert(usual.filter(Boolean).length > 3);
  const defend = (given, wanted, what) => {
    setDefense(ship, given);
    tell();
    assert.deepEqual([aimed(ship), aimed(page)], [wanted, wanted], what);
  };
  const Targets = [usual.indexOf(true) + 1];
  defend({ Targets }, only, 'closed on every page');
  defend({ Targets: true }, usual, 'and open again');

  // closed and opened while all of it, a part of it and nothing of it is behind its portal
  for (const share of [0.02, 0.5, 0.98])
    for (const opens of [false, true]) {
      world.startHyperspace(ship);
      while (!ship.hyper.shown) world.updateHyper(ship, STEP);
      const from = ship.hyper.f,
        until = from + (S.HYPER.frames - from) * share;
      while (ship.hyper.f < until) world.updateHyper(ship, STEP);
      if (share < 0.1) assert.deepEqual(aimed(ship), none, 'all of it is behind the portal');
      setDefense(ship, { Targets });
      tell();
      assert(!aimed(ship).some((is, index) => is && !only[index]), 'closed while it comes through');
      if (opens) {
        setDefense(ship, { Targets: true });
        tell();
      }
      while (ship.hyper) world.updateHyper(ship, STEP);
      assert.deepEqual([aimed(ship), aimed(page)], opens ? [usual, usual] : [only, only], `through it, ${opens ? 'open' : 'closed'}`);
      defend({ Targets: true }, usual, 'open again once it is through');
    }
}

// ---- as they are drawn ----
{
  const { PortalView } = await import('../public/js/game/portalview.js'),
    world = battle(rows),
    ship = spawned(world, 'Calamari_Cruiser', 0, 0, 0, 0),
    view = new PortalView(new THREE.Scene()),
    frame = () => {
      view.begin(STEP);
      if (ship.hyper) view.unit(ship, false, null);
      view.end({ smoke: { add() {} } }, { add() {} }, { add() {} });
    },
    { model } = ship,
    bay = Object.assign(new THREE.Object3D(), { name: 'Recessed hangar' });
  world.startHyperspace(ship);
  // its model comes while the portal is open already
  ship.model = null;
  while (!view.portals.size) {
    world.updateHyper(ship, STEP);
    frame();
  }
  const [portal] = view.portals.values(),
    small = portal.reach;
  ship.model = model;
  frame();
  const { x, y, wide, tall } = portalOf(ship);
  assert.deepEqual([portal.x, portal.y], [x, y], 'it stands where the ship is cut');
  assert(portal.reach > small && portal.reach > Math.hypot(wide, tall), `and is as large as the ship (${portal.reach})`);

  // the bay of a ship is there again also when no picture is drawn as its jump ends
  const holder = model.flat || model.root;
  holder.add(bay);
  bay.getWorldPosition = at => at.set(x - portal.outX * 50, y - portal.outY * 50, 0);
  frame();
  assert(!bay.visible, 'behind the portal it is not drawn');
  while (ship.hyper) world.updateHyper(ship, STEP);
  frame();
  assert(bay.visible, 'the bay is not hidden for good');
  holder.remove(bay);
}

// ---- parts that glow, in WebGPU ----
{
  globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
  const { env } = await import('../public/js/gpu/env.js'),
    { families } = await import('../public/js/gpu/programs.js'),
    { lighting, programSources } = await import('../public/js/model.js');
  Object.assign(env, { programSources, lighting });
  const { VERT: vertexShader, FRAG: fragmentShader } = programSources,
    codeOf = (defines, tint) => {
      const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        defines,
        uniforms: { tint: { value: new THREE.Vector4(1, 0, 0, tint) } }
      });
      return families.find(family => family.match(material)).code(material, false);
    };
  for (const defines of [{}, { UNLIT: 1 }]) {
    const what = defines.UNLIT ? 'one that glows' : 'a lit one';
    assert(/if \(cutAway/.test(codeOf(defines, -8)), `a portal cuts ${what}`);
    assert(!/if \(cutAway/.test(codeOf(defines, 0)), `and without one nothing cuts ${what}`);
  }
}

// the pilot's view is through a little after the craft
{
  const world = battle(rows),
    craft = spawned(world, 'Rebel_X-Wing_Squadron', 0, 0, 0, 0);
  assert.equal(secondsToOpen(craft, 40), null);
  world.startHyperspace(craft.squad);
  const from = secondsToOpen(craft, 40);
  assert(from > 35 / 30 && from < 5, String(from));
  for (let i = 0; i < 30; i++) world.updateHyper(craft, STEP);
  assert(Math.abs(from - 1 - secondsToOpen(craft, 40)) < 1e-6);
}
console.log('portals ok');
process.exit(0);
