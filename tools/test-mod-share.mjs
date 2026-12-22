// A multiplayer game with mod scripts: the host runs them, every player sees what is meant for them, and what a player
// clicks reaches the script as theirs. Nothing a machine sends can use a screen it was not shown.
import assert from 'node:assert/strict';
import { ModShare, modePage, shareOf } from '../public/js/game/modshare.js';
import { viewerOf } from '../public/js/game/modehud.js';
import { ScriptDisplay } from '../public/js/game/scriptdisplay.js';
import { LuaRef } from '../public/js/lua.js';

const wire = message => JSON.parse(JSON.stringify(message));
const settle = () => new Promise(done => setTimeout(done, 130));

// A page with the parts that draw replaced by lists.
function pageOf(me) {
  const page = { galactic: true, me, hud: [], screens: new Map(), lines: [], clicked: [], ...modePage };
  page.modeDisplay = { show: elements => (page.hud = elements) };
  page.modeScreens = { show: (mode, id, data) => (data ? page.screens.set(id.split('\n')[0], { mode, id, ...data }) : page.screens.delete(id.split('\n')[0])) };
  page.showModeLine = (text, good) => page.lines.push([text, good]);
  page.runModeInput = (...click) => page.clicked.push(click);
  return page;
}

const seats = { 1: 'REBEL', 2: 'EMPIRE' },
  host = pageOf('Empire'),
  guests = { 1: pageOf('Rebel'), 2: pageOf('Empire'), 3: pageOf('') };
let sent = 0;
shareOf(host).connect({
  host: true,
  seat: peer => seats[peer],
  send: (peer, message) => {
    sent++;
    assert(shareOf(guests[peer]).receive(0, wire(message)));
  }
});
for (const [peer, page] of Object.entries(guests))
  shareOf(page).connect({ host: false, seat: () => undefined, send: (to, message) => shareOf(host).receive(+peer, wire(message)) });

// what a script says goes through the same objects as in a game
const players = { REBEL: { id: 'REBEL' }, EMPIRE: { id: 'EMPIRE' } };
const display = new ScriptDisplay({ at: where => where, playerId: player => player?.id, absent: () => undefined, user: () => undefined }),
  inst = { mode: { id: 'SCRIPT-X' }, ...ScriptDisplay.fields() },
  { HUD, Screen } = display.objects(inst);
const fn = () => Object.create(LuaRef.prototype);
const flush = async () => {
  display.flush(host, [inst]);
  await settle();
};

HUD.Text('all', 'For everyone', 0.5, 0.1);
HUD.Text('own', 'Rebels only', 0.5, 0.2, { Player: players.REBEL });
Screen.Show('Ask', { Player: players.REBEL, Title: 'Rebel', 1: { Type: 'Button', Text: 'Yes', Value: 7, On_Click: fn() } });
Screen.Show('Ask', { Player: players.EMPIRE, Title: 'Empire', 1: { Type: 'Choice', Options: ['a', 'b'], On_Change: fn() } });
await flush();
assert.equal(sent, 0, 'nobody listens yet');
const texts = page => page.hud.map(element => element.text).filter(Boolean);
assert.equal(host.screens.get('Ask').title, 'Empire');

// a player who joins gets all of it at once
for (const peer of [1, 2, 3]) shareOf(host).join(peer);
assert.deepEqual([texts(guests[1]), texts(guests[2]), texts(guests[3])], [['For everyone', 'Rebels only'], ['For everyone'], ['For everyone']]);
assert.deepEqual([guests[1].screens.get('Ask').title, guests[2].screens.get('Ask').title, guests[3].screens.size], ['Rebel', 'Empire', 0]);
shareOf(host).join(1);
assert.equal(sent, 3);

// then only what changes, to those it concerns
HUD.Text('own', 'Rebels again', 0.5, 0.2, { Player: players.REBEL });
await flush();
assert.equal(sent, 4);
assert.deepEqual(texts(guests[1]), ['For everyone', 'Rebels again']);
for (let step = 0; step < 50; step++) {
  HUD.Text('all', 'Step ' + step, 0.5, 0.1);
  display.flush(host, [inst]);
}
await settle();
assert(sent <= 4 + 2 * 3, `fifty changes at once are ${sent - 4} messages`);
assert.equal(texts(guests[3])[0], 'Step 49');

// a click comes back as the player's own
const button = guests[1].screens.get('Ask').children[0],
  choice = guests[2].screens.get('Ask').children[0];
