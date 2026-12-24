// A battle on land and in space at once: Planetary's rules for the cases a conquest seldom reaches, the same feature in
// the hands of another mod, and what a second machine is told.
import assert from 'node:assert/strict';
import { frontRules } from './front-rules.mjs';
import { Fronts } from '../public/js/game/fronts.js';

function battle(rules, { conquest = null, me = 0, teams = [0, 1], role } = {}) {
  const seen = { ended: [], said: [], views: [], recalled: [] };
  const game = {
    world: { ready: teams.map(() => ['company']), units: [], beaten: new Set() },
    setup: conquest ? { campaign: { orbital: {}, ...conquest } } : {},
    teams, me, myTeam: teams[me], lock: {},
    message: (text, tone) => seen.said.push([text, tone]),
    end: won => seen.ended.push(won)
  };
  if (role) game.shooterNet = { role, events: [] };
  const link = {
    game, ready: true, inSpace: false, space: { message: game.message, world: { players: teams.map(id => ({ team: 'space ' + id })) } },
    companies: { recallPending: side => seen.recalled.push(side) },
    goSpace() { this.inSpace = true; seen.views.push('space'); },
    goSurface() { this.inSpace = false; seen.views.push('land'); }
  };
  rules(game);
  const fronts = new Fronts(link);
  return { game, link, fronts, seen };
}
const sides = (units = [{}]) => ({ attacker: { side: 0, units }, defender: { side: 1 } });
// A second mod beside Planetary, installed from the start as the list of modes is read once.
const files = new Map([
  ['DATA\\XML\\MODES\\RUSH.XML', '<Game_Modes><Game_Mode Name="Rush"><Text>Rush</Text><Lua_Script>Modes/Rush</Lua_Script><Fronts>Land Space</Fronts></Game_Mode></Game_Modes>'],
  ['DATA\\SCRIPTS\\MODES\\RUSH.LUA', `
    function On_Front_Decided(front, winner)
      for _, player in pairs(Battle.Get_Players()) do
        Fronts.Set_Result(player, player == winner, front .. " was enough")
      end
      Battle.End_Battle(winner)
    end`]
]);
const planetary = await frontRules({ files });

// Ships without troops decide the planet's orbit and nothing else.
for (const [winner, title, won] of [['attacker', 'Victory: orbit taken', true], ['defender', 'Defeat: space battle lost', false]]) {
  const { game, fronts, seen } = battle(planetary, { conquest: sides([]) });
  assert(fronts.startsInSpace(0) && !fronts.startsInSpace(1));
  fronts.spaceDecided({ winner });
  assert.deepEqual(seen.ended, [won]);
  assert.equal(fronts.title, title);
  assert.equal(game.landWinner, 1);
}
// A planet shot from orbit is lost to both, even one already taken.
for (const taken of [false, true]) for (const me of [0, 1]) {
  const { game, fronts, seen } = battle(planetary, { conquest: sides(), me });
  if (taken) fronts.surfaceDecided(0);
  fronts.spaceDecided({ winner: 'attacker', planetDestroyed: true });
  assert.equal(fronts.title, 'Planet destroyed');
  assert.deepEqual(seen.ended, [me === 0]);
  assert.equal(game.landWinner, 1);
}
// A story holds the victory back; the battle ends on the first step after it lets go.
{
  const { game, fronts, seen } = battle(planetary, { conquest: sides() });
  game.tacticalStory = { disableDepth: 1 };
  fronts.spaceDecided({ winner: 'attacker' });
  fronts.surfaceDecided(0);
  fronts.close();
  assert.deepEqual(seen.ended, []);
  game.tacticalStory.disableDepth = 0;
  fronts.close();
  assert.deepEqual(seen.ended, [true]);
}
// More than two teams: only the winner's allies win, and a lone player knocked out has lost that front.
{
  const { game, fronts, seen } = battle(planetary, { teams: [0, 1, 2, 0], me: 3 });
  fronts.spaceWon('space 0');
  assert.deepEqual(seen.said, [['Space battle won', 'good']]);
  game.world.beaten.add(0).add(1);
  fronts.surfaceWon(undefined);
  assert.equal(fronts.surface.side, 2);
  assert.equal(fronts.title, 'Land lost · Space won');
  assert.deepEqual(seen.ended, [false]);
}
// The other machines follow the one that decides.
{
  const host = battle(planetary, { conquest: sides(), role: 'host' }),
    client = battle(planetary, { conquest: sides(), role: 'client', me: 1 });
  client.fronts.surfaceDecided(0);
  assert.equal(client.fronts.surface, null, 'only the host decides');
  const pass = () => {
    for (const [kind, ...rest] of structuredClone(host.game.shooterNet.events.splice(0))) {
      if (kind === 'fronts') client.fronts.apply(rest[0]);
      else client.fronts.show(rest);
    }
  };
  client.link.inSpace = true;
  host.fronts.spaceDecided({ winner: 'defender' });
  pass();
  assert(client.fronts.cutOff(0) && !client.fronts.cutOff(1));
  assert(!client.fronts.canEvacuate(0) && client.fronts.canEvacuate(1));
  assert.equal(client.link.inSpace, false);
  assert.deepEqual(client.seen.said, [['Orbit is held.', 'good']]);
  assert.deepEqual(host.game.world.ready, [[], ['company']]);
  host.fronts.surfaceDecided(0);
  pass();
  assert.equal(client.fronts.won, false);
  assert.equal(client.fronts.title, 'Planet lost · Orbit held');
  assert.deepEqual(client.seen.ended, [], 'the end itself comes with its own message');
  client.fronts.apply({ surface: 'x', ending: 9 });
  assert.equal(client.fronts.title, 'Planet lost · Orbit held');
}

