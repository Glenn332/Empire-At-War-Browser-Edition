// The scoreboard of a mod's own (scorescreen.js), who gets what on it (scoretally.js) and the battle that follows
// (nextbattle.js): ranking, places for computer pilots, assists, the choice of maps, votes, changing sides, what other
// pages may send, and the game's own screen after an error.
import assert from 'node:assert/strict';
import { Crews } from '../public/js/game/crews.js';
import { ControlRules, POINTS } from '../public/js/game/controlrules.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { NextBattle, nextSetup, variedValues } from '../public/js/game/nextbattle.js';
import { ScoreScreen } from '../public/js/game/scorescreen.js';
import { rankRows, rowsFrom, ScoreTally } from '../public/js/game/scoretally.js';
import { loadFengari } from '../public/js/lua.js';
import { SNIPPETS } from '../public/js/moddocsdata.js';

// ---- the tag ----
const modeWith = tag => readGameModes(`<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control>${tag}
  <Tweaks_Page Name="P"><Group Label="G"><Setting Name="Goal" Type="Slider" Default="0" Min="0" Max="3" Step="1" /></Group></Tweaks_Page></Game_Mode></Game_Modes>`)[0];
assert.equal(modeWith('').scoreScreen, null, 'without the tag there is none');
const mode = modeWith('<Score_Screen Countdown="30" Vary="Goal">Score_Screen/Mine</Score_Screen>');
assert.deepEqual([mode.scoreScreen.script, mode.scoreScreen.countdown, mode.scoreScreen.vary], ['Score_Screen/Mine', 30, 'Goal']);
assert.equal(modeWith('<Score_Screen>X</Score_Screen>').scoreScreen.countdown, 20);
assert.equal(POINTS.Hardpoint, 0, 'hardpoints give nothing until a mode says so');

// ---- ranking ----
const row = (name, more) => ({ name, score: 0, kills: 0, assists: 0, deaths: 0, at: 0, peer: -1, order: 0, ...more });
assert.deepEqual(
  rankRows([row('late', { score: 5, at: 9 }), row('died', { score: 5, deaths: 1 }), row('early', { score: 5, at: 2 }), row('killer', { score: 5, kills: 1 }), row('best', { score: 9 }), row('person', { peer: 0 }), row('computer')]).map(({ name }) => name),
  ['best', 'killer', 'early', 'late', 'died', 'person', 'computer']
);

// ---- who did what ----
const sides = [0, 1].map(id => ({ id, players: [] })),
  players = sides.map(team => ({ id: team.id, name: 'P' + team.id, team }));
players.forEach(player => player.team.players.push(player));
const craft = (side, more = {}) => ({ player: players[side], isFighter: true, name: 'Dart', sizeClass: 'Fighter', dead: false, ...more });
function battle() {
  const shooter = {
    state: 'fly', me: null, world: { time: 100, players }, lastBy: new Map(), controlRules: new ControlRules(), score: { kills: 0, assists: 0, deaths: 0, points: 0 },
    pad: { active: false }, keys: new Set(), sides: () => ({ ours: ['Rebels'], theirs: ['Empire'] }), screens: { label: () => 'Raid' }, unlockPointer() {}, typing: () => false,
    ended: [], endEl: null, showEnd: (...what) => shooter.ended.push(what),
    game: { human: players[0], setup: { mapFile: 'A.TED', players: [{ team: 0 }, { team: 1 }] }, modeDisplay: { values: new Map([['Kind', 'Raid']]) } }
  };
  return shooter;
}
const shooter = battle(),
  tally = new ScoreTally(shooter),
  seats = [{ peer: 0, name: 'Ann', team: sides[0] }];