guests[1].modeInput('SCRIPT-X', button.click, [7, false]);
assert.deepEqual(host.clicked, [['SCRIPT-X', button.click, [7, false], 'REBEL']]);
guests[2].modeInput('SCRIPT-X', choice.change, ['b']);
assert.equal(host.clicked.at(-1)[3], 'EMPIRE');
host.modeInput('SCRIPT-X', choice.change, ['a']);
assert.equal(host.clicked.at(-1)[3], 'EMPIRE');
// and what a page could not have sent is ignored
const accepted = host.clicked.length;
guests[2].modeInput('SCRIPT-X', button.click, [7]);
guests[3].modeInput('SCRIPT-X', button.click, [7]);
guests[1].modeInput('SCRIPT-X', button.click, [8]);
guests[1].modeInput('SCRIPT-Y', button.click, [7]);
guests[1].modeInput('SCRIPT-X', 999, [7]);
guests[1].modeInput('SCRIPT-X', button.click, 'x');
guests[2].modeInput('SCRIPT-X', choice.change, ['c']);
guests[2].modeInput('SCRIPT-X', choice.change, [{ a: 1 }]);
Screen.Show('Ship', {
  Frame: 'Window',
  Player: players.EMPIRE,
  1: { Type: 'Slider', Low: 0, High: 5, Step: 1, Value: 2, On_Change: fn() },
  2: { Type: 'Model', Object: 'STAR_DESTROYER', Points: [{ Value: 'slot 1', X: 1, Y: 2, Z: 3, Color: '#ffffff' }], On_Click: fn(), On_Place: fn() }
});
await flush();
const [slider, model] = guests[2].screens.get('Ship').children;
assert.deepEqual([slider.high, model.object, model.points[0].y], [5, 'STAR_DESTROYER', 2]);
for (const values of [[slider.change, [9]], [slider.change, ['2']], [model.click, ['slot 2']], [model.place, ['x', 1, 2]], [model.place, [1, 'y', 2]]]) guests[2].modeInput('SCRIPT-X', ...values);
assert.equal(host.clicked.length, accepted);
for (const values of [[slider.change, [3]], [model.click, ['slot 1', true]], [model.place, [1.5, 2, 3]]]) guests[2].modeInput('SCRIPT-X', ...values);
assert.equal(host.clicked.splice(accepted).length, 3);
Screen.Hide('Ship');
await flush();
for (const message of [null, {}, { k: 'modShow', hud: [] }, { k: 'mode-ui' }]) assert.equal(shareOf(host).receive(1, message), false);
assert.equal(host.clicked.length, accepted);
for (let click = 0; click < 200; click++) guests[1].modeInput('SCRIPT-X', button.click, [7]);
assert(host.clicked.length - accepted < 30, 'a flood of clicks is cut off');

// taking things away
Screen.Hide('Ask', players.REBEL);
HUD.Remove('own');
await flush();
assert.deepEqual([guests[1].screens.size, guests[2].screens.size, texts(guests[1]).length], [0, 1, 1]);
Screen.Hide('Ask');
await flush();
assert.deepEqual([guests[2].screens.size, host.screens.size], [0, 0]);

// lines
host.modeMessage('All');
host.modeMessage('One', 'REBEL', true);
assert.deepEqual([host.lines, guests[1].lines, guests[2].lines], [[['All', undefined]], [['All', undefined], ['One', true]], [['All', undefined]]]);

// a player who left hears nothing more, and a closed game sends nothing
shareOf(host).leave(1);
host.modeMessage('Late');
assert.equal(guests[1].lines.length, 2);
shareOf(host).dispose();
host.modeMessage('Closed');
assert.equal(guests[2].lines.length, 2);

// what a host sends is only drawn when it is a screen or a HUD element
const page = pageOf('Rebel'),
  share = shareOf(page);
share.connect({ host: false, seat() {}, send() {} });
assert(share.receive(0, { k: 'modShow', hud: [['a', { kind: 'script', x: 0, y: 0 }], ['b', { kind: 'text', x: 'no', y: 0 }], 4, ['c', { kind: 'text', id: 'c', owner: 'o', x: 0, y: 0, text: 'ok', color: 'red;position:fixed' }]] }));
assert.deepEqual(page.hud.map(element => [element.text, element.color]), [['ok', undefined]]);
assert(share.receive(0, { k: 'modShow', screens: [['m', 's', { frame: 'moon', children: [{ kind: 'moon' }, { kind: 'text', text: { a: 1 } }, { kind: 'row', children: 'x' }, null] }], 7] }));
assert.deepEqual([page.screens.get('s').frame, page.screens.get('s').children.map(child => child.kind)], ['pane', ['text', 'row']]);
let nested = { kind: 'text', text: 'deep' };
for (let depth = 0; depth < 5000; depth++) nested = { kind: 'row', children: [nested] };
assert(share.receive(0, { k: 'modShow', screens: [['m', 'deep', { children: [nested] }]] }));

// how each kind of game names the player at its machine
assert.deepEqual([viewerOf({ galactic: true, me: 'Rebel' }), viewerOf({ landBattle: true, me: 1, human: { name: 'x' } }), viewerOf({ human: { id: 2 }, world: {} })], ['REBEL', 1, 2]);

// a single-player game has no one to send to
const alone = pageOf('Empire');
alone.modeHud([{ owner: 'o', kind: 'text', id: 'a', text: 'Hi' }]);
alone.modeScreen('m', 's', { children: [] }, 'REBEL');
assert.deepEqual([alone.hud.length, alone.screens.size], [1, 0], 'a screen for another player is not shown');
assert(new ModShare(alone).receive(0, { k: 'modShow' }) === false);
console.log('mod scripts in multiplayer ok');
