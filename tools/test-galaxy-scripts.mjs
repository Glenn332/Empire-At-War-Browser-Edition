// The scripts mods have for the galaxy map: what they hear, their screens, settings and money, and their way through a
// save, also when the mod is gone, new or broken. The campaign's own story goes on in each case.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
const example = file => readFileSync(new URL('../public/example-mods/spoils_of_war/' + file, import.meta.url), 'utf8');
const XML = 'Data/XML/ModScripts/Spoils_Of_War.xml',
  LUA = 'Data/Scripts/Mods/Spoils_Of_War.lua';
const listener = `
  heard = {}
  local waited = 0
  local function note(text) table.insert(heard, text) end
  function Definitions() ServiceRate = 2 end
  function On_Galaxy_Start() note("start") Create_Thread("Wait") end
  function On_Galaxy_Loaded() note("loaded " .. waited) end
  function Wait() while true do waited = waited + 1 coroutine.yield(true) end end
  function On_Update(elapsed) note("update " .. elapsed) end
  function On_New_Cycle(cycle) note("cycle " .. cycle) end
  function On_Unit_Built(what, player, planet) note("built " .. what.Get_Type().Get_Name() .. " " .. player.Get_Faction_Name()) end
  function On_Unit_Killed(unit, killer, planet) note("killed " .. unit.Get_Type().Get_Name() .. " " .. killer.Get_Faction_Name()) end
  function On_Fleet_Arrived(planet, player, units) note("fleet " .. planet.Get_Type().Get_Name() .. " " .. player.Get_Faction_Name() .. " " .. table.getn(units)) end
  function On_Battle_Decided(planet, winner, loser, front) note("battle " .. front .. " " .. winner.Get_Faction_Name() .. " " .. loser.Get_Faction_Name()) end
  function On_Planet_Captured(planet, player, former)
    note("captured " .. planet.Get_Type().Get_Name() .. " " .. player.Get_Faction_Name() .. " " .. former.Get_Faction_Name())
    if again then again = nil planet.Change_Owner(former) end
  end
`;
const page = name => `<Mod_Scripts><Mod_Script Name="${name}"><Galaxy_Script>Mods/${name}</Galaxy_Script></Mod_Script></Mod_Scripts>`;
const SPOILS = { [XML]: example(XML), [LUA]: example(LUA) };
const LISTENER = { 'Data/XML/ModScripts/Listener.xml': page('Listener'), 'Data/Scripts/Mods/Listener.lua': listener };
const added = new Map();
const install = (...mods) => {
  added.clear();
  for (const mod of mods) for (const [file, text] of Object.entries(mod)) added.set(file.replace(/\//g, '\\').toUpperCase(), text);
};
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...added.keys(), ...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const file = decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]),
    own = added.get(file.replace(/\//g, '\\').toUpperCase());
  if (own !== undefined) return new Response(own);
  const key = archive.resolve(file),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };

const { loadGameData, db } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, snapshotGalaxy, applyGalaxy } = await import('../public/js/game/galaxy.js');
const { stepVisibility } = await import('../public/js/game/galacticfog.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { readModScripts, storeSetting } = await import('../public/js/game/gamemodes.js');
const { GalaxyScripts } = await import('../public/js/game/galaxyscripts.js');
const data = await loadCampaignData(),
  campaign = data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE');

// The files are read once a visit, so every set of mods gets a list of its own through the same reader.
async function play(mods, { restore, setup = {} } = {}) {
  install(...mods);
  const galaxy = startingGalaxy(data, campaign);
  if (restore) applyGalaxy(galaxy, restore);
  stepVisibility(galaxy, galaxy.active);
  const shown = new Map(),
    game = {
      galaxy,
      galactic: true,
      me: galaxy.active,
      setup: restore ? { restore: true, ...setup } : setup,
      hud: [],
      messages: [],
      scriptUI: { visibility() {}, enable() {}, text() {}, icon() {}, click() {} },
      neutralizePopup: { open() {}, close() {} },
      onLoadCampaign() {},
      showStoryDialog() {},
      showScreenText() {},
      message: (...values) => game.messages.push(values),
      modeHud: elements => (game.hud = elements),
      modeMessage: (text, player) => (player === undefined || player === String(game.me).toUpperCase()) && game.messages.push([text]),
      modeScreen(mode, id, screen, player) {
        const own = shown.get(id.split('\n')[0]);
        if (screen) shown.set(id.split('\n')[0], { id, mode, player, ...screen });
        else if (own?.id === id) shown.delete(id.split('\n')[0]);
      },
      audio: { speech: { replace() {}, stopActive() {} } },
      movies: { play() {}, stop() {} }
    };
  const host = await GalacticStoryHost.create(game, { modScripts: scriptsOf(mods) });
  host.mods?.begin();
  const press = index => {
    const screen = shown.get('Spoils');
    host.mods.input(screen.mode, index < 0 ? screen.close : screen.children[index].click, [], screen.player);
  };
  const planet = name => galaxy.planets.find(candidate => candidate.name.toUpperCase() === name);
  const capture = (name, owner) => {
    host.planet(planet(name)).Change_Owner(host.player(owner));
    host.mods.deliver();
  };
  return { game, galaxy, host, shown, press, planet, capture, credits: () => galaxy.players.find(player => player.faction === game.me).credits };
}
const scriptsOf = mods => mods.flatMap(mod => Object.entries(mod).filter(([file]) => file.endsWith('.xml')).flatMap(([, text]) => readModScripts(text)));
const save = ({ galaxy }) => JSON.parse(JSON.stringify(snapshotGalaxy(galaxy)));
const story = ({ host }) => host.instances.map(inst => inst.name + ':' + inst.state);
const enemy = 'Rebel';

// ---- the example: a captured planet pays, and tribute comes in while it is held ----
const first = await play([SPOILS]);
const mine = first.game.me,
  [one, two, three] = first.galaxy.planets.filter(planet => !planet.background && planet.owner !== mine).map(planet => planet.name.toUpperCase());
first.capture(one, mine);
let before = first.credits();
assert(first.shown.get('Spoils').title.endsWith(' is yours'));
first.press(1);
assert.equal(first.credits() - before, 1500);
assert.equal(first.shown.size, 0);
storeSetting({ mode: 'SCRIPT-SPOILS_OF_WAR', name: 'Tribute' }, 200);
for (const inst of first.host.mods.running) inst.settingsAt = -Infinity;
first.capture(two, mine);
first.capture(three, mine);
first.press(2);
assert(first.shown.get('Spoils'), 'the next planet is asked about');
assert.equal(first.game.hud[0].text, 'Tribute 200 each cycle');
before = first.credits();
first.galaxy.fiscal = { cycle: 1, previous: 0, next: 1e9 };
first.host.mods.update(0.1);
assert.equal(first.credits() - before, 200);
assert.deepEqual(first.host.report().errors, {});

// a save keeps the tribute, the HUD and the planet still to decide about
const saved = save(first);
const second = await play([SPOILS], { restore: saved });
assert.deepEqual(second.host.report().errors, {});
assert(!second.host.suspended);
assert.deepEqual(story(second), story(first));
assert.equal(second.game.hud[0].text, 'Tribute 200 each cycle');
before = second.credits();
second.press(-1);
assert.equal(second.credits() - before, 1500, 'closing the panel takes the credits');
second.capture(two, enemy);
assert.deepEqual(second.game.hud, [], 'a lost planet pays no more');

// ---- a mod that is gone, new to a save, or broken ----
const without = await play([], { restore: saved });
assert.equal(without.host.mods, null);
assert.deepEqual(without.host.report().errors, {});
assert.deepEqual(story(without), story(first));
const fresh = await play([SPOILS, LISTENER], { restore: save(without) });
assert.deepEqual(fresh.game.hud, []);
assert.deepEqual(fresh.host.mods.running.map(inst => inst.state), ['run', 'run']);
const unreadable = structuredClone(saved);
unreadable.storyLua.mods[0].lua = { nodes: 'x' };
const again = await play([SPOILS], { restore: unreadable });
assert.deepEqual(story(again), story(first), 'the story does not depend on what a mod saved');
assert.equal(again.host.mods.running[0].state, 'run');
const broken = await play([{ 'Data/XML/ModScripts/Broken.xml': page('Broken'), 'Data/Scripts/Mods/Broken.lua': 'function On_Galaxy_Start( end' }, SPOILS]);
assert.deepEqual(broken.host.mods.running.map(inst => inst.state), ['over', 'run']);
assert(save(broken).storyLua, 'the conquest can still be saved');

// ---- in multiplayer the host's machine runs the scripts, and each player gets their own planets ----
assert.equal((await play([SPOILS], { setup: { net: { me: 1 } } })).host.mods, null, 'another player runs none');
const shared = await play([SPOILS], { setup: { net: { me: 0 } } }),
  purse = faction => shared.galaxy.players.find(player => player.faction.toUpperCase() === faction.toUpperCase()).credits;
shared.game.isHuman = faction => [mine, enemy].some(human => human.toUpperCase() === String(faction).toUpperCase());
const theirs = shared.galaxy.planets.find(planet => !planet.background && planet.owner !== enemy).name.toUpperCase();
shared.capture(theirs, enemy);
assert.equal(shared.shown.get('Spoils').player, 'REBEL');
const purses = [purse(enemy), purse(mine)];
shared.press(1);
assert.deepEqual([purse(enemy) - purses[0], purse(mine) - purses[1]], [1500, 0], 'the reward goes to the player who clicked');
shared.capture(one, enemy);
shared.press(2);
assert.deepEqual(shared.game.hud.map(element => [element.player, element.text]), [['REBEL', 'Tribute 200 each cycle']]);
assert.deepEqual(shared.host.report().errors, {});

// ---- everything a script hears of ----
const third = await play([LISTENER]);
const { host, galaxy } = third,
  [inst] = host.mods.running,
  read = () => host.vm.read(inst.env, 'heard');
const names = () => {
  const list = read();
  return Array.isArray(list) ? list : Object.values(list);
};
host.mods.update(1);
host.mods.update(1.5);
assert.deepEqual(names(), ['start', 'update 2.5']);
const fleet = galaxy.fleets.find(candidate => candidate.owner === mine && candidate.units.length),
  at = galaxy.planets[fleet.planet];
host.fleetEntered(fleet, at);
host.battleFinished(at, [mine, enemy], [], 1, true);
host.combatDeath(fleet.units[0], at, mine, enemy, false);
assert.equal(names().length, 2, 'told once the step is over');
host.mods.deliver();
assert.deepEqual(names().slice(2), [
  `fleet ${at.name.toUpperCase()} EMPIRE ${fleet.units.length}`,
  'battle Space REBEL EMPIRE',
  `killed ${fleet.units[0].type.name.toUpperCase()} REBEL`
]);
// what a script does in answer is told in the next round, so two scripts cannot answer each other for ever
host.vm.set(inst.env, 'again', true);
third.capture(one, mine);
const former = first.host.ownerPlayer(startingGalaxy(data, campaign).planets.find(planet => planet.name.toUpperCase() === one).owner).Get_Faction_Name();
assert.deepEqual(names().slice(5), [`captured ${one} EMPIRE ${former}`]);
host.mods.deliver();
assert.deepEqual(names().slice(6), [`captured ${one} ${former} EMPIRE`]);
// its thread goes on where it was after a save
const fourth = await play([LISTENER], { restore: save(third) });
const [kept4] = fourth.host.mods.running;
assert.equal(fourth.host.vm.read(kept4.env, 'heard')[7], 'loaded 1');
fourth.host.mods.update(2);
assert.equal(kept4.threads.length, 1);
assert.deepEqual(fourth.host.report().errors, {});

// ---- the functions of Galaxy ----
const { Galaxy } = inst.extraValues,
  empire = host.player(mine);
assert.equal(Galaxy.Get_Planets().length, galaxy.planets.filter(planet => !planet.background).length);
assert(Galaxy.Get_Planets(empire).every(planet => planet.Get_Owner() === empire));
assert.equal(Galaxy.Get_Players().length, galaxy.players.length);
assert(Galaxy.Get_Income(empire) > 0);
assert.equal(typeof Galaxy.Get_Income(host.planet(at)), 'number');
assert.equal(Galaxy.Get_Planet_Name(host.planet(at)), db.t(at.type.str('Text_ID')));
assert(Galaxy.Get_Units(host.planet(at), empire).every(unit => unit.Get_Owner() === empire));
{
  // where a fleet goes, and how far a planet is
  const own = third.game.galaxy.fleets.find(candidate => candidate.owner === mine && !candidate.leg && candidate.units.length),
    from = third.game.galaxy.planets[own.planet],
    ship = Galaxy.Get_Units(host.planet(from), empire).find(unit => own.units.includes(unit.__object?.record || unit.__object)),
    next = third.game.galaxy.planets[third.game.galaxy.links[from.index][0].to];
  assert.equal(Galaxy.Get_Destination(ship), undefined);
  assert.equal(Galaxy.Get_Jumps(ship, host.planet(from)), 0);
  assert.equal(Galaxy.Get_Jumps(ship, host.planet(next)), 1);
  Object.assign(own, { leg: { a: from.index, b: next.index }, dest: next.index });
  assert.equal(Galaxy.Get_Destination(ship), host.planet(next));
  assert.equal(Galaxy.Get_Jumps(ship, host.planet(from)), undefined);
  own.leg = null;
}
Galaxy.Message('for the enemy', host.player(enemy));
Galaxy.Message('good news', empire, true);
assert.deepEqual(third.game.messages.map(([text]) => text), ['good news']);

// ---- who fought, and what a computer player builds ----
const ADVISER = {
  'Data/XML/ModScripts/Adviser.xml': page('Adviser'),
  'Data/Scripts/Mods/Adviser.lua': `
    fought = {}
    function On_Galaxy_Start()
      Types.Make({ Name = "OWN_ACCLAMATOR", Based_On = Types.Find("Acclamator_Assault_Ship"), Tags = { Max_Speed = 9 } })
    end
    function On_Battle_Decided(planet, winner, loser, front, ships)
      for _, ship in ipairs(ships or {}) do
        table.insert(fought, ship.Type.Get_Name() .. " " .. ship.Owner.Get_Faction_Name() .. " " .. tostring(ship.Lost))
      end
    end
    function On_Computer_Order(player, type, planet)
      if type.Get_Name() == "ACCLAMATOR_ASSAULT_SHIP" then return Types.Find("OWN_ACCLAMATOR") end
      if type.Get_Name() == "TARTAN_PATROL_CRUISER" then return Types.Find("ACCLAMATOR_ASSAULT_SHIP") end
    end
  `
};
const { foughtBattle, resolvedBattle } = await import('../public/js/game/battlereport.js');
const { GalacticPlanning } = await import('../public/js/game/galacticplanning.js');
const { availableUnits } = await import('../public/js/game/galacticproduction.js');
const advised = await play([ADVISER]);
assert.deepEqual([...advised.host.errors], []);
const acclamator = db.type('Acclamator_Assault_Ship'),
  tartan = db.type('Tartan_Patrol_Cruiser'),
  own = db.type('OWN_ACCLAMATOR'),
  imperial = advised.galaxy.players.find(player => /empire/i.test(player.faction)).faction,
  yard = advised.galaxy.planets.find(planet => planet.owner === imperial && availableUnits(advised.galaxy, planet.index, imperial, 'space').includes(own)),
  ordered = (planet, type) => GalacticPlanning.prototype.orderedType.call({ game: advised.game }, planet, type);
assert.ok(own && yard);
assert.equal(ordered(yard, acclamator), own);
assert.equal(ordered(yard, tartan), tartan, 'only a type made from the one the plan asks for');
const noYard = advised.galaxy.planets.find(planet => planet.owner !== imperial && !planet.background);
assert.equal(ordered(noYard, acclamator), acclamator, 'not where it cannot be built');
const over = { planet: 0, sides: [imperial, enemy], alive: ['a'] },
  records = [{ type: own }, { type: tartan }, { type: acclamator }],
  ids = new Map([[records[0], 'a'], [records[1], 'b']]),
  field = { fleets: [{ planet: 0, owner: imperial, units: records }, { planet: 1, owner: imperial, units: [{ type: own }] }] },
  report = foughtBattle(field, over, record => ids.get(record));
assert.deepEqual(report.map(ship => [ship.type.name, ship.owner, ship.lost]), [['OWN_ACCLAMATOR', imperial, false], [tartan.name, imperial, true]], 'only who was in it');
const row = { record: records[0], type: own, owner: imperial },
  station = { type: acclamator, owner: imperial, station: true };
assert.deepEqual(resolvedBattle([[row, station]], { sides: [{ alive: new Set() }] }), [{ type: own, owner: imperial, lost: true }]);
advised.host.battleFinished(yard, [imperial, enemy], [], 1, true, null, report);
advised.host.mods.deliver();
const listed = advised.host.vm.read(advised.host.mods.running[0].env, 'fought');
assert.deepEqual(Object.values(listed), ['OWN_ACCLAMATOR EMPIRE false', 'TARTAN_PATROL_CRUISER EMPIRE true']);
assert.deepEqual(advised.host.report().errors, {});

console.log('galaxy scripts ok');