shooter.controlRules.setPilotNames(0, ['One', 'Two', 'Three']);
shooter.controlRules.setPilotNames(1, ['Red', 'Blue']);
assert.deepEqual(tally.rows(seats).map(({ name }) => name), ['Ann', 'One', 'Two', 'Red', 'Blue'], 'a person takes the place of a computer pilot');
const ace = craft(0), helper = craft(0), late = craft(0), victim = craft(1);
tally.hit(victim, late);
shooter.world.time = 110;
tally.hit(victim, helper);
tally.hit(victim, ace);
tally.hit(victim, craft(1));
shooter.lastBy.set(victim, ace);
tally.lost(victim);
const sum = (rows, what, team) => rows.filter(each => each.team === team).reduce((total, each) => total + each[what], 0);
let rows = [...tally.places.get(sides[0])];
assert.deepEqual([rows.reduce((n, each) => n + each.kills, 0), rows.reduce((n, each) => n + each.assists, 0)], [1, 1], 'an old hit no longer counts');
assert.equal(sum(tally.rows([]), 'deaths', 1), 1);
assert.equal(sum(tally.rows([]), 'score', 0), POINTS.Fighter * 1.5);
assert.equal(tally.recordOf(ace).crafts, 1);
tally.lost(ace);
assert.equal(tally.recordOf(ace), null, 'the place is free again');
tally.hardpoint(helper, 100);
assert.equal(sum(tally.rows([]), 'hardpoints', 0), 1);
const joined = craft(0, { pilot: { isRemote: true, peer: 3 } });
tally.hardpoint(joined, 100);
assert.deepEqual(tally.rows([{ peer: 3, name: 'Bob', team: sides[0] }]).filter(({ peer }) => peer === 3).map(({ hardpoints, score }) => [hardpoints, score]), [[1, 100]]);
const wild = craft(0, { player: { id: -1, team: null } });
assert.equal(tally.recordFor(wild), null, 'nobody flies what belongs to nobody');

// ---- a squadron as one pilot ----
{
  const scene = battle(),
    board = new ScoreTally(scene),
    squadron = (side, more = {}) => {
      const squad = { fighters: [], ...more };
      squad.fighters = [0, 1, 2].map(() => craft(side, { squad }));
      return squad.fighters;
    };
  Object.assign(scene, { crews: new Crews(), wingmanScored: (...what) => scene.ended.push(what) });
  scene.controlRules.set('Squadron_Pilots', 1);
  scene.controlRules.setPilotNames(0, ['One', 'Two']);
  scene.controlRules.setPilotNames(1, ['Red', 'Blue']);
  const own = squadron(0),
    first = squadron(1),
    strike = squadron(1),
    lose = (victim, by) => {
      scene.lastBy.set(victim, by);
      board.lost(victim);
      victim.dead = true;
    },
    rowOf = name => board.rows([]).find(row => row.name === name);
  strike.forEach(each => scene.controlRules.unlisted.add(each));
  scene.crews.of(first[0]);
  first.forEach(each => (each.squad = { fighters: [each] }));
  lose(first[1], own[0]);
  assert.equal(rowOf('Red').deaths, 0, 'a wingman is no loss for the pilot');
  lose(first[0], own[2]);
  assert.deepEqual([rowOf('Red').deaths, rowOf('One').kills, rowOf('Two').kills], [1, 2, 0], 'the kills of a squadron are of one pilot');
  assert.notEqual(board.recordOf(first[2]), null);
  lose(first[2], own[1]);
  assert.equal(board.recordOf(first[2]), null, 'the pilot is free for the next squadron');
  lose(strike[0], own[1]);
  lose(own[2], strike[1]);
  assert.deepEqual([rowOf('One').kills, rowOf('Red').kills + rowOf('Blue').kills, rowOf('Blue').deaths], [4, 0, 0], 'a strike is nobody on the board');
  const wingman = squadron(0, { wingLead: { pilot: scene } })[0];
  lose(squadron(1)[0], wingman);
  assert.deepEqual(scene.ended.pop(), [0, 'kills', POINTS.Fighter], 'a wingman scores for the person who leads it');
}

// ---- rows of another page ----
assert.deepEqual(rowsFrom([null, { name: 'x'.repeat(99), kills: -4, score: 1e999, team: 'a' }]), [{ name: 'x'.repeat(40), team: 0, peer: -1, kills: 0, assists: 0, deaths: 0, hardpoints: 0, score: 0 }]);
assert.deepEqual([rowsFrom('no'), rowsFrom(Array(999).fill({})).length], [[], 256]);

