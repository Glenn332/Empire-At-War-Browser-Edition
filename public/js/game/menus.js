import { expansion } from '../edition.js';
import { movieSubtitles, setMovieSubtitles } from './subtitles.js';
import { db } from '../gamedata.js';
import { openDialog, loadDialogs } from './dialogs.js';
import { battlefrontResolver } from './battlefrontresolve.js';
import { popCapSliders, battlefrontOf, localCraftScale } from './campaignsettings.js';
import { toMainMenu, loadSaved } from './transit.js';
import { gfx, storeGfx, presets, shadowReach, SHADOW_RANGE_MAX, SUPERSAMPLE_STEPS, supersampling, frameCap } from '../gfx.js';
import { particleCap, setParticleCap } from '../particles.js';
import { PARTICLE_CAP } from '../particlesim.js';
import { snapshot, snapshotNow, listSaves, putSave, getSave, deleteSave, downloadSave, importSaveFile } from './savegame.js';
import { SCRIPTS_LOST_WARNING } from './tacticalsave.js';
import { STRATEGIC_FRAMES, STRATEGIC_DEFAULT, TACTICAL_DEFAULT, strategicIndexOf, strategicMultiplier, saveStrategicIndex, tacticalIndex, saveTacticalIndex } from './galacticspeed.js';
import { inApp } from '../platform.js';
import '../bugreportui.js';
import { loadContent, contentDifferences } from '../content.js';
import { readReplayFile, startReplay, REPLAY_EXT } from './replay.js';
import { enterFullscreen, exitFullscreen, fullscreen, fullscreenCapture, setFullscreenCapture } from '../pointertrap.js';
import { rawMouseInput, setRawMouseInput } from '../rawmouse.js';
import { hardwareMouse, setHardwareMouse } from '../softcursor.js';
import { EXTRA_FX_NAME, EXTRA_FX_TIP, extraFxOn, setExtraFx } from './extrafx.js';
import { windowSizes, pickWindowSize } from '../windowsize.js';
import { LOSS_GROUPS } from '../audio.js';
import {
  ACTIONS,
  MAX_KEYS,
  bindings,
  defaultBindings,
  setBindings,
  modifierOf,
  comboFrom,
  sameCombo,
  keyName,
  keyNames,
  actionName,
  bothButtonsRotate,
  setBothButtonsRotate,
  edgePan,
  scrollSpeed,
  setScrollSpeed,
  galacticZoomSpeed,
  setGalacticZoomSpeed,
  setEdgePan,
  mouseCode,
  isMouseAction
} from './keybinds.js';

const T = (id, fallback) => db.t(id) || fallback;
const $ = id => document.getElementById(id);

function setInput(id, value) {
  const el = $(id);
  if (!el) return;
  if (el.type === 'checkbox') {
    el.checked = !!value;
    el.dispatchEvent(new Event('change'));
  } else {
    el.value = value;
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  }
}

const TWEAK_SLIDERS = [
  { id: 'IDC_TWEAK_SPACE_CAP', input: 'optSpaceCap', label: 'Fighters per side', min: 10, max: 150, step: 5, show: v => String(v), space: true },
  { id: 'IDC_TWEAK_SPACE_SHIPS', input: 'optSpaceShips', label: 'Frigates per side', min: 0, max: 20, step: 1, show: v => (v > 0 ? String(v) : 'Off'), space: true },
  { id: 'IDC_TWEAK_SPACE_CAPITALS', input: 'optSpaceCapitals', label: 'Capital ships per side', min: 0, max: 10, step: 1, show: v => (v > 0 ? String(v) : 'Off'), space: true },
  { id: 'IDC_TWEAK_SPACE_TICKETS', input: 'optSpaceTickets', label: 'Tickets', min: 100, max: 4000, step: 50, show: v => String(v), space: true },
  { id: 'IDC_TWEAK_SPACE_SENS', input: 'optSpaceSens', label: 'Mouse sensitivity', min: 30, max: 250, step: 5, show: v => `${(v / 100).toFixed(2)}x`, space: true },
  { id: 'IDC_TWEAK_SPACE_CENTRE', input: 'optSpaceCentre', label: 'Stick centring', min: 0, max: 30, step: 1, show: v => (v ? (v / 10).toFixed(1) : 'Off'), space: true },
  { id: 'IDC_TWEAK_SPACE_CAM', input: 'optSpaceCam', label: 'Camera distance', min: 60, max: 200, step: 5, show: v => `${(v / 100).toFixed(2)}x`, space: true },
  { id: 'IDC_TWEAK_SPACE_STICKY', input: 'optSpaceSticky', label: 'Sticky aim strength', min: 0, max: 200, step: 10, show: v => (v ? `${v}%` : 'Off'), space: true },
  { id: 'IDC_TWEAK_SPACE_SPEED', input: 'optSpaceSpeed', label: 'Fighter speed', min: 50, max: 200, step: 5, show: v => `${v}%`, space: true },
  { id: 'IDC_TWEAK_SPACE_SIZE', input: 'optSpaceSize', label: 'Fighter size', min: 100, max: 400, step: 25, show: v => `${(v / 100).toFixed(2)}x`, space: true },
  { id: 'IDC_TWEAK_SPACE_SKILL', input: 'optSpaceSkill', label: 'Enemy pilot skill', min: 0, max: 100, step: 10, show: v => `${v}%`, space: true },
  { id: 'IDC_TWEAK_SHOOTER_CAP', input: 'optShooterCap', label: 'Soldiers per side', min: 10, max: 200, step: 5, show: v => String(v) },
  { id: 'IDC_TWEAK_SHOOTER_TICKETS', input: 'optShooterTickets', label: 'Tickets', min: 50, max: 500, step: 10, show: v => String(v) },
  { id: 'IDC_TWEAK_SHOOTER_SKY_SHIPS', input: 'optShooterSkyShips', label: 'Sky ships per type', min: 0, max: 8, step: 1, show: v => (v > 0 ? String(v) : 'Off') },
  { id: 'IDC_TWEAK_SHOOTER_CONQUEST', input: 'optShooterConquest', label: 'Conquest tickets per soldier', min: 10, max: 50, step: 5, show: v => `${(v / 10).toFixed(1)}x` },
  { id: 'IDC_TWEAK_SHOOTER_FOCUS', input: 'optShooterFocus', label: 'Aim focus blur', min: 0, max: 100, step: 5, show: v => (v > 0 ? `${v}%` : 'Off') },
  { id: 'IDC_TWEAK_SHOOTER_BLUR', input: 'optShooterBlur', label: 'Motion blur', min: 0, max: 100, step: 5, show: v => (v > 0 ? `${v}%` : 'Off') },
  { id: 'IDC_TWEAK_AUTOSAVE', input: 'optAutosave', label: 'Galactic autosave every', min: 0, max: 60, step: 1, show: v => (v > 0 ? `${v} min` : 'Off'), gc: true },
  { id: 'IDC_TWEAK_AUTOSAVE_KEEP', input: 'optAutosaveKeep', label: 'Galactic autosaves kept', min: 1, max: 20, step: 1, show: v => String(v), gc: true },
  { id: 'IDC_TWEAK_LOSS_SECONDS', input: 'optQuietLossSeconds', label: 'Seconds between them', min: 5, max: 60, step: 5, show: v => `${v} s`, loss: true }
];
const TWEAK_EXTRA = [
  'IDC_TWEAK_PARTICLE_COUNT_LABEL',
  'IDC_TWEAK_PARTICLE_COUNT',
  'IDC_TWEAK_PARTICLE_COUNT_VALUE',
  ...TWEAK_SLIDERS.flatMap(s => [s.id + '_LABEL', s.id, s.id + '_VALUE'])
];
const SPACE_BATTLEFRONT = { id: 'IDC_TWEAK_SPACE_SHOOTER', input: 'optSpaceShooter', label: 'Battlefront mode (space battles)' };
const BATTLEFRONT = { id: 'IDC_TWEAK_SHOOTER', input: 'optShooter', label: 'Battlefront mode (land battles)' };
const SPACE_CHECKS = [
  { id: 'IDC_TWEAK_SPACE_INVERT', input: 'optSpaceInvert', label: 'Invert mouse' },
  { id: 'IDC_TWEAK_SPACE_ROLL', input: 'optSpaceRoll', label: 'Mouse left and right rolls' },
  { id: 'IDC_TWEAK_SPACE_ASSIST', input: 'optSpaceAssist', label: 'Aim assist' },
  { id: 'IDC_TWEAK_SPACE_OVERLORD', input: 'optSpaceOverlord', label: 'Overlord mode' }
];
const LOSS_LIMIT = { id: 'IDC_TWEAK_LOSS_LIMIT', input: 'optQuietLoss', label: 'Limit repeated hardpoint-loss announcements' };
const LOSS_CHECKS = LOSS_GROUPS.map(g => ({ id: 'IDC_TWEAK_LOSS_' + g.id.toUpperCase(), input: 'optQuietLoss_' + g.id, label: g.label }));
const BATTLEFRONT_CHECKS = [{ id: 'IDC_TWEAK_SHOOTER_OVERLORD', input: 'optShooterOverlord', label: 'Overlord mode' }];
// in a multiplayer campaign these two switches are the campaign's: the host sets them for every player
const CAMPAIGN_BATTLEFRONT = { [BATTLEFRONT.input]: 'land', [SPACE_BATTLEFRONT.input]: 'space' };
const CAMPAIGN_BATTLEFRONT_TIP = {
  land: 'Battlefront mode for land battles in this multiplayer campaign, for every player. Takes effect from the next land battle.',
  space: 'Battlefront mode for space battles in this multiplayer campaign, for every player, with your Fighter size. Takes effect from the next space battle.'
};
const CAMPAIGN_BATTLEFRONT_LOCKED = 'Only the host can change this in a multiplayer campaign.';
const TWEAKS = [
  { id: 'IDC_TWEAK_CAPTURE_BARS', input: 'optCaptureBars', label: 'Show capture progress bars' },
  { id: 'IDC_TWEAK_ALL_UNIT_ICONS', input: 'optAllUnitIcons', label: 'Show unit icon on all units' },
  { id: 'IDC_TWEAK_HARDPOINT_BARS', input: 'optHardpointBars', label: 'Show health bars on hardpoints' },
  { id: 'IDC_TWEAK_KEY_LABELS', input: 'optKeyLabels', label: 'Show hotkeys on HUD buttons' },
  { id: 'IDC_TWEAK_MULTI_PLACE', input: 'optMultiPlace', label: 'Call in several reinforcements at once' },
  { id: 'IDC_TWEAK_RECORD_BATTLES', input: 'optRecordBattles', label: 'Record space skirmishes for bug report replays' },
  { id: 'IDC_TWEAK_REINFORCE_TURN', input: 'optReinforceTurn', label: 'Turn reinforcements with the wheel and by dragging' },
  { id: 'IDC_TWEAK_LINE_MOVE', input: 'optLineMove', label: 'Send selected units to a line with a right-drag' },
  { id: 'IDC_TWEAK_DIRECT_CONTROL', input: 'optDirectControl', label: 'Direct control of a unit' },
  { id: 'IDC_TWEAK_CLEAR_SHOTS', input: 'optClearShots', label: 'Land units move to get a clear shot' },
  { id: 'IDC_TWEAK_PLANET_FINDER', input: 'optPlanetFinder', label: 'Planet finder and events panel (galactic conquest)' },
  { id: 'IDC_TWEAK_DISCORD', input: 'optDiscord', label: 'Show what you are playing on Discord', app: true }
].filter(t => !t.app || inApp());

