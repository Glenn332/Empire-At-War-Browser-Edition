// The screen where a battle is set up, drawn by a mod's own Lua script, for a mode with <Setup_Screen>. It lies over the
// game's own screen for the same thing (lobby.js, multiplayer.js), which keeps the map, the seats and the settings and
// starts the battle: the script asks and that screen decides. It is back if the script has an error or asks for it. The
// button of the mode's page in the pause menu (Pause_Menu="Yes") opens the same script, for the settings of the player.
import { releaseCanvas } from '../canvasrelease.js';
import { inputState } from '../inputmethod.js';
import { gamePad, padScreen } from '../padview.js';
import { loadMapPreview, mapHeader, mapTitle } from '../ted.js';
import { controlModes, modeSetup, settingsOf, settingText, storeSetting } from './gamemodes.js';
import { absent, PageCanvas } from './pagecanvas.js';
import { bookOf, loadNote, saveNote } from './pagenotes.js';
import { loadPageScripts } from './pagescripts.js';
import { moduleName } from './scriptfiles.js';
import { heldTo, ownValue } from './settingsview.js';

const SEAT_KINDS = { Person: 'you', Open: 'open', Closed: 'closed', Easy: 'easy', Medium: 'medium', Hard: 'hard' };
const LOOK = 'position:fixed;inset:0;width:100%;height:100%;z-index:400';
const byWord = (table, word) => Object.entries(table).find(([name]) => name.toLowerCase() === String(word).toLowerCase())?.[1];

// The screen of the mode with this id, or null when it has none or its script does not run. `room` is what the game's own
// screen offers:
//   isBattle, isHost, isShared, isReady(), problem(), and with others: invite, isHotJoin(), setHotJoin(on)
//   maps() as [{ file, spaceMap }], map(), chooseMap(row)
//   seats() as [{ kind, name, team, faction, isYou, isReady, canChange }], factions as [{ name, label }], changeSeat(index, what, value)
//   values()  the settings of the host, for a player who joined
//   changed() a setting of the battle is another now
//   start(), leave() (not in a battle: there the page only goes), dialog
export async function openSetupScreen(id, room) {
  const mode = (await controlModes(null).catch(() => [])).find(each => each.id === id);
  if (!mode?.setupScreen) return null;
  const script = moduleName(mode.setupScreen),
    loaded = await loadPageScripts([script]);
  if (!room.dialog.veil.isConnected) return null;
  const screen = new SetupScreen(mode, script, room, ...loaded);
  if (screen.runs) return screen;
  screen.dispose();
  return null;
}

export class SetupScreen extends PageCanvas {
  constructor(mode, script, room, fengari, sources) {
    super(script);
    Object.assign(this, { mode, room });
    this.book = bookOf(mode, script);
    this.settings = new Map(settingsOf(mode).map(setting => [setting.name.toLowerCase(), setting]));
    this.pictures = new Map(); // of maps, by their file
    this.held = [];
    this.canvas.style.cssText = LOOK;
    this.onKeyDown = event => this.pressed(event);
    window.addEventListener('keydown', this.onKeyDown, true);
    this.start('Setup screen', fengari, sources, () => ({ Setup_Screen: this.object() }));
    if (!this.runs) return;
    document.body.append(this.canvas);
    room.dialog.veil.style.visibility = 'hidden';
    // (a script without On_Key has no use for the buttons: the pointer stays with the controller)
    this.ownsPad = mode.setupReadsPad && this.scripts.defines(script, 'On_Key');
    if (this.ownsPad) padScreen.shown = this;
    this.step();
  }

  // Every frame until the game's own screen is gone.
  step() {
    if (this.disposed) return;
    if (!this.room.dialog.veil.isConnected) return this.dispose();
    this.drawWith('Draw_Setup');
    if (!this.disposed && !this.ownsPad) this.readPad();
    if (!this.disposed) this.drawing = requestAnimationFrame(() => this.step());
  }

  // Something the script shows is another now.
  refresh() {
    this.drawnAt = -Infinity;
  }

  stopped() {
    this.dispose();
  }