// ---- the next battle ----
const setup = { mapFile: 'A.TED', dynamicMap: { file: 'A.TED' }, seed: 4, shooterNet: { session: {} }, restore: {}, modes: [{ id: 'A', settings: { Goal: 1, Other: 5 } }], players: [{ team: 0, peers: [1, 2] }, { team: 1 }, { team: 2 }] };
const next = nextSetup(setup, { map: 'B.TED', setting: 3 }, { swap: true, vary: 'Goal', modeId: 'A', present: new Set([2]) });
assert.deepEqual([next.mapFile, next.dynamicMap, next.seed, next.shooterNet, next.restore], ['B.TED', undefined, undefined, undefined, undefined]);
assert.deepEqual(next.players, [{ team: 1, peers: [2] }, { team: 0 }, { team: 2 }]);
assert.deepEqual([next.modes[0].settings, setup.modes[0].settings.Goal], [{ Goal: 3, Other: 5 }, 1], 'the setup of the last battle stays as it was');
assert(nextSetup(setup, { map: 'A.TED' }).dynamicMap, 'the same map keeps what belongs to it');
const goal = mode.scoreScreen.settings[0];
assert.deepEqual(variedValues(goal, 2, 3).slice().sort(), [1, 2, 3]);
assert.equal(variedValues(goal, 2, 3)[2], 2, 'the value played last comes last');
assert.deepEqual([variedValues(undefined, 1, 3), variedValues(goal, 0, 5).length], [[], 5]);

// ---- votes: the host counts, others ask ----
const fengari = await loadFengari(); // before there is a document: it loads as in a page then
globalThis.window = { innerWidth: 800, innerHeight: 600, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };
window.parent = window;
function netOf(role) {
  const sent = [];
  const net = {
    role,
    peers: new Set([1, 2]),
    cfg: { name: 'Ann' },
    names: new Map(),
    sent,
    session: {
      id: role === 'client' ? 1 : 0,
      send: (to, message) => sent.push([to, message]),
      broadcast: message => sent.push(['all', message]),
      on: () => () => {}
    }
  };
  net.party = net;
  return net;
}
function nextWith(role) {
  const own = battle();
  if (role) own.net = netOf(role);
  const battleAfter = new NextBattle(own, mode, () => {});
  battleAfter.cards = [{ map: 'B' }, { map: 'C' }, { map: 'D' }];
  battleAfter.counts = [0, 0, 0];
  return battleAfter;
}
const host = nextWith('host');
assert(host.swap && host.isHost && host.left === 30);
host.vote(0);
host.countVote(1, 2);
host.countVote(2, 1);
assert.deepEqual([host.counts, host.winner.map], [[1, 1, 1], 'B'], 'a tie goes to the first');
host.countVote(1, 1);
assert.deepEqual([host.counts, host.winner.map], [[1, 2, 0], 'C'], 'one vote for each page');
for (const bad of [9, -1, '1x', null, {}]) host.countVote(2, bad);
assert.deepEqual(host.counts, [1, 2, 0]);
host.forget(2);
assert.deepEqual(host.counts, [1, 1, 0], 'who leaves no longer votes');
host.swapSides();
assert.equal(host.net.sent.at(-1)[1].s, false);
const guest = nextWith('client');
guest.vote(1);
guest.swapSides();
guest.launch();
assert.deepEqual([guest.net.sent, guest.started, guest.swap, guest.counts], [[[0, { k: 'ss-vote', i: 1 }]], false, true, [0, 0, 0]], 'another page only asks');
guest.take = cards => (guest.cards = cards);
assert(guest.receive({ k: 'ss-next', c: [{ map: 'Z' }, { map: 5 }, null], n: [2, 'x'], s: false, l: 12 }));
assert.deepEqual([guest.cards, guest.counts, guest.swap, guest.left], [[{ map: 'Z' }], [2, 0], false, 12]);
assert.equal(guest.receive({ k: 'other' }), false);
const alone = nextWith();
assert(!alone.swap && alone.canChoose);
alone.game.setup.campaign = {};
alone.launch();
alone.playAgain();
assert.equal(alone.started, false, 'a battle of a campaign has no next one');

// ---- the seats a game keeps on offer change sides with the players ----
const offered = [{ player: 0, team: 1, faction: 'REBEL' }, { player: 1, team: 2, faction: 'EMPIRE' }];
host.game.setup.teamFactions = ['REBEL', 'EMPIRE'];
host.seatsOf({ seats: offered }, true, { map: 'C' });
assert.deepEqual(offered, [{ player: 0, team: 2, faction: 'EMPIRE' }, { player: 1, team: 1, faction: 'REBEL' }]);