const NATIVE = { nativeImages: true, nativeFonts: true, nativeLists: true };
const checkBox = (id, x, y, w, h) => ({ kind: 'CONTROL', text: '', id, cls: 'Button', style: 'BS_AUTOCHECKBOX | WS_TABSTOP', x, y, w, h });
const HARDWARE_MOUSE_TIP =
  'Windows draws the mouse pointer, the smoothest way. Turn it off if the pointer disappears after Alt+Tab while the mouse still works: the game then draws the pointer itself, which keeps it visible but moves it at the game frame rate.';
const FULLSCREEN_MOUSE_TIP =
  'Keeps the mouse inside the game so it cannot slip onto another monitor: in fullscreen, and in the desktop app in a window too. Esc or Alt+Tab frees it.';
const FRAME_CAP_TIP =
  'Draws the galaxy map and battles at most 60 times a second instead of at the screen refresh rate, which cuts graphics card load on fast monitors and laptops. The battle behind the main menu draws at most 30 times a second either way.';
const APP_VSYNC_TIP =
  'Draws at most once per screen refresh, in step with the screen. Off, battles draw as fast as the graphics card allows, which can stutter badly on built-in graphics. Takes effect when the app restarts.';
const EDGE_PAN_TIP = 'Moving the mouse against the edge of the screen pans the camera, in space and land battles and on the galaxy map.';

// Where the added keyboard rows go on a keyboard options page: the two columns of the page's own key boxes, the
// labels inside the frame and left of the divider, and rows that stay inside the frame. The Forces of Corruption and
// Empire at War pages differ in width, so everything is read from the page.
function keyboardGrid(def) {
  const controls = def?.controls || [];
  const groups = controls.filter(c => c.kind === 'GROUPBOX').sort((a, b) => b.w - a.w);
  const frame = groups[0] || { x: 15, y: 45, w: 851, h: 378 },
    divider = groups[1] || { x: 435 };
  const edits = controls.filter(c => c.kind === 'EDITTEXT').map(c => c.x);
  const leftEditX = edits.length ? Math.min(...edits) : 303,
    rightEditX = edits.length ? Math.max(...edits) : 729;
  return {
    labelX: [frame.x + 15, divider.x + 24],
    editX: [leftEditX, rightEditX],
    firstRowY: frame.y + 20,
    lastRowY: frame.y + frame.h - 33
  };
}

export class Menus {
  constructor(game) {
    this.game = game;
    this.stack = [];
    this.listening = false;
    this.wasPaused = false;
    this.pauseHeld = false;
    this.ready = loadDialogs()
      .then(d => !!(d && d.dialogs.has('IDD_GAME_OPTIONS_DIALOG')))
      .catch(() => false);
  }

  get open() {
    return this.stack.length > 0;
  }

  async push(id, opts) {
    const dlg = await openDialog(id, { ...NATIVE, ...opts });
    if (!dlg) return null;
    const below = this.stack[this.stack.length - 1];
    if (below) below.veil.style.display = 'none';
    this.stack.push(dlg);
    return dlg;
  }

  async swap(id, opts) {
    const dlg = await openDialog(id, { ...NATIVE, ...opts });
    if (!dlg) return null;
    const old = this.stack.pop();
    if (old) old.close();
    this.stack.push(dlg);
    return dlg;
  }

  pop() {
    const dlg = this.stack.pop();
    if (dlg) dlg.close();
    const below = this.stack[this.stack.length - 1];
    if (below) below.veil.style.display = '';
    else this.releasePause();
  }

  closeAll() {
    while (this.stack.length) this.stack.pop().close();
    this.releasePause();
  }

  releasePause() {
    if (!this.pauseHeld) return;
    this.pauseHeld = false;
    if (this.game.pauseGalactic) this.game.pauseGalactic(false);
    else this.game.paused = this.wasPaused;
    this.game.setUIPause?.('menu', false);
  }

  async toggle() {
    if (this.open) {
      this.pop();
      return true;
    }
    if (!(await this.ready)) return false;
    return this.main();
  }

