// The setup screen of a mod's own (setupscreen.js): it draws over the game's screen and only asks that for a map, a seat, a
// setting or the start, a player who joined changes nothing of the battle, and an error gives the game's screen back.
import assert from 'node:assert/strict';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { SetupScreen } from '../public/js/game/setupscreen.js';
import { loadFengari } from '../public/js/lua.js';
import { SNIPPETS } from '../public/js/moddocsdata.js';

const [mode, plain] = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Main_Menu>Mine</Main_Menu><Setup_Screen>Setup_Screen/Mine</Setup_Screen>
    <Tweaks_Page Name="Rules" Pause_Menu="Yes"><Group Name="Battle">
      <Setting Name="Sky" Label="Sky" Type="Choice" Choices="Clear, Rain" Default="Rain" /><Setting Name="Heroes" Type="Toggle" Default="Yes" />
      <Setting Name="Zoom" Min="1" Max="5" Default="2" Scope="Personal" /></Group></Tweaks_Page></Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control></Game_Mode>
</Game_Modes>`);
assert.deepEqual([mode.setupScreen, plain.setupScreen], ['Setup_Screen/Mine', '']);

// ---- a page ----
const fengari = await loadFengari(); // before there is a document: it loads as in a page then
const texts = [],
  store = new Map(),
  context = new Proxy(
    {
      measureText: text => ({ width: text.length }),
      fillText: text => texts.push(String(text)),
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    },
    { get: (own, name) => (name in own ? own[name] : () => ({ addColorStop() {} })) }
  );
globalThis.window = { innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };
globalThis.document = { createElement: () => ({ style: {}, remove() {}, getContext: () => context }), body: { append() {} } };
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
const warnings = [];
console.warn = text => warnings.push(String(text));

function roomWith(more = {}) {
  const asked = [],
    maps = [{ file: '_SPACE_ONE' }, { file: '_SPACE_TWO' }],
    room = {
      asked,
      dialog: { veil: { isConnected: true, style: {} } },
      isHost: true,
      isShared: false,
      isReady: () => false,
      problem: () => '',
      factions: [{ name: 'REBEL', label: 'Rebellion' }],
      maps: () => maps,
      map: () => '_SPACE_ONE',
      chooseMap: map => asked.push(map.file),
      seats: () => [
        { kind: 'you', team: 0, faction: 'REBEL', isYou: true, canChange: true },
        { kind: 'easy', team: 1, faction: 'EMPIRE', canChange: room.isHost }
      ],
      changeSeat: (...change) => asked.push(change.join(' ')),
      changed: () => asked.push('changed'),
      start: () => asked.push('start'),
      leave: () => asked.push('leave'),
      ...more
    };
  return room;
}
const screenOf = (room, code) => new SetupScreen(mode, 'MINE', room, fengari, new Map([['MINE', code]]));
const check = (screen, code) => assert.equal(screen.scripts.vm.run(code, 'check', screen.scripts.running.get('MINE')), null);

// ---- the host ----
const room = roomWith(),
  screen = screenOf(room, 'function Draw_Setup(Pen) end function On_Key(code) return code == "KeyA" end');
assert.equal(room.dialog.veil.style.visibility, 'hidden');
check(
  screen,
  `
  local state, maps, seats, settings = Setup_Screen.Get_State(), Setup_Screen.Get_Maps(), Setup_Screen.Get_Seats(), Setup_Screen.Get_Settings()
  assert(state.Map == "_SPACE_ONE" and state.Is_Host and not state.Is_Battle and state.Problem == nil)
  assert(table.getn(maps) == 2 and maps[2].Map == "_SPACE_TWO")
  assert(seats[1].Kind == "Person" and seats[1].Is_You and seats[2].Kind == "Easy" and seats[2].Side == 2)
  assert(settings[1].Kind == "Choice" and settings[1].Value == 2 and settings[1].Text == "Rain" and settings[1].Page == "Rules" and settings[1].Group == "Battle")
  assert(settings[2].Kind == "Toggle" and settings[2].Value == true and settings[3].Is_Personal)
  Setup_Screen.Choose_Map("_SPACE_TWO") Setup_Screen.Choose_Map("NOT_THERE")
  Setup_Screen.Set_Seat(2, { Kind = "Hard", Side = 3, Faction = "REBEL" }) Setup_Screen.Set_Seat(9, { Kind = "Hard" })
  assert(Setup_Screen.Set_Setting("Sky", 9) and Setup_Screen.Get_Settings()[1].Value == 2, "a value is held to what the row allows")
  assert(Setup_Screen.Set_Setting("Sky", 1) and Setup_Screen.Get_Settings()[1].Text == "Clear")
  assert(not Setup_Screen.Set_Setting("Heroes", 1) and not Setup_Screen.Set_Setting("None", 1))
  Setup_Screen.Start()`
);
assert.deepEqual(room.asked, ['_SPACE_TWO', '1 kind hard', '1 team 2', '1 faction REBEL', 'changed', 'changed', 'start']);
const press = code => {
  const event = { code, stopImmediatePropagation() {}, preventDefault: () => (event.used = true) };
  screen.pressed(event);
  return !!event.used;
};
assert.deepEqual([press('KeyA'), press('KeyB'), press('Escape'), room.asked.at(-1)], [true, false, false, 'leave']);
room.dialog.veil.isConnected = false;
screen.step();
assert(screen.disposed, 'it goes with the screen of the game');

// ---- a player who joined, and the pause menu ----
const guest = roomWith({ isHost: false, isShared: true, values: () => ({ Sky: 2, Heroes: false }) });
check(
  screenOf(guest, 'function Draw_Setup(Pen) end'),
  `
  local settings = Setup_Screen.Get_Settings()
  assert(settings[1].Value == 2 and settings[2].Value == false, "they see the settings of the host")
  assert(not settings[1].Can_Change and settings[3].Can_Change)
  assert(not Setup_Screen.Set_Setting("Sky", 1) and Setup_Screen.Set_Setting("Zoom", 4))
  Setup_Screen.Choose_Map("_SPACE_TWO") Setup_Screen.Set_Seat(2, { Kind = "Hard" }) Setup_Screen.Set_Seat(1, { Side = 2 })`
);
assert.deepEqual(guest.asked, ['0 team 1']);
check(
  screenOf(roomWith({ isBattle: true }), 'function Draw_Setup(Pen) end'),
  'assert(Setup_Screen.Get_State().Is_Battle and not Setup_Screen.Set_Setting("Sky", 1) and Setup_Screen.Set_Setting("Zoom", 3))'
);

// (in the pause menu it goes at once, also when its script leaves while it draws for the first time)
const inBattle = roomWith({ isBattle: true, leave: undefined }),
  gone = screenOf(inBattle, 'function Draw_Setup(Pen) Setup_Screen.Leave() end');
assert(gone.disposed && gone.runs, 'it left, and not for an error');
assert.deepEqual([inBattle.dialog.veil.style.visibility, warnings], ['', []]);

// ---- its pictures ----
const viewer = screenOf(roomWith(), 'function Draw_Setup(Pen) end'),
  preview = { width: 512, height: 512 };
viewer.pictures.set('_SPACE_ONE', preview).set('_SPACE_TWO', null);
const { canvas } = viewer;
assert(canvas.width > 0);
viewer.dispose();
assert.deepEqual([canvas.width, preview.width, viewer.pictures.size], [0, 0, 0], 'their memory is given back');

// ---- an error, and the example of the guide ----
const broken = roomWith();
assert(screenOf(broken, 'function Draw_Setup(Pen) error("no") end').disposed);
assert.equal(broken.dialog.veil.style.visibility, '');
assert.equal(warnings.length, 1);
for (const [code, what] of [
  ['function Draw_Setup(Pen) while true do end end', 'never ends'],
  ['function Draw_Setup(Pen', 'cannot be read'],
  ['while true do end', 'never ends while it is read']
]) {
  const each = roomWith(),
    one = screenOf(each, code);
  if (!one.runs) one.dispose();
  assert(one.disposed, `a script that ${what} is stopped`);
  assert.equal(each.dialog.veil.style.visibility, '', `the screen of the game is back from one that ${what}`);
}
// (as often as a player likes: nothing of it stays behind)
const heard = new Set();
Object.assign(window, {
  addEventListener: (type, call) => heard.add(call),
  removeEventListener: (type, call) => heard.delete(call)
});
for (let i = 0; i < 5; i++) screenOf(roomWith(), 'function Draw_Setup(Pen) end').dispose();
assert.equal(heard.size, 0, 'a screen that is gone hears no keys');
const shown = roomWith(),
  example = screenOf(shown, SNIPPETS['setup-screen'].code);
assert(texts.includes('Sky: Clear') && texts.includes('Start'), 'the example draws the settings and the button');
for (const area of ['Map__SPACE_TWO', 'Setting_Sky', 'Setting_Heroes', 'Start', 'Leave']) example.told('On_Press', area);
assert.deepEqual(shown.asked, ['_SPACE_TWO', 'changed', 'changed', 'start', 'leave']);
assert(!example.disposed);
console.log('setup screen ok');