// ---- the screen ----
const texts = [];
globalThis.document = {
  body: { append() {} },
  createElement: () => {
    const own = { style: {}, remove() {} },
      context = { canvas: own, measureText: text => ({ width: text.length }), fillText: text => texts.push(text), getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) };
    own.getContext = () => new Proxy(context, { get: (target, name) => (name in target ? target[name] : () => ({ addColorStop() {} })) });
    return own;
  }
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
const warnings = [];
console.warn = text => warnings.push(String(text));
function screenWith(code, own = battle()) {
  const screen = new ScoreScreen(own, mode, 'MINE', fengari, new Map([['MINE', code]]));
  screen.next.open = () => {}; // the maps of the game are not here
  return screen;
}
const example = screenWith(SNIPPETS['score-screen'].code);
example.shooter.keys.add('Scoreboard');
example.frame();
assert(texts.includes('Scores') && example.canvas.style.display === 'block');
example.shooter.keys.clear();
example.frame();
assert.equal(example.canvas.style.display, 'none', 'only while the key is held');
example.next.cards = [{ map: 'B' }, { map: 'C' }];
example.next.counts = [0, 0];
example.open(true, null);
assert.deepEqual([warnings, texts.includes('Victory'), example.shooter.endEl === example.canvas], [[], true, true]);
example.shooter.world.time = 999;
example.shooter.game.modeDisplay.values.set('Kind', 'Later');
assert.deepEqual([example.state().Time, example.object().Get_Value('Kind')], [100, 'Raid'], 'what happens behind the screen no longer counts');
example.canvas.onpointerdown({ button: 0, clientX: 600, clientY: 300 });
assert.deepEqual([example.next.mine, example.next.counts], [1, [0, 1]]);
example.dispose();

const live = screenWith('function Draw_Scores(Pen) end');
live.object().Vote(1);
live.object().Launch();
live.object().Leave();
assert.deepEqual([live.next.mine, live.next.started], [-1, false], 'nothing can be chosen during the battle');

const broken = screenWith('function Draw_Result(Pen) Pen.No_Such_Thing() end');
broken.open(false, 'after');
assert.deepEqual([broken.runs, broken.isOpen, broken.shooter.endEl, broken.shooter.ended], [false, false, null, [[false, 'after']]], 'the screen of the game after an error');
assert.equal(warnings.length, 1);

// ---- a player who leaves before the end can still keep what they did ----
const keeper = `function On_Left(is_won)
  Score_Screen.Save('left', tostring(is_won) .. ' ' .. Score_Screen.Get_Record().Shots)
end
function Draw_Result(Pen) end`,
  store = new Map();
globalThis.localStorage = { getItem: name => store.get(name) ?? null, setItem: (name, text) => store.set(name, text) };
const leaver = screenWith(keeper, Object.assign(battle(), { ownRecord: { Shots: 7 } }));
leaver.dispose();
assert.equal(leaver.object().Load('left'), 'nil 7');
leaver.object().Save('left', undefined);
leaver.dispose();
assert.equal(leaver.object().Load('left'), undefined, 'once');
const decided = screenWith(keeper, Object.assign(battle(), { ownRecord: { Shots: 8 }, hasWon: true }));
decided.onLeave();
assert.equal(decided.object().Load('left'), 'true 8', 'the page is closed after the battle was decided');
decided.object().Save('left', undefined);
const stayed = screenWith(keeper);
stayed.open(true, null);
stayed.dispose();
assert.equal(stayed.object().Load('left'), undefined, 'not after the result');

// ---- a page that joined shows what the host sent ----
const own = battle();
own.net = netOf('client');
own.game.netClient = true;
const page = screenWith('function Draw_Scores(Pen) end', own);
assert.equal(page.tally, null);
assert(page.receive({ k: 'ss-score', r: [{ name: 'Ann', team: 0, peer: 0, kills: 2 }, { name: 'Bob', team: 0, peer: 1 }] }));
assert.deepEqual(page.pilots().map(pilot => [pilot.Name, pilot.Is_You, pilot.Is_Own_Side, pilot.Kills]), [['Ann', false, true, 2], ['Bob', true, true, 0]]);
console.log('score screen ok');