  async main() {
    const g = this.game,
      wasPaused = g.paused,
      dlg = await this.push('IDD_GAME_OPTIONS_DIALOG');
    if (!dlg) return false;
    this.wasPaused = wasPaused;
    this.pauseHeld = true;
    if (g.pauseGalactic) g.pauseGalactic(true);
    else if (!g.lock) g.paused = true;
    g.setUIPause?.('menu', true);
    dlg.enable('IDC_SAVE_GAME', !g.over && !g.setup.benchmark && !g.noSave && !(g.setup.net && g.setup.campaign && !g.galactic));
    const rehost = g.setup.net?.rehost;
    dlg.enable('IDC_LOAD_GAME', !g.setup.net || !!rehost);
    if (rehost) dlg.setText('IDC_LOAD_GAME', 'Back to Game Setup');
    dlg.on('IDC_SAVE_GAME', () => this.save());
    dlg.on('IDC_LOAD_GAME', () => (rehost ? this.confirm('Bring every player back to the game setup?', () => rehost()) : this.load()));
    dlg.on('IDC_INGAME_OPTIONS', () => this.options());
    dlg.on('IDC_GAME_OPTIONS_QUIT', () => this.confirm(T('TEXT_QUIT_SURE', 'Quit Current Game?'), () => toMainMenu()));
    dlg.on('IDC_GAME_OPTIONS_RESUME', () => this.pop());
    // One extra button in the gap above Quit, made from Resume: the battle report once a battle is over, and auto
    // resolve during a Battlefront battle that offers it.
    const extraButton = (id, label, onClick) => {
      const px = (cid, k) => parseFloat(dlg.ctl(cid)?.style[k]) || 0,
        h = px('IDC_GAME_OPTIONS_RESUME', 'height'),
        above = px('IDC_INGAME_OPTIONS', 'top') + px('IDC_INGAME_OPTIONS', 'height'),
        below = px('IDC_GAME_OPTIONS_QUIT', 'top'),
        y = below - above >= h + 8 ? (above + below - h) / 2 : px('IDC_GAME_OPTIONS_RESUME', 'top') + h + 8;
      if (!dlg.clone('IDC_GAME_OPTIONS_RESUME', id, null, y)) return;
      dlg.setText(id, label === label.toUpperCase() ? label.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()) : label);
      dlg.on(id, onClick);
    };
    const resolver = !g.over && battlefrontResolver(g);
    if (g.over && g.reopenReport)
      extraButton('IDC_SWR_BATTLE_REPORT', T('TEXT_BATTLE_REPORT', 'Battle Report'), () => {
        this.pop();
        g.reopenReport();
      });
    else if (resolver) {
      const retreatDialog = (await loadDialogs())?.dialogs.get('IDD_RETREAT_DIALOG'),
        key = retreatDialog?.controls.find(c => c.id === 'IDC_AUTORESOLVE')?.text,
        label = (key && (db.text.get(String(key).toUpperCase()) ?? key)) || 'Auto Resolve';
      extraButton('IDC_SWR_AUTO_RESOLVE', label, () =>
        this.confirm('Auto resolve this battle now?', () => {
          this.pop();
          resolver.autoResolve();
        })
      );
    }
    return true;
  }

  async confirm(question, yes) {
    const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM');
    if (!dlg) {
      yes();
      return;
    }
    dlg.setText('IDC_CAPTION', question);
    for (const id of ['IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3']) dlg.show(id, false);
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', T('TEXT_BUTTON_YES', 'Yes'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', T('TEXT_BUTTON_NO', 'No'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => {
      this.pop();
      yes();
    });
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => this.pop());
  }

  async notify(text) {
    const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM');
    if (!dlg) return;
    dlg.setText('IDC_CAPTION', text);
    for (const id of ['IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3']) dlg.show(id, false);
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', T('TEXT_BUTTON_OK', 'OK'));
    dlg.show('IDC_DIALOG_BOX_BUTTON_RIGHT', false);
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => this.pop());
  }

  async playReplay(replay) {
    const differences = contentDifferences(replay.content, await loadContent());
    if (!differences.length) {
      startReplay(replay);
      return;
    }
    const shown = differences.slice(0, 3).join(', ') + (differences.length > 3 ? ` and ${differences.length - 3} more` : '');
    this.choose(`This replay was recorded with a different setup: ${shown}. It will not play back the same. Play it anyway?`, () => startReplay(replay));
  }

  // yesLabel/noLabel: the two buttons' text; yesWithoutDialog: whether yes still happens when the dialog is missing
  async choose(text, yes, { yesLabel = null, noLabel = null, yesWithoutDialog = true } = {}) {
    const dlg = await this.push('IDD_DIALOG_BOX');
    if (!dlg) {
      if (yesWithoutDialog) yes();
      return;
    }
    dlg.setText('IDC_CAPTION', text);
    for (const id of ['IDC_DIALOG_CLOSE_BUTTON', 'IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3', 'IDC_DIALOG_BOX_BUTTON_CENTER'])
      dlg.show(id, false);
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', yesLabel || T('TEXT_BUTTON_YES', 'Yes'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', noLabel || T('TEXT_BUTTON_NO', 'No'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => {
      this.pop();
      yes();
    });
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => this.pop());
  }

  async ask(caption, lines, yes, no = null) {
    const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM');
    if (!dlg) {
      yes();
      return;
    }
    dlg.setText('IDC_CAPTION', caption);
    ['IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3'].forEach((id, i) => {
      if (lines[i]) dlg.setText(id, lines[i]);
      else dlg.show(id, false);
    });
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', T('TEXT_BUTTON_YES', 'Yes'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', T('TEXT_BUTTON_NO', 'No'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => {
      this.pop();
      yes();
    });
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => {
      this.pop();
      if (no) no();
    });
  }

  // A mouse action (a camera drag) takes a mouse button with any modifier keys held; the other actions take keys.
  listenKeys(command, current, mouse = false) {
    return new Promise(async done => {
      const LEFT = 'IDC_DIALOG_BOX_BUTTON_LEFT',
        ADD = 'IDC_DIALOG_BOX_BUTTON_SWR_ADD',
        UNSET = 'IDC_DIALOG_BOX_BUTTON_SWR_UNSET',
        RIGHT = 'IDC_DIALOG_BOX_BUTTON_RIGHT';
      const at = { [LEFT]: 14, [ADD]: 92, [UNSET]: 170, [RIGHT]: 248 };
      const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM', {
        extra: [ADD, UNSET].map(id => ({ kind: 'PUSHBUTTON', text: '', id, x: at[id], y: 95, w: 75, h: 24, style: '' })),
        adjust: c => (c.id in at ? { ...c, x: at[c.id], w: 75 } : null)
      });
      if (!dlg) {
        done(null);
        return;
      }
      const held = new Set();
      let mods = [],
        codes = [];
      const combo = () => (codes.length ? comboFrom(mods, codes) : null);
      const paint = () => {
        const c = combo();
        dlg.setText('IDC_USER_TEXT_STRING_2', c ? keyName(c) : '...');
        dlg.enable(LEFT, !!c);
        dlg.enable(ADD, !!c && current.length > 0 && current.length < MAX_KEYS && !current.some(k => sameCombo(k, c)));
      };
      const finish = r => {
        this.listening = false;
        removeEventListener('keydown', down, true);
        removeEventListener('keyup', up, true);
        removeEventListener('blur', lost);
        if (mouse) {
          removeEventListener('mousedown', press, true);
          removeEventListener('mouseup', swallow, true);
          removeEventListener('auxclick', swallow, true);
          removeEventListener('contextmenu', swallow, true);
        }
        this.pop();
        done(r);
      };
      const down = e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.code === 'Escape') {
          finish(null);
          return;
        }
        const m = modifierOf(e.code);
        if (e.repeat || m === null) return;
        if (!held.size) {
          mods = [];
          codes = [];
        }
        held.add(e.code);
        if (m) {
          if (!mods.includes(m)) mods.push(m);
        } else if (!mouse && !codes.includes(e.code) && codes.length < 4) codes.push(e.code);
        paint();
      };
      // A left click needs a modifier held, so a plain click still presses the dialog's buttons.
      const press = e => {
        const code = mouseCode(e.button);
        if (!code || (e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.altKey)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        mods = [e.ctrlKey && 'Ctrl', e.shiftKey && 'Shift', e.altKey && 'Alt'].filter(Boolean);
        codes = [code];
        paint();
      };
      const swallow = e => {
        if (e.button === 0 && e.type !== 'contextmenu') return;
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const up = e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        held.delete(e.code);
      };
      const lost = () => held.clear();
      this.listening = true;
      addEventListener('keydown', down, true);
      addEventListener('keyup', up, true);
      addEventListener('blur', lost);
      if (mouse) {
        addEventListener('mousedown', press, true);
        addEventListener('mouseup', swallow, true);
        addEventListener('auxclick', swallow, true);
        addEventListener('contextmenu', swallow, true);
      }
      dlg.setText('IDC_CAPTION', command);
      dlg.setText(
        'IDC_USER_TEXT_STRING_1',
        mouse ? 'Hold any modifiers and press a mouse button.' : 'Hold the keys for this command together.'
      );
      dlg.setText('IDC_USER_TEXT_STRING_3', 'Now: ' + keyNames(current));
      dlg.setText(LEFT, 'Set');
      dlg.setText(ADD, 'Add');
      dlg.setText(UNSET, 'Unset');
      dlg.setText(RIGHT, T('TEXT_BUTTON_CANCEL', 'Cancel'));
      dlg.enable(UNSET, current.length > 0);
      dlg.on(LEFT, () => {
        const c = combo();
        if (c) finish({ combo: c, add: false });
      });
      dlg.on(ADD, () => {
        const c = combo();
        if (c) finish({ combo: c, add: true });
      });
      dlg.on(UNSET, () => finish({ combo: null }));
      dlg.on(RIGHT, () => finish(null));
      paint();
    });
  }

  async keyboard(page = 0, work = bindings(), swap = false) {
    const PAGES = [
      'IDD_KEYBOARD_OPTIONS_DIALOG',
      'IDD_KEYBOARD_OPTIONS_DIALOG_2',
      'IDD_KEYBOARD_OPTIONS_DIALOG_3',
      'IDD_KEYBOARD_OPTIONS_DIALOG_4',
      'IDD_KEYBOARD_OPTIONS_DIALOG_5',
      'IDD_KEYBOARD_OPTIONS_DIALOG_4'
    ];
    const TABS = [
      'IDC_KEYBOARD_OPTIONS_1',
      'IDC_KEYBOARD_OPTIONS_2',
      'IDC_KEYBOARD_OPTIONS_3',
      'IDC_KEYBOARD_OPTIONS_4',
      'IDC_KEYBOARD_OPTIONS_5',
      'IDC_KEYBOARD_OPTIONS_SWR'
    ];
    const own = page === 5,
      rows = ACTIONS.filter(a => a.page === page);
    const editOf = a => a.edit || 'IDC_EDIT_SWR_' + a.id;
    const placed = rows.filter(a => a.extra);
    const grid = keyboardGrid((await loadDialogs())?.dialogs.get(PAGES[page]));
    const rowCount = Math.max(1, ...placed.map(a => a.extra.row + 1)),
      rowStep = Math.min(23.4375, (grid.lastRowY - grid.firstRowY) / Math.max(1, rowCount - 1)),
      rowY = a => Math.round(grid.firstRowY + rowStep * a.extra.row);
    const extra = [
      {
        kind: 'CONTROL',
        text: '',
        id: TABS[5],
        skin: TABS[0],
        cls: 'Button',
        style: 'BS_AUTORADIOBUTTON | BS_PUSHLIKE',
        x: 246,
        y: 24,
        w: 93,
        h: 18
      },
      ...placed.flatMap(a => [
          { kind: 'LTEXT', text: a.label, id: 'IDC_STATIC_SWR_' + a.id, x: grid.labelX[a.extra.col], y: rowY(a), w: 235, h: 23, style: '' },
          {
            kind: 'EDITTEXT',
            text: '',
            id: editOf(a),
            x: grid.editX[a.extra.col],
            y: rowY(a) - 5,
            w: 108,
            h: 15,
            style: 'ES_CENTER | ES_AUTOHSCROLL'
          }
        ])
    ];
    const dlg = swap ? await this.swap(PAGES[page], { extra }) : await this.push(PAGES[page], { extra });
    if (!dlg) return;
    dlg.setText(TABS[5], 'Other');
    for (const a of rows) if (a.extra) dlg.setText('IDC_STATIC_SWR_' + a.id, a.label);
    const fit = inp => {
      inp.style.fontSize = '';
      const px = parseFloat(getComputedStyle(inp).fontSize);
      for (let k = 0.95; inp.scrollWidth > inp.clientWidth && k >= 0.6; k -= 0.05) inp.style.fontSize = px * k + 'px';
    };
    const show = () => {
      for (const a of rows) {
        const inp = dlg.edit(editOf(a));
        if (inp) {
          inp.value = keyNames(work[a.id]);
          inp.title = inp.value;
          fit(inp);
        }
      }
    };
    const set = (a, k, from, add) => {
      if (from) work[from.id] = work[from.id].filter(x => !sameCombo(x, k));
      work[a.id] = add ? [...work[a.id].filter(x => !sameCombo(x, k)), k].slice(-MAX_KEYS) : [k];
      show();
    };
    const mine = new Set(rows.map(editOf));
    if (own) {
      dlg.setText('IDC_STATIC_MEDIUM', 'Game Controls');
      for (const e of dlg.el.querySelectorAll('.dlg-txt[data-id="IDC_STATIC"], .dlg-edit')) if (!mine.has(e.dataset.id)) e.hidden = true;
    }
    for (const c of dlg.def.controls) {
      if (c.kind !== 'EDITTEXT' || mine.has(c.id)) continue;
      dlg.enable(c.id, false);
      const inp = dlg.edit(c.id);
      if (inp) {
        inp.disabled = true;
        inp.value = '';
      }
    }
    for (const a of rows) {
      const inp = dlg.edit(editOf(a));
      if (!inp) continue;
      inp.readOnly = true;
      inp.style.caretColor = 'transparent';
      inp.style.cursor = 'pointer';
      const listen = async () => {
        const r = await this.listenKeys(actionName(a.id), work[a.id], isMouseAction(a.id));
        if (!r) return;
        if (!r.combo) {
          work[a.id] = [];
          show();
          return;
        }
        const k = r.combo;
        if (!r.add && work[a.id].length === 1 && sameCombo(work[a.id][0], k)) return;
        const own = id => id.startsWith('SHOOTER_');
        const from = ACTIONS.find(o => o !== a && own(o.id) === own(a.id) && work[o.id].some(x => sameCombo(x, k)));
        if (!from) {
          set(a, k, null, r.add);
          return;
        }
        const name = keyName(k);
        this.ask(
          T('TEXT_KEYBOARD_OPTIONS', 'Keyboard'),
          [
            T('TEXT_KEYBIND_WARNING_0', '##0 is already assigned to the game command ##1.')
              .replace(/##0/g, name)
              .replace(/##1/g, actionName(from.id)),
            T('TEXT_KEYBIND_WARNING_1', 'Do you want to re-assign ##0 to game command ##2?')
              .replace(/##0/g, name)
              .replace(/##2/g, actionName(a.id))
          ],
          () => set(a, k, from, r.add)
        );
      };
      inp.addEventListener('click', listen);
      inp.addEventListener('keydown', e => {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          listen();
        }
      });
    }
    show();
    dlg.radios(TABS, TABS[page], id => this.keyboard(TABS.indexOf(id), work, true));
    dlg.on('IDC_OK', () => this.pop());
    dlg.on('IDC_APPLY', () => {
      setBindings(work);
      this.pop();
    });
    dlg.on('IDC_RESTORE_DEFAULTS', () => {
      Object.assign(work, defaultBindings());
      show();
    });
  }

  extra(dlg, like, label, x, y, w, fn) {
    const id = `${like}_EXTRA_${String(label).replace(/\W+/g, '_').toUpperCase()}`;
    const button = dlg.clone(like, id, x, y);
    if (!button) return null;
    button.style.width = w + 'px';
    button.classList.remove('off');
    button.hidden = false;
    dlg.setText(id, label);
    button.onclick = fn;
    return button;
  }

  async saveRows() {
    const when = iso => {
      try {
        return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      } catch {
        return '';
      }
    };
    const net = this.game.setup.net,
      type = this.game.setup.type;
    return (await listSaves())
      .filter(s => (net ? s.mp && (!type || s.mp.type === type) : !s.mp))
      .map(s => ({ key: s.id, label: s.name, note: `${(s.summary.factions || []).join(' vs ')}   ${when(s.saved)}`, save: s }));
  }

  async save() {
    const g = this.game,
      dlg = await this.push('IDD_SAVE_GAME_DIALOG');
    if (!dlg) return;
    const name = dlg.edit('IDC_SAVE_GAME_NAME_EDIT');
    name.value = '';
    name.maxLength = 63;
    let list;
    const refresh = async () => {
      list = dlg.list('IDC_SAVE_GAME_LIST', await this.saveRows(), row => {
        name.value = row.label;
        pick();
      });
      pick();
    };
    const pick = () => {
      const on = !!(list && list.selected());
      dlg.enable('IDC_DELETE_GAME_BUTTON', on);
      down.classList.toggle('off', !on);
    };
    const write = async id => {
      if (g.galactic && g.net) {
        g.order({ c: 'save', name: name.value.trim(), slot: id });
        this.pop();
        return;
      }
      let snap;
      try {
        await putSave((snap = await snapshotNow(g, name.value.trim())), id);
      } catch (error) {
        console.error(error);
        g.message(error.message || String(error), 'bad');
        return;
      }
      if (snap.scriptsLost) g.message(SCRIPTS_LOST_WARNING, 'bad');
      else g.message(`${T('TEXT_SAVE_GAME_TITLE', 'Save Game')}: ${name.value.trim()}`, 'good');
      this.pop();
    };
    dlg.on('IDC_SAVE_CANCEL_BUTTON', () => this.pop());
    dlg.on('IDC_SAVE_GAME_BUTTON', () => {
      if (!name.value.trim()) {
        this.notify(T('TEXT_ENTER_SAVE_NAME', 'Please enter a name for your saved game.'));
        return;
      }
      const cur = list && list.selected();
      if (cur && cur.label === name.value.trim()) this.confirm(T('TEXT_SAVE_CONFIRM', 'Overwrite Save Game?'), () => write(cur.key));
      else write(null);
    });
    dlg.on('IDC_DELETE_GAME_BUTTON', () => {
      const cur = list.selected();
      if (cur)
        this.confirm(T('TEXT_DELETE_CONFIRM', 'Delete saved game?'), async () => {
          await deleteSave(cur.key);
          refresh();
        });
    });
    const c = dlg.def.controls.find(x => x.id === 'IDC_SAVE_GAME_LIST');
    const down = this.extra(dlg, 'IDC_SAVE_CANCEL_BUTTON', 'Download', c.x + c.w - 150 * dlg.kx, 38, 150 * dlg.kx, async () => {
      const cur = list.selected();
      const s = cur && (await getSave(cur.key));
      if (s) downloadSave(s);
    });
    await refresh();
    name.focus();
    name.select();
  }

  async load() {
    const dlg = await this.push('IDD_LOAD_GAME_DIALOG');
    if (!dlg) return;
    dlg.show('IDC_CHECK_RECORDINGS', false);
    let list;
    const go = async row => {
      const saved = await getSave(row.key).catch(() => null);
      const differences = contentDifferences(saved?.content, await loadContent());
      if (!differences.length) {
        loadSaved(row.key);
        return;
      }
      const shown = differences.slice(0, 3).join(', ') + (differences.length > 3 ? ` and ${differences.length - 3} more` : '');
      this.choose(`This save was made with a different setup: ${shown}. Load it anyway?`, () => loadSaved(row.key));
    };
    const pick = () => {
      const on = !!(list && list.selected());
      dlg.enable('IDC_LOAD_GAME_BUTTON', on);
      dlg.enable('IDC_DELETE_GAME_BUTTON', on);
      down.classList.toggle('off', !on);
    };
    const refresh = async () => {
      list = dlg.list('IDC_SAVE_GAME_LIST', await this.saveRows(), pick, go);
      pick();
    };
    dlg.on('IDC_LOAD_CANCEL_BUTTON', () => this.pop());
    dlg.on('IDC_LOAD_GAME_BUTTON', () => {
      const cur = list.selected();
      if (cur) go(cur);
    });
    dlg.on('IDC_DELETE_GAME_BUTTON', () => {
      const cur = list.selected();
      if (cur)
        this.confirm(T('TEXT_DELETE_CONFIRM', 'Delete saved game?'), async () => {
          await deleteSave(cur.key);
          refresh();
        });
    });
    const c = dlg.def.controls.find(x => x.id === 'IDC_SAVE_GAME_LIST');
    const down = this.extra(dlg, 'IDC_LOAD_CANCEL_BUTTON', 'Download', c.x + c.w - 150 * dlg.kx, 38, 150 * dlg.kx, async () => {
      const cur = list.selected();
      const s = cur && (await getSave(cur.key));
      if (s) downloadSave(s);
    });
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = `.swrsave,${REPLAY_EXT},.json,application/json`;
    file.hidden = true;
    dlg.el.appendChild(file);
    file.onchange = async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      try {
        const replay = await readReplayFile(f);
        if (replay) {
          this.playReplay(replay);
          return;
        }
        const { id } = await importSaveFile(f);
        await refresh();
        list.select(id);
      } catch (e) {
        this.game.message(e.message, 'bad');
      }
    };
    this.extra(dlg, 'IDC_LOAD_CANCEL_BUTTON', 'Import', c.x + c.w - 310 * dlg.kx, 38, 150 * dlg.kx, () => file.click());
    await refresh();
  }

  async options() {
    const g = this.game,
      def = (await loadDialogs())?.dialogs.get('IDD_IN_GAME_OPTIONS_DIALOG');
    const okC = def && def.controls.find(c => c.id === 'IDC_OK_IN_GAME');
    const above = okC && def.controls.filter(c => /^IDC_IN_GAME_OPTIONS_/.test(c.id) && c.y < okC.y).sort((a, b) => b.y - a.y)[0];
    const ok = okC || { x: 41, y: 275, w: 239, h: 21 },
      step = above ? ok.y - above.y : 43;
    // GC Settings only on the galaxy map: a battle inside a campaign runs as its own game without the galactic flag
    const added = ['IDC_IN_GAME_OPTIONS_TWEAKS', ...(g.galactic && g.galaxy ? ['IDC_IN_GAME_OPTIONS_GC_SETTINGS'] : [])];
    const dlg = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: def ? def.w : 321, h: (def ? def.h : 328) + step * added.length },
      extra: added.map((id, i) => ({ kind: 'PUSHBUTTON', text: '', id, x: ok.x, y: ok.y + step * i, w: ok.w, h: ok.h, style: '' })),
      adjust: c => (c.id === 'IDC_OK_IN_GAME' ? { ...c, y: ok.y + step * added.length } : null)
    });
    if (!dlg) return;
    dlg.setText('IDC_IN_GAME_OPTIONS_TWEAKS', 'Tweaks');
    dlg.on('IDC_IN_GAME_OPTIONS_TWEAKS', () => this.tweaks());
    if (dlg.ctl('IDC_IN_GAME_OPTIONS_GC_SETTINGS')) {
      dlg.setText('IDC_IN_GAME_OPTIONS_GC_SETTINGS', 'GC Settings');
      dlg.on('IDC_IN_GAME_OPTIONS_GC_SETTINGS', () => this.gcSettings());
    }
    dlg.on('IDC_IN_GAME_OPTIONS_AUDIO', () => this.audio());
    dlg.on('IDC_IN_GAME_OPTIONS_VIDEO', () => this.video());
    dlg.on('IDC_IN_GAME_OPTIONS_GAMEPLAY', () => this.gameplay());
    dlg.enable('IDC_IN_GAME_OPTIONS_NETWORK', false);
    dlg.on('IDC_IN_GAME_OPTIONS_KEYBOARD', () => this.keyboard());
    dlg.on('IDC_OK_IN_GAME', () => this.pop());
  }

  // Pop caps for the land and space battles of a running galactic conquest. In multiplayer only the host can change
  // them; the change goes out as an order so every peer sets up its battles alike.
  async gcSettings() {
    const g = this.game,
      galaxy = g.galaxy;
    if (!g.galactic || !galaxy) return;
    // built on the in-game options dialog, measured from whatever version the game or mod ships: its width, its OK
    // button and its title (the stock one has its own title control, some mods only a full-width banner)
    const def = (await loadDialogs())?.dialogs.get('IDD_IN_GAME_OPTIONS_DIALOG'),
      base = def?.w || 321,
      first = def?.controls.filter(c => /^IDC_IN_GAME_OPTIONS_/.test(c.id)).sort((a, b) => a.y - b.y)[0],
      title =
        def?.controls.find(c => c.id === 'IDC_STATIC_IN_GAME_OPTIONS') ||
        def?.controls.filter(c => /^(LTEXT|CTEXT|RTEXT)$/.test(c.kind) && (!first || c.y < first.y)).sort((a, b) => a.y - b.y)[0];
    const W = 520,
      top = Math.max(56, title ? title.y + title.h + 14 : 56),
      row = 34,
      back = top + row * 2 + 24,
      shift = (W - base) / 2,
      wide = title && title.x <= 2 && title.x + title.w >= base - 2;
    const ids = ['IDC_SWR_LAND_POP_CAP', 'IDC_SWR_SPACE_POP_CAP'];
    const dlg = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: W, h: back + 53 },
      extra: ids.flatMap((id, i) => [
        { kind: 'LTEXT', text: '', id: id + '_TEXT', x: 24, y: top + row * i + 4, w: 170, h: 20, style: '' },
        { kind: 'CONTROL', text: '', id, cls: 'msctls_trackbar32', style: 'TBS_HORZ', x: 200, y: top + row * i + 2, w: W - 330, h: 20 },
        { kind: 'LTEXT', text: '', id: id + '_VALUE', x: W - 120, y: top + row * i + 4, w: 96, h: 20, style: '' }
      ]),
      adjust: c =>
        c.id === 'IDC_OK_IN_GAME'
          ? { ...c, x: c.x + shift, y: back }
          : c === title
            ? wide
              ? { ...c, w: W }
              : { ...c, kind: 'LTEXT', x: 24 }
            : ids.some(id => c.id.startsWith(id))
              ? null
              : { ...c, x: c.x + shift }
    });
    if (!dlg) return;
    if (title) dlg.setText(title.id, 'GC Settings');
    // everything else the dialog carries (the stock option buttons, or a mod's extras) stays out of the way
    for (const c of def?.controls || []) if (c !== title && c.id !== 'IDC_OK_IN_GAME' && c.kind !== 'GROUPBOX' && !/^IDC_STATIC$/.test(c.id)) dlg.show(c.id, false);
    const mayChange = !g.net || !!g.net.host;
    const st = { landPopCap: galaxy.landPopCap || 0, spacePopCap: galaxy.spacePopCap || 0 };
    let sent = { ...st },
      timer = 0;
    // one order per settled value, not one per step of a drag
    const send = () => {
      clearTimeout(timer);
      if (st.landPopCap === sent.landPopCap && st.spacePopCap === sent.spacePopCap) return;
      sent = { ...st };
      g.order({ c: 'popcaps', land: st.landPopCap, space: st.spacePopCap });
    };
    popCapSliders(dlg, st, {
      mark: () => {
        clearTimeout(timer);
        timer = setTimeout(send, 300);
      },
      enabled: mayChange
    });
    const tip = mayChange
      ? "Most units each side may field in this campaign's battles. Default keeps the game's own limits."
      : 'Only the host can change these.';
    for (const id of ids) for (const part of [id + '_TEXT', id]) dlg.ctl(part) && (dlg.ctl(part).title = tip);
    dlg.on('IDC_OK_IN_GAME', () => {
      if (mayChange) send();
      this.pop();
    });
  }

  // The Tweaks Battlefront switches on a multiplayer campaign's galaxy map: they show the campaign's setting, and the host's
  // changes go out as one order, so every player's next battle is set up the same way.
  campaignBattlefront() {
    const g = this.game;
    if (!g.galactic || !g.galaxy || !g.net) return null;
    const state = battlefrontOf(g.setup),
      host = !!g.net.host;
    let sent = { ...state },
      timer = 0;
    const send = () => {
      clearTimeout(timer);
      if (!host || (state.land === sent.land && state.space === sent.space)) return;
      sent = { ...state };
      g.order({ c: 'battlefront', land: state.land, space: state.space, ...(state.space ? { craftScale: localCraftScale() } : {}) });
    };
    return {
      state,
      host,
      set(side, on) {
        state[side] = on;
        clearTimeout(timer);
        timer = setTimeout(send, 300);
      },
      send
    };
  }

  async tweaks() {
    const W = 520,
      top = 50,
      row = 26,
      gap = 14,
      indent = 20,
      VISIBLE = 10,
      panelH = VISIBLE * row + 8,
      back = top + panelH + 18,
      shift = (W - 321) / 2;
    const checks = [...TWEAKS, LOSS_LIMIT, ...LOSS_CHECKS, SPACE_BATTLEFRONT, ...SPACE_CHECKS, BATTLEFRONT, ...BATTLEFRONT_CHECKS];
    const checkCtl = (t, x) => ({ kind: 'CONTROL', text: '', id: t.id, cls: 'Button', style: 'BS_AUTOCHECKBOX | WS_TABSTOP', x, y: 0, w: W - 64 - x, h: 23 });
    const sliderCtl = (id, x) => [
      { kind: 'LTEXT', text: '', id: id + '_LABEL', x: 4 + x, y: 0, w: 250 - x, h: 20, style: '' },
      { kind: 'CONTROL', text: '', id, cls: 'msctls_trackbar32', style: 'TBS_HORZ', x: 258, y: 0, w: W - 398, h: 20 },
      { kind: 'LTEXT', text: '', id: id + '_VALUE', x: W - 130, y: 0, w: 70, h: 20, style: '' }
    ];
    const rows = [
      ...TWEAKS.map(t => ({ ctls: [checkCtl(t, 0)] })),
      ...TWEAK_SLIDERS.filter(t => t.gc).map(t => ({ ctls: sliderCtl(t.id, 0) })),
      { ctls: [checkCtl(LOSS_LIMIT, 0)] },
      ...LOSS_CHECKS.map(t => ({ ctls: [checkCtl(t, indent)], sub: LOSS_LIMIT.input })),
      ...TWEAK_SLIDERS.filter(t => t.loss).map(t => ({ ctls: sliderCtl(t.id, indent), sub: LOSS_LIMIT.input })),
      { ctls: sliderCtl('IDC_TWEAK_PARTICLE_COUNT', 0) },
      { ctls: [checkCtl(SPACE_BATTLEFRONT, 0)] },
      ...TWEAK_SLIDERS.filter(t => t.space).map(t => ({ ctls: sliderCtl(t.id, indent), sub: SPACE_BATTLEFRONT.input })),
      ...SPACE_CHECKS.map(t => ({ ctls: [checkCtl(t, indent)], sub: SPACE_BATTLEFRONT.input })),
      { ctls: [checkCtl(BATTLEFRONT, 0)], gap: true },
      ...BATTLEFRONT_CHECKS.map(t => ({ ctls: [checkCtl(t, indent)], sub: BATTLEFRONT.input })),
      ...TWEAK_SLIDERS.filter(t => !t.space && !t.gc && !t.loss).map(t => ({ ctls: sliderCtl(t.id, indent), sub: BATTLEFRONT.input }))
    ];
    const dy = c => (c.cls === 'Button' ? 0 : c.cls === 'msctls_trackbar32' ? 2 : 4);
    const dlg = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: W, h: back + 53 },
      extra: rows.flatMap(r => r.ctls),
      adjust: c =>
        c.id === 'IDC_OK_IN_GAME'
          ? { ...c, x: c.x + shift, y: back }
          : c.id === 'IDC_STATIC_IN_GAME_OPTIONS'
            ? { ...c, kind: 'LTEXT', x: 24 }
            : checks.some(t => t.id === c.id) || TWEAK_EXTRA.includes(c.id)
              ? null
              : { ...c, x: c.x + shift }
    });
    if (!dlg) return;
    dlg.setText('IDC_STATIC_IN_GAME_OPTIONS', 'Tweaks');
    for (const id of [
      'IDC_IN_GAME_OPTIONS_AUDIO',
      'IDC_IN_GAME_OPTIONS_VIDEO',
      'IDC_IN_GAME_OPTIONS_NETWORK',
      'IDC_IN_GAME_OPTIONS_KEYBOARD',
      'IDC_IN_GAME_OPTIONS_GAMEPLAY'
    ])
      dlg.show(id, false);
    const panel = document.createElement('div');
    panel.className = 'dlg-tweaks';
    panel.style.cssText =
      `position:absolute;left:${20 * dlg.kx}px;top:${top}px;width:${(W - 40) * dlg.kx}px;height:${panelH}px;overflow-y:auto;overflow-x:hidden;` +
      'box-sizing:border-box;background:rgba(0,0,0,0.35);border:1px solid rgba(140,170,200,0.35);scrollbar-width:thin;scrollbar-color:rgba(160,190,220,0.6) transparent';
    const inner = document.createElement('div');
    inner.style.cssText = `position:relative;left:${8 * dlg.kx}px;top:4px`;
    panel.appendChild(inner);
    dlg.el.appendChild(panel);
    const rule = document.createElement('div');
    rule.style.cssText = `position:absolute;left:0;width:${(W - 64) * dlg.kx}px;height:0;border-top:1px solid rgba(140,170,200,0.35)`;
    inner.appendChild(rule);
    for (const r of rows) for (const c of r.ctls) if (dlg.ctl(c.id)) inner.appendChild(dlg.ctl(c.id));
    const campaign = this.campaignBattlefront();
    const campaignSide = input => (campaign && CAMPAIGN_BATTLEFRONT[input]) || null;
    const switchedOn = input => (campaignSide(input) ? campaign.state[campaignSide(input)] : !!$(input)?.checked);
    const layout = () => {
      let y = 0;
      for (const r of rows) {
        const shown = !r.sub || switchedOn(r.sub);
        if (r.gap) {
          y += gap;
          rule.style.top = y - gap / 2 - 2 + 'px';
        }
        for (const c of r.ctls) {
          const el = dlg.ctl(c.id);
          if (!el) continue;
          el.hidden = !shown;
          if (shown) el.style.top = y + dy(c) + 'px';
        }
        if (shown) y += row;
      }
      inner.style.height = y + 4 + 'px';
    };
    for (const t of checks) {
      const input = $(t.input),
        c = dlg.ctl(t.id),
        side = campaignSide(t.input);
      dlg.setText(t.id, t.label);
      if (side) {
        dlg.check(t.id, campaign.state[side], on => {
          campaign.set(side, on);
          layout();
        });
        if (c) {
          c.title = campaign.host ? CAMPAIGN_BATTLEFRONT_TIP[side] : CAMPAIGN_BATTLEFRONT_LOCKED;
          // greyed but still hoverable, so the reason shows
          if (!campaign.host) {
            c.onclick = c.onkeydown = null;
            c.style.filter = 'grayscale(1) brightness(0.6)';
          }
        }
        continue;
      }
      if (input?.parentElement?.title && c) c.title = input.parentElement.title;
      dlg.check(t.id, !!input?.checked, on => {
        setInput(t.input, on);
        if (t === BATTLEFRONT || t === SPACE_BATTLEFRONT || t === LOSS_LIMIT) layout();
      });
    }
    layout();
    const P = PARTICLE_CAP,
      span = P.max - P.min,
      showCap = v => dlg.setText('IDC_TWEAK_PARTICLE_COUNT_VALUE', v.toLocaleString('en-US'));
    dlg.setText('IDC_TWEAK_PARTICLE_COUNT_LABEL', 'Particle count');
    const tip = 'Most particles alive at once. Higher keeps more smoke, sparks and engine glow in big battles, at a cost in frame rate.';
    for (const id of ['IDC_TWEAK_PARTICLE_COUNT_LABEL', 'IDC_TWEAK_PARTICLE_COUNT']) {
      const c = dlg.ctl(id);
      if (c) c.title = tip;
    }
    showCap(particleCap());
    dlg.slider('IDC_TWEAK_PARTICLE_COUNT', (particleCap() - P.min) / span, v => showCap(setParticleCap(P.min + v * span)), span / P.step + 1);
    for (const s of TWEAK_SLIDERS) {
      const input = $(s.input),
        range = s.max - s.min,
        now = Math.max(s.min, Math.min(s.max, +(input?.value ?? s.min) || s.min));
      dlg.setText(s.id + '_LABEL', s.label);
      dlg.setText(s.id + '_VALUE', s.show(now));
      const tip = input?.parentElement?.title;
      if (tip) for (const id of [s.id + '_LABEL', s.id]) dlg.ctl(id) && (dlg.ctl(id).title = tip);
      dlg.slider(
        s.id,
        (now - s.min) / range,
        v => {
          const val = Math.round((s.min + v * range) / s.step) * s.step;
          setInput(s.input, val);
          dlg.setText(s.id + '_VALUE', s.show(val));
        },
        range / s.step + 1
      );
    }
    dlg.on('IDC_OK_IN_GAME', () => {
      campaign?.send();
      this.pop();
    });
  }

  async audio() {
    const A = this.game.audio,
      dlg = await this.push('IDD_AUDIO_OPTIONS_DIALOG');
    if (!dlg) return;
    const was = { master: A.masterVolume, sfx: A.sfxVolume, voice: A.voiceVolume, music: A.musicVolume };
    const storeMaster = () => {
      try {
        localStorage.setItem('swr-master', String(A.masterVolume));
      } catch {}
    };
    const show = () => {
      dlg.slider('IDC_SLIDER_MASTER_VOLUME', A.masterVolume, v => A.setMasterVolume(v));
      dlg.slider('IDC_SLIDER_SOUND_EFFECTS_VOLUME', A.sfxVolume, v => setInput('sfxVol', v));
      dlg.slider('IDC_SLIDER_DIALOG_VOLUME', A.voiceVolume, v => setInput('voiceVol', v));
      dlg.slider('IDC_SLIDER_MUSIC_VOLUME', A.musicVolume, v => setInput('musicVol', v));
    };
    show();
    const wasHeadphones = A.headphones;
    const technology = dlg.combo(
      'IDC_AUDIO_3D_TECHNOLOGY_COMBOBOX',
      [
        { value: 'headphones', label: 'Headphones (3D)' },
        { value: 'speakers', label: 'Speakers' }
      ],
      A.headphones ? 'headphones' : 'speakers',
      value => A.setHeadphones(value === 'headphones')
    );
    dlg.show('IDC_TEXT_AUDIO_3D_TECHNOLOGY', !!technology);
    dlg.show('IDC_AUDIO_3D_TECHNOLOGY_COMBOBOX', !!technology);
    dlg.check('IDC_USE_MOVIE_SUBTITLES', movieSubtitles(), on => setMovieSubtitles(on));
    const put = v => {
      A.setMasterVolume(v.master);
      setInput('sfxVol', v.sfx);
      setInput('voiceVol', v.voice);
      setInput('musicVol', v.music);
    };
    dlg.on('IDC_OK', () => {
      storeMaster();
      this.pop();
    });
    dlg.on('IDC_CANCEL', () => {
      put(was);
      A.setHeadphones(wasHeadphones);
      this.pop();
    });
    dlg.on('IDC_RESTORE_DEFAULT', () => {
      put({ master: 1, sfx: 0.7, voice: 0.9, music: 0.45 });
      A.setHeadphones(true);
      technology?.set?.('headphones');
      show();
    });
  }

  async video() {
    const controls = (await loadDialogs())?.dialogs.get('IDD_VIDEO_OPTIONS_DIALOG')?.controls,
      win = controls?.find(c => c.id === 'IDC_WINDOWED_MODE'),
      wide = controls?.find(c => c.id === 'IDC_WIDESCREEN'),
      vsync = inApp() ? await appVsync() : null;
    // the desktop app's VSync sits under Widescreen, as Capture the mouse sits under Windowed Mode
    const extra = [
      ...(win ? [checkBox('IDC_FULLSCREEN_MOUSE_CAPTURE', win.x, win.y + 22, win.w + 40, win.h)] : []),
      ...(win ? [checkBox('IDC_RAW_MOUSE_INPUT', win.x, win.y + 44, win.w + 40, win.h)] : []),
      ...(vsync && wide ? [checkBox('IDC_APP_VSYNC', wide.x, wide.y + 22, wide.w, wide.h)] : [])
    ];
    const dlg = await this.push('IDD_VIDEO_OPTIONS_DIALOG', extra.length ? { extra } : undefined);
    if (!dlg) return;
    if (vsync && wide) this.appVsyncBox(dlg, vsync);
    const was = { ...gfx },
      wasCapture = fullscreenCapture(),
      wasRawInput = rawMouseInput(),
      wasHardware = hardwareMouse();
    dlg.setText('IDC_RAW_MOUSE_INPUT', 'Raw Mouse Input');
    const rawInputBox = dlg.ctl('IDC_RAW_MOUSE_INPUT');
    if (rawInputBox) rawInputBox.title = 'Use mouse movement without system acceleration in all modes, including direct control, where supported. Applies on the next mouse capture.';
    dlg.setText('IDC_FULLSCREEN_MOUSE_CAPTURE', 'Capture the mouse');
    const captureBox = dlg.ctl('IDC_FULLSCREEN_MOUSE_CAPTURE');
    if (captureBox) captureBox.title = FULLSCREEN_MOUSE_TIP;
    const hardwareBox = dlg.ctl('IDC_HARDWARE_MOUSE');
    if (hardwareBox) hardwareBox.title = HARDWARE_MOUSE_TIP;
    dlg.setText('IDC_VSYNC_ENABLED', 'Limit frame rate to 60 fps');
    const capBox = dlg.ctl('IDC_VSYNC_ENABLED');
    if (capBox) capBox.title = FRAME_CAP_TIP;
    const apply = () => {
      storeGfx();
      if (window.applyGraphics) window.applyGraphics(window.game && window.game.renderer);
    };
    const levels = await presets();
    const dpr = Math.min(devicePixelRatio, 2),
      scales = [1, 0.85, 0.75, 0.66, 0.5];
    let res = null,
      sized = null,
      filling = 0;
    const fill = async () => {
      const n = ++filling,
        list = !fullscreen() ? await windowSizes() : null;
      if (n !== filling || !dlg.veil.isConnected) return;
      sized = list;
      res = sized
        ? dlg.list(
            'IDC_RESOLUTION_LIST',
            sized.list.map(([w, h]) => ({ key: w + 'x' + h, label: w + ' x ' + h, note: '' })),
            row => {
              if (fullscreen()) return;
              const [w, h] = row.key.split('x').map(Number);
              pickWindowSize(w, h).then(() => window.applyGraphics && window.applyGraphics(window.game && window.game.renderer));
            }
          )
        : dlg.list(
            'IDC_RESOLUTION_LIST',
            scales.map(k => ({
              key: k,
              label: Math.round(innerWidth * dpr * k) + ' x ' + Math.round(innerHeight * dpr * k),
              note: Math.round(k * 100) + '%'
            })),
            row => {
              if (gfx.scale !== row.key) {
                gfx.scale = row.key;
                apply();
              }
            }
          );
      if (res && sized) res.select(sized.now[0] + 'x' + sized.now[1]);
      else if (res) res.select(scales.reduce((best, k) => (Math.abs(k - gfx.scale) < Math.abs(best - gfx.scale) ? k : best), 1));
    };
    await fill();
    const refill = () => {
      if (!dlg.veil.isConnected) return document.removeEventListener('fullscreenchange', refill);
      setTimeout(fill, 250);
    };
    document.addEventListener('fullscreenchange', refill);
    const show = () => {
      const aaSteps = SUPERSAMPLE_STEPS.length;
      const aaStep = gfx.aa === false ? 0 : 1 + Math.max(0, SUPERSAMPLE_STEPS.indexOf(supersampling()));
      dlg.slider(
        'IDC_ANTI_ALIAS_SLIDER',
        aaStep / aaSteps,
        v => {
          const step = Math.round(v * aaSteps);
          const on = step > 0,
            supersample = SUPERSAMPLE_STEPS[Math.max(0, step - 1)];
          if (on === (gfx.aa !== false) && supersample === gfx.supersample) return;
          gfx.aa = on;
          gfx.supersample = supersample;
          apply();
        },
        aaSteps + 1
      );
      dlg.slider('IDC_GAMMA_SLIDER', gfx.gamma, v => {
        gfx.gamma = v;
        apply();
      });
      if (levels.length > 1)
        dlg.slider('IDC_DETAIL_LEVEL_SLIDER', gfx.level >= 0 ? gfx.level / (levels.length - 1) : 1, v => {
          const i = Math.round(v * (levels.length - 1));
          if (i === gfx.level) return;
          Object.assign(gfx, levels[i], { level: i });
          apply();
        });
      dlg.check('IDC_FULLSCREEN_MOUSE_CAPTURE', fullscreenCapture(), setFullscreenCapture);
      dlg.check('IDC_RAW_MOUSE_INPUT', rawMouseInput(), setRawMouseInput);
      dlg.check('IDC_HARDWARE_MOUSE', hardwareMouse(), setHardwareMouse);
      dlg.check('IDC_VSYNC_ENABLED', frameCap() > 0, on => {
        gfx.fpsCap = on ? 60 : 0;
        apply();
      });
      dlg.check('IDC_WINDOWED_MODE', !fullscreen(), on => {
        try {
          if (on) exitFullscreen();
          else enterFullscreen();
        } catch {}
      });
    };
    show();
    if (levels.length < 2) dlg.enable('IDC_DETAIL_LEVEL_SLIDER', false);
    for (const id of ['IDC_WIDESCREEN', 'IDC_AUTO_DETECT']) dlg.enable(id, false);
    dlg.show('IDC_DEVICE_DESC_STATIC', false);
    dlg.on('IDC_ADVANCED', () => this.videoAdvanced());
    dlg.on('IDC_OK', () => this.pop());
    dlg.on('IDC_APPLY', () => {});
    dlg.on('IDC_CANCEL', () => {
      Object.assign(gfx, was);
      apply();
      if (fullscreenCapture() !== wasCapture) setFullscreenCapture(wasCapture);
      if (rawMouseInput() !== wasRawInput) setRawMouseInput(wasRawInput);
      if (hardwareMouse() !== wasHardware) setHardwareMouse(wasHardware);
      this.pop();
    });
  }

  // The desktop app's VSync box: saved at once, used from the next start of the app, which it offers to do now.
  appVsyncBox(dlg, vsync) {
    const label = saved => (saved === vsync.running ? 'VSync' : 'VSync (after a restart)');
    dlg.setText('IDC_APP_VSYNC', label(vsync.vsync));
    const box = dlg.ctl('IDC_APP_VSYNC');
    if (box) box.title = APP_VSYNC_TIP;
    dlg.check('IDC_APP_VSYNC', vsync.vsync, async on => {
      const saved = await setAppVsync(on);
      if (!saved) return;
      vsync.vsync = saved.vsync;
      dlg.setText('IDC_APP_VSYNC', label(saved.vsync));
      if (saved.vsync === saved.running) return;
      this.choose(
        'VSync changes when the app restarts. Restart now? A battle or galaxy in progress ends without being saved.',
        restartApp,
        { yesLabel: 'Restart now', noLabel: 'Later', yesWithoutDialog: false }
      );
    });
  }

  async videoAdvanced() {
    const def = (await loadDialogs())?.dialogs.get('IDD_ADVANCED_VIDEO_OPTIONS_DIALOG'),
      row = def?.controls.find(c => c.id === 'IDC_SHADOW_DETAIL'),
      bar = def?.controls.find(c => c.id === 'IDC_SHADOW_DETAIL_SLIDER'),
      ends = def?.controls.filter(c => c.kind === 'LTEXT' && c.id === 'IDC_STATIC' && c.y === row?.y),
      buttons = def ? Math.min(...def.controls.filter(c => /PUSHBUTTON$/.test(c.kind) && c.id !== 'IDC_AUTO_DETECT').map(c => c.y)) : 0,
      title = def?.controls.find(c => c.id === 'IDC_STATIC_MEDIUM'),
      gap = row && bar ? 30 : 0,
      at = row && bar ? Math.min(row.y, bar.y) + gap : 0,
      moved = y => (gap && y >= at && y < buttons ? y + gap : y);
    const dlg = await this.push(
      'IDD_ADVANCED_VIDEO_OPTIONS_DIALOG',
      gap
        ? {
            extra: [
              { ...row, id: 'IDC_SHADOW_RANGE', text: '', fontOf: row.id, y: row.y + gap, placed: true },
              { ...bar, id: 'IDC_SHADOW_RANGE_SLIDER', fontOf: bar.id, y: bar.y + gap, placed: true },
              ...ends.map(c => ({ ...c, y: c.y + gap, placed: true }))
            ],
            adjust: c => (!c.placed && moved(c.y) !== c.y ? { ...c, y: moved(c.y) } : null),
            scroll: { top: title ? title.y + title.h + 20 : 40, bottom: buttons - 8 }
          }
        : undefined
    );
    if (!dlg) return;
    if (gap) dlg.setText('IDC_SHADOW_RANGE', 'Shadow Distance');
    const was = { ...gfx };
    const apply = () => {
      storeGfx();
      if (window.applyGraphics) window.applyGraphics(window.game && window.game.renderer);
    };
    const checks = { IDC_SOFT_SHADOWS: 'shadows', IDC_BLOOM: 'bloom', IDC_HEAT_DISTORTIONS: 'heat' };
    const step = (id, key, max, flip = false) =>
      dlg.slider(id, flip ? 1 - gfx[key] / max : gfx[key] / max, v => {
        const n = Math.round((flip ? 1 - v : v) * max);
        if (n !== gfx[key]) {
          gfx[key] = n;
          apply();
        }
      });
    const heat = dlg.def.controls.find(c => c.id === 'IDC_HEAT_DISTORTIONS'),
      bloom = dlg.def.controls.find(c => c.id === 'IDC_BLOOM');
    const shadowsBox = dlg.def.controls.find(c => c.id === 'IDC_SOFT_SHADOWS'),
      detect = dlg.def.controls.find(c => c.id === 'IDC_AUTO_DETECT'),
      below = moved(heat.y) + (heat.y - bloom.y);
    const extra = (id, label, x, y, flip) => {
      const c = dlg.clone('IDC_HEAT_DISTORTIONS', id, x, y);
      if (!c) return null;
      dlg.setText(id, label);
      c.onclick = () => {
        flip();
        show();
      };
      return c;
    };
    const flare = extra('IDC_LENS_FLARE', 'Lens Flare', null, below, () => {
      gfx.flare = !gfx.flare;
      apply();
    });
    const soft = extra('IDC_SOFT_PARTICLES', 'Soft Particles', detect ? detect.x : null, moved(shadowsBox.y), () => {
      gfx.soft = gfx.soft === false;
      apply();
    });
    const cine = extra('IDC_CINEMATIC_LIGHTING', EXTRA_FX_NAME, detect ? detect.x : null, below, () => {
      setExtraFx(!extraFxOn());
      const box = document.getElementById('optExtraFx');
      if (box) box.checked = extraFxOn();
    });
    if (cine) cine.title = EXTRA_FX_TIP;
    const show = () => {
      for (const id in checks)
        dlg.check(id, gfx[checks[id]], on => {
          gfx[checks[id]] = on;
          apply();
        });
      flare?.classList.toggle('on', !!gfx.flare);
      soft?.classList.toggle('on', gfx.soft !== false);
      cine?.classList.toggle('on', extraFxOn());
      dlg.slider('IDC_PARTICLE_DETAIL_SLIDER', gfx.particle, v => {
        gfx.particle = Math.round(v * 20) / 20;
        apply();
      });
      step('IDC_TEXTURE_MIP_DETAIL_SLIDER', 'texMip', 2, true);
      step('IDC_SHADER_DETAIL_SLIDER', 'shader', 3);
      step('IDC_SHADOW_DETAIL_SLIDER', 'shadow', 3);
      dlg.slider(
        'IDC_SHADOW_RANGE_SLIDER',
        (shadowReach() - 1) / (SHADOW_RANGE_MAX - 1),
        v => {
          const n = Math.round((1 + v * (SHADOW_RANGE_MAX - 1)) * 2) / 2;
          if (n !== gfx.shadowRange) {
            gfx.shadowRange = n;
            apply();
          }
        },
        (SHADOW_RANGE_MAX - 1) * 2 + 1
      );
    };
    show();
    const alwaysHighest = ['IDC_MESH_DETAIL_SLIDER', 'IDC_WATER_DETAIL_SLIDER', 'IDC_ENVIRONMENT_DETAIL_SLIDER'];
    for (const id of alwaysHighest) dlg.slider(id, 1, () => {}, 0, false);
    for (const id of [...alwaysHighest, 'IDC_AUTO_DETECT']) dlg.enable(id, false);
    dlg.on('IDC_OK', () => this.pop());
    dlg.on('IDC_APPLY', () => {});
    dlg.on('IDC_CANCEL', () => {
      Object.assign(gfx, was);
      apply();
      this.pop();
    });
  }

  async gameplay() {
    const g = this.game,
      def = (await loadDialogs())?.dialogs.get('IDD_GAMEPLAY_OPTIONS_DIALOG'),
      after = def?.controls.find(c => c.id === 'IDC_ABSOLUTE_SCROLLING'),
      below = after && def.controls.filter(c => c.y > after.y && c.cls === 'Button').sort((a, b) => a.y - b.y)[0],
      room = after && below ? below.y - after.y : 0,
      at = after ? after.y + room : 0,
      // ours: a galactic zoom speed row under the scroll speed one, spaced like the two game speed rows
      speedRow = def?.controls.find(c => c.id === 'IDC_SCROLL_SPEED_SLIDER'),
      speedText = def?.controls.find(c => c.id === 'IDC_SCROLL_SPEED'),
      speedGap = (def?.controls.find(c => c.id === 'IDC_STRATEGIC_GAME_SPEED_SLIDER')?.y ?? 0) - (def?.controls.find(c => c.id === 'IDC_GAME_SPEED_SLIDER')?.y ?? 0),
      zoomRoom = speedRow && speedText && speedGap > 0 ? speedGap : 0,
      zoomAt = speedRow ? speedRow.y + speedRow.h + 1 : 0,
      grow = room + zoomRoom,
      shift = y => (zoomRoom && y >= zoomAt ? zoomRoom : 0) + (room && y >= at ? room : 0),
      ours = new Set(['IDC_EDGE_PAN', 'IDC_GALACTIC_ZOOM_SPEED_SLIDER', 'IDC_GALACTIC_ZOOM_SPEED']),
      dlg = await this.push(
        'IDD_GAMEPLAY_OPTIONS_DIALOG',
        grow
          ? {
              size: { w: def.w, h: def.h + grow },
              extra: [
                ...(room ? [checkBox('IDC_EDGE_PAN', after.x, at + zoomRoom, after.w, after.h)] : []),
                ...(zoomRoom
                  ? [
                      { ...speedRow, id: 'IDC_GALACTIC_ZOOM_SPEED_SLIDER', y: speedRow.y + zoomRoom },
                      { ...speedText, id: 'IDC_GALACTIC_ZOOM_SPEED', text: '', y: speedText.y + zoomRoom }
                    ]
                  : [])
              ],
              adjust: c =>
                ours.has(c.id)
                  ? null
                  : c.kind === 'GROUPBOX' && c.y < zoomAt && c.y + c.h > zoomAt
                    ? { ...c, h: c.h + grow }
                    : shift(c.y)
                      ? { ...c, y: c.y + shift(c.y) }
                      : null
            }
          : undefined
      );
    if (!dlg) return;
    dlg.setText('IDC_EDGE_PAN', 'Pan the camera at the screen edges');
    const edgeBox = dlg.ctl('IDC_EDGE_PAN');
    if (edgeBox) edgeBox.title = EDGE_PAN_TIP;
    dlg.setText('IDC_GALACTIC_ZOOM_SPEED', 'Galactic Zoom Speed');
    let simplified = false;
    try {
      simplified = localStorage.getItem('swr-simplified-faction-colors') === '1';
    } catch {}
    let delayed = !!g.delayTooltips;
    if (g.delayTooltips === undefined) {
      try {
        delayed = localStorage.getItem('swr-delay-tooltips') === '1';
      } catch {}
      g.delayTooltips = delayed;
    }
    let autoResolve = !!g.autoResolveOption;
    const setAutoResolve = on => {
      autoResolve = on;
      g.autoResolveOption = on;
      try {
        localStorage.setItem('swr-auto-resolve', on ? '1' : '0');
      } catch {}
    };
    const strategic = !!g.galactic,
      was = { speed: g.speed, tactical: tacticalIndex(), auto: $('optAutofire').checked, simplified, autoResolve, delayed, both: bothButtonsRotate(), edge: edgePan(), scroll: scrollSpeed(), zoom: galacticZoomSpeed() };
    const setDelayed = on => {
      delayed = on;
      g.delayTooltips = on;
      try {
        localStorage.setItem('swr-delay-tooltips', on ? '1' : '0');
      } catch {}
    };
    const setSimplified = on => {
      simplified = on;
      g.simplifiedFactionColors = on || !expansion();
      try {
        localStorage.setItem('swr-simplified-faction-colors', on ? '1' : '0');
      } catch {}
    };
    const show = () => {
      if (strategic)
        dlg.slider(
          'IDC_STRATEGIC_GAME_SPEED_SLIDER',
          strategicIndexOf(g.speed) / (STRATEGIC_FRAMES.length - 1),
          v => {
            const i = Math.round(v * (STRATEGIC_FRAMES.length - 1));
            g.setSpeed(strategicMultiplier(i));
            saveStrategicIndex(i);
          },
          STRATEGIC_FRAMES.length,
          !g.speedLocked?.()
        );
      // battles: the engine's five steps, saved for the next battle too
      else
        dlg.slider(
          'IDC_GAME_SPEED_SLIDER',
          strategicIndexOf(g.speed) / (STRATEGIC_FRAMES.length - 1),
          v => {
            const i = Math.round(v * (STRATEGIC_FRAMES.length - 1));
            saveTacticalIndex(i);
            g.setSpeed?.(strategicMultiplier(i));
          },
          STRATEGIC_FRAMES.length
        );
      dlg.check('IDC_ABILITIES_DEFAULT_TO_AUTOFIRE', $('optAutofire').checked, on => setInput('optAutofire', on));
      dlg.check('IDC_SIMPLIFIED_FACTION_COLORS', simplified, setSimplified);
      dlg.check('IDC_DELAY_TOOLTIPS', delayed, setDelayed);
      dlg.check('IDC_BOTH_MOUSE_BUTTONS_ROTATE', bothButtonsRotate(), setBothButtonsRotate);
      dlg.check('IDC_EDGE_PAN', edgePan(), setEdgePan);
      dlg.slider('IDC_SCROLL_SPEED_SLIDER', scrollSpeed(), setScrollSpeed);
      dlg.slider('IDC_GALACTIC_ZOOM_SPEED_SLIDER', galacticZoomSpeed(), setGalacticZoomSpeed);
      if (g.galactic) dlg.check('IDC_AUTORESOLVE', autoResolve, setAutoResolve);
    };
    show();
    for (const id of [
      ...(strategic ? ['IDC_GAME_SPEED_SLIDER'] : ['IDC_STRATEGIC_GAME_SPEED_SLIDER']),
      'IDC_ALTERNATE_MOUSE_CONTROLS',
      'IDC_ABSOLUTE_SCROLLING',
      ...(g.galactic ? [] : ['IDC_AUTORESOLVE']),
      'IDC_RIGHT_BUTTON_SCROLL',
      'IDC_GALACTIC_GAME_SPEED_TEXT'
    ])
      dlg.enable(id, false);
    const levels = ['easy', 'medium', 'hard'],
      radios = ['IDC_RADIO_EASY', 'IDC_RADIO_MEDIUM', 'IDC_RADIO_HARD'],
      pickDifficulty = !!g.galactic && !g.net;
    for (const id of [...radios, 'IDC_RADIO_BLANK', 'IDC_RADIO_BLANK2', 'IDC_RADIO_BLANK3']) dlg.show(id, pickDifficulty);
    let difficulty = levels.includes(g.setup?.difficulty) ? g.setup.difficulty : 'medium';
    const showDifficulty = () => {
      if (pickDifficulty) dlg.radios(radios, radios[levels.indexOf(difficulty)], id => (difficulty = levels[radios.indexOf(id)]));
    };
    showDifficulty();
    dlg.on('IDC_BUTTON_ACCEPT', () => {
      if (pickDifficulty && difficulty !== g.setup?.difficulty) g.setDifficulty?.(difficulty);
      this.pop();
    });
    dlg.on('IDC_CANCEL_BUTTON', () => {
      if (strategic) {
        g.setSpeed?.(was.speed);
        saveStrategicIndex(strategicIndexOf(was.speed));
      } else {
        saveTacticalIndex(was.tactical);
        if (g.speed !== was.speed) g.setSpeed?.(was.speed);
      }
      setInput('optAutofire', was.auto);
      setSimplified(was.simplified);
      setDelayed(was.delayed);
      setBothButtonsRotate(was.both);
      setEdgePan(was.edge);
      setScrollSpeed(was.scroll);
      setGalacticZoomSpeed(was.zoom);
      if (g.galactic) setAutoResolve(was.autoResolve);
      this.pop();
    });
    dlg.on('IDC_DEFAULTS_BUTTON', () => {
      if (strategic) {
        g.setSpeed(strategicMultiplier(STRATEGIC_DEFAULT));
        saveStrategicIndex(STRATEGIC_DEFAULT);
      } else {
        saveTacticalIndex(TACTICAL_DEFAULT);
        g.setSpeed?.(strategicMultiplier(TACTICAL_DEFAULT));
      }
      setInput('optAutofire', true);
      difficulty = 'medium';
      showDifficulty();
      setSimplified(false);
      setDelayed(false);
      setBothButtonsRotate(false);
      setEdgePan(false);
      setScrollSpeed(0.5);
      setGalacticZoomSpeed(0.5);
      if (g.galactic) setAutoResolve(false);
      show();
    });
  }
}

// The desktop app's VSync setting: { vsync: saved in settings.json, running: what this run of the app started with }
async function appVsync() {
  return fetch('api/vsync')
    .then(response => (response.ok ? response.json() : null))
    .catch(() => null);
}

async function setAppVsync(on) {
  return fetch('api/vsync?set=' + (on ? 'on' : 'off'), { method: 'POST', headers: { 'x-swr': '1' } })
    .then(response => (response.ok ? response.json() : null))
    .catch(() => null);
}

function restartApp() {
  fetch('api/restart', { method: 'POST', headers: { 'x-swr': '1' } }).catch(() => {});
}
