// A multiplayer game with mod scripts: the host runs them, every player sees what is meant for them, and what a player
// clicks reaches the script as theirs. Nothing a machine sends can use a screen it was not shown.
import assert from 'node:assert/strict';
import { modePage } from '../public/js/game/modepage.js';
import { ModShare, shareOf } from '../public/js/game/modshare.js';
import { cleanScreen, packScreen } from '../public/js/game/modescreendata.js';
import { viewerOf } from '../public/js/game/modehud.js';
import { ScriptDisplay } from '../public/js/game/scriptdisplay.js';
import { LuaRef } from '../public/js/lua.js';

const wire = message => JSON.parse(JSON.stringify(message));
const settle = () => new Promise(done => setTimeout(done, 130));

// A page with the parts that draw replaced by lists.
function pageOf(me, localPid) {
  const page = { galactic: true, me, localPid, hud: [], screens: new Map(), lines: [], clicked: [], ...modePage };
  page.modeDisplay = { show: elements => (page.hud = elements) };
  page.modeScreens = {
    show(mode, id, data) {
      const [name] = id.split('\n');
      if (data) page.screens.set(name, { mode, id, ...data });
      else if (page.screens.get(name)?.id === id) page.screens.delete(name);
    }
  };
  page.showModeLine = (text, good) => page.lines.push([text, good]);
  page.runModeInput = (...click) => page.clicked.push(click);
  return page;
}

// the host and the second guest play the Empire together
const seats = { 1: 'REBEL', 2: 'EMPIRE' },
  host = pageOf('Empire', 0),
  guests = { 1: pageOf('Rebel'), 2: pageOf('Empire'), 3: pageOf('') };
