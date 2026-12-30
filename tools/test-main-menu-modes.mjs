// The buttons that modes add to the main menu (Main_Menu in their XML): which modes are behind them, and where they go.
import assert from 'node:assert/strict';

const files = {
  'DATA\\XML\\MODES\\PILOTS.XML': `<Game_Modes>
    <Game_Mode Name="Race"><Text>Pilots: Race</Text><Lua_Script>Modes/Race</Lua_Script><Direct_Control>Yes</Direct_Control><Main_Menu Label="Race &amp; Run">Pilots</Main_Menu></Game_Mode>
    <Game_Mode Name="Duel"><Lua_Script>Modes/Duel</Lua_Script><Direct_Control>Yes</Direct_Control><Main_Menu At_Once="Yes">Pilots</Main_Menu></Game_Mode>
    <Game_Mode Name="Plain"><Lua_Script>Modes/Plain</Lua_Script><Direct_Control>Yes</Direct_Control></Game_Mode>
    <Game_Mode Name="Hold"><Lua_Script>Modes/Hold</Lua_Script><Main_Menu>Holds</Main_Menu></Game_Mode>
  </Game_Modes>`
};
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify(Object.keys(files).filter(name => pattern.test(name))));
  }
  const text =
    files[
      decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])
        .replace(/\//g, '\\')
        .toUpperCase()
    ];
  return new Response(text ?? null, { status: text ? 200 : 404 });
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { controlModes, mainMenus, readGameModes } = await import('../public/js/game/gamemodes.js');
const ids = async menu => (await controlModes(menu)).map(mode => mode.id).filter(id => id !== 'BATTLEFRONT');
assert.deepEqual(await mainMenus(), ['Pilots'], 'one button for each name, and none for a mode that is not fought as one of the units');
assert.deepEqual(await ids('Pilots'), ['RACE', 'DUEL']);
assert.deepEqual(await ids(), ['PLAIN'], 'the battle types leave them out');
assert.deepEqual(await ids(null), ['RACE', 'DUEL', 'PLAIN']);
assert.deepEqual(
  readGameModes(Object.values(files)[0]).map(mode => mode.menuLabel),
  ['Race & Run', '', '', '']
);
assert.deepEqual(
  readGameModes(Object.values(files)[0]).map(mode => mode.startsAtOnce),
  [false, true, false, false]
);

const { mainColumn } = await import('../public/js/game/frontend.js');
const button = (id, y) => ({ kind: 'PUSHBUTTON', id, x: 40, y, w: 200, h: 22 }),
  names = [
    'IDC_MAIN_MENU_TUTORIAL',
    'IDC_MAIN_MENU_SINGLE_PLAYER_GAMES',
    'IDC_MAIN_MENU_MULTIPLAYER',
    'IDC_OPTIONS',
    'IDC_MAIN_MENU_EXIT2'
  ],
  plain = { controls: names.map((id, i) => button(id, 400 + 36 * i)) };
const ys = ({ buttons, placed }, def) =>
  [...def.controls.map(c => (placed.get(c.id) || c).y), ...buttons.map(c => c.y)].sort((a, b) => a - b);
assert.equal(mainColumn(plain, 0), null);
assert.deepEqual(ys(mainColumn(plain, 1), plain), [364, 400, 436, 472, 508, 544], 'the column grows upwards');
assert.deepEqual(ys(mainColumn(plain, 2), plain), [328, 364, 400, 436, 472, 508, 544]);
const moved = mainColumn(plain, 2);
assert.deepEqual(
  [moved.placed.get('IDC_MAIN_MENU_MULTIPLAYER').y, ...moved.buttons.map(c => c.y)],
  [400, 436, 472],
  'the buttons follow Multiplayer'
);
const boxed = { controls: names.map((id, i) => button(id, i < 4 ? 400 + 40 * i : 640)) },
  inBox = mainColumn(boxed, 1);
assert.deepEqual(ys(inBox, boxed), [400, 430, 460, 490, 520, 640], 'a box keeps its top and bottom');
assert.equal(inBox.placed.has('IDC_MAIN_MENU_EXIT2'), false);
const { listedBehind } = await import('../public/js/game/lobbycontent.js'),
  every = await controlModes(null),
  listed = (game, menu) => listedBehind(game, menu, every);
assert.deepEqual(
  ['Pilots', ''].map(menu => listed({ mode: 'planetary', rules: 'RACE' }, menu)),
  [true, false],
  'a game of the button is found behind it only'
);
assert.deepEqual(
  ['Pilots', ''].map(menu => listed({ mode: 'planetary', rules: 'PLAIN' }, menu)),
  [false, true]
);
assert.deepEqual(
  ['Pilots', ''].map(menu => listed({ mode: 'galactic' }, menu)),
  [false, true]
);
assert.deepEqual(
  ['Pilots', ''].map(menu => listed({ mode: 'planetary', rules: 'UNKNOWN' }, menu)),
  [false, true]
);
assert.deepEqual(
  ['Pilots', ''].map(menu => listed({ mode: 'planetary' }, menu)),
  [true, true],
  'a listing that does not name its mode'
);
console.log('modes on the main menu ok');