// Another mod's rules: the first front decides everything, and a side can be cut off from orbit at any moment.
const rush = await frontRules({ id: 'RUSH' });
{
  const { game, fronts, seen } = battle(rush);
  fronts.spaceWon('space 1');
  assert.deepEqual(seen.ended, [false]);
  assert.equal(fronts.title, 'Space was enough');
  assert.equal(game.world.winner, 1);
}
{
  // the galaxy needs both results, so a conquest goes on until the second front is decided
  const { fronts, seen, game } = battle(rush, { conquest: sides() });
  fronts.surfaceDecided(0);
  assert.deepEqual(seen.ended, []);
  fronts.setLandings(1, false);
  assert(fronts.cutOff(1));
  assert.deepEqual(game.world.ready[1], []);
  assert.throws(() => fronts.setWinner('space', 0), /space battle itself/);
  fronts.spaceDecided({ winner: 'defender' });
  assert.deepEqual(seen.ended, [false]);
}
// Without rules of its own a mode leaves the battle to the winner of the surface.
{
  const { fronts, seen } = battle(game => game);
  fronts.surfaceWon(0);
  fronts.spaceWon('space 1');
  assert.deepEqual(seen.ended, [true]);
}

const { withFrontRules, frontModes } = await import('../public/js/game/gamemodes.js');
assert.deepEqual((await frontModes()).map(mode => mode.id).sort(), ['PLANETARY', 'RUSH']);
assert.deepEqual((await withFrontRules({})).map(mode => mode.id), ['PLANETARY']);
assert.deepEqual((await withFrontRules({ frontRules: 'RUSH' })).map(mode => mode.id), ['RUSH']);
assert.deepEqual((await withFrontRules({ modes: [{ id: 'RUSH' }] })).length, 1);

// Switched off, Planetary takes Battlefront on two fronts with it; the other mod stays.
const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
const { setEmbeddedOn } = await import('../public/js/embedded.js');
const { skirmishMapRows } = await import('../public/js/game/lobby.js');
const variants = () => [...new Set(skirmishMapRows('battlefront', { space: ['S.TED'], land: ['L.TED'] }, new Map([['L.TED', 'S.TED']])).map(row => row.variant))];
assert.deepEqual(variants(), ['orbital', 'land', 'space']);
setEmbeddedOn('planetary', false);
assert.deepEqual(variants(), ['land', 'space']);
assert.deepEqual((await frontModes()).map(mode => mode.id), ['RUSH']);
assert.deepEqual((await withFrontRules({})).map(mode => mode.id), ['PLANETARY'], 'a battle set up elsewhere still has its rules');
console.log('linked fronts ok');