let sent = 0;
shareOf(host).connect({
  host: true,
  seat: peer => seats[peer],
  person: peer => +peer,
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

// a text that is too long for another page: the one who writes the script hears of it, once
{
  const { warn } = console,
    said = [];
  console.warn = text => said.push(text);
  const long = new ScriptDisplay({ at: where => where, playerId: () => undefined, absent: () => undefined, user: () => undefined }),
    own = { mode: { id: 'SCRIPT-Y' }, ...ScriptDisplay.fields() },
    { HUD: hud } = long.objects(own);
  hud.Set_Value('land', 'a'.repeat(4000));
  assert.equal(said.length, 0);
  hud.Set_Value('land', 'a'.repeat(4001));
  hud.Set_Value('land', 'b'.repeat(4001));
  console.warn = warn;
  assert.deepEqual(said, ['HUD: the text of land has 4001 letters. Players who joined get the first 4000.']);
  assert.equal([...own.hud.values()][0].text.length, 4001, 'this page has all of it');
}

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
assert.deepEqual(host.clicked, [['SCRIPT-X', button.click, [7, false], 'REBEL', 1]]);
guests[2].modeInput('SCRIPT-X', choice.change, ['b']);
assert.equal(host.clicked.at(-1)[3], 'EMPIRE');
assert.equal(host.clicked.at(-1)[4], 2);
host.modeInput('SCRIPT-X', choice.change, ['a']);
assert.deepEqual(host.clicked.at(-1).slice(3), ['EMPIRE', 0]);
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
for (const values of [[slider.change, [9]], [slider.change, ['2']], [model.click, ['slot 2']], [model.place, ['x', 1, 2, false]], [model.place, [1, 'y', 2, false]], [model.place, [1, 2, 3]]]) guests[2].modeInput('SCRIPT-X', ...values);
assert.equal(host.clicked.length, accepted);
for (const values of [[slider.change, [3]], [model.click, ['slot 1', true]], [model.place, [1.5, 2, 3, false]]]) guests[2].modeInput('SCRIPT-X', ...values);
assert.equal(host.clicked.splice(accepted).length, 3);
Screen.Hide('Ship');
await flush();
Screen.Show('Dialog', {
  Frame: 'Window',
  Player: players.EMPIRE,
  Look: { Accent: '#4fb3ff', Line: 'url(x)', Font: 'Segoe UI; color: red', Size: 99 },
  Header: { 1: { Type: 'Button', Text: 'Tab', Value: 'tab', On_Click: fn() } },
  Footer: { 1: { Type: 'Button', Text: 'Go', Value: 'go', On_Click: fn() } },
  On_Escape: fn(),
  1: { Type: 'Item', Text: 'Gun', Drag: 'gun' },
  2: { Type: 'Model', Object: 'STAR_DESTROYER', Points: [{ Value: 'slot 1' }], On_Drop: fn(), 1: { Type: 'Dot', Text: 'stock', Color: '#ffffff' } },
  3: { Type: 'Plan', Range: 900, Pieces: [{ Object: 'STAR_DESTROYER', X: 5, Y: 6, Facing: 90, Value: 1 }], On_Click: fn(), On_Move: fn(), On_Turn: fn(), On_Area: fn() },
  4: { Type: 'Diagram', 1: { Type: 'Node', Name: 'a', Value: 'a', On_Click: fn() }, 2: { Type: 'Node', Name: 'b', From: 'a', State: 'Heading', Value: 'b', On_Click: fn() } },
  5: { Type: 'Stepper', Low: -2, High: 3, Value: 0, On_Change: fn() }
});
await flush();
const dialog = guests[2].screens.get('Dialog'),
  [, scene, plan, tree, stepper] = dialog.children;
assert.deepEqual([dialog.look.Accent, dialog.look.Line, dialog.look.Font, dialog.look.Size], ['#4fb3ff', undefined, undefined, 20]);
assert.deepEqual([scene.children[0].text, plan.pieces[0].facing, tree.children[1].from], ['stock', 90, 'a']);
// guests can only do so much in a second
await new Promise(resolve => setTimeout(resolve, 2000));
const press = calls => calls.forEach(values => guests[2].modeInput('SCRIPT-X', ...values));
press([
  [scene.drop, ['bomb', 'slot 1']],
  [scene.drop, ['gun', 'slot 9']],
  [scene.drop, ['gun', undefined, 1, 'y', 3]],
  [plan.click, [2]],
  [plan.move, [1]],
  [plan.area, [0, 0, 1, 1, 'x']],
  [tree.children[1].click, ['b']],
  [stepper.change, [4]]
]);
assert.equal(host.clicked.length, accepted);
press([
  [dialog.header[0].click, ['tab']],
  [dialog.footer[0].click, ['go']],
  [dialog.escape, []],
  [scene.drop, ['gun', 'slot 1']],
  [scene.drop, ['gun', undefined, 1, 2, 3]],
  [scene.drop, ['gun', undefined]],
  [plan.click, [1, false]],
  [plan.move, [5, -5]],
  [plan.turn, [15]],
  [plan.area, [0, 0, 1, 1, true]],
  [tree.children[0].click, ['a']],
  [stepper.change, [3]]
]);
assert.equal(host.clicked.splice(accepted).length, 12);
Screen.Hide('Dialog');
await flush();

// several units in one view, and elements that take what is dragged onto them
Screen.Show('Squad', {
  Frame: 'Window', Title: 'Squad', Player: players.EMPIRE,
  1: { Type: 'Model', Color: '#ff0000', Units: [{ Object: 'SQUAD_STORMTROOPER', X: 1, Y: 2, Value: '1:1', Selected: true }, { Object: 'SQUAD_STORMTROOPER', Y: 14, Value: '1:2' }], On_Click: fn(), On_Drop: fn() },
  2: { Type: 'Button', Text: 'a', Value: '1:1', Drag: '1:1', On_Drop: fn(), On_Right_Click: fn() },
  3: { Type: 'Button', Text: 'b', Value: '1:2', Drag: '1:2', Disabled: true, On_Drop: fn() }
});
await flush();
const squadScreen = guests[2].screens.get('Squad'),
  [squadView, taker, shut] = squadScreen.children;
assert.deepEqual(squadView.units.map(unit => [unit.object, unit.x, unit.y, unit.value, unit.selected]), [['SQUAD_STORMTROOPER', 1, 2, '1:1', true], ['SQUAD_STORMTROOPER', 0, 14, '1:2', false]]);
await new Promise(resolve => setTimeout(resolve, 2000));
press([
  [squadView.click, ['1:3']],
  [taker.drop, ['nothing', '1:1']],
  [taker.drop, ['1:2', '1:2']],
  [taker.drop, ['1:2']],
  [taker.rightClick, ['1:2']],
  [shut.drop, ['1:1', '1:2']]
]);
assert.equal(host.clicked.length, accepted);
press([
  [squadView.click, ['1:2', true, false]],
  [squadView.drop, ['1:1', '1:2']],
  [taker.drop, ['1:2', '1:1']],
  [taker.rightClick, ['1:1']]
]);
assert.equal(host.clicked.splice(accepted).length, 4);
Screen.Hide('Squad');
await flush();
await new Promise(resolve => setTimeout(resolve, 2000));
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

// two people who play one side can each have a window of their own
Screen.Show('Mine', { Player: players.EMPIRE, Person: 0, Title: 'First' });
Screen.Show('Mine', { Player: players.EMPIRE, Person: 2, Title: 'Second', 1: { Type: 'Button', Text: 'Go', Value: 1, On_Click: fn() } });
await flush();
const titleOf = page => page.screens.get('Mine')?.title;
assert.deepEqual([host, guests[1], guests[2], guests[3]].map(titleOf), ['First', undefined, 'Second', undefined]);
const ownClick = guests[2].screens.get('Mine').children[0].click,
  clicksBefore = host.clicked.length;
await new Promise(resolve => setTimeout(resolve, 500));
guests[1].modeInput('SCRIPT-X', ownClick, [1]);
assert.equal(host.clicked.length, clicksBefore, 'a window of someone else cannot be used');
guests[2].modeInput('SCRIPT-X', ownClick, [1]);
assert.equal(host.clicked.length, clicksBefore + 1);
Screen.Hide('Mine', players.EMPIRE, 2);
await flush();
assert.deepEqual([titleOf(host), titleOf(guests[2])], ['First', undefined]);
Screen.Hide('Mine', players.EMPIRE);
await flush();
assert.equal(titleOf(host), undefined);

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

// an option that several choices offer is sent once, and arrives in each of them
const offer = (...values) => ({ kind: 'choice', change: 1, options: values.map(value => ({ text: 'Weapon ' + value, value })) }),
  whole = { children: [{ kind: 'row', children: [offer(1, 2)] }, offer(2, 3)], footer: [offer(3)] },
  packed = packScreen(whole);
assert.deepEqual([packed.options.length, packed.children[0].children[0].options, packed.footer[0].options], [3, [0, 1], [2]]);
assert.deepEqual(cleanScreen(wire(packed)), cleanScreen(whole));
assert.deepEqual(cleanScreen({ children: [{ ...offer(), options: [7, -1, 0.5] }] }).children[0].options, [], 'numbers of no option');

// how each kind of game names the player at its machine
assert.deepEqual([viewerOf({ galactic: true, me: 'Rebel' }), viewerOf({ landBattle: true, me: 1, human: { name: 'x' } }), viewerOf({ human: { id: 2 }, world: {} })], ['REBEL', 1, 2]);

// a single-player game has no one to send to
const alone = pageOf('Empire');
alone.modeHud([{ owner: 'o', kind: 'text', id: 'a', text: 'Hi' }]);
alone.modeScreen('m', 's', { children: [] }, 'REBEL');
assert.deepEqual([alone.hud.length, alone.screens.size], [1, 0], 'a screen for another player is not shown');
assert(new ModShare(alone).receive(0, { k: 'modShow' }) === false);
console.log('mod scripts in multiplayer ok');