  dispose() {
    this.disposed = true;
    if (padScreen.shown === this) padScreen.shown = null;
    cancelAnimationFrame(this.drawing);
    window.removeEventListener('keydown', this.onKeyDown, true);
    releaseCanvas(this.canvas);
    for (const picture of this.pictures.values()) releaseCanvas(picture);
    this.pictures.clear();
    this.room.dialog.veil.style.visibility = '';
  }

  // The script can ask for it while it draws for the first time, before anyone else knows the screen.
  leave() {
    if (this.room.isBattle) this.dispose();
    else this.room.leave();
  }

  // ---- keys ----

  pressed(event) {
    if (event.ctrlKey || event.altKey || event.metaKey || /^F\d+$/.test(event.code)) return;
    event.stopImmediatePropagation();
    if (this.key(event.code)) event.preventDefault();
    else if (event.code === 'Escape') this.leave();
  }

  // While something of the game lies over it, such as a question, the controller is for that.
  get isInFront() {
    return document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) === this.canvas;
  }

  readPad() {
    const pad = [...(navigator.getGamepads?.() || [])].find(each => each?.connected && each.mapping === 'standard');
    if (!pad) return;
    const was = this.held;
    this.held = pad.buttons.map(button => button.pressed);
    this.padKeys(index => this.held[index] && !was[index], pad.axes[0] || 0, -(pad.axes[1] || 0));
  }

  unused(code) {
    if (code === 'Pad_B') this.leave();
  }

  // ---- what the script knows and can do ----

  extraPen() {
    return { Draw_Map: (map, x, y, width, height) => this.drawMap(String(map), x, y, width, height) };
  }

  // The picture of a map, cut to fill the box; false while there is none.
  drawMap(file, x, y, width, height) {
    const picture = this.pictureOf(file);
    if (!picture || !(width > 0 && height > 0)) return false;
    const fill = Math.max(width / picture.width, height / picture.height),
      across = width / fill,
      down = height / fill;
    this.pen.context.drawImage(picture, (picture.width - across) / 2, (picture.height - down) / 2, across, down, x, y, width, height);
    return true;
  }

  // (one after another: a map takes a moment to read)
  pictureOf(file) {
    if (!this.pictures.has(file) && this.room.maps().some(map => map.file === file)) {
      this.pictures.set(file, null);
      this.reading = Promise.resolve(this.reading).then(async () => {
        if (this.disposed) return;
        const picture = await loadMapPreview(file, { teams: 2 }).catch(() => null);
        if (this.disposed) return releaseCanvas(picture);
        this.pictures.set(file, picture);
        this.refresh();
      });
    }
    return this.pictures.get(file) || null;
  }

  object() {
    const { room } = this;
    return {
      __wrap: true,
      __name: 'Setup_Screen',
      Get_State: () => this.state(),
      Get_Maps: () =>
        room.maps().map(({ file, spaceMap }) => ({
          Map: file,
          Name: mapTitle(file),
          Players: mapHeader(file)?.players || undefined,
          Is_Land: mapHeader(file)?.kind === 1,
          Has_Both: !!spaceMap
        })),
      Choose_Map: map => this.chooseMap(String(map)),
      Get_Factions: () => room.factions.map(({ name, label }) => ({ Faction: name, Name: label })),
      Get_Seats: () => room.seats().map((seat, index) => this.seat(seat, index)),
      Set_Seat: (number, changes) => this.setSeat(Math.round(number) - 1, changes),
      Get_Settings: () => [...this.settings.values()].map(setting => this.setting(setting)),
      Set_Setting: (name, value) => this.setSetting(String(name), value),
      Set_Hot_Join: on => room.isHost && room.isShared && room.setHotJoin(on === true),
      Save: (name, value) => saveNote(this.book, name, value),
      Load: name => loadNote(this.book, name),
      Start: () => void room.start(),
      Leave: () => this.leave(),
      Show_Game_Screen: () => this.dispose(),
      __missing: absent
    };
  }

  state() {
    const { room } = this;
    return {
      Time: performance.now() / 1000,
      Mode: this.mode.name,
      Map: room.map() || undefined,
      Is_Battle: !!room.isBattle,
      Is_Host: room.isHost,
      Is_Multiplayer: room.isShared,
      Is_Ready: room.isReady(),
      Problem: room.problem() || undefined,
      Is_Hot_Join: !!room.isHotJoin?.(),
      Invite: room.invite,
      // (the controller drawn on the screen for touch is none)
      Has_Pad: this.ownsPad ? !!gamePad() && inputState.method !== 'touch' : this.held.length > 0,
      Pointer: this.pointer.area || undefined
    };
  }

  chooseMap(file) {
    const map = this.room.isHost && this.room.maps().find(each => each.file === file);
    if (map) this.room.chooseMap(map);
    return !!map;
  }

  seat({ kind, name, team, faction, isYou, isReady, canChange }, index) {
    return {
      Number: index + 1,
      Kind: Object.keys(SEAT_KINDS).find(word => SEAT_KINDS[word] === kind) || 'Person',
      Name: name || undefined,
      Side: team < 0 ? undefined : team + 1,
      Faction: faction,
      Is_You: !!isYou,
      Is_Ready: !!isReady,
      Can_Change: !!canChange
    };
  }

  // Each of the three only when it is to be another. Side 0 looks on.
  setSeat(index, changes) {
    const { room } = this,
      seat = room.seats()[index],
      { Kind: kind, Side: side, Faction: faction } = changes && typeof changes === 'object' ? changes : {};
    if (!seat?.canChange) return false;
    if (kind !== undefined && byWord(SEAT_KINDS, kind)) room.changeSeat(index, 'kind', byWord(SEAT_KINDS, kind));
    if (Number.isFinite(side) && side >= 0) room.changeSeat(index, 'team', Math.round(side) - 1);
    if (room.factions.some(({ name }) => name === faction)) room.changeSeat(index, 'faction', faction);
    this.refresh();
    return true;
  }

  // Those of the battle are the host's.
  canSet(setting) {
    return setting.personal || (this.room.isHost && !this.room.isBattle);
  }

  valueOf(setting) {
    const told = setting.personal ? undefined : this.room.values?.()?.[setting.name];
    return told === undefined ? ownValue(setting) : heldTo(setting, told);
  }

  setting(setting) {
    const value = this.valueOf(setting),
      { page, group } = this.placeOf(setting);
    return {
      Name: setting.name,
      Label: setting.label,
      Tip: setting.tip || undefined,
      Page: page,
      Group: group,
      Kind: setting.toggle ? 'Toggle' : setting.choices.length ? 'Choice' : 'Slider',
      Value: value,
      Text: setting.toggle ? undefined : settingText(setting, value),
      Choices: setting.choices,
      Min: setting.toggle ? undefined : setting.minimum,
      Max: setting.toggle ? undefined : setting.maximum,
      Step: setting.toggle ? undefined : setting.step,
      Is_Personal: setting.personal,
      Can_Change: this.canSet(setting)
    };
  }

  placeOf(setting) {
    for (const page of this.mode.pages)
      for (const group of page.groups) if (group.settings.includes(setting)) return { page: page.name, group: group.title };
    return {};
  }

  setSetting(name, value) {
    const setting = this.settings.get(name.toLowerCase());
    if (!setting || !this.canSet(setting) || typeof value !== (setting.toggle ? 'boolean' : 'number')) return false;
    const held = heldTo(setting, value);
    if (setting.input) setInput(setting, held);
    else storeSetting(setting, held);
    if (!setting.personal) this.room.changed();
    this.refresh();
    return true;
  }
}

// A setting the game itself has, by its row on the game's page.
function setInput({ input, toggle }, value) {
  const box = document.getElementById(input);
  if (!box) return;
  if (toggle) box.checked = value;
  else box.value = value;
  box.dispatchEvent(new Event('input'));
  box.dispatchEvent(new Event('change'));
}

// What a host tells the players who joined of the mode's settings.
export const battleValues = async id => {
  const mode = (await controlModes(null).catch(() => [])).find(each => each.id === id);
  return mode?.setupScreen ? modeSetup(mode).settings : undefined;
};
